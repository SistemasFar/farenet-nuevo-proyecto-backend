'use strict';
// FAREGAS 021: ejecutor de la migracion "stock solo desde el almacen central" desde PowerShell, sin pgAdmin ni psql.
//   node sql021.cjs <raiz> <operacion> <carpeta del ZIP extraido> [autorizacion]
//   previa       SQL 1, solo lectura. Se detiene si un control dice BLOQUEA.
//   migrar       repite el SQL 1, hace y comprueba el respaldo, ejecuta el SQL 2 y verifica con el SQL 3. Exige AUTORIZO_SQL_021_FAREGAS
//   verificar    SQL 3, solo lectura.
//   diagnostico  SQL 4, solo lectura. Lista el stock de sede que no salio del central y lo guarda en un archivo.
//   revertir     SQL 5: revierte UNA recepcion antigua sin origen. Exige AUTORIZO_REVERTIR_RECEPCION_021 y, en la entrada, la solicitud,
//                la cantidad exacta, el motivo y quien autoriza. Respalda antes. Agrega un movimiento; no borra nada.
//   retirar      vuelve a la estructura de la 020, despues de revertir el codigo. Exige AUTORIZO_RETIRAR_SQL_021
// La entrada estandar trae, en base64, {"u","p"} con la cuenta duena y, para revertir, ademas {"solicitud","cantidad","motivo","autoriza"}.
// La credencial no se guarda ni se muestra. Conexion: CONFIG\prevalidacion.env y CONFIG\rds-global-bundle.pem, con TLS verificado.
// Las huellas de los SQL estan en MANIFIESTO.json. Solo escribe en <raiz>\INSTALL\SQL021. No toca servicios, IIS ni procesos.
// Codigos de salida: 0 correcto, 1 detenido, 2 controles correctos pero con huellas distintas.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { createRequire } = require('module');

const SQL = {
  previa: '1_021_previa.sql', migracion: '2_021_fg_stock_solo_central.sql', verificacion: '3_021_verificacion.sql',
  diagnostico: '4_021_diagnostico.sql', reversion: '5_021_reversion_recepcion.sql', retiro: 'REVERSION_021_vuelve_a_la_020.sql'
};
const CONTROLES_PREVIA = 11, CONTROLES_VERIFICACION = 9;
const CLAVES = { migrar: 'AUTORIZO_SQL_021_FAREGAS', revertir: 'AUTORIZO_REVERTIR_RECEPCION_021', retirar: 'AUTORIZO_RETIRAR_SQL_021' };
// Las tablas que la migracion altera o vigila, con sus saldos.
const RESPALDO = ['fg_chip_inventario_pendiente', 'fg_chip_almacen_central', 'fg_chip_almacen_central_saldo', 'fg_almacen_central_movimiento',
  'fg_almacen_central_saldo', 'fg_almacen_central_tramo', 'fg_correlativo_certificado_sede', 'fg_correlativo_saldo', 'fg_correlativo_movimiento'];

const secretos = [];
const parar = (code) => { throw Object.assign(new Error(code), { code }); };
const di = (t) => console.log(t);
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const ascii = (v) => String(v == null ? '' : v).normalize('NFD').replace(/[^\x20-\x7e]/g, '');
const limpio = (t) => secretos.reduce((s, x) => s.split(x).join('***'), ascii(t)).slice(0, 300);
const exigir = (ruta, code) => { if (!fs.existsSync(ruta)) parar(code); return ruta; };
const sello = () => new Date().toISOString().replace(/\D/g, '').slice(0, 17);

const cargarSql = (paquete) => {
  const { sql: huellas } = JSON.parse(fs.readFileSync(exigir(path.join(paquete, 'MANIFIESTO.json'), 'FALTA_MANIFIESTO'), 'utf8'));
  const textos = {};
  for (const [k, nombre] of Object.entries(SQL)) {
    const b = fs.readFileSync(exigir(path.join(paquete, 'SQL', nombre), 'FALTA_UN_SQL_DEL_PAQUETE'));
    if (sha(b) !== huellas[nombre]) { di(`HUELLA_DISTINTA SQL\\${nombre}`); parar('SQL_ALTERADO'); }
    textos[k] = b.toString('utf8');
  }
  return textos;
};
const leerEntrada = () => {
  if (process.stdin.isTTY) parar('FALTAN_CREDENCIALES');
  let c;
  try { c = JSON.parse(Buffer.from(fs.readFileSync(0, 'latin1').replace(/[^A-Za-z0-9+/=]/g, ''), 'base64').toString('utf8')); } catch (e) { parar('FALTAN_CREDENCIALES'); }
  if (!c || !c.u || !c.p) parar('FALTAN_CREDENCIALES');
  return c;
};

const conectarRds = (raiz) => async (cred, lectura) => {
  const back = createRequire(exigir(path.join(raiz, 'BACKEND', 'package.json'), 'FALTA_BACKEND'));
  const env = back('dotenv').parse(fs.readFileSync(exigir(path.join(raiz, 'CONFIG', 'prevalidacion.env'), 'FALTA_PREVALIDACION_ENV')));
  const ca = fs.readFileSync(exigir(path.join(raiz, 'CONFIG', 'rds-global-bundle.pem'), 'FALTA_CERTIFICADO_RDS'));
  const host = String(env.DB_HOST || '').trim(), base = String(env.DB_NAME || '').trim(), app = String(env.DB_USER || '').trim();
  for (const s of [cred.p, env.DB_PASSWORD, host, cred.u, app]) for (const v of [s, ascii(s)]) if (v && !secretos.includes(v)) secretos.push(v);
  if (!/^[a-z0-9.-]+\.rds\.amazonaws\.com$/i.test(host) || base !== 'inspeccion') parar('PERFIL_NO_VERIFICADO');
  if (cred.u === app) parar('ES_LA_CUENTA_DE_LA_APLICACION');
  const { Client } = back('pg');
  const db = new Client({ host, port: Number(env.DB_PORT || 5432), database: base, user: cred.u, password: cred.p,
    ssl: { ca, rejectUnauthorized: true }, connectionTimeoutMillis: 10000, application_name: 'faregas_021',
    options: `-c statement_timeout=120000 -c lock_timeout=5000 -c default_transaction_read_only=${lectura ? 'on' : 'off'}` });
  db.on('error', () => {});
  await db.connect();
  try {
    const t = db.connection.stream;
    const { rows: [i] } = await db.query(`SELECT current_database() AS base, current_setting('default_transaction_read_only') AS lectura,
      pg_is_in_recovery() AS replica, EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rds_superuser') AS rds,
      (SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()) AS tls, current_user AS cuenta`);
    const tls = i.tls === true && t.encrypted === true && t.authorized === true;
    if (i.base !== 'inspeccion' || !i.rds || i.replica || !tls || i.lectura !== (lectura ? 'on' : 'off')) parar('IDENTIDAD_NO_VERIFICADA');
    if (i.cuenta === app) parar('ES_LA_CUENTA_DE_LA_APLICACION');
  } catch (e) { await db.end().catch(() => {}); throw e; }
  return db;
};

// Estructura, duenos y permisos de todo lo que no es fg_*: FARENET, FARECOM y cualquier otro sistema de la misma base. Solo lee catalogos.
const AJENOS = `WITH rel AS (
    SELECT c.oid, n.nspname || '.' || c.relname AS nombre, c.relkind, c.relowner::regrole::text AS dueno, c.relacl::text AS acl
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' AND c.relname !~ '^fg_' AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
  ), x(t) AS (
    SELECT concat_ws('|', 'R', nombre, relkind, dueno, acl) FROM rel
    UNION ALL SELECT concat_ws('|', 'A', nombre, a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull, a.attacl::text)
      FROM rel JOIN pg_attribute a ON a.attrelid = rel.oid AND a.attnum > 0 AND NOT a.attisdropped
    UNION ALL SELECT concat_ws('|', 'V', nombre, md5(pg_get_viewdef(rel.oid))) FROM rel WHERE relkind IN ('v', 'm')
    UNION ALL SELECT concat_ws('|', 'K', nombre, k.conname, pg_get_constraintdef(k.oid)) FROM rel JOIN pg_constraint k ON k.conrelid = rel.oid
    UNION ALL SELECT concat_ws('|', 'I', nombre, pg_get_indexdef(i.indexrelid)) FROM rel JOIN pg_index i ON i.indrelid = rel.oid
    UNION ALL SELECT concat_ws('|', 'T', nombre, pg_get_triggerdef(g.oid), g.tgenabled) FROM rel JOIN pg_trigger g ON g.tgrelid = rel.oid AND NOT g.tgisinternal
    UNION ALL SELECT concat_ws('|', 'F', n.nspname, p.proname, pg_get_function_identity_arguments(p.oid), md5(p.prosrc), p.proowner::regrole, p.proacl::text)
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' AND p.proname !~ '^fg_'
    UNION ALL SELECT concat_ws('|', 'N', nspname, nspowner::regrole, nspacl::text) FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname <> 'information_schema'
  ) SELECT md5(COALESCE(string_agg(t, E'\\n' ORDER BY t COLLATE "C"), '')) AS huella FROM x`;

const consultas = async (db, texto) => [].concat(await db.query(texto)).filter((r) => r.command === 'SELECT').map((r) => r.rows);
const instalada = async (db) => (await db.query(`SELECT obj_description(to_regproc('public.fg_chip_pendiente_guardia'), 'pg_proc') = 'FAREGAS_CENTRAL021' AS si`)).rows[0].si === true;
const controles = async (db, texto, esperados, code) => {
  const [filas, [foto]] = await consultas(db, texto);
  filas.forEach((f) => di(`${f.resultado.padEnd(8)} ${f.control}`));
  if (filas.length !== esperados || filas.some((f) => f.resultado !== 'OK')) parar(code);
  return { ...foto, huella_objetos_ajenos: (await db.query(AJENOS)).rows[0].huella };
};
const comparar = (antes, ahora) => {
  const distintas = Object.keys(antes).filter((k) => String(antes[k]) !== String(ahora[k]));
  for (const k of Object.keys(antes)) di(`${distintas.includes(k) ? 'DISTINTA' : 'IGUAL   '} ${k}`);
  if (!distintas.length) return true;
  di(`HUELLAS_DISTINTAS: ${distintas.join(', ')}`);
  di('Si alguien uso FAREGAS durante la migracion, es lo esperado. Si nadie opero, no continue y revise.');
  process.exitCode = 2;
  return false;
};

/** Copia a disco las tablas que se tocan, vuelve a leer el archivo y lo compara con lo que calcula la base en la misma foto. */
const respaldar = async (db, carpeta, motivo) => {
  fs.mkdirSync(carpeta, { recursive: true });
  const archivo = path.join(carpeta, `respaldo-${motivo}-${sello()}.json`);
  const esperado = {}, tablas = {};
  let definiciones;
  await db.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try {
    for (const t of RESPALDO) {
      const orden = 'ORDER BY to_jsonb(x)::text COLLATE "C"';
      tablas[t] = (await db.query(`SELECT to_jsonb(x)::text AS f FROM public.${t} x ${orden}`)).rows.map((r) => r.f);
      esperado[t] = (await db.query(`SELECT count(*)::int AS n, md5(COALESCE(string_agg(to_jsonb(x)::text, E'\\n' ${orden}), '')) AS h FROM public.${t} x`)).rows[0];
    }
    definiciones = (await db.query(`SELECT 'FUNCION' AS tipo, p.proname::text AS nombre, pg_get_functiondef(p.oid) AS definicion FROM pg_proc p
        WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^fg_' AND p.prokind = 'f'
      UNION ALL SELECT 'DISPARADOR', c.relname || '.' || g.tgname, pg_get_triggerdef(g.oid) FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid
        WHERE NOT g.tgisinternal AND c.relname ~ '^fg_'
      UNION ALL SELECT 'RESTRICCION', k.conrelid::regclass || '.' || k.conname, pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = ANY($1::regclass[])
      UNION ALL SELECT 'PRIVILEGIOS', c.relname, c.relacl::text FROM pg_class c WHERE c.oid = ANY($1::regclass[]) ORDER BY 1, 2`,
    [RESPALDO.map((t) => 'public.' + t)])).rows;
  } finally { await db.query('ROLLBACK').catch(() => {}); }
  const fd = fs.openSync(archivo, 'wx');
  try { fs.writeFileSync(fd, JSON.stringify({ migracion: '021', motivo, fecha: new Date().toISOString(), tablas, definiciones })); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  const crudo = fs.readFileSync(archivo), leido = JSON.parse(crudo.toString('utf8'));
  for (const t of RESPALDO) {
    const h = crypto.createHash('md5').update(leido.tablas[t].join('\n')).digest('hex');
    if (leido.tablas[t].length !== esperado[t].n || h !== esperado[t].h) parar('RESPALDO_NO_VERIFICADO');
  }
  fs.writeFileSync(archivo + '.sha256', `${sha(crudo)}  ${path.basename(archivo)}\n`);
  di(`RESPALDO_VERIFICADO ${archivo}`);
  di(`  ${RESPALDO.map((t) => `${t}=${esperado[t].n}`).join(' ')}`);
};

const escribir = async (db, texto, parametros) => {
  db.on('notice', (n) => { if (n.severity !== 'DEBUG') di(`BASE: ${limpio(n.message)}`); });
  if (parametros) for (const [clave, valor] of Object.entries(parametros)) await db.query('SELECT set_config($1, $2, false)', [clave, valor]);
  try { return await consultas(db, texto); } catch (e) {
    if (e.severity === 'ERROR') {
      await db.query('ROLLBACK').catch(() => {});
      di('CANCELADO: la transaccion se deshizo completa. No quedo ningun cambio.');
      throw e;
    }
    di('Se corto la conexion durante la escritura. No se sabe si llego a confirmar: use verificar o diagnostico antes de repetir.');
    parar('RESULTADO_DESCONOCIDO');
  }
};

const valor = (v) => (v instanceof Date ? v.toISOString() : ascii(v));
const tabla = (filas) => {
  const columnas = Object.keys(filas[0]).filter((c) => c !== 'seccion');
  const ancho = columnas.map((c) => Math.max(c.length, ...filas.map((f) => valor(f[c]).length)));
  const linea = (celdas) => celdas.map((v, i) => v.padEnd(ancho[i])).join('  ').trimEnd();
  return [...(filas[0].seccion ? [filas[0].seccion] : []), linea(columnas), ...filas.map((f) => linea(columnas.map((c) => valor(f[c]))))];
};
const SECCIONES = ['1 CHIPS POR SEDE', '2 RECEPCIONES DE CHIPS SIN ORIGEN CENTRAL', '3 CODIGOS DE CHIP INGRESADOS DIRECTO', '4 CENTRAL Y SEDE NO COINCIDEN',
  '5 MATERIAL DG SIN ORIGEN CENTRAL', '6 KARDEX DE SEDE', '7 PRODUCTOS POR CANTIDAD'];
const informe = (resultados) => resultados.flatMap((filas, i) => (filas.length ? tabla(filas) : [SECCIONES[i], '(ninguna fila)']).concat(''));

const ejecutar = async ({ raiz, operacion, paquete, autorizacion, entrada, conectar }) => {
  const carpeta = path.join(raiz, 'INSTALL', 'SQL021');
  const usar = async (lectura, f) => {
    const db = await conectar(entrada, lectura);
    try { return await f(db); } finally { await db.end().catch(() => {}); }
  };
  if (CLAVES[operacion] && autorizacion !== CLAVES[operacion]) parar('FALTA_AUTORIZACION');
  const sql = cargarSql(paquete);
  const previa = (db) => controles(db, sql.previa, CONTROLES_PREVIA, 'PREVIA_BLOQUEADA');
  const verificacion = (db) => controles(db, sql.verificacion, CONTROLES_VERIFICACION, 'VERIFICACION_POR_REVISAR');
  const operaciones = {
    previa: () => usar(true, async (db) => {
      await previa(db);
      di(`PREVIA_021_APROBADA ${CONTROLES_PREVIA}/${CONTROLES_PREVIA}. ${await instalada(db) ? 'La 021 ya esta instalada.' : 'No se modifico la base.'}`);
    }),
    migrar: async () => {
      const antes = await usar(true, async (db) => {
        if (await instalada(db)) parar('MIGRACION_021_YA_INSTALADA');
        const foto = await previa(db);
        await respaldar(db, carpeta, 'migrar');
        return foto;
      });
      await usar(false, (db) => escribir(db, sql.migracion));
      di('MIGRACION_021_CONFIRMADA');
      const despues = await usar(true, verificacion);
      if (comparar(antes, despues)) di(`VERIFICACION_021_APROBADA ${CONTROLES_VERIFICACION}/${CONTROLES_VERIFICACION}. Ningun dato cambio.`);
    },
    verificar: () => usar(true, async (db) => {
      if (!await instalada(db)) parar('MIGRACION_021_NO_INSTALADA');
      await verificacion(db);
      di(`VERIFICACION_021_APROBADA ${CONTROLES_VERIFICACION}/${CONTROLES_VERIFICACION}`);
    }),
    diagnostico: () => usar(true, async (db) => {
      const lineas = informe(await consultas(db, sql.diagnostico));
      lineas.forEach((l) => di(l));
      fs.mkdirSync(carpeta, { recursive: true });
      const archivo = path.join(carpeta, `diagnostico-${sello()}.txt`);
      fs.writeFileSync(archivo, lineas.join('\r\n'));
      di(`DIAGNOSTICO_GUARDADO ${archivo}. No se modifico la base.`);
    }),
    revertir: async () => {
      const { solicitud, cantidad, motivo, autoriza } = entrada;
      if (![solicitud, cantidad, motivo, autoriza].every((v) => String(v || '').trim())) parar('FALTAN_DATOS_DE_LA_REVERSION');
      await usar(true, async (db) => {
        if (!await instalada(db)) parar('MIGRACION_021_NO_INSTALADA');
        const recepciones = (await consultas(db, sql.diagnostico))[1];
        const fila = recepciones.find((f) => f.solicitud === String(solicitud).trim().toLowerCase());
        if (!fila) parar('NO_ES_UNA_RECEPCION_SIN_ORIGEN_CENTRAL');
        tabla([fila]).forEach((l) => di(l));
        if (Number(fila.cantidad) !== Number(cantidad)) parar('LA_CANTIDAD_NO_COINCIDE');
        if (fila.se_puede_revertir !== 'SI, COMPLETA') parar('NO_SE_PUEDE_REVERTIR_COMPLETA');
        await respaldar(db, carpeta, 'revertir');
      });
      const [constancia] = (await usar(false, (db) => escribir(db, sql.reversion, {
        'faregas.reversion_autorizada': String(solicitud).trim().toLowerCase(), 'faregas.reversion_motivo': String(motivo).trim(), 'faregas.reversion_autoriza': String(autoriza).trim()
      }))).filter((filas) => filas.length);
      tabla(constancia).forEach((l) => di(l));
      await usar(true, async (db) => informe((await consultas(db, sql.diagnostico)).slice(0, 1)).forEach((l) => di(l)));
      di('REVERSION_REGISTRADA. La recepcion original se conserva y la correccion quedo en el Kardex y en la auditoria.');
    },
    retirar: async () => {
      await usar(true, async (db) => {
        if (!await instalada(db)) parar('MIGRACION_021_NO_INSTALADA');
        await respaldar(db, carpeta, 'retirar');
      });
      await usar(false, (db) => escribir(db, sql.retiro));
      if (await usar(true, instalada)) parar('RETIRO_NO_VERIFICADO');
      di('SQL_021_RETIRADO. La estructura vuelve a la 020. Ningun movimiento cambio.');
    }
  };
  if (!Object.hasOwn(operaciones, operacion || '')) parar('OPERACION_NO_RECONOCIDA');
  await operaciones[operacion]();
};

module.exports = { ejecutar };
if (require.main === module) {
  (async () => {
    const [raiz, operacion, paquete, autorizacion] = process.argv.slice(2);
    if (!raiz || !paquete) parar('OPERACION_NO_RECONOCIDA');
    exigir(path.join(raiz, 'INSTALL'), 'RAIZ_NO_RECONOCIDA');
    await ejecutar({ raiz, operacion, paquete, autorizacion, entrada: leerEntrada(), conectar: conectarRds(raiz) });
  })().catch((e) => {
    const c = String((e && e.code) || '');
    const t = { '28P01': 'CREDENCIAL_RECHAZADA', '28000': 'CUENTA_NO_AUTORIZADA', '55P03': 'TABLA_OCUPADA_SE_PUEDE_REPETIR', '42501': 'LA_CUENTA_NO_TIENE_PERMISO',
      '57014': 'TIEMPO_AGOTADO', ENOTFOUND: 'SERVIDOR_NO_ENCONTRADO', ECONNREFUSED: 'SERVIDOR_NO_ACEPTA_CONEXION' }[c];
    if (e && e.severity && !['28P01', '28000'].includes(c)) di(`BASE: ${c} ${limpio(e.message)}`);
    const sinCodigo = /timeout/i.test(String(e && e.message)) ? 'SERVIDOR_SIN_RESPUESTA' : 'ERROR_NO_IDENTIFICADO';
    di('DETENIDO ' + (t || (/^[A-Z0-9_]{1,60}$/.test(c) ? c : sinCodigo)));
    process.exitCode = 1;
  });
}

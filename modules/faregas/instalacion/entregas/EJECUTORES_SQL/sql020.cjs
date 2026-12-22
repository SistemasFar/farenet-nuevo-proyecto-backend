'use strict';
// FAREGAS 020: ejecutor de la migracion del almacen central desde PowerShell, sin pgAdmin, psql ni consola AWS.
//   node sql020.cjs <raiz> <operacion> <carpeta del ZIP extraido> [autorizacion]
//   previa            SQL 1, solo lectura. Se detiene si un control dice BLOQUEA. Guarda las huellas.
//   migrar            repite el SQL 1, hace y comprueba el respaldo, ejecuta el SQL 2 y verifica. Exige AUTORIZO_SQL_020_FAREGAS
//   verificar         SQL 3, solo lectura. Compara las huellas con las tomadas justo antes de migrar.
//   previa-perfiles   solo el bloque 1 (consulta) del SQL 4, solo lectura.
//   asignar-perfiles  respaldo, SQL 4 y verificacion. Exige AUTORIZO_PERFILES_020_FAREGAS
// La cuenta duena llega por la entrada estandar, en base64: {"u":"...","p":"..."}. No se guarda ni se muestra.
// Conexion: CONFIG\prevalidacion.env y CONFIG\rds-global-bundle.pem, con TLS verificado, igual que en sql017.cjs.
// Los SQL se envian completos y sin cambios: cada uno conserva su propio BEGIN y COMMIT o ROLLBACK.
// No usa red aparte de RDS, no toca servicios, IIS ni procesos, y solo escribe en <raiz>\INSTALL\SQL020.
// Codigos de salida: 0 correcto, 1 detenido, 2 controles correctos pero con huellas distintas.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { createRequire } = require('module');

const SQL = {
  previa: ['1_020_fg_almacen_central_previa.sql', '85685E099A191C234C3F79FC634AFFEAA975C7516C94EF25E8A5D2BD023795F2'],
  migracion: ['2_020_fg_almacen_central.sql', '6F02B9F597468B9A2FE532B22ACBA046E982078D32D701616CB07F80B316E302'],
  verificacion: ['3_020_fg_almacen_central_verificacion.sql', '9DE975FDE9A94DE8FC9B8C836F364A5405F6EA2035F1EF2B6112361B4DD2691C'],
  perfiles: ['4_020_fg_almacen_central_primera_asignacion.sql', 'E7ACACF484E8B40607972FDE5BF9C54E48CB42F0FA3F2F25EA122AC4A127D350']
};
const CONTROLES_PREVIA = 15, CONTROLES_VERIFICACION = 10;
const CLAVES = { migrar: 'AUTORIZO_SQL_020_FAREGAS', 'asignar-perfiles': 'AUTORIZO_PERFILES_020_FAREGAS' };
const PERMISO_CENTRAL = /^FAREGAS_(CHIPS|CORRELATIVOS)_CENTRAL_(VER|RECIBIR|DISTRIBUIR)$/;
// Las tablas existentes que el SQL 2 y el SQL 4 tocan, y las que dependen de ellas.
const RESPALDO = ['fg_permiso', 'fg_perfil', 'fg_perfil_permiso', 'fg_perfil_planta', 'fg_correlativo_certificado_sede', 'fg_correlativo_saldo'];

const [raiz, operacion, paquete, autorizacion] = process.argv.slice(2);
const carpeta = path.join(raiz || '.', 'INSTALL', 'SQL020');
const archivoEstado = path.join(carpeta, 'estado.json');
const secretos = [];
const parar = (code) => { throw Object.assign(new Error(code), { code, propio: true }); };
const di = (t) => console.log(t);
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const ascii = (v) => String(v == null ? '' : v).normalize('NFD').replace(/[^\x20-\x7e]/g, '');
const limpio = (t) => secretos.reduce((s, x) => s.split(x).join('***'), ascii(t)).slice(0, 300);
const exigir = (ruta, code) => { if (!fs.existsSync(ruta)) parar(code); return ruta; };

// Los cuatro SQL deben ser los del ZIP 270CD2D9..., aunque la operacion use uno solo.
const cargarSql = () => {
  const textos = {};
  for (const [k, [nombre, huella]] of Object.entries(SQL)) {
    const ruta = path.join(paquete, 'SQL', nombre);
    if (!fs.existsSync(ruta)) { di(`FALTA SQL\\${nombre}`); parar('NO_ES_LA_CARPETA_DEL_ZIP_270CD2D9'); }
    const b = fs.readFileSync(ruta);
    if (sha(b) !== huella) { di(`HUELLA_DISTINTA SQL\\${nombre}`); parar('SQL_ALTERADO'); }
    textos[k] = b.toString('utf8');
  }
  di('SQL originales: 4/4 huellas correctas');
  return textos;
};
const leerEstado = () => (fs.existsSync(archivoEstado) ? JSON.parse(fs.readFileSync(archivoEstado, 'utf8')) : {});
const guardarEstado = (cambios) => {
  fs.mkdirSync(carpeta, { recursive: true });
  fs.writeFileSync(archivoEstado + '.tmp', JSON.stringify({ ...leerEstado(), ...cambios }, null, 2));
  fs.renameSync(archivoEstado + '.tmp', archivoEstado);
};
const leerCredencial = () => {
  if (process.stdin.isTTY) parar('FALTAN_CREDENCIALES');
  let c;
  try { c = JSON.parse(Buffer.from(fs.readFileSync(0, 'latin1').replace(/[^A-Za-z0-9+/=]/g, ''), 'base64').toString('utf8')); } catch (e) { parar('FALTAN_CREDENCIALES'); }
  if (!c || !c.u || !c.p) parar('FALTAN_CREDENCIALES');
  return c;
};

const conectar = async (cred, lectura) => {
  const back = createRequire(exigir(path.join(raiz, 'BACKEND', 'package.json'), 'FALTA_BACKEND'));
  const env = back('dotenv').parse(fs.readFileSync(exigir(path.join(raiz, 'CONFIG', 'prevalidacion.env'), 'FALTA_PREVALIDACION_ENV')));
  const ca = fs.readFileSync(exigir(path.join(raiz, 'CONFIG', 'rds-global-bundle.pem'), 'FALTA_CERTIFICADO_RDS'));
  const host = String(env.DB_HOST || '').trim(), base = String(env.DB_NAME || '').trim(), app = String(env.DB_USER || '').trim();
  for (const s of [cred.p, env.DB_PASSWORD, host, cred.u, app]) for (const v of [s, ascii(s)]) if (v && !secretos.includes(v)) secretos.push(v);
  if (!/^[a-z0-9.-]+\.rds\.amazonaws\.com$/i.test(host) || base !== 'inspeccion') parar('PERFIL_NO_VERIFICADO');
  if (cred.u === app) parar('ES_LA_CUENTA_DE_LA_APLICACION');
  const { Client } = back('pg');
  const db = new Client({ host, port: Number(env.DB_PORT || 5432), database: base, user: cred.u, password: cred.p,
    ssl: { ca, rejectUnauthorized: true }, connectionTimeoutMillis: 10000, application_name: 'faregas_020',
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
const usar = async (cred, lectura, f) => {
  const db = await conectar(cred, lectura);
  try { return await f(db); } finally { await db.end().catch(() => {}); }
};
const consultas = async (db, texto) => [].concat(await db.query(texto)).filter((r) => r.command === 'SELECT').map((r) => r.rows);
const mostrar = (filas) => filas.forEach((f) => di(`${f.resultado.padEnd(8)} ${f.control}`));
const todoOk = (filas, n) => filas.length === n && filas.every((f) => f.resultado === 'OK');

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
  ) SELECT md5(COALESCE(string_agg(t, E'\\n' ORDER BY t COLLATE "C"), '')) AS huella, (SELECT count(*)::int FROM rel) AS objetos FROM x`;
const ajenos = async (db) => (await db.query(AJENOS)).rows[0];
const instalada = async (db) => (await db.query(`SELECT obj_description(to_regclass('public.fg_chip_almacen_central'), 'pg_class') = 'FAREGAS_ALMACEN020'
  AND obj_description(to_regclass('public.fg_almacen_central_movimiento'), 'pg_class') = 'FAREGAS_ALMACEN020' AS si`)).rows[0].si === true;

const ejecutarPrevia = async (db, sql) => {
  const [controles, foto] = await consultas(db, sql.previa);
  mostrar(controles);
  if (!todoOk(controles, CONTROLES_PREVIA)) parar('PREVIA_BLOQUEADA');
  const a = await ajenos(db);
  return { ...foto[0], huella_objetos_ajenos: a.huella, objetos_ajenos: a.objetos };
};
const ejecutarVerificacion = async (db, sql) => {
  const [controles, asignados, foto] = await consultas(db, sql.verificacion);
  mostrar(controles);
  if (!todoOk(controles, CONTROLES_VERIFICACION)) parar('VERIFICACION_POR_REVISAR');
  const a = await ajenos(db);
  return { asignados, foto: { ...foto[0], huella_objetos_ajenos: a.huella, objetos_ajenos: a.objetos } };
};
/** Muestra cada huella anterior y posterior. Devuelve los nombres de las que cambiaron. */
const comparar = (antes, ahora, tras4) => {
  const distintas = [];
  for (const k of Object.keys(antes)) {
    const igual = String(antes[k]) === String(ahora[k]);
    const por4 = !igual && k === 'huella_permisos' && tras4 && tras4 === ahora[k];
    if (!igual && !por4) distintas.push(k);
    di(`${igual ? 'IGUAL   ' : por4 ? 'SQL 4   ' : 'DISTINTA'} ${k}: ${antes[k]}${igual ? '' : ` -> ${ahora[k]}`}`);
  }
  return distintas;
};
const avisarDistintas = (distintas) => {
  di(`HUELLAS_DISTINTAS: ${distintas.join(', ')}`);
  di('Si FAREGAS u otro sistema estuvo en uso entre las dos fotos, es lo esperado. Si nadie opero, no continue y revise.');
  process.exitCode = 2;
};

/** Copia a disco las tablas que se tocan, vuelve a leer el archivo y lo compara con lo que calcula la base en la misma foto. */
const respaldar = async (db, motivo) => {
  fs.mkdirSync(carpeta, { recursive: true });
  const archivo = path.join(carpeta, `respaldo-${motivo}-${new Date().toISOString().replace(/\D/g, '').slice(0, 17)}.json`);
  const esperado = {}, tablas = {};
  let definiciones;
  await db.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try {
    for (const t of RESPALDO) {
      const orden = 'ORDER BY to_jsonb(x)::text COLLATE "C"';
      tablas[t] = (await db.query(`SELECT to_jsonb(x)::text AS f FROM public.${t} x ${orden}`)).rows.map((r) => r.f);
      esperado[t] = (await db.query(`SELECT count(*)::int AS n, md5(COALESCE(string_agg(to_jsonb(x)::text, E'\\n' ${orden}), '')) AS h FROM public.${t} x`)).rows[0];
    }
    definiciones = (await db.query(`SELECT 'FUNCION' AS tipo, p.proname AS nombre, pg_get_functiondef(p.oid) AS definicion FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname ~ '^fg_' AND p.prokind = 'f'
      UNION ALL SELECT 'DISPARADOR', c.relname || '.' || g.tgname, pg_get_triggerdef(g.oid) FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid
        WHERE NOT g.tgisinternal AND c.relname ~ '^fg_'
      UNION ALL SELECT 'PRIVILEGIOS', c.relname, c.relacl::text FROM pg_class c WHERE c.oid = ANY($1::regclass[]) ORDER BY 1, 2`,
    [RESPALDO.map((t) => 'public.' + t)])).rows;
  } finally { await db.query('ROLLBACK').catch(() => {}); }
  const fd = fs.openSync(archivo, 'wx');
  try { fs.writeFileSync(fd, JSON.stringify({ migracion: '020', motivo, fecha: new Date().toISOString(), tablas, definiciones })); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  const crudo = fs.readFileSync(archivo), leido = JSON.parse(crudo.toString('utf8'));
  for (const t of RESPALDO) {
    const h = crypto.createHash('md5').update(leido.tablas[t].join('\n')).digest('hex');
    if (leido.tablas[t].length !== esperado[t].n || h !== esperado[t].h) parar('RESPALDO_NO_VERIFICADO');
  }
  const huella = sha(crudo);
  fs.writeFileSync(archivo + '.sha256', `${huella}  ${path.basename(archivo)}\n`);
  di(`RESPALDO_VERIFICADO ${archivo}`);
  di(`  ${RESPALDO.map((t) => `${t}=${esperado[t].n}`).join(' ')}`);
  di(`  SHA256 ${huella}`);
  return leido;
};

/** La sesion de escritura recibe unicamente el archivo SQL original. */
const escribir = async (cred, texto) => usar(cred, false, async (db) => {
  db.on('notice', (n) => { if (n.severity !== 'DEBUG') di(`BASE: ${limpio(n.message)}`); });
  try { return await consultas(db, texto); } catch (e) {
    if (e.severity === 'ERROR') {
      await db.query('ROLLBACK').catch(() => {});
      di('CANCELADO: la transaccion del SQL se deshizo completa. No quedo ningun cambio.');
      throw e;
    }
    di('Se corto la conexion durante la escritura. No se sabe si llego a confirmar: ejecute la operacion verificar antes de repetir.');
    parar('RESULTADO_DESCONOCIDO');
  }
});

const vistaPerfiles = async (db, sql) => {
  const inicio = sql.perfiles.indexOf('-- 1. Vista previa'), fin = sql.perfiles.indexOf('-- 2. Asignacion.');
  const bloque = inicio >= 0 && fin > inicio ? sql.perfiles.slice(inicio, fin).replace(/^--.*$/gm, '').trim() : '';
  if (!/^SELECT\b[^;]*;$/.test(bloque)) parar('BLOQUE_DE_CONSULTA_NO_RECONOCIDO');
  const { rows } = await db.query(bloque);
  di(`${'PERFIL'.padEnd(26)} ${'USUARIOS'.padEnd(9)} ${'CHIPS'.padEnd(6)} ${'CORRELATIVOS'.padEnd(13)} NOMBRE`);
  for (const r of rows) di(`${ascii(r.clave).padEnd(26)} ${String(r.usuarios).padEnd(9)} ${r.central_chips.padEnd(6)} ${r.central_correlativos.padEnd(13)} ${ascii(r.nombre)}`);
  return rows.map((r) => [r.clave, r.central_chips, r.central_correlativos].join('|'));
};
const paresPerfil = async (db) => (await db.query(`SELECT perfil_clave || '|' || permiso_clave AS f FROM public.fg_perfil_permiso`)).rows.map((r) => r.f);

const OPERACIONES = {
  previa: (cred, sql) => usar(cred, true, async (db) => {
    const ya = await instalada(db);
    const foto = await ejecutarPrevia(db, sql);
    for (const [k, v] of Object.entries(foto)) di(`FOTO     ${k}: ${v}`);
    if (ya) di('AVISO: la migracion 020 ya esta instalada. No se reemplazan las huellas guardadas.');
    else guardarEstado({ previa: { fecha: new Date().toISOString(), foto } });
    di(`PREVIA_020_APROBADA ${CONTROLES_PREVIA}/${CONTROLES_PREVIA}. No se modifico la base.`);
  }),
  migrar: async (cred, sql) => {
    const { previa } = leerEstado();
    if (!previa) parar('FALTA_LA_PREVIA');
    const antes = await usar(cred, true, async (db) => {
      if (await instalada(db)) parar('MIGRACION_020_YA_INSTALADA');
      const foto = await ejecutarPrevia(db, sql);
      const movidas = Object.keys(foto).filter((k) => String(foto[k]) !== String(previa.foto[k]));
      if (movidas.length) di(`AVISO: desde la previa del ${previa.fecha} cambiaron por el uso normal: ${movidas.join(', ')}. Se compara con la foto de ahora.`);
      await respaldar(db, 'migrar');
      return foto;
    });
    guardarEstado({ antes: { fecha: new Date().toISOString(), foto: antes }, tras4: null });
    await escribir(cred, sql.migracion);
    di('MIGRACION_020_CONFIRMADA');
    const r = await usar(cred, true, (db) => ejecutarVerificacion(db, sql));
    const distintas = comparar(antes, r.foto);
    if (distintas.length) avisarDistintas(distintas);
    else di(`VERIFICACION_020_APROBADA ${CONTROLES_VERIFICACION}/${CONTROLES_VERIFICACION}. Huellas identicas antes y despues.`);
  },
  verificar: (cred, sql) => usar(cred, true, async (db) => {
    if (!(await instalada(db))) parar('MIGRACION_020_NO_INSTALADA');
    const r = await ejecutarVerificacion(db, sql);
    di(`Permisos del almacen central asignados a perfiles: ${r.asignados.length}`);
    const { antes, tras4 } = leerEstado();
    if (!antes) parar('CONTROLES_CORRECTOS_PERO_FALTAN_LAS_HUELLAS_ANTERIORES');
    di(`Huellas anteriores tomadas el ${antes.fecha}`);
    const distintas = comparar(antes.foto, r.foto, tras4);
    if (distintas.length) avisarDistintas(distintas);
    else di(`VERIFICACION_020_APROBADA ${CONTROLES_VERIFICACION}/${CONTROLES_VERIFICACION}. ${tras4 && tras4 === r.foto.huella_permisos ? 'Solo cambiaron los permisos que agrego el SQL 4.' : 'Huellas identicas antes y despues.'}`);
  }),
  'previa-perfiles': (cred, sql) => usar(cred, true, async (db) => {
    const lista = await vistaPerfiles(db, sql);
    guardarEstado({ perfiles: { fecha: new Date().toISOString(), lista } });
    di('PREVIA_PERFILES_020_LISTA. SI = recibira consultar, recibir y distribuir. No se modifico la base.');
  }),
  'asignar-perfiles': async (cred, sql) => {
    const { perfiles } = leerEstado();
    if (!perfiles) parar('FALTA_PREVIA_PERFILES');
    const antes = await usar(cred, true, async (db) => {
      if (!(await instalada(db))) parar('MIGRACION_020_NO_INSTALADA');
      const lista = await vistaPerfiles(db, sql);
      if (JSON.stringify(lista) !== JSON.stringify(perfiles.lista)) parar('LOS_PERFILES_CAMBIARON_REPITA_PREVIA_PERFILES');
      const { foto } = await ejecutarVerificacion(db, sql);
      await respaldar(db, 'asignar-perfiles');
      return { foto, pares: await paresPerfil(db) };
    });
    await escribir(cred, sql.perfiles);
    di('SQL_4_CONFIRMADO');
    const despues = await usar(cred, true, async (db) => ({ ...(await ejecutarVerificacion(db, sql)), pares: await paresPerfil(db) }));
    const a = new Set(antes.pares), d = new Set(despues.pares);
    const agregados = despues.pares.filter((p) => !a.has(p)).sort(), quitados = antes.pares.filter((p) => !d.has(p));
    agregados.forEach((p) => di(`AGREGADO ${p.replace('|', ' ')}`));
    di(`Permisos agregados: ${agregados.length}. Permisos quitados: ${quitados.length}.`);
    const inesperados = quitados.length || agregados.some((p) => !PERMISO_CENTRAL.test(p.split('|')[1]));
    if (agregados.length && !inesperados) guardarEstado({ tras4: despues.foto.huella_permisos });
    const distintas = comparar(antes.foto, despues.foto, inesperados ? null : despues.foto.huella_permisos);
    if (distintas.length) avisarDistintas(distintas);
    else di(agregados.length ? 'ASIGNACION_PERFILES_020_APROBADA. Los usuarios de esos perfiles deben volver a iniciar sesion.' : 'ASIGNACION_SIN_CAMBIOS.');
  }
};

(async () => {
  if (!raiz || !paquete || !Object.hasOwn(OPERACIONES, operacion || '')) {
    di('Uso: node sql020.cjs <raiz> previa|migrar|verificar|previa-perfiles|asignar-perfiles <carpeta del ZIP extraido> [autorizacion]');
    parar('OPERACION_NO_RECONOCIDA');
  }
  if (CLAVES[operacion] && autorizacion !== CLAVES[operacion]) parar('FALTA_AUTORIZACION');
  exigir(path.join(raiz, 'INSTALL'), 'RAIZ_NO_RECONOCIDA');
  const sql = cargarSql();
  await OPERACIONES[operacion](leerCredencial(), sql);
})().catch((e) => {
  const c = String((e && e.code) || '');
  const t = { '28P01': 'CREDENCIAL_RECHAZADA', '28000': 'CUENTA_NO_AUTORIZADA', '55P03': 'TABLA_OCUPADA_SE_PUEDE_REPETIR', '42501': 'LA_CUENTA_NO_TIENE_PERMISO',
    '57014': 'TIEMPO_AGOTADO', ENOTFOUND: 'SERVIDOR_NO_ENCONTRADO', ECONNREFUSED: 'SERVIDOR_NO_ACEPTA_CONEXION' }[c];
  if (e && e.severity && !['28P01', '28000'].includes(c)) di(`BASE: ${c} ${limpio(e.message)}`);
  const sinCodigo = /timeout/i.test(String(e && e.message)) ? 'SERVIDOR_SIN_RESPUESTA' : 'ERROR_NO_IDENTIFICADO';
  di('DETENIDO ' + (t || (/^[A-Z0-9_]{1,60}$/.test(c) ? c : sinCodigo)));
  process.exitCode = 1;
});

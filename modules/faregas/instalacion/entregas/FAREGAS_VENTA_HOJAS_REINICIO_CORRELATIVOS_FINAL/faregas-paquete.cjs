'use strict';
// FAREGAS: comprueba, en solo lectura, que la base tiene lo que usa esta version: migraciones 018 a 023, sus
// disparadores, los permisos nuevos y los privilegios de la cuenta de la aplicacion.
// Usa la cuenta de la aplicacion (C:\FAREGAS\CONFIG\prevalidacion.env). No escribe nada.
//   previo: antes de instalar, exige la 022 y solo avisa si falta la 023.   estado: exige las dos.
//   modulos: no usa la base. Comprueba que lo instalado tiene cada funcion que usan los archivos del paquete.
const fs = require('fs'), path = require('path');
const { createRequire } = require('module');
const PERMISOS_020 = ['CHIPS', 'CORRELATIVOS'].flatMap((m) => ['VER', 'RECIBIR', 'DISTRIBUIR'].map((a) => `FAREGAS_${m}_CENTRAL_${a}`));
const parar = (code) => { throw Object.assign(new Error(code), { code }); };

const estado = async (db, exigir023 = true) => {
  const { rows: [e] } = await db.query(`SELECT
      (SELECT count(*)::int FROM information_schema.columns WHERE table_schema = 'public' AND (table_name, column_name) IN
        (('fg_planta','telefono'), ('fg_planta','correo'), ('fg_facturacion','sede_nombre_snapshot'), ('fg_facturacion','sede_direccion_snapshot'),
         ('fg_facturacion','sede_telefono_snapshot'), ('fg_facturacion','sede_correo_snapshot'))) AS columnas,
      has_table_privilege(current_user, 'public.fg_planta', 'SELECT') AND has_table_privilege(current_user, 'public.fg_planta', 'UPDATE')
        AND has_table_privilege(current_user, 'public.fg_auditoria_config', 'INSERT')
        AND has_table_privilege(current_user, 'public.fg_auditoria_config', 'SELECT') AS permisos`);
  if (e.columnas !== 6) parar('COLUMNAS_DE_CONTACTO_FALTANTES');
  if (!e.permisos) parar('PERMISOS_DE_CONTACTO_FALTANTES');
  console.log('CONTACTO_SEDES=LISTO (columnas existentes)');
  const { rows: [m] } = await db.query(`SELECT to_regclass('public.fg_chip_inventario_pendiente') IS NOT NULL AS m018,
      obj_description(to_regclass('public.fg_certificado_esquela'), 'pg_class') = 'FAREGAS_ESQUELA019' AS m019,
      obj_description(to_regclass('public.fg_chip_almacen_central'), 'pg_class') = 'FAREGAS_ALMACEN020'
        AND obj_description(to_regclass('public.fg_almacen_central_movimiento'), 'pg_class') = 'FAREGAS_ALMACEN020' AS m020`);
  if (!m.m018) parar('MIGRACION_018_REQUERIDA');
  if (!m.m019) parar('MIGRACION_019_REQUERIDA');
  if (!m.m020) parar('MIGRACION_020_REQUERIDA');
  const { rows: [a] } = await db.query(`SELECT
      (SELECT count(*)::int FROM pg_trigger WHERE tgenabled = 'O' AND tgname IN ('fg_chip_central_aplicar', 'fg_chip_central_inmutable',
        'fg_central_aplicar', 'fg_central_inmutable', 'fg_central_guardia_sede')) AS disparadores,
      (SELECT count(*)::int FROM fg_permiso WHERE activo AND clave = ANY($1)) AS permisos,
      (SELECT count(*)::int FROM fg_perfil_permiso WHERE permiso_clave = ANY($1)) AS asignados,
      (SELECT bool_and(has_table_privilege(current_user, 'public.' || t, p)) FROM (VALUES ('fg_chip_almacen_central', 'SELECT'), ('fg_chip_almacen_central', 'INSERT'),
        ('fg_almacen_central_movimiento', 'SELECT'), ('fg_almacen_central_movimiento', 'INSERT'), ('fg_chip_almacen_central_saldo', 'SELECT'),
        ('fg_almacen_central_saldo', 'SELECT'), ('fg_almacen_central_tramo', 'SELECT')) v(t, p)) AS privilegios`, [PERMISOS_020]);
  if (a.disparadores !== 5 || a.permisos !== 6) parar('MIGRACION_020_INCOMPLETA');
  if (!a.privilegios) parar('PRIVILEGIOS_020_FALTANTES');
  console.log(`MIGRACIONES 018, 019 y 020 VERIFICADAS. Permisos del almacen central asignados a perfiles: ${a.asignados}`);
  const { rows: [n] } = await db.query(`SELECT obj_description(to_regproc('public.fg_chip_pendiente_guardia'), 'pg_proc') = 'FAREGAS_CENTRAL021' AS instalada,
      (SELECT count(*)::int FROM pg_trigger WHERE tgenabled = 'O' AND NOT tgisinternal AND tgname IN ('fg_chip_pendiente_guardia', 'fg_chip_pendiente_inmutable',
        'fg_chip_central_contraparte', 'fg_corr_guardia_origen', 'fg_central_contraparte')) AS disparadores`);
  if (!n.instalada || n.disparadores !== 5) parar('MIGRACION_021_REQUERIDA');
  console.log('MIGRACION 021 VERIFICADA');
  const { rows: [r] } = await db.query(`SELECT
      COALESCE(obj_description(to_regclass('public.fg_correlativo_rectificacion'), 'pg_class') = 'FAREGAS_RECTIFICACION022', false) AS instalada,
      (SELECT count(*)::int FROM pg_trigger WHERE tgenabled = 'O' AND NOT tgisinternal AND tgname IN ('fg_corr_rect_guardia', 'fg_corr_rect_documento_guardia',
        'fg_corr_rect_evento_inmutable', 'fg_central_guardia_rectificacion')) AS disparadores,
      EXISTS (SELECT 1 FROM fg_permiso WHERE activo AND clave = 'FAREGAS_CORRELATIVOS_RECTIFICAR') AS permiso,
      (SELECT string_agg(perfil_clave, ', ' ORDER BY perfil_clave) FROM fg_perfil_permiso WHERE permiso_clave = 'FAREGAS_CORRELATIVOS_RECTIFICAR') AS perfiles`);
  if (!r.instalada) parar('MIGRACION_022_REQUERIDA');
  if (r.disparadores !== 4 || !r.permiso) parar('MIGRACION_022_INCOMPLETA');
  const { rows: [p] } = await db.query(`SELECT bool_and(has_table_privilege(current_user, 'public.fg_correlativo_rectificacion' || t, p)) AS listos FROM (VALUES
      ('', 'SELECT'), ('', 'INSERT'), ('', 'UPDATE'), ('_tramo', 'SELECT'), ('_tramo', 'INSERT'), ('_documento', 'SELECT'),
      ('_documento', 'INSERT'), ('_documento', 'UPDATE'), ('_evento', 'SELECT'), ('_evento', 'INSERT')) v(t, p)
      WHERE has_column_privilege(current_user, 'public.fg_correlativo_rectificacion_tramo', 'nuevo_rango_id', 'UPDATE')`);
  if (!p.listos) parar('PRIVILEGIOS_022_FALTANTES');
  console.log('MIGRACION 022 VERIFICADA. Perfiles con Rectificar correlativos: ' + (r.perfiles || 'ninguno'));
  const { rows: [h] } = await db.query(`SELECT
      COALESCE(obj_description(to_regclass('public.fg_correlativo_ciclo'), 'pg_class') = 'FAREGAS_CICLOS023', false) AS instalada,
      (SELECT count(*)::int FROM pg_trigger WHERE tgenabled = 'O' AND NOT tgisinternal AND tgname IN ('fg_hoja_movimiento_aplicar', 'fg_hoja_movimiento_inmutable',
        'fg_hoja_ingreso_sede', 'fg_hoja_venta_sede', 'fg_hoja_seguir_comprobante', 'fg_corr_reinicio_inmutable', 'fg_corr_ciclo_fijar', 'fg_corr_ciclo_guardia')) AS disparadores,
      (SELECT count(*)::int FROM fg_permiso WHERE activo AND clave = ANY($1)) AS permisos,
      (SELECT string_agg(DISTINCT perfil_clave, ', ') FROM fg_perfil_permiso WHERE permiso_clave = ANY($1)) AS perfiles`,
  [['FAREGAS_HOJAS_ADMINISTRAR', 'FAREGAS_CORRELATIVOS_REINICIAR']]);
  if (!h.instalada) {
    if (exigir023) parar('MIGRACION_023_REQUERIDA');
    console.log('FALTA LA MIGRACION 023: ejecute -Accion MigrarBase antes de -Accion Instalar');
    return;
  }
  if (h.disparadores !== 10 || h.permisos !== 2) parar('MIGRACION_023_INCOMPLETA');
  const { rows: [q] } = await db.query(`SELECT bool_and(has_table_privilege(current_user, 'public.' || t, p)) AS listos FROM (VALUES
      ('fg_hoja_punto_venta', 'INSERT'), ('fg_hoja_taller', 'INSERT'), ('fg_hoja_tipo', 'UPDATE'), ('fg_hoja_ingreso', 'INSERT'), ('fg_hoja_venta', 'INSERT'),
      ('fg_hoja_venta', 'UPDATE'), ('fg_hoja_venta_linea', 'INSERT'), ('fg_hoja', 'INSERT'), ('fg_hoja', 'UPDATE'), ('fg_hoja_movimiento', 'INSERT'),
      ('fg_correlativo_ciclo', 'SELECT'), ('fg_correlativo_ciclo', 'INSERT'), ('fg_correlativo_ciclo', 'UPDATE'), ('fg_correlativo_reinicio', 'INSERT'),
      ('fg_certificado_numero', 'SELECT')) v(t, p)`);
  if (!q.listos) parar('PRIVILEGIOS_023_FALTANTES');
  console.log('MIGRACION 023 VERIFICADA. Perfiles con los permisos nuevos: ' + (h.perfiles || 'ninguno, use -Accion AsignarPermiso'));
};

const conectar = async (raiz) => {
  const back = createRequire(path.join(raiz, 'BACKEND', 'package.json'));
  const env = back('dotenv').parse(fs.readFileSync(path.join(raiz, 'CONFIG', 'prevalidacion.env')));
  const host = String(env.DB_HOST || '').trim(), base = String(env.DB_NAME || '').trim();
  if (!/^[a-z0-9.-]+\.rds\.amazonaws\.com$/i.test(host) || base !== 'inspeccion') parar('PERFIL_NO_VERIFICADO');
  const { Client } = back('pg');
  const db = new Client({ host, port: Number(env.DB_PORT || 5432), database: base, user: env.DB_USER, password: env.DB_PASSWORD,
    ssl: { ca: fs.readFileSync(path.join(raiz, 'CONFIG', 'rds-global-bundle.pem')), rejectUnauthorized: true },
    connectionTimeoutMillis: 10000, application_name: 'faregas_paquete_correcciones',
    options: `-c statement_timeout=30000 -c lock_timeout=5000 -c default_transaction_read_only=on` });
  db.on('error', () => {});
  await db.connect();
  const t = db.connection.stream;
  const { rows: [i] } = await db.query(`SELECT current_database() AS base, current_setting('default_transaction_read_only') AS lectura,
    pg_is_in_recovery() AS replica, EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rds_superuser') AS rds,
    (SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()) AS tls`);
  const tls = i.tls === true && t.encrypted === true && t.authorized === true;
  if (i.base !== 'inspeccion' || !i.rds || i.replica || !tls || i.lectura !== 'on') { await db.end(); parar('IDENTIDAD_NO_VERIFICADA'); }
  console.log(`DESTINO base inspeccion en RDS, TLS verificado, sesion de solo lectura`);
  return db;
};

/** Cada nombre que un archivo del paquete toma de otro debe existir en el, venga del paquete o ya este instalado. */
const modulos = (raiz, paquete) => {
  const rutas = JSON.parse(fs.readFileSync(path.join(paquete, 'MANIFIESTO.json'), 'utf8')).backend.map((f) => f.ruta.replace(/\\/g, '/'));
  const archivo = (rel) => [path.join(paquete, 'BACKEND', rel), path.join(raiz, 'BACKEND', rel)].find((r) => fs.existsSync(r) && fs.statSync(r).isFile());
  const palabra = (n, antes, despues) => new RegExp(antes + n.replace(/\$/g, '\\$&') + despues, 'g');
  const faltan = new Set();
  let revisadas = 0;
  // Tambien lo ya instalado que usa archivos del paquete: un nombre que se retirara dejaria sin arrancar a FAREGAS.
  const entregados = new Set(rutas), otros = [];
  const recorrer = (rel) => {
    for (const e of fs.readdirSync(path.join(raiz, 'BACKEND', rel), { withFileTypes: true })) {
      if (e.isDirectory()) { if (!['tests', 'instalacion', 'node_modules'].includes(e.name)) recorrer(`${rel}/${e.name}`); }
      else if (e.name.endsWith('.js') && !entregados.has(`${rel}/${e.name}`)) otros.push(`${rel}/${e.name}`);
    }
  };
  recorrer('modules/faregas');
  for (const rel of [...rutas, ...otros]) {
    const texto = fs.readFileSync(archivo(rel), 'utf8');
    for (const [, nombres, alias, origen] of texto.matchAll(/^(?:const|let|var)\s+(?:\{([^}]*)\}|(\w+))\s*=\s*require\('(\.[^']+)'\)/gm)) {
      const base = path.posix.join(path.posix.dirname(rel), origen);
      const destino = [base, base + '.js', base + '/index.js', base + '.json'].find(archivo);
      if (!entregados.has(rel) && !entregados.has(destino)) continue;
      if (!destino) { faltan.add(`${rel} necesita ${base}`); continue; }
      if (!destino.startsWith('modules/faregas/')) continue;
      const contenido = fs.readFileSync(archivo(destino), 'utf8');
      const usados = nombres ? nombres.split(',').map((n) => n.split(/[:=]/)[0].trim()).filter(Boolean)
        : [...texto.matchAll(palabra(alias, '(?<![\\w.$/-])', '\\.(\\w+)'))].map((u) => u[1]);
      for (const n of new Set(usados)) {
        revisadas += 1;
        if (!palabra(n, '\\b', '\\b').test(contenido)) faltan.add(`${rel} usa ${n}, que no esta en ${destino}`);
      }
    }
  }
  for (const f of faltan) console.log('FALTA ' + f);
  if (faltan.size) parar('CODIGO_INSTALADO_INCOMPATIBLE');
  console.log(`MODULOS COMPATIBLES: ${revisadas} referencias comprobadas`);
};

const principal = async ([raiz, modo, paquete]) => {
  if (modo === 'modulos') { modulos(raiz, paquete); return; }
  if (!['estado', 'previo'].includes(modo)) parar('MODO_DESCONOCIDO');
  const db = await conectar(raiz);
  try { await estado(db, modo === 'estado'); } finally { await db.end(); }
};

module.exports = { estado };
if (require.main === module) {
  principal(process.argv.slice(2)).catch((e) => {
    const c = String((e && e.code) || '');
    console.log('DETENIDO ' + (/^[A-Z0-9_]{1,60}$/.test(c) ? c : 'ERROR_NO_IDENTIFICADO'));
    process.exitCode = 1;
  });
}

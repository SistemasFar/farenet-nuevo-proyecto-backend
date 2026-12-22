'use strict';
// FAREGAS: estado de la base y carga inicial del contacto de 13 sedes. Usa la cuenta de la aplicacion (C:\FAREGAS\CONFIG\prevalidacion.env).
//   estado   solo lectura: exige las migraciones 018, 019 y 020 y comprueba columnas y privilegios
//   previa   solo lectura: muestra que cambiaria en cada sede
//   cargar   escribe fg_planta.telefono y fg_planta.correo de esas 13 sedes, con auditoria. Exige la clave de autorizacion.
// Repetible: una sede ya cargada, o cuyo contacto edito un administrador en Configuracion > Empresas, no se vuelve a tocar.
// No crea sedes, no cambia nombre, empresa ni estado, y no toca comprobantes.
const fs = require('fs'), path = require('path');
const { createRequire } = require('module');
const CLAVE = 'AUTORIZO_CARGA_INICIAL_CONTACTOS_FAREGAS';
const MARCA = 'CARGA_INICIAL_CONTACTO';
// [codigo real, nombres admitidos, telefono, correo]
const SEDES = [
  ['140', ['ATE'], '953215231', 'cert_ate@faregas.pe'],
  ['139', ['CHORRILLOS'], '953215226', 'cert_chorrillos@faregas.pe'],
  ['13', ['COLINA'], '953215242', 'cert_colina@faregas.pe'],
  ['150', ['FAUCETT'], '953215228', 'cert_faucett@faregas.pe'],
  ['201', ['INDEPENDENCIA'], '953215225', 'cert_independencia@faregas.pe'],
  ['103', ['VICTORIA', 'LA VICTORIA'], '942002705', 'cert_lavictoria@faregas.pe'],
  ['61', ['PIURA'], '953215213', 'cert_piura@faregas.pe'],
  ['290', ['SAN BORJA'], '994991809', 'cert_sanborja@faregas.pe'],
  ['102', ['SAN MIGUEL'], '980871930', 'cer_sanmiguel@faregas.pe'],
  ['138', ['SAN JUAN DE LURIGANCHO', 'SJL'], '953215222', 'citvsjl@faregas.pe'],
  ['98', ['SURCO'], '932601537', 'cert_surco@faregas.pe'],
  ['160', ['SURQUILLO'], '942903484', 'cert_surquillo@faregas.pe'],
  ['133', ['TRENEMAN'], '942902869', 'cert_treneman@faregas.pe']
];
const PERMISOS_020 = ['CHIPS', 'CORRELATIVOS'].flatMap((m) => ['VER', 'RECIBIR', 'DISTRIBUIR'].map((a) => `FAREGAS_${m}_CENTRAL_${a}`));
const parar = (code) => { throw Object.assign(new Error(code), { code }); };
const normal = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/^FAREGAS\s*-?\s*/, '').replace(/\s+/g, ' ').trim();

const estado = async (db) => {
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
};

/** Decide sede por sede. Se detiene si un codigo no corresponde al nombre esperado: nunca adivina. */
const planificar = async (db, bloquear) => {
  const claves = SEDES.map(([key]) => key);
  const { rows } = await db.query(`SELECT key, nombre, telefono, correo, activo FROM fg_planta WHERE key = ANY($1) ORDER BY key${bloquear ? ' FOR UPDATE' : ''}`, [claves]);
  const { rows: previas } = await db.query(`SELECT DISTINCT ON (identificador) identificador, accion FROM fg_auditoria_config
    WHERE entidad = 'SEDE' AND identificador = ANY($1) AND accion = ANY($2) ORDER BY identificador, id DESC`, [claves, [MARCA, 'EDITAR_CONTACTO_SEDE']]);
  const plan = SEDES.map(([key, nombres, telefono, correo]) => {
    const sede = rows.find((r) => r.key === key);
    const previa = previas.find((r) => r.identificador === key);
    const accion = !sede ? 'NO_EXISTE' : !nombres.includes(normal(sede.nombre)) ? 'NOMBRE_DISTINTO'
      : previa ? (previa.accion === MARCA ? 'YA_CARGADA' : 'EDITADA_POR_ADMINISTRADOR') : 'CARGAR';
    return { key, nombre: sede ? sede.nombre : nombres[0], telefono, correo, sede, accion };
  });
  for (const p of plan) {
    const actual = p.sede ? `actual: ${p.sede.telefono || '(vacio)'} / ${p.sede.correo || '(vacio)'}` : 'no esta en fg_planta';
    console.log(`${p.accion} ${p.key} ${p.nombre} | ${actual}${p.accion === 'CARGAR' ? ` | nuevo: ${p.telefono} / ${p.correo}` : ''}`);
  }
  if (plan.some((p) => ['NO_EXISTE', 'NOMBRE_DISTINTO'].includes(p.accion))) parar('SEDES_NO_COINCIDEN');
  return plan.filter((p) => p.accion === 'CARGAR');
};

const cargar = async (db) => {
  await db.query('BEGIN');
  try {
    const pendientes = await planificar(db, true);
    for (const p of pendientes) {
      const r = await db.query('UPDATE fg_planta SET telefono = $1, correo = $2 WHERE key = $3', [p.telefono, p.correo, p.key]);
      if (r.rowCount !== 1) parar('ACTUALIZACION_INESPERADA');
      await db.query(`INSERT INTO fg_auditoria_config (username, entidad, accion, identificador, detalles, planta_key)
        VALUES ('CARGA_INICIAL', 'SEDE', $1, $2::varchar, $3, $2::varchar)`, [MARCA, p.key, JSON.stringify({
        antes: { telefono: p.sede.telefono, correo: p.sede.correo }, despues: { telefono: p.telefono, correo: p.correo } })]);
    }
    await db.query('COMMIT');
    console.log(`CARGA_CONFIRMADA sedes_actualizadas=${pendientes.length} sin_cambios=${SEDES.length - pendientes.length}`);
  } catch (e) { await db.query('ROLLBACK').catch(() => {}); throw e; }
};

const conectar = async (raiz, lectura) => {
  const back = createRequire(path.join(raiz, 'BACKEND', 'package.json'));
  const env = back('dotenv').parse(fs.readFileSync(path.join(raiz, 'CONFIG', 'prevalidacion.env')));
  const host = String(env.DB_HOST || '').trim(), base = String(env.DB_NAME || '').trim();
  if (!/^[a-z0-9.-]+\.rds\.amazonaws\.com$/i.test(host) || base !== 'inspeccion') parar('PERFIL_NO_VERIFICADO');
  const { Client } = back('pg');
  const db = new Client({ host, port: Number(env.DB_PORT || 5432), database: base, user: env.DB_USER, password: env.DB_PASSWORD,
    ssl: { ca: fs.readFileSync(path.join(raiz, 'CONFIG', 'rds-global-bundle.pem')), rejectUnauthorized: true },
    connectionTimeoutMillis: 10000, application_name: 'faregas_paquete_almacen',
    options: `-c statement_timeout=30000 -c lock_timeout=5000 -c default_transaction_read_only=${lectura ? 'on' : 'off'}` });
  db.on('error', () => {});
  await db.connect();
  const t = db.connection.stream;
  const { rows: [i] } = await db.query(`SELECT current_database() AS base, current_setting('default_transaction_read_only') AS lectura,
    pg_is_in_recovery() AS replica, EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rds_superuser') AS rds,
    (SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()) AS tls`);
  const tls = i.tls === true && t.encrypted === true && t.authorized === true;
  if (i.base !== 'inspeccion' || !i.rds || i.replica || !tls || i.lectura !== (lectura ? 'on' : 'off')) { await db.end(); parar('IDENTIDAD_NO_VERIFICADA'); }
  console.log(`DESTINO base inspeccion en RDS, TLS verificado${lectura ? ', sesion de solo lectura' : ''}`);
  return db;
};

const principal = async ([raiz, modo, clave]) => {
  const accion = { estado, previa: (db) => planificar(db, false), cargar }[modo];
  if (!accion) parar('MODO_DESCONOCIDO');
  if (modo === 'cargar' && clave !== CLAVE) parar('AUTORIZACION_REQUERIDA');
  const db = await conectar(raiz, modo !== 'cargar');
  try { await accion(db); } finally { await db.end(); }
};

module.exports = { SEDES, estado, planificar, cargar };
if (require.main === module) {
  principal(process.argv.slice(2)).catch((e) => {
    const c = String((e && e.code) || '');
    console.log('DETENIDO ' + (/^[A-Z0-9_]{1,60}$/.test(c) ? c : 'ERROR_NO_IDENTIFICADO'));
    process.exitCode = 1;
  });
}

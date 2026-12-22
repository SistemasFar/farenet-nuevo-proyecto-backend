'use strict';
// FAREGAS esquela e inventario por sede. Solo lectura con la cuenta de la aplicacion (C:\FAREGAS\CONFIG\prevalidacion.env):
// transaccion READ ONLY y default_transaction_read_only=on. Nunca muestra servidor, usuario, contrasena ni datos personales.
//   estado     018 instalada; informa si la 019 esta PENDIENTE o VERIFICADA (no falla si falta la 019)
//   estado019  exige 018 y 019 completas y que la aplicacion pueda leer y grabar las tablas nuevas
const fs = require('fs'), path = require('path');
const { createRequire } = require('module');
const [raiz, modo] = process.argv.slice(2);
const parar = (code) => { throw { code }; };
const back = createRequire(path.join(raiz, 'BACKEND', 'package.json'));
const conectar = async () => {
  const env = back('dotenv').parse(fs.readFileSync(path.join(raiz, 'CONFIG', 'prevalidacion.env')));
  const host = String(env.DB_HOST || '').trim(), base = String(env.DB_NAME || '').trim();
  if (!/^[a-z0-9.-]+\.rds\.amazonaws\.com$/i.test(host) || base !== 'inspeccion') parar('PERFIL_NO_VERIFICADO');
  const { Client } = back('pg');
  const db = new Client({ host, port: Number(env.DB_PORT || 5432), database: base, user: env.DB_USER, password: env.DB_PASSWORD,
    ssl: { ca: fs.readFileSync(path.join(raiz, 'CONFIG', 'rds-global-bundle.pem')), rejectUnauthorized: true },
    connectionTimeoutMillis: 10000, application_name: 'faregas_esquela_inventario',
    options: '-c statement_timeout=120000 -c lock_timeout=5000 -c default_transaction_read_only=on' });
  db.on('error', () => {});
  await db.connect();
  const t = db.connection.stream;
  const { rows: [i] } = await db.query(`SELECT current_database() AS base, current_setting('default_transaction_read_only') AS lectura,
    pg_is_in_recovery() AS replica, EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rds_superuser') AS rds,
    (SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()) AS tls`);
  const tls = i.tls === true && t.encrypted === true && t.authorized === true;
  if (i.base !== 'inspeccion' || !i.rds || i.replica || !tls || i.lectura !== 'on') { await db.end(); parar('IDENTIDAD_NO_VERIFICADA'); }
  console.log('DESTINO base inspeccion en RDS, TLS verificado, sesion de solo lectura');
  return db;
};
const enLectura = async (f) => {
  const db = await conectar();
  try {
    await db.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const { rows: [r] } = await db.query("SELECT current_setting('transaction_read_only') AS ro");
    if (r.ro !== 'on') parar('TRANSACCION_NO_ES_DE_LECTURA');
    return await f(db);
  } finally { await db.query('ROLLBACK').catch(() => {}); await db.end(); }
};
const TIPO_019 = 'cdbb68b11fb6c4ccd70e076ed2bb68a0', DOCS_019 = '8779323a4b397c812493175944209f5c';
const PERMISOS = ['FAREGAS_ESQUELA_REGISTRAR', 'FAREGAS_ESQUELA_EMITIR', 'FAREGAS_ESQUELA_DOCUMENTOS', 'FAREGAS_ESQUELA_HISTORIAL'];
const estado = async (db) => {
  const { rows: [t] } = await db.query("SELECT to_regclass('public.fg_chip_inventario_pendiente') AS tabla");
  if (!t.tabla) parar('MIGRACION_018_REQUERIDA');
  const { rows: [p] } = await db.query("SELECT has_table_privilege(current_user,'public.fg_chip_inventario_pendiente','SELECT,INSERT') AS ok");
  if (!p.ok) parar('MIGRACION_018_INCOMPLETA');
  console.log('MIGRACION_018=VERIFICADA');
  const { rows: [e] } = await db.query(`SELECT
      obj_description(to_regclass('public.fg_certificado_esquela'), 'pg_class') AS relacion,
      obj_description(to_regclass('public.fg_certificado_esquela_documento'), 'pg_class') AS documento,
      (SELECT md5(pg_get_constraintdef(oid)) FROM pg_constraint WHERE conrelid = 'public.fg_solicitud_operacion'::regclass AND conname = 'ck_fg_solicitud_tipo') AS tipo,
      (SELECT md5(pg_get_constraintdef(oid)) FROM pg_constraint WHERE conrelid = 'public.fg_solicitud_operacion'::regclass AND conname = 'ck_fg_solicitud_documentos') AS docs,
      (SELECT count(*)::int FROM fg_permiso WHERE activo AND clave = ANY($1)) AS permisos,
      (SELECT count(*)::int FROM fg_perfil_permiso WHERE permiso_clave = ANY($1)) AS asignados`, [PERMISOS]);
  if (!e.relacion && !e.documento) {
    console.log('MIGRACION_019=PENDIENTE');
    if (modo === 'estado019') parar('MIGRACION_019_REQUERIDA');
    return;
  }
  const faltas = [];
  if (e.relacion !== 'FAREGAS_ESQUELA019' || e.documento !== 'FAREGAS_ESQUELA019') faltas.push('tablas');
  if (e.tipo !== TIPO_019 || e.docs !== DOCS_019) faltas.push('restricciones de solicitudes');
  if (e.permisos !== 4) faltas.push('permisos');
  if (!faltas.length) {
    const { rows: [g] } = await db.query(`SELECT
        has_table_privilege(current_user, 'public.fg_certificado_esquela', 'SELECT,INSERT,UPDATE')
        AND has_table_privilege(current_user, 'public.fg_certificado_esquela_documento', 'SELECT,INSERT,UPDATE')
        AND has_sequence_privilege(current_user, 'public.fg_certificado_esquela_id_seq', 'USAGE')
        AND has_sequence_privilege(current_user, 'public.fg_certificado_esquela_documento_id_seq', 'USAGE') AS ok`);
    if (!g.ok) faltas.push('privilegios de la aplicacion');
  }
  faltas.forEach((f) => console.log('FALTA_019 ' + f));
  if (faltas.length) parar('MIGRACION_019_INCOMPLETA');
  console.log(`MIGRACION_019=VERIFICADA permisos_asignados_a_perfiles=${e.asignados}`);
};
(async () => {
  if (['estado', 'estado019'].includes(modo)) await enLectura(estado);
  else parar('MODO_DESCONOCIDO');
})().catch((e) => {
  const c = String((e && e.code) || '');
  console.log('DETENIDO ' + (/^[A-Z0-9_]{1,60}$/.test(c) ? c : 'ERROR_NO_IDENTIFICADO') + (e && e.message && !/password|host|user/i.test(e.message) ? ': ' + String(e.message).slice(0, 200) : ''));
  process.exitCode = 1;
});

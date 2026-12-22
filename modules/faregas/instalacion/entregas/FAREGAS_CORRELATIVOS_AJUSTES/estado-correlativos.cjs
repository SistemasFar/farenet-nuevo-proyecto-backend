'use strict';
// FAREGAS correlativos final. Solo lectura con la cuenta de la aplicacion (C:\FAREGAS\CONFIG\prevalidacion.env):
// transaccion READ ONLY y default_transaction_read_only=on. Nunca muestra servidor, usuario, contrasena ni datos personales.
//   estado            esquema 016/017 completo, Taller GNV/GLP y modo de cada sede
//   diagnostico       causa del 409 por sede (Diagnostico-409-Correlativos-DEMO.sql, sin datos personales)
//   simular-reinicio  simulacion del reinicio controlado con el codigo instalado (no ejecuta nada)
const fs = require('fs'), path = require('path');
const { createRequire } = require('module');
const [raiz, modo] = process.argv.slice(2);
const parar = (code) => { throw { code }; };
const ESQUEMA = {"fg_certificado_numero":["certificado_id","numero","planta_key","vigente"],"fg_certificado_reemplazo":["certificado_id","duplicado_id","html_anterior","id","motivo","numero_anterior","numero_nuevo","orden","planta_key","rango_id","registrado_en","serie","tipo","usuario","version_anterior_id","version_nueva_id"],"fg_correlativo_alerta":["ciclo","clave","creada_en","disponibles","enviada_en","estado","id","intentos","nivel","notificacion_id","planta_key","proximo_intento","recurso","serie","ultimo_error"],"fg_correlativo_certificado_sede":["archivado_en","archivado_motivo","archivado_por","cantidad","codigo_dg","disponibles","documento","estado","fecha_asignacion","fecha_cierre","fecha_creacion","fecha_modificacion","fecha_recepcion","hojas","id","numero_actual","observacion","planta_key","rango_fin","rango_inicio","rango_origen_id","responsable","stickers","tipo_certificado_clave","usuario_registro"],"fg_correlativo_material_pendiente":["cantidad_prevista","cantidad_real","causa","codigo_dg","conciliado_en","conciliado_motivo","conciliado_por","id","movimiento_id","planta_key","recurso","reemplazo_id","registrado_en","usuario"],"fg_correlativo_movimiento":["certificado_id","clave","documento","entrada","id","motivo","movimiento_origen_id","numero_desde","numero_hasta","planta_key","rango_id","recurso","reemplazo_id","registrado_en","saldo_anterior","saldo_posterior","salida","serie","tipo","usuario"],"fg_correlativo_numero_inutilizado":["compensado_por_id","id","movimiento_id","numero","rango_id","serie"],"fg_correlativo_reserva":["actualizada_en","certificado_id","creada_en","duplicado_id","estado","hojas","id","motivo","origen","planta_key","serie","stickers","usuario"],"fg_correlativo_saldo":["ciclo","nivel_alertado","planta_key","recurso","saldo","serie"],"fg_correlativo_sede_config":["activaciones","modificado_en","modo","motivo","planta_key","usuario"],"fg_correlativo_tipo_config":["hojas_obligatorio","hojas_por_certificado","modificado_en","stickers_obligatorio","stickers_por_certificado","tipo_certificado_clave","usuario"]};
const FUNCIONES = ['fg_corr_guardia', 'fg_corr_movimiento_inmutable', 'fg_corr_aplicar_movimiento', 'fg_corr_material_guardia', 'fg_cert_reemplazo_guardia', 'fg_cert_numero_no_reutilizable'];
const back = createRequire(path.join(raiz, 'BACKEND', 'package.json'));
const conectar = async () => {
  const env = back('dotenv').parse(fs.readFileSync(path.join(raiz, 'CONFIG', 'prevalidacion.env')));
  const host = String(env.DB_HOST || '').trim(), base = String(env.DB_NAME || '').trim();
  if (!/^[a-z0-9.-]+\.rds\.amazonaws\.com$/i.test(host) || base !== 'inspeccion') parar('PERFIL_NO_VERIFICADO');
  const { Client } = back('pg');
  const db = new Client({ host, port: Number(env.DB_PORT || 5432), database: base, user: env.DB_USER, password: env.DB_PASSWORD,
    ssl: { ca: fs.readFileSync(path.join(raiz, 'CONFIG', 'rds-global-bundle.pem')), rejectUnauthorized: true },
    connectionTimeoutMillis: 10000, application_name: 'faregas_correlativos_final',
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
const SEDES = `SELECT p.key AS sede, COALESCE(c.modo, 'SIN_CONFIGURACION') AS modo,
  EXISTS (SELECT 1 FROM fg_correlativo_certificado_sede r WHERE r.planta_key = p.key AND r.codigo_dg IS NULL AND r.estado = 'ACTIVO' AND r.numero_actual < r.rango_fin) AS mixto,
  (SELECT string_agg(DISTINCT 'DG-' || r.codigo_dg, ' ') FROM fg_correlativo_certificado_sede r WHERE r.planta_key = p.key AND r.codigo_dg IS NOT NULL
     AND r.estado = 'VIGENTE' AND r.numero_actual < r.rango_fin) AS por_tipo
  FROM fg_planta p LEFT JOIN fg_correlativo_sede_config c ON c.planta_key = p.key ORDER BY p.key`;
const estado = (db) => (async () => {
  const { rows } = await db.query(`SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ANY($1)`, [Object.keys(ESQUEMA)]);
  const hay = new Set(rows.map((r) => r.t + '.' + r.c));
  const faltan = Object.entries(ESQUEMA).flatMap(([t, cs]) => cs.map((c) => t + '.' + c)).filter((x) => !hay.has(x));
  const { rows: fn } = await db.query('SELECT proname FROM pg_proc WHERE proname = ANY($1)', [FUNCIONES]);
  const faltanFn = FUNCIONES.filter((f) => !fn.some((r) => r.proname === f));
  faltan.concat(faltanFn).forEach((x) => console.log('FALTA ' + x));
  console.log(faltan.length + faltanFn.length === 0 ? 'ESQUEMA_016_017=COMPLETO' : 'ESQUEMA_016_017=INCOMPLETO');
  const { rows: talleres } = await db.query(`SELECT 'SERVICIO' AS origen, s.codigo, s.nombre, s.tipo_certificado_clave AS tipo, t.codigo AS dg, s.activo
    FROM fg_servicio s LEFT JOIN fg_tipo_certificado t ON t.clave = s.tipo_certificado_clave
    WHERE s.nombre ILIKE '%taller%' AND (s.nombre ILIKE '%glp%' OR s.nombre ILIKE '%gnv%')
    UNION ALL SELECT 'TARIFA ' || f.planta_key, f.codigo, f.nombre, f.tipo_certificado_clave, t.codigo, f.activo
    FROM fg_tarifa f LEFT JOIN fg_tipo_certificado t ON t.clave = f.tipo_certificado_clave
    WHERE f.nombre ILIKE '%taller%' AND (f.nombre ILIKE '%glp%' OR f.nombre ILIKE '%gnv%') ORDER BY 1, 2`);
  let distintos = 0;
  for (const r of talleres) {
    const esperado = /glp/i.test(r.nombre) ? '41' : '22';
    const ok = String(r.dg) === esperado;
    if (!ok && r.activo) distintos += 1;
    console.log(`TALLER ${r.origen} ${r.codigo} "${r.nombre}" -> ${r.tipo || 'SIN_TIPO'} DG-${r.dg || '?'} ${r.activo ? 'activo' : 'inactivo'} ${ok ? 'OK' : 'REVISAR (esperado DG-' + esperado + ')'}`);
  }
  console.log(distintos === 0 ? 'TALLER_GNV_DG22_GLP_DG41=OK' : 'TALLER_GNV_DG22_GLP_DG41=REVISAR ' + distintos);
  (await db.query(SEDES)).rows.forEach((s) => console.log(`SEDE ${s.sede} ${s.modo} mixto_con_numeros=${s.mixto ? 'si' : 'no'} recepciones_por_tipo=${s.por_tipo || '-'}`));
  if (faltan.length + faltanFn.length) parar('ESQUEMA_INCOMPLETO');
})();
const diagnostico = (db) => (async () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'SQL', 'Diagnostico-409-Correlativos-DEMO.sql'), 'utf8');
  // Se ejecutan solo los SELECT del archivo (sin BEGIN/ROLLBACK, que ya pone esta herramienta). Se omite la consulta de identidad.
  const consultas = sql.replace(/--[^\n]*/g, '').split(/;[ \t]*\r?\n/).map((q) => q.trim()).filter((q) => /^SELECT/i.test(q) && !/current_user/i.test(q));
  const titulos = ['SEDES', 'BORRADORES_COBRADOS_SIN_NUMERO', 'FACTURACION_CON_ERROR_O_PENDIENTE'];
  for (const [n, q] of consultas.entries()) {
    const { rows } = await db.query(q);
    console.log('== ' + (titulos[n] || 'CONSULTA_' + (n + 1)) + ' (' + rows.length + ')');
    rows.forEach((r) => console.log('   ' + Object.entries(r).map(([k, v]) => k + '=' + (v instanceof Date ? v.toISOString() : v)).join(' | ')));
  }
})();
const simular = async () => {
  process.chdir(path.join(raiz, 'BACKEND'));
  process.env.FAREGAS_DB_ENABLED = 'false';
  const reinicio = require(path.join(raiz, 'BACKEND', 'modules', 'faregas', 'services', 'faregas-correlativos-reinicio.service.js'));
  const db = await conectar();
  try {
    const r = await reinicio.reiniciar(db, { ejecutar: false });
    delete r.destino; delete r.fraseConfirmacion;
    console.log(JSON.stringify(r, null, 2));
    console.log(r.ejecutable ? 'REINICIO_SIMULADO: ejecutable cuando Kelly lo autorice' : 'REINICIO_SIMULADO: BLOQUEADO (ver bloqueos)');
  } finally { await db.end(); }
};
(async () => {
  if (modo === 'estado') await enLectura(estado);
  else if (modo === 'diagnostico') await enLectura(diagnostico);
  else if (modo === 'simular-reinicio') await simular();
  else parar('MODO_DESCONOCIDO');
})().catch((e) => {
  const c = String((e && e.code) || '');
  console.log('DETENIDO ' + (/^[A-Z0-9_]{1,60}$/.test(c) ? c : 'ERROR_NO_IDENTIFICADO') + (e && e.message && !/password|host|user/i.test(e.message) ? ': ' + String(e.message).slice(0, 200) : ''));
  process.exitCode = 1;
});

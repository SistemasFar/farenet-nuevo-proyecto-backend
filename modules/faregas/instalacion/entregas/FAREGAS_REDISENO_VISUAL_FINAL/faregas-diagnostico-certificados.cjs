'use strict';
// FAREGAS: diagnostico de certificados que no aparecen en el panel. SOLO LECTURA: no escribe en la base ni en el disco.
//   node faregas-diagnostico-certificados.cjs [sede] [desde AAAA-MM-DD] [hasta AAAA-MM-DD]
// Conexion: la que FAREGAS ya usa (C:\FAREGAS\CONFIG\prevalidacion.env y rds-global-bundle.pem), con TLS verificado y
// sesion de solo lectura. No pide credenciales ni las muestra. Solo consulta tablas fg_ y estadisticas del servidor.
const fs = require('fs'), path = require('path');
const { createRequire } = require('module');

const parar = (code) => { throw Object.assign(new Error(code), { code }); };
const di = (t = '') => console.log(t);
const ascii = (v) => String(v == null ? '-' : v).normalize('NFD').replace(/[^\x20-\x7e]/g, '');
const tabla = (filas, vacio = '  (sin registros)') => {
  if (!filas.length) { di(vacio); return; }
  const cols = Object.keys(filas[0]);
  const ancho = cols.map((c) => Math.min(44, Math.max(c.length, ...filas.map((f) => ascii(f[c]).length))));
  const linea = (celda) => '  ' + cols.map((c, i) => celda(c).slice(0, ancho[i]).padEnd(ancho[i])).join('  ');
  di(linea((c) => c));
  filas.forEach((f) => di(linea((c) => ascii(f[c]))));
};

// El dia del panel: la fecha de emision y, si no hay, el dia de creacion en Lima.
const DIA_PANEL = "COALESCE(c.fecha_emision, (c.fecha_creacion::timestamptz AT TIME ZONE 'America/Lima')::date)";

const diagnosticar = async (db, { sede, desde, hasta }) => {
  const q = async (sql, p = []) => (await db.query(sql, p)).rows;
  // Una seccion sin permiso de lectura no detiene a las demas.
  const seccion = async (titulo, f) => {
    di(); di(titulo);
    try { return await f(); } catch (e) { di(`  NO_DISPONIBLE ${ascii(e.code)} ${ascii(e.message).slice(0, 160)}`); return null; }
  };
  const p = [sede, desde, hasta];
  const r = {};

  await seccion('1. SEDES CON ESE NOMBRE (si hay mas de una, los certificados pueden estar en la otra)', async () => tabla(await q(`
    SELECT p.key AS clave, p.nombre, p.activo, (SELECT count(*) FROM fg_certificado c WHERE c.planta_key = p.key)::int AS certificados
    FROM fg_planta p WHERE p.key ILIKE '%' || $1 || '%' OR p.nombre ILIKE '%' || $1 || '%' ORDER BY p.key`, [sede])));

  const SEDE = `c.planta_key IN (SELECT key FROM fg_planta WHERE key ILIKE '%' || $1 || '%' OR nombre ILIKE '%' || $1 || '%')`;
  await seccion(`2. LO QUE DEBE MOSTRAR EL PANEL: ${sede}, ${desde} a ${hasta}, todos los estados`, async () => {
    const filas = await q(`SELECT c.id, c.numero_certificado AS numero, c.estado, ${DIA_PANEL}::text AS dia, c.usuario_creacion AS creado_por
      FROM fg_certificado c WHERE ${SEDE} AND ${DIA_PANEL} BETWEEN $2::date AND $3::date ORDER BY c.id`, p);
    r.panel = filas.length;
    di(`  TOTAL ${filas.length}`);
    tabla(filas.slice(-60));
  });

  await seccion('3. TODOS LOS CERTIFICADOS QUE EXISTEN EN LA BASE, POR SEDE, ESTADO Y MES', async () => {
    const filas = await q(`SELECT c.planta_key AS sede, c.estado, to_char(${DIA_PANEL}, 'YYYY-MM') AS mes, count(*)::int AS cantidad,
        min(c.id)::int AS id_menor, max(c.id)::int AS id_mayor FROM fg_certificado c GROUP BY 1, 2, 3 ORDER BY 3 DESC, 1, 2 LIMIT 150`);
    tabla(filas);
  });

  await seccion('4. EMITIDOS EN EL PERIODO EN TODAS LAS SEDES, POR OPERADOR', async () => tabla(await q(`
    SELECT c.planta_key AS sede, c.usuario_creacion AS creado_por, count(*)::int AS emitidos,
      min(c.numero_certificado) AS primero, max(c.numero_certificado) AS ultimo
    FROM fg_certificado c WHERE c.numero_certificado IS NOT NULL AND ${DIA_PANEL} BETWEEN $1::date AND $2::date
    GROUP BY 1, 2 ORDER BY 1, 3 DESC`, [desde, hasta])));

  await seccion('5. FECHAS QUE LOS DEJARIAN FUERA DEL FILTRO (misma sede)', async () => {
    const filas = await q(`SELECT c.id, c.numero_certificado AS numero, c.estado, c.fecha_emision::text AS fecha_emision,
        (c.fecha_hora_emision AT TIME ZONE 'America/Lima')::date::text AS dia_real_lima, c.fecha_creacion::text AS creado
      FROM fg_certificado c WHERE ${SEDE} AND NOT (${DIA_PANEL} BETWEEN $2::date AND $3::date)
        AND ((c.fecha_hora_emision AT TIME ZONE 'America/Lima')::date BETWEEN $2::date AND $3::date
          OR c.fecha_creacion::date BETWEEN $2::date AND $3::date) ORDER BY c.id`, p);
    r.fechas = filas.length;
    tabla(filas, '  (ninguno: las fechas no ocultan certificados)');
  });

  await seccion('6. EMISIONES REGISTRADAS EN LA AUDITORIA CUYO CERTIFICADO YA NO EXISTE EN LA BASE', async () => {
    const filas = await q(`SELECT a.certificado_id AS id, COALESCE(a.numero_certificado, a.datos->>'numeroCertificado') AS numero, a.planta_key AS sede,
        a.username AS usuario, a.fecha_evento::text AS emitido
      FROM fg_auditoria_acceso a WHERE a.evento IN ('CERTIFICADO_EMITIDO', 'ESQUELA_CERTIFICADO_EMITIDO') AND a.certificado_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM fg_certificado c WHERE c.id = a.certificado_id) ORDER BY a.fecha_evento`);
    r.borrados = filas.length;
    di(`  TOTAL ${filas.length}`);
    tabla(filas.slice(-100), '  (ninguna: todo lo emitido segun la auditoria sigue en la base)');
  });

  await seccion('7. NUMEROS CONSUMIDOS O FACTURADOS SIN CERTIFICADO EN LA BASE', async () => {
    const filas = await q(`SELECT m.planta_key AS sede, 'DG-' || lpad(COALESCE(cr.codigo_dg, m.serie), 2, '0') AS tipo, m.numero_desde::text AS numero, m.documento,
        m.usuario, m.registrado_en::text AS fecha
      FROM fg_correlativo_movimiento m LEFT JOIN fg_correlativo_certificado_sede cr ON cr.id = m.rango_id
      WHERE m.tipo = 'CONSUMO' AND m.recurso = 'CORRELATIVO' AND m.numero_desde IS NOT NULL
        AND (m.certificado_id IS NULL OR NOT EXISTS (SELECT 1 FROM fg_certificado c WHERE c.id = m.certificado_id)) ORDER BY m.id DESC LIMIT 100`);
    tabla(filas, '  (ninguno)');
  });

  await seccion('8. MOVIMIENTO DE LA TABLA fg_certificado', async () => {
    const [f] = await q(`SELECT (SELECT count(*) FROM fg_certificado)::int AS existen, (SELECT min(id) FROM fg_certificado)::int AS id_menor,
        (SELECT max(id) FROM fg_certificado)::int AS id_mayor, s.n_tup_ins::int AS insertados, s.n_tup_del::int AS eliminados,
        (SELECT stats_reset::text FROM pg_stat_database WHERE datname = current_database()) AS contado_desde
      FROM pg_stat_user_tables s WHERE s.schemaname = 'public' AND s.relname = 'fg_certificado'`);
    Object.assign(r, f);
    tabla([f]);
    const huecos = await q(`SELECT g.desde, g.hasta FROM (SELECT lag(id) OVER (ORDER BY id) + 1 AS desde, id - 1 AS hasta FROM fg_certificado) g
      WHERE g.desde <= g.hasta ORDER BY 1`);
    di(`  Identificadores que faltan entre el menor y el mayor: ${huecos.map((h) => (h.desde === h.hasta ? h.desde : `${h.desde}-${h.hasta}`)).join(', ').slice(0, 900) || 'ninguno'}`);
    di('  Un identificador puede faltar por un registro eliminado o por un intento de creacion que no se guardo.');
  });

  await seccion('9. ELIMINACIONES DE CONFIGURACION REGISTRADAS EN LA AUDITORIA', async () => tabla(await q(`
    SELECT a.fecha::text, a.username AS usuario, a.entidad, a.accion, a.identificador,
      (regexp_match(a.detalles::text, '"certificadosEliminados": ?([0-9]+)'))[1] AS certificados_eliminados
    FROM fg_auditoria_config a WHERE a.accion ~* 'ELIMIN|BORR|DELETE|REINICI' ORDER BY a.id DESC LIMIT 60`)));

  await seccion('10. OTRAS BASES DE FAREGAS EN EL MISMO SERVIDOR (solo nombres, no se abren)', async () => tabla(await q(`
    SELECT datname AS base, datname = current_database() AS en_uso FROM pg_database WHERE NOT datistemplate AND (datname ILIKE '%faregas%' OR datname = current_database()) ORDER BY 1`)));

  di(); di('RESULTADO');
  if (r.borrados > 0) di(`  HAY ${r.borrados} CERTIFICADOS EMITIDOS QUE YA NO ESTAN EN LA BASE. No es un filtro: ver secciones 6, 8 y 9.`);
  if (r.fechas > 0) di(`  HAY ${r.fechas} CERTIFICADOS OCULTOS POR SU FECHA. Ver seccion 5.`);
  if (r.borrados === 0 && r.fechas === 0) di('  TODO LO QUE LA AUDITORIA REGISTRA COMO EMITIDO SIGUE EN LA BASE. Compare el total de la seccion 2 con el panel y busque los demas en la 3 y la 4.');
  di('  DIAGNOSTICO_TERMINADO. No se modifico nada.');
  return r;
};

const raizFaregas = 'C:\\FAREGAS';
/** Solo nombre de base y si el servidor es el mismo; nunca usuario, clave ni direccion. */
const configuraciones = (raiz, leer, principal) => {
  const archivos = [path.join(raiz, 'BACKEND', '.env')];
  const dir = path.join(raiz, 'CONFIG');
  for (const f of fs.readdirSync(dir)) if (/\.env$/i.test(f)) archivos.push(path.join(dir, f));
  const filas = [];
  for (const a of archivos) {
    let e;
    try { e = leer(fs.readFileSync(a)); } catch (x) { continue; }
    if (e.DB_NAME) filas.push({ archivo: path.relative(raiz, a), base: e.DB_NAME, mismo_servidor: String(e.DB_HOST || '').trim() === principal.DB_HOST.trim() ? 'SI' : 'NO' });
  }
  di(); di('0. BASE CONFIGURADA EN CADA ARCHIVO DE FAREGAS'); tabla(filas);
};

const conectar = async (raiz) => {
  const back = createRequire(path.join(raiz, 'BACKEND', 'package.json'));
  const env = back('dotenv').parse(fs.readFileSync(path.join(raiz, 'CONFIG', 'prevalidacion.env')));
  const host = String(env.DB_HOST || '').trim(), base = String(env.DB_NAME || '').trim();
  if (!/^[a-z0-9.-]+\.rds\.amazonaws\.com$/i.test(host) || !base) parar('PERFIL_NO_VERIFICADO');
  const { Client } = back('pg');
  const db = new Client({ host, port: Number(env.DB_PORT || 5432), database: base, user: env.DB_USER, password: env.DB_PASSWORD,
    ssl: { ca: fs.readFileSync(path.join(raiz, 'CONFIG', 'rds-global-bundle.pem')), rejectUnauthorized: true },
    connectionTimeoutMillis: 10000, application_name: 'faregas_diagnostico',
    options: '-c statement_timeout=30000 -c lock_timeout=3000 -c default_transaction_read_only=on' });
  db.on('error', () => {});
  await db.connect();
  const { rows: [i] } = await db.query(`SELECT current_setting('default_transaction_read_only') AS lectura, current_setting('TimeZone') AS zona,
    (now() AT TIME ZONE 'America/Lima')::timestamp(0)::text AS lima`);
  if (i.lectura !== 'on') { await db.end(); parar('SESION_NO_ES_DE_SOLO_LECTURA'); }
  di(`BASE ${ascii(base)}, sesion de solo lectura. Hora de Lima ${i.lima}. Zona horaria de la base ${i.zona}`);
  configuraciones(raiz, back('dotenv').parse, env);
  return db;
};

module.exports = { diagnosticar };
if (require.main === module) {
  (async () => {
    const hoy = new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
    const [sede = 'SURQUILLO', desde = `${hoy.slice(0, 8)}01`, hasta = hoy] = process.argv.slice(2);
    if (![desde, hasta].every((f) => /^\d{4}-\d{2}-\d{2}$/.test(f))) parar('FECHA_NO_RECONOCIDA');
    const db = await conectar(raizFaregas);
    try { await diagnosticar(db, { sede, desde, hasta }); } finally { await db.end(); }
  })().catch((e) => {
    const c = String((e && e.code) || '');
    di('DETENIDO ' + (/^[A-Z0-9_]{1,60}$/.test(c) ? c : 'ERROR_NO_IDENTIFICADO'));
    process.exitCode = 1;
  });
}

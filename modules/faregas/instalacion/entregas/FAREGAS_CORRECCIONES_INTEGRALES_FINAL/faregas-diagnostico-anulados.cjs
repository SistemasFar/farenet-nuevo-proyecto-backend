'use strict';
// FAREGAS: certificados que siguen EMITIDO aunque su comprobante ya fue dado de baja o acreditado por completo. SOLO LECTURA.
//   node faregas-diagnostico-anulados.cjs [sede]      (sin sede: todas)
// Conexion: la que FAREGAS ya usa (C:\FAREGAS\CONFIG\prevalidacion.env), con TLS verificado y sesion de solo lectura.
// No corrige nada ni muestra clientes, credenciales ni direcciones.
const fs = require('fs'), path = require('path');
const { createRequire } = require('module');

const parar = (code) => { throw Object.assign(new Error(code), { code }); };
const di = (t = '') => console.log(t);
const ascii = (v) => String(v == null ? '-' : v).normalize('NFD').replace(/[^\x20-\x7e]/g, '');
const tabla = (filas) => {
  if (!filas.length) { di('  (ninguno)'); return; }
  const cols = Object.keys(filas[0]);
  const ancho = cols.map((c) => Math.min(50, Math.max(c.length, ...filas.map((f) => ascii(f[c]).length))));
  const linea = (celda) => '  ' + cols.map((c, i) => celda(c).slice(0, ancho[i]).padEnd(ancho[i])).join('  ');
  di(linea((c) => c));
  filas.forEach((f) => di(linea((c) => ascii(f[c]))));
};

// El comprobante puede estar enlazado al certificado o a la operacion que lo contiene.
const CONSULTA = `
  WITH comprobantes AS (
    SELECT f.id AS facturacion_id, f.certificado_id, f.nro_comprobante, f.importe_total, 1 AS certificados
    FROM fg_facturacion f WHERE f.certificado_id IS NOT NULL
    UNION
    SELECT f.id, d.certificado_id, f.nro_comprobante, f.importe_total,
      (SELECT count(DISTINCT x.certificado_id)::int FROM fg_operacion_detalle x WHERE x.operacion_id = f.operacion_id AND x.certificado_id IS NOT NULL)
    FROM fg_facturacion f JOIN fg_operacion_detalle d ON d.operacion_id = f.operacion_id
    WHERE f.certificado_id IS NULL AND d.certificado_id IS NOT NULL
  )
  SELECT c.id, c.numero_certificado AS certificado, p.nombre AS sede, c.estado, k.nro_comprobante AS comprobante,
    CASE WHEN a.estado = 'ACEPTADO' THEN 'BAJA ACEPTADA' WHEN a.id IS NOT NULL THEN 'BAJA PENDIENTE' ELSE 'NOTA DE CREDITO TOTAL' END AS situacion,
    to_char(COALESCE(a.fecha_aceptacion, a.fecha_creacion, n.fecha)::timestamptz AT TIME ZONE 'America/Lima', 'YYYY-MM-DD HH24:MI') AS fecha_lima,
    COALESCE(s.estado, 'SIN SOLICITUD') AS solicitud, k.certificados
  FROM fg_certificado c
  JOIN comprobantes k ON k.certificado_id = c.id
  LEFT JOIN fg_planta p ON p.key = c.planta_key
  LEFT JOIN LATERAL (SELECT x.* FROM fg_documento_anulacion x WHERE x.facturacion_id = k.facturacion_id AND x.estado IN ('PENDIENTE', 'ACEPTADO')
    ORDER BY (x.estado = 'ACEPTADO') DESC, x.id DESC LIMIT 1) a ON TRUE
  LEFT JOIN LATERAL (SELECT max(x.fecha_creacion) AS fecha, sum(x.importe_total) AS total FROM fg_credito x
    WHERE x.facturacion_id = k.facturacion_id AND x.estado = 'ACEPTADO') n ON TRUE
  LEFT JOIN LATERAL (SELECT x.estado FROM fg_solicitud_operacion x WHERE x.certificado_id = c.id AND x.tipo_operacion IN ('ANULAR_CERTIFICADO', 'ANULAR_AMBOS')
    ORDER BY x.id DESC LIMIT 1) s ON TRUE
  WHERE c.estado = 'EMITIDO' AND (a.id IS NOT NULL OR (k.importe_total > 0 AND n.total >= k.importe_total))
    AND ($1 = '' OR c.planta_key ILIKE '%' || $1 || '%' OR p.nombre ILIKE '%' || $1 || '%')
  ORDER BY 7, c.id`;

const diagnosticar = async (db, sede = '') => {
  const { rows } = await db.query(CONSULTA, [sede]);
  di(); di(`CERTIFICADOS "EMITIDO" CUYO COMPROBANTE YA FUE ANULADO O ACREDITADO POR COMPLETO: ${rows.length}`);
  tabla(rows);
  di();
  di('  certificados = cuantos certificados comparten ese comprobante.');
  di('  Que el comprobante este de baja no prueba por si solo que el certificado deba anularse: puede haberse facturado de nuevo.');
  di('  Para corregir los que correspondan, autorice la lista por escrito. Esta herramienta no cambia datos.');
  const { rows: total } = await db.query(`SELECT c.estado, count(*)::int AS cantidad FROM fg_certificado c GROUP BY 1 ORDER BY 1`);
  di(); di('CERTIFICADOS POR ESTADO (todas las sedes)'); tabla(total);
  di(); di('DIAGNOSTICO_TERMINADO. No se modifico nada.');
  return rows;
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
  const { rows: [i] } = await db.query("SELECT current_setting('default_transaction_read_only') AS lectura");
  if (i.lectura !== 'on') { await db.end(); parar('SESION_NO_ES_DE_SOLO_LECTURA'); }
  di(`BASE ${ascii(base)}, sesion de solo lectura.`);
  // Solo SI o NO: el valor nunca se muestra.
  di(`CONSULTA EXTERNA DE DNI Y RUC (API_DNI_TOKEN en prevalidacion.env): ${String(env.API_DNI_TOKEN || '').trim() ? 'CONFIGURADA' : 'FALTA CONFIGURAR'}`);
  return db;
};

module.exports = { diagnosticar };
if (require.main === module) {
  (async () => {
    const db = await conectar('C:\\FAREGAS');
    try { await diagnosticar(db, String(process.argv[2] || '').trim()); } finally { await db.end(); }
  })().catch((e) => {
    const c = String((e && e.code) || '');
    di('DETENIDO ' + (/^[A-Z0-9_]{1,60}$/.test(c) ? c : 'ERROR_NO_IDENTIFICADO'));
    process.exitCode = 1;
  });
}

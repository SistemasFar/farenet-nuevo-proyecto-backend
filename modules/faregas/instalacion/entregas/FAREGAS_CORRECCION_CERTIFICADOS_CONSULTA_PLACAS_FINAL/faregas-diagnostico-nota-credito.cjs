'use strict';
// FAREGAS: que paso con la nota de credito de un certificado y que hara esta version con el. SOLO LECTURA.
//   node faregas-diagnostico-nota-credito.cjs DG-41-017845      (sin numero: lista los certificados EMITIDO con nota total)
// Conexion: la que FAREGAS ya usa (C:\\FAREGAS\\CONFIG\\prevalidacion.env), con TLS verificado y sesion de solo lectura.
// Usa las mismas reglas que se instalan. No corrige nada ni muestra clientes, credenciales ni direcciones. No llama a NubeFact.
const fs = require('fs'), path = require('path');
const { createRequire } = require('module');
const REGLAS = path.join(__dirname, '..', 'BACKEND', 'modules', 'faregas', 'services');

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

const HORA = (c) => `to_char(${c}::timestamptz AT TIME ZONE 'America/Lima', 'YYYY-MM-DD HH24:MI')`;

const diagnosticar = async (db, numero = '', reglas = REGLAS) => {
  const { ESTADO_NOTA_SQL, NO_ENCONTRADO_EN_NUBEFACT_SQL } = require(path.join(reglas, 'faregas-nubefact-historial.policy.js'));
  const { NOTA_CREDITO_TOTAL_SQL } = require(path.join(reglas, 'faregas-certificado-impresion.policy.js'));
  const { rows: certificados } = await db.query(`
    SELECT c.id, c.numero_certificado AS certificado, p.nombre AS sede, c.estado, v.placa, f.nro_comprobante AS comprobante, f.estado AS estado_comprobante,
      UPPER(f.entorno_facturador) AS entorno, n.nro_comprobante AS nota, n.motivo_codigo AS motivo, n.estado AS nota_guardada, ${ESTADO_NOTA_SQL('n')} AS nota_segun_historial,
      ${NO_ENCONTRADO_EN_NUBEFACT_SQL('credito_id', 'n.id')} AS nota_no_encontrada, (n.enlace_pdf IS NOT NULL) AS nota_con_archivo,
      ABS(n.importe_total - f.importe_total) <= 0.02 AS importe_completo, b.numero AS bloquea_por
    FROM fg_certificado c JOIN fg_facturacion f ON f.certificado_id = c.id JOIN fg_credito n ON n.facturacion_id = f.id
    LEFT JOIN fg_planta p ON p.key = c.planta_key LEFT JOIN fg_certificado_vehiculo v ON v.certificado_id = c.id
    LEFT JOIN LATERAL (${NOTA_CREDITO_TOTAL_SQL('c.id')}) b ON TRUE
    WHERE ($1 = '' AND c.estado = 'EMITIDO' AND LPAD(n.motivo_codigo, 2, '0') IN ('01', '02')) OR UPPER(c.numero_certificado) = UPPER($1)
    ORDER BY c.id, n.id LIMIT 300`, [numero]);
  di(); di(numero ? `CERTIFICADO ${ascii(numero)} Y SUS NOTAS DE CREDITO` : `CERTIFICADOS EMITIDO CON NOTA DE CREDITO TOTAL: ${certificados.length}`);
  tabla(certificados.map(({ id, ...f }) => f));
  if (numero) {
    const { rows: historial } = await db.query(`
      SELECT ${HORA('o.fecha_creacion')} AS fecha_lima, CASE WHEN o.credito_id IS NOT NULL THEN 'NOTA' WHEN o.anulacion_id IS NOT NULL THEN 'BAJA' ELSE 'COMPROBANTE' END AS documento,
        o.operacion, o.estado, o.http_status AS http, o.respuesta->>'codigo' AS codigo, LEFT(COALESCE(o.respuesta->>'errors', o.respuesta->>'sunat_description', o.error), 50) AS respuesta
      FROM fg_documento_electronico_operacion o
      LEFT JOIN fg_credito n ON n.id = o.credito_id LEFT JOIN fg_documento_anulacion a ON a.id = o.anulacion_id
      JOIN fg_facturacion f ON f.id = COALESCE(o.facturacion_id, n.facturacion_id, a.facturacion_id) JOIN fg_certificado c ON c.id = f.certificado_id
      WHERE UPPER(c.numero_certificado) = UPPER($1) ORDER BY o.id`, [numero]);
    di(); di('HISTORIAL CON NUBEFACT'); tabla(historial);
    const { rows: solicitudes } = await db.query(`SELECT ${HORA('s.fecha_creacion')} AS fecha_lima, s.tipo_operacion, s.estado FROM fg_solicitud_operacion s
      JOIN fg_certificado c ON c.id = s.certificado_id WHERE UPPER(c.numero_certificado) = UPPER($1) ORDER BY s.id`, [numero]);
    di(); di('SOLICITUDES'); tabla(solicitudes);
  }
  di();
  di('  bloquea_por = nota que deja el certificado sin ver, imprimir ni descargar con esta version. "-" = sigue disponible.');
  di('  Si nota_guardada es RECHAZADO y nota_segun_historial no, la nota si se genero y una consulta posterior ya no la encontro.');
  di('  Si ambas dicen RECHAZADO, la nota nunca tuvo efecto: use Solicitar invalidacion en el panel de FAREGAS.');
  di(); di('DIAGNOSTICO_TERMINADO. No se modifico nada.');
  return certificados;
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

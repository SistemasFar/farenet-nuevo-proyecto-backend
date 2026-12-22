#requires -Version 5.1
[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$CaPostgres)
$ErrorActionPreference = 'Stop'
$root = 'C:\FAREGAS'
$back = Join-Path $root 'BACKEND'
$perfil = Join-Path $root 'CONFIG\prevalidacion.env'
$ca = (Resolve-Path -LiteralPath $CaPostgres).ProviderPath
$ids = @(Get-NetTCPConnection -LocalPort 3001 -State Listen | Select-Object -ExpandProperty OwningProcess -Unique)
if ($ids.Count -ne 1) { throw 'PROCESO_3001_NO_IDENTIFICADO' }
$proceso = Get-CimInstance Win32_Process -Filter "ProcessId = $($ids[0])"
if ($proceso.Name -ine 'node.exe' -or !(Test-Path -LiteralPath $proceso.ExecutablePath -PathType Leaf)) { throw 'NODE_3001_NO_IDENTIFICADO' }
$js = @'
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');
const [back, perfil, ca] = process.argv.slice(2);
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').toUpperCase();
const local = createRequire(path.join(back, 'package.json'));
const sql = [
    ["documentos", `
        SELECT requested.certificado, c.estado AS estado_certificado,
            f.nro_comprobante, f.tipo_comprobante, f.entorno_facturador, f.proveedor,
            f.estado AS estado_fiscal, f.aceptada_sunat, f.fecha_documento::text,
            (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date::text AS hoy_lima,
            f.fecha_documento::date < (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date AS dia_posterior,
            f.serie_comprobante_id, f.serie IS NOT NULL AND f.numero IS NOT NULL AS tiene_numeracion,
            NULLIF(btrim(f.codigo_hash), '') IS NOT NULL AS tiene_hash,
            NULLIF(btrim(f.enlace_pdf), '') IS NOT NULL AS tiene_pdf,
            NULLIF(btrim(f.enlace_xml), '') IS NOT NULL AS tiene_xml,
            f.id AS facturacion_id
        FROM unnest($1::text[]) AS requested(certificado)
        LEFT JOIN public.fg_certificado c ON c.numero_certificado = requested.certificado
        LEFT JOIN public.fg_facturacion f ON f.certificado_id = c.id
        ORDER BY requested.certificado, f.id`],
    ["solicitudes", `
        SELECT c.numero_certificado, s.id, s.tipo_operacion, s.estado, s.facturacion_id,
            s.fecha_creacion, s.fecha_decision, s.fecha_ejecucion
        FROM public.fg_solicitud_operacion s
        LEFT JOIN public.fg_facturacion f ON f.id = s.facturacion_id
        JOIN public.fg_certificado c ON c.id = COALESCE(s.certificado_id,f.certificado_id)
        WHERE c.numero_certificado = ANY($1::text[])
        ORDER BY s.id DESC LIMIT 80`],
    ["eventos", `
        SELECT c.numero_certificado, e.solicitud_id, e.tipo_evento,
            e.estado_anterior, e.estado_posterior, e.fecha_evento
        FROM public.fg_solicitud_operacion_evento e
        JOIN public.fg_solicitud_operacion s ON s.id = e.solicitud_id
        LEFT JOIN public.fg_facturacion f ON f.id = s.facturacion_id
        JOIN public.fg_certificado c ON c.id = COALESCE(s.certificado_id,f.certificado_id)
        WHERE c.numero_certificado = ANY($1::text[])
        ORDER BY e.id DESC LIMIT 80`],
    ["bajas", `
        SELECT c.numero_certificado, b.id, b.facturacion_id, b.estado, b.aceptada_sunat,
            b.ticket_sunat IS NOT NULL AS tiene_ticket, b.fecha_creacion
        FROM public.fg_documento_anulacion b
        JOIN public.fg_facturacion f ON f.id = b.facturacion_id
        JOIN public.fg_certificado c ON c.id = f.certificado_id
        WHERE c.numero_certificado = ANY($1::text[])
        ORDER BY b.id DESC LIMIT 40`],
    ["notas", `
        SELECT c.numero_certificado, n.id, n.facturacion_id, n.estado, n.motivo_codigo,
            n.nro_comprobante, n.aceptada_sunat, n.intentos,
            NULLIF(btrim(n.enlace_pdf), '') IS NOT NULL AS tiene_pdf,
            NULLIF(btrim(n.enlace_xml), '') IS NOT NULL AS tiene_xml
        FROM public.fg_credito n
        JOIN public.fg_facturacion f ON f.id = n.facturacion_id
        JOIN public.fg_certificado c ON c.id = f.certificado_id
        WHERE c.numero_certificado = ANY($1::text[])
        ORDER BY n.id DESC LIMIT 40`],
    ["cola", `
        SELECT c.numero_certificado, t.id, t.solicitud_id, t.estado,
            CASE WHEN t.ultimo_error_codigo ~ '^[A-Z0-9_]{1,80}$' THEN t.ultimo_error_codigo END AS error_codigo
        FROM public.fg_nota_credito_trabajo t
        JOIN public.fg_certificado c ON c.id = t.certificado_id
        WHERE c.numero_certificado = ANY($1::text[])
        ORDER BY t.id DESC LIMIT 40`]
];
const certificados = ['DG-39-000512', 'DG-41-000517'];
async function run() {
    const env = local('dotenv').parse(fs.readFileSync(perfil));
    const out = { perfil_archivo: {}, sha256: {} };
    const flags = ['NUBEFACT_ENABLED', 'NUBEFACT_ENVIAR_SUNAT', 'NUBEFACT_ENVIAR_CLIENTE',
        'NUBEFACT_NOTAS_RECONCILIATION_ENABLED', 'NUBEFACT_NOTAS_AUTO_EMISSION_ENABLED',
        'FAREGAS_CRON_ENABLED', 'FAREGAS_NOTAS_CREDITO_CRON_DEMO_ENABLED',
        'FAREGAS_NUBEFACT_DEMO_COMPARTIDO', 'FAREGAS_NUBEFACT_DEMO_AUTORIZADO'];
    for (const key of flags) {
        const value = env[key]?.trim().toLowerCase();
        out.perfil_archivo[key] = value === undefined ? 'AUSENTE'
            : ['true', 'false', '1', '0'].includes(value) ? value : 'NO_ESTANDAR';
    }
    const entorno = env.NUBEFACT_ENVIRONMENT?.trim().toUpperCase();
    out.perfil_archivo.NUBEFACT_ENVIRONMENT = entorno === undefined ? 'AUSENTE'
        : ['DEMO', 'PRODUCCION', 'PRODUCTION'].includes(entorno) ? entorno : 'NO_ESTANDAR';
    for (const name of ['faregas-documentos-electronicos.service.js', 'faregas-documento-tributario-policy.js',
        'faregas-comprobante-operabilidad.service.js', 'faregas-nubefact-demo.policy.js',
        'faregas-solicitudes-operacion.service.js', 'faregas-autorizacion-fiscal.service.js',
        'faregas-notas-credito-worker.service.js']) {
        try { out.sha256[name] = sha(path.join(back, 'modules/faregas/services', name)); }
        catch { out.sha256[name] = 'NO_LEGIBLE'; }
    }
    const port = Number(env.DB_PORT || 5432);
    if (env.DB_NAME !== 'inspeccion' || env.DB_USER !== 'faregas_app_user' || !env.DB_PASSWORD
        || !/^[a-z0-9.-]+\.rds\.amazonaws\.com$/i.test(env.DB_HOST || '')
        || !Number.isInteger(port) || port < 1 || port > 65535) throw { code: 'PERFIL_NO_VERIFICADO' };
    const { Client } = local('pg');
    const db = new Client({ host: env.DB_HOST, port, database: env.DB_NAME, user: env.DB_USER,
        password: env.DB_PASSWORD, ssl: { ca: fs.readFileSync(ca), rejectUnauthorized: true },
        options: '-c default_transaction_read_only=on -c statement_timeout=5000 -c lock_timeout=2000',
        connectionTimeoutMillis: 5000, application_name: 'faregas_nc_diagnostico_lectura' });
    await db.connect();
    try {
        await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        for (const [key, statement] of sql) {
            await db.query('SAVEPOINT diagnostico');
            try { out[key] = (await db.query(statement, [certificados])).rows; }
            catch (err) {
                await db.query('ROLLBACK TO SAVEPOINT diagnostico');
                out[key] = { error: /^[A-Z0-9_]{1,80}$/.test(err.code || '') ? err.code : 'CONSULTA_INCOMPLETA' };
            }
            await db.query('RELEASE SAVEPOINT diagnostico');
        }
        await db.query('ROLLBACK');
    } finally { await db.end(); }
    process.stdout.write(JSON.stringify(out, null, 2));
}
run().catch((err) => {
    process.stderr.write(/^[A-Z0-9_]{1,80}$/.test(err.code || '') ? err.code : 'SONDA_INCOMPLETA');
    process.exitCode = 1;
});
'@
$js | & $proceso.ExecutablePath - $back $perfil $ca
if ($LASTEXITCODE -ne 0) { throw 'DIAGNOSTICO_NO_COMPLETADO' }

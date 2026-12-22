#requires -Version 5.1
# Solo lectura: muestra las notas de credito pendientes y cuales se enviarian a NubeFact DEMO al activar.
# Se ejecuta con FAREGAS funcionando. No muestra credenciales ni datos de clientes.
[CmdletBinding()]
param([string]$CaPostgres = 'C:\FAREGAS\CONFIG\rds-global-bundle.pem')
$ErrorActionPreference = 'Stop'
$ca = (Resolve-Path -LiteralPath $CaPostgres).ProviderPath
$ids = @(Get-NetTCPConnection -LocalPort 3001 -State Listen | Select-Object -ExpandProperty OwningProcess -Unique)
if ($ids.Count -ne 1) { throw 'PROCESO_3001_NO_IDENTIFICADO' }
$proceso = Get-CimInstance Win32_Process -Filter "ProcessId = $($ids[0])"
if ($proceso.Name -ine 'node.exe' -or !(Test-Path -LiteralPath $proceso.ExecutablePath -PathType Leaf)) { throw 'NODE_3001_NO_IDENTIFICADO' }
$js = @'
const fs = require('node:fs');
const path = require('node:path');
const [back, perfil, ca] = process.argv.slice(2);
const local = require('node:module').createRequire(path.join(back, 'package.json'));
const sql = `
    SELECT t.id, c.numero_certificado, f.nro_comprobante, t.motivo_codigo, t.estado,
        CASE
            WHEN t.credito_id IS NOT NULL OR EXISTS (SELECT 1 FROM public.fg_credito n WHERE n.facturacion_id = f.id
                AND n.estado IN ('PENDIENTE','PENDIENTE_SUNAT','ACEPTADA','ACEPTADO','ERROR')) THEN 'NO: ya tiene nota'
            WHEN UPPER(BTRIM(COALESCE(f.entorno_facturador,''))) <> 'DEMO' THEN 'NO: no es DEMO'
            WHEN t.estado = 'ERROR' AND t.intentos >= 5 THEN 'NO: intentos agotados'
            WHEN NULLIF(BTRIM(f.codigo_hash),'') IS NULL
                OR (NULLIF(BTRIM(f.enlace_pdf),'') IS NULL AND NULLIF(BTRIM(f.enlace_xml),'') IS NULL) THEN 'NO: comprobante sin respaldo'
            WHEN f.fecha_documento::date >= (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date THEN 'NO: es del mismo dia'
            WHEN t.motivo_codigo = '03' AND LENGTH(COALESCE(t.datos_aprobados->>'descripcionCorregida','')) < 5 THEN 'NO: falta descripcion corregida'
            WHEN EXISTS (SELECT 1 FROM public.fg_documento_anulacion b WHERE b.facturacion_id = f.id
                AND b.estado IN ('BORRADOR','PENDIENTE','ACEPTADO')) THEN 'NO: tiene baja fiscal'
            WHEN (SELECT COUNT(*) FROM public.fg_serie_comprobante s JOIN public.fg_planta p ON p.key = s.planta_key
                WHERE COALESCE(s.empresa_key, p.empresa_key) = f.empresa_key AND s.tipo_comprobante = 'NOTA_CREDITO_' || f.tipo_comprobante
                AND s.proveedor_emision = 'NUBEFACT' AND s.entorno_emision = 'DEMO' AND s.activo AND s.es_predeterminada AND p.activo) <> 1
                THEN 'NO: serie de nota DEMO sin configurar'
            ELSE 'SI'
        END AS se_enviaria
    FROM public.fg_nota_credito_trabajo t
    JOIN public.fg_facturacion f ON f.id = t.facturacion_id
    LEFT JOIN public.fg_certificado c ON c.id = t.certificado_id
    WHERE t.estado NOT IN ('ACEPTADA','RECHAZADA','BLOQUEADA')
    ORDER BY t.id`;
async function run() {
    const env = local('dotenv').parse(fs.readFileSync(perfil));
    if (env.DB_NAME !== 'inspeccion' || env.DB_USER !== 'faregas_app_user' || !env.DB_PASSWORD
        || !/^[a-z0-9.-]+\.rds\.amazonaws\.com$/i.test(env.DB_HOST || '')) throw { code: 'PERFIL_NO_VERIFICADO' };
    const { Client } = local('pg');
    const db = new Client({ host: env.DB_HOST, port: Number(env.DB_PORT || 5432), database: env.DB_NAME, user: env.DB_USER,
        password: env.DB_PASSWORD, ssl: { ca: fs.readFileSync(ca), rejectUnauthorized: true },
        options: '-c default_transaction_read_only=on -c statement_timeout=5000 -c lock_timeout=2000',
        connectionTimeoutMillis: 5000, application_name: 'faregas_nc_cola_lectura' });
    await db.connect();
    try {
        const { rows } = await db.query(sql);
        for (const r of rows) console.log(`COLA ${r.id} | ${r.numero_certificado} | ${r.nro_comprobante} | motivo ${r.motivo_codigo} | ${r.estado} | SE_ENVIARIA ${r.se_enviaria}`);
        console.log(`PENDIENTES ${rows.length} | SE_ENVIARIAN ${rows.filter(r => r.se_enviaria === 'SI').length}`);
    } finally { await db.end(); }
}
run().catch((err) => {
    process.stderr.write(/^[A-Z0-9_]{1,80}$/.test(err.code || '') ? err.code : 'CONSULTA_INCOMPLETA');
    process.exitCode = 1;
});
'@
$js | & $proceso.ExecutablePath - 'C:\FAREGAS\BACKEND' 'C:\FAREGAS\CONFIG\prevalidacion.env' $ca
if ($LASTEXITCODE -ne 0) { throw 'CONSULTA_NO_COMPLETADA' }

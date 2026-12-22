#requires -Version 5.1
# Solo lectura: anulacion de la venta OP 23 y tarifa CERTIFICADO INICIAL GNV + CHIP, en una sola consulta.
# Se ejecuta con FAREGAS funcionando. No modifica nada ni muestra credenciales, clientes ni seriales.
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
const { createHash } = require('node:crypto');
const [back, perfil, ca] = process.argv.slice(2);
const local = require('node:module').createRequire(path.join(back, 'package.json'));
const m = 'modules/faregas/';
const archivos = ['middlewares/faregas-demo-compartido.middleware.js', 'services/faregas-inventario-cantidad.service.js',
    'services/faregas-venta-directa-canonica.service.js', 'services/faregas-chips.service.js', 'services/faregas-documentos-electronicos.service.js',
    'services/faregas-solicitudes-operacion.service.js', 'services/faregas-certificados.service.js',
    'services/faregas-tarifas.service.js', 'services/faregas-chip-certificado.service.js', 'services/faregas-nubefact-demo.policy.js'];
const consultas = [
['VENTA', `SELECT o.id AS operacion, o.planta_key AS sede, o.estado AS operacion_estado, f.nro_comprobante, f.tipo_comprobante, f.estado,
        f.entorno_facturador AS entorno, f.aceptada_sunat, f.fecha_documento::date::text AS fecha,
        f.fecha_documento::date = (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date AS es_del_dia,
        f.certificado_id IS NULL AS sin_certificado, f.empresa_key = p.empresa_key AS empresa_coincide, f.ruc_emisor = e.ruc AS emisor_coincide,
        f.serie_comprobante_id = (SELECT s.id FROM public.fg_serie_comprobante s WHERE COALESCE(s.empresa_key, p.empresa_key) = p.empresa_key
            AND s.tipo_comprobante = f.tipo_comprobante AND s.proveedor_emision = 'NUBEFACT' AND s.entorno_emision = 'DEMO'
            AND s.activo AND s.es_predeterminada ORDER BY s.id LIMIT 1) AS serie_coincide
    FROM public.fg_operacion_comercial o JOIN public.fg_planta p ON p.key = o.planta_key JOIN public.fg_empresa e ON e.key = p.empresa_key
    LEFT JOIN public.fg_facturacion f ON f.operacion_id = o.id WHERE o.id = 23 OR f.nro_comprobante = 'BBB1-00000013' ORDER BY f.id`],
['VENTA_PRODUCTO', `SELECT d.operacion_id AS operacion, d.codigo_sku_snapshot AS sku, d.cantidad, pi.tipo, c.estado AS chip_estado,
        c.planta_actual_key AS chip_sede, EXISTS (SELECT 1 FROM public.fg_certificado_chip x WHERE x.chip_id = c.id) AS chip_en_certificado,
        (SELECT COUNT(*) FROM public.fg_inventario_cantidad_movimiento v WHERE v.operacion_detalle_id = d.id)::int AS salidas_cantidad
    FROM public.fg_operacion_detalle d LEFT JOIN public.fg_operacion_detalle_chip dc ON dc.operacion_detalle_id = d.id
    LEFT JOIN public.fg_chip c ON c.id = dc.chip_id LEFT JOIN public.fg_producto_inventariable pi ON pi.id = c.producto_inventariable_id
    WHERE d.operacion_id = 23 OR d.operacion_id IN (SELECT operacion_id FROM public.fg_facturacion WHERE nro_comprobante = 'BBB1-00000013') ORDER BY d.id`],
['VENTA_SOLICITUD', `SELECT s.id, s.tipo_operacion, s.estado, s.version, (SELECT string_agg(a.estado, ',' ORDER BY a.id) FROM public.fg_documento_anulacion a
        WHERE a.facturacion_id = s.facturacion_id) AS bajas
    FROM public.fg_solicitud_operacion s JOIN public.fg_facturacion f ON f.id = s.facturacion_id
    WHERE f.operacion_id = 23 OR f.nro_comprobante = 'BBB1-00000013' ORDER BY s.id`],
['PERMISOS', `SELECT pp.perfil_clave AS perfil, string_agg(pp.permiso_clave, ' ' ORDER BY pp.permiso_clave) AS permisos
    FROM public.fg_perfil_permiso pp JOIN public.fg_permiso p ON p.clave = pp.permiso_clave AND p.activo
    WHERE pp.permiso_clave IN ('MENU_CHIPS_VENTAS','CHIPS_VER','FAREGAS_ANULAR_COMPROBANTE','FAREGAS_SOLICITUD_CREAR','FAREGAS_SOLICITUD_VER',
        'FAREGAS_SOLICITUD_APROBAR','FAREGAS_SOLICITUD_RECHAZAR','FAREGAS_SOLICITUD_ADMINISTRAR','FAREGAS_SOLICITUD_AUTOAPROBAR','FAREGAS_SOLICITUD_AUTOEJECUTAR')
    GROUP BY 1 ORDER BY 1`],
['TARIFA_GNV_CHIP', `SELECT t.planta_key AS sede, p.nombre AS sede_nombre, t.id AS tarifa_id, t.codigo, t.activo, s.codigo AS servicio, s.activo AS servicio_activo,
        s.tipo_flujo, pf.id AS producto_id, pf.codigo_sku AS sku, pf.activo AS producto_activo, pf.precio_referencia AS precio_venta,
        pf.requiere_chip, pf.producto_chip_id, pi.codigo AS chip_codigo, pi.tipo AS chip_tipo, pi.activo AS chip_activo, pi.control_stock,
        pis.activo AS chip_sede_activa, pis.precio AS chip_precio_sede
    FROM public.fg_tarifa t JOIN public.fg_servicio s ON s.id = t.servicio_id JOIN public.fg_planta p ON p.key = t.planta_key
    LEFT JOIN public.fg_producto_facturacion pf ON pf.id = t.producto_facturacion_id
    LEFT JOIN public.fg_producto_inventariable pi ON pi.id = pf.producto_chip_id
    LEFT JOIN public.fg_producto_inventariable_sede pis ON pis.producto_inventariable_id = pi.id AND pis.planta_key = t.planta_key
    WHERE s.nombre ILIKE '%INICIAL%GNV%CHIP%' OR pf.descripcion ILIKE '%INICIAL%GNV%CHIP%' OR pf.requiere_chip ORDER BY t.planta_key, t.id`],
['PRODUCTO_GNV_CHIP', `SELECT id, codigo_sku AS sku, activo, precio_unitario, precio_referencia AS precio_venta, requiere_chip, producto_chip_id,
        fecha_modificacion::date::text AS modificado
    FROM public.fg_producto_facturacion WHERE descripcion ILIKE '%INICIAL%GNV%CHIP%' OR codigo_sku IN ('0429','429','0439','439') ORDER BY codigo_sku`],
['CHIP_CONFIG', `SELECT pi.id, pi.codigo, pi.tipo, pi.activo, pi.control_stock, pis.planta_key AS sede, pis.activo AS sede_activa, pis.precio,
        pis.stock_permitido, pis.venta_habilitada, pf.codigo_sku AS sku_fiscal, pf.unidad, pf.tipo_afectacion_igv AS igv
    FROM public.fg_producto_inventariable pi LEFT JOIN public.fg_producto_inventariable_sede pis ON pis.producto_inventariable_id = pi.id
    LEFT JOIN public.fg_producto_facturacion pf ON pf.id = pis.producto_facturacion_id
    WHERE pi.tipo = 'CHIP_SERIALIZADO' ORDER BY pi.id, pis.planta_key`],
['CHIP_STOCK', `SELECT producto_inventariable_id AS producto, planta_actual_key AS sede, estado, COUNT(*)::int AS cantidad
    FROM public.fg_chip GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`],
['BORRADOR_GNV_CHIP', `SELECT c.id, c.planta_key AS sede, c.tarifa_codigo AS tarifa, c.estado, c.paso_actual AS paso, c.precio_certificado, c.precio_chip,
        c.importe_total, c.producto_chip_id, c.fecha_creacion::date::text AS creado,
        (SELECT COUNT(*) FROM public.fg_certificado_chip x WHERE x.certificado_id = c.id)::int AS chips_vinculados
    FROM public.fg_certificado c WHERE EXISTS (SELECT 1 FROM public.fg_tarifa t JOIN public.fg_servicio s ON s.id = t.servicio_id
        WHERE t.codigo = c.tarifa_codigo AND t.planta_key = c.planta_key AND s.nombre ILIKE '%INICIAL%GNV%CHIP%') ORDER BY c.id DESC LIMIT 8`],
['HISTORIAL_PRODUCTO', `SELECT fecha::date::text AS fecha, identificador AS sku, accion, detalles->'antes'->>'requiere_chip' AS chip_antes,
        detalles->'despues'->>'requiere_chip' AS chip_despues, detalles->'antes'->>'precio_referencia' AS precio_antes,
        detalles->'despues'->>'precio_referencia' AS precio_despues
    FROM public.fg_auditoria_config WHERE entidad = 'PRODUCTO_FACTURACION' AND identificador IN ('0429','429','0439','439') ORDER BY id DESC LIMIT 12`]
];
async function run() {
    for (const a of archivos) {
        let h = 'NO_EXISTE';
        try { h = createHash('sha256').update(fs.readFileSync(path.join(back, m + a))).digest('hex').toUpperCase(); } catch { /* ausente */ }
        console.log(`ARCHIVO ${a} ${h}`);
    }
    const env = local('dotenv').parse(fs.readFileSync(perfil));
    if (env.DB_NAME !== 'inspeccion' || env.DB_USER !== 'faregas_app_user' || !env.DB_PASSWORD
        || !/^[a-z0-9.-]+\.rds\.amazonaws\.com$/i.test(env.DB_HOST || '')) throw { code: 'PERFIL_NO_VERIFICADO' };
    for (const k of ['FAREGAS_NUBEFACT_DEMO_COMPARTIDO', 'NUBEFACT_ENABLED', 'NUBEFACT_NOTAS_AUTO_EMISSION_ENABLED', 'FAREGAS_CRON_ENABLED']) {
        console.log(`MODO ${k} ${/^(true|false)$/i.test((env[k] || '').trim()) ? env[k].trim() : 'sin definir'}`);
    }
    const { Client } = local('pg');
    const db = new Client({ host: env.DB_HOST, port: Number(env.DB_PORT || 5432), database: env.DB_NAME, user: env.DB_USER,
        password: env.DB_PASSWORD, ssl: { ca: fs.readFileSync(ca), rejectUnauthorized: true },
        options: '-c default_transaction_read_only=on -c statement_timeout=8000 -c lock_timeout=2000',
        connectionTimeoutMillis: 5000, application_name: 'faregas_diag_incidencias' });
    await db.connect();
    try {
        for (const [nombre, sql] of consultas) {
            try {
                const { rows } = await db.query(sql);
                for (const r of rows) console.log(`${nombre} ${JSON.stringify(r)}`);
                if (!rows.length) console.log(`${nombre} SIN_FILAS`);
            } catch (e) { console.log(`${nombre} NO_CONSULTADO ${/^[A-Z0-9]{5}$/.test(e.code || '') ? e.code : 'ERROR'}`); }
        }
    } finally { await db.end(); }
}
run().catch((err) => {
    process.stderr.write(/^[A-Z0-9_]{1,80}$/.test(err.code || '') ? err.code : 'CONSULTA_INCOMPLETA');
    process.exitCode = 1;
});
'@
$js | & $proceso.ExecutablePath - 'C:\FAREGAS\BACKEND' 'C:\FAREGAS\CONFIG\prevalidacion.env' $ca
if ($LASTEXITCODE -ne 0) { throw 'CONSULTA_NO_COMPLETADA' }

const crypto = require('node:crypto');
const db = require('../../../config/database');
const authService = require('./faregas-auth.service');
const {
    normalizarNumeroChip,
    esNumeroChipCertificadoValido,
    normalizarLoteScanner,
    esHojaInventarioRetirada
} = require('./faregas-chips.rules');
const { redondear } = require('./faregas-pagos.rules');
const paginacion = require('./faregas-paginacion.rules');
const chipsTiposImpactoService = require('./faregas-chips-tipos-impacto.service');
const {
    SEDES_OPERATIVAS_CHIPS,
    validarSedeOperativaChips,
    obtenerPrecioVentaFiscal
} = require('./faregas-chips-fiscal.rules');
const inventarioCantidadService = require('./faregas-inventario-cantidad.service');
const {
    MAX_INTENTOS_BUSQUEDA,
    normalizarSolicitudCodigosDisponibles,
    formatearCodigoDisponible
} = require('./faregas-chips-codigos-disponibles.rules');

const ADVISORY_LOCK_CHIPS_INGRESO = [742019, 61001];
const DURACION_RESERVA_CODIGOS_MINUTOS = 15;

const adquirirLockCodigosChips = async (client) => {
    await client.query('SELECT pg_advisory_xact_lock($1, $2)', ADVISORY_LOCK_CHIPS_INGRESO);
};

const limpiarReservasVencidas = async (client) => {
    await client.query('DELETE FROM fg_chip_codigo_reserva WHERE vence_en <= NOW()');
};

const migracion006Disponible = async (client) => {
    const result = await client.query(`
        SELECT to_regclass('public.fg_chip_codigo_reserva') IS NOT NULL
           AND EXISTS (
               SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public'
                 AND table_name = 'fg_producto_inventariable'
                 AND column_name = 'codigo_autogenerable'
           ) AS disponible
    `);
    return result.rows[0]?.disponible === true;
};

const exigirCodigoAutogenerable = (producto) => {
    if (producto.tipo !== 'CHIP_SERIALIZADO') throw new Error('CODIGOS_DISPONIBLES_SOLO_CHIP_SERIALIZADO');
    if (producto.codigo_autogenerable !== true) throw new Error('CODIGOS_DISPONIBLES_CONFIGURACION_REQUERIDA');
};

const exigirProductoActivoEnSedeParaGenerar = async (client, productoId, plantaKey) => {
    const result = await client.query(`
        SELECT 1
        FROM fg_producto_inventariable_sede
        WHERE producto_inventariable_id = $1
          AND planta_key = $2
          AND activo = TRUE
          AND stock_permitido = TRUE
        FOR UPDATE
    `, [productoId, plantaKey]);
    if (!result.rowCount) throw new Error('PRODUCTO_NO_HABILITADO_SEDE_INGRESO');
};

// Únicas sedes que comercializan y, por tanto, pueden intercambiar stock de
// chips. La restricción se valida aquí (además de la UI) para que no pueda
// eludirse enviando manualmente otra planta al endpoint.
const SEDES_TRANSFERENCIA_CHIPS = SEDES_OPERATIVAS_CHIPS;
const validarSedeAlmacenChips = (plantaKey) => {
    return validarSedeOperativaChips(plantaKey, 'SEDE_ALMACEN_CHIP_NO_HABILITADA');
};

const validarSedeTransferenciaChips = (plantaKey) => {
    return validarSedeOperativaChips(plantaKey, 'SEDE_TRANSFERENCIA_CHIP_NO_PERMITIDA');
};

const normalizarCodigoProducto = (valor) => String(valor || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');

const normalizarNombreProducto = (valor) => String(valor || '').trim();

const normalizarSedesProducto = (sedes) => {
    if (!Array.isArray(sedes)) return [];
    const unicas = new Map();
    for (const sede of sedes) {
        const plantaKey = String(sede?.plantaKey || sede || '').trim();
        if (!plantaKey) continue;
        const precio = Number(sede?.precio);
        unicas.set(plantaKey, {
            plantaKey,
            precio,
            stockPermitido: sede?.stockPermitido !== false,
            ventaHabilitada: sede?.ventaHabilitada === true,
            productoFacturacionId: sede?.productoFacturacionId
                ? Number(sede.productoFacturacionId)
                : null
        });
    }
    return [...unicas.values()];
};

const validarSedesConfiguracionChips = (sedes) => {
    for (const sede of sedes) validarSedeOperativaChips(sede.plantaKey);
    if (sedes.some((sede) => sede.ventaHabilitada && !sede.productoFacturacionId)) {
        throw new Error('VENTA_REQUIERE_PRODUCTO_FISCAL');
    }
};

const cargarProductosFiscalesConfigurados = async (client, sedes) => {
    const ids = [...new Set(sedes.map((sede) => sede.productoFacturacionId).filter(Boolean))];
    if (!ids.length) return new Map();
    const result = await client.query(`
        SELECT id, precio_referencia
        FROM fg_producto_facturacion
        WHERE id = ANY($1::bigint[])
          AND activo = TRUE
          AND es_para_venta = TRUE
          AND COALESCE(BTRIM(codigo_sku), '') <> ''
          AND COALESCE(BTRIM(descripcion), '') <> ''
          AND UPPER(BTRIM(unidad)) IN ('NIU', 'ZZ')
          AND BTRIM(tipo_afectacion_igv) = '10'
          AND (COALESCE(BTRIM(codigo_clasificacion_sunat), '') = '' OR BTRIM(codigo_clasificacion_sunat) ~ '^\\d{8}$')
          AND precio_referencia IS NOT NULL
          AND precio_referencia > 0
    `, [ids]);
    if (result.rowCount !== ids.length) throw new Error('PRODUCTO_FISCAL_INVALIDO');
    return new Map(result.rows.map((row) => [Number(row.id), Number(row.precio_referencia)]));
};

const validarAcceso = async (user, plantaKey) => {
    if (!await authService.validarAccesoPlanta(user.username, user.perfil_id, plantaKey)) {
        throw new Error('PLANTA_NO_AUTORIZADA');
    }
};

const productoInventariableEnSede = async (queryable, plantaKey, productoInventariableId = null, bloquear = false) => {
    const result = await queryable.query(`
        SELECT pi.id, pi.codigo, pi.nombre,
               pis.producto_facturacion_id,
               pis.precio AS precio_legacy, pf.precio_referencia AS precio_venta_fiscal,
               pis.activo, pis.stock_permitido, pis.venta_habilitada,
               CASE
                   WHEN pf.id IS NOT NULL
                    AND pf.activo = TRUE
                    AND pf.es_para_venta = TRUE
                    AND UPPER(BTRIM(pf.unidad)) IN ('NIU', 'ZZ')
                    AND BTRIM(pf.tipo_afectacion_igv) = '10'
                    AND (
                        COALESCE(BTRIM(pf.codigo_clasificacion_sunat), '') = ''
                        OR BTRIM(pf.codigo_clasificacion_sunat) ~ '^\\d{8}$'
                    )
                   THEN TRUE ELSE FALSE
               END AS producto_fiscal_valido
        FROM fg_producto_inventariable pi
        JOIN fg_producto_inventariable_sede pis ON pis.producto_inventariable_id = pi.id
        JOIN fg_planta p ON p.key = pis.planta_key AND p.activo = TRUE
        LEFT JOIN fg_producto_facturacion pf
          ON pf.id = pis.producto_facturacion_id
        WHERE pi.activo = TRUE AND pis.planta_key = $1
          AND (($2::bigint IS NULL AND pi.codigo = 'CHIP') OR pi.id = $2::bigint)
          AND pis.activo = TRUE${bloquear ? ' FOR UPDATE OF pis' : ''}
    `, [plantaKey, productoInventariableId]);
    if (!result.rowCount) throw new Error('PRODUCTO_INVENTARIABLE_NO_CONFIGURADO_SEDE');
    if (esHojaInventarioRetirada(result.rows[0])) throw new Error('PRODUCTO_INVENTARIO_RETIRADO');
    return result.rows[0];
};

const productoChip = (queryable, plantaKey, bloquear = false) =>
    productoInventariableEnSede(queryable, plantaKey, null, bloquear);

const productoInventariable = async (queryable, productoInventariableId = null, bloquear = false) => {
    const result = await queryable.query(`
        SELECT id, codigo, nombre, tipo,
               COALESCE((to_jsonb(pi)->>'codigo_autogenerable')::boolean, FALSE) AS codigo_autogenerable
        FROM fg_producto_inventariable pi
        WHERE activo = TRUE
          AND (($1::bigint IS NULL AND codigo = 'CHIP') OR id = $1::bigint)
        ${bloquear ? 'FOR UPDATE' : ''}
    `, [productoInventariableId]);
    if (!result.rowCount) throw new Error('PRODUCTO_INVENTARIABLE_NO_ENCONTRADO');
    return result.rows[0];
};

const exigirStockPermitido = (config) => {
    if (config.stock_permitido !== true) throw new Error('STOCK_CHIP_NO_PERMITIDO');
};

const exigirVentaHabilitada = (config) => {
    if (config.venta_habilitada !== true) throw new Error('VENTA_CHIP_NO_HABILITADA');
    if (!config.producto_facturacion_id) throw new Error('CHIP_PRODUCTO_FISCAL_NO_CONFIGURADO');
    if (config.producto_fiscal_valido !== true) throw new Error('PRODUCTO_FISCAL_CHIP_INVALIDO');
    obtenerPrecioVentaFiscal({ precio_referencia: config.precio_venta_fiscal });
};

exports.listar = async ({ plantaKey, productoInventariableId, estado, buscar, page = 1, pageSize = 10 }, user) => {
    await validarAcceso(user, plantaKey);
    const params = [plantaKey];
    const filtros = ['c.planta_actual_key = $1'];
    if (productoInventariableId) {
        params.push(Number(productoInventariableId));
        filtros.push(`c.producto_inventariable_id = $${params.length}`);
    }
    if (estado) { params.push(estado); filtros.push(`c.estado = $${params.length}`); }
    if (buscar) {
        // El tipo y el nombre del chip no viven en fg_chip: se resuelven por
        // la relacion real con fg_producto_inventariable (codigo, nombre, tipo).
        // No se agrega ninguna columna nueva.
        params.push(`%${buscar}%`);
        const patron = `$${params.length}`;
        filtros.push(
            `(c.numero_chip ILIKE ${patron}`
            + ` OR pi.codigo ILIKE ${patron}`
            + ` OR pi.nombre ILIKE ${patron}`
            + ` OR pi.tipo ILIKE ${patron})`
        );
    }
    const { page: pagina, limit, offset } = paginacion.normalizarPaginacion({ page, pageSize });
    const where = filtros.join(' AND ');

    // COUNT separado con los MISMOS filtros. Se evita COUNT(*) OVER() porque
    // devuelve 0 cuando la pagina pedida queda vacia.
    const conteo = await db.query(
        `SELECT COUNT(*)::int AS total
         FROM fg_chip c
         JOIN fg_producto_inventariable pi ON pi.id = c.producto_inventariable_id
         WHERE ${where}`,
        params
    );

    // El ORDER BY de negocio se conserva; la paginacion va DESPUES.
    params.push(limit, offset);
    const result = await db.query(`
        SELECT c.id, c.numero_chip, c.estado, c.planta_actual_key, p.nombre planta_nombre,
               c.producto_inventariable_id, pi.codigo producto_codigo, pi.nombre producto_nombre,
               c.creado_en, c.actualizado_en,
               (SELECT MAX(m.fecha) FROM fg_chip_movimiento m WHERE m.chip_id=c.id) ultimo_movimiento
        FROM fg_chip c
        JOIN fg_planta p ON p.key=c.planta_actual_key
        JOIN fg_producto_inventariable pi ON pi.id = c.producto_inventariable_id
        WHERE ${where} ORDER BY c.id DESC
        LIMIT $${params.length - 1} OFFSET $${params.length}
    `, params);

    return paginacion.respuestaPaginada(
        result.rows,
        Number(conteo.rows[0]?.total || 0),
        pagina,
        limit
    );
};

const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;

const errorFiltroVentas = (codigo, mensaje) => {
    const error = new Error(codigo);
    error.code = codigo;
    error.statusCode = 400;
    error.detalles = mensaje;
    return error;
};

const normalizarFechaFiltro = (valor, nombre) => {
    if (valor === undefined || valor === null || String(valor).trim() === '') return null;
    const fecha = String(valor).trim();
    if (!FECHA_ISO.test(fecha)) {
        throw errorFiltroVentas('FECHA_INVALIDA', `${nombre} debe tener formato AAAA-MM-DD.`);
    }
    const [anio, mes, dia] = fecha.split('-').map(Number);
    const comprobacion = new Date(Date.UTC(anio, mes - 1, dia));
    if (comprobacion.getUTCFullYear() !== anio
        || comprobacion.getUTCMonth() !== mes - 1
        || comprobacion.getUTCDate() !== dia) {
        throw errorFiltroVentas('FECHA_INVALIDA', `${nombre} no es una fecha válida.`);
    }
    return fecha;
};

const construirFiltrosFechasVentas = (query = {}) => {
    const fechaDesde = normalizarFechaFiltro(query.fechaDesde, 'fechaDesde');
    const fechaHasta = normalizarFechaFiltro(query.fechaHasta, 'fechaHasta');
    if (fechaDesde && fechaHasta && fechaDesde > fechaHasta) {
        throw errorFiltroVentas('RANGO_FECHAS_INVALIDO', 'La fecha Desde no puede ser posterior a la fecha Hasta.');
    }
    return { fechaDesde, fechaHasta };
};

exports.listarVentas = async (plantaKey, user, filtros = {}) => {
    await validarAcceso(user, plantaKey);

    // Listado transaccional: sin rango explicito se abre en HOY -> HOY, nunca en
    // 'todo el historico'. El rango invertido se rechaza con mensaje claro.
    let rango;
    try {
        rango = paginacion.normalizarRangoFechas(filtros);
    } catch (error) {
        throw errorFiltroVentas(error.codigo || 'RANGO_FECHAS_INVALIDO', error.message);
    }
    const { fechaDesde, fechaHasta } = rango;
    const { page, limit, offset } = paginacion.normalizarPaginacion(filtros);

    const params = [plantaKey];
    const condiciones = [
        'oc.planta_key = $1',
        "oc.estado IN ('PAGADO', 'FACTURADO', 'ANULADO')"
    ];
    if (fechaDesde) {
        params.push(fechaDesde);
        condiciones.push(`oc.fecha_creacion >= $${params.length}::date`);
    }
    if (fechaHasta) {
        params.push(fechaHasta);
        // Forma robusta: incluye el dia completo sin depender de la hora.
        condiciones.push(`oc.fecha_creacion < $${params.length}::date + INTERVAL '1 day'`);
    }
    const where = condiciones.join(' AND ');

    // El TOTAL se cuenta sobre el mismo GROUP BY que el listado, para que sea
    // el del resultado filtrado y nunca items.length.
    const conteo = await db.query(
        `SELECT COUNT(*)::int AS total
           FROM fg_operacion_comercial oc
          WHERE ${where}
            AND EXISTS (
                SELECT 1
                  FROM fg_operacion_detalle od_origen
                  LEFT JOIN fg_operacion_detalle_chip odc_origen
                    ON odc_origen.operacion_detalle_id = od_origen.id
                  LEFT JOIN LATERAL (
        SELECT m.chip_id FROM fg_chip_movimiento m
         WHERE m.operacion_comercial_id = oc.id AND m.tipo_movimiento = 'AJUSTE'
           AND m.detalles->>'origen' = 'ANULACION_VENTA'
           AND m.detalles->>'operacion_detalle_id' = od_origen.id::text
         LIMIT 1
    ) dev_origen ON TRUE
                  LEFT JOIN fg_inventario_cantidad_movimiento mic_origen
                    ON mic_origen.operacion_detalle_id = od_origen.id
                   AND mic_origen.tipo_movimiento = 'VENTA'
                 WHERE od_origen.operacion_id = oc.id
                   AND (odc_origen.chip_id IS NOT NULL OR dev_origen.chip_id IS NOT NULL OR mic_origen.id IS NOT NULL)
            )`,
        params
    );

    const result = await db.query(
        `SELECT oc.id AS operacion_id,
    oc.fecha_creacion AS creado_en,
    oc.tipo_documento_cliente_snapshot,
    oc.documento_cliente_snapshot,
    oc.nombre_cliente_snapshot,
    oc.estado AS estado_venta,
    oc.importe_total,
    COALESCE(ARRAY_AGG(c.numero_chip ORDER BY c.numero_chip)
        FILTER (WHERE c.numero_chip IS NOT NULL), ARRAY[]::varchar[]) AS chips,
    JSONB_AGG(DISTINCT JSONB_BUILD_OBJECT(
        'codigo', od.codigo_sku_snapshot,
        'descripcion', od.descripcion_snapshot,
        'cantidad', od.cantidad,
        'serial', c.numero_chip
    )) AS productos,
    f.id AS facturacion_id,
    f.estado AS comprobante_estado,
    f.nro_comprobante,
    f.enlace_pdf,
    f.enlace_xml,
    f.aceptada_sunat,
    f.entorno_facturador,
    f.fecha_documento = (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date AS anulacion_en_plazo,
    EXTRACT(EPOCH FROM ((f.fecha_documento + 1)::timestamp AT TIME ZONE 'America/Lima')) * 1000 AS anulacion_hasta_ms,
    anulacion.id AS anulacion_id,
    anulacion.estado AS estado_anulacion,
    solicitud.id AS solicitud_anulacion_id,
    solicitud.estado AS estado_solicitud_anulacion
    FROM fg_operacion_comercial oc
    JOIN fg_operacion_detalle od
    ON od.operacion_id = oc.id
    LEFT JOIN fg_operacion_detalle_chip odc
    ON odc.operacion_detalle_id = od.id
    LEFT JOIN LATERAL (
        SELECT m.chip_id FROM fg_chip_movimiento m
         WHERE m.operacion_comercial_id = oc.id AND m.tipo_movimiento = 'AJUSTE'
           AND m.detalles->>'origen' = 'ANULACION_VENTA'
           AND m.detalles->>'operacion_detalle_id' = od.id::text
         LIMIT 1
    ) dev ON TRUE
    LEFT JOIN fg_chip c
    ON c.id = COALESCE(odc.chip_id, dev.chip_id)
    LEFT JOIN fg_inventario_cantidad_movimiento mic
      ON mic.operacion_detalle_id = od.id
     AND mic.tipo_movimiento = 'VENTA'
    LEFT JOIN fg_facturacion f
    ON f.operacion_id = oc.id
    AND f.certificado_id IS NULL
    LEFT JOIN LATERAL (
        SELECT a.id, a.estado
        FROM fg_documento_anulacion a
        WHERE a.facturacion_id = f.id
        ORDER BY a.id DESC
        LIMIT 1
    ) anulacion ON TRUE
    LEFT JOIN LATERAL (
        SELECT s.id, s.estado
        FROM fg_solicitud_operacion s
        WHERE s.facturacion_id = f.id AND s.certificado_id IS NULL
          AND s.tipo_operacion = 'ANULAR_COMPROBANTE' AND s.datos_propuestos->>'origen' = 'VENTA_INVENTARIO'
        ORDER BY s.id DESC LIMIT 1
    ) solicitud ON TRUE
    WHERE ${where}
      AND (odc.chip_id IS NOT NULL OR dev.chip_id IS NOT NULL OR mic.id IS NOT NULL)
    GROUP BY oc.id, f.id, anulacion.id, anulacion.estado, solicitud.id, solicitud.estado
    ORDER BY oc.fecha_creacion DESC, oc.id DESC
    LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset]
    );

    const envelope = paginacion.respuestaPaginada(
        result.rows.map((row) => ({
            operacionId: Number(row.operacion_id),
            creadoEn: row.creado_en,
            tipoDocumentoCliente: row.tipo_documento_cliente_snapshot,
            documentoCliente: row.documento_cliente_snapshot,
            nombreCliente: row.nombre_cliente_snapshot,
            estadoVenta: row.estado_venta,
            importeTotal: Number(row.importe_total),
            chips: row.chips || [],
            productos: row.productos || [],
            facturacionId: row.facturacion_id == null ? null : Number(row.facturacion_id),
            comprobanteEstado: row.comprobante_estado,
            nroComprobante: row.nro_comprobante,
            enlacePdf: row.enlace_pdf,
            facturacion: row.facturacion_id == null ? null : {
                id: Number(row.facturacion_id),
                estado: row.comprobante_estado,
                nroComprobante: row.nro_comprobante,
                enlacePdf: row.enlace_pdf,
                enlaceXml: row.enlace_xml,
                aceptadaSunat: row.aceptada_sunat,
                entornoFacturador: row.entorno_facturador,
                anulacionEnPlazo: row.anulacion_en_plazo === true,
                anulacionHastaMs: row.anulacion_hasta_ms,
                anulacionId: row.anulacion_id == null ? null : Number(row.anulacion_id),
                estadoAnulacion: row.estado_anulacion,
                solicitudAnulacionId: row.solicitud_anulacion_id == null ? null : Number(row.solicitud_anulacion_id),
                estadoSolicitudAnulacion: row.estado_solicitud_anulacion
            }
        })),
        Number(conteo.rows[0]?.total || 0),
        page,
        limit
    );

    // Se conservan 'ventas' y 'success' para no romper al consumidor actual, y
    // se agrega el sobre de paginacion.
    return { ...envelope, ventas: envelope.items, success: true };
};

const mapPagoVenta = (row) => ({
    id: row.pago_id == null ? null : Number(row.pago_id),
    estado: row.pago_estado,
    tipo: row.tipocontado_key
        ? 'EFECTIVO'
        : row.tarjeta_key ? 'TARJETA' : row.entidadfinanciera_key ? 'BANCO' : 'OTRO',
    medioPago: row.tipocontado_key || row.tarjeta_key || row.entidadfinanciera_key || null,
    entidadFinanciera: row.entidadfinanciera_key || null,
    numeroOperacion: row.nrooperacionbanco || row.nrooperaciontarjeta || null,
    fechaDeposito: row.fechdeposito || null,
    importe: Number(row.importe || 0)
});

const mapDetalleVenta = (row, plantaKey) => ({
    id: Number(row.detalle_id),
    tipoItem: row.tipo_item,
    codigo: row.codigo_sku_snapshot,
    descripcion: row.descripcion_snapshot,
    unidad: row.unidad_snapshot,
    afectacionIgv: row.afectacion_igv_snapshot,
    codigoSunat: row.codigo_sunat_snapshot,
    cantidad: Number(row.cantidad || 0),
    valorUnitario: Number(row.valor_unitario || 0),
    precioUnitario: Number(row.precio_unitario || 0),
    baseImponible: Number(row.base_imponible || 0),
    igv: Number(row.igv || 0),
    importeTotal: Number(row.importe_total || 0),
    chip: row.chip_id == null ? null : {
        id: Number(row.chip_id),
        numero: row.numero_chip,
        estado: row.chip_estado,
        sedeKey: plantaKey,
        sedeNombre: row.planta_nombre || plantaKey
    }
});

const mapFacturacionVenta = (row, cuotas = []) => !row || row.facturacion_id == null ? null : {
    id: Number(row.facturacion_id),
    estado: row.comprobante_estado,
    tipoComprobante: row.tipo_comprobante,
    serie: row.serie,
    numero: row.numero == null ? null : Number(row.numero),
    nroComprobante: row.nro_comprobante,
    condicionPago: row.condicion_pago || 'CONTADO',
    fechaVencimiento: row.fecha_vencimiento || null,
    cuotas,
    sunatResponseCode: row.sunat_responsecode || row.respuesta_proveedor?.codigo || row.respuesta_proveedor?.sunat_responsecode || null,
    sunatDescription: row.sunat_description,
    mensajeRechazo: row.sunat_description || row.intento_error || null,
    enlacePdf: row.enlace_pdf,
    intentos: Number(row.intentos || 0),
    fechaUltimoIntento: row.fecha_ultimo_intento,
    ultimoIntento: row.intento_numero == null ? null : {
        numero: Number(row.intento_numero),
        estado: row.intento_estado,
        httpStatus: row.intento_http_status,
        error: row.intento_error
    }
};

exports.obtenerDetalleVenta = async (operacionId, user) => {
    const id = Number(operacionId);
    if (!Number.isInteger(id) || id <= 0) throw new Error('OPERACION_ID_INVALIDO');

    const operacionResult = await db.query(
        'SELECT * FROM fg_operacion_comercial WHERE id = $1',
        [id]
    );
    if (!operacionResult.rowCount) throw new Error('OPERACION_NOT_FOUND');
    const operacion = operacionResult.rows[0];
    await validarAcceso(user, operacion.planta_key);

    const [detallesResult, ordenResult, facturacionResult] = await Promise.all([
        db.query(`
            SELECT od.id AS detalle_id, od.tipo_item,
                   od.codigo_sku_snapshot, od.descripcion_snapshot,
                   od.unidad_snapshot, od.afectacion_igv_snapshot,
                   od.codigo_sunat_snapshot, od.cantidad,
                   od.valor_unitario, od.precio_unitario,
                   od.base_imponible, od.igv, od.importe_total,
                   c.id AS chip_id, c.numero_chip, c.estado AS chip_estado,
                   c.planta_actual_key, p.nombre AS planta_nombre
              FROM fg_operacion_detalle od
              LEFT JOIN fg_operacion_detalle_chip odc
                ON odc.operacion_detalle_id = od.id
              LEFT JOIN LATERAL (
        SELECT m.chip_id FROM fg_chip_movimiento m
         WHERE m.operacion_comercial_id = od.operacion_id AND m.tipo_movimiento = 'AJUSTE'
           AND m.detalles->>'origen' = 'ANULACION_VENTA'
           AND m.detalles->>'operacion_detalle_id' = od.id::text
         LIMIT 1
    ) dev ON TRUE
              LEFT JOIN fg_chip c ON c.id = COALESCE(odc.chip_id, dev.chip_id)
              LEFT JOIN fg_planta p ON p.key = c.planta_actual_key
             WHERE od.operacion_id = $1
             ORDER BY od.orden, od.id
        `, [id]),
        db.query(`
            SELECT op.id AS orden_id, op.estado AS orden_estado,
                   op.importe_total, op.importe_pagado, op.saldo_pendiente,
                   op.moneda_key, op.formapago_key,
                   p.id AS pago_id, p.estado AS pago_estado, p.importe,
                   p.tipocontado_key, p.tarjeta_key, COALESCE(p.entidad_bancaria_key_snapshot, p.entidadfinanciera_key) AS entidadfinanciera_key,
                   p.nrooperacionbanco, p.nrooperaciontarjeta,
                   p.fechdeposito
              FROM fg_orden_pago op
              LEFT JOIN fg_pago p ON p.orden_pago_id = op.id
             WHERE op.operacion_id = $1
             ORDER BY p.id
        `, [id]),
        db.query(`
            SELECT f.id AS facturacion_id, f.estado AS comprobante_estado,
                   f.tipo_comprobante, f.serie, f.numero, f.nro_comprobante,
                   f.condicion_pago, f.fecha_vencimiento,
                   f.sunat_responsecode, f.sunat_description, f.respuesta_proveedor,
                   f.enlace_pdf, f.intentos, f.fecha_ultimo_intento,
                   i.numero_intento AS intento_numero,
                   i.estado AS intento_estado,
                   i.http_status AS intento_http_status,
                   i.error AS intento_error
              FROM fg_facturacion f
              LEFT JOIN LATERAL (
                  SELECT numero_intento, estado, http_status, error
                    FROM fg_facturacion_intento
                   WHERE facturacion_id = f.id
                   ORDER BY numero_intento DESC, id DESC
                   LIMIT 1
              ) i ON TRUE
             WHERE f.operacion_id = $1
               AND f.certificado_id IS NULL
             ORDER BY f.id DESC
             LIMIT 1
        `, [id])
    ]);

    let cuotas = [];
    if (facturacionResult.rows[0]?.facturacion_id) {
        const cuotasRes = await db.query(
            'SELECT id, numero_cuota, fecha_pago, importe, estado FROM fg_facturacion_cuota WHERE facturacion_id = $1 ORDER BY numero_cuota',
            [facturacionResult.rows[0].facturacion_id]
        );
        cuotas = cuotasRes.rows.map(c => ({
            id: Number(c.id),
            numeroCuota: Number(c.numero_cuota),
            fechaPago: c.fecha_pago,
            importe: Number(c.importe),
            estado: c.estado
        }));
    }

    const ordenRow = ordenResult.rows[0] || null;
    const pagos = ordenResult.rows
        .filter((row) => row.pago_id != null)
        .map(mapPagoVenta);
    const importePagado = ordenRow?.importe_pagado == null
        ? pagos.reduce((total, pago) => total + pago.importe, 0)
        : Number(ordenRow.importe_pagado);

    return {
        operacionId: Number(operacion.id),
        plantaKey: operacion.planta_key,
        fechaOperacion: operacion.fecha_creacion,
        estado: operacion.estado,
        cliente: {
            tipoDocumento: operacion.tipo_documento_cliente_snapshot,
            documento: operacion.documento_cliente_snapshot,
            nombre: operacion.nombre_cliente_snapshot,
            direccion: operacion.direccion_cliente_snapshot
        },
        moneda: operacion.moneda_key,
        total: Number(operacion.importe_total || 0),
        detalles: detallesResult.rows.map((row) => mapDetalleVenta(row, operacion.planta_key)),
        ordenPago: ordenRow ? {
            id: Number(ordenRow.orden_id),
            estado: ordenRow.orden_estado,
            condicionPago: String(ordenRow.formapago_key || 'CONTADO').toUpperCase(),
            total: Number(ordenRow.importe_total || 0),
            pagado: importePagado,
            saldoPendiente: Number(ordenRow.saldo_pendiente || 0)
        } : null,
        pagos,
        facturacion: mapFacturacionVenta(facturacionResult.rows[0] || null, cuotas)
    };
};

exports.resumen = async (plantaKey, user, productoInventariableId = null) => {
    await validarAcceso(user, plantaKey);
    const producto = await productoInventariable(db, productoInventariableId);
    if (producto.tipo === inventarioCantidadService.TIPO_CONTROL_CANTIDAD) {
        const [configuracion, stock] = await Promise.all([
            inventarioCantidadService.obtenerConfiguracion(db, producto.id, plantaKey),
            inventarioCantidadService.consultarStock(db, producto.id, plantaKey)
        ]);
        return {
            total: stock.ingresos,
            disponibles: stock.stock,
            reservados: 0,
            vendidos: stock.vendidos,
            baja: 0,
            productoInventariableId: Number(producto.id),
            productoCodigo: producto.codigo,
            productoNombre: producto.nombre,
            precio: Number(configuracion.precio || 0),
            stockPermitido: true,
            ventaHabilitada: true,
            mappingFiscalCompleto: Boolean(configuracion.producto_facturacion_id)
        };
    }
    const [result, configuracion] = await Promise.all([
        db.query(`
        SELECT COUNT(*)::int total,
               COUNT(*) FILTER (WHERE estado='DISPONIBLE')::int disponibles,
               COUNT(*) FILTER (WHERE estado='RESERVADO')::int reservados,
               COUNT(*) FILTER (WHERE estado='VENDIDO')::int vendidos,
               COUNT(*) FILTER (WHERE estado='BAJA')::int baja
        FROM fg_chip WHERE planta_actual_key=$1 AND producto_inventariable_id=$2
        `, [plantaKey, producto.id]),
        db.query(`
            SELECT pis.precio AS precio_legacy, pis.stock_permitido, pis.venta_habilitada,
                   pis.producto_facturacion_id,
                   pf.precio_referencia AS precio_venta_fiscal
            FROM fg_producto_inventariable_sede pis
            LEFT JOIN fg_producto_facturacion pf ON pf.id = pis.producto_facturacion_id
            WHERE pis.producto_inventariable_id = $1
              AND pis.planta_key = $2
              AND pis.activo = TRUE
        `, [producto.id, plantaKey])
    ]);
    const configuracionSede = configuracion.rows[0];
    return {
        ...result.rows[0],
        productoInventariableId: Number(producto.id),
        productoCodigo: producto.codigo,
        productoNombre: producto.nombre,
        // `precio` se conserva en el contrato HTTP, pero ya deriva del P. venta
        // fiscal. La columna pis.precio permanece sólo como dato legacy.
        precio: Number(configuracionSede?.precio_venta_fiscal || 0),
        stockPermitido: configuracionSede?.stock_permitido === true,
        ventaHabilitada: configuracionSede?.venta_habilitada === true,
        mappingFiscalCompleto: Boolean(configuracionSede?.producto_facturacion_id)
    };
};

const listarProductosInventariables = async (plantaKey, user, { soloVendibles = false } = {}) => {
    await validarAcceso(user, plantaKey);
    const sedesIncluidas = soloVendibles ? [String(plantaKey)] : SEDES_OPERATIVAS_CHIPS;
    const filtroVendibles = soloVendibles ? `
                AND visible.stock_permitido = TRUE
                AND visible.venta_habilitada = TRUE
                AND pi.control_stock = TRUE
                AND visible.producto_facturacion_id IS NOT NULL
                AND EXISTS (
                    SELECT 1 FROM fg_planta planta_venta
                    WHERE planta_venta.key = visible.planta_key
                      AND planta_venta.activo = TRUE
                      AND planta_venta.empresa_key = 'FAREGAS'
                )
    ` : '';
    const result = await db.query(`
        SELECT pi.id, pi.codigo, pi.nombre, pi.tipo, pi.control_stock, pi.activo,
               COALESCE((to_jsonb(pi)->>'codigo_autogenerable')::boolean, FALSE) AS codigo_autogenerable,
               pi.producto_facturacion_id,
               COALESCE((
                   SELECT json_agg(json_build_object(
                       'plantaKey', p.key,
                       'plantaNombre', p.nombre,
                        'precio', pf.precio_referencia,
                        'precioLegacy', pis.precio,
                        'precioVenta', pf.precio_referencia,
                       'stockPermitido', pis.stock_permitido,
                       'ventaHabilitada', pis.venta_habilitada,
                        'productoFacturacionId', pis.producto_facturacion_id,
                       'productoFiscalCodigo', pf.codigo_sku,
                        'productoFiscalDescripcion', pf.descripcion,
                        'productoFiscalActivo', pf.activo,
                        'productoFiscalParaVenta', pf.es_para_venta
                   ) ORDER BY p.nombre)
                   FROM fg_producto_inventariable_sede pis
                   JOIN fg_planta p ON p.key = pis.planta_key
                   LEFT JOIN fg_producto_facturacion pf
                      ON pf.id = pis.producto_facturacion_id
                   WHERE pis.producto_inventariable_id = pi.id
                     AND pis.activo = TRUE
                      AND p.activo = TRUE
                      AND p.empresa_key = 'FAREGAS'
                      AND pis.planta_key = ANY($2::varchar[])
               ), '[]'::json) AS sedes,
               CASE WHEN pi.tipo = 'CANTIDAD' THEN COALESCE((
                   SELECT SUM(CASE WHEN m.sentido = 'ENTRADA' THEN m.cantidad ELSE -m.cantidad END)
                   FROM fg_inventario_cantidad_movimiento m
                   WHERE m.producto_inventariable_id = pi.id
               ), 0) ELSE (SELECT COUNT(*) FROM fg_chip c WHERE c.producto_inventariable_id = pi.id) END AS stock_total,
               CASE WHEN pi.tipo = 'CANTIDAD' THEN COALESCE((
                   SELECT SUM(CASE WHEN m.sentido = 'ENTRADA' THEN m.cantidad ELSE -m.cantidad END)
                   FROM fg_inventario_cantidad_movimiento m
                   WHERE m.producto_inventariable_id = pi.id AND m.planta_key = $1
               ), 0) ELSE (SELECT COUNT(*) FROM fg_chip c WHERE c.producto_inventariable_id = pi.id AND c.planta_actual_key = $1) END AS stock_sede,
               CASE WHEN pi.tipo = 'CANTIDAD' THEN COALESCE((
                   SELECT SUM(CASE WHEN m.sentido = 'ENTRADA' THEN m.cantidad ELSE -m.cantidad END)
                   FROM fg_inventario_cantidad_movimiento m
                   WHERE m.producto_inventariable_id = pi.id AND m.planta_key = $1
               ), 0) ELSE (SELECT COUNT(*) FROM fg_chip c WHERE c.producto_inventariable_id = pi.id AND c.planta_actual_key = $1 AND c.estado = 'DISPONIBLE') END AS disponibles_sede,
               CASE WHEN pi.tipo = 'CANTIDAD' THEN 0 ELSE (SELECT COUNT(*) FROM fg_chip c WHERE c.producto_inventariable_id = pi.id AND c.planta_actual_key = $1 AND c.estado = 'RESERVADO') END AS reservados_sede,
               CASE WHEN pi.tipo = 'CANTIDAD' THEN COALESCE((
                   SELECT SUM(m.cantidad) FROM fg_inventario_cantidad_movimiento m
                   WHERE m.producto_inventariable_id = pi.id AND m.planta_key = $1 AND m.tipo_movimiento = 'VENTA'
               ), 0) ELSE (SELECT COUNT(*) FROM fg_chip c WHERE c.producto_inventariable_id = pi.id AND c.planta_actual_key = $1 AND c.estado = 'VENDIDO') END AS vendidos_sede,
               CASE WHEN pi.tipo = 'CANTIDAD' THEN 0 ELSE (SELECT COUNT(*) FROM fg_chip c WHERE c.producto_inventariable_id = pi.id AND c.planta_actual_key = $1 AND c.estado = 'BAJA') END AS bajas_sede
        FROM fg_producto_inventariable pi
        WHERE pi.activo = TRUE
          AND EXISTS (
              SELECT 1 FROM fg_producto_inventariable_sede visible
              WHERE visible.producto_inventariable_id = pi.id
                AND visible.planta_key = $1
                AND visible.activo = TRUE
                ${filtroVendibles}
          )
        ORDER BY pi.nombre, pi.codigo
    `, [plantaKey, sedesIncluidas]);
    return result.rows.filter(row => !esHojaInventarioRetirada(row)).map((row) => ({
        id: Number(row.id),
        codigo: row.codigo,
        nombre: row.nombre,
        tipo: row.tipo,
        controlStock: row.control_stock === true,
        activo: row.activo === true,
        codigoAutogenerable: row.codigo_autogenerable === true,
        productoFacturacionId: row.producto_facturacion_id ? Number(row.producto_facturacion_id) : null,
        sedes: row.sedes,
        // La consulta exclusiva de ventas no revela inventario de otras sedes.
        stockTotal: Number(soloVendibles ? row.stock_sede : row.stock_total),
        stockSede: Number(row.stock_sede),
        disponiblesSede: Number(row.disponibles_sede),
        reservadosSede: Number(row.reservados_sede),
        vendidosSede: Number(row.vendidos_sede),
        bajasSede: Number(row.bajas_sede)
    }));
};

exports.listarProductosInventariables = async (plantaKey, user) =>
    listarProductosInventariables(plantaKey, user);

exports.listarProductosVendibles = async (plantaKey, user) =>
    listarProductosInventariables(plantaKey, user, { soloVendibles: true });

exports.catalogosProductosInventariables = async (plantaKey, user) => {
    await validarAcceso(user, plantaKey);
    const [sedes, productosFiscales] = await Promise.all([db.query(`
        SELECT key, nombre
        FROM fg_planta
        WHERE activo = TRUE
          AND empresa_key = 'FAREGAS'
          AND key = ANY($1::varchar[])
        ORDER BY nombre
    `, [SEDES_TRANSFERENCIA_CHIPS]), db.query(`
        SELECT id, codigo_sku, descripcion, precio_referencia
        FROM fg_producto_facturacion
        WHERE activo = TRUE
          AND es_para_venta = TRUE
          AND precio_referencia IS NOT NULL
          AND precio_referencia > 0
          AND (codigo_sku ILIKE '%CHIP%' OR descripcion ILIKE '%CHIP%')
        ORDER BY codigo_sku, descripcion
    `)]);
    return {
        sedes: sedes.rows,
        productosFiscales: productosFiscales.rows.map((row) => ({
            id: Number(row.id),
            codigoSku: row.codigo_sku,
            descripcion: row.descripcion,
            precioVenta: Number(row.precio_referencia)
        }))
    };
};

exports.crearProductoInventariable = async (data, user, ipDireccion = null) => {
    const codigo = normalizarCodigoProducto(data.codigo);
    const nombre = normalizarNombreProducto(data.nombre);
    if (esHojaInventarioRetirada({ codigo, nombre })) throw new Error('PRODUCTO_INVENTARIO_RETIRADO');
    const tipo = String(data.tipo || 'CHIP_SERIALIZADO').trim().toUpperCase();
    if (data.codigoAutogenerable !== undefined && typeof data.codigoAutogenerable !== 'boolean') {
        throw new Error('CONFIGURACION_CODIGO_AUTOGENERABLE_INVALIDA');
    }
    if (data.codigoAutogenerable === true && tipo !== 'CHIP_SERIALIZADO') {
        throw new Error('CODIGOS_DISPONIBLES_SOLO_CHIP_SERIALIZADO');
    }
    const codigoAutogenerable = tipo === 'CHIP_SERIALIZADO' && data.codigoAutogenerable === true;
    const sedes = normalizarSedesProducto(data.sedes);

    if (codigo.length < 2 || codigo.length > 60) throw new Error('CODIGO_PRODUCTO_INVENTARIABLE_INVALIDO');
    if (nombre.length < 2 || nombre.length > 200) throw new Error('NOMBRE_PRODUCTO_INVENTARIABLE_INVALIDO');
    if (tipo.length < 2 || tipo.length > 100) throw new Error('TIPO_PRODUCTO_INVENTARIABLE_INVALIDO');
    validarSedesConfiguracionChips(sedes);

    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const plantas = await client.query(`
            SELECT key
            FROM fg_planta
            WHERE key = ANY($1::varchar[])
              AND activo = TRUE
              AND empresa_key = 'FAREGAS'
        `, [sedes.map((sede) => sede.plantaKey)]);
        if (plantas.rowCount !== sedes.length) throw new Error('SEDE_FAREGAS_INVALIDA');

        const productosFiscales = await cargarProductosFiscalesConfigurados(client, sedes);

        const flagDisponible = await client.query(`
            SELECT EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'fg_producto_inventariable'
                  AND column_name = 'codigo_autogenerable') AS disponible
        `);
        if (!flagDisponible.rows[0]?.disponible && codigoAutogenerable) throw new Error('MIGRACION_006_REQUERIDA');
        const producto = flagDisponible.rows[0]?.disponible
            ? await client.query(`
                INSERT INTO fg_producto_inventariable
                    (codigo, nombre, tipo, producto_facturacion_id, control_stock, activo, codigo_autogenerable)
                VALUES ($1, $2, $3, $4, TRUE, TRUE, $5)
                RETURNING id, codigo, nombre, tipo, codigo_autogenerable
            `, [codigo, nombre, tipo, null, codigoAutogenerable])
            : await client.query(`
                INSERT INTO fg_producto_inventariable
                    (codigo, nombre, tipo, producto_facturacion_id, control_stock, activo)
                VALUES ($1, $2, $3, $4, TRUE, TRUE)
                RETURNING id, codigo, nombre, tipo
            `, [codigo, nombre, tipo, null]);
        const productoId = Number(producto.rows[0].id);

        for (const sede of sedes) {
            await client.query(`
                INSERT INTO fg_producto_inventariable_sede (
                    producto_inventariable_id, planta_key, precio, activo,
                    stock_permitido, venta_habilitada, producto_facturacion_id
                ) VALUES ($1, $2, $3, TRUE, $4, $5, $6)
            `, [
                productoId,
                sede.plantaKey,
                productosFiscales.get(sede.productoFacturacionId) || 0,
                sede.stockPermitido,
                sede.ventaHabilitada,
                sede.productoFacturacionId
            ]);
        }

        await client.query(`
            INSERT INTO fg_auditoria_config
                (username, entidad, accion, identificador, detalles, planta_key, ip_direccion)
            VALUES ($1, 'PRODUCTO_INVENTARIABLE', 'CREAR_PRODUCTO_INVENTARIABLE', $2, $3, NULL, $4)
        `, [
            user.username,
            codigo,
            JSON.stringify({ producto: producto.rows[0], sedes }),
            ipDireccion
        ]);

        await client.query('COMMIT');
        return { ...producto.rows[0], id: productoId };
    } catch (error) {
        await client.query('ROLLBACK');
        if (error.code === '23505') throw new Error('PRODUCTO_INVENTARIABLE_DUPLICADO');
        if (error.code === '42703') throw new Error('MIGRACION_006_REQUERIDA');
        throw error;
    } finally {
        client.release();
    }
};


exports.editarProductoInventariable = async (id, data, user, ipDireccion = null) => {
    const nombre = normalizarNombreProducto(data.nombre);
    const tipo = String(data.tipo || 'OTRO_PRODUCTO_FISICO').trim().toUpperCase();
    if (data.codigoAutogenerable !== undefined && typeof data.codigoAutogenerable !== 'boolean') {
        throw new Error('CONFIGURACION_CODIGO_AUTOGENERABLE_INVALIDA');
    }
    if (data.codigoAutogenerable === true && tipo !== 'CHIP_SERIALIZADO') {
        throw new Error('CODIGOS_DISPONIBLES_SOLO_CHIP_SERIALIZADO');
    }
    const codigoAutogenerable = tipo === 'CHIP_SERIALIZADO'
        ? (data.codigoAutogenerable === undefined ? null : data.codigoAutogenerable)
        : false;
    const sedes = normalizarSedesProducto(data.sedes);

    if (nombre.length < 2 || nombre.length > 200) throw new Error('NOMBRE_PRODUCTO_INVENTARIABLE_INVALIDO');
    if (tipo.length < 2 || tipo.length > 100) throw new Error('TIPO_PRODUCTO_INVENTARIABLE_INVALIDO');
    validarSedesConfiguracionChips(sedes);

    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const check = await client.query('SELECT codigo, nombre FROM fg_producto_inventariable WHERE id = $1 AND activo = TRUE FOR UPDATE', [id]);
        if (!check.rowCount) throw new Error('PRODUCTO_INVENTARIABLE_NO_ENCONTRADO');
        const codigo = check.rows[0].codigo;
        if (esHojaInventarioRetirada({ codigo, nombre: check.rows[0].nombre })
            || esHojaInventarioRetirada({ codigo, nombre })) throw new Error('PRODUCTO_INVENTARIO_RETIRADO');

        if (sedes.length > 0) {
            const plantas = await client.query(`
                SELECT key
                FROM fg_planta
                WHERE key = ANY($1::varchar[])
                  AND activo = TRUE
                  AND empresa_key = 'FAREGAS'
            `, [sedes.map((sede) => sede.plantaKey)]);
            if (plantas.rowCount !== sedes.length) throw new Error('SEDE_FAREGAS_INVALIDA');
        }

        const productosFiscales = await cargarProductosFiscalesConfigurados(client, sedes);

        const flagDisponible = await client.query(`
            SELECT EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'fg_producto_inventariable'
                  AND column_name = 'codigo_autogenerable') AS disponible
        `);
        if (!flagDisponible.rows[0]?.disponible && data.codigoAutogenerable === true) throw new Error('MIGRACION_006_REQUERIDA');
        if (flagDisponible.rows[0]?.disponible) {
            await client.query(`
                UPDATE fg_producto_inventariable
                SET nombre = $1, tipo = $2,
                    codigo_autogenerable = COALESCE($3, codigo_autogenerable),
                    fecha_modificacion = NOW()
                WHERE id = $4
            `, [nombre, tipo, codigoAutogenerable, id]);
        } else {
            await client.query(`
                UPDATE fg_producto_inventariable
                SET nombre = $1, tipo = $2, fecha_modificacion = NOW()
                WHERE id = $3
            `, [nombre, tipo, id]);
        }

        await client.query(`
            UPDATE fg_producto_inventariable_sede
            SET activo = FALSE
            WHERE producto_inventariable_id = $1
              AND planta_key = ANY($2::varchar[])
        `, [id, SEDES_OPERATIVAS_CHIPS]);

        for (const sede of sedes) {
            await client.query(`
                INSERT INTO fg_producto_inventariable_sede (
                    producto_inventariable_id, planta_key, precio, activo,
                    stock_permitido, venta_habilitada, producto_facturacion_id
                ) VALUES ($1, $2, $3, TRUE, $4, $5, $6)
                ON CONFLICT (producto_inventariable_id, planta_key)
                DO UPDATE SET
                    precio = fg_producto_inventariable_sede.precio,
                    activo = TRUE,
                    stock_permitido = EXCLUDED.stock_permitido,
                    venta_habilitada = EXCLUDED.venta_habilitada,
                    producto_facturacion_id = EXCLUDED.producto_facturacion_id
            `, [
                id,
                sede.plantaKey,
                productosFiscales.get(sede.productoFacturacionId) || 0,
                sede.stockPermitido,
                sede.ventaHabilitada,
                sede.productoFacturacionId || null
            ]);
        }

        await client.query(`
            INSERT INTO fg_auditoria_config
                (username, entidad, accion, identificador, detalles, planta_key, ip_direccion)
            VALUES ($1, 'PRODUCTO_INVENTARIABLE', 'EDITAR_PRODUCTO_INVENTARIABLE', $2, $3, NULL, $4)
        `, [
            user.username,
            codigo,
            JSON.stringify({ nombre, tipo, sedes }),
            ipDireccion
        ]);

        await client.query('COMMIT');
        return { id, codigo, nombre, tipo, codigoAutogenerable: codigoAutogenerable === true };
    } catch (error) {
        await client.query('ROLLBACK');
        if (error.code === '42703') throw new Error('MIGRACION_006_REQUERIDA');
        throw error;
    } finally {
        client.release();
    }
};

exports.eliminarProductoInventariable = async (id, user, ipDireccion = null) => {
    const tipoId = Number(id);
    if (!Number.isSafeInteger(tipoId) || tipoId <= 0) throw new Error('TIPO_CHIP_INVALIDO');

    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const tipo = await client.query(`
            SELECT id, codigo, nombre, tipo, activo
            FROM fg_producto_inventariable
            WHERE id = $1
            FOR UPDATE
        `, [tipoId]);
        if (tipo.rowCount === 0) throw new Error('TIPO_CHIP_NO_ENCONTRADO');

        const impacto = await chipsTiposImpactoService.calcularImpactoEnTransaccion(
            client, tipoId, tipo.rows[0]
        );
        const limpieza = await chipsTiposImpactoService.eliminarTipoConDependencias(client, impacto);

        await client.query(`
            INSERT INTO fg_auditoria_config
                (username, entidad, accion, identificador, detalles, planta_key, ip_direccion)
            VALUES ($1, 'PRODUCTO_INVENTARIABLE', 'ELIMINAR_TIPO_CHIP', $2, $3, NULL, $4)
        `, [
            user.username,
            tipo.rows[0].codigo,
            JSON.stringify({
                eliminado: tipo.rows[0],
                limpieza,
                productos_fiscales_conservados: impacto.productosFiscalesPreservados,
                certificados_conservados: impacto.certificadosPreservados,
                ambiente: impacto.ambiente
            }),
            ipDireccion
        ]);

        await client.query('COMMIT');
        return {
            tipoEliminado: limpieza.tipoEliminado,
            codigo: tipo.rows[0].codigo,
            nombre: tipo.rows[0].nombre,
            ...limpieza
        };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
};

exports.obtenerImpactoTipoChip = (id) => chipsTiposImpactoService.preview(Number(id));

exports.consultarDisponibilidad = async ({ plantaKey, numeroChip, certificadoId }, user) => {
    await validarAcceso(user, plantaKey);
    const numero = normalizarNumeroChip(numeroChip);
    if (!esNumeroChipCertificadoValido(numero)) throw new Error('NUMERO_CHIP_INVALIDO');
    exigirStockPermitido(await productoChip(db, plantaKey));

    const idCertificado = certificadoId === undefined || certificadoId === null || certificadoId === ''
        ? null
        : Number(certificadoId);
    if (idCertificado !== null && (!Number.isSafeInteger(idCertificado) || idCertificado <= 0)) {
        throw new Error('CERTIFICADO_INVALIDO');
    }
    if (idCertificado !== null) {
        const certificado = await db.query(
            'SELECT planta_key FROM fg_certificado WHERE id = $1',
            [idCertificado]
        );
        if (!certificado.rowCount || certificado.rows[0].planta_key !== plantaKey) {
            throw new Error('CERTIFICADO_INVALIDO');
        }
    }

    const result = await db.query(`
        SELECT c.id, c.numero_chip, c.estado, c.planta_actual_key,
               p.nombre AS planta_nombre,
               cc.certificado_id
        FROM fg_chip c
        JOIN fg_planta p ON p.key = c.planta_actual_key
        LEFT JOIN fg_certificado_chip cc ON cc.chip_id = c.id
        WHERE c.numero_chip = $1
    `, [numero]);

    if (!result.rowCount) {
        return {
            numeroChip: numero,
            encontrado: false,
            disponible: false,
            asignadoAlCertificado: false,
            codigo: 'CHIP_NO_ENCONTRADO'
        };
    }

    const chip = result.rows[0];
    const asignadoAlCertificado = idCertificado !== null
        && Number(chip.certificado_id) === idCertificado;
    let codigo = 'CHIP_NO_DISPONIBLE';
    if (chip.planta_actual_key !== plantaKey) codigo = 'CHIP_OTRA_SEDE';
    else if (asignadoAlCertificado && ['DISPONIBLE', 'VENDIDO'].includes(chip.estado)) codigo = 'ASIGNADO_CERTIFICADO';
    else if (!chip.certificado_id && chip.estado === 'DISPONIBLE') codigo = 'DISPONIBLE';

    return {
        id: Number(chip.id),
        numeroChip: chip.numero_chip,
        encontrado: true,
        disponible: codigo === 'DISPONIBLE' || codigo === 'ASIGNADO_CERTIFICADO',
        asignadoAlCertificado,
        estado: chip.estado,
        plantaNombre: chip.planta_nombre,
        codigo
    };
};

exports.proponerCodigosDisponibles = async ({ plantaKey, productoInventariableId, prefijo, cantidad, digitos, minimo }, user) => {
    validarSedeAlmacenChips(plantaKey);
    await validarAcceso(user, plantaKey);
    const idProducto = Number(productoInventariableId);
    if (!Number.isSafeInteger(idProducto) || idProducto <= 0) throw new Error('PRODUCTO_INVENTARIABLE_NO_ENCONTRADO');
    const solicitud = normalizarSolicitudCodigosDisponibles({ prefijo, cantidad, digitos, minimo });
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        if (!await migracion006Disponible(client)) throw new Error('MIGRACION_006_REQUERIDA');
        await adquirirLockCodigosChips(client);
        await limpiarReservasVencidas(client);
        const producto = await productoInventariable(client, idProducto, true);
        exigirCodigoAutogenerable(producto);
        await exigirProductoActivoEnSedeParaGenerar(client, producto.id, plantaKey);

        const codigos = [];
        const omitidos = [];
        let numero = solicitud.minimo;
        let intentos = 0;
        while (codigos.length < solicitud.cantidad && intentos < MAX_INTENTOS_BUSQUEDA) {
            const tamanoLote = Math.min(500, MAX_INTENTOS_BUSQUEDA - intentos);
            const candidatos = Array.from({ length: tamanoLote }, (_, indice) => formatearCodigoDisponible({
                ...solicitud,
                numero: numero + BigInt(indice)
            }));
            const [existentes, reservados] = await Promise.all([
                client.query('SELECT numero_chip FROM fg_chip WHERE numero_chip = ANY($1::varchar[])', [candidatos]),
                client.query(`SELECT numero_chip FROM fg_chip_codigo_reserva
                    WHERE numero_chip = ANY($1::varchar[]) AND vence_en > NOW()`, [candidatos])
            ]);
            const ocupados = new Set([
                ...existentes.rows.map((row) => String(row.numero_chip).toUpperCase()),
                ...reservados.rows.map((row) => String(row.numero_chip).toUpperCase())
            ]);

            for (const codigo of candidatos) {
                if (ocupados.has(codigo)) omitidos.push(codigo);
                else codigos.push(codigo);
                numero += 1n;
                intentos += 1;
                if (codigos.length === solicitud.cantidad || intentos >= MAX_INTENTOS_BUSQUEDA) break;
            }
        }

        if (codigos.length !== solicitud.cantidad) {
            const error = new Error('CODIGOS_DISPONIBLES_NO_ENCONTRADOS');
            error.detalles = { solicitados: solicitud.cantidad, encontrados: codigos.length, omitidos, intentos };
            throw error;
        }

        const token = crypto.randomUUID();
        const reserva = await client.query(`
            INSERT INTO fg_chip_codigo_reserva
                (token, numero_chip, producto_inventariable_id, planta_key, creado_por, vence_en)
            SELECT $1::uuid, codigo, $3::bigint, $4::varchar, $5::varchar,
                   NOW() + ($6::int * INTERVAL '1 minute')
            FROM unnest($2::varchar[]) AS codigo
            RETURNING vence_en
        `, [token, codigos, producto.id, plantaKey, user.username, DURACION_RESERVA_CODIGOS_MINUTOS]);
        await client.query('COMMIT');
        return {
            token,
            prefijo: solicitud.prefijo,
            cantidad: codigos.length,
            digitos: solicitud.digitos,
            codigos,
            omitidos,
            venceEn: reserva.rows[0]?.vence_en || null
        };
    } catch (error) {
        await client.query('ROLLBACK');
        if (error.code === '42P01' || error.code === '42703') throw new Error('MIGRACION_006_REQUERIDA');
        throw error;
    } finally {
        client.release();
    }
};

exports.ingresar = async ({ plantaKey, productoInventariableId, numeros, referencia, modoCodigo, tokenPropuesta }, user) => {
    validarSedeAlmacenChips(plantaKey);
    await validarAcceso(user, plantaKey);
    const lote = normalizarLoteScanner(Array.isArray(numeros) ? numeros.join('\n') : numeros);
    if (!lote.validos.length || lote.duplicados.length || lote.errores.length) {
        const error = new Error('LOTE_CHIPS_INVALIDO'); error.detalles = lote; throw error;
    }
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        await adquirirLockCodigosChips(client);
        const reservasHabilitadas = await migracion006Disponible(client);
        if (reservasHabilitadas) await limpiarReservasVencidas(client);
        const producto = await productoInventariable(client, productoInventariableId || null, true);

        let tokenReserva = null;
        if (modoCodigo === 'GENERADOS') {
            if (!reservasHabilitadas) throw new Error('MIGRACION_006_REQUERIDA');
            exigirCodigoAutogenerable(producto);
            await exigirProductoActivoEnSedeParaGenerar(client, producto.id, plantaKey);
            if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(tokenPropuesta || ''))) {
                throw new Error('CODIGOS_PROPUESTA_INVALIDA');
            }
            const reserva = await client.query(`
                SELECT numero_chip, vence_en
                FROM fg_chip_codigo_reserva
                WHERE token = $1::uuid
                  AND producto_inventariable_id = $2
                  AND planta_key = $3
                ORDER BY id
                FOR UPDATE
            `, [tokenPropuesta, producto.id, plantaKey]);
            if (!reserva.rowCount) throw new Error('CODIGOS_PROPUESTA_EXPIRADA');
            const reservados = reserva.rows.map((row) => String(row.numero_chip).toUpperCase());
            const recibidos = [...lote.validos].sort();
            const reservadosOrdenados = [...reservados].sort();
            if (recibidos.length !== reservadosOrdenados.length
                || recibidos.some((codigo, indice) => codigo !== reservadosOrdenados[indice])) {
                throw new Error('CODIGOS_PROPUESTA_INVALIDA');
            }
            tokenReserva = tokenPropuesta;
        } else if (modoCodigo !== undefined || tokenPropuesta) {
            throw new Error('CODIGOS_PROPUESTA_INVALIDA');
        }

        const existentes = await client.query('SELECT numero_chip FROM fg_chip WHERE numero_chip = ANY($1::varchar[])', [lote.validos]);
        if (existentes.rowCount) {
            const error = new Error('CHIP_DUPLICADO'); error.detalles = existentes.rows.map(r => r.numero_chip); throw error;
        }
        if (!tokenReserva && reservasHabilitadas) {
            const ocupados = await client.query(`SELECT numero_chip FROM fg_chip_codigo_reserva
                WHERE numero_chip = ANY($1::varchar[]) AND vence_en > NOW()`, [lote.validos]);
            if (ocupados.rowCount) {
                const error = new Error('CHIP_CODIGO_RESERVADO');
                error.detalles = ocupados.rows.map((row) => row.numero_chip);
                throw error;
            }
        }
        const creados = [];
        for (const numero of lote.validos) {
            const chip = await client.query(`INSERT INTO fg_chip
                (producto_inventariable_id,numero_chip,planta_actual_key,creado_por)
                VALUES ($1,$2,$3,$4) RETURNING id,numero_chip,estado`, [producto.id, numero, plantaKey, user.username]);
            creados.push(chip.rows[0]);
            await client.query(`INSERT INTO fg_chip_movimiento
                (chip_id,tipo_movimiento,planta_destino_key,usuario,referencia)
                VALUES ($1,'INGRESO',$2,$3,$4)`, [chip.rows[0].id, plantaKey, user.username, referencia || null]);
        }
        if (tokenReserva) await client.query('DELETE FROM fg_chip_codigo_reserva WHERE token = $1::uuid', [tokenReserva]);
        await client.query('COMMIT'); return creados;
    } catch (e) {
        await client.query('ROLLBACK');
        if (e.code === '42P01' || e.code === '42703') throw new Error('MIGRACION_006_REQUERIDA');
        if (e.code === '23505' && (!e.constraint || e.constraint === 'fg_chip_numero_chip_key' || e.constraint === 'uq_fg_chip_codigo_reserva_numero')) {
            const error = new Error('CHIP_DUPLICADO');
            error.detalles = lote.validos;
            throw error;
        }
        throw e;
    } finally { client.release(); }
};

exports.transferir = async ({ origenKey, destinoKey, productoInventariableId, numeros, referencia }, user) => {
    const origenPermitido = validarSedeTransferenciaChips(origenKey);
    const destinoPermitido = validarSedeTransferenciaChips(destinoKey);
    if (origenPermitido === destinoPermitido) throw new Error('SEDES_IGUALES');
    await validarAcceso(user, origenKey); await validarAcceso(user, destinoKey);
    const lote = normalizarLoteScanner(Array.isArray(numeros) ? numeros.join('\n') : numeros);
    if (!lote.validos.length || lote.duplicados.length || lote.errores.length) throw new Error('LOTE_CHIPS_INVALIDO');
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const producto = await productoInventariable(client, productoInventariableId || null, true);
        const chips = await client.query(`SELECT id,numero_chip,estado,planta_actual_key FROM fg_chip
            WHERE numero_chip=ANY($1::varchar[])
              AND producto_inventariable_id=$2
            ORDER BY id FOR UPDATE`, [lote.validos, producto.id]);
        if (chips.rowCount !== lote.validos.length) throw new Error('CHIP_NO_ENCONTRADO');
        for (const chip of chips.rows) {
            if (chip.planta_actual_key !== origenKey) throw new Error('CHIP_OTRA_SEDE');
            if (chip.estado !== 'DISPONIBLE') throw new Error('CHIP_NO_DISPONIBLE');
            const seleccionado = await client.query('SELECT 1 FROM fg_certificado_chip WHERE chip_id = $1', [chip.id]);
            if (seleccionado.rowCount) throw new Error('CHIP_ASIGNADO_CERTIFICADO');
            await client.query(`UPDATE fg_chip SET planta_actual_key=$2,actualizado_por=$3,actualizado_en=NOW() WHERE id=$1`, [chip.id,destinoKey,user.username]);
            await client.query(`INSERT INTO fg_chip_movimiento
                (chip_id,tipo_movimiento,planta_origen_key,planta_destino_key,usuario,referencia)
                VALUES ($1,'TRANSFERENCIA',$2,$3,$4,$5)`, [chip.id,origenKey,destinoKey,user.username,referencia||null]);
        }
        await client.query('COMMIT'); return chips.rowCount;
    } catch(e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
};

const saldoPendienteSql = `
    SELECT COALESCE(SUM(CASE
        WHEN tipo = 'RECEPCION' OR sede_destino = $1 THEN cantidad ELSE -cantidad END), 0)::bigint AS pendiente
    FROM fg_chip_inventario_pendiente
    WHERE producto_inventariable_id = $2 AND (sede_origen = $1 OR sede_destino = $1)`;

const errorInventarioChip = (codigo, statusCode) => Object.assign(new Error(codigo), { statusCode });

// Sedes que el usuario puede elegir en Inventario físico: solo las sedes
// operativas de chips (COLINA, SURCO y SURQUILLO, por su key real) que además
// tenga asignadas. No crea ni infiere sedes.
exports.sedesInventarioFisico = async (user) => {
    const asignadas = await authService.getPlantasPorUsuario(user.username, user.perfil_id);
    const permitidas = new Set((asignadas || []).map(p => String(p.key)));
    const { rows } = await db.query(`SELECT key, nombre FROM fg_planta
        WHERE key = ANY($1::varchar[]) AND activo = TRUE ORDER BY nombre`, [SEDES_OPERATIVAS_CHIPS]);
    return rows.filter(r => permitidas.has(String(r.key))).map(r => ({ key: String(r.key), nombre: r.nombre }));
};

// --- Almacén central de chips (migración 020) ---------------------------------------------------------
// Recibe por cantidad, sin códigos. No es una sede: no consolida, no vende y no emite. Una distribución descuenta
// del central y registra, con la misma solicitud, la recepción pendiente de consolidar de la sede.
const ALMACEN_CENTRAL = 'ALMACEN_CENTRAL';
exports.PERMISOS_CENTRAL = Object.freeze({
    ver: 'FAREGAS_CHIPS_CENTRAL_VER', recibir: 'FAREGAS_CHIPS_CENTRAL_RECIBIR', distribuir: 'FAREGAS_CHIPS_CENTRAL_DISTRIBUIR'
});
let centralInstaladoHasta = 0;
const centralInstalado = async () => {
    if (Date.now() < centralInstaladoHasta) return true;
    const { rows } = await db.query("SELECT to_regclass('public.fg_chip_almacen_central') IS NOT NULL AS listo");
    if (rows?.[0]?.listo !== true) return false;
    centralInstaladoHasta = Date.now() + 60000;
    return true;
};
const exigirCentral = async () => {
    if (!await centralInstalado()) throw errorInventarioChip('ALMACEN_CENTRAL_NO_INSTALADO', 503);
};
/** Condición SQL: la recepción `p` de la sede vino del central. */
const deCentralSql = async () => (await centralInstalado()
    ? 'EXISTS (SELECT 1 FROM fg_chip_almacen_central a WHERE a.solicitud = p.solicitud)' : 'FALSE');
const solicitudValida = (valor) => {
    const clave = String(valor || '').toLowerCase();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(clave)) {
        throw errorInventarioChip('SOLICITUD_CHIP_INVALIDA', 400);
    }
    return clave;
};
const textoCentral = (valor, maximo) => String(valor ?? '').trim().slice(0, maximo) || null;

exports.resumenAlmacenCentral = async (user) => {
    await exigirCentral();
    const producto = await productoInventariable(db);
    const sedes = await exports.sedesInventarioFisico(user);
    const { rows: [totales] } = await db.query(`
        SELECT COALESCE((SELECT saldo FROM fg_chip_almacen_central_saldo WHERE producto_inventariable_id = $1), 0)::float8 AS saldo,
               COALESCE(SUM(CASE tipo WHEN 'RECEPCION' THEN cantidad WHEN 'ANULACION' THEN -cantidad ELSE 0 END), 0)::float8 AS recibidos,
               COALESCE(SUM(cantidad) FILTER (WHERE tipo = 'DISTRIBUCION'), 0)::float8 AS distribuidos
        FROM fg_chip_almacen_central WHERE producto_inventariable_id = $1`, [producto.id]);
    const { rows } = await db.query(`
        SELECT s.key, COALESCE((SELECT SUM(CASE WHEN tipo = 'RECEPCION' OR sede_destino = s.key THEN cantidad ELSE -cantidad END)
                FROM fg_chip_inventario_pendiente
                WHERE producto_inventariable_id = $2 AND (sede_origen = s.key OR sede_destino = s.key)), 0)::float8 AS pendiente,
            count(c.id) FILTER (WHERE c.estado = 'DISPONIBLE')::float8 AS disponibles,
            count(c.id) FILTER (WHERE c.estado = 'RESERVADO')::float8 AS reservados
        FROM unnest($1::varchar[]) s(key)
        LEFT JOIN fg_chip c ON c.planta_actual_key = s.key AND c.producto_inventariable_id = $2
        GROUP BY s.key`, [sedes.map((s) => s.key), producto.id]);
    return { ...totales, sedes: sedes.map((s) => {
        const { pendiente, disponibles, reservados } = rows.find((r) => r.key === s.key);
        return { ...s, pendiente, disponibles, reservados, fisico: pendiente + disponibles + reservados };
    }) };
};

exports.kardexAlmacenCentral = async ({ desde, hasta, tipo, page, pageSize } = {}) => {
    await exigirCentral();
    if ((desde && !FECHA_ISO.test(desde)) || (hasta && !FECHA_ISO.test(hasta)) || (desde && hasta && desde > hasta)) {
        throw errorInventarioChip('RANGO_FECHAS_INVALIDO', 400);
    }
    const tamano = Math.min(Math.max(parseInt(pageSize, 10) || 50, 1), 200);
    const pagina = Math.max(parseInt(page, 10) || 1, 1);
    const { rows } = await db.query(`
        SELECT COUNT(*) OVER ()::int AS total_filas, m.id::int AS id, m.solicitud, m.fecha, m.tipo, m.cantidad, m.saldo_anterior::float8 AS "saldoAnterior",
               m.saldo_posterior::float8 AS "saldoPosterior", m.sede_destino AS "sedeDestino", p.nombre AS destino,
               m.documento, m.observacion, m.usuario,
               EXISTS (SELECT 1 FROM fg_chip_almacen_central a WHERE a.anula_solicitud = m.solicitud) AS anulado
        FROM fg_chip_almacen_central m LEFT JOIN fg_planta p ON p.key = m.sede_destino
        WHERE ($1::text IS NULL OR m.tipo = $1)
          AND ($2::date IS NULL OR m.fecha >= $2::date::timestamp AT TIME ZONE 'America/Lima')
          AND ($3::date IS NULL OR m.fecha < ($3::date + 1)::timestamp AT TIME ZONE 'America/Lima')
        ORDER BY m.id DESC LIMIT $4 OFFSET $5`, [tipo || null, desde || null, hasta || null, tamano, (pagina - 1) * tamano]);
    const total = rows[0]?.total_filas || 0;
    return { total, page: pagina, limit: tamano, totalPages: Math.ceil(total / tamano),
        movimientos: rows.map(({ total_filas: _t, ...fila }) => fila) };
};

exports.moverAlmacenCentral = async (tipo, { plantaKey, cantidad, documento, observacion, solicitud, recepcion }, user) => {
    await exigirCentral();
    const clave = solicitudValida(solicitud);
    const anula = tipo === 'ANULACION' ? solicitudValida(recepcion) : null;
    const destino = tipo === 'DISTRIBUCION' ? validarSedeAlmacenChips(plantaKey) : null;
    if (destino) await validarAcceso(user, destino);
    if (!anula && (!Number.isSafeInteger(cantidad) || cantidad < 1 || cantidad > 1000000)) {
        throw errorInventarioChip('CANTIDAD_INVALIDA', 400);
    }
    const detalle = textoCentral(observacion, 500);
    if (anula && !detalle) throw errorInventarioChip('MOTIVO_REQUERIDO', 400);

    const client = await db.connect();
    try {
        await client.query('BEGIN');
        await adquirirLockCodigosChips(client);
        const producto = await productoInventariable(client, null, true);
        if (producto.tipo !== 'CHIP_SERIALIZADO') throw errorInventarioChip('PRODUCTO_CHIP_NO_SERIALIZADO', 409);
        if (destino) exigirStockPermitido(await productoInventariableEnSede(client, destino, producto.id, true));
        let unidades = cantidad;
        if (anula) {
            const { rows: [original] } = await client.query(
                "SELECT cantidad FROM fg_chip_almacen_central WHERE solicitud = $1 AND tipo = 'RECEPCION'", [anula]);
            if (!original) throw errorInventarioChip('CENTRAL_RECEPCION_NO_ENCONTRADA', 404);
            unidades = original.cantidad;
        }
        const { rows: [previa] } = await client.query(
            'SELECT * FROM fg_chip_almacen_central WHERE solicitud = $1 OR anula_solicitud = $2', [clave, anula]);
        if (previa) {
            if (previa.tipo !== tipo || previa.cantidad !== unidades || (previa.sede_destino || null) !== destino
                || (previa.anula_solicitud || null) !== anula || (!anula && previa.usuario !== user.username)) {
                throw errorInventarioChip('SOLICITUD_CHIP_CONFLICTIVA', 409);
            }
            await client.query('COMMIT');
            return { cantidad: unidades, saldo: Number(previa.saldo_posterior), repetida: true };
        }
        const { rows: [movimiento] } = await client.query(`INSERT INTO fg_chip_almacen_central
            (solicitud, producto_inventariable_id, tipo, cantidad, sede_destino, anula_solicitud, documento, observacion, usuario)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING saldo_posterior`,
        [clave, producto.id, tipo, unidades, destino, anula, textoCentral(documento, 100), detalle, user.username]);
        if (destino) {
            await client.query(`INSERT INTO fg_chip_inventario_pendiente
                (solicitud, producto_inventariable_id, sede_origen, tipo, cantidad, usuario)
                VALUES ($1,$2,$3,'RECEPCION',$4,$5)`, [clave, producto.id, destino, unidades, user.username]);
        }
        await client.query('COMMIT');
        return { cantidad: unidades, saldo: Number(movimiento.saldo_posterior), repetida: false };
    } catch (error) {
        await client.query('ROLLBACK');
        if (error.code === 'P0001' && String(error.message).startsWith('CENTRAL_')) throw errorInventarioChip(error.message, 409);
        if (error.code === '23505') throw errorInventarioChip('SOLICITUD_CHIP_CONFLICTIVA', 409);
        throw error;
    } finally {
        client.release();
    }
};

exports.inventarioFisico = async (plantaKey, user) => {
    validarSedeAlmacenChips(plantaKey);
    await validarAcceso(user, plantaKey);
    const producto = await productoChip(db, plantaKey);
    const { rows: [saldo] } = await db.query(`
        WITH saldo AS (${saldoPendienteSql}), chips AS (
            SELECT count(*) FILTER (WHERE estado = 'DISPONIBLE')::bigint AS disponibles,
                   count(*) FILTER (WHERE estado = 'RESERVADO')::bigint AS reservados,
                   count(*) FILTER (WHERE estado = 'VENDIDO')::bigint AS vendidos
            FROM fg_chip WHERE planta_actual_key = $1 AND producto_inventariable_id = $2
        )
        SELECT pendiente, disponibles, reservados, vendidos, pendiente + disponibles + reservados AS fisico
        FROM saldo CROSS JOIN chips`, [plantaKey, producto.id]);
    const { rows: movimientos } = await db.query(`
        SELECT solicitud, tipo, cantidad, sede_origen, sede_destino, usuario, fecha, ${await deCentralSql()} AS desde_central
        FROM fg_chip_inventario_pendiente p
        WHERE producto_inventariable_id = $2 AND (sede_origen = $1 OR sede_destino = $1)
        ORDER BY fecha DESC, solicitud DESC LIMIT 30`, [plantaKey, producto.id]);
    return { productoId: Number(producto.id), stockPermitido: producto.stock_permitido === true,
        saldos: Object.fromEntries(Object.entries(saldo).map(([campo, valor]) => [campo, Number(valor)])), movimientos };
};

// Kardex de chips por sede: cada fila suma o resta del stock físico de la sede
// (pendientes + disponibles + reservados), el mismo que muestra Inventario.
// Las consolidaciones, reservas y liberaciones no cambian el stock físico y salen con 0.
// Si hay existencias sin movimiento registrado (cargas anteriores al kardex),
// aparecen como "Saldo inicial", para que el saldo final cuadre con Inventario.
const FECHA_KARDEX = /^\d{4}-\d{2}-\d{2}$/;
const kardexSql = (deCentral) => `
    WITH pendientes AS (
        SELECT p.fecha::timestamptz AS fecha, p.tipo AS tipo,
               CASE WHEN p.tipo = 'RECEPCION' AND p.sede_origen = $1 THEN p.cantidad
                    WHEN p.tipo = 'TRANSFERENCIA' AND p.sede_destino = $1 THEN p.cantidad ELSE 0 END AS entrada,
               CASE WHEN p.tipo = 'TRANSFERENCIA' AND p.sede_origen = $1 THEN p.cantidad ELSE 0 END AS salida,
               CASE WHEN p.tipo = 'CONSOLIDACION' THEN p.cantidad ELSE 0 END AS informativo,
               CASE WHEN p.tipo = 'TRANSFERENCIA' THEN CASE WHEN p.sede_origen = $1 THEN p.sede_destino ELSE p.sede_origen END
                    WHEN p.tipo = 'RECEPCION' AND ${deCentral} THEN '${ALMACEN_CENTRAL}' END AS otra_sede,
               p.usuario, NULL::text AS referencia, p.codigos[1:5]::text[] AS codigos, 'PENDIENTE' AS origen, p.solicitud::text AS clave
        FROM fg_chip_inventario_pendiente p
        WHERE p.producto_inventariable_id = $2 AND (p.sede_origen = $1 OR p.sede_destino = $1)
    ), identificados AS (
        SELECT MIN(m.fecha)::timestamptz AS fecha, m.tipo_movimiento AS tipo,
               COUNT(*) FILTER (WHERE (m.tipo_movimiento IN ('INGRESO', 'AJUSTE') AND m.planta_destino_key = $1)
                   OR (m.tipo_movimiento = 'TRANSFERENCIA' AND m.planta_destino_key = $1))::bigint AS entrada,
               COUNT(*) FILTER (WHERE (m.tipo_movimiento = 'TRANSFERENCIA' AND m.planta_origen_key = $1)
                   OR (m.tipo_movimiento IN ('VENTA', 'BAJA') AND COALESCE(m.planta_origen_key, c.planta_actual_key) = $1))::bigint AS salida,
               COUNT(*) FILTER (WHERE m.tipo_movimiento IN ('RESERVA', 'LIBERACION'))::bigint AS informativo,
               MAX(CASE WHEN m.tipo_movimiento = 'TRANSFERENCIA' THEN CASE WHEN m.planta_origen_key = $1 THEN m.planta_destino_key ELSE m.planta_origen_key END END) AS otra_sede,
               m.usuario, MAX(m.referencia) AS referencia, (array_agg(c.numero_chip ORDER BY c.numero_chip))[1:5]::text[] AS codigos,
               'IDENTIFICADO' AS origen,
               concat_ws('-', m.tipo_movimiento, date_trunc('second', m.fecha), m.usuario, m.operacion_comercial_id, m.certificado_id) AS clave
        FROM fg_chip_movimiento m
        JOIN fg_chip c ON c.id = m.chip_id AND c.producto_inventariable_id = $2
        WHERE $1 IN (m.planta_origen_key, m.planta_destino_key)
           OR (m.planta_origen_key IS NULL AND m.planta_destino_key IS NULL AND c.planta_actual_key = $1)
        GROUP BY date_trunc('second', m.fecha), m.tipo_movimiento, m.usuario, m.operacion_comercial_id, m.certificado_id
    ), todos AS (
        SELECT * FROM pendientes UNION ALL SELECT * FROM identificados
    )
    SELECT *, SUM(entrada - salida) OVER (ORDER BY fecha, clave ROWS UNBOUNDED PRECEDING)::bigint AS acumulado
    FROM todos ORDER BY fecha, clave`;

exports.kardexChips = async (plantaKey, { desde, hasta, tipo, page, pageSize } = {}, user) => {
    validarSedeAlmacenChips(plantaKey);
    await validarAcceso(user, plantaKey);
    if ((desde && !FECHA_KARDEX.test(desde)) || (hasta && !FECHA_KARDEX.test(hasta)) || (desde && hasta && desde > hasta)) {
        throw errorInventarioChip('RANGO_FECHAS_INVALIDO', 400);
    }
    const tamano = Math.min(Math.max(parseInt(pageSize, 10) || 50, 1), 200);
    const pagina = Math.max(parseInt(page, 10) || 1, 1);
    const resumen = await exports.inventarioFisico(plantaKey, user);
    const { rows } = await db.query(kardexSql(await deCentralSql()), [plantaKey, resumen.productoId]);
    const totalMovimientos = rows.reduce((suma, r) => suma + Number(r.entrada) - Number(r.salida), 0);
    const saldoInicial = resumen.saldos.fisico - totalMovimientos;
    const dia = (fecha) => new Date(new Date(fecha).getTime() - 5 * 3600 * 1000).toISOString().slice(0, 10); // hora de Lima
    let saldoAntes = saldoInicial;
    const filas = [];
    for (const r of rows) {
        const saldo = saldoInicial + Number(r.acumulado);
        if (desde && dia(r.fecha) < desde) { saldoAntes = saldo; continue; }
        if (hasta && dia(r.fecha) > hasta) continue;
        if (tipo && r.tipo !== tipo) continue; // El saldo de cada fila sigue siendo el real de la sede.
        filas.push({
            fecha: r.fecha, tipo: r.tipo, origen: r.origen, entrada: Number(r.entrada), salida: Number(r.salida),
            informativo: Number(r.informativo), saldo, otraSede: r.otra_sede || null, usuario: r.usuario,
            referencia: r.referencia || null, codigos: r.codigos || []
        });
    }
    filas.reverse();
    const total = filas.length;
    return {
        productoId: resumen.productoId, saldoActual: resumen.saldos.fisico, saldoInicial, saldoAntesDelRango: saldoAntes,
        entradas: filas.reduce((s, f) => s + f.entrada, 0), salidas: filas.reduce((s, f) => s + f.salida, 0),
        total, page: pagina, limit: tamano, totalPages: Math.ceil(total / tamano),
        movimientos: filas.slice((pagina - 1) * tamano, pagina * tamano)
    };
};

exports.movimientosChipSede = async (plantaKey, chipId, user) => {
    await validarAcceso(user, plantaKey);
    if (!/^[1-9][0-9]{0,15}$/.test(String(chipId))) throw errorInventarioChip('CHIP_NO_ENCONTRADO', 404);
    const { rows: [chip] } = await db.query('SELECT id, numero_chip, producto_inventariable_id FROM fg_chip WHERE id = $1 AND planta_actual_key = $2', [chipId, plantaKey]);
    if (!chip) throw errorInventarioChip('CHIP_NO_ENCONTRADO', 404);
    const { rows } = await db.query([
        'SELECT tipo_movimiento AS tipo, fecha::timestamptz, usuario FROM fg_chip_movimiento WHERE chip_id = $1',
        '  AND ($2 IN (planta_origen_key, planta_destino_key))',
        'UNION ALL SELECT tipo, fecha, usuario FROM fg_chip_inventario_pendiente',
        "  WHERE sede_origen = $2 AND producto_inventariable_id = $3 AND tipo = 'CONSOLIDACION' AND $4 = ANY(codigos)",
        'ORDER BY fecha DESC LIMIT 50'
    ].join(' '), [chip.id, plantaKey, chip.producto_inventariable_id, chip.numero_chip]);
    return rows;
};

exports.moverInventarioFisico = async (tipo, { plantaKey, destinoKey, cantidad, numeros, solicitud }, user) => {
    const destino = tipo === 'TRANSFERENCIA' ? validarSedeTransferenciaChips(destinoKey) : null;
    const origen = destino ? validarSedeTransferenciaChips(plantaKey) : validarSedeAlmacenChips(plantaKey);
    if (destino === origen) throw new Error('SEDES_IGUALES');
    await validarAcceso(user, origen);
    if (destino) await validarAcceso(user, destino);

    const clave = String(solicitud || '').toLowerCase();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(clave)) {
        throw errorInventarioChip('SOLICITUD_CHIP_INVALIDA', 400);
    }
    let codigos = [];
    let unidades = cantidad;
    if (tipo === 'CONSOLIDACION') {
        if (!Array.isArray(numeros) || numeros.length > 1000 ||
            numeros.some(n => typeof n !== 'string' || !/^[A-Z0-9._/-]{1,40}$/i.test(n.trim()))) {
            throw errorInventarioChip('LOTE_CONSOLIDACION_INVALIDO', 400);
        }
        codigos = [...new Set(numeros.map(n => n.trim().toUpperCase()))].sort();
        if (codigos.length !== numeros.length) throw errorInventarioChip('LOTE_CONSOLIDACION_INVALIDO', 400);
        unidades = codigos.length;
    }
    if (!Number.isSafeInteger(unidades) || unidades < 1 || unidades > 1000000) {
        throw errorInventarioChip('CANTIDAD_INVALIDA', 400);
    }

    const client = await db.connect();
    try {
        await client.query('BEGIN');
        await adquirirLockCodigosChips(client);
        const producto = await productoInventariable(client, null, true);
        if (producto.tipo !== 'CHIP_SERIALIZADO') throw errorInventarioChip('PRODUCTO_CHIP_NO_SERIALIZADO', 409);
        exigirStockPermitido(await productoInventariableEnSede(client, origen, producto.id, true));
        if (destino) exigirStockPermitido(await productoInventariableEnSede(client, destino, producto.id, true));

        const { rows: [previa] } = await client.query(
            'SELECT * FROM fg_chip_inventario_pendiente WHERE solicitud = $1', [clave]);
        if (previa) {
            if (previa.tipo !== tipo || String(previa.producto_inventariable_id) !== String(producto.id)
                || previa.sede_origen !== origen || previa.sede_destino !== destino || previa.cantidad !== unidades
                || previa.usuario !== user.username || JSON.stringify(previa.codigos) !== JSON.stringify(codigos)) {
                throw errorInventarioChip('SOLICITUD_CHIP_CONFLICTIVA', 409);
            }
            await client.query('COMMIT');
            return { cantidad: unidades };
        }
        if (tipo !== 'RECEPCION') {
            const { rows: [saldo] } = await client.query(saldoPendienteSql, [origen, producto.id]);
            if (Number(saldo.pendiente) < unidades) throw errorInventarioChip('CHIP_PENDIENTE_INSUFICIENTE', 409);
        }
        if (tipo === 'CONSOLIDACION') {
            const { rows: duplicados } = await client.query(
                'SELECT numero_chip FROM fg_chip WHERE upper(numero_chip) = ANY($1::text[])', [codigos]);
            if (duplicados.length) {
                throw Object.assign(errorInventarioChip('CHIP_DUPLICADO', 409), {
                    detalles: duplicados.map(r => r.numero_chip)
                });
            }
            if (await migracion006Disponible(client)) {
                const { rows: reservados } = await client.query(`SELECT numero_chip FROM fg_chip_codigo_reserva
                    WHERE numero_chip = ANY($1::varchar[]) AND vence_en > NOW()`, [codigos]);
                if (reservados.length) throw Object.assign(errorInventarioChip('CHIP_CODIGO_RESERVADO', 409), {
                    detalles: reservados.map(r => r.numero_chip)
                });
            }
            await client.query(`INSERT INTO fg_chip (producto_inventariable_id, numero_chip, planta_actual_key, creado_por)
                SELECT $1, codigo, $2, $3 FROM unnest($4::text[]) AS lote(codigo)`,
            [producto.id, origen, user.username, codigos]);
        }
        await client.query(`INSERT INTO fg_chip_inventario_pendiente
            (solicitud, producto_inventariable_id, sede_origen, sede_destino, tipo, cantidad, codigos, usuario)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [clave, producto.id, origen, destino, tipo, unidades, codigos, user.username]);
        await client.query('COMMIT');
        return { cantidad: unidades };
    } catch (error) {
        await client.query('ROLLBACK');
        if (error.code === '23505' && error.constraint === 'fg_chip_numero_chip_key') {
            throw errorInventarioChip('CHIP_DUPLICADO', 409);
        }
        throw error;
    } finally {
        client.release();
    }
};

exports.reservar = async ({ plantaKey, numeroChip, operacionId, certificadoId }, user) => {
    await validarAcceso(user, plantaKey);
    const numero = normalizarNumeroChip(numeroChip);
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const config = await productoChip(client, plantaKey, true);
        exigirStockPermitido(config);
        const chipRes = await client.query('SELECT * FROM fg_chip WHERE numero_chip=$1 FOR UPDATE', [numero]);
        if (!chipRes.rowCount) throw new Error('CHIP_NO_ENCONTRADO');
        const chip = chipRes.rows[0];
        if (chip.planta_actual_key !== plantaKey) throw new Error('CHIP_OTRA_SEDE');
        if (chip.estado !== 'DISPONIBLE') throw new Error('CHIP_NO_DISPONIBLE');
        const asociacion = await client.query('SELECT 1 FROM fg_certificado_chip WHERE chip_id = $1', [chip.id]);
        if (asociacion.rowCount) throw new Error('CHIP_ASIGNADO_CERTIFICADO');
        const op = await client.query('SELECT id,planta_key,estado FROM fg_operacion_comercial WHERE id=$1 FOR UPDATE', [operacionId]);
        if (!op.rowCount || op.rows[0].planta_key !== plantaKey || !['BORRADOR','PENDIENTE_PAGO'].includes(op.rows[0].estado)) throw new Error('OPERACION_NO_RESERVABLE');
        if (certificadoId) {
            const cert = await client.query('SELECT id,planta_key FROM fg_certificado WHERE id=$1', [certificadoId]);
            if (!cert.rowCount || cert.rows[0].planta_key !== plantaKey) throw new Error('CERTIFICADO_INVALIDO');
            await client.query('INSERT INTO fg_certificado_chip(certificado_id,chip_id) VALUES($1,$2)', [certificadoId,chip.id]);
        }
        await client.query(`UPDATE fg_chip SET estado='RESERVADO',operacion_reserva_id=$2,reservado_en=NOW(),actualizado_por=$3,actualizado_en=NOW() WHERE id=$1`, [chip.id,operacionId||null,user.username]);
        await client.query(`INSERT INTO fg_chip_movimiento(chip_id,tipo_movimiento,planta_origen_key,usuario,certificado_id,operacion_comercial_id)
            VALUES($1,'RESERVA',$2,$3,$4,$5)`, [chip.id,plantaKey,user.username,certificadoId||null,operacionId||null]);
        await client.query('COMMIT'); return { id: chip.id, numeroChip: chip.numero_chip, estado: 'RESERVADO' };
    } catch(e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
};

exports.liberar = async ({ plantaKey, numeroChip, operacionId, referencia }, user) => {
    await validarAcceso(user, plantaKey); const numero=normalizarNumeroChip(numeroChip);
    const client=await db.connect();
    try { await client.query('BEGIN');
        const r=await client.query('SELECT * FROM fg_chip WHERE numero_chip=$1 FOR UPDATE',[numero]);
        if(!r.rowCount) throw new Error('CHIP_NO_ENCONTRADO'); const chip=r.rows[0];
        if(chip.planta_actual_key!==plantaKey) throw new Error('CHIP_OTRA_SEDE');
        if(chip.estado!=='RESERVADO' || Number(chip.operacion_reserva_id)!==Number(operacionId)) throw new Error('RESERVA_NO_COINCIDE');
        await client.query('DELETE FROM fg_certificado_chip WHERE chip_id=$1',[chip.id]);
        await client.query(`UPDATE fg_chip SET estado='DISPONIBLE',operacion_reserva_id=NULL,reservado_en=NULL,actualizado_por=$2,actualizado_en=NOW() WHERE id=$1`,[chip.id,user.username]);
        await client.query(`INSERT INTO fg_chip_movimiento(chip_id,tipo_movimiento,planta_origen_key,usuario,operacion_comercial_id,referencia) VALUES($1,'LIBERACION',$2,$3,$4,$5)`,[chip.id,plantaKey,user.username,operacionId,referencia||null]);
        await client.query('COMMIT');
    } catch(e){await client.query('ROLLBACK');throw e;} finally{client.release();}
};

exports.iniciarVentaSoloChip = async ({ plantaKey, numeroChip, clienteId }, user) => {
    validarSedeOperativaChips(plantaKey);
    await validarAcceso(user, plantaKey);
    const numero = normalizarNumeroChip(numeroChip);
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const config = await productoChip(client, plantaKey, true);
        exigirStockPermitido(config);
        exigirVentaHabilitada(config);

        const chipRes = await client.query('SELECT * FROM fg_chip WHERE numero_chip=$1 FOR UPDATE', [numero]);
        if (!chipRes.rowCount) throw new Error('CHIP_NO_ENCONTRADO');
        const chip = chipRes.rows[0];
        if (chip.planta_actual_key !== plantaKey) throw new Error('CHIP_OTRA_SEDE');
        if (chip.estado !== 'DISPONIBLE') throw new Error('CHIP_NO_DISPONIBLE');
        const asociacion = await client.query('SELECT 1 FROM fg_certificado_chip WHERE chip_id = $1', [chip.id]);
        if (asociacion.rowCount) throw new Error('CHIP_ASIGNADO_CERTIFICADO');

        const pf = await client.query('SELECT * FROM fg_producto_facturacion WHERE id=$1', [config.producto_facturacion_id]);
        if (!pf.rowCount) throw new Error('PRODUCTO_FISCAL_CHIP_INVALIDO');
        const pfData = pf.rows[0];
        const precioVenta = obtenerPrecioVentaFiscal(pfData);

        const base = redondear(precioVenta / 1.18);
        const igv = redondear(precioVenta - base);

        const operacion = await client.query(`
            INSERT INTO fg_operacion_comercial (
                planta_key, cliente_id, moneda_key, base_imponible, igv,
                importe_total, estado, usuario_creacion
            ) VALUES ($1,$2,'sol',$3,$4,$5,'PENDIENTE_PAGO',$6) RETURNING id
        `, [plantaKey, clienteId || null, base, igv, precioVenta, user.username]);
        const operacionId = Number(operacion.rows[0].id);

        await client.query(`
            INSERT INTO fg_operacion_detalle (
                operacion_id, tipo_item, cantidad, codigo_sku_snapshot, descripcion_snapshot,
                unidad_snapshot, afectacion_igv_snapshot, codigo_sunat_snapshot,
                producto_facturacion_id, valor_unitario, precio_unitario, base_imponible, igv,
                importe_total, genera_certificado_snapshot, orden
            ) VALUES ($1,'PRODUCTO',1,$2,$3,$4,$5,$6,$7,$8,$9,$8,$10,$9,FALSE,1)
        `, [
            operacionId,
            pfData.codigo_sku,
            pfData.descripcion,
            pfData.unidad,
            pfData.tipo_afectacion_igv,
            pfData.codigo_clasificacion_sunat,
            pfData.id,
            base,
            precioVenta,
            igv
        ]);

        await client.query(`UPDATE fg_chip SET estado='RESERVADO',operacion_reserva_id=$2,reservado_en=NOW(),actualizado_por=$3,actualizado_en=NOW() WHERE id=$1`, [chip.id,operacionId,user.username]);
        await client.query(`INSERT INTO fg_chip_movimiento(chip_id,tipo_movimiento,planta_origen_key,usuario,operacion_comercial_id)
            VALUES($1,'RESERVA',$2,$3,$4)`, [chip.id,plantaKey,user.username,operacionId]);
        
        await client.query('COMMIT');
        return { operacionId, chipId: chip.id, numeroChip: chip.numero_chip, precio: precioVenta };
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};

exports.vender = async ({ plantaKey, numeroChip, operacionId, detalleId }, user) => {
    await validarAcceso(user, plantaKey); const numero=normalizarNumeroChip(numeroChip);
    const client=await db.connect();
    try { await client.query('BEGIN');
        const config=await productoChip(client,plantaKey,true);
        exigirStockPermitido(config);
        exigirVentaHabilitada(config);
        const r=await client.query('SELECT * FROM fg_chip WHERE numero_chip=$1 FOR UPDATE',[numero]);
        if(!r.rowCount) throw new Error('CHIP_NO_ENCONTRADO'); const chip=r.rows[0];
        if(chip.planta_actual_key!==plantaKey) throw new Error('CHIP_OTRA_SEDE');
        if(chip.estado!=='RESERVADO' || Number(chip.operacion_reserva_id)!==Number(operacionId)) throw new Error('RESERVA_NO_COINCIDE');
        const op=await client.query('SELECT estado FROM fg_operacion_comercial WHERE id=$1 FOR UPDATE',[operacionId]);
        if(!op.rowCount || !['PAGADO','FACTURADO'].includes(op.rows[0].estado)) throw new Error('OPERACION_NO_PAGADA');
        const detalle=await client.query('SELECT id,operacion_id,producto_facturacion_id FROM fg_operacion_detalle WHERE id=$1',[detalleId]);
        if(!detalle.rowCount || Number(detalle.rows[0].operacion_id)!==Number(operacionId) || Number(detalle.rows[0].producto_facturacion_id)!==Number(config.producto_facturacion_id)) throw new Error('DETALLE_CHIP_INVALIDO');
        await inventarioCantidadService.vincularChipVenta(client, { detalleId, chipId: chip.id });
        await client.query(`UPDATE fg_chip SET estado='VENDIDO',operacion_reserva_id=NULL,reservado_en=NULL,actualizado_por=$2,actualizado_en=NOW() WHERE id=$1`,[chip.id,user.username]);
        await client.query(`INSERT INTO fg_chip_movimiento(chip_id,tipo_movimiento,planta_origen_key,usuario,operacion_comercial_id) VALUES($1,'VENTA',$2,$3,$4)`,[chip.id,plantaKey,user.username,operacionId]);
        await client.query('COMMIT');
    } catch(e){await client.query('ROLLBACK');throw e;} finally{client.release();}
};

exports.baja = async ({ plantaKey, numeroChip, referencia }, user) => {
    await validarAcceso(user,plantaKey); const numero=normalizarNumeroChip(numeroChip); const client=await db.connect();
    try{await client.query('BEGIN'); const r=await client.query('SELECT * FROM fg_chip WHERE numero_chip=$1 FOR UPDATE',[numero]);
        if(!r.rowCount) throw new Error('CHIP_NO_ENCONTRADO'); const chip=r.rows[0];
        if(chip.planta_actual_key!==plantaKey) throw new Error('CHIP_OTRA_SEDE'); if(chip.estado!=='DISPONIBLE') throw new Error('CHIP_NO_DISPONIBLE');
        await client.query(`UPDATE fg_chip SET estado='BAJA',actualizado_por=$2,actualizado_en=NOW() WHERE id=$1`,[chip.id,user.username]);
        await client.query(`INSERT INTO fg_chip_movimiento(chip_id,tipo_movimiento,planta_origen_key,usuario,referencia) VALUES($1,'BAJA',$2,$3,$4)`,[chip.id,plantaKey,user.username,referencia||null]); await client.query('COMMIT');
    }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
};

exports.historial = async (id, user) => {
    const chip=await db.query('SELECT planta_actual_key FROM fg_chip WHERE id=$1',[id]);
    if(!chip.rowCount) throw new Error('CHIP_NO_ENCONTRADO'); await validarAcceso(user,chip.rows[0].planta_actual_key);
    const r=await db.query(`SELECT m.*,po.nombre planta_origen,pd.nombre planta_destino FROM fg_chip_movimiento m
        LEFT JOIN fg_planta po ON po.key=m.planta_origen_key LEFT JOIN fg_planta pd ON pd.key=m.planta_destino_key
        WHERE m.chip_id=$1 ORDER BY m.fecha DESC,m.id DESC`,[id]); return r.rows;
};

exports.listarCatalogoChipsFiscales = async () => {
    const result = await db.query(`
        SELECT id, codigo, nombre
        FROM fg_producto_inventariable
        WHERE activo = TRUE AND control_stock = TRUE AND tipo = 'CHIP_SERIALIZADO'
        ORDER BY nombre ASC
    `);
    return result.rows;
};

exports._private = Object.freeze({
    SEDES_TRANSFERENCIA_CHIPS,
    validarSedeAlmacenChips,
    validarSedeTransferenciaChips
});

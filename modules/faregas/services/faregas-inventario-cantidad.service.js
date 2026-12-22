const db = require('../../../config/database');
const authService = require('./faregas-auth.service');
const { esHojaInventarioRetirada } = require('./faregas-chips.rules');
const { redondear } = require('./faregas-pagos.rules');
const { validarProductoFiscalChip } = require('./faregas-chips-fiscal.rules');

const TIPO_CONTROL_CANTIDAD = 'CANTIDAD';

const normalizarCantidad = (value) => {
    const cantidad = Number(value);
    if (!Number.isInteger(cantidad) || cantidad <= 0) throw new Error('CANTIDAD_INVALIDA');
    return cantidad;
};

const validarSedeProductoCantidad = (plantaKey) => {
    const key = String(plantaKey || '').trim();
    if (!key) throw new Error('PLANTA_REQUERIDA');
    // La habilitación se resuelve con la asociación producto/sede vigente,
    // las banderas de stock/venta y la autorización de la sesión. No se fija
    // la venta de hojas a una sede codificada en el backend.
    return key;
};

const calcularStock = (rows) => rows.reduce((total, row) => {
    const cantidad = Number(row.cantidad || 0);
    return total + (row.sentido === 'ENTRADA' ? cantidad : -cantidad);
}, 0);

const validarStockDisponible = (disponibleValue, solicitadoValue) => {
    const disponible = Number(disponibleValue);
    const solicitado = normalizarCantidad(solicitadoValue);
    if (!Number.isFinite(disponible) || disponible < solicitado) {
        const error = new Error('STOCK_INSUFICIENTE');
        error.detalles = { disponible: Number.isFinite(disponible) ? disponible : 0, solicitado };
        throw error;
    }
    return true;
};

const consultarStock = async (queryable, productoInventariableId, plantaKey) => {
    const result = await queryable.query(`
        SELECT COALESCE(SUM(CASE WHEN sentido = 'ENTRADA' THEN cantidad ELSE -cantidad END), 0) AS stock,
               COALESCE(SUM(CASE WHEN tipo_movimiento = 'INGRESO' THEN cantidad ELSE 0 END), 0) AS ingresos,
               COALESCE(SUM(CASE WHEN tipo_movimiento = 'VENTA' THEN cantidad ELSE 0 END), 0) AS vendidos
          FROM fg_inventario_cantidad_movimiento
         WHERE producto_inventariable_id = $1
           AND planta_key = $2
    `, [productoInventariableId, plantaKey]);
    return {
        stock: Number(result.rows[0]?.stock || 0),
        ingresos: Number(result.rows[0]?.ingresos || 0),
        vendidos: Number(result.rows[0]?.vendidos || 0)
    };
};

const obtenerConfiguracion = async (queryable, productoInventariableId, plantaKey, { bloquear = false, historico = false } = {}) => {
    validarSedeProductoCantidad(plantaKey);
    const result = await queryable.query(`
        SELECT pi.id, pi.codigo, pi.nombre, pi.tipo, pi.control_stock, pi.activo,
               pis.activo AS sede_activa, pis.stock_permitido, pis.venta_habilitada,
               pis.producto_facturacion_id,
               pf.codigo_sku, pf.descripcion, pf.unidad,
               pf.tipo_afectacion_igv, pf.codigo_clasificacion_sunat,
               pf.sujeto_detraccion, pf.detraccion_codigo, pf.detraccion_porcentaje,
               pf.activo AS fiscal_activo, pf.es_para_venta,
               pf.precio_unitario AS valor_unitario_fiscal,
               pf.precio_referencia
          FROM fg_producto_inventariable pi
          JOIN fg_producto_inventariable_sede pis
            ON pis.producto_inventariable_id = pi.id
           AND pis.planta_key = $2
          JOIN fg_planta p ON p.key = pis.planta_key AND p.activo = TRUE AND p.empresa_key = 'FAREGAS'
          LEFT JOIN fg_producto_facturacion pf ON pf.id = pis.producto_facturacion_id
         WHERE pi.id = $1
           AND pi.activo = TRUE
           AND pi.tipo = 'CANTIDAD'
           AND pis.activo = TRUE
        ${bloquear ? 'FOR UPDATE OF pis' : ''}
    `, [productoInventariableId, plantaKey]);
    if (!result.rowCount) throw new Error('PRODUCTO_CANTIDAD_NO_CONFIGURADO_SEDE');

    const config = result.rows[0];
    if (!historico && esHojaInventarioRetirada(config)) throw new Error('PRODUCTO_INVENTARIO_RETIRADO');
    if (config.control_stock !== true || config.stock_permitido !== true) {
        throw new Error('STOCK_PRODUCTO_NO_PERMITIDO');
    }
    if (config.venta_habilitada !== true) throw new Error('VENTA_PRODUCTO_NO_HABILITADA');
    config.precio = validarProductoFiscalChip(config);
    return config;
};

const construirDetalleCantidad = (config, cantidadValue) => {
    const cantidad = normalizarCantidad(cantidadValue);
    const precioUnitario = redondear(Number(config.precio));
    const importeTotal = redondear(precioUnitario * cantidad);
    const baseImponible = redondear(importeTotal / 1.18);
    const igv = redondear(importeTotal - baseImponible);
    return {
        productoInventariableId: Number(config.id),
        productoFacturacionId: Number(config.producto_facturacion_id),
        codigoSku: config.codigo_sku,
        descripcion: config.descripcion,
        unidad: config.unidad,
        afectacionIgv: config.tipo_afectacion_igv,
        codigoSunat: config.codigo_clasificacion_sunat,
        cantidad,
        precioUnitario,
        valorUnitario: redondear(precioUnitario / 1.18),
        baseImponible,
        igv,
        importeTotal,
        productoSpot: {
            sujeto_detraccion: config.sujeto_detraccion ?? null,
            detraccion_codigo: config.detraccion_codigo || null,
            detraccion_porcentaje: config.detraccion_porcentaje == null ? null : Number(config.detraccion_porcentaje)
        }
    };
};

const prepararVentaEnTransaccion = async (client, { productoInventariableId, cantidad, plantaKey }) => {
    const config = await obtenerConfiguracion(client, productoInventariableId, plantaKey, { bloquear: true });
    const detalle = construirDetalleCantidad(config, cantidad);
    const stock = await consultarStock(client, productoInventariableId, plantaKey);
    validarStockDisponible(stock.stock, detalle.cantidad);
    return { config, detalle, stockAntes: stock.stock };
};

const registrarSalidaVenta = async (client, { detalle, detalleId, plantaKey, operacionId, username }) => {
    await client.query(`
        INSERT INTO fg_inventario_cantidad_movimiento (
            producto_inventariable_id, planta_key, tipo_movimiento, sentido,
            cantidad, operacion_detalle_id, usuario, referencia, detalles
        ) VALUES ($1, $2, 'VENTA', 'SALIDA', $3, $4, $5, $6, $7)
    `, [
        detalle.productoInventariableId,
        plantaKey,
        detalle.cantidad,
        detalleId,
        username,
        `Operación comercial #${operacionId}`,
        JSON.stringify({
            operacion_comercial_id: operacionId,
            precio_unitario_snapshot: detalle.precioUnitario,
            importe_total_snapshot: detalle.importeTotal
        })
    ]);
};

// Un chip pertenece a una sola venta vigente. Sólo se traslada el vínculo si la
// venta anterior fue anulada y el chip ya regresó al stock por esa anulación.
const vincularChipVenta = async (client, { detalleId, chipId }) => {
    const result = await client.query(`
        INSERT INTO fg_operacion_detalle_chip AS v (operacion_detalle_id, chip_id) VALUES ($1, $2)
        ON CONFLICT (chip_id) DO UPDATE SET operacion_detalle_id = EXCLUDED.operacion_detalle_id
        WHERE EXISTS (
            SELECT 1 FROM fg_chip_movimiento m
            WHERE m.chip_id = v.chip_id AND m.tipo_movimiento = 'AJUSTE'
              AND m.detalles->>'origen' = 'ANULACION_VENTA'
              AND m.detalles->>'operacion_detalle_id' = v.operacion_detalle_id::text
        )
    `, [detalleId, chipId]);
    if (result.rowCount !== 1) throw new Error('CHIP_NO_DISPONIBLE');
};

// Devuelve al stock lo vendido en una operación cuya baja fiscal fue aceptada.
// Corre dentro de la transacción que registra la aceptación; repetirla no duplica.
const regularizarVentaAnulada = async (client, { operacionId, anulacionId, username }) => {
    const referencia = `Anulación de la operación comercial #${operacionId}`;
    await client.query(`
        WITH devueltos AS (
            UPDATE fg_chip c
            SET estado = 'DISPONIBLE', actualizado_por = $2::varchar, actualizado_en = CURRENT_TIMESTAMP
            FROM fg_operacion_detalle_chip dc
            JOIN fg_operacion_detalle d ON d.id = dc.operacion_detalle_id
            JOIN fg_operacion_comercial o ON o.id = d.operacion_id
            WHERE o.id = $1 AND d.certificado_id IS NULL AND dc.chip_id = c.id
              AND c.estado = 'VENDIDO' AND c.planta_actual_key = o.planta_key
              AND NOT EXISTS (SELECT 1 FROM fg_certificado_chip cc WHERE cc.chip_id = c.id)
              AND NOT EXISTS (
                SELECT 1 FROM fg_chip_movimiento m
                WHERE m.chip_id = c.id AND m.tipo_movimiento = 'AJUSTE'
                  AND m.detalles->>'origen' = 'ANULACION_VENTA'
                  AND m.detalles->>'operacion_detalle_id' = d.id::text
              )
            RETURNING c.id, c.planta_actual_key, d.id AS detalle_id
        )
        INSERT INTO fg_chip_movimiento
            (chip_id, tipo_movimiento, planta_destino_key, usuario, operacion_comercial_id, referencia, detalles)
        SELECT id, 'AJUSTE', planta_actual_key, $2::varchar, $1, $3::varchar,
               jsonb_build_object('origen', 'ANULACION_VENTA', 'operacion_detalle_id', detalle_id, 'anulacion_id', $4::bigint)
        FROM devueltos
    `, [operacionId, username, referencia, anulacionId]);
    await client.query(`
        INSERT INTO fg_inventario_cantidad_movimiento
            (producto_inventariable_id, planta_key, tipo_movimiento, sentido, cantidad, usuario, referencia, detalles)
        SELECT v.producto_inventariable_id, v.planta_key, 'DEVOLUCION', 'ENTRADA', v.cantidad, $2::varchar, $3::varchar,
               jsonb_build_object('origen', 'ANULACION_VENTA', 'operacion_detalle_id', d.id,
                                  'operacion_comercial_id', $1::bigint, 'anulacion_id', $4::bigint)
        FROM fg_operacion_detalle d
        JOIN fg_inventario_cantidad_movimiento v ON v.operacion_detalle_id = d.id AND v.tipo_movimiento = 'VENTA'
        WHERE d.operacion_id = $1 AND d.certificado_id IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM fg_inventario_cantidad_movimiento x
            WHERE x.tipo_movimiento = 'DEVOLUCION' AND x.producto_inventariable_id = v.producto_inventariable_id
              AND x.detalles->>'operacion_detalle_id' = d.id::text
          )
    `, [operacionId, username, referencia, anulacionId]);
};

const validarAcceso = async (user, plantaKey) => {
    validarSedeProductoCantidad(plantaKey);
    const planta = await authService.validarAccesoPlanta(user.username, user.perfil_id, plantaKey);
    if (!planta) throw new Error('PLANTA_NO_AUTORIZADA');
    return planta;
};

const registrarIngreso = async ({ productoInventariableId, cantidad, referencia, plantaKey }, user) => {
    await validarAcceso(user, plantaKey);
    const cantidadNormalizada = normalizarCantidad(cantidad);
    const referenciaNormalizada = String(referencia || '').trim() || null;
    if (referenciaNormalizada && referenciaNormalizada.length > 250) throw new Error('REFERENCIA_INVALIDA');

    const client = await db.connect();
    try {
        await client.query('BEGIN');
        await obtenerConfiguracion(client, productoInventariableId, plantaKey, { bloquear: true });
        const movimiento = await client.query(`
            INSERT INTO fg_inventario_cantidad_movimiento (
                producto_inventariable_id, planta_key, tipo_movimiento, sentido,
                cantidad, usuario, referencia, detalles
            ) VALUES ($1, $2, 'INGRESO', 'ENTRADA', $3, $4, $5, '{}'::jsonb)
            RETURNING id, producto_inventariable_id, planta_key, tipo_movimiento,
                      sentido, cantidad, usuario, referencia, fecha_creacion
        `, [productoInventariableId, plantaKey, cantidadNormalizada, user.username, referenciaNormalizada]);
        const stock = await consultarStock(client, productoInventariableId, plantaKey);
        await client.query('COMMIT');
        return { ...movimiento.rows[0], id: Number(movimiento.rows[0].id), cantidad: cantidadNormalizada, stock: stock.stock };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
};

const listarMovimientos = async ({ productoInventariableId, plantaKey, limite = 100 }, user) => {
    await validarAcceso(user, plantaKey);
    await obtenerConfiguracion(db, productoInventariableId, plantaKey, { historico: true });
    const limit = Math.min(Math.max(Number(limite) || 100, 1), 500);
    const result = await db.query(`
        SELECT id, tipo_movimiento, sentido, cantidad, usuario, referencia,
               operacion_detalle_id, fecha_creacion
          FROM fg_inventario_cantidad_movimiento
         WHERE producto_inventariable_id = $1
           AND planta_key = $2
         ORDER BY fecha_creacion DESC, id DESC
         LIMIT $3
    `, [productoInventariableId, plantaKey, limit]);
    return result.rows.map((row) => ({
        id: Number(row.id),
        tipoMovimiento: row.tipo_movimiento,
        sentido: row.sentido,
        cantidad: Number(row.cantidad),
        usuario: row.usuario,
        referencia: row.referencia,
        operacionDetalleId: row.operacion_detalle_id == null ? null : Number(row.operacion_detalle_id),
        fechaCreacion: row.fecha_creacion
    }));
};

module.exports = {
    TIPO_CONTROL_CANTIDAD,
    registrarIngreso,
    listarMovimientos,
    consultarStock,
    obtenerConfiguracion,
    construirDetalleCantidad,
    prepararVentaEnTransaccion,
    registrarSalidaVenta,
    vincularChipVenta,
    regularizarVentaAnulada,
    validarSedeProductoCantidad,
    normalizarCantidad,
    validarStockDisponible,
    _private: Object.freeze({ calcularStock })
};

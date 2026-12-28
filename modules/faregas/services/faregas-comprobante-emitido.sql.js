/**
 * Regla única de los reportes: el dinero, las ventas y los descuentos sólo cuentan cuando su comprobante ya se emitió.
 * Un borrador, aunque tenga un cobro confirmado, no suma en ningún reporte; al emitirse aparece con la fecha de su cobro.
 * Un comprobante anulado después de emitirse sigue contando aquí: su devolución se registra y se resta por separado.
 */
const comprobanteEmitidoSql = (f) => `(${f}.estado IN ('ACEPTADO', 'PENDIENTE_SUNAT', 'ANULADO')
    AND (NULLIF(BTRIM(${f}.nro_comprobante), '') IS NOT NULL
        OR (NULLIF(BTRIM(${f}.serie), '') IS NOT NULL AND ${f}.numero IS NOT NULL)))`;

const existeEmitidoSql = (condicion) => `EXISTS (
    SELECT 1 FROM fg_facturacion fe WHERE ${condicion} AND ${comprobanteEmitidoSql('fe')})`;

/**
 * Orden de pago cuyo comprobante ya se emitió. Un comprobante se vincula por su operación; sólo si no la tiene, por su
 * venta directa o su certificado. Así el duplicado en borrador no hereda el comprobante del certificado original.
 */
const ordenConComprobanteEmitidoSql = (op) => `(
    ${existeEmitidoSql(`fe.operacion_id = ${op}.operacion_id`)}
    OR ${existeEmitidoSql(`fe.operacion_id IS NULL AND fe.venta_id = ${op}.venta_id`)}
    OR ${existeEmitidoSql(`fe.operacion_id IS NULL AND fe.venta_id IS NULL AND fe.certificado_id = ${op}.certificado_id`)}
)`;

/** Igual que la anterior, para tablas que sólo guardan el identificador de la orden. */
const ordenIdConComprobanteEmitidoSql = (ordenPagoId) => `EXISTS (
    SELECT 1 FROM fg_orden_pago oe WHERE oe.id = ${ordenPagoId} AND ${ordenConComprobanteEmitidoSql('oe')})`;

const operacionConComprobanteEmitidoSql = (operacionId) => existeEmitidoSql(`fe.operacion_id = ${operacionId}`);

const ventaConComprobanteEmitidoSql = (ventaId) => existeEmitidoSql(`fe.venta_id = ${ventaId}`);

/** Uso de descuento cuyo comprobante ya se emitió, por su comprobante, su orden de pago o su certificado. */
const descuentoConComprobanteEmitidoSql = (dc) => `(
    ${existeEmitidoSql(`fe.id = ${dc}.facturacion_id`)}
    OR ${ordenIdConComprobanteEmitidoSql(`${dc}.orden_pago_id`)}
    OR (${dc}.facturacion_id IS NULL AND ${dc}.orden_pago_id IS NULL
        AND ${existeEmitidoSql(`fe.certificado_id = ${dc}.certificado_id`)})
)`;

module.exports = {
    ordenConComprobanteEmitidoSql,
    ordenIdConComprobanteEmitidoSql,
    operacionConComprobanteEmitidoSql,
    ventaConComprobanteEmitidoSql,
    descuentoConComprobanteEmitidoSql
};

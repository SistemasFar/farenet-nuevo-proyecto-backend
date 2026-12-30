/**
 * Datos de la venta de hojas para los reportes. Una línea de la operación pertenece como máximo a un tramo de hojas, así que
 * este cruce nunca multiplica filas ni importes.
 */
const joinHojaSql = (detalleId) => `LEFT JOIN LATERAL (
    SELECT hv.tipo, ht.nombre, LPAD(hl.numero_desde::text, hv.ancho, '0') AS desde, LPAD(hl.numero_hasta::text, hv.ancho, '0') AS hasta,
           hv.taller_nombre AS taller, hv.taller_ruc, hv.punto_venta_nombre AS punto_venta, hv.estado
    FROM fg_hoja_venta_linea hl JOIN fg_hoja_venta hv ON hv.id = hl.venta_id JOIN fg_hoja_tipo ht ON ht.clave = hv.tipo
    WHERE hl.operacion_detalle_id = ${detalleId}
) hoja ON TRUE`;

const COLUMNAS_HOJA_SQL = `hoja.tipo AS hoja_tipo, hoja.nombre AS hoja_nombre, hoja.desde AS hoja_desde, hoja.hasta AS hoja_hasta,
    hoja.taller AS hoja_taller, hoja.taller_ruc AS hoja_taller_ruc, hoja.punto_venta AS hoja_punto_venta, hoja.estado AS hoja_estado`;

/** El comprobante de hojas imprime su punto de venta; los reportes agrupan siempre por la sede. */
const sedeReporteSql = (f, planta) => `COALESCE(
    CASE WHEN EXISTS (SELECT 1 FROM fg_hoja_venta hvs WHERE hvs.operacion_id = ${f}.operacion_id) THEN ${planta}.nombre END,
    ${f}.sede_nombre_snapshot, ${planta}.nombre)`;

module.exports = { joinHojaSql, COLUMNAS_HOJA_SQL, sedeReporteSql };

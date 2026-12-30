const db = require('../../../config/database');
const { instanteSql, diaLimaSql, fechaTextoSql } = require('./faregas-fecha-lima.sql');
const { numeroOriginalSql, numeroDuplicadoSql, numeroVigenteSql } = require('./faregas-certificado-numero.sql');
const { joinHojaSql, COLUMNAS_HOJA_SQL } = require('./faregas-hojas-reporte.sql');
const { calcularVentasEmitidas } = require('./faregas-ventas-emitidas.service');
const { calcularIntervaloFechas } = require('./faregas-dashboard.service');
const {
    ordenConComprobanteEmitidoSql, operacionConComprobanteEmitidoSql, ventaConComprobanteEmitidoSql, descuentoConComprobanteEmitidoSql
} = require('./faregas-comprobante-emitido.sql');

/**
 * Nombre del ejecutivo comercial vinculado al usuario que atendió la venta, o NULL si ese usuario no está registrado como
 * ejecutivo. Nunca se usa a quien cobró: el usuario de la operación comercial de un certificado es el del pago.
 */
const ejecutivoSql = (usuario) => `(SELECT NULLIF(BTRIM(ejv.nombre), '') FROM fg_ejecutivo ejv WHERE ejv.username = ${usuario} ORDER BY ejv.id LIMIT 1)`;

const sqlPlantas = (expression) => `${expression} = ANY($1::varchar[])`;

async function obtenerReporteFinanciero({ plantasAutorizadas, plantasFiltro, desde, hasta, username, emisorUsuario, soloVentas = false }) {
    const plantas = (plantasFiltro?.length ? plantasFiltro : plantasAutorizadas)
        .filter((planta) => plantasAutorizadas.includes(planta));
    const { inicioActual, finActual, desde: fechaDesde, hasta: fechaHasta } = calcularIntervaloFechas(desde, hasta);

    const { tieneColumna } = require('./faregas-columna-compat.service');
    const soportaFechaHora = await tieneColumna('fg_certificado', 'fecha_hora_emision');
    const columnaHoraCert = soportaFechaHora ? 'cert.fecha_hora_emision' : 'NULL::timestamptz';
    const soportaFechaHoraComp = await tieneColumna('fg_facturacion', 'fecha_hora_emision');
    const columnaHoraCompFact = soportaFechaHoraComp ? 'f.fecha_hora_emision' : 'NULL::timestamptz';
    const filtroFechaComp = soportaFechaHoraComp
        ? "COALESCE(f.fecha_documento, (f.fecha_hora_emision AT TIME ZONE 'America/Lima')::date, " + diaLimaSql('f.fecha_creacion') + ')'
        : `COALESCE(f.fecha_documento, ${diaLimaSql('f.fecha_creacion')})`;

    const filtroEmision = "f.fecha_documento BETWEEN $4::date AND $5::date AND f.estado <> 'BORRADOR'";
    const params = [plantas, inicioActual, finActual, fechaDesde, fechaHasta];
    const cajaService = soloVentas ? null : require('./faregas-caja-resumen.service');
    const detalle = (sql, valores) => soloVentas ? { rows: [] } : db.query(sql, valores);

    const [operaciones, lineas, directas, comprobantes, ordenes, pagos, descuentos, ajustes, emisor, caja, devoluciones, historicosPendientes, certificadosEmitidos] = await Promise.all([
        db.query(`SELECT oc.id, oc.planta_key, pl.nombre AS planta_nombre, ${instanteSql('oc.fecha_creacion')} AS fecha_creacion, oc.estado, oc.placa,
                         oc.base_imponible, oc.igv, oc.importe_total, oc.nombre_cliente_snapshot,
                         oc.tipo_documento_cliente_snapshot, oc.documento_cliente_snapshot, oc.usuario_creacion,
                         EXISTS (SELECT 1 FROM fg_facturacion f
                                 WHERE f.operacion_id = oc.id AND (
                                   (f.estado = 'ACEPTADO' AND f.aceptada_sunat IS TRUE)
                                   OR (UPPER(COALESCE(f.entorno_facturador, '')) = 'DEMO'
                                       AND UPPER(COALESCE(f.proveedor, '')) = 'NUBEFACT'
                                       AND f.estado = 'PENDIENTE_SUNAT'
                                       AND NULLIF(BTRIM(f.nro_comprobante), '') IS NOT NULL
                                       AND NULLIF(BTRIM(f.serie), '') IS NOT NULL AND f.numero IS NOT NULL
                                       AND (NULLIF(BTRIM(f.enlace_pdf), '') IS NOT NULL OR NULLIF(BTRIM(f.enlace_xml), '') IS NOT NULL))
                                 )) AS comprobante_operable
                  FROM fg_operacion_comercial oc LEFT JOIN fg_planta pl ON pl.key = oc.planta_key
                  WHERE ${sqlPlantas('oc.planta_key')} AND ((oc.fecha_creacion >= $2::timestamptz AND oc.fecha_creacion < $3::timestamptz)
                  OR EXISTS (SELECT 1 FROM fg_facturacion f WHERE f.operacion_id = oc.id AND ${filtroEmision}))
                  AND ${operacionConComprobanteEmitidoSql('oc.id')}
                  ORDER BY oc.id`, params),
        db.query(`SELECT od.id, od.operacion_id, od.tipo_item, od.servicio_id, od.certificado_id,
                         od.producto_facturacion_id, od.cantidad, od.codigo_sku_snapshot, od.descripcion_snapshot,
                         od.unidad_snapshot, od.valor_unitario, od.precio_unitario, od.base_imponible, od.igv,
                         od.importe_total, COALESCE(cs.nombre, cp.nombre) AS categoria,
                         COALESCE(pf.codigo_sku, od.codigo_sku_snapshot) AS codigo_producto,
                         COALESCE(pf.descripcion, s.nombre, od.descripcion_snapshot) AS producto,
                          numeros.numero_certificado,
                          -- Vigente hoy, sólo si el número del comprobante ya fue reemplazado.
                          ${numeroVigenteSql('numeros.numero_certificado', 'COALESCE(cert.id, dup.certificado_original_id)')} AS numero_certificado_vigente,
                          COALESCE(veh.placa, dup.placa) AS vehiculo_placa, veh.marca AS vehiculo_marca, veh.modelo AS vehiculo_modelo,
                          veh.numero_motor AS vehiculo_motor, veh.categoria AS vehiculo_tipo,
                          ${ejecutivoSql(`CASE WHEN cert.id IS NOT NULL THEN cert.usuario_creacion WHEN dup.id IS NOT NULL THEN dup.solicitado_por
                              WHEN NOT EXISTS (SELECT 1 FROM fg_operacion_detalle odc WHERE odc.operacion_id = od.operacion_id AND odc.certificado_id IS NOT NULL)
                              THEN oc.usuario_creacion END`)} AS ejecutivo_atencion,
                          COALESCE(cert.estado, dup.estado) AS certificado_estado,
                          COALESCE(cert.tipo_certificado_clave, dup.tipo_certificado_clave) AS tipo_certificado_clave,
                          cert.usuario_creacion AS usuario_creacion_certificado,
                          -- fg_certificado.fecha_emision es DATE (sin hora): exponer sin convertir a Date.
                          ${fechaTextoSql('cert.fecha_emision')} AS fecha_emision_certificado,
                          cert.fecha_emision::text AS fecha_emision_certificado_texto,
                          ${columnaHoraCert} AS hora_emision_certificado,
                          ${columnaHoraCert} AS fecha_hora_emision,
                         dup.id AS duplicado_id, dup.tipo_nombre_snapshot AS duplicado_tipo_nombre,
                         dup.precio AS duplicado_precio,
                         chips.numero_chip, ${COLUMNAS_HOJA_SQL}
                  FROM fg_operacion_detalle od JOIN fg_operacion_comercial oc ON oc.id = od.operacion_id
                  LEFT JOIN fg_servicio s ON s.id = od.servicio_id
                  LEFT JOIN fg_categoria_servicio cs ON cs.id = s.categoria_id
                  LEFT JOIN fg_producto_facturacion pf ON pf.id = od.producto_facturacion_id
                  LEFT JOIN fg_categoria_servicio cp ON cp.id = pf.categoria_id
                  LEFT JOIN fg_certificado cert ON cert.id = od.certificado_id
                  LEFT JOIN fg_certificado_duplicado dup ON dup.operacion_id = od.operacion_id
                  CROSS JOIN LATERAL (SELECT COALESCE(${numeroOriginalSql('cert')}, ${numeroDuplicadoSql('dup')}) AS numero_certificado) numeros
                  LEFT JOIN fg_certificado_vehiculo veh ON veh.certificado_id = COALESCE(cert.id, dup.certificado_original_id)
                  LEFT JOIN LATERAL (
                      SELECT STRING_AGG(DISTINCT relacionados.numero_chip, ', ' ORDER BY relacionados.numero_chip) AS numero_chip
                      FROM (
                          SELECT ch.numero_chip
                          FROM fg_certificado_chip cc
                          JOIN fg_chip ch ON ch.id = cc.chip_id
                          WHERE cc.certificado_id = od.certificado_id
                          UNION ALL
                          SELECT ch.numero_chip
                          FROM fg_operacion_detalle_chip odc
                          JOIN fg_chip ch ON ch.id = odc.chip_id
                          WHERE odc.operacion_detalle_id = od.id
                      ) relacionados
                  ) chips ON TRUE
                  ${joinHojaSql('od.id')}
                  WHERE ${sqlPlantas('oc.planta_key')} AND ((oc.fecha_creacion >= $2::timestamptz AND oc.fecha_creacion < $3::timestamptz)
                  OR EXISTS (SELECT 1 FROM fg_facturacion f WHERE f.operacion_id = oc.id AND ${filtroEmision}))
                  AND ${operacionConComprobanteEmitidoSql('oc.id')}
                  ORDER BY od.operacion_id, od.orden, od.id`, params),
        db.query(`SELECT v.id, v.planta_key, pl.nombre AS planta_nombre, ${instanteSql('v.creado_en')} AS fecha_creacion, v.estado,
                         v.base_imponible, v.igv, v.importe_total, v.cliente_nombre, v.cliente_tipo_documento,
                         v.cliente_nro_documento, v.creado_por AS usuario_creacion, ${ejecutivoSql('v.creado_por')} AS ejecutivo_atencion, vd.id AS detalle_id,
                         vd.precio_unitario, vd.cantidad, vd.total AS importe_detalle, pi.codigo AS codigo_producto,
                         pi.nombre AS producto, COALESCE(cat.nombre, pi.tipo) AS categoria, pi.tipo AS tipo_producto_inventario,
                         chip.numero_chip
                  FROM fg_venta v LEFT JOIN fg_planta pl ON pl.key = v.planta_key
                  LEFT JOIN fg_venta_detalle vd ON vd.venta_id = v.id
                  LEFT JOIN fg_producto_inventariable pi ON pi.id = vd.producto_inventariable_id
                  LEFT JOIN fg_producto_inventariable_sede pis ON pis.producto_inventariable_id = pi.id AND pis.planta_key = v.planta_key
                  LEFT JOIN fg_producto_facturacion pf ON pf.id = pis.producto_facturacion_id
                  LEFT JOIN fg_categoria_servicio cat ON cat.id = pf.categoria_id
                  LEFT JOIN fg_chip chip ON chip.id = vd.chip_id
                  WHERE ${sqlPlantas('v.planta_key')} AND ((v.creado_en >= $2::timestamptz AND v.creado_en < $3::timestamptz)
                  OR EXISTS (SELECT 1 FROM fg_facturacion f WHERE f.venta_id = v.id AND ${filtroEmision}))
                  AND ${ventaConComprobanteEmitidoSql('v.id')}
                  ORDER BY v.id, vd.id`, params),
        db.query(`SELECT f.id, f.operacion_id, f.venta_id, f.tipo_comprobante, f.serie, f.numero, f.nro_comprobante,
                         ${fechaTextoSql('f.fecha_documento')} AS fecha_documento, f.fecha_documento::text AS fecha_fiscal, ${instanteSql('f.fecha_creacion')} AS fecha_creacion,
                         (f.fecha_documento IS NOT NULL
                          AND f.fecha_documento >= $4::date
                          AND f.fecha_documento <= $5::date) AS en_periodo_emision,
                         f.nombre_razon_social, f.tipo_documento_cliente,
                         f.nro_documento, f.telefono, f.estado, f.aceptada_sunat, f.entorno_facturador, f.proveedor,
                         f.enlace_pdf, f.enlace_xml, f.codigo_hash, f.base_imponible, f.igv, f.importe_total, f.ruc_emisor,
                         f.razon_social_emisor, f.medio_pago, f.condicion_pago, f.codigo_descuento_snapshot,
                         cuotas.cuotas_count, cuotas.max_cuota,
                         f.usuario_creacion AS usuario_emisor_creacion,
                         f.usuario_modificacion AS usuario_modificacion_comprobante,
                          f.certificado_id, cert.estado AS certificado_estado,
                          ${numeroOriginalSql('cert')} AS numero_certificado,
                          ${fechaTextoSql('cert.fecha_emision')} AS fecha_emision_certificado,
                          ${columnaHoraCert} AS fecha_hora_emision,
                          ${columnaHoraCert} AS hora_emision_certificado,
                          ${columnaHoraCompFact} AS fecha_hora_emision_comprobante,
                          ${columnaHoraCompFact} AS hora_emision_comprobante,
                          gnv.numero_chip AS numero_chip,
                          veh.placa AS vehiculo_placa, veh.marca AS vehiculo_marca, veh.modelo AS vehiculo_modelo,
                          veh.numero_motor AS vehiculo_motor, veh.categoria AS vehiculo_tipo,
                          ${ejecutivoSql('COALESCE(cert.usuario_creacion, v.creado_por)')} AS ejecutivo_atencion,
                          -- Anulación / NC idéntico a la hoja Datos (por facturacion_id, LIFO).
                          an.codigo_unico AS documento_anulacion,
                          ${instanteSql('an.fecha_creacion')} AS fecha_anulacion_solicitud,
                          ${instanteSql('an.fecha_aceptacion')} AS fecha_anulacion_confirmacion,
                          cert.fecha_anulacion AS fecha_anulacion_certificado,
                          cert.usuario_anulacion AS usuario_anulacion_certificado,
                          cert.motivo_anulacion AS motivo_anulacion_certificado,
                          an.estado AS estado_solicitud_anulacion,
                          an.aceptada_sunat AS aceptada_anulacion_sunat,
                          an.ticket_sunat AS ticket_anulacion,
                          an.motivo AS motivo_anulacion,
                          an.usuario_autorizador_anulacion,
                          nc.notas_credito, nc.cantidad_notas_credito,
                          nc.motivo_nota_credito, nc.estado_nota_credito,
                          nc.fecha_emision_nota_credito,
                          nc.fecha_hora_emision_nota_credito,
                          nc.usuario_autorizador_nota_credito,
                          nc.importe_nota_credito,
                          nc.tipo_afectacion_nota_credito,
                          EXISTS (
                              SELECT 1 FROM fg_documento_anulacion da
                              WHERE da.facturacion_id = f.id
                                AND da.estado = 'ACEPTADO' AND da.aceptada_sunat IS TRUE
                          ) AS baja_aceptada,
                          EXISTS (
                              SELECT 1 FROM fg_credito cr
                              WHERE cr.facturacion_id = f.id
                                AND cr.estado = 'ACEPTADO' AND cr.aceptada_sunat IS TRUE
                                AND LPAD(cr.motivo_codigo, 2, '0') IN ('01', '02')
                                AND ABS(COALESCE(cr.importe_total, 0) - COALESCE(f.importe_total, 0)) < 0.01
                          ) AS nota_anulacion_total_aceptada,
                          COALESCE((
                              SELECT SUM(cr.importe_total)
                              FROM fg_credito cr
                              WHERE cr.facturacion_id = f.id
                                AND cr.estado = 'ACEPTADO' AND cr.aceptada_sunat IS TRUE
                                AND LPAD(cr.motivo_codigo, 2, '0') <> '03'
                                AND NOT (
                                    LPAD(cr.motivo_codigo, 2, '0') IN ('01', '02')
                                    AND ABS(COALESCE(cr.importe_total, 0) - COALESCE(f.importe_total, 0)) < 0.01
                                )
                          ), 0) AS nota_credito_parcial_total,
                          COALESCE(f.planta_key, oc.planta_key, v.planta_key, cert.planta_key) AS planta_key
                   FROM fg_facturacion f LEFT JOIN fg_operacion_comercial oc ON oc.id = f.operacion_id
                   LEFT JOIN fg_venta v ON v.id = f.venta_id
                   LEFT JOIN fg_certificado cert ON cert.id = COALESCE(f.certificado_id,
                       (SELECT od.certificado_id FROM fg_operacion_detalle od WHERE od.operacion_id = f.operacion_id AND od.certificado_id IS NOT NULL ORDER BY od.id LIMIT 1))
                   LEFT JOIN fg_certificado_gnv gnv ON gnv.certificado_id = cert.id
                   LEFT JOIN fg_certificado_vehiculo veh ON veh.certificado_id = cert.id
                   LEFT JOIN LATERAL (
                       SELECT COUNT(fc.id)::int AS cuotas_count,
                              MAX(fc.numero_cuota)::int AS max_cuota
                       FROM fg_facturacion_cuota fc
                       WHERE fc.facturacion_id = f.id
                   ) cuotas ON TRUE
                   LEFT JOIN LATERAL (
                       SELECT da.codigo_unico, da.fecha_creacion, da.fecha_aceptacion, da.estado,
                              da.aceptada_sunat, da.ticket_sunat, da.motivo,
                              COALESCE(
                                  NULLIF(BTRIM(CONCAT_WS(' ', persona_an.nombres, persona_an.apellidos)), ''),
                                  NULLIF(BTRIM(persona_an.nombrerazonsocial), ''),
                                  solicitud_an.usuario_decision
                              ) AS usuario_autorizador_anulacion
                       FROM fg_documento_anulacion da
                       LEFT JOIN LATERAL (
                           SELECT s.usuario_decision
                           FROM fg_solicitud_operacion s
                           WHERE s.facturacion_id = da.facturacion_id
                             AND s.tipo_operacion IN ('ANULAR_COMPROBANTE', 'ANULAR_AMBOS')
                             AND s.usuario_decision IS NOT NULL
                           ORDER BY CASE
                               WHEN s.resultado_fiscal ->> 'anulacionId' = da.id::text THEN 0
                               ELSE 1
                           END,
                           s.fecha_decision DESC NULLS LAST,
                           s.id DESC
                           LIMIT 1
                       ) solicitud_an ON TRUE
                       LEFT JOIN fg_usuario usuario_an ON usuario_an.username = solicitud_an.usuario_decision
                       LEFT JOIN persona persona_an ON persona_an.nrodocumentoidentidad = usuario_an.persona_nrodocumentoidentidad
                       WHERE da.facturacion_id = f.id ORDER BY da.id DESC LIMIT 1
                   ) an ON TRUE
                   LEFT JOIN LATERAL (
                       SELECT STRING_AGG(DISTINCT CONCAT_WS('-', cr2.serie, cr2.numero::text), ', ' ORDER BY CONCAT_WS('-', cr2.serie, cr2.numero::text)) AS notas_credito,
                              COUNT(DISTINCT cr2.id)::int AS cantidad_notas_credito,
                              STRING_AGG(DISTINCT COALESCE(cr2.motivo_codigo, ''), ', ' ORDER BY COALESCE(cr2.motivo_codigo, '')) AS motivo_nota_credito,
                              STRING_AGG(DISTINCT COALESCE(cr2.estado, ''), ', ' ORDER BY COALESCE(cr2.estado, '')) AS estado_nota_credito,
                              MAX(emision_nc.fecha_emision) AS fecha_emision_nota_credito,
                              MAX(emision_nc.fecha_emision) AS fecha_hora_emision_nota_credito,
                              STRING_AGG(DISTINCT COALESCE(
                                  NULLIF(BTRIM(CONCAT_WS(' ', persona_nc.nombres, persona_nc.apellidos)), ''),
                                  NULLIF(BTRIM(persona_nc.nombrerazonsocial), ''),
                                  solicitud_nc.usuario_decision
                              ), ', ') AS usuario_autorizador_nota_credito,
                              COALESCE(SUM(cr2.importe_total), 0) AS importe_nota_credito,
                              STRING_AGG(DISTINCT CASE WHEN LPAD(COALESCE(cr2.motivo_codigo, ''), 2, '0') IN ('01', '02') THEN 'TOTAL'
                                                         WHEN LPAD(COALESCE(cr2.motivo_codigo, ''), 2, '0') = '03' THEN 'CORRECCIÓN'
                                                         ELSE 'PARCIAL' END, ', ' ORDER BY CASE WHEN LPAD(COALESCE(cr2.motivo_codigo, ''), 2, '0') IN ('01', '02') THEN 'TOTAL'
                                                         WHEN LPAD(COALESCE(cr2.motivo_codigo, ''), 2, '0') = '03' THEN 'CORRECCIÓN'
                                                         ELSE 'PARCIAL' END) AS tipo_afectacion_nota_credito
                       FROM fg_credito cr2
                       LEFT JOIN LATERAL (
                           SELECT ${instanteSql('MIN(deo.fecha_creacion)')} AS fecha_emision
                           FROM fg_documento_electronico_operacion deo
                           WHERE deo.credito_id = cr2.id
                             AND deo.operacion = 'EMITIR'
                       ) emision_nc ON TRUE
                       LEFT JOIN LATERAL (
                           SELECT s.usuario_decision
                           FROM fg_solicitud_operacion s
                           LEFT JOIN fg_nota_credito_trabajo trabajo_nc ON trabajo_nc.solicitud_id = s.id
                           WHERE s.tipo_operacion = 'EMITIR_NOTA_CREDITO'
                             AND s.usuario_decision IS NOT NULL
                             AND (
                                 trabajo_nc.credito_id = cr2.id
                                 OR s.resultado_fiscal ->> 'notaId' = cr2.id::text
                             )
                           ORDER BY CASE WHEN trabajo_nc.credito_id = cr2.id THEN 0 ELSE 1 END,
                                    s.fecha_decision DESC NULLS LAST,
                                    s.id DESC
                           LIMIT 1
                       ) solicitud_nc ON TRUE
                       LEFT JOIN fg_usuario usuario_nc ON usuario_nc.username = solicitud_nc.usuario_decision
                       LEFT JOIN persona persona_nc ON persona_nc.nrodocumentoidentidad = usuario_nc.persona_nrodocumentoidentidad
                       WHERE cr2.facturacion_id = f.id AND cr2.estado <> 'BORRADOR'
                   ) nc ON TRUE
                  WHERE (COALESCE(f.planta_key, oc.planta_key, v.planta_key, cert.planta_key) = ANY($1::varchar[]))
                    AND ((${filtroFechaComp} >= $4::date
                          AND ${filtroFechaComp} <= $5::date)
                      OR (oc.fecha_creacion >= $2::timestamptz AND oc.fecha_creacion < $3::timestamptz)
                      OR (v.creado_en >= $2::timestamptz AND v.creado_en < $3::timestamptz))
                    AND f.estado <> 'BORRADOR'
                    ORDER BY f.id`, [plantas, inicioActual, finActual, fechaDesde, fechaHasta]),
        db.query(`SELECT op.id, op.operacion_id, op.venta_id, op.certificado_id, op.importe_total, op.importe_pagado, op.saldo_pendiente,
                         op.formapago_key,
                         ((oc.fecha_creacion >= $2::timestamptz AND oc.fecha_creacion < $3::timestamptz)
                           OR (v.creado_en >= $2::timestamptz AND v.creado_en < $3::timestamptz)
                           OR (cert.fecha_creacion >= $2::timestamptz AND cert.fecha_creacion < $3::timestamptz)) AS en_periodo_venta,
                         (op.fechacreacion >= $2::timestamptz AND op.fechacreacion < $3::timestamptz) AS en_periodo_orden,
                         op.estado, ${instanteSql('op.fechacreacion')} AS fechacreacion, op.usuariocreacion_username
                  FROM fg_orden_pago op
                  LEFT JOIN fg_operacion_comercial oc ON oc.id = op.operacion_id
                  LEFT JOIN fg_venta v ON v.id = op.venta_id
                  LEFT JOIN fg_certificado cert ON cert.id = op.certificado_id
                  WHERE ((oc.planta_key = ANY($1::varchar[]) AND oc.fecha_creacion >= $2::timestamptz AND oc.fecha_creacion < $3::timestamptz)
                     OR (v.planta_key = ANY($1::varchar[]) AND v.creado_en >= $2::timestamptz AND v.creado_en < $3::timestamptz)
                     OR (cert.planta_key = ANY($1::varchar[]) AND cert.fecha_creacion >= $2::timestamptz AND cert.fecha_creacion < $3::timestamptz)
                     OR EXISTS (SELECT 1 FROM fg_facturacion f
                         WHERE COALESCE(f.planta_key, oc.planta_key, v.planta_key, cert.planta_key) = ANY($1::varchar[])
                           AND ((op.operacion_id IS NOT NULL AND f.operacion_id = op.operacion_id)
                             OR (op.venta_id IS NOT NULL AND f.venta_id = op.venta_id)
                             OR (op.certificado_id IS NOT NULL AND f.certificado_id = op.certificado_id))
                           AND ${filtroEmision})
                     ${soloVentas ? '' : `OR EXISTS (SELECT 1 FROM (SELECT * FROM fg_pago_caja WHERE estado IS DISTINCT FROM 'REV') pago_periodo WHERE pago_periodo.orden_pago_id = op.id
                                AND pago_periodo.fecha_efectiva >= $2::timestamptz AND pago_periodo.fecha_efectiva < $3::timestamptz
                                AND (oc.planta_key = ANY($1::varchar[]) OR v.planta_key = ANY($1::varchar[]) OR cert.planta_key = ANY($1::varchar[])))`})
                  AND ${ordenConComprobanteEmitidoSql('op')}
                  ORDER BY op.id`, params),
        detalle(`SELECT p.id, p.orden_pago_id, p.fecha_efectiva AS fechacreacion, p.importe_confirmado AS importe, p.estado, p.tipocontado_key,
                         COALESCE(p.entidad_bancaria_nombre_snapshot, ef.nombre, p.entidadfinanciera_key) AS entidad_financiera,
                         COALESCE(t.nombre, p.tarjeta_key) AS tipo_tarjeta, p.nrooperacionbanco, p.nrooperaciontarjeta,
                         op.operacion_id, op.venta_id, op.certificado_id, p.confirmado_por AS usuariocreacion_username,
                         (p.fecha_efectiva >= $2::timestamptz AND p.fecha_efectiva < $3::timestamptz) AS en_periodo,
                         p.planta_caja_key AS planta_key, pl.nombre AS planta_nombre
                  FROM (SELECT * FROM fg_pago_caja WHERE estado IS DISTINCT FROM 'REV') p JOIN fg_orden_pago op ON op.id = p.orden_pago_id
                  LEFT JOIN fg_operacion_comercial oc ON oc.id = op.operacion_id
                  LEFT JOIN fg_venta v ON v.id = op.venta_id
                  LEFT JOIN fg_certificado cert ON cert.id = op.certificado_id
                  LEFT JOIN tarjeta t ON t.key = p.tarjeta_key
                  LEFT JOIN entidadfinanciera ef ON ef.key = p.entidadfinanciera_key AND p.entidad_bancaria_nombre_snapshot IS NULL
                  LEFT JOIN fg_planta pl ON pl.key = p.planta_caja_key
                  WHERE p.planta_caja_key = ANY($1::varchar[])
                    AND ((p.fecha_efectiva >= $2::timestamptz AND p.fecha_efectiva < $3::timestamptz)
                      OR (oc.fecha_creacion >= $2::timestamptz AND oc.fecha_creacion < $3::timestamptz)
                      OR (cert.fecha_creacion >= $2::timestamptz AND cert.fecha_creacion < $3::timestamptz)
                      OR (v.creado_en >= $2::timestamptz AND v.creado_en < $3::timestamptz))
                    AND ${ordenConComprobanteEmitidoSql('op')}
                  ORDER BY p.id`, [plantas, inicioActual, finActual]),
        db.query(`SELECT dc.id, dc.orden_pago_id, dc.facturacion_id, dc.certificado_id, dc.importe_original,
                         dc.importe_descuento, dc.importe_final, dc.estado, ${instanteSql('dc.fecha_aplicacion')} AS fecha_aplicacion,
                         dcli.codigo, dc.descuento_id, dc.descuento_cliente_id,
                         d.tipo AS tipo_descuento, d.tipo_calculo, d.valor AS valor_descuento,
                         d.nombre AS nombre_descuento, COALESCE(NULLIF(BTRIM(ej.nombre), ''), NULLIF(BTRIM(d.ejecutivo), '')) AS ejecutivo,
                         COALESCE(c.planta_key, f.planta_key, oc.planta_key, opoc.planta_key, v.planta_key) AS planta_key
                  FROM fg_descuentocomprobante dc
                  LEFT JOIN fg_descuentocliente dcli ON dcli.id = dc.descuento_cliente_id
                  LEFT JOIN fg_descuento d ON d.id = COALESCE(dc.descuento_id, dcli.descuento_id)
                  LEFT JOIN fg_ejecutivo ej ON ej.id = d.ejecutivo_id
                  LEFT JOIN fg_facturacion f ON f.id = dc.facturacion_id
                  LEFT JOIN fg_operacion_comercial oc ON oc.id = f.operacion_id
                  LEFT JOIN fg_certificado c ON c.id = dc.certificado_id
                  LEFT JOIN fg_orden_pago op ON op.id = dc.orden_pago_id
                  LEFT JOIN fg_operacion_comercial opoc ON opoc.id = op.operacion_id
                  LEFT JOIN fg_venta v ON v.id = op.venta_id
                  WHERE COALESCE(c.planta_key, f.planta_key, oc.planta_key, opoc.planta_key, v.planta_key) = ANY($1::varchar[])
                    AND (dc.fecha_aplicacion >= $2::timestamptz AND dc.fecha_aplicacion < $3::timestamptz
                      OR oc.fecha_creacion >= $2::timestamptz AND oc.fecha_creacion < $3::timestamptz
                      OR opoc.fecha_creacion >= $2::timestamptz AND opoc.fecha_creacion < $3::timestamptz
                      OR v.creado_en >= $2::timestamptz AND v.creado_en < $3::timestamptz
                      OR ${filtroEmision}
                      OR EXISTS (SELECT 1 FROM fg_facturacion f WHERE
                         ((op.operacion_id IS NOT NULL AND f.operacion_id = op.operacion_id)
                           OR (op.venta_id IS NOT NULL AND f.venta_id = op.venta_id)
                           OR (dc.certificado_id IS NOT NULL AND f.certificado_id = dc.certificado_id))
                         AND ${filtroEmision}))
                    AND ${descuentoConComprobanteEmitidoSql('dc')}
                  ORDER BY dc.id`, params),
        detalle(`SELECT 'NOTA DE CRÉDITO' AS tipo, cr.id, cr.facturacion_id, cr.serie, cr.numero,
                         cr.nro_comprobante, cr.estado, ${instanteSql('cr.fecha_creacion')} AS fecha_creacion, cr.base_imponible, cr.igv,
                         cr.importe_total, cr.aceptada_sunat, COALESCE(cr.ruc_emisor, f.ruc_emisor) AS ruc_emisor, f.razon_social_emisor,
                         f.operacion_id, f.venta_id, cr.planta_key
                  FROM fg_credito cr JOIN fg_facturacion f ON f.id = cr.facturacion_id
                  WHERE cr.planta_key = ANY($1::varchar[]) AND cr.fecha_creacion >= $2::timestamptz
                    AND cr.fecha_creacion < $3::timestamptz AND cr.estado <> 'BORRADOR'
                  UNION ALL
                  SELECT 'ANULACIÓN' AS tipo, da.id, da.facturacion_id, NULL::varchar, NULL::bigint,
                         NULL::varchar, da.estado, ${instanteSql('da.fecha_creacion')}, 0::numeric, 0::numeric,
                         0::numeric, da.aceptada_sunat, f.ruc_emisor, f.razon_social_emisor,
                         f.operacion_id, f.venta_id, f.planta_key
                  FROM fg_documento_anulacion da JOIN fg_facturacion f ON f.id = da.facturacion_id
                  WHERE f.planta_key = ANY($1::varchar[]) AND da.fecha_creacion >= $2::timestamptz
                    AND da.fecha_creacion < $3::timestamptz
                  UNION ALL
                  SELECT 'NOTA DE DÉBITO' AS tipo, nd.id, nd.facturacion_id, nd.serie, nd.numero,
                         nd.nro_comprobante, nd.estado, ${instanteSql('nd.fecha_creacion')}, nd.base_imponible, nd.igv,
                         nd.importe_total, nd.aceptada_sunat, COALESCE(nd.ruc_emisor, f.ruc_emisor) AS ruc_emisor, f.razon_social_emisor,
                         f.operacion_id, f.venta_id, nd.planta_key
                  FROM fg_debito nd JOIN fg_facturacion f ON f.id = nd.facturacion_id
                  WHERE nd.planta_key = ANY($1::varchar[]) AND nd.fecha_creacion >= $2::timestamptz
                    AND nd.fecha_creacion < $3::timestamptz AND nd.estado <> 'BORRADOR'`, [plantas, inicioActual, finActual]),
        db.query(`SELECT p.key AS planta_key, p.nombre AS planta_nombre, e.nombre AS empresa
                  FROM fg_planta p LEFT JOIN fg_empresa e ON e.key = p.empresa_key
                  WHERE p.key = ANY($1::varchar[]) ORDER BY p.nombre, p.key`, [plantas]),
        cajaService?.obtenerResumenCaja(plantas, inicioActual, finActual),
        cajaService?.listarDevoluciones(plantas, inicioActual, finActual),
        cajaService?.listarHistoricosPendientes(plantas, inicioActual, finActual),
        db.query(`SELECT id FROM fg_certificado WHERE planta_key = ANY($1::varchar[])
                  AND estado = 'EMITIDO' AND NULLIF(BTRIM(numero_certificado), '') IS NOT NULL
                  AND fecha_emision BETWEEN $2::date AND $3::date`, [plantas, fechaDesde, fechaHasta])
    ]);

    const datos = {
        metadatos: {
            desde: fechaDesde, hasta: fechaHasta, fechaGeneracion: new Date().toISOString(),
            usuarioExportador: username || 'Usuario', plantas, razonSocialEmisor: '', rucEmisor: ''
        },
        operaciones: operaciones.rows, lineas: lineas.rows, ventasDirectas: directas.rows,
        comprobantes: comprobantes.rows, ordenes: ordenes.rows, pagos: pagos.rows,
        descuentos: descuentos.rows, ajustes: ajustes.rows, sedes: emisor.rows, caja, devoluciones, historicosPendientes,
        certificadosEmitidos: certificadosEmitidos.rows
    };
    datos.ventasEmitidas = calcularVentasEmitidas(datos, emisorUsuario);
    return datos;
}

module.exports = { obtenerReporteFinanciero };

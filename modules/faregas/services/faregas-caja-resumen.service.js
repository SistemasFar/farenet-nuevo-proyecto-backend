const db = require('../../../config/database');
const { ordenIdConComprobanteEmitidoSql } = require('./faregas-comprobante-emitido.sql');

const SQL_RESUMEN = `
WITH documentos AS (
    SELECT f.id, f.importe_total, (f.fecha_aceptacion AT TIME ZONE 'America/Lima') AS fecha,
           f.operacion_id, f.venta_id, f.certificado_id
    FROM fg_facturacion f
    WHERE f.planta_key = ANY($1::varchar[])
      AND f.entorno_facturador = 'PRODUCCION'
      AND f.aceptada_sunat IS TRUE AND f.estado IN ('ACEPTADO','ANULADO')
      AND f.fecha_aceptacion AT TIME ZONE 'America/Lima' < $3::timestamptz
      AND NULLIF(btrim(f.nro_comprobante),'') IS NOT NULL
),
bajas AS (
    SELECT da.facturacion_id, da.credito_id, da.debito_id, min(da.fecha_aceptacion AT TIME ZONE 'America/Lima') AS fecha
    FROM fg_documento_anulacion da
    WHERE da.estado = 'ACEPTADO' AND da.aceptada_sunat IS TRUE
      AND da.fecha_aceptacion AT TIME ZONE 'America/Lima' < $3::timestamptz
    GROUP BY da.facturacion_id, da.credito_id, da.debito_id
),
notas AS (
    SELECT n.id, n.facturacion_id, n.importe_total, GREATEST(n.fecha_aceptacion AT TIME ZONE 'America/Lima',f.fecha) AS fecha,
           b.fecha AS fecha_baja
    FROM fg_credito n JOIN documentos f ON f.id = n.facturacion_id
    LEFT JOIN bajas b ON b.credito_id = n.id
    WHERE n.aceptada_sunat IS TRUE AND n.estado IN ('ACEPTADO','ANULADO')
      AND n.fecha_aceptacion AT TIME ZONE 'America/Lima' < $3::timestamptz
      AND NULLIF(btrim(n.nro_comprobante),'') IS NOT NULL
),
debitos AS (
    SELECT n.facturacion_id, n.importe_total,
           greatest(n.fecha_aceptacion AT TIME ZONE 'America/Lima',f.fecha) AS fecha,
           b.fecha AS fecha_baja
    FROM fg_debito n JOIN documentos f ON f.id=n.facturacion_id
    LEFT JOIN bajas b ON b.debito_id=n.id
    WHERE n.aceptada_sunat IS TRUE AND n.estado IN ('ACEPTADO','ANULADO')
      AND n.fecha_aceptacion AT TIME ZONE 'America/Lima' < $3::timestamptz
      AND NULLIF(btrim(n.nro_comprobante),'') IS NOT NULL
),
eventos AS (
    SELECT f.id, f.fecha, 0::numeric AS ajuste, 0 AS bajas FROM documentos f
    UNION ALL SELECT n.facturacion_id, n.fecha, n.importe_total, 0 FROM notas n
    UNION ALL SELECT n.facturacion_id, GREATEST(n.fecha_baja,n.fecha), -n.importe_total, 0
        FROM notas n WHERE n.fecha_baja IS NOT NULL
    UNION ALL SELECT d.facturacion_id,d.fecha,-d.importe_total,0 FROM debitos d
    UNION ALL SELECT d.facturacion_id,greatest(d.fecha_baja,d.fecha),d.importe_total,0
        FROM debitos d WHERE d.fecha_baja IS NOT NULL
    UNION ALL SELECT f.id, GREATEST(b.fecha,f.fecha), 0, 1
        FROM documentos f JOIN bajas b ON b.facturacion_id = f.id
),
balance AS (
    SELECT e.id, e.fecha,
           CASE WHEN sum(sum(e.bajas)) OVER ventana > 0 THEN 0
                ELSE greatest(0, f.importe_total - sum(sum(e.ajuste)) OVER ventana)
           END AS valor
    FROM eventos e JOIN documentos f ON f.id=e.id
    GROUP BY e.id,e.fecha,f.importe_total
    WINDOW ventana AS (PARTITION BY e.id ORDER BY e.fecha ROWS UNBOUNDED PRECEDING)
),
variaciones AS (
    SELECT fecha, valor - lag(valor,1,0::numeric) OVER (PARTITION BY id ORDER BY fecha) AS importe
    FROM balance
),
fiscal_al_cierre AS (
    SELECT DISTINCT ON (id) id, valor FROM balance ORDER BY id, fecha DESC
),
exigible_por_orden AS (
    SELECT o.id, sum(fiscal.valor) AS exigible
    FROM fiscal_al_cierre fiscal JOIN documentos f ON f.id=fiscal.id
    JOIN fg_orden_pago o ON
        (f.operacion_id IS NOT NULL AND o.operacion_id = f.operacion_id)
        OR (f.operacion_id IS NULL AND f.venta_id IS NOT NULL AND o.venta_id = f.venta_id)
        OR (f.operacion_id IS NULL AND f.venta_id IS NULL AND o.certificado_id = f.certificado_id)
    GROUP BY o.id
),
saldos AS (
    SELECT greatest(0,
        coalesce((SELECT sum(c.importe) FROM fg_pago_confirmacion c JOIN fg_pago p ON p.id=c.pago_id
            WHERE p.orden_pago_id=o.id AND p.estado IS DISTINCT FROM 'REV' AND c.fecha_efectiva < $3::timestamptz),0)
        - coalesce((SELECT sum(d.importe) FROM fg_pago_devolucion d
            WHERE d.orden_pago_id=o.id AND d.fecha_efectiva < $3::timestamptz),0)
        - o.exigible
    ) AS importe FROM exigible_por_orden o
),
historicos AS (
    SELECT round(coalesce(sum(h.importe::numeric),0),2) AS importe, count(*) AS cantidad
    FROM fg_pago_historico_pendiente h
    WHERE h.planta_key=ANY($1::varchar[])
      AND h.fecha_registro >= $2::timestamptz AND h.fecha_registro < $3::timestamptz
      AND ${ordenIdConComprobanteEmitidoSql('h.orden_pago_id')}
)
SELECT
    coalesce((SELECT sum(c.importe) FROM fg_pago_confirmacion c JOIN fg_pago p ON p.id=c.pago_id
        WHERE c.planta_key=ANY($1::varchar[]) AND c.fecha_efectiva >= $2 AND c.fecha_efectiva < $3
          AND p.estado IS DISTINCT FROM 'REV'
          AND ${ordenIdConComprobanteEmitidoSql('p.orden_pago_id')}),0) AS brutos,
    coalesce((SELECT sum(d.importe) FROM fg_pago_devolucion d
        WHERE d.planta_key=ANY($1::varchar[]) AND d.fecha_efectiva >= $2 AND d.fecha_efectiva < $3
          AND ${ordenIdConComprobanteEmitidoSql('d.orden_pago_id')}),0) AS devoluciones,
    coalesce((SELECT sum(importe) FROM variaciones WHERE fecha >= $2 AND fecha < $3),0) AS ventas_netas,
    coalesce((SELECT sum(importe) FROM saldos),0) AS saldo_a_favor,
    (SELECT importe FROM historicos) AS historicos_pendientes,
    (SELECT cantidad FROM historicos) AS cantidad_historicos_pendientes
`;

async function obtenerResumenCaja(plantas, inicio, fin, queryable = db) {
    const { rows: [r] } = await queryable.query(SQL_RESUMEN, [plantas, inicio, fin]);
    const cobrosBrutos = Number(r.brutos);
    const devoluciones = Number(r.devoluciones);
    return {
        cobrosBrutos, devoluciones,
        historicosPendientes: Number(r.historicos_pendientes),
        cantidadHistoricosPendientes: Number(r.cantidad_historicos_pendientes),
        cobrosNetos: (Math.round(cobrosBrutos * 100) - Math.round(devoluciones * 100)) / 100,
        ventasNetas: Number(r.ventas_netas), saldoAFavor: Number(r.saldo_a_favor)
    };
}

async function listarDevoluciones(plantas, inicio, fin) {
    const { rows } = await db.query(`
        SELECT d.id, d.orden_pago_id, d.credito_id, d.planta_key, d.fecha_efectiva,
               d.usuario, d.autorizacion, d.motivo, d.referencia, l.pago_id, l.importe
        FROM fg_pago_devolucion d JOIN fg_pago_devolucion_detalle l ON l.devolucion_id = d.id
        WHERE d.planta_key = ANY($1::varchar[]) AND d.fecha_efectiva >= $2::timestamptz
          AND d.fecha_efectiva < $3::timestamptz
          AND ${ordenIdConComprobanteEmitidoSql('d.orden_pago_id')}
        ORDER BY d.fecha_efectiva, d.id, l.pago_id
    `, [plantas, inicio, fin]);
    return rows;
}

async function listarHistoricosPendientes(plantas, inicio, fin) {
    const { rows } = await db.query(`
        SELECT pago_id, orden_pago_id, planta_key, fecha_registro, importe, medio_pago
        FROM fg_pago_historico_pendiente h WHERE planta_key=ANY($1::varchar[])
          AND fecha_registro >= $2::timestamptz AND fecha_registro < $3::timestamptz
          AND ${ordenIdConComprobanteEmitidoSql('h.orden_pago_id')}
        ORDER BY fecha_registro, pago_id
    `, [plantas, inicio, fin]);
    return rows;
}

module.exports = { obtenerResumenCaja, listarDevoluciones, listarHistoricosPendientes };

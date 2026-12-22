const { createHash } = require('node:crypto');
const db = require('../../../config/database');
const auth = require('./faregas-auth.service');

const PERMISO_DEVOLVER = 'FAREGAS_CONFIRMAR_DEVOLUCION';
const errorCaja = (code, statusCode = 409) => Object.assign(new Error(code), { code, statusCode });

function importeCentavos(value) {
    const raw = String(value ?? '').trim();
    if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(raw)) throw errorCaja('IMPORTE_DEVOLUCION_INVALIDO', 400);
    const [entero, decimal = ''] = raw.split('.');
    const total = Number(entero) * 100 + Number(decimal.padEnd(2, '0'));
    if (!Number.isSafeInteger(total) || total <= 0) throw errorCaja('IMPORTE_DEVOLUCION_INVALIDO', 400);
    return total;
}

function normalizarDevolucion(data = {}) {
    const id = String(data.idempotencia || '').trim().toLowerCase();
    const fecha = String(data.fechaEfectiva || '');
    const autorizacion = String(data.autorizacion || '').trim();
    const motivo = String(data.motivo || '').trim();
    const referencia = String(data.referencia || '').trim().toUpperCase();
    if (data.devolucionConfirmada !== true
        || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)
        || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(fecha)
        || !Number.isFinite(Date.parse(fecha)) || Date.parse(fecha) > Date.now()
        || !autorizacion || autorizacion.length > 150 || !motivo || motivo.length > 500
        || !referencia || referencia.length > 150
        || !Array.isArray(data.pagos) || !data.pagos.length || data.pagos.length > 100) {
        throw errorCaja('DEVOLUCION_DATOS_INVALIDOS', 400);
    }
    const idNumerico = (value) => {
        const raw = String(value ?? '');
        if (!/^[1-9]\d{0,18}$/.test(raw)) throw errorCaja('DEVOLUCION_DATOS_INVALIDOS', 400);
        return raw;
    };
    const detalles = data.pagos.map(pago => ({
        pagoId: idNumerico(pago?.pagoId),
        centavos: importeCentavos(pago?.importe)
    })).sort((a, b) => a.pagoId.localeCompare(b.pagoId));
    if (new Set(detalles.map(p => p.pagoId)).size !== detalles.length) {
        throw errorCaja('DEVOLUCION_PAGO_DUPLICADO', 400);
    }
    const total = detalles.reduce((suma, pago) => suma + pago.centavos, 0);
    if (!Number.isSafeInteger(total) || total >= 100_000_000_000_000) throw errorCaja('IMPORTE_DEVOLUCION_INVALIDO', 400);
    return {
        id, fecha: new Date(fecha).toISOString(), autorizacion, motivo, referencia, detalles, total,
        ordenId: idNumerico(data.ordenPagoId),
        creditoId: data.creditoId == null ? null : idNumerico(data.creditoId)
    };
}

async function registrarConfirmacion(client, pagoId, plantaKey, importe, usuario, origen, fechaDeposito = null) {
    await client.query(
        `INSERT INTO fg_pago_confirmacion (pago_id, planta_key, importe, fecha_efectiva, usuario, origen)
         VALUES ($1,$2,$3,COALESCE($6::date::timestamp AT TIME ZONE 'America/Lima', clock_timestamp()),$4,$5)`,
        [pagoId, plantaKey, importe, usuario, origen, fechaDeposito]
    );
}

async function confirmarDevolucion(data, usuario, pool = db) {
    const dto = normalizarDevolucion(data ?? {});
    const huella = createHash('sha256').update(JSON.stringify(dto)).digest('hex');
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const permiso = await client.query(`
            SELECT u.perfil_id
            FROM fg_usuario u JOIN fg_perfil_permiso pp ON pp.perfil_clave = u.perfil_id
            JOIN fg_permiso p ON p.clave = pp.permiso_clave AND p.activo
            WHERE u.username = $1 AND u.estado AND p.clave = $2
        `, [usuario.username, PERMISO_DEVOLVER]);
        if (!permiso.rowCount) throw errorCaja('DEVOLUCION_NO_AUTORIZADA', 403);

        const orden = await client.query(`
            SELECT o.id, o.certificado_id, o.operacion_id, o.venta_id,
                   COALESCE(c.planta_key, oc.planta_key, v.planta_key) AS planta_key
            FROM fg_orden_pago o
            LEFT JOIN fg_certificado c ON c.id = o.certificado_id
            LEFT JOIN fg_operacion_comercial oc ON oc.id = o.operacion_id
            LEFT JOIN fg_venta v ON v.id = o.venta_id
            WHERE o.id = $1 FOR UPDATE OF o
        `, [dto.ordenId]);
        const row = orden.rows[0];
        if (!row) throw errorCaja('ORDEN_PAGO_FALTANTE', 404);
        if (!row.planta_key || !(await auth.validarAccesoPlanta(usuario.username, permiso.rows[0].perfil_id, row.planta_key, client))) {
            throw errorCaja('PLANTA_NO_AUTORIZADA', 403);
        }
        const previa = await client.query(
            'SELECT id, importe, fecha_efectiva, huella, usuario FROM fg_pago_devolucion WHERE id = $1', [dto.id]
        );
        if (previa.rowCount) {
            const { huella: anterior, usuario: actor, ...resultado } = previa.rows[0];
            if (anterior !== huella || actor !== usuario.username) throw errorCaja('DEVOLUCION_IDEMPOTENCIA_CONFLICTO');
            await client.query('COMMIT');
            return resultado;
        }

        if (dto.creditoId) {
            const credito = await client.query(`
                SELECT nc.importe_total, nc.fecha_aceptacion
                FROM fg_credito nc JOIN fg_facturacion f ON f.id = nc.facturacion_id
                JOIN fg_orden_pago o ON o.id = $2
                WHERE nc.id = $1 AND nc.planta_key = $3
                  AND nc.estado = 'ACEPTADO' AND nc.aceptada_sunat IS TRUE
                  AND nc.fecha_aceptacion IS NOT NULL AND NULLIF(btrim(nc.nro_comprobante), '') IS NOT NULL
                  AND f.entorno_facturador = 'PRODUCCION' AND f.aceptada_sunat IS TRUE
                  AND f.estado IN ('ACEPTADO','ANULADO')
                  AND NOT EXISTS (SELECT 1 FROM fg_documento_anulacion da WHERE da.credito_id=nc.id
                      AND da.estado='ACEPTADO' AND da.aceptada_sunat IS TRUE)
                  AND (
                      f.operacion_id = o.operacion_id
                      OR (f.operacion_id IS NULL AND f.venta_id = o.venta_id)
                      OR (f.operacion_id IS NULL AND f.venta_id IS NULL AND f.certificado_id = o.certificado_id)
                  )
                FOR UPDATE OF nc
            `, [dto.creditoId, dto.ordenId, row.planta_key]);
            if (!credito.rowCount) throw errorCaja('DEVOLUCION_NC_NO_ELEGIBLE');
            const usada = await client.query(
                'SELECT COALESCE(sum(importe),0) AS importe FROM fg_pago_devolucion WHERE credito_id = $1',
                [dto.creditoId]
            );
            if (dto.total + Math.round(Number(usada.rows[0].importe) * 100) > importeCentavos(credito.rows[0].importe_total)) {
                throw errorCaja('DEVOLUCION_SUPERA_NOTA_CREDITO');
            }
        }

        const cobrados = await client.query(`
            SELECT p.id, c.importe, c.fecha_efectiva,
                   COALESCE((SELECT sum(d.importe) FROM fg_pago_devolucion_detalle d WHERE d.pago_id = p.id),0) AS devuelto
            FROM fg_pago p JOIN fg_pago_confirmacion c ON c.pago_id = p.id
            WHERE p.orden_pago_id = $1 AND c.planta_key = $2 AND p.id = ANY($3::bigint[])
              AND p.estado IS DISTINCT FROM 'REV'
        `, [dto.ordenId, row.planta_key, dto.detalles.map(p => p.pagoId)]);
        const porId = new Map(cobrados.rows.map(p => [String(p.id), p]));
        for (const pago of dto.detalles) {
            const original = porId.get(pago.pagoId);
            if (!original) throw errorCaja('DEVOLUCION_PAGO_NO_CONFIRMADO');
            if (Date.parse(dto.fecha) < new Date(original.fecha_efectiva).getTime()) {
                throw errorCaja('DEVOLUCION_ANTERIOR_AL_COBRO');
            }
            if (pago.centavos + Math.round(Number(original.devuelto) * 100) > importeCentavos(original.importe)) {
                throw errorCaja('DEVOLUCION_SUPERA_PAGO');
            }
        }
        const resultado = await client.query(`
            INSERT INTO fg_pago_devolucion
                (id, orden_pago_id, credito_id, planta_key, importe, fecha_efectiva, usuario,
                 autorizacion, motivo, referencia, huella)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
            RETURNING id, importe, fecha_efectiva
        `, [dto.id, dto.ordenId, dto.creditoId, row.planta_key, (dto.total / 100).toFixed(2),
            dto.fecha, usuario.username, dto.autorizacion, dto.motivo, dto.referencia, huella]);
        for (const pago of dto.detalles) {
            await client.query(
                'INSERT INTO fg_pago_devolucion_detalle (devolucion_id,pago_id,importe) VALUES ($1,$2,$3)',
                [dto.id, pago.pagoId, (pago.centavos / 100).toFixed(2)]
            );
        }
        await client.query('COMMIT');
        return resultado.rows[0];
    } catch (error) {
        await client.query('ROLLBACK');
        if (error.code === '23505') throw errorCaja('DEVOLUCION_REFERENCIA_DUPLICADA');
        throw error;
    } finally {
        client.release();
    }
}

module.exports = { registrarConfirmacion, confirmarDevolucion, errorCaja, PERMISO_DEVOLVER, _private: { normalizarDevolucion } };

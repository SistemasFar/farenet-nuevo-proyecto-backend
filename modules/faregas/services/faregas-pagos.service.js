const { resolverClasificacion } = require('./faregas-spot-clasificacion.service');
const { createHash } = require('node:crypto');
const { registrarConfirmacion, errorCaja, PERMISO_DEVOLVER } = require('./faregas-caja.service');
const db = require('../../../config/database');
const faregasAuthService = require('./faregas-auth.service');
const kardexService = require('./faregas-correlativos-kardex.service');
const tarifasService = require('./faregas-tarifas.service');
const descuentosService = require('./faregas-descuentos.service');
const { validarCuentaFaregas } = require('./faregas-cuenta-bancaria.service');
const { esGratuidadTallerAutorizada, esFlujoTaller } = require('./faregas-gratuidad-taller.policy');
const {
    redondear,
    obtenerTarifaConfigurada,
    normalizarPagos,
    exigirMedioPagoVigente,
    validarCreditoSinPagos,
    construirSnapshotProducto,
    esProductoFiscalChipValido
} = require('./faregas-pagos.rules');

const obtenerCertificado = async (queryable, certificadoId, userContext, bloquear = false) => {
    const result = await queryable.query(
        `SELECT c.id, c.estado, c.planta_key, c.tipo_certificado_clave, c.tarifa_codigo, c.cliente_id, c.numero_certificado,
                c.producto_facturacion_certificado_id, c.precio_certificado,
                c.producto_chip_id, c.producto_facturacion_chip_id, c.precio_chip, c.importe_total,
                s.tipo_flujo AS servicio_tipo_flujo
         FROM fg_certificado c
         LEFT JOIN fg_tarifa t ON t.planta_key = c.planta_key AND t.codigo = c.tarifa_codigo
         LEFT JOIN fg_servicio s ON s.id = t.servicio_id
         WHERE c.id = $1${bloquear ? ' FOR UPDATE OF c' : ''}`,
        [certificadoId]
    );
    if (result.rowCount === 0) throw new Error('CERTIFICADO_NOT_FOUND');
    const certificado = result.rows[0];
    const acceso = await faregasAuthService.validarAccesoPlanta(
        userContext.username,
        userContext.perfil_id,
        certificado.planta_key,
        queryable
    );
    if (!acceso) throw new Error('PLANTA_NO_AUTORIZADA');
    return certificado;
};

/** Producto fiscal y textos de cada línea, según la tarifa vigente del certificado. */
const prepararLineasOperacion = async (client, certificado, username) => {
    const tarifa = tarifasService.validarTarifaCertificacion(
        await tarifasService.obtenerTarifaOperativaPorCodigo(certificado.planta_key, certificado.tarifa_codigo, client)
    );
    const snapshot = construirSnapshotProducto(tarifa, certificado);

    const requiereChip = Boolean(certificado.producto_chip_id);
    let chipFiscal = requiereChip ? await client.query(`
        SELECT id, codigo_sku, descripcion, unidad, tipo_afectacion_igv,
               codigo_clasificacion_sunat, activo, es_para_venta
        FROM fg_producto_facturacion
        WHERE id = $1
    `, [certificado.producto_facturacion_chip_id]) : { rows: [] };
    let chipData = chipFiscal.rows[0] || null;

    // Un borrador todavía sin operación puede recuperar un vínculo fiscal que
    // fue corregido en la configuración después de crearlo. El precio del chip
    // permanece congelado; solo se repara el producto fiscal inválido.
    if (
        requiereChip
        && !esProductoFiscalChipValido(chipData)
        && Number(tarifa.producto_chip_id) === Number(certificado.producto_chip_id)
        && tarifa.chip_producto_facturacion_id
        && Number(tarifa.chip_producto_facturacion_id) !== Number(certificado.producto_facturacion_chip_id)
    ) {
        chipFiscal = await client.query(`
            SELECT id, codigo_sku, descripcion, unidad, tipo_afectacion_igv,
                   codigo_clasificacion_sunat, activo, es_para_venta
            FROM fg_producto_facturacion
            WHERE id = $1
        `, [tarifa.chip_producto_facturacion_id]);
        chipData = chipFiscal.rows[0] || null;
        if (esProductoFiscalChipValido(chipData)) {
            await client.query(`
                UPDATE fg_certificado
                SET producto_facturacion_chip_id = $2,
                    usuario_modificacion = $3,
                    fecha_modificacion = CURRENT_TIMESTAMP
                WHERE id = $1 AND estado = 'BORRADOR'
            `, [certificado.id, chipData.id, username]);
            certificado.producto_facturacion_chip_id = chipData.id;
        }
    }
    if (requiereChip && !esProductoFiscalChipValido(chipData)) {
        const error = new Error('PRODUCTO_FISCAL_CHIP_INVALIDO');
        error.detalles = { productoChipId: Number(certificado.producto_chip_id) };
        throw error;
    }
    return { tarifa, snapshot, requiereChip, chipData };
};

const insertarLineasOperacion = async (client, certificado, orden, operacionId, { tarifa, snapshot, requiereChip, chipData }) => {
    // Detalle certificado
    const chipImporteTotal = requiereChip ? redondear(certificado.precio_chip) : 0;
    const certImporteTotal = redondear(Number(orden.importe_total) - chipImporteTotal);
    const certBase = redondear(certImporteTotal / 1.18);
    const certIgv = redondear(certImporteTotal - certBase);

    await client.query(`
        INSERT INTO fg_operacion_detalle (
            operacion_id, tipo_item, servicio_id, tarifa_id, certificado_id,
            cantidad, codigo_sku_snapshot, descripcion_snapshot, unidad_snapshot,
            afectacion_igv_snapshot, codigo_sunat_snapshot, producto_facturacion_id,
            valor_unitario, precio_unitario,
            base_imponible, igv, importe_total, genera_certificado_snapshot, orden
        ) VALUES ($1,'SERVICIO',$2,$3,$4,1,$5,$6,$7,$8,$9,$10,$11,$12,$11,$13,$12,TRUE,1)
    `, [
        operacionId, tarifa.servicio_id, tarifa.id, certificado.id,
        snapshot.codigoSku, snapshot.descripcion, snapshot.unidad,
        snapshot.afectacionIgv, snapshot.codigoSunat,
        certificado.producto_facturacion_certificado_id || snapshot.productoFacturacionId,
        certBase, certImporteTotal, certIgv
    ]);

    // Detalle chip
    if (requiereChip) {
        const chipPrecio = chipImporteTotal;
        const chipBase = redondear(chipPrecio / 1.18);
        const chipIgv = redondear(chipPrecio - chipBase);

        await client.query(`
            INSERT INTO fg_operacion_detalle (
                operacion_id, tipo_item, cantidad, codigo_sku_snapshot, descripcion_snapshot,
                unidad_snapshot, afectacion_igv_snapshot, codigo_sunat_snapshot,
                producto_facturacion_id, valor_unitario, precio_unitario, base_imponible, igv,
                importe_total, genera_certificado_snapshot, orden
            ) VALUES ($1,'PRODUCTO',1,$2,$3,$4,$5,$6,$7,$8,$9,$8,$10,$9,FALSE,2)
        `, [
            operacionId, chipData.codigo_sku, chipData.descripcion, chipData.unidad,
            chipData.tipo_afectacion_igv, chipData.codigo_clasificacion_sunat, chipData.id,
            chipBase, chipPrecio, chipIgv
        ]);
    }
};

const asegurarOperacionComercial = async (client, certificado, orden, username) => {
    if (orden.operacion_id) return Number(orden.operacion_id);
    const existente = await client.query(`
        SELECT operacion_id FROM fg_operacion_detalle
        WHERE certificado_id = $1 LIMIT 1
    `, [certificado.id]);
    if (existente.rowCount > 0) {
        const operacionId = Number(existente.rows[0].operacion_id);
        await client.query('UPDATE fg_orden_pago SET operacion_id = $2 WHERE id = $1', [orden.id, operacionId]);
        orden.operacion_id = operacionId;
        return operacionId;
    }

    const lineas = await prepararLineasOperacion(client, certificado, username);
    const vehiculo = await client.query('SELECT placa FROM fg_certificado_vehiculo WHERE certificado_id = $1', [certificado.id]);

    const operacion = await client.query(`
        INSERT INTO fg_operacion_comercial (
            planta_key, cliente_id, placa, moneda_key, base_imponible, igv,
            importe_total, estado, usuario_creacion
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id
    `, [
        certificado.planta_key, certificado.cliente_id || null, vehiculo.rows[0]?.placa || null,
        orden.moneda_key, orden.baseimponible, orden.igv, orden.importe_total,
        orden.estado === 'PAGADO' ? 'PAGADO' : 'PENDIENTE_PAGO', username
    ]);
    const operacionId = Number(operacion.rows[0].id);

    await insertarLineasOperacion(client, certificado, orden, operacionId, lineas);

    await client.query('UPDATE fg_orden_pago SET operacion_id = $2 WHERE id = $1', [orden.id, operacionId]);
    orden.operacion_id = operacionId;
    return operacionId;
};

/**
 * El servicio cambió y la orden no tiene cobros vigentes: se recalculan sus importes y líneas. Los cobros corregidos
 * (REV) y su auditoría no se tocan.
 */
exports.recalcularOrdenPorCambioServicio = async (client, certificadoId, userContext) => {
    const { rows: [orden] } = await client.query('SELECT * FROM fg_orden_pago WHERE certificado_id = $1 FOR UPDATE', [certificadoId]);
    if (!orden) return;
    const certificado = await obtenerCertificado(client, certificadoId, userContext, true);
    const total = redondear(Number(certificado.precio_certificado) + (certificado.producto_chip_id ? Number(certificado.precio_chip) : 0));
    const base = redondear(total / 1.18);
    const igv = redondear(total - base);
    await client.query(`
        UPDATE fg_orden_pago SET importe_total = $2, baseimponible = $3, igv = $4, importe_pagado = 0, saldo_pendiente = $2,
            estado = 'PENDIENTE', fechmodi = CURRENT_TIMESTAMP, usuariomodi_username = $5 WHERE id = $1
    `, [orden.id, total, base, igv, userContext.username]);
    if (orden.operacion_id) {
        const lineas = await prepararLineasOperacion(client, certificado, userContext.username);
        await client.query('DELETE FROM fg_operacion_detalle WHERE operacion_id = $1', [orden.operacion_id]);
        await insertarLineasOperacion(client, certificado, { ...orden, importe_total: total }, orden.operacion_id, lineas);
        await client.query(`
            UPDATE fg_operacion_comercial SET base_imponible = $2, igv = $3, importe_total = $4, estado = 'PENDIENTE_PAGO',
                usuario_modificacion = $5, fecha_modificacion = CURRENT_TIMESTAMP WHERE id = $1
        `, [orden.operacion_id, base, igv, total, userContext.username]);
    }
    // Un crédito aparta el correlativo del tipo anterior; al volver a guardar el pago se aparta el que corresponde.
    await kardexService.liberarSiCorresponde(client, certificadoId, 'SERVICIO_MODIFICADO', userContext.username);
};

const validarReferenciaPago = async (client, pago) => {
    if (pago.tipo === 'tarjeta') {
        if (!pago.tarjetaKey || !pago.nroOperacion) throw new Error('DATOS_TARJETA_INCOMPLETOS');
        const tarjeta = await client.query('SELECT nombre FROM tarjeta WHERE key = $1', [pago.tarjetaKey]);
        if (tarjeta.rowCount === 0) throw new Error('TARJETA_NOT_FOUND');
        exigirMedioPagoVigente({ key: pago.tarjetaKey, nombre: tarjeta.rows[0].nombre });
        const nombre = String(tarjeta.rows[0].nombre || '').toUpperCase();
        const esMedioAlternativo = nombre.includes('YAPE') || nombre.includes('PLIN');
        if (!esMedioAlternativo && !['DEBITO', 'CREDITO'].includes(String(pago.modalidadTarjeta || '').toUpperCase())) {
            throw new Error('MODALIDAD_TARJETA_REQUERIDA');
        }
        if ((nombre.includes('YAPE') || nombre.includes('PLIN')) && !/^\d{4,10}$/.test(String(pago.nroOperacion).trim())) {
            throw new Error('OPERACION_BILLETERA_INVALIDA');
        }
    }

    if (pago.tipo === 'banco') {
        if (!pago.entidadFinancieraKey || !pago.cuentaCorrienteKey || !pago.nroOperacion || !pago.fechaDeposito) {
            throw new Error('DATOS_BANCO_INCOMPLETOS');
        }
        const fechaDeposito = new Date(`${String(pago.fechaDeposito).slice(0, 10)}T00:00:00`);
        if (Number.isNaN(fechaDeposito.getTime())) throw new Error('FECHA_DEPOSITO_INVALIDA');
        const hoy = new Date();
        hoy.setHours(23, 59, 59, 999);
        if (fechaDeposito > hoy) throw new Error('FECHA_DEPOSITO_FUTURA');
    }
};

const esFechaIsoValida = (value) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
    const [anio, mes, dia] = String(value).split('-').map(Number);
    const fecha = new Date(Date.UTC(anio, mes - 1, dia));
    return fecha.getUTCFullYear() === anio && fecha.getUTCMonth() === mes - 1 && fecha.getUTCDate() === dia;
};

const normalizarPeriodoCredito = (data = {}) => {
    const condicionPago = String(data.condicionPago || 'CONTADO').trim().toUpperCase();
    if (!['CONTADO', 'CREDITO'].includes(condicionPago)) throw new Error('CONDICION_PAGO_INVALIDA');
    if (condicionPago === 'CONTADO') {
        return { condicionPago, fechaInicioCredito: null, fechaVencimientoCredito: null };
    }
    const fechaInicioCredito = String(data.fechaInicioCredito || '').slice(0, 10);
    const fechaVencimientoCredito = String(data.fechaVencimientoCredito || '').slice(0, 10);
    if (!esFechaIsoValida(fechaInicioCredito)) throw new Error('FECHA_INICIO_CREDITO_INVALIDA');
    if (!esFechaIsoValida(fechaVencimientoCredito)) throw new Error('FECHA_VENCIMIENTO_CREDITO_INVALIDA');
    if (fechaVencimientoCredito < fechaInicioCredito) throw new Error('PERIODO_CREDITO_INVALIDO');
    return { condicionPago, fechaInicioCredito, fechaVencimientoCredito };
};

const firmaPagoTarjeta = (pago) => [
    String(pago.tarjetaKey || pago.tarjeta_key || ''),
    String(pago.nroOperacion || pago.nrooperaciontarjeta || '').trim(),
    Number(pago.importe || 0).toFixed(2)
].join('|');

const obtenerDigitosHistoricos = async (client, ordenId) => {
    const result = await client.query(`
        SELECT tarjeta_key, nrooperaciontarjeta, importe, digitotarjeta
        FROM fg_pago
        WHERE orden_pago_id = $1 AND digitotarjeta IS NOT NULL
        ORDER BY id
    `, [ordenId]);
    const porFirma = new Map();
    for (const row of result.rows) {
        const firma = firmaPagoTarjeta(row);
        const valores = porFirma.get(firma) || [];
        valores.push(row.digitotarjeta);
        porFirma.set(firma, valores);
    }
    return porFirma;
};

const tomarDigitosHistoricos = (porFirma, pago) => {
    const valores = porFirma.get(firmaPagoTarjeta(pago));
    return valores?.shift() || null;
};

const normalizarFechaPersistidaPago = (value) => value ? String(value).slice(0, 10) : '';

const firmaPagoCompleto = (pago) => {
    const tipo = String(pago.tipo || pago.tipoContadoKey || pago.tipocontado_key || '').trim().toLowerCase();
    const nroOperacion = String(
        pago.nroOperacion || pago.nrooperacionbanco || pago.nrooperaciontarjeta || ''
    ).trim();
    return [
        tipo,
        redondear(pago.importe).toFixed(2),
        String(pago.tarjetaKey || pago.tarjeta_key || ''),
        String(pago.modalidadTarjeta || pago.modalidad_tarjeta || '').toUpperCase(),
        nroOperacion,
        String(pago.cuentaCorrienteKey || pago.cuentacorriente_key || ''),
        String(pago.entidadFinancieraKey || pago.entidadfinanciera_key || ''),
        normalizarFechaPersistidaPago(pago.fechaDeposito || pago.fechdeposito),
    ].join('|');
};

const ACTUALIZAR_FACTURACION_PAGO_SQL = `
    UPDATE fg_facturacion
    SET condicion_pago = $2,
        medio_pago = CASE WHEN $3::boolean THEN NULL ELSE medio_pago END,
        fecha_vencimiento = $4,
        usuario_modificacion = $5,
        fecha_modificacion = CURRENT_TIMESTAMP
    WHERE id = $1
`;

const construirParametrosCondicionFacturacion = (facturacionId, periodoCredito, username) => [
    facturacionId,
    periodoCredito.condicionPago,
    periodoCredito.condicionPago === 'CREDITO',
    periodoCredito.fechaVencimientoCredito,
    username
];

const insertarPagosNuevosSinAlterarExistentes = async (client, ordenId, pagos, digitosHistoricos, confirmacion = null) => {
    const existentesResult = await client.query(
        `SELECT id, importe, estado, tipocontado_key, tarjeta_key, modalidad_tarjeta,
                nrooperacionbanco, nrooperaciontarjeta,
                COALESCE(cuenta_bancaria_key, cuentacorriente_key) AS cuentacorriente_key,
                COALESCE(entidad_bancaria_key_snapshot, entidadfinanciera_key) AS entidadfinanciera_key,
                to_char(fechdeposito, 'YYYY-MM-DD') AS fechdeposito
         FROM fg_pago WHERE orden_pago_id = $1 ORDER BY id FOR UPDATE`,
        [ordenId]
    );
    const activos = existentesResult.rows.filter((pago) => pago.estado === 'CAN');
    const efectivosPersistidos = activos
        .filter((pago) => String(pago.tipocontado_key || '').toLowerCase() === 'efectivo')
        .reduce((total, pago) => total + Number(pago.importe || 0), 0);
    const efectivoSolicitado = pagos
        .filter((pago) => String(pago.tipo || '').toLowerCase() === 'efectivo')
        .reduce((total, pago) => total + Number(pago.importe || 0), 0);
    if (efectivosPersistidos > 0 && (redondear(efectivoSolicitado - efectivosPersistidos) < 0
        || (!confirmacion && Math.abs(redondear(efectivosPersistidos) - redondear(efectivoSolicitado)) > 0.009))) {
        throw new Error('PAGOS_EXISTENTES_NO_MODIFICABLES');
    }
    const solicitadosPorFirma = new Map();
    pagos.filter((pago) => String(pago.tipo || '').toLowerCase() !== 'efectivo').forEach((pago) => {
        const firma = firmaPagoCompleto(pago);
        const cantidad = solicitadosPorFirma.get(firma) || 0;
        solicitadosPorFirma.set(firma, cantidad + 1);
    });

    for (const pago of activos.filter((item) => String(item.tipocontado_key || '').toLowerCase() !== 'efectivo')) {
        const firma = firmaPagoCompleto(pago);
        const cantidad = solicitadosPorFirma.get(firma) || 0;
        if (cantidad === 0) throw new Error('PAGOS_EXISTENTES_NO_MODIFICABLES');
        solicitadosPorFirma.set(firma, cantidad - 1);
    }

    const porFirmaSolicitada = new Map();
    pagos.filter((pago) => String(pago.tipo || '').toLowerCase() !== 'efectivo').forEach((pago) => {
        const firma = firmaPagoCompleto(pago);
        const restantes = solicitadosPorFirma.get(firma) || 0;
        if (restantes <= 0) return;
        solicitadosPorFirma.set(firma, restantes - 1);
        const grupo = porFirmaSolicitada.get(firma) || [];
        grupo.push(pago);
        porFirmaSolicitada.set(firma, grupo);
    });

    // El efectivo se agrupa por importe y no entra en las firmas de tarjeta/banco.
    // Persistirlo sólo si aún no existe: el reintento conserva la fila original.
    const adicionalEfectivo = redondear(efectivoSolicitado - efectivosPersistidos);
    const efectivoNuevo = adicionalEfectivo > 0 ? [{ tipo: 'efectivo', importe: adicionalEfectivo }] : [];
    const nuevos = [...efectivoNuevo, ...[...porFirmaSolicitada.values()].flat()];
    for (const pago of nuevos) {
        const cuenta = pago.tipo === 'banco'
            ? await validarCuentaFaregas(client, pago.cuentaCorrienteKey, pago.entidadFinancieraKey)
            : null;
        const base = redondear(pago.importe / 1.18);
        const igv = redondear(pago.importe - base);
        const insertado = await client.query(`
            INSERT INTO fg_pago (
                baseimponible, digitotarjeta, estado, fechacreacion, fechdeposito,
                igv, importe, nrooperacionbanco, nrooperaciontarjeta, sendedtooffisis,
                orden_pago_id, cuenta_bancaria_key, entidad_bancaria_key_snapshot, moneda_key,
                tarjeta_key, tipocontado_key, modalidad_tarjeta, entidad_bancaria_nombre_snapshot
            ) VALUES (
                $1, $2, 'CAN', CURRENT_TIMESTAMP, $3, $4, $5, $6, $7, false,
                $8, $9, $10, 'sol', $11, $12, $13, $14
            ) RETURNING id
        `, [
            base,
            pago.tipo === 'tarjeta' ? tomarDigitosHistoricos(digitosHistoricos, pago) : null,
            pago.tipo === 'banco' ? pago.fechaDeposito : null,
            igv,
            pago.importe,
            pago.tipo === 'banco' ? String(pago.nroOperacion).trim() : null,
            pago.tipo === 'tarjeta' ? String(pago.nroOperacion).trim() : null,
            ordenId,
            cuenta?.key ?? null,
            cuenta?.entidad_key ?? null,
            pago.tipo === 'tarjeta' ? pago.tarjetaKey : null,
            pago.tipo,
            pago.tipo === 'tarjeta' ? pago.modalidadTarjeta : null,
            cuenta?.entidad_nombre ?? null
        ]);
        if (confirmacion) {
            await registrarConfirmacion(client, insertado.rows[0].id, confirmacion.plantaKey,
                pago.importe, confirmacion.username, confirmacion.origen, pago.tipo === 'banco' ? pago.fechaDeposito : null);
        }
    }
};

exports.guardarPagosOperacion = async (operacionId, data, userContext, transaccion = null) => {
    const client = transaccion || await db.connect();
    try {
        if (!transaccion) await client.query('BEGIN');

        const operacionResult = await client.query('SELECT * FROM fg_operacion_comercial WHERE id = $1 FOR UPDATE', [operacionId]);
        if (!operacionResult.rowCount) throw new Error('OPERACION_NOT_FOUND');
        const operacion = operacionResult.rows[0];
        if (!transaccion && operacion.planta_key) {
            const acceso = await faregasAuthService.validarAccesoPlanta(
                userContext?.username,
                userContext?.perfil_id,
                operacion.planta_key
            );
            if (!acceso) throw new Error('PLANTA_NO_AUTORIZADA');
        }

        if (!['BORRADOR', 'PENDIENTE_PAGO'].includes(operacion.estado)) throw new Error('OPERACION_NO_EDITABLE');

        const importeSolicitado = redondear(data.importeTotal);
        if (!Number.isFinite(importeSolicitado) || importeSolicitado < 0) throw new Error('IMPORTE_TOTAL_INVALIDO');

        if (Math.abs(Number(operacion.importe_total) - importeSolicitado) > 0.009) throw new Error('IMPORTE_NO_COINCIDE');

        const pagos = normalizarPagos(data.pagos);
        if (pagos.length && data.recepcionConfirmada !== true) throw errorCaja('COBRO_REQUIERE_CONFIRMACION');
        const periodoCredito = normalizarPeriodoCredito(data);
        validarCreditoSinPagos(periodoCredito, pagos);
        for (const pago of pagos) await validarReferenciaPago(client, pago);

        let ordenResult = await client.query(
            'SELECT * FROM fg_orden_pago WHERE operacion_id = $1 FOR UPDATE',
            [operacionId]
        );
        let orden;
        if (ordenResult.rowCount === 0) {
            const base = redondear(importeSolicitado / 1.18);
            const igv = redondear(importeSolicitado - base);
            ordenResult = await client.query(`
                INSERT INTO fg_orden_pago (
                    operacion_id, importe_total, baseimponible, igv, importe_pagado,
                    saldo_pendiente, moneda_key, formapago_key, estado, usuariocreacion_username
                ) VALUES ($1, $2, $3, $4, 0, $2, 'sol', 'contado', 'PENDIENTE', $5)
                RETURNING *
            `, [operacionId, importeSolicitado, base, igv, userContext.username]);
            orden = ordenResult.rows[0];
        } else {
            orden = ordenResult.rows[0];
        }

        if (periodoCredito.condicionPago === 'CREDITO') {
            const pagosPersistidos = await client.query(
                "SELECT id FROM fg_pago WHERE orden_pago_id = $1 AND estado = 'CAN' FOR UPDATE",
                [orden.id]
            );
            validarCreditoSinPagos(periodoCredito, pagos, pagosPersistidos.rowCount);
            const descuentoPersistido = await client.query(
                `SELECT 1 FROM fg_descuentocomprobante
                 WHERE certificado_id = (SELECT certificado_id FROM fg_orden_pago WHERE id = $1)
                   AND estado IN ('RESERVADO', 'APLICADO') LIMIT 1`,
                [orden.id]
            );
            if (descuentoPersistido.rowCount > 0) throw new Error('CREDITO_NO_ADMITE_DESCUENTOS');
        }

        const totalPagado = redondear(pagos.reduce((total, pago) => total + pago.importe, 0));
        if (totalPagado - Number(orden.importe_total) > 0.009) throw new Error('PAGO_EXCEDE_TOTAL');

        const digitosHistoricos = await obtenerDigitosHistoricos(client, orden.id);
        await insertarPagosNuevosSinAlterarExistentes(client, orden.id, pagos, digitosHistoricos, {
            plantaKey: operacion.planta_key, username: userContext.username, origen: 'OPERACION'
        });

        const saldo = redondear(Number(orden.importe_total) - totalPagado);
        const estado = saldo === 0 ? 'PAGADO' : 'PENDIENTE';
        const ordenActualizada = await client.query(`
            UPDATE fg_orden_pago
            SET importe_pagado = $2, saldo_pendiente = $3, estado = $4,
                formapago_key = $5, fecha_inicio_credito = $6,
                fecha_vencimiento_credito = $7,
                fechmodi = CURRENT_TIMESTAMP, usuariomodi_username = $8
            WHERE id = $1
            RETURNING *
        `, [
            orden.id, totalPagado, saldo, estado,
            periodoCredito.condicionPago === 'CREDITO' ? 'credito' : 'contado',
            periodoCredito.fechaInicioCredito, periodoCredito.fechaVencimientoCredito,
            userContext.username
        ]);

        await client.query(`
            UPDATE fg_operacion_comercial
            SET estado = $2, usuario_modificacion = $3, fecha_modificacion = CURRENT_TIMESTAMP
            WHERE id = $1
        `, [operacionId, estado === 'PAGADO' ? 'PAGADO' : 'PENDIENTE_PAGO', userContext.username]);

        const pagosGuardados = await exports.listarPagosPorOrden(orden.id, client);
        if (!transaccion) await client.query('COMMIT');
        return { orden: ordenActualizada.rows[0], pagos: pagosGuardados };
    } catch (error) {
        if (!transaccion) await client.query('ROLLBACK');
        throw error;
    } finally {
        if (!transaccion) client.release();
    }
};

const obtenerResumenComercial = async (queryable, certificado) => {
    const descuento = await descuentosService.obtenerResumenDescuentoCertificado(queryable, certificado);
    const precioCertificado = certificado.precio_certificado === null || certificado.precio_certificado === undefined
        ? Number(descuento.tarifaOriginal || 0)
        : Number(certificado.precio_certificado);
    const descuentoCertificado = redondear(Math.max(0, precioCertificado - Number(descuento.totalFinal || 0)));
    const certificadoNeto = redondear(precioCertificado - descuentoCertificado);
    const precioChip = certificado.producto_chip_id ? redondear(certificado.precio_chip || 0) : 0;
    return {
        precioCertificado: redondear(precioCertificado),
        descuentoCertificado,
        certificadoNeto,
        requiereChip: Boolean(certificado.producto_chip_id),
        productoChipId: certificado.producto_chip_id ? Number(certificado.producto_chip_id) : null,
        precioChip,
        importeTotal: redondear(certificadoNeto + precioChip)
    };
};

const serializarPreparacion = pagos => normalizarPagos(pagos).map(pago => ({
    tipo: pago.tipo,
    importe: pago.importe,
    tarjetaKey: String(pago.tarjetaKey || '').slice(0, 20),
    modalidadTarjeta: pago.modalidadTarjeta || null,
    nroOperacion: String(pago.nroOperacion || '').slice(0, 75),
    cuentaCorrienteKey: String(pago.cuentaCorrienteKey || '').slice(0, 20),
    entidadFinancieraKey: String(pago.entidadFinancieraKey || '').slice(0, 20),
    fechaDeposito: String(pago.fechaDeposito || '').slice(0, 10)
}));

async function validarVersionCobros(client, certificadoId, esperados) {
    if (!Array.isArray(esperados) || esperados.some(id => !/^[1-9]\d{0,18}$/.test(String(id)))) {
        throw errorCaja('COBRO_CONFIRMACION_INVALIDA', 400);
    }
    const actuales = await client.query(`
        SELECT p.id FROM fg_pago p JOIN fg_orden_pago o ON o.id = p.orden_pago_id
        WHERE o.certificado_id = $1 AND p.estado = 'CAN'
    `, [certificadoId]);
    if (JSON.stringify(actuales.rows.map(x => String(x.id)).sort()) !== JSON.stringify(esperados.map(String).sort())) {
        throw errorCaja('COBRO_ESTADO_DESACTUALIZADO');
    }
}

/**
 * El cupo se asegura junto con el cobro. Un medio externo (tarjeta, billetera o banco) puede haber recibido
 * ya el dinero: en ese caso, y solo si el usuario lo confirma, el pago se registra y el cupo queda pendiente.
 */
const reservarCorrelativo = async (client, certificadoId, { pagos, confirmacion, data, username }) => {
    const dineroExterno = Boolean(confirmacion) && pagos.some(pago => pago.tipo !== 'efectivo');
    try {
        await kardexService.reservar(client, certificadoId, {
            usuario: username,
            origen: confirmacion ? 'COBRO' : (data.condicionPago === 'CREDITO' ? 'CREDITO' : 'CORTESIA'),
            permitirPendiente: dineroExterno && data.registrarSinCupo === true
        });
    } catch (error) {
        if (error.code === 'CUPO_NO_DISPONIBLE') error.detalles.permiteRegistrarSinCupo = dineroExterno;
        throw error;
    }
};

exports.guardarPagos = async (certificadoId, data, userContext, confirmacion = false) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const certificado = await obtenerCertificado(client, certificadoId, userContext, true);
        if (!confirmacion && certificado.estado !== 'BORRADOR') throw new Error('CERTIFICADO_NO_EDITABLE');

        const importeSolicitado = redondear(data.importeTotal);
        if (!Number.isFinite(importeSolicitado) || importeSolicitado < 0) throw new Error('IMPORTE_TOTAL_INVALIDO');
        const pagos = normalizarPagos(data.pagos);
        const periodoCredito = normalizarPeriodoCredito(data);
        validarCreditoSinPagos(periodoCredito, pagos);
        const datosPreparados = {
            ...periodoCredito,
            pagos: serializarPreparacion(Array.isArray(data.pagosPreparados) ? data.pagosPreparados : data.pagos)
        };

        let huella;
        if (confirmacion) {
            if (data.recepcionConfirmada !== true || !pagos.length
                || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(data.idempotencia || ''))
                || !Array.isArray(data.pagosConfirmadosIds)
                || data.pagosConfirmadosIds.some(id => !/^[1-9]\d{0,18}$/.test(String(id)))) {
                throw errorCaja('COBRO_CONFIRMACION_INVALIDA', 400);
            }
            huella = createHash('sha256').update(JSON.stringify({
                importeSolicitado, periodoCredito, tipoComprobante: data.tipoComprobante || null,
                pagos: serializarPreparacion(pagos), anteriores: data.pagosConfirmadosIds.map(String).sort()
            })).digest('hex');
            const previa = await client.query(
                'SELECT huella, usuario FROM fg_pago_confirmacion_solicitud WHERE certificado_id=$1 AND id=$2',
                [certificadoId, data.idempotencia]
            );
            if (previa.rowCount) {
                if (previa.rows[0].huella !== huella || previa.rows[0].usuario !== userContext.username) {
                    throw errorCaja('COBRO_IDEMPOTENCIA_CONFLICTO');
                }
                const resultado = await consultarPagosCertificado(client, certificado);
                await client.query('COMMIT');
                return resultado;
            }
            if (certificado.estado !== 'BORRADOR') throw new Error('CERTIFICADO_NO_EDITABLE');
            await validarVersionCobros(client, certificadoId, data.pagosConfirmadosIds);
        } else if (data.soloPreparacion === true || pagos.length || datosPreparados.pagos.length) {
            const tarjetasPreparadas = new Set([...pagos, ...datosPreparados.pagos]
                .filter(pago => pago.tipo === 'tarjeta' && pago.tarjetaKey)
                .map(pago => String(pago.tarjetaKey)));
            if (tarjetasPreparadas.size) {
                for (const key of tarjetasPreparadas) exigirMedioPagoVigente({ key });
                const catalogo = await client.query(
                    'SELECT key, nombre FROM tarjeta WHERE key::text = ANY($1::text[])', [[...tarjetasPreparadas]]
                );
                for (const medio of catalogo.rows) exigirMedioPagoVigente(medio);
            }
            if (data.soloPreparacion === true || data.pagosConfirmadosIds !== undefined) {
                await validarVersionCobros(client, certificadoId, data.pagosConfirmadosIds);
            }
            await client.query(`
                INSERT INTO fg_pago_preparacion(certificado_id,datos,actualizado_por)
                VALUES ($1,$2::jsonb,$3)
                ON CONFLICT (certificado_id) DO UPDATE SET datos=EXCLUDED.datos,
                    actualizado_por=EXCLUDED.actualizado_por, actualizado_en=clock_timestamp()
            `, [certificadoId, JSON.stringify(datosPreparados), userContext.username]);
            const resultado = await consultarPagosCertificado(client, certificado);
            await client.query('COMMIT');
            return resultado;
        }

        // La cortesía debe existir como reserva persistida antes de validar el pago cero.
        const reservaDescuento = await client.query(`
            SELECT cmp.*,
                   COALESCE(
                       dc.codigo,
                       CASE WHEN d.id = 17 OR UPPER(BTRIM(d.codigo)) = 'D_CONVENIO_A88137BB742F4157' OR EXISTS (
                           SELECT 1
                           FROM fg_descuentocliente dcp
                           WHERE dcp.descuento_id = d.id
                             AND UPPER(BTRIM(dcp.codigo)) IN ('CORTESIA_FAREGAS', 'DESCUENTO_TALLER')
                       ) THEN 'CORTESIA_FAREGAS' END,
                       d.codigo
                   ) AS codigo_autorizacion,
                   d.nombre AS descuento_nombre
            FROM fg_descuentocomprobante cmp
            LEFT JOIN fg_descuentocliente dc ON dc.id = cmp.descuento_cliente_id
            LEFT JOIN fg_descuento d ON d.id = COALESCE(cmp.descuento_id, dc.descuento_id)
            WHERE cmp.certificado_id = $1 AND cmp.estado IN ('RESERVADO', 'APLICADO')
            ORDER BY cmp.id DESC LIMIT 1
        `, [certificadoId]);
        const reserva = reservaDescuento.rows[0] || null;
        if (periodoCredito.condicionPago === 'CREDITO' && reserva) {
            throw new Error('CREDITO_NO_ADMITE_DESCUENTOS');
        }
        // La reserva puede autorizar la cortesía directamente por descuento_id.
        // No se inventa un código de cliente ni se ocultan errores SQL dentro de BEGIN.
        const esCortesia = esGratuidadTallerAutorizada({ reserva });

        if (esCortesia) {
            if (pagos.length > 0) throw new Error('CORTESIA_NO_ADMITE_PAGOS');
            if (periodoCredito.condicionPago === 'CREDITO') throw new Error('CORTESIA_NO_ADMITE_CREDITO');
            if (importeSolicitado !== 0) throw new Error('CORTESIA_IMPORTE_DEBE_SER_CERO');
        } else if (importeSolicitado === 0) {
            throw new Error('OPERACION_CERO_REQUIERE_AUTORIZACION_GRATUITA');
        }

        for (const pago of pagos) await validarReferenciaPago(client, pago);

        let ordenResult = await client.query(
            'SELECT * FROM fg_orden_pago WHERE certificado_id = $1 FOR UPDATE',
            [certificadoId]
        );
        let orden;
        if (ordenResult.rowCount === 0) {
            // INTEGRACION DESCUENTOS: Obtenemos el resumen del descuento, que nos da el importeFinal
            const resumenComercial = await obtenerResumenComercial(client, certificado);

            if (!resumenComercial.precioCertificado && !certificado.tarifa_codigo) {
                throw new Error('TARIFA_REQUERIDA');
            }

            const tarifaConfigurada = resumenComercial.importeTotal;

            if (Math.abs(tarifaConfigurada - importeSolicitado) > 0.009) throw new Error('TARIFA_NO_COINCIDE');
            const base = redondear(importeSolicitado / 1.18);
            const igv = redondear(importeSolicitado - base);
            const estadoInicial = esCortesia ? 'PAGADO' : 'PENDIENTE';
            const saldoInicial = esCortesia ? 0 : importeSolicitado;
            ordenResult = await client.query(`
                INSERT INTO fg_orden_pago (
                    certificado_id, importe_total, baseimponible, igv, importe_pagado,
                    saldo_pendiente, moneda_key, formapago_key, estado, usuariocreacion_username
                ) VALUES ($1, $2, $3, $4, 0, $5, 'sol', 'contado', $6, $7)
                RETURNING *
            `, [certificadoId, importeSolicitado, base, igv, saldoInicial, estadoInicial, userContext.username]);
            orden = ordenResult.rows[0];
        } else {
            orden = ordenResult.rows[0];
            if (Math.abs(Number(orden.importe_total) - importeSolicitado) > 0.009) {
                throw new Error('IMPORTE_ORDEN_NO_MODIFICABLE');
            }
        }

        if (periodoCredito.condicionPago === 'CREDITO') {
            const pagosPersistidos = await client.query(
                "SELECT id FROM fg_pago WHERE orden_pago_id = $1 AND estado = 'CAN' FOR UPDATE",
                [orden.id]
            );
            validarCreditoSinPagos(periodoCredito, pagos, pagosPersistidos.rowCount);
        }

        const operacionId = await asegurarOperacionComercial(client, certificado, orden, userContext.username);

        await client.query(`UPDATE fg_descuentocomprobante
            SET orden_pago_id=$2,
                reservado_hasta=GREATEST(reservado_hasta, CURRENT_TIMESTAMP + INTERVAL '30 days'),
                usuario_modificacion=$3, fecha_modificacion=CURRENT_TIMESTAMP
            WHERE certificado_id=$1 AND estado='RESERVADO'`,
            [certificadoId, orden.id, userContext.username]);

        // Evaluación de SPOT Detracciones para cobro ordinario en caja
        let tipoComprobante = String(data.tipoComprobante || '').toUpperCase().trim();
        if (!tipoComprobante) {
            const rFac = await client.query('SELECT tipo_comprobante FROM fg_facturacion WHERE certificado_id = $1 LIMIT 1', [certificadoId]);
            if (rFac.rowCount > 0 && rFac.rows[0].tipo_comprobante) {
                tipoComprobante = String(rFac.rows[0].tipo_comprobante).toUpperCase().trim();
            }
        }
        const { evaluarDetraccion } = require('./faregas-detracciones.service');
        const tarifaSpot = certificado.tarifa_codigo
            ? await tarifasService.obtenerTarifaOperativaPorCodigo(certificado.planta_key, certificado.tarifa_codigo, client)
            : null;
        const lineasSpotResult = await client.query(`
            SELECT od.tipo_item, to_jsonb(pf)->>'naturaleza_spot' AS naturaleza_spot, pf.sujeto_detraccion, pf.detraccion_codigo, pf.detraccion_porcentaje
            FROM fg_operacion_detalle od
            LEFT JOIN fg_producto_facturacion pf ON pf.id = od.producto_facturacion_id
            WHERE od.operacion_id = $1
            ORDER BY od.orden, od.id
        `, [operacionId]);
        const lineasSpot = lineasSpotResult.rows.map(row => ({
            tipo_item: String(row.tipo_item || '').toUpperCase(),
            productoSpot: resolverClasificacion(row, String(row.tipo_item || '').toUpperCase() === 'SERVICIO' && tarifaSpot ? { sujeto_detraccion: tarifaSpot.spot_sujeto, detraccion_codigo: tarifaSpot.spot_codigo, detraccion_porcentaje: tarifaSpot.spot_porcentaje } : {})
        }));
        const esVentaSoloProductos = lineasSpot.length > 0
            && lineasSpot.every(item => item.tipo_item === 'PRODUCTO');
        const hayConceptosMixtos = lineasSpot.some(item => item.tipo_item === 'PRODUCTO')
            && lineasSpot.some(item => item.tipo_item === 'SERVICIO');
        const evaluacionSpot = evaluarDetraccion({
            tipoComprobante,
            importeTotal: Number(orden.importe_total),
            moneda: 'PEN',
            items: lineasSpot,
            servicio: !esVentaSoloProductos && tarifaSpot ? {
                sujeto_detraccion: tarifaSpot.spot_sujeto,
                detraccion_codigo: tarifaSpot.spot_codigo,
                detraccion_porcentaje: tarifaSpot.spot_porcentaje,
                tipo_flujo: tarifaSpot.tipo_flujo,
                familia: tarifaSpot.categoria_codigo
            } : null,
            esGratuito: esCortesia
        });
        if (evaluacionSpot.requiereRevision) {
            const errorSpot = new Error(evaluacionSpot.motivoExclusion === 'CONCEPTOS_MIXTOS_REQUIEREN_REVISION'
                ? 'La operación combina productos y servicios; revise las bases SPOT antes de registrar pagos.'
                : 'La clasificación SPOT no está verificada; revise el catálogo fiscal antes de registrar pagos.');
            errorSpot.code = evaluacionSpot.motivoExclusion;
            errorSpot.statusCode = 409;
            throw errorSpot;
        }
        const esCredito = periodoCredito.condicionPago === 'CREDITO';
        const totalExigibleCaja = esCortesia
            ? 0
            : (esCredito && evaluacionSpot.sujeto ? evaluacionSpot.neto : Number(orden.importe_total));

        const totalPagado = redondear(pagos.reduce((total, pago) => total + pago.importe, 0));
        if (totalPagado - totalExigibleCaja > 0.009) throw new Error('PAGO_EXCEDE_TOTAL');

        const digitosHistoricos = await obtenerDigitosHistoricos(client, orden.id);
        await insertarPagosNuevosSinAlterarExistentes(client, orden.id, pagos, digitosHistoricos, confirmacion ? {
            plantaKey: certificado.planta_key, username: userContext.username, origen: 'CERTIFICADO'
        } : null);

        const saldo = esCortesia ? 0 : redondear(Math.max(0, totalExigibleCaja - totalPagado));
        const estado = esCortesia || saldo === 0 ? 'PAGADO' : 'PENDIENTE';
        const ordenActualizada = await client.query(`
            UPDATE fg_orden_pago
            SET importe_pagado = $2, saldo_pendiente = $3, estado = $4,
                formapago_key = $5, fecha_inicio_credito = $6,
                fecha_vencimiento_credito = $7,
                fechmodi = CURRENT_TIMESTAMP, usuariomodi_username = $8
            WHERE id = $1
            RETURNING *
        `, [
            orden.id, totalPagado, saldo, estado,
            periodoCredito.condicionPago === 'CREDITO' ? 'credito' : 'contado',
            periodoCredito.fechaInicioCredito, periodoCredito.fechaVencimientoCredito,
            userContext.username
        ]);
        const facturacionBorrador = await client.query(
            "SELECT id FROM fg_facturacion WHERE certificado_id = $1 AND estado = 'BORRADOR' FOR UPDATE",
            [certificadoId]
        );
        if (facturacionBorrador.rowCount > 0) {
            const facturacionId = facturacionBorrador.rows[0].id;
            if (periodoCredito.condicionPago === 'CONTADO') {
                // El frontend sólo envía CONTADO tras confirmar el descarte del
                // plan. No se crean cobros: únicamente se elimina el plan draft.
                await client.query('DELETE FROM fg_facturacion_cuota WHERE facturacion_id = $1', [facturacionId]);
            }
            await client.query(
                ACTUALIZAR_FACTURACION_PAGO_SQL,
                construirParametrosCondicionFacturacion(facturacionId, periodoCredito, userContext.username)
            );
        }
        await client.query(`
            UPDATE fg_operacion_comercial
            SET estado = $2, usuario_modificacion = $3, fecha_modificacion = CURRENT_TIMESTAMP
            WHERE id = $1
        `, [operacionId, estado === 'PAGADO' ? 'PAGADO' : 'PENDIENTE_PAGO', userContext.username]);

        // INTEGRACION DESCUENTOS: Consumir el descuento
        if (estado === 'PAGADO') {
            await descuentosService.consumirDescuentoSiExiste(client, certificadoId, orden.id, userContext);
        }

        const pagosGuardados = await exports.listarPagosPorOrden(orden.id, client);
        const resumenComercial = await obtenerResumenComercial(client, certificado);
        await client.query('DELETE FROM fg_pago_preparacion WHERE certificado_id=$1', [certificadoId]);
        if (confirmacion || esCredito || esCortesia) {
            await reservarCorrelativo(client, certificadoId, { pagos, confirmacion, data, username: userContext.username });
        }
        if (confirmacion) {
            await client.query(`
                INSERT INTO fg_pago_confirmacion_solicitud(certificado_id,id,huella,usuario) VALUES ($1,$2,$3,$4)
            `, [certificadoId, data.idempotencia, huella, userContext.username]);
        }
        await client.query('COMMIT');
        return {
            orden: ordenActualizada.rows[0],
            pagos: pagosGuardados,
            resumenComercial
        };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
};

exports.listarPagosPorOrden = async (ordenId, queryable = db) => {
    const result = await queryable.query(`
        SELECT id, importe, baseimponible, igv, estado, fechacreacion, fechdeposito,
               tipocontado_key AS "tipoContadoKey", tarjeta_key AS "tarjetaKey",
               modalidad_tarjeta AS "modalidadTarjeta",
               nrooperacionbanco AS "nroOperacionBanco",
               nrooperaciontarjeta AS "nroOperacionTarjeta",
               digitotarjeta AS "digitosTarjeta",
               COALESCE(cuenta_bancaria_key, cuentacorriente_key) AS "cuentaCorrienteKey",
               COALESCE(entidad_bancaria_key_snapshot, entidadfinanciera_key) AS "entidadFinancieraKey",
               moneda_key AS "monedaKey", sendedtooffisis AS "enviadoOfisis"
        FROM fg_pago WHERE orden_pago_id = $1 ORDER BY id
    `, [ordenId]);
    return result.rows;
};

exports.obtenerPagosOperacion = async (operacionId, userContext) => {
    const operacionResult = await db.query('SELECT * FROM fg_operacion_comercial WHERE id = $1', [operacionId]);
    if (!operacionResult.rowCount) throw new Error('OPERACION_NOT_FOUND');
    const operacion = operacionResult.rows[0];
    if (operacion.planta_key) {
        const acceso = await faregasAuthService.validarAccesoPlanta(
            userContext?.username,
            userContext?.perfil_id,
            operacion.planta_key
        );
        if (!acceso) throw new Error('PLANTA_NO_AUTORIZADA');
    }

    const ordenResult = await db.query('SELECT * FROM fg_orden_pago WHERE operacion_id = $1', [operacionId]);
    if (ordenResult.rowCount === 0) {
        return { orden: null, pagos: [], importeTotal: Number(operacionResult.rows[0].importe_total) };
    }
    const orden = ordenResult.rows[0];
    return { orden, pagos: await exports.listarPagosPorOrden(orden.id), importeTotal: Number(orden.importe_total) };
};

const consultarPagosCertificado = async (queryable, certificado) => {
    const ordenResult = await queryable.query('SELECT * FROM fg_orden_pago WHERE certificado_id = $1', [certificado.id]);
    const preparacion = (await queryable.query('SELECT datos FROM fg_pago_preparacion WHERE certificado_id=$1', [certificado.id])).rows[0]?.datos;
    if (ordenResult.rowCount === 0) {
        const resumenComercial = await obtenerResumenComercial(queryable, certificado);
        return {
            orden: null,
            pagos: [],
            pagosPreparados: preparacion?.pagos || [],
            importeTotal: resumenComercial.precioCertificado || certificado.tarifa_codigo
                ? resumenComercial.importeTotal
                : null,
            condicionPago: 'CONTADO',
            fechaInicioCredito: null,
            fechaVencimientoCredito: null,
            resumenComercial
        };
    }
    const orden = ordenResult.rows[0];
    return {
        orden,
        pagos: await exports.listarPagosPorOrden(orden.id, queryable),
        pagosPreparados: preparacion?.pagos || [],
        importeTotal: Number(orden.importe_total),
        condicionPago: String(orden.formapago_key || '').toLowerCase() === 'credito' ? 'CREDITO' : 'CONTADO',
        fechaInicioCredito: orden.fecha_inicio_credito || null,
        fechaVencimientoCredito: orden.fecha_vencimiento_credito || null,
        resumenComercial: await obtenerResumenComercial(queryable, certificado)
    };
};

exports.revertirCobroBorrador = async (certificadoId, pagoId, data, userContext) => {
    const motivo = typeof data?.motivo === 'string' ? data.motivo.trim() : '';
    if (!/^[1-9]\d{0,18}$/.test(String(pagoId)) || !motivo || motivo.length > 500 || data?.confirmado !== true) {
        throw errorCaja('CORRECCION_PAGO_DATOS_INVALIDOS', 400);
    }
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const certificado = await obtenerCertificado(client, certificadoId, userContext, true);
        if (certificado.estado !== 'BORRADOR') throw errorCaja('CERTIFICADO_NO_EDITABLE');
        if (certificado.numero_certificado) throw errorCaja('CORRECCION_COMPROBANTE_PROTEGIDO');
        const { rowCount: tienePermiso } = await client.query(`
            SELECT 1 FROM fg_usuario u
            JOIN fg_perfil_permiso pp ON pp.perfil_clave=u.perfil_id
            JOIN fg_permiso p ON p.clave=pp.permiso_clave AND p.activo
            WHERE u.username=$1 AND u.estado AND p.clave=$2
        `, [userContext.username, PERMISO_DEVOLVER]);
        if (!tienePermiso || String(userContext.planta_key) !== String(certificado.planta_key)) {
            throw errorCaja('CORRECCION_PAGO_NO_AUTORIZADA', 403);
        }
        const { rows: [orden] } = await client.query(
            'SELECT * FROM fg_orden_pago WHERE certificado_id=$1 FOR UPDATE', [certificadoId]
        );
        if (!orden || !['PENDIENTE', 'PAGADO'].includes(orden.estado) || orden.formapago_key !== 'contado') {
            throw errorCaja('CORRECCION_ORDEN_NO_ELEGIBLE');
        }
        // Mismo bloqueo de certificado y orden que la emisión. Cualquier
        // comprobante numerado o transición fiscal protege el cobro.
        const { rows: documentos } = await client.query(`
            SELECT estado, numero, nro_comprobante, aceptada_sunat
            FROM fg_facturacion WHERE certificado_id=$1 OR operacion_id=$2 FOR UPDATE
        `, [certificadoId, orden.operacion_id]);
        if (documentos.some(f => f.estado !== 'BORRADOR' || Number(f.numero) > 0 || f.nro_comprobante?.trim() || f.aceptada_sunat)) {
            throw errorCaja('CORRECCION_COMPROBANTE_PROTEGIDO');
        }
        const { rows: [pago] } = await client.query(`
            SELECT p.id, p.estado, p.importe, p.tipocontado_key, p.sendedtooffisis,
                   c.importe AS importe_confirmado, c.planta_key,
                   EXISTS (SELECT 1 FROM fg_pago_devolucion_detalle d WHERE d.pago_id=p.id) AS devuelto
            FROM fg_pago p JOIN fg_pago_confirmacion c ON c.pago_id=p.id
            WHERE p.id=$1 AND p.orden_pago_id=$2 FOR UPDATE OF p
        `, [pagoId, orden.id]);
        if (!pago || pago.planta_key !== certificado.planta_key || pago.devuelto || pago.sendedtooffisis) {
            throw errorCaja('CORRECCION_PAGO_NO_ELEGIBLE');
        }
        if (pago.estado !== 'REV') {
            const importe = Number(pago.importe);
            const antes = Number(orden.importe_pagado);
            if (pago.estado !== 'CAN' || !Number.isFinite(importe) || importe <= 0
                || redondear(pago.importe_confirmado) !== redondear(importe) || redondear(antes - importe) < 0) {
                throw errorCaja('CORRECCION_PAGO_NO_ELEGIBLE');
            }
            const { rows: [total] } = await client.query(
                "SELECT COALESCE(sum(importe),0) AS importe FROM fg_pago WHERE orden_pago_id=$1 AND estado='CAN'", [orden.id]
            );
            if (redondear(total.importe) !== redondear(antes)) throw errorCaja('CORRECCION_PAGO_NO_ELEGIBLE');
            const pagado = redondear(antes - importe);
            const saldo = redondear(Number(orden.saldo_pendiente) + importe);
            await client.query("UPDATE fg_pago SET estado='REV' WHERE id=$1", [pagoId]);
            await client.query(`
                UPDATE fg_orden_pago SET importe_pagado=$2, saldo_pendiente=$3, estado='PENDIENTE',
                    fechmodi=CURRENT_TIMESTAMP, usuariomodi_username=$4 WHERE id=$1
            `, [orden.id, pagado, saldo, userContext.username]);
            if (orden.operacion_id) {
                const actualizada = await client.query(`
                    UPDATE fg_operacion_comercial SET estado='PENDIENTE_PAGO', usuario_modificacion=$2,
                        fecha_modificacion=CURRENT_TIMESTAMP WHERE id=$1 AND estado IN ('PAGADO','PENDIENTE_PAGO')
                `, [orden.operacion_id, userContext.username]);
                if (actualizada.rowCount !== 1) throw errorCaja('CORRECCION_ORDEN_NO_ELEGIBLE');
            }
            await client.query(`
                INSERT INTO fg_auditoria_acceso (username,evento,exitoso,mensaje,planta_key,categoria,
                    entidad,entidad_id,certificado_id,modulo,resultado,datos)
                VALUES ($1,'PAGO_BORRADOR_REVERTIDO',TRUE,'Corrección de registro de cobro en borrador',$2,
                    'PAGO','fg_pago',$3,$4,'CERTIFICADOS','EXITO',$5::jsonb)
            `, [userContext.username, certificado.planta_key, pagoId, certificadoId,
                JSON.stringify({ motivo, ordenId: orden.id, importe, medio: pago.tipocontado_key, pagado, saldo })]);
        }
        await descuentosService.restaurarReservaSiOrdenPendiente(client, certificadoId, userContext);
        await kardexService.liberarSiCorresponde(client, certificadoId, 'COBRO_REVERTIDO', userContext.username);
        const resultado = await consultarPagosCertificado(client, certificado);
        await client.query('COMMIT');
        return resultado;
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
};

exports.obtenerPagos = async (certificadoId, userContext) => consultarPagosCertificado(
    db, await obtenerCertificado(db, certificadoId, userContext)
);

exports._private = {
    obtenerResumenComercial,
    asegurarOperacionComercial,
    validarReferenciaPago,
    normalizarPeriodoCredito,
    validarCreditoSinPagos,
    firmaPagoTarjeta,
    firmaPagoCompleto,
    insertarPagosNuevosSinAlterarExistentes,
    ACTUALIZAR_FACTURACION_PAGO_SQL,
    construirParametrosCondicionFacturacion
};

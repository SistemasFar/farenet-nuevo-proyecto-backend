const db = require('../../../config/database');
const authService = require('./faregas-auth.service');
const { validarCuotasContraTotal } = require('./faregas-facturacion.rules');
const clientesService = require('./faregas-clientes.service');
const { normalizarLoteScanner, esHojaInventarioRetirada } = require('./faregas-chips.rules');
const {
    redondear,
    normalizarPagos,
    exigirMedioPagoVigente
} = require('./faregas-pagos.rules');
const {
    validarSedeOperativaChips,
    validarProductoFiscalChip
} = require('./faregas-chips-fiscal.rules');
const inventarioCantidadService = require('./faregas-inventario-cantidad.service');
const hojasService = require('./faregas-hojas.service');
const { validarCuentaFaregas } = require('./faregas-cuenta-bancaria.service');
const { registrarConfirmacion, errorCaja } = require('./faregas-caja.service');
const { evaluarDetraccion } = require('./faregas-detracciones.service');
const { validarTelefonoVentaChips } = require('./faregas-telefono-venta-chips.rules');

const texto = (value) => String(value ?? '').trim();

const calcularBaseIgv = (importe) => {
    const base = redondear(Number(importe) / 1.18);
    return { base, igv: redondear(Number(importe) - base) };
};

const calcularResumenPagoVenta = ({ importeTotal, totalPagado, condicionPago, evaluacionSpot }) => {
    const totalExigible = evaluacionSpot?.sujeto ? evaluacionSpot.neto : importeTotal;
    if (totalPagado - totalExigible > 0.009) throw new Error('PAGO_EXCEDE_TOTAL');
    if (condicionPago === 'CONTADO' && totalExigible - totalPagado > 0.009) throw new Error('PAGO_INCOMPLETO');
    const saldoPendiente = redondear(Math.max(0, totalExigible - totalPagado));
    const importeAcreditado = redondear(totalPagado + (evaluacionSpot?.sujeto ? evaluacionSpot.monto : 0));
    return { totalExigible, saldoPendiente, importeAcreditado };
};

const construirDetalleChip = (chip, config) => {
    const calculo = calcularBaseIgv(config.precio);
    return {
        chipId: Number(chip.id),
        numeroChip: chip.numero_chip,
        productoFacturacionId: Number(config.producto_facturacion_id),
        codigoSku: config.codigo_sku,
        descripcion: config.descripcion,
        unidad: config.unidad,
        afectacionIgv: config.tipo_afectacion_igv,
        codigoSunat: config.codigo_clasificacion_sunat,
        precioUnitario: config.precio,
        valorUnitario: calculo.base,
        baseImponible: calculo.base,
        igv: calculo.igv,
        importeTotal: config.precio,
        productoSpot: {
            sujeto_detraccion: config.sujeto_detraccion ?? null,
            detraccion_codigo: config.detraccion_codigo || null,
            detraccion_porcentaje: config.detraccion_porcentaje == null ? null : Number(config.detraccion_porcentaje)
        }
    };
};

const validarTextoCliente = (data) => {
    const tipoDocumento = texto(data.tipoDocumentoCliente).toUpperCase();
    const numeroDocumento = texto(data.nroDocumento);
    const nombre = texto(data.nombreRazonSocial);
    const direccion = texto(data.direccion) || null;

    if (!tipoDocumento || !numeroDocumento || !nombre) {
        throw new Error('DATOS_CLIENTE_REQUERIDOS');
    }
    if (tipoDocumento.length > 20 || numeroDocumento.length > 20 || nombre.length > 250) {
        throw new Error('DATOS_CLIENTE_INVALIDOS');
    }
    if (direccion && direccion.length > 500) {
        throw new Error('DATOS_CLIENTE_INVALIDOS');
    }

    return { tipoDocumento, numeroDocumento, nombre, direccion };
};

const validarPago = async (client, pago) => {
    if (pago.tipo === 'tarjeta') {
        if (!pago.tarjetaKey || !pago.nroOperacion) throw new Error('DATOS_TARJETA_INCOMPLETOS');
        const tarjeta = await client.query('SELECT nombre FROM tarjeta WHERE key = $1', [pago.tarjetaKey]);
        if (!tarjeta.rowCount) throw new Error('TARJETA_NOT_FOUND');

        exigirMedioPagoVigente({ key: pago.tarjetaKey, nombre: tarjeta.rows[0].nombre });
        const nombre = String(tarjeta.rows[0].nombre || '').toUpperCase();
        const sinDigitos = ['YAPE', 'PLIN'].some((tipo) => nombre.includes(tipo));
        if (!sinDigitos && !/^\d{4}$/.test(String(pago.digitosTarjeta || ''))) {
            throw new Error('DIGITOS_TARJETA_INVALIDOS');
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
        return validarCuentaFaregas(client, pago.cuentaCorrienteKey, pago.entidadFinancieraKey);
    }
    return null;
};

const obtenerConfiguracionProducto = async (client, plantaKey, productoInventariableId) => {
    const result = await client.query(`
        SELECT pi.id, pi.codigo, pi.nombre, pi.tipo, pi.activo,
               pis.precio AS precio_legacy, pis.activo AS sede_activa,
               pis.stock_permitido, pis.venta_habilitada,
               pis.producto_facturacion_id,
               pf.codigo_sku, pf.descripcion, pf.unidad,
               pf.tipo_afectacion_igv, pf.codigo_clasificacion_sunat,
               pf.sujeto_detraccion, pf.detraccion_codigo, pf.detraccion_porcentaje,
               pf.activo AS fiscal_activo, pf.es_para_venta,
               pf.precio_unitario AS valor_unitario_fiscal,
               pf.precio_referencia AS precio_referencia
        FROM fg_producto_inventariable pi
        JOIN fg_producto_inventariable_sede pis
          ON pis.producto_inventariable_id = pi.id
         AND pis.planta_key = $2
         AND pis.activo = TRUE
        JOIN fg_planta p
          ON p.key = pis.planta_key
         AND p.activo = TRUE
        LEFT JOIN fg_producto_facturacion pf
          ON pf.id = pis.producto_facturacion_id
        WHERE pi.id = $1
          AND pi.activo = TRUE
        FOR UPDATE OF pis
    `, [productoInventariableId, plantaKey]);

    if (!result.rowCount) throw new Error('PRODUCTO_INVENTARIABLE_NO_CONFIGURADO_SEDE');

    const config = result.rows[0];
    if (esHojaInventarioRetirada(config)) throw new Error('PRODUCTO_INVENTARIO_RETIRADO');
    if (config.stock_permitido !== true) throw new Error('STOCK_CHIP_NO_PERMITIDO');
    if (config.venta_habilitada !== true) throw new Error('VENTA_CHIP_NO_HABILITADA');
    config.precio = validarProductoFiscalChip(config);
    return config;
};

const crearVentaDirecta = async (payload, userContext) => {
    const plantaKey = userContext?.planta_key;
    if (!plantaKey) throw new Error('PLANTA_REQUERIDA');
    const telefono = validarTelefonoVentaChips(payload.telefono);
    const tieneChips = Array.isArray(payload.chips) && payload.chips.length > 0;
    const tieneCantidad = payload.productoInventariableId != null || payload.cantidad != null;
    const tieneHojas = payload.hojas != null;
    if ([tieneChips, tieneCantidad, tieneHojas].filter(Boolean).length !== 1) throw new Error('MODO_VENTA_INVALIDO');

    let lote = null;
    if (tieneChips) {
        validarSedeOperativaChips(plantaKey);
        lote = normalizarLoteScanner(payload.chips);
        if (lote.errores.length > 0) throw new Error('CHIP_NUMERO_INVALIDO');
        if (lote.duplicados.length > 0) throw new Error('CHIP_DUPLICADO');
        if (lote.validos.length === 0) throw new Error('CHIPS_REQUERIDOS');
    } else if (tieneCantidad) {
        inventarioCantidadService.validarSedeProductoCantidad(plantaKey);
        inventarioCantidadService.normalizarCantidad(payload.cantidad);
    }

    const condicionPago = texto(payload.condicionPago || 'CONTADO').toUpperCase();
    if (!['CONTADO', 'CREDITO'].includes(condicionPago)) throw new Error('CONDICION_PAGO_INVALIDA');
    if (condicionPago === 'CREDITO') {
        const tipoComp = texto(payload.tipoComprobante).toUpperCase();
        if (tipoComp !== 'FACTURA') {
            throw new Error('CONDICION_PAGO_NO_DISPONIBLE');
        }
    }

    const cliente = validarTextoCliente(payload);
    if (!['', 'BOLETA', 'FACTURA'].includes(texto(payload.tipoComprobante).toUpperCase())) {
        throw new Error('TIPO_COMPROBANTE_INVALIDO');
    }

    if (!await authService.validarAccesoPlanta(userContext.username, userContext.perfil_id, plantaKey)) {
        throw new Error('PLANTA_NO_AUTORIZADA');
    }

    const pagos = normalizarPagos(payload.pagosAgregados || []);
    if (pagos.length && payload.recepcionConfirmada !== true) throw errorCaja('COBRO_REQUIERE_CONFIRMACION');
    if (condicionPago === 'CREDITO' && pagos.length) throw new Error('CREDITO_NO_ADMITE_PAGOS');
    const client = await db.connect();

    try {
        await client.query('BEGIN');

        let baseImponible = 0;
        let igv = 0;
        let importeTotal = 0;
        const detalles = [];
        let chips = [];
        let ventaCantidad = null;
        let ventaHojas = null;

        if (tieneChips) {
            const chipsResult = await client.query(`
                SELECT id, numero_chip, estado, planta_actual_key, producto_inventariable_id
                FROM fg_chip
                WHERE numero_chip = ANY($1::varchar[])
                ORDER BY numero_chip
                FOR UPDATE
            `, [lote.validos]);

            if (chipsResult.rowCount !== lote.validos.length) throw new Error('CHIP_NO_ENCONTRADO');
            const chipsPorNumero = new Map(chipsResult.rows.map((chip) => [chip.numero_chip, chip]));
            chips = lote.validos.map((numero) => {
                const chip = chipsPorNumero.get(numero);
                if (!chip) throw new Error('CHIP_NO_ENCONTRADO');
                if (chip.planta_actual_key !== plantaKey) throw new Error('CHIP_OTRA_SEDE');
                if (chip.estado !== 'DISPONIBLE') {
                    const error = new Error('CHIP_NO_DISPONIBLE');
                    error.detalles = { chip: chip.numero_chip, estado: chip.estado };
                    throw error;
                }
                return chip;
            });

            // La selección de un certificado bloquea esta misma fila de fg_chip.
            // Consultar la asociación después de adquirir el bloqueo evita vender
            // un chip que otro borrador seleccionó mientras esta venta esperaba.
            const asociados = await client.query(
                'SELECT chip_id FROM fg_certificado_chip WHERE chip_id = ANY($1::bigint[])',
                [chips.map(chip => chip.id)]
            );
            if (asociados.rowCount) throw new Error('CHIP_ASIGNADO_CERTIFICADO');

            const configuraciones = new Map();
            for (const chip of chips) {
                const productId = Number(chip.producto_inventariable_id);
                if (!configuraciones.has(productId)) {
                    const config = await obtenerConfiguracionProducto(client, plantaKey, productId);
                    if (config.tipo !== 'CHIP_SERIALIZADO') throw new Error('PRODUCTO_CONTROL_INVALIDO');
                    configuraciones.set(productId, config);
                }
            }

            for (const chip of chips) {
                const detalle = construirDetalleChip(chip, configuraciones.get(Number(chip.producto_inventariable_id)));
                detalles.push(detalle);
            }
        } else if (tieneHojas) {
            ventaHojas = await hojasService.prepararVentaEnTransaccion(client, { hojas: payload.hojas, plantaKey });
            detalles.push(...ventaHojas.detalles);
        } else {
            ventaCantidad = await inventarioCantidadService.prepararVentaEnTransaccion(client, {
                productoInventariableId: Number(payload.productoInventariableId),
                cantidad: payload.cantidad,
                plantaKey
            });
            detalles.push(ventaCantidad.detalle);
        }

        for (const detalle of detalles) {
            baseImponible = redondear(baseImponible + detalle.baseImponible);
            igv = redondear(igv + detalle.igv);
            importeTotal = redondear(importeTotal + detalle.importeTotal);
        }

        let evaluacionSpotProducto = null;
        if (texto(payload.tipoComprobante).toUpperCase() === 'FACTURA') {
            evaluacionSpotProducto = evaluarDetraccion({
                tipoComprobante: 'FACTURA',
                importeTotal,
                items: detalles.map(detalle => ({ tipo_item: 'PRODUCTO', productoSpot: detalle.productoSpot }))
            });
            if (evaluacionSpotProducto.requiereRevision) {
                const error = new Error(evaluacionSpotProducto.motivoExclusion);
                error.code = evaluacionSpotProducto.motivoExclusion;
                error.statusCode = 409;
                error.detalles = 'Configure y guarde la clasificación SPOT del producto en Configuración → Productos antes de confirmar esta factura.';
                throw error;
            }
        }

        const totalPagado = redondear(pagos.reduce((total, pago) => total + pago.importe, 0));
        const { saldoPendiente, importeAcreditado } = calcularResumenPagoVenta({
            importeTotal, totalPagado, condicionPago, evaluacionSpot: evaluacionSpotProducto
        });
        if (condicionPago === 'CREDITO' && saldoPendiente <= 0.009) {
            const err = new Error('VENTA_CREDITO_SIN_SALDO');
            err.code = 'VENTA_CREDITO_SIN_SALDO';
            throw err;
        }
        if (condicionPago === 'CREDITO' && !validarCuotasContraTotal(payload.cuotas, saldoPendiente)) {
            const error = new Error('CUOTAS_NO_COINCIDEN_CON_SALDO');
            error.detalles = { saldoPendiente };
            throw error;
        }
        const cuentasPorPago = new Map();
        for (const pago of pagos) cuentasPorPago.set(pago, await validarPago(client, pago));

        // La venta queda relacionada con el maestro fg_cliente: se reutiliza el
        // cliente si ya existe por (tipo_documento, nro_documento) y se crea si
        // no. Los snapshots de la derecha siguen guardando exactamente lo que el
        // operador escribió en esta venta, así que el histórico no se pierde
        // aunque el maestro se complete o se corrija después.
        const clienteMaestro = await clientesService.asegurarCliente({
            tipoDocumento: cliente.tipoDocumento,
            nroDocumento: cliente.numeroDocumento,
            nombreRazonSocial: cliente.nombre,
            direccion: cliente.direccion,
            correo: payload.email,
            telefono
        }, client);

        const estadoOrden = saldoPendiente > 0.009 ? 'PENDIENTE' : 'PAGADO';
        const estadoOperacion = estadoOrden === 'PENDIENTE' ? 'PENDIENTE_PAGO' : 'PAGADO';
        // El esquema canónico no tiene columna de origen; la relación detalle-chip
        // identifica esta venta sin inventar un tipo o valor no persistido.
        const operacionResult = await client.query(`
            INSERT INTO fg_operacion_comercial (
                planta_key, cliente_id, tipo_documento_cliente_snapshot,
                documento_cliente_snapshot, nombre_cliente_snapshot,
                direccion_cliente_snapshot, moneda_key, base_imponible, igv,
                importe_total, estado, usuario_creacion
            ) VALUES ($1, $2, $3, $4, $5, $6, 'sol', $7, $8, $9, $10, $11)
            RETURNING id
        `, [
            plantaKey,
            clienteMaestro.id,
            cliente.tipoDocumento,
            cliente.numeroDocumento,
            cliente.nombre,
            cliente.direccion,
            baseImponible,
            igv,
            importeTotal,
            estadoOperacion,
            userContext.username
        ]);
        const operacionId = Number(operacionResult.rows[0].id);

        const detalleIds = [];
        for (const [indice, detalle] of detalles.entries()) {
            const detalleResult = await client.query(`
                INSERT INTO fg_operacion_detalle (
                    operacion_id, tipo_item, producto_facturacion_id, cantidad,
                    codigo_sku_snapshot, descripcion_snapshot, unidad_snapshot,
                    afectacion_igv_snapshot, codigo_sunat_snapshot, valor_unitario,
                    precio_unitario, base_imponible, igv, importe_total,
                    genera_certificado_snapshot, orden
                ) VALUES ($1, 'PRODUCTO', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, FALSE, $14)
                RETURNING id
            `, [
                operacionId,
                detalle.productoFacturacionId,
                detalle.cantidad || 1,
                detalle.codigoSku,
                detalle.descripcion,
                detalle.unidad,
                detalle.afectacionIgv,
                detalle.codigoSunat,
                detalle.valorUnitario,
                detalle.precioUnitario,
                detalle.baseImponible,
                detalle.igv,
                detalle.importeTotal,
                indice + 1
            ]);
            const detalleId = Number(detalleResult.rows[0].id);
            detalleIds.push(detalleId);
            if (detalle.chipId != null) {
                await inventarioCantidadService.vincularChipVenta(client, { detalleId, chipId: detalle.chipId });
            }
        }

        const formaPagoKey = condicionPago === 'CREDITO' ? 'credito' : 'contado';
        const fechaInicioCredito = condicionPago === 'CREDITO'
            ? (payload.fechaInicioCredito || payload.fechaVencimiento || null)
            : null;
        const fechaVencimientoCredito = condicionPago === 'CREDITO'
            ? (payload.fechaVencimiento || (payload.cuotas?.length ? payload.cuotas[payload.cuotas.length - 1].fechaPago : null))
            : null;

        const ordenResult = await client.query(`
            INSERT INTO fg_orden_pago (
                operacion_id, importe_total, baseimponible, igv, importe_pagado,
                saldo_pendiente, moneda_key, formapago_key, estado,
                fecha_inicio_credito, fecha_vencimiento_credito,
                usuariocreacion_username
            ) VALUES ($1, $2, $3, $4, $5, $6, 'sol', $7, $8, $9, $10, $11)
            RETURNING id
        `, [
            operacionId,
            importeTotal,
            baseImponible,
            igv,
            importeAcreditado,
            saldoPendiente,
            formaPagoKey,
            estadoOrden,
            fechaInicioCredito,
            fechaVencimientoCredito,
            userContext.username
        ]);
        const ordenPagoId = Number(ordenResult.rows[0].id);

        for (const pago of pagos) {
            const calculoPago = calcularBaseIgv(pago.importe);
            const cuenta = cuentasPorPago.get(pago);
            const insertado = await client.query(`
                INSERT INTO fg_pago (
                    baseimponible, digitotarjeta, estado, fechacreacion, fechdeposito,
                    igv, importe, nrooperacionbanco, nrooperaciontarjeta,
                    sendedtooffisis, orden_pago_id, cuenta_bancaria_key,
                    entidad_bancaria_key_snapshot, moneda_key, tarjeta_key, tipocontado_key,
                    entidad_bancaria_nombre_snapshot
                ) VALUES ($1, $2, 'CAN', CURRENT_TIMESTAMP, $3, $4, $5, $6, $7, FALSE, $8, $9, $10, 'sol', $11, $12, $13)
                RETURNING id
            `, [
                calculoPago.base,
                pago.tipo === 'tarjeta' ? pago.digitosTarjeta || null : null,
                pago.tipo === 'banco' ? pago.fechaDeposito : null,
                calculoPago.igv,
                pago.importe,
                pago.tipo === 'banco' ? String(pago.nroOperacion).trim() : null,
                pago.tipo === 'tarjeta' ? String(pago.nroOperacion).trim() : null,
                ordenPagoId,
                cuenta?.key ?? null,
                cuenta?.entidad_key ?? null,
                pago.tipo === 'tarjeta' ? pago.tarjetaKey : null,
                pago.tipo,
                cuenta?.entidad_nombre ?? null
            ]);
            await registrarConfirmacion(client, insertado.rows[0].id, plantaKey,
                pago.importe, userContext.username, 'VENTA_DIRECTA', pago.tipo === 'banco' ? pago.fechaDeposito : null);
        }

        if (tieneChips) {
            for (const detalle of detalles) {
                const actualizacion = await client.query(`
                    UPDATE fg_chip
                    SET estado = 'VENDIDO', operacion_reserva_id = NULL, reservado_en = NULL,
                        actualizado_por = $2, actualizado_en = CURRENT_TIMESTAMP
                    WHERE id = $1
                      AND estado = 'DISPONIBLE'
                      AND planta_actual_key = $3
                `, [detalle.chipId, userContext.username, plantaKey]);
                if (actualizacion.rowCount !== 1) throw new Error('CHIP_NO_DISPONIBLE');

                await client.query(`
                    INSERT INTO fg_chip_movimiento (
                        chip_id, tipo_movimiento, planta_origen_key, usuario,
                        operacion_comercial_id, referencia, detalles
                    ) VALUES ($1, 'VENTA', $2, $3, $4, $5, $6)
                `, [
                    detalle.chipId,
                    plantaKey,
                    userContext.username,
                    operacionId,
                    `Operación comercial #${operacionId}`,
                    JSON.stringify({
                        estado_anterior: 'DISPONIBLE',
                        estado_nuevo: 'VENDIDO',
                        precio_unitario: detalle.precioUnitario
                    })
                ]);
            }
        } else if (tieneHojas) {
            ventaHojas = await hojasService.registrarVenta(client, ventaHojas, { operacionId, detalleIds, usuario: userContext.username });
        } else {
            await inventarioCantidadService.registrarSalidaVenta(client, {
                detalle: ventaCantidad.detalle,
                detalleId: detalleIds[0],
                plantaKey,
                operacionId,
                username: userContext.username
            });
        }

        await client.query('COMMIT');
        return {
            operacionId,
            ordenPagoId,
            // Se devuelve el maestro ya resuelto para que la facturación no
            // vuelva a consultar fg_cliente en la misma operación.
            cliente: clienteMaestro,
            detalles: detalles.map((detalle, index) => ({ ...detalle, detalleId: detalleIds[index] })),
            hojas: ventaHojas,
            total: importeTotal,
            baseImponible,
            igv,
            totalPagado,
            estado: estadoOperacion
        };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
};

module.exports = {
    crearVentaDirecta,
    _private: Object.freeze({ obtenerConfiguracionProducto, calcularBaseIgv, construirDetalleChip, validarPago, calcularResumenPagoVenta, validarTelefonoVentaChips })
};

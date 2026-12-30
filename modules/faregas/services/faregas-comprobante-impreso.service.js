const fs = require('fs');
const path = require('path');
const db = require('../../../config/database');
const { numeroOriginalSql, numeroDuplicadoSql } = require('./faregas-certificado-numero.sql');
const { renderBoletaHtml } = require('../templates/comprobante-boleta.template');
const { renderFacturaHtml } = require('../templates/comprobante-factura.template');
const { generarPdfDesdeHtml } = require('./faregas-pdf-generator.service');
const { esDocumentoBaseOperable } = require('./faregas-documento-tributario-policy');
const { obtenerIdentidadCorporativaFaregas } = require('./faregas-representacion-corporativa.service');
const { esCortesiaAutorizada, esFlujoTaller } = require('./faregas-gratuidad-taller.policy');
const {
    resolverNombreMedioPago,
    agruparDesglosePagos,
    derivarMedioPago
} = require('./faregas-facturacion.rules');
const { nombreComprobante } = require('./faregas-nombre-archivo.service');
const { ventaDeOperacion } = require('./faregas-hojas.service');
const { rangoHojas } = require('../integrations/nubefact-faregas-informacion-adicional');

const COMPROBANTES_STORAGE_PATH = process.env.FAREGAS_COMPROBANTES_STORAGE_PATH
    || path.join(__dirname, '../../../uploads/comprobantes');
const LOGO_CERTIFICADOR_PATH = path.join(__dirname, '../templates/assets/certificador-vehicular.png');
const LOGO_CERTIFICADOR_DATA_URI = fs.existsSync(LOGO_CERTIFICADOR_PATH)
    ? `data:image/png;base64,${fs.readFileSync(LOGO_CERTIFICADOR_PATH).toString('base64')}`
    : '';

function formatearFechaPeruana(dateVal) {
    if (!dateVal) return '';
    if (typeof dateVal === 'string' && /^\d{2}\/\d{2}\/\d{4}$/.test(dateVal)) return dateVal;
    if (typeof dateVal === 'string') {
        const iso = dateVal.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
    }
    const d = new Date(dateVal);
    if (Number.isNaN(d.getTime())) return '';
    return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
}

function normalizarMedioItem(item, opciones = {}) {
    if (!item) return '';

    if (typeof item === 'string') {
        const raw = item.trim().toUpperCase();
        if (!raw) return '';
        if (raw === 'YAPE') return 'YAPE';
        if (raw === 'PLIN') return 'PLIN';
        if (raw.includes('VISA')) return 'TARJETA VISA';
        if (raw.includes('MASTER')) return 'TARJETA MASTERCARD';
        if (raw === 'CUPONIDAD') return 'CUPONIDAD';
        if (raw === 'PAGO WEB' || raw === 'PAGO_WEB') return 'PAGO WEB';
        if (raw === 'EFECTIVO') return 'EFECTIVO';
        if (raw.includes('TRANSFER')) return 'TRANSFERENCIA BANCARIA';
        if (raw.includes('DEPOSI')) return 'DEPÓSITO BANCARIO';
        if (raw === 'BANCO') {
            const subtipo = String(opciones.tipoBanco || opciones.tipo_banco || opciones.subtipo || '').toUpperCase();
            if (subtipo.includes('DEPOSI')) return 'DEPÓSITO BANCARIO';
            return 'TRANSFERENCIA BANCARIA';
        }
        if (raw === 'TARJETA_DEBITO' || raw === 'DEBITO' || raw === 'TARJETA DEBITO' || raw === 'TARJETA DÉBITO') return 'TARJETA DÉBITO';
        if (raw === 'TARJETA_CREDITO' || raw === 'CREDITO_TARJETA' || raw === 'TARJETA CREDITO' || raw === 'TARJETA CRÉDITO') return 'TARJETA CRÉDITO';
        if (raw === 'TARJETA') {
            const subtipo = String(opciones.tipoTarjeta || opciones.tipo_tarjeta || opciones.subtipo || '').toUpperCase();
            if (subtipo.includes('CREDIT') || subtipo.includes('CRÉDIT')) return 'TARJETA CRÉDITO';
            if (subtipo.includes('DEBIT') || subtipo.includes('DÉBIT')) return 'TARJETA DÉBITO';
            return 'TARJETA';
        }
        if (raw === 'BILLETERA DIGITAL' || raw === 'BILLETERA_DIGITAL') return 'Billetera Digital';
        return raw;
    }

    const res = resolverNombreMedioPago(item);
    if (res) return res;

    return 'EFECTIVO';
}

function parseDetallePagosDesdeTexto(texto) {
    if (!texto || typeof texto !== 'string') return [];
    const limpio = texto.replace(/^MIXTO:\s*/i, '').trim();
    if (!limpio) return [];

    const partes = limpio.split(/[,·]+/).map(p => p.trim()).filter(Boolean);
    const detalle = [];
    for (const parte of partes) {
        const match = parte.match(/^(.+?)\s+S\/\s*([0-9.]+)$/i);
        if (match) {
            detalle.push({
                medio: match[1].trim().toUpperCase(),
                importe: Number(match[2])
            });
        } else {
            detalle.push({
                medio: parte.trim().toUpperCase(),
                importe: 0
            });
        }
    }
    return detalle;
}

function resolverFormaPagoYDetalle(f, qPagosRows = [], opciones = {}) {
    if (opciones.esOperacionGratuita) {
        return {
            formaPago: 'Contado',
            detallePagos: []
        };
    }
    const esCredito = String(f?.condicion_pago || '').toUpperCase().startsWith('CREDITO');

    if (esCredito) {
        return {
            formaPago: 'Crédito',
            detallePagos: []
        };
    }

    if (Array.isArray(qPagosRows) && qPagosRows.length > 0) {
        const desglose = agruparDesglosePagos(qPagosRows);
        if (desglose.length > 1) {
            return {
                formaPago: 'MIXTO',
                detallePagos: desglose.map(d => ({ medio: d.medio, importe: d.importe }))
            };
        }
        if (desglose.length === 1) {
            return {
                formaPago: desglose[0].medio,
                detallePagos: []
            };
        }
    }

    const mp = String(f?.medio_pago || '').trim();
    if (mp.toUpperCase().startsWith('MIXTO:')) {
        return {
            formaPago: 'MIXTO',
            detallePagos: parseDetallePagosDesdeTexto(mp)
        };
    }

    if (mp) {
        return {
            formaPago: normalizarMedioItem(mp),
            detallePagos: []
        };
    }

    return {
        formaPago: 'EFECTIVO',
        detallePagos: []
    };
}

function construirCuotasImpresas(facturacion, cuotas = []) {
    const esCredito = String(facturacion?.condicion_pago || '').toUpperCase().startsWith('CREDITO');
    if (!esCredito) return [];

    return cuotas.map(cuota => ({
        numero: String(cuota.numero_cuota).padStart(3, '0'),
        fecha: formatearFechaPeruana(cuota.fecha_pago),
        importe: Number(cuota.importe || 0)
    }));
}

function mapearFormaPago(condicionPago, medioPago, pagosOpciones = null) {
    const cp = String(condicionPago || '').toUpperCase();
    if (cp === 'CREDITO' || cp.startsWith('CREDITO')) {
        return 'Crédito';
    }

    let opciones = {};
    let pagosArray = [];
    if (typeof pagosOpciones === 'string') {
        opciones = { tipoTarjeta: pagosOpciones };
    } else if (Array.isArray(pagosOpciones)) {
        pagosArray = pagosOpciones;
    } else if (pagosOpciones && typeof pagosOpciones === 'object') {
        if (Array.isArray(pagosOpciones.pagos)) pagosArray = pagosOpciones.pagos;
        opciones = pagosOpciones;
    }

    if (Array.isArray(medioPago)) {
        pagosArray = medioPago;
    } else if (medioPago && typeof medioPago === 'object') {
        return normalizarMedioItem(medioPago, opciones) || 'EFECTIVO';
    }

    if (pagosArray.length > 0) {
        const desglose = agruparDesglosePagos(pagosArray);
        if (desglose.length > 1) {
            return 'MIXTO';
        }
        if (desglose.length === 1) {
            return desglose[0].medio;
        }
        const metodos = [];
        for (const p of pagosArray) {
            const m = normalizarMedioItem(p, opciones);
            if (m && !metodos.includes(m)) metodos.push(m);
        }
        if (metodos.length > 1) return 'MIXTO';
        if (metodos.length === 1) return metodos[0];
    }

    const mp = String(medioPago || '').trim();
    if (!mp) return 'EFECTIVO';

    if (mp.toUpperCase().startsWith('MIXTO:')) {
        return 'MIXTO';
    }

    if (mp.includes(',') || mp.includes('/')) {
        return 'MIXTO';
    }

    return normalizarMedioItem(mp, opciones) || 'EFECTIVO';
}

const moneda = valor => Number(valor || 0).toFixed(2);

/**
 * Construye el resumen comercial con importes que incluyen IGV.
 *
 * El descuento se toma exclusivamente de fg_descuentocomprobante.importe_descuento;
 * no se deriva del descuento fiscal ni se recalcula aplicando el IGV. Así, el
 * PDF comercial puede mostrar S/ 20.00 aunque el XML conserve S/ 16.95 como
 * descuento global antes de impuestos.
 */
function construirResumenComercial({ facturacionTotal, descuentoPersistido, esOperacionGratuita = false }) {
    if (esOperacionGratuita) return null;

    const total = Number(facturacionTotal || 0);
    const descuento = Number(descuentoPersistido?.importe_descuento || 0);
    const precioOriginalPersistido = Number(descuentoPersistido?.importe_original);
    const importeFinalPersistido = Number(descuentoPersistido?.importe_final);
    const tieneDescuento = Number.isFinite(descuento) && descuento > 0;
    const precioOriginal = tieneDescuento && Number.isFinite(precioOriginalPersistido)
        ? precioOriginalPersistido
        : total;

    if (tieneDescuento) {
        if (!Number.isFinite(importeFinalPersistido)
            || moneda(importeFinalPersistido) !== moneda(total)
            || moneda(precioOriginal - descuento) !== moneda(total)) {
            throw new Error('INCONSISTENCIA_COMERCIAL: El descuento persistido no coincide con el total del comprobante.');
        }
    }

    return {
        precioOriginal,
        descuentoComercialConIgv: tieneDescuento ? descuento : 0,
        total,
        tieneDescuento
    };
}

function validarConsistenciaFiscal(facturacion, viewModel) {
    if (String(viewModel.comprobante.serie) !== String(facturacion.serie)) {
        throw new Error('INCONSISTENCIA_FISCAL: La serie impresa no coincide con la facturación persistida.');
    }
    if (Number(viewModel.comprobante.numero) !== Number(facturacion.numero)) {
        throw new Error('INCONSISTENCIA_FISCAL: El número impreso no coincide con la facturación persistida.');
    }
    if (String(viewModel.comprobante.tipo).toUpperCase() !== String(facturacion.tipo_comprobante).toUpperCase()) {
        throw new Error('INCONSISTENCIA_FISCAL: El tipo de comprobante impreso no coincide.');
    }
    if (String(viewModel.cliente.nroDoc).trim() !== String(facturacion.nro_documento).trim()) {
        throw new Error('INCONSISTENCIA_FISCAL: El documento del cliente impreso no coincide.');
    }
    if (viewModel.comprobante.fechaDocumento !== formatearFechaPeruana(facturacion.fecha_documento)) {
        throw new Error('INCONSISTENCIA_FISCAL: La fecha impresa no coincide con la fecha fiscal persistida.');
    }

    const comparaciones = [
        ['total', facturacion.importe_total, viewModel.totales.total],
        ['IGV', facturacion.igv, viewModel.totales.igv],
        ['base gravada', facturacion.base_imponible, viewModel.totales.gravada]
    ];
    for (const [etiqueta, persistido, impreso] of comparaciones) {
        if (moneda(persistido) !== moneda(impreso)) {
            throw new Error(`INCONSISTENCIA_FISCAL: El ${etiqueta} impreso no coincide con el comprobante fiscal.`);
        }
    }

    if (facturacion.descuento_fiscal_snapshot !== undefined
        && moneda(facturacion.descuento_fiscal_snapshot) !== moneda(viewModel.totales.descuento)) {
        throw new Error('INCONSISTENCIA_FISCAL: El descuento impreso no coincide con el payload fiscal persistido.');
    }
}

function payloadComoObjeto(value) {
    if (!value) return null;
    if (typeof value === 'object') return value;
    try {
        return JSON.parse(value);
    } catch {
        return null;
    }
}

function mapearItemPayload(item, esOperacionGratuita = false) {
    const cantidad = Number(item.cantidad || 1);
    const total = Number(item.total || 0);
    const subtotal = Number(item.subtotal || 0);
    const valorReferencial = Number(item.precio_unitario || item.valor_unitario || 0);
    return {
        cantidad,
        unidad: item.unidad_de_medida || 'NIU',
        descripcion: item.descripcion || '',
        valorReferencial,
        precioUnitario: esOperacionGratuita ? 0 : (cantidad > 0 ? total / cantidad : 0),
        valorUnitario: esOperacionGratuita ? 0 : (cantidad > 0 ? subtotal / cantidad : 0),
        total: esOperacionGratuita ? 0 : total
    };
}

function mapearItemOperacion(item, esOperacionGratuita = false) {
    return {
        cantidad: Number(item.cantidad || 1),
        unidad: item.unidad_snapshot || 'NIU',
        descripcion: item.descripcion_snapshot || '',
        valorReferencial: Number(item.precio_unitario || 0),
        precioUnitario: esOperacionGratuita ? 0 : Number(item.precio_unitario || 0),
        valorUnitario: esOperacionGratuita ? 0 : Number(item.valor_unitario || 0),
        total: esOperacionGratuita ? 0 : Number(item.importe_total || 0)
    };
}

function validarSnapshotObligatorio(facturacion, payloadFiscal) {
    if (!esDocumentoBaseOperable(facturacion)) throw new Error('COMPROBANTE_NO_OPERABLE');
    if (facturacion.certificado_id && (!['EMITIDO', 'ANULADO'].includes(String(facturacion.certificado_estado || '').toUpperCase())
        || !String(facturacion.numero_certificado || '').trim())) {
        throw new Error('CERTIFICADO_NO_EMITIDO: La representación impresa se genera después de asignar el DG definitivo.');
    }
    if (!facturacion.sede_nombre_snapshot) {
        facturacion.sede_nombre_snapshot = facturacion.planta_key || 'PRINCIPAL';
    }
    const faltantes = [
        ['fecha_documento', facturacion.fecha_documento],
        ['ruc_emisor', facturacion.ruc_emisor],
        ['razon_social_emisor', facturacion.razon_social_emisor],
        ['direccion_emisor', facturacion.direccion_emisor],
        ['sede_nombre_snapshot', facturacion.sede_nombre_snapshot],
        ['payload fiscal', payloadFiscal]
    ].filter(([, value]) => value === null || value === undefined || String(value).trim() === '');
    if (faltantes.length) {
        throw new Error(`SNAPSHOT_COMPROBANTE_INCOMPLETO: ${faltantes.map(([campo]) => campo).join(', ')}.`);
    }
}

const MAXIMO_CHIPS_IMPRESOS = 40;
/**
 * Comprobantes sin certificado propio: ventas de inventario (chips u hojas) y duplicados. Devuelve qué se imprime en lugar del vehículo.
 * Un duplicado conserva los datos del vehículo del certificado original y muestra su propio número.
 */
async function obtenerDatosSinCertificado(f) {
    const vacio = { esVentaInventario: false, hojas: null, leyendas: [] };
    if (f.certificado_id || !f.operacion_id) return vacio;
    const { rows: [duplicado] } = await db.query(`
        SELECT ${numeroDuplicadoSql('d')} AS numero, d.numero_certificado_snapshot AS original, d.placa, v.marca, v.modelo, v.clase, v.numero_motor
        FROM fg_certificado_duplicado d
        LEFT JOIN fg_certificado c ON c.id = d.certificado_original_id
        LEFT JOIN fg_certificado_vehiculo v ON v.certificado_id = d.certificado_original_id
        WHERE d.operacion_id = $1 ORDER BY d.id LIMIT 1`, [f.operacion_id]);
    if (duplicado) {
        Object.assign(f, { numero_certificado: duplicado.numero || duplicado.original, veh_placa: duplicado.placa, veh_marca: duplicado.marca, veh_modelo: duplicado.modelo,
            veh_clase: duplicado.clase, veh_motor: duplicado.numero_motor });
        return { ...vacio, leyendas: [`DUPLICADO DEL CERTIFICADO ${duplicado.original || ''}`.trim()] };
    }
    const hojas = await ventaDeOperacion(f.operacion_id);
    if (hojas) {
        f.numero_certificado = rangoHojas(hojas);
        return { esVentaInventario: true, hojas, leyendas: [hojas.leyenda, `TALLER VENDEDOR: ${hojas.taller.nombre}${hojas.taller.ruc ? ` · RUC ${hojas.taller.ruc}` : ''}`] };
    }
    const { rows: chips } = await db.query(`
        SELECT c.numero_chip FROM fg_operacion_detalle d
        JOIN fg_operacion_detalle_chip dc ON dc.operacion_detalle_id = d.id JOIN fg_chip c ON c.id = dc.chip_id
        WHERE d.operacion_id = $1 AND d.certificado_id IS NULL ORDER BY c.numero_chip`, [f.operacion_id]);
    const { rows: [{ inventario }] } = await db.query(`SELECT EXISTS (SELECT 1 FROM fg_operacion_detalle d WHERE d.operacion_id = $1 AND d.certificado_id IS NULL AND d.tipo_item = 'PRODUCTO')
        AND NOT EXISTS (SELECT 1 FROM fg_operacion_detalle d WHERE d.operacion_id = $1 AND d.certificado_id IS NOT NULL) AS inventario`, [f.operacion_id]);
    const numeros = chips.slice(0, MAXIMO_CHIPS_IMPRESOS).map((c) => c.numero_chip).join(', ');
    const resto = chips.length - MAXIMO_CHIPS_IMPRESOS;
    return { esVentaInventario: inventario, hojas: null, leyendas: chips.length
        ? [`VENTA DE ${chips.length} ${chips.length === 1 ? 'CHIP' : 'CHIPS'}`, `CÓDIGOS: ${numeros}${resto > 0 ? ` y ${resto} más` : ''}`] : [] };
}

async function obtenerDatosComprobanteImpreso(facturacionId) {
    const qFact = await db.query(
        `SELECT f.*, f.fecha_documento::text AS fecha_documento_iso,
                f.fecha_vencimiento::text AS fecha_vencimiento_iso,
                ${numeroOriginalSql('c')} AS numero_certificado, c.estado AS certificado_estado,
                c.formato_datos_snapshot,
                s.tipo_flujo AS servicio_tipo_flujo,
                v.placa AS veh_placa, v.marca AS veh_marca, v.modelo AS veh_modelo,
                v.clase AS veh_clase, v.numero_motor AS veh_motor,
                opc.placa AS operacion_placa
         FROM fg_facturacion f
         LEFT JOIN fg_certificado c ON c.id = f.certificado_id
         LEFT JOIN fg_tarifa tf ON tf.planta_key = c.planta_key AND tf.codigo = c.tarifa_codigo
         LEFT JOIN fg_servicio s ON s.id = tf.servicio_id
         LEFT JOIN fg_certificado_vehiculo v ON v.certificado_id = f.certificado_id
         LEFT JOIN fg_operacion_comercial opc ON opc.id = f.operacion_id
         WHERE f.id = $1`,
        [facturacionId]
    );
    if (qFact.rowCount === 0) throw new Error(`FACTURACION_NO_ENCONTRADA: ${facturacionId}.`);
    const f = qFact.rows[0];
    f.fecha_documento = f.fecha_documento_iso ?? f.fecha_documento;
    f.fecha_vencimiento = f.fecha_vencimiento_iso ?? f.fecha_vencimiento;

    const qIntento = await db.query(
        `SELECT solicitud
         FROM fg_facturacion_intento
         WHERE facturacion_id = $1
           AND solicitud IS NOT NULL
           AND (solicitud->>'operacion' = 'generar_comprobante' OR solicitud->'items' IS NOT NULL)
         ORDER BY numero_intento DESC
         LIMIT 1`,
        [facturacionId]
    );
    let solicitudCruda = qIntento.rows[0]?.solicitud;
    if (!solicitudCruda) {
        const qFallback = await db.query(
            `SELECT solicitud
             FROM fg_facturacion_intento
             WHERE facturacion_id = $1 AND solicitud IS NOT NULL
             ORDER BY numero_intento DESC
             LIMIT 1`,
            [facturacionId]
        );
        solicitudCruda = qFallback.rows[0]?.solicitud;
    }
    const payloadFiscal = payloadComoObjeto(solicitudCruda);
    validarSnapshotObligatorio(f, payloadFiscal);
    const { esVentaInventario, hojas, leyendas } = await obtenerDatosSinCertificado(f);

    let itemsCrudos = Array.isArray(payloadFiscal.items) ? payloadFiscal.items : [];
    let itemsDesdePayload = itemsCrudos.length > 0;
    if (itemsCrudos.length === 0) {
        const qOperacion = await db.query(
            `SELECT cantidad, unidad_snapshot, descripcion_snapshot, valor_unitario,
                    precio_unitario, base_imponible, igv, importe_total
             FROM fg_operacion_detalle
             WHERE ($1::bigint IS NOT NULL AND operacion_id = $1)
                OR certificado_id = $2
             ORDER BY orden ASC, id ASC`,
            [f.operacion_id || null, f.certificado_id]
        );
        itemsCrudos = qOperacion.rows;
        itemsDesdePayload = false;
    }
    if (itemsCrudos.length === 0) throw new Error('DETALLE_FACTURACION_NO_DISPONIBLE');

    const qDescuento = await db.query(
        `SELECT dc.descuento_id, dc.importe_original, dc.importe_descuento, dc.importe_final,
                COALESCE(dcl.codigo, d.codigo) AS codigo_real,
                d.nombre AS nombre_real
         FROM fg_descuentocomprobante dc
         LEFT JOIN fg_descuentocliente dcl ON dcl.id = dc.descuento_cliente_id
         LEFT JOIN fg_descuento d ON d.id = COALESCE(dc.descuento_id, dcl.descuento_id)
         WHERE (dc.facturacion_id = $1 OR ($2::bigint IS NOT NULL AND dc.certificado_id = $2)) AND dc.estado = 'APLICADO'
         ORDER BY CASE WHEN dc.facturacion_id = $1 THEN 0 ELSE 1 END, dc.id DESC
         LIMIT 1`,
        [facturacionId, f.certificado_id || null]
    );
    const descuentoFiscal = Number(payloadFiscal.total_descuento || 0);
    f.descuento_fiscal_snapshot = descuentoFiscal;
    const codigoDescuento = String(qDescuento.rows[0]?.codigo_real || f.codigo_descuento_snapshot || '').trim();
    const nombreDescuento = String(qDescuento.rows[0]?.nombre_real || '').trim();
    const esTaller = esFlujoTaller(f.servicio_tipo_flujo);
    const esOperacionGratuita = esCortesiaAutorizada({ reserva: {
        ...qDescuento.rows[0], codigo_autorizacion: codigoDescuento, descuento_nombre: nombreDescuento
    } })
        && Number(payloadFiscal.total_gratuita || 0) > 0
        && Number(payloadFiscal.total || 0) === 0;
    const items = itemsCrudos.map(item => itemsDesdePayload
        ? mapearItemPayload(item, esOperacionGratuita)
        : mapearItemOperacion(item, esOperacionGratuita));
    if (hojas) {
        items.forEach((item, i) => {
            if (itemsCrudos[i].codigo) item.descripcion = `${itemsCrudos[i].codigo} - ${item.descripcion}`;
            // Con más de un precio hay un renglón por tramo: cada uno dice qué hojas cubre.
            if (hojas.lineas.length > 1 && hojas.lineas[i]) item.descripcion += ` (${rangoHojas({ ...hojas, ...hojas.lineas[i] })})`;
        });
    }
    const descuentoPersistido = qDescuento.rows[0] || null;
    const descuentoData = codigoDescuento ? {
        codigo: codigoDescuento,
        descripcion: esOperacionGratuita
            ? `AUTORIZACIÓN DE OPERACIÓN GRATUITA${nombreDescuento ? ` · ${nombreDescuento}` : ''}`
            : nombreDescuento,
        monto: esOperacionGratuita ? 0 : Number(qDescuento.rows[0]?.importe_descuento || descuentoFiscal)
    } : null;
    const resumenComercial = construirResumenComercial({
        facturacionTotal: f.importe_total,
        descuentoPersistido,
        esOperacionGratuita
    });

    const qPagos = await db.query(
        `SELECT p.tipocontado_key, p.tarjeta_key, p.modalidad_tarjeta AS tipo_tarjeta,
                p.importe,
                p.digitotarjeta, p.nrooperaciontarjeta,
                COALESCE(p.entidad_bancaria_key_snapshot, p.entidadfinanciera_key) AS entidadfinanciera_key, p.fechdeposito, p.nrooperacionbanco,
                t.nombre AS tarjeta_nombre,
                COALESCE(p.entidad_bancaria_nombre_snapshot, ef.nombre) AS entidad_nombre
         FROM fg_orden_pago op
         JOIN fg_pago p ON p.orden_pago_id = op.id AND p.estado = 'CAN'
         LEFT JOIN tarjeta t ON t.key = p.tarjeta_key
         LEFT JOIN entidadfinanciera ef ON ef.key = p.entidadfinanciera_key AND p.entidad_bancaria_nombre_snapshot IS NULL
         WHERE ($1::bigint IS NOT NULL AND op.certificado_id = $1)
            OR ($2::bigint IS NOT NULL AND op.operacion_id = $2)
         ORDER BY p.id ASC`,
        [f.certificado_id || null, f.operacion_id || null]
    );

    const qCuotas = await db.query(
        `SELECT numero_cuota, fecha_pago, importe
         FROM fg_facturacion_cuota
         WHERE facturacion_id = $1
         ORDER BY numero_cuota ASC`,
        [facturacionId]
    );

    const resolucionPago = resolverFormaPagoYDetalle(f, qPagos.rows, { esOperacionGratuita });
    const formaPagoImpresa = resolucionPago.formaPago;
    const detallePagos = resolucionPago.detallePagos;
    const identidadCorporativa = await obtenerIdentidadCorporativaFaregas(db);

    const viewModel = {
        emisor: {
            ruc: identidadCorporativa.ruc,
            razonSocial: identidadCorporativa.razonSocial,
            direccion: identidadCorporativa.direccion,
            puntoVenta: f.sede_nombre_snapshot,
            telefono: f.sede_telefono_snapshot || '',
            correo: f.sede_correo_snapshot || ''
        },
        comprobante: {
            tipo: f.tipo_comprobante,
            serie: f.serie,
            numero: f.numero,
            fechaDocumento: formatearFechaPeruana(f.fecha_documento),
            fechaVencimiento: formatearFechaPeruana(f.fecha_vencimiento || f.fecha_documento),
            formaPago: formaPagoImpresa,
            detallePagos: detallePagos,
            moneda: 'Soles'
        },
        cliente: {
            nombre: f.nombre_razon_social,
            tipoDoc: f.tipo_documento_cliente,
            nroDoc: f.nro_documento,
            direccion: f.direccion || '',
            telefono: f.telefono || ''
        },
        vehiculo: {
            placa: esTaller ? '' : (f.veh_placa || f.operacion_placa || ''),
            marca: esTaller ? '' : (f.veh_marca || ''),
            modelo: esTaller ? '' : (f.veh_modelo || ''),
            tipo: esTaller ? '' : (f.veh_clase || ''),
            motor: esTaller ? '' : (f.veh_motor || '')
        },
        taller: {
            nombre: esTaller ? String(f.formato_datos_snapshot?.taller?.nombre || '').trim() : ''
        },
        esTaller,
        esVentaInventario,
        leyendas,
        esOperacionGratuita,
        items,
        totales: {
            gravada: f.base_imponible,
            inafecta: Number(payloadFiscal.total_inafecta || 0),
            exonerada: Number(payloadFiscal.total_exonerada || 0),
            gratuita: Number(payloadFiscal.total_gratuita || 0),
            descuento: esOperacionGratuita ? 0 : descuentoFiscal,
            igv: f.igv,
            total: f.importe_total
        },
        descuento: descuentoData,
        resumenComercial,
        cuotas: construirCuotasImpresas(f, qCuotas.rows),
        numeroCertificado: f.numero_certificado,
        ordenTrabajo: esTaller ? '' : (f.veh_placa || f.operacion_placa || ''),
        qrSource: f.cadena_qr || '',
        logoDataUri: LOGO_CERTIFICADOR_DATA_URI
    };

    validarConsistenciaFiscal(f, viewModel);
    return { facturacion: f, viewModel };
}

async function generarHtml(facturacionId) {
    const { facturacion, viewModel } = await obtenerDatosComprobanteImpreso(facturacionId);
    return String(facturacion.tipo_comprobante).toUpperCase() === 'FACTURA'
        ? renderFacturaHtml(viewModel)
        : renderBoletaHtml(viewModel);
}

const segmentoSeguro = value => String(value || '').replace(/[^A-Za-z0-9_-]/g, '');

async function generarPdf(facturacionId, options = {}) {
    fs.mkdirSync(COMPROBANTES_STORAGE_PATH, { recursive: true });
    const { facturacion, viewModel } = await obtenerDatosComprobanteImpreso(facturacionId);
    const esFactura = String(facturacion.tipo_comprobante).toUpperCase() === 'FACTURA';
    const html = esFactura ? renderFacturaHtml(viewModel) : renderBoletaHtml(viewModel);

    const padNumero = String(facturacion.numero).padStart(8, '0');
    const filename = `${segmentoSeguro(facturacion.ruc_emisor)}-${esFactura ? '01' : '03'}-${segmentoSeguro(facturacion.serie)}-${segmentoSeguro(padNumero)}.pdf`;
    const outputPath = path.join(COMPROBANTES_STORAGE_PATH, filename);
    await generarPdfDesdeHtml(html, outputPath, options);

    const relativeUrl = `/api/faregas/certificados/facturacion/${facturacionId}/pdf`;
    await db.query(
        `UPDATE fg_facturacion
         SET enlace_pdf_faregas = $1, fecha_modificacion = CURRENT_TIMESTAMP
         WHERE id = $2`,
        [relativeUrl, facturacionId]
    );

    // El archivo guardado conserva su nombre técnico; solo cambia el nombre con el que se entrega.
    const nombreDescarga = nombreComprobante(facturacion, { detalle: 'Representacion_FAREGAS' });
    return { success: true, facturacionId, pdfPath: outputPath, filename, nombreDescarga, enlacePdfFaregas: relativeUrl };
}

async function regenerarRepresentacion(facturacionId) {
    return generarPdf(facturacionId, { forzar: true });
}

module.exports = {
    formatearFechaPeruana,
    normalizarMedioItem,
    parseDetallePagosDesdeTexto,
    resolverFormaPagoYDetalle,
    construirCuotasImpresas,
    mapearFormaPago,
    validarConsistenciaFiscal,
    construirResumenComercial,
    obtenerDatosComprobanteImpreso,
    generarHtml,
    generarPdf,
    regenerarRepresentacion,
    COMPROBANTES_STORAGE_PATH
};

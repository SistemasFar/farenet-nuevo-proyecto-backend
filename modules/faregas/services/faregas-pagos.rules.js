const redondear = (valor) => Math.round((Number(valor) + Number.EPSILON) * 100) / 100;

const obtenerTarifaConfigurada = (tipoCertificado) => {
    const variable = `FAREGAS_TARIFA_${tipoCertificado}`;
    const tarifa = redondear(process.env[variable] || process.env.FAREGAS_TARIFA_DEFAULT || 150);
    if (!Number.isFinite(tarifa) || tarifa <= 0) throw new Error('TARIFA_NO_CONFIGURADA');
    return tarifa;
};

const normalizarPagos = (pagos = []) => {
    const normalizados = [];
    let efectivo = 0;
    for (const pago of pagos) {
        const tipo = String(pago.tipo || pago.tipoContadoKey || '').trim().toLowerCase();
        const importe = redondear(pago.importe);
        const modalidadTarjeta = String(pago.modalidadTarjeta || pago.modalidad_tarjeta || '').trim().toUpperCase();
        if (!['efectivo', 'tarjeta', 'banco'].includes(tipo)) throw new Error('TIPO_PAGO_INVALIDO');
        if (!Number.isFinite(importe) || importe <= 0) throw new Error('IMPORTE_PAGO_INVALIDO');
        if (modalidadTarjeta && !['DEBITO', 'CREDITO'].includes(modalidadTarjeta)) {
            throw new Error('MODALIDAD_TARJETA_INVALIDA');
        }
        if (tipo === 'efectivo') {
            efectivo = redondear(efectivo + importe);
        } else {
            normalizados.push({ ...pago, tipo, importe, modalidadTarjeta: modalidadTarjeta || null });
        }
    }
    if (efectivo > 0) normalizados.unshift({ tipo: 'efectivo', importe: efectivo });
    return normalizados;
};

const esMedioPagoRetirado = ({ key, nombre } = {}) => {
    const codigo = String(key ?? '').trim().toUpperCase();
    const etiqueta = String(nombre ?? '').trim().toUpperCase().replace(/[\s_-]+/g, ' ');
    return ['5', '6', 'CUPONIDAD', 'PAGO_WEB', 'PAGO WEB'].includes(codigo)
        || etiqueta.includes('CUPONIDAD') || /\bPAGO WEB\b/.test(etiqueta);
};

const exigirMedioPagoVigente = (medio) => {
    if (esMedioPagoRetirado(medio)) {
        throw Object.assign(new Error('MEDIO_PAGO_RETIRADO'), { code: 'MEDIO_PAGO_RETIRADO', statusCode: 400 });
    }
};

const validarCreditoSinPagos = (periodoCredito, pagosSolicitados, pagosPersistidos = 0) => {
    if (periodoCredito?.condicionPago !== 'CREDITO') return;
    if (pagosSolicitados.length > 0) throw new Error('CREDITO_NO_ADMITE_PAGOS');
    if (pagosPersistidos > 0) throw new Error('CREDITO_CON_PAGOS_EXISTENTES');
};

const esCodigoClasificacionSunatValidoOpcional = (value) => {
    const codigo = String(value ?? '').trim();
    return codigo === '' || /^\d{8}$/.test(codigo);
};

const esProductoFiscalChipValido = (producto) => {
    if (!producto || producto.activo !== true || producto.es_para_venta !== true) return false;
    const unidad = String(producto.unidad || '').trim().toUpperCase();
    const afectacionIgv = String(producto.tipo_afectacion_igv || '').trim();
    const codigoSku = String(producto.codigo_sku || '').trim();
    const descripcion = String(producto.descripcion || '').trim();
    return Boolean(codigoSku)
        && Boolean(descripcion)
        && ['NIU', 'ZZ'].includes(unidad)
        && afectacionIgv === '10'
        && esCodigoClasificacionSunatValidoOpcional(producto.codigo_clasificacion_sunat);
};

const construirSnapshotProducto = (tarifa, certificado) => ({
    productoFacturacionId: tarifa.producto_facturacion_id || null,
    codigoSku: tarifa.producto_sku || tarifa.servicio_codigo,
    descripcion: tarifa.producto_descripcion
        || tarifa.servicio_nombre
        || `CERTIFICACION ${certificado.tipo_certificado_clave}`,
    // Este snapshot representa siempre el concepto de certificación (servicio).
    // Los bienes físicos asociados conservan su propia unidad NIU en su detalle.
    unidad: 'ZZ',
    afectacionIgv: String(tarifa.producto_afectacion_igv || '10').trim(),
    codigoSunat: tarifa.producto_codigo_sunat || null
});

module.exports = {
    redondear,
    obtenerTarifaConfigurada,
    normalizarPagos,
    esMedioPagoRetirado,
    exigirMedioPagoVigente,
    validarCreditoSinPagos,
    construirSnapshotProducto,
    esCodigoClasificacionSunatValidoOpcional,
    esProductoFiscalChipValido
};

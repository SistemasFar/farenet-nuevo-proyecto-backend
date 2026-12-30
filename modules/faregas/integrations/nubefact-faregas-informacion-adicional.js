const { esCodigoGratuidadTaller, esFlujoTaller } = require('../services/faregas-gratuidad-taller.policy');
/** Máximo de caracteres de `observaciones` en el manual JSON V1 de NubeFact. */
const LIMITE_OBSERVACIONES = 1000;
const texto = value => String(value ?? '').trim();

const puntoVenta = facturacion => {
    const sede = texto(facturacion?.sede_nombre_snapshot);
    if (!sede) return '';
    return /^FAREGAS\s*-/i.test(sede) ? sede : `FAREGAS - ${sede}`;
};

/** DG-39-0011741 AL DG-39-0011765 */
const rangoHojas = ({ codigoDg, desde, hasta }) => (desde === hasta ? `DG-${codigoDg}-${desde}` : `DG-${codigoDg}-${desde} AL DG-${codigoDg}-${hasta}`);

/** Punto de venta y contacto corporativo de la sede emisora, en una línea. */
const lineaPuntoVenta = facturacion => {
    const sede = puntoVenta(facturacion);
    if (!sede) return '';
    return [
        `PUNTO DE VENTA: ${sede}`,
        texto(facturacion?.sede_telefono_snapshot) && `TELÉFONO ${texto(facturacion.sede_telefono_snapshot)}`,
        texto(facturacion?.sede_correo_snapshot) && `CORREO ${texto(facturacion.sede_correo_snapshot)}`
    ].filter(Boolean).join(' · ');
};

/**
 * NubeFact no expone campos nativos separados para marca, modelo, clase,
 * motor, teléfono del cliente o código de campaña en el contrato de venta.
 * Tampoco teléfono ni correo del emisor: `cliente_email` es del receptor.
 * Esta representación es adicional; las fuentes estructuradas permanecen en
 * fg_facturacion, fg_certificado_vehiculo y fg_descuentocomprobante.
 */
const construirInformacionAdicional = ({
    facturacion,
    certificado = {},
    vehiculo = {},
    detalles = [],
    tipoFlujo = '',
    tallerNombre = '',
    ventaHojas = null,
    gratuidadAutorizada = false
}) => {
    const lineas = [];
    const sede = puntoVenta(facturacion);
    if (sede) lineas.push(lineaPuntoVenta(facturacion));

    if (texto(facturacion?.telefono)) {
        lineas.push(`TELÉFONO DEL CLIENTE: ${texto(facturacion.telefono)}`);
    }

    const esTaller = texto(tipoFlujo).toUpperCase() === 'TALLER_INSPECCION' || esFlujoTaller(tipoFlujo);
    if (esTaller) {
        if (texto(tallerNombre)) lineas.push(`TALLER: ${texto(tallerNombre)}`);
    } else {
        const datosVehiculo = [
            texto(vehiculo.placa) && `PLACA ${texto(vehiculo.placa)}`,
            texto(vehiculo.clase || vehiculo.categoria) && `TIPO ${texto(vehiculo.clase || vehiculo.categoria)}`,
            texto(vehiculo.marca) && `MARCA ${texto(vehiculo.marca)}`,
            texto(vehiculo.modelo) && `MODELO ${texto(vehiculo.modelo)}`,
            texto(vehiculo.numero_motor) && `MOTOR ${texto(vehiculo.numero_motor)}`
        ].filter(Boolean);
        if (datosVehiculo.length > 0) lineas.push(`VEHÍCULO: ${datosVehiculo.join(' · ')}`);
    }

    const detallePrincipal = detalles[0] || {};
    const servicio = [
        texto(detallePrincipal.codigo_sku_snapshot),
        texto(detallePrincipal.descripcion_snapshot)
    ].filter(Boolean).join(' - ');
    if (servicio) lineas.push(`SERVICIO: ${servicio}`);

    // Venta de hojas: rango entregado y taller que vende, distinto del cliente.
    if (ventaHojas) {
        lineas.push(`${rangoHojas(ventaHojas)} · ${ventaHojas.leyenda}`);
        lineas.push(`TALLER VENDEDOR: ${texto(ventaHojas.taller.nombre)}`);
    }

    const codigoDescuento = texto(facturacion?.codigo_descuento_snapshot);
    const esGratuito = Boolean(gratuidadAutorizada) || (esTaller && esCodigoGratuidadTaller(codigoDescuento));
    if (esGratuito) {
        lineas.push('CORTESÍA — OPERACIÓN GRATUITA');
        lineas.push('1002 - TRANSFERENCIA GRATUITA DE UN BIEN Y/O SERVICIO PRESTADO GRATUITAMENTE');
        lineas.push('TOTAL EXIGIBLE: S/ 0.00 · SIN PAGO REQUERIDO');
    }
    if (codigoDescuento && !esGratuito) {
        lineas.push(`CÓDIGO DE DESCUENTO: ${codigoDescuento}`);
    }

    if (texto(certificado.numero_certificado)) {
        lineas.push(`NÚMERO DE CERTIFICADO: ${texto(certificado.numero_certificado)}`);
    } else if (certificado.id) {
        lineas.push(`REFERENCIA FAREGAS: BORRADOR ${certificado.id}`);
    }

    if (texto(facturacion?.medio_pago).startsWith('MIXTO:')) {
        const detalleMixto = texto(facturacion.medio_pago).replace(/^MIXTO:\s*/, '').replace(/,\s*/g, ' · ');
        lineas.push(`DETALLE DE PAGOS: ${detalleMixto}`);
    }

    return {
        texto: lineas.join('\n'),
        // El contacto de la sede es lo único prescindible si el texto no cabe en NubeFact.
        textoSinContacto: (sede ? [`PUNTO DE VENTA: ${sede}`, ...lineas.slice(1)] : lineas).join('\n'),
        lineas,
        puntoVenta: sede || null
    };
};

const MATRIZ_INFORMACION_PDF = Object.freeze({
    cliente: 'NATIVO',
    fechas: 'NATIVO',
    condicionPago: 'NATIVO',
    cuotasCredito: 'NATIVO',
    placa: 'NATIVO',
    taller: 'INFORMACION_ADICIONAL',
    items: 'NATIVO',
    totales: 'NATIVO',
    puntoVenta: 'INFORMACION_ADICIONAL',
    contactoSede: 'INFORMACION_ADICIONAL',
    telefonoCliente: 'INFORMACION_ADICIONAL',
    marcaVehiculo: 'INFORMACION_ADICIONAL',
    modeloVehiculo: 'INFORMACION_ADICIONAL',
    tipoVehiculo: 'INFORMACION_ADICIONAL',
    motorVehiculo: 'INFORMACION_ADICIONAL',
    codigoDescuento: 'INFORMACION_ADICIONAL',
    ordenTrabajo: 'NO_DISPONIBLE',
    numeroCertificadoAntesDeEmitir: 'NO_DISPONIBLE'
});

module.exports = {
    construirInformacionAdicional,
    lineaPuntoVenta,
    rangoHojas,
    LIMITE_OBSERVACIONES,
    MATRIZ_INFORMACION_PDF
};

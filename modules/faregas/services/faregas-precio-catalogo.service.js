const { CATALOGO_AFECTACION_IGV, calcularDesgloseGravado, redondearComercial } = require('./faregas-calculo-tributario.service');

// Tasa que se cobra al cliente según el Catálogo 07 de SUNAT. Lo exonerado, inafecto, gratuito o exportado no lleva IGV en el comprobante.
const TASAS = { GRAVADO_ONEROSO: 18, GRAVADO_IVAP: 4 };
const CAMPOS = ['precio_unitario', 'precio_referencia', 'valor_referencial_unitario'];

const rechazar = (codigo, message) => { throw Object.assign(new Error(message), { status: 400, codigo }); };
const mismo = (a, b) => (a == null || b == null ? a == null && b == null : Math.abs(Number(a) - Number(b)) < 0.00005);

/** Precios del catálogo a partir del precio de venta (con IGV): 40.00 gravado → 33.90 sin IGV, 6.10 de IGV y 40.00 referencial. */
const derivarPrecios = (precioVenta, afectacion) => {
    const meta = CATALOGO_AFECTACION_IGV[String(afectacion ?? '').trim()];
    if (!meta) rechazar('AFECTACION_IGV_INVALIDA', 'Indique un tipo de afectación IGV válido para calcular los precios.');
    const total = redondearComercial(precioVenta, 2);
    const tasa = TASAS[meta.tipo] || 0;
    const { baseImponible, igv } = tasa ? calcularDesgloseGravado(total, tasa) : { baseImponible: total, igv: 0 };
    return { precio_unitario: baseImponible, precio_referencia: total, valor_referencial_unitario: total, igv, tasa };
};

/**
 * Precios que se guardan. El precio de venta manda y el servidor calcula el resto; un importe enviado que no cuadra se rechaza.
 * Si al editar no cambiaron los precios ni la afectación, se conserva lo guardado: abrir un producto antiguo no altera sus importes.
 */
const resolverPreciosProducto = (producto, anterior = null) => {
    const sinCambios = anterior && CAMPOS.every((campo) => mismo(producto[campo], anterior[campo]))
        && String(producto.tipo_afectacion_igv || '') === String(anterior.tipo_afectacion_igv || '');
    if (sinCambios) return Object.fromEntries(CAMPOS.map((campo) => [campo, producto[campo] ?? null]));
    if (producto.precio_referencia == null) {
        // Sin precio de venta no puede quedar un importe sin IGV: el sistema lo cobraría como precio final.
        if (CAMPOS.some((campo) => producto[campo] != null)) {
            rechazar('PRECIO_VENTA_REQUERIDO', 'Ingrese el precio de venta unitario; los demás precios se calculan a partir de él.');
        }
        return Object.fromEntries(CAMPOS.map((campo) => [campo, null]));
    }
    const derivados = derivarPrecios(producto.precio_referencia, producto.tipo_afectacion_igv);
    for (const campo of ['precio_unitario', 'valor_referencial_unitario']) {
        const enviado = producto[campo];
        const conservado = anterior && mismo(enviado, anterior[campo]);
        if (enviado != null && !conservado && Math.abs(Number(enviado) - derivados[campo]) > 0.005) {
            rechazar('PRECIOS_INCONSISTENTES', 'Los precios no corresponden al precio de venta y a la afectación del producto. Vuelva a ingresar el precio de venta.');
        }
    }
    return Object.fromEntries(CAMPOS.map((campo) => [campo, derivados[campo]]));
};

module.exports = { derivarPrecios, resolverPreciosProducto };

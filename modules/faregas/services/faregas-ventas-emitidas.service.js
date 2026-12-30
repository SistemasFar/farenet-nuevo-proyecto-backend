const { esAceptadoPorSunat } = require('./faregas-documento-tributario-policy');

const normalizar = valor => String(valor ?? '').trim().toUpperCase();
const centimos = valor => Math.max(0, Math.round((Number(valor) || 0) * 100));
const dinero = importe => importe / 100;
const categorias = {
    certificados: 'Certificados',
    duplicados: 'Duplicados',
    hojas_gnv: 'Hojas GNV',
    hojas_glp: 'Hojas GLP',
    hojas_conformidad: 'Hojas de conformidad',
    hojas: 'Otras hojas',
    productos: 'Chips y otros productos'
};
/** Todo lo que se vende desde Inventario; los reportes lo totalizan aparte de certificados y duplicados. */
const INVENTARIO = ['hojas_gnv', 'hojas_glp', 'hojas_conformidad', 'hojas', 'productos'];
const claveOperacion = fila => fila.operacion_id != null ? 'OP-' + fila.operacion_id
    : fila.venta_id != null ? 'VD-' + fila.venta_id
        : fila.certificado_id != null ? 'CE-' + fila.certificado_id : '';

function sumar(mapa, clave, valor) {
    mapa.set(clave, (mapa.get(clave) || 0) + valor);
}

function agregarGrupo(mapa, clave, fila) {
    if (!mapa.has(clave)) mapa.set(clave, []);
    mapa.get(clave).push(fila);
}

function tipoLinea(linea) {
    if (linea.hoja_tipo) return 'hojas_' + String(linea.hoja_tipo).toLowerCase();
    if (linea.duplicado_id != null) return 'duplicados';
    if (normalizar(linea.tipo_item) !== 'PRODUCTO' && (linea.certificado_id || linea.servicio_id)) {
        return linea.certificado_id ? 'certificados' : 'productos';
    }
    const tipo = normalizar(linea.tipo_producto_inventario || linea.categoria || linea.codigo_producto);
    return /\bHOJAS?\b/.test(tipo) ? 'hojas' : 'productos';
}

function documentoEmitido(doc) {
    if (!['FACTURA', 'BOLETA', '1', '2', '01', '03'].includes(normalizar(doc.tipo_comprobante))
        || ['BORRADOR', 'RECHAZADO', 'ERROR', 'CANCELADO'].includes(normalizar(doc.estado))
        || !String(doc.serie || '').trim() || !(Number(doc.numero) > 0)) return false;
    if (esAceptadoPorSunat(doc) || doc.baja_aceptada === true || doc.nota_anulacion_total_aceptada === true) return true;
    return ['PENDIENTE_SUNAT', 'ANULADO'].includes(normalizar(doc.estado))
        && [doc.enlace_pdf, doc.enlace_xml, doc.codigo_hash].some(x => String(x || '').trim());
}

function repartir(importe, lineas) {
    const peso = lineas.reduce((total, [, valor]) => total + valor, 0);
    if (!peso) return lineas.map(([tipo], i) => [tipo, i === 0 ? importe : 0]);
    const partes = lineas.map(([tipo, valor]) => {
        const cuota = importe * valor / peso;
        return { tipo, monto: Math.floor(cuota), resto: cuota % 1 };
    }).sort((a, b) => b.resto - a.resto);
    let faltante = importe - partes.reduce((total, parte) => total + parte.monto, 0);
    for (const parte of partes) {
        if (faltante-- > 0) parte.monto++;
    }
    return partes.map(({ tipo, monto }) => [tipo, monto]);
}

function calcularVentasEmitidas(datos, emisor) {
    const documentos = [...new Map(datos.comprobantes.filter(doc => doc.en_periodo_emision === true
        && documentoEmitido(doc)).map(doc => [String(doc.id), doc])).values()];
    const docsPorOperacion = new Map();
    for (const doc of documentos) agregarGrupo(docsPorOperacion, claveOperacion(doc), doc);
    const descuentosPorDoc = new Map();
    const ordenPorId = new Map(datos.ordenes.map(ord => [String(ord.id), ord]));
    const porCertificado = new Map();
    for (const doc of documentos) if (doc.certificado_id != null) agregarGrupo(porCertificado, String(doc.certificado_id), doc);
    for (const d of datos.descuentos) {
        if (normalizar(d.estado) !== 'APLICADO') continue;
        const orden = ordenPorId.get(String(d.orden_pago_id));
        const candidatos = d.facturacion_id != null ? [{ id: d.facturacion_id }]
            : (orden && docsPorOperacion.get(claveOperacion(orden))) || porCertificado.get(String(d.certificado_id)) || [];
        if (candidatos.length === 1) agregarGrupo(descuentosPorDoc, String(candidatos[0].id), d);
    }

    const lineasPorOperacion = new Map();
    for (const linea of new Map(datos.lineas.map(l => [String(l.id), l])).values()) {
        agregarGrupo(lineasPorOperacion, 'OP-' + linea.operacion_id, linea);
    }
    for (const linea of new Map(datos.ventasDirectas.map(l => [String(l.id) + ':' + l.detalle_id, l])).values()) {
        if (linea.detalle_id) agregarGrupo(lineasPorOperacion, 'VD-' + linea.id, { ...linea, importe_total: linea.importe_detalle });
    }
    const sedes = new Map(datos.sedes.map(sede => [String(sede.planta_key), sede.planta_nombre]));
    const porSede = new Map(), porUsuario = new Map(), porTipo = new Map(), porOperacion = new Map();
    const cantidadesTipo = new Map(), unidadesPorUsuario = new Map(), registrados = new Set();
    const emisores = new Set(documentos.map(doc => String(doc.usuario_emisor || doc.usuario_emisor_creacion || '').trim()).filter(Boolean));
    let bruto = 0, descuentos = 0, ajustes = 0, neto = 0, comprobantes = 0, cortesias = 0;
    const certificadosPorEmisor = new Set();

    for (const doc of documentos) {
        const usuario = String(doc.usuario_emisor || doc.usuario_emisor_creacion || '').trim();
        if (emisor && usuario !== emisor) continue;
        const documento = centimos(doc.importe_total);
        const aplicados = descuentosPorDoc.get(String(doc.id)) || [];
        const descuento = aplicados.reduce((suma, d) => suma + centimos(d.importe_descuento), 0);
        const anulado = doc.baja_aceptada === true || doc.nota_anulacion_total_aceptada === true
            || (normalizar(doc.estado) === 'ANULADO' && doc.aceptada_sunat === true);
        const ajuste = anulado ? documento : Math.min(documento, centimos(doc.nota_credito_parcial_total));
        const importe = documento - ajuste;
        const cortesia = documento === 0 && (descuento > 0 || /CORTES|DESCUENTO_TALLER/.test(normalizar(doc.codigo_descuento_snapshot)));
        const sedeClave = String(doc.planta_key);
        const sede = sedes.get(sedeClave) || sedeClave;
        const op = claveOperacion(doc) || 'F-' + doc.id;
        const lineas = lineasPorOperacion.get(op) || [];
        const pesos = new Map();
        const prefijo = usuario + '\0';
        for (const linea of lineas) {
            const tipo = tipoLinea(linea);
            const id = tipo === 'certificados' ? linea.certificado_id : tipo === 'duplicados' ? linea.duplicado_id : linea.detalle_id || linea.id;
            const clave = tipo + ':' + op + ':' + id;
            if (!registrados.has(clave)) {
                registrados.add(clave);
                // Una venta de inventario anulada no cuenta como unidades vendidas; su importe ya sale por el ajuste.
                const cantidad = ['certificados', 'duplicados'].includes(tipo) ? 1 : anulado ? 0 : Number(linea.cantidad) || 1;
                sumar(cantidadesTipo, tipo, cantidad);
                sumar(unidadesPorUsuario, prefijo + tipo, cantidad);
            }
            sumar(pesos, tipo, centimos(linea.importe_total));
            if (linea.certificado_id) certificadosPorEmisor.add(String(linea.certificado_id));
        }
        if (!pesos.size) {
            const tipo = doc.certificado_id == null ? 'productos' : 'certificados';
            pesos.set(tipo, documento);
            if (!registrados.has(tipo + ':' + op)) {
                registrados.add(tipo + ':' + op);
                sumar(cantidadesTipo, tipo, 1);
                sumar(unidadesPorUsuario, prefijo + tipo, 1);
            }
        }
        if (doc.certificado_id != null) certificadosPorEmisor.add(String(doc.certificado_id));
        for (const [tipo, monto] of repartir(importe, [...pesos])) sumar(porTipo, tipo, monto);
        if (!porSede.has(sedeClave)) porSede.set(sedeClave, { sede, bruto: 0, descuentos: 0, ajustes: 0, neto: 0 });
        const resumenSede = porSede.get(sedeClave);
        resumenSede.bruto += documento + descuento;
        resumenSede.descuentos += descuento;
        resumenSede.ajustes += ajuste;
        resumenSede.neto += importe;
        if (!porUsuario.has(usuario)) porUsuario.set(usuario, { usuario, comprobantes: 0, neto: 0 });
        porUsuario.get(usuario).comprobantes++;
        porUsuario.get(usuario).neto += importe;
        if (!porOperacion.has(op)) porOperacion.set(op, { clave: op, sede, fecha: doc.fecha_fiscal,
            bruto: 0, descuentos: 0, ajustes: 0, neto: 0, comprobantes: 0, documentos: [] });
        const unidad = porOperacion.get(op);
        unidad.bruto += documento + descuento;
        unidad.descuentos += descuento;
        unidad.ajustes += ajuste;
        unidad.neto += importe;
        unidad.comprobantes++;
        unidad.documentos.push(String(doc.id));
        bruto += documento + descuento;
        descuentos += descuento;
        ajustes += ajuste;
        neto += importe;
        comprobantes++;
        if (cortesia) cortesias++;
    }
    const convertir = fila => ({ ...fila, bruto: dinero(fila.bruto), descuentos: dinero(fila.descuentos), ajustes: dinero(fila.ajustes), neto: dinero(fila.neto) });
    const pagosPorOperacion = new Map();
    for (const orden of datos.ordenes) {
        if (!['BORRADOR', 'ANULADO', 'CANCELADO'].includes(normalizar(orden.estado))) {
            sumar(pagosPorOperacion, claveOperacion(orden), centimos(orden.importe_pagado));
        }
    }
    let cobrado = 0;
    const operaciones = [...porOperacion.values()].map(fila => {
        const pagado = Math.min(fila.neto, pagosPorOperacion.get(fila.clave) || 0);
        cobrado += pagado;
        return { ...convertir(fila), cobrado: dinero(pagado), saldo: dinero(fila.neto - pagado) };
    });
    const certificaciones = new Set(datos.certificadosEmitidos.filter(c => !emisor || certificadosPorEmisor.has(String(c.id))).map(c => String(c.id)));
    return {
        totales: { bruto: dinero(bruto), descuentos: dinero(descuentos), ajustes: dinero(ajustes),
            reducciones: dinero(descuentos + ajustes), neto: dinero(neto), comprobantes, certificados: certificaciones.size, cortesias,
            cobrado: dinero(cobrado), saldo: dinero(neto - cobrado) },
        sedes: [...porSede.values()].sort((a, b) => b.neto - a.neto).map(convertir),
        usuarios: [...porUsuario.values()].sort((a, b) => b.neto - a.neto).map(({ usuario, comprobantes, neto: monto }) => ({
            usuario, comprobantes, neto: dinero(monto),
            certificados: unidadesPorUsuario.get(usuario + '\0certificados') || 0,
            duplicados: unidadesPorUsuario.get(usuario + '\0duplicados') || 0,
            productos: INVENTARIO.reduce((suma, id) => suma + (unidadesPorUsuario.get(usuario + '\0' + id) || 0), 0)
        })),
        inventario: { cantidad: INVENTARIO.reduce((suma, id) => suma + (cantidadesTipo.get(id) || 0), 0),
            neto: dinero(INVENTARIO.reduce((suma, id) => suma + (porTipo.get(id) || 0), 0)) },
        // «Otras hojas» sólo aparece si hay productos antiguos con ese nombre: no son hojas con correlativo.
        tipos: Object.entries(categorias).filter(([id]) => id !== 'hojas' || cantidadesTipo.get(id)).map(([id, tipo]) => ({
            id, tipo, cantidad: cantidadesTipo.get(id) || 0, neto: dinero(porTipo.get(id) || 0),
            participacion: neto ? (porTipo.get(id) || 0) * 100 / neto : 0
        })),
        emisores: [...emisores].sort((a, b) => a.localeCompare(b)),
        operaciones
    };
}

module.exports = { calcularVentasEmitidas };

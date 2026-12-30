const test = require('node:test');
const assert = require('node:assert/strict');
const { calcularVentasEmitidas } = require('../services/faregas-ventas-emitidas.service');

const doc = (id, total, extra = {}) => ({
    id, operacion_id: id, importe_total: total, en_periodo_emision: true, fecha_fiscal: '2026-12-10',
    estado: 'PENDIENTE_SUNAT', enlace_pdf: 'fixture', tipo_comprobante: 'BOLETA', serie: 'B001',
    numero: id, planta_key: 98, usuario_emisor_creacion: 'emisor', ...extra
});
const linea = (id, extra = {}) => ({ id, operacion_id: id, certificado_id: id, cantidad: 1, ...extra });
const datos = () => ({
    comprobantes: [], lineas: [], ventasDirectas: [], sedes: [{ planta_key: 98, planta_nombre: 'Sede QA' }],
    ordenes: [], descuentos: [], certificadosEmitidos: []
});

test('excluye operaciones sin comprobante, borradores, rechazos y documentos fuera de fecha fiscal', () => {
    const d = datos();
    d.comprobantes = [doc(1, 80), doc(2, 80, { estado: 'BORRADOR' }), doc(3, 80, { estado: 'RECHAZADO' }),
        doc(4, 80, { en_periodo_emision: false }), doc(5, 80, { enlace_pdf: null })];
    d.lineas = [linea(1), linea(1, { id: 99, tipo_item: 'PRODUCTO', certificado_id: null }), linea(6)];
    d.ordenes = [{ operacion_id: 6, importe_pagado: 50 }];
    const resultado = calcularVentasEmitidas(d);
    assert.equal(resultado.totales.comprobantes, 1);
    assert.equal(resultado.totales.neto, 80);
    assert.equal(resultado.totales.cobrado, 0);
    assert.equal(resultado.totales.saldo, 80);
});

test('reconcilia el escenario de referencia con documentos y unidades únicos', () => {
    const d = datos();
    const montos = [80, 70, 80, 0, 50, 180, 80, 90, 80, 100];
    d.comprobantes = montos.map((total, i) => doc(i + 1, total, { usuario_emisor_creacion: i < 5 ? 'ana' : 'luis' }));
    d.certificadosEmitidos = [1, 2, 3, 4, 7, 8, 9, 10].map(id => ({ id }));
    d.lineas = montos.map((importe_total, i) => linea(i + 1, { importe_total }));
    d.lineas[4] = linea(5, { certificado_id: null, duplicado_id: 3, importe_total: 50 });
    d.lineas[5] = linea(6, { certificado_id: null, tipo_item: 'PRODUCTO', importe_total: 180 });
    d.lineas.push({ ...d.lineas[0] });
    d.ordenes = montos.map((m, i) => ({ operacion_id: i + 1, importe_pagado: [2, 6].includes(i) ? 0 : m }));
    d.descuentos = [ { facturacion_id: 2, estado: 'APLICADO', importe_descuento: 10 },
        { facturacion_id: 4, estado: 'APLICADO', importe_descuento: 180 } ];
    const venta = calcularVentasEmitidas(d);
    assert.deepEqual(venta.totales, { bruto: 1000, descuentos: 190, ajustes: 0, reducciones: 190, neto: 810,
        cobrado: 650, saldo: 160, comprobantes: 10, certificados: 8, cortesias: 1 });
    assert.deepEqual(venta.tipos.map(tipo => [tipo.id, tipo.neto]), [['certificados', 580], ['duplicados', 50], ['hojas_gnv', 0], ['hojas_glp', 0], ['hojas_conformidad', 0], ['productos', 180]]);
    assert.deepEqual(venta.inventario, { cantidad: 1, neto: 180 });
    for (const grupo of [venta.sedes, venta.usuarios, venta.tipos, venta.operaciones]) {
        assert.equal(grupo.reduce((suma, fila) => suma + fila.neto, 0), 810);
    }
    assert.equal(calcularVentasEmitidas(d, 'ana').totales.comprobantes, 5);
});

test('una baja efectiva absorbe la NC de la misma venta y una solicitud pendiente no descuenta', () => {
    const d = datos();
    d.comprobantes = [doc(1, 80, { nota_credito_parcial_total: 20 }),
        doc(2, 80, { baja_aceptada: true, nota_credito_parcial_total: 35 }),
        doc(3, 80, { nota_anulacion_total_aceptada: true, nota_credito_parcial_total: 35 }),
        doc(4, 80, { estado_solicitud_anulacion: 'PENDIENTE', estado_nota_credito: 'PENDIENTE' })];
    d.lineas = [linea(1, { importe_total: 80 }), linea(2), linea(3), linea(4)];
    const { totales, operaciones } = calcularVentasEmitidas(d);
    assert.equal(totales.ajustes, 180);
    assert.deepEqual(operaciones.map(op => op.neto), [60, 0, 0, 80]);
});

test('distribuye el documento mixto por líneas reales y conserva hasta el último céntimo', () => {
    const d = datos();
    d.comprobantes = [doc(1, 130, { nota_credito_parcial_total: 0.01 })];
    d.lineas = [linea(1, { importe_total: 80 }), linea(1, { id: 2, tipo_item: 'PRODUCTO',
        certificado_id: null, categoria: 'HOJAS', importe_total: 50 })];
    const { tipos, totales } = calcularVentasEmitidas(d);
    assert.equal(totales.neto, 129.99);
    assert.deepEqual(tipos.filter(tipo => tipo.neto).map(tipo => [tipo.id, tipo.neto]), [['certificados', 79.99], ['hojas', 50]]);
});

test('las hojas para venta se cuentan por tipo y una venta que cruza dos lotes no se duplica', () => {
    const d = datos();
    d.comprobantes = [doc(1, 130), doc(2, 24)];
    d.lineas = [linea(1, { id: 1, certificado_id: null, tipo_item: 'PRODUCTO', hoja_tipo: 'GNV', cantidad: 10, importe_total: 50 }),
        linea(1, { id: 2, certificado_id: null, tipo_item: 'PRODUCTO', hoja_tipo: 'GNV', cantidad: 10, importe_total: 80 }),
        linea(2, { id: 3, certificado_id: null, tipo_item: 'PRODUCTO', hoja_tipo: 'CONFORMIDAD', cantidad: 3, importe_total: 24 })];
    const { tipos, totales, inventario } = calcularVentasEmitidas(d);
    assert.deepEqual(tipos.filter(tipo => tipo.cantidad).map(tipo => [tipo.id, tipo.cantidad, tipo.neto]), [['hojas_gnv', 20, 130], ['hojas_conformidad', 3, 24]]);
    assert.deepEqual([inventario, totales.neto], [{ cantidad: 23, neto: 154 }, 154]);
});

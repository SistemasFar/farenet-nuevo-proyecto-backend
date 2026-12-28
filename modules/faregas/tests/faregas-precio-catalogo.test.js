const test = require('node:test');
const assert = require('node:assert/strict');
const { derivarPrecios, resolverPreciosProducto } = require('../services/faregas-precio-catalogo.service');

test('gravado: 40.00 da 33.90 sin IGV, 6.10 de IGV y 40.00 referencial', () => {
    assert.deepEqual(derivarPrecios(40, '10'), { precio_unitario: 33.9, precio_referencia: 40, valor_referencial_unitario: 40, igv: 6.1, tasa: 18 });
});
test('la base más el IGV siempre cuadra con el precio de venta', () => {
    for (let c = 1; c <= 60000; c += 7) {
        const p = derivarPrecios(c / 100, '10');
        assert.equal(Math.round((p.precio_unitario + p.igv) * 100), c);
        assert.ok(Math.abs(p.precio_unitario - c / 118) <= 0.0051, String(c));
    }
});
test('exonerado, inafecto, gratuito y exportación no llevan 18 %', () => {
    for (const codigo of ['20', '30', '21', '31', '11', '40']) assert.deepEqual(derivarPrecios(40, codigo), { precio_unitario: 40, precio_referencia: 40, valor_referencial_unitario: 40, igv: 0, tasa: 0 });
    assert.equal(derivarPrecios(104, '17').precio_unitario, 100);
    assert.throws(() => derivarPrecios(40, '99'), { status: 400, codigo: 'AFECTACION_IGV_INVALIDA' });
    assert.throws(() => derivarPrecios(40, null), { status: 400 });
});
test('el servidor calcula, rechaza lo que no cuadra y conserva lo que no se tocó', () => {
    const base = { tipo_afectacion_igv: '10', precio_unitario: null, precio_referencia: 40, valor_referencial_unitario: null };
    assert.equal(resolverPreciosProducto(base).precio_unitario, 33.9);
    assert.throws(() => resolverPreciosProducto({ ...base, precio_unitario: 40 }), { codigo: 'PRECIOS_INCONSISTENTES' });
    assert.throws(() => resolverPreciosProducto({ ...base, precio_referencia: null, precio_unitario: 33.9 }), { codigo: 'PRECIO_VENTA_REQUERIDO' });
    const antiguo = { tipo_afectacion_igv: '10', precio_unitario: '50.0000', precio_referencia: '50.0000', valor_referencial_unitario: null };
    const enviado = { tipo_afectacion_igv: '10', precio_unitario: 50, precio_referencia: 50, valor_referencial_unitario: null };
    assert.deepEqual(resolverPreciosProducto(enviado, antiguo), { precio_unitario: 50, precio_referencia: 50, valor_referencial_unitario: null });
    assert.deepEqual(resolverPreciosProducto({ ...enviado, precio_referencia: 59 }, antiguo), { precio_unitario: 50, precio_referencia: 59, valor_referencial_unitario: 59 });
    assert.equal(resolverPreciosProducto({ ...enviado, tipo_afectacion_igv: '20', precio_unitario: 50 }, antiguo).precio_unitario, 50);
    assert.deepEqual(resolverPreciosProducto({ ...enviado, precio_unitario: null, precio_referencia: null }, antiguo), { precio_unitario: null, precio_referencia: null, valor_referencial_unitario: null });
});

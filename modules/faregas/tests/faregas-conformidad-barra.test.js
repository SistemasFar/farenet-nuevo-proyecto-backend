const test = require('node:test');
const assert = require('node:assert/strict');
const generarConformidad = require('../templates/conformidad.template');

const TITULO = 'RECTIFICACION DE CARACTERISTICAS REGISTRABLES:';
const generar = (caracteristica, opciones = {}, vehiculo = {}) => generarConformidad({
    cabecera: { numero_certificado: 'DG-39-000424', fecha_emision: '2026-11-10', cliente_nombre: 'CLIENTE' },
    vehiculo: { placa: 'ABC-123', categoria: 'N1', ...vehiculo },
    conformidad: { tipo_conformidad: 'MODIFICACION', marca_modificacion: true, caracteristica_registrable: caracteristica },
    titulares: [{ nombre_razon_social: 'PROPIETARIO' }]
}, opciones);

for (const modo of ['PREVIEW', 'EMITIDO']) {
    test(`${modo}: la barra no se agrega sola`, () => {
        const html = generar('CAMBIO DE MOTOR', { modo });
        assert.ok(html.includes(`${TITULO} CAMBIO DE MOTOR`));
        assert.ok(!html.includes(`${TITULO} /`));
    });
    test(`${modo}: la barra escrita por el usuario se conserva, al inicio o en medio`, () => {
        assert.ok(generar('/CAMBIO DE MOTOR', { modo }).includes(`${TITULO} /CAMBIO DE MOTOR`));
        assert.ok(generar('MOTOR / COLOR', { modo }).includes(`${TITULO} MOTOR / COLOR`));
    });
    test(`${modo}: asientos y pasajeros salen con dos dígitos`, () => {
        const html = generar('X', { modo }, { nro_asientos: 2, nro_pasajeros: 1, numero_asientos: 2, numero_pasajeros: 1, asientos: 2, pasajeros: 1 });
        assert.match(html, />\s*02\s*\/\s*01\s*<|>\s*02\s*</);
    });
}

test('un certificado histórico sin documento guardado se regenera como se emitió', () => {
    assert.ok(generar('CAMBIO DE MOTOR', { modo: 'EMITIDO', barraHistorica: true }).includes(`${TITULO} /CAMBIO DE MOTOR`));
    assert.ok(generar('/CAMBIO DE MOTOR', { modo: 'EMITIDO', barraHistorica: true }).includes(`${TITULO} /CAMBIO DE MOTOR`));
});

// Propietario principal sin documento (simplificación 2026-12-18): solo el nombre completo es obligatorio para el primero;
// los propietarios adicionales siguen exigiendo DNI o RUC válido. No toca la base de datos.
const test = require('node:test');
const assert = require('node:assert/strict');
const { validarDatosTitularCompletos } = require('../services/faregas-certificados.service')._private;

const campos = (fn) => {
    try {
        fn();
        return [];
    } catch (e) {
        assert.equal(e.message, 'TITULAR_DATOS_INCOMPLETOS');
        assert.equal(e.statusCode, 400);
        return e.detalles.campos;
    }
};

test('el propietario principal solo exige el nombre completo', () => {
    assert.deepEqual(campos(() => validarDatosTitularCompletos({ nombreRazonSocial: 'JUAN PEREZ' }, true)), []);
    assert.deepEqual(campos(() => validarDatosTitularCompletos({ nombreRazonSocial: 'JUAN PEREZ', tipoDocumento: '', nroDocumento: '' }, true)), []);
    assert.deepEqual(campos(() => validarDatosTitularCompletos({ nombreRazonSocial: '  ' }, true)), ['nombreRazonSocial']);
});

test('si el principal informa un documento, se valida igual que antes (no se acepta uno incompleto)', () => {
    assert.deepEqual(campos(() => validarDatosTitularCompletos({ nombreRazonSocial: 'A', tipoDocumento: 'DNI', nroDocumento: '12345678' }, true)), []);
    assert.deepEqual(campos(() => validarDatosTitularCompletos({ nombreRazonSocial: 'A', tipoDocumento: 'DNI', nroDocumento: '123' }, true)), ['nroDocumento']);
    assert.deepEqual(campos(() => validarDatosTitularCompletos({ nombreRazonSocial: 'A', nroDocumento: '12345678' }, true)), ['tipoDocumento']);
    assert.deepEqual(campos(() => validarDatosTitularCompletos({ nombreRazonSocial: 'A', tipoDocumento: 'RUC', nroDocumento: '2010007097' }, true)), ['nroDocumento']);
});

test('los propietarios adicionales siguen exigiendo DNI o RUC', () => {
    assert.deepEqual(campos(() => validarDatosTitularCompletos({ nombreRazonSocial: 'B' }, false)), ['tipoDocumento', 'nroDocumento']);
    assert.deepEqual(campos(() => validarDatosTitularCompletos({ nombreRazonSocial: 'B', tipoDocumento: 'RUC', nroDocumento: '20100070970' }, false)), []);
    assert.deepEqual(campos(() => validarDatosTitularCompletos({ nombreRazonSocial: 'B', tipoDocumento: 'CE', nroDocumento: '123' }, false)), ['tipoDocumento']);
});

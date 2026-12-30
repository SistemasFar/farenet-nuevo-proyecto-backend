'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { hoyLocal, normalizarRangoFechas } = require('../services/faregas-paginacion.rules');

test('el día por defecto de los listados es el de Lima, también después de las 7 p. m.', () => {
    assert.equal(hoyLocal(new Date('2026-12-30T00:30:00Z')), '2026-12-29');
    assert.equal(hoyLocal(new Date('2026-12-30T04:59:59Z')), '2026-12-29');
    assert.equal(hoyLocal(new Date('2026-12-30T05:00:00Z')), '2026-12-30');
    const hoy = hoyLocal();
    const rango = normalizarRangoFechas({});
    assert.deepEqual([rango.fechaDesde, rango.fechaHasta], [hoy, hoy]);
});

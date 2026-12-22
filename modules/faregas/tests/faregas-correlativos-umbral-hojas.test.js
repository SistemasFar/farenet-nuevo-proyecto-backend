const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluarAlertas } = require('../services/faregas-correlativos-kardex.service');

const evaluar = async ({ hojas, numeros, anterior = 'VERDE', repuesto = false }) => {
    const alertas = [];
    const cliente = { query: async (sql, args) => {
        if (sql.includes('SELECT recurso, saldo')) return { rows: [
            { recurso: 'HOJA', saldo: hojas, reservado: 0, nivel_alertado: anterior, ciclo: 3 },
            { recurso: 'CORRELATIVO', saldo: numeros, reservado: 0, nivel_alertado: 'VERDE', ciclo: 3 }
        ] };
        if (sql.includes('INSERT INTO fg_correlativo_alerta')) alertas.push(args);
        return { rows: [] };
    } };
    await evaluarAlertas(cliente, 'QA', '41', { propagar: true, repuestos: repuesto ? ['HOJA'] : [] });
    return alertas;
};

test('la alerta de hojas distingue 19/20/39/40 y no utiliza el saldo de números', async () => {
    for (const [hojas, numeros, esperado] of [[19, 90, 'ROJO'], [20, 0, 'AMBAR'], [39, 1, 'AMBAR'], [40, 0, null]]) {
        const [alerta] = await evaluar({ hojas, numeros });
        assert.equal(alerta?.[4] ?? null, esperado);
        if (alerta) assert.equal(alerta[5], hojas);
    }
});

test('una reposición dentro de la misma banda no duplica el aviso', async () => {
    assert.deepEqual(await evaluar({ hojas: 30, numeros: 0, anterior: 'AMBAR', repuesto: true }), []);
    assert.deepEqual(await evaluar({ hojas: 12, numeros: 99, anterior: 'ROJO', repuesto: true }), []);
    const [alerta] = await evaluar({ hojas: 4, numeros: 20, anterior: 'AMBAR' });
    assert.equal(alerta[0], 'QA|41|HOJA|3|ROJO');
});

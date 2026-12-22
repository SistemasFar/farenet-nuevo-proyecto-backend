// El código nuevo debe funcionar igual que antes mientras la base no tenga la migración 016.
const test = require('node:test');
const assert = require('node:assert/strict');
const kardex = require('../services/faregas-correlativos-kardex.service');

test('sin la migración 016 ningún paso del cobro o la emisión consulta las tablas nuevas', async () => {
    kardex._reiniciarCacheInstalacion();
    const consultas = [];
    const client = { query: async (sql) => {
        consultas.push(sql);
        if (/to_regclass/.test(sql)) return { rows: [{ kardex_instalado: false }], rowCount: 1 };
        assert.doesNotMatch(sql, /fg_correlativo_(sede_config|tipo_config|reserva|movimiento|saldo|alerta|numero_inutilizado)/);
        return { rows: [], rowCount: 0 };
    } };
    assert.equal(await kardex.reservar(client, 1, { usuario: 'u', origen: 'COBRO' }), null);
    assert.equal(await kardex.exigirCupo(client, { id: 1, planta_key: 'P' }), null);
    assert.equal(await kardex.liberarSiCorresponde(client, 1, 'COBRO_REVERTIDO', 'u'), false);
    assert.equal(await kardex.registrarAnulacion(client, 1, 'u', 'm'), undefined);
    assert.ok(consultas.every((sql) => /to_regclass/.test(sql)), 'solo se comprueba si la migración existe');
});

const test = require('node:test');
const assert = require('node:assert/strict');

test('el backend aplica sede/rango y devuelve relaciones comerciales para el consolidado', async () => {
    const databasePath = require.resolve('../../../config/database');
    const servicePath = require.resolve('../services/faregas-reporte-financiero.service');
    const calls = [];
    require.cache[databasePath] = { id: databasePath, filename: databasePath, loaded: true, exports: {
        query: async (sql, params) => { calls.push({ sql, params }); return sql.includes("AS ventas_netas")
            ? { rows: [{ brutos: 100, devoluciones: 30, ventas_netas: 80, saldo_a_favor: 10, historicos_pendientes: 25, cantidad_historicos_pendientes: 1 }], rowCount: 1 }
            : { rows: [], rowCount: 0 }; }
    } };
    delete require.cache[servicePath];
    const service = require(servicePath);
    const result = await service.obtenerReporteFinanciero({
        plantasAutorizadas: ['98'], plantasFiltro: ['98'],
        desde: '2026-10-08', hasta: '2026-11-06', username: 'tester'
    });
    const mainCalls = calls.filter((c) => !c.sql.includes('information_schema'));
    assert.equal(mainCalls.length, 13);
    assert.ok(mainCalls.some((call) => /SELECT id FROM fg_certificado[\s\S]+estado = 'EMITIDO'/.test(call.sql)));
    assert.deepEqual(result.caja, { cobrosBrutos: 100, devoluciones: 30, cobrosNetos: 70, ventasNetas: 80, saldoAFavor: 10, historicosPendientes: 25, cantidadHistoricosPendientes: 1 });
    mainCalls.forEach((call) => assert.deepEqual(call.params[0], ['98']));
    assert.match(mainCalls[0].sql, /oc\.fecha_creacion >= \$2::timestamptz/);
    assert.match(mainCalls[1].sql, /fg_operacion_detalle_chip/);
    assert.match(mainCalls[1].sql, /cert\.numero_certificado/);
    assert.match(mainCalls[1].sql, /fg_certificado_duplicado/);
    assert.match(mainCalls[1].sql, /duplicado_tipo_nombre/);
    assert.match(mainCalls[3].sql, /baja_aceptada/);
    assert.match(mainCalls[3].sql, /nota_anulacion_total_aceptada/);
    assert.match(mainCalls[3].sql, /nota_credito_parcial_total/);
    assert.match(mainCalls[3].sql, /fg_documento_electronico_operacion/);
    assert.match(mainCalls[3].sql, /deo\.operacion = 'EMITIR'/);
    assert.match(mainCalls[3].sql, /fecha_hora_emision_nota_credito/);
    assert.match(mainCalls[3].sql, /usuario_autorizador_anulacion/);
    assert.match(mainCalls[3].sql, /usuario_autorizador_nota_credito/);
    assert.match(mainCalls[3].sql, /fg_nota_credito_trabajo/);
    assert.match(mainCalls[3].sql, /s\.usuario_decision/);
    assert.match(mainCalls[3].sql, /cuotas_count/);
    assert.match(mainCalls[4].sql, /formapago_key/);
    assert.deepEqual(result.metadatos.plantas, ['98']);
    assert.equal(result.metadatos.desde, '2026-10-08');
    assert.equal(result.metadatos.hasta, '2026-11-06');
});

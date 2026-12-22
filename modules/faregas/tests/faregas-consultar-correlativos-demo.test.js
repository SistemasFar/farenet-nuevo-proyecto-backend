const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');

const {
    crearHttpClientSoloConsulta,
    cargarPoliticaAislada,
    consultarCorrelativosDemo
} = require('../instalacion/nubefact_demo/Consultar-CorrelativosDemo.cjs');
const nubefactService = require('../../../services/integrations/nubefact.service');
const { _private: guardPrivate } = require('../services/faregas-nubefact-correlativo-guard.service');

const BACKEND_ROOT = path.resolve(__dirname, '../../..');
const POLICY_PATH = path.join(BACKEND_ROOT, 'modules/faregas/services/faregas-nubefact-demo.policy.js');

function conEntornoDemo(overrides, fn) {
    const base = {
        FAREGAS_NUBEFACT_DEMO_COMPARTIDO: 'true',
        FAREGAS_NUBEFACT_DEMO_ONLY: 'false',
        FAREGAS_NUBEFACT_DEMO_AUTORIZADO: 'false',
        NUBEFACT_ENABLED: 'false',
        NUBEFACT_FAREGAS_DEMO_API_URL: 'https://api.nubefact.com/api/v1/demo-consulta-qa',
        NUBEFACT_FAREGAS_DEMO_TOKEN: 'token-demo-consulta-qa',
        NUBEFACT_FAREGAS_DEMO_RUC: '20521536463',
        NUBEFACT_FAREGAS_PRODUCCION_TOKEN: 'token-prod-diferente',
        NUBEFACT_FAREGAS_PRODUCCION_API_URL: 'https://api.nubefact.com/api/v1/prod-diferente'
    };
    const merged = { ...base, ...overrides };
    const prev = Object.fromEntries(Object.keys(merged).map(k => [k, process.env[k]]));
    Object.assign(process.env, merged);
    return Promise.resolve()
        .then(fn)
        .finally(() => {
            for (const [k, v] of Object.entries(prev)) {
                if (v === undefined) delete process.env[k];
                else process.env[k] = v;
            }
        });
}

test('el cliente HTTP de solo consulta prohíbe cualquier emisión o anulación antes de llamar a red', () => {
    const http = crearHttpClientSoloConsulta({
        post: () => assert.fail('Nunca debe invocar red para operaciones no permitidas.')
    });
    for (const op of ['generar_comprobante', 'generar_anulacion', 'consultar_anulacion', '']) {
        assert.throws(() => http.post('https://api.nubefact.com/api/v1/demo', { operacion: op }),
            { code: 'EMISION_PROHIBIDA_EN_CONSULTA' });
    }
});

test('rechaza RUC distinto de 20521536463, credenciales faltantes o compartidas con producción', async () => {
    const policy = cargarPoliticaAislada(POLICY_PATH, BACKEND_ROOT);
    const noRed = { post: () => assert.fail('No debe consultar red si las credenciales son inválidas.') };

    await conEntornoDemo({ NUBEFACT_FAREGAS_DEMO_RUC: '20999999991' }, async () => {
        await assert.rejects(consultarCorrelativosDemo({
            policy, nubefactService, guardPrivate, httpBase: noRed
        }), { code: 'NUBEFACT_DEMO_RUC_NO_AUTORIZADO' });
    });

    await conEntornoDemo({ NUBEFACT_FAREGAS_DEMO_TOKEN: '' }, async () => {
        await assert.rejects(consultarCorrelativosDemo({
            policy, nubefactService, guardPrivate, httpBase: noRed
        }), { code: 'NUBEFACT_DEMO_CREDENCIALES_NO_AUTORIZADAS' });
    });

    await conEntornoDemo({ NUBEFACT_FAREGAS_PRODUCCION_TOKEN: 'token-demo-consulta-qa' }, async () => {
        await assert.rejects(consultarCorrelativosDemo({
            policy, nubefactService, guardPrivate, httpBase: noRed
        }), { code: 'NUBEFACT_DEMO_CREDENCIAL_COMPARTIDA' });
    });

    await conEntornoDemo({ NUBEFACT_FAREGAS_DEMO_API_URL: 'http://inseguro.local/api' }, async () => {
        await assert.rejects(consultarCorrelativosDemo({
            policy, nubefactService, guardPrivate, httpBase: noRed
        }), { code: 'NUBEFACT_RUTA_EMPRESA_INVALIDA' });
    });
});

test('consulta las 4 series reales (FFF1/BBB1), detecta huecos y confirma 5 correlativos libres consecutivos sin emitir', async () => {
    const policy = cargarPoliticaAislada(POLICY_PATH, BACKEND_ROOT);
    // Escenario mixto:
    // - FACTURA FFF1 (tipo 1): ocupados 1..14 -> siguiente 15 (sin huecos)
    // - BOLETA BBB1 (tipo 2): ocupados 1, 2, 3, [4 libre = hueco!], 5, 6 -> la búsqueda binaria cae en 4 y la ventana de 5 detecta 5..6 y avanza a 7!
    // - NC FACTURA FFF1 (tipo 3): cuenta nueva, ninguno ocupado -> siguiente 1
    // - NC BOLETA BBB1 (tipo 3): ocupados 1..3 -> siguiente 4
    const ocupados = {
        '1:FFF1': new Set(Array.from({ length: 14 }, (_, i) => i + 1)),
        '2:BBB1': new Set([1, 2, 3, 5, 6]),
        '3:FFF1': new Set(),
        '3:BBB1': new Set([1, 2, 3])
    };
    const operacionesVistas = new Set();
    const httpMock = {
        async post(_url, data, config) {
            assert.equal(config.maxRedirects, 0);
            assert.equal(data.operacion, 'consultar_comprobante');
            operacionesVistas.add(data.operacion);
            const clave = `${data.tipo_de_comprobante}:${data.serie}`;
            if (ocupados[clave]?.has(data.numero)) {
                return { status: 200, data: { serie: data.serie, numero: data.numero, aceptada_por_sunat: false, enlace_del_pdf: 'https://demo.invalid/a.pdf' } };
            }
            return { status: 400, data: { errors: 'El documento no existe en NubeFact.' } };
        }
    };

    await conEntornoDemo({}, async () => {
        const res = await consultarCorrelativosDemo({
            policy, nubefactService, guardPrivate, httpBase: httpMock
        });
        assert.equal(res.ok, true);
        assert.equal(res.soloLectura, true);
        assert.equal(res.rucVerificado, '20521536463');
        assert.deepEqual([...operacionesVistas], ['consultar_comprobante']);

        const porTipo = Object.fromEntries(res.correlativos.map(c => [c.tipo, c]));
        assert.equal(porTipo.FACTURA.serie, 'FFF1');
        assert.equal(porTipo.FACTURA.siguiente, 15);
        assert.equal(porTipo.FACTURA.ventanaLibreVerificada, '15..19');
        assert.equal(porTipo.FACTURA.huecosDetectados, false);

        assert.equal(porTipo.BOLETA.serie, 'BBB1');
        assert.equal(porTipo.BOLETA.siguiente, 7);
        assert.equal(porTipo.BOLETA.ventanaLibreVerificada, '7..11');
        assert.equal(porTipo.BOLETA.huecosDetectados, true);

        assert.equal(porTipo.NOTA_CREDITO_FACTURA.serie, 'FFF1');
        assert.equal(porTipo.NOTA_CREDITO_FACTURA.siguiente, 1);
        assert.equal(porTipo.NOTA_CREDITO_FACTURA.ventanaLibreVerificada, '1..5');
        assert.equal(porTipo.NOTA_CREDITO_FACTURA.huecosDetectados, false);

        assert.equal(porTipo.NOTA_CREDITO_BOLETA.serie, 'BBB1');
        assert.equal(porTipo.NOTA_CREDITO_BOLETA.siguiente, 4);
        assert.equal(porTipo.NOTA_CREDITO_BOLETA.ventanaLibreVerificada, '4..8');
        assert.equal(porTipo.NOTA_CREDITO_BOLETA.huecosDetectados, false);
    });
});

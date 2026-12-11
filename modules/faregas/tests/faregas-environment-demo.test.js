const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { parse } = require('dotenv');
const { validateEnvironment } = require('../../../config/environment-validator');
const { obtenerSeriePrevista, reservarSiguiente } = require('../services/faregas-correlativos-nubefact.service');
const { verificarRangoDemoCompartido, consumirNumero } = require('../services/faregas-correlativos-sede.service');
const {
    verificarDocumentoCompartido,
    verificarDocumentoRelacionadoCompartido,
    obtenerCredenciales,
    protegerEmisionDemo,
    validarCredencialesDemo
} = require('../services/faregas-nubefact-demo.policy');
const { permiteLimpiezaDeDatosDePrueba, permiteLimpiezaLocalDeComprobantes } = require('../services/faregas-documento-tributario-policy');
const { _private: { verificarOperacionCompartida } } = require('../integrations/nubefact-faregas.client');

const plantilla = parse(readFileSync(path.join(__dirname, '../database/faregas-demo.env.example')));
const demo = {
    ...plantilla,
    FAREGAS_NUBEFACT_DEMO_COMPARTIDO: 'false',
    DB_HOST: '127.0.0.1',
    DB_PORT: '55432',
    DB_USER: 'usuario_qa_sintetico',
    DB_PASSWORD: 'contrasena_sintetica'
};

test('DEMO compartido bloquea limpiezas y valida facturas, boletas, notas de crédito y anulaciones DEMO', t => {
    const clave = 'FAREGAS_NUBEFACT_DEMO_COMPARTIDO';
    const anterior = process.env[clave];
    process.env[clave] = 'true';
    t.after(() => {
        if (anterior === undefined) delete process.env[clave];
        else process.env[clave] = anterior;
    });
    assert.equal(permiteLimpiezaDeDatosDePrueba('DEMO'), false);
    assert.equal(permiteLimpiezaLocalDeComprobantes('DEMO'), false);
    const base = {
        operacion: 'generar_comprobante',
        enviar_automaticamente_a_la_sunat: false,
        enviar_automaticamente_al_cliente: false
    };
    for (const tipo of [1, 2, 3]) {
        assert.doesNotThrow(() => verificarOperacionCompartida('emitirComprobante', { ...base, tipo_de_comprobante: tipo }));
    }
    assert.doesNotThrow(() => verificarOperacionCompartida('consultarComprobante', {}));
    assert.doesNotThrow(() => verificarOperacionCompartida('consultarAnulacion', {}));
    assert.doesNotThrow(() => verificarOperacionCompartida('generarAnulacion', {
        tipoDeComprobante: 2, serie: 'BQA1', numero: 1, motivo: 'ERROR EN EMISION DEMO'
    }));
    assert.doesNotThrow(() => verificarOperacionCompartida('generarAnulacion', {
        tipoDeComprobante: 1, serie: 'FQA1', numero: 2, motivo: 'ANULACION DEMO'
    }));
    assert.doesNotThrow(() => verificarOperacionCompartida('generarAnulacion', {
        tipoDeComprobante: 3, serie: 'FCQ1', numero: 1, motivo: 'ANULACION NC DEMO'
    }));
    for (const datos of [
        {},
        { ...base, tipo_de_comprobante: 4 },
        { ...base, tipo_de_comprobante: 1, enviar_automaticamente_al_cliente: true },
        { ...base, tipo_de_comprobante: 2, enviar_automaticamente_a_la_sunat: true }
    ]) {
        assert.throws(() => verificarOperacionCompartida('emitirComprobante', datos),
            { code: 'NUBEFACT_OPERACION_DEMO_NO_AUTORIZADA' });
    }
    for (const bajaInvalida of [
        {},
        { tipoDeComprobante: 4, serie: 'FD01', numero: 1, motivo: 'NO PERMITIDO' },
        { tipoDeComprobante: 1, serie: 'X001', numero: 1, motivo: 'SERIE INVALIDA' },
        { tipoDeComprobante: 2, serie: 'BQA1', numero: 0, motivo: 'NUMERO INVALIDO' },
        { tipoDeComprobante: 2, serie: 'BQA1', numero: 1, motivo: '' }
    ]) {
        assert.throws(() => verificarOperacionCompartida('generarAnulacion', bajaInvalida),
            { code: 'NUBEFACT_OPERACION_DEMO_NO_AUTORIZADA' });
    }
});

function validarCon(variables) {
    const valores = { ...demo, ...variables };
    const anteriores = new Map(Object.keys(valores).map(clave => [clave, process.env[clave]]));
    Object.assign(process.env, valores);
    try {
        validateEnvironment();
    } finally {
        for (const [clave, anterior] of anteriores) {
            if (anterior === undefined) delete process.env[clave];
            else process.env[clave] = anterior;
        }
    }
}

test('el perfil FAREGAS DEMO permite arrancar con la emisión deshabilitada y con V2', () => {
    assert.equal(plantilla.NUBEFACT_CORRELATIVOS_V2_ENABLED, 'true');
    assert.equal(plantilla.NUBEFACT_ENABLED, 'false');
    assert.equal(plantilla.FAREGAS_NUBEFACT_DEMO_AUTORIZADO, 'false');
    assert.equal(plantilla.NUBEFACT_DETRACCION_DECISION, 'PENDIENTE');
    assert.doesNotThrow(() => validarCon());
    assert.doesNotThrow(() => validarCon({ NUBEFACT_ENABLED: 'true', FAREGAS_NUBEFACT_DEMO_AUTORIZADO: 'true' }));
});

test('el modo estricto exige entornos DEMO y una base FAREGAS expresamente identificada', () => {
    assert.throws(() => validarCon({ DB_NAME: 'inspeccion', FAREGAS_NUBEFACT_DEMO_DATABASE: 'inspeccion' }), /inspeccion/);
    assert.throws(() => validarCon({ DB_NAME: 'farenet_demo', FAREGAS_NUBEFACT_DEMO_DATABASE: 'farenet_demo' }), /faregas_demo/);
    assert.throws(() => validarCon({ DB_NAME: 'faregas_demo_otra' }), /debe coincidir/);
    assert.throws(() => validarCon({ FAREGAS_NUBEFACT_DEMO_DATABASE: '' }), /debe coincidir/);
    assert.throws(() => validarCon({ APP_DATABASE_ENVIRONMENT: 'DESARROLLO' }), /exige APP_DATABASE_ENVIRONMENT=DEMO/);
    assert.throws(() => validarCon({
        APP_DATABASE_ENVIRONMENT: 'PRODUCCION', NUBEFACT_ENVIRONMENT: 'PRODUCCION'
    }), /exige APP_DATABASE_ENVIRONMENT=DEMO/);
});

test('el modo estricto bloquea el envío automático, la confirmación productiva y los fallbacks', () => {
    for (const clave of ['NUBEFACT_ENVIAR_SUNAT', 'NUBEFACT_ENVIAR_CLIENTE', 'NUBEFACT_PRODUCTION_CONFIRMED',
        'NUBEFACT_ALLOW_GLOBAL_FALLBACK', 'NUBEFACT_ALLOW_LEGACY_CREDENTIAL_KEYS', 'NUBEFACT_SIMULATION_ENABLED']) {
        assert.throws(() => validarCon({ [clave]: 'true' }), new RegExp(clave));
    }
    assert.throws(() => validarCon({ DB_HOST: '' }), /DB_HOST/);
});

test('los perfiles existentes conservan sus reglas de DEMO y producción', () => {
    const legacy = { FAREGAS_NUBEFACT_DEMO_ONLY: 'false', DB_NAME: 'farenet_demo', NUBEFACT_ENABLED: 'true' };
    assert.doesNotThrow(() => validarCon({ ...legacy, NUBEFACT_ENVIAR_SUNAT: 'true' }));
    assert.throws(() => validarCon(legacy), /NUBEFACT_ENVIAR_SUNAT debe ser true/);
    assert.throws(() => validarCon({
        ...legacy, NUBEFACT_ENVIAR_SUNAT: 'true', NUBEFACT_ENABLED: 'false'
    }), /NUBEFACT_ENABLED debe ser true/);
    assert.throws(() => validarCon({ ...legacy, DB_NAME: 'faregas_demo_qa', NUBEFACT_ENVIAR_SUNAT: 'true' }), /farenet_demo/);
    assert.doesNotThrow(() => validarCon({
        FAREGAS_NUBEFACT_DEMO_ONLY: 'false', APP_DATABASE_ENVIRONMENT: 'PRODUCCION',
        NUBEFACT_ENVIRONMENT: 'PRODUCCION', DB_NAME: 'inspeccion'
    }));
});

test('inspeccion admite preflight apagado y exige autorización completa para habilitar DEMO compartido', () => {
    const planValido = JSON.stringify({
        '98': {
            empresa: 'FAREGAS',
            ruc: '20521536463',
            credencial: 'FAREGAS',
            rangos: { '41': '149' },
            series: {
                FACTURA: '101',
                BOLETA: '102',
                NOTA_CREDITO_FACTURA: '103',
                NOTA_CREDITO_BOLETA: '104'
            }
        }
    });
    const compartido = {
        APP_DATABASE_ENVIRONMENT: 'DESARROLLO',
        DB_NAME: 'inspeccion',
        FAREGAS_NUBEFACT_DEMO_ONLY: 'false',
        FAREGAS_NUBEFACT_DEMO_COMPARTIDO: 'true',
        NUBEFACT_FAREGAS_DEMO_CREDENTIAL_ALIAS: ''
    };
    const autorizadoAuto = {
        ...compartido,
        NUBEFACT_ENABLED: 'true',
        FAREGAS_NUBEFACT_DEMO_AUTORIZADO: 'true',
        NUBEFACT_CORRELATIVOS_V2_ENABLED: 'true',
        NUBEFACT_DETRACCION_DECISION: 'POR_OPERACION',
        FAREGAS_DEMO_SEDES_JSON: ''
    };
    const autorizadoManual = {
        ...autorizadoAuto,
        NUBEFACT_DETRACCION_DECISION: 'NO_APLICA',
        FAREGAS_DEMO_SEDES_JSON: planValido
    };
    assert.doesNotThrow(() => validarCon(compartido));
    assert.doesNotThrow(() => validarCon(autorizadoAuto));
    assert.doesNotThrow(() => validarCon(autorizadoManual));
    assert.doesNotThrow(() => validarCon({ ...autorizadoAuto, NUBEFACT_DETRACCION_DECISION: 'APLICA' }));
    assert.throws(() => validarCon({ ...autorizadoAuto, FAREGAS_NUBEFACT_DEMO_AUTORIZADO: 'false' }), /NUBEFACT_DEMO_COMPARTIDO_NO_AUTORIZADO/);
    assert.throws(() => validarCon({ ...autorizadoAuto, NUBEFACT_CORRELATIVOS_V2_ENABLED: 'false' }), /NUBEFACT_CORRELATIVOS_V2_ENABLED/);
    assert.throws(() => validarCon({ ...autorizadoAuto, NUBEFACT_DETRACCION_DECISION: 'PENDIENTE' }), /NUBEFACT_DETRACCION_DECISION/);
    assert.throws(() => validarCon({ ...autorizadoAuto, FAREGAS_DEMO_SEDES_JSON: '{}' }), /FAREGAS_DEMO_SEDES_JSON/);
    assert.throws(() => validarCon({ ...autorizadoAuto, FAREGAS_DEMO_EMPRESAS_AUTORIZADAS: 'invalida-!' }), /FAREGAS_DEMO_EMPRESAS_AUTORIZADAS/);
    assert.throws(() => validarCon({ ...compartido, NUBEFACT_FAREGAS_DEMO_CREDENTIAL_ALIAS: 'CAMBRIDGE' }), /ALIAS/);
    for (const clave of ['NUBEFACT_ENVIAR_SUNAT', 'NUBEFACT_ENVIAR_CLIENTE', 'NUBEFACT_PRODUCTION_CONFIRMED',
        'NUBEFACT_SIMULATION_ENABLED', 'NUBEFACT_ALLOW_GLOBAL_FALLBACK', 'NUBEFACT_ALLOW_LEGACY_CREDENTIAL_KEYS']) {
        assert.throws(() => validarCon({ ...compartido, [clave]: 'true' }), new RegExp(clave));
        assert.throws(() => validarCon({ ...autorizadoAuto, [clave]: 'true' }), new RegExp(clave));
    }
    assert.throws(() => validarCon({ ...compartido, DB_HOST: '' }), /DB_HOST/);
    assert.throws(() => validarCon({ ...compartido, DB_NAME: 'faregas_demo_qa' }), /exige inspeccion/);
    assert.throws(() => validarCon({ ...compartido, FAREGAS_NUBEFACT_DEMO_ONLY: 'true' }), /modo estricto/);
    assert.throws(() => validarCon({ ...compartido, NUBEFACT_ENVIRONMENT: 'PRODUCCION' }), /DESARROLLO\/DEMO/);
});

test('DEMO compartido protege notas de crédito, anulaciones, consultas y reserva de series NC', async (t) => {
    const sede1 = {
        empresa: 'FAREGAS', ruc: '20521536463', credencial: 'FAREGAS',
        rangos: { '41': '149' },
        series: { FACTURA: '101', BOLETA: '102', NOTA_CREDITO_FACTURA: '103', NOTA_CREDITO_BOLETA: '104' }
    };
    const env = {
        FAREGAS_NUBEFACT_DEMO_ONLY: 'false',
        FAREGAS_NUBEFACT_DEMO_COMPARTIDO: 'true',
        FAREGAS_NUBEFACT_DEMO_AUTORIZADO: 'true',
        APP_DATABASE_ENVIRONMENT: 'DESARROLLO',
        DB_NAME: 'inspeccion',
        DB_USER: 'faregas_app_user',
        NUBEFACT_ENABLED: 'true',
        NUBEFACT_ENVIRONMENT: 'DEMO',
        NUBEFACT_CORRELATIVOS_V2_ENABLED: 'true',
        NUBEFACT_DETRACCION_DECISION: 'NO_APLICA',
        NUBEFACT_ENVIAR_SUNAT: 'false',
        NUBEFACT_ENVIAR_CLIENTE: 'false',
        NUBEFACT_PRODUCTION_CONFIRMED: 'false',
        NUBEFACT_SIMULATION_ENABLED: 'false',
        NUBEFACT_FAREGAS_DEMO_CREDENTIAL_ALIAS: '',
        FAREGAS_DEMO_SEDES_JSON: JSON.stringify({ '98': sede1 }),
        NUBEFACT_FAREGAS_DEMO_API_URL: 'https://api.nubefact.com/api/v1/demo-qa-compartido',
        NUBEFACT_FAREGAS_DEMO_TOKEN: 'token-demo-qa-compartido',
        NUBEFACT_FAREGAS_DEMO_RUC: '20521536463',
        NUBEFACT_FAREGAS_PRODUCCION_TOKEN: 'token-prod-diferente',
        NUBEFACT_FAREGAS_PRODUCCION_API_URL: 'https://api.nubefact.com/api/v1/prod-diferente'
    };
    const anterior = Object.fromEntries(Object.keys(env).map(clave => [clave, process.env[clave]]));
    Object.assign(process.env, env);
    t.after(() => {
        for (const [clave, valor] of Object.entries(anterior)) {
            if (valor === undefined) delete process.env[clave];
            else process.env[clave] = valor;
        }
    });

    const emisor = {
        environment: 'DEMO', rucEmisor: '20521536463', empresaKey: 'FAREGAS',
        empresaPropietariaKey: 'FAREGAS', credencialClave: 'FAREGAS', plantaKey: '98'
    };
    const facturaDemo = {
        tipo_comprobante: 'FACTURA', entorno_facturador: 'DEMO',
        serie_comprobante_id: 101, empresa_key: 'FAREGAS', ruc_emisor: '20521536463', planta_key: '98'
    };
    const notaDemo = {
        serie_comprobante_id: 103, empresa_key: 'FAREGAS', ruc_emisor: '20521536463'
    };

    assert.doesNotThrow(() => verificarDocumentoRelacionadoCompartido(facturaDemo, sede1, emisor));
    assert.doesNotThrow(() => verificarDocumentoRelacionadoCompartido(facturaDemo, sede1, emisor, { nota: notaDemo }));
    for (const caso of [
        () => verificarDocumentoRelacionadoCompartido({ ...facturaDemo, entorno_facturador: 'PRODUCCION' }, sede1, emisor),
        () => verificarDocumentoRelacionadoCompartido({ ...facturaDemo, entorno_facturador: null }, sede1, emisor),
        () => verificarDocumentoRelacionadoCompartido({ ...facturaDemo, serie_comprobante_id: 999 }, sede1, emisor),
        () => verificarDocumentoRelacionadoCompartido(facturaDemo, sede1, emisor, { nota: { ...notaDemo, serie_comprobante_id: 888 } }),
        () => verificarDocumentoRelacionadoCompartido({ ...facturaDemo, planta_key: '99' }, sede1, emisor)
    ]) {
        assert.throws(caso, { code: 'NUBEFACT_DEMO_DOCUMENTO_NO_AUTORIZADO' });
    }

    const creds = obtenerCredenciales('FAREGAS', 'DEMO');
    assert.doesNotThrow(() => validarCredencialesDemo(creds));
    process.env.NUBEFACT_FAREGAS_PRODUCCION_TOKEN = creds.token;
    assert.throws(() => validarCredencialesDemo(creds), { code: 'NUBEFACT_DEMO_CREDENCIAL_COMPARTIDA' });
    process.env.NUBEFACT_FAREGAS_PRODUCCION_TOKEN = 'token-prod-diferente';
});

test('V2 busca las cuatro series DEMO por emisor sin reservar correlativos', async () => {
    const series = { FACTURA: 'FTQA', BOLETA: 'BTQA', NOTA_CREDITO_FACTURA: 'FCQA', NOTA_CREDITO_BOLETA: 'BCQA' };
    for (const [tipoComprobante, serie] of Object.entries(series)) {
        const executor = {
            async query(sql, parametros) {
                assert.match(sql.trimStart(), /^SELECT/);
                assert.doesNotMatch(sql, /FOR UPDATE/);
                assert.match(sql, /COALESCE\(s\.empresa_key, p\.empresa_key\) = \$3/);
                assert.match(sql, /s\.es_predeterminada = TRUE/);
                assert.deepEqual(parametros, [tipoComprobante, 'DEMO', 'FAREGAS']);
                return { rowCount: 1, rows: [{
                    id: 1, serie, tipo_comprobante: tipoComprobante, ultimo_numero: 0, autogenerada: true,
                    empresa_key: 'FAREGAS', planta_key: 'QA', proveedor_emision: 'NUBEFACT', entorno_emision: 'DEMO'
                }] };
            }
        };
        const resultado = await obtenerSeriePrevista({
            plantaKey: 'QA', empresaKey: 'FAREGAS', tipoComprobante, environment: 'DEMO'
        }, executor);
        assert.equal(resultado.serie, serie);
        assert.equal(resultado.ultimoNumero, 0);
    }
});

test('V2 rechaza una serie productiva devuelta para una consulta DEMO', async () => {
    const executor = { query: async () => ({ rowCount: 1, rows: [{
        id: 1, serie: 'F001', tipo_comprobante: 'FACTURA', ultimo_numero: 500, autogenerada: true,
        empresa_key: 'FAREGAS', planta_key: 'QA', proveedor_emision: 'NUBEFACT', entorno_emision: 'PRODUCCION'
    }] }) };
    await assert.rejects(obtenerSeriePrevista({
        plantaKey: 'QA', empresaKey: 'FAREGAS', tipoComprobante: 'FACTURA', environment: 'DEMO'
    }, executor), { code: 'SERIE_NUBEFACT_NO_EXCLUSIVA' });
});

test('el flujo compartido rechaza comprobantes previos, alias, otro emisor y otra serie', () => {
    const sede = { empresa: 'E1', ruc: '20521536463', credencial: 'E1', series: { BOLETA: '83', FACTURA: '84' } };
    const boleta = { tipo_comprobante: 'BOLETA', estado: 'BORRADOR', importe_total: '80.00', condicion_pago: 'CONTADO' };
    const emisor = { environment: 'DEMO', rucEmisor: '20521536463', empresaKey: 'E1', empresaPropietariaKey: 'E1', credencialClave: 'E1', plantaKey: '21' };
    const serie = { id: 83, serie: 'BTQA' };
    const reserva = { ...boleta, entorno_facturador: 'DEMO', estado: 'PENDIENTE_SUNAT',
        serie_comprobante_id: 83, serie: 'BTQA', numero: 1, empresa_key: 'E1', ruc_emisor: emisor.rucEmisor, planta_key: '21' };
    const verificar = (doc, config, fila) => verificarDocumentoCompartido(doc, sede, config, fila);
    assert.doesNotThrow(() => verificar(boleta, emisor, serie));
    assert.doesNotThrow(() => verificar(reserva, emisor, serie));
    assert.doesNotThrow(() => verificar({ ...boleta, tipo_comprobante: 'FACTURA', importe_total: '240.00' },
        emisor, { id: 84, serie: 'FTQA' }));
    for (const prueba of [
        () => verificar({ ...reserva, entorno_facturador: 'PRODUCCION' }),
        () => verificar({ ...reserva, aceptada_sunat: true }),
        () => verificar({ ...reserva, entorno_facturador: null }),
        () => verificar({ ...boleta, tipo_comprobante: 'FACTURA' }, emisor, serie),
        () => verificar(reserva, { ...emisor, rucEmisor: '20600000001' }, serie),
        () => verificar(reserva, { ...emisor, empresaKey: 'ALIAS' }, serie),
        () => verificar(reserva, emisor, { ...serie, id: 99 }),
        () => verificar({ ...reserva, serie: 'B010' }, emisor, serie),
        () => verificar({ ...reserva, empresa_key: 'CAMBRIDGE' }, emisor, serie),
        () => verificar({ ...reserva, ruc_emisor: null }, emisor, serie),
        () => verificar({ ...reserva, planta_key: '30' }, emisor, serie)
    ]) {
        assert.throws(prueba, { code: 'NUBEFACT_DEMO_DOCUMENTO_NO_AUTORIZADO' });
    }
});

test('dos sedes en inspeccion verifican sus rangos por código de certificado', async t => {
    const sede1 = { empresa: 'E1', ruc: '20521536463', credencial: 'E1', rangos: { 41: '25' },
        series: { FACTURA: '11', BOLETA: '12', NOTA_CREDITO_FACTURA: '13', NOTA_CREDITO_BOLETA: '14' } };
    const sede2 = { empresa: 'E2', ruc: '10000000006', credencial: 'E2', rangos: { 22: '26' },
        series: { FACTURA: '21', BOLETA: '22', NOTA_CREDITO_FACTURA: '23', NOTA_CREDITO_BOLETA: '24' } };
    const env = {
        FAREGAS_NUBEFACT_DEMO_COMPARTIDO: 'true',
        FAREGAS_DEMO_SEDES_JSON: JSON.stringify({ SEDE_PRUEBA: sede1, SEGUNDA_SEDE: sede2 }),
        NUBEFACT_E1_DEMO_RUC: sede1.ruc,
        NUBEFACT_E2_DEMO_RUC: sede2.ruc,
        NUBEFACT_E2_PRODUCCION_TOKEN: 'solo-configuracion-sintetica'
    };
    const anterior = Object.fromEntries(Object.keys(env).map(clave => [clave, process.env[clave]]));
    Object.assign(process.env, env);
    t.after(() => {
        for (const [clave, valor] of Object.entries(anterior)) {
            if (valor === undefined) delete process.env[clave];
            else process.env[clave] = valor;
        }
    });
    const borrador = { id: 41, planta_key: 'SEDE_PRUEBA', tipo_codigo: '41', estado: 'BORRADOR', numero_certificado: null };
    const rango = { id: 25, rango_inicio: 801, numero_actual: 808, rango_fin: 809 };
    const escrituras = [];
    const simular = ({ fila = rango, total = 1, base = 'inspeccion' } = {}) => ({
        async query(sql, params) {
            if (sql.includes('current_database()')) return { rows: [{ base }] };
            if (sql.includes('pg_advisory_xact_lock')) return { rows: [] };
            if (sql.includes('COUNT(*)')) return { rows: [{ n: total }] };
            if (sql.includes('FOR UPDATE')) {
                assert.match(sql, /numero_actual < rango_fin/);
                return { rows: fila ? [fila] : [] };
            }
            assert.match(sql.trimStart(), /^UPDATE fg_correlativo_certificado_sede/);
            escrituras.push(params);
            return { rowCount: 1 };
        }
    });
    for (const otra of [{ tipo_codigo: '39' }, { numero_certificado: 'DG-20-005' }]) {
        await assert.rejects(verificarRangoDemoCompartido({
            query: () => assert.fail('No debe consultar si el borrador no está autorizado.')
        }, { ...borrador, ...otra }), { code: 'CERTIFICADO_DEMO_NO_AUTORIZADO' });
    }
    await assert.rejects(verificarRangoDemoCompartido(simular(), { ...borrador, planta_key: 'REAL' }),
        { code: 'NUBEFACT_DEMO_SEDE_NO_AUTORIZADA' });
    assert.equal(await verificarRangoDemoCompartido(simular({ fila: { ...rango, id: 26 } }),
        { ...borrador, id: 99, planta_key: 'SEGUNDA_SEDE', tipo_codigo: '22' }), '26');
    assert.equal(obtenerCredenciales('E1', 'DEMO').rucEmisor, sede1.ruc);
    assert.equal(obtenerCredenciales('E2', 'DEMO').rucEmisor, sede2.ruc);
    assert.equal(obtenerCredenciales('E2', 'PRODUCCION').token, '');
    const consultar = (plantaKey, empresaKey, id) => obtenerSeriePrevista({
        plantaKey, empresaKey, tipoComprobante: 'BOLETA', environment: 'DEMO'
    }, {
        async query(sql, parametros) {
            assert.match(sql, /COALESCE\(s\.empresa_key, p\.empresa_key\) = \$3/);
            assert.deepEqual(parametros, ['BOLETA', 'DEMO', empresaKey]);
            return { rowCount: 1, rows: [{ id, planta_key: plantaKey, empresa_key: empresaKey, ultimo_numero: 1,
                autogenerada: true, proveedor_emision: 'NUBEFACT', entorno_emision: 'DEMO',
                tipo_comprobante: 'BOLETA', serie: 'BBB1' }] };
        }
    });
    assert.deepEqual((await Promise.all([
        consultar('SEDE_PRUEBA', 'E1', 12), consultar('SEGUNDA_SEDE', 'E2', 22)
    ])).map(x => x.id), [12, 22]);
    await assert.rejects(consultar('SEDE_PRUEBA', 'E2', 22), { code: 'EMPRESA_EMISORA_SERIE_NO_AUTORIZADA' });
    await assert.rejects(verificarRangoDemoCompartido(simular({ base: 'otra_base' }), borrador),
        { code: 'BASE_DEMO_COMPARTIDA_INCORRECTA' });
    await assert.rejects(verificarRangoDemoCompartido(simular({ fila: { ...rango, id: 26 } }), borrador),
        { code: 'RANGO_DEMO_NO_DISPONIBLE' });

    const seleccionado = await verificarRangoDemoCompartido(simular(), borrador);
    assert.equal(seleccionado, '25');
    for (const opciones of [{ total: 0 }, { fila: null }, { fila: { ...rango, id: 26 } }]) {
        await assert.rejects(consumirNumero(simular(opciones), borrador.planta_key, seleccionado),
            { code: 'RANGO_DEMO_NO_DISPONIBLE' });
    }
    assert.deepEqual(escrituras, []);
    const consumo = await consumirNumero(simular(), borrador.planta_key, seleccionado);
    assert.equal(consumo.nro, 809);
    assert.deepEqual(escrituras, [[25, 809, 'AGOTADO']]);
});

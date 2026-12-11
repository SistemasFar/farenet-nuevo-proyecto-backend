const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const BACKEND_ROOT = path.resolve(__dirname, '..', '..', '..');

const crearEnvTemporal = (contenido) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'faregas-env-selectivo-'));
    const file = path.join(dir, 'prevalidacion.env');
    fs.writeFileSync(file, contenido, 'utf8');
    return {
        file,
        cleanup: () => fs.rmSync(dir, { recursive: true, force: true })
    };
};

const ejecutarEnSubproceso = (scriptJs, envOverrides) => {
    const env = {
        PATH: process.env.PATH,
        SYSTEMROOT: process.env.SYSTEMROOT,
        TEMP: process.env.TEMP,
        TMP: process.env.TMP,
        ...envOverrides
    };
    const stdout = execFileSync(process.execPath, ['-e', scriptJs], {
        cwd: BACKEND_ROOT,
        env,
        encoding: 'utf8'
    });
    const lines = stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const jsonLine = [...lines].reverse().find((line) => line.startsWith('{') && line.endsWith('}'));
    if (!jsonLine) {
        throw new Error(`Salida sin JSON valido: ${stdout}`);
    }
    return JSON.parse(jsonLine);
};

const ENV_DEMO_COMPARTIDO_VALIDO = [
    'NODE_ENV=development',
    'HOST=0.0.0.0',
    'PORT=9999',
    'JWT_SECRET=archivo-no-debe-pisar-heredado',
    'APP_DATABASE_ENVIRONMENT=DESARROLLO',
    'DB_HOST=archivo-db-host',
    'DB_PORT=5432',
    'DB_NAME=inspeccion',
    'DB_USER=archivo-user',
    'DB_PASSWORD=archivo-password',
    'FAREGAS_NUBEFACT_DEMO_ONLY=false',
    'FAREGAS_NUBEFACT_DEMO_COMPARTIDO=true',
    'FAREGAS_NUBEFACT_DEMO_AUTORIZADO=true   ',
    'FAREGAS_DEMO_EMPRESAS_AUTORIZADAS=FAREGAS',
    'NUBEFACT_ENABLED=true',
    'NUBEFACT_ENVIRONMENT=DEMO',
    'NUBEFACT_CORRELATIVOS_V2_ENABLED=true',
    'NUBEFACT_DETRACCION_DECISION=POR_OPERACION',
    'NUBEFACT_ENVIAR_SUNAT=false',
    'NUBEFACT_ENVIAR_CLIENTE=false',
    'NUBEFACT_PRODUCTION_CONFIRMED=false',
    'NUBEFACT_SIMULATION_ENABLED=false',
    'NUBEFACT_ALLOW_GLOBAL_FALLBACK=false',
    'NUBEFACT_ALLOW_LEGACY_CREDENTIAL_KEYS=false',
    'NUBEFACT_FAREGAS_DEMO_CREDENTIAL_ALIAS=',
    'NUBEFACT_FAREGAS_DEMO_API_URL=https://api.nubefact.com/api/v1/archivo-demo',
    'NUBEFACT_FAREGAS_DEMO_TOKEN=token-archivo-demo',
    'NUBEFACT_FAREGAS_DEMO_RUC=20521536463',
    ''
].join('\r\n');

test('app.js load order: sobrescribe solo banderas NubeFact DEMO compartido frente a heredadas contradictorias y protege credenciales/BD/host/puerto', () => {
    const tmp = crearEnvTemporal(ENV_DEMO_COMPARTIDO_VALIDO);
    try {
        const res = ejecutarEnSubproceso(`
            require('./config/env-loader');
            const { validateEnvironment } = require('./config/environment-validator');
            validateEnvironment();
            const integrations = require('./config/integrations.config');
            const policy = require('./modules/faregas/services/faregas-nubefact-demo.policy');
            const configService = require('./modules/faregas/services/faregas-nubefact-config.service');

            let validacionError = null;
            try { policy.validarConfiguracionDemo(); } catch (err) { validacionError = err.code || err.message; }

            const creds = policy.obtenerCredenciales('FAREGAS', 'DEMO');
            let credsError = null;
            try { policy.validarCredencialesDemo(creds); } catch (err) { credsError = err.code || err.message; }

            const pub = configService._private?.contextoPublico
                ? configService._private.contextoPublico({ empresa_key: 'FAREGAS', ruc_emisor: '20521536463', entorno: 'DEMO' }, creds)
                : null;

            console.log(JSON.stringify({
                nubefactEnabledConfig: integrations.nubefact.enabled,
                nubefactEnvironment: integrations.nubefact.environment,
                correlativosV2Enabled: integrations.nubefact.correlativosV2Enabled,
                detractionDecision: integrations.nubefact.detractionDecision,
                enviarSunat: integrations.nubefact.enviarSunat,
                enviarCliente: integrations.nubefact.enviarCliente,
                productionConfirmed: integrations.nubefact.productionConfirmed,
                simulationEnabled: integrations.nubefact.simulationEnabled,
                emisionHabilitadaPolicy: policy.emisionHabilitada(),
                validacionError,
                credsError,
                alias: process.env.NUBEFACT_FAREGAS_DEMO_CREDENTIAL_ALIAS,
                autorizado: process.env.FAREGAS_NUBEFACT_DEMO_AUTORIZADO,
                // Variables protegidas (NO deben ser sobrescritas por APP_ENV_FILE)
                dbHost: process.env.DB_HOST,
                dbUser: process.env.DB_USER,
                dbPassword: process.env.DB_PASSWORD,
                host: process.env.HOST,
                port: process.env.PORT,
                jwtSecret: process.env.JWT_SECRET,
                tokenUsado: creds.token,
                apiUrlUsada: creds.apiUrl,
                configServiceEnabled: pub ? pub.enabled : policy.emisionHabilitada()
            }));
        `, {
            APP_ENV_FILE: tmp.file,
            // Variables heredadas contradictorias de NubeFact DEMO
            NUBEFACT_ENABLED: 'false',
            FAREGAS_NUBEFACT_DEMO_AUTORIZADO: 'false',
            NUBEFACT_DETRACCION_DECISION: 'PENDIENTE',
            NUBEFACT_CORRELATIVOS_V2_ENABLED: 'false',
            NUBEFACT_ENVIAR_SUNAT: 'true',
            NUBEFACT_ENVIAR_CLIENTE: 'true',
            NUBEFACT_PRODUCTION_CONFIRMED: 'true',
            NUBEFACT_SIMULATION_ENABLED: 'true',
            NUBEFACT_FAREGAS_DEMO_CREDENTIAL_ALIAS: 'EMPRESA_EXTERNA',
            // Variables heredadas sensibles/infraestructura que DEBEN conservarse
            DB_HOST: '10.0.0.55',
            DB_USER: 'usuario_heredado',
            DB_PASSWORD: 'password_heredado',
            HOST: '127.0.0.1',
            PORT: '3001',
            JWT_SECRET: 'jwt_heredado_aws',
            NUBEFACT_FAREGAS_DEMO_API_URL: 'https://api.nubefact.com/api/v1/heredado-demo',
            NUBEFACT_FAREGAS_DEMO_TOKEN: 'token-heredado-demo',
            NUBEFACT_FAREGAS_DEMO_RUC: '20521536463'
        });

        // 1. Banderas DEMO compartido aplicadas selectivamente desde APP_ENV_FILE
        assert.equal(res.nubefactEnabledConfig, true);
        assert.equal(res.nubefactEnvironment, 'DEMO');
        assert.equal(res.correlativosV2Enabled, true);
        assert.equal(res.detractionDecision, 'POR_OPERACION');
        assert.equal(res.enviarSunat, false);
        assert.equal(res.enviarCliente, false);
        assert.equal(res.productionConfirmed, false);
        assert.equal(res.simulationEnabled, false);
        assert.equal(res.emisionHabilitadaPolicy, true);
        assert.equal(res.configServiceEnabled, true);
        assert.equal(res.validacionError, null);
        assert.equal(res.credsError, null);
        assert.equal(res.alias, '');
        assert.equal(res.autorizado, 'true');

        // 2. Credenciales, PostgreSQL, host, puerto y JWT NO fueron sobrescritos
        assert.equal(res.dbHost, '10.0.0.55');
        assert.equal(res.dbUser, 'usuario_heredado');
        assert.equal(res.dbPassword, 'password_heredado');
        assert.equal(res.host, '127.0.0.1');
        assert.equal(res.port, '3001');
        assert.equal(res.jwtSecret, 'jwt_heredado_aws');
        assert.equal(res.tokenUsado, 'token-heredado-demo');
        assert.equal(res.apiUrlUsada, 'https://api.nubefact.com/api/v1/heredado-demo');
    } finally {
        tmp.cleanup();
    }
});

test('perfil no-DEMO o sin FAREGAS_NUBEFACT_DEMO_COMPARTIDO=true nunca ejecuta sobrescritura selectiva', () => {
    const envNoCompartido = [
        'NODE_ENV=development',
        'APP_DATABASE_ENVIRONMENT=DESARROLLO',
        'DB_NAME=inspeccion',
        'FAREGAS_NUBEFACT_DEMO_COMPARTIDO=false',
        'NUBEFACT_ENVIRONMENT=DEMO',
        'NUBEFACT_ENABLED=true',
        ''
    ].join('\n');
    const tmp = crearEnvTemporal(envNoCompartido);
    try {
        const res = ejecutarEnSubproceso(`
            require('./config/env-loader');
            const integrations = require('./config/integrations.config');
            console.log(JSON.stringify({
                envRaw: process.env.NUBEFACT_ENABLED,
                configEnabled: integrations.nubefact.enabled
            }));
        `, {
            APP_ENV_FILE: tmp.file,
            NUBEFACT_ENABLED: 'false'
        });

        assert.equal(res.envRaw, 'false');
        assert.equal(res.configEnabled, false);
    } finally {
        tmp.cleanup();
    }
});

test('policy.flag tolera espacios/CR finales en FAREGAS_NUBEFACT_DEMO_AUTORIZADO y bloquea cuando es false', () => {
    const resConEspacio = ejecutarEnSubproceso(`
        const policy = require('./modules/faregas/services/faregas-nubefact-demo.policy');
        console.log(JSON.stringify({
            habilitada: policy.emisionHabilitada()
        }));
    `, {
        NODE_ENV: 'test',
        APP_DATABASE_ENVIRONMENT: 'DESARROLLO',
        DB_NAME: 'inspeccion',
        FAREGAS_NUBEFACT_DEMO_COMPARTIDO: 'true',
        FAREGAS_NUBEFACT_DEMO_AUTORIZADO: 'true \r',
        NUBEFACT_ENABLED: 'true',
        NUBEFACT_ENVIRONMENT: 'DEMO',
        NUBEFACT_CORRELATIVOS_V2_ENABLED: 'true',
        NUBEFACT_DETRACCION_DECISION: 'POR_OPERACION',
        NUBEFACT_ENVIAR_SUNAT: 'false',
        NUBEFACT_ENVIAR_CLIENTE: 'false',
        NUBEFACT_PRODUCTION_CONFIRMED: 'false',
        NUBEFACT_SIMULATION_ENABLED: 'false'
    });
    assert.equal(resConEspacio.habilitada, true);

    const resBloqueada = ejecutarEnSubproceso(`
        const policy = require('./modules/faregas/services/faregas-nubefact-demo.policy');
        let errInfo = null;
        try { policy.validarConfiguracionDemo(); } catch (err) { errInfo = { code: err.code, statusCode: err.statusCode }; }
        console.log(JSON.stringify({
            habilitada: policy.emisionHabilitada(),
            errInfo
        }));
    `, {
        NODE_ENV: 'test',
        APP_DATABASE_ENVIRONMENT: 'DESARROLLO',
        DB_NAME: 'inspeccion',
        FAREGAS_NUBEFACT_DEMO_COMPARTIDO: 'true',
        FAREGAS_NUBEFACT_DEMO_AUTORIZADO: 'false',
        NUBEFACT_ENABLED: 'true',
        NUBEFACT_ENVIRONMENT: 'DEMO',
        NUBEFACT_CORRELATIVOS_V2_ENABLED: 'true',
        NUBEFACT_DETRACCION_DECISION: 'POR_OPERACION',
        NUBEFACT_ENVIAR_SUNAT: 'false',
        NUBEFACT_ENVIAR_CLIENTE: 'false',
        NUBEFACT_PRODUCTION_CONFIRMED: 'false',
        NUBEFACT_SIMULATION_ENABLED: 'false'
    });
    assert.equal(resBloqueada.habilitada, false);
    assert.deepEqual(resBloqueada.errInfo, {
        code: 'NUBEFACT_DEMO_EMISION_DESHABILITADA',
        statusCode: 503
    });
});

test('emision de certificados, duplicados (op 7) y venta directa (op 8) comparten politica DEMO y pasan con heredadas contradictorias; fallan con HTTP 503 si APP_ENV_FILE deshabilita emision', () => {
    const tmpHabilitado = crearEnvTemporal(ENV_DEMO_COMPARTIDO_VALIDO);
    const tmpDeshabilitado = crearEnvTemporal(
        ENV_DEMO_COMPARTIDO_VALIDO.replace('FAREGAS_NUBEFACT_DEMO_AUTORIZADO=true   ', 'FAREGAS_NUBEFACT_DEMO_AUTORIZADO=false')
    );

    const scriptEmisiones = `
        require('./config/env-loader');
        const policy = require('./modules/faregas/services/faregas-nubefact-demo.policy');
        const facturacion = require('./modules/faregas/services/faregas-facturacion.service');
        const ventaDirecta = require('./modules/faregas/services/faregas-venta-directa-fase2.service');

        const dbStub = {
            connect: async () => ({
                query: async () => { throw Object.assign(new Error('DB_STUB_ALCANZADA'), { code: 'DB_STUB_ALCANZADA', statusCode: 418 }); },
                release: () => {}
            }),
            query: async () => { throw Object.assign(new Error('DB_STUB_ALCANZADA'), { code: 'DB_STUB_ALCANZADA', statusCode: 418 }); }
        };

        // Reemplazar pool en cache para confirmar si supera validarConfiguracionDemo() o cae en 503 antes de tocar BD
        const dbPath = require.resolve('./config/database');
        require.cache[dbPath].exports.connect = dbStub.connect;
        require.cache[dbPath].exports.query = dbStub.query;

        (async () => {
            const correr = async (fn) => {
                try {
                    await fn();
                    return { ok: true };
                } catch (err) {
                    return { code: err.code || err.message, statusCode: err.statusCode || null };
                }
            };

            const certificado = await correr(() => facturacion.emitirFacturacion({
                certificadoId: 100,
                tipoComprobante: 'BOLETA',
                usuarioId: 1,
                plantaKey: 'SURCO'
            }));
            const duplicadoOp7 = await correr(() => facturacion.emitirFacturacionOperacion(7, {
                usuarioId: 1,
                plantaKey: 'SURCO'
            }));
            const ventaDirectaRes = await ventaDirecta.crearVentaDirectaYEmitir(
                {
                    tipoComprobante: 'BOLETA',
                    tipoDocumentoCliente: 'DNI',
                    nroDocumento: '12345678',
                    nombreRazonSocial: 'CLIENTE PRUEBA',
                    direccion: 'LIMA',
                    condicionPago: 'CONTADO',
                    medioPago: 'EFECTIVO'
                },
                { usuarioId: 1, plantaKey: 'SURCO' },
                {
                    ventaDirectaService: {
                        crearVentaDirecta: async () => ({ operacionId: 8, cliente: {} })
                    },
                    db: {
                        query: async () => ({
                            rowCount: 1,
                            rows: [{
                                id: 8,
                                planta_key: 'SURCO',
                                estado: 'REGISTRADA',
                                tipo_documento_cliente_snapshot: 'DNI',
                                documento_cliente_snapshot: '12345678',
                                nombre_cliente_snapshot: 'CLIENTE PRUEBA',
                                direccion_cliente_snapshot: 'LIMA'
                            }]
                        })
                    },
                    facturacionService: {
                        ...facturacion,
                        guardarFacturacionOperacion: async () => ({ id: 80, estado: 'BORRADOR' })
                    }
                }
            );

            console.log(JSON.stringify({
                policyHabilitada: policy.emisionHabilitada(),
                certificado,
                duplicadoOp7,
                ventaDirectaOp8: {
                    code: ventaDirectaRes.error?.codigo || null,
                    statusCode: ventaDirectaRes.httpStatus || null
                }
            }));
        })();
    `;

    try {
        // Caso 1: APP_ENV_FILE habilitado + variables heredadas contradictorias -> las 3 operaciones superan el guard DEMO (llegan al stub BD 418, nunca 503 DEMO)
        const ok = ejecutarEnSubproceso(scriptEmisiones, {
            APP_ENV_FILE: tmpHabilitado.file,
            NUBEFACT_ENABLED: 'false',
            FAREGAS_NUBEFACT_DEMO_AUTORIZADO: 'false',
            NUBEFACT_DETRACCION_DECISION: 'PENDIENTE'
        });
        assert.equal(ok.policyHabilitada, true);
        assert.equal(ok.certificado.code, 'DB_STUB_ALCANZADA');
        assert.equal(ok.duplicadoOp7.code, 'DB_STUB_ALCANZADA');
        assert.equal(ok.ventaDirectaOp8.code, 'DB_STUB_ALCANZADA');

        // Caso 2: APP_ENV_FILE deshabilita autorizacion DEMO -> las 3 (incluidos Duplicado op 7 y Venta Directa op 8) fallan con NUBEFACT_DEMO_EMISION_DESHABILITADA HTTP 503
        const bloqueado = ejecutarEnSubproceso(scriptEmisiones, {
            APP_ENV_FILE: tmpDeshabilitado.file,
            NUBEFACT_ENABLED: 'true',
            FAREGAS_NUBEFACT_DEMO_AUTORIZADO: 'true'
        });
        assert.equal(bloqueado.policyHabilitada, false);
        assert.deepEqual(bloqueado.certificado, {
            code: 'NUBEFACT_DEMO_EMISION_DESHABILITADA',
            statusCode: 503
        });
        assert.deepEqual(bloqueado.duplicadoOp7, {
            code: 'NUBEFACT_DEMO_EMISION_DESHABILITADA',
            statusCode: 503
        });
        assert.deepEqual(bloqueado.ventaDirectaOp8, {
            code: 'NUBEFACT_DEMO_EMISION_DESHABILITADA',
            statusCode: 503
        });
    } finally {
        tmpHabilitado.cleanup();
        tmpDeshabilitado.cleanup();
    }
});

test('mantiene intactas las validaciones de seguridad de empresa, RUC, sede, entorno y envios automaticos', () => {
    const envInseguroSunat = ENV_DEMO_COMPARTIDO_VALIDO.replace('NUBEFACT_ENVIAR_SUNAT=false', 'NUBEFACT_ENVIAR_SUNAT=true');
    const tmpSunat = crearEnvTemporal(envInseguroSunat);
    const tmpValido = crearEnvTemporal(ENV_DEMO_COMPARTIDO_VALIDO);
    try {
        const resSunat = ejecutarEnSubproceso(`
            require('./config/env-loader');
            const policy = require('./modules/faregas/services/faregas-nubefact-demo.policy');
            let code = null;
            try { policy.validarConfiguracionDemo(); } catch (err) { code = err.code; }
            console.log(JSON.stringify({ code, habilitada: policy.emisionHabilitada() }));
        `, {
            APP_ENV_FILE: tmpSunat.file,
            NUBEFACT_ENVIAR_SUNAT: 'false'
        });
        assert.equal(resSunat.habilitada, false);
        assert.equal(resSunat.code, 'NUBEFACT_DEMO_CONFIGURACION_INSEGURA');

        const resDocNoAutorizado = ejecutarEnSubproceso(`
            require('./config/env-loader');
            const policy = require('./modules/faregas/services/faregas-nubefact-demo.policy');
            const emisorOtraEmpresa = policy.validarEmisorDemoCompartido({
                entorno: 'DEMO',
                empresa_key: 'OTRA_EMPRESA',
                credencial_clave: 'OTRA_EMPRESA',
                ruc_emisor: '20521536463'
            });
            const emisorEntornoProd = policy.validarEmisorDemoCompartido({
                entorno: 'PRODUCCION',
                empresa_key: 'FAREGAS',
                credencial_clave: 'FAREGAS',
                ruc_emisor: '20521536463'
            });
            const emisorRucInvalido = policy.validarEmisorDemoCompartido({
                entorno: 'DEMO',
                empresa_key: 'FAREGAS',
                credencial_clave: 'FAREGAS',
                ruc_emisor: '123'
            });
            let errDocEmpresa = null;
            try {
                policy.verificarDocumentoCompartido(
                    { tipo_comprobante: 'BOLETA', estado: 'BORRADOR', entorno_facturador: 'DEMO' },
                    null,
                    {
                        environment: 'DEMO',
                        empresaKey: 'OTRA_EMPRESA',
                        empresaPropietariaKey: 'OTRA_EMPRESA',
                        credencialClave: 'OTRA_EMPRESA',
                        rucEmisor: '20521536463',
                        plantaKey: 'SURCO'
                    },
                    { id: 1, serie: 'BBB1', entornoEmision: 'DEMO', proveedorEmision: 'NUBEFACT' }
                );
            } catch (err) { errDocEmpresa = err.code; }
            console.log(JSON.stringify({ emisorOtraEmpresa, emisorEntornoProd, emisorRucInvalido, errDocEmpresa }));
        `, {
            APP_ENV_FILE: tmpValido.file
        });
        assert.equal(resDocNoAutorizado.emisorOtraEmpresa, false);
        assert.equal(resDocNoAutorizado.emisorEntornoProd, false);
        assert.equal(resDocNoAutorizado.emisorRucInvalido, false);
        assert.equal(resDocNoAutorizado.errDocEmpresa, 'NUBEFACT_DEMO_DOCUMENTO_NO_AUTORIZADO');
    } finally {
        tmpSunat.cleanup();
        tmpValido.cleanup();
    }
});

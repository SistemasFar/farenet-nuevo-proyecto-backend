const assert = require('node:assert/strict');
const { test } = require('node:test');

// Configurar modo automático multisede (SIN FAREGAS_DEMO_SEDES_JSON manual) con
// política SPOT POR_OPERACION y series reales FFF1/BBB1 compartidas por emisor.
Object.assign(process.env, {
    NODE_ENV: 'test',
    PORT: '3001',
    DB_HOST: '127.0.0.1',
    DB_PORT: '5432',
    DB_NAME: 'inspeccion',
    DB_USER: 'faregas_app_user',
    DB_PASSWORD: 'password-qa-sintetica',
    APP_DATABASE_ENVIRONMENT: 'DESARROLLO',
    FAREGAS_NUBEFACT_DEMO_ONLY: 'false',
    FAREGAS_NUBEFACT_DEMO_COMPARTIDO: 'true',
    FAREGAS_NUBEFACT_DEMO_AUTORIZADO: 'false',
    FAREGAS_DEMO_SEDES_JSON: '',
    FAREGAS_DEMO_EMPRESAS_AUTORIZADAS: 'FAREGAS',
    NUBEFACT_ENABLED: 'true',
    NUBEFACT_ENVIRONMENT: 'DEMO',
    NUBEFACT_CORRELATIVOS_V2_ENABLED: 'true',
    NUBEFACT_DETRACCION_DECISION: 'POR_OPERACION',
    NUBEFACT_ENVIAR_SUNAT: 'false',
    NUBEFACT_ENVIAR_CLIENTE: 'false',
    NUBEFACT_PRODUCTION_CONFIRMED: 'false',
    NUBEFACT_SIMULATION_ENABLED: 'false',
    NUBEFACT_ALLOW_GLOBAL_FALLBACK: 'false',
    NUBEFACT_ALLOW_LEGACY_CREDENTIAL_KEYS: 'false',
    NUBEFACT_FAREGAS_DEMO_CREDENTIAL_ALIAS: '',
    NUBEFACT_FAREGAS_DEMO_API_URL: 'https://api.nubefact.com/api/v1/demo-faregas-qa',
    NUBEFACT_FAREGAS_DEMO_TOKEN: 'token-demo-faregas-qa',
    NUBEFACT_FAREGAS_DEMO_RUC: '20521536463',
    NUBEFACT_FAREGAS_PRODUCCION_API_URL: 'https://api.nubefact.com/api/v1/prod-faregas-qa',
    NUBEFACT_FAREGAS_PRODUCCION_TOKEN: 'token-prod-faregas-qa'
});

const { validateEnvironment } = require('../../../config/environment-validator');
const demo = require('../services/faregas-nubefact-demo.policy');
const configService = require('../services/faregas-nubefact-config.service');
const correlativos = require('../services/faregas-correlativos-nubefact.service');
const sedeRangos = require('../services/faregas-correlativos-sede.service');
const readiness = require('../services/faregas-nubefact-readiness.service');
const proveedor = require('../integrations/nubefact-faregas.client');
const { construirPayloadNubefact, construirPayloadNota } = require('../integrations/nubefact-faregas.adapter');

test('DEMO compartido automático (POR_OPERACION, sin JSON manual) bloquea sin autorización y habilita al autorizar', async () => {
    assert.throws(() => validateEnvironment(), /NUBEFACT_DEMO_COMPARTIDO_NO_AUTORIZADO/);
    assert.equal(demo.emisionHabilitada(), false);
    assert.equal(demo.obtenerSedeDemo('98'), null);

    process.env.FAREGAS_NUBEFACT_DEMO_AUTORIZADO = 'true';
    try {
        assert.doesNotThrow(() => validateEnvironment());
        assert.equal(demo.emisionHabilitada(), true);
        assert.doesNotThrow(() => demo.validarConfiguracionDemo());

        await assert.doesNotReject(demo.protegerEmisionDemo({
            query: async () => ({ rows: [{ nombre: 'inspeccion', rol: 'faregas_app_user' }] })
        }, 'DEMO'));
        await assert.rejects(demo.protegerEmisionDemo({
            query: async () => ({ rows: [{ nombre: 'inspeccion', rol: 'postgres' }] })
        }, 'DEMO'), { code: 'NUBEFACT_DEMO_BASE_NO_AISLADA' });
        await assert.rejects(demo.protegerEmisionDemo({
            query: async () => ({ rows: [{ nombre: 'otra_base', rol: 'faregas_app_user' }] })
        }, 'DEMO'), { code: 'NUBEFACT_DEMO_BASE_NO_AISLADA' });
    } finally {
        process.env.FAREGAS_NUBEFACT_DEMO_AUTORIZADO = 'false';
    }
});

test('DEMO compartido automático autoriza múltiples sedes de FAREGAS y rechaza empresas ajenas o credenciales compartidas', async () => {
    process.env.FAREGAS_NUBEFACT_DEMO_AUTORIZADO = 'true';
    try {
        const dbMock = (plantaKey, empresaKey = 'FAREGAS', ruc = '20521536463') => ({
            async query(sql) {
                if (sql.includes('current_database()')) {
                    return { rows: [{ nombre: 'inspeccion', rol: 'faregas_app_user' }] };
                }
                return {
                    rowCount: 1,
                    rows: [{
                        planta_key: plantaKey,
                        empresa_key: empresaKey,
                        ruc_emisor: ruc,
                        razon_social_emisor: `${empresaKey} S.A.C.`,
                        direccion_emisor: 'LIMA',
                        cuenta_banco_nacion: null,
                        entorno: 'DEMO',
                        credencial_clave: empresaKey
                    }]
                };
            }
        });

        // Cualquier sede activa de FAREGAS (98 Surco, 102 otra sede, etc.) se resuelve automáticamente
        const cfg98 = await configService.resolverParaPlanta('98', dbMock('98'));
        assert.equal(cfg98.environment, 'DEMO');
        assert.equal(cfg98.empresaKey, 'FAREGAS');
        assert.equal(cfg98.credentials.source, 'NUBEFACT_FAREGAS_DEMO');
        assert.equal(cfg98.simulationEnabled, false);

        const cfg102 = await configService.resolverParaPlanta('102', dbMock('102'));
        assert.equal(cfg102.plantaKey, '102');
        assert.equal(cfg102.empresaKey, 'FAREGAS');

        // Empresa ajena NO autorizada en FAREGAS_DEMO_EMPRESAS_AUTORIZADAS debe rechazarse
        await assert.rejects(configService.resolverParaPlanta('50', dbMock('50', 'OTRA_EMPRESA', '20999999991')),
            { code: 'NUBEFACT_EMISOR_DEMO_NO_AUTORIZADO' });

        // Reutilización de token productivo sigue bloqueada
        process.env.NUBEFACT_FAREGAS_PRODUCCION_TOKEN = process.env.NUBEFACT_FAREGAS_DEMO_TOKEN;
        try {
            await assert.rejects(configService.resolverParaPlanta('98', dbMock('98')),
                { code: 'NUBEFACT_DEMO_CREDENCIAL_COMPARTIDA' });
        } finally {
            process.env.NUBEFACT_FAREGAS_PRODUCCION_TOKEN = 'token-prod-faregas-qa';
        }
    } finally {
        process.env.FAREGAS_NUBEFACT_DEMO_AUTORIZADO = 'false';
    }
});

test('DEMO compartido automático comparte las 4 series reales FFF1/BBB1 entre todas las sedes y exige rango activo de certificado por sede', async () => {
    process.env.FAREGAS_NUBEFACT_DEMO_AUTORIZADO = 'true';
    try {
        const seriesTabla = {
            FACTURA: { id: 501, serie: 'FFF1' },
            BOLETA: { id: 502, serie: 'BBB1' },
            NOTA_CREDITO_FACTURA: { id: 503, serie: 'FFF1' },
            NOTA_CREDITO_BOLETA: { id: 504, serie: 'BBB1' }
        };
        const mockSeriesDb = {
            async query(sql, params) {
                if (sql.includes('current_database()')) {
                    assert.equal(sql, 'SELECT current_database() AS nombre, current_user AS rol');
                    return { rows: [{ nombre: 'inspeccion', rol: 'faregas_app_user' }] };
                }
                if (sql.includes('FROM fg_serie_comprobante')) {
                    assert.match(sql, /COALESCE\(s\.empresa_key, p\.empresa_key\) = \$3/);
                    const [tipo, entorno, empresa] = params;
                    assert.equal(entorno, 'DEMO');
                    assert.equal(empresa, 'FAREGAS');
                    const fila = seriesTabla[tipo];
                    return {
                        rowCount: 1,
                        rows: [{
                            id: fila.id, planta_key: '98', empresa_key: 'FAREGAS',
                            tipo_comprobante: tipo, serie: fila.serie, ultimo_numero: 10,
                            autogenerada: true, proveedor_emision: 'NUBEFACT',
                            entorno_emision: 'DEMO', confirmada_produccion: false
                        }]
                    };
                }
                return { rowCount: 1, rows: [{ id: 503 }] };
            }
        };

        // Ambas sedes (98 y 105) resuelven las mismas 4 filas FFF1/BBB1 sin duplicar series
        for (const plantaKey of ['98', '105']) {
            const sf = await correlativos.obtenerSeriePrevista({ plantaKey, empresaKey: 'FAREGAS', tipoComprobante: 'FACTURA', environment: 'DEMO' }, mockSeriesDb);
            const sb = await correlativos.obtenerSeriePrevista({ plantaKey, empresaKey: 'FAREGAS', tipoComprobante: 'BOLETA', environment: 'DEMO' }, mockSeriesDb);
            const sncf = await correlativos.obtenerSeriePrevista({ plantaKey, empresaKey: 'FAREGAS', tipoComprobante: 'NOTA_CREDITO_FACTURA', environment: 'DEMO' }, mockSeriesDb);
            const sncb = await correlativos.obtenerSeriePrevista({ plantaKey, empresaKey: 'FAREGAS', tipoComprobante: 'NOTA_CREDITO_BOLETA', environment: 'DEMO' }, mockSeriesDb);
            assert.equal(sf.serie, 'FFF1');
            assert.equal(sb.serie, 'BBB1');
            assert.equal(sncf.serie, 'FFF1');
            assert.equal(sncb.serie, 'BBB1');
            assert.notEqual(sf.id, sncf.id);
            assert.notEqual(sb.id, sncb.id);
        }

        // Reserva de NC de Factura (FFF1) y Boleta (BBB1) desde otra sede (105)
        const ncF = await correlativos.reservarSiguiente({
            plantaKey: '105', empresaKey: 'FAREGAS', tipoComprobante: 'NOTA_CREDITO_FACTURA', environment: 'DEMO'
        }, mockSeriesDb);
        assert.equal(ncF.nroComprobante, 'FFF1-00000011');

        // Rango de certificado en modo automático: bloquea sede sin rango activo y acepta cualquier sede con rango activo
        const rangoSede105 = await sedeRangos.verificarRangoDemoCompartido({
            async query(sql) {
                if (sql.includes('current_database()')) return { rows: [{ base: 'inspeccion' }] };
                if (sql.includes('pg_advisory_xact_lock')) return { rows: [] };
                return { rows: [{ id: 215, rango_inicio: 1001, numero_actual: 1010, rango_fin: 1500 }] };
            }
        }, { id: 88, planta_key: '105', tipo_codigo: '41', estado: 'BORRADOR', numero_certificado: null });
        assert.equal(rangoSede105, '215');

        await assert.rejects(sedeRangos.verificarRangoDemoCompartido({
            async query(sql) {
                if (sql.includes('current_database()')) return { rows: [{ base: 'inspeccion' }] };
                if (sql.includes('pg_advisory_xact_lock')) return { rows: [] };
                return { rows: [] };
            }
        }, { id: 89, planta_key: '105', tipo_codigo: '41', estado: 'BORRADOR', numero_certificado: null }),
        { code: 'RANGO_DEMO_NO_DISPONIBLE' });

        // Protección de documentos en modo automático: bloquea PRODUCCION aunque comparta empresa
        const emisor105 = {
            environment: 'DEMO', rucEmisor: '20521536463', empresaKey: 'FAREGAS',
            empresaPropietariaKey: 'FAREGAS', credencialClave: 'FAREGAS', plantaKey: '105'
        };
        const serieBoletaDemo = { id: 502, serie: 'BBB1', entornoEmision: 'DEMO', proveedorEmision: 'NUBEFACT' };
        const serieNcBoletaDemo = { id: 504, serie: 'BBB1', entornoEmision: 'DEMO', proveedorEmision: 'NUBEFACT' };
        const boletaDemo = {
            tipo_comprobante: 'BOLETA', entorno_facturador: 'DEMO',
            serie_comprobante_id: 502, serie: 'BBB1', numero: 11,
            empresa_key: 'FAREGAS', ruc_emisor: '20521536463', planta_key: '105'
        };
        const ncBoletaDemo = { serie_comprobante_id: 504, empresa_key: 'FAREGAS', ruc_emisor: '20521536463' };

        assert.doesNotThrow(() => demo.verificarDocumentoRelacionadoCompartido(boletaDemo, null, emisor105, {
            serieBase: serieBoletaDemo, nota: ncBoletaDemo, serieNota: serieNcBoletaDemo
        }));
        assert.throws(() => demo.verificarDocumentoRelacionadoCompartido({
            ...boletaDemo, entorno_facturador: 'PRODUCCION'
        }, null, emisor105, { serieBase: serieBoletaDemo }), { code: 'NUBEFACT_DEMO_DOCUMENTO_NO_AUTORIZADO' });
    } finally {
        process.env.FAREGAS_NUBEFACT_DEMO_AUTORIZADO = 'false';
    }
});

test('DEMO compartido emite FFF1/BBB1 (factura, boleta, NC, anulación y consultas) aplicando SPOT por operación y sin envío a SUNAT', async () => {
    process.env.FAREGAS_NUBEFACT_DEMO_AUTORIZADO = 'true';
    try {
        const creds = demo.obtenerCredenciales('FAREGAS', 'DEMO');
        const boletaPayload = construirPayloadNubefact({
            facturacion: {
                id: 4, tipo_comprobante: 'BOLETA', tipo_documento: 'DNI', nro_documento: '12345678',
                serie: 'BBB1', numero: 1, codigo_unico: 'FG-QA-4', nombre_razon_social: 'CLIENTE BOLETA QA',
                email: 'cliente@example.invalid', condicion_pago: 'CONTADO', importe_total: 80,
                base_imponible: 67.80, igv: 12.20, sujeto_detraccion: false,
                servicio_codigo_snapshot: 'GLP01', servicio_descripcion_snapshot: 'Certificado GLP',
                fecha_documento: '2026-12-07'
            },
            certificadoData: { id: 4 }
        });
        assert.equal(boletaPayload.detraccion, false);
        assert.equal(boletaPayload.sunat_transaction, 1);

        const facturaPayload = construirPayloadNubefact({
            facturacion: {
                id: 5, tipo_comprobante: 'FACTURA', tipo_documento: 'RUC', nro_documento: '20521536463',
                serie: 'FFF1', numero: 1, codigo_unico: 'FG-QA-5', nombre_razon_social: 'EMPRESA QA S.A.C.',
                email: 'cliente@example.invalid', condicion_pago: 'CONTADO', importe_total: 118,
                base_imponible: 100, igv: 18, sujeto_detraccion: false,
                servicio_codigo_snapshot: 'GLP01', servicio_descripcion_snapshot: 'Certificado GLP',
                fecha_documento: '2026-12-07'
            },
            certificadoData: { id: 5 }
        });
        assert.equal(facturaPayload.detraccion, false);

        const ncFacturaPayload = construirPayloadNota({
            nota: { id: 6, serie: 'FFF1', numero: 1, motivo_codigo: '01', sustento: 'Anulación prueba DEMO', codigo_unico: 'FGNC-6' },
            facturacion: { id: 5, tipo_comprobante: 'FACTURA', serie: 'FFF1', numero: 1, fecha_documento: '2026-12-07' },
            tipoNota: 'CREDITO',
            snapshotFiscal: { ...facturaPayload, fecha_de_emision: '2026-12-07' },
            datosFiscales: { items: facturaPayload.items }
        });
        const ncBoletaPayload = construirPayloadNota({
            nota: { id: 7, serie: 'BBB1', numero: 1, motivo_codigo: '01', sustento: 'Anulación boleta DEMO', codigo_unico: 'FGNC-7' },
            facturacion: { id: 4, tipo_comprobante: 'BOLETA', serie: 'BBB1', numero: 1, fecha_documento: '2026-12-07' },
            tipoNota: 'CREDITO',
            snapshotFiscal: { ...boletaPayload, fecha_de_emision: '2026-12-07' },
            datosFiscales: { items: boletaPayload.items }
        });

        const llamadas = [];
        const httpClient = {
            post: async (url, data, options) => {
                assert.equal(url, creds.apiUrl);
                assert.equal(options.maxRedirects, 0);
                if (data.operacion === 'generar_comprobante') {
                    assert.equal(data.enviar_automaticamente_a_la_sunat, false);
                    assert.equal(data.enviar_automaticamente_al_cliente, false);
                }
                llamadas.push(`${data.operacion}:${data.tipo_de_comprobante}:${data.serie}`);
                return {
                    status: 200,
                    data: {
                        aceptada_por_sunat: false,
                        enlace_del_pdf: 'https://example.invalid/demo.pdf',
                        enlace_del_xml: 'https://example.invalid/demo.xml',
                        sunat_ticket_numero: 'TICKET-DEMO'
                    }
                };
            }
        };

        for (const p of [boletaPayload, facturaPayload, ncFacturaPayload, ncBoletaPayload]) {
            const res = await proveedor.emitirComprobante(p, { credentials: creds, httpClient });
            assert.equal(res.status, 'PENDING_SUNAT');
        }
        await proveedor.generarAnulacion({
            tipoDeComprobante: 2, serie: 'BBB1', numero: 1, motivo: 'ANULACION DEMO', codigoUnico: 'FGAF-4'
        }, { credentials: creds, httpClient });
        await proveedor.consultarComprobante({ tipoDeComprobante: 2, serie: 'BBB1', numero: 1 }, { credentials: creds, httpClient });
        await proveedor.consultarAnulacion({ tipoDeComprobante: 2, serie: 'BBB1', numero: 1 }, { credentials: creds, httpClient });

        assert.deepEqual(llamadas, [
            'generar_comprobante:2:BBB1',
            'generar_comprobante:1:FFF1',
            'generar_comprobante:3:FFF1',
            'generar_comprobante:3:BBB1',
            'generar_anulacion:2:BBB1',
            'consultar_comprobante:2:BBB1',
            'consultar_anulacion:2:BBB1'
        ]);
    } finally {
        process.env.FAREGAS_NUBEFACT_DEMO_AUTORIZADO = 'false';
    }
});

test('readiness completo para borrador #4 (SURCO 98, boleta S/ 80) pasa CREDENCIALES, DETRACCION, V2 e INTEGRACION al autorizar y bloquea sin autorización', async () => {
    const dbEstado = {
        async query() {
            return {
                rowCount: 1,
                rows: [{
                    planta_key: '98',
                    empresa_key: 'FAREGAS',
                    ruc_emisor: '20521536463',
                    razon_social_emisor: 'FAREGAS S.A.C.',
                    direccion_emisor: 'SURCO',
                    cuenta_banco_nacion: null,
                    entorno: 'DEMO',
                    credencial_clave: 'FAREGAS'
                }]
            };
        }
    };
    const resumenBorrador4 = {
        sede: { key: '98' },
        cliente: { numeroDocumento: '12345678', nombreRazonSocial: 'CLIENTE SURCO' },
        emisor: { ruc: '20521536463', razonSocial: 'FAREGAS S.A.C.' },
        comprobante: { tipo: 'BOLETA', serie: 'BBB1' },
        items: [{ productoFacturacionId: 1 }],
        totales: { total: 80, baseImponible: 67.80, igv: 12.20, descuento: 0, totalGratuito: 0 },
        errores: [],
        advertencias: []
    };

    // Sin autorización explícita -> INTEGRACION bloqueado
    process.env.FAREGAS_NUBEFACT_DEMO_AUTORIZADO = 'false';
    const estadoBloqueado = await configService.obtenerEstadoParaPlanta('98', dbEstado);
    assert.equal(estadoBloqueado.enabled, false);
    const checksBloqueados = readiness._private.construirChecksCertificado({
        resumen: resumenBorrador4, integracion: estadoBloqueado, certificadoId: 4
    });
    assert.equal(checksBloqueados.estado, 'BLOQUEADO');
    assert.equal(checksBloqueados.checks.find(c => c.codigo === 'INTEGRACION').estado, 'BLOQUEO');

    // Con autorización DEMO compartida -> LISTO (0 bloqueos)
    process.env.FAREGAS_NUBEFACT_DEMO_AUTORIZADO = 'true';
    try {
        const estadoActivo = await configService.obtenerEstadoParaPlanta('98', dbEstado);
        assert.equal(estadoActivo.enabled, true);
        assert.equal(estadoActivo.configured, true);
        const checksOk = readiness._private.construirChecksCertificado({
            resumen: resumenBorrador4, integracion: estadoActivo, certificadoId: 4
        });
        assert.equal(checksOk.estado, 'LISTO');
        assert.equal(checksOk.bloqueos, 0);
        for (const codigo of ['CREDENCIALES', 'DETRACCION', 'MOTOR_CORRELATIVOS_V2', 'INTEGRACION', 'SERIE']) {
            assert.equal(checksOk.checks.find(c => c.codigo === codigo)?.estado, 'OK', codigo);
        }
    } finally {
        process.env.FAREGAS_NUBEFACT_DEMO_AUTORIZADO = 'false';
    }
});

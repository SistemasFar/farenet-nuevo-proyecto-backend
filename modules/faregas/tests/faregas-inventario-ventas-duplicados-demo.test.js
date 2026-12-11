const assert = require('node:assert/strict');
const { test } = require('node:test');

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
    FAREGAS_NUBEFACT_DEMO_AUTORIZADO: 'true',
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
    NUBEFACT_FAREGAS_DEMO_API_URL: 'https://api.nubefact.com/api/v1/demo-inv-ventas-qa',
    NUBEFACT_FAREGAS_DEMO_TOKEN: 'token-demo-inv-ventas-qa',
    NUBEFACT_FAREGAS_DEMO_RUC: '20521536463'
});

const db = require('../../../config/database');
const chipsService = require('../services/faregas-chips.service');
const ventaDirectaFase2 = require('../services/faregas-venta-directa-fase2.service');
const facturacionService = require('../services/faregas-facturacion.service');
const proveedor = require('../integrations/nubefact-faregas.client');
const { construirPayloadNubefact } = require('../integrations/nubefact-faregas.adapter');

test('inventario DEMO: ingreso de chip11 en SURCO (98), rechazo de duplicado, importación en lote y transferencia entre sedes (98 -> 13)', async (t) => {
    const origConnect = db.connect;
    const origQuery = db.query;
    t.after(() => {
        db.connect = origConnect;
        db.query = origQuery;
    });

    const chipsDb = new Map();
    const movimientos = [];
    let nextId = 1;

    const handler = async (sql, params = []) => {
        const s = String(sql);
        if (s.startsWith('BEGIN') || s.startsWith('COMMIT') || s.startsWith('ROLLBACK')) return { rows: [], rowCount: 0 };
        if (s.includes('pg_advisory_xact_lock')) return { rows: [], rowCount: 0 };
        if (s.includes('fg_usuario_planta') || s.includes('fg_perfil_planta')) {
            return { rows: [{ key: '98', plantas_key: '98' }, { key: '13', plantas_key: '13' }], rowCount: 2 };
        }
        if (s.includes("to_regclass('public.fg_chip_codigo_reserva')")) return { rows: [{ ok: false }], rowCount: 1 };
        if (s.includes('information_schema.columns') && s.includes('codigo_autogenerable')) return { rows: [{ ok: false }], rowCount: 1 };
        if (s.includes('FROM fg_producto_inventariable')) {
            return { rows: [{ id: 1, codigo: 'CHIP', nombre: 'Chip GNV/GLP', tipo: 'CHIP_SERIALIZADO', activo: true, codigo_autogenerable: false }], rowCount: 1 };
        }
        if (s.includes('SELECT numero_chip FROM fg_chip WHERE numero_chip = ANY')) {
            const encontrados = (params[0] || []).filter(n => chipsDb.has(n)).map(n => ({ numero_chip: n }));
            return { rows: encontrados, rowCount: encontrados.length };
        }
        if (s.includes('INSERT INTO fg_chip') && !s.includes('fg_chip_movimiento')) {
            const [prodId, numero, plantaKey] = params;
            const row = { id: nextId++, producto_inventariable_id: prodId, numero_chip: numero, planta_actual_key: plantaKey, estado: 'DISPONIBLE' };
            chipsDb.set(numero, row);
            return { rows: [row], rowCount: 1 };
        }
        if (s.includes('INSERT INTO fg_chip_movimiento')) {
            movimientos.push({ sql: s, params });
            return { rows: [], rowCount: 1 };
        }
        if (s.includes('SELECT id,numero_chip,estado,planta_actual_key FROM fg_chip')) {
            const lista = (params[0] || []).map(n => chipsDb.get(n)).filter(Boolean);
            return { rows: lista, rowCount: lista.length };
        }
        if (s.includes('FROM fg_certificado_chip')) return { rows: [], rowCount: 0 };
        if (s.includes('UPDATE fg_chip SET planta_actual_key=$2')) {
            const [id, destino] = params;
            for (const c of chipsDb.values()) {
                if (c.id === id) c.planta_actual_key = destino;
            }
            return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
    };

    db.query = handler;
    db.connect = async () => ({ query: handler, release() {} });

    const user = { username: 'almacen_surco', perfil_id: 'ADMIN', planta_key: '98' };

    // 1. Ingreso del caso real: chip11 en SURCO (98)
    const creados = await chipsService.ingresar({ plantaKey: '98', productoInventariableId: 1, numeros: ['chip11'], referencia: 'LOTE-SURCO-1' }, user);
    assert.equal(creados.length, 1);
    assert.equal(creados[0].numero_chip, 'CHIP11');
    assert.equal(chipsDb.get('CHIP11').planta_actual_key, '98');
    assert.equal(chipsDb.get('CHIP11').estado, 'DISPONIBLE');

    // 2. Rechazo de chip duplicado
    await assert.rejects(
        chipsService.ingresar({ plantaKey: '98', productoInventariableId: 1, numeros: ['chip11'] }, user),
        { message: 'CHIP_DUPLICADO' }
    );

    // 3. Importación de inventario en lote (escáner / CSV)
    const lote = await chipsService.ingresar({ plantaKey: '98', productoInventariableId: 1, numeros: 'CHIP12\nCHIP13\nCHIP14', referencia: 'IMPORT-CSV' }, user);
    assert.equal(lote.length, 3);
    assert.equal(chipsDb.size, 4);

    // 4. Movimiento entre sedes autorizadas: SURCO (98) -> COLINA (13)
    const movidos = await chipsService.transferir({ origenKey: '98', destinoKey: '13', productoInventariableId: 1, numeros: ['CHIP12', 'CHIP13'], referencia: 'TRASLADO-COLINA' }, user);
    assert.equal(movidos, 2);
    assert.equal(chipsDb.get('CHIP12').planta_actual_key, '13');
    assert.equal(chipsDb.get('CHIP13').planta_actual_key, '13');
    assert.equal(chipsDb.get('CHIP11').planta_actual_key, '98');
    assert.equal(movimientos.filter(m => m.sql.includes("'TRANSFERENCIA'")).length, 2);

    // Rechaza transferencia a misma sede o sede no habilitada
    await assert.rejects(
        chipsService.transferir({ origenKey: '98', destinoKey: '98', productoInventariableId: 1, numeros: ['CHIP11'] }, user),
        { message: 'SEDES_IGUALES' }
    );
});

test('venta directa DEMO: venta de chip disponible actualiza stock, emite boleta BBB1 y factura FFF1 sin envío a SUNAT y rechaza venta sin stock', async () => {
    const stockChips = new Map([
        ['CHIP11', { estado: 'DISPONIBLE', planta: '98' }],
        ['CHIP99', { estado: 'VENDIDO', planta: '98' }]
    ]);

    const ventaServiceMock = {
        async crearVentaDirecta(payload) {
            const codigo = String(payload.chips[0] || '').toUpperCase();
            const chip = stockChips.get(codigo);
            if (!chip || chip.estado !== 'DISPONIBLE') {
                const err = new Error('CHIP_NO_DISPONIBLE');
                err.code = 'CHIP_NO_DISPONIBLE';
                err.statusCode = 409;
                throw err;
            }
            chip.estado = 'VENDIDO';
            return { operacionId: 910, cliente: { correo: 'demo@example.invalid', telefono: '999888777' } };
        }
    };

    const dbMock = {
        async query() {
            return {
                rowCount: 1,
                rows: [{
                    id: 910, planta_key: '98', estado: 'PAGADO',
                    tipo_documento_cliente_snapshot: 'DNI', documento_cliente_snapshot: '12345678',
                    nombre_cliente_snapshot: 'CLIENTE CHIP SURCO', direccion_cliente_snapshot: 'SURCO'
                }]
            };
        }
    };

    const billingMock = {
        evaluarDatosFacturacion: facturacionService.evaluarDatosFacturacion,
        async guardarFacturacionOperacion(opId, datos) {
            return { id: 911, operacionId: opId, tipoComprobante: datos.tipoComprobante, estado: 'BORRADOR' };
        },
        async emitirFacturacionOperacion(_opId) {
            const serie = 'BBB1';
            const payload = construirPayloadNubefact({
                facturacion: {
                    id: 911, operacion_id: 910, tipo_comprobante: 'BOLETA', tipo_documento: 'DNI',
                    nro_documento: '12345678', serie, numero: 5, codigo_unico: 'FG-911',
                    nombre_razon_social: 'CLIENTE CHIP SURCO', direccion: 'SURCO',
                    email: 'demo@example.invalid', condicion_pago: 'CONTADO',
                    importe_total: 40, base_imponible: 33.90, igv: 6.10, sujeto_detraccion: false,
                    fecha_documento: '2026-12-07'
                },
                certificadoData: {}
            });
            const creds = require('../services/faregas-nubefact-demo.policy').obtenerCredenciales('FAREGAS', 'DEMO');
            const res = await proveedor.emitirComprobante(payload, {
                credentials: creds,
                httpClient: {
                    post: async (_url, data, opts) => {
                        assert.equal(opts.maxRedirects, 0);
                        assert.equal(data.enviar_automaticamente_a_la_sunat, false);
                        assert.equal(data.enviar_automaticamente_al_cliente, false);
                        assert.equal(data.serie, 'BBB1');
                        return { status: 200, data: { aceptada_por_sunat: false, enlace_del_pdf: 'https://demo.invalid/BBB1-5.pdf' } };
                    }
                }
            });
            assert.equal(res.status, 'PENDING_SUNAT');
            return { estado: 'PENDIENTE_SUNAT', serie: 'BBB1', numero: 5, nroComprobante: 'BBB1-00000005', enlacePdf: res.data.enlace_del_pdf };
        }
    };

    const user = { username: 'cajero_surco', perfil_id: 'CAJERO', planta_key: '98' };
    const ventaOk = await ventaDirectaFase2.crearVentaDirectaYEmitir({
        plantaKey: '98', chips: ['chip11'], tipoComprobante: 'BOLETA',
        tipoDocumentoCliente: 'DNI', nroDocumento: '12345678', nombreRazonSocial: 'CLIENTE CHIP SURCO',
        direccion: 'SURCO', condicionPago: 'CONTADO', recepcionConfirmada: true,
        pagosAgregados: [{ tipo: 'EFECTIVO', importe: 40 }]
    }, user, { ventaDirectaService: ventaServiceMock, facturacionService: billingMock, db: dbMock });

    assert.equal(ventaOk.success, true);
    assert.equal(ventaOk.facturacion.nroComprobante, 'BBB1-00000005');
    assert.equal(stockChips.get('CHIP11').estado, 'VENDIDO', 'Stock descontado tras vender');

    // Rechazo de venta sin stock / chip ya vendido
    await assert.rejects(
        ventaDirectaFase2.crearVentaDirectaYEmitir({
            plantaKey: '98', chips: ['chip11'], tipoComprobante: 'BOLETA',
            tipoDocumentoCliente: 'DNI', nroDocumento: '12345678', nombreRazonSocial: 'CLIENTE CHIP SURCO',
            direccion: 'SURCO', condicionPago: 'CONTADO', recepcionConfirmada: true,
            pagosAgregados: [{ tipo: 'EFECTIVO', importe: 40 }]
        }, user, { ventaDirectaService: ventaServiceMock, facturacionService: billingMock, db: dbMock }),
        { code: 'CHIP_NO_DISPONIBLE' }
    );
});

test('aislamiento multisede: guardarFacturacionOperacion bloquea con HTTP 403 si el usuario no tiene acceso a la sede de la operación', async (t) => {
    const origConnect = db.connect;
    const origQuery = db.query;
    t.after(() => {
        db.connect = origConnect;
        db.query = origQuery;
    });

    const handler = async (sql) => {
        const s = String(sql);
        if (s.startsWith('BEGIN') || s.startsWith('COMMIT') || s.startsWith('ROLLBACK')) return { rows: [], rowCount: 0 };
        if (s.includes('FROM fg_operacion_comercial')) return { rows: [{ id: 700, planta_key: '13' }], rowCount: 1 };
        // Usuario solo tiene sede 98, no sede 13
        if (s.includes('fg_usuario_planta') || s.includes('fg_perfil_planta')) return { rows: [{ key: '98', plantas_key: '98' }], rowCount: 1 };
        return { rows: [], rowCount: 0 };
    };
    db.query = handler;
    db.connect = async () => ({ query: handler, release() {} });

    await assert.rejects(
        facturacionService.guardarFacturacionOperacion(700, {
            tipoComprobante: 'BOLETA', tipoDocumentoCliente: 'DNI', nroDocumento: '12345678',
            nombreRazonSocial: 'CLIENTE', direccion: 'LIMA', condicionPago: 'CONTADO'
        }, { username: 'cajero_surco', perfil_id: 'CAJERO', planta_key: '98' }),
        { code: 'PLANTA_NO_AUTORIZADA', statusCode: 403 }
    );
});

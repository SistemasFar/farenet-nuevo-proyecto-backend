const assert = require('node:assert/strict');
const { test } = require('node:test');

// Perfil DEMO compartido automático multisede (como AWS v1.1.1 + readiness patch)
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
    NUBEFACT_FAREGAS_DEMO_API_URL: 'https://api.nubefact.com/api/v1/demo-duplicado-qa',
    NUBEFACT_FAREGAS_DEMO_TOKEN: 'token-demo-duplicado-qa',
    NUBEFACT_FAREGAS_DEMO_RUC: '20521536463'
});

const db = require('../../../config/database');
const authService = require('../services/faregas-auth.service');
const clientesService = require('../services/faregas-clientes.service');
const duplicadosService = require('../services/faregas-duplicados.service');
const facturacionService = require('../services/faregas-facturacion.service');
const kardex = require('../services/faregas-correlativos-kardex.service');
const certificadosService = require('../services/faregas-certificados.service');
const rectificaciones = require('../services/faregas-rectificaciones.service')._private;
const reemplazos = require('../services/faregas-certificado-reemplazo.service');

test('duplicado DEMO compartido: flujo completo S/ 50.00 (boleta y factura), idempotencia, reintento sin doble cobro y con un solo número nuevo', async (t) => {
    const origConnect = db.connect;
    const origQuery = db.query;
    const origValidarPlanta = authService.validarAccesoPlanta;
    const origAsegurarCliente = clientesService.asegurarCliente;

    t.after(() => {
        db.connect = origConnect;
        db.query = origQuery;
        authService.validarAccesoPlanta = origValidarPlanta;
        clientesService.asegurarCliente = origAsegurarCliente;
        restaurar.forEach((deshacer) => deshacer());
    });

    authService.validarAccesoPlanta = async () => true;
    clientesService.asegurarCliente = async () => ({ id: 901 });
    // Este caso cubre el cobro y el comprobante con la entrega del número simulada. El consumo, la concurrencia y el
    // documento se prueban con base real en faregas-correcciones-integrales-http-pg17.test.js.
    const restaurar = [];
    const simular = (objeto, dobles) => {
        const reales = Object.fromEntries(Object.keys(dobles).map((clave) => [clave, objeto[clave]]));
        restaurar.push(() => Object.assign(objeto, reales));
        Object.assign(objeto, dobles);
    };
    const cuposSolicitados = [];
    let numerosEntregados = 0;
    simular(kardex, { reservarDuplicado: async (_client, { duplicadoId, permitirPendiente }) => { cuposSolicitados.push([duplicadoId, permitirPendiente]); } });
    simular(certificadosService, { obtenerPrevisualizacion: async () => ({ html: state.duplicado.html_original_snapshot }) });
    simular(rectificaciones, {
        consultaCertificadoBase: () => 'CERTIFICADO_VIGENTE', obtenerVersionActual: async () => 1, cargarSnapshotTecnico: async () => ({}),
        asegurarVersionOriginal: async () => ({ id: 1 }), obtenerVersionVigenteId: async () => 1
    });
    simular(reemplazos, {
        preparar: async (_client, id, { tipo, duplicadoId }) => {
            assert.deepEqual([id, tipo, duplicadoId], [4, 'DUPLICADO', 7]);
            const html = reemplazos.sustituirNumero(state.duplicado.html_original_snapshot, 'DG-41-000504', 'DG-41-000505');
            return {
                consumir: async () => ({ numeroAnterior: 'DG-41-000504', numeroNuevo: 'DG-41-000505', documento: { html, pdf: { enlace: '/v2.pdf' } } }),
                confirmar: async () => {
                    numerosEntregados += 1;
                    Object.assign(state.duplicado, { numero_anterior: 'DG-41-000504', numero_certificado: 'DG-41-000505', version_nueva_id: 2, html_nuevo: html });
                }
            };
        }
    });

    // Estado en memoria del duplicado de DG-41-000504 (SURCO 98, ABC123, S/ 50.00)
    const state = {
        duplicado: {
            id: 7,
            certificado_original_id: 4,
            operacion_id: 700,
            planta_key: '98',
            placa: 'ABC123',
            numero_certificado: 'DG-41-000504',
            numero_certificado_snapshot: 'DG-41-000504',
            tipo_certificado_clave: 'GLP_ANUAL',
            tipo_nombre_snapshot: 'Certificado Anual GLP',
            fecha_emision_snapshot: '2026-12-07',
            fecha_limite_snapshot: '2027-12-07',
            html_original_snapshot: '<html><body>CERTIFICADO DG-41-000504 ABC123</body></html>',
            precio: 50,
            estado: 'PENDIENTE_PAGO',
            operacion_estado: 'BORRADOR',
            importe_total: 50,
            facturacion_id: null,
            facturacion_id_real: null,
            facturacion_estado: null,
            aceptada_sunat: null,
            entorno_facturador: null,
            nro_comprobante: null,
            tipo_comprobante: null,
            serie: null,
            numero: null,
            condicion_pago: null,
            enlace_pdf: null,
            enlace_xml: null,
            enlace_pdf_faregas: null,
            numero_duplicado: 1,
            solicitado_por: 'cajero_surco',
            pagos: []
        },
        pagosGuardados: 0,
        emisionesIntentadas: 0,
        correlativoCertificadoTocado: false
    };

    const queryHandler = async (sql, params = []) => {
        const s = String(sql);
        if (s.includes('fg_correlativo_certificado')) {
            state.correlativoCertificadoTocado = true;
            throw new Error('NO_DEBE_CONSUMIR_CORRELATIVO_CERTIFICADO');
        }
        if (s.startsWith('BEGIN') || s.startsWith('COMMIT') || s.startsWith('ROLLBACK')) return { rows: [], rowCount: 0 };
        if (s.includes('SELECT estado, fecha_anulacion FROM fg_certificado')) return { rows: [{ estado: 'EMITIDO', fecha_anulacion: null }], rowCount: 1 };
        if (s === 'CERTIFICADO_VIGENTE') return { rows: [{ estado: 'EMITIDO', fecha_anulacion: null, numero_certificado: 'DG-41-000504' }], rowCount: 1 };
        if (s.includes('enlace_pdf_original IS NOT NULL')) return { rows: [{}], rowCount: 1 };
        if (s.includes('INSERT INTO fg_certificado_version')) return { rows: [{ id: 2 }], rowCount: 1 };
        if (s.includes("SELECT snapshot_datos #>> '{formatoDatosSnapshot")) return { rows: [{ html: state.duplicado.html_nuevo }], rowCount: 1 };
        if (s.includes('SELECT certificado_original_id AS id')) return { rows: [{ id: 4 }], rowCount: 1 };
        if (s.startsWith('SELECT * FROM fg_certificado_duplicado')) return { rows: [{ ...state.duplicado }], rowCount: 1 };
        if (s.includes('SELECT id FROM fg_certificado_duplicado WHERE id=$1 FOR UPDATE')) return { rows: [{ id: 7 }], rowCount: 1 };
        if (s.includes('FROM fg_certificado_duplicado d')) return { rows: [{ ...state.duplicado }], rowCount: 1 };
        if (s.includes('FROM fg_orden_pago o') && s.includes('JOIN fg_pago p')) return { rows: state.duplicado.pagos, rowCount: state.duplicado.pagos.length };
        if (s.includes('UPDATE fg_operacion_comercial')) return { rows: [], rowCount: 1 };
        if (s.includes('UPDATE fg_facturacion f') && s.includes('sede_nombre_snapshot')) return { rows: [{ id: 880 }], rowCount: 1 };
        if (s.includes("SET facturacion_id=$2, estado='PENDIENTE_COMPROBANTE'")) {
            state.duplicado.facturacion_id = params[1];
            state.duplicado.facturacion_id_real = params[1];
            state.duplicado.facturacion_estado ||= 'BORRADOR';
            state.duplicado.estado = 'PENDIENTE_COMPROBANTE';
            return { rows: [], rowCount: 1 };
        }
        if (s.includes('SELECT estado FROM fg_facturacion WHERE operacion_id=$1')) {
            return { rows: [{ estado: state.duplicado.facturacion_estado || 'BORRADOR' }], rowCount: 1 };
        }
        if (s.includes('SELECT id FROM fg_facturacion WHERE operacion_id=$1')) {
            return { rows: [{ id: state.duplicado.facturacion_id_real || 880 }], rowCount: 1 };
        }
        if (s.includes('UPDATE fg_certificado_duplicado') && s.includes('fecha_disponible = COALESCE')) {
            state.duplicado.facturacion_id = params[1];
            state.duplicado.estado = 'DISPONIBLE';
            state.duplicado.fecha_disponible = '2026-12-07T18:30:00Z';
            return { rows: [], rowCount: 1 };
        }
        if (s.includes('cantidad_descargas=cantidad_descargas+1')) return { rows: [], rowCount: 1 };
        return { rows: [], rowCount: 0 };
    };

    db.query = queryHandler;
    db.connect = async () => ({ query: queryHandler, release() {} });

    const pagosMock = {
        async guardarPagosOperacion(_opId, data) {
            assert.equal(data.importeTotal, 50);
            state.pagosGuardados += 1;
            state.duplicado.operacion_estado = 'PAGADO';
            state.duplicado.pagos = [{ id: 1, importe: 50, tipoContadoKey: 'EFECTIVO' }];
        }
    };

    // Escenario 1: Primer intento falla NubeFact (timeout) -> pagos se guardan 1 sola vez y duplicado queda PENDIENTE_COMPROBANTE
    const factMockFallo = {
        evaluarDatosFacturacion: facturacionService.evaluarDatosFacturacion,
        async guardarFacturacionOperacion() {
            state.duplicado.facturacion_id_real = 880;
            state.duplicado.facturacion_estado ||= 'BORRADOR';
            state.duplicado.condicion_pago = 'CONTADO';
        },
        async emitirFacturacionOperacion() {
            state.emisionesIntentadas += 1;
            state.duplicado.facturacion_estado = 'ERROR';
            const err = new Error('NUBEFACT_ERROR');
            err.code = 'NUBEFACT_ERROR';
            err.statusCode = 502;
            throw err;
        },
        async reintentarFacturacionOperacion() {
            throw new Error('NO_ESPERADO_EN_PRIMER_INTENTO');
        }
    };

    const user = { username: 'cajero_surco', perfil_id: 'CAJERO', planta_key: '98' };
    const payloadBoleta = {
        recepcionConfirmada: true,
        pagos: [{ tipo: 'EFECTIVO', importe: 50 }],
        facturacion: {
            tipoComprobante: 'BOLETA',
            tipoDocumentoCliente: 'DNI',
            nroDocumento: '12345678',
            nombreRazonSocial: 'JUAN PEREZ',
            direccion: 'SURCO',
            condicionPago: 'CONTADO'
        }
    };

    await assert.rejects(
        duplicadosService.procesar(7, payloadBoleta, user, { pagosService: pagosMock, facturacionService: factMockFallo }),
        { code: 'NUBEFACT_ERROR' }
    );
    assert.equal(state.pagosGuardados, 1);
    assert.equal(state.emisionesIntentadas, 1);
    assert.equal(state.duplicado.estado, 'PENDIENTE_COMPROBANTE');

    // Escenario 2: Reintento tras fallo -> NO vuelve a cobrar ni guardar pagos; emite boleta BBB1 DEMO y habilita duplicado
    const factMockOk = {
        evaluarDatosFacturacion: facturacionService.evaluarDatosFacturacion,
        async guardarFacturacionOperacion() {
            assert.fail('No debe sobrescribir facturación preparada en reintento.');
        },
        async emitirFacturacionOperacion() {
            state.emisionesIntentadas += 1;
            Object.assign(state.duplicado, {
                facturacion_estado: 'PENDIENTE_SUNAT',
                entorno_facturador: 'DEMO',
                tipo_comprobante: 'BOLETA',
                serie: 'BBB1',
                numero: 2,
                nro_comprobante: 'BBB1-00000002',
                enlace_pdf: 'https://demo.nubefact.invalid/BBB1-2.pdf'
            });
            return {
                estado: 'PENDIENTE_SUNAT',
                entornoFacturador: 'DEMO',
                nroComprobante: 'BBB1-00000002',
                enlacePdf: 'https://demo.nubefact.invalid/BBB1-2.pdf'
            };
        }
    };

    const resOk = await duplicadosService.procesar(7, payloadBoleta, user, { pagosService: pagosMock, facturacionService: factMockOk });
    assert.equal(state.pagosGuardados, 1, 'Cero doble cobro en reintento');
    assert.deepEqual(cuposSolicitados, [[7, false], [7, true]], 'El reintento pide el mismo cupo y, como ya está cobrado, puede esperar');
    assert.equal(state.emisionesIntentadas, 2);
    assert.equal(resOk.estado, 'DISPONIBLE');
    assert.equal(resOk.nroComprobante, 'BBB1-00000002');
    assert.deepEqual([resOk.numeroAnterior, resOk.numeroCertificado], ['DG-41-000504', 'DG-41-000505']);
    assert.equal(state.correlativoCertificadoTocado, false, 'El número solo lo entrega el reemplazo');

    // Escenario 3: Idempotencia total — reenviar procesar sobre duplicado DISPONIBLE no vuelve a cobrar ni llamar a NubeFact
    const resIdem = await duplicadosService.procesar(7, payloadBoleta, user, {
        pagosService: { guardarPagosOperacion: () => assert.fail('No debe volver a cobrar') },
        facturacionService: {
            evaluarDatosFacturacion: facturacionService.evaluarDatosFacturacion,
            emitirFacturacionOperacion: () => assert.fail('No debe volver a emitir')
        }
    });
    assert.equal(resIdem.estado, 'DISPONIBLE');
    assert.equal(resIdem.nroComprobante, 'BBB1-00000002');
    assert.equal(numerosEntregados, 1, 'El duplicado entrega un solo número');

    // Escenario 4: Vista y descarga muestran el documento con el número nuevo
    const vista = await duplicadosService.obtenerVista(7, user);
    assert.equal(vista.numeroCertificado, 'DG-41-000505');
    assert.match(vista.html, /DG-41-000505/);
    const doc = await duplicadosService.obtenerDocumento(7, user);
    assert.equal(doc.filename, 'Certificado_Duplicado_DG-41-000505.pdf');
    assert.equal(doc.html, state.duplicado.html_nuevo);
});

test('reservarEmisionOperacion en DEMO compartido bloquea documentos de PRODUCCION y concurrencia EMISION_EN_PROCESO', async (t) => {
    const origConnect = db.connect;
    const origQuery = db.query;
    const origValidarPlanta = authService.validarAccesoPlanta;
    t.after(() => {
        db.connect = origConnect;
        db.query = origQuery;
        authService.validarAccesoPlanta = origValidarPlanta;
    });
    authService.validarAccesoPlanta = async () => true;

    const simularOperacion = (factRow) => {
        const handler = async (sql) => {
            const s = String(sql);
            if (s.startsWith('BEGIN') || s.startsWith('COMMIT') || s.startsWith('ROLLBACK')) return { rows: [], rowCount: 0 };
            if (s.includes('fg_usuario_planta') || s.includes('fg_perfil_planta')) return { rows: [{ key: '98', plantas_key: '98' }], rowCount: 1 };
            if (s.includes('FROM fg_operacion_comercial')) return { rows: [{ id: 700, planta_key: '98', importe_total: 50, base_imponible: 42.37, igv: 7.63, moneda_key: 'sol' }], rowCount: 1 };
            if (s.includes('FROM fg_facturacion WHERE operacion_id')) return { rows: [factRow], rowCount: 1 };
            if (s.includes('current_database()')) return { rows: [{ nombre: 'inspeccion', rol: 'faregas_app_user' }], rowCount: 1 };
            if (s.includes('FROM fg_planta p')) return { rows: [{ planta_key: '98', empresa_key: 'FAREGAS', ruc_emisor: '20521536463', razon_social_emisor: 'FAREGAS', direccion_emisor: 'SURCO', entorno: 'DEMO', credencial_clave: 'FAREGAS' }], rowCount: 1 };
            if (s.includes('FROM fg_serie_comprobante')) return { rows: [{ id: 501, planta_key: '98', empresa_key: 'FAREGAS', tipo_comprobante: 'FACTURA', serie: 'FFF1', ultimo_numero: 1, autogenerada: true, proveedor_emision: 'NUBEFACT', entorno_emision: 'DEMO', confirmada_produccion: false }], rowCount: 1 };
            if (s.includes('FROM fg_operacion_detalle')) return { rows: [{ id: 1, orden: 1, tipo_item: 'PRODUCTO', producto_facturacion_id: null, codigo_sku_snapshot: 'DUPLICADO_CERTIFICADO', descripcion_snapshot: 'DUPLICADO - Certificado Anual GLP', unidad_snapshot: 'ZZ', cantidad: 1, valor_unitario: 42.37, precio_unitario: 50, base_imponible: 42.37, igv: 7.63, importe_total: 50, codigo_sunat_snapshot: '82121500', afectacion_igv_snapshot: '10' }], rowCount: 1 };
            return { rows: [], rowCount: 0 };
        };
        db.query = handler;
        db.connect = async () => ({ query: handler, release() {} });
    };

    const user = { username: 'cajero_surco', perfil_id: 'CAJERO', planta_key: '98' };

    // 1. Documento de PRODUCCION nunca puede ser emitido ni alterado en DEMO compartido
    simularOperacion({
        id: 990, operacion_id: 700, tipo_comprobante: 'FACTURA', estado: 'BORRADOR',
        entorno_facturador: 'PRODUCCION', serie_comprobante_id: 10, serie: 'F001', numero: 100
    });
    await assert.rejects(
        facturacionService.emitirFacturacionOperacion(700, user),
        { code: 'NUBEFACT_DEMO_DOCUMENTO_NO_AUTORIZADO' }
    );

    // 2. Concurrencia: si una emisión DEMO está PENDIENTE dentro del retryLockMs, el segundo llamado recibe EMISION_EN_PROCESO
    simularOperacion({
        id: 991, operacion_id: 700, tipo_comprobante: 'FACTURA', tipo_documento_cliente: 'RUC',
        nro_documento: '20521536463', nombre_razon_social: 'EMPRESA QA S.A.C.', direccion: 'LIMA',
        moneda_key: 'sol', base_imponible: 42.37, igv: 7.63, importe_total: 50, condicion_pago: 'CONTADO',
        estado: 'PENDIENTE', entorno_facturador: 'DEMO', serie_comprobante_id: 501,
        serie: 'FFF1', numero: 2, nro_comprobante: 'FFF1-00000002', empresa_key: 'FAREGAS',
        ruc_emisor: '20521536463', planta_key: '98', intentos: 1,
        fecha_ultimo_intento: new Date().toISOString()
    });
    await assert.rejects(
        facturacionService.emitirFacturacionOperacion(700, user),
        { code: 'EMISION_EN_PROCESO' }
    );
});

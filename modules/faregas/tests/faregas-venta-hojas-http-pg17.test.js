// Venta de hojas GNV, GLP y Conformidad (migración 023) por HTTP y con PostgreSQL 17 real, aislado y con datos sintéticos.
// Solo con FAREGAS_LAB_PORT y FAREGAS_KARDEX_LAB_DB=inspeccion. NubeFact se sustituye en la red: no se emite ningún documento real.
const puerto = process.env.FAREGAS_LAB_PORT;
const activo = Boolean(puerto) && process.env.FAREGAS_KARDEX_LAB_DB === 'inspeccion';
if (activo) {
    Object.assign(process.env, {
        NODE_ENV: 'test', APP_DATABASE_ENVIRONMENT: 'DESARROLLO',
        DB_HOST: '127.0.0.1', DB_PORT: puerto, DB_NAME: 'inspeccion', DB_USER: 'faregas_app_user', DB_PASSWORD: 'lab',
        JWT_SECRET_FAREGAS: 'laboratorio', NUBEFACT_ENABLED: 'true', NUBEFACT_ENVIRONMENT: 'DEMO',
        NUBEFACT_CORRELATIVOS_V2_ENABLED: 'true', NUBEFACT_ENVIAR_SUNAT: 'false', NUBEFACT_ENVIAR_CLIENTE: 'false',
        NUBEFACT_PRODUCTION_CONFIRMED: 'false', NUBEFACT_SIMULATION_ENABLED: 'false', NUBEFACT_RETRY_LOCK_MS: '0',
        NUBEFACT_DETRACCION_DECISION: 'POR_OPERACION', NUBEFACT_FAREGAS_DEMO_CREDENTIAL_ALIAS: '',
        FAREGAS_NUBEFACT_DEMO_ONLY: 'false', FAREGAS_NUBEFACT_DEMO_COMPARTIDO: 'true', FAREGAS_NUBEFACT_DEMO_AUTORIZADO: 'true',
        FAREGAS_DEMO_SEDES_JSON: '', FAREGAS_DEMO_EMPRESAS_AUTORIZADAS: 'FAREGAS',
        NUBEFACT_FAREGAS_DEMO_API_URL: 'https://api.nubefact.com/api/v1/laboratorio', NUBEFACT_FAREGAS_DEMO_TOKEN: 'laboratorio',
        NUBEFACT_FAREGAS_DEMO_RUC: '20100070970',
        FAREGAS_COMPROBANTES_STORAGE_PATH: require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'fg-hojas-'))
    });
}
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

test('venta de hojas', { skip: !activo }, async (t) => {
    const axios = require('axios');
    const jwt = require('jsonwebtoken');
    const db = require('../../../config/database');
    const admin = new Pool({ host: '127.0.0.1', port: puerto, user: 'faregas_sandbox', database: 'inspeccion' });
    const uno = async (sql, args) => (await admin.query(sql, args)).rows[0];
    assert.equal((await db.query('SELECT host(inet_server_addr()) AS h')).rows[0].h, '127.0.0.1');

    const enviados = [];
    const generados = new Set();
    let proveedor = 'OK', aceptaBajas = true;
    t.mock.method(axios, 'post', async (url, payload) => {
        assert.equal(url, process.env.NUBEFACT_FAREGAS_DEMO_API_URL);
        enviados.push(payload);
        if (proveedor === 'CAIDO') throw Object.assign(new Error('timeout'), { isAxiosError: true, code: 'ECONNABORTED' });
        const clave = `${payload.serie}-${payload.numero}`;
        if (/anulacion/.test(payload.operacion)) return { status: 200, data: { sunat_ticket_numero: 'T1', aceptada_por_sunat: aceptaBajas } };
        if (payload.operacion === 'consultar_comprobante' && !generados.has(clave)) return { status: 400, data: { errors: 'El documento no existe en NUBEFACT', codigo: 24 } };
        if (payload.operacion === 'generar_comprobante') generados.add(clave);
        return { status: 200, data: { aceptada_por_sunat: false, codigo_hash: 'hash', enlace_del_pdf: 'https://www.nubefact.com/cpe/x.pdf', enlace_del_xml: 'https://www.nubefact.com/cpe/x.xml', enlace: 'https://www.nubefact.com/cpe/x',
            serie: payload.serie, numero: payload.numero } };
    });

    await admin.query(`
        INSERT INTO moneda (key, nombre) VALUES ('sol', 'Soles') ON CONFLICT DO NOTHING;
        INSERT INTO formapago (key, nombre) VALUES ('contado', 'Contado'), ('credito', 'Credito') ON CONFLICT DO NOTHING;
        INSERT INTO tipocontado (key, nombre) VALUES ('efectivo', 'Efectivo') ON CONFLICT DO NOTHING;
        INSERT INTO fg_empresa (key, nombre) VALUES ('FAREGAS', 'Laboratorio') ON CONFLICT DO NOTHING;
        UPDATE fg_empresa SET ruc = '20100070970', activo = TRUE, direccion = 'LIMA' WHERE key = 'FAREGAS';
        INSERT INTO fg_empresa_facturador (empresa_key, credencial_clave) VALUES ('FAREGAS', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_planta (key, nombre, empresa_key, telefono, correo) VALUES ('98', 'SURCO', 'FAREGAS', '000', 'sede@lab.pe'), ('13', 'COLINA', 'FAREGAS', NULL, NULL), ('160', 'SURQUILLO', 'FAREGAS', NULL, NULL) ON CONFLICT DO NOTHING;
        INSERT INTO fg_serie_comprobante (planta_key, tipo_comprobante, serie, es_predeterminada, proveedor_emision, entorno_emision, empresa_key) VALUES
            ('98', 'BOLETA', 'BBB1', TRUE, 'NUBEFACT', 'DEMO', 'FAREGAS'), ('98', 'FACTURA', 'FFF1', TRUE, 'NUBEFACT', 'DEMO', 'FAREGAS'), ('13', 'BOLETA', 'BBB2', TRUE, 'NUBEFACT', 'DEMO', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_hoja_punto_venta (planta_key, nombre, telefono, correo, predeterminado, usuario) VALUES ('98', 'FAREGAS - SURCO', '932601537', 'surco@lab.pe', true, 'lab');
        INSERT INTO fg_perfil (clave, nombre) VALUES ('JEFE', 'Administra hojas'), ('CAJA', 'Vende'), ('MIRA', 'Solo inicio') ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario (username, user_type, contrasenha, perfil_id, estado) VALUES ('jefe', 'LAB', 'x', 'JEFE', TRUE), ('caja', 'LAB', 'x', 'CAJA', TRUE), ('mira', 'LAB', 'x', 'MIRA', TRUE) ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario_planta (usuario_username, plantas_key) SELECT u, k FROM unnest(ARRAY['jefe', 'caja', 'mira']) u, unnest(ARRAY['13', '98', '160']) k ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_planta (perfil_clave, planta_key) SELECT u, k FROM unnest(ARRAY['JEFE', 'CAJA', 'MIRA']) u, unnest(ARRAY['13', '98', '160']) k ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave)
            SELECT p, k FROM unnest(ARRAY['JEFE', 'CAJA']) p, unnest(ARRAY['MENU_INICIO', 'MENU_CHIPS', 'MENU_CHIPS_INVENTARIO', 'MENU_CHIPS_VENTAS', 'CHIPS_VER', 'CHIPS_INGRESAR', 'CHIPS_VENDER', 'FAREGAS_SOLICITUD_CREAR']) k
            UNION ALL SELECT 'MIRA', 'MENU_INICIO'
            UNION ALL SELECT 'JEFE', k FROM unnest(ARRAY['FAREGAS_HOJAS_ADMINISTRAR', 'FAREGAS_ANULAR_COMPROBANTE', 'FAREGAS_SOLICITUD_VER', 'FAREGAS_SOLICITUD_AUTOAPROBAR', 'FAREGAS_SOLICITUD_AUTOEJECUTAR', 'FAREGAS_SOLICITUD_APROBAR', 'FAREGAS_CONFIRMAR_DEVOLUCION']) k
            ON CONFLICT DO NOTHING`);

    const express = require('express');
    const app = express();
    app.use(express.json());
    app.use('/api', require('../routes/faregas.routes'));
    const servidor = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
    t.after(async () => { await new Promise((ok) => servidor.close(ok)); await db.end(); await admin.end(); });
    const tokens = {};
    for (const [username, perfil_id, sede, nombre = username] of [['jefe', 'JEFE', '98'], ['caja', 'CAJA', '98'], ['mira', 'MIRA', '98'], ['caja', 'CAJA', '13', 'colina']]) {
        const session_jti = randomUUID();
        await admin.query("INSERT INTO fg_usuario_sesion (usuario_username, session_jti, planta_key, access_expires_utc) VALUES ($1, $2, $3, now() + interval '2 days')", [username, session_jti, sede]);
        tokens[nombre] = jwt.sign({ username, perfil_id, planta_key: sede, session_jti, faregas_flow: 'authenticated' }, 'laboratorio', { expiresIn: '1h' });
    }
    const pedir = async (quien, metodo, ruta, body) => {
        const r = await fetch(`http://127.0.0.1:${servidor.address().port}/api/chips${ruta}`, { method: metodo,
            headers: { authorization: `Bearer ${tokens[quien]}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
        const json = (r.headers.get('content-type') || '').includes('json');
        return { status: r.status, archivo: r.headers.get('content-disposition'), body: json ? await r.json() : Buffer.from(await r.arrayBuffer()) };
    };
    const bien = (r) => { assert.ok(r.status < 300, JSON.stringify(r)); return r.body; };
    const mal = (r, status, codigo) => assert.deepEqual([r.status, r.body.codigo ?? r.body.code], [status, codigo], JSON.stringify(r));

    const ingresar = (tipo, desde, hasta, precio, extra = {}, quien = 'caja') => pedir(quien, 'POST', '/hojas/ingresos', { tipo, desde, hasta, precio, plantaKey: '98', idempotencia: randomUUID(), ...extra });
    let taller;
    const vender = async (tipo, desde, hasta, extra = {}, quien = 'caja') => {
        const v = await pedir(quien, 'POST', '/hojas/validar', { tipo, desde, hasta });
        const total = extra.total ?? v.body.total ?? 0;
        return pedir(quien, 'POST', '/venta-directa', { hojas: { tipo, desde, hasta, tallerId: taller, total, ...extra.hojas }, tipoComprobante: 'BOLETA', tipoDocumentoCliente: 'DNI', nroDocumento: '12345678',
            nombreRazonSocial: 'CLIENTE LAB', direccion: 'LIMA', telefono: '999888777', email: 'c@lab.pe', condicionPago: 'CONTADO', recepcionConfirmada: true, pagosAgregados: [{ tipo: 'efectivo', importe: total }], ...extra.datos });
    };
    const inventario = async (tipo) => bien(await pedir('caja', 'GET', '/hojas/inventario?plantaKey=98')).tipos.find((x) => x.clave === tipo);
    const cantidades = async (tipo) => { const i = await inventario(tipo); return [i.ingresadas, i.disponibles, i.reservadas, i.vendidas, i.porDevolver, i.retiradas]; };
    const rangos = async (tipo) => (await inventario(tipo)).rangos.map((r) => `${r.desde}-${r.hasta}`);

    await t.test('permisos y sede: solo SURCO, también por API directa y por base de datos', async () => {
        assert.equal((await pedir('mira', 'GET', '/hojas/inventario')).status, 403);
        assert.equal((await ingresar('GNV', '1000', '1099', 5, {}, 'mira')).status, 403);
        assert.equal((await pedir('caja', 'GET', '/hojas/configuracion')).status, 403);
        assert.equal(bien(await pedir('colina', 'GET', '/hojas/catalogo')).habilitada, false);
        assert.equal(bien(await pedir('caja', 'GET', '/hojas/catalogo')).habilitada, true);
        for (const plantaKey of ['13', '160']) mal(await ingresar('GNV', '1000', '1099', 5, { plantaKey }), 403, 'HOJAS_SEDE_NO_HABILITADA');
        mal(await pedir('colina', 'POST', '/hojas/validar', { tipo: 'GNV', desde: '1', hasta: '2' }), 403, 'HOJAS_SEDE_NO_HABILITADA');
        await assert.rejects(admin.query(`INSERT INTO fg_hoja_ingreso (idempotencia, planta_key, tipo, numero_desde, numero_hasta, ancho, precio_ingreso, precio_vigente, usuario)
            VALUES ('${randomUUID()}', '13', 'GNV', 1, 2, 4, 1, 1, 'x')`), /HOJAS_SEDE_NO_HABILITADA/);
        assert.equal(bien(await pedir('caja', 'GET', '/hojas/catalogo')).tipos.every((x) => x.productoValido && x.disponible === 0), true);
    });

    await t.test('taller administrable, separado del cliente', async () => {
        assert.equal((await pedir('caja', 'POST', '/hojas/talleres', { razonSocial: 'TALLER X' })).status, 403);
        taller = bien(await pedir('jefe', 'POST', '/hojas/talleres', { ruc: '20111111111', razonSocial: 'TALLER INDEPENDIENTE SAC' })).registro.id;
        mal(await pedir('jefe', 'POST', '/hojas/talleres', { ruc: '20111111111', razonSocial: 'OTRO' }), 409, 'HOJAS_TALLER_REPETIDO');
        mal(await pedir('jefe', 'POST', '/hojas/talleres', { ruc: '123', razonSocial: 'OTRO' }), 400, 'HOJAS_DATOS_INVALIDOS');
    });

    await t.test('ingreso: cantidad calculada, ceros iniciales, precio por lote e idempotencia', async () => {
        const idempotencia = randomUUID();
        const r = await Promise.all([1, 2].map(() => ingresar('GNV', '001000', '001099', 5, { idempotencia, observacion: 'Primer lote' })));
        assert.deepEqual(r.map((x) => x.status).sort(), [200, 201], JSON.stringify(r));
        assert.deepEqual([r[0].body.cantidad, r[0].body.valor, r[0].body.desde], [100, 500, '001000']);
        assert.equal(r[0].body.message, 'Ingreso registrado: 100 hojas GNV');
        mal(await ingresar('GNV', '001000', '001099', 6, { idempotencia }), 409, 'HOJAS_IDEMPOTENCIA_CONFLICTO');
        mal(await ingresar('GNV', '1050', '1150', 5), 409, 'HOJAS_RANGO_REPETIDO');
        mal(await ingresar('GNV', '2000', '1999', 5), 400, 'HOJAS_RANGO_INVALIDO');
        mal(await ingresar('GNV', '99', '101', 5), 400, 'HOJAS_ANCHO_DISTINTO');
        mal(await ingresar('OTRO', '1', '2', 5), 400, 'HOJAS_TIPO_INVALIDO');
        for (const precio of [0, -1, 1.234, 'x']) mal(await ingresar('GNV', '3000', '3001', precio), 400, 'HOJAS_PRECIO_INVALIDO');
        bien(await ingresar('GLP', '001000', '001009', 7.5));
        bien(await ingresar('CONFORMIDAD', '0011741', '0011800', 15));
        assert.deepEqual(await cantidades('GNV'), [100, 100, 0, 0, 0, 0]);
        assert.equal((await inventario('GNV')).valor, 500);
    });

    let primera;
    await t.test('vender 1020-1039 deja 1000-1019 y 1040-1099, y factura cantidad por precio sin duplicar el IGV', async () => {
        const v = bien(await pedir('caja', 'POST', '/hojas/validar', { tipo: 'GNV', desde: '1020', hasta: '1039' }));
        assert.deepEqual([v.cantidad, v.precio, v.total, v.mensaje], [20, 5, 100, 'Rango 001020–001039 disponible']);
        primera = bien(await vender('GNV', '001020', '001039'));
        assert.deepEqual([primera.total, primera.baseImponible, primera.igv, primera.hojas.cantidad], [100, 84.75, 15.25, 20]);
        const p = enviados.filter((x) => x.operacion === 'generar_comprobante').at(-1);
        assert.deepEqual([p.total, p.total_gravada, p.total_igv, p.items.length, p.items[0].cantidad, p.items[0].precio_unitario], [100, 84.75, 15.25, 1, 20, 5]);
        assert.match(p.observaciones, /PUNTO DE VENTA: FAREGAS - SURCO · TELÉFONO 932601537 · CORREO surco@lab\.pe/);
        assert.match(p.observaciones, /DG-22-001020 AL DG-22-001039 · VENTA DE 20 HOJAS DE GNV/);
        assert.match(p.observaciones, /TALLER VENDEDOR: TALLER INDEPENDIENTE SAC/);
        assert.deepEqual(await rangos('GNV'), ['001000-001019', '001040-001099']);
        assert.deepEqual(await cantidades('GNV'), [100, 80, 0, 20, 0, 0]);
        mal(await pedir('caja', 'POST', '/hojas/validar', { tipo: 'GNV', desde: '001030', hasta: '001050' }), 409, 'HOJAS_RANGO_VENDIDO');
        mal(await vender('GNV', '001030', '001050', { total: 105 }), 409, 'HOJAS_RANGO_VENDIDO');
        mal(await pedir('caja', 'POST', '/hojas/validar', { tipo: 'GNV', desde: '001090', hasta: '001110' }), 409, 'HOJAS_RANGO_NO_INGRESADO');
        const stock = await pedir('caja', 'POST', '/hojas/validar', { tipo: 'GLP', desde: '001000', hasta: '001050' });
        mal(stock, 409, 'HOJAS_STOCK_INSUFICIENTE');
        assert.equal(stock.body.message, 'Stock insuficiente de hojas GLP.');
    });

    await t.test('rechaza taller inválido, total distinto, sede ajena y mezclar chips con hojas', async () => {
        mal(await vender('GNV', '001040', '001041', { hojas: { tallerId: null } }), 400, 'HOJAS_TALLER_REQUERIDO');
        mal(await vender('GNV', '001040', '001041', { hojas: { tallerId: 9999 } }), 409, 'HOJAS_TALLER_INVALIDO');
        mal(await vender('GNV', '001040', '001041', { hojas: { puntoVentaId: 9999 } }), 409, 'HOJAS_PUNTO_VENTA_INVALIDO');
        mal(await vender('GNV', '001040', '001041', { total: 9 }), 409, 'HOJAS_TOTAL_DISTINTO');
        mal(await vender('GNV', '001040', '001041', { total: 10 }, 'colina'), 403, 'HOJAS_SEDE_NO_HABILITADA');
        assert.equal((await vender('GNV', '001040', '001041', { datos: { chips: ['X1'] } })).status, 400);
        assert.deepEqual(await cantidades('GNV'), [100, 80, 0, 20, 0, 0], 'un rechazo no deja reservas');
    });

    await t.test('dos ventas simultáneas del mismo rango o de rangos que se cruzan: solo una', async () => {
        const r = await Promise.all([['001040', '001049'], ['001040', '001049'], ['001045', '001054']].map(([a, b]) => vender('GNV', a, b, { total: 50 })));
        assert.equal(r.filter((x) => x.status < 300).length, 1, JSON.stringify(r.map((x) => [x.status, x.body.codigo])));
        assert.equal((await cantidades('GNV'))[1], 70);
    });

    await t.test('cambio de precio: no toca lo vendido; una venta que cruza dos lotes cobra cada hoja a su precio', async () => {
        const lote = (await inventario('GNV')).ingresos[0].id;
        assert.equal((await pedir('caja', 'POST', `/hojas/ingresos/${lote}/precio`, { precio: 6, motivo: 'x' })).status, 403);
        mal(await pedir('jefe', 'POST', `/hojas/ingresos/${lote}/precio`, { precio: 6 }), 400, 'MOTIVO_REQUERIDO');
        bien(await pedir('jefe', 'POST', `/hojas/ingresos/${lote}/precio`, { precio: 6, motivo: 'Nueva tarifa' }));
        bien(await ingresar('GNV', '001100', '001149', 8));
        const v = bien(await pedir('caja', 'POST', '/hojas/validar', { tipo: 'GNV', desde: '001095', hasta: '001104' }));
        assert.deepEqual([v.precio, v.total, v.lineas.map((l) => [l.desde, l.hasta, l.precio, l.importe])], [null, 70, [['001095', '001099', 6, 30], ['001100', '001104', 8, 40]]]);
        const venta = bien(await vender('GNV', '001095', '001104', { datos: { tipoComprobante: 'FACTURA', tipoDocumentoCliente: 'RUC', nroDocumento: '20100070970' } }));
        const p = enviados.filter((x) => x.operacion === 'generar_comprobante').at(-1);
        assert.deepEqual([p.tipo_de_comprobante, p.total, p.items.map((i) => [i.cantidad, i.precio_unitario, i.total])], [1, 70, [[5, 6, 30], [5, 8, 40]]]);
        assert.equal(Number((await uno('SELECT importe_total FROM fg_operacion_comercial WHERE id = $1', [primera.operacionId])).importe_total), 100);
        const html = await require('../services/faregas-comprobante-impreso.service').generarHtml(venta.facturacion.id);
        assert.match(html, /DG-22-001095 AL DG-22-001104/);
        assert.match(html, /\(DG-22-001100 AL DG-22-001104\)/);
    });

    await t.test('PDF comercial: punto de venta, rango, leyenda y sin datos de vehículo', async () => {
        const html = await require('../services/faregas-comprobante-impreso.service').generarHtml(primera.facturacion.id);
        for (const patron of [/Punto de venta:<\/strong> FAREGAS - SURCO/, /932601537/, /surco@lab\.pe/, /DG-22-001020 AL DG-22-001039/, /VENTA DE 20 HOJAS DE GNV/, /TALLER INDEPENDIENTE SAC/, /HOJA-GNV - HOJAS DE CERTIFICADO GNV/]) assert.match(html, patron);
        assert.doesNotMatch(html, /Marca Vehículo/);
        const pdf = await pedir('caja', 'GET', `/ventas/${primera.operacionId}/comprobante/pdf-faregas`);
        assert.equal(pdf.status, 200, JSON.stringify(pdf.body));
        assert.equal(pdf.body.subarray(0, 4).toString(), '%PDF');
        assert.equal((await pedir('mira', 'GET', `/ventas/${primera.operacionId}/comprobante/pdf-faregas`)).status, 403);
    });

    await t.test('comprobante sin confirmar: las hojas quedan reservadas; no se cancela y al reintentar pasan a vendidas', async () => {
        proveedor = 'CAIDO';
        const r = await vender('CONFORMIDAD', '0011741', '0011745');
        proveedor = 'OK';
        const operacionId = r.body.operacionId ?? r.body.detalles?.operacionId;
        assert.ok(operacionId, JSON.stringify(r.body));
        assert.deepEqual(await cantidades('CONFORMIDAD'), [60, 55, 5, 0, 0, 0]);
        mal(await pedir('caja', 'POST', '/hojas/validar', { tipo: 'CONFORMIDAD', desde: '0011741', hasta: '0011741' }), 409, 'HOJAS_RANGO_RESERVADO');
        const listado = bien(await pedir('caja', 'GET', '/ventas?producto=CONFORMIDAD'));
        assert.equal(listado.items[0].hojas.estado, 'RESERVADA');
        await require('../services/faregas-facturacion.service').reintentarFacturacionOperacion(operacionId, { username: 'caja', perfil_id: 'CAJA', planta_key: '98' }).catch((e) => e);
        const estado = (await uno('SELECT estado FROM fg_facturacion WHERE operacion_id = $1', [operacionId])).estado;
        assert.deepEqual([estado, await cantidades('CONFORMIDAD')], ['PENDIENTE_SUNAT', [60, 55, 0, 5, 0, 0]]);
        mal(await pedir('caja', 'POST', `/hojas/ventas/${operacionId}/cancelar`, { motivo: 'x' }), 409, 'HOJAS_VENTA_CON_COMPROBANTE');
    });

    await t.test('una venta registrada sin comprobante se cancela y libera sus hojas; con cobro exige devolverlo antes', async () => {
        const { crearVentaDirecta } = require('../services/faregas-venta-directa-canonica.service');
        const usuario = { username: 'caja', perfil_id: 'CAJA', planta_key: '98' };
        const base = { tipoComprobante: 'FACTURA', tipoDocumentoCliente: 'RUC', nroDocumento: '20100070970', nombreRazonSocial: 'CLIENTE LAB', direccion: 'LIMA', telefono: '999888777' };
        const credito = await crearVentaDirecta({ ...base, hojas: { tipo: 'GLP', desde: '001000', hasta: '001003', tallerId: taller, total: 30 }, condicionPago: 'CREDITO',
            cuotas: [{ numeroCuota: 1, fechaPago: '2027-02-01', importe: 30 }], fechaVencimiento: '2027-02-01' }, usuario);
        assert.deepEqual(await cantidades('GLP'), [10, 6, 4, 0, 0, 0]);
        mal(await pedir('caja', 'POST', `/hojas/ventas/${credito.operacionId}/cancelar`, {}), 400, 'MOTIVO_REQUERIDO');
        bien(await pedir('caja', 'POST', `/hojas/ventas/${credito.operacionId}/cancelar`, { motivo: 'El taller desistió' }));
        assert.equal(bien(await pedir('caja', 'POST', `/hojas/ventas/${credito.operacionId}/cancelar`, { motivo: 'Otra vez' })).repetido, true);
        assert.deepEqual(await cantidades('GLP'), [10, 10, 0, 0, 0, 0]);
        const contado = await crearVentaDirecta({ ...base, hojas: { tipo: 'GLP', desde: '001000', hasta: '001001', tallerId: taller, total: 15 }, condicionPago: 'CONTADO', recepcionConfirmada: true,
            pagosAgregados: [{ tipo: 'efectivo', importe: 15 }] }, usuario);
        mal(await pedir('caja', 'POST', `/hojas/ventas/${contado.operacionId}/cancelar`, { motivo: 'x' }), 409, 'HOJAS_VENTA_CON_COBRO');
        assert.deepEqual(await cantidades('GLP'), [10, 8, 2, 0, 0, 0]);
    });

    const anular = async (operacionId) => {
        const creada = await pedir('jefe', 'POST', `/ventas/${operacionId}/facturacion/solicitudes-anulacion`, { motivo: 'Error de venta', idempotenciaClave: randomUUID() });
        assert.ok(creada.status < 300, JSON.stringify(creada));
        const id = (creada.body.data?.solicitud || creada.body.solicitud || creada.body.data).id;
        for (const accion of ['aprobar', 'ejecutar-anulacion-venta']) {
            const r = await fetch(`http://127.0.0.1:${servidor.address().port}/api/solicitudes-operacion/${id}/${accion}`, { method: 'POST',
                headers: { authorization: `Bearer ${tokens.jefe}`, 'content-type': 'application/json' }, body: JSON.stringify({ justificacion: 'Aprobado en laboratorio', confirmarAutoaprobacion: true, confirmarAutoejecucion: true, version: (await uno('SELECT version FROM fg_solicitud_operacion WHERE id = $1', [id])).version }) });
            assert.ok(r.status < 300, `${accion}: ${JSON.stringify(await r.json())}`);
        }
    };
    await t.test('anulación confirmada: las hojas no vuelven solas; se confirma si fueron devueltas', async () => {
        await anular(primera.operacionId);
        const antes = await cantidades('GNV');
        assert.equal(antes[4], 20, JSON.stringify(antes));
        mal(await pedir('caja', 'POST', '/hojas/validar', { tipo: 'GNV', desde: '001020', hasta: '001021' }), 409, 'HOJAS_RANGO_NO_DISPONIBLE');
        assert.equal((await pedir('caja', 'POST', `/hojas/ventas/${primera.operacionId}/devolucion`, { resultado: 'DEVUELTAS', motivo: 'x' })).status, 403);
        mal(await pedir('jefe', 'POST', `/hojas/ventas/${primera.operacionId}/devolucion`, { resultado: 'OTRO', motivo: 'x' }), 400, 'HOJAS_RESULTADO_INVALIDO');
        bien(await pedir('jefe', 'POST', `/hojas/ventas/${primera.operacionId}/devolucion`, { resultado: 'DEVUELTAS', motivo: 'Recibidas completas' }));
        mal(await pedir('jefe', 'POST', `/hojas/ventas/${primera.operacionId}/devolucion`, { resultado: 'DEVUELTAS', motivo: 'x' }), 409, 'HOJAS_DEVOLUCION_NO_PENDIENTE');
        assert.equal((await cantidades('GNV'))[1], antes[1] + 20);
        const otra = bien(await vender('GNV', '001020', '001024'));
        assert.equal((await cantidades('GNV'))[3], antes[3] + 5, 'se pueden vender otra vez');
        await anular(otra.operacionId);
        bien(await pedir('jefe', 'POST', `/hojas/ventas/${otra.operacionId}/devolucion`, { resultado: 'NO_DEVUELTAS', motivo: 'El taller no las devolvió' }));
        assert.equal((await cantidades('GNV'))[5], 5);
    });

    await t.test('ajuste autorizado y anulación de un ingreso sin uso', async () => {
        const idempotencia = randomUUID();
        const datos = { tipo: 'CONFORMIDAD', desde: '0011800', hasta: '0011800', motivo: 'Deteriorada', plantaKey: '98', idempotencia };
        assert.equal((await pedir('caja', 'POST', '/hojas/ajustes', datos)).status, 403);
        for (let i = 0; i < 2; i += 1) bien(await pedir('jefe', 'POST', '/hojas/ajustes', datos));
        assert.equal((await cantidades('CONFORMIDAD'))[5], 1);
        const lote = bien(await ingresar('GLP', '5000', '5009', 9)).id;
        const usado = (await inventario('CONFORMIDAD')).ingresos[0].id;
        mal(await pedir('jefe', 'POST', `/hojas/ingresos/${usado}/anular`, { motivo: 'x' }), 409, 'HOJAS_INGRESO_CON_USO');
        bien(await pedir('jefe', 'POST', `/hojas/ingresos/${lote}/anular`, { motivo: 'Mal escrito' }));
        bien(await ingresar('GLP', '5000', '5009', 9));
    });

    await t.test('listado con filtro por producto y Kardex que cuadra con el inventario', async () => {
        const todas = bien(await pedir('caja', 'GET', '/ventas?pageSize=100'));
        const gnv = bien(await pedir('caja', 'GET', '/ventas?producto=GNV&pageSize=100'));
        assert.ok(gnv.total > 0 && gnv.items.every((v) => v.hojas.tipo === 'GNV'));
        assert.equal(gnv.total + bien(await pedir('caja', 'GET', '/ventas?producto=GLP&pageSize=100')).total + bien(await pedir('caja', 'GET', '/ventas?producto=CONFORMIDAD')).total, todas.total);
        assert.equal(bien(await pedir('caja', 'GET', '/ventas?producto=CHIPS')).total, 0);
        mal(await pedir('caja', 'GET', '/ventas?producto=NADA'), 400, 'PRODUCTO_INVALIDO');
        const fila = todas.items.find((v) => v.operacionId === primera.operacionId);
        assert.deepEqual([fila.sede, fila.hojas.taller, fila.hojas.desde, fila.hojas.hasta, fila.hojas.cantidad], ['SURCO', 'TALLER INDEPENDIENTE SAC', '001020', '001039', 20]);
        assert.equal(bien(await pedir('caja', 'GET', `/ventas/${primera.operacionId}`)).venta.hojas.leyenda, 'VENTA DE 20 HOJAS DE GNV');
        const kardex = bien(await pedir('caja', 'GET', '/hojas/movimientos?plantaKey=98&tipo=GNV&pageSize=100'));
        assert.equal(kardex.items[0].saldo, (await cantidades('GNV'))[1]);
        assert.equal(kardex.items.reduce((s, m) => s + m.efecto, 0), kardex.items[0].saldo);
        assert.ok(bien(await pedir('caja', 'GET', '/hojas/movimientos?plantaKey=98&tipo=GNV&numero=1020')).items.length >= 6);
        await assert.rejects(admin.query('DELETE FROM fg_hoja_movimiento'), /./);
    });

    await t.test('puntos de venta: se agregan y editan; el último con stock no se apaga', async () => {
        const conf = bien(await pedir('jefe', 'GET', '/hojas/configuracion'));
        const { id } = conf.puntosVenta[0];
        mal(await pedir('jefe', 'PUT', `/hojas/puntos-venta/${id}`, { nombre: 'FAREGAS - SURCO', activo: false }), 409, 'HOJAS_PUNTO_VENTA_CON_STOCK');
        const nuevo = bien(await pedir('jefe', 'POST', '/hojas/puntos-venta', { plantaKey: '98', nombre: 'FAREGAS - SURCO 2', telefono: '111', correo: 'dos@lab.pe' })).registro;
        const v = bien(await vender('GNV', '001055', '001055', { hojas: { puntoVentaId: nuevo.id } }));
        assert.match(enviados.filter((x) => x.operacion === 'generar_comprobante').at(-1).observaciones, /PUNTO DE VENTA: FAREGAS - SURCO 2 · TELÉFONO 111/);
        assert.equal(v.hojas.puntoVenta, 'FAREGAS - SURCO 2');
        const gnv = conf.tipos.find((x) => x.clave === 'GNV');
        bien(await pedir('jefe', 'PUT', '/hojas/tipos/GNV', { productoFacturacionId: gnv.productoFacturacionId }));
        mal(await pedir('jefe', 'PUT', '/hojas/tipos/GNV', { productoFacturacionId: 999999 }), 409, 'HOJAS_PRODUCTO_INVALIDO');
    });

    await t.test('Dashboard, reporte financiero y Excel cuentan lo mismo, por tipo de hoja y sin doble conteo', async () => {
        const hoy = (await uno("SELECT (now() AT TIME ZONE 'America/Lima')::date::text AS d")).d;
        const rango = { plantasAutorizadas: ['98', '13'], desde: hoy, hasta: hoy };
        const reales = (await admin.query(`SELECT v.tipo, SUM(v.cantidad)::int AS n, COALESCE(SUM(v.cantidad) FILTER (WHERE f.estado <> 'ANULADO'), 0)::int AS vigentes, SUM(v.importe_total) FILTER (WHERE f.estado <> 'ANULADO') AS neto FROM fg_hoja_venta v JOIN fg_facturacion f ON f.operacion_id = v.operacion_id
            WHERE f.estado IN ('ACEPTADO', 'PENDIENTE_SUNAT', 'ANULADO') AND f.numero IS NOT NULL GROUP BY v.tipo`)).rows;
        assert.ok(reales.length >= 2, JSON.stringify(reales));
        const reporte = await require('../services/faregas-reporte-financiero.service').obtenerReporteFinanciero(rango);
        const ventas = reporte.ventasEmitidas;
        for (const r of reales) {
            const fila = ventas.tipos.find((x) => x.id === `hojas_${r.tipo.toLowerCase()}`);
            // Una venta anulada no suma ni unidades ni dinero.
            assert.deepEqual([fila.cantidad, fila.neto], [r.vigentes, Number(r.neto || 0)], r.tipo);
        }
        const totalHojas = reales.reduce((s, r) => s + r.n, 0);
        assert.equal(ventas.inventario.cantidad, reales.reduce((s, r) => s + r.vigentes, 0));
        assert.equal(ventas.inventario.neto, ventas.totales.neto, 'aquí solo se vendió inventario');
        const linea = reporte.lineas.find((l) => Number(l.operacion_id) === primera.operacionId);
        assert.deepEqual([linea.hoja_tipo, linea.hoja_desde, linea.hoja_hasta, linea.hoja_taller, Number(linea.cantidad)], ['GNV', '001020', '001039', 'TALLER INDEPENDIENTE SAC', 20]);
        assert.equal(new Set(reporte.lineas.map((l) => l.id)).size, reporte.lineas.length);

        const dashboard = require('../services/faregas-dashboard.service');
        const resumen = await dashboard.obtenerResumenDashboard(rango);
        const vigentes = Number((await uno(`SELECT SUM(v.cantidad) AS n FROM fg_hoja_venta v JOIN fg_facturacion f ON f.operacion_id = v.operacion_id WHERE f.estado IN ('ACEPTADO', 'PENDIENTE_SUNAT') AND f.numero IS NOT NULL`)).n);
        assert.equal(resumen.kpis.productosVendidos.actual, vigentes);
        const productos = await dashboard.obtenerDetalleProductos({ ...rango, limite: 100 });
        assert.equal(productos.items.reduce((s, p) => s + p.unidadesVendidas, 0), vigentes);

        const extendido = await require('../services/faregas-documentos-emitidos-extendido.service').obtenerDocumentosEmitidosExtendido(rango);
        assert.ok(extendido.lineas.every((l) => l.hoja_tipo && l.hoja_taller && l.sede === 'SURCO'));
        assert.deepEqual([...new Set(extendido.cabeceras.map((d) => d.sede))], ['SURCO'], 'un punto de venta nuevo no parte la sede');
        assert.equal(extendido.lineas.reduce((s, l) => s + Number(l.cantidad), 0), totalHojas);
        const mensual = await require('../services/faregas-resumen-mensual-facturacion.service').obtenerResumenMensualFacturacion(rango);
        assert.deepEqual([...new Set(mensual.cabeceras.map((d) => d.sede))], ['SURCO']);
        assert.equal(mensual.cabeceras.length, extendido.cabeceras.length);
        const documentos = await require('../services/faregas-registro-ventas-tributario.service').obtenerRegistroVentasTributario(rango);
        assert.equal(documentos.documentos.length, mensual.cabeceras.length);
    });

    await t.test('los correlativos de emisión interna no se enteran de la venta de hojas', async () => {
        assert.equal((await uno('SELECT (SELECT count(*) FROM fg_correlativo_movimiento) + (SELECT count(*) FROM fg_almacen_central_movimiento) AS n')).n, '0');
    });
});

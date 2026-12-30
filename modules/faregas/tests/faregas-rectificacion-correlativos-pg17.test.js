// Rectificación de correlativos (migración 022) por HTTP y con PostgreSQL 17 real, aislado y con datos sintéticos.
// Solo con FAREGAS_LAB_PORT y FAREGAS_KARDEX_LAB_DB=inspeccion. NubeFact se sustituye en la red: ninguna petición sale del equipo
// y no se emite, anula ni acredita ningún documento real.
const puerto = process.env.FAREGAS_LAB_PORT;
const activo = Boolean(puerto) && process.env.FAREGAS_KARDEX_LAB_DB === 'inspeccion';
if (activo) {
    Object.assign(process.env, {
        NODE_ENV: 'test', APP_DATABASE_ENVIRONMENT: 'DESARROLLO',
        DB_HOST: '127.0.0.1', DB_PORT: puerto, DB_NAME: 'inspeccion', DB_USER: 'faregas_app_user', DB_PASSWORD: 'lab',
        JWT_SECRET_FAREGAS: 'laboratorio', NUBEFACT_ENABLED: 'true', NUBEFACT_ENVIRONMENT: 'DEMO',
        NUBEFACT_CORRELATIVOS_V2_ENABLED: 'true', NUBEFACT_ENVIAR_SUNAT: 'false', NUBEFACT_ENVIAR_CLIENTE: 'false',
        NUBEFACT_PRODUCTION_CONFIRMED: 'false', NUBEFACT_SIMULATION_ENABLED: 'false', NUBEFACT_RETRY_LOCK_MS: '0',
        NUBEFACT_NOTAS_AUTO_EMISSION_ENABLED: 'true', NUBEFACT_DETRACCION_DECISION: 'POR_OPERACION', NUBEFACT_FAREGAS_DEMO_CREDENTIAL_ALIAS: '',
        FAREGAS_NUBEFACT_DEMO_ONLY: 'false', FAREGAS_NUBEFACT_DEMO_COMPARTIDO: 'true', FAREGAS_NUBEFACT_DEMO_AUTORIZADO: 'true',
        FAREGAS_DEMO_SEDES_JSON: '', FAREGAS_DEMO_EMPRESAS_AUTORIZADAS: 'FAREGAS',
        NUBEFACT_FAREGAS_DEMO_API_URL: 'https://api.nubefact.com/api/v1/laboratorio', NUBEFACT_FAREGAS_DEMO_TOKEN: 'laboratorio',
        NUBEFACT_FAREGAS_DEMO_RUC: '20100070970',
        FAREGAS_RECTIFICACION_PDF_PATH: require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'fg-correlativos-'))
    });
}
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { Pool, Client } = require('pg');
const { INVENTARIO } = require('../../../DOCUMENTACION FAREGAS/SQL/herramientas/inventario.cjs');

// La 023 redefine funciones de la 022: se retira para probar la 022 sola y se vuelve a instalar.
const siguiente = (sufijo = '') => readFileSync(path.join(__dirname, `../database/migrations/023_fg_hojas_y_ciclos${sufijo}.sql`), 'utf8');
const migracion = (sufijo = '') => readFileSync(path.join(__dirname, `../database/migrations/022_fg_rectificacion_correlativos${sufijo}.sql`), 'utf8');

test('rectificación de correlativos', { skip: !activo }, async (t) => {
    const axios = require('axios');
    const jwt = require('jsonwebtoken');
    const db = require('../../../config/database');
    const certificados = require('../services/faregas-certificados.service');
    const rectificacion = require('../services/faregas-correlativos-rectificacion.service');
    const admin = new Pool({ host: '127.0.0.1', port: puerto, user: 'faregas_sandbox', database: 'inspeccion' });
    const uno = async (sql, args) => (await admin.query(sql, args)).rows[0];
    assert.equal((await db.query('SELECT host(inet_server_addr()) AS h')).rows[0].h, '127.0.0.1');

    t.mock.method(certificados, 'validarEmision', async () => ({ valido: true, errores: [] }));
    const enviados = [];
    const generados = new Set();
    const bajas = new Set();
    const de = (operacion, tipo) => enviados.filter((p) => p.operacion === operacion && (!tipo || p.tipo_de_comprobante === tipo));
    // Qué responde el proveedor sustituido: ACEPTA, CAIDO (sin respuesta) o PENDIENTE (recibido, sin resultado de SUNAT).
    let proveedor = 'ACEPTA';
    t.mock.method(axios, 'post', async (url, payload) => {
        assert.equal(url, process.env.NUBEFACT_FAREGAS_DEMO_API_URL);
        enviados.push(payload);
        if (proveedor === 'RESPUESTA_PERDIDA' && payload.operacion === 'generar_anulacion') bajas.add(`${payload.serie}-${payload.numero}`);
        if (proveedor === 'CAIDO' || (proveedor === 'RESPUESTA_PERDIDA' && /anulacion/.test(payload.operacion))) throw Object.assign(new Error('timeout'), { isAxiosError: true, code: 'ECONNABORTED' });
        // Como en el DEMO real: un comprobante nuevo queda generado, sin aceptación de SUNAT.
        const venta = [1, 2].includes(payload.tipo_de_comprobante) && !/anulacion/.test(payload.operacion);
        const clave = `${payload.serie}-${payload.numero}`;
        if (payload.operacion === 'consultar_anulacion' && !bajas.has(clave)) return { status: 400, data: { errors: 'El documento no tiene comunicación de baja', codigo: 24 } };
        if (payload.operacion === 'generar_anulacion') bajas.add(clave);
        if (payload.operacion === 'consultar_comprobante' && !generados.has(clave)) return { status: 400, data: { errors: 'El documento no existe en NUBEFACT', codigo: 24 } };
        if (payload.operacion === 'generar_comprobante') generados.add(clave);
        const aceptada = proveedor === 'ACEPTA' && !venta;
        if (/anulacion/.test(payload.operacion)) return { status: 200, data: { sunat_ticket_numero: 'T1', aceptada_por_sunat: aceptada } };
        return { status: 200, data: { aceptada_por_sunat: aceptada, codigo_hash: 'hash', enlace_del_pdf: 'https://www.nubefact.com/cpe/x.pdf', enlace_del_xml: 'https://www.nubefact.com/cpe/x.xml',
            enlace_del_cdr: aceptada ? 'https://www.nubefact.com/cpe/x.cdr' : null, enlace: 'https://www.nubefact.com/cpe/x', serie: payload.serie, numero: payload.numero, sunat_description: aceptada ? 'Aceptado' : null } };
    });
    const redReal = globalThis.fetch;
    t.mock.method(globalThis, 'fetch', async (url, opciones) => {
        if (!String(url).startsWith('https://www.nubefact.com/')) return redReal(url, opciones);
        const cuerpo = String(url).endsWith('.pdf') ? '%PDF-1.4 laboratorio' : '<?xml version="1.0"?><laboratorio/>';
        return new Response(cuerpo, { status: 200, headers: { 'content-type': String(url).endsWith('.pdf') ? 'application/pdf' : 'application/xml' } });
    });

    await admin.query(`
        INSERT INTO moneda (key, nombre) VALUES ('sol', 'Soles') ON CONFLICT DO NOTHING;
        INSERT INTO fg_empresa (key, nombre) VALUES ('FAREGAS', 'Laboratorio') ON CONFLICT DO NOTHING;
        UPDATE fg_empresa SET ruc = '20100070970', activo = TRUE, direccion = 'LIMA' WHERE key = 'FAREGAS';
        INSERT INTO fg_empresa_facturador (empresa_key, credencial_clave) VALUES ('FAREGAS', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_planta (key, nombre, empresa_key) VALUES ('98', 'SURCO', 'FAREGAS'), ('13', 'COLINA', 'FAREGAS'), ('160', 'SURQUILLO', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_serie_comprobante (planta_key, tipo_comprobante, serie, es_predeterminada, proveedor_emision, entorno_emision, empresa_key) VALUES
            ('98', 'BOLETA', 'BBB1', TRUE, 'NUBEFACT', 'DEMO', 'FAREGAS'), ('98', 'NOTA_CREDITO_BOLETA', 'BBC1', TRUE, 'NUBEFACT', 'DEMO', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil (clave, nombre) VALUES ('JEFE', 'Jefatura'), ('CAJA', 'Operación'), ('PARCIAL', 'Rectifica sin permisos fiscales') ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario (username, user_type, contrasenha, perfil_id, estado) VALUES ('jefe', 'LAB', 'x', 'JEFE', TRUE), ('caja', 'LAB', 'x', 'CAJA', TRUE),
            ('parcial', 'LAB', 'x', 'PARCIAL', TRUE), ('unasede', 'LAB', 'x', 'JEFE', TRUE) ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario_planta (usuario_username, plantas_key) SELECT u, k FROM unnest(ARRAY['jefe', 'caja', 'parcial']) u, unnest(ARRAY['13', '98', '160']) k
            UNION ALL SELECT 'unasede', '98' ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_planta (perfil_clave, planta_key) SELECT u, k FROM unnest(ARRAY['JEFE', 'CAJA', 'PARCIAL']) u, unnest(ARRAY['13', '98', '160']) k ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave)
            SELECT p, k FROM unnest(ARRAY['JEFE', 'CAJA', 'PARCIAL']) p, unnest(ARRAY['MENU_INICIO', 'MENU_CONFIGURACION', 'MENU_CONFIGURACION_CORRELATIVOS', 'FAREGAS_CORRELATIVOS_CENTRAL_VER',
                'FAREGAS_CORRELATIVOS_CENTRAL_RECIBIR', 'FAREGAS_CORRELATIVOS_CENTRAL_DISTRIBUIR', 'FAREGAS_CORRELATIVOS_CERRAR', 'MENU_FACTURACION_COMPROBANTES']) k
            UNION ALL SELECT p, 'FAREGAS_CORRELATIVOS_RECTIFICAR' FROM unnest(ARRAY['JEFE', 'PARCIAL']) p
            UNION ALL SELECT 'JEFE', k FROM unnest(ARRAY['FAREGAS_SOLICITUD_VER', 'FAREGAS_SOLICITUD_CREAR', 'FAREGAS_SOLICITUD_APROBAR', 'FAREGAS_SOLICITUD_AUTOAPROBAR', 'FAREGAS_SOLICITUD_AUTOEJECUTAR',
                'FAREGAS_CERTIFICADO_ANULAR_EJECUTAR', 'FAREGAS_ANULAR_COMPROBANTE', 'FAREGAS_NOTA_CREDITO', 'FAREGAS_NOTA_CREDITO_APROBAR', 'FAREGAS_NOTA_CREDITO_AUTOAPROBAR', 'FAREGAS_CERTIFICADO_RECTIFICAR_EJECUTAR']) k
            ON CONFLICT DO NOTHING`);
    const { rows: [categoria] } = await admin.query("INSERT INTO fg_categoria_servicio(codigo, nombre) VALUES ('LAB', 'LAB') ON CONFLICT (codigo) DO UPDATE SET nombre = 'LAB' RETURNING id");
    const { rows: [producto] } = await admin.query(`INSERT INTO fg_producto_facturacion(codigo_sku, descripcion, tipo_producto, unidad, precio_referencia, tipo_afectacion_igv, categoria_id,
        naturaleza_spot, sujeto_detraccion) VALUES ('LAB-S', 'CERTIFICACION', 'Producto', 'ZZ', 90, '10', $1, 'SERVICIO', false) RETURNING id`, [categoria.id]);
    for (const [clave, familia] of [['GLP_ANUAL', 'GLP'], ['GNV_ANUAL', 'GNV'], ['CONFORMIDAD', 'CONFORMIDAD']]) {
        const { rows: [servicio] } = await admin.query(`INSERT INTO fg_servicio(codigo, nombre, familia, categoria_id, tipo_flujo, tipo_certificado_clave, modalidad)
            VALUES ('LAB-' || $1::text, 'CERTIFICACION', $2, $3, 'CERTIFICACION', $1::text, 'ANUAL') RETURNING id`, [clave, familia, categoria.id]);
        await admin.query(`INSERT INTO fg_tarifa(planta_key, codigo, familia, nombre, tipo_certificado_clave, modalidad, precio, servicio_id, producto_facturacion_id)
            SELECT k, 'LAB-' || $1::text, $2, 'PRUEBA', $1::text, 'ANUAL', 90, $3, $4 FROM unnest(ARRAY['98', '13', '160']) k`, [clave, familia, servicio.id, producto.id]);
        await admin.query(`INSERT INTO fg_correlativo_tipo_config(tipo_certificado_clave, hojas_por_certificado, hojas_obligatorio, stickers_por_certificado, stickers_obligatorio, usuario)
            VALUES ($1, 1, TRUE, 1, FALSE, 'jefe')`, [clave]);
    }

    const express = require('express');
    const app = express();
    app.use(express.json());
    app.use('/api', require('../routes/faregas.routes'));
    const servidor = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
    t.after(async () => { await new Promise((ok) => servidor.close(ok)); await db.end(); await admin.end(); });
    const tokens = {};
    for (const [username, perfil_id, sede = '98', nombre = username] of [['jefe', 'JEFE'], ['caja', 'CAJA'], ['caja', 'CAJA', '13', 'caja13'], ['caja', 'CAJA', '160', 'caja160'], ['parcial', 'PARCIAL'], ['unasede', 'JEFE']]) {
        const session_jti = randomUUID();
        await admin.query("INSERT INTO fg_usuario_sesion (usuario_username, session_jti, planta_key, access_expires_utc) VALUES ($1, $2, $3, now() + interval '2 days')", [username, session_jti, sede]);
        tokens[nombre] = jwt.sign({ username, perfil_id, planta_key: sede, session_jti, faregas_flow: 'authenticated' }, 'laboratorio', { expiresIn: '1h' });
    }
    const pedir = async (quien, metodo, ruta, body) => {
        const r = await redReal(`http://127.0.0.1:${servidor.address().port}/api/certificados${ruta}`, { method: metodo,
            headers: { authorization: `Bearer ${tokens[quien]}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
        const json = (r.headers.get('content-type') || '').includes('json');
        return { status: r.status, archivo: r.headers.get('content-disposition'), body: json ? await r.json() : Buffer.from(await r.arrayBuffer()) };
    };
    const bien = (r) => { assert.ok(r.status < 300, JSON.stringify(r)); return r.body.data ?? r.body; };
    const mal = (r, status, codigo) => assert.deepEqual([r.status, r.body.codigo ?? r.body.code], [status, codigo], JSON.stringify(r));

    // --- Material y certificados de laboratorio, siempre por las rutas reales ---
    const CO = '/correlativos-sede';
    const TIPOS = { 22: 'GNV_ANUAL', 39: 'CONFORMIDAD', 41: 'GLP_ANUAL' };
    const central = (dg, desde, hasta, hojas = null) => pedir('caja', 'POST', `${CO}/almacen-central/recepciones`,
        { idempotencia: randomUUID(), tipoCertificado: TIPOS[dg], rangoInicio: desde, rangoFin: hasta, hojas, stickers: hojas });
    const aSede = (dg, plantaKey, desde, hasta, hojas = null) => pedir('caja', 'POST', `${CO}/almacen-central/distribuciones`,
        { idempotencia: randomUUID(), plantaKey, tipoCertificado: TIPOS[dg], rangoInicio: desde, rangoFin: hasta, hojas, stickers: hojas });
    const preparar = async (dg, desde, hasta, repartos = []) => {
        bien(await central(dg, desde, hasta, hasta - desde + 1));
        for (const [sede, a, b] of repartos) bien(await aSede(dg, sede, a, b, b - a + 1));
    };
    let n = 0;
    const crear = async (dg, sede = '98') => {
        const tipo = TIPOS[dg];
        const { id } = await uno(`INSERT INTO fg_certificado(tipo_certificado_clave, planta_key, estado, usuario_creacion, tarifa_codigo, precio_certificado, producto_facturacion_certificado_id)
            VALUES ($2::varchar, $3, 'BORRADOR', 'caja', 'LAB-' || $2::varchar, 90, $1) RETURNING id`, [producto.id, tipo, sede]);
        n += 1;
        await admin.query("INSERT INTO fg_certificado_vehiculo(certificado_id, placa, marca, modelo, numero_motor, categoria, color) VALUES ($1, $2, 'TOYOTA', 'HILUX', 'MOT-1', 'N1', 'ROJO')", [id, `L${10000 + n}`]);
        await admin.query("INSERT INTO fg_certificado_titular(certificado_id, orden, tipo_documento, nro_documento, nombre_razon_social) VALUES ($1, 1, 'DNI', '44556677', 'TITULAR LAB')", [id]);
        if (dg === 41) await admin.query("INSERT INTO fg_certificado_glp(certificado_id, modalidad, vigencia_hasta) VALUES ($1, 'ANUAL', CURRENT_DATE + 365)", [id]);
        if (dg === 22) await admin.query("INSERT INTO fg_certificado_gnv(certificado_id, modalidad, vigencia_hasta) VALUES ($1, 'ANUAL', CURRENT_DATE + 365)", [id]);
        if (dg === 39) await admin.query("INSERT INTO fg_certificado_conformidad(certificado_id, descripcion) VALUES ($1, 'PRUEBA')", [id]);
        return Number(id);
    };
    const operador = (sede) => (sede === '98' ? 'caja' : `caja${sede}`);
    const cobrar = async (id, sede = '98') => bien(await pedir(operador(sede), 'POST', `/borradores/${id}/pagos/confirmar`, { importeTotal: 90, condicionPago: 'CONTADO', tipoComprobante: 'BOLETA',
        pagos: [{ tipo: 'efectivo', importe: 90 }], recepcionConfirmada: true, idempotencia: randomUUID(), pagosConfirmadosIds: [] }));
    const facturar = async (id, sede = '98') => {
        bien(await pedir(operador(sede), 'PUT', `/borradores/${id}/facturacion`, { tipoComprobante: 'BOLETA', tipoDocumentoCliente: 'DNI', nroDocumento: '44556677',
            nombreRazonSocial: 'CLIENTE LABORATORIO', direccion: 'LIMA', condicionPago: 'CONTADO' }));
        return bien(await pedir(operador(sede), 'POST', `/borradores/${id}/facturacion/emitir`));
    };
    const emitir = (id, sede = '98') => pedir(operador(sede), 'POST', `/borradores/${id}/emitir`);
    /** Certificado cobrado, facturado y emitido. Con `dias`, su comprobante queda fechado antes. */
    const emitido = async (dg, sede = '98', dias = 0) => {
        const id = await crear(dg, sede);
        await cobrar(id, sede);
        await facturar(id, sede);
        bien(await emitir(id, sede));
        if (dias) await admin.query('UPDATE fg_facturacion SET fecha_documento = fecha_documento - $2::int WHERE certificado_id = $1', [id, dias]);
        return id;
    };
    const cert = (id) => uno('SELECT estado, numero_certificado AS numero FROM fg_certificado WHERE id = $1', [id]);

    // --- Rectificación ---
    const datosDe = (dg, a, b, c, d, extra = {}) => ({ tipoCertificado: TIPOS[dg], originalInicio: a, originalFin: b, nuevoInicio: c, nuevoFin: d, ...extra });
    const previa = (datos, quien = 'jefe') => pedir(quien, 'POST', `${CO}/rectificaciones/vista-previa`, datos);
    const confirmar = (datos, huella, extra = {}, quien = 'jefe') => pedir(quien, 'POST', `${CO}/rectificaciones`,
        { ...datos, huella, motivo: `Rango mal digitado. ${'Detalle del motivo. '.repeat(10)}`, confirmacion: true, idempotencia: randomUUID(), ...extra });
    const iniciar = async (datos, extra) => { const v = bien(await previa(datos)); return { vista: v, ...bien(await confirmar(datos, v.huella, extra)) }; };
    const lote = (id, cuerpo = {}, quien = 'jefe') => pedir(quien, 'POST', `${CO}/rectificaciones/${id}/procesar`, cuerpo);
    /** Lo que hace la pantalla: un lote tras otro mientras haya pendientes. */
    const procesarTodo = async (id, cuerpo = {}) => {
        let r = bien(await lote(id, cuerpo));
        while (r.estado === 'EN_PROCESO' && r.progreso.pendientes > 0) r = bien(await lote(id));
        return r;
    };
    // El proveedor se vuelve a consultar cada 15 segundos: la prueba adelanta el reloj de esos documentos.
    const adelantar = (id) => admin.query("UPDATE fg_correlativo_rectificacion_documento SET actualizado_en = actualizado_en - interval '1 minute' WHERE rectificacion_id = $1 AND estado = 'EN_PROCESO'", [id]);
    const detalle = async (id) => bien(await pedir('jefe', 'GET', `${CO}/rectificaciones/${id}`));

    const saldo = async (dg, sede) => {
        const { rows } = sede ? await admin.query('SELECT recurso, saldo::int FROM fg_correlativo_saldo WHERE planta_key = $1 AND serie = $2', [sede, String(dg)])
            : await admin.query('SELECT recurso, saldo::int FROM fg_almacen_central_saldo WHERE serie = $1', [String(dg)]);
        return ['CORRELATIVO', 'HOJA', 'STICKER'].map((r) => rows.find((f) => f.recurso === r)?.saldo ?? 0);
    };
    const rango = (dg, desde) => uno("SELECT estado, numero_actual::int AS actual, rango_fin::int AS fin, planta_key AS sede FROM fg_correlativo_certificado_sede WHERE codigo_dg = $1 AND rango_inicio = $2 ORDER BY id DESC LIMIT 1", [String(dg), desde]);
    const tramos = async (dg) => (await admin.query('SELECT numero_desde::int AS a, numero_hasta::int AS b FROM fg_almacen_central_tramo WHERE serie = $1 ORDER BY 1', [String(dg)])).rows.map((r) => [r.a, r.b]);
    /** Los saldos salen de sus movimientos, nada es negativo y ningún número está en dos lugares ni se emitió dos veces. */
    const conciliar = async () => {
        const [verificacion] = await consultas(migracion('_verificacion'));
        assert.deepEqual(verificacion.filter((f) => f.resultado !== 'OK'), []);
        const { rows } = await admin.query(`
            SELECT 'negativo' AS falla FROM fg_correlativo_saldo WHERE saldo < 0 UNION ALL SELECT 'negativo central' FROM fg_almacen_central_saldo WHERE saldo < 0
            UNION ALL SELECT 'saldo de sede distinto de sus rangos ' || s.planta_key || '-' || s.serie || ' ' || s.saldo FROM fg_correlativo_saldo s WHERE s.recurso = 'CORRELATIVO' AND s.serie <> 'MIXTO'
                AND s.saldo <> (SELECT COALESCE(sum(r.rango_fin - r.numero_actual - (SELECT count(*) FROM fg_correlativo_numero_inutilizado i WHERE i.rango_id = r.id AND i.compensado_por_id IS NULL
                    AND i.numero > r.numero_actual)), 0) FROM fg_correlativo_certificado_sede r WHERE r.planta_key = s.planta_key AND r.codigo_dg = s.serie AND r.estado = 'VIGENTE')
            UNION ALL SELECT 'numero emitido dos veces' FROM fg_certificado_numero GROUP BY numero HAVING count(*) > 1
            UNION ALL SELECT 'numero en central y sede' FROM fg_almacen_central_tramo t JOIN fg_correlativo_certificado_sede r ON r.codigo_dg = t.serie AND r.estado <> 'ANULADO'
                AND r.rango_inicio <= t.numero_hasta AND r.rango_fin >= t.numero_desde
            UNION ALL SELECT 'reserva activa sin respaldo' FROM fg_correlativo_saldo s WHERE s.recurso = 'CORRELATIVO' AND s.saldo < (SELECT count(*) FROM fg_correlativo_reserva v
                WHERE v.planta_key = s.planta_key AND v.serie = s.serie AND v.estado = 'ACTIVA')`);
        assert.deepEqual(rows, []);
    };
    const enSesion = async (tarea) => {
        const c = new Client({ host: '127.0.0.1', port: puerto, user: 'faregas_sandbox', database: 'inspeccion' });
        await c.connect();
        try { return await tarea(c); } finally { await c.end(); }
    };
    const consultas = (texto) => enSesion(async (c) => [].concat(await c.query(texto)).filter((r) => r.command === 'SELECT').map((r) => r.rows));
    const huellaBase = async () => (await uno(`SELECT (SELECT count(*) FROM fg_correlativo_movimiento) || '|' || (SELECT count(*) FROM fg_almacen_central_movimiento) || '|' || (SELECT count(*) FROM fg_correlativo_rectificacion)
        || '|' || (SELECT count(*) FROM fg_solicitud_operacion) || '|' || (SELECT string_agg(concat_ws(',', id, estado, numero_actual), ';' ORDER BY id) FROM fg_correlativo_certificado_sede)
        || '|' || (SELECT COALESCE(string_agg(concat_ws(',', serie, recurso, saldo), ';' ORDER BY serie, recurso), '') FROM fg_almacen_central_saldo) AS h`)).h;
    const sinCambios = async (tarea) => { const antes = await huellaBase(); await tarea(); assert.equal(await huellaBase(), antes, 'no quedó ningún rastro'); };

    await t.test('la migración se repite, se revierte y vuelve a instalarse sin cambiar datos; nadie recibe el permiso', async () => {
        const catalogo = async () => (await admin.query(`SELECT * FROM (${INVENTARIO}) x ORDER BY tipo, tabla, nombre`)).rows;
        await preparar(39, 1, 10);
        const completa = await catalogo();
        await consultas(siguiente('_reversion'));
        const instalada = await catalogo();
        const permisos = await uno("SELECT count(*)::int AS n FROM fg_perfil_permiso WHERE permiso_clave = 'FAREGAS_CORRELATIVOS_RECTIFICAR' AND perfil_clave NOT IN ('JEFE', 'PARCIAL')");
        assert.equal(permisos.n, 0, 'ningún perfil existente recibe el permiso');
        await consultas(migracion('_reversion'));
        assert.notDeepEqual(await catalogo(), instalada);
        const [previaSql, antes] = await consultas(migracion('_previa'));
        assert.deepEqual(previaSql.filter((f) => f.resultado !== 'OK'), []);
        await consultas(migracion());
        await consultas(migracion());
        assert.deepEqual(await catalogo(), instalada);
        const [verificacion, despues] = await consultas(migracion('_verificacion'));
        assert.deepEqual(verificacion.filter((f) => f.resultado !== 'OK'), []);
        assert.deepEqual(despues, antes);
        await consultas(siguiente());
        assert.deepEqual(await catalogo(), completa, 'la 023 vuelve a quedar igual');
        await admin.query("INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave) SELECT p, 'FAREGAS_CORRELATIVOS_RECTIFICAR' FROM unnest(ARRAY['JEFE', 'PARCIAL']) p");

        const asignar = (perfil) => consultas(`SELECT set_config('faregas.perfil_rectificar', '${perfil}', false); ${migracion('_primera_asignacion')}`);
        await admin.query("INSERT INTO fg_perfil (clave, nombre) VALUES ('ASIGNA022', 'Prueba 022')");
        await assert.rejects(asignar('NO_EXISTE'), /PERFIL_NO_ENCONTRADO/);
        await assert.rejects(asignar('ASIGNA022'), /PERFIL_SIN_CORRELATIVOS/);
        await admin.query("INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave) VALUES ('ASIGNA022', 'MENU_CONFIGURACION_CORRELATIVOS')");
        await asignar('ASIGNA022');
        await asignar('ASIGNA022');
        assert.equal((await uno("SELECT count(*)::int AS n FROM fg_perfil_permiso WHERE perfil_clave = 'ASIGNA022'")).n, 2, 'solo recibe ese permiso');
        assert.equal((await uno("SELECT count(*)::int AS n FROM fg_auditoria_acceso WHERE evento = 'ASIGNACION_INICIAL_RECTIFICAR_CORRELATIVOS'")).n, 1);
    });

    await t.test('1. rango sin distribuir: se corrige en el central con movimientos nuevos y sin tocar las hojas', async () => {
        const datos = datosDe(39, 1, 10, 501, 510);
        let vista;
        await sinCambios(async () => { vista = bien(await previa(datos)); });
        assert.deepEqual([vista.destino, vista.totales.enCentral, vista.totales.certificados, vista.impacto.central.saldoFinal], ['CENTRAL', 10, 0, 10]);
        const r = bien(await confirmar(datos, vista.huella));
        assert.equal(r.estado, 'COMPLETADA');
        assert.deepEqual([await tramos(39), await saldo(39)], [[[501, 510]], [10, 10, 10]]);
        const { rows } = await admin.query("SELECT tipo, entrada::int, salida::int, numero_desde::int AS desde FROM fg_almacen_central_movimiento WHERE serie = '39' AND recurso = 'CORRELATIVO' ORDER BY id");
        assert.deepEqual(rows.map((m) => [m.tipo, m.entrada, m.salida, m.desde]), [['RECEPCION', 10, 0, 1], ['RECTIFICACION', 0, 10, 1], ['RECEPCION', 10, 0, 501]]);
        await conciliar();
    });

    await t.test('1b. mil números, solo una parte del rango y con distinta cantidad', async () => {
        await preparar(22, 100001, 101000);
        assert.equal((await iniciar(datosDe(22, 100101, 101000, 200001, 200050))).estado, 'COMPLETADA');
        assert.deepEqual(await tramos(22), [[100001, 100100], [200001, 200050]]);
        await conciliar();
    });

    await t.test('2. distribuido a una sede sin emitir: vuelve a quedar en la misma sede con los números corregidos', async () => {
        await preparar(41, 1001, 1020, [['98', 1001, 1020]]);
        const { vista, estado, id } = await iniciar(datosDe(41, 1001, 1020, 2001, 2020));
        assert.deepEqual([estado, vista.destino, vista.totales.enSedes], ['COMPLETADA', 'MISMAS_SEDES', 20]);
        assert.deepEqual([(await rango(41, 1001)).estado, await rango(41, 2001)], ['ANULADO', { estado: 'VIGENTE', actual: 2000, fin: 2020, sede: '98' }]);
        assert.deepEqual([await saldo(41, '98'), await saldo(41)], [[20, 20, 20], [0, 0, 0]], 'las hojas y los stickers no se movieron');
        const d = await detalle(id);
        assert.deepEqual(d.movimientos.map((m) => [m.lugar, m.tipo, m.entrada, m.salida]), [['SURCO', 'RECTIFICACION', 0, 20], ['Almacén central', 'RECEPCION', 20, 0],
            ['Almacén central', 'DISTRIBUCION', 0, 20], ['SURCO', 'RECEPCION', 20, 0]]);
        // El siguiente certificado sale con el número corregido.
        assert.equal((await cert(await emitido(41))).numero, 'DG-41-002001');
        // Los números mal registrados nunca se usaron: si llegan de verdad, se pueden recibir.
        bien(await central(41, 1001, 1005));
        await conciliar();
    });

    await t.test('3. distribuido a varias sedes y con saldo en el central: cada una recibe su parte', async () => {
        await preparar(39, 3001, 3100, [['98', 3001, 3030], ['13', 3031, 3060], ['160', 3061, 3070]]);
        const { vista, estado } = await iniciar(datosDe(39, 3001, 3100, 4001, 4100));
        assert.equal(estado, 'COMPLETADA');
        assert.deepEqual(vista.impacto.sedes.map((s) => [s.sede, s.salida, s.entrada]), [['COLINA', 30, 30], ['SURQUILLO', 10, 10], ['SURCO', 30, 30]]);
        assert.deepEqual([(await rango(39, 4001)).sede, (await rango(39, 4031)).sede, (await rango(39, 4061)).sede], ['98', '13', '160']);
        assert.deepEqual(await tramos(39), [[501, 510], [4071, 4100]]);
        await conciliar();
    });

    const hoy = [];
    let conDocumentos;
    await t.test('4 y 5. certificados con comprobante dentro del plazo: anulación total, y solo entonces entra el rango corregido', async () => {
        await preparar(41, 5001, 5010, [['13', 5001, 5010]]);
        for (let i = 0; i < 3; i += 1) hoy.push(await emitido(41, '13'));
        assert.deepEqual((await Promise.all(hoy.map(cert))).map((c) => c.numero), ['DG-41-005001', 'DG-41-005002', 'DG-41-005003']);
        const datos = datosDe(41, 5001, 5010, 6001, 6010);
        const vista = bien(await previa(datos));
        assert.deepEqual([vista.totales.consumidos, vista.totales.enSedes, vista.totales.porAnular, vista.totales.porNotaCredito, vista.totales.comprobantes], [3, 7, 3, 0, 3]);
        assert.deepEqual(vista.documentos.map((d) => d.via), ['ANULACION', 'ANULACION', 'ANULACION']);
        const antes = enviados.length;
        const clave = randomUUID();
        const r = bien(await confirmar(datos, vista.huella, { idempotencia: clave }));
        conDocumentos = r.id;
        assert.deepEqual([r.estado, enviados.length], ['EN_PROCESO', antes], 'confirmar no llama al proveedor');
        assert.deepEqual([(await rango(41, 5001)).estado, await saldo(41, '13'), await rango(41, 6001)], ['CERRADO', [0, 7, 7], undefined]);
        // Repetir la confirmación no crea otra.
        assert.deepEqual([bien(await confirmar(datos, vista.huella, { idempotencia: clave })).id, (await uno('SELECT count(*)::int AS n FROM fg_correlativo_rectificacion WHERE original_desde = 5001')).n], [r.id, 1]);
        // Los números corregidos quedan apartados: nadie más los registra mientras tanto.
        mal(await central(41, 6005, 6006), 409, 'RANGO_RESERVADO_RECTIFICACION');
        // Ni la base acepta darla por completada con documentos pendientes.
        await assert.rejects(admin.query("UPDATE fg_correlativo_rectificacion SET estado = 'COMPLETADA', completada_en = now(), completada_por = 'x' WHERE id = $1", [r.id]), /RECTIFICACION_CON_DOCUMENTOS_PENDIENTES/);
        await assert.rejects(admin.query("UPDATE fg_correlativo_rectificacion_documento SET estado = 'RESUELTO', resuelto_en = now() WHERE rectificacion_id = $1", [r.id]), /RECTIFICACION_DOCUMENTO_VIGENTE/);

        const fin = await procesarTodo(r.id);
        assert.deepEqual([fin.estado, fin.progreso.resueltos, fin.error], ['COMPLETADA', 3, null], JSON.stringify(await detalle(r.id)));
        assert.equal(de('generar_anulacion').length, 3);
        assert.equal(de('generar_comprobante', 3).length, 0, 'dentro del plazo no hay notas de crédito');
        assert.deepEqual(await Promise.all(hoy.map(cert)), [1, 2, 3].map((i) => ({ estado: 'ANULADO', numero: `DG-41-00500${i}` })), 'conservan su número original');
        assert.deepEqual([await saldo(41, '13'), await rango(41, 6001)], [[10, 7, 7], { estado: 'VIGENTE', actual: 6000, fin: 6010, sede: '13' }], 'lo físico usado no vuelve');
        const auditoria = (await admin.query("SELECT evento, usuario FROM (SELECT evento, username AS usuario FROM fg_auditoria_acceso WHERE entidad = 'fg_correlativo_rectificacion' AND entidad_id::text = $1) x ORDER BY evento", [String(r.id)])).rows;
        assert.deepEqual(auditoria, [{ evento: 'CORRELATIVO_RECTIFICACION_COMPLETADA', usuario: 'jefe' }, { evento: 'CORRELATIVO_RECTIFICACION_INICIADA', usuario: 'jefe' }]);
        const d = await detalle(r.id);
        assert.ok(d.documentos.every((x) => x.solicitudId && x.estado === 'RESUELTO'));
        assert.ok((await uno("SELECT count(*)::int AS n FROM fg_correlativo_rectificacion_documento WHERE rectificacion_id = $1 AND respuesta->'resultadoFiscal'->>'estado' = 'BAJA_ACEPTADA' AND respuesta->>'estado' = 'COMPLETADA'", [r.id])).n === 3, JSON.stringify((await admin.query('SELECT respuesta FROM fg_correlativo_rectificacion_documento WHERE rectificacion_id = $1', [r.id])).rows));
        // Los números anulados no se vuelven a recibir y no se reemitió nada.
        mal(await central(41, 5001, 5001), 409, 'RANGO_SE_SOLAPA');
        assert.equal((await uno("SELECT count(*)::int AS n FROM fg_certificado WHERE numero_certificado LIKE 'DG-41-0060%'")).n, 0);
        assert.equal((await cert(await emitido(41, '13'))).numero, 'DG-41-006001');
        await conciliar();
    });

    let porNota;
    await t.test('6 y 10. fuera del plazo: una sola nota de crédito por comprobante aunque se repita, se corte o se procese a la vez', async () => {
        await preparar(22, 800001, 800010, [['13', 800001, 800010]]);
        const ids = [await emitido(22, '13', 3), await emitido(22, '13', 1)];
        const notasAntes = de('generar_comprobante', 3).length;
        const bajasAntes = de('generar_anulacion').length;
        proveedor = 'PENDIENTE';
        const { id, vista } = await iniciar(datosDe(22, 800001, 800010, 900001, 900010));
        porNota = id;
        assert.deepEqual([vista.totales.porNotaCredito, vista.totales.porAnular], [2, 0]);
        // Dos personas pulsan a la vez: solo un lote trabaja.
        const dobles = await Promise.all([lote(id), lote(id), lote(id)]);
        assert.ok(dobles.some((r) => r.status === 200));
        assert.ok(dobles.filter((r) => r.status !== 200).every((r) => r.body.codigo === 'RECTIFICACION_EN_CURSO'));
        await procesarTodo(id);
        let d = await detalle(id);
        assert.deepEqual([d.estado, d.documentos.map((x) => x.estado)], ['EN_PROCESO', ['EN_PROCESO', 'EN_PROCESO']], JSON.stringify(d.documentos));
        assert.ok((await Promise.all(ids.map(cert))).every((c) => c.estado === 'EMITIDO'), 'sin respuesta de SUNAT el certificado sigue vigente');
        assert.equal(await rango(22, 900001), undefined, 'el rango corregido todavía no existe');
        for (let i = 0; i < 3; i += 1) { await adelantar(id); await lote(id, { reintentar: true }); }
        assert.equal(de('generar_comprobante', 3).length - notasAntes, 2, 'una nota por comprobante');
        assert.equal(de('generar_anulacion').length, bajasAntes, 'fuera del plazo no se envía ninguna baja');
        // SUNAT acepta: la misma nota se consulta, no se emite otra.
        proveedor = 'ACEPTA';
        await admin.query("UPDATE fg_nota_credito_trabajo SET disponible_desde = now() - interval '1 minute' WHERE estado NOT IN ('ACEPTADA', 'RECHAZADA', 'BLOQUEADA')");
        await require('../services/faregas-notas-credito-worker.service').procesarPendientes({ forzar: true });
        await adelantar(id);
        const fin = bien(await lote(id));
        assert.deepEqual([fin.estado, fin.progreso.resueltos], ['COMPLETADA', 2], JSON.stringify(await detalle(id)));
        assert.equal(de('generar_comprobante', 3).length - notasAntes, 2);
        d = await uno("SELECT count(*)::int AS notas, count(DISTINCT facturacion_id)::int AS comprobantes, min(motivo_codigo) AS motivo FROM fg_credito WHERE facturacion_id IN (SELECT id FROM fg_facturacion WHERE certificado_id = ANY($1))", [ids]);
        assert.deepEqual([d.notas, d.comprobantes, Number(d.motivo)], [2, 2, 1]);
        assert.deepEqual((await Promise.all(ids.map(cert))).map((c) => c.estado), ['ANULADO', 'ANULADO']);
        assert.equal((await uno("SELECT count(*)::int AS n FROM fg_correlativo_movimiento WHERE tipo = 'ANULACION' AND certificado_id = ANY($1)", [ids])).n, 2, 'la anulación consta una vez en el Kardex');
        await conciliar();
    });

    await t.test('8. consumido por completo y con certificados ya anulados: solo se resuelve lo que falta', async () => {
        await preparar(22, 7001, 7003, [['98', 7001, 7003]]);
        const ids = [await emitido(22), await emitido(22), await emitido(22)];
        const S = require('../services/faregas-solicitudes-operacion.service');
        const user = { username: 'jefe', perfil_id: 'JEFE', planta_key: '98' };
        const { solicitud } = await S.crearAnulacionTotal({ tipoOperacion: 'ANULAR_AMBOS', certificadoId: ids[0], motivo: 'Antes', idempotenciaClave: randomUUID() }, user);
        await S.aprobarYEjecutarAnulacionTotal(solicitud.id, { version: solicitud.version, justificacion: 'Antes', confirmarAutoaprobacion: true, confirmarAutoejecucion: true }, user);
        assert.equal((await cert(ids[0])).estado, 'ANULADO');
        const antes = de('generar_anulacion').length;
        const { id, vista } = await iniciar(datosDe(22, 7001, 7003, 7101, 7103));
        assert.deepEqual([vista.totales.yaResueltos, vista.totales.porAnular, vista.totales.enSedes, vista.documentos[0].codigo], [1, 2, 0, 'YA_ANULADO']);
        assert.equal((await procesarTodo(id)).estado, 'COMPLETADA');
        assert.equal(de('generar_anulacion').length - antes, 2, 'el ya anulado no se vuelve a enviar');
        assert.deepEqual([(await rango(22, 7001)).estado, (await saldo(22, '98'))[0]], ['AGOTADO', 3]);
        await conciliar();
    });

    await t.test('9. error del proveedor: queda anotado, no completa, y el reintento usa la misma solicitud', async () => {
        const datos39 = datosDe(39, 4001, 4030, 14001, 14030);
        const id = await emitido(39);
        assert.equal((await cert(id)).numero, 'DG-39-004001');
        const { id: rect } = await iniciar(datos39);
        proveedor = 'CAIDO';
        const registradas = bajas.size;
        const caido = await procesarTodo(rect);
        assert.equal(caido.estado, 'EN_PROCESO');
        let [doc] = (await detalle(rect)).documentos;
        assert.equal(doc.estado, 'ERROR', JSON.stringify(doc));
        assert.ok(doc.mensaje && doc.solicitudId);
        assert.equal((await cert(id)).estado, 'EMITIDO');
        const { solicitudId } = doc;
        proveedor = 'ACEPTA';
        await adelantar(rect);
        const fin = await procesarTodo(rect, { reintentar: true });
        assert.equal(fin.estado, 'COMPLETADA', JSON.stringify((await detalle(rect)).documentos));
        [doc] = (await detalle(rect)).documentos;
        assert.equal(doc.solicitudId, solicitudId);
        assert.equal(bajas.size, registradas + 1, 'el proveedor registró una sola baja');
        assert.equal((await uno("SELECT count(*)::int AS n FROM fg_documento_anulacion a JOIN fg_facturacion f ON f.id = a.facturacion_id WHERE f.certificado_id = $1 AND a.estado = 'ACEPTADO'", [id])).n, 1);
        await conciliar();
    });

    await t.test('9b. la baja llegó pero se perdió la respuesta: el reintento la consulta y no envía otra', async () => {
        const id = await emitido(39);
        const { id: rect } = await iniciar(datosDe(39, 14001, 14030, 15001, 15030));
        proveedor = 'RESPUESTA_PERDIDA';
        assert.equal((await procesarTodo(rect)).progreso.errores, 1, JSON.stringify((await detalle(rect)).documentos));
        proveedor = 'ACEPTA';
        const enviadas = de('generar_anulacion').length;
        assert.equal((await procesarTodo(rect, { reintentar: true })).estado, 'COMPLETADA', JSON.stringify((await detalle(rect)).documentos));
        assert.equal(de('generar_anulacion').length, enviadas);
        assert.equal((await cert(id)).estado, 'ANULADO');
        await conciliar();
    });

    await t.test('11, 12 y validaciones: superpuestos, usados, no registrados, longitud y vista desactualizada', async () => {
        await sinCambios(async () => {
            mal(await previa(datosDe(39, 15010, 15020, 15025, 15035)), 409, 'RANGO_SE_SOLAPA');
            mal(await previa(datosDe(39, 15002, 15030, 505, 533)), 409, 'RANGO_EN_ALMACEN_CENTRAL');
            mal(await previa(datosDe(41, 6002, 6010, 5001, 5009)), 409, 'RANGO_SE_SOLAPA');
            mal(await previa(datosDe(39, 15001, 15040, 60001, 60040)), 409, 'RECTIFICACION_RANGO_NO_REGISTRADO');
            mal(await previa(datosDe(22, 800001, 800010, 60001, 60010)), 409, 'RECTIFICACION_YA_REALIZADA');
            mal(await previa(datosDe(39, 15001, 15030, 15001, 15030)), 400, 'RECTIFICACION_SIN_CAMBIO');
            mal(await previa(datosDe(39, 15001, 15030, 9999999, 10000028)), 400, 'NUMERO_EXCEDE_FORMATO');
            mal(await previa(datosDe(39, 15001, 15030, 60001, 60010, { destino: 'MISMAS_SEDES' })), 400, 'RECTIFICACION_DESTINO_INVALIDO');
            // El mismo número con otro código DG no es un choque.
            bien(await previa(datosDe(39, 15001, 15030, 6001, 6030)));
            const datos = datosDe(39, 15001, 15030, 60001, 60030);
            const { huella } = bien(await previa(datos));
            mal(await confirmar(datos, 'otra'), 409, 'RECTIFICACION_VISTA_DESACTUALIZADA');
            mal(await confirmar(datos, huella, { motivo: '  ' }), 400, 'MOTIVO_REQUERIDO');
            mal(await confirmar(datos, huella, { confirmacion: false }), 400, 'RECTIFICACION_CONFIRMACION_REQUERIDA');
        });
        // Un certificado usado fuera de cualquier rango vigente tampoco puede reaparecer.
        await admin.query("INSERT INTO fg_certificado(tipo_certificado_clave, planta_key, estado, usuario_creacion, numero_certificado) VALUES ('CONFORMIDAD', '98', 'ANULADO', 'caja', 'DG-39-070005')");
        mal(await previa(datosDe(39, 15001, 15030, 70001, 70030)), 409, 'RANGO_REUTILIZA_NUMEROS_USADOS');
    });

    await t.test('13. permisos: sin el permiso no se ve ni se ejecuta; con otra sede ajena o sin permisos fiscales, tampoco', async () => {
        const id = await emitido(39);
        await sinCambios(async () => {
            const datos = datosDe(39, 15001, 15030, 60001, 60030);
            for (const r of [await previa(datos, 'caja'), await confirmar(datos, 'x', {}, 'caja'), await lote(conDocumentos, {}, 'caja'), await pedir('caja', 'GET', `${CO}/rectificaciones`)]) assert.equal(r.status, 403, JSON.stringify(r));
            assert.equal(bien(await pedir('caja', 'GET', `${CO}/catalogo`)).rectificacion.permitido, false);
            assert.deepEqual(bien(await pedir('jefe', 'GET', `${CO}/catalogo`)).rectificacion, { instalado: true, permitido: true });
            const vista = bien(await previa(datos, 'parcial'));
            assert.ok(['FAREGAS_CERTIFICADO_ANULAR_EJECUTAR', 'FAREGAS_ANULAR_COMPROBANTE'].every((p) => vista.permisosFaltantes.includes(p)));
            mal(await confirmar(datos, vista.huella, {}, 'parcial'), 403, 'RECTIFICACION_FALTAN_PERMISOS');
            mal(await previa(datosDe(39, 4031, 4060, 60001, 60030), 'unasede'), 403, 'RECTIFICACION_SEDE_NO_AUTORIZADA');
            mal(await lote(conDocumentos, {}, 'unasede'), 404, 'RECTIFICACION_NO_ENCONTRADA');
        });
        assert.equal((await cert(id)).numero, 'DG-39-015001');
        assert.ok(!bien(await pedir('unasede', 'GET', `${CO}/rectificaciones`)).some((r) => r.id === conDocumentos));
    });

    await t.test('12b. rango usado en parte de una sede: solo se corrige lo pedido y el resto sigue emitiendo', async () => {
        // SURCO tiene DG-39 15001-15030 con 15001 emitido. Se corrige solo 15002-15010.
        const { estado } = await iniciar(datosDe(39, 15002, 15010, 80002, 80010));
        assert.equal(estado, 'COMPLETADA');
        assert.equal((await rango(39, 15001)).estado, 'VIGENTE');
        assert.equal((await cert(await emitido(39))).numero, 'DG-39-015011');
        mal(await previa(datosDe(39, 15005, 15012, 90001, 90008)), 409, 'RECTIFICACION_YA_REALIZADA');
        mal(await central(39, 15005, 15005), 409, 'RANGO_SE_SOLAPA');
        await conciliar();
    });

    await t.test('14. emisiones simultáneas: ningún certificado sale con un número retirado', async () => {
        await preparar(22, 30001, 30012, [['160', 30001, 30012]]);
        const ids = [];
        for (let i = 0; i < 6; i += 1) { const id = await crear(22, '160'); await cobrar(id, '160'); await facturar(id, '160'); ids.push(id); }
        const datos = datosDe(22, 30001, 30012, 31001, 31012);
        const { huella } = bien(await previa(datos));
        const [primera, ...resto] = await Promise.all([confirmar(datos, huella), ...ids.map((id) => emitir(id, '160'))]);
        const emitidosAntes = (await Promise.all(ids.map(cert))).filter((c) => c.numero);
        // O la rectificación ganó y las emisiones usaron los corregidos, o se rechazó por vista desactualizada.
        if (primera.status === 409) {
            assert.equal(primera.body.codigo, 'RECTIFICACION_VISTA_DESACTUALIZADA');
            const { id } = await iniciar(datos);
            assert.equal((await procesarTodo(id)).estado, 'COMPLETADA');
        } else assert.equal(bien(primera).estado, 'COMPLETADA');
        const { rows: [{ limite }] } = await admin.query("SELECT max(registrado_en) AS limite FROM fg_correlativo_movimiento WHERE tipo = 'RECTIFICACION' AND serie = '22' AND planta_key = '160'");
        const { rows: despues } = await admin.query(`SELECT numero_desde::int AS n FROM fg_correlativo_movimiento WHERE tipo = 'CONSUMO' AND recurso = 'CORRELATIVO' AND serie = '22' AND planta_key = '160' AND registrado_en > $1`, [limite]);
        assert.ok(despues.every((m) => m.n >= 31001), JSON.stringify(despues));
        assert.ok(resto.every((r) => r.status < 300 || r.status === 409), JSON.stringify(resto.map((r) => r.body)));
        assert.equal(new Set(emitidosAntes.map((c) => c.numero)).size, emitidosAntes.length);
        await conciliar();
    });

    await t.test('14b. cobrado y sin emitir: espera sin perder su cupo y sale con el número corregido', async () => {
        await preparar(22, 40001, 40003, [['13', 40001, 40003]]);
        // COLINA tiene además el rango corregido 900001-900010: se retiran los dos para dejar la sede sin números.
        const ids = [await emitido(22, '13')];
        const cobrado = await crear(22, '13');
        await cobrar(cobrado, '13');
        await facturar(cobrado, '13');
        const donde = (await cert(ids[0])).numero;
        const datos = donde.startsWith('DG-22-0900') ? datosDe(22, 900001, 900010, 910001, 910010) : datosDe(22, 40001, 40003, 41001, 41003);
        const { id } = await iniciar(datos);
        assert.equal((await procesarTodo(id)).estado, 'COMPLETADA');
        bien(await emitir(cobrado, '13'));
        await conciliar();
    });

    await t.test('interrupción: si el proceso muere con la solicitud creada y sin anotar, se retoma la misma', async () => {
        const id = await emitido(41, '13');
        const numero = (await cert(id)).numero;
        const inicio = Number(numero.slice(-6));
        const { id: rect } = await iniciar(datosDe(41, 6001, 6010, 16001, 16010));
        const [doc] = (await admin.query('SELECT * FROM fg_correlativo_rectificacion_documento WHERE rectificacion_id = $1 AND certificado_id = $2', [rect, id])).rows;
        const S = require('../services/faregas-solicitudes-operacion.service');
        const { solicitud } = await S.crearAnulacionTotal({ tipoOperacion: 'ANULAR_AMBOS', certificadoId: id, motivo: 'Corte', idempotenciaClave: rectificacion._private.uuidDe('fg-rectificacion', rect, doc.id, 'ANULACION', 1) },
            { username: 'jefe', perfil_id: 'JEFE', planta_key: '13' });
        // El proceso anterior dejó tomada la operación: se libera sola al vencer.
        await admin.query("UPDATE fg_correlativo_rectificacion SET proceso_token = gen_random_uuid(), proceso_hasta = now() + interval '1 minute' WHERE id = $1", [rect]);
        mal(await lote(rect), 409, 'RECTIFICACION_EN_CURSO');
        await admin.query("UPDATE fg_correlativo_rectificacion SET proceso_hasta = now() - interval '1 second' WHERE id = $1", [rect]);
        assert.equal((await procesarTodo(rect)).estado, 'COMPLETADA', JSON.stringify((await detalle(rect)).documentos));
        assert.equal((await detalle(rect)).documentos.find((d) => d.certificadoId === id).solicitudId, Number(solicitud.id));
        assert.ok(inicio >= 6001);
        await conciliar();
    });

    await t.test('documento que las reglas no dejan anular: exige aceptarlo, no completa y se resuelve al cambiar su número', async () => {
        const antes = await rango(41, 16001);
        const id = await emitido(41, '13');
        const inicio = antes.actual + 1;
        // Importe final cero: la regla vigente impide anularlo.
        await admin.query("UPDATE fg_facturacion SET importe_total = 0 WHERE certificado_id = $1", [id]);
        await admin.query("UPDATE fg_orden_pago SET importe_total = 0 WHERE certificado_id = $1", [id]);
        const datos = datosDe(41, inicio, inicio + 1, 17001, 17002);
        const vista = bien(await previa(datos));
        assert.deepEqual([vista.totales.manuales, vista.documentos[0].codigo], [1, 'CERTIFICADO_IMPORTE_CERO_NO_ANULABLE'], JSON.stringify(vista.documentos));
        mal(await confirmar(datos, vista.huella), 409, 'RECTIFICACION_MANUAL_CONFIRMACION_REQUERIDA');
        const { id: rect } = bien(await confirmar(datos, vista.huella, { aceptaManuales: true }));
        const r = await procesarTodo(rect, { reintentar: true });
        assert.deepEqual([r.estado, r.progreso.intervencion], ['EN_PROCESO', 1]);
        assert.equal((await cert(id)).estado, 'EMITIDO');
        // La rectificación del certificado, que ya existe, le entrega un número nuevo y conserva el anterior como historial.
        bien(await pedir('jefe', 'POST', `/${id}/rectificacion/directa`, { motivo: 'Número mal registrado', datosPropuestos: { color: 'AZUL' }, versionBase: 1, idempotenciaClave: randomUUID() }));
        assert.notEqual((await cert(id)).numero, vista.documentos[0].numero);
        assert.equal((await procesarTodo(rect, { reintentar: true })).estado, 'COMPLETADA', JSON.stringify((await detalle(rect)).documentos));
        await conciliar();
    });

    await t.test('7. masiva: 60 certificados con comprobante, por lotes y sin repetir ninguno', async () => {
        await preparar(39, 20001, 20100, [['160', 20001, 20100]]);
        const pendiente = (await rango(39, 4061));
        assert.equal(pendiente.sede, '160');
        const ids = [];
        for (let i = 0; i < 70; i += 1) ids.push(await emitido(39, '160'));
        const antes = de('generar_anulacion').length;
        const { id, vista } = await iniciar(datosDe(39, 20001, 20100, 25001, 25100));
        assert.deepEqual([vista.totales.certificados, vista.totales.porAnular, vista.totales.enSedes], [60, 60, 40]);
        const primero = bien(await lote(id));
        assert.deepEqual([primero.estado, primero.procesados, primero.progreso.resueltos], ['EN_PROCESO', 5, 5]);
        assert.equal((await procesarTodo(id)).estado, 'COMPLETADA');
        assert.equal(de('generar_anulacion').length - antes, 60);
        assert.equal((await uno("SELECT count(*)::int AS n FROM fg_certificado WHERE id = ANY($1) AND estado = 'EMITIDO'", [ids])).n, 10, 'los 10 del otro rango no se tocaron');
        await conciliar();
    });

    await t.test('17. descarga de comprobantes con su nombre real, y límites de sede y permiso', async () => {
        const f = await uno("SELECT id, nro_comprobante FROM fg_facturacion WHERE certificado_id = $1", [hoy[0]]);
        const { serie, numero } = await uno('SELECT serie, numero FROM fg_facturacion WHERE id = $1', [f.id]);
        const base = `Boleta_${serie}-${String(numero).padStart(8, '0')}`;
        for (const formato of ['pdf', 'xml', 'cdr']) {
            const r = await pedir('jefe', 'GET', `/facturacion/documentos/facturacion/${f.id}/${formato}`);
            if (r.status === 200) assert.match(r.archivo, new RegExp(base), formato);
            else assert.equal(r.body.codigo, 'ARCHIVO_COMPROBANTE_NO_DISPONIBLE', `${formato} ${JSON.stringify(r.body)}`);
            if (formato !== 'cdr') assert.equal(r.status, 200, JSON.stringify(r.body));
        }
        const nota = await uno('SELECT c.id, c.nro_comprobante FROM fg_credito c JOIN fg_facturacion x ON x.id = c.facturacion_id JOIN fg_correlativo_rectificacion_documento d ON d.facturacion_id = x.id WHERE d.rectificacion_id = $1 LIMIT 1', [porNota]);
        const r = await pedir('jefe', 'GET', `/facturacion/documentos/credito/${nota.id}/pdf`);
        assert.equal(r.status, 200, JSON.stringify(r.body));
        assert.match(r.archivo, /Nota_Credito_BBC1-/);
        assert.equal((await pedir('unasede', 'GET', `/facturacion/documentos/facturacion/${f.id}/pdf`)).status, 403);
    });

    await t.test('el historial no se edita ni se borra', async () => {
        for (const sql of ['DELETE FROM fg_correlativo_rectificacion', "UPDATE fg_correlativo_rectificacion SET motivo = 'x'", 'DELETE FROM fg_correlativo_rectificacion_documento',
            "UPDATE fg_correlativo_rectificacion_evento SET detalle = 'x'"]) await assert.rejects(admin.query(sql), /INMUTABLE/, sql);
        await assert.rejects(consultas(migracion('_reversion')), /FG022_REVERSION_NO_SEGURA/);
    });
});

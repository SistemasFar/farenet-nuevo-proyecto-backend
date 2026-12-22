// Teléfono y correo corporativo por sede, por HTTP, con el DEMO compartido ENCENDIDO, contra un PostgreSQL 17 local y
// aislado con las migraciones 016 a 019. Solo se ejecuta con FAREGAS_LAB_PORT y FAREGAS_KARDEX_LAB_DB=inspeccion.
// NubeFact se sustituye en la red: ninguna petición sale del equipo.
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
        NUBEFACT_FAREGAS_DEMO_RUC: '20100070970'
    });
}
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

const SURCO = { telefono: '932601537', correo: 'cert_surco@faregas.pe' };
const SURQUILLO = { telefono: '942903484', correo: 'cert_surquillo@faregas.pe' };

test('contacto corporativo por sede en Configuración y en los comprobantes', { skip: !activo }, async (t) => {
    const axios = require('axios');
    const jwt = require('jsonwebtoken');
    const db = require('../../../config/database');
    const certificados = require('../services/faregas-certificados.service');
    const admin = new Pool({ host: '127.0.0.1', port: puerto, user: 'faregas_sandbox', database: 'inspeccion' });
    const uno = async (sql, args) => (await db.query(sql, args)).rows[0];
    assert.equal((await uno('SELECT host(inet_server_addr()) AS h')).h, '127.0.0.1');

    // Los datos técnicos tienen sus propias suites; aquí importa el contacto de la sede emisora.
    t.mock.method(certificados, 'validarEmision', async () => ({ valido: true, errores: [] }));
    const enviados = [];
    let caida = false;
    t.mock.method(axios, 'post', async (url, payload) => {
        assert.equal(url, process.env.NUBEFACT_FAREGAS_DEMO_API_URL);
        if (payload.operacion === 'consultar_comprobante') return { status: 400, data: { errors: 'El documento no existe en NUBEFACT', codigo: 24 } };
        enviados.push(payload);
        if (caida) throw Object.assign(new Error('timeout simulado'), { code: 'ECONNABORTED' });
        return { status: 200, data: { aceptada_por_sunat: false, codigo_hash: 'hash', enlace_del_pdf: 'https://www.nubefact.com/cpe/x.pdf',
            enlace: 'https://www.nubefact.com/cpe/x', serie: payload.serie, numero: payload.numero, sunat_description: null } };
    });

    await admin.query(`
        INSERT INTO moneda (key, nombre) VALUES ('sol', 'Soles') ON CONFLICT DO NOTHING;
        INSERT INTO formapago (key, nombre) VALUES ('contado', 'Contado'), ('credito', 'Crédito') ON CONFLICT DO NOTHING;
        INSERT INTO tipocontado (key, nombre) VALUES ('efectivo', 'Efectivo'), ('tarjeta', 'Tarjeta'), ('banco', 'Banco') ON CONFLICT DO NOTHING;
        INSERT INTO fg_empresa (key, nombre) VALUES ('FAREGAS', 'Laboratorio') ON CONFLICT DO NOTHING;
        UPDATE fg_empresa SET ruc = '20100070970', activo = TRUE, direccion = 'LIMA' WHERE key = 'FAREGAS';
        INSERT INTO fg_empresa_facturador (empresa_key, credencial_clave) VALUES ('FAREGAS', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_planta (key, nombre, empresa_key, activo) VALUES ('98', 'SURCO', 'FAREGAS', TRUE), ('160', 'SURQUILLO', 'FAREGAS', TRUE),
            ('25', 'ICA', 'FAREGAS', TRUE), ('106', 'INACTIVA LAB', 'FAREGAS', FALSE) ON CONFLICT DO NOTHING;
        INSERT INTO fg_serie_comprobante (planta_key, tipo_comprobante, serie, es_predeterminada, proveedor_emision, entorno_emision, empresa_key)
            VALUES ('98', 'BOLETA', 'BBB1', TRUE, 'NUBEFACT', 'DEMO', 'FAREGAS'), ('160', 'BOLETA', 'BBB2', TRUE, 'NUBEFACT', 'DEMO', 'FAREGAS'),
                ('160', 'FACTURA', 'FFF2', TRUE, 'NUBEFACT', 'DEMO', 'FAREGAS'), ('98', 'NOTA_CREDITO_BOLETA', 'BBC1', TRUE, 'NUBEFACT', 'DEMO', 'FAREGAS')
            ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario (username, user_type, contrasenha, perfil_id, estado)
            VALUES ('f_operador', 'LAB', 'x', 'OPERADOR', TRUE), ('f_sistemas', 'LAB', 'x', 'SISTEMAS', TRUE), ('f_admin', 'LAB', 'x', 'ADMINISTRADOR', TRUE),
                ('f_supervisor', 'LAB', 'x', 'SUPERVISOR', TRUE) ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario_planta (usuario_username, plantas_key) VALUES ('f_operador', '98'), ('f_operador', '160'), ('f_sistemas', '98'),
            ('f_admin', '98'), ('f_supervisor', '98'), ('f_supervisor', '160') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_planta (perfil_clave, planta_key) SELECT p, s FROM unnest(ARRAY['OPERADOR', 'SISTEMAS', 'ADMINISTRADOR', 'SUPERVISOR']) p,
            unnest(ARRAY['98', '160']) s ON CONFLICT DO NOTHING;
        DELETE FROM fg_perfil_permiso WHERE permiso_clave = 'FAREGAS_ACCESO_GLOBAL_SEDES' OR (perfil_clave = 'OPERADOR' AND permiso_clave LIKE 'CONFIGURACION%');
        DELETE FROM fg_perfil_permiso WHERE perfil_clave = 'OPERADOR' AND permiso_clave IN ('FAREGAS_CERTIFICADO_RECTIFICAR_EJECUTAR',
            'FAREGAS_SOLICITUD_ADMINISTRAR', 'FAREGAS_SOLICITUD_APROBAR');
        INSERT INTO fg_permiso (clave, nombre, modulo) VALUES ('FAREGAS_ACCESO_GLOBAL_SEDES', 'Acceso global', 'SEDES') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave) VALUES ('SISTEMAS', 'FAREGAS_ACCESO_GLOBAL_SEDES'), ('SISTEMAS', 'CONFIGURACION_EMPRESAS'),
            ('SISTEMAS', 'CONFIGURACION_SEDES'), ('ADMINISTRADOR', 'CONFIGURACION_EMPRESAS') ON CONFLICT DO NOTHING;
    `);
    const { rows: [categoria] } = await admin.query(`INSERT INTO fg_categoria_servicio(codigo, nombre) VALUES ('LAB', 'LAB')
        ON CONFLICT (codigo) DO UPDATE SET nombre = 'LAB' RETURNING id`);
    const { rows: [producto] } = await admin.query(`INSERT INTO fg_producto_facturacion(codigo_sku, descripcion, tipo_producto, unidad, precio_referencia,
        tipo_afectacion_igv, categoria_id, naturaleza_spot, sujeto_detraccion)
        VALUES ('LAB-GLP', 'CERTIFICACION GLP', 'Producto', 'ZZ', 80, '10', $1, 'SERVICIO', false) RETURNING id`, [categoria.id]);
    const { rows: [servicio] } = await admin.query(`INSERT INTO fg_servicio(codigo, nombre, familia, categoria_id, tipo_flujo, tipo_certificado_clave,
        modalidad, requiere_certificado) VALUES ('LAB-GLP', 'CERTIFICACION GLP', 'GLP', $1, 'CERTIFICACION', 'GLP_ANUAL', 'ANUAL', TRUE) RETURNING id`, [categoria.id]);
    await admin.query(`INSERT INTO fg_tarifa(planta_key, codigo, familia, nombre, tipo_certificado_clave, modalidad, precio, servicio_id, producto_facturacion_id)
        VALUES ('98', 'LAB-GLP', 'GLP', 'PRUEBA', 'GLP_ANUAL', 'ANUAL', 80, $1, $2), ('160', 'LAB-GLP', 'GLP', 'PRUEBA', 'GLP_ANUAL', 'ANUAL', 80, $1, $2)`,
    [servicio.id, producto.id]);
    const c = await admin.connect();
    await c.query(`SET session_replication_role = replica; INSERT INTO fg_correlativo_certificado_sede(planta_key, rango_inicio, rango_fin, numero_actual, estado)
        VALUES ('98', 60001, 60040, 60000, 'ACTIVO'), ('160', 61001, 61040, 61000, 'ACTIVO'); SET session_replication_role = origin`);
    c.release();

    const express = require('express');
    const app = express();
    app.use(express.json());
    app.use('/api', require('../routes/faregas.routes'));
    const servidor = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
    t.after(async () => { await new Promise((ok) => servidor.close(ok)); await db.end(); await admin.end(); });
    const sesion = async (username, perfil_id, planta = '98') => {
        const session_jti = randomUUID();
        await db.query(`INSERT INTO fg_usuario_sesion (usuario_username, session_jti, planta_key, access_expires_utc)
            VALUES ($1, $2, $3, now() + interval '2 days')`, [username, session_jti, planta]);
        return jwt.sign({ username, perfil_id, planta_key: planta, session_jti, faregas_flow: 'authenticated' }, 'laboratorio', { expiresIn: '1h' });
    };
    const tokens = { surco: await sesion('f_operador', 'OPERADOR'), surquillo: await sesion('f_operador', 'OPERADOR', '160'),
        sistemas: await sesion('f_sistemas', 'SISTEMAS'), administrador: await sesion('f_admin', 'ADMINISTRADOR'),
        supervisor: await sesion('f_supervisor', 'SUPERVISOR') };
    const pedir = async (quien, metodo, ruta, body) => {
        const r = await fetch(`http://127.0.0.1:${servidor.address().port}/api${ruta}`, {
            method: metodo, headers: { authorization: `Bearer ${tokens[quien]}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body)
        });
        const texto = await r.text();
        let cuerpo;
        try { cuerpo = JSON.parse(texto); } catch { cuerpo = texto; }
        return { status: r.status, body: cuerpo };
    };
    const bien = (r) => { assert.ok(r.status < 300, JSON.stringify(r.body)); return r.body; };
    const contacto = (key) => uno('SELECT telefono, correo FROM fg_planta WHERE key = $1', [key]);
    const guardar = (quien, key, datos) => pedir(quien, 'PUT', `/config/sedes/${key}/contacto`, datos);
    const auditados = async () => (await uno("SELECT COUNT(*)::int n FROM fg_auditoria_config WHERE accion = 'EDITAR_CONTACTO_SEDE'")).n;

    let placas = 100;
    const borrador = async (sede, tipo = 'BOLETA') => {
        const plantaKey = sede === 'surco' ? '98' : '160';
        const { id } = await uno(`INSERT INTO fg_certificado(tipo_certificado_clave, planta_key, estado, usuario_creacion, tarifa_codigo,
            precio_certificado, producto_facturacion_certificado_id, importe_total) VALUES ('GLP_ANUAL', $2, 'BORRADOR', 'f_operador', 'LAB-GLP', 80, $1, 80)
            RETURNING id`, [producto.id, plantaKey]);
        placas += 1;
        await db.query("INSERT INTO fg_certificado_vehiculo(certificado_id, placa, marca, modelo, color) VALUES ($1, $2, 'TOYOTA', 'YARIS', 'ROJO')", [id, `LAB${placas}`]);
        await db.query("INSERT INTO fg_certificado_glp(certificado_id, modalidad, vigencia_hasta) VALUES ($1, 'ANUAL', CURRENT_DATE + 365)", [id]);
        await db.query(`INSERT INTO fg_certificado_titular(certificado_id, orden, tipo_documento, nro_documento, nombre_razon_social)
            VALUES ($1, 1, 'DNI', '44556677', 'PROPIETARIO LAB')`, [id]);
        const cliente = tipo === 'FACTURA'
            ? { tipoDocumentoCliente: 'RUC', nroDocumento: '20131312955', nombreRazonSocial: 'CLIENTE EMPRESA LAB' }
            : { tipoDocumentoCliente: 'DNI', nroDocumento: '44556677', nombreRazonSocial: 'CLIENTE LABORATORIO' };
        bien(await pedir(sede, 'POST', `/certificados/borradores/${id}/pagos/confirmar`, { importeTotal: 80, condicionPago: 'CONTADO',
            tipoComprobante: tipo, pagos: [{ tipo: 'efectivo', importe: 80 }], recepcionConfirmada: true, idempotencia: randomUUID(), pagosConfirmadosIds: [] }));
        bien(await pedir(sede, 'PUT', `/certificados/borradores/${id}/facturacion`, { tipoComprobante: tipo, ...cliente, direccion: 'LIMA',
            correo: 'cliente@ejemplo.pe', condicionPago: 'CONTADO' }));
        return Number(id);
    };
    const emitirComprobante = (sede, id) => pedir(sede, 'POST', `/certificados/borradores/${id}/facturacion/emitir`);
    // La representación FAREGAS se genera cuando el certificado ya tiene su DG.
    const emitirTodo = async (sede, id) => {
        bien(await emitirComprobante(sede, id));
        bien(await pedir(sede, 'POST', `/certificados/borradores/${id}/emitir`));
    };
    const factura = (id) => uno('SELECT * FROM fg_facturacion WHERE certificado_id = $1', [id]);
    const html = async (quien, id) => bien(await pedir(quien, 'GET', `/certificados/borradores/${id}/facturacion/html`));
    const muestra = (documento, propio, ajeno) => {
        assert.ok(documento.includes(propio.telefono) && documento.includes(propio.correo), 'falta el contacto de la sede emisora');
        assert.ok(!documento.includes(ajeno.telefono) && !documento.includes(ajeno.correo), 'aparece el contacto de otra sede');
    };

    await t.test('guardar y recargar: cada sede conserva su propio contacto, con auditoría y sin tocar empresa ni estado', async () => {
        const antes = (await db.query('SELECT key, nombre, empresa_key, activo FROM fg_planta ORDER BY key')).rows;
        const r = bien(await guardar('sistemas', '98', { telefono: ` ${SURCO.telefono} `, correo: SURCO.correo }));
        assert.deepEqual([r.sede.telefono, r.sede.correo], [SURCO.telefono, SURCO.correo]);
        bien(await guardar('sistemas', '160', SURQUILLO));
        const lista = bien(await pedir('sistemas', 'GET', '/config/empresas/sedes')).sedes;
        const de = (key) => { const s = lista.find((x) => x.key === key); return { telefono: s.telefono, correo: s.correo }; };
        assert.deepEqual([de('98'), de('160'), de('25')], [SURCO, SURQUILLO, { telefono: null, correo: null }]);
        assert.deepEqual((await db.query('SELECT key, nombre, empresa_key, activo FROM fg_planta ORDER BY key')).rows, antes);
        assert.equal(await auditados(), 2);
        bien(await guardar('sistemas', '98', SURCO));
        assert.equal(await auditados(), 2, 'guardar sin cambios no registra auditoría');
        const evento = await uno("SELECT username, planta_key, detalles FROM fg_auditoria_config WHERE accion = 'EDITAR_CONTACTO_SEDE' AND identificador = '98'");
        assert.deepEqual([evento.username, evento.planta_key, evento.detalles.despues], ['f_sistemas', '98', SURCO]);
    });

    await t.test('formato, permisos y alcance: mensajes claros y nada guardado', async () => {
        for (const [datos, campo] of [[{ telefono: '12ab', correo: '' }, 'telefono'], [{ telefono: '123', correo: '' }, 'telefono'],
            [{ telefono: '', correo: 'surco@' }, 'correo'], [{ telefono: '', correo: 'a b@faregas.pe' }, 'correo'], [{ telefono: '', correo: 'x@faregas..pe' }, 'correo']]) {
            const r = await guardar('sistemas', '98', datos);
            assert.deepEqual([r.status, r.body.campo], [400, campo], JSON.stringify(r.body));
        }
        assert.equal((await guardar('sistemas', '98', { telefono: '999888777' })).status, 400, 'faltar un campo no lo borra');
        assert.equal((await guardar('sistemas', '9999', SURCO)).status, 404);
        assert.equal((await guardar('surco', '98', SURQUILLO)).status, 403, 'sin permiso de empresas');
        assert.equal((await guardar('administrador', '160', SURCO)).status, 403, 'sede no asignada');
        assert.equal((await guardar('administrador', '98', SURCO)).status, 200, 'sede asignada');
        assert.equal((await guardar('sistemas', '106', { telefono: '(01) 717-3131', correo: '' })).status, 200, 'sede inactiva con acceso global');
        assert.deepEqual([await contacto('98'), await contacto('160')], [SURCO, SURQUILLO]);
        bien(await guardar('sistemas', '106', { telefono: '', correo: '' }));
        assert.deepEqual(await contacto('106'), { telefono: null, correo: null });
    });

    await t.test('Configuración → Sedes ya no borra el correo al editar', async () => {
        const datos = { nombre: 'SURCO', direccion: 'AV. LAB 98', telefono: SURCO.telefono };
        bien(await pedir('sistemas', 'PUT', '/config/sedes/98', datos));
        assert.deepEqual(await contacto('98'), SURCO);
        assert.equal((await pedir('sistemas', 'PUT', '/config/sedes/98', { ...datos, correo: 'no-es-correo' })).status, 400);
        bien(await pedir('sistemas', 'PUT', '/config/sedes/98', { ...datos, correo: SURCO.correo }));
        assert.deepEqual(await contacto('98'), SURCO);
    });

    let deSurco;
    let deSurquillo;
    await t.test('boleta de SURCO y factura de SURQUILLO: representación FAREGAS y solicitud a NubeFact con su sede', async () => {
        deSurco = await borrador('surco');
        await emitirTodo('surco', deSurco);
        deSurquillo = await borrador('surquillo', 'FACTURA');
        await emitirTodo('surquillo', deSurquillo);
        muestra(await html('surco', deSurco), SURCO, SURQUILLO);
        muestra(await html('surquillo', deSurquillo), SURQUILLO, SURCO);
        const [boleta, fac] = enviados.slice(-2);
        assert.deepEqual([boleta.tipo_de_comprobante, fac.tipo_de_comprobante], [2, 1]);
        assert.match(boleta.observaciones, /PUNTO DE VENTA: FAREGAS - SURCO · TELÉFONO 932601537 · CORREO cert_surco@faregas\.pe/);
        assert.match(fac.observaciones, /PUNTO DE VENTA: FAREGAS - SURQUILLO · TELÉFONO 942903484 · CORREO cert_surquillo@faregas\.pe/);
        for (const [payload, sede] of [[boleta, SURCO], [fac, SURQUILLO]]) {
            assert.ok(payload.observaciones.length <= 1000);
            // El correo del cliente sigue siendo del cliente; el contacto de la sede solo va en observaciones.
            const { observaciones, ...resto } = payload;
            assert.ok(observaciones.includes(sede.correo));
            assert.ok(!JSON.stringify(resto).includes(sede.correo) && !JSON.stringify(resto).includes(sede.telefono), JSON.stringify(resto));
        }
        t.diagnostic(`observaciones de la boleta: ${JSON.stringify(boleta.observaciones)}`);
    });

    await t.test('consultado desde otra sede muestra al emisor; cambiar el contacto no altera lo emitido', async () => {
        muestra(await html('surquillo', deSurco), SURCO, SURQUILLO);
        muestra(await html('surco', deSurquillo), SURQUILLO, SURCO);
        const antes = await factura(deSurco);
        const pendiente = await borrador('surco');
        const nuevo = { telefono: '911222333', correo: 'nuevo_surco@faregas.pe' };
        bien(await guardar('sistemas', '98', nuevo));
        muestra(await html('surco', deSurco), SURCO, nuevo);
        assert.deepEqual(await factura(deSurco), antes);
        // El borrador cobrado antes del cambio usa el contacto vigente al emitir.
        await emitirTodo('surco', pendiente);
        muestra(await html('surco', pendiente), nuevo, SURCO);
        bien(await guardar('sistemas', '98', SURCO));
        muestra(await html('surco', pendiente), nuevo, SURCO);
    });

    await t.test('nota de crédito: lleva el contacto de la sede emisora y conserva la referencia al comprobante', async () => {
        const original = await factura(deSurco);
        // La nota solo se admite desde el día siguiente al comprobante.
        await admin.query('UPDATE fg_facturacion SET fecha_documento = fecha_documento - 1 WHERE id = $1', [original.id]);
        const correccion = { motivoCodigo: '03', itemIndice: 0, descripcionCorregida: 'CERTIFICACION ANUAL GLP CORREGIDA' };
        const creada = bien(await pedir('surco', 'POST', '/solicitudes-operacion', { tipoOperacion: 'EMITIR_NOTA_CREDITO', certificadoId: deSurco,
            motivo: 'Descripción mal digitada', datosPropuestos: correccion, idempotenciaClave: randomUUID() }));
        const solicitud = creada.data?.solicitud || creada.data || creada.solicitud;
        bien(await pedir('supervisor', 'POST', `/solicitudes-operacion/${solicitud.id}/aprobar`, { version: solicitud.version || 1 }));
        if (enviados.at(-1).tipo_de_comprobante !== 3) {
            bien(await pedir('supervisor', 'POST', `/certificados/borradores/${deSurco}/facturacion/notas`, { tipo: 'CREDITO', solicitudId: solicitud.id,
                ...correccion, sustento: 'Descripción mal digitada' }));
        }
        const nota = enviados.at(-1);
        assert.equal(nota.tipo_de_comprobante, 3);
        assert.match(nota.observaciones, new RegExp(`${original.serie}-${original.numero}`));
        assert.match(nota.observaciones, /\nPUNTO DE VENTA: FAREGAS - SURCO · TELÉFONO 932601537 · CORREO cert_surco@faregas\.pe$/);
        const guardada = await uno(`SELECT solicitud FROM fg_documento_electronico_operacion WHERE operacion = 'EMITIR' ORDER BY id DESC LIMIT 1`);
        assert.equal(guardada.solicitud.observaciones, nota.observaciones, 'copia histórica de la nota');
        t.diagnostic(`observaciones de la nota: ${JSON.stringify(nota.observaciones)}`);
    });

    await t.test('venta directa: su comprobante también guarda y envía el contacto de la sede', async () => {
        const { rows: [{ id: fiscal }] } = await admin.query(`INSERT INTO fg_producto_facturacion(codigo_sku, descripcion, tipo_producto, unidad, precio_referencia, precio_unitario,
            tipo_afectacion_igv, categoria_id, naturaleza_spot, sujeto_detraccion, es_para_venta, activo, codigo_clasificacion_sunat)
            VALUES ('LAB-CHIP', 'CHIP GNV', 'Producto', 'NIU', 30, 25.42, '10', $1, 'BIEN', false, TRUE, TRUE, '43211500') RETURNING id`, [categoria.id]);
        const { rows: [{ id: inventario }] } = await admin.query(`INSERT INTO fg_producto_inventariable(codigo, nombre, tipo, producto_facturacion_id, codigo_autogenerable)
            VALUES ('CHIP_LAB', 'CHIP LAB', 'CHIP_SERIALIZADO', $1, TRUE) RETURNING id`, [fiscal]);
        await admin.query(`INSERT INTO fg_producto_inventariable_sede(producto_inventariable_id, planta_key, precio, stock_permitido, venta_habilitada, producto_facturacion_id)
            VALUES ($1, '98', 30, TRUE, TRUE, $2)`, [inventario, fiscal]);
        await admin.query(`INSERT INTO fg_perfil_permiso(perfil_clave, permiso_clave) SELECT 'SISTEMAS', p FROM unnest(ARRAY['MENU_CHIPS_VENTAS', 'CHIPS_VER',
            'CHIPS_VENDER']) p ON CONFLICT DO NOTHING`);
        await admin.query(`INSERT INTO fg_chip(producto_inventariable_id, numero_chip, estado, planta_actual_key, creado_por)
            VALUES ($1, 'CHIP-CONTACTO-1', 'DISPONIBLE', '98', 'f_sistemas')`, [inventario]);
        bien(await pedir('sistemas', 'POST', '/chips/venta-directa', { chips: ['CHIP-CONTACTO-1'], tipoComprobante: 'BOLETA', tipoDocumentoCliente: 'DNI',
            nroDocumento: '44556677', nombreRazonSocial: 'CLIENTE CHIP', direccion: 'LIMA', telefono: '987654321', condicionPago: 'CONTADO',
            pagosAgregados: [{ tipo: 'efectivo', importe: 30 }], recepcionConfirmada: true }));
        const fila = await uno('SELECT * FROM fg_facturacion WHERE operacion_id IS NOT NULL AND certificado_id IS NULL ORDER BY id DESC LIMIT 1');
        if (!fila.numero) bien(await pedir('sistemas', 'POST', `/operaciones/${fila.operacion_id}/facturacion/emitir`));
        const emitida = await uno('SELECT * FROM fg_facturacion WHERE id = $1', [fila.id]);
        assert.deepEqual([emitida.sede_nombre_snapshot, emitida.sede_telefono_snapshot, emitida.sede_correo_snapshot], ['SURCO', SURCO.telefono, SURCO.correo]);
        assert.match(enviados.at(-1).observaciones, /SURCO · TELÉFONO 932601537 · CORREO cert_surco@faregas\.pe/);
        muestra(await require('../services/faregas-comprobante-impreso.service').generarHtml(fila.id), SURCO, SURQUILLO);
    });

    await t.test('reintento: el contacto queda fijo desde el primer envío', async () => {
        const id = await borrador('surco');
        caida = true;
        await emitirComprobante('surco', id);
        caida = false;
        const primero = await factura(id);
        assert.ok(Number(primero.intentos) >= 1);
        assert.deepEqual([primero.sede_telefono_snapshot, primero.sede_correo_snapshot], [SURCO.telefono, SURCO.correo]);
        bien(await guardar('sistemas', '98', { telefono: '911222333', correo: 'otro@faregas.pe' }));
        const enviadosAntes = enviados.length;
        const reintento = await emitirComprobante('surco', id);
        t.diagnostic(`reintento: ${reintento.status} ${reintento.body.codigo || ''}, envíos: ${enviados.length - enviadosAntes}`);
        const segundo = await factura(id);
        assert.deepEqual([segundo.sede_telefono_snapshot, segundo.sede_correo_snapshot], [SURCO.telefono, SURCO.correo]);
        bien(await guardar('sistemas', '98', SURCO));
    });

    await t.test('Solicitudes encuentra el certificado emitido por código o placa, solo en la sede activa', async () => {
        const { numero_certificado: numero } = await uno('SELECT numero_certificado FROM fg_certificado WHERE id = $1', [deSurquillo]);
        const { placa } = await uno('SELECT placa FROM fg_certificado_vehiculo WHERE certificado_id = $1', [deSurquillo]);
        const buscar = async (quien, texto) => bien(await pedir(quien, 'GET',
            `/certificados/borradores?page=1&pageSize=20&search=${texto}&fechaDesde=2000-01-01&fechaHasta=2099-12-31&estado=EMITIDO`)).data.map((f) => Number(f.id));
        assert.deepEqual([await buscar('surquillo', numero), await buscar('surquillo', placa)], [[deSurquillo], [deSurquillo]]);
        assert.deepEqual(await buscar('surco', numero), []);
    });

    await t.test('rectificar sin aprobación exige el permiso de rectificación directa', async () => {
        const antes = await uno('SELECT numero_certificado, estado FROM fg_certificado WHERE id = $1', [deSurquillo]);
        // Ni el operador ni quien administra solicitudes sin el permiso expreso pueden saltarse la aprobación.
        await admin.query("DELETE FROM fg_perfil_permiso WHERE perfil_clave = 'SUPERVISOR' AND permiso_clave = 'FAREGAS_CERTIFICADO_RECTIFICAR_EJECUTAR'");
        await admin.query("INSERT INTO fg_perfil_permiso VALUES ('SUPERVISOR', 'FAREGAS_SOLICITUD_ADMINISTRAR') ON CONFLICT DO NOTHING");
        for (const quien of ['surquillo', 'supervisor']) {
            const r = await pedir(quien, 'POST', `/certificados/${deSurquillo}/rectificacion/directa`, { motivo: 'Sin permiso',
                datosPropuestos: { color: 'VERDE' }, versionBase: 1, idempotenciaClave: randomUUID() });
            assert.deepEqual([r.status, r.body.codigo], [403, 'SOLICITUD_PERMISO_DENEGADO'], JSON.stringify(r.body));
        }
        assert.deepEqual(await uno('SELECT numero_certificado, estado FROM fg_certificado WHERE id = $1', [deSurquillo]), antes);
    });

    await t.test('la rectificación administrativa sigue disponible aunque no haya botón', async () => {
        const contexto = bien(await pedir('surquillo', 'GET', `/certificados/${deSurquillo}/rectificacion/contexto`)).data;
        assert.equal(contexto.permiteRectificar, true, JSON.stringify(contexto.motivosBloqueo));
        const solicitud = await pedir('surquillo', 'POST', `/certificados/${deSurquillo}/rectificacion`, { motivo: 'Color mal digitado',
            datosPropuestos: { color: 'AZUL' }, versionBase: 1, idempotenciaClave: randomUUID() });
        assert.equal(solicitud.status, 201, JSON.stringify(solicitud.body));
        const { id, version } = solicitud.body.data.solicitud;
        // Sin aprobación no se ejecuta, y quien no tiene permiso no puede aprobar.
        process.env.FAREGAS_NUBEFACT_DEMO_COMPARTIDO = 'false';
        const sinAprobar = await pedir('supervisor', 'POST', `/solicitudes-operacion/${id}/ejecutar-rectificacion`, { version: 1 });
        process.env.FAREGAS_NUBEFACT_DEMO_COMPARTIDO = 'true';
        assert.deepEqual([sinAprobar.status, sinAprobar.body.codigo], [409, 'SOLICITUD_NO_APROBADA']);
        assert.equal((await pedir('surquillo', 'POST', `/solicitudes-operacion/${id}/aprobar`, { version: 1 })).status, 403);
        const aprobada = await pedir('supervisor', 'POST', `/solicitudes-operacion/${id}/aprobar`, { version: version || 1 });
        assert.equal(aprobada.status, 200, JSON.stringify(aprobada.body));
        const ejecutar = (v) => pedir('supervisor', 'POST', `/solicitudes-operacion/${id}/ejecutar-rectificacion`, { version: v });
        // El DEMO compartido no autoriza ejecutar solicitudes de rectificación; es una restricción anterior a este cambio.
        const enDemo = await ejecutar(2);
        assert.deepEqual([enDemo.status, enDemo.body.code], [409, 'OPERACION_FUERA_DE_PRUEBA_DEMO']);
        process.env.FAREGAS_NUBEFACT_DEMO_COMPARTIDO = 'false';
        const r = await ejecutar(2);
        process.env.FAREGAS_NUBEFACT_DEMO_COMPARTIDO = 'true';
        bien(r);
        assert.equal((await uno('SELECT estado FROM fg_solicitud_operacion WHERE id = $1', [id])).estado, 'COMPLETADA');
        const historial = bien(await pedir('surquillo', 'GET', `/certificados/${deSurquillo}/rectificacion/historial`)).data;
        assert.ok(historial.versiones.length >= 1);
    });
});

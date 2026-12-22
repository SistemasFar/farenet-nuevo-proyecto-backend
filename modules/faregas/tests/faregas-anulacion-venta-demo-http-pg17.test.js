// Anulación de ventas de inventario por HTTP, con el DEMO compartido ENCENDIDO y las guardas reales.
// Sólo se ejecuta con FAREGAS_LAB_PORT contra un PostgreSQL 17 local y aislado; NubeFact se sustituye en la red.
const puerto = process.env.FAREGAS_LAB_PORT;
if (puerto) {
    Object.assign(process.env, {
        NODE_ENV: 'test', APP_DATABASE_ENVIRONMENT: 'DESARROLLO',
        DB_HOST: '127.0.0.1', DB_PORT: puerto, DB_NAME: 'inspeccion', DB_USER: 'faregas_app_user', DB_PASSWORD: 'lab',
        JWT_SECRET_FAREGAS: 'laboratorio', NUBEFACT_ENABLED: 'true', NUBEFACT_ENVIRONMENT: 'DEMO',
        NUBEFACT_CORRELATIVOS_V2_ENABLED: 'true', NUBEFACT_ENVIAR_SUNAT: 'false', NUBEFACT_ENVIAR_CLIENTE: 'false',
        NUBEFACT_PRODUCTION_CONFIRMED: 'false', NUBEFACT_SIMULATION_ENABLED: 'false',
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

test('anulación de ventas de inventario por HTTP en DEMO compartido', { skip: !puerto }, async (t) => {
    const axios = require('axios');
    const jwt = require('jsonwebtoken');
    const db = require('../../../config/database');
    const inventario = require('../services/faregas-inventario-cantidad.service');
    const uno = async (sql, args) => (await db.query(sql, args)).rows[0];
    assert.equal((await uno('SELECT host(inet_server_addr()) AS h')).h, '127.0.0.1');
    assert.equal(require('../services/faregas-nubefact-demo.policy').emisionHabilitada(), true);

    const enviados = [];
    let respuesta;
    const ticket = { status: 200, data: { sunat_ticket_numero: 'T1', aceptada_por_sunat: false } };
    const aceptada = { status: 200, data: { aceptada_por_sunat: true, sunat_ticket_numero: 'T1' } };
    t.mock.method(axios, 'post', async (url, payload) => {
        assert.equal(url, process.env.NUBEFACT_FAREGAS_DEMO_API_URL);
        enviados.push(payload);
        return respuesta;
    });

    await db.query(`
        INSERT INTO moneda (key, nombre) VALUES ('sol', 'Soles') ON CONFLICT DO NOTHING;
        INSERT INTO fg_empresa (key, nombre) VALUES ('FAREGAS', 'Laboratorio') ON CONFLICT DO NOTHING;
        UPDATE fg_empresa SET ruc = '20100070970', activo = TRUE WHERE key = 'FAREGAS';
        INSERT INTO fg_empresa_facturador (empresa_key, credencial_clave) VALUES ('FAREGAS', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_planta (key, nombre, empresa_key) VALUES ('98', 'SURCO', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_serie_comprobante (planta_key, tipo_comprobante, serie, es_predeterminada, proveedor_emision, entorno_emision, empresa_key)
            VALUES ('98', 'BOLETA', 'BBB1', TRUE, 'NUBEFACT', 'DEMO', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario (username, user_type, contrasenha, perfil_id, estado)
            VALUES ('h_operador', 'LAB', 'x', 'OPERADOR', TRUE), ('h_supervisor', 'LAB', 'x', 'SUPERVISOR', TRUE) ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario_planta (usuario_username, plantas_key)
            VALUES ('h_operador', '98'), ('h_supervisor', '98') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_planta (perfil_clave, planta_key) VALUES ('OPERADOR', '98'), ('SUPERVISOR', '98') ON CONFLICT DO NOTHING;
    `);
    // Permisos del perfil que autoriza por sí mismo, tal como se asignan en Configuración.
    await db.query(`INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave)
        SELECT 'SUPERVISOR', clave FROM fg_permiso WHERE clave = ANY($1) ON CONFLICT DO NOTHING`, [['MENU_CHIPS_VENTAS', 'CHIPS_VER', 'FAREGAS_ANULAR_COMPROBANTE', 'FAREGAS_SOLICITUD_CREAR', 'FAREGAS_SOLICITUD_AUTOAPROBAR', 'FAREGAS_SOLICITUD_AUTOEJECUTAR']]);
    const serie = await uno(`SELECT id FROM fg_serie_comprobante WHERE serie = 'BBB1' AND empresa_key = 'FAREGAS'`);

    const express = require('express');
    const app = express();
    app.use(express.json());
    app.use('/api', require('../routes/faregas.routes'));
    const servidor = await new Promise(ok => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
    t.after(async () => { await new Promise(ok => servidor.close(ok)); await db.end(); });
    const sesion = async (username, perfil_id) => {
        const session_jti = randomUUID();
        await db.query(`INSERT INTO fg_usuario_sesion (usuario_username, session_jti, planta_key, access_expires_utc)
            VALUES ($1, $2, '98', now() + interval '2 days')`, [username, session_jti]);
        return jwt.sign({ username, perfil_id, planta_key: '98', session_jti, faregas_flow: 'authenticated' }, 'laboratorio', { expiresIn: '1h' });
    };
    const tokens = { operador: await sesion('h_operador', 'OPERADOR'), supervisor: await sesion('h_supervisor', 'SUPERVISOR') };
    const pedir = async (quien, metodo, ruta, body) => {
        const r = await fetch(`http://127.0.0.1:${servidor.address().port}/api${ruta}`, {
            method: metodo, headers: { authorization: `Bearer ${tokens[quien]}`, 'content-type': 'application/json' },
            body: body && JSON.stringify(body)
        });
        return { status: r.status, body: await r.json() };
    };

    const siguiente = async () => Number((await uno(`SELECT GREATEST((SELECT COALESCE(MAX(id), 0) FROM fg_facturacion),
        (SELECT COALESCE(MAX(id), 0) FROM fg_chip), (SELECT COALESCE(MAX(id), 0) FROM fg_producto_inventariable)) + 1 AS n`)).n);
    const crearVenta = async ({ chipExistente = null, cantidad = 0 } = {}) => {
        const n = await siguiente();
        const op = await uno(`INSERT INTO fg_operacion_comercial (planta_key, usuario_creacion, estado, importe_total)
            VALUES ('98', 'h_operador', 'FACTURADO', 80) RETURNING id`);
        const det = await uno(`INSERT INTO fg_operacion_detalle (operacion_id, tipo_item, cantidad, descripcion_snapshot, unidad_snapshot,
            afectacion_igv_snapshot, valor_unitario, precio_unitario, base_imponible, igv, importe_total, orden, codigo_sku_snapshot)
            VALUES ($1, 'PRODUCTO', $2, 'Producto', 'NIU', '10', 67.80, 80, 67.80, 12.20, 80, 1, 'P') RETURNING id`, [op.id, cantidad || 1]);
        let chipId = chipExistente;
        let productoId = null;
        if (!chipId) {
            productoId = (await uno(`INSERT INTO fg_producto_inventariable (id, codigo, nombre, tipo)
                VALUES ($1::int, 'H' || $1::int, 'H' || $1::int, $2) RETURNING id`, [n, cantidad ? 'CANTIDAD' : 'CHIP_SERIALIZADO'])).id;
        }
        if (cantidad) {
            await db.query(`INSERT INTO fg_inventario_cantidad_movimiento (producto_inventariable_id, planta_key, tipo_movimiento, sentido, cantidad, usuario)
                VALUES ($1, '98', 'INGRESO', 'ENTRADA', 10, 'h_operador')`, [productoId]);
            await db.query(`INSERT INTO fg_inventario_cantidad_movimiento (producto_inventariable_id, planta_key, tipo_movimiento, sentido, cantidad, operacion_detalle_id, usuario)
                VALUES ($1, '98', 'VENTA', 'SALIDA', $2, $3, 'h_operador')`, [productoId, cantidad, det.id]);
        } else {
            if (!chipId) chipId = Number((await uno(`INSERT INTO fg_chip (id, producto_inventariable_id, numero_chip, planta_actual_key, creado_por)
                VALUES ($1::int, $2, 'H' || $1::int, '98', 'h_operador') RETURNING id`, [n, productoId])).id);
            await inventario.vincularChipVenta(db, { detalleId: Number(det.id), chipId });
            await db.query("UPDATE fg_chip SET estado = 'VENDIDO' WHERE id = $1", [chipId]);
            await db.query(`INSERT INTO fg_chip_movimiento (chip_id, tipo_movimiento, planta_origen_key, usuario, operacion_comercial_id)
                VALUES ($1, 'VENTA', '98', 'h_operador', $2)`, [chipId, op.id]);
        }
        await db.query(`INSERT INTO fg_facturacion (id, operacion_id, planta_key, empresa_key, ruc_emisor, serie_comprobante_id, tipo_comprobante,
            tipo_documento_cliente, nro_documento, nombre_razon_social, direccion, base_imponible, igv, importe_total,
            usuario_creacion, estado, aceptada_sunat, entorno_facturador, proveedor, serie, numero, nro_comprobante,
            fecha_documento, codigo_hash, enlace_pdf, moneda_key)
            VALUES ($1::int, $2, '98', 'FAREGAS', '20100070970', $3, 'BOLETA', 'DNI', '00000000', 'Cliente', 'Lima', 67.80, 12.20, 80,
            'h_operador', 'PENDIENTE_SUNAT', FALSE, 'DEMO', 'NUBEFACT', 'BBB1', $1::int, 'BBB1-' || $1::int,
            (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date, 'hash', 'https://demo/pdf', 'sol')`, [n, op.id, serie.id]);
        return { operacionId: Number(op.id), facturacionId: n, detalleId: Number(det.id), chipId, productoId };
    };
    const estadoChip = async (id) => (await uno('SELECT estado FROM fg_chip WHERE id = $1', [id])).estado;
    const devoluciones = async (venta) => (await uno(`SELECT count(*)::int AS n FROM fg_chip_movimiento
        WHERE chip_id = $1 AND tipo_movimiento = 'AJUSTE' AND operacion_comercial_id = $2`, [venta.chipId, venta.operacionId])).n;
    const solicitar = (quien, venta) => pedir(quien, 'POST', `/chips/ventas/${venta.operacionId}/facturacion/solicitudes-anulacion`,
        { motivo: 'Error de venta', idempotenciaClave: randomUUID() });
    const idDe = (r) => (r.body.data?.solicitud || r.body.solicitud || r.body.data).id;
    const bajaDe = (venta) => uno('SELECT id, estado FROM fg_documento_anulacion WHERE facturacion_id = $1', [venta.facturacionId]);

    let primera;
    await t.test('solicitud, aprobación, baja y regularización del chip una sola vez', async () => {
        const venta = primera = await crearVenta();
        const creada = await solicitar('operador', venta);
        assert.ok([200, 201].includes(creada.status), JSON.stringify(creada));
        const id = idDe(creada);
        assert.notEqual((await pedir('operador', 'POST', `/solicitudes-operacion/${id}/aprobar`, { version: 1 })).status, 200);
        const aprobada = await pedir('supervisor', 'POST', `/solicitudes-operacion/${id}/aprobar`, { version: 1 });
        assert.equal(aprobada.status, 200, JSON.stringify(aprobada));
        respuesta = ticket;
        const r = await Promise.all([1, 2].map(() => pedir('supervisor', 'POST', `/solicitudes-operacion/${id}/ejecutar-anulacion-venta`, { version: 2 })));
        assert.ok(r.some(x => x.status === 200), JSON.stringify(r));
        assert.equal(enviados.filter(p => p.operacion === 'generar_anulacion').length, 1);
        assert.deepEqual([enviados[0].tipo_de_comprobante, enviados[0].serie, enviados[0].numero], [2, 'BBB1', venta.facturacionId]);
        // Con la baja aún pendiente el chip sigue vendido.
        assert.equal((await bajaDe(venta)).estado, 'PENDIENTE');
        assert.equal(await estadoChip(venta.chipId), 'VENDIDO');
        respuesta = aceptada;
        const consultar = async () => pedir('operador', 'POST', `/chips/ventas/${venta.operacionId}/facturacion/anulaciones/${(await bajaDe(venta)).id}/consultar`, {});
        const c = await Promise.all([consultar(), consultar()]);
        assert.ok(c.every(x => x.status === 200), JSON.stringify(c));
        await consultar();
        assert.equal((await uno('SELECT estado FROM fg_facturacion WHERE id = $1', [venta.facturacionId])).estado, 'ANULADO');
        assert.equal((await uno('SELECT estado FROM fg_solicitud_operacion WHERE id = $1', [id])).estado, 'COMPLETADA');
        assert.equal(await estadoChip(venta.chipId), 'DISPONIBLE');
        assert.equal(await devoluciones(venta), 1);
        assert.equal(enviados.filter(p => p.operacion === 'generar_anulacion').length, 1);
    });

    await t.test('el chip devuelto se puede revender y la venta anulada conserva su serial', async () => {
        const reventa = await crearVenta({ chipExistente: primera.chipId });
        const { body } = await pedir('operador', 'GET', '/chips/ventas?limit=50&limite=50');
        const texto = JSON.stringify(body);
        const serial = (await uno('SELECT numero_chip FROM fg_chip WHERE id = $1', [primera.chipId])).numero_chip;
        const filas = (body.data?.items || body.data?.ventas || body.data || body.items).filter(v => [primera.operacionId, reventa.operacionId].includes(v.operacionId));
        assert.equal(filas.length, 2, texto.slice(0, 600));
        for (const fila of filas) assert.ok(JSON.stringify(fila).includes(serial));
        const detalle = await pedir('operador', 'GET', `/chips/ventas/${primera.operacionId}`);
        assert.ok(JSON.stringify(detalle.body).includes(serial), JSON.stringify(detalle).slice(0, 900));
        // Un chip vendido y vigente no puede vincularse a otra venta.
        const otra = await crearVenta();
        await assert.rejects(inventario.vincularChipVenta(db, { detalleId: otra.detalleId, chipId: reventa.chipId }), /CHIP_NO_DISPONIBLE/);
        // Repetir la regularización de la venta antigua no devuelve el chip ya revendido.
        await inventario.regularizarVentaAnulada(db, { operacionId: primera.operacionId, anulacionId: 1, username: 'h_supervisor' });
        assert.equal(await estadoChip(primera.chipId), 'VENDIDO');
    });

    await t.test('rechazo del Supervisor: no se envía nada ni cambia el stock', async () => {
        const venta = await crearVenta();
        const id = idDe(await solicitar('operador', venta));
        const antes = enviados.length;
        const r = await pedir('supervisor', 'POST', `/solicitudes-operacion/${id}/rechazar`, { version: 1, justificacion: 'No corresponde' });
        assert.equal(r.status, 200, JSON.stringify(r));
        assert.notEqual((await pedir('supervisor', 'POST', `/solicitudes-operacion/${id}/ejecutar-anulacion-venta`, { version: 2 })).status, 200);
        assert.equal(enviados.length, antes);
        assert.equal(await estadoChip(venta.chipId), 'VENDIDO');
    });

    await t.test('autoautorización del Supervisor y devolución de producto por cantidad', async () => {
        const venta = await crearVenta({ cantidad: 3 });
        const creada = await solicitar('supervisor', venta);
        assert.ok([200, 201].includes(creada.status), JSON.stringify(creada));
        const id = idDe(creada);
        const confirmacion = { confirmarAutoaprobacion: true, confirmarAutoejecucion: true, justificacion: 'Autoautorizada por el Supervisor' };
        const a = await pedir('supervisor', 'POST', `/solicitudes-operacion/${id}/aprobar`, { version: 1, ...confirmacion });
        assert.equal(a.status, 200, JSON.stringify(a));
        respuesta = aceptada;
        const e = await pedir('supervisor', 'POST', `/solicitudes-operacion/${id}/ejecutar-anulacion-venta`, { version: 2, ...confirmacion });
        assert.equal(e.status, 200, JSON.stringify(e));
        assert.equal((await inventario.consultarStock(db, venta.productoId, '98')).stock, 10);
        await inventario.regularizarVentaAnulada(db, { operacionId: venta.operacionId, anulacionId: 1, username: 'h_supervisor' });
        assert.equal((await inventario.consultarStock(db, venta.productoId, '98')).stock, 10);
    });

    await t.test('baja rechazada por el proveedor: el chip sigue vendido', async () => {
        const venta = await crearVenta();
        const id = idDe(await solicitar('operador', venta));
        await pedir('supervisor', 'POST', `/solicitudes-operacion/${id}/aprobar`, { version: 1 });
        respuesta = { status: 400, data: { errors: 'No procede' } };
        await pedir('supervisor', 'POST', `/solicitudes-operacion/${id}/ejecutar-anulacion-venta`, { version: 2 });
        assert.equal((await bajaDe(venta)).estado, 'RECHAZADO');
        assert.equal(await estadoChip(venta.chipId), 'VENDIDO');
        assert.equal((await uno('SELECT estado FROM fg_solicitud_operacion WHERE id = $1', [id])).estado, 'REQUIERE_INTERVENCION');
    });
});

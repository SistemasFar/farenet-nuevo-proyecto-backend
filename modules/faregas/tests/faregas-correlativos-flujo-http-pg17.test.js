// Cobro, comprobante y emisión completos por HTTP con correlativos por tipo y el DEMO compartido ENCENDIDO.
// Sólo se ejecuta con FAREGAS_LAB_PORT y FAREGAS_KARDEX_LAB_DB=inspeccion contra un PostgreSQL 17 local y aislado con la
// migración 016. NubeFact se sustituye en la red: ninguna petición sale del equipo.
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
const { conHojas, abastecerCorrelativos } = require('./laboratorio/abastecer-central.cjs');

test('flujo completo con correlativos por tipo en DEMO compartido', { skip: !activo }, async (t) => {
    const axios = require('axios');
    const jwt = require('jsonwebtoken');
    const db = require('../../../config/database');
    const certificados = require('../services/faregas-certificados.service');
    const admin = new Pool({ host: '127.0.0.1', port: puerto, user: 'faregas_sandbox', database: 'inspeccion' });
    const uno = async (sql, args) => (await db.query(sql, args)).rows[0];
    assert.equal((await uno('SELECT host(inet_server_addr()) AS h')).h, '127.0.0.1');

    // Los datos técnicos del vehículo no son parte de esta prueba; tienen sus propias suites.
    t.mock.method(certificados, 'validarEmision', async () => ({ valido: true, errores: [] }));
    const enviados = [];
    let fallar = false;
    let alEnviar = null;
    t.mock.method(axios, 'post', async (url, payload) => {
        assert.equal(url, process.env.NUBEFACT_FAREGAS_DEMO_API_URL);
        if (payload.operacion === 'consultar_comprobante') {
            return { status: 400, data: { errors: 'El documento no existe en NUBEFACT', codigo: 24 } };
        }
        enviados.push(payload);
        if (alEnviar) await alEnviar();
        if (fallar) throw Object.assign(new Error('timeout'), { isAxiosError: true, code: 'ECONNABORTED' });
        return { status: 200, data: { aceptada_por_sunat: false, codigo_hash: 'hash', enlace_del_pdf: 'https://www.nubefact.com/cpe/x.pdf',
            enlace: 'https://www.nubefact.com/cpe/x', serie: payload.serie, numero: payload.numero, sunat_description: null } };
    });

    await admin.query(`
        INSERT INTO moneda (key, nombre) VALUES ('sol', 'Soles') ON CONFLICT DO NOTHING;
        INSERT INTO formapago (key, nombre) VALUES ('contado', 'Contado'), ('credito', 'Crédito') ON CONFLICT DO NOTHING;
        INSERT INTO tipocontado (key, nombre) VALUES ('efectivo', 'Efectivo'), ('tarjeta', 'Tarjeta'), ('banco', 'Banco') ON CONFLICT DO NOTHING;
        INSERT INTO tarjeta (key, nombre) VALUES ('yape', 'YAPE') ON CONFLICT DO NOTHING;
        INSERT INTO fg_empresa (key, nombre) VALUES ('FAREGAS', 'Laboratorio') ON CONFLICT DO NOTHING;
        UPDATE fg_empresa SET ruc = '20100070970', activo = TRUE, direccion = 'LIMA' WHERE key = 'FAREGAS';
        INSERT INTO fg_empresa_facturador (empresa_key, credencial_clave) VALUES ('FAREGAS', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_planta (key, nombre, empresa_key) VALUES ('98', 'SURCO', 'FAREGAS'), ('99', 'OTRA', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_serie_comprobante (planta_key, tipo_comprobante, serie, es_predeterminada, proveedor_emision, entorno_emision, empresa_key)
            VALUES ('98', 'BOLETA', 'BBB1', TRUE, 'NUBEFACT', 'DEMO', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario (username, user_type, contrasenha, perfil_id, estado)
            VALUES ('f_operador', 'LAB', 'x', 'OPERADOR', TRUE), ('f_sistemas', 'LAB', 'x', 'SISTEMAS', TRUE) ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario_planta (usuario_username, plantas_key) VALUES ('f_operador', '98'), ('f_sistemas', '98') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_planta (perfil_clave, planta_key) VALUES ('OPERADOR', '98'), ('SISTEMAS', '98') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave) VALUES ('OPERADOR', 'FAREGAS_CONFIRMAR_DEVOLUCION') ON CONFLICT DO NOTHING;
        DELETE FROM fg_perfil_permiso WHERE perfil_clave = 'SISTEMAS' AND permiso_clave = 'FAREGAS_ACCESO_GLOBAL_SEDES';
    `);
    const { rows: [categoria] } = await admin.query(`INSERT INTO fg_categoria_servicio(codigo, nombre) VALUES ('LAB', 'LAB')
        ON CONFLICT (codigo) DO UPDATE SET nombre = 'LAB' RETURNING id`);
    const { rows: [producto] } = await admin.query(`INSERT INTO fg_producto_facturacion(codigo_sku, descripcion, tipo_producto, unidad, precio_referencia,
        tipo_afectacion_igv, categoria_id, naturaleza_spot, sujeto_detraccion)
        VALUES ('LAB-GLP', 'CERTIFICACION GLP', 'Producto', 'ZZ', 90, '10', $1, 'SERVICIO', false) RETURNING id`, [categoria.id]);
    const { rows: [servicio] } = await admin.query(`INSERT INTO fg_servicio(codigo, nombre, familia, categoria_id, tipo_flujo, tipo_certificado_clave, modalidad)
        VALUES ('LAB-GLP', 'CERTIFICACION', 'GLP', $1, 'CERTIFICACION', 'GLP_ANUAL', 'ANUAL') RETURNING id`, [categoria.id]);
    await admin.query(`INSERT INTO fg_tarifa(planta_key, codigo, familia, nombre, tipo_certificado_clave, modalidad, precio, servicio_id, producto_facturacion_id)
        VALUES ('98', 'LAB-GLP', 'GLP', 'PRUEBA', 'GLP_ANUAL', 'ANUAL', 90, $1, $2)`, [servicio.id, producto.id]);

    const express = require('express');
    const app = express();
    app.use(express.json());
    app.use('/api', require('../routes/faregas.routes'));
    const servidor = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
    t.after(async () => { await new Promise((ok) => servidor.close(ok)); await db.end(); await admin.end(); });
    const sesion = async (username, perfil_id) => {
        const session_jti = randomUUID();
        await db.query(`INSERT INTO fg_usuario_sesion (usuario_username, session_jti, planta_key, access_expires_utc)
            VALUES ($1, $2, '98', now() + interval '2 days')`, [username, session_jti]);
        return jwt.sign({ username, perfil_id, planta_key: '98', session_jti, faregas_flow: 'authenticated' }, 'laboratorio', { expiresIn: '1h' });
    };
    const tokens = { operador: await sesion('f_operador', 'OPERADOR'), sistemas: await sesion('f_sistemas', 'SISTEMAS') };
    const pedir = async (quien, metodo, ruta, body) => {
        const r = await fetch(`http://127.0.0.1:${servidor.address().port}/api/certificados${ruta}`, {
            method: metodo, headers: { authorization: `Bearer ${tokens[quien]}`, 'content-type': 'application/json' },
            body: body && JSON.stringify(body)
        });
        return { status: r.status, body: await r.json() };
    };
    const bien = (r) => { assert.ok(r.status < 300, JSON.stringify(r)); return r.body.data; };
    const mal = (r, status, codigo) => assert.deepEqual([r.status, r.body.codigo], [status, codigo], JSON.stringify(r));

    const crear = async (tipo = 'GLP_ANUAL') => {
        const { id } = await uno(`INSERT INTO fg_certificado(tipo_certificado_clave, planta_key, estado, usuario_creacion, tarifa_codigo,
            precio_certificado, producto_facturacion_certificado_id) VALUES ($2, '98', 'BORRADOR', 'f_operador', 'LAB-GLP', 90, $1) RETURNING id`, [producto.id, tipo]);
        await db.query("INSERT INTO fg_certificado_vehiculo(certificado_id, placa) VALUES ($1, 'ABC123')", [id]);
        return Number(id);
    };
    const efectivo = [{ tipo: 'efectivo', importe: 90 }];
    const yape = [{ tipo: 'tarjeta', importe: 90, tarjetaKey: 'yape', nroOperacion: '123456' }];
    const cobrar = (id, pagos = efectivo, extra = {}) => pedir('operador', 'POST', `/borradores/${id}/pagos/confirmar`, { importeTotal: 90,
        condicionPago: 'CONTADO', tipoComprobante: 'BOLETA', pagos, recepcionConfirmada: true, idempotencia: randomUUID(), pagosConfirmadosIds: [], ...extra });
    const cupo = async (id) => bien(await pedir('operador', 'GET', `/borradores/${id}/cupo-correlativo`));
    const facturar = async (id) => {
        bien(await pedir('operador', 'PUT', `/borradores/${id}/facturacion`, { tipoComprobante: 'BOLETA', tipoDocumentoCliente: 'DNI',
            nroDocumento: '44556677', nombreRazonSocial: 'CLIENTE LABORATORIO', direccion: 'LIMA', condicionPago: 'CONTADO' }));
        return pedir('operador', 'POST', `/borradores/${id}/facturacion/emitir`);
    };
    const emitir = (id) => pedir('operador', 'POST', `/borradores/${id}/emitir`);
    const numero = async (id) => (await uno('SELECT numero_certificado AS n FROM fg_certificado WHERE id = $1', [id])).n;
    const recibir = async (rangoInicio, rangoFin, extra = {}) => {
        const datos = conHojas({ plantaKey: '98', tipoCertificado: 'GLP_ANUAL',
        rangoInicio, rangoFin, fechaRecepcion: '2026-11-16', responsable: 'DAJHANA ALVAREZ', idempotencia: randomUUID(), ...extra });
        await abastecerCorrelativos(db, datos, 'f_sistemas');
        return pedir('sistemas', 'POST', '/correlativos-sede', datos);
    };
    const saldo = async () => Number((await uno("SELECT COALESCE(MAX(saldo), 0) AS s FROM fg_correlativo_saldo WHERE planta_key = '98' AND serie = '41' AND recurso = 'CORRELATIVO'")).s);

    // Sede con el rango mixto que ya usa hoy.
    const c = await admin.connect();
    await c.query(`SET session_replication_role = replica; INSERT INTO fg_correlativo_certificado_sede(planta_key, rango_inicio, rango_fin, numero_actual, estado)
        VALUES ('98', 60001, 60040, 60000, 'ACTIVO'); SET session_replication_role = origin`);
    c.release();

    await t.test('antes de activar, el flujo completo funciona igual que hoy', async () => {
        const id = await crear();
        assert.deepEqual(await cupo(id), { controlado: false });
        bien(await cobrar(id));
        bien(await facturar(id));
        bien(await emitir(id));
        assert.equal(await numero(id), 'DG-41-060001');
        assert.equal((await uno('SELECT COUNT(*)::int n FROM fg_correlativo_movimiento')).n, 0);
    });

    await t.test('permisos: sin autorización no se ajusta ni activa, y una sede ajena se rechaza', async () => {
        const activar = () => pedir('sistemas', 'POST', '/correlativos-sede/sedes/98/activar', { motivo: 'Prueba' });
        assert.equal((await activar()).status, 403);
        assert.equal((await pedir('sistemas', 'POST', '/correlativos-sede/ajustes', { plantaKey: '98' })).status, 403);
        assert.equal((await pedir('operador', 'GET', '/correlativos-sede/disponibilidad')).status, 403);
        await admin.query(`INSERT INTO fg_perfil_permiso(perfil_clave, permiso_clave) VALUES
            ('SISTEMAS', 'FAREGAS_CORRELATIVOS_AJUSTAR'), ('SISTEMAS', 'FAREGAS_CORRELATIVOS_COMPENSAR'), ('SISTEMAS', 'FAREGAS_CORRELATIVOS_ACTIVAR')`);
        mal(await pedir('sistemas', 'GET', '/correlativos-sede/movimientos?plantaKey=99'), 403, 'PLANTA_NO_AUTORIZADA');
        mal(await recibir(1, 5, { plantaKey: '99' }), 403, 'PLANTA_NO_AUTORIZADA');
        mal(await pedir('sistemas', 'POST', '/correlativos-sede/sedes/99/activar', { motivo: 'x' }), 403, 'PLANTA_NO_AUTORIZADA');
        // Simplificación 2026-12-18: la primera recepción por tipo activa la sede; el botón de activar ya no existe.
        const recepcion = await recibir(70521, 70522, { hojas: 2, stickers: 2 });
        assert.deepEqual([recepcion.status, recepcion.body.data.activada], [201, true]);
        assert.equal((await uno("SELECT COUNT(*)::int n FROM fg_correlativo_certificado_sede WHERE planta_key = '98' AND codigo_dg IS NULL AND estado = 'ACTIVO'")).n, 1,
            'conserva el mixto para los tipos sin rango propio');
        mal(await activar(), 409, 'SEDE_YA_ACTIVADA');
    });

    await t.test('con la sede activada: el cobro reserva, la factura no consume y la emisión entrega el número', async () => {
        const id = await crear();
        assert.deepEqual([(await cupo(id)).controlado, (await cupo(id)).disponibles], [true, 2]);
        bien(await cobrar(id));
        const tras = await cupo(id);
        assert.deepEqual([tras.reserva, tras.disponibles], ['ACTIVA', 1]);
        // Mientras NubeFact responde, la sede no queda retenida por el cupo.
        alEnviar = async () => {
            const { rows } = await admin.query("SELECT pg_try_advisory_lock(hashtext('corr_sede|98')) AS libre");
            assert.equal(rows[0].libre, true);
            await admin.query('SELECT pg_advisory_unlock_all()');
        };
        bien(await facturar(id));
        alEnviar = null;
        assert.equal(await saldo(), 2);
        bien(await emitir(id));
        assert.equal(await numero(id), 'DG-41-070521');
        assert.equal(await saldo(), 1);
    });

    await t.test('un comprobante incierto conserva el cupo y el reintento no lo duplica', async () => {
        const id = await crear();
        bien(await cobrar(id));
        fallar = true;
        assert.ok((await facturar(id)).status >= 400);
        fallar = false;
        assert.equal((await cupo(id)).reserva, 'ACTIVA');
        assert.ok((await emitir(id)).status >= 400);
        assert.equal(await numero(id), null);
        await admin.query("UPDATE fg_facturacion SET fecha_ultimo_intento = now() - interval '1 hour' WHERE certificado_id = $1", [id]);
        bien(await pedir('operador', 'POST', `/borradores/${id}/facturacion/emitir`));
        const r = await Promise.all([emitir(id), emitir(id)]);
        assert.equal(r.filter((x) => x.status === 200).length, 1, JSON.stringify(r));
        assert.equal(await numero(id), 'DG-41-070522');
        assert.equal(await saldo(), 0);
    });

    await t.test('sin stock: el efectivo se rechaza completo; el dinero externo confirmado queda registrado y pendiente', async () => {
        const id = await crear();
        assert.deepEqual((await cupo(id)).faltantes, ['CORRELATIVO']);
        const rechazo = await cobrar(id, efectivo, { registrarSinCupo: true });
        mal(rechazo, 409, 'CUPO_NO_DISPONIBLE');
        assert.equal(rechazo.body.detalles.permiteRegistrarSinCupo, false);
        assert.equal((await uno('SELECT COUNT(*)::int n FROM fg_orden_pago WHERE certificado_id = $1', [id])).n, 0);
        const externo = await cobrar(id, yape);
        mal(externo, 409, 'CUPO_NO_DISPONIBLE');
        assert.equal(externo.body.detalles.permiteRegistrarSinCupo, true);
        const idempotencia = randomUUID();
        bien(await cobrar(id, yape, { registrarSinCupo: true, idempotencia }));
        bien(await cobrar(id, yape, { registrarSinCupo: true, idempotencia }));
        assert.equal((await uno('SELECT COUNT(*)::int n FROM fg_pago p JOIN fg_orden_pago o ON o.id = p.orden_pago_id WHERE o.certificado_id = $1', [id])).n, 1);
        assert.equal((await cupo(id)).reserva, 'PENDIENTE');
        const enviadosAntes = enviados.length;
        const guardar = await pedir('operador', 'PUT', `/borradores/${id}/facturacion`, { tipoComprobante: 'BOLETA', tipoDocumentoCliente: 'DNI',
            nroDocumento: '44556677', nombreRazonSocial: 'CLIENTE LABORATORIO', direccion: 'LIMA', condicionPago: 'CONTADO' });
        assert.equal(guardar.status, 409, JSON.stringify(guardar));
        assert.equal(enviados.length, enviadosAntes, 'no se envió ningún comprobante');
        assert.equal(bien(await recibir(70601, 70640)).atendidas, 1);
        bien(await facturar(id));
        bien(await emitir(id));
        assert.equal(await numero(id), 'DG-41-070601');
    });

    await t.test('revertir el cobro o anular el borrador devuelve el cupo', async () => {
        const id = await crear();
        bien(await cobrar(id));
        const { id: pago } = await uno('SELECT p.id FROM fg_pago p JOIN fg_orden_pago o ON o.id = p.orden_pago_id WHERE o.certificado_id = $1', [id]);
        const antes = (await cupo(id)).disponibles;
        bien(await pedir('operador', 'POST', `/borradores/${id}/pagos/${pago}/revertir`, { motivo: 'Cobro registrado por error', confirmado: true }));
        assert.deepEqual([(await cupo(id)).reserva, (await cupo(id)).disponibles], [null, antes + 1]);
        const otro = await crear();
        bien(await cobrar(otro));
        const anulado = await pedir('operador', 'PATCH', `/borradores/${otro}/anular`, {});
        // Con dinero sin devolver el cupo no se libera, se haya podido anular o no.
        assert.equal((await uno('SELECT estado FROM fg_correlativo_reserva WHERE certificado_id = $1', [otro])).estado, 'ACTIVA', JSON.stringify(anulado));
    });

    await t.test('consultas, ajustes, auditoría y compensación por HTTP', async () => {
        const datos = bien(await pedir('sistemas', 'GET', '/correlativos-sede/disponibilidad?plantaKey=98'))[0];
        const glp = datos.series.find((s) => s.serie === '41');
        // Sin configuración propia, cada certificado usa una hoja (simplificación 2026-12-18).
        assert.deepEqual([datos.modo, glp.consumidos, glp.hojas.configurado, glp.hojas.porCertificado], ['POR_TIPO', 3, true, 1]);
        const ajuste = await pedir('sistemas', 'POST', '/correlativos-sede/ajustes', { plantaKey: '98', serie: '41', recurso: 'CORRELATIVO',
            tipo: 'INUTILIZACION', numeroDesde: 70640, motivo: 'Hoja dañada', idempotencia: randomUUID() });
        assert.equal(ajuste.status, 201, JSON.stringify(ajuste));
        assert.equal((await pedir('sistemas', 'POST', `/correlativos-sede/movimientos/${ajuste.body.data.id}/compensar`, { motivo: 'Error' })).status, 201);
        const kardex = bien(await pedir('sistemas', 'GET', '/correlativos-sede/movimientos?plantaKey=98&serie=41'));
        assert.ok(kardex.filas.some((m) => m.tipo === 'COMPENSACION') && kardex.filas.some((m) => m.numeroCertificado === 'DG-41-070521'));
        const eventos = bien(await pedir('sistemas', 'GET', '/correlativos-sede/eventos?plantaKey=98')).filas.map((e) => e.evento);
        for (const e of ['ALMACEN_CENTRAL_DISTRIBUCION', 'CORRELATIVO_SEDE_ACTIVADA', 'CORRELATIVO_AJUSTE_REGISTRADO']) assert.ok(eventos.includes(e), e);
        bien(await pedir('sistemas', 'GET', '/correlativos-sede/catalogo'));
        bien(await pedir('sistemas', 'GET', '/correlativos-sede/resumen?plantaKey=98'));
        bien(await pedir('sistemas', 'GET', '/correlativos-sede/recepciones?estado=VIGENTE'));
        bien(await pedir('sistemas', 'GET', '/correlativos-sede/reservas'));
    });

    await t.test('DEMO sin rangos fijados en el entorno: DG-22, DG-39 y DG-41 emiten cada uno de su rango y nada va a producción', async () => {
        assert.equal((await recibir(50001, 50002, { tipoCertificado: 'GNV_ANUAL' })).status, 201);
        assert.equal((await recibir(50001, 50002, { tipoCertificado: 'CONFORMIDAD' })).status, 201);
        for (const [tipo, esperado] of [['GNV_ANUAL', 'DG-22-0050001'], ['CONFORMIDAD', 'DG-39-050001'], ['GLP_ANUAL', 'DG-41-070602']]) {
            const id = await crear(tipo);
            bien(await cobrar(id));
            bien(await facturar(id));
            bien(await emitir(id));
            assert.equal(await numero(id), esperado);
        }
        assert.ok(enviados.length >= 6);
        for (const p of enviados) {
            assert.equal(p.enviar_automaticamente_a_la_sunat, false);
            assert.equal(p.enviar_automaticamente_al_cliente, false);
        }
        assert.deepEqual((await admin.query('SELECT DISTINCT entorno_facturador AS e FROM fg_facturacion')).rows, [{ e: 'DEMO' }]);
    });
    await t.test('DEMO como en AWS: sede nunca activada, mixto cerrado y recepción por tipo vigente emite sin 409; sin rangos explica la causa', async () => {
        // Estado observado en AWS: la sede siguió en el modo anterior (sin fila de configuración), su rango mixto se cerró con
        // "Eliminar recepción" y luego se registraron recepciones por tipo. Antes, el DEMO buscaba solo el mixto y respondía 409.
        await admin.query(`
            INSERT INTO fg_planta (key, nombre, empresa_key) VALUES ('97', 'SEDE AWS', 'FAREGAS'), ('96', 'SEDE VACIA', 'FAREGAS') ON CONFLICT DO NOTHING;
            INSERT INTO fg_serie_comprobante (planta_key, tipo_comprobante, serie, es_predeterminada, proveedor_emision, entorno_emision, empresa_key)
                VALUES ('97', 'BOLETA', 'BBB7', TRUE, 'NUBEFACT', 'DEMO', 'FAREGAS'), ('96', 'BOLETA', 'BBB6', TRUE, 'NUBEFACT', 'DEMO', 'FAREGAS') ON CONFLICT DO NOTHING;
            INSERT INTO fg_usuario_planta (usuario_username, plantas_key) VALUES ('f_operador', '97'), ('f_sistemas', '97'), ('f_operador', '96') ON CONFLICT DO NOTHING;
            INSERT INTO fg_perfil_planta (perfil_clave, planta_key) VALUES ('OPERADOR', '97'), ('SISTEMAS', '97'), ('OPERADOR', '96') ON CONFLICT DO NOTHING;
            INSERT INTO fg_tarifa(planta_key, codigo, familia, nombre, tipo_certificado_clave, modalidad, precio, servicio_id, producto_facturacion_id)
                SELECT p, codigo, familia, nombre, tipo_certificado_clave, modalidad, precio, servicio_id, producto_facturacion_id
                FROM fg_tarifa, unnest(ARRAY['97', '96']) p WHERE planta_key = '98' AND codigo = 'LAB-GLP';
            SET session_replication_role = replica;
            INSERT INTO fg_correlativo_certificado_sede(planta_key, rango_inicio, rango_fin, numero_actual, estado, fecha_cierre) VALUES ('97', 90001, 90040, 90010, 'CERRADO', now());
            SET session_replication_role = origin;`);
        const recepcion = bien(await recibir(91001, 91010, { plantaKey: '97' }));
        await admin.query("DELETE FROM fg_correlativo_sede_config WHERE planta_key = '97'");
        assert.equal(recepcion.activada, true);
        const crearEn = async (planta) => {
            const { id } = await uno(`INSERT INTO fg_certificado(tipo_certificado_clave, planta_key, estado, usuario_creacion, tarifa_codigo,
                precio_certificado, producto_facturacion_certificado_id) SELECT 'GLP_ANUAL', $1::varchar, 'BORRADOR', 'f_operador', 'LAB-GLP', 90,
                producto_facturacion_id FROM fg_tarifa WHERE planta_key = $1::varchar AND codigo = 'LAB-GLP' RETURNING id`, [planta]);
            await db.query("INSERT INTO fg_certificado_vehiculo(certificado_id, placa) VALUES ($1, 'ABC123')", [id]);
            return Number(id);
        };
        const id = await crearEn('97');
        bien(await cobrar(id));
        bien(await facturar(id));
        bien(await emitir(id));
        assert.equal(await numero(id), 'DG-41-091001');
        assert.equal((await uno("SELECT modo FROM fg_correlativo_sede_config WHERE planta_key = '97'")).modo, 'POR_TIPO', 'se activó sola al emitir');

        // Sin ningún rango, el rechazo dice la causa real en vez del genérico FACTURACION_VALIDACION.
        const vacia = await crearEn('96');
        bien(await cobrar(vacia));
        const r = await pedir('operador', 'PUT', `/borradores/${vacia}/facturacion`, { tipoComprobante: 'BOLETA', tipoDocumentoCliente: 'DNI',
            nroDocumento: '44556677', nombreRazonSocial: 'CLIENTE LABORATORIO', direccion: 'LIMA', condicionPago: 'CONTADO' });
        assert.equal(r.status, 409, JSON.stringify(r));
        assert.equal(r.body.codigo, 'RANGO_DEMO_NO_DISPONIBLE', JSON.stringify(r));
        assert.match(r.body.message || r.body.mensaje || '', /rango de certificados/i);
        assert.equal(await numero(vacia), null);
    });
});

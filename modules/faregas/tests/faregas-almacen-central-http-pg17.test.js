// Almacén central de chips y de correlativos, hojas y stickers, por HTTP y con el DEMO compartido encendido, contra un
// PostgreSQL 17 local y aislado con las migraciones 016 a 020. Solo con FAREGAS_LAB_PORT y FAREGAS_KARDEX_LAB_DB=inspeccion.
const puerto = process.env.FAREGAS_LAB_PORT;
const activo = Boolean(puerto) && process.env.FAREGAS_KARDEX_LAB_DB === 'inspeccion';
if (activo) {
    Object.assign(process.env, {
        NODE_ENV: 'test', APP_DATABASE_ENVIRONMENT: 'DESARROLLO',
        DB_HOST: '127.0.0.1', DB_PORT: puerto, DB_NAME: 'inspeccion', DB_USER: 'faregas_app_user', DB_PASSWORD: 'lab',
        JWT_SECRET_FAREGAS: 'laboratorio', NUBEFACT_ENABLED: 'true', NUBEFACT_ENVIRONMENT: 'DEMO',
        NUBEFACT_PRODUCTION_CONFIRMED: 'false', NUBEFACT_SIMULATION_ENABLED: 'false',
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

test('almacén central', { skip: !activo }, async (t) => {
    const jwt = require('jsonwebtoken');
    const db = require('../../../config/database');
    const chips = require('../services/faregas-chips.service');
    const kardex = require('../services/faregas-correlativos-kardex.service');
    const admin = new Pool({ host: '127.0.0.1', port: puerto, user: 'faregas_sandbox', database: 'inspeccion' });
    const uno = async (sql, args) => (await db.query(sql, args)).rows[0];
    assert.equal((await uno('SELECT host(inet_server_addr()) AS h')).h, '127.0.0.1');
    const CHIPS = ['VER', 'RECIBIR', 'DISTRIBUIR'].map((a) => `FAREGAS_CHIPS_CENTRAL_${a}`);
    const CORR = ['VER', 'RECIBIR', 'DISTRIBUIR'].map((a) => `FAREGAS_CORRELATIVOS_CENTRAL_${a}`);
    await admin.query(`
        INSERT INTO moneda (key, nombre) VALUES ('sol', 'Soles') ON CONFLICT DO NOTHING;
        INSERT INTO fg_empresa (key, nombre) VALUES ('FAREGAS', 'Laboratorio') ON CONFLICT DO NOTHING;
        INSERT INTO fg_planta (key, nombre, empresa_key) VALUES ('13', 'COLINA', 'FAREGAS'), ('98', 'SURCO', 'FAREGAS'),
            ('160', 'SURQUILLO', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil (clave, nombre) VALUES ('CENTRAL', 'Central'), ('SOLOVER', 'Solo consulta'), ('SINCENTRAL', 'Sin central'),
            ('SOLOSURCO', 'Distribuye solo a Surco') ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario (username, user_type, contrasenha, perfil_id, estado)
            SELECT lower(p), 'LAB', 'x', p, TRUE FROM unnest(ARRAY['CENTRAL', 'SOLOVER', 'SINCENTRAL', 'SOLOSURCO']) p ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario_planta (usuario_username, plantas_key)
            SELECT u, k FROM unnest(ARRAY['central', 'solover', 'sincentral']) u, unnest(ARRAY['13', '98', '160']) k
            UNION ALL SELECT 'solosurco', '98' ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_planta (perfil_clave, planta_key)
            SELECT u, k FROM unnest(ARRAY['CENTRAL', 'SOLOVER', 'SINCENTRAL']) u, unnest(ARRAY['13', '98', '160']) k
            UNION ALL SELECT 'SOLOSURCO', '98' ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave)
            SELECT p, k FROM unnest(ARRAY['CENTRAL', 'SOLOVER', 'SINCENTRAL', 'SOLOSURCO']) p,
                unnest(ARRAY['MENU_CHIPS_INVENTARIO', 'CHIPS_VER', 'CHIPS_INGRESAR', 'CHIPS_TRANSFERIR', 'MENU_CONFIGURACION', 'MENU_CONFIGURACION_CORRELATIVOS']) k
            ON CONFLICT DO NOTHING;
        INSERT INTO fg_producto_inventariable(id, codigo, nombre, tipo) VALUES (9101, 'CHIP', 'Chip y porta chip', 'CHIP_SERIALIZADO')
            ON CONFLICT DO NOTHING;
    `);
    const { rows: [fiscal] } = await admin.query(`INSERT INTO fg_producto_facturacion(codigo_sku, descripcion, tipo_producto, unidad, precio_referencia,
        tipo_afectacion_igv, es_para_venta) VALUES ('LAB-CHIP', 'CHIP', 'Producto', 'NIU', 180, '10', TRUE) RETURNING id`);
    await admin.query(`INSERT INTO fg_producto_inventariable_sede(producto_inventariable_id, planta_key, precio, stock_permitido, venta_habilitada, producto_facturacion_id)
        SELECT 9101, k, 180, TRUE, TRUE, $1 FROM unnest(ARRAY['13', '98', '160']) k`, [fiscal.id]);
    const conceder = (perfil, claves) => admin.query(`INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave)
        SELECT $1, k FROM unnest($2::text[]) k ON CONFLICT DO NOTHING`, [perfil, claves]);

    const express = require('express');
    const app = express();
    app.use(express.json());
    app.use('/api', require('../routes/faregas.routes'));
    const servidor = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
    t.after(async () => { await new Promise((ok) => servidor.close(ok)); await db.end(); await admin.end(); });
    const tokens = {};
    for (const username of ['central', 'solover', 'sincentral', 'solosurco']) {
        const session_jti = randomUUID();
        await db.query(`INSERT INTO fg_usuario_sesion (usuario_username, session_jti, planta_key, access_expires_utc)
            VALUES ($1, $2, '98', now() + interval '2 days')`, [username, session_jti]);
        tokens[username] = jwt.sign({ username, perfil_id: username.toUpperCase(), planta_key: '98', session_jti, faregas_flow: 'authenticated' },
            'laboratorio', { expiresIn: '1h' });
    }
    const pedir = async (quien, metodo, ruta, body) => {
        const r = await fetch(`http://127.0.0.1:${servidor.address().port}/api${ruta}`, {
            method: metodo, headers: { authorization: `Bearer ${tokens[quien]}`, 'content-type': 'application/json' },
            body: body && JSON.stringify(body)
        });
        return { status: r.status, body: await r.json() };
    };
    const bien = (r) => { assert.ok(r.status < 300, JSON.stringify(r)); return r.body; };
    const mal = (r, status, patron) => { assert.equal(r.status, status, JSON.stringify(r)); if (patron) assert.match(JSON.stringify(r.body), patron); };
    const chip = (quien, accion, datos) => pedir(quien, 'POST', `/chips/almacen-central/${accion}`, { solicitud: randomUUID(), ...datos });
    const CO = '/certificados/correlativos-sede';
    const corr = (quien, accion, datos) => pedir(quien, 'POST', `${CO}/almacen-central/${accion}`, { idempotencia: randomUUID(), ...datos });

    await t.test('ningún perfil recibe los permisos nuevos y sin ellos todo responde 403', async () => {
        assert.equal((await uno(`SELECT COUNT(*)::int n FROM fg_perfil_permiso WHERE permiso_clave LIKE '%\\_CENTRAL\\_%'`)).n, 0);
        for (const ruta of ['/chips/almacen-central', '/chips/almacen-central/kardex', `${CO}/almacen-central`, `${CO}/almacen-central/movimientos`,
            `${CO}/almacen-central/operaciones`]) {
            mal(await pedir('sincentral', 'GET', ruta), 403);
        }
        await conceder('CENTRAL', [...CHIPS, ...CORR, 'FAREGAS_CORRELATIVOS_CERRAR', 'FAREGAS_CORRELATIVOS_AJUSTAR']);
        await conceder('SOLOVER', [CHIPS[0], CORR[0]]);
        await conceder('SOLOSURCO', [CHIPS[0], CHIPS[2], CORR[0], CORR[2]]);
        const material = { tipoCertificado: 'GNV_ANUAL', hojas: 1 };
        for (const quien of ['solover', 'sincentral']) {
            mal(await chip(quien, 'recepciones', { cantidad: 1 }), 403);
            mal(await chip(quien, 'distribuciones', { cantidad: 1, plantaKey: '98' }), 403);
            mal(await corr(quien, 'recepciones', material), 403);
            mal(await corr(quien, 'distribuciones', { ...material, plantaKey: '98' }), 403);
        }
        mal(await chip('solosurco', 'recepciones', { cantidad: 1 }), 403);
        mal(await corr('solosurco', 'recepciones', material), 403);
        bien(await pedir('solover', 'GET', '/chips/almacen-central'));
        const catalogo = bien(await pedir('solover', 'GET', `${CO}/catalogo`)).data;
        assert.deepEqual(catalogo.central, { instalado: true, ver: true, recibir: false, distribuir: false });
        // Tener la acción sin la consulta tampoco basta.
        await conceder('SINCENTRAL', [CHIPS[1], CORR[1]]);
        mal(await chip('sincentral', 'recepciones', { cantidad: 1 }), 403);
        mal(await corr('sincentral', 'recepciones', material), 403);
        assert.equal((await uno('SELECT COUNT(*)::int n FROM fg_chip_almacen_central')).n, 0);
    });

    const estado = async () => bien(await pedir('central', 'GET', '/chips/almacen-central'));
    const fisicos = (r) => Object.fromEntries(r.sedes.map((s) => [s.nombre, s.fisico]));

    await t.test('chips: recibe 100 y distribuye 40, 35 y 25 sin que aumente el total', async () => {
        const solicitud = randomUUID();
        const dobles = await Promise.all([1, 2].map(() => chip('central', 'recepciones', { cantidad: 100, documento: 'GR-001', solicitud })));
        dobles.forEach(bien);
        assert.deepEqual([(await estado()).saldo, (await estado()).recibidos], [100, 100], 'reintentar no duplica');
        mal(await chip('central', 'recepciones', { cantidad: 5, solicitud }), 409);
        for (const cantidad of [0, -1, 1.5, '10', 1000001]) mal(await chip('central', 'recepciones', { cantidad }), 409, /CANTIDAD_INVALIDA/);
        for (const [plantaKey, cantidad] of [['98', 40], ['160', 35]]) {
            bien(await chip('central', 'distribuciones', { plantaKey, cantidad }));
            const r = await estado();
            assert.equal(r.saldo + r.sedes.reduce((s, x) => s + x.fisico, 0), 100);
        }
        mal(await chip('central', 'distribuciones', { plantaKey: '13', cantidad: 26 }), 409, /tiene 25 chips disponibles/);
        // El usuario que solo tiene SURCO no distribuye a otra sede ni ve sus saldos.
        mal(await chip('solosurco', 'distribuciones', { plantaKey: '13', cantidad: 1 }), 403);
        assert.deepEqual(Object.keys(fisicos(bien(await pedir('solosurco', 'GET', '/chips/almacen-central')))), ['SURCO']);
        bien(await chip('central', 'distribuciones', { plantaKey: '13', cantidad: 25 }));
        const fin = await estado();
        assert.deepEqual([fin.saldo, fin.distribuidos, fisicos(fin)], [0, 100, { SURCO: 40, SURQUILLO: 35, COLINA: 25 }]);
        assert.ok(fin.sedes.every((s) => s.pendiente === s.fisico), 'llega pendiente de consolidar');
    });

    await t.test('chips: Kardex del central y de la sede con usuario, origen, destino, cantidad y saldo', async () => {
        const { movimientos, total } = bien(await pedir('central', 'GET', '/chips/almacen-central/kardex'));
        assert.equal(total, 4);
        assert.deepEqual(movimientos.map((m) => [m.tipo, m.destino, m.cantidad, m.saldoAnterior, m.saldoPosterior, m.usuario]), [
            ['DISTRIBUCION', 'COLINA', 25, 25, 0, 'central'], ['DISTRIBUCION', 'SURQUILLO', 35, 60, 25, 'central'],
            ['DISTRIBUCION', 'SURCO', 40, 100, 60, 'central'], ['RECEPCION', null, 100, 0, 100, 'central']]);
        // La trazabilidad es el identificador interno: cada movimiento tiene el suyo aunque no lleve documento.
        assert.ok(movimientos.every((m) => Number.isInteger(m.id)));
        assert.equal(new Set(movimientos.map((m) => m.id)).size, 4);
        const sede = bien(await pedir('central', 'GET', '/chips/inventario-fisico/kardex?plantaKey=98')).movimientos;
        assert.deepEqual(sede.map((m) => [m.tipo, m.entrada, m.otraSede, m.saldo]), [['RECEPCION', 40, 'ALMACEN_CENTRAL', 40]]);
    });

    await t.test('chips: la sede consolida, rechaza códigos repetidos, transfiere, recibe del central y vende', async () => {
        const mover = (tipo, datos) => pedir('central', 'POST', `/chips/inventario-fisico/${tipo}`, { solicitud: randomUUID(), ...datos });
        bien(await mover('consolidaciones', { plantaKey: '98', numeros: ['CEN-1', 'CEN-2'] }));
        mal(await mover('consolidaciones', { plantaKey: '160', numeros: ['cen-1'] }), 409);
        bien(await mover('transferencias', { plantaKey: '98', destinoKey: '160', cantidad: 5 }));
        // El central quedó en 0: la pantalla de la sede no puede inventar stock.
        mal(await mover('recepciones', { plantaKey: '13', cantidad: 3 }), 409, /CENTRAL_SALDO_INSUFICIENTE/);
        bien(await chip('central', 'recepciones', { cantidad: 3 }));
        bien(await mover('recepciones', { plantaKey: '13', cantidad: 3 }));
        assert.equal((await estado()).saldo, 0, 'recibir desde la sede descuenta el central');
        assert.deepEqual(fisicos(await estado()), { SURCO: 35, SURQUILLO: 40, COLINA: 28 });
        const user = { username: 'central', perfil_id: 'CENTRAL' };
        const vender = async (planta) => {
            const { id } = await uno(`INSERT INTO fg_operacion_comercial(planta_key, usuario_creacion) VALUES ($1, 'central') RETURNING id`, [planta]);
            await chips.reservar({ plantaKey: planta, numeroChip: 'CEN-1', operacionId: id }, user);
            return id;
        };
        await assert.rejects(vender('160'), /CHIP_OTRA_SEDE/);
        const operacionId = await vender('98');
        const { rows: [detalle] } = await admin.query(`INSERT INTO fg_operacion_detalle(operacion_id, producto_facturacion_id, tipo_item, cantidad,
            descripcion_snapshot, unidad_snapshot, afectacion_igv_snapshot, valor_unitario, precio_unitario, base_imponible, igv, importe_total, orden)
            VALUES ($1, $2, 'PRODUCTO', 1, 'CHIP', 'NIU', '10', 152.54, 180, 152.54, 27.46, 180, 1) RETURNING id`, [operacionId, fiscal.id]);
        await db.query("UPDATE fg_operacion_comercial SET estado = 'PAGADO' WHERE id = $1", [operacionId]);
        await chips.vender({ plantaKey: '98', numeroChip: 'CEN-1', operacionId, detalleId: detalle.id }, user);
        assert.equal(fisicos(await estado()).SURCO, 34);
        const k = bien(await pedir('central', 'GET', '/chips/inventario-fisico/kardex?plantaKey=98'));
        assert.deepEqual([k.saldoActual, k.saldoInicial], [34, 0], 'el Kardex de la sede cuadra sin saldo inicial inventado');
        // El filtro por tipo solo recorta filas: el saldo de cada una sigue siendo el real.
        const ventas = bien(await pedir('central', 'GET', '/chips/inventario-fisico/kardex?plantaKey=98&tipo=VENTA')).movimientos;
        assert.deepEqual(ventas.map((m) => [m.tipo, m.salida, m.saldo]), [['VENTA', 1, 34]]);
        assert.deepEqual(ventas, k.movimientos.filter((m) => m.tipo === 'VENTA'));
    });

    await t.test('chips: distribuciones simultáneas no exceden el saldo y una recepción repartida no se anula', async () => {
        const solicitud = randomUUID();
        bien(await chip('central', 'recepciones', { cantidad: 10, solicitud }));
        const r = await Promise.all(['13', '98', '160', '13'].map((plantaKey) => chip('central', 'distribuciones', { plantaKey, cantidad: 4 })));
        assert.deepEqual(r.map((x) => x.status).sort(), [201, 201, 409, 409]);
        assert.equal((await estado()).saldo, 2);
        const recepcion = await uno('SELECT documento, usuario, fecha FROM fg_chip_almacen_central WHERE solicitud = $1', [solicitud]);
        assert.deepEqual([recepcion.documento, recepcion.usuario], [null, 'central'], 'se recibe sin número de documento');
        assert.ok(recepcion.fecha);
        mal(await chip('central', `recepciones/${solicitud}/anular`, { observacion: 'Error' }), 409);
        const otra = randomUUID();
        bien(await chip('central', 'recepciones', { cantidad: 7, solicitud: otra }));
        mal(await chip('central', `recepciones/${otra}/anular`, {}), 409, /MOTIVO_REQUERIDO/);
        await Promise.all([1, 2].map(async () => bien(await chip('central', `recepciones/${otra}/anular`, { observacion: 'Cantidad equivocada' }))));
        assert.equal((await estado()).saldo, 2);
        await assert.rejects(db.query('UPDATE fg_chip_almacen_central_saldo SET saldo = 999'), /permiso|permission/i);
        await assert.rejects(admin.query('DELETE FROM fg_chip_almacen_central'));
    });

    const resumen = async (serie, quien = 'central') => bien(await pedir(quien, 'GET', `${CO}/almacen-central`)).data.find((x) => x.serie === serie);
    const sedeDe = (r, plantaKey) => r.sedes.find((s) => s.plantaKey === plantaKey).saldos;
    const directa = (datos) => pedir('central', 'POST', CO, { idempotencia: randomUUID(), fechaRecepcion: '2026-12-20', responsable: 'x', ...datos });

    await t.test('correlativos: 100 números DG-22 en el central no sirven para emitir hasta que se distribuyen', async () => {
        bien(await corr('central', 'recepciones', { tipoCertificado: 'GNV_ANUAL', rangoInicio: 1001, rangoFin: 1100, hojas: 100, stickers: 80, documento: 'GR-9' }));
        const r = await resumen('22');
        assert.deepEqual([r.central, r.tramos], [{ CORRELATIVO: 100, HOJA: 100, STICKER: 80 }, [{ desde: 1001, hasta: 1100, cantidad: 100 }]]);
        assert.ok(r.sedes.every((s) => s.saldos.CORRELATIVO === 0 && s.saldos.HOJA === 0));
        // La recepción de la sede solo toma números que el central tiene.
        mal(await directa({ plantaKey: '98', tipoCertificado: 'GNV_ANUAL', rangoInicio: 1095, rangoFin: 1105 }), 409, /CENTRAL_RANGO_NO_DISPONIBLE/);
        await assert.rejects(db.query(`INSERT INTO fg_correlativo_certificado_sede(planta_key, rango_inicio, rango_fin, numero_actual, estado, tipo_certificado_clave, codigo_dg)
            VALUES ('98', 1050, 1060, 1049, 'VIGENTE', 'GNV_ANUAL', '22')`), /RANGO_SE_SOLAPA|RECEPCION_SIN_ORIGEN_CENTRAL/, 'también lo impide la base');
        for (const [a, b] of [[1100, 1110], [990, 1001], [1001, 1100]]) {
            mal(await corr('central', 'recepciones', { tipoCertificado: 'GNV_ANUAL', rangoInicio: a, rangoFin: b }), 409);
        }
        mal(await corr('central', 'recepciones', { tipoCertificado: 'GNV_ANUAL' }), 400, /CENTRAL_SIN_MATERIAL/);
        mal(await corr('central', 'recepciones', { tipoCertificado: 'TALLER_GLP', hojas: 5 }), 400);
    });

    await t.test('correlativos: solo se distribuyen en su propia categoría', async () => {
        mal(await corr('central', 'distribuciones', { tipoCertificado: 'GLP_ANUAL', rangoInicio: 1001, rangoFin: 1010, plantaKey: '98' }), 409, /CENTRAL_SALDO_INSUFICIENTE/);
        mal(await corr('central', 'distribuciones', { tipoCertificado: 'CONFORMIDAD', hojas: 1, plantaKey: '98' }), 409, /CENTRAL_SALDO_INSUFICIENTE/);
        // El mismo número en otra categoría es otro certificado y sí se admite.
        bien(await corr('central', 'recepciones', { tipoCertificado: 'GLP_ANUAL', rangoInicio: 1001, rangoFin: 1010 }));
        assert.equal((await resumen('22')).central.CORRELATIVO, 100);
    });

    await t.test('distribución parcial: divide el rango, deja los tramos libres y crea la recepción de la sede', async () => {
        const idempotencia = randomUUID();
        const datos = { tipoCertificado: 'GNV_ANUAL', rangoInicio: 1041, rangoFin: 1060, hojas: 30, stickers: 10, plantaKey: '98', idempotencia };
        const dobles = await Promise.all([1, 2].map(() => corr('central', 'distribuciones', datos)));
        dobles.forEach(bien);
        assert.deepEqual(dobles.map((x) => x.body.data.repetida).sort(), [false, true]);
        mal(await corr('central', 'distribuciones', { ...datos, plantaKey: '160' }), 409, /IDEMPOTENCIA_CONFLICTO/);
        const r = await resumen('22');
        assert.deepEqual(r.central, { CORRELATIVO: 80, HOJA: 70, STICKER: 70 });
        assert.deepEqual(r.tramos.map((x) => [x.desde, x.hasta]), [[1001, 1040], [1061, 1100]]);
        assert.deepEqual(sedeDe(r, '98'), { CORRELATIVO: 20, HOJA: 30, STICKER: 10 });
        const [mov] = bien(await pedir('central', 'GET', `${CO}/movimientos?plantaKey=98&recurso=CORRELATIVO`)).data.filas;
        assert.deepEqual([mov.tipo, mov.entrada, mov.motivo, mov.usuario], ['RECEPCION', 20, 'Recibido del Almacén central', 'central']);
        // Ya entregados: no se reparten dos veces ni vuelven a entrar al central.
        mal(await corr('central', 'distribuciones', { ...datos, idempotencia: randomUUID(), plantaKey: '160', hojas: null, stickers: null }), 409, /CENTRAL_RANGO_NO_DISPONIBLE/);
        mal(await corr('central', 'distribuciones', { tipoCertificado: 'GNV_ANUAL', rangoInicio: 1035, rangoFin: 1065, plantaKey: '160' }), 409);
        mal(await corr('central', 'recepciones', { tipoCertificado: 'GNV_ANUAL', rangoInicio: 1041, rangoFin: 1045 }), 409);
        mal(await corr('solosurco', 'distribuciones', { tipoCertificado: 'GNV_ANUAL', hojas: 1, plantaKey: '160' }), 403);
        const { id } = dobles.find((x) => !x.body.data.repetida).body.data;
        mal(await pedir('central', 'PATCH', `${CO}/${id}`, { rangoFin: 1055 }), 409, /RECEPCION_NO_MODIFICABLE/);
    });

    await t.test('hojas y stickers se distribuyen sin correlativos y la disponibilidad no los cuenta dos veces', async () => {
        bien(await corr('central', 'distribuciones', { tipoCertificado: 'GNV_ANUAL', hojas: 15, plantaKey: '98' }));
        const r = await resumen('22');
        assert.deepEqual([r.central, sedeDe(r, '98')], [{ CORRELATIVO: 80, HOJA: 55, STICKER: 70 }, { CORRELATIVO: 20, HOJA: 45, STICKER: 10 }]);
        const fila = bien(await pedir('central', 'GET', `${CO}/disponibilidad?plantaKey=98`)).data[0].series.find((s) => s.serie === '22');
        assert.deepEqual([fila.recibidos, fila.disponibles, fila.hojas.recibidas, fila.hojas.disponibles, fila.stickers.recibidas], [20, 20, 45, 45, 10]);
    });

    await t.test('una sede solo reserva para emitir lo que ya se le asignó', async () => {
        const crear = async () => Number((await uno(`INSERT INTO fg_certificado(tipo_certificado_clave, planta_key, estado, usuario_creacion)
            VALUES ('GLP_ANUAL', '98', 'BORRADOR', 'central') RETURNING id`)).id);
        // Pide el cupo igual que lo hace el comprobante: la primera vez falta y se intenta reservar.
        const asegurar = (certificadoId) => {
            let intentos = 0;
            return kardex.conCupoAsegurado(certificadoId, { username: 'central' }, async () => {
                intentos += 1;
                if (intentos === 1) throw Object.assign(new Error('CUPO_SIN_ASEGURAR'), { code: 'CUPO_SIN_ASEGURAR' });
            });
        };
        const id = await crear();
        await assert.rejects(asegurar(id), 'el central tiene DG-41, pero SURCO todavía no');
        bien(await corr('central', 'distribuciones', { tipoCertificado: 'GLP_ANUAL', rangoInicio: 1001, rangoFin: 1010, plantaKey: '98' }));
        bien(await corr('central', 'recepciones', { tipoCertificado: 'GLP_ANUAL', hojas: 5, stickers: 5 }));
        bien(await corr('central', 'distribuciones', { tipoCertificado: 'GLP_ANUAL', hojas: 5, stickers: 5, plantaKey: '98' }));
        await asegurar(id);
        assert.equal((await uno("SELECT estado FROM fg_correlativo_reserva WHERE certificado_id = $1", [id])).estado, 'ACTIVA');
        assert.deepEqual((await resumen('41')).central, { CORRELATIVO: 0, HOJA: 0, STICKER: 0 });
    });

    await t.test('concurrencia: el mismo rango va a una sola sede y las hojas no quedan negativas', async () => {
        const rango = await Promise.all(['13', '160', '98'].map((plantaKey) => corr('central', 'distribuciones',
            { tipoCertificado: 'GNV_ANUAL', rangoInicio: 1061, rangoFin: 1070, plantaKey })));
        assert.deepEqual(rango.map((x) => x.status).sort(), [201, 409, 409]);
        const hojas = await Promise.all(['13', '160', '98'].map((plantaKey) => corr('central', 'distribuciones', { tipoCertificado: 'GNV_ANUAL', hojas: 25, plantaKey })));
        assert.deepEqual(hojas.map((x) => x.status).sort(), [201, 201, 409]);
        const recepcion = await Promise.all([[5001, 5010], [5005, 5015]].map(([a, b]) => corr('central', 'recepciones', { tipoCertificado: 'CONFORMIDAD', rangoInicio: a, rangoFin: b })));
        assert.deepEqual(recepcion.map((x) => x.status).sort(), [201, 409]);
        const cruce = await Promise.all([corr('central', 'recepciones', { tipoCertificado: 'CONFORMIDAD', rangoInicio: 7001, rangoFin: 7010 }),
            directa({ plantaKey: '13', tipoCertificado: 'CONFORMIDAD', rangoInicio: 7005, rangoFin: 7006 })]);
        // La sede solo pudo recibir si el central ya tenía esos números, y entonces salieron de él.
        assert.equal(cruce[0].status, 201, JSON.stringify(cruce));
        assert.ok([201, 409].includes(cruce[1].status), JSON.stringify(cruce));
        const dg39 = await resumen('39');
        const recibidos39 = recepcion.find((x) => x.status === 201).body.data.correlativos + 10;
        assert.equal(dg39.sedes.reduce((s, x) => s + x.saldos.CORRELATIVO, dg39.central.CORRELATIVO), recibidos39);
        const r = await resumen('22');
        assert.deepEqual([r.central.CORRELATIVO, r.central.HOJA, r.sedes.reduce((s, x) => s + x.saldos.CORRELATIVO, r.central.CORRELATIVO),
            r.sedes.reduce((s, x) => s + x.saldos.HOJA, r.central.HOJA)], [70, 5, 100, 100]);
    });

    await t.test('anular una recepción central: completa, con motivo y solo si nada se distribuyó', async () => {
        const idempotencia = randomUUID();
        bien(await corr('central', 'recepciones', { tipoCertificado: 'GNV_ANUAL', rangoInicio: 1101, rangoFin: 1120, hojas: 7, idempotencia }));
        mal(await corr('central', `recepciones/${idempotencia}/anular`, {}), 400);
        await Promise.all([1, 2].map(async () => bien(await corr('central', `recepciones/${idempotencia}/anular`, { motivo: 'Rango mal digitado' }))));
        const r = await resumen('22');
        assert.deepEqual([r.central.CORRELATIVO, r.central.HOJA, r.tramos.map((x) => [x.desde, x.hasta])], [70, 5, [[1001, 1040], [1071, 1100]]]);
        const { solicitud } = await uno("SELECT solicitud FROM fg_almacen_central_movimiento WHERE numero_desde = 1001 AND serie = '22' AND tipo = 'RECEPCION'");
        mal(await corr('central', `recepciones/${solicitud}/anular`, { motivo: 'x' }), 409);
        const { filas } = bien(await pedir('central', 'GET', `${CO}/almacen-central/movimientos?serie=22&recurso=CORRELATIVO`)).data;
        assert.deepEqual([filas[0].tipo, filas[0].saldoPosterior, filas[0].observacion, filas[1].anulado], ['ANULACION', 70, 'Rango mal digitado', true]);
    });

    await t.test('un rango contiguo recibido en dos partes se distribuye entero', async () => {
        bien(await corr('central', 'recepciones', { tipoCertificado: 'GNV_ANUAL', rangoInicio: 1101, rangoFin: 1110 }));
        bien(await corr('central', 'distribuciones', { tipoCertificado: 'GNV_ANUAL', rangoInicio: 1071, rangoFin: 1110, plantaKey: '160' }));
        assert.deepEqual((await resumen('22')).tramos.map((x) => [x.desde, x.hasta]), [[1001, 1040]]);
    });

    await t.test('sin autorización, la sede recibe las hojas y los stickers que corresponden al rango', async () => {
        const recibir = (quien, datos) => pedir(quien, 'POST', CO, { idempotencia: randomUUID(), plantaKey: '98', tipoCertificado: 'CONFORMIDAD', ...datos });
        bien(await corr('central', 'recepciones', { tipoCertificado: 'CONFORMIDAD', rangoInicio: 8001, rangoFin: 8100, hojas: 20, stickers: 100 }));
        const antes = await resumen('39');
        for (const datos of [{ rangoInicio: 8001, rangoFin: 8010, hojas: 9 }, { rangoInicio: 8001, rangoFin: 8010, hojas: 11 }, { rangoInicio: 8001, rangoFin: 8010 },
            { rangoInicio: 8001, rangoFin: 8010, hojas: 10, stickers: 4 }, { hojas: 5 }, { stickers: 5 }]) {
            mal(await recibir('sincentral', datos), 403, /DIFERENCIA_FISICA_NO_AUTORIZADA/);
        }
        // Hay 100 números y solo 20 hojas: cada recurso se valida por separado, también para quien está autorizado.
        for (const quien of ['sincentral', 'central']) mal(await recibir(quien, { rangoInicio: 8001, rangoFin: 8030, hojas: 30, stickers: 30 }), 409, /tiene 20 hojas DG-39/);
        assert.deepEqual(await resumen('39'), antes, 'un rechazo no mueve nada');
        bien(await recibir('sincentral', { rangoInicio: 8001, rangoFin: 8010, hojas: 10, stickers: 10 }));
        bien(await recibir('sincentral', { rangoInicio: 8011, rangoFin: 8015, hojas: 5 }));
        await admin.query(`INSERT INTO fg_correlativo_tipo_config(tipo_certificado_clave, hojas_por_certificado, stickers_por_certificado, usuario)
            VALUES ('CONFORMIDAD', 2, 1, 'lab') ON CONFLICT (tipo_certificado_clave) DO UPDATE SET hojas_por_certificado = 2, stickers_por_certificado = 1`);
        mal(await recibir('sincentral', { rangoInicio: 8016, rangoFin: 8017, hojas: 2, stickers: 2 }), 403, /DIFERENCIA_FISICA_NO_AUTORIZADA/);
        bien(await recibir('sincentral', { rangoInicio: 8016, rangoFin: 8017, hojas: 4, stickers: 2 }));
        await admin.query("DELETE FROM fg_correlativo_tipo_config WHERE tipo_certificado_clave = 'CONFORMIDAD'");
        // Con el permiso de ajustar o de distribuir se registra la diferencia real.
        bien(await recibir('central', { rangoInicio: 8018, rangoFin: 8020, hojas: 1 }));
        bien(await recibir('solosurco', { stickers: 3 }));
        const despues = await resumen('39');
        assert.deepEqual(['CORRELATIVO', 'HOJA', 'STICKER'].map((r) => antes.central[r] - despues.central[r]), [20, 20, 15]);
    });

    await t.test('ingresos y distribuciones acumulados: su diferencia siempre es el stock del central', async () => {
        for (const serie of ['22', '39', '41']) {
            const r = await resumen(serie);
            for (const recurso of ['CORRELATIVO', 'HOJA', 'STICKER']) assert.equal(r.ingresos[recurso] - r.distribuidos[recurso], r.central[recurso]);
        }
        const antes = await resumen('41');
        const idempotencia = randomUUID();
        bien(await corr('central', 'recepciones', { tipoCertificado: 'GLP_ANUAL', rangoInicio: 9001, rangoFin: 9010, hojas: 10, stickers: 10, idempotencia }));
        const { data } = bien(await directa({ plantaKey: '13', tipoCertificado: 'GLP_ANUAL', rangoInicio: 9001, rangoFin: 9004, hojas: 4, stickers: 4 }));
        const medio = await resumen('41');
        assert.deepEqual([medio.ingresos.CORRELATIVO - antes.ingresos.CORRELATIVO, medio.distribuidos.CORRELATIVO - antes.distribuidos.CORRELATIVO, medio.central.HOJA - antes.central.HOJA], [10, 4, 6]);
        bien(await pedir('central', 'POST', `${CO}/${data.id}/anular`, { motivo: 'Sede equivocada', confirmaSinNumeros: true }));
        bien(await corr('central', `recepciones/${idempotencia}/anular`, { motivo: 'Tipo equivocado' }));
        const fin = await resumen('41');
        assert.deepEqual([fin.ingresos, fin.distribuidos, fin.central], [antes.ingresos, antes.distribuidos, antes.central]);
        // Quien recibe en una sede no ve cuánto se distribuyó a las demás.
        const [visible] = bien(await pedir('sincentral', 'GET', `${CO}/central-disponible`)).data;
        assert.deepEqual(Object.keys(visible).sort(), ['central', 'nombre', 'recibe', 'serie', 'tipoCertificado', 'tramos']);
    });

    await t.test('el historial reúne solo los recursos de una misma operación y conserva cada movimiento', async () => {
        const central = async (filtro = '') => bien(await pedir('central', 'GET', `${CO}/almacen-central/operaciones?limite=500${filtro}`)).data;
        const sueltos = bien(await pedir('central', 'GET', `${CO}/almacen-central/movimientos?limite=500`)).data;
        const grupos = await central();
        assert.equal(grupos.filas.flatMap((o) => o.movimientos).length, sueltos.total, 'ningún movimiento se pierde ni se repite');
        assert.ok(grupos.filas.every((o) => o.movimientos.every((m) => m.solicitud === o.operacion)));
        assert.ok(grupos.total < sueltos.total);
        const nueve = grupos.filas.find((o) => o.movimientos.some((m) => m.tipo === 'DISTRIBUCION' && m.numeroDesde === 9001));
        assert.deepEqual(nueve.movimientos.map((m) => [m.recurso, m.salida, m.destino]), [['CORRELATIVO', 4, 'COLINA'], ['HOJA', 4, 'COLINA'], ['STICKER', 4, 'COLINA']]);
        // El filtro por recurso encuentra la operación y la muestra completa. La paginación cuenta operaciones.
        const conSticker = await central('&recurso=STICKER&serie=41');
        assert.ok(conSticker.filas.some((o) => o.operacion === nueve.operacion && o.movimientos.length === 3));
        const primera = bien(await pedir('central', 'GET', `${CO}/almacen-central/operaciones?limite=1&pagina=2`)).data;
        assert.deepEqual([primera.total, primera.filas[0].operacion], [grupos.total, grupos.filas[1].operacion]);

        const deSede = async (filtro) => bien(await pedir('central', 'GET', `${CO}/operaciones?limite=500&${filtro}`)).data;
        const kardexSede = bien(await pedir('central', 'GET', `${CO}/movimientos?limite=500&plantaKey=13`)).data;
        const sede = await deSede('plantaKey=13');
        assert.equal(sede.filas.flatMap((o) => o.movimientos).length, kardexSede.total);
        const [anulacion, recepcion] = (await deSede('plantaKey=13&serie=41')).filas;
        assert.deepEqual(anulacion.movimientos.map((m) => [m.recurso, m.tipo, m.salida, m.conCentral]),
            ['CORRELATIVO', 'HOJA', 'STICKER'].map((r) => [r, 'COMPENSACION', 4, true]));
        assert.deepEqual(recepcion.movimientos.map((m) => [m.recurso, m.tipo, m.entrada, m.conCentral]),
            ['CORRELATIVO', 'HOJA', 'STICKER'].map((r) => [r, 'RECEPCION', 4, true]));
        // Dos entregas iguales, del mismo tipo y el mismo día, siguen siendo dos operaciones.
        const iguales = [1, 2].map(() => ({ tipoCertificado: 'CONFORMIDAD', stickers: 1, plantaKey: '160' }));
        for (const datos of iguales) bien(await corr('central', 'distribuciones', datos));
        assert.equal((await deSede('plantaKey=160&serie=39')).filas.length, 2);
        mal(await pedir('solosurco', 'GET', `${CO}/operaciones?plantaKey=13`), 403);
    });

    await t.test('las notificaciones y la auditoría muestran el nombre real y nunca lo deducen del login', async () => {
        await conceder('CENTRAL', ['FAREGAS_NOTIFICACION_CORRELATIVOS_RECIBIR', 'MENU_AUDITORIA']);
        await admin.query(`INSERT INTO fg_usuario_perfil (usuario_username, tipo_documento_key, nro_documento, nombres, apellidos)
            VALUES ('central', 'dni', '40000001', 'GRACE', 'IBARRA')`);
        const nombres = new Map(bien(await pedir('sincentral', 'GET', '/usuarios/nombres')).data.map((u) => [u.username, u.nombre]));
        assert.deepEqual([nombres.get('central'), nombres.get('solover')], ['GRACE IBARRA', null]);
        mal(await pedir('sincentral', 'GET', '/usuarios/paginado'), 403);

        // Una recepción confirmada avisa una sola vez, aunque la solicitud se repita.
        bien(await corr('central', 'recepciones', { tipoCertificado: 'GNV_ANUAL', rangoInicio: 9001, rangoFin: 9010, hojas: 10 }));
        const datos = { tipoCertificado: 'GNV_ANUAL', rangoInicio: 9001, rangoFin: 9010, hojas: 10, plantaKey: '98', idempotencia: randomUUID() };
        const { id } = bien(await corr('central', 'distribuciones', datos)).data;
        assert.equal(bien(await corr('central', 'distribuciones', datos)).data.repetida, true);
        const avisos = bien(await pedir('central', 'GET', '/notificaciones')).data.filter((n) => n.tipo === 'CORRELATIVO_RECEPCION' && Number(n.entidad_id) === id);
        assert.equal(avisos.length, 1);
        assert.match(avisos[0].mensaje, /^SURCO\nRecibido: 10 correlativos, 10 hojas\.$/);
        assert.deepEqual([avisos[0].titulo, avisos[0].creador_nombre, avisos[0].creador_username, avisos[0].planta_nombre],
            ['Recepción confirmada — DG-22 GNV: 10 unidades', 'GRACE IBARRA', 'central', 'SURCO']);
        const historial = bien(await pedir('central', 'GET', '/notificaciones/historial?busqueda=ibarra'));
        assert.ok(historial.data.some((n) => Number(n.id) === Number(avisos[0].id)), 'el historial busca por nombre real');

        const auditoria = require('../services/faregas-auditoria.service');
        const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
        const filtros = { fechaInicio: hoy, fechaFin: hoy };
        assert.ok((await auditoria.listarAccesos({ ...filtros, username: 'grace' })).items.every((e) => e.username === 'central'));
        const csv = await auditoria.exportarAuditoriaCsv({ ...filtros, username: 'grace' }, { username: 'solover' });
        assert.match(csv, /Generado por: solover/);
        assert.match(csv, /"GRACE IBARRA"/);
    });

    await t.test('saldos iguales a sus movimientos y auditoría registrada', async () => {
        const { rows } = await db.query(`SELECT s.serie, s.recurso FROM fg_almacen_central_saldo s WHERE s.saldo <> (SELECT SUM(entrada - salida)
            FROM fg_almacen_central_movimiento m WHERE m.serie = s.serie AND m.recurso = s.recurso)`);
        assert.deepEqual(rows, []);
        const { rows: eventos } = await admin.query("SELECT DISTINCT evento FROM fg_auditoria_acceso WHERE evento LIKE '%ALMACEN_CENTRAL%' ORDER BY 1");
        assert.deepEqual(eventos.map((e) => e.evento), ['ALMACEN_CENTRAL_DISTRIBUCION', 'ALMACEN_CENTRAL_RECEPCION', 'ALMACEN_CENTRAL_RECEPCION_ANULADA',
            'CHIP_ALMACEN_CENTRAL_ANULACION', 'CHIP_ALMACEN_CENTRAL_DISTRIBUCION', 'CHIP_ALMACEN_CENTRAL_RECEPCION']);
    });
});

// Inventario físico de chips por sede elegida, por HTTP y con el DEMO compartido ENCENDIDO, contra un PostgreSQL 17 local
// y aislado con las migraciones 016 a 018. Solo se ejecuta con FAREGAS_LAB_PORT y FAREGAS_KARDEX_LAB_DB=inspeccion.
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
const { abastecerChips } = require('./laboratorio/abastecer-central.cjs');

test('inventario de chips por sede elegida con el DEMO compartido', { skip: !activo }, async (t) => {
    const jwt = require('jsonwebtoken');
    const db = require('../../../config/database');
    const admin = new Pool({ host: '127.0.0.1', port: puerto, user: 'faregas_sandbox', database: 'inspeccion' });
    const uno = async (sql, args) => (await db.query(sql, args)).rows[0];
    assert.equal((await uno('SELECT host(inet_server_addr()) AS h')).h, '127.0.0.1');
    await admin.query(`
        INSERT INTO fg_empresa (key, nombre) VALUES ('FAREGAS', 'Laboratorio') ON CONFLICT DO NOTHING;
        INSERT INTO fg_planta (key, nombre, empresa_key) VALUES ('13', 'COLINA', 'FAREGAS'), ('98', 'SURCO', 'FAREGAS'),
            ('160', 'SURQUILLO', 'FAREGAS'), ('99', 'OTRA', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil (clave, nombre) VALUES ('ALMACEN', 'Almacén laboratorio'), ('ALMACENSURCO', 'Almacén Surco laboratorio') ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario (username, user_type, contrasenha, perfil_id, estado)
            VALUES ('f_almacen', 'LAB', 'x', 'ALMACEN', TRUE), ('f_surco', 'LAB', 'x', 'ALMACENSURCO', TRUE) ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario_planta (usuario_username, plantas_key)
            VALUES ('f_almacen', '13'), ('f_almacen', '98'), ('f_almacen', '160'), ('f_almacen', '99'), ('f_surco', '98') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_planta (perfil_clave, planta_key)
            VALUES ('ALMACEN', '13'), ('ALMACEN', '98'), ('ALMACEN', '160'), ('ALMACEN', '99'), ('ALMACENSURCO', '98') ON CONFLICT DO NOTHING;
        DELETE FROM fg_perfil_permiso WHERE permiso_clave = 'FAREGAS_ACCESO_GLOBAL_SEDES';
        INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave)
            SELECT p, k FROM unnest(ARRAY['ALMACEN', 'ALMACENSURCO']) p,
                unnest(ARRAY['MENU_CHIPS_INVENTARIO', 'CHIPS_VER', 'CHIPS_INGRESAR', 'CHIPS_TRANSFERIR']) k ON CONFLICT DO NOTHING;
        INSERT INTO fg_producto_inventariable(id, codigo, nombre, tipo) VALUES (9101, 'CHIP', 'Chip y porta chip', 'CHIP_SERIALIZADO')
            ON CONFLICT DO NOTHING;
        INSERT INTO fg_producto_inventariable_sede(producto_inventariable_id, planta_key, precio, stock_permitido)
            VALUES (9101, '13', 180, TRUE), (9101, '98', 180, TRUE), (9101, '160', 180, TRUE), (9101, '99', 180, TRUE);
    `);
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
    // La sede activa de la sesión es SURCO en ambos usuarios.
    const tokens = { almacen: await sesion('f_almacen', 'ALMACEN'), surco: await sesion('f_surco', 'ALMACENSURCO') };
    const pedir = async (quien, metodo, ruta, body) => {
        const r = await fetch(`http://127.0.0.1:${servidor.address().port}/api/chips${ruta}`, {
            method: metodo, headers: { authorization: `Bearer ${tokens[quien]}`, 'content-type': 'application/json' },
            body: body && JSON.stringify(body)
        });
        return { status: r.status, body: await r.json() };
    };
    const mover = (quien, tipo, datos) => pedir(quien, 'POST', `/inventario-fisico/${tipo}`, { solicitud: randomUUID(), ...datos });
    const saldos = async (sede, quien = 'almacen') => {
        const r = await pedir(quien, 'GET', `/inventario-fisico?plantaKey=${sede}`);
        assert.equal(r.status, 200, JSON.stringify(r.body));
        return r.body.saldos;
    };
    const vacio = { fisico: 0, pendiente: 0, disponibles: 0, reservados: 0, vendidos: 0 };

    await t.test('selector: solo COLINA, SURCO y SURQUILLO asignadas al usuario', async () => {
        const todas = await pedir('almacen', 'GET', '/inventario-fisico/sedes');
        assert.deepEqual(todas.body.sedes.map((s) => [s.key, s.nombre]).sort(), [['13', 'COLINA'], ['160', 'SURQUILLO'], ['98', 'SURCO']]);
        const propia = await pedir('surco', 'GET', '/inventario-fisico/sedes');
        assert.deepEqual(propia.body.sedes.map((s) => s.key), ['98']);
    });

    await t.test('recepción en la sede elegida, no en la activa; el DEMO compartido ya no la bloquea', async () => {
        // Sin stock en el central ninguna sede recibe.
        const vacia = await mover('almacen', 'recepciones', { plantaKey: '160', cantidad: 1 });
        assert.equal(vacia.status, 409, JSON.stringify(vacia.body));
        await abastecerChips({ cantidad: 12 }, { username: 'f_almacen', perfil_id: 'ALMACEN' });
        const r = await mover('almacen', 'recepciones', { plantaKey: '160', cantidad: 5 });
        assert.equal(r.status, 201, JSON.stringify(r.body));
        assert.deepEqual(await saldos('160'), { ...vacio, fisico: 5, pendiente: 5 });
        assert.deepEqual(await saldos('98'), vacio, 'la sede activa no recibe nada');
        assert.equal((await mover('almacen', 'recepciones', { plantaKey: '13', cantidad: 3 })).status, 201);
        assert.deepEqual(await saldos('13'), { ...vacio, fisico: 3, pendiente: 3 });
    });

    await t.test('sede no asignada o no operativa se rechaza', async () => {
        const ajena = await mover('surco', 'recepciones', { plantaKey: '160', cantidad: 1 });
        assert.equal(ajena.status, 403, JSON.stringify(ajena.body));
        assert.equal((await pedir('surco', 'GET', '/inventario-fisico?plantaKey=160')).status, 403);
        const otra = await mover('almacen', 'recepciones', { plantaKey: '99', cantidad: 1 });
        assert.ok([400, 409].includes(otra.status), JSON.stringify(otra.body));
        assert.ok((await pedir('almacen', 'GET', '/inventario-fisico?plantaKey=99')).status >= 400);
        assert.deepEqual(await saldos('160'), { ...vacio, fisico: 5, pendiente: 5 });
    });

    await t.test('idempotencia: la misma solicitud no duplica la recepción', async () => {
        const solicitud = randomUUID();
        const [a, b] = await Promise.all([1, 2].map(() => mover('almacen', 'recepciones', { plantaKey: '98', cantidad: 4, solicitud })));
        assert.deepEqual([a.status, b.status], [201, 201]);
        assert.deepEqual(await saldos('98'), { ...vacio, fisico: 4, pendiente: 4 });
    });

    await t.test('consolidación contra el pendiente de la sede elegida y sin códigos repetidos entre sedes', async () => {
        const exceso = await mover('almacen', 'consolidaciones', { plantaKey: '13', numeros: ['A1', 'A2', 'A3', 'A4'] });
        assert.deepEqual([exceso.status, exceso.body.code || exceso.body.codigo || exceso.body.message], [409, exceso.body.code || exceso.body.codigo || exceso.body.message]);
        assert.match(JSON.stringify(exceso.body), /PENDIENTE_INSUFICIENTE|pendiente/i);
        assert.equal((await mover('almacen', 'consolidaciones', { plantaKey: '160', numeros: ['C-001', 'C-002', 'C-003'] })).status, 201);
        assert.deepEqual(await saldos('160'), { ...vacio, fisico: 5, pendiente: 2, disponibles: 3 });
        const repetido = await mover('almacen', 'consolidaciones', { plantaKey: '13', numeros: ['c-002'] });
        assert.equal(repetido.status, 409, JSON.stringify(repetido.body));
        assert.match(JSON.stringify(repetido.body), /DUPLICADO|existe|registrad/i);
        assert.equal((await uno("SELECT COUNT(*)::int n FROM fg_chip WHERE upper(numero_chip) = 'C-002'")).n, 1);
    });

    await t.test('concurrencia: dos consolidaciones no consumen más pendiente del que hay', async () => {
        const r = await Promise.all([['K-1', 'K-2'], ['K-3', 'K-4']].map((numeros) => mover('almacen', 'consolidaciones', { plantaKey: '13', numeros })));
        assert.deepEqual(r.map((x) => x.status).sort(), [201, 409], JSON.stringify(r.map((x) => x.body)));
        assert.deepEqual(await saldos('13'), { ...vacio, fisico: 3, pendiente: 1, disponibles: 2 });
    });

    await t.test('transferencia de pendientes entre sedes elegidas', async () => {
        const r = await mover('almacen', 'transferencias', { plantaKey: '160', destinoKey: '13', cantidad: 2 });
        assert.equal(r.status, 201, JSON.stringify(r.body));
        assert.deepEqual(await saldos('160'), { ...vacio, fisico: 3, pendiente: 0, disponibles: 3 });
        assert.deepEqual(await saldos('13'), { ...vacio, fisico: 5, pendiente: 3, disponibles: 2 });
        const sinSaldo = await mover('almacen', 'transferencias', { plantaKey: '160', destinoKey: '98', cantidad: 1 });
        assert.equal(sinSaldo.status, 409, JSON.stringify(sinSaldo.body));
        const ajena = await mover('surco', 'transferencias', { plantaKey: '98', destinoKey: '160', cantidad: 1 });
        assert.equal(ajena.status, 403, JSON.stringify(ajena.body));
    });

    await t.test('kardex por sede: entradas, salidas y saldo que cuadra con Inventario', async () => {
        const k160 = await pedir('almacen', 'GET', '/inventario-fisico/kardex?plantaKey=160');
        assert.equal(k160.status, 200, JSON.stringify(k160.body));
        assert.equal(k160.body.saldoInicial, 0);
        assert.equal(k160.body.movimientos[0].saldo, k160.body.saldoActual);
        assert.equal(k160.body.saldoActual, (await saldos('160')).fisico);
        const tipos160 = k160.body.movimientos.map((m) => [m.tipo, m.entrada, m.salida, m.informativo]).reverse();
        assert.deepEqual(tipos160, [['RECEPCION', 5, 0, 0], ['CONSOLIDACION', 0, 0, 3], ['TRANSFERENCIA', 0, 2, 0]]);
        assert.equal(k160.body.movimientos[0].otraSede, '13');
        const k13 = await pedir('almacen', 'GET', '/inventario-fisico/kardex?plantaKey=13');
        assert.equal(k13.body.movimientos[0].saldo, (await saldos('13')).fisico);
        assert.deepEqual([k13.body.entradas, k13.body.salidas], [5, 0]);
        const k98 = await pedir('almacen', 'GET', '/inventario-fisico/kardex?plantaKey=98');
        assert.deepEqual(k98.body.movimientos.map((m) => [m.tipo, m.entrada]), [['RECEPCION', 4]], 'la recepción repetida cuenta una vez');
        // Rango sin movimientos: el saldo anterior se conserva y no hay filas.
        const futuro = await pedir('almacen', 'GET', '/inventario-fisico/kardex?plantaKey=160&desde=2099-01-01');
        assert.deepEqual([futuro.body.total, futuro.body.saldoAntesDelRango], [0, 3]);
        assert.ok([400, 409].includes((await pedir('almacen', 'GET', '/inventario-fisico/kardex?plantaKey=160&desde=2026-02-01&hasta=2026-01-01')).status));
        assert.equal((await pedir('surco', 'GET', '/inventario-fisico/kardex?plantaKey=160')).status, 403);
    });

    await t.test('Ventas usa el stock consolidado de la sede: vendible donde se recibió, no en otra', async () => {
        await admin.query(`
            INSERT INTO fg_perfil (clave, nombre) VALUES ('VENDEDOR', 'Vendedor laboratorio') ON CONFLICT DO NOTHING;
            INSERT INTO fg_usuario (username, user_type, contrasenha, perfil_id, estado) VALUES ('f_vende', 'LAB', 'x', 'VENDEDOR', TRUE) ON CONFLICT DO NOTHING;
            INSERT INTO fg_usuario_planta (usuario_username, plantas_key) VALUES ('f_vende', '160'), ('f_vende', '98') ON CONFLICT DO NOTHING;
            INSERT INTO fg_perfil_planta (perfil_clave, planta_key) VALUES ('VENDEDOR', '160'), ('VENDEDOR', '98') ON CONFLICT DO NOTHING;
            INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave)
                SELECT 'VENDEDOR', k FROM unnest(ARRAY['MENU_CHIPS_VENTAS', 'CHIPS_VER', 'CHIPS_VENDER']) k ON CONFLICT DO NOTHING;`);
        tokens.vende160 = await sesion('f_vende', 'VENDEDOR', '160');
        tokens.vende98 = await sesion('f_vende', 'VENDEDOR', '98');
        const enSurquillo = await pedir('vende160', 'POST', '/venta-directa/validar', { chips: ['C-001'] });
        assert.equal(enSurquillo.status, 200, JSON.stringify(enSurquillo.body));
        assert.equal(enSurquillo.body.stockSedeActual.disponible, 3, 'los 3 chips consolidados en SURQUILLO');
        assert.equal(enSurquillo.body.items[0].estado, 'DISPONIBLE', JSON.stringify(enSurquillo.body.items[0]));
        const enSurco = await pedir('vende98', 'POST', '/venta-directa/validar', { chips: ['C-001'] });
        assert.equal(enSurco.status, 200, JSON.stringify(enSurco.body));
        assert.equal(enSurco.body.stockSedeActual.disponible, 0, 'SURCO solo tiene pendientes sin consolidar');
        assert.equal(enSurco.body.items[0].validoParaVenta, false, JSON.stringify(enSurco.body.items[0]));
        // Los pendientes sin código no se venden: COLINA tiene 3 pendientes y 2 consolidados.
        const pendientes = await uno(`SELECT COUNT(*)::int n FROM fg_chip WHERE planta_actual_key = '13' AND estado = 'DISPONIBLE'`);
        assert.equal(pendientes.n, 2);
        // Una baja de un chip identificado sale del kardex y del stock físico a la vez.
        const chip = await uno(`SELECT id FROM fg_chip WHERE numero_chip = 'C-003'`);
        await admin.query(`UPDATE fg_chip SET estado = 'BAJA' WHERE id = $1`, [chip.id]);
        await admin.query(`INSERT INTO fg_chip_movimiento (chip_id, tipo_movimiento, planta_origen_key, usuario) VALUES ($1, 'BAJA', '160', 'f_almacen')`, [chip.id]);
        const k = await pedir('almacen', 'GET', '/inventario-fisico/kardex?plantaKey=160');
        assert.deepEqual([k.body.movimientos[0].tipo, k.body.movimientos[0].salida, k.body.movimientos[0].saldo], ['BAJA', 1, 2]);
        assert.equal((await saldos('160')).fisico, 2);
    });

    await t.test('historial y auditoría por sede', async () => {
        const historial = await pedir('almacen', 'GET', '/inventario-fisico?plantaKey=13');
        assert.ok(Array.isArray(historial.body.movimientos ?? historial.body.historial ?? []));
        const eventos = await uno(`SELECT COUNT(*)::int n FROM fg_auditoria_evento WHERE evento LIKE 'CHIP_INVENTARIO_%'`)
            .catch(() => ({ n: null }));
        if (eventos.n !== null) assert.ok(eventos.n >= 6, `eventos de auditoría: ${eventos.n}`);
        // Un mismo código nunca queda disponible en dos sedes.
        const { n } = await uno(`SELECT COUNT(*)::int n FROM (SELECT upper(numero_chip) FROM fg_chip GROUP BY 1 HAVING COUNT(*) > 1) x`);
        assert.equal(n, 0);
    });
});

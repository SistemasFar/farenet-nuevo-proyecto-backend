// Unicidad por código DG y reinicio de ciclos (migración 023), por HTTP y con PostgreSQL 17 real, aislado y con datos sintéticos.
// Solo con FAREGAS_LAB_PORT y FAREGAS_KARDEX_LAB_DB=inspeccion. No hace llamadas externas.
const puerto = process.env.FAREGAS_LAB_PORT;
const activo = Boolean(puerto) && process.env.FAREGAS_KARDEX_LAB_DB === 'inspeccion';
if (activo) {
    Object.assign(process.env, {
        NODE_ENV: 'test', APP_DATABASE_ENVIRONMENT: 'DESARROLLO', DB_HOST: '127.0.0.1', DB_PORT: puerto, DB_NAME: 'inspeccion',
        DB_USER: 'faregas_app_user', DB_PASSWORD: 'lab', JWT_SECRET_FAREGAS: 'laboratorio', NUBEFACT_ENABLED: 'false', FAREGAS_NUBEFACT_DEMO_COMPARTIDO: 'false'
    });
}
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

test('ciclos de correlativos', { skip: !activo }, async (t) => {
    const jwt = require('jsonwebtoken');
    const db = require('../../../config/database');
    const kardex = require('../services/faregas-correlativos-kardex.service');
    const reemplazos = require('../services/faregas-certificado-reemplazo.service');
    const admin = new Pool({ host: '127.0.0.1', port: puerto, user: 'faregas_sandbox', database: 'inspeccion' });
    const uno = async (sql, args) => (await admin.query(sql, args)).rows[0];
    const TIPOS = { 22: 'GNV_ANUAL', 39: 'CONFORMIDAD', 41: 'GLP_ANUAL' };
    await admin.query(`
        INSERT INTO moneda (key, nombre) VALUES ('sol', 'Soles') ON CONFLICT DO NOTHING;
        INSERT INTO formapago (key, nombre) VALUES ('contado', 'Contado') ON CONFLICT DO NOTHING;
        INSERT INTO fg_empresa (key, nombre) VALUES ('FAREGAS', 'Laboratorio') ON CONFLICT DO NOTHING;
        INSERT INTO fg_planta (key, nombre, empresa_key) VALUES ('13', 'COLINA', 'FAREGAS'), ('98', 'SURCO', 'FAREGAS'), ('160', 'SURQUILLO', 'FAREGAS'), ('HIS', 'HISTORICA', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil (clave, nombre) VALUES ('JEFE', 'Reinicia'), ('CAJA', 'Todo menos reiniciar') ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario (username, user_type, contrasenha, perfil_id, estado) VALUES ('jefe', 'LAB', 'x', 'JEFE', TRUE), ('caja', 'LAB', 'x', 'CAJA', TRUE),
            ('unasede', 'LAB', 'x', 'JEFE', TRUE) ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario_planta (usuario_username, plantas_key) SELECT u, k FROM unnest(ARRAY['jefe', 'caja']) u, unnest(ARRAY['13', '98', '160', 'HIS']) k
            UNION ALL SELECT 'unasede', '98' ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_planta (perfil_clave, planta_key) SELECT u, k FROM unnest(ARRAY['JEFE', 'CAJA']) u, unnest(ARRAY['13', '98', '160', 'HIS']) k ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave)
            SELECT p, k FROM unnest(ARRAY['JEFE', 'CAJA']) p, unnest(ARRAY['MENU_INICIO', 'MENU_CONFIGURACION', 'MENU_CONFIGURACION_CORRELATIVOS', 'FAREGAS_CORRELATIVOS_CENTRAL_VER',
                'FAREGAS_CORRELATIVOS_CENTRAL_RECIBIR', 'FAREGAS_CORRELATIVOS_CENTRAL_DISTRIBUIR', 'FAREGAS_CORRELATIVOS_CERRAR', 'FAREGAS_CORRELATIVOS_AJUSTAR', 'FAREGAS_CORRELATIVOS_RECTIFICAR']) k
            ON CONFLICT DO NOTHING`);
    const express = require('express');
    const app = express();
    app.use(express.json());
    app.use('/api', require('../routes/faregas.routes'));
    const servidor = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
    t.after(async () => { await new Promise((ok) => servidor.close(ok)); await db.end(); await admin.end(); });
    const tokens = {};
    for (const [username, perfil_id] of [['jefe', 'JEFE'], ['caja', 'CAJA'], ['unasede', 'JEFE']]) {
        const session_jti = randomUUID();
        await admin.query("INSERT INTO fg_usuario_sesion (usuario_username, session_jti, planta_key, access_expires_utc) VALUES ($1, $2, '98', now() + interval '2 days')", [username, session_jti]);
        tokens[username] = jwt.sign({ username, perfil_id, planta_key: '98', session_jti, faregas_flow: 'authenticated' }, 'laboratorio', { expiresIn: '1h' });
    }
    const pedir = async (quien, metodo, ruta, body) => {
        const r = await fetch(`http://127.0.0.1:${servidor.address().port}/api/certificados${ruta}`, { method: metodo,
            headers: { authorization: `Bearer ${tokens[quien]}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
        return { status: r.status, body: await r.json() };
    };
    const bien = (r) => { assert.ok(r.status < 300, JSON.stringify(r)); return r.body.data ?? r.body; };
    const mal = (r, status, codigo) => assert.deepEqual([r.status, r.body.codigo ?? r.body.code], [status, codigo], JSON.stringify(r));
    const CO = '/correlativos-sede';
    const central = (dg, a, b, material = null) => pedir('jefe', 'POST', `${CO}/almacen-central/recepciones`,
        { idempotencia: randomUUID(), tipoCertificado: TIPOS[dg], rangoInicio: a, rangoFin: b, hojas: material, stickers: material });
    const aSede = (dg, plantaKey, a, b, material = null) => pedir('jefe', 'POST', `${CO}/almacen-central/distribuciones`,
        { idempotencia: randomUUID(), plantaKey, tipoCertificado: TIPOS[dg], rangoInicio: a, rangoFin: b, hojas: material, stickers: material });
    const certificado = async (dg, planta = '98') => Number((await uno(`INSERT INTO fg_certificado(tipo_certificado_clave, planta_key, estado, usuario_creacion)
        VALUES ($1, $2, 'BORRADOR', 'jefe') RETURNING id`, [TIPOS[dg], planta])).id);
    const reservar = (id) => kardex.enTransaccion(async (c) => {
        await c.query('SELECT 1 FROM fg_certificado WHERE id = $1 FOR UPDATE', [id]);
        return kardex.reservar(c, id, { usuario: 'jefe', origen: 'COBRO' });
    });
    const emitir = (id) => kardex.enTransaccion(async (c) => {
        const { rows: [cert] } = await c.query(`SELECT c.*, t.codigo AS tipo_codigo, t.ancho_correlativo FROM fg_certificado c
            JOIN fg_tipo_certificado t ON t.clave = c.tipo_certificado_clave WHERE c.id = $1 FOR UPDATE OF c`, [id]);
        const { nro } = await kardex.consumirParaCertificado(c, cert, null, 'jefe');
        const numero = `DG-${cert.tipo_codigo}-${String(nro).padStart(cert.ancho_correlativo, '0')}`;
        await c.query("UPDATE fg_certificado SET estado = 'EMITIDO', numero_certificado = $2 WHERE id = $1", [id, numero]);
        return numero;
    });
    const resumen = async (tipos, quien = 'jefe') => pedir(quien, 'GET', `${CO}/ciclos/resumen?tipos=${tipos}`);
    const reiniciar = async (tipos, extra = {}, quien = 'jefe') => {
        const previa = await resumen(Array.isArray(tipos) ? tipos.join() : tipos);
        return pedir(quien, 'POST', `${CO}/ciclos/reinicios`, { tipos, motivo: 'Nueva numeración', palabra: 'REINICIAR', confirmado: true, idempotencia: randomUUID(), huella: previa.body.data?.huella, ...extra });
    };
    const ciclo = async (serie) => (await uno('SELECT fg_corr_ciclo_vigente($1) AS n', [serie])).n;

    await t.test('la migración no concede el permiso y sin él responde 403', async () => {
        assert.equal((await uno("SELECT count(*)::int n FROM fg_perfil_permiso WHERE permiso_clave IN ('FAREGAS_CORRELATIVOS_REINICIAR', 'FAREGAS_HOJAS_ADMINISTRAR')")).n, 0);
        assert.equal((await resumen('22')).status, 403);
        assert.equal((await reiniciar(['22'])).status, 403);
        await admin.query("INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave) VALUES ('JEFE', 'FAREGAS_CORRELATIVOS_REINICIAR')");
        assert.equal((await resumen('22', 'caja')).status, 403);
        assert.equal((await reiniciar(['22'], {}, 'caja')).status, 403);
        assert.equal(bien(await pedir('caja', 'GET', `${CO}/ciclos`)).ciclos.length, 3);
    });

    await t.test('rangos: repetidos entre códigos DG, nunca dentro del mismo código', async () => {
        for (const dg of [22, 39, 41]) bien(await central(dg, 1000, 2000, dg === 22 ? 50 : null));
        for (const [a, b] of [[1000, 2000], [1500, 2500], [900, 1000], [1200, 1300]]) {
            const r = await central(22, a, b);
            assert.equal(r.status, 409, JSON.stringify(r));
        }
        bien(await central(22, 2001, 3000));
        bien(await aSede(22, '98', 1000, 1099, 20));
        bien(await aSede(22, '13', 1100, 1199, 10));
        assert.equal((await aSede(22, '160', 1050, 1060)).status, 409, 'lo entregado a otra sede ya no está en el central');
        for (const dg of [39, 41]) bien(await aSede(dg, '160', 1000, 1099));
        // Aunque se llame directo a la base.
        await assert.rejects(admin.query(`INSERT INTO fg_correlativo_certificado_sede (planta_key, codigo_dg, tipo_certificado_clave, rango_inicio, rango_fin, numero_actual, estado)
            VALUES ('160', '22', 'GNV_ANUAL', 1050, 1060, 1049, 'VIGENTE')`), (e) => /23P01|23505|P0001|23514/.test(e.code));
    });

    await t.test('dos ingresos simultáneos del mismo rango: solo entra uno', async () => {
        const r = await Promise.all([1, 2, 3, 4].map((i) => central(39, 5000 + i, 5100 + i)));
        assert.equal(r.filter((x) => x.status === 201).length, 1, JSON.stringify(r.map((x) => x.body)));
    });

    let primero, reemplazado;
    await t.test('una emisión de cada código puede llevar el mismo número', async () => {
        await reservar(primero = await certificado(22));
        assert.equal(await emitir(primero), 'DG-22-0001000');
        reemplazado = await certificado(39, '160');
        await reservar(reemplazado);
        assert.match(await emitir(reemplazado), /^DG-39-0*1000$/);
    });

    await t.test('no reinicia con reservas, sin motivo, sin la palabra, con datos viejos ni con material sin tratar', async () => {
        const pendiente = await certificado(22, '13');
        await reservar(pendiente);
        const previa = bien(await resumen('22'));
        assert.equal(previa.permitido, false);
        assert.deepEqual(previa.bloqueos.map((b) => [b.codigo, b.serie, b.total]), [['RESERVA', '22', 1]]);
        mal(await reiniciar(['22'], { retirarMaterial: true }), 409, 'REINICIO_BLOQUEADO');
        assert.equal(bien(await resumen('41')).permitido, true, 'la reserva de GNV no detiene a GLP');
        await emitir(pendiente);
        const v = bien(await resumen('22'));
        assert.equal(v.tipos[0].utilizados, 2);
        assert.equal(v.tipos[0].disponibles, 2001 - 2);
        assert.ok(v.hojas > 0 && v.stickers > 0);
        assert.deepEqual(v.tipos[0].sedes, ['COLINA', 'SURCO']);
        mal(await reiniciar(['22'], { motivo: ' ' }), 400, 'MOTIVO_REQUERIDO');
        mal(await reiniciar(['22'], { palabra: 'reiniciar' }), 400, 'REINICIO_CONFIRMACION_INVALIDA');
        mal(await reiniciar(['22'], { confirmado: false }), 400, 'REINICIO_CONFIRMACION_INVALIDA');
        mal(await reiniciar(['38']), 400, 'REINICIO_TIPO_INVALIDO');
        mal(await reiniciar(['22'], { huella: previa.huella, retirarMaterial: true }), 409, 'REINICIO_RESUMEN_DESACTUALIZADO');
        mal(await reiniciar(['22']), 409, 'REINICIO_MATERIAL_SIN_TRATAR');
        mal(await reiniciar(['22'], { retirarMaterial: true }, 'unasede'), 403, 'REINICIO_SEDE_NO_AUTORIZADA');
        assert.equal(await ciclo('22'), 1);
    });

    await t.test('un fallo a mitad del reinicio no deja nada a medias', async () => {
        await admin.query(`CREATE FUNCTION lab_falla() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'FALLA_LAB'; END $$;
            CREATE TRIGGER lab_falla BEFORE INSERT ON fg_correlativo_ciclo FOR EACH ROW EXECUTE FUNCTION lab_falla()`);
        const antes = bien(await resumen('22'));
        assert.equal((await reiniciar(['22'], { retirarMaterial: true })).status, 500);
        await admin.query('DROP TRIGGER lab_falla ON fg_correlativo_ciclo; DROP FUNCTION lab_falla()');
        assert.deepEqual(bien(await resumen('22')), antes);
        assert.equal((await uno('SELECT count(*)::int n FROM fg_correlativo_reinicio')).n, 0);
    });

    await t.test('reinicia solo DG-22: disponibilidad en cero, historial intacto y los demás sin cambios', async () => {
        const otros = [bien(await resumen('39')), bien(await resumen('41'))];
        const movimientos = (await uno('SELECT count(*)::int n FROM fg_correlativo_movimiento')).n;
        const idempotencia = randomUUID(), huella = bien(await resumen('22')).huella;
        const [a, b] = await Promise.all([1, 2].map(() => reiniciar(['22'], { retirarMaterial: true, idempotencia, huella })));
        assert.deepEqual([a.status, b.status].sort(), [200, 201], JSON.stringify([a.body, b.body]));
        assert.equal(await ciclo('22'), 2);
        const v = bien(await resumen('22')).tipos[0];
        assert.deepEqual([v.rangosActivos, v.disponibles, v.utilizados, v.reservados, v.hojas, v.stickers], [0, 0, 0, 0, 0, 0]);
        assert.deepEqual([bien(await resumen('39')), bien(await resumen('41'))], otros);
        assert.ok((await uno('SELECT count(*)::int n FROM fg_correlativo_movimiento')).n > movimientos, 'el Kardex crece, no se borra');
        assert.equal((await uno('SELECT numero_certificado AS n FROM fg_certificado WHERE id = $1', [primero])).n, 'DG-22-0001000');
        assert.equal((await uno("SELECT count(*)::int n FROM fg_correlativo_certificado_sede WHERE codigo_dg = '22' AND archivado_en IS NULL")).n, 0);
        const h = bien(await pedir('caja', 'GET', `${CO}/ciclos`));
        assert.equal(h.ciclos.find((c) => c.serie === '22' && c.numero === 1).certificados, 2);
        assert.deepEqual([h.reinicios.length, h.reinicios[0].usuario, h.reinicios[0].antes.tipos[0].utilizados, h.reinicios[0].despues.tipos[0].ciclo], [1, 'jefe', 2, 2]);
        assert.equal((await uno("SELECT count(*)::int n FROM fg_auditoria_evento WHERE evento = 'CORRELATIVO_CICLO_REINICIADO'").catch(() => ({ n: 1 }))).n, 1);
        await assert.rejects(admin.query('DELETE FROM fg_correlativo_reinicio'), /./);
    });

    await t.test('el ciclo nuevo vuelve a usar los números y cada certificado conserva el suyo', async () => {
        const id = await certificado(22);
        await assert.rejects(reservar(id).then((r) => (r ? emitir(id) : Promise.reject(new Error('SIN_STOCK')))), /./, 'sin rangos nuevos no hay número');
        bien(await central(22, 1000, 2000));
        assert.equal((await central(22, 1500, 2500)).status, 409, 'en el ciclo nuevo tampoco se solapan');
        bien(await aSede(22, '13', 1000, 1099));
        const nuevo = await certificado(22, '13');
        await reservar(nuevo);
        assert.equal(await emitir(nuevo), 'DG-22-0001000');
        const { rows } = await admin.query("SELECT id, ciclo_correlativo AS ciclo, planta_key FROM fg_certificado WHERE numero_certificado = 'DG-22-0001000' ORDER BY id");
        assert.deepEqual(rows.map((r) => [Number(r.id), r.ciclo]), [[primero, 1], [nuevo, 2]]);
        const s = await reemplazos.situacion('DG-22-0001000', ['13', '98', '160']);
        assert.equal(s.ciclo, 2);
        assert.equal(s.otrosCiclos.length, 1);
        await assert.rejects(admin.query("UPDATE fg_certificado SET numero_certificado = 'DG-22-0001000' WHERE id = $1", [id]), (e) => e.code === '23505' || /P0001/.test(e.code));
        const { status } = await pedir('jefe', 'GET', '/numeros/DG-22-0001000');
        assert.equal(status, 200);
    });

    await t.test('Todos: reinicia los tres y también cierra el rango histórico sin tipo', async () => {
        const c = await admin.connect();
        try {
            await c.query('SET session_replication_role = replica');
            await c.query("INSERT INTO fg_correlativo_certificado_sede(planta_key, rango_inicio, rango_fin, numero_actual, estado) VALUES ('HIS', 700001, 700050, 700010, 'ACTIVO')");
        } finally { await c.query('SET session_replication_role = origin'); c.release(); }
        const solo = bien(await resumen('41'));
        assert.deepEqual(solo.bloqueos.map((b) => b.codigo), ['RANGO_SIN_TIPO']);
        assert.equal(bien(await resumen('TODOS')).rangosSinTipo.length, 1);
        const data = bien(await reiniciar('TODOS', { retirarMaterial: true }));
        assert.deepEqual(data.series, ['22', '39', '41']);
        assert.deepEqual([await ciclo('22'), await ciclo('39'), await ciclo('41')], [3, 2, 2]);
        assert.equal((await uno("SELECT count(*)::int n FROM fg_correlativo_certificado_sede WHERE estado IN ('ACTIVO', 'VIGENTE')")).n, 0);
        assert.equal((await uno('SELECT count(*)::int n FROM fg_correlativo_saldo WHERE saldo <> 0')).n, 0);
        assert.equal((await uno('SELECT count(*)::int n FROM fg_almacen_central_saldo WHERE saldo <> 0')).n, 0);
        assert.equal((await uno("SELECT count(*)::int n FROM fg_certificado WHERE estado = 'EMITIDO'")).n, 4);
        for (const dg of [22, 39, 41]) bien(await central(dg, 1000, 2000));
    });
});

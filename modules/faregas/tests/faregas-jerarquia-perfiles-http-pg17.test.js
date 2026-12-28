// Escalada de privilegios por HTTP directo: quien no es SISTEMAS no obtiene ese perfil ni administra esas cuentas.
// Sólo se ejecuta con FAREGAS_LAB_PORT y FAREGAS_KARDEX_LAB_DB=inspeccion contra un PostgreSQL 17 local y aislado.
const puerto = process.env.FAREGAS_LAB_PORT;
const activo = Boolean(puerto) && process.env.FAREGAS_KARDEX_LAB_DB === 'inspeccion';
if (activo) {
    Object.assign(process.env, { NODE_ENV: 'test', APP_DATABASE_ENVIRONMENT: 'DESARROLLO', DB_HOST: '127.0.0.1', DB_PORT: puerto,
        DB_NAME: 'inspeccion', DB_USER: 'faregas_app_user', DB_PASSWORD: 'lab', JWT_SECRET_FAREGAS: 'laboratorio' });
}
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

test('jerarquía del perfil SISTEMAS', { skip: !activo }, async (t) => {
    const jwt = require('jsonwebtoken');
    const db = require('../../../config/database');
    const admin = new Pool({ host: '127.0.0.1', port: puerto, user: 'faregas_sandbox', database: 'inspeccion' });
    const uno = async (sql, args) => (await admin.query(sql, args)).rows[0];
    assert.equal((await uno('SELECT host(inet_server_addr()) AS h')).h, '127.0.0.1');
    await admin.query(`
        INSERT INTO tipodocumentoidentidad VALUES ('dni') ON CONFLICT DO NOTHING;
        INSERT INTO pais VALUES ('pe') ON CONFLICT DO NOTHING; INSERT INTO departamento VALUES ('li') ON CONFLICT DO NOTHING;
        INSERT INTO provincia VALUES ('li') ON CONFLICT DO NOTHING; INSERT INTO distrito VALUES ('su') ON CONFLICT DO NOTHING;
        INSERT INTO fg_empresa (key, nombre) VALUES ('FAREGAS', 'Laboratorio') ON CONFLICT DO NOTHING;
        INSERT INTO fg_planta (key, nombre, empresa_key) VALUES ('98', 'SURCO', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil (clave, nombre, visible) VALUES ('SISTEMAS', 'Sistemas', TRUE), ('SOPORTE SISTEMAS', 'Soporte', TRUE), ('BASICO', 'Básico', TRUE), ('VACIO', 'Vacío', TRUE) ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave) VALUES ('SISTEMAS', 'MENU_USUARIOS'), ('SISTEMAS', 'MENU_AUDITORIA'), ('SOPORTE SISTEMAS', 'MENU_USUARIOS'),
            ('SOPORTE SISTEMAS', 'MENU_INICIO') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_planta (perfil_clave, planta_key) SELECT c, '98' FROM unnest(ARRAY['SISTEMAS', 'SOPORTE SISTEMAS', 'BASICO', 'VACIO']) c ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario (username, user_type, contrasenha, perfil_id, estado) VALUES ('l_soporte', 'LAB', 'x', 'SOPORTE SISTEMAS', TRUE), ('l_jefe', 'LAB', 'x', 'SISTEMAS', TRUE),
            ('l_otro', 'LAB', 'x', 'BASICO', TRUE), ('l_vacio', 'LAB', 'x', 'VACIO', TRUE) ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario_planta (usuario_username, plantas_key) SELECT u, '98' FROM unnest(ARRAY['l_soporte', 'l_jefe', 'l_otro', 'l_vacio']) u ON CONFLICT DO NOTHING;`);

    const express = require('express');
    const app = express();
    app.use(express.json());
    app.use('/api', require('../routes/faregas.routes'));
    const servidor = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
    t.after(async () => { await new Promise((ok) => servidor.close(ok)); await db.end(); await admin.end(); });
    const abrir = async (username, perfil) => {
        const jti = randomUUID();
        await admin.query(`INSERT INTO fg_usuario_sesion (usuario_username, session_jti, planta_key, access_expires_utc) VALUES ($1, $2, '98', now() + interval '2 days')`, [username, jti]);
        // El token dice lo que quiera: el perfil que cuenta es el de la base.
        const token = jwt.sign({ username, perfil_id: perfil, planta_key: '98', session_jti: jti, faregas_flow: 'authenticated' }, 'laboratorio', { expiresIn: '1h' });
        return async (metodo, ruta, body) => {
            const r = await fetch(`http://127.0.0.1:${servidor.address().port}/api/usuarios${ruta}`, { method: metodo,
                headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
            const texto = await r.text();
            return { status: r.status, body: texto ? JSON.parse(texto) : null };
        };
    };
    const soporte = await abrir('l_soporte', 'SISTEMAS');
    const jefe = await abrir('l_jefe', 'SISTEMAS');
    const perfilDe = async (u) => (await uno('SELECT perfil_id FROM fg_usuario WHERE username = $1', [u])).perfil_id;
    const negado = (r, codigo) => assert.deepEqual([r.status, r.body?.codigo], [403, codigo], JSON.stringify(r));
    const datos = (username, perfil_id, documento, extra = {}) => ({ username, perfil_id, estado: true, sedes: ['98'], user_type: 'USER', tipoDocumentoKey: 'dni',
        nroDocumento: documento, nombres: 'PRUEBA', apellidos: 'LABORATORIO',
        direccion: 'AV. LIMA 123', telefono: '999888777', email: `${username}@laboratorio.test`, paisKey: 'pe', departamentoKey: 'li', provinciaKey: 'li', distritoKey: 'su', ...extra });

    await t.test('soporte no se asigna SISTEMAS ni cambia su propio perfil', async () => {
        for (const usuario of ['l_soporte', 'L_SOPORTE']) negado(await soporte('PUT', `/${usuario}`, datos('l_soporte', 'SISTEMAS', '40000001')), 'PERFIL_SISTEMAS_RESTRINGIDO');
        negado(await soporte('PUT', '/l_soporte', datos('l_soporte', ' sistemas ', '40000001')), 'PERFIL_SISTEMAS_RESTRINGIDO');
        negado(await soporte('PUT', '/l_soporte', datos('l_soporte', ['SISTEMAS'], '40000001')), 'PERFIL_SISTEMAS_RESTRINGIDO');
        negado(await soporte('PUT', '/l_soporte', datos('l_soporte', 'BASICO', '40000001')), 'PERFIL_PROPIO_NO_MODIFICABLE');
        negado(await soporte('PUT', '/l_otro', datos('l_otro', 'SISTEMAS', '40000002')), 'PERFIL_SISTEMAS_RESTRINGIDO');
        negado(await soporte('POST', '/', datos('l_titere', 'SISTEMAS', '40000003', { password: 'Clave-Segura-2026!' })), 'PERFIL_SISTEMAS_RESTRINGIDO');
        assert.deepEqual([await perfilDe('l_soporte'), await perfilDe('l_otro')], ['SOPORTE SISTEMAS', 'BASICO']);
    });

    await t.test('soporte no administra una cuenta de SISTEMAS por ninguna ruta', async () => {
        const antes = await uno("SELECT * FROM fg_usuario WHERE username = 'l_jefe'");
        for (const [metodo, ruta, cuerpo] of [['PUT', '/l_jefe', datos('l_jefe', 'BASICO', '40000004')], ['PATCH', '/l_jefe/password', { password: 'Clave-Segura-2026!' }],
            ['POST', '/l_jefe/desactivar'], ['POST', '/l_jefe/activar'], ['DELETE', '/l_jefe'], ['POST', '/l_jefe/generar-credencial-temporal'],
            ['POST', '/l_jefe/revelar-credencial', {}], ['GET', '/l_jefe/credencial-asignada'], ['POST', '/mfa/reset-admin/L_JEFE', { motivo: 'x' }]]) {
            negado(await soporte(metodo, ruta, cuerpo), 'CUENTA_SISTEMAS_PROTEGIDA');
        }
        assert.deepEqual(await uno("SELECT * FROM fg_usuario WHERE username = 'l_jefe'"), antes);
    });

    await t.test('soporte no escala editando ni eliminando perfiles', async () => {
        negado(await soporte('PUT', '/perfiles/SISTEMAS', { nombre: 'Otro' }), 'PERFIL_SISTEMAS_RESTRINGIDO');
        negado(await soporte('PUT', '/perfiles/SOPORTE%20SISTEMAS', { nombre: 'Soporte', permisos: ['MENU_USUARIOS', 'MENU_INICIO', 'MENU_AUDITORIA'] }), 'PERMISOS_PERFIL_FUERA_DE_ALCANCE');
        negado(await soporte('POST', '/perfiles', { clave: 'NUEVO', nombre: 'Nuevo', permisos: ['MENU_AUDITORIA'] }), 'PERMISOS_PERFIL_FUERA_DE_ALCANCE');
        negado(await soporte('DELETE', '/perfiles/SOPORTE%20SISTEMAS', { nuevoPerfilClave: 'SISTEMAS' }), 'PERFIL_SISTEMAS_RESTRINGIDO');
        negado(await soporte('DELETE', '/perfiles/SOPORTE%20SISTEMAS', { nuevoPerfilClave: 'BASICO' }), 'PERFIL_PROPIO_NO_MODIFICABLE');
        negado(await soporte('DELETE', '/perfiles/VACIO', { nuevoPerfilClave: 'SISTEMAS' }), 'PERFIL_SISTEMAS_RESTRINGIDO');
        assert.equal(await perfilDe('l_soporte'), 'SOPORTE SISTEMAS');
        const { n } = await uno("SELECT count(*)::int AS n FROM fg_auditoria_acceso WHERE evento = 'CAMBIO_PERFIL_DENEGADO' AND username = 'l_soporte'");
        assert.equal(n, 20, 'cada intento de la jerarquía queda auditado');
    });

    await t.test('las funciones legítimas siguen: soporte edita sus datos y otras cuentas; SISTEMAS asigna SISTEMAS', async () => {
        const propio = await soporte('PUT', '/l_soporte', datos('l_soporte', undefined, '40000001'));
        assert.equal(propio.status, 200, JSON.stringify(propio));
        assert.equal(await perfilDe('l_soporte'), 'SOPORTE SISTEMAS');
        const otro = await abrir('l_otro', 'BASICO');
        const cambio = await soporte('PUT', '/l_otro', datos('l_otro', 'VACIO', '40000002'));
        assert.equal(cambio.status, 200, JSON.stringify(cambio));
        assert.equal(await perfilDe('l_otro'), 'VACIO');
        assert.equal((await otro('GET', '/nombres')).status, 401, 'al cambiar el perfil se cierran las sesiones de esa cuenta');
        const cambios = await uno("SELECT datos FROM fg_auditoria_acceso WHERE evento = 'PERFIL_USUARIO_CAMBIADO' ORDER BY id DESC LIMIT 1");
        assert.deepEqual([cambios.datos.perfilAnterior, cambios.datos.perfilNuevo], ['BASICO', 'VACIO']);
        assert.equal((await jefe('PUT', '/l_otro', datos('l_otro', 'SISTEMAS', '40000002'))).status, 200);
        assert.equal(await perfilDe('l_otro'), 'SISTEMAS');
        assert.equal((await soporte('GET', '/paginado')).status, 200);
    });
});

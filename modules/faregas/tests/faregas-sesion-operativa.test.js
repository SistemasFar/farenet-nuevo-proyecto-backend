const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');

process.env.NODE_ENV = 'test';
process.env.FAREGAS_DB_ENABLED = 'false';
process.env.JWT_SECRET_FAREGAS = 'secreto-sintetico-fg01-para-pruebas-locales';
const clave = process.env.JWT_SECRET_FAREGAS;

function simularModulo(ruta, exports) {
    const id = require.resolve(ruta);
    require.cache[id] = { id, filename: id, loaded: true, exports };
}

const sesiones = new Map();
let usuarioActivo = true;
let falloLectura = false;
let secuencia = 0;
let revocaciones = 0;
let permisos = ['MENU_USUARIOS', 'MENU_FACTURACION_CLIENTES', 'MENU_AUDITORIA'];
const respuesta = (rows = []) => ({ rows, rowCount: rows.length });
const vencimiento = () => new Date(Date.now() + 60000);
const crearSesion = (id, planta = '98') => sesiones.set(id, {
    isactive: true, revoked_at_utc: null, session_planta_key: planta, access_expires_utc: vencimiento()
});

const db = {
    async query(sql, args = []) {
        const usuario = { username: 'operador_qa', estado: usuarioActivo, perfil_id: 'PERFIL_QA', user_type: 'USER' };
        if (sql.includes('LEFT JOIN fg_usuario_sesion')) {
            if (falloLectura) throw new Error('detalle privado simulado');
            assert.match(sql, /s\.usuario_username = u\.username AND s\.session_jti = \$2/);
            assert.match(sql, /u\.username = \$1/);
            return args[0] === usuario.username ? respuesta([{ ...usuario, ...sesiones.get(args[1]) }]) : respuesta();
        }
        if (sql.includes('FROM fg_usuario WHERE') || sql.includes('FROM public.fg_usuario WHERE')) return respuesta([usuario]);
        if (/FROM (?:public\.)?fg_perfil_permiso/.test(sql)) {
            return respuesta(permisos.map(permiso_clave => ({ permiso_clave })));
        }
        if (sql.includes('UPDATE fg_usuario_sesion') && sql.includes('session_jti = $1')) {
            assert.equal(args[1], usuario.username);
            revocaciones++;
            const fila = sesiones.get(args[0]);
            if (!fila?.isactive) return respuesta();
            Object.assign(fila, { isactive: false, revoked_at_utc: new Date() });
            return respuesta([{ planta_key: fila.session_planta_key }]);
        }
        throw new Error('Consulta no esperada en simulación');
    }
};
simularModulo('../../../config/database', db);
simularModulo('../services/faregas-auditoria.service', { registrarEvento: async () => {} });
const stub = new Proxy({}, { get: () => (req, res) => res.json({ perfil: req.user.perfil_id }) });
simularModulo('../controllers/faregas-usuarios.controller', stub);
simularModulo('../controllers/faregas-clientes.controller', stub);
simularModulo('../controllers/faregas-auditoria.controller', stub);
simularModulo('../controllers/faregas-notificaciones.controller', stub);
simularModulo('../controllers/faregas-tarifas.controller', stub);
const auth = require('../services/faregas-auth.service');

function token(session_jti = 'A', extras = {}, opciones = { expiresIn: '1h' }) {
    return jwt.sign({
        username: 'operador_qa', perfil_id: 'PERFIL_OBSOLETO', faregas_flow: 'authenticated',
        planta_key: '98', session_jti, ...extras
    }, clave, opciones);
}

test('FG-01 en rutas reales de Express con PostgreSQL simulado', async t => {
    crearSesion('A');
    crearSesion('B');
    t.mock.method(auth, 'validarFaregas', async () => ({ valido: false }));
    t.mock.method(auth, 'validarAccesoPlanta', async (_usuario, _perfil, key) =>
        ['98', '99'].includes(key) ? { key } : null);
    t.mock.method(auth, 'getPermisosPorPerfil', async () => permisos);
    t.mock.method(auth, 'crearSesion', async (_usuario, planta) => {
        const session_jti = 'nueva-' + ++secuencia;
        crearSesion(session_jti, planta);
        return { session_jti };
    });

    const app = express();
    app.use(express.json());
    for (const ruta of ['usuarios', 'clientes', 'auditoria', 'notificaciones', 'tarifas', 'auth']) {
        app.use('/' + ruta, require('../routes/faregas-' + ruta + '.routes'));
    }
    const server = await new Promise(resolve => {
        const servidor = app.listen(0, '127.0.0.1', () => resolve(servidor));
    });
    t.after(() => new Promise(resolve => server.close(resolve)));
    const origen = 'http://127.0.0.1:' + server.address().port;
    const pedir = async (path, bearer, body) => {
        const res = await fetch(origen + path, {
            method: body ? 'POST' : 'GET',
            headers: { Authorization: 'Bearer ' + bearer, 'Content-Type': 'application/json' },
            body: body && JSON.stringify(body)
        });
        return { status: res.status, data: await res.json() };
    };
    const rutas = ['/usuarios', '/usuarios/perfiles', '/clientes', '/auditoria/accesos', '/notificaciones', '/tarifas'];
    await t.test('sesión activa, perfil vigente, permiso y sede', async () => {
        for (const ruta of rutas) {
            assert.deepEqual(await pedir(ruta, token()), { status: 200, data: { perfil: 'PERFIL_QA' } }, ruta);
        }
        assert.equal((await pedir('/auth/cambiar-planta', token(), { plantaKey: 'no-asignada' })).status, 403);
        permisos = [];
        assert.equal((await pedir('/usuarios/perfiles', token())).status, 403);
        assert.equal((await pedir('/clientes', token())).status, 403);
        permisos = ['MENU_USUARIOS', 'MENU_FACTURACION_CLIENTES', 'MENU_AUDITORIA'];
    });

    await t.test('JWT vencido, firma alterada, sin expiración o sin vínculo de sesión', async () => {
        const valido = token();
        const [cabecera, cuerpo, firma] = valido.split('.');
        const alterado = [cabecera, cuerpo, (firma[0] === 'A' ? 'B' : 'A') + firma.slice(1)].join('.');
        for (const bearer of [token('A', {}, { expiresIn: -1 }), alterado, token('A', {}, {}),
            token('A', { session_jti: undefined }), token('A', { planta_key: 'distinta' }), token('ausente')]) {
            assert.equal((await pedir('/usuarios', bearer)).status, 401);
        }
    });

    await t.test('anulación y vencimiento de sesión persistida; error de BD sanitizado', async () => {
        crearSesion('C');
        sesiones.get('C').revoked_at_utc = new Date();
        assert.equal((await pedir('/usuarios', token('C'))).status, 401);
        crearSesion('C');
        sesiones.get('C').access_expires_utc = new Date(0);
        assert.equal((await pedir('/usuarios', token('C'))).status, 401);
        usuarioActivo = false;
        assert.equal((await pedir('/usuarios', token())).status, 403);
        usuarioActivo = true;
        falloLectura = true;
        const error = await pedir('/usuarios', token());
        assert.deepEqual(error, { status: 503, data: { message: 'No se pudo verificar la sesión FAREGAS' } });
        falloLectura = false;
    });

    await t.test('logout bloquea las rutas protegidas y el cambio de sede para ese JWT; B conserva acceso', async () => {
        const a = token('A'), b = token('B');
        assert.equal((await pedir('/auth/logout', a, {})).status, 200);
        assert.equal(revocaciones, 1);
        for (const ruta of rutas) {
            assert.equal((await pedir(ruta, a)).status, 401, ruta);
            assert.equal((await pedir(ruta, b)).status, 200, ruta);
        }
        assert.equal((await pedir('/auth/cambiar-planta', a, { plantaKey: '99' })).status, 401);
        assert.equal(secuencia, 0);
        const cambio = await pedir('/auth/cambiar-planta', b, { plantaKey: '99' });
        assert.equal(cambio.status, 200);
        assert.equal((await pedir('/usuarios', cambio.data.accessToken)).status, 200);
    });

    await t.test('preselección sirve para confirmar sede y no autoriza operaciones', async () => {
        const preToken = jwt.sign({ username: 'operador_qa', faregas_flow: 'pre-select' }, clave, { expiresIn: '5m' });
        assert.equal((await pedir('/usuarios', preToken)).status, 403);
        assert.equal((await pedir('/usuarios/mfa/estado', preToken)).status, 403);
        assert.equal((await pedir('/auth/cambiar-planta', preToken, { plantaKey: '98' })).status, 403);
        const confirmacion = await pedir('/auth/confirmar-planta', preToken, { plantaKey: '98' });
        assert.equal(confirmacion.status, 200);
        assert.equal((await pedir('/usuarios/mfa/estado', confirmacion.data.accessToken)).status, 200);
    });
});

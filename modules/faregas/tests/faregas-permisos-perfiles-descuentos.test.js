const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

process.env.NODE_ENV = 'test';
process.env.FAREGAS_DB_ENABLED = 'false';
process.env.JWT_SECRET_FAREGAS = process.env.JWT_SECRET_FAREGAS || 'test-faregas-secret-permisos';

const db = require('../../../config/database');
const {
    PERMISOS_ORDINARIOS_POR_SUBMODULO,
    obtenerPermisosOrdinariosRevocables,
    tienePermisoFaregas
} = require('../services/faregas-autorizacion-permisos.service');
const { PERMISOS_SENSIBLES } = require('../services/faregas-permisos-sensibles.constants');
const { crearMiddlewarePermisoFaregas } = require('../middlewares/faregas-permisos.middleware');
const { createFaregasConfigPermissionGuards } = require('../middlewares/faregas-config-permissions.middleware');
const usuariosService = require('../services/faregas-usuarios.service');
const sensiblesService = require('../services/faregas-permisos-sensibles.service');
const descuentosRouter = require('../routes/faregas-descuentos.routes');

const resultado = (rows = []) => ({ rows, rowCount: rows.length });

const makePermissionDb = ({ profiles = {}, grants = {} } = {}) => ({
    async query(sql, params) {
        if (/FROM (?:public\.)?fg_usuario/i.test(sql)) {
            const user = profiles[params[0]];
            return resultado(user ? [{ username: params[0], perfil_id: user.profile, estado: user.active !== false }] : []);
        }
        if (/FROM (?:public\.)?fg_perfil_permiso/i.test(sql)) {
            const list = grants[params[0]] || [];
            return resultado(list.map((permiso_clave) => ({ permiso_clave })));
        }
        return resultado();
    }
});

const invokeGuard = async (middleware, username, tokenProfile = 'OBSOLETO') => {
    const out = { statusCode: null, body: null, next: false, req: { user: { username, perfil_id: tokenProfile } } };
    const res = {
        status(code) { out.statusCode = code; return this; },
        json(body) { out.body = body; return this; }
    };
    await middleware(out.req, res, () => { out.next = true; });
    return out;
};

// Ejecuta los middlewares de una ruta real de Express (auth + permiso) sin invocar controlador final
const ejecutarMiddlewaresRuta = async (router, method, routePath, { token, perfilDb, permisosDb }) => {
    const authLayers = router.stack.filter((layer) => !layer.route);
    const routeLayer = router.stack.find(
        (layer) => layer.route && layer.route.path === routePath && layer.route.methods[method.toLowerCase()]
    );
    assert.ok(routeLayer, `Debe existir la ruta ${method} ${routePath}`);
    // Todos los middlewares excepto el controlador final
    const routeMiddlewares = routeLayer.route.stack.slice(0, -1).map((item) => item.handle);
    const chain = [...authLayers.map((item) => item.handle), ...routeMiddlewares];

    const originalQuery = db.query;
    db.query = async (sql, params) => {
        if (sql.includes('LEFT JOIN fg_usuario_sesion')) {
            return resultado([{ username: params[0], perfil_id: perfilDb, estado: true, isactive: true, revoked_at_utc: null, session_planta_key: '98', access_expires_utc: new Date(Date.now() + 60000) }]);
        }
        if (/FROM (?:public\.)?fg_usuario/i.test(sql)) {
            return resultado([{ username: params[0], perfil_id: perfilDb, estado: true }]);
        }
        if (/FROM (?:public\.)?fg_perfil_permiso/i.test(sql)) {
            return resultado((permisosDb || []).map((permiso_clave) => ({ permiso_clave })));
        }
        return resultado();
    };

    const req = {
        method: method.toUpperCase(),
        url: routePath,
        headers: { authorization: `Bearer ${token}` }
    };
    const out = { statusCode: 200, body: null, reachedController: false };
    const res = {
        status(code) { out.statusCode = code; return this; },
        json(body) { out.body = body; return this; }
    };

    try {
        let idx = 0;
        const runNext = async () => {
            if (idx >= chain.length) {
                out.reachedController = true;
                return;
            }
            const fn = chain[idx++];
            let nextCalled = false;
            await fn(req, res, () => { nextCalled = true; });
            if (nextCalled) {
                await runNext();
            }
        };
        await runNext();
        return out;
    } finally {
        db.query = originalQuery;
    }
};

const firmarToken = (username, perfilId, permisosToken = []) => jwt.sign(
    { username, perfil_id: perfilId, planta_key: '98', session_jti: 'sesion-qa', permisos: permisosToken, faregas_flow: 'authenticated' },
    process.env.JWT_SECRET_FAREGAS,
    { expiresIn: '1h' }
);

const RUTAS_ADMIN_DESCUENTOS = [
    ['GET', '/maestros'],
    ['GET', '/'],
    ['POST', '/'],
    ['GET', '/:id'],
    ['PUT', '/:id'],
    ['PATCH', '/:id/estado'],
    ['GET', '/:id/impacto'],
    ['DELETE', '/:id'],
    ['PUT', '/:id/reglas'],
    ['GET', '/:id/codigos'],
    ['POST', '/:id/codigos/lote'],
    ['POST', '/:id/codigos/importar'],
    ['POST', '/:id/codigos'],
    ['PUT', '/codigos/:id'],
    ['PATCH', '/codigos/:id/estado']
];

const RUTAS_OPERATIVAS_DESCUENTOS = [
    ['POST', '/consultar'],
    ['GET', '/borradores/:certificadoId/disponibles'],
    ['GET', '/borradores/:certificadoId'],
    ['PUT', '/borradores/:certificadoId/aplicar'],
    ['DELETE', '/borradores/:certificadoId/aplicar']
];

test('1. SUPERVISOR con MENU_DESCUENTOS habilitado accede a todas las operaciones normales de Descuentos sin clave legacy', async () => {
    assert.equal(tienePermisoFaregas(['MENU_DESCUENTOS'], 'DESCUENTOS_ADMINISTRAR'), true);
    const token = firmarToken('sup_surco', 'SUPERVISOR', ['MENU_INICIO']); // incluso si el JWT fuera previo al cambio

    for (const [method, routePath] of RUTAS_ADMIN_DESCUENTOS) {
        const res = await ejecutarMiddlewaresRuta(descuentosRouter, method, routePath, {
            token,
            perfilDb: 'SUPERVISOR',
            permisosDb: ['MENU_DESCUENTOS']
        });
        assert.equal(res.reachedController, true, `SUPERVISOR con MENU_DESCUENTOS debe acceder a ${method} ${routePath}`);
        assert.equal(res.statusCode, 200);
    }
});

test('2. SUPERVISOR sin MENU_DESCUENTOS es denegado en toda la API de Descuentos incluso con clave legacy DESCUENTOS_ADMINISTRAR', async () => {
    const token = firmarToken('sup_surco', 'SUPERVISOR', ['MENU_DESCUENTOS']); // incluso si el JWT estuviera desactualizado

    for (const [method, routePath] of RUTAS_ADMIN_DESCUENTOS) {
        const resSinNada = await ejecutarMiddlewaresRuta(descuentosRouter, method, routePath, {
            token,
            perfilDb: 'SUPERVISOR',
            permisosDb: ['MENU_INICIO']
        });
        assert.equal(resSinNada.reachedController, false, `Debe bloquear ${method} ${routePath} sin MENU_DESCUENTOS`);
        assert.equal(resSinNada.statusCode, 403);
        assert.equal(resSinNada.body?.message, 'No tiene permisos para administrar descuentos.');

        const resSoloLegacy = await ejecutarMiddlewaresRuta(descuentosRouter, method, routePath, {
            token,
            perfilDb: 'SUPERVISOR',
            permisosDb: ['MENU_INICIO', 'DESCUENTOS_ADMINISTRAR']
        });
        assert.equal(resSoloLegacy.reachedController, false, `Clave legacy sin MENU_DESCUENTOS debe bloquear ${method} ${routePath}`);
        assert.equal(resSoloLegacy.statusCode, 403);
    }

    // Rutas operativas de borrador requieren MENU_INICIO (no MENU_DESCUENTOS)
    for (const [method, routePath] of RUTAS_OPERATIVAS_DESCUENTOS) {
        const conInicio = await ejecutarMiddlewaresRuta(descuentosRouter, method, routePath, {
            token,
            perfilDb: 'SUPERVISOR',
            permisosDb: ['MENU_INICIO']
        });
        assert.equal(conInicio.reachedController, true, `MENU_INICIO debe permitir ${method} ${routePath}`);

        const sinInicio = await ejecutarMiddlewaresRuta(descuentosRouter, method, routePath, {
            token,
            perfilDb: 'SUPERVISOR',
            permisosDb: ['MENU_DESCUENTOS']
        });
        assert.equal(sinInicio.reachedController, false, `Sin MENU_INICIO debe bloquear ${method} ${routePath}`);
        assert.equal(sinInicio.statusCode, 403);
    }
});

test('3. OPERADOR, CONTADOR y SISTEMAS respetan estrictamente sus permisos individuales sin bypass por nombre de perfil', async () => {
    const tokenOp = firmarToken('operador1', 'OPERADOR');
    const tokenCont = firmarToken('contador1', 'CONTADOR');
    const tokenSist = firmarToken('sistemas1', 'SISTEMAS');

    // OPERADOR sin MENU_DESCUENTOS -> bloqueado en descuentos, permitido en ventas/inicio
    const opDesc = await ejecutarMiddlewaresRuta(descuentosRouter, 'GET', '/', {
        token: tokenOp,
        perfilDb: 'OPERADOR',
        permisosDb: ['MENU_INICIO', 'MENU_CHIPS', 'MENU_CHIPS_VENTAS']
    });
    assert.equal(opDesc.statusCode, 403);

    // CONTADOR con MENU_CONFIGURACION_TARIFAS y sin MENU_DESCUENTOS -> permitido en tarifas, bloqueado en descuentos y empresas
    const contDesc = await ejecutarMiddlewaresRuta(descuentosRouter, 'GET', '/', {
        token: tokenCont,
        perfilDb: 'CONTADOR',
        permisosDb: ['MENU_FACTURACION_COMPROBANTES', 'MENU_CONFIGURACION_TARIFAS']
    });
    assert.equal(contDesc.statusCode, 403);

    const cfgDb = makePermissionDb({
        profiles: { contador1: { profile: 'CONTADOR' }, sistemas1: { profile: 'SISTEMAS' } },
        grants: {
            CONTADOR: ['MENU_FACTURACION_COMPROBANTES', 'MENU_CONFIGURACION_TARIFAS'],
            SISTEMAS: ['MENU_USUARIOS', 'MENU_CONFIGURACION_SEDES']
        }
    });
    const cfgGuards = createFaregasConfigPermissionGuards(cfgDb);
    assert.equal((await invokeGuard(cfgGuards.requireConfigTarifasPerm, 'contador1')).next, true);
    assert.equal((await invokeGuard(cfgGuards.requireConfigEmpresasPerm, 'contador1')).statusCode, 403);

    // SISTEMAS sin MENU_DESCUENTOS -> 403 (sin bypass por rol)
    const sistSinDesc = await ejecutarMiddlewaresRuta(descuentosRouter, 'GET', '/', {
        token: tokenSist,
        perfilDb: 'SISTEMAS',
        permisosDb: ['MENU_USUARIOS', 'MENU_CONFIGURACION_SEDES']
    });
    assert.equal(sistSinDesc.statusCode, 403);

    // SISTEMAS con MENU_DESCUENTOS -> 200
    const sistConDesc = await ejecutarMiddlewaresRuta(descuentosRouter, 'POST', '/', {
        token: tokenSist,
        perfilDb: 'SISTEMAS',
        permisosDb: ['MENU_USUARIOS', 'MENU_DESCUENTOS']
    });
    assert.equal(sistConDesc.reachedController, true);
});

test('4. Editar Perfil aplica altas y revocaciones correctamente (incluye limpieza de claves ordinarias legacy sin alterar otros modulos)', async (t) => {
    t.mock.method(sensiblesService, 'verificarAutorizacionPerfiles', async () => ({
        username: 'admin-qa', permisos: new Set(['MENU_USUARIOS', 'MENU_DESCUENTOS'])
    }));

    const catalogo = [
        'MENU_INICIO', 'MENU_DESCUENTOS', 'MENU_CONFIGURACION_SEDES',
        'MENU_CONFIGURACION_TARIFAS', 'MENU_CHIPS_INVENTARIO', 'MENU_CHIPS_VENTAS'
    ].map((clave) => ({ clave, nombre: clave, modulo: 'MENU', activo: true }));

    const estadoSupervisor = new Set([
        'MENU_INICIO',
        'MENU_CONFIGURACION_SEDES',
        'CONFIGURACION_SEDES',
        'MENU_CONFIGURACION_TARIFAS',
        'CONFIGURACION_TARIFAS',
        'MENU_CHIPS_INVENTARIO',
        'MENU_CHIPS_VENTAS',
        'CHIPS_VER',
        'CHIPS_INGRESAR',
        'DESCUENTOS_ADMINISTRAR'
    ]);

    const client = {
        async query(sql, args = []) {
            const stmt = sql.trim();
            if (stmt.includes('SELECT 1 FROM fg_perfil WHERE clave')) return resultado([{}]);
            if (stmt.includes('FROM fg_permiso')) {
                return resultado(catalogo.filter((row) => args[0].includes(row.clave)));
            }
            if (stmt.startsWith('SELECT permiso_clave') || stmt.startsWith('SELECT pp.permiso_clave')) {
                return resultado([...estadoSupervisor]
                    .filter((clave) => args[1].includes(clave))
                    .map((permiso_clave) => ({ permiso_clave })));
            }
            if (stmt.startsWith('DELETE FROM fg_perfil_permiso')) {
                for (const clave of args[1]) estadoSupervisor.delete(clave);
            } else if (stmt.startsWith('INSERT INTO fg_perfil_permiso')) {
                for (const clave of [args[1]].flat()) estadoSupervisor.add(clave);
            }
            return resultado();
        },
        release() {}
    };
    t.mock.method(db, 'connect', async () => client);

    // A) Habilitar MENU_DESCUENTOS desde Editar Perfil
    await usuariosService.actualizarPerfil('SUPERVISOR', { permisos: ['MENU_DESCUENTOS'] });
    assert.equal(estadoSupervisor.has('MENU_DESCUENTOS'), true);

    const token = firmarToken('sup_surco', 'SUPERVISOR', []);
    const accesoActivo = await ejecutarMiddlewaresRuta(descuentosRouter, 'GET', '/maestros', {
        token, perfilDb: 'SUPERVISOR', permisosDb: [...estadoSupervisor]
    });
    assert.equal(accesoActivo.reachedController, true);

    // B) Deshabilitar MENU_DESCUENTOS, MENU_CONFIGURACION_TARIFAS y MENU_CHIPS_INVENTARIO
    await usuariosService.actualizarPerfil('SUPERVISOR', {
        permisosRevocados: ['MENU_DESCUENTOS', 'MENU_CONFIGURACION_TARIFAS', 'MENU_CHIPS_INVENTARIO']
    });

    // Se retiraron los módulos y sus claves ordinarias legacy exclusivas
    assert.equal(estadoSupervisor.has('MENU_DESCUENTOS'), false);
    assert.equal(estadoSupervisor.has('DESCUENTOS_ADMINISTRAR'), false);
    assert.equal(estadoSupervisor.has('MENU_CONFIGURACION_TARIFAS'), false);
    assert.equal(estadoSupervisor.has('CONFIGURACION_TARIFAS'), false);
    assert.equal(estadoSupervisor.has('MENU_CHIPS_INVENTARIO'), false);
    assert.equal(estadoSupervisor.has('CHIPS_INGRESAR'), false);

    // Se conservaron intactos los demás módulos y CHIPS_VER (respaldado por MENU_CHIPS_VENTAS)
    assert.equal(estadoSupervisor.has('MENU_INICIO'), true);
    assert.equal(estadoSupervisor.has('MENU_CONFIGURACION_SEDES'), true);
    assert.equal(estadoSupervisor.has('CONFIGURACION_SEDES'), true);
    assert.equal(estadoSupervisor.has('MENU_CHIPS_VENTAS'), true);
    assert.equal(estadoSupervisor.has('CHIPS_VER'), true);

    // Acceso a Descuentos queda bloqueado inmediatamente
    const accesoRevocado = await ejecutarMiddlewaresRuta(descuentosRouter, 'GET', '/maestros', {
        token, perfilDb: 'SUPERVISOR', permisosDb: [...estadoSupervisor]
    });
    assert.equal(accesoRevocado.statusCode, 403);
});

test('5 y 6. Permisos de modulo no escalan a otros modulos ni a permisos sensibles protegidos', async () => {
    // MENU_DESCUENTOS no concede ningún otro módulo ni ningún permiso sensible
    const permsSoloDescuentos = new Set(['MENU_DESCUENTOS']);
    for (const otroModulo of [
        'MENU_INICIO', 'MENU_DASHBOARD', 'MENU_USUARIOS', 'MENU_AUDITORIA',
        'MENU_CHIPS_INVENTARIO', 'MENU_CHIPS_VENTAS', 'MENU_FACTURACION_COMPROBANTES',
        'CONFIGURACION_SEDES', 'CONFIGURACION_TARIFAS', 'CONFIGURACION_EMPRESAS',
        'DASHBOARD_EXPORTAR', 'DASHBOARD_GLOBAL'
    ]) {
        assert.equal(tienePermisoFaregas(permsSoloDescuentos, otroModulo), false, `MENU_DESCUENTOS no debe otorgar ${otroModulo}`);
    }

    // Ningún permiso de navegación/módulo otorga permisos sensibles
    const todosLosMenus = Object.keys(PERMISOS_ORDINARIOS_POR_SUBMODULO).concat([
        'MENU_INICIO', 'MENU_DASHBOARD', 'MENU_USUARIOS', 'MENU_AUDITORIA',
        'MENU_FACTURACION_SERIES', 'MENU_FACTURACION_COMPROBANTES', 'MENU_FACTURACION_CLIENTES'
    ]);
    for (const sensible of PERMISOS_SENSIBLES) {
        assert.equal(tienePermisoFaregas(todosLosMenus, sensible), false, `Los menús ordinarios no deben otorgar el permiso sensible ${sensible}`);
    }

    // Helper puro de revocación respeta permisos compartidos
    assert.deepEqual(
        obtenerPermisosOrdinariosRevocables(['MENU_CHIPS_INVENTARIO'], ['MENU_CHIPS_VENTAS']).sort(),
        ['CHIPS_BAJA', 'CHIPS_INGRESAR', 'CHIPS_TRANSFERIR']
    );
    assert.deepEqual(
        obtenerPermisosOrdinariosRevocables(['MENU_CHIPS_INVENTARIO', 'MENU_CHIPS_VENTAS'], []).sort(),
        ['CHIPS_BAJA', 'CHIPS_INGRESAR', 'CHIPS_TRANSFERIR', 'CHIPS_VENDER', 'CHIPS_VER']
    );

    // Middleware de permiso sensible sigue exigiendo el permiso explícito
    const dbSensible = makePermissionDb({
        profiles: { sup_surco: { profile: 'SUPERVISOR' } },
        grants: { SUPERVISOR: ['MENU_DESCUENTOS', 'MENU_INICIO', 'MENU_CHIPS_VENTAS'] }
    });
    const guardAnular = crearMiddlewarePermisoFaregas(dbSensible, {
        allOf: ['MENU_CHIPS_VENTAS', 'FAREGAS_ANULAR_COMPROBANTE']
    });
    assert.equal((await invokeGuard(guardAnular, 'sup_surco')).statusCode, 403);
});

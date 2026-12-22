const assert = require('node:assert/strict');
const path = require('node:path');

process.env.NODE_ENV = 'test';
process.env.FAREGAS_DB_ENABLED = 'false';
process.env.NUBEFACT_ENABLED = 'false';
process.env.NUBEFACT_SIMULATION_ENABLED = 'false';
process.env.JWT_SECRET_FAREGAS = 'fixture-local-para-prueba-de-rutas';

const root = path.resolve(process.argv[2] || process.cwd());
const fromRoot = name => require(path.join(root, name));
const db = fromRoot('config/database');
const rutas = name => fromRoot('modules/faregas/routes/faregas-' + name + '.routes');

const casos = [
    [rutas('config'), '/series/maestro', 'MENU_FACTURACION_SERIES'],
    [rutas('clientes'), '/', 'MENU_FACTURACION_CLIENTES'],
    [rutas('certificados'), '/facturacion/admin/documentos', 'MENU_FACTURACION_COMPROBANTES']
];

const roles = {
    SOLO_COMPROBANTES: ['MENU_FACTURACION_COMPROBANTES'],
    SOLO_SERIES: ['MENU_FACTURACION_SERIES'],
    SOLO_CLIENTES: ['MENU_FACTURACION_CLIENTES'],
    COMPLETO: casos.map(x => x[2]),
    SIN_ACCESO: ['MENU_FACTURACION']
};

db.query = async (sql, [key]) => {
    const rows = sql.includes('FROM public.fg_usuario')
        ? [{ username: key, perfil_id: key, estado: true }]
        : sql.includes('FROM public.fg_perfil_permiso')
            ? roles[key].map(permiso_clave => ({ permiso_clave }))
            : assert.fail('Consulta inesperada en un guard de solo lectura');
    return { rows, rowCount: rows.length };
};

(async () => {
    for (const [router, url, permiso] of casos) {
        const layer = router.stack.find(item => item.route?.path === url && item.route.methods.get);
        assert.ok(layer, 'Ruta GET no registrada: ' + url);
        const guard = layer.route.stack.at(-2).handle;
        for (const [perfil, autorizados] of Object.entries(roles)) {
            let status = 200;
            let next = false;
            const res = { status(code) { status = code; return this; }, json() {} };
            await guard({ user: { username: perfil, perfil_id: 'TOKEN_DESACTUALIZADO' } }, res, () => { next = true; });
            const permitido = autorizados.includes(permiso);
            assert.equal(next, permitido, perfil + ' ' + permiso);
            assert.equal(status, permitido ? 200 : 403, perfil + ' ' + permiso);
        }
    }
    console.log('15 verificaciones de los guards GET de la aplicación, sin PostgreSQL ni proveedor.');
})().catch(error => { console.error(error); process.exitCode = 1; });

const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.FAREGAS_DB_ENABLED = 'false';
const db = require('../../../config/database');
const usuarios = require('../services/faregas-usuarios.service');
const sensibles = require('../services/faregas-permisos-sensibles.service');

const resultado = (rows = []) => ({ rows, rowCount: rows.length });
const perfiles = ['ADMINISTRADOR', 'SISTEMAS', 'CAJERO', 'CERTIFICADOR', 'CONSULTA',
    'CONTADOR', 'JEFE_PLANTA', 'OPERADOR', 'SUPERVISOR'];
const catalogo = [
    'MENU_INICIO', 'MENU_DASHBOARD', 'MENU_USUARIOS', 'MENU_AUDITORIA',
    'MENU_DESCUENTOS', 'MENU_CHIPS', 'MENU_CONFIGURACION', 'MENU_FACTURACION',
    'MENU_FACTURACION_SERIES', 'MENU_FACTURACION_CLIENTES',
    'FAREGAS_NOTA_CREDITO_APROBAR', 'FAREGAS_SOLICITUD_APROBAR'
].map(clave => ({ clave, nombre: clave, modulo: 'FAREGAS', activo: true }));

test('catálogo devuelve menús vigentes en respaldos clasificados como FAREGAS', async (t) => {
    t.mock.method(db, 'query', async (sql, [claves]) => {
        assert.match(sql, /activo = TRUE/);
        return resultado(catalogo.filter(row => claves.includes(row.clave)));
    });
    assert.deepEqual(await usuarios.obtenerPermisos(), catalogo);
});

test('edición explícita conserva claves omitidas y sedes en los nueve perfiles', async (t) => {
    t.mock.method(sensibles, 'verificarAutorizacionPerfiles', async () => ({
        username: 'admin-qa', permisos: new Set(['MENU_USUARIOS'])
    }));
    const estado = new Map(perfiles.map(perfil => [perfil, new Set([
        'MENU_INICIO', 'MENU_FACTURACION_CLIENTES', 'FAREGAS_NOTA_CREDITO_APROBAR',
        'FAREGAS_SOLICITUD_APROBAR', 'CONFIGURACION_LEGACY_QA'
    ])]));
    const auditorias = [];
    const client = {
        async query(sql, args = []) {
            const statement = sql.trim();
            if (statement.includes('SELECT 1 FROM fg_perfil WHERE clave')) return resultado([{}]);
            if (statement.startsWith('SELECT clave, activo')) {
                return resultado(catalogo.filter(row => args[0].includes(row.clave)));
            }
            if (statement.includes('FROM fg_permiso') && statement.startsWith('SELECT clave')) {
                return resultado(catalogo.filter(row => args[0].includes(row.clave)));
            }
            if (statement.startsWith('SELECT permiso_clave') || statement.startsWith('SELECT pp.permiso_clave')) {
                return resultado([...estado.get(args[0])].filter(clave => args[1].includes(clave))
                    .map(permiso_clave => ({ permiso_clave })));
            }
            if (statement.startsWith('DELETE FROM fg_perfil_permiso')) {
                assert.match(statement, /permiso_clave = ANY/);
                for (const clave of args[1]) estado.get(args[0]).delete(clave);
            } else if (statement.startsWith('INSERT INTO fg_perfil_permiso')) {
                for (const clave of [args[1]].flat()) estado.get(args[0]).add(clave);
            } else if (statement.startsWith('INSERT INTO fg_auditoria_config')) {
                auditorias.push(JSON.parse(args[4]));
            } else {
                assert.ok(['BEGIN', 'COMMIT'].includes(statement) || statement.startsWith('UPDATE fg_perfil'), statement);
            }
            return resultado();
        },
        release() {}
    };
    t.mock.method(db, 'connect', async () => client);
    for (const perfil of perfiles) {
        await usuarios.actualizarPerfil(perfil, { permisos: ['MENU_FACTURACION_SERIES'] });
        assert.equal(estado.get(perfil).size, 6);
        await usuarios.actualizarPerfil(perfil, {
            permisosRevocados: ['MENU_FACTURACION_CLIENTES', 'FAREGAS_NOTA_CREDITO_APROBAR']
        });
        assert.deepEqual([...estado.get(perfil)].sort(), [
            'CONFIGURACION_LEGACY_QA', 'FAREGAS_SOLICITUD_APROBAR', 'MENU_FACTURACION_SERIES', 'MENU_INICIO'
        ]);
    }
    assert.equal(auditorias.length, perfiles.length);
    assert.ok(auditorias.every(item => item.revocados[0] === 'FAREGAS_NOTA_CREDITO_APROBAR'));
});

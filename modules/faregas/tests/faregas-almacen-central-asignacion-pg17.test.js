// Asignación inicial de los permisos del almacén central (SQL 4) contra PostgreSQL 17 aislado, con la 020 instalada.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');

const puerto = Number(process.env.FAREGAS_LAB_PORT), base = process.env.FAREGAS_KARDEX_LAB_DB;
const leer = (n) => fs.readFileSync(path.join(__dirname, '../database/migrations', `020_fg_almacen_central${n}.sql`), 'utf8');
const CHIPS = ['DISTRIBUIR', 'RECIBIR', 'VER'].map((a) => `FAREGAS_CHIPS_CENTRAL_${a}`);
const CORR = ['DISTRIBUIR', 'RECIBIR', 'VER'].map((a) => `FAREGAS_CORRELATIVOS_CENTRAL_${a}`);

test('asignación inicial según los permisos actuales', { skip: !puerto || !base }, async (t) => {
    const db = new Client({ host: '127.0.0.1', port: puerto, database: base, user: 'faregas_sandbox' });
    await db.connect();
    t.after(() => db.end());
    const PERFILES = { ZINV: ['MENU_CHIPS', 'MENU_CHIPS_INVENTARIO'], ZCORR: ['MENU_CONFIGURACION', 'MENU_CONFIGURACION_CORRELATIVOS'],
        ZCONF: ['MENU_CONFIGURACION', 'MENU_CONFIGURACION_SEDES'], ZVENTAS: ['MENU_CHIPS', 'MENU_CHIPS_VENTAS'],
        ZAMBOS: ['MENU_CHIPS_INVENTARIO', 'MENU_CONFIGURACION_CORRELATIVOS'], ZNADA: [] };
    for (const [p, claves] of Object.entries(PERFILES)) {
        await db.query('INSERT INTO fg_perfil(clave, nombre) VALUES ($1, $1)', [p]);
        await db.query('INSERT INTO fg_perfil_permiso(perfil_clave, permiso_clave) SELECT $1, unnest($2::text[])', [p, claves]);
    }
    const centrales = async (p) => (await db.query(`SELECT permiso_clave c FROM fg_perfil_permiso WHERE perfil_clave = $1 AND permiso_clave LIKE '%\\_CENTRAL\\_%' ORDER BY 1`, [p])).rows.map((r) => r.c);
    const resto = async () => (await db.query(`SELECT (SELECT json_agg(x ORDER BY x.perfil_clave, x.permiso_clave) FROM fg_perfil_permiso x WHERE permiso_clave NOT LIKE '%\\_CENTRAL\\_%') p,
        (SELECT json_agg(x ORDER BY x.perfil_clave, x.planta_key) FROM fg_perfil_planta x) s`)).rows[0];
    const antes = await resto();

    await t.test('cada perfil recibe solo lo de sus módulos; Configuración o Ventas solas no entregan nada', async () => {
        await db.query(leer('_primera_asignacion'));
        assert.deepEqual(await centrales('ZINV'), CHIPS);
        assert.deepEqual(await centrales('ZCORR'), CORR);
        assert.deepEqual(await centrales('ZAMBOS'), [...CHIPS, ...CORR]);
        for (const p of ['ZCONF', 'ZVENTAS', 'ZNADA']) assert.deepEqual(await centrales(p), [], p);
        // La misma regla se cumple en todos los perfiles reales, se llamen como se llamen.
        const { rows } = await db.query(`SELECT p.clave FROM fg_perfil p WHERE
            (SELECT count(*) FROM fg_perfil_permiso x WHERE x.perfil_clave = p.clave AND x.permiso_clave LIKE 'FAREGAS\\_CHIPS\\_CENTRAL\\_%')
              <> 3 * (SELECT count(*) FROM fg_perfil_permiso x WHERE x.perfil_clave = p.clave AND x.permiso_clave = 'MENU_CHIPS_INVENTARIO')
            OR (SELECT count(*) FROM fg_perfil_permiso x WHERE x.perfil_clave = p.clave AND x.permiso_clave LIKE 'FAREGAS\\_CORRELATIVOS\\_CENTRAL\\_%')
              <> 3 * (SELECT count(*) FROM fg_perfil_permiso x WHERE x.perfil_clave = p.clave AND x.permiso_clave = 'MENU_CONFIGURACION_CORRELATIVOS')`);
        assert.deepEqual(rows, []);
    });
    await t.test('los demás permisos y las sedes de cada perfil quedan idénticos, y hay constancia', async () => {
        assert.deepEqual(await resto(), antes);
        const { rows } = await db.query(`SELECT datos FROM fg_auditoria_acceso WHERE evento = 'ASIGNACION_INICIAL_ALMACEN_CENTRAL'`);
        assert.equal(rows.length, 1);
        assert.deepEqual(rows[0].datos.permisosAgregados.ZINV, CHIPS);
    });
    await t.test('repetirlo no devuelve un permiso desactivado a mano', async () => {
        await db.query(`DELETE FROM fg_perfil_permiso WHERE perfil_clave = 'ZINV' AND permiso_clave = 'FAREGAS_CHIPS_CENTRAL_DISTRIBUIR'`);
        await db.query(leer('_primera_asignacion'));
        assert.deepEqual(await centrales('ZINV'), CHIPS.slice(1));
    });
    await t.test('la reversión retira solo los seis permisos, y una reinstalación puede volver a asignar', async () => {
        await db.query(leer('_reversion'));
        assert.deepEqual(await resto(), antes);
        assert.deepEqual(await centrales('ZAMBOS'), []);
        await assert.rejects(db.query(leer('_primera_asignacion')), /FG020_MIGRACION_REQUERIDA/);
        await db.query('ROLLBACK');
        await db.query(leer(''));
        await db.query(leer('_primera_asignacion'));
        assert.deepEqual(await centrales('ZINV'), CHIPS);
        assert.deepEqual(await resto(), antes);
    });
});

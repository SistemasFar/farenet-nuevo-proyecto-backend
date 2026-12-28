// Guardado real de precios del catálogo. Sólo con FAREGAS_LAB_PORT y FAREGAS_KARDEX_LAB_DB=inspeccion (PostgreSQL 17 local y aislado).
const puerto = process.env.FAREGAS_LAB_PORT;
const activo = Boolean(puerto) && process.env.FAREGAS_KARDEX_LAB_DB === 'inspeccion';
if (activo) {
    Object.assign(process.env, { NODE_ENV: 'test', APP_DATABASE_ENVIRONMENT: 'DESARROLLO', DB_HOST: '127.0.0.1', DB_PORT: puerto,
        DB_NAME: 'inspeccion', DB_USER: 'faregas_app_user', DB_PASSWORD: 'lab' });
}
const test = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');

test('el catálogo guarda precios calculados y no toca tarifas ni productos sin cambios', { skip: !activo }, async (t) => {
    const db = require('../../../config/database');
    const { _private } = require('../controllers/faregas-productos.controller');
    const productos = require('../services/faregas-productos.service');
    const admin = new Pool({ host: '127.0.0.1', port: puerto, user: 'faregas_sandbox', database: 'inspeccion' });
    t.after(async () => { await db.end(); await admin.end(); });
    const { rows: [categoria] } = await admin.query("INSERT INTO fg_categoria_servicio(codigo, nombre) VALUES ('LABP', 'LABP') RETURNING id");
    const base = { codigo_sku: 'LAB-PRECIO', descripcion: 'LAB', unidad: 'NIU', categoria_id: categoria.id, tipo_afectacion_igv: '10' };
    const leer = async (id) => (await admin.query('SELECT precio_unitario::float AS sin, precio_referencia::float AS venta, valor_referencial_unitario::float AS ref FROM fg_producto_facturacion WHERE id = $1', [id])).rows[0];

    const id = await productos.crear(_private.normalizar({ ...base, precio_referencia: 40 }, { crear: true }), 'lab', '::1');
    assert.deepEqual(await leer(id), { sin: 33.9, venta: 40, ref: 40 });
    await productos.editar(id, _private.normalizar({ ...base, precio_referencia: 59, precio_unitario: 50, valor_referencial_unitario: 59 }), 'lab', '::1');
    assert.deepEqual(await leer(id), { sin: 50, venta: 59, ref: 59 });
    await assert.rejects(productos.editar(id, _private.normalizar({ ...base, precio_referencia: 40, precio_unitario: 40 }), 'lab', '::1'), { status: 400 });
    assert.deepEqual(await leer(id), { sin: 50, venta: 59, ref: 59 });
    await productos.editar(id, _private.normalizar({ ...base, tipo_afectacion_igv: '20', precio_referencia: 59 }), 'lab', '::1');
    assert.deepEqual(await leer(id), { sin: 59, venta: 59, ref: 59 });

    // Producto antiguo con importes propios: cambiar la descripción no los recalcula.
    await admin.query('UPDATE fg_producto_facturacion SET precio_unitario = 60, precio_referencia = 60, valor_referencial_unitario = NULL, tipo_afectacion_igv = $2 WHERE id = $1', [id, '10']);
    await productos.editar(id, _private.normalizar({ ...base, descripcion: 'LAB 2', precio_unitario: 60, precio_referencia: 60, valor_referencial_unitario: null }), 'lab', '::1');
    assert.deepEqual(await leer(id), { sin: 60, venta: 60, ref: null });
});

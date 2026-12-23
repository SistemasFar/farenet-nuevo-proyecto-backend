// El panel principal muestra todos los certificados de la sede y del periodo, los haya hecho quien los haya hecho.
// PostgreSQL 17 local y aislado: solo con FAREGAS_LAB_PORT y FAREGAS_KARDEX_LAB_DB=inspeccion.
const puerto = process.env.FAREGAS_LAB_PORT;
const activo = Boolean(puerto) && process.env.FAREGAS_KARDEX_LAB_DB === 'inspeccion';
if (activo) {
    Object.assign(process.env, {
        NODE_ENV: 'test', APP_DATABASE_ENVIRONMENT: 'DESARROLLO', JWT_SECRET_FAREGAS: 'laboratorio',
        DB_HOST: '127.0.0.1', DB_PORT: puerto, DB_NAME: 'inspeccion', DB_USER: 'faregas_app_user', DB_PASSWORD: 'lab'
    });
}
const test = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');

test('el panel muestra el historial completo de la sede', { skip: !activo }, async (t) => {
    const db = require('../../../config/database');
    const auth = require('../services/faregas-auth.service');
    const certificados = require('../services/faregas-certificados.service');
    const impacto = require('../services/faregas-productos-impacto.service');
    const admin = new Pool({ host: '127.0.0.1', port: puerto, user: 'faregas_sandbox', database: 'inspeccion' });
    t.after(async () => { await admin.end(); await db.end(); });
    t.mock.method(auth, 'getPlantasPorUsuario', async () => [{ key: 'HP1' }]);
    // 24 emitidos por tres personas, sin titular, comprobante ni tarifa; 2 anulados; 1 de noviembre y 5 de otra sede.
    await admin.query(`INSERT INTO fg_empresa (key, nombre) VALUES ('FAREGAS', 'Laboratorio') ON CONFLICT DO NOTHING;
        INSERT INTO fg_planta (key, nombre, empresa_key) VALUES ('HP1', 'SEDE HISTORIAL', 'FAREGAS'), ('HP2', 'OTRA SEDE', 'FAREGAS');
        INSERT INTO fg_usuario (username, user_type, contrasenha, perfil_id, estado)
        SELECT 'historial_' || n, 'LAB', 'x', 'OPERADOR', TRUE FROM generate_series(1, 3) n;
        INSERT INTO fg_certificado (tipo_certificado_clave, planta_key, estado, usuario_creacion, numero_certificado, fecha_emision, fecha_creacion)
        SELECT 'GLP_ANUAL', 'HP1', CASE WHEN n > 24 THEN 'ANULADO' ELSE 'EMITIDO' END, 'historial_' || (n % 3 + 1),
               'DG-41-9' || lpad(n::text, 5, '0'), DATE '2026-12-01' + (n % 23), TIMESTAMP '2026-12-01 10:00' + n * INTERVAL '1 hour'
        FROM generate_series(1, 26) n;
        INSERT INTO fg_certificado (tipo_certificado_clave, planta_key, estado, usuario_creacion, numero_certificado, fecha_emision)
        SELECT 'GLP_ANUAL', 'HP2', 'EMITIDO', 'historial_1', 'DG-41-8' || lpad(n::text, 5, '0'), DATE '2026-12-10' FROM generate_series(1, 5) n;
        INSERT INTO fg_certificado (tipo_certificado_clave, planta_key, estado, usuario_creacion, numero_certificado, fecha_emision)
        VALUES ('GLP_ANUAL', 'HP1', 'EMITIDO', 'historial_1', 'DG-41-700001', DATE '2026-11-30')`);
    // Creado a las 9 p. m. de Lima del 23: en una base que trabaja en UTC ya es el 24.
    await admin.query(`INSERT INTO fg_certificado (tipo_certificado_clave, planta_key, estado, usuario_creacion, fecha_creacion)
        VALUES ('GLP_ANUAL', 'HP1', 'BORRADOR', 'historial_2', TIMESTAMPTZ '2026-12-23 21:00-05'::timestamp)`);
    const diciembre = { fechaDesde: '2026-12-01', fechaHasta: '2026-12-23', estado: 'TODOS' };
    const consultar = (pagina, filtros = diciembre, texto = '', usuario = 'historial_1') => certificados.obtenerBorradores(
        pagina, 10, texto, { username: usuario, perfil_id: 'OPERADOR', planta_key: 'HP1' }, filtros
    );

    const paginas = [await consultar(1), await consultar(2), await consultar(3)];
    assert.deepEqual(paginas.map((p) => [p.total, p.totalPages, p.data.length]), [[27, 3, 10], [27, 3, 10], [27, 3, 7]]);
    assert.equal(new Set(paginas.flatMap((p) => p.data.map((c) => c.id))).size, 27, 'ninguno se repite entre páginas');
    assert.equal((await consultar(1, diciembre, '', 'historial_3')).total, 27, 'no depende de quien consulta');
    assert.equal((await consultar(1, { ...diciembre, estado: 'EMITIDO' })).total, 24);
    assert.equal((await consultar(1, { ...diciembre, estado: 'ANULADO' })).total, 2);
    assert.equal((await consultar(1, { ...diciembre, estado: 'BORRADOR' })).total, 1, 'el borrador de la noche es del 23');
    assert.equal((await consultar(1, { fechaDesde: '2026-12-24', fechaHasta: '2026-12-24' })).total, 0);
    assert.equal((await consultar(1, { fechaDesde: '2026-11-01', fechaHasta: '2026-12-23' })).total, 28);
    assert.equal((await consultar(1, diciembre, 'DG-41-900007')).total, 1);
    assert.equal((await consultar(1, diciembre, 'DG-41-800001')).total, 0, 'los de otra sede no se muestran');

    // Eliminar un producto no puede llevarse un certificado que tuvo número.
    for (const estado of ['EMITIDO', 'ANULADO']) {
        await assert.rejects(impacto.eliminarOperacionesMixtas(admin, {
            operacionesMixtas: [], otrosProductos: [], certificadosAEliminar: [7],
            certificadosMixtos: [{ id: 7, estado, numero_certificado: 'DG-41-900007' }]
        }), /CERTIFICADOS_EMITIDOS_PROTEGIDOS/);
    }
});

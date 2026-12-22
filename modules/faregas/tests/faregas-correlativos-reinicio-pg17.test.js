// Reinicio controlado del inventario de correlativos sobre PostgreSQL 17 real y DESECHABLE.
// Sólo se ejecuta con FAREGAS_LAB_PORT y FAREGAS_KARDEX_LAB_DB contra un servidor local aislado (127.0.0.1) con las
// migraciones 016 y 017. Verifica que la conexión sea el laboratorio antes de tocar nada. No hace llamadas externas.
const puerto = process.env.FAREGAS_LAB_PORT;
const base = process.env.FAREGAS_KARDEX_LAB_DB;
const activo = Boolean(puerto && base);
if (activo) {
    Object.assign(process.env, {
        NODE_ENV: 'test', APP_DATABASE_ENVIRONMENT: 'DESARROLLO', DB_HOST: '127.0.0.1', DB_PORT: puerto, DB_NAME: base,
        DB_USER: 'faregas_app_user', DB_PASSWORD: 'lab', NUBEFACT_ENABLED: 'false', FAREGAS_NUBEFACT_DEMO_COMPARTIDO: 'false'
    });
}
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { recibirEnSede } = require('./laboratorio/abastecer-central.cjs');

test('reinicio controlado del inventario de correlativos en PostgreSQL 17 aislado', { skip: !activo }, async (t) => {
    const db = require('../../../config/database');
    const k = require('../services/faregas-correlativos-kardex.service');
    const reinicio = require('../services/faregas-correlativos-reinicio.service');
    const admin = new Pool({ host: '127.0.0.1', port: puerto, user: 'faregas_sandbox', database: base });
    t.after(async () => { await db.end(); await admin.end(); });
    const uno = async (sql, args) => (await db.query(sql, args)).rows[0];
    const filas = async (sql, args) => (await db.query(sql, args)).rows;
    // Destino: el laboratorio local, nunca AWS ni la base de trabajo.
    assert.equal((await uno('SELECT host(inet_server_addr()) AS h')).h, '127.0.0.1');
    assert.notEqual(Number(puerto), 5432, 'el laboratorio no usa el puerto del servicio local');

    const U = 'r_sistemas';
    await admin.query(`
        INSERT INTO fg_empresa(key, nombre) VALUES ('FAREGAS', 'Laboratorio') ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario(username, user_type, contrasenha, perfil_id, estado) VALUES ('r_sistemas', 'LAB', 'x', 'SISTEMAS', TRUE) ON CONFLICT DO NOTHING;
        INSERT INTO moneda(key, nombre) VALUES ('sol', 'Soles') ON CONFLICT DO NOTHING;
        INSERT INTO tipocontado(key, nombre) VALUES ('efectivo', 'Efectivo') ON CONFLICT DO NOTHING;
        INSERT INTO fg_planta(key, nombre, empresa_key) VALUES ('R1', 'SEDE R1', 'FAREGAS'), ('R2', 'SEDE R2', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_serie_comprobante (planta_key, tipo_comprobante, serie, es_predeterminada, proveedor_emision, entorno_emision, empresa_key)
            VALUES ('R2', 'BOLETA', 'BRR2', TRUE, 'NUBEFACT', 'DEMO', 'FAREGAS') ON CONFLICT DO NOTHING;`);
    const c = await admin.connect();
    await c.query(`SET session_replication_role = replica; INSERT INTO fg_correlativo_certificado_sede(planta_key, rango_inicio, rango_fin, numero_actual, estado)
        VALUES ('R1', 5001, 5040, 5000, 'ACTIVO'); SET session_replication_role = origin`);
    c.release();

    const recibir = (plantaKey, tipoCertificado, rangoInicio, rangoFin, extra = {}) => recibirEnSede(db, {
        plantaKey, tipoCertificado, rangoInicio, rangoFin, fechaRecepcion: '2026-12-01', idempotencia: randomUUID(), ...extra }, U);
    const certificado = async (planta, tipo = 'GLP_ANUAL') => Number((await uno(`INSERT INTO fg_certificado(tipo_certificado_clave, planta_key,
        estado, usuario_creacion) VALUES ($1, $2, 'BORRADOR', $3) RETURNING id`, [tipo, planta, U])).id);
    const emitir = (id) => k.enTransaccion(async (cl) => {
        const { rows: [cert] } = await cl.query(`SELECT c.*, t.codigo AS tipo_codigo, t.ancho_correlativo FROM fg_certificado c
            JOIN fg_tipo_certificado t ON t.clave = c.tipo_certificado_clave WHERE c.id = $1 FOR UPDATE OF c`, [id]);
        const consumo = await k.consumirParaCertificado(cl, cert, null, U);
        const numero = `DG-${cert.tipo_codigo}-${String(consumo.nro).padStart(cert.ancho_correlativo, '0')}`;
        await cl.query("UPDATE fg_certificado SET estado = 'EMITIDO', numero_certificado = $2 WHERE id = $1", [id, numero]);
        return numero;
    });
    const conexion = async (tarea) => {
        const cl = await db.connect();
        try { return await tarea(cl); } finally { cl.release(); }
    };
    const simular = () => conexion((cl) => reinicio.reiniciar(cl));
    const estado = async () => ({
        rangos: await filas('SELECT id, estado, numero_actual::text, archivado_en IS NOT NULL AS archivado FROM fg_correlativo_certificado_sede ORDER BY id'),
        movimientos: (await uno('SELECT COUNT(*)::int n FROM fg_correlativo_movimiento')).n,
        saldos: await filas('SELECT planta_key, serie, recurso, saldo::text FROM fg_correlativo_saldo ORDER BY 1, 2, 3'),
        certificados: await filas('SELECT id, estado, numero_certificado FROM fg_certificado ORDER BY id'),
        series: await filas('SELECT * FROM fg_serie_comprobante ORDER BY id')
    });

    // Inventario de prueba: R1 histórico con su mixto usado; R2 por tipo con GLP usado, Conformidad sin uso y stickers.
    const historico = await certificado('R1');
    await k.enTransaccion(async (cl) => {
        await require('../services/faregas-correlativos-sede.service').bloquearSede(cl, 'R1');
        await cl.query(`UPDATE fg_correlativo_certificado_sede SET numero_actual = 5003 WHERE planta_key = 'R1'`);
    });
    await admin.query("UPDATE fg_certificado SET estado = 'EMITIDO', numero_certificado = 'DG-41-005003' WHERE id = $1", [historico]);
    await recibir('R2', 'GLP_ANUAL', 1, 30, { stickers: 5 });
    const conf = await recibir('R2', 'CONFORMIDAD', 1, 10);
    const usados = [await emitir(await certificado('R2')), await emitir(await certificado('R2'))];
    assert.deepEqual(usados, ['DG-41-000001', 'DG-41-000002']);

    await t.test('la simulación clasifica cada rango, informa dependencias y no cambia nada', async () => {
        const antes = await estado();
        const s = await simular();
        assert.equal(s.modo, 'SIMULACION');
        assert.equal(s.destino.servidor, '127.0.0.1');
        assert.match(s.fraseConfirmacion, new RegExp(`^REINICIAR ${base}@127\\.0\\.0\\.1:${puerto} \\d{8}$`));
        const por = (sede, serie) => s.rangos.find((r) => r.sede === sede && r.serie === serie);
        assert.deepEqual([por('R1', 'MIXTO').clase, por('R1', 'MIXTO').accion, por('R1', 'MIXTO').restantes], ['USADO', 'CERRAR_Y_ARCHIVAR', 37]);
        assert.deepEqual([por('R2', '41').clase, por('R2', '41').entregados, por('R2', '41').certificados], ['USADO', 2, 2]);
        assert.deepEqual([por('R2', '39').clase, por('R2', '39').accion, Number(por('R2', '39').id)], ['SIN_USO', 'ANULAR_Y_ARCHIVAR', conf.id]);
        assert.ok(s.dependencias.length > 0, 'lista las tablas que apuntan a los rangos');
        assert.ok(s.hojasYStickers.some((x) => x.recurso === 'STICKER' && x.saldo === '5'));
        assert.equal(s.ejecutable, true);
        assert.deepEqual(await estado(), antes);
    });

    await t.test('con un cobro sin emitir el reinicio se bloquea y no toca nada', async () => {
        const cobrado = await certificado('R2');
        await k.enTransaccion(async (cl) => {
            await cl.query('SELECT 1 FROM fg_certificado WHERE id = $1 FOR UPDATE', [cobrado]);
            return k.reservar(cl, cobrado, { usuario: U, origen: 'COBRO' });
        });
        const s = await simular();
        assert.equal(s.ejecutable, false);
        assert.ok(s.bloqueos.some((b) => b.codigo === 'RESERVA_VIGENTE'));
        const antes = await estado();
        await assert.rejects(conexion((cl) => reinicio.reiniciar(cl, { ejecutar: true, confirmacion: s.fraseConfirmacion })),
            (e) => e.code === 'REINICIO_BLOQUEADO' && e.bloqueos.length > 0);
        assert.deepEqual(await estado(), antes);
        assert.equal(await emitir(cobrado), 'DG-41-000003');
    });

    await t.test('sin la frase exacta no ejecuta; el ensayo valida todo y revierte', async () => {
        const antes = await estado();
        await assert.rejects(conexion((cl) => reinicio.reiniciar(cl, { ejecutar: true, confirmacion: 'REINICIAR' })), (e) => e.code === 'CONFIRMACION_INVALIDA');
        const { fraseConfirmacion } = await simular();
        const r = await conexion((cl) => reinicio.reiniciar(cl, { ejecutar: true, ensayo: true, confirmacion: fraseConfirmacion }));
        assert.equal(r.modo, 'ENSAYO_REVERTIDO');
        assert.deepEqual(await estado(), antes);
    });

    await t.test('ejecución: saldos en cero, rangos archivados con rastro, nada borrado y lo protegido intacto', async () => {
        const antes = await estado();
        const alertas = (await uno('SELECT COUNT(*)::int n FROM fg_correlativo_alerta')).n;
        const { fraseConfirmacion } = await simular();
        const r = await conexion((cl) => reinicio.reiniciar(cl, { ejecutar: true, confirmacion: fraseConfirmacion, motivo: 'Inicio del inventario real' }));
        assert.equal(r.modo, 'EJECUTADO');
        assert.deepEqual(r.protegidos, r.protegidosAntes);
        const despues = await estado();
        assert.equal(despues.rangos.length, antes.rangos.length, 'ningún rango se borró');
        assert.ok(despues.rangos.every((x) => x.archivado && !['VIGENTE', 'ACTIVO'].includes(x.estado)), JSON.stringify(despues.rangos));
        assert.equal(despues.rangos.find((x) => Number(x.id) === conf.id).estado, 'ANULADO', 'lo no usado se anula');
        assert.equal((await uno(`SELECT COUNT(*)::int n FROM fg_almacen_central_movimiento WHERE tipo = 'DEVOLUCION' AND recurso = 'CORRELATIVO'
            AND usuario = 'REINICIO_CONTROLADO'`)).n, 1, 'lo no usado vuelve al Almacén central');
        assert.ok(despues.saldos.every((x) => x.saldo === '0'), JSON.stringify(despues.saldos));
        assert.ok(despues.movimientos > antes.movimientos);
        assert.deepEqual([despues.certificados, despues.series], [antes.certificados, antes.series], 'certificados y series sin cambios');
        assert.equal((await uno('SELECT COUNT(*)::int n FROM fg_correlativo_alerta')).n, alertas, 'el reinicio no dispara avisos');
        assert.equal((await uno("SELECT COUNT(*)::int n FROM fg_correlativo_movimiento WHERE usuario = 'REINICIO_CONTROLADO'")).n > 0, true);
        // El kardex sigue cuadrando con sus movimientos.
        assert.deepEqual(await filas(`SELECT s.planta_key FROM fg_correlativo_saldo s LEFT JOIN (SELECT planta_key, serie, recurso,
            SUM(entrada - salida) t FROM fg_correlativo_movimiento GROUP BY 1, 2, 3) m USING (planta_key, serie, recurso) WHERE s.saldo <> COALESCE(m.t, 0)`), []);
    });

    await t.test('después del reinicio se registra el inventario real y no se repite ningún número usado', async () => {
        await assert.rejects(recibir('R2', 'GLP_ANUAL', 1, 5), (e) => ['RANGO_SE_SOLAPA', 'RANGO_REUTILIZA_NUMEROS_USADOS'].includes(e.code));
        await recibir('R2', 'CONFORMIDAD', 1, 10);
        await recibir('R2', 'GLP_ANUAL', 31, 60);
        assert.equal((await k.libres(db, 'R2', '41')).HOJA.saldo, 30);
        assert.equal(await emitir(await certificado('R2')), 'DG-41-000031');
        assert.equal(await emitir(await certificado('R2', 'CONFORMIDAD')), 'DG-39-000001');
        const s = await simular();
        assert.equal(s.rangos.filter((x) => x.clase === 'YA_ARCHIVADO').length, 3);
    });
});

// Correlativos DG, kardex, reservas y alertas sobre PostgreSQL 17 real.
// Sólo se ejecuta con FAREGAS_LAB_PORT contra un servidor local y aislado que tenga la base FAREGAS_KARDEX_LAB_DB con la
// migración 016. Se conecta con la cuenta de aplicación, de privilegios reducidos. No hace llamadas externas.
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

test('kardex de correlativos en PostgreSQL 17 aislado', { skip: !activo }, async (t) => {
    const db = require('../../../config/database');
    const k = require('../services/faregas-correlativos-kardex.service');
    const sedeRangos = require('../services/faregas-correlativos-sede.service');
    const alertas = require('../services/faregas-correlativos-alertas.service');
    const consultas = require('../services/faregas-correlativos-consultas.service');
    const admin = new Pool({ host: '127.0.0.1', port: puerto, user: 'faregas_sandbox', database: base });
    t.after(async () => { await db.end(); await admin.end(); });
    const uno = async (sql, args) => (await db.query(sql, args)).rows[0];
    const filas = async (sql, args) => (await db.query(sql, args)).rows;
    assert.equal((await uno('SELECT host(inet_server_addr()) AS h')).h, '127.0.0.1');
    assert.equal((await uno('SELECT current_user AS u')).u, 'faregas_app_user');

    const U = 'k_sistemas';
    const sedes = ['K1', 'K2', 'K3', 'K4', 'K5', 'K6', 'K7', 'K8', 'K9', 'K10', 'K11'];
    await admin.query(`
        INSERT INTO fg_empresa(key, nombre) VALUES ('FAREGAS', 'Laboratorio') ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario(username, user_type, contrasenha, perfil_id, estado) VALUES
            ('k_sistemas', 'LAB', 'x', 'SISTEMAS', TRUE), ('k_super1', 'LAB', 'x', 'SUPERVISOR', TRUE),
            ('k_super2', 'LAB', 'x', 'SUPERVISOR', TRUE), ('k_operador', 'LAB', 'x', 'OPERADOR', TRUE) ON CONFLICT DO NOTHING;
        INSERT INTO moneda(key, nombre) VALUES ('sol', 'Soles') ON CONFLICT DO NOTHING;
        INSERT INTO formapago(key, nombre) VALUES ('contado', 'Contado') ON CONFLICT DO NOTHING;
        INSERT INTO tipocontado(key, nombre) VALUES ('efectivo', 'Efectivo') ON CONFLICT DO NOTHING;`);
    for (const s of sedes) {
        await admin.query("INSERT INTO fg_planta(key, nombre, empresa_key) VALUES ($1::text, 'SEDE ' || $1::text, 'FAREGAS') ON CONFLICT DO NOTHING", [s]);
        await admin.query(`INSERT INTO fg_perfil_planta(perfil_clave, planta_key) VALUES ('SISTEMAS', $1), ('SUPERVISOR', $1), ('OPERADOR', $1)
            ON CONFLICT DO NOTHING`, [s]);
        await admin.query(`INSERT INTO fg_usuario_planta(usuario_username, plantas_key) VALUES ('k_sistemas', $1), ('k_operador', $1)
            ON CONFLICT DO NOTHING`, [s]);
    }
    await admin.query(`INSERT INTO fg_usuario_planta(usuario_username, plantas_key) VALUES ('k_super1', 'K1'), ('k_super2', 'K2')
        ON CONFLICT DO NOTHING`);

    // Rango mixto anterior a la migración: se inserta como lo dejó el sistema vigente.
    const mixto = async (planta, inicio, fin, actual = inicio - 1) => {
        const c = await admin.connect();
        try {
            await c.query('BEGIN');
            await c.query('ALTER TABLE fg_correlativo_certificado_sede DISABLE TRIGGER USER');
            const { rows } = await c.query(`INSERT INTO fg_correlativo_certificado_sede(planta_key, rango_inicio, rango_fin, numero_actual, estado)
                VALUES ($1, $2, $3, $4, 'ACTIVO') RETURNING id`, [planta, inicio, fin, actual]);
            await c.query('ALTER TABLE fg_correlativo_certificado_sede ENABLE TRIGGER USER');
            await c.query('COMMIT');
            return Number(rows[0].id);
        } finally {
            c.release();
        }
    };
    const sinDisparadores = async (sql, args) => {
        const c = await admin.connect();
        try {
            await c.query('SET session_replication_role = replica');
            await c.query(sql, args);
        } finally {
            await c.query('SET session_replication_role = origin');
            c.release();
        }
    };
    const recibir = (plantaKey, tipoCertificado, rangoInicio, rangoFin, extra = {}) => k.registrarRecepcion({
        plantaKey, tipoCertificado, rangoInicio, rangoFin, fechaRecepcion: '2026-11-16', responsable: 'DAJHANA ALVAREZ',
        idempotencia: randomUUID(), ...extra
    }, U);
    const certificado = async (planta, tipo = 'GLP_ANUAL', horas = 0) => Number((await uno(`
        INSERT INTO fg_certificado(tipo_certificado_clave, planta_key, estado, usuario_creacion, fecha_creacion)
        VALUES ($1, $2, 'BORRADOR', $3, CURRENT_TIMESTAMP - make_interval(hours => $4)) RETURNING id`, [tipo, planta, U, horas])).id);
    const cobrar = async (id, importe = 100) => {
        const orden = await uno(`INSERT INTO fg_orden_pago(certificado_id, importe_total, baseimponible, igv, importe_pagado, saldo_pendiente,
            estado, usuariocreacion_username) VALUES ($1, $2, 0, 0, $2, 0, 'PAGADO', $3) RETURNING id`, [id, importe, U]);
        await sinDisparadores(`INSERT INTO fg_pago(orden_pago_id, importe, estado, tipocontado_key)
            VALUES ($1, $2, 'CAN', 'efectivo')`, [orden.id, importe]);
    };
    const reservar = (id, opciones = {}) => k.enTransaccion(async (c) => {
        await c.query('SELECT 1 FROM fg_certificado WHERE id = $1 FOR UPDATE', [id]);
        return k.reservar(c, id, { usuario: U, origen: 'COBRO', ...opciones });
    });
    const emitir = (id, alFinal) => k.enTransaccion(async (c) => {
        const { rows: [cert] } = await c.query(`SELECT c.*, t.codigo AS tipo_codigo, t.ancho_correlativo FROM fg_certificado c
            JOIN fg_tipo_certificado t ON t.clave = c.tipo_certificado_clave WHERE c.id = $1 FOR UPDATE OF c`, [id]);
        if (cert.numero_certificado) return { repetido: true, numero: cert.numero_certificado };
        const consumo = await k.consumirParaCertificado(c, cert, null, U);
        const numero = `DG-${cert.tipo_codigo}-${String(consumo.nro).padStart(cert.ancho_correlativo, '0')}`;
        await c.query("UPDATE fg_certificado SET estado = 'EMITIDO', numero_certificado = $2 WHERE id = $1", [id, numero]);
        if (alFinal) await alFinal(c);
        return { numero, nro: Number(consumo.nro), rangoId: Number(consumo.rangoId) };
    });
    const ajustar = (plantaKey, serie, datos) => k.registrarAjuste({ plantaKey, serie, motivo: 'Prueba', idempotencia: randomUUID(), ...datos }, U);
    const libre = async (planta, serie, recurso = 'CORRELATIVO') => (await k.libres(db, planta, serie))[recurso];
    const codigo = (esperado) => (e) => { assert.equal(e.code, esperado, e.stack); return true; };
    const cuadra = async () => assert.deepEqual(await filas(`SELECT s.planta_key, s.serie, s.recurso FROM fg_correlativo_saldo s
        LEFT JOIN (SELECT planta_key, serie, recurso, SUM(entrada - salida) AS t FROM fg_correlativo_movimiento GROUP BY 1, 2, 3) m
        USING (planta_key, serie, recurso) WHERE s.saldo <> COALESCE(m.t, 0)`), []);
    const estadoReserva = async (id) => (await k.reservaVigente(db, id))?.estado || null;
    const alertasDe = (planta, serie) => filas(`SELECT recurso, nivel, estado, ciclo FROM fg_correlativo_alerta
        WHERE planta_key = $1 AND serie = $2 ORDER BY id`, [planta, serie]);

    await t.test('recepciones de 40, 51, 100 y 200 números, sin límite de 50; responsable y hojas los pone el sistema', async () => {
        // Simplificación 2026-12-18: el responsable es el usuario autenticado (lo enviado se ignora), las hojas son
        // final - inicial + 1 (aunque se envíe otro número) y el documento ya no se pide.
        for (const [a, b, n] of [[70521, 70560, 40], [70561, 70611, 51], [71000, 71099, 100], [72000, 72199, 200]]) {
            const { id } = await recibir('K1', 'GLP_ANUAL', a, b, { hojas: n + 7, stickers: n, documento: 'RE-LOG-19' });
            const r = await uno('SELECT * FROM fg_correlativo_certificado_sede WHERE id = $1', [id]);
            assert.deepEqual([Number(r.cantidad), r.codigo_dg, r.estado, r.responsable, r.usuario_registro, Number(r.hojas), r.documento],
                [n, '41', 'VIGENTE', U, U, n, null]);
        }
        assert.equal((await libre('K1', '41')).saldo, 391);
        assert.equal((await libre('K1', '41', 'HOJA')).saldo, 391);
    });

    await t.test('validaciones de recepción y repetición de la misma solicitud', async () => {
        const casos = [
            [['K1', 'GLP_ANUAL', 0, 5], 'RANGO_INICIO_INVALIDO'], [['K1', 'GLP_ANUAL', 10, 5], 'RANGO_FIN_INVALIDO'],
            [['K1', 'GLP_ANUAL', 999990, 1000005], 'NUMERO_EXCEDE_FORMATO'], [['K1', 'TALLER_GLP', 1, 5], 'TIPO_SIN_NUMERACION'],
            [['K1', 'DG38', 1, 5], 'TIPO_INVALIDO'],
            [['K1', 'GLP_ANUAL', 80000, 80001, { fechaRecepcion: '2999-01-01' }], 'FECHA_RECEPCION_INVALIDA'],
            [['K1', 'GLP_ANUAL', 80000, 80001, { fechaRecepcion: '2026-02-30' }], 'FECHA_RECEPCION_INVALIDA'],
            [['K1', 'GLP_ANUAL', 80000, 80001, { stickers: -1 }], 'CANTIDAD_FISICA_INVALIDA'],
            [['K1', 'GLP_ANUAL', 80000, 80001, { stickers: 1.5 }], 'CANTIDAD_FISICA_INVALIDA'],
            [['K1', 'GLP_ANUAL', 80000, 80001, { idempotencia: 'x' }], 'IDEMPOTENCIA_REQUERIDA']
        ];
        for (const [args, esperado] of casos) await assert.rejects(recibir(...args), codigo(esperado));
        const idempotencia = randomUUID();
        const r = await Promise.all([1, 2, 3].map(() => recibir('K1', 'GLP_ANUAL', 80000, 80009, { idempotencia })));
        assert.equal(new Set(r.map((x) => x.id)).size, 1);
        assert.equal(r.filter((x) => !x.repetida).length, 1);
        await assert.rejects(recibir('K1', 'GLP_ANUAL', 80000, 80008, { idempotencia }), codigo('IDEMPOTENCIA_CONFLICTO'));
        assert.equal((await libre('K1', '41')).saldo, 401);
    });

    await t.test('mismo DG no se cruza entre sedes; distinto DG admite la misma numeración', async () => {
        await assert.rejects(recibir('K2', 'GLP_ANUAL', 70560, 70570), codigo('RANGO_SE_SOLAPA'));
        await recibir('K2', 'CONFORMIDAD', 70521, 70560);
        await recibir('K2', 'GNV_ANUAL', 70521, 70560);
        const r = await Promise.allSettled([recibir('K1', 'GLP_ANUAL', 90000, 90050), recibir('K2', 'GLP_ANUAL', 90040, 90090)]);
        assert.deepEqual(r.map((x) => x.status).sort(), ['fulfilled', 'rejected']);
        codigo('RANGO_SE_SOLAPA')(r.find((x) => x.status === 'rejected').reason);
    });

    await t.test('un rango no puede contener números de certificados históricos', async () => {
        const id = await certificado('K3');
        await admin.query("UPDATE fg_certificado SET estado = 'EMITIDO', numero_certificado = 'DG-41-050005' WHERE id = $1", [id]);
        await assert.rejects(recibir('K3', 'GLP_ANUAL', 50001, 50010), (e) => codigo('RANGO_REUTILIZA_NUMEROS_USADOS')(e)
            && e.detalles.numeros.includes(50005));
    });

    await t.test('un rango no puede repetir números ya entregados en rangos históricos sin DG confirmado', async () => {
        // Como en AWS: rangos agotados antes del kardex, sin certificado digital que diga su código DG.
        const agotado = await mixto('K10', 11091, 11140, 11140);
        await sinDisparadores("UPDATE fg_correlativo_certificado_sede SET estado = 'AGOTADO' WHERE id = $1", [agotado]);
        for (const tipo of ['GLP_ANUAL', 'GNV_ANUAL', 'CONFORMIDAD']) {
            await assert.rejects(recibir('K10', tipo, 11140, 11160), (e) => codigo('RANGO_CRUZA_HISTORICO')(e)
                && e.detalles.conflictos[0].hasta === 11140);
        }
        await recibir('K10', 'GNV_ANUAL', 11141, 11160);
        const { codigo_dg: dg, estado } = await uno('SELECT codigo_dg, estado FROM fg_correlativo_certificado_sede WHERE id = $1', [agotado]);
        assert.deepEqual([dg, estado], [null, 'AGOTADO'], 'el rango histórico no recibe un tipo inferido');
    });

    await t.test('sin recepciones por tipo la sede sigue con el rango mixto, como hoy', async () => {
        await mixto('K3', 300001, 300050, 300010);
        assert.equal(await k.activacionAutomaticaPendiente(db, 'K3'), false);
        assert.equal((await emitir(await certificado('K3'))).numero, 'DG-41-300011');
        assert.equal(await reservar(await certificado('K3')), null);
        assert.equal(await k.modoSede(db, 'K3'), 'HISTORICO');
        assert.equal((await uno("SELECT COUNT(*)::int n FROM fg_correlativo_movimiento WHERE planta_key = 'K3' AND tipo = 'CONSUMO'")).n, 0);
    });

    await t.test('en una sede sin activar, el cobro no espera a otra operación que retiene la sede', async () => {
        const id = await certificado('K9');
        await k.enTransaccion(async (c) => {
            await sedeRangos.bloquearSede(c, 'K9');
            const tope = new Promise((_, no) => { setTimeout(() => no(new Error('el cobro quedó esperando')), 3000).unref(); });
            assert.equal(await Promise.race([reservar(id), tope]), null);
        });
        assert.equal(await estadoReserva(id), null);
    });

    await t.test('la base rechaza rangos mixtos nuevos, borrados, retrocesos y cambios del kardex', async () => {
        const { id: rango } = await uno("SELECT id FROM fg_correlativo_certificado_sede WHERE planta_key = 'K3' AND codigo_dg IS NULL");
        const debe = (conexion, sql, patron) => assert.rejects(conexion.query(sql), (e) => { assert.match(e.message, patron); return true; });
        await debe(db, `INSERT INTO fg_correlativo_certificado_sede(planta_key, rango_inicio, rango_fin, numero_actual, estado)
            VALUES ('K4', 1, 5, 0, 'ACTIVO')`, /RANGO_MIXTO_NO_PERMITIDO/);
        await debe(db, `UPDATE fg_correlativo_certificado_sede SET numero_actual = 300005 WHERE id = ${rango}`, /CONSUMO_NO_REVERSIBLE/);
        await debe(db, `UPDATE fg_correlativo_certificado_sede SET rango_fin = 300099 WHERE id = ${rango}`, /RANGO_MIXTO_NO_AMPLIABLE/);
        await debe(db, 'UPDATE fg_correlativo_movimiento SET entrada = 1', /permission denied|permiso denegado/);
        await debe(db, 'DELETE FROM fg_correlativo_movimiento', /permission denied|permiso denegado/);
        await debe(admin, 'DELETE FROM fg_correlativo_movimiento', /INMUTABLE|NO_MODIFICABLE|MOVIMIENTO/);
        await debe(admin, `DELETE FROM fg_correlativo_certificado_sede WHERE id = ${rango}`, /RANGO_NO_ELIMINABLE/);
        await debe(admin, `UPDATE fg_correlativo_certificado_sede SET numero_actual = numero_actual + 1
            WHERE codigo_dg = '41' AND planta_key = 'K1' AND rango_inicio = 70521`, /CONSUMO_SIN_TIPO/);
    });

    await t.test('la primera recepción por tipo activa sola la sede: saldo inicial comprobable, reservas de lo cobrado y convivencia con el mixto', async () => {
        // Simplificación 2026-12-18: ya no hay botón "Activar correlativos por tipo"; la recepción activa la sede.
        const antes = await filas('SELECT id, numero_certificado FROM fg_certificado WHERE numero_certificado IS NOT NULL ORDER BY id');
        const pagado = await certificado('K3');
        await cobrar(pagado);
        const r = await recibir('K3', 'GLP_ANUAL', 310001, 310040);
        assert.equal(r.activada, true);
        assert.equal(await k.modoSede(db, 'K3'), 'POR_TIPO');
        assert.equal((await uno("SELECT usuario, motivo FROM fg_correlativo_sede_config WHERE planta_key = 'K3'")).usuario, U);
        assert.equal((await libre('K3', 'MIXTO')).saldo, 39);
        assert.equal(await estadoReserva(pagado), 'ACTIVA');
        // GLP ya tiene rango propio; Conformidad y GNV todavía no y continúan con el mixto.
        assert.equal((await emitir(pagado)).numero, 'DG-41-310001');
        assert.equal((await emitir(await certificado('K3', 'CONFORMIDAD'))).numero, 'DG-39-300012');
        assert.equal((await emitir(await certificado('K3', 'GNV_ANUAL'))).numero, 'DG-22-0300013');
        // Una segunda recepción no vuelve a activar nada; activar a mano sigue rechazándose.
        assert.equal((await recibir('K3', 'GLP_ANUAL', 311001, 311002)).activada, false);
        assert.equal((await uno("SELECT activaciones FROM fg_correlativo_sede_config WHERE planta_key = 'K3'")).activaciones, 1);
        await assert.rejects(k.activarSede('K3', { motivo: 'x' }, U), codigo('SEDE_YA_ACTIVADA'));
        await assert.rejects(k.activarSede('K4', { motivo: 'x' }, U), codigo('SEDE_SIN_STOCK_PARA_ACTIVAR'));
        assert.deepEqual(await filas('SELECT id, numero_certificado FROM fg_certificado WHERE id = ANY($1) ORDER BY id', [antes.map((x) => x.id)]), antes);
        await cuadra();
    });

    await t.test('se puede volver al mixto antes de regularizar, y no después', async () => {
        await k.desactivarSede('K3', { motivo: 'Vuelta atrás' }, U);
        assert.equal((await emitir(await certificado('K3'))).numero, 'DG-41-300014');
        await k.activarSede('K3', { motivo: 'Otra vez' }, U);
        assert.equal((await libre('K3', 'MIXTO')).saldo, 36);
        const rango = Number((await uno("SELECT id FROM fg_correlativo_certificado_sede WHERE planta_key = 'K3' AND codigo_dg IS NULL")).id);
        const tramo = { tipoCertificado: 'CONFORMIDAD', rangoInicio: 300016, rangoFin: 300030 };
        const comun = { motivo: 'Guía física', fechaRecepcion: '2026-12-01', responsable: 'KELLY' };
        await assert.rejects(k.regularizarMixto(rango, { ...comun, tramos: [{ ...tramo, rangoInicio: 300014 }] }, U), codigo('TRAMO_FUERA_DEL_RANGO'));
        const conReserva = await certificado('K3', 'GNV_ANUAL');
        await reservar(conReserva);
        await assert.rejects(k.regularizarMixto(rango, { ...comun, tramos: [tramo] }, U), codigo('RANGO_CON_RESERVAS'));
        await assert.rejects(k.cerrarRango(rango, { motivo: 'x' }, U), codigo('RANGO_CON_RESERVAS'));
        await emitir(conReserva);
        await k.regularizarMixto(rango, { ...comun,
            tramos: [tramo, { tipoCertificado: 'GNV_ANUAL', rangoInicio: 300031, rangoFin: 300050 }] }, U);
        assert.equal((await uno('SELECT estado FROM fg_correlativo_certificado_sede WHERE id = $1', [rango])).estado, 'CERRADO');
        assert.equal((await libre('K3', 'MIXTO')).saldo, 0);
        assert.equal((await emitir(await certificado('K3', 'CONFORMIDAD'))).numero, 'DG-39-300016');
        await assert.rejects(k.desactivarSede('K3', { motivo: 'x' }, U), codigo('DESACTIVACION_NO_SEGURA'));
        await cuadra();
    });

    await t.test('varias recepciones activas se consumen por orden de llegada y sin saltos', async () => {
        await recibir('K4', 'GLP_ANUAL', 400101, 400102, { fechaRecepcion: '2026-12-02' });
        await recibir('K4', 'GLP_ANUAL', 400201, 400202, { fechaRecepcion: '2026-12-01' });
        assert.equal(await k.modoSede(db, 'K4'), 'POR_TIPO', 'activada al recibir');
        const nros = [];
        for (let i = 0; i < 4; i += 1) nros.push((await emitir(await certificado('K4'))).nro);
        assert.deepEqual(nros, [400201, 400202, 400101, 400102]);
        assert.deepEqual((await filas("SELECT DISTINCT estado FROM fg_correlativo_certificado_sede WHERE planta_key = 'K4'")).map((r) => r.estado), ['AGOTADO']);
        await assert.rejects(emitir(await certificado('K4')), codigo('CUPO_NO_DISPONIBLE'));
    });

    await t.test('diez emisiones simultáneas con un solo número: una emite y el resto se rechaza sin rastro', async () => {
        await recibir('K4', 'GLP_ANUAL', 400301, 400301);
        const ids = [];
        for (let i = 0; i < 10; i += 1) ids.push(await certificado('K4'));
        const r = await Promise.allSettled(ids.map((id) => emitir(id)));
        assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
        for (const x of r.filter((y) => y.status === 'rejected')) codigo('CUPO_NO_DISPONIBLE')(x.reason);
        assert.equal((await uno('SELECT COUNT(*)::int n FROM fg_correlativo_reserva WHERE certificado_id = ANY($1)', [ids])).n, 1);
        await cuadra();
    });

    await t.test('un fallo posterior revierte número, kardex y reserva; el reintento no duplica', async () => {
        await recibir('K4', 'GLP_ANUAL', 400401, 400420);
        const id = await certificado('K4');
        await assert.rejects(emitir(id, () => { throw new Error('FALLO_FACTURACION'); }), /FALLO_FACTURACION/);
        assert.equal((await libre('K4', '41')).saldo, 20);
        assert.equal(await estadoReserva(id), null);
        const [a, b] = await Promise.all([emitir(id), emitir(id)]);
        assert.deepEqual([a.numero, b.numero], ['DG-41-400401', 'DG-41-400401']);
        assert.equal((await libre('K4', '41')).saldo, 19);
        // Un número y, por defecto, una hoja por certificado.
        assert.deepEqual(await filas('SELECT recurso, COUNT(*)::int n FROM fg_correlativo_movimiento WHERE certificado_id = $1 GROUP BY 1 ORDER BY 1', [id]),
            [{ recurso: 'CORRELATIVO', n: 1 }, { recurso: 'HOJA', n: 1 }]);
    });

    await t.test('anular un certificado emitido deja constancia y no devuelve el número', async () => {
        const id = await certificado('K4');
        const { nro } = await emitir(id);
        const { saldo } = await libre('K4', '41');
        for (let i = 0; i < 2; i += 1) await k.enTransaccion((c) => k.registrarAnulacion(c, id, U, 'Error de datos'));
        assert.equal((await libre('K4', '41')).saldo, saldo);
        assert.equal((await uno("SELECT COUNT(*)::int n FROM fg_correlativo_movimiento WHERE certificado_id = $1 AND tipo = 'ANULACION'", [id])).n, 1);
        assert.equal((await emitir(await certificado('K4'))).nro, nro + 1);
    });

    await t.test('reserva: lo cobrado o con comprobante incierto conserva su cupo al vencer; lo no cobrado lo libera', async () => {
        await recibir('K5', 'GLP_ANUAL', 500001, 500003);
        assert.equal(await k.modoSede(db, 'K5'), 'POR_TIPO', 'activada al recibir');
        const cobrado = await certificado('K5', 'GLP_ANUAL', 30);
        await cobrar(cobrado);
        const sinCobro = await certificado('K5', 'GLP_ANUAL', 30);
        const incierto = await certificado('K5', 'GLP_ANUAL', 30);
        for (const id of [cobrado, sinCobro, incierto]) await reservar(id);
        await sinDisparadores(`INSERT INTO fg_facturacion(certificado_id, planta_key, tipo_comprobante, tipo_documento_cliente, nro_documento,
            nombre_razon_social, direccion, base_imponible, igv, importe_total, usuario_creacion, estado)
            VALUES ($1, 'K5', 'BOLETA', 'DNI', '00000000', 'C', 'L', 0, 0, 100, $2, 'ERROR')`, [incierto, U]);
        await assert.rejects(reservar(await certificado('K5')), codigo('CUPO_NO_DISPONIBLE'));
        await alertas.conciliar();
        assert.deepEqual([await estadoReserva(cobrado), await estadoReserva(sinCobro), await estadoReserva(incierto)], ['ACTIVA', null, 'ACTIVA']);
        assert.equal((await reservar(cobrado)).estado, 'ACTIVA');
        assert.equal(await k.enTransaccion((c) => k.liberarSiCorresponde(c, cobrado, 'X', U)), false);
        assert.equal(await k.enTransaccion((c) => k.liberarSiCorresponde(c, incierto, 'X', U)), false);
        assert.equal((await emitir(cobrado)).nro, 500001);
    });

    await t.test('dinero externo sin cupo: queda pendiente, no emite y se atiende al llegar stock', async () => {
        await reservar(await certificado('K5'));
        const externo = await certificado('K5');
        await assert.rejects(reservar(externo), codigo('CUPO_NO_DISPONIBLE'));
        assert.equal((await reservar(externo, { permitirPendiente: true })).estado, 'PENDIENTE');
        await cobrar(externo);
        await assert.rejects(emitir(externo), codigo('CUPO_PENDIENTE'));
        assert.equal((await recibir('K5', 'GLP_ANUAL', 500101, 500101)).atendidas, 1);
        assert.equal(await estadoReserva(externo), 'ACTIVA');
        await assert.rejects(reservar(await certificado('K5')), codigo('CUPO_NO_DISPONIBLE'));
        assert.equal((await emitir(externo)).nro, 500002);
        await cuadra();
    });

    await t.test('inutilizaciones: se saltan, no se repiten, respetan reservas y se compensan', async () => {
        const { id } = await recibir('K6', 'GLP_ANUAL', 600001, 600006);
        assert.equal(await k.modoSede(db, 'K6'), 'POR_TIPO', 'activada al recibir');
        await ajustar('K6', '41', { recurso: 'CORRELATIVO', tipo: 'INUTILIZACION', numeroDesde: 600001, numeroHasta: 600002 });
        const perdido = await ajustar('K6', '41', { recurso: 'CORRELATIVO', tipo: 'PERDIDA', numeroDesde: 600004 });
        await assert.rejects(ajustar('K6', '41', { recurso: 'CORRELATIVO', tipo: 'PERDIDA', numeroDesde: 600004 }), codigo('NUMERO_YA_ENTREGADO'));
        await assert.rejects(ajustar('K6', '41', { recurso: 'CORRELATIVO', tipo: 'AJUSTE', sentido: 'ENTRADA', numeroDesde: 600005 }), codigo('AJUSTE_INVALIDO'));
        assert.equal((await emitir(await certificado('K6'))).nro, 600003);
        await assert.rejects(ajustar('K6', '41', { recurso: 'CORRELATIVO', tipo: 'PERDIDA', numeroDesde: 600003 }), codigo('NUMERO_YA_ENTREGADO'));
        await assert.rejects(k.anularRecepcion(id, { motivo: 'x' }, U), codigo('RECEPCION_CON_CONSUMO'));
        await k.compensarMovimiento(perdido.id, { motivo: 'Apareció' }, U);
        await assert.rejects(k.compensarMovimiento(perdido.id, { motivo: 'x' }, U), codigo('COMPENSACION_NO_PERMITIDA'));
        assert.equal((await emitir(await certificado('K6'))).nro, 600004);
        const [a, b] = [await certificado('K6'), await certificado('K6')];
        await reservar(a);
        await reservar(b);
        const perdida = { recurso: 'CORRELATIVO', tipo: 'PERDIDA', numeroDesde: 600006 };
        await assert.rejects(ajustar('K6', '41', perdida), codigo('AJUSTE_AFECTA_RESERVAS'));
        assert.equal((await ajustar('K6', '41', { ...perdida, aceptarReservasAfectadas: true })).degradadas, 1);
        assert.deepEqual([await estadoReserva(a), await estadoReserva(b)], ['ACTIVA', 'PENDIENTE']);
        assert.equal((await emitir(a)).nro, 600005);
        await cuadra();
    });

    await t.test('ajustes simultáneos con reservas: nunca hay más cupos que números', async () => {
        await recibir('K7', 'GLP_ANUAL', 700001, 700020);
        assert.equal(await k.modoSede(db, 'K7'), 'POR_TIPO', 'activada al recibir');
        const ids = [];
        for (let i = 0; i < 15; i += 1) ids.push(await certificado('K7'));
        const r = await Promise.allSettled([
            ...ids.map((id) => reservar(id)),
            ...Array.from({ length: 10 }, (_, i) => ajustar('K7', '41', { recurso: 'CORRELATIVO', tipo: 'DETERIORO', numeroDesde: 700011 + i }))
        ]);
        for (const x of r.filter((y) => y.status === 'rejected')) {
            assert.ok(['CUPO_NO_DISPONIBLE', 'AJUSTE_AFECTA_RESERVAS'].includes(x.reason.code), x.reason.stack);
        }
        const l = await libre('K7', '41');
        assert.ok(l.libre >= 0 && l.reservado + (20 - l.saldo) === r.filter((x) => x.status === 'fulfilled').length, JSON.stringify(l));
        await cuadra();
    });

    await t.test('registro de rangos y emisión a la vez, sin bloqueos mutuos', async () => {
        await recibir('K8', 'GLP_ANUAL', 800001, 800040);
        assert.equal(await k.modoSede(db, 'K8'), 'POR_TIPO', 'activada al recibir');
        const ids = [];
        for (let i = 0; i < 12; i += 1) ids.push(await certificado('K8'));
        const r = await Promise.allSettled([...ids.map((id) => emitir(id)),
            ...[1, 2, 3, 4, 5].map((i) => recibir('K8', 'GLP_ANUAL', 800000 + i * 100, 800050 + i * 100)),
            ...[1, 2, 3].map((i) => recibir('K9', 'GLP_ANUAL', 810000 + i * 100, 810050 + i * 100))]);
        assert.deepEqual(r.filter((x) => x.status === 'rejected').map((x) => x.reason.message), []);
        assert.deepEqual(r.slice(0, 12).map((x) => x.value.nro).sort(), Array.from({ length: 12 }, (_, i) => 800001 + i));
        await cuadra();
    });

    await t.test('hojas y stickers: una hoja por certificado sin configurar; los stickers son independientes y no se suponen', async () => {
        // Simplificación 2026-12-18: las hojas se reciben solas (una por número) y, sin configuración, cada certificado usa una.
        await recibir('K9', 'GLP_ANUAL', 900001, 900040, { stickers: 3, fechaRecepcion: '2026-01-02' });
        assert.equal(await k.modoSede(db, 'K9'), 'POR_TIPO', 'activada al recibir');
        const serie = async () => (await consultas.disponibilidad([{ key: 'K9', nombre: 'K9' }]))[0].series.find((s) => s.serie === '41');
        let s = await serie();
        const hojas0 = s.hojas.saldo;
        await emitir(await certificado('K9'));
        s = await serie();
        assert.deepEqual([s.hojas.configurado, s.hojas.recibido, s.hojas.saldo, s.stickers.configurado, s.stickers.saldo],
            [true, true, hojas0 - 1, false, 3], 'una hoja descontada; ningún sticker supuesto');
        await assert.rejects(k.configurarTipo('GLP_ANUAL', { hojasObligatorio: true }, U), codigo('CONFIGURACION_INVALIDA'));
        await k.configurarTipo('GLP_ANUAL', { hojasPorCertificado: 1, stickersPorCertificado: 2, stickersObligatorio: true }, U);
        s = await serie();
        assert.deepEqual([s.hojas.configurado, s.stickers.configurado, s.stickers.obligatorio], [true, true, true]);
        await emitir(await certificado('K9'));
        s = await serie();
        assert.deepEqual([s.hojas.saldo, s.stickers.saldo, s.stickers.consumidos], [hojas0 - 2, 1, 2]);
        // Sin stickers suficientes y siendo obligatorios no emite; un ajuste de stickers no toca hojas ni números.
        await assert.rejects(emitir(await certificado('K9')), codigo('CUPO_NO_DISPONIBLE'));
        const numeros = (await libre('K9', '41')).saldo;
        await ajustar('K9', '41', { recurso: 'STICKER', tipo: 'AJUSTE', sentido: 'ENTRADA', cantidad: 1 });
        assert.deepEqual([(await libre('K9', '41')).saldo, (await libre('K9', '41', 'HOJA')).saldo], [numeros, hojas0 - 2]);
        await emitir(await certificado('K9'));
        assert.equal((await libre('K9', '41', 'STICKER')).saldo, 0);
        // Hojas sin control obligatorio y saldo cero: emite, sin generar un descuento ficticio.
        await k.configurarTipo('GLP_ANUAL', { hojasPorCertificado: 1 }, U);
        const quedan = (await libre('K9', '41', 'HOJA')).saldo;
        await ajustar('K9', '41', { recurso: 'HOJA', tipo: 'DETERIORO', cantidad: quedan });
        await emitir(await certificado('K9'));
        assert.equal((await libre('K9', '41', 'HOJA')).saldo, 0);
        await k.configurarTipo('GLP_ANUAL', {}, U);
        await cuadra();
    });

    await t.test('edición: datos descriptivos libres; números y stickers se corrigen solo sin uso, con permiso y con rastro', async () => {
        const fila = (id) => uno('SELECT * FROM fg_correlativo_certificado_sede WHERE id = $1', [id]);
        const { id } = await recibir('K1', 'GLP_ANUAL', 95000, 95009, { stickers: 10 });
        const r = await k.editarRango(id, { rangoInicio: 95000, rangoFin: 95009, responsable: 'OTRA PERSONA', documento: 'G-1', observacion: 'Guía 1' });
        assert.deepEqual([r.responsable, r.documento, r.observacion], [U, 'G-1', 'Guía 1'], 'el responsable no se cambia a mano');
        await assert.rejects(k.editarRango(id, { rangoFin: 95019 }), codigo('CORRECCION_NO_AUTORIZADA'));
        await assert.rejects(k.editarRango(id, { rangoFin: 95019 }, U), codigo('CORRECCION_NO_AUTORIZADA'));
        await assert.rejects(k.editarRango(id, { stickers: 11 }, U), codigo('CORRECCION_NO_AUTORIZADA'));
        await assert.rejects(k.editarRango(id, { rangoFin: 70530 }, U, { corregirCantidades: true }), codigo('RANGO_FIN_INVALIDO'));
        await assert.rejects(k.editarRango(id, { rangoInicio: 72100, rangoFin: 72110 }, U, { corregirCantidades: true }), codigo('RANGO_SE_SOLAPA'));
        assert.equal((await fila(id)).estado, 'VIGENTE', 'un error deja la recepción como estaba');
        const antes = [(await libre('K1', '41')).saldo, (await libre('K1', '41', 'HOJA')).saldo, (await libre('K1', '41', 'STICKER')).saldo];
        const c = await k.editarRango(id, { rangoFin: 95019, stickers: 20 }, 'k_super1', { corregirCantidades: true });
        assert.deepEqual([Number(c.rango_inicio), Number(c.rango_fin), Number(c.hojas), Number(c.stickers), c.corrigeA, c.estado, c.responsable,
            Number(c.rango_origen_id)], [95000, 95019, 20, 20, id, 'VIGENTE', 'k_super1', id]);
        assert.equal((await fila(id)).estado, 'ANULADO');
        assert.deepEqual([(await libre('K1', '41')).saldo, (await libre('K1', '41', 'HOJA')).saldo, (await libre('K1', '41', 'STICKER')).saldo],
            [antes[0] + 10, antes[1] + 10, antes[2] + 10]);
        assert.deepEqual((await filas("SELECT recurso, salida::int s FROM fg_correlativo_movimiento WHERE rango_id = $1 AND tipo = 'COMPENSACION' ORDER BY id", [id]))
            .map((m) => [m.recurso, m.s]), [['CORRELATIVO', 10], ['HOJA', 10], ['STICKER', 10]]);
        await cuadra();
        // Validación final 2026-12-18: también se corrige el número inicial; las hojas se recalculan y el formato DG se valida.
        await assert.rejects(k.editarRango(c.id, { rangoInicio: 0 }, 'k_super1', { corregirCantidades: true }), codigo('RANGO_INICIO_INVALIDO'));
        await assert.rejects(k.editarRango(c.id, { rangoInicio: 95020 }, 'k_super1', { corregirCantidades: true }), codigo('RANGO_FIN_INVALIDO'));
        await assert.rejects(k.editarRango(c.id, { rangoInicio: 95000.5 }, 'k_super1', { corregirCantidades: true }), codigo('RANGO_INICIO_INVALIDO'));
        await assert.rejects(k.editarRango(c.id, { rangoFin: 10000000 }, 'k_super1', { corregirCantidades: true }), codigo('NUMERO_EXCEDE_FORMATO'));
        await assert.rejects(k.editarRango(c.id, { rangoInicio: 90045 }, 'k_super1', { corregirCantidades: true }), codigo('RANGO_SE_SOLAPA'),
            'el nuevo inicio alcanza números ya recibidos (duplicado)');
        const saldosAntes = [(await libre('K1', '41')).saldo, (await libre('K1', '41', 'HOJA')).saldo, (await libre('K1', '41', 'STICKER')).saldo];
        const ci = await k.editarRango(c.id, { rangoInicio: 95005, stickers: 15 }, 'k_super1', { corregirCantidades: true });
        assert.deepEqual([Number(ci.rango_inicio), Number(ci.rango_fin), Number(ci.hojas), Number(ci.stickers), Number(ci.numero_actual), ci.corrigeA],
            [95005, 95019, 15, 15, 95004, Number(c.id)]);
        assert.deepEqual([(await libre('K1', '41')).saldo, (await libre('K1', '41', 'HOJA')).saldo, (await libre('K1', '41', 'STICKER')).saldo],
            [saldosAntes[0] - 5, saldosAntes[1] - 5, saldosAntes[2] - 5]);
        await cuadra();
        // Con un número entregado ya no se corrige: se informa el motivo.
        const { id: usado } = await recibir('K1', 'GLP_ANUAL', 96000, 96004, { fechaRecepcion: '2026-01-01' });
        assert.equal((await emitir(await certificado('K1'))).nro, 96000);
        await assert.rejects(k.editarRango(usado, { rangoFin: 96009 }, U, { corregirCantidades: true }), codigo('RECEPCION_CON_USO_NO_CORREGIBLE'));
        const { saldo } = await libre('K1', '41');
        await k.anularRecepcion(ci.id, { motivo: 'Error de digitación' }, U);
        assert.equal((await libre('K1', '41')).saldo, saldo - 15);
        await recibir('K1', 'GLP_ANUAL', 95000, 95009);
        // Con una reserva de lo cobrado (certificado vinculado, sin número aún) la recepción no se corrige.
        await admin.query("INSERT INTO fg_planta(key, nombre, empresa_key) VALUES ('K13', 'SEDE K13', 'FAREGAS') ON CONFLICT DO NOTHING");
        const { id: reservada } = await recibir('K13', 'GLP_ANUAL', 97000, 97004);
        const cobrado = await certificado('K13');
        await cobrar(cobrado);
        await reservar(cobrado);
        await assert.rejects(k.editarRango(reservada, { rangoInicio: 97001 }, 'k_super1', { corregirCantidades: true }),
            codigo('RECEPCION_CON_USO_NO_CORREGIBLE'));
        assert.equal((await fila(reservada)).estado, 'VIGENTE');
        // El rango mixto de una sede sin recepciones por tipo corrige sus números, como hoy.
        const rango = await mixto('K11', 1001, 1040);
        const m = await k.editarRango(rango, { rangoInicio: 1005, rangoFin: 1030 });
        assert.deepEqual([Number(m.rango_inicio), Number(m.rango_fin), Number(m.numero_actual)], [1005, 1030, 1004]);
        await assert.rejects(k.editarRango(rango, { rangoFin: 1090 }), codigo('RANGO_MIXTO_NO_AMPLIABLE'));
    });

    await t.test('eliminar una recepción por tipo: anulación compensada o motivo del rechazo', async () => {
        await admin.query(`INSERT INTO fg_planta(key, nombre, empresa_key) SELECT s, 'SEDE ' || s, 'FAREGAS' FROM unnest(ARRAY['KE1', 'KE2', 'KE3', 'KE4', 'KE5']) s
            ON CONFLICT DO NOTHING`);
        const fila = (id) => uno('SELECT * FROM fg_correlativo_certificado_sede WHERE id = $1', [id]);
        const evaluar = async (id) => k.evaluarEliminacion(db, await fila(id));
        const saldos = async () => [(await libre('KE1', '41')).saldo, (await libre('KE1', '41', 'HOJA')).saldo, (await libre('KE1', '41', 'STICKER')).saldo];

        const error = await recibir('KE1', 'GLP_ANUAL', 440001, 440040, { hojas: 40, stickers: 80 });
        assert.deepEqual(await saldos(), [40, 40, 80]);
        assert.deepEqual([(await evaluar(error.id)).accion, (await evaluar(error.id)).permitido], ['ANULAR', true]);
        await assert.rejects(k.anularRecepcion(error.id, { motivo: '  ' }, U), codigo('MOTIVO_REQUERIDO'));
        const doble = await Promise.all([1, 2].map(() => k.anularRecepcion(error.id, { motivo: 'Se digitó mal' }, U)));
        assert.deepEqual(doble.map((r) => Boolean(r.repetida)).sort(), [false, true]);
        assert.deepEqual(await saldos(), [0, 0, 0]);
        const movs = await filas('SELECT tipo, recurso, salida::int AS salida, motivo, usuario, movimiento_origen_id FROM fg_correlativo_movimiento WHERE rango_id = $1 AND salida > 0 ORDER BY id', [error.id]);
        assert.deepEqual(movs.map((m) => [m.tipo, m.recurso, m.salida, m.motivo, m.usuario]), [['COMPENSACION', 'CORRELATIVO', 40, 'Se digitó mal', U],
            ['COMPENSACION', 'HOJA', 40, 'Se digitó mal', U], ['COMPENSACION', 'STICKER', 80, 'Se digitó mal', U]]);
        assert.ok(movs.every((m) => m.movimiento_origen_id));
        assert.equal((await fila(error.id)).estado, 'ANULADO');

        // Los mismos números se pueden volver a recibir. Con una reserva o con material retirado ya no se elimina.
        const { id } = await recibir('KE1', 'GLP_ANUAL', 440001, 440040, { hojas: 40, stickers: 80 });
        assert.equal(await k.modoSede(db, 'KE1'), 'POR_TIPO', 'activada al recibir');
        const borrador = await certificado('KE1');
        await reservar(borrador);
        assert.deepEqual([(await evaluar(id)).codigo, (await evaluar(id)).permitido], ['RANGO_CON_RESERVAS', false]);
        await assert.rejects(k.anularRecepcion(id, { motivo: 'x' }, U), codigo('RANGO_CON_RESERVAS'));
        await emitir(borrador);
        const parcial = await evaluar(id);
        assert.deepEqual([parcial.accion, parcial.permitido, parcial.entregados, parcial.restantes], ['CERRAR', true, 1, 39]);
        await assert.rejects(k.anularRecepcion(id, { motivo: 'x' }, U), codigo('RECEPCION_CON_CONSUMO'));
        await k.cerrarRango(id, { motivo: 'Saldo devuelto' }, U);
        assert.equal((await libre('KE1', '41')).saldo, 0);
        assert.equal((await uno('SELECT numero_certificado AS n FROM fg_certificado WHERE id = $1', [borrador])).n, 'DG-41-440001');
        assert.deepEqual([(await evaluar(id)).accion, (await evaluar(id)).codigo], ['ARCHIVAR', 'RANGO_USADO_COMPLETO']);

        const fisico = await recibir('KE2', 'GLP_ANUAL', 440101, 440110, { hojas: 10, stickers: 10 });
        await ajustar('KE2', '41', { recurso: 'HOJA', tipo: 'DETERIORO', cantidad: 1 });
        await assert.rejects(k.anularRecepcion(fisico.id, { motivo: 'x' }, U), codigo('RECEPCION_CON_MATERIAL_USADO'));
        assert.equal((await fila(fisico.id)).estado, 'VIGENTE');
        await cuadra();
    });

    await t.test('eliminar un rango mixto: sin uso se anula con rastro en el kardex; con uso solo se cierra', async () => {
        const fila = (id) => uno('SELECT * FROM fg_correlativo_certificado_sede WHERE id = $1', [id]);
        const evaluar = async (id) => k.evaluarEliminacion(db, await fila(id));
        const enLista = async (planta, estado) => (await consultas.recepciones([{ key: planta }], { estado })).filas.map((f) => [f.id, f.estado]);

        // Sede sin activar.
        const nuevo = await mixto('KE3', 410001, 410040);
        assert.deepEqual([(await evaluar(nuevo)).permitido, (await evaluar(nuevo)).dejaSinNumeros], [true, true]);
        await assert.rejects(k.anularRecepcion(nuevo, { motivo: 'x' }, U), codigo('SEDE_QUEDARIA_SIN_NUMEROS'));
        const cobrado = await certificado('KE3');
        await cobrar(cobrado);
        await assert.rejects(k.anularRecepcion(nuevo, { motivo: 'x', confirmaSinNumeros: true }, U), codigo('RANGO_CON_COBROS'));
        await admin.query("UPDATE fg_certificado SET planta_key = 'KE4' WHERE id = $1", [cobrado]);
        await k.anularRecepcion(nuevo, { motivo: 'Rango equivocado', confirmaSinNumeros: true }, U);
        assert.deepEqual(await filas('SELECT tipo, entrada::int AS entrada, salida::int AS salida FROM fg_correlativo_movimiento WHERE rango_id = $1 ORDER BY id', [nuevo]),
            [{ tipo: 'SALDO_INICIAL', entrada: 40, salida: 0 }, { tipo: 'CIERRE', entrada: 0, salida: 40 }]);
        assert.deepEqual(await enLista('KE3', 'ANULADO'), [[nuevo, 'ANULADO']]);
        assert.deepEqual(await enLista('KE3', 'CERRADO'), []);
        await recibir('KE3', 'GLP_ANUAL', 410001, 410040);

        const usado = await mixto('KE4', 420001, 420040, 420010);
        assert.deepEqual([(await evaluar(usado)).accion, (await evaluar(usado)).codigo], ['CERRAR', 'SEDE_NO_ACTIVADA']);
        await assert.rejects(k.anularRecepcion(usado, { motivo: 'x', confirmaSinNumeros: true }, U), codigo('RECEPCION_CON_CONSUMO'));
        assert.equal((await fila(usado)).estado, 'ACTIVO');

        // Sede activada: el cobro pendiente reserva; sin reservas, el saldo se cierra.
        await k.activarSede('KE4', { motivo: 'x' }, U);
        assert.equal((await evaluar(usado)).codigo, 'RANGO_CON_RESERVAS');
        await emitir(cobrado);
        assert.equal((await evaluar(usado)).permitido, true);
        await k.cerrarRango(usado, { motivo: 'Cierre del saldo' }, U);
        assert.deepEqual(await enLista('KE4', 'CERRADO'), [[usado, 'CERRADO']]);

        const activado = await mixto('KE5', 430001, 430010);
        await k.activarSede('KE5', { motivo: 'x' }, U);
        await k.anularRecepcion(activado, { motivo: 'Rango equivocado' }, U);
        assert.equal((await libre('KE5', 'MIXTO')).saldo, 0);
        assert.deepEqual(await enLista('KE5'), [], 'los anulados salen de la vista habitual');
        assert.deepEqual(await enLista('KE5', 'TODOS'), [[activado, 'ANULADO']]);
        await cuadra();
    });

    await t.test('rango mixto agotado: se anula solo sin evidencia de uso y con declaración; con uso se archiva; nunca vuelve a disponible', async () => {
        await admin.query(`INSERT INTO fg_planta(key, nombre, empresa_key) SELECT s, 'SEDE ' || s, 'FAREGAS' FROM unnest(ARRAY['KF1', 'KF2', 'KF3']) s ON CONFLICT DO NOTHING`);
        const fila = (id) => uno('SELECT * FROM fg_correlativo_certificado_sede WHERE id = $1', [id]);
        const evaluar = async (id) => k.evaluarEliminacion(db, await fila(id));
        const enLista = async (planta, estado) => (await consultas.recepciones([{ key: planta }], { estado })).filas.map((f) => [f.id, f.estado]);
        const agotado = async (planta, desde, hasta) => {
            const id = await mixto(planta, desde, hasta, hasta);
            await admin.query("SET session_replication_role = replica");
            await admin.query("UPDATE fg_correlativo_certificado_sede SET estado = 'AGOTADO' WHERE id = $1", [id]);
            await admin.query("SET session_replication_role = origin");
            return id;
        };
        // Contador al final, pero ningún registro lo respalda: no se da por usado.
        const sinUso = await agotado('KF1', 900451, 900500);
        const e = await evaluar(sinUso);
        assert.deepEqual([e.accion, e.codigo, e.requiereDeclaracion, e.sedeSinNumeros, e.entregados], ['ANULAR', 'RANGO_SIN_EVIDENCIA', true, true, 50]);
        await assert.rejects(k.anularRecepcion(sinUso, { motivo: 'x' }, U), codigo('DECLARACION_SIN_USO_REQUERIDA'));
        await assert.rejects(k.anularRecepcion(sinUso, { confirmaSinUso: true }, U), codigo('MOTIVO_REQUERIDO'));
        await k.anularRecepcion(sinUso, { motivo: 'Registrado por error', confirmaSinUso: true }, U);
        assert.equal(Number((await fila(sinUso)).numero_actual), 900500, 'el contador no retrocede');
        assert.equal((await uno("SELECT COALESCE(SUM(entrada), 0)::int n FROM fg_correlativo_movimiento WHERE rango_id = $1", [sinUso])).n, 0);
        assert.deepEqual([await enLista('KF1'), await enLista('KF1', 'ANULADO')], [[], [[sinUso, 'ANULADO']]]);

        // Con un solo certificado dentro del rango ya no se puede anular.
        const usado = await agotado('KF2', 910451, 910500);
        const cert = await certificado('KF2');
        await admin.query("UPDATE fg_certificado SET numero_certificado = 'DG-41-910460' WHERE id = $1", [cert]);
        const u = await evaluar(usado);
        assert.deepEqual([u.accion, u.evidencia.certificados], ['ARCHIVAR', 1]);
        await assert.rejects(k.anularRecepcion(usado, { motivo: 'x', confirmaSinUso: true }, U));
        assert.deepEqual(await enLista('KF2'), [[usado, 'AGOTADO']]);
        await assert.rejects(k.archivarRango(usado, { motivo: ' ' }, U), codigo('MOTIVO_REQUERIDO'));
        const doble = await Promise.all([1, 2].map(() => k.archivarRango(usado, { motivo: 'Rango terminado' }, U)));
        assert.deepEqual(doble.map((r) => Boolean(r.repetida)).sort(), [false, true]);
        assert.deepEqual([await enLista('KF2'), (await enLista('KF2', 'ARCHIVADO')).length, (await enLista('KF2', 'HISTORIAL')).length], [[], 1, 1]);
        const a = await fila(usado);
        assert.deepEqual([a.estado, a.archivado_por, a.archivado_motivo, Number(a.numero_actual)], ['AGOTADO', U, 'Rango terminado', 910500]);
        assert.equal((await uno('SELECT numero_certificado n FROM fg_certificado WHERE id = $1', [cert])).n, 'DG-41-910460');

        // Un número del rango aparece en otra sede: procedencia incierta, solo se archiva.
        const incierto = await agotado('KF3', 920451, 920500);
        const ajeno = await certificado('KF1');
        await admin.query("UPDATE fg_certificado SET numero_certificado = 'DG-41-920470' WHERE id = $1", [ajeno]);
        assert.deepEqual([(await evaluar(incierto)).accion, (await evaluar(incierto)).evidencia.certificadosOtrasSedes], ['ARCHIVAR', 1]);
        // Un rango con números disponibles no se archiva.
        const vivo = await mixto('KF3', 930001, 930010);
        await assert.rejects(k.archivarRango(vivo, { motivo: 'x' }, U), codigo('RANGO_NO_ARCHIVABLE'));
        await cuadra();
    });

    await admin.query("INSERT INTO fg_planta(key, nombre, empresa_key) VALUES ('KA', 'SEDE KA', 'FAREGAS') ON CONFLICT DO NOTHING");
    await t.test('alertas: semáforo por hojas (40 o más / 20 a 39 / 0 a 19), una por cada cruce, sin duplicar por número y rearme tras una reposición', async () => {
        await recibir('KA', 'GLP_ANUAL', 120001, 120050);
        assert.equal(await k.modoSede(db, 'KA'), 'POR_TIPO', 'activada al recibir');
        const niveles = async () => (await alertasDe('KA', '41')).map((a) => `${a.recurso}:${a.ciclo}:${a.nivel}`);
        const { ciclo } = await libre('KA', '41', 'HOJA');
        for (let i = 0; i < 10; i += 1) await emitir(await certificado('KA'));
        assert.deepEqual(await niveles(), [], 'con 40 hojas sigue en verde');
        await emitir(await certificado('KA'));
        assert.deepEqual(await niveles(), [`HOJA:${ciclo}:AMBAR`], 'con 39 pasa a amarillo, un solo aviso');
        for (let i = 0; i < 19; i += 1) await emitir(await certificado('KA'));
        assert.deepEqual(await niveles(), [`HOJA:${ciclo}:AMBAR`], 'con 20 sigue en amarillo sin repetir');
        await emitir(await certificado('KA'));
        assert.deepEqual(await niveles(), [`HOJA:${ciclo}:AMBAR`, `HOJA:${ciclo}:ROJO`], 'con 19 pasa a rojo');
        for (let i = 0; i < 19; i += 1) await emitir(await certificado('KA'));
        assert.deepEqual(await niveles(), [`HOJA:${ciclo}:AMBAR`, `HOJA:${ciclo}:ROJO`], 'hasta 0 sigue en rojo sin repetir');
        // Reposición de 12 (todavía menos de 20): un aviso rojo nuevo; perder 4 números no lo repite.
        await recibir('KA', 'GLP_ANUAL', 120101, 120112);
        await ajustar('KA', '41', { recurso: 'CORRELATIVO', tipo: 'PERDIDA', numeroDesde: 120109, numeroHasta: 120112 });
        const lista = await niveles();
        assert.equal(lista.length, 3, JSON.stringify(lista));
        assert.ok(lista[2].startsWith('HOJA:') && lista[2].endsWith(':ROJO') && !lista[2].startsWith(`HOJA:${ciclo}:`));
        assert.equal(Number((await uno("SELECT disponibles FROM fg_correlativo_alerta WHERE planta_key = 'KA' ORDER BY id DESC LIMIT 1")).disponibles), 12);
    });

    await t.test('entrega a la campanita: sin destinatarios reintenta sola; lo obsoleto no se envía; no duplica', async () => {
        await admin.query("UPDATE fg_correlativo_alerta SET proximo_intento = now() + interval '1 day' WHERE planta_key <> 'KA'");
        await admin.query("DELETE FROM fg_perfil_permiso WHERE permiso_clave = 'FAREGAS_NOTIFICACION_CORRELATIVOS_RECIBIR'");
        await alertas.ejecutar();
        assert.deepEqual((await alertasDe('KA', '41')).map((a) => a.estado), ['OBSOLETA', 'OBSOLETA', 'PENDIENTE']);
        const espera = await uno(`SELECT intentos, ultimo_error, proximo_intento > now() AS futuro FROM fg_correlativo_alerta
            WHERE planta_key = 'KA' AND estado = 'PENDIENTE'`);
        assert.deepEqual([espera.intentos, espera.ultimo_error, espera.futuro], [1, 'SIN_DESTINATARIOS', true]);
        await admin.query(`INSERT INTO fg_perfil_permiso(perfil_clave, permiso_clave) VALUES
            ('SISTEMAS', 'FAREGAS_NOTIFICACION_CORRELATIVOS_RECIBIR'), ('SUPERVISOR', 'FAREGAS_NOTIFICACION_CORRELATIVOS_RECIBIR');
            INSERT INTO fg_perfil_planta(perfil_clave, planta_key) VALUES ('SISTEMAS', 'KA'), ('SUPERVISOR', 'KA') ON CONFLICT DO NOTHING;
            INSERT INTO fg_usuario_planta(usuario_username, plantas_key) VALUES ('k_sistemas', 'KA'), ('k_super1', 'KA') ON CONFLICT DO NOTHING`);
        // Pasa el tiempo: el proceso la recupera sin que nadie intervenga. Varios procesos a la vez no duplican.
        await admin.query("UPDATE fg_correlativo_alerta SET proximo_intento = now() WHERE planta_key = 'KA'");
        await Promise.all([alertas.entregarPendientes(), alertas.entregarPendientes(), alertas.entregarPendientes()]);
        const avisos = await filas("SELECT id, titulo, mensaje FROM fg_notificacion WHERE tipo = 'CORRELATIVO_STOCK' AND planta_key = 'KA'");
        assert.equal(avisos.length, 1, JSON.stringify(avisos));
        assert.match(avisos[0].mensaje, /SEDE KA: DG-41 .*hojas disponibles: 12/);
        const notif = require('../services/faregas-notificaciones.service');
        const ve = async (u) => (await notif.listar(u, db)).some((n) => Number(n.id) === Number(avisos[0].id));
        assert.deepEqual([await ve('k_sistemas'), await ve('k_super1'), await ve('k_super2'), await ve('k_operador')], [true, true, false, false]);
        // Quedan 12 hojas pero solo 8 números: ya está en rojo; al acabarse los números no se repite el aviso.
        for (let i = 0; i < 8; i += 1) await emitir(await certificado('KA'));
        assert.deepEqual([(await libre('KA', '41')).saldo, (await libre('KA', '41', 'HOJA')).saldo], [0, 4]);
        const ultima = (await alertasDe('KA', '41')).at(-1);
        assert.deepEqual([ultima.recurso, ultima.nivel, (await alertasDe('KA', '41')).length], ['HOJA', 'ROJO', 3]);
        assert.match(avisos[0].titulo, /nivel crítico/);
    });

    await t.test('un fallo al registrar la alerta no impide emitir y el proceso la recupera solo', async (tt) => {
        await recibir('KA', 'CONFORMIDAD', 130001, 130045);
        assert.equal((await alertasDe('KA', '39')).length, 0, 'con 45 hojas no hay aviso');
        await admin.query(`CREATE FUNCTION lab_falla_alerta() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'LAB'; END $$;
            CREATE TRIGGER lab_falla_alerta BEFORE INSERT ON fg_correlativo_alerta FOR EACH ROW EXECUTE FUNCTION lab_falla_alerta()`);
        tt.mock.method(console, 'error', () => {});
        const nros = [];
        for (let i = 0; i < 6; i += 1) nros.push((await emitir(await certificado('KA', 'CONFORMIDAD'))).nro);
        assert.equal(nros[0], 130001);
        assert.equal((await alertasDe('KA', '39')).length, 0);
        await admin.query('DROP TRIGGER lab_falla_alerta ON fg_correlativo_alerta; DROP FUNCTION lab_falla_alerta()');
        await alertas.ejecutar();
        assert.deepEqual((await alertasDe('KA', '39')).map((a) => `${a.recurso}:${a.nivel}:${a.estado}`), ['HOJA:AMBAR:ENVIADA']);
    });

    await t.test('consultas con filtros, paginación y límite por sede', async () => {
        const plantas = [{ key: 'K6', nombre: 'K6' }];
        const m = await consultas.movimientos(plantas, { serie: '41', movimiento: 'INUTILIZACION' });
        assert.deepEqual([m.total, m.filas[0].numeroDesde, m.filas[0].numeroHasta], [1, 600001, 600002]);
        assert.equal((await consultas.movimientos(plantas, { desde: '2999-01-01' })).total, 0);
        const p = await consultas.movimientos(plantas, { limite: 2, pagina: 2 });
        assert.ok(p.filas.length === 2 && p.total > 4);
        const r = await consultas.recepciones(plantas, {});
        assert.deepEqual([r.total, r.filas[0].inutilizados], [1, 3]);
        assert.ok((await consultas.reservas(plantas)).every((x) => x.plantaKey === 'K6'));
        await consultas.eventos(plantas, { desde: '2026-01-01', hasta: '2026-12-31' });
        for (const s of (await consultas.disponibilidad(sedes.map((key) => ({ key, nombre: key })))).flatMap((x) => x.series)) {
            assert.ok(s.disponibles >= 0, JSON.stringify(s));
        }
    });

    await t.test('sedes que quedaron sin activar con recepciones por tipo (como en AWS) se activan solas en el proceso periódico', async () => {
        await admin.query("INSERT INTO fg_planta(key, nombre, empresa_key) VALUES ('K12', 'SEDE K12', 'FAREGAS') ON CONFLICT DO NOTHING");
        await recibir('K12', 'GNV_ANUAL', 1200001, 1200025);
        // Estado anterior a esta versión: recepción por tipo registrada, pero la sede nunca se activó.
        await admin.query("DELETE FROM fg_correlativo_sede_config WHERE planta_key = 'K12'");
        assert.deepEqual([await k.modoSede(db, 'K12'), await k.activacionAutomaticaPendiente(db, 'K12')], ['HISTORICO', true]);
        await alertas.conciliar();
        assert.deepEqual([await k.modoSede(db, 'K12'), await k.activacionAutomaticaPendiente(db, 'K12')], ['POR_TIPO', false]);
        // Una sede devuelta a propósito al modo anterior no se reactiva sola.
        assert.equal(await k.activacionAutomaticaPendiente(db, 'K3'), false);
        await cuadra();
    });

    // Validación final 2026-12-18: la hoja por defecto no pisa una configuración explícita y los stickers van aparte.
    await t.test('consumo: GNV toma DG-22 y GLP DG-41; la configuración explícita de hojas prevalece y los stickers son independientes', async () => {
        await admin.query("INSERT INTO fg_planta(key, nombre, empresa_key) VALUES ('K14', 'SEDE K14', 'FAREGAS') ON CONFLICT DO NOTHING");
        await recibir('K14', 'GNV_ANUAL', 3300001, 3300030, { stickers: 30 });
        await recibir('K14', 'GLP_ANUAL', 330001, 330030, { stickers: 30 });
        const estado = async (serie) => [(await libre('K14', serie)).saldo, (await libre('K14', serie, 'HOJA')).saldo, (await libre('K14', serie, 'STICKER')).saldo];
        assert.deepEqual([await estado('22'), await estado('41')], [[30, 30, 30], [30, 30, 30]]);
        await k.configurarTipo('GNV_ANUAL', { hojasPorCertificado: 2 }, U);
        const gnv = await emitir(await certificado('K14', 'GNV_ANUAL'));
        const glp = await emitir(await certificado('K14', 'GLP_ANUAL'));
        assert.deepEqual([gnv.numero, glp.numero], ['DG-22-3300001', 'DG-41-330001']);
        assert.deepEqual(await estado('22'), [29, 28, 30], 'GNV: 1 correlativo y 2 hojas (configuración explícita); stickers intactos');
        assert.deepEqual(await estado('41'), [29, 29, 30], 'GLP: 1 correlativo y 1 hoja por defecto; stickers intactos');
        await k.configurarTipo('GNV_ANUAL', { hojasPorCertificado: 1, stickersPorCertificado: 1, stickersObligatorio: true }, U);
        await emitir(await certificado('K14', 'GNV_ANUAL'));
        assert.deepEqual(await estado('22'), [28, 27, 29], 'el sticker solo se descuenta cuando su tipo lo configura');
        await k.configurarTipo('GNV_ANUAL', {}, U);
        await cuadra();
    });

    await t.test('el consumo anterior no puede tomar un rango por tipo y ningún número DG se repite', async () => {
        await assert.rejects(k.enTransaccion((c) => sedeRangos.consumirNumero(c, 'K8', null)));
        assert.equal((await uno(`SELECT COUNT(*)::int n FROM fg_correlativo_movimiento a JOIN fg_correlativo_movimiento b
            USING (serie, numero_desde, recurso) WHERE a.tipo = 'CONSUMO' AND b.tipo = 'CONSUMO' AND a.id < b.id`)).n, 0);
    });
});

// El Almacén central es el único origen de stock de una sede: pruebas obligatorias por HTTP y por SQL directo contra un
// PostgreSQL 17 local y aislado, con datos sintéticos. Incluye el caso de una recepción de 999 chips sin origen central:
// diagnóstico de solo lectura y reversión autorizada. Solo con FAREGAS_LAB_PORT y FAREGAS_KARDEX_LAB_DB=inspeccion.
const puerto = process.env.FAREGAS_LAB_PORT;
const activo = Boolean(puerto) && process.env.FAREGAS_KARDEX_LAB_DB === 'inspeccion';
if (activo) {
    Object.assign(process.env, {
        NODE_ENV: 'test', APP_DATABASE_ENVIRONMENT: 'DESARROLLO',
        DB_HOST: '127.0.0.1', DB_PORT: puerto, DB_NAME: 'inspeccion', DB_USER: 'faregas_app_user', DB_PASSWORD: 'lab',
        JWT_SECRET_FAREGAS: 'laboratorio', NUBEFACT_ENABLED: 'true', NUBEFACT_ENVIRONMENT: 'DEMO',
        NUBEFACT_PRODUCTION_CONFIRMED: 'false', NUBEFACT_SIMULATION_ENABLED: 'false',
        FAREGAS_NUBEFACT_DEMO_ONLY: 'false', FAREGAS_NUBEFACT_DEMO_COMPARTIDO: 'true', FAREGAS_NUBEFACT_DEMO_AUTORIZADO: 'true',
        FAREGAS_DEMO_SEDES_JSON: '', FAREGAS_DEMO_EMPRESAS_AUTORIZADAS: 'FAREGAS',
        NUBEFACT_FAREGAS_DEMO_API_URL: 'https://api.nubefact.com/api/v1/laboratorio', NUBEFACT_FAREGAS_DEMO_TOKEN: 'laboratorio',
        NUBEFACT_FAREGAS_DEMO_RUC: '20100070970'
    });
}
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { Pool, Client } = require('pg');
const { INVENTARIO } = require('../../../DOCUMENTACION FAREGAS/SQL/herramientas/inventario.cjs');

const migracion = (sufijo = '') => readFileSync(path.join(__dirname, `../database/migrations/021_fg_stock_solo_central${sufijo}.sql`), 'utf8');
// Las migraciones posteriores a la 021, en orden; para revertirlas, al revés.
const siguiente = (sufijo = '') => ((lista) => (sufijo ? lista.reverse() : lista))(['022_fg_rectificacion_correlativos', '023_fg_hojas_y_ciclos'])
    .map((nombre) => readFileSync(path.join(__dirname, `../database/migrations/${nombre}${sufijo}.sql`), 'utf8')).join('\n');

test('stock solo desde el almacén central', { skip: !activo }, async (t) => {
    const jwt = require('jsonwebtoken');
    const db = require('../../../config/database');
    const admin = new Pool({ host: '127.0.0.1', port: puerto, user: 'faregas_sandbox', database: 'inspeccion' });
    const uno = async (sql, args) => (await admin.query(sql, args)).rows[0];
    assert.equal((await db.query('SELECT host(inet_server_addr()) AS h')).rows[0].h, '127.0.0.1');
    const enSesion = async (tarea) => {
        const c = new Client({ host: '127.0.0.1', port: puerto, user: 'faregas_sandbox', database: 'inspeccion' });
        await c.connect();
        try { return await tarea(c); } finally { await c.end(); }
    };
    const consultas = (texto) => enSesion(async (c) => [].concat(await c.query(texto)).filter((r) => r.command === 'SELECT').map((r) => r.rows));

    await admin.query(`
        INSERT INTO moneda (key, nombre) VALUES ('sol', 'Soles') ON CONFLICT DO NOTHING;
        INSERT INTO fg_empresa (key, nombre) VALUES ('FAREGAS', 'Laboratorio') ON CONFLICT DO NOTHING;
        INSERT INTO fg_planta (key, nombre, empresa_key) VALUES ('13', 'COLINA', 'FAREGAS'), ('98', 'SURCO', 'FAREGAS'),
            ('160', 'SURQUILLO', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil (clave, nombre) VALUES ('CENTRAL', 'Central'), ('SEDE', 'Almacén de sede'), ('MIRON', 'Solo consulta') ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario (username, user_type, contrasenha, perfil_id, estado) VALUES ('central', 'LAB', 'x', 'CENTRAL', TRUE),
            ('surco', 'LAB', 'x', 'SEDE', TRUE), ('miron', 'LAB', 'x', 'MIRON', TRUE) ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario_planta (usuario_username, plantas_key) SELECT u, k FROM unnest(ARRAY['central', 'miron']) u, unnest(ARRAY['13', '98', '160']) k
            UNION ALL SELECT 'surco', '98' ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_planta (perfil_clave, planta_key) SELECT u, k FROM unnest(ARRAY['CENTRAL', 'MIRON']) u, unnest(ARRAY['13', '98', '160']) k
            UNION ALL SELECT 'SEDE', '98' ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave)
            SELECT p, k FROM unnest(ARRAY['CENTRAL', 'SEDE']) p, unnest(ARRAY['MENU_CHIPS_INVENTARIO', 'CHIPS_VER', 'CHIPS_INGRESAR', 'CHIPS_TRANSFERIR',
                'MENU_CONFIGURACION', 'MENU_CONFIGURACION_CORRELATIVOS', 'FAREGAS_CORRELATIVOS_AJUSTAR', 'FAREGAS_CORRELATIVOS_COMPENSAR', 'FAREGAS_CORRELATIVOS_CERRAR', 'FAREGAS_CORRELATIVOS_ACTIVAR']) k
            UNION ALL SELECT 'CENTRAL', k FROM unnest(ARRAY['FAREGAS_CHIPS_CENTRAL_VER', 'FAREGAS_CHIPS_CENTRAL_RECIBIR', 'FAREGAS_CHIPS_CENTRAL_DISTRIBUIR',
                'FAREGAS_CORRELATIVOS_CENTRAL_VER', 'FAREGAS_CORRELATIVOS_CENTRAL_RECIBIR', 'FAREGAS_CORRELATIVOS_CENTRAL_DISTRIBUIR']) k
            UNION ALL SELECT 'MIRON', 'MENU_FACTURACION' ON CONFLICT DO NOTHING;
        INSERT INTO fg_producto_inventariable(id, codigo, nombre, tipo) VALUES (9101, 'CHIP', 'Chip y porta chip', 'CHIP_SERIALIZADO') ON CONFLICT DO NOTHING;
        INSERT INTO fg_producto_inventariable_sede(producto_inventariable_id, planta_key, precio, stock_permitido)
            SELECT 9101, k, 180, TRUE FROM unnest(ARRAY['13', '98', '160']) k`);

    const express = require('express');
    const app = express();
    app.use(express.json());
    app.use('/api', require('../routes/faregas.routes'));
    const servidor = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
    t.after(async () => { await new Promise((ok) => servidor.close(ok)); await db.end(); await admin.end(); });
    const tokens = {};
    for (const [username, perfil_id] of [['central', 'CENTRAL'], ['surco', 'SEDE'], ['miron', 'MIRON']]) {
        const session_jti = randomUUID();
        await db.query(`INSERT INTO fg_usuario_sesion (usuario_username, session_jti, planta_key, access_expires_utc)
            VALUES ($1, $2, '98', now() + interval '2 days')`, [username, session_jti]);
        tokens[username] = jwt.sign({ username, perfil_id, planta_key: '98', session_jti, faregas_flow: 'authenticated' }, 'laboratorio', { expiresIn: '1h' });
    }
    const pedir = async (quien, metodo, ruta, body) => {
        const r = await fetch(`http://127.0.0.1:${servidor.address().port}/api${ruta}`, {
            method: metodo, headers: { authorization: `Bearer ${tokens[quien]}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body)
        });
        return { status: r.status, body: await r.json().catch(() => ({})) };
    };
    const bien = (r) => { assert.ok(r.status < 300, JSON.stringify(r)); return r.body.data ?? r.body; };
    const mal = (r, status, patron) => { assert.equal(r.status, status, JSON.stringify(r)); if (patron) assert.match(JSON.stringify(r.body), patron); };
    const enCentral = (accion, datos) => pedir('central', 'POST', `/chips/almacen-central/${accion}`, { solicitud: randomUUID(), ...datos });
    const enSede = (accion, datos, quien = 'central') => pedir(quien, 'POST', `/chips/inventario-fisico/${accion}`, { solicitud: randomUUID(), ...datos });
    const chipsDe = async (sede = '98') => {
        const r = bien(await pedir('central', 'GET', `/chips/inventario-fisico?plantaKey=${sede}`));
        return { fisico: r.saldos.fisico, pendiente: r.saldos.pendiente, central: r.centralDisponible };
    };
    const huella = async () => (await uno(`SELECT (SELECT count(*) FROM fg_chip_inventario_pendiente) || '|' || (SELECT count(*) FROM fg_chip_almacen_central) || '|'
        || COALESCE((SELECT saldo FROM fg_chip_almacen_central_saldo), 0) || '|' || (SELECT count(*) FROM fg_correlativo_movimiento) || '|'
        || (SELECT count(*) FROM fg_almacen_central_movimiento) || '|' || (SELECT count(*) FROM fg_correlativo_certificado_sede) || '|'
        || (SELECT COALESCE(string_agg(serie || recurso || saldo, ',' ORDER BY serie, recurso), '') FROM fg_almacen_central_saldo) AS h`)).h;
    const sinCambios = async (tarea) => { const antes = await huella(); await tarea(); assert.equal(await huella(), antes, 'no quedó ningún rastro'); };

    const CO = '/certificados/correlativos-sede';
    const corrCentral = (accion, datos) => pedir('central', 'POST', `${CO}/almacen-central/${accion}`, { idempotencia: randomUUID(), ...datos });
    const corrSede = (datos, quien = 'central') => pedir(quien, 'POST', CO, { idempotencia: randomUUID(), plantaKey: '98', ...datos });
    const materialCentral = async (serie, quien = 'central') => bien(await pedir(quien, 'GET', `${CO}/central-disponible`)).find((f) => f.serie === serie).central;
    const materialSede = async (serie, sede = '98') => Object.fromEntries((await admin.query('SELECT recurso, saldo::int FROM fg_correlativo_saldo WHERE planta_key = $1 AND serie = $2',
        [sede, serie])).rows.map((f) => [f.recurso, f.saldo]));

    // ---- Datos anteriores: una recepción de 999 chips que la versión anterior aceptó sin mirar el central ----
    const ERROR = randomUUID();
    await t.test('una base con recepciones antiguas sin origen recibe la 021 sin cambiar ningún dato', async () => {
        // La misma huella que usan el maestro y la verificación: no distingue las dos formas en que PostgreSQL escribe un CHECK.
        const catalogo = async () => (await admin.query(`SELECT * FROM (${INVENTARIO}) x ORDER BY tipo, tabla, nombre`)).rows;
        // Las posteriores amplían objetos de la 021: se retiran para probar la 021 sola y se vuelven a instalar al final.
        const completa = await catalogo();
        await consultas(siguiente('_reversion'));
        const con021 = await catalogo();
        await consultas(migracion('_reversion'));
        assert.notDeepEqual(await catalogo(), con021);
        // Como en la versión anterior: 200 legítimos de antes y 999 escritos por error, 3 ya con código.
        await admin.query(`INSERT INTO fg_chip_inventario_pendiente(solicitud, producto_inventariable_id, sede_origen, tipo, cantidad, usuario, fecha)
            VALUES ('${randomUUID()}', 9101, '98', 'RECEPCION', 203, 'surco', now() - interval '20 days')`);
        await admin.query(`INSERT INTO fg_chip(producto_inventariable_id, numero_chip, planta_actual_key, creado_por) SELECT 9101, 'VIEJO-' || n, '98', 'surco' FROM generate_series(1, 3) n;
            INSERT INTO fg_chip_inventario_pendiente(solicitud, producto_inventariable_id, sede_origen, tipo, cantidad, codigos, usuario, fecha)
            VALUES ('${randomUUID()}', 9101, '98', 'CONSOLIDACION', 3, ARRAY['VIEJO-1', 'VIEJO-2', 'VIEJO-3'], 'surco', now() - interval '19 days')`);
        const semilla = randomUUID();
        await admin.query(`INSERT INTO fg_chip_almacen_central(solicitud, producto_inventariable_id, tipo, cantidad, usuario, fecha) VALUES ($1, 9101, 'RECEPCION', 1, 'central', now() - interval '10 days')`, [semilla]);
        await admin.query(`INSERT INTO fg_chip_almacen_central(solicitud, producto_inventariable_id, tipo, cantidad, usuario, fecha, anula_solicitud, observacion)
            VALUES ($1, 9101, 'ANULACION', 1, 'central', now() - interval '9 days', $2, 'Prueba')`, [randomUUID(), semilla]);
        await admin.query(`INSERT INTO fg_chip_inventario_pendiente(solicitud, producto_inventariable_id, sede_origen, tipo, cantidad, usuario)
            VALUES ($1, 9101, '98', 'RECEPCION', 999, 'surco')`, [ERROR]);

        const [previa, fotoAntes] = await consultas(migracion('_previa'));
        assert.deepEqual(previa.filter((f) => f.resultado !== 'OK'), []);
        await consultas(migracion());
        await consultas(migracion());
        assert.deepEqual(await catalogo(), con021, 'repetirla deja la misma estructura');
        const [verificacion, fotoDespues] = await consultas(migracion('_verificacion'));
        assert.deepEqual(verificacion.filter((f) => f.resultado !== 'OK'), []);
        assert.deepEqual(fotoDespues, fotoAntes, 'instalar no cambia ningún dato');
        assert.deepEqual(await chipsDe(), { fisico: 1202, pendiente: 1199, central: 0 });
        await consultas(siguiente());
        assert.deepEqual(await catalogo(), completa);
    });

    await t.test('diagnóstico de solo lectura: identifica los 999 y no toca nada', async () => {
        await sinCambios(async () => {
            const [porSede, sinOrigen, directos, desacuerdos, material, kardex] = await consultas(migracion('_diagnostico'));
            const surco = porSede.find((f) => f.sede === 'SURCO');
            assert.deepEqual([surco.fisico, surco.pendientes, surco.recibido_sin_origen_central, surco.recibido_del_central].map(Number), [1202, 1199, 1202, 0]);
            assert.deepEqual(sinOrigen.map((f) => [f.sede, f.cantidad, f.usuario, f.se_puede_revertir, f.situacion.split(':')[0]]), [
                ['SURCO', 999, 'surco', 'SI, COMPLETA', 'REVISAR'], ['SURCO', 203, 'surco', 'SI, COMPLETA', 'ANTERIOR AL USO DEL ALMACEN CENTRAL']]);
            assert.equal(sinOrigen[0].solicitud, ERROR);
            assert.deepEqual([directos, desacuerdos, material, kardex], [[], [], [], []]);
        });
    });

    await t.test('reversión: exige autorización, conserva el original y no se repite', async () => {
        const revertir = (solicitud, motivo, autoriza) => enSesion(async (c) => {
            await c.query("SELECT set_config('faregas.reversion_autorizada', $1, false), set_config('faregas.reversion_motivo', $2, false), set_config('faregas.reversion_autoriza', $3, false)",
                [solicitud, motivo, autoriza]);
            return [].concat(await c.query(migracion('_reversion_recepcion'))).find((r) => r.command === 'SELECT').rows;
        });
        await sinCambios(async () => {
            await assert.rejects(consultas(migracion('_reversion_recepcion')), /REVERSION_NO_AUTORIZADA/);
            await assert.rejects(revertir(ERROR, '', 'Kelly'), /REVERSION_NO_AUTORIZADA/);
            await assert.rejects(revertir(ERROR, 'x', ''), /REVERSION_NO_AUTORIZADA/);
            await assert.rejects(revertir(randomUUID(), 'x', 'Kelly'), /RECEPCION_NO_ENCONTRADA/);
            // Ni la aplicación ni una inserción directa la hacen sin nombrar la solicitud.
            await assert.rejects(db.query(`INSERT INTO fg_chip_inventario_pendiente(solicitud, producto_inventariable_id, sede_origen, tipo, cantidad, usuario, revierte_solicitud, motivo)
                VALUES ($1, 9101, '98', 'REVERSION', 999, 'x', $2, 'x')`, [randomUUID(), ERROR]), /REVERSION_NO_AUTORIZADA/);
        });
        const [constancia] = await revertir(ERROR, 'Cantidad escrita por error', 'Responsable de prueba');
        assert.deepEqual([constancia.recepcion_original, constancia.cantidad, constancia.sede], [ERROR, 999, 'SURCO']);
        assert.deepEqual(await chipsDe(), { fisico: 203, pendiente: 200, central: 0 });
        assert.equal((await uno('SELECT cantidad FROM fg_chip_inventario_pendiente WHERE solicitud = $1', [ERROR])).cantidad, 999, 'el movimiento original se conserva');
        assert.equal((await uno("SELECT datos->>'recepcion' AS r FROM fg_auditoria_acceso WHERE evento = 'CHIP_RECEPCION_SIN_CENTRAL_REVERTIDA'")).r, ERROR);
        await assert.rejects(revertir(ERROR, 'x', 'x'), /RECEPCION_YA_REVERTIDA/);
        const k = bien(await pedir('central', 'GET', '/chips/inventario-fisico/kardex?plantaKey=98'));
        assert.deepEqual([k.movimientos[0].tipo, k.movimientos[0].salida, k.saldoActual, k.saldoInicial], ['REVERSION', 999, 203, 0]);
        // La migración ya no se puede retirar: hay reversiones que dependen de ella.
        await assert.rejects(consultas(migracion('_reversion')), /FG021_REVERSION_NO_SEGURA/);
    });

    // ---- Chips ----
    const base = 203;
    await t.test('chips: con 100 en el central, 999 y 101 se rechazan y 100 se aprueban; con 0 no se recibe ni 1', async () => {
        bien(await enCentral('recepciones', { cantidad: 100 }));
        assert.equal((await chipsDe()).central, 100, 'la pantalla de la sede muestra el saldo central');
        await sinCambios(async () => {
            for (const cantidad of [999, 101]) mal(await enSede('recepciones', { plantaKey: '98', cantidad }, 'surco'), 409, /CENTRAL_SALDO_INSUFICIENTE.*tiene 100 chips/);
            for (const cantidad of [0, -5, 1.5, '50', null]) mal(await enSede('recepciones', { plantaKey: '98', cantidad }, 'surco'), 409, /CANTIDAD_INVALIDA/);
        });
        bien(await enSede('recepciones', { plantaKey: '98', cantidad: 100 }, 'surco'));
        assert.deepEqual(await chipsDe(), { fisico: base + 100, pendiente: 300, central: 0 });
        await sinCambios(async () => {
            mal(await enSede('recepciones', { plantaKey: '98', cantidad: 1 }, 'surco'), 409, /CENTRAL_SALDO_INSUFICIENTE/);
            mal(await enCentral('distribuciones', { plantaKey: '98', cantidad: 1 }), 409, /CENTRAL_SALDO_INSUFICIENTE/);
        });
    });

    await t.test('chips: distribución parcial a varias sedes desde las dos pantallas, sin duplicar ni superar el total', async () => {
        bien(await enCentral('recepciones', { cantidad: 100 }));
        const solicitud = randomUUID();
        bien(await enCentral('distribuciones', { plantaKey: '13', cantidad: 30, solicitud }));
        // Lo que el central ya distribuyó figura en la sede; volver a enviarlo desde la sede no lo suma otra vez.
        bien(await enSede('recepciones', { plantaKey: '13', cantidad: 30, solicitud }));
        assert.deepEqual(await chipsDe('13'), { fisico: 30, pendiente: 30, central: 70 });
        mal(await enSede('recepciones', { plantaKey: '160', cantidad: 30, solicitud }), 409);
        bien(await enSede('recepciones', { plantaKey: '160', cantidad: 50 }));
        mal(await enSede('recepciones', { plantaKey: '98', cantidad: 21 }), 409, /tiene 20 chips/);
        bien(await enCentral('distribuciones', { plantaKey: '98', cantidad: 20 }));
        assert.deepEqual([(await chipsDe('13')).fisico, (await chipsDe('160')).fisico, await chipsDe()],
            [30, 50, { fisico: base + 120, pendiente: 320, central: 0 }]);
    });

    await t.test('chips: consolidar no aumenta el stock y transferir lo descuenta del origen', async () => {
        const numeros = Array.from({ length: 10 }, (_, i) => `LAB-${i}`);
        bien(await enSede('consolidaciones', { plantaKey: '13', numeros }));
        assert.deepEqual(await chipsDe('13'), { fisico: 30, pendiente: 20, central: 0 });
        mal(await enSede('consolidaciones', { plantaKey: '13', numeros: Array.from({ length: 21 }, (_, i) => `OTRO-${i}`) }), 409);
        bien(await enSede('transferencias', { plantaKey: '13', destinoKey: '160', cantidad: 15 }));
        assert.deepEqual([await chipsDe('13'), await chipsDe('160')], [{ fisico: 15, pendiente: 5, central: 0 }, { fisico: 65, pendiente: 65, central: 0 }]);
        mal(await enSede('transferencias', { plantaKey: '13', destinoKey: '160', cantidad: 6 }), 409);
    });

    await t.test('chips: una distribución equivocada vuelve al central una sola vez, y solo si la sede no la usó', async () => {
        bien(await enCentral('recepciones', { cantidad: 40 }));
        const solicitud = randomUUID();
        bien(await enCentral('distribuciones', { plantaKey: '160', cantidad: 40, solicitud }));
        mal(await enCentral(`distribuciones/${solicitud}/anular`, {}), 409, /MOTIVO/);
        const deshacer = randomUUID();
        const r = await Promise.all([1, 2].map(() => enCentral(`distribuciones/${solicitud}/anular`, { solicitud: deshacer, observacion: 'Sede equivocada' })));
        r.forEach(bien);
        assert.deepEqual(await chipsDe('160'), { fisico: 65, pendiente: 65, central: 40 });
        assert.ok((await enCentral(`distribuciones/${solicitud}/anular`, { observacion: 'Otra vez' })).status < 500);
        assert.equal((await chipsDe('160')).central, 40, 'no vuelve dos veces');
        const otra = randomUUID();
        bien(await enCentral('distribuciones', { plantaKey: '13', cantidad: 40, solicitud: otra }));
        bien(await enSede('transferencias', { plantaKey: '13', destinoKey: '98', cantidad: 10 }));
        await sinCambios(async () => mal(await enCentral(`distribuciones/${otra}/anular`, { observacion: 'x' }), 409));
    });

    await t.test('chips: ocho usuarios a la vez sobre 100 disponibles y reintentos de la misma solicitud', async () => {
        bien(await enCentral('recepciones', { cantidad: 100 }));
        const antes = (await chipsDe()).fisico + (await chipsDe('13')).fisico + (await chipsDe('160')).fisico;
        const r = await Promise.all(Array.from({ length: 8 }, (_, i) => (i % 2 ? enCentral('distribuciones', { plantaKey: ['98', '13', '160'][i % 3], cantidad: 30 })
            : enSede('recepciones', { plantaKey: ['98', '13', '160'][i % 3], cantidad: 30 }))));
        assert.deepEqual([r.filter((x) => x.status < 300).length, r.filter((x) => x.status === 409).length], [3, 5], JSON.stringify(r.map((x) => x.status)));
        const despues = (await chipsDe()).fisico + (await chipsDe('13')).fisico + (await chipsDe('160')).fisico;
        assert.deepEqual([(await chipsDe()).central, despues - antes], [10, 90]);
        const solicitud = randomUUID();
        (await Promise.all(Array.from({ length: 6 }, () => enSede('recepciones', { plantaKey: '98', cantidad: 4, solicitud })))).forEach(bien);
        assert.equal((await chipsDe()).central, 6, 'seis reintentos cuentan una vez');
    });

    await t.test('un fallo a mitad de la operación no deja medio movimiento', async () => {
        const romper = (tabla, condicion) => admin.query(`CREATE FUNCTION lab_falla() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'FALLO_LAB'; END $$;
            CREATE TRIGGER zz_lab_falla AFTER INSERT ON ${tabla} FOR EACH ROW WHEN (${condicion}) EXECUTE FUNCTION lab_falla()`);
        const reparar = (tabla) => admin.query(`DROP TRIGGER zz_lab_falla ON ${tabla}; DROP FUNCTION lab_falla()`);
        t.mock.method(console, 'error', () => {});
        const solicitud = randomUUID();
        await romper('fg_chip_inventario_pendiente', 'TRUE');
        await sinCambios(async () => { assert.ok((await enSede('recepciones', { plantaKey: '98', cantidad: 6, solicitud })).status >= 400); });
        await reparar('fg_chip_inventario_pendiente');
        bien(await enSede('recepciones', { plantaKey: '98', cantidad: 6, solicitud }));
        assert.equal((await chipsDe()).central, 0, 'el reintento con la misma solicitud sí se registra, una vez');

        bien(await corrCentral('recepciones', { tipoCertificado: 'CONFORMIDAD', rangoInicio: 90001, rangoFin: 90005, hojas: 5, stickers: 5 }));
        await romper('fg_correlativo_movimiento', "NEW.recurso = 'STICKER'");
        const datos = { plantaKey: '98', tipoCertificado: 'CONFORMIDAD', rangoInicio: 90001, rangoFin: 90005, hojas: 5, stickers: 5, idempotencia: randomUUID() };
        await sinCambios(async () => { assert.ok((await corrSede(datos)).status >= 400); });
        await reparar('fg_correlativo_movimiento');
        bien(await corrSede(datos));
        const { filas } = bien(await pedir('central', 'GET', `${CO}/recepciones?plantaKey=98`));
        bien(await pedir('central', 'POST', `${CO}/${filas[0].id}/anular`, { motivo: 'Fin de la prueba' }));
        assert.deepEqual((await materialCentral('39')), { CORRELATIVO: 5, HOJA: 5, STICKER: 5 }, 'anular en la sede devuelve el material al central');
        const { solicitud: recepcion } = await uno("SELECT solicitud FROM fg_almacen_central_movimiento WHERE numero_desde = 90001 AND tipo = 'RECEPCION'");
        bien(await corrCentral(`recepciones/${recepcion}/anular`, { motivo: 'Fin de la prueba' }));
    });

    await t.test('por SQL directo con la cuenta de la aplicación tampoco se crea stock', async () => {
        await sinCambios(async () => {
            await assert.rejects(db.query(`INSERT INTO fg_chip_inventario_pendiente(solicitud, producto_inventariable_id, sede_origen, tipo, cantidad, usuario)
                VALUES ($1, 9101, '98', 'RECEPCION', 999, 'x')`, [randomUUID()]), /RECEPCION_SIN_ORIGEN_CENTRAL/);
            await assert.rejects(db.query(`INSERT INTO fg_chip_almacen_central(solicitud, producto_inventariable_id, tipo, cantidad, sede_destino, usuario)
                VALUES ($1, 9101, 'DISTRIBUCION', 1, '98', 'x')`, [randomUUID()]), /MOVIMIENTO_CENTRAL_INCOMPLETO|CENTRAL_SALDO_INSUFICIENTE/);
            await assert.rejects(db.query('UPDATE fg_chip_inventario_pendiente SET cantidad = 1'), /permis/i);
            await assert.rejects(admin.query('UPDATE fg_chip_inventario_pendiente SET cantidad = 1'), /INMUTABLE/i);
            await assert.rejects(admin.query('DELETE FROM fg_chip_inventario_pendiente'), /INMUTABLE/i);
            for (const [recurso, tipo] of [['HOJA', 'RECEPCION'], ['STICKER', 'AJUSTE']]) {
                await assert.rejects(db.query(`INSERT INTO fg_correlativo_movimiento(clave, planta_key, serie, recurso, tipo, entrada, motivo, usuario)
                    VALUES ($1, '98', '39', $2, $3, 50, 'x', 'x')`, [randomUUID(), recurso, tipo]), /RECEPCION_SIN_ORIGEN_CENTRAL|AJUSTE_NO_SUMA_STOCK/);
            }
            await assert.rejects(db.query(`INSERT INTO fg_correlativo_certificado_sede(planta_key, rango_inicio, rango_fin, numero_actual, estado, tipo_certificado_clave, codigo_dg, fecha_recepcion, responsable)
                VALUES ('98', 5000, 5009, 4999, 'VIGENTE', 'CONFORMIDAD', '39', CURRENT_DATE, 'x')`), /RECEPCION_SIN_ORIGEN_CENTRAL/);
            for (const ruta of ['/chips/ingresos', '/chips/ingresos/proponer-codigos', '/chips/inventario-cantidad/ingresos', '/certificados/correlativos', '/certificados/correlativos-plan/aplicar']) {
                mal(await pedir('central', 'POST', ruta, { plantaKey: '98', numeros: ['X1'], cantidad: 5 }), 410);
            }
        });
    });

    // ---- Correlativos, hojas y stickers ----
    await t.test('correlativos: DG-22 20, DG-39 20 y DG-41 10; cada tipo solo gasta su propio saldo y sus propios números', async () => {
        bien(await corrCentral('recepciones', { tipoCertificado: 'GNV_ANUAL', rangoInicio: 1, rangoFin: 20 }));
        bien(await corrCentral('recepciones', { tipoCertificado: 'CONFORMIDAD', rangoInicio: 1001, rangoFin: 1020 }));
        bien(await corrCentral('recepciones', { tipoCertificado: 'GLP_ANUAL', rangoInicio: 501, rangoFin: 510 }));
        assert.deepEqual([await materialCentral('22', 'surco'), await materialCentral('39', 'surco'), await materialCentral('41', 'surco')].map((m) => m.CORRELATIVO), [20, 20, 10]);
        await sinCambios(async () => {
            mal(await corrSede({ tipoCertificado: 'CONFORMIDAD', rangoInicio: 1001, rangoFin: 1040 }, 'surco'), 409, /tiene 20 correlativos DG-39/);
            mal(await corrCentral('distribuciones', { plantaKey: '98', tipoCertificado: 'CONFORMIDAD', rangoInicio: 1001, rangoFin: 1040 }), 409, /CENTRAL_SALDO_INSUFICIENTE/);
            // Cantidad correcta, números que no son los del central.
            mal(await corrSede({ tipoCertificado: 'CONFORMIDAD', rangoInicio: 1, rangoFin: 20 }, 'surco'), 409, /CENTRAL_RANGO_NO_DISPONIBLE/);
            mal(await corrSede({ tipoCertificado: 'CONFORMIDAD', rangoInicio: 1011, rangoFin: 1030 }, 'surco'), 409, /CENTRAL_RANGO_NO_DISPONIBLE/);
            mal(await corrSede({ tipoCertificado: 'GLP_ANUAL', rangoInicio: 501, rangoFin: 511 }, 'surco'), 409, /tiene 10 correlativos DG-41/);
        });
        bien(await corrSede({ tipoCertificado: 'CONFORMIDAD', rangoInicio: 1001, rangoFin: 1020 }, 'surco'));
        assert.deepEqual([(await materialCentral('39')).CORRELATIVO, (await materialSede('39')).CORRELATIVO], [0, 20]);
        await sinCambios(async () => {
            mal(await corrSede({ tipoCertificado: 'CONFORMIDAD', rangoInicio: 1021, rangoFin: 1021 }, 'surco'), 409, /tiene 0 correlativos DG-39/);
            mal(await corrSede({ tipoCertificado: 'CONFORMIDAD', rangoInicio: 1001, rangoFin: 1001, plantaKey: '13' }), 409);
        });
        assert.deepEqual([(await materialCentral('22')).CORRELATIVO, (await materialCentral('41')).CORRELATIVO], [20, 10], 'DG-22 y DG-41 intactos');
    });

    await t.test('rangos inexistentes o ya distribuidos se rechazan; el mismo rango a la vez va a una sola sede', async () => {
        bien(await corrSede({ tipoCertificado: 'GNV_ANUAL', rangoInicio: 6, rangoFin: 10 }));
        await sinCambios(async () => {
            for (const [a, b] of [[6, 10], [10, 12], [900, 905], [1, 20]]) mal(await corrSede({ tipoCertificado: 'GNV_ANUAL', rangoInicio: a, rangoFin: b, plantaKey: '13' }), 409);
        });
        const r = await Promise.all(['98', '13', '160', '98', '13'].map((plantaKey, i) => (i % 2 ? corrCentral('distribuciones', { plantaKey, tipoCertificado: 'GNV_ANUAL', rangoInicio: 11, rangoFin: 15 })
            : corrSede({ plantaKey, tipoCertificado: 'GNV_ANUAL', rangoInicio: 11, rangoFin: 15 }))));
        assert.deepEqual(r.map((x) => x.status).sort(), [201, 409, 409, 409, 409]);
        const idempotencia = randomUUID();
        const repetidas = await Promise.all(Array.from({ length: 5 }, () => corrSede({ tipoCertificado: 'GNV_ANUAL', rangoInicio: 16, rangoFin: 20, idempotencia })));
        assert.equal(new Set(repetidas.map((x) => bien(x).id)).size, 1, 'cinco reintentos son una sola recepción');
        assert.equal((await materialCentral('22')).CORRELATIVO, 5);
    });

    await t.test('hojas y stickers se agotan por separado, y ninguno usa el saldo del otro ni el de otro tipo', async () => {
        bien(await corrCentral('recepciones', { tipoCertificado: 'GLP_ANUAL', hojas: 30, stickers: 5 }));
        bien(await corrCentral('recepciones', { tipoCertificado: 'GNV_ANUAL', stickers: 100 }));
        await sinCambios(async () => {
            mal(await corrSede({ tipoCertificado: 'GLP_ANUAL', stickers: 6 }), 409, /tiene 5 stickers DG-41/);
            // Si una parte no alcanza, no se registra nada de la solicitud.
            mal(await corrSede({ tipoCertificado: 'GLP_ANUAL', hojas: 10, stickers: 6 }), 409);
            mal(await corrSede({ tipoCertificado: 'GLP_ANUAL', hojas: 31 }), 409, /tiene 30 hojas DG-41/);
            mal(await corrSede({ tipoCertificado: 'CONFORMIDAD', hojas: 1 }), 409, /tiene 0 hojas DG-39/);
        });
        bien(await corrSede({ tipoCertificado: 'GLP_ANUAL', stickers: 5 }));
        assert.deepEqual(await materialCentral('41'), { CORRELATIVO: 10, HOJA: 30, STICKER: 0 });
        const r = await Promise.all(Array.from({ length: 5 }, () => corrSede({ tipoCertificado: 'GLP_ANUAL', hojas: 10 })));
        assert.deepEqual(r.map((x) => x.status).sort(), [201, 201, 201, 409, 409]);
        assert.deepEqual([await materialCentral('41'), (await materialSede('41')).HOJA], [{ CORRELATIVO: 10, HOJA: 0, STICKER: 0 }, 30]);
    });

    await t.test('ajustar no suma, editar no cambia cantidades y devolver hojas sueltas las regresa al central', async () => {
        const ajuste = (extra) => pedir('surco', 'POST', `${CO}/ajustes`, { plantaKey: '98', serie: '41', recurso: 'HOJA', cantidad: 5, motivo: 'x', idempotencia: randomUUID(), ...extra });
        await sinCambios(async () => mal(await ajuste({ tipo: 'AJUSTE', sentido: 'ENTRADA' }), 409, /AJUSTE_NO_SUMA_STOCK/));
        const perdida = bien(await ajuste({ tipo: 'PERDIDA' }));
        assert.equal((await materialSede('41')).HOJA, 25);
        bien(await pedir('surco', 'POST', `${CO}/movimientos/${perdida.id}/compensar`, { motivo: 'Aparecieron' }));
        assert.equal((await materialSede('41')).HOJA, 30, 'compensar solo repone lo que ese ajuste quitó');
        const { id } = await uno("SELECT id FROM fg_correlativo_movimiento WHERE serie = '41' AND recurso = 'HOJA' AND tipo = 'RECEPCION' ORDER BY id LIMIT 1");
        bien(await pedir('surco', 'POST', `${CO}/movimientos/${id}/compensar`, { motivo: 'Sede equivocada' }));
        mal(await pedir('surco', 'POST', `${CO}/movimientos/${id}/compensar`, { motivo: 'Otra vez' }), 409);
        assert.deepEqual([(await materialSede('41')).HOJA, (await materialCentral('41')).HOJA], [20, 10]);
    });

    await t.test('permisos y sedes: cada quien recibe solo en su sede y sin permiso no recibe', async () => {
        bien(await enCentral('recepciones', { cantidad: 5 }));
        await sinCambios(async () => {
            mal(await enSede('recepciones', { plantaKey: '13', cantidad: 1 }, 'surco'), 403);
            mal(await enSede('recepciones', { plantaKey: '98', cantidad: 1 }, 'miron'), 403);
            mal(await corrSede({ plantaKey: '13', tipoCertificado: 'GLP_ANUAL', hojas: 1 }, 'surco'), 403);
            mal(await corrSede({ tipoCertificado: 'GLP_ANUAL', hojas: 1 }, 'miron'), 403);
            mal(await pedir('miron', 'GET', `${CO}/central-disponible`), 403);
            // Recibir en su sede no da acceso al Almacén central.
            mal(await pedir('surco', 'POST', '/chips/almacen-central/recepciones', { solicitud: randomUUID(), cantidad: 1 }), 403);
            mal(await pedir('surco', 'POST', '/chips/almacen-central/distribuciones', { solicitud: randomUUID(), cantidad: 1, plantaKey: '98' }), 403);
            mal(await pedir('surco', 'POST', `${CO}/almacen-central/recepciones`, { idempotencia: randomUUID(), tipoCertificado: 'GLP_ANUAL', hojas: 1 }), 403);
        });
        bien(await enSede('recepciones', { plantaKey: '98', cantidad: 5 }, 'surco'));
    });

    await t.test('al final todo saldo es igual a su Kardex y el diagnóstico no encuentra desacuerdos', async () => {
        const [verificacion] = await consultas(migracion('_verificacion'));
        assert.deepEqual(verificacion.filter((f) => f.resultado !== 'OK'), []);
        const [, sinOrigen, directos, desacuerdos, material, kardex] = await consultas(migracion('_diagnostico'));
        assert.deepEqual(sinOrigen.map((f) => [f.cantidad, f.situacion.split(':')[0]]), [[999, 'REVERTIDA'], [203, 'ANTERIOR AL USO DEL ALMACEN CENTRAL']]);
        assert.deepEqual([directos, desacuerdos, material, kardex], [[], [], [], []]);
        for (const sede of ['98', '13', '160']) {
            const k = bien(await pedir('central', 'GET', `/chips/inventario-fisico/kardex?plantaKey=${sede}`));
            assert.deepEqual([k.saldoActual, k.saldoInicial], [(await chipsDe(sede)).fisico, 0], `Kardex de la sede ${sede}`);
        }
        const { n } = await uno(`SELECT count(*)::int n FROM fg_chip_almacen_central c WHERE tipo = 'DISTRIBUCION'
            AND (SELECT count(*) FROM fg_chip_inventario_pendiente p WHERE p.solicitud = c.solicitud) <> 1`);
        assert.equal(n, 0, 'cada distribución tiene una sola recepción');
    });
});

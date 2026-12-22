// Permisos dinámicos de Correlativos por HTTP: perfiles creados y editados con la gestión de perfiles existente.
// Sólo se ejecuta con FAREGAS_LAB_PORT y FAREGAS_KARDEX_LAB_DB contra un PostgreSQL 17 local y aislado con la migración 016.
const puerto = process.env.FAREGAS_LAB_PORT;
const base = process.env.FAREGAS_KARDEX_LAB_DB;
const activo = Boolean(puerto && base);
if (activo) {
    Object.assign(process.env, {
        NODE_ENV: 'test', APP_DATABASE_ENVIRONMENT: 'DESARROLLO', DB_HOST: '127.0.0.1', DB_PORT: puerto, DB_NAME: base,
        DB_USER: 'faregas_app_user', DB_PASSWORD: 'lab', JWT_SECRET_FAREGAS: 'laboratorio', NUBEFACT_ENABLED: 'false',
        FAREGAS_NUBEFACT_DEMO_ONLY: 'false', FAREGAS_NUBEFACT_DEMO_COMPARTIDO: 'false'
    });
}
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { conHojas, abastecerCorrelativos } = require('./laboratorio/abastecer-central.cjs');

test('permisos configurables de Correlativos y Kardex', { skip: !activo }, async (t) => {
    const jwt = require('jsonwebtoken');
    const express = require('express');
    const db = require('../../../config/database');
    const alertas = require('../services/faregas-correlativos-alertas.service');
    const admin = new Pool({ host: '127.0.0.1', port: puerto, user: 'faregas_sandbox', database: base });
    assert.equal((await db.query('SELECT host(inet_server_addr()) AS h')).rows[0].h, '127.0.0.1');

    await admin.query(`
        INSERT INTO fg_empresa(key, nombre) VALUES ('FAREGAS', 'Laboratorio') ON CONFLICT DO NOTHING;
        INSERT INTO fg_planta(key, nombre, empresa_key) VALUES ('P1', 'SEDE UNO', 'FAREGAS'), ('P2', 'SEDE DOS', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil(clave, nombre, visible) VALUES ('P_GESTOR', 'Gestor de perfiles', TRUE);
        INSERT INTO fg_perfil_permiso(perfil_clave, permiso_clave) VALUES ('P_GESTOR', 'MENU_USUARIOS');
        -- Un gestor solo reparte permisos que él mismo tiene.
        INSERT INTO fg_perfil_permiso(perfil_clave, permiso_clave) SELECT 'P_GESTOR', clave FROM fg_permiso ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_planta(perfil_clave, planta_key) VALUES ('P_GESTOR', 'P1'), ('P_GESTOR', 'P2');
        INSERT INTO fg_perfil(clave, nombre, visible) VALUES ('P_SIN', 'Sin permisos', TRUE);
        INSERT INTO fg_perfil_planta(perfil_clave, planta_key) VALUES ('P_SIN', 'P1')`);

    const app = express();
    app.use(express.json());
    app.use('/api', require('../routes/faregas.routes'));
    const servidor = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
    t.after(async () => { await new Promise((ok) => servidor.close(ok)); await db.end(); await admin.end(); });
    const pedir = async (token, metodo, ruta, body) => {
        const r = await fetch(`http://127.0.0.1:${servidor.address().port}/api${ruta}`, {
            method: metodo, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' },
            body: body && JSON.stringify(body)
        });
        return { status: r.status, body: await r.json().catch(() => ({})) };
    };
    const usuario = async (username, perfil, sedes) => {
        await admin.query("INSERT INTO fg_usuario(username, user_type, contrasenha, perfil_id, estado) VALUES ($1, 'LAB', 'x', $2, TRUE)", [username, perfil]);
        for (const s of sedes) await admin.query('INSERT INTO fg_usuario_planta(usuario_username, plantas_key) VALUES ($1, $2)', [username, s]);
        const session_jti = randomUUID();
        await db.query(`INSERT INTO fg_usuario_sesion (usuario_username, session_jti, planta_key, access_expires_utc)
            VALUES ($1, $2, $3, now() + interval '2 days')`, [username, session_jti, sedes[0]]);
        return jwt.sign({ username, perfil_id: perfil, planta_key: sedes[0], session_jti, faregas_flow: 'authenticated' }, 'laboratorio', { expiresIn: '1h' });
    };
    const gestor = await usuario('p_gestor', 'P_GESTOR', ['P1', 'P2']);
    const bien = (r) => { assert.ok(r.status < 300, JSON.stringify(r)); return r.body.data ?? r.body; };
    const perfiles = (metodo, clave, datos) => pedir(gestor, metodo, `/usuarios/perfiles${clave ? `/${clave}` : ''}`, datos);
    const asignados = async (perfil) => (await admin.query('SELECT permiso_clave FROM fg_perfil_permiso WHERE perfil_clave = $1 ORDER BY 1', [perfil]))
        .rows.map((f) => f.permiso_clave);
    const C = '/certificados/correlativos-sede';
    const LECTURAS = ['catalogo', 'disponibilidad', 'recepciones', 'movimientos', 'reservas', 'eventos'];
    const recibir = async (token, desde, hasta, plantaKey = 'P1') => {
        const datos = conHojas({ plantaKey, tipoCertificado: 'GLP_ANUAL', rangoInicio: desde,
        rangoFin: hasta, fechaRecepcion: '2026-11-16', responsable: 'PRUEBA', idempotencia: randomUUID() });
        // Si los números ya existen, el central los rechaza y la API responde lo que corresponda.
        await abastecerCorrelativos(db, datos, 'p_gestor').catch(() => {});
        return pedir(token, 'POST', C, datos);
    };
    const ajuste = (numeroDesde, tipo = 'INUTILIZACION', plantaKey = 'P1') => ({ plantaKey, serie: '41', recurso: 'CORRELATIVO', tipo, numeroDesde,
        motivo: 'Prueba', idempotencia: randomUUID() });

    let almacen;
    await t.test('un perfil nuevo con Correlativos accede a todas las secciones sin cambiar código', async () => {
        const catalogo = bien(await pedir(gestor, 'GET', '/usuarios/permisos'));
        const claves = (Array.isArray(catalogo) ? catalogo : catalogo.permisos).map((p) => p.clave);
        for (const p of ['MENU_CONFIGURACION_CORRELATIVOS', 'FAREGAS_NOTIFICACION_CORRELATIVOS_RECIBIR', 'FAREGAS_CORRELATIVOS_AJUSTAR',
            'FAREGAS_CORRELATIVOS_COMPENSAR', 'FAREGAS_CORRELATIVOS_CERRAR', 'FAREGAS_CORRELATIVOS_ACTIVAR', 'FAREGAS_CORRELATIVOS_CONFIGURAR']) {
            assert.ok(claves.includes(p), `${p} aparece en la gestión de perfiles`);
        }
        bien(await perfiles('POST', '', { clave: 'ALMACEN_NORTE', nombre: 'Almacén norte', visible: true, sedes: ['P1'],
            permisos: ['MENU_CONFIGURACION', 'MENU_CONFIGURACION_CORRELATIVOS'] }));
        almacen = await usuario('p_almacen', 'ALMACEN_NORTE', ['P1']);
        for (const seccion of LECTURAS) bien(await pedir(almacen, 'GET', `${C}/${seccion}`));
        assert.equal((await recibir(almacen, 500, 549)).status, 201);
        assert.deepEqual(bien(await pedir(almacen, 'GET', `${C}/catalogo`)).permisos,
            { ajustar: false, compensar: false, cerrar: false, activar: false, configurar: false });
    });

    await t.test('cada operación sensible se habilita y deshabilita por separado', async () => {
        const rango = Number((await admin.query("SELECT id FROM fg_correlativo_certificado_sede WHERE planta_key = 'P1'")).rows[0].id);
        const libre = bien(await recibir(almacen, 600, 609)).id;
        let numero = 520;
        let movimiento = null;
        const operaciones = {
            AJUSTAR: ['PERDIDA', 'DETERIORO', 'INUTILIZACION'].map((tipo) => async () => {
                const r = await pedir(almacen, 'POST', `${C}/ajustes`, ajuste(numero += 1, tipo));
                movimiento = r.body.data?.id ?? movimiento;
                return r;
            }),
            COMPENSAR: [() => pedir(almacen, 'POST', `${C}/movimientos/${movimiento || 1}/compensar`, { motivo: 'Prueba' })],
            CONFIGURAR: [() => pedir(almacen, 'PUT', `${C}/tipos/GLP_ANUAL/configuracion`, { hojasPorCertificado: null, stickersPorCertificado: null,
                hojasObligatorio: false, stickersObligatorio: false })],
            CERRAR: [() => pedir(almacen, 'GET', `${C}/${libre}/eliminacion`),
                () => pedir(almacen, 'POST', `${C}/${libre}/anular`, { motivo: 'Prueba' }),
                () => pedir(almacen, 'PATCH', `${C}/${rango}/cerrar`, { motivo: 'Prueba' })],
            // La sede ya pasó sola a por tipo al recibir (simplificación 2026-12-18): con permiso, la respuesta es el aviso de negocio.
            ACTIVAR: [async () => {
                const r = await pedir(almacen, 'POST', `${C}/sedes/P1/activar`, { motivo: 'Prueba' });
                return r.status === 409 && r.body.codigo === 'SEDE_YA_ACTIVADA' ? { status: 200, body: { ok: true } } : r;
            }]
        };
        const negadas = async (salvo) => {
            for (const [nombre, intentos] of Object.entries(operaciones)) {
                if (nombre !== salvo) for (const intento of intentos) assert.equal((await intento()).status, 403, `${nombre} sin permiso`);
            }
        };
        await negadas();
        for (const nombre of ['AJUSTAR', 'COMPENSAR', 'CONFIGURAR', 'ACTIVAR', 'CERRAR']) {
            const clave = `FAREGAS_CORRELATIVOS_${nombre}`;
            bien(await perfiles('PUT', 'ALMACEN_NORTE', { permisos: [clave], permisosRevocados: [] }));
            for (const intento of operaciones[nombre]) bien(await intento());
            await negadas(nombre);
            bien(await perfiles('PUT', 'ALMACEN_NORTE', { permisos: [], permisosRevocados: [clave] }));
            await negadas();
        }
    });

    await t.test('un permiso sensible sin el submódulo Correlativos no abre nada', async () => {
        bien(await perfiles('POST', '', { clave: 'SOLO_SENSIBLE', nombre: 'Solo sensible', visible: true, sedes: ['P1'],
            permisos: ['FAREGAS_CORRELATIVOS_AJUSTAR', 'FAREGAS_CORRELATIVOS_ACTIVAR', 'MENU_FACTURACION', 'MENU_FACTURACION_SERIES'] }));
        const token = await usuario('p_sensible', 'SOLO_SENSIBLE', ['P1']);
        for (const seccion of LECTURAS) assert.equal((await pedir(token, 'GET', `${C}/${seccion}`)).status, 403);
        assert.equal((await pedir(token, 'POST', `${C}/ajustes`, ajuste(530))).status, 403);
        assert.equal((await pedir(token, 'POST', `${C}/sedes/P1/desactivar`, { motivo: 'x' })).status, 403);
    });

    await t.test('cambiar el nombre del perfil no altera sus permisos', async () => {
        const antes = await asignados('ALMACEN_NORTE');
        bien(await perfiles('PUT', 'ALMACEN_NORTE', { nombre: 'Logística de formatos' }));
        assert.equal((await admin.query("SELECT nombre FROM fg_perfil WHERE clave = 'ALMACEN_NORTE'")).rows[0].nombre, 'Logística de formatos');
        assert.deepEqual(await asignados('ALMACEN_NORTE'), antes);
        bien(await pedir(almacen, 'GET', `${C}/disponibilidad`));
    });

    await t.test('avisos: los recibe el perfil personalizado que tenga el permiso, solo de sus sedes', async () => {
        bien(await perfiles('POST', '', { clave: 'AVISOS_DOS', nombre: 'Avisos sede dos', visible: true, sedes: ['P2'],
            permisos: ['MENU_CONFIGURACION', 'MENU_CONFIGURACION_CORRELATIVOS', 'FAREGAS_NOTIFICACION_CORRELATIVOS_RECIBIR'] }));
        bien(await perfiles('POST', '', { clave: 'SOLO_AVISOS', nombre: 'Solo avisos', visible: true, sedes: ['P1'],
            permisos: ['FAREGAS_NOTIFICACION_CORRELATIVOS_RECIBIR'] }));
        bien(await perfiles('PUT', 'ALMACEN_NORTE', { permisos: ['FAREGAS_NOTIFICACION_CORRELATIVOS_RECIBIR', 'FAREGAS_CORRELATIVOS_AJUSTAR'], permisosRevocados: [] }));
        const otraSede = await usuario('p_avisos_dos', 'AVISOS_DOS', ['P2']);
        const soloAvisos = await usuario('p_solo_avisos', 'SOLO_AVISOS', ['P1']);
        bien(await recibir(almacen, 700, 711));
        // El semáforo mide las hojas: 39 es amarillo y 19 es rojo.
        const dejarHojas = async (quedan) => {
            const { rows: [{ saldo }] } = await admin.query("SELECT saldo::int FROM fg_correlativo_saldo WHERE planta_key = 'P1' AND serie = '41' AND recurso = 'HOJA'");
            const { numeroDesde: _n, ...hoja } = ajuste(null, 'DETERIORO');
            bien(await pedir(almacen, 'POST', `${C}/ajustes`, { ...hoja, recurso: 'HOJA', cantidad: saldo - quedan }));
        };
        await dejarHojas(39);
        await alertas.ejecutar();
        const avisos = async (token) => bien(await pedir(token, 'GET', '/notificaciones')).filter((n) => n.tipo === 'CORRELATIVO_STOCK');
        const [aviso] = await avisos(almacen);
        assert.equal(aviso.destino_navegacion, '/faregas/configuracion?tab=correlativos&sede=P1&serie=41');
        assert.equal((await avisos(otraSede)).length, 0);
        // Recibe el aviso, pero sin el submódulo la API no le muestra los correlativos.
        assert.equal((await avisos(soloAvisos)).length, 1);
        assert.equal((await pedir(soloAvisos, 'GET', `${C}/disponibilidad?plantaKey=P1`)).status, 403);

        bien(await perfiles('PUT', 'SOLO_AVISOS', { permisos: [], permisosRevocados: ['FAREGAS_NOTIFICACION_CORRELATIVOS_RECIBIR'] }));
        await dejarHojas(19);
        await alertas.ejecutar();
        assert.equal((await avisos(almacen)).length, 2);
        assert.equal((await avisos(soloAvisos)).length, 1, 'retirado el permiso no llegan avisos nuevos');
    });

    await t.test('sede no asignada: ni se consulta ni se modifica, aunque tenga todos los permisos', async () => {
        bien(await perfiles('PUT', 'ALMACEN_NORTE', { permisosRevocados: [], permisos: ['AJUSTAR', 'COMPENSAR', 'CERRAR', 'ACTIVAR', 'CONFIGURAR']
            .map((p) => `FAREGAS_CORRELATIVOS_${p}`) }));
        await admin.query(`INSERT INTO fg_perfil(clave, nombre, visible) VALUES ('P_DOS', 'Sede dos', TRUE);
            INSERT INTO fg_perfil_planta(perfil_clave, planta_key) VALUES ('P_DOS', 'P2');
            INSERT INTO fg_perfil_permiso(perfil_clave, permiso_clave) VALUES ('P_DOS', 'MENU_CONFIGURACION_CORRELATIVOS'), ('P_DOS', 'FAREGAS_CORRELATIVOS_AJUSTAR')`);
        const dos = await usuario('p_dos', 'P_DOS', ['P2']);
        const ajeno = bien(await recibir(dos, 900, 949, 'P2')).id;
        const movimiento = bien(await pedir(dos, 'POST', `${C}/ajustes`, ajuste(910, 'PERDIDA', 'P2'))).id;
        const anterior = (await admin.query(`INSERT INTO fg_correlativo_certificado(planta_key, tipo_certificado_clave, modalidad, nro_inicio, nro_actual, nro_maximo, activo)
            VALUES ('P2', 'GLP_ANUAL', 'ANUAL', 1, 0, 100, TRUE) RETURNING id`)).rows[0].id;
        const V = '/certificados/correlativos';
        const intentos = [
            ...['disponibilidad', 'recepciones', 'movimientos', 'reservas', 'eventos', 'resumen', 'sugerencia'].map((s) => ['GET', `${C}/${s}?plantaKey=P2`]),
            ['POST', `${C}/ajustes`, ajuste(911, 'PERDIDA', 'P2')], ['POST', `${C}/movimientos/${movimiento}/compensar`, { motivo: 'x' }],
            ['PATCH', `${C}/${ajeno}`, { observacion: 'x' }], ['PATCH', `${C}/${ajeno}/cerrar`, { motivo: 'x' }], ['POST', `${C}/${ajeno}/anular`, { motivo: 'x' }],
            ['GET', `${C}/${ajeno}/eliminacion`],
            ['POST', `${C}/${ajeno}/regularizar`, { motivo: 'x', tramos: [] }], ['POST', `${C}/sedes/P2/activar`, { motivo: 'x' }],
            ['GET', `${V}/P2/GLP_ANUAL`], ['PATCH', `${V}/${anterior}/cerrar`],
            ['GET', '/certificados/correlativos-plan/plan']
        ];
        // El modelo anterior ya no crea ni modifica rangos para nadie.
        const retiradas = [['POST', V, { plantaKey: 'P1', tipoCertificadoClave: 'GLP_ANUAL', nroInicio: 1, nroMaximo: 100 }],
            ['PATCH', `${V}/${anterior}`, { nroInicio: 1, nroMaximo: 100 }], ['POST', '/certificados/correlativos-plan/aplicar', {}]];
        for (const [metodo, ruta, cuerpo] of retiradas) assert.equal((await pedir(almacen, metodo, ruta, cuerpo)).status, 410, `${metodo} ${ruta}`);
        for (const [metodo, ruta, cuerpo] of intentos) assert.equal((await pedir(almacen, metodo, ruta, cuerpo)).status, 403, `${metodo} ${ruta}`);
        assert.equal((await recibir(almacen, 960, 969, 'P2')).status, 403);
        const todo = JSON.stringify(await Promise.all(LECTURAS.slice(1).map((s) => pedir(almacen, 'GET', `${C}/${s}`).then(bien))));
        assert.ok(!todo.includes('SEDE DOS') && todo.includes('SEDE UNO'));
        assert.ok(bien(await pedir(almacen, 'GET', V)).every((f) => f.plantaKey === 'P1'));
    });

    await t.test('quitar Correlativos al perfil cierra el acceso de inmediato, con la sesión abierta', async () => {
        // Deja también la clave antigua equivalente, que la gestión de perfiles debe retirar junto con la casilla.
        await admin.query("INSERT INTO fg_perfil_permiso(perfil_clave, permiso_clave) VALUES ('ALMACEN_NORTE', 'CONFIGURACION_SERIES') ON CONFLICT DO NOTHING");
        bien(await pedir(almacen, 'GET', `${C}/disponibilidad`));
        bien(await perfiles('PUT', 'ALMACEN_NORTE', { permisos: [], permisosRevocados: ['MENU_CONFIGURACION_CORRELATIVOS'] }));
        assert.ok(!(await asignados('ALMACEN_NORTE')).includes('CONFIGURACION_SERIES'));
        for (const seccion of LECTURAS) assert.equal((await pedir(almacen, 'GET', `${C}/${seccion}`)).status, 403);
        assert.equal((await recibir(almacen, 980, 989)).status, 403);
        assert.equal((await pedir(almacen, 'POST', `${C}/ajustes`, ajuste(530))).status, 403);
        bien(await perfiles('PUT', 'ALMACEN_NORTE', { permisos: ['MENU_CONFIGURACION_CORRELATIVOS'], permisosRevocados: [] }));
        bien(await pedir(almacen, 'GET', `${C}/disponibilidad`));
    });

    await t.test('Series y Correlativos son independientes en la API: los cuatro casos y el permiso antiguo', async () => {
        // El laboratorio solo trae un esbozo vacío de esta tabla, que el listado de Series también lee.
        const columnas = ['id bigint', 'planta_key text', 'estado boolean',
            ...['factura', 'boleta', 'notacreditofactura', 'notacreditoboleta'].flatMap((d) => [`serie${d} text`, `nroactual${d} bigint`])];
        await admin.query('CREATE TABLE IF NOT EXISTS seriedocumentobase ()');
        await admin.query(`ALTER TABLE seriedocumentobase ${columnas.map((c) => `ADD COLUMN IF NOT EXISTS ${c}`).join(', ')}`);
        const SERIES = ['sedes', 'maestro', '?planta_key=P1'].map((r) => `/config/series${r.startsWith('?') ? r : `/${r}`}`);
        const correlativos = [...LECTURAS.map((s) => `${C}/${s}`), C, '/certificados/correlativos'];
        const casos = { NINGUNO: [[], 403, 403], SOLO_SERIES: [['MENU_FACTURACION', 'MENU_FACTURACION_SERIES'], 200, 403],
            SOLO_CORR: [['MENU_CONFIGURACION', 'MENU_CONFIGURACION_CORRELATIVOS'], 403, 200],
            AMBOS: [['MENU_FACTURACION', 'MENU_FACTURACION_SERIES', 'MENU_CONFIGURACION', 'MENU_CONFIGURACION_CORRELATIVOS'], 200, 200] };
        for (const [clave, [permisos, series, corr]] of Object.entries(casos)) {
            bien(await perfiles('POST', '', { clave, nombre: clave, visible: true, sedes: ['P1'], permisos }));
            const token = await usuario(`p_${clave.toLowerCase()}`, clave, ['P1']);
            for (const ruta of SERIES) assert.equal((await pedir(token, 'GET', ruta)).status, series, `${clave} ${ruta}`);
            for (const ruta of correlativos) assert.equal((await pedir(token, 'GET', ruta)).status, corr, `${clave} ${ruta}`);
            // También las escrituras: 403 sin la casilla; con ella la petición vacía llega a la validación de datos.
            const escribir = async (ruta) => (await pedir(token, 'POST', ruta, {})).status;
            assert.equal((await escribir('/config/series')) === 403, series === 403, `${clave} escribe Series`);
            const alta = (await recibir(token, 2001, 2001, 'P1'));
            assert.equal(alta.status, corr === 403 ? 403 : clave === 'SOLO_CORR' ? 201 : 409, `${clave} ${JSON.stringify(alta)}`);
        }
        await admin.query("INSERT INTO fg_perfil_permiso(perfil_clave, permiso_clave) VALUES ('NINGUNO', 'CONFIGURACION_SERIES')");
        const antiguo = await usuario('p_antiguo', 'NINGUNO', ['P1']);
        for (const ruta of [...SERIES, ...correlativos]) assert.equal((await pedir(antiguo, 'GET', ruta)).status, 403, `antiguo ${ruta}`);
    });

    await t.test('API directa sin sesión, con sesión falsa o sin permisos', async () => {
        const falso = jwt.sign({ username: 'p_gestor', perfil_id: 'SISTEMAS', planta_key: 'P1', session_jti: randomUUID(), faregas_flow: 'authenticated' }, 'otra-clave');
        const sinPermisos = await usuario('p_sin', 'P_SIN', ['P1']);
        for (const seccion of LECTURAS) {
            assert.equal((await pedir(null, 'GET', `${C}/${seccion}`)).status, 401);
            assert.ok([401, 403].includes((await pedir(falso, 'GET', `${C}/${seccion}`)).status));
            assert.equal((await pedir(sinPermisos, 'GET', `${C}/${seccion}`)).status, 403);
        }
    });

    await t.test('repetir la migración no devuelve los permisos retirados desde la pantalla', async () => {
        await admin.query("DELETE FROM fg_perfil_permiso WHERE perfil_clave = 'SUPERVISOR' AND permiso_clave = 'FAREGAS_NOTIFICACION_CORRELATIVOS_RECIBIR'");
        const antes = (await admin.query('SELECT perfil_clave, permiso_clave FROM fg_perfil_permiso ORDER BY 1, 2')).rows;
        const sql = require('node:fs').readFileSync(require('node:path').join(__dirname, '../database/migrations/016_fg_kardex_correlativos.sql'), 'utf8');
        await admin.query(sql);
        assert.deepEqual((await admin.query('SELECT perfil_clave, permiso_clave FROM fg_perfil_permiso ORDER BY 1, 2')).rows, antes);
    });
});

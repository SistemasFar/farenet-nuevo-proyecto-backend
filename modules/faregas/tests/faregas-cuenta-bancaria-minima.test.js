const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { Client } = require('pg');

process.env.NODE_ENV = 'test';

const cuentaBancariaService = require('../services/faregas-cuenta-bancaria.service');
const pagosService = require('../services/faregas-pagos.service');
const pagosController = require('../controllers/faregas-pagos.controller');
const faregasAuthService = require('../services/faregas-auth.service');
const demoPolicy = require('../services/faregas-nubefact-demo.policy');
const nubefactClient = require('../integrations/nubefact-faregas.client');
const nubefactBaseService = require('../../../services/integrations/nubefact.service');
const integrationsConfig = require('../../../config/integrations.config');
const db = require('../../../config/database');

const MIGRATIONS_DIR = path.resolve(__dirname, '../database/migrations');
const FASE1_SQL_PATH = path.join(MIGRATIONS_DIR, '013_fg_cuenta_bancaria_minima_fase1.sql');
const FASE2_SQL_PATH = path.join(MIGRATIONS_DIR, '013_fg_cuenta_bancaria_minima_fase2_online.sql');

test('runtime de FAREGAS no depende de ningún objeto exclusivo de la migración 014', () => {
    const forbidden = [
        'fg_forma_pago',
        'fg_tarjeta_pago',
        'fg_tipo_contado_pago',
        'fg_moneda_pago',
        'entidad_bancaria_nombre_legacy',
        'numero_cuenta_legacy'
    ];
    const baseDir = path.resolve(__dirname, '..');
    const hallazgos = [];
    const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            if (['database', 'tests'].includes(entry.name)) continue;
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (/\.(js|cjs)$/.test(entry.name)) {
                const content = fs.readFileSync(full, 'utf8');
                for (const term of forbidden) {
                    if (content.includes(term)) hallazgos.push(`${path.relative(baseDir, full)} -> ${term}`);
                }
            }
        }
    };
    walk(baseDir);
    assert.deepEqual(hallazgos, []);
});

test('obtenerMaestrosPago usa exclusivamente fg_cuenta_bancaria y conserva contrato JSON del frontend sin 014', async () => {
    const queries = [];
    const queryable = {
        query: async (sql) => {
            queries.push(sql);
            if (sql.includes('FROM public.fg_cuenta_bancaria')) {
                return {
                    rows: [{
                        key: 'FG_BBVA_01',
                        entidad_key: '6',
                        entidad_nombre: 'BBVA CONTINENTAL',
                        numero: '0011-0397-0100020564',
                        numero_corto: '0100020564',
                        cci: '011-397-000100020564-79'
                    }]
                };
            }
            if (sql.includes('FROM formapago')) {
                return { rows: [{ key: 'contado', nombre: 'CONTADO' }, { key: 'credito', nombre: 'CRÉDITO' }] };
            }
            if (sql.includes('FROM tarjeta')) {
                return { rows: [{ key: '1', nombre: 'VISA' }, { key: '2', nombre: 'MASTERCARD' }] };
            }
            throw new Error(`Consulta inesperada: ${sql}`);
        }
    };

    const data = await cuentaBancariaService.obtenerMaestrosPago(queryable);
    assert.equal(queries.some((q) => /cuentacorriente|entidadfinanciera|fg_forma_pago|fg_tarjeta_pago/i.test(q)), false);
    assert.deepEqual(data, {
        formasPago: [{ key: 'contado', nombre: 'CONTADO' }, { key: 'credito', nombre: 'CRÉDITO' }],
        tarjetas: [{ key: '1', nombre: 'VISA' }, { key: '2', nombre: 'MASTERCARD' }],
        entidadesFinancieras: [{ key: '6', nombre: 'BBVA CONTINENTAL' }],
        cuentasCorrientes: [{ key: 'FG_BBVA_01', nombre: '0011-0397-0100020564', entidadfinanciera_key: '6' }],
        cuentaFaregas: {
            numero: '0100020564',
            numeroCompleto: '0011-0397-0100020564',
            cci: '011-397-000100020564-79',
            entidad: 'BBVA CONTINENTAL'
        }
    });
});

test('obtenerMaestrosPago y validarCuentaFaregas fallan en cerrado si no existe cuenta activa', async () => {
    const sinCuenta = { query: async () => ({ rows: [] }) };
    await assert.rejects(
        cuentaBancariaService.obtenerMaestrosPago(sinCuenta),
        (err) => err.message === 'CUENTA_FAREGAS_NO_CONFIGURADA' && err.statusCode === 503
    );

    const tablaAusente = { query: async () => { throw Object.assign(new Error('missing'), { code: '42P01' }); } };
    await assert.rejects(
        cuentaBancariaService.validarCuentaFaregas(tablaAusente, 'FG_BBVA_01', '6'),
        (err) => err.message === 'CUENTA_FAREGAS_NO_CONFIGURADA' && err.statusCode === 503
    );
});

test('autorización por sede bloquea lectura y escritura de pagos de operación de otra sede (HTTP 403)', async (t) => {
    t.mock.method(db, 'query', async (sql) => {
        if (sql.includes('FROM fg_operacion_comercial')) {
            return { rowCount: 1, rows: [{ id: 55, planta_key: 'SURCO', importe_total: 120, estado: 'BORRADOR' }] };
        }
        throw new Error(`Query inesperada: ${sql}`);
    });
    t.mock.method(faregasAuthService, 'validarAccesoPlanta', async (_user, _perfil, planta) => planta === 'LURIN');

    await assert.rejects(
        pagosService.obtenerPagosOperacion(55, { username: 'cajero_lurin', perfil_id: 'CAJERO' }),
        { message: 'PLANTA_NO_AUTORIZADA' }
    );

    const res = {
        statusCode: 200,
        body: null,
        status(code) { this.statusCode = code; return this; },
        json(payload) { this.body = payload; return this; }
    };
    await pagosController.obtenerPorOperacion(
        { params: { operacionId: '55' }, user: { username: 'cajero_lurin', perfil_id: 'CAJERO' } },
        res
    );
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.code, 'PLANTA_NO_AUTORIZADA');
});

test('módulos NubeFact incluidos operan en modo pass-through 1:1 sin alterar flujos cuando FAREGAS_NUBEFACT_DEMO_ONLY no está activo', async (t) => {
    const prevDemoOnly = process.env.FAREGAS_NUBEFACT_DEMO_ONLY;
    delete process.env.FAREGAS_NUBEFACT_DEMO_ONLY;
    try {
        assert.equal(demoPolicy.modoDemoEstricto(), false);
        assert.doesNotThrow(() => demoPolicy.validarConfiguracionDemo());
        await assert.doesNotReject(demoPolicy.protegerEmisionDemo({ query: () => assert.fail('No debe consultar BD') }));

        const credEsperada = integrationsConfig.nubefact.obtenerCredenciales('FAREGAS', 'PRODUCCION');
        assert.deepEqual(demoPolicy.obtenerCredenciales('FAREGAS', 'PRODUCCION'), credEsperada);

        const estadoBase = nubefactBaseService.obtenerEstadoConfiguracion();
        assert.deepEqual(nubefactClient.obtenerEstadoConfiguracion(), estadoBase);

        const spyEmitir = t.mock.method(nubefactBaseService, 'emitirComprobante', async (payload, opts) => ({
            delegado: true,
            payload,
            opts
        }));
        const resultado = await nubefactClient.emitirComprobante({ tipo: 'TEST' }, { custom: 1 });
        assert.equal(spyEmitir.mock.callCount(), 1);
        assert.deepEqual(resultado, { delegado: true, payload: { tipo: 'TEST' }, opts: { custom: 1 } });
    } finally {
        if (prevDemoOnly === undefined) delete process.env.FAREGAS_NUBEFACT_DEMO_ONLY;
        else process.env.FAREGAS_NUBEFACT_DEMO_ONLY = prevDemoOnly;
    }
});

test(
    'integración PostgreSQL aislado: scripts 013 mínimos sin 014, pagos históricos, efectivo, tarjeta, transferencia y rotación',
    { skip: !process.env.FAREGAS_QA_PG_BIN },
    async () => {
        const pgBin = process.env.FAREGAS_QA_PG_BIN;
        const port = Number(process.env.FAREGAS_QA_PG_PORT || 65461);
        const host = '127.0.0.1';
        const dbName = 'inspeccion_qa_minima';
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fg_banco_min_test_'));
        const dataDir = path.join(tmpDir, 'data');
        const logFile = path.join(tmpDir, 'pg.log');
        const sha = (v) => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');

        execFileSync(path.join(pgBin, 'initdb.exe'), [
            '-D', dataDir, '-U', 'postgres', '-E', 'UTF8', '--no-locale', '-A', 'trust'
        ], { stdio: 'pipe' });
        execFileSync(path.join(pgBin, 'pg_ctl.exe'), [
            '-D', dataDir, '-l', logFile, '-o', `-h ${host} -p ${port}`, 'start'
        ], { stdio: 'ignore' });

        let admin, qa, farenetReader, appClient, observer;
        try {
            admin = new Client({ host, port, user: 'postgres', database: 'postgres' });
            await admin.connect();
            await admin.query(`CREATE DATABASE ${dbName}`);
            await admin.end();
            admin = null;

            qa = new Client({ host, port, user: 'postgres', database: dbName });
            await qa.connect();

            await qa.query(`
                CREATE ROLE faregas_app_user LOGIN;
                CREATE TABLE public.moneda (key varchar(20) PRIMARY KEY, nombre text);
                CREATE TABLE public.formapago (key varchar(20) PRIMARY KEY, nombre text);
                CREATE TABLE public.tarjeta (key varchar(20) PRIMARY KEY, nombre text);
                CREATE TABLE public.tipocontado (key varchar(20) PRIMARY KEY);
                CREATE TABLE public.entidadfinanciera (key varchar(20) PRIMARY KEY, nombre text);
                CREATE TABLE public.cuentacorriente (
                    key varchar(20) PRIMARY KEY,
                    nroctacorriente text,
                    entidadfinanciera_key varchar(20) REFERENCES public.entidadfinanciera(key),
                    empresa_key varchar(30)
                );
                INSERT INTO public.moneda VALUES ('sol', 'SOLES');
                INSERT INTO public.formapago VALUES ('contado', 'CONTADO'), ('credito', 'CREDITO');
                INSERT INTO public.tarjeta VALUES ('1', 'VISA'), ('2', 'MASTERCARD');
                INSERT INTO public.tipocontado VALUES ('efectivo'), ('tarjeta'), ('banco');
                INSERT INTO public.entidadfinanciera VALUES ('1', 'BCP'), ('6', 'BBVA CONTINENTAL');
                INSERT INTO public.cuentacorriente VALUES ('CTA_LEGACY_1', '191-000111-0-01', '1', 'FARENET');

                CREATE TABLE public.fg_empresa (key varchar(30) PRIMARY KEY, nombre text);
                INSERT INTO public.fg_empresa VALUES ('FAREGAS', 'FAREGAS S.A.C.');
                CREATE TABLE public.fg_orden_pago (
                    id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
                    importe_total double precision NOT NULL,
                    moneda_key varchar(20) NOT NULL REFERENCES public.moneda(key) ON UPDATE CASCADE ON DELETE RESTRICT,
                    formapago_key varchar(20) NOT NULL REFERENCES public.formapago(key) ON UPDATE CASCADE ON DELETE RESTRICT,
                    estado varchar(30) NOT NULL
                );
                CREATE TABLE public.fg_pago (
                    id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
                    baseimponible double precision,
                    digitotarjeta varchar(4),
                    estado varchar(255),
                    fechacreacion timestamp without time zone DEFAULT now(),
                    fechdeposito timestamp without time zone,
                    igv double precision,
                    importe double precision CHECK (importe > 0),
                    nrooperacionbanco varchar(75),
                    nrooperaciontarjeta varchar(75),
                    sendedtooffisis boolean DEFAULT false,
                    orden_pago_id bigint REFERENCES public.fg_orden_pago(id),
                    cuentacorriente_key varchar(20) REFERENCES public.cuentacorriente(key) ON UPDATE CASCADE ON DELETE RESTRICT,
                    entidadfinanciera_key varchar(20) REFERENCES public.entidadfinanciera(key) ON UPDATE CASCADE ON DELETE RESTRICT,
                    moneda_key varchar(20) REFERENCES public.moneda(key) ON UPDATE CASCADE ON DELETE RESTRICT,
                    tarjeta_key varchar(20) REFERENCES public.tarjeta(key) ON UPDATE CASCADE ON DELETE RESTRICT,
                    tipocontado_key varchar(20) REFERENCES public.tipocontado(key) ON UPDATE CASCADE ON DELETE RESTRICT,
                    modalidad_tarjeta varchar(10)
                );
                INSERT INTO public.fg_orden_pago (id, importe_total, moneda_key, formapago_key, estado)
                VALUES (1, 300, 'sol', 'contado', 'PAGADO'), (2, 500, 'sol', 'contado', 'PENDIENTE');
                SELECT setval(pg_get_serial_sequence('public.fg_orden_pago', 'id'), 2, true);
                INSERT INTO public.fg_pago (id, importe, baseimponible, igv, estado, orden_pago_id, tipocontado_key,
                                            moneda_key, cuentacorriente_key, entidadfinanciera_key, nrooperacionbanco, fechdeposito)
                VALUES (1, 100, 84.75, 15.25, 'CAN', 1, 'banco', 'sol', 'CTA_LEGACY_1', '1', 'OP-HIST-001', '2026-10-01');
                SELECT setval(pg_get_serial_sequence('public.fg_pago', 'id'), 1, true);

                GRANT USAGE ON SCHEMA public TO faregas_app_user;
                GRANT SELECT, INSERT, UPDATE, DELETE ON public.fg_empresa, public.fg_orden_pago, public.fg_pago TO faregas_app_user;
                GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO faregas_app_user;
                GRANT SELECT ON public.moneda, public.formapago, public.tarjeta, public.tipocontado, public.entidadfinanciera TO faregas_app_user;
                REVOKE ALL ON public.cuentacorriente FROM faregas_app_user;
            `);

            const histAntes = sha((await qa.query('SELECT id, importe, cuentacorriente_key, entidadfinanciera_key, nrooperacionbanco, fechdeposito FROM public.fg_pago ORDER BY id')).rows);

            // Sesión concurrente FARENET leyendo los 6 catálogos
            farenetReader = new Client({ host, port, user: 'postgres', database: dbName });
            await farenetReader.connect();
            await farenetReader.query(`
                BEGIN;
                SELECT count(*) FROM public.cuentacorriente;
                SELECT count(*) FROM public.entidadfinanciera;
                SELECT count(*) FROM public.moneda;
                SELECT count(*) FROM public.formapago;
                SELECT count(*) FROM public.tarjeta;
                SELECT count(*) FROM public.tipocontado;
            `);

            observer = new Client({ host, port, user: 'postgres', database: dbName });
            await observer.connect();

            // Ejecutar archivo REAL Fase 1 reteniendo antes de COMMIT para verificar pg_locks
            const fase1Sql = fs.readFileSync(FASE1_SQL_PATH, 'utf8');
            await qa.query(fase1Sql.replace(/COMMIT;\s*$/, ''));
            const locks = (await observer.query(`
                SELECT c.relname AS tabla, l.mode
                FROM pg_locks l
                JOIN pg_class c ON c.oid = l.relation
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'public' AND l.pid = $1 AND c.relkind = 'r'
            `, [qa.processID])).rows;
            await qa.query('COMMIT');
            assert.equal(locks.filter((l) => !l.tabla.startsWith('fg_')).length, 0);

            // Ejecutar archivo REAL Fase 2 (fuera de transacción)
            const fase2Statements = fs.readFileSync(FASE2_SQL_PATH, 'utf8')
                .split(';')
                .map((s) => s.replace(/--.*$/gm, '').trim())
                .filter(Boolean);
            for (const stmt of fase2Statements) {
                await qa.query(stmt);
            }

            await farenetReader.query('COMMIT');
            await farenetReader.end();
            farenetReader = null;

            // Hallazgo 4: Bloqueo de INSERT directo con activo=true y de mutación del log de rotaciones
            await assert.rejects(
                qa.query(`
                    INSERT INTO public.fg_cuenta_bancaria (key, empresa_key, entidad_key, entidad_nombre, numero, numero_corto, cci, activo)
                    VALUES ('FG_BYPASS', 'FAREGAS', '6', 'BYPASS', '0011-0001-0000000001', '0000000001', '011-001-000000000001-00', true)
                `),
                /FG_INSERTE_CUENTA_INACTIVA_Y_ACTIVE_CON_FUNCION/
            );

            // Verificación exhaustiva de privilegios mínimos (tabla, columna, secuencia y función)
            const privs = (await qa.query(`
                SELECT
                    has_table_privilege('faregas_app_user', 'public.fg_cuenta_bancaria', 'SELECT') AS app_lee_cuenta,
                    has_table_privilege('faregas_app_user', 'public.fg_cuenta_bancaria', 'INSERT,UPDATE,DELETE,TRUNCATE')
                        OR has_any_column_privilege('faregas_app_user', 'public.fg_cuenta_bancaria', 'INSERT,UPDATE') AS app_escribe_cuenta,
                    has_table_privilege('faregas_app_user', 'public.fg_cuenta_bancaria_rotacion', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') AS app_accede_rotacion,
                    has_sequence_privilege('faregas_app_user', 'public.fg_cuenta_bancaria_rotacion_id_seq', 'USAGE,SELECT,UPDATE') AS app_accede_seq,
                    has_function_privilege('faregas_app_user', 'public.fg_gestionar_cuenta_bancaria(text,text,text)', 'EXECUTE') AS app_ejecuta_rotar,
                    has_table_privilege('public', 'public.fg_cuenta_bancaria', 'SELECT,INSERT,UPDATE,DELETE') AS public_cuenta,
                    has_table_privilege('public', 'public.fg_cuenta_bancaria_rotacion', 'SELECT,INSERT,UPDATE,DELETE') AS public_rotacion
            `)).rows[0];
            assert.deepEqual(privs, {
                app_lee_cuenta: true,
                app_escribe_cuenta: false,
                app_accede_rotacion: false,
                app_accede_seq: false,
                app_ejecuta_rotar: false,
                public_cuenta: false,
                public_rotacion: false
            });

            // Hallazgo 3: Efectivo y tarjeta funcionan incluso SIN cuenta bancaria activa
            appClient = new Client({ host, port, user: 'faregas_app_user', database: dbName });
            await appClient.connect();
            await appClient.query(`
                INSERT INTO public.fg_pago (importe, baseimponible, igv, estado, orden_pago_id, tipocontado_key, moneda_key)
                VALUES (25, 21.19, 3.81, 'CAN', 2, 'efectivo', 'sol')
            `);

            // Alta y activación de cuenta #1
            await qa.query(`
                BEGIN;
                INSERT INTO public.fg_cuenta_bancaria (key, empresa_key, entidad_key, entidad_nombre, numero, numero_corto, cci, activo)
                VALUES ('FG_BBVA_01', 'FAREGAS', '6', 'BBVA CONTINENTAL', '0011-0397-0100020564', '0100020564', '011-397-000100020564-79', false);
                SELECT public.fg_gestionar_cuenta_bancaria(NULL, 'FG_BBVA_01', 'Alta inicial QA');
                COMMIT;
            `);

            // Hallazgo 4: Historial de rotaciones es append-only (UPDATE/DELETE bloqueados)
            await assert.rejects(
                qa.query("UPDATE public.fg_cuenta_bancaria_rotacion SET motivo = 'alterado' WHERE id = 1"),
                /FG_ROTACION_CUENTA_INMUTABLE/
            );
            await assert.rejects(
                qa.query('DELETE FROM public.fg_cuenta_bancaria_rotacion WHERE id = 1'),
                /FG_ROTACION_CUENTA_INMUTABLE/
            );

            // Servicio real de cuenta bancaria con rol aplicativo (sin acceso a cuentacorriente!)
            const maestros = await cuentaBancariaService.obtenerMaestrosPago(appClient);
            assert.equal(maestros.cuentasCorrientes[0].key, 'FG_BBVA_01');
            assert.equal(maestros.cuentaFaregas.entidad, 'BBVA CONTINENTAL');

            const cuentaValida = await cuentaBancariaService.validarCuentaFaregas(appClient, 'FG_BBVA_01', '6');
            assert.equal(cuentaValida.key, 'FG_BBVA_01');

            // Insertar transferencia bancaria nueva (legacy en NULL), efectivo y tarjeta
            const pagoBancoInsert = await appClient.query(`
                INSERT INTO public.fg_pago (importe, baseimponible, igv, estado, orden_pago_id, tipocontado_key, moneda_key,
                                            cuenta_bancaria_key, entidad_bancaria_key_snapshot, entidad_bancaria_nombre_snapshot,
                                            nrooperacionbanco, fechdeposito)
                VALUES (200, 169.49, 30.51, 'CAN', 2, 'banco', 'sol', $1, $2, $3, 'OP-NEW-001', '2026-12-01')
                RETURNING id
            `, [cuentaValida.key, cuentaValida.entidad_key, cuentaValida.entidad_nombre]);
            const pagoBancoId = pagoBancoInsert.rows[0].id;

            // Hallazgo 3: Operaciones legítimas sobre fg_pago NO son bloqueadas por el trigger
            // (a) UPDATE de columnas no bancarias (sendedtooffisis, estado) en pago histórico y nuevo
            await appClient.query('UPDATE public.fg_pago SET sendedtooffisis = TRUE WHERE id IN (1, $1)', [pagoBancoId]);
            await appClient.query("UPDATE public.fg_pago SET estado = 'CAN' WHERE id = $1", [pagoBancoId]);
            // (b) UPDATE directo sobre columnas bancarias SÍ sigue bloqueado
            await assert.rejects(
                appClient.query("UPDATE public.fg_pago SET nrooperacionbanco = 'ALTERADO' WHERE id = $1", [pagoBancoId]),
                /FG_PAGO_DATOS_BANCARIOS_INMUTABLES/
            );
            // (c) ON UPDATE CASCADE desde catálogo FARENET hacia pago histórico NO es bloqueado (cero interferencia con FARENET)
            await qa.query("BEGIN; UPDATE public.cuentacorriente SET key = 'CTA_LEGACY_1_UPD' WHERE key = 'CTA_LEGACY_1'; ROLLBACK;");

            // (d) Efectivo y tarjeta sin regresiones
            await appClient.query(`
                INSERT INTO public.fg_pago (importe, baseimponible, igv, estado, orden_pago_id, tipocontado_key, moneda_key)
                VALUES (100, 84.75, 15.25, 'CAN', 2, 'efectivo', 'sol')
            `);
            await appClient.query(`
                INSERT INTO public.fg_pago (importe, baseimponible, igv, estado, orden_pago_id, tipocontado_key, moneda_key,
                                            tarjeta_key, modalidad_tarjeta, digitotarjeta, nrooperaciontarjeta)
                VALUES (100, 84.75, 15.25, 'CAN', 2, 'tarjeta', 'sol', '1', 'DEBITO', '1234', 'TARJ-001')
            `);

            // Rotación a cuenta #2 y nuevo pago
            await qa.query(`
                BEGIN;
                INSERT INTO public.fg_cuenta_bancaria (key, empresa_key, entidad_key, entidad_nombre, numero, numero_corto, cci, activo)
                VALUES ('FG_BCP_02', 'FAREGAS', '1', 'BCP SOLES', '191-1234567-0-01', '1234567001', '002-191-001234567001-01', false);
                SELECT public.fg_gestionar_cuenta_bancaria('FG_BBVA_01', 'FG_BCP_02', 'Rotación QA');
                COMMIT;
            `);
            const cuenta2 = await cuentaBancariaService.validarCuentaFaregas(appClient, 'FG_BCP_02', '1');
            await appClient.query(`
                INSERT INTO public.fg_pago (importe, baseimponible, igv, estado, orden_pago_id, tipocontado_key, moneda_key,
                                            cuenta_bancaria_key, entidad_bancaria_key_snapshot, entidad_bancaria_nombre_snapshot,
                                            nrooperacionbanco, fechdeposito)
                VALUES (100, 84.75, 15.25, 'CAN', 2, 'banco', 'sol', $1, $2, $3, 'OP-NEW-002', '2026-12-01')
            `, [cuenta2.key, cuenta2.entidad_key, cuenta2.entidad_nombre]);

            // Reporte unificado histórico + cuenta 1 + cuenta 2 (sin 014)
            const rep = (await appClient.query(`
                SELECT p.id, p.tipocontado_key,
                       COALESCE(p.cuenta_bancaria_key, p.cuentacorriente_key) AS cuenta_key,
                       COALESCE(p.entidad_bancaria_nombre_snapshot, ef.nombre) AS entidad_nombre
                FROM public.fg_pago p
                LEFT JOIN public.entidadfinanciera ef
                  ON ef.key = p.entidadfinanciera_key AND p.entidad_bancaria_nombre_snapshot IS NULL
                WHERE p.tipocontado_key = 'banco'
                ORDER BY p.id
            `)).rows;
            assert.equal(rep.length, 3);
            assert.equal(rep[0].entidad_nombre, 'BCP');
            assert.equal(rep[1].entidad_nombre, 'BBVA CONTINENTAL');
            assert.equal(rep[2].entidad_nombre, 'BCP SOLES');

            const histDespues = sha((await qa.query('SELECT id, importe, cuentacorriente_key, entidadfinanciera_key, nrooperacionbanco, fechdeposito FROM public.fg_pago WHERE id = 1')).rows);
            assert.equal(histDespues, histAntes);
        } finally {
            for (const c of [appClient, observer, farenetReader, qa, admin]) {
                if (c) { try { await c.end(); } catch (_) {} }
            }
            try { execFileSync(path.join(pgBin, 'pg_ctl.exe'), ['-D', dataDir, '-m', 'fast', 'stop'], { stdio: 'pipe' }); } catch (_) {}
            try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
        }
    }
);


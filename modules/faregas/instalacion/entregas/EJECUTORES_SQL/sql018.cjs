'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { createRequire } = require('node:module');
const { checkServerIdentity } = require('node:tls');

const ROOT = 'C:\\FAREGAS';
const APP = 'faregas_app_user';
const TABLE = 'public.fg_chip_inventario_pendiente';
const SQL_SHA256 = '0A87AC98A705C95668246DC0DF317FAF00F0FE5F83B8A7A3EAAF022C49F23768';
const [mode, authorization] = process.argv.slice(2);
const start = Date.now();
let phase = 'INICIO';

const requireCheck = (condition, code) => {
    if (!condition) throw Object.assign(new Error(code), { code });
};
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const row = async (db, sql, params) => (await db.query(sql, params)).rows[0];

function verifiedSql() {
    const bytes = fs.readFileSync(path.join(__dirname, 'SQL', '018_fg_chip_inventario_pendiente.sql'));
    requireCheck(createHash('sha256').update(bytes).digest('hex').toUpperCase() === SQL_SHA256, 'SQL_018_ALTERADO');
    // Preserve the exact approved DDL. Own the outer transaction so we can check it before COMMIT.
    const envelope = /^\s*BEGIN;\s*([\s\S]+?)\s*COMMIT;\s*$/i.exec(bytes.toString('utf8'));
    requireCheck(envelope, 'TRANSACCION_SQL_018_INVALIDA');
    return envelope[1];
}

function checkBackup(host, info) {
    requireCheck(info && info.confirmacion === 'RESPALDO_018_VERIFICADO'
        && typeof info.host === 'string' && info.host.trim().toLowerCase() === host
        && typeof info.referencia === 'string' && /^[\x21-\x7E][\x20-\x7E]{0,199}$/.test(info.referencia.trim())
        && typeof info.punto === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(info.punto),
    'EVIDENCIA_DBA_INCOMPLETA_O_DESTINO_DISTINTO');
    const point = Date.parse(info.punto);
    requireCheck(Number.isFinite(point) && point <= start && new Date(point).toISOString() === info.punto.replace('Z', '.000Z'),
        'FECHA_RESPALDO_DBA_INVALIDA');
    console.log('RESPALDO_EXISTENTE_CONFIRMADO_POR_DBA');
}

function readBackupEvidence() {
    requireCheck(!process.stdin.isTTY, 'EVIDENCIA_DBA_REQUERIDA_POR_STDIN');
    const encoded = fs.readFileSync(0, 'utf8').trim().replace(/^\uFEFF/, '');
    requireCheck(encoded.length <= 8192 && /^[A-Za-z0-9+/]+={0,2}$/.test(encoded), 'EVIDENCIA_DBA_STDIN_INVALIDA');
    try {
        return JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
    } catch {
        requireCheck(false, 'EVIDENCIA_DBA_STDIN_INVALIDA');
    }
}

async function connect(config, readOnly) {
    const db = new config.Client({
        host: config.host, port: config.port, database: 'inspeccion', user: config.user, password: config.password,
        ssl: { ca: config.ca, rejectUnauthorized: true, minVersion: 'TLSv1.2',
            checkServerIdentity: (_host, cert) => checkServerIdentity(config.host, cert) },
        connectionTimeoutMillis: 10000, application_name: 'faregas_inventario_chips_018',
        options: '-c search_path=pg_catalog -c statement_timeout=120000 -c lock_timeout=5000'
            + (readOnly ? ' -c default_transaction_read_only=on' : '')
    });
    db.on('error', () => {});
    try {
        await db.connect();
        const identity = await row(db, `
            SELECT current_database() AS base, current_user AS rol, session_user AS sesion,
                   current_setting('server_version_num')::int AS version,
                   current_setting('default_transaction_read_only') = 'on' AS lectura,
                   current_setting('session_replication_role') = 'origin' AS origen,
                   pg_is_in_recovery() AS replica,
                   EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rds_superuser') AS rds,
                   (SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()) AS tls
        `);
        const socket = db.connection.stream;
        requireCheck(identity.base === 'inspeccion' && identity.rol === config.user && identity.sesion === config.user
            && identity.rds && !identity.replica && identity.version >= 170000 && identity.version < 180000
            && identity.origen && identity.lectura === readOnly && identity.tls
            && socket.encrypted && socket.authorized, 'IDENTIDAD_TLS_RDS_NO_VERIFICADA');
        return db;
    } catch (error) {
        await db.end().catch(() => {});
        throw error;
    }
}

async function dependencies(db, creating) {
    const app = await row(db, `
        SELECT rolcanlogin AND NOT rolsuper
           AND has_database_privilege(oid, current_database(), 'CONNECT')
           AND has_schema_privilege(oid, 'public', 'USAGE') AS ok
        FROM pg_roles WHERE rolname = $1
    `, [APP]);
    requireCheck(app?.ok, 'ROL_O_ACCESO_FAREGAS_APP_INVALIDO');

    const checks = await row(db, `
        SELECT has_schema_privilege(current_user, 'public', 'USAGE')
               AND has_schema_privilege(current_user, 'public', 'CREATE') AS crear,
               pg_has_role($1::name, current_user, 'MEMBER') AS app_propietaria,
               EXISTS (SELECT 1 FROM pg_event_trigger
                  WHERE evtenabled IN ('O','A')
                    AND evtevent IN ('ddl_command_start','ddl_command_end','table_rewrite')
                    AND (evttags IS NULL OR evttags && ARRAY['CREATE TABLE','CREATE INDEX','GRANT'])
               ) AS evento
    `, [APP]);
    if (creating) {
        requireCheck(checks.crear, 'CUENTA_CONFIGURADA_SIN_CREATE_EN_PUBLIC');
        requireCheck(!checks.app_propietaria, 'CUENTA_CONFIGURADA_DARIA_CONTROL_DE_TABLA_A_APP');
        requireCheck(!checks.evento, 'EVENT_TRIGGER_DDL_REQUIERE_REVISION');
    }

    const { rows } = await db.query(`
        SELECT c.oid, c.relname, a.attname, format_type(a.atttypid, a.atttypmod) AS tipo,
               has_column_privilege(current_user,c.oid,a.attnum,'REFERENCES') AS permiso,
               EXISTS (SELECT 1 FROM pg_index i
                   WHERE i.indrelid=c.oid AND i.indisunique AND i.indisvalid AND i.indisready
                     AND i.indimmediate AND i.indpred IS NULL AND i.indnkeyatts=1
                     AND i.indkey[0]=a.attnum) AS clave
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum > 0 AND NOT a.attisdropped
        WHERE n.nspname='public' AND c.relkind IN ('r','p')
          AND ((c.relname='fg_producto_inventariable' AND a.attname='id')
               OR (c.relname='fg_planta' AND a.attname='key'))
        ORDER BY c.relname
    `);
    requireCheck(rows.length === 2 && rows[0].tipo === 'character varying(20)' && rows[1].tipo === 'bigint'
        && rows.every(r => r.clave), 'DEPENDENCIAS_FK_NO_VERIFICADAS');
    requireCheck(!creating || rows.every(r => r.permiso), 'CUENTA_CONFIGURADA_SIN_REFERENCES');
    return rows;
}

async function requireUnusedNames(db) {
    const collision = await row(db, `
        SELECT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
            WHERE n.nspname='public' AND c.relname IN ('fg_chip_inventario_pendiente',
                'fg_chip_inventario_pendiente_pkey','ix_fg_chip_pendiente_origen','ix_fg_chip_pendiente_destino'))
           OR EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
            WHERE n.nspname='public' AND t.typname IN ('fg_chip_inventario_pendiente','_fg_chip_inventario_pendiente')) AS existe
    `);
    requireCheck(!collision.existe, 'OBJETOS_018_YA_EXISTEN_USAR_VERIFICAR');
}

const compact = value => value.replace(/::(?:character varying|text)(?:\[\])?/g, '').replace(/[()\s]/g, '');

async function verify(db, deps) {
    const table = await row(db, `
        SELECT c.oid FROM pg_class c WHERE c.oid=to_regclass($1) AND c.relkind='r'
          AND c.relpersistence='p' AND NOT c.relrowsecurity AND NOT c.relforcerowsecurity
          AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid=c.oid AND NOT tgisinternal)
          AND NOT EXISTS (SELECT 1 FROM pg_rewrite WHERE ev_class=c.oid)
    `, [TABLE]);
    requireCheck(table, 'TABLA_018_NO_VERIFICADA');
    const oid = table.oid;
    const columns = (await db.query(`
        SELECT a.attname, format_type(a.atttypid,a.atttypmod) AS tipo, a.attnotnull,
               pg_get_expr(d.adbin,d.adrelid) AS valor
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
        WHERE a.attrelid=$1 AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum
    `, [oid])).rows.map(c => [c.attname,c.tipo,c.attnotnull,c.valor]);
    requireCheck(equal(columns, [
        ['solicitud','uuid',true,null], ['producto_inventariable_id','bigint',true,null],
        ['sede_origen','character varying(20)',true,null], ['sede_destino','character varying(20)',false,null],
        ['tipo','character varying(20)',true,null], ['cantidad','integer',true,null],
        ['codigos','text[]',true,"'{}'::text[]"], ['usuario','character varying(255)',true,null],
        ['fecha','timestamp with time zone',true,'clock_timestamp()']
    ]), 'COLUMNAS_018_NO_VERIFICADAS');

    const constraints = (await db.query(`
        SELECT contype, convalidated, condeferrable, confrelid, confupdtype, confdeltype,
               confmatchtype, pg_get_constraintdef(oid) AS def
        FROM pg_constraint WHERE conrelid=$1
    `, [oid])).rows;
    const fks = constraints.filter(c => c.contype === 'f');
    const expectedFks = [
        [deps[1].oid, 'FOREIGN KEY (producto_inventariable_id) REFERENCES public.fg_producto_inventariable(id)'],
        [deps[0].oid, 'FOREIGN KEY (sede_origen) REFERENCES public.fg_planta(key)'],
        [deps[0].oid, 'FOREIGN KEY (sede_destino) REFERENCES public.fg_planta(key)']
    ];
    requireCheck(constraints.length === 9 && constraints.every(c => c.convalidated && !c.condeferrable)
        && constraints.some(c => c.contype === 'p' && c.def === 'PRIMARY KEY (solicitud)')
        && fks.length === 3 && fks.every(c => c.confupdtype === 'a' && c.confdeltype === 'a' && c.confmatchtype === 's')
        && expectedFks.every(([relation, def]) => fks.some(c => c.confrelid === relation && c.def === def)),
    'CLAVES_018_NO_VERIFICADAS');
    const actualChecks = constraints.filter(c => c.contype === 'c').map(c => compact(c.def)).sort();
    const expectedChecks = [
        "CHECK (tipo = ANY (ARRAY['RECEPCION','CONSOLIDACION','TRANSFERENCIA']))",
        'CHECK (cantidad > 0)',
        "CHECK ((tipo = 'TRANSFERENCIA') = (sede_destino IS NOT NULL))",
        'CHECK (sede_destino IS NULL OR sede_origen <> sede_destino)',
        "CHECK (cardinality(codigos) = CASE WHEN tipo = 'CONSOLIDACION' THEN cantidad ELSE 0 END)"
    ].map(compact).sort();
    requireCheck(equal(actualChecks, expectedChecks), 'RESTRICCIONES_018_NO_VERIFICADAS');

    const indexes = (await db.query(`
        SELECT c.relname, i.indisvalid AND i.indisready AND i.indislive AS listo, m.amname,
               i.indisunique, i.indisprimary, ARRAY(SELECT pg_get_indexdef(i.indexrelid,g,false)
                 FROM generate_series(1,i.indnatts::int) AS g ORDER BY g) AS columnas,
               ARRAY(SELECT n::int FROM unnest(i.indoption) AS n) AS orden,
               pg_get_expr(i.indpred,i.indrelid) AS filtro
        FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_am m ON m.oid=c.relam
        WHERE i.indrelid=$1 ORDER BY c.relname
    `, [oid])).rows.map(i => [
        i.relname,i.listo,i.amname,i.indisunique,i.indisprimary,i.columnas,i.orden,i.filtro && compact(i.filtro)
    ]);
    requireCheck(equal(indexes, [
        ['fg_chip_inventario_pendiente_pkey',true,'btree',true,true,['solicitud'],[0],null],
        ['ix_fg_chip_pendiente_destino',true,'btree',false,false,['sede_destino','producto_inventariable_id','fecha'],[0,0,3],'sede_destinoISNOTNULL'],
        ['ix_fg_chip_pendiente_origen',true,'btree',false,false,['sede_origen','producto_inventariable_id','fecha'],[0,0,3],null]
    ]), 'INDICES_018_NO_VERIFICADOS');

    const acl = await row(db, `
        SELECT has_table_privilege($1,$2::oid,'SELECT') AND has_table_privilege($1,$2::oid,'INSERT')
            AND NOT has_table_privilege($1,$2::oid,'UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES,MAINTAIN')
            AND NOT has_any_column_privilege($1,$2::oid,'UPDATE')
            AND NOT has_table_privilege($1,$2::oid,'SELECT WITH GRANT OPTION,INSERT WITH GRANT OPTION')
            AND NOT pg_has_role($1,c.relowner,'MEMBER') AS ok
        FROM pg_class c WHERE c.oid=$2
    `, [APP, oid]);
    requireCheck(acl?.ok, 'PERMISOS_018_FAREGAS_APP_NO_VERIFICADOS');
}

async function readOnly(config, after) {
    const db = await connect(config, true);
    try {
        await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const deps = await dependencies(db, !after);
        if (after) await verify(db, deps);
        else await requireUnusedNames(db);
    } finally {
        try { await db.query('ROLLBACK'); } finally { await db.end(); }
    }
}

async function main() {
    requireCheck(['previa','migrar','verificar'].includes(mode), 'MODO_INVALIDO');
    requireCheck(mode !== 'migrar' || authorization === 'AUTORIZO_SQL_018_FAREGAS', 'FALTA_AUTORIZACION_EXPRESA');
    phase = 'ARCHIVOS_LOCAL';
    const sql = verifiedSql();
    const back = createRequire(path.join(ROOT, 'BACKEND', 'package.json'));
    const env = back('dotenv').parse(fs.readFileSync(path.join(ROOT, 'CONFIG', 'prevalidacion.env')));
    const host = String(env.DB_HOST || '').trim().toLowerCase();
    const port = Number(env.DB_PORT || 5432);
    requireCheck(/^[a-z0-9-]+\.[a-z0-9-]+\.[a-z0-9-]+\.rds\.amazonaws\.com$/.test(host)
        && !host.includes('.proxy-') && String(env.DB_NAME || '').trim() === 'inspeccion'
        && Number.isInteger(port) && port >= 1 && port <= 65535, 'PERFIL_RDS_NO_VERIFICADO');
    const user = String(env.DB_USER || '').trim();
    requireCheck(user && env.DB_PASSWORD, 'CREDENCIALES_AUSENTES_EN_PERFIL_FAREGAS');
    const config = { host, port, user, password: env.DB_PASSWORD, Client: back('pg').Client,
        ca: fs.readFileSync(path.join(ROOT, 'CONFIG', 'rds-global-bundle.pem')) };
    delete env.DB_PASSWORD;
    try {
        if (mode !== 'verificar') {
            phase = 'PREVIA_SOLO_LECTURA';
            await readOnly(config, false);
            console.log('PREVIA_018_APROBADA');
            if (mode === 'previa') return;

            phase = 'RESPALDO';
            checkBackup(host, readBackupEvidence());

            phase = 'TRANSACCION_018';
            const db = await connect(config, false);
            try {
                await db.query('BEGIN');
                const lock = await row(db, 'SELECT pg_try_advisory_xact_lock(6345018, 18) AS ok');
                requireCheck(lock.ok, 'MIGRACION_018_EN_CURSO');
                const deps = await dependencies(db, true);
                await requireUnusedNames(db);
                await db.query(sql);
                await verify(db, deps);
                phase = 'COMMIT_018';
                const result = await db.query('COMMIT');
                requireCheck(result.command === 'COMMIT', 'COMMIT_018_NO_CONFIRMADO');
                console.log('MIGRACION_018_CONFIRMADA');
            } catch (error) {
                await db.query('ROLLBACK').catch(() => {});
                throw error;
            } finally {
                await db.end();
            }
        }
        phase = 'VERIFICACION_SOLO_LECTURA';
        await readOnly(config, true);
        console.log('VERIFICACION_018_APROBADA: tabla, columnas, restricciones, indices y permisos');
    } finally {
        config.password = '';
    }
}

main().catch(error => {
    const code = String(error?.code || '');
    const safe = /^[A-Z0-9_]{1,80}$/.test(code) ? code : 'ERROR_LOCAL_O_DE_CONEXION';
    console.error(`DETENIDO ${phase} ${safe}`);
    if (phase === 'COMMIT_018' || phase === 'VERIFICACION_SOLO_LECTURA') {
        console.error('Confirmar el estado con modo verificar antes de cualquier reintento o instalacion.');
    }
    process.exitCode = 1;
});

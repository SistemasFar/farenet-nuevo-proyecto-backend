const fs = require('node:fs');
const { createRequire } = require('node:module');
const { isIP } = require('node:net');

const APP = 'faregas_app_user';
const CUSTODIA = 'public.fg_credencial_custodia';
const MFA = 'public.fg_usuario_mfa';
const RESGUARDO = 'public.fg_credencial_custodia_v1_resguardo';
const CAMPOS = 'id, username, ciphertext, iv, tag, algoritmo, version_clave, origen, creado_por, fecha_creacion, fecha_actualizacion';
const HUELLA = `pg_catalog.sha256(pg_catalog.convert_to(
    pg_catalog.jsonb_build_array(c.ciphertext, c.iv, c.tag, c.algoritmo, c.version_clave)::text, 'UTF8'))`;

function exigir(ok, codigo) {
    if (!ok) throw Object.assign(new Error(codigo), { control: codigo });
}

async function una(db, sql) {
    return (await db.query(sql)).rows[0];
}

async function estado(db) {
    return una(db, `
        SELECT
          (SELECT count(*)::int FROM ${CUSTODIA}) AS total,
          (SELECT count(*)::int FROM ${CUSTODIA} WHERE version_clave = 1 AND algoritmo = 'aes-256-gcm'
              AND ciphertext <> '' AND iv <> '' AND tag <> '') AS v1,
          (SELECT count(*)::int FROM ${CUSTODIA} WHERE version_clave = 2 AND algoritmo = 'aes-256-gcm') AS v2,
          (SELECT count(*)::int FROM ${MFA}
              WHERE activo OR secreto_cifrado IS NOT NULL OR secreto_iv IS NOT NULL OR secreto_tag IS NOT NULL) AS mfa,
          to_regclass('${RESGUARDO}') IS NOT NULL AS existe_resguardo
    `);
}

async function verificarResguardo(db) {
    const acceso = await una(db, `
        SELECT pg_get_userbyid(c.relowner) <> '${APP}'
            AND NOT pg_has_role('${APP}', c.relowner, 'MEMBER')
            AND NOT c.relrowsecurity
            AND NOT has_table_privilege('${APP}', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
            AND NOT has_any_column_privilege('${APP}', c.oid, 'INSERT,UPDATE,REFERENCES')
            AND NOT EXISTS (
                SELECT 1 FROM aclexplode(c.relacl) AS acl WHERE acl.grantee <> c.relowner
            )
            AND has_column_privilege('${APP}', c.oid, 'id', 'SELECT')
            AND has_column_privilege('${APP}', c.oid, 'huella', 'SELECT')
            AND NOT has_column_privilege('${APP}', c.oid, 'ciphertext', 'SELECT')
            AND NOT has_column_privilege('${APP}', c.oid, 'iv', 'SELECT')
            AND NOT has_column_privilege('${APP}', c.oid, 'tag', 'SELECT') AS ok
        FROM pg_class c WHERE c.oid = '${RESGUARDO}'::regclass AND c.relkind = 'r'
    `);
    exigir(acceso?.ok, 'PERMISOS_RESGUARDO_INVALIDOS');
    const datos = await una(db, `
        SELECT (SELECT count(r.id)::int FROM ${RESGUARDO} r) AS filas,
               (SELECT count(*)::int FROM ${CUSTODIA} c WHERE c.version_clave = 1
                  AND NOT EXISTS (SELECT 1 FROM ${RESGUARDO} r WHERE r.id = c.id AND r.huella = ${HUELLA})) AS sin_copia
    `);
    exigir(datos.filas === 2 && datos.sin_copia === 0, 'RESGUARDO_NO_COINCIDE');
    return datos;
}

async function resguardar(db) {
    await db.query(`CREATE TABLE ${RESGUARDO} AS
        SELECT ${CAMPOS}, ${HUELLA} AS huella FROM ${CUSTODIA} c WHERE c.version_clave = 1`);
    await db.query(`ALTER TABLE ${RESGUARDO} ADD PRIMARY KEY (id), ALTER COLUMN huella SET NOT NULL`);
    await db.query(`REVOKE ALL ON TABLE ${RESGUARDO} FROM PUBLIC, ${APP}`);
    await db.query(`GRANT SELECT (id, huella) ON TABLE ${RESGUARDO} TO ${APP}`);
    const verificacion = await una(db, `
        SELECT NOT EXISTS (
            (SELECT ${CAMPOS} FROM ${CUSTODIA} EXCEPT SELECT ${CAMPOS} FROM ${RESGUARDO})
            UNION ALL
            (SELECT ${CAMPOS} FROM ${RESGUARDO} EXCEPT SELECT ${CAMPOS} FROM ${CUSTODIA})
        ) AS identico
    `);
    exigir(verificacion.identico, 'COPIA_NO_IDENTICA');
}

async function ejecutar(db, modo, actor) {
    const aplicar = modo === 'Resguardar';
    await db.query(aplicar ? 'BEGIN READ WRITE' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    let confirmado = false;
    try {
        await db.query("SET LOCAL search_path = pg_catalog; SET LOCAL lock_timeout = '3s'; SET LOCAL statement_timeout = '8s'");
        const entorno = await una(db, `
            SELECT current_database() AS base, current_user AS rol,
                   current_setting('transaction_read_only') AS solo_lectura,
                   EXISTS (SELECT 1 FROM pg_stat_ssl WHERE pid = pg_backend_pid() AND ssl) AS tls,
                   (SELECT count(*)::int FROM pg_class WHERE oid IN ('${CUSTODIA}'::regclass, '${MFA}'::regclass)
                      AND relkind = 'r' AND NOT relrowsecurity) = 2 AS tablas
        `);
        exigir(entorno.base === 'inspeccion' && entorno.rol === actor && entorno.tls && entorno.tablas
            && entorno.solo_lectura === (aplicar ? 'off' : 'on'), 'ENTORNO_NO_VERIFICADO');
        if (aplicar || modo === 'Prevalidar') {
            const eventos = await una(db, `
                SELECT NOT EXISTS (
                    SELECT 1 FROM pg_event_trigger
                    WHERE evtenabled <> 'D' AND (evttags IS NULL OR evttags &&
                        ARRAY['CREATE TABLE AS', 'CREATE TABLE', 'ALTER TABLE', 'GRANT', 'REVOKE']::text[])
                ) AS sin_efectos_ddl
            `);
            exigir(eventos.sin_efectos_ddl, 'EVENT_TRIGGER_DDL_REQUIERE_REVISION');
        }
        if (aplicar) await db.query(`LOCK TABLE ${CUSTODIA}, ${MFA} IN SHARE MODE`);
        const inventario = await estado(db);
        if (modo !== 'Estado') {
            exigir(inventario.total === 2 && inventario.v1 === 2 && inventario.mfa === 0, 'INVENTARIO_CAMBIO');
        }
        if (aplicar) {
            exigir(!inventario.existe_resguardo, 'RESGUARDO_YA_EXISTE');
            await resguardar(db);
            await verificarResguardo(db);
            await db.query('COMMIT');
            confirmado = true;
            return { resultado: 'RESGUARDO_CONFIRMADO', filas_verificadas: 2 };
        }
        if (modo === 'ValidarActivacion') exigir(inventario.existe_resguardo, 'FALTA_RESGUARDO');
        if (inventario.existe_resguardo) await verificarResguardo(db);
        return { resultado: 'SOLO_LECTURA_OK', ...inventario };
    } finally {
        if (!confirmado) await db.query('ROLLBACK');
    }
}

async function main() {
    const [modo, ca, dba, confirmacion, ...extras] = process.argv.slice(2);
    exigir(['Prevalidar', 'Resguardar', 'ValidarActivacion', 'Estado'].includes(modo) && ca && !extras.length, 'ARGUMENTOS');
    const aplicar = modo === 'Resguardar';
    exigir(aplicar
        ? dba && dba !== APP && confirmacion === 'AUTORIZO_RESPALDO_FG_CUSTODIA_V1' && !process.stdin.isTTY
        : !dba && !confirmacion, 'AUTORIZACION');
    const backend = createRequire('C:/FAREGAS/BACKEND/package.json');
    const config = backend('dotenv').parse(fs.readFileSync('C:/FAREGAS/CONFIG/prevalidacion.env'));
    const port = Number(config.DB_PORT);
    exigir(config.DB_NAME === 'inspeccion' && config.DB_USER === APP && config.DB_PASSWORD
        && /^[a-z0-9.-]+$/i.test(config.DB_HOST || '') && config.DB_HOST.includes('.') && !isIP(config.DB_HOST)
        && Number.isInteger(port) && port > 0 && port <= 65535, 'PERFIL_INVALIDO');
    const actor = aplicar ? dba : APP;
    const entrada = aplicar ? fs.readFileSync(0) : null;
    let password;
    try { password = aplicar ? entrada.toString('utf8').replace(/\r?\n$/, '') : config.DB_PASSWORD; }
    finally { entrada?.fill(0); }
    exigir(password, 'PASSWORD_AUSENTE');
    const { Client } = backend('pg');
    const db = new Client({
        host: config.DB_HOST, port, database: config.DB_NAME, user: actor, password,
        ssl: { ca: fs.readFileSync(ca), rejectUnauthorized: true },
        connectionTimeoutMillis: 5000, application_name: 'faregas_custodia_recuperacion',
        options: aplicar ? undefined : '-c default_transaction_read_only=on'
    });
    try {
        await db.connect();
        console.log(JSON.stringify(await ejecutar(db, modo, actor)));
    } finally { await db.end().catch(() => {}); }
}

if (require.main === module) main().catch(error => {
    console.error(JSON.stringify({ resultado: 'BLOQUEADO', control: error.control || 'CONEXION_O_SQL',
        sqlstate: /^[0-9A-Z]{5}$/.test(error.code || '') ? error.code : null }));
    process.exitCode = 1;
});

module.exports = { ejecutar };

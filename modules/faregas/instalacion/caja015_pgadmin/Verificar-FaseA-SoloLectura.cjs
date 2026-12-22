'use strict';

/**
 * Sonda en vivo de SOLO LECTURA para confirmar en RDS que la Fase A (Caja 015)
 * está instalada y coincide estructuralmente con el comprobante generado en pgAdmin.
 *
 * - No requiere psql.exe ni pg_dump.exe.
 * - No solicita credenciales nuevas: reutiliza C:\FAREGAS\CONFIG\prevalidacion.env
 *   y el módulo pg ya instalado en C:\FAREGAS\BACKEND\node_modules.
 * - Fuerza default_transaction_read_only=on a nivel de sesión PostgreSQL.
 * - No imprime contraseñas ni credenciales.
 */

const path = require('node:path');
const fs = require('node:fs');

const backendRoot = process.argv[2] || 'C:\\FAREGAS\\BACKEND';
const envPath = process.argv[3] || 'C:\\FAREGAS\\CONFIG\\prevalidacion.env';

if (!fs.existsSync(envPath)) {
    console.error(JSON.stringify({ ok: false, error: 'ENV_NO_ENCONTRADO', ruta: envPath }));
    process.exit(2);
}

const dotenv = require(path.join(backendRoot, 'node_modules', 'dotenv'));
const { Client } = require(path.join(backendRoot, 'node_modules', 'pg'));

const parsed = dotenv.parse(fs.readFileSync(envPath, 'utf8'));
const dbHost = String(parsed.DB_HOST || '').trim();
const dbPort = Number(parsed.DB_PORT || 5432);
const dbName = String(parsed.DB_NAME || '').trim();
const dbUser = String(parsed.DB_USER || '').trim();
const dbPassword = String(parsed.DB_PASSWORD || '');

if (!dbHost || !dbName || !dbUser || !dbPassword || !Number.isInteger(dbPort)) {
    console.error(JSON.stringify({ ok: false, error: 'ENV_BD_INCOMPLETO' }));
    process.exit(2);
}

const SQL_VERIFICACION = `
WITH
esperados(nombre) AS (
    VALUES
        ('fg_pago_preparacion'),
        ('fg_pago_confirmacion'),
        ('fg_pago_confirmacion_solicitud'),
        ('fg_pago_devolucion'),
        ('fg_pago_devolucion_detalle'),
        ('fg_pago_caja_corte'),
        ('fg_pago_caja'),
        ('fg_pago_historico_pendiente')
),
objetos AS (
    SELECT
        count(to_regclass('public.' || nombre))::int AS presentes,
        COALESCE(
            jsonb_agg(nombre ORDER BY nombre) FILTER (WHERE to_regclass('public.' || nombre) IS NOT NULL),
            '[]'::jsonb
        ) AS lista,
        COALESCE(
            bool_and(pg_get_userbyid(c.relowner) <> 'faregas_app_user'),
            false
        ) AS propietarios_no_app_ok
    FROM esperados e
    LEFT JOIN pg_class c ON c.oid = to_regclass('public.' || e.nombre)
),
banco_013 AS (
    SELECT (
        (
            SELECT count(*)
            FROM pg_constraint
            WHERE conrelid = to_regclass('public.fg_pago')
              AND convalidated
              AND conname IN ('fk_fg_pago_cuenta_bancaria', 'ck_fg_pago_cuenta_bancaria')
        ) = 2
        AND (
            SELECT count(*)
            FROM pg_trigger
            WHERE tgenabled IN ('O', 'A')
              AND (
                  (tgrelid = to_regclass('public.fg_pago') AND tgname = 'fg_validar_cuenta_pago_trg')
                  OR (tgrelid = to_regclass('public.fg_cuenta_bancaria') AND tgname = 'fg_preservar_cuenta_bancaria_trg')
                  OR (tgrelid = to_regclass('public.fg_cuenta_bancaria_rotacion') AND tgname = 'fg_preservar_rotacion_cuenta_trg')
              )
        ) = 3
        AND EXISTS (
            SELECT 1
            FROM pg_index
            WHERE indexrelid = to_regclass('public.ix_fg_pago_cuenta_bancaria')
              AND indisvalid
        )
    ) AS ok
),
comentarios AS (
    SELECT
        COALESCE(obj_description(to_regclass('public.fg_pago_caja'), 'pg_class'), '') AS vista_caja,
        COALESCE(obj_description(to_regclass('public.fg_pago_historico_pendiente'), 'pg_class'), '') AS vista_historicos
),
permiso AS (
    SELECT EXISTS (
        SELECT 1 FROM public.fg_permiso WHERE clave = 'FAREGAS_CONFIRMAR_DEVOLUCION' AND activo = TRUE
    ) AS activo
),
acl AS (
    SELECT (
        EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'faregas_app_user')
        AND has_table_privilege('faregas_app_user', 'public.fg_pago_caja', 'SELECT')
        AND has_table_privilege('faregas_app_user', 'public.fg_pago_historico_pendiente', 'SELECT')
        AND has_table_privilege('faregas_app_user', 'public.fg_pago_preparacion', 'SELECT')
        AND has_table_privilege('faregas_app_user', 'public.fg_pago_preparacion', 'INSERT')
        AND has_table_privilege('faregas_app_user', 'public.fg_pago_preparacion', 'UPDATE')
        AND has_table_privilege('faregas_app_user', 'public.fg_pago_preparacion', 'DELETE')
        AND NOT has_table_privilege('faregas_app_user', 'public.fg_pago_caja_corte', 'UPDATE,DELETE,TRUNCATE')
        AND (
            SELECT bool_and(
                has_table_privilege('faregas_app_user', tabla, 'SELECT')
                AND has_table_privilege('faregas_app_user', tabla, 'INSERT')
                AND NOT has_table_privilege('faregas_app_user', tabla, 'UPDATE,DELETE,TRUNCATE')
            )
            FROM unnest(ARRAY[
                'public.fg_pago_confirmacion',
                'public.fg_pago_confirmacion_solicitud',
                'public.fg_pago_devolucion',
                'public.fg_pago_devolucion_detalle'
            ]) AS t(tabla)
        )
    ) AS ok
),
huella AS (
    SELECT upper(encode(
        sha256(
            convert_to(
                concat_ws('|',
                    'CAJA015_V1',
                    current_database(),
                    COALESCE(obj_description(to_regclass('public.fg_pago_caja'), 'pg_class'), ''),
                    COALESCE(obj_description(to_regclass('public.fg_pago_historico_pendiente'), 'pg_class'), ''),
                    COALESCE((
                        SELECT string_agg(c.relname::text || ':' || c.relkind::text, ',' ORDER BY c.relname::text)
                        FROM pg_class c
                        JOIN pg_namespace n ON n.oid = c.relnamespace
                        WHERE n.nspname = 'public'
                          AND c.relname IN (
                              'fg_pago_preparacion','fg_pago_confirmacion','fg_pago_confirmacion_solicitud',
                              'fg_pago_devolucion','fg_pago_devolucion_detalle','fg_pago_caja_corte',
                              'fg_pago_caja','fg_pago_historico_pendiente'
                          )
                    ), ''),
                    COALESCE((
                        SELECT string_agg(c.relname::text || '.' || a.attname::text || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY c.relname::text, a.attnum)
                        FROM pg_class c
                        JOIN pg_namespace n ON n.oid = c.relnamespace
                        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
                        WHERE n.nspname = 'public'
                          AND c.relname IN (
                              'fg_pago_preparacion','fg_pago_confirmacion','fg_pago_confirmacion_solicitud',
                              'fg_pago_devolucion','fg_pago_devolucion_detalle','fg_pago_caja_corte',
                              'fg_pago_caja','fg_pago_historico_pendiente'
                          )
                    ), ''),
                    CASE WHEN EXISTS (
                        SELECT 1 FROM public.fg_permiso WHERE clave = 'FAREGAS_CONFIRMAR_DEVOLUCION' AND activo = TRUE
                    ) THEN 'PERMISO_OK' ELSE 'PERMISO_NO' END
                ),
                'UTF8'
            )
        ),
        'hex'
    )) AS sha256
)
SELECT
    current_database() AS base_datos,
    current_setting('server_version_num')::int AS version_pg_num,
    current_user AS usuario_sonda,
    b.ok AS banco_013_ok,
    o.presentes AS objetos_015_presentes,
    o.lista AS objetos_015,
    o.propietarios_no_app_ok,
    cm.vista_caja AS comentario_vista_caja,
    cm.vista_historicos AS comentario_vista_historicos,
    pm.activo AS permiso_devolucion_activo,
    a.ok AS acl_app_user_ok,
    h.sha256 AS huella_estructural_sha256
FROM banco_013 b, objetos o, comentarios cm, permiso pm, acl a, huella h;
`;

(async () => {
    const client = new Client({
        host: dbHost,
        port: dbPort,
        database: dbName,
        user: dbUser,
        password: dbPassword,
        connectionTimeoutMillis: 10000,
        query_timeout: 10000,
        options: '-c default_transaction_read_only=on'
    });
    try {
        await client.connect();
        const res = await client.query(SQL_VERIFICACION);
        const row = res.rows[0];
        let vistasConsultables = false;
        if (row.objetos_015_presentes === 8 && row.acl_app_user_ok) {
            await client.query('SELECT id FROM public.fg_pago_caja LIMIT 1');
            await client.query('SELECT pago_id FROM public.fg_pago_historico_pendiente LIMIT 1');
            vistasConsultables = true;
        }
        const todoOk = row.base_datos === 'inspeccion'
            && row.version_pg_num >= 170000 && row.version_pg_num <= 179999
            && row.banco_013_ok === true
            && row.objetos_015_presentes === 8
            && row.propietarios_no_app_ok === true
            && row.comentario_vista_caja === 'FAREGAS_CAJA015_CONFIRMADA_20261202'
            && row.comentario_vista_historicos === 'FAREGAS_CAJA015_HISTORICOS_20261202'
            && row.permiso_devolucion_activo === true
            && row.acl_app_user_ok === true
            && vistasConsultables === true;

        console.log(JSON.stringify({
            ok: todoOk,
            vistas_consultables: vistasConsultables,
            ...row
        }));
        process.exit(todoOk ? 0 : 1);
    } catch (err) {
        console.error(JSON.stringify({
            ok: false,
            error: err.code || 'PG_SONDA_ERROR',
            message: err.message
        }));
        process.exit(1);
    } finally {
        await client.end().catch(() => {});
    }
})();


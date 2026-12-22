-- ============================================================================
-- FAREGAS CAJA 015 — FASE A (PASO 3/3): VERIFICACIÓN Y COMPROBANTE (pgAdmin)
-- ============================================================================
-- Uso: Ejecutar manualmente en pgAdmin (como rol DBA) DESPUÉS de 02_MIGRAR_CAJA015.sql.
-- Garantía: 100 % solo lectura (una sola consulta SELECT).
-- Salida: Una única columna JSON ('comprobante_caja015').
--         Guardar el contenido JSON tal cual en el servidor EC2, por ejemplo:
--         C:\FAREGAS\INSTALL\CAJA015_PGADMIN\comprobante-faseA-caja015.json
--         y pasarlo a Instalar-FaregasCaja015-PgAdmin.ps1 con -ComprobanteFaseA.
--
-- Aviso técnico: Este comprobante es evidencia estructurada del resultado en pgAdmin
-- al momento de ejecutarse; NO es prueba criptográfica del estado actual ni garantiza
-- ausencia de cambios posteriores. En EC2, el instalador complementa esta validación
-- con una sonda en vivo de solo lectura mediante Node.js + pg (sin psql/pg_dump).
-- ============================================================================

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
corte AS (
    SELECT
        count(*)::int AS filas,
        COALESCE(bool_and(unico), false) AS unico_ok,
        min(instalado_en) AS instalado_en
    FROM public.fg_pago_caja_corte
),
comentarios AS (
    SELECT
        COALESCE(obj_description(to_regclass('public.fg_pago_caja'), 'pg_class'), '') AS vista_caja,
        COALESCE(obj_description(to_regclass('public.fg_pago_historico_pendiente'), 'pg_class'), '') AS vista_historicos
),
permiso AS (
    SELECT
        EXISTS (
            SELECT 1
            FROM public.fg_permiso
            WHERE clave = 'FAREGAS_CONFIRMAR_DEVOLUCION' AND activo = TRUE
        ) AS activo,
        (
            SELECT count(*)::int
            FROM public.fg_perfil_permiso
            WHERE permiso_clave = 'FAREGAS_CONFIRMAR_DEVOLUCION'
        ) AS asignaciones_perfiles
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
muestras AS (
    SELECT
        (SELECT count(*)::bigint FROM public.fg_pago_caja) AS caja_confirmada_filas,
        (SELECT count(*)::bigint FROM public.fg_pago_historico_pendiente) AS historicos_pendientes_filas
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
),
veredicto AS (
    SELECT (
        current_database() = 'inspeccion'
        AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999
        AND b.ok
        AND o.presentes = 8
        AND o.propietarios_no_app_ok
        AND ct.filas = 1
        AND ct.unico_ok
        AND cm.vista_caja = 'FAREGAS_CAJA015_CONFIRMADA_20261202'
        AND cm.vista_historicos = 'FAREGAS_CAJA015_HISTORICOS_20261202'
        AND pm.activo
        AND a.ok
    ) AS todo_ok
    FROM banco_013 b, objetos o, corte ct, comentarios cm, permiso pm, acl a
)
SELECT jsonb_pretty(jsonb_build_object(
    'formato', 'FAREGAS_CAJA015_COMPROBANTE_FASE_A_V1',
    'estado_global', CASE WHEN v.todo_ok THEN 'FASE_A_VERIFICADA' ELSE 'FASE_A_INCOMPLETA_BLOQUEAR_FASE_B' END,
    'base_datos', current_database(),
    'version_pg_num', current_setting('server_version_num')::int,
    'version_pg', current_setting('server_version'),
    'ssl_activo', COALESCE((SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()), false),
    'ejecutado_por', current_user,
    'generado_en_utc', to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'banco_013_ok', b.ok,
    'objetos_015_presentes', o.presentes,
    'objetos_015', o.lista,
    'propietarios_no_app_ok', o.propietarios_no_app_ok,
    'corte_unico_ok', (ct.filas = 1 AND ct.unico_ok),
    'corte_instalado_en_utc', to_char(ct.instalado_en AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'comentario_vista_caja', cm.vista_caja,
    'comentario_vista_historicos', cm.vista_historicos,
    'permiso_devolucion_activo', pm.activo,
    'permiso_devolucion_asignaciones', pm.asignaciones_perfiles,
    'acl_app_user_ok', a.ok,
    'caja_confirmada_filas', m.caja_confirmada_filas,
    'historicos_pendientes_filas', m.historicos_pendientes_filas,
    'huella_estructural_sha256', h.sha256,
    'aviso', 'Evidencia estructurada de pgAdmin al momento de consulta; no es prueba criptográfica de estado futuro.'
)) AS comprobante_caja015
FROM veredicto v, banco_013 b, objetos o, corte ct, comentarios cm, permiso pm, acl a, muestras m, huella h;


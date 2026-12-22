-- ============================================================================
-- FAREGAS CAJA 015 — FASE A (PASO 1/3): PREVALIDACIÓN DE SOLO LECTURA (pgAdmin)
-- ============================================================================
-- Uso: Ejecutar manualmente en pgAdmin conectado como el rol DBA dueño de fg_*
--      sobre la base 'inspeccion', ANTES de respaldar y ejecutar 02_MIGRAR_CAJA015.sql.
-- Garantía: 100 % solo lectura (no realiza DDL ni DML).
-- Condición de avance: veredicto_prevalidacion debe ser 'APTO_PARA_MIGRAR_015'.
-- Cualquier otro valor (o cualquier *_ok = false) OBLIGA A ABORTAR.
-- ============================================================================

WITH
destino AS (
    SELECT
        current_database() AS base_datos,
        current_user AS usuario_ejecutor,
        current_setting('server_version') AS version_texto,
        current_setting('server_version_num')::int AS version_num,
        COALESCE((SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()), false) AS ssl_activo,
        EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'faregas_app_user') AS rol_app_existe
),
banco_013 AS (
    SELECT
        (
            SELECT count(*)
            FROM pg_constraint
            WHERE conrelid = to_regclass('public.fg_pago')
              AND convalidated
              AND conname IN ('fk_fg_pago_cuenta_bancaria', 'ck_fg_pago_cuenta_bancaria')
        ) AS constraints_ok,
        (
            SELECT count(*)
            FROM pg_trigger
            WHERE tgenabled IN ('O', 'A')
              AND (
                  (tgrelid = to_regclass('public.fg_pago') AND tgname = 'fg_validar_cuenta_pago_trg')
                  OR (tgrelid = to_regclass('public.fg_cuenta_bancaria') AND tgname = 'fg_preservar_cuenta_bancaria_trg')
                  OR (tgrelid = to_regclass('public.fg_cuenta_bancaria_rotacion') AND tgname = 'fg_preservar_rotacion_cuenta_trg')
              )
        ) AS triggers_ok,
        EXISTS (
            SELECT 1
            FROM pg_index
            WHERE indexrelid = to_regclass('public.ix_fg_pago_cuenta_bancaria')
              AND indisvalid
        ) AS indice_ok
),
objetos_015 AS (
    SELECT
        count(to_regclass('public.' || nombre))::int AS existentes,
        COALESCE(
            array_agg(nombre ORDER BY nombre) FILTER (WHERE to_regclass('public.' || nombre) IS NOT NULL),
            ARRAY[]::text[]
        ) AS lista_existentes
    FROM (
        VALUES
            ('fg_pago_preparacion'),
            ('fg_pago_confirmacion'),
            ('fg_pago_confirmacion_solicitud'),
            ('fg_pago_devolucion'),
            ('fg_pago_devolucion_detalle'),
            ('fg_pago_caja_corte'),
            ('fg_pago_caja'),
            ('fg_pago_historico_pendiente')
    ) AS esperados(nombre)
),
permisos_dba AS (
    SELECT
        current_user <> 'faregas_app_user' AS no_es_rol_app,
        has_schema_privilege(current_user, 'public', 'CREATE') AS tiene_create_public,
        (
            SELECT count(*)
            FROM pg_class
            WHERE oid IN (
                to_regclass('public.fg_pago'),
                to_regclass('public.fg_certificado'),
                to_regclass('public.fg_planta'),
                to_regclass('public.fg_orden_pago'),
                to_regclass('public.fg_credito'),
                to_regclass('public.fg_permiso')
            )
              AND pg_has_role(current_user, relowner, 'USAGE')
        )::int AS tablas_base_autorizadas
),
permisos_app AS (
    SELECT
        has_table_privilege('faregas_app_user', 'public.fg_pago', 'SELECT')
        AND has_table_privilege('faregas_app_user', 'public.fg_pago', 'INSERT')
        AND has_table_privilege('faregas_app_user', 'public.fg_orden_pago', 'UPDATE')
        AND has_table_privilege('faregas_app_user', 'public.fg_credito', 'UPDATE') AS app_acl_ok
),
bloqueos AS (
    SELECT count(*)::int AS locks_activos
    FROM pg_locks
    WHERE relation IN (to_regclass('public.fg_pago'), to_regclass('public.fg_orden_pago'))
      AND mode IN ('AccessExclusiveLock', 'ExclusiveLock', 'ShareUpdateExclusiveLock')
      AND pid <> pg_backend_pid()
),
historicos AS (
    SELECT
        count(*)::bigint AS can_historicos_cantidad,
        COALESCE(sum(importe), 0)::numeric(14,2) AS can_historicos_importe
    FROM public.fg_pago
    WHERE estado = 'CAN'
),
evaluacion AS (
    SELECT
        (d.base_datos = 'inspeccion' AND d.version_num BETWEEN 170000 AND 179999 AND d.ssl_activo AND d.rol_app_existe) AS destino_ok,
        (b.constraints_ok = 2 AND b.triggers_ok = 3 AND b.indice_ok) AS banco_013_ok,
        CASE o.existentes
            WHEN 0 THEN 'CAJA_015_AUSENTE'
            WHEN 8 THEN 'CAJA_015_PRESENTE'
            ELSE 'CAJA_015_PARCIAL'
        END AS estado_015,
        (pd.no_es_rol_app AND pd.tiene_create_public AND pd.tablas_base_autorizadas = 6) AS dba_015_ok,
        pa.app_acl_ok,
        (bl.locks_activos = 0) AS sin_bloqueos_ok,
        d.*,
        o.existentes AS objetos_015_existentes,
        o.lista_existentes AS objetos_015_lista,
        bl.locks_activos,
        h.can_historicos_cantidad,
        h.can_historicos_importe
    FROM destino d, banco_013 b, objetos_015 o, permisos_dba pd, permisos_app pa, bloqueos bl, historicos h
)
SELECT
    CASE
        WHEN destino_ok AND banco_013_ok AND estado_015 = 'CAJA_015_AUSENTE' AND dba_015_ok AND app_acl_ok AND sin_bloqueos_ok
            THEN 'APTO_PARA_MIGRAR_015'
        WHEN destino_ok AND banco_013_ok AND estado_015 = 'CAJA_015_PRESENTE' AND dba_015_ok AND app_acl_ok
            THEN 'YA_INSTALADA_EJECUTAR_03_VERIFICAR'
        ELSE 'ABORTAR_NO_EJECUTAR_015'
    END AS veredicto_prevalidacion,
    base_datos,
    usuario_ejecutor,
    version_texto,
    ssl_activo,
    destino_ok,
    banco_013_ok,
    estado_015,
    objetos_015_existentes,
    objetos_015_lista,
    dba_015_ok,
    app_acl_ok,
    sin_bloqueos_ok,
    locks_activos,
    can_historicos_cantidad,
    can_historicos_importe
FROM evaluacion;


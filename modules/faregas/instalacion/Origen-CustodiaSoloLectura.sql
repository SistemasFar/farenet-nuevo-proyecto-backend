BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '5s';
SET LOCAL lock_timeout = '2s';
SET LOCAL search_path = pg_catalog;

WITH resumen AS (
    SELECT CASE
        WHEN origen IN ('ADMINISTRACION_USUARIOS', 'CREACION_USUARIO', 'EDICION_USUARIO',
                        'RESTABLECIMIENTO_TEMPORAL', 'CAMBIO_PASSWORD_ADMINISTRATIVO')
            THEN origen
        ELSE 'OTRO'
    END AS origen_operacion, fecha_creacion, fecha_actualizacion
    FROM public.fg_credencial_custodia
    WHERE current_database() = 'inspeccion'
      AND NOT row_security_active('public.fg_credencial_custodia'::regclass)
)
SELECT origen_operacion, count(*) AS filas,
       min(fecha_creacion) AS primera_creacion, max(fecha_creacion) AS ultima_creacion,
       min(fecha_actualizacion) AS primera_actualizacion, max(fecha_actualizacion) AS ultima_actualizacion,
       count(*) FILTER (WHERE fecha_actualizacion > fecha_creacion) AS filas_actualizadas
FROM resumen
GROUP BY origen_operacion
ORDER BY origen_operacion;

ROLLBACK;

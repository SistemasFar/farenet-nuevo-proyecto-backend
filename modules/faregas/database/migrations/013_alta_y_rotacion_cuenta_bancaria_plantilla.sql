-- =============================================================================
-- FAREGAS — PLANTILLA DBA: ALTA, ACTIVACIÓN, ROTACIÓN Y DESACTIVACIÓN DE CUENTA
-- =============================================================================
-- NO incluye números reales ni secretos. Complete las variables psql con los
-- datos oficiales aprobados por Contabilidad / Finanzas antes de ejecutar.
--
-- Ejemplo de ejecución en psql para ALTA Y ACTIVACIÓN INICIAL:
--   psql -X -v ON_ERROR_STOP=1 -h <HOST> -U <ROL_PROPIETARIO_FG> -d inspeccion \
--        -v cuenta_key='FG_CTA_01' \
--        -v banco_key='6' \
--        -v banco_nombre='NOMBRE_BANCO_OFICIAL' \
--        -v cuenta_numero='0000-0000-0000000000' \
--        -v cuenta_corta='0000000000' \
--        -v cuenta_cci='000-000-000000000000-00' \
--        -v motivo='Alta inicial autorizada por Contabilidad' \
--        -f modules/faregas/database/migrations/013_alta_y_rotacion_cuenta_bancaria_plantilla.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, public;

INSERT INTO public.fg_cuenta_bancaria
    (key, empresa_key, entidad_key, entidad_nombre, numero, numero_corto, cci, activo)
VALUES (
    :'cuenta_key',
    'FAREGAS',
    :'banco_key',
    :'banco_nombre',
    :'cuenta_numero',
    :'cuenta_corta',
    :'cuenta_cci',
    false
);

-- Para primera activación usar NULL como cuenta esperada:
SELECT public.fg_gestionar_cuenta_bancaria(NULL, :'cuenta_key', :'motivo');

COMMIT;

-- Verificación posterior de solo lectura:
SELECT key, empresa_key, entidad_key, entidad_nombre, numero, numero_corto, cci, activo, creado_en
FROM public.fg_cuenta_bancaria
ORDER BY creado_en DESC;

SELECT id, fecha, usuario, accion, cuenta_anterior, cuenta_nueva, motivo
FROM public.fg_cuenta_bancaria_rotacion
ORDER BY id DESC
LIMIT 10;

-- =============================================================================
-- OPERACIONES FUTURAS DE REFERENCIA (ejecutar manualmente según necesidad):
--
-- 1) CAMBIAR / ROTAR A UNA NUEVA CUENTA (primero insertar la nueva con activo=false):
--    BEGIN;
--    INSERT INTO public.fg_cuenta_bancaria
--        (key, empresa_key, entidad_key, entidad_nombre, numero, numero_corto, cci, activo)
--    VALUES ('FG_CTA_02', 'FAREGAS', '1', 'BANCO NUEVO', '191-0000000-0-00', '0000000000', '002-191-000000000000-00', false);
--    SELECT public.fg_gestionar_cuenta_bancaria('FG_CTA_01', 'FG_CTA_02', 'Cambio de cuenta bancaria autorizado');
--    COMMIT;
--
-- 2) DESACTIVAR TEMPORALMENTE LA CUENTA ACTIVA:
--    SELECT public.fg_gestionar_cuenta_bancaria('FG_CTA_02', NULL, 'Suspensión preventiva');
--
-- 3) REACTIVAR UNA CUENTA EXISTENTE:
--    SELECT public.fg_gestionar_cuenta_bancaria(NULL, 'FG_CTA_02', 'Reactivación autorizada');
-- =============================================================================


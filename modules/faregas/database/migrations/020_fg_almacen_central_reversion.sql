-- FAREGAS 020: reversion. SOLO sirve si la migracion se instalo y todavia no se uso.
--
-- Se niega a continuar si ya existe algun movimiento del almacen central: es evidencia y no se borra. En ese
-- caso no hay que revertir el SQL: el codigo anterior funciona con la migracion instalada y basta con restaurar el codigo.
-- Los 6 permisos del almacen central se retiran de los perfiles que los tengan, con constancia en la auditoria; los demas
-- permisos no se tocan.
-- Orden obligatorio: primero restaurar el codigo anterior, despues ejecutar este SQL.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path TO public, pg_catalog;

DO $pre$
BEGIN
    IF obj_description(to_regclass('public.fg_almacen_central_movimiento'), 'pg_class') IS DISTINCT FROM 'FAREGAS_ALMACEN020' THEN
        RAISE EXCEPTION 'FG020_NO_INSTALADA';
    END IF;
END;
$pre$;

LOCK TABLE public.fg_correlativo_certificado_sede, public.fg_chip_almacen_central, public.fg_almacen_central_movimiento IN ACCESS EXCLUSIVE MODE;

DO $uso$
DECLARE
    motivo text;
BEGIN
    SELECT string_agg(m, ', ') INTO motivo FROM (VALUES
        ('movimientos del almacen central de chips', EXISTS (SELECT 1 FROM public.fg_chip_almacen_central)),
        ('movimientos del almacen central de correlativos', EXISTS (SELECT 1 FROM public.fg_almacen_central_movimiento))
    ) v(m, presente) WHERE presente;
    IF motivo IS NOT NULL THEN
        RAISE EXCEPTION 'FG020_REVERSION_NO_SEGURA: existen %. No se modifico nada.', motivo;
    END IF;
END;
$uso$;

DROP TRIGGER fg_central_guardia_sede ON public.fg_correlativo_certificado_sede;
DROP TABLE public.fg_almacen_central_tramo, public.fg_almacen_central_movimiento, public.fg_almacen_central_saldo,
    public.fg_chip_almacen_central, public.fg_chip_almacen_central_saldo;
DROP FUNCTION public.fg_central_guardia_sede(), public.fg_central_aplicar(), public.fg_chip_central_aplicar();
WITH retirados AS (
    DELETE FROM public.fg_perfil_permiso WHERE permiso_clave ~ '^FAREGAS_(CHIPS|CORRELATIVOS)_CENTRAL_' RETURNING perfil_clave, permiso_clave
)
INSERT INTO public.fg_auditoria_acceso (username, evento, exitoso, mensaje, categoria, modulo, entidad, datos)
SELECT session_user, 'REVERSION_ALMACEN_CENTRAL', true, 'Retiro de la migracion 020 y de sus permisos', 'SEGURIDAD', 'USUARIOS', 'PERFIL',
    jsonb_build_object('permisosRetirados', COALESCE(jsonb_agg(jsonb_build_array(perfil_clave, permiso_clave)), '[]'::jsonb)) FROM retirados;
DELETE FROM public.fg_permiso WHERE clave IN ('FAREGAS_CHIPS_CENTRAL_VER', 'FAREGAS_CHIPS_CENTRAL_RECIBIR', 'FAREGAS_CHIPS_CENTRAL_DISTRIBUIR',
    'FAREGAS_CORRELATIVOS_CENTRAL_VER', 'FAREGAS_CORRELATIVOS_CENTRAL_RECIBIR', 'FAREGAS_CORRELATIVOS_CENTRAL_DISTRIBUIR');
COMMIT;

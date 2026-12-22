-- FAREGAS 022: REVERSION de la migracion. Vuelve exactamente a la estructura de la 021.
-- Se detiene sin cambiar nada si ya existe alguna rectificacion registrada: su historial depende de esta version.
-- Antes de ejecutarla hay que volver al backend anterior.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path TO public, pg_catalog;

DO $pre$
BEGIN
    IF obj_description(to_regclass('public.fg_correlativo_rectificacion'), 'pg_class') IS DISTINCT FROM 'FAREGAS_RECTIFICACION022' THEN
        RAISE EXCEPTION 'FG022_NO_INSTALADA';
    END IF;
END;
$pre$;

LOCK TABLE public.fg_correlativo_rectificacion, public.fg_almacen_central_movimiento, public.fg_correlativo_movimiento IN ACCESS EXCLUSIVE MODE;

DO $uso$
BEGIN
    IF EXISTS (SELECT 1 FROM public.fg_correlativo_rectificacion) THEN
        RAISE EXCEPTION 'FG022_REVERSION_NO_SEGURA: existen rectificaciones registradas. No se modifico nada.';
    END IF;
END;
$uso$;

DROP TRIGGER fg_central_guardia_rectificacion ON public.fg_almacen_central_movimiento;
DROP FUNCTION public.fg_central_guardia_rectificacion();
ALTER TABLE public.fg_correlativo_movimiento DROP CONSTRAINT chk_fg_corr_mov_rectificacion, DROP CONSTRAINT chk_fg_corr_mov_tipo,
    DROP COLUMN rectificacion_id,
    ADD CONSTRAINT fg_correlativo_movimiento_tipo_check CHECK (tipo IN ('RECEPCION', 'SALDO_INICIAL', 'CONSUMO', 'ANULACION', 'AJUSTE',
        'PERDIDA', 'DETERIORO', 'INUTILIZACION', 'CIERRE', 'COMPENSACION'));
ALTER TABLE public.fg_almacen_central_movimiento DROP CONSTRAINT chk_fg_rect_central, DROP CONSTRAINT chk_fg_central_tipo,
    DROP COLUMN rectificacion_id,
    ADD CONSTRAINT chk_fg_central_tipo CHECK (tipo IN ('RECEPCION', 'DISTRIBUCION', 'ANULACION', 'DEVOLUCION'));
DROP TABLE public.fg_correlativo_rectificacion_evento, public.fg_correlativo_rectificacion_documento, public.fg_correlativo_rectificacion_tramo,
    public.fg_correlativo_rectificacion;
DROP FUNCTION public.fg_corr_rect_guardia(), public.fg_corr_rect_documento_guardia();
DELETE FROM public.fg_perfil_permiso WHERE permiso_clave = 'FAREGAS_CORRELATIVOS_RECTIFICAR';
DELETE FROM public.fg_permiso WHERE clave = 'FAREGAS_CORRELATIVOS_RECTIFICAR';

INSERT INTO public.fg_auditoria_acceso (username, evento, exitoso, mensaje, categoria, modulo, entidad)
VALUES (session_user, 'REVERSION_MIGRACION_022', true, 'Retiro de la migracion 022: rectificacion de correlativos',
    'CONFIGURACION', 'INVENTARIO', 'fg_correlativo_rectificacion');
COMMIT;

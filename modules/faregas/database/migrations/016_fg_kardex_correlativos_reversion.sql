-- FAREGAS 016: reversion. SOLO sirve si el modulo se instalo y todavia no se uso.
--
-- Se niega a continuar si hay una sede activada alguna vez, recepciones por tipo, movimientos, reservas o
-- configuracion. En ese caso no hay que revertir el SQL: la version anterior del codigo funciona con la
-- migracion instalada mientras las sedes esten en modo HISTORICO y conserven su rango mixto (ver INSTALACION.md).
-- Orden obligatorio: primero restaurar el codigo anterior, despues ejecutar este SQL.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path TO public, pg_catalog;

DO $pre$
BEGIN
    IF to_regclass('public.fg_correlativo_alerta') IS NULL THEN RAISE EXCEPTION 'FG016_NO_INSTALADA'; END IF;
END;
$pre$;

LOCK TABLE public.fg_correlativo_certificado_sede, public.fg_correlativo_sede_config, public.fg_correlativo_tipo_config,
    public.fg_correlativo_movimiento, public.fg_correlativo_reserva IN ACCESS EXCLUSIVE MODE;

DO $uso$
DECLARE
    motivo text;
BEGIN
    SELECT string_agg(m, ', ') INTO motivo FROM (VALUES
        ('sedes activadas', EXISTS (SELECT 1 FROM public.fg_correlativo_sede_config)),
        ('recepciones por tipo', EXISTS (SELECT 1 FROM public.fg_correlativo_certificado_sede WHERE codigo_dg IS NOT NULL)),
        ('movimientos de kardex', EXISTS (SELECT 1 FROM public.fg_correlativo_movimiento)),
        ('reservas', EXISTS (SELECT 1 FROM public.fg_correlativo_reserva)),
        ('configuracion de hojas y stickers', EXISTS (SELECT 1 FROM public.fg_correlativo_tipo_config)),
        ('sedes sin rango mixto vigente', EXISTS (SELECT 1 FROM public.fg_correlativo_certificado_sede r GROUP BY r.planta_key
            HAVING bool_or(r.codigo_dg IS NOT NULL) AND NOT bool_or(r.codigo_dg IS NULL AND r.estado = 'ACTIVO')))
    ) v(m, presente) WHERE presente;
    IF motivo IS NOT NULL THEN
        RAISE EXCEPTION 'FG016_REVERSION_NO_SEGURA: existen %. No se modifico nada.', motivo;
    END IF;
END;
$uso$;

CREATE TEMP TABLE fg016_antes ON COMMIT DROP AS
SELECT count(*) AS cantidad, md5(coalesce(string_agg(concat_ws('|', id, planta_key, rango_inicio, rango_fin, numero_actual, estado,
    fecha_asignacion, fecha_cierre, observacion), ',' ORDER BY id), '')) AS rangos FROM public.fg_correlativo_certificado_sede;

DROP TRIGGER fg_corr_guardia ON public.fg_correlativo_certificado_sede;
DROP FUNCTION public.fg_corr_guardia();
-- Todas vacias: se comprobo arriba, con las tablas bloqueadas.
DROP TABLE public.fg_correlativo_alerta, public.fg_correlativo_reserva, public.fg_correlativo_numero_inutilizado,
    public.fg_correlativo_movimiento, public.fg_correlativo_saldo, public.fg_correlativo_sede_config, public.fg_correlativo_tipo_config;
DROP FUNCTION public.fg_corr_aplicar_movimiento();
DROP FUNCTION public.fg_corr_movimiento_inmutable();
DROP INDEX public.ix_fg_corr_sede_fifo;
ALTER TABLE public.fg_correlativo_certificado_sede
    DROP CONSTRAINT excl_fg_corr_serie_numero,
    DROP CONSTRAINT chk_corr_sede_cantidad_minima,
    DROP CONSTRAINT chk_corr_sede_estado_serie,
    DROP CONSTRAINT chk_corr_sede_tipo_completo,
    DROP CONSTRAINT chk_corr_sede_recepcion,
    DROP CONSTRAINT chk_corr_sede_fisicos,
    DROP CONSTRAINT chk_corr_sede_anulado,
    DROP COLUMN tipo_certificado_clave, DROP COLUMN codigo_dg, DROP COLUMN fecha_recepcion, DROP COLUMN responsable,
    DROP COLUMN hojas, DROP COLUMN stickers, DROP COLUMN documento, DROP COLUMN usuario_registro, DROP COLUMN rango_origen_id,
    ADD CONSTRAINT chk_corr_sede_cantidad CHECK (rango_fin - rango_inicio + 1 >= 1 AND rango_fin - rango_inicio + 1 <= 50),
    ADD CONSTRAINT chk_corr_sede_estado CHECK (estado IN ('ACTIVO', 'AGOTADO', 'CERRADO')),
    ADD CONSTRAINT excl_fg_corr_sede_rango EXCLUDE USING gist (int8range(rango_inicio, rango_fin, '[]') WITH &&);
DROP FUNCTION public.fg_corr_serie(text);
DELETE FROM public.fg_perfil_permiso WHERE permiso_clave IN ('FAREGAS_NOTIFICACION_CORRELATIVOS_RECIBIR',
    'FAREGAS_CORRELATIVOS_AJUSTAR', 'FAREGAS_CORRELATIVOS_COMPENSAR', 'FAREGAS_CORRELATIVOS_CERRAR',
    'FAREGAS_CORRELATIVOS_ACTIVAR', 'FAREGAS_CORRELATIVOS_CONFIGURAR');
DELETE FROM public.fg_permiso WHERE clave IN ('FAREGAS_NOTIFICACION_CORRELATIVOS_RECIBIR',
    'FAREGAS_CORRELATIVOS_AJUSTAR', 'FAREGAS_CORRELATIVOS_COMPENSAR', 'FAREGAS_CORRELATIVOS_CERRAR',
    'FAREGAS_CORRELATIVOS_ACTIVAR', 'FAREGAS_CORRELATIVOS_CONFIGURAR');

DO $post$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM fg016_antes a JOIN (
        SELECT count(*) AS cantidad, md5(coalesce(string_agg(concat_ws('|', id, planta_key, rango_inicio, rango_fin, numero_actual, estado,
            fecha_asignacion, fecha_cierre, observacion), ',' ORDER BY id), '')) AS rangos
        FROM public.fg_correlativo_certificado_sede) d USING (cantidad, rangos)) THEN
        RAISE EXCEPTION 'FG016_RANGOS_ALTERADOS';
    END IF;
END;
$post$;
COMMIT;

-- FAREGAS 017: reversion. SOLO sirve si la migracion se instalo y todavia no se uso.
--
-- Se niega a continuar si ya hay certificados reemplazados, cupos de duplicados o rangos archivados. En ese caso no hay
-- que revertir el SQL: la version anterior del codigo funciona con la migracion instalada.
-- Orden obligatorio: primero restaurar el codigo anterior, despues ejecutar este SQL.
-- La ampliacion del numero de chip a 120 caracteres se conserva: no afecta al codigo anterior.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path TO public, pg_catalog;

DO $pre$
BEGIN
    IF to_regclass('public.fg_certificado_reemplazo') IS NULL THEN RAISE EXCEPTION 'FG017_NO_INSTALADA'; END IF;
END;
$pre$;

LOCK TABLE public.fg_certificado, public.fg_certificado_reemplazo, public.fg_correlativo_certificado_sede,
    public.fg_correlativo_movimiento, public.fg_correlativo_reserva IN ACCESS EXCLUSIVE MODE;

DO $uso$
DECLARE
    motivo text;
BEGIN
    SELECT string_agg(m, ', ') INTO motivo FROM (VALUES
        ('certificados reemplazados', EXISTS (SELECT 1 FROM public.fg_certificado_reemplazo)),
        ('cupos de duplicados', EXISTS (SELECT 1 FROM public.fg_correlativo_reserva WHERE duplicado_id IS NOT NULL)),
        ('rangos archivados', EXISTS (SELECT 1 FROM public.fg_correlativo_certificado_sede WHERE archivado_en IS NOT NULL))
    ) v(m, presente) WHERE presente;
    IF motivo IS NOT NULL THEN
        RAISE EXCEPTION 'FG017_REVERSION_NO_SEGURA: existen %. No se modifico nada.', motivo;
    END IF;
END;
$uso$;

DROP VIEW public.fg_certificado_numero;
DROP TRIGGER fg_cert_numero_no_reutilizable ON public.fg_certificado;
DROP FUNCTION public.fg_cert_numero_no_reutilizable();
ALTER TABLE public.fg_correlativo_movimiento DROP COLUMN reemplazo_id;
CREATE UNIQUE INDEX IF NOT EXISTS uk_fg_corr_reserva_certificado ON public.fg_correlativo_reserva (certificado_id)
    WHERE estado <> 'LIBERADA';
DROP INDEX public.uk_fg_corr_reserva_emision, public.uk_fg_corr_reserva_duplicado;
ALTER TABLE public.fg_correlativo_reserva DROP COLUMN duplicado_id;
-- Vacias: se comprobo arriba, con la tabla bloqueada. No hay material pendiente sin un reemplazo.
DROP TABLE public.fg_correlativo_material_pendiente;
DROP FUNCTION public.fg_corr_material_guardia();
DROP TABLE public.fg_certificado_reemplazo;
DROP FUNCTION public.fg_cert_reemplazo_guardia();
ALTER TABLE public.fg_correlativo_certificado_sede DROP CONSTRAINT chk_corr_sede_archivado,
    DROP COLUMN archivado_en, DROP COLUMN archivado_por, DROP COLUMN archivado_motivo;
UPDATE public.fg_permiso SET nombre = 'Correlativos: cerrar rangos y anular recepciones',
    descripcion = 'Cierra rangos y anula recepciones sin uso. Requiere el submodulo Correlativos'
WHERE clave = 'FAREGAS_CORRELATIVOS_CERRAR';
COMMIT;

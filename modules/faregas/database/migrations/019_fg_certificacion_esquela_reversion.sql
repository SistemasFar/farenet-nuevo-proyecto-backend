-- FAREGAS 019: reversion. SOLO sirve si la migracion se instalo y todavia no se uso.
--
-- Se niega a continuar si ya existe alguna certificacion por esquela, documento o solicitud CERTIFICACION_ESQUELA:
-- esas filas son evidencia y no se borran. En ese caso no hay que revertir el SQL: el codigo anterior funciona con la
-- migracion instalada (no lee estas tablas) y basta con restaurar el codigo.
-- Orden obligatorio: primero restaurar el codigo anterior, despues ejecutar este SQL.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path TO public, pg_catalog;

DO $pre$
BEGIN
    IF to_regclass('public.fg_certificado_esquela') IS NULL THEN RAISE EXCEPTION 'FG019_NO_INSTALADA'; END IF;
END;
$pre$;

LOCK TABLE public.fg_certificado_esquela, public.fg_certificado_esquela_documento, public.fg_solicitud_operacion IN ACCESS EXCLUSIVE MODE;

DO $uso$
DECLARE
    motivo text;
BEGIN
    SELECT string_agg(m, ', ') INTO motivo FROM (VALUES
        ('certificaciones por esquela', EXISTS (SELECT 1 FROM public.fg_certificado_esquela)),
        ('documentos de esquela', EXISTS (SELECT 1 FROM public.fg_certificado_esquela_documento)),
        ('solicitudes CERTIFICACION_ESQUELA', EXISTS (SELECT 1 FROM public.fg_solicitud_operacion WHERE tipo_operacion = 'CERTIFICACION_ESQUELA')),
        ('permisos de esquela asignados a perfiles', EXISTS (SELECT 1 FROM public.fg_perfil_permiso WHERE permiso_clave LIKE 'FAREGAS\_ESQUELA\_%'))
    ) v(m, presente) WHERE presente;
    IF motivo IS NOT NULL THEN
        RAISE EXCEPTION 'FG019_REVERSION_NO_SEGURA: existen %. No se modifico nada.', motivo;
    END IF;
END;
$uso$;

DROP TABLE public.fg_certificado_esquela_documento;
DROP TABLE public.fg_certificado_esquela;

-- Restricciones de Solicitudes: se restituye la definición exacta guardada por 019 como comentario.
DO $restituir$
DECLARE
    r record;
    previa text;
BEGIN
    FOR r IN SELECT conname FROM pg_constraint WHERE conrelid = 'public.fg_solicitud_operacion'::regclass
             AND conname IN ('ck_fg_solicitud_tipo', 'ck_fg_solicitud_documentos') LOOP
        previa := obj_description((SELECT oid FROM pg_constraint WHERE conrelid = 'public.fg_solicitud_operacion'::regclass
                                   AND conname = r.conname), 'pg_constraint');
        IF previa IS NULL OR previa NOT LIKE 'FG019_PREVIA CHECK %' THEN
            RAISE EXCEPTION 'FG019_SIN_DEFINICION_PREVIA: % no tiene la definicion anterior guardada. Se deshace todo.', r.conname;
        END IF;
        EXECUTE format('ALTER TABLE public.fg_solicitud_operacion DROP CONSTRAINT %I', r.conname);
        EXECUTE format('ALTER TABLE public.fg_solicitud_operacion ADD CONSTRAINT %I %s', r.conname, substr(previa, length('FG019_PREVIA ') + 1));
    END LOOP;
END
$restituir$;

DELETE FROM public.fg_permiso WHERE clave IN ('FAREGAS_ESQUELA_REGISTRAR', 'FAREGAS_ESQUELA_EMITIR',
    'FAREGAS_ESQUELA_DOCUMENTOS', 'FAREGAS_ESQUELA_HISTORIAL');

DO $fin$
BEGIN
    IF (SELECT md5(pg_get_constraintdef(oid)) FROM pg_constraint WHERE conrelid = 'public.fg_solicitud_operacion'::regclass
        AND conname = 'ck_fg_solicitud_tipo') NOT IN ('4caf86c3fa9598d80e3cb2da3776b382', 'ac285802f54d3549466dd680526a033b')
       OR (SELECT md5(pg_get_constraintdef(oid)) FROM pg_constraint WHERE conrelid = 'public.fg_solicitud_operacion'::regclass
        AND conname = 'ck_fg_solicitud_documentos') NOT IN ('c1a6d97f1771a32f6da07ddb3bc10113', '41cfb1254f033590e2153ee2cd5608ee') THEN
        RAISE EXCEPTION 'FG019_REVERSION_RESTRICCION_DISTINTA: se deshace todo.';
    END IF;
END;
$fin$;
COMMIT;

-- FAREGAS 022: PRIMERA ASIGNACION del permiso Rectificar correlativos a UN perfil.
--
-- La 022 crea el permiso sin darselo a nadie, y desde la pantalla nadie puede dar un permiso que no tiene. Este archivo lo entrega
-- al perfil que se indique; desde ahi se administra en Usuarios > Perfiles.
-- No se ejecuta solo. Exige, en la misma sesion y antes de este archivo, la clave del perfil:
--     SELECT set_config('faregas.perfil_rectificar', '<clave del perfil, por ejemplo SISTEMAS>', false);
-- El perfil debe tener antes Configuracion > Correlativos. No quita ni cambia ningun otro permiso.
-- Los usuarios de ese perfil deben volver a iniciar sesion.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path TO public, pg_catalog;

DO $asignar$
DECLARE
    perfil text := btrim(COALESCE(current_setting('faregas.perfil_rectificar', true), ''));
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.fg_permiso WHERE clave = 'FAREGAS_CORRELATIVOS_RECTIFICAR' AND activo) THEN
        RAISE EXCEPTION 'FG022_NO_INSTALADA';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.fg_perfil WHERE clave = perfil) THEN
        RAISE EXCEPTION 'PERFIL_NO_ENCONTRADO: indique la clave exacta del perfil. No se modifico nada.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.fg_perfil_permiso WHERE perfil_clave = perfil AND permiso_clave = 'MENU_CONFIGURACION_CORRELATIVOS') THEN
        RAISE EXCEPTION 'PERFIL_SIN_CORRELATIVOS: el perfil no tiene Configuracion > Correlativos. No se modifico nada.';
    END IF;
    INSERT INTO public.fg_perfil_permiso (perfil_clave, permiso_clave) VALUES (perfil, 'FAREGAS_CORRELATIVOS_RECTIFICAR') ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN
        RAISE NOTICE 'El perfil % ya tenia el permiso. No se modifico nada.', perfil;
        RETURN;
    END IF;
    INSERT INTO public.fg_auditoria_acceso (username, evento, exitoso, mensaje, categoria, modulo, entidad, datos)
    VALUES (session_user, 'ASIGNACION_INICIAL_RECTIFICAR_CORRELATIVOS', true, 'Primera asignacion del permiso Rectificar correlativos', 'SEGURIDAD',
        'USUARIOS', 'PERFIL', jsonb_build_object('perfil', perfil, 'permiso', 'FAREGAS_CORRELATIVOS_RECTIFICAR'));
    RAISE NOTICE 'Permiso entregado al perfil %.', perfil;
END;
$asignar$;
COMMIT;

-- Resultado (solo lectura): perfiles que lo tienen.
SELECT perfil_clave, permiso_clave FROM public.fg_perfil_permiso WHERE permiso_clave = 'FAREGAS_CORRELATIVOS_RECTIFICAR' ORDER BY 1;

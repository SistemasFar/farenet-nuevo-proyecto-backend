-- FAREGAS 023: PRIMERA ASIGNACION de los permisos nuevos a UN perfil.
--
-- La 023 crea los permisos sin darselos a nadie, y desde la pantalla nadie puede dar un permiso que no tiene. Este archivo los entrega
-- al perfil que se indique (SISTEMAS); desde ahi se administran en Usuarios > Perfiles.
-- No se ejecuta solo. Exige, en la misma sesion y antes de este archivo, la clave del perfil:
--     SELECT set_config('faregas.perfil_sistemas', '<clave del perfil, por ejemplo SISTEMAS>', false);
-- El perfil debe tener antes Configuracion > Correlativos. No quita ni cambia ningun otro permiso.
-- Los usuarios de ese perfil deben volver a iniciar sesion.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path TO public, pg_catalog;

DO $asignar$
DECLARE
    perfil text := btrim(COALESCE(current_setting('faregas.perfil_sistemas', true), ''));
    permiso text;
BEGIN
    IF (SELECT count(*) FROM public.fg_permiso WHERE clave IN ('FAREGAS_HOJAS_ADMINISTRAR', 'FAREGAS_CORRELATIVOS_REINICIAR') AND activo) <> 2 THEN
        RAISE EXCEPTION 'FG023_NO_INSTALADA';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.fg_perfil WHERE clave = perfil) THEN
        RAISE EXCEPTION 'PERFIL_NO_ENCONTRADO: indique la clave exacta del perfil. No se modifico nada.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.fg_perfil_permiso WHERE perfil_clave = perfil AND permiso_clave = 'MENU_CONFIGURACION_CORRELATIVOS') THEN
        RAISE EXCEPTION 'PERFIL_SIN_CORRELATIVOS: el perfil no tiene Configuracion > Correlativos. No se modifico nada.';
    END IF;
    FOREACH permiso IN ARRAY ARRAY['FAREGAS_HOJAS_ADMINISTRAR', 'FAREGAS_CORRELATIVOS_REINICIAR'] LOOP
        INSERT INTO public.fg_perfil_permiso (perfil_clave, permiso_clave) VALUES (perfil, permiso) ON CONFLICT DO NOTHING;
        IF NOT FOUND THEN
            RAISE NOTICE 'El perfil % ya tenia el permiso %.', perfil, permiso;
            CONTINUE;
        END IF;
        INSERT INTO public.fg_auditoria_acceso (username, evento, exitoso, mensaje, categoria, modulo, entidad, datos)
        VALUES (session_user, 'ASIGNACION_INICIAL_PERMISO_023', true, 'Primera asignacion del permiso ' || permiso, 'SEGURIDAD',
            'USUARIOS', 'PERFIL', jsonb_build_object('perfil', perfil, 'permiso', permiso));
        RAISE NOTICE 'Permiso % entregado al perfil %.', permiso, perfil;
    END LOOP;
END;
$asignar$;
COMMIT;

-- Resultado (solo lectura): perfiles que los tienen.
SELECT perfil_clave, permiso_clave FROM public.fg_perfil_permiso WHERE permiso_clave IN ('FAREGAS_HOJAS_ADMINISTRAR', 'FAREGAS_CORRELATIVOS_REINICIAR') ORDER BY 1, 2;

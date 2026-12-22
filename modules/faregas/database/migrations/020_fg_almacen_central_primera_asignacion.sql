-- FAREGAS 020: ASIGNACION INICIAL de los permisos del almacen central, segun los permisos que cada perfil ya tiene.
--
--   Perfil con Inventario de chips (MENU_CHIPS_INVENTARIO)            recibe consultar, recibir y distribuir del almacen central de chips.
--   Perfil con Correlativos (MENU_CONFIGURACION_CORRELATIVOS)         recibe consultar, recibir y distribuir del almacen central de correlativos.
--   Tener solo Configuracion (MENU_CONFIGURACION) no entrega nada.
--
-- No depende del nombre del perfil y no hay nada que escribir: se ejecuta completo.
-- Solo agrega esos permisos. No quita ni cambia ningun otro, y no toca sedes ni usuarios.
-- Se aplica una sola vez: repetirlo no devuelve los permisos que despues se desactiven en Usuarios > Perfiles.
-- Los usuarios de los perfiles alcanzados deben volver a iniciar sesion.

-- 1. Vista previa (solo lectura): que recibe cada perfil.
SELECT p.clave, p.nombre,
       (SELECT count(*) FROM public.fg_usuario u WHERE u.perfil_id = p.clave) AS usuarios,
       CASE WHEN EXISTS (SELECT 1 FROM public.fg_perfil_permiso x WHERE x.perfil_clave = p.clave AND x.permiso_clave = 'MENU_CHIPS_INVENTARIO')
            THEN 'SI' ELSE 'no' END AS central_chips,
       CASE WHEN EXISTS (SELECT 1 FROM public.fg_perfil_permiso x WHERE x.perfil_clave = p.clave AND x.permiso_clave = 'MENU_CONFIGURACION_CORRELATIVOS')
            THEN 'SI' ELSE 'no' END AS central_correlativos
FROM public.fg_perfil p ORDER BY p.clave;

-- 2. Asignacion.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path TO public, pg_catalog;
-- Nadie edita perfiles mientras se asigna. Consultar e iniciar sesion sigue siendo posible.
LOCK TABLE public.fg_perfil_permiso IN SHARE ROW EXCLUSIVE MODE;

DO $asignar$
DECLARE
    huella_antes text;
    huella_despues text;
    detalle jsonb;
    total integer;
BEGIN
    IF (SELECT count(*) FROM public.fg_permiso WHERE activo AND clave IN (
        'FAREGAS_CHIPS_CENTRAL_VER', 'FAREGAS_CHIPS_CENTRAL_RECIBIR', 'FAREGAS_CHIPS_CENTRAL_DISTRIBUIR',
        'FAREGAS_CORRELATIVOS_CENTRAL_VER', 'FAREGAS_CORRELATIVOS_CENTRAL_RECIBIR', 'FAREGAS_CORRELATIVOS_CENTRAL_DISTRIBUIR')) <> 6 THEN
        RAISE EXCEPTION 'FG020_MIGRACION_REQUERIDA: no estan los 6 permisos. No se modifico nada.';
    END IF;
    -- La constancia vale mientras la 020 no se haya retirado despues.
    IF (SELECT evento FROM public.fg_auditoria_acceso
        WHERE evento IN ('ASIGNACION_INICIAL_ALMACEN_CENTRAL', 'REVERSION_ALMACEN_CENTRAL') ORDER BY id DESC LIMIT 1) = 'ASIGNACION_INICIAL_ALMACEN_CENTRAL' THEN
        RAISE NOTICE 'La asignacion inicial ya se hizo. No se modifico nada: los cambios se hacen en Usuarios > Perfiles.';
        RETURN;
    END IF;

    SELECT md5(COALESCE(string_agg(perfil_clave || '|' || permiso_clave, ',' ORDER BY perfil_clave, permiso_clave), '')) INTO huella_antes
    FROM public.fg_perfil_permiso WHERE permiso_clave !~ '^FAREGAS_(CHIPS|CORRELATIVOS)_CENTRAL_';

    WITH nuevos AS (
        INSERT INTO public.fg_perfil_permiso (perfil_clave, permiso_clave)
        SELECT x.perfil_clave, v.permiso
        FROM (VALUES
            ('MENU_CHIPS_INVENTARIO', 'FAREGAS_CHIPS_CENTRAL_VER'),
            ('MENU_CHIPS_INVENTARIO', 'FAREGAS_CHIPS_CENTRAL_RECIBIR'),
            ('MENU_CHIPS_INVENTARIO', 'FAREGAS_CHIPS_CENTRAL_DISTRIBUIR'),
            ('MENU_CONFIGURACION_CORRELATIVOS', 'FAREGAS_CORRELATIVOS_CENTRAL_VER'),
            ('MENU_CONFIGURACION_CORRELATIVOS', 'FAREGAS_CORRELATIVOS_CENTRAL_RECIBIR'),
            ('MENU_CONFIGURACION_CORRELATIVOS', 'FAREGAS_CORRELATIVOS_CENTRAL_DISTRIBUIR')
        ) v(acceso, permiso)
        JOIN public.fg_perfil_permiso x ON x.permiso_clave = v.acceso
        ON CONFLICT DO NOTHING RETURNING perfil_clave, permiso_clave
    ), por_perfil AS (
        SELECT perfil_clave, jsonb_agg(permiso_clave ORDER BY permiso_clave) AS permisos, count(*) AS n FROM nuevos GROUP BY perfil_clave
    ) SELECT jsonb_object_agg(perfil_clave, permisos), COALESCE(sum(n), 0)::int INTO detalle, total FROM por_perfil;

    SELECT md5(COALESCE(string_agg(perfil_clave || '|' || permiso_clave, ',' ORDER BY perfil_clave, permiso_clave), '')) INTO huella_despues
    FROM public.fg_perfil_permiso WHERE permiso_clave !~ '^FAREGAS_(CHIPS|CORRELATIVOS)_CENTRAL_';
    IF huella_antes IS DISTINCT FROM huella_despues THEN
        RAISE EXCEPTION 'FG020_OTROS_PERMISOS_CAMBIARON: no se modifico nada.';
    END IF;

    IF total = 0 THEN
        RAISE NOTICE 'Ningun perfil tiene Inventario de chips ni Correlativos, o ya tenian sus permisos. No se modifico nada.';
        RETURN;
    END IF;
    INSERT INTO public.fg_auditoria_acceso (username, evento, exitoso, mensaje, categoria, modulo, entidad, datos)
    VALUES (session_user, 'ASIGNACION_INICIAL_ALMACEN_CENTRAL', true,
        'Asignacion inicial de los permisos del almacen central segun Inventario de chips y Correlativos', 'SEGURIDAD', 'USUARIOS', 'PERFIL',
        jsonb_build_object('permisosAgregados', detalle));
    RAISE NOTICE 'Permisos agregados: % en % perfiles. Los demas permisos no cambiaron.', total, (SELECT count(*) FROM jsonb_object_keys(detalle));
END;
$asignar$;
COMMIT;

-- 3. Resultado (solo lectura).
SELECT perfil_clave, permiso_clave FROM public.fg_perfil_permiso
WHERE permiso_clave ~ '^FAREGAS_(CHIPS|CORRELATIVOS)_CENTRAL_' ORDER BY 1, 2;

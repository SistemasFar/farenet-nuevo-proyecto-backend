-- FAREGAS 021: REVERSION AUTORIZADA de UNA recepcion de chips que entro a una sede sin salir del Almacen central.
--
-- No borra ni modifica el movimiento original: agrega un movimiento REVERSION por la misma cantidad, enlazado al original, y su auditoria.
-- No se ejecuta sola. Exige, en la misma sesion y antes de este archivo, la solicitud exacta que muestra el diagnostico, el motivo y
-- quien autoriza:
--     SELECT set_config('faregas.reversion_autorizada', '<solicitud del diagnostico>', false),
--            set_config('faregas.reversion_motivo', '<motivo>', false),
--            set_config('faregas.reversion_autoriza', '<nombre de quien autoriza>', false);
-- Se detiene sin cambiar nada si la recepcion vino del central, si ya fue revertida, o si la sede ya no tiene esa cantidad pendiente
-- (parte se consolido, transfirio o vendio): ese caso se revisa a mano.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path TO public, pg_catalog;

DO $revertir$
DECLARE
    pedida text := btrim(COALESCE(current_setting('faregas.reversion_autorizada', true), ''));
    motivo_dado text := btrim(COALESCE(current_setting('faregas.reversion_motivo', true), ''));
    autoriza text := btrim(COALESCE(current_setting('faregas.reversion_autoriza', true), ''));
    original public.fg_chip_inventario_pendiente;
    antes bigint;
    nueva uuid := gen_random_uuid();
BEGIN
    IF pedida !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' OR motivo_dado = '' OR autoriza = '' THEN
        RAISE EXCEPTION 'REVERSION_NO_AUTORIZADA: falta la solicitud, el motivo o quien autoriza. No se modifico nada.';
    END IF;
    IF obj_description(to_regproc('public.fg_chip_pendiente_guardia'), 'pg_proc') IS DISTINCT FROM 'FAREGAS_CENTRAL021' THEN
        RAISE EXCEPTION 'FG021_NO_INSTALADA';
    END IF;
    PERFORM pg_advisory_xact_lock(742019, 61001);
    SELECT * INTO original FROM public.fg_chip_inventario_pendiente WHERE solicitud = pedida::uuid AND tipo = 'RECEPCION';
    IF NOT FOUND THEN RAISE EXCEPTION 'RECEPCION_NO_ENCONTRADA: no se modifico nada.'; END IF;
    IF EXISTS (SELECT 1 FROM public.fg_chip_inventario_pendiente WHERE revierte_solicitud = original.solicitud) THEN
        RAISE EXCEPTION 'RECEPCION_YA_REVERTIDA: no se modifico nada.';
    END IF;
    SELECT COALESCE(sum(CASE WHEN tipo = 'RECEPCION' OR sede_destino = original.sede_origen THEN cantidad ELSE -cantidad END), 0) INTO antes
        FROM public.fg_chip_inventario_pendiente WHERE producto_inventariable_id = original.producto_inventariable_id
            AND (sede_origen = original.sede_origen OR sede_destino = original.sede_origen);
    PERFORM set_config('faregas.reversion_autorizada', original.solicitud::text, true);
    INSERT INTO public.fg_chip_inventario_pendiente (solicitud, producto_inventariable_id, sede_origen, tipo, cantidad, usuario, revierte_solicitud, motivo)
    VALUES (nueva, original.producto_inventariable_id, original.sede_origen, 'REVERSION', original.cantidad, left(session_user, 255), original.solicitud,
        left(motivo_dado || ' (autoriza: ' || autoriza || ')', 500));
    INSERT INTO public.fg_auditoria_acceso (username, evento, exitoso, mensaje, planta_key, categoria, modulo, entidad, datos, datos_previos, datos_nuevos)
    VALUES (session_user, 'CHIP_RECEPCION_SIN_CENTRAL_REVERTIDA', true,
        format('Revirtio %s chips recibidos sin salir del Almacen central. Autoriza: %s.', original.cantidad, autoriza), original.sede_origen,
        'CONFIGURACION', 'INVENTARIO', 'fg_chip_inventario_pendiente',
        jsonb_build_object('recepcion', original.solicitud, 'reversion', nueva, 'motivo', motivo_dado, 'autoriza', autoriza,
            'usuarioOriginal', original.usuario, 'fechaOriginal', original.fecha),
        jsonb_build_object('pendientes', antes), jsonb_build_object('pendientes', antes - original.cantidad));
END;
$revertir$;

-- Constancia de lo registrado.
SELECT r.solicitud AS reversion, o.solicitud AS recepcion_original, p.nombre AS sede, o.cantidad, o.usuario AS usuario_original,
       o.fecha AS fecha_original, r.fecha AS fecha_reversion, r.motivo
FROM public.fg_chip_inventario_pendiente r
JOIN public.fg_chip_inventario_pendiente o ON o.solicitud = r.revierte_solicitud
JOIN public.fg_planta p ON p.key = o.sede_origen
WHERE r.tipo = 'REVERSION' AND o.solicitud::text = lower(btrim(current_setting('faregas.reversion_autorizada', true)));
COMMIT;

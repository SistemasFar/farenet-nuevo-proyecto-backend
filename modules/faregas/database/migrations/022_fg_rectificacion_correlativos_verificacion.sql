-- FAREGAS 022: verificacion posterior de SOLO LECTURA. No cambia nada.
-- Todas las filas deben decir OK. Despues, comparar la foto con la de la validacion previa: debe ser identica
-- si se ejecuta antes de volver a operar.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path TO public, pg_catalog;

WITH v(control, correcto) AS (VALUES
    ('migracion 022 instalada', COALESCE(obj_description(to_regclass('public.fg_correlativo_rectificacion'), 'pg_class') = 'FAREGAS_RECTIFICACION022', false)),
    ('las 4 tablas nuevas', (SELECT count(*) FROM pg_class WHERE oid IN (to_regclass('public.fg_correlativo_rectificacion'),
        to_regclass('public.fg_correlativo_rectificacion_tramo'), to_regclass('public.fg_correlativo_rectificacion_documento'),
        to_regclass('public.fg_correlativo_rectificacion_evento'))) = 4),
    ('los 4 disparadores nuevos activos', (SELECT count(*) FROM pg_trigger WHERE tgenabled = 'O' AND NOT tgisinternal AND tgname IN (
        'fg_corr_rect_guardia', 'fg_corr_rect_documento_guardia', 'fg_corr_rect_evento_inmutable', 'fg_central_guardia_rectificacion')) = 4),
    ('los disparadores anteriores activos', (SELECT count(*) FROM pg_trigger WHERE tgenabled = 'O' AND NOT tgisinternal AND tgname IN (
        'fg_central_aplicar', 'fg_central_inmutable', 'fg_central_guardia_sede', 'fg_corr_guardia_origen', 'fg_central_contraparte',
        'fg_corr_aplicar_movimiento', 'fg_corr_movimiento_inmutable', 'fg_corr_guardia')) = 8),
    ('tipos de movimiento ampliados', (SELECT count(*) FROM pg_constraint WHERE convalidated AND contype = 'c' AND conname IN ('chk_fg_corr_mov_tipo',
        'chk_fg_corr_mov_rectificacion', 'chk_fg_central_tipo', 'chk_fg_rect_central')) = 4),
    ('permiso creado', EXISTS (SELECT 1 FROM public.fg_permiso WHERE clave = 'FAREGAS_CORRELATIVOS_RECTIFICAR' AND activo)),
    ('ninguna rectificacion completada con documentos pendientes', NOT EXISTS (SELECT 1 FROM public.fg_correlativo_rectificacion r
        JOIN public.fg_correlativo_rectificacion_documento d ON d.rectificacion_id = r.id WHERE r.estado = 'COMPLETADA' AND d.estado <> 'RESUELTO')),
    ('saldo central de material igual a su Kardex', NOT EXISTS (SELECT 1 FROM public.fg_almacen_central_saldo s WHERE s.saldo <>
        (SELECT COALESCE(sum(m.entrada - m.salida), 0) FROM public.fg_almacen_central_movimiento m WHERE m.serie = s.serie AND m.recurso = s.recurso))),
    ('numeros del central iguales a su saldo', NOT EXISTS (SELECT 1 FROM public.fg_almacen_central_saldo s WHERE s.recurso = 'CORRELATIVO'
        AND s.saldo <> (SELECT COALESCE(sum(t.numero_hasta - t.numero_desde + 1), 0) FROM public.fg_almacen_central_tramo t WHERE t.serie = s.serie))),
    ('saldo de las sedes igual a su Kardex', NOT EXISTS (SELECT 1 FROM public.fg_correlativo_saldo s WHERE s.saldo <>
        (SELECT COALESCE(sum(m.entrada - m.salida), 0) FROM public.fg_correlativo_movimiento m
         WHERE m.planta_key = s.planta_key AND m.serie = s.serie AND m.recurso = s.recurso))),
    ('la aplicacion registra pero no borra rectificaciones', has_table_privilege('faregas_app_user', 'public.fg_correlativo_rectificacion', 'INSERT')
        AND NOT has_table_privilege('faregas_app_user', 'public.fg_correlativo_rectificacion', 'DELETE')
        AND NOT has_table_privilege('faregas_app_user', 'public.fg_correlativo_rectificacion_evento', 'UPDATE'))
)
SELECT control, CASE WHEN correcto THEN 'OK' ELSE 'REVISAR' END AS resultado FROM v;

-- Foto: debe coincidir con la de la validacion previa (identica consulta).
SELECT (SELECT count(*) FROM public.fg_certificado) AS certificados,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', id, numero_certificado, estado), ',' ORDER BY id), '')) FROM public.fg_certificado) AS huella_certificados,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', id, serie, numero, importe_total), ',' ORDER BY id), '')) FROM public.fg_facturacion) AS huella_facturacion,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', id, numero_chip, planta_actual_key, estado), ',' ORDER BY id), '')) FROM public.fg_chip) AS huella_chips,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', solicitud, tipo, cantidad, sede_origen, sede_destino), ',' ORDER BY solicitud), '')) FROM public.fg_chip_inventario_pendiente) AS huella_chips_pendientes,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', id, solicitud, tipo, cantidad, saldo_posterior), ',' ORDER BY id), '')) FROM public.fg_chip_almacen_central) AS huella_central_chips,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', id, solicitud, serie, recurso, tipo, entrada, salida, saldo_posterior), ',' ORDER BY id), '')) FROM public.fg_almacen_central_movimiento) AS huella_central_material,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', id, planta_key, codigo_dg, rango_inicio, rango_fin, numero_actual, estado), ',' ORDER BY id), '')) FROM public.fg_correlativo_certificado_sede) AS huella_rangos,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', planta_key, serie, recurso, saldo), ',' ORDER BY planta_key, serie, recurso), '')) FROM public.fg_correlativo_saldo) AS huella_saldos,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', id, clave, entrada, salida), ',' ORDER BY id), '')) FROM public.fg_correlativo_movimiento) AS huella_kardex,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', perfil_clave, permiso_clave), ',' ORDER BY perfil_clave, permiso_clave), '')) FROM public.fg_perfil_permiso) AS huella_permisos;
ROLLBACK;

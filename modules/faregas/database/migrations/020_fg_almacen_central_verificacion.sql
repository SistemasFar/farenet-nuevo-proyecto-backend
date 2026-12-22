-- FAREGAS 020: verificacion posterior de SOLO LECTURA. No cambia nada.
-- Todas las filas deben decir OK. Despues, comparar la "foto" con la de la validacion previa: debe ser identica
-- si se ejecuta antes de volver a operar.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path TO public, pg_catalog;

WITH v(control, correcto) AS (VALUES
    ('almacen central de chips instalado', obj_description(to_regclass('public.fg_chip_almacen_central'), 'pg_class') = 'FAREGAS_ALMACEN020'),
    ('almacen central de correlativos instalado', obj_description(to_regclass('public.fg_almacen_central_movimiento'), 'pg_class') = 'FAREGAS_ALMACEN020'),
    ('los 5 disparadores activos', (SELECT count(*) FROM pg_trigger WHERE tgenabled = 'O' AND tgname IN ('fg_chip_central_aplicar',
        'fg_chip_central_inmutable', 'fg_central_aplicar', 'fg_central_inmutable', 'fg_central_guardia_sede')) = 5),
    ('tramos sin solape', EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'excl_fg_central_tramo' AND contype = 'x')),
    ('los 6 permisos registrados y activos', (SELECT count(*) FROM public.fg_permiso WHERE activo AND clave IN (
        'FAREGAS_CHIPS_CENTRAL_VER', 'FAREGAS_CHIPS_CENTRAL_RECIBIR', 'FAREGAS_CHIPS_CENTRAL_DISTRIBUIR',
        'FAREGAS_CORRELATIVOS_CENTRAL_VER', 'FAREGAS_CORRELATIVOS_CENTRAL_RECIBIR', 'FAREGAS_CORRELATIVOS_CENTRAL_DISTRIBUIR')) = 6),
    ('saldos de chips iguales a su Kardex', NOT EXISTS (SELECT 1 FROM public.fg_chip_almacen_central_saldo s WHERE s.saldo <>
        (SELECT COALESCE(sum(CASE WHEN m.tipo = 'RECEPCION' THEN m.cantidad ELSE -m.cantidad END), 0)
         FROM public.fg_chip_almacen_central m WHERE m.producto_inventariable_id = s.producto_inventariable_id))),
    ('saldos de correlativos y materiales iguales a su Kardex', NOT EXISTS (SELECT 1 FROM public.fg_almacen_central_saldo s WHERE s.saldo <>
        (SELECT COALESCE(sum(m.entrada - m.salida), 0) FROM public.fg_almacen_central_movimiento m WHERE m.serie = s.serie AND m.recurso = s.recurso))),
    ('tramos iguales al saldo de correlativos', NOT EXISTS (SELECT 1 FROM public.fg_almacen_central_saldo s WHERE s.recurso = 'CORRELATIVO'
        AND s.saldo <> (SELECT COALESCE(sum(t.numero_hasta - t.numero_desde + 1), 0) FROM public.fg_almacen_central_tramo t WHERE t.serie = s.serie))),
    ('la aplicacion puede consultar y registrar', has_table_privilege('faregas_app_user', 'public.fg_chip_almacen_central', 'SELECT')
        AND has_table_privilege('faregas_app_user', 'public.fg_chip_almacen_central', 'INSERT')
        AND has_table_privilege('faregas_app_user', 'public.fg_almacen_central_movimiento', 'SELECT')
        AND has_table_privilege('faregas_app_user', 'public.fg_almacen_central_movimiento', 'INSERT')
        AND has_table_privilege('faregas_app_user', 'public.fg_chip_almacen_central_saldo', 'SELECT')
        AND has_table_privilege('faregas_app_user', 'public.fg_almacen_central_saldo', 'SELECT')
        AND has_table_privilege('faregas_app_user', 'public.fg_almacen_central_tramo', 'SELECT')),
    ('la aplicacion no puede alterar saldos ni borrar movimientos', NOT has_table_privilege('faregas_app_user', 'public.fg_almacen_central_saldo', 'UPDATE')
        AND NOT has_table_privilege('faregas_app_user', 'public.fg_chip_almacen_central_saldo', 'UPDATE')
        AND NOT has_table_privilege('faregas_app_user', 'public.fg_almacen_central_tramo', 'DELETE')
        AND NOT has_table_privilege('faregas_app_user', 'public.fg_almacen_central_movimiento', 'DELETE'))
)
SELECT control, CASE WHEN correcto THEN 'OK' ELSE 'REVISAR' END AS resultado FROM v;

-- Perfiles con alguno de los permisos nuevos. Recien instalada la migracion no debe devolver filas.
SELECT perfil_clave, permiso_clave FROM public.fg_perfil_permiso
WHERE permiso_clave LIKE 'FAREGAS\_CHIPS\_CENTRAL\_%' OR permiso_clave LIKE 'FAREGAS\_CORRELATIVOS\_CENTRAL\_%' ORDER BY 1, 2;

-- Foto: debe coincidir con la de la validacion previa (identica consulta).
SELECT (SELECT count(*) FROM public.fg_certificado) AS certificados,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', id, numero_certificado, estado), ',' ORDER BY id), '')) FROM public.fg_certificado) AS huella_certificados,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', id, serie, numero, importe_total), ',' ORDER BY id), '')) FROM public.fg_facturacion) AS huella_facturacion,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', id, numero_chip, planta_actual_key, estado), ',' ORDER BY id), '')) FROM public.fg_chip) AS huella_chips,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', solicitud, tipo, cantidad, sede_origen), ',' ORDER BY solicitud), '')) FROM public.fg_chip_inventario_pendiente) AS huella_chips_pendientes,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', id, planta_key, codigo_dg, rango_inicio, rango_fin, numero_actual, estado), ',' ORDER BY id), '')) FROM public.fg_correlativo_certificado_sede) AS huella_rangos,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', planta_key, serie, recurso, saldo), ',' ORDER BY planta_key, serie, recurso), '')) FROM public.fg_correlativo_saldo) AS huella_saldos,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', perfil_clave, permiso_clave), ',' ORDER BY perfil_clave, permiso_clave), '')) FROM public.fg_perfil_permiso) AS huella_permisos;
ROLLBACK;

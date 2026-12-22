-- FAREGAS 021: verificacion posterior de SOLO LECTURA. No cambia nada.
-- Todas las filas deben decir OK. Despues, comparar la foto con la de la validacion previa: debe ser identica
-- si se ejecuta antes de volver a operar.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path TO public, pg_catalog;

WITH v(control, correcto) AS (VALUES
    ('migracion 021 instalada', obj_description(to_regproc('public.fg_chip_pendiente_guardia'), 'pg_proc') = 'FAREGAS_CENTRAL021'),
    ('los 5 disparadores nuevos activos', (SELECT count(*) FROM pg_trigger WHERE tgenabled = 'O' AND NOT tgisinternal AND tgname IN (
        'fg_chip_pendiente_guardia', 'fg_chip_pendiente_inmutable', 'fg_chip_central_contraparte', 'fg_corr_guardia_origen', 'fg_central_contraparte')) = 5),
    ('los 5 disparadores de la 020 activos', (SELECT count(*) FROM pg_trigger WHERE tgenabled = 'O' AND tgname IN ('fg_chip_central_aplicar',
        'fg_chip_central_inmutable', 'fg_central_aplicar', 'fg_central_inmutable', 'fg_central_guardia_sede')) = 5),
    ('las 12 restricciones por tipo de movimiento', (SELECT count(*) FROM pg_constraint WHERE convalidated AND contype = 'c'
        AND conname ~ '^chk_fg_(chip_pendiente|chip_central|central)_') = 12),
    ('saldo central de chips igual a su Kardex', NOT EXISTS (SELECT 1 FROM public.fg_chip_almacen_central_saldo s WHERE s.saldo <>
        (SELECT COALESCE(sum(CASE WHEN m.tipo IN ('RECEPCION', 'DEVOLUCION') THEN m.cantidad ELSE -m.cantidad END), 0)
         FROM public.fg_chip_almacen_central m WHERE m.producto_inventariable_id = s.producto_inventariable_id))),
    ('saldo central de material igual a su Kardex', NOT EXISTS (SELECT 1 FROM public.fg_almacen_central_saldo s WHERE s.saldo <>
        (SELECT COALESCE(sum(m.entrada - m.salida), 0) FROM public.fg_almacen_central_movimiento m WHERE m.serie = s.serie AND m.recurso = s.recurso))),
    ('numeros del central iguales a su saldo', NOT EXISTS (SELECT 1 FROM public.fg_almacen_central_saldo s WHERE s.recurso = 'CORRELATIVO'
        AND s.saldo <> (SELECT COALESCE(sum(t.numero_hasta - t.numero_desde + 1), 0) FROM public.fg_almacen_central_tramo t WHERE t.serie = s.serie))),
    ('saldo de las sedes igual a su Kardex', NOT EXISTS (SELECT 1 FROM public.fg_correlativo_saldo s WHERE s.saldo <>
        (SELECT COALESCE(sum(m.entrada - m.salida), 0) FROM public.fg_correlativo_movimiento m
         WHERE m.planta_key = s.planta_key AND m.serie = s.serie AND m.recurso = s.recurso))),
    ('la aplicacion registra pero no modifica ni borra pendientes', has_table_privilege('faregas_app_user', 'public.fg_chip_inventario_pendiente', 'INSERT')
        AND NOT has_table_privilege('faregas_app_user', 'public.fg_chip_inventario_pendiente', 'UPDATE')
        AND NOT has_table_privilege('faregas_app_user', 'public.fg_chip_inventario_pendiente', 'DELETE'))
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

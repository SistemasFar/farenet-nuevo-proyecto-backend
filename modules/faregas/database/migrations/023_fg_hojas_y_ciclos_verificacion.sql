-- FAREGAS 023: verificacion posterior de SOLO LECTURA. No cambia nada.
-- Todas las filas deben decir OK. Despues, comparar la foto con la de la validacion previa: debe ser identica
-- si se ejecuta antes de volver a operar.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path TO public, pg_catalog;

WITH v(control, correcto) AS (VALUES
    ('migracion 023 instalada', COALESCE(obj_description(to_regclass('public.fg_correlativo_ciclo'), 'pg_class') = 'FAREGAS_CICLOS023', false)),
    ('las 10 tablas nuevas', (SELECT count(*) FROM unnest(ARRAY['fg_hoja_punto_venta', 'fg_hoja_taller', 'fg_hoja_tipo', 'fg_hoja_ingreso', 'fg_hoja_venta',
        'fg_hoja_venta_linea', 'fg_hoja', 'fg_hoja_movimiento', 'fg_correlativo_ciclo', 'fg_correlativo_reinicio']) t WHERE to_regclass('public.' || t) IS NOT NULL) = 10),
    ('disparadores nuevos activos', (SELECT count(*) FROM pg_trigger WHERE tgenabled = 'O' AND NOT tgisinternal AND tgname IN (
        'fg_hoja_movimiento_aplicar', 'fg_hoja_movimiento_inmutable', 'fg_hoja_ingreso_sede', 'fg_hoja_venta_sede', 'fg_hoja_seguir_comprobante',
        'fg_corr_reinicio_inmutable', 'fg_corr_ciclo_fijar', 'fg_corr_ciclo_guardia')) = 10),
    ('los disparadores anteriores activos', (SELECT count(*) FROM pg_trigger WHERE tgenabled = 'O' AND NOT tgisinternal AND tgname IN (
        'fg_central_aplicar', 'fg_central_inmutable', 'fg_central_guardia_sede', 'fg_corr_guardia_origen', 'fg_central_contraparte',
        'fg_corr_aplicar_movimiento', 'fg_corr_movimiento_inmutable', 'fg_corr_guardia', 'fg_cert_numero_no_reutilizable', 'fg_cert_reemplazo_guardia')) = 10),
    ('unicidad por codigo DG y ciclo', (SELECT count(*) FROM pg_constraint WHERE convalidated AND conname IN ('uk_fg_cert_numero_ciclo',
        'uk_fg_cert_reemplazo_anterior_ciclo', 'uk_fg_cert_reemplazo_nuevo_ciclo', 'excl_fg_corr_dg_ciclo_numero', 'excl_fg_corr_mixto_numero', 'excl_fg_hoja_ingreso')) = 6
        AND to_regclass('public.uk_fg_corr_inutilizado_ciclo') IS NOT NULL),
    ('cada codigo DG tiene un ciclo activo', NOT EXISTS (SELECT 1 FROM public.fg_tipo_certificado t WHERE t.codigo IS NOT NULL
        AND (SELECT count(*) FROM public.fg_correlativo_ciclo c WHERE c.serie = t.codigo AND c.estado = 'ACTIVO') <> 1)),
    ('punto de venta SURCO', EXISTS (SELECT 1 FROM public.fg_hoja_punto_venta WHERE planta_key = '98')),
    ('tipos de hoja con producto fiscal', (SELECT count(*) FROM public.fg_hoja_tipo WHERE producto_facturacion_id IS NOT NULL) = 3),
    ('permisos creados', (SELECT count(*) FROM public.fg_permiso WHERE activo AND clave IN ('FAREGAS_HOJAS_ADMINISTRAR', 'FAREGAS_CORRELATIVOS_REINICIAR')) = 2),
    ('hojas iguales a su Kardex', NOT EXISTS (SELECT 1 FROM (SELECT planta_key, tipo, sum(efecto) AS saldo FROM public.fg_hoja_movimiento GROUP BY 1, 2) k
        WHERE k.saldo <> (SELECT count(*) FROM public.fg_hoja h WHERE h.planta_key = k.planta_key AND h.tipo = k.tipo AND h.estado = 'DISPONIBLE'))),
    ('saldo central de material igual a su Kardex', NOT EXISTS (SELECT 1 FROM public.fg_almacen_central_saldo s WHERE s.saldo <>
        (SELECT COALESCE(sum(m.entrada - m.salida), 0) FROM public.fg_almacen_central_movimiento m WHERE m.serie = s.serie AND m.recurso = s.recurso))),
    ('numeros del central iguales a su saldo', NOT EXISTS (SELECT 1 FROM public.fg_almacen_central_saldo s WHERE s.recurso = 'CORRELATIVO'
        AND s.saldo <> (SELECT COALESCE(sum(t.numero_hasta - t.numero_desde + 1), 0) FROM public.fg_almacen_central_tramo t WHERE t.serie = s.serie))),
    ('saldo de las sedes igual a su Kardex', NOT EXISTS (SELECT 1 FROM public.fg_correlativo_saldo s WHERE s.saldo <>
        (SELECT COALESCE(sum(m.entrada - m.salida), 0) FROM public.fg_correlativo_movimiento m
         WHERE m.planta_key = s.planta_key AND m.serie = s.serie AND m.recurso = s.recurso))),
    ('la aplicacion registra pero no borra el Kardex de hojas ni los reinicios', has_table_privilege('faregas_app_user', 'public.fg_hoja_movimiento', 'INSERT')
        AND NOT has_table_privilege('faregas_app_user', 'public.fg_hoja_movimiento', 'DELETE')
        AND NOT has_table_privilege('faregas_app_user', 'public.fg_correlativo_reinicio', 'UPDATE')
        AND has_table_privilege('faregas_app_user', 'public.fg_certificado_numero', 'SELECT'))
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

-- FAREGAS 023: validacion previa de SOLO LECTURA. No cambia nada.
-- Ejecutar con la misma cuenta que ejecutara la migracion (la duena de las tablas fg_).
-- Continuar solo si ninguna fila dice BLOQUEA.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path TO public, pg_catalog;

WITH v(control, correcto) AS (VALUES
    ('PostgreSQL 17', current_setting('server_version_num')::int / 10000 = 17),
    ('la base es principal, no replica', NOT pg_is_in_recovery()),
    ('migracion 022 instalada', COALESCE(obj_description(to_regclass('public.fg_correlativo_rectificacion'), 'pg_class') = 'FAREGAS_RECTIFICACION022', false)),
    ('extension btree_gist', EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'btree_gist')),
    ('sede SURCO (98) registrada y activa', EXISTS (SELECT 1 FROM public.fg_planta WHERE key = '98' AND nombre ILIKE '%SURCO%' AND activo)),
    ('codigos DG 22, 39 y 41 registrados', (SELECT count(DISTINCT codigo) FROM public.fg_tipo_certificado WHERE codigo IN ('22', '39', '41')) = 3),
    ('esta cuenta es duena de las tablas que cambian', (SELECT count(*) FROM pg_class c WHERE c.oid IN (
        to_regclass('public.fg_almacen_central_movimiento'), to_regclass('public.fg_correlativo_movimiento'), to_regclass('public.fg_certificado'),
        to_regclass('public.fg_certificado_reemplazo'), to_regclass('public.fg_correlativo_certificado_sede'), to_regclass('public.fg_facturacion'),
        to_regclass('public.fg_certificado_numero')) AND pg_has_role(current_user, c.relowner, 'MEMBER')) = 7),
    ('esta cuenta puede crear objetos', has_schema_privilege(current_user, 'public', 'CREATE')),
    ('nombres nuevos libres o ya instalados', (to_regclass('public.fg_correlativo_ciclo') IS NULL AND to_regclass('public.fg_hoja') IS NULL
            AND to_regclass('public.fg_hoja_ingreso') IS NULL AND to_regclass('public.fg_hoja_venta') IS NULL)
        OR obj_description(to_regclass('public.fg_correlativo_ciclo'), 'pg_class') = 'FAREGAS_CICLOS023'),
    ('rol de la aplicacion presente', EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'faregas_app_user')),
    ('ninguna transaccion larga sobre el inventario', NOT EXISTS (SELECT 1 FROM pg_locks l JOIN pg_stat_activity s USING (pid)
        WHERE l.relation IN (to_regclass('public.fg_correlativo_movimiento'), to_regclass('public.fg_almacen_central_movimiento'), to_regclass('public.fg_certificado'))
          AND l.pid <> pg_backend_pid() AND s.xact_start < now() - interval '30 seconds'))
)
SELECT control, CASE WHEN correcto THEN 'OK' ELSE 'BLOQUEA' END AS resultado FROM v;

-- Foto de lo que no debe cambiar. Compararla con la misma consulta de la verificacion posterior.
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

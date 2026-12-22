-- FAREGAS 020: validacion previa de SOLO LECTURA. No cambia nada.
-- Ejecutar con la misma cuenta que ejecutara la migracion (la duena de las tablas fg_).
-- Continuar solo si ninguna fila dice BLOQUEA.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path TO public, pg_catalog;

WITH v(control, correcto) AS (VALUES
    ('PostgreSQL 17', current_setting('server_version_num')::int / 10000 = 17),
    ('la base es principal, no replica', NOT pg_is_in_recovery()),
    ('extension btree_gist presente', EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'btree_gist')),
    ('migracion 016 instalada', to_regclass('public.fg_correlativo_movimiento') IS NOT NULL AND to_regproc('public.fg_corr_movimiento_inmutable') IS NOT NULL),
    ('migracion 018 instalada', to_regclass('public.fg_chip_inventario_pendiente') IS NOT NULL),
    ('migracion 019 instalada', obj_description(to_regclass('public.fg_certificado_esquela'), 'pg_class') = 'FAREGAS_ESQUELA019'),
    ('esta cuenta es duena de fg_correlativo_certificado_sede (agrega un disparador)', EXISTS (SELECT 1 FROM pg_class c
        WHERE c.oid = to_regclass('public.fg_correlativo_certificado_sede') AND pg_has_role(current_user, c.relowner, 'MEMBER'))),
    ('esta cuenta puede enlazar sedes, productos y tipos', has_table_privilege(current_user, 'public.fg_planta', 'REFERENCES')
        AND has_table_privilege(current_user, 'public.fg_producto_inventariable', 'REFERENCES')
        AND has_table_privilege(current_user, 'public.fg_tipo_certificado', 'REFERENCES')),
    ('esta cuenta puede leer rangos y tipos', has_table_privilege(current_user, 'public.fg_correlativo_certificado_sede', 'SELECT')
        AND has_table_privilege(current_user, 'public.fg_tipo_certificado', 'SELECT')),
    ('esta cuenta puede crear objetos', has_schema_privilege(current_user, 'public', 'CREATE')),
    ('esta cuenta puede registrar permisos', has_table_privilege(current_user, 'public.fg_permiso', 'INSERT')),
    ('nombres nuevos libres o ya instalados', NOT EXISTS (SELECT 1 FROM unnest(ARRAY['fg_chip_almacen_central', 'fg_chip_almacen_central_saldo',
            'fg_almacen_central_movimiento', 'fg_almacen_central_saldo', 'fg_almacen_central_tramo']) t WHERE to_regclass('public.' || t) IS NOT NULL)
        OR (obj_description(to_regclass('public.fg_chip_almacen_central'), 'pg_class') = 'FAREGAS_ALMACEN020'
            AND obj_description(to_regclass('public.fg_almacen_central_movimiento'), 'pg_class') = 'FAREGAS_ALMACEN020')),
    ('rol de la aplicacion presente', EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'faregas_app_user')),
    ('la aplicacion puede registrar rangos (de ahi hereda sus permisos)', EXISTS (SELECT 1 FROM pg_class t
        CROSS JOIN LATERAL aclexplode(COALESCE(t.relacl, acldefault('r', t.relowner))) a JOIN pg_roles r ON r.oid = a.grantee
        WHERE t.oid = to_regclass('public.fg_correlativo_certificado_sede') AND a.privilege_type = 'INSERT' AND r.rolname = 'faregas_app_user')),
    ('ninguna transaccion larga sobre los rangos', NOT EXISTS (SELECT 1 FROM pg_locks l JOIN pg_stat_activity s USING (pid)
        WHERE l.relation = to_regclass('public.fg_correlativo_certificado_sede')
          AND l.pid <> pg_backend_pid() AND s.xact_start < now() - interval '30 seconds'))
)
SELECT control, CASE WHEN correcto THEN 'OK' ELSE 'BLOQUEA' END AS resultado FROM v;

-- Foto de lo que no debe cambiar. Compararla con la misma consulta de la verificacion posterior.
SELECT (SELECT count(*) FROM public.fg_certificado) AS certificados,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', id, numero_certificado, estado), ',' ORDER BY id), '')) FROM public.fg_certificado) AS huella_certificados,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', id, serie, numero, importe_total), ',' ORDER BY id), '')) FROM public.fg_facturacion) AS huella_facturacion,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', id, numero_chip, planta_actual_key, estado), ',' ORDER BY id), '')) FROM public.fg_chip) AS huella_chips,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', solicitud, tipo, cantidad, sede_origen), ',' ORDER BY solicitud), '')) FROM public.fg_chip_inventario_pendiente) AS huella_chips_pendientes,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', id, planta_key, codigo_dg, rango_inicio, rango_fin, numero_actual, estado), ',' ORDER BY id), '')) FROM public.fg_correlativo_certificado_sede) AS huella_rangos,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', planta_key, serie, recurso, saldo), ',' ORDER BY planta_key, serie, recurso), '')) FROM public.fg_correlativo_saldo) AS huella_saldos,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', perfil_clave, permiso_clave), ',' ORDER BY perfil_clave, permiso_clave), '')) FROM public.fg_perfil_permiso) AS huella_permisos;
ROLLBACK;

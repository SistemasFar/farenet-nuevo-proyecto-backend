-- FAREGAS 017: validacion previa de SOLO LECTURA. No cambia nada.
-- Ejecutar con la misma cuenta que ejecutara la migracion. Continuar solo si ninguna fila dice BLOQUEA.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path TO public, pg_catalog;

WITH v(control, correcto) AS (VALUES
    ('PostgreSQL 17', current_setting('server_version_num')::int / 10000 = 17),
    ('la base es principal, no replica', NOT pg_is_in_recovery()),
    ('migracion 016 instalada', obj_description(to_regclass('public.fg_correlativo_movimiento'), 'pg_class') = 'FAREGAS_KARDEX016'),
    ('tablas necesarias presentes', NOT EXISTS (SELECT 1 FROM unnest(ARRAY['fg_certificado', 'fg_certificado_gnv', 'fg_certificado_version',
        'fg_certificado_duplicado', 'fg_correlativo_certificado_sede', 'fg_correlativo_movimiento', 'fg_correlativo_reserva', 'fg_planta',
        'fg_permiso']) t WHERE to_regclass('public.' || t) IS NULL)),
    ('esta cuenta es duena de las tablas que cambian', NOT EXISTS (SELECT 1 FROM unnest(ARRAY['fg_certificado', 'fg_certificado_gnv',
        'fg_correlativo_certificado_sede', 'fg_correlativo_movimiento', 'fg_correlativo_reserva']) t
        JOIN pg_class c ON c.oid = to_regclass('public.' || t) WHERE NOT pg_has_role(current_user, c.relowner, 'MEMBER'))),
    ('esta cuenta puede enlazar versiones y duplicados', has_table_privilege(current_user, 'public.fg_certificado_version', 'REFERENCES')
        AND has_table_privilege(current_user, 'public.fg_certificado_duplicado', 'REFERENCES')
        AND has_table_privilege(current_user, 'public.fg_planta', 'REFERENCES')),
    ('esta cuenta puede crear objetos', has_schema_privilege(current_user, 'public', 'CREATE')),
    ('esta cuenta puede actualizar el texto del permiso', has_table_privilege(current_user, 'public.fg_permiso', 'UPDATE')),
    ('ninguna vista usa el numero de chip del certificado', NOT EXISTS (SELECT 1 FROM pg_depend d
        JOIN pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
        WHERE d.classid = 'pg_rewrite'::regclass AND d.refobjid = to_regclass('public.fg_certificado_gnv') AND a.attname = 'numero_chip')),
    ('nombres nuevos libres o ya instalados', to_regclass('public.fg_certificado_reemplazo') IS NULL
        OR obj_description(to_regclass('public.fg_certificado_reemplazo'), 'pg_class') = 'FAREGAS_REEMPLAZO017'),
    ('tabla de material libre o ya instalada', to_regclass('public.fg_correlativo_material_pendiente') IS NULL
        OR obj_description(to_regclass('public.fg_correlativo_material_pendiente'), 'pg_class') = 'FAREGAS_MATERIAL017'),
    ('esta cuenta puede comprobar pagos, saldos y permisos', NOT EXISTS (SELECT 1 FROM unnest(ARRAY['fg_pago', 'fg_perfil_permiso',
        'fg_correlativo_saldo', 'fg_correlativo_sede_config']) t WHERE to_regclass('public.' || t) IS NULL
            OR NOT has_table_privilege(current_user, 'public.' || t, 'SELECT'))),
    ('ninguna transaccion larga sobre certificados o rangos', NOT EXISTS (SELECT 1 FROM pg_locks l JOIN pg_stat_activity s USING (pid)
        WHERE l.relation IN (to_regclass('public.fg_certificado'), to_regclass('public.fg_correlativo_certificado_sede'),
            to_regclass('public.fg_certificado_gnv')) AND l.pid <> pg_backend_pid() AND s.xact_start < now() - interval '30 seconds'))
)
SELECT control, CASE WHEN correcto THEN 'OK' ELSE 'BLOQUEA' END AS resultado FROM v;

-- Foto de lo que no debe cambiar. Compararla con la misma consulta de la verificacion posterior.
SELECT (SELECT count(*) FROM public.fg_correlativo_certificado_sede) AS rangos,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', id, planta_key, rango_inicio, rango_fin, numero_actual, estado, codigo_dg), ','
           ORDER BY id), '')) FROM public.fg_correlativo_certificado_sede) AS huella_rangos,
       (SELECT count(*) FROM public.fg_certificado WHERE numero_certificado IS NOT NULL) AS certificados_numerados,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', id, numero_certificado, estado), ',' ORDER BY id), '')) FROM public.fg_certificado) AS huella_certificados,
       (SELECT count(*) FROM public.fg_correlativo_movimiento) AS movimientos_kardex,
       (SELECT md5(coalesce(string_agg(concat_ws('|', planta_key, serie, recurso, saldo), ',' ORDER BY planta_key, serie, recurso), '')) FROM public.fg_correlativo_saldo) AS huella_saldos,
       (SELECT md5(coalesce(string_agg(concat_ws('|', id, certificado_id, serie, estado), ',' ORDER BY id), '')) FROM public.fg_correlativo_reserva) AS huella_reservas,
       (SELECT md5(coalesce(string_agg(concat_ws('|', planta_key, modo, activaciones), ',' ORDER BY planta_key), '')) FROM public.fg_correlativo_sede_config) AS huella_sedes,
       (SELECT md5(coalesce(string_agg(concat_ws('|', id, orden_pago_id, importe, estado), ',' ORDER BY id), '')) FROM public.fg_pago) AS huella_pagos,
       (SELECT md5(coalesce(string_agg(concat_ws('|', perfil_clave, permiso_clave), ',' ORDER BY perfil_clave, permiso_clave), '')) FROM public.fg_perfil_permiso) AS huella_permisos,
       (SELECT md5(coalesce(string_agg(concat_ws('|', id, clave, entrada, salida, saldo_posterior), ',' ORDER BY id), '')) FROM public.fg_correlativo_movimiento) AS huella_movimientos,
       (SELECT count(*) FROM public.fg_correlativo_sede_config WHERE modo = 'POR_TIPO') AS sedes_activadas;
ROLLBACK;

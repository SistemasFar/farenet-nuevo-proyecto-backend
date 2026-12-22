-- FAREGAS 019: validacion previa de SOLO LECTURA. No cambia nada.
-- Ejecutar con la misma cuenta que ejecutara la migracion (la duena de las tablas fg_).
-- Continuar solo si ninguna fila dice BLOQUEA.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path TO public, pg_catalog;

WITH v(control, correcto) AS (VALUES
    ('PostgreSQL 17', current_setting('server_version_num')::int / 10000 = 17),
    ('la base es principal, no replica', NOT pg_is_in_recovery()),
    ('migracion 018 instalada', to_regclass('public.fg_chip_inventario_pendiente') IS NOT NULL),
    ('tablas necesarias presentes', NOT EXISTS (SELECT 1 FROM unnest(ARRAY['fg_certificado', 'fg_facturacion', 'fg_planta', 'fg_chip',
        'fg_solicitud_operacion', 'fg_solicitud_operacion_evento', 'fg_permiso', 'fg_perfil_permiso']) t WHERE to_regclass('public.' || t) IS NULL)),
    ('esta cuenta es duena de fg_solicitud_operacion (amplia dos CHECK)', EXISTS (SELECT 1 FROM pg_class c
        WHERE c.oid = to_regclass('public.fg_solicitud_operacion') AND pg_has_role(current_user, c.relowner, 'MEMBER'))),
    ('esta cuenta puede enlazar certificados, comprobantes, sedes, chips y solicitudes',
        has_table_privilege(current_user, 'public.fg_certificado', 'REFERENCES')
        AND has_table_privilege(current_user, 'public.fg_facturacion', 'REFERENCES')
        AND has_table_privilege(current_user, 'public.fg_planta', 'REFERENCES')
        AND has_table_privilege(current_user, 'public.fg_chip', 'REFERENCES')
        AND has_table_privilege(current_user, 'public.fg_solicitud_operacion', 'REFERENCES')),
    ('esta cuenta puede crear objetos', has_schema_privilege(current_user, 'public', 'CREATE')),
    ('esta cuenta puede registrar permisos', has_table_privilege(current_user, 'public.fg_permiso', 'INSERT')),
    ('restriccion ck_fg_solicitud_tipo conocida (antes de 019 o ya ampliada)', (SELECT md5(pg_get_constraintdef(oid)) FROM pg_constraint
        WHERE conrelid = 'public.fg_solicitud_operacion'::regclass AND conname = 'ck_fg_solicitud_tipo')
        IN ('4caf86c3fa9598d80e3cb2da3776b382', 'ac285802f54d3549466dd680526a033b', 'cdbb68b11fb6c4ccd70e076ed2bb68a0')),
    ('restriccion ck_fg_solicitud_documentos conocida (antes de 019 o ya ampliada)', (SELECT md5(pg_get_constraintdef(oid)) FROM pg_constraint
        WHERE conrelid = 'public.fg_solicitud_operacion'::regclass AND conname = 'ck_fg_solicitud_documentos')
        IN ('c1a6d97f1771a32f6da07ddb3bc10113', '41cfb1254f033590e2153ee2cd5608ee', '8779323a4b397c812493175944209f5c')),
    ('nombres nuevos libres o ya instalados', (to_regclass('public.fg_certificado_esquela') IS NULL
            OR obj_description(to_regclass('public.fg_certificado_esquela'), 'pg_class') = 'FAREGAS_ESQUELA019')
        AND (to_regclass('public.fg_certificado_esquela_documento') IS NULL
            OR obj_description(to_regclass('public.fg_certificado_esquela_documento'), 'pg_class') = 'FAREGAS_ESQUELA019')),
    ('rol de la aplicacion presente', EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'faregas_app_user')),
    ('ninguna transaccion larga sobre solicitudes o certificados', NOT EXISTS (SELECT 1 FROM pg_locks l JOIN pg_stat_activity s USING (pid)
        WHERE l.relation IN (to_regclass('public.fg_solicitud_operacion'), to_regclass('public.fg_certificado'))
          AND l.pid <> pg_backend_pid() AND s.xact_start < now() - interval '30 seconds'))
)
SELECT control, CASE WHEN correcto THEN 'OK' ELSE 'BLOQUEA' END AS resultado FROM v;

-- Si alguna restriccion dice BLOQUEA, enviar esta salida: la definicion real es distinta de la conocida.
SELECT conname, pg_get_constraintdef(oid) AS definicion_actual FROM pg_constraint
WHERE conrelid = 'public.fg_solicitud_operacion'::regclass AND conname IN ('ck_fg_solicitud_tipo', 'ck_fg_solicitud_documentos');

-- Foto de lo que no debe cambiar. Compararla con la misma consulta de la verificacion posterior.
SELECT (SELECT count(*) FROM public.fg_certificado) AS certificados,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', id, numero_certificado, estado), ',' ORDER BY id), '')) FROM public.fg_certificado) AS huella_certificados,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', id, serie, numero, importe_total), ',' ORDER BY id), '')) FROM public.fg_facturacion) AS huella_facturacion,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', id, tipo_operacion, estado, certificado_id, facturacion_id), ',' ORDER BY id), '')) FROM public.fg_solicitud_operacion) AS huella_solicitudes,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', id, numero_chip, estado), ',' ORDER BY id), '')) FROM public.fg_chip) AS huella_chips,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', perfil_clave, permiso_clave), ',' ORDER BY perfil_clave, permiso_clave), '')) FROM public.fg_perfil_permiso) AS huella_permisos;
ROLLBACK;

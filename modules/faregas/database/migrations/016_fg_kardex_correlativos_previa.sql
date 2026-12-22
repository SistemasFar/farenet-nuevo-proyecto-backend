-- FAREGAS 016: validacion previa de SOLO LECTURA. No cambia nada.
-- Ejecutar con la misma cuenta que ejecutara la migracion. Continuar solo si ninguna fila dice BLOQUEA.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path TO public, pg_catalog;

WITH rangos AS (SELECT oid, relowner FROM pg_class WHERE oid = to_regclass('public.fg_correlativo_certificado_sede')),
v(control, correcto) AS (VALUES
    ('PostgreSQL 17', current_setting('server_version_num')::int / 10000 = 17),
    ('la base es principal, no replica', NOT pg_is_in_recovery()),
    ('tablas necesarias presentes', NOT EXISTS (SELECT 1 FROM unnest(ARRAY['fg_correlativo_certificado_sede', 'fg_tipo_certificado',
        'fg_certificado', 'fg_permiso', 'fg_perfil', 'fg_perfil_permiso', 'fg_planta', 'fg_notificacion']) t
        WHERE to_regclass('public.' || t) IS NULL)),
    ('extension btree_gist', EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'btree_gist')),
    ('esta cuenta es duena de la tabla de rangos', EXISTS (SELECT 1 FROM rangos WHERE pg_has_role(current_user, relowner, 'MEMBER'))),
    ('esta cuenta puede crear tablas', has_schema_privilege(current_user, 'public', 'CREATE')),
    ('esta cuenta puede enlazar las tablas relacionadas', NOT EXISTS (SELECT 1 FROM unnest(ARRAY['fg_tipo_certificado', 'fg_certificado',
        'fg_planta', 'fg_notificacion']) t WHERE NOT has_table_privilege(current_user, 'public.' || t, 'REFERENCES'))),
    ('esta cuenta puede registrar permisos', has_table_privilege(current_user, 'public.fg_permiso', 'INSERT')
        AND has_table_privilege(current_user, 'public.fg_perfil_permiso', 'INSERT')),
    ('claves primarias para enlazar', NOT EXISTS (SELECT 1 FROM (VALUES ('fg_tipo_certificado', 'clave'), ('fg_certificado', 'id'),
        ('fg_planta', 'key'), ('fg_notificacion', 'id'), ('fg_correlativo_certificado_sede', 'id'), ('fg_permiso', 'clave')) k(tabla, columna)
        WHERE NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
            WHERE i.indrelid = to_regclass('public.' || k.tabla) AND i.indisunique AND i.indnkeyatts = 1 AND i.indpred IS NULL
              AND a.attname = k.columna))),
    ('rangos con limites validos', NOT EXISTS (SELECT 1 FROM public.fg_correlativo_certificado_sede
        WHERE rango_fin < rango_inicio OR numero_actual < rango_inicio - 1 OR numero_actual > rango_fin)),
    ('rangos con estado reconocido', NOT EXISTS (SELECT 1 FROM public.fg_correlativo_certificado_sede
        WHERE estado IS NULL OR estado NOT IN ('ACTIVO', 'AGOTADO', 'CERRADO'))
        OR to_regclass('public.fg_correlativo_movimiento') IS NOT NULL),
    ('rangos activos sin cruces', NOT EXISTS (SELECT 1 FROM public.fg_correlativo_certificado_sede a
        JOIN public.fg_correlativo_certificado_sede b ON a.id < b.id AND a.estado = 'ACTIVO' AND b.estado = 'ACTIVO'
            AND int8range(a.rango_inicio, a.rango_fin, '[]') && int8range(b.rango_inicio, b.rango_fin, '[]'))),
    ('un solo rango activo por sede', to_regclass('public.uk_fg_corr_sede_activo') IS NOT NULL),
    ('nombres nuevos libres o ya instalados', to_regclass('public.fg_correlativo_movimiento') IS NULL
        OR obj_description(to_regclass('public.fg_correlativo_movimiento'), 'pg_class') = 'FAREGAS_KARDEX016'),
    ('DG-22, DG-41 y DG-39 presentes en el catalogo', (SELECT count(DISTINCT codigo) = 3 FROM public.fg_tipo_certificado
        WHERE codigo IN ('22', '41', '39'))),
    ('cada codigo DG pertenece a un solo tipo activo', NOT EXISTS (SELECT 1 FROM public.fg_tipo_certificado
        WHERE codigo IS NOT NULL AND COALESCE((to_jsonb(fg_tipo_certificado) ->> 'activo')::boolean, true)
        GROUP BY codigo HAVING count(*) > 1)),
    ('ninguna transaccion larga sobre los rangos', NOT EXISTS (SELECT 1 FROM pg_locks l JOIN pg_stat_activity s USING (pid)
        WHERE l.relation = (SELECT oid FROM rangos) AND l.pid <> pg_backend_pid() AND s.xact_start < now() - interval '30 seconds'))
)
SELECT control, CASE WHEN correcto THEN 'OK' ELSE 'BLOQUEA' END AS resultado FROM v;

-- Foto de lo que no debe cambiar. Guardarla y compararla con la misma consulta de la verificacion posterior.
SELECT count(*) AS rangos, COALESCE(sum(rango_fin - numero_actual) FILTER (WHERE estado = 'ACTIVO'), 0) AS numeros_disponibles,
       md5(COALESCE(string_agg(concat_ws('|', id, planta_key, rango_inicio, rango_fin, numero_actual, estado), ',' ORDER BY id), '')) AS huella_rangos,
       (SELECT count(*) FROM public.fg_certificado WHERE numero_certificado IS NOT NULL) AS certificados_numerados,
       (SELECT md5(COALESCE(string_agg(id || '|' || numero_certificado, ',' ORDER BY id), '')) FROM public.fg_certificado
           WHERE numero_certificado IS NOT NULL) AS huella_certificados
FROM public.fg_correlativo_certificado_sede;
ROLLBACK;

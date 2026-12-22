-- FAREGAS: diagnostico de SOLO LECTURA de correlativos DG y kardex.
-- Lo ejecuta Diagnosticar-KardexAws.ps1. Tambien puede abrirse en pgAdmin y ejecutarse por secciones,
-- empezando por BEGIN y la seccion "identidad". Si "base" y "usuario" no coinciden con DB_NAME y DB_USER del perfil
-- productivo autorizado de FAREGAS, o es_rds es falso, detenerse. El nombre de la base no se supone.
-- No muestra clientes, placas, observaciones ni credenciales. De los usuarios solo muestra la cuenta (username) de los
-- activos cuyo perfil tiene Series o Correlativos, con sus sedes: ni nombres, ni documentos, ni correos.

BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;

-- @seccion identidad
SELECT current_database() AS base, current_user AS usuario, current_setting('server_version') AS version,
    current_setting('transaction_read_only') AS solo_lectura, pg_is_in_recovery() AS es_replica,
    EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rds_superuser') AS es_rds,
    to_regclass('public.fg_correlativo_certificado_sede') IS NOT NULL AS tabla_rangos,
    to_regclass('public.fg_tipo_certificado') IS NOT NULL AS tabla_tipos,
    to_regclass('public.fg_certificado') IS NOT NULL AS tabla_certificados,
    (SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database() AND usename = current_user
        AND pid <> pg_backend_pid()) AS otras_sesiones_misma_cuenta;

-- @seccion tipos
SELECT clave, nombre, codigo, ancho_correlativo, activo FROM public.fg_tipo_certificado ORDER BY codigo;

-- @seccion tipos_por_sede
SELECT t.planta_key, p.nombre AS sede, p.activo AS sede_activa, p.empresa_key, tc.codigo AS dg,
    s.tipo_certificado_clave AS clave, s.modalidad, s.tipo_flujo, s.requiere_certificado,
    bool_or(s.activo AND t.activo) AS habilitado,
    array_agg(DISTINCT s.codigo || ' ' || s.nombre ORDER BY s.codigo || ' ' || s.nombre) AS servicios
FROM public.fg_tarifa t
JOIN public.fg_servicio s ON s.id = t.servicio_id
JOIN public.fg_planta p ON p.key = t.planta_key
LEFT JOIN public.fg_tipo_certificado tc ON tc.clave = s.tipo_certificado_clave
GROUP BY 1,2,3,4,5,6,7,8,9 ORDER BY 2,5,7;

-- @seccion rangos
SELECT r.id, r.planta_key, p.nombre AS sede, r.rango_inicio, r.rango_fin, r.numero_actual,
    r.cantidad, r.disponibles, r.estado, r.fecha_asignacion::date::text AS asignado,
    r.fecha_cierre::date::text AS cerrado
FROM public.fg_correlativo_certificado_sede r
LEFT JOIN public.fg_planta p ON p.key = r.planta_key
ORDER BY p.nombre, r.rango_inicio;

-- @seccion rangos_evidencia_dg
WITH cert AS (
    SELECT c.id, c.planta_key, c.estado, c.tipo_certificado_clave AS clave,
split_part(c.numero_certificado, '-', 2) AS dg,
split_part(c.numero_certificado, '-', 3)::bigint AS n, c.fecha_emision
    FROM public.fg_certificado c
    WHERE c.numero_certificado ~ '^DG-[A-Z0-9]+-[0-9]{1,15}$')
SELECT r.id AS rango_id, r.planta_key, cert.dg, count(*)::int AS certificados,
    count(*) FILTER (WHERE cert.estado = 'ANULADO')::int AS anulados,
    count(*) FILTER (WHERE cert.planta_key <> r.planta_key)::int AS de_otra_sede,
    min(cert.n) AS menor, max(cert.n) AS mayor, max(cert.fecha_emision)::text AS ultima_emision
FROM public.fg_correlativo_certificado_sede r
JOIN cert ON cert.n BETWEEN r.rango_inicio AND r.rango_fin
GROUP BY 1,2,3 ORDER BY 1,3;

-- @seccion rangos_sin_certificado
WITH cert AS (
    SELECT c.id, c.planta_key, c.estado, c.tipo_certificado_clave AS clave,
split_part(c.numero_certificado, '-', 2) AS dg,
split_part(c.numero_certificado, '-', 3)::bigint AS n, c.fecha_emision
    FROM public.fg_certificado c
    WHERE c.numero_certificado ~ '^DG-[A-Z0-9]+-[0-9]{1,15}$')
SELECT r.id AS rango_id, r.numero_actual - r.rango_inicio + 1 AS entregados,
    (SELECT count(DISTINCT cert.n)::int FROM cert
     WHERE cert.planta_key = r.planta_key AND cert.n BETWEEN r.rango_inicio AND r.numero_actual) AS con_certificado,
    (SELECT count(DISTINCT cert.n)::int FROM cert
     WHERE cert.n > r.numero_actual AND cert.n <= r.rango_fin) AS emitidos_por_delante
FROM public.fg_correlativo_certificado_sede r ORDER BY 1;

-- @seccion certificados_fuera_de_rangos
WITH cert AS (
    SELECT c.id, c.planta_key, c.estado, c.tipo_certificado_clave AS clave,
split_part(c.numero_certificado, '-', 2) AS dg,
split_part(c.numero_certificado, '-', 3)::bigint AS n, c.fecha_emision
    FROM public.fg_certificado c
    WHERE c.numero_certificado ~ '^DG-[A-Z0-9]+-[0-9]{1,15}$')
SELECT cert.planta_key, cert.dg, count(*)::int AS certificados, min(cert.n) AS menor, max(cert.n) AS mayor
FROM cert WHERE NOT EXISTS (SELECT 1 FROM public.fg_correlativo_certificado_sede r
    WHERE r.planta_key = cert.planta_key AND cert.n BETWEEN r.rango_inicio AND r.rango_fin)
GROUP BY 1,2 ORDER BY 1,2;

-- @seccion codigo_distinto_al_catalogo
WITH cert AS (
    SELECT c.id, c.planta_key, c.estado, c.tipo_certificado_clave AS clave,
split_part(c.numero_certificado, '-', 2) AS dg,
split_part(c.numero_certificado, '-', 3)::bigint AS n, c.fecha_emision
    FROM public.fg_certificado c
    WHERE c.numero_certificado ~ '^DG-[A-Z0-9]+-[0-9]{1,15}$')
SELECT cert.clave, cert.dg, t.codigo AS dg_catalogo, count(*)::int AS certificados
FROM cert JOIN public.fg_tipo_certificado t ON t.clave = cert.clave
WHERE t.codigo <> cert.dg GROUP BY 1,2,3 ORDER BY 1;

-- @seccion numeros_no_reconocidos
SELECT regexp_replace(numero_certificado, '[0-9]', '9', 'g') AS patron, count(*)::int AS certificados
FROM public.fg_certificado
WHERE numero_certificado IS NOT NULL AND numero_certificado !~ '^DG-[A-Z0-9]+-[0-9]{1,15}$'
GROUP BY 1 ORDER BY 2 DESC LIMIT 15;

-- @seccion rangos_modelo_anterior
SELECT planta_key, tipo_certificado_clave AS clave, modalidad, activo, count(*)::int AS rangos,
    min(nro_inicio) AS desde, max(nro_maximo) AS hasta, sum(nro_actual - nro_inicio + 1)::bigint AS consumidos
FROM public.fg_correlativo_certificado GROUP BY 1,2,3,4 ORDER BY 1,2,3,4;

-- @seccion hojas_stickers_inventario
SELECT pi.codigo, pi.nombre, pi.activo, m.planta_key, m.tipo_movimiento, m.sentido, sum(m.cantidad) AS cantidad
FROM public.fg_producto_inventariable pi
LEFT JOIN public.fg_inventario_cantidad_movimiento m ON m.producto_inventariable_id = pi.id
WHERE upper(pi.nombre || ' ' || pi.codigo) ~ '(HOJA|STICKER|OBLEA|CALCOMAN)'
GROUP BY 1,2,3,4,5,6 ORDER BY 1,4,5;

-- @seccion perfiles_campanita
SELECT f.clave, (SELECT count(*)::int FROM public.fg_usuario u WHERE u.perfil_id = f.clave AND u.estado) AS usuarios_activos,
    (SELECT array_agg(pp.permiso_clave ORDER BY 1) FROM public.fg_perfil_permiso pp
     WHERE pp.perfil_clave = f.clave AND (pp.permiso_clave ~ '(CORRELATIV|SERIES|NOTIFICACION|SEDES)')) AS permisos,
    (SELECT array_agg(q.planta_key ORDER BY 1) FROM public.fg_perfil_planta q WHERE q.perfil_clave = f.clave) AS sedes
FROM public.fg_perfil f WHERE f.clave IN ('SUPERVISOR', 'SISTEMAS') OR EXISTS (SELECT 1 FROM public.fg_perfil_permiso x
    WHERE x.perfil_clave = f.clave AND x.permiso_clave ~ '(CORRELATIV|SERIES)') ORDER BY 1;

-- @seccion accesos_resumen
-- "Entra hoy" aplica la regla actual del repositorio: cualquiera de los tres permisos. Compararla con reglas_publicadas.
-- Con la actualizacion solo contara la casilla de cada submodulo.
WITH acceso AS (
    SELECT f.clave, f.nombre,
        bool_or(x.permiso_clave = 'MENU_CONFIGURACION_CORRELATIVOS') AS correlativos,
        bool_or(x.permiso_clave = 'MENU_FACTURACION_SERIES') AS series,
        bool_or(x.permiso_clave = 'CONFIGURACION_SERIES') AS antiguo,
        bool_or(x.permiso_clave = 'FAREGAS_ACCESO_GLOBAL_SEDES') AS todas_las_sedes
    FROM public.fg_perfil f JOIN public.fg_perfil_permiso x ON x.perfil_clave = f.clave
    JOIN public.fg_permiso p ON p.clave = x.permiso_clave AND p.activo
    GROUP BY f.clave, f.nombre
    HAVING bool_or(x.permiso_clave IN ('MENU_CONFIGURACION_CORRELATIVOS', 'MENU_FACTURACION_SERIES', 'CONFIGURACION_SERIES'))
)
SELECT
    COALESCE(array_agg(clave ORDER BY clave) FILTER (WHERE series AND NOT correlativos), '{}') AS series_sin_correlativos,
    COALESCE(array_agg(clave ORDER BY clave) FILTER (WHERE series AND correlativos), '{}') AS series_y_correlativos,
    COALESCE(array_agg(clave ORDER BY clave) FILTER (WHERE correlativos AND NOT series), '{}') AS correlativos_sin_series,
    COALESCE(array_agg(clave ORDER BY clave) FILTER (WHERE antiguo AND NOT series AND NOT correlativos), '{}') AS solo_permiso_antiguo,
    COALESCE(array_agg(clave ORDER BY clave) FILTER (WHERE NOT correlativos), '{}') AS perderian_correlativos,
    COALESCE(array_agg(clave ORDER BY clave) FILTER (WHERE NOT series), '{}') AS perderian_api_series
FROM acceso;

-- @seccion accesos_por_perfil
WITH acceso AS (
    SELECT f.clave, f.nombre,
        bool_or(x.permiso_clave = 'MENU_CONFIGURACION_CORRELATIVOS') AS correlativos,
        bool_or(x.permiso_clave = 'MENU_FACTURACION_SERIES') AS series,
        bool_or(x.permiso_clave = 'CONFIGURACION_SERIES') AS antiguo,
        bool_or(x.permiso_clave = 'FAREGAS_ACCESO_GLOBAL_SEDES') AS todas_las_sedes
    FROM public.fg_perfil f JOIN public.fg_perfil_permiso x ON x.perfil_clave = f.clave
    JOIN public.fg_permiso p ON p.clave = x.permiso_clave AND p.activo
    GROUP BY f.clave, f.nombre
    HAVING bool_or(x.permiso_clave IN ('MENU_CONFIGURACION_CORRELATIVOS', 'MENU_FACTURACION_SERIES', 'CONFIGURACION_SERIES'))
)
SELECT a.clave AS perfil, a.nombre, a.correlativos AS casilla_correlativos, a.series AS casilla_series, a.antiguo AS permiso_antiguo,
    TRUE AS entra_hoy_a_correlativos, a.correlativos AS entrara_a_correlativos, NOT a.correlativos AS perderia_correlativos,
    a.todas_las_sedes,
    (SELECT array_agg(pl.key || ' ' || pl.nombre ORDER BY pl.nombre) FROM public.fg_perfil_planta q JOIN public.fg_planta pl ON pl.key = q.planta_key
     WHERE q.perfil_clave = a.clave) AS sedes_del_perfil,
    (SELECT count(*)::int FROM public.fg_usuario u WHERE u.perfil_id = a.clave AND u.estado) AS usuarios_activos,
    (SELECT json_agg(json_build_object('usuario', u.username, 'sedes', CASE WHEN a.todas_las_sedes THEN '["TODAS"]'::json ELSE
        (SELECT COALESCE(json_agg(pl.nombre ORDER BY pl.nombre), '[]'::json) FROM public.fg_usuario_planta up
         JOIN public.fg_perfil_planta q ON q.planta_key = up.plantas_key AND q.perfil_clave = a.clave
         JOIN public.fg_planta pl ON pl.key = up.plantas_key AND pl.activo
         WHERE up.usuario_username = u.username) END) ORDER BY u.username)
     FROM public.fg_usuario u WHERE u.perfil_id = a.clave AND u.estado) AS usuarios
FROM acceso a ORDER BY a.correlativos, a.clave;

-- @seccion permisos_en_catalogo
SELECT clave, nombre, modulo, activo FROM public.fg_permiso
WHERE clave IN ('MENU_CONFIGURACION', 'MENU_CONFIGURACION_CORRELATIVOS', 'MENU_FACTURACION', 'MENU_FACTURACION_SERIES', 'CONFIGURACION_SERIES',
    'FAREGAS_ACCESO_GLOBAL_SEDES') OR clave LIKE '%CORRELATIV%' ORDER BY clave;

-- @seccion restricciones
SELECT conname AS nombre, pg_get_constraintdef(oid) AS definicion FROM pg_constraint
WHERE conrelid = 'public.fg_correlativo_certificado_sede'::regclass ORDER BY 1;

-- @seccion indices
SELECT indexname AS nombre, indexdef AS definicion FROM pg_indexes
WHERE schemaname = 'public' AND tablename = 'fg_correlativo_certificado_sede' ORDER BY 1;

-- @seccion disparadores
SELECT tgname AS nombre FROM pg_trigger
WHERE tgrelid = 'public.fg_correlativo_certificado_sede'::regclass AND NOT tgisinternal ORDER BY 1;

-- @seccion unicidad_numero
SELECT conname AS nombre, pg_get_constraintdef(oid) AS definicion FROM pg_constraint
WHERE conrelid = 'public.fg_certificado'::regclass AND contype = 'u' ORDER BY 1;

-- @seccion preparacion_sql
SELECT current_setting('server_version') AS version,
    pg_has_role(current_user, c.relowner, 'USAGE') AS aplicacion_es_duena,
    has_schema_privilege('public', 'CREATE') AS puede_crear,
    EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'btree_gist') AS btree_gist
FROM pg_class c WHERE c.oid = 'public.fg_correlativo_certificado_sede'::regclass;

-- @seccion dg_38
SELECT (SELECT count(*)::int FROM public.fg_tipo_certificado WHERE btrim(codigo) = '38') AS en_catalogo,
    (SELECT count(*)::int FROM public.fg_certificado WHERE numero_certificado LIKE 'DG-38-%') AS certificados;

-- @seccion saldo_por_sede
SELECT r.planta_key, p.nombre AS sede, r.estado, count(*)::int AS rangos, sum(r.disponibles)::bigint AS sin_consumir
FROM public.fg_correlativo_certificado_sede r LEFT JOIN public.fg_planta p ON p.key = r.planta_key
GROUP BY 1,2,3 ORDER BY 2,3;

-- @seccion mismo_numero_con_distinto_ancho
WITH cert AS (
    SELECT c.id, c.planta_key, c.estado, c.tipo_certificado_clave AS clave,
split_part(c.numero_certificado, '-', 2) AS dg,
split_part(c.numero_certificado, '-', 3)::bigint AS n, c.fecha_emision
    FROM public.fg_certificado c
    WHERE c.numero_certificado ~ '^DG-[A-Z0-9]+-[0-9]{1,15}$')
SELECT cert.dg, count(*)::int AS numeros_repetidos FROM
    (SELECT dg, n FROM cert GROUP BY dg, n HAVING count(*) > 1) cert GROUP BY 1 ORDER BY 1;

-- @seccion borradores_en_curso
SELECT c.planta_key, c.tipo_certificado_clave AS clave, COALESCE(f.estado, 'SIN_COMPROBANTE') AS comprobante,
    EXISTS (SELECT 1 FROM public.fg_orden_pago o JOIN public.fg_pago g ON g.orden_pago_id = o.id
        WHERE o.certificado_id = c.id AND g.estado = 'CAN') AS cobrado,
    c.fecha_creacion < CURRENT_TIMESTAMP - INTERVAL '24 hours' AS vencido, count(*)::int AS borradores
FROM public.fg_certificado c LEFT JOIN public.fg_facturacion f ON f.certificado_id = c.id
WHERE c.estado = 'BORRADOR' GROUP BY 1,2,3,4,5 ORDER BY 1,2,3;

-- @seccion disparadores_relacionados
SELECT tgrelid::regclass::text AS tabla, tgname AS nombre FROM pg_trigger
WHERE NOT tgisinternal AND tgrelid IN (SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname IN ('fg_tipo_certificado','fg_servicio','fg_tarifa','fg_planta','fg_certificado','fg_correlativo_certificado','fg_correlativo_certificado_sede','fg_facturacion','fg_facturacion_intento','fg_orden_pago','fg_pago','fg_pago_confirmacion_solicitud','fg_notificacion','fg_notificacion_destinatario','fg_perfil_permiso','fg_permiso','fg_usuario_planta','fg_perfil_planta')) ORDER BY 1,2;

-- @seccion permisos_tablas
SELECT c.relname AS tabla, pg_has_role(current_user, c.relowner, 'USAGE') AS duena,
    concat_ws(',', CASE WHEN has_table_privilege(c.oid,'SELECT') THEN 'SELECT' END, CASE WHEN has_table_privilege(c.oid,'INSERT') THEN 'INSERT' END,
        CASE WHEN has_table_privilege(c.oid,'UPDATE') THEN 'UPDATE' END, CASE WHEN has_table_privilege(c.oid,'DELETE') THEN 'DELETE' END,
        CASE WHEN has_table_privilege(c.oid,'REFERENCES') THEN 'REFERENCES' END, CASE WHEN has_table_privilege(c.oid,'TRIGGER') THEN 'TRIGGER' END) AS permisos
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname IN ('fg_tipo_certificado','fg_servicio','fg_tarifa','fg_planta','fg_certificado','fg_correlativo_certificado','fg_correlativo_certificado_sede','fg_facturacion','fg_facturacion_intento','fg_orden_pago','fg_pago','fg_pago_confirmacion_solicitud','fg_notificacion','fg_notificacion_destinatario','fg_perfil_permiso','fg_permiso','fg_usuario_planta','fg_perfil_planta') ORDER BY 1;

-- @seccion esquema_columnas
SELECT table_name AS tabla, string_agg(column_name || ':' || udt_name || COALESCE('(' || character_maximum_length || ')', '')
    || CASE is_nullable WHEN 'NO' THEN '!' ELSE '' END, ' ' ORDER BY column_name) AS columnas
FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('fg_tipo_certificado','fg_servicio','fg_tarifa','fg_planta','fg_certificado','fg_correlativo_certificado','fg_correlativo_certificado_sede','fg_facturacion','fg_facturacion_intento','fg_orden_pago','fg_pago','fg_pago_confirmacion_solicitud','fg_notificacion','fg_notificacion_destinatario','fg_perfil_permiso','fg_permiso','fg_usuario_planta','fg_perfil_planta') GROUP BY 1 ORDER BY 1;

-- @seccion nombres_reservados
SELECT c.relname AS objeto FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname ~ '^fg_correlativo_(saldo|reserva|movimiento|numero_inutilizado)' ORDER BY 1;

-- @fin
ROLLBACK;

-- FAREGAS 016: verificacion de solo lectura. No cambia nada. Cada fila debe decir OK.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path TO public, pg_catalog;

WITH v(control, correcto) AS (VALUES
    ('tablas del kardex', (SELECT count(*) = 7 FROM pg_tables WHERE schemaname = 'public' AND tablename IN (
        'fg_correlativo_tipo_config', 'fg_correlativo_sede_config', 'fg_correlativo_saldo', 'fg_correlativo_movimiento',
        'fg_correlativo_numero_inutilizado', 'fg_correlativo_reserva', 'fg_correlativo_alerta'))),
    ('restricciones de rangos', (SELECT count(*) = 7 FROM pg_constraint WHERE conrelid = 'public.fg_correlativo_certificado_sede'::regclass
        AND convalidated AND conname IN ('chk_corr_sede_cantidad_minima', 'chk_corr_sede_estado_serie', 'chk_corr_sede_tipo_completo',
        'chk_corr_sede_recepcion', 'chk_corr_sede_fisicos', 'chk_corr_sede_anulado', 'excl_fg_corr_serie_numero'))),
    ('limite de 50 retirado', NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.fg_correlativo_certificado_sede'::regclass
        AND conname IN ('chk_corr_sede_cantidad', 'chk_corr_sede_estado', 'excl_fg_corr_sede_rango'))),
    ('un solo rango mixto activo por sede', to_regclass('public.uk_fg_corr_sede_activo') IS NOT NULL),
    ('disparadores activos', (SELECT count(*) = 3 FROM pg_trigger WHERE tgenabled = 'O' AND tgname IN (
        'fg_corr_guardia', 'fg_corr_aplicar_movimiento', 'fg_corr_movimiento_inmutable'))),
    ('permisos creados', (SELECT count(*) = 6 FROM public.fg_permiso WHERE clave IN ('FAREGAS_NOTIFICACION_CORRELATIVOS_RECIBIR',
        'FAREGAS_CORRELATIVOS_AJUSTAR', 'FAREGAS_CORRELATIVOS_COMPENSAR', 'FAREGAS_CORRELATIVOS_CERRAR',
        'FAREGAS_CORRELATIVOS_ACTIVAR', 'FAREGAS_CORRELATIVOS_CONFIGURAR'))),
    ('algun perfil recibe los avisos', EXISTS (SELECT 1 FROM public.fg_perfil_permiso
        WHERE permiso_clave = 'FAREGAS_NOTIFICACION_CORRELATIVOS_RECIBIR')),
    ('la aplicacion no puede alterar el kardex', NOT EXISTS (SELECT 1 FROM pg_class t CROSS JOIN LATERAL aclexplode(t.relacl) a
        WHERE t.oid = 'public.fg_correlativo_movimiento'::regclass AND a.grantee <> t.relowner
          AND a.privilege_type IN ('UPDATE', 'DELETE', 'TRUNCATE'))),
    ('las cuentas que escriben rangos pueden escribir el kardex', NOT EXISTS (
        SELECT 1 FROM pg_class t CROSS JOIN LATERAL aclexplode(COALESCE(t.relacl, acldefault('r', t.relowner))) a
        WHERE t.oid = 'public.fg_correlativo_certificado_sede'::regclass AND a.privilege_type = 'INSERT' AND a.grantee <> 0
          AND NOT (has_table_privilege(a.grantee, 'public.fg_correlativo_movimiento', 'SELECT, INSERT')
              AND has_table_privilege(a.grantee, 'public.fg_correlativo_reserva', 'INSERT')
              AND has_table_privilege(a.grantee, 'public.fg_correlativo_reserva', 'UPDATE')
              AND has_table_privilege(a.grantee, 'public.fg_correlativo_alerta', 'UPDATE')
              AND has_column_privilege(a.grantee, 'public.fg_correlativo_saldo', 'nivel_alertado', 'UPDATE')))),
    ('saldos iguales a la suma de movimientos', NOT EXISTS (SELECT 1 FROM public.fg_correlativo_saldo s
        WHERE s.saldo <> (SELECT COALESCE(SUM(m.entrada - m.salida), 0) FROM public.fg_correlativo_movimiento m
            WHERE m.planta_key = s.planta_key AND m.serie = s.serie AND m.recurso = s.recurso))),
    ('ningun numero entregado dos veces', NOT EXISTS (SELECT 1 FROM public.fg_correlativo_movimiento
        WHERE tipo = 'CONSUMO' AND recurso = 'CORRELATIVO' GROUP BY serie, numero_desde HAVING count(*) > 1))
)
SELECT control, CASE WHEN correcto THEN 'OK' ELSE 'REVISAR' END AS resultado FROM v;

-- Foto de lo que no debe cambiar. Debe ser identica a la de la validacion previa.
SELECT count(*) AS rangos, COALESCE(sum(rango_fin - numero_actual) FILTER (WHERE estado = 'ACTIVO'), 0) AS numeros_disponibles,
       md5(COALESCE(string_agg(concat_ws('|', id, planta_key, rango_inicio, rango_fin, numero_actual, estado), ',' ORDER BY id), '')) AS huella_rangos,
       (SELECT count(*) FROM public.fg_certificado WHERE numero_certificado IS NOT NULL) AS certificados_numerados,
       (SELECT md5(COALESCE(string_agg(id || '|' || numero_certificado, ',' ORDER BY id), '')) FROM public.fg_certificado
           WHERE numero_certificado IS NOT NULL) AS huella_certificados
FROM public.fg_correlativo_certificado_sede;

-- Estado por sede. Recien instalada, todas figuran como HISTORICO y emiten igual que antes.
SELECT p.nombre AS sede, COALESCE(c.modo, 'HISTORICO') AS modo,
       count(*) FILTER (WHERE r.codigo_dg IS NULL AND r.estado = 'ACTIVO') AS mixto_activo,
       COALESCE(sum(r.rango_fin - r.numero_actual) FILTER (WHERE r.codigo_dg IS NULL AND r.estado = 'ACTIVO'), 0) AS numeros_mixtos,
       count(*) FILTER (WHERE r.codigo_dg IS NOT NULL AND r.estado = 'VIGENTE') AS rangos_por_tipo
FROM public.fg_correlativo_certificado_sede r JOIN public.fg_planta p ON p.key = r.planta_key
LEFT JOIN public.fg_correlativo_sede_config c ON c.planta_key = r.planta_key
GROUP BY p.nombre, c.modo ORDER BY p.nombre;

-- Que perfil entra a Correlativos, que puede hacer y quien recibe avisos. Se cambia en Usuarios > Perfiles.
-- Solo "si" entra a Correlativos con el codigo nuevo. "solo por Series" y "solo permiso antiguo" entran hoy y dejaran de
-- entrar si no se les marca Correlativos. Este SQL no asigna nada.
SELECT p.clave AS perfil, p.nombre,
       CASE WHEN bool_or(x.permiso_clave = 'MENU_CONFIGURACION_CORRELATIVOS') THEN 'si'
            WHEN bool_or(x.permiso_clave = 'CONFIGURACION_SERIES') THEN 'solo permiso antiguo'
            WHEN bool_or(x.permiso_clave = 'MENU_FACTURACION_SERIES') THEN 'solo por Series' ELSE 'no' END AS correlativos,
       COALESCE(bool_or(x.permiso_clave = 'FAREGAS_NOTIFICACION_CORRELATIVOS_RECIBIR'), false) AS recibe_avisos,
       string_agg(replace(x.permiso_clave, 'FAREGAS_CORRELATIVOS_', ''), ', ' ORDER BY x.permiso_clave)
           FILTER (WHERE x.permiso_clave LIKE 'FAREGAS\_CORRELATIVOS\_%') AS operaciones_sensibles
FROM public.fg_perfil p LEFT JOIN public.fg_perfil_permiso x ON x.perfil_clave = p.clave
GROUP BY p.clave, p.nombre ORDER BY p.clave;
ROLLBACK;

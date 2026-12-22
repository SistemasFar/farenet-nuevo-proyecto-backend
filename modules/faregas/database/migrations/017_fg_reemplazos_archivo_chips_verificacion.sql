-- FAREGAS 017: verificacion de SOLO LECTURA. No cambia nada. Cada fila debe decir OK.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path TO public, pg_catalog;

WITH v(control, correcto) AS (VALUES
    ('tabla de reemplazos', obj_description(to_regclass('public.fg_certificado_reemplazo'), 'pg_class') = 'FAREGAS_REEMPLAZO017'),
    ('tabla de material por conciliar', obj_description(to_regclass('public.fg_correlativo_material_pendiente'), 'pg_class') = 'FAREGAS_MATERIAL017'),
    ('vista de numeros', to_regclass('public.fg_certificado_numero') IS NOT NULL),
    ('columnas nuevas', (SELECT count(*) = 5 FROM information_schema.columns WHERE table_schema = 'public' AND (table_name, column_name) IN (
        ('fg_correlativo_certificado_sede', 'archivado_en'), ('fg_correlativo_certificado_sede', 'archivado_por'),
        ('fg_correlativo_certificado_sede', 'archivado_motivo'), ('fg_correlativo_movimiento', 'reemplazo_id'),
        ('fg_correlativo_reserva', 'duplicado_id')))),
    ('disparadores activos', (SELECT count(*) = 3 FROM pg_trigger WHERE tgenabled = 'O'
        AND tgname IN ('fg_cert_reemplazo_guardia', 'fg_cert_numero_no_reutilizable', 'fg_corr_material_guardia'))),
    ('una reserva por emision y una por duplicado', to_regclass('public.uk_fg_corr_reserva_emision') IS NOT NULL
        AND to_regclass('public.uk_fg_corr_reserva_duplicado') IS NOT NULL AND to_regclass('public.uk_fg_corr_reserva_certificado') IS NULL),
    ('chips de hasta 120 caracteres en el certificado', (SELECT character_maximum_length >= 120 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'fg_certificado_gnv' AND column_name = 'numero_chip')),
    ('la aplicacion no puede alterar los reemplazos ni borrar el material pendiente', NOT EXISTS (
        SELECT 1 FROM pg_class t CROSS JOIN LATERAL aclexplode(t.relacl) a
        WHERE t.oid IN (to_regclass('public.fg_certificado_reemplazo'), to_regclass('public.fg_correlativo_material_pendiente')) AND a.grantee <> t.relowner
          AND a.privilege_type IN ('UPDATE', 'DELETE', 'TRUNCATE'))),
    ('las cuentas que escriben rangos pueden registrar reemplazos', NOT EXISTS (
        SELECT 1 FROM pg_class t CROSS JOIN LATERAL aclexplode(COALESCE(t.relacl, acldefault('r', t.relowner))) a
        WHERE t.oid = 'public.fg_correlativo_certificado_sede'::regclass AND a.privilege_type = 'INSERT' AND a.grantee <> 0
          AND NOT (has_table_privilege(a.grantee, 'public.fg_certificado_reemplazo', 'SELECT')
              AND has_table_privilege(a.grantee, 'public.fg_certificado_reemplazo', 'INSERT')
              AND has_table_privilege(a.grantee, 'public.fg_certificado_numero', 'SELECT')
              AND has_table_privilege(a.grantee, 'public.fg_correlativo_material_pendiente', 'SELECT')
              AND has_table_privilege(a.grantee, 'public.fg_correlativo_material_pendiente', 'INSERT')
              AND has_column_privilege(a.grantee, 'public.fg_correlativo_material_pendiente', 'conciliado_en', 'UPDATE')))),
    ('cada numero reemplazado tiene sucesor', NOT EXISTS (SELECT 1 FROM public.fg_certificado_reemplazo r
        JOIN public.fg_certificado c ON c.id = r.certificado_id
        WHERE r.numero_nuevo IS DISTINCT FROM COALESCE((SELECT s.numero_anterior FROM public.fg_certificado_reemplazo s
            WHERE s.certificado_id = r.certificado_id AND s.orden = r.orden + 1), c.numero_certificado)))
)
SELECT control, CASE WHEN correcto THEN 'OK' ELSE 'REVISAR' END AS resultado FROM v;

-- Foto de lo que no debe cambiar. Recien instalada debe ser identica a la de la validacion previa.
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

-- De donde toma cada sede el numero al rectificar o duplicar: de su DG si esta activada, de su rango mixto si no.
SELECT p.nombre AS sede, COALESCE(c.modo, 'HISTORICO') AS modo,
       COALESCE((SELECT string_agg('DG-' || s.serie || ': ' || s.saldo, ', ' ORDER BY s.serie) FROM public.fg_correlativo_saldo s
           WHERE s.planta_key = p.key AND s.recurso = 'CORRELATIVO' AND s.serie <> 'MIXTO'), '-') AS saldo_por_tipo,
       (SELECT r.rango_fin - r.numero_actual FROM public.fg_correlativo_certificado_sede r
           WHERE r.planta_key = p.key AND r.codigo_dg IS NULL AND r.estado = 'ACTIVO')::int AS saldo_mixto
FROM public.fg_planta p LEFT JOIN public.fg_correlativo_sede_config c ON c.planta_key = p.key
WHERE EXISTS (SELECT 1 FROM public.fg_correlativo_certificado_sede r WHERE r.planta_key = p.key) ORDER BY p.nombre;
ROLLBACK;

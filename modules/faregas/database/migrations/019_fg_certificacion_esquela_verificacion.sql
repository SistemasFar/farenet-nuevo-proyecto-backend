-- FAREGAS 019: verificacion posterior de SOLO LECTURA. No cambia nada.
-- Todas las filas deben decir OK. Despues, comparar la "foto" con la de la validacion previa:
-- certificados, comprobantes, solicitudes, chips y permisos asignados deben ser identicos.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path TO public, pg_catalog;

WITH v(control, correcto) AS (VALUES
    ('tabla de relacion instalada', obj_description(to_regclass('public.fg_certificado_esquela'), 'pg_class') = 'FAREGAS_ESQUELA019'),
    ('tabla de documentos instalada', obj_description(to_regclass('public.fg_certificado_esquela_documento'), 'pg_class') = 'FAREGAS_ESQUELA019'),
    ('un solo reemplazo activo por origen', EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public'
        AND indexname = 'uq_fg_certificado_esquela_origen_activa' AND indexdef LIKE '%UNIQUE%' AND indexdef LIKE '%BORRADOR%')),
    ('un solo documento vigente por esquela', EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public'
        AND indexname = 'uq_fg_certificado_esquela_documento_vigente' AND indexdef LIKE '%UNIQUE%')),
    ('documento limitado a pdf/doc/docx y 10 MB', EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.fg_certificado_esquela_documento'::regclass
        AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%10485760%')),
    ('ck_fg_solicitud_tipo ampliada', (SELECT md5(pg_get_constraintdef(oid)) FROM pg_constraint
        WHERE conrelid = 'public.fg_solicitud_operacion'::regclass AND conname = 'ck_fg_solicitud_tipo') = 'cdbb68b11fb6c4ccd70e076ed2bb68a0'),
    ('ck_fg_solicitud_documentos ampliada', (SELECT md5(pg_get_constraintdef(oid)) FROM pg_constraint
        WHERE conrelid = 'public.fg_solicitud_operacion'::regclass AND conname = 'ck_fg_solicitud_documentos') = '8779323a4b397c812493175944209f5c'),
    ('definiciones anteriores guardadas para la reversion', (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.fg_solicitud_operacion'::regclass
        AND conname IN ('ck_fg_solicitud_tipo', 'ck_fg_solicitud_documentos') AND obj_description(oid, 'pg_constraint') LIKE 'FG019_PREVIA CHECK %') = 2),
    ('los 4 permisos registrados y activos', (SELECT count(*) FROM public.fg_permiso WHERE activo AND clave IN ('FAREGAS_ESQUELA_REGISTRAR',
        'FAREGAS_ESQUELA_EMITIR', 'FAREGAS_ESQUELA_DOCUMENTOS', 'FAREGAS_ESQUELA_HISTORIAL')) = 4),
    ('ningun perfil recibio automaticamente un permiso de esquela', NOT EXISTS (SELECT 1 FROM public.fg_perfil_permiso
        WHERE permiso_clave LIKE 'FAREGAS\_ESQUELA\_%')
        OR EXISTS (SELECT 1 FROM public.fg_certificado_esquela)),
    ('la aplicacion puede leer y escribir las tablas nuevas', NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'faregas_app_user')
        OR (has_table_privilege('faregas_app_user', 'public.fg_certificado_esquela', 'SELECT,INSERT,UPDATE')
            AND has_table_privilege('faregas_app_user', 'public.fg_certificado_esquela_documento', 'SELECT,INSERT,UPDATE')
            AND has_sequence_privilege('faregas_app_user', 'public.fg_certificado_esquela_id_seq', 'USAGE')
            AND has_sequence_privilege('faregas_app_user', 'public.fg_certificado_esquela_documento_id_seq', 'USAGE'))),
    ('la aplicacion no puede borrar evidencias', NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'faregas_app_user')
        OR NOT has_table_privilege('faregas_app_user', 'public.fg_certificado_esquela_documento', 'DELETE'))
)
SELECT control, CASE WHEN correcto THEN 'OK' ELSE 'REVISAR' END AS resultado FROM v;

-- Foto: debe coincidir con la de la validacion previa (identica consulta).
SELECT (SELECT count(*) FROM public.fg_certificado) AS certificados,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', id, numero_certificado, estado), ',' ORDER BY id), '')) FROM public.fg_certificado) AS huella_certificados,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', id, serie, numero, importe_total), ',' ORDER BY id), '')) FROM public.fg_facturacion) AS huella_facturacion,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', id, tipo_operacion, estado, certificado_id, facturacion_id), ',' ORDER BY id), '')) FROM public.fg_solicitud_operacion) AS huella_solicitudes,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', id, numero_chip, estado), ',' ORDER BY id), '')) FROM public.fg_chip) AS huella_chips,
       (SELECT md5(COALESCE(string_agg(concat_ws('|', perfil_clave, permiso_clave), ',' ORDER BY perfil_clave, permiso_clave), '')) FROM public.fg_perfil_permiso) AS huella_permisos;
ROLLBACK;

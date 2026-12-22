BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '8s';
SET LOCAL lock_timeout = '2s';

SELECT current_database() AS base, current_user AS rol,
       current_setting('server_version') AS version_real,
       current_setting('server_version_num')::int AS version_num,
       current_setting('transaction_read_only') AS solo_lectura,
       (SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid = pg_backend_pid()) AS tls;

SELECT c.relname AS tabla, x.conname, pg_get_constraintdef(x.oid) AS definicion
FROM pg_catalog.pg_constraint x JOIN pg_catalog.pg_class c ON c.oid=x.conrelid
WHERE x.conrelid='public.fg_certificado_version'::regclass
   OR (x.conrelid='public.fg_certificado_glp_componente'::regclass AND x.contype IN ('c','u'))
ORDER BY 1,2;

SELECT indexname, indexdef FROM pg_catalog.pg_indexes
WHERE schemaname='public' AND tablename='fg_certificado_version'
ORDER BY indexname;

-- Ejecutar con el rol efectivo de la aplicación para que estos permisos sean representativos.
SELECT r.tabla, has_table_privilege(current_user, c.oid, 'SELECT') AS permite_select,
       has_table_privilege(current_user, c.oid, 'INSERT') AS permite_insert,
       has_table_privilege(current_user, c.oid, 'UPDATE') AS permite_update,
       has_table_privilege(current_user, c.oid, 'DELETE') AS permite_delete,
       c.relrowsecurity AS rls,
       CASE WHEN s.secuencia IS NOT NULL
            THEN has_sequence_privilege(current_user, s.secuencia, 'USAGE')
       END AS permite_secuencia
FROM (VALUES ('fg_certificado'), ('fg_certificado_version'), ('fg_certificado_vehiculo'),
      ('fg_certificado_titular'), ('fg_certificado_glp'), ('fg_certificado_glp_componente'),
      ('fg_certificado_glp_verificacion'), ('fg_auditoria_acceso')) AS r(tabla)
JOIN pg_catalog.pg_class c ON c.oid=to_regclass('public.'||r.tabla)
LEFT JOIN LATERAL (
  SELECT CASE WHEN a.attname = 'id' THEN pg_get_serial_sequence('public.'||r.tabla, 'id') END AS secuencia
  FROM pg_catalog.pg_attribute a WHERE a.attrelid=c.oid AND a.attname='id' AND NOT a.attisdropped
) s ON true ORDER BY r.tabla;

SELECT c.relname AS tabla, t.tgname AS trigger, t.tgenabled AS habilitacion,
       p.oid::regprocedure AS funcion, p.prosecdef AS security_definer
FROM pg_catalog.pg_trigger t
JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
JOIN pg_catalog.pg_proc p ON p.oid=t.tgfoid
WHERE n.nspname='public' AND NOT t.tgisinternal AND c.relname IN
 ('fg_certificado','fg_certificado_version','fg_certificado_vehiculo','fg_certificado_titular',
  'fg_certificado_glp','fg_certificado_glp_componente','fg_certificado_glp_verificacion','fg_auditoria_acceso')
ORDER BY 1,2;

SELECT c.id, p.nombre AS sede, p.empresa_key, c.tipo_certificado_clave, c.estado,
       c.numero_certificado, c.fecha_emision, c.fecha_modificacion, c.usuario_modificacion,
       g.vigencia_hasta, ve.combustible, ve.numero_ruedas
FROM public.fg_certificado c
LEFT JOIN public.fg_planta p ON p.key=c.planta_key
LEFT JOIN public.fg_certificado_glp g ON g.certificado_id=c.id
LEFT JOIN public.fg_certificado_vehiculo ve ON ve.certificado_id=c.id
WHERE c.numero_certificado='DG-41-000514';

SELECT v.id AS version_id, v.numero_version, v.estado_version, v.es_vigente,
       v.fecha_emision_original, v.fecha_version, v.fecha_aplicacion_oficial,
       v.usuario_creacion, v.motivo, v.solicitud_id, v.metadatos->>'flujo' AS flujo,
       v.enlace_pdf_original, v.enlace_pdf_version,
       (SELECT jsonb_agg(d->>'campo') FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(v.diferencias)='array' THEN v.diferencias ELSE '[]'::jsonb END
        ) AS d) AS campos_rectificados
FROM public.fg_certificado_version v JOIN public.fg_certificado c ON c.id=v.certificado_id
WHERE c.numero_certificado='DG-41-000514' ORDER BY v.numero_version;

SELECT s.id, s.estado, s.version, s.fecha_solicitud, s.fecha_ejecucion,
       s.usuario_solicitante, s.usuario_ejecucion, e.tipo_evento, e.fecha_evento
FROM public.fg_solicitud_operacion s
JOIN public.fg_certificado c ON c.id=s.certificado_id
LEFT JOIN public.fg_solicitud_operacion_evento e ON e.solicitud_id=s.id
WHERE c.numero_certificado='DG-41-000514' AND s.tipo_operacion='RECTIFICAR_CERTIFICADO'
ORDER BY s.id,e.fecha_evento;

SELECT a.fecha_evento, a.evento, a.resultado, a.exitoso, a.correlacion_id
FROM public.fg_auditoria_acceso a
WHERE a.correlacion_id='3d5a32ea-4050-4f7d-9303-015d2909c46f'
   OR (a.numero_certificado='DG-41-000514' AND a.evento LIKE 'RECTIFICACION%')
ORDER BY a.fecha_evento DESC LIMIT 30;

SELECT x.orden, x.componente, x.marca, x.modelo, x.capacidad_litros,
       x.mes_fabricacion, x.anio_fabricacion, x.numero_serie
FROM public.fg_certificado_glp_componente x JOIN public.fg_certificado c ON c.id=x.certificado_id
WHERE c.numero_certificado='DG-41-000514' ORDER BY x.orden;

SELECT f.id, f.tipo_comprobante, f.serie, f.numero, f.estado, f.importe_total,
       nullif(f.enlace_pdf,'') IS NOT NULL AS tiene_pdf_fiscal,
       nullif(f.enlace_xml,'') IS NOT NULL AS tiene_xml_fiscal
FROM public.fg_facturacion f JOIN public.fg_certificado c ON c.id=f.certificado_id
WHERE c.numero_certificado='DG-41-000514' ORDER BY f.id;

SELECT o.id AS orden_id, o.estado, o.importe_total, o.importe_pagado, o.saldo_pendiente,
       p.id AS pago_id, p.estado AS estado_pago, p.importe AS importe_pago, p.fechacreacion
FROM public.fg_orden_pago o JOIN public.fg_certificado c ON c.id=o.certificado_id
LEFT JOIN public.fg_pago p ON p.orden_pago_id=o.id
WHERE c.numero_certificado='DG-41-000514' ORDER BY o.id,p.id;

WITH cert AS (
    SELECT id, fecha_emision FROM public.fg_certificado WHERE numero_certificado='DG-41-000514'
), versiones AS (
    SELECT v.* FROM public.fg_certificado_version v JOIN cert c ON c.id=v.certificado_id
), vigente AS (
    SELECT * FROM versiones WHERE es_vigente
)
SELECT
    (SELECT count(*) FROM cert) AS certificados_encontrados,
    (SELECT count(*) FROM versiones) AS versiones,
    (SELECT count(*) FROM versiones WHERE numero_version=1) AS originales_por_numero,
    (SELECT count(*) FROM vigente) AS vigentes,
    (SELECT count(*) FROM versiones v JOIN cert c ON c.id=v.certificado_id
       WHERE v.fecha_emision_original IS DISTINCT FROM c.fecha_emision) AS fechas_originales_distintas,
    (SELECT count(*) FROM versiones WHERE numero_version>1
       AND (nullif(enlace_pdf_version,'') IS NULL OR nullif(enlace_pdf_original,'') IS NULL)) AS rectificadas_sin_enlaces,
    (SELECT bool_and(v.snapshot_datos#>>'{vehiculo,combustible}' IS NOT DISTINCT FROM ve.combustible
        AND v.snapshot_datos#>>'{vehiculo,numero_ruedas}' IS NOT DISTINCT FROM ve.numero_ruedas
        AND left(v.snapshot_datos#>>'{especifico,vigencia_hasta}',10) IS NOT DISTINCT FROM g.vigencia_hasta::text)
     FROM vigente v JOIN public.fg_certificado_glp g ON g.certificado_id=v.certificado_id
     JOIN public.fg_certificado_vehiculo ve ON ve.certificado_id=v.certificado_id) AS campos_coinciden_con_vigente,
    (SELECT bool_and((
       SELECT COALESCE(jsonb_agg(jsonb_build_array(x.orden,x.componente,x.marca,x.modelo,
         x.capacidad_litros,x.mes_fabricacion,x.anio_fabricacion,x.numero_serie) ORDER BY x.orden),'[]'::jsonb)
       FROM public.fg_certificado_glp_componente x WHERE x.certificado_id=v.certificado_id
     ) = (
       SELECT COALESCE(jsonb_agg(jsonb_build_array(x.orden,x.componente,x.marca,x.modelo,
         x.capacidad_litros,x.mes_fabricacion,x.anio_fabricacion,x.numero_serie) ORDER BY x.orden),'[]'::jsonb)
       FROM jsonb_to_recordset(CASE WHEN jsonb_typeof(v.snapshot_datos->'componentes')='array'
         THEN v.snapshot_datos->'componentes' ELSE '[]'::jsonb END)
       AS x(orden int,componente text,marca text,modelo text,capacidad_litros numeric,
         mes_fabricacion int,anio_fabricacion int,numero_serie text)
     )) FROM vigente v) AS componentes_coinciden_con_vigente;
ROLLBACK;

-- Ejecutar con el rol efectivo de FAREGAS desde su conexión autorizada.
-- Inventario de sólo lectura. Las dependencias dinámicas requieren revisión del DBA.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '5s';

SELECT current_database() AS base, current_user AS rol_efectivo,
       current_setting('transaction_read_only') AS solo_lectura,
       EXISTS (SELECT 1 FROM pg_stat_ssl WHERE pid = pg_backend_pid() AND ssl) AS tls;

-- Empresa emisora, sede y clave de credencial. No se leen secretos ni clientes.
SELECT e.key AS empresa, e.ruc, p.key AS sede, p.nombre AS nombre_sede,
       f.credencial_clave, f.activo AS facturador_activo
FROM public.fg_empresa e
JOIN public.fg_planta p ON p.empresa_key = e.key AND p.activo
LEFT JOIN public.fg_empresa_facturador f
  ON f.empresa_key = e.key AND f.proveedor = 'NUBEFACT' AND f.entorno = 'DEMO'
WHERE current_database() = 'inspeccion' AND e.activo AND e.ruc = '20521536463'
ORDER BY e.key, p.key;

-- V2 exige una única serie válida por tipo y emisor. Las colisiones
-- se comprueban también contra las series de otros entornos del emisor.
WITH emisor AS (
    SELECT key FROM public.fg_empresa WHERE activo AND ruc = '20521536463'
), tipos(tipo) AS (
    VALUES ('FACTURA'), ('BOLETA'), ('NOTA_CREDITO_FACTURA'), ('NOTA_CREDITO_BOLETA')
), inventario AS (
    SELECT s.*, COALESCE(s.empresa_key, p.empresa_key) AS emisor_key, p.activo AS sede_activa
    FROM public.fg_serie_comprobante s
    JOIN public.fg_planta p ON p.key = s.planta_key
)
SELECT e.key AS empresa, t.tipo, s.id, s.planta_key, s.serie, s.ultimo_numero,
       CASE WHEN s.id IS NOT NULL THEN s.ultimo_numero + 1 END AS siguiente_candidato,
       EXISTS (
           SELECT 1 FROM public.fg_facturacion f
           WHERE f.numero = s.ultimo_numero + 1
             AND (f.serie_comprobante_id = s.id OR
                  (f.serie = s.serie AND f.empresa_key = e.key AND f.entorno_facturador = 'DEMO'))
       ) AS candidato_reservado_localmente,
       COUNT(s.id) OVER (PARTITION BY e.key, t.tipo) AS series_predeterminadas,
       s.autogenerada,
       (UPPER(BTRIM(s.serie)) ~
           CASE WHEN t.tipo IN ('FACTURA','NOTA_CREDITO_FACTURA') THEN '^F[A-Z0-9]{3}$' ELSE '^B[A-Z0-9]{3}$' END
       ) AS formato_valido,
       EXISTS (
           SELECT 1 FROM inventario otra
           WHERE otra.id <> s.id AND otra.emisor_key = s.emisor_key
             AND UPPER(BTRIM(otra.serie)) = UPPER(BTRIM(s.serie))
             AND otra.entorno_emision IS DISTINCT FROM 'DEMO'
       ) AS cruce_con_otro_entorno
FROM emisor e CROSS JOIN tipos t
LEFT JOIN inventario s ON s.emisor_key = e.key AND s.tipo_comprobante = t.tipo
  AND s.entorno_emision = 'DEMO' AND s.proveedor_emision = 'NUBEFACT'
  AND s.es_predeterminada AND s.activo AND s.sede_activa
WHERE current_database() = 'inspeccion'
ORDER BY e.key, t.tipo, s.id;

-- Los rangos de certificado del flujo actual se asignan por sede. Una fila
-- en este inventario no demuestra que el rango esté reservado para pruebas.
SELECT r.planta_key, r.id, r.estado, r.numero_actual
FROM public.fg_correlativo_certificado_sede r
JOIN public.fg_planta p ON p.key = r.planta_key
JOIN public.fg_empresa e ON e.key = p.empresa_key
WHERE current_database() = 'inspeccion' AND e.ruc = '20521536463'
ORDER BY r.planta_key, r.id;

-- Sustituir 0 por el ID de un borrador de prueba ya existente. No se crea
-- ningún borrador y no se consulta información de cliente, placa ni pagos.
WITH borrador AS (
    SELECT c.id, c.planta_key, c.estado, c.numero_certificado, t.clave AS tipo,
           t.codigo AS prefijo,
           CASE WHEN t.clave = 'CONFORMIDAD' THEN 'UNICA' ELSE s.modalidad END AS modalidad,
           CASE WHEN UPPER(BTRIM(s.tipo_flujo)) = 'TALLER_INSPECCION'
                THEN GREATEST(7, COALESCE(t.ancho_correlativo, 0))
                ELSE t.ancho_correlativo END AS ancho
    FROM public.fg_certificado c
    JOIN public.fg_planta p ON p.key = c.planta_key
    JOIN public.fg_empresa e ON e.key = p.empresa_key
    JOIN public.fg_tipo_certificado t ON t.clave = c.tipo_certificado_clave
    LEFT JOIN public.fg_tarifa ta ON ta.codigo = c.tarifa_codigo AND ta.planta_key = c.planta_key
    LEFT JOIN public.fg_servicio s ON s.id = ta.servicio_id
    WHERE current_database() = 'inspeccion' AND e.ruc = '20521536463' AND c.id = 0
), candidato AS (
    SELECT b.*,
           CASE WHEN sede.id IS NOT NULL THEN 'SEDE'
                WHEN inventario.existe THEN 'SIN_RANGO_DE_SEDE_UTILIZABLE'
                WHEN legacy.total = 1 AND legacy.numero IS NOT NULL THEN 'LEGACY'
                WHEN legacy.total > 1 THEN 'LEGACY_AMBIGUO'
                ELSE 'SIN_RANGO_LEGACY_UTILIZABLE' END AS origen,
           CASE WHEN sede.id IS NOT NULL THEN sede.id
                WHEN NOT inventario.existe AND legacy.total = 1 AND legacy.numero IS NOT NULL THEN legacy.id END AS rango_id,
           CASE WHEN sede.id IS NOT NULL THEN sede.numero
                WHEN NOT inventario.existe AND legacy.total = 1 THEN legacy.numero END AS numero
    FROM borrador b
    CROSS JOIN LATERAL (
        SELECT EXISTS (SELECT 1 FROM public.fg_correlativo_certificado_sede r
                       WHERE r.planta_key = b.planta_key) AS existe
    ) inventario
    LEFT JOIN LATERAL (
        SELECT r.id, r.numero_actual + 1 AS numero
        FROM public.fg_correlativo_certificado_sede r
        WHERE r.planta_key = b.planta_key AND r.estado = 'ACTIVO'
          AND r.fecha_asignacion <= CURRENT_TIMESTAMP AND r.numero_actual < r.rango_fin
        ORDER BY r.fecha_asignacion, r.rango_inicio
        LIMIT 1
    ) sede ON TRUE
    CROSS JOIN LATERAL (
        SELECT COUNT(*) AS total, MIN(r.id) AS id,
               MIN(r.nro_actual + 1) FILTER (WHERE r.nro_actual < r.nro_maximo) AS numero
        FROM public.fg_correlativo_certificado r
        WHERE r.planta_key = b.planta_key AND r.tipo_certificado_clave = b.tipo
          AND r.modalidad = b.modalidad AND r.activo
    ) legacy
)
SELECT id AS borrador_id, planta_key, estado, numero_certificado AS numero_ya_asignado,
       CASE WHEN estado <> 'BORRADOR' THEN 'NO_ES_BORRADOR'
            WHEN NULLIF(numero_certificado, '') IS NOT NULL THEN 'YA_TIENE_NUMERO'
            ELSE origen END AS estado_calculo,
       CASE WHEN estado = 'BORRADOR' AND NULLIF(numero_certificado, '') IS NULL THEN rango_id END AS rango_id,
       CASE WHEN estado = 'BORRADOR' AND NULLIF(numero_certificado, '') IS NULL
                 AND numero IS NOT NULL AND ancho > 0 AND BTRIM(prefijo) <> ''
            THEN 'DG-' || BTRIM(prefijo) || '-' || LPAD(numero::text, GREATEST(ancho, LENGTH(numero::text)), '0')
       END AS siguiente_certificado_oficial_foto
FROM candidato;

-- Repetir el mismo ID en los dos lugares marcados. Una fila en BORRADOR,
-- sin número fiscal y con orden pagada es una condición previa, no una
-- certificación de que los datos o el rango estén reservados para pruebas.
SELECT c.id AS borrador_id, c.estado AS estado_certificado,
       f.estado AS estado_facturacion, f.tipo_comprobante, f.importe_total,
       f.condicion_pago, f.entorno_facturador,
       (f.serie IS NOT NULL OR f.numero IS NOT NULL OR f.codigo_hash IS NOT NULL) AS tiene_reserva_o_emision,
       o.estado AS estado_orden, o.saldo_pendiente
FROM public.fg_certificado c
LEFT JOIN public.fg_facturacion f ON f.certificado_id = c.id
LEFT JOIN public.fg_orden_pago o ON o.certificado_id = c.id
WHERE current_database() = 'inspeccion' AND c.id = 0;

-- Ejecutar como el rol usado por el backend. Revisar también el propietario
-- y la cadena de membresías si el rol puede cambiar de identidad.
SELECT rolname, rolsuper, rolcreaterole, rolcreatedb, rolbypassrls
FROM pg_roles
WHERE current_database() = 'inspeccion'
  AND (rolname = current_user OR pg_has_role(current_user, oid, 'MEMBER'))
ORDER BY rolname;

-- Los resultados exigen revisión. Una tabla con permiso de escritura no
-- queda aislada por el hecho de que el código de aplicación use tablas fg_*.
SELECT n.nspname AS esquema, c.relname AS objeto,
       has_table_privilege(c.oid, 'INSERT')
           OR has_any_column_privilege(c.oid, 'INSERT') AS puede_insertar,
       has_table_privilege(c.oid, 'UPDATE')
           OR has_any_column_privilege(c.oid, 'UPDATE') AS puede_actualizar,
       has_table_privilege(c.oid, 'DELETE') AS puede_eliminar,
       has_table_privilege(c.oid, 'TRUNCATE') AS puede_truncar
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE current_database() = 'inspeccion'
  AND c.relkind IN ('r', 'p', 'v', 'f')
  AND n.nspname NOT IN ('pg_catalog', 'information_schema')
  AND n.nspname NOT LIKE 'pg_toast%'
  AND NOT (n.nspname = 'public' AND starts_with(c.relname, 'fg_'))
  AND (has_table_privilege(c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE')
       OR has_any_column_privilege(c.oid, 'INSERT,UPDATE'))
ORDER BY 1, 2;

SELECT n.nspname AS esquema, c.relname AS secuencia,
       CASE WHEN c.relkind = 'S' THEN has_sequence_privilege(c.oid, 'USAGE') ELSE FALSE END AS puede_avanzar,
       CASE WHEN c.relkind = 'S' THEN has_sequence_privilege(c.oid, 'UPDATE') ELSE FALSE END AS puede_cambiar
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE current_database() = 'inspeccion' AND c.relkind = 'S'
  AND NOT (n.nspname = 'public' AND starts_with(c.relname, 'fg_'))
  AND CASE WHEN c.relkind = 'S' THEN has_sequence_privilege(c.oid, 'USAGE,UPDATE') ELSE FALSE END
ORDER BY 1, 2;

-- Rutinas privilegiadas ejecutables. La revisión debe seguir funciones
-- llamadas por triggers y SQL dinámico aunque no estén aquí enumeradas.
SELECT n.nspname AS esquema, p.oid::regprocedure AS rutina, p.proowner::regrole AS propietario,
       md5(pg_get_functiondef(p.oid)) AS huella
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE current_database() = 'inspeccion' AND p.prosecdef AND p.prokind IN ('f','p')
  AND n.nspname NOT IN ('pg_catalog','information_schema')
  AND has_function_privilege(p.oid, 'EXECUTE')
ORDER BY 1, 2;

-- Triggers de usuario y rutina asociada. La huella permite comprobar el mismo
-- cuerpo revisado sin exponerlo. Contempla particiones fg_* de cualquier esquema.
SELECT n.nspname AS esquema, c.relname AS objeto, t.tgname AS trigger,
       t.tgenabled AS modo, pn.nspname AS esquema_rutina, p.proname AS rutina,
       p.prosecdef AS security_definer, md5(pg_get_functiondef(p.oid)) AS huella_rutina
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_proc p ON p.oid = t.tgfoid
JOIN pg_namespace pn ON pn.oid = p.pronamespace
WHERE current_database() = 'inspeccion' AND starts_with(c.relname, 'fg_') AND NOT t.tgisinternal
ORDER BY 1, 2, 3;

-- FK cruzadas en ambas direcciones, incluidas cascadas SET NULL/DEFAULT.
SELECT k.conname, k.conrelid::regclass AS origen, k.confrelid::regclass AS destino,
       pg_get_constraintdef(k.oid) AS definicion
FROM pg_constraint k
JOIN pg_class origen ON origen.oid = k.conrelid
JOIN pg_class destino ON destino.oid = k.confrelid
WHERE current_database() = 'inspeccion' AND k.contype = 'f'
  AND starts_with(origen.relname, 'fg_') <> starts_with(destino.relname, 'fg_')
ORDER BY 2, 3, 1;

-- Secuencias por DEFAULT y OWNED BY/IDENTITY. Ninguna llamada a nextval.
WITH secuencias AS (
    SELECT a.adrelid AS tabla, a.adnum AS columna, s.oid AS secuencia
    FROM pg_attrdef a
    JOIN pg_depend d ON d.classid = 'pg_attrdef'::regclass AND d.objid = a.oid
      AND d.refclassid = 'pg_class'::regclass
    JOIN pg_class s ON s.oid = d.refobjid AND s.relkind = 'S'
    UNION
    SELECT d.refobjid, d.refobjsubid, s.oid
    FROM pg_class s
    JOIN pg_depend d ON d.classid = 'pg_class'::regclass AND d.objid = s.oid
      AND d.refclassid = 'pg_class'::regclass AND d.deptype IN ('a', 'i')
    WHERE s.relkind = 'S'
)
SELECT v.tabla::regclass AS tabla, a.attname AS columna, v.secuencia::regclass AS secuencia,
       starts_with(s.relname, 'fg_') AS prefijo_faregas
FROM secuencias v
JOIN pg_class c ON c.oid = v.tabla
JOIN pg_class s ON s.oid = v.secuencia
JOIN pg_attribute a ON a.attrelid = v.tabla AND a.attnum = v.columna
WHERE current_database() = 'inspeccion'
  AND (starts_with(c.relname, 'fg_') OR starts_with(s.relname, 'fg_'))
ORDER BY 1, 2, 3;

-- Reglas de reescritura y particiones que pueden redirigir una escritura.
SELECT c.oid::regclass AS objeto, r.rulename,
       md5(pg_get_ruledef(r.oid)) AS huella_regla
FROM pg_rewrite r JOIN pg_class c ON c.oid = r.ev_class
WHERE current_database() = 'inspeccion' AND starts_with(c.relname, 'fg_')
ORDER BY 1, 2;

SELECT i.inhparent::regclass AS padre, i.inhrelid::regclass AS hijo
FROM pg_inherits i
JOIN pg_class p ON p.oid = i.inhparent
JOIN pg_class c ON c.oid = i.inhrelid
WHERE current_database() = 'inspeccion'
  AND (starts_with(p.relname, 'fg_') OR starts_with(c.relname, 'fg_'))
ORDER BY 1, 2;

-- Esquema V2 y estado de facturación sin exponer definiciones.
SELECT COUNT(*) FILTER (WHERE a.attname IN (
           'empresa_key', 'proveedor_emision', 'entorno_emision', 'confirmada_produccion',
           'numero_inicial_confirmado', 'sistema_origen', 'fecha_corte'
       )) AS columnas_serie_v2,
       EXISTS (
           SELECT 1 FROM pg_constraint pc
           WHERE pc.conrelid = 'public.fg_facturacion'::regclass
             AND pc.contype = 'c' AND pg_get_constraintdef(pc.oid) LIKE '%PENDIENTE_SUNAT%'
       ) AS admite_pendiente_sunat
FROM pg_attribute a
WHERE current_database() = 'inspeccion'
  AND a.attrelid = 'public.fg_serie_comprobante'::regclass AND a.attnum > 0 AND NOT a.attisdropped;

-- Una tabla externa con prefijo fg_ puede delegar trabajo fuera de la base.
SELECT n.nspname AS esquema, c.relname AS objeto
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE current_database() = 'inspeccion' AND starts_with(c.relname, 'fg_') AND c.relkind = 'f'
ORDER BY 1, 2;

ROLLBACK;

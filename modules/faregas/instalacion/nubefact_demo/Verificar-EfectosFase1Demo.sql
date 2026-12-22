-- Ejecutar con el rol efectivo de FAREGAS. Sólo revisión de catálogo.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = pg_catalog;
SET LOCAL statement_timeout = '5s';
SET LOCAL lock_timeout = '2s';

SELECT current_database() AS base, current_user AS rol,
       current_setting('transaction_read_only') AS solo_lectura,
       EXISTS (SELECT 1 FROM pg_stat_ssl WHERE pid = pg_backend_pid() AND ssl) AS tls;

WITH RECURSIVE
escrituras(nombre) AS (
    VALUES ('fg_serie_comprobante'), ('fg_facturacion'), ('fg_facturacion_cuota'),
           ('fg_facturacion_intento'), ('fg_certificado'), ('fg_certificado_glp'),
           ('fg_correlativo_certificado_sede'), ('fg_orden_pago'), ('fg_pago'),
           ('fg_descuentocomprobante'), ('fg_chip'), ('fg_certificado_chip'), ('fg_chip_movimiento')
),
aristas(origen,destino) AS (
    SELECT inhparent, inhrelid FROM pg_inherits
    UNION
    SELECT confrelid, conrelid FROM pg_constraint
    WHERE contype = 'f' AND (confupdtype IN ('c','n','d') OR confdeltype IN ('c','n','d'))
),
alcance(oid) AS (
    SELECT to_regclass('public.' || nombre)::oid FROM escrituras
    UNION
    SELECT a.destino FROM aristas a JOIN alcance r ON r.oid = a.origen
)
SELECT 'RELACION_O_REGLA' AS clase, c.oid::regclass::text AS objeto,
       COALESCE(r.rulename, '') AS dependencia,
       CASE WHEN r.oid IS NULL THEN c.relkind::text ELSE md5(pg_get_ruledef(r.oid)) END AS evidencia,
       (n.nspname = 'public' AND starts_with(c.relname, 'fg_') AND c.relkind IN ('r','p')
          AND NOT c.relrowsecurity AND r.oid IS NULL) AS objeto_basico_acotado
FROM alcance a
JOIN pg_class c ON c.oid = a.oid
JOIN pg_namespace n ON n.oid = c.relnamespace
LEFT JOIN pg_rewrite r ON r.ev_class = c.oid
WHERE current_database() = 'inspeccion'

UNION ALL
SELECT 'TRIGGER', t.tgrelid::regclass::text, t.tgname,
       p.oid::regprocedure::text || ' | MD5:' || md5(replace(p.prosrc, chr(13)||chr(10), chr(10))),
       (NOT p.prosecdef) AS sin_privilegio_elevado
FROM alcance a
JOIN pg_trigger t ON t.tgrelid = a.oid AND NOT t.tgisinternal AND t.tgenabled <> 'D'
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE current_database() = 'inspeccion'

UNION ALL
SELECT 'CASCADA_O_PARTICION', a.origen::regclass::text, a.destino::regclass::text, NULL, NULL
FROM aristas a JOIN alcance r ON r.oid = a.origen
WHERE current_database() = 'inspeccion'
ORDER BY 1, 2, 3;

-- Secuencias alcanzables por los DEFAULT/IDENTITY de las tablas de escritura.
-- La captura anterior contiene las referencias inversas para revisar
-- si otra relación comparte cada secuencia. No se invoca nextval.
SELECT DISTINCT c.oid::regclass AS tabla, a.attname AS columna,
       pg_get_serial_sequence(c.oid::regclass::text, a.attname) AS secuencia
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
WHERE current_database() = 'inspeccion' AND n.nspname = 'public'
  AND c.relname IN ('fg_serie_comprobante','fg_facturacion','fg_facturacion_cuota',
      'fg_facturacion_intento','fg_certificado','fg_certificado_glp','fg_correlativo_certificado_sede',
      'fg_orden_pago','fg_pago','fg_descuentocomprobante','fg_chip','fg_certificado_chip','fg_chip_movimiento')
  AND pg_get_serial_sequence(c.oid::regclass::text, a.attname) IS NOT NULL
ORDER BY 1, 2;

ROLLBACK;

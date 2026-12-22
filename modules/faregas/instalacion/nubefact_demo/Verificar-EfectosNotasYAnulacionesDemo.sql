-- Complemento de fase 1. Ejecutar con el rol efectivo ya verificado.
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;
SET LOCAL statement_timeout = '5s';
SET LOCAL lock_timeout = '2s';

WITH RECURSIVE
origenes(nombre) AS (
    VALUES ('fg_credito'), ('fg_debito'), ('fg_documento_electronico_operacion'),
           ('fg_documento_anulacion'), ('fg_solicitud_operacion'), ('fg_solicitud_operacion_evento'),
           ('fg_facturacion'), ('fg_operacion_comercial'), ('fg_certificado'), ('fg_serie_comprobante')
), dependencias(origen,destino) AS (
    SELECT inhparent, inhrelid FROM pg_inherits
    UNION
    SELECT confrelid, conrelid FROM pg_constraint
    WHERE contype = 'f' AND (confupdtype IN ('c','n','d') OR confdeltype IN ('c','n','d'))
), alcance(oid) AS (
    SELECT to_regclass('public.' || nombre)::oid FROM origenes
    UNION
    SELECT d.destino FROM dependencias d JOIN alcance a ON a.oid = d.origen
)
SELECT 'OBJETO' AS clase, c.oid::regclass::text AS objeto,
       COALESCE(r.rulename, '') AS nombre,
       CASE WHEN r.oid IS NULL THEN c.relkind::text ELSE md5(pg_get_ruledef(r.oid)) END AS evidencia,
       n.nspname = 'public' AND starts_with(c.relname, 'fg_') AND c.relkind IN ('r','p')
           AND NOT c.relrowsecurity AND r.oid IS NULL AS sin_redireccion_visible
FROM alcance a JOIN pg_class c ON c.oid = a.oid
JOIN pg_namespace n ON n.oid = c.relnamespace
LEFT JOIN pg_rewrite r ON r.ev_class = c.oid
WHERE current_database() = 'inspeccion'
UNION ALL
SELECT 'TRIGGER', t.tgrelid::regclass::text, t.tgname,
       p.oid::regprocedure::text || ' | MD5:' || md5(replace(p.prosrc, chr(13)||chr(10), chr(10))),
       NOT p.prosecdef
FROM alcance a JOIN pg_trigger t ON t.tgrelid = a.oid AND NOT t.tgisinternal AND t.tgenabled <> 'D'
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE current_database() = 'inspeccion'
UNION ALL
SELECT 'CASCADE_O_PARTICION', d.origen::regclass::text, d.destino::regclass::text, NULL, NULL
FROM dependencias d JOIN alcance a ON a.oid = d.origen
WHERE current_database() = 'inspeccion'
ORDER BY 1, 2, 3;

ROLLBACK;

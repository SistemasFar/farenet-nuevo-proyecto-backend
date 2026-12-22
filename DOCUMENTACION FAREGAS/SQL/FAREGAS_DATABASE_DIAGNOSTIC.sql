-- FAREGAS_DATABASE_DIAGNOSTIC.sql
-- Estado general de una base con FAREGAS instalado hasta la migración 021. Solo lectura: no muestra datos de clientes.
-- Devuelve una sola tabla. "REVISAR" pide atención y "INFORMATIVO" solo describe.
-- Los conteos de fg_* exigen un usuario con SELECT en esas tablas.

BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog, public;

WITH propias AS (
    SELECT c.oid, c.relname::text AS nombre, c.reltuples, s.n_live_tup, s.n_dead_tup, s.last_autovacuum, s.last_analyze, s.last_autoanalyze
      FROM pg_class c LEFT JOIN pg_stat_user_tables s ON s.relid = c.oid
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND left(c.relname, 3) = 'fg_'
), numeracion AS (
    SELECT p.nombre || '.' || a.attname AS columna, sq.last_value,
           (xpath('/row/m/text()', query_to_xml(format('SELECT max(%I) AS m FROM public.%I', a.attname, p.nombre), false, true, '')))[1]::text::numeric AS maximo
      FROM propias p JOIN pg_attribute a ON a.attrelid = p.oid AND a.attnum > 0 AND NOT a.attisdropped
      JOIN pg_sequences sq ON format('%I.%I', sq.schemaname, sq.sequencename) = pg_get_serial_sequence(format('public.%I', p.nombre), a.attname)
), fk_sin_indice AS (
    SELECT k.conrelid::regclass::text || '.' || k.conname AS nombre FROM pg_constraint k JOIN propias p ON p.oid = k.conrelid
     WHERE k.contype = 'f' AND NOT EXISTS (SELECT 1 FROM pg_index x WHERE x.indrelid = k.conrelid AND x.indisvalid
           AND (x.indkey::int2[])[0:cardinality(k.conkey) - 1] @> k.conkey)
), kardex AS (
    SELECT DISTINCT ON (planta_key, serie, recurso) planta_key, serie, recurso, saldo_posterior
      FROM fg_correlativo_movimiento ORDER BY planta_key, serie, recurso, id DESC
), central AS (
    SELECT DISTINCT ON (serie, recurso) serie, recurso, saldo_posterior FROM fg_almacen_central_movimiento ORDER BY serie, recurso, id DESC
), revision(orden, area, control, casos, detalle) AS (
    SELECT 10, 'Base', 'Índices inválidos', count(*), string_agg(x.indexrelid::regclass::text, ', ')
      FROM pg_index x JOIN propias p ON p.oid = x.indrelid WHERE NOT x.indisvalid
    UNION ALL
    SELECT 11, 'Base', 'Restricciones sin validar', count(*), string_agg(k.conname, ', ')
      FROM pg_constraint k JOIN propias p ON p.oid = k.conrelid WHERE NOT k.convalidated
    UNION ALL
    SELECT 12, 'Base', 'Triggers desactivados', count(*), string_agg(t.tgname, ', ')
      FROM pg_trigger t JOIN propias p ON p.oid = t.tgrelid WHERE t.tgenabled = 'D'
    UNION ALL
    SELECT 13, 'Base', 'Numeración automática atrasada', count(*), string_agg(columna, ', ')
      FROM numeracion WHERE maximo > COALESCE(last_value, 0)
    UNION ALL
    SELECT 14, 'Base', 'Sesiones que esperan un bloqueo', count(*), NULL FROM pg_stat_activity
     WHERE datname = current_database() AND wait_event_type = 'Lock'
    UNION ALL
    SELECT 15, 'Base', 'Transacciones abiertas más de 10 minutos', count(*), NULL FROM pg_stat_activity
     WHERE datname = current_database() AND pid <> pg_backend_pid() AND xact_start < clock_timestamp() - interval '10 minutes'
    UNION ALL
    SELECT 16, 'Base', 'Tablas con muchas filas muertas', count(*), string_agg(nombre, ', ')
      FROM propias WHERE n_dead_tup > 1000 AND n_dead_tup > n_live_tup * 0.2
    UNION ALL
    SELECT 20, 'Correlativos', 'Saldos de sede distintos al Kardex', count(*), string_agg(concat_ws('/', s.planta_key, s.serie, s.recurso), ', ')
      FROM fg_correlativo_saldo s LEFT JOIN kardex k USING (planta_key, serie, recurso) WHERE s.saldo <> COALESCE(k.saldo_posterior, 0)
    UNION ALL
    SELECT 21, 'Correlativos', 'Saldos centrales distintos al Kardex', count(*), string_agg(concat_ws('/', s.serie, s.recurso), ', ')
      FROM fg_almacen_central_saldo s LEFT JOIN central c USING (serie, recurso) WHERE s.saldo <> COALESCE(c.saldo_posterior, 0)
    UNION ALL
    SELECT 22, 'Correlativos', 'Reservas pendientes con más de 7 días', count(*), NULL
      FROM fg_correlativo_reserva WHERE estado = 'PENDIENTE' AND creada_en < clock_timestamp() - interval '7 days'
    UNION ALL
    SELECT 30, 'Chips', 'Reservados hace más de 2 días', count(*), NULL
      FROM fg_chip WHERE estado = 'RESERVADO' AND reservado_en < clock_timestamp() - interval '2 days'
    UNION ALL
    SELECT 31, 'Chips', 'Recepciones de sede sin salida del Almacén central', count(*), string_agg(concat_ws(' ', p.sede_origen || ':', p.cantidad), ', ')
      FROM fg_chip_inventario_pendiente p WHERE p.tipo = 'RECEPCION'
       AND NOT EXISTS (SELECT 1 FROM fg_chip_almacen_central c WHERE c.solicitud = p.solicitud AND c.tipo = 'DISTRIBUCION' AND c.cantidad = p.cantidad AND c.sede_destino = p.sede_origen)
       AND NOT EXISTS (SELECT 1 FROM fg_chip_inventario_pendiente r WHERE r.revierte_solicitud = p.solicitud)
    UNION ALL
    SELECT 32, 'Chips', 'Saldo central distinto al Kardex', count(*), NULL
      FROM fg_chip_almacen_central_saldo s WHERE s.saldo <> (SELECT COALESCE(sum(CASE WHEN m.tipo IN ('RECEPCION', 'DEVOLUCION') THEN m.cantidad ELSE -m.cantidad END), 0)
        FROM fg_chip_almacen_central m WHERE m.producto_inventariable_id = s.producto_inventariable_id)
    UNION ALL
    SELECT 40, 'Facturación', 'Comprobantes con error', count(*), NULL FROM fg_facturacion WHERE estado = 'ERROR'
    UNION ALL
    SELECT 41, 'Facturación', 'Comprobantes sin respuesta de SUNAT tras 1 día', count(*), NULL FROM fg_facturacion
     WHERE estado IN ('PENDIENTE', 'PENDIENTE_SUNAT') AND fecha_creacion < clock_timestamp() - interval '1 day'
    UNION ALL
    SELECT 42, 'Facturación', 'Notas de crédito detenidas con el bloqueo vencido', count(*), NULL FROM fg_nota_credito_trabajo
     WHERE estado = 'EMITIENDO' AND bloqueo_hasta < clock_timestamp()
    UNION ALL
    SELECT 50, 'Accesos', 'Perfiles sin ningún permiso', count(*), string_agg(f.clave, ', ')
      FROM fg_perfil f WHERE NOT EXISTS (SELECT 1 FROM fg_perfil_permiso x WHERE x.perfil_clave = f.clave)
), informe(orden, area, control, casos, detalle, resultado) AS (
    SELECT 1, 'Servidor', 'Versión', NULL::bigint, current_setting('server_version'), CASE WHEN current_setting('server_version_num')::int / 10000 = 17 THEN 'OK' ELSE 'REVISAR' END
    UNION ALL SELECT 2, 'Servidor', 'Base, codificación y zona horaria', NULL, concat_ws(', ', current_database(), current_setting('server_encoding'), current_setting('TimeZone')), 'INFORMATIVO'
    UNION ALL SELECT 3, 'Servidor', 'Tamaño de la base', NULL, pg_size_pretty(pg_database_size(current_database())), 'INFORMATIVO'
    UNION ALL SELECT 4, 'Servidor', 'Conexiones a esta base', (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()), 'Máximo del servidor: ' || current_setting('max_connections'), 'INFORMATIVO'
    UNION ALL SELECT 5, 'Servidor', 'Tablas de FAREGAS', (SELECT count(*) FROM propias), NULL, 'INFORMATIVO'
    UNION ALL SELECT orden, area, control, casos, detalle, CASE WHEN casos = 0 THEN 'OK' ELSE 'REVISAR' END FROM revision
    UNION ALL SELECT 17, 'Base', 'Relaciones sin índice de apoyo', (SELECT count(*) FROM fk_sin_indice), (SELECT string_agg(nombre, ', ') FROM fk_sin_indice), 'INFORMATIVO'
    UNION ALL SELECT 60, 'Tamaño', nombre, GREATEST(reltuples, 0)::bigint, pg_size_pretty(pg_total_relation_size(oid)), 'INFORMATIVO'
      FROM (SELECT * FROM propias ORDER BY pg_total_relation_size(oid) DESC LIMIT 15) mayores
)
SELECT area, control, casos, detalle, resultado FROM informe ORDER BY orden, casos DESC NULLS LAST, control;

ROLLBACK;

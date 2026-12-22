-- Preparación sin ejecución automática. Mantener aplicar = FALSE durante revisión.
-- El propietario debe dar los cuatro códigos reservados y el siguiente número
-- libre de cada uno, comprobado en su cuenta NubeFact DEMO.
BEGIN;
SET LOCAL statement_timeout = '5s';
SET LOCAL lock_timeout = '2s';
SET LOCAL search_path = pg_catalog;

DO $serie_demo$
DECLARE
    aplicar constant boolean := FALSE;
    rango_confirmado_por_operaciones constant boolean := FALSE;
    efectos_bd_revisados_por_dba constant boolean := FALSE;
    tipos constant text[] := ARRAY['FACTURA','BOLETA','NOTA_CREDITO_FACTURA','NOTA_CREDITO_BOLETA'];
    codigos constant text[] := ARRAY[NULL,NULL,NULL,NULL]::text[];
    proximos constant bigint[] := ARRAY[NULL,NULL,NULL,NULL]::bigint[];
    destino constant regclass := 'public.fg_serie_comprobante'::regclass;
    secuencia_id regclass;
    predeterminada record;
    pendientes integer[] := ARRAY[]::integer[];
    n integer;
BEGIN
    IF NOT aplicar THEN
        RAISE NOTICE 'Modo revisión. No se insertaron series ni se avanzaron secuencias.';
        RETURN;
    END IF;
    IF current_database() <> 'inspeccion'
       OR NOT rango_confirmado_por_operaciones OR NOT efectos_bd_revisados_por_dba THEN
        RAISE EXCEPTION 'PRECONDICIONES_DE_SERIES_DEMO_PENDIENTES';
    END IF;
    IF codigos[1] !~ '^F[A-Z0-9]{3}$' OR codigos[2] !~ '^B[A-Z0-9]{3}$'
       OR codigos[3] !~ '^F[A-Z0-9]{3}$' OR codigos[4] !~ '^B[A-Z0-9]{3}$'
       OR (SELECT COUNT(DISTINCT codigo) FROM unnest(codigos) AS codigo) <> 4
       OR cardinality(codigos) <> 4 OR cardinality(proximos) <> 4
       OR EXISTS (SELECT 1 FROM unnest(proximos) AS candidato WHERE candidato IS NULL OR candidato NOT BETWEEN 1 AND 99999999) THEN
        RAISE EXCEPTION 'SERIES_O_NUMEROS_DEMO_NO_CONFIRMADOS';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.fg_planta p
        JOIN public.fg_empresa e ON e.key = p.empresa_key AND e.activo AND e.ruc = '20521536463'
        JOIN public.fg_empresa_facturador f ON f.empresa_key = e.key
        JOIN public.fg_certificado c ON c.planta_key = p.key AND c.id = 4
        WHERE p.key = '98' AND p.activo AND upper(btrim(p.nombre)) = 'SURCO'
          AND f.proveedor = 'NUBEFACT' AND f.entorno = 'DEMO'
          AND f.credencial_clave = 'FAREGAS' AND f.activo
          AND c.estado = 'BORRADOR' AND c.numero_certificado IS NULL
    ) THEN
        RAISE EXCEPTION 'SEDE_EMISOR_O_BORRADOR_NO_COINCIDEN';
    END IF;
    IF (SELECT r.id FROM public.fg_correlativo_certificado_sede r
        WHERE r.planta_key = '98' AND r.estado = 'ACTIVO'
          AND r.fecha_asignacion <= CURRENT_TIMESTAMP AND r.numero_actual < r.rango_fin
        ORDER BY r.fecha_asignacion, r.rango_inicio LIMIT 1) IS DISTINCT FROM 149 THEN
        RAISE EXCEPTION 'RANGO_149_NO_ES_EL_SIGUIENTE_ELEGIBLE';
    END IF;

    LOCK TABLE public.fg_serie_comprobante IN SHARE ROW EXCLUSIVE MODE;
    IF EXISTS (SELECT 1 FROM pg_class WHERE oid = destino AND (relkind <> 'r' OR relrowsecurity))
       OR EXISTS (SELECT 1 FROM pg_inherits WHERE inhparent = destino OR inhrelid = destino)
       OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = destino AND NOT tgisinternal AND tgenabled <> 'D')
       OR EXISTS (SELECT 1 FROM pg_rewrite WHERE ev_class = destino) THEN
        RAISE EXCEPTION 'EFECTOS_INDIRECTOS_EN_SERIES_REQUIEREN_REVISION';
    END IF;
    secuencia_id := pg_get_serial_sequence('public.fg_serie_comprobante', 'id')::regclass;
    IF NOT EXISTS (
        SELECT 1 FROM pg_class s JOIN pg_namespace ns ON ns.oid = s.relnamespace
        WHERE s.oid = secuencia_id AND s.relkind = 'S'
          AND ns.nspname = 'public' AND starts_with(s.relname, 'fg_')
    ) OR EXISTS (
        SELECT 1 FROM pg_depend d JOIN pg_attrdef a ON d.classid = 'pg_attrdef'::regclass AND a.oid = d.objid
        WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid = secuencia_id AND a.adrelid <> destino
    ) THEN
        RAISE EXCEPTION 'SECUENCIA_TECNICA_DE_SERIES_NO_EXCLUSIVA';
    END IF;

    FOR n IN 1..4 LOOP
        IF (SELECT COUNT(*) FROM public.fg_serie_comprobante s
            JOIN public.fg_planta p ON p.key = s.planta_key
            WHERE COALESCE(s.empresa_key,p.empresa_key) = (SELECT empresa_key FROM public.fg_planta WHERE key = '98')
              AND s.tipo_comprobante = tipos[n] AND s.entorno_emision = 'DEMO'
              AND s.proveedor_emision = 'NUBEFACT' AND s.activo AND s.es_predeterminada) > 1 THEN
            RAISE EXCEPTION 'SERIE_DEMO_AMBIGUA (%)', tipos[n];
        END IF;
        SELECT s.id, s.serie, s.planta_key, s.autogenerada, s.confirmada_produccion, s.ultimo_numero
        INTO predeterminada
        FROM public.fg_serie_comprobante s
        JOIN public.fg_planta p ON p.key = s.planta_key
        WHERE COALESCE(s.empresa_key,p.empresa_key) = (SELECT empresa_key FROM public.fg_planta WHERE key = '98')
          AND s.tipo_comprobante = tipos[n] AND s.entorno_emision = 'DEMO'
          AND s.proveedor_emision = 'NUBEFACT' AND s.activo AND s.es_predeterminada
        ORDER BY s.id LIMIT 1;
        IF FOUND THEN
            IF predeterminada.serie = codigos[n] AND predeterminada.planta_key = '98'
               AND predeterminada.autogenerada AND predeterminada.confirmada_produccion IS FALSE
               AND predeterminada.ultimo_numero = proximos[n] - 1 THEN
                CONTINUE;
            END IF;
            RAISE EXCEPTION 'SERIE_DEMO_PREEXISTENTE_REQUIERE_REVISION (%). No se modificará', tipos[n];
        END IF;
        IF EXISTS (
            SELECT 1 FROM public.fg_serie_comprobante s WHERE upper(btrim(s.serie)) = codigos[n]
        ) OR EXISTS (
            SELECT 1 FROM public.fg_facturacion f
            WHERE upper(btrim(f.serie)) = codigos[n]
        ) THEN
            RAISE EXCEPTION 'CODIGO_DE_SERIE_YA_UTILIZADO (%)', codigos[n];
        END IF;
        pendientes := array_append(pendientes, n);
    END LOOP;

    INSERT INTO public.fg_serie_comprobante (
        planta_key, empresa_key, tipo_comprobante, serie, ultimo_numero,
        es_predeterminada, autogenerada, contingencia, activo, proveedor_emision,
        entorno_emision, confirmada_produccion, tipo_documento_referencia
    ) SELECT p.key, p.empresa_key, tipos[i], codigos[i], proximos[i] - 1,
             TRUE, TRUE, FALSE, TRUE, 'NUBEFACT', 'DEMO', FALSE,
             CASE i WHEN 3 THEN '01' WHEN 4 THEN '03' ELSE NULL END
      FROM public.fg_planta p CROSS JOIN unnest(pendientes) AS indices(i) WHERE p.key = '98';
END;
$serie_demo$;

SELECT s.id, s.planta_key, s.tipo_comprobante, s.serie, s.ultimo_numero, s.entorno_emision
FROM public.fg_serie_comprobante s
WHERE current_database() = 'inspeccion' AND s.planta_key = '98' AND s.entorno_emision = 'DEMO'
  AND s.proveedor_emision = 'NUBEFACT'
ORDER BY s.tipo_comprobante, s.id;
COMMIT;

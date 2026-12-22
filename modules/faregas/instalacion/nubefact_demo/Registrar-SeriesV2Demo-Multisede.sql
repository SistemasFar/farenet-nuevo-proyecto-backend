-- Alta de las 4 series V2 NubeFact DEMO reales del emisor FAREGAS (RUC 20521536463)
-- en public.fg_serie_comprobante, compatibles con los índices reales de PostgreSQL:
--   - uq_fg_serie_nubefact_demo_emisor_tipo   (1 fila activa predeterminada DEMO por empresa y tipo)
--   - uq_fg_serie_nubefact_empresa_documento  (única por empresa, tipo_comprobante y serie)
--
-- Regla real de NubeFact DEMO / SUNAT:
--   - FACTURA                -> FFF1 (tipo_de_comprobante = 1, correlativo propio)
--   - BOLETA                 -> BBB1 (tipo_de_comprobante = 2, correlativo propio)
--   - NOTA_CREDITO_FACTURA   -> FFF1 (tipo_de_comprobante = 3, correlativo propio)
--   - NOTA_CREDITO_BOLETA    -> BBB1 (tipo_de_comprobante = 3, correlativo propio)
--
-- Todas las sedes activas de FAREGAS (las 14 sedes) comparten estas 4 filas y sus
-- contadores atómicos (SELECT ... FOR UPDATE), evitando colisiones con NubeFact DEMO.
--
-- INSTRUCCIONES:
--   1. Comprobar en NubeFact DEMO (o con Instalar-FaregasDemoMultisede.ps1 -Accion ConsultarCorrelativosDemo)
--      el siguiente número libre REAL de cada una de las 4 combinaciones.
--   2. Reemplazar los cuatro NULL de "siguiente" por esos enteros positivos verificados.
--      NUNCA inventar números sin comprobarlos.
--   3. Ejecutar primero con aplicar := FALSE para revisión.
--   4. Ejecutar con aplicar := TRUE y dependencias_verificadas_por_dba := TRUE.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL statement_timeout = '5s';
SET LOCAL lock_timeout = '2s';

DO $demo$
DECLARE
    aplicar constant boolean := FALSE;
    dependencias_verificadas_por_dba constant boolean := FALSE;
    -- Sede activa ancla de FAREGAS (FK obligatoria en fg_serie_comprobante.planta_key).
    -- La resolución DEMO opera por empresa_key='FAREGAS' y cubre las 14 sedes activas.
    planta_ancla constant text := '98';
    empresa_objetivo constant text := 'FAREGAS';
    ruc_objetivo constant text := '20521536463';
    credencial_objetivo constant text := 'FAREGAS';

    -- Sustituir cada null por el siguiente número libre REAL comprobado en NubeFact DEMO:
    plan constant jsonb := '[
        {"tipo": "FACTURA",              "serie": "FFF1", "siguiente": null},
        {"tipo": "BOLETA",               "serie": "BBB1", "siguiente": null},
        {"tipo": "NOTA_CREDITO_FACTURA", "serie": "FFF1", "siguiente": null},
        {"tipo": "NOTA_CREDITO_BOLETA",  "serie": "BBB1", "siguiente": null}
    ]';

    tabla constant regclass := 'public.fg_serie_comprobante'::regclass;
    secuencia regclass;
    fila record;
    esperadas integer;
    insertadas integer;
BEGIN
    IF NOT aplicar THEN
        RAISE NOTICE 'Modo revisión. Sin cambios ni reserva de números.';
        RETURN;
    END IF;
    IF current_database() <> 'inspeccion' OR NOT dependencias_verificadas_por_dba
       OR jsonb_typeof(plan) <> 'array' OR jsonb_array_length(plan) <> 4 THEN
        RAISE EXCEPTION 'PLAN_DEMO_PENDIENTE';
    END IF;

    LOCK TABLE public.fg_serie_comprobante IN SHARE ROW EXCLUSIVE MODE;
    IF EXISTS (SELECT 1 FROM pg_class WHERE oid = tabla AND (relkind <> 'r' OR relrowsecurity))
       OR EXISTS (SELECT 1 FROM pg_inherits WHERE inhparent = tabla OR inhrelid = tabla)
       OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = tabla AND NOT tgisinternal AND tgenabled <> 'D')
       OR EXISTS (SELECT 1 FROM pg_rewrite WHERE ev_class = tabla) THEN
        RAISE EXCEPTION 'EFECTOS_INDIRECTOS_SERIES_REQUIEREN_REVISION';
    END IF;

    secuencia := pg_get_serial_sequence('public.fg_serie_comprobante', 'id')::regclass;
    IF NOT EXISTS (
        SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.oid = secuencia AND c.relkind = 'S' AND n.nspname = 'public' AND starts_with(c.relname, 'fg_')
    ) OR EXISTS (
        SELECT 1 FROM pg_depend d JOIN pg_attrdef a ON d.classid = 'pg_attrdef'::regclass AND a.oid = d.objid
        WHERE d.refobjid = secuencia AND d.refclassid = 'pg_class'::regclass AND a.adrelid <> tabla
    ) THEN
        RAISE EXCEPTION 'SECUENCIA_TECNICA_NO_EXCLUSIVA';
    END IF;

    IF (SELECT count(*) FROM public.fg_planta p
        JOIN public.fg_empresa e ON e.key = p.empresa_key AND e.activo
        JOIN public.fg_empresa_facturador f ON f.empresa_key = e.key AND f.activo
        WHERE p.key = planta_ancla AND p.activo
          AND e.key = empresa_objetivo AND e.ruc = ruc_objetivo
          AND f.proveedor = 'NUBEFACT' AND f.entorno = 'DEMO'
          AND f.credencial_clave = credencial_objetivo) <> 1 THEN
        RAISE EXCEPTION 'EMISOR_O_PLANTA_ANCLA_DEMO_NO_AUTORIZADO';
    END IF;

    IF EXISTS (
        SELECT 1 FROM jsonb_to_recordset(plan) AS i(tipo text)
        GROUP BY tipo HAVING count(*) <> 1
    ) OR (
        SELECT count(DISTINCT tipo) FROM jsonb_to_recordset(plan) AS i(tipo text)
        WHERE tipo IN ('FACTURA','BOLETA','NOTA_CREDITO_FACTURA','NOTA_CREDITO_BOLETA')
    ) <> 4 THEN
        RAISE EXCEPTION 'PLAN_SERIES_DEMO_INCOMPLETO';
    END IF;

    FOR fila IN SELECT * FROM jsonb_to_recordset(plan) AS i(tipo text, serie text, siguiente integer)
    LOOP
        IF fila.tipo IS NULL
           OR fila.tipo NOT IN ('FACTURA','BOLETA','NOTA_CREDITO_FACTURA','NOTA_CREDITO_BOLETA')
           OR fila.serie IS NULL
           OR upper(btrim(fila.serie)) !~ CASE
                WHEN fila.tipo IN ('FACTURA','NOTA_CREDITO_FACTURA') THEN '^F[A-Z0-9]{3}$'
                ELSE '^B[A-Z0-9]{3}$' END THEN
            RAISE EXCEPTION 'SERIE_DEMO_INVALIDA (%)', COALESCE(fila.serie, 'NULL');
        END IF;

        IF fila.siguiente IS NULL OR fila.siguiente NOT BETWEEN 1 AND 99999999 THEN
            RAISE EXCEPTION 'CORRELATIVO_INICIAL_NO_VERIFICADO (%)', fila.tipo;
        END IF;

        -- Impide colisión con cualquier serie PRODUCTIVA o DEMO preexistente del mismo tipo
        IF EXISTS (
            SELECT 1 FROM public.fg_serie_comprobante s
            WHERE (s.empresa_key = empresa_objetivo AND s.tipo_comprobante = fila.tipo
                   AND s.proveedor_emision = 'NUBEFACT' AND s.entorno_emision = 'DEMO'
                   AND s.activo AND s.es_predeterminada)
               OR (s.empresa_key = empresa_objetivo AND s.tipo_comprobante = fila.tipo
                   AND s.proveedor_emision = 'NUBEFACT' AND upper(btrim(s.serie)) = upper(btrim(fila.serie)))
               OR (upper(btrim(s.serie)) = upper(btrim(fila.serie))
                   AND COALESCE(s.entorno_emision, 'PRODUCCION') <> 'DEMO')
        ) THEN
            RAISE EXCEPTION 'SERIE_PREEXISTENTE_EN_MAESTRO (%)', fila.tipo || ':' || fila.serie;
        END IF;

        -- Impide colisión con documentos ya persistidos en fg_facturacion o fg_credito
        IF fila.tipo IN ('FACTURA','BOLETA') AND EXISTS (
            SELECT 1 FROM public.fg_facturacion f
            WHERE upper(btrim(f.serie)) = upper(btrim(fila.serie))
              AND (COALESCE(f.entorno_facturador, 'PRODUCCION') <> 'DEMO'
                   OR (f.tipo_comprobante = fila.tipo AND f.numero >= fila.siguiente))
        ) THEN
            RAISE EXCEPTION 'COLISION_EN_FG_FACTURACION (%)', fila.tipo || ':' || fila.serie;
        END IF;

        IF fila.tipo IN ('NOTA_CREDITO_FACTURA','NOTA_CREDITO_BOLETA') AND EXISTS (
            SELECT 1 FROM public.fg_credito c
            WHERE upper(btrim(c.serie)) = upper(btrim(fila.serie))
              AND c.numero >= fila.siguiente
        ) THEN
            RAISE EXCEPTION 'COLISION_EN_FG_CREDITO (%)', fila.tipo || ':' || fila.serie;
        END IF;
    END LOOP;

    esperadas := jsonb_array_length(plan);
    INSERT INTO public.fg_serie_comprobante (
        planta_key, empresa_key, tipo_comprobante, serie, ultimo_numero,
        es_predeterminada, autogenerada, contingencia, activo, proveedor_emision,
        entorno_emision, confirmada_produccion
    ) SELECT planta_ancla, empresa_objetivo, i.tipo, upper(btrim(i.serie)), i.siguiente - 1,
             TRUE, TRUE, FALSE, TRUE, 'NUBEFACT', 'DEMO', FALSE
      FROM jsonb_to_recordset(plan) AS i(tipo text, serie text, siguiente integer);

    GET DIAGNOSTICS insertadas = ROW_COUNT;
    IF insertadas <> esperadas THEN RAISE EXCEPTION 'ALTA_DEMO_INCOMPLETA'; END IF;
END;
$demo$;

COMMIT;

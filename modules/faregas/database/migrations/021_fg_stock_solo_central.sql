-- FAREGAS 021: el almacen central es el unico origen de stock nuevo de una sede.
--
-- Incremental e idempotente: puede ejecutarse dos veces sin cambiar el resultado.
-- No crea tablas, no modifica saldos y no borra ni reescribe ningun movimiento existente. Las recepciones anteriores que
-- no vinieron del central quedan como estan; se identifican con 021_fg_stock_solo_central_diagnostico.sql.
-- Que agrega:
--   1. Chips: una recepcion de sede exige su distribucion central con la misma solicitud, producto, sede y cantidad.
--      Consolidar y transferir no puede superar los pendientes. Los movimientos pendientes pasan a ser inmutables.
--   2. Correlativos, hojas y stickers: toda entrada de una sede exige su distribucion central (o la regularizacion de un
--      rango mixto que ya tenia la sede). Un ajuste no puede sumar stock.
--   3. Devolucion al central de una distribucion equivocada, y reversion autorizada de una recepcion antigua de chips
--      sin origen central. Ambas son movimientos nuevos: el original se conserva.
-- Orden obligatorio: primero este SQL (con la cuenta duena de las tablas fg_), despues el codigo.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path TO public, pg_catalog;

DO $pre$
BEGIN
    IF obj_description(to_regclass('public.fg_chip_almacen_central'), 'pg_class') IS DISTINCT FROM 'FAREGAS_ALMACEN020'
       OR obj_description(to_regclass('public.fg_almacen_central_movimiento'), 'pg_class') IS DISTINCT FROM 'FAREGAS_ALMACEN020'
       OR to_regclass('public.fg_chip_inventario_pendiente') IS NULL THEN
        RAISE EXCEPTION 'FG021_FALTA_LA_MIGRACION_020';
    END IF;
END;
$pre$;

-- 1. Tipos de movimiento nuevos --------------------------------------------------------------------
ALTER TABLE public.fg_chip_inventario_pendiente
    ADD COLUMN IF NOT EXISTS revierte_solicitud uuid REFERENCES public.fg_chip_inventario_pendiente(solicitud),
    ADD COLUMN IF NOT EXISTS motivo varchar(500);
CREATE UNIQUE INDEX IF NOT EXISTS uk_fg_chip_pendiente_revierte ON public.fg_chip_inventario_pendiente (revierte_solicitud);

DO $restricciones$
DECLARE
    c record;
BEGIN
    -- Las restricciones originales no tienen nombre propio: se reconocen porque dependen del tipo de movimiento.
    FOR c IN SELECT conrelid::regclass AS tabla, conname FROM pg_constraint
        WHERE contype = 'c' AND pg_get_constraintdef(oid) ~ '\mtipo\M' AND conrelid IN ('public.fg_chip_inventario_pendiente'::regclass,
            'public.fg_chip_almacen_central'::regclass, 'public.fg_almacen_central_movimiento'::regclass)
    LOOP
        EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', c.tabla, c.conname);
    END LOOP;
    FOR c IN SELECT * FROM (VALUES
        ('fg_chip_inventario_pendiente', 'chk_fg_chip_pendiente_tipo',
            $x$tipo IN ('RECEPCION', 'CONSOLIDACION', 'TRANSFERENCIA', 'DEVOLUCION', 'REVERSION')$x$),
        ('fg_chip_inventario_pendiente', 'chk_fg_chip_pendiente_destino', $x$(tipo = 'TRANSFERENCIA') = (sede_destino IS NOT NULL)$x$),
        ('fg_chip_inventario_pendiente', 'chk_fg_chip_pendiente_codigos',
            $x$cardinality(codigos) = CASE WHEN tipo = 'CONSOLIDACION' THEN cantidad ELSE 0 END$x$),
        ('fg_chip_inventario_pendiente', 'chk_fg_chip_pendiente_reversa', $x$(tipo IN ('DEVOLUCION', 'REVERSION')) = (revierte_solicitud IS NOT NULL)
            AND (revierte_solicitud IS NULL OR (motivo IS NOT NULL AND btrim(motivo) <> ''))$x$),
        ('fg_chip_almacen_central', 'chk_fg_chip_central_tipo', $x$tipo IN ('RECEPCION', 'DISTRIBUCION', 'ANULACION', 'DEVOLUCION')$x$),
        ('fg_chip_almacen_central', 'chk_fg_chip_central_destino', $x$(tipo = 'DISTRIBUCION') = (sede_destino IS NOT NULL)$x$),
        ('fg_chip_almacen_central', 'chk_fg_chip_central_reversa', $x$(tipo IN ('ANULACION', 'DEVOLUCION')) = (anula_solicitud IS NOT NULL)
            AND (anula_solicitud IS NULL OR (observacion IS NOT NULL AND btrim(observacion) <> ''))$x$),
        ('fg_chip_almacen_central', 'chk_fg_chip_central_saldo',
            $x$saldo_posterior = saldo_anterior + CASE WHEN tipo IN ('RECEPCION', 'DEVOLUCION') THEN cantidad ELSE -cantidad END$x$),
        ('fg_almacen_central_movimiento', 'chk_fg_central_tipo', $x$tipo IN ('RECEPCION', 'DISTRIBUCION', 'ANULACION', 'DEVOLUCION')$x$),
        ('fg_almacen_central_movimiento', 'chk_fg_central_sentido',
            $x$CASE WHEN tipo IN ('RECEPCION', 'DEVOLUCION') THEN entrada > 0 AND salida = 0 ELSE salida > 0 AND entrada = 0 END$x$),
        ('fg_almacen_central_movimiento', 'chk_fg_central_destino', $x$(tipo = 'DISTRIBUCION') = (planta_destino IS NOT NULL)$x$),
        ('fg_almacen_central_movimiento', 'chk_fg_central_reversa', $x$(tipo IN ('ANULACION', 'DEVOLUCION')) = (anula_solicitud IS NOT NULL)
            AND (anula_solicitud IS NULL OR (observacion IS NOT NULL AND btrim(observacion) <> ''))$x$)
    ) v(tabla, nombre, regla)
    LOOP
        EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (%s)', c.tabla, c.nombre, c.regla);
    END LOOP;
END;
$restricciones$;

-- 2. Chips -------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fg_chip_central_aplicar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    INSERT INTO public.fg_chip_almacen_central_saldo (producto_inventariable_id)
        VALUES (NEW.producto_inventariable_id) ON CONFLICT DO NOTHING;
    SELECT saldo INTO NEW.saldo_anterior FROM public.fg_chip_almacen_central_saldo
        WHERE producto_inventariable_id = NEW.producto_inventariable_id FOR UPDATE;
    IF NEW.anula_solicitud IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.fg_chip_almacen_central r WHERE r.solicitud = NEW.anula_solicitud
        AND r.tipo = CASE NEW.tipo WHEN 'ANULACION' THEN 'RECEPCION' ELSE 'DISTRIBUCION' END
        AND r.cantidad = NEW.cantidad AND r.producto_inventariable_id = NEW.producto_inventariable_id) THEN
        RAISE EXCEPTION '%', CASE NEW.tipo WHEN 'ANULACION' THEN 'CENTRAL_RECEPCION_NO_ENCONTRADA' ELSE 'CENTRAL_DISTRIBUCION_NO_ENCONTRADA' END;
    END IF;
    NEW.saldo_posterior := NEW.saldo_anterior + CASE WHEN NEW.tipo IN ('RECEPCION', 'DEVOLUCION') THEN NEW.cantidad ELSE -NEW.cantidad END;
    IF NEW.saldo_posterior < 0 THEN RAISE EXCEPTION 'CENTRAL_SALDO_INSUFICIENTE'; END IF;
    UPDATE public.fg_chip_almacen_central_saldo SET saldo = NEW.saldo_posterior
        WHERE producto_inventariable_id = NEW.producto_inventariable_id;
    RETURN NEW;
END;
$$;

-- Ningun movimiento crea chips en una sede: solo entran los que el central ya desconto con la misma solicitud.
CREATE OR REPLACE FUNCTION public.fg_chip_pendiente_guardia() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
    original public.fg_chip_inventario_pendiente;
    saldo bigint;
BEGIN
    -- El mismo bloqueo que usa la aplicacion: dos movimientos simultaneos no leen el mismo saldo.
    PERFORM pg_advisory_xact_lock(742019, 61001);
    IF NEW.tipo = 'RECEPCION' THEN
        IF NOT EXISTS (SELECT 1 FROM public.fg_chip_almacen_central c WHERE c.solicitud = NEW.solicitud AND c.tipo = 'DISTRIBUCION'
            AND c.producto_inventariable_id = NEW.producto_inventariable_id AND c.sede_destino = NEW.sede_origen AND c.cantidad = NEW.cantidad) THEN
            RAISE EXCEPTION 'RECEPCION_SIN_ORIGEN_CENTRAL';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.tipo IN ('DEVOLUCION', 'REVERSION') THEN
        SELECT * INTO original FROM public.fg_chip_inventario_pendiente p WHERE p.solicitud = NEW.revierte_solicitud;
        IF original.tipo IS DISTINCT FROM 'RECEPCION' OR original.sede_origen <> NEW.sede_origen OR original.cantidad <> NEW.cantidad
           OR original.producto_inventariable_id <> NEW.producto_inventariable_id THEN
            RAISE EXCEPTION 'RECEPCION_NO_ENCONTRADA';
        END IF;
        IF NEW.tipo = 'DEVOLUCION' THEN
            IF NOT EXISTS (SELECT 1 FROM public.fg_chip_almacen_central c WHERE c.solicitud = NEW.solicitud AND c.tipo = 'DEVOLUCION'
                AND c.anula_solicitud = NEW.revierte_solicitud) THEN
                RAISE EXCEPTION 'DEVOLUCION_SIN_ENTRADA_CENTRAL';
            END IF;
        ELSE
            -- La reversion solo corrige recepciones sin origen central y exige nombrar la solicitud en la sesion que la autoriza.
            IF EXISTS (SELECT 1 FROM public.fg_chip_almacen_central c WHERE c.solicitud = NEW.revierte_solicitud) THEN
                RAISE EXCEPTION 'REVERSION_DE_RECEPCION_CENTRAL_NO_PERMITIDA';
            END IF;
            IF current_setting('faregas.reversion_autorizada', true) IS DISTINCT FROM NEW.revierte_solicitud::text THEN
                RAISE EXCEPTION 'REVERSION_NO_AUTORIZADA';
            END IF;
        END IF;
    END IF;
    SELECT COALESCE(sum(CASE WHEN p.tipo = 'RECEPCION' OR p.sede_destino = NEW.sede_origen THEN p.cantidad ELSE -p.cantidad END), 0) INTO saldo
        FROM public.fg_chip_inventario_pendiente p WHERE p.producto_inventariable_id = NEW.producto_inventariable_id
            AND (p.sede_origen = NEW.sede_origen OR p.sede_destino = NEW.sede_origen);
    IF saldo < NEW.cantidad THEN RAISE EXCEPTION 'CHIP_PENDIENTE_INSUFICIENTE'; END IF;
    RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER fg_chip_pendiente_guardia BEFORE INSERT ON public.fg_chip_inventario_pendiente
    FOR EACH ROW EXECUTE FUNCTION public.fg_chip_pendiente_guardia();
CREATE OR REPLACE TRIGGER fg_chip_pendiente_inmutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.fg_chip_inventario_pendiente
    FOR EACH STATEMENT EXECUTE FUNCTION public.fg_corr_movimiento_inmutable();

-- Al confirmar la transaccion, lo que salio del central debe estar en la sede y lo devuelto debe haber salido de ella.
CREATE OR REPLACE FUNCTION public.fg_chip_central_contraparte() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    IF NEW.tipo IN ('DISTRIBUCION', 'DEVOLUCION') AND NOT EXISTS (SELECT 1 FROM public.fg_chip_inventario_pendiente p WHERE p.solicitud = NEW.solicitud
        AND p.cantidad = NEW.cantidad AND p.tipo = CASE NEW.tipo WHEN 'DISTRIBUCION' THEN 'RECEPCION' ELSE 'DEVOLUCION' END) THEN
        RAISE EXCEPTION 'MOVIMIENTO_CENTRAL_INCOMPLETO';
    END IF;
    RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS fg_chip_central_contraparte ON public.fg_chip_almacen_central;
CREATE CONSTRAINT TRIGGER fg_chip_central_contraparte AFTER INSERT ON public.fg_chip_almacen_central
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.fg_chip_central_contraparte();

-- 3. Correlativos, hojas y stickers ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fg_central_aplicar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
    cubiertos bigint;
    primero bigint;
    ultimo bigint;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.fg_tipo_certificado t WHERE t.clave = NEW.tipo_certificado_clave AND t.codigo = NEW.serie) THEN
        RAISE EXCEPTION 'TIPO_INVALIDO';
    END IF;
    INSERT INTO public.fg_almacen_central_saldo (serie, recurso) VALUES (NEW.serie, NEW.recurso) ON CONFLICT DO NOTHING;
    SELECT saldo INTO NEW.saldo_anterior FROM public.fg_almacen_central_saldo
        WHERE serie = NEW.serie AND recurso = NEW.recurso FOR UPDATE;
    IF NEW.anula_solicitud IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.fg_almacen_central_movimiento r
        WHERE r.solicitud = NEW.anula_solicitud AND r.recurso = NEW.recurso AND r.serie = NEW.serie
          AND r.tipo = CASE NEW.tipo WHEN 'ANULACION' THEN 'RECEPCION' ELSE 'DISTRIBUCION' END
          AND r.entrada = NEW.salida AND r.salida = NEW.entrada AND r.numero_desde IS NOT DISTINCT FROM NEW.numero_desde) THEN
        RAISE EXCEPTION '%', CASE NEW.tipo WHEN 'ANULACION' THEN 'CENTRAL_RECEPCION_NO_ENCONTRADA' ELSE 'CENTRAL_DISTRIBUCION_NO_ENCONTRADA' END;
    END IF;
    IF NEW.recurso = 'CORRELATIVO' AND NEW.entrada > 0 THEN
        IF EXISTS (SELECT 1 FROM public.fg_correlativo_certificado_sede r
            WHERE r.rango_inicio <= NEW.numero_hasta AND r.rango_fin >= NEW.numero_desde
              AND ((r.codigo_dg = NEW.serie AND r.estado <> 'ANULADO') OR (r.codigo_dg IS NULL AND r.estado = 'ACTIVO'))) THEN
            RAISE EXCEPTION 'RANGO_SE_SOLAPA';
        END IF;
        INSERT INTO public.fg_almacen_central_tramo (serie, numero_desde, numero_hasta)
            VALUES (NEW.serie, NEW.numero_desde, NEW.numero_hasta);
    ELSIF NEW.recurso = 'CORRELATIVO' THEN
        SELECT COALESCE(sum(least(t.numero_hasta, NEW.numero_hasta) - greatest(t.numero_desde, NEW.numero_desde) + 1), 0),
               min(t.numero_desde), max(t.numero_hasta) INTO cubiertos, primero, ultimo
            FROM public.fg_almacen_central_tramo t
            WHERE t.serie = NEW.serie AND t.numero_desde <= NEW.numero_hasta AND t.numero_hasta >= NEW.numero_desde;
        IF cubiertos <> NEW.salida THEN RAISE EXCEPTION 'CENTRAL_RANGO_NO_DISPONIBLE'; END IF;
        DELETE FROM public.fg_almacen_central_tramo t
            WHERE t.serie = NEW.serie AND t.numero_desde <= NEW.numero_hasta AND t.numero_hasta >= NEW.numero_desde;
        IF primero < NEW.numero_desde THEN
            INSERT INTO public.fg_almacen_central_tramo (serie, numero_desde, numero_hasta) VALUES (NEW.serie, primero, NEW.numero_desde - 1);
        END IF;
        IF ultimo > NEW.numero_hasta THEN
            INSERT INTO public.fg_almacen_central_tramo (serie, numero_desde, numero_hasta) VALUES (NEW.serie, NEW.numero_hasta + 1, ultimo);
        END IF;
    END IF;
    NEW.saldo_posterior := NEW.saldo_anterior + NEW.entrada - NEW.salida;
    IF NEW.saldo_posterior < 0 THEN RAISE EXCEPTION 'CENTRAL_SALDO_INSUFICIENTE'; END IF;
    UPDATE public.fg_almacen_central_saldo SET saldo = NEW.saldo_posterior WHERE serie = NEW.serie AND recurso = NEW.recurso;
    RETURN NEW;
END;
$$;

-- Un rango nuevo de una sede sale de una distribucion central, o de los numeros sin entregar de su propio rango mixto ya cerrado.
CREATE OR REPLACE FUNCTION public.fg_central_guardia_sede() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    IF NEW.codigo_dg IS NULL THEN RETURN NEW; END IF;
    IF EXISTS (SELECT 1 FROM public.fg_almacen_central_tramo t
        WHERE t.serie = NEW.codigo_dg AND t.numero_desde <= NEW.rango_fin AND t.numero_hasta >= NEW.rango_inicio) THEN
        RAISE EXCEPTION 'RANGO_SE_SOLAPA';
    END IF;
    IF NEW.rango_origen_id IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM public.fg_correlativo_certificado_sede o WHERE o.id = NEW.rango_origen_id AND o.codigo_dg IS NULL
                AND o.estado = 'CERRADO' AND o.planta_key = NEW.planta_key AND NEW.rango_inicio > o.numero_actual AND NEW.rango_fin <= o.rango_fin)
           OR NEW.hojas > 0 OR NEW.stickers > 0
           OR EXISTS (SELECT 1 FROM public.fg_correlativo_certificado_sede h WHERE h.rango_origen_id = NEW.rango_origen_id AND h.estado <> 'ANULADO'
                AND h.rango_inicio <= NEW.rango_fin AND h.rango_fin >= NEW.rango_inicio) THEN
            RAISE EXCEPTION 'RECEPCION_SIN_ORIGEN_CENTRAL';
        END IF;
    ELSIF NOT EXISTS (SELECT 1 FROM public.fg_almacen_central_movimiento c WHERE c.tipo = 'DISTRIBUCION' AND c.recurso = 'CORRELATIVO'
        AND c.serie = NEW.codigo_dg AND c.planta_destino = NEW.planta_key AND c.numero_desde = NEW.rango_inicio AND c.numero_hasta = NEW.rango_fin
        AND NOT EXISTS (SELECT 1 FROM public.fg_almacen_central_movimiento d WHERE d.anula_solicitud = c.solicitud AND d.recurso = c.recurso)) THEN
        RAISE EXCEPTION 'RECEPCION_SIN_ORIGEN_CENTRAL';
    END IF;
    RETURN NEW;
END;
$$;

-- Cada entrada del Kardex de una sede debe tener un origen comprobable. Las salidas las controla el saldo.
CREATE OR REPLACE FUNCTION public.fg_corr_guardia_origen() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    IF NEW.entrada = 0 THEN RETURN NEW; END IF;
    IF NEW.tipo = 'RECEPCION' AND (EXISTS (SELECT 1 FROM public.fg_almacen_central_movimiento c WHERE c.tipo = 'DISTRIBUCION'
            AND NEW.clave = 'CEN|' || c.solicitud || '|' || c.recurso AND c.recurso = NEW.recurso AND c.serie = NEW.serie
            AND c.planta_destino = NEW.planta_key AND c.salida = NEW.entrada AND c.numero_desde IS NOT DISTINCT FROM NEW.numero_desde)
        OR (NEW.recurso = 'CORRELATIVO' AND EXISTS (SELECT 1 FROM public.fg_correlativo_certificado_sede r WHERE r.id = NEW.rango_id
            AND r.rango_origen_id IS NOT NULL AND r.planta_key = NEW.planta_key AND r.codigo_dg = NEW.serie
            AND r.rango_fin - r.rango_inicio + 1 = NEW.entrada)
            AND NOT EXISTS (SELECT 1 FROM public.fg_correlativo_movimiento m WHERE m.rango_id = NEW.rango_id AND m.tipo = 'RECEPCION'))) THEN
        RETURN NEW;
    END IF;
    -- Saldo de un rango mixto anterior al Kardex: numeros que la sede ya tenia.
    IF NEW.tipo = 'SALDO_INICIAL' AND NEW.serie = 'MIXTO' AND NEW.recurso = 'CORRELATIVO' AND EXISTS (
        SELECT 1 FROM public.fg_correlativo_certificado_sede r WHERE r.id = NEW.rango_id AND r.codigo_dg IS NULL AND r.planta_key = NEW.planta_key
            AND r.rango_fin - r.numero_actual >= NEW.entrada) THEN
        RETURN NEW;
    END IF;
    IF NEW.tipo = 'COMPENSACION' AND EXISTS (SELECT 1 FROM public.fg_correlativo_movimiento o WHERE o.id = NEW.movimiento_origen_id
        AND o.tipo IN ('AJUSTE', 'PERDIDA', 'DETERIORO', 'INUTILIZACION') AND o.salida = NEW.entrada AND o.planta_key = NEW.planta_key
        AND o.serie = NEW.serie AND o.recurso = NEW.recurso) THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION '%', CASE WHEN NEW.tipo = 'AJUSTE' THEN 'AJUSTE_NO_SUMA_STOCK' ELSE 'RECEPCION_SIN_ORIGEN_CENTRAL' END;
END;
$$;
CREATE OR REPLACE TRIGGER fg_corr_guardia_origen BEFORE INSERT ON public.fg_correlativo_movimiento
    FOR EACH ROW EXECUTE FUNCTION public.fg_corr_guardia_origen();

CREATE OR REPLACE FUNCTION public.fg_central_contraparte() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    IF NEW.tipo IN ('DISTRIBUCION', 'DEVOLUCION') AND NOT EXISTS (SELECT 1 FROM public.fg_correlativo_movimiento s
        WHERE s.clave = 'CEN|' || COALESCE(NEW.anula_solicitud, NEW.solicitud) || '|' || NEW.recurso AND (NEW.tipo = 'DISTRIBUCION' OR EXISTS (
            SELECT 1 FROM public.fg_correlativo_movimiento c WHERE c.movimiento_origen_id = s.id AND c.tipo = 'COMPENSACION' AND c.salida = NEW.entrada))) THEN
        RAISE EXCEPTION 'MOVIMIENTO_CENTRAL_INCOMPLETO';
    END IF;
    RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS fg_central_contraparte ON public.fg_almacen_central_movimiento;
CREATE CONSTRAINT TRIGGER fg_central_contraparte AFTER INSERT ON public.fg_almacen_central_movimiento
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.fg_central_contraparte();

REVOKE ALL ON FUNCTION public.fg_chip_pendiente_guardia(), public.fg_chip_central_contraparte(), public.fg_corr_guardia_origen(),
    public.fg_central_contraparte() FROM PUBLIC;
COMMENT ON FUNCTION public.fg_chip_pendiente_guardia() IS 'FAREGAS_CENTRAL021';
COMMIT;

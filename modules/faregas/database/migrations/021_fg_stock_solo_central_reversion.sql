-- FAREGAS 021: REVERSION de la migracion. Vuelve exactamente a la estructura de la 020.
-- No revierte ninguna recepcion: para eso esta 021_fg_stock_solo_central_reversion_recepcion.sql.
-- Se detiene sin cambiar nada si ya existen devoluciones o reversiones registradas: dependen de esta version.
-- Antes de ejecutarla hay que volver al backend anterior. Sin la 021 una sede puede volver a registrar stock sin origen central.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path TO public, pg_catalog;

DO $pre$
BEGIN
    IF obj_description(to_regproc('public.fg_chip_pendiente_guardia'), 'pg_proc') IS DISTINCT FROM 'FAREGAS_CENTRAL021' THEN
        RAISE EXCEPTION 'FG021_NO_INSTALADA';
    END IF;
END;
$pre$;

LOCK TABLE public.fg_chip_inventario_pendiente, public.fg_chip_almacen_central, public.fg_almacen_central_movimiento,
    public.fg_correlativo_movimiento, public.fg_correlativo_certificado_sede IN ACCESS EXCLUSIVE MODE;

DO $uso$
BEGIN
    IF EXISTS (SELECT 1 FROM public.fg_chip_inventario_pendiente WHERE revierte_solicitud IS NOT NULL)
       OR EXISTS (SELECT 1 FROM public.fg_chip_almacen_central WHERE tipo = 'DEVOLUCION')
       OR EXISTS (SELECT 1 FROM public.fg_almacen_central_movimiento WHERE tipo = 'DEVOLUCION') THEN
        RAISE EXCEPTION 'FG021_REVERSION_NO_SEGURA: existen devoluciones o reversiones registradas. No se modifico nada.';
    END IF;
END;
$uso$;

DROP TRIGGER fg_chip_pendiente_guardia ON public.fg_chip_inventario_pendiente;
DROP TRIGGER fg_chip_pendiente_inmutable ON public.fg_chip_inventario_pendiente;
DROP TRIGGER fg_chip_central_contraparte ON public.fg_chip_almacen_central;
DROP TRIGGER fg_corr_guardia_origen ON public.fg_correlativo_movimiento;
DROP TRIGGER fg_central_contraparte ON public.fg_almacen_central_movimiento;
DROP FUNCTION public.fg_chip_pendiente_guardia(), public.fg_chip_central_contraparte(), public.fg_corr_guardia_origen(), public.fg_central_contraparte();

ALTER TABLE public.fg_chip_inventario_pendiente
    DROP CONSTRAINT chk_fg_chip_pendiente_tipo, DROP CONSTRAINT chk_fg_chip_pendiente_destino,
    DROP CONSTRAINT chk_fg_chip_pendiente_codigos, DROP CONSTRAINT chk_fg_chip_pendiente_reversa,
    DROP COLUMN revierte_solicitud, DROP COLUMN motivo,
    ADD CONSTRAINT fg_chip_inventario_pendiente_tipo_check CHECK (tipo IN ('RECEPCION','CONSOLIDACION','TRANSFERENCIA')),
    ADD CONSTRAINT fg_chip_inventario_pendiente_check CHECK ((tipo = 'TRANSFERENCIA') = (sede_destino IS NOT NULL)),
    ADD CONSTRAINT fg_chip_inventario_pendiente_check2 CHECK (cardinality(codigos) = CASE WHEN tipo = 'CONSOLIDACION' THEN cantidad ELSE 0 END);
ALTER TABLE public.fg_chip_almacen_central
    DROP CONSTRAINT chk_fg_chip_central_tipo, DROP CONSTRAINT chk_fg_chip_central_destino,
    DROP CONSTRAINT chk_fg_chip_central_reversa, DROP CONSTRAINT chk_fg_chip_central_saldo,
    ADD CONSTRAINT fg_chip_almacen_central_tipo_check CHECK (tipo IN ('RECEPCION', 'DISTRIBUCION', 'ANULACION')),
    ADD CONSTRAINT fg_chip_almacen_central_check CHECK ((tipo = 'DISTRIBUCION') = (sede_destino IS NOT NULL)),
    ADD CONSTRAINT fg_chip_almacen_central_check1 CHECK ((tipo = 'ANULACION') = (anula_solicitud IS NOT NULL)),
    ADD CONSTRAINT fg_chip_almacen_central_check2 CHECK (tipo <> 'ANULACION' OR btrim(observacion) <> ''),
    ADD CONSTRAINT fg_chip_almacen_central_check3 CHECK (saldo_posterior = saldo_anterior + CASE WHEN tipo = 'RECEPCION' THEN cantidad ELSE -cantidad END);
ALTER TABLE public.fg_almacen_central_movimiento
    DROP CONSTRAINT chk_fg_central_tipo, DROP CONSTRAINT chk_fg_central_sentido,
    DROP CONSTRAINT chk_fg_central_destino, DROP CONSTRAINT chk_fg_central_reversa,
    ADD CONSTRAINT fg_almacen_central_movimiento_tipo_check CHECK (tipo IN ('RECEPCION', 'DISTRIBUCION', 'ANULACION')),
    ADD CONSTRAINT fg_almacen_central_movimiento_check CHECK (CASE WHEN tipo = 'RECEPCION' THEN entrada > 0 AND salida = 0 ELSE salida > 0 AND entrada = 0 END),
    ADD CONSTRAINT fg_almacen_central_movimiento_check2 CHECK ((tipo = 'DISTRIBUCION') = (planta_destino IS NOT NULL)),
    ADD CONSTRAINT fg_almacen_central_movimiento_check3 CHECK ((tipo = 'ANULACION') = (anula_solicitud IS NOT NULL)),
    ADD CONSTRAINT fg_almacen_central_movimiento_check4 CHECK (tipo <> 'ANULACION' OR btrim(observacion) <> '');

-- Funciones de la 020, sin cambios.
CREATE OR REPLACE FUNCTION public.fg_chip_central_aplicar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    INSERT INTO public.fg_chip_almacen_central_saldo (producto_inventariable_id)
        VALUES (NEW.producto_inventariable_id) ON CONFLICT DO NOTHING;
    SELECT saldo INTO NEW.saldo_anterior FROM public.fg_chip_almacen_central_saldo
        WHERE producto_inventariable_id = NEW.producto_inventariable_id FOR UPDATE;
    IF NEW.tipo = 'ANULACION' AND NOT EXISTS (SELECT 1 FROM public.fg_chip_almacen_central r WHERE r.solicitud = NEW.anula_solicitud
        AND r.tipo = 'RECEPCION' AND r.cantidad = NEW.cantidad AND r.producto_inventariable_id = NEW.producto_inventariable_id) THEN
        RAISE EXCEPTION 'CENTRAL_RECEPCION_NO_ENCONTRADA';
    END IF;
    NEW.saldo_posterior := NEW.saldo_anterior + CASE WHEN NEW.tipo = 'RECEPCION' THEN NEW.cantidad ELSE -NEW.cantidad END;
    IF NEW.saldo_posterior < 0 THEN RAISE EXCEPTION 'CENTRAL_SALDO_INSUFICIENTE'; END IF;
    UPDATE public.fg_chip_almacen_central_saldo SET saldo = NEW.saldo_posterior
        WHERE producto_inventariable_id = NEW.producto_inventariable_id;
    RETURN NEW;
END;
$$;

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
    IF NEW.tipo = 'ANULACION' AND NOT EXISTS (SELECT 1 FROM public.fg_almacen_central_movimiento r
        WHERE r.solicitud = NEW.anula_solicitud AND r.recurso = NEW.recurso AND r.tipo = 'RECEPCION' AND r.serie = NEW.serie
          AND r.entrada = NEW.salida AND r.numero_desde IS NOT DISTINCT FROM NEW.numero_desde) THEN
        RAISE EXCEPTION 'CENTRAL_RECEPCION_NO_ENCONTRADA';
    END IF;
    IF NEW.recurso = 'CORRELATIVO' AND NEW.tipo = 'RECEPCION' THEN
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

CREATE OR REPLACE FUNCTION public.fg_central_guardia_sede() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    IF NEW.codigo_dg IS NOT NULL AND EXISTS (SELECT 1 FROM public.fg_almacen_central_tramo t
        WHERE t.serie = NEW.codigo_dg AND t.numero_desde <= NEW.rango_fin AND t.numero_hasta >= NEW.rango_inicio) THEN
        RAISE EXCEPTION 'RANGO_SE_SOLAPA';
    END IF;
    RETURN NEW;
END;
$$;

INSERT INTO public.fg_auditoria_acceso (username, evento, exitoso, mensaje, categoria, modulo, entidad)
VALUES (session_user, 'REVERSION_MIGRACION_021', true, 'Retiro de la migracion 021: el almacen central deja de ser obligatorio en la base',
    'CONFIGURACION', 'INVENTARIO', 'fg_chip_inventario_pendiente');
COMMIT;

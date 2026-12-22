-- FAREGAS 020: almacen central de chips y almacen central de correlativos, hojas y stickers.
--
-- Incremental e idempotente: puede ejecutarse dos veces sin cambiar el resultado.
-- Solo crea objetos fg_*. No modifica certificados, comprobantes, pagos, chips, rangos, saldos ni perfiles.
-- El almacen central no es una sede: no emite, no vende y no factura.
-- Los seis permisos nuevos nacen sin asignar a ningun perfil.
-- La unica tabla existente que cambia es fg_correlativo_certificado_sede: recibe un disparador que rechaza
-- registrar en una sede numeros que siguen en el almacen central.
-- Orden obligatorio: primero este SQL (con la cuenta duena de las tablas fg_), despues el codigo.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path TO public, pg_catalog;

DO $pre$
BEGIN
    IF to_regclass('public.fg_chip_inventario_pendiente') IS NULL OR to_regclass('public.fg_correlativo_movimiento') IS NULL
       OR to_regclass('public.fg_certificado_esquela') IS NULL OR to_regclass('public.fg_permiso') IS NULL THEN
        RAISE EXCEPTION 'FG020_FALTAN_MIGRACIONES_PREVIAS';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'btree_gist') THEN
        RAISE EXCEPTION 'FG020_FALTA_BTREE_GIST';
    END IF;
END;
$pre$;

-- 1. Chips: recepciones por cantidad, sin codigos --------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fg_chip_almacen_central_saldo (
    producto_inventariable_id bigint PRIMARY KEY REFERENCES public.fg_producto_inventariable(id),
    saldo bigint NOT NULL DEFAULT 0 CHECK (saldo >= 0)
);

-- Una DISTRIBUCION comparte la solicitud con la RECEPCION que genera en fg_chip_inventario_pendiente.
CREATE TABLE IF NOT EXISTS public.fg_chip_almacen_central (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    solicitud uuid NOT NULL UNIQUE,
    producto_inventariable_id bigint NOT NULL REFERENCES public.fg_producto_inventariable(id),
    tipo varchar(15) NOT NULL CHECK (tipo IN ('RECEPCION', 'DISTRIBUCION', 'ANULACION')),
    cantidad integer NOT NULL CHECK (cantidad > 0),
    sede_destino varchar(20) REFERENCES public.fg_planta(key),
    anula_solicitud uuid UNIQUE REFERENCES public.fg_chip_almacen_central(solicitud),
    saldo_anterior bigint NOT NULL,
    saldo_posterior bigint NOT NULL CHECK (saldo_posterior >= 0),
    documento varchar(100),
    observacion varchar(500),
    usuario varchar(255) NOT NULL,
    fecha timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK ((tipo = 'DISTRIBUCION') = (sede_destino IS NOT NULL)),
    CHECK ((tipo = 'ANULACION') = (anula_solicitud IS NOT NULL)),
    CHECK (tipo <> 'ANULACION' OR btrim(observacion) <> ''),
    CHECK (saldo_posterior = saldo_anterior + CASE WHEN tipo = 'RECEPCION' THEN cantidad ELSE -cantidad END)
);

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
CREATE OR REPLACE TRIGGER fg_chip_central_aplicar BEFORE INSERT ON public.fg_chip_almacen_central
    FOR EACH ROW EXECUTE FUNCTION public.fg_chip_central_aplicar();
CREATE OR REPLACE TRIGGER fg_chip_central_inmutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.fg_chip_almacen_central
    FOR EACH STATEMENT EXECUTE FUNCTION public.fg_corr_movimiento_inmutable();

-- 2. Correlativos, hojas y stickers: tres saldos independientes por codigo DG ----------------------
CREATE TABLE IF NOT EXISTS public.fg_almacen_central_saldo (
    serie varchar(5) NOT NULL,
    recurso varchar(12) NOT NULL CHECK (recurso IN ('CORRELATIVO', 'HOJA', 'STICKER')),
    saldo bigint NOT NULL DEFAULT 0 CHECK (saldo >= 0),
    PRIMARY KEY (serie, recurso)
);

CREATE TABLE IF NOT EXISTS public.fg_almacen_central_movimiento (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    solicitud uuid NOT NULL,
    serie varchar(5) NOT NULL,
    tipo_certificado_clave varchar(30) NOT NULL REFERENCES public.fg_tipo_certificado(clave),
    recurso varchar(12) NOT NULL CHECK (recurso IN ('CORRELATIVO', 'HOJA', 'STICKER')),
    tipo varchar(15) NOT NULL CHECK (tipo IN ('RECEPCION', 'DISTRIBUCION', 'ANULACION')),
    entrada bigint NOT NULL DEFAULT 0 CHECK (entrada >= 0),
    salida bigint NOT NULL DEFAULT 0 CHECK (salida >= 0),
    saldo_anterior bigint NOT NULL,
    saldo_posterior bigint NOT NULL CHECK (saldo_posterior >= 0),
    numero_desde bigint,
    numero_hasta bigint,
    planta_destino varchar(20) REFERENCES public.fg_planta(key),
    anula_solicitud uuid,
    documento varchar(100),
    observacion varchar(500),
    usuario varchar(80) NOT NULL,
    registrado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (solicitud, recurso),
    UNIQUE (anula_solicitud, recurso),
    FOREIGN KEY (anula_solicitud, recurso) REFERENCES public.fg_almacen_central_movimiento (solicitud, recurso),
    CHECK (CASE WHEN tipo = 'RECEPCION' THEN entrada > 0 AND salida = 0 ELSE salida > 0 AND entrada = 0 END),
    CHECK (saldo_posterior = saldo_anterior + entrada - salida),
    CHECK ((tipo = 'DISTRIBUCION') = (planta_destino IS NOT NULL)),
    CHECK ((tipo = 'ANULACION') = (anula_solicitud IS NOT NULL)),
    CHECK (tipo <> 'ANULACION' OR btrim(observacion) <> ''),
    CHECK (CASE WHEN recurso = 'CORRELATIVO' THEN numero_desde IS NOT NULL AND numero_hasta IS NOT NULL AND numero_desde >= 1
            AND numero_hasta - numero_desde + 1 = entrada + salida
        ELSE numero_desde IS NULL AND numero_hasta IS NULL END)
);
CREATE INDEX IF NOT EXISTS ix_fg_central_mov_serie ON public.fg_almacen_central_movimiento (serie, recurso, id DESC);

-- Numeros que siguen en el almacen central. Los mantiene solo el disparador.
CREATE TABLE IF NOT EXISTS public.fg_almacen_central_tramo (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    serie varchar(5) NOT NULL,
    numero_desde bigint NOT NULL,
    numero_hasta bigint NOT NULL,
    CHECK (numero_desde >= 1 AND numero_hasta >= numero_desde),
    CONSTRAINT excl_fg_central_tramo EXCLUDE USING gist (serie WITH =, int8range(numero_desde, numero_hasta, '[]') WITH &&)
);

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
CREATE OR REPLACE TRIGGER fg_central_aplicar BEFORE INSERT ON public.fg_almacen_central_movimiento
    FOR EACH ROW EXECUTE FUNCTION public.fg_central_aplicar();
CREATE OR REPLACE TRIGGER fg_central_inmutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.fg_almacen_central_movimiento
    FOR EACH STATEMENT EXECUTE FUNCTION public.fg_corr_movimiento_inmutable();

-- Ultima barrera, valida tambien con el codigo anterior: un numero que esta en el central no se registra en una sede.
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
CREATE OR REPLACE TRIGGER fg_central_guardia_sede BEFORE INSERT ON public.fg_correlativo_certificado_sede
    FOR EACH ROW EXECUTE FUNCTION public.fg_central_guardia_sede();

-- 3. Permisos: ningun perfil los recibe -------------------------------------------------------------
INSERT INTO public.fg_permiso (clave, nombre, modulo, descripcion, activo) VALUES
    ('FAREGAS_CHIPS_CENTRAL_VER', 'Almacen central de chips: consultar', 'FAREGAS',
        'Consulta saldos y Kardex del almacen central de chips. Requiere el submodulo Inventario y Kardex', true),
    ('FAREGAS_CHIPS_CENTRAL_RECIBIR', 'Almacen central de chips: registrar recepciones', 'FAREGAS',
        'Registra y anula recepciones generales de chips. Requiere consultar el almacen central de chips', true),
    ('FAREGAS_CHIPS_CENTRAL_DISTRIBUIR', 'Almacen central de chips: distribuir a sedes', 'FAREGAS',
        'Distribuye chips a las sedes asignadas al usuario. Requiere consultar el almacen central de chips', true),
    ('FAREGAS_CORRELATIVOS_CENTRAL_VER', 'Almacen central de correlativos: consultar', 'FAREGAS',
        'Consulta saldos y Kardex centrales de correlativos, hojas y stickers. Requiere el submodulo Correlativos', true),
    ('FAREGAS_CORRELATIVOS_CENTRAL_RECIBIR', 'Almacen central de correlativos: registrar recepciones', 'FAREGAS',
        'Registra y anula recepciones centrales de correlativos y materiales. Requiere consultar el almacen central', true),
    ('FAREGAS_CORRELATIVOS_CENTRAL_DISTRIBUIR', 'Almacen central de correlativos: distribuir a sedes', 'FAREGAS',
        'Distribuye correlativos, hojas y stickers a las sedes asignadas al usuario. Requiere consultar el almacen central', true)
ON CONFLICT (clave) DO NOTHING;

-- 4. Privilegios: las mismas cuentas que hoy escriben rangos. Solo insertan movimientos; saldos y tramos los mueve la base.
DO $acl$
DECLARE
    cuenta text;
BEGIN
    REVOKE ALL ON FUNCTION public.fg_chip_central_aplicar(), public.fg_central_aplicar(), public.fg_central_guardia_sede() FROM PUBLIC;
    FOR cuenta IN
        SELECT DISTINCT r.rolname FROM pg_class t CROSS JOIN LATERAL aclexplode(COALESCE(t.relacl, acldefault('r', t.relowner))) a
            JOIN pg_roles r ON r.oid = a.grantee
        WHERE t.oid = 'public.fg_correlativo_certificado_sede'::regclass AND a.privilege_type = 'INSERT' AND r.rolname <> current_user
    LOOP
        EXECUTE format('GRANT SELECT, INSERT ON public.fg_chip_almacen_central, public.fg_almacen_central_movimiento TO %I', cuenta);
        EXECUTE format('GRANT SELECT ON public.fg_chip_almacen_central_saldo, public.fg_almacen_central_saldo, public.fg_almacen_central_tramo TO %I', cuenta);
    END LOOP;
END;
$acl$;

COMMENT ON TABLE public.fg_chip_almacen_central IS 'FAREGAS_ALMACEN020';
COMMENT ON TABLE public.fg_almacen_central_movimiento IS 'FAREGAS_ALMACEN020';
COMMIT;

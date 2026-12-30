-- FAREGAS 023: venta de hojas (GNV, GLP y Conformidad) y ciclos de numeracion de correlativos.
--
-- Incremental e idempotente: puede ejecutarse dos veces sin cambiar el resultado.
-- Solo crea o amplia objetos fg_*. No cambia certificados, comprobantes, notas, pagos, saldos, rangos ni perfiles, no borra ni
-- reescribe ningun movimiento, no reinicia ningun correlativo y no registra ningun precio.
-- Que agrega:
--   1. Hojas para venta: puntos de venta, talleres vendedores, tipos, ingresos, una fila por hoja, ventas y su Kardex. Es un inventario
--      aparte del de emision interna. La sede queda habilitada solo si tiene un punto de venta activo; se crea unicamente SURCO.
--   2. Ciclos de numeracion por codigo DG. Un numero no se repite dentro del mismo codigo DG y ciclo, en ninguna sede. Codigos DG
--      distintos no se afectan entre si. Todo lo existente queda en el ciclo 1.
--   3. Los permisos FAREGAS_HOJAS_ADMINISTRAR y FAREGAS_CORRELATIVOS_REINICIAR, sin asignar a ningun perfil.
-- Orden obligatorio: primero este SQL (con la cuenta duena de las tablas fg_), despues el codigo.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path TO public, pg_catalog;

DO $pre$
BEGIN
    IF to_regclass('public.fg_correlativo_rectificacion') IS NULL
       OR obj_description(to_regclass('public.fg_correlativo_rectificacion'), 'pg_class') IS DISTINCT FROM 'FAREGAS_RECTIFICACION022' THEN
        RAISE EXCEPTION 'FG023_FALTA_LA_MIGRACION_022';
    END IF;
END;
$pre$;

-- ===========================================================================================================
-- 1. Hojas para venta
-- ===========================================================================================================
CREATE TABLE IF NOT EXISTS public.fg_hoja_punto_venta (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    planta_key varchar(20) NOT NULL REFERENCES public.fg_planta(key) ON UPDATE CASCADE,
    nombre varchar(120) NOT NULL,
    telefono varchar(50),
    correo varchar(150),
    predeterminado boolean NOT NULL DEFAULT false,
    activo boolean NOT NULL DEFAULT true,
    usuario varchar(80) NOT NULL,
    creado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    modificado_en timestamptz,
    CONSTRAINT chk_fg_hoja_pv_nombre CHECK (btrim(nombre) <> '')
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_fg_hoja_pv_nombre ON public.fg_hoja_punto_venta (planta_key, upper(btrim(nombre)));
CREATE UNIQUE INDEX IF NOT EXISTS uk_fg_hoja_pv_predeterminado ON public.fg_hoja_punto_venta (planta_key) WHERE predeterminado AND activo;

-- Taller independiente que vende. Es distinto del cliente que paga y de los talleres autorizados de los certificados.
CREATE TABLE IF NOT EXISTS public.fg_hoja_taller (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ruc varchar(11),
    razon_social varchar(250) NOT NULL,
    nombre_comercial varchar(250),
    activo boolean NOT NULL DEFAULT true,
    usuario varchar(80) NOT NULL,
    creado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    modificado_en timestamptz,
    CONSTRAINT chk_fg_hoja_taller_nombre CHECK (btrim(razon_social) <> ''),
    CONSTRAINT chk_fg_hoja_taller_ruc CHECK (ruc IS NULL OR ruc ~ '^[0-9]{11}$')
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_fg_hoja_taller_ruc ON public.fg_hoja_taller (ruc) WHERE ruc IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uk_fg_hoja_taller_nombre ON public.fg_hoja_taller (upper(btrim(razon_social))) WHERE ruc IS NULL;

CREATE TABLE IF NOT EXISTS public.fg_hoja_tipo (
    clave varchar(15) PRIMARY KEY,
    codigo_dg varchar(5) NOT NULL UNIQUE,
    nombre varchar(60) NOT NULL,
    leyenda varchar(60) NOT NULL,
    producto_facturacion_id bigint REFERENCES public.fg_producto_facturacion(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    orden integer NOT NULL,
    usuario varchar(80),
    modificado_en timestamptz
);
INSERT INTO public.fg_hoja_tipo (clave, codigo_dg, nombre, leyenda, orden) VALUES
    ('GNV', '22', 'Hojas GNV', 'HOJAS DE GNV', 1),
    ('GLP', '41', 'Hojas GLP', 'HOJAS DE GLP', 2),
    ('CONFORMIDAD', '39', 'Hojas Conformidad', 'HOJAS DE CONFORMIDAD', 3)
ON CONFLICT (clave) DO NOTHING;

-- Producto fiscal de cada tipo: se usa el 0132 de Conformidad si ya existe; los que falten se crean sin precio (el precio vive en
-- cada ingreso). Se pueden cambiar en Inventario > Hojas para venta > Configurar.
DO $productos$
DECLARE
    t record;
    producto bigint;
BEGIN
    FOR t IN SELECT * FROM (VALUES ('GNV', 'HOJA-GNV', 'HOJAS DE CERTIFICADO GNV'), ('GLP', 'HOJA-GLP', 'HOJAS DE CERTIFICADO GLP'),
        ('CONFORMIDAD', 'HOJA-CONF', 'HOJAS DE CERTIFICADO CONFORMIDAD')) v(clave, sku, descripcion)
        JOIN public.fg_hoja_tipo h USING (clave) WHERE h.producto_facturacion_id IS NULL
    LOOP
        producto := NULL;
        IF t.clave = 'CONFORMIDAD' THEN
            SELECT id INTO producto FROM public.fg_producto_facturacion WHERE codigo_sku = '0132' AND descripcion ILIKE '%CONFORMIDAD%'
                AND activo AND es_para_venta AND NOT requiere_chip;
        END IF;
        IF producto IS NULL THEN SELECT id INTO producto FROM public.fg_producto_facturacion WHERE codigo_sku = t.sku; END IF;
        IF producto IS NULL THEN
            INSERT INTO public.fg_producto_facturacion (codigo_sku, descripcion, unidad, tipo_afectacion_igv, es_para_venta, activo, naturaleza_spot, sujeto_detraccion)
                VALUES (t.sku, t.descripcion, 'NIU', '10', true, true, 'BIEN', false) RETURNING id INTO producto;
        END IF;
        UPDATE public.fg_hoja_tipo SET producto_facturacion_id = producto WHERE clave = t.clave;
    END LOOP;
END;
$productos$;

CREATE TABLE IF NOT EXISTS public.fg_hoja_ingreso (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    idempotencia uuid NOT NULL UNIQUE,
    planta_key varchar(20) NOT NULL REFERENCES public.fg_planta(key) ON UPDATE CASCADE,
    tipo varchar(15) NOT NULL REFERENCES public.fg_hoja_tipo(clave),
    numero_desde bigint NOT NULL,
    numero_hasta bigint NOT NULL,
    ancho smallint NOT NULL,
    cantidad bigint GENERATED ALWAYS AS (numero_hasta - numero_desde + 1) STORED,
    precio_ingreso numeric(12,2) NOT NULL,
    precio_vigente numeric(12,2) NOT NULL,
    observacion varchar(500),
    estado varchar(10) NOT NULL DEFAULT 'ACTIVO',
    usuario varchar(80) NOT NULL,
    registrado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT chk_fg_hoja_ingreso_rango CHECK (numero_desde >= 1 AND numero_hasta >= numero_desde AND numero_hasta - numero_desde < 50000),
    CONSTRAINT chk_fg_hoja_ingreso_ancho CHECK (ancho BETWEEN length(numero_hasta::text) AND 15),
    CONSTRAINT chk_fg_hoja_ingreso_precio CHECK (precio_ingreso > 0 AND precio_vigente > 0),
    CONSTRAINT chk_fg_hoja_ingreso_estado CHECK (estado IN ('ACTIVO', 'ANULADO')),
    -- Un numero no entra dos veces para el mismo tipo, en ninguna sede.
    CONSTRAINT excl_fg_hoja_ingreso EXCLUDE USING gist (tipo WITH =, int8range(numero_desde, numero_hasta, '[]') WITH &&) WHERE (estado = 'ACTIVO')
);
CREATE INDEX IF NOT EXISTS ix_fg_hoja_ingreso_sede ON public.fg_hoja_ingreso (planta_key, tipo, numero_desde);

CREATE TABLE IF NOT EXISTS public.fg_hoja_venta (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    operacion_id bigint NOT NULL UNIQUE REFERENCES public.fg_operacion_comercial(id) ON DELETE RESTRICT,
    planta_key varchar(20) NOT NULL REFERENCES public.fg_planta(key) ON UPDATE CASCADE,
    tipo varchar(15) NOT NULL REFERENCES public.fg_hoja_tipo(clave),
    numero_desde bigint NOT NULL,
    numero_hasta bigint NOT NULL,
    ancho smallint NOT NULL,
    cantidad bigint GENERATED ALWAYS AS (numero_hasta - numero_desde + 1) STORED,
    importe_total numeric(14,2) NOT NULL,
    taller_id bigint NOT NULL REFERENCES public.fg_hoja_taller(id),
    taller_ruc varchar(11),
    taller_nombre varchar(250) NOT NULL,
    punto_venta_id bigint NOT NULL REFERENCES public.fg_hoja_punto_venta(id),
    punto_venta_nombre varchar(120) NOT NULL,
    punto_venta_telefono varchar(50),
    punto_venta_correo varchar(150),
    estado varchar(22) NOT NULL DEFAULT 'RESERVADA',
    usuario varchar(80) NOT NULL,
    registrado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT chk_fg_hoja_venta_rango CHECK (numero_desde >= 1 AND numero_hasta >= numero_desde),
    CONSTRAINT chk_fg_hoja_venta_estado CHECK (estado IN ('RESERVADA', 'VENDIDA', 'PENDIENTE_DEVOLUCION', 'DEVUELTA', 'LIBERADA'))
);
CREATE INDEX IF NOT EXISTS ix_fg_hoja_venta_sede ON public.fg_hoja_venta (planta_key, tipo, numero_desde);

-- Que rango y que precio lleva cada linea del comprobante.
CREATE TABLE IF NOT EXISTS public.fg_hoja_venta_linea (
    operacion_detalle_id bigint PRIMARY KEY REFERENCES public.fg_operacion_detalle(id) ON DELETE RESTRICT,
    venta_id bigint NOT NULL REFERENCES public.fg_hoja_venta(id),
    numero_desde bigint NOT NULL,
    numero_hasta bigint NOT NULL,
    precio_unitario numeric(12,2) NOT NULL,
    CONSTRAINT chk_fg_hoja_linea CHECK (numero_hasta >= numero_desde AND precio_unitario > 0),
    CONSTRAINT uk_fg_hoja_linea UNIQUE (venta_id, numero_desde)
);

-- Una fila por hoja: es lo que se bloquea al vender, asi dos ventas simultaneas no pueden llevarse el mismo numero.
CREATE TABLE IF NOT EXISTS public.fg_hoja (
    tipo varchar(15) NOT NULL REFERENCES public.fg_hoja_tipo(clave),
    numero bigint NOT NULL,
    ingreso_id bigint NOT NULL REFERENCES public.fg_hoja_ingreso(id),
    planta_key varchar(20) NOT NULL,
    estado varchar(22) NOT NULL DEFAULT 'DISPONIBLE',
    venta_id bigint REFERENCES public.fg_hoja_venta(id),
    PRIMARY KEY (tipo, numero),
    CONSTRAINT chk_fg_hoja_estado CHECK (estado IN ('DISPONIBLE', 'RESERVADA', 'VENDIDA', 'PENDIENTE_DEVOLUCION', 'RETIRADA')),
    CONSTRAINT chk_fg_hoja_venta CHECK (CASE WHEN estado IN ('RESERVADA', 'VENDIDA', 'PENDIENTE_DEVOLUCION') THEN venta_id IS NOT NULL
        WHEN estado = 'DISPONIBLE' THEN venta_id IS NULL ELSE true END)
);
CREATE INDEX IF NOT EXISTS ix_fg_hoja_sede ON public.fg_hoja (planta_key, tipo, estado, numero);
CREATE INDEX IF NOT EXISTS ix_fg_hoja_venta_id ON public.fg_hoja (venta_id) WHERE venta_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_fg_hoja_ingreso_id ON public.fg_hoja (ingreso_id);

CREATE TABLE IF NOT EXISTS public.fg_hoja_movimiento (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    planta_key varchar(20) NOT NULL REFERENCES public.fg_planta(key) ON UPDATE CASCADE,
    tipo varchar(15) NOT NULL REFERENCES public.fg_hoja_tipo(clave),
    movimiento varchar(20) NOT NULL,
    numero_desde bigint NOT NULL,
    numero_hasta bigint NOT NULL,
    ancho smallint NOT NULL,
    cantidad bigint GENERATED ALWAYS AS (numero_hasta - numero_desde + 1) STORED,
    -- Efecto sobre lo disponible para vender y saldo que queda. Los calcula la base.
    efecto bigint NOT NULL DEFAULT 0,
    saldo_disponible bigint NOT NULL DEFAULT 0,
    precio_unitario numeric(12,2),
    ingreso_id bigint REFERENCES public.fg_hoja_ingreso(id),
    venta_id bigint REFERENCES public.fg_hoja_venta(id),
    motivo varchar(500),
    idempotencia uuid,
    usuario varchar(80) NOT NULL,
    registrado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT chk_fg_hoja_mov_tipo CHECK (movimiento IN ('INGRESO', 'ANULACION_INGRESO', 'RESERVA', 'LIBERACION', 'VENTA', 'ANULACION_VENTA',
        'DEVOLUCION', 'NO_DEVUELTA', 'AJUSTE', 'CAMBIO_PRECIO')),
    CONSTRAINT chk_fg_hoja_mov_rango CHECK (numero_hasta >= numero_desde),
    CONSTRAINT chk_fg_hoja_mov_motivo CHECK (movimiento NOT IN ('ANULACION_INGRESO', 'AJUSTE', 'DEVOLUCION', 'NO_DEVUELTA', 'CAMBIO_PRECIO')
        OR (motivo IS NOT NULL AND btrim(motivo) <> '')),
    CONSTRAINT chk_fg_hoja_mov_venta CHECK (movimiento NOT IN ('RESERVA', 'LIBERACION', 'VENTA', 'ANULACION_VENTA', 'DEVOLUCION', 'NO_DEVUELTA') OR venta_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS ix_fg_hoja_mov_kardex ON public.fg_hoja_movimiento (planta_key, tipo, id DESC);
CREATE INDEX IF NOT EXISTS ix_fg_hoja_mov_venta ON public.fg_hoja_movimiento (venta_id) WHERE venta_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uk_fg_hoja_mov_idempotencia ON public.fg_hoja_movimiento (idempotencia) WHERE idempotencia IS NOT NULL;

CREATE OR REPLACE FUNCTION public.fg_hoja_movimiento_aplicar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('fg_hoja|' || NEW.planta_key || '|' || NEW.tipo));
    NEW.efecto := CASE WHEN NEW.movimiento IN ('INGRESO', 'LIBERACION', 'DEVOLUCION') THEN 1
        WHEN NEW.movimiento IN ('RESERVA', 'AJUSTE', 'ANULACION_INGRESO') THEN -1 ELSE 0 END * (NEW.numero_hasta - NEW.numero_desde + 1);
    SELECT COALESCE((SELECT m.saldo_disponible FROM public.fg_hoja_movimiento m WHERE m.planta_key = NEW.planta_key AND m.tipo = NEW.tipo
        ORDER BY m.id DESC LIMIT 1), 0) + NEW.efecto INTO NEW.saldo_disponible;
    IF NEW.saldo_disponible < 0 THEN RAISE EXCEPTION 'HOJAS_STOCK_INSUFICIENTE'; END IF;
    RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER fg_hoja_movimiento_aplicar BEFORE INSERT ON public.fg_hoja_movimiento
    FOR EACH ROW EXECUTE FUNCTION public.fg_hoja_movimiento_aplicar();
CREATE OR REPLACE TRIGGER fg_hoja_movimiento_inmutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.fg_hoja_movimiento
    FOR EACH STATEMENT EXECUTE FUNCTION public.fg_corr_movimiento_inmutable();

-- Solo una sede con punto de venta activo puede ingresar o vender hojas, aunque se llame directo a la base o a la API.
CREATE OR REPLACE FUNCTION public.fg_hoja_sede_habilitada() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.fg_hoja_punto_venta v WHERE v.planta_key = NEW.planta_key AND v.activo) THEN
        RAISE EXCEPTION 'HOJAS_SEDE_NO_HABILITADA';
    END IF;
    RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER fg_hoja_ingreso_sede BEFORE INSERT ON public.fg_hoja_ingreso FOR EACH ROW EXECUTE FUNCTION public.fg_hoja_sede_habilitada();
CREATE OR REPLACE TRIGGER fg_hoja_venta_sede BEFORE INSERT ON public.fg_hoja_venta FOR EACH ROW EXECUTE FUNCTION public.fg_hoja_sede_habilitada();

/* Pasa las hojas de una venta de un estado a otro y lo anota en el Kardex. Repetirlo no hace nada. */
CREATE OR REPLACE FUNCTION public.fg_hoja_cambiar_venta(operacion bigint, desde text[], hasta text, nombre_movimiento text, cuenta text, detalle text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
    v public.fg_hoja_venta;
BEGIN
    SELECT * INTO v FROM public.fg_hoja_venta WHERE operacion_id = operacion FOR UPDATE;
    IF NOT FOUND OR NOT v.estado = ANY(desde) THEN RETURN false; END IF;
    UPDATE public.fg_hoja h SET estado = CASE WHEN hasta = 'LIBERADA' THEN 'DISPONIBLE' ELSE hasta END,
        venta_id = CASE WHEN hasta = 'LIBERADA' THEN NULL ELSE v.id END WHERE h.venta_id = v.id AND h.estado = ANY(desde);
    UPDATE public.fg_hoja_venta SET estado = hasta WHERE id = v.id;
    INSERT INTO public.fg_hoja_movimiento (planta_key, tipo, movimiento, numero_desde, numero_hasta, ancho, venta_id, motivo, usuario)
        VALUES (v.planta_key, v.tipo, nombre_movimiento, v.numero_desde, v.numero_hasta, v.ancho, v.id, detalle, COALESCE(NULLIF(btrim(cuenta), ''), v.usuario));
    RETURN true;
END;
$$;

-- El comprobante decide: aceptado o en espera de SUNAT = vendidas; anulado = las hojas quedan por devolver y NO vuelven solas al stock.
CREATE OR REPLACE FUNCTION public.fg_hoja_seguir_comprobante() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    IF NEW.operacion_id IS NULL OR NEW.certificado_id IS NOT NULL THEN RETURN NULL; END IF;
    IF NEW.estado IN ('ACEPTADO', 'PENDIENTE_SUNAT') THEN
        PERFORM public.fg_hoja_cambiar_venta(NEW.operacion_id, ARRAY['RESERVADA'], 'VENDIDA', 'VENTA',
            COALESCE(NEW.usuario_modificacion, NEW.usuario_creacion), 'Comprobante ' || COALESCE(NEW.nro_comprobante, ''));
    ELSIF NEW.estado = 'ANULADO' THEN
        PERFORM public.fg_hoja_cambiar_venta(NEW.operacion_id, ARRAY['RESERVADA', 'VENDIDA'], 'PENDIENTE_DEVOLUCION', 'ANULACION_VENTA',
            COALESCE(NEW.usuario_modificacion, NEW.usuario_creacion), 'Comprobante anulado ' || COALESCE(NEW.nro_comprobante, ''));
    END IF;
    RETURN NULL;
END;
$$;
CREATE OR REPLACE TRIGGER fg_hoja_seguir_comprobante AFTER INSERT OR UPDATE OF estado ON public.fg_facturacion
    FOR EACH ROW EXECUTE FUNCTION public.fg_hoja_seguir_comprobante();

INSERT INTO public.fg_hoja_punto_venta (planta_key, nombre, predeterminado, usuario)
    SELECT p.key, CASE WHEN p.nombre ILIKE 'FAREGAS%' THEN p.nombre ELSE 'FAREGAS - ' || p.nombre END, true, 'MIGRACION_023'
    FROM public.fg_planta p WHERE p.key = '98' AND p.nombre ILIKE '%SURCO%' AND NOT EXISTS (SELECT 1 FROM public.fg_hoja_punto_venta);

-- ===========================================================================================================
-- 2. Ciclos de numeracion por codigo DG
-- ===========================================================================================================
CREATE TABLE IF NOT EXISTS public.fg_correlativo_reinicio (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    idempotencia uuid NOT NULL UNIQUE,
    series text[] NOT NULL,
    motivo varchar(500) NOT NULL,
    usuario varchar(80) NOT NULL,
    perfil varchar(100),
    antes jsonb NOT NULL,
    despues jsonb NOT NULL,
    resultado varchar(20) NOT NULL DEFAULT 'COMPLETADO',
    registrado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT chk_fg_corr_reinicio CHECK (btrim(motivo) <> '' AND cardinality(series) > 0)
);
CREATE OR REPLACE TRIGGER fg_corr_reinicio_inmutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.fg_correlativo_reinicio
    FOR EACH STATEMENT EXECUTE FUNCTION public.fg_corr_movimiento_inmutable();

CREATE TABLE IF NOT EXISTS public.fg_correlativo_ciclo (
    serie varchar(5) NOT NULL,
    numero integer NOT NULL,
    estado varchar(8) NOT NULL DEFAULT 'ACTIVO',
    reinicio_id bigint REFERENCES public.fg_correlativo_reinicio(id),
    abierto_por varchar(80) NOT NULL,
    abierto_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    cerrado_por varchar(80),
    cerrado_en timestamptz,
    PRIMARY KEY (serie, numero),
    CONSTRAINT chk_fg_corr_ciclo_numero CHECK (numero >= 1),
    CONSTRAINT chk_fg_corr_ciclo_estado CHECK (estado IN ('ACTIVO', 'CERRADO')),
    CONSTRAINT chk_fg_corr_ciclo_cierre CHECK ((estado = 'CERRADO') = (cerrado_en IS NOT NULL AND cerrado_por IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_fg_corr_ciclo_activo ON public.fg_correlativo_ciclo (serie) WHERE estado = 'ACTIVO';
INSERT INTO public.fg_correlativo_ciclo (serie, numero, abierto_por)
    SELECT DISTINCT t.codigo, 1, 'MIGRACION_023' FROM public.fg_tipo_certificado t
    WHERE t.codigo IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.fg_correlativo_ciclo c WHERE c.serie = t.codigo);

/* Ciclo en el que se registra y se emite hoy. Un codigo DG sin fila propia sigue en el primero. */
CREATE OR REPLACE FUNCTION public.fg_corr_ciclo_vigente(codigo text) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
    SELECT COALESCE((SELECT c.numero FROM public.fg_correlativo_ciclo c WHERE c.serie = codigo AND c.estado = 'ACTIVO'), 1)
$$;

ALTER TABLE public.fg_certificado ADD COLUMN IF NOT EXISTS ciclo_correlativo integer NOT NULL DEFAULT 1;
ALTER TABLE public.fg_certificado_reemplazo ADD COLUMN IF NOT EXISTS ciclo_anterior integer NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS ciclo_nuevo integer NOT NULL DEFAULT 1;
ALTER TABLE public.fg_correlativo_certificado_sede ADD COLUMN IF NOT EXISTS ciclo integer NOT NULL DEFAULT 1;
ALTER TABLE public.fg_correlativo_movimiento ADD COLUMN IF NOT EXISTS ciclo integer NOT NULL DEFAULT 1;
ALTER TABLE public.fg_correlativo_numero_inutilizado ADD COLUMN IF NOT EXISTS ciclo integer NOT NULL DEFAULT 1;
ALTER TABLE public.fg_almacen_central_movimiento ADD COLUMN IF NOT EXISTS ciclo integer NOT NULL DEFAULT 1;

/* Rangos historicos sin tipo que todavia pueden entregar numeros a este codigo DG: solo los que la sede sigue usando para el, y solo
   sus numeros sin entregar. Los ya entregados se comprueban por los certificados emitidos, que dicen su codigo DG real. */
CREATE OR REPLACE FUNCTION public.fg_corr_mixtos_en_conflicto(codigo text, desde bigint, hasta bigint)
RETURNS TABLE (rango_id bigint, planta_key varchar, numero_desde bigint, numero_hasta bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
    SELECT r.id, r.planta_key, r.numero_actual + 1, r.rango_fin FROM public.fg_correlativo_certificado_sede r
    WHERE r.codigo_dg IS NULL AND r.estado = 'ACTIVO' AND r.numero_actual < r.rango_fin AND r.numero_actual + 1 <= hasta AND r.rango_fin >= desde
      AND (NOT EXISTS (SELECT 1 FROM public.fg_correlativo_sede_config c WHERE c.planta_key = r.planta_key AND c.modo = 'POR_TIPO')
        OR NOT EXISTS (SELECT 1 FROM public.fg_correlativo_certificado_sede p WHERE p.planta_key = r.planta_key AND p.codigo_dg = codigo AND p.estado <> 'ANULADO'))
$$;

DO $unicidad$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uk_fg_cert_numero_ciclo') THEN
        ALTER TABLE public.fg_certificado ADD CONSTRAINT uk_fg_cert_numero_ciclo UNIQUE (numero_certificado, ciclo_correlativo);
        ALTER TABLE public.fg_certificado DROP CONSTRAINT IF EXISTS fg_certificado_numero_certificado_key;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uk_fg_cert_reemplazo_anterior_ciclo') THEN
        ALTER TABLE public.fg_certificado_reemplazo
            DROP CONSTRAINT IF EXISTS uk_fg_cert_reemplazo_anterior, DROP CONSTRAINT IF EXISTS uk_fg_cert_reemplazo_nuevo,
            ADD CONSTRAINT uk_fg_cert_reemplazo_anterior_ciclo UNIQUE (numero_anterior, ciclo_anterior),
            ADD CONSTRAINT uk_fg_cert_reemplazo_nuevo_ciclo UNIQUE (numero_nuevo, ciclo_nuevo);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'excl_fg_corr_dg_ciclo_numero') THEN
        ALTER TABLE public.fg_correlativo_certificado_sede
            ADD CONSTRAINT excl_fg_corr_dg_ciclo_numero EXCLUDE USING gist (codigo_dg WITH =, ciclo WITH =, int8range(rango_inicio, rango_fin, '[]') WITH &&)
                WHERE (codigo_dg IS NOT NULL AND estado <> 'ANULADO'),
            ADD CONSTRAINT excl_fg_corr_mixto_numero EXCLUDE USING gist (int8range(rango_inicio, rango_fin, '[]') WITH &&)
                WHERE (codigo_dg IS NULL AND estado = 'ACTIVO'),
            DROP CONSTRAINT IF EXISTS excl_fg_corr_serie_numero;
    END IF;
    IF to_regclass('public.uk_fg_corr_inutilizado_ciclo') IS NULL THEN
        CREATE UNIQUE INDEX uk_fg_corr_inutilizado_ciclo ON public.fg_correlativo_numero_inutilizado (serie, ciclo, numero) WHERE compensado_por_id IS NULL;
        DROP INDEX IF EXISTS public.uk_fg_corr_inutilizado;
    END IF;
    -- El almacen central admite el retiro de un reinicio.
    ALTER TABLE public.fg_almacen_central_movimiento DROP CONSTRAINT IF EXISTS chk_fg_central_tipo;
    ALTER TABLE public.fg_almacen_central_movimiento ADD CONSTRAINT chk_fg_central_tipo
        CHECK (tipo IN ('RECEPCION', 'DISTRIBUCION', 'ANULACION', 'DEVOLUCION', 'RECTIFICACION', 'REINICIO'));
END;
$unicidad$;

CREATE OR REPLACE VIEW public.fg_certificado_numero AS
    SELECT c.id AS certificado_id, c.planta_key, c.numero_certificado AS numero, true AS vigente, c.ciclo_correlativo AS ciclo
        FROM public.fg_certificado c WHERE c.numero_certificado IS NOT NULL
    UNION ALL
    SELECT r.certificado_id, r.planta_key, r.numero_anterior, false, r.ciclo_anterior FROM public.fg_certificado_reemplazo r;

/* El ciclo nunca lo elige quien escribe: lo pone la base con el vigente del codigo DG, y no cambia despues. */
CREATE OR REPLACE FUNCTION public.fg_corr_ciclo_fijar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    IF TG_TABLE_NAME = 'fg_correlativo_certificado_sede' THEN
        IF TG_OP = 'UPDATE' THEN
            IF NEW.ciclo <> OLD.ciclo THEN RAISE EXCEPTION 'SERIE_NO_MODIFICABLE'; END IF;
        ELSE
            NEW.ciclo := CASE WHEN NEW.codigo_dg IS NULL THEN 1 ELSE public.fg_corr_ciclo_vigente(NEW.codigo_dg) END;
        END IF;
    ELSIF TG_TABLE_NAME = 'fg_correlativo_numero_inutilizado' THEN
        SELECT r.ciclo INTO NEW.ciclo FROM public.fg_correlativo_certificado_sede r WHERE r.id = NEW.rango_id;
    ELSE
        NEW.ciclo := COALESCE((SELECT r.ciclo FROM public.fg_correlativo_certificado_sede r WHERE r.id = NEW.rango_id),
            (SELECT o.ciclo FROM public.fg_correlativo_movimiento o WHERE o.id = NEW.movimiento_origen_id), public.fg_corr_ciclo_vigente(NEW.serie));
        -- Lo que salio en un ciclo cerrado no vuelve a sumar en el vigente.
        IF NEW.entrada > 0 AND NEW.serie <> 'MIXTO' AND NEW.ciclo <> public.fg_corr_ciclo_vigente(NEW.serie) THEN RAISE EXCEPTION 'CICLO_CERRADO'; END IF;
    END IF;
    RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER fg_corr_ciclo_fijar BEFORE INSERT OR UPDATE OF ciclo ON public.fg_correlativo_certificado_sede
    FOR EACH ROW EXECUTE FUNCTION public.fg_corr_ciclo_fijar();
CREATE OR REPLACE TRIGGER fg_corr_ciclo_fijar BEFORE INSERT ON public.fg_correlativo_movimiento
    FOR EACH ROW EXECUTE FUNCTION public.fg_corr_ciclo_fijar();
CREATE OR REPLACE TRIGGER fg_corr_ciclo_fijar BEFORE INSERT ON public.fg_correlativo_numero_inutilizado
    FOR EACH ROW EXECUTE FUNCTION public.fg_corr_ciclo_fijar();

CREATE OR REPLACE FUNCTION public.fg_cert_numero_no_reutilizable() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    -- Un certificado conserva el ciclo en que recibio su numero; solo cambia si recibe otro numero.
    IF TG_OP = 'INSERT' OR NEW.numero_certificado IS DISTINCT FROM OLD.numero_certificado THEN
        NEW.ciclo_correlativo := public.fg_corr_ciclo_vigente(split_part(NEW.numero_certificado, '-', 2));
    ELSE
        NEW.ciclo_correlativo := OLD.ciclo_correlativo;
    END IF;
    IF EXISTS (SELECT 1 FROM public.fg_certificado_reemplazo r WHERE r.numero_anterior = NEW.numero_certificado AND r.ciclo_anterior = NEW.ciclo_correlativo) THEN
        RAISE EXCEPTION 'NUMERO_CERTIFICADO_YA_REEMPLAZADO';
    END IF;
    RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER fg_cert_numero_no_reutilizable BEFORE INSERT OR UPDATE OF numero_certificado, ciclo_correlativo ON public.fg_certificado
    FOR EACH ROW WHEN (NEW.numero_certificado IS NOT NULL) EXECUTE FUNCTION public.fg_cert_numero_no_reutilizable();

CREATE OR REPLACE FUNCTION public.fg_cert_reemplazo_guardia() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'REEMPLAZO_INMUTABLE'; END IF;
    SELECT c.ciclo_correlativo INTO NEW.ciclo_anterior FROM public.fg_certificado c WHERE c.id = NEW.certificado_id AND c.estado = 'EMITIDO'
        AND c.numero_certificado = NEW.numero_anterior;
    IF NOT FOUND THEN RAISE EXCEPTION 'REEMPLAZO_NO_CORRESPONDE_AL_VIGENTE'; END IF;
    NEW.ciclo_nuevo := public.fg_corr_ciclo_vigente(split_part(NEW.numero_nuevo, '-', 2));
    IF NEW.orden <> (SELECT COALESCE(MAX(r.orden), 0) + 1 FROM public.fg_certificado_reemplazo r WHERE r.certificado_id = NEW.certificado_id) THEN
        RAISE EXCEPTION 'REEMPLAZO_ORDEN_INVALIDO';
    END IF;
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
    NEW.ciclo := public.fg_corr_ciclo_vigente(NEW.serie);
    INSERT INTO public.fg_almacen_central_saldo (serie, recurso) VALUES (NEW.serie, NEW.recurso) ON CONFLICT DO NOTHING;
    SELECT saldo INTO NEW.saldo_anterior FROM public.fg_almacen_central_saldo
        WHERE serie = NEW.serie AND recurso = NEW.recurso FOR UPDATE;
    IF NEW.anula_solicitud IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM public.fg_almacen_central_movimiento r
            WHERE r.solicitud = NEW.anula_solicitud AND r.recurso = NEW.recurso AND r.serie = NEW.serie
              AND r.tipo = CASE NEW.tipo WHEN 'ANULACION' THEN 'RECEPCION' ELSE 'DISTRIBUCION' END
              AND r.entrada = NEW.salida AND r.salida = NEW.entrada AND r.numero_desde IS NOT DISTINCT FROM NEW.numero_desde) THEN
            RAISE EXCEPTION '%', CASE NEW.tipo WHEN 'ANULACION' THEN 'CENTRAL_RECEPCION_NO_ENCONTRADA' ELSE 'CENTRAL_DISTRIBUCION_NO_ENCONTRADA' END;
        END IF;
        IF EXISTS (SELECT 1 FROM public.fg_almacen_central_movimiento r WHERE r.solicitud = NEW.anula_solicitud AND r.recurso = NEW.recurso AND r.ciclo <> NEW.ciclo) THEN
            RAISE EXCEPTION 'CICLO_CERRADO';
        END IF;
    END IF;
    IF NEW.recurso = 'CORRELATIVO' AND NEW.entrada > 0 THEN
        IF EXISTS (SELECT 1 FROM public.fg_correlativo_certificado_sede r
            WHERE r.codigo_dg = NEW.serie AND r.ciclo = NEW.ciclo AND r.estado <> 'ANULADO'
              AND r.rango_inicio <= NEW.numero_hasta AND r.rango_fin >= NEW.numero_desde)
           OR EXISTS (SELECT 1 FROM public.fg_corr_mixtos_en_conflicto(NEW.serie, NEW.numero_desde, NEW.numero_hasta)) THEN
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
        AND c.serie = NEW.codigo_dg AND c.ciclo = public.fg_corr_ciclo_vigente(NEW.codigo_dg) AND c.planta_destino = NEW.planta_key
        AND c.numero_desde = NEW.rango_inicio AND c.numero_hasta = NEW.rango_fin
        AND NOT EXISTS (SELECT 1 FROM public.fg_almacen_central_movimiento d WHERE d.anula_solicitud = c.solicitud AND d.recurso = c.recurso)) THEN
        RAISE EXCEPTION 'RECEPCION_SIN_ORIGEN_CENTRAL';
    END IF;
    RETURN NEW;
END;
$$;

/* Un ciclo solo se cierra vacio: sin rangos abiertos, sin numeros en el central, sin saldos ni operaciones que dependan de el. */
CREATE OR REPLACE FUNCTION public.fg_corr_ciclo_guardia() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'CICLO_NO_ELIMINABLE'; END IF;
    IF TG_OP = 'INSERT' THEN
        IF NEW.estado <> 'ACTIVO' OR NEW.numero <> (SELECT COALESCE(max(c.numero), 0) + 1 FROM public.fg_correlativo_ciclo c WHERE c.serie = NEW.serie)
           OR (NEW.numero > 1 AND NEW.reinicio_id IS NULL) THEN RAISE EXCEPTION 'CICLO_INVALIDO'; END IF;
        RETURN NEW;
    END IF;
    IF OLD.estado = 'CERRADO' OR NEW.estado <> 'CERRADO' OR (NEW.serie, NEW.numero, NEW.reinicio_id, NEW.abierto_por, NEW.abierto_en)
        IS DISTINCT FROM (OLD.serie, OLD.numero, OLD.reinicio_id, OLD.abierto_por, OLD.abierto_en) THEN RAISE EXCEPTION 'CICLO_INVALIDO'; END IF;
    IF EXISTS (SELECT 1 FROM public.fg_correlativo_certificado_sede r WHERE r.codigo_dg = OLD.serie AND r.estado = 'VIGENTE')
       OR EXISTS (SELECT 1 FROM public.fg_almacen_central_tramo t WHERE t.serie = OLD.serie)
       OR EXISTS (SELECT 1 FROM public.fg_almacen_central_saldo s WHERE s.serie = OLD.serie AND s.saldo <> 0)
       OR EXISTS (SELECT 1 FROM public.fg_correlativo_saldo s WHERE s.serie = OLD.serie AND s.saldo <> 0)
       OR EXISTS (SELECT 1 FROM public.fg_correlativo_reserva v WHERE v.serie = OLD.serie AND v.estado IN ('ACTIVA', 'PENDIENTE'))
       OR EXISTS (SELECT 1 FROM public.fg_correlativo_rectificacion x WHERE x.serie = OLD.serie AND x.estado = 'EN_PROCESO') THEN
        RAISE EXCEPTION 'CICLO_CON_PENDIENTES';
    END IF;
    RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER fg_corr_ciclo_guardia BEFORE INSERT OR UPDATE OR DELETE ON public.fg_correlativo_ciclo
    FOR EACH ROW EXECUTE FUNCTION public.fg_corr_ciclo_guardia();

-- ===========================================================================================================
-- 3. Permisos: ningun perfil los recibe
-- ===========================================================================================================
INSERT INTO public.fg_permiso (clave, nombre, modulo, descripcion, activo) VALUES
    ('FAREGAS_HOJAS_ADMINISTRAR', 'Administrar hojas para venta', 'FAREGAS',
        'Precios, productos, puntos de venta, talleres vendedores, ajustes y devoluciones de hojas. Requiere el submodulo Inventario por sede', true),
    ('FAREGAS_CORRELATIVOS_REINICIAR', 'Reiniciar rangos de correlativos', 'FAREGAS',
        'Cierra el ciclo de numeracion de un codigo DG y abre otro. Requiere el submodulo Correlativos y ver el Almacen central', true)
ON CONFLICT (clave) DO NOTHING;

-- 4. Privilegios: las mismas cuentas que hoy escriben rangos -----------------------------------------------------
DO $acl$
DECLARE
    cuenta text;
BEGIN
    REVOKE ALL ON FUNCTION public.fg_hoja_movimiento_aplicar(), public.fg_hoja_sede_habilitada(), public.fg_hoja_seguir_comprobante(),
        public.fg_hoja_cambiar_venta(bigint, text[], text, text, text, text), public.fg_corr_ciclo_fijar(), public.fg_corr_ciclo_guardia(),
        public.fg_corr_ciclo_vigente(text), public.fg_corr_mixtos_en_conflicto(text, bigint, bigint) FROM PUBLIC;
    FOR cuenta IN
        SELECT DISTINCT r.rolname FROM pg_class t CROSS JOIN LATERAL aclexplode(COALESCE(t.relacl, acldefault('r', t.relowner))) a
            JOIN pg_roles r ON r.oid = a.grantee
        WHERE t.oid = 'public.fg_correlativo_certificado_sede'::regclass AND a.privilege_type = 'INSERT' AND r.rolname <> current_user
    LOOP
        EXECUTE format('GRANT SELECT, INSERT, UPDATE ON public.fg_hoja_punto_venta, public.fg_hoja_taller, public.fg_hoja_tipo, public.fg_hoja_ingreso,
            public.fg_hoja_venta, public.fg_correlativo_ciclo TO %I', cuenta);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.fg_hoja TO %I', cuenta);
        EXECUTE format('GRANT SELECT, INSERT ON public.fg_hoja_venta_linea, public.fg_hoja_movimiento, public.fg_correlativo_reinicio TO %I', cuenta);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.fg_hoja_cambiar_venta(bigint, text[], text, text, text, text), public.fg_corr_ciclo_vigente(text),
            public.fg_corr_mixtos_en_conflicto(text, bigint, bigint) TO %I', cuenta);
    END LOOP;
END;
$acl$;

COMMENT ON TABLE public.fg_correlativo_ciclo IS 'FAREGAS_CICLOS023';
COMMIT;

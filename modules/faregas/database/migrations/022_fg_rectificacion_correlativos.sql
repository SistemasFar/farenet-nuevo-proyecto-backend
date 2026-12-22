-- FAREGAS 022: rectificacion de rangos de correlativos mal registrados.
--
-- Incremental e idempotente: puede ejecutarse dos veces sin cambiar el resultado.
-- Solo crea objetos fg_* y amplia dos listas de tipos de movimiento. No modifica certificados, comprobantes, notas, saldos,
-- rangos ni perfiles, y no borra ni reescribe ningun movimiento existente.
-- Que agrega:
--   1. Cuatro tablas con la operacion, sus tramos por sede, el estado de cada documento afectado y su historial.
--   2. El movimiento RECTIFICACION en el Kardex central y en el de cada sede: retira numeros mal registrados. Los corregidos
--      entran con una RECEPCION central y, si corresponde, su DISTRIBUCION, igual que cualquier otro rango.
--   3. Reglas en la base: una rectificacion no puede darse por completada mientras quede un documento sin resolver, un documento
--      solo figura resuelto si su certificado esta anulado o ya no usa el numero, y nadie mas puede registrar los numeros
--      corregidos mientras la rectificacion esta en curso.
--   4. El permiso FAREGAS_CORRELATIVOS_RECTIFICAR, sin asignar a ningun perfil.
-- Orden obligatorio: primero este SQL (con la cuenta duena de las tablas fg_), despues el codigo.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path TO public, pg_catalog;

DO $pre$
BEGIN
    IF obj_description(to_regproc('public.fg_chip_pendiente_guardia'), 'pg_proc') IS DISTINCT FROM 'FAREGAS_CENTRAL021' THEN
        RAISE EXCEPTION 'FG022_FALTA_LA_MIGRACION_021';
    END IF;
END;
$pre$;

-- 1. Tablas -------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fg_correlativo_rectificacion (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    idempotencia uuid NOT NULL UNIQUE,
    serie varchar(5) NOT NULL,
    tipo_certificado_clave varchar(30) NOT NULL REFERENCES public.fg_tipo_certificado(clave),
    original_desde bigint NOT NULL,
    original_hasta bigint NOT NULL,
    nuevo_desde bigint NOT NULL,
    nuevo_hasta bigint NOT NULL,
    destino varchar(12) NOT NULL,
    motivo varchar(500) NOT NULL,
    estado varchar(12) NOT NULL DEFAULT 'EN_PROCESO',
    vista_previa jsonb NOT NULL,
    error_codigo varchar(80),
    error_mensaje varchar(1000),
    proceso_token uuid,
    proceso_hasta timestamptz,
    usuario varchar(80) NOT NULL,
    creada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    actualizada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    completada_por varchar(80),
    completada_en timestamptz,
    CONSTRAINT chk_fg_corr_rect_original CHECK (original_desde >= 1 AND original_hasta >= original_desde),
    CONSTRAINT chk_fg_corr_rect_nuevo CHECK (nuevo_desde >= 1 AND nuevo_hasta >= nuevo_desde),
    CONSTRAINT chk_fg_corr_rect_distinto CHECK (nuevo_desde <> original_desde OR nuevo_hasta <> original_hasta),
    CONSTRAINT chk_fg_corr_rect_destino CHECK (destino = 'CENTRAL'
        OR (destino = 'MISMAS_SEDES' AND nuevo_hasta - nuevo_desde = original_hasta - original_desde)),
    CONSTRAINT chk_fg_corr_rect_motivo CHECK (btrim(motivo) <> ''),
    CONSTRAINT chk_fg_corr_rect_estado CHECK (estado IN ('EN_PROCESO', 'COMPLETADA')),
    CONSTRAINT chk_fg_corr_rect_cierre CHECK ((estado = 'COMPLETADA') = (completada_en IS NOT NULL AND completada_por IS NOT NULL)),
    CONSTRAINT excl_fg_corr_rect_nuevo EXCLUDE USING gist (serie WITH =, int8range(nuevo_desde, nuevo_hasta, '[]') WITH &&)
        WHERE (estado = 'EN_PROCESO')
);
CREATE INDEX IF NOT EXISTS ix_fg_corr_rect_fecha ON public.fg_correlativo_rectificacion (id DESC, estado);

-- Que parte del rango original estaba en cada lugar. planta_key NULL = Almacen central.
CREATE TABLE IF NOT EXISTS public.fg_correlativo_rectificacion_tramo (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    rectificacion_id bigint NOT NULL REFERENCES public.fg_correlativo_rectificacion(id),
    planta_key varchar(20) REFERENCES public.fg_planta(key),
    rango_id bigint REFERENCES public.fg_correlativo_certificado_sede(id),
    numero_desde bigint NOT NULL,
    numero_hasta bigint NOT NULL,
    consumidos bigint NOT NULL,
    retirados bigint NOT NULL,
    nuevo_rango_id bigint REFERENCES public.fg_correlativo_certificado_sede(id),
    CONSTRAINT chk_fg_corr_rect_tramo_numeros CHECK (numero_desde >= 1 AND numero_hasta >= numero_desde),
    CONSTRAINT chk_fg_corr_rect_tramo_cantidades CHECK (consumidos >= 0 AND retirados >= 0
        AND consumidos + retirados <= numero_hasta - numero_desde + 1),
    CONSTRAINT chk_fg_corr_rect_tramo_lugar CHECK ((planta_key IS NULL) = (rango_id IS NULL)),
    CONSTRAINT uk_fg_corr_rect_tramo UNIQUE (rectificacion_id, numero_desde)
);
CREATE INDEX IF NOT EXISTS ix_fg_corr_rect_tramo_rango ON public.fg_correlativo_rectificacion_tramo (rango_id);

CREATE TABLE IF NOT EXISTS public.fg_correlativo_rectificacion_documento (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    rectificacion_id bigint NOT NULL REFERENCES public.fg_correlativo_rectificacion(id),
    certificado_id bigint NOT NULL REFERENCES public.fg_certificado(id),
    numero_certificado varchar(100) NOT NULL,
    planta_key varchar(20) NOT NULL REFERENCES public.fg_planta(key),
    facturacion_id bigint REFERENCES public.fg_facturacion(id),
    nro_comprobante varchar(100),
    via varchar(15) NOT NULL,
    estado varchar(22) NOT NULL DEFAULT 'PENDIENTE',
    solicitud_id bigint REFERENCES public.fg_solicitud_operacion(id),
    ciclo integer NOT NULL DEFAULT 1,
    intentos integer NOT NULL DEFAULT 0,
    codigo varchar(80),
    mensaje varchar(1000),
    respuesta jsonb,
    actualizado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    resuelto_en timestamptz,
    CONSTRAINT chk_fg_corr_rect_doc_via CHECK (via IN ('NINGUNA', 'ANULACION', 'NOTA_CREDITO', 'MANUAL')),
    CONSTRAINT chk_fg_corr_rect_doc_estado CHECK (estado IN ('PENDIENTE', 'EN_PROCESO', 'RESUELTO', 'ERROR', 'REQUIERE_INTERVENCION')),
    CONSTRAINT chk_fg_corr_rect_doc_resuelto CHECK ((estado = 'RESUELTO') = (resuelto_en IS NOT NULL)),
    CONSTRAINT uk_fg_corr_rect_doc UNIQUE (rectificacion_id, numero_certificado)
);
CREATE INDEX IF NOT EXISTS ix_fg_corr_rect_doc_estado ON public.fg_correlativo_rectificacion_documento (rectificacion_id, estado, id);
CREATE INDEX IF NOT EXISTS ix_fg_corr_rect_doc_certificado ON public.fg_correlativo_rectificacion_documento (certificado_id);

CREATE TABLE IF NOT EXISTS public.fg_correlativo_rectificacion_evento (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    rectificacion_id bigint NOT NULL REFERENCES public.fg_correlativo_rectificacion(id),
    documento_id bigint REFERENCES public.fg_correlativo_rectificacion_documento(id),
    evento varchar(40) NOT NULL,
    detalle varchar(1000),
    datos jsonb,
    usuario varchar(80) NOT NULL,
    registrado_en timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS ix_fg_corr_rect_evento ON public.fg_correlativo_rectificacion_evento (rectificacion_id, id);

-- 2. Movimientos -----------------------------------------------------------------------------------------
ALTER TABLE public.fg_correlativo_movimiento
    ADD COLUMN IF NOT EXISTS rectificacion_id bigint REFERENCES public.fg_correlativo_rectificacion(id);
ALTER TABLE public.fg_almacen_central_movimiento
    ADD COLUMN IF NOT EXISTS rectificacion_id bigint REFERENCES public.fg_correlativo_rectificacion(id);
CREATE INDEX IF NOT EXISTS ix_fg_corr_mov_rectificacion ON public.fg_correlativo_movimiento (rectificacion_id) WHERE rectificacion_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_fg_central_mov_rectificacion ON public.fg_almacen_central_movimiento (rectificacion_id) WHERE rectificacion_id IS NOT NULL;

DO $restricciones$
DECLARE
    c record;
BEGIN
    -- La lista original de tipos del Kardex de sede no tiene nombre propio: se reconoce porque es la unica que nombra SALDO_INICIAL.
    FOR c IN SELECT conrelid::regclass AS tabla, conname FROM pg_constraint
        WHERE contype = 'c' AND ((conrelid = 'public.fg_correlativo_movimiento'::regclass
                AND (pg_get_constraintdef(oid) LIKE '%SALDO_INICIAL%' OR conname = 'chk_fg_corr_mov_rectificacion'))
            OR (conrelid = 'public.fg_almacen_central_movimiento'::regclass AND conname IN ('chk_fg_central_tipo', 'chk_fg_rect_central')))
    LOOP
        EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', c.tabla, c.conname);
    END LOOP;
    FOR c IN SELECT * FROM (VALUES
        ('fg_correlativo_movimiento', 'chk_fg_corr_mov_tipo', $x$tipo IN ('RECEPCION', 'SALDO_INICIAL', 'CONSUMO', 'ANULACION', 'AJUSTE',
            'PERDIDA', 'DETERIORO', 'INUTILIZACION', 'CIERRE', 'COMPENSACION', 'RECTIFICACION')$x$),
        ('fg_correlativo_movimiento', 'chk_fg_corr_mov_rectificacion', $x$tipo <> 'RECTIFICACION' OR (rectificacion_id IS NOT NULL
            AND recurso = 'CORRELATIVO' AND salida > 0 AND rango_id IS NOT NULL AND motivo IS NOT NULL AND btrim(motivo) <> '')$x$),
        ('fg_almacen_central_movimiento', 'chk_fg_central_tipo',
            $x$tipo IN ('RECEPCION', 'DISTRIBUCION', 'ANULACION', 'DEVOLUCION', 'RECTIFICACION')$x$),
        ('fg_almacen_central_movimiento', 'chk_fg_rect_central', $x$tipo <> 'RECTIFICACION' OR (rectificacion_id IS NOT NULL
            AND recurso = 'CORRELATIVO' AND observacion IS NOT NULL AND btrim(observacion) <> '')$x$)
    ) v(tabla, nombre, regla)
    LOOP
        EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (%s)', c.tabla, c.nombre, c.regla);
    END LOOP;
END;
$restricciones$;

-- 3. Reglas ------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fg_corr_rect_guardia() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'RECTIFICACION_INMUTABLE'; END IF;
    IF TG_OP = 'INSERT' THEN
        IF NEW.estado <> 'EN_PROCESO' THEN RAISE EXCEPTION 'RECTIFICACION_INMUTABLE'; END IF;
        IF NOT EXISTS (SELECT 1 FROM public.fg_tipo_certificado t WHERE t.clave = NEW.tipo_certificado_clave AND t.codigo = NEW.serie) THEN
            RAISE EXCEPTION 'TIPO_INVALIDO';
        END IF;
        RETURN NEW;
    END IF;
    IF OLD.estado = 'COMPLETADA' OR (NEW.idempotencia, NEW.serie, NEW.tipo_certificado_clave, NEW.original_desde, NEW.original_hasta, NEW.nuevo_desde,
            NEW.nuevo_hasta, NEW.destino, NEW.motivo, NEW.vista_previa, NEW.usuario, NEW.creada_en)
        IS DISTINCT FROM (OLD.idempotencia, OLD.serie, OLD.tipo_certificado_clave, OLD.original_desde, OLD.original_hasta, OLD.nuevo_desde,
            OLD.nuevo_hasta, OLD.destino, OLD.motivo, OLD.vista_previa, OLD.usuario, OLD.creada_en) THEN
        RAISE EXCEPTION 'RECTIFICACION_INMUTABLE';
    END IF;
    IF NEW.estado = 'COMPLETADA' THEN
        IF EXISTS (SELECT 1 FROM public.fg_correlativo_rectificacion_documento d WHERE d.rectificacion_id = NEW.id AND d.estado <> 'RESUELTO') THEN
            RAISE EXCEPTION 'RECTIFICACION_CON_DOCUMENTOS_PENDIENTES';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM public.fg_almacen_central_movimiento m WHERE m.rectificacion_id = NEW.id AND m.tipo = 'RECEPCION'
            AND m.numero_desde = NEW.nuevo_desde AND m.numero_hasta = NEW.nuevo_hasta) THEN
            RAISE EXCEPTION 'RECTIFICACION_SIN_RANGO_CORREGIDO';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER fg_corr_rect_guardia BEFORE INSERT OR UPDATE OR DELETE ON public.fg_correlativo_rectificacion
    FOR EACH ROW EXECUTE FUNCTION public.fg_corr_rect_guardia();

CREATE OR REPLACE FUNCTION public.fg_corr_rect_documento_guardia() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'RECTIFICACION_INMUTABLE'; END IF;
    IF TG_OP = 'UPDATE' AND (OLD.estado = 'RESUELTO' OR (NEW.rectificacion_id, NEW.certificado_id, NEW.numero_certificado, NEW.planta_key)
        IS DISTINCT FROM (OLD.rectificacion_id, OLD.certificado_id, OLD.numero_certificado, OLD.planta_key)) THEN
        RAISE EXCEPTION 'RECTIFICACION_INMUTABLE';
    END IF;
    -- Resuelto = el certificado esta anulado de verdad, o el numero mal registrado ya no es el suyo.
    IF NEW.estado = 'RESUELTO' AND EXISTS (SELECT 1 FROM public.fg_certificado c WHERE c.id = NEW.certificado_id
        AND c.numero_certificado = NEW.numero_certificado AND c.estado <> 'ANULADO') THEN
        RAISE EXCEPTION 'RECTIFICACION_DOCUMENTO_VIGENTE';
    END IF;
    RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER fg_corr_rect_documento_guardia BEFORE INSERT OR UPDATE OR DELETE ON public.fg_correlativo_rectificacion_documento
    FOR EACH ROW EXECUTE FUNCTION public.fg_corr_rect_documento_guardia();
CREATE OR REPLACE TRIGGER fg_corr_rect_evento_inmutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.fg_correlativo_rectificacion_evento
    FOR EACH STATEMENT EXECUTE FUNCTION public.fg_corr_movimiento_inmutable();

-- Los numeros corregidos quedan apartados para su rectificacion hasta que termina.
CREATE OR REPLACE FUNCTION public.fg_central_guardia_rectificacion() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    IF NEW.recurso = 'CORRELATIVO' AND NEW.entrada > 0 AND EXISTS (SELECT 1 FROM public.fg_correlativo_rectificacion r
        WHERE r.serie = NEW.serie AND r.estado = 'EN_PROCESO' AND r.id IS DISTINCT FROM NEW.rectificacion_id
          AND r.nuevo_desde <= NEW.numero_hasta AND r.nuevo_hasta >= NEW.numero_desde) THEN
        RAISE EXCEPTION 'RANGO_RESERVADO_RECTIFICACION';
    END IF;
    RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER fg_central_guardia_rectificacion BEFORE INSERT ON public.fg_almacen_central_movimiento
    FOR EACH ROW EXECUTE FUNCTION public.fg_central_guardia_rectificacion();

-- 4. Permiso: ningun perfil lo recibe ------------------------------------------------------------------------
INSERT INTO public.fg_permiso (clave, nombre, modulo, descripcion, activo) VALUES
    ('FAREGAS_CORRELATIVOS_RECTIFICAR', 'Rectificar correlativos', 'FAREGAS',
        'Corrige un rango de correlativos mal registrado, con la anulacion de sus certificados y comprobantes. Requiere el submodulo Correlativos', true)
ON CONFLICT (clave) DO NOTHING;

-- 5. Privilegios: las mismas cuentas que hoy escriben rangos -----------------------------------------------------
DO $acl$
DECLARE
    cuenta text;
BEGIN
    REVOKE ALL ON FUNCTION public.fg_corr_rect_guardia(), public.fg_corr_rect_documento_guardia(), public.fg_central_guardia_rectificacion() FROM PUBLIC;
    FOR cuenta IN
        SELECT DISTINCT r.rolname FROM pg_class t CROSS JOIN LATERAL aclexplode(COALESCE(t.relacl, acldefault('r', t.relowner))) a
            JOIN pg_roles r ON r.oid = a.grantee
        WHERE t.oid = 'public.fg_correlativo_certificado_sede'::regclass AND a.privilege_type = 'INSERT' AND r.rolname <> current_user
    LOOP
        EXECUTE format('GRANT SELECT, INSERT, UPDATE ON public.fg_correlativo_rectificacion, public.fg_correlativo_rectificacion_documento TO %I', cuenta);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE (nuevo_rango_id) ON public.fg_correlativo_rectificacion_tramo TO %I', cuenta);
        EXECUTE format('GRANT SELECT, INSERT ON public.fg_correlativo_rectificacion_evento TO %I', cuenta);
    END LOOP;
END;
$acl$;

COMMENT ON TABLE public.fg_correlativo_rectificacion IS 'FAREGAS_RECTIFICACION022';
COMMIT;

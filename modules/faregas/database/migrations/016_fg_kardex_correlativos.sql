-- FAREGAS 016: correlativos DG por sede y tipo, kardex, reservas y alertas de stock.
--
-- Incremental e idempotente: puede ejecutarse dos veces sin cambiar el resultado.
-- Solo toca objetos fg_* de FAREGAS. No modifica fg_certificado, no renumera, no elimina y no
-- asigna ningun codigo DG a los rangos existentes: quedan como "Mixto historico" (codigo_dg NULL).
-- Instalarla no cambia como emite ninguna sede. Cada sede empieza a usar rangos por tipo solo
-- cuando se activa desde Configuracion > Correlativos (fg_correlativo_sede_config).
-- Orden obligatorio: primero este SQL, despues el codigo.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path TO public, pg_catalog;

DO $pre$
BEGIN
    IF to_regclass('public.fg_correlativo_certificado_sede') IS NULL OR to_regclass('public.fg_tipo_certificado') IS NULL
       OR to_regclass('public.fg_certificado') IS NULL OR to_regclass('public.fg_permiso') IS NULL THEN
        RAISE EXCEPTION 'FG016_TABLAS_FAREGAS_AUSENTES';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'btree_gist') THEN
        RAISE EXCEPTION 'FG016_FALTA_BTREE_GIST';
    END IF;
END;
$pre$;

-- Huella de lo que no puede cambiar. Se compara al final, dentro de la misma transaccion.
LOCK TABLE public.fg_correlativo_certificado_sede IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE fg016_antes ON COMMIT DROP AS
SELECT (SELECT md5(coalesce(string_agg(concat_ws('|', id, planta_key, rango_inicio, rango_fin, numero_actual, estado,
            fecha_asignacion, fecha_cierre, observacion), ',' ORDER BY id), ''))
        FROM public.fg_correlativo_certificado_sede) AS rangos,
       (SELECT count(*) FROM public.fg_correlativo_certificado_sede) AS cantidad;

-- 1. Rangos -----------------------------------------------------------------------------------
ALTER TABLE public.fg_correlativo_certificado_sede
    ADD COLUMN IF NOT EXISTS tipo_certificado_clave varchar(30) REFERENCES public.fg_tipo_certificado(clave),
    ADD COLUMN IF NOT EXISTS codigo_dg varchar(2),
    ADD COLUMN IF NOT EXISTS fecha_recepcion date,
    ADD COLUMN IF NOT EXISTS responsable varchar(150),
    ADD COLUMN IF NOT EXISTS hojas integer,
    ADD COLUMN IF NOT EXISTS stickers integer,
    ADD COLUMN IF NOT EXISTS documento varchar(100),
    ADD COLUMN IF NOT EXISTS usuario_registro varchar(80),
    ADD COLUMN IF NOT EXISTS rango_origen_id bigint REFERENCES public.fg_correlativo_certificado_sede(id);

-- NULL (mixto) se cruza con todas las series; un codigo DG solo consigo mismo.
CREATE OR REPLACE FUNCTION public.fg_corr_serie(c text) RETURNS int4range
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog AS $$
    SELECT CASE WHEN c IS NULL THEN int4range(NULL, NULL)
        ELSE int4range(ascii(c) * 256 + ascii(substr(c, 2, 1)), ascii(c) * 256 + ascii(substr(c, 2, 1)), '[]') END
$$;

ALTER TABLE public.fg_correlativo_certificado_sede
    DROP CONSTRAINT IF EXISTS chk_corr_sede_cantidad,
    DROP CONSTRAINT IF EXISTS chk_corr_sede_estado,
    DROP CONSTRAINT IF EXISTS excl_fg_corr_sede_rango;

-- Los rangos por tipo usan VIGENTE y no ACTIVO: la version anterior del sistema solo consume ACTIVO,
-- de modo que nunca puede entregar un numero de un rango por tipo. uk_fg_corr_sede_activo se conserva.
DO $constraints$
DECLARE
    c record;
BEGIN
    FOR c IN SELECT * FROM (VALUES
        ('chk_corr_sede_cantidad_minima', 'CHECK (rango_fin - rango_inicio + 1 >= 1)'),
        ('chk_corr_sede_estado_serie', $x$CHECK ((codigo_dg IS NULL AND estado IN ('ACTIVO','AGOTADO','CERRADO'))
            OR (codigo_dg IS NOT NULL AND estado IN ('VIGENTE','AGOTADO','CERRADO','ANULADO')))$x$),
        ('chk_corr_sede_tipo_completo', $x$CHECK ((codigo_dg IS NULL) = (tipo_certificado_clave IS NULL))$x$),
        ('chk_corr_sede_recepcion', $x$CHECK (codigo_dg IS NULL OR (fecha_recepcion IS NOT NULL AND btrim(responsable) <> ''
            AND usuario_registro IS NOT NULL))$x$),
        ('chk_corr_sede_fisicos', 'CHECK (hojas >= 0 AND stickers >= 0)'),
        ('chk_corr_sede_anulado', $x$CHECK (estado <> 'ANULADO' OR fecha_cierre IS NOT NULL)$x$),
        ('excl_fg_corr_serie_numero', $x$EXCLUDE USING gist (public.fg_corr_serie(codigo_dg) WITH &&,
            int8range(rango_inicio, rango_fin, '[]') WITH &&)
            WHERE (estado <> 'ANULADO' AND (codigo_dg IS NOT NULL OR estado = 'ACTIVO'))$x$)
    ) v(nombre, definicion)
    LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_constraint
            WHERE conrelid = 'public.fg_correlativo_certificado_sede'::regclass AND conname = c.nombre) THEN
            EXECUTE format('ALTER TABLE public.fg_correlativo_certificado_sede ADD CONSTRAINT %I %s', c.nombre, c.definicion);
        END IF;
    END LOOP;
END;
$constraints$;

CREATE INDEX IF NOT EXISTS ix_fg_corr_sede_fifo ON public.fg_correlativo_certificado_sede
    (planta_key, codigo_dg, fecha_recepcion, rango_inicio, id) WHERE estado = 'VIGENTE';

CREATE OR REPLACE FUNCTION public.fg_corr_guardia() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'RANGO_NO_ELIMINABLE';
    ELSIF TG_OP = 'INSERT' THEN
        IF NEW.codigo_dg IS NULL THEN RAISE EXCEPTION 'RANGO_MIXTO_NO_PERMITIDO'; END IF;
        IF NOT EXISTS (SELECT 1 FROM public.fg_tipo_certificado t
            WHERE t.clave = NEW.tipo_certificado_clave AND t.codigo = NEW.codigo_dg) THEN
            RAISE EXCEPTION 'TIPO_NO_CORRESPONDE_AL_CODIGO_DG';
        END IF;
        IF NEW.numero_actual <> NEW.rango_inicio - 1 THEN RAISE EXCEPTION 'RANGO_NUEVO_CON_CONSUMO'; END IF;
        RETURN NEW;
    END IF;
    IF NEW.codigo_dg IS DISTINCT FROM OLD.codigo_dg OR NEW.tipo_certificado_clave IS DISTINCT FROM OLD.tipo_certificado_clave
       OR NEW.planta_key IS DISTINCT FROM OLD.planta_key THEN
        RAISE EXCEPTION 'SERIE_NO_MODIFICABLE';
    END IF;
    IF OLD.numero_actual >= OLD.rango_inicio AND NEW.rango_inicio <> OLD.rango_inicio THEN
        RAISE EXCEPTION 'RANGO_INICIO_BLOQUEADO';
    END IF;
    IF OLD.numero_actual >= OLD.rango_inicio AND NEW.numero_actual < OLD.numero_actual THEN
        RAISE EXCEPTION 'CONSUMO_NO_REVERSIBLE';
    END IF;
    IF OLD.codigo_dg IS NULL THEN
        IF NEW.rango_inicio < OLD.rango_inicio OR NEW.rango_fin > OLD.rango_fin THEN
            RAISE EXCEPTION 'RANGO_MIXTO_NO_AMPLIABLE';
        END IF;
    ELSE
        IF NEW.rango_inicio <> OLD.rango_inicio OR NEW.rango_fin <> OLD.rango_fin OR NEW.hojas IS DISTINCT FROM OLD.hojas
           OR NEW.stickers IS DISTINCT FROM OLD.stickers THEN
            RAISE EXCEPTION 'RECEPCION_NO_MODIFICABLE';
        END IF;
        IF NEW.numero_actual <> OLD.numero_actual
           AND current_setting('faregas.correlativo_dg', true) IS DISTINCT FROM OLD.codigo_dg::text THEN
            RAISE EXCEPTION 'CONSUMO_SIN_TIPO';
        END IF;
    END IF;
    IF OLD.estado IN ('CERRADO', 'ANULADO') AND NEW.estado <> OLD.estado THEN RAISE EXCEPTION 'RANGO_CERRADO_NO_EDITABLE'; END IF;
    RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER fg_corr_guardia BEFORE INSERT OR UPDATE OR DELETE ON public.fg_correlativo_certificado_sede
    FOR EACH ROW EXECUTE FUNCTION public.fg_corr_guardia();

-- 2. Configuracion ----------------------------------------------------------------------------
-- NULL = no configurado (no se controla ni se descuenta). 0 = configurado y no usa ese recurso.
CREATE TABLE IF NOT EXISTS public.fg_correlativo_tipo_config (
    tipo_certificado_clave varchar(30) PRIMARY KEY REFERENCES public.fg_tipo_certificado(clave),
    hojas_por_certificado smallint CHECK (hojas_por_certificado BETWEEN 0 AND 50),
    stickers_por_certificado smallint CHECK (stickers_por_certificado BETWEEN 0 AND 50),
    hojas_obligatorio boolean NOT NULL DEFAULT false,
    stickers_obligatorio boolean NOT NULL DEFAULT false,
    usuario varchar(80) NOT NULL,
    modificado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK (NOT hojas_obligatorio OR hojas_por_certificado IS NOT NULL),
    CHECK (NOT stickers_obligatorio OR stickers_por_certificado IS NOT NULL)
);

-- Sin fila = HISTORICO: la sede emite exactamente como antes de esta migracion.
CREATE TABLE IF NOT EXISTS public.fg_correlativo_sede_config (
    planta_key varchar(20) PRIMARY KEY REFERENCES public.fg_planta(key),
    modo varchar(12) NOT NULL CHECK (modo IN ('HISTORICO', 'POR_TIPO')),
    activaciones integer NOT NULL DEFAULT 1,
    motivo varchar(500) NOT NULL,
    usuario varchar(80) NOT NULL,
    modificado_en timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- 3. Saldos y kardex ---------------------------------------------------------------------------
-- serie = codigo DG o 'MIXTO'.
CREATE TABLE IF NOT EXISTS public.fg_correlativo_saldo (
    planta_key varchar(20) NOT NULL REFERENCES public.fg_planta(key),
    serie varchar(5) NOT NULL,
    recurso varchar(12) NOT NULL CHECK (recurso IN ('CORRELATIVO', 'HOJA', 'STICKER')),
    saldo bigint NOT NULL DEFAULT 0 CHECK (saldo >= 0),
    ciclo integer NOT NULL DEFAULT 0,
    nivel_alertado varchar(5) NOT NULL DEFAULT 'VERDE' CHECK (nivel_alertado IN ('VERDE', 'AMBAR', 'ROJO')),
    PRIMARY KEY (planta_key, serie, recurso)
);

CREATE TABLE IF NOT EXISTS public.fg_correlativo_movimiento (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    clave varchar(120) NOT NULL UNIQUE,
    planta_key varchar(20) NOT NULL REFERENCES public.fg_planta(key),
    serie varchar(5) NOT NULL,
    recurso varchar(12) NOT NULL CHECK (recurso IN ('CORRELATIVO', 'HOJA', 'STICKER')),
    tipo varchar(15) NOT NULL CHECK (tipo IN ('RECEPCION', 'SALDO_INICIAL', 'CONSUMO', 'ANULACION', 'AJUSTE',
        'PERDIDA', 'DETERIORO', 'INUTILIZACION', 'CIERRE', 'COMPENSACION')),
    entrada bigint NOT NULL DEFAULT 0 CHECK (entrada >= 0),
    salida bigint NOT NULL DEFAULT 0 CHECK (salida >= 0),
    saldo_anterior bigint NOT NULL,
    saldo_posterior bigint NOT NULL,
    rango_id bigint REFERENCES public.fg_correlativo_certificado_sede(id),
    certificado_id bigint REFERENCES public.fg_certificado(id),
    numero_desde bigint,
    numero_hasta bigint,
    movimiento_origen_id bigint REFERENCES public.fg_correlativo_movimiento(id),
    documento varchar(100),
    motivo varchar(500),
    usuario varchar(80) NOT NULL,
    registrado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK (saldo_posterior = saldo_anterior + entrada - salida AND saldo_posterior >= 0),
    CHECK (entrada = 0 OR salida = 0),
    CHECK (entrada + salida > 0 OR tipo = 'ANULACION'),
    CHECK (tipo NOT IN ('AJUSTE', 'PERDIDA', 'DETERIORO', 'INUTILIZACION', 'COMPENSACION') OR btrim(motivo) <> ''),
    CHECK (tipo <> 'COMPENSACION' OR movimiento_origen_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS ix_fg_corr_mov_serie ON public.fg_correlativo_movimiento (planta_key, serie, recurso, id DESC);
CREATE INDEX IF NOT EXISTS ix_fg_corr_mov_fecha ON public.fg_correlativo_movimiento (registrado_en DESC, id DESC);
CREATE INDEX IF NOT EXISTS ix_fg_corr_mov_certificado ON public.fg_correlativo_movimiento (certificado_id);
CREATE UNIQUE INDEX IF NOT EXISTS uk_fg_corr_mov_compensado ON public.fg_correlativo_movimiento (movimiento_origen_id)
    WHERE tipo = 'COMPENSACION';

-- El saldo lo calcula la base: la aplicacion solo informa entradas y salidas.
CREATE OR REPLACE FUNCTION public.fg_corr_aplicar_movimiento() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    INSERT INTO public.fg_correlativo_saldo (planta_key, serie, recurso)
        VALUES (NEW.planta_key, NEW.serie, NEW.recurso) ON CONFLICT DO NOTHING;
    SELECT saldo INTO NEW.saldo_anterior FROM public.fg_correlativo_saldo
        WHERE planta_key = NEW.planta_key AND serie = NEW.serie AND recurso = NEW.recurso FOR UPDATE;
    IF EXISTS (SELECT 1 FROM public.fg_correlativo_movimiento WHERE clave = NEW.clave) THEN RETURN NULL; END IF;
    NEW.saldo_posterior := NEW.saldo_anterior + NEW.entrada - NEW.salida;
    IF NEW.saldo_posterior < 0 THEN RAISE EXCEPTION 'SALDO_INSUFICIENTE'; END IF;
    UPDATE public.fg_correlativo_saldo SET saldo = NEW.saldo_posterior
        WHERE planta_key = NEW.planta_key AND serie = NEW.serie AND recurso = NEW.recurso;
    RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER fg_corr_aplicar_movimiento BEFORE INSERT ON public.fg_correlativo_movimiento
    FOR EACH ROW EXECUTE FUNCTION public.fg_corr_aplicar_movimiento();

CREATE OR REPLACE FUNCTION public.fg_corr_movimiento_inmutable() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    RAISE EXCEPTION 'MOVIMIENTO_INMUTABLE';
END;
$$;
CREATE OR REPLACE TRIGGER fg_corr_movimiento_inmutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.fg_correlativo_movimiento
    FOR EACH STATEMENT EXECUTE FUNCTION public.fg_corr_movimiento_inmutable();

-- Numeros retirados antes de emitirse. La fila vigente impide entregarlos o volver a recibirlos.
CREATE TABLE IF NOT EXISTS public.fg_correlativo_numero_inutilizado (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    rango_id bigint NOT NULL REFERENCES public.fg_correlativo_certificado_sede(id),
    serie varchar(5) NOT NULL,
    numero bigint NOT NULL,
    movimiento_id bigint NOT NULL REFERENCES public.fg_correlativo_movimiento(id),
    compensado_por_id bigint REFERENCES public.fg_correlativo_movimiento(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_fg_corr_inutilizado ON public.fg_correlativo_numero_inutilizado (serie, numero)
    WHERE compensado_por_id IS NULL;
CREATE INDEX IF NOT EXISTS ix_fg_corr_inutilizado_rango ON public.fg_correlativo_numero_inutilizado (rango_id, numero);

-- 4. Reservas -----------------------------------------------------------------------------------
-- Se reserva un cupo, no un numero. PENDIENTE = dinero u obligacion registrada sin stock disponible.
CREATE TABLE IF NOT EXISTS public.fg_correlativo_reserva (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    certificado_id bigint NOT NULL REFERENCES public.fg_certificado(id),
    planta_key varchar(20) NOT NULL REFERENCES public.fg_planta(key),
    serie varchar(5) NOT NULL,
    estado varchar(10) NOT NULL CHECK (estado IN ('ACTIVA', 'PENDIENTE', 'CONSUMIDA', 'LIBERADA')),
    hojas smallint CHECK (hojas >= 0),
    stickers smallint CHECK (stickers >= 0),
    origen varchar(15) NOT NULL,
    motivo varchar(200),
    usuario varchar(80) NOT NULL,
    creada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    actualizada_en timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_fg_corr_reserva_certificado ON public.fg_correlativo_reserva (certificado_id)
    WHERE estado <> 'LIBERADA';
CREATE INDEX IF NOT EXISTS ix_fg_corr_reserva_serie ON public.fg_correlativo_reserva (planta_key, serie, estado, id)
    WHERE estado IN ('ACTIVA', 'PENDIENTE');

-- 5. Alertas persistentes -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fg_correlativo_alerta (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    clave varchar(80) NOT NULL UNIQUE,
    planta_key varchar(20) NOT NULL REFERENCES public.fg_planta(key),
    serie varchar(5) NOT NULL,
    recurso varchar(12) NOT NULL,
    nivel varchar(5) NOT NULL CHECK (nivel IN ('AMBAR', 'ROJO')),
    ciclo integer NOT NULL,
    disponibles bigint NOT NULL,
    estado varchar(10) NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE', 'ENVIADA', 'OBSOLETA')),
    intentos integer NOT NULL DEFAULT 0,
    proximo_intento timestamptz NOT NULL DEFAULT clock_timestamp(),
    ultimo_error varchar(80),
    notificacion_id bigint REFERENCES public.fg_notificacion(id) ON DELETE SET NULL,
    creada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    enviada_en timestamptz
);
CREATE INDEX IF NOT EXISTS ix_fg_corr_alerta_pendiente ON public.fg_correlativo_alerta (proximo_intento) WHERE estado = 'PENDIENTE';

-- 6. Permisos ----------------------------------------------------------------------------------------
-- Se administran en Usuarios > Perfiles, igual que los demas. Los de operaciones sensibles nacen sin asignar.
-- Supervisor y Sistemas reciben los avisos solo como asignacion inicial: se concede unicamente al crear el
-- permiso, de modo que repetir este SQL no devuelve lo que se haya retirado desde la pantalla.
WITH nuevos AS (
    INSERT INTO public.fg_permiso (clave, nombre, modulo, descripcion, activo) VALUES
        ('FAREGAS_NOTIFICACION_CORRELATIVOS_RECIBIR', 'Recibir alertas de correlativos', 'FAREGAS',
            'Recibe en la campanita los avisos de stock bajo o agotado de sus sedes', true),
        ('FAREGAS_CORRELATIVOS_AJUSTAR', 'Correlativos: ajustes, perdidas, deterioros e inutilizaciones', 'FAREGAS',
            'Registra ajustes, perdidas, deterioros e inutilizaciones en el kardex. Requiere el submodulo Correlativos', true),
        ('FAREGAS_CORRELATIVOS_COMPENSAR', 'Correlativos: compensar movimientos', 'FAREGAS',
            'Corrige un movimiento del kardex con su compensacion. Requiere el submodulo Correlativos', true),
        ('FAREGAS_CORRELATIVOS_CERRAR', 'Correlativos: cerrar rangos y anular recepciones', 'FAREGAS',
            'Cierra rangos y anula recepciones sin uso. Requiere el submodulo Correlativos', true),
        ('FAREGAS_CORRELATIVOS_ACTIVAR', 'Correlativos: activar sedes y regularizar rangos mixtos', 'FAREGAS',
            'Activa o desactiva una sede y regulariza su rango mixto. Requiere el submodulo Correlativos', true),
        ('FAREGAS_CORRELATIVOS_CONFIGURAR', 'Correlativos: configurar hojas y stickers (todas las sedes)', 'FAREGAS',
            'Define cuantas hojas y stickers consume cada tipo, para todas las sedes. Requiere el submodulo Correlativos', true)
    ON CONFLICT (clave) DO NOTHING
    RETURNING clave
)
INSERT INTO public.fg_perfil_permiso (perfil_clave, permiso_clave)
SELECT p.clave, n.clave FROM public.fg_perfil p CROSS JOIN nuevos n
WHERE n.clave = 'FAREGAS_NOTIFICACION_CORRELATIVOS_RECIBIR' AND p.clave IN ('SUPERVISOR', 'SISTEMAS')
ON CONFLICT DO NOTHING;

-- 7. Privilegios ---------------------------------------------------------------------------------------
-- Se conceden a las mismas cuentas que hoy pueden escribir rangos, incluida la propietaria si ejecuta otra cuenta.
-- No se supone el nombre de ninguna.
DO $acl$
DECLARE
    cuenta text;
BEGIN
    REVOKE ALL ON FUNCTION public.fg_corr_aplicar_movimiento() FROM PUBLIC;
    FOR cuenta IN
        SELECT DISTINCT r.rolname FROM pg_class t CROSS JOIN LATERAL aclexplode(COALESCE(t.relacl, acldefault('r', t.relowner))) a
            JOIN pg_roles r ON r.oid = a.grantee
        WHERE t.oid = 'public.fg_correlativo_certificado_sede'::regclass AND a.privilege_type = 'INSERT' AND r.rolname <> current_user
    LOOP
        EXECUTE format('GRANT SELECT, INSERT, UPDATE ON public.fg_correlativo_tipo_config, public.fg_correlativo_sede_config TO %I', cuenta);
        EXECUTE format('GRANT SELECT, INSERT ON public.fg_correlativo_movimiento TO %I', cuenta);
        EXECUTE format('GRANT SELECT, UPDATE (ciclo, nivel_alertado) ON public.fg_correlativo_saldo TO %I', cuenta);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE (compensado_por_id) ON public.fg_correlativo_numero_inutilizado TO %I', cuenta);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE ON public.fg_correlativo_reserva, public.fg_correlativo_alerta TO %I', cuenta);
    END LOOP;
END;
$acl$;

COMMENT ON TABLE public.fg_correlativo_movimiento IS 'FAREGAS_KARDEX016';

DO $post$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM fg016_antes a WHERE a.cantidad = (SELECT count(*) FROM public.fg_correlativo_certificado_sede)
        AND a.rangos = (SELECT md5(coalesce(string_agg(concat_ws('|', id, planta_key, rango_inicio, rango_fin, numero_actual, estado,
            fecha_asignacion, fecha_cierre, observacion), ',' ORDER BY id), '')) FROM public.fg_correlativo_certificado_sede)
    ) THEN
        RAISE EXCEPTION 'FG016_RANGOS_ALTERADOS';
    END IF;
END;
$post$;
COMMIT;

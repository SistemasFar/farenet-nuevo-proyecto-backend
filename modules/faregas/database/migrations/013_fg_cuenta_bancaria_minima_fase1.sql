-- =============================================================================
-- FAREGAS — MIGRACIÓN BANCARIA MÍNIMA (FASE 1: DDL TRANSACCIONAL ADITIVO)
-- =============================================================================
-- Objetivo:
--   Resolver CUENTA_FAREGAS_NO_CONFIGURADA mediante estructuras propias fg_*
--   en la base compartida `inspeccion`, SIN ejecutar la migración 014,
--   SIN tocar ni bloquear tablas de FARENET, SIN eliminar FKs antiguas y
--   SIN modificar pagos históricos.
--
-- Compatibilidad: PostgreSQL 13, 14, 15, 16 y 17.
-- Ejecución:
--   psql -X -v ON_ERROR_STOP=1 -h <HOST> -U <ROL_PROPIETARIO_FG> -d inspeccion \
--        -f modules/faregas/database/migrations/013_fg_cuenta_bancaria_minima_fase1.sql
--
-- Paso siguiente obligatorio (fuera de transacción, cero bloqueos DML):
--   013_fg_cuenta_bancaria_minima_fase2_online.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '15s';
SET LOCAL search_path = pg_catalog, public;

-- 1. Maestro propio de cuentas bancarias autorizadas de FAREGAS
CREATE TABLE public.fg_cuenta_bancaria (
    key varchar(20) PRIMARY KEY CHECK (btrim(key) <> ''),
    empresa_key varchar(30) NOT NULL CHECK (empresa_key = 'FAREGAS')
        REFERENCES public.fg_empresa(key) ON UPDATE RESTRICT ON DELETE RESTRICT,
    entidad_key varchar(20) NOT NULL CHECK (btrim(entidad_key) <> ''),
    entidad_nombre text NOT NULL CHECK (btrim(entidad_nombre) <> ''),
    numero varchar(40) NOT NULL CHECK (numero ~ '^[0-9]+(-[0-9]+)*$'),
    numero_corto varchar(30) NOT NULL CHECK (numero_corto ~ '^[0-9]+$'),
    cci varchar(30) NOT NULL CHECK (cci ~ '^[0-9]+(-[0-9]+)*$' AND length(replace(cci, '-', '')) = 20),
    activo boolean NOT NULL DEFAULT false,
    creado_en timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- Garantiza a nivel de motor como máximo UNA cuenta activa para FAREGAS
CREATE UNIQUE INDEX ux_fg_cuenta_bancaria_activa
    ON public.fg_cuenta_bancaria (empresa_key) WHERE activo;

-- 2. Historial auditado de activación, rotación y desactivación de cuenta
CREATE TABLE public.fg_cuenta_bancaria_rotacion (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    fecha timestamptz NOT NULL DEFAULT clock_timestamp(),
    usuario name NOT NULL DEFAULT session_user,
    accion varchar(20) NOT NULL CHECK (accion IN ('ACTIVAR', 'ROTAR', 'DESACTIVAR')),
    cuenta_anterior varchar(20) REFERENCES public.fg_cuenta_bancaria(key) ON UPDATE RESTRICT ON DELETE RESTRICT,
    cuenta_nueva varchar(20) REFERENCES public.fg_cuenta_bancaria(key) ON UPDATE RESTRICT ON DELETE RESTRICT,
    motivo text,
    CONSTRAINT ck_fg_cuenta_bancaria_rotacion_accion CHECK (
        (accion = 'ACTIVAR' AND cuenta_anterior IS NULL AND cuenta_nueva IS NOT NULL)
        OR (accion = 'ROTAR' AND cuenta_anterior IS NOT NULL AND cuenta_nueva IS NOT NULL AND cuenta_anterior <> cuenta_nueva)
        OR (accion = 'DESACTIVAR' AND cuenta_anterior IS NOT NULL AND cuenta_nueva IS NULL)
    )
);

-- 3. Inmutabilidad del maestro y control estricto de altas/cambios de estado activo
CREATE OR REPLACE FUNCTION public.fg_preservar_cuenta_bancaria() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.activo IS TRUE THEN
            RAISE EXCEPTION 'FG_INSERTE_CUENTA_INACTIVA_Y_ACTIVE_CON_FUNCION';
        END IF;
        RETURN NEW;
    END IF;
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'FG_CUENTA_NO_ELIMINABLE_DESACTIVE_O_ROTE';
    END IF;
    IF ROW(OLD.key, OLD.empresa_key, OLD.entidad_key, OLD.entidad_nombre, OLD.numero, OLD.numero_corto, OLD.cci, OLD.creado_en)
       IS DISTINCT FROM
       ROW(NEW.key, NEW.empresa_key, NEW.entidad_key, NEW.entidad_nombre, NEW.numero, NEW.numero_corto, NEW.cci, NEW.creado_en) THEN
        RAISE EXCEPTION 'FG_CUENTA_INMUTABLE_REGISTRE_UNA_NUEVA';
    END IF;
    IF OLD.activo IS DISTINCT FROM NEW.activo
       AND current_setting('faregas.cuenta_rotacion_ctx', true) IS DISTINCT FROM '1' THEN
        RAISE EXCEPTION 'FG_USE_FUNCION_GESTIONAR_CUENTA_BANCARIA';
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.fg_preservar_cuenta_bancaria() FROM PUBLIC;

DROP TRIGGER IF EXISTS fg_preservar_cuenta_bancaria_trg ON public.fg_cuenta_bancaria;
CREATE TRIGGER fg_preservar_cuenta_bancaria_trg
    BEFORE INSERT OR UPDATE OR DELETE ON public.fg_cuenta_bancaria
    FOR EACH ROW EXECUTE FUNCTION public.fg_preservar_cuenta_bancaria();

-- 3b. Inmutabilidad append-only del historial de rotaciones bancarias
CREATE OR REPLACE FUNCTION public.fg_preservar_rotacion_cuenta() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RAISE EXCEPTION 'FG_ROTACION_CUENTA_INMUTABLE';
END;
$$;
REVOKE ALL ON FUNCTION public.fg_preservar_rotacion_cuenta() FROM PUBLIC;

DROP TRIGGER IF EXISTS fg_preservar_rotacion_cuenta_trg ON public.fg_cuenta_bancaria_rotacion;
CREATE TRIGGER fg_preservar_rotacion_cuenta_trg
    BEFORE UPDATE OR DELETE ON public.fg_cuenta_bancaria_rotacion
    FOR EACH ROW EXECUTE FUNCTION public.fg_preservar_rotacion_cuenta();

-- 4. Procedimiento auditado compare-and-set para ACTIVAR, ROTAR o DESACTIVAR cuenta
CREATE OR REPLACE FUNCTION public.fg_gestionar_cuenta_bancaria(
    p_cuenta_esperada text,
    p_cuenta_nueva text,
    p_motivo text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_actual text;
    v_accion varchar(20);
BEGIN
    LOCK TABLE public.fg_cuenta_bancaria IN SHARE ROW EXCLUSIVE MODE;
    SELECT key INTO v_actual
    FROM public.fg_cuenta_bancaria
    WHERE empresa_key = 'FAREGAS' AND activo IS TRUE;

    IF v_actual IS DISTINCT FROM p_cuenta_esperada THEN
        RAISE EXCEPTION 'FG_CUENTA_ACTIVA_CAMBIO';
    END IF;

    IF (p_cuenta_esperada IS NULL AND p_cuenta_nueva IS NULL)
       OR (p_cuenta_esperada IS NOT NULL AND p_cuenta_esperada = p_cuenta_nueva) THEN
        RAISE EXCEPTION 'FG_ROTACION_SIN_CAMBIO';
    END IF;

    IF p_cuenta_nueva IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.fg_cuenta_bancaria
        WHERE key = p_cuenta_nueva AND empresa_key = 'FAREGAS' AND activo IS FALSE
    ) THEN
        RAISE EXCEPTION 'FG_CUENTA_NUEVA_NO_CONFIGURADA';
    END IF;

    PERFORM set_config('faregas.cuenta_rotacion_ctx', '1', true);

    IF v_actual IS NOT NULL THEN
        UPDATE public.fg_cuenta_bancaria SET activo = FALSE WHERE key = v_actual;
    END IF;
    IF p_cuenta_nueva IS NOT NULL THEN
        UPDATE public.fg_cuenta_bancaria SET activo = TRUE WHERE key = p_cuenta_nueva;
    END IF;

    v_accion := CASE
        WHEN v_actual IS NULL AND p_cuenta_nueva IS NOT NULL THEN 'ACTIVAR'
        WHEN v_actual IS NOT NULL AND p_cuenta_nueva IS NULL THEN 'DESACTIVAR'
        ELSE 'ROTAR'
    END;

    INSERT INTO public.fg_cuenta_bancaria_rotacion (usuario, accion, cuenta_anterior, cuenta_nueva, motivo)
    VALUES (session_user, v_accion, v_actual, p_cuenta_nueva, NULLIF(btrim(COALESCE(p_motivo, '')), ''));
END;
$$;
REVOKE ALL ON FUNCTION public.fg_gestionar_cuenta_bancaria(text, text, text) FROM PUBLIC;

-- 5. Columnas aditivas en fg_pago (O(1) en metadatos; NOT VALID evita escanear bajo AccessExclusiveLock)
--    NO modifica filas históricas ni elimina las FKs antiguas fk_fg_pago_cuenta / fk_fg_pago_entidad.
ALTER TABLE public.fg_pago
    ADD COLUMN cuenta_bancaria_key varchar(20),
    ADD COLUMN entidad_bancaria_key_snapshot varchar(20),
    ADD COLUMN entidad_bancaria_nombre_snapshot text;

ALTER TABLE public.fg_pago
    ADD CONSTRAINT fk_fg_pago_cuenta_bancaria
        FOREIGN KEY (cuenta_bancaria_key)
        REFERENCES public.fg_cuenta_bancaria(key)
        ON UPDATE RESTRICT ON DELETE RESTRICT NOT VALID,
    ADD CONSTRAINT ck_fg_pago_cuenta_bancaria
        CHECK (
            (cuenta_bancaria_key IS NULL
                AND entidad_bancaria_key_snapshot IS NULL
                AND entidad_bancaria_nombre_snapshot IS NULL)
            OR
            (cuenta_bancaria_key IS NOT NULL
                AND entidad_bancaria_key_snapshot IS NOT NULL
                AND entidad_bancaria_nombre_snapshot IS NOT NULL
                AND tipocontado_key IS NOT DISTINCT FROM 'banco'
                AND cuentacorriente_key IS NULL
                AND entidadfinanciera_key IS NULL)
        ) NOT VALID;

-- 6. Trigger de integridad bancaria para pagos nuevos e inmutabilidad histórica
CREATE OR REPLACE FUNCTION public.fg_validar_cuenta_pago() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    cuenta public.fg_cuenta_bancaria%ROWTYPE;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        -- Permitir propagación interna ON UPDATE CASCADE de FKs legacy de FARENET
        -- (pg_trigger_depth() > 1) para no interferir jamás con catálogos compartidos.
        IF pg_trigger_depth() > 1
           AND OLD.cuenta_bancaria_key IS NULL
           AND NEW.cuenta_bancaria_key IS NULL
           AND OLD.entidad_bancaria_key_snapshot IS NULL
           AND NEW.entidad_bancaria_key_snapshot IS NULL
           AND OLD.entidad_bancaria_nombre_snapshot IS NULL
           AND NEW.entidad_bancaria_nombre_snapshot IS NULL
           AND OLD.tipocontado_key IS NOT DISTINCT FROM NEW.tipocontado_key
           AND ROW(OLD.nrooperacionbanco, OLD.fechdeposito) IS NOT DISTINCT FROM ROW(NEW.nrooperacionbanco, NEW.fechdeposito) THEN
            RETURN NEW;
        END IF;
        IF ROW(OLD.cuentacorriente_key, OLD.entidadfinanciera_key,
               OLD.cuenta_bancaria_key, OLD.entidad_bancaria_key_snapshot, OLD.entidad_bancaria_nombre_snapshot)
           IS DISTINCT FROM
           ROW(NEW.cuentacorriente_key, NEW.entidadfinanciera_key,
               NEW.cuenta_bancaria_key, NEW.entidad_bancaria_key_snapshot, NEW.entidad_bancaria_nombre_snapshot)
           OR (OLD.tipocontado_key IS DISTINCT FROM NEW.tipocontado_key
               AND (OLD.tipocontado_key = 'banco' OR NEW.tipocontado_key = 'banco'
                    OR OLD.cuentacorriente_key IS NOT NULL OR OLD.entidadfinanciera_key IS NOT NULL))
           OR ((OLD.tipocontado_key = 'banco' OR OLD.cuentacorriente_key IS NOT NULL OR OLD.entidadfinanciera_key IS NOT NULL)
               AND ROW(OLD.nrooperacionbanco, OLD.fechdeposito)
                   IS DISTINCT FROM ROW(NEW.nrooperacionbanco, NEW.fechdeposito)) THEN
            RAISE EXCEPTION 'FG_PAGO_DATOS_BANCARIOS_INMUTABLES';
        END IF;
        RETURN NEW;
    END IF;

    -- INSERT: nuevos pagos no deben escribir columnas bancarias legacy de FARENET
    IF NEW.cuentacorriente_key IS NOT NULL OR NEW.entidadfinanciera_key IS NOT NULL THEN
        RAISE EXCEPTION 'CUENTA_BANCARIA_INVALIDA';
    END IF;

    IF NEW.tipocontado_key IS DISTINCT FROM 'banco' THEN
        RETURN NEW;
    END IF;

    IF btrim(COALESCE(NEW.nrooperacionbanco, '')) = '' OR NEW.fechdeposito IS NULL THEN
        RAISE EXCEPTION 'DATOS_BANCO_INCOMPLETOS';
    END IF;

    SELECT * INTO cuenta
    FROM public.fg_cuenta_bancaria
    WHERE empresa_key = 'FAREGAS' AND activo IS TRUE
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'CUENTA_FAREGAS_NO_CONFIGURADA';
    END IF;

    IF NEW.cuenta_bancaria_key IS DISTINCT FROM cuenta.key
       OR NEW.entidad_bancaria_key_snapshot IS DISTINCT FROM cuenta.entidad_key
       OR NEW.entidad_bancaria_nombre_snapshot IS DISTINCT FROM cuenta.entidad_nombre THEN
        RAISE EXCEPTION 'CUENTA_BANCARIA_INVALIDA';
    END IF;

    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.fg_validar_cuenta_pago() FROM PUBLIC;

DROP TRIGGER IF EXISTS fg_validar_cuenta_pago_trg ON public.fg_pago;
CREATE TRIGGER fg_validar_cuenta_pago_trg
    BEFORE INSERT OR UPDATE OF tipocontado_key, cuentacorriente_key, entidadfinanciera_key,
        cuenta_bancaria_key, entidad_bancaria_key_snapshot, entidad_bancaria_nombre_snapshot,
        nrooperacionbanco, fechdeposito
    ON public.fg_pago FOR EACH ROW EXECUTE FUNCTION public.fg_validar_cuenta_pago();

-- 7. Privilegios mínimos para PUBLIC y rol aplicativo (sin tocar tablas de FARENET)
REVOKE ALL ON TABLE public.fg_cuenta_bancaria FROM PUBLIC;
REVOKE ALL ON TABLE public.fg_cuenta_bancaria_rotacion FROM PUBLIC;
REVOKE ALL ON SEQUENCE public.fg_cuenta_bancaria_rotacion_id_seq FROM PUBLIC;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'faregas_app_user') THEN
        REVOKE ALL ON TABLE public.fg_cuenta_bancaria FROM faregas_app_user;
        GRANT SELECT ON TABLE public.fg_cuenta_bancaria TO faregas_app_user;
        REVOKE ALL ON TABLE public.fg_cuenta_bancaria_rotacion FROM faregas_app_user;
        REVOKE ALL ON SEQUENCE public.fg_cuenta_bancaria_rotacion_id_seq FROM faregas_app_user;
        REVOKE ALL ON FUNCTION public.fg_preservar_cuenta_bancaria() FROM faregas_app_user;
        REVOKE ALL ON FUNCTION public.fg_preservar_rotacion_cuenta() FROM faregas_app_user;
        REVOKE ALL ON FUNCTION public.fg_gestionar_cuenta_bancaria(text, text, text) FROM faregas_app_user;
        REVOKE ALL ON FUNCTION public.fg_validar_cuenta_pago() FROM faregas_app_user;
    END IF;
END
$$;

COMMIT;


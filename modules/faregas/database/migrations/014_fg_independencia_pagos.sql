BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, public;

LOCK TABLE public.fg_credito, public.fg_debito, public.fg_facturacion,
    public.fg_operacion_comercial, public.fg_orden_pago, public.fg_pago
    IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE public.fg_forma_pago (key text PRIMARY KEY, nombre text);
CREATE TABLE public.fg_tarjeta_pago (key text PRIMARY KEY, nombre text);
CREATE TABLE public.fg_tipo_contado_pago (key text PRIMARY KEY);
CREATE TABLE public.fg_moneda_pago (key text PRIMARY KEY);

-- Lectura de origen una sola vez. Las FKs nuevas se validan contra las filas existentes.
INSERT INTO public.fg_forma_pago SELECT key, nombre FROM public.formapago;
INSERT INTO public.fg_tarjeta_pago SELECT key, nombre FROM public.tarjeta;
INSERT INTO public.fg_tipo_contado_pago SELECT key FROM public.tipocontado;
INSERT INTO public.fg_moneda_pago SELECT key FROM public.moneda;

DO $catalogos$
BEGIN
    IF NOT EXISTS (SELECT FROM public.fg_moneda_pago WHERE key='sol')
       OR (SELECT count(*) FROM public.fg_forma_pago WHERE key IN ('contado','credito')) <> 2
       OR (SELECT count(*) FROM public.fg_tipo_contado_pago WHERE key IN ('efectivo','tarjeta','banco')) <> 3 THEN
        RAISE EXCEPTION 'FG_CATALOGOS_PAGO_INCOMPLETOS';
    END IF;
END
$catalogos$;

ALTER TABLE public.fg_pago
    ADD COLUMN entidad_bancaria_nombre_legacy text,
    ADD COLUMN numero_cuenta_legacy text;

UPDATE public.fg_pago p
SET entidad_bancaria_nombre_legacy = (
        SELECT e.nombre FROM public.entidadfinanciera e WHERE e.key = p.entidadfinanciera_key),
    numero_cuenta_legacy = (
        SELECT c.nroctacorriente FROM public.cuentacorriente c WHERE c.key = p.cuentacorriente_key)
WHERE p.entidadfinanciera_key IS NOT NULL OR p.cuentacorriente_key IS NOT NULL;

-- Valide las FKs propias antes de retirar las externas.
ALTER TABLE public.fg_pago
    ADD CONSTRAINT fk_fg_pago_moneda_propia FOREIGN KEY (moneda_key) REFERENCES public.fg_moneda_pago(key) ON UPDATE CASCADE ON DELETE RESTRICT,
    ADD CONSTRAINT fk_fg_pago_tarjeta_propia FOREIGN KEY (tarjeta_key) REFERENCES public.fg_tarjeta_pago(key) ON UPDATE CASCADE ON DELETE RESTRICT,
    ADD CONSTRAINT fk_fg_pago_tipo_contado_propia FOREIGN KEY (tipocontado_key) REFERENCES public.fg_tipo_contado_pago(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE public.fg_orden_pago
    ADD CONSTRAINT fk_fg_orden_pago_formapago_propia FOREIGN KEY (formapago_key) REFERENCES public.fg_forma_pago(key) ON UPDATE CASCADE ON DELETE RESTRICT,
    ADD CONSTRAINT fk_fg_orden_pago_moneda_propia FOREIGN KEY (moneda_key) REFERENCES public.fg_moneda_pago(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE public.fg_operacion_comercial
    ADD CONSTRAINT fk_fg_operacion_moneda_propia FOREIGN KEY (moneda_key) REFERENCES public.fg_moneda_pago(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE public.fg_facturacion
    ADD CONSTRAINT fk_fg_facturacion_moneda_propia FOREIGN KEY (moneda_key) REFERENCES public.fg_moneda_pago(key) ON UPDATE CASCADE;

ALTER TABLE public.fg_credito
    ADD CONSTRAINT fk_fg_credito_moneda_propia FOREIGN KEY (moneda_key) REFERENCES public.fg_moneda_pago(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE public.fg_debito
    ADD CONSTRAINT fk_fg_debito_moneda_propia FOREIGN KEY (moneda_key) REFERENCES public.fg_moneda_pago(key) ON UPDATE CASCADE ON DELETE RESTRICT;

CREATE OR REPLACE FUNCTION public.fg_validar_cuenta_pago() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    cuenta public.fg_cuenta_bancaria%ROWTYPE;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF ROW(OLD.cuentacorriente_key, OLD.entidadfinanciera_key, OLD.cuenta_bancaria_key,
               OLD.entidad_bancaria_key_snapshot, OLD.entidad_bancaria_nombre_snapshot,
               OLD.entidad_bancaria_nombre_legacy, OLD.numero_cuenta_legacy)
           IS DISTINCT FROM
           ROW(NEW.cuentacorriente_key, NEW.entidadfinanciera_key, NEW.cuenta_bancaria_key,
               NEW.entidad_bancaria_key_snapshot, NEW.entidad_bancaria_nombre_snapshot,
               NEW.entidad_bancaria_nombre_legacy, NEW.numero_cuenta_legacy)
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
    IF NEW.cuentacorriente_key IS NOT NULL OR NEW.entidadfinanciera_key IS NOT NULL
       OR NEW.entidad_bancaria_nombre_legacy IS NOT NULL OR NEW.numero_cuenta_legacy IS NOT NULL THEN
        RAISE EXCEPTION 'CUENTA_BANCARIA_INVALIDA';
    END IF;
    IF NEW.tipocontado_key IS DISTINCT FROM 'banco' THEN RETURN NEW; END IF;
    SELECT * INTO cuenta FROM public.fg_cuenta_bancaria
    WHERE empresa_key = 'FAREGAS' AND activo IS TRUE FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'CUENTA_FAREGAS_NO_CONFIGURADA'; END IF;
    IF NEW.cuenta_bancaria_key IS DISTINCT FROM cuenta.key
       OR NEW.entidad_bancaria_key_snapshot IS DISTINCT FROM cuenta.entidad_key
       OR NEW.entidad_bancaria_nombre_snapshot IS DISTINCT FROM cuenta.entidad_nombre THEN
        RAISE EXCEPTION 'CUENTA_BANCARIA_INVALIDA';
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.fg_validar_cuenta_pago() FROM PUBLIC;

CREATE OR REPLACE TRIGGER fg_validar_cuenta_pago_trg
    BEFORE INSERT OR UPDATE OF tipocontado_key, cuentacorriente_key, entidadfinanciera_key,
        cuenta_bancaria_key, entidad_bancaria_key_snapshot, entidad_bancaria_nombre_snapshot,
        entidad_bancaria_nombre_legacy, numero_cuenta_legacy, nrooperacionbanco, fechdeposito
    ON public.fg_pago FOR EACH ROW EXECUTE FUNCTION public.fg_validar_cuenta_pago();

CREATE TABLE public.fg_cuenta_bancaria_rotacion (
    fecha timestamptz NOT NULL DEFAULT clock_timestamp(),
    usuario name NOT NULL,
    cuenta_anterior varchar(20) REFERENCES public.fg_cuenta_bancaria(key) ON DELETE RESTRICT,
    cuenta_nueva varchar(20) NOT NULL REFERENCES public.fg_cuenta_bancaria(key) ON DELETE RESTRICT
);

CREATE FUNCTION public.fg_preservar_cuenta_bancaria() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF ROW(OLD.key, OLD.empresa_key, OLD.entidad_key, OLD.entidad_nombre, OLD.numero, OLD.numero_corto, OLD.cci)
       IS DISTINCT FROM
       ROW(NEW.key, NEW.empresa_key, NEW.entidad_key, NEW.entidad_nombre, NEW.numero, NEW.numero_corto, NEW.cci) THEN
        RAISE EXCEPTION 'FG_CUENTA_INMUTABLE_REGISTRE_UNA_NUEVA';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER fg_preservar_cuenta_bancaria_trg
    BEFORE UPDATE ON public.fg_cuenta_bancaria
    FOR EACH ROW EXECUTE FUNCTION public.fg_preservar_cuenta_bancaria();
REVOKE ALL ON FUNCTION public.fg_preservar_cuenta_bancaria() FROM PUBLIC;

CREATE FUNCTION public.fg_rotar_cuenta_bancaria(esperada text, nueva text) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actual text;
BEGIN
    LOCK TABLE public.fg_cuenta_bancaria IN SHARE ROW EXCLUSIVE MODE;
    SELECT key INTO actual FROM public.fg_cuenta_bancaria WHERE empresa_key = 'FAREGAS' AND activo IS TRUE;
    IF actual IS DISTINCT FROM esperada OR actual IS NOT DISTINCT FROM nueva THEN
        RAISE EXCEPTION 'FG_CUENTA_ACTIVA_CAMBIO';
    END IF;
    IF NOT EXISTS (SELECT FROM public.fg_cuenta_bancaria WHERE key = nueva AND empresa_key = 'FAREGAS' AND activo IS FALSE) THEN
        RAISE EXCEPTION 'FG_CUENTA_NUEVA_NO_CONFIGURADA';
    END IF;
    UPDATE public.fg_cuenta_bancaria SET activo = FALSE WHERE key = actual;
    UPDATE public.fg_cuenta_bancaria SET activo = TRUE WHERE key = nueva;
    INSERT INTO public.fg_cuenta_bancaria_rotacion(usuario, cuenta_anterior, cuenta_nueva)
    VALUES (session_user, actual, nueva);
END;
$$;
REVOKE ALL ON FUNCTION public.fg_rotar_cuenta_bancaria(text,text) FROM PUBLIC;

-- Reserve el retiro de FKs externas para el final de la transacción.
ALTER TABLE public.fg_pago
    DROP CONSTRAINT fk_fg_pago_cuenta,
    DROP CONSTRAINT fk_fg_pago_entidad,
    DROP CONSTRAINT fk_fg_pago_moneda,
    DROP CONSTRAINT fk_fg_pago_tarjeta,
    DROP CONSTRAINT fk_fg_pago_tipo_contado;

ALTER TABLE public.fg_orden_pago
    DROP CONSTRAINT fk_fg_orden_pago_formapago,
    DROP CONSTRAINT fk_fg_orden_pago_moneda;

ALTER TABLE public.fg_operacion_comercial
    DROP CONSTRAINT fk_fg_operacion_moneda;

ALTER TABLE public.fg_facturacion
    DROP CONSTRAINT fk_fg_facturacion_moneda;

ALTER TABLE public.fg_credito
    DROP CONSTRAINT fk_fg_credito_moneda;

ALTER TABLE public.fg_debito
    DROP CONSTRAINT fk_fg_debito_moneda;

DO $corte$
BEGIN
    IF EXISTS (
        SELECT FROM pg_constraint
        WHERE contype='f'
          AND conrelid IN ('public.fg_pago'::regclass, 'public.fg_orden_pago'::regclass,
              'public.fg_operacion_comercial'::regclass, 'public.fg_facturacion'::regclass,
              'public.fg_credito'::regclass, 'public.fg_debito'::regclass)
          AND confrelid IN ('public.cuentacorriente'::regclass, 'public.entidadfinanciera'::regclass,
              'public.moneda'::regclass, 'public.formapago'::regclass,
              'public.tarjeta'::regclass, 'public.tipocontado'::regclass)
    ) THEN
        RAISE EXCEPTION 'FG_PAGOS_CON_DEPENDENCIAS_EXTERNAS';
    END IF;
END
$corte$;

COMMIT;

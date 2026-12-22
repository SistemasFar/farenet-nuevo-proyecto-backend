-- Fase aditiva. Aplicar 014 antes de activar el backend de esta entrega.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.fg_cuenta_bancaria (
    key varchar(20) PRIMARY KEY CHECK (btrim(key) <> ''),
    empresa_key varchar(30) NOT NULL CHECK (empresa_key = 'FAREGAS')
        REFERENCES public.fg_empresa(key) ON UPDATE RESTRICT ON DELETE RESTRICT,
    entidad_key varchar(20) NOT NULL CHECK (btrim(entidad_key) <> ''),
    entidad_nombre text NOT NULL CHECK (btrim(entidad_nombre) <> ''),
    numero varchar(40) NOT NULL CHECK (numero ~ '^[0-9]+(-[0-9]+)*$'),
    numero_corto varchar(30) NOT NULL CHECK (numero_corto ~ '^[0-9]+$'),
    cci varchar(30) NOT NULL CHECK (cci ~ '^[0-9]+(-[0-9]+)*$' AND length(replace(cci, '-', '')) = 20),
    activo boolean NOT NULL DEFAULT false
);

CREATE UNIQUE INDEX ux_fg_cuenta_bancaria_activa
    ON public.fg_cuenta_bancaria (empresa_key) WHERE activo;

ALTER TABLE public.fg_pago
    ADD COLUMN cuenta_bancaria_key varchar(20) REFERENCES public.fg_cuenta_bancaria(key)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
    ADD COLUMN entidad_bancaria_key_snapshot varchar(20),
    ADD COLUMN entidad_bancaria_nombre_snapshot text,
    ADD CONSTRAINT ck_fg_pago_cuenta_bancaria
        CHECK (
            (cuenta_bancaria_key IS NULL AND entidad_bancaria_key_snapshot IS NULL
                AND entidad_bancaria_nombre_snapshot IS NULL)
            OR
            (cuenta_bancaria_key IS NOT NULL AND entidad_bancaria_key_snapshot IS NOT NULL
                AND entidad_bancaria_nombre_snapshot IS NOT NULL
                AND tipocontado_key IS NOT DISTINCT FROM 'banco'
                AND cuentacorriente_key IS NULL AND entidadfinanciera_key IS NULL)
        );

CREATE INDEX ix_fg_pago_cuenta_bancaria
    ON public.fg_pago (cuenta_bancaria_key) WHERE cuenta_bancaria_key IS NOT NULL;

CREATE FUNCTION public.fg_validar_cuenta_pago() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    cuenta public.fg_cuenta_bancaria%ROWTYPE;
BEGIN
    IF NEW.cuenta_bancaria_key IS NULL THEN RETURN NEW; END IF;
    SELECT * INTO cuenta FROM public.fg_cuenta_bancaria
    WHERE empresa_key = 'FAREGAS' AND activo IS TRUE FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'CUENTA_FAREGAS_NO_CONFIGURADA'; END IF;
    IF NEW.cuenta_bancaria_key IS DISTINCT FROM cuenta.key
        OR NEW.entidad_bancaria_key_snapshot IS DISTINCT FROM cuenta.entidad_key
        OR NEW.entidad_bancaria_nombre_snapshot IS DISTINCT FROM cuenta.entidad_nombre
    THEN
        RAISE EXCEPTION 'CUENTA_BANCARIA_INVALIDA';
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.fg_validar_cuenta_pago() FROM PUBLIC;

CREATE TRIGGER fg_validar_cuenta_pago_trg
    BEFORE INSERT OR UPDATE OF cuenta_bancaria_key, entidad_bancaria_key_snapshot, entidad_bancaria_nombre_snapshot
    ON public.fg_pago FOR EACH ROW EXECUTE FUNCTION public.fg_validar_cuenta_pago();

COMMIT;

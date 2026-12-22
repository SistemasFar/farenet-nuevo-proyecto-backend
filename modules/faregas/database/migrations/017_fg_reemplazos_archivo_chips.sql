-- FAREGAS 017: reemplazo de certificados por rectificacion o duplicado, material por conciliar, archivo de rangos y chips largos.
--
-- Incremental e idempotente: puede ejecutarse dos veces sin cambiar el resultado. Requiere la 016 instalada.
-- Solo toca objetos fg_* de FAREGAS. No renumera, no elimina, no activa sedes, no consume correlativos y no
-- asigna permisos. El codigo anterior sigue funcionando con esta migracion instalada.
-- Orden obligatorio: primero este SQL, despues el codigo.

-- Lectura estable: la comparacion final solo ve lo que cambie esta migracion, no las ventas que ocurran a la vez.
BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path TO public, pg_catalog;

DO $pre$
BEGIN
    IF to_regclass('public.fg_correlativo_alerta') IS NULL
       OR obj_description(to_regclass('public.fg_correlativo_movimiento'), 'pg_class') IS DISTINCT FROM 'FAREGAS_KARDEX016' THEN
        RAISE EXCEPTION 'FG017_REQUIERE_016';
    END IF;
    IF to_regclass('public.fg_certificado_version') IS NULL OR to_regclass('public.fg_certificado_duplicado') IS NULL
       OR to_regclass('public.fg_certificado_gnv') IS NULL THEN
        RAISE EXCEPTION 'FG017_TABLAS_FAREGAS_AUSENTES';
    END IF;
    IF to_regclass('public.fg_certificado_reemplazo') IS NOT NULL
       AND obj_description(to_regclass('public.fg_certificado_reemplazo'), 'pg_class') IS DISTINCT FROM 'FAREGAS_REEMPLAZO017' THEN
        RAISE EXCEPTION 'FG017_NOMBRE_OCUPADO';
    END IF;
    IF to_regclass('public.fg_correlativo_material_pendiente') IS NOT NULL
       AND obj_description(to_regclass('public.fg_correlativo_material_pendiente'), 'pg_class') IS DISTINCT FROM 'FAREGAS_MATERIAL017' THEN
        RAISE EXCEPTION 'FG017_NOMBRE_OCUPADO';
    END IF;
END;
$pre$;

-- Huella de lo que no puede cambiar. Se compara al final, dentro de la misma transaccion.
LOCK TABLE public.fg_certificado, public.fg_correlativo_certificado_sede IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE fg017_antes ON COMMIT DROP AS
SELECT (SELECT md5(coalesce(string_agg(concat_ws('|', id, planta_key, rango_inicio, rango_fin, numero_actual, estado, codigo_dg),
            ',' ORDER BY id), '')) FROM public.fg_correlativo_certificado_sede) AS rangos,
       (SELECT md5(coalesce(string_agg(concat_ws('|', id, numero_certificado, estado), ',' ORDER BY id), ''))
            FROM public.fg_certificado) AS certificados,
       (SELECT md5(coalesce(string_agg(concat_ws('|', certificado_id, numero_chip), ',' ORDER BY certificado_id), ''))
            FROM public.fg_certificado_gnv) AS chips,
       (SELECT md5(coalesce(string_agg(concat_ws('|', planta_key, serie, recurso, saldo), ',' ORDER BY planta_key, serie, recurso), '')) FROM public.fg_correlativo_saldo) AS saldos,
       (SELECT md5(coalesce(string_agg(concat_ws('|', id, clave, entrada, salida, saldo_posterior), ',' ORDER BY id), '')) FROM public.fg_correlativo_movimiento) AS movimientos,
       (SELECT md5(coalesce(string_agg(concat_ws('|', id, certificado_id, serie, estado), ',' ORDER BY id), '')) FROM public.fg_correlativo_reserva) AS reservas,
       (SELECT md5(coalesce(string_agg(concat_ws('|', planta_key, modo, activaciones), ',' ORDER BY planta_key), '')) FROM public.fg_correlativo_sede_config) AS sedes,
       (SELECT md5(coalesce(string_agg(concat_ws('|', id, orden_pago_id, importe, estado), ',' ORDER BY id), '')) FROM public.fg_pago) AS pagos,
       (SELECT md5(coalesce(string_agg(concat_ws('|', perfil_clave, permiso_clave), ',' ORDER BY perfil_clave, permiso_clave), '')) FROM public.fg_perfil_permiso) AS permisos;

-- 1. Archivo de rangos ----------------------------------------------------------------------------
-- Archivar solo oculta el rango del listado habitual: conserva numeros, estado y movimientos.
ALTER TABLE public.fg_correlativo_certificado_sede
    ADD COLUMN IF NOT EXISTS archivado_en timestamptz,
    ADD COLUMN IF NOT EXISTS archivado_por varchar(80),
    ADD COLUMN IF NOT EXISTS archivado_motivo varchar(500);
DO $archivo$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.fg_correlativo_certificado_sede'::regclass
        AND conname = 'chk_corr_sede_archivado') THEN
        ALTER TABLE public.fg_correlativo_certificado_sede ADD CONSTRAINT chk_corr_sede_archivado CHECK (
            (archivado_en IS NULL AND archivado_por IS NULL AND archivado_motivo IS NULL)
            OR (archivado_en IS NOT NULL AND archivado_por IS NOT NULL AND archivado_motivo IS NOT NULL
                AND btrim(archivado_motivo) <> '' AND estado IN ('AGOTADO', 'CERRADO', 'ANULADO')));
    END IF;
END;
$archivo$;

-- 2. Reemplazos -----------------------------------------------------------------------------------
-- El certificado conserva su fila, sus pagos y su comprobante. Cada reemplazo guarda el numero que deja de
-- ser valido y el que lo sustituye, asi que un numero reemplazado nunca queda sin sucesor.
CREATE TABLE IF NOT EXISTS public.fg_certificado_reemplazo (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    certificado_id bigint NOT NULL REFERENCES public.fg_certificado(id),
    orden integer NOT NULL CHECK (orden >= 1),
    tipo varchar(15) NOT NULL CHECK (tipo IN ('RECTIFICACION', 'DUPLICADO')),
    numero_anterior varchar(50) NOT NULL,
    numero_nuevo varchar(50) NOT NULL,
    version_anterior_id bigint NOT NULL REFERENCES public.fg_certificado_version(id),
    version_nueva_id bigint NOT NULL UNIQUE REFERENCES public.fg_certificado_version(id),
    duplicado_id bigint UNIQUE REFERENCES public.fg_certificado_duplicado(id),
    planta_key varchar(20) NOT NULL REFERENCES public.fg_planta(key),
    serie varchar(5) NOT NULL,
    rango_id bigint NOT NULL REFERENCES public.fg_correlativo_certificado_sede(id),
    html_anterior text NOT NULL,
    motivo varchar(500) NOT NULL CHECK (btrim(motivo) <> ''),
    usuario varchar(255) NOT NULL,
    registrado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uk_fg_cert_reemplazo_orden UNIQUE (certificado_id, orden),
    CONSTRAINT uk_fg_cert_reemplazo_anterior UNIQUE (numero_anterior),
    CONSTRAINT uk_fg_cert_reemplazo_nuevo UNIQUE (numero_nuevo),
    CHECK (numero_anterior <> numero_nuevo),
    CHECK ((tipo = 'DUPLICADO') = (duplicado_id IS NOT NULL))
);
COMMENT ON TABLE public.fg_certificado_reemplazo IS 'FAREGAS_REEMPLAZO017';

CREATE OR REPLACE FUNCTION public.fg_cert_reemplazo_guardia() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'REEMPLAZO_INMUTABLE'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.fg_certificado c WHERE c.id = NEW.certificado_id AND c.estado = 'EMITIDO'
        AND c.numero_certificado = NEW.numero_anterior) THEN
        RAISE EXCEPTION 'REEMPLAZO_NO_CORRESPONDE_AL_VIGENTE';
    END IF;
    IF NEW.orden <> (SELECT COALESCE(MAX(r.orden), 0) + 1 FROM public.fg_certificado_reemplazo r WHERE r.certificado_id = NEW.certificado_id) THEN
        RAISE EXCEPTION 'REEMPLAZO_ORDEN_INVALIDO';
    END IF;
    RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER fg_cert_reemplazo_guardia BEFORE INSERT OR UPDATE OR DELETE ON public.fg_certificado_reemplazo
    FOR EACH ROW EXECUTE FUNCTION public.fg_cert_reemplazo_guardia();

-- Un numero reemplazado no vuelve a ser el numero vigente de ningun certificado.
CREATE OR REPLACE FUNCTION public.fg_cert_numero_no_reutilizable() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.fg_certificado_reemplazo r WHERE r.numero_anterior = NEW.numero_certificado) THEN
        RAISE EXCEPTION 'NUMERO_CERTIFICADO_YA_REEMPLAZADO';
    END IF;
    RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER fg_cert_numero_no_reutilizable BEFORE INSERT OR UPDATE OF numero_certificado ON public.fg_certificado
    FOR EACH ROW WHEN (NEW.numero_certificado IS NOT NULL) EXECUTE FUNCTION public.fg_cert_numero_no_reutilizable();

-- Todos los numeros que alguna vez identificaron un certificado.
CREATE OR REPLACE VIEW public.fg_certificado_numero WITH (security_invoker = true) AS
    SELECT c.id AS certificado_id, c.planta_key, c.numero_certificado AS numero, true AS vigente
    FROM public.fg_certificado c WHERE c.numero_certificado IS NOT NULL
    UNION ALL
    SELECT r.certificado_id, r.planta_key, r.numero_anterior, false FROM public.fg_certificado_reemplazo r;

-- 3. Kardex y reservas -------------------------------------------------------------------------------
ALTER TABLE public.fg_correlativo_movimiento
    ADD COLUMN IF NOT EXISTS reemplazo_id bigint REFERENCES public.fg_certificado_reemplazo(id);
-- Cupo del duplicado ya cobrado: es aparte del que consumio la emision del mismo certificado.
ALTER TABLE public.fg_correlativo_reserva
    ADD COLUMN IF NOT EXISTS duplicado_id bigint REFERENCES public.fg_certificado_duplicado(id);
CREATE UNIQUE INDEX IF NOT EXISTS uk_fg_corr_reserva_emision ON public.fg_correlativo_reserva (certificado_id)
    WHERE estado <> 'LIBERADA' AND duplicado_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uk_fg_corr_reserva_duplicado ON public.fg_correlativo_reserva (duplicado_id)
    WHERE estado <> 'LIBERADA' AND duplicado_id IS NOT NULL;
DROP INDEX IF EXISTS public.uk_fg_corr_reserva_certificado;

-- Hojas y stickers usados por un reemplazo que nadie pudo descontar: una sede sin control de material o sin saldo suficiente.
-- Es una constancia. No crea existencias ni mueve saldos; se cierra una sola vez con la cantidad realmente usada.
CREATE TABLE IF NOT EXISTS public.fg_correlativo_material_pendiente (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    reemplazo_id bigint NOT NULL REFERENCES public.fg_certificado_reemplazo(id),
    planta_key varchar(20) NOT NULL REFERENCES public.fg_planta(key),
    codigo_dg varchar(5) NOT NULL,
    recurso varchar(12) NOT NULL CHECK (recurso IN ('HOJA', 'STICKER')),
    cantidad_prevista smallint CHECK (cantidad_prevista > 0),
    causa varchar(20) NOT NULL CHECK (causa IN ('SEDE_SIN_CONTROL', 'SALDO_INSUFICIENTE')),
    usuario varchar(255) NOT NULL,
    registrado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    cantidad_real smallint CHECK (cantidad_real BETWEEN 0 AND 50),
    movimiento_id bigint UNIQUE REFERENCES public.fg_correlativo_movimiento(id),
    conciliado_en timestamptz,
    conciliado_por varchar(255),
    conciliado_motivo varchar(500),
    CONSTRAINT uk_fg_corr_material_reemplazo UNIQUE (reemplazo_id, recurso),
    CONSTRAINT chk_fg_corr_material_conciliado CHECK (
        (conciliado_en IS NULL AND conciliado_por IS NULL AND conciliado_motivo IS NULL AND cantidad_real IS NULL AND movimiento_id IS NULL)
        OR (conciliado_en IS NOT NULL AND conciliado_por IS NOT NULL AND cantidad_real IS NOT NULL
            AND conciliado_motivo IS NOT NULL AND btrim(conciliado_motivo) <> ''))
);
COMMENT ON TABLE public.fg_correlativo_material_pendiente IS 'FAREGAS_MATERIAL017';
COMMENT ON COLUMN public.fg_correlativo_material_pendiente.cantidad_prevista IS 'NULL = el tipo no tiene configurada la cantidad; no se supone ninguna';
CREATE INDEX IF NOT EXISTS ix_fg_corr_material_pendiente ON public.fg_correlativo_material_pendiente (planta_key, id) WHERE conciliado_en IS NULL;

CREATE OR REPLACE FUNCTION public.fg_corr_material_guardia() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'MATERIAL_PENDIENTE_NO_ELIMINABLE'; END IF;
    IF TG_OP = 'INSERT' THEN
        IF NEW.conciliado_en IS NOT NULL THEN RAISE EXCEPTION 'MATERIAL_PENDIENTE_INVALIDO'; END IF;
        RETURN NEW;
    END IF;
    IF OLD.conciliado_en IS NOT NULL OR NEW.conciliado_en IS NULL
       OR (NEW.id, NEW.reemplazo_id, NEW.planta_key, NEW.codigo_dg, NEW.recurso, NEW.causa, NEW.usuario, NEW.registrado_en)
          IS DISTINCT FROM (OLD.id, OLD.reemplazo_id, OLD.planta_key, OLD.codigo_dg, OLD.recurso, OLD.causa, OLD.usuario, OLD.registrado_en)
       OR NEW.cantidad_prevista IS DISTINCT FROM OLD.cantidad_prevista THEN
        RAISE EXCEPTION 'MATERIAL_PENDIENTE_INMUTABLE';
    END IF;
    RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER fg_corr_material_guardia BEFORE INSERT OR UPDATE OR DELETE ON public.fg_correlativo_material_pendiente
    FOR EACH ROW EXECUTE FUNCTION public.fg_corr_material_guardia();

-- 4. Numero de chip en el certificado GNV ----------------------------------------------------------------
-- El inventario ya admite 120 caracteres; esta copia admitia 15 y habria rechazado un chip de 40 digitos.
DO $chip$
BEGIN
    IF (SELECT character_maximum_length FROM information_schema.columns WHERE table_schema = 'public'
        AND table_name = 'fg_certificado_gnv' AND column_name = 'numero_chip') < 120 THEN
        ALTER TABLE public.fg_certificado_gnv ALTER COLUMN numero_chip TYPE varchar(120);
    END IF;
END;
$chip$;

-- 5. Texto del permiso existente. No se asigna a ningun perfil. ----------------------------------------------
UPDATE public.fg_permiso SET nombre = 'Correlativos: cerrar, anular y archivar rangos',
    descripcion = 'Cierra rangos, anula los que no tienen uso y archiva los terminados. Requiere el submodulo Correlativos'
WHERE clave = 'FAREGAS_CORRELATIVOS_CERRAR';

-- 6. Privilegios: las mismas cuentas que hoy escriben rangos. No se supone el nombre de ninguna. ----------------
DO $acl$
DECLARE
    cuenta text;
BEGIN
    REVOKE ALL ON FUNCTION public.fg_cert_reemplazo_guardia(), public.fg_cert_numero_no_reutilizable(), public.fg_corr_material_guardia() FROM PUBLIC;
    FOR cuenta IN
        SELECT DISTINCT r.rolname FROM pg_class t CROSS JOIN LATERAL aclexplode(COALESCE(t.relacl, acldefault('r', t.relowner))) a
            JOIN pg_roles r ON r.oid = a.grantee
        WHERE t.oid = 'public.fg_correlativo_certificado_sede'::regclass AND a.privilege_type = 'INSERT' AND r.rolname <> current_user
    LOOP
        EXECUTE format('GRANT SELECT, INSERT ON public.fg_certificado_reemplazo TO %I', cuenta);
        EXECUTE format('GRANT SELECT ON public.fg_certificado_numero TO %I', cuenta);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE (cantidad_real, movimiento_id, conciliado_en, conciliado_por, conciliado_motivo)
            ON public.fg_correlativo_material_pendiente TO %I', cuenta);
    END LOOP;
END;
$acl$;

DO $post$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM fg017_antes a
        WHERE a.rangos = (SELECT md5(coalesce(string_agg(concat_ws('|', id, planta_key, rango_inicio, rango_fin, numero_actual, estado,
                codigo_dg), ',' ORDER BY id), '')) FROM public.fg_correlativo_certificado_sede)
          AND a.certificados = (SELECT md5(coalesce(string_agg(concat_ws('|', id, numero_certificado, estado), ',' ORDER BY id), ''))
                FROM public.fg_certificado)
          AND a.chips = (SELECT md5(coalesce(string_agg(concat_ws('|', certificado_id, numero_chip), ',' ORDER BY certificado_id), ''))
                FROM public.fg_certificado_gnv)
          AND a.saldos = (SELECT md5(coalesce(string_agg(concat_ws('|', planta_key, serie, recurso, saldo), ',' ORDER BY planta_key, serie, recurso), '')) FROM public.fg_correlativo_saldo)
          AND a.movimientos = (SELECT md5(coalesce(string_agg(concat_ws('|', id, clave, entrada, salida, saldo_posterior), ',' ORDER BY id), '')) FROM public.fg_correlativo_movimiento)
          AND a.reservas = (SELECT md5(coalesce(string_agg(concat_ws('|', id, certificado_id, serie, estado), ',' ORDER BY id), '')) FROM public.fg_correlativo_reserva)
          AND a.sedes = (SELECT md5(coalesce(string_agg(concat_ws('|', planta_key, modo, activaciones), ',' ORDER BY planta_key), '')) FROM public.fg_correlativo_sede_config)
          AND a.pagos = (SELECT md5(coalesce(string_agg(concat_ws('|', id, orden_pago_id, importe, estado), ',' ORDER BY id), '')) FROM public.fg_pago)
          AND a.permisos = (SELECT md5(coalesce(string_agg(concat_ws('|', perfil_clave, permiso_clave), ',' ORDER BY perfil_clave, permiso_clave), '')) FROM public.fg_perfil_permiso)) THEN
        RAISE EXCEPTION 'FG017_DATOS_ALTERADOS';
    END IF;
END;
$post$;
COMMIT;

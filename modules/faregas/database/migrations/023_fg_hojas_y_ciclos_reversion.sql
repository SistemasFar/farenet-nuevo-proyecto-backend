-- FAREGAS 023: REVERSION de la migracion. Vuelve exactamente a la estructura de la 022.
-- Se detiene sin cambiar nada si ya hay hojas ingresadas o si algun codigo DG paso de su primer ciclo: su historial depende de esta version.
-- Antes de ejecutarla hay que volver al backend anterior.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path TO public, pg_catalog;

DO $pre$
BEGIN
    IF obj_description(to_regclass('public.fg_correlativo_ciclo'), 'pg_class') IS DISTINCT FROM 'FAREGAS_CICLOS023' THEN
        RAISE EXCEPTION 'FG023_NO_INSTALADA';
    END IF;
END;
$pre$;

LOCK TABLE public.fg_correlativo_ciclo, public.fg_hoja_ingreso, public.fg_correlativo_certificado_sede, public.fg_correlativo_movimiento,
    public.fg_almacen_central_movimiento, public.fg_certificado, public.fg_certificado_reemplazo, public.fg_facturacion IN ACCESS EXCLUSIVE MODE;

DO $uso$
BEGIN
    IF EXISTS (SELECT 1 FROM public.fg_hoja_ingreso) THEN
        RAISE EXCEPTION 'FG023_REVERSION_NO_SEGURA: existen hojas registradas. No se modifico nada.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.fg_correlativo_ciclo WHERE numero > 1) OR EXISTS (SELECT 1 FROM public.fg_correlativo_reinicio) THEN
        RAISE EXCEPTION 'FG023_REVERSION_NO_SEGURA: existen reinicios de correlativos. No se modifico nada.';
    END IF;
    -- La regla anterior no admitia que un rango historico sin tipo coincidiera con el de un codigo DG.
    IF EXISTS (SELECT 1 FROM public.fg_correlativo_certificado_sede m JOIN public.fg_correlativo_certificado_sede r ON r.codigo_dg IS NOT NULL
        AND r.estado <> 'ANULADO' AND r.rango_inicio <= m.rango_fin AND r.rango_fin >= m.rango_inicio WHERE m.codigo_dg IS NULL AND m.estado = 'ACTIVO') THEN
        RAISE EXCEPTION 'FG023_REVERSION_NO_SEGURA: hay rangos que solo admite esta version. No se modifico nada.';
    END IF;
END;
$uso$;

-- Hojas
DROP TRIGGER fg_hoja_seguir_comprobante ON public.fg_facturacion;
DROP FUNCTION public.fg_hoja_seguir_comprobante(), public.fg_hoja_cambiar_venta(bigint, text[], text, text, text, text);
DROP TABLE public.fg_hoja_movimiento, public.fg_hoja, public.fg_hoja_venta_linea, public.fg_hoja_venta, public.fg_hoja_ingreso, public.fg_hoja_taller,
    public.fg_hoja_punto_venta;
DROP FUNCTION public.fg_hoja_movimiento_aplicar(), public.fg_hoja_sede_habilitada();
CREATE TEMP TABLE fg023_productos ON COMMIT DROP AS SELECT producto_facturacion_id AS id FROM public.fg_hoja_tipo;
DROP TABLE public.fg_hoja_tipo;
DELETE FROM public.fg_producto_facturacion p WHERE p.id IN (SELECT id FROM fg023_productos) AND p.codigo_sku IN ('HOJA-GNV', 'HOJA-GLP', 'HOJA-CONF')
    AND NOT EXISTS (SELECT 1 FROM public.fg_operacion_detalle d WHERE d.producto_facturacion_id = p.id);

-- Ciclos
CREATE OR REPLACE FUNCTION public.fg_central_aplicar()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.fg_central_guardia_sede()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.fg_cert_numero_no_reutilizable()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
    IF EXISTS (SELECT 1 FROM public.fg_certificado_reemplazo r WHERE r.numero_anterior = NEW.numero_certificado) THEN
        RAISE EXCEPTION 'NUMERO_CERTIFICADO_YA_REEMPLAZADO';
    END IF;
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fg_cert_reemplazo_guardia()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
$function$;

CREATE OR REPLACE TRIGGER fg_cert_numero_no_reutilizable BEFORE INSERT OR UPDATE OF numero_certificado ON public.fg_certificado
    FOR EACH ROW WHEN (NEW.numero_certificado IS NOT NULL) EXECUTE FUNCTION public.fg_cert_numero_no_reutilizable();
DROP TRIGGER fg_corr_ciclo_fijar ON public.fg_correlativo_certificado_sede;
DROP TRIGGER fg_corr_ciclo_fijar ON public.fg_correlativo_movimiento;
DROP TRIGGER fg_corr_ciclo_fijar ON public.fg_correlativo_numero_inutilizado;
DROP TABLE public.fg_correlativo_ciclo, public.fg_correlativo_reinicio;
DROP FUNCTION public.fg_corr_ciclo_fijar(), public.fg_corr_ciclo_guardia(), public.fg_corr_ciclo_vigente(text), public.fg_corr_mixtos_en_conflicto(text, bigint, bigint);
ALTER TABLE public.fg_almacen_central_movimiento DROP CONSTRAINT chk_fg_central_tipo,
    ADD CONSTRAINT chk_fg_central_tipo CHECK (tipo IN ('RECEPCION', 'DISTRIBUCION', 'ANULACION', 'DEVOLUCION', 'RECTIFICACION'));

DO $vista$
DECLARE
    permisos aclitem[] := (SELECT relacl FROM pg_class WHERE oid = 'public.fg_certificado_numero'::regclass);
    a record;
BEGIN
    DROP VIEW public.fg_certificado_numero;
    CREATE VIEW public.fg_certificado_numero AS
        SELECT c.id AS certificado_id, c.planta_key, c.numero_certificado AS numero, true AS vigente
            FROM public.fg_certificado c WHERE c.numero_certificado IS NOT NULL
        UNION ALL
        SELECT r.certificado_id, r.planta_key, r.numero_anterior, false FROM public.fg_certificado_reemplazo r;
    FOR a IN SELECT x.privilege_type, r.rolname FROM aclexplode(permisos) x JOIN pg_roles r ON r.oid = x.grantee WHERE r.rolname <> current_user LOOP
        EXECUTE format('GRANT %s ON public.fg_certificado_numero TO %I', a.privilege_type, a.rolname);
    END LOOP;
END;
$vista$;

ALTER TABLE public.fg_correlativo_certificado_sede DROP CONSTRAINT excl_fg_corr_dg_ciclo_numero, DROP CONSTRAINT excl_fg_corr_mixto_numero, DROP COLUMN ciclo,
    ADD CONSTRAINT excl_fg_corr_serie_numero EXCLUDE USING gist (public.fg_corr_serie(codigo_dg) WITH &&, int8range(rango_inicio, rango_fin, '[]') WITH &&)
        WHERE (estado <> 'ANULADO' AND (codigo_dg IS NOT NULL OR estado = 'ACTIVO'));
DROP INDEX public.uk_fg_corr_inutilizado_ciclo;
ALTER TABLE public.fg_correlativo_numero_inutilizado DROP COLUMN ciclo;
CREATE UNIQUE INDEX uk_fg_corr_inutilizado ON public.fg_correlativo_numero_inutilizado (serie, numero) WHERE compensado_por_id IS NULL;
ALTER TABLE public.fg_correlativo_movimiento DROP COLUMN ciclo;
ALTER TABLE public.fg_almacen_central_movimiento DROP COLUMN ciclo;
ALTER TABLE public.fg_certificado DROP CONSTRAINT uk_fg_cert_numero_ciclo, DROP COLUMN ciclo_correlativo,
    ADD CONSTRAINT fg_certificado_numero_certificado_key UNIQUE (numero_certificado);
ALTER TABLE public.fg_certificado_reemplazo DROP CONSTRAINT uk_fg_cert_reemplazo_anterior_ciclo, DROP CONSTRAINT uk_fg_cert_reemplazo_nuevo_ciclo,
    DROP COLUMN ciclo_anterior, DROP COLUMN ciclo_nuevo,
    ADD CONSTRAINT uk_fg_cert_reemplazo_anterior UNIQUE (numero_anterior), ADD CONSTRAINT uk_fg_cert_reemplazo_nuevo UNIQUE (numero_nuevo);

DELETE FROM public.fg_perfil_permiso WHERE permiso_clave IN ('FAREGAS_HOJAS_ADMINISTRAR', 'FAREGAS_CORRELATIVOS_REINICIAR');
DELETE FROM public.fg_permiso WHERE clave IN ('FAREGAS_HOJAS_ADMINISTRAR', 'FAREGAS_CORRELATIVOS_REINICIAR');

INSERT INTO public.fg_auditoria_acceso (username, evento, exitoso, mensaje, categoria, modulo, entidad)
VALUES (session_user, 'REVERSION_MIGRACION_023', true, 'Retiro de la migracion 023: hojas para venta y ciclos de correlativos',
    'CONFIGURACION', 'INVENTARIO', 'fg_correlativo_ciclo');
COMMIT;

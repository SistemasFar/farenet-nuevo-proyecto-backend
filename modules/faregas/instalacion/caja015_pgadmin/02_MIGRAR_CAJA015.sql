-- ============================================================================
-- FAREGAS CAJA 015 — FASE A (PASO 2/3): MIGRACIÓN TRANSACCIONAL (pgAdmin)
-- ============================================================================
-- PRERREQUISITOS OBLIGATORIOS ANTES DE EJECUTAR:
--   1. Haber ejecutado 01_PREVALIDAR_CAJA015.sql con veredicto 'APTO_PARA_MIGRAR_015'.
--   2. Contar con respaldo recuperable VERIFICADO de PostgreSQL:
--      - Snapshot manual RDS en estado 'available', Y/O
--      - Respaldo lógico pgAdmin de objetos public.fg_* verificado.
--   3. Autorización expresa del DBA y ventana controlada.
--
-- Alcance: Exclusivamente aditivo sobre objetos public.fg_*.
--          No modifica tablas sin prefijo fg_ ni altera pagos históricos.
--          Si cualquier precondición falla, la transacción hace ROLLBACK total.
-- ============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

-- Guardas de aborto automático antes de crear cualquier objeto
DO $guardas$
DECLARE
    v_objetos_015 int;
    v_banco_013_ok boolean;
    v_tablas_base int;
BEGIN
    IF current_database() <> 'inspeccion' THEN
        RAISE EXCEPTION 'ABORTADO_PRECONDICION_CAJA015: Base inesperada (actual=%, esperada=inspeccion).', current_database();
    END IF;

    IF current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999 THEN
        RAISE EXCEPTION 'ABORTADO_PRECONDICION_CAJA015: Versión PostgreSQL fuera de 17.x (%).', current_setting('server_version');
    END IF;

    IF current_user = 'faregas_app_user' THEN
        RAISE EXCEPTION 'ABORTADO_PRECONDICION_CAJA015: No ejecutar como faregas_app_user; usar rol DBA dueño de fg_*.';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'faregas_app_user') THEN
        RAISE EXCEPTION 'ABORTADO_PRECONDICION_CAJA015: No existe el rol aplicativo faregas_app_user.';
    END IF;

    SELECT (
        (
            SELECT count(*)
            FROM pg_constraint
            WHERE conrelid = to_regclass('public.fg_pago')
              AND convalidated
              AND conname IN ('fk_fg_pago_cuenta_bancaria', 'ck_fg_pago_cuenta_bancaria')
        ) = 2
        AND (
            SELECT count(*)
            FROM pg_trigger
            WHERE tgenabled IN ('O', 'A')
              AND (
                  (tgrelid = to_regclass('public.fg_pago') AND tgname = 'fg_validar_cuenta_pago_trg')
                  OR (tgrelid = to_regclass('public.fg_cuenta_bancaria') AND tgname = 'fg_preservar_cuenta_bancaria_trg')
                  OR (tgrelid = to_regclass('public.fg_cuenta_bancaria_rotacion') AND tgname = 'fg_preservar_rotacion_cuenta_trg')
              )
        ) = 3
        AND EXISTS (
            SELECT 1 FROM pg_index
            WHERE indexrelid = to_regclass('public.ix_fg_pago_cuenta_bancaria') AND indisvalid
        )
    ) INTO v_banco_013_ok;

    IF NOT v_banco_013_ok THEN
        RAISE EXCEPTION 'ABORTADO_PRECONDICION_CAJA015: Parche bancario 013 incompleto o inválido.';
    END IF;

    SELECT count(*) INTO v_tablas_base
    FROM pg_class
    WHERE oid IN (
        to_regclass('public.fg_pago'),
        to_regclass('public.fg_certificado'),
        to_regclass('public.fg_planta'),
        to_regclass('public.fg_orden_pago'),
        to_regclass('public.fg_credito'),
        to_regclass('public.fg_permiso')
    )
      AND pg_has_role(current_user, relowner, 'USAGE');

    IF v_tablas_base <> 6 THEN
        RAISE EXCEPTION 'ABORTADO_PRECONDICION_CAJA015: Faltan tablas base fg_* o privilegios del rol dueño (%/6).', v_tablas_base;
    END IF;

    SELECT count(to_regclass('public.' || nombre))::int INTO v_objetos_015
    FROM (
        VALUES
            ('fg_pago_preparacion'),
            ('fg_pago_confirmacion'),
            ('fg_pago_confirmacion_solicitud'),
            ('fg_pago_devolucion'),
            ('fg_pago_devolucion_detalle'),
            ('fg_pago_caja_corte'),
            ('fg_pago_caja'),
            ('fg_pago_historico_pendiente')
    ) AS esperados(nombre);

    IF v_objetos_015 <> 0 THEN
        RAISE EXCEPTION 'ABORTADO_PRECONDICION_CAJA015: Existen % objetos de la migración 015; no se re-ejecuta automáticamente.', v_objetos_015;
    END IF;
END;
$guardas$;

-- ============================================================================
-- DDL/DML ORIGINAL DE 015_fg_confirmacion_y_devolucion_caja.sql (INTACTO)
-- ============================================================================

CREATE TABLE public.fg_pago_preparacion (
    certificado_id bigint PRIMARY KEY REFERENCES public.fg_certificado(id) ON DELETE CASCADE,
    datos jsonb NOT NULL CHECK (jsonb_typeof(datos) = 'object'),
    actualizado_por text NOT NULL,
    actualizado_en timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE public.fg_pago_confirmacion (
    pago_id bigint PRIMARY KEY REFERENCES public.fg_pago(id) ON DELETE RESTRICT,
    planta_key varchar(20) NOT NULL REFERENCES public.fg_planta(key),
    importe numeric(14,2) NOT NULL CHECK (importe > 0),
    fecha_efectiva timestamptz NOT NULL,
    usuario text NOT NULL CHECK (btrim(usuario) <> ''),
    origen text NOT NULL CHECK (origen IN ('CERTIFICADO','OPERACION','VENTA_DIRECTA','CONCILIACION')),
    registrado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    evidencia text,
    CHECK (origen <> 'CONCILIACION' OR NULLIF(btrim(evidencia), '') IS NOT NULL)
);
CREATE TABLE public.fg_pago_confirmacion_solicitud (
    certificado_id bigint REFERENCES public.fg_certificado(id) ON DELETE RESTRICT,
    id uuid NOT NULL,
    huella text NOT NULL CHECK (length(huella) = 64),
    usuario text NOT NULL,
    registrado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (certificado_id, id)
);
CREATE INDEX fg_pago_confirmacion_periodo_idx ON public.fg_pago_confirmacion(planta_key, fecha_efectiva);

CREATE TABLE public.fg_pago_devolucion (
    id uuid PRIMARY KEY,
    orden_pago_id bigint NOT NULL REFERENCES public.fg_orden_pago(id) ON DELETE RESTRICT,
    credito_id bigint REFERENCES public.fg_credito(id) ON DELETE RESTRICT,
    planta_key varchar(20) NOT NULL REFERENCES public.fg_planta(key),
    importe numeric(14,2) NOT NULL CHECK (importe > 0),
    fecha_efectiva timestamptz NOT NULL,
    usuario text NOT NULL CHECK (btrim(usuario) <> ''),
    autorizacion text NOT NULL CHECK (btrim(autorizacion) <> ''),
    motivo text NOT NULL CHECK (btrim(motivo) <> ''),
    referencia text NOT NULL CHECK (btrim(referencia) <> ''),
    huella text NOT NULL CHECK (length(huella) = 64),
    registrado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (planta_key, referencia)
);
CREATE INDEX fg_pago_devolucion_periodo_idx ON public.fg_pago_devolucion(planta_key, fecha_efectiva);
CREATE INDEX fg_pago_devolucion_credito_idx ON public.fg_pago_devolucion(credito_id);
CREATE TABLE public.fg_pago_devolucion_detalle (
    devolucion_id uuid REFERENCES public.fg_pago_devolucion(id) ON DELETE RESTRICT,
    pago_id bigint REFERENCES public.fg_pago_confirmacion(pago_id) ON DELETE RESTRICT,
    importe numeric(14,2) NOT NULL CHECK (importe > 0),
    PRIMARY KEY (devolucion_id, pago_id)
);
CREATE INDEX fg_pago_devolucion_detalle_pago_idx ON public.fg_pago_devolucion_detalle(pago_id);

-- Las filas históricas quedan intactas. Sólo entran a caja con constancia independiente.
CREATE VIEW public.fg_pago_caja AS
SELECT p.*, c.fecha_efectiva, c.importe AS importe_confirmado, c.usuario AS confirmado_por,
       c.planta_key AS planta_caja_key
FROM public.fg_pago p JOIN public.fg_pago_confirmacion c ON c.pago_id = p.id;

-- El corte distingue los CAN históricos de una anomalía de confirmación posterior.
CREATE TABLE public.fg_pago_caja_corte (
    unico boolean PRIMARY KEY CHECK (unico),
    instalado_en timestamptz NOT NULL
);
INSERT INTO public.fg_pago_caja_corte(unico, instalado_en) VALUES (true, clock_timestamp());

CREATE VIEW public.fg_pago_historico_pendiente AS
SELECT p.id AS pago_id, o.id AS orden_pago_id, coalesce(c.planta_key,oc.planta_key,v.planta_key) AS planta_key,
       coalesce(p.fechacreacion,o.fechacreacion) AT TIME ZONE 'America/Lima' AS fecha_registro,
       p.importe, p.tipocontado_key AS medio_pago
FROM public.fg_pago p
JOIN public.fg_orden_pago o ON o.id=p.orden_pago_id
LEFT JOIN public.fg_certificado c ON c.id=o.certificado_id
LEFT JOIN public.fg_operacion_comercial oc ON oc.id=o.operacion_id
LEFT JOIN public.fg_venta v ON v.id=o.venta_id
CROSS JOIN public.fg_pago_caja_corte corte
WHERE p.estado='CAN'
  AND coalesce(p.fechacreacion,o.fechacreacion) AT TIME ZONE 'America/Lima' < corte.instalado_en
  AND NOT EXISTS (SELECT 1 FROM public.fg_pago_confirmacion evidencia WHERE evidencia.pago_id=p.id);

COMMENT ON VIEW public.fg_pago_caja IS 'FAREGAS_CAJA015_CONFIRMADA_20261202';
COMMENT ON VIEW public.fg_pago_historico_pendiente IS 'FAREGAS_CAJA015_HISTORICOS_20261202';

-- Permiso nuevo sin asignaciones. Se concede sólo mediante el procedimiento aprobado.
INSERT INTO public.fg_permiso(clave, nombre, modulo, descripcion, activo)
VALUES ('FAREGAS_CONFIRMAR_DEVOLUCION','Confirmar devolución de caja','FAREGAS',
        'Registrar un reintegro de dinero, con evidencia y alcance por sede',true)
ON CONFLICT (clave) DO NOTHING;

-- El rol de aplicación no debe ser dueño de los objetos contables.
DO $acl$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'faregas_app_user') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON public.fg_pago_preparacion TO faregas_app_user;
        GRANT SELECT, INSERT ON public.fg_pago_confirmacion, public.fg_pago_devolucion,
            public.fg_pago_devolucion_detalle, public.fg_pago_confirmacion_solicitud TO faregas_app_user;
        GRANT SELECT ON public.fg_pago_caja, public.fg_pago_historico_pendiente TO faregas_app_user;
    END IF;
END;
$acl$;

COMMIT;


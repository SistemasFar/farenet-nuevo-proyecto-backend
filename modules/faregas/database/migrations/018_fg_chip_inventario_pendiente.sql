BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.fg_chip_inventario_pendiente (
    solicitud uuid PRIMARY KEY,
    producto_inventariable_id bigint NOT NULL REFERENCES public.fg_producto_inventariable(id),
    sede_origen varchar(20) NOT NULL REFERENCES public.fg_planta(key),
    sede_destino varchar(20) REFERENCES public.fg_planta(key),
    tipo varchar(20) NOT NULL CHECK (tipo IN ('RECEPCION','CONSOLIDACION','TRANSFERENCIA')),
    cantidad integer NOT NULL CHECK (cantidad > 0),
    codigos text[] NOT NULL DEFAULT '{}',
    usuario varchar(255) NOT NULL,
    fecha timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK ((tipo = 'TRANSFERENCIA') = (sede_destino IS NOT NULL)),
    CHECK (sede_destino IS NULL OR sede_origen <> sede_destino),
    CHECK (cardinality(codigos) = CASE WHEN tipo = 'CONSOLIDACION' THEN cantidad ELSE 0 END)
);
CREATE INDEX IF NOT EXISTS ix_fg_chip_pendiente_origen
    ON public.fg_chip_inventario_pendiente (sede_origen, producto_inventariable_id, fecha DESC);
CREATE INDEX IF NOT EXISTS ix_fg_chip_pendiente_destino
    ON public.fg_chip_inventario_pendiente (sede_destino, producto_inventariable_id, fecha DESC)
    WHERE sede_destino IS NOT NULL;

GRANT SELECT, INSERT ON public.fg_chip_inventario_pendiente TO faregas_app_user;
COMMIT;

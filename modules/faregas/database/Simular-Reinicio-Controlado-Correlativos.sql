-- PostgreSQL, fase de simulación. Ejecutar con un rol autorizado de solo lectura.
-- Una fila candidata no constituye autorización de retiro.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';

SELECT clave, nombre, codigo, ancho_correlativo, activo
FROM public.fg_tipo_certificado
ORDER BY codigo, clave;

WITH rangos AS (
    SELECT r.*,
           (SELECT count(*) FROM public.fg_correlativo_movimiento m
             WHERE m.rango_id = r.id AND m.tipo <> 'RECEPCION') AS movimientos_no_recepcion,
           (SELECT count(*) FROM public.fg_certificado_reemplazo x
             WHERE x.rango_id = r.id) AS reemplazos,
           (SELECT count(*) FROM public.fg_correlativo_reserva q
             WHERE q.planta_key = r.planta_key AND q.serie = COALESCE(r.codigo_dg, 'MIXTO')
               AND q.estado IN ('ACTIVA','PENDIENTE')) AS reservas_sede_serie,
           (SELECT count(*) FROM public.fg_certificado c
             JOIN public.fg_tipo_certificado t ON t.clave = c.tipo_certificado_clave
             WHERE c.numero_certificado ~ '^DG-[0-9]{2}-[0-9]+$'
               AND (r.codigo_dg IS NULL OR t.codigo = r.codigo_dg)
               AND substring(c.numero_certificado from '[0-9]+$')::numeric BETWEEN r.rango_inicio AND r.rango_fin) AS certificados_en_rango
    FROM public.fg_correlativo_certificado_sede r
)
SELECT id, planta_key, codigo_dg, estado, archivado_en, rango_inicio, rango_fin, numero_actual,
       hojas, stickers, movimientos_no_recepcion, reemplazos, reservas_sede_serie, certificados_en_rango,
       CASE WHEN archivado_en IS NOT NULL OR estado IN ('CERRADO','ANULADO') THEN 'YA_RETIRADO'
            WHEN numero_actual >= rango_inicio OR movimientos_no_recepcion > 0 OR reemplazos > 0 OR certificados_en_rango > 0
                THEN 'CON_HISTORIAL'
            WHEN reservas_sede_serie > 0 THEN 'BLOQUEADO_POR_RESERVAS'
            ELSE 'REVISAR_ORIGEN_Y_PERMISIBILIDAD'
       END AS resultado
FROM rangos ORDER BY planta_key, codigo_dg, rango_inicio, id;

SELECT planta_key, serie, estado, count(*) AS total
FROM public.fg_correlativo_reserva
GROUP BY planta_key, serie, estado ORDER BY 1,2,3;

SELECT c.planta_key, t.codigo, count(*) AS borradores_con_obligacion
FROM public.fg_certificado c JOIN public.fg_tipo_certificado t ON t.clave = c.tipo_certificado_clave
WHERE c.estado = 'BORRADOR' AND c.numero_certificado IS NULL
  AND (COALESCE((SELECT sum(p.importe) FROM public.fg_orden_pago o JOIN public.fg_pago p
                     ON p.orden_pago_id = o.id AND p.estado = 'CAN' WHERE o.certificado_id = c.id), 0)
       - COALESCE((SELECT sum(d.importe) FROM public.fg_orden_pago o JOIN public.fg_pago_devolucion d
                     ON d.orden_pago_id = o.id WHERE o.certificado_id = c.id), 0) > 0.009
       OR EXISTS (SELECT 1 FROM public.fg_facturacion f WHERE f.certificado_id = c.id
                     AND f.estado <> 'ANULADO' AND (f.estado <> 'BORRADOR' OR f.numero IS NOT NULL)))
GROUP BY c.planta_key, t.codigo ORDER BY 1,2;

SELECT planta_key, serie, recurso, saldo
FROM public.fg_correlativo_saldo ORDER BY 1,2,3;

SELECT conrelid::regclass AS objeto, conname, pg_get_constraintdef(oid) AS definicion
FROM pg_constraint
WHERE confrelid = 'public.fg_correlativo_certificado_sede'::regclass
   OR conrelid = 'public.fg_correlativo_certificado_sede'::regclass ORDER BY 1,2;

ROLLBACK;

BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '5s';
SELECT c.numero_certificado, f.nro_comprobante, f.tipo_comprobante, f.entorno_facturador,
       f.proveedor, f.estado, f.aceptada_sunat, f.fecha_documento,
       f.serie IS NOT NULL AND f.numero IS NOT NULL AS tiene_serie_y_numero,
       NULLIF(btrim(f.codigo_hash),'') IS NOT NULL AS tiene_hash,
       NULLIF(btrim(f.enlace_pdf),'') IS NOT NULL AS tiene_pdf,
       NULLIF(btrim(f.enlace_xml),'') IS NOT NULL AS tiene_xml,
       (SELECT count(*) FROM public.fg_credito nc WHERE nc.facturacion_id=f.id) AS notas_registradas,
       (SELECT count(*) FROM public.fg_solicitud_operacion s WHERE s.facturacion_id=f.id
            AND s.tipo_operacion='EMITIR_NOTA_CREDITO') AS solicitudes_registradas
FROM public.fg_certificado c JOIN public.fg_facturacion f ON f.certificado_id=c.id
WHERE c.numero_certificado='DG-39-000512' AND f.tipo_comprobante='FACTURA';
ROLLBACK;

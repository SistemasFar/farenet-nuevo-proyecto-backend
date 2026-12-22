-- Diagnóstico de SOLO LECTURA del 409 FACTURACION_VALIDACION / RANGO_DEMO_NO_DISPONIBLE en FAREGAS.
-- No modifica nada: una transacción READ ONLY que termina en ROLLBACK. Ejecutar solo con autorización y con una cuenta de lectura.
-- Uso: psql -h <host> -p <puerto> -U <usuario_lectura> -d <base> -v ON_ERROR_STOP=1 -f Diagnostico-409-Correlativos-DEMO.sql
--
-- Hipótesis verificada en laboratorio: la sede nunca se activó (sin fila en fg_correlativo_sede_config), su rango mixto ya no
-- está ACTIVO (por ejemplo, cerrado con "Eliminar recepción") y tiene recepciones por tipo VIGENTES. La versión anterior del
-- DEMO buscaba solo el rango mixto y respondía 409.

BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;

SELECT current_database() AS base, host(inet_server_addr()) AS servidor, inet_server_port() AS puerto, current_user AS usuario;

-- 1. Por sede: modo, rango mixto activo y recepciones por tipo con números.
SELECT p.key AS sede, p.nombre,
       COALESCE(c.modo, 'SIN_CONFIGURACION') AS modo,
       EXISTS (SELECT 1 FROM fg_correlativo_certificado_sede r WHERE r.planta_key = p.key AND r.codigo_dg IS NULL
               AND r.estado = 'ACTIVO' AND r.numero_actual < r.rango_fin) AS mixto_con_numeros,
       (SELECT string_agg(r.codigo_dg || ':' || r.rango_inicio || '-' || r.rango_fin || ' (actual ' || r.numero_actual || ')', ', ' ORDER BY r.codigo_dg, r.rango_inicio)
          FROM fg_correlativo_certificado_sede r WHERE r.planta_key = p.key AND r.codigo_dg IS NOT NULL
               AND r.estado = 'VIGENTE' AND r.numero_actual < r.rango_fin) AS recepciones_por_tipo_vigentes,
       CASE WHEN c.planta_key IS NULL
                 AND NOT EXISTS (SELECT 1 FROM fg_correlativo_certificado_sede r WHERE r.planta_key = p.key AND r.codigo_dg IS NULL
                                 AND r.estado = 'ACTIVO' AND r.numero_actual < r.rango_fin)
                 AND EXISTS (SELECT 1 FROM fg_correlativo_certificado_sede r WHERE r.planta_key = p.key AND r.codigo_dg IS NOT NULL
                             AND r.estado = 'VIGENTE' AND r.numero_actual < r.rango_fin)
            THEN 'PROVOCA 409 EN LA VERSION ANTERIOR; SE CORRIGE CON LA ACTIVACION AUTOMATICA'
            WHEN c.planta_key IS NULL
                 AND NOT EXISTS (SELECT 1 FROM fg_correlativo_certificado_sede r WHERE r.planta_key = p.key AND r.numero_actual < r.rango_fin
                                 AND r.estado IN ('ACTIVO', 'VIGENTE'))
            THEN 'SIN NUMEROS: REGISTRAR UNA RECEPCION'
            ELSE 'SIN CONFLICTO' END AS diagnostico
FROM fg_planta p
LEFT JOIN fg_correlativo_sede_config c ON c.planta_key = p.key
ORDER BY p.key;

-- 2. Borradores cobrados que esperan número, por sede (no se tocan; solo para conocer el impacto).
SELECT c.planta_key AS sede, t.codigo AS dg, COUNT(*) AS borradores_cobrados
FROM fg_certificado c JOIN fg_tipo_certificado t ON t.clave = c.tipo_certificado_clave
WHERE c.estado = 'BORRADOR' AND c.numero_certificado IS NULL
  AND EXISTS (SELECT 1 FROM fg_orden_pago o WHERE o.certificado_id = c.id AND o.estado = 'PAGADO')
GROUP BY 1, 2 ORDER BY 1, 2;

-- 3. Últimos intentos de facturación con error, sin datos personales.
SELECT f.planta_key AS sede, f.estado, COUNT(*) AS total, MAX(f.fecha_creacion) AS ultimo
FROM fg_facturacion f
WHERE f.estado IN ('ERROR', 'RECHAZADO', 'PENDIENTE')
GROUP BY 1, 2 ORDER BY 1, 2;

ROLLBACK;

-- Además, revisar en el registro del backend el código original del 409 (con esta versión ya no se reemplaza por
-- FACTURACION_VALIDACION): RANGO_DEMO_NO_DISPONIBLE, RANGO_DEMO_PLAN_DESACTUALIZADO, CERTIFICADO_DEMO_NO_AUTORIZADO,
-- CUPO_PENDIENTE o NUBEFACT_SIN_CORRELATIVO_DISPONIBLE, y si existe la variable FAREGAS_DEMO_SEDES_JSON.

-- FAREGAS 021: DIAGNOSTICO de inventario, de SOLO LECTURA. No cambia nada y termina en ROLLBACK.
-- Encuentra el stock que entro a una sede sin salir del Almacen central y todo desacuerdo entre saldos y movimientos.
-- Sirve antes y despues de instalar la 021. Necesita la 020. Cada consulta indica en "seccion" que revisa.
-- Una fila no significa por si sola un error: "situacion" separa lo registrado antes de usar el central de lo que hay que revisar.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path TO public, pg_catalog;

-- 1. Chips por sede: de donde salio lo que figura.
WITH p AS (
    SELECT x.*, to_jsonb(x) ->> 'revierte_solicitud' AS revierte FROM public.fg_chip_inventario_pendiente x
), sin_origen AS (
    SELECT p.* FROM p WHERE p.tipo = 'RECEPCION' AND NOT EXISTS (SELECT 1 FROM public.fg_chip_almacen_central c
        WHERE c.solicitud = p.solicitud AND c.tipo = 'DISTRIBUCION' AND c.cantidad = p.cantidad AND c.sede_destino = p.sede_origen)
), s AS (
    SELECT f.key, f.nombre, i.id AS producto, i.codigo,
        (SELECT COALESCE(sum(CASE WHEN p.tipo = 'RECEPCION' OR p.sede_destino = f.key THEN p.cantidad ELSE -p.cantidad END), 0) FROM p
            WHERE p.producto_inventariable_id = i.id AND (p.sede_origen = f.key OR p.sede_destino = f.key)) AS pendientes,
        (SELECT count(*) FROM public.fg_chip c WHERE c.producto_inventariable_id = i.id AND c.planta_actual_key = f.key AND c.estado = 'DISPONIBLE') AS disponibles,
        (SELECT count(*) FROM public.fg_chip c WHERE c.producto_inventariable_id = i.id AND c.planta_actual_key = f.key AND c.estado = 'RESERVADO') AS reservados,
        (SELECT COALESCE(sum(p.cantidad), 0) FROM p WHERE p.tipo = 'RECEPCION' AND p.producto_inventariable_id = i.id AND p.sede_origen = f.key
            AND p.solicitud NOT IN (SELECT solicitud FROM sin_origen)) AS recibido_del_central,
        (SELECT COALESCE(sum(o.cantidad), 0) FROM sin_origen o WHERE o.producto_inventariable_id = i.id AND o.sede_origen = f.key
            AND NOT EXISTS (SELECT 1 FROM p WHERE p.revierte = o.solicitud::text)) AS recibido_sin_origen_central,
        (SELECT count(*) FROM public.fg_chip c JOIN public.fg_chip_movimiento m ON m.chip_id = c.id AND m.tipo_movimiento = 'INGRESO'
            WHERE c.producto_inventariable_id = i.id AND m.planta_destino_key = f.key
              AND NOT EXISTS (SELECT 1 FROM p WHERE p.tipo = 'CONSOLIDACION' AND upper(c.numero_chip) = ANY (p.codigos))) AS codigos_ingresados_directo
    FROM public.fg_planta f CROSS JOIN public.fg_producto_inventariable i WHERE i.tipo = 'CHIP_SERIALIZADO'
)
SELECT '1 CHIPS POR SEDE' AS seccion, nombre AS sede, key AS clave_sede, codigo AS producto, pendientes + disponibles + reservados AS fisico, pendientes,
       disponibles, reservados, recibido_del_central, recibido_sin_origen_central, codigos_ingresados_directo,
       pendientes + disponibles + reservados - recibido_sin_origen_central AS fisico_si_se_revierte,
       CASE WHEN pendientes < 0 THEN 'REVISAR: PENDIENTES NEGATIVOS' WHEN recibido_sin_origen_central > 0 THEN 'TIENE STOCK SIN ORIGEN CENTRAL' ELSE 'OK' END AS situacion
FROM s WHERE pendientes <> 0 OR disponibles <> 0 OR reservados <> 0 OR recibido_sin_origen_central <> 0 ORDER BY nombre, codigo;

-- 2. Cada recepcion de chips que ninguna distribucion central respalda. La solicitud identifica el movimiento para revertirlo.
WITH p AS (
    SELECT x.*, to_jsonb(x) ->> 'revierte_solicitud' AS revierte FROM public.fg_chip_inventario_pendiente x
), inicio AS (SELECT min(fecha) AS desde FROM public.fg_chip_almacen_central)
SELECT '2 RECEPCIONES DE CHIPS SIN ORIGEN CENTRAL' AS seccion, f.nombre AS sede, p.cantidad, p.usuario,
       to_char(p.fecha AT TIME ZONE 'America/Lima', 'YYYY-MM-DD HH24:MI:SS') AS fecha_lima, p.solicitud,
       (SELECT COALESCE(sum(c.cantidad), 0) FROM public.fg_chip_almacen_central c WHERE c.producto_inventariable_id = p.producto_inventariable_id
            AND c.tipo = 'RECEPCION' AND c.fecha <= p.fecha) AS recibido_por_el_central_hasta_ese_momento,
       q.pendientes AS pendientes_de_la_sede_hoy,
       CASE WHEN r.solicitud IS NOT NULL THEN 'YA REVERTIDA'
            WHEN q.pendientes >= p.cantidad THEN 'SI, COMPLETA'
            ELSE 'NO: la sede ya uso parte, revisar a mano' END AS se_puede_revertir,
       CASE WHEN r.solicitud IS NOT NULL THEN 'REVERTIDA' WHEN i.desde IS NULL OR p.fecha < i.desde THEN 'ANTERIOR AL USO DEL ALMACEN CENTRAL: confirmar con la sede'
            ELSE 'REVISAR: SE REGISTRO CUANDO YA EXISTIA EL ALMACEN CENTRAL' END AS situacion
FROM p CROSS JOIN inicio i JOIN public.fg_planta f ON f.key = p.sede_origen
LEFT JOIN p r ON r.revierte = p.solicitud::text
CROSS JOIN LATERAL (SELECT COALESCE(sum(CASE WHEN x.tipo = 'RECEPCION' OR x.sede_destino = p.sede_origen THEN x.cantidad ELSE -x.cantidad END), 0) AS pendientes
    FROM p x WHERE x.producto_inventariable_id = p.producto_inventariable_id AND (x.sede_origen = p.sede_origen OR x.sede_destino = p.sede_origen)) q
WHERE p.tipo = 'RECEPCION' AND NOT EXISTS (SELECT 1 FROM public.fg_chip_almacen_central c
    WHERE c.solicitud = p.solicitud AND c.tipo = 'DISTRIBUCION' AND c.cantidad = p.cantidad AND c.sede_destino = p.sede_origen)
ORDER BY p.cantidad DESC, p.fecha;

-- 3. Codigos de chip escritos directamente en una sede (pantalla retirada): no pasaron por una recepcion ni una consolidacion.
SELECT '3 CODIGOS DE CHIP INGRESADOS DIRECTO' AS seccion, f.nombre AS sede, c.creado_por AS usuario, c.creado_en::date AS fecha, count(*) AS chips,
       count(*) FILTER (WHERE c.estado = 'DISPONIBLE') AS aun_disponibles, min(c.numero_chip) AS primero, max(c.numero_chip) AS ultimo
FROM public.fg_chip c
LEFT JOIN LATERAL (SELECT m.planta_destino_key FROM public.fg_chip_movimiento m WHERE m.chip_id = c.id AND m.tipo_movimiento = 'INGRESO' ORDER BY m.id LIMIT 1) m ON true
JOIN public.fg_planta f ON f.key = COALESCE(m.planta_destino_key, c.planta_actual_key)
WHERE NOT EXISTS (SELECT 1 FROM public.fg_chip_inventario_pendiente p WHERE p.tipo = 'CONSOLIDACION' AND upper(c.numero_chip) = ANY (p.codigos))
GROUP BY f.nombre, c.creado_por, c.creado_en::date ORDER BY 2, 4;

-- 4. Chips y material: lo que salio del central y no figura en la sede, y saldos centrales que no coinciden con su Kardex.
SELECT '4 CENTRAL Y SEDE NO COINCIDEN' AS seccion, 'CHIPS' AS material, 'Distribucion sin recepcion en la sede' AS problema, c.solicitud::text AS referencia,
       c.cantidad::bigint AS cantidad, c.usuario
FROM public.fg_chip_almacen_central c WHERE c.tipo = 'DISTRIBUCION' AND NOT EXISTS (SELECT 1 FROM public.fg_chip_inventario_pendiente p
    WHERE p.solicitud = c.solicitud AND p.tipo = 'RECEPCION' AND p.cantidad = c.cantidad AND p.sede_origen = c.sede_destino)
UNION ALL
SELECT '4 CENTRAL Y SEDE NO COINCIDEN', 'CHIPS', 'Saldo central distinto de su Kardex', s.producto_inventariable_id::text, s.saldo - k.total, NULL
FROM public.fg_chip_almacen_central_saldo s CROSS JOIN LATERAL (SELECT COALESCE(sum(CASE WHEN m.tipo IN ('RECEPCION', 'DEVOLUCION') THEN m.cantidad
    ELSE -m.cantidad END), 0) AS total FROM public.fg_chip_almacen_central m WHERE m.producto_inventariable_id = s.producto_inventariable_id) k WHERE s.saldo <> k.total
UNION ALL
SELECT '4 CENTRAL Y SEDE NO COINCIDEN', 'DG-' || c.serie || ' ' || c.recurso, 'Distribucion sin recepcion en la sede', c.solicitud::text, c.salida, c.usuario
FROM public.fg_almacen_central_movimiento c WHERE c.tipo = 'DISTRIBUCION' AND NOT EXISTS (SELECT 1 FROM public.fg_correlativo_movimiento m
    WHERE m.clave = 'CEN|' || c.solicitud || '|' || c.recurso AND m.entrada = c.salida AND m.planta_key = c.planta_destino)
UNION ALL
SELECT '4 CENTRAL Y SEDE NO COINCIDEN', 'DG-' || c.serie || ' ' || c.recurso, 'Anulado en la sede sin volver al central', c.solicitud::text, c.salida, a.usuario
FROM public.fg_almacen_central_movimiento c
JOIN public.fg_correlativo_movimiento m ON m.clave = 'CEN|' || c.solicitud || '|' || c.recurso
JOIN public.fg_correlativo_movimiento a ON a.movimiento_origen_id = m.id AND a.tipo = 'COMPENSACION'
WHERE c.tipo = 'DISTRIBUCION' AND NOT EXISTS (SELECT 1 FROM public.fg_almacen_central_movimiento d
    WHERE d.anula_solicitud = c.solicitud AND d.recurso = c.recurso)
UNION ALL
SELECT '4 CENTRAL Y SEDE NO COINCIDEN', 'DG-' || s.serie || ' ' || s.recurso, 'Saldo central distinto de su Kardex', NULL, s.saldo - k.total, NULL
FROM public.fg_almacen_central_saldo s CROSS JOIN LATERAL (SELECT COALESCE(sum(m.entrada - m.salida), 0) AS total
    FROM public.fg_almacen_central_movimiento m WHERE m.serie = s.serie AND m.recurso = s.recurso) k WHERE s.saldo <> k.total
UNION ALL
SELECT '4 CENTRAL Y SEDE NO COINCIDEN', 'DG-' || s.serie || ' CORRELATIVO', 'Numeros del central distintos de su saldo', NULL, s.saldo - k.total, NULL
FROM public.fg_almacen_central_saldo s CROSS JOIN LATERAL (SELECT COALESCE(sum(t.numero_hasta - t.numero_desde + 1), 0) AS total
    FROM public.fg_almacen_central_tramo t WHERE t.serie = s.serie) k WHERE s.recurso = 'CORRELATIVO' AND s.saldo <> k.total
ORDER BY 2, 3;

-- 5. Correlativos, hojas y stickers que sumaron stock en una sede sin salir del central.
WITH inicio AS (SELECT min(registrado_en) AS desde FROM public.fg_almacen_central_movimiento)
SELECT '5 MATERIAL DG SIN ORIGEN CENTRAL' AS seccion, f.nombre AS sede, 'DG-' || m.serie AS codigo, m.recurso, m.tipo, m.entrada AS cantidad,
       m.numero_desde, m.numero_hasta, m.usuario, to_char(m.registrado_en AT TIME ZONE 'America/Lima', 'YYYY-MM-DD HH24:MI:SS') AS fecha_lima,
       m.id AS movimiento, m.rango_id, m.motivo,
       CASE WHEN EXISTS (SELECT 1 FROM public.fg_correlativo_movimiento c WHERE c.movimiento_origen_id = m.id AND c.tipo = 'COMPENSACION') THEN 'YA ANULADO'
            WHEN r.rango_origen_id IS NOT NULL AND m.recurso = 'CORRELATIVO' THEN 'NUMEROS QUE LA SEDE YA TENIA EN SU RANGO MIXTO'
            WHEN i.desde IS NULL OR m.registrado_en < i.desde THEN 'ANTERIOR AL USO DEL ALMACEN CENTRAL: confirmar con la sede'
            ELSE 'REVISAR: SE REGISTRO CUANDO YA EXISTIA EL ALMACEN CENTRAL' END AS situacion
FROM public.fg_correlativo_movimiento m CROSS JOIN inicio i JOIN public.fg_planta f ON f.key = m.planta_key
LEFT JOIN public.fg_correlativo_certificado_sede r ON r.id = m.rango_id
WHERE m.entrada > 0 AND (m.tipo = 'AJUSTE' OR (m.tipo = 'RECEPCION' AND NOT EXISTS (SELECT 1 FROM public.fg_almacen_central_movimiento c
    WHERE c.tipo = 'DISTRIBUCION' AND m.clave = 'CEN|' || c.solicitud || '|' || c.recurso AND c.salida = m.entrada AND c.planta_destino = m.planta_key)))
ORDER BY 14 DESC, m.registrado_en;

-- 6. Sedes: saldos distintos de su Kardex, saldos negativos y numeros asignados a dos tipos a la vez.
SELECT '6 KARDEX DE SEDE' AS seccion, f.nombre AS sede, 'DG-' || s.serie || ' ' || s.recurso AS material, 'Saldo distinto de su Kardex' AS problema, s.saldo - k.total AS diferencia
FROM public.fg_correlativo_saldo s JOIN public.fg_planta f ON f.key = s.planta_key CROSS JOIN LATERAL (SELECT COALESCE(sum(m.entrada - m.salida), 0) AS total
    FROM public.fg_correlativo_movimiento m WHERE m.planta_key = s.planta_key AND m.serie = s.serie AND m.recurso = s.recurso) k WHERE s.saldo <> k.total
UNION ALL
SELECT '6 KARDEX DE SEDE', f.nombre, 'DG-' || s.serie || ' ' || s.recurso, 'Saldo negativo', s.saldo
FROM public.fg_correlativo_saldo s JOIN public.fg_planta f ON f.key = s.planta_key WHERE s.saldo < 0
UNION ALL
SELECT '6 KARDEX DE SEDE', f.nombre, format('DG-%s y DG-%s, numeros %s a %s', a.codigo_dg, b.codigo_dg, greatest(a.rango_inicio, b.rango_inicio), least(a.rango_fin, b.rango_fin)),
       'El mismo numero del rango mixto figura en dos tipos', least(a.rango_fin, b.rango_fin) - greatest(a.rango_inicio, b.rango_inicio) + 1
FROM public.fg_correlativo_certificado_sede a JOIN public.fg_correlativo_certificado_sede b ON b.rango_origen_id = a.rango_origen_id AND b.id > a.id
    AND a.rango_inicio <= b.rango_fin AND a.rango_fin >= b.rango_inicio
JOIN public.fg_planta f ON f.key = a.planta_key
WHERE a.estado <> 'ANULADO' AND b.estado <> 'ANULADO' AND a.codigo_dg <> b.codigo_dg
UNION ALL
SELECT '6 KARDEX DE SEDE', f.nombre, format('DG-%s, numeros %s a %s', r.codigo_dg, greatest(r.rango_inicio, t.numero_desde), least(r.rango_fin, t.numero_hasta)),
       'Numeros en la sede y tambien en el central', least(r.rango_fin, t.numero_hasta) - greatest(r.rango_inicio, t.numero_desde) + 1
FROM public.fg_correlativo_certificado_sede r JOIN public.fg_almacen_central_tramo t ON t.serie = r.codigo_dg AND t.numero_desde <= r.rango_fin AND t.numero_hasta >= r.rango_inicio
JOIN public.fg_planta f ON f.key = r.planta_key WHERE r.estado <> 'ANULADO'
ORDER BY 2, 3;

-- 7. Productos por cantidad con existencias cargadas directamente en una sede (ruta retirada).
SELECT '7 PRODUCTOS POR CANTIDAD' AS seccion, f.nombre AS sede, i.codigo AS producto, m.usuario, m.fecha_creacion::date AS fecha, sum(m.cantidad) AS cantidad
FROM public.fg_inventario_cantidad_movimiento m JOIN public.fg_planta f ON f.key = m.planta_key
JOIN public.fg_producto_inventariable i ON i.id = m.producto_inventariable_id
WHERE m.tipo_movimiento = 'INGRESO' AND m.sentido = 'ENTRADA' GROUP BY 2, 3, 4, 5 ORDER BY 2, 5;
ROLLBACK;

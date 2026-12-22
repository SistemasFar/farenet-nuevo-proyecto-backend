BEGIN READ ONLY;
SET LOCAL statement_timeout = '5s';
SET LOCAL lock_timeout = '2s';
SET LOCAL search_path = pg_catalog;

SELECT current_database() AS base, current_user AS rol_efectivo,
       current_setting('transaction_read_only') = 'on' AS solo_lectura,
       EXISTS (SELECT 1 FROM pg_stat_ssl WHERE pid = pg_backend_pid() AND ssl) AS tls,
       p.key AS planta, p.nombre AS sede, e.ruc, r.id AS rango,
       r.estado, r.numero_actual, r.rango_inicio, r.rango_fin,
       r.fecha_asignacion <= CURRENT_TIMESTAMP AS vigente,
       (r.id = elegido.id) AS rango_elegido_por_backend,
       (r.numero_actual < r.rango_fin) AS rango_con_saldo,
       c.id AS borrador, c.estado AS estado_borrador, c.numero_certificado,
       (p.activo AND e.activo AND upper(btrim(p.nombre)) = 'SURCO'
        AND e.ruc = '20521536463') AS corresponde_sede_y_emisor
FROM public.fg_planta p
JOIN public.fg_empresa e ON e.key = p.empresa_key
JOIN public.fg_correlativo_certificado_sede r ON r.planta_key = p.key AND r.id = 149
JOIN public.fg_certificado c ON c.planta_key = p.key AND c.id = 4
LEFT JOIN LATERAL (
    SELECT otro.id FROM public.fg_correlativo_certificado_sede otro
    WHERE otro.planta_key = p.key AND otro.estado = 'ACTIVO'
      AND otro.fecha_asignacion <= CURRENT_TIMESTAMP AND otro.numero_actual < otro.rango_fin
    ORDER BY otro.fecha_asignacion, otro.rango_inicio LIMIT 1
) elegido ON TRUE
WHERE current_database() = 'inspeccion' AND p.key = '98';

SELECT t.tgname, t.tgenabled, t.tgtype, p.oid::regprocedure AS funcion,
       p.prosecdef AS security_definer, p.proconfig AS configuracion_funcion,
       p.proowner::regrole AS propietario,
       ARRAY(SELECT a.attname::text
             FROM pg_attribute a
             WHERE a.attrelid = t.tgrelid AND a.attnum = ANY(t.tgattr::smallint[])
             ORDER BY a.attname::text COLLATE "C") AS columnas_update,
       md5(replace(p.prosrc, chr(13) || chr(10), chr(10))) AS md5_cuerpo,
       md5(replace(p.prosrc, chr(13) || chr(10), chr(10))) = '7a542b9e94d96355c4461faa3d832016'
            AND p.oid = 'public.fg_validar_cuenta_pago()'::regprocedure
            AND p.prosecdef AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
            AND t.tgtype = 23 AND t.tgqual IS NULL AND t.tgenabled = 'O'
            AND ARRAY(SELECT a.attname::text FROM pg_attribute a
                      WHERE a.attrelid = t.tgrelid AND a.attnum = ANY(t.tgattr::smallint[])
                      ORDER BY a.attname::text COLLATE "C") =
                ARRAY['cuenta_bancaria_key','cuentacorriente_key','entidad_bancaria_key_snapshot',
                      'entidad_bancaria_nombre_snapshot','entidadfinanciera_key',
                      'fechdeposito','nrooperacionbanco','tipocontado_key'] AS coincide_cuerpo_y_contexto_013
FROM pg_trigger t
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE current_database() = 'inspeccion' AND t.tgrelid = 'public.fg_pago'::regclass
  AND t.tgname = 'fg_validar_cuenta_pago_trg';

ROLLBACK;

BEGIN READ ONLY;
SELECT CASE WHEN count(*)=1 AND bool_and(unico)
    AND obj_description('public.fg_pago_caja'::regclass,'pg_class')='FAREGAS_CAJA015_CONFIRMADA_20261202'
    AND obj_description('public.fg_pago_historico_pendiente'::regclass,'pg_class')='FAREGAS_CAJA015_HISTORICOS_20261202' THEN 'CORTE_OK' ELSE 'CORTE_INVALIDO' END
FROM public.fg_pago_caja_corte;
SELECT CASE WHEN has_table_privilege('faregas_app_user','public.fg_pago_caja','SELECT')
    AND has_table_privilege('faregas_app_user','public.fg_pago_historico_pendiente','SELECT')
    AND has_table_privilege('faregas_app_user','public.fg_pago_preparacion','INSERT')
    AND NOT has_table_privilege('faregas_app_user','public.fg_pago_caja_corte','UPDATE,DELETE,TRUNCATE')
    AND (
        SELECT bool_and(has_table_privilege('faregas_app_user',tabla,'INSERT')
            AND NOT has_table_privilege('faregas_app_user',tabla,'UPDATE,DELETE,TRUNCATE'))
        FROM unnest(ARRAY['public.fg_pago_confirmacion','public.fg_pago_confirmacion_solicitud',
                    'public.fg_pago_devolucion','public.fg_pago_devolucion_detalle']) AS objetos(tabla)
    ) AND EXISTS (SELECT FROM public.fg_permiso WHERE clave='FAREGAS_CONFIRMAR_DEVOLUCION' AND activo)
    THEN 'ACL_OK' ELSE 'ACL_INVALIDO' END;
SELECT count(*) FROM (SELECT id FROM public.fg_pago_caja LIMIT 1) muestra;
SELECT count(*) FROM (SELECT pago_id FROM public.fg_pago_historico_pendiente LIMIT 1) muestra;
ROLLBACK;

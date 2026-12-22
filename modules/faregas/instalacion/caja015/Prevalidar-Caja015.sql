BEGIN READ ONLY;
SELECT CASE WHEN :'db' = current_database()
    AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999
    AND EXISTS (SELECT FROM pg_stat_ssl WHERE pid=pg_backend_pid() AND ssl)
    AND EXISTS (SELECT FROM pg_roles WHERE rolname='faregas_app_user')
    THEN 'DESTINO_OK' ELSE 'DESTINO_INVALIDO' END;
SELECT CASE WHEN (
    SELECT count(*) FROM pg_constraint WHERE conrelid=to_regclass('public.fg_pago')
        AND convalidated AND conname IN ('fk_fg_pago_cuenta_bancaria','ck_fg_pago_cuenta_bancaria')
    )=2 AND (
    SELECT count(*) FROM pg_trigger WHERE tgenabled IN ('O','A') AND
       ((tgrelid=to_regclass('public.fg_pago') AND tgname='fg_validar_cuenta_pago_trg')
        OR (tgrelid=to_regclass('public.fg_cuenta_bancaria') AND tgname='fg_preservar_cuenta_bancaria_trg')
        OR (tgrelid=to_regclass('public.fg_cuenta_bancaria_rotacion') AND tgname='fg_preservar_rotacion_cuenta_trg'))
    )=3 AND EXISTS (
        SELECT FROM pg_index WHERE indexrelid=to_regclass('public.ix_fg_pago_cuenta_bancaria') AND indisvalid
    ) THEN 'BANCO_013_OK' ELSE 'BANCO_013_INCOMPLETO' END;
WITH esperados(nombre) AS (VALUES ('fg_pago_preparacion'), ('fg_pago_confirmacion'), ('fg_pago_confirmacion_solicitud'),
    ('fg_pago_devolucion'), ('fg_pago_devolucion_detalle'), ('fg_pago_caja_corte'), ('fg_pago_caja'),
    ('fg_pago_historico_pendiente'))
SELECT CASE count(to_regclass('public.'||nombre)) WHEN 0 THEN 'CAJA_015_AUSENTE'
    WHEN 8 THEN 'CAJA_015_PRESENTE' ELSE 'CAJA_015_PARCIAL' END FROM esperados;
SELECT CASE WHEN has_schema_privilege(current_user,'public','CREATE') AND (
    SELECT count(*) FROM pg_class WHERE oid IN (to_regclass('public.fg_pago'), to_regclass('public.fg_certificado'),
        to_regclass('public.fg_planta'), to_regclass('public.fg_orden_pago'),
        to_regclass('public.fg_credito'), to_regclass('public.fg_permiso'))
        AND pg_has_role(current_user,relowner,'USAGE')
    )=6 THEN 'DBA_015_OK' ELSE 'DBA_015_INSUFICIENTE' END;
SELECT CASE WHEN has_table_privilege('faregas_app_user','public.fg_pago','SELECT')
    AND has_table_privilege('faregas_app_user','public.fg_pago','INSERT')
    AND has_table_privilege('faregas_app_user','public.fg_orden_pago','UPDATE')
    AND has_table_privilege('faregas_app_user','public.fg_credito','UPDATE')
    THEN 'APP_ACL_OK' ELSE 'APP_ACL_INVALIDO' END;
ROLLBACK;

BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;
DO $check$
BEGIN
    IF current_database() <> 'inspeccion' OR current_user <> 'fareserver'
       OR NOT EXISTS (SELECT FROM pg_catalog.pg_namespace WHERE nspname='faregas_migracion_once'
                      AND pg_catalog.pg_get_userbyid(nspowner)='fareserver') THEN
        RAISE EXCEPTION 'Se requiere el rol efectivo fareserver y su esquema dedicado';
    END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='faregas_migracion_once' AND NOT rolcanlogin)
       OR EXISTS (SELECT FROM pg_stat_activity WHERE usename='faregas_migracion_once')
       OR NOT EXISTS (
           SELECT FROM pg_class WHERE oid=to_regclass('faregas_migracion_once.autorizacion')
           AND relkind='r' AND pg_get_userbyid(relowner)=current_user
    ) THEN
        RAISE EXCEPTION 'Se requiere NOLOGIN, cero sesiones y la auditoría anterior del propietario';
    END IF;
END
$check$;
LOCK TABLE faregas_migracion_once.autorizacion IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE IF NOT EXISTS faregas_migracion_once.autorizacion_v2 (
    intento uuid PRIMARY KEY,
    huella text NOT NULL CHECK (huella ~ '^[a-f0-9]{64}$'),
    huella_previa text NOT NULL CHECK (huella_previa ~ '^[a-f0-9]{64}$'),
    alcance jsonb NOT NULL,
    emitida timestamptz NOT NULL,
    vence timestamptz NOT NULL,
    consumida timestamptz
);
LOCK TABLE faregas_migracion_once.autorizacion_v2 IN SHARE ROW EXCLUSIVE MODE;
DO $audit$
BEGIN
    IF NOT EXISTS (
        SELECT FROM pg_class WHERE oid=to_regclass('faregas_migracion_once.autorizacion_v2')
        AND relkind='r' AND pg_get_userbyid(relowner)=current_user
    ) OR EXISTS (
        SELECT FROM faregas_migracion_once.autorizacion
        WHERE consumida IS NOT NULL OR vence>clock_timestamp()
    ) OR EXISTS (
        SELECT FROM faregas_migracion_once.autorizacion_v2
        WHERE consumida IS NOT NULL OR vence>clock_timestamp()
    ) THEN
        RAISE EXCEPTION 'Hay una autorización activa o consumida, o la auditoría no es del propietario';
    END IF;
END
$audit$;
REVOKE ALL ON TABLE faregas_migracion_once.autorizacion_v2 FROM PUBLIC;
REVOKE ALL ON SCHEMA faregas_migracion_once FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION faregas_migracion_once.aplicar_secuencias(text) FROM faregas_migracion_once;

CREATE OR REPLACE FUNCTION faregas_migracion_once.estado_autorizacion(huella_aprobada text, intento_aprobado uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $status$
DECLARE
    registro record;
BEGIN
    IF current_database()<>'inspeccion' OR session_user<>'faregas_migracion_once' OR current_user<>'fareserver'
       OR current_setting('transaction_isolation')<>'serializable'
       OR current_setting('session_replication_role')<>'origin'
       OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname=session_user AND rolcanlogin
                      AND rolvaliduntil>clock_timestamp() AND rolvaliduntil<>'infinity'::timestamptz)
       OR EXISTS (SELECT FROM pg_event_trigger WHERE evtenabled IN ('O','A')
                  AND evtevent IN ('ddl_command_start','ddl_command_end')
                  AND (evttags IS NULL OR 'ALTER SEQUENCE'=ANY(evttags))) THEN
        RETURN 'CONTEXTO_INVALIDO';
    END IF;
    SELECT vence,consumida INTO registro FROM faregas_migracion_once.autorizacion_v2
    WHERE huella=huella_aprobada AND intento=intento_aprobado;
    IF NOT FOUND THEN RETURN 'AUSENTE'; END IF;
    IF registro.consumida IS NOT NULL THEN RETURN 'CONSUMIDA'; END IF;
    IF registro.vence<=clock_timestamp() THEN RETURN 'VENCIDA'; END IF;
    RETURN 'VIGENTE';
END
$status$;

CREATE OR REPLACE FUNCTION faregas_migracion_once.aplicar_secuencias(huella_aprobada text, intento_aprobado uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $body$
DECLARE
    permitidas jsonb;
    item jsonb;
    tecnico record;
    seq_oid oid;
    tabla_oid oid;
    secuencia text;
    ultimo bigint;
    usada boolean;
    maximo_actual bigint;
    siguiente bigint;
    piso bigint;
BEGIN
    IF current_database() <> 'inspeccion' OR session_user <> 'faregas_migracion_once' OR current_user <> 'fareserver'
       OR current_setting('transaction_isolation') <> 'serializable'
       OR current_setting('session_replication_role') <> 'origin'
       OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname=session_user AND rolcanlogin
                      AND rolvaliduntil>clock_timestamp() AND rolvaliduntil<>'infinity'::timestamptz)
       OR EXISTS (SELECT FROM pg_event_trigger WHERE evtenabled IN ('O','A')
                  AND evtevent IN ('ddl_command_start','ddl_command_end')
                  AND (evttags IS NULL OR 'ALTER SEQUENCE'=ANY(evttags))) THEN
        RAISE EXCEPTION USING ERRCODE='FG003', MESSAGE='Contexto de autorización inválido';
    END IF;
    UPDATE faregas_migracion_once.autorizacion_v2
       SET consumida=clock_timestamp()
     WHERE huella=huella_aprobada AND intento=intento_aprobado
       AND consumida IS NULL AND vence>clock_timestamp()
     RETURNING alcance INTO permitidas;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE='FG001', MESSAGE='Autorización inválida o consumida';
    END IF;
    FOR item IN SELECT value FROM jsonb_array_elements(permitidas) ORDER BY value->>'secuencia'
    LOOP
        IF (item->>'secuencia') !~ '^public\.fg_[a-z0-9_]+$'
           OR (item->>'tabla') !~ '^fg_[a-z0-9_]+$'
           OR (item->>'columna') !~ '^[a-z][a-z0-9_]*$' THEN
            RAISE EXCEPTION USING ERRCODE='FG002', MESSAGE='Identificador fuera del plan';
        END IF;
        secuencia := format('%I.%I','public',split_part(item->>'secuencia','.',2));
        seq_oid := to_regclass(secuencia);
        tabla_oid := to_regclass(format('%I.%I','public',item->>'tabla'));
        IF seq_oid IS DISTINCT FROM (item->>'oid')::oid OR tabla_oid IS NULL
           OR NOT EXISTS (SELECT FROM pg_locks WHERE pid=pg_backend_pid() AND locktype='relation'
                          AND relation=tabla_oid AND mode='ShareRowExclusiveLock' AND granted)
           OR NOT EXISTS (
                SELECT FROM pg_class c JOIN pg_class t ON t.oid=tabla_oid
                JOIN pg_attribute a ON a.attrelid=t.oid AND a.attname=item->>'columna' AND NOT a.attisdropped
                JOIN pg_constraint k ON k.conrelid=t.oid AND k.contype='p' AND a.attnum=ANY(k.conkey)
                WHERE c.oid=seq_oid AND c.relkind='S' AND t.relkind IN ('r','p')
                AND pg_get_userbyid(c.relowner)=current_user AND t.relowner=c.relowner
                AND to_regclass(pg_get_serial_sequence(format('%I.%I','public',item->>'tabla'),item->>'columna'))=seq_oid)
        THEN
            RAISE EXCEPTION USING ERRCODE='FG002', MESSAGE='Secuencia, propietario, PK o bloqueo no coincide';
        END IF;
        EXECUTE 'ALTER SEQUENCE ' || secuencia || ' OWNER TO CURRENT_USER';
        SELECT s.* INTO tecnico FROM pg_sequence s WHERE seqrelid=seq_oid;
        IF NOT FOUND OR tecnico.seqincrement<>1 OR tecnico.seqcache<>1 OR tecnico.seqcycle
           OR tecnico.seqstart IS DISTINCT FROM (item->>'inicio')::bigint
           OR tecnico.seqmin IS DISTINCT FROM (item->>'minimo')::bigint
           OR tecnico.seqmax IS DISTINCT FROM (item->>'tope')::bigint
           OR NOT EXISTS (SELECT FROM pg_locks WHERE pid=pg_backend_pid() AND locktype='relation'
                          AND relation=seq_oid AND mode='AccessExclusiveLock' AND granted)
        THEN
            RAISE EXCEPTION USING ERRCODE='FG002', MESSAGE='Configuración de secuencia no coincide';
        END IF;
        EXECUTE 'SELECT last_value, is_called FROM ' || secuencia INTO ultimo, usada;
        IF ultimo IS DISTINCT FROM (item->>'ultimo')::bigint OR usada IS DISTINCT FROM (item->>'usada')::boolean THEN
            RAISE EXCEPTION USING ERRCODE='FG002', MESSAGE='Estado aprobado de secuencia cambió';
        END IF;
        EXECUTE format('SELECT max(%I)::bigint FROM %I.%I',item->>'columna','public',item->>'tabla')
            INTO maximo_actual;
        piso := (item->>'piso')::bigint;
        siguiente := (item->>'siguiente')::bigint;
        IF maximo_actual IS DISTINCT FROM (item->>'maximo_final')::bigint
           OR (maximo_actual IS NOT NULL AND siguiente <= maximo_actual)
           OR siguiente IS DISTINCT FROM greatest(ultimo + usada::int, piso + 1)
           OR siguiente > tecnico.seqmax OR siguiente < tecnico.seqmin
           OR siguiente - (ultimo + usada::int) > 100000 THEN
            RAISE EXCEPTION USING ERRCODE='FG002', MESSAGE='Datos o avance fuera del plan';
        END IF;
        IF siguiente > ultimo + usada::int THEN
            EXECUTE format('ALTER SEQUENCE %s RESTART WITH %s',secuencia,siguiente);
        END IF;
    END LOOP;
END
$body$;
REVOKE ALL ON FUNCTION faregas_migracion_once.aplicar_secuencias(text,uuid),faregas_migracion_once.estado_autorizacion(text,uuid) FROM PUBLIC;
GRANT USAGE ON SCHEMA faregas_migracion_once TO faregas_migracion_once;
GRANT EXECUTE ON FUNCTION faregas_migracion_once.aplicar_secuencias(text,uuid),faregas_migracion_once.estado_autorizacion(text,uuid) TO faregas_migracion_once;
DO $acl$
BEGIN
    IF EXISTS (
        SELECT FROM pg_catalog.pg_proc p
        CROSS JOIN LATERAL pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
        WHERE p.oid IN ('faregas_migracion_once.aplicar_secuencias(text,uuid)'::regprocedure,
                        'faregas_migracion_once.estado_autorizacion(text,uuid)'::regprocedure)
        AND a.grantee NOT IN (p.proowner, 'faregas_migracion_once'::pg_catalog.regrole::oid)
    ) OR has_function_privilege('faregas_migracion_once','faregas_migracion_once.aplicar_secuencias(text)','EXECUTE')
      OR has_function_privilege('faregas_app_user','faregas_migracion_once.aplicar_secuencias(text,uuid)','EXECUTE')
      OR has_function_privilege('faregas_app_user','faregas_migracion_once.estado_autorizacion(text,uuid)','EXECUTE')
      OR has_table_privilege('faregas_migracion_once','faregas_migracion_once.autorizacion_v2','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
      OR has_table_privilege('faregas_app_user','faregas_migracion_once.autorizacion_v2','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') THEN
        RAISE EXCEPTION 'Permisos de ejecución preexistentes fuera del alcance autorizado';
    END IF;
END
$acl$;

-- AUTORIZACION_DE_PLAN
COMMIT;

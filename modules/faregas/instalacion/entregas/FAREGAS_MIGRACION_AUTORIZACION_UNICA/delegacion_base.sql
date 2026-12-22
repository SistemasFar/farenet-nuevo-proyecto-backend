BEGIN;
DO $check$
BEGIN
    IF current_user <> 'fareserver'
       OR NOT EXISTS (SELECT FROM pg_catalog.pg_namespace WHERE nspname='faregas_migracion_once'
                      AND pg_catalog.pg_get_userbyid(nspowner)='fareserver') THEN
        RAISE EXCEPTION 'Se requiere el rol efectivo fareserver y su esquema dedicado';
    END IF;
    IF EXISTS (
        SELECT FROM pg_catalog.pg_depend d JOIN pg_catalog.pg_namespace n ON n.oid=d.refobjid
        WHERE d.refclassid='pg_catalog.pg_namespace'::pg_catalog.regclass AND n.nspname='faregas_migracion_once'
    ) OR EXISTS (
        SELECT FROM pg_catalog.pg_namespace n
        CROSS JOIN LATERAL pg_catalog.aclexplode(coalesce(n.nspacl,pg_catalog.acldefault('n',n.nspowner))) a
        WHERE n.nspname='faregas_migracion_once' AND a.grantee<>n.nspowner
    ) THEN
        RAISE EXCEPTION 'El esquema de autorización debe estar vacío y ser privado';
    END IF;
END
$check$;
REVOKE ALL ON SCHEMA faregas_migracion_once FROM PUBLIC;
CREATE TABLE faregas_migracion_once.autorizacion (
    huella text PRIMARY KEY CHECK (huella ~ '^[a-f0-9]{64}$'),
    alcance jsonb NOT NULL,
    vence timestamptz NOT NULL,
    consumida timestamptz
);
REVOKE ALL ON TABLE faregas_migracion_once.autorizacion FROM PUBLIC;

CREATE FUNCTION faregas_migracion_once.aplicar_secuencias(huella_aprobada text)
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
    IF session_user <> 'faregas_migracion_once' OR current_user <> 'fareserver'
       OR current_setting('transaction_isolation') <> 'serializable'
       OR current_setting('session_replication_role') <> 'origin'
       OR EXISTS (SELECT FROM pg_event_trigger WHERE evtenabled IN ('O','A')
                  AND evtevent IN ('ddl_command_start','ddl_command_end')
                  AND (evttags IS NULL OR 'ALTER SEQUENCE'=ANY(evttags))) THEN
        RAISE EXCEPTION USING ERRCODE='FG003', MESSAGE='Contexto de autorización inválido';
    END IF;
    UPDATE faregas_migracion_once.autorizacion
       SET consumida=clock_timestamp()
     WHERE huella=huella_aprobada AND consumida IS NULL AND vence>clock_timestamp()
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
REVOKE ALL ON FUNCTION faregas_migracion_once.aplicar_secuencias(text) FROM PUBLIC;
GRANT USAGE ON SCHEMA faregas_migracion_once TO faregas_migracion_once;
GRANT EXECUTE ON FUNCTION faregas_migracion_once.aplicar_secuencias(text) TO faregas_migracion_once;
DO $acl$
BEGIN
    IF EXISTS (
        SELECT FROM pg_catalog.pg_proc p
        CROSS JOIN LATERAL pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
        WHERE p.oid='faregas_migracion_once.aplicar_secuencias(text)'::pg_catalog.regprocedure
        AND a.grantee NOT IN (p.proowner, 'faregas_migracion_once'::pg_catalog.regrole::oid)
    ) THEN
        RAISE EXCEPTION 'Permisos de ejecución preexistentes fuera del alcance autorizado';
    END IF;
END
$acl$;

-- AUTORIZACION_DE_PLAN
COMMIT;

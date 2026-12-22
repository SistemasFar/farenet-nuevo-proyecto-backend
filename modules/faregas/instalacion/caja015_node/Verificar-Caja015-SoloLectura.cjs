'use strict';

const fs = require('node:fs');
const path = require('node:path');

const OBJETOS = [
    'fg_pago_preparacion', 'fg_pago_confirmacion', 'fg_pago_confirmacion_solicitud',
    'fg_pago_devolucion', 'fg_pago_devolucion_detalle', 'fg_pago_caja_corte',
    'fg_pago_caja', 'fg_pago_historico_pendiente',
];

const SQL_VERIFICACION = `
WITH
esperados(nombre) AS (
    VALUES
        ('fg_pago_preparacion'),
        ('fg_pago_confirmacion'),
        ('fg_pago_confirmacion_solicitud'),
        ('fg_pago_devolucion'),
        ('fg_pago_devolucion_detalle'),
        ('fg_pago_caja_corte'),
        ('fg_pago_caja'),
        ('fg_pago_historico_pendiente')
),
objetos AS (
    SELECT
        count(to_regclass('public.' || nombre))::int AS presentes,
        COALESCE(
            jsonb_agg(nombre ORDER BY nombre) FILTER (WHERE to_regclass('public.' || nombre) IS NOT NULL),
            '[]'::jsonb
        ) AS lista,
        COALESCE(
            bool_and(NOT pg_has_role('faregas_app_user', c.relowner, 'MEMBER')),
            false
        ) AS propietarios_no_app_ok
    FROM esperados e
    LEFT JOIN pg_class c ON c.oid = to_regclass('public.' || e.nombre)
),
banco_013 AS (
    SELECT (
        (
            SELECT count(*)
            FROM pg_constraint
            WHERE conrelid = to_regclass('public.fg_pago')
              AND convalidated
              AND conname IN ('fk_fg_pago_cuenta_bancaria', 'ck_fg_pago_cuenta_bancaria')
        ) = 2
        AND (
            SELECT count(*)
            FROM pg_trigger
            WHERE tgenabled IN ('O', 'A')
              AND (
                  (tgrelid = to_regclass('public.fg_pago') AND tgname = 'fg_validar_cuenta_pago_trg')
                  OR (tgrelid = to_regclass('public.fg_cuenta_bancaria') AND tgname = 'fg_preservar_cuenta_bancaria_trg')
                  OR (tgrelid = to_regclass('public.fg_cuenta_bancaria_rotacion') AND tgname = 'fg_preservar_rotacion_cuenta_trg')
              )
        ) = 3
        AND EXISTS (
            SELECT 1
            FROM pg_index
            WHERE indexrelid = to_regclass('public.ix_fg_pago_cuenta_bancaria')
              AND indisvalid
        )
    ) AS ok
),
comentarios AS (
    SELECT
        COALESCE(obj_description(to_regclass('public.fg_pago_caja'), 'pg_class'), '') AS vista_caja,
        COALESCE(obj_description(to_regclass('public.fg_pago_historico_pendiente'), 'pg_class'), '') AS vista_historicos
),
permiso AS (
    SELECT EXISTS (
        SELECT 1 FROM public.fg_permiso WHERE clave = 'FAREGAS_CONFIRMAR_DEVOLUCION' AND activo = TRUE
    ) AS activo
),
acl AS (
    SELECT (
        EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'faregas_app_user')
        AND has_table_privilege('faregas_app_user', 'public.fg_pago_caja', 'SELECT')
        AND has_table_privilege('faregas_app_user', 'public.fg_pago_historico_pendiente', 'SELECT')
        AND has_table_privilege('faregas_app_user', 'public.fg_pago_preparacion', 'SELECT')
        AND has_table_privilege('faregas_app_user', 'public.fg_pago_preparacion', 'INSERT')
        AND has_table_privilege('faregas_app_user', 'public.fg_pago_preparacion', 'UPDATE')
        AND has_table_privilege('faregas_app_user', 'public.fg_pago_preparacion', 'DELETE')
        AND NOT has_table_privilege('faregas_app_user', 'public.fg_pago_caja_corte', 'INSERT,UPDATE,DELETE,TRUNCATE')
        AND NOT pg_has_role('faregas_app_user', (SELECT relowner FROM pg_class WHERE oid=to_regclass('public.fg_pago_caja_corte')), 'MEMBER')
        AND has_table_privilege('faregas_app_user', 'public.fg_pago', 'SELECT')
        AND has_table_privilege('faregas_app_user', 'public.fg_pago', 'INSERT')
        AND has_table_privilege('faregas_app_user', 'public.fg_orden_pago', 'UPDATE')
        AND has_table_privilege('faregas_app_user', 'public.fg_credito', 'UPDATE')
        AND has_table_privilege('faregas_app_user', 'public.fg_cuenta_bancaria', 'SELECT')
        AND NOT has_table_privilege('faregas_app_user', 'public.fg_cuenta_bancaria', 'INSERT,UPDATE,DELETE,TRUNCATE')
        AND NOT has_function_privilege('faregas_app_user', to_regprocedure('public.fg_gestionar_cuenta_bancaria(text,text,text)'), 'EXECUTE')
        AND (
            SELECT bool_and(
                has_table_privilege('faregas_app_user', tabla, 'SELECT')
                AND has_table_privilege('faregas_app_user', tabla, 'INSERT')
                AND NOT has_table_privilege('faregas_app_user', tabla, 'UPDATE,DELETE,TRUNCATE')
            )
            FROM unnest(ARRAY[
                'public.fg_pago_confirmacion',
                'public.fg_pago_confirmacion_solicitud',
                'public.fg_pago_devolucion',
                'public.fg_pago_devolucion_detalle'
            ]) AS t(tabla)
        )
    ) AS ok
),
huella AS (
    SELECT upper(encode(
        sha256(
            convert_to(
                concat_ws('|',
                    'CAJA015_V1',
                    current_database(),
                    COALESCE(obj_description(to_regclass('public.fg_pago_caja'), 'pg_class'), ''),
                    COALESCE(obj_description(to_regclass('public.fg_pago_historico_pendiente'), 'pg_class'), ''),
                    COALESCE((
                        SELECT string_agg(c.relname::text || ':' || c.relkind::text, ',' ORDER BY c.relname::text)
                        FROM pg_class c
                        JOIN pg_namespace n ON n.oid = c.relnamespace
                        WHERE n.nspname = 'public'
                          AND c.relname IN (
                              'fg_pago_preparacion','fg_pago_confirmacion','fg_pago_confirmacion_solicitud',
                              'fg_pago_devolucion','fg_pago_devolucion_detalle','fg_pago_caja_corte',
                              'fg_pago_caja','fg_pago_historico_pendiente'
                          )
                    ), ''),
                    COALESCE((
                        SELECT string_agg(c.relname::text || '.' || a.attname::text || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY c.relname::text, a.attnum)
                        FROM pg_class c
                        JOIN pg_namespace n ON n.oid = c.relnamespace
                        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
                        WHERE n.nspname = 'public'
                          AND c.relname IN (
                              'fg_pago_preparacion','fg_pago_confirmacion','fg_pago_confirmacion_solicitud',
                              'fg_pago_devolucion','fg_pago_devolucion_detalle','fg_pago_caja_corte',
                              'fg_pago_caja','fg_pago_historico_pendiente'
                          )
                    ), ''),
                    CASE WHEN EXISTS (
                        SELECT 1 FROM public.fg_permiso WHERE clave = 'FAREGAS_CONFIRMAR_DEVOLUCION' AND activo = TRUE
                    ) THEN 'PERMISO_OK' ELSE 'PERMISO_NO' END
                ),
                'UTF8'
            )
        ),
        'hex'
    )) AS sha256
)
SELECT
    current_database() AS base_datos,
    session_user AS usuario_sesion,
    current_setting('transaction_read_only') = 'on' AS solo_lectura,
    COALESCE((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false) AS tls,
    current_setting('server_version_num')::int AS version_pg_num,
    current_user AS usuario_sonda,
    b.ok AS banco_013_ok,
    o.presentes AS objetos_015_presentes,
    o.lista AS objetos_015,
    o.propietarios_no_app_ok,
    cm.vista_caja AS comentario_vista_caja,
    cm.vista_historicos AS comentario_vista_historicos,
    pm.activo AS permiso_devolucion_activo,
    a.ok AS acl_app_user_ok,
    h.sha256 AS huella_estructural_sha256
FROM banco_013 b, objetos o, comentarios cm, permiso pm, acl a, huella h;
`;

const FK = [
    ['fg_pago_preparacion','certificado_id','fg_certificado','id','c'],
    ['fg_pago_confirmacion','pago_id','fg_pago','id','r'],
    ['fg_pago_confirmacion','planta_key','fg_planta','key','a'],
    ['fg_pago_confirmacion_solicitud','certificado_id','fg_certificado','id','r'],
    ['fg_pago_devolucion','orden_pago_id','fg_orden_pago','id','r'],
    ['fg_pago_devolucion','credito_id','fg_credito','id','r'],
    ['fg_pago_devolucion','planta_key','fg_planta','key','a'],
    ['fg_pago_devolucion_detalle','devolucion_id','fg_pago_devolucion','id','r'],
    ['fg_pago_devolucion_detalle','pago_id','fg_pago_confirmacion','pago_id','r'],
];

const PK = {
    fg_pago_preparacion: 'certificado_id', fg_pago_confirmacion: 'pago_id',
    fg_pago_confirmacion_solicitud: 'certificado_id,id', fg_pago_devolucion: 'id',
    fg_pago_devolucion_detalle: 'devolucion_id,pago_id', fg_pago_caja_corte: 'unico',
};
const CHECKS = {
    fg_pago_preparacion: ['datos'],
    fg_pago_confirmacion: ['importe','usuario','origen','check'],
    fg_pago_confirmacion_solicitud: ['huella'],
    fg_pago_devolucion: ['importe','usuario','autorizacion','motivo','referencia','huella'],
    fg_pago_devolucion_detalle: ['importe'],
    fg_pago_caja_corte: ['unico'],
};
const INDEXES = ['fg_pago_confirmacion_periodo_idx','fg_pago_devolucion_periodo_idx',
    'fg_pago_devolucion_credito_idx','fg_pago_devolucion_detalle_pago_idx'];
const COLUMNAS = {
    fg_pago_preparacion: 'certificado_id:bigint!|datos:jsonb!|actualizado_por:text!|actualizado_en:timestamp with time zone!',
    fg_pago_confirmacion: 'pago_id:bigint!|planta_key:character varying(20)!|importe:numeric(14,2)!|fecha_efectiva:timestamp with time zone!|usuario:text!|origen:text!|registrado_en:timestamp with time zone!|evidencia:text?',
    fg_pago_confirmacion_solicitud: 'certificado_id:bigint!|id:uuid!|huella:text!|usuario:text!|registrado_en:timestamp with time zone!',
    fg_pago_devolucion: 'id:uuid!|orden_pago_id:bigint!|credito_id:bigint?|planta_key:character varying(20)!|importe:numeric(14,2)!|fecha_efectiva:timestamp with time zone!|usuario:text!|autorizacion:text!|motivo:text!|referencia:text!|huella:text!|registrado_en:timestamp with time zone!',
    fg_pago_devolucion_detalle: 'devolucion_id:uuid!|pago_id:bigint!|importe:numeric(14,2)!',
    fg_pago_caja_corte: 'unico:boolean!|instalado_en:timestamp with time zone!',
};
const VISTAS = {
    fg_pago_caja: ['fg_pago_confirmacion','fecha_efectiva','importe_confirmado','planta_caja_key'],
    fg_pago_historico_pendiente: ['fg_pago_caja_corte','fecha_registro','instalado_en',/NOT\s*\(?\s*EXISTS/i,'fg_pago_confirmacion'],
};

async function validarRestricciones(client) {
    const { rows } = await client.query(`
        SELECT t.relname AS tabla,c.conname AS nombre,c.contype AS tipo,c.convalidated AS valida,
               f.relname AS destino,c.confdeltype AS borrado,
               ARRAY(SELECT a.attname::text FROM unnest(c.conkey) WITH ORDINALITY AS k(attnum,ord)
                     JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum=k.attnum ORDER BY k.ord) AS columnas,
               ARRAY(SELECT a.attname::text FROM unnest(c.confkey) WITH ORDINALITY AS k(attnum,ord)
                     JOIN pg_attribute a ON a.attrelid=f.oid AND a.attnum=k.attnum ORDER BY k.ord) AS destino_columnas
        FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid
        LEFT JOIN pg_class f ON f.oid=c.confrelid AND f.relnamespace='public'::regnamespace
        WHERE t.relnamespace='public'::regnamespace AND t.relname=ANY($1::text[])
    `, [Object.keys(PK)]);
    const validas = rows.filter(r => r.valida);
    const fks = FK.every(([t,col,d,ref,del]) => validas.some(r => r.tipo==='f' && r.tabla===t &&
        r.columnas.join()===col && r.destino===d && r.destino_columnas.join()===ref && r.borrado===del));
    const pks = Object.entries(PK).every(([tabla, cols]) => validas.some(r => r.tipo==='p' && r.tabla===tabla && r.columnas.join()===cols));
    const checks = Object.entries(CHECKS).every(([tabla, sufijos]) => sufijos.every(sufijo => {
        const nombre = sufijo==='check' ? tabla + '_check' : tabla + '_' + sufijo + '_check';
        return validas.some(r => r.tipo==='c' && r.tabla===tabla && r.nombre===nombre);
    }));
    const referenciaUnica = validas.some(r => r.tabla==='fg_pago_devolucion' && r.tipo==='u' && r.columnas.join()==='planta_key,referencia');
    const indices = (await client.query(`
        SELECT count(*)::int AS cantidad FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
        WHERE c.relnamespace='public'::regnamespace AND c.relname=ANY($1::text[]) AND i.indisvalid AND i.indisready
    `,[INDEXES])).rows[0].cantidad;
    return fks && pks && checks && referenciaUnica && indices===INDEXES.length;
}

async function verificar(client) {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    try {
        const { rows: [gate] } = await client.query(`
            SELECT current_database() AS base, current_user AS usuario, session_user AS sesion,
                   current_setting('server_version_num')::int AS version,
                   current_setting('transaction_read_only')='on' AS lectura,
                   COALESCE((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false) AS tls,
                   ARRAY(SELECT x FROM unnest($1::text[]) x WHERE to_regclass('public.'||x) IS NULL) AS faltantes
        `,[OBJETOS]);
        if (gate.base!=='inspeccion' || gate.version<170000 || gate.version>=180000 ||
            gate.usuario!=='faregas_app_user' || gate.sesion!==gate.usuario || !gate.lectura || !gate.tls) {
            return { ok:false, error:'CONEXION_FAREGAS_NO_VERIFICADA' };
        }
        if (gate.faltantes.length) return { ok:false,error:'CAJA015_OBJETOS_FALTANTES',faltantes:gate.faltantes };
        const { rows: [row] } = await client.query(SQL_VERIFICACION);
        const fallos = [];
        if (!row.banco_013_ok) fallos.push('BANCO_013');
        if (!row.acl_app_user_ok || !row.propietarios_no_app_ok) fallos.push('ACL_O_PROPIETARIOS');
        if (!row.permiso_devolucion_activo) fallos.push('PERMISO_DEVOLUCION');
        const columnas = await client.query(`
            SELECT c.relname AS tabla, string_agg(a.attname || ':' || format_type(a.atttypid,a.atttypmod) ||
              CASE WHEN a.attnotnull THEN '!' ELSE '?' END,'|' ORDER BY a.attnum) AS contrato
            FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
            WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' AND c.relname=ANY($1::text[])
            GROUP BY c.relname
        `,[Object.keys(COLUMNAS)]);
        if (!Object.entries(COLUMNAS).every(([tabla, contrato]) => columnas.rows.some(c =>
            c.tabla===tabla && c.contrato===contrato))) fallos.push('COLUMNAS_015');
        if (!await validarRestricciones(client)) fallos.push('RESTRICCIONES_O_INDICES_015');
        if (row.comentario_vista_caja !== 'FAREGAS_CAJA015_CONFIRMADA_20261202' ||
            row.comentario_vista_historicos !== 'FAREGAS_CAJA015_HISTORICOS_20261202') fallos.push('VERSION_VISTAS');
        const definiciones = await client.query(`
            SELECT c.relname AS nombre,pg_get_viewdef(c.oid,true) AS definicion FROM pg_class c
            WHERE c.relnamespace='public'::regnamespace AND c.relkind='v' AND c.relname=ANY($1::text[])
        `,[Object.keys(VISTAS)]);
        if (!Object.entries(VISTAS).every(([nombre, fragmentos]) => definiciones.rows.some(v =>
            v.nombre===nombre && fragmentos.every(fragmento =>
                typeof fragmento === 'string' ? v.definicion.includes(fragmento) : fragmento.test(v.definicion))))) fallos.push('DEFINICION_VISTAS');
        if (fallos.length) return { ok:false,error:'CAJA015_VALIDACION_FALLIDA',fallos };
        await client.query('SELECT id FROM public.fg_pago_caja LIMIT 1');
        await client.query('SELECT pago_id FROM public.fg_pago_historico_pendiente LIMIT 1');
        const { rows: [access] } = await client.query(`SELECT has_table_privilege('public.fg_pago_caja_corte','SELECT') AS puede`);
        if (access.puede) {
            const { rows:[corte] } = await client.query('SELECT count(*)=1 AND bool_and(unico AND instalado_en<=now()) AS ok FROM public.fg_pago_caja_corte');
            if (!corte.ok) return {ok:false,error:'CORTE_CAJA015_INVALIDO'};
        }
        return { ok:true, base_datos:gate.base, version_pg_num:gate.version, tls:true,
            solo_lectura:true, corte:access.puede ? 'FILA_VERIFICADA' : 'ESTRUCTURA_VERIFICADA',
            huella_estructural_sha256:row.huella_estructural_sha256 };
    } finally {
        await client.query('ROLLBACK');
    }
}

function leerConexion(backend, envPath, caPath) {
    const dotenv = require(require.resolve('dotenv',{paths:[backend]}));
    const { Client } = require(require.resolve('pg',{paths:[backend]}));
    const config = dotenv.parse(fs.readFileSync(envPath));
    const host = config.DB_HOST?.trim();
    const port = Number(config.DB_PORT || 5432);
    if (!host || !Number.isInteger(port) || port<1 || port>65535 ||
        config.DB_NAME?.trim()!=='inspeccion' || config.DB_USER?.trim()!=='faregas_app_user' || !config.DB_PASSWORD) {
        throw Object.assign(new Error(),{code:'PERFIL_POSTGRES_FAREGAS_INCOMPATIBLE'});
    }
    const caFile = caPath || config.PGSSLROOTCERT || process.env.PGSSLROOTCERT;
    const ca = caFile ? fs.readFileSync(path.resolve(path.dirname(envPath),caFile),'utf8') : undefined;
    return { host, client: new Client({ host,port,database:'inspeccion',user:'faregas_app_user',
        password:config.DB_PASSWORD,ssl:{rejectUnauthorized:true,...(ca ? {ca}: {})},
        connectionTimeoutMillis:8000,query_timeout:10000,statement_timeout:8000,
        options:'-c default_transaction_read_only=on' }) };
}

async function main() {
    let client;
    try {
        const [, , backend, envPath, ca] = process.argv;
        const conexion = leerConexion(backend,envPath,ca);
        client = conexion.client;
        await client.connect();
        const resultado = await verificar(client);
        if (resultado.ok) resultado.destino_host = conexion.host;
        console.log(JSON.stringify(resultado));
        process.exitCode = resultado.ok ? 0 : 1;
    } catch (error) {
        const code = /^[A-Z0-9_]+$/.test(error.code || '') ? error.code : 'SONDA_ERROR';
        console.log(JSON.stringify({ ok:false,error:code }));
        process.exitCode = 1;
    } finally {
        if (client) await client.end().catch(() => {});
    }
}

if (require.main===module) void main();
module.exports = { verificar };

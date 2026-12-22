'use strict';
const {createHash}=require('node:crypto');
const APP='faregas_app_user';
const LOGIN='faregas_migracion_once';
const OWNER='fareserver';
const issue=(alias,diagnostic)=>Object.assign(new Error(alias),{alias,diagnostic});
const ticketPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function serializePlanReport(report){
 // ASCII survives the native-command output decoding used by Windows PowerShell.
 return JSON.stringify(report,null,2).replace(/[^\x00-\x7f]/g,character=>
  '\\u'+character.charCodeAt(0).toString(16).padStart(4,'0'));
}

function shaPlan(plan){
 const canonical=JSON.stringify(plan,(_key,value)=>{
  if(value===null||typeof value!=='object'||Array.isArray(value))return value;
  const sorted=Object.create(null);
  for(const key of Object.keys(value).sort())sorted[key]=value[key];
  return sorted;
 });
 return createHash('sha256').update(canonical,'utf8').digest('hex');
}

async function assumeApplication(client){
 const {rows:[identity]}=await client.query(`
  SELECT session_user AS login, current_user AS rol,
         r.rolcanlogin AS habilitado, r.rolvaliduntil>clock_timestamp()
           AND r.rolvaliduntil<>'infinity'::timestamptz AS vigente,
         NOT (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR
           r.rolreplication OR r.rolbypassrls OR r.rolinherit) AS minimo,
         pg_catalog.pg_has_role(r.oid,app.oid,'SET') AS puede_asumir,
         NOT pg_catalog.pg_has_role(r.oid,app.oid,'USAGE') AS no_hereda,
         NOT pg_catalog.pg_has_role(r.oid,owner.oid,'MEMBER') AS sin_propietario,
         (SELECT bool_and(m.roleid=app.oid AND NOT m.admin_option AND NOT m.inherit_option)
            FROM pg_catalog.pg_auth_members m WHERE m.member=r.oid) AS membresias_limitadas
  FROM pg_catalog.pg_roles r
  JOIN pg_catalog.pg_roles app ON app.rolname=$1
  JOIN pg_catalog.pg_roles owner ON owner.rolname=$2
  WHERE r.rolname=session_user`,[APP,OWNER]);
 const checks={
  SESSION_USER:identity?.login===LOGIN,CURRENT_USER:identity?.rol===LOGIN,
  LOGIN_HABILITADO:identity?.habilitado,VIGENCIA_FINITA:identity?.vigente,
  ATRIBUTOS_MINIMOS:identity?.minimo,MEMBRESIA_SET:identity?.puede_asumir,
  SIN_HERENCIA:identity?.no_hereda,SIN_MEMBRESIA_PROPIETARIO:identity?.sin_propietario,
  MEMBRESIAS_LIMITADAS:identity?.membresias_limitadas
 };
 const failed=Object.keys(checks).filter(key=>checks[key]!==true);
 if(failed.length)throw issue('IDENTIDAD_TEMPORAL_NO_VERIFICADA','ANTES_DE_SET_ROLE:'+failed.join(','));
 try{await client.query('SET LOCAL ROLE faregas_app_user');}
 catch(error){throw issue('IDENTIDAD_TEMPORAL_NO_VERIFICADA','SET_ROLE:'+safeCode(error));}
}

const safeCode=error=>/^[0-9A-Z_]{2,40}$/.test(error?.code??'')?error.code:'ERROR_SIN_CODIGO';
const applySignature='faregas_migracion_once.aplicar_secuencias(text,uuid)';
const statusSignature='faregas_migracion_once.estado_autorizacion(text,uuid)';
async function withDelegation(client,functions,operation){
 try{await client.query('SET LOCAL ROLE NONE');}
 catch(error){throw issue('IDENTIDAD_TEMPORAL_NO_VERIFICADA','RESTABLECER_LOGIN:'+safeCode(error));}
 const {rows:[row]}=await client.query(`
  SELECT count(*)=cardinality($4::text[]) AND bool_and((p.prosecdef AND pg_get_userbyid(p.proowner)=$1 AND
         pg_get_userbyid(n.nspowner)=$1 AND current_user=$2 AND
         has_schema_privilege(current_user,n.oid,'USAGE') AND
         has_function_privilege(current_user,p.oid,'EXECUTE') AND
         NOT has_function_privilege($3::name,p.oid,'EXECUTE') AND
         NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))
                     WHERE grantee=0 AND privilege_type='EXECUTE') AND
         p.proconfig=ARRAY['search_path=pg_catalog, pg_temp']) IS TRUE) AS valida
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE p.oid IN (SELECT pg_catalog.to_regprocedure(signature) FROM unnest($4::text[]) AS signatures(signature))
  AND session_user=$2`,[OWNER,LOGIN,APP,functions]);
 if(row?.valida!==true)throw issue('AUTORIZACION_DE_SECUENCIAS_NO_INSTALADA','FIRMA_PROPIETARIO_O_ACL');
 try{
  await operation();
 }catch(error){
  const aliases={FG001:'AUTORIZACION_INEXISTENTE_VENCIDA_O_CONSUMIDA',
   FG002:'OBJETO_O_ESTADO_DE_SECUENCIA_CAMBIO',FG003:'CONTEXTO_DE_SECUENCIAS_NO_VERIFICADO',
   '55P03':'SECUENCIA_OCUPADA_REINTENTE_CON_PLAN_NUEVO','40P01':'SECUENCIA_OCUPADA_REINTENTE_CON_PLAN_NUEVO'};
  if(aliases[error.code])throw issue(aliases[error.code]);
  throw error;
 }
 try{await client.query('SET LOCAL ROLE faregas_app_user');}
 catch(error){throw issue('IDENTIDAD_TEMPORAL_NO_VERIFICADA','RESTAURAR_ROL_DATOS:'+safeCode(error));}
}

async function checkDelegation(client,digest,ticket){
 await withDelegation(client,[statusSignature,applySignature],async()=>{
  const {rows:[row]}=await client.query('SELECT faregas_migracion_once.estado_autorizacion($1::text,$2::uuid) estado',[digest,ticket]);
  const allowed=['AUSENTE','VENCIDA','CONSUMIDA','CONTEXTO_INVALIDO'];
  if(row?.estado!=='VIGENTE')
   throw issue('AUTORIZACION_DE_SECUENCIAS_NO_VIGENTE',allowed.includes(row?.estado)?row.estado:'RESPUESTA_INVALIDA');
 });
}

async function applyDelegation(client,digest,ticket){
 await withDelegation(client,[applySignature],async()=>{
  await client.query('SELECT faregas_migracion_once.aplicar_secuencias($1::text,$2::uuid)',[digest,ticket]);
 });
}

module.exports={APP,LOGIN,OWNER,assumeApplication,checkDelegation,applyDelegation,shaPlan,serializePlanReport,ticketPattern,safeCode};

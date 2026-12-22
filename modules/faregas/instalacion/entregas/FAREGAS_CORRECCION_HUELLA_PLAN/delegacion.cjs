'use strict';
const {createHash}=require('node:crypto');
const APP='faregas_app_user';
const LOGIN='faregas_migracion_once';
const OWNER='fareserver';
const issue=alias=>Object.assign(new Error(alias),{alias});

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
         r.rolcanlogin AND NOT (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR
           r.rolreplication OR r.rolbypassrls OR r.rolinherit) AND
         r.rolvaliduntil>clock_timestamp() AND r.rolvaliduntil<>'infinity'::timestamptz AND
         pg_has_role(r.oid,$1::name,'SET') AND NOT pg_has_role(r.oid,$1::name,'USAGE') AND
         NOT pg_has_role(r.oid,$2::name,'MEMBER') AND
         (SELECT count(*) FROM pg_auth_members WHERE member=r.oid)=1 AS valida
  FROM pg_roles r WHERE r.rolname=session_user`,[APP,OWNER]);
 if(identity?.login!==LOGIN||identity.rol!==LOGIN||identity.valida!==true)
  throw issue('IDENTIDAD_TEMPORAL_NO_VERIFICADA');
 await client.query('SET LOCAL ROLE faregas_app_user');
}

async function applyDelegation(client,digest){
 await client.query('SET LOCAL ROLE NONE');
 const {rows:[row]}=await client.query(`
  SELECT p.prosecdef AND pg_get_userbyid(p.proowner)=$1 AND
         pg_get_userbyid(n.nspowner)=$1 AND current_user=$2 AND
         has_schema_privilege(current_user,n.oid,'USAGE') AND
         has_function_privilege(current_user,p.oid,'EXECUTE') AND
         NOT has_function_privilege($3::name,p.oid,'EXECUTE') AND
         NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))
                     WHERE grantee=0 AND privilege_type='EXECUTE') AS valida
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE p.oid=to_regprocedure('faregas_migracion_once.aplicar_secuencias(text)')`,[OWNER,LOGIN,APP]);
 if(row?.valida!==true)throw issue('AUTORIZACION_DE_SECUENCIAS_NO_INSTALADA');
 try{
  await client.query('SELECT faregas_migracion_once.aplicar_secuencias($1::text)',[digest]);
 }catch(error){
  const aliases={FG001:'AUTORIZACION_INEXISTENTE_VENCIDA_O_CONSUMIDA',
   FG002:'OBJETO_O_ESTADO_DE_SECUENCIA_CAMBIO',FG003:'CONTEXTO_DE_SECUENCIAS_NO_VERIFICADO',
   '55P03':'SECUENCIA_OCUPADA_REINTENTE_CON_PLAN_NUEVO','40P01':'SECUENCIA_OCUPADA_REINTENTE_CON_PLAN_NUEVO'};
  if(aliases[error.code])throw issue(aliases[error.code]);
  throw error;
 }
 await client.query('SET LOCAL ROLE faregas_app_user');
}

module.exports={APP,LOGIN,OWNER,assumeApplication,applyDelegation,shaPlan,serializePlanReport};

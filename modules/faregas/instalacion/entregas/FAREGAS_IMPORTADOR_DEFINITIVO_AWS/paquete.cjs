'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {createRequire}=require('node:module');
const {inspectSequence,sequenceExecution,lockSequences,recheckSequences,advanceSequences,asSequenceOwner,inspectPersona,remapPersona}=require('./conciliacion.cjs');
const {parseExclusions,filterPackage}=require('./exclusiones.cjs');
const {inspectSeed,readDecisions,applyApproved}=require('./semilla.cjs');
const {APP,LOGIN,OWNER,assumeApplication,checkDelegation,applyDelegation,shaPlan,serializePlanReport,ticketPattern,safeCode}=require('./delegacion.cjs');
const AWS_HOST='farenet-prod.chvtohq2xdrg.us-west-2.rds.amazonaws.com';
const expectedManifest='352924dba9cb82df0a6c256c4030f180d96df858a9d2cdf1c666acd87dc80187';
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const id=s=>{if(typeof s!=='string'||!/^[a-z][a-z0-9_]*$/.test(s))throw Error('IDENTIFICADOR_NO_PERMITIDO'); return '"'+s+'"';};
const fq=(s,t)=>id(s)+'.'+id(t);
const own=t=>typeof t==='string'&&/^fg_[a-z0-9_]+$/.test(t);
const fail=(code,diagnostic)=>{throw Object.assign(new Error(code),{alias:code,diagnostic});};
function file(root,p){
 if(typeof p!=='string'||!p.split('/').every(x=>/^[A-Za-z0-9_.-]+$/.test(x)&&x!=='.'&&x!=='..'))fail('RUTA_NO_PERMITIDA');
 const candidate=path.join(root,p);
 if(!fs.realpathSync(candidate).startsWith(fs.realpathSync(root)+path.sep))fail('ARCHIVO_FUERA_PAQUETE');
 return candidate;
}
function formatEvidence(f){
 const files=new Set(f.versiones.flatMap(v=>v.archivos).concat(f.recursos_codigo).map(x=>x.ruta));
 return {versiones_verificadas:f.versiones.length,archivos_verificados:files.size,pendientes:f.pendientes.length,instalacion_aws_verificada:false};
}
function paquete(folder){
 if(!folder||!path.isAbsolute(folder))fail('PAQUETE_ABSOLUTO_REQUERIDO');
 const root=fs.realpathSync(folder);
 const read=p=>fs.readFileSync(file(root,p),'utf8');
 const sum=read('SHA256SUMS.txt').trimEnd().split(/\r?\n/);
 const hashes=new Map();
 for(const line of sum){const m=line.match(/^([a-f0-9]{64})  (.+)$/);if(!m||hashes.has(m[2])||sha(fs.readFileSync(file(root,m[2])))!==m[1])fail('SHA256_INVALIDO');hashes.set(m[2],m[1]);}
 function covered(rel){if(!hashes.has(rel))fail('ARCHIVO_SIN_HUELLA');}
 const readBytes=rel=>{covered(rel);const bytes=fs.readFileSync(file(root,rel));if(sha(bytes)!==hashes.get(rel))fail('SHA256_INVALIDO');return bytes;};
 const checked=rel=>readBytes(rel).toString('utf8');
 const json=rel=>JSON.parse(checked(rel));
 if(hashes.get('manifest.json')!==expectedManifest)fail('MANIFIESTO_NO_CORRESPONDE_AL_RESPALDO');
 for(const required of ['manifest.json','reportes/dependencias.json','reportes/validacion_origen.json','historicos/continuidad.json','reportes/formatos.json','reportes/productos_vs_semilla.json','reportes/conflictos_esperados.json','reportes/secretos_pendientes.json','scripts/importar_aws.cjs','scripts/verificar_aws.cjs','scripts/comparar_aws.cjs','scripts/paquete.cjs','README.md'])covered(required);
 const m=json('manifest.json');if(m.version!==1||m.origen?.modo!=='on'||m.origen?.aislamiento!=='repeatable read')fail('MANIFIESTO_INVALIDO');
 const names=new Set();
 for(const t of m.tablas){
  if(!own(t.nombre)||t.esquema!=='public'||names.has(t.nombre))fail('TABLA_NO_PERMITIDA');
  names.add(t.nombre);covered(t.archivo);
  const rows=json(t.archivo);if(!Array.isArray(rows)||rows.length!==t.filas)fail('CONTEO_INVALIDO');
  const cols=t.columnas.map(c=>c.nombre);cols.forEach(id);
  for(const row of rows)if(!row||Object.keys(row).length!==cols.length||!cols.every(c=>Object.hasOwn(row,c)))fail('COLUMNAS_INVALIDAS');
  for(const k of t.pk)if(!cols.includes(k))fail('PK_INVALIDA');
 }
 const f=json('reportes/formatos.json');
 for(const v of [...f.versiones.flatMap(e=>e.archivos),...f.recursos_codigo]){covered(v.ruta);if(hashes.get(v.ruta)!==v.sha256)fail('FORMATO_NO_VERIFICADO');}
 const valid=json('reportes/validacion_origen.json');
 if(valid.total_tablas!==names.size||valid.filas!==m.tablas.reduce((s,t)=>s+t.filas,0))fail('INVENTARIO_INCONSISTENTE');
 return {m,sha:hashes.get('manifest.json'),huella_archivos:sha(read('SHA256SUMS.txt')),valid,f,continuidad:json('historicos/continuidad.json'),read:checked,readBytes};
}
function planOffline(p){
 const tables=p.m.tablas.filter(t=>t.importable&&t.categoria!=='historicos'&&t.filas);
 const dependencyTables=new Map(tables.map(t=>[t.nombre,t]));
 const values=new Map();
 function key(row,cols){
   const fields=cols.map(c=>row[c]);
   if(fields.some(v=>typeof v==='number'&&!Number.isSafeInteger(v)))fail('CLAVE_NUMERICA_FUERA_DE_PRECISION');
   return JSON.stringify(fields);
 }
 for(const t of tables){
   // Physical export uses one PostgreSQL JSON object per line. Keep raw bytes
   // when creating insert batches so no decimal is serialized by JavaScript.
   const lines=p.read(t.archivo).trim().split(/\r?\n/).slice(1,-1).map(l=>l.replace(/,$/,''));
   if(lines.length!==t.filas)fail('FORMATO_DE_FILAS_INVALIDO');
   values.set(t.nombre,lines.map((raw,i)=>({raw, i, row:JSON.parse(raw), deps:[]})));
 }
 const lookups=new Map();
 for(const t of tables)for(const f of t.restricciones.filter(x=>x.tipo==='f'&&x.padre_esquema==='public'&&dependencyTables.has(x.padre))){
   const mapKey=JSON.stringify([f.padre,f.padre_columnas]);
   if(!lookups.has(mapKey))lookups.set(mapKey,new Map(values.get(f.padre).map(r=>[key(r.row,f.padre_columnas),r])));
   const parents=lookups.get(mapKey);
   for(const r of values.get(t.nombre)){
     if(f.columnas.some(c=>r.row[c]==null))continue;
     const related=parents.get(key(r.row,f.columnas));
     if(related&&related!==r)r.deps.push(related);
   }
 }
 const done=new Set(),batches=[];
 let pending=new Map([...values]);
 while(pending.size){
  let progressed=false;
  for(const [name,records] of pending){
    const ready=records.filter(r=>r.deps.every(d=>done.has(d)));
    if(!ready.length)continue;
    progressed=true;
    for(const r of ready)done.add(r);
    batches.push({tabla:dependencyTables.get(name), raw:'[\n'+ready.map(r=>r.raw).join(',\n')+'\n]',filas:ready.length});
    const remaining=records.filter(r=>!done.has(r));
    if(remaining.length)pending.set(name,remaining);else pending.delete(name);
  }
  if(!progressed)fail('CICLO_DE_FILAS_REQUIERE_PLAN_DBA');
 }
 return {tables,batches};
}
const joins=(cols,a,b,other=cols)=>cols.map((x,i)=>a+'.'+id(x)+'='+b+'.'+id(other[i])).join(' AND ');
const source=t=>'SELECT * FROM jsonb_populate_recordset(NULL::'+fq('public',t.nombre)+',$1::jsonb)';
const records=(p,t,map)=>t.nombre==='fg_usuario'?remapPersona(p.read(t.archivo),map):p.read(t.archivo);
const unicos=t=>[...t.restricciones.filter(k=>k.tipo==='u').map(k=>k.columnas), ...({
 fg_producto_facturacion:[['codigo_sku']],fg_serie_comprobante:[['empresa_key','planta_key','tipo_comprobante','serie','entorno_emision']],
 fg_certificado_formato:[['codigo']],fg_certificado_formato_version:[['formato_id','version']],
 fg_correlativo_certificado_sede:[['planta_key','rango_inicio','rango_fin']]
 }[t.nombre]||[])];
function compareSQL(t){
 if(!t.pk.length)fail('TABLA_SIN_PK');
 const table=fq('public',t.nombre), pk=joins(t.pk,'d','s');
 const exact=t.columnas.map(c=>'to_jsonb(d.'+id(c.nombre)+') IS NOT DISTINCT FROM to_jsonb(s.'+id(c.nombre)+')').join(' AND ');
 const business=unicos(t).filter(cols=>cols.length&&cols.every(n=>t.columnas.some(c=>c.nombre===n))).map(cols=>{
   const join=cols.map(c=>['codigo_sku','codigo','serie'].includes(c)?'upper(btrim(d.'+id(c)+'::text))=upper(btrim(s.'+id(c)+'::text))':'d.'+id(c)+' IS NOT DISTINCT FROM s.'+id(c)).join(' AND ');
   return 'EXISTS(SELECT 1 FROM '+table+' d WHERE '+join+' AND NOT ('+pk+'))';
 });
 if(t.nombre==='fg_correlativo_certificado_sede')business.push('EXISTS(SELECT 1 FROM '+table+' d WHERE d.planta_key=s.planta_key AND d.rango_inicio<=s.rango_fin AND s.rango_inicio<=d.rango_fin AND NOT ('+pk+'))');
 const pkText='jsonb_build_array('+t.pk.map(x=>'s.'+id(x)).join(',')+')::text';
 return 'WITH src AS ('+source(t)+'), states AS (SELECT '+pkText+' AS clave, CASE WHEN '+(business.join(' OR ')||'false')+' THEN 2 WHEN EXISTS(SELECT 1 FROM '+table+' d WHERE '+pk+' AND '+exact+') THEN 1 WHEN EXISTS(SELECT 1 FROM '+table+' d WHERE '+pk+') THEN 2 ELSE 3 END estado FROM src s) SELECT count(*) FILTER(WHERE estado=1)::int conservados,count(*) FILTER(WHERE estado=2)::int rechazados,count(*) FILTER(WHERE estado=3)::int insertar,encode(sha256(convert_to(string_agg(clave||\':\'||estado,E\'\\n\' ORDER BY clave),\'UTF8\')),\'hex\') AS huella_filas FROM states';
}
async function planTarget(client,p,tables,{apply,conciliarPersona,decisions={},sequenceRole,delegated=false}){
 const result=[];
 const secuencias=[];
 const exposure=(await client.query("SELECT count(*)::int n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','p') AND n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND NOT(n.nspname='public' AND left(c.relname,3)='fg_') AND (has_table_privilege(c.oid,'INSERT,UPDATE,DELETE,TRUNCATE') OR has_any_column_privilege(c.oid,'INSERT,UPDATE'))")).rows[0].n;
 const history=(await client.query("SELECT (SELECT count(*) FROM public.fg_facturacion)+(SELECT count(*) FROM public.fg_credito)+(SELECT count(*) FROM public.fg_debito)+(SELECT count(*) FROM public.fg_certificado) AS n")).rows[0].n;
 const reconciliation=await inspectSeed(client,p,tables,decisions);
 const current=reconciliation.inspection;
 const desired=reconciliation.desired;
 tables=current.m.tablas.filter(t=>t.importable&&t.categoria!=='historicos'&&t.filas);
 const byName=new Map(tables.map(t=>[t.nombre,t]));
 const pendingUpdate=new Set(reconciliation.updatePlans.map(r=>r.tabla));
 const noCopy=new Set();
 const persona=await inspectPersona(client,current,conciliarPersona);
 for(const t of tables){
  const table=fq('public',t.nombre), expected=t.columnas;
  const col=(await client.query("SELECT a.attname nombre,format_type(a.atttypid,a.atttypmod) tipo,a.attgenerated generado,a.attidentity identidad,a.attnotnull obligatorio,d.adbin IS NOT NULL tiene_defecto FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE a.attrelid=to_regclass($1) AND a.attnum>0 AND NOT a.attisdropped",[table])).rows;
  const compatible=expected.every(x=>col.some(y=>x.nombre===y.nombre&&x.tipo===y.tipo&&x.generado===y.generado&&x.identidad===y.identidad))&&!col.some(y=>y.obligatorio&&!y.tiene_defecto&&!y.generado&&!y.identidad&&!expected.some(x=>x.nombre===y.nombre));
  if(!compatible){noCopy.add(t.nombre);result.push({tabla:t.nombre,conservados:0,rechazados:t.filas,insertar:0,bloqueos:['ESQUEMA_DIFIERE']});continue;}
  const permission=(await client.query("SELECT has_table_privilege($1,'SELECT') lectura, has_table_privilege($1,'INSERT') insercion, has_table_privilege($1,'UPDATE') bloqueo, EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid=to_regclass($1) AND NOT tgisinternal AND tgenabled<>'D' AND ((tgtype & 4)<>0)) trigger_insert, EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid=to_regclass($1) AND NOT tgisinternal AND tgenabled<>'D' AND ((tgtype & 16)<>0)) trigger_update",[table])).rows[0];
  const blockers=[];
  if(!permission.lectura){noCopy.add(t.nombre);result.push({tabla:t.nombre,conservados:0,rechazados:t.filas,insertar:0,bloqueos:['SIN_LECTURA']});continue;}
  if(!permission.insercion||!permission.bloqueo)blockers.push('PERMISOS_DE_INSERCION_O_BLOQUEO');
  if(permission.trigger_insert)blockers.push('TRIGGER_INSERT_REQUIERE_REVISION');
  if(pendingUpdate.has(t.nombre)&&permission.trigger_update)blockers.push('TRIGGER_UPDATE_REQUIERE_REVISION');
  if(!t.pk.length){noCopy.add(t.nombre);result.push({tabla:t.nombre,conservados:0,rechazados:t.filas,insertar:0,bloqueos:['SIN_PK']});continue;}
  const raw=records(current,t,persona.map);
  const row=(await client.query(compareSQL(t),[raw])).rows[0];
  if(row.conservados+row.rechazados+row.insertar!==t.filas)fail('COMPARACION_INCONSISTENTE');
  if(row.insertar>0){
    for(const spec of t.secuencias){
      const seq=await inspectSequence(client,t,spec,raw,delegated?APP:undefined);
      const item={tabla:t.nombre,...seq};
      secuencias.push(item);
      if(seq.accion==='BLOQUEAR')blockers.push('SECUENCIA_REQUIERE_CONCILIACION_'+spec.columna);
    }
  }
  const pendientes=reconciliation.pendingByTable.get(t.nombre)||0;
  if(pendientes){
    if(pendientes>row.conservados)fail('ESTADOS_DE_CONCILIACION_INCONSISTENTES');
    row.conservados-=pendientes;row.rechazados+=pendientes;
  }
  result.push({tabla:t.nombre,...row,actualizaciones_previstas:reconciliation.updatePlans.filter(x=>x.tabla===t.nombre).length,bloqueos:blockers});
 }
 for(const t of tables){
  const row=result.find(r=>r.tabla===t.nombre);
  if(noCopy.has(t.nombre)||(!row.insertar&&!pendingUpdate.has(t.nombre)))continue;
  for(const f of t.restricciones.filter(x=>x.tipo==='f')){
    const parent=fq(f.padre_esquema,f.padre), raw=records(desired,t,persona.map);
    const present=(await client.query("SELECT to_regclass($1) IS NOT NULL existe,coalesce(has_table_privilege(to_regclass($1),'SELECT'),false) puede_leer",[parent])).rows[0];
    if(!present.existe||!present.puede_leer){row.bloqueos.push('REFERENCIA_AUSENTE_'+f.padre);continue;}
    const parentTable=byName.get(f.padre), fromSource=parentTable&&!noCopy.has(f.padre)&&f.padre_esquema==='public';
    const srcParent='SELECT * FROM jsonb_populate_recordset(NULL::'+parent+',$2::jsonb)';
    const where=f.columnas.map(c=>'s.'+id(c)+' IS NOT NULL').join(' AND ');
    const missing=(await client.query('WITH src AS ('+source(t)+') SELECT count(*)::int n FROM src s WHERE '+where+' AND NOT EXISTS(SELECT 1 FROM '+parent+' p WHERE '+joins(f.columnas,'s','p',f.padre_columnas)+')'+(fromSource?' AND NOT EXISTS(SELECT 1 FROM ('+srcParent+') p WHERE '+joins(f.columnas,'s','p',f.padre_columnas)+')':''),fromSource?[raw,records(desired,parentTable,persona.map)]:[raw])).rows[0].n;
    if(missing)row.bloqueos.push('REFERENCIA_FALTANTE_'+f.padre+':'+missing);
  }
 }
 const bloqueos=[...p.exclusiones.bloqueos,...reconciliation.report.bloqueos];
 const sequenceMode=await sequenceExecution(client,secuencias,delegated?OWNER:sequenceRole,delegated);
 bloqueos.push(...sequenceMode.bloqueos);
 if(persona.detalle.some(x=>!['EXACTA','CONCILIADA'].includes(x.estado)))bloqueos.push('REFERENCIAS_PERSONA_NO_CONCILIADAS');
 if(Number(history)>0)bloqueos.push('DESTINO_CON_HISTORIAL_NUMERADO');
 if(exposure)bloqueos.push('ROL_CON_ESCRITURA_FUERA_DE_FAREGAS');
 if(p.valid.fk_huerfanas.length)bloqueos.push('HUERFANOS_EN_ORIGEN');
 if(p.f.pendientes.length)bloqueos.push('FORMATOS_INCOMPLETOS');
 if(p.m.omisiones.some(o=>o.categoria==='secretos_excluidos'&&p.m.tablas.some(t=>t.nombre===o.tabla&&t.categoria!=='historicos')))bloqueos.push('DATOS_MAESTROS_REDACTADOS');
 if(p.continuidad.control?.requiere_conciliacion)bloqueos.push('NUMERACION_ORIGEN_REQUIERE_CONCILIACION');
 return {plan:{paquete:p.sha,huella_archivos:p.huella_archivos,exclusiones:p.exclusiones,formatos:formatEvidence(p.f),host:AWS_HOST,historial_destino:Number(history),resultado:result,bloqueos,conciliacion:reconciliation.report,actualizados:0,secuencias,ejecucion_secuencias:sequenceMode,persona:persona.detalle,huella_conciliacion_persona:persona.huella},map:persona.map,reconciliation,tables};
}
function insertSQL(t){
 const table=fq('public',t.nombre), c=t.columnas.filter(x=>!x.generado);
 const columns=c.map(x=>id(x.nombre));
 const identity=c.some(x=>x.identidad==='a')?' OVERRIDING SYSTEM VALUE':'';
 return 'WITH src AS ('+source(t)+') INSERT INTO '+table+' ('+columns.join(',')+')'+identity+' SELECT '+columns.map(x=>'s.'+x).join(',')+' FROM src s WHERE NOT EXISTS (SELECT 1 FROM '+table+' d WHERE '+joins(t.pk,'d','s')+')';
}
const option=(args,k)=>args.find(a=>a.startsWith(k+'='))?.slice(k.length+1);
async function verifyTargetIdentity(client,{apply,login,role,phase='VERIFICAR_SESION'},verifiedPid){
 // pg_stat_ssl hides session details after SET ROLE when the effective role cannot see the login's stats.
 const verifyTls=verifiedPid===undefined;
 const {rows:[target]}=await client.query(`SELECT pg_catalog.current_database() db, session_user AS login, current_user AS rol,
         pg_catalog.pg_backend_pid()::text pid, pg_catalog.current_setting('transaction_read_only') solo_lectura,
         pg_catalog.current_setting('transaction_isolation') aislamiento,
         (SELECT rolsuper FROM pg_catalog.pg_roles WHERE rolname=current_user) admin${verifyTls?
          ', (SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid=pg_catalog.pg_backend_pid()) tls':''}`);
 const checks={
  BASE:target?.db==='inspeccion',SESSION_USER:target?.login===login,CURRENT_USER:target?.rol===role,
  NO_SUPERUSUARIO:target?.admin===false,MODO_TRANSACCION:target?.solo_lectura===(apply?'off':'on'),
  AISLAMIENTO:target?.aislamiento===(apply?'serializable':'repeatable read'),
  PID_BACKEND:typeof target?.pid==='string'&&/^[1-9][0-9]*$/.test(target.pid),
  ...(verifyTls?{TLS:login===role&&target?.tls===true}:{MISMA_SESION:target?.pid===verifiedPid})
 };
 const failed=Object.keys(checks).filter(key=>checks[key]!==true);
 if(failed.length)fail('IDENTIDAD_AWS_NO_VERIFICADA',phase+':'+failed.join(','));
 return target.pid;
}
async function openTarget(args){
 const backend=option(args,'--backend')||'C:/FAREGAS/BACKEND';
 const req=createRequire(path.resolve(backend,'package.json'));
 const env=option(args,'--env')||'C:/FAREGAS/CONFIG/prevalidacion.env';
 const ca=option(args,'--ca')||'C:/FAREGAS/CONFIG/rds-global-bundle.pem';
 const conf=req('dotenv').parse(fs.readFileSync(env));
 const hostname=option(args,'--host-aprobado');
 const login=args.includes('--delegacion-secuencias')&&(args.includes('--aplicar')||args.includes('--prevalidar-delegacion'))?LOGIN:APP;
 if(hostname!==AWS_HOST||hostname!==conf.DB_HOST)fail('CONFIGURACION_AWS_NO_APROBADA','HOST_APROBADO');
 if(conf.DB_NAME!=='inspeccion')fail('CONFIGURACION_AWS_NO_APROBADA','BASE');
 if(conf.DB_USER!==login)fail('CONFIGURACION_AWS_NO_APROBADA','ROL_DEL_PERFIL');
 if(!conf.DB_PASSWORD||!/^\d+$/.test(conf.DB_PORT||''))fail('CONFIGURACION_AWS_NO_APROBADA','CREDENCIAL_O_PUERTO_FALTANTE');
 const {Client}=req('pg');
 const client=new Client({host:hostname,port:Number(conf.DB_PORT),user:login,password:conf.DB_PASSWORD,database:'inspeccion',ssl:{ca:fs.readFileSync(ca,'utf8'),servername:hostname,rejectUnauthorized:true},connectionTimeoutMillis:8000,options:'-c default_transaction_read_only=on -c statement_timeout=120000 -c lock_timeout=5000 -c timezone=UTC'});
 try{await client.connect();}
 catch(error){await client.end().catch(()=>{});fail('CONEXION_AWS_NO_VERIFICADA',safeCode(error));}
 return client;
}
async function run(mode,args=process.argv.slice(2),connector=openTarget){
 if(args.some(a=>!/^--(?:aws|aplicar|conciliar-persona|ventana-secuencias|delegacion-secuencias|prevalidar-delegacion)$|^--(?:paquete|backend|env|ca|host-aprobado|aprobar-plan|respaldo|excluir-usuarios|decisiones|rol-secuencias|intento)=.+$/.test(a)))fail('OPCION_NO_RECONOCIDA');
 if(new Set(args.map(a=>a.split('=',1)[0])).size!==args.length)fail('OPCIONES_REPETIDAS');
 const delegated=args.includes('--delegacion-secuencias');
 const apply=args.includes('--aplicar');
 const preflight=args.includes('--prevalidar-delegacion');
 const ticket=option(args,'--intento');
 const approved=option(args,'--aprobar-plan');
 const aws=args.includes('--aws');
 const sequenceRole=option(args,'--rol-secuencias');
 if(sequenceRole&&(args.filter(a=>a.startsWith('--rol-secuencias=')).length!==1||!/^[a-z][a-z0-9_]{0,62}$/.test(sequenceRole)))fail('ROL_DE_SECUENCIAS_INVALIDO');
 if(preflight&&(apply||!delegated||!aws||mode!=='importar'))fail('PREVALIDACION_DELEGADA_INVALIDA');
 if(delegated&&(sequenceRole||((apply||preflight)&&(!option(args,'--env')||!ticketPattern.test(ticket??'')||!/^[a-f0-9]{64}$/.test(approved??'')))))fail('CONFIGURACION_DELEGADA_INVALIDA');
 if(ticket&&(!delegated||(!apply&&!preflight)))fail('INTENTO_FUERA_DE_MODALIDAD');
 if(preflight){
  const client=await connector(args);
  try{
   await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE READ WRITE');
   const pid=await enterDelegated(client);
   await checkDelegation(client,approved,ticket);
   await verifyTargetIdentity(client,{apply:true,login:LOGIN,role:APP,phase:'DESPUES_DE_PREVALIDAR'},pid);
   return {modo:'prevalidacion_delegada',identidad:'VERIFICADA',autorizacion:'VIGENTE',plan_sha256:approved};
  }finally{try{await client.query('ROLLBACK');}finally{await client.end();}}
 }
 const users=parseExclusions(args);
 const decisions=readDecisions(option(args,'--decisiones'));
 const p=filterPackage(paquete(option(args,'--paquete')),users), {tables,batches}=planOffline(p);
 if(!aws){
  if(args.includes('--aplicar'))fail('AWS_EXPLICITO_REQUERIDO');
  return {modo:'simulacion_sin_red',manifest_sha256:p.sha,tablas:p.m.tablas.length,tablas_candidatas:tables.length,lotes_ordenados:batches.length,filas_candidatas:tables.reduce((s,t)=>s+t.filas,0),fk_huerfanas:p.valid.fk_huerfanas.length,formatos_pendientes:p.f.pendientes.length,formatos:formatEvidence(p.f),gibarra:p.valid.gibarra,exclusiones:p.exclusiones,bloqueos:p.exclusiones.bloqueos};
 }
 if(apply&&!args.some(a=>a.startsWith('--excluir-usuarios=')))fail('EXCLUSIONES_AUTORIZADAS_REQUERIDAS');
 if(apply&&p.exclusiones.bloqueos.length)fail('EXCLUSIONES_PENDIENTES_IMPIDEN_APLICAR');
 if(apply&&(mode!=='importar'||!/^[a-f0-9]{64}$/.test(option(args,'--aprobar-plan')||'')||!option(args,'--respaldo')))fail('APROBACION_Y_RESPALDO_REQUERIDOS');
 const c=await connector(args);
 try{
  await c.query('BEGIN ISOLATION LEVEL '+(apply?'SERIALIZABLE READ WRITE':'REPEATABLE READ READ ONLY'));
  const delegatedApply=apply&&delegated;
  let verifiedPid;
  if(delegatedApply){
   verifiedPid=await enterDelegated(c);
   await checkDelegation(c,approved,ticket);
   await verifyTargetIdentity(c,{apply,login:LOGIN,role:APP,phase:'ANTES_DE_TABLAS'},verifiedPid);
  }
  if(apply){
    for(const t of [...tables].sort((a,b)=>a.nombre.localeCompare(b.nombre)))await c.query('LOCK TABLE '+fq('public',t.nombre)+' IN SHARE ROW EXCLUSIVE MODE');
  }
  if(!delegatedApply)await verifyTargetIdentity(c,{apply,login:APP,role:APP,phase:'SESION_APLICACION'});
  const {plan,map,reconciliation,tables:effectiveTables}=await planTarget(c,p,tables,{apply,conciliarPersona:args.includes('--conciliar-persona'),decisions,sequenceRole,delegated});
  const digest=shaPlan(plan);
  if(!apply){await c.query('ROLLBACK');return {modo:'comparacion_aws_solo_lectura',plan_sha256:digest,...plan};}
  if(digest!==option(args,'--aprobar-plan')||plan.bloqueos.length||plan.resultado.some(r=>r.rechazados||r.bloqueos.length))fail('PLAN_NO_APROBADO_O_CON_BLOQUEOS');
  if(!plan.resultado.some(r=>r.insertar||r.actualizaciones_previstas)){
    await c.query('ROLLBACK');
    return {modo:'sin_cambios',plan_sha256:digest,exclusiones:p.exclusiones,insertados:0,actualizados:0,conservados:plan.resultado.reduce((n,r)=>n+r.conservados,0),rechazados:0};
  }
  if(plan.secuencias.length&&!args.includes('--ventana-secuencias'))fail('VENTANA_SECUENCIAS_NO_AUTORIZADA');
  if(delegated&&!plan.secuencias.length)fail('DELEGACION_SIN_SECUENCIAS');
  await recheckSequences(c,plan.secuencias,false,delegated?APP:undefined);
  const backup=option(args,'--respaldo');
  if(!path.isAbsolute(backup)||fs.readdirSync(backup).length)fail('RESPALDO_VACIO_PROTEGIDO_REQUERIDO');
  const realBackup=fs.realpathSync(backup);
  const original=fs.realpathSync(option(args,'--paquete'));
  if(realBackup===original||realBackup.startsWith(original+path.sep))fail('RESPALDO_PREVIO_DENTRO_DEL_ORIGINAL');
  const copied=[];
  const seqState=JSON.stringify(plan.secuencias,null,2)+'\n';
  fs.writeFileSync(path.join(backup,'secuencias_tecnicas.json'),seqState,{flag:'wx',mode:0o600,flush:true});
  copied.push(sha(seqState)+'  secuencias_tecnicas.json');
  for(const t of effectiveTables.filter(t=>plan.resultado.some(r=>r.tabla===t.nombre&&(r.insertar||r.actualizaciones_previstas)))){
   const rows=(await c.query('SELECT row_to_json(d)::text AS dato FROM '+fq('public',t.nombre)+' d')).rows;
   const bytes='[\n'+rows.map(x=>x.dato).join(',\n')+'\n]\n';
   const fn=t.nombre+'.json';
   fs.writeFileSync(path.join(backup,fn),bytes,{flag:'wx',mode:0o600,flush:true});copied.push(sha(bytes)+'  '+fn);
  }
  fs.writeFileSync(path.join(backup,'SHA256SUMS.txt'),copied.join('\n')+'\n',{flag:'wx',mode:0o600,flush:true});
  if(plan.secuencias.length&&!delegated){
   await asSequenceOwner(c,plan.ejecucion_secuencias.rol,()=>lockSequences(c,plan.secuencias));
   await recheckSequences(c,plan.secuencias);
  }
  const insertados={};
  for(const batch of planOffline(reconciliation.inspection).batches){
    const t=batch.tabla;
    if(!plan.resultado.find(r=>r.tabla===t.nombre).insertar)continue;
    const r=await c.query(insertSQL(t),[t.nombre==='fg_usuario'?remapPersona(batch.raw,map):batch.raw]);
    insertados[t.nombre]=(insertados[t.nombre]||0)+r.rowCount;
  }
  if(plan.resultado.some(r=>(insertados[r.tabla]||0)!==r.insertar))fail('CONTEO_INSERCION_DIFIERE');
  const actualizados=await applyApproved(c,reconciliation.updatePlans,effectiveTables);
  for(const t of effectiveTables){const r=(await c.query(compareSQL(t),[records(reconciliation.desired,t,map)])).rows[0];if(r.conservados!==t.filas||r.rechazados||r.insertar)fail('VALIDACION_POSTERIOR_FALLIDA');}
  if(delegated){
   await applyDelegation(c,digest,ticket);
   await verifyTargetIdentity(c,{apply,login:LOGIN,role:APP,phase:'DESPUES_DE_SECUENCIAS'},verifiedPid);
   await recheckSequences(c,plan.secuencias,true,APP);
  }else if(plan.secuencias.length){
   await asSequenceOwner(c,plan.ejecucion_secuencias.rol,()=>advanceSequences(c,plan.secuencias));
   await recheckSequences(c,plan.secuencias,true);
  }
  let committed;
  try{committed=await c.query('COMMIT');}
  catch(error){error.diagnostic='COMMIT';throw error;}
  if(committed.command!=='COMMIT')fail('CONFIRMACION_DE_COMMIT_NO_VERIFICADA');
  return {modo:'aplicado',plan_sha256:digest,exclusiones:p.exclusiones,insertados,secuencias:plan.secuencias,actualizados,conservados:plan.resultado.map(({tabla,conservados})=>({tabla,conservados})),rechazados:0};
 }catch(err){await c.query('ROLLBACK').catch(()=>{});throw err;}finally{await c.end();}
}
async function enterDelegated(client){
 const pid=await verifyTargetIdentity(client,{apply:true,login:LOGIN,role:LOGIN,phase:'LOGIN_TLS'});
 await assumeApplication(client);
 await verifyTargetIdentity(client,{apply:true,login:LOGIN,role:APP,phase:'DESPUES_DE_SET_ROLE'},pid);
 return pid;
}
function main(mode){
 run(mode).then(value=>{
  const output=value.modo==='comparacion_aws_solo_lectura'?serializePlanReport(value):JSON.stringify(value,null,2);
  console.log(output);
 }).catch(e=>{console.error('Proceso detenido:',e.alias||safeCode(e),...(e.diagnostic?[e.diagnostic]:[]));process.exitCode=1;});
}
module.exports={main,paquete,run,planOffline,compareSQL,insertSQL,planTarget,verifyTargetIdentity};

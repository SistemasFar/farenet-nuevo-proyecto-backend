'use strict';
const crypto=require('node:crypto');
const MAX_STEPS=100000n;
const max=values=>values.filter(v=>v!==null&&v!==undefined).map(BigInt).reduce((a,b)=>a>b?a:b,0n);
const id=s=>{if(!/^[a-z][a-z0-9_]*$/.test(s))throw Error('IDENTIFICADOR_NO_PERMITIDO');return '"'+s+'"';};
const relation=(schema,name)=>id(schema)+'.'+id(name);
const issue=alias=>Object.assign(new Error(alias),{alias});
const digest=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');

function planSequence(spec,metadata,state,mx) {
 const row={secuencia:spec.esquema+'.'+spec.nombre,columna:spec.columna,maximo_destino:mx.destino,maximo_respaldo:mx.respaldo,ultimo_origen:spec.ultimo,maximo_dato_origen:spec.maximo_dato};
 const block=reason=>({...row,accion:'BLOQUEAR',motivo:reason});
 if(!metadata?.uso||!metadata.lectura)return block('PERMISOS_O_SECUENCIA_AUSENTE');
 if(!metadata.vinculada)return block('SECUENCIA_NO_VINCULADA_A_PK');
 if(metadata.cycle||metadata.incremento!=='1'||metadata.cache!=='1'||!state||typeof state.usado!=='boolean')return block('CONFIGURACION_O_ESTADO_INCOMPATIBLE');
 const last=BigInt(state.ultimo), next=last+(state.usado?1n:0n), highest=max([mx.destino,mx.respaldo,spec.maximo_dato,spec.ultimo]);
 Object.assign(row,{ultimo_destino:last.toString(),usada:state.usado,siguiente_antes:next.toString()});
 row.estado_destino=state.usado?'USADA':last===BigInt(metadata.inicio)
  ? (mx.destino===null?'NUEVA_VACIA':'SIN_CONSUMO_CON_IDS_EXPLICITOS')
  : 'REPOSICION_NO_CONSUMIDA';
 if(row.estado_destino==='REPOSICION_NO_CONSUMIDA'&&next<=highest)return block('ESTADO_NO_USADO_NO_COMPATIBLE_CON_PISO');
 if(state.usado&&mx.destino!==null&&next<=BigInt(mx.destino))return block('SECUENCIA_USADA_REZAGADA_FRENTE_A_IDS_DESTINO');
 const safe=next>highest?next:highest+1n;
 if(safe>BigInt(metadata.tope))return block('SECUENCIA_SIN_CAPACIDAD');
 const steps=safe-next;
 if(steps>MAX_STEPS)return block('AVANCE_EXCEDE_LIMITE');
 return {...row,accion:steps===0n?'CONSERVAR':'AVANZAR',pasos:Number(steps),siguiente_seguro:safe.toString()};
}
async function sequenceState(client,seq) {
 return (await client.query('SELECT last_value::text ultimo,is_called usado FROM '+seq)).rows[0];
}
async function sequenceMetadata(client,table,column,seq,permissionRole) {
 return (await client.query(
  `SELECT c.oid::text oid, pg_get_userbyid(c.relowner) propietario,
          s.seqincrement::text incremento, s.seqcache::text cache, s.seqstart::text inicio,
          s.seqmin::text minimo, s.seqmax::text tope, s.seqcycle cycle,
          has_sequence_privilege(coalesce($4::name,session_user),c.oid,'USAGE') uso,
          has_sequence_privilege(coalesce($4::name,session_user),c.oid,'SELECT') lectura,
          coalesce(to_regclass(pg_get_serial_sequence($1,$2))=c.oid,false) vinculada
   FROM pg_catalog.pg_class c JOIN pg_catalog.pg_sequence s ON s.seqrelid=c.oid
   WHERE c.oid=to_regclass($3)`,
  [table,column,seq,permissionRole??null])).rows[0];
}
async function inspectSequence(client,t,s,raw,permissionRole) {
 const table=relation('public',t.nombre), seq=relation(s.esquema,s.nombre);
 if(s.esquema!=='public'||!/^fg_[a-z0-9_]+$/.test(s.nombre)||!t.pk.includes(s.columna))return planSequence(s,{},null,{destino:null,respaldo:s.maximo_dato});
 const meta=await sequenceMetadata(client,table,s.columna,seq,permissionRole);
 const state=meta?.uso&&meta.lectura&&meta.vinculada?await sequenceState(client,seq):null;
 const [mx]=(await client.query('SELECT max('+id(s.columna)+')::text maximo FROM '+table)).rows;
 const [snapshot]=(await client.query('SELECT max('+id(s.columna)+')::text maximo FROM jsonb_populate_recordset(NULL::'+table+',$1::jsonb)',[raw])).rows;
 const expected=Object.hasOwn(s,'maximo_dato_candidato')?s.maximo_dato_candidato:s.maximo_dato;
 if(snapshot.maximo!==expected)throw issue('MAXIMO_RESPALDO_NO_COINCIDE');
 return {...planSequence(s,meta,state,{destino:mx.maximo,respaldo:snapshot.maximo}),metadatos:meta};
}
async function sequenceExecution(client,plans,requestedRole,delegated=false) {
 if(!plans.length)return {estrategia:'BLOQUEO_Y_RESTART_TRANSACCIONAL',rol:null,bloqueos:[]};
 const {rows:[access]}=await client.query(
  `SELECT r.rolname AS rol, r.rolsuper AS admin,
          pg_has_role(current_user,r.oid,
            CASE WHEN current_setting('server_version_num')::int>=160000 THEN 'SET' ELSE 'MEMBER' END) AS permitido,
          current_setting('session_replication_role')='origin' AS ejecuta_fk,
          EXISTS (SELECT 1 FROM pg_catalog.pg_event_trigger
                  WHERE evtenabled IN ('O','A') AND evtevent IN ('ddl_command_start','ddl_command_end')
                  AND (evttags IS NULL OR 'ALTER SEQUENCE'=ANY(evttags))) AS trigger_ddl
   FROM (SELECT 1) q LEFT JOIN pg_catalog.pg_roles r ON r.rolname=coalesce($1,current_user::text)`,
  [requestedRole??null]);
 const bloqueos=[];
 if((!delegated&&!access?.permitido)||access?.admin!==false||plans.some(p=>p.metadatos?.propietario!==access.rol))
  bloqueos.push('ROL_PROPIETARIO_DE_SECUENCIAS_REQUERIDO');
 if(access?.ejecuta_fk!==true)bloqueos.push('MODO_DE_REPLICACION_INCOMPATIBLE');
 if(access?.trigger_ddl!==false)bloqueos.push('EVENT_TRIGGER_DE_SECUENCIAS_REQUIERE_REVISION');
 return {estrategia:delegated?'DELEGACION_UNICA_TRANSACCIONAL':'BLOQUEO_Y_RESTART_TRANSACCIONAL',rol:access?.rol??null,bloqueos};
}
function plannedSequence(p) {
 if(!/^public\.fg_[a-z0-9_]+$/.test(p.secuencia)||!/^fg_[a-z0-9_]+$/.test(p.tabla)||
    !['AVANZAR','CONSERVAR'].includes(p.accion)||!p.metadatos?.vinculada)
  throw issue('SECUENCIA_TECNICA_NO_VERIFICADA');
 return relation(...p.secuencia.split('.'));
}
async function requireSequenceLock(client,oid) {
 const {rows:[lock]}=await client.query(
  "SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_locks WHERE pid=pg_backend_pid() AND locktype='relation' AND relation=$1::oid AND mode='AccessExclusiveLock' AND granted) concedido",
  [oid]);
 if(lock?.concedido!==true)throw issue('BLOQUEO_DE_SECUENCIA_NO_VERIFICADO');
}
async function lockSequences(client,plans) {
 const {rows:[identity]}=await client.query('SELECT current_user::text rol');
 for(const p of [...plans].sort((a,b)=>a.secuencia.localeCompare(b.secuencia))){
  const seq=plannedSequence(p);
  const metadata=await sequenceMetadata(client,relation('public',p.tabla),p.columna,seq);
  if(digest(metadata??null)!==digest(p.metadatos))throw issue('METADATOS_DE_SECUENCIA_CAMBIARON');
  if(metadata.propietario!==identity.rol)throw issue('ROL_PROPIETARIO_DE_SECUENCIAS_REQUERIDO');
  // The existing owner stays in place. PostgreSQL holds AccessExclusiveLock until transaction end.
  try{
   await client.query('ALTER SEQUENCE '+seq+' OWNER TO CURRENT_USER');
  }catch(error){
   if(error.code==='55P03'||error.code==='40P01')throw issue('SECUENCIA_OCUPADA_REINTENTE_CON_PLAN_NUEVO');
   throw error;
  }
  await requireSequenceLock(client,metadata.oid);
 }
}
async function recheckSequences(client,plans,restarted=false,permissionRole) {
 for(const p of plans){
  const seq=plannedSequence(p);
  const metadata=await sequenceMetadata(client,relation('public',p.tabla),p.columna,seq,permissionRole);
  if(digest(metadata??null)!==digest(p.metadatos))throw issue('METADATOS_DE_SECUENCIA_CAMBIARON');
  const current=await sequenceState(client,seq);
  const moved=restarted&&p.accion==='AVANZAR';
  if(!current||current.ultimo!==(moved?p.siguiente_seguro:p.ultimo_destino)||current.usado!==(moved?false:p.usada))
   throw issue(restarted?'ESTADO_POSTERIOR_DE_SECUENCIA_DIFIERE':'CONSUMO_CONCURRENTE_DE_SECUENCIA');
 }
}
async function advanceSequences(client,plans) {
 for(const p of plans.filter(x=>x.accion==='AVANZAR')){
  const seq=plannedSequence(p);
  await requireSequenceLock(client,p.metadatos.oid);
  if(!/^\d+$/.test(p.siguiente_seguro)||BigInt(p.siguiente_seguro)<=BigInt(p.siguiente_antes))
   throw issue('AVANCE_DE_SECUENCIA_INVALIDO');
  await client.query('ALTER SEQUENCE '+seq+' RESTART WITH '+p.siguiente_seguro);
 }
}
async function asSequenceOwner(client,role,operation) {
 const {rows:[identity]}=await client.query('SELECT current_user::text rol, session_user::text sesion');
 if(identity.rol!==identity.sesion)throw issue('ROL_DE_IMPORTACION_INESPERADO');
 if(identity.rol!==role)await client.query('SET LOCAL ROLE '+id(role));
 await operation();
 if(identity.rol!==role){
  await client.query('SET LOCAL ROLE NONE');
  const {rows:[restored]}=await client.query('SELECT current_user::text rol');
  if(restored.rol!==identity.rol)throw issue('ROL_DE_IMPORTACION_NO_RESTAURADO');
 }
}
const personaColumn='persona_nrodocumentoidentidad';
const PERSONA_FK='fk_fg_usuario_persona';
function personaDecision(row,enabled) {
 const base={usuario:row.username,clave_foranea:PERSONA_FK,columna:personaColumn,referencia:'public.persona.nrodocumentoidentidad',coincidencias:row.candidatos};
 if(row.candidatos>1)return {...base,estado:'AMBIGUA'};
 if(row.exacta&&row.candidatos===1&&row.candidato===row.documento)return {...base,estado:'EXACTA'};
 if(row.exacta)return {...base,estado:'DOCUMENTO_EXACTO_CON_TIPO_INCOMPATIBLE'};
 if(row.candidatos!==1||!row.candidato)return {...base,estado:'AUSENTE'};
 return {...base,estado:enabled?'CONCILIADA':'CANDIDATA_REQUIERE_APROBACION'};
}
async function inspectPersona(client,p,enabled) {
 const spec=p.m.tablas.find(t=>t.nombre==='fg_usuario');
 if(!spec?.restricciones.some(f=>f.nombre===PERSONA_FK&&f.padre_esquema==='public'&&f.padre==='persona'&&f.columnas.join()===personaColumn&&f.padre_columnas.join()==='nrodocumentoidentidad'))throw issue('FK_PERSONA_ORIGEN_NO_VERIFICADA');
 const users=JSON.parse(p.read(spec.archivo));
 const people=new Map(JSON.parse(p.read('tablas/referencias/perfil_persona_faregas.json')).map(r=>[r.nrodocumentoidentidad,r.tipodocumentoidentidad_key]));
 const source=users.filter(u=>u[personaColumn]!=null).map(u=>({username:u.username,documento:u[personaColumn],tipo:people.get(u[personaColumn])??null}));
 const schema=(await client.query("SELECT to_regclass('public.persona') IS NOT NULL AND coalesce(has_table_privilege(to_regclass('public.persona'),'SELECT'),false) AND EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.persona') AND attname='tipodocumentoidentidad_key' AND NOT attisdropped) AND EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.persona') AND attname='nrodocumentoidentidad' AND NOT attisdropped) AS visible")).rows[0];
 const unavailable=estado=>({detalle:source.map(r=>({usuario:r.username,clave_foranea:PERSONA_FK,columna:personaColumn,referencia:'public.persona.nrodocumentoidentidad',estado})),map:new Map(),huella:null});
 if(!schema?.visible)return unavailable('CATALOGO_NO_VERIFICADO');
 const realFk=(await client.query("SELECT EXISTS(SELECT 1 FROM pg_constraint k JOIN pg_attribute a ON a.attrelid=k.conrelid AND k.conkey=ARRAY[a.attnum] JOIN pg_attribute b ON b.attrelid=k.confrelid AND k.confkey=ARRAY[b.attnum] WHERE k.contype='f' AND k.convalidated AND k.conname=$1 AND k.conrelid=to_regclass('public.fg_usuario') AND k.confrelid=to_regclass('public.persona') AND a.attname=$2 AND b.attname='nrodocumentoidentidad') AS valida",[PERSONA_FK,personaColumn])).rows[0];
 if(!realFk?.valida)return unavailable('FK_PERSONA_DESTINO_NO_VERIFICADA');
 const sql="WITH s AS (SELECT * FROM jsonb_to_recordset($1::jsonb) AS u(username text,documento text,tipo text)) SELECT s.username,s.documento,EXISTS(SELECT 1 FROM public.persona p WHERE p.nrodocumentoidentidad=s.documento) exacta,m.candidatos,m.candidato FROM s CROSS JOIN LATERAL (SELECT count(*)::int candidatos,min(p.nrodocumentoidentidad)::text candidato FROM public.persona p WHERE btrim(s.tipo)<>'' AND btrim(s.documento)<>'' AND upper(btrim(p.nrodocumentoidentidad::text))=upper(btrim(s.documento)) AND upper(btrim(p.tipodocumentoidentidad_key::text))=upper(btrim(s.tipo))) m ORDER BY s.username";
 const r=(await client.query(sql,[JSON.stringify(source)])).rows;
 if(r.length!==source.length)throw issue('REPORTE_PERSONA_INCONSISTENTE');
 const detalle=r.map(row=>personaDecision(row,enabled));
 const matches=r.filter((_,i)=>detalle[i].estado==='CONCILIADA');
 const map=new Map(matches.map(row=>[row.username,row.candidato]));
 return {detalle,map,huella:matches.length?digest(matches.map(row=>[row.username,row.documento,row.candidato])):null};
}
function remapPersona(raw,map) {
 if(!map.size)return raw;
 return raw.split(/\r?\n/).map(line=>{
  if(!line.startsWith('{'))return line;
  const row=JSON.parse(line.replace(/,$/,''));
  if(!map.has(row.username))return line;
  const field=/"persona_nrodocumentoidentidad"\s*:\s*"(?:[^"\\]|\\.)*"/;
  if(!field.test(line))throw issue('REFERENCIA_PERSONA_INCONSISTENTE');
  return line.replace(field,()=>JSON.stringify(personaColumn)+':'+JSON.stringify(map.get(row.username)));
 }).join('\n');
}
module.exports={planSequence,inspectSequence,sequenceExecution,lockSequences,recheckSequences,advanceSequences,asSequenceOwner,inspectPersona,remapPersona,personaDecision};

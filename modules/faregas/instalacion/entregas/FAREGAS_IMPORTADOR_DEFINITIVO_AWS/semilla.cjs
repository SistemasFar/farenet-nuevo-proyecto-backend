'use strict';

const {createHash}=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');

const PRODUCT='fg_producto_facturacion';
const scoped=new Map([
 [PRODUCT,['codigo_sku']],['fg_permiso',['clave']],['fg_perfil_permiso',['perfil_clave','permiso_clave']],['fg_tipo_certificado',['clave']]
]);
const timestamps=new Set(['fecha_creacion','fecha_modificacion','created_at']);
const fiscalKeys=new Set(['codigo','ancho_correlativo']);
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const id=s=>{if(typeof s!=='string'||!/^[a-z][a-z0-9_]*$/.test(s))throw Error('IDENTIFICADOR_NO_PERMITIDO');return '"'+s+'"';};
const fq=t=>'public.'+id(t);
const fail=alias=>{throw Object.assign(new Error(alias),{alias});};

// Preserve PostgreSQL decimal, bigint and JSON literals. Only keys and text values
// are decoded in JavaScript. Every replacement is at the top level of the row.
function fields(raw){
 const out=new Map(),tokens=raw.matchAll(/"(?:[^"\\]|\\.)*"|[{}\[\]:,]|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/g);
 if(tokens.next().value?.[0]!=='{')fail('FILA_JSON_INVALIDA');
 for(let token=tokens.next().value;token?.[0]!=='}';token=tokens.next().value){
  if(token?.[0][0]!=='"'||tokens.next().value?.[0]!==':')fail('FILA_JSON_INVALIDA');
  const field=JSON.parse(token[0]);
  const first=tokens.next().value;
  if(!first||out.has(field))fail('FILA_JSON_INVALIDA');
  let end=first,depth='{['.includes(first[0])?1:0;
  while(depth){
   end=tokens.next().value;if(!end)fail('FILA_JSON_INVALIDA');
   if('{['.includes(end[0]))depth++;
   if('}]'.includes(end[0]))depth--;
  }
  out.set(field,raw.slice(first.index,end.index+end[0].length));
  const delimiter=tokens.next().value?.[0];
  if(delimiter==='}')break;
  if(delimiter!==',')fail('FILA_JSON_INVALIDA');
 }
 return out;
}
const serialize=f=>'{'+[...f].map(([k,v])=>JSON.stringify(k)+':'+v).join(',')+'}';
const array=f=>'[\n'+f.map(serialize).join(',\n')+'\n]\n';
const fromRaw=raw=>raw.trim().split(/\r?\n/).slice(1,-1).filter(x=>x.trim()).map(x=>fields(x.replace(/,\s*$/,'')));
const str=raw=>raw?.startsWith('"')?JSON.parse(raw):null;
const folded=s=>s.trim().toUpperCase();
function key(t,f){
 const values=scoped.get(t).map(c=>str(f.get(c)));
 if(values.some(v=>!v||!v.trim()))fail('CLAVE_DE_NEGOCIO_INVALIDA');
 if(t===PRODUCT)values[0]=folded(values[0]);
 return JSON.stringify(values);
}
const printableKey=(t,f)=>Object.fromEntries(scoped.get(t).map(c=>[c,str(f.get(c))]));
function numeric(raw){
 const m=raw?.match(/^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i);
 if(!m)return null;
 const digits=(m[2]+(m[3]||'')).replace(/^0+/,'');
 if(!digits)return '0';
 const base=digits.replace(/0+$/,'');
 const exp=BigInt(m[4]||0)-BigInt((m[3]||'').length)+BigInt(digits.length-base.length);
 return m[1]+base+'e'+exp;
}
function equal(a,b){
 if(a===b)return true;
 if(a?.startsWith('"')&&b?.startsWith('"'))return str(a)===str(b);
 const x=numeric(a),y=numeric(b);
 return x!==null&&y!==null&&x===y;
}
function safeDisplay(column,raw){
 const text=str(raw);
 if(raw!=='null'&&(/password|secret|token|contras|hash|imagen_url/i.test(column)||/(?:Bearer\s+[A-Za-z0-9._~+/-]{12,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|[?&](token|api[_-]?key|signature)=|postgres(?:ql)?:\/\/[^/:]+:[^@]+@)/i.test(text||'')))return {valor:'[valor reservado]',reservado:true};
 return {valor:numeric(raw)!==null?raw:JSON.parse(raw),reservado:false};
}
function bigintId(raw){
 if(!/^[1-9]\d*$/.test(raw||''))fail('ID_PRODUCTO_INVALIDO');
 const n=BigInt(raw);if(n>9223372036854775807n)fail('ID_PRODUCTO_FUERA_DE_RANGO');
 return n;
}
function readDecisions(file){
 if(!file)return {};
 if(!path.isAbsolute(file))fail('RUTA_DECISIONES_ABSOLUTA_REQUERIDA');
 const obj=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
 if(!obj||Array.isArray(obj)||Object.keys(obj).join()!=='decisiones'||!obj.decisiones||Array.isArray(obj.decisiones)||typeof obj.decisiones!=='object')fail('FORMATO_DECISIONES_INVALIDO');
 if(Object.entries(obj.decisiones).some(([k,v])=>!/^[a-f0-9]{64}$/.test(k)||!['conservar_aws','usar_respaldo'].includes(v)))fail('DECISION_INVALIDA');
 return obj.decisiones;
}
function countIndex(rows,fn) {
 const index=new Map();
 for(const row of rows){const k=fn(row);const list=index.get(k)||[];list.push(row);index.set(k,list);}
 return index;
}
function build(p,tables,target,decisions={}){
 const byName=new Map(tables.map(t=>[t.nombre,t]));
 const src=new Map(tables.map(t=>[t.nombre,fromRaw(p.read(t.archivo))]));
 const blockers=[],audit=[],structural=[],updatePlans=[],usedDecisions=new Set();
 const metrics={coincidencias_seguras:0,coincidencias_con_decision:0,pendientes:0,campos:0,nuevos:0};
 const pendingByTable=new Map(),changed=new Set(),sourceIds=new Map(),onlyAWS=[];
 const idMap=new Map(),pidMappings=[];
 const rawSource=src.get(PRODUCT)||[], rawTarget=target.get(PRODUCT)||[];
 const block=(table,key,cause,detail={})=>{
  if(!blockers.includes(cause))blockers.push(cause);
  structural.push({tabla:table,clave:key,motivo:cause,...detail});
 };
 const targetKeys=new Map(),sourceKeys=new Map();
 for(const name of scoped.keys()){
  if(!byName.has(name))continue;
  targetKeys.set(name,countIndex(target.get(name)||[],f=>key(name,f)));
  sourceKeys.set(name,countIndex(src.get(name),f=>key(name,f)));
  for(const row of target.get(name)||[]){
   if(!sourceKeys.get(name).has(key(name,row)))onlyAWS.push({tabla:name,clave:printableKey(name,row),accion:'conservar_aws'});
  }
  for(const [where,idx] of [['AWS',targetKeys.get(name)],['RESPALDO',sourceKeys.get(name)]]){
   for(const [k,rows] of idx)if(rows.length>1)block(name,JSON.parse(k),'CLAVE_DE_NEGOCIO_AMBIGUA_'+where);
  }
  // Case variants in permission/type/profile identifiers are not interchangeable.
  if(name!==PRODUCT){
   const sameCase=countIndex(target.get(name)||[],f=>JSON.stringify(scoped.get(name).map(c=>folded(str(f.get(c))))));
   for(const f of src.get(name)){
    const k=key(name,f),synonyms=sameCase.get(JSON.stringify(scoped.get(name).map(c=>folded(str(f.get(c))))))||[];
    if(synonyms.some(x=>key(name,x)!==k))block(name,printableKey(name,f),'CLAVE_NATURAL_CON_VARIANTE_AWS');
   }
  }
 }
 const targetTypes=countIndex((target.get('fg_tipo_certificado')||[]).filter(f=>f.get('codigo')!=='null'),f=>f.get('codigo'));
 for(const row of src.get('fg_tipo_certificado')||[]){
  const code=row.get('codigo');
  if(code!=='null'&&(targetTypes.get(code)||[]).some(x=>str(x.get('clave'))!==str(row.get('clave')))){
   block('fg_tipo_certificado',printableKey('fg_tipo_certificado',row),'CODIGO_CERTIFICADO_USADO_POR_OTRA_CLAVE',{campo:'codigo',respaldo:safeDisplay('codigo',code).valor,aws:(targetTypes.get(code)||[]).map(x=>({clave:str(x.get('clave')),codigo:safeDisplay('codigo',x.get('codigo')).valor})),accion:'conciliar_externamente'});
  }
 }
 const reserved=new Set(rawTarget.map(r=>bigintId(r.get('id')).toString()));
 let maxId=0n;
 const srcIds=new Set();
 for(const f of [...rawSource,...rawTarget]){const i=bigintId(f.get('id'));if(i>maxId)maxId=i;}
 for(const f of rawSource){
  const original=bigintId(f.get('id')).toString();
  if(srcIds.has(original))fail('ID_PRODUCTO_ORIGEN_DUPLICADO');
  srcIds.add(original);
  const matches=targetKeys.get(PRODUCT).get(key(PRODUCT,f))||[];
  const next=matches.length===1?matches[0].get('id'):reserved.has(original)?bigintId((++maxId).toString()).toString():original;
  idMap.set(original,next);
  sourceIds.set(f,original);
  if(next!==original)pidMappings.push({clave:printableKey(PRODUCT,f),campo:'id',respaldo:original,aws:matches.length===1?next:null,id_plan:next,accion:matches.length===1?'reutilizar_id_aws':'asignar_id_libre'});
 }
 if(pidMappings.length){
  changed.add(PRODUCT);
  for(const f of rawSource) f.set('id',idMap.get(sourceIds.get(f)));
  for(const t of tables){
   const edges=t.restricciones.filter(f=>f.tipo==='f'&&f.padre_esquema==='public'&&f.padre===PRODUCT);
   for(const f of edges){
    if(f.columnas.length!==1||f.padre_columnas.join()!=='id')fail('FK_PRODUCTO_NO_CONCILIABLE');
    const col=f.columnas[0];
    for(const row of src.get(t.nombre)){
     const from=row.get(col),after=idMap.get(from);
     if(after&&after!==from){row.set(col,after);changed.add(t.nombre);}
    }
   }
  }
 }
 const desired=new Map(tables.map(t=>[t.nombre,src.get(t.nombre).map(f=>new Map(f))]));
 for(const name of scoped.keys()){
  if(!byName.has(name))continue;
  const originals=src.get(name);
  for(let index=0;index<originals.length;index++){
   const incoming=originals[index],matches=targetKeys.get(name).get(key(name,incoming))||[];
   if(!matches.length){metrics.nuevos++;continue;}
   if(matches.length!==1)continue;
   const current=matches[0];
   const expected=desired.get(name)[index];
   const keyData=printableKey(name,incoming);
   let needsReview=false,pending=false;
   const acceptedColumns=[];
   for(const [field,source] of incoming){
    const aws=current.get(field);
    if(aws===undefined)fail('PROYECCION_AWS_INCOMPLETA');
    const same=equal(aws,source);
    if(same)continue;
    const from=safeDisplay(field,source), to=safeDisplay(field,aws);
    const lexicalKey=name===PRODUCT&&field==='codigo_sku';
    const metadata=timestamps.has(field);
    const requiresApproval=!lexicalKey&&!metadata;
    const protectedField=(name==='fg_tipo_certificado'&&fiscalKeys.has(field))||from.reservado||to.reservado;
    const fingerprint=hash({tabla:name,clave:keyData,campo:field,respaldo:source,aws});
    const requested=decisions[fingerprint];
    if(requested&&requiresApproval)usedDecisions.add(fingerprint);
    const permitted=protectedField?['conservar_aws']:['conservar_aws','usar_respaldo'];
    if(requested&&!permitted.includes(requested))fail('DECISION_PROHIBIDA_PARA_CAMPO_PROTEGIDO');
    // Inspection projects the currently stored value. Desired only differs for fields
    // explicitly approved for update, after all insertions and FK checks.
    incoming.set(field,aws);
    if(requested==='usar_respaldo')acceptedColumns.push(field);
    else expected.set(field,aws);
    changed.add(name);
    needsReview||=requiresApproval;
    pending||=requiresApproval&&!requested;
    audit.push({tabla:name,clave:keyData,campo:field,respaldo:from.valor,aws:to.valor,requiere_aprobacion:requiresApproval,acciones_permitidas:requiresApproval?permitted:[],id_decision:requiresApproval?fingerprint:null,accion:requested||(requiresApproval?'revisar_antes_de_aplicar':lexicalKey?'conservar_sku_aws':'conservar_metadato_aws')});
   }
   if(pending)pendingByTable.set(name,(pendingByTable.get(name)||0)+1);
   if(needsReview)metrics.coincidencias_con_decision++;
   else metrics.coincidencias_seguras++;
   if(acceptedColumns.length)updatePlans.push({tabla:name,cols:acceptedColumns,old:serialize(incoming),next:serialize(expected)});
  }
 }
 if(Object.keys(decisions).some(k=>!usedDecisions.has(k)))fail('DECISION_OBSOLETA_O_NO_APLICABLE');
 metrics.pendientes=[...pendingByTable.values()].reduce((a,b)=>a+b,0);
 metrics.campos=audit.length;
 if(metrics.pendientes)blockers.push('DECISIONES_DE_CONCILIACION_PENDIENTES');
 const selected=p.m.tablas.map(t=>{
  if(!changed.has(t.nombre))return t;
  const current=src.get(t.nombre);
  return {...t,secuencias:t.secuencias.map(s=>{
   const values=current.map(f=>f.get(s.columna)).filter(v=>v!=null&&v!=='null').map(BigInt);
   const top=values.length?values.reduce((a,b)=>a>b?a:b).toString():null;
   return {...s,maximo_dato_candidato:top};
  })};
 });
 const asPackage=rows=>{
  const raw=new Map(tables.filter(t=>changed.has(t.nombre)).map(t=>[t.archivo,array(rows.get(t.nombre))]));
  return {...p,m:{...p.m,tablas:selected},read:rel=>raw.has(rel)?raw.get(rel):p.read(rel)};
 };
 return {
  inspection:asPackage(src),desired:asPackage(desired),updatePlans,pendingByTable,
  report:{resumen:metrics,bloqueos: [...new Set(blockers)],conflictos_estructurales:structural,
   diferencias:audit,ids_productos:pidMappings,solo_aws:onlyAWS,huella_destino:hash([...target].map(([t,rows])=>[t,rows.map(serialize)]))}
 };
}
async function inspectSeed(client,p,tables,decisions){
 const projection=new Map();
 for(const t of tables){
  if(!scoped.has(t.nombre))continue;
  const columns=t.columnas.map(c=>id(c.nombre)).join(',');
  const sql='SELECT row_to_json(r)::text dato FROM (SELECT '+columns+' FROM '+fq(t.nombre)+' ORDER BY '+t.pk.map(id).join(',')+') r';
  projection.set(t.nombre,(await client.query(sql)).rows.map(x=>fields(x.dato)));
 }
 return build(p,tables,projection,decisions);
}
async function applyApproved(client,plan,tables){
 const byName=new Map(tables.map(t=>[t.nombre,t]));
 let total=0;
 for(const item of plan){
  const t=byName.get(item.tabla);
  if(!t||!scoped.has(t.nombre)||t.nombre==='fg_perfil_permiso')fail('TABLA_DE_ACTUALIZACION_NO_PERMITIDA');
  for(const col of item.cols)if(t.pk.includes(col)||scoped.get(t.nombre).includes(col)||timestamps.has(col)||(t.nombre==='fg_tipo_certificado'&&fiscalKeys.has(col))||!t.columnas.some(c=>c.nombre===col))fail('CAMPO_DE_ACTUALIZACION_NO_PERMITIDO');
  const q=fq(t.nombre);
  const guard=t.columnas.map(c=>'to_jsonb(d.'+id(c.nombre)+') IS NOT DISTINCT FROM to_jsonb(old.'+id(c.nombre)+')').join(' AND ');
  const match=t.pk.map(c=>'d.'+id(c)+'=old.'+id(c)).join(' AND ');
  const set=item.cols.map(c=>id(c)+'=n.'+id(c)).join(',');
  const sql='UPDATE '+q+' d SET '+set+' FROM jsonb_populate_record(NULL::'+q+',$1::jsonb) old,jsonb_populate_record(NULL::'+q+',$2::jsonb) n WHERE '+match+' AND '+guard;
  const result=await client.query(sql,[item.old,item.next]);
  if(result.rowCount!==1)fail('FILA_APROBADA_CAMBIO_O_NO_ACTUALIZADA');
  total++;
 }
 return total;
}
module.exports={fields,fromRaw,readDecisions,build,inspectSeed,applyApproved,equal};

'use strict';
const authorized=Object.freeze(['bruno','grace']);
const normalized=user=>typeof user==='string'?user.trim().toLowerCase():'';
const fail=alias=>{throw Object.assign(new Error(alias),{alias});};
const specificOwners=new Map([
 ['fg_usuario_credencial',['username']],
 ['fg_usuario_perfil',['usuario_username']],
 ['fg_usuario_planta',['usuario_username']],
 ['fg_usuario_mfa',['username']],
 ['fg_credencial_custodia',['username']],
 ['fg_ejecutivo',['username']]
]);
const shared=new Set(['fg_perfil','fg_permiso','fg_perfil_permiso','fg_perfil_planta','fg_empresa','fg_planta']);
function parseExclusions(args) {
 const flags=args.filter(a=>a.startsWith('--excluir-usuarios='));
 if(!flags.length)return [...authorized];
 if(flags.length!==1)fail('EXCLUSION_DUPLICADA');
 const names=flags[0].slice('--excluir-usuarios='.length).split(',').map(normalized).sort();
 if(names.length!==authorized.length||!names.every((v,i)=>v===authorized[i]))fail('EXCLUSION_NO_AUTORIZADA');
 return names;
}
function records(t,read) {
 const lines=read(t.archivo).trim().split(/\r?\n/).slice(1,-1).filter(Boolean);
 if(lines.length!==t.filas)fail('FORMATO_DE_FILAS_INVALIDO');
 return lines.map(line=>{
  const raw=line.replace(/,$/,'');
  return {raw,value:JSON.parse(raw),removedBy:null};
 });
}
function tuple(row,columns){
 const values=columns.map(c=>row[c]);
 if(values.some(v=>v===null||v===undefined))return null;
 if(values.some(v=>typeof v==='number'&&!Number.isSafeInteger(v)))fail('CLAVE_NUMERICA_FUERA_DE_PRECISION');
 return JSON.stringify(values);
}
function exclusive(t,f){
 if(shared.has(t.nombre))return false;
 const owner=specificOwners.get(t.nombre);
 if(owner&&f.padre==='fg_usuario'&&f.padre_columnas.join(',')==='username'&&f.columnas.join(',')===owner.join(','))return true;
 return t.categoria==='seguridad'&&f.columnas.length>0&&f.columnas.every(c=>t.pk.includes(c));
}
function maximum(rows,column) {
 let result=null;
 for(const {value} of rows){
  const v=value[column];
  if(v===null||v===undefined)continue;
  if((typeof v==='number'&&!Number.isSafeInteger(v))||!/^-?\d+$/.test(String(v)))fail('ID_SECUENCIA_FUERA_DE_PRECISION');
  const n=BigInt(v);
  if(result===null||n>result)result=n;
 }
 return result===null?null:result.toString();
}
function filterPackage(p,users=parseExclusions([])) {
 const tables=p.m.tablas.filter(t=>t.importable&&t.categoria!=='historicos'&&t.filas);
 const byName=new Map(tables.map(t=>[t.nombre,t]));
 const rows=new Map(tables.map(t=>[t.nombre,records(t,p.read)]));
 const accounts=rows.get('fg_usuario');
 const state=byName.get('fg_usuario')?.columnas?.find(c=>c.nombre==='estado');
 if(!accounts||state?.tipo!=='boolean')fail('ESTADO_USUARIO_MODELO_NO_VERIFICADO');
 if(accounts.some(({value})=>typeof value.estado!=='boolean'&&value.estado!==null))fail('ESTADO_USUARIO_NO_VERIFICABLE');
 const matched=new Map(users.map(u=>[u,0]));
 const active=accounts.filter(({value})=>value.estado===true);
 const activeExplicit=active.filter(({value})=>matched.has(normalized(value.username))).length;
 const expectedCount=active.length-activeExplicit;
 for(const row of accounts){
  const username=normalized(row.value.username);
  const explicit=matched.has(username);
  if(explicit)matched.set(username,matched.get(username)+1);
  if(explicit||row.value.estado!==true){
   row.removedBy={usuario:username,motivo:explicit?'EXCLUSION_EXPRESA':'USUARIO_NO_ACTIVO',padre:null,fk:null};
  }
 }
 const edges=tables.flatMap(t=>t.restricciones.filter(f=>f.tipo==='f'&&f.padre_esquema==='public'&&byName.has(f.padre)).map(f=>({t,f})));
 function missingParent(f) {
  const parents=new Map();
  for(const row of rows.get(f.padre)){
   if(row.removedBy)parents.set(tuple(row.value,f.padre_columnas),row.removedBy);
  }
  parents.delete(null);
  return parents;
 }
 let changed;
 do {
  changed=false;
  for(const {t,f} of edges){
   if(!exclusive(t,f))continue;
   const parents=missingParent(f);
   if(!parents.size)continue;
   for(const row of rows.get(t.nombre)){
    if(row.removedBy)continue;
    const owner=parents.get(tuple(row.value,f.columnas));
    if(!owner)continue;
    row.removedBy={usuario:owner.usuario,motivo:owner.motivo,padre:f.padre,fk:f.nombre};
    changed=true;
   }
  }
 }while(changed);
 const blockers=[];
 const missing=users.filter(x=>matched.get(x)===0);
 const ambiguous=users.filter(x=>matched.get(x)>1);
 const candidateCount=accounts.filter(r=>!r.removedBy).length;
 if(missing.length)blockers.push('EXCLUSION_USUARIO_NO_ENCONTRADO');
 if(ambiguous.length)blockers.push('EXCLUSION_USERNAME_AMBIGUO');
 if(candidateCount!==expectedCount)blockers.push('TOTAL_USUARIOS_CANDIDATOS_INCONSISTENTE');
 const retainedDependencies=[];
 for(const {t,f} of edges){
  const parents=missingParent(f);
  if(!parents.size)continue;
  const n=rows.get(t.nombre).filter(row=>!row.removedBy&&parents.has(tuple(row.value,f.columnas))).length;
  if(n)retainedDependencies.push({tabla:t.nombre,padre:f.padre,fk:f.nombre,filas:n});
 }
 if(retainedDependencies.length)blockers.push('DEPENDENCIA_NO_EXCLUSIVA_REQUIERE_REVISION');
 const changes=new Map();
 const excludedRows=[];
 const manifestTables=p.m.tablas.map(t=>{
  const list=rows.get(t.nombre);
  if(!list?.some(r=>r.removedBy))return t;
  const retained=[];
  const grouped=new Map();
  for(const row of list){
   if(!row.removedBy){retained.push(row);continue;}
   const removed=row.removedBy;
   const key=JSON.stringify(removed);
   const entry=grouped.get(key)||{tabla:t.nombre,...removed,filas:0};
   entry.filas++;grouped.set(key,entry);
  }
  excludedRows.push(...grouped.values());
  changes.set(t.archivo,'[\n'+retained.map(r=>r.raw).join(',\n')+'\n]\n');
  return {...t,filas:retained.length,secuencias:t.secuencias.map(s=>({...s,maximo_dato_candidato:maximum(retained,s.columna)}))};
 });
 const report={solicitados:users,encontrados:users.filter(x=>matched.get(x)>0),ausentes:missing,ambiguos:ambiguous,
  criterio_estado:'estado IS TRUE',usuarios_origen:accounts.length,usuarios_activos_origen:active.length,
  usuarios_no_activos_origen:accounts.length-active.length,usuarios_activos_excluidos_explicitamente:activeExplicit,
  usuarios_candidatos_esperados:expectedCount,usuarios_candidatos:candidateCount,
  gibarra_incluido:accounts.some(r=>!r.removedBy&&normalized(r.value.username)==='gibarra'),
  filas_excluidas:excludedRows,dependencias_bloqueantes:retainedDependencies,bloqueos:blockers};
 return {...p,m:{...p.m,tablas:manifestTables},read:rel=>changes.has(rel)?changes.get(rel):p.read(rel),exclusiones:report};
}
module.exports={parseExclusions,filterPackage};

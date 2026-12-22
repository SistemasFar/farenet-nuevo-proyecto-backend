'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {OWNER}=require('./delegacion.cjs');
const fail=alias=>{throw Object.assign(new Error(alias),{alias});};
const shaPlan=plan=>createHash('sha256').update(JSON.stringify(plan)).digest('hex');
const decimal=value=>typeof value==='string'&&/^-?\d{1,19}$/.test(value);
const max=values=>values.reduce((a,b)=>a>b?a:b);

function prepare(report,approved){
 const {modo,plan_sha256,...plan}=report;
 if(modo!=='comparacion_aws_solo_lectura'||!(/^[a-f0-9]{64}$/.test(approved))||
    plan_sha256!==approved||shaPlan(plan)!==approved)fail('HUELLA_DE_PLAN_NO_COINCIDE');
 if(plan.bloqueos?.length!==0||!Array.isArray(plan.resultado)||
    plan.resultado.some(r=>r.rechazados!==0||r.bloqueos?.length!==0)||
    plan.ejecucion_secuencias?.estrategia!=='DELEGACION_UNICA_TRANSACCIONAL'||
    plan.ejecucion_secuencias?.rol!==OWNER||plan.ejecucion_secuencias?.bloqueos?.length!==0||
    !Array.isArray(plan.secuencias)||!plan.secuencias.length)fail('PLAN_NO_APTO_PARA_DELEGACION');
 const seen=new Set();
 const scope=plan.secuencias.map(p=>{
  const m=p.metadatos;
  if(!/^public\.fg_[a-z0-9_]+$/.test(p.secuencia)||seen.has(p.secuencia)||
     !/^fg_[a-z0-9_]+$/.test(p.tabla)||!plan.resultado.some(r=>r.tabla===p.tabla&&r.insertar>0)||
     !/^[a-z][a-z0-9_]*$/.test(p.columna)||!m||!/^\d{1,10}$/.test(m.oid)||
     m.propietario!==OWNER||m.vinculada!==true||m.uso!==true||m.lectura!==true||
     m.incremento!=='1'||m.cache!=='1'||m.cycle!==false||typeof p.usada!=='boolean'||
     [p.ultimo_destino,p.siguiente_antes,p.siguiente_seguro,m.inicio,m.minimo,m.tope].some(v=>!decimal(v))||
     [p.maximo_destino,p.maximo_respaldo,p.maximo_dato_origen,p.ultimo_origen].some(v=>v!==null&&!decimal(v)))
   fail('SECUENCIA_FUERA_DEL_ALCANCE_APROBADO');
  seen.add(p.secuencia);
  const finalValues=[p.maximo_destino,p.maximo_respaldo].filter(v=>v!==null).map(BigInt);
  const eligible=[...finalValues,...[p.maximo_dato_origen,p.ultimo_origen].filter(v=>v!==null).map(BigInt)];
  const floor=max([0n,...eligible]);
  const current=BigInt(p.ultimo_destino)+(p.usada?1n:0n);
  const safe=max([current,floor+1n]);
  if(current!==BigInt(p.siguiente_antes)||safe!==BigInt(p.siguiente_seguro)||
     safe>BigInt(m.tope)||safe<BigInt(m.minimo)||safe-current>100000n||
     p.pasos!==Number(safe-current)||p.accion!==(safe===current?'CONSERVAR':'AVANZAR'))
   fail('ESTADO_DE_SECUENCIA_FUERA_DEL_PLAN');
  return {secuencia:p.secuencia,tabla:p.tabla,columna:p.columna,oid:m.oid,
   inicio:m.inicio,minimo:m.minimo,tope:m.tope,ultimo:p.ultimo_destino,usada:p.usada,
   siguiente:safe.toString(),piso:floor.toString(),
   maximo_final:finalValues.length?max(finalValues).toString():null};
 });
 const template=fs.readFileSync(path.join(__dirname,'delegacion_base.sql'),'utf8');
 return template.replace('-- AUTORIZACION_DE_PLAN',()=>[
  'INSERT INTO faregas_migracion_once.autorizacion(huella,alcance,vence)',
  `VALUES ('${approved}',$scope$${JSON.stringify(scope)}$scope$::jsonb,clock_timestamp()+interval '30 minutes');`
 ].join('\n'));
}

if(require.main===module){
 try{
  const [file,approved,output]=process.argv.slice(2);
  if(!file||!output||!path.isAbsolute(file)||!path.isAbsolute(output))fail('RUTAS_ABSOLUTAS_REQUERIDAS');
  const report=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
  fs.writeFileSync(output,prepare(report,approved),{flag:'wx',mode:0o600,flush:true});
  console.log('SQL de autorización generado. SHA-256:',createHash('sha256').update(fs.readFileSync(output)).digest('hex'));
 }catch(error){console.error(error.alias||error.code||error.name);process.exitCode=1;}
}
module.exports={prepare,shaPlan};

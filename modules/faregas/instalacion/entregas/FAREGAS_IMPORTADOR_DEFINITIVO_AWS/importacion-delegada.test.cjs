'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createRequire}=require('node:module');
const {createHash}=require('node:crypto');
const {test}=require('node:test');
const {prepare}=require('../scripts/preparar_delegacion.cjs');
const {APP,LOGIN}=require('../scripts/delegacion.cjs');

const sha=data=>createHash('sha256').update(data).digest('hex');
function fixture(folder){
 fs.mkdirSync(folder);
 const files=[];
 function put(file,content){
  const full=path.join(folder,file);
  fs.mkdirSync(path.dirname(full),{recursive:true});
  fs.writeFileSync(full,content);
  files.push(sha(content)+'  '+file);
 }
 const json=(file,obj)=>put(file,JSON.stringify(obj));
 const rows=(file,items)=>put(file,'[\n'+items.map(x=>JSON.stringify(x)).join(',\n')+'\n]\n');
 const column=(nombre,tipo)=>({nombre,tipo,generado:'',identidad:''});
 const users=[
  {username:'qa_activo',estado:true,persona_nrodocumentoidentidad:'QA001'},
  {username:'bruno',estado:true,persona_nrodocumentoidentidad:null},
  {username:'grace',estado:true,persona_nrodocumentoidentidad:null},
  {username:'qa_inactivo',estado:false,persona_nrodocumentoidentidad:null}
 ];
 const probe=[{id:41,guard:5}];
 const manifest={
  version:1,origen:{modo:'on',aislamiento:'repeatable read'},omisiones:[],
  tablas:[
   {nombre:'fg_usuario',esquema:'public',importable:true,categoria:'seguridad',filas:users.length,
    archivo:'tablas/fg_usuario.json',pk:['username'],secuencias:[],
    columnas:[column('username','text'),column('estado','boolean'),column('persona_nrodocumentoidentidad','text')],
    restricciones:[{tipo:'f',nombre:'fk_fg_usuario_persona',padre_esquema:'public',padre:'persona',
     columnas:['persona_nrodocumentoidentidad'],padre_columnas:['nrodocumentoidentidad']}]},
   {nombre:'fg_probe',esquema:'public',importable:true,categoria:'maestros',filas:1,
    archivo:'tablas/fg_probe.json',pk:['id'],columnas:[column('id','bigint'),column('guard','integer')],
    restricciones:[],secuencias:[{esquema:'public',nombre:'fg_probe_id_seq',columna:'id',ultimo:'1',maximo_dato:'41'}]}
  ]
 };
 json('manifest.json',manifest);
 rows('tablas/fg_usuario.json',users);
 rows('tablas/fg_probe.json',probe);
 json('tablas/referencias/perfil_persona_faregas.json',[{nrodocumentoidentidad:'QA001',tipodocumentoidentidad_key:'QA'}]);
 json('reportes/validacion_origen.json',{total_tablas:2,filas:users.length+1,fk_huerfanas:[]});
 json('reportes/formatos.json',{versiones:[],recursos_codigo:[],pendientes:[]});
 for(const f of ['reportes/dependencias.json','historicos/continuidad.json','reportes/productos_vs_semilla.json',
  'reportes/conflictos_esperados.json','reportes/secretos_pendientes.json'])json(f,{});
 for(const f of ['scripts/importar_aws.cjs','scripts/verificar_aws.cjs','scripts/comparar_aws.cjs','scripts/paquete.cjs','README.md'])put(f,'fixture\n');
 fs.writeFileSync(path.join(folder,'SHA256SUMS.txt'),files.join('\n')+'\n');
 return sha(fs.readFileSync(path.join(folder,'manifest.json')));
}

test('importación completa en PostgreSQL 17 local con TLS', {skip:process.env.FAREGAS_DELEGACION_PG!=='1'},async t=>{
 const req=createRequire(path.resolve(process.env.FAREGAS_BACKEND_PRUEBA,'package.json'));
 const {Client}=req('pg');
 const ca=fs.readFileSync(process.env.FAREGAS_CA_LOCAL,'utf8');
 const options={host:'127.0.0.1',port:65457,database:'inspeccion',ssl:{ca,servername:'localhost',rejectUnauthorized:true},
  connectionTimeoutMillis:3000,options:'-c statement_timeout=6000 -c lock_timeout=2000'};
 const open=async(user,override={})=>{
  const c=new Client({...options,user,...override});
  await c.connect();
  return c;
 };
 const admin=await open('faregas_qa');
 t.after(()=>admin.end());
 const {rows:[target]}=await admin.query('SELECT current_database() db,inet_server_addr() host,inet_server_port() port');
 assert.deepEqual(target,{db:'inspeccion',host:'127.0.0.1',port:65457});
 assert.match((await admin.query('SHOW server_version')).rows[0].server_version,/^17\./);
 const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'faregas-importacion-final-'));
 const folder=path.join(scratch,'respaldo-sintetico');
 const pin=fixture(folder);
 const scripts=path.join(scratch,'scripts');
 fs.cpSync(path.resolve(__dirname,'../scripts'),scripts,{recursive:true});
 const isolated=path.join(scripts,'paquete.cjs');
 // Only the copied harness uses a synthetic manifest pin. Runtime guards and all SQL are unchanged.
 const source=fs.readFileSync(isolated,'utf8');
 const offline=source.replace(/const expectedManifest='[a-f0-9]{64}'/, `const expectedManifest='${pin}'`);
 assert.notEqual(offline,source);
 fs.writeFileSync(isolated,offline);
 const {run,verifyTargetIdentity}=require(isolated);
 const prev='1'.repeat(64);
 const ticket='0a0a0a0a-0a0a-4a4a-8a8a-0a0a0a0a0a0a';
 const other='0b0b0b0b-0b0b-4b4b-8b8b-0b0b0b0b0b0b';
 await admin.query(`
 DO $roles$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='fareserver') THEN CREATE ROLE fareserver NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='faregas_app_user') THEN CREATE ROLE faregas_app_user LOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='faregas_migracion_once') THEN CREATE ROLE faregas_migracion_once NOLOGIN NOINHERIT; END IF;
 END $roles$;
 ALTER ROLE faregas_migracion_once NOLOGIN NOINHERIT;
 GRANT faregas_app_user TO faregas_migracion_once WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
 CREATE SCHEMA faregas_migracion_once AUTHORIZATION fareserver;
 CREATE TABLE public.persona(nrodocumentoidentidad text PRIMARY KEY,tipodocumentoidentidad_key text);
 INSERT INTO public.persona VALUES ('QA001','QA');
 CREATE TABLE public.fg_usuario(username text PRIMARY KEY,estado boolean NOT NULL,persona_nrodocumentoidentidad text
  CONSTRAINT fk_fg_usuario_persona REFERENCES public.persona);
 CREATE TABLE public.fg_guard(id int PRIMARY KEY);
 CREATE TABLE public.fg_probe(id bigserial PRIMARY KEY,guard int REFERENCES public.fg_guard DEFERRABLE INITIALLY DEFERRED);
 CREATE TABLE public.fg_facturacion(id int PRIMARY KEY);
 CREATE TABLE public.fg_credito(id int PRIMARY KEY);
 CREATE TABLE public.fg_debito(id int PRIMARY KEY);
 CREATE TABLE public.fg_certificado(id int PRIMARY KEY);
 ALTER TABLE public.fg_probe OWNER TO fareserver;
 GRANT USAGE ON SCHEMA public TO faregas_app_user,fareserver;
 GRANT SELECT ON public.persona,public.fg_facturacion,public.fg_credito,public.fg_debito,public.fg_certificado TO faregas_app_user;
 GRANT SELECT,INSERT,UPDATE ON public.fg_probe,public.fg_usuario TO faregas_app_user;
 GRANT SELECT,USAGE ON SEQUENCE public.fg_probe_id_seq TO faregas_app_user;
 SET ROLE fareserver;
 CREATE TABLE faregas_migracion_once.autorizacion(huella text PRIMARY KEY,alcance jsonb NOT NULL,vence timestamptz NOT NULL,consumida timestamptz);
 INSERT INTO faregas_migracion_once.autorizacion VALUES ('${prev}', '[]',clock_timestamp()-interval '1 hour',NULL);
 CREATE FUNCTION faregas_migracion_once.aplicar_secuencias(text) RETURNS void LANGUAGE plpgsql
 SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $old$ BEGIN RAISE EXCEPTION 'Legacy fixture'; END $old$;
 REVOKE ALL ON FUNCTION faregas_migracion_once.aplicar_secuencias(text) FROM PUBLIC;
 GRANT USAGE ON SCHEMA faregas_migracion_once TO faregas_migracion_once;
 GRANT EXECUTE ON FUNCTION faregas_migracion_once.aplicar_secuencias(text) TO faregas_migracion_once;
 RESET ROLE;`);
 const legacy=(await admin.query('SELECT * FROM faregas_migracion_once.autorizacion')).rows;
 const ordinary=['--aws','--delegacion-secuencias','--paquete='+folder,'--excluir-usuarios=bruno,grace'];
 const compare=()=>run('comparar',ordinary,()=>open(APP));
 const plan=await compare();
 assert.deepEqual(plan.bloqueos,[]);
 assert.equal(plan.resultado.some(x=>x.rechazados||x.bloqueos.length),false);
 const hash=plan.plan_sha256;
 const authSql=prepare(plan,hash,prev,ticket);
 const ownerSql=async sql=>{
  await admin.query('SET ROLE fareserver');
  try{await admin.query(sql);}
  catch(e){await admin.query('ROLLBACK');throw e;}
  finally{await admin.query('RESET ROLE');}
 };
 const status=async()=> (await admin.query('SELECT consumida FROM faregas_migracion_once.autorizacion_v2 WHERE intento=$1',[ticket])).rows[0].consumida;
 const applyArgs=(backup,t=ticket)=>[...ordinary,'--aplicar','--ventana-secuencias','--env=perfil-sintetico',
  '--aprobar-plan='+hash,'--intento='+t,'--respaldo='+backup];
 const preflight=(id=ticket)=>['--aws','--delegacion-secuencias','--prevalidar-delegacion','--env=perfil-sintetico',
  '--aprobar-plan='+hash,'--intento='+id];
 const noData=async()=> {
  assert.equal((await admin.query('SELECT count(*)::int n FROM public.fg_usuario')).rows[0].n,0);
  assert.equal((await admin.query('SELECT count(*)::int n FROM public.fg_probe')).rows[0].n,0);
  assert.deepEqual((await admin.query('SELECT last_value::text ultimo,is_called usada FROM public.fg_probe_id_seq')).rows[0],{ultimo:'1',usada:false});
 };

 await t.test('renueva solo una autorización vencida y conserva intacta la auditoría',async()=>{
  await assert.rejects(ownerSql(prepare(plan,hash,'2'.repeat(64),other)),/previa indicada/);
  await ownerSql(authSql);
  assert.deepEqual((await admin.query('SELECT * FROM faregas_migracion_once.autorizacion')).rows,legacy);
  await assert.rejects(ownerSql(prepare(plan,hash,prev,other)),/autorización activa o consumida/);
  assert.equal((await admin.query("SELECT has_function_privilege('faregas_migracion_once','faregas_migracion_once.aplicar_secuencias(text)','EXECUTE') legado")).rows[0].legado,false);
  await admin.query("ALTER ROLE faregas_migracion_once LOGIN VALID UNTIL '2090-01-01T00:00:00Z'");
 });
 await t.test('TLS antes del rol, diagnóstico exacto y prevalidación sin consumo',async()=>{
  await assert.rejects(run('importar',preflight(),()=>open(APP)),{alias:'IDENTIDAD_AWS_NO_VERIFICADA',diagnostic:'LOGIN_TLS:SESSION_USER,CURRENT_USER'});
  await assert.rejects(run('importar',preflight(),()=>open(LOGIN,{ssl:false})),{alias:'IDENTIDAD_AWS_NO_VERIFICADA',diagnostic:'LOGIN_TLS:TLS'});
  await assert.rejects(run('importar',preflight(other),()=>open(LOGIN)),{alias:'AUTORIZACION_DE_SECUENCIAS_NO_VIGENTE',diagnostic:'AUSENTE'});
  await admin.query('ALTER ROLE faregas_migracion_once INHERIT');
  try{await assert.rejects(run('importar',preflight(),()=>open(LOGIN)),{alias:'IDENTIDAD_TEMPORAL_NO_VERIFICADA',diagnostic:'ANTES_DE_SET_ROLE:ATRIBUTOS_MINIMOS'});}
  finally{await admin.query('ALTER ROLE faregas_migracion_once NOINHERIT');}
  assert.equal((await run('importar',preflight(),()=>open(LOGIN))).autorizacion,'VIGENTE');
  const c=await open(LOGIN);
  try{
   await c.query('BEGIN ISOLATION LEVEL SERIALIZABLE READ WRITE');
   const pid=await verifyTargetIdentity(c,{apply:true,login:LOGIN,role:LOGIN});
   await c.query('SET LOCAL ROLE faregas_app_user');
   const {rows:[tls]}=await c.query('SELECT (SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) tls');
   assert.equal(tls.tls,null);
   assert.equal(await verifyTargetIdentity(c,{apply:true,login:LOGIN,role:APP},pid),pid);
   await assert.rejects(verifyTargetIdentity(c,{apply:true,login:LOGIN,role:APP},pid+'0'),{diagnostic:'VERIFICAR_SESION:MISMA_SESION'});
  }finally{await c.end();}
  assert.equal(await status(),null);
  await noData();
 });
 await t.test('run revierte filas, secuencia y consumo ante un fallo de FK al confirmar',async()=>{
  const backup=fs.mkdtempSync(path.join(scratch,'rollback-'));
  await assert.rejects(run('importar',applyArgs(backup),()=>open(LOGIN)),{code:'23503'});
  assert.equal(fs.existsSync(path.join(backup,'SHA256SUMS.txt')),true);
  assert.equal(await status(),null);
  await noData();
 });
 await t.test('run confirma solo usuarios elegibles, avanza la secuencia y rechaza reuso',async()=>{
  await admin.query('INSERT INTO public.fg_guard VALUES(5)');
  const backup=fs.mkdtempSync(path.join(scratch,'commit-'));
  const result=await run('importar',applyArgs(backup),()=>open(LOGIN));
  assert.equal(result.modo,'aplicado');
  assert.equal(result.plan_sha256,hash);
  assert.deepEqual(result.insertados,{fg_usuario:1,fg_probe:1});
  assert.deepEqual((await admin.query('SELECT username FROM public.fg_usuario')).rows,[{username:'qa_activo'}]);
  assert.deepEqual((await admin.query('SELECT last_value::text ultimo,is_called usada FROM public.fg_probe_id_seq')).rows[0],{ultimo:'42',usada:false});
  assert.ok(await status());
  assert.deepEqual((await admin.query('SELECT * FROM faregas_migracion_once.autorizacion')).rows,legacy);
  assert.deepEqual((await admin.query('SELECT nrodocumentoidentidad FROM public.persona')).rows,[{nrodocumentoidentidad:'QA001'}]);
  await assert.rejects(run('importar',preflight(),()=>open(LOGIN)),{alias:'AUTORIZACION_DE_SECUENCIAS_NO_VIGENTE',diagnostic:'CONSUMIDA'});
  await admin.query('ALTER ROLE faregas_migracion_once NOLOGIN');
  await assert.rejects(ownerSql(prepare(plan,hash,prev,other)),/autorización activa o consumida/);
 });
});

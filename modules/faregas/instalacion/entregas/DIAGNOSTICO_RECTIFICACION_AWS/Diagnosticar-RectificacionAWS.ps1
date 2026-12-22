#requires -Version 5.1
[CmdletBinding()]
param([ValidatePattern('^[0-9a-fA-F-]{36}$')][string]$Referencia,[string]$CaPostgres)
$ErrorActionPreference='Stop'
$root='C:\FAREGAS'
$back=Join-Path $root 'BACKEND'
$config=Join-Path $root 'CONFIG'
$front=Join-Path $root 'FRONTEND'
$logs=Join-Path $root 'LOGS'
$report=[ordered]@{UTC=[DateTime]::UtcNow.ToString('o'); Pendientes=@(); ErroresV2=@(); ErroresPdfNormal=@()}
function Dentro([string]$file) {
    $cur=[IO.Path]::GetFullPath($file)
    if ($cur -ine $root -and !$cur.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase)) { return $false }
    while ($cur) {
        $it=Get-Item -LiteralPath $cur -Force -ErrorAction SilentlyContinue
        if($it -and ($it.Attributes -band [IO.FileAttributes]::ReparsePoint)){ return $false }
        if($cur -ieq $root){ return $true }
        $cur=[IO.Path]::GetDirectoryName($cur)
    }
    return $false
}
function Campo($bloque,$nombre) {
    $m=[regex]::Match($bloque,('\b'+$nombre+'\s*:\s*''([^''\r\n]*)'''))
    if($m.Success){$m.Groups[1].Value}
}
function Enum-Seguro($valor) { if($valor -match '^[A-Za-z0-9_]{1,80}$'){ $valor } }
$p=$null
try {
    $ids=@(Get-CimInstance -Namespace 'root/StandardCimv2' -ClassName MSFT_NetTCPConnection -Filter 'LocalPort = 3001 AND State = 2' | Select-Object -ExpandProperty OwningProcess -Unique)
    if($ids.Count -eq 1){$p=Get-CimInstance Win32_Process -Filter "ProcessId = $($ids[0])"}
    if($p -and $p.Name -ine 'node.exe'){$p=$null}
    if($p){
        $o=Invoke-CimMethod -InputObject $p -MethodName GetOwner
        $report.Proceso=[ordered]@{pid=$p.ProcessId; version=(Get-Item -LiteralPath $p.ExecutablePath).VersionInfo.FileVersion;
          cuenta=$o.Domain+'\'+$o.User; backend_visible=($p.CommandLine -match '(?i)C:\\FAREGAS\\BACKEND(?:\\|["\s])')}
    }
} catch {$report.Pendientes+='Identidad completa del proceso 3001.'}
$report.Huellas=@(foreach($r in @(
    'modules/faregas/controllers/faregas-rectificaciones.controller.js',
    'modules/faregas/services/faregas-rectificaciones.service.js',
    'modules/faregas/services/faregas-rectificacion-pdf.service.js',
    'modules/faregas/services/faregas-certificado-pdf.service.js',
    'modules/faregas/services/faregas-pdf-generator.service.js')){
    $f=Join-Path $back $r
    [ordered]@{ruta=$r;sha256=if((Dentro $f) -and (Test-Path -LiteralPath $f -PathType Leaf)){(Get-FileHash -LiteralPath $f).Hash}}
})
if((Dentro $logs) -and (Test-Path -LiteralPath $logs -PathType Container)){
    $q=New-Object 'System.Collections.Generic.Queue[string]'
    $q.Enqueue($logs)
    $files=New-Object 'System.Collections.Generic.List[object]'
    while($q.Count){ foreach($i in Get-ChildItem -LiteralPath ($q.Dequeue()) -ErrorAction SilentlyContinue){
        if($i.Attributes -band [IO.FileAttributes]::ReparsePoint){continue}
        if($i.PSIsContainer){$q.Enqueue($i.FullName)}elseif($i.Extension -in '.log','.err','.out','.txt','.jsonl'){$files.Add($i)}
    }}
    foreach($f in ($files | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 16)){
        $lineas=@(Get-Content -LiteralPath $f.FullName -Tail 12000 -ErrorAction SilentlyContinue)
        for($i=0;$i -lt $lineas.Count;$i++){
            if($lineas[$i] -match '\[FAREGAS RECTIFICACION DIRECTA\]'){
                $end=[Math]::Min($i+27,$lineas.Count-1)
                for($j=$i+1;$j -le $end;$j++){if($lineas[$j] -match '^\s*}\s*$'){$end=$j;break}}
                $b=$lineas[$i..$end] -join [Environment]::NewLine
                $ref=Campo $b 'referencia'
                if($Referencia -and $ref -ine $Referencia){continue}
                $msg=Campo $b 'mensaje'
                if($msg){$msg=$msg -replace '(?i)(?:https?|postgres(?:ql)?|file)://\S+','[url]' -replace '(?i)\b(?:secret|password|token|authorization)\s*[:=]\s*\S+','[redactado]' -replace '(?i)\b[A-Z]:[\\/].*','[ruta]'}
                $report.ErroresV2 += [ordered]@{archivo=$f.Name; ultima_escritura=$f.LastWriteTimeUtc.ToString('o'); linea_relativa=$i; referencia=if($ref -match '^[0-9a-f-]{36}$'){$ref};
                    etapa=(Enum-Seguro (Campo $b 'etapa')); operacion=(Enum-Seguro (Campo $b 'operacionPdf'));
                    tipo=(Enum-Seguro (Campo $b 'tipoPdf')); codigo=(Enum-Seguro (Campo $b 'codigo'));
                    motivo=if($msg){$msg.Substring(0,[Math]::Min(220,$msg.Length))};
                    stack=@([regex]::Matches($b,'[\w.-]+\.(?:js|mjs|cjs):\d+:\d+') | ForEach-Object Value | Select-Object -Unique -First 8);
                    commit_incierto=($b -match 'commitIncierto:\s*true')}
            } elseif($lineas[$i] -match '\[FAREGAS_CERTIFICADO_PDF\]'){
                $report.ErroresPdfNormal += [ordered]@{archivo=$f.Name; indicador=([regex]::Match($lineas[$i], 'MOTOR_PDF_NO_DISPONIBLE|ERROR_GENERACION_PDF|EACCES|EPERM|ENOENT|ENOSPC')).Value}
            }
        }
    }
}
$report.ErroresV2=@($report.ErroresV2 | Sort-Object ultima_escritura,linea_relativa -Descending | Select-Object -First 20)
$report.ErroresPdfNormal=@($report.ErroresPdfNormal | Select-Object -Last 12)
if(!$report.ErroresV2.Count){$report.Pendientes+='No se encontro la excepcion V2 en el alcance de C:\FAREGAS\LOGS. Revisar el destino de stderr del lanzador FAREGAS.'}
$report.BinariosEstandar=@(foreach($f in @(
    'C:\Program Files\Google\Chrome\Application\chrome.exe',
    'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe',
    'C:\Program Files\Microsoft\Edge\Application\msedge.exe',
    'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe')){
    $it=Get-Item -LiteralPath $f -ErrorAction SilentlyContinue
    [ordered]@{ ruta=$f; existe=[bool]$it; version=if($it){$it.VersionInfo.FileVersion}}
})

$report.Plantillas=@(foreach($n in 'gnv-anual','gnv-inicial','glp-anual','glp-inicial','conformidad'){
    $template=Join-Path $back ("modules\faregas\templates\"+$n+'.template.js')
    [ordered]@{ nombre=$n; sha256=if((Dentro $template) -and (Test-Path -LiteralPath $template -PathType Leaf)){(Get-FileHash -LiteralPath $template).Hash} }
})
$report.Fuentes=@(foreach($n in 'arial.ttf','trebuc.ttf','times.ttf'){
    [ordered]@{ nombre=$n; presente=(Test-Path -LiteralPath (Join-Path $env:WINDIR ('Fonts\'+$n)) -PathType Leaf) }
})
$launch=Join-Path $root 'INSTALL\iniciar-faregas.ps1'
if((Dentro $launch) -and (Test-Path -LiteralPath $launch -PathType Leaf)){
    $t=Get-Content -Raw -LiteralPath $launch
    $report.Lanzador=[ordered]@{ menciona_prevalidacion=($t -match '(?i)prevalidacion\.env');
      ajusta_navegador=($t -match '(?i)CHROME_BIN|PUPPETEER_EXECUTABLE_PATH');
      ajusta_temporales=($t -match '(?i)\$env:(TEMP|TMP)\b');
      ajusta_destino=($t -match '(?i)FAREGAS_RECTIFICACION_PDF_PATH') }
}
$idx=Join-Path $front 'index.html'
if((Dentro $idx) -and (Test-Path -LiteralPath $idx -PathType Leaf)){
    $h=(Get-FileHash -LiteralPath $idx).Hash
    $report.Frontend=[ordered]@{ indice_disco=$h; frontend_hotfix_v1=($h -eq 'C5ABFDFE17D1730B5C898E74E23407FA886A21E4F46185BFBD29E8F95C938712') }
    try {
        $r=Invoke-WebRequest -Uri 'https://faregas.farenet.net/' -UseBasicParsing -MaximumRedirection 0 -TimeoutSec 6
        $hash=[Security.Cryptography.SHA256]::Create()
        try{$r.RawContentStream.Position=0;$pub=[BitConverter]::ToString($hash.ComputeHash($r.RawContentStream)).Replace('-','')}finally{$hash.Dispose()}
        $report.Frontend.indice_https=$pub
        $report.Frontend.https_igual_disco=($h -eq $pub)
    } catch {$report.Pendientes+='Indice activo HTTPS no comprobado.'}
}
if(!$CaPostgres -and (Dentro $config) -and (Test-Path -LiteralPath $config -PathType Container)){
    $cas=@(Get-ChildItem -LiteralPath $config -Filter '*.pem' -File | Where-Object {$_.Name -match '^(global-bundle|us-west-2-bundle|rds-combined-ca-bundle)\.pem$' -and (Dentro $_.FullName)})
    if($cas.Count -eq 1){$CaPostgres=$cas[0].FullName}
}
if(!$CaPostgres){$report.Pendientes+='CA RDS no identificada: usar -CaPostgres con la CA ya aprobada para incluir el historial PostgreSQL.'}
$perfil=Join-Path $config 'prevalidacion.env'
if($p -and (Dentro $perfil) -and (Test-Path -LiteralPath $perfil -PathType Leaf) -and (Dentro (Join-Path $back 'package.json'))){
    $js=@'
const fs=require('node:fs'),p=require('node:path'),os=require('node:os'),{createRequire}=require('node:module'),{isIP}=require('node:net');
const [root,ca]=process.argv.slice(2);
const dir=p.join(root,'BACKEND'),local=createRequire(p.join(dir,'package.json')),out={};
const errorCode=e=>/^[A-Z0-9_]{2,40}$/.test(e?.code||'')?e.code:'SIN_CODIGO';
function safe(file){
 const base=p.resolve(root), candidate=p.resolve(file);
 if(!candidate.toLowerCase().startsWith(base.toLowerCase()+p.sep)) return false;
 for(let it=candidate;it.toLowerCase()!==base.toLowerCase();it=p.dirname(it)){
  if(fs.existsSync(it)&&fs.lstatSync(it).isSymbolicLink())return false;
 }
 return !fs.lstatSync(base).isSymbolicLink();
}
function pdf(link){
 if(!link)return 'SIN_ENLACE';
 const file=p.resolve(dir,link);
 if(!safe(file))return 'FUERA_DE_FAREGAS';
 let fd;
 try{
  if(!fs.statSync(file).isFile())return 'NO_ES_ARCHIVO';
  fd=fs.openSync(file,'r');const b=Buffer.alloc(5);fs.readSync(fd,b);
  return b.toString('ascii')==='%PDF-'?'PDF_VALIDO_CABECERA':'PDF_INVALIDO';
 }catch(e){return errorCode(e);}finally{if(fd!==undefined)fs.closeSync(fd);}
}
(async()=>{
 const env=local('dotenv').parse(fs.readFileSync(p.join(root,'CONFIG','prevalidacion.env')));
 const target=p.resolve(dir,env.FAREGAS_RECTIFICACION_PDF_PATH?.trim()||'uploads/faregas/certificados-versiones');
 const estado=f=>safe(f)&&fs.existsSync(f)?(fs.statSync(f).isDirectory()?'DIRECTORIO':'NO_ES_DIRECTORIO'):'NO_VISIBLE_O_FUERA_DE_ALCANCE';
 out.destino={ruta_relativa:safe(target)?p.relative(root,target):null,raiz:estado(target),id13:estado(p.join(target,'13')),id14:estado(p.join(target,'14')),temp_operador_visible:fs.existsSync(os.tmpdir())};
 out.motor={chrome_en_perfil:!!env.CHROME_BIN,puppeteer_en_perfil:!!env.PUPPETEER_EXECUTABLE_PATH};
 for(const n of ['puppeteer','puppeteer-core','@sparticuz/chromium']){
  try{out.motor[n]=!!local.resolve(n);}catch{out.motor[n]=false;}
 }
 for(const k of ['CHROME_BIN','PUPPETEER_EXECUTABLE_PATH'])if(env[k])process.env[k]=env[k];
 const moduleFile=p.join(dir,'modules/faregas/services/faregas-pdf-generator.service.js');
 if(safe(moduleFile) && fs.existsSync(moduleFile) && require('node:crypto').createHash('sha256').update(fs.readFileSync(moduleFile)).digest('hex').toUpperCase()==='8FB93F62C927FD71FDD78460714553487B9DA60D076D711CD2836DE3672EF74B'){
  try{out.motor.detectado_desde_sesion_diagnostica=!!require(moduleFile).detectarNavegador();}catch(e){out.motor.detector=errorCode(e);}
 }
 if(!ca)return;
 if(env.DB_NAME!=='inspeccion'||env.DB_USER!=='faregas_app_user'||!env.DB_PASSWORD||
  !/^[a-z0-9.-]+$/i.test(env.DB_HOST||'')||!env.DB_HOST.includes('.')||isIP(env.DB_HOST)||
  !Number.isInteger(Number(env.DB_PORT))||Number(env.DB_PORT)<1||Number(env.DB_PORT)>65535){
  out.postgres={estado:'PERFIL_NO_VERIFICADO'};return;
 }
 const {Client}=local('pg');
 const db=new Client({host:env.DB_HOST,port:Number(env.DB_PORT),database:env.DB_NAME,user:env.DB_USER,password:env.DB_PASSWORD,
  ssl:{ca:fs.readFileSync(ca),rejectUnauthorized:true},application_name:'faregas_rect_diag_lectura',connectionTimeoutMillis:5000,
  options:'-c default_transaction_read_only=on -c statement_timeout=6500 -c lock_timeout=2000'});
 try{
  await db.connect();await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const {rows:[ctx]}=await db.query("SELECT current_database() base,current_user rol,current_setting('server_version') version,current_setting('transaction_read_only') lectura,(SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) tls");
  if(ctx.base!=='inspeccion'||ctx.rol!=='faregas_app_user'||ctx.lectura!=='on'||!ctx.tls){out.postgres={estado:'CONTEXTO_RECHAZADO'};return;}
  out.postgres={estado:'SOLO_LECTURA_OK',...ctx,certificados:[]};
  for(const [id,dg] of [[13,'DG-41-000514'],[14,'DG-22-000515']]){
   const sql=[
    'SELECT c.id,c.numero_certificado,c.estado,c.tipo_certificado_clave,c.fecha_emision::text,c.fecha_modificacion,ve.numero_ruedas,',
    'coalesce(g.vigencia_hasta,n.vigencia_hasta)::text vigencia,',
    '(SELECT count(*) FROM public.fg_certificado_glp_componente x WHERE x.certificado_id=c.id)+(SELECT count(*) FROM public.fg_certificado_gnv_componente x WHERE x.certificado_id=c.id) AS componentes,',
    '(SELECT count(*) FROM public.fg_facturacion f WHERE f.certificado_id=c.id) comprobantes,',
    '(SELECT count(*) FROM public.fg_pago pa JOIN public.fg_orden_pago op ON op.id=pa.orden_pago_id WHERE op.certificado_id=c.id) pagos,',
    "(SELECT count(*) FROM public.fg_auditoria_acceso a WHERE a.certificado_id=c.id AND a.evento='RECTIFICACION_DIRECTA_EJECUTADA') auditorias,",
    "(SELECT count(*) FROM public.fg_solicitud_operacion s WHERE s.certificado_id=c.id AND s.tipo_operacion='RECTIFICAR_CERTIFICADO') solicitudes",
    'FROM public.fg_certificado c LEFT JOIN public.fg_certificado_vehiculo ve ON ve.certificado_id=c.id',
    'LEFT JOIN public.fg_certificado_glp g ON g.certificado_id=c.id LEFT JOIN public.fg_certificado_gnv n ON n.certificado_id=c.id',
    'WHERE c.id=$1 AND c.numero_certificado=$2'].join(' ');
   const {rows:[c]}=await db.query(sql,[id,dg]);
   if(!c){out.postgres.certificados.push({id,dg,estado:'NO_VISIBLE_O_NO_COINCIDE'});continue;}
   const {rows:v}=await db.query("SELECT numero_version,estado_version,es_vigente,fecha_emision_original::text,fecha_aplicacion_oficial,enlace_pdf_original,enlace_pdf_version,snapshot_datos#>>'{vehiculo,numero_ruedas}' ruedas_snapshot FROM public.fg_certificado_version WHERE certificado_id=$1 ORDER BY numero_version",[id]);
   out.postgres.certificados.push({...c,vigentes:v.filter(x=>x.es_vigente).length,originales:v.filter(x=>x.numero_version===1).length,
     versiones:v.map(({enlace_pdf_original,enlace_pdf_version,...x})=>({...x,pdf_original:pdf(enlace_pdf_original),pdf_version:pdf(enlace_pdf_version)}))});
  }
 }catch(e){out.postgres={...out.postgres,estado:'CONSULTA_INCOMPLETA',codigo:errorCode(e)};}
 finally{await db.query('ROLLBACK').catch(()=>{});await db.end().catch(()=>{});}
})().catch(e=>{out.error=errorCode(e);}).finally(()=>console.log(JSON.stringify(out)));
'@
    try {
        $argsNode=@('-', $root)
        if($CaPostgres){ $argsNode+=(Resolve-Path -LiteralPath $CaPostgres -ErrorAction Stop).ProviderPath }
        $text=$js | & $p.ExecutablePath @argsNode 2>$null
        if($LASTEXITCODE -or !$text){throw 'SONDA_INCOMPLETA'}
        $report.Runtime=$text | ConvertFrom-Json
    }catch{$report.Pendientes+='Inspeccion Node o PostgreSQL incompleta: verificar perfil y CA autorizados.'}
}else{$report.Pendientes+='Inspeccion Node no ejecutada: proceso, perfil o ruta del backend no verificados.'}
$report.Pendientes+='Deteccion y temporal corresponden a la sesion de diagnostico. No se inicio Chrome ni se probo escritura.'
$report | ConvertTo-Json -Depth 12

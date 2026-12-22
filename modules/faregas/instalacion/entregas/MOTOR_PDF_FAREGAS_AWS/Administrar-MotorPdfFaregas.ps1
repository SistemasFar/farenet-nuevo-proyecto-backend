#requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Preparar','Iniciar')][string]$Accion,
    [string]$Autorizacion
)
$ErrorActionPreference='Stop'
Set-StrictMode -Version 2.0
$root='C:\FAREGAS'
$backend=Join-Path $root 'BACKEND'
$launcher=Join-Path $root 'INSTALL\iniciar-faregas.ps1'
$package=Join-Path $root 'INSTALL\MOTOR_PDF_FAREGAS_AWS'
$chrome=Join-Path $package 'chrome-win64\chrome.exe'
$sonda=Join-Path $package 'Probar-PdfFaregas.cjs'
$manifest=Join-Path $package 'SHA256SUMS.txt'
$estado=Join-Path $package 'prevalidacion-motor.json'
$shaManifest='C3B77656C3E02E2283431F310F41B6B6177FB621703519CE972A8DFB14F3A90D'
$archivosBackend=[ordered]@{
    'modules/faregas/controllers/faregas-rectificaciones.controller.js'='0EB59C721F46AC3A374C313F3D1D29E6982E1826FECFA2C5E4BFDBB496ABECF3'
    'modules/faregas/services/faregas-rectificaciones.service.js'='39A4A73979CB4ADB992B5BF58D4B28FC7BF6D5495811803346051A265A032583'
    'modules/faregas/services/faregas-rectificacion-pdf.service.js'='41A86DDC213666AE65138CB16AA5FE464C380762EC32CAE67977BCFF356D6CD0'
    'modules/faregas/services/faregas-certificado-pdf.service.js'='0A9BAB82AD6871B067A7825ACDC5E88E937CF9941A47742BD6582B84D834B5AD'
    'modules/faregas/services/faregas-pdf-generator.service.js'='8FB93F62C927FD71FDD78460714553487B9DA60D076D711CD2836DE3672EF74B'
}
function Asegurar-Ruta([string]$file) {
    $full=[IO.Path]::GetFullPath($file)
    if (!$full.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'RUTA_FUERA_DE_FAREGAS' }
    $actual=$full
    while ($true) {
        $item=Get-Item -LiteralPath $actual -Force
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "RUTA_REPARSE: $actual" }
        if ($actual -ieq $root) { break }
        $actual=[IO.Path]::GetDirectoryName($actual)
    }
    return $full
}
function Huella([string]$file) { (Get-FileHash -LiteralPath (Asegurar-Ruta $file) -Algorithm SHA256).Hash }
function Procesos-3001 {
    @(Get-CimInstance -Namespace 'root/StandardCimv2' -ClassName MSFT_NetTCPConnection -Filter 'LocalPort = 3001 AND State = 2' |
        Select-Object -ExpandProperty OwningProcess -Unique)
}
if ([IO.Path]::GetFullPath($PSScriptRoot) -ine $package) { throw "EXTRAER_EN $package" }
if ((Huella $manifest) -cne $shaManifest) { throw 'MANIFIESTO_INVALIDO' }
foreach ($line in Get-Content -LiteralPath $manifest) {
    if ($line -cnotmatch '^([A-F0-9]{64})  ([a-zA-Z0-9_.+/ -]+)$') { throw 'ENTRADA_MANIFIESTO_INVALIDA' }
    $sha=$Matches[1]; $rel=$Matches[2]
    if ($rel.Split('/') -contains '..' -or $rel.StartsWith('/')) { throw 'RUTA_MANIFIESTO_INVALIDA' }
    if ((Huella (Join-Path $package $rel)) -cne $sha) { throw "CONTENIDO_MODIFICADO: $rel" }
}
foreach ($r in $archivosBackend.Keys) {
    if ((Huella (Join-Path $backend $r)) -cne $archivosBackend[$r]) { throw "BACKEND_V2_NO_RECONOCIDO: $r" }
}
$shaLauncher=Huella $launcher
$launcherTexto=Get-Content -LiteralPath $launcher -Raw
if ($launcherTexto -match '(?im)^[^#\r\n]*(?:-UseNewEnvironment\b|\bStart-ScheduledTask\b|\bStart-Service\b|\bschtasks(?:\.exe)?\b)') {
    throw 'LANZADOR_NO_HEREDA_ENTORNO: revisar el arranque exclusivo de FAREGAS'
}
$build=[int](Get-CimInstance Win32_OperatingSystem).BuildNumber
if ($build -lt 14393) { throw 'WINDOWS_ANTERIOR_A_SERVER_2016' }
$identidad=[Security.Principal.WindowsIdentity]::GetCurrent()
$owners=@(Procesos-3001)
if ($Accion -eq 'Preparar') {
    if ($owners.Count -ne 1) { throw 'PROCESO_FAREGAS_NO_IDENTIFICADO' }
    $p=Get-CimInstance Win32_Process -Filter "ProcessId = $($owners[0])"
    if ($p.Name -ine 'node.exe' -or $p.CommandLine -notmatch '(?i)C:\\FAREGAS\\BACKEND\\') {
        throw 'PUERTO_3001_NO_VINCULADO_A_NODE_FAREGAS'
    }
    $owner=Invoke-CimMethod -InputObject $p -MethodName GetOwnerSid
    if ($owner.ReturnValue -ne 0 -or $owner.Sid -cne $identidad.User.Value) { throw 'EJECUTAR_CON_LA_MISMA_CUENTA_WINDOWS_DE_FAREGAS' }
    $raizPdf=Join-Path $backend 'uploads\faregas\certificados-versiones'
    [void](Asegurar-Ruta $raizPdf)
    $perfil=Join-Path $root 'CONFIG\prevalidacion.env'
    $perfilHash=Huella $perfil
    if(Select-String -LiteralPath $perfil -Pattern '^\s*(?:export\s+)?(?:CHROME_BIN|PUPPETEER_EXECUTABLE_PATH|FAREGAS_RECTIFICACION_PDF_PATH)\s*=' -Quiet){
        throw 'PERFIL_CAMBIO_DESDE_DIAGNOSTICO: verificar ajustes existentes antes de activar'
    }
    & $p.ExecutablePath $sonda $backend $chrome
    if ($LASTEXITCODE -ne 0) { throw 'SONDA_PDF_FALLO. MANTENER_NODE_ACTIVO' }
    if (Test-Path -LiteralPath $estado) { [void](Asegurar-Ruta $estado) }
    [IO.File]::WriteAllText($estado,([ordered]@{
        pid=$p.ProcessId; creacion=$p.CreationDate.ToUniversalTime().ToString('o');
        node=$p.ExecutablePath; nodeSha=(Get-FileHash -LiteralPath $p.ExecutablePath).Hash;
        cuenta=$identidad.User.Value; launcherSha=$shaLauncher; perfilSha=$perfilHash;
        fechaUtc=[DateTime]::UtcNow.ToString('o')
    } | ConvertTo-Json))
    Write-Output "PREVALIDACION_MOTOR_PDF_APROBADA PID=$($p.ProcessId)"
    return
}
if ($Autorizacion -cne 'AUTORIZO_INICIO_FAREGAS_PDF') { throw 'FALTA_AUTORIZACION_DE_INICIO' }
if ($owners.Count) { throw 'PUERTO_3001_ACTIVO: detener solamente FAREGAS con autorizacion' }
$pre=Get-Content -LiteralPath (Asegurar-Ruta $estado) -Raw | ConvertFrom-Json
if ($pre.cuenta -cne $identidad.User.Value -or $pre.launcherSha -cne $shaLauncher -or
    $pre.perfilSha -cne (Huella (Join-Path $root 'CONFIG\prevalidacion.env')) -or
    $pre.nodeSha -cne (Get-FileHash -LiteralPath $pre.node).Hash) {
    throw 'CAMBIO_DESDE_PREVALIDACION'
}
$anterior=[Environment]::GetEnvironmentVariable('CHROME_BIN','Process')
$sandbox=[Environment]::GetEnvironmentVariable('FAREGAS_CHROME_NO_SANDBOX','Process')
try {
    $env:CHROME_BIN=$chrome
    $env:FAREGAS_CHROME_NO_SANDBOX='false'
    & $launcher
} finally {
    if ($null -eq $anterior) { Remove-Item Env:\CHROME_BIN -ErrorAction SilentlyContinue }
    else { $env:CHROME_BIN=$anterior }
    if ($null -eq $sandbox) { Remove-Item Env:\FAREGAS_CHROME_NO_SANDBOX -ErrorAction SilentlyContinue }
    else { $env:FAREGAS_CHROME_NO_SANDBOX=$sandbox }
}

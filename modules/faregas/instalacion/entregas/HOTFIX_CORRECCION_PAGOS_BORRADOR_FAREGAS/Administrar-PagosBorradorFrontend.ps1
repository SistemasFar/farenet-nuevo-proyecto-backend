#requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Prevalidar','Instalar','Verificar','Revertir')][string]$Accion,
    [ValidatePattern('^[a-zA-Z0-9_-]{1,50}$')][string]$Id,
    [string]$Autorizacion
)
Set-StrictMode -Version 2.0
$ErrorActionPreference='Stop'
$root='C:\FAREGAS\FRONTEND'
$backend='C:\FAREGAS\BACKEND'
$backups='C:\FAREGAS\INSTALL\PAGOS_BORRADOR_FRONTEND_RESPALDOS'
$manifest=Join-Path $PSScriptRoot 'MANIFIESTO_FRONTEND_PAGOS.json'
$expectedManifest='5BB0F374C077AF9C753BF937C21164CA367F3336D53B488B08A8372E7E4A8E07'
$payload=Join-Path $PSScriptRoot 'FRONTEND'
function Ruta-Verificada([string]$Ruta,[switch]$Archivo) {
    $absolute = [IO.Path]::GetFullPath($Ruta)
    $unidad = [IO.Path]::GetPathRoot($absolute)
    if ($unidad -notmatch '^[A-Za-z]:\\$') { throw 'SOLO_VOLUMEN_LOCAL' }
    $actual = $unidad
    foreach ($p in ($absolute.Substring($unidad.Length) -split '\\')) {
        if (!$p) { continue }
        $actual = Join-Path $actual $p
        $obj = Get-Item -LiteralPath $actual -Force -ErrorAction Stop
        if ($obj.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "PUNTO_DE_REANALISIS: $actual" }
    }
    if ($Archivo -and !(Test-Path -LiteralPath $absolute -PathType Leaf)) { throw "ARCHIVO_NO_VERIFICADO: $absolute" }
    return $absolute
}
function Huella([string]$Ruta) {
    return (Get-FileHash -LiteralPath (Ruta-Verificada $Ruta -Archivo) -Algorithm SHA256).Hash
}

if ((Huella $manifest) -cne $expectedManifest) { throw 'MANIFIESTO_NO_RECONOCIDO' }
$m=Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json
$base=Join-Path $root ('assets\'+$m.baseNamespace)
$nuevo=Join-Path $root ('assets\'+$m.nextNamespace)
$index=Join-Path $root 'index.html'
$destIndex=Join-Path $payload 'index.html'
function Verificar-Activos($folder,[bool]$actualizados) {
    [void](Ruta-Verificada $folder)
    foreach($asset in $m.activos) {
        $hash = if($actualizados -and $asset.nuevo){$asset.nuevo}else{$asset.base}
        if ((Huella (Join-Path $folder $asset.ruta)) -cne $hash) { throw "HUELLA_ASSET_INESPERADA: $($asset.ruta)" }
    }
}
function Publicar-Index([string]$Fuente,[string]$Antes,[string]$Despues) {
    $tmp=Join-Path $root ('.pagos-borrador-'+[guid]::NewGuid().ToString('N')+'.tmp')
    try {
        [IO.File]::Copy((Ruta-Verificada $Fuente -Archivo),$tmp,$false)
        if ((Huella $tmp) -cne $Despues -or (Huella $index) -cne $Antes) { throw 'INDICE_CAMBIO_DURANTE_LA_OPERACION' }
        [IO.File]::Replace($tmp,$index,[NullString]::Value)
        if ((Huella $index) -cne $Despues) { throw 'INDICE_NO_VERIFICADO' }
    } finally {
        if (Test-Path -LiteralPath $tmp -PathType Leaf) { Remove-Item -LiteralPath $tmp -Force }
    }
}
if ($Accion -eq 'Verificar') {
    if ((Huella $index) -cne $m.newIndex) { throw 'INDICE_ACTUALIZADO_NO_RECONOCIDO' }
    Verificar-Activos $nuevo $true
    Write-Output 'FRONTEND_PAGOS_BORRADOR_VERIFICADO'
    return
}
Verificar-Activos $base $false
if ($Accion -ne 'Revertir') {
    if ((Huella $index) -cne $m.baseIndex -or (Huella $destIndex) -cne $m.newIndex) { throw 'INDICE_BASE_O_PAQUETE_NO_RECONOCIDO' }
    foreach($asset in $m.activos) {
        if ($asset.nuevo -and (Huella (Join-Path $payload $asset.ruta)) -cne $asset.nuevo) { throw "PAQUETE_MODIFICADO: $($asset.ruta)" }
    }
    if ((Huella (Join-Path $backend 'modules\faregas\routes\faregas-certificados.routes.js')) -cne 'B9382BB07D394AF34D6E21977467485AADF87C74C984178772F9FE2528504C9A' -or
        (Huella (Join-Path $backend 'modules\faregas\services\faregas-pagos.service.js')) -cne '8E100F59395A2F8B5D67DA608D5D7C229CEE74B6440358C1157DB9669CFC1EAB') {
        throw 'BACKEND_PAGOS_BORRADOR_NO_INSTALADO'
    }
}
if ($Accion -eq 'Prevalidar') {
    Write-Output 'PREVALIDACION_FRONTEND_APROBADA'
    return
}
if (!$Id -or $Autorizacion -cne 'AUTORIZO_PAGOS_BORRADOR') { throw 'IDENTIFICACION_O_AUTORIZACION_FALTANTE' }
[void](Ruta-Verificada ([IO.Path]::GetDirectoryName($backups)))
$bak=Join-Path $backups $Id
$bakIndex=Join-Path $bak 'index.html'
if ($Accion -eq 'Revertir') {
    Publicar-Index $bakIndex $m.newIndex $m.baseIndex
    Write-Output 'REVERSION_FRONTEND_APROBADA'
    return
}
if (Test-Path -LiteralPath $nuevo) { throw 'DIRECTORIO_NUEVO_EXISTENTE' }
if (Test-Path -LiteralPath $backups) { [void](Ruta-Verificada $backups) }
if (Test-Path -LiteralPath $bak) { throw 'ID_DE_RESPALDO_REPETIDO' }
$publicados=@(Get-ChildItem -LiteralPath $base -Force)
if (!$publicados.Count -or @($publicados | Where-Object {$_.PSIsContainer -or ($_.Attributes -band [IO.FileAttributes]::ReparsePoint)}).Count) {
    throw 'ESTRUCTURA_NAMESPACE_NO_ES_PLANA'
}
[void][IO.Directory]::CreateDirectory($nuevo)
[void](Ruta-Verificada $nuevo)
[void][IO.Directory]::CreateDirectory($bak)
[void](Ruta-Verificada $bak)
[IO.File]::Copy((Ruta-Verificada $index -Archivo),$bakIndex,$false)
if ((Huella $bakIndex) -cne $m.baseIndex) { throw 'RESPALDO_DEL_INDICE_NO_VERIFICADO' }
foreach($f in $publicados) {
    if ($f.Name -notmatch '^[A-Za-z0-9_.+-]+$') { throw 'ARCHIVO_ESTATICO_NO_RECONOCIDO' }
    $cambio=$m.activos | Where-Object {$_.ruta -ceq $f.Name -and $_.nuevo}
    $source=if($cambio){Join-Path $payload $f.Name}else{$f.FullName}
    $dest=Join-Path $nuevo $f.Name
    $h=Huella $source
    [IO.File]::Copy((Ruta-Verificada $source -Archivo),$dest,$false)
    if ((Huella $dest) -cne $h) { throw "COPIA_ESTATICA_NO_VERIFICADA: $($f.Name)" }
}
Verificar-Activos $nuevo $true
Publicar-Index $destIndex $m.baseIndex $m.newIndex
Write-Output 'INSTALACION_FRONTEND_PAGOS_BORRADOR_APROBADA'

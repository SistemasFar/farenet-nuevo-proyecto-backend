#requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Prevalidar','Instalar','Verificar','Revertir')][string]$Accion,
    [ValidatePattern('^[a-zA-Z0-9_-]{1,50}$')][string]$Id,
    [string]$Autorizacion
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0
$root = 'C:\FAREGAS\FRONTEND'
$resguardos = 'C:\FAREGAS\INSTALL\RECTIFICACION_FRONTEND_RESPALDOS'
$shaManifiesto = 'F1866F5CB8FB844E7EB8D182E2F742196BA4CCD9590FF9951B07B446B4FB306C'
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

function Ruta-Relativa([string]$Base,[string]$Ruta) {
    if ($Ruta -cnotmatch '^(?:[A-Za-z0-9_.-]+/)*[A-Za-z0-9_.-]+$' -or ($Ruta.Split('/') -contains '..') -or ($Ruta.Split('/') -contains '.')) {
        throw "RUTA_NO_AUTORIZADA: $Ruta"
    }
    return Join-Path $Base $Ruta
}
function Comparar-Huellas($Grupo,[string]$Base) {
    foreach ($f in $Grupo) {
        $actual = Huella (Ruta-Relativa $Base $f.ruta)
        if ($actual -cne $f.sha256) { throw "VERSION_FRONTEND_NO_RECONOCIDA: $($f.ruta) $actual" }
    }
}
function Cambiar-Index([string]$Origen,[string]$Anterior,[string]$Nuevo) {
    $tmp = Join-Path $root ('.rectificacion-' + [guid]::NewGuid().ToString('N') + '.tmp')
    try {
        [IO.File]::Copy((Ruta-Verificada $Origen -Archivo),$tmp,$false)
        if ((Huella $tmp) -cne $Nuevo -or (Huella $index) -cne $Anterior) { throw 'INDICE_CAMBIO_DURANTE_OPERACION' }
        [IO.File]::Replace($tmp,$index,[NullString]::Value)
        if ((Huella $index) -cne $Nuevo) { throw 'INDICE_NO_VERIFICADO' }
    } finally {
        if (Test-Path -LiteralPath $tmp -PathType Leaf) { Remove-Item -LiteralPath $tmp -Force }
    }
}
$mp = Join-Path $PSScriptRoot 'MANIFIESTO_FRONTEND.json'
if ((Huella $mp) -cne $shaManifiesto) { throw 'MANIFIESTO_NO_RECONOCIDO' }
$m = Get-Content -LiteralPath $mp -Raw | ConvertFrom-Json
$paquete = Join-Path $PSScriptRoot 'FRONTEND'
[void](Ruta-Verificada $root)
$index = Ruta-Verificada (Join-Path $root 'index.html') -Archivo
if ($Accion -eq 'Verificar') {
    Comparar-Huellas $m.final $root
    Write-Output 'FRONTEND_RECTIFICACION_VERIFICADO'
    return
}
if ($Accion -ne 'Revertir') {
    Comparar-Huellas $m.base $root
    Comparar-Huellas $m.copiar $paquete
    [void](Ruta-Verificada (Join-Path $root 'assets'))
    foreach ($f in $m.copiar) {
        if ($f.ruta -eq 'index.html') { continue }
        if ($f.ruta -cnotmatch '^assets/[A-Za-z0-9_.-]+$') { throw 'ACTIVO_FUERA_DEL_ALCANCE' }
        $dst = Ruta-Relativa $root $f.ruta
        if (Test-Path -LiteralPath $dst) {
            if ((Huella $dst) -cne $f.sha256) { throw "COLISION_ASSET: $($f.ruta)" }
        }
    }
}
if ($Accion -eq 'Prevalidar') {
    Write-Output 'PREVALIDACION_FRONTEND_APROBADA'
    return
}
if (!$Id -or $Autorizacion -cne 'AUTORIZO_RECTIFICACION') { throw 'FALTA_ID_O_AUTORIZACION' }
[void](Ruta-Verificada ([IO.Path]::GetDirectoryName($resguardos)))
$bak = Join-Path $resguardos $Id
$bakIndex = Join-Path $bak 'index.html'
if ($Accion -eq 'Revertir') {
    Comparar-Huellas ($m.base | Where-Object ruta -ne 'index.html') $root
    if ((Huella $bakIndex) -cne $m.indiceBase) { throw 'RESPALDO_FRONTEND_NO_VERIFICADO' }
    Cambiar-Index $bakIndex $m.indiceActualizado $m.indiceBase
    Comparar-Huellas $m.base $root
    Write-Output 'REVERSION_FRONTEND_APROBADA'
    return
}
if (Test-Path -LiteralPath $resguardos) { [void](Ruta-Verificada $resguardos) }
if (Test-Path -LiteralPath $bak) { throw 'RESPALDO_ID_YA_EXISTE' }
[void][IO.Directory]::CreateDirectory($bak)
[void](Ruta-Verificada $bak)
[IO.File]::Copy($index,$bakIndex,$false)
if ((Huella $bakIndex) -cne $m.indiceBase) { throw 'RESPALDO_FRONTEND_NO_VERIFICADO' }
foreach ($f in $m.copiar) {
    if ($f.ruta -eq 'index.html') { continue }
    $dst = Ruta-Relativa $root $f.ruta
    if (!(Test-Path -LiteralPath $dst)) {
        [IO.File]::Copy((Ruta-Verificada (Ruta-Relativa $paquete $f.ruta) -Archivo),$dst,$false)
    }
    if ((Huella $dst) -cne $f.sha256) { throw "ASSET_NO_VERIFICADO: $($f.ruta)" }
}
Comparar-Huellas ($m.final | Where-Object ruta -ne 'index.html') $root
try {
    Cambiar-Index (Join-Path $paquete 'index.html') $m.indiceBase $m.indiceActualizado
    Comparar-Huellas $m.final $root
} catch {
    if ((Huella $index) -ceq $m.indiceActualizado) {
        Cambiar-Index $bakIndex $m.indiceActualizado $m.indiceBase
    }
    throw
}
Write-Output 'PUBLICACION_FRONTEND_APROBADA'

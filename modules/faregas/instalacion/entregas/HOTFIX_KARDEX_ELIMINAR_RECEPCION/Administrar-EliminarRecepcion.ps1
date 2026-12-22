#requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Prevalidar','Instalar','Verificar','Revertir')][string]$Accion,
    [ValidatePattern('^[a-zA-Z0-9_-]{1,50}$')][string]$Id,
    [string]$Autorizacion
)
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$back = 'C:\FAREGAS\BACKEND'
$front = 'C:\FAREGAS\FRONTEND'
$resguardos = 'C:\FAREGAS\INSTALL\ELIMINAR_RECEPCION_RESPALDOS'
$shaManifiesto = '3346B1E8818D6D2D9B4468ABE4B0C70A330576817FFC151259874CD88AC16D56'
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
function Huella([string]$Ruta) { return (Get-FileHash -LiteralPath (Ruta-Verificada $Ruta -Archivo) -Algorithm SHA256).Hash }
function Puerto-Detenido {
    $listeners = @(Get-CimInstance -Namespace 'root/StandardCimv2' -ClassName MSFT_NetTCPConnection -Filter 'LocalPort = 3001 AND State = 2' -ErrorAction Stop)
    if ($listeners.Count) { throw 'PUERTO_3001_ACTIVO: se requiere detener manualmente exclusivamente Node FAREGAS.' }
}
function Reemplazar([string]$Origen,[string]$Destino,[string]$Antes,[string]$Despues) {
    $tmp = Join-Path ([IO.Path]::GetDirectoryName($Destino)) ('.eliminar-' + [guid]::NewGuid().ToString('N') + '.tmp')
    try {
        [IO.File]::Copy((Ruta-Verificada $Origen -Archivo),$tmp,$false)
        if ((Huella $tmp) -cne $Despues -or (Huella $Destino) -cne $Antes) { throw "HUELLA_CAMBIO_DURANTE_OPERACION: $Destino" }
        [IO.File]::Replace($tmp,$Destino,[NullString]::Value)
        if ((Huella $Destino) -cne $Despues) { throw "REEMPLAZO_NO_VERIFICADO: $Destino" }
    } finally {
        if (Test-Path -LiteralPath $tmp -PathType Leaf) { Remove-Item -LiteralPath $tmp -Force }
    }
}
$manifiesto = Join-Path $PSScriptRoot 'MANIFIESTO.json'
if ((Huella $manifiesto) -cne $shaManifiesto) { throw 'MANIFIESTO_NO_RECONOCIDO' }
$m = Get-Content -LiteralPath $manifiesto -Raw | ConvertFrom-Json
$index = Join-Path $front 'index.html'
$base = Join-Path $front ('assets\' + $m.baseNamespace)
$nuevo = Join-Path $front ('assets\' + $m.nextNamespace)
$reemplazos = @(foreach ($f in $m.backend) { [pscustomobject]@{ nombre=$f.ruta; destino=(Join-Path $back $f.ruta); origen=(Join-Path $PSScriptRoot ('BACKEND\' + $f.ruta)); copia=('BACKEND\' + $f.ruta); base=$f.base; nuevo=$f.nuevo } }) +
    @([pscustomobject]@{ nombre='index.html'; destino=$index; origen=(Join-Path $PSScriptRoot 'FRONTEND\index.html'); copia='index.html'; base=$m.baseIndex; nuevo=$m.newIndex })
function Verificar-Activos([string]$Carpeta,[bool]$Nuevos) {
    [void](Ruta-Verificada $Carpeta)
    foreach ($a in $m.activos) {
        $esperada = if ($Nuevos -and $a.nuevo) { $a.nuevo } else { $a.base }
        if ((Huella (Join-Path $Carpeta $a.ruta)) -cne $esperada) { throw "ACTIVO_NO_RECONOCIDO: $($a.ruta)" }
    }
}
function Exigir([string]$Campo) {
    $malos = @($reemplazos | Where-Object { (Huella $_.destino) -cne $_.$Campo })
    foreach ($r in $malos) { Write-Host "NO_COINCIDE $($r.nombre) $(Huella $r.destino)" }
    if ($malos.Count) { throw "VERSION_INSTALADA_NO_RECONOCIDA ($($malos.Count) de $($reemplazos.Count)): no se modifico nada" }
}
# Deja cada archivo en la version del respaldo. Solo toca los que tienen la version nueva.
function Restaurar([string]$Carpeta) {
    foreach ($r in $reemplazos) {
        if ((Huella (Join-Path $Carpeta $r.copia)) -cne $r.base -or (Huella $r.destino) -cnotin @($r.base, $r.nuevo)) { throw "REVERSION_NO_SEGURA: $($r.nombre)" }
    }
    $orden = @($reemplazos); [array]::Reverse($orden)
    foreach ($r in $orden) {
        if ((Huella $r.destino) -cne $r.base) { Reemplazar (Join-Path $Carpeta $r.copia) $r.destino $r.nuevo $r.base }
    }
}

if ($Accion -eq 'Verificar') {
    Exigir 'nuevo'
    Verificar-Activos $nuevo $true
    Write-Output "ELIMINAR_RECEPCION_VERIFICADO $($reemplazos.Count)/$($reemplazos.Count)"
    return
}
if ($Accion -ne 'Revertir') {
    Exigir 'base'
    Verificar-Activos $base $false
    foreach ($r in $reemplazos) { if ((Huella $r.origen) -cne $r.nuevo) { throw "PAQUETE_MODIFICADO: $($r.nombre)" } }
    foreach ($a in $m.activos) {
        if ($a.nuevo -and (Huella (Join-Path $PSScriptRoot ('FRONTEND\' + $a.ruta))) -cne $a.nuevo) { throw "PAQUETE_MODIFICADO: $($a.ruta)" }
    }
    if ($Accion -eq 'Prevalidar') { Write-Output "PREVALIDACION_APROBADA $($reemplazos.Count)/$($reemplazos.Count)"; return }
}
if (!$Id -or $Autorizacion -cne 'AUTORIZO_ELIMINAR_RECEPCION') { throw 'FALTA_ID_O_AUTORIZACION' }
Puerto-Detenido
[void](Ruta-Verificada ([IO.Path]::GetDirectoryName($resguardos)))
$bak = Join-Path $resguardos $Id
if ($Accion -eq 'Revertir') {
    [void](Ruta-Verificada $bak)
    Restaurar $bak
    Write-Output "REVERSION_APROBADA respaldo=$bak"
    return
}
if (Test-Path -LiteralPath $bak) { throw 'ID_DE_RESPALDO_REPETIDO' }
[void][IO.Directory]::CreateDirectory($bak)
[void](Ruta-Verificada $bak)
foreach ($r in $reemplazos) {
    $copia = Join-Path $bak $r.copia
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($copia))
    [IO.File]::Copy((Ruta-Verificada $r.destino -Archivo),$copia,$false)
    if ((Huella $copia) -cne $r.base) { throw "RESPALDO_NO_VERIFICADO: $($r.nombre)" }
}
# La carpeta nueva no la usa nadie hasta cambiar index.html. La anterior se conserva para las paginas abiertas.
if (!(Test-Path -LiteralPath $nuevo)) {
    $armado = $nuevo + '.' + [guid]::NewGuid().ToString('N')
    [void][IO.Directory]::CreateDirectory($armado)
    foreach ($f in @(Get-ChildItem -LiteralPath $base -Force)) {
        if ($f.PSIsContainer -or $f.Name -notmatch '^[A-Za-z0-9_.+-]+$') { throw 'ESTRUCTURA_DE_ACTIVOS_NO_RECONOCIDA' }
        $cambia = @($m.activos | Where-Object { $_.ruta -ceq $f.Name -and $_.nuevo }).Count
        $origen = if ($cambia) { Join-Path $PSScriptRoot ('FRONTEND\' + $f.Name) } else { $f.FullName }
        [IO.File]::Copy((Ruta-Verificada $origen -Archivo),(Join-Path $armado $f.Name),$false)
    }
    Verificar-Activos $armado $true
    [IO.Directory]::Move($armado,$nuevo)
}
Verificar-Activos $nuevo $true
Puerto-Detenido
try {
    foreach ($r in $reemplazos) { Reemplazar $r.origen $r.destino $r.base $r.nuevo }
    Exigir 'nuevo'
} catch {
    $fallo = $_.Exception.Message
    try { Restaurar $bak } catch { throw "INSTALACION_FALLO; RESTAURACION_PENDIENTE. Respaldo $bak. Instalacion: $fallo. Reversion: $($_.Exception.Message)" }
    throw "INSTALACION_FALLO; REVERSION_AUTOMATICA_APROBADA. Respaldo $bak. $fallo"
}
Write-Output "INSTALACION_APROBADA $($reemplazos.Count)/$($reemplazos.Count) respaldo=$bak"

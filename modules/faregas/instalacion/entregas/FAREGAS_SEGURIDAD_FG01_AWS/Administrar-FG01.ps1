#requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Prevalidar','Instalar','Verificar','Revertir')][string]$Accion,
    [ValidatePattern('^[a-zA-Z0-9_-]{1,50}$')][string]$Id,
    [string]$Autorizacion
)
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$root = 'C:\FAREGAS\BACKEND'
$resguardos = 'C:\FAREGAS\INSTALL\FG01_RESPALDOS'
$shaManifiesto = '1B43B93AE7564556487512A42BADA105A03A5C4A6118EEA48B00241B79A66837'
$permitidos = @(
    'modules/faregas/controllers/faregas-auth.controller.js',
    'modules/faregas/middlewares/faregas-auth.middleware.js',
    'modules/faregas/routes/faregas-auditoria.routes.js',
    'modules/faregas/routes/faregas-auth.routes.js',
    'modules/faregas/routes/faregas-certificados.routes.js',
    'modules/faregas/routes/faregas-clientes.routes.js',
    'modules/faregas/routes/faregas-notificaciones.routes.js',
    'modules/faregas/routes/faregas-tarifas.routes.js',
    'modules/faregas/routes/faregas-usuarios.routes.js'
)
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
function Puerto-Detenido {
    # Sin coincidencias significa que no hay un listener. Si CIM falla, se aborta.
    $listeners = @(Get-CimInstance -Namespace 'root/StandardCimv2' -ClassName MSFT_NetTCPConnection -Filter 'LocalPort = 3001 AND State = 2' -ErrorAction Stop)
    if ($listeners.Count) { throw 'PUERTO_3001_ACTIVO: se requiere detener manualmente exclusivamente Node FAREGAS.' }
}
function Reemplazar-Archivo([string]$Origen,[string]$Destino,[string]$HuellaOrigen,[string]$HuellaDestino) {
    if ((Huella $Origen) -cne $HuellaOrigen -or (Huella $Destino) -cne $HuellaDestino) {
        throw "HUELLA_CAMBIO_DURANTE_OPERACION: $Destino"
    }
    $tmp = Join-Path ([IO.Path]::GetDirectoryName($Destino)) ('.fg01-' + [guid]::NewGuid().ToString('N') + '.tmp')
    try {
        [IO.File]::Copy($Origen,$tmp,$false)
        if ((Huella $tmp) -cne $HuellaOrigen -or (Huella $Destino) -cne $HuellaDestino) { throw 'HUELLA_CAMBIO_DURANTE_COPIA' }
        [IO.File]::Replace($tmp,$Destino,[NullString]::Value)
        if ((Huella $Destino) -cne $HuellaOrigen) { throw "HUELLA_REEMPLAZO_INCORRECTA: $Destino" }
    } finally {
        if (Test-Path -LiteralPath $tmp -PathType Leaf) { Remove-Item -LiteralPath $tmp -Force }
    }
}
function Control-Nueve($List,[string]$Estado,$Respaldos) {
    $inc = 0
    $snapshot = @{}
    foreach ($f in $List) {
        try {
            if ($Estado -ne 'REVERTIR' -and (Huella (Join-Path $PSScriptRoot $f.archivo)) -cne $f.sha256) { throw 'HUELLA_PAQUETE' }
            $actual = Huella (Join-Path $root $f.ruta)
            if ($Estado -eq 'BASE' -and $actual -cnotin @($f.bases.sha256)) { throw "VERSION_NO_RECONOCIDA $actual" }
            if ($Estado -eq 'NUEVA' -and $actual -cne $f.sha256) { throw "VERSION_NUEVA_NO_RECONOCIDA $actual" }
            if ($Estado -eq 'REVERTIR') {
                $backup = Huella (Join-Path $Respaldos $f.ruta)
                if ($backup -cnotin @($f.bases.sha256)) { throw 'RESPALDO_NO_VERIFICADO' }
                if ($actual -cne $backup -and $actual -cne $f.sha256) { throw "VERSION_NO_RECONOCIDA $actual" }
            }
            $snapshot[$f.ruta] = $actual
            Write-Host "COMPATIBLE $($f.ruta) $actual"
        } catch {
            $inc++
            Write-Host "BLOQUEADO $($f.ruta) $($_.Exception.Message)"
        }
    }
    if ($inc) { throw "PREVALIDACION_NO_APROBADA ($inc de 9)" }
    return $snapshot
}
function Restaurar-Nueve($List,[string]$Fuente) {
    $muestra = Control-Nueve $List 'REVERTIR' $Fuente
    foreach ($f in $List) {
        $src = Join-Path $Fuente $f.ruta
        $original = Huella $src
        $actual = $muestra[$f.ruta]
        if ($actual -ceq $original) { continue }
        Reemplazar-Archivo $src (Join-Path $root $f.ruta) $original $actual
    }
    foreach ($f in $List) {
        if ((Huella (Join-Path $root $f.ruta)) -cne (Huella (Join-Path $Fuente $f.ruta))) { throw 'REVERSION_INCOMPLETA' }
    }
}

$manifestPath = Join-Path $PSScriptRoot 'MANIFIESTO_FG01.json'
if ((Huella $manifestPath) -cne $shaManifiesto) { throw 'MANIFIESTO_NO_RECONOCIDO' }
$archivos = @((Get-Content -Raw -LiteralPath $manifestPath | ConvertFrom-Json).archivos)
if ($archivos.Count -ne 9 -or (Compare-Object @($archivos.ruta | Sort-Object) @($permitidos | Sort-Object) -CaseSensitive)) {
    throw 'INVENTARIO_NO_RECONOCIDO'
}
foreach ($f in $archivos) {
    if ($f.archivo -cne ('BACKEND/' + $f.ruta) -or $f.sha256 -cnotmatch '^[A-F0-9]{64}$' -or !$f.bases) {
        throw 'VINCULO_DE_ARCHIVO_NO_VERIFICADO'
    }
}
[void](Ruta-Verificada $root)

if ($Accion -eq 'Prevalidar') {
    [void](Control-Nueve $archivos 'BASE' $null)
    Write-Output 'PREVALIDACION_APROBADA 9/9'
    return
}
if ($Accion -eq 'Verificar') {
    [void](Control-Nueve $archivos 'NUEVA' $null)
    Write-Output 'ARCHIVOS_FG01_VERIFICADOS 9/9'
    return
}
if (!$Id -or $Autorizacion -cne 'AUTORIZO_FG01') { throw 'FALTA_ID_O_AUTORIZACION' }
Puerto-Detenido
$parent = [IO.Path]::GetDirectoryName($resguardos)
[void](Ruta-Verificada $parent)
$bak = Join-Path $resguardos $Id
if ($Accion -eq 'Revertir') {
    [void](Ruta-Verificada $bak)
    Restaurar-Nueve $archivos $bak
    Write-Output "REVERSION_APROBADA 9/9 respaldo=$bak"
    return
}

$pre = Control-Nueve $archivos 'BASE' $null
if ((Get-Item -LiteralPath $resguardos -Force -ErrorAction SilentlyContinue)) { [void](Ruta-Verificada $resguardos) }
if (Get-Item -LiteralPath $bak -Force -ErrorAction SilentlyContinue) { throw 'RESPALDO_ID_YA_EXISTE' }
[void][IO.Directory]::CreateDirectory($bak)
[void](Ruta-Verificada $bak)
foreach ($f in $archivos) {
    $src = Join-Path $root $f.ruta
    $copia = Join-Path $bak $f.ruta
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($copia))
    [IO.File]::Copy((Ruta-Verificada $src -Archivo),$copia,$false)
    if ((Huella $copia) -cne $pre[$f.ruta]) { throw "RESPALDO_INCOMPATIBLE: $($f.ruta)" }
}
$validado = Control-Nueve $archivos 'BASE' $null
foreach ($f in $archivos) {
    if ($validado[$f.ruta] -cne $pre[$f.ruta]) { throw "BASE_CAMBIO_DESPUES_DEL_RESPALDO: $($f.ruta)" }
}
Puerto-Detenido
try {
    foreach ($f in $archivos) {
        Reemplazar-Archivo (Join-Path $PSScriptRoot $f.archivo) (Join-Path $root $f.ruta) $f.sha256 $pre[$f.ruta]
    }
    [void](Control-Nueve $archivos 'NUEVA' $null)
} catch {
    $fallo = $_.Exception.Message
    try {
        Puerto-Detenido
        Restaurar-Nueve $archivos $bak
    } catch {
        throw "INSTALACION_FALLO; RESTAURACION_PENDIENTE. Respaldo $bak. Instalacion: $fallo. Reversion: $($_.Exception.Message)"
    }
    throw "INSTALACION_FALLO; REVERSIÓN_AUTOMATICA_APROBADA. Respaldo $bak. $fallo"
}
Write-Output "INSTALACION_LOCAL_APROBADA 9/9 respaldo=$bak"

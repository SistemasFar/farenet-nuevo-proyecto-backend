#requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Prevalidar','ComprobarBase','Instalar','Verificar','Revertir')][string]$Accion,
    [ValidatePattern('^[a-zA-Z0-9_-]{1,50}$')][string]$Id,
    [string]$Autorizacion,
    [string]$CaPostgres
)
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$root = 'C:\FAREGAS\BACKEND'
$resguardos = 'C:\FAREGAS\INSTALL\KARDEX_RESPALDOS'
$config = 'C:\FAREGAS\CONFIG'
$nodos = 'C:\FAREGAS\runtime\node'
$indice = 'C:\FAREGAS\FRONTEND\index.html'
$total = 17
$shaManifiesto = 'EC57AE0437AF853F4C385C8D95FBC54EF7B7B535BB654B459A7140B52829A39D'
$permitidos = @(
    'app.js',
    'modules/faregas/controllers/faregas-certificados-correlativos.controller.js',
    'modules/faregas/controllers/faregas-certificados.controller.js',
    'modules/faregas/controllers/faregas-contingencia.controller.js',
    'modules/faregas/controllers/faregas-facturacion.controller.js',
    'modules/faregas/controllers/faregas-pagos.controller.js',
    'modules/faregas/middlewares/faregas-config-permissions.middleware.js',
    'modules/faregas/routes/faregas-certificados.routes.js',
    'modules/faregas/services/faregas-certificados.service.js',
    'modules/faregas/services/faregas-correlativos-alertas.service.js',
    'modules/faregas/services/faregas-correlativos-consultas.service.js',
    'modules/faregas/services/faregas-correlativos-kardex.service.js',
    'modules/faregas/services/faregas-correlativos-sede.service.js',
    'modules/faregas/services/faregas-facturacion.service.js',
    'modules/faregas/services/faregas-notificaciones.service.js',
    'modules/faregas/services/faregas-pagos.service.js',
    'modules/faregas/services/faregas-permisos-sensibles.constants.js'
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
    $tmp = Join-Path ([IO.Path]::GetDirectoryName($Destino)) ('.kardex-' + [guid]::NewGuid().ToString('N') + '.tmp')
    try {
        [IO.File]::Copy($Origen,$tmp,$false)
        if ((Huella $tmp) -cne $HuellaOrigen -or (Huella $Destino) -cne $HuellaDestino) { throw 'HUELLA_CAMBIO_DURANTE_COPIA' }
        [IO.File]::Replace($tmp,$Destino,[NullString]::Value)
        if ((Huella $Destino) -cne $HuellaOrigen) { throw "HUELLA_REEMPLAZO_INCORRECTA: $Destino" }
    } finally {
        if (Test-Path -LiteralPath $tmp -PathType Leaf) { Remove-Item -LiteralPath $tmp -Force }
    }
}
function Comprobar-Base([string]$Modo) {
    # Solo lectura, con la cuenta de la aplicacion. No muestra servidor, cuenta ni contrasena.
    $ca = $CaPostgres
    if (!$ca) { $ca = Join-Path $config 'rds-global-bundle.pem' }
    $ejecutables = @(Get-ChildItem -LiteralPath $nodos -Directory | ForEach-Object { Join-Path $_.FullName 'node.exe' } | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf })
    if ($ejecutables.Count -ne 1) { throw 'NODE_DE_FAREGAS_NO_IDENTIFICADO' }
    $sonda = Join-Path $PSScriptRoot 'comprobar-base-kardex.cjs'
    if ((Huella $sonda) -cne '958F217DB39CF395A4435CCD8E2E10DD9F146BF122FD17D9592132BB46BDA557') { throw 'SONDA_MODIFICADA' }
    & $ejecutables[0] $sonda $root (Ruta-Verificada (Join-Path $config 'prevalidacion.env') -Archivo) (Ruta-Verificada $ca -Archivo) $Modo | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "BASE_NO_APROBADA ($Modo): no se modifico ningun archivo" }
}
function Control-Archivos($List,[string]$Estado,$Respaldos) {
    $inc = 0
    $snapshot = @{}
    foreach ($f in $List) {
        try {
            if ($Estado -ne 'REVERTIR' -and (Huella (Join-Path $PSScriptRoot $f.archivo)) -cne $f.sha256) { throw 'HUELLA_PAQUETE' }
            $destino = Join-Path $root $f.ruta
            if ($f.nuevo) {
                [void](Ruta-Verificada ([IO.Path]::GetDirectoryName($destino)))
                $actual = if (Test-Path -LiteralPath $destino) { Huella $destino } else { 'AUSENTE' }
                if ($Estado -eq 'BASE' -and $actual -cne 'AUSENTE') { throw "ARCHIVO_NUEVO_YA_EXISTE $actual" }
                if ($Estado -eq 'NUEVA' -and $actual -cne $f.sha256) { throw "VERSION_NUEVA_NO_RECONOCIDA $actual" }
                if ($Estado -eq 'REVERTIR' -and $actual -cnotin @('AUSENTE', $f.sha256)) { throw "VERSION_NO_RECONOCIDA $actual" }
                $snapshot[$f.ruta] = $actual
                Write-Host "COMPATIBLE $($f.ruta) $actual"
                continue
            }
            $actual = Huella $destino
            if ($Estado -eq 'BASE' -and $actual -cnotin @($f.bases)) { throw "VERSION_NO_RECONOCIDA $actual" }
            if ($Estado -eq 'NUEVA' -and $actual -cne $f.sha256) { throw "VERSION_NUEVA_NO_RECONOCIDA $actual" }
            if ($Estado -eq 'REVERTIR') {
                $backup = Huella (Join-Path $Respaldos $f.ruta)
                if ($backup -cnotin @($f.bases)) { throw 'RESPALDO_NO_VERIFICADO' }
                if ($actual -cne $backup -and $actual -cne $f.sha256) { throw "VERSION_NO_RECONOCIDA $actual" }
            }
            $snapshot[$f.ruta] = $actual
            Write-Host "COMPATIBLE $($f.ruta) $actual"
        } catch {
            $inc++
            Write-Host "BLOQUEADO $($f.ruta) $($_.Exception.Message)"
        }
    }
    if ($inc) { throw "PREVALIDACION_NO_APROBADA ($inc de $total)" }
    return $snapshot
}
function Restaurar-Archivos($List,[string]$Fuente) {
    $muestra = Control-Archivos $List 'REVERTIR' $Fuente
    foreach ($f in @($List | Where-Object { !$_.nuevo })) {
        $src = Join-Path $Fuente $f.ruta
        $original = Huella $src
        $actual = $muestra[$f.ruta]
        if ($actual -ceq $original) { continue }
        Reemplazar-Archivo $src (Join-Path $root $f.ruta) $original $actual
    }
    foreach ($f in @($List | Where-Object { $_.nuevo })) {
        $destino = Join-Path $root $f.ruta
        if ($muestra[$f.ruta] -ceq 'AUSENTE') { continue }
        if ((Huella $destino) -cne $f.sha256) { throw "HUELLA_CAMBIO_DURANTE_OPERACION: $destino" }
        Remove-Item -LiteralPath $destino -Force
    }
    foreach ($f in $List) {
        $destino = Join-Path $root $f.ruta
        if ($f.nuevo) { if (Test-Path -LiteralPath $destino) { throw 'REVERSION_INCOMPLETA' } }
        elseif ((Huella $destino) -cne (Huella (Join-Path $Fuente $f.ruta))) { throw 'REVERSION_INCOMPLETA' }
    }
}

$manifestPath = Join-Path $PSScriptRoot 'MANIFIESTO_KARDEX_BACKEND.json'
if ((Huella $manifestPath) -cne $shaManifiesto) { throw 'MANIFIESTO_NO_RECONOCIDO' }
$archivos = @((Get-Content -Raw -LiteralPath $manifestPath | ConvertFrom-Json).archivos)
if ($archivos.Count -ne $total -or (Compare-Object @($archivos.ruta | Sort-Object) @($permitidos | Sort-Object) -CaseSensitive)) {
    throw 'INVENTARIO_NO_RECONOCIDO'
}
foreach ($f in $archivos) {
    if ($f.archivo -cne ('BACKEND/' + $f.ruta) -or $f.sha256 -cnotmatch '^[A-F0-9]{64}$' -or ([bool]$f.nuevo -eq [bool]@($f.bases).Count)) {
        throw 'VINCULO_DE_ARCHIVO_NO_VERIFICADO'
    }
}
[void](Ruta-Verificada $root)

if ($Accion -eq 'Prevalidar') {
    [void](Control-Archivos $archivos 'BASE' $null)
    Write-Output "PREVALIDACION_APROBADA $total/$total"
    return
}
if ($Accion -eq 'ComprobarBase') {
    Comprobar-Base 'instalar'
    return
}
if ($Accion -eq 'Verificar') {
    [void](Control-Archivos $archivos 'NUEVA' $null)
    Write-Output "ARCHIVOS_KARDEX_VERIFICADOS $total/$total"
    return
}
if (!$Id -or $Autorizacion -cne 'AUTORIZO_KARDEX_FAREGAS') { throw 'FALTA_ID_O_AUTORIZACION' }
Puerto-Detenido
$parent = [IO.Path]::GetDirectoryName($resguardos)
[void](Ruta-Verificada $parent)
$bak = Join-Path $resguardos $Id
if ($Accion -eq 'Revertir') {
    if ((Huella $indice) -ceq 'E5627FDA4BB198957E111AF23F4C75D96E2F3D929041BBA5DAFABB24764D5480') { throw 'REVERTIR_PRIMERO_EL_FRONTEND' }
    [void](Ruta-Verificada $bak)
    Comprobar-Base 'revertir'
    Restaurar-Archivos $archivos $bak
    Write-Output "REVERSION_APROBADA $total/$total respaldo=$bak"
    return
}

Comprobar-Base 'instalar'
$pre = Control-Archivos $archivos 'BASE' $null
if ((Get-Item -LiteralPath $resguardos -Force -ErrorAction SilentlyContinue)) { [void](Ruta-Verificada $resguardos) }
if (Get-Item -LiteralPath $bak -Force -ErrorAction SilentlyContinue) { throw 'RESPALDO_ID_YA_EXISTE' }
[void][IO.Directory]::CreateDirectory($bak)
[void](Ruta-Verificada $bak)
foreach ($f in @($archivos | Where-Object { !$_.nuevo })) {
    $src = Join-Path $root $f.ruta
    $copia = Join-Path $bak $f.ruta
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($copia))
    [IO.File]::Copy((Ruta-Verificada $src -Archivo),$copia,$false)
    if ((Huella $copia) -cne $pre[$f.ruta]) { throw "RESPALDO_INCOMPATIBLE: $($f.ruta)" }
}
$validado = Control-Archivos $archivos 'BASE' $null
foreach ($f in $archivos) {
    if ($validado[$f.ruta] -cne $pre[$f.ruta]) { throw "BASE_CAMBIO_DESPUES_DEL_RESPALDO: $($f.ruta)" }
}
Puerto-Detenido
try {
    foreach ($f in @($archivos | Where-Object { $_.nuevo })) {
        $destino = Join-Path $root $f.ruta
        [IO.File]::Copy((Ruta-Verificada (Join-Path $PSScriptRoot $f.archivo) -Archivo),$destino,$false)
        if ((Huella $destino) -cne $f.sha256) { throw "COPIA_NO_VERIFICADA: $($f.ruta)" }
    }
    foreach ($f in @($archivos | Where-Object { !$_.nuevo })) {
        Reemplazar-Archivo (Join-Path $PSScriptRoot $f.archivo) (Join-Path $root $f.ruta) $f.sha256 $pre[$f.ruta]
    }
    [void](Control-Archivos $archivos 'NUEVA' $null)
} catch {
    $fallo = $_.Exception.Message
    try {
        Puerto-Detenido
        Restaurar-Archivos $archivos $bak
    } catch {
        throw "INSTALACION_FALLO; RESTAURACION_PENDIENTE. Respaldo $bak. Instalacion: $fallo. Reversion: $($_.Exception.Message)"
    }
    throw "INSTALACION_FALLO; REVERSION_AUTOMATICA_APROBADA. Respaldo $bak. $fallo"
}
Write-Output "INSTALACION_LOCAL_APROBADA $total/$total respaldo=$bak"

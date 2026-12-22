[CmdletBinding()]
param(
    [ValidateSet('Verificar','Instalar','Revertir')][string]$Accion = 'Verificar',
    [Parameter(Mandatory)][ValidatePattern('^[A-Fa-f0-9]{64}$')][string]$Sha256Manifiesto,
    [switch]$AutorizarCambio
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$base = 'C:\FAREGAS\BACKEND'
$backupRoot = 'C:\FAREGAS\BACKUP'
$manifest = Join-Path $PSScriptRoot 'MANIFIESTO.json'
$permitidos = @(
    'config/environment-validator.js',
    'modules/faregas/services/faregas-certificados.service.js',
    'modules/faregas/services/faregas-facturacion.service.js',
    'modules/faregas/services/faregas-correlativos-sede.service.js',
    'modules/faregas/services/faregas-correlativos-nubefact.service.js',
    'modules/faregas/services/faregas-nubefact-demo.policy.js'
)

function Get-Sha([string]$Ruta) {
    (Get-FileHash -LiteralPath $Ruta -Algorithm SHA256 -ErrorAction Stop).Hash
}
function Assert-Sha([string]$Ruta, [string]$Esperada) {
    if ((Get-Sha $Ruta) -ne $Esperada) { throw "Huella inesperada: $Ruta" }
}
function Assert-PathFisica([string]$Ruta) {
    $actual = Get-Item -LiteralPath $Ruta -Force
    while ($actual) {
        if ($actual.Attributes -band [IO.FileAttributes]::ReparsePoint) {
            throw "Ruta enlazada: $($actual.FullName)"
        }
        $actual = if ($actual -is [IO.DirectoryInfo]) { $actual.Parent } else { $actual.Directory }
    }
}

Assert-PathFisica $manifest
Assert-Sha $manifest $Sha256Manifiesto
$plan = Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json
if ($plan.estado -ne 'SOLO_PROTECCIONES_EMISION_APAGADA' -or $plan.archivos.Count -ne $permitidos.Count) {
    throw 'El manifiesto no corresponde al incremental con emisión apagada.'
}
$destinos = @{}
foreach ($item in $plan.archivos) {
    if ($item.ruta -cnotin $permitidos -or $destinos.ContainsKey($item.ruta) -or
        $item.shaOriginal -notmatch '^[A-Fa-f0-9]{64}$' -or $item.shaNuevo -notmatch '^[A-Fa-f0-9]{64}$') {
        throw 'Ruta o huella inválida en el manifiesto.'
    }
    $local = Join-Path (Join-Path $PSScriptRoot 'archivos') $item.ruta
    $aws = Join-Path $base $item.ruta
    Assert-PathFisica $local
    Assert-PathFisica $aws
    Assert-Sha $local $item.shaNuevo
    if ($Accion -eq 'Revertir') { Assert-Sha $aws $item.shaNuevo }
    else { Assert-Sha $aws $item.shaOriginal }
    $destinos[$item.ruta] = [pscustomobject]@{ Local = $local; Aws = $aws; Item = $item }
}
if ($Accion -eq 'Verificar') {
    'Verificación correcta de los seis archivos. No se realizaron cambios.'
    return
}
if (!$AutorizarCambio) { throw 'Falta -AutorizarCambio.' }
if (Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue) {
    throw 'FAREGAS aún escucha en 3001. Detener únicamente su proceso verificado antes de continuar.'
}
if ($Accion -eq 'Instalar') {
    $launcher = 'C:\FAREGAS\INSTALL\iniciar-faregas.ps1'
    $perfil = 'C:\FAREGAS\CONFIG\prevalidacion.env'
    Assert-PathFisica $launcher
    Assert-PathFisica $perfil
    $lineas = @(Select-String -LiteralPath $launcher -Pattern '^\s*\$env:NUBEFACT_ENABLED\s*=')
    if ($lineas.Count -ne 1 -or $lineas[0].Line -notmatch '^\s*\$env:NUBEFACT_ENABLED\s*=\s*[''"]false[''"]\s*(?:#.*)?$' -or
        (Select-String -LiteralPath $perfil -Pattern '(?i)^\s*(?:export\s+)?NUBEFACT_ENABLED\s*=\s*[''"]?true(?:[''"]|\s|#|$)')) {
        throw 'No se confirmó que la emisión quede apagada en el lanzador y el perfil.'
    }
}

Assert-PathFisica $backupRoot
$respaldo = Join-Path $backupRoot ("NUBEFACT_DEMO_INCREMENTAL_" + $Sha256Manifiesto.Substring(0,12).ToUpperInvariant())
if ($Accion -eq 'Instalar') {
    if (Test-Path -LiteralPath $respaldo) { throw "Ya existe un respaldo: $respaldo" }
    foreach ($f in $destinos.Values) {
        $original = Join-Path $respaldo $f.Item.ruta
        New-Item -Path (Split-Path -Parent $original) -ItemType Directory -Force | Out-Null
        Copy-Item -LiteralPath $f.Aws -Destination $original
        Assert-Sha $original $f.Item.shaOriginal
    }
    $tocados = [System.Collections.Generic.List[object]]::new()
    try {
        foreach ($f in $destinos.Values) {
            Assert-Sha $f.Aws $f.Item.shaOriginal
            $tocados.Add($f)
            Copy-Item -LiteralPath $f.Local -Destination $f.Aws
            Assert-Sha $f.Aws $f.Item.shaNuevo
        }
    } catch {
        $fallo = $_
        foreach ($f in $tocados) {
            Copy-Item -LiteralPath (Join-Path $respaldo $f.Item.ruta) -Destination $f.Aws
            Assert-Sha $f.Aws $f.Item.shaOriginal
        }
        throw $fallo
    }
    "Protecciones instaladas con emisión apagada. Respaldo: $respaldo"
} else {
    foreach ($f in $destinos.Values) {
        $original = Join-Path $respaldo $f.Item.ruta
        Assert-PathFisica $original
        Assert-Sha $original $f.Item.shaOriginal
    }
    $tocados = [System.Collections.Generic.List[object]]::new()
    try {
        foreach ($f in $destinos.Values) {
            Assert-Sha $f.Aws $f.Item.shaNuevo
            $tocados.Add($f)
            Copy-Item -LiteralPath (Join-Path $respaldo $f.Item.ruta) -Destination $f.Aws
            Assert-Sha $f.Aws $f.Item.shaOriginal
        }
    } catch {
        $fallo = $_
        foreach ($f in $tocados) {
            Copy-Item -LiteralPath $f.Local -Destination $f.Aws
            Assert-Sha $f.Aws $f.Item.shaNuevo
        }
        throw $fallo
    }
    'Reversión verificada. Se restauraron los seis archivos originales.'
}

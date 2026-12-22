[CmdletBinding()]
param(
    [ValidateSet('VerificarPaquete','Prevalidar','Instalar','Revertir')]
    [string]$Accion = 'VerificarPaquete',
    [switch]$AutorizarInstalacion,
    [string]$NodeExe = 'C:\FAREGAS\RUNTIME\node\node-v22.23.5-win-x64\node.exe'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$qaRoot = 'C:\FAREGAS\DEMO'
$backend = Join-Path $qaRoot 'BACKEND'
$configDir = Join-Path $backend 'config'
$validadorDest = Join-Path $configDir 'environment-validator.js'
$respaldoVal = Join-Path $configDir 'environment-validator.pre-demo.js.bak'
$releaseManifestSha = '0A604D11F14E3EA1774821F0D7D8AAFB8962261BB1AF28A9A32F6BDC485F8764'

function Assert-NoReparsePoint([string]$Path) {
    $obj = Get-Item -LiteralPath $Path -Force -ErrorAction Stop
    if ($obj.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw "Ruta enlazada no permitida: $Path"
    }
}

function Get-Sha([string]$Path) {
    if (!(Test-Path -LiteralPath $Path -PathType Leaf)) { throw "Archivo ausente: $Path" }
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash
}

function Assert-Sha([string]$Path,[string]$Expected) {
    $actual = Get-Sha $Path
    if ($actual -ne $Expected) { throw "SHA256_NO_COINCIDE | $Path | actual=$actual | esperado=$Expected" }
}

function Read-ApprovedManifest {
    $manPath = Join-Path $PSScriptRoot 'MANIFIESTO.json'
    Assert-Sha $manPath $releaseManifestSha
    $m = Get-Content -LiteralPath $manPath -Raw -Encoding UTF8 | ConvertFrom-Json
    foreach ($item in $m.archivos) {
        $full = Join-Path $PSScriptRoot ($item.ruta -replace '/', '\')
        Assert-Sha $full $item.sha256
    }
    return $m
}

function Assert-DemoRoots {
    foreach ($r in 'C:\FAREGAS', $qaRoot, $backend, $configDir, $validadorDest) {
        Assert-NoReparsePoint $r
    }
}

function Assert-Compatibility([psobject]$Manifest) {
    $compatPath = Join-Path $PSScriptRoot 'COMPATIBILIDAD.json'
    $compat = Get-Content -LiteralPath $compatPath -Raw -Encoding UTF8 | ConvertFrom-Json
    foreach ($item in $compat.archivosBackend) {
        $dest = Join-Path $backend ($item.ruta -replace '/', '\')
        Assert-NoReparsePoint $dest
        Assert-Sha $dest $item.sha256
    }
    if (!(Test-Path -LiteralPath $NodeExe -PathType Leaf)) {
        throw "No se encontró Node.js autorizado en: $NodeExe"
    }
    $verificadorDb = Join-Path $PSScriptRoot 'Verificar-DatabaseDemoAws.cjs'
    $out = & $NodeExe $verificadorDb $backend 2>&1
    if ($LASTEXITCODE -ne 0) {
        throw "Falló Verificar-DatabaseDemoAws.cjs (V2): $($out -join ' ')"
    }
    Write-Host ($out -join "`n")
}

function Assert-Port3101Free {
    $listeners = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object LocalPort -eq 3101)
    if ($listeners.Count -gt 0) {
        throw 'El puerto DEMO 3101 está ocupado. Detenga únicamente la instancia DEMO antes de instalar o revertir.'
    }
}

$manifest = Read-ApprovedManifest
if ($Accion -eq 'VerificarPaquete') {
    Write-Host "Paquete operativo verificado ($($manifest.archivos.Count) archivos + manifiesto SHA-256 OK)."
    return
}

Assert-DemoRoots
$nuevoVal = Join-Path $PSScriptRoot 'config\environment-validator.js'
$shaNuevoVal = Get-Sha $nuevoVal

if ($Accion -eq 'Prevalidar') {
    Assert-Compatibility $manifest
    $shaActualVal = Get-Sha $validadorDest
    if ($shaActualVal -eq $manifest.baseValidador) {
        Write-Host 'Prevalidación OK: base DEMO intacta y compatible (9/9 + database.js V2 OK). Lista para instalar.'
    } elseif ($shaActualVal -eq $shaNuevoVal) {
        Write-Host 'Prevalidación OK: el validador DEMO ya se encuentra aplicado y verificado (9/9 + database.js V2 OK).'
    } else {
        throw "Validador actual en DEMO no coincide ni con base ($($manifest.baseValidador)) ni con paquete ($shaNuevoVal): $shaActualVal"
    }
    return
}

if (!$AutorizarInstalacion) {
    throw 'Se requiere -AutorizarInstalacion para aplicar o revertir cambios en C:\FAREGAS\DEMO.'
}

if ($Accion -eq 'Revertir') {
    Assert-Port3101Free
    Assert-Sha $respaldoVal $manifest.baseValidador
    $actual = Get-Sha $validadorDest
    if ($actual -notin @($shaNuevoVal, $manifest.baseValidador)) {
        throw "El validador en DEMO presenta cambios externos no autorizados: $actual"
    }
    Copy-Item -LiteralPath $respaldoVal -Destination $validadorDest -Force
    Assert-Sha $validadorDest $manifest.baseValidador
    Write-Host 'Reversión completada en C:\FAREGAS\DEMO\BACKEND\config\environment-validator.js. Producción intacta.'
    return
}

# Accion = Instalar (exclusivamente sobre C:\FAREGAS\DEMO; jamás toca C:\FAREGAS\BACKEND ni prevalidacion.env)
Assert-Port3101Free
Assert-Compatibility $manifest
Assert-Sha $validadorDest $manifest.baseValidador

& $NodeExe --check $nuevoVal
if ($LASTEXITCODE -ne 0) { throw 'Error de sintaxis en config/environment-validator.js.' }
& $NodeExe --check (Join-Path $PSScriptRoot 'Iniciar-FaregasDemo.cjs')
if ($LASTEXITCODE -ne 0) { throw 'Error de sintaxis en Iniciar-FaregasDemo.cjs.' }

if (Test-Path -LiteralPath $respaldoVal) {
    Assert-Sha $respaldoVal $manifest.baseValidador
} else {
    Copy-Item -LiteralPath $validadorDest -Destination $respaldoVal
    Assert-Sha $respaldoVal $manifest.baseValidador
}

Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Iniciar-FaregasDemo.cjs') -Destination (Join-Path $qaRoot 'Iniciar-FaregasDemo.cjs') -Force
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Verificar-DatabaseDemoAws.cjs') -Destination (Join-Path $qaRoot 'Verificar-DatabaseDemoAws.cjs') -Force
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'faregas-demo.env.example') -Destination (Join-Path $qaRoot 'faregas-demo.env.example') -Force
Copy-Item -LiteralPath $nuevoVal -Destination $validadorDest -Force
Assert-Sha $validadorDest $shaNuevoVal
Assert-Sha (Join-Path $qaRoot 'Iniciar-FaregasDemo.cjs') (Get-Sha (Join-Path $PSScriptRoot 'Iniciar-FaregasDemo.cjs'))
Assert-Sha (Join-Path $qaRoot 'Verificar-DatabaseDemoAws.cjs') (Get-Sha (Join-Path $PSScriptRoot 'Verificar-DatabaseDemoAws.cjs'))

Write-Host 'Instalación operativa DEMO completada en C:\FAREGAS\DEMO. C:\FAREGAS\BACKEND, prevalidacion.env, IIS y puerto 3001 intactos.'

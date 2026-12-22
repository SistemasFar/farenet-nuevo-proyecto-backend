[CmdletBinding()]
param([string]$Instalador)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (!$Instalador) { $Instalador = Join-Path $PSScriptRoot 'Instalar-FaregasCaja015.ps1' }
$source = $null
$errors = $null
$ast = [Management.Automation.Language.Parser]::ParseFile($Instalador, [ref]$source, [ref]$errors)
if ($errors.Count) { throw ($errors.Message -join '; ') }
$functions = $ast.FindAll({
    param($n)
    $n -is [Management.Automation.Language.FunctionDefinitionAst]
}, $false)
. ([scriptblock]::Create(($functions.Extent.Text -join [Environment]::NewLine)))

function Assert-Throws([scriptblock]$Action,[string]$Message) {
    try {
        & $Action
    } catch {
        if ($_.Exception.Message -like $Message) { return }
        throw
    }
    throw "Se esperaba rechazo: $Message"
}

$root = Join-Path ([IO.Path]::GetTempPath()) ('fg-installer-qa-' + [guid]::NewGuid().ToString('N'))
$backend = Join-Path $root 'back'
$frontend = Join-Path $root 'front'
$run = Join-Path $root 'respaldo'
$pkg = Join-Path $root 'paquete'
$releaseManifestSha = 'QA-015'
$null = New-Item -ItemType Directory -Path $backend,$frontend,$pkg
Set-Content -LiteralPath (Join-Path $backend 'pagos.js') -Value 'viejo'
Set-Content -LiteralPath (Join-Path $frontend 'index.html') -Value 'anterior'
Set-Content -LiteralPath (Join-Path $pkg 'pagos.js') -Value 'nuevo'
Set-Content -LiteralPath (Join-Path $pkg 'caja.js') -Value 'nuevo archivo'
Set-Content -LiteralPath (Join-Path $pkg 'index.html') -Value 'nuevo index'

$previo = Get-ShaOrEmpty (Join-Path $backend 'pagos.js')
$indexAnterior = Get-ShaOrEmpty (Join-Path $frontend 'index.html')
$manifest = @{
    backend = @(
        @{ ruta='pagos.js'; base=$previo; sha256=(Get-ShaOrEmpty (Join-Path $pkg 'pagos.js')) }
        @{ ruta='caja.js'; base=''; sha256=(Get-ShaOrEmpty (Join-Path $pkg 'caja.js')) }
    )
    frontend = @(@{ ruta='index.html'; sha256=(Get-ShaOrEmpty (Join-Path $pkg 'index.html')) })
    indexAnterior = $indexAnterior
    compatibilidadBackend = @()
    compatibilidadFrontend = @(@{ ruta='index.html'; sha256=$indexAnterior })
}

Assert-Throws { Resolve-SafePath $backend '../fuera.js' } '*Ruta relativa incorrecta*'
Assert-Base
Set-Content -LiteralPath (Join-Path $backend 'caja.js') -Value 'version desconocida'
Assert-Throws { Assert-Base } '*BASE_NO_COINCIDE*'
Move-Item -LiteralPath (Join-Path $backend 'caja.js') -Destination (Join-Path $root 'archivo-externo.js')
Save-Deployment $run
foreach ($entry in $manifest.backend) {
    Copy-Checked (Join-Path $pkg $entry.ruta) (Join-Path $backend $entry.ruta) $entry.sha256
}
Copy-Checked (Join-Path $pkg 'index.html') (Join-Path $frontend 'index.html') $manifest.frontend[0].sha256

# Sustitutos locales. Esta prueba no detiene ni arranca procesos ni consulta conexiones reales.
$script:pidPrueba = 5678
$script:comandoPrueba = 'node C:\\FARECOM\\BACKEND\\app.js'
function Get-NetTCPConnection { param($State) [pscustomobject]@{ LocalPort=3001; OwningProcess=$script:pidPrueba } }
function Get-CimInstance {
    param($class,$Filter)
    [pscustomobject]@{ Name='node.exe'; ExecutablePath='C:\\runtime\\node.exe'; CommandLine=$script:comandoPrueba;
        ProcessId=$script:pidPrueba; ParentProcessId=1234; CreationDate=[datetime]'2026-01-01' }
}
Assert-Throws { Resolve-ExclusiveListener } '*no demuestra ejecutar*'
$script:comandoPrueba = 'node "C:/FAREGAS/BACKEND/app.js"'
if ((Resolve-ExclusiveListener).ProcessId -ne $script:pidPrueba) { throw 'No reconoció el Node exclusivo.' }

$script:arranques = 0
function Stop-ExclusiveListener {}
function Start-ExclusiveBackend { $script:arranques++ }
Set-Content -LiteralPath (Join-Path $backend 'caja.js') -Value 'version externa posterior'
Assert-Throws { Restore-Deployment $run } '*cambios externos*'
if ($script:arranques -ne 0) { throw 'La reversión hizo cambios ante una huella desconocida.' }
Copy-Checked (Join-Path $pkg 'caja.js') (Join-Path $backend 'caja.js') $manifest.backend[1].sha256
Restore-Deployment $run
Assert-Base
if ($script:arranques -ne 1) { throw 'Faltó el relanzamiento exclusivo simulado.' }
Write-Host 'Instalador QA: ruta segura, SHA/base, respaldo, reemplazo atómico, PID exclusivo y reversión aprobados.'

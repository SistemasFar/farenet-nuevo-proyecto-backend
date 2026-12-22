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
$informe = [pscustomobject]@{base_datos='inspeccion';destino_host='rds.qa.invalid';ok=$true}
$AutorizarSinRespaldoPostgreSQL = $true
$riesgoPostgreSQL = 'Riesgo QA de recuperación completa'
Save-Deployment $run $informe
$registro = Get-Content -LiteralPath (Resolve-SafePath $run 'autorizacion-sin-respaldo-postgresql.json') -Raw | ConvertFrom-Json
if (!$registro.autorizacion_explicita -or $registro.respaldo_nuevo_postgresql -ne $false) { throw 'Faltó registrar la autorización y la ausencia de respaldo nuevo.' }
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

# Recorre el script completo con rutas temporales y sustituye solo la conexión y los procesos.
$install = Join-Path $root 'install'
$null = New-Item -ItemType Directory -Path $install
$launcher = Join-Path $install 'iniciar-faregas.ps1'
Set-Content -LiteralPath $launcher -Value '# lanzador simulado'
$launcherHash = Get-ShaOrEmpty $launcher
$eventos = Join-Path $root 'eventos.txt'
$probe = [pscustomobject]@{ base_datos='inspeccion'; destino_host='rds.qa.invalid'; corte='ESTRUCTURA_VERIFICADA';
    huella_estructural_sha256=('A' * 64) }
foreach ($entry in $manifest.backend) { $entry.paquete = $entry.ruta }
$manifest.frontend[0].paquete = 'index.html'
$manifest.payload = @($manifest.backend + $manifest.frontend | ForEach-Object {
    @{ paquete=$_.paquete; sha256=$_.sha256 }
})
$manifestPath = Join-Path $pkg 'MANIFIESTO.json'
$manifest | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $manifestPath -Encoding UTF8
$scriptQa = Join-Path $pkg 'Instalar-QA.ps1'
$reemplazos = @{
    'Resolve-ExclusiveListener' = 'function Resolve-ExclusiveListener { return $null }'
    'Stop-ExclusiveListener' = 'function Stop-ExclusiveListener { Add-Content -LiteralPath $eventos -Value "stop" }'
    'Start-ExclusiveBackend' = 'function Start-ExclusiveBackend { Add-Content -LiteralPath $eventos -Value "start" }'
    'Assert-FaseAConfirmada' = 'function Assert-FaseAConfirmada { return $probe }'
}
$contenido = $ast.Extent.Text
foreach ($funcion in ($functions | Where-Object { $reemplazos.ContainsKey($_.Name) } | Sort-Object { $_.Extent.StartOffset } -Descending)) {
    $inicio = $funcion.Extent.StartOffset
    $largo = $funcion.Extent.EndOffset - $inicio
    $contenido = $contenido.Remove($inicio,$largo).Insert($inicio,$reemplazos[$funcion.Name])
}
$shaOrigen = [regex]::Match($contenido, '(?m)^\s*\$releaseManifestSha\s*=\s*''(__MANIFEST_SHA256__|[A-Fa-f0-9]{64})''').Groups[1].Value
if (!$shaOrigen) { throw 'No se encontró la huella del manifiesto en el instalador.' }
$contenido.Replace('C:/FAREGAS/BACKEND',$backend).Replace('C:/FAREGAS/FRONTEND',$frontend).
    Replace('C:/FAREGAS/INSTALL',$install).Replace('C:/FAREGAS/CONFIG',$root).
    Replace($shaOrigen,(Get-ShaOrEmpty $manifestPath)) |
    Set-Content -LiteralPath $scriptQa -Encoding UTF8
& $scriptQa -Accion Prevalidar -Sha256Arranque $launcherHash
Assert-Throws {
    & $scriptQa -Accion Instalar -AutorizarInstalacion -AutorizarReinicioFaregas -Sha256Arranque $launcherHash
} '*-AutorizarSinRespaldoPostgreSQL*'
if (Test-Path -LiteralPath $eventos) { throw 'Prevalidar o faltar autorización provocó un reinicio.' }
& $scriptQa -Accion Instalar -AutorizarInstalacion -AutorizarReinicioFaregas -AutorizarSinRespaldoPostgreSQL -Sha256Arranque $launcherHash
Assert-Sha (Join-Path $backend 'pagos.js') $manifest.backend[0].sha256
Assert-Sha (Join-Path $backend 'caja.js') $manifest.backend[1].sha256
Assert-Sha (Join-Path $frontend 'index.html') $manifest.frontend[0].sha256
$respaldo = @(Get-ChildItem -LiteralPath $install -Directory -Filter 'CAJA015_NODE_*')
if ($respaldo.Count -ne 1) { throw 'Faltó el respaldo automático de los archivos.' }
$registro = Get-Content -LiteralPath (Resolve-SafePath $respaldo[0].FullName 'autorizacion-sin-respaldo-postgresql.json') -Raw | ConvertFrom-Json
if (!$registro.autorizacion_explicita -or $registro.respaldo_nuevo_postgresql -ne $false) { throw 'No quedó asentado el riesgo.' }
& $scriptQa -Accion Revertir -AutorizarInstalacion -AutorizarReinicioFaregas -IdRespaldo ($respaldo[0].Name.Substring(13)) -Sha256Arranque $launcherHash
Assert-Base
if ((Get-Content -LiteralPath $eventos) -join ',' -ne 'stop,start,stop,start') { throw 'Secuencia de procesos inesperada.' }
Write-Host 'QA flujo completo: prevalidación, autorización obligatoria, instalación, respaldo de archivos y reversión aprobados.'

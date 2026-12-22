[CmdletBinding()]
param(
    [ValidateSet('VerificarPaquete','Prevalidar','Instalar','Revertir')]
    [string]$Accion = 'VerificarPaquete',
    [switch]$AutorizarInstalacion,
    [switch]$AutorizarReinicioFaregas,
    [ValidatePattern('^[0-9a-fA-F]{64}$')]
    [string]$Sha256Arranque,
    [string]$CaPostgres,
    [switch]$AutorizarSinRespaldoPostgreSQL,
    [ValidatePattern('^[0-9a-fA-F]{32}$')]
    [string]$IdRespaldo
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$backend = 'C:/FAREGAS/BACKEND'
$frontend = 'C:/FAREGAS/FRONTEND'
$install = 'C:/FAREGAS/INSTALL'
$settings = 'C:/FAREGAS/CONFIG'
$launcherRel = 'iniciar-faregas.ps1'
$api = 'http://127.0.0.1:3001'
$releaseManifestSha = '6A6C235D183F1D7524FF85C0CDCE5CC46668A5283437A3D44116D9CF16167D23'
function Resolve-SafePath([string]$Root,[string]$Relative) {
    $absolute = [IO.Path]::GetFullPath($Root)
    $ancestors = [IO.DirectoryInfo]::new($absolute)
    while ($null -ne $ancestors) {
        if ($ancestors.Exists -and ($ancestors.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "Ruta enlazada: $($ancestors.FullName)"
        }
        $ancestors = $ancestors.Parent
    }
    foreach ($part in ($Relative -split '[/\\]')) {
        if ($part -notmatch '^[a-zA-Z0-9_.-]+$' -or $part -in @('.','..') -or $part.EndsWith('.')) {
            throw "Ruta relativa incorrecta: $Relative"
        }
        $absolute = Join-Path $absolute $part
        if (Test-Path -LiteralPath $absolute) {
            if ((Get-Item -LiteralPath $absolute -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
                throw "Ruta enlazada: $absolute"
            }
        }
    }
    return $absolute
}

function Get-ShaOrEmpty([string]$Path) {
    if (!(Test-Path -LiteralPath $Path)) { return '' }
    if (!(Test-Path -LiteralPath $Path -PathType Leaf)) { throw "No es archivo: $Path" }
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash
}

function Assert-Sha([string]$Path,[AllowEmptyString()][string]$Expected) {
    $current = Get-ShaOrEmpty $Path
    if ($current -ne $Expected) { throw "BASE_NO_COINCIDE | $Path | actual=$current | esperado=$Expected" }
}

function Copy-Checked([string]$From,[string]$To,[string]$Hash) {
    Assert-Sha $From $Hash
    New-Item -ItemType Directory -Path (Split-Path -Parent $To) -Force | Out-Null
    $temp = Join-Path (Split-Path -Parent $To) ('.faregas-' + [guid]::NewGuid().ToString('N') + '.tmp')
    try {
        Copy-Item -LiteralPath $From -Destination $temp
        Assert-Sha $temp $Hash
        if (Test-Path -LiteralPath $To) { [IO.File]::Replace($temp,$To,[NullString]::Value) }
        else { [IO.File]::Move($temp,$To) }
        Assert-Sha $To $Hash
    } finally {
        if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp }
    }
}

function Read-ApprovedManifest {
    $manifestFile = Resolve-SafePath $PSScriptRoot 'MANIFIESTO.json'
    Assert-Sha $manifestFile $releaseManifestSha
    $m = Get-Content -LiteralPath $manifestFile -Raw -Encoding UTF8 | ConvertFrom-Json
    foreach ($entry in $m.payload) {
        Assert-Sha (Resolve-SafePath $PSScriptRoot $entry.paquete) $entry.sha256
    }
    return $m
}

function Resolve-FaregasNodeExe {
    $runtimeRoot = 'C:/FAREGAS/runtime/node'
    if (Test-Path -LiteralPath $runtimeRoot -PathType Container) {
        $candidate = Get-ChildItem -LiteralPath $runtimeRoot -Recurse -Filter 'node.exe' -File -ErrorAction SilentlyContinue |
            Select-Object -First 1
        if ($candidate) { return $candidate.FullName }
    }
    $fallback = Get-Command 'node.exe' -CommandType Application -ErrorAction SilentlyContinue
    if ($fallback) { return $fallback.Source }
    throw 'NODE_NO_ENCONTRADO | No se encontró node.exe para ejecutar la sonda de solo lectura de Fase A.'
}

function Assert-FaseAConfirmada {
    $node = Resolve-FaregasNodeExe
    $sonda = Resolve-SafePath $PSScriptRoot 'Verificar-Caja015-SoloLectura.cjs'
    $perfil = Resolve-SafePath $settings 'prevalidacion.env'
    $argsSonda = @($sonda,$backend,$perfil)
    if ($CaPostgres) {
        $ca = [IO.Path]::GetFullPath($CaPostgres)
        $ca = Resolve-SafePath (Split-Path -Parent $ca) (Split-Path -Leaf $ca)
        if (!(Test-Path -LiteralPath $ca -PathType Leaf)) { throw 'No se encontró el certificado raíz indicado.' }
        $argsSonda += $ca
    }
    $out = @(& $node @argsSonda)
    $code = $LASTEXITCODE
    if ($out.Count -ne 1 -or "$($out[0])" -notmatch '^\s*\{.*\}\s*$') {
        throw "SONDA_FASE_A_SIN_RESULTADO (código $code)."
    }
    $datos = "$($out[0])" | ConvertFrom-Json
    if ($code -ne 0 -or $datos.ok -ne $true) {
        throw "SONDA_FASE_A_RECHAZADA | $($out[0])"
    }
    if ($datos.base_datos -ne 'inspeccion' -or $datos.tls -ne $true -or $datos.solo_lectura -ne $true -or
        $datos.huella_estructural_sha256 -notmatch '^[0-9A-Fa-f]{64}$') {
        throw 'La sonda no confirmó identidad, TLS, solo lectura y contrato estructural.'
    }
    return $datos
}

function Resolve-ExclusiveListener {
    $listeners = @(Get-NetTCPConnection -State Listen | Where-Object LocalPort -eq 3001)
    $owners = @($listeners | Select-Object -ExpandProperty OwningProcess -Unique)
    if ($owners.Count -eq 0) { return $null }
    if ($owners.Count -ne 1) { throw 'Puerto 3001 con múltiples propietarios. No se puede aislar FAREGAS.' }
    $p = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $owners[0])
    if (!$p -or $p.Name -ne 'node.exe' -or !$p.ExecutablePath) {
        throw 'El PID de 3001 no corresponde a Node.js.'
    }
    $absoluteEntry = $p.CommandLine -match '(?i)(?:^|[\s"])(?:C:[/\\]FAREGAS[/\\]BACKEND[/\\]app\.js)(?=$|[\s"])'
    if (!$absoluteEntry) {
        $parent = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $p.ParentProcessId)
        $verifiedParent = $parent -and $parent.Name -eq 'powershell.exe' -and $parent.CreationDate -le $p.CreationDate -and
            $parent.CommandLine -match '(?i)(?:^|\s)-File\s+"?C:[/\\]FAREGAS[/\\]INSTALL[/\\]iniciar-faregas\.ps1(?=$|[\s"])'
        if (!$verifiedParent -or $p.ExecutablePath -notmatch '(?i)^C:[/\\]FAREGAS[/\\]runtime[/\\]node[/\\]' -or
            $p.CommandLine -notmatch '(?i)(?:^|\s)"?(?:\.[/\\])?app\.js"?\s*$') {
            throw 'El PID de 3001 no demuestra ejecutar el backend exclusivo de FAREGAS.'
        }
    }
    return $p
}

function Stop-ExclusiveListener {
    $listener = Resolve-ExclusiveListener
    if (!$listener) { return }
    $proc = Get-Process -Id $listener.ProcessId
    $null = $proc.Handle
    try {
        $again = Resolve-ExclusiveListener
        if (!$again -or $again.ProcessId -ne $listener.ProcessId -or $again.CreationDate -ne $listener.CreationDate) {
            throw 'El propietario de 3001 cambió durante la comprobación.'
        }
        # Intento ordenado primero; si no cierra en 3s, cierre controlado del proceso exclusivo verificado.
        $null = $proc.CloseMainWindow()
        if (!$proc.WaitForExit(3000)) {
            $proc.Kill()
            if (!$proc.WaitForExit(15000)) { throw 'FAREGAS todavía está activo.' }
        }
    } finally { $proc.Dispose() }
    if (Resolve-ExclusiveListener) { throw 'El proceso fue relanzado externamente. Revisar el supervisor exclusivo antes de reintentar.' }
}

function Start-ExclusiveBackend {
    if (Resolve-ExclusiveListener) { throw 'El puerto 3001 está ocupado.' }
    Assert-Sha $launcher $Sha256Arranque
    $powershell = Join-Path $env:SystemRoot 'System32/WindowsPowerShell/v1.0/powershell.exe'
    Start-Process -FilePath $powershell -WindowStyle Hidden -WorkingDirectory $backend -ArgumentList @(
        '-NoProfile','-NonInteractive','-File',('"' + $launcher + '"')
    )
    $limite = [datetime]::UtcNow.AddSeconds(45)
    while ([datetime]::UtcNow -lt $limite) {
        $listener = Resolve-ExclusiveListener
        if ($listener) {
            try {
                $health = Invoke-RestMethod -Uri "$api/api/health" -TimeoutSec 3 -MaximumRedirection 0
                if ($health.status -eq 'online' -and $health.database -ne 'disabled') {
                    $ping = Invoke-WebRequest -Uri "$api/api/faregas/ping" -UseBasicParsing -TimeoutSec 3 -MaximumRedirection 0
                    if ($ping.StatusCode -eq 200) { return }
                }
            } catch { Write-Verbose 'Esperando comprobación HTTP del Node FAREGAS.' }
        }
        Start-Sleep -Seconds 1
    }
    throw 'FAREGAS no confirmó health y ping HTTP en 3001.'
}

function Assert-Base {
    foreach ($entry in $manifest.backend) {
        Assert-Sha (Resolve-SafePath $backend $entry.ruta) $entry.base
    }
    foreach ($guard in $manifest.compatibilidadBackend) {
        Assert-Sha (Resolve-SafePath $backend $guard.ruta) $guard.sha256
    }
    foreach ($guard in $manifest.compatibilidadFrontend) {
        Assert-Sha (Resolve-SafePath $frontend $guard.ruta) $guard.sha256
    }
    foreach ($asset in $manifest.frontend | Where-Object ruta -ne 'index.html') {
        $target = Resolve-SafePath $frontend $asset.ruta
        if (Test-Path -LiteralPath $target) { Assert-Sha $target $asset.sha256 }
    }
}

function Save-Deployment([string]$Run,[psobject]$InformeSonda) {
    if (Test-Path -LiteralPath $Run) { throw 'El respaldo ya existe.' }
    New-Item -ItemType Directory -Path $Run | Out-Null
    foreach ($entry in $manifest.backend | Where-Object base -ne '') {
        Copy-Checked (Resolve-SafePath $backend $entry.ruta) (Resolve-SafePath $Run ('backend/' + $entry.ruta)) $entry.base
    }
    Copy-Checked (Resolve-SafePath $frontend 'index.html') (Resolve-SafePath $Run 'frontend/index.html') $manifest.indexAnterior
    [ordered]@{
        autorizado_en_utc = [datetime]::UtcNow.ToString('o')
        ejecutado_por = [Security.Principal.WindowsIdentity]::GetCurrent().Name
        base_datos = $InformeSonda.base_datos
        host = $InformeSonda.destino_host
        respaldo_nuevo_postgresql = $false
        autorizacion_explicita = [bool]$AutorizarSinRespaldoPostgreSQL
        riesgo_aceptado = $riesgoPostgreSQL
    } | ConvertTo-Json | Set-Content -LiteralPath (Resolve-SafePath $Run 'autorizacion-sin-respaldo-postgresql.json') -Encoding UTF8
    $InformeSonda | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Resolve-SafePath $Run 'fase-a-verificada.json') -Encoding UTF8
    Set-Content -LiteralPath (Resolve-SafePath $Run 'manifiesto.sha256') -Value $releaseManifestSha -Encoding Ascii
}

function Restore-Deployment([string]$Run) {
    $receipt = Resolve-SafePath $Run 'manifiesto.sha256'
    if (!(Test-Path -LiteralPath $receipt) -or (Get-Content -LiteralPath $receipt -Raw).Trim() -ne $releaseManifestSha) {
        throw 'El respaldo no pertenece a este paquete.'
    }
    $indexEntry = @($manifest.frontend | Where-Object ruta -eq 'index.html')[0]
    foreach ($entry in $manifest.backend) {
        $dest = Resolve-SafePath $backend $entry.ruta
        if ((Get-ShaOrEmpty $dest) -notin @($entry.base,$entry.sha256)) { throw "Archivo con cambios externos: $dest" }
        if ($entry.base) { Assert-Sha (Resolve-SafePath $Run ('backend/' + $entry.ruta)) $entry.base }
    }
    $indexPath = Resolve-SafePath $frontend 'index.html'
    if ((Get-ShaOrEmpty $indexPath) -notin @($manifest.indexAnterior,$indexEntry.sha256)) { throw 'Index con cambios externos.' }
    Assert-Sha (Resolve-SafePath $Run 'frontend/index.html') $manifest.indexAnterior
    Stop-ExclusiveListener
    foreach ($entry in $manifest.backend) {
        $dest = Resolve-SafePath $backend $entry.ruta
        if ($entry.base) {
            Copy-Checked (Resolve-SafePath $Run ('backend/' + $entry.ruta)) $dest $entry.base
        } elseif (Test-Path -LiteralPath $dest) {
            Assert-Sha $dest $entry.sha256
            Remove-Item -LiteralPath $dest
        }
    }
    Copy-Checked (Resolve-SafePath $Run 'frontend/index.html') $indexPath $manifest.indexAnterior
    Start-ExclusiveBackend
    Write-Host 'Backend e index revertidos. La migración aditiva 015 y su evidencia contable se conservan en PostgreSQL.'
}

$manifest = Read-ApprovedManifest
if ($Accion -eq 'VerificarPaquete') { Write-Host 'Paquete interno verificado (sin dependencia de psql/pg_dump).'; return }
if ($Accion -in @('Instalar','Revertir') -and !$AutorizarInstalacion) { throw 'Se requiere -AutorizarInstalacion.' }
if ($Accion -in @('Instalar','Revertir') -and !$AutorizarReinicioFaregas) { throw 'Se requiere -AutorizarReinicioFaregas para detener y relanzar exclusivamente Node FAREGAS en puerto 3001.' }
if ($Accion -eq 'Instalar' -and !$AutorizarSinRespaldoPostgreSQL) { throw 'Se requiere -AutorizarSinRespaldoPostgreSQL para aceptar el riesgo de continuar sin respaldo nuevo de PostgreSQL.' }
$riesgoPostgreSQL = 'Instalación autorizada sin respaldo nuevo de PostgreSQL. Se acepta el riesgo de no disponer de recuperación completa. El respaldo y la reversión de archivos no revierten la migración 015.'
if (!$Sha256Arranque) { throw 'Se requiere la huella SHA-256 aprobada del lanzador exclusivo FAREGAS (-Sha256Arranque).' }
$launcher = Resolve-SafePath $install $launcherRel
Assert-Sha $launcher $Sha256Arranque

if ($Accion -ne 'Revertir') {
    Assert-Base
    $null = Resolve-ExclusiveListener
    $faseA = Assert-FaseAConfirmada
    if ($Accion -eq 'Prevalidar') {
        Write-Host "Prevalidación Fase B aprobada. Bases backend/frontend coinciden | huella=$($faseA.huella_estructural_sha256) | corte=$($faseA.corte)."
        return
    }
}

$lock = [Threading.Mutex]::new($false,'Global\FAREGAS_CAJA015_LOCAL_INSTALL')
$locked = $false
try {
    $locked = $lock.WaitOne(0)
    if (!$locked) { throw 'Hay otra instalación FAREGAS en curso.' }
    if ($Accion -eq 'Revertir') {
        if (!$IdRespaldo) { throw 'Se requiere -IdRespaldo para revertir.' }
        Restore-Deployment (Resolve-SafePath $install "CAJA015_NODE_$IdRespaldo")
        return
    }
    Assert-Base
    $faseA = Assert-FaseAConfirmada
    Write-Warning $riesgoPostgreSQL
    $id = [guid]::NewGuid().ToString('N')
    $run = Resolve-SafePath $install "CAJA015_NODE_$id"
    Save-Deployment $run $faseA
    Write-Host "Respaldo de archivos verificado (no sustituye el respaldo de PostgreSQL). IdRespaldo=$id"

    $touched = $false
    $launchAttempted = $false
    try {
        Assert-Base
        Stop-ExclusiveListener
        $touched = $true
        foreach ($asset in $manifest.frontend | Where-Object ruta -ne 'index.html') {
            $dest = Resolve-SafePath $frontend $asset.ruta
            if (Test-Path -LiteralPath $dest) { Assert-Sha $dest $asset.sha256 }
            else { Copy-Checked (Resolve-SafePath $PSScriptRoot $asset.paquete) $dest $asset.sha256 }
        }
        foreach ($entry in $manifest.backend) {
            $dest = Resolve-SafePath $backend $entry.ruta
            Assert-Sha $dest $entry.base
            Copy-Checked (Resolve-SafePath $PSScriptRoot $entry.paquete) $dest $entry.sha256
        }
        $launchAttempted = $true
        Start-ExclusiveBackend
        $index = @($manifest.frontend | Where-Object ruta -eq 'index.html')[0]
        $indexPath = Resolve-SafePath $frontend 'index.html'
        Assert-Sha $indexPath $manifest.indexAnterior
        Copy-Checked (Resolve-SafePath $PSScriptRoot $index.paquete) $indexPath $index.sha256
        Write-Host "Instalación Fase B terminada. IdRespaldo=$id"
    } catch {
        $installError = $_
        if ($touched) {
            if ($launchAttempted -and !(Resolve-ExclusiveListener)) {
                throw "Falló el arranque y no se confirmó el estado del lanzador. Espere su cierre y ejecute reversión. IdRespaldo=$id. Error: $installError"
            }
            try { Restore-Deployment $run } catch {
                throw "Instalación fallida y reversión detenida. IdRespaldo=$id | inicial: $installError | reversión: $_"
            }
        }
        throw $installError
    }
} finally {
    if ($locked) { $lock.ReleaseMutex() }
    $lock.Dispose()
}


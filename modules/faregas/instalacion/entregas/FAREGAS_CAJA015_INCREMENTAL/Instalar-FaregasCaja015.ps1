[CmdletBinding()]
param(
    [ValidateSet('VerificarPaquete','Prevalidar','Instalar','Revertir')]
    [string]$Accion = 'VerificarPaquete',
    [switch]$AutorizarInstalacion,
    [switch]$AutorizarMigracion,
    [ValidatePattern('^[a-zA-Z0-9_-]+$')]
    [string]$DbaServicio,
    [ValidatePattern('^[0-9a-fA-F]{64}$')]
    [string]$Sha256Arranque,
    [ValidatePattern('^[0-9a-fA-F]{32}$')]
    [string]$IdRespaldo,
    [string]$Psql = 'psql.exe'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$backend = 'C:/FAREGAS/BACKEND'
$frontend = 'C:/FAREGAS/FRONTEND'
$install = 'C:/FAREGAS/INSTALL'
$settings = 'C:/FAREGAS/CONFIG'
$launcherRel = 'iniciar-faregas.ps1'
$api = 'http://127.0.0.1:3001'
$releaseManifestSha = '57971112662CC13FBD8DC4E14B194F8893F45CB9D34188663725409FC437E8AE'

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
        # También admite el proceso hijo directo del lanzador ya verificado cuando usa app.js relativo.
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
    $null = $proc.Handle # Mantiene la identidad del proceso aun ante reutilización de PID.
    try {
        $again = Resolve-ExclusiveListener
        if (!$again -or $again.ProcessId -ne $listener.ProcessId -or $again.CreationDate -ne $listener.CreationDate) {
            throw 'El propietario de 3001 cambió durante la comprobación.'
        }
        $proc.Kill()
        if (!$proc.WaitForExit(15000)) { throw 'FAREGAS todavía está activo.' }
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

function Read-DbSetting([string]$Key) {
    $re = '^\s*' + [regex]::Escape($Key) + '\s*=\s*(.*?)\s*$'
    $lines = @(Get-Content -LiteralPath $configuration | Where-Object { $_ -match $re })
    if ($lines.Count -ne 1 -or $lines[0] -notmatch $re) { throw "Configuración ambigua o ausente: $Key" }
    return $Matches[1].Trim('"',"'")
}

function Invoke-DbFile([string]$Rel) {
    $file = Resolve-SafePath $PSScriptRoot $Rel
    $output = @(& $psqlExe '-X' '-qAtw' '-v' 'ON_ERROR_STOP=1' '-v' "db=$dbName" '--dbname' $conn '-f' $file)
    if ($LASTEXITCODE -ne 0) { throw "Falló PostgreSQL en $Rel | código $LASTEXITCODE" }
    return $output
}

function Assert-DbPreflight {
    $result = @(Invoke-DbFile 'Prevalidar-Caja015.sql')
    foreach ($key in @('DESTINO_OK','BANCO_013_OK','DBA_015_OK','APP_ACL_OK')) {
        if ($key -notin $result) { throw "Validación PostgreSQL fallida: $key" }
    }
    if ('CAJA_015_PARCIAL' -in $result) { throw '015 parcialmente presente. La instalación se bloqueó.' }
    if ('CAJA_015_PRESENTE' -in $result) {
        $checked = @(Invoke-DbFile 'Verificar-Caja015.sql')
        if ('CORTE_OK' -notin $checked -or 'ACL_OK' -notin $checked) { throw '015 presente con corte o permisos incompatibles.' }
        return 'PRESENTE'
    }
    if ('CAJA_015_AUSENTE' -notin $result) { throw 'Estado de 015 indeterminado.' }
    return 'AUSENTE'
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

function Save-Deployment([string]$Run) {
    if (Test-Path -LiteralPath $Run) { throw 'El respaldo ya existe.' }
    New-Item -ItemType Directory -Path $Run | Out-Null
    foreach ($entry in $manifest.backend | Where-Object base -ne '') {
        Copy-Checked (Resolve-SafePath $backend $entry.ruta) (Resolve-SafePath $Run ('backend/' + $entry.ruta)) $entry.base
    }
    Copy-Checked (Resolve-SafePath $frontend 'index.html') (Resolve-SafePath $Run 'frontend/index.html') $manifest.indexAnterior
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
    Write-Host 'Backend e index revertidos. La migración aditiva y su evidencia se conservan.'
}

$manifest = Read-ApprovedManifest
if ($Accion -eq 'VerificarPaquete') { Write-Host 'Paquete interno verificado.'; return }
if ($Accion -in @('Instalar','Revertir') -and !$AutorizarInstalacion) { throw 'Se requiere -AutorizarInstalacion.' }
if ($Accion -eq 'Instalar' -and !$AutorizarMigracion) { throw 'Se requiere -AutorizarMigracion para la instalación de 015.' }
if (!$Sha256Arranque) { throw 'Se requiere la huella SHA-256 aprobada del lanzador exclusivo FAREGAS.' }
$launcher = Resolve-SafePath $install $launcherRel
Assert-Sha $launcher $Sha256Arranque

if ($Accion -ne 'Revertir') {
    Assert-Base
    $null = Resolve-ExclusiveListener
    if (!$DbaServicio) { throw 'Se requiere el servicio libpq aprobado para el DBA FAREGAS.' }
    $psqlExe = (Get-Command $Psql -CommandType Application).Source
    $pgDumpExe = Resolve-SafePath (Split-Path -Parent $psqlExe) 'pg_dump.exe'
    if (!(Test-Path -LiteralPath $pgDumpExe)) { throw 'pg_dump.exe no disponible junto a psql.exe.' }
    $configuration = Resolve-SafePath $settings 'prevalidacion.env'
    $dbName = Read-DbSetting 'DB_NAME'
    $dbHost = Read-DbSetting 'DB_HOST'
    $dbPort = Read-DbSetting 'DB_PORT'
    if ($dbName -ne 'inspeccion' -or $dbHost -notmatch '^[a-zA-Z0-9][a-zA-Z0-9.\-]+$' -or
        $dbPort -notmatch '^[1-9][0-9]{0,4}$' -or [int]$dbPort -gt 65535) { throw 'Destino PostgreSQL inesperado.' }
    $conn = "service=$DbaServicio host=$dbHost port=$dbPort dbname=$dbName sslmode=verify-full target_session_attrs=read-write connect_timeout=8"
    $dbState = Assert-DbPreflight
    if ($Accion -eq 'Prevalidar') { Write-Host "Bases verificadas. 015 $dbState."; return }
}

$lock = [Threading.Mutex]::new($false,'Global\FAREGAS_CAJA015_LOCAL_INSTALL')
$locked = $false
try {
    $locked = $lock.WaitOne(0)
    if (!$locked) { throw 'Hay otra instalación FAREGAS en curso.' }
    if ($Accion -eq 'Revertir') {
        if (!$IdRespaldo) { throw 'Se requiere -IdRespaldo para revertir.' }
        Restore-Deployment (Resolve-SafePath $install "CAJA015_$IdRespaldo")
        return
    }
    Assert-Base
    $id = [guid]::NewGuid().ToString('N')
    $run = Resolve-SafePath $install "CAJA015_$id"
    Save-Deployment $run
    Write-Host "Respaldo verificado. IdRespaldo=$id"
    $schema = Resolve-SafePath $run 'esquema-faregas-antes.sql'
    & $pgDumpExe '-w' '--schema-only' '--no-owner' '--no-privileges' '--table=public.fg_*' '--dbname' $conn '--file' $schema
    if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $schema) -or (Get-Item -LiteralPath $schema).Length -eq 0) {
        throw 'No se completó el respaldo del esquema FAREGAS.'
    }
    Set-Content -LiteralPath (Resolve-SafePath $run 'esquema-faregas-antes.sha256') -Value (Get-ShaOrEmpty $schema) -Encoding Ascii

    $touched = $false
    $launchAttempted = $false
    try {
        Assert-Base
        Stop-ExclusiveListener
        $touched = $true
        $dbState = Assert-DbPreflight
        if ($dbState -eq 'AUSENTE') { $null = Invoke-DbFile '015_fg_confirmacion_y_devolucion_caja.sql' }
        if ((Assert-DbPreflight) -ne 'PRESENTE') { throw '015 no quedó instalada íntegramente.' }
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
        Write-Host "Instalación terminada. IdRespaldo=$id"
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

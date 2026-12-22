[CmdletBinding()]
param(
    [ValidateSet('VerificarPaquetes','Prevalidar','Aplicar','VerificarInstalacion','Revertir')]
    [string]$Accion = 'VerificarPaquetes',
    [ValidatePattern('^[0-9]{8}_[0-9]{6}$')]
    [string]$IdEjecucion,
    [switch]$VentanaAutorizada
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem

$backend = 'C:\FAREGAS\BACKEND'
$frontend = 'C:\FAREGAS\FRONTEND'
$install = 'C:\FAREGAS\INSTALL'
$manifestPath = Join-Path $PSScriptRoot 'MANIFIESTO_SHA256.json'
$manifestHash = '2C4DEE45083E1B4A8F2666D69C20E9F5805A87BCD1AB4D2C0C4D5EA7BCE0C336'

function Assert-FileHash($Path, $Expected) {
    if (!(Test-Path -LiteralPath $Path -PathType Leaf)) { throw "Falta: $Path" }
    $actual = (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash
    if ($actual -ne $Expected) { throw "SHA-256 distinto: $Path | actual=$actual | esperado=$Expected" }
}

function Get-SafePath($Root, $Relative) {
    $parts = @($Relative -split '[/\\]')
    if ($parts.Count -eq 0 -or @($parts | Where-Object { $_ -in @('.','..') -or $_ -notmatch '^[A-Za-z0-9_.-]+$' }).Count) {
        throw "Ruta relativa inesperada: $Relative"
    }
    $cursor = $Root
    foreach ($part in $parts) {
        $cursor = Join-Path $cursor $part
        if (Test-Path -LiteralPath $cursor) {
            if ((Get-Item -LiteralPath $cursor -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
                throw "Ruta con enlace o unión: $cursor"
            }
        }
    }
    return $cursor
}

function Assert-Root($Root) {
    $cursor = Get-Item -LiteralPath $Root -Force
    while ($null -ne $cursor) {
        if ($cursor -isnot [IO.DirectoryInfo] -or ($cursor.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "Directorio de FAREGAS inesperado: $($cursor.FullName)"
        }
        $cursor = $cursor.Parent
    }
}

function Verify-Package($Package, $Kind, $Target = $null) {
    $path = Get-SafePath $PSScriptRoot $Package.archivo
    Assert-FileHash $path $Package.sha256
    $expected = @{}
    foreach ($file in $Package.archivos) { $expected.Add($file.ruta, $file) }
    $zip = [IO.Compression.ZipFile]::OpenRead($path)
    try {
        if ($zip.Entries.Count -ne $expected.Count) { throw "Conteo ZIP inesperado: $path" }
        foreach ($entry in $zip.Entries) {
            $relative = $entry.FullName
            $pattern = if ($Kind -eq 'backend') {
                '^modules/faregas/services/faregas-(resumen-tributario\.service|correlativos-nubefact\.service|usuarios\.service|permisos-sensibles\.(service|constants))\.js$'
            } else { '^(index\.html|assets/[\w.-]+)$' }
            if ($relative -notmatch $pattern -or !$expected.ContainsKey($relative)) {
                throw "Entrada ZIP no autorizada o duplicada: $relative"
            }
            $record = $expected[$relative]
            $expected.Remove($relative)
            if ($entry.Length -ne $record.bytes) { throw "Longitud inválida: $relative" }
            $stream = $entry.Open()
            try { $actual = (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash }
            finally { $stream.Dispose() }
            if ($actual -ne $record.sha256) { throw "Entrada con SHA-256 inválido: $relative" }
            if ($Target) {
                $dest = Get-SafePath $Target $relative
                New-Item -ItemType Directory -Path (Split-Path -Parent $dest) -Force | Out-Null
                [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $dest, $false)
                Assert-FileHash $dest $record.sha256
            }
        }
    } finally { $zip.Dispose() }
    Write-Host "Paquete verificado: $($Package.archivo)"
}

function Verify-Files($Root, $Records) {
    foreach ($file in $Records) {
        Assert-FileHash (Get-SafePath $Root $file.ruta) $file.sha256
    }
}

function Verify-InstalledBase {
    Verify-Files $backend $release.basesEsperadas.backend
    Verify-Files $frontend $release.basesEsperadas.frontend
    foreach ($file in $release.paquetes.frontend.archivos | Where-Object ruta -NE 'index.html') {
        $dest = Get-SafePath $frontend $file.ruta
        if (Test-Path -LiteralPath $dest) { Assert-FileHash $dest $file.sha256 }
    }
    Write-Host 'La base instalada coincide con los artefactos esperados.'
}

function Verify-InstalledTarget {
    Verify-Files $backend $release.paquetes.backend.archivos
    foreach ($file in $release.frontendBuildCompleto | Where-Object { !$_.conservarConfiguracion }) {
        Assert-FileHash (Get-SafePath $frontend $file.ruta) $file.sha256Publicado
    }
    $edited = @($release.paquetes.backend.archivos | ForEach-Object ruta)
    Verify-Files $backend ($release.basesEsperadas.backend | Where-Object { $_.ruta -notin $edited })
}

function Assert-FaregasStopped {
    $listeners = @(Get-NetTCPConnection -State Listen | Where-Object LocalPort -EQ 3001)
    $nodes = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
        Where-Object {
            $_.CommandLine -match '(?i)C:[/\\]FAREGAS[/\\]BACKEND[/\\]app\.js' -or
            $_.ExecutablePath -match '(?i)^C:\\FAREGAS\\runtime\\node\\'
        })
    if ($listeners.Count -or $nodes.Count) {
        throw 'Todavía hay un listener en 3001 o un Node FAREGAS activo. Coordine su parada autorizada.'
    }
}

function Get-HttpStatusCode($ErrorRecord) {
    $resp = $ErrorRecord.Exception.Response
    if ($null -eq $resp) { return $null }
    try { return [int]$resp.StatusCode } catch { return $null }
}

function Get-StreamSha256($Stream) {
    if ($null -eq $Stream) { throw 'La respuesta HTTP no devolvió flujo de bytes verificable.' }
    if ($Stream.CanSeek) { $Stream.Position = 0 }
    return (Get-FileHash -InputStream $Stream -Algorithm SHA256).Hash
}

function Copy-Verified($Source, $Destination, $Expected) {
    Assert-FileHash $Source $Expected
    New-Item -ItemType Directory -Path (Split-Path -Parent $Destination) -Force | Out-Null
    Copy-Item -LiteralPath $Source -Destination $Destination -Force
    Assert-FileHash $Destination $Expected
}

function Publish-Index($Source, $Scratch, $Expected) {
    $target = Get-SafePath $frontend 'index.html'
    $candidate = Join-Path $Scratch ('index.' + [guid]::NewGuid().ToString('N') + '.html')
    Copy-Verified $Source $candidate $Expected
    $displaced = $candidate + '.previous'
    [IO.File]::Replace($candidate, $target, $displaced)
    Assert-FileHash $target $Expected
}

Assert-FileHash $manifestPath $manifestHash
$release = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
if ($release.version -ne 'FAREGAS-SERIES-PERMISOS-01') { throw 'Versión de manifiesto inesperada.' }
Verify-Package $release.paquetes.backend 'backend'
Verify-Package $release.paquetes.frontend 'frontend'
if ($Accion -eq 'VerificarPaquetes') { return }

foreach ($path in @($backend, $frontend, $install)) { Assert-Root $path }
if ($Accion -eq 'Prevalidar') { Verify-InstalledBase; return }
if ($Accion -eq 'VerificarInstalacion') {
    Verify-InstalledTarget
    $listeners = @(Get-NetTCPConnection -State Listen | Where-Object LocalPort -EQ 3001)
    $pids3001 = @($listeners | Select-Object -ExpandProperty OwningProcess -Unique)
    if ($pids3001.Count -ne 1) {
        throw "Se esperaba exactamente 1 proceso escuchando en el puerto 3001; detectados: $($pids3001.Count)."
    }
    $healthResponse = Invoke-WebRequest -Uri 'http://127.0.0.1:3001/api/health' -UseBasicParsing -TimeoutSec 10
    if ($healthResponse.StatusCode -ne 200) { throw 'Estado inesperado: /api/health' }
    Write-Host "HTTP 200 /api/health (PID=$($pids3001[0]))"

    try {
        $readyResponse = Invoke-WebRequest -Uri 'http://127.0.0.1:3001/api/ready' -UseBasicParsing -TimeoutSec 10
        if ($readyResponse.StatusCode -ne 200) { throw 'Estado inesperado: /api/ready' }
        Write-Host 'HTTP 200 /api/ready'
    } catch {
        if ((Get-HttpStatusCode $_) -eq 404) {
            Write-Warning 'HTTP 404 /api/ready (esta versión de app.js no expone /api/ready; /api/health verificado OK).'
        } else {
            throw
        }
    }

    $indexExpected = @($release.paquetes.frontend.archivos | Where-Object ruta -EQ 'index.html')[0]
    try {
        $spaResponse = Invoke-WebRequest -Uri 'http://127.0.0.1:3001/' -UseBasicParsing -TimeoutSec 10
        $spaHash = Get-StreamSha256 $spaResponse.RawContentStream
        if ($spaResponse.StatusCode -ne 200 -or $spaHash -ne $indexExpected.sha256) {
            throw "El servidor no entrega el index.html verificado | actual=$spaHash | esperado=$($indexExpected.sha256)"
        }
        Write-Host "La SPA responde en http://127.0.0.1:3001/ con el index.html verificado (SHA-256=$spaHash)."
    } catch {
        if ((Get-HttpStatusCode $_) -eq 404) {
            Write-Warning 'HTTP 404 en http://127.0.0.1:3001/ (Express no sirve la SPA directamente; index.html verificado en C:\FAREGAS\FRONTEND).'
        } else {
            throw
        }
    }
    return
}

if (!$VentanaAutorizada -or !$IdEjecucion) { throw 'La operación requiere -VentanaAutorizada e -IdEjecucion.' }
Assert-FaregasStopped
$run = Get-SafePath $install "SERIES_PERMISOS_$IdEjecucion"
$backupBack = Get-SafePath $run 'respaldo/backend'
$backupFront = Get-SafePath $run 'respaldo/frontend'
$indexBase = @($release.basesEsperadas.frontend | Where-Object ruta -EQ 'index.html')[0]
$indexNew = @($release.paquetes.frontend.archivos | Where-Object ruta -EQ 'index.html')[0]
$backNames = @($release.paquetes.backend.archivos | ForEach-Object ruta)
$backBase = @($release.basesEsperadas.backend | Where-Object { $_.ruta -in $backNames })
$backupReady = Get-SafePath $run 'RESPALDO_VERIFICADO.txt'

if ($Accion -eq 'Revertir') {
    if (!(Test-Path -LiteralPath $backupReady -PathType Leaf)) { throw 'Falta respaldo verificado de esta ejecución.' }
    Verify-Files $backupBack $backBase
    Verify-Files $backupFront @($indexBase)
    foreach ($file in $backBase) {
        Copy-Verified (Get-SafePath $backupBack $file.ruta) (Get-SafePath $backend $file.ruta) $file.sha256
    }
    Publish-Index (Get-SafePath $backupFront 'index.html') $run $indexBase.sha256
    Verify-InstalledBase
    Write-Host 'Backend e índice anterior restaurados. Relance únicamente Node FAREGAS con autorización.'
    return
}

Verify-InstalledBase
if (Test-Path -LiteralPath $run) { throw "La ejecución ya existe: $run" }
New-Item -ItemType Directory -Path $run | Out-Null
$stageBack = Get-SafePath $run 'staging/backend'
$stageFront = Get-SafePath $run 'staging/frontend'
New-Item -ItemType Directory -Path $stageBack, $stageFront -Force | Out-Null
Verify-Package $release.paquetes.backend 'backend' $stageBack
Verify-Package $release.paquetes.frontend 'frontend' $stageFront
foreach ($file in $backBase) {
    Copy-Verified (Get-SafePath $backend $file.ruta) (Get-SafePath $backupBack $file.ruta) $file.sha256
}
Copy-Verified (Get-SafePath $frontend 'index.html') (Get-SafePath $backupFront 'index.html') $indexBase.sha256
Set-Content -LiteralPath $backupReady -Value $release.version -Encoding Ascii

Assert-FaregasStopped
foreach ($file in $release.paquetes.frontend.archivos | Where-Object ruta -NE 'index.html') {
    $dest = Get-SafePath $frontend $file.ruta
    if (Test-Path -LiteralPath $dest) { Assert-FileHash $dest $file.sha256 }
    else { Copy-Verified (Get-SafePath $stageFront $file.ruta) $dest $file.sha256 }
}
foreach ($file in $release.paquetes.backend.archivos) {
    Copy-Verified (Get-SafePath $stageBack $file.ruta) (Get-SafePath $backend $file.ruta) $file.sha256
}
Publish-Index (Get-SafePath $stageFront 'index.html') $run $indexNew.sha256
Verify-InstalledTarget
Write-Host "Archivos aplicados. Respaldo: $run. Relance únicamente Node FAREGAS con autorización."

[CmdletBinding()]
param(
    [ValidateSet('VerificarPaquete','Prevalidar','Instalar','Revertir')]
    [string]$Accion = 'VerificarPaquete',
    [switch]$AutorizarInstalacion,
    [switch]$AutorizarReinicioFaregas,
    [ValidatePattern('^[0-9a-fA-F]{64}$')]
    [string]$Sha256Arranque,
    [string]$ComprobanteFaseA,
    [int]$VigenciaComprobanteHoras = 24,
    [switch]$OmitirSondaEnVivo,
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
$releaseManifestSha = '07A32FB977C267501F12AF1FD5FFBE2560193EAE03BF9C35F54D7DB063766D2F'
$objetosEsperados015 = @(
    'fg_pago_caja',
    'fg_pago_caja_corte',
    'fg_pago_confirmacion',
    'fg_pago_confirmacion_solicitud',
    'fg_pago_devolucion',
    'fg_pago_devolucion_detalle',
    'fg_pago_historico_pendiente',
    'fg_pago_preparacion'
)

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

function Read-ComprobanteFaseA([string]$Path,[int]$MaxHoras) {
    if (!$Path) {
        throw 'FASE_A_SIN_EVIDENCIA | Se requiere -ComprobanteFaseA con el JSON generado por 03_VERIFICAR_CAJA015.sql en pgAdmin.'
    }
    $full = [IO.Path]::GetFullPath($Path)
    if (!(Test-Path -LiteralPath $full -PathType Leaf)) {
        throw "FASE_A_SIN_EVIDENCIA | No existe el comprobante de Fase A: $full"
    }
    if ((Get-Item -LiteralPath $full -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw "Ruta enlazada no permitida para comprobante: $full"
    }
    $raw = Get-Content -LiteralPath $full -Raw -Encoding UTF8
    try {
        $doc = $raw | ConvertFrom-Json
    } catch {
        throw "COMPROBANTE_FASE_A_INVALIDO | JSON malformado en $full"
    }

    if ($doc.formato -ne 'FAREGAS_CAJA015_COMPROBANTE_FASE_A_V1') {
        throw "COMPROBANTE_FASE_A_INVALIDO | Formato inesperado: $($doc.formato)"
    }
    if ($doc.estado_global -ne 'FASE_A_VERIFICADA') {
        throw "FASE_A_NO_VERIFICADA | estado_global=$($doc.estado_global)"
    }
    if ($doc.base_datos -ne 'inspeccion') {
        throw "COMPROBANTE_FASE_A_INVALIDO | base_datos inesperada: $($doc.base_datos)"
    }
    if ([int]$doc.version_pg_num -lt 170000 -or [int]$doc.version_pg_num -gt 179999) {
        throw "COMPROBANTE_FASE_A_INVALIDO | version_pg_num fuera de 17.x: $($doc.version_pg_num)"
    }
    if ($doc.banco_013_ok -ne $true) {
        throw 'COMPROBANTE_FASE_A_INVALIDO | banco_013_ok no es true.'
    }
    if ([int]$doc.objetos_015_presentes -ne 8) {
        throw "COMPROBANTE_FASE_A_INVALIDO | objetos_015_presentes=$($doc.objetos_015_presentes) (esperado 8)."
    }
    $listaActual = @($doc.objetos_015 | Sort-Object)
    if (($listaActual -join ',') -ne ($objetosEsperados015 -join ',')) {
        throw "COMPROBANTE_FASE_A_INVALIDO | Lista de objetos 015 no coincide: $($listaActual -join ',')"
    }
    if ($doc.propietarios_no_app_ok -ne $true) {
        throw 'COMPROBANTE_FASE_A_INVALIDO | propietarios_no_app_ok no es true.'
    }
    if ($doc.corte_unico_ok -ne $true) {
        throw 'COMPROBANTE_FASE_A_INVALIDO | corte_unico_ok no es true.'
    }
    if ($doc.comentario_vista_caja -ne 'FAREGAS_CAJA015_CONFIRMADA_20261202') {
        throw 'COMPROBANTE_FASE_A_INVALIDO | comentario_vista_caja no coincide.'
    }
    if ($doc.comentario_vista_historicos -ne 'FAREGAS_CAJA015_HISTORICOS_20261202') {
        throw 'COMPROBANTE_FASE_A_INVALIDO | comentario_vista_historicos no coincide.'
    }
    if ($doc.permiso_devolucion_activo -ne $true) {
        throw 'COMPROBANTE_FASE_A_INVALIDO | permiso_devolucion_activo no es true.'
    }
    if ($doc.acl_app_user_ok -ne $true) {
        throw 'COMPROBANTE_FASE_A_INVALIDO | acl_app_user_ok no es true.'
    }
    if ($doc.huella_estructural_sha256 -notmatch '^[0-9A-F]{64}$') {
        throw 'COMPROBANTE_FASE_A_INVALIDO | huella_estructural_sha256 ausente o inválida.'
    }
    $generado = [datetime]::MinValue
    $styles = [Globalization.DateTimeStyles]::AdjustToUniversal -bor [Globalization.DateTimeStyles]::AssumeUniversal
    if (![datetime]::TryParseExact([string]$doc.generado_en_utc, "yyyy-MM-dd'T'HH:mm:ss'Z'", [Globalization.CultureInfo]::InvariantCulture, $styles, [ref]$generado)) {
        throw "COMPROBANTE_FASE_A_INVALIDO | generado_en_utc inválido: $($doc.generado_en_utc)"
    }
    $ahora = [datetime]::UtcNow
    if ($generado -gt $ahora.AddMinutes(10)) {
        throw "COMPROBANTE_FASE_A_INVALIDO | generado_en_utc está en el futuro: $($doc.generado_en_utc)"
    }
    if (($ahora - $generado).TotalHours -gt [Math]::Max(1, $MaxHoras)) {
        throw "COMPROBANTE_FASE_A_VENCIDO | El comprobante tiene más de $MaxHoras horas ($($doc.generado_en_utc)). Re-ejecute 03_VERIFICAR_CAJA015.sql en pgAdmin."
    }
    return $doc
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

function Invoke-SondaFaseAEnVivo([psobject]$Comprobante) {
    $nodeExe = Resolve-FaregasNodeExe
    $sonda = Resolve-SafePath $PSScriptRoot 'Verificar-FaseA-SoloLectura.cjs'
    $envFile = Resolve-SafePath $settings 'prevalidacion.env'
    $rawOut = @(& $nodeExe $sonda $backend $envFile 2>&1)
    $code = $LASTEXITCODE
    $jsonLine = @($rawOut | Where-Object { "$_" -match '^\s*\{.*\}\s*$' }) | Select-Object -Last 1
    if ($code -ne 0 -or !$jsonLine) {
        throw "SONDA_FASE_A_FALLIDA | No se pudo confirmar Fase A en vivo (solo lectura, código=$code): $($rawOut -join ' ')"
    }
    $vivo = "$jsonLine" | ConvertFrom-Json
    if ($vivo.ok -ne $true) {
        throw "SONDA_FASE_A_NO_APROBADA | La base viva no cumple las condiciones de Caja 015: $jsonLine"
    }
    if ($vivo.huella_estructural_sha256 -ne $Comprobante.huella_estructural_sha256) {
        throw "SONDA_FASE_A_DESFASE | La huella estructural viva ($($vivo.huella_estructural_sha256)) no coincide con el comprobante de pgAdmin ($($Comprobante.huella_estructural_sha256))."
    }
    return $vivo
}

function Assert-FaseAConfirmada([string]$ComprobantePath,[int]$MaxHoras,[bool]$OmitirVivo) {
    $comprobante = Read-ComprobanteFaseA $ComprobantePath $MaxHoras
    if ($OmitirVivo) {
        Write-Warning 'Sonda en vivo omitida por parámetro explícito (-OmitirSondaEnVivo). El comprobante de pgAdmin por sí solo NO es prueba criptográfica del estado actual de la base ni garantiza ausencia de cambios posteriores.'
        return @{ comprobante = $comprobante; modo = 'SOLO_COMPROBANTE_PGADMIN'; vivo = $null }
    }
    $vivo = Invoke-SondaFaseAEnVivo $comprobante
    Write-Host "Fase A verificada: comprobante pgAdmin + sonda viva solo lectura coinciden (huella=$($vivo.huella_estructural_sha256.Substring(0,12))...)."
    return @{ comprobante = $comprobante; modo = 'COMPROBANTE_Y_SONDA_VIVA'; vivo = $vivo }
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

function Save-Deployment([string]$Run,[string]$ComprobanteOrigen) {
    if (Test-Path -LiteralPath $Run) { throw 'El respaldo ya existe.' }
    New-Item -ItemType Directory -Path $Run | Out-Null
    foreach ($entry in $manifest.backend | Where-Object base -ne '') {
        Copy-Checked (Resolve-SafePath $backend $entry.ruta) (Resolve-SafePath $Run ('backend/' + $entry.ruta)) $entry.base
    }
    Copy-Checked (Resolve-SafePath $frontend 'index.html') (Resolve-SafePath $Run 'frontend/index.html') $manifest.indexAnterior
    if ($ComprobanteOrigen -and (Test-Path -LiteralPath $ComprobanteOrigen -PathType Leaf)) {
        $cSha = Get-ShaOrEmpty $ComprobanteOrigen
        Copy-Checked $ComprobanteOrigen (Resolve-SafePath $Run 'comprobante-faseA.json') $cSha
    }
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
if (!$Sha256Arranque) { throw 'Se requiere la huella SHA-256 aprobada del lanzador exclusivo FAREGAS (-Sha256Arranque).' }
$launcher = Resolve-SafePath $install $launcherRel
Assert-Sha $launcher $Sha256Arranque

if ($Accion -ne 'Revertir') {
    Assert-Base
    $null = Resolve-ExclusiveListener
    $faseA = Assert-FaseAConfirmada $ComprobanteFaseA $VigenciaComprobanteHoras ([bool]$OmitirSondaEnVivo)
    if ($Accion -eq 'Prevalidar') {
        Write-Host "Prevalidación Fase B aprobada. Bases backend/frontend coinciden | Fase A=$($faseA.modo)."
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
        Restore-Deployment (Resolve-SafePath $install "CAJA015_PGADMIN_$IdRespaldo")
        return
    }
    Assert-Base
    $null = Assert-FaseAConfirmada $ComprobanteFaseA $VigenciaComprobanteHoras ([bool]$OmitirSondaEnVivo)
    $id = [guid]::NewGuid().ToString('N')
    $run = Resolve-SafePath $install "CAJA015_PGADMIN_$id"
    Save-Deployment $run $ComprobanteFaseA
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


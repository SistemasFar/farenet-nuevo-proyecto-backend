[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('VerificarPaquete', 'Prevalidar', 'Instalar', 'DiagnosticarHeredadas', 'Revertir')]
    [string]$Accion,

    [string]$BackendDir = 'C:\FAREGAS\BACKEND',
    [string]$EnvFile = 'C:\FAREGAS\CONFIG\prevalidacion.env',
    [string]$BackupRoot = 'C:\FAREGAS\BACKUPS',
    [string]$BackupDir = '',
    [string]$NodeExe = '',
    [switch]$AutorizarCambio
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$PaqueteRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$ManifiestoPath = Join-Path $PaqueteRoot 'MANIFIESTO.json'
$ShaSumsPath = Join-Path $PaqueteRoot 'SHA256SUMS.txt'

function Get-Sha256Upper {
    param([Parameter(Mandatory = $true)][string]$Path)
    return (Get-FileHash -Path $Path -Algorithm SHA256).Hash.ToUpperInvariant()
}

function Resolve-NodeExe {
    param([string]$Requested)
    if ($Requested -and (Test-Path -LiteralPath $Requested)) {
        return (Resolve-Path -LiteralPath $Requested).Path
    }
    $cmd = Get-Command node -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $candidatos = @(
        'C:\Program Files\nodejs\node.exe',
        'C:\Program Files (x86)\nodejs\node.exe',
        'C:\FAREGAS\NODE\node.exe'
    )
    foreach ($c in $candidatos) {
        if (Test-Path -LiteralPath $c) { return $c }
    }
    throw 'No se encontro node.exe. Especifique -NodeExe <ruta>.'
}

function Load-Manifiesto {
    if (-not (Test-Path -LiteralPath $ManifiestoPath)) {
        throw "No existe MANIFIESTO.json en $PaqueteRoot"
    }
    return Get-Content -LiteralPath $ManifiestoPath -Raw -Encoding UTF8 | ConvertFrom-Json
}

function Invoke-VerificarPaquete {
    $manifiesto = Load-Manifiesto
    if (-not (Test-Path -LiteralPath $ShaSumsPath)) {
        throw "No existe SHA256SUMS.txt en $PaqueteRoot"
    }

    $sumasVerificadas = 0
    foreach ($linea in (Get-Content -LiteralPath $ShaSumsPath -Encoding UTF8)) {
        $trim = $linea.Trim()
        if (-not $trim) { continue }
        if ($trim -notmatch '^([0-9A-Fa-f]{64})\s+\*?(.+)$') {
            throw "Formato invalido en SHA256SUMS.txt: $trim"
        }
        $esperado = $Matches[1].ToUpperInvariant()
        $rel = $Matches[2].Trim() -replace '/', '\'
        $abs = Join-Path $PaqueteRoot $rel
        if (-not (Test-Path -LiteralPath $abs)) {
            throw "Falta archivo declarado en SHA256SUMS.txt: $rel"
        }
        $actual = Get-Sha256Upper -Path $abs
        if ($actual -ne $esperado) {
            throw "SHA-256 invalido en paquete para $rel. Esperado=$esperado Actual=$actual"
        }
        $sumasVerificadas++
    }

    foreach ($archivo in $manifiesto.archivos) {
        $relPkg = ($archivo.rutaPaquete -replace '/', '\')
        $absPkg = Join-Path $PaqueteRoot $relPkg
        if (-not (Test-Path -LiteralPath $absPkg)) {
            throw "Falta archivo en paquete: $relPkg"
        }
        $actual = Get-Sha256Upper -Path $absPkg
        if ($actual -ne $archivo.sha256Nuevo.ToUpperInvariant()) {
            throw "SHA-256 del paquete no coincide con MANIFIESTO.json para $($archivo.rutaRelativa)"
        }
    }

    Write-Host "[OK] VerificarPaquete: paquete $($manifiesto.paquete) v$($manifiesto.version) integro ($sumasVerificadas archivos verificados)."
    return $manifiesto
}

function Invoke-Prevalidar {
    $manifiesto = Invoke-VerificarPaquete
    if (-not (Test-Path -LiteralPath $BackendDir)) {
        throw "No existe BackendDir: $BackendDir"
    }
    $nodePath = Resolve-NodeExe -Requested $NodeExe

    $yaInstalados = 0
    $listosParaInstalar = 0
    foreach ($archivo in $manifiesto.archivos) {
        $rel = $archivo.rutaRelativa -replace '/', '\'
        $destino = Join-Path $BackendDir $rel
        if (-not (Test-Path -LiteralPath $destino)) {
            throw "No existe archivo destino en backend: $destino"
        }
        $actual = Get-Sha256Upper -Path $destino
        $baseEsperado = $archivo.sha256BaseAws.ToUpperInvariant()
        $nuevoEsperado = $archivo.sha256Nuevo.ToUpperInvariant()

        if ($actual -eq $baseEsperado) {
            Write-Host "[OK] Coincidencia exacta 100% con estado AWS actual: $rel ($actual)"
            $listosParaInstalar++
        }
        elseif ($actual -eq $nuevoEsperado) {
            Write-Host "[INFO] Archivo ya tiene el parche aplicado: $rel ($actual)"
            $yaInstalados++
        }
        else {
            throw "PREVALIDACION BLOQUEADA: $rel tiene SHA-256 inesperado ($actual). Esperado AWS=$baseEsperado o Parche=$nuevoEsperado"
        }
    }

    Write-Host "[OK] Prevalidar completo. Node=$nodePath | Listos=$listosParaInstalar | YaInstalados=$yaInstalados"
    return @{
        Manifiesto = $manifiesto
        NodeExe = $nodePath
        Listos = $listosParaInstalar
        YaInstalados = $yaInstalados
    }
}

function Invoke-Instalar {
    if (-not $AutorizarCambio) {
        throw 'Instalacion bloqueada por seguridad. Ejecute con -AutorizarCambio despues de Prevalidar.'
    }
    $pre = Invoke-Prevalidar
    $manifiesto = $pre.Manifiesto
    $nodePath = $pre.NodeExe

    $timestamp = Get-Date -Format 'yyyyMMdd_HHmmss'
    $backupCarpeta = Join-Path $BackupRoot ("FAREGAS_DEMO_ENVLOADER_SELECTIVO_" + $timestamp)
    New-Item -ItemType Directory -Path $backupCarpeta -Force | Out-Null

    $backupMeta = @()
    foreach ($archivo in $manifiesto.archivos) {
        $rel = $archivo.rutaRelativa -replace '/', '\'
        $origenAws = Join-Path $BackendDir $rel
        $destinoBkp = Join-Path $backupCarpeta $rel
        $dirBkp = Split-Path -Parent $destinoBkp
        if (-not (Test-Path -LiteralPath $dirBkp)) {
            New-Item -ItemType Directory -Path $dirBkp -Force | Out-Null
        }
        Copy-Item -LiteralPath $origenAws -Destination $destinoBkp -Force
        $shaOriginal = Get-Sha256Upper -Path $origenAws
        $shaBackup = Get-Sha256Upper -Path $destinoBkp
        if ($shaOriginal -ne $shaBackup) {
            throw "Fallo verificacion de backup para $rel"
        }
        $backupMeta += [pscustomobject]@{
            rutaRelativa = $archivo.rutaRelativa
            sha256Backup = $shaBackup
        }
    }
    $backupMeta | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $backupCarpeta 'BACKUP_SHA256.json') -Encoding UTF8
    Write-Host "[OK] Backup verificado creado en: $backupCarpeta"

    try {
        foreach ($archivo in $manifiesto.archivos) {
            $rel = $archivo.rutaRelativa -replace '/', '\'
            $src = Join-Path $PaqueteRoot ($archivo.rutaPaquete -replace '/', '\')
            $dst = Join-Path $BackendDir $rel
            Copy-Item -LiteralPath $src -Destination $dst -Force

            $shaInstalado = Get-Sha256Upper -Path $dst
            if ($shaInstalado -ne $archivo.sha256Nuevo.ToUpperInvariant()) {
                throw "SHA-256 post-copia no coincide para $rel"
            }

            & $nodePath --check $dst
            if ($LASTEXITCODE -ne 0) {
                throw "Fallo node --check en $dst"
            }
            Write-Host "[OK] Instalado y verificado (SHA-256 + node --check): $rel"
        }
    }
    catch {
        Write-Warning "Error durante instalacion: $_. Ejecutando restauracion automatica desde $backupCarpeta..."
        foreach ($item in $backupMeta) {
            $rel = $item.rutaRelativa -replace '/', '\'
            Copy-Item -LiteralPath (Join-Path $backupCarpeta $rel) -Destination (Join-Path $BackendDir $rel) -Force
        }
        throw
    }

    Write-Host ''
    Write-Host "[OK] PARCHE INSTALADO EXITOSAMENTE (2/2 archivos)."
    Write-Host "     Backup disponible para rollback: $backupCarpeta"
    Write-Host "     Siguiente paso: ejecutar -Accion DiagnosticarHeredadas y luego reiniciar solo el proceso Node de FAREGAS (puerto 3001)."
}

function Invoke-DiagnosticarHeredadas {
    if (-not (Test-Path -LiteralPath $BackendDir)) {
        throw "No existe BackendDir: $BackendDir"
    }
    if (-not (Test-Path -LiteralPath $EnvFile)) {
        throw "No existe EnvFile: $EnvFile"
    }
    $nodePath = Resolve-NodeExe -Requested $NodeExe

    $jsDiag = @'
const result = {
  ok: false,
  heredadasInyectadas: {
    NUBEFACT_ENABLED: 'false',
    FAREGAS_NUBEFACT_DEMO_AUTORIZADO: 'false',
    NUBEFACT_DETRACCION_DECISION: 'PENDIENTE'
  },
  validateEnvironmentOk: false,
  nubefactEnabledConfig: false,
  emisionHabilitadaPolicy: false,
  nubefactEnvironment: null,
  detractionDecision: null,
  correlativosV2Enabled: false,
  enviarSunat: null,
  enviarCliente: null,
  productionConfirmed: null,
  simulationEnabled: null,
  credencialesDemoConfiguradas: false,
  error: null
};
try {
  require('./config/env-loader');
  const { validateEnvironment } = require('./config/environment-validator');
  validateEnvironment();
  result.validateEnvironmentOk = true;
  const integrations = require('./config/integrations.config');
  const policy = require('./modules/faregas/services/faregas-nubefact-demo.policy');
  const creds = policy.obtenerCredenciales('FAREGAS', 'DEMO');
  let validacionError = null;
  try { policy.validarConfiguracionDemo(); } catch (err) { validacionError = err.code || err.message; }
  result.nubefactEnabledConfig = Boolean(integrations.nubefact.enabled);
  result.emisionHabilitadaPolicy = Boolean(policy.emisionHabilitada());
  result.nubefactEnvironment = integrations.nubefact.environment;
  result.detractionDecision = integrations.nubefact.detractionDecision;
  result.correlativosV2Enabled = Boolean(integrations.nubefact.correlativosV2Enabled);
  result.enviarSunat = Boolean(integrations.nubefact.enviarSunat);
  result.enviarCliente = Boolean(integrations.nubefact.enviarCliente);
  result.productionConfirmed = Boolean(integrations.nubefact.productionConfirmed);
  result.simulationEnabled = Boolean(integrations.nubefact.simulationEnabled);
  result.credencialesDemoConfiguradas = Boolean(creds && creds.apiUrl && creds.token && creds.rucEmisor);
  result.error = validacionError;
  result.ok = result.validateEnvironmentOk && result.nubefactEnabledConfig && result.emisionHabilitadaPolicy && result.credencialesDemoConfiguradas && !validacionError;
} catch (err) {
  result.error = err.code || err.message;
}
console.log(JSON.stringify(result));
'@

    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $nodePath
    $psi.Arguments = "-e `"$($jsDiag -replace '"', '\"' -replace "`r?`n", ' ')`""
    $psi.WorkingDirectory = $BackendDir
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true

    # Simula entorno real con variables heredadas contradictorias sin exponer ni tocar secretos
    $psi.EnvironmentVariables['APP_ENV_FILE'] = $EnvFile
    $psi.EnvironmentVariables['NUBEFACT_ENABLED'] = 'false'
    $psi.EnvironmentVariables['FAREGAS_NUBEFACT_DEMO_AUTORIZADO'] = 'false'
    $psi.EnvironmentVariables['NUBEFACT_DETRACCION_DECISION'] = 'PENDIENTE'
    $psi.EnvironmentVariables.Remove('NODE_ENV')

    $proc = [System.Diagnostics.Process]::Start($psi)
    $stdout = $proc.StandardOutput.ReadToEnd()
    $stderr = $proc.StandardError.ReadToEnd()
    $proc.WaitForExit()

    $lineas = @($stdout -split "`r?`n" | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne '' })
    $jsonLinea = $null
    for ($i = $lineas.Count - 1; $i -ge 0; $i--) {
        if ($lineas[$i].StartsWith('{') -and $lineas[$i].EndsWith('}')) {
            $jsonLinea = $lineas[$i]
            break
        }
    }
    if (-not $jsonLinea) {
        throw "DiagnosticarHeredadas no devolvio JSON valido. ExitCode=$($proc.ExitCode) Stderr=$stderr"
    }

    $diag = $jsonLinea | ConvertFrom-Json
    Write-Host ($diag | ConvertTo-Json -Depth 4)
    if (-not $diag.ok) {
        throw "DiagnosticarHeredadas reporto ok=false (error=$($diag.error))"
    }
    Write-Host '[OK] DiagnosticarHeredadas: app.js load order resuelto correctamente incluso con variables heredadas contradictorias.'
}

function Invoke-Revertir {
    if (-not $AutorizarCambio) {
        throw 'Reversion bloqueada por seguridad. Ejecute con -AutorizarCambio y -BackupDir <ruta>.'
    }
    if (-not $BackupDir -or -not (Test-Path -LiteralPath $BackupDir)) {
        throw "Debe especificar un -BackupDir valido. Recibido: '$BackupDir'"
    }
    $metaPath = Join-Path $BackupDir 'BACKUP_SHA256.json'
    if (-not (Test-Path -LiteralPath $metaPath)) {
        throw "No existe BACKUP_SHA256.json en $BackupDir"
    }
    $nodePath = Resolve-NodeExe -Requested $NodeExe
    $items = Get-Content -LiteralPath $metaPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($items -isnot [System.Array]) { $items = @($items) }

    $manifiesto = Invoke-VerificarPaquete
    $porRuta = @{}
    foreach ($archivo in $manifiesto.archivos) { $porRuta[$archivo.rutaRelativa] = $archivo }
    $vistas = @{}
    if ($items.Count -ne $porRuta.Count) { throw 'El backup no contiene exactamente los dos archivos del manifiesto.' }
    foreach ($item in $items) {
        if (!$porRuta.ContainsKey($item.rutaRelativa) -or $vistas.ContainsKey($item.rutaRelativa)) {
            throw 'Ruta de backup inesperada o duplicada.'
        }
        $vistas[$item.rutaRelativa] = $true
        $archivo = $porRuta[$item.rutaRelativa]
        $src = Join-Path $BackupDir $archivo.rutaRelativa
        $dst = Join-Path $BackendDir $archivo.rutaRelativa
        $shaBackup = Get-Sha256Upper -Path $src
        if ($shaBackup -ne $item.sha256Backup -or $shaBackup -notin @($archivo.sha256BaseAws, $archivo.sha256Nuevo)) {
            throw "Backup con huella inesperada: $($archivo.rutaRelativa)"
        }
        if ((Get-Sha256Upper -Path $dst) -ne $archivo.sha256Nuevo) {
            throw "Reversion bloqueada por cambios posteriores: $($archivo.rutaRelativa)"
        }
    }

    foreach ($item in $items) {
        $rel = $item.rutaRelativa -replace '/', '\'
        $src = Join-Path $BackupDir $rel
        $dst = Join-Path $BackendDir $rel
        if (-not (Test-Path -LiteralPath $src)) {
            throw "Falta archivo en backup: $src"
        }
        $shaSrc = Get-Sha256Upper -Path $src
        if ($shaSrc -ne $item.sha256Backup.ToUpperInvariant()) {
            throw "Backup corrupto para $rel"
        }
        Copy-Item -LiteralPath $src -Destination $dst -Force
        $shaDst = Get-Sha256Upper -Path $dst
        if ($shaDst -ne $item.sha256Backup.ToUpperInvariant()) {
            throw "Fallo restauracion bit-a-bit para $rel"
        }
        & $nodePath --check $dst
        if ($LASTEXITCODE -ne 0) {
            throw "Fallo node --check tras revertir $dst"
        }
        Write-Host "[OK] Revertido bit-a-bit: $rel ($shaDst)"
    }
    Write-Host "[OK] Reversion completa desde $BackupDir."
}

switch ($Accion) {
    'VerificarPaquete'      { [void](Invoke-VerificarPaquete) }
    'Prevalidar'            { [void](Invoke-Prevalidar) }
    'Instalar'              { Invoke-Instalar }
    'DiagnosticarHeredadas' { Invoke-DiagnosticarHeredadas }
    'Revertir'              { Invoke-Revertir }
}

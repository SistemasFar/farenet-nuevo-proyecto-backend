<#
.SYNOPSIS
    Parche incremental mínimo (2 archivos) para Readiness y booleanos NubeFact DEMO en FAREGAS AWS.
.DESCRIPTION
    Actualiza EXCLUSIVAMENTE:
      - modules/faregas/services/faregas-nubefact-readiness.service.js
      - config/integrations.config.js
    NO reinstala los 12 archivos de v1.1.1, NO modifica PostgreSQL, .env, frontend, IIS, FARENET ni FARECOM.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('VerificarPaquete', 'Prevalidar', 'Instalar', 'DiagnosticarArranque', 'Revertir')]
    [string]$Accion,

    [string]$BackendDir = 'C:\FAREGAS\BACKEND',
    [string]$EnvFile = 'C:\FAREGAS\CONFIG\prevalidacion.env',
    [string]$LauncherFile = 'C:\FAREGAS\INSTALL\iniciar-faregas.ps1',
    [string]$NodeExe = 'C:\FAREGAS\RUNTIME\node\node-v22.23.5-win-x64\node.exe',
    [string]$BackupRoot = 'C:\FAREGAS\BACKUPS',
    [string]$BackupDir = '',
    [switch]$AutorizarCambio
)

$ErrorActionPreference = 'Stop'
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ManifiestoPath = Join-Path $ScriptDir 'MANIFIESTO.json'

function Get-Sha256Upper([string]$Path) {
    return (Get-FileHash -Path $Path -Algorithm SHA256).Hash.ToUpperInvariant()
}

function Assert-Paquete($Manifiesto) {
    foreach ($item in $Manifiesto.archivosBackend) {
        $src = Join-Path $ScriptDir (Join-Path 'backend' ($item.ruta.Replace('/', '\')))
        if (-not (Test-Path $src)) { throw "Falta archivo en parche: $($item.ruta)" }
        $h = Get-Sha256Upper $src
        if ($h -ne $item.shaNuevo) { throw "Hash alterado en parche para $($item.ruta)" }
    }
    Write-Host "OK: Parche íntegro ($($Manifiesto.archivosBackend.Count) archivos verificados)." -ForegroundColor Green
}

function Test-DestinoAws($Manifiesto, [switch]$PermitirYaInstalado) {
    if (-not (Test-Path $BackendDir)) { throw "No existe BackendDir: $BackendDir" }
    $ya = 0
    foreach ($item in $Manifiesto.archivosBackend) {
        $dst = Join-Path $BackendDir ($item.ruta.Replace('/', '\'))
        if (-not (Test-Path $dst)) { throw "Falta archivo en AWS: $($item.ruta)" }
        $h = Get-Sha256Upper $dst
        if ($h -eq $item.shaOriginal) {
            # Coincidencia exacta
        } elseif ($PermitirYaInstalado -and $h -eq $item.shaNuevo) {
            $ya++
        } else {
            throw "Hash inesperado en AWS para $($item.ruta). Esperado: $($item.shaOriginal), Actual: $h"
        }
    }
    Write-Host "OK: Destino AWS compatible 100% (ya aplicados: $ya/$($Manifiesto.archivosBackend.Count))." -ForegroundColor Green

    if (Test-Path $LauncherFile) {
        $lText = [System.IO.File]::ReadAllText($LauncherFile, [System.Text.Encoding]::UTF8)
        if ($lText -match 'NUBEFACT_ENABLED\s*=\s*[''"]?false') {
            Write-Host "ATENCION: $LauncherFile contiene una asignación explícita NUBEFACT_ENABLED=false que puede impedir que app.js tome NUBEFACT_ENABLED=true de $EnvFile." -ForegroundColor Yellow
        }
    }
    if (Test-Path $EnvFile) {
        $lines = [System.IO.File]::ReadAllLines($EnvFile, [System.Text.Encoding]::UTF8) | Where-Object { $_ -match '^\s*NUBEFACT_ENABLED\s*=' }
        if ($lines.Count -gt 1) {
            Write-Host "ATENCION: $EnvFile tiene $($lines.Count) líneas NUBEFACT_ENABLED= (deje una sola: NUBEFACT_ENABLED=true)." -ForegroundColor Yellow
        }
    }
}

if (-not (Test-Path $ManifiestoPath)) { throw "No se encontró MANIFIESTO.json en $ScriptDir" }
$Manifiesto = Get-Content -Path $ManifiestoPath -Raw -Encoding UTF8 | ConvertFrom-Json

switch ($Accion) {
    'VerificarPaquete' {
        Assert-Paquete $Manifiesto
        break
    }

    'Prevalidar' {
        Assert-Paquete $Manifiesto
        Test-DestinoAws $Manifiesto -PermitirYaInstalado
        break
    }

    'Instalar' {
        if (-not $AutorizarCambio) { throw 'Ejecute con -AutorizarCambio tras aprobar Prevalidar.' }
        Assert-Paquete $Manifiesto
        Test-DestinoAws $Manifiesto

        $stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
        $bDir = Join-Path $BackupRoot "NUBEFACT_DEMO_READINESS_PATCH_$stamp"
        New-Item -ItemType Directory -Path $bDir -Force | Out-Null

        $respaldo = @()
        foreach ($item in $Manifiesto.archivosBackend) {
            $dst = Join-Path $BackendDir ($item.ruta.Replace('/', '\'))
            $bDst = Join-Path $bDir ($item.ruta.Replace('/', '\'))
            New-Item -ItemType Directory -Path (Split-Path -Parent $bDst) -Force | Out-Null
            Copy-Item -Path $dst -Destination $bDst -Force
            $bh = Get-Sha256Upper $bDst
            if ($bh -ne $item.shaOriginal) { throw "Fallo respaldo de $($item.ruta)" }
            $respaldo += [pscustomobject]@{ ruta = $item.ruta; shaOriginal = $bh }
        }
        $respaldo | ConvertTo-Json -Depth 4 | Set-Content -Path (Join-Path $bDir 'RESPALDO_MANIFIESTO.json') -Encoding UTF8
        Write-Host "Respaldo verificado en: $bDir" -ForegroundColor Green

        foreach ($item in $Manifiesto.archivosBackend) {
            $src = Join-Path $ScriptDir (Join-Path 'backend' ($item.ruta.Replace('/', '\')))
            $dst = Join-Path $BackendDir ($item.ruta.Replace('/', '\'))
            Copy-Item -Path $src -Destination $dst -Force
            $nh = Get-Sha256Upper $dst
            if ($nh -ne $item.shaNuevo) { throw "Hash instalado inválido para $($item.ruta)" }
            if (Test-Path $NodeExe) {
                & $NodeExe --check $dst
                if ($LASTEXITCODE -ne 0) { throw "Error de sintaxis en $($item.ruta)" }
            }
        }
        Write-Host 'OK: Parche de 2 archivos instalado y verificado (sin modificar .env, BD ni servicios).' -ForegroundColor Green
        Write-Host "Reversión: .\Instalar-ParcheReadinessDemo.ps1 -Accion Revertir -AutorizarCambio -BackupDir `"$bDir`"" -ForegroundColor Cyan
        break
    }

    'DiagnosticarArranque' {
        if (-not (Test-Path $NodeExe)) { throw "No existe Node.js en: $NodeExe" }
        if (-not (Test-Path $EnvFile)) { throw "No existe EnvFile: $EnvFile" }
        $prevAppEnv = [System.Environment]::GetEnvironmentVariable('APP_ENV_FILE', 'Process')
        [System.Environment]::SetEnvironmentVariable('APP_ENV_FILE', $EnvFile, 'Process')
        try {
            $probe = @"
const path = require('path');
const root = process.argv[1];
require(path.join(root, 'config/env-loader'));
const cfg = require(path.join(root, 'config/integrations.config'));
const demo = require(path.join(root, 'modules/faregas/services/faregas-nubefact-demo.policy'));
const creds = demo.obtenerCredenciales('FAREGAS', 'DEMO');
let credsOk = false;
let credsErr = null;
try { demo.validarCredencialesDemo(creds); credsOk = true; } catch (e) { credsErr = e.code || e.message; }
console.log(JSON.stringify({
  nubefactEnabledConfig: cfg.nubefact.enabled,
  emisionHabilitadaPolicy: demo.emisionHabilitada(),
  modoDemoCompartido: demo.modoDemoCompartido(),
  environment: cfg.nubefact.environment,
  correlativosV2Enabled: cfg.nubefact.correlativosV2Enabled,
  detractionDecision: cfg.nubefact.detractionDecision,
  enviarSunat: cfg.nubefact.enviarSunat,
  enviarCliente: cfg.nubefact.enviarCliente,
  credencialSource: creds.source,
  credencialConfigured: Boolean(creds.apiUrl && creds.token && creds.rucEmisor),
  credencialValida: credsOk,
  credencialError: credsErr
}, null, 2));
"@
            & $NodeExe -e $probe $BackendDir
            if ($LASTEXITCODE -ne 0) { throw 'Fallo al diagnosticar arranque.' }
        } finally {
            [System.Environment]::SetEnvironmentVariable('APP_ENV_FILE', $prevAppEnv, 'Process')
        }
        break
    }

    'Revertir' {
        if (-not $AutorizarCambio) { throw 'Ejecute con -AutorizarCambio -BackupDir <ruta>.' }
        if (-not $BackupDir -or -not (Test-Path $BackupDir)) { throw "BackupDir inválido: $BackupDir" }
        $bMan = Get-Content -Path (Join-Path $BackupDir 'RESPALDO_MANIFIESTO.json') -Raw -Encoding UTF8 | ConvertFrom-Json
        foreach ($entry in $bMan) {
            $bSrc = Join-Path $BackupDir ($entry.ruta.Replace('/', '\'))
            $dst = Join-Path $BackendDir ($entry.ruta.Replace('/', '\'))
            Copy-Item -Path $bSrc -Destination $dst -Force
            if ((Get-Sha256Upper $dst) -ne $entry.shaOriginal) { throw "Fallo restauración de $($entry.ruta)" }
        }
        Write-Host "OK: Reversión bit a bit completada desde $BackupDir." -ForegroundColor Green
        break
    }
}

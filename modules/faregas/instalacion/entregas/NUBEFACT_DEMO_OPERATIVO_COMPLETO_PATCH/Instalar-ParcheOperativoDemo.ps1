<#
.SYNOPSIS
    Parche incremental consolidado (2 archivos) para habilitar Inventario, Ventas y Duplicados en FAREGAS AWS DEMO compartido.
.DESCRIPTION
    Reemplaza completamente al parche previo de Duplicados (no instalar por separado).
    Actualiza EXCLUSIVAMENTE:
      - modules/faregas/middlewares/faregas-demo-compartido.middleware.js
      - modules/faregas/services/faregas-facturacion.service.js
    NO reinstala paquetes anteriores, NO modifica credenciales, series, rangos, PostgreSQL, .env, frontend, FARENET ni FARECOM.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('VerificarPaquete', 'Prevalidar', 'Instalar', 'Revertir')]
    [string]$Accion,

    [string]$BackendDir = 'C:\FAREGAS\BACKEND',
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
        if ((Get-Sha256Upper $src) -ne $item.shaNuevo) { throw "Hash alterado en parche para $($item.ruta)" }
    }
    Write-Host "OK: Parche consolidado íntegro ($($Manifiesto.archivosBackend.Count) archivos verificados)." -ForegroundColor Green
}

function Test-DestinoAws($Manifiesto, [switch]$PermitirYaInstalado) {
    if (-not (Test-Path $BackendDir)) { throw "No existe BackendDir: $BackendDir" }
    $ya = 0
    foreach ($item in $Manifiesto.archivosBackend) {
        $dst = Join-Path $BackendDir ($item.ruta.Replace('/', '\'))
        if (-not (Test-Path $dst)) { throw "Falta archivo en AWS: $($item.ruta)" }
        $h = Get-Sha256Upper $dst
        if ($h -eq $item.shaOriginal) {
            # Coincidencia exacta con AWS v1.1.1
        } elseif ($PermitirYaInstalado -and $h -eq $item.shaNuevo) {
            $ya++
        } else {
            throw "Hash inesperado en AWS para $($item.ruta). Esperado v1.1.1: $($item.shaOriginal), Actual: $h"
        }
    }
    Write-Host "OK: Destino AWS compatible 100% (ya aplicados: $ya/$($Manifiesto.archivosBackend.Count))." -ForegroundColor Green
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
        $bDir = Join-Path $BackupRoot "FAREGAS_DEMO_INVENTARIO_VENTAS_DUPLICADOS_$stamp"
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
            if ((Get-Sha256Upper $dst) -ne $item.shaNuevo) { throw "Hash instalado inválido para $($item.ruta)" }
            if (Test-Path $NodeExe) {
                & $NodeExe --check $dst
                if ($LASTEXITCODE -ne 0) { throw "Error de sintaxis en $($item.ruta)" }
            }
        }
        Write-Host 'OK: Parche consolidado (Inventario + Ventas + Duplicados) instalado y verificado (sin modificar .env, BD ni servicios).' -ForegroundColor Green
        Write-Host "Reversión: .\Instalar-ParcheOperativoDemo.ps1 -Accion Revertir -AutorizarCambio -BackupDir `"$bDir`"" -ForegroundColor Cyan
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

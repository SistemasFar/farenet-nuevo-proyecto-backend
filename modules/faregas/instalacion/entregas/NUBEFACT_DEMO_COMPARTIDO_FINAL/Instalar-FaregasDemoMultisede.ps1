<#
.SYNOPSIS
    Instalador incremental controlado de NubeFact DEMO Multisede para FAREGAS AWS (v1.1.0).
.DESCRIPTION
    Opera exclusivamente sobre C:\FAREGAS\BACKEND (12 archivos FAREGAS).
    NO toca FARENET, FARECOM, IIS, RDS, PostgreSQL ni archivos .env.
    Conserva intactos Bancario 013, NUBEFACT_DESHABILITADO, Series/Permisos y Caja 015.
    Soporta resolución multisede automática con las 4 series reales NubeFact DEMO (FFF1/BBB1)
    y política tributaria SPOT por operación (NUBEFACT_DETRACCION_DECISION=POR_OPERACION).
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('VerificarPaquete', 'Prevalidar', 'Instalar', 'ConsultarCorrelativosDemo', 'ValidarActivacion', 'Revertir')]
    [string]$Accion,

    [string]$BackendDir = 'C:\FAREGAS\BACKEND',
    [string]$EnvFile = 'C:\FAREGAS\CONFIG\prevalidacion.env',
    [string]$NodeExe = 'C:\FAREGAS\RUNTIME\node\node-v22.23.5-win-x64\node.exe',
    [string]$BackupRoot = 'C:\FAREGAS\BACKUPS',
    [string]$BackupDir = '',
    [switch]$AutorizarCambio
)

$ErrorActionPreference = 'Stop'
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ManifiestoPath = Join-Path $ScriptDir 'MANIFIESTO.json'

function Get-FileSha256Upper([string]$Path) {
    return (Get-FileHash -Path $Path -Algorithm SHA256).Hash.ToUpperInvariant()
}

function Read-EnvMap([string]$Path) {
    $map = @{}
    if (-not (Test-Path $Path)) { return $map }
    foreach ($raw in [System.IO.File]::ReadAllLines($Path, [System.Text.Encoding]::UTF8)) {
        $line = $raw.Trim()
        if (-not $line -or $line.StartsWith('#')) { continue }
        $idx = $line.IndexOf('=')
        if ($idx -lt 1) { continue }
        $k = $line.Substring(0, $idx).Trim()
        $v = $line.Substring($idx + 1).Trim()
        if (($v.StartsWith('"') -and $v.EndsWith('"')) -or ($v.StartsWith("'") -and $v.EndsWith("'"))) {
            $v = $v.Substring(1, $v.Length - 2)
        }
        $map[$k] = $v
    }
    return $map
}

function Assert-PaqueteIntegro($Manifiesto) {
    Write-Host '[1/2] Verificando integridad del paquete incremental...' -ForegroundColor Cyan
    foreach ($item in $Manifiesto.archivosBackend) {
        $src = Join-Path $ScriptDir (Join-Path 'backend' ($item.ruta.Replace('/', '\')))
        if (-not (Test-Path $src)) { throw "Falta archivo en paquete: $($item.ruta)" }
        $actual = Get-FileSha256Upper $src
        if ($actual -ne $item.shaNuevo) {
            throw "Hash alterado en paquete para $($item.ruta). Esperado: $($item.shaNuevo), Actual: $actual"
        }
    }
    foreach ($item in $Manifiesto.archivosSql) {
        $src = Join-Path $ScriptDir ($item.ruta.Replace('/', '\'))
        if (-not (Test-Path $src)) { throw "Falta script SQL en paquete: $($item.ruta)" }
        $actual = Get-FileSha256Upper $src
        if ($actual -ne $item.sha256) {
            throw "Hash alterado en SQL $($item.ruta). Esperado: $($item.sha256), Actual: $actual"
        }
    }
    if ($Manifiesto.capturadorCorrelativos) {
        $capSrc = Join-Path $ScriptDir ($Manifiesto.capturadorCorrelativos.ruta.Replace('/', '\'))
        if (-not (Test-Path $capSrc)) { throw "Falta capturador en paquete: $($Manifiesto.capturadorCorrelativos.ruta)" }
        $capSha = Get-FileSha256Upper $capSrc
        if ($capSha -ne $Manifiesto.capturadorCorrelativos.sha256) {
            throw "Hash alterado en capturador $($Manifiesto.capturadorCorrelativos.ruta). Esperado: $($Manifiesto.capturadorCorrelativos.sha256), Actual: $capSha"
        }
    }
    Write-Host "OK: $($Manifiesto.archivosBackend.Count) archivos backend, $($Manifiesto.archivosSql.Count) scripts SQL y capturador DEMO íntegros." -ForegroundColor Green
}

function Test-PrevalidacionAws($Manifiesto, [switch]$PermitirYaInstalado) {
    Write-Host '[2/2] Prevalidando destino AWS (hashes exactos y seguridad .env)...' -ForegroundColor Cyan
    if (-not (Test-Path $BackendDir)) { throw "No existe BackendDir: $BackendDir" }
    $backendCheck = Join-Path $BackendDir 'modules\faregas\routes\faregas.routes.js'
    if (-not (Test-Path $backendCheck)) { throw "Directorio no corresponde al backend FAREGAS: $BackendDir" }

    $yaInstalados = 0
    foreach ($item in $Manifiesto.archivosBackend) {
        $dst = Join-Path $BackendDir ($item.ruta.Replace('/', '\'))
        if ($item.accion -eq 'AGREGAR') {
            if (Test-Path $dst) {
                $h = Get-FileSha256Upper $dst
                if ($PermitirYaInstalado -and $h -eq $item.shaNuevo) {
                    $yaInstalados++
                } else {
                    throw "El archivo nuevo ya existe con hash inesperado: $($item.ruta) ($h)"
                }
            }
        } else {
            if (-not (Test-Path $dst)) { throw "Falta archivo esperado en AWS: $($item.ruta)" }
            $h = Get-FileSha256Upper $dst
            if ($h -eq $item.shaOriginal) {
                # Coincidencia exacta con baseline AWS certificado
            } elseif ($PermitirYaInstalado -and $h -eq $item.shaNuevo) {
                $yaInstalados++
            } else {
                throw "Incompatibilidad de versión en AWS para $($item.ruta). Esperado AWS: $($item.shaOriginal), Actual: $h"
            }
        }
    }

    if (Test-Path $EnvFile) {
        $envMap = Read-EnvMap $EnvFile
        foreach ($flagOff in @('NUBEFACT_ENVIAR_SUNAT', 'NUBEFACT_ENVIAR_CLIENTE', 'NUBEFACT_PRODUCTION_CONFIRMED')) {
            if ($envMap.ContainsKey($flagOff) -and $envMap[$flagOff].ToLowerInvariant() -eq 'true') {
                throw "BLOQUEO DE SEGURIDAD: $flagOff está en true en $EnvFile."
            }
        }
        $nfEnabled = if ($envMap.ContainsKey('NUBEFACT_ENABLED')) { $envMap['NUBEFACT_ENABLED'].ToLowerInvariant() } else { 'false' }
        Write-Host "Estado actual en ${EnvFile}: NUBEFACT_ENABLED=$nfEnabled (sin exponer secretos)." -ForegroundColor Yellow
    } else {
        Write-Host "Aviso: $EnvFile no existe en esta ruta (se verificará antes de activar)." -ForegroundColor Yellow
    }

    Write-Host "OK: Prevalidación AWS aprobada (coincidencia exacta 100%, ya instalados: $yaInstalados/$($Manifiesto.archivosBackend.Count))." -ForegroundColor Green
}

function Invoke-WithEnvFile([string]$Path, [scriptblock]$Action) {
    if (-not (Test-Path $Path)) { throw "No existe archivo de entorno: $Path" }
    $envMap = Read-EnvMap $Path
    $prev = @{}
    foreach ($k in $envMap.Keys) {
        $prev[$k] = [System.Environment]::GetEnvironmentVariable($k, 'Process')
        [System.Environment]::SetEnvironmentVariable($k, $envMap[$k], 'Process')
    }
    try {
        & $Action
    } finally {
        foreach ($k in $prev.Keys) {
            [System.Environment]::SetEnvironmentVariable($k, $prev[$k], 'Process')
        }
    }
}

if (-not (Test-Path $ManifiestoPath)) { throw "No se encontró MANIFIESTO.json en $ScriptDir" }
$Manifiesto = Get-Content -Path $ManifiestoPath -Raw -Encoding UTF8 | ConvertFrom-Json

switch ($Accion) {
    'VerificarPaquete' {
        Assert-PaqueteIntegro $Manifiesto
        break
    }

    'Prevalidar' {
        Assert-PaqueteIntegro $Manifiesto
        Test-PrevalidacionAws $Manifiesto -PermitirYaInstalado
        break
    }

    'Instalar' {
        if (-not $AutorizarCambio) {
            throw 'Instalación bloqueada: ejecute con -AutorizarCambio tras aprobar Prevalidar.'
        }
        Assert-PaqueteIntegro $Manifiesto
        Test-PrevalidacionAws $Manifiesto

        if (Test-Path $EnvFile) {
            $envMap = Read-EnvMap $EnvFile
            if ($envMap.ContainsKey('NUBEFACT_ENABLED') -and $envMap['NUBEFACT_ENABLED'].ToLowerInvariant() -eq 'true') {
                throw "BLOQUEO: NUBEFACT_ENABLED debe permanecer en false durante la instalación de código en $EnvFile."
            }
        }

        $stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
        $bDir = Join-Path $BackupRoot "NUBEFACT_DEMO_MULTISEDE_$stamp"
        New-Item -ItemType Directory -Path $bDir -Force | Out-Null

        $respaldoRegistro = @()
        foreach ($item in $Manifiesto.archivosBackend) {
            $dst = Join-Path $BackendDir ($item.ruta.Replace('/', '\'))
            if (Test-Path $dst) {
                $bDst = Join-Path $bDir ($item.ruta.Replace('/', '\'))
                New-Item -ItemType Directory -Path (Split-Path -Parent $bDst) -Force | Out-Null
                Copy-Item -Path $dst -Destination $bDst -Force
                $bh = Get-FileSha256Upper $bDst
                if ($bh -ne $item.shaOriginal) {
                    throw "Fallo al verificar respaldo de $($item.ruta)."
                }
                $respaldoRegistro += [pscustomobject]@{
                    ruta = $item.ruta
                    existia = $true
                    shaOriginal = $bh
                }
            } else {
                $respaldoRegistro += [pscustomobject]@{
                    ruta = $item.ruta
                    existia = $false
                    shaOriginal = $null
                }
            }
        }
        $respaldoRegistro | ConvertTo-Json -Depth 4 | Set-Content -Path (Join-Path $bDir 'RESPALDO_MANIFIESTO.json') -Encoding UTF8
        Write-Host "Respaldo verificado creado en: $bDir" -ForegroundColor Green

        foreach ($item in $Manifiesto.archivosBackend) {
            $src = Join-Path $ScriptDir (Join-Path 'backend' ($item.ruta.Replace('/', '\')))
            $dst = Join-Path $BackendDir ($item.ruta.Replace('/', '\'))
            New-Item -ItemType Directory -Path (Split-Path -Parent $dst) -Force | Out-Null
            Copy-Item -Path $src -Destination $dst -Force
            $nh = Get-FileSha256Upper $dst
            if ($nh -ne $item.shaNuevo) {
                throw "Fallo al verificar archivo instalado $($item.ruta). Ejecute Revertir con -BackupDir `"$bDir`"."
            }
        }

        if (Test-Path $NodeExe) {
            foreach ($item in $Manifiesto.archivosBackend) {
                $dst = Join-Path $BackendDir ($item.ruta.Replace('/', '\'))
                & $NodeExe --check $dst
                if ($LASTEXITCODE -ne 0) {
                    throw "Error de sintaxis Node.js en $($item.ruta). Ejecute Revertir con -BackupDir `"$bDir`"."
                }
            }
            Write-Host "OK: Sintaxis verificada con $NodeExe en los $($Manifiesto.archivosBackend.Count) archivos." -ForegroundColor Green
        } else {
            Write-Host "Aviso: NodeExe no localizado en $NodeExe; omitiendo --check local." -ForegroundColor Yellow
        }

        Write-Host 'INSTALACION COMPLETADA (NUBEFACT_ENABLED sigue en false). No se reinició ningun servicio automaticamente.' -ForegroundColor Green
        Write-Host "Para revertir: .\Instalar-FaregasDemoMultisede.ps1 -Accion Revertir -AutorizarCambio -BackupDir `"$bDir`"" -ForegroundColor Cyan
        break
    }

    'ConsultarCorrelativosDemo' {
        Assert-PaqueteIntegro $Manifiesto
        if (-not (Test-Path $NodeExe)) { throw "No existe Node.js en: $NodeExe" }
        $pkgPolicyJs = Join-Path $ScriptDir 'backend\modules\faregas\services\faregas-nubefact-demo.policy.js'
        $capturadorJs = Join-Path $ScriptDir 'Consultar-CorrelativosDemo.cjs'
        $nfJs = Join-Path $BackendDir 'services\integrations\nubefact.service.js'
        $guardJs = Join-Path $BackendDir 'modules\faregas\services\faregas-nubefact-correlativo-guard.service.js'
        $integrationsJs = Join-Path $BackendDir 'config\integrations.config.js'
        foreach ($reqPath in @($pkgPolicyJs, $capturadorJs, $nfJs, $guardJs, $integrationsJs)) {
            if (-not (Test-Path $reqPath)) { throw "Falta dependencia requerida para consulta aislada: $reqPath" }
        }
        Write-Host 'Consultando correlativos libres REALES en NubeFact DEMO (ejecución aislada con política del paquete, solo lectura, RUC 20521536463)...' -ForegroundColor Cyan
        Invoke-WithEnvFile $EnvFile {
            & $NodeExe $capturadorJs $pkgPolicyJs $BackendDir
            if ($LASTEXITCODE -ne 0) {
                throw 'No se pudieron verificar los correlativos libres en NubeFact DEMO.'
            }
        }
        break
    }

    'ValidarActivacion' {
        if (-not (Test-Path $NodeExe)) { throw "No existe Node.js en: $NodeExe" }
        $validatorJs = Join-Path $BackendDir 'config\environment-validator.js'
        $policyJs = Join-Path $BackendDir 'modules\faregas\services\faregas-nubefact-demo.policy.js'
        if (-not (Test-Path $validatorJs)) { throw "No existe validador en: $validatorJs" }
        if (-not (Test-Path $policyJs)) { throw "No existe política DEMO en: $policyJs" }

        Invoke-WithEnvFile $EnvFile {
            $probe = @"
const { validateEnvironment } = require(process.argv[1]);
const demo = require(process.argv[2]);
validateEnvironment();
let modo = 'AUTOMATICO_MULTISEDE';
let alcance = [];
if (demo.tienePlanSedesManual()) {
  modo = 'MANUAL_POR_SEDES_JSON';
  const plan = JSON.parse(process.env.FAREGAS_DEMO_SEDES_JSON || '{}');
  for (const s of Object.keys(plan)) {
    const cfg = demo.obtenerSedeDemo(s);
    demo.validarCredencialesDemo(demo.obtenerCredenciales(cfg.credencial, 'DEMO'));
    alcance.push(s);
  }
} else {
  const empresas = demo.empresasDemoAutorizadas();
  for (const emp of empresas) {
    demo.validarCredencialesDemo(demo.obtenerCredenciales(emp, 'DEMO'));
    alcance.push(emp);
  }
}
demo.validarConfiguracionDemo();
console.log(JSON.stringify({
  ok: true,
  modo,
  alcance,
  entorno: process.env.NUBEFACT_ENVIRONMENT,
  detraccion: process.env.NUBEFACT_DETRACCION_DECISION,
  enviarSunat: process.env.NUBEFACT_ENVIAR_SUNAT,
  enviarCliente: process.env.NUBEFACT_ENVIAR_CLIENTE
}));
"@
            $out = & $NodeExe -e $probe $validatorJs $policyJs 2>&1
            if ($LASTEXITCODE -ne 0) {
                throw "Validacion de activacion rechazada (sin exponer secretos): $out"
            }
            Write-Host "OK: Perfil DEMO compartido autorizado y consistente -> $out" -ForegroundColor Green
        }
        break
    }

    'Revertir' {
        if (-not $AutorizarCambio) {
            throw 'Reversión bloqueada: ejecute con -AutorizarCambio -BackupDir <ruta>.'
        }
        if (-not $BackupDir -or -not (Test-Path $BackupDir)) {
            throw "Debe indicar un -BackupDir válido. Actual: '$BackupDir'"
        }
        $bManPath = Join-Path $BackupDir 'RESPALDO_MANIFIESTO.json'
        if (-not (Test-Path $bManPath)) { throw "No existe RESPALDO_MANIFIESTO.json en $BackupDir" }
        $bMan = Get-Content -Path $bManPath -Raw -Encoding UTF8 | ConvertFrom-Json

        foreach ($entry in $bMan) {
            $dst = Join-Path $BackendDir ($entry.ruta.Replace('/', '\'))
            if ($entry.existia) {
                $bSrc = Join-Path $BackupDir ($entry.ruta.Replace('/', '\'))
                if (-not (Test-Path $bSrc)) { throw "Falta archivo en respaldo: $($entry.ruta)" }
                Copy-Item -Path $bSrc -Destination $dst -Force
                $rh = Get-FileSha256Upper $dst
                if ($rh -ne $entry.shaOriginal) {
                    throw "Hash de restauración no coincide para $($entry.ruta)."
                }
            } else {
                if (Test-Path $dst) {
                    Remove-Item -Path $dst -Force
                }
            }
        }
        Write-Host "REVERSION COMPLETADA Y VERIFICADA desde $BackupDir." -ForegroundColor Green
        break
    }
}

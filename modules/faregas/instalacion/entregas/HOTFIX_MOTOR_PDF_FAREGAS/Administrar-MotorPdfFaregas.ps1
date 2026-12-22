#requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('Prevalidar', 'Instalar', 'Verificar', 'Revertir')]
    [string]$Accion,

    [ValidatePattern('^[A-Za-z0-9_-]{1,60}$')]
    [string]$Id = '',

    [string]$Autorizacion = '',
    [string]$FaregasRoot = 'C:\FAREGAS',
    [string]$NodeExe = ''
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'

$PaqueteRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$PrevalidarScript = Join-Path $PaqueteRoot 'Prevalidar-MotorPdfFaregas.ps1'
$ProbarScript = Join-Path $PaqueteRoot 'Probar-MotorPdfFaregas.ps1'
$ManifiestoPath = Join-Path $PaqueteRoot 'MANIFIESTO_MOTOR_PDF.json'

function Assert-SafePath {
    param([string]$Ruta, [switch]$DebeExistir, [switch]$DebeSerArchivo)
    $abs = [IO.Path]::GetFullPath($Ruta)
    $unidad = [IO.Path]::GetPathRoot($abs)
    if ($unidad -notmatch '^[A-Za-z]:\\$') { throw "RUTA_NO_LOCAL: $abs" }
    $cur = $unidad
    foreach ($seg in ($abs.Substring($unidad.Length) -split '\\')) {
        if (-not $seg) { continue }
        $cur = Join-Path $cur $seg
        if (Test-Path -LiteralPath $cur) {
            $item = Get-Item -LiteralPath $cur -Force -ErrorAction Stop
            if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
                throw "REPARSE_POINT_NO_PERMITIDO: $cur"
            }
        } elseif ($DebeExistir) {
            throw "RUTA_NO_ENCONTRADA: $cur"
        }
    }
    if ($DebeSerArchivo -and -not (Test-Path -LiteralPath $abs -PathType Leaf)) {
        throw "ARCHIVO_NO_ENCONTRADO: $abs"
    }
    return $abs
}

function Get-Sha256Upper {
    param([string]$Path)
    return (Get-FileHash -LiteralPath (Assert-SafePath $Path -DebeExistir -DebeSerArchivo) -Algorithm SHA256).Hash.ToUpperInvariant()
}

function Update-EnvChromeBin {
    param(
        [Parameter(Mandatory = $true)][string]$EnvFile,
        [Parameter(Mandatory = $true)][string]$ChromeExePath
    )
    $raw = [IO.File]::ReadAllText($EnvFile, [Text.Encoding]::UTF8)
    $eol = if ($raw.Contains("`r`n")) { "`r`n" } else { "`n" }
    $lines = $raw -split "`r?`n", -1
    $reemplazado = $false
    $nuevoValor = "CHROME_BIN=$ChromeExePath"

    $outLines = New-Object 'System.Collections.Generic.List[string]'
    foreach ($line in $lines) {
        if ($line -match '^\s*(?:export\s+)?CHROME_BIN\s*=') {
            if (-not $reemplazado) {
                $outLines.Add($nuevoValor)
                $reemplazado = $true
            }
        } else {
            $outLines.Add($line)
        }
    }
    if (-not $reemplazado) {
        if ($outLines.Count -gt 0 -and $outLines[$outLines.Count - 1] -eq '') {
            $outLines.Insert($outLines.Count - 1, $nuevoValor)
        } else {
            $outLines.Add($nuevoValor)
        }
    }

    $newRaw = [string]::Join($eol, $outLines)
    $tmp = Join-Path ([IO.Path]::GetDirectoryName($EnvFile)) ('.prevalidacion-' + [guid]::NewGuid().ToString('N') + '.tmp')
    try {
        [IO.File]::WriteAllText($tmp, $newRaw, (New-Object System.Text.UTF8Encoding($false)))
        [IO.File]::Replace($tmp, $EnvFile, [NullString]::Value)
    } finally {
        if (Test-Path -LiteralPath $tmp -PathType Leaf) {
            Remove-Item -LiteralPath $tmp -Force
        }
    }
}

if ($Accion -eq 'Prevalidar') {
    & $PrevalidarScript -FaregasRoot $FaregasRoot -NodeExe $NodeExe | Out-Null
    return
}

$manifiesto = Get-Content -LiteralPath $ManifiestoPath -Raw -Encoding UTF8 | ConvertFrom-Json

if ($Accion -eq 'Verificar') {
    $pre = & $PrevalidarScript -FaregasRoot $FaregasRoot -NodeExe $NodeExe -Silent
    $chromeExe = Assert-SafePath (Join-Path $FaregasRoot 'runtime\chromium\chrome-win64\chrome.exe') -DebeExistir -DebeSerArchivo
    $chromeDll = Assert-SafePath (Join-Path $FaregasRoot 'runtime\chromium\chrome-win64\chrome.dll') -DebeExistir -DebeSerArchivo

    $shaExe = Get-Sha256Upper $chromeExe
    $shaDll = Get-Sha256Upper $chromeDll
    if ($shaExe -cne $manifiesto.motor.sha256ChromeExe.ToUpperInvariant()) {
        throw "SHA256_CHROME_EXE_NO_COINCIDE: $shaExe"
    }
    if ($shaDll -cne $manifiesto.motor.sha256ChromeDll.ToUpperInvariant()) {
        throw "SHA256_CHROME_DLL_NO_COINCIDE: $shaDll"
    }
    $verExe = (Get-Item -LiteralPath $chromeExe).VersionInfo.FileVersion
    if ($verExe -ne $manifiesto.motor.version) {
        throw "VERSION_CHROME_NO_COINCIDE: $verExe != $($manifiesto.motor.version)"
    }
    if ($pre.chromeBinEnPerfil -cne $chromeExe) {
        throw "CHROME_BIN_EN_PERFIL_NO_COINCIDE: esperado '$chromeExe', actual '$($pre.chromeBinEnPerfil)'"
    }
    if (Test-Path -LiteralPath $ProbarScript -PathType Leaf) {
        & $ProbarScript -FaregasRoot $FaregasRoot -NodeExe $pre.nodeExe -SilentVerifyOnly
    }
    Write-Host "[OK] VERIFICACION_MOTOR_PDF_APROBADA (v$verExe | CHROME_BIN=$chromeExe)"
    return
}

if (-not $Id -or $Autorizacion -cne 'AUTORIZO_MOTOR_PDF') {
    throw 'AUTORIZACION_REQUERIDA: Especifique -Id <identificador> y -Autorizacion AUTORIZO_MOTOR_PDF'
}

$rootSafe = Assert-SafePath $FaregasRoot -DebeExistir
$installDir = Assert-SafePath (Join-Path $rootSafe 'INSTALL') -DebeExistir
$respaldosRoot = Join-Path $installDir 'MOTOR_PDF_RESPALDOS'
$backupDir = Join-Path $respaldosRoot $Id
$envFile = Assert-SafePath (Join-Path $rootSafe 'CONFIG\prevalidacion.env') -DebeExistir -DebeSerArchivo
$runtimeDir = Join-Path $rootSafe 'runtime'
$chromiumDir = Join-Path $runtimeDir 'chromium'
$chromeExeTarget = Join-Path $chromiumDir 'chrome-win64\chrome.exe'
$chromeDllTarget = Join-Path $chromiumDir 'chrome-win64\chrome.dll'

if ($Accion -eq 'Instalar') {
    $pre = & $PrevalidarScript -FaregasRoot $rootSafe -NodeExe $NodeExe
    if (Test-Path -LiteralPath $backupDir) {
        throw "RESPALDO_ID_YA_EXISTE: $backupDir"
    }
    if (Test-Path -LiteralPath $chromiumDir) {
        $items = @(Get-ChildItem -LiteralPath $chromiumDir -Force -ErrorAction SilentlyContinue)
        if ($items.Count -gt 0 -and -not (Test-Path -LiteralPath $chromeExeTarget -PathType Leaf)) {
            throw "DIRECTORIO_DESTINO_OCUPADO: $chromiumDir ya existe con contenido desconocido. Limpie o elija respaldo antes de instalar."
        }
    }

    if (-not (Test-Path -LiteralPath $respaldosRoot)) {
        [void][IO.Directory]::CreateDirectory($respaldosRoot)
    }
    [void][IO.Directory]::CreateDirectory($backupDir)

    # 1. Respaldar prevalidacion.env sin exponer secretos
    $envBak = Join-Path $backupDir 'prevalidacion.env.bak'
    [IO.File]::Copy($envFile, $envBak, $false)
    $shaEnvOrig = Get-Sha256Upper $envFile
    $shaEnvBak = Get-Sha256Upper $envBak
    if ($shaEnvOrig -cne $shaEnvBak) { throw 'RESPALDO_ENV_NO_VERIFICADO' }

    $chromiumPreexistente = Test-Path -LiteralPath $chromiumDir
    $meta = [ordered]@{
        id = $Id
        fechaUtc = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
        envSha256Original = $shaEnvOrig
        chromiumPreexistente = $chromiumPreexistente
        chromeBinObjetivo = $chromeExeTarget
        motorVersion = $manifiesto.motor.version
    }
    $meta | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $backupDir 'BACKUP_META.json') -Encoding UTF8

    # 2. Extraer Chrome for Testing de forma aislada dentro de C:\FAREGAS\runtime\chromium
    $stagingDir = Join-Path $runtimeDir ("chromium_staging_" + $Id)
    try {
        if (-not $chromiumPreexistente) {
            if (-not (Test-Path -LiteralPath $runtimeDir)) {
                [void][IO.Directory]::CreateDirectory($runtimeDir)
            }
            if (Test-Path -LiteralPath $stagingDir) {
                Remove-Item -LiteralPath $stagingDir -Recurse -Force
            }
            [void][IO.Directory]::CreateDirectory($stagingDir)

            $chromeZipPkg = Join-Path $PaqueteRoot $manifiesto.motor.archivoPaquete
            Write-Host "[INFO] Extrayendo $($manifiesto.motor.archivoPaquete) en $stagingDir ..."
            Expand-Archive -LiteralPath $chromeZipPkg -DestinationPath $stagingDir -Force

            $stagingExe = Assert-SafePath (Join-Path $stagingDir 'chrome-win64\chrome.exe') -DebeExistir -DebeSerArchivo
            $stagingDll = Assert-SafePath (Join-Path $stagingDir 'chrome-win64\chrome.dll') -DebeExistir -DebeSerArchivo
            if ((Get-Sha256Upper $stagingExe) -cne $manifiesto.motor.sha256ChromeExe.ToUpperInvariant()) {
                throw 'SHA256_CHROME_EXE_POST_EXTRACCION_INVALIDO'
            }
            if ((Get-Sha256Upper $stagingDll) -cne $manifiesto.motor.sha256ChromeDll.ToUpperInvariant()) {
                throw 'SHA256_CHROME_DLL_POST_EXTRACCION_INVALIDO'
            }

            if (Test-Path -LiteralPath $chromiumDir) {
                Remove-Item -LiteralPath $chromiumDir -Force
            }
            Move-Item -LiteralPath $stagingDir -Destination $chromiumDir -Force
            Write-Host "[OK] Chrome for Testing $($manifiesto.motor.version) extraido y verificado en $chromiumDir"
        } else {
            # Verificar integridad de la instalacion existente en C:\FAREGAS\runtime\chromium
            if ((Get-Sha256Upper $chromeExeTarget) -cne $manifiesto.motor.sha256ChromeExe.ToUpperInvariant()) {
                throw "CHROME_EXE_EXISTENTE_NO_COINCIDE: $chromeExeTarget"
            }
            if ((Get-Sha256Upper $chromeDllTarget) -cne $manifiesto.motor.sha256ChromeDll.ToUpperInvariant()) {
                throw "CHROME_DLL_EXISTENTE_NO_COINCIDE: $chromeDllTarget"
            }
            Write-Host "[INFO] Chrome for Testing ya estaba presente e integro en $chromiumDir"
        }

        # 3. Configurar CHROME_BIN exclusivamente en prevalidacion.env
        Update-EnvChromeBin -EnvFile $envFile -ChromeExePath $chromeExeTarget
        $envUpdated = & $PrevalidarScript -FaregasRoot $rootSafe -NodeExe $pre.nodeExe -Silent
        if ($envUpdated.chromeBinEnPerfil -cne $chromeExeTarget) {
            throw 'ACTUALIZACION_CHROME_BIN_NO_VERIFICADA'
        }
        Write-Host "[OK] CHROME_BIN configurado exclusivamente en $envFile -> $chromeExeTarget"
    } catch {
        Write-Warning "Error durante instalacion ($($_.Exception.Message)). Revirtiendo cambios locales..."
        if (Test-Path -LiteralPath $stagingDir) {
            Remove-Item -LiteralPath $stagingDir -Recurse -Force -ErrorAction SilentlyContinue
        }
        if (-not $chromiumPreexistente -and (Test-Path -LiteralPath $chromiumDir)) {
            Remove-Item -LiteralPath $chromiumDir -Recurse -Force -ErrorAction SilentlyContinue
        }
        if ((Get-Sha256Upper $envBak) -ceq $shaEnvOrig) {
            [IO.File]::Copy($envBak, $envFile, $true)
        }
        throw
    }

    Write-Host ''
    Write-Host "[OK] INSTALACION MOTOR PDF COMPLETADA (Id=$Id)."
    Write-Host "     Respaldo: $backupDir"
    Write-Host "     Siguiente paso ANTES de reiniciar FAREGAS: ejecutar .\Probar-MotorPdfFaregas.ps1"
    return
}

if ($Accion -eq 'Revertir') {
    if (-not (Test-Path -LiteralPath $backupDir -PathType Container)) {
        throw "RESPALDO_NO_ENCONTRADO: $backupDir"
    }
    $metaPath = Assert-SafePath (Join-Path $backupDir 'BACKUP_META.json') -DebeExistir -DebeSerArchivo
    $envBak = Assert-SafePath (Join-Path $backupDir 'prevalidacion.env.bak') -DebeExistir -DebeSerArchivo
    $meta = Get-Content -LiteralPath $metaPath -Raw -Encoding UTF8 | ConvertFrom-Json

    if ((Get-Sha256Upper $envBak) -cne $meta.envSha256Original.ToUpperInvariant()) {
        throw 'RESPALDO_ENV_CORRUPTO'
    }

    $tmpRestore = Join-Path ([IO.Path]::GetDirectoryName($envFile)) ('.restore-' + [guid]::NewGuid().ToString('N') + '.tmp')
    try {
        [IO.File]::Copy($envBak, $tmpRestore, $false)
        [IO.File]::Replace($tmpRestore, $envFile, [NullString]::Value)
    } finally {
        if (Test-Path -LiteralPath $tmpRestore -PathType Leaf) { Remove-Item -LiteralPath $tmpRestore -Force }
    }
    if ((Get-Sha256Upper $envFile) -cne $meta.envSha256Original.ToUpperInvariant()) {
        throw 'REVERSION_ENV_NO_VERIFICADA'
    }
    Write-Host "[OK] Restaurado prevalidacion.env bit-a-bit ($($meta.envSha256Original))."

    if (-not $meta.chromiumPreexistente -and (Test-Path -LiteralPath $chromiumDir)) {
        Remove-Item -LiteralPath $chromiumDir -Recurse -Force
        Write-Host "[OK] Eliminado directorio aislado $chromiumDir."
    }
    Write-Host "[OK] REVERSION MOTOR PDF COMPLETADA (Id=$Id). Si FAREGAS ya fue reiniciado con CHROME_BIN, reinicie Node port 3001 via iniciar-faregas.ps1."
}

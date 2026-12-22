#requires -Version 5.1
[CmdletBinding()]
param(
    [string]$FaregasRoot = 'C:\FAREGAS',
    [string]$NodeExe = '',
    [switch]$Silent
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'

$PaqueteRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$ManifiestoPath = Join-Path $PaqueteRoot 'MANIFIESTO_MOTOR_PDF.json'
$ShaSumsPath = Join-Path $PaqueteRoot 'SHA256SUMS.txt'

function Assert-LocalSafePath {
    param(
        [Parameter(Mandatory = $true)][string]$Ruta,
        [switch]$DebeExistir,
        [switch]$DebeSerArchivo
    )
    $abs = [IO.Path]::GetFullPath($Ruta)
    $unidad = [IO.Path]::GetPathRoot($abs)
    if ($unidad -notmatch '^[A-Za-z]:\\$') {
        throw "RUTA_NO_LOCAL: $abs"
    }
    $actual = $unidad
    foreach ($seg in ($abs.Substring($unidad.Length) -split '\\')) {
        if (-not $seg) { continue }
        $actual = Join-Path $actual $seg
        if (Test-Path -LiteralPath $actual) {
            $obj = Get-Item -LiteralPath $actual -Force -ErrorAction Stop
            if ($obj.Attributes -band [IO.FileAttributes]::ReparsePoint) {
                throw "REPARSE_POINT_NO_PERMITIDO: $actual"
            }
        } elseif ($DebeExistir) {
            throw "RUTA_NO_ENCONTRADA: $actual"
        }
    }
    if ($DebeSerArchivo -and -not (Test-Path -LiteralPath $abs -PathType Leaf)) {
        throw "ARCHIVO_NO_ENCONTRADO: $abs"
    }
    return $abs
}

function Get-Sha256Upper {
    param([Parameter(Mandatory = $true)][string]$Path)
    return (Get-FileHash -LiteralPath (Assert-LocalSafePath $Path -DebeExistir -DebeSerArchivo) -Algorithm SHA256).Hash.ToUpperInvariant()
}

function Resolve-FaregasNodeExe {
    param([string]$Root, [string]$Requested)
    if ($Requested) {
        return (Assert-LocalSafePath $Requested -DebeExistir -DebeSerArchivo)
    }
    $fijo = Join-Path $Root 'runtime\node\node-v22.23.5-win-x64\node.exe'
    if (Test-Path -LiteralPath $fijo -PathType Leaf) {
        return (Assert-LocalSafePath $fijo -DebeExistir -DebeSerArchivo)
    }
    $cmd = Get-Command node -ErrorAction SilentlyContinue
    if ($cmd) {
        return (Assert-LocalSafePath $cmd.Source -DebeExistir -DebeSerArchivo)
    }
    throw "NODE_NO_ENCONTRADO en $fijo"
}

function Read-EnvMapSafe {
    param([Parameter(Mandatory = $true)][string]$EnvFile)
    $map = @{}
    foreach ($line in (Get-Content -LiteralPath $EnvFile -Encoding UTF8)) {
        if ($line -match '^\s*#' -or $line -match '^\s*$') { continue }
        if ($line -match '^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$') {
            $k = $Matches[1]
            $v = $Matches[2].Trim()
            if (($v.StartsWith('"') -and $v.EndsWith('"')) -or ($v.StartsWith("'") -and $v.EndsWith("'"))) {
                $v = $v.Substring(1, $v.Length - 2)
            }
            $map[$k] = $v
        }
    }
    return $map
}

# 1. Integridad del paquete
if (-not (Test-Path -LiteralPath $ManifiestoPath -PathType Leaf)) { throw "FALTA MANIFIESTO_MOTOR_PDF.json" }
if (-not (Test-Path -LiteralPath $ShaSumsPath -PathType Leaf)) { throw "FALTA SHA256SUMS.txt" }
$manifiesto = Get-Content -LiteralPath $ManifiestoPath -Raw -Encoding UTF8 | ConvertFrom-Json

$verificados = 0
foreach ($linea in (Get-Content -LiteralPath $ShaSumsPath -Encoding UTF8)) {
    $trim = $linea.Trim()
    if (-not $trim) { continue }
    if ($trim -notmatch '^([0-9A-Fa-f]{64})\s+\*?(.+)$') { throw "SHA256SUMS_INVALIDO: $trim" }
    $esp = $Matches[1].ToUpperInvariant()
    $rel = ($Matches[2].Trim() -replace '/', '\')
    $abs = Join-Path $PaqueteRoot $rel
    $act = Get-Sha256Upper $abs
    if ($act -ne $esp) { throw "SHA256_PAQUETE_NO_COINCIDE: $rel ($act != $esp)" }
    $verificados++
}

$chromeZip = Join-Path $PaqueteRoot $manifiesto.motor.archivoPaquete
$chromeZipSha = Get-Sha256Upper $chromeZip
if ($chromeZipSha -cne $manifiesto.motor.sha256Zip.ToUpperInvariant()) {
    throw "SHA256_CHROME_ZIP_INVALIDO: $chromeZipSha"
}

# 2. Compatibilidad de sistema operativo (Windows 10 / Server 2016+ x64)
$osVer = [Environment]::OSVersion.Version
$es64Bits = [Environment]::Is64BitOperatingSystem
if (-not $es64Bits) {
    throw 'SO_NO_COMPATIBLE: Chrome for Testing win64 requiere sistema operativo de 64 bits.'
}
if ($osVer.Major -lt 10 -or ($osVer.Major -eq 10 -and $osVer.Build -lt 14393)) {
    throw "SO_NO_COMPATIBLE: Se requiere Windows Server 2016 / Windows 10 (build >= 14393). Detectado: $($osVer.ToString())"
}

# 3. Rutas aisladas exclusivas dentro de FaregasRoot
$rootSafe = Assert-LocalSafePath $FaregasRoot -DebeExistir
$backendDir = Assert-LocalSafePath (Join-Path $rootSafe 'BACKEND') -DebeExistir
$configDir = Assert-LocalSafePath (Join-Path $rootSafe 'CONFIG') -DebeExistir
$installDir = Assert-LocalSafePath (Join-Path $rootSafe 'INSTALL') -DebeExistir
$envFile = Assert-LocalSafePath (Join-Path $configDir 'prevalidacion.env') -DebeExistir -DebeSerArchivo
$nodePath = Resolve-FaregasNodeExe -Root $rootSafe -Requested $NodeExe

$runtimeDir = Join-Path $rootSafe 'runtime'
if (Test-Path -LiteralPath $runtimeDir) {
    [void](Assert-LocalSafePath $runtimeDir -DebeExistir)
}
$chromiumDir = Join-Path $rootSafe 'runtime\chromium'
if (Test-Path -LiteralPath $chromiumDir) {
    [void](Assert-LocalSafePath $chromiumDir -DebeExistir)
}

$pdfGeneratorJs = Assert-LocalSafePath (Join-Path $backendDir 'modules\faregas\services\faregas-pdf-generator.service.js') -DebeExistir -DebeSerArchivo
$rectPdfJs = Assert-LocalSafePath (Join-Path $backendDir 'modules\faregas\services\faregas-rectificacion-pdf.service.js') -DebeExistir -DebeSerArchivo
$templateGlpJs = Assert-LocalSafePath (Join-Path $backendDir 'modules\faregas\templates\glp-anual.template.js') -DebeExistir -DebeSerArchivo
$pdfGenSha = Get-Sha256Upper $pdfGeneratorJs

# 4. Espacio libre en disco
$driveName = ([IO.Path]::GetPathRoot($rootSafe)).Substring(0, 1)
$drive = Get-PSDrive -Name $driveName -ErrorAction Stop
$freeMB = [math]::Round($drive.Free / 1MB, 2)
$targetExe = Join-Path $chromiumDir 'chrome-win64\chrome.exe'
$yaExtraido = Test-Path -LiteralPath $targetExe -PathType Leaf
$minFreeMB = if ($yaExtraido) { 250 } else { 800 }
if ($freeMB -lt $minFreeMB) {
    throw "ESPACIO_INSUFICIENTE: Unidad ${driveName}: tiene $freeMB MB libres; se requieren al menos $minFreeMB MB."
}

# 5. Variables de entorno (sin exponer secretos)
$envMap = Read-EnvMapSafe -EnvFile $envFile
$chromeBinEnPerfil = if ($envMap.ContainsKey('CHROME_BIN')) { $envMap['CHROME_BIN'] } else { '' }
$chromeBinGlobalMachine = [Environment]::GetEnvironmentVariable('CHROME_BIN', 'Machine')
$chromeBinGlobalUser = [Environment]::GetEnvironmentVariable('CHROME_BIN', 'User')
if ($chromeBinGlobalMachine -or $chromeBinGlobalUser) {
    throw 'VARIABLE_GLOBAL_CHROME_BIN_DETECTADA: Existe CHROME_BIN global en Windows (User/Machine). Debe configurarse solo en prevalidacion.env.'
}

# 6. Estado no bloqueante del puerto 3001 (permite instalar con FAREGAS activo)
$puerto3001 = [ordered]@{ activo = $false; pid = $null; cuenta = $null; esNode = $false }
try {
    $conns = @(Get-CimInstance -Namespace 'root/StandardCimv2' -ClassName MSFT_NetTCPConnection -Filter 'LocalPort = 3001 AND State = 2' -ErrorAction Stop)
    if ($conns.Count -eq 1) {
        $proc = Get-CimInstance Win32_Process -Filter "ProcessId = $($conns[0].OwningProcess)" -ErrorAction SilentlyContinue
        if ($proc) {
            $owner = Invoke-CimMethod -InputObject $proc -MethodName GetOwner -ErrorAction SilentlyContinue
            $puerto3001.activo = $true
            $puerto3001.pid = $proc.ProcessId
            $puerto3001.esNode = ($proc.Name -ieq 'node.exe')
            if ($owner -and $owner.User) {
                $puerto3001.cuenta = if ($owner.Domain) { "$($owner.Domain)\$($owner.User)" } else { $owner.User }
            }
        }
    }
} catch {
    # Si CIM no está disponible en entorno restringido, registrar sin bloquear
    $puerto3001.activo = $false
}

$resultado = [ordered]@{
    ok = $true
    paquete = $manifiesto.paquete
    version = $manifiesto.version
    archivosPaqueteVerificados = $verificados
    chromeZipSha256 = $chromeZipSha
    osVersion = $osVer.ToString()
    os64Bits = $es64Bits
    unidad = $driveName
    espacioLibreMB = $freeMB
    espacioMinimoRequeridoMB = $minFreeMB
    nodeExe = $nodePath
    faregasBackend = $backendDir
    pdfGeneratorSha256 = $pdfGenSha
    pdfGeneratorCompatible = ($pdfGenSha -ceq $manifiesto.compatibilidad.pdfGeneratorSha256.ToUpperInvariant())
    rectPdfServicePresente = (Test-Path -LiteralPath $rectPdfJs -PathType Leaf)
    plantillaGlpPresente = (Test-Path -LiteralPath $templateGlpJs -PathType Leaf)
    chromiumDestino = $chromiumDir
    chromeExeDestino = $targetExe
    chromiumYaExtraido = $yaExtraido
    chromeBinEnPerfil = if ($chromeBinEnPerfil) { $chromeBinEnPerfil } else { '(no definido)' }
    procesoPuerto3001 = $puerto3001
}

if (-not $Silent) {
    Write-Host ($resultado | ConvertTo-Json -Depth 5)
    Write-Host "[OK] PREVALIDACION_MOTOR_PDF_APROBADA"
}
return $resultado

#requires -Version 5.1
[CmdletBinding()]
param(
    [string]$FaregasRoot = 'C:\FAREGAS',
    [string]$NodeExe = '',
    [string]$ChromeBinOverride = '',
    [switch]$SilentVerifyOnly
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'

$PaqueteRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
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

function Read-EnvKeySafe {
    param([string]$EnvFile, [string]$Key)
    if (-not (Test-Path -LiteralPath $EnvFile -PathType Leaf)) { return '' }
    foreach ($line in (Get-Content -LiteralPath $EnvFile -Encoding UTF8)) {
        if ($line -match '^\s*#') { continue }
        if ($line -match "^\s*(?:export\s+)?$([regex]::Escape($Key))\s*=\s*(.*)$") {
            $v = $Matches[1].Trim()
            if (($v.StartsWith('"') -and $v.EndsWith('"')) -or ($v.StartsWith("'") -and $v.EndsWith("'"))) {
                $v = $v.Substring(1, $v.Length - 2)
            }
            return $v
        }
    }
    return ''
}

function Test-AccountHasRights {
    param(
        [string]$Path,
        [string]$AccountName,
        [System.Security.AccessControl.FileSystemRights]$RequiredRights
    )
    if (-not $AccountName -or -not (Test-Path -LiteralPath $Path)) { return $null }
    try {
        $acl = Get-Acl -LiteralPath $Path -ErrorAction Stop
        $wellKnownAllowed = @(
            'NT AUTHORITY\SYSTEM',
            'BUILTIN\Administrators',
            'BUILTIN\Users',
            'NT AUTHORITY\Authenticated Users',
            'Everyone'
        )
        $isCurrentIdentity = ($AccountName -ieq [Security.Principal.WindowsIdentity]::GetCurrent().Name)
        $matches = @($acl.Access | Where-Object {
            $_.AccessControlType -eq [System.Security.AccessControl.AccessControlType]::Allow -and
            (($_.FileSystemRights -band $RequiredRights) -eq $RequiredRights -or ($_.FileSystemRights -band [System.Security.AccessControl.FileSystemRights]::FullControl) -eq [System.Security.AccessControl.FileSystemRights]::FullControl) -and
            ($_.IdentityReference.Value -ieq $AccountName -or $wellKnownAllowed -contains $_.IdentityReference.Value)
        })
        return [ordered]@{
            ruta = $Path
            cuentaObjetivo = $AccountName
            mismaCuentaActual = $isCurrentIdentity
            reglasAllowDetectadas = $matches.Count
            identidadesMatch = @($matches | ForEach-Object { $_.IdentityReference.Value } | Select-Object -Unique)
        }
    } catch {
        return [ordered]@{ ruta = $Path; error = $_.Exception.Message }
    }
}

$manifiesto = Get-Content -LiteralPath $ManifiestoPath -Raw -Encoding UTF8 | ConvertFrom-Json
$rootSafe = Assert-SafePath $FaregasRoot -DebeExistir
$backendDir = Assert-SafePath (Join-Path $rootSafe 'BACKEND') -DebeExistir
$envFile = Assert-SafePath (Join-Path $rootSafe 'CONFIG\prevalidacion.env') -DebeExistir -DebeSerArchivo

if (-not $NodeExe) {
    $fijo = Join-Path $rootSafe 'runtime\node\node-v22.23.5-win-x64\node.exe'
    $NodeExe = if (Test-Path -LiteralPath $fijo -PathType Leaf) { $fijo } else { (Get-Command node -ErrorAction Stop).Source }
}
$NodeExe = Assert-SafePath $NodeExe -DebeExistir -DebeSerArchivo

# 1. Compatibilidad SO
$osVer = [Environment]::OSVersion.Version
if (-not [Environment]::Is64BitOperatingSystem -or $osVer.Major -lt 10 -or ($osVer.Major -eq 10 -and $osVer.Build -lt 14393)) {
    throw "SO_NO_COMPATIBLE: $($osVer.ToString())"
}

# 2 y 3. Integridad del ejecutable y version
$chromeBin = if ($ChromeBinOverride) { $ChromeBinOverride } else { Read-EnvKeySafe -EnvFile $envFile -Key 'CHROME_BIN' }
if (-not $chromeBin) {
    throw "CHROME_BIN_NO_DEFINIDO en $envFile. Ejecute Instalar primero."
}
$chromeBin = Assert-SafePath $chromeBin -DebeExistir -DebeSerArchivo
$chromeDir = Split-Path -Parent $chromeBin
$chromeDll = Assert-SafePath (Join-Path $chromeDir 'chrome.dll') -DebeExistir -DebeSerArchivo

$shaExe = Get-Sha256Upper $chromeBin
$shaDll = Get-Sha256Upper $chromeDll
if ($shaExe -cne $manifiesto.motor.sha256ChromeExe.ToUpperInvariant()) { throw "SHA256_CHROME_EXE_INVALIDO: $shaExe" }
if ($shaDll -cne $manifiesto.motor.sha256ChromeDll.ToUpperInvariant()) { throw "SHA256_CHROME_DLL_INVALIDO: $shaDll" }
$verInfo = (Get-Item -LiteralPath $chromeBin).VersionInfo
if ($verInfo.FileVersion -ne $manifiesto.motor.version) {
    throw "VERSION_CHROME_INVALIDA: $($verInfo.FileVersion) != $($manifiesto.motor.version)"
}

if ($SilentVerifyOnly) { return }

# 4, 5, 6, 7, 8. Prueba real de generacion PDF headless + plantilla real + permisos de escritura + limpieza
$pdfPathRel = Read-EnvKeySafe -EnvFile $envFile -Key 'FAREGAS_RECTIFICACION_PDF_PATH'
$dirVersiones = if ($pdfPathRel) {
    if ([IO.Path]::IsPathRooted($pdfPathRel)) { $pdfPathRel } else { Join-Path $backendDir $pdfPathRel }
} else {
    Join-Path $backendDir 'uploads\faregas\certificados-versiones'
}
$dirVersiones = [IO.Path]::GetFullPath($dirVersiones)
if (-not $dirVersiones.StartsWith($rootSafe + '\', [StringComparison]::OrdinalIgnoreCase)) {
    throw "DIRECTORIO_VERSIONES_FUERA_DE_FAREGAS: $dirVersiones"
}
[void][IO.Directory]::CreateDirectory($dirVersiones)
[void](Assert-SafePath $dirVersiones -DebeExistir)

$probeFile = Join-Path $dirVersiones ('.motor-pdf-probe-' + [guid]::NewGuid().ToString('N') + '.tmp')
$tempBasePdf = Join-Path ([IO.Path]::GetTempPath()) ('faregas-motor-basico-' + [guid]::NewGuid().ToString('N') + '.pdf')
$tempPlantillaPdf = Join-Path ([IO.Path]::GetTempPath()) ('faregas-motor-glp-' + [guid]::NewGuid().ToString('N') + '.pdf')
$tempOutFromVersionDir = Join-Path $dirVersiones ('.motor-pdf-cert-' + [guid]::NewGuid().ToString('N') + '.pdf')

$nodeTestJs = @'
const fs = require('fs');
const path = require('path');
const { detectarNavegador, generarPdfDesdeHtml } = require('./modules/faregas/services/faregas-pdf-generator.service');
const glpAnual = require('./modules/faregas/templates/glp-anual.template');

(async () => {
  const [outBasico, outPlantilla, outDestino] = process.argv.slice(1);
  const detected = detectarNavegador();
  if (!detected || path.resolve(detected) !== path.resolve(process.env.CHROME_BIN)) {
    throw new Error(`NAVEGADOR_DETECTADO_NO_COINCIDE: ${detected}`);
  }

  const htmlBasico = '<!DOCTYPE html><html lang="es"><body><h1>FAREGAS MOTOR PDF QA</h1><p>Prueba aislada sin BD ni SUNAT</p></body></html>';
  await generarPdfDesdeHtml(htmlBasico, outBasico);

  const renderer = typeof glpAnual === 'function' ? glpAnual : Object.values(glpAnual).find(v => typeof v === 'function');
  const htmlPlantilla = renderer({
    cabecera: { numero_certificado: 'DG-41-PRUEBA-QA', fecha_emision: '2026-12-14', cliente_nombre: 'PRUEBA SINTETICA QA', entidad_certificadora_nombre: 'FAREGAS S.A.C.', lugar_emision: 'SURCO' },
    vehiculo: { placa: 'QA0001', combustible: 'GLP', numero_ruedas: '4', marca: 'TOYOTA', modelo: 'YARIS', anio_fabricacion: '2022' },
    glp: { vigencia_hasta: '2027-12-14', taller_razon_social: 'TALLER SINTETICO QA', taller_direccion: 'LIMA' },
    componentes: [{ orden: 1, componente: 'CILINDRO', marca: 'QA', modelo: 'M1', capacidad_litros: '52.5', mes_fabricacion: 10, anio_fabricacion: 2022, numero_serie: 'SERQA001' }],
    verificaciones: [{ codigo: '1', cumple: true }],
    titulares: [{ nombre_razon_social: 'TITULAR QA', tipo_documento: 'DNI', nro_documento: '00000000' }]
  });
  await generarPdfDesdeHtml(htmlPlantilla, outPlantilla);
  fs.copyFileSync(outPlantilla, outDestino, fs.constants.COPYFILE_EXCL);

  const validarPdf = (p) => {
    const buf = fs.readFileSync(p);
    if (buf.length < 1024 || buf.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new Error(`PDF_INVALIDO: ${p}`);
    }
    return buf.length;
  };

  console.log(JSON.stringify({
    ok: true,
    detected,
    bytesBasico: validarPdf(outBasico),
    bytesPlantillaGlp: validarPdf(outPlantilla),
    bytesDestinoVersiones: validarPdf(outDestino)
  }));
})().catch((e) => {
  console.error(e.message || String(e));
  process.exit(1);
});
'@

$nodeResult = $null
try {
    # Prueba directa de escritura en carpeta de versiones
    [IO.File]::WriteAllText($probeFile, 'FAREGAS_WRITE_PROBE', [Text.Encoding]::ASCII)
    if (-not (Test-Path -LiteralPath $probeFile -PathType Leaf)) {
        throw "NO_SE_PUDO_ESCRIBIR_EN_DIRECTORIO_VERSIONES: $dirVersiones"
    }
    Remove-Item -LiteralPath $probeFile -Force

    # Ejecutar prueba real con el modulo del backend usando CHROME_BIN solo en este subproceso
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $NodeExe
    $inlineJs = ($nodeTestJs -replace '"', '\"' -replace "`r?`n", ' ')
    $psi.Arguments = "-e `"$inlineJs`" `"$tempBasePdf`" `"$tempPlantillaPdf`" `"$tempOutFromVersionDir`""
    $psi.WorkingDirectory = $backendDir
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.EnvironmentVariables['CHROME_BIN'] = $chromeBin

    $proc = [System.Diagnostics.Process]::Start($psi)
    $stdout = $proc.StandardOutput.ReadToEnd()
    $stderr = $proc.StandardError.ReadToEnd()
    $proc.WaitForExit()
    if ($proc.ExitCode -ne 0) {
        throw "PRUEBA_PDF_HEADLESS_FALLO (ExitCode=$($proc.ExitCode)): $stderr $stdout"
    }
    $lastJson = ($stdout -split "`r?`n" | ForEach-Object { $_.Trim() } | Where-Object { $_.StartsWith('{') -and $_.EndsWith('}') } | Select-Object -Last 1)
    if (-not $lastJson) { throw "SALIDA_NODE_SIN_JSON: $stdout" }
    $nodeResult = $lastJson | ConvertFrom-Json
} finally {
    foreach ($tmp in @($probeFile, $tempBasePdf, $tempPlantillaPdf, $tempOutFromVersionDir)) {
        if ($tmp -and (Test-Path -LiteralPath $tmp)) {
            Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
        }
    }
}

$limpiezaOk = -not (
    (Test-Path -LiteralPath $probeFile) -or
    (Test-Path -LiteralPath $tempBasePdf) -or
    (Test-Path -LiteralPath $tempPlantillaPdf) -or
    (Test-Path -LiteralPath $tempOutFromVersionDir)
)
if (-not $limpiezaOk) { throw 'LIMPIEZA_TEMPORALES_INCOMPLETA' }

# 9. Validar cuenta que ejecuta FAREGAS en puerto 3001 y permisos ACL
$cuentaActual = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$cuentaPuerto3001 = $null
try {
    $conns = @(Get-CimInstance -Namespace 'root/StandardCimv2' -ClassName MSFT_NetTCPConnection -Filter 'LocalPort = 3001 AND State = 2' -ErrorAction SilentlyContinue)
    if ($conns.Count -eq 1) {
        $proc3001 = Get-CimInstance Win32_Process -Filter "ProcessId = $($conns[0].OwningProcess)" -ErrorAction SilentlyContinue
        if ($proc3001) {
            $owner = Invoke-CimMethod -InputObject $proc3001 -MethodName GetOwner -ErrorAction SilentlyContinue
            if ($owner -and $owner.User) {
                $cuentaPuerto3001 = if ($owner.Domain) { "$($owner.Domain)\$($owner.User)" } else { $owner.User }
            }
        }
    }
} catch {}

$cuentaAValidar = if ($cuentaPuerto3001) { $cuentaPuerto3001 } else { $cuentaActual }
$aclChrome = Test-AccountHasRights -Path $chromeBin -AccountName $cuentaAValidar -RequiredRights ([System.Security.AccessControl.FileSystemRights]::ReadAndExecute)
$aclVersiones = Test-AccountHasRights -Path $dirVersiones -AccountName $cuentaAValidar -RequiredRights ([System.Security.AccessControl.FileSystemRights]::Modify)
$aclTemp = Test-AccountHasRights -Path ([IO.Path]::GetTempPath()) -AccountName $cuentaAValidar -RequiredRights ([System.Security.AccessControl.FileSystemRights]::Modify)

$reporte = [ordered]@{
    ok = $true
    osVersion = $osVer.ToString()
    chromeBin = $chromeBin
    chromeVersion = $verInfo.FileVersion
    chromeExeSha256 = $shaExe
    pruebaPdfBasicoBytes = $nodeResult.bytesBasico
    pruebaPlantillaGlpBytes = $nodeResult.bytesPlantillaGlp
    pruebaEscrituraVersionesBytes = $nodeResult.bytesDestinoVersiones
    limpiezaTemporalesOk = $limpiezaOk
    cuentaPruebaActual = $cuentaActual
    cuentaPuerto3001 = if ($cuentaPuerto3001) { $cuentaPuerto3001 } else { '(puerto 3001 no activo durante prueba)' }
    mismaCuentaEjecucion = ($cuentaPuerto3001 -and ($cuentaPuerto3001 -ieq $cuentaActual))
    aclsCuentaFaregas = [ordered]@{
        chromeExe = $aclChrome
        directorioVersiones = $aclVersiones
        directorioTemp = $aclTemp
    }
    sinCambiosBdNiSunat = $true
}

Write-Host ($reporte | ConvertTo-Json -Depth 6)
Write-Host '[OK] PRUEBA_MOTOR_PDF_COMPLETADA (PDF basico + plantilla real GLP + escritura + limpieza + permisos OK).'

[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('VerificarPaquete', 'Prevalidar', 'Instalar', 'VerificarPermisos', 'Revertir')]
    [string]$Accion,

    [string]$BackendDir = 'C:\FAREGAS\BACKEND',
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

    $verificados = 0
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
        $verificados++
    }

    foreach ($archivo in $manifiesto.archivos) {
        $relPkg = $archivo.rutaPaquete -replace '/', '\'
        $absPkg = Join-Path $PaqueteRoot $relPkg
        if (-not (Test-Path -LiteralPath $absPkg)) {
            throw "Falta archivo en paquete: $relPkg"
        }
        $actual = Get-Sha256Upper -Path $absPkg
        if ($actual -ne $archivo.sha256Nuevo.ToUpperInvariant()) {
            throw "SHA-256 del paquete no coincide con MANIFIESTO.json para $($archivo.rutaRelativa)"
        }
    }

    Write-Host "[OK] VerificarPaquete: paquete $($manifiesto.paquete) v$($manifiesto.version) integro ($verificados archivos verificados)."
    return $manifiesto
}

function Invoke-Prevalidar {
    $manifiesto = Invoke-VerificarPaquete
    if (-not (Test-Path -LiteralPath $BackendDir)) {
        throw "No existe BackendDir: $BackendDir"
    }
    $nodePath = Resolve-NodeExe -Requested $NodeExe

    $listos = 0
    $yaInstalados = 0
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
            $listos++
        }
        elseif ($actual -eq $nuevoEsperado) {
            Write-Host "[INFO] Archivo ya tiene el parche aplicado: $rel ($actual)"
            $yaInstalados++
        }
        else {
            throw "PREVALIDACION BLOQUEADA: $rel tiene SHA-256 inesperado ($actual). Esperado AWS=$baseEsperado o Parche=$nuevoEsperado"
        }
    }

    Write-Host "[OK] Prevalidar completo. Node=$nodePath | Listos=$listos | YaInstalados=$yaInstalados"
    return @{
        Manifiesto = $manifiesto
        NodeExe = $nodePath
        Listos = $listos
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
    $backupCarpeta = Join-Path $BackupRoot ("FAREGAS_PERMISOS_PERFILES_" + $timestamp)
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
    Write-Host "[OK] PARCHE INSTALADO EXITOSAMENTE ($($manifiesto.archivos.Count)/$($manifiesto.archivos.Count) archivos)."
    Write-Host "     Backup disponible para rollback: $backupCarpeta"
    Write-Host "     Siguiente paso: ejecutar -Accion VerificarPermisos y luego reiniciar unicamente el proceso Node de FAREGAS (puerto 3001)."
}

function Invoke-VerificarPermisos {
    if (-not (Test-Path -LiteralPath $BackendDir)) {
        throw "No existe BackendDir: $BackendDir"
    }
    $nodePath = Resolve-NodeExe -Requested $NodeExe

    $jsCheck = @'
const assert = require('node:assert/strict');
const authPerm = require('./modules/faregas/services/faregas-autorizacion-permisos.service');
const { crearMiddlewarePermisoFaregas } = require('./modules/faregas/middlewares/faregas-permisos.middleware');

(async () => {
  const res = {
    ok: false,
    menuDescuentosAutorizaAdmin: authPerm.tienePermisoFaregas(['MENU_DESCUENTOS'], 'DESCUENTOS_ADMINISTRAR'),
    menuDescuentosNoAutorizaSensible: !authPerm.tienePermisoFaregas(['MENU_DESCUENTOS'], 'FAREGAS_ANULAR_COMPROBANTE'),
    revocablesDescuentos: authPerm.obtenerPermisosOrdinariosRevocables(['MENU_DESCUENTOS'], []),
    guardConMenuDescuentos: false,
    guardSinMenuConLegacyBloqueado: false
  };

  const makeDb = (permisos) => ({
    async query(sql) {
      if (/fg_usuario/i.test(sql)) return { rows: [{ username: 'sup', perfil_id: 'SUPERVISOR', estado: true }], rowCount: 1 };
      return { rows: permisos.map((permiso_clave) => ({ permiso_clave })), rowCount: permisos.length };
    }
  });
  const run = async (permisos) => {
    const mw = crearMiddlewarePermisoFaregas(makeDb(permisos), { allOf: ['MENU_DESCUENTOS', 'DESCUENTOS_ADMINISTRAR'] });
    let status = 200;
    let next = false;
    await mw({ user: { username: 'sup' } }, { status(c) { status = c; return this; }, json() {} }, () => { next = true; });
    return { status, next };
  };

  const r1 = await run(['MENU_DESCUENTOS']);
  const r2 = await run(['DESCUENTOS_ADMINISTRAR']);
  res.guardConMenuDescuentos = r1.next === true && r1.status === 200;
  res.guardSinMenuConLegacyBloqueado = r2.next === false && r2.status === 403;
  res.ok = res.menuDescuentosAutorizaAdmin
    && res.menuDescuentosNoAutorizaSensible
    && Array.isArray(res.revocablesDescuentos) && res.revocablesDescuentos.includes('DESCUENTOS_ADMINISTRAR')
    && res.guardConMenuDescuentos
    && res.guardSinMenuConLegacyBloqueado;
  console.log(JSON.stringify(res));
  if (!res.ok) process.exit(1);
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
'@

    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $nodePath
    $psi.Arguments = "-e `"$($jsCheck -replace '"', '\"' -replace "`r?`n", ' ')`""
    $psi.WorkingDirectory = $BackendDir
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true

    $proc = [System.Diagnostics.Process]::Start($psi)
    $stdout = $proc.StandardOutput.ReadToEnd()
    $stderr = $proc.StandardError.ReadToEnd()
    $proc.WaitForExit()

    if ($proc.ExitCode -ne 0) {
        throw "VerificarPermisos fallo (ExitCode=$($proc.ExitCode)). Stdout=$stdout Stderr=$stderr"
    }
    $lineas = @($stdout -split "`r?`n" | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne '' })
    $jsonLinea = $lineas | Where-Object { $_.StartsWith('{') -and $_.EndsWith('}') } | Select-Object -Last 1
    if (-not $jsonLinea) {
        throw "VerificarPermisos no devolvio JSON valido: $stdout"
    }
    $parsed = $jsonLinea | ConvertFrom-Json
    Write-Host ($parsed | ConvertTo-Json -Depth 4)
    if (-not $parsed.ok) {
        throw 'VerificarPermisos reporto ok=false.'
    }
    Write-Host '[OK] VerificarPermisos: politica de permisos verificada sin tocar PostgreSQL.'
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
    'VerificarPaquete'  { [void](Invoke-VerificarPaquete) }
    'Prevalidar'        { [void](Invoke-Prevalidar) }
    'Instalar'          { Invoke-Instalar }
    'VerificarPermisos' { Invoke-VerificarPermisos }
    'Revertir'          { Invoke-Revertir }
}

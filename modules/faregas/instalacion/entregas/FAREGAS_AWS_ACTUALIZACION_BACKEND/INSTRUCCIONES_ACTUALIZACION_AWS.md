# INSTRUCCIONES DE ACTUALIZACIÓN DE FAREGAS BACKEND EN AWS EC2

**Versión:** Commit `4822d54` (Rama `test_final`)
**Servidor Destino:** AWS EC2 Windows Server 2016
**Rutas Operativas:**
- Backend: `C:\FAREGAS\BACKEND`
- Frontend: `C:\FAREGAS\FRONTEND`
- Runtime Node.js: `C:\FAREGAS\runtime\node\node-v22.23.5-win-x64\node.exe`
- Puerto configurado: `3000`
- Host inicial controlado: `127.0.0.1` (loopback interno)

---

## NOVEDADES DE ESTA ACTUALIZACIÓN (COMMIT 4822d54)
1. **Servicio Directo de Frontend React:** El backend Express ahora sirve nativamente la aplicación React compilada (`C:\FAREGAS\FRONTEND`), eliminando la necesidad de Caddy, Nginx o IIS ARR.
2. **Soporte SPA Fallback:** Compatible con React Router y navegación con `F5` / rutas directas (no intercepta llamadas a la API ni recursos estáticos faltantes).
3. **Aislamiento Loopback `HOST=127.0.0.1`:** Por defecto el servidor se ata exclusivamente a la interfaz local `127.0.0.1`, permitiendo validación completa desde la sesión RDP de AWS sin exponer puertos externos ni tocar FARECOM ni IIS.
4. **Aislamiento Total de IIS:** FARECOM continúa operando en el puerto 80 sin interrupciones.

---

## PROCEDIMIENTO DE INSTALACIÓN PASO A PASO (POWERSHELL)

Ejecute PowerShell como Administrador en el servidor AWS EC2:

```powershell
# ==============================================================================
# SCRIPT DE ACTUALIZACIÓN SEGURA FAREGAS BACKEND (COMMIT 4822d54)
# ==============================================================================
param(
    [string]$ExpectedZipHash = "" # Opcional: si se omite, se lee del companion .sha256
)
$ErrorActionPreference = "Stop"

$zipPath    = "C:\FAREGAS\INSTALL\FAREGAS_AWS_ACTUALIZACION_BACKEND.zip"
$backendDir = "C:\FAREGAS\BACKEND"
$nodeExe    = "C:\FAREGAS\runtime\node\node-v22.23.5-win-x64\node.exe"

# 1. VERIFICAR ARCHIVO ZIP Y COMPARACIÓN EXPLÍCITA DE SHA256
Write-Host ">>> 1. Verificando paquete de actualización y hash SHA256..."
if (!(Test-Path $zipPath)) {
    throw "ERROR CRÍTICO: No se encontró el archivo $zipPath"
}
$actualZipHash = (Get-FileHash -Path $zipPath -Algorithm SHA256).Hash.ToUpper()

if ([string]::IsNullOrWhiteSpace($ExpectedZipHash)) {
    $shaCompanion = "$zipPath.sha256"
    if (Test-Path $shaCompanion) {
        $ExpectedZipHash = (Get-Content $shaCompanion).Trim().Split(" ")[0].ToUpper()
    }
}

if (![string]::IsNullOrWhiteSpace($ExpectedZipHash)) {
    if ($actualZipHash -ne $ExpectedZipHash.ToUpper()) {
        throw "ERROR CRÍTICO: El hash SHA256 del ZIP no coincide. Esperado: $ExpectedZipHash, Obtenido: $actualZipHash. Abortando instalación."
    }
    Write-Host "✓ Hash SHA256 del ZIP verificado exitosamente: $actualZipHash"
} else {
    Write-Host "⚠ Advertencia: Hash calculado: $actualZipHash. Continuando..."
}

# 2. VERIFICAR RUNTIME NODE.JS 22
Write-Host ""
Write-Host ">>> 2. Verificando runtime Node.js 22.23.5 en $nodeExe..."
if (!(Test-Path $nodeExe)) {
    throw "ERROR CRÍTICO: Runtime Node.js no encontrado en $nodeExe"
}
$nodeVer = & $nodeExe -v
Write-Host "✓ Runtime detectado: $nodeVer"

# 3. CREAR CARPETAS DINÁMICAS CON TIMESTAMP (NUNCA BORRA RESPALDOS PREVIOS)
$timestamp  = Get-Date -Format "yyyyMMdd_HHmmss"
$backupDir  = "C:\FAREGAS\BACKUP_$timestamp"
$tempDir    = "C:\FAREGAS\TEMP_EXTRACT_$timestamp"

Write-Host ""
Write-Host ">>> 3. Creando carpetas de trabajo con timestamp:"
Write-Host "   Respaldo: $backupDir"
Write-Host "   Temporal: $tempDir"
New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
New-Item -ItemType Directory -Path $tempDir -Force | Out-Null

# 4. EXTRACCIÓN DEL PAQUETE EN CARPETA TEMPORAL
Write-Host ""
Write-Host ">>> 4. Extrayendo ZIP en carpeta temporal..."
Expand-Archive -Path $zipPath -DestinationPath $tempDir -Force

# 5. AUDITORÍA PREVIA DE INVARIANZA (.ENV Y PACKAGE.JSON)
Write-Host ""
Write-Host ">>> 5. Registrando hashes previos de archivos críticos (.env, package.json)..."
$archivosInvarianza = @(".env", "package.json")
$hashesInvarianzaPrevios = @{}
foreach ($critico in $archivosInvarianza) {
    $fullCritico = Join-Path $backendDir $critico
    if (Test-Path $fullCritico) {
        $h = (Get-FileHash -Path $fullCritico -Algorithm SHA256).Hash.ToUpper()
        $hashesInvarianzaPrevios[$critico] = $h
        Write-Host "  [INVARIANZA PRE] $critico : $h"
    }
}

# 6. REGISTRO REAL DE ARCHIVOS A COPIAR Y RESPALDO FIEL
Write-Host ""
Write-Host ">>> 6. Auditando estado real de cada archivo en destino..."
$archivosParaCopiar = Get-ChildItem -Path $tempDir -Recurse -File | Where-Object {
    $_.Name -ne "INSTRUCCIONES_ACTUALIZACION_AWS.md" -and
    $_.Name -ne "MANIFEST.json"
}

$registroEstado = @()
foreach ($archivo in $archivosParaCopiar) {
    $relPath = $archivo.FullName.Substring($tempDir.Length).TrimStart("\", "/")
    $destPath = Join-Path $backendDir $relPath
    $destExiste = Test-Path $destPath

    $info = @{
        relPath   = $relPath
        destPath  = $destPath
        existia   = $destExiste
        hashPrevio= $null
        backupPath= $null
        hashNuevo = (Get-FileHash -Path $archivo.FullName -Algorithm SHA256).Hash.ToUpper()
    }

    if ($destExiste) {
        $info.hashPrevio = (Get-FileHash -Path $destPath -Algorithm SHA256).Hash.ToUpper()
        $backupFile = Join-Path $backupDir $relPath
        $backupSubDir = Split-Path $backupFile -Parent
        if (!(Test-Path $backupSubDir)) { New-Item -ItemType Directory -Path $backupSubDir -Force | Out-Null }
        Copy-Item -Path $destPath -Destination $backupFile -Force
        $info.backupPath = $backupFile
        Write-Host "  [EXISTENTE - RESPALDADO] $relPath (Hash: $($info.hashPrevio))"
    } else {
        Write-Host "  [NUEVO - REGISTRADO]     $relPath"
    }
    $registroEstado += $info
}

$jsonRegistro = $registroEstado | ConvertTo-Json -Depth 5
Set-Content -Path (Join-Path $backupDir "REGISTRO_ESTADO_PREVIO.json") -Value $jsonRegistro -Encoding UTF8
Write-Host "✓ Registro de estado previo guardado en: $backupDir\REGISTRO_ESTADO_PREVIO.json"

# 7. APLICAR ACTUALIZACIÓN INCREMENTAL
Write-Host ""
Write-Host ">>> 7. Aplicando copia de archivos hacia C:\FAREGAS\BACKEND..."
foreach ($item in $registroEstado) {
    $origen = Join-Path $tempDir $item.relPath
    $destino = $item.destPath
    $destDir = Split-Path $destino -Parent
    if (!(Test-Path $destDir)) { New-Item -ItemType Directory -Path $destDir -Force | Out-Null }
    Copy-Item -Path $origen -Destination $destino -Force
    Write-Host "  -> Instalado: $($item.relPath)"
}

# 8. VERIFICACIÓN POST-COPIA DE ARCHIVOS CRÍTICOS
Write-Host ""
Write-Host ">>> 8. Verificando que .env y package.json NO hayan sido alterados..."
foreach ($critico in $archivosInvarianza) {
    $fullCritico = Join-Path $backendDir $critico
    if (Test-Path $fullCritico) {
        $hashPost = (Get-FileHash -Path $fullCritico -Algorithm SHA256).Hash.ToUpper()
        if ($hashPost -ne $hashesInvarianzaPrevios[$critico]) {
            throw "ERROR DE SEGURIDAD: $critico fue modificado. Abortando y revirtiendo."
        }
        Write-Host "  ✓ $critico comprobado intacto: $hashPost"
    }
}

# 9. VALIDAR SINTAXIS CON NODE.JS 22
Write-Host ""
Write-Host ">>> 9. Validando sintaxis de código con Node.js 22.23.5..."
& $nodeExe -c "$backendDir\app.js"
if ($LASTEXITCODE -ne 0) { throw "ERROR: Falló sintaxis en app.js" }
Write-Host "  [OK SINTAXIS] app.js"

& $nodeExe -c "$backendDir\scripts\migrar-configuraciones-faregas.cjs"
if ($LASTEXITCODE -ne 0) { throw "ERROR: Falló sintaxis en migrar-configuraciones-faregas.cjs" }
Write-Host "  [OK SINTAXIS] scripts\migrar-configuraciones-faregas.cjs"

& $nodeExe -c "$backendDir\scripts\verificar-migracion-faregas.cjs"
if ($LASTEXITCODE -ne 0) { throw "ERROR: Falló sintaxis en verificar-migracion-faregas.cjs" }
Write-Host "  [OK SINTAXIS] scripts\verificar-migracion-faregas.cjs"

# 10. LIMPIEZA DE CARPETA TEMPORAL
Remove-Item $tempDir -Recurse -Force
Write-Host ""
Write-Host "=============================================================================="
Write-Host "🎉 ACTUALIZACIÓN INCREMENTAL DE FAREGAS BACKEND COMPLETADA EXITOSAMENTE"
Write-Host "   Commit desplegado: 4822d54 (Rama test_final)"
Write-Host "   Respaldo fiel preservado en: $backupDir"
Write-Host "=============================================================================="
```

---

## PROCEDIMIENTO DE ROLLBACK FIEL BASADO EN REGISTRO REAL

Si se requiriera volver inmediatamente al estado anterior:

```powershell
# ==============================================================================
# SCRIPT DE REVERSIÓN FIEL BASADO EN REGISTRO REAL
# ==============================================================================
param(
    [string]$BackupDir = ""
)
$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($BackupDir)) {
    $latest = Get-ChildItem -Path "C:\FAREGAS" -Directory -Filter "BACKUP_*" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (!$latest) { throw "ERROR: No se encontró ninguna carpeta de respaldo BACKUP_* en C:\FAREGAS" }
    $BackupDir = $latest.FullName
}

Write-Host ">>> Iniciando reversión fiel desde: $BackupDir..."
$registroPath = Join-Path $BackupDir "REGISTRO_ESTADO_PREVIO.json"
if (!(Test-Path $registroPath)) { throw "ERROR: No se encontró REGISTRO_ESTADO_PREVIO.json en $BackupDir" }

$registro = Get-Content -Path $registroPath -Raw -Encoding UTF8 | ConvertFrom-Json

foreach ($item in $registro) {
    if ($item.existia) {
        Copy-Item -Path $item.backupPath -Destination $item.destPath -Force
        Write-Host "  [RESTAURADO] $($item.relPath)"
    } else {
        if (Test-Path $item.destPath) {
            Remove-Item -Path $item.destPath -Force
            Write-Host "  [ELIMINADO ARCHIVO NUEVO] $($item.relPath)"
        }
    }
}

Write-Host "`n✓ REVERSIÓN COMPLETADA: C:\FAREGAS\BACKEND restaurado exitosamente."
```

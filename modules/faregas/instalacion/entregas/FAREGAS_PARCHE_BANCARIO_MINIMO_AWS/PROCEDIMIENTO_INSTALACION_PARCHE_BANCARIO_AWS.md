# PROCEDIMIENTO DE INSTALACIÓN Y REVERSIÓN — PARCHE BANCARIO MÍNIMO FAREGAS

**Objetivo:** Corregir `CUENTA_FAREGAS_NO_CONFIGURADA` manteniendo FAREGAS en `inspeccion`, sin ejecutar la migración `014`, sin modificar tablas ni FKs de FARENET, sin alterar pagos históricos, sin modificar el frontend React y sin reiniciar EC2, IIS, PostgreSQL ni FARECOM.

**Regla crítica de operación:**
- **NO** ejecutar `node.exe app.js` de forma manual ni levantar una segunda instancia Node.js.
- **NO** reiniciar ni detener IIS, FARECOM, EC2 ni Amazon RDS.
- **NO** habilitar NubeFact (`NUBEFACT_ENABLED=false`) ni tareas automáticas (`FAREGAS_CRON_ENABLED=false`) durante el despliegue.

---

## PASO 0 — VERIFICACIONES DE SOLO LECTURA EN AWS (OBLIGATORIAS ANTES DE CUALQUIER CAMBIO)

Ejecutar en PowerShell (sin modificar nada) en el servidor AWS EC2 por escritorio remoto para identificar **cómo se ejecuta actualmente el backend de FAREGAS** y confirmar que IIS / FARECOM operan con normalidad:

```powershell
# 1. Identificar qué proceso escucha actualmente en el puerto 3000 (FAREGAS)
Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue |
    Select-Object LocalAddress, LocalPort, State, OwningProcess

# 2. Inspeccionar todos los procesos node.exe activos, su PID padre y línea de comando
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
    Select-Object ProcessId, ParentProcessId, CreationDate, CommandLine | Format-List

# 3. Verificar si FAREGAS está gestionado por un Servicio de Windows / NSSM
Get-Service | Where-Object {
    $_.Name -match 'faregas|node|nssm' -or $_.DisplayName -match 'faregas'
} | Select-Object Name, DisplayName, Status, StartType

# 4. Verificar si FAREGAS está gestionado por una Tarea Programada
Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object {
    $_.TaskName -match 'faregas|node'
} | Select-Object TaskName, State, TaskPath

# 5. Confirmar que IIS / FARECOM escucha en puerto 80 (solo lectura)
Get-NetTCPConnection -LocalPort 80 -State Listen -ErrorAction SilentlyContinue |
    Select-Object LocalAddress, LocalPort, State, OwningProcess

# 6. Confirmar existencia del runtime Node.js portátil y del backend actual
Test-Path "C:\FAREGAS\runtime\node\node-v22.23.5-win-x64\node.exe"
Test-Path "C:\FAREGAS\BACKEND\app.js"
Test-Path "C:\FAREGAS\BACKEND\.env"
```

> **Registrar el gestor identificado** (Servicio Windows / NSSM / Tarea Programada / consola existente) antes de continuar.

---

## PASO 1 — VALIDACIÓN SHA-256 Y EXTRACCIÓN CONTROLADA DEL PAQUETE

Copiar `FAREGAS_PARCHE_BANCARIO_MINIMO_AWS.zip` y `FAREGAS_PARCHE_BANCARIO_MINIMO_AWS.zip.sha256` en `C:\FAREGAS\INSTALL\`. Luego ejecutar en PowerShell como Administrador para validar la integridad y extraer en una carpeta temporal con marca de tiempo (todavía **no** toca `C:\FAREGAS\BACKEND` ni la base de datos):

```powershell
$ErrorActionPreference = "Stop"

$zipPath = "C:\FAREGAS\INSTALL\FAREGAS_PARCHE_BANCARIO_MINIMO_AWS.zip"
$shaPath = "C:\FAREGAS\INSTALL\FAREGAS_PARCHE_BANCARIO_MINIMO_AWS.zip.sha256"

if (!(Test-Path -Path $zipPath)) { throw "ERROR CRITICO: No existe $zipPath" }
if (!(Test-Path -Path $shaPath)) { throw "ERROR CRITICO: No existe $shaPath" }

$expected = ((Get-Content -Path $shaPath -Raw).Trim() -split '\s+')[0].ToUpper()
$actual   = (Get-FileHash -Path $zipPath -Algorithm SHA256).Hash.ToUpper()

if ($actual -ne $expected) {
    throw "ERROR CRITICO: SHA-256 no coincide. Esperado: $expected | Obtenido: $actual. Proceso abortado."
}
Write-Host "OK SHA-256 del ZIP verificado: $actual"

$ts      = Get-Date -Format "yyyyMMdd_HHmmss"
$tempDir = "C:\FAREGAS\TEMP_BANCO_$ts"
New-Item -ItemType Directory -Path $tempDir -Force | Out-Null
Expand-Archive -Path $zipPath -DestinationPath $tempDir -Force

# Verificar que cada archivo extraído coincide bit a bit con MANIFEST.json
$manifest = Get-Content -Path (Join-Path $tempDir "MANIFEST.json") -Raw -Encoding UTF8 | ConvertFrom-Json
foreach ($entry in $manifest.files) {
    $rel = $entry.file -replace "/", "\"
    $p   = Join-Path $tempDir $rel
    if (!(Test-Path -Path $p)) { throw "ERROR CRITICO: Falta archivo en paquete: $rel" }
    $h = (Get-FileHash -Path $p -Algorithm SHA256).Hash.ToUpper()
    if ($h -ne $entry.sha256.ToUpper()) { throw "ERROR CRITICO: Hash invalido en paquete: $rel" }
}
Write-Host "OK Paquete extraido y certificado en: $tempDir"
```

---

## PARTE 1 — SCRIPTS SQL EN AMAZON RDS (`inspeccion`)

> Ejecutar con el rol propietario de objetos `fg_*` en una ventana breve solo de FAREGAS.
> **NO** ejecutar `014_fg_independencia_pagos.sql`. **NO** modificar tablas de FARENET. **NO** reiniciar PostgreSQL.

### Paso 1.1 — Pre-verificación de solo lectura en RDS (`inspeccion`)

```sql
SELECT current_database(), current_user, version();
SELECT to_regclass('public.fg_cuenta_bancaria') AS tabla_existente;
SELECT count(*) AS total_pagos_actuales FROM public.fg_pago;
SELECT tgname, tgenabled
FROM pg_trigger
WHERE tgrelid = 'public.fg_pago'::regclass AND NOT tgisinternal
ORDER BY tgname;
```

- Confirmar que `current_database()` es `inspeccion` y que `tabla_existente` es `NULL`.

### Paso 1.2 — Pausar SOLO el backend FAREGAS usando el gestor identificado en el Paso 0

- Detener el proceso FAREGAS mediante el gestor identificado (Servicio Windows / NSSM / Tarea Programada / consola existente).
- Verificar antes de aplicar el SQL que **cero** procesos escuchan en el puerto `3000`:

```powershell
Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
```

*(IIS / FARECOM en puerto 80 permanece operando sin interrupción).*

### Paso 1.3 — Ejecutar Fase 1 (DDL transaccional aditivo, `lock_timeout = 5s`)

```powershell
$sqlDir = Join-Path $tempDir "modules\faregas\database\migrations"

& $psql -X -v ON_ERROR_STOP=1 -h $RDS_HOST -U $ROL_PROPIETARIO_FG -d inspeccion `
    -f (Join-Path $sqlDir "013_fg_cuenta_bancaria_minima_fase1.sql")
if ($LASTEXITCODE -ne 0) {
    throw "ERROR: Fase 1 fallo y PostgreSQL revirtio toda la transaccion automaticamente."
}
```

### Paso 1.4 — Ejecutar Fase 2 (Validación de constraints e índice en línea, fuera de transacción)

```powershell
& $psql -X -v ON_ERROR_STOP=1 -h $RDS_HOST -U $ROL_PROPIETARIO_FG -d inspeccion `
    -f (Join-Path $sqlDir "013_fg_cuenta_bancaria_minima_fase2_online.sql")
if ($LASTEXITCODE -ne 0) {
    throw "ERROR: Fallo en Fase 2. Revisar salida de psql antes de continuar."
}
```

### Paso 1.5 — Registrar y activar la cuenta bancaria real autorizada por Contabilidad

```powershell
& $psql -X -v ON_ERROR_STOP=1 -h $RDS_HOST -U $ROL_PROPIETARIO_FG -d inspeccion `
    -v cuenta_key="FG_CTA_01" `
    -v banco_key="<CLAVE_BANCO>" `
    -v banco_nombre="<NOMBRE_BANCO_OFICIAL>" `
    -v cuenta_numero="<NUMERO_COMPLETO_CON_GUIONES>" `
    -v cuenta_corta="<SOLO_DIGITOS>" `
    -v cuenta_cci="<CCI_20_DIGITOS>" `
    -v motivo="Alta inicial autorizada por Contabilidad" `
    -f (Join-Path $sqlDir "013_alta_y_rotacion_cuenta_bancaria_plantilla.sql")
if ($LASTEXITCODE -ne 0) {
    throw "ERROR: Fallo al registrar o activar la cuenta bancaria."
}
```

### Paso 1.6 — Verificación SQL de permisos y auditoría (solo lectura)

```sql
SELECT key, empresa_key, entidad_key, entidad_nombre, numero, activo, creado_en
FROM public.fg_cuenta_bancaria;

SELECT
    has_table_privilege('faregas_app_user', 'public.fg_cuenta_bancaria', 'SELECT') AS app_lee_cuenta,
    has_table_privilege('faregas_app_user', 'public.fg_cuenta_bancaria', 'INSERT,UPDATE,DELETE,TRUNCATE')
        OR has_any_column_privilege('faregas_app_user', 'public.fg_cuenta_bancaria', 'INSERT,UPDATE') AS app_escribe_cuenta,
    has_table_privilege('faregas_app_user', 'public.fg_cuenta_bancaria_rotacion', 'SELECT,INSERT,UPDATE,DELETE') AS app_toca_rotacion,
    has_function_privilege('faregas_app_user', 'public.fg_gestionar_cuenta_bancaria(text,text,text)', 'EXECUTE') AS app_ejecuta_rotacion,
    has_table_privilege('public', 'public.fg_cuenta_bancaria', 'SELECT,INSERT,UPDATE,DELETE') AS public_toca_cuenta;

SELECT id, fecha, usuario, accion, cuenta_anterior, cuenta_nueva, motivo
FROM public.fg_cuenta_bancaria_rotacion
ORDER BY id DESC
LIMIT 5;
```

Resultado esperado: `app_lee_cuenta = true`, y los otros 4 indicadores de privilegio en `false`, con 1 fila `ACTIVAR` en `fg_cuenta_bancaria_rotacion`.

---

## PARTE 2 — ACTUALIZACIÓN INCREMENTAL DEL BACKEND (`C:\FAREGAS\BACKEND`)

En la misma sesión PowerShell (donde `$tempDir` y `$manifest` ya fueron verificados en el Paso 1), aplicar el respaldo fiel, copia verificada e invarianza de archivos críticos:

```powershell
$ErrorActionPreference = "Stop"

$backendDir = "C:\FAREGAS\BACKEND"
$nodeExe    = "C:\FAREGAS\runtime\node\node-v22.23.5-win-x64\node.exe"
$backupDir  = "C:\FAREGAS\BACKUP_BANCO_$ts"

if (!(Test-Path -Path $nodeExe))    { throw "ERROR CRITICO: No existe $nodeExe" }
if (!(Test-Path -Path $backendDir)) { throw "ERROR CRITICO: No existe $backendDir" }
New-Item -ItemType Directory -Path $backupDir -Force | Out-Null

# 1. Registrar hashes previos de archivos criticos que NO deben alterarse
$criticos = @(".env", "app.js", "package.json")
$preCrit  = @{}
foreach ($c in $criticos) {
    $p = Join-Path $backendDir $c
    if (Test-Path -Path $p) {
        $preCrit[$c] = (Get-FileHash -Path $p -Algorithm SHA256).Hash.ToUpper()
    }
}

# 2. Respaldo fiel de cada archivo de destino y registro empirico
$registro = @()
foreach ($entry in $manifest.files) {
    $rel  = $entry.file -replace "/", "\"
    $dst  = Join-Path $backendDir $rel
    $ex   = Test-Path -Path $dst
    $bkp  = $null
    $hPre = $null
    if ($ex) {
        $hPre = (Get-FileHash -Path $dst -Algorithm SHA256).Hash.ToUpper()
        $bkp  = Join-Path $backupDir $rel
        New-Item -ItemType Directory -Path (Split-Path -Path $bkp -Parent) -Force | Out-Null
        Copy-Item -Path $dst -Destination $bkp -Force
    }
    $registro += [PSCustomObject]@{
        relPath    = $rel
        destPath   = $dst
        existia    = $ex
        hashPrevio = $hPre
        backupPath = $bkp
        hashNuevo  = $entry.sha256.ToUpper()
    }
}
$registro | ConvertTo-Json -Depth 5 | Set-Content -Path (Join-Path $backupDir "REGISTRO_ESTADO_PREVIO.json") -Encoding UTF8

# 3. Copiar archivos del parche, verificar SHA-256 post-copia y validar sintaxis Node.js 22
foreach ($r in $registro) {
    $src = Join-Path $tempDir $r.relPath
    New-Item -ItemType Directory -Path (Split-Path -Path $r.destPath -Parent) -Force | Out-Null
    Copy-Item -Path $src -Destination $r.destPath -Force

    $hPost = (Get-FileHash -Path $r.destPath -Algorithm SHA256).Hash.ToUpper()
    if ($hPost -ne $r.hashNuevo) {
        throw "ERROR CRITICO: Hash mismatch tras copia en $($r.relPath)"
    }
    if ($r.destPath.EndsWith(".js")) {
        & $nodeExe -c $r.destPath
        if ($LASTEXITCODE -ne 0) {
            throw "ERROR CRITICO: Fallo validacion de sintaxis en $($r.relPath)"
        }
    }
}

# 4. Confirmar invarianza bit a bit de .env, app.js y package.json
foreach ($c in $criticos) {
    $p = Join-Path $backendDir $c
    if ($preCrit.ContainsKey($c)) {
        $hNow = (Get-FileHash -Path $p -Algorithm SHA256).Hash.ToUpper()
        if ($hNow -ne $preCrit[$c]) {
            throw "ERROR CRITICO DE SEGURIDAD: $c fue modificado durante la copia."
        }
        Write-Host "OK Invarianza confirmada: $c ($hNow)"
    }
}

Remove-Item -Path $tempDir -Recurse -Force
Write-Host "OK Parche bancario aplicado en $backendDir. Respaldo fiel en: $backupDir"
```

### Paso 2.1 — Reanudar ÚNICAMENTE el gestor existente de FAREGAS (sin crear segunda instancia)

1. Confirmar que en `C:\FAREGAS\BACKEND\.env` continúan `NUBEFACT_ENABLED=false` y `FAREGAS_CRON_ENABLED=false` (y `FAREGAS_NUBEFACT_DEMO_ONLY` ausente o `false`).
2. Reanudar **exclusivamente** el gestor identificado en el Paso 0 (Servicio Windows / NSSM / Tarea Programada / consola original). **Nunca** iniciar un segundo proceso `node.exe` en paralelo.
3. Comprobar en PowerShell (solo lectura) que existe **exactamente 1 proceso** escuchando en el puerto `3000` y que IIS sigue intacto en puerto `80`:

```powershell
Get-NetTCPConnection -LocalPort 3000 -State Listen | Select-Object LocalAddress, LocalPort, State, OwningProcess
Get-NetTCPConnection -LocalPort 80   -State Listen | Select-Object LocalAddress, LocalPort, State, OwningProcess
Invoke-RestMethod -Uri "http://127.0.0.1:3000/api/health"
```

4. Validar desde el navegador en la sesión RDP (`http://127.0.0.1:3000`):
   - `GET /api/faregas/pagos/maestros` responde `200 OK` con la cuenta bancaria activa de FAREGAS (fin del error `CUENTA_FAREGAS_NO_CONFIGURADA`).
   - Consulta de pagos históricos existentes, efectivo, tarjeta y transferencia bancaria sin errores.
   - FARECOM operando normalmente en puerto 80.

---

## PROCEDIMIENTO DE REVERSIÓN FIEL (ROLLBACK)

1. **Si falla Parte 1 (Fase 1 SQL):** PostgreSQL revierte automáticamente toda la transacción; `fg_pago` y el catálogo quedan intactos.
2. **Si se requiere revertir la actualización del backend (antes de registrar pagos con `cuenta_bancaria_key IS NOT NULL`):**
   - Comprobar en RDS:
     ```sql
     SELECT count(*) AS pagos_nuevos FROM public.fg_pago WHERE cuenta_bancaria_key IS NOT NULL;
     ```
     Debe devolver `0`.
   - Pausar el gestor único de FAREGAS y ejecutar reversión fiel basada en `REGISTRO_ESTADO_PREVIO.json`:

```powershell
$ErrorActionPreference = "Stop"
$latest = Get-ChildItem -Path "C:\FAREGAS" -Directory -Filter "BACKUP_BANCO_*" |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (!$latest) { throw "No se encontro carpeta BACKUP_BANCO_* en C:\FAREGAS" }

$regPath = Join-Path $latest.FullName "REGISTRO_ESTADO_PREVIO.json"
$reg     = Get-Content -Path $regPath -Raw -Encoding UTF8 | ConvertFrom-Json

foreach ($item in $reg) {
    if ($item.existia) {
        Copy-Item -Path $item.backupPath -Destination $item.destPath -Force
        Write-Host "[RESTAURADO] $($item.relPath)"
    } elseif (Test-Path -Path $item.destPath) {
        Remove-Item -Path $item.destPath -Force
        Write-Host "[ELIMINADO NUEVO] $($item.relPath)"
    }
}
Write-Host "OK Reversion completada desde $($latest.FullName). Reanude el gestor unico de FAREGAS."
```

3. **Si ya se registraron pagos con `cuenta_bancaria_key` y el incidente corresponde a la cuenta activa:**
   - **NO** borrar pagos ni volver a binarios anteriores; desactivar o rotar la cuenta mediante `SELECT public.fg_gestionar_cuenta_bancaria(...);`.

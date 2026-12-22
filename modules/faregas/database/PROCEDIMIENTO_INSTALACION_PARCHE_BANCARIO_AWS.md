# PROCEDIMIENTO FINAL EJECUTABLE — PARCHE BANCARIO 013 FAREGAS (AWS)

**Entorno productivo confirmado (prevalidación cerrada):**
- **Instancia EC2:** `i-0d79015a1c2551a23` (compartida con FARECOM en IIS puerto `80`).
- **Backend FAREGAS:** `C:\FAREGAS\BACKEND\app.js`
- **Node.js portátil:** `C:\FAREGAS\runtime\node\node-v22.23.5-win-x64\node.exe` (`v22.23.5`)
- **Puerto real FAREGAS:** `3001`
- **Script de arranque:** `C:\FAREGAS\INSTALL\iniciar-faregas.ps1`
- **Configuración activa:** `C:\FAREGAS\CONFIG\prevalidacion.env` (`APP_DATABASE_ENVIRONMENT=DESARROLLO`)
- **Amazon RDS:** PostgreSQL `17.9`, base compartida `inspeccion`, propietario de tablas `fg_*`: `fareserver`, usuario aplicativo: `faregas_app_user`.
- **Estado confirmado en RDS:** `fg_empresa` (`FAREGAS`) existe, `fg_pago` = `0` filas, `cuentacorriente_key`/`entidadfinanciera_key` admiten `NULL`, 0 triggers personalizados en `fg_pago`, 0 dependencias entrantes de FARENET, 0 vistas dependientes, 0 escritura del rol aplicativo sobre tablas no `fg_*`.
- **Paquete ZIP certificado (sin reconstruir):** `C:\FAREGAS\INSTALL\FAREGAS_PARCHE_BANCARIO_MINIMO_AWS.zip`  
  **SHA-256 oficial:** `F37A61FBF880BA2AC0C948732B036584AE176C3769E67D311C45A2614ACC727F`

**Restricciones absolutas:**
- **NO** ejecutar la migración `014`.
- **NO** alterar ni eliminar claves foráneas antiguas de `fg_pago` hacia FARENET.
- **NO** revocar `PUBLIC` en `public` ni modificar roles de FARENET o FARECOM.
- **NO** reiniciar EC2, IIS ni Amazon RDS.
- **NO** habilitar NubeFact ni tareas CRON durante el despliegue.
- **NO** ejecutar migraciones SQL con `faregas_app_user`; usar exclusivamente rol administrativo autorizado (`fareserver` o admin RDS con membresía).

---

## FASE 1 — RESPALDO OBLIGATORIO (SNAPSHOT RDS VERIFICADO + RESPALDO FIEL BACKEND)

### 1.1 Verificación de Snapshot RDS completado (BLOQUEANTE ANTES DE CUALQUIER SQL DE ESCRITURA) `[SOLO LECTURA]`

> **Requisito bloqueante:** No ejecutar Fase 2 ni Fase 3 sin confirmar un **Snapshot manual de Amazon RDS en estado `available`** correspondiente a la instancia exacta donde reside `inspeccion`.  
> **NO crear ni modificar snapshots sin autorización previa de infraestructura/DBA.**

1. Identificar exactamente la instancia RDS (`DB_HOST`) desde `prevalidacion.env` (sin mostrar contraseñas):
```powershell
Get-Content -Path "C:\FAREGAS\CONFIG\prevalidacion.env" | Where-Object { $_ -match '^(DB_HOST|DB_PORT|DB_NAME|DB_USER)=' }
```
2. Verificar en **AWS Console → RDS → Snapshots (Manual)** (o vía AWS CLI de solo lectura si está instalado) el snapshot manual más reciente para ese `DBInstanceIdentifier`:
```powershell
# Solo lectura (requiere AWS CLI configurado con permisos rds:DescribeDBSnapshots; si no existe, verificar en AWS Console)
$rdsInstanceId = "<IDENTIFICADOR_EXACTO_INSTANCIA_RDS>"
aws rds describe-db-snapshots `
    --db-instance-identifier $rdsInstanceId `
    --snapshot-type manual `
    --query "reverse(sort_by(DBSnapshots, &SnapshotCreateTime))[0:3].{Id:DBSnapshotIdentifier,Estado:Status,FechaUTC:SnapshotCreateTime,Motor:EngineVersion}" `
    --output table
```
3. **Criterio de paso:** Anotar `DBInstanceIdentifier`, `DBSnapshotIdentifier`, `FechaUTC` y confirmar `Estado = available` sobre la instancia que aloja la base `inspeccion`.

> **Limitaciones reales de restauración en base compartida (`inspeccion`):**
> - Un snapshot (o PITR) de Amazon RDS **siempre restaura la instancia RDS completa en una instancia nueva**; no restaura una tabla individual ni aísla FAREGAS dentro de `inspeccion`.
> - Reemplazar la instancia RDS productiva por un snapshot **perdería todas las transacciones de FARENET y FARECOM registradas después del snapshot** (inaceptable).
> - Por lo tanto, el snapshot es un **respaldo de última instancia para recuperación selectiva** (restaurar en una instancia temporal separada y extraer únicamente objetos `fg_*`), nunca para sustituir en bloque la instancia compartida.

### 1.2 Verificación SHA-256 del ZIP y extracción temporal `[SOLO LECTURA sobre producción]`

Copiar `FAREGAS_PARCHE_BANCARIO_MINIMO_AWS.zip` y `FAREGAS_PARCHE_BANCARIO_MINIMO_AWS.zip.sha256` a `C:\FAREGAS\INSTALL\` y ejecutar en PowerShell como Administrador:

```powershell
$ErrorActionPreference = "Stop"

$zipPath = "C:\FAREGAS\INSTALL\FAREGAS_PARCHE_BANCARIO_MINIMO_AWS.zip"
$shaPath = "C:\FAREGAS\INSTALL\FAREGAS_PARCHE_BANCARIO_MINIMO_AWS.zip.sha256"

if (!(Test-Path -Path $zipPath)) { throw "ERROR CRITICO: No existe $zipPath" }
if (!(Test-Path -Path $shaPath)) { throw "ERROR CRITICO: No existe $shaPath" }

$expected = ((Get-Content -Path $shaPath -Raw).Trim() -split '\s+')[0].ToUpper()
$actual   = (Get-FileHash -Path $zipPath -Algorithm SHA256).Hash.ToUpper()
if ($actual -ne $expected) {
    throw "ERROR CRITICO: SHA-256 invalido. Esperado: $expected | Obtenido: $actual"
}
Write-Host "OK SHA-256 ZIP verificado: $actual"

$ts        = Get-Date -Format "yyyyMMdd_HHmmss"
$tempDir   = "C:\FAREGAS\TEMP_BANCO_$ts"
$backupDir = "C:\FAREGAS\BACKUP_BANCO_$ts"
New-Item -ItemType Directory -Path $tempDir, $backupDir -Force | Out-Null
Expand-Archive -Path $zipPath -DestinationPath $tempDir -Force

$manifest = Get-Content -Path (Join-Path $tempDir "MANIFEST.json") -Raw -Encoding UTF8 | ConvertFrom-Json
foreach ($entry in $manifest.files) {
    $p = Join-Path $tempDir ($entry.file -replace "/", "\")
    if (!(Test-Path -Path $p)) { throw "Falta archivo en ZIP: $($entry.file)" }
    if ((Get-FileHash -Path $p -Algorithm SHA256).Hash.ToUpper() -ne $entry.sha256.ToUpper()) {
        throw "Hash invalido en ZIP: $($entry.file)"
    }
}
Write-Host "OK Paquete certificado en $tempDir | Carpeta de respaldo: $backupDir"
```

### 1.3 Respaldo fiel de archivos del backend + hashes críticos `[ESCRITURA EN CARPETA DE RESPALDO]`

```powershell
$backendDir = "C:\FAREGAS\BACKEND"
$criticos = @(
    "C:\FAREGAS\BACKEND\app.js",
    "C:\FAREGAS\BACKEND\package.json",
    "C:\FAREGAS\CONFIG\prevalidacion.env",
    "C:\FAREGAS\INSTALL\iniciar-faregas.ps1"
)
$preCrit = @{}
foreach ($p in $criticos) {
    if (Test-Path -Path $p) { $preCrit[$p] = (Get-FileHash -Path $p -Algorithm SHA256).Hash.ToUpper() }
}
$preCrit | ConvertTo-Json | Set-Content -Path (Join-Path $backupDir "HASHES_CRITICOS_PRE.json") -Encoding UTF8

$registro = @()
foreach ($entry in $manifest.files) {
    $rel = $entry.file -replace "/", "\"
    $dst = Join-Path $backendDir $rel
    $ex  = Test-Path -Path $dst
    $bkp = $null; $hPre = $null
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
Write-Host "OK Respaldo fiel creado en $backupDir"
```

---

## FASE 2 — INSPECCIÓN Y CORRECCIÓN CONTROLADA DEL PERMISO `CREATE` EN `public`

### 2.1 Comprobar el origen exacto de `schema_create = true` en el ACL de `public` `[SOLO LECTURA]`

```powershell
@'
const path = require('path');
const backendDir = 'C:\\FAREGAS\\BACKEND';
const dotenv = require(path.join(backendDir, 'node_modules', 'dotenv'));
const { Client } = require(path.join(backendDir, 'node_modules', 'pg'));
dotenv.config({ path: 'C:\\FAREGAS\\CONFIG\\prevalidacion.env' });

(async () => {
  const c = new Client({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 5432),
    database: process.env.DB_NAME, user: process.env.DB_USER, password: process.env.DB_PASSWORD,
    options: '-c default_transaction_read_only=on'
  });
  await c.connect();
  try {
    console.table((await c.query(`
      SELECT nspname,
             pg_get_userbyid(nspowner) AS owner,
             has_schema_privilege('public', 'public', 'CREATE') AS public_tiene_create,
             has_schema_privilege('faregas_app_user', 'public', 'CREATE') AS app_tiene_create,
             (SELECT count(*)::int FROM pg_catalog.pg_class c2
              JOIN pg_catalog.pg_namespace n2 ON n2.oid = c2.relnamespace
              WHERE n2.nspname = 'public' AND pg_get_userbyid(c2.relowner) = 'faregas_app_user') AS objetos_propiedad_app
      FROM pg_catalog.pg_namespace
      WHERE nspname = 'public'
    `)).rows);

    console.table((await c.query(`
      SELECT grantor::regrole::text AS otorgante,
             CASE WHEN grantee = 0 THEN 'PUBLIC' ELSE grantee::regrole::text END AS beneficiario,
             privilege_type,
             is_grantable
      FROM pg_catalog.pg_namespace n,
           aclexplode(n.nspacl) AS a(grantor, grantee, privilege_type, is_grantable)
      WHERE n.nspname = 'public'
      ORDER BY beneficiario, privilege_type
    `)).rows);
  } finally { await c.end(); }
})().catch((e) => { console.error(e.code, e.message); process.exit(1); });
'@ | & "C:\FAREGAS\runtime\node\node-v22.23.5-win-x64\node.exe"
```

### 2.2 Política de resolución segura (sin afectar `PUBLIC` ni roles de FARENET)

- **Escenario A (`beneficiario = 'faregas_app_user'` tiene `CREATE` directo):** Ejecutar el paso `2.3` (`REVOKE CREATE ON SCHEMA public FROM faregas_app_user;`). Con esto `app_tiene_create` pasa a `false` con **cero impacto** en otros sistemas.
- **Escenario B (`beneficiario = 'PUBLIC'` tiene `CREATE`, heredado de actualización PG 13/14 → 17.9):**
  - **PROHIBIDO** ejecutar `REVOKE CREATE ON SCHEMA public FROM PUBLIC` ni alterar roles de FARENET/FARECOM en este despliegue.
  - Ejecutar únicamente el paso `2.3` para asegurar cero concesiones directas residuales a `faregas_app_user`.
  - **Solución aislada documentada para permisos heredados de `PUBLIC`:**
    1. **Control inmediato sin impacto en FARENET:** Confirmar que `objetos_propiedad_app = 0` y `tablas_no_fg_con_escritura = 0` (el rol aplicativo no puede alterar ni leer fuera de lo autorizado en tablas FARENET y el código backend no emite DDL en runtime), manteniendo monitoreo periódico de `pg_class.relowner = 'faregas_app_user'`.
    2. **Cierre estructural posterior (ventana coordinada con DBA FARENET):** Inventariar explícitamente qué roles de FARENET/FARECOM crean objetos en `public`, otorgarles `GRANT CREATE ON SCHEMA public TO <rol_farenet>` de forma nominal y, solo tras certificar FARENET, retirar `CREATE` a `PUBLIC` (o separar FAREGAS a su propia instancia/base dedicada).

### 2.3 Revocación exclusiva del permiso directo de `faregas_app_user` `[PUNTO DE AUTORIZACIÓN 1 — ESCRITURA SQL]`

> **Autorización requerida:** DBA / responsable aprueba ejecutar únicamente `REVOKE CREATE ON SCHEMA public FROM faregas_app_user` con rol administrativo (`fareserver` o admin RDS). **No toca `PUBLIC` ni roles ajenos.**

```powershell
$env:FG_DBA_USER = Read-Host "Usuario administrativo RDS (recomendado: fareserver)"
$secPwd = Read-Host "Password administrativo RDS" -AsSecureString
$bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secPwd)
$env:FG_DBA_PASS = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
[System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)

@'
const path = require('path');
const backendDir = 'C:\\FAREGAS\\BACKEND';
const dotenv = require(path.join(backendDir, 'node_modules', 'dotenv'));
const { Client } = require(path.join(backendDir, 'node_modules', 'pg'));
dotenv.config({ path: 'C:\\FAREGAS\\CONFIG\\prevalidacion.env' });

(async () => {
  const c = new Client({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 5432),
    database: process.env.DB_NAME, user: process.env.FG_DBA_USER, password: process.env.FG_DBA_PASS
  });
  await c.connect();
  try {
    await c.query('BEGIN');
    await c.query('REVOKE CREATE ON SCHEMA public FROM faregas_app_user');
    await c.query('GRANT USAGE ON SCHEMA public TO faregas_app_user');
    await c.query('COMMIT');
    console.table((await c.query(`
      SELECT has_schema_privilege('faregas_app_user', 'public', 'USAGE')  AS app_usage,
             has_schema_privilege('faregas_app_user', 'public', 'CREATE') AS app_create,
             has_schema_privilege('public', 'public', 'CREATE')           AS public_create
    `)).rows);
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
  finally { await c.end(); }
})().catch((e) => { console.error(e.code, e.message); process.exit(1); });
'@ | & "C:\FAREGAS\runtime\node\node-v22.23.5-win-x64\node.exe"
```

---

## FASE 3 — INSPECCIÓN DE `iniciar-faregas.ps1`, DETENCIÓN CONTROLADA Y MIGRACIÓN 013

### 3.1 Revisar el comportamiento real de `C:\FAREGAS\INSTALL\iniciar-faregas.ps1` `[SOLO LECTURA]`

Antes de detener o relanzar FAREGAS, inspeccionar el script real para saber si inicia en primer plano (bloqueante), en segundo plano (`Start-Process`), o mediante un Servicio/Tarea Programada:

```powershell
Get-Content -Path "C:\FAREGAS\INSTALL\iniciar-faregas.ps1"
```

### 3.2 Detención controlada exclusiva de FAREGAS en puerto `3001` `[PUNTO DE AUTORIZACIÓN 2 — CONTROL DE PROCESO FAREGAS]`

> **Autorización requerida:** Aprobar pausa breve **exclusivamente** del proceso `node.exe` de `C:\FAREGAS\BACKEND\app.js` en el puerto `3001`. **NO detiene IIS, FARECOM ni otros procesos.**  
> Intenta cierre ordenado primero (sin `Stop-Process -Force`); solo escala a terminación forzada si tras 10 segundos el proceso verificado de FAREGAS no liberó el puerto `3001`.

```powershell
$conn3001 = Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue
if ($conn3001) {
    foreach ($c in $conn3001) {
        $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$($c.OwningProcess)" -ErrorAction SilentlyContinue
        if (-not ($proc -and $proc.Name -eq 'node.exe' -and $proc.CommandLine -match 'FAREGAS\\BACKEND\\app\.js')) {
            throw "ABORTADO: PID $($c.OwningProcess) en puerto 3001 no corresponde a C:\FAREGAS\BACKEND\app.js"
        }

        Write-Host "Solicitando cierre ordenado a PID=$($proc.ProcessId) (FAREGAS puerto 3001)..."
        # 1. Intento de cierre ordenado sin /F ni -Force
        $psProc = Get-Process -Id $proc.ProcessId -ErrorAction SilentlyContinue
        if ($psProc) { [void]$psProc.CloseMainWindow() }
        & taskkill.exe /PID $proc.ProcessId 2>$null | Out-Null

        # 2. Esperar hasta 10 segundos a que libere el puerto 3001 limpiamente
        $cerrado = $false
        for ($i = 0; $i -lt 10; $i++) {
            Start-Sleep -Seconds 1
            if (-not (Get-Process -Id $proc.ProcessId -ErrorAction SilentlyContinue)) {
                $cerrado = $true
                break
            }
        }

        # 3. Solo si no respondio al cierre ordenado, solicitar confirmacion explicita antes de forzar
        if (-not $cerrado) {
            $resp = Read-Host "PID $($proc.ProcessId) no respondio en 10s. Escriba FORZAR para terminar solo este PID FAREGAS"
            if ($resp -ne 'FORZAR') { throw "Detencion cancelada por el operador." }
            Stop-Process -Id $proc.ProcessId -Force
            Start-Sleep -Seconds 2
        }
    }
}

if (Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue) {
    throw "ERROR: El puerto 3001 sigue ocupado."
}
Write-Host "OK Puerto 3001 libre (0 procesos FAREGAS). IIS en puerto 80 intacto:"
Get-NetTCPConnection -LocalPort 80 -State Listen | Select-Object LocalAddress, LocalPort, State, OwningProcess
```

### 3.3 Migración 013 — Fase 1 (transaccional) y Fase 2 (sentencias individuales sin `.split(';')`) `[PUNTO DE AUTORIZACIÓN 3 — ESCRITURA SQL]`

> **Autorización requerida:** Confirmar que existe snapshot RDS `available` (Paso 1.1) y que el puerto `3001` está libre (Paso 3.2).  
> **Verificación de integridad:** El ejecutor valida los SHA-256 oficiales de ambos archivos SQL antes de correrlos y ejecuta las **4 sentencias exactas de `013_fg_cuenta_bancaria_minima_fase2_online.sql` de forma individual (sin `.split(';')` y fuera de transacción)**, 100% compatible con PostgreSQL 17.9.

```powershell
$env:FG_SQL_DIR = Join-Path $tempDir "modules\faregas\database\migrations"

@'
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const backendDir = 'C:\\FAREGAS\\BACKEND';
const dotenv = require(path.join(backendDir, 'node_modules', 'dotenv'));
const { Client } = require(path.join(backendDir, 'node_modules', 'pg'));
dotenv.config({ path: 'C:\\FAREGAS\\CONFIG\\prevalidacion.env' });

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex').toUpperCase();

(async () => {
  const sqlDir = process.env.FG_SQL_DIR;
  const f1Path = path.join(sqlDir, '013_fg_cuenta_bancaria_minima_fase1.sql');
  const f2Path = path.join(sqlDir, '013_fg_cuenta_bancaria_minima_fase2_online.sql');

  const f1Buf = fs.readFileSync(f1Path);
  const f2Buf = fs.readFileSync(f2Path);

  const expectedF1 = '5BDD4D0F6645052717C57285345E4880430A2AABFF3E34FB55E9DA9F27EA9DB2';
  const expectedF2 = '9C62024AFEAE3AA5C611C394CA586C440BEFE3ABF0A4684F79847428B4376D5B';

  if (sha256(f1Buf) !== expectedF1) throw new Error('SHA-256 invalido en Fase 1 SQL');
  if (sha256(f2Buf) !== expectedF2) throw new Error('SHA-256 invalido en Fase 2 SQL');

  const c = new Client({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 5432),
    database: process.env.DB_NAME, user: process.env.FG_DBA_USER, password: process.env.FG_DBA_PASS
  });
  await c.connect();
  try {
    // FASE 1: Bloque atomico BEGIN ... COMMIT (rollback automatico ante cualquier error)
    console.log('>>> [FASE 1] Ejecutando 013_fg_cuenta_bancaria_minima_fase1.sql ...');
    await c.query(f1Buf.toString('utf8'));
    console.log('OK [FASE 1] Confirmada.');

    // FASE 2: 4 sentencias exactas verificadas del archivo fase2_online.sql,
    // ejecutadas individualmente fuera de transaccion (sin .split(';'), compatible PG 17.9)
    console.log('>>> [FASE 2] Ejecutando validacion de constraints e indice CONCURRENTLY ...');
    await c.query("SET lock_timeout = '5s'");
    await c.query('ALTER TABLE public.fg_pago VALIDATE CONSTRAINT fk_fg_pago_cuenta_bancaria');
    await c.query('ALTER TABLE public.fg_pago VALIDATE CONSTRAINT ck_fg_pago_cuenta_bancaria');
    await c.query(`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_fg_pago_cuenta_bancaria
          ON public.fg_pago (cuenta_bancaria_key)
          WHERE cuenta_bancaria_key IS NOT NULL
    `);
    console.log('OK [FASE 2] Completada.');

    // Comprobar FKs intactas + constraints validadas + indice VALID
    const fks = await c.query(`
      SELECT conname, contype, convalidated,
             CASE WHEN contype = 'f' THEN confrelid::regclass::text ELSE NULL END AS tabla_referenciada
      FROM pg_catalog.pg_constraint
      WHERE conrelid = 'public.fg_pago'::regclass AND contype IN ('f', 'c')
      ORDER BY contype, conname
    `);
    console.table(fks.rows);

    const idx = await c.query(`
      SELECT i.relname AS indice, x.indisvalid, x.indisready
      FROM pg_catalog.pg_index x
      JOIN pg_catalog.pg_class i ON i.oid = x.indexrelid
      WHERE i.relname = 'ix_fg_pago_cuenta_bancaria'
    `);
    console.table(idx.rows);
    if (!idx.rows[0] || !idx.rows[0].indisvalid) {
      throw new Error('ALERTA: ix_fg_pago_cuenta_bancaria no quedo en estado indisvalid=true');
    }
  } finally { await c.end(); }
})().catch((e) => { console.error('ERROR MIGRACION 013:', e.code, e.message); process.exit(1); });
'@ | & "C:\FAREGAS\runtime\node\node-v22.23.5-win-x64\node.exe"
```

### 3.4 Alta y activación de la cuenta bancaria oficial autorizada `[PUNTO DE AUTORIZACIÓN 4 — ESCRITURA SQL]`

> **Autorización requerida:** Contabilidad/Finanzas confirma los datos oficiales de la cuenta bancaria de FAREGAS.

```powershell
$env:FG_CTA_KEY    = Read-Host "Clave interna de cuenta (ej. FG_BBVA_01)"
$env:FG_CTA_BKEY   = Read-Host "Clave de entidad bancaria (ej. 6)"
$env:FG_CTA_BNOM   = Read-Host "Nombre oficial del banco"
$env:FG_CTA_NUM    = Read-Host "Numero de cuenta completo con guiones"
$env:FG_CTA_CORTO  = Read-Host "Numero corto (solo digitos)"
$env:FG_CTA_CCI    = Read-Host "CCI (20 digitos)"
$env:FG_CTA_MOTIVO = "Alta inicial autorizada por Contabilidad"

@'
const path = require('path');
const backendDir = 'C:\\FAREGAS\\BACKEND';
const dotenv = require(path.join(backendDir, 'node_modules', 'dotenv'));
const { Client } = require(path.join(backendDir, 'node_modules', 'pg'));
dotenv.config({ path: 'C:\\FAREGAS\\CONFIG\\prevalidacion.env' });

(async () => {
  const c = new Client({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 5432),
    database: process.env.DB_NAME, user: process.env.FG_DBA_USER, password: process.env.FG_DBA_PASS
  });
  await c.connect();
  try {
    await c.query('BEGIN');
    await c.query(`
      INSERT INTO public.fg_cuenta_bancaria
        (key, empresa_key, entidad_key, entidad_nombre, numero, numero_corto, cci, activo)
      VALUES ($1, 'FAREGAS', $2, $3, $4, $5, $6, false)
    `, [process.env.FG_CTA_KEY, process.env.FG_CTA_BKEY, process.env.FG_CTA_BNOM,
        process.env.FG_CTA_NUM, process.env.FG_CTA_CORTO, process.env.FG_CTA_CCI]);
    await c.query('SELECT public.fg_gestionar_cuenta_bancaria(NULL, $1, $2)', [
      process.env.FG_CTA_KEY, process.env.FG_CTA_MOTIVO
    ]);
    await c.query('COMMIT');
    console.table((await c.query('SELECT key, empresa_key, entidad_key, entidad_nombre, numero, activo FROM public.fg_cuenta_bancaria')).rows);
    console.table((await c.query('SELECT id, accion, cuenta_anterior, cuenta_nueva, motivo FROM public.fg_cuenta_bancaria_rotacion ORDER BY id DESC LIMIT 5')).rows);
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
  finally { await c.end(); }
})().catch((e) => { console.error('ERROR ALTA CUENTA:', e.code, e.message); process.exit(1); });
'@ | & "C:\FAREGAS\runtime\node\node-v22.23.5-win-x64\node.exe"

Remove-Item Env:FG_DBA_USER, Env:FG_DBA_PASS, Env:FG_CTA_KEY, Env:FG_CTA_BKEY, Env:FG_CTA_BNOM, Env:FG_CTA_NUM, Env:FG_CTA_CORTO, Env:FG_CTA_CCI, Env:FG_CTA_MOTIVO, Env:FG_SQL_DIR -ErrorAction SilentlyContinue
```

---

## FASE 4 — ACTUALIZACIÓN EXCLUSIVA DEL BACKEND FAREGAS

### 4.1 Copia verificada de los 19 archivos + sintaxis Node.js + invarianza `[PUNTO DE AUTORIZACIÓN 5 — ESCRITURA EN DISCO]`

```powershell
$ErrorActionPreference = "Stop"
$nodeExe = "C:\FAREGAS\runtime\node\node-v22.23.5-win-x64\node.exe"

foreach ($r in $registro) {
    $src = Join-Path $tempDir $r.relPath
    New-Item -ItemType Directory -Path (Split-Path -Path $r.destPath -Parent) -Force | Out-Null
    Copy-Item -Path $src -Destination $r.destPath -Force

    if ((Get-FileHash -Path $r.destPath -Algorithm SHA256).Hash.ToUpper() -ne $r.hashNuevo) {
        throw "Hash mismatch tras copia: $($r.relPath)"
    }
    if ($r.destPath.EndsWith(".js")) {
        & $nodeExe -c $r.destPath
        if ($LASTEXITCODE -ne 0) { throw "Error de sintaxis Node.js en $($r.relPath)" }
    }
}

foreach ($p in $preCrit.Keys) {
    if ((Get-FileHash -Path $p -Algorithm SHA256).Hash.ToUpper() -ne $preCrit[$p]) {
        throw "ERROR CRITICO: Archivo critico alterado: $p"
    }
    Write-Host "OK Invarianza confirmada: $p"
}

Remove-Item -Path $tempDir -Recurse -Force
Write-Host "OK Parche bancario aplicado en C:\FAREGAS\BACKEND. Respaldo fiel: $backupDir"
```

### 4.2 Arranque único y no bloqueante mediante `iniciar-faregas.ps1` `[PUNTO DE AUTORIZACIÓN 6 — ARRANQUE DE PROCESO FAREGAS]`

> **Control anti-duplicados y no bloqueo:**
> 1. Verifica que **0** procesos escuchen en `3001` y **0** procesos `node.exe` corran `C:\FAREGAS\BACKEND\app.js`.
> 2. Según lo inspeccionado en el Paso 3.1:
>    - Si `iniciar-faregas.ps1` **ya desacopla el proceso** (`Start-Process` o Servicio/Tarea), ejecutar **Opción A**.
>    - Si `iniciar-faregas.ps1` **bloquea la consola en primer plano**, ejecutar **Opción B** (abre una ventana dedicada para `iniciar-faregas.ps1` sin bloquear la consola actual de verificación).
> 3. Espera en bucle acotado (hasta 15 s) hasta confirmar **exactamente 1 listener en `3001`** y **exactamente 1 proceso `node.exe` de FAREGAS**.

```powershell
# Pre-check estricto anti-duplicados
$prePort = Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue
$preNode = Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -match 'FAREGAS\\BACKEND\\app\.js' }
if ($prePort -or $preNode) {
    throw "ABORTADO: Ya existe una instancia de FAREGAS activa en puerto 3001 o en ejecucion."
}

# ELEGIR UNA SOLA OPCION SEGUN LO OBSERVADO EN PASO 3.1:
# Opcion A (si iniciar-faregas.ps1 lanza en segundo plano / servicio y retorna inmediatamente):
# & "C:\FAREGAS\INSTALL\iniciar-faregas.ps1"

# Opcion B (si iniciar-faregas.ps1 corre en primer plano bloqueante, para NO bloquear esta consola):
Start-Process -FilePath "powershell.exe" -ArgumentList @("-NoExit", "-ExecutionPolicy", "Bypass", "-File", "C:\FAREGAS\INSTALL\iniciar-faregas.ps1")

# Espera acotada (max 15s) y verificacion de instancia unica
$activo = $null
for ($i = 0; $i -lt 15; $i++) {
    Start-Sleep -Seconds 1
    $activo = Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue
    if ($activo) { break }
}
if (($activo | Measure-Object).Count -ne 1) {
    throw "ERROR: Se esperaba exactamente 1 listener en puerto 3001."
}
$nodosFaregas = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'FAREGAS\\BACKEND\\app\.js' })
if ($nodosFaregas.Count -ne 1) {
    throw "ERROR: Se detectaron $($nodosFaregas.Count) instancias de C:\FAREGAS\BACKEND\app.js (se requiere exactamente 1)."
}
Write-Host "OK Instancia unica FAREGAS activa en puerto 3001 (PID=$($activo.OwningProcess))."
```

---

## FASE 5 — VERIFICACIÓN FUNCIONAL Y DE SEGURIDAD (SOLO LECTURA)

```powershell
# 1. Confirmar 1 proceso en 3001 (FAREGAS) y puerto 80 (IIS/FARECOM) intacto
Get-NetTCPConnection -LocalPort 3001, 80 -State Listen |
    Select-Object LocalAddress, LocalPort, State, OwningProcess | Format-Table -AutoSize

# 2. Health check HTTP en puerto real 3001
Invoke-RestMethod -Uri "http://127.0.0.1:3001/api/health" | Format-List

# 3. Verificacion SQL de cuenta activa y privilegios minimos como faregas_app_user (solo lectura)
@'
const path = require('path');
const backendDir = 'C:\\FAREGAS\\BACKEND';
const dotenv = require(path.join(backendDir, 'node_modules', 'dotenv'));
const { Client } = require(path.join(backendDir, 'node_modules', 'pg'));
dotenv.config({ path: 'C:\\FAREGAS\\CONFIG\\prevalidacion.env' });

(async () => {
  const c = new Client({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 5432),
    database: process.env.DB_NAME, user: process.env.DB_USER, password: process.env.DB_PASSWORD,
    options: '-c default_transaction_read_only=on'
  });
  await c.connect();
  try {
    console.table((await c.query("SELECT key, entidad_key, entidad_nombre, numero, activo FROM public.fg_cuenta_bancaria WHERE empresa_key = 'FAREGAS' AND activo IS TRUE")).rows);
    console.table((await c.query(`
      SELECT has_table_privilege('faregas_app_user', 'public.fg_cuenta_bancaria', 'SELECT') AS app_lee_cuenta,
             has_table_privilege('faregas_app_user', 'public.fg_cuenta_bancaria', 'INSERT,UPDATE,DELETE,TRUNCATE')
               OR has_any_column_privilege('faregas_app_user', 'public.fg_cuenta_bancaria', 'INSERT,UPDATE') AS app_escribe_cuenta,
             has_table_privilege('faregas_app_user', 'public.fg_cuenta_bancaria_rotacion', 'SELECT,INSERT,UPDATE,DELETE') AS app_toca_rotacion,
             has_function_privilege('faregas_app_user', 'public.fg_gestionar_cuenta_bancaria(text,text,text)', 'EXECUTE') AS app_ejecuta_rotacion,
             has_table_privilege('public', 'public.fg_cuenta_bancaria', 'SELECT,INSERT,UPDATE,DELETE') AS public_toca_cuenta
    `)).rows);
  } finally { await c.end(); }
})().catch((e) => { console.error(e.code, e.message); process.exit(1); });
'@ | & "C:\FAREGAS\runtime\node\node-v22.23.5-win-x64\node.exe"
```

En el navegador dentro de la sesión RDP (`http://127.0.0.1:3001`):
1. Iniciar sesión en FAREGAS y abrir el paso de pagos (certificado / duplicado / chips).
2. Confirmar que desapareció **`CUENTA_FAREGAS_NO_CONFIGURADA`** y se muestra la cuenta bancaria oficial de FAREGAS.
3. Confirmar que NubeFact y CRON siguen deshabilitados y que FARECOM en puerto `80` continúa sin interrupciones.

---

## FASE 6 — REVERSIÓN Y LÍMITES REALES DE ROLLBACK

### 6.1 Límites reales de rollback en PostgreSQL 17.9

| Fase SQL | Comportamiento ante fallo | Límite real de reversión |
|---|---|---|
| **Fase 1 (`BEGIN...COMMIT`)** | Atómica. Cualquier error (incluido `55P03 lock_timeout`) ejecuta `ROLLBACK` total automático sin dejar objetos parciales. | Tras `COMMIT`, los objetos aditivos (`fg_cuenta_bancaria`, columnas `NULL` en `fg_pago`) quedan creados y **son inocuos** para el código anterior mientras `cuenta_bancaria_key` tenga `0` filas; no requiere `DROP` de emergencia ni tocar FARENET. |
| **Fase 2 (`VALIDATE` + `INDEX CONCURRENTLY`)** | **NO transaccional** (cada sentencia confirma por separado). | Si falla un `VALIDATE CONSTRAINT`, la restricción sigue como `NOT VALID` y se puede reintentar. Si falla `CREATE INDEX CONCURRENTLY`, puede quedar un índice `indisvalid = false` (`INVALID`), que se limpia sin bloqueo con `DROP INDEX CONCURRENTLY IF EXISTS public.ix_fg_pago_cuenta_bancaria;` antes de reintentar. |
| **Snapshot RDS** | Respaldo a nivel instancia completa. | **No usar** para restaurar in-place porque sobrescribiría transacciones recientes de FARENET/FARECOM; solo para recuperación selectiva en una instancia RDS temporal aparte. |

### 6.2 Reversión controlada del backend (con `0` pagos nuevos en `fg_pago`) `[PUNTO DE AUTORIZACIÓN 7 — ESCRITURA EN DISCO]`

1. Detener exclusivamente el proceso FAREGAS en puerto `3001` usando el procedimiento controlado del Paso `3.2`.
2. Restaurar exactamente los archivos previos desde `REGISTRO_ESTADO_PREVIO.json`:

```powershell
$ErrorActionPreference = "Stop"
$latest = Get-ChildItem -Path "C:\FAREGAS" -Directory -Filter "BACKUP_BANCO_*" |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (!$latest) { throw "No se encontro carpeta BACKUP_BANCO_* en C:\FAREGAS" }

$reg = Get-Content -Path (Join-Path $latest.FullName "REGISTRO_ESTADO_PREVIO.json") -Raw -Encoding UTF8 | ConvertFrom-Json
foreach ($item in $reg) {
    if ($item.existia) {
        Copy-Item -Path $item.backupPath -Destination $item.destPath -Force
        Write-Host "[RESTAURADO] $($item.relPath)"
    } elseif (Test-Path -Path $item.destPath) {
        Remove-Item -Path $item.destPath -Force
        Write-Host "[ELIMINADO NUEVO] $($item.relPath)"
    }
}
Write-Host "OK Backend restaurado desde $($latest.FullName)."
```

3. Reanudar exclusivamente FAREGAS aplicando el Paso `4.2` y verificar 1 único listener en puerto `3001`.
4. Si ya se hubieran registrado pagos con `cuenta_bancaria_key IS NOT NULL` y el error fuera únicamente la cuenta cargada, **no** borrar pagos ni revertir binarios: rotar o desactivar vía `SELECT public.fg_gestionar_cuenta_bancaria('<actual>', '<nueva_o_NULL>', '<motivo>');`.

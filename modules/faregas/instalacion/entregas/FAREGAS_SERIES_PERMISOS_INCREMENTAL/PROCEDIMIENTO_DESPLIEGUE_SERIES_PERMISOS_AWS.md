# FAREGAS AWS — Procedimiento Coordinado de Despliegue Incremental (Series de Facturación + Módulos y Permisos)

- **Entrega:** `FAREGAS-SERIES-PERMISOS-01`
- **Instancia EC2 destino:** `i-0d79015a1c2551a23` (coexiste con FARECOM en IIS puerto `80`)
- **Rutas reales AWS:**
  - Backend: `C:\FAREGAS\BACKEND` (`app.js`, Node.js `v22.23.5`, puerto `3001`)
  - Frontend: `C:\FAREGAS\FRONTEND` (Vite build servido desde esta carpeta; `web.config`, `favicon.svg`, `icons.svg`, `img/*` y `robots.txt` se preservan intactos)
  - Arranque: `C:\FAREGAS\INSTALL\iniciar-faregas.ps1`
  - Configuración: `C:\FAREGAS\CONFIG\prevalidacion.env` (`NUBEFACT_ENABLED=false`)
- **Alcance BD:** **Ningún script SQL ni cambio en PostgreSQL** (compatible con parche bancario `013` / `FG_BBVA_01`, sin dependencia alguna de la migración `014`, sin tocar tablas sin prefijo `fg_`).

---

## 1. Inventario Certificado y SHA-256

| Archivo | Bytes | SHA-256 |
|---|---:|---|
| `FAREGAS_BACKEND_SERIES_PERMISOS_INCREMENTAL.zip` | 28,090 | `A95B9E186610E9D5CB2823160BC1BA6F122CE9C4396C836A24697DBAE341B6C4` |
| `FAREGAS_FRONTEND_SERIES_PERMISOS_INCREMENTAL.zip` | 644,767 | `92DD3C518E358F81ED72A090B74528B88EC9A38B9D0AC42DF072469CB306BF46` |
| `MANIFIESTO_SHA256.json` | 46,839 | `2C4DEE45083E1B4A8F2666D69C20E9F5805A87BCD1AB4D2C0C4D5EA7BCE0C336` |
| `Instalar-SeriesPermisosFaregas.ps1` | 11,823 | `602EB0A4D7CFE18AA5D20A2EE8DD2EF9829991CCE408F72B95BF4153ADAD20D1` |
| `prueba-guards-facturacion.cjs` | 2,467 | `C3A9577355C7BF78CC2EF4A3A5D454C86864B7CD09C300E3A42EA11398C68027` |

### Compatibilidad con parches previos en AWS (sin sobrescritura)
- **Parche bancario `013`** (`FAREGAS_PARCHE_BANCARIO_MINIMO_AWS.zip`, SHA-256 `F37A61FBF880BA2AC0C948732B036584AE176C3769E67D311C45A2614ACC727F`): se conservan intactos los 15 archivos bancarios restantes y `faregas-resumen-tributario.service.js` conserva `COALESCE(p.entidad_bancaria_nombre_snapshot, ef.nombre)` y el `LEFT JOIN tarjeta` sin objetos de `014`.
- **Parche `NUBEFACT_DESHABILITADO`** (`FAREGAS_AWS_INCREMENTAL_NUBEFACT_DESHABILITADO.zip`, SHA-256 `44EAE41A90F013C4540FFC93EDA6F5F47BE48D1873F927F123439B2C32B55706`): `faregas-nubefact-config.service.js` permanece intacto (`A37BFDC9...`) y `faregas-resumen-tributario.service.js` evoluciona exactamente sobre `2B76195B...` manteniendo el bloqueo de emisión cuando `NUBEFACT_ENABLED=false`.

### Estrategia anti-mezcla de assets en Frontend (`C:\FAREGAS\FRONTEND`)
1. El paquete frontend contiene **45 archivos**: 44 nuevos chunks JS con hash de Vite 8.0.16 (`assets/*`) + `index.html`.
2. **Orden atómico de publicación:** primero se copian los 44 archivos `assets/*` con nombre hasheado nuevo (sin borrar los assets previos ni tocar `web.config`, `favicon.svg`, `icons.svg`, `img/*` ni `robots.txt`) y **al final** se reemplaza `index.html` atómicamente con `[IO.File]::Replace(...)`.
3. Al conservar los assets del build anterior en `C:\FAREGAS\FRONTEND\assets\`, si se ejecuta rollback restaurando el `index.html` previo, todas sus referencias siguen existiendo íntegramente sin enlaces rotos.

---

## 2. Restricciones Absolutas

- **NO** ejecutar scripts SQL ni modificar PostgreSQL ni tablas sin prefijo `fg_`.
- **NO** reiniciar EC2, RDS, IIS (`W3SVC`) ni servicios de FARECOM (puerto `80`).
- **NO** habilitar `NUBEFACT_ENABLED` ni alterar series, correlativos o permisos en BD.
- **NO** lanzar una segunda instancia de Node.js en puerto `3001`.
- Desplegar **Backend y Frontend juntos en la misma ventana** y, si aplica rollback, **revertir ambos juntos** con el mismo `-IdEjecucion`.

---

## 3. Fase 0 — Verificación Previa de SOLO LECTURA en AWS

Ejecutar en PowerShell sobre el servidor EC2 **antes de copiar o modificar nada** para confirmar hashes actuales, proceso Node.js en `3001` y estado de banderas NubeFact (sin mostrar secretos):

```powershell
# SOLO LECTURA — Hashes actuales de Backend (5 objetivo + parches previos) y Frontend (index.html)
$ErrorActionPreference = 'Stop'

Write-Host '=== 1. Proceso FAREGAS en puerto 3001 (solo lectura) ==='
Get-NetTCPConnection -State Listen | Where-Object LocalPort -EQ 3001 |
  Select-Object LocalAddress, LocalPort, OwningProcess | Format-Table -AutoSize
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -match '(?i)FAREGAS' -or $_.ExecutablePath -match '(?i)FAREGAS' } |
  Select-Object ProcessId, ExecutablePath, CommandLine | Format-List

Write-Host '=== 2. Banderas no sensibles de prevalidacion.env ==='
Select-String -Path 'C:\FAREGAS\CONFIG\prevalidacion.env' -Pattern '^(PORT|HOST|APP_DATABASE_ENVIRONMENT|NUBEFACT_ENABLED|NUBEFACT_SIMULATION_ENABLED|FAREGAS_NUBEFACT_DEMO_ONLY|FAREGAS_DB_ENABLED|FRONTEND_DIR)=' |
  ForEach-Object { $_.Line }

Write-Host '=== 3. Hashes actuales de los 5 archivos backend a actualizar + archivos clave de parches previos ==='
$backendFiles = @(
  'modules\faregas\services\faregas-resumen-tributario.service.js',
  'modules\faregas\services\faregas-correlativos-nubefact.service.js',
  'modules\faregas\services\faregas-usuarios.service.js',
  'modules\faregas\services\faregas-permisos-sensibles.service.js',
  'modules\faregas\services\faregas-permisos-sensibles.constants.js',
  'modules\faregas\services\faregas-nubefact-config.service.js',
  'modules\faregas\services\faregas-cuenta-bancaria.service.js',
  'modules\faregas\services\faregas-pagos.service.js',
  'app.js'
)
foreach ($rel in $backendFiles) {
  $p = Join-Path 'C:\FAREGAS\BACKEND' $rel
  if (Test-Path -LiteralPath $p) {
    $h = (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash
    Write-Host "$rel | $h"
  } else {
    Write-Host "$rel | NO EXISTE"
  }
}

Write-Host '=== 4. Hash actual de Frontend index.html y conteo de assets ==='
$idx = 'C:\FAREGAS\FRONTEND\index.html'
Write-Host "index.html | $((Get-FileHash -LiteralPath $idx -Algorithm SHA256).Hash)"
Write-Host "web.config existe=$(Test-Path -LiteralPath 'C:\FAREGAS\FRONTEND\web.config')"
Write-Host "assets count=$((Get-ChildItem -LiteralPath 'C:\FAREGAS\FRONTEND\assets' -File).Count)"
```

### Resultados esperados en Fase 0 (si alguno difiere, **DETENERSE** y reportar antes de aplicar)
- `faregas-resumen-tributario.service.js`: `2B76195B2B62F079225C05A204B0F3F4AA4841F9CA9F656B2764E280092B8D86`
- `faregas-correlativos-nubefact.service.js`: `62A52646587A3ABC564B5252BB68FBEC69D981AD19922E5746F708338A8EAEC9`
- `faregas-usuarios.service.js`: `300C3CB7D98C175E3E88840C291CB82A8FB5FE7619F98CB00CE88C63A6D57ABB`
- `faregas-permisos-sensibles.service.js`: `3D8D0173C3DF52277C82BF51FE17D4A5C7D95480096EF4BB60C00EB76DB3C367`
- `faregas-permisos-sensibles.constants.js`: `0C23F2E5FD4068547FBB2A2BB6FE8F61C44F9C13B3B51112816D29894C9F6BF0`
- `faregas-nubefact-config.service.js`: `A37BFDC9C5BA6141B9CCB3C1357972AA7A4A04EAE07AF95690AA6BC8300CDC1D`
- `faregas-cuenta-bancaria.service.js`: `23813CD3103ABFBCFDB1647617F5FFA9EFC897AF03D5CE463A92EABAC020194B`
- `faregas-pagos.service.js`: `28B7ECDBDEC757C54F6D9EFE6050D6DE91F4FA0B88C689E8ECC065E66F9E4D6F`
- `C:\FAREGAS\FRONTEND\index.html`: `703AC5FA981A7343D977AF944DCBD50F624770E11F82E6490F3805F31D4DF2F2`
- `NUBEFACT_ENABLED=false` y `NUBEFACT_SIMULATION_ENABLED=false`.

---

## 4. Fase 1 — Transferencia y Prevalidación de Solo Lectura en EC2

Copiar la carpeta `FAREGAS_SERIES_PERMISOS_INCREMENTAL` a `C:\FAREGAS\INSTALL\PAQUETES\FAREGAS_SERIES_PERMISOS_INCREMENTAL` y ejecutar (solo lectura):

```powershell
$pkgDir = 'C:\FAREGAS\INSTALL\PAQUETES\FAREGAS_SERIES_PERMISOS_INCREMENTAL'

# 1. Validar SHA-256 de los artefactos de despliegue
Get-ChildItem -LiteralPath $pkgDir -File | Sort-Object Name | ForEach-Object {
  "$((Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash)  $($_.Name)"
}

# 2. Verificar integridad bit a bit de ambos ZIPs contra MANIFIESTO_SHA256.json (solo lectura)
& (Join-Path $pkgDir 'Instalar-SeriesPermisosFaregas.ps1') -Accion VerificarPaquetes

# 3. Prevalidar línea base exacta instalada en C:\FAREGAS\BACKEND y C:\FAREGAS\FRONTEND (solo lectura)
& (Join-Path $pkgDir 'Instalar-SeriesPermisosFaregas.ps1') -Accion Prevalidar
```

Solo continuar a Fase 2 si `Prevalidar` imprime exactamente:
`La base instalada coincide con los artefactos esperados.`

---

## 5. Fase 2 — Detención Controlada Exclusiva de FAREGAS (Puerto 3001)

> **Importante:** Identificar únicamente el `PID` que escucha en `3001` y corresponde a `C:\FAREGAS\BACKEND\app.js`. No tocar IIS (`w3wp.exe`), puerto `80` ni ningún otro proceso.

```powershell
$listeners = @(Get-NetTCPConnection -State Listen | Where-Object LocalPort -EQ 3001)
$pids3001 = @($listeners | Select-Object -ExpandProperty OwningProcess -Unique)
if ($pids3001.Count -ne 1) {
  throw "Cantidad inesperada de procesos en puerto 3001: $($pids3001 -join ', ')"
}
$faregasPid = $pids3001[0]
$proc = Get-CimInstance Win32_Process -Filter "ProcessId=$faregasPid"
if ($proc.Name -ne 'node.exe' -or $proc.CommandLine -notmatch '(?i)C:[/\\]FAREGAS[/\\]BACKEND[/\\]app\.js') {
  throw "El PID $faregasPid no corresponde a C:\FAREGAS\BACKEND\app.js: $($proc.Name) | $($proc.CommandLine)"
}
Write-Host "Deteniendo únicamente FAREGAS PID=$faregasPid ..."
# Intento controlado (sin -Force como primera opción)
Stop-Process -Id $faregasPid -ErrorAction SilentlyContinue
Start-Sleep -Seconds 3
if (Get-Process -Id $faregasPid -ErrorAction SilentlyContinue) {
  Write-Warning "El proceso $faregasPid no finalizó tras 3s; cerrando proceso verificado de FAREGAS..."
  Stop-Process -Id $faregasPid -Force
  Start-Sleep -Seconds 2
}

# Confirmar puerto 3001 libre y cero procesos node de FAREGAS
$check3001 = @(Get-NetTCPConnection -State Listen | Where-Object LocalPort -EQ 3001)
$checkNode = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -match '(?i)C:[/\\]FAREGAS[/\\]BACKEND[/\\]app\.js' -or $_.ExecutablePath -match '(?i)^C:\\FAREGAS\\runtime\\node\\' })
Write-Host "Listeners 3001=$($check3001.Count) | Node FAREGAS=$($checkNode.Count)"
```

---

## 6. Fase 3 — Aplicación Coordinada Backend + Frontend (con Respaldo Verificado)

```powershell
$pkgDir = 'C:\FAREGAS\INSTALL\PAQUETES\FAREGAS_SERIES_PERMISOS_INCREMENTAL'
$idEjecucion = Get-Date -Format 'yyyyMMdd_HHmmss'
Write-Host "ID de ejecución para respaldo y eventual rollback: $idEjecucion"

& (Join-Path $pkgDir 'Instalar-SeriesPermisosFaregas.ps1') `
  -Accion Aplicar `
  -IdEjecucion $idEjecucion `
  -VentanaAutorizada
```

Qué realiza `-Accion Aplicar` de forma determinística:
1. Verifica que `3001` y `node.exe` de FAREGAS estén detenidos.
2. Verifica hashes de ambos ZIPs y de toda la línea base instalada.
3. Crea `C:\FAREGAS\INSTALL\SERIES_PERMISOS_<IdEjecucion>\respaldo\` y copia con verificación SHA-256 los 5 archivos backend previos + `index.html` previo, escribiendo `RESPALDO_VERIFICADO.txt`.
4. Copia los 44 nuevos archivos `assets/*` a `C:\FAREGAS\FRONTEND\assets\` verificando SHA-256 uno a uno (sin borrar assets previos ni tocar `web.config`, `favicon.svg`, `icons.svg`, `img/*`, `robots.txt`).
5. Reemplaza los 5 archivos backend verificando SHA-256 uno a uno.
6. Publica el nuevo `index.html` atómicamente (`[IO.File]::Replace`) y verifica los hashes finales de todo el backend y del build completo de frontend.

---

## 7. Fase 4 — Arranque Único de FAREGAS y Validación Post-Despliegue

### 4.1 Arrancar únicamente FAREGAS (garantizando instancia única)
```powershell
# Verificar antes de arrancar que NO existe ninguna instancia en 3001
if (@(Get-NetTCPConnection -State Listen | Where-Object LocalPort -EQ 3001).Count -gt 0) {
  throw 'Ya existe un proceso escuchando en el puerto 3001. No lanzar una segunda instancia.'
}

# Arrancar en segundo plano usando el script oficial sin bloquear la consola
Start-Process -FilePath 'powershell.exe' `
  -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'C:\FAREGAS\INSTALL\iniciar-faregas.ps1') `
  -WorkingDirectory 'C:\FAREGAS\INSTALL' `
  -WindowStyle Hidden

Start-Sleep -Seconds 5
```

### 4.2 Verificación técnica automatizada
```powershell
$pkgDir = 'C:\FAREGAS\INSTALL\PAQUETES\FAREGAS_SERIES_PERMISOS_INCREMENTAL'
& (Join-Path $pkgDir 'Instalar-SeriesPermisosFaregas.ps1') -Accion VerificarInstalacion
```

Confirmar salida esperada:
- Todos los archivos backend (5 actualizados + 17 preservados de parches previos) y los 57 archivos publicados de frontend verificados por SHA-256.
- Exactamente **1** proceso escuchando en puerto `3001`.
- `HTTP 200 /api/health` (y `HTTP 200 /api/ready` si `app.js` lo expone).
- `GET http://127.0.0.1:3001/` coincide bit a bit (`SHA-256 = 81D0BF3B4352246B7BD34976EB2277C25827E680094145C455FF5A04BB71AF20`) con `C:\FAREGAS\FRONTEND\index.html` (o aviso controlado si IIS sirve directamente la SPA).

### 4.3 Validación funcional controlada (sin emitir a NubeFact ni alterar datos productivos)
1. **Facturación (borrador sin reserva):** abrir un certificado en borrador tipo `BOLETA` (sede correspondiente) y confirmar que previsualiza la serie `B010` con fuente `FG_SERIE_COMPROBANTE` sin reservar correlativo; confirmar que cualquier intento de emisión sigue bloqueado (`503`) mientras `NUBEFACT_ENABLED=false`.
2. **Módulos y permisos:** abrir *Usuarios → Perfiles*, editar un perfil de prueba/control sin marcar revocaciones y verificar que el catálogo muestra todos los menús vigentes (incluidos los clasificados con `modulo = 'FAREGAS'`), que los permisos no visibles/legacy se preservan intactos y que una revocación explícita se aplica correctamente.
3. **Regresión bancaria `013`:** verificar en *Maestros de pago* que continúa devolviendo la cuenta propia `FG_BBVA_01` activa y sin errores.
4. **Coexistencia FARECOM:** verificar que IIS en puerto `80` sigue respondiendo normalmente sin interrupciones.

---

## 8. Fase 5 — Rollback Coordinado (Backend + Frontend)

Si alguna verificación de la Fase 4 falla, ejecutar con el mismo `$idEjecucion` de la Fase 3:

```powershell
$pkgDir = 'C:\FAREGAS\INSTALL\PAQUETES\FAREGAS_SERIES_PERMISOS_INCREMENTAL'
$idEjecucion = '<PEGA_AQUI_EL_ID_YYYYMMDD_HHMMSS>'

# 1. Detener únicamente FAREGAS (puerto 3001) con el procedimiento de la Fase 2
# ...

# 2. Revertir coordinadamente los 5 archivos backend + index.html anterior
& (Join-Path $pkgDir 'Instalar-SeriesPermisosFaregas.ps1') `
  -Accion Revertir `
  -IdEjecucion $idEjecucion `
  -VentanaAutorizada

# 3. Relanzar únicamente Node FAREGAS (Fase 4.1) y comprobar /api/health en 127.0.0.1:3001
Invoke-WebRequest -Uri 'http://127.0.0.1:3001/api/health' -UseBasicParsing -TimeoutSec 10 |
  Select-Object StatusCode, Content
```

> El rollback restaura simultáneamente los 5 servicios backend y el `index.html` anterior (`703AC5FA...`). Dado que los assets del build anterior en `C:\FAREGAS\FRONTEND\assets\` nunca se eliminaron durante `Aplicar`, la SPA anterior vuelve a operar íntegramente de inmediato y el sistema queda exactamente en la línea base previa verificada por `Verify-InstalledBase`.


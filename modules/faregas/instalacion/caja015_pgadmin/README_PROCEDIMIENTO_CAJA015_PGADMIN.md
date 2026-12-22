# FAREGAS Caja Confirmada 015 — Procedimiento de Despliegue AWS (pgAdmin + PowerShell, sin PostgreSQL Client en EC2)

- **Paquete:** `FAREGAS_CAJA015_PGADMIN_AWS.zip`
- **Dependencias eliminadas en EC2:** NO requiere `psql.exe`, NO requiere `pg_dump.exe`, NO requiere servicio libpq `faregas_dba` ni instalar PostgreSQL Client.
- **Línea base verificada:** instalación inicial FAREGAS + parche bancario `013` + `NUBEFACT_DESHABILITADO` + `Series y Permisos`.
- **Alcance estricto:** solo objetos `public.fg_*` y archivos bajo `C:\FAREGAS\BACKEND` y `C:\FAREGAS\FRONTEND`. No toca FARENET, FARECOM, IIS, RDS/EC2 ni habilita NubeFact.

---

## 0. REQUISITO OBLIGATORIO DE RESPALDO POSTGRESQL (CONDICIÓN DE BLOQUEO)

> **IMPORTANTE:** El respaldo de archivos frontend/backend realizado por PowerShell **NO sustituye** un respaldo recuperable de PostgreSQL.
> **Si no existe autorización expresa del DBA o no se cuenta con un respaldo verificable de PostgreSQL, el despliegue queda BLOQUEADO y NO debe ejecutarse la Fase A.**

Antes de ejecutar `02_MIGRAR_CAJA015.sql`, el DBA debe completar y verificar **ambos** (o, como mínimo indispensable, el respaldo lógico `fg_*` verificado más el snapshot RDS):

1. **Snapshot manual de Amazon RDS** sobre la instancia que aloja la base `inspeccion`:
   - Esperar hasta estado `available` antes de ejecutar cualquier DDL.
   - *Limitación operativa:* `inspeccion` es compartida con FARENET/FARECOM; restaurar el snapshot completo solo aplica en contingencia mayor en una instancia nueva para recuperación puntual, nunca sobreescribiendo la instancia compartida en caliente.
2. **Respaldo lógico recuperable exclusivo de objetos `public.fg_*` desde pgAdmin (estación DBA, no en EC2):**
   - En pgAdmin → clic derecho sobre `inspeccion` → **Backup...**
   - Formato: **Custom** (`faregas_fg_antes_015_YYYYMMDD_HHMMSS.backup`) o **Plain** (`.sql`).
   - En pestaña **Objects**: seleccionar **únicamente** las tablas `public.fg_*`.
   - En pestaña **Options**: incluir `Pre-data`, `Data`, `Post-data`.
   - **Verificación de recuperabilidad (estación DBA):** comprobar tamaño > 0 bytes, registrar SHA-256 del archivo y confirmar su índice con `pg_restore --list <archivo.backup>` (en formato Custom) o inspección de cabecera/cierre en formato Plain.

---

## 1. FASE A — BASE DE DATOS MEDIANTE pgAdmin (MANUAL Y AUTORIZADA)

Conectar pgAdmin a la base `inspeccion` (PostgreSQL 17.x, SSL activo) usando el **rol DBA propietario de las tablas `fg_*`** (nunca `faregas_app_user`).

### Paso A.1 — Prevalidación de solo lectura (`01_PREVALIDAR_CAJA015.sql`)
1. Abrir y ejecutar `sql_pgadmin/01_PREVALIDAR_CAJA015.sql` en Query Tool.
2. Validar que el resultado devuelva:
   - `veredicto_prevalidacion = 'APTO_PARA_MIGRAR_015'`
   - `base_datos = 'inspeccion'`
   - `destino_ok = true`, `banco_013_ok = true`, `dba_015_ok = true`, `app_acl_ok = true`, `sin_bloqueos_ok = true`
   - `estado_015 = 'CAJA_015_AUSENTE'`
3. Registrar `can_historicos_cantidad` y `can_historicos_importe` como línea base de auditoría (la migración 015 no modifica esos registros).
4. **Condición de aborto:** si `veredicto_prevalidacion` es `'ABORTAR_NO_EJECUTAR_015'` o `estado_015 = 'CAJA_015_PARCIAL'`, **DETENERSE** y no ejecutar el paso A.2.

### Paso A.2 — Ejecución transaccional de la migración (`02_MIGRAR_CAJA015.sql`)
1. Confirmar que el respaldo PostgreSQL (sección 0) está completado y verificado.
2. Abrir y ejecutar `sql_pgadmin/02_MIGRAR_CAJA015.sql` en Query Tool.
3. El script corre dentro de `BEGIN; SET LOCAL lock_timeout = '5s'; ... COMMIT;` y aborta automáticamente con `ROLLBACK` si no se cumple alguna precondición de base, rol DBA, parche `013` o ausencia previa de `015`.
4. Confirmar `Query returned successfully` sin errores.

### Paso A.3 — Verificación de solo lectura y generación de comprobante (`03_VERIFICAR_CAJA015.sql`)
1. Abrir y ejecutar `sql_pgadmin/03_VERIFICAR_CAJA015.sql` en Query Tool.
2. Verificar en el JSON devuelto (columna `comprobante_caja015`):
   - `"estado_global": "FASE_A_VERIFICADA"`
   - `"banco_013_ok": true`, `"objetos_015_presentes": 8`, `"propietarios_no_app_ok": true`, `"corte_unico_ok": true`, `"permiso_devolucion_activo": true`, `"acl_app_user_ok": true`.
3. Guardar ese JSON exactamente como archivo UTF-8 en EC2:
   `C:\FAREGAS\INSTALL\CAJA015_PGADMIN\comprobante-faseA-caja015.json`

> **Aviso técnico honesto sobre el comprobante:** el archivo JSON exportado desde pgAdmin es una evidencia estructurada del resultado de la Fase A en el momento en que se ejecutó; **por sí solo no constituye una prueba criptográfica del estado actual de la base ni garantiza que no haya cambiado después**. Por eso, en la Fase B el instalador valida el comprobante **y además ejecuta una sonda en vivo de solo lectura** (`Verificar-FaseA-SoloLectura.cjs` con `default_transaction_read_only=on`) usando el `node.exe` y el módulo `pg` ya existentes en `C:\FAREGAS\BACKEND`, cruzando la `huella_estructural_sha256` en vivo contra el comprobante sin requerir `psql.exe`, `pg_dump.exe` ni credenciales adicionales.

---

## 2. FASE B — FRONTEND Y BACKEND MEDIANTE POWERSHELL (EC2)

### Paso B.1 — Verificar integridad del ZIP y extraer en carpeta limpia
```powershell
$zip = 'C:\FAREGAS\INSTALL\FAREGAS_CAJA015_PGADMIN_AWS.zip'
(Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
# Confirmar coincidencia exacta con FAREGAS_CAJA015_PGADMIN_AWS.zip.sha256

$pkgDir = 'C:\FAREGAS\INSTALL\CAJA015_PGADMIN'
Expand-Archive -LiteralPath $zip -DestinationPath $pkgDir -Force
Set-Location $pkgDir

# 1. Verificación interna de los 73 archivos del paquete (solo lectura)
.\Instalar-FaregasCaja015-PgAdmin.ps1 -Accion VerificarPaquete
```

### Paso B.2 — Obtener huella aprobada del lanzador exclusivo y Prevalidar Fase B (solo lectura)
```powershell
# Confirmar y aprobar la huella actual del lanzador exclusivo de FAREGAS
$shaLauncher = (Get-FileHash -LiteralPath 'C:\FAREGAS\INSTALL\iniciar-faregas.ps1' -Algorithm SHA256).Hash
Write-Host "SHA256 iniciar-faregas.ps1 = $shaLauncher"

# Prevalidación integral de solo lectura:
# - Verifica los hashes base de AWS (12 backend + 10 guardias + 57 frontend)
# - Valida el comprobante pgAdmin de Fase A
# - Ejecuta la sonda viva de solo lectura en RDS (Node + pg) y cruza huella estructural
# - Verifica que el puerto 3001 pertenece exclusivamente a Node.js de FAREGAS
.\Instalar-FaregasCaja015-PgAdmin.ps1 `
  -Accion Prevalidar `
  -Sha256Arranque $shaLauncher `
  -ComprobanteFaseA 'C:\FAREGAS\INSTALL\CAJA015_PGADMIN\comprobante-faseA-caja015.json'
```

Solo continuar al Paso B.3 si imprime:
`Prevalidación Fase B aprobada. Bases backend/frontend coinciden | Fase A=COMPROBANTE_Y_SONDA_VIVA.`

### Paso B.3 — Instalación autorizada (en ventana coordinada sin operadores activos)
```powershell
.\Instalar-FaregasCaja015-PgAdmin.ps1 `
  -Accion Instalar `
  -AutorizarInstalacion `
  -AutorizarReinicioFaregas `
  -Sha256Arranque $shaLauncher `
  -ComprobanteFaseA 'C:\FAREGAS\INSTALL\CAJA015_PGADMIN\comprobante-faseA-caja015.json'
```

Acciones automáticas que ejecuta con verificación SHA-256:
1. Respalda en `C:\FAREGAS\INSTALL\CAJA015_PGADMIN_<IdRespaldo>\` los 10 archivos backend a reemplazar, el `index.html` previo y una copia del comprobante Fase A.
2. Detiene **exclusivamente** el proceso `node.exe` verificado de FAREGAS en puerto `3001` (nunca toca IIS/puerto `80`/FARECOM).
3. Copia los nuevos assets de `C:\FAREGAS\FRONTEND\assets\` (conservando los assets anteriores y sin tocar `web.config`, `favicon.svg`, `img/*`, `robots.txt`).
4. Reemplaza atómicamente los 12 archivos backend.
5. Relanza únicamente una instancia de FAREGAS con `C:\FAREGAS\INSTALL\iniciar-faregas.ps1` y valida `HTTP 200` en `/api/health` y `/api/faregas/ping`.
6. Publica atómicamente el nuevo `index.html` únicamente después de pasar las comprobaciones HTTP.

Guardar el `IdRespaldo` impreso en consola para trazabilidad y eventual reversión.

### Paso B.4 — Validación funcional post-despliegue (sin activar NubeFact)
1. Verificar que IIS / FARECOM en puerto `80` sigue operando normalmente.
2. Verificar en sesión FAREGAS: autosave de pago preparado NO aumenta cobros en Dashboard; confirmación explícita registra un único cobro; Dashboard y Excel coinciden; `FAREGAS_CONFIRMAR_DEVOLUCION` no fue asignado automáticamente a ningún perfil; `NUBEFACT_ENABLED=false` y cuenta `FG_BBVA_01` intactos.

---

## 3. REVERSIÓN SEGURA DE ARCHIVOS (FASE B)

En caso de requerir rollback de aplicación (con ventana autorizada):

```powershell
Set-Location 'C:\FAREGAS\INSTALL\CAJA015_PGADMIN'
.\Instalar-FaregasCaja015-PgAdmin.ps1 `
  -Accion Revertir `
  -AutorizarInstalacion `
  -AutorizarReinicioFaregas `
  -IdRespaldo '<IdRespaldo>' `
  -Sha256Arranque $shaLauncher
```

- Restaura los 10 archivos backend previos verificados, retira los 2 servicios nuevos (`faregas-caja.service.js`, `faregas-caja-resumen.service.js`), restaura el `index.html` anterior (cuyos assets previos se conservaron intactos) y relanza únicamente Node FAREGAS en puerto `3001`.
- **Conserva la migración aditiva `015`** y toda evidencia contable registrada en PostgreSQL. Si ya hubo movimientos reales de caja con `015`, mantener la operación en pausa hasta conciliar antes de reabrir.


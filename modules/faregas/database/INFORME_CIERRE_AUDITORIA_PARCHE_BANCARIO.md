# INFORME DE CIERRE DE AUDITORÍA — PARCHE BANCARIO MÍNIMO FAREGAS

**Estado:** Preparación y auditoría local completadas (sin despliegue en AWS).  
**Alcance:** Corrección de `CUENTA_FAREGAS_NO_CONFIGURADA` en `inspeccion` mediante objetos `fg_*`, sin ejecutar la migración `014`, sin modificar tablas de FARENET ni el frontend, y sin habilitar NubeFact.

---

## Resumen de los 5 hallazgos cerrados con evidencia

### Hallazgo 1 — Rutas Windows y comandos PowerShell del procedimiento de instalación
- **Problema detectado:** El generador JS anterior construía el procedimiento mediante literales de cadena sin escapar barras invertidas (`\`), corrompiendo rutas como `C:\FAREGAS\runtime\node\...` y `\013_...sql` con caracteres de control; además referenciaba los SQL dentro de `C:\FAREGAS\BACKEND` antes de copiar el paquete.
- **Solución aplicada:**
  - Se reescribió [PROCEDIMIENTO_INSTALACION_PARCHE_BANCARIO_AWS.md](PROCEDIMIENTO_INSTALACION_PARCHE_BANCARIO_AWS.md) directamente en UTF-8 puro, con rutas Windows íntegras (`C:\FAREGAS\INSTALL\...`, `C:\FAREGAS\BACKEND\...`, `C:\FAREGAS\runtime\node\node-v22.23.5-win-x64\node.exe`).
  - Se ordenó el flujo: Paso 0 (solo lectura) → Paso 1 (verificación SHA-256 y extracción a `$tempDir`) → Parte 1 (SQL desde `$tempDir`) → Parte 2 (respaldo fiel + copia a `C:\FAREGAS\BACKEND` + validación SHA-256 + `node -c`).
  - Se corrigió la lectura del companion `.sha256` con `((Get-Content -Path $shaPath -Raw).Trim() -split '\s+')[0].ToUpper()`.
  - El script constructor del ZIP valida automáticamente que el procedimiento contenga **0 caracteres de control prohibidos** y **0 rutas `C:FAREGAS` sin barra invertida**.

### Hallazgo 2 — Eliminación de arranque manual de segunda instancia Node.js y verificaciones de solo lectura en AWS
- **Problema detectado:** El procedimiento previo incluía un comando directo `& "...\node.exe" app.js`, con riesgo de levantar una segunda instancia en paralelo al gestor existente en AWS.
- **Solución aplicada:**
  - Se eliminó por completo cualquier comando que inicie `node.exe app.js` directamente.
  - Se incorporó el bloque **Paso 0 (solo lectura)** para inspeccionar puerto `3000`, procesos `node.exe` (`Win32_Process`), Servicios Windows/NSSM (`Get-Service`), Tareas Programadas (`Get-ScheduledTask`) y puerto `80` (IIS/FARECOM).
  - La pausa y reanudación se ejecutan exclusivamente mediante el gestor identificado, verificando `0` listeners en puerto `3000` antes de aplicar SQL y exactamente `1` listener en puerto `3000` al reanudar.

### Hallazgo 3 — Auditoría del trigger bancario `fg_validar_cuenta_pago_trg` sobre operaciones legítimas
- **Auditoría ejecutada sobre todo el backend:**
  - Únicos `INSERT INTO fg_pago`: `faregas-pagos.service.js` (certificados y duplicados) y `faregas-venta-directa-canonica.service.js` (chips/inventario).
  - Único `DELETE FROM fg_pago`: `faregas-productos-impacto.service.js` (el trigger no actúa en `DELETE`).
  - `UPDATE` en `fg_pago`: al declararse `BEFORE INSERT OR UPDATE OF <columnas bancarias>`, actualizar `estado`, `sendedtooffisis`, `importe` u otras columnas no bancarias **no dispara el trigger**.
  - **Mejora técnica crítica detectada en auditoría:** Las FKs legacy `fk_fg_pago_cuenta` y `fk_fg_pago_entidad` tienen `ON UPDATE CASCADE` desde FARENET (`cuentacorriente`, `entidadfinanciera`). Se añadió guarda explícita `pg_trigger_depth() > 1` (cuando las columnas nuevas permanecen en `NULL` y no cambian operación/fecha) para que un `UPDATE` en cascada iniciado desde tablas padre de FARENET **jamás sea bloqueado por FAREGAS**, mientras cualquier `UPDATE` directo sobre `fg_pago` (`pg_trigger_depth() = 1`) sigue bloqueado con `FG_PAGO_DATOS_BANCARIOS_INMUTABLES`.
  - **Hallazgo adicional corregido en código local:** Durante la auditoría se detectó que un buffer previo del editor había sobrescrito `faregas-pagos.service.js` perdiendo `cuenta_bancaria_key`, `efectivoNuevo` y el parámetro `transaccion = null`; se restauró y verificó con `git diff` y pruebas completas.
- **Evidencia empírica (PostgreSQL 13.18 aislado):** Efectivo y tarjeta funcionan incluso sin cuenta bancaria activa; transferencia válida guarda con FKs legacy en `NULL`; `UPDATE` de `sendedtooffisis`/`estado` pasa; `ON UPDATE CASCADE` desde `cuentacorriente` pasa sin bloqueo; `UPDATE` directo de datos bancarios es rechazado con `FG_PAGO_DATOS_BANCARIOS_INMUTABLES`.

### Hallazgo 4 — Permisos y controles de auditoría de alta y rotación bancaria
- **Brechas detectadas y cerradas en `013_fg_cuenta_bancaria_minima_fase1.sql`:**
  1. `fg_preservar_cuenta_bancaria_trg` se amplió a `BEFORE INSERT OR UPDATE OR DELETE` bloqueando cualquier `INSERT` directo con `activo = true` (`FG_INSERTE_CUENTA_INACTIVA_Y_ACTIVE_CON_FUNCION`), garantizando que el 100% de activaciones, rotaciones y desactivaciones pasen por `fg_gestionar_cuenta_bancaria(...)` y queden auditadas.
  2. Se añadió `fg_preservar_rotacion_cuenta_trg` (`BEFORE UPDATE OR DELETE ON public.fg_cuenta_bancaria_rotacion`) haciendo el historial de auditoría estrictamente *append-only* (`FG_ROTACION_CUENTA_INMUTABLE`).
  3. Se añadieron `REVOKE ALL` explícitos para `PUBLIC` y `faregas_app_user` sobre tablas, secuencia `fg_cuenta_bancaria_rotacion_id_seq` y las 4 funciones `fg_*`, dejando únicamente `GRANT SELECT ON public.fg_cuenta_bancaria TO faregas_app_user`.
- **Evidencia empírica (PostgreSQL 13.18 aislado):** Comprobación con `has_table_privilege`, `has_any_column_privilege`, `has_sequence_privilege` y `has_function_privilege` aprobada al 100% para `faregas_app_user` y `public`.

### Hallazgo 5 — Justificación y prueba de inocuidad de los dos módulos de NubeFact
- **Por qué están incluidos:** En el repositorio local (trabajo previo de Codex conservado por instrucción expresa), `faregas-facturacion.service.js` y `faregas-resumen-tributario.service.js` importan `faregas-nubefact-demo.policy.js` y `nubefact-faregas.client.js`. Incluirlos evita `MODULE_NOT_FOUND` en AWS y mantiene paridad SHA-256 exacta con el repositorio local.
- **Demostración de inocuidad en flujos existentes:**
  - Ambos módulos comprueban `FAREGAS_NUBEFACT_DEMO_ONLY === 'true'`.
  - Cuando esa variable está ausente o en `'false'` (valor por defecto en AWS): `validarConfiguracionDemo()` y `protegerEmisionDemo()` son *no-op*, `obtenerCredenciales()` delega 1:1 a `integrationsConfig.nubefact.obtenerCredenciales()`, y `nubefact-faregas.client.js` delega 1:1 a `services/integrations/nubefact.service.js` sin alterar payloads, credenciales ni banderas.
  - Con `NUBEFACT_ENABLED=false`, la emisión permanece completamente bloqueada.
- **Evidencia empírica:** Prueba automatizada específica en `faregas-cuenta-bancaria-minima.test.js` + 39/39 pruebas de `npm test` aprobadas.

---

## Diferencias respecto al paquete anterior

| Elemento | Paquete anterior | Paquete corregido |
|---|---|---|
| `PROCEDIMIENTO_INSTALACION_PARCHE_BANCARIO_AWS.md` | Rutas corruptas por escapes `\`, incluía `node.exe app.js` directo, orden Parte 1 antes de extraer | Rutas Windows íntegras (validadas automáticamente), cero comandos de arranque paralelo, bloque Paso 0 de solo lectura, orden lógico Paso 1 → Parte 1 → Parte 2 |
| `013_fg_cuenta_bancaria_minima_fase1.sql` | Permitía `INSERT` directo con `activo=true`, log de rotación mutable, sin guarda `ON UPDATE CASCADE` de FARENET | Bloquea `INSERT` con `activo=true`, log de rotación *append-only*, guarda `pg_trigger_depth() > 1` para cascadas FARENET, `REVOKE ALL` completos en `PUBLIC`, secuencia y funciones |
| `013_fg_cuenta_bancaria_minima_fase2_online.sql` y `013_alta_y_rotacion_cuenta_bancaria_plantilla.sql` | Válidos | **Conservados sin cambios** |
| `faregas-pagos.service.js` | Buffer sobrescrito accidentalmente había revertido cambios bancarios | Restaurado íntegramente con `cuenta_bancaria_key`, snapshots, `efectivoNuevo`, `transaccion` y `validarAccesoPlanta` |
| Pruebas | 5 pruebas | **6 pruebas** (+ pass-through NubeFact, + cascade FARENET, + bypass `INSERT activo=true`, + inmutabilidad rotaciones, + privilegios columna/secuencia/función) |


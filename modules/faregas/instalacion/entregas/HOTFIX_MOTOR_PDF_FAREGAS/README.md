# HOTFIX MOTOR PDF AISLADO — FAREGAS AWS

## 1. Resumen técnico

- **Motor incluido:** Google Chrome for Testing `159.0.8154.59` (revisión Chromium `1739869`, plataforma `win64`).
- **Procedencia oficial:** `https://storage.googleapis.com/chrome-for-testing-public/159.0.8154.59/win64/chrome-win64.zip`
- **SHA-256 `chrome-win64.zip`:** `111C3B64DDE36B711AF2B676D7A36ED224F7DE9CCE7F59690B272E5809B7716D` (`218,201,634` bytes)
- **Licencia:** Google Chrome Terms of Service / Chromium open-source components (`ABOUT` incluido en `chrome-win64`).
- **Ruta aislada de instalación:** `C:\FAREGAS\runtime\chromium\chrome-win64\chrome.exe`
- **Configuración:** únicamente `CHROME_BIN=C:\FAREGAS\runtime\chromium\chrome-win64\chrome.exe` en `C:\FAREGAS\CONFIG\prevalidacion.env`.
- **Justificación de `chrome-win64` frente a `chrome-headless-shell`:** `faregas-pdf-generator.service.js` invoca `--headless=new` con compositor completo y sandbox activo (`--run-all-compositor-stages-before-draw`, `--no-pdf-header-footer`). En pruebas empíricas, `chrome-headless-shell.exe` falla con código `2147483651`, mientras `chrome.exe` (`chrome-win64`) renderiza correctamente las 5 plantillas reales de certificados sin alterar el código V2 del backend.
- **Sin cambios de código ni BD:** No modifica `C:\FAREGAS\BACKEND`, no genera V3, no modifica variables globales de Windows, no deshabilita el sandbox del navegador, no toca PostgreSQL, IIS, FARENET, FARECOM ni NubeFact.

## 2. Despliegue controlado en AWS (con FAREGAS activo)

Copiar `HOTFIX_MOTOR_PDF_FAREGAS.zip` a `C:\FAREGAS\INSTALL\` y ejecutar en Windows PowerShell 5.1:

```powershell
# 1. Verificar SHA-256 del paquete ZIP
(Get-FileHash "C:\FAREGAS\INSTALL\HOTFIX_MOTOR_PDF_FAREGAS.zip" -Algorithm SHA256).Hash

# 2. Descomprimir en carpeta dedicada
Expand-Archive -LiteralPath "C:\FAREGAS\INSTALL\HOTFIX_MOTOR_PDF_FAREGAS.zip" `
  -DestinationPath "C:\FAREGAS\INSTALL\HOTFIX_MOTOR_PDF_FAREGAS" -Force
Set-Location "C:\FAREGAS\INSTALL\HOTFIX_MOTOR_PDF_FAREGAS"

# 3. Prevalidar (integridad, SO x64 >= Server 2016, espacio >= 800 MB, sin CHROME_BIN global)
.\Administrar-MotorPdfFaregas.ps1 -Accion Prevalidar

# 4. Instalar de forma aislada en C:\FAREGAS\runtime\chromium + configurar CHROME_BIN en prevalidacion.env
$idMotor = 'MOTOR-PDF-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
.\Administrar-MotorPdfFaregas.ps1 -Accion Instalar -Id $idMotor -Autorizacion AUTORIZO_MOTOR_PDF

# 5. Probar motor PDF real ANTES de reiniciar FAREGAS (sin BD, sin SUNAT/NubeFact, limpia temporales)
.\Probar-MotorPdfFaregas.ps1
```

Solo después de confirmar `[OK] PRUEBA_MOTOR_PDF_COMPLETADA`:

```powershell
# 6. Reiniciar UNICAMENTE el proceso Node.js de FAREGAS (puerto 3001) con el lanzador autorizado
# (no tocar IIS, EC2, PostgreSQL, FARENET ni FARECOM)
C:\FAREGAS\INSTALL\iniciar-faregas.ps1

# 7. Verificar post-reinicio
.\Administrar-MotorPdfFaregas.ps1 -Accion Verificar
Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:3001/api/health' | Select-Object StatusCode, Content
```

## 3. Validación funcional sugerida tras el reinicio

Con un certificado de prueba autorizado (o revisando el historial tras rectificar):
1. Ejecutar 1.ª rectificación técnica y confirmar que genera PDF `ORIGINAL` (v1) y PDF `RECTIFICADA` (v2).
2. Ejecutar 2.ª y 3.ª rectificación consecutiva del mismo certificado y confirmar v3 y v4 manteniendo intacto el PDF `ORIGINAL` y todos los históricos anteriores.
3. Verificar conservación de `numero_certificado` (`DG-*`), `fecha_emision`, `vigencia_hasta` (si no se editó), registros de `fg_facturacion`, `fg_pago`, ausencia de duplicados y rollback limpio ante errores simulados.

## 4. Reversión (Rollback)

```powershell
Set-Location "C:\FAREGAS\INSTALL\HOTFIX_MOTOR_PDF_FAREGAS"
.\Administrar-MotorPdfFaregas.ps1 -Accion Revertir -Id $idMotor -Autorizacion AUTORIZO_MOTOR_PDF
# Luego reiniciar únicamente el proceso Node.js de FAREGAS (puerto 3001) si ya se había reiniciado.
```

# FAREGAS AWS · EnvLoader selectivo v1.0.1

El paquete instala dos archivos. `config/env-loader.js` es idéntico al del parche selectivo anterior. Sobre la política con SHA-256 AWS `3C55079DCE7ED16FC372DF977918DB37BA09370E780E6A08C061114B405CEB96` se incorpora únicamente `.trim()` en `flag()`. Se conserva exactamente la consulta `SELECT current_database() AS nombre, current_user AS rol`.

## Prevalidación e instalación autorizada

Verificar el SHA-256 del ZIP contra la huella publicada y extraer en una carpeta nueva, por ejemplo `C:\FAREGAS\INSTALL\FAREGAS_DEMO_ENVLOADER_SELECTIVO_AWS_V2`.

```powershell
Set-Location 'C:\FAREGAS\INSTALL\FAREGAS_DEMO_ENVLOADER_SELECTIVO_AWS_V2'
.\Instalar-ParcheEnvLoaderDemo.ps1 -Accion Prevalidar
```

Si la prevalidación acepta los dos archivos, aplicar durante la ventana autorizada.

```powershell
.\Instalar-ParcheEnvLoaderDemo.ps1 -Accion Instalar -AutorizarCambio
.\Instalar-ParcheEnvLoaderDemo.ps1 -Accion DiagnosticarHeredadas
```

Si Node.js requiere ruta explícita, agregar `-NodeExe` con el mismo ejecutable que pasó la prevalidación anterior. Guardar la ruta de respaldo que imprime el instalador. Reiniciar exclusivamente el proceso Node.js de FAREGAS mediante el procedimiento autorizado y comprobar certificados, duplicados y ventas. El instalador no reinicia procesos.

## Reversión

```powershell
$backup = Read-Host 'Ruta exacta del respaldo impresa durante Instalar'
.\Instalar-ParcheEnvLoaderDemo.ps1 -Accion Revertir -BackupDir $backup -AutorizarCambio
```

La reversión comprueba las huellas de los dos archivos instalados y del respaldo antes de restaurar. Después, si corresponde, reiniciar únicamente Node.js de FAREGAS.

## Evidencia local

21 pruebas aprobadas con PostgreSQL y NubeFact simulados. Se cubrieron certificados, duplicados, ventas, aislamiento por empresa y sede, y rechazo HTTP 503 `NUBEFACT_DEMO_EMISION_DESHABILITADA` con autorización desactivada. Se verificó la consulta SQL exacta y se probó el instalador con la base AWS reconstruida, el rechazo de la huella anterior, el respaldo y la reversión bit a bit. No se modificaron AWS, PostgreSQL ni el perfil `.env`.

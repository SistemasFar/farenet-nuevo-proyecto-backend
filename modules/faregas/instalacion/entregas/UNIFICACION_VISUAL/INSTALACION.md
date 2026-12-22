# FAREGAS · Unificación visual y uso desde celular: instalación

Parche incremental solo de frontend. Se instala sobre **Excel Responsive**, que es la versión publicada hoy.

- No incluye archivos de backend ni SQL.
- No detiene ni reinicia Node, IIS ni el servidor EC2.
- No toca FARENET, FARECOM, PostgreSQL, NubeFact ni credenciales.
- Copia los archivos nuevos a una carpeta propia (`C:\FAREGAS\FRONTEND\assets\fg-unificacion-visual-v1`) y al final cambia un solo archivo existente: `C:\FAREGAS\FRONTEND\index.html`.

## 1. Copiar y comprobar el ZIP

Copie `FAREGAS_UNIFICACION_VISUAL_RESPONSIVE.zip` y su `.sha256` a `C:\FAREGAS\INSTALL`. Abra Windows PowerShell 5.1 como administrador en el servidor y ejecute, con FAREGAS funcionando:

```powershell
$install = 'C:\FAREGAS\INSTALL'
$zip = Join-Path $install 'FAREGAS_UNIFICACION_VISUAL_RESPONSIVE.zip'
$origen = Join-Path $install 'UNIFICACION_VISUAL'
$sha = ((Get-Content -LiteralPath "$zip.sha256" -Raw).Trim() -split '\s+')[0]
if ($sha -cnotmatch '^[0-9A-F]{64}$' -or (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -cne $sha) { throw 'ZIP_NO_COINCIDE' }
if (Test-Path -LiteralPath $origen) { throw 'USE_UNA_CARPETA_NUEVA' }
Expand-Archive -LiteralPath $zip -DestinationPath $origen
Set-Location -LiteralPath $origen
```

## 2. Prevalidar (solo lectura)

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Administrar-UnificacionVisual.ps1 -Accion Prevalidar
```

Siga solo si responde `PREVALIDACION_APROBADA`. Comprueba el paquete, que lo instalado sea exactamente Excel Responsive (índice, sus 57 archivos y el servicio de backend de ese parche) y que FAREGAS responda.

Si responde `BASE_DISTINTA` o `HUELLA_INESPERADA`, hay algo distinto instalado. No cambia nada. No fuerce la instalación.

## 3. Instalar

```powershell
$id = Get-Date -Format 'yyyyMMdd-HHmmss'
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Administrar-UnificacionVisual.ps1 -Accion Instalar -Id $id -Autorizacion AUTORIZO_FAREGAS_UNIFICACION_VISUAL
```

Anote el identificador que aparece en `INSTALACION_APROBADA`: hace falta para revertir. El respaldo queda en `C:\FAREGAS\INSTALL\UNIFICACION_VISUAL_RESPALDOS\<identificador>`.

Si algo falla después del cambio, el instalador repone solo el índice anterior y lo informa con `INSTALACION_FALLIDA_Y_RESTAURADA`.

## 4. Verificar

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Administrar-UnificacionVisual.ps1 -Accion Verificar
```

Debe responder `FAREGAS_UNIFICACION_VISUAL_VERIFICADO`. Comprueba los archivos en disco, la salud de FAREGAS y que https://faregas.farenet.net entregue la versión nueva.

Las personas que tengan FAREGAS abierto verán el cambio al recargar la página (F5). Conviene avisarles que guarden su borrador antes de recargar.

Revisión recomendada, unos 5 minutos en un celular real:

1. Abrir la campanita y deslizar hasta la última notificación.
2. Abrir el menú y entrar a tres módulos.
3. Abrir "Nuevo Duplicado" y "Crear Usuario", llegar al final y cerrar sin guardar.
4. Tocar un campo del final de un formulario y ver que el teclado no lo tape.

## 5. Revertir

Con el mismo identificador de la instalación:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Administrar-UnificacionVisual.ps1 -Accion Revertir -Id PONGA_AQUI_EL_IDENTIFICADOR -Autorizacion AUTORIZO_FAREGAS_UNIFICACION_VISUAL
```

Debe responder `REVERSION_APROBADA`. Vuelve exactamente a Excel Responsive, sin reiniciar nada. La carpeta nueva queda en disco sin uso. Si el índice cambió después de instalar (por ejemplo, por otro parche), responde `REVERSION_NO_SEGURA` y no toca nada: primero se revierte ese otro parche.

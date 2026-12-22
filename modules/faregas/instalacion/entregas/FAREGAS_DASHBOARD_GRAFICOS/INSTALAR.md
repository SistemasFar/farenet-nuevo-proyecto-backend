# FAREGAS · Gráficos del Dashboard

Verifica el SHA-256 entregado y extrae el ZIP en C:\FAREGAS\INSTALL\FAREGAS_DASHBOARD_GRAFICOS. Requiere que esté publicada y verificada la versión FAREGAS_DASHBOARD_VENTAS_EMITIDAS. El manifiesto identifica las huellas requeridas. El diferencial sustituye las vistas de Dashboard y Reportes Financieros y agrega estilos acotados al Dashboard. El backend se verifica por huellas y se conserva. El instalador crea una nueva publicación versionada y respalda el HTML activo.

## 1. Prevalidar con Node FAREGAS activo

```powershell
Set-Location 'C:\FAREGAS\INSTALL\FAREGAS_DASHBOARD_GRAFICOS'
$url = Read-Host 'URL HTTPS pública de FAREGAS'
$node = Read-Host 'Ruta completa de node.exe de FAREGAS'
$id = [guid]::NewGuid().ToString('N')
$id
.\Administrar-Publicacion.ps1 -Accion Prevalidar -UrlFrontend $url -NodeExe $node -Id $id
```

Continúa al recibir PREVALIDACION_HTTPS_REGISTRADA. Conserva el ID.

## 2. Instalar con Node FAREGAS detenido

Verifica el ejecutable y el comando del proceso que escucha el puerto 3001. Detén solo ese proceso FAREGAS con el procedimiento habitual.

```powershell
.\Administrar-Publicacion.ps1 -Accion Instalar -UrlFrontend $url -NodeExe $node -Id $id -Autorizacion AUTORIZO_PUBLICACION_FAREGAS
```

## 3. Arrancar y verificar

Tras PUBLICACION_LOCAL_INSTALADA_PENDIENTE_HTTPS, arranca solo FAREGAS con su lanzador habitual.

```powershell
Invoke-RestMethod -Uri 'http://127.0.0.1:3001/api/health' -TimeoutSec 10
.\Administrar-Publicacion.ps1 -Accion VerificarHttp -UrlFrontend $url -NodeExe $node -Id $id
```

Al recibir PUBLICACION_HTTP_VERIFICADA, comprueba las dos pestañas y descarga Resumen Dashboard con los mismos filtros. Compara la venta neta con la cifra visible en el panel.

## 4. Revertir

Detén solo el mismo proceso Node de FAREGAS ya verificado. Mantén el mismo ID.

```powershell
.\Administrar-Publicacion.ps1 -Accion Revertir -UrlFrontend $url -NodeExe $node -Id $id -Autorizacion AUTORIZO_PUBLICACION_FAREGAS
```

Arranca solo FAREGAS con su lanzador habitual y verifica la vista anterior. La reversión restaura el HTML previo y conserva las dos publicaciones versionadas.

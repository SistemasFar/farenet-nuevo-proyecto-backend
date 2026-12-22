# FAREGAS · Dashboard de ventas emitidas

Verifica SHA-256 del ZIP antes de extraerlo en C:\FAREGAS\INSTALL\FAREGAS_DASHBOARD_VENTAS_EMITIDAS. El diferencial requiere una publicación versionada compatible del frontend. Las bases autorizadas están en INTEGRIDAD.json, incluidas variantes del reporte financiero bancario 013 y Caja 015. Se rechazan bases desconocidas antes de sustituir archivos. El instalador conserva los bundles de Usuarios, certificados y los demás módulos, y respalda el HTML y el backend antes del cambio. El paquete no contiene SQL, credenciales ni datos de ejemplo.

## Prevalidar con Node FAREGAS activo

```powershell
Set-Location 'C:\FAREGAS\INSTALL\FAREGAS_DASHBOARD_VENTAS_EMITIDAS'
$url = Read-Host 'URL HTTPS pública de FAREGAS que usaste en la publicación anterior'
$node = Read-Host 'Ruta completa de node.exe de FAREGAS'
$id = [guid]::NewGuid().ToString('N')
$id
.\Administrar-Publicacion.ps1 -Accion Prevalidar -UrlFrontend $url -NodeExe $node -Id $id
```

Continúa al recibir PREVALIDACION_HTTPS_REGISTRADA. Conserva ese ID.

## Instalar con Node FAREGAS detenido

Verifica el proceso que escucha en el puerto 3001. Detén exclusivamente el Node de FAREGAS identificado, mediante el procedimiento habitual. Mantén IIS operativo.

```powershell
.Administrar-Publicacion.ps1 -Accion Instalar -UrlFrontend $url -NodeExe $node -Id $id -Autorizacion AUTORIZO_PUBLICACION_FAREGAS
```

## Arrancar y verificar

Al recibir PUBLICACION_LOCAL_INSTALADA_PENDIENTE_HTTPS, inicia solo FAREGAS con su lanzador habitual.

```powershell
Invoke-RestMethod -Uri 'http://127.0.0.1:3001/api/health' -TimeoutSec 10
.Administrar-Publicacion.ps1 -Accion VerificarHttp -UrlFrontend $url -NodeExe $node -Id $id
```

Espera PUBLICACION_HTTP_VERIFICADA. Con una sesión autorizada, abre Dashboard, comprueba ambas pestañas y descarga Resumen Dashboard usando el mismo período y sede. Si habilitas un filtro por emisor, aplica ese mismo usuario en Resumen Dashboard. Compara Venta neta con Importe considerado en total del reporte Documentos emitidos — Extendido en el mismo alcance. Validar requiere solo consultas. No emitir comprobantes de prueba para comprobar el Dashboard.

## Revertir

Detén únicamente el Node de FAREGAS ya identificado y conserva el mismo ID.

```powershell
.Administrar-Publicacion.ps1 -Accion Revertir -UrlFrontend $url -NodeExe $node -Id $id -Autorizacion AUTORIZO_PUBLICACION_FAREGAS
```

Arranca solo FAREGAS y verifica salud local y el Dashboard anterior. La reversión valida huellas antes de restaurar los archivos de aplicación.

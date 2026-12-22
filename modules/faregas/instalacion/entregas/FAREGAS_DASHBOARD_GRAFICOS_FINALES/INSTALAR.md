# FAREGAS · Gráficos finales del Dashboard

Verifica el SHA-256 del ZIP y extrae su contenido en C:\FAREGAS\INSTALL\FAREGAS_DASHBOARD_GRAFICOS_FINALES. La prevalidación requiere la publicación anterior FAREGAS_DASHBOARD_GRAFICOS. Comprueba que las huellas de la publicación en disco y por HTTPS coincidan antes de detener Node. Se actualiza el bundle del Dashboard y se agregan dos estilos exclusivos de esa vista. El instalador conserva la publicación anterior para la reversión.

En la carpeta extraída, comprueba también el manifiesto de archivos antes de ejecutar el instalador.

```powershell
Get-Content .\SHA256SUMS.txt | ForEach-Object {
    if ($_ -notmatch '^([0-9A-F]{64})  ([A-Za-z0-9_.-]+)$') { throw "Entrada SHA-256 inválida" }
    if ((Get-FileHash -LiteralPath $Matches[2] -Algorithm SHA256).Hash -cne $Matches[1]) { throw "Huella inesperada" }
}
```

## 1. Prevalidar con Node FAREGAS activo

```powershell
Set-Location 'C:\FAREGAS\INSTALL\FAREGAS_DASHBOARD_GRAFICOS_FINALES'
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

Al recibir PUBLICACION_HTTP_VERIFICADA, comprueba la dona, las barras y sus tooltips en Resumen Ejecutivo. Verifica las tres tablas visibles en Detalle Operativo y descarga Resumen Dashboard con los mismos filtros. Compara la venta neta con la cifra visible en el panel.

## 4. Revertir

Detén solo el mismo proceso Node de FAREGAS ya verificado. Mantén el mismo ID.

```powershell
.\Administrar-Publicacion.ps1 -Accion Revertir -UrlFrontend $url -NodeExe $node -Id $id -Autorizacion AUTORIZO_PUBLICACION_FAREGAS
```

Arranca solo FAREGAS con su lanzador habitual y verifica la vista anterior. La reversión restaura el HTML previo y conserva las dos publicaciones versionadas.

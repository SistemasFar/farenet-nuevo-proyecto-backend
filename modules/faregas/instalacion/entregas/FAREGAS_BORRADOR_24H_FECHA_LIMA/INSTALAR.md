# FAREGAS · Vencimiento de borradores y fecha de comprobantes

Verifica el SHA-256 del ZIP y extráelo en C:\FAREGAS\INSTALL\FAREGAS_BORRADOR_24H_FECHA_LIMA. El diferencial acepta las huellas base enumeradas en INTEGRIDAD.json. Una versión distinta se rechaza antes de sustituir archivos. Se trabaja sobre el release frontend activo y se preservan los demás assets.

## 1. Prevalidar con FAREGAS activo

```powershell
Set-Location 'C:\FAREGAS\INSTALL\FAREGAS_BORRADOR_24H_FECHA_LIMA'
$url = Read-Host 'URL HTTPS de FAREGAS usada en la publicación anterior'
$node = Read-Host 'Ruta completa de node.exe de FAREGAS'
$id = [guid]::NewGuid().ToString('N')
$id
.\Administrar-Publicacion.ps1 -Accion Prevalidar -UrlFrontend $url -NodeExe $node -Id $id
```

Continúa al recibir PREVALIDACION_HTTPS_REGISTRADA. Conserva el ID para la instalación y la reversión. La fecha de creación de los borradores es una columna sin zona guardada con CURRENT_TIMESTAMP. La lectura presupone que la sesión PostgreSQL conserva la zona con la que se guardaron esos timestamps. El parche no cambia la configuración de conexión.

## 2. Instalar con Node FAREGAS detenido

Verifica que el PID que escucha en el puerto 3001 corresponde exclusivamente a FAREGAS. Detén solo ese proceso mediante el procedimiento habitual. Mantén IIS activo.

```powershell
.\Administrar-Publicacion.ps1 -Accion Instalar -UrlFrontend $url -NodeExe $node -Id $id -Autorizacion AUTORIZO_PUBLICACION_FAREGAS
```

Espera PUBLICACION_LOCAL_INSTALADA_PENDIENTE_HTTPS. El instalador verifica las huellas locales y respalda los archivos antes de reemplazarlos.

## 3. Arrancar y verificar

Arranca solo FAREGAS con su lanzador habitual. Desde la sesión donde conservaste el ID:

```powershell
.\Administrar-Publicacion.ps1 -Accion VerificarHttp -UrlFrontend $url -NodeExe $node -Id $id
```

Espera PUBLICACION_HTTP_VERIFICADA. Abre el borrador #1 y verifica que siga visible y que, al llegar a la emisión, se muestre «Borrador vencido. No se permite emitir certificados ni comprobantes». La API responde 409 BORRADOR_VENCIDO si se intenta emitir un borrador vencido con la integración habilitada. El bloqueo general de NubeFact deshabilitado se conserva. Comprueba el día de Lima en el próximo comprobante autorizado. El instalador no cambia documentos anteriores ni reenvía comprobantes.

## 4. Revertir

Si falla la verificación, detén únicamente el proceso Node de FAREGAS tras verificar su identidad. Ejecuta con el mismo ID:

```powershell
.\Administrar-Publicacion.ps1 -Accion Revertir -UrlFrontend $url -NodeExe $node -Id $id -Autorizacion AUTORIZO_PUBLICACION_FAREGAS
```

Arranca solo FAREGAS con el lanzador habitual y verifica el sitio. La reversión restaura el HTML y los archivos backend del respaldo de aplicación.

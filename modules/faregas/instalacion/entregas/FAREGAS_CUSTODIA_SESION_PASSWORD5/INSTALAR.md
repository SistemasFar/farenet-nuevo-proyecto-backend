# Diferencial FAREGAS para el ojo y la contraseña de gibarra

Extrae los archivos en C:\FAREGAS\INSTALL\FAREGAS_CUSTODIA_SESION_PASSWORD5. Comprueba el SHA-256 del ZIP antes de extraerlo. El instalador comprueba el manifiesto, el backend y los assets del release activo. Una huella base desconocida detiene la intervención. Conserva el directorio del release anterior y respalda solo el HTML y los archivos backend sustituidos.

## Prevalidar con FAREGAS en ejecución

```powershell
Set-Location 'C:\FAREGAS\INSTALL\FAREGAS_CUSTODIA_SESION_PASSWORD5'
$url = Read-Host 'URL HTTPS de FAREGAS'
$node = Read-Host 'Ruta completa de node.exe de FAREGAS'
$id = [guid]::NewGuid().ToString('N')
$id
.\Administrar-Publicacion.ps1 -Accion Prevalidar -UrlFrontend $url -NodeExe $node -Id $id
```

Continúa con el mismo ID al recibir PREVALIDACION_HTTPS_REGISTRADA.

## Instalar y activar

Anota los valores previos de estas dos listas. En el perfil que carga el lanzador de FAREGAS, incorpora gibarra a cada lista, conservando sus miembros autorizados y dejando una única definición por variable.

```ini
FAREGAS_PASSWORD_PROPIA_5_USUARIOS=gibarra
FAREGAS_CUSTODIA_V2_REVELAR_SESION_USUARIOS=gibarra
```

Usa esos valores exactos si las listas están vacías. Si otra cuenta administradora debe revelar V2 con su sesión, agrégala solo con autorización. Conserva la configuración vigente de Custodia V2 y MFA. La excepción de cinco caracteres disminuye la resistencia a adivinación de una contraseña administrativa. La revelación por sesión aumenta el impacto del robo de una sesión autorizada.

Verifica en el puerto 3001 la identidad del proceso exclusivo de FAREGAS y detén únicamente ese proceso. Mantén IIS en ejecución.

```powershell
.\Administrar-Publicacion.ps1 -Accion Instalar -UrlFrontend $url -NodeExe $node -Id $id -Autorizacion AUTORIZO_PUBLICACION_FAREGAS
```

Arranca solo FAREGAS con su lanzador habitual tras recibir PUBLICACION_LOCAL_INSTALADA_PENDIENTE_HTTPS. Ejecuta:

```powershell
.\Administrar-Publicacion.ps1 -Accion VerificarHttp -UrlFrontend $url -NodeExe $node -Id $id
```

Espera PUBLICACION_HTTP_VERIFICADA. En Administración de Usuarios, comprueba con una sesión autorizada que el ojo de otra cuenta con una contraseña manual V2 revela la contraseña existente sin formulario. Luego ocúltala. La cuenta gibarra sigue protegida como destino de revelación. Para Cambio de contraseña propia de gibarra, comprueba rechazo de cuatro caracteres y aceptación de una contraseña de cinco caracteres sin composición obligatoria. Valida el inicio con la contraseña nueva y el MFA vigente. No uses contraseñas reales en evidencias.

## Revertir

Si gibarra activó una contraseña corta, vuelve a establecer una contraseña conforme a la política anterior antes de revertir, para conservar su acceso. Restaura los valores previos de las dos listas. Detén únicamente el proceso Node de FAREGAS previamente verificado y ejecuta:

```powershell
.\Administrar-Publicacion.ps1 -Accion Revertir -UrlFrontend $url -NodeExe $node -Id $id -Autorizacion AUTORIZO_PUBLICACION_FAREGAS
```

Arranca solo FAREGAS con su lanzador habitual. La reversión de archivos no modifica contraseñas ni custodias.

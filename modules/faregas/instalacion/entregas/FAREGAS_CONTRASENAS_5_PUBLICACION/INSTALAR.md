# FAREGAS · Ojo y contraseña propia de cinco caracteres

El parche publica el modal anterior con reautenticación visible y foco en el campo. La nueva URL del bundle evita reutilizar la caché del archivo anterior. Se conservan los imports relativos del build FAREGAS. Cada asset ajeno al cambio se copia con sus mismos bytes. La publicación no toca PostgreSQL, la clave maestra ni las custodias.

## Verificar e instalar

Extrae el ZIP en C:/FAREGAS/INSTALL/CONTRASENAS_FAREGAS_5_HTTP. Verifica el SHA-256 del ZIP contra el valor entregado. Usa PowerShell 5.1 y el Node habitual de FAREGAS. Pega la URL HTTPS del documento FAREGAS, sin parámetros ni credenciales. La prevalidación hace GET de solo lectura y compara el bundle en disco con el que devuelve el servidor.

    Set-Location 'C:/FAREGAS/INSTALL/CONTRASENAS_FAREGAS_5_HTTP'
    $url = Read-Host 'URL HTTPS del frontend FAREGAS'
    $node = Read-Host 'Ruta completa del Node FAREGAS'
    .\Administrar-Publicacion.ps1 -Accion Prevalidar -UrlFrontend $url -NodeExe $node

Si la huella del ojo HTTP difiere de la del disco, el resultado muestra la divergencia en diferenciasOjo. Si una huella base o un control del backend es desconocido, detén la instalación. El ZIP contempla el bundle anterior y el del diferencial previo, así como las variantes conocidas de acceso a sedes.

Durante la ventana autorizada, verifica el PID del puerto 3001 y el app.js o lanzador FAREGAS tal como se hace en el procedimiento existente de Custodia V2. Detén exclusivamente ese proceso. Mantén IIS operativo. La publicación verifica los assets en HTTP antes de cambiar el HTML, valida la ruta normal y una petición con identificador nuevo después del cambio y restaura los archivos que cambió si falla la comprobación.

    $id = [guid]::NewGuid().ToString('N')
    "Publicacion=$id"
    .\Administrar-Publicacion.ps1 -Accion Instalar -UrlFrontend $url -NodeExe $node -Alcance Ambos -Id $id -Autorizacion AUTORIZO_PUBLICACION_FAREGAS

Continúa al recibir PUBLICACION_HTTP_VERIFICADA. Para activar cinco caracteres, establece FAREGAS_PASSWORD_PROPIA_5_USUARIOS en el perfil existente que carga el lanzador y usa una lista de usernames ordinarios autorizados separada por comas. Mantén ausente la variable mientras no se autorice la excepción. Si el piloto anterior de cuatro caracteres se activó, rota esas contraseñas antes de retirar su configuración. El backend exige el perfil y permisos ordinarios vigentes y protege cuentas con MFA.

Arranca solo FAREGAS con su lanzador habitual. Abre de nuevo la vista y verifica en Red que UsuariosView se carga desde /assets/fg-ID/. En la cuenta que ya tiene V2, pulsa el ojo y comprueba que aparece el campo antes de cualquier POST de revelación. Reautentica y consulta la contraseña existente. Usa otra cuenta ordinaria autorizada para probar cinco caracteres, rechazar cuatro e iniciar sesión con la nueva contraseña.

    .\Administrar-Publicacion.ps1 -Accion VerificarHttp -UrlFrontend $url -NodeExe $node

## Revertir

Antes de retirar la excepción de cinco caracteres, restablece una contraseña de política estricta a cualquier cuenta que la utilizó. Con Node FAREGAS detenido y el ID de la publicación:

    .\Administrar-Publicacion.ps1 -Accion Revertir -UrlFrontend $url -NodeExe $node -Id $id -Autorizacion AUTORIZO_PUBLICACION_FAREGAS

Después arranca solo FAREGAS. La reversión recupera el HTML y el servicio de autenticación comprobados. El directorio versionado se conserva para evitar romper una sesión que todavía tenga ese documento en memoria.

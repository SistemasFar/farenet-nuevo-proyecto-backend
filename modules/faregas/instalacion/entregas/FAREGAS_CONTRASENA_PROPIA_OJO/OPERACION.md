# FAREGAS AWS · Contraseña propia y ojo

## Alcance y autorización

El formulario de contraseña propia envía al backend y presenta la regla que este aplica según los permisos actuales del usuario. El backend mantiene la comprobación de la contraseña actual y la confirmación, el hash bcrypt, el bloqueo por intentos, la revocación de sesiones del usuario y la auditoría sin secretos. La excepción de cuatro caracteres se limita al cambio propio de usuarios autorizados de forma individual en perfiles ordinarios OPERADOR, CAJERO o CERTIFICADOR. La cuenta debe tener solo permisos de la lista ordinaria y carecer de material MFA. Los demás cambios propios conservan el mínimo de 12 y complejidad que ya mostraba el formulario.

La excepción queda desactivada por defecto. La normativa peruana de datos personales exige controles de autenticación y privilegios. Su artículo 48 no fija allí un mínimo de cuatro caracteres. NIST SP 800-63B-4 establece 15 caracteres para contraseña de factor único y al menos ocho cuando se usa exclusivamente dentro de MFA. Si la aplicación está dentro del alcance PCI DSS, cuatro también queda por debajo del requisito 8.3.6. Los contratos y la política interna aplicables quedan por confirmar con Seguridad y Cumplimiento antes de habilitar la excepción en producción.

El ojo abre la reautenticación dentro del mismo modal. Acepta los métodos existentes de contraseña administrativa, TOTP y código de recuperación. Copiar y Descargar comprobante se habilitan tras la revelación autorizada. El comprobante contiene datos de la consulta y omite el secreto. Se reutilizan el endpoint y la auditoría ya instalados. Se bloquea la instalación del ojo si sus controles de backend no coinciden con una versión comprobada.

## Verificación de solo lectura

Extrae la entrega en C:/FAREGAS/INSTALL/CONTRASENA_PROPIA_OJO. Comprueba el SHA-256 del ZIP recibido y los archivos con SHA256SUMS.txt. En Windows PowerShell 5.1:

    Set-Location 'C:/FAREGAS/INSTALL/CONTRASENA_PROPIA_OJO'
    .\Administrar-Contrasenas.ps1 -Accion Verificar -Alcance Ambos

Prepara una intervención solo con BASE_VERIFICADA. Si aparece BASE_INCOMPATIBLE o CONTROL_OJO_NO_VERIFICADO, conserva el contenido instalado y coteja la huella reportada. El rastreo del bundle activo se hace en Red desde la pantalla FAREGAS. La entrega reconoce ambos bundles anteriores conocidos de Usuarios y las dos variantes de autenticación. Los archivos del ojo se pueden instalar de manera independiente con Alcance Ojo.

## Instalación autorizada

Detén exclusivamente Node FAREGAS. Verifica un PID único en 3001 y comprueba su app.js o el lanzador FAREGAS antes de detenerlo. Reutiliza el control de PID y fecha de creación del procedimiento Custodia V2 ya instalado. Mantén la misma identidad operativa y pausa cualquier relanzamiento automático de ese Node durante la ventana.

    $id = [guid]::NewGuid().ToString('N')
    "IdRespaldo=$id"
    .\Administrar-Contrasenas.ps1 -Accion Instalar -Alcance Ambos -IdRespaldo $id -Autorizacion AUTORIZO_DIFERENCIAL_CONTRASENAS_FAREGAS

Guarda el ID. Si Seguridad autorizó un piloto de cuatro caracteres, configura FAREGAS_PASSWORD_PROPIA_4_USUARIOS en el perfil de entorno FAREGAS ya utilizado por su lanzador. El valor es una lista separada por comas de usernames aprobados. Para el piloto usa una sola cuenta de pruebas no privilegiada. Mantén ausente esta variable mientras esté pendiente la autorización. Conserva la configuración de Custodia V2 y la clave maestra.

Arranca solo FAREGAS con su lanzador habitual. Comprueba /api/health y /api/faregas/ping, y recarga con la caché deshabilitada. El nombre de ambos assets se conserva. Comprueba en Red que se sirven los recursos nuevos y que se abrió el modal correcto. El instalador rechaza variantes .br o .gz.

## Aceptación y reversión

Prueba cuatro caracteres en la cuenta piloto, rechazo de tres, confirmación distinta y contraseña actual incorrecta. Comprueba el acceso con la contraseña nueva y el rechazo de la anterior. Verifica la revocación de las sesiones de prueba y que su auditoría carece de contraseñas. Comprueba que un administrador y una cuenta con MFA conservan la política estricta.

Abre el ojo de una V2 recuperable. Debe mostrar el formulario de reautenticación antes de cualquier POST. Verifica el rechazo de un factor incorrecto, que los botones empiezan deshabilitados y que se habilitan tras la revelación auditada. Prueba también una V1 histórica y confirma que sigue fuera de revelación.

Antes de retirar la autorización de cuatro caracteres, promover una cuenta piloto o restaurar el backend anterior, rota las contraseñas de esas cuentas a la política estricta y comprueba los accesos. Quitar la variable o revertir archivos no restaura hashes. Con Node FAREGAS detenido, usa el mismo alcance e ID del despliegue:

    .\Administrar-Contrasenas.ps1 -Accion Revertir -Alcance Ambos -IdRespaldo $id -Autorizacion AUTORIZO_DIFERENCIAL_CONTRASENAS_FAREGAS

Arranca FAREGAS de nuevo con el lanzador habitual. El instalador restaura únicamente los archivos cuyos hashes coinciden con los publicados en esa intervención.

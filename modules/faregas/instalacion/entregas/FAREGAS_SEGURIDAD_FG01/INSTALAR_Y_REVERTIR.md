# FAREGAS · FG-01 · Revocación de sesiones

Diferencial de nueve archivos JavaScript. La base local es test_final, commit 6d1f0a2. El manifiesto fija rutas, versiones de origen admitidas y huellas de los reemplazos. La versión efectiva de AWS no se verificó durante esta fase. La ruta de usuarios coincide con la referencia local del parche Custodia V2 por sesión. Si cualquier archivo en AWS difiere de las bases, obtén su versión autorizada y concilia solo FG-01 antes de instalar.

## Causa y alcance

Varios routers verificaban la firma del JWT, pero omitían comprobar fg_usuario_sesion. El middleware común también admitía la preselección y trataba session_jti como opcional. Además, cambiar de sede podía emitir otro JWT a partir de un JWT con la sesión revocada.

El middleware exige JWT operativo HS256 vigente y una fila activa de fg_usuario_sesion para el mismo usuario, identificador y sede, con vigencia propia y sin fecha de revocación. Lee estado y perfil actual en la misma consulta parametrizada. Si falla la lectura, devuelve 503 sin detalles internos. Los permisos y validaciones comerciales por sede siguen a cargo de los controles existentes. Las rutas de login y confirmación de sede conservan el pre-token, que queda fuera de las rutas operativas.

| Archivo relativo a modules/faregas | Cambio |
|---|---|
| middlewares/faregas-auth.middleware.js | Validación central de firma, sesión, vigencia, usuario y vínculo de sede. |
| routes/faregas-usuarios.routes.js | Protección común para administración, perfiles y MFA. La revelación conserva la autorización administrativa y la constancia de sesión verificada que usa el controlador existente. |
| routes/faregas-clientes.routes.js | Comparte la validación de sesión y conserva sus permisos de listado y flujo comercial. |
| routes/faregas-auditoria.routes.js | Conserva el permiso de auditoría después de verificar la sesión. |
| routes/faregas-certificados.routes.js | Sustituye el verificador local por el central. Conserva rutas, controladores y permisos de la base aprobada. |
| routes/faregas-notificaciones.routes.js y routes/faregas-tarifas.routes.js | Usan el control común para las consultas autenticadas. |
| routes/faregas-auth.routes.js y controllers/faregas-auth.controller.js | Cambio de sede protegido por el middleware. El controlador consume el contexto verificado y continúa validando el acceso a la sede de destino. |

Socket.IO ya comprueba sesión, sede y vencimiento al conectar y vuelve a validar el alcance antes de emitir notificaciones. Se conservó ese mecanismo. No se incluyeron cambios de frontend, Custodia, política de contraseñas, esquemas ni lógica financiera. El diferencial excluye la modificación local pendiente de Caja 015 en el router de certificados.

## Pruebas ejecutadas

83 pruebas aprobadas en 11 archivos, con PostgreSQL deshabilitado o simulado y NubeFact deshabilitado. Incluyen firma, expiración, ausencia de sesión, sede distinta, fallo de consulta sanitizado, perfiles/usuarios/clientes, logout de una sola sesión, cambio de contraseña, MFA, preselección y regresiones de certificados, Dashboard, descuentos y ventas emitidas. Los nueve archivos pasaron node --check.

## Prevalidación de solo lectura

Tras una autorización futura, verificar primero la huella externa del ZIP con Get-FileHash. Extraerlo en un directorio de instalación separado. Ejecutar este bloque desde la carpeta extraída con Node de FAREGAS todavía activo. El bloque solo verifica archivos y no inicia el backend.

~~~powershell
$raiz = 'C:\FAREGAS\BACKEND'
$paquete = (Get-Location).Path
$m = Get-Content -Raw -LiteralPath (Join-Path $paquete 'MANIFIESTO_FG01.json') | ConvertFrom-Json
foreach ($f in $m.archivos) {
    $origen = Join-Path $paquete $f.archivo
    $destino = Join-Path $raiz $f.ruta
    if ((Get-FileHash -LiteralPath $origen -Algorithm SHA256).Hash -cne $f.sha256) {
        throw "Archivo del paquete incompatible: $($f.archivo)"
    }
    $actual = (Get-FileHash -LiteralPath $destino -Algorithm SHA256).Hash
    if ($actual -cnotin @($f.bases | ForEach-Object { $_.sha256 })) {
        throw "Versión activa desconocida: $($f.ruta) SHA256=$actual"
    }
}
'PREVALIDACION_LOCAL_OK'
~~~

Verificar además SHA256SUMS.txt contra todos sus archivos antes de confiar en el manifiesto. Comparar las huellas al inicio de la ventana y de nuevo inmediatamente antes de copiar. La prevalidación admite versiones byte por byte conocidas y bloquea otras, incluidos cambios de empaquetado no identificados.

## Instalación y reversión tras autorización

1. Identifica el PID de Node que escucha el puerto 3001 y comprueba ejecutable, entrada y pertenencia exclusiva a FAREGAS. Registra las huellas activas y respalda los nueve originales en una carpeta FAREGAS con la misma estructura de rutas. Verifica su copia antes de modificar archivos.
2. Detén solo el proceso verificado. Instala el conjunto de nueve archivos del manifiesto en el mismo backend. Comprueba sus huellas antes de iniciar únicamente FAREGAS con su lanzador habitual.
3. Verifica salud y prueba con cuentas autorizadas. Una sesión activa debe mantener sus permisos y sede. Un token de la sesión cerrada debe recibir 401 en rutas protegidas y cambiar-planta. Una segunda sesión vigente del mismo usuario debe conservar acceso tras cerrar solo la primera. Comprueba selección inicial, MFA y los flujos habituales.
4. Si falla, detén solo el mismo Node, compara los archivos activos con las huellas esperadas del parche y protege cualquier archivo inesperado de una sobrescritura. Restaura los nueve originales verificados, arranca solo FAREGAS y valida salud. La reversión de código vuelve a abrir la brecha FG-01 hasta aplicar una corrección verificada.

## Compatibilidad

Tokens operativos antiguos sin identificador de sesión, sin sede, con fila vencida o con sede distinta deberán iniciar sesión otra vez. El login actual emite los campos requeridos. La indisponibilidad de la lectura de sesión bloquea las rutas protegidas. Comprobar la presencia y los permisos de lectura de los campos existentes de fg_usuario_sesion antes de autorizar producción. No se ejecutaron consultas en AWS. Un flujo que ya había superado la autorización antes de una revocación concurrente no es retroactivamente cancelado por el middleware.

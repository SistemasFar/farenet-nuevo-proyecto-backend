# Motor PDF aislado para FAREGAS AWS

## Causa confirmada

El registro AWS de V2 contiene tres errores MOTOR_PDF_NO_DISPONIBLE en la fase renderizar, tipo ORIGINAL, originados en faregas-pdf-generator.service.js. El proceso no localizó Chrome, Chromium ni Edge. Los dos PDF que requiere la rectificación pasan por ese mismo motor. V1 no registraba el punto exacto. V2 logró identificarlo, pero no aportaba la dependencia.

Las cinco huellas del backend analizado coinciden con V2 y sus dependencias. El directorio principal y la carpeta de ID 14 existen. La carpeta de ID 13 no apareció en la captura. El error señalado se produjo antes de persistir un PDF. La sonda de este paquete comprueba el motor real, el temporal de la cuenta y la escritura bajo el destino de rectificaciones, con documentos sintéticos. No actúa sobre los certificados 13 o 14 ni abre PostgreSQL. La consulta de historia del diagnóstico anterior no corrió por falta de CA RDS. Los logs registran COMMIT no incierto, lo que concuerda con un fallo previo a las escrituras de versiones, pero no certifica por sí solo el historial de intentos anteriores. Antes de reintentar un certificado real, revisar su historial y comprobar con la CA aprobada si existe alguna versión registrada.

La corrección es operativa. El backend V2 existente se conserva. El frontend actualmente desplegado no tiene el hotfix de interfaz. Eso no causa la ausencia del motor en el backend. El frontend V1 puede seguir su procedimiento independiente si el manifiesto reconoce la publicación activa.

## Contenido y procedencia

Paquete portátil Windows x64, Chrome for Testing estable 159.0.8154.59, binario oficial sin modificar, sonda PDF y lanzador acotado. No hay MSI, Puppeteer, ChromeDriver ni modificaciones de Windows. Se conserva el sandbox. Chrome for Testing está destinado a automatización con contenido confiable. Se utiliza para renderizar las plantillas propias de FAREGAS. La distribución no se actualiza sola y debe sustituirse en el mantenimiento habitual cuando corresponda.

Fuente oficial: https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json
Descarga oficial: https://storage.googleapis.com/chrome-for-testing-public/159.0.8154.59/win64/chrome-win64.zip
SHA-256 del ZIP original: 111C3B64DDE36B711AF2B676D7A36ED224F7DE9CCE7F59690B272E5809B7716D
El MD5 de la descarga coincide con el metadato de Google Cloud Storage. La distribución concreta no incluye firma Authenticode en chrome.exe. Si la política local bloquea la ejecución, mantener el bloqueo e informar. El instalador verifica cada archivo y la sonda exige que el ejecutable seleccionado sea el del paquete.

## Instalación autorizada

Copiar el ZIP y su SHA-256 a un directorio de transferencia de FAREGAS. Verificar la huella SHA-256 externa. Extraer la carpeta plana del ZIP en C:\FAREGAS\INSTALL\MOTOR_PDF_FAREGAS_AWS. Hace falta espacio para el ZIP y la carpeta extraída, aproximadamente 700 MB combinados. La extracción es el único copiado grande. El motor corre desde esa carpeta.

Con Node FAREGAS iniciado, abrir PowerShell 5.1 desde esa carpeta con la misma cuenta de Windows que ejecuta FAREGAS:

~~~powershell
Set-Location -LiteralPath 'C:\FAREGAS\INSTALL\MOTOR_PDF_FAREGAS_AWS'
.\Administrar-MotorPdfFaregas.ps1 -Accion Preparar
~~~

Exigir SONDA_PDF_ORIGINAL_Y_RECTIFICADO_OK y PREVALIDACION_MOTOR_PDF_APROBADA. La sonda genera y retira dos PDF sintéticos propios. Si falla, el Node actual sigue activo. Comunicar su código y fase. Si aparece permiso insuficiente, revisar exclusivamente el directorio de rectificaciones o el temporal de esa cuenta. Si el motor está bloqueado por políticas o la versión de Windows no es compatible, no desactivar dichas protecciones.

Solo tras autorización, detener el PID del Node de FAREGAS verificado. El siguiente bloque vuelve a comprobar PID del puerto 3001, fecha de creación y ruta. Si el listener cambió, repetir Preparar.

~~~powershell
$pre = Get-Content -LiteralPath '.\prevalidacion-motor.json' -Raw | ConvertFrom-Json
$owners = @(Get-NetTCPConnection -LocalPort 3001 -State Listen | Select-Object -ExpandProperty OwningProcess -Unique)
if ($owners.Count -ne 1 -or $owners[0] -ne $pre.pid) { throw 'CAMBIO_DE_PROCESO' }
$p = Get-CimInstance Win32_Process -Filter "ProcessId = $($owners[0])"
if ($p.Name -ine 'node.exe' -or $p.CommandLine -notmatch '(?i)C:\FAREGAS\\BACKEND\\' -or
    $p.CreationDate.ToUniversalTime().ToString('o') -cne $pre.creacion) { throw 'IDENTIDAD_DE_PROCESO_NO_CONFIRMADA' }
Stop-Process -Id $p.ProcessId -Confirm
.\Administrar-MotorPdfFaregas.ps1 -Accion Iniciar -Autorizacion AUTORIZO_INICIO_FAREGAS_PDF
~~~

El wrapper proporciona CHROME_BIN al proceso de FAREGAS y llama al lanzador preexistente. El perfil y la configuración de NubeFact se conservan byte por byte. Para los futuros arranques de ese backend utilizar este comando con el wrapper. Si existe un supervisor que invoque directamente el lanzador anterior, el supervisor debe usar el wrapper tras una autorización específica. No se reconfiguró ningún servicio.

## Aceptación y reversión

~~~powershell
Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:3001/api/health' | Select-Object StatusCode
Invoke-WebRequest -UseBasicParsing 'https://faregas.farenet.net/api/faregas/ping' | Select-Object StatusCode
~~~

Con una cuenta autorizada y un certificado de prueba, rectificar una cifra técnica. Descargar original y rectificado desde el historial. Comprobar una sola versión nueva y mismo DG, fecha, vigencia cuando no se edita, comprobante y pagos. Verificar el historial de 13 y 14 antes de repetir sus intentos. El paquete no regulariza datos.

Para revertir, detener solo el nuevo Node de FAREGAS después de verificar nuevamente PID, ruta y autorización. Iniciar con C:\FAREGAS\INSTALL\iniciar-faregas.ps1 directamente, sin el wrapper y desde una sesión nueva para evitar CHROME_BIN heredado. La reversión no elimina los PDF generados ni cambia registros, y vuelve al estado anterior sin motor configurado. El código V2 y el frontend siguen intactos.

## Validación local

El mismo binario portátil se seleccionó explícitamente, con sandbox activo. Se ejecutaron las seis pruebas de integración con PostgreSQL aislado, plantillas reales, primera, segunda y tercera rectificación para GLP/GNV anual e inicial y Conformidad, almacenamiento y lectura de sus versiones. Pasaron también escenarios de rollback y reintento. La sonda comprueba el binario y los tres pasos en la cuenta real antes de detener el servidor. La rectificación real posterior en AWS sigue pendiente.

La prevalidacion y el inicio se simularon en PowerShell 5.1 en un destino aislado. Se verificaron la seleccion del motor, los PDF y la herencia y restauracion del entorno del lanzador.

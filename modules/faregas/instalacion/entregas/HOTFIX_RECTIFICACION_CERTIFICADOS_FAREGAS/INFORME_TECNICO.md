# Hotfix de rectificación de certificados FAREGAS

## Causa verificada y límite de la evidencia

La primera rectificación marcaba la versión original como `SUSTITUIDA`. En una segunda rectificación, el servicio buscaba exclusivamente `ORIGINAL`, no encontraba la fila y pretendía volver a insertar la versión 1. La restricción `uq_fg_certificado_version_num` rechaza el duplicado con SQLSTATE `23505`. El laboratorio reprodujo la secuencia con PostgreSQL. El error de pantalla del certificado DG-41-000514 es genérico. Falta vincularlo a su registro AWS y verificar si tenía una versión 1 previa. Un fallo de PDF, una capacidad GLP inválida o una diferencia de permisos también deben distinguirse con evidencia.

La versión 1 histórica se busca por número y se reconoce incluso si un parche anterior ya la marcó como sustituida. Las nuevas rectificaciones conservan su etiqueta ORIGINAL. Solo se mantienen los PDF nuevos si se confirma la transacción o si el resultado del COMMIT es incierto. Con fallo confirmado se retiran los PDF de ese intento. Ante un COMMIT incierto, se conservan los archivos y debe consultarse el historial. Un reintento con la misma clave se resuelve bajo el bloqueo del certificado y no vuelve a auditar la misma operación. La vista normal del certificado toma el HTML rectificado y las versiones conservan sus enlaces PDF. El flujo sigue utilizando las reglas de acceso a la sede del operador y la sesión ya exigida por la ruta.

La vigencia se carga del registro original y el frontend envía diferencias respecto al formulario precargado. La capacidad GLP admite un valor decimal válido o vacío. Los campos mostrados en la confirmación tienen etiquetas en español, las fechas se muestran como DD/MM/AAAA y la tabla detalla los atributos modificados de cada componente.

## Diagnóstico de solo lectura en AWS

Ejecutar en la sesión autorizada de PowerShell, sin copiar logs completos. El primer comando muestra únicamente el archivo y número de línea. Abrir localmente la coincidencia y comunicar solo clase de error, SQLSTATE, restricción o etapa. Si la referencia no aparece, localizar el POST a `/rectificacion/directa` del intento por hora y revisar el stderr de **FAREGAS** del lanzador autorizado.

~~~powershell
$referencia = '3d5a32ea-4050-4f7d-9303-015d2909c46f'
Get-ChildItem -LiteralPath 'C:\FAREGAS\LOGS' -File |
  Where-Object { -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) } |
  Select-String -SimpleMatch -Pattern $referencia |
  Select-Object Path, LineNumber
~~~

En el cliente PostgreSQL TLS existente, ejecutar como consulta de solo lectura. Distingue si se creó una versión y comprueba los indicadores de PDF. Validar disponibilidad de ambos PDF mediante el historial de la aplicación para el usuario autorizado. La consulta no prueba por sí sola que los archivos existan en disco ni que sus valores coincidan con un estado anterior que no está disponible.

~~~sql
BEGIN READ ONLY;
SELECT c.id, c.numero_certificado, c.fecha_emision, c.tipo_certificado_clave, c.planta_key,
       c.estado, c.fecha_modificacion, g.vigencia_hasta, v.numero_version, v.estado_version,
       v.es_vigente, v.fecha_aplicacion_oficial,
       (v.enlace_pdf_original IS NOT NULL) AS tiene_enlace_original,
       (v.enlace_pdf_version IS NOT NULL) AS tiene_enlace_rectificado,
       (SELECT count(*) FROM public.fg_facturacion f WHERE f.certificado_id = c.id) AS comprobantes,
       (SELECT count(*) FROM public.fg_pago p JOIN public.fg_orden_pago op ON op.id = p.orden_pago_id
         WHERE op.certificado_id = c.id) AS pagos,
       (SELECT count(*) FROM public.fg_certificado_glp_componente x WHERE x.certificado_id = c.id) AS componentes
FROM public.fg_certificado c
LEFT JOIN public.fg_certificado_glp g ON g.certificado_id = c.id
LEFT JOIN public.fg_certificado_version v ON v.certificado_id = c.id
WHERE c.numero_certificado = 'DG-41-000514'
ORDER BY c.id, v.numero_version;
ROLLBACK;
~~~

Si el historial contiene una rectificación del intento reportado, verificar sus PDF, la versión vigente y el estado actual antes de reintentar. Si aparece una restricción o un permiso diferente, detener la instalación como resolución de ese incidente y correlacionar el resultado con la evidencia. El parche no ajusta datos históricos.

## Backend, instalación autorizada y reversión

El ZIP contiene dos archivos funcionales de backend. Las bases coinciden en contenido con el repositorio anterior al cambio y se tomaron por bytes de `faregas-backend-deploy.zip`. El instalador exige esas huellas en AWS antes de copiar. Si difiere algún archivo, conservarlo y recuperar su copia exacta para conciliar. Se necesita Windows PowerShell 5.1, acceso de escritura a esos dos archivos y a `C:\FAREGAS\INSTALL`, Node por el lanzador autenticado de FAREGAS, y el motor PDF que utiliza el backend actual. El parche no contiene migraciones.

Con FAREGAS activo, extraer el ZIP a un directorio de instalación exclusivo y ejecutar:

~~~powershell
Set-Location -LiteralPath 'C:\FAREGAS\INSTALL\HOTFIX_RECTIFICACION_CERTIFICADOS_FAREGAS'
.\Administrar-RECTIFICACION.ps1 -Accion Prevalidar
$pid3001 = @(Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction Stop |
  Select-Object -ExpandProperty OwningProcess -Unique)
if ($pid3001.Count -ne 1) { throw 'Listener 3001 no inequívoco' }
Get-CimInstance Win32_Process -Filter "ProcessId = $($pid3001[0])" |
  Select-Object ProcessId, Name, ExecutablePath, CommandLine
~~~

Antes de detenerlo, verificar que el proceso mostrado es el Node exclusivo de FAREGAS y que su línea de comandos o el gestor de arranque lo vinculan a `C:\FAREGAS\BACKEND`. Si solo se ve un comando relativo o la identidad no es inequívoca, aplicar la detención mediante el gestor de FAREGAS que controla ese proceso. Con autorización y solo después de verificarlo, detener ese proceso exclusivo. El instalador exige que el puerto 3001 esté libre y nunca detiene ni inicia servicios.

~~~powershell
$id = 'RECTIFICACION-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
.\Administrar-RECTIFICACION.ps1 -Accion Instalar -Id $id -Autorizacion AUTORIZO_RECTIFICACION
.\Administrar-RECTIFICACION.ps1 -Accion Verificar
~~~

Arrancar FAREGAS con su lanzador autorizado, usando la misma configuración efectiva que tenía al detenerlo. Comprobar HTTPS y que el historial y la vista previa siguen accesibles. Validar una rectificación autorizada en un certificado de prueba en la sede correspondiente y comprobar DG, fecha, PDF anterior y nuevo, comprobante, pagos y ausencia de una segunda versión al reintentar la misma operación.

~~~powershell
Invoke-WebRequest -UseBasicParsing 'https://faregas.farenet.net/api/health' | Select-Object StatusCode
Invoke-WebRequest -UseBasicParsing 'https://faregas.farenet.net/api/faregas/ping' | Select-Object StatusCode
~~~

Si falla la validación, detener únicamente el proceso comprobado, restaurar los dos archivos y arrancar con el mismo lanzador. La reversión de archivos conserva intactos los registros de rectificaciones ya confirmadas.

~~~powershell
.\Administrar-RECTIFICACION.ps1 -Accion Revertir -Id $id -Autorizacion AUTORIZO_RECTIFICACION
.\Administrar-RECTIFICACION.ps1 -Accion Prevalidar
~~~

## Pruebas y alcance

- PostgreSQL 12.20 aislado en loopback. Se usaron las definiciones versionadas de las tablas técnicas y datos sintéticos. Se comprobó una primera rectificación, dos envíos concurrentes con una sola versión, una rectificación consecutiva, componentes decimales, null permitido, vigencia, DG, fecha, comprobante y pagos. Se rechazó el acceso entre sedes y empresas. Se simularon fallo del PDF y rechazo SQL durante el guardado y se comprobó el rollback. El renderer real generó PDF con encabezado válido. El HTML usado como insumo se sustituyó por un fixture. No se conectó ningún proveedor externo.
- Las comprobaciones de sintaxis y la regresión del enrutamiento de emisión con NubeFact DEMO simulado pasaron. El instalador se probó en Windows PowerShell 5.1 con destino aislado y consulta de puerto simulada. Pasaron prevalidación, instalación, verificación, reversión y rechazo de una huella desconocida.
- AWS y PostgreSQL 17 no se ejecutaron. Quedan pendientes la correlación del incidente en los logs, la prevalidación del servidor y una prueba funcional autorizada tras la instalación. El diagnóstico de solo lectura no sustituye esos pasos. No se realizaron escrituras en sistemas productivos.
- Archivos fuente backend modificados: `modules/faregas/services/faregas-rectificaciones.service.js`, `modules/faregas/controllers/faregas-rectificaciones.controller.js` y la prueba local `modules/faregas/tests/faregas-rectificaciones-hotfix.test.js`. La prueba no se copia a AWS. La publicación de la pantalla es un diferencial separado y exige su propia línea base.
## Resultado final de entrega

- Backend: 16 pruebas de Node aprobadas. Incluyen la integración local GLP con PostgreSQL y PDF, más regresión de emisión normal con mocks, hora de emisión, NubeFact deshabilitado y sesiones FG-01.
- Frontend: 16 pruebas dirigidas aprobadas y compilación Vite aprobada. Instalación, verificación, reversión y rechazo de índice desconocido aprobados en PowerShell 5.1 sobre copia aislada. Se entregan solo el índice y recursos nuevos respecto a esa base. El índice base compilado no coincide con el del ZIP histórico de frontend encontrado, por lo que se exige compararlo con la versión efectiva AWS antes de publicar.
- Ambos ZIP se abrieron y se verificaron todas las entradas contra sus manifiestos internos. Las huellas de distribución están en `SHA256SUMS.txt` junto al informe. El código quedó en los repositorios originales `test_final` sin commit ni push. El laboratorio PostgreSQL temporal se detuvo.
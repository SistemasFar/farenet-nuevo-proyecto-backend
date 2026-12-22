# Hotfix incremental de notas de crédito FAREGAS DEMO

## Alcance y pruebas

El paquete contiene únicamente los tres servicios FAREGAS afectados, su instalador y los manifiestos. Se recuperaron las tres versiones byte por byte de faregas-backend-deploy.zip. Las huellas son idénticas a las que se reportaron desde AWS. Se incorporó codigo_hash a las consultas y a las proyecciones de solicitud, autorización fiscal y worker. Se conservan condiciones de sede, permisos, autorización, motivo, control de duplicados y las reglas fiscales de producción. No se cambia la configuración del worker ni se modifica el comprobante original.

20 pruebas dirigidas pasan en local. Incluyen elegibilidad DEMO con hash y artefactos, autorización, motivo, permisos, duplicados, fecha de emisión, bloqueo de documentos incompletos y aceptación fiscal en producción. PowerShell 5.1 pasó la simulación de prevalidación, instalación, verificación, reversión exacta y rechazo de una base ajena. No se probó una emisión con el proveedor en AWS.

## Antes de intervenir

La compatibilidad del código está verificada con las huellas suministradas. Para el caso FFF1-00000006, ejecutar Verificar-NotaCreditoDemoSoloLectura.sql en la conexión PostgreSQL TLS autorizada. Si confirma entorno DEMO, proveedor NubeFact, hash y al menos PDF o XML, PENDIENTE_SUNAT por sí solo no impide la elegibilidad. Si no tiene la evidencia, el parche mantiene el bloqueo. El documento no se marca como aceptado ni se genera una simulación fiscal.

Copiar HOTFIX_NOTAS_CREDITO_FAREGAS.zip y el SHA256SUMS.txt externo a C:\FAREGAS\INSTALL\HOTFIX_NOTAS_CREDITO_FAREGAS. Ejecutar con FAREGAS activo:

~~~powershell
Set-Location -LiteralPath 'C:\FAREGAS\INSTALL\HOTFIX_NOTAS_CREDITO_FAREGAS'
$zip = 'HOTFIX_NOTAS_CREDITO_FAREGAS.zip'
$linea = (Get-Content -LiteralPath '.\SHA256SUMS.txt' -Raw).Trim()
if ($linea -cnotmatch '^([A-F0-9]{64})  HOTFIX_NOTAS_CREDITO_FAREGAS\.zip$') { throw 'MANIFIESTO_EXTERNO_INVALIDO' }
$esperada = $Matches[1]
if ((Get-FileHash -LiteralPath $zip).Hash -cne $esperada) { throw 'ZIP_ALTERADO' }
Expand-Archive -LiteralPath $zip -DestinationPath '.\parche'
& '.\parche\Administrar-NotasCredito.ps1' -Accion Prevalidar
~~~

## Instalación y reversión

Exigir PREVALIDACION_APROBADA 3/3. Con autorización, identificar el proceso del puerto 3001 y comprobar que es el Node exclusivo del backend C:\FAREGAS\BACKEND. Detener solo ese proceso. El instalador exige que el puerto esté libre y respalda los tres archivos que reemplaza.

~~~powershell
$idNC = 'NOTAS-CREDITO-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
& '.\parche\Administrar-NotasCredito.ps1' -Accion Instalar -Id $idNC -Autorizacion AUTORIZO_NOTAS_CREDITO
& '.\parche\Administrar-NotasCredito.ps1' -Accion Verificar
~~~

Arrancar FAREGAS con su mecanismo vigente, conservando el entorno actual de CHROME_BIN y NubeFact. Verificar /api/health y /api/faregas/ping. Consulta la elegibilidad o inicia una solicitud DEMO de prueba según el alcance autorizado. Si se requiere una autorización que encola ejecución, verifica primero que el documento es DEMO y que el entorno permite esa prueba. No uses un documento real para validar el cambio.

Si falla, detener únicamente el Node verificado, revertir con el mismo ID y volver al arranque vigente:

~~~powershell
& '.\parche\Administrar-NotasCredito.ps1' -Accion Revertir -Id $idNC -Autorizacion AUTORIZO_NOTAS_CREDITO
~~~

La reversión solo restaura código. No revierte solicitudes, trabajos ni documentos ya registrados. El ZIP no incluye migraciones ni cambios de frontend, NubeFact, Chrome, IIS, FARENET o FARECOM.

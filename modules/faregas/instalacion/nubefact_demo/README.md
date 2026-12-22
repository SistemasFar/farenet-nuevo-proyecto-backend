# FAREGAS AWS · Parche mínimo de arranque NubeFact DEMO

El validador confirmado en AWS tiene SHA-256 `C565D1A2E8E01C6894C875B0AC7F7371D58003B6B505A266B437DD7132264765`. Su rama DEMO exige `farenet_demo` y `NUBEFACT_ENVIAR_SUNAT=true`. El parche añade una rama exclusiva de `FAREGAS_NUBEFACT_DEMO_ONLY=true` que exige ambos entornos DEMO, coincidencia exacta de la base, nombre `faregas_demo` o `faregas_demo_*` y envíos automáticos deshabilitados. Admite iniciar la revisión con la integración apagada. La política existente conserva sus comprobaciones de base efectiva, V2, autorización, HTTPS y credenciales propias.

El único archivo funcional que se reemplaza en la copia QA es `config/environment-validator.js`. El lanzador y la plantilla se agregan fuera del backend. El arranque publicado del puerto 3001, su lanzador y `prevalidacion.env` siguen administrándose por el procedimiento actual.

## Antes de instalar

- Disponer de una copia FAREGAS revisada en `C:\FAREGAS\DEMO\BACKEND`, detenida, con las dependencias Node instaladas y rutas físicas propias. Usar también un frontend QA separado. El lanzador QA escucha sólo en `127.0.0.1:3101`.
- El DBA debe confirmar la base QA y un rol dedicado `faregas_demo_*` con acceso acotado a esa base. Preparar datos sintéticos, una CA RDS válida y el hostname de QA. El nombre `faregas_demo_qa` es un ejemplo. El DBA debe verificar el aislamiento de la base y el rol antes de utilizarlo.
- Comparar en la copia QA las huellas indicadas en `COMPATIBILIDAD.json`. Las huellas de referencia son del código probado localmente. Si alguna difiere, revisar esa versión antes de continuar. La existencia del archivo de política en AWS confirma su presencia, no su contenido.
- Verificar el SHA-256 del ZIP contra la huella publicada fuera del paquete. Extraer a una carpeta nueva. El ejemplo usa `C:\FAREGAS\INSTALL\NUBEFACT_DEMO`.

## Instalación en QA con emisión deshabilitada

Ejecutar en PowerShell únicamente durante una instalación QA aprobada. El bloque exige que la copia tenga el validador original esperado y conserva su respaldo antes de reemplazarlo. Requiere el Node.js autorizado para FAREGAS en `PATH`.

```powershell
$paquete = 'C:\FAREGAS\INSTALL\NUBEFACT_DEMO'
$qa = 'C:\FAREGAS\DEMO'
$backend = Join-Path $qa 'BACKEND'
$config = Join-Path $backend 'config'
$validador = Join-Path $config 'environment-validator.js'
$respaldo = Join-Path $config 'environment-validator.pre-demo.js.bak'
function Sha($archivo) { (Get-FileHash -LiteralPath $archivo -Algorithm SHA256 -ErrorAction Stop).Hash }
$base = 'C565D1A2E8E01C6894C875B0AC7F7371D58003B6B505A266B437DD7132264765'

# Rechazar reparse points antes de copiar sobre la instalación QA.
foreach ($ruta in 'C:\FAREGAS',$qa,$backend,$config,$validador) {
    $obj = Get-Item -LiteralPath $ruta -ErrorAction Stop
    if ($obj.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Ruta enlazada: $ruta" }
}
foreach ($item in (Get-Content -LiteralPath (Join-Path $paquete 'MANIFIESTO.json') -Raw | ConvertFrom-Json).archivos) {
    if ((Sha (Join-Path $paquete $item.ruta)) -ne $item.sha256) { throw "Integridad: $($item.ruta)" }
}
foreach ($item in (Get-Content -LiteralPath (Join-Path $paquete 'COMPATIBILIDAD.json') -Raw | ConvertFrom-Json).archivosBackend) {
    if ((Sha (Join-Path $backend $item.ruta)) -ne $item.sha256) { throw "Revisar compatibilidad: $($item.ruta)" }
}
if ((Sha $validador) -ne $base) { throw 'Validador QA de versión inesperada.' }
foreach ($destino in $respaldo,(Join-Path $qa 'Iniciar-FaregasDemo.cjs'),(Join-Path $qa 'faregas-demo.env.example')) {
    if (Test-Path -LiteralPath $destino) { throw "Destino ocupado: $destino" }
}
$nuevo = Join-Path $paquete 'config\environment-validator.js'
node --check $nuevo
if ($LASTEXITCODE -ne 0) { throw 'Error de sintaxis del validador.' }
Copy-Item -LiteralPath $validador -Destination $respaldo -ErrorAction Stop
if ((Sha $respaldo) -ne $base) { throw 'El respaldo no coincide con el original.' }
Copy-Item -LiteralPath (Join-Path $paquete 'Iniciar-FaregasDemo.cjs') -Destination $qa -ErrorAction Stop
Copy-Item -LiteralPath (Join-Path $paquete 'faregas-demo.env.example') -Destination $qa -ErrorAction Stop
Copy-Item -LiteralPath $nuevo -Destination $validador -ErrorAction Stop
if ((Sha $validador) -ne (Sha $nuevo)) { throw 'Validador QA copiado con huella inesperada.' }
```

## Perfil y comprobación del emisor

Crear privadamente `C:\FAREGAS\DEMO\CONFIG\nubefact-demo.env` a partir de la plantilla. Completar los datos del rol QA y el JWT exclusivo. La fila activa de `fg_empresa_facturador` debe ser `NUBEFACT / DEMO / FAREGAS` y corresponder a la empresa de la sede QA. Las claves de cuenta son `FAREGAS_NUBEFACT_DEMO_FAREGAS_API_URL`, `FAREGAS_NUBEFACT_DEMO_FAREGAS_TOKEN` y `FAREGAS_NUBEFACT_DEMO_FAREGAS_RUC`. El propietario introduce los valores. Para esta etapa mantener la emisión apagada, ambos envíos automáticos apagados y `NUBEFACT_DETRACCION_DECISION=PENDIENTE` hasta que Contabilidad confirme.

```powershell
# Sustituir por la CA oficial aplicable al endpoint QA y por la clave real de la sede sintética.
$ca = 'C:\FAREGAS\DEMO\CONFIG\rds-ca-qa.pem'
$sede = 'SURCO_QA'
node 'C:\FAREGAS\DEMO\Iniciar-FaregasDemo.cjs' --prevalidar $ca $sede
if ($LASTEXITCODE -ne 0) { throw 'Prevalidación DEMO rechazada.' }

# Sólo tras aprobar la prevalidación y comprobar que 3101 está libre.
if (Get-NetTCPConnection -LocalPort 3101 -State Listen -ErrorAction SilentlyContinue) { throw 'Puerto QA ocupado.' }
node 'C:\FAREGAS\DEMO\Iniciar-FaregasDemo.cjs' --arrancar-qa $ca $sede
```

El lanzador usa el perfil explícito con un entorno de proceso separado. La prevalidación comprueba la cadena TLS y el hostname, comprueba el rol y la base efectiva en una transacción de solo lectura y exige una única fila de emisor con el RUC esperado. `--arrancar-qa` sólo acepta el perfil con emisión apagada. El backend publicado queda fuera de este procedimiento.

Antes de solicitar la primera emisión, confirmar esquema V2, estado `PENDIENTE_SUNAT` y series DEMO para factura, boleta, NC de factura y NC de boleta. El runtime V2 actual busca una fila predeterminada y activa por tipo y emisor, con sede de la serie activa. Verificar que las series estén reservadas para la cuenta DEMO y que el frontend QA apunte al backend QA. Contabilidad debe decidir `APLICA` o `NO_APLICA`. Con esa decisión y ambos permisos en `true`, el modo `--prevalidar` también verifica el formato y la separación de credenciales localmente. Sigue sin hacer peticiones a NubeFact. El arranque con emisión activa y la primera emisión requieren autorización posterior. Para el caso controlado usar un comprobante sintético, revisar que SUNAT y correo estén apagados, comprobar el PDF/XML y consultar el mismo número antes de reintentar una respuesta incierta.

## Reversión en QA

Con el proceso QA detenido y usando las variables del bloque de instalación, comparar ambas huellas. Restaurar sólo el archivo de la copia QA. Los archivos auxiliares quedan sin uso al dejar de invocar el lanzador DEMO.

```powershell
if ((Sha $validador) -ne (Sha $nuevo)) { throw 'El validador QA cambió después de instalar el parche.' }
if ((Sha $respaldo) -ne $base) { throw 'Respaldo inválido.' }
Copy-Item -LiteralPath $respaldo -Destination $validador -ErrorAction Stop
if ((Sha $validador) -ne $base) { throw 'Reversión con huella inesperada.' }
```

## Validación local

Node verificó sintaxis del validador y del lanzador. Las suites de arranque, política DEMO, series, correlativos, detracciones, cron, facturación con NubeFact apagado y notas de crédito pasaron 84 pruebas con cero fallos. Se omitió una integración PostgreSQL que crea estructuras de laboratorio. Se simularon identidades inválidas, TLS, emisor, lanzamiento y llamadas HTTP al proveedor. Se comprobó que facturas, boletas y notas piden envío a SUNAT y al cliente en `false` y que el cliente impide redirecciones. La identidad, conexión TLS y configuración empresarial de AWS se validarán con el procedimiento QA.

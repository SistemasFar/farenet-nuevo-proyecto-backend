# FAREGAS: anulación de ventas, diagnóstico y notas DEMO

Se aplica encima de `CORRECCIONES-20261215-211452`. Cinco archivos backend, sin SQL ni frontend.
PowerShell 5.1 como administrador, en el servidor, siempre en la misma ventana. Si un paso muestra un error, detenerse y guardar el mensaje.

## A. Copiar, comprobar y diagnosticar (solo lectura, con FAREGAS funcionando)

Copiar `HOTFIX_ANULACION_VENTAS_BACKEND.zip` a `C:\FAREGAS\INSTALL\CORRECCIONES_FUNCIONALES`.

```powershell
$ErrorActionPreference = 'Stop'
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
Set-Location -LiteralPath 'C:\FAREGAS\INSTALL\CORRECCIONES_FUNCIONALES'
if ((Get-FileHash '.\HOTFIX_ANULACION_VENTAS_BACKEND.zip').Hash -cne '309D1CD50108B6EB6E9135B1AC959C3C5116714A0935266EEAB47056CAF372D2') { throw 'ZIP_ALTERADO' }
Expand-Archive -LiteralPath '.\HOTFIX_ANULACION_VENTAS_BACKEND.zip' -DestinationPath '.\anulacion'
Get-ChildItem '.\anulacion' -Recurse -Filter *.ps1 | Unblock-File
& '.\anulacion\Diagnosticar-Incidencias.ps1' | Tee-Object -FilePath '.\DIAGNOSTICO_INCIDENCIAS.txt'
& '.\anulacion\Administrar-AnulacionVentas.ps1' -Accion Prevalidar
```

Enviar `DIAGNOSTICO_INCIDENCIAS.txt`. No contiene credenciales, clientes ni seriales de chips.
Continuar con B solo si aparece `PREVALIDACION_APROBADA 5/5`.

## B. Instalar la corrección de la anulación

Detener solo el Node de FAREGAS:

```powershell
$dueno = @(Get-NetTCPConnection -LocalPort 3001 -State Listen | Select-Object -ExpandProperty OwningProcess -Unique)
if ($dueno.Count -ne 1) { throw 'PROCESO_3001_NO_IDENTIFICADO' }
$p = Get-CimInstance Win32_Process -Filter "ProcessId = $($dueno[0])"
$p | Select-Object ProcessId, Name, ExecutablePath, CommandLine | Format-List
if ($p.Name -ine 'node.exe' -or "$($p.ExecutablePath) $($p.CommandLine)" -notmatch '(?i)C:\\FAREGAS\\') { throw 'NO_ES_EL_NODE_DE_FAREGAS' }
Stop-Process -Id $p.ProcessId -Confirm
```

Instalar, verificar e iniciar:

```powershell
$idAnulacion = 'ANULACION-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
$idAnulacion
& '.\anulacion\Administrar-AnulacionVentas.ps1' -Accion Instalar -Id $idAnulacion -Autorizacion AUTORIZO_ANULACION_VENTAS
& '.\anulacion\Administrar-AnulacionVentas.ps1' -Accion Verificar
C:\FAREGAS\INSTALL\iniciar-faregas.ps1
```

Anotar `$idAnulacion`. Comprobar, en otra ventana si hace falta:

```powershell
Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:3001/api/health' | Select-Object StatusCode
```

### Probar

1. Operador: SOLICITAR ANULACIÓN en una **boleta DEMO emitida el mismo día**. La regla fiscal existente solo permite la baja el día de emisión; si la OP. #23 ya es de un día anterior, usar una venta nueva.
2. Supervisor: aprobar o rechazar, y después **Enviar baja del comprobante**.
3. Si NubeFact responde que la baja está pendiente, el chip sigue VENDIDO. Vuelve a DISPONIBLE solo cuando la consulta devuelve ACEPTADO.

### Revertir

Detener Node como arriba y ejecutar:

```powershell
& '.\anulacion\Administrar-AnulacionVentas.ps1' -Accion Revertir -Id $idAnulacion -Autorizacion AUTORIZO_ANULACION_VENTAS
```

Después de instalar esto, `Administrar-CorreccionesBackend.ps1 -Accion Verificar` marcará cuatro archivos como distintos: es lo esperado, los reemplaza este parche. Para volver a la versión anterior a las correcciones, revertir primero este parche.

## C. Notas de crédito DEMO (aparte)

**C2 a C4 requieren la autorización expresa de Kelly.** C1 solo lee.

C1. Ver la cola y los requisitos:

```powershell
& '.\backend\Listar-ColaNotas.ps1'
& '.\backend\Administrar-NotasDemo.ps1' -Accion Revisar
```

C2. Con la lista aprobada por Kelly, detener Node como en B y activar solo las notas DEMO:

```powershell
& '.\backend\Administrar-NotasDemo.ps1' -Accion Activar -Id CORRECCIONES-20261215-211452 -Autorizacion AUTORIZO_NOTAS_CREDITO_DEMO
C:\FAREGAS\INSTALL\iniciar-faregas.ps1
```

Al iniciar se enviarán a NubeFact DEMO las notas que C1 mostró con `SE_ENVIARIA SI`. El cron general y la facturación real siguen apagados.

C3. Pasados unos minutos, comprobar:

```powershell
& '.\backend\Listar-ColaNotas.ps1'
```

La nota debe pasar de `EN_COLA` a `PENDIENTE_SUNAT` con `NO: ya tiene nota`, o dejar de aparecer si fue aceptada. Si queda en `ERROR`, no reintentar y enviar la salida.

C4. En el panel, Ctrl + F5 y abrir DG-39-000512: debe verse el botón naranja **Ver / Descargar nota de crédito**. Descargar y abrir el documento.

Para apagar el envío, con Node detenido:

```powershell
& '.\backend\Administrar-NotasDemo.ps1' -Accion Restaurar -Id CORRECCIONES-20261215-211452 -Autorizacion AUTORIZO_NOTAS_CREDITO_DEMO
```

## D. Escáner de CERTIFICADO INICIAL GNV + CHIP

No cambiar nada hasta revisar el diagnóstico del paso A. Ver `ESTADO_CORRECCIONES.md`.

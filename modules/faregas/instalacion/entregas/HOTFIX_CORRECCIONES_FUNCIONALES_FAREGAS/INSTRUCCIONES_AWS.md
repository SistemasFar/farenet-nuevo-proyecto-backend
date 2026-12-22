# FAREGAS: instalación de las correcciones funcionales

Un solo paquete con las siete correcciones. No incluye SQL: no hace falta cambiar la base de datos.
No toca FARECOM, FARENET, EC2, IIS, Chromium, `CHROME_BIN` ni las credenciales de NubeFact.

Todos los comandos se ejecutan en PowerShell 5.1 como administrador, en el servidor, y en la **misma ventana**.
Si un paso muestra un error, detenerse ahí y guardar el mensaje.

## 1. Copiar y comprobar (no cambia nada)

Copiar los dos ZIP y `SHA256SUMS.txt` a `C:\FAREGAS\INSTALL\CORRECCIONES_FUNCIONALES`.

```powershell
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath 'C:\FAREGAS\INSTALL\CORRECCIONES_FUNCIONALES'
foreach ($linea in Get-Content -LiteralPath '.\SHA256SUMS.txt') {
    if ($linea -cnotmatch '^([A-F0-9]{64})  ([A-Z_]+\.zip)$') { throw 'FORMATO_DE_HUELLA_INVALIDO' }
    $esperada = $Matches[1]; $zip = $Matches[2]
    if ((Get-FileHash -LiteralPath $zip).Hash -cne $esperada) { throw "ZIP_ALTERADO: $zip" }
}
Expand-Archive -LiteralPath '.\HOTFIX_CORRECCIONES_FUNCIONALES_FAREGAS_BACKEND.zip' -DestinationPath '.\backend'
Expand-Archive -LiteralPath '.\HOTFIX_CORRECCIONES_FUNCIONALES_FAREGAS_FRONTEND.zip' -DestinationPath '.\frontend'
Get-ChildItem -Recurse -Filter *.ps1 | Unblock-File
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
& '.\backend\Administrar-CorreccionesBackend.ps1' -Accion Prevalidar
& '.\backend\Administrar-NotasDemo.ps1' -Accion Revisar
& '.\backend\Listar-ColaNotas.ps1'
```

Continuar solo si aparece `PREVALIDACION_APROBADA 22/22`.
Si aparece `VERSION_NO_RECONOCIDA`, el servidor tiene una versión distinta de ese archivo: no instalar y enviar la salida completa.
Esto puede hacerse con FAREGAS funcionando.

`Administrar-NotasDemo.ps1 -Accion Revisar` muestra solo banderas de encendido y apagado, nunca credenciales.
`Listar-ColaNotas.ps1` solo lee: muestra cada nota pendiente y si se enviaría a NubeFact DEMO al hacer el paso 4. Guardar esa salida.

## 2. Detener solo el Node de FAREGAS

```powershell
$dueno = @(Get-NetTCPConnection -LocalPort 3001 -State Listen | Select-Object -ExpandProperty OwningProcess -Unique)
if ($dueno.Count -ne 1) { throw 'PROCESO_3001_NO_IDENTIFICADO' }
$p = Get-CimInstance Win32_Process -Filter "ProcessId = $($dueno[0])"
$p | Select-Object ProcessId, Name, ExecutablePath, CommandLine | Format-List
```

Seguir solo si es `node.exe` y la ruta es de `C:\FAREGAS`.

```powershell
if ($p.Name -ine 'node.exe' -or "$($p.ExecutablePath) $($p.CommandLine)" -notmatch '(?i)C:\\FAREGAS\\') { throw 'NO_ES_EL_NODE_DE_FAREGAS' }
Stop-Process -Id $p.ProcessId -Confirm
```

## 3. Instalar el backend

```powershell
$id = 'CORRECCIONES-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
$id
& '.\backend\Administrar-CorreccionesBackend.ps1' -Accion Instalar -Id $id -Autorizacion AUTORIZO_CORRECCIONES_FUNCIONALES
& '.\backend\Administrar-CorreccionesBackend.ps1' -Accion Verificar
```

Anotar el `$id`: se necesita para revertir. Si la instalación falla, el propio instalador restaura los archivos.

## 4. Notas de crédito en DEMO (paso aparte)

**Requiere la autorización expresa de Kelly.** Sin ella, saltar este paso: el resto del parche funciona igual y las notas siguen en cola.

Causa confirmada: falta `NUBEFACT_NOTAS_AUTO_EMISSION_ENABLED`, y sin esa bandera nada toma las notas aprobadas.

Hacerlo solo si el paso 1 mostró `REQUISITOS_DEMO_CUMPLIDOS` y la lista de notas con `SE_ENVIARIA SI` es la esperada.
En el diagnóstico del 15/12/2026 la única conocida es la del certificado DG-39-000512, sobre la factura FFF1-00000006.

Cambia dos banderas en `prevalidacion.env`: `NUBEFACT_NOTAS_AUTO_EMISSION_ENABLED` y `FAREGAS_NOTAS_CREDITO_CRON_DEMO_ENABLED`.
El cron general sigue apagado y no se envía nada a SUNAT ni al cliente.
**Al arrancar, se enviarán a NubeFact DEMO las notas ya aprobadas que estén en cola.**

```powershell
& '.\backend\Administrar-NotasDemo.ps1' -Accion Activar -Id $id -Autorizacion AUTORIZO_NOTAS_CREDITO_DEMO
```

## 5. Iniciar FAREGAS

Usar el mismo arranque de siempre, para conservar `CHROME_BIN`:

```powershell
C:\FAREGAS\INSTALL\iniciar-faregas.ps1
```

Si ese comando deja ocupada la ventana, abrir otra, repetir las líneas de abajo y escribir el `$id` anotado.

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
Set-Location -LiteralPath 'C:\FAREGAS\INSTALL\CORRECCIONES_FUNCIONALES'
$id = 'PEGAR_AQUI_EL_ID_ANOTADO'
```

```powershell
Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:3001/api/health' | Select-Object StatusCode
```

## 6. Instalar el frontend

```powershell
& '.\frontend\Administrar-CorreccionesFrontend.ps1' -Accion Prevalidar
& '.\frontend\Administrar-CorreccionesFrontend.ps1' -Accion Instalar -Id $id -Autorizacion AUTORIZO_CORRECCIONES_FUNCIONALES
& '.\frontend\Administrar-CorreccionesFrontend.ps1' -Accion Verificar
```

No hay que reiniciar IIS. En los navegadores, recargar con Ctrl + F5.

## 7. Comprobar

1. Inventario: no aparecen las hojas GLP ni Conformidad.
2. Operador, en Ventas: **SOLICITAR ANULACIÓN** de una boleta de prueba. Supervisor: aprobar y **Enviar baja del comprobante**.
3. Supervisor, en Descuentos: el tachito elimina cualquier campaña, con o sin usos, y desaparece del listado. El historial de ventas y certificados se conserva.
4. Pagos: no aparecen Cuponidad ni Pago Web.
5. Certificado + Chip: el escáner aparece al elegir la tarifa combinada.
6. Nota de crédito fuera de plazo: botón morado, aprobación del Supervisor, emisión y PDF.

Una **factura** de inventario sin constancia (CDR) de SUNAT no admite baja y su solicitud queda aprobada sin enviarse. Es la regla fiscal que ya existía. En DEMO, probar con boleta.

## Revertir

Frontend, con FAREGAS funcionando:

```powershell
& '.\frontend\Administrar-CorreccionesFrontend.ps1' -Accion Revertir -Id $id -Autorizacion AUTORIZO_CORRECCIONES_FUNCIONALES
```

Backend: detener Node como en el paso 2 y después:

```powershell
& '.\backend\Administrar-CorreccionesBackend.ps1' -Accion Revertir -Id $id -Autorizacion AUTORIZO_CORRECCIONES_FUNCIONALES
```

Solo si se hizo el paso 4, restaurar las dos banderas antes de iniciar:

```powershell
& '.\backend\Administrar-NotasDemo.ps1' -Accion Restaurar -Id $id -Autorizacion AUTORIZO_NOTAS_CREDITO_DEMO
```

Iniciar como en el paso 5. Revertir no borra solicitudes, notas ni historial ya registrados.
Con la versión anterior, las campañas usadas que se hayan eliminado volverían a verse en el listado como inactivas.

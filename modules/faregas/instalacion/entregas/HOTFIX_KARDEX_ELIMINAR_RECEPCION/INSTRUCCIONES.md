# Botón Eliminar en Correlativos > Recepciones

Se instala sobre el Kardex ya publicado. No lleva SQL. Cambia 4 archivos del backend de FAREGAS y la pantalla publicada. No toca FARENET, FARECOM, IIS, NubeFact ni la configuración.

La instancia no se reinicia. Sí hay que detener y volver a iniciar el proceso Node de FAREGAS (puerto 3001), porque Node solo lee el código nuevo al arrancar. FAREGAS no responde durante ese minuto.

Copia `FAREGAS_ELIMINAR_RECEPCION.zip` al Escritorio del servidor y abre PowerShell como administrador.

## 1. Descomprimir y comprobar (no cambia nada)

```powershell
$ErrorActionPreference = 'Stop'
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
$zip = Join-Path ([Environment]::GetFolderPath('Desktop')) 'FAREGAS_ELIMINAR_RECEPCION.zip'
if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne '645CB9BD1AFC4A513A3820D00F35765CA391F5A5E60465A596A183E309628BB8') { throw 'ZIP_NO_RECONOCIDO' }
$carpeta = 'C:\FAREGAS\INSTALL\ELIMINAR_RECEPCION'
if (Test-Path -LiteralPath $carpeta) { throw 'LA_CARPETA_YA_EXISTE' }
Expand-Archive -LiteralPath $zip -DestinationPath $carpeta
& "$carpeta\Administrar-EliminarRecepcion.ps1" -Accion Prevalidar
```

Debe terminar en `PREVALIDACION_APROBADA 5/5`. Si dice `NO_COINCIDE` u otro error, no continúes y envíame la salida.

## 2. Detener solo el Node de FAREGAS

Hazlo cuando nadie esté cobrando ni emitiendo. Muestra el proceso y pide confirmación.

```powershell
$dueno = @(Get-NetTCPConnection -LocalPort 3001 -State Listen | Select-Object -ExpandProperty OwningProcess -Unique)
if ($dueno.Count -ne 1) { throw 'PROCESO_3001_NO_IDENTIFICADO' }
$p = Get-CimInstance Win32_Process -Filter "ProcessId = $($dueno[0])"
$p | Select-Object ProcessId, Name, ExecutablePath, CommandLine | Format-List
if ($p.Name -ine 'node.exe' -or "$($p.ExecutablePath) $($p.CommandLine)" -notmatch '(?i)C:\\FAREGAS\\') { throw 'NO_ES_EL_NODE_DE_FAREGAS' }
Stop-Process -Id $p.ProcessId -Confirm
```

## 3. Instalar

```powershell
$id = 'ELIMINAR-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
$id
& 'C:\FAREGAS\INSTALL\ELIMINAR_RECEPCION\Administrar-EliminarRecepcion.ps1' -Accion Instalar -Id $id -Autorizacion AUTORIZO_ELIMINAR_RECEPCION
& 'C:\FAREGAS\INSTALL\ELIMINAR_RECEPCION\Administrar-EliminarRecepcion.ps1' -Accion Verificar
```

Anota el `$id`. Debe terminar en `ELIMINAR_RECEPCION_VERIFICADO 5/5`. Si falla a mitad, restaura solo los archivos anteriores.

## 4. Iniciar FAREGAS

```powershell
C:\FAREGAS\INSTALL\iniciar-faregas.ps1
```

## 5. Comprobar

En otra ventana de PowerShell:

```powershell
Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:3001/api/health' | Select-Object StatusCode
```

Recarga la página con Ctrl+F5. La papelera aparece solo a los perfiles que tengan, en Usuarios > Perfiles > Correlativos, la casilla "Cerrar rangos y eliminar (anular) recepciones". Es el mismo permiso que creó la migración 016. Ningún perfil lo recibe con esta instalación.

## Volver atrás

Detén Node como en el paso 2, y luego:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
& 'C:\FAREGAS\INSTALL\ELIMINAR_RECEPCION\Administrar-EliminarRecepcion.ps1' -Accion Revertir -Id 'PEGAR_AQUI_EL_ID_ANOTADO' -Autorizacion AUTORIZO_ELIMINAR_RECEPCION
```

Inicia como en el paso 4. Las recepciones ya anuladas siguen anuladas. Para revertir también el Kardex completo, primero hay que revertir esta mejora.

## Qué hace el botón

| Situación | Resultado |
|---|---|
| Recepción por DG sin uso | Queda Anulada. El Kardex registra la salida de sus correlativos, hojas y stickers, con motivo y usuario. |
| Tiene certificados cobrados que dependen de sus números | No se elimina y se explica por qué. |
| Ya se usaron o retiraron hojas o stickers del tipo y el saldo no cubre lo recibido | No se elimina y se explica por qué. |
| Ya se entregó o inutilizó algún número | Solo se puede cerrar el saldo restante. Las hojas y los stickers sobrantes siguen en el inventario; se retiran con un ajuste en Kardex. |
| Rango mixto sin uso | Se muestra como Anulado y deja sus movimientos en el Kardex. Si la sede emite con él, hay que aceptar que se quedará sin números. |
| Rango mixto usado, sede sin activar | No se cierra: es el rango con el que emite la sede. Primero se activa la sede. |
| Rango mixto usado, sede activada | Se puede cerrar el saldo, si no hay cobros pendientes. |

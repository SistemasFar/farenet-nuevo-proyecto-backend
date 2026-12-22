# FAREGAS: instalar Kardex y Correlativos en AWS

**Nada de esto se ha ejecutado en AWS. Requiere la autorización de Kelly.**
No toca FARECOM, FARENET, IIS, EC2, `prevalidacion.env`, credenciales, NubeFact, el motor PDF ni los demás archivos.

Instalar no cambia cómo emite ninguna sede: todas siguen con su rango actual hasta que se activen desde la pantalla.
PowerShell 5.1 **como administrador**, siempre en la **misma ventana**. Si un paso muestra un error, detenerse y enviar el texto.

## 1. Copiar y comprobar (no cambia nada, FAREGAS sigue funcionando)

Copiar el contenido de esta carpeta a `C:\FAREGAS\INSTALL\KARDEX`.

```powershell
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath 'C:\FAREGAS\INSTALL\KARDEX'
foreach ($linea in Get-Content -LiteralPath '.\SHA256SUMS.txt') {
    if ($linea -cnotmatch '^([A-F0-9]{64})  ([A-Za-z0-9_./]+)$') { throw 'FORMATO_DE_HUELLA_INVALIDO' }
    $esperada = $Matches[1]; $archivo = $Matches[2]
    if ((Get-FileHash -LiteralPath $archivo -Algorithm SHA256).Hash -cne $esperada) { throw "ARCHIVO_ALTERADO: $archivo" }
}
Expand-Archive -LiteralPath '.\FAREGAS_KARDEX_BACKEND.zip' -DestinationPath '.\backend'
Expand-Archive -LiteralPath '.\FAREGAS_KARDEX_FRONTEND.zip' -DestinationPath '.\frontend'
Get-ChildItem -Recurse -Filter *.ps1 | Unblock-File
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
& '.\backend\Administrar-KardexBackend.ps1' -Accion Prevalidar
```

Continuar solo con `PREVALIDACION_APROBADA 17/17`. Con `VERSION_NO_RECONOCIDA` **no instalar**: enviar la salida completa.

## 2. Base de datos

Con la cuenta administradora de RDS (la cuenta de la aplicación no es dueña de las tablas y no puede hacerlo), en la base `inspeccion`:

1. Abrir y ejecutar `SQL\1_PREVIA_solo_lectura.sql`. Ninguna fila debe decir `BLOQUEA`. Guardar la tabla final (la foto de rangos y certificados). Según el diagnóstico deben salir 74 rangos y 442 números disponibles, menos lo emitido desde entonces.
2. Ejecutar completo `SQL\2_MIGRACION_016.sql`. Es una sola transacción: si algo no cuadra, no cambia nada. Si se detiene por tabla ocupada, se puede repetir.
3. Ejecutar `SQL\3_VERIFICACION_solo_lectura.sql`. Las 11 filas deben decir `OK`, la foto debe coincidir con la del punto 1 y todas las sedes deben figurar como `HISTORICO`. Si entretanto se emitió un certificado, la foto cambia solo por esa emisión.

pgAdmin muestra solo la última tabla de cada archivo: ejecutar cada consulta seleccionándola, sin las líneas `BEGIN` y `ROLLBACK`, o usar `psql -f`. Esto vale para los archivos 1 y 3; el 2 se ejecuta entero.

FAREGAS puede seguir emitiendo durante este paso. Solo no registrar rangos nuevos hasta terminar el paso 5.

```powershell
& '.\backend\Administrar-KardexBackend.ps1' -Accion ComprobarBase
```

Debe terminar en `BASE_APROBADA instalar`. Comprueba, con la cuenta real de la aplicación y sin escribir, que tenga los permisos que necesita.
Si el certificado de RDS no es `CONFIG\rds-global-bundle.pem`, agregar `-CaPostgres "ruta"` aquí y en los pasos 4 y Revertir.

## 3. Detener solo el Node de FAREGAS

```powershell
$dueno = @(Get-NetTCPConnection -LocalPort 3001 -State Listen | Select-Object -ExpandProperty OwningProcess -Unique)
if ($dueno.Count -ne 1) { throw 'PROCESO_3001_NO_IDENTIFICADO' }
$p = Get-CimInstance Win32_Process -Filter "ProcessId = $($dueno[0])"
$p | Select-Object ProcessId, Name, ExecutablePath, CommandLine | Format-List
if ($p.Name -ine 'node.exe' -or "$($p.ExecutablePath) $($p.CommandLine)" -notmatch '(?i)C:\\FAREGAS\\') { throw 'NO_ES_EL_NODE_DE_FAREGAS' }
Stop-Process -Id $p.ProcessId -Confirm
```

## 4. Instalar el backend

```powershell
$id = 'KARDEX-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
$id
& '.\backend\Administrar-KardexBackend.ps1' -Accion Instalar -Id $id -Autorizacion AUTORIZO_KARDEX_FAREGAS
& '.\backend\Administrar-KardexBackend.ps1' -Accion Verificar
```

Anotar el `$id`. Si la instalación falla, el propio instalador restaura los archivos anteriores.

## 5. Iniciar FAREGAS

```powershell
C:\FAREGAS\INSTALL\iniciar-faregas.ps1
```

Si deja ocupada la ventana, abrir otra como administrador y escribir el `$id` anotado:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
Set-Location -LiteralPath 'C:\FAREGAS\INSTALL\KARDEX'
$id = 'PEGAR_AQUI_EL_ID_ANOTADO'
```

```powershell
Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:3001/api/health' | Select-Object StatusCode
```

## 6. Instalar el frontend

```powershell
& '.\frontend\Administrar-KardexFrontend.ps1' -Accion Prevalidar
& '.\frontend\Administrar-KardexFrontend.ps1' -Accion Instalar -Id $id -Autorizacion AUTORIZO_KARDEX_FAREGAS
& '.\frontend\Administrar-KardexFrontend.ps1' -Accion Verificar
```

No hay que reiniciar IIS. Recargar los navegadores con Ctrl + F5.

## 7. Comprobar

1. Operador, Supervisor y Sistemas conservan su acceso a Correlativos. Ajustar las casillas en Usuarios > Perfiles solo si lo decides.
2. Configuración > Correlativos: cada sede muestra su rango mixto con los mismos números disponibles que antes.
3. Cobrar y emitir un certificado en DEMO: debe salir el número siguiente, igual que antes.
4. **No activar sedes todavía.** Ver `BLOQUEANTES.md`.

## Revertir

Orden: frontend, backend y, solo si no se usó, la base.

```powershell
& '.\frontend\Administrar-KardexFrontend.ps1' -Accion Revertir -Id $id -Autorizacion AUTORIZO_KARDEX_FAREGAS
```

Detener Node como en el paso 3 y después:

```powershell
& '.\backend\Administrar-KardexBackend.ps1' -Accion Revertir -Id $id -Autorizacion AUTORIZO_KARDEX_FAREGAS
```

Iniciar como en el paso 5. El instalador se niega a volver al código anterior si una sede emite por tipo, porque entregaría números sin pasar por el kardex.

El SQL puede quedarse: el código anterior funciona con él. Si se quiere retirar y nunca se usó, ejecutar `SQL\9_REVERSION_solo_si_no_se_uso.sql`. Si hubo cualquier uso, se niega y no cambia nada.
Para reinstalar después, usar un `$id` nuevo.

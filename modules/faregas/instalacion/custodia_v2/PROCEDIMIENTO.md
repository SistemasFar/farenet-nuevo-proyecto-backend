# Recuperación de custodia FAREGAS en AWS

La autenticación verifica `fg_usuario.contrasenha` con bcrypt. La custodia se usa para la entrega administrativa autorizada. El cambio administrativo actualiza bcrypt, revoca sesiones únicamente del usuario afectado y actualiza el inventario y la custodia dentro de la misma transacción. Si falla la custodia, se revierte el cambio. La recuperación no cambia ni descifra las dos contraseñas originales.

El DBA crea un resguardo completo de las dos filas V1 y verifica su igualdad antes de confirmar. La cuenta de aplicación puede leer únicamente el ID y la huella del material cifrado de ese resguardo. No tiene escritura ni acceso al contenido cifrado archivado. El resguardo permanece en RDS como copia operativa protegida de las dos filas. El respaldo de la **clave nueva** se guarda por separado en CMS y el instalador comprueba que puede abrirlo con el certificado aprobado antes de instalar la configuración. Conserva el CMS fuera de EC2 y la clave privada según el procedimiento de recuperación de Seguridad.

## 1. Solo lectura

Copia los tres archivos de ejecución y el manifiesto a `C:\FAREGAS\INSTALL\CUSTODIA_V2`. Abre Windows PowerShell 5.1 bajo la identidad que administra FAREGAS. Usa la CA RDS ya validada. Comprueba el manifiesto contra la huella recibida por el canal autorizado.

```powershell
Set-Location 'C:\FAREGAS\INSTALL\CUSTODIA_V2'
$ca = Read-Host 'Ruta a la CA oficial RDS PEM'
$manifiestoEsperado = Read-Host 'SHA-256 del manifiesto recibido del canal autorizado'
if ((Get-FileHash -LiteralPath .\SHA256SUMS.txt).Hash -ne $manifiestoEsperado) { throw 'Manifiesto inesperado' }
$huellas = @{}
Get-Content -LiteralPath .\SHA256SUMS.txt | ForEach-Object {
    if ($_ -notmatch '^([A-Fa-f0-9]{64})  ([\w.\-]+)$') { throw 'Manifiesto invalido' }
    $hash, $nombre = $Matches[1], $Matches[2]
    if ((Get-FileHash -LiteralPath (Join-Path $PWD $nombre)).Hash -ne $hash) { throw "Huella inesperada $nombre" }
    $huellas[$nombre] = $hash
}
$sha = $huellas['faregas-credencial-custodia.service.js']
.\Administrar-CustodiaV2.ps1 -Accion Prevalidar -CaPostgres $ca
```

Resultado esperado `SOLO_LECTURA_OK`, `servicio_instalado=V1`, `total=2`, `v1=2`, `v2=0`, `mfa=0`. `servicio_instalado` identifica el archivo desplegado y los contadores identifican el material en PostgreSQL. `Estado` reconoce V1 y V2. El parámetro `-Sha256Parche` es opcional porque el instalador verifica el servicio V2 y la sonda con huellas incorporadas. Si se proporciona, debe corresponder al servicio V2. La sonda bloquea RLS, una base o un rol distinto, una conexión sin TLS validado y event triggers que podrían ejecutarse durante el DDL del resguardo. Si aparece `EVENT_TRIGGER_DDL_REQUIERE_REVISION`, detén la instalación y pide al DBA revisar esos efectos. Antes de iniciar la ventana, verifica un login y conserva una sesión de prueba de un usuario ajeno al cambio.

Comprueba con el operador que el lanzador aprobado usa `C:\FAREGAS\CONFIG\prevalidacion.env` y que el proceso no hereda las dos variables de custodia de una configuración de servicio o de máquina. Revisa las ACL de `C:\FAREGAS\CONFIG` y del archivo. El instalador permite los SID aprobados del operador, la cuenta de Node FAREGAS, SYSTEM y el grupo Administradores. Usa el certificado de cifrado documental emitido para custodia, con clave privada recuperable conforme al procedimiento de Seguridad. El instalador no crea el certificado.

## 2. Ventana autorizada en AWS

Usa el supervisor propio de FAREGAS si existe y pausa exclusivamente su relanzamiento durante la ventana. Con ejecución manual, comprueba la identidad de Node por el puerto 3001 y por el punto de entrada absoluto, o por el lanzador exclusivo y el binario dedicado. El PID puede haber cambiado.

```powershell
$ids = @(Get-NetTCPConnection -State Listen | Where-Object LocalPort -eq 3001 |
    Select-Object -ExpandProperty OwningProcess -Unique)
if ($ids.Count -ne 1) { throw 'El puerto no identifica un unico proceso' }
$fg = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $ids[0])
$padre = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $fg.ParentProcessId)
$entrada = $fg.CommandLine -match '(?i)(?:^|[\s"])C:[/\\]FAREGAS[/\\]BACKEND[/\\]app\.js(?=$|[\s"])'
$lanzado = $padre -and $padre.Name -eq 'powershell.exe' -and $padre.CreationDate -le $fg.CreationDate -and
    $padre.CommandLine -match '(?i)-File\s+"?C:[/\\]FAREGAS[/\\]INSTALL[/\\]iniciar-faregas\.ps1(?=$|[\s"])' -and
    $fg.ExecutablePath -match '(?i)^C:[/\\]FAREGAS[/\\]runtime[/\\]node[/\\]' -and
    $fg.CommandLine -match '(?i)(?:^|\s)"?(?:\.[/\\])?app\.js"?\s*$'
if ($fg.Name -ne 'node.exe' -or !($entrada -or $lanzado)) { throw 'Proceso FAREGAS no verificado' }
$node = $fg.ExecutablePath
if ((Read-Host 'Escriba AUTORIZO_DETENER_NODE_FAREGAS') -cne 'AUTORIZO_DETENER_NODE_FAREGAS') { throw 'Cancelado' }
$proceso = Get-Process -Id $fg.ProcessId
try {
    $null = $proceso.Handle
    $actual = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $fg.ProcessId)
    $oyente = @(Get-NetTCPConnection -State Listen | Where-Object LocalPort -eq 3001 |
        Select-Object -ExpandProperty OwningProcess -Unique)
    if (!$actual -or $actual.CreationDate -ne $fg.CreationDate -or $oyente.Count -ne 1 -or $oyente[0] -ne $fg.ProcessId) {
        throw 'Cambio el propietario del puerto'
    }
    $null = $proceso.CloseMainWindow()
    if (!$proceso.WaitForExit(3000)) { $proceso.Kill(); if (!$proceso.WaitForExit(15000)) { throw 'Node sigue activo' } }
} finally { $proceso.Dispose() }
```

El DBA necesita lectura de las dos tablas FAREGAS, permiso para obtener un bloqueo SHARE sobre ellas y para crear y administrar **solo** el resguardo nuevo. Usa una cuenta DBA ya autorizada, distinta de `faregas_app_user`. Si el rol no tiene estas facultades, escala al propietario autorizado. No amplíes permisos del rol de aplicación.

```powershell
$dba = Read-Host 'Rol PostgreSQL DBA autorizado'
.\Administrar-CustodiaV2.ps1 -Accion Resguardar -CaPostgres $ca -NodeExe $node -Dba $dba `
    -Autorizacion AUTORIZO_RESPALDO_FG_CUSTODIA_V1
```

Espera `RESGUARDO_CONFIRMADO` y dos filas verificadas. Si se pierde la respuesta del COMMIT, usa `-Accion Estado`. El resguardo es de una sola creación y el instalador vuelve a comprobarlo.

```powershell
$cert = Read-Host 'Huella del certificado de cifrado documental autorizado en Cert:\CurrentUser\My'
$cms = Read-Host 'Ruta nueva del archivo CMS en el almacenamiento protegido'
$sid = @((Read-Host 'SID autorizados adicionales de la ACL del perfil, separados por coma').Split(',') |
    ForEach-Object { $_.Trim() } | Where-Object { $_ })
$id = [guid]::NewGuid().ToString('N')
"IdRespaldo=$id"
.\Administrar-CustodiaV2.ps1 -Accion Instalar -CaPostgres $ca -NodeExe $node -Sha256Parche $sha `
    -CertificadoRecuperacion $cert -ArchivoCms $cms -SidAccesoPerfil $sid -IdRespaldo $id `
    -Autorizacion AUTORIZO_ACTIVAR_FAREGAS_CUSTODIA_V2
```

Mantén el identificador del respaldo y el CMS en custodia administrativa. Arranca FAREGAS bajo la misma identidad operativa. Para el modo manual, después de recibir `FAREGAS_CUSTODIA_V2_INSTALADA`:

```powershell
if (Get-NetTCPConnection -State Listen | Where-Object LocalPort -eq 3001) { throw 'Puerto 3001 ocupado' }
$ps51 = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
Start-Process -FilePath $ps51 -WindowStyle Hidden -WorkingDirectory 'C:\FAREGAS\BACKEND' `
    -ArgumentList @('-NoProfile','-NonInteractive','-File','C:\FAREGAS\INSTALL\iniciar-faregas.ps1')
# Cuando vuelva a escuchar:
(Invoke-WebRequest -Uri 'http://127.0.0.1:3001/api/health' -UseBasicParsing -TimeoutSec 5).StatusCode
(Invoke-WebRequest -Uri 'http://127.0.0.1:3001/api/faregas/ping' -UseBasicParsing -TimeoutSec 5).StatusCode
```

## 3. Aceptación autorizada

1. Comprueba un login existente y la sesión que dejaste abierta. Verifica permisos y sede.
2. En una cuenta de prueba autorizada, cambia la contraseña desde Administración de usuarios. Comprueba que el cambio termina, la sesión anterior de esa cuenta se revoca, la contraseña anterior deja de funcionar y la nueva permite ingresar. Usa la interfaz y evita registrar el contenido del formulario.
3. Comprueba con `-Accion Estado` que la prueba agregó una custodia V2 y el resguardo histórico sigue válido. En la misma cuenta, si está autorizada para MFA, completa el alta y una reautenticación TOTP. Verifica rechazo de código incorrecto y repetido. Reserva los cambios de las dos cuentas históricas para aprobación individual.
4. Restablece la custodia histórica, cuando se apruebe, cambiando la contraseña de cada cuenta mediante el flujo administrativo habitual. No hace falta conocer la contraseña anterior. El login anterior queda invalidado solo para la cuenta intervenida. La copia V1 queda preservada en el resguardo; si aparece la clave original, tramita su validación y cualquier recuperación por separado. Evita usar el endpoint de revelación como prueba.

## Reversión

Para volver al código y perfil anteriores **antes de aceptar cambios con la nueva clave**, detén únicamente el Node con la comprobación anterior y ejecuta:

```powershell
.\Administrar-CustodiaV2.ps1 -Accion Revertir -CaPostgres $ca -NodeExe $node -Sha256Parche $sha `
    -SidAccesoPerfil $sid -IdRespaldo $id -Autorizacion AUTORIZO_REVERSION_FAREGAS_CUSTODIA
```

El script exige el inventario histórico intacto y verifica que el perfil activo corresponde al respaldado más las dos líneas nuevas. Conserva el resguardo en PostgreSQL y el CMS. Reinicia mediante el mismo lanzador. Si el nuevo runtime llegó a aceptar cambios de contraseña o MFA, conserva el código compatible y el CMS. Revertir a la versión anterior haría inaccesible la custodia V2 y podría bloquear MFA. En ese caso utiliza una corrección hacia adelante sin restaurar hashes ni sesiones históricos.

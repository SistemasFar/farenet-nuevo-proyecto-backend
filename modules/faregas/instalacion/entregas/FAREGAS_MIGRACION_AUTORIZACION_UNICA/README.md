# FAREGAS · Autorización de una importación en AWS

Este parche reutiliza el importador y el respaldo existentes. La comparación usa `faregas_app_user`. La aplicación conecta con `faregas_migracion_once`, usa los permisos existentes de `faregas_app_user` para comprobar y cargar datos, y llama una sola función de `fareserver` al final de la transacción. La función acepta la huella aprobada y toma los objetos y valores de una lista guardada por el propietario. Comprueba propietarios, claves primarias, OID, bloqueos, configuración, estado y máximo posterior de cada secuencia. La autorización se consume en el mismo commit de las filas y las secuencias. Una transacción revertida permite reintentar mientras la autorización siga vigente.

## 1. Verificar e instalar el parche en una copia

Transfiera esta carpeta completa a la EC2. En PowerShell, ajuste `$patch` a su ubicación y `$orig` a la carpeta extraída del importador de conciliación actual.

```powershell
$ErrorActionPreference = 'Stop'
$base = 'C:\FAREGAS\RESPALDO_MIGRACION'
$patch = Join-Path $base 'FAREGAS MIGRACION AUTORIZACION UNICA'
$orig = Join-Path $base 'FAREGAS_CONCILIACION_AWS_SECUENCIAS'
$imp = Join-Path $base 'FAREGAS_CONCILIACION_AWS_AUTORIZADA'
$node = 'C:\FAREGAS\runtime\node\node-v22.23.5-win-x64\node.exe'
if (Test-Path -LiteralPath $imp) { throw "Ya existe $imp" }
if (!(Test-Path -LiteralPath (Join-Path $orig 'scripts\importar_aws.cjs'))) {
    throw 'Indique en $orig la carpeta extraída del importador actual'
}
$hashes = @{}
foreach ($line in Get-Content -LiteralPath (Join-Path $patch 'SHA256SUMS.txt')) {
    $hash, $name = $line -split '  ', 2
    if ($hash -notmatch '^[a-f0-9]{64}$' -or !$name -or
        (Get-FileHash -LiteralPath (Join-Path $patch $name) -Algorithm SHA256).Hash -ne $hash) {
        throw "Huella inválida de $name"
    }
    if ($hashes.ContainsKey($name)) { throw "Entrada repetida de $name" }
    $hashes[$name] = $hash
}
$scripts = @('conciliacion.cjs','paquete.cjs','delegacion.cjs','delegacion_base.sql','preparar_delegacion.cjs')
Copy-Item -LiteralPath $orig -Destination $imp -Recurse
foreach ($script in $scripts) {
    $key = "scripts/$script"
    if (!$hashes.ContainsKey($key)) { throw "Falta la huella de $key" }
    $destino = Join-Path $imp $key
    Copy-Item -LiteralPath (Join-Path $patch $key) -Destination $destino -Force
    if ((Get-FileHash -LiteralPath $destino -Algorithm SHA256).Hash -ne $hashes[$key]) {
        throw "Copia inválida de $key"
    }
}
```

## 2. Generar y aprobar el plan de esta ejecución

Coordine con el DBA una ventana que pause los escritores de FAREGAS, incluya los workers y concilie tanto las transacciones abiertas como los IDs reservados fuera de PostgreSQL. Mantenga esa ventana hasta la comprobación posterior. Evite DDL concurrente sobre las tablas, las secuencias y los triggers de eventos. Las sesiones ajenas inactivas pueden seguir conectadas.

```powershell
$candidatos = @(Get-ChildItem -LiteralPath (Join-Path $base 'EXTRAIDO') -Filter manifest.json -File -Recurse |
    Where-Object { Test-Path -LiteralPath (Join-Path $_.DirectoryName 'SHA256SUMS.txt') })
if ($candidatos.Count -ne 1) { throw 'Identifique la carpeta única del respaldo original extraído' }
$respaldo = $candidatos[0].DirectoryName
$decisiones = Join-Path $base 'decisiones_conciliacion_aprobadas.json'
$rds = 'farenet-prod.chvtohq2xdrg.us-west-2.rds.amazonaws.com'
$argumentos = @('--aws', "--host-aprobado=$rds", "--paquete=$respaldo",
    '--excluir-usuarios=bruno,grace', "--decisiones=$decisiones", '--delegacion-secuencias')
# Si el plan anterior requería --conciliar-persona, use también esa misma opción.
$salida = & $node "$imp\scripts\comparar_aws.cjs" @argumentos
if ($LASTEXITCODE -ne 0) { throw 'Falló la comparación' }
$planFile = Join-Path $base ('plan_delegado_' + (Get-Date -Format 'yyyyMMdd_HHmmss') + '.json')
[IO.File]::WriteAllText($planFile, ($salida -join [Environment]::NewLine), [Text.UTF8Encoding]::new($false))
$plan = Get-Content -LiteralPath $planFile -Raw -Encoding UTF8 | ConvertFrom-Json
$plan.plan_sha256
$plan.ejecucion_secuencias
$plan.secuencias | Select-Object tabla,secuencia,accion,siguiente_antes,siguiente_seguro
$plan.bloqueos
$plan.resultado | Where-Object { $_.rechazados -or $_.bloqueos.Count }
```

El aprobador debe confirmar cero bloqueos, cero rechazos y la estrategia `DELEGACION_UNICA_TRANSACCIONAL` con propietario `fareserver`. Se requiere la huella nueva aun cuando el plan anterior tuviera cero bloqueos. Genere el SQL en un directorio con ACL restringida.

```powershell
$aprobado = Read-Host 'SHA-256 del nuevo plan autorizado'
$sql = Join-Path $base "autorizar_secuencias_$aprobado.sql"
& $node "$imp\scripts\preparar_delegacion.cjs" $planFile $aprobado $sql
if ($LASTEXITCODE -ne 0) { throw 'El SQL de autorización no se generó' }
```

## 3. Habilitar la autorización temporal con el DBA

El DBA usa su acceso autorizado a `inspeccion` y verifica que el nombre de rol y el esquema estén libres. Si existen restos de una autorización previa, revisa su estado antes de continuar. Estos comandos conceden la capacidad de asumir `faregas_app_user` solamente al nuevo rol temporal. La cuenta habitual conserva su configuración y sus privilegios.

```sql
CREATE ROLE faregas_migracion_once NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT faregas_app_user TO faregas_migracion_once WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
GRANT CONNECT ON DATABASE inspeccion TO faregas_migracion_once;
CREATE SCHEMA faregas_migracion_once AUTHORIZATION fareserver;
```

El DBA revisa la huella y la lista de secuencias dentro del SQL generado. En `psql` con TLS verificado y `ON_ERROR_STOP=1`, abra una sesión como `fareserver` o use `SET ROLE fareserver` en una sesión ya autorizada. Ejecute el archivo mediante `\i 'C:/FAREGAS/RESPALDO_MIGRACION/autorizar_secuencias_<huella>.sql'`. El archivo instala la autorización y la limita a **30 minutos**. Si el DBA utilizó `SET ROLE`, debe volver a su rol administrativo antes de habilitar el login.

En la sesión administrativa de `psql`, fije la contraseña temporal mediante `\password faregas_migracion_once`. Habilite el login con expiración finita usando el siguiente bloque. Entregue la contraseña por el canal habitual de secretos y restrinja el perfil nuevo a la cuenta que ejecutará la importación.

```sql
SELECT format('ALTER ROLE faregas_migracion_once LOGIN VALID UNTIL %L', clock_timestamp()+interval '30 minutes')
\gexec
```

Si el DBA no puede autorizar el SQL como `fareserver` o crear la membresía limitada, detenga el proceso. La ejecución requiere esa coordinación puntual, sin membresía en `fareserver` para el usuario temporal ni para el usuario habitual.

## 4. Aplicar una sola importación

Prepare `C:\FAREGAS\CONFIG\migracion_once.env` en una ubicación con ACL restringida. Debe contener `DB_HOST`, `DB_PORT`, `DB_NAME=inspeccion`, `DB_USER=faregas_migracion_once` y `DB_PASSWORD` temporal. Use el mismo host y CA aprobados. Conserve el perfil habitual de la aplicación. Prepare un directorio vacío con ACL restringida para el respaldo previo.

```powershell
$envOnce = 'C:\FAREGAS\CONFIG\migracion_once.env'
$previo = Join-Path $base 'PREVIO_APLICACION_DELEGADA'
if ($aprobado -cne $plan.plan_sha256 -or $plan.bloqueos.Count -or
    @($plan.resultado | Where-Object { $_.rechazados -or $_.bloqueos.Count }).Count) {
    throw 'La huella, los bloqueos o los rechazos impiden aplicar'
}
if (!(Test-Path -LiteralPath $previo -PathType Container) -or @(Get-ChildItem -LiteralPath $previo -Force).Count) {
    throw 'Prepare el directorio vacío y protegido del respaldo previo'
}
& $node "$imp\scripts\importar_aws.cjs" @argumentos --aplicar "--env=$envOnce" "--aprobar-plan=$aprobado" "--respaldo=$previo" --ventana-secuencias
if ($LASTEXITCODE -ne 0) { throw 'La aplicación se detuvo. El DBA debe verificar el estado antes de reintentar.' }
```

Si cae la conexión al confirmar, el DBA debe consultar el estado antes de reintentar. Una fecha en `consumida` significa que la transacción se confirmó. Si aparece un cambio de estado de secuencias, obtenga y apruebe un plan nuevo. Conserve las copias previas generadas y use un directorio vacío para el siguiente intento.

## 5. Cerrar la autorización

Como propietario, compruebe el resultado y conserve el dato de auditoría. Después, el DBA deshabilita el login y verifica que no queden sesiones antes de retirar los objetos exclusivos de este procedimiento.

```sql
-- Como fareserver.
SELECT huella, vence, consumida FROM faregas_migracion_once.autorizacion;

-- Como DBA.
ALTER ROLE faregas_migracion_once NOLOGIN;
SELECT pid, state FROM pg_stat_activity WHERE usename='faregas_migracion_once';
```

Cuando esa consulta devuelva cero sesiones, retire exclusivamente los objetos temporales.

```sql
-- Como fareserver.
DROP FUNCTION faregas_migracion_once.aplicar_secuencias(text);
DROP TABLE faregas_migracion_once.autorizacion;
DROP SCHEMA faregas_migracion_once;

-- Como DBA.
REVOKE CONNECT ON DATABASE inspeccion FROM faregas_migracion_once;
REVOKE faregas_app_user FROM faregas_migracion_once;
DROP ROLE faregas_migracion_once;
```

Retire el perfil temporal del canal de secretos. Antes de reactivar los escritores, revise las filas insertadas y actualizadas frente al resultado aprobado. Para una comparación posterior use la cuenta habitual y omita el archivo anterior de decisiones, cuyos valores pueden haber cambiado tras la importación.

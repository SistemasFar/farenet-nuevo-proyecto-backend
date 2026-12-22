# FAREGAS · Importación delegada con renovación auditada

Este paquete contiene el importador, el preparador de la autorización y la prueba de integración. Usa el respaldo original. La comprobación de identidad valida la conexión TLS como `faregas_migracion_once`; después de `SET LOCAL ROLE` valida el mismo backend de PostgreSQL, la identidad de sesión y el rol efectivo `faregas_app_user`. El rol propietario interviene únicamente mediante la función autorizada para las secuencias del plan.

## 1. Verificar la entrega y confirmar el plan

Transfiera el ZIP a `C:\FAREGAS\RESPALDO_MIGRACION`. En PowerShell de EC2 ejecute el siguiente bloque. Use el directorio protegido donde están el respaldo extraído, el archivo de decisiones y las copias previas. Ajuste la ruta de Node si corresponde.

```powershell
$ErrorActionPreference = 'Stop'
$base = 'C:\FAREGAS\RESPALDO_MIGRACION'
$imp = Join-Path $base 'FAREGAS_IMPORTADOR_DEFINITIVO_AWS'
$node = 'C:\FAREGAS\runtime\node\node-v22.23.5-win-x64\node.exe'
if (Test-Path -LiteralPath $imp) { throw "Ya existe $imp" }
Expand-Archive -LiteralPath (Join-Path $base 'FAREGAS_IMPORTADOR_DEFINITIVO_AWS.zip') -DestinationPath $imp
foreach ($line in Get-Content -LiteralPath (Join-Path $imp 'SHA256SUMS.txt')) {
    $hash, $name = $line -split '  ', 2
    if ($hash -notmatch '^[a-f0-9]{64}$' -or !$name -or
        (Get-FileHash -LiteralPath (Join-Path $imp $name) -Algorithm SHA256).Hash -ne $hash) {
        throw "Huella inválida de $name"
    }
}
$roots = @(Get-ChildItem -LiteralPath (Join-Path $base 'EXTRAIDO') -Filter manifest.json -File -Recurse |
    Where-Object { Test-Path -LiteralPath (Join-Path $_.DirectoryName 'SHA256SUMS.txt') })
if ($roots.Count -ne 1) { throw 'Identifique la carpeta única del respaldo original extraído' }
$respaldo = $roots[0].DirectoryName
$decisiones = Join-Path $base 'decisiones_conciliacion_aprobadas.json'
$rds = 'farenet-prod.chvtohq2xdrg.us-west-2.rds.amazonaws.com'
$aprobado = '79e308d418964fb2e213c99a76c54078d824670f4f1cb07b2303022044429fcf'
$previa = $aprobado
$comun = @('--aws', '--delegacion-secuencias', "--host-aprobado=$rds")
$datos = @("--paquete=$respaldo", '--excluir-usuarios=bruno,grace', "--decisiones=$decisiones")
# Si la comparación aprobada usó --conciliar-persona, agréguelo aquí también.
$out = & $node "$imp\scripts\comparar_aws.cjs" @comun @datos
if ($LASTEXITCODE -ne 0) { throw 'Falló la comparación de solo lectura' }
$plan = ($out -join [Environment]::NewLine) | ConvertFrom-Json
if ($plan.bloqueos.Count -or @($plan.resultado | Where-Object { $_.rechazados -or $_.bloqueos.Count }).Count) {
    throw 'La comparación tiene bloqueos o rechazos'
}
if ($plan.plan_sha256 -cne $aprobado) {
    throw "Cambió el plan. Requiere revisión y nueva aprobación: $($plan.plan_sha256)"
}
$stamp = [DateTime]::UtcNow.ToString('yyyyMMdd_HHmmssfff')
$planFile = Join-Path $base "plan_delegado_$stamp.json"
[IO.File]::WriteAllText($planFile, ($out -join [Environment]::NewLine), [Text.UTF8Encoding]::new($false))
$sql = Join-Path $base "autorizar_intento_$stamp.sql"
$generated = & $node "$imp\scripts\preparar_delegacion.cjs" $planFile $aprobado $sql $previa
if ($LASTEXITCODE -ne 0) { throw 'Falló la generación de la autorización' }
$autorizacion = ($generated -join [Environment]::NewLine) | ConvertFrom-Json
if ((Get-FileHash -LiteralPath $sql -Algorithm SHA256).Hash -ne $autorizacion.sql_sha256) { throw 'Huella SQL inválida' }
$autorizacion
$sql
```

Si cambia la huella, conserve la huella del registro vencido en `$previa` y solo actualice `$aprobado` después de obtener la autorización explícita del nuevo plan. Mantenga detenidos los escritores de FAREGAS y concilie transacciones o IDs reservados en otros procesos hasta terminar.

## 2. Renovar con el DBA

En `psql` conectado a `inspeccion` con TLS verificado y `ON_ERROR_STOP=1`, el DBA comprueba que el rol temporal sigue en `NOLOGIN` y que su sesión anterior ya terminó. Cualquier registro consumido requiere verificar el resultado anterior antes de continuar.

```sql
SELECT rolcanlogin, rolvaliduntil FROM pg_roles WHERE rolname='faregas_migracion_once';
SELECT pid, state FROM pg_stat_activity WHERE usename='faregas_migracion_once';
SET ROLE fareserver;
SELECT huella, vence, consumida FROM faregas_migracion_once.autorizacion;
SELECT to_regclass('faregas_migracion_once.autorizacion_v2') AS auditoria_v2;
```

El DBA confirma que la huella previa consta como vencida y sin consumir. Si `auditoria_v2` existe, revisa todos sus registros antes de emitir otro intento. Con el rol efectivo `fareserver`, ejecuta mediante `\i` la ruta de `$sql` que imprimió PowerShell. El SQL vuelve a verificar el estado bajo bloqueo, conserva el historial anterior y registra un intento distinto, válido durante 30 minutos. Si el SQL se detiene, se deja el rol temporal en `NOLOGIN`.

Para habilitar el login, sustituya `UUID_DEL_INTENTO` por el identificador que imprimió el preparador. Como `fareserver`, lea la expiración del intento y después vuelva al rol administrativo. Rote la contraseña temporal con `\password` y registre el secreto únicamente en el perfil protegido `C:\FAREGAS\CONFIG\migracion_once.env`. Ese perfil debe declarar `DB_USER=faregas_migracion_once` y la misma base, host y puerto aprobados.

```sql
SELECT vence::text AS vence
FROM faregas_migracion_once.autorizacion_v2
WHERE intento='UUID_DEL_INTENTO' AND consumida IS NULL AND vence>clock_timestamp()
\gset
RESET ROLE;
\password faregas_migracion_once
ALTER ROLE faregas_migracion_once LOGIN VALID UNTIL :'vence';
```

La única membresía admitida por el importador es la del rol de datos, con capacidad de `SET ROLE`, sin herencia ni opción administrativa. Si el diagnóstico indica un problema ahí, el DBA revisa las membresías antes de continuar. Nunca se concede membresía en `fareserver`.

## 3. Prevalidar y aplicar una vez

```powershell
$envOnce = 'C:\FAREGAS\CONFIG\migracion_once.env'
$intentoArgs = @("--env=$envOnce", "--aprobar-plan=$aprobado", "--intento=$($autorizacion.intento)")
& $node "$imp\scripts\importar_aws.cjs" @comun @intentoArgs --prevalidar-delegacion
if ($LASTEXITCODE -ne 0) { throw 'Prevalidación detenida. Revise el detalle indicado.' }
$previo = Join-Path $base 'PREVIO_APLICACION_DEFINITIVA'
if (!(Test-Path -LiteralPath $previo -PathType Container) -or @(Get-ChildItem -LiteralPath $previo -Force).Count) {
    throw 'Prepare el directorio vacío del respaldo previo con ACL restringida'
}
& $node "$imp\scripts\importar_aws.cjs" @comun @datos @intentoArgs --aplicar --ventana-secuencias "--respaldo=$previo"
if ($LASTEXITCODE -ne 0) { throw 'Aplicación detenida. El DBA debe comprobar consumida antes de reintentar.' }
```

La prevalidación prueba ambas identidades y la autorización con un rollback y sin cargar el respaldo ni bloquear tablas de negocio. El diagnóstico identifica, por ejemplo, `LOGIN_TLS:TLS`, `DESPUES_DE_SET_ROLE:CURRENT_USER` o `ANTES_DE_SET_ROLE:VIGENCIA_FINITA`. En una falla de conexión, `28P01` indica que PostgreSQL rechazó la autenticación. Compruebe el perfil temporal y las vigencias con el DBA. Si la conexión se interrumpe al hacer commit, consulte `consumida` antes de iniciar cualquier otro intento.

## 4. Verificar usuarios y cerrar

El resultado debe indicar `modo=aplicado` y la huella autorizada. Coteje las filas de `fg_usuario` insertadas y conservadas con `exclusiones.usuarios_candidatos` del plan. Verifique con la cuenta habitual, en una transacción de solo lectura, que el titular previsto y las cuentas activas correspondan al plan aprobado. Interprete el conteo total del destino junto con las cuentas que ya existían.

```sql
BEGIN READ ONLY;
SELECT count(*) FILTER (WHERE estado IS TRUE) AS activos,
       count(*) FILTER (WHERE estado IS TRUE AND lower(btrim(username))='gibarra') AS gibarra_activa,
       count(*) FILTER (WHERE lower(btrim(username)) IN ('bruno','grace')) AS excluidos_presentes
FROM public.fg_usuario;
ROLLBACK;
```

Conserve como propietario el registro de `intento, huella, huella_previa, emitida, vence, consumida` de `faregas_migracion_once.autorizacion_v2`. Una fecha en `consumida` solo persiste con el commit. El DBA cierra el acceso temporal y verifica que no queden sesiones. Como `fareserver`, retire los permisos de ejecución y uso de esquema del rol temporal. Conserve ambas tablas de auditoría.

```sql
-- Como DBA.
ALTER ROLE faregas_migracion_once NOLOGIN PASSWORD NULL;
SELECT pid,state FROM pg_stat_activity WHERE usename='faregas_migracion_once';

-- Una vez cerradas las sesiones, como fareserver.
REVOKE EXECUTE ON FUNCTION faregas_migracion_once.aplicar_secuencias(text,uuid),
    faregas_migracion_once.estado_autorizacion(text,uuid) FROM faregas_migracion_once;
REVOKE USAGE ON SCHEMA faregas_migracion_once FROM faregas_migracion_once;

-- Como DBA, retire solo las concesiones de esta cuenta temporal.
REVOKE faregas_app_user FROM faregas_migracion_once;
REVOKE CONNECT ON DATABASE inspeccion FROM faregas_migracion_once;
```

Retire del canal de secretos el perfil temporal y compruebe el resultado antes de reactivar los escritores.

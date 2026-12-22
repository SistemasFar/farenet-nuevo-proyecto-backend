# FAREGAS · Corrección final del importador AWS

Este paquete corrige `VENTANA_NO_EXCLUSIVA_PARA_SECUENCIAS`. Contiene los dos scripts probados con PostgreSQL 17.12. La corrección bloquea las secuencias técnicas afectadas, comprueba su estado antes de avanzar y aplica `RESTART WITH` en la misma transacción que los datos. El respaldo integral, los correlativos comerciales y los certificados históricos se conservan.

## 1. Transferir y verificar el paquete

Transfiera únicamente `FAREGAS_CORRECCION_FINAL_AWS.zip` a `C:\FAREGAS\RESPALDO_MIGRACION` en la EC2. Ejecute estos pasos en PowerShell de la EC2.

```powershell
$ErrorActionPreference = 'Stop'
$base  = 'C:\FAREGAS\RESPALDO_MIGRACION'
$zip   = Join-Path $base 'FAREGAS_CORRECCION_FINAL_AWS.zip'
$patch = Join-Path $base 'PARCHE_SECUENCIAS_VERIFICADO'
$node  = 'C:\FAREGAS\runtime\node\node-v22.23.5-win-x64\node.exe'

if (Test-Path -LiteralPath $patch) { throw "Ya existe $patch" }
Expand-Archive -LiteralPath $zip -DestinationPath $patch

$names = @('conciliacion.cjs', 'paquete.cjs', 'README.md')
$hashes = @{}
foreach ($line in Get-Content -LiteralPath (Join-Path $patch 'SHA256SUMS.txt')) {
    if ($line -notmatch '^([a-f0-9]{64})  (conciliacion\.cjs|paquete\.cjs|README\.md)$') {
        throw 'Formato inválido en SHA256SUMS.txt'
    }
    $hash, $name = $Matches[1], $Matches[2]
    if ($hashes.ContainsKey($name)) { throw "Huella repetida de $name" }
    $hashes[$name] = $hash
}
foreach ($name in $names) {
    $file = Join-Path $patch $name
    if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $hashes[$name]) {
        throw "Huella inválida de $name"
    }
}
```

## 2. Instalar sobre una copia del importador existente

`$original` debe apuntar a la carpeta extraída del importador de conciliación, donde `scripts\importar_aws.cjs` existe. Mantenga los dos scripts corregidos en la misma copia. El manifiesto SHA-256 de este parche verifica los archivos de transferencia.

```powershell
$original = Join-Path $base 'FAREGAS_CONCILIACION_AWS'
$imp = Join-Path $base 'FAREGAS_CONCILIACION_AWS_SECUENCIAS'
if (!(Test-Path -LiteralPath (Join-Path $original 'scripts\importar_aws.cjs'))) {
    throw 'Indique la carpeta raíz del importador extraído en $original'
}
if (Test-Path -LiteralPath $imp) { throw "Ya existe $imp" }

$old = @{
    'conciliacion.cjs' = 'e5eb7ff63b45c73f3b2fc25f81ef8d0b26b02a66ccd1dc43479e1e0fe014dc33'
    'paquete.cjs' = '5ef918aec960b284e3d2f5db3dfc2cddf5cbdd2d600cf799ac3fc1654ef20075'
}
foreach ($name in $old.Keys) {
    $file = Join-Path $original "scripts\$name"
    $hash = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash
    if ($hash -ne $old[$name] -and $hash -ne $hashes[$name]) {
        throw "Versión base de $name desconocida"
    }
}
Copy-Item -LiteralPath $original -Destination $imp -Recurse -ErrorAction Stop
foreach ($name in $old.Keys) {
    $file = Join-Path $imp "scripts\$name"
    Copy-Item -LiteralPath (Join-Path $patch $name) -Destination $file -ErrorAction Stop
    if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $hashes[$name]) {
        throw "La copia de $name difiere del parche"
    }
    & $node --check $file
    if ($LASTEXITCODE -ne 0) { throw "Falló la sintaxis de $name" }
}
```

## 3. Obtener un plan nuevo en solo lectura

Use el respaldo integral original ya extraído y el archivo de decisiones aprobado. El importador utiliza el perfil y la CA existentes bajo `C:\FAREGAS\CONFIG`. Ajuste `$node` si el ejecutable está en otra ruta.

```powershell
$candidatos = @(Get-ChildItem -LiteralPath (Join-Path $base 'EXTRAIDO') -Filter manifest.json -File -Recurse |
    Where-Object { Test-Path -LiteralPath (Join-Path $_.DirectoryName 'SHA256SUMS.txt') })
if ($candidatos.Count -ne 1) { throw 'Identifique la carpeta única del respaldo original' }
$respaldo = $candidatos[0].DirectoryName
$decisiones = Join-Path $base 'decisiones_conciliacion_aprobadas.json'
if (!(Test-Path -LiteralPath $decisiones)) { throw 'Ubique el archivo de decisiones aprobado' }
$rds = 'farenet-prod.chvtohq2xdrg.us-west-2.rds.amazonaws.com'

$argumentos = @('--aws', "--host-aprobado=$rds", "--paquete=$respaldo",
    '--excluir-usuarios=bruno,grace', "--decisiones=$decisiones")
# Si ya se autorizó la conciliación de persona, agregue '--conciliar-persona'.
# Si el DBA confirma un propietario distinto ya accesible por SET ROLE:
# $argumentos += '--rol-secuencias=nombre_confirmado_por_dba'

$json = & $node "$imp\scripts\comparar_aws.cjs" @argumentos
if ($LASTEXITCODE -ne 0) { throw 'Falló la comparación de solo lectura' }
$plan = ($json -join [Environment]::NewLine) | ConvertFrom-Json
$plan.plan_sha256
$plan.ejecucion_secuencias
$plan.bloqueos
$plan.resultado | Where-Object { $_.rechazados -or $_.bloqueos.Count }
```

Antes de obtener la huella definitiva, coordine una ventana para detener los escritores de FAREGAS que usan las tablas y secuencias candidatas. Termine o concilie sus transacciones y los identificadores reservados para usar más tarde. Evite cambios DDL durante la ventana. Las sesiones ajenas inactivas pueden seguir conectadas.

Si aparece `ROL_PROPIETARIO_DE_SECUENCIAS_REQUERIDO`, use el rol propietario confirmado por el DBA solamente si la cuenta del importador ya puede asumirlo con `SET ROLE`. Si falta ese acceso, si hay propietarios distintos o si aparece otro bloqueo, detenga la ejecución y solicite revisión. La huella debe calcularse con los mismos argumentos que se usarán para la aplicación.

## 4. Ejecutar únicamente con autorización

Prepare un directorio vacío con ACL restringida para el respaldo previo. Ejecute el bloque siguiente después de recibir la autorización explícita de la **nueva** huella, con las mismas variables de la comparación.

```powershell
if ($plan.bloqueos.Count -or @($plan.resultado | Where-Object { $_.rechazados -or $_.bloqueos.Count }).Count) {
    throw 'El plan contiene bloqueos o rechazos'
}
$aprobado = Read-Host 'Huella SHA-256 del plan autorizado'
if ($aprobado -cne $plan.plan_sha256 -or $aprobado -cnotmatch '^[a-f0-9]{64}$') {
    throw 'La huella autorizada difiere del resultado de solo lectura'
}
$previo = Join-Path $base 'PREVIO_APLICACION'
if (!(Test-Path -LiteralPath $previo -PathType Container) -or @(Get-ChildItem -LiteralPath $previo -Force).Count) {
    throw 'Prepare el directorio vacío y protegido del respaldo previo'
}
& $node "$imp\scripts\importar_aws.cjs" @argumentos --aplicar "--aprobar-plan=$aprobado" "--respaldo=$previo" --ventana-secuencias
if ($LASTEXITCODE -ne 0) { throw 'La importación se detuvo. Revise el código y vuelva a comparar.' }
```

Revise los conteos del resultado antes de reactivar los escritores. Si debe reintentar tras un conflicto de secuencias, repita la comparación, obtenga una aprobación nueva y use un directorio de respaldo previo vacío. Para comparar después de aplicar, omita el archivo anterior de decisiones y coteje las diferencias restantes con los valores aprobados para conservar en AWS.

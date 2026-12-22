[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Verificar','Instalar','Revertir')][string]$Accion,
    [ValidateSet('Ojo','Propia','Ambos')][string]$Alcance = 'Ambos',
    [string]$IdRespaldo,
    [string]$Autorizacion
)
$ErrorActionPreference = 'Stop'
$raiz = 'C:\FAREGAS'
$manifiesto = Join-Path $PSScriptRoot 'INTEGRIDAD.json'
function Sha([string]$ruta) { (Get-FileHash -LiteralPath $ruta -Algorithm SHA256).Hash }
if ((Sha $manifiesto) -ne '011D245DDA5F65CE248272CE8AD1F9BC0637AE72C12AE908F01A5247C44EB064') { throw 'INTEGRIDAD_INCOMPATIBLE' }
$integridad = Get-Content -LiteralPath $manifiesto -Raw | ConvertFrom-Json
if ($Accion -ne 'Verificar') {
    if ($Autorizacion -cne 'AUTORIZO_DIFERENCIAL_CONTRASENAS_FAREGAS') { throw 'AUTORIZACION_REQUERIDA' }
    if ($IdRespaldo -notmatch '^[a-f0-9]{32}$') { throw 'ID_RESPALDO_INVALIDO' }
    if (Get-NetTCPConnection -ErrorAction Stop | Where-Object { $_.LocalPort -eq 3001 -and $_.State -eq 'Listen' }) {
        throw 'FAREGAS_SIGUE_ACTIVO_EN_3001'
    }
}
$carpetaRespaldo = Join-Path $raiz "BACKUP/contrasenas-$IdRespaldo"
if ($Accion -eq 'Instalar' -and (Test-Path -LiteralPath $carpetaRespaldo)) { throw 'RESPALDO_YA_EXISTE' }
if ($Alcance -in 'Ojo','Ambos' -and $Accion -ne 'Revertir') {
    foreach ($control in $integridad.controlesOjo) {
        $ruta = Join-Path $raiz $control.destino
        if ((Sha $ruta) -notin $control.bases) { throw "CONTROL_OJO_NO_VERIFICADO: $ruta" }
    }
}

$plan = foreach ($cambio in $integridad.cambios | Where-Object { $Alcance -eq 'Ambos' -or $_.grupo -eq $Alcance }) {
    $destino = Join-Path $raiz $cambio.destino
    $actual = Sha $destino
    $copia = Join-Path $carpetaRespaldo $cambio.destino
    if ($cambio.destino -like 'FRONTEND/*' -and ((Test-Path -LiteralPath "$destino.br") -or (Test-Path -LiteralPath "$destino.gz"))) {
        throw "ASSET_PRECOMPRIMIDO_REQUIERE_REVISION: $destino"
    }
    $firmas = if ($Accion -eq 'Revertir') { Sha $copia } else { $actual }
    $v = @($cambio.variantes | Where-Object { $firmas -in $_.bases })
    if ($Accion -eq 'Verificar' -and $v.Count -eq 0 -and $actual -in $cambio.variantes.sha256) {
        [pscustomobject]@{ estado = 'DIFERENCIAL_EN_DISCO'; destino = $destino; sha256 = $actual }
        continue
    }
    if ($v.Count -ne 1) { throw "BASE_INCOMPATIBLE: $destino ($actual)" }
    $entrega = Join-Path $PSScriptRoot $v[0].archivo
    if ((Sha $entrega) -ne $v[0].sha256) { throw "ARCHIVO_PAQUETE_INCOMPATIBLE: $entrega" }
    if ($Accion -eq 'Revertir' -and $actual -ne $v[0].sha256) { throw "INSTALADO_CAMBIO: $destino" }
    [pscustomobject]@{ estado = 'BASE_VERIFICADA'; destino = $destino; sha256 = $actual;
        anterior = $firmas; nuevo = $v[0].sha256; respaldo = $copia; entrega = $entrega }
}
if ($Accion -eq 'Verificar') { $plan | Select-Object estado, destino, sha256; return }

if ($Accion -eq 'Instalar') {
    foreach ($item in $plan) {
        $null = New-Item -ItemType Directory -Path (Split-Path $item.respaldo) -Force
        [IO.File]::Copy($item.destino, $item.respaldo, $false)
        if ((Sha $item.respaldo) -ne $item.anterior) { throw "RESPALDO_NO_VERIFICADO: $($item.destino)" }
    }
}

function Publicar([string]$origen,[string]$destino,[string]$antes,[string]$despues) {
    if ((Sha $destino) -ne $antes) { throw "DESTINO_CAMBIO: $destino" }
    $temporal = Join-Path (Split-Path $destino) ('faregas-cred-' + [guid]::NewGuid().ToString('N') + '.tmp')
    try {
        [IO.File]::Copy($origen, $temporal, $false)
        if ((Sha $temporal) -ne $despues) { throw "COPIA_INCOMPATIBLE: $origen" }
        [IO.File]::Replace($temporal, $destino, [System.Management.Automation.Language.NullString]::Value)
        if ((Sha $destino) -ne $despues) { throw "PUBLICACION_INCOMPATIBLE: $destino" }
    } finally {
        if (Test-Path -LiteralPath $temporal) { Remove-Item -LiteralPath $temporal }
    }
}

$aplicados = @()
try {
    foreach ($item in $plan) {
        $aplicados += $item
        if ($Accion -eq 'Instalar') { Publicar $item.entrega $item.destino $item.anterior $item.nuevo }
        else { Publicar $item.respaldo $item.destino $item.nuevo $item.anterior }
    }
} catch {
    foreach ($item in $aplicados) {
        $presente = Sha $item.destino
        if ($Accion -eq 'Instalar' -and $presente -eq $item.nuevo) {
            Publicar $item.respaldo $item.destino $item.nuevo $item.anterior
        } elseif ($Accion -eq 'Revertir' -and $presente -eq $item.anterior) {
            Publicar $item.entrega $item.destino $item.anterior $item.nuevo
        }
    }
    throw
}
[pscustomobject]@{ resultado = 'COMPLETADO'; accion = $Accion; alcance = $Alcance; idRespaldo = $IdRespaldo }

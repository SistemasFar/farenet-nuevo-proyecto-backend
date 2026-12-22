[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Verificar','Instalar','Revertir')][string]$Accion,
    [string]$IdRespaldo,
    [string]$Autorizacion
)
$ErrorActionPreference = 'Stop'
$assets = 'C:\FAREGAS\FRONTEND\assets'
$backend = 'C:\FAREGAS\BACKEND'
$nombre = 'UsuariosView-DBESOZPi.js'
$destino = Join-Path $assets $nombre
$parche = Join-Path $PSScriptRoot $nombre
$base = '420120BBC131CCB39C6E2E4A0E5CBE9D0CF9422A9F534E4EF5290F50A25C4659'
$nueva = '8426DAE8AA527DE12D87145DFA8E2840F80C83FF83CBA7E88F33D58157251AC6'
$api = 'faregas-usuarios.api-K1BY2KRd.js'
$shaApi = 'EAD993D726D24F2FC35945AA28597F896E3AE0CE39F3BD440047DEA5C3880887'
$controles = [ordered]@{
    'modules/faregas/services/faregas-credencial-custodia.service.js' = '22C95CA9B50DCEE8397BAD5925CF095B45300DE3E86583044E1DC3D5F2C0E578'
    'modules/faregas/controllers/faregas-usuarios.controller.js' = '59831229F32A411425F71DF514DC9E16EB0F768173ACAADFDA9DFAE8D94BC260'
    'modules/faregas/routes/faregas-usuarios.routes.js' = '06EF2D36C184AA7D847CA8FA685BCDF00A7AAF5D26075265D72F82E75F31C6D6'
    'modules/faregas/services/faregas-auditoria.service.js' = '511FBD59FC988B1A75EA6ED33F9C23B2C5D5C50FDD75220E4408B8F6800EBF92'
    'modules/faregas/services/faregas-credenciales-inventario.service.js' = '6AE25077560B34E25563D0CFB00547D60059E0A6519B10FA014721D368DCD95A'
}
function Huella([string]$ruta) { (Get-FileHash -LiteralPath $ruta -Algorithm SHA256).Hash }
function Assert-Archivo([string]$ruta,[string]$esperada) {
    if ((Huella $ruta) -ne $esperada) { throw "SHA256_INESPERADO: $ruta" }
}
Assert-Archivo $parche $nueva
Assert-Archivo (Join-Path $assets $api) $shaApi
$actual = Huella $destino
if ($actual -notin $base,$nueva) { throw "BUNDLE_ACTIVO_INCOMPATIBLE: $actual" }
$estado = if ($actual -eq $base) {'BASE_VERIFICADA'} else {'OJO_V2_EN_DISCO'}
foreach ($extension in '.br','.gz') {
    if (Test-Path -LiteralPath "$destino$extension") { throw "ASSET_PRECOMPRIMIDO_REQUIERE_REVISION: $destino$extension" }
}
if ($Accion -eq 'Verificar') {
    [pscustomobject]@{ estado = $estado; bundle = $nombre; sha256 = $actual }
    return
}
if ($Autorizacion -cne 'AUTORIZO_BUNDLE_OJO_FAREGAS') { throw 'AUTORIZACION_REQUERIDA' }
if ($IdRespaldo -notmatch '^[a-f0-9]{32}$') { throw 'ID_RESPALDO_INVALIDO' }
if (Get-NetTCPConnection -ErrorAction Stop | Where-Object { $_.LocalPort -eq 3001 -and $_.State -eq 'Listen' }) {
    throw 'FAREGAS_SIGUE_ACTIVO_EN_3001'
}
$respaldo = "C:\FAREGAS\BACKUP\ojo-$IdRespaldo-$nombre"
if ($Accion -eq 'Instalar') {
    foreach ($archivo in $controles.Keys) { Assert-Archivo (Join-Path $backend $archivo) $controles[$archivo] }
    Assert-Archivo $destino $base
    if ([IO.File]::Exists($respaldo)) { throw 'RESPALDO_YA_EXISTE' }
    [IO.File]::Copy($destino, $respaldo, $false)
    Assert-Archivo $respaldo $base
    $origen, $esperada, $aPublicar = $parche, $base, $nueva
} else {
    Assert-Archivo $destino $nueva
    Assert-Archivo $respaldo $base
    $origen, $esperada, $aPublicar = $respaldo, $nueva, $base
}
$temporal = Join-Path $assets ("usuarios-custodia-" + [guid]::NewGuid().ToString('N') + '.tmp')
try {
    [IO.File]::Copy($origen, $temporal, $false)
    Assert-Archivo $temporal $aPublicar
    Assert-Archivo $destino $esperada
    [IO.File]::Replace($temporal, $destino, [System.Management.Automation.Language.NullString]::Value)
    Assert-Archivo $destino $aPublicar
} finally {
    if (Test-Path -LiteralPath $temporal) { Remove-Item -LiteralPath $temporal }
}
[pscustomobject]@{ accion = $Accion; bundle = $nombre; sha256 = $aPublicar; respaldo = $respaldo }

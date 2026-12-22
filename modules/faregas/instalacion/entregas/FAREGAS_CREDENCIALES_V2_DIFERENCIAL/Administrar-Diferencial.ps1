[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Verificar','Instalar','Revertir')][string]$Accion,
    [Parameter(Mandatory)][ValidatePattern('^[A-Fa-f0-9]{64}$')][string]$Sha256Manifiesto,
    [string]$IdRespaldo,
    [string]$Autorizacion
)
$ErrorActionPreference = 'Stop'
$backend = 'C:\FAREGAS\BACKEND'
$manifest = Join-Path $PSScriptRoot 'SHA256SUMS.txt'
function Huella($ruta) { (Get-FileHash -LiteralPath $ruta -Algorithm SHA256).Hash }
function Exigir-Huella($ruta, $esperada) {
    if ((Huella $ruta) -ne $esperada) { throw "SHA-256 inesperado en $ruta" }
}
Exigir-Huella $manifest $Sha256Manifiesto
$pines = @{}
Get-Content -LiteralPath $manifest | ForEach-Object {
    if ($_ -notmatch '^([A-Fa-f0-9]{64})  ([A-Za-z0-9_/-]+[A-Za-z0-9_.-]+)$') { throw 'Manifiesto invalido.' }
    $sha, $nombre = $Matches[1], $Matches[2]
    if ($pines.ContainsKey($nombre)) { throw 'Nombre repetido en manifiesto.' }
    Exigir-Huella (Join-Path $PSScriptRoot $nombre) $sha
    $pines[$nombre] = $sha
}
$base = [ordered]@{
    'modules/faregas/controllers/faregas-usuarios.controller.js' = '6BAC808574951EDA3F831BBB60522213934EDE2D37B8DBB8C863B7DFB7F73B60'
    'modules/faregas/routes/faregas-usuarios.routes.js' = 'D158CC4E426D8A3F45D8C5B4C63AFE89F4608972F878FD900D24500D05A2A631'
    'modules/faregas/services/faregas-auditoria.service.js' = 'D2E65DCE6D6D3CE5E09FC2BFDD6A595AEA61E04C30BACC83D2B9A950076EBB82'
    'modules/faregas/services/faregas-credenciales-inventario.service.js' = 'F3611C081292442ED481B4217B257956C728F2924A98691D00D3E7C995953DB6'
}
foreach ($archivo in $base.Keys) {
    $esperada = $pines["backend/$archivo"]
    if (!$esperada) { throw "Falta $archivo en el manifiesto." }
    $actual = Huella (Join-Path $backend $archivo)
    $estado = if ($actual -eq $base[$archivo]) { 'BASE_CONOCIDA' }
        elseif ($actual -eq $esperada) { 'DIFERENCIAL_INSTALADO' } else { 'DESCONOCIDA' }
    [pscustomobject]@{ archivo = $archivo; estado = $estado; sha256 = $actual }
    if (($Accion -eq 'Instalar' -and $estado -ne 'BASE_CONOCIDA') -or
        ($Accion -eq 'Revertir' -and $estado -ne 'DIFERENCIAL_INSTALADO')) {
        throw "Estado incompatible para $Accion en $archivo"
    }
}
if ($Accion -eq 'Verificar') {
    $frontend = 'C:\FAREGAS\FRONTEND'
    $archivosFrontend = @(Get-Item -LiteralPath (Join-Path $frontend 'index.html') -ErrorAction SilentlyContinue) +
        @(Get-ChildItem -LiteralPath (Join-Path $frontend 'assets') -Filter 'UsuariosView-*.js' -File -ErrorAction SilentlyContinue)
    foreach ($archivo in $archivosFrontend) {
        [pscustomobject]@{ archivo = $archivo.Name; estado = 'ACTIVO_VERIFICAR_FUENTE'; sha256 = (Huella $archivo.FullName) }
    }
    return
}
if ($Autorizacion -cne 'AUTORIZO_DIFERENCIAL_CREDENCIALES_FAREGAS') { throw 'Falta autorizacion.' }
if ($IdRespaldo -notmatch '^[a-f0-9]{32}$') { throw 'Indica el identificador de respaldo de 32 caracteres hexadecimales.' }
if (Get-NetTCPConnection -ErrorAction Stop | Where-Object { $_.LocalPort -eq 3001 -and $_.State -eq 'Listen' }) {
    throw 'FAREGAS sigue escuchando en el puerto 3001.'
}
$respaldo = Join-Path 'C:\FAREGAS\BACKUP' "credenciales-diferencial-$IdRespaldo"
if ($Accion -eq 'Instalar') {
    Exigir-Huella (Join-Path $backend 'modules/faregas/services/faregas-credencial-custodia.service.js') '22C95CA9B50DCEE8397BAD5925CF095B45300DE3E86583044E1DC3D5F2C0E578'
    if (Test-Path -LiteralPath $respaldo) { throw 'El respaldo ya existe.' }
    foreach ($archivo in $base.Keys) {
        $dest = Join-Path $respaldo $archivo
        $null = New-Item -ItemType Directory -Path (Split-Path $dest) -Force
        Copy-Item -LiteralPath (Join-Path $backend $archivo) -Destination $dest
        Exigir-Huella $dest $base[$archivo]
    }
} else {
    foreach ($archivo in $base.Keys) { Exigir-Huella (Join-Path $respaldo $archivo) $base[$archivo] }
}
$cambiados = @()
try {
    foreach ($archivo in $base.Keys) {
        $dest = Join-Path $backend $archivo
        $origen = Join-Path $PSScriptRoot "backend/$archivo"
        $anterior = $base[$archivo]
        $nuevo = $pines["backend/$archivo"]
        if ($Accion -eq 'Revertir') {
            $origen = Join-Path $respaldo $archivo
            $anterior, $nuevo = $nuevo, $anterior
        }
        Exigir-Huella $dest $anterior
        Exigir-Huella $origen $nuevo
        $cambiados += $archivo
        Copy-Item -LiteralPath $origen -Destination $dest
        Exigir-Huella $dest $nuevo
    }
} catch {
    foreach ($archivo in $cambiados) {
        $origen = if ($Accion -eq 'Instalar') { Join-Path $respaldo $archivo } else { Join-Path $PSScriptRoot "backend/$archivo" }
        $esperada = if ($Accion -eq 'Instalar') { $base[$archivo] } else { $pines["backend/$archivo"] }
        Exigir-Huella $origen $esperada
        Copy-Item -LiteralPath $origen -Destination (Join-Path $backend $archivo)
        Exigir-Huella (Join-Path $backend $archivo) $esperada
    }
    throw
}
"COMPLETADO $Accion $respaldo"

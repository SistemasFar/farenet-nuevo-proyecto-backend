[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Prevalidar','VerificarHttp','Instalar','Revertir')][string]$Accion,
    [Parameter(Mandatory)][string]$UrlFrontend,
    [ValidateSet('Ambos')][string]$Alcance = 'Ambos',
    [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{32}$')][string]$Id,
    [string]$Autorizacion,
    [string]$NodeExe
)
$ErrorActionPreference = 'Stop'
if (!$NodeExe) { $NodeExe = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source }
$sonda = Join-Path $PSScriptRoot 'publicar-contrasenas-faregas.cjs'
if ((Get-FileHash -LiteralPath $sonda -Algorithm SHA256).Hash -cne '29B81BE17F49CDF828BCFD606977577E1E70ED0C1B051E1EE10E3555B64B52AE') { throw 'SONDA_SHA256_INCOMPATIBLE' }
if ($Accion -in 'Instalar','Revertir') {
    if ($Autorizacion -cne 'AUTORIZO_PUBLICACION_FAREGAS' -or !$Id) { throw 'AUTORIZACION_REQUERIDA' }
    if (Get-NetTCPConnection -ErrorAction Stop | Where-Object { $_.State -eq 'Listen' -and $_.LocalPort -eq 3001 }) {
        throw 'FAREGAS_SIGUE_ACTIVO_EN_3001'
    }
}

$permiso = if ($Autorizacion) { $Autorizacion } else { 'solo-lectura' }
& $NodeExe $sonda $Accion $UrlFrontend $Id $Alcance $permiso
if ($LASTEXITCODE -ne 0) { throw "PUBLICACION_FAREGAS_RECHAZADA ($Accion)" }

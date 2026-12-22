[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Prevalidar','VerificarHttp','Instalar','Revertir')][string]$Accion,
    [Parameter(Mandatory)][string]$UrlFrontend,
    [ValidateSet('Ambos','Ojo')][string]$Alcance = 'Ambos',
    [ValidatePattern('^[a-f0-9]{32}$')][string]$Id,
    [string]$Autorizacion,
    [string]$NodeExe
)
$ErrorActionPreference = 'Stop'
if (!$NodeExe) { $NodeExe = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source }
$sonda = Join-Path $PSScriptRoot 'publicar-contrasenas-faregas.cjs'
if ($Accion -in 'Instalar','Revertir') {
    if ($Autorizacion -cne 'AUTORIZO_PUBLICACION_FAREGAS' -or !$Id) { throw 'AUTORIZACION_REQUERIDA' }
    if (Get-NetTCPConnection -ErrorAction Stop | Where-Object { $_.State -eq 'Listen' -and $_.LocalPort -eq 3001 }) {
        throw 'FAREGAS_SIGUE_ACTIVO_EN_3001'
    }
}
# Los argumentos centinela evitan que Windows PowerShell 5.1 descarte cadenas vacías.
$release = if ($Id) { $Id } else { 'sin-id' }
$permiso = if ($Autorizacion) { $Autorizacion } else { 'solo-lectura' }
& $NodeExe $sonda $Accion $UrlFrontend $release $Alcance $permiso
if ($LASTEXITCODE -ne 0) { throw "PUBLICACION_FAREGAS_RECHAZADA ($Accion)" }

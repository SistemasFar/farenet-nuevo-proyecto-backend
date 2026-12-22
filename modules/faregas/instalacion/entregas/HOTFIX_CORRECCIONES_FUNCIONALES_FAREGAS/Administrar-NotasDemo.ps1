#requires -Version 5.1
# Activa o restaura solo dos banderas no secretas del envío de notas de crédito en NubeFact DEMO.
# Nunca muestra ni cambia credenciales. No habilita el cron general ni la facturación real.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Revisar','Activar','Restaurar')][string]$Accion,
    [ValidatePattern('^[a-zA-Z0-9_-]{1,50}$')][string]$Id,
    [string]$Autorizacion
)
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$envRuta = 'C:\FAREGAS\CONFIG\prevalidacion.env'
$lanzador = 'C:\FAREGAS\INSTALL\iniciar-faregas.ps1'
$worker = 'C:\FAREGAS\BACKEND\modules\faregas\services\faregas-notas-credito-worker.service.js'
$workerSha = '10FDA6FDE68D43D234421B73ABD5BA0AD9F86E492BA5F5AB1D9C72D447BB4BAF'
$respaldos = 'C:\FAREGAS\INSTALL\CORRECCIONES_FUNCIONALES_RESPALDOS'
$latin = [Text.Encoding]::GetEncoding(28591)
$cambios = @('FAREGAS_NOTAS_CREDITO_CRON_DEMO_ENABLED','NUBEFACT_NOTAS_AUTO_EMISSION_ENABLED')
# $null: la bandera puede faltar.
$requisitos = [ordered]@{
    FAREGAS_CRON_ENABLED = @('false',$null)
    NUBEFACT_ENABLED = @('true')
    NUBEFACT_ENVIRONMENT = @('demo')
    NUBEFACT_ENVIAR_SUNAT = @('false',$null)
    NUBEFACT_ENVIAR_CLIENTE = @('false',$null)
    NUBEFACT_PRODUCTION_CONFIRMED = @('false',$null)
}
function Leer-Bandera([string]$Texto,[string]$Clave) {
    $r = [regex]::Matches($Texto,"(?m)^[ \t]*(?:export[ \t]+)?$Clave[ \t]*=([^\r\n]*)")
    if ($r.Count -gt 1) { throw "BANDERA_REPETIDA: $Clave" }
    if (!$r.Count) { return $null }
    $v = ($r[0].Groups[1].Value -replace '[ \t]+#.*$','').Trim().Trim('"',"'").ToLowerInvariant()
    if ($v -cnotin @('true','false','demo','produccion','production','')) { return 'VALOR_NO_RECONOCIDO' }
    return $v
}
function Puerto-Detenido {
    $l = @(Get-CimInstance -Namespace 'root/StandardCimv2' -ClassName MSFT_NetTCPConnection -Filter 'LocalPort = 3001 AND State = 2' -ErrorAction Stop)
    if ($l.Count) { throw 'PUERTO_3001_ACTIVO: se requiere detener manualmente exclusivamente Node FAREGAS.' }
}
function Poner-Bandera([string]$Texto,[string]$Clave,$Valor) {
    $patron = "(?m)^[ \t]*(?:export[ \t]+)?$Clave[ \t]*=[^\r\n]*(\r?\n|$)"
    $sinClave = $null -eq (Leer-Bandera $Texto $Clave)
    if ($null -eq $Valor) { return [regex]::Replace($Texto,$patron,'') }
    if (!$sinClave) { return [regex]::Replace($Texto,$patron,{ param($m) "$Clave=$Valor" + $m.Groups[1].Value }) }
    $salto = if ($Texto.Contains("`r`n")) { "`r`n" } else { "`n" }
    if ($Texto -and !$Texto.EndsWith("`n")) { $Texto += $salto }
    return $Texto + "$Clave=$Valor" + $salto
}
function Guardar-Env([string]$Antes,[string]$Despues) {
    # Reemplazo atómico en la misma carpeta; conserva los permisos del archivo.
    $tmp = Join-Path ([IO.Path]::GetDirectoryName($envRuta)) ('.notas-' + [guid]::NewGuid().ToString('N') + '.tmp')
    try {
        [IO.File]::Create($tmp).Dispose()
        Set-Acl -LiteralPath $tmp -AclObject (Get-Acl -LiteralPath $envRuta)
        [IO.File]::WriteAllText($tmp,$Despues,$latin)
        if ([IO.File]::ReadAllText($envRuta,$latin) -cne $Antes) { throw 'CONFIGURACION_CAMBIO_DURANTE_LA_OPERACION' }
        [IO.File]::Replace($tmp,$envRuta,[NullString]::Value)
        if ([IO.File]::ReadAllText($envRuta,$latin) -cne $Despues) { throw 'CONFIGURACION_NO_VERIFICADA' }
    } finally {
        if (Test-Path -LiteralPath $tmp -PathType Leaf) { Remove-Item -LiteralPath $tmp -Force }
    }
}
$texto = [IO.File]::ReadAllText($envRuta,$latin)
$bloqueos = @()
foreach ($k in @($requisitos.Keys) + $cambios) {
    $v = Leer-Bandera $texto $k
    $mostrado = if ($null -eq $v) { 'AUSENTE' } else { $v }
    if ($requisitos.Contains($k) -and $v -cnotin $requisitos[$k]) { $bloqueos += $k; $mostrado += ' (NO CUMPLE)' }
    Write-Output "$k = $mostrado"
}
$guion = [IO.File]::ReadAllText($lanzador,$latin)
foreach ($k in $cambios + @('FAREGAS_CRON_ENABLED')) {
    if ($guion.Contains($k)) { Write-Output "EL_LANZADOR_MENCIONA $k"; if ($k -cin $cambios) { $bloqueos += "LANZADOR:$k" } }
    foreach ($ambito in 'Machine','User') {
        if ($null -ne [Environment]::GetEnvironmentVariable($k,$ambito)) { Write-Output "DEFINIDA_EN_WINDOWS ${ambito}: $k"; if ($k -cin $cambios) { $bloqueos += "WINDOWS:$k" } }
    }
}
if ($Accion -eq 'Revisar') {
    if ($bloqueos.Count) { Write-Output "REQUISITOS_NO_CUMPLIDOS: $($bloqueos -join ', ')" } else { Write-Output 'REQUISITOS_DEMO_CUMPLIDOS' }
    return
}
if (!$Id -or $Autorizacion -cne 'AUTORIZO_NOTAS_CREDITO_DEMO') { throw 'FALTA_ID_O_AUTORIZACION' }
Puerto-Detenido
$registro = Join-Path (Join-Path $respaldos $Id) 'BANDERAS_NOTAS.json'
if ($Accion -eq 'Activar') {
    if ($bloqueos.Count) { throw "REQUISITOS_NO_CUMPLIDOS: $($bloqueos -join ', ')" }
    if ((Get-FileHash -LiteralPath $worker -Algorithm SHA256).Hash -cne $workerSha) { throw 'INSTALE_PRIMERO_EL_BACKEND' }
    if (!(Test-Path -LiteralPath ([IO.Path]::GetDirectoryName($registro)) -PathType Container)) { throw 'RESPALDO_DEL_BACKEND_NO_ENCONTRADO: use el mismo Id.' }
    if (Test-Path -LiteralPath $registro) { throw 'BANDERAS_YA_REGISTRADAS_CON_ESTE_ID' }
    $previo = [ordered]@{}
    $nuevo = $texto
    foreach ($k in $cambios) { $previo[$k] = Leer-Bandera $texto $k; $nuevo = Poner-Bandera $nuevo $k 'true' }
    [IO.File]::WriteAllText($registro,($previo | ConvertTo-Json),(New-Object Text.UTF8Encoding($false)))
    Guardar-Env $texto $nuevo
    Write-Output 'NOTAS_CREDITO_DEMO_ACTIVADAS'
    return
}
$previo = [IO.File]::ReadAllText($registro) | ConvertFrom-Json
$nuevo = $texto
foreach ($k in $cambios) {
    $v = $previo.$k
    if ($null -ne $v -and $v -cnotin @('true','false','')) { throw 'REGISTRO_NO_RECONOCIDO' }
    $nuevo = Poner-Bandera $nuevo $k $v
}
Guardar-Env $texto $nuevo
Write-Output 'BANDERAS_NOTAS_RESTAURADAS'

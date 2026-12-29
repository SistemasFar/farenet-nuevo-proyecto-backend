#requires -Version 5.1
## FAREGAS: consulta de DNI y RUC con la API de FARENET (la misma de Web Tablet). Cambia un solo archivo de backend.
## Base exigida: FAREGAS_CORRECCIONES_INTEGRALES_FINAL_20261228. No trae migraciones, frontend ni credenciales.
## Solo detiene el Node de FAREGAS (puerto 3001). No toca IIS, FARENET, FARECOM, Web Tablet ni la instancia.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Prevalidar','Instalar','Verificar','Probar','Revertir')][string]$Accion,
    [ValidatePattern('^[a-zA-Z0-9_-]{1,50}$')][string]$Id,
    [string]$Autorizacion,
    # Solo para Probar.
    [ValidateSet('DNI','RUC')][string]$Tipo,
    [ValidatePattern('^(\d{8}|\d{11})$')][string]$Numero
)
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$raiz = 'C:\FAREGAS'
$puerto = 3001
$salud = 'http://172.31.46.83:3001/api/health'
$tarea = 'FAREGAS-Prevalidacion'
$resguardos = Join-Path $raiz 'INSTALL\CONSULTA_RESPALDOS'
$clave = 'AUTORIZO_FAREGAS_CONSULTA'
$rel = 'modules\faregas\integrations\consulta-identidad.adapter.js'
$destino = Join-Path (Join-Path $raiz 'BACKEND') $rel
$origen = Join-Path $PSScriptRoot ('BACKEND\' + $rel)
$herramienta = Join-Path $PSScriptRoot 'faregas-probar-consulta.cjs'
$baseTexto = '42ABAB5AC89B4DD7B9D4CE001DF6098EE7C1D70FBB36B52113C93FBF7AFD7319'
$nuevo = 'F7B95803A757B28B06336949AB58E05628E724E3921768BF8D02FE0F5E852D73'
$shaHerramienta = '709EEDAFD7166372D78B48C536D476533F698D4BE1E825D402EF1EC5D9DD0641'

function Ruta-Verificada([string]$Ruta,[switch]$Archivo) {
    $absolute = [IO.Path]::GetFullPath($Ruta)
    $unidad = [IO.Path]::GetPathRoot($absolute)
    if ($unidad -notmatch '^[A-Za-z]:\\$') { throw 'SOLO_VOLUMEN_LOCAL' }
    $actual = $unidad
    foreach ($p in ($absolute.Substring($unidad.Length) -split '\\')) {
        if (!$p) { continue }
        $actual = Join-Path $actual $p
        $obj = Get-Item -LiteralPath $actual -Force -ErrorAction Stop
        if ($obj.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "PUNTO_DE_REANALISIS: $actual" }
    }
    if ($Archivo -and !(Test-Path -LiteralPath $absolute -PathType Leaf)) { throw "ARCHIVO_NO_VERIFICADO: $absolute" }
    return $absolute
}
function Huella([string]$Ruta) { return (Get-FileHash -LiteralPath (Ruta-Verificada $Ruta -Archivo) -Algorithm SHA256).Hash }
function Huella-Texto([string]$Ruta) {
    $latin = [Text.Encoding]::GetEncoding(28591)
    $t = $latin.GetString([IO.File]::ReadAllBytes((Ruta-Verificada $Ruta -Archivo))).Replace("`r`n", "`n")
    $bom = $latin.GetString([byte[]](0xEF,0xBB,0xBF))
    if ($t.StartsWith($bom, [StringComparison]::Ordinal)) { $t = $t.Substring(3) }
    $s = [Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($s.ComputeHash($latin.GetBytes($t)))).Replace('-', '') } finally { $s.Dispose() }
}
function Escuchas { return @(Get-CimInstance -Namespace 'root/StandardCimv2' -ClassName MSFT_NetTCPConnection -Filter "LocalPort = $puerto AND State = 2" -ErrorAction Stop) }
function Proceso-Faregas {
    $dueno = @(Escuchas | Select-Object -ExpandProperty OwningProcess -Unique)
    if (!$dueno.Count) { return $null }
    if ($dueno.Count -ne 1) { throw "PROCESO_${puerto}_NO_IDENTIFICADO" }
    $p = Get-CimInstance Win32_Process -Filter "ProcessId = $($dueno[0])"
    if (!$p) { Start-Sleep -Milliseconds 500; if (!@(Escuchas).Count) { return $null }; throw "PROCESO_${puerto}_NO_IDENTIFICADO" }
    if ($p.Name -ine 'node.exe' -or "$($p.ExecutablePath) $($p.CommandLine)".IndexOf("$raiz\", [StringComparison]::OrdinalIgnoreCase) -lt 0) { throw 'NO_ES_EL_NODE_DE_FAREGAS: no se detuvo nada' }
    return $p
}
function Parar-Node {
    $parado = 0
    for ($i = 0; $i -lt 60; $i++) {
        $p = Proceso-Faregas
        if (!$p) { return }
        if ($p.ProcessId -ne $parado) {
            Write-Host "Deteniendo solo el Node de FAREGAS: PID $($p.ProcessId) $($p.ExecutablePath)"
            Stop-Process -Id $p.ProcessId -Force -Confirm:$false
            $parado = $p.ProcessId
        }
        Start-Sleep -Milliseconds 500
    }
    throw "PUERTO_${puerto}_SIGUE_ACTIVO"
}
function Salud-Correcta {
    try { return (Invoke-WebRequest -UseBasicParsing -Uri $salud -TimeoutSec 10).StatusCode -eq 200 } catch { return $false }
}
function Detener-Faregas {
    Parar-Node
    for ($i = 0; $i -lt 10 -and (Get-ScheduledTask -TaskName $tarea).State -eq 'Running'; $i++) { Start-Sleep -Milliseconds 500 }
    if ((Get-ScheduledTask -TaskName $tarea).State -eq 'Running') { Stop-ScheduledTask -TaskName $tarea }
    Parar-Node
    if (Salud-Correcta) { throw 'FAREGAS_SIGUE_RESPONDIENDO: no se identifico su proceso' }
}
function Iniciar-Faregas {
    Start-ScheduledTask -TaskName $tarea
    $limite = (Get-Date).AddSeconds(120)
    while ((Get-Date) -lt $limite) {
        if (Salud-Correcta) { [void](Proceso-Faregas); Write-Host "FAREGAS responde 200 en $salud"; return }
        Start-Sleep -Seconds 2
    }
    throw 'FAREGAS_NO_RESPONDE_200'
}
function Reemplazar([string]$Origen,[string]$Destino,[string]$Antes,[string]$Despues) {
    $tmp = Join-Path ([IO.Path]::GetDirectoryName($Destino)) ('.consulta-' + [guid]::NewGuid().ToString('N') + '.tmp')
    try {
        [IO.File]::Copy((Ruta-Verificada $Origen -Archivo),$tmp,$false)
        if ((Huella $tmp) -cne $Despues) { throw "HUELLA_CAMBIO_DURANTE_OPERACION: $Destino" }
        if ($Antes) {
            if ((Huella $Destino) -cne $Antes) { throw "HUELLA_CAMBIO_DURANTE_OPERACION: $Destino" }
            [IO.File]::Replace($tmp,$Destino,[NullString]::Value)
        } else { [IO.File]::Move($tmp,$Destino) }
        if ((Huella $Destino) -cne $Despues) { throw "REEMPLAZO_NO_VERIFICADO: $Destino" }
    } finally {
        if (Test-Path -LiteralPath $tmp -PathType Leaf) { Remove-Item -LiteralPath $tmp -Force }
    }
}
function Node-Faregas {
    $n = @(Get-ChildItem -LiteralPath (Join-Path $raiz 'runtime\node') -Directory | ForEach-Object { Join-Path $_.FullName 'node.exe' } | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf })
    if ($n.Count -ne 1) { throw 'NODE_DE_FAREGAS_NO_IDENTIFICADO' }
    return $n[0]
}

function Exigir-Autorizacion { if ($Autorizacion -cne $clave) { throw 'FALTA_AUTORIZACION' } }
function Verificar-Paquete {
    if ((Huella $origen) -cne $nuevo -or (Huella $herramienta) -cne $shaHerramienta) { throw 'PAQUETE_MODIFICADO' }
}
function Exigir-Base {
    if (!(Test-Path -LiteralPath $destino -PathType Leaf)) { throw 'FALTA_FAREGAS_CORRECCIONES_INTEGRALES_FINAL: no se modifico nada' }
    if ((Huella $destino) -ceq $nuevo) { throw 'YA_INSTALADO: use -Accion Verificar' }
    $hay = Huella-Texto $destino
    if ($hay -cne $baseTexto) { throw "ARCHIVO_DE_OTRA_VERSION: no se modifico nada. INSTALADO $hay" }
    [void](Ruta-Verificada (Join-Path $raiz 'INSTALL'))
}
function Consultar([string[]]$Datos) {
    & (Node-Faregas) $herramienta $raiz @Datos | ForEach-Object { Write-Host $_ }
    return $LASTEXITCODE -eq 0
}
function Cambiar([string]$Desde,[string]$Antes,[string]$Despues) {
    Detener-Faregas
    Reemplazar $Desde $destino $Antes $Despues
    Iniciar-Faregas
}

switch ($Accion) {
    'Prevalidar' {
        Verificar-Paquete
        Exigir-Base
        [void](Get-ScheduledTask -TaskName $tarea)
        if (!(Proceso-Faregas)) { Write-Host 'AVISO: Node de FAREGAS no esta en marcha' }
        [void](Consultar @())
        Write-Output 'PREVALIDACION_APROBADA 1 archivo. No se modifico nada.'
    }
    'Instalar' {
        Exigir-Autorizacion
        if (!$Id) { $Id = Get-Date -Format 'yyyyMMdd-HHmmss' }
        Verificar-Paquete
        Exigir-Base
        [void](Get-ScheduledTask -TaskName $tarea)
        [void](Proceso-Faregas)
        $bak = Join-Path $resguardos $Id
        if (Test-Path -LiteralPath $bak) { throw 'ID_DE_RESPALDO_REPETIDO' }
        [void][IO.Directory]::CreateDirectory($bak)
        $copia = Join-Path $bak 'consulta-identidad.adapter.js'
        [IO.File]::Copy((Ruta-Verificada $destino -Archivo),$copia,$false)
        $antes = Huella $copia
        if ((Huella $destino) -cne $antes) { throw 'RESPALDO_NO_VERIFICADO' }
        try { Cambiar $origen $antes $nuevo }
        catch {
            $fallo = $_.Exception.Message
            Write-Host "FALLO: $fallo. Se restaura la version anterior."
            try {
                Detener-Faregas
                if ((Huella $destino) -cne $antes) { Reemplazar $copia $destino $nuevo $antes }
                Iniciar-Faregas
            } catch { throw "INSTALACION_FALLO; RESTAURACION_PENDIENTE. Respaldo $bak. $fallo. $($_.Exception.Message)" }
            throw "INSTALACION_FALLO; VERSION_ANTERIOR_RESTAURADA_Y_EN_MARCHA. $fallo"
        }
        Write-Output "INSTALACION_APROBADA. Id para revertir: $Id"
    }
    'Verificar' {
        Verificar-Paquete
        if ((Huella $destino) -cne $nuevo) { throw 'NO_INSTALADO' }
        if (!(Salud-Correcta)) { throw 'FAREGAS_NO_RESPONDE_200' }
        [void](Consultar @())
        Write-Output 'FAREGAS_CONSULTA_VERIFICADA. Salud 200.'
    }
    # Hace una consulta real al proveedor. No muestra el numero ni los datos de la persona.
    'Probar' {
        Verificar-Paquete
        if ((Huella $destino) -cne $nuevo) { throw 'NO_INSTALADO' }
        if (!$Tipo -or !$Numero) { throw 'INDIQUE -Tipo DNI o RUC y -Numero' }
        if (!(Consultar @($Tipo, $Numero))) { throw 'CONSULTA_NO_APROBADA' }
    }
    'Revertir' {
        Exigir-Autorizacion
        if (!$Id) { throw 'INDIQUE -Id' }
        $copia = Ruta-Verificada (Join-Path (Join-Path $resguardos $Id) 'consulta-identidad.adapter.js') -Archivo
        if ((Huella-Texto $copia) -cne $baseTexto) { throw 'RESPALDO_NO_RECONOCIDO' }
        if ((Huella $destino) -cne $nuevo) { throw 'REVERSION_NO_SEGURA: el archivo cambio despues de instalar' }
        Cambiar $copia $nuevo (Huella $copia)
        Write-Output 'REVERSION_APROBADA'
    }
}

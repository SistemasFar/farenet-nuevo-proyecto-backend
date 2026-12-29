#requires -Version 5.1
## FAREGAS: direccion fiscal al consultar un RUC. Cambia dos archivos de backend.
## Base exigida: FAREGAS_CORRECCIONES_INTEGRALES_FINAL_20261228 y FAREGAS_CONSULTA_DNI_RUC_FARENET_20261229. No trae migraciones, frontend ni credenciales.
## Solo detiene el Node de FAREGAS (puerto 3001). No toca IIS, FARENET, FARECOM, Web Tablet, la configuracion ni la instancia.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Prevalidar','Instalar','Verificar','Probar','Revertir')][string]$Accion,
    [ValidatePattern('^[a-zA-Z0-9_-]{1,50}$')][string]$Id,
    [string]$Autorizacion,
    # Solo para Probar.
    [ValidatePattern('^\d{11}$')][string]$Ruc
)
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$raiz = 'C:\FAREGAS'
$puerto = 3001
$salud = 'http://172.31.46.83:3001/api/health'
$tarea = 'FAREGAS-Prevalidacion'
$resguardos = Join-Path $raiz 'INSTALL\DIRECCION_RESPALDOS'
$clave = 'AUTORIZO_FAREGAS_DIRECCION'
$herramienta = Join-Path $PSScriptRoot 'faregas-probar-direccion.cjs'
$shaHerramienta = 'AE2E373EBFC464AC798E7093D1C101F046E127FCF7522CC3A24496FAA541C87A'
$adaptador = 'modules\faregas\integrations\consulta-identidad.adapter.js'
$shaAdaptador = 'F7B95803A757B28B06336949AB58E05628E724E3921768BF8D02FE0F5E852D73'
# Base: huella del texto instalado, sin importar el fin de linea. Nuevo: huella exacta del archivo de este paquete.
$archivos = @(
    @{ Ruta = 'modules\faregas\services\faregas-clientes.service.js'; Base = '0733CB0831A4A3D78EF3BEF9E2D517092579A5D80E10AC332182EF66614F619D'; Nuevo = '2D55D680ABF34A482FC4849C160D0DDC48A81A3BF56F2C1F808D9A3ECE277747' },
    @{ Ruta = 'modules\faregas\controllers\faregas-clientes.controller.js'; Base = '4D8D3F8F2D7672FA99C2F2206D4D9F922F393876B6384351C964552C78E07D08'; Nuevo = 'D877B8250B612CBCC29CF2FF60F1FD83DCF6AB651716615DE0E06CD778E4B6CC' }
)
function En-Backend([string]$Ruta) { return Join-Path (Join-Path $raiz 'BACKEND') $Ruta }
function En-Paquete([string]$Ruta) { return Join-Path (Join-Path $PSScriptRoot 'BACKEND') $Ruta }
function Nombre([string]$Ruta) { return ($Ruta -split '\\')[-1] }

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
    $tmp = Join-Path ([IO.Path]::GetDirectoryName($Destino)) ('.direccion-' + [guid]::NewGuid().ToString('N') + '.tmp')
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
    foreach ($a in $archivos) { if ((Huella (En-Paquete $a.Ruta)) -cne $a.Nuevo) { throw 'PAQUETE_MODIFICADO' } }
    if ((Huella $herramienta) -cne $shaHerramienta) { throw 'PAQUETE_MODIFICADO' }
}
function Exigir-Base {
    if (!(Test-Path -LiteralPath (En-Backend $adaptador) -PathType Leaf) -or (Huella-Texto (En-Backend $adaptador)) -cne $shaAdaptador) { throw 'FALTA_FAREGAS_CONSULTA_DNI_RUC_FARENET_20261229: no se modifico nada' }
    $listos = @($archivos | Where-Object { (Huella (En-Backend $_.Ruta)) -ceq $_.Nuevo }).Count
    if ($listos -eq $archivos.Count) { throw 'YA_INSTALADO: use -Accion Verificar' }
    foreach ($a in $archivos) {
        $hay = Huella-Texto (En-Backend $a.Ruta)
        if ($hay -cne $a.Base) { throw "ARCHIVO_DE_OTRA_VERSION: no se modifico nada. $($a.Ruta) INSTALADO $hay" }
    }
    [void](Ruta-Verificada (Join-Path $raiz 'INSTALL'))
}
function Exigir-Instalado { foreach ($a in $archivos) { if ((Huella (En-Backend $a.Ruta)) -cne $a.Nuevo) { throw "NO_INSTALADO: $($a.Ruta)" } } }
function Restaurar([string]$Carpeta) {
    Detener-Faregas
    foreach ($a in $archivos) {
        $copia = Join-Path $Carpeta (Nombre $a.Ruta)
        $antes = Huella $copia
        if ((Huella (En-Backend $a.Ruta)) -cne $antes) { Reemplazar $copia (En-Backend $a.Ruta) $a.Nuevo $antes }
    }
    Iniciar-Faregas
}

switch ($Accion) {
    'Prevalidar' {
        Verificar-Paquete
        Exigir-Base
        [void](Get-ScheduledTask -TaskName $tarea)
        if (!(Proceso-Faregas)) { Write-Host 'AVISO: Node de FAREGAS no esta en marcha' }
        Write-Output "PREVALIDACION_APROBADA $($archivos.Count) archivos. No se modifico nada."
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
        foreach ($a in $archivos) {
            $copia = Join-Path $bak (Nombre $a.Ruta)
            [IO.File]::Copy((Ruta-Verificada (En-Backend $a.Ruta) -Archivo),$copia,$false)
            if ((Huella $copia) -cne (Huella (En-Backend $a.Ruta))) { throw 'RESPALDO_NO_VERIFICADO' }
        }
        try {
            Detener-Faregas
            foreach ($a in $archivos) { Reemplazar (En-Paquete $a.Ruta) (En-Backend $a.Ruta) (Huella (Join-Path $bak (Nombre $a.Ruta))) $a.Nuevo }
            Iniciar-Faregas
        }
        catch {
            $fallo = $_.Exception.Message
            Write-Host "FALLO: $fallo. Se restaura la version anterior."
            try { Restaurar $bak } catch { throw "INSTALACION_FALLO; RESTAURACION_PENDIENTE. Respaldo $bak. $fallo. $($_.Exception.Message)" }
            throw "INSTALACION_FALLO; VERSION_ANTERIOR_RESTAURADA_Y_EN_MARCHA. $fallo"
        }
        Write-Output "INSTALACION_APROBADA. Id para revertir: $Id"
    }
    'Verificar' {
        Verificar-Paquete
        Exigir-Instalado
        if (!(Salud-Correcta)) { throw 'FAREGAS_NO_RESPONDE_200' }
        Write-Output 'FAREGAS_DIRECCION_VERIFICADA. Salud 200.'
    }
    # Hace una consulta real de RUC e indica si la API entrega la direccion. No muestra el numero ni los datos.
    'Probar' {
        Verificar-Paquete
        if (!$Ruc) { throw 'INDIQUE -Ruc' }
        & (Node-Faregas) $herramienta $raiz $Ruc | ForEach-Object { Write-Host $_ }
        if ($LASTEXITCODE -ne 0) { throw 'CONSULTA_NO_APROBADA' }
    }
    'Revertir' {
        Exigir-Autorizacion
        if (!$Id) { throw 'INDIQUE -Id' }
        $bak = Join-Path $resguardos $Id
        foreach ($a in $archivos) { if ((Huella-Texto (Join-Path $bak (Nombre $a.Ruta))) -cne $a.Base) { throw 'RESPALDO_NO_RECONOCIDO' } }
        try { Exigir-Instalado } catch { throw 'REVERSION_NO_SEGURA: un archivo cambio despues de instalar' }
        Restaurar $bak
        Write-Output 'REVERSION_APROBADA'
    }
}

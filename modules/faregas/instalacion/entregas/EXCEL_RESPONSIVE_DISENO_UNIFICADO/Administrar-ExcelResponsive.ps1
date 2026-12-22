#requires -Version 5.1
[CmdletBinding()]
param(
 [Parameter(Mandatory)][ValidateSet('Prevalidar','Instalar','Verificar','Revertir')][string]$Accion,
 [ValidatePattern('^[a-zA-Z0-9_-]{1,50}$')][string]$Id,
 [string]$Autorizacion
)
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$raiz = 'C:\FAREGAS'
$puerto = 3001
$salud = 'http://172.31.46.83:3001/api/health'
$tarea = 'FAREGAS-Prevalidacion'
$back = Join-Path $raiz 'BACKEND'
$front = Join-Path $raiz 'FRONTEND'
$resguardos = Join-Path $raiz 'INSTALL\EXCEL_DISENO_UNIFICADO_RESPALDOS'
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

function Detener-Faregas {
    Parar-Node
    # La tarea debe quedar libre: si sigue en marcha, iniciarla de nuevo no haria nada.
    for ($i = 0; $i -lt 10 -and (Get-ScheduledTask -TaskName $tarea).State -eq 'Running'; $i++) { Start-Sleep -Milliseconds 500 }
    if ((Get-ScheduledTask -TaskName $tarea).State -eq 'Running') { Stop-ScheduledTask -TaskName $tarea }
    Parar-Node
    if (Salud-Correcta) { throw 'FAREGAS_SIGUE_RESPONDIENDO: no se identifico su proceso' }
}

function Salud-Correcta {
    try { return (Invoke-WebRequest -UseBasicParsing -Uri $salud -TimeoutSec 10).StatusCode -eq 200 } catch { return $false }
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
    $tmp = Join-Path ([IO.Path]::GetDirectoryName($Destino)) ('.integral-' + [guid]::NewGuid().ToString('N') + '.tmp')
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

$manifiesto = Join-Path $PSScriptRoot 'MANIFIESTO.json'
if ((Huella $manifiesto) -cne '2130697AD8CA9BAAF892425CFF0FDC744F98A53354D738114A64D3BB0E3F21AF') { throw 'MANIFIESTO_NO_RECONOCIDO' }
$m = Get-Content -LiteralPath $manifiesto -Raw | ConvertFrom-Json
$activos = Join-Path $front ('assets\' + $m.namespace)
$archivos = @(
    [pscustomobject]@{ Rel='index.html'; Dest=(Join-Path $front 'index.html'); Origen=(Join-Path $PSScriptRoot 'FRONTEND\index.html'); Base=$m.index.base; Nuevo=$m.index.nuevo },
    [pscustomobject]@{ Rel='reporte-extendido.js'; Dest=(Join-Path $back $m.backend.ruta); Origen=(Join-Path $PSScriptRoot ('BACKEND\' + $m.backend.ruta)); Base=$m.backend.base; Nuevo=$m.backend.nuevo }
)
function Exigir-Huella([string]$Archivo,[string]$Esperada) {
    if ((Huella $Archivo) -cne $Esperada) { throw "HUELLA_INESPERADA: $Archivo" }
}
function Verificar-Paquete {
    foreach ($f in $archivos) { Exigir-Huella $f.Origen $f.Nuevo }
    foreach ($a in $m.activos) { Exigir-Huella (Join-Path $PSScriptRoot ('FRONTEND\assets\' + $a.ruta)) $a.sha256 }
}
function Verificar-Activos([string]$Ruta) {
    foreach ($a in $m.activos) { Exigir-Huella (Join-Path $Ruta $a.ruta) $a.sha256 }
}
function Exigir-Base {
    foreach ($f in $archivos) { Exigir-Huella $f.Dest $f.Base }
    [void](Get-ScheduledTask -TaskName $tarea)
    if (!(Proceso-Faregas) -or !(Salud-Correcta)) { throw 'FAREGAS_3001_NO_DISPONIBLE' }
}
function Instalar-Activos {
    if (!(Test-Path -LiteralPath $activos)) {
        $temporal = $activos + '.' + [guid]::NewGuid().ToString('N')
        [void](Ruta-Verificada ([IO.Path]::GetDirectoryName($activos)))
        [void][IO.Directory]::CreateDirectory($temporal)
        foreach ($a in $m.activos) {
            $origen = Ruta-Verificada (Join-Path $PSScriptRoot ('FRONTEND\assets\' + $a.ruta)) -Archivo
            $destino = Join-Path $temporal $a.ruta
            [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destino))
            [IO.File]::Copy($origen,$destino,$false)
        }
        Verificar-Activos $temporal
        [IO.Directory]::Move($temporal,$activos)
    }
    Verificar-Activos $activos
}
function Aplicar-Copia([string]$Carpeta) {
    foreach ($f in $archivos) {
        Exigir-Huella (Join-Path $Carpeta $f.Rel) $f.Base
        $actual = Huella $f.Dest
        if ($actual -cne $f.Base -and $actual -cne $f.Nuevo) { throw "REVERSION_NO_SEGURA: $($f.Dest)" }
    }
    foreach ($f in $archivos) {
        if ((Huella $f.Dest) -ceq $f.Nuevo) { Reemplazar (Join-Path $Carpeta $f.Rel) $f.Dest $f.Nuevo $f.Base }
    }
}
function Exigir-Autorizacion {
    if (!$Id -or $Autorizacion -cne 'AUTORIZO_FAREGAS_EXCEL_RESPONSIVE') { throw 'FALTA_ID_O_AUTORIZACION' }
}
switch ($Accion) {
    'Prevalidar' {
        Verificar-Paquete
        Exigir-Base
        Write-Output 'PREVALIDACION_APROBADA_R2'
    }
    'Instalar' {
        Exigir-Autorizacion
        Verificar-Paquete
        Exigir-Base
        Instalar-Activos
        [void](Ruta-Verificada (Join-Path $raiz 'INSTALL'))
        $copia = Join-Path $resguardos $Id
        if (Test-Path -LiteralPath $copia) { throw 'ID_DE_RESPALDO_REPETIDO' }
        if (Test-Path -LiteralPath $resguardos) { [void](Ruta-Verificada $resguardos) }
        [void][IO.Directory]::CreateDirectory($copia)
        [void](Ruta-Verificada $copia)
        foreach ($f in $archivos) {
            [IO.File]::Copy((Ruta-Verificada $f.Dest -Archivo),(Join-Path $copia $f.Rel),$false)
            Exigir-Huella (Join-Path $copia $f.Rel) $f.Base
        }
        try {
            Detener-Faregas
            # Publicar el índice al final, con activos ya completos.
            Reemplazar $archivos[1].Origen $archivos[1].Dest $archivos[1].Base $archivos[1].Nuevo
            Reemplazar $archivos[0].Origen $archivos[0].Dest $archivos[0].Base $archivos[0].Nuevo
            Iniciar-Faregas
        } catch {
            $fallo = $_.Exception.Message
            try { Detener-Faregas; Aplicar-Copia $copia; Iniciar-Faregas }
            catch { throw "RESTAURACION_PENDIENTE: $fallo. $($_.Exception.Message). Respaldo: $copia" }
            throw "INSTALACION_FALLIDA_R2_RESTAURADA: $fallo"
        }
        Write-Output "INSTALACION_APROBADA $Id"
    }
    'Verificar' {
        foreach ($f in $archivos) { Exigir-Huella $f.Dest $f.Nuevo }
        Verificar-Activos $activos
        if (!(Proceso-Faregas) -or !(Salud-Correcta)) { throw 'FAREGAS_3001_NO_DISPONIBLE' }
        $https = [System.Net.WebClient]::new()
        $https.Headers['Cache-Control'] = 'no-cache'
        try {
            foreach ($p in @(@{path='/';hash=$m.index.nuevo},@{path=('/assets/'+$m.namespace+'/'+$m.entrada.ruta);hash=$m.entrada.sha256})) {
                $sha = [Security.Cryptography.SHA256]::Create()
                try { $h = [BitConverter]::ToString($sha.ComputeHash($https.DownloadData('https://faregas.farenet.net'+$p.path+'?verificar='+[guid]::NewGuid()))).Replace('-','') }
                finally { $sha.Dispose() }
                if ($h -cne $p.hash) { throw "PUBLICACION_HTTPS_NO_COINCIDE $($p.path)" }
            }
        } finally { $https.Dispose() }
        Write-Output 'FAREGAS_EXCEL_RESPONSIVE_VERIFICADO'
    }
    'Revertir' {
        Exigir-Autorizacion
        $copia = Ruta-Verificada (Join-Path $resguardos $Id)
        foreach ($f in $archivos) {
            Exigir-Huella (Join-Path $copia $f.Rel) $f.Base
            $actual = Huella $f.Dest
            if ($actual -cne $f.Base -and $actual -cne $f.Nuevo) { throw "REVERSION_NO_SEGURA: $($f.Dest)" }
        }
        Detener-Faregas
        try { Aplicar-Copia $copia } finally { Iniciar-Faregas }
        Write-Output 'REVERSION_R2_APROBADA'
    }
}


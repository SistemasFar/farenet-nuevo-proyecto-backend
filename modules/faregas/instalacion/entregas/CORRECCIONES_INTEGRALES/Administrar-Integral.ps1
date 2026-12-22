#requires -Version 5.1
# FAREGAS: correcciones integrales. Un solo instalador para la validacion, el SQL 017, la instalacion, la verificacion, la recuperacion y la reversion.
# Solo toca C:\FAREGAS y las tablas fg_* de FAREGAS. No toca IIS, FARENET, FARECOM, NubeFact, la configuracion ni la instancia.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Prevalidar','MigrarSQL','Instalar','Verificar','Recuperar','Revertir','RevertirSQL')][string]$Accion,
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
$resguardos = Join-Path $raiz 'INSTALL\CORRECCIONES_INTEGRALES_RESPALDOS'
$shaManifiesto = 'B847D7491A40D4B07056659D26D4A6F60F14D0B8393683E62E161AF2350B71B6'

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
# Huella del contenido: no distingue finales de linea de Windows o Unix ni la marca BOM.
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
function Node-Faregas {
    $n = @(Get-ChildItem -LiteralPath (Join-Path $raiz 'runtime\node') -Directory | ForEach-Object { Join-Path $_.FullName 'node.exe' } | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf })
    if ($n.Count -ne 1) { throw 'NODE_DE_FAREGAS_NO_IDENTIFICADO' }
    return $n[0]
}
function Estado-Sql {
    $salida = @(& (Node-Faregas) $herramienta $raiz estado)
    $codigo = $LASTEXITCODE
    $salida | ForEach-Object { Write-Host $_ }
    if ($codigo -ne 0) { throw 'ESTADO_DEL_SQL_NO_COMPROBADO' }
    $usos = 0
    foreach ($l in $salida) { if ($l -match '^REEMPLAZOS=(\d+)$') { $usos = [int]$Matches[1] } }
    return [pscustomobject]@{ instalado = ($salida -contains 'SQL_017=INSTALADO'); usos = $usos }
}
function Con-Cuenta-Duena([scriptblock]$Bloque) {
    $cred = Get-Credential -UserName 'fareserver' -Message 'Cuenta duena de las tablas FAREGAS en RDS. La escribe el DBA; no se guarda.'
    if (!$cred) { throw 'CANCELADO: no se modifico nada' }
    try {
        $json = @{ u = $cred.UserName; p = $cred.GetNetworkCredential().Password } | ConvertTo-Json -Compress
        & $Bloque ([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json)))
    } finally { $json = $null; $cred = $null }
}

$manifiesto = Join-Path $PSScriptRoot 'MANIFIESTO.json'
if ((Huella $manifiesto) -cne $shaManifiesto) { throw 'MANIFIESTO_NO_RECONOCIDO' }
$m = Get-Content -LiteralPath $manifiesto -Raw | ConvertFrom-Json
$herramienta = Join-Path $PSScriptRoot 'HERRAMIENTAS\sql017.cjs'
if ((Huella $herramienta) -cne $m.herramienta) { throw 'PAQUETE_MODIFICADO: sql017.cjs' }
foreach ($s in $m.sql.PSObject.Properties) { if ((Huella (Join-Path $PSScriptRoot ('SQL\' + $s.Name))) -cne $s.Value) { throw "PAQUETE_MODIFICADO: $($s.Name)" } }
$index = Join-Path $front 'index.html'
$base = Join-Path $front ('assets\' + $m.baseNamespace)
$nuevo = Join-Path $front ('assets\' + $m.nextNamespace)
$archivos = @(foreach ($f in $m.backend) { [pscustomobject]@{ nombre=$f.ruta; destino=(Join-Path $back $f.ruta); origen=(Join-Path $PSScriptRoot ('BACKEND\' + $f.ruta)); copia=('BACKEND\' + $f.ruta); base=$f.base; nuevo=$f.nuevo; texto=$true } }) +
    @([pscustomobject]@{ nombre='index.html'; destino=$index; origen=(Join-Path $PSScriptRoot 'FRONTEND\index.html'); copia='index.html'; base=$m.baseIndex; nuevo=$m.newIndex; texto=$false })

function Es-Base($r,[string]$Ruta) {
    if (!$r.base) { return !(Test-Path -LiteralPath $Ruta) }
    if (!(Test-Path -LiteralPath $Ruta -PathType Leaf)) { return $false }
    if ($r.texto) { return (Huella-Texto $Ruta) -ceq $r.base }
    return (Huella $Ruta) -ceq $r.base
}
function Es-Nuevo($r) { return (Test-Path -LiteralPath $r.destino -PathType Leaf) -and (Huella $r.destino) -ceq $r.nuevo }
function Verificar-Activos([string]$Carpeta,[bool]$Nuevos) {
    [void](Ruta-Verificada $Carpeta)
    foreach ($a in $m.activos) {
        $esperada = if ($Nuevos -and $a.nuevo) { $a.nuevo } else { $a.base }
        if (!$esperada) { continue }
        if ((Huella (Join-Path $Carpeta $a.ruta)) -cne $esperada) { throw "ACTIVO_NO_RECONOCIDO: $($a.ruta)" }
    }
}
function Exigir-Base {
    $malos = @($archivos | Where-Object { !(Es-Base $_ $_.destino) })
    foreach ($r in $malos) { Write-Host "NO_COINCIDE $($r.nombre)" }
    if ($malos.Count) { throw "VERSION_INSTALADA_NO_RECONOCIDA ($($malos.Count) de $($archivos.Count)): no se modifico nada" }
    Verificar-Activos $base $false
}
function Exigir-Nuevo {
    $malos = @($archivos | Where-Object { !(Es-Nuevo $_) })
    foreach ($r in $malos) { Write-Host "NO_COINCIDE $($r.nombre)" }
    if ($malos.Count) { throw "INSTALACION_INCOMPLETA ($($malos.Count) de $($archivos.Count))" }
    Verificar-Activos $nuevo $true
}
# Deja cada archivo como estaba en el respaldo. Solo toca los que tienen la version nueva.
function Restaurar([string]$Carpeta) {
    foreach ($r in $archivos) {
        if ($r.base -and !(Es-Base $r (Join-Path $Carpeta $r.copia))) { throw "RESPALDO_NO_RECONOCIDO: $($r.nombre)" }
        if (!(Es-Base $r $r.destino) -and !(Es-Nuevo $r)) { throw "REVERSION_NO_SEGURA: $($r.nombre)" }
    }
    $orden = @($archivos); [array]::Reverse($orden)
    foreach ($r in $orden) {
        if (Es-Base $r $r.destino) { continue }
        if ($r.base) { $c = Join-Path $Carpeta $r.copia; Reemplazar $c $r.destino $r.nuevo (Huella $c) }
        else { Remove-Item -LiteralPath (Ruta-Verificada $r.destino -Archivo) -Force }
    }
}

switch ($Accion) {
    'Prevalidar' {
        Exigir-Base
        foreach ($r in $archivos) { if ((Huella $r.origen) -cne $r.nuevo) { throw "PAQUETE_MODIFICADO: $($r.nombre)" } }
        foreach ($a in $m.activos) { if ($a.nuevo -and (Huella (Join-Path $PSScriptRoot ('FRONTEND\' + $a.ruta))) -cne $a.nuevo) { throw "PAQUETE_MODIFICADO: $($a.ruta)" } }
        [void](Get-ScheduledTask -TaskName $tarea)
        $p = Proceso-Faregas
        if ($p) { Write-Host "Node de FAREGAS en marcha: PID $($p.ProcessId)" } else { Write-Host 'AVISO: Node de FAREGAS no esta en marcha' }
        $e = Estado-Sql
        Write-Output "PREVALIDACION_APROBADA $($archivos.Count)/$($archivos.Count) archivos. $(if ($e.instalado) { 'SQL 017 instalado: puede ejecutar Instalar.' } else { 'Falta el SQL 017: ejecute MigrarSQL.' })"
    }
    'MigrarSQL' {
        Exigir-Base
        $node = Node-Faregas
        Con-Cuenta-Duena {
            param($entrada)
            Write-Host '--- 1. Validacion de solo lectura'
            $entrada | & $node $herramienta $raiz previa | Out-Host
            if ($LASTEXITCODE -ne 0) { throw 'VALIDACION_NO_APROBADA: no se modifico la base' }
            if ((Read-Host 'Escriba MIGRAR 017 para ejecutar la migracion; otra respuesta cancela') -cne 'MIGRAR 017') { throw 'CANCELADO: no se modifico la base' }
            Write-Host '--- 2. Migracion y verificacion'
            $entrada | & $node $herramienta $raiz migrar AUTORIZO_SQL_017_FAREGAS | Out-Host
            if ($LASTEXITCODE -ne 0) { throw 'DETENIDO: enviar toda la salida y no continuar con Instalar' }
        }
        Write-Host '--- 3. Comprobacion con la cuenta de la aplicacion'
        if (!(Estado-Sql).instalado) { throw 'SQL_017_NO_VISIBLE_PARA_LA_APLICACION' }
        Write-Output 'SQL_017_TERMINADO'
    }
    'Instalar' {
        if (!$Id -or $Autorizacion -cne 'AUTORIZO_CORRECCIONES_INTEGRALES') { throw 'FALTA_ID_O_AUTORIZACION' }
        Exigir-Base
        foreach ($r in $archivos) { if ((Huella $r.origen) -cne $r.nuevo) { throw "PAQUETE_MODIFICADO: $($r.nombre)" } }
        if (!(Estado-Sql).instalado) { throw 'FALTA_EL_SQL_017: no se modifico nada' }
        [void](Get-ScheduledTask -TaskName $tarea)
        [void](Proceso-Faregas)
        # Respaldo incremental: solo los archivos que se van a cambiar.
        $bak = Join-Path $resguardos $Id
        if (Test-Path -LiteralPath $bak) { throw 'ID_DE_RESPALDO_REPETIDO' }
        [void][IO.Directory]::CreateDirectory($bak)
        [void](Ruta-Verificada $bak)
        foreach ($r in $archivos) {
            if (!$r.base) { continue }
            $copia = Join-Path $bak $r.copia
            [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($copia))
            [IO.File]::Copy((Ruta-Verificada $r.destino -Archivo),$copia,$false)
            if ((Huella $copia) -cne (Huella $r.destino)) { throw "RESPALDO_NO_VERIFICADO: $($r.nombre)" }
        }
        # La carpeta nueva no la usa nadie hasta cambiar index.html. La anterior se conserva para las paginas abiertas.
        if (!(Test-Path -LiteralPath $nuevo)) {
            $armado = $nuevo + '.' + [guid]::NewGuid().ToString('N')
            [void][IO.Directory]::CreateDirectory($armado)
            foreach ($f in @(Get-ChildItem -LiteralPath $base -Force)) {
                if ($f.PSIsContainer -or $f.Name -notmatch '^[A-Za-z0-9_.+-]+$') { throw 'ESTRUCTURA_DE_ACTIVOS_NO_RECONOCIDA' }
                if (@($m.activos | Where-Object { $_.ruta -ceq $f.Name -and $_.nuevo }).Count) { continue }
                [IO.File]::Copy((Ruta-Verificada $f.FullName -Archivo),(Join-Path $armado $f.Name),$false)
            }
            foreach ($a in $m.activos) { if ($a.nuevo) { [IO.File]::Copy((Ruta-Verificada (Join-Path $PSScriptRoot ('FRONTEND\' + $a.ruta)) -Archivo),(Join-Path $armado $a.ruta),$false) } }
            Verificar-Activos $armado $true
            [IO.Directory]::Move($armado,$nuevo)
        }
        Verificar-Activos $nuevo $true
        $inicio = Get-Date
        try {
            Detener-Faregas
            foreach ($r in $archivos) { Reemplazar $r.origen $r.destino $(if ($r.base) { Huella $r.destino }) $r.nuevo }
            Exigir-Nuevo
            Iniciar-Faregas
        } catch {
            $fallo = $_.Exception.Message
            Write-Host "FALLO: $fallo. Se restaura la version anterior."
            try { Detener-Faregas; Restaurar $bak; Iniciar-Faregas } catch { throw "INSTALACION_FALLO; RESTAURACION_PENDIENTE. Respaldo $bak. Instalacion: $fallo. Reversion: $($_.Exception.Message)" }
            throw "INSTALACION_FALLO; VERSION_ANTERIOR_RESTAURADA_Y_EN_MARCHA. Respaldo $bak. $fallo"
        }
        Write-Output "INSTALACION_APROBADA $($archivos.Count)/$($archivos.Count). FAREGAS estuvo detenido $([int]((Get-Date) - $inicio).TotalSeconds) segundos. Id para volver atras: $Id"
    }
    'Verificar' {
        Exigir-Nuevo
        $e = Estado-Sql
        if (!$e.instalado) { throw 'FALTA_EL_SQL_017' }
        if (!(Salud-Correcta)) { throw 'FAREGAS_NO_RESPONDE_200' }
        Write-Output "CORRECCIONES_INTEGRALES_VERIFICADAS $($archivos.Count)/$($archivos.Count). Salud 200."
    }
    'Recuperar' {
        # Hacia adelante: deja completa esta misma version y la pone en marcha. No toca la base, los certificados ni los movimientos.
        if (!$Id -or $Autorizacion -cne 'AUTORIZO_CORRECCIONES_INTEGRALES') { throw 'FALTA_ID_O_AUTORIZACION' }
        foreach ($r in $archivos) { if ((Huella $r.origen) -cne $r.nuevo) { throw "PAQUETE_MODIFICADO: $($r.nombre)" } }
        foreach ($a in $m.activos) { if ($a.nuevo -and (Huella (Join-Path $PSScriptRoot ('FRONTEND\' + $a.ruta))) -cne $a.nuevo) { throw "PAQUETE_MODIFICADO: $($a.ruta)" } }
        if (!(Estado-Sql).instalado) { throw 'FALTA_EL_SQL_017' }
        [void][IO.Directory]::CreateDirectory($nuevo)
        [void](Ruta-Verificada $nuevo)
        $malos = @($archivos | Where-Object { !(Es-Nuevo $_) })
        $activos = @($m.activos | Where-Object { $d = Join-Path $nuevo $_.ruta; $e = if ($_.nuevo) { $_.nuevo } else { $_.base }; $e -and !((Test-Path -LiteralPath $d -PathType Leaf) -and (Huella $d) -ceq $e) })
        $aparte = Join-Path $resguardos $Id
        if (Test-Path -LiteralPath $aparte) { throw 'ID_DE_RESPALDO_REPETIDO' }
        [void][IO.Directory]::CreateDirectory($aparte)
        [void](Ruta-Verificada $aparte)
        $poner = {
            param($origen,$destino,$copia,$esperada)
            $antes = $null
            if (Test-Path -LiteralPath $destino -PathType Leaf) {
                # Lo que habia se conserva aparte, por si hay que revisarlo.
                $antes = Huella $destino
                $c = Join-Path $aparte $copia
                [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($c))
                [IO.File]::Copy($destino,$c,$false)
            } else { [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destino)) }
            Reemplazar $origen $destino $antes $esperada
            Write-Host "REPUESTO $copia"
        }
        try {
        Detener-Faregas
        foreach ($a in $activos) {
            $o = if ($a.nuevo) { Join-Path $PSScriptRoot ('FRONTEND\' + $a.ruta) } else { Join-Path $base $a.ruta }
            & $poner $o (Join-Path $nuevo $a.ruta) ('ACTIVOS\' + $a.ruta) $(if ($a.nuevo) { $a.nuevo } else { $a.base })
        }
        foreach ($r in $malos) { & $poner $r.origen $r.destino $r.copia $r.nuevo }
        Exigir-Nuevo
        Iniciar-Faregas
        } catch {
            $fallo = $_.Exception.Message
            try { if (!(Salud-Correcta)) { Iniciar-Faregas } } catch { Write-Host 'FAREGAS no respondio despues del fallo' }
            throw "RECUPERACION_INCOMPLETA: $fallo. La base no se toco. Puede repetirse con otro Id."
        }
        Write-Output "RECUPERACION_APROBADA. Archivos repuestos: $($malos.Count + $activos.Count). La base no se toco. Lo que habia quedo en $aparte"
    }
    'Revertir' {
        if (!$Id -or $Autorizacion -cne 'AUTORIZO_CORRECCIONES_INTEGRALES') { throw 'FALTA_ID_O_AUTORIZACION' }
        $bak = Ruta-Verificada (Join-Path $resguardos $Id)
        $e = Estado-Sql
        # Sin excepcion: la version anterior no conoce los numeros reemplazados y se perderia su trazabilidad en pantalla y reportes.
        if ($e.usos) { throw "REVERSION_BLOQUEADA: ya hay $($e.usos) certificados reemplazados o duplicados en curso. No se modifico nada. Use la accion Recuperar." }
        Detener-Faregas
        Restaurar $bak
        Iniciar-Faregas
        Write-Output "REVERSION_APROBADA respaldo=$bak. El SQL 017 puede quedarse instalado: la version anterior funciona con el."
    }
    'RevertirSQL' {
        $malos = @($archivos | Where-Object { !(Es-Base $_ $_.destino) })
        if ($malos.Count) { throw 'PRIMERO_REVERTIR_EL_CODIGO' }
        $node = Node-Faregas
        Con-Cuenta-Duena {
            param($entrada)
            if ((Read-Host 'Escriba REVERTIR 017 para continuar; otra respuesta cancela') -cne 'REVERTIR 017') { throw 'CANCELADO: no se modifico la base' }
            $entrada | & $node $herramienta $raiz revertir AUTORIZO_REVERTIR_SQL_017 | Out-Host
            if ($LASTEXITCODE -ne 0) { throw 'REVERSION_SQL_NO_REALIZADA' }
        }
        Write-Output 'REVERSION_SQL_TERMINADA'
    }
}

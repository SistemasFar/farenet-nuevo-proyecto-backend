#requires -Version 5.1
# FAREGAS: correcciones finales de correlativos (recepciones, consumo DG-22/DG-41, propietario, 409 DEMO, reinicio preparado).
# Un solo instalador: Prevalidar, Diagnosticar, Instalar, Verificar, SimularReinicio, Revertir.
# Solo toca C:\FAREGAS\BACKEND (8 archivos), C:\FAREGAS\FRONTEND\index.html y una carpeta nueva de activos.
# No ejecuta SQL de escritura, no toca IIS, FARENET, FARECOM, NubeFact, la configuracion ni la instancia.
# Para cambiar el backend detiene y vuelve a iniciar solo el Node de FAREGAS (puerto 3001), igual que Correcciones Integrales.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Prevalidar','Diagnosticar','Instalar','Verificar','SimularReinicio','Revertir')][string]$Accion,
    [ValidatePattern('^[a-zA-Z0-9_-]{1,50}$')][string]$Id,
    [string]$Autorizacion
)
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$raiz = 'C:\FAREGAS'
$puerto = 3001
$salud = 'http://172.31.46.83:3001/api/health'
$sitio = 'https://faregas.farenet.net'
$tarea = 'FAREGAS-Prevalidacion'
$back = Join-Path $raiz 'BACKEND'
$front = Join-Path $raiz 'FRONTEND'
$resguardos = Join-Path $raiz 'INSTALL\CORRELATIVOS_FINAL_RESPALDOS'
$clave = 'AUTORIZO_FAREGAS_CORRELATIVOS_FINAL'
$shaManifiesto = 'A6FC819A05C0E114A47E7D0D5ED56D33535919DFA56F2C8A6CE8401A0A9AB6AF'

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
# Cambio atomico: o queda el archivo anterior completo o el nuevo completo.
function Reemplazar([string]$Origen,[string]$Destino,[string]$Antes,[string]$Despues) {
    $tmp = Join-Path ([IO.Path]::GetDirectoryName($Destino)) ('.correlativos-' + [guid]::NewGuid().ToString('N') + '.tmp')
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
# Consultas de solo lectura con la cuenta de la aplicacion (transaccion READ ONLY).
function Herramienta([string]$Modo,[switch]$Exigir) {
    $salida = @(& (Node-Faregas) $herramienta $raiz $Modo)
    $codigo = $LASTEXITCODE
    $salida | ForEach-Object { Write-Host $_ }
    if ($Exigir -and $codigo -ne 0) { throw "CONSULTA_DE_SOLO_LECTURA_NO_APROBADA: $Modo" }
    return $salida
}

$manifiesto = Join-Path $PSScriptRoot 'MANIFIESTO.json'
if ((Huella $manifiesto) -cne $shaManifiesto) { throw 'MANIFIESTO_NO_RECONOCIDO' }
$m = Get-Content -LiteralPath $manifiesto -Raw -Encoding UTF8 | ConvertFrom-Json
$herramienta = Join-Path $PSScriptRoot 'HERRAMIENTAS\estado-correlativos.cjs'
if ((Huella $herramienta) -cne $m.herramienta) { throw 'PAQUETE_MODIFICADO: estado-correlativos.cjs' }
foreach ($s in $m.sql.PSObject.Properties) { if ((Huella (Join-Path $PSScriptRoot ('SQL\' + $s.Name))) -cne $s.Value) { throw "PAQUETE_MODIFICADO: $($s.Name)" } }
$index = Join-Path $front 'index.html'
$indexNuevo = Join-Path $PSScriptRoot 'FRONTEND\index.html'
$activos = Join-Path $front ('assets\' + $m.namespace)
$archivos = @(foreach ($f in $m.backend) {
    [pscustomobject]@{ nombre=$f.ruta; destino=(Join-Path $back $f.ruta); origen=(Join-Path $PSScriptRoot ('BACKEND\' + $f.ruta)); copia=('BACKEND\' + $f.ruta); base=$f.base; nuevo=$f.nuevo }
})

function Es-Base($r,[string]$Ruta) {
    if (!$r.base) { return !(Test-Path -LiteralPath $Ruta) }
    if (!(Test-Path -LiteralPath $Ruta -PathType Leaf)) { return $false }
    return (Huella-Texto $Ruta) -ceq $r.base
}
function Es-Nuevo($r) { return (Test-Path -LiteralPath $r.destino -PathType Leaf) -and (Huella $r.destino) -ceq $r.nuevo }
function Index-Base { $h = Huella $index; return @($m.index.bases | Where-Object { $_.sha256 -ceq $h }).Count -eq 1 }
function Verificar-Paquete {
    foreach ($r in $archivos) { if ((Huella $r.origen) -cne $r.nuevo) { throw "PAQUETE_MODIFICADO: $($r.nombre)" } }
    if ((Huella $indexNuevo) -cne $m.index.nuevo) { throw 'PAQUETE_MODIFICADO: index.html' }
    Verificar-Activos (Join-Path $PSScriptRoot 'FRONTEND\assets')
}
function Verificar-Activos([string]$Carpeta) {
    [void](Ruta-Verificada $Carpeta)
    foreach ($a in $m.activos) { if ((Huella (Join-Path $Carpeta $a.ruta)) -cne $a.sha256) { throw "ACTIVO_NO_RECONOCIDO: $($a.ruta)" } }
}
# Solo lectura: lo instalado debe ser exactamente la version conocida (Correcciones Integrales R2 + Excel Responsive).
function Exigir-Base {
    if (@($archivos | Where-Object { !(Es-Nuevo $_) }).Count -eq 0 -and (Huella $index) -ceq $m.index.nuevo) { throw "YA_INSTALADO: use -Accion Verificar" }
    $malos = @($archivos | Where-Object { !(Es-Base $_ $_.destino) })
    foreach ($r in $malos) { Write-Host "NO_COINCIDE $($r.nombre)" }
    if ($malos.Count) { throw "VERSION_INSTALADA_NO_RECONOCIDA ($($malos.Count) de $($archivos.Count)): no se modifico nada" }
    if (!(Index-Base)) { throw "BASE_DISTINTA: $index no es Excel Responsive ni Unificacion visual. No se modifico nada" }
    if (Test-Path -LiteralPath $activos) { Verificar-Activos $activos }
    [void](Ruta-Verificada (Join-Path $raiz 'INSTALL'))
}
function Exigir-Nuevo {
    $malos = @($archivos | Where-Object { !(Es-Nuevo $_) })
    foreach ($r in $malos) { Write-Host "NO_COINCIDE $($r.nombre)" }
    if ($malos.Count) { throw "INSTALACION_INCOMPLETA ($($malos.Count) de $($archivos.Count))" }
    Verificar-Activos $activos
}
function Instalar-Activos {
    if (!(Test-Path -LiteralPath $activos)) {
        $armado = $activos + '.' + [guid]::NewGuid().ToString('N')
        [void](Ruta-Verificada ([IO.Path]::GetDirectoryName($activos)))
        try {
            [void][IO.Directory]::CreateDirectory($armado)
            foreach ($a in $m.activos) {
                $destino = Join-Path $armado $a.ruta
                [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destino))
                [IO.File]::Copy((Ruta-Verificada (Join-Path $PSScriptRoot ('FRONTEND\assets\' + $a.ruta)) -Archivo),$destino,$false)
            }
            Verificar-Activos $armado
            [IO.Directory]::Move($armado,$activos)
        } finally { if (Test-Path -LiteralPath $armado) { Remove-Item -LiteralPath $armado -Recurse -Force } }
    }
    Verificar-Activos $activos
}
# Devuelve cada archivo del backend a lo que hay en el respaldo; los archivos nuevos se retiran.
function Restaurar-Backend([string]$Carpeta) {
    foreach ($r in $archivos) {
        if ($r.base -and !(Es-Base $r (Join-Path $Carpeta $r.copia))) { throw "RESPALDO_NO_RECONOCIDO: $($r.nombre)" }
        if (!(Es-Base $r $r.destino) -and !(Es-Nuevo $r)) { throw "REVERSION_NO_SEGURA: $($r.nombre) cambio despues de instalar" }
    }
    foreach ($r in $archivos) {
        if (Es-Base $r $r.destino) { continue }
        if ($r.base) { $c = Join-Path $Carpeta $r.copia; Reemplazar $c $r.destino $r.nuevo (Huella $c) }
        else { Remove-Item -LiteralPath (Ruta-Verificada $r.destino -Archivo) -Force }
    }
}
function Restaurar-Index([string]$Carpeta) {
    $copia = Ruta-Verificada (Join-Path $Carpeta 'index.html') -Archivo
    $h = Huella $index
    if ($h -ceq (Huella $copia)) { return }
    if ($h -cne $m.index.nuevo) { throw "REVERSION_NO_SEGURA: $index cambio despues de instalar" }
    Reemplazar $copia $index $m.index.nuevo (Huella $copia)
}
function Exigir-Publicado([string]$Ruta,[string]$Esperada) {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $cliente = [System.Net.WebClient]::new()
    $cliente.Headers['Cache-Control'] = 'no-cache'
    $sha = [Security.Cryptography.SHA256]::Create()
    try { $h = [BitConverter]::ToString($sha.ComputeHash($cliente.DownloadData($sitio + $Ruta + '?verificar=' + [guid]::NewGuid()))).Replace('-','') }
    finally { $sha.Dispose(); $cliente.Dispose() }
    if ($h -cne $Esperada) { throw "PUBLICACION_NO_COINCIDE: $Ruta" }
}
function Exigir-Autorizacion { if (!$Id -or $Autorizacion -cne $clave) { throw 'FALTA_ID_O_AUTORIZACION' } }

switch ($Accion) {
    'Prevalidar' {
        Verificar-Paquete
        Exigir-Base
        [void](Get-ScheduledTask -TaskName $tarea)
        $p = Proceso-Faregas
        if ($p) { Write-Host "Node de FAREGAS en marcha: PID $($p.ProcessId)" } else { Write-Host 'AVISO: Node de FAREGAS no esta en marcha' }
        if (!(Salud-Correcta)) { Write-Host 'AVISO: FAREGAS no responde 200 ahora' }
        [void](Herramienta 'estado' -Exigir)
        Write-Output "PREVALIDACION_APROBADA $($archivos.Count) archivos de backend, index y $(@($m.activos).Count) activos. Esquema 016/017 completo."
    }
    'Diagnosticar' {
        # Solo lectura: base de datos en transaccion READ ONLY y conteo de codigos en los registros, sin mostrar lineas.
        [void](Herramienta 'diagnostico' -Exigir)
        $logs = Join-Path $raiz 'LOGS'
        $codigos = 'RANGO_DEMO_NO_DISPONIBLE','RANGO_DEMO_PLAN_DESACTUALIZADO','CERTIFICADO_DEMO_NO_AUTORIZADO','CUPO_PENDIENTE','NUBEFACT_SIN_CORRELATIVO_DISPONIBLE','FACTURACION_VALIDACION','SEDE_SIN_CORRELATIVOS','RANGO_AGOTADO','SIN_CORRELATIVO_DISPONIBLE'
        if (Test-Path -LiteralPath $logs) {
            $desde = (Get-Date).AddDays(-30)
            $lista = @(Get-ChildItem -LiteralPath $logs -File -Recurse | Where-Object { $_.LastWriteTime -ge $desde })
            Write-Host "== REGISTROS DEL BACKEND (ultimos 30 dias, $($lista.Count) archivos; solo conteos, no se modifican)"
            foreach ($c in $codigos) {
                $n = 0; $ultimo = $null
                foreach ($f in $lista) { $hits = @(Select-String -LiteralPath $f.FullName -SimpleMatch $c -ErrorAction SilentlyContinue); if ($hits.Count) { $n += $hits.Count; if (!$ultimo -or $f.LastWriteTime -gt $ultimo) { $ultimo = $f.LastWriteTime } } }
                Write-Host ("   {0,-38} {1,6}  {2}" -f $c, $n, $(if ($ultimo) { 'ultimo archivo ' + $ultimo.ToString('yyyy-MM-dd HH:mm') } else { '' }))
            }
        } else { Write-Host "AVISO: no existe $logs" }
        foreach ($e in @((Join-Path $back '.env'), (Join-Path $raiz 'CONFIG\faregas.env'))) {
            if (Test-Path -LiteralPath $e -PathType Leaf) { Write-Host ("FAREGAS_DEMO_SEDES_JSON en {0}: {1}" -f (Split-Path $e -Leaf), $(if (Select-String -LiteralPath $e -Pattern '^\s*FAREGAS_DEMO_SEDES_JSON\s*=' -Quiet) { 'definida' } else { 'no definida' })) }
        }
        Write-Output 'DIAGNOSTICO_TERMINADO (no se modifico nada)'
    }
    'Instalar' {
        Exigir-Autorizacion
        Verificar-Paquete
        Exigir-Base
        [void](Herramienta 'estado' -Exigir)
        [void](Get-ScheduledTask -TaskName $tarea)
        [void](Proceso-Faregas)
        $bak = Join-Path $resguardos $Id
        if (Test-Path -LiteralPath $bak) { throw 'ID_DE_RESPALDO_REPETIDO' }
        [void][IO.Directory]::CreateDirectory($bak)
        [void](Ruta-Verificada $bak)
        # Respaldo: los archivos que se cambian y el indice.
        foreach ($r in $archivos) {
            if (!$r.base) { continue }
            $copia = Join-Path $bak $r.copia
            [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($copia))
            [IO.File]::Copy((Ruta-Verificada $r.destino -Archivo),$copia,$false)
            if (!(Es-Base $r $copia) -or (Huella $copia) -cne (Huella $r.destino)) { throw "RESPALDO_NO_VERIFICADO: $($r.nombre)" }
        }
        [IO.File]::Copy((Ruta-Verificada $index -Archivo),(Join-Path $bak 'index.html'),$false)
        if ((Huella (Join-Path $bak 'index.html')) -cne (Huella $index)) { throw 'RESPALDO_NO_VERIFICADO: index.html' }
        # La carpeta nueva de activos no la usa nadie hasta cambiar index.html.
        Instalar-Activos
        $inicio = Get-Date
        try {
            Detener-Faregas
            foreach ($r in $archivos) {
                $antes = if ($r.base) { Huella (Join-Path $bak $r.copia) } else { $null }
                if (!$r.base) { [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($r.destino)) }
                Reemplazar $r.origen $r.destino $antes $r.nuevo
            }
            Exigir-Nuevo
            Iniciar-Faregas
            Reemplazar $indexNuevo $index (Huella (Join-Path $bak 'index.html')) $m.index.nuevo
            if (!(Salud-Correcta)) { throw 'FAREGAS_NO_RESPONDE_200' }
        } catch {
            $fallo = $_.Exception.Message
            Write-Host "FALLO: $fallo. Se restaura la version anterior."
            try {
                Restaurar-Index $bak
                Detener-Faregas
                Restaurar-Backend $bak
                Iniciar-Faregas
            } catch { throw "INSTALACION_FALLO; RESTAURACION_PENDIENTE. Respaldo $bak. Instalacion: $fallo. Reversion: $($_.Exception.Message)" }
            throw "INSTALACION_FALLO; VERSION_ANTERIOR_RESTAURADA_Y_EN_MARCHA. Respaldo $bak. $fallo"
        }
        Write-Output "INSTALACION_APROBADA $($archivos.Count) archivos de backend e index. FAREGAS estuvo detenido $([int]((Get-Date) - $inicio).TotalSeconds) segundos. Id para revertir: $Id"
    }
    'Verificar' {
        Exigir-Nuevo
        if ((Huella $index) -cne $m.index.nuevo) { throw 'INDEX_NO_ES_EL_NUEVO' }
        if (!(Salud-Correcta)) { throw 'FAREGAS_NO_RESPONDE_200' }
        [void](Herramienta 'estado' -Exigir)
        Exigir-Publicado '/' $m.index.nuevo
        Exigir-Publicado ('/assets/' + $m.namespace + '/' + $m.entrada.ruta) $m.entrada.sha256
        Exigir-Publicado ('/assets/' + $m.namespace + '/' + $m.estilos.ruta) $m.estilos.sha256
        Write-Output "FAREGAS_CORRELATIVOS_FINAL_VERIFICADO $($archivos.Count)/$($archivos.Count). Salud 200. Sitio publica la version nueva."
    }
    'SimularReinicio' {
        # Simulacion del reinicio controlado con el codigo instalado. Transaccion READ ONLY: no archiva ni cambia nada.
        Exigir-Nuevo
        [void](Herramienta 'simular-reinicio' -Exigir)
        Write-Output 'SIMULACION_TERMINADA (no se modifico nada). El reinicio real se ejecuta aparte y solo con autorizacion escrita.'
    }
    'Revertir' {
        Exigir-Autorizacion
        $bak = Ruta-Verificada (Join-Path $resguardos $Id)
        # Este paquete no cambia la base: la version anterior funciona con los datos que deje la nueva.
        Restaurar-Index $bak
        Detener-Faregas
        Restaurar-Backend $bak
        Iniciar-Faregas
        Write-Output "REVERSION_APROBADA respaldo=$bak. Backend e index como antes de instalar. La carpeta $($m.namespace) queda en disco sin uso."
    }
}

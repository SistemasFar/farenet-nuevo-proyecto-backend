#requires -Version 5.1
## FAREGAS: venta de hojas en SURCO, reinicio de correlativos por ciclos y PDF comercial de inventario y duplicados, 29/12/2026.
## Trae backend, frontend y la migracion 023. No reinicia ningun correlativo.
## Base exigida: FAREGAS_CORRECCION_CERTIFICADOS_CONSULTA_PLACAS_FINAL y las entregas que ella exige.
## Solo detiene el Node de FAREGAS (puerto 3001). No toca IIS, FARENET, FARECOM ni la instancia.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('PrevalidarBase','MigrarBase','VerificarBase','AsignarPermiso','RetirarBase','Prevalidar','Instalar','Verificar','Revertir')][string]$Accion,
    [ValidatePattern('^[a-zA-Z0-9_-]{1,50}$')][string]$Id,
    [string]$Autorizacion,
    # Solo para AsignarPermiso: clave del perfil que recibe los permisos nuevos.
    [ValidatePattern('^[A-Za-z0-9_-]{1,60}$')][string]$Perfil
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
$resguardos = Join-Path $raiz 'INSTALL\HOJAS_RESPALDOS'
$clave = 'AUTORIZO_FAREGAS_HOJAS'
$shaManifiesto = '2B022807133EE78A90ABC0842407831881023BAC4BFACC62C9DD5F2FF7F3E2CE'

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
    $tmp = Join-Path ([IO.Path]::GetDirectoryName($Destino)) ('.hojas-' + [guid]::NewGuid().ToString('N') + '.tmp')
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
# Solo lectura.
function Comprobar-Base([string]$Modo = 'estado') {
    $salida = @(& (Node-Faregas) $herramienta $raiz $Modo)
    $codigo = $LASTEXITCODE
    $salida | ForEach-Object { Write-Host $_ }
    if ($codigo -ne 0) { throw 'BASE_DE_DATOS_NO_APROBADA: no se modifico nada en ella' }
}
# Pide la cuenta duena de las tablas fg_ y la pasa por la entrada estandar: no queda en la linea de comandos, en disco ni en pantalla.
function Ejecutar-Sql([string]$Operacion,[hashtable]$Datos = @{}) {
    $c = Get-Credential -Message 'Cuenta duena de las tablas fg_ en la base inspeccion (no la de la aplicacion)'
    if (!$c) { throw 'FALTAN_CREDENCIALES' }
    $Datos['u'] = $c.UserName.TrimStart('\'); $Datos['p'] = $c.GetNetworkCredential().Password
    $entrada = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $Datos -Compress)))
    $entrada | & (Node-Faregas) $ejecutorSql $raiz $Operacion $PSScriptRoot $Autorizacion | ForEach-Object { Write-Host $_ }
    if ($LASTEXITCODE -eq 2) { Write-Output 'SQL_CON_AVISO: revise las huellas distintas antes de continuar.' }
    elseif ($LASTEXITCODE -ne 0) { throw "SQL_DETENIDO: $Operacion" }
}

$manifiesto = Join-Path $PSScriptRoot 'MANIFIESTO.json'
if ((Huella $manifiesto) -cne $shaManifiesto) { throw 'MANIFIESTO_NO_RECONOCIDO' }
$m = Get-Content -LiteralPath $manifiesto -Raw -Encoding UTF8 | ConvertFrom-Json
$herramienta = Join-Path $PSScriptRoot 'HERRAMIENTAS\faregas-paquete.cjs'
if ((Huella $herramienta) -cne $m.herramienta) { throw 'PAQUETE_MODIFICADO: faregas-paquete.cjs' }
$ejecutorSql = Join-Path $PSScriptRoot 'HERRAMIENTAS\sql023.cjs'
if ((Huella $ejecutorSql) -cne $m.ejecutorSql) { throw 'PAQUETE_MODIFICADO: sql023.cjs' }
$index = Join-Path $front 'index.html'
$indexNuevo = Join-Path $PSScriptRoot 'FRONTEND\index.html'
$activos = Join-Path $front ('assets\' + $m.namespace)
$archivos = @(foreach ($f in $m.backend) {
    [pscustomobject]@{ nombre=$f.ruta; destino=(Join-Path $back $f.ruta); origen=(Join-Path $PSScriptRoot ('BACKEND\' + $f.ruta)); copia=('BACKEND\' + $f.ruta); base=$false; opcional=[bool]$f.opcional; basesTexto=@(); bases=$f.bases; nuevo=$f.nuevo }
})

function Es-Base($r,[string]$Ruta) {
    if (!$r.base) { return !(Test-Path -LiteralPath $Ruta) }
    if (!(Test-Path -LiteralPath $Ruta -PathType Leaf)) { return $false }
    # Base reconocida por contenido: no distingue finales de linea Windows/Unix ni la marca BOM.
    return (Huella-Texto $Ruta) -cin $r.basesTexto
}
function Es-Nuevo($r) { return (Test-Path -LiteralPath $r.destino -PathType Leaf) -and (Huella $r.destino) -ceq $r.nuevo }
# Fija contra que version se compara cada archivo. Un archivo que no existia en ella se instala como nuevo y se retira al revertir.
# Un archivo opcional puede faltar en el servidor: se mira si esta instalado o, al revertir, si esta en el respaldo.
function Usar-Version([string]$Nombre,[string]$Respaldo) {
    foreach ($r in $archivos) {
        $h = @($r.bases.$Nombre | Where-Object { $_ })
        $r.base = $h.Count -gt 0
        if ($r.opcional) { $r.base = Test-Path -LiteralPath $(if ($Respaldo) { Join-Path $Respaldo $r.copia } else { $r.destino }) }
        $r.basesTexto = $h
    }
}
function Versiones { return @($m.index.bases.PSObject.Properties | ForEach-Object { $_.Name }) }
# El indice publicado dice que version es. Despues se exige que todos los archivos sean de esa misma version.
function Version-De([string]$RutaIndex) {
    $h = Huella $RutaIndex
    $v = @(Versiones | Where-Object { $m.index.bases.$_ -ceq $h })
    if ($v.Count -ne 1) { return $null }
    return $v[0]
}
function Verificar-Paquete {
    foreach ($r in $archivos) { if ((Huella $r.origen) -cne $r.nuevo) { throw "PAQUETE_MODIFICADO: $($r.nombre)" } }
    if ((Huella $indexNuevo) -cne $m.index.nuevo) { throw 'PAQUETE_MODIFICADO: index.html' }
    Verificar-Activos (Join-Path $PSScriptRoot 'FRONTEND\assets')
}
function Verificar-Activos([string]$Carpeta) {
    [void](Ruta-Verificada $Carpeta)
    foreach ($a in $m.activos) { if ((Huella (Join-Path $Carpeta $a.ruta)) -cne $a.sha256) { throw "ACTIVO_NO_RECONOCIDO: $($a.ruta)" } }
}
# Solo lectura: lo instalado debe ser exactamente una de las versiones conocidas, sin mezclas.
function Exigir-Base {
    if (@($archivos | Where-Object { !(Es-Nuevo $_) }).Count -eq 0 -and (Huella $index) -ceq $m.index.nuevo) { throw "YA_INSTALADO: use -Accion Verificar" }
    $version = Version-De $index
    if (!$version) { throw "VERSION_INSTALADA_NO_RECONOCIDA: $index no es de $((Versiones) -join ' ni de '). No se modifico nada" }
    Write-Host "VERSION_INSTALADA $version"
    Usar-Version $version
    $malos = @($archivos | Where-Object { !(Es-Base $_ $_.destino) })
    foreach ($r in $malos) {
        $hay = if (Test-Path -LiteralPath $r.destino -PathType Leaf) { Huella-Texto $r.destino } else { 'NO EXISTE' }
        Write-Host "NO_COINCIDE $($r.nombre) INSTALADO $hay"
    }
    if ($malos.Count) { throw "ARCHIVOS_DE_OTRA_VERSION ($($malos.Count) de $($archivos.Count)): no se modifico nada" }
    if (Test-Path -LiteralPath $activos) { Verificar-Activos $activos }
    [void](Ruta-Verificada (Join-Path $raiz 'INSTALL'))
}
# El cambio usa funciones y plantillas ya instaladas: si falta alguna, no se modifica nada.
function Exigir-Dependencias {
    # Entregas del 29/12: no se tocan, pero deben estar instaladas tal como se entregaron.
    foreach ($d in $m.requeridos) {
        $ruta = Join-Path $back $d.ruta
        $hay = if (Test-Path -LiteralPath $ruta -PathType Leaf) { Huella-Texto $ruta } else { 'NO EXISTE' }
        if ($hay -cne $d.sha256) { throw "ENTREGA_ANTERIOR_AUSENTE: $($d.ruta) de $($d.entrega) INSTALADO $hay. No se modifico nada" }
    }
    $req = @(
        @('modules\faregas\middlewares\faregas-auth.middleware.js', 'module.exports'),
        @('modules\faregas\services\faregas-certificado-anulacion-policy.service.js', 'evaluarImporteFinalCertificado')
    )
    foreach ($l in @(& (Node-Faregas) $herramienta $raiz 'modulos' $PSScriptRoot)) { Write-Host $l }
    if ($LASTEXITCODE -ne 0) { throw 'CODIGO_INSTALADO_INCOMPATIBLE: no se modifico nada' }
    foreach ($d in $req) {
        $ruta = Ruta-Verificada (Join-Path $back $d[0]) -Archivo
        $texto = [IO.File]::ReadAllText($ruta)
        foreach ($t in $d[1..($d.Count - 1)]) {
            if ($texto.IndexOf($t, [StringComparison]::Ordinal) -lt 0) { throw "DEPENDENCIA_AUSENTE: $($d[0]) no contiene $t. No se modifico nada" }
        }
    }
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
        # Se compara con la copia y no con la lista de versiones: algun archivo del paquete tambien es una version anterior conocida.
        if ($r.base) {
            $c = Join-Path $Carpeta $r.copia
            $hay = Huella $r.destino
            if ($hay -cne (Huella $c)) { Reemplazar $c $r.destino $hay (Huella $c) }
        } elseif (Test-Path -LiteralPath $r.destino) { Remove-Item -LiteralPath (Ruta-Verificada $r.destino -Archivo) -Force }
    }
}
function Verificar-Respaldo([string]$Carpeta) {
    $copia = Join-Path $Carpeta 'index.html'
    $baseActual = Huella $copia
    $version = Version-De $copia
    if (!$version) { throw 'RESPALDO_INDEX_NO_RECONOCIDO' }
    Usar-Version $version $Carpeta
    if ((Huella $index) -cnotin @($baseActual, $m.index.nuevo)) { throw 'REVERSION_NO_SEGURA: index.html' }
    foreach ($r in $archivos) {
        if (!(Es-Base $r (Join-Path $Carpeta $r.copia))) { throw "RESPALDO_NO_RECONOCIDO: $($r.nombre)" }
        if (!(Es-Base $r $r.destino) -and !(Es-Nuevo $r)) { throw "REVERSION_NO_SEGURA: $($r.nombre)" }
    }
}
function Restaurar-Index([string]$Carpeta) {
    $copia = Ruta-Verificada (Join-Path $Carpeta 'index.html') -Archivo
    $h = Huella $index
    if (!(Version-De $copia)) { throw 'RESPALDO_INDEX_NO_RECONOCIDO' }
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
function Exigir-Autorizacion { if ($Autorizacion -cne $clave) { throw 'FALTA_AUTORIZACION' } }
# Sin -Id: Instalar usa la fecha y hora; Revertir usa el respaldo mas reciente.
function Ultimo-Respaldo {
    if (!(Test-Path -LiteralPath $resguardos)) { throw 'NO_HAY_RESPALDOS' }
    $u = Get-ChildItem -LiteralPath $resguardos -Directory | Where-Object { $_.Name -match '^[a-zA-Z0-9_-]{1,50}$' } | Sort-Object LastWriteTime | Select-Object -Last 1
    if (!$u) { throw 'NO_HAY_RESPALDOS' }
    return $u.Name
}
function Verificar-Instalacion {
    Exigir-Nuevo
    if ((Huella $index) -cne $m.index.nuevo) { throw 'INDEX_NO_ES_EL_NUEVO' }
    if (!(Salud-Correcta)) { throw 'FAREGAS_NO_RESPONDE_200' }
    Comprobar-Base
    Exigir-Publicado '/' $m.index.nuevo
    Exigir-Publicado ('/assets/' + $m.namespace + '/' + $m.entrada.ruta) $m.entrada.sha256
    Exigir-Publicado ('/assets/' + $m.namespace + '/' + $m.estilos.ruta) $m.estilos.sha256
    Write-Output "FAREGAS_HOJAS_VERIFICADO $($archivos.Count)/$($archivos.Count). Salud 200. Sitio publica la version nueva."
}

switch ($Accion) {
    'PrevalidarBase' { Ejecutar-Sql 'previa' }
    'MigrarBase' { Ejecutar-Sql 'migrar' }
    'VerificarBase' { Ejecutar-Sql 'verificar' }
    'AsignarPermiso' {
        if (!$Perfil) { throw 'FALTA_EL_PERFIL: agregue -Perfil <clave del perfil>' }
        Ejecutar-Sql 'asignar' @{ perfil=$Perfil }
    }
    'RetirarBase' {
        # Con el codigo nuevo en marcha, la base necesita la 023.
        if (@($archivos | Where-Object { Es-Nuevo $_ }).Count) { throw 'PRIMERO_REVIERTA_EL_CODIGO: use -Accion Revertir' }
        if ((Version-De $index) -cne 'FAREGAS_CORRECCION_CERTIFICADOS_CONSULTA_PLACAS_FINAL') { throw 'LA_VERSION_INSTALADA_NECESITA_LA_023: no se modifico nada' }
        Ejecutar-Sql 'retirar'
    }
    'Prevalidar' {
        Verificar-Paquete
        Exigir-Base
        Exigir-Dependencias
        [void](Get-ScheduledTask -TaskName $tarea)
        $p = Proceso-Faregas
        if ($p) { Write-Host "Node de FAREGAS en marcha: PID $($p.ProcessId)" } else { Write-Host 'AVISO: Node de FAREGAS no esta en marcha' }
        if (!(Salud-Correcta)) { Write-Host 'AVISO: FAREGAS no responde 200 ahora' }
        Comprobar-Base 'previo'
        Write-Output "PREVALIDACION_APROBADA $($archivos.Count) archivos de backend ($(@($archivos | Where-Object { !$_.base }).Count) nuevos), index y $(@($m.activos).Count) activos."
    }
    'Instalar' {
        Exigir-Autorizacion
        if (!$Id) { $Id = Get-Date -Format 'yyyyMMdd-HHmmss' }
        Verificar-Paquete
        Exigir-Base
        Exigir-Dependencias
        Comprobar-Base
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
        try { Verificar-Instalacion }
        catch { Write-Output "VERIFICACION_PENDIENTE: $($_.Exception.Message). Repita -Accion Verificar en unos minutos; si persiste, use -Accion Revertir." }
    }
    'Verificar' { Verificar-Instalacion }
    'Revertir' {
        Exigir-Autorizacion
        Verificar-Paquete
        if (!$Id) { $Id = Ultimo-Respaldo; Write-Output "RESPALDO_ELEGIDO $Id" }
        $bak = Ruta-Verificada (Join-Path $resguardos $Id)
        Verificar-Respaldo $bak
        Restaurar-Index $bak
        Detener-Faregas
        Restaurar-Backend $bak
        Iniciar-Faregas
        Write-Output "REVERSION_APROBADA respaldo=$bak. Backend e index vuelven a $(Version-De $index). La carpeta $($m.namespace) queda en disco sin uso. La base de datos no se toca: la version anterior funciona con la 023 instalada."
    }
}

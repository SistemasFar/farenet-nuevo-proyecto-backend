#requires -Version 5.1
## FAREGAS: almacen central de chips y de correlativos, hojas y stickers; correcciones de Conformidad; contacto por sede
## y en comprobantes; solicitud de rectificacion desde Solicitudes administrativas.
## Base exigida: FAREGAS_ESQUELA_DOCUMENTOS_PERFILES_FINAL instalado.
## Requiere la migracion 020 (carpeta SQL) aplicada antes por el DBA. Este script no ejecuta migraciones ni asigna permisos.
## La carga inicial de contactos es un paso aparte (PreverCarga y CargarContactos) con su propia autorizacion.
## Solo detiene el Node de FAREGAS (puerto 3001). No toca IIS, FARENET, FARECOM ni la instancia.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Prevalidar','Instalar','Verificar','PreverCarga','CargarContactos','Revertir')][string]$Accion,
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
$resguardos = Join-Path $raiz 'INSTALL\CONTACTOS_ALMACEN_CONFORMIDAD_RESPALDOS'
$clave = 'AUTORIZO_FAREGAS_CONTACTOS_ALMACEN_CENTRAL_CONFORMIDAD'
$claveCarga = 'AUTORIZO_CARGA_INICIAL_CONTACTOS_FAREGAS'
$shaManifiesto = '16E65033ABF57FA8D582C0EC126D8D1EA06B9E89598C84B88E5EF9D467D1870B'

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
    $tmp = Join-Path ([IO.Path]::GetDirectoryName($Destino)) ('.almacen-central-' + [guid]::NewGuid().ToString('N') + '.tmp')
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
# estado y previa son de solo lectura; cargar escribe y exige su clave.
function Herramienta([string]$Modo,[switch]$Exigir,[string]$Permiso) {
    $salida = @(& (Node-Faregas) $herramienta $raiz $Modo $Permiso)
    $codigo = $LASTEXITCODE
    $salida | ForEach-Object { Write-Host $_ }
    if ($Exigir -and $codigo -ne 0) { throw "HERRAMIENTA_NO_APROBADA: $Modo" }
    return $salida
}

$manifiesto = Join-Path $PSScriptRoot 'MANIFIESTO.json'
if ((Huella $manifiesto) -cne $shaManifiesto) { throw 'MANIFIESTO_NO_RECONOCIDO' }
$m = Get-Content -LiteralPath $manifiesto -Raw -Encoding UTF8 | ConvertFrom-Json
$herramienta = Join-Path $PSScriptRoot 'HERRAMIENTAS\faregas-paquete.cjs'
if ((Huella $herramienta) -cne $m.herramienta) { throw 'PAQUETE_MODIFICADO: faregas-paquete.cjs' }
$index = Join-Path $front 'index.html'
$indexNuevo = Join-Path $PSScriptRoot 'FRONTEND\index.html'
$activos = Join-Path $front ('assets\' + $m.namespace)
$archivos = @(foreach ($f in $m.backend) {
    [pscustomobject]@{ nombre=$f.ruta; destino=(Join-Path $back $f.ruta); origen=(Join-Path $PSScriptRoot ('BACKEND\' + $f.ruta)); copia=('BACKEND\' + $f.ruta); base=(!$f.esNuevo); basesTexto=@($f.basesTexto); nuevo=$f.nuevo }
})

function Es-Base($r,[string]$Ruta) {
    if (!$r.base) { return !(Test-Path -LiteralPath $Ruta) }
    if (!(Test-Path -LiteralPath $Ruta -PathType Leaf)) { return $false }
    # Base reconocida por contenido: no distingue finales de linea Windows/Unix ni la marca BOM.
    return (Huella-Texto $Ruta) -cin $r.basesTexto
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
# Solo lectura: lo instalado debe ser exactamente la version conocida (FAREGAS_ESQUELA_DOCUMENTOS_PERFILES_FINAL).
function Exigir-Base {
    if (@($archivos | Where-Object { !(Es-Nuevo $_) }).Count -eq 0 -and (Huella $index) -ceq $m.index.nuevo) { throw "YA_INSTALADO: use -Accion Verificar" }
    $malos = @($archivos | Where-Object { !(Es-Base $_ $_.destino) })
    foreach ($r in $malos) { Write-Host "NO_COINCIDE $($r.nombre)" }
    if ($malos.Count) { throw "VERSION_INSTALADA_NO_RECONOCIDA ($($malos.Count) de $($archivos.Count)): no se modifico nada" }
    if (!(Index-Base)) { throw "BASE_DISTINTA: $index no coincide con FAREGAS_ESQUELA_DOCUMENTOS_PERFILES_FINAL. No se modifico nada" }
    if (Test-Path -LiteralPath $activos) { Verificar-Activos $activos }
    [void](Ruta-Verificada (Join-Path $raiz 'INSTALL'))
}
# El cambio usa funciones y plantillas ya instaladas: si falta alguna, no se modifica nada.
function Exigir-Dependencias {
    $req = @(
        @('modules\faregas\services\faregas-acceso-sedes.service.js', 'tieneAccesoGlobal'),
        @('modules\faregas\services\faregas-correlativos-sede.service.js', 'bloquearSede'),
        @('modules\faregas\services\faregas-auditoria.service.js', 'contextoRequest', 'registrarEvento'),
        @('modules\faregas\services\faregas-comprobante-impreso.service.js', 'sede_telefono_snapshot', 'sede_correo_snapshot'),
        @('modules\faregas\middlewares\faregas-config-permissions.middleware.js', 'requireConfigEmpresasPerm')
    )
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
        if (Es-Base $r $r.destino) { continue }
        if ($r.base) { $c = Join-Path $Carpeta $r.copia; Reemplazar $c $r.destino $r.nuevo (Huella $c) }
        else { Remove-Item -LiteralPath (Ruta-Verificada $r.destino -Archivo) -Force }
    }
}
function Verificar-Respaldo([string]$Carpeta) {
    $copia = Join-Path $Carpeta 'index.html'
    $baseActual = Huella $copia
    if ($baseActual -cnotin @($m.index.bases.sha256)) { throw 'RESPALDO_INDEX_NO_RECONOCIDO' }
    if ((Huella $index) -cnotin @($baseActual, $m.index.nuevo)) { throw 'REVERSION_NO_SEGURA: index.html' }
    foreach ($r in $archivos) {
        if (!(Es-Base $r (Join-Path $Carpeta $r.copia))) { throw "RESPALDO_NO_RECONOCIDO: $($r.nombre)" }
        if (!(Es-Base $r $r.destino) -and !(Es-Nuevo $r)) { throw "REVERSION_NO_SEGURA: $($r.nombre)" }
    }
}
function Restaurar-Index([string]$Carpeta) {
    $copia = Ruta-Verificada (Join-Path $Carpeta 'index.html') -Archivo
    $h = Huella $index
    if ((Huella $copia) -cnotin @($m.index.bases.sha256)) { throw 'RESPALDO_INDEX_NO_RECONOCIDO' }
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
    [void](Herramienta 'estado' -Exigir)
    Exigir-Publicado '/' $m.index.nuevo
    Exigir-Publicado ('/assets/' + $m.namespace + '/' + $m.entrada.ruta) $m.entrada.sha256
    Exigir-Publicado ('/assets/' + $m.namespace + '/' + $m.estilos.ruta) $m.estilos.sha256
    Write-Output "FAREGAS_ALMACEN_CENTRAL_VERIFICADO $($archivos.Count)/$($archivos.Count). Salud 200. Sitio publica la version nueva."
}

switch ($Accion) {
    'Prevalidar' {
        Verificar-Paquete
        Exigir-Base
        Exigir-Dependencias
        [void](Get-ScheduledTask -TaskName $tarea)
        $p = Proceso-Faregas
        if ($p) { Write-Host "Node de FAREGAS en marcha: PID $($p.ProcessId)" } else { Write-Host 'AVISO: Node de FAREGAS no esta en marcha' }
        if (!(Salud-Correcta)) { Write-Host 'AVISO: FAREGAS no responde 200 ahora' }
        [void](Herramienta 'estado' -Exigir)
        Write-Output "PREVALIDACION_APROBADA $($archivos.Count) archivos de backend ($(@($archivos | Where-Object { !$_.base }).Count) nuevos), index y $(@($m.activos).Count) activos. La migracion 020 esta aplicada. No se asignan permisos."
    }
    'Instalar' {
        Exigir-Autorizacion
        if (!$Id) { $Id = Get-Date -Format 'yyyyMMdd-HHmmss' }
        Verificar-Paquete
        Exigir-Base
        Exigir-Dependencias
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
        try { Verificar-Instalacion }
        catch { Write-Output "VERIFICACION_PENDIENTE: $($_.Exception.Message). Repita -Accion Verificar en unos minutos; si persiste, use -Accion Revertir." }
    }
    'Verificar' { Verificar-Instalacion }
    'PreverCarga' {
        [void](Herramienta 'previa' -Exigir)
        Write-Output 'PREVISION_DE_CARGA_APROBADA. No se escribio nada.'
    }
    'CargarContactos' {
        if ($Autorizacion -cne $claveCarga) { throw 'FALTA_AUTORIZACION' }
        # Con la version anterior, editar una sede borraba su correo: primero se instala.
        Exigir-Nuevo
        [void](Herramienta 'cargar' -Exigir -Permiso $Autorizacion)
        Write-Output 'CARGA_DE_CONTACTOS_APROBADA. Repetirla no cambia las sedes ya cargadas ni las editadas por un administrador.'
    }
    'Revertir' {
        Exigir-Autorizacion
        if (!$Id) { $Id = Ultimo-Respaldo; Write-Output "RESPALDO_ELEGIDO $Id" }
        $bak = Ruta-Verificada (Join-Path $resguardos $Id)
        Verificar-Respaldo $bak
        # Los contactos cargados y las copias historicas quedan en sus columnas: la version anterior tambien las lee.
        Restaurar-Index $bak
        Detener-Faregas
        Restaurar-Backend $bak
        Iniciar-Faregas
        Write-Output "REVERSION_APROBADA respaldo=$bak. Backend e index vuelven a FAREGAS_ESQUELA_DOCUMENTOS_PERFILES_FINAL. La carpeta $($m.namespace) queda en disco sin uso. La migracion 020 y sus movimientos se conservan: la version anterior funciona con ella instalada, pero no muestra el almacen central. Los contactos de las sedes se conservan. AVISO: en la version anterior, editar una sede en Configuracion > Sedes borra su correo."
    }
}

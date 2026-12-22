#requires -Version 5.1
# Unificacion visual y uso desde celular de FAREGAS. Solo frontend: no detiene ni reinicia Node,
# no toca PostgreSQL, IIS, FARENET ni FARECOM.
[CmdletBinding()]
param(
 [Parameter(Mandatory)][ValidateSet('Prevalidar','Instalar','Verificar','Revertir')][string]$Accion,
 [ValidatePattern('^[a-zA-Z0-9_-]{1,50}$')][string]$Id,
 [string]$Autorizacion
)
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$raiz = 'C:\FAREGAS'
$salud = 'http://172.31.46.83:3001/api/health'
$sitio = 'https://faregas.farenet.net'
$front = Join-Path $raiz 'FRONTEND'
$back = Join-Path $raiz 'BACKEND'
$resguardos = Join-Path $raiz 'INSTALL\UNIFICACION_VISUAL_RESPALDOS'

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

function Exigir-Huella([string]$Archivo,[string]$Esperada) {
    if ((Huella $Archivo) -cne $Esperada) { throw "HUELLA_INESPERADA: $Archivo" }
}

function Salud-Correcta {
    try { return (Invoke-WebRequest -UseBasicParsing -Uri $salud -TimeoutSec 10).StatusCode -eq 200 } catch { return $false }
}

# Cambio atomico: o queda el archivo anterior completo o el nuevo completo.
function Reemplazar([string]$Origen,[string]$Destino,[string]$Antes,[string]$Despues) {
    $tmp = Join-Path ([IO.Path]::GetDirectoryName($Destino)) ('.unificacion-' + [guid]::NewGuid().ToString('N') + '.tmp')
    try {
        [IO.File]::Copy((Ruta-Verificada $Origen -Archivo),$tmp,$false)
        if ((Huella $tmp) -cne $Despues) { throw "HUELLA_CAMBIO_DURANTE_OPERACION: $Origen" }
        if ((Huella $Destino) -cne $Antes) { throw "HUELLA_CAMBIO_DURANTE_OPERACION: $Destino" }
        [IO.File]::Replace($tmp,$Destino,[NullString]::Value)
        if ((Huella $Destino) -cne $Despues) { throw "REEMPLAZO_NO_VERIFICADO: $Destino" }
    } finally {
        if (Test-Path -LiteralPath $tmp -PathType Leaf) { Remove-Item -LiteralPath $tmp -Force }
    }
}

$manifiesto = Join-Path $PSScriptRoot 'MANIFIESTO.json'
if ((Huella $manifiesto) -cne '4A99E56AB569F03639AB8FFC2E1952831145FEB67DB8B086969CEEABFC39373D') { throw 'MANIFIESTO_NO_RECONOCIDO' }
$m = Get-Content -LiteralPath $manifiesto -Raw -Encoding UTF8 | ConvertFrom-Json
$indice = Join-Path $front 'index.html'
$indiceNuevo = Join-Path $PSScriptRoot 'FRONTEND\index.html'
$activos = Join-Path $front ('assets\' + $m.namespace)
$activosBase = Join-Path $front ('assets\' + $m.base.namespace)

function Verificar-Activos([string]$Ruta,$Lista) {
    foreach ($a in $Lista) { Exigir-Huella (Join-Path $Ruta $a.ruta) $a.sha256 }
}
function Verificar-Paquete {
    Exigir-Huella $indiceNuevo $m.index.nuevo
    Verificar-Activos (Join-Path $PSScriptRoot 'FRONTEND\assets') $m.activos
}
# Solo lectura: lo instalado debe ser exactamente Excel Responsive.
function Exigir-Base {
    if ((Huella $indice) -ceq $m.index.nuevo) { throw 'YA_INSTALADO: use -Accion Verificar' }
    if ((Huella $indice) -cne $m.index.base) { throw "BASE_DISTINTA: $indice no es Excel Responsive. No se cambio nada" }
    Verificar-Activos $activosBase $m.base.activos
    Exigir-Huella (Join-Path $back $m.base.backend.ruta) $m.base.backend.sha256
    if (Test-Path -LiteralPath $activos) { Verificar-Activos $activos $m.activos }
    [void](Ruta-Verificada (Join-Path $raiz 'INSTALL'))
    if (!(Salud-Correcta)) { throw 'FAREGAS_3001_NO_DISPONIBLE' }
}
function Instalar-Activos {
    if (!(Test-Path -LiteralPath $activos)) {
        $temporal = $activos + '.' + [guid]::NewGuid().ToString('N')
        [void](Ruta-Verificada ([IO.Path]::GetDirectoryName($activos)))
        try {
            [void][IO.Directory]::CreateDirectory($temporal)
            foreach ($a in $m.activos) {
                $origen = Ruta-Verificada (Join-Path $PSScriptRoot ('FRONTEND\assets\' + $a.ruta)) -Archivo
                $destino = Join-Path $temporal $a.ruta
                [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destino))
                [IO.File]::Copy($origen,$destino,$false)
            }
            Verificar-Activos $temporal $m.activos
            [IO.Directory]::Move($temporal,$activos)
        } finally {
            if (Test-Path -LiteralPath $temporal) { Remove-Item -LiteralPath $temporal -Recurse -Force }
        }
    }
    Verificar-Activos $activos $m.activos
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
function Exigir-Autorizacion {
    if (!$Id -or $Autorizacion -cne 'AUTORIZO_FAREGAS_UNIFICACION_VISUAL') { throw 'FALTA_ID_O_AUTORIZACION' }
}

switch ($Accion) {
    'Prevalidar' {
        Verificar-Paquete
        Exigir-Base
        Write-Output 'PREVALIDACION_APROBADA'
    }
    'Instalar' {
        Exigir-Autorizacion
        Verificar-Paquete
        Exigir-Base
        $copia = Join-Path $resguardos $Id
        if (Test-Path -LiteralPath $copia) { throw 'ID_DE_RESPALDO_REPETIDO' }
        if (Test-Path -LiteralPath $resguardos) { [void](Ruta-Verificada $resguardos) }
        [void][IO.Directory]::CreateDirectory($copia)
        $respaldo = Join-Path $copia 'index.html'
        [IO.File]::Copy((Ruta-Verificada $indice -Archivo),$respaldo,$false)
        Exigir-Huella $respaldo $m.index.base
        # Los archivos nuevos van en su propia carpeta; el indice se cambia al final.
        Instalar-Activos
        try {
            Reemplazar $indiceNuevo $indice $m.index.base $m.index.nuevo
            if (!(Salud-Correcta)) { throw 'FAREGAS_3001_NO_DISPONIBLE' }
        } catch {
            $fallo = $_.Exception.Message
            try { if ((Huella $indice) -ceq $m.index.nuevo) { Reemplazar $respaldo $indice $m.index.nuevo $m.index.base }; Exigir-Huella $indice $m.index.base }
            catch { throw "RESTAURACION_PENDIENTE: $fallo. $($_.Exception.Message). Respaldo: $copia" }
            throw "INSTALACION_FALLIDA_Y_RESTAURADA: $fallo"
        }
        Write-Output "INSTALACION_APROBADA $Id"
    }
    'Verificar' {
        Exigir-Huella $indice $m.index.nuevo
        Verificar-Activos $activos $m.activos
        Exigir-Huella (Join-Path $back $m.base.backend.ruta) $m.base.backend.sha256
        if (!(Salud-Correcta)) { throw 'FAREGAS_3001_NO_DISPONIBLE' }
        Exigir-Publicado '/' $m.index.nuevo
        Exigir-Publicado ('/assets/' + $m.namespace + '/' + $m.entrada.ruta) $m.entrada.sha256
        Exigir-Publicado ('/assets/' + $m.namespace + '/' + $m.estilos.ruta) $m.estilos.sha256
        Write-Output 'FAREGAS_UNIFICACION_VISUAL_VERIFICADO'
    }
    'Revertir' {
        Exigir-Autorizacion
        $respaldo = Ruta-Verificada (Join-Path $resguardos "$Id\index.html") -Archivo
        Exigir-Huella $respaldo $m.index.base
        Verificar-Activos $activosBase $m.base.activos
        $actual = Huella $indice
        if ($actual -ceq $m.index.base) { Write-Output 'REVERSION_APROBADA: ya estaba Excel Responsive'; break }
        if ($actual -cne $m.index.nuevo) { throw "REVERSION_NO_SEGURA: $indice cambio despues de instalar" }
        Reemplazar $respaldo $indice $m.index.nuevo $m.index.base
        if (!(Salud-Correcta)) { throw 'REVERTIDO, PERO FAREGAS_3001_NO_DISPONIBLE' }
        Write-Output 'REVERSION_APROBADA: volvio Excel Responsive'
    }
}

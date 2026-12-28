#requires -Version 5.1
## FAREGAS: el dueno principal del certificado lleva solo el nombre. Solo frontend, sin migraciones.
## Base exigida: FAREGAS_REDISENO_VISUAL_FINAL instalada.
## No detiene ningun servicio. No toca el backend, la base de datos, IIS, FARENET, FARECOM ni la instancia.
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
$sitio = 'https://faregas.farenet.net'
$front = Join-Path $raiz 'FRONTEND'
$resguardos = Join-Path $raiz 'INSTALL\DUENO_NOMBRE_RESPALDOS'
$clave = 'AUTORIZO_FAREGAS_DUENO_NOMBRE'
$shaManifiesto = '37EB3E41D4879B1C8DDF4BF4260EBBF1C779E3A353618A3CB7069B29F0D01099'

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
# Cambio atomico: o queda el archivo anterior completo o el nuevo completo.
function Reemplazar([string]$Origen,[string]$Destino,[string]$Antes,[string]$Despues) {
    $tmp = Join-Path ([IO.Path]::GetDirectoryName($Destino)) ('.dueno-' + [guid]::NewGuid().ToString('N') + '.tmp')
    try {
        [IO.File]::Copy((Ruta-Verificada $Origen -Archivo),$tmp,$false)
        if ((Huella $tmp) -cne $Despues) { throw "HUELLA_CAMBIO_DURANTE_OPERACION: $Destino" }
        if ((Huella $Destino) -cne $Antes) { throw "HUELLA_CAMBIO_DURANTE_OPERACION: $Destino" }
        [IO.File]::Replace($tmp,$Destino,[NullString]::Value)
        if ((Huella $Destino) -cne $Despues) { throw "REEMPLAZO_NO_VERIFICADO: $Destino" }
    } finally {
        if (Test-Path -LiteralPath $tmp -PathType Leaf) { Remove-Item -LiteralPath $tmp -Force }
    }
}
$manifiesto = Join-Path $PSScriptRoot 'MANIFIESTO.json'
if ((Huella $manifiesto) -cne $shaManifiesto) { throw 'MANIFIESTO_NO_RECONOCIDO' }
$m = Get-Content -LiteralPath $manifiesto -Raw -Encoding UTF8 | ConvertFrom-Json
$index = Join-Path $front 'index.html'
$indexNuevo = Join-Path $PSScriptRoot 'FRONTEND\index.html'
$activos = Join-Path $front ('assets\' + $m.namespace)

function Verificar-Activos([string]$Carpeta) {
    [void](Ruta-Verificada $Carpeta)
    foreach ($a in $m.activos) { if ((Huella (Join-Path $Carpeta $a.ruta)) -cne $a.sha256) { throw "ACTIVO_NO_RECONOCIDO: $($a.ruta)" } }
}
function Verificar-Paquete {
    if ((Huella $indexNuevo) -cne $m.index.nuevo) { throw 'PAQUETE_MODIFICADO: index.html' }
    Verificar-Activos (Join-Path $PSScriptRoot 'FRONTEND\assets')
}
# Solo lectura: el sitio instalado debe ser exactamente el de la entrega anterior.
function Exigir-Base {
    $h = Huella $index
    if ($h -ceq $m.index.nuevo) { throw 'YA_INSTALADO: use -Accion Verificar' }
    if ($h -cne $m.index.base) { throw "VERSION_INSTALADA_NO_RECONOCIDA: $index no es de $($m.requiere). No se modifico nada" }
    if (Test-Path -LiteralPath $activos) { Verificar-Activos $activos }
    [void](Ruta-Verificada (Join-Path $raiz 'INSTALL'))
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
    if ((Huella $index) -cne $m.index.nuevo) { throw 'INDEX_NO_ES_EL_NUEVO' }
    Verificar-Activos $activos
    Exigir-Publicado '/' $m.index.nuevo
    foreach ($a in @($m.entrada, $m.estilos, $m.formulario)) { Exigir-Publicado ('/assets/' + $m.namespace + '/' + $a.ruta) $a.sha256 }
    Write-Output "FAREGAS_DUENO_NOMBRE_VERIFICADO index y $(@($m.activos).Count) activos. El sitio publica la version nueva."
}

switch ($Accion) {
    'Prevalidar' {
        Verificar-Paquete
        Exigir-Base
        Write-Output "PREVALIDACION_APROBADA index y $(@($m.activos).Count) activos. No se modifico nada."
    }
    'Instalar' {
        Exigir-Autorizacion
        if (!$Id) { $Id = Get-Date -Format 'yyyyMMdd-HHmmss' }
        Verificar-Paquete
        Exigir-Base
        $bak = Join-Path $resguardos $Id
        if (Test-Path -LiteralPath $bak) { throw 'ID_DE_RESPALDO_REPETIDO' }
        [void][IO.Directory]::CreateDirectory($bak)
        [void](Ruta-Verificada $bak)
        $copia = Join-Path $bak 'index.html'
        [IO.File]::Copy((Ruta-Verificada $index -Archivo),$copia,$false)
        if ((Huella $copia) -cne $m.index.base) { throw 'RESPALDO_NO_VERIFICADO: index.html' }
        # La carpeta nueva no la usa nadie hasta cambiar index.html, que es el ultimo paso.
        Instalar-Activos
        Reemplazar $indexNuevo $index $m.index.base $m.index.nuevo
        Write-Output "INSTALACION_APROBADA. Id para revertir: $Id"
        try { Verificar-Instalacion }
        catch { Write-Output "VERIFICACION_PENDIENTE: $($_.Exception.Message). Repita -Accion Verificar en unos minutos; si persiste, use -Accion Revertir." }
    }
    'Verificar' { Verificar-Instalacion }
    'Revertir' {
        Exigir-Autorizacion
        if (!$Id) { $Id = Ultimo-Respaldo; Write-Output "RESPALDO_ELEGIDO $Id" }
        $copia = Ruta-Verificada (Join-Path (Join-Path $resguardos $Id) 'index.html') -Archivo
        if ((Huella $copia) -cne $m.index.base) { throw 'RESPALDO_NO_RECONOCIDO: index.html' }
        $h = Huella $index
        if ($h -ceq $m.index.base) { Write-Output 'YA_ESTABA_REVERTIDO'; return }
        if ($h -cne $m.index.nuevo) { throw "REVERSION_NO_SEGURA: $index cambio despues de instalar" }
        Reemplazar $copia $index $m.index.nuevo $m.index.base
        Write-Output "REVERSION_APROBADA respaldo=$Id. El sitio vuelve a $($m.requiere). La carpeta $($m.namespace) queda en disco sin uso."
    }
}

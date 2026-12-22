[CmdletBinding()]
param(
    [ValidateSet('Preparar','Revertir')]
    [string]$Accion = 'Preparar',
    [switch]$Autorizar,
    [string]$PaqueteDir = 'C:\FAREGAS\INSTALL\NUBEFACT_DEMO_OPERATIVO',
    [string]$ZipOperativo = 'C:\FAREGAS\INSTALL\FAREGAS_NUBEFACT_DEMO_OPERATIVO_AWS.zip',
    [string]$NodeExe = 'C:\FAREGAS\RUNTIME\node\node-v22.23.5-win-x64\node.exe',
    [string]$CaRuta = 'C:\FAREGAS\DEMO\CONFIG\rds-ca-qa.pem',
    [string]$SedeQa = ''
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# Huellas certificadas (no se modifican ZIPs ni manifiestos)
$SHA_ZIP_OPERATIVO = 'C39A16015BD309BF391B09E24C1018D95D76035BB1254712125701E1899A0A78'
$SHA_MANIFIESTO    = '0A604D11F14E3EA1774821F0D7D8AAFB8962261BB1AF28A9A32F6BDC485F8764'
$SHA_VALIDADOR_OLD = 'C565D1A2E8E01C6894C875B0AC7F7371D58003B6B505A266B437DD7132264765'
$SHA_VALIDADOR_NEW = '87AD69016FC085033AE8B346EE36B8F1758184F8A30AD635C2E785EA7301AB07'
$SHA_DATABASE_AWS  = '132C87344D64265D7D6ACFBDC37553801C44988D006C6EC39E980FC33064E333'

$qaRoot       = 'C:\FAREGAS\DEMO'
$qaBackend    = Join-Path $qaRoot 'BACKEND'
$qaConfigDir  = Join-Path $qaRoot 'CONFIG'
$qaEnvFile    = Join-Path $qaConfigDir 'nubefact-demo.env'
$qaValConfig  = Join-Path $qaBackend 'config'
$qaValidador  = Join-Path $qaValConfig 'environment-validator.js'
$qaRespaldo   = Join-Path $qaValConfig 'environment-validator.pre-demo.js.bak'
$qaLauncher   = Join-Path $qaRoot 'Iniciar-FaregasDemo.cjs'
$qaEnvExample = Join-Path $qaRoot 'faregas-demo.env.example'

function Get-Sha([string]$Path) {
    if (!(Test-Path -LiteralPath $Path -PathType Leaf)) { throw "Falta archivo requerido: $Path" }
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash
}

function Assert-Sha([string]$Path,[string]$Expected,[string]$Etiqueta) {
    $actual = Get-Sha $Path
    if ($actual -ne $Expected) {
        throw "SHA256_NO_COINCIDE [$Etiqueta] | $Path | actual=$actual | esperado=$Expected"
    }
}

function Assert-NoReparsePoint([string]$Path) {
    $item = Get-Item -LiteralPath $Path -Force -ErrorAction Stop
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw "Ruta enlazada (ReparsePoint) no permitida: $Path"
    }
}

function Assert-Port3101Free {
    $listeners = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object LocalPort -eq 3101)
    if ($listeners.Count -gt 0) {
        throw 'El puerto DEMO 3101 está en uso. Detenga únicamente el proceso DEMO (puerto 3101) antes de continuar.'
    }
}

function Verify-DatabaseAwsSafe([string]$BackendPath,[string]$NodePath,[string]$ExpectedSha) {
    # Comprobación corregida del falso positivo de require('fs') en config/database.js de AWS:
    # - Permite únicamente lectura vía fachada read-only de fs/path (bloquea cualquier escritura).
    # - Mantiene intactos los controles: ruta física, SHA-256 exacto, pg 8.21.0,
    #   FAREGAS_DB_ENABLED (undefined->true, 'false'->false), parámetros del Pool y TLS estricto.
    $tmpProbe = Join-Path ([IO.Path]::GetTempPath()) ('fg-verify-db-' + [guid]::NewGuid().ToString('N') + '.cjs')
    $probeJs = @'
'use strict';
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');
const vm = require('node:vm');

const raizObjetivo = process.argv[2];
const shaEsperado = process.argv[3];
const perfilSintetico = Object.freeze({
    DB_NAME: 'faregas_demo_verificacion',
    DB_HOST: 'postgres-qa.example.invalid',
    DB_PORT: '5432',
    DB_USER: 'faregas_demo_qa',
    DB_PASSWORD: 'solo-prueba',
    NODE_ENV: 'development',
    PGSSLMODE: 'verify-full'
});

function falla(etapa, msg) {
    const e = new Error(msg);
    e.etapa = etapa;
    return e;
}

const fsSoloLectura = Object.freeze({
    existsSync: (...a) => fs.existsSync(...a),
    readFileSync: (...a) => fs.readFileSync(...a),
    statSync: (...a) => fs.statSync(...a),
    lstatSync: (...a) => fs.lstatSync(...a),
    realpathSync: (...a) => fs.realpathSync(...a),
    constants: fs.constants,
    writeFileSync() { throw falla('ESCRITURA_FS_PROHIBIDA', 'database.js intentó escribir en disco.'); },
    appendFileSync() { throw falla('ESCRITURA_FS_PROHIBIDA', 'database.js intentó escribir en disco.'); },
    unlinkSync() { throw falla('ESCRITURA_FS_PROHIBIDA', 'database.js intentó eliminar archivos.'); },
    rmSync() { throw falla('ESCRITURA_FS_PROHIBIDA', 'database.js intentó eliminar archivos.'); }
});

function comprobarPool(codigo, Client, archivo, bandera) {
    const env = { ...perfilSintetico };
    if (bandera !== undefined) env.FAREGAS_DB_ENABLED = bandera;
    let opciones;
    class PoolSinRed {
        constructor(cfg) { opciones = cfg; }
        on() {}
        connect() { throw falla('CONEXION_NO_PERMITIDA', 'database.js intentó conectar a red durante la carga.'); }
        query(sql) {
            if (sql !== 'SELECT NOW()') throw falla('QUERY_INESPERADA', `Query inesperada al cargar: ${String(sql)}`);
        }
    }
    const modulo = { exports: {} };
    try {
        vm.runInNewContext(codigo, {
            module: modulo,
            exports: modulo.exports,
            __dirname: path.dirname(archivo),
            __filename: archivo,
            Buffer,
            require(id) {
                if (id === './env-loader') return {};
                if (id === 'pg') return { Pool: PoolSinRed };
                if (id === 'fs' || id === 'node:fs') return fsSoloLectura;
                if (id === 'path' || id === 'node:path') return path;
                throw falla('DEPENDENCIA_INESPERADA', `require no autorizado en database.js: ${id}`);
            },
            process: { env, nextTick: process.nextTick, cwd: () => path.dirname(path.dirname(archivo)) },
            console: { error() {}, log() {}, warn() {} }
        }, { timeout: 1500, contextCodeGeneration: { strings: false, wasm: false } });
    } catch (err) {
        if (err.etapa) throw err;
        throw falla('EJECUCION_MODULO', `Error al cargar database.js (bandera=${String(bandera)}): ${err.message}`);
    }

    if (!opciones || typeof opciones !== 'object') {
        throw falla('CONTRATO_POOL', 'database.js no instanció Pool con objeto de configuración.');
    }
    if (opciones.connectionString) {
        throw falla('CONTRATO_POOL', 'database.js utiliza connectionString en lugar de parámetros discretos.');
    }

    let sslModo = 'PGSSLMODE_VERIFY_FULL';
    if (opciones.ssl === false) {
        throw falla('TLS_DEBILITADO', 'database.js deshabilita explícitamente ssl=false.');
    }
    if (typeof opciones.ssl === 'object' && opciones.ssl !== null) {
        if (opciones.ssl.rejectUnauthorized === false) {
            throw falla('TLS_DEBILITADO', 'database.js fija ssl.rejectUnauthorized=false (debilita verify-full).');
        }
        sslModo = 'SSL_OBJETO_SEGURO';
    } else if (opciones.ssl === true) {
        sslModo = 'SSL_TRUE';
    } else if (opciones.ssl !== undefined) {
        throw falla('TLS_INESPERADO', `Valor opciones.ssl inesperado: ${typeof opciones.ssl}`);
    }

    const anterior = process.env.PGSSLMODE;
    process.env.PGSSLMODE = 'verify-full';
    let parametros;
    try {
        parametros = new Client(opciones).connectionParameters;
    } finally {
        if (anterior === undefined) delete process.env.PGSSLMODE;
        else process.env.PGSSLMODE = anterior;
    }

    if (parametros.database !== perfilSintetico.DB_NAME) throw falla('CONTRATO_POOL', 'database no coincide.');
    if (parametros.host !== perfilSintetico.DB_HOST) throw falla('CONTRATO_POOL', 'host no coincide.');
    if (parametros.user !== perfilSintetico.DB_USER) throw falla('CONTRATO_POOL', 'user no coincide.');
    if (parametros.port !== Number(perfilSintetico.DB_PORT)) throw falla('CONTRATO_POOL', 'port no coincide.');
    if (!parametros.ssl) throw falla('TLS_VERIFY_FULL', 'Con PGSSLMODE=verify-full el cliente pg no habilitó TLS.');
    if (typeof modulo.exports.faregasDbEnabled !== 'boolean') {
        throw falla('CONTRATO_POOL', 'pool.faregasDbEnabled debe ser boolean.');
    }
    return { enabled: modulo.exports.faregasDbEnabled, sslModo };
}

try {
    const raiz = fs.realpathSync(raizObjetivo);
    if (path.normalize(raiz).toLowerCase() !== path.normalize(raizObjetivo).toLowerCase()) {
        throw falla('RUTA', `Ruta enlazada: ${raizObjetivo} -> ${raiz}`);
    }
    const esperadoArch = path.join(raiz, 'config', 'database.js');
    const archivo = fs.realpathSync(esperadoArch);
    if (archivo.toLowerCase() !== esperadoArch.toLowerCase()) {
        throw falla('RUTA', `database.js enlazado: ${esperadoArch} -> ${archivo}`);
    }
    const fuente = fs.readFileSync(archivo);
    const shaActual = createHash('sha256').update(fuente).digest('hex').toUpperCase();
    if (shaActual !== shaEsperado) {
        throw falla('HUELLA_SHA256', `actual=${shaActual}, esperado=${shaEsperado}`);
    }
    const desdeBackend = createRequire(path.join(raiz, 'package.json'));
    const versionPg = desdeBackend('pg/package.json').version;
    if (versionPg !== '8.21.0') {
        throw falla('DRIVER_PG', `actual=${versionPg}, esperada=8.21.0`);
    }
    const { Client } = desdeBackend('pg');
    const codigo = fuente.toString('utf8');
    const rUndef = comprobarPool(codigo, Client, archivo, undefined);
    if (rUndef.enabled !== true) throw falla('CONTRATO_POOL_UNDEFINED', `esperado=true, actual=${rUndef.enabled}`);
    const rFalse = comprobarPool(codigo, Client, archivo, 'false');
    if (rFalse.enabled !== false) throw falla('CONTRATO_POOL_FALSE', `esperado=false, actual=${rFalse.enabled}`);
    const rTrue = comprobarPool(codigo, Client, archivo, 'true');
    assert.equal(typeof rTrue.enabled, 'boolean');
    console.log(
        `DATABASE_AWS_OK | sha256=${shaActual.slice(0, 12)}... | pg=${versionPg} | ` +
        `FAREGAS_DB_ENABLED(ausente=${rUndef.enabled}, false=${rFalse.enabled}, true=${rTrue.enabled}) | ` +
        `tls=${rUndef.sslModo} | fs=solo_lectura_verificado`
    );
} catch (err) {
    console.error(`RECHAZADO [${err?.etapa || 'ERROR'}]: ${err?.message || 'Error inesperado'}`);
    process.exitCode = 1;
}
'@
    Set-Content -LiteralPath $tmpProbe -Value $probeJs -Encoding UTF8
    try {
        $out = @(& $NodePath $tmpProbe $BackendPath $ExpectedSha 2>&1)
        if ($LASTEXITCODE -ne 0) {
            throw "Verificación de config/database.js rechazada: $($out -join ' ')"
        }
        Write-Host ($out -join "`n")
    } finally {
        if (Test-Path -LiteralPath $tmpProbe) { Remove-Item -LiteralPath $tmpProbe -Force }
    }
}

function Parse-DotEnvFile([string]$Path) {
    $map = @{}
    foreach ($line in Get-Content -LiteralPath $Path -Encoding UTF8) {
        $t = $line.Trim()
        if ($t -eq '' -or $t.StartsWith('#')) { continue }
        $idx = $t.IndexOf('=')
        if ($idx -lt 1) { continue }
        $k = $t.Substring(0, $idx).Trim()
        $v = $t.Substring($idx + 1).Trim().Trim('"').Trim("'")
        $map[$k] = $v
    }
    return $map
}

# ============================================================================
# ACCIÓN: REVERTIR (EXCLUSIVAMENTE COPIA DEMO C:\FAREGAS\DEMO)
# ============================================================================
if ($Accion -eq 'Revertir') {
    if (!$Autorizar) { throw 'Se requiere -Autorizar para revertir C:\FAREGAS\DEMO.' }
    foreach ($r in 'C:\FAREGAS', $qaRoot, $qaBackend, $qaValConfig, $qaValidador, $qaRespaldo) {
        Assert-NoReparsePoint $r
    }
    Assert-Port3101Free
    Assert-Sha $qaRespaldo $SHA_VALIDADOR_OLD 'Respaldo validador DEMO'
    $actual = Get-Sha $qaValidador
    if ($actual -notin @($SHA_VALIDADOR_NEW, $SHA_VALIDADOR_OLD)) {
        throw "El validador en C:\FAREGAS\DEMO presenta cambios externos no autorizados: $actual"
    }
    Copy-Item -LiteralPath $qaRespaldo -Destination $qaValidador -Force
    Assert-Sha $qaValidador $SHA_VALIDADOR_OLD 'Validador DEMO restaurado'
    Write-Host 'REVERSION_DEMO_OK: C:\FAREGAS\DEMO\BACKEND\config\environment-validator.js restaurado a su versión base. Producción (C:\FAREGAS\BACKEND, puerto 3001, IIS y base inspeccion) intacta.'
    return
}

# ============================================================================
# ACCIÓN: PREPARAR (PASOS 1 A 8 EN UN ÚNICO FLUJO CONTROLADO)
# ============================================================================
Write-Host '=== [1/6] Verificación de integridad del ZIP y manifiesto (sin modificar manifiestos) ==='
if (Test-Path -LiteralPath $ZipOperativo -PathType Leaf) {
    Assert-Sha $ZipOperativo $SHA_ZIP_OPERATIVO 'ZIP operativo'
    Write-Host "ZIP operativo verificado: $ZipOperativo ($($SHA_ZIP_OPERATIVO.Substring(0,12))...)"
} else {
    Write-Warning "ZIP no encontrado en $ZipOperativo; se verificará integridad directamente sobre el manifiesto en $PaqueteDir."
}
$manPath = Join-Path $PaqueteDir 'MANIFIESTO.json'
Assert-Sha $manPath $SHA_MANIFIESTO 'MANIFIESTO.json'
$manifest = Get-Content -LiteralPath $manPath -Raw -Encoding UTF8 | ConvertFrom-Json
foreach ($item in $manifest.archivos) {
    $full = Join-Path $PaqueteDir ($item.ruta -replace '/', '\')
    Assert-Sha $full $item.sha256 "Paquete/$($item.ruta)"
}
Write-Host "Manifiesto y $($manifest.archivos.Count) archivos del paquete verificados bit a bit."

Write-Host '=== [2/6] Verificación de compatibilidad del backend DEMO + database.js AWS (con fs solo lectura) ==='
foreach ($r in 'C:\FAREGAS', $qaRoot, $qaBackend, $qaValConfig, $qaValidador) {
    Assert-NoReparsePoint $r
}
if (!(Test-Path -LiteralPath $NodeExe -PathType Leaf)) {
    throw "No se encontró Node.js autorizado en: $NodeExe"
}
$compat = Get-Content -LiteralPath (Join-Path $PaqueteDir 'COMPATIBILIDAD.json') -Raw -Encoding UTF8 | ConvertFrom-Json
foreach ($item in $compat.archivosBackend) {
    $dest = Join-Path $qaBackend ($item.ruta -replace '/', '\')
    Assert-NoReparsePoint $dest
    Assert-Sha $dest $item.sha256 "Compatibilidad/$($item.ruta)"
}
Verify-DatabaseAwsSafe $qaBackend $NodeExe $SHA_DATABASE_AWS
Write-Host 'Compatibilidad 9/9 del backend DEMO confirmada (config/database.js AWS conservado).'

Write-Host '=== [3/6] Instalación del validador corregido exclusivamente en C:\FAREGAS\DEMO ==='
$nuevoVal = Join-Path $PaqueteDir 'config\environment-validator.js'
$shaValActual = Get-Sha $qaValidador
if ($shaValActual -eq $SHA_VALIDADOR_NEW) {
    Write-Host 'El validador corregido ya está instalado y verificado en C:\FAREGAS\DEMO\BACKEND\config\environment-validator.js.'
} elseif ($shaValActual -eq $SHA_VALIDADOR_OLD) {
    if (!$Autorizar) {
        throw 'Base DEMO lista para instalar el validador corregido. Re-ejecute con -Autorizar para aplicar exclusivamente en C:\FAREGAS\DEMO.'
    }
    Assert-Port3101Free
    & $NodeExe --check $nuevoVal
    if ($LASTEXITCODE -ne 0) { throw 'Error de sintaxis en config/environment-validator.js.' }
    & $NodeExe --check (Join-Path $PaqueteDir 'Iniciar-FaregasDemo.cjs')
    if ($LASTEXITCODE -ne 0) { throw 'Error de sintaxis en Iniciar-FaregasDemo.cjs.' }

    if (Test-Path -LiteralPath $qaRespaldo) {
        Assert-Sha $qaRespaldo $SHA_VALIDADOR_OLD 'Respaldo previo existente'
    } else {
        Copy-Item -LiteralPath $qaValidador -Destination $qaRespaldo
        Assert-Sha $qaRespaldo $SHA_VALIDADOR_OLD 'Respaldo creado'
    }
    Copy-Item -LiteralPath $nuevoVal -Destination $qaValidador -Force
    Assert-Sha $qaValidador $SHA_VALIDADOR_NEW 'Validador instalado'
    Write-Host 'Validador corregido instalado en C:\FAREGAS\DEMO\BACKEND\config\environment-validator.js (respaldo verificado).'
} else {
    throw "Validador inesperado en C:\FAREGAS\DEMO: $shaValActual"
}

if ($Autorizar) {
    Copy-Item -LiteralPath (Join-Path $PaqueteDir 'Iniciar-FaregasDemo.cjs') -Destination $qaLauncher -Force
    Copy-Item -LiteralPath (Join-Path $PaqueteDir 'faregas-demo.env.example') -Destination $qaEnvExample -Force
    Assert-Sha $qaLauncher (Get-Sha (Join-Path $PaqueteDir 'Iniciar-FaregasDemo.cjs')) 'Iniciar-FaregasDemo.cjs'
    Assert-Sha $qaEnvExample (Get-Sha (Join-Path $PaqueteDir 'faregas-demo.env.example')) 'faregas-demo.env.example'
} elseif (!(Test-Path -LiteralPath $qaLauncher) -or !(Test-Path -LiteralPath $qaEnvExample)) {
    throw 'Falta copiar Iniciar-FaregasDemo.cjs y faregas-demo.env.example a C:\FAREGAS\DEMO. Re-ejecute con -Autorizar.'
}

Write-Host '=== [4/6] Preparación e inspección sin secretos de C:\FAREGAS\DEMO\CONFIG\nubefact-demo.env ==='
if (!(Test-Path -LiteralPath $qaConfigDir)) {
    if (!$Autorizar) { throw "No existe $qaConfigDir. Re-ejecute con -Autorizar para prepararlo." }
    New-Item -ItemType Directory -Path $qaConfigDir -Force | Out-Null
}
if (!(Test-Path -LiteralPath $qaEnvFile)) {
    if (!$Autorizar) { throw "No existe $qaEnvFile. Re-ejecute con -Autorizar para crearlo desde la plantilla." }
    Copy-Item -LiteralPath $qaEnvExample -Destination $qaEnvFile
    Write-Host "Plantilla creada sin secretos en: $qaEnvFile (emisión deshabilitada por defecto)."
} else {
    Write-Host "Perfil existente conservado sin sobrescribir: $qaEnvFile"
}

$envMap = Parse-DotEnvFile $qaEnvFile
$templateMap = Parse-DotEnvFile $qaEnvExample

# Validar invariantes de seguridad sin exponer valores sensibles
$erroresSeguridad = @()
if ($envMap['DB_NAME'] -eq 'inspeccion') { $erroresSeguridad += 'DB_NAME no puede ser inspeccion.' }
if ($envMap['FAREGAS_NUBEFACT_DEMO_ONLY'] -ne 'true') { $erroresSeguridad += 'FAREGAS_NUBEFACT_DEMO_ONLY debe ser true.' }
foreach ($flagOff in @('NUBEFACT_ENVIAR_SUNAT','NUBEFACT_ENVIAR_CLIENTE','NUBEFACT_PRODUCTION_CONFIRMED','NUBEFACT_SIMULATION_ENABLED')) {
    if ($envMap[$flagOff] -ne 'false') { $erroresSeguridad += "$flagOff debe permanecer en false." }
}
if ($erroresSeguridad.Count -gt 0) {
    throw ("BLOQUEO_SEGURIDAD_PERFIL: " + ($erroresSeguridad -join ' | '))
}

Write-Host '=== [5/6] Verificación de infraestructura PostgreSQL DEMO, emisor y 4 series V2 ==='
$faltantesPg = @()
foreach ($k in @('DB_NAME','FAREGAS_NUBEFACT_DEMO_DATABASE','DB_HOST','DB_PORT','DB_USER','DB_PASSWORD')) {
    $v = if ($envMap.ContainsKey($k)) { $envMap[$k] } else { '' }
    if ([string]::IsNullOrWhiteSpace($v)) { $faltantesPg += $k }
}
if ($envMap.ContainsKey('DB_NAME') -and $envMap['DB_NAME'] -notmatch '^faregas_demo(?:_[a-z0-9_]+)?$') {
    $faltantesPg += 'DB_NAME(debe iniciar con faregas_demo)'
}
if ($envMap.ContainsKey('DB_USER') -and $envMap['DB_USER'] -notmatch '^faregas_demo_[a-z0-9_]+$') {
    $faltantesPg += 'DB_USER(debe ser rol dedicado faregas_demo_*)'
}
if (!(Test-Path -LiteralPath $CaRuta -PathType Leaf)) {
    $faltantesPg += "Archivo CA RDS PEM ausente ($CaRuta)"
}
if ([string]::IsNullOrWhiteSpace($SedeQa)) {
    $faltantesPg += 'Parámetro -SedeQa (clave de sede QA en la base faregas_demo_*)'
}

if ($faltantesPg.Count -gt 0) {
    Write-Warning '========================================================================'
    Write-Warning 'DETENIDO — BLOQUEO EXTERNO DE INFRAESTRUCTURA POSTGRESQL DEMO'
    Write-Warning 'El validador corregido y el perfil base en C:\FAREGAS\DEMO quedaron listos y la emisión permanece BLOQUEADA.'
    Write-Warning ("Falta proporcionar únicamente: " + ($faltantesPg -join ', '))
    Write-Warning 'No se modificó C:\FAREGAS\BACKEND, prevalidacion.env, IIS ni la base inspeccion.'
    Write-Warning '========================================================================'
    return
}

$faltantesCred = @()
foreach ($k in @('JWT_SECRET_FAREGAS','FAREGAS_NUBEFACT_DEMO_FAREGAS_API_URL','FAREGAS_NUBEFACT_DEMO_FAREGAS_TOKEN','FAREGAS_NUBEFACT_DEMO_FAREGAS_RUC')) {
    $v = if ($envMap.ContainsKey($k)) { $envMap[$k] } else { '' }
    if ([string]::IsNullOrWhiteSpace($v)) { $faltantesCred += $k }
}
if ($faltantesCred.Count -gt 0) {
    Write-Warning '========================================================================'
    Write-Warning 'DETENIDO — FALTAN CREDENCIALES PRIVADAS EN nubefact-demo.env'
    Write-Warning ("Complete privadamente en $qaEnvFile (sin mostrar secretos): " + ($faltantesCred -join ', '))
    Write-Warning 'La emisión permanece BLOQUEADA hasta completar esas variables y volver a ejecutar este script.'
    Write-Warning '========================================================================'
    return
}

# Ejecutar prevalidación real contra PostgreSQL DEMO (solo lectura + TLS verify-full + emisor RUC + 4 series V2)
$preOut = @(& $NodeExe $qaLauncher --prevalidar $CaRuta $SedeQa 2>&1)
$preCode = $LASTEXITCODE
Write-Host ($preOut -join "`n")
if ($preCode -ne 0) {
    throw "Prevalidación PostgreSQL DEMO rechazada (código=$preCode). La emisión permanece BLOQUEADA."
}
if (($preOut -join ' ') -match 'seriesV2=PENDIENTES:') {
    Write-Warning 'DETENIDO — FALTAN SERIES V2 DEMO EN LA BASE faregas_demo_* (ver detalle arriba). La emisión permanece BLOQUEADA.'
    return
}

$decision = if ($envMap.ContainsKey('NUBEFACT_DETRACCION_DECISION')) { $envMap['NUBEFACT_DETRACCION_DECISION'] } else { 'PENDIENTE' }
if ($decision -notin @('APLICA','NO_APLICA')) {
    Write-Warning "DETENIDO — Falta decisión de Contabilidad en NUBEFACT_DETRACCION_DECISION (actual=$decision; requerido APLICA o NO_APLICA). La emisión permanece BLOQUEADA."
    return
}

Write-Host '=== [6/6] LISTO PARA ACTIVACIÓN Y ARRANQUE AUTORIZADO DE NUBEFACT DEMO ==='
Write-Host 'Todas las comprobaciones de integridad, database.js AWS, validador, PostgreSQL DEMO TLS, emisor RUC, 4 series V2 y detracción aprobaron.'
Write-Host ''
Write-Host 'Comandos exactos cuando autorices activar y arrancar NubeFact DEMO (puerto 3101, sin tocar 3001/IIS):'
Write-Host "  1) En $qaEnvFile confirmar:"
Write-Host '       NUBEFACT_ENABLED=true'
Write-Host '       FAREGAS_NUBEFACT_DEMO_AUTORIZADO=true'
Write-Host '  2) Revalidar perfil con emisión habilitada (solo lectura, sin emitir):'
Write-Host "       & '$NodeExe' '$qaLauncher' --prevalidar '$CaRuta' '$SedeQa'"
Write-Host '  3) Arrancar FAREGAS DEMO en puerto 3101:'
Write-Host "       & '$NodeExe' '$qaLauncher' --arrancar-emision-demo '$CaRuta' '$SedeQa' --autorizar-emision-demo"
Write-Host '  4) Acceso de usuarios sin tocar 3001 ni IIS (puerto 80):'
Write-Host '       RDP local: http://127.0.0.1:3101'
Write-Host '       SSM Port Forwarding: aws ssm start-session --target i-0d79015a1c2551a23 --document-name AWS-StartPortForwardingSession --parameters ''{"portNumber":["3101"],"localPortNumber":["3101"]}'''
Write-Host '  5) Reversión exclusiva de C:\FAREGAS\DEMO (con puerto 3101 detenido):'
Write-Host "       .\Habilitar-FaregasDemoAws.ps1 -Accion Revertir -Autorizar"


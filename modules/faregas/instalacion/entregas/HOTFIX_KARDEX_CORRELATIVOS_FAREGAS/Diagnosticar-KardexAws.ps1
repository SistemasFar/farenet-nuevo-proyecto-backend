#requires -Version 5.1
# Diagnostico de SOLO LECTURA de correlativos DG. No escribe en la base ni en el servidor.
# La identidad se valida contra el perfil autorizado CONFIG\prevalidacion.env: no se supone ningun nombre de base.
# La salida no incluye credenciales, servidor, cuenta de conexion, clientes, placas ni observaciones. De los usuarios
# incluye solo la cuenta (username) y las sedes de los activos cuyo perfil tiene Series o Correlativos.
[CmdletBinding()]
param([string]$CaPostgres)
$ErrorActionPreference = 'Stop'
$root = 'C:\FAREGAS'
$back = Join-Path $root 'BACKEND'
$config = Join-Path $root 'CONFIG'
$perfil = Join-Path $config 'prevalidacion.env'
if (!$CaPostgres) {
    # CA de RDS ya instalada; la primera es la que usan los parches anteriores. Si no fuera la correcta, TLS se rechaza y no se consulta nada.
    $CaPostgres = @('CONFIG\rds-global-bundle.pem', 'CONFIG\us-west-2-bundle.pem', 'CONFIG\global-bundle.pem', 'CONFIG\rds-combined-ca-bundle.pem', 'DEMO\CONFIG\rds-ca-qa.pem') |
        ForEach-Object { Join-Path $root $_ } | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
    if (!$CaPostgres) { throw 'CA_NO_IDENTIFICADA: repita agregando -CaPostgres con la ruta de la CA de RDS ya aprobada' }
}
$ca = (Resolve-Path -LiteralPath $CaPostgres).ProviderPath
$consultas = Join-Path $PSScriptRoot 'Diagnostico-Kardex-SoloLectura.sql'
if (!(Test-Path -LiteralPath $consultas -PathType Leaf)) { throw 'FALTA Diagnostico-Kardex-SoloLectura.sql en la misma carpeta' }
if ((Get-FileHash -LiteralPath $consultas -Algorithm SHA256).Hash -ne '96782DDB0CEB42A054B8BC3532911EC576C9FC7033E6343A26D101CFE2DBDAED') { throw 'ARCHIVO_SQL_MODIFICADO' }
$ids = @(Get-NetTCPConnection -LocalPort 3001 -State Listen | Select-Object -ExpandProperty OwningProcess -Unique)
if ($ids.Count -ne 1) { throw 'PROCESO_3001_NO_IDENTIFICADO' }
$proceso = Get-CimInstance Win32_Process -Filter "ProcessId = $($ids[0])"
if ($proceso.Name -ine 'node.exe' -or !(Test-Path -LiteralPath $proceso.ExecutablePath -PathType Leaf)) { throw 'NODE_3001_NO_IDENTIFICADO' }
# Servidores de base a los que esta conectado ahora el backend en uso (solo para comparar; no se imprimen).
$puertos = @(Get-NetTCPConnection -OwningProcess $ids[0] -State Established -ErrorAction SilentlyContinue |
    Where-Object { $_.RemoteAddress -notin '127.0.0.1', '::1' } | ForEach-Object { "$($_.RemoteAddress)|$($_.RemotePort)" } | Select-Object -Unique)
$js = @'
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');
const dns = require('node:dns').promises;
const [back, perfil, ca, consultas, conexiones = ''] = process.argv.slice(2);
const local = createRequire(path.join(back, 'package.json'));
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').toUpperCase();
const sql = {};
for (const parte of fs.readFileSync(consultas, 'utf8').replace(/\r/g, '').split('-- @fin')[0].split('-- @seccion ').slice(1)) {
    const salto = parte.indexOf('\n');
    sql[parte.slice(0, salto).trim()] = parte.slice(salto + 1).trim().replace(/;$/, '');
}
const archivos = ['controllers/faregas-certificados-correlativos.controller.js', 'controllers/faregas-certificados.controller.js',
    'routes/faregas-certificados.routes.js', 'services/faregas-correlativos-sede.service.js',
    'services/faregas-certificados.service.js', 'services/faregas-facturacion.service.js', 'services/faregas-pagos.service.js',
    'services/faregas-notificaciones.service.js', 'services/faregas-nubefact-demo.policy.js',
    'services/faregas-permisos-sensibles.constants.js', 'middlewares/faregas-demo-compartido.middleware.js',
    'middlewares/faregas-config-permissions.middleware.js', 'services/faregas-autorizacion-permisos.service.js'];
// Que permisos exige hoy el codigo publicado. Solo se extraen claves de permiso.
const regla = (archivo, nombre) => {
    try {
        const texto = fs.readFileSync(path.join(back, 'modules/faregas', archivo), 'utf8');
        const desde = texto.indexOf(nombre);
        const lista = desde < 0 ? null : /anyOf:\s*\[([^\]]*)\]/.exec(texto.slice(desde, desde + 600));
        return lista ? lista[1].match(/[A-Z][A-Z0-9_]+/g) : 'NO_ENCONTRADA';
    } catch { return 'NO_LEGIBLE'; }
};
const inicio = Date.now();
async function run() {
    const env = local('dotenv').parse(fs.readFileSync(perfil));
    const out = { generado_utc: new Date().toISOString(), sha256: {} };
    for (const name of archivos) {
        try { out.sha256[name] = sha(path.join(back, 'modules/faregas', name)); }
        catch { out.sha256[name] = 'NO_LEGIBLE'; }
    }
    out.reglas_publicadas = {
        correlativos: regla('routes/faregas-certificados.routes.js', 'permisoCorrelativosConfiguracion ='),
        series: regla('middlewares/faregas-config-permissions.middleware.js', 'requireConfigSeriesPerm:')
    };
    // Solo sede -> codigo DG -> id de rango. No se leen emisores ni credenciales del plan.
    const plan = env.FAREGAS_DEMO_SEDES_JSON;
    if (!plan) out.plan_demo_rangos = 'AUSENTE';
    else {
        try {
            out.plan_demo_rangos = Object.fromEntries(Object.entries(JSON.parse(plan)).map(([sede, v]) => [sede,
                Object.fromEntries(Object.entries(v?.rangos || {}).filter(([k, id]) => /^\w{1,4}$/.test(k) && /^\d+$/.test(String(id))))]));
        } catch { out.plan_demo_rangos = 'NO_INTERPRETABLE'; }
    }
    const port = Number(env.DB_PORT || 5432);
    const base = String(env.DB_NAME || '').trim();
    const cuenta = String(env.DB_USER || '').trim();
    if (!base || !cuenta || !env.DB_PASSWORD
        || !/^[a-z0-9.-]+\.rds\.amazonaws\.com$/i.test(env.DB_HOST || '')
        || !Number.isInteger(port) || port < 1 || port > 65535) throw { code: 'PERFIL_NO_VERIFICADO' };
    // El backend que atiende el puerto 3001 debe estar hablando con el mismo servidor del perfil.
    const remotas = conexiones.split(',').filter(Boolean).map((v) => v.split('|')).filter(([, p]) => Number(p) === port).map(([ip]) => ip.replace(/^::ffff:/, ''));
    const propias = (await dns.lookup(env.DB_HOST, { all: true })).map((v) => v.address);
    const backendMismoServidor = remotas.length ? remotas.some((ip) => propias.includes(ip)) : null;
    if (backendMismoServidor === false) throw { code: 'BACKEND_USA_OTRO_SERVIDOR' };
    const { Client } = local('pg');
    const db = new Client({ host: env.DB_HOST, port, database: base, user: cuenta,
        password: env.DB_PASSWORD, ssl: { ca: fs.readFileSync(ca), rejectUnauthorized: true },
        options: '-c default_transaction_read_only=on -c statement_timeout=15000 -c lock_timeout=2000',
        connectionTimeoutMillis: 5000, application_name: 'faregas_kardex_diagnostico_lectura' });
    await db.connect();
    try {
        await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const identidad = (await db.query(sql.identidad)).rows[0];
        const coincide = { base: identidad.base === base, cuenta: identidad.usuario === cuenta };
        // Solo resultados de la comparacion: ni el servidor ni la cuenta salen del equipo.
        out.identidad = { base_coincide_con_perfil: coincide.base, cuenta_coincide_con_perfil: coincide.cuenta,
            tls_verificado_contra_ca_rds: true, backend_3001_mismo_servidor: backendMismoServidor,
            base_es_inspeccion: identidad.base === 'inspeccion', version: identidad.version,
            solo_lectura: identidad.solo_lectura, es_replica: identidad.es_replica, es_rds: identidad.es_rds,
            otras_sesiones_misma_cuenta: identidad.otras_sesiones_misma_cuenta };
        if (!coincide.base || !coincide.cuenta || identidad.solo_lectura !== 'on' || !identidad.es_rds
            || !identidad.tabla_rangos || !identidad.tabla_tipos || !identidad.tabla_certificados) throw { code: 'IDENTIDAD_DE_BASE_NO_CONFIRMADA' };
        delete sql.identidad;
        for (const [key, statement] of Object.entries(sql)) {
            await db.query('SAVEPOINT diagnostico');
            try { out[key] = (await db.query(statement)).rows; }
            catch (err) {
                await db.query('ROLLBACK TO SAVEPOINT diagnostico');
                out[key] = { error: /^[A-Z0-9_]{1,80}$/.test(err.code || '') ? err.code : 'CONSULTA_INCOMPLETA' };
            }
            await db.query('RELEASE SAVEPOINT diagnostico');
        }
        await db.query('ROLLBACK');
    } finally { await db.end(); }
    out.duracion_segundos = Math.round((Date.now() - inicio) / 100) / 10;
    // ASCII puro: la consola de Windows no altera tildes.
    process.stdout.write(JSON.stringify(out, null, 1).replace(/[\u007f-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')));
}
run().catch((err) => {
    process.stderr.write(/^[A-Z0-9_]{1,80}$/.test(err.code || '') ? err.code : 'SONDA_INCOMPLETA');
    process.exitCode = 1;
});
'@
$js | & $proceso.ExecutablePath - $back $perfil $ca $consultas ($puertos -join ',')
if ($LASTEXITCODE -ne 0) { throw 'DIAGNOSTICO_NO_COMPLETADO' }

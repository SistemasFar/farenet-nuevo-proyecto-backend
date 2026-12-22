#requires -Version 5.1
# FAREGAS: migracion SQL 016 con la cuenta duena de las tablas. No guarda ni muestra la contrasena.
# 1) valida en solo lectura  2) pide confirmacion  3) migra en una sola transaccion  4) verifica en solo lectura
$ErrorActionPreference = 'Stop'
$kardex = 'C:\FAREGAS\INSTALL\KARDEX'
$ruta = Join-Path $kardex 'sql016.cjs'
$codigo = @'
'use strict';
// FAREGAS Kardex 016. Modo previa: solo lectura. Modo migrar: exige autorizacion y la foto de la previa.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { createRequire } = require('module');
const [raiz, modo, autorizacion] = process.argv.slice(2);
const kardex = path.join(raiz, 'INSTALL', 'KARDEX'), foto = path.join(kardex, 'foto-previa-016.json');
const HUELLAS = {
  '1_PREVIA_solo_lectura.sql': 'C01F1ABC30F3965C7E64B52186CAFA90E2C6719B68377A9C8486430DA78C90A4',
  '2_MIGRACION_016.sql': '846023A5D675AD98A6E5549E230678B4DBA80756109432180E298BC5601ABEE6',
  '3_VERIFICACION_solo_lectura.sql': 'CEA50EE7EC6D965D932342FCDBE21870FD66E28678C4ADCA02FE5BE84F89F32F'
};
const parar = (code) => { throw { code }; };
const sql = (n) => {
  const b = fs.readFileSync(path.join(kardex, 'SQL', n));
  if (crypto.createHash('sha256').update(b).digest('hex').toUpperCase() !== HUELLAS[n]) parar('SQL_ALTERADO');
  return b.toString('utf8');
};
const conectar = async (cred, lectura) => {
  const back = createRequire(path.join(raiz, 'BACKEND', 'package.json'));
  const env = back('dotenv').parse(fs.readFileSync(path.join(raiz, 'CONFIG', 'prevalidacion.env')));
  const host = String(env.DB_HOST || '').trim(), base = String(env.DB_NAME || '').trim();
  if (!/^[a-z0-9.-]+\.rds\.amazonaws\.com$/i.test(host) || base !== 'inspeccion') parar('PERFIL_NO_VERIFICADO');
  const { Client } = back('pg');
  const db = new Client({ host, port: Number(env.DB_PORT || 5432), database: base, user: cred.u, password: cred.p,
    ssl: { ca: fs.readFileSync(path.join(raiz, 'CONFIG', 'rds-global-bundle.pem')), rejectUnauthorized: true },
    connectionTimeoutMillis: 10000, application_name: 'faregas_kardex_016',
    options: '-c statement_timeout=120000 -c lock_timeout=5000' + (lectura ? ' -c default_transaction_read_only=on' : '') });
  db.on('error', () => {});
  await db.connect();
  const t = db.connection.stream;
  const { rows: [i] } = await db.query(`SELECT current_database() AS base, current_setting('server_version') AS version,
    current_setting('default_transaction_read_only') AS lectura, pg_is_in_recovery() AS replica,
    EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rds_superuser') AS rds,
    (SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()) AS tls, current_user AS cuenta`);
  const tls = i.tls === true && t.encrypted === true && t.authorized === true;
  console.log(`Base: ${i.base} | PostgreSQL ${i.version} | RDS: ${i.rds ? 'si' : 'NO'} | principal: ${i.replica ? 'NO' : 'si'}`);
  console.log(`TLS verificado con el certificado de RDS: ${tls ? 'si' : 'NO'} | solo lectura: ${i.lectura === 'on' ? 'si' : 'no'}`);
  if (i.base !== 'inspeccion' || !i.rds || i.replica || !tls || (lectura && i.lectura !== 'on')) { await db.end(); parar('IDENTIDAD_NO_VERIFICADA'); }
  if (i.cuenta === String(env.DB_USER || '').trim()) { await db.end(); parar('ES_LA_CUENTA_DE_LA_APLICACION'); }
  return db;
};
const ejecutarLectura = async (db, archivo) => [].concat(await db.query(sql(archivo))).filter((r) => r.command === 'SELECT');
const mostrar = (filas) => filas.forEach((f) => console.log(`${f.resultado.padEnd(8)} ${f.control}`));
const todoOk = (filas, n) => filas.length === n && filas.every((f) => f.resultado === 'OK');
const previa = async (db) => {
  const [c, f] = await ejecutarLectura(db, '1_PREVIA_solo_lectura.sql');
  mostrar(c.rows);
  if (!todoOk(c.rows, 17)) parar('PREVIA_NO_APROBADA');
  return f.rows[0];
};
const verFoto = (f) => console.log(`Rangos: ${f.rangos} | disponibles: ${f.numeros_disponibles} | certificados numerados: ${f.certificados_numerados}`);
(async () => {
  const cred = JSON.parse(Buffer.from(fs.readFileSync(0, 'latin1').replace(/[^A-Za-z0-9+/=]/g, ''), 'base64').toString('utf8'));
  if (!cred.u || !cred.p) parar('FALTAN_CREDENCIALES');
  if (modo === 'previa') {
    const db = await conectar(cred, true);
    try {
      const f = await previa(db);
      fs.writeFileSync(foto, JSON.stringify(f, null, 2));
      verFoto(f);
    } finally { await db.end(); }
    console.log('PREVIA_016_APROBADA 17/17 (no se modifico la base)');
    return;
  }
  if (modo !== 'migrar' || autorizacion !== 'AUTORIZO_SQL_016_FAREGAS') parar('FALTA_AUTORIZACION');
  if (!fs.existsSync(foto)) parar('FALTA_LA_PREVIA');
  const migracion = sql('2_MIGRACION_016.sql');
  sql('3_VERIFICACION_solo_lectura.sql');
  const db = await conectar(cred, false);
  let antes;
  try {
    antes = await previa(db);
    if (JSON.stringify(antes) !== JSON.stringify(JSON.parse(fs.readFileSync(foto, 'utf8')))) console.log('AVISO: hubo emisiones o cambios desde la validacion previa');
    try { await db.query(migracion); } catch (e) {
      await db.query('ROLLBACK').catch(() => {});
      console.log('MIGRACION_CANCELADA: se deshizo completa. ' + String(e.message || '').slice(0, 200));
      throw e;
    }
    console.log('MIGRACION_016_CONFIRMADA');
  } finally { await db.end(); }
  const ver = await conectar(cred, true);
  try {
    const [c, f, sedes] = await ejecutarLectura(ver, '3_VERIFICACION_solo_lectura.sql');
    mostrar(c.rows);
    verFoto(f.rows[0]);
    const igual = JSON.stringify(f.rows[0]) === JSON.stringify(antes);
    const historico = sedes.rows.every((s) => s.modo === 'HISTORICO');
    console.log(`Rangos y certificados identicos: ${igual ? 'si' : 'NO'} | todas las sedes en HISTORICO: ${historico ? 'si' : 'NO'}`);
    if (!todoOk(c.rows, 11) || !igual || !historico) parar('VERIFICACION_POR_REVISAR');
  } finally { await ver.end(); }
  console.log('VERIFICACION_016_APROBADA 11/11');
})().catch((e) => {
  const c = String((e && e.code) || '');
  const t = { '28P01': 'CREDENCIAL_RECHAZADA', '28000': 'CUENTA_NO_AUTORIZADA', '55P03': 'TABLA_OCUPADA_SE_PUEDE_REPETIR' }[c];
  console.log('DETENIDO ' + (t || (/^[A-Z0-9_]{1,60}$/.test(c) ? c : 'ERROR_NO_IDENTIFICADO')));
  process.exitCode = 1;
});
'@
[IO.File]::WriteAllText($ruta, $codigo.Replace("`r`n", "`n") + "`n")
if ((Get-FileHash -LiteralPath $ruta -Algorithm SHA256).Hash -cne '51DACA061C46EF9974572F1DB406AFFE33D7786F8281D115CF3705D9F5E7AA24') { throw 'SCRIPT_ALTERADO' }
$node = @(Get-ChildItem -LiteralPath 'C:\FAREGAS\runtime\node' -Directory | ForEach-Object { Join-Path $_.FullName 'node.exe' } | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf })
if ($node.Count -ne 1) { throw 'NODE_DE_FAREGAS_NO_IDENTIFICADO' }
$cred = Get-Credential -UserName 'fareserver' -Message 'Cuenta duena de las tablas FAREGAS en RDS. La escribe el DBA; no se guarda.'
if (!$cred) { throw 'CANCELADO: no se modifico nada' }
try {
    $json = @{ u = $cred.UserName; p = $cred.GetNetworkCredential().Password } | ConvertTo-Json -Compress
    $entrada = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json))
    Write-Host '--- 1. Validacion de solo lectura'
    $entrada | & $node[0] $ruta 'C:\FAREGAS' previa | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'VALIDACION_NO_APROBADA: no se modifico la base' }
    Write-Host '--- 2. Confirmacion de Kelly'
    if ((Read-Host 'Escriba MIGRAR 016 para ejecutar la migracion; otra respuesta cancela') -cne 'MIGRAR 016') { throw 'CANCELADO: no se modifico la base' }
    Write-Host '--- 3. Migracion y verificacion'
    $entrada | & $node[0] $ruta 'C:\FAREGAS' migrar AUTORIZO_SQL_016_FAREGAS | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'DETENIDO: enviar toda la salida y no instalar el backend' }
} finally { $json = $null; $entrada = $null; $cred = $null }
Write-Host '--- 4. Comprobacion con la cuenta de la aplicacion'
& (Join-Path $kardex 'backend\Administrar-KardexBackend.ps1') -Accion ComprobarBase
'PASO_3_TERMINADO'

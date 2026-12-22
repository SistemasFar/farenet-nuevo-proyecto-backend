'use strict';
// FAREGAS 017. estado: cuenta de la aplicacion, solo lectura. previa: solo lectura. migrar y revertir: una sola transaccion, exigen autorizacion.
// Nunca muestra servidor, usuario ni contrasena.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { createRequire } = require('module');
const [raiz, modo, autorizacion] = process.argv.slice(2);
const paquete = path.join(__dirname, '..');
const foto = path.join(raiz, 'INSTALL', 'foto-previa-017.json');
const parar = (code) => { throw { code }; };
const sql = (n) => {
  const b = fs.readFileSync(path.join(paquete, 'SQL', n));
  const m = JSON.parse(fs.readFileSync(path.join(paquete, 'MANIFIESTO.json'), 'utf8'));
  if (crypto.createHash('sha256').update(b).digest('hex').toUpperCase() !== m.sql[n]) parar('SQL_ALTERADO');
  return b.toString('utf8');
};
const conectar = async (cred, lectura) => {
  const back = createRequire(path.join(raiz, 'BACKEND', 'package.json'));
  const env = back('dotenv').parse(fs.readFileSync(path.join(raiz, 'CONFIG', 'prevalidacion.env')));
  const host = String(env.DB_HOST || '').trim(), base = String(env.DB_NAME || '').trim();
  if (!/^[a-z0-9.-]+\.rds\.amazonaws\.com$/i.test(host) || base !== 'inspeccion') parar('PERFIL_NO_VERIFICADO');
  const { Client } = back('pg');
  const db = new Client({ host, port: Number(env.DB_PORT || 5432), database: base,
    user: cred ? cred.u : env.DB_USER, password: cred ? cred.p : env.DB_PASSWORD,
    ssl: { ca: fs.readFileSync(path.join(raiz, 'CONFIG', 'rds-global-bundle.pem')), rejectUnauthorized: true },
    connectionTimeoutMillis: 10000, application_name: 'faregas_017',
    options: '-c statement_timeout=120000 -c lock_timeout=5000' + (lectura ? ' -c default_transaction_read_only=on' : '') });
  db.on('error', () => {});
  await db.connect();
  const t = db.connection.stream;
  const { rows: [i] } = await db.query(`SELECT current_database() AS base, current_setting('default_transaction_read_only') AS lectura,
    pg_is_in_recovery() AS replica, EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rds_superuser') AS rds,
    (SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()) AS tls, current_user AS cuenta`);
  const tls = i.tls === true && t.encrypted === true && t.authorized === true;
  if (i.base !== 'inspeccion' || !i.rds || i.replica || !tls || (lectura && i.lectura !== 'on')) { await db.end(); parar('IDENTIDAD_NO_VERIFICADA'); }
  if (cred && i.cuenta === String(env.DB_USER || '').trim()) { await db.end(); parar('ES_LA_CUENTA_DE_LA_APLICACION'); }
  return db;
};
const leer = async (db, archivo) => [].concat(await db.query(sql(archivo))).filter((r) => r.command === 'SELECT');
const mostrar = (filas) => filas.forEach((f) => console.log(`${f.resultado.padEnd(8)} ${f.control}`));
const todoOk = (filas, n) => filas.length === n && filas.every((f) => f.resultado === 'OK');
const previa = async (db) => {
  const [c, f] = await leer(db, '1_PREVIA_solo_lectura.sql');
  mostrar(c.rows);
  if (!todoOk(c.rows, 13)) parar('PREVIA_NO_APROBADA');
  return f.rows[0];
};
const verificar = async (db) => {
  const [c, f, sedes] = await leer(db, '3_VERIFICACION_solo_lectura.sql');
  mostrar(c.rows);
  if (!todoOk(c.rows, 10)) parar('VERIFICACION_POR_REVISAR');
  return { foto: f.rows[0], sedes: sedes.rows };
};
const usar = async (cred, lectura, f) => { const db = await conectar(cred, lectura); try { return await f(db); } finally { await db.end(); } };
const ejecutar = async (cred, archivo, revisar) => usar(cred, false, async (db) => {
  const antes = revisar ? await previa(db) : null;
  try { await db.query(sql(archivo)); } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    console.log('CANCELADO: se deshizo completo. ' + String(e.message || '').slice(0, 300));
    throw e;
  }
  return antes;
});
(async () => {
  if (modo === 'estado') {
    await usar(null, true, async (db) => {
      const { rows: [e] } = await db.query("SELECT to_regclass('public.fg_certificado_reemplazo') IS NOT NULL AS hay");
      if (!e.hay) { console.log('SQL_017=PENDIENTE'); return; }
      const r = await verificar(db);
      const { rows: [p] } = await db.query(`SELECT has_table_privilege('public.fg_certificado_reemplazo', 'SELECT')
        AND has_table_privilege('public.fg_certificado_reemplazo', 'INSERT') AND has_table_privilege('public.fg_certificado_numero', 'SELECT')
        AND has_table_privilege('public.fg_correlativo_material_pendiente', 'INSERT') AS ok,
        (SELECT count(*) FROM public.fg_certificado_reemplazo)::int
          + (SELECT count(*) FROM public.fg_correlativo_reserva WHERE duplicado_id IS NOT NULL)::int AS usos`);
      if (!p.ok) parar('LA_APLICACION_NO_TIENE_PERMISO_017');
      r.sedes.forEach((s) => console.log(`Sede ${s.sede}: ${s.modo} ${s.modo === 'HISTORICO' ? 'numeros en el rango mixto: ' + (s.saldo_mixto ?? 0) : s.saldo_por_tipo}`));
      console.log(`REEMPLAZOS=${p.usos}`);
      console.log('SQL_017=INSTALADO');
    });
    return;
  }
  const cred = JSON.parse(Buffer.from(fs.readFileSync(0, 'latin1').replace(/[^A-Za-z0-9+/=]/g, ''), 'base64').toString('utf8'));
  if (!cred.u || !cred.p) parar('FALTAN_CREDENCIALES');
  if (modo === 'previa') {
    fs.writeFileSync(foto, JSON.stringify(await usar(cred, true, previa), null, 2));
    console.log('PREVIA_017_APROBADA 13/13 (no se modifico la base)');
  } else if (modo === 'migrar' && autorizacion === 'AUTORIZO_SQL_017_FAREGAS') {
    if (!fs.existsSync(foto)) parar('FALTA_LA_PREVIA');
    sql('3_VERIFICACION_solo_lectura.sql');
    const antes = await ejecutar(cred, '2_MIGRACION_017.sql', true);
    console.log('MIGRACION_017_CONFIRMADA');
    const r = await usar(cred, true, verificar);
    if (JSON.stringify(r.foto) !== JSON.stringify(antes)) console.log('AVISO: hubo movimiento de usuarios entre la validacion y la verificacion; la migracion comprobo por su cuenta que no cambio ningun dato');
    console.log(`Rangos: ${r.foto.rangos} | certificados numerados: ${r.foto.certificados_numerados}`);
    console.log('VERIFICACION_017_APROBADA 10/10');
  } else if (modo === 'revertir' && autorizacion === 'AUTORIZO_REVERTIR_SQL_017') {
    await ejecutar(cred, '4_REVERSION_017.sql', false);
    console.log('REVERSION_017_CONFIRMADA');
  } else parar('FALTA_AUTORIZACION');
})().catch((e) => {
  const c = String((e && e.code) || '');
  const t = { '28P01': 'CREDENCIAL_RECHAZADA', '28000': 'CUENTA_NO_AUTORIZADA', '55P03': 'TABLA_OCUPADA_SE_PUEDE_REPETIR' }[c];
  console.log('DETENIDO ' + (t || (/^[A-Z0-9_]{1,60}$/.test(c) ? c : 'ERROR_NO_IDENTIFICADO')));
  process.exitCode = 1;
});

'use strict';
// Laboratorio desechable de PostgreSQL 17 para las pruebas *-pg17 y *.pg de FAREGAS.
//   node modules/faregas/tests/laboratorio/ejecutar-pruebas-pg17.cjs <carpeta bin de PostgreSQL 17> [filtro]
// Crea un servidor temporal en 127.0.0.1, instala el esquema del repositorio (MIGRACION_SCRIPT.sql y 013 a 020) y
// ejecuta cada suite sobre una copia propia, para que ninguna herede datos de otra. Al terminar borra todo. FG_LAB_DETALLE=1 muestra la salida completa de lo que falla.
// No lee .env ni se conecta a otra base. Las suites sustituyen NubeFact en la red.
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Client } = require('pg');

const [bin, filtro = ''] = process.argv.slice(2);
const exe = (nombre) => ['', '.exe'].map((ext) => path.join(bin || '', nombre + ext)).find((ruta) => fs.existsSync(ruta));
if (!bin || !exe('initdb') || !exe('pg_ctl')) {
    console.error('Indique la carpeta bin de PostgreSQL 17 (debe contener initdb y pg_ctl).');
    process.exit(2);
}

const BACKEND = path.resolve(__dirname, '../../../..');
const PRUEBAS = path.join(BACKEND, 'modules/faregas/tests');
const MIGRACIONES = path.join(BACKEND, 'modules/faregas/database/migrations');
const leer = (ruta) => fs.readFileSync(ruta, 'utf8').replace(/^\uFEFF/, '');

// Las 13 tablas de FARENET que el esquema exige encontrar; aquí son sintéticas.
const CATALOGOS = `
    CREATE TABLE moneda(key varchar PRIMARY KEY, nombre text, descripcion text);
    CREATE TABLE formapago(key varchar PRIMARY KEY, nombre text, descripcion text);
    CREATE TABLE cuentacorriente(key varchar PRIMARY KEY);
    CREATE TABLE entidadfinanciera(key varchar PRIMARY KEY, nombre text);
    CREATE TABLE tarjeta(key varchar PRIMARY KEY, nombre text);
    CREATE TABLE tipocontado(key varchar PRIMARY KEY, nombre text);
    CREATE TABLE persona(nrodocumentoidentidad varchar PRIMARY KEY, nombres text, apellidos text, nombrerazonsocial text);
    CREATE TABLE tipodocumentoidentidad(key varchar PRIMARY KEY);
    CREATE TABLE pais(key varchar PRIMARY KEY);
    CREATE TABLE departamento(key varchar PRIMARY KEY);
    CREATE TABLE provincia(key varchar PRIMARY KEY);
    CREATE TABLE distrito(key varchar PRIMARY KEY);
    CREATE TABLE seriedocumentobase(id integer PRIMARY KEY);
    INSERT INTO moneda VALUES ('sol', 'Soles', 'Soles');
    INSERT INTO formapago VALUES ('contado', 'Contado', 'Contado');
    INSERT INTO tipocontado VALUES ('banco', 'Banco'), ('efectivo', 'Efectivo'), ('tarjeta', 'Tarjeta');`;

const LAB = { FAREGAS_KARDEX_LAB_DB: 'inspeccion', FAREGAS_ESQUELA_LAB_DB: 'inspeccion' };
const conPuerto = (puerto) => ({ ...LAB, FAREGAS_LAB_PORT: String(puerto) });
// Puerto fijo solo donde la propia suite lo exige.
const SUITES = [
    ...['almacen-central-asignacion-pg17', 'almacen-central-http-pg17', 'anulacion-venta-demo-http-pg17',
        'certificacion-esquela-http-pg17', 'contacto-sede-http-pg17', 'correcciones-integrales-http-pg17',
        'correlativos-flujo-http-pg17', 'correlativos-kardex-pg17', 'correlativos-permisos-pg17',
        'correlativos-reinicio-pg17', 'inventario-chips-sedes-http-pg17', 'propietario-sin-documento-pg17']
        .map((nombre) => ({ nombre, env: conPuerto })),
    { nombre: 'correcciones-lab-pg17', base: 'lab', env: conPuerto },
    { nombre: 'inventario-fisico-chips-pg17', env: (puerto) => ({ FAREGAS_CHIPS_LAB_PORT: String(puerto) }) },
    { nombre: 'cortesia-transaccion.pg', puerto: 55440, env: () => ({ FAREGAS_TEST_PG: '1' }) },
    { nombre: 'spot-cierre.pg', puerto: 55440, env: () => ({ FAREGAS_TEST_PG: '1' }) },
    { nombre: 'perfiles-dashboard.pg', puerto: 55439, env: () => ({ FAREGAS_TEST_PG: '1' }) },
    { nombre: 'usuarios-integridad.pg', puerto: 55439, env: () => ({ FAREGAS_TEST_PG: '1' }) },
    { nombre: 'usuarios-alta.pg', base: 'faregas_usuarios_qa',
        env: (puerto) => ({ FAREGAS_USUARIOS_PG_URL: `postgresql://postgres@127.0.0.1:${puerto}/faregas_usuarios_qa` }) },
    { nombre: 'contingencia-integracion-lab', base: 'faregas_contingencia_lab',
        env: (puerto) => ({ DB_HOST: '127.0.0.1', DB_PORT: String(puerto), DB_USER: 'postgres', DB_PASSWORD: 'lab' }) },
    { nombre: 'contingencia.pg', base: 'faregas_contingencia_test',
        env: (puerto) => ({ FAREGAS_CONTINGENCIA_TEST_URL: `postgresql://postgres@127.0.0.1:${puerto}/faregas_contingencia_test` }) }
].filter(({ nombre }) => nombre.includes(filtro));

const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'fg_lab_'));
// Perfil vacío: así el backend nunca carga el .env real del equipo.
const perfilVacio = path.join(raiz, 'laboratorio.env');
fs.writeFileSync(perfilVacio, '');
const activos = new Set();
const pgCtl = (...args) => execFileSync(exe('pg_ctl'), args, { stdio: 'ignore', timeout: 60000 });
const arrancar = (datos, puerto) => {
    pgCtl('-D', datos, '-l', `${datos}.log`, '-o', `-h 127.0.0.1 -p ${puerto} -c fsync=off -c max_connections=60`
        + (process.platform === 'win32' ? '' : ` -k ${raiz}`), '-w', 'start');
    activos.add(datos);
};
const detener = (datos) => { pgCtl('-D', datos, '-m', 'fast', '-w', 'stop'); activos.delete(datos); };
async function sql(puerto, database, textos) {
    const db = new Client({ host: '127.0.0.1', port: puerto, user: 'postgres', database });
    await db.connect();
    try { for (const texto of textos) await db.query(texto); } finally { await db.end(); }
}

async function prepararPlantilla(datos) {
    const puerto = 65400;
    execFileSync(exe('initdb'), ['-D', datos, '-U', 'postgres', '-E', 'UTF8', '--no-locale', '-A', 'trust'], { stdio: 'pipe' });
    arrancar(datos, puerto);
    await sql(puerto, 'postgres', [
        'CREATE ROLE faregas_sandbox SUPERUSER LOGIN', 'CREATE ROLE faregas_test SUPERUSER LOGIN',
        'CREATE ROLE chips_fixture SUPERUSER LOGIN', 'CREATE DATABASE inspeccion'
    ]);
    const migracion = (nombre) => leer(path.join(MIGRACIONES, `${nombre}.sql`));
    const sentencias = migracion('013_fg_cuenta_bancaria_minima_fase2_online')
        .replace(/^--.*$/gm, '').split(';').map((s) => s.trim()).filter(Boolean);
    await sql(puerto, 'inspeccion', [
        'CREATE ROLE faregas_app_user LOGIN', CATALOGOS, leer(path.join(BACKEND, 'database/MIGRACION_SCRIPT.sql')),
        migracion('013_fg_cuenta_bancaria_minima_fase1'), ...sentencias,
        ...['015_fg_confirmacion_y_devolucion_caja', '016_fg_kardex_correlativos', '017_fg_reemplazos_archivo_chips',
            '018_fg_chip_inventario_pendiente', '019_fg_certificacion_esquela', '020_fg_almacen_central'].map(migracion),
        'GRANT SELECT, INSERT ON moneda, formapago, tipocontado TO faregas_app_user'
    ]);
    detener(datos);
}

async function ejecutar(suite, plantilla, puerto) {
    const datos = path.join(raiz, suite.nombre);
    fs.cpSync(plantilla, datos, { recursive: true });
    fs.chmodSync(datos, 0o700);
    arrancar(datos, puerto);
    // Esta suite crea sus propias tablas y el rol de la aplicación.
    if (suite.nombre === 'inventario-fisico-chips-pg17') {
        await sql(puerto, 'postgres', ['DROP DATABASE inspeccion', 'DROP ROLE faregas_app_user']);
    }
    if (suite.base) await sql(puerto, 'postgres', [`CREATE DATABASE ${suite.base} TEMPLATE inspeccion`]);
    const limpio = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(DB_|PG|FAREGAS_|NUBEFACT_|APP_)/.test(k)));
    const salida = await new Promise((resolve) => {
        const hijo = spawn(process.execPath, ['--test', '--test-reporter=tap', path.join(PRUEBAS, `faregas-${suite.nombre}.test.js`)], {
            cwd: BACKEND, env: { ...limpio, NODE_ENV: 'test', APP_ENV_FILE: perfilVacio,
                JWT_SECRET_FAREGAS: 'laboratorio', FAREGAS_CREDENTIAL_VAULT_KEY: 'ab'.repeat(32), ...suite.env(puerto) }
        });
        let texto = '';
        hijo.stdout.on('data', (d) => { texto += d; });
        hijo.stderr.on('data', (d) => { texto += d; });
        hijo.on('close', (codigo) => resolve({ codigo, texto }));
    });
    detener(datos);
    fs.rmSync(datos, { recursive: true, force: true });
    const total = (clave) => Number(salida.texto.match(new RegExp(`^# ${clave} (\\d+)`, 'm'))?.[1] || 0);
    return { ...suite, codigo: salida.codigo, texto: salida.texto, pasan: total('pass'), fallan: total('fail'), omitidas: total('skipped') };
}

(async () => {
    const plantilla = path.join(raiz, 'plantilla');
    let fallos = 0;
    try {
        await prepararPlantilla(plantilla);
        console.log('Laboratorio listo: MIGRACION_SCRIPT.sql, 013 mínima y 015 a 020 instaladas.');
        // En paralelo, salvo las que comparten un puerto fijo.
        const pendientes = [...SUITES], ocupados = new Set();
        let siguiente = 65401;
        await Promise.all(Array.from({ length: Math.min(4, os.cpus().length) }, async () => {
            while (pendientes.length) {
                const i = pendientes.findIndex(({ puerto }) => !ocupados.has(puerto));
                if (i < 0) { await new Promise((r) => setTimeout(r, 200)); continue; }
                const [suite] = pendientes.splice(i, 1), puerto = suite.puerto || siguiente++;
                if (suite.puerto) ocupados.add(puerto);
                const r = await ejecutar(suite, plantilla, puerto);
                ocupados.delete(puerto);
                // Una suite omitida no cuenta como aprobada.
                const mal = r.codigo !== 0 || r.omitidas > 0 || r.pasan === 0;
                fallos += mal ? 1 : 0;
                console.log(`${mal ? 'FALLA' : 'OK   '} ${r.nombre}: ${r.pasan} pasan, ${r.fallan} fallan, ${r.omitidas} omitidas`);
                if (mal) console.log(process.env.FG_LAB_DETALLE === '1' ? r.texto
                    : r.texto.split('\n').filter((l) => /^\s*(not ok|error:|ok .*# SKIP)/.test(l)).join('\n'));
            }
        }));
    } finally {
        for (const datos of [...activos]) { try { detener(datos); } catch { /* ya detenido */ } }
        fs.rmSync(raiz, { recursive: true, force: true });
    }
    console.log(fallos ? `${fallos} suites con fallos.` : 'Todas las suites pasan.');
    process.exitCode = fallos ? 1 : 0;
})().catch((error) => { console.error(error.message); process.exitCode = 1; });

'use strict';
// PostgreSQL 17 temporal en 127.0.0.1. Lo usan las pruebas y el generador del SQL maestro. No lee .env.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Client } = require('pg');

const BACKEND = path.resolve(__dirname, '../../../..');
const MIGRACIONES = path.join(BACKEND, 'modules/faregas/database/migrations');
const leer = (ruta) => fs.readFileSync(ruta, 'utf8').replace(/^\uFEFF/, '');

function abrirLaboratorio(bin) {
    const exe = (nombre) => ['', '.exe'].map((ext) => path.join(bin || '', nombre + ext)).find((ruta) => fs.existsSync(ruta));
    if (!bin || !exe('initdb') || !exe('pg_ctl')) throw new Error('Indique la carpeta bin de PostgreSQL 17 (debe contener initdb y pg_ctl).');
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
    const crear = (nombre, puerto) => {
        const datos = path.join(raiz, nombre);
        execFileSync(exe('initdb'), ['-D', datos, '-U', 'postgres', '-E', 'UTF8', '--no-locale', '-A', 'trust'], { stdio: 'pipe' });
        arrancar(datos, puerto);
        return datos;
    };
    const cerrar = () => {
        for (const datos of [...activos]) { try { detener(datos); } catch { /* ya detenido */ } }
        fs.rmSync(raiz, { recursive: true, force: true });
    };
    return { raiz, perfilVacio, exe, arrancar, detener, crear, cerrar };
}

async function sql(puerto, database, textos) {
    const db = new Client({ host: '127.0.0.1', port: puerto, user: 'postgres', database });
    await db.connect();
    try {
        let ultimo;
        for (const texto of textos) ultimo = await db.query(texto);
        return ultimo;
    } finally { await db.end(); }
}

/** Esquema inicial y migraciones, en el orden en que se instalaron. Añada aquí cada migración nueva. */
function pasosDelEsquema() {
    const migracion = (nombre) => leer(path.join(MIGRACIONES, `${nombre}.sql`));
    // La fase 2 crea índices CONCURRENTLY, así que cada sentencia va sola.
    const fase2 = migracion('013_fg_cuenta_bancaria_minima_fase2_online')
        .replace(/^--.*$/gm, '').split(';').map((s) => s.trim()).filter(Boolean);
    return [
        leer(path.join(BACKEND, 'database/MIGRACION_SCRIPT.sql')), migracion('013_fg_cuenta_bancaria_minima_fase1'), ...fase2,
        ...['015_fg_confirmacion_y_devolucion_caja', '016_fg_kardex_correlativos', '017_fg_reemplazos_archivo_chips',
            '018_fg_chip_inventario_pendiente', '019_fg_certificacion_esquela', '020_fg_almacen_central', '021_fg_stock_solo_central',
            '022_fg_rectificacion_correlativos', '023_fg_hojas_y_ciclos'].map(migracion)
    ];
}

module.exports = { abrirLaboratorio, sql, pasosDelEsquema, leer, BACKEND };

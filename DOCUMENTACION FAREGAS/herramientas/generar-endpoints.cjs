'use strict';
// Escribe ENDPOINTS.md con todas las rutas que registra el backend, su control de acceso y la función que las atiende.
//   node "DOCUMENTACION FAREGAS/herramientas/generar-endpoints.cjs"
// Carga las rutas en memoria: no abre puertos, no lee .env ni consulta la base.
Object.assign(process.env, { NODE_ENV: 'test', FAREGAS_DB_ENABLED: 'false', JWT_SECRET_FAREGAS: 'documentacion', FAREGAS_CREDENTIAL_VAULT_KEY: 'ab'.repeat(32) });
const fs = require('node:fs');
const path = require('node:path');
const BACKEND = path.resolve(__dirname, '../..');
const express = require('express');

// Anota cada registro antes de cargar las rutas, porque Express no guarda la ruta de montaje.
const registros = new WeakMap();
const anotar = (router, dato) => registros.set(router, [...(registros.get(router) || []), dato]);
const { prototype } = express.Router;
const usar = prototype.use;
prototype.use = function use(...args) {
    const ruta = typeof args[0] === 'string' ? args[0] : '';
    for (const funcion of args.slice(ruta ? 1 : 0).flat(Infinity)) anotar(this, { ruta, funcion });
    return usar.apply(this, args);
};
for (const metodo of ['get', 'post', 'put', 'patch', 'delete']) {
    const original = prototype[metodo];
    prototype[metodo] = function registrar(ruta, ...funciones) {
        anotar(this, { metodo: metodo.toUpperCase(), ruta, funciones: funciones.flat(Infinity) });
        return original.call(this, ruta, ...funciones);
    };
}
const permisos = require(path.join(BACKEND, 'modules/faregas/middlewares/faregas-permisos.middleware.js'));
const crear = permisos.crearMiddlewarePermisoFaregas;
permisos.crearMiddlewarePermisoFaregas = (db, opciones = {}) => Object.assign(crear(db, opciones), { exige: opciones });

const MONTAJES = [
    ['/api/faregas/auth', 'modules/faregas/routes/faregas-auth.routes.js'], ['/api/faregas', 'modules/faregas/routes/faregas.routes.js'],
    ['/api/global-auth', 'global-auth/global-auth.routes.js'], ['/api/maestros', 'routes/maestros.routes.js'], ['/api/externos', 'routes/externos.routes.js']
];
const rutas = MONTAJES.map(([base, archivo]) => [base, require(path.join(BACKEND, archivo))]);

const nombres = new Map(), archivoDe = new Map();
for (const { filename, exports: salida } of Object.values(require.cache)) {
    if (!filename.startsWith(BACKEND) || filename.includes('node_modules')) continue;
    const corto = path.basename(filename, '.js');
    if (registros.has(salida)) archivoDe.set(salida, path.relative(BACKEND, filename).replace(/\\/g, '/'));
    if (typeof salida === 'function') nombres.set(salida, corto);
    else for (const [clave, valor] of Object.entries(salida || {})) if (typeof valor === 'function') nombres.set(valor, `${corto} → ${clave}`);
}

const lista = [];
function recorrer(router, base, previos, archivo) {
    const comunes = [];
    for (const r of registros.get(router) || []) {
        const ruta = `${base}${r.ruta === '/' ? '' : r.ruta}`;
        if (r.metodo) {
            const guardias = [...previos, ...comunes.filter((c) => !c.ruta || ruta === c.ruta || ruta.startsWith(`${c.ruta}/`)).map((c) => c.funcion), ...r.funciones.slice(0, -1)];
            lista.push({ metodo: r.metodo, ruta: ruta || '/', guardias, final: r.funciones.at(-1), archivo });
        } else if (registros.has(r.funcion)) recorrer(r.funcion, ruta, [...previos, ...comunes.map((c) => c.funcion)], archivoDe.get(r.funcion) || archivo);
        else comunes.push({ ruta: r.ruta && ruta, funcion: r.funcion });
    }
}
for (const [base, router] of rutas) recorrer(router, base, [], archivoDe.get(router));

const describir = (guardias) => {
    const partes = [];
    if (guardias.some((g) => /auth/i.test(nombres.get(g) || g.name))) partes.push('Sesión');
    for (const g of guardias) {
        if (g.exige) {
            const { anyOf = [], allOf = [] } = g.exige;
            if (allOf.length) partes.push(allOf.map((p) => `\`${p}\``).join(' y '));
            if (anyOf.length) partes.push(anyOf.map((p) => `\`${p}\``).join(' o '));
        } else {
            const nombre = (nombres.get(g) || g.name || '').split(' → ').at(-1);
            if (/admin|permiso|acceso|auditoriaMiddleware|sistemas|config/i.test(nombre) && !/auth|operativa/i.test(nombre)) partes.push(`control \`${nombre}\``);
        }
    }
    return [...new Set(partes)].join('; ') || 'Público';
};

if (process.argv.includes('--json')) {
    process.stdout.write(JSON.stringify(lista.map((e) => ({ metodo: e.metodo, ruta: e.ruta, acceso: describir(e.guardias) }))));
} else {
    const grupos = Map.groupBy(lista, (e) => e.archivo);
    const texto = [`# Catálogo de endpoints

Generado desde las rutas reales con \`herramientas/generar-endpoints.cjs\`. Son **${lista.length} rutas** en ${grupos.size} archivos, más tres que define \`app.js\`: \`GET /api/health\` (el servicio responde), \`GET /api/ready\` (la base responde) y \`/api-docs\` (Swagger).

Cómo leer la columna **Acceso**:

- "Sesión" exige el token de una sesión FAREGAS abierta, con su sede.
- Las claves separadas por punto y coma se exigen todas. Las unidas con "o" son alternativas.
- "Público" no pasa por un control de la ruta. Algunas de esas funciones comprueban el acceso por dentro.
- Muchas funciones comprueban además la sede y permisos más finos dentro del servicio.`];
    for (const [archivo, rutasArchivo] of grupos) {
        texto.push(`## ${path.basename(archivo, '.routes.js')}\n\nArchivo: \`${archivo}\`\n\n| Método | Ruta | Acceso | Función |\n|---|---|---|---|\n${rutasArchivo.map((e) =>
            `| ${e.metodo} | \`${e.ruta}\` | ${describir(e.guardias)} | ${nombres.has(e.final) ? `\`${nombres.get(e.final)}\`` : 'En el propio archivo'} |`).join('\n')}`);
    }
    fs.writeFileSync(path.join(__dirname, '../fuente/ENDPOINTS.md'), `${texto.join('\n\n')}\n`);
    console.log(`${lista.length} rutas`);
}
process.exit(0);

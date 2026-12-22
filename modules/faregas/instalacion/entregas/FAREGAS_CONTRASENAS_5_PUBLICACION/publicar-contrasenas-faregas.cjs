const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');

const INDICE = 'index-Duklznp7.js';
const OJO = 'UsuariosView-DBESOZPi.js';
const API = 'faregas-usuarios.api-K1BY2KRd.js';
const RUNTIME = 'jsx-runtime-n5LQ9ujS.js';
const assetsClave = [INDICE, OJO, API, RUNTIME];
const PIN_INTEGRIDAD = '399AB2E4CDB04268773FD785977B470125D7DDE18C5BC837B82D943DF52ADDB2';
const sha = bytes => createHash('sha256').update(bytes).digest('hex').toUpperCase();
const leer = archivo => fs.readFileSync(archivo);
const hash = archivo => sha(leer(archivo));

function exigir(ok, mensaje) {
    if (!ok) throw new Error(mensaje);
}

function entradaHtml(bytes) {
    const referencias = [...bytes.toString().matchAll(/<script\b[^>]*\btype=["']module["'][^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)];
    exigir(referencias.length === 1, 'ENTRADA_HTML_AMBIGUA');
    const entrada = referencias[0][1];
    exigir(new RegExp('^/assets/(?:fg-[a-f0-9]{32}/)?' + INDICE.replace('.', '\\.') + '$').test(entrada),
        'ENTRADA_HTML_NO_RECONOCIDA');
    return entrada;
}

function nuevaPagina(antes, carpeta) {
    exigir(entradaHtml(antes) === '/assets/' + INDICE, 'HTML_BASE_NO_CORRESPONDE');
    exigir(!/<(?:script|link)\b[^>]*\bintegrity\s*=/i.test(antes.toString()), 'HTML_CON_SRI_REQUIERE_REVISION');
    return Buffer.from(antes.toString().replace(/(\b(?:src|href)=["'])\/assets\//g, '$1/' + carpeta + '/'));
}

function urlPermitida(valor) {
    const url = new URL(valor);
    exigir(!url.username && !url.password && !url.search && !url.hash, 'URL_SIN_CREDENCIALES_REQUERIDA');
    exigir(url.protocol === 'https:' || (url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname)),
        'URL_HTTPS_REQUERIDA');
    return url;
}

async function obtenerHttp(url, unico) {
    const destino = new URL(url);
    if (unico) destino.searchParams.set('_fg_revision', randomUUID());
    let resp;
    try {
        resp = await fetch(destino, {
            redirect: 'manual',
            headers: { 'cache-control': 'no-cache', pragma: 'no-cache' },
            signal: AbortSignal.timeout(10000)
        });
    } catch { throw new Error('HTTP_NO_DISPONIBLE: ' + destino.pathname); }
    exigir(resp.status === 200, 'HTTP_' + resp.status + ': ' + destino.pathname);
    const bytes = Buffer.from(await resp.arrayBuffer());
    return { bytes, hash: sha(bytes), tipo: resp.headers.get('content-type') || '' };
}

async function publicacion(url, unico = false) {
    const pagina = await obtenerHttp(url, unico);
    exigir(/text\/html/i.test(pagina.tipo), 'HTTP_RESPUESTA_NO_HTML');
    const entrada = entradaHtml(pagina.bytes);
    const carpeta = entrada.slice(0, entrada.lastIndexOf('/') + 1);
    const archivos = {};
    await Promise.all(assetsClave.map(async nombre => {
        const respuesta = await obtenerHttp(new URL(carpeta + nombre, url), unico);
        exigir(/(?:java|ecma)script/i.test(respuesta.tipo), 'HTTP_ASSET_NO_JAVASCRIPT: ' + nombre);
        if (nombre === INDICE) exigir(respuesta.bytes.includes(Buffer.from('./' + OJO)), 'HTTP_ENTRADA_SIN_RUTA_USUARIOS');
        archivos[nombre] = respuesta.hash;
    }));
    return { entrada, hashHtml: pagina.hash, archivos };
}

function atomico(destino, bytes) {
    const temporal = path.join(path.dirname(destino), '.faregas-' + randomUUID() + '.tmp');
    try {
        fs.writeFileSync(temporal, bytes, { flag: 'wx' });
        if (process.platform === 'win32') {
            const ps = path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
            const comando = "$ErrorActionPreference='Stop'; [IO.File]::Replace($env:FG_ARCHIVO_TEMP,$env:FG_ARCHIVO_DESTINO,[System.Management.Automation.Language.NullString]::Value)";
            execFileSync(ps, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(comando, 'utf16le').toString('base64')], {
                env: { ...process.env, FG_ARCHIVO_TEMP: temporal, FG_ARCHIVO_DESTINO: destino },
                windowsHide: true, stdio: 'pipe'
            });
        } else {
            fs.renameSync(temporal, destino);
        }
    } finally {
        if (fs.existsSync(temporal)) fs.unlinkSync(temporal);
    }
}

function cargarPaquete() {
    const ruta = path.join(__dirname, 'INTEGRIDAD.json');
    exigir(hash(ruta) === PIN_INTEGRIDAD, 'MANIFIESTO_INCOMPATIBLE');
    const p = JSON.parse(leer(ruta));
    for (const cambio of p.cambios) {
        for (const v of cambio.variantes) {
            exigir(hash(path.join(__dirname, v.archivo)) === v.sha256, 'PAQUETE_INCOMPATIBLE: ' + v.archivo);
        }
    }
    return p;
}

function planBase(raiz, incluyePropia) {
    const p = cargarPaquete();
    for (const control of p.controlesOjo) {
        exigir(control.bases.includes(hash(path.join(raiz, control.destino))), 'CONTROL_OJO_INCOMPATIBLE: ' + control.destino);
    }
    const frontend = path.join(raiz, 'FRONTEND');
    const html = path.join(frontend, 'index.html');
    const antes = leer(html);
    exigir(entradaHtml(antes) === '/assets/' + INDICE, 'RELEASE_ACTIVO_REQUIERE_REVERSION');
    const cambios = p.cambios.filter(c => c.grupo === 'Ojo' || incluyePropia);
    const reemplazos = new Map();
    let auth = null;
    for (const cambio of cambios) {
        const destino = path.join(raiz, cambio.destino);
        const base = hash(destino);
        const variante = cambio.variantes.find(v => v.bases.includes(base) || v.sha256 === base);
        exigir(variante, 'HUELLA_BASE_INCOMPATIBLE: ' + cambio.destino);
        if (cambio.destino.startsWith('FRONTEND/')) {
            reemplazos.set(path.basename(destino), path.join(__dirname, variante.archivo));
        } else if (base !== variante.sha256) {
            auth = { destino, base, origen: path.join(__dirname, variante.archivo), nueva: variante.sha256 };
        }
    }
    if (!incluyePropia) {
        const indice = p.cambios.find(c => c.destino.endsWith('/' + INDICE));
        const h = hash(path.join(frontend, 'assets', INDICE));
        exigir(indice.variantes.some(v => v.bases.includes(h) || v.sha256 === h), 'INDICE_EN_DISCO_INCOMPATIBLE');
    }
    return { frontend, html, antes, reemplazos, auth };
}

function poblarAssets(origen, destino, reemplazos) {
    const archivos = fs.readdirSync(origen, { withFileTypes: true })
        .filter(e => !(e.isDirectory() && /^fg-[a-f0-9]{32}$/.test(e.name)));
    exigir(archivos.length <= 500 && archivos.every(e => e.isFile()), 'INVENTARIO_ASSETS_INCOMPATIBLE');
    const mapa = new Map();
    let total = 0;
    for (const e of archivos) {
        if (/\.(?:br|gz)$/i.test(e.name) && reemplazos.has(e.name.replace(/\.(?:br|gz)$/i, ''))) continue;
        const desde = reemplazos.get(e.name) || path.join(origen, e.name);
        total += fs.statSync(desde).size;
        exigir(total <= 128 * 1024 * 1024, 'TAMANO_ASSETS_INESPERADO');
        mapa.set(e.name, desde);
    }
    for (const nombre of assetsClave) exigir(mapa.has(nombre), 'ASSET_FALTANTE: ' + nombre);
    fs.mkdirSync(destino);
    for (const [nombre, desde] of mapa) fs.copyFileSync(desde, path.join(destino, nombre), fs.constants.COPYFILE_EXCL);
    return [...mapa.keys()];
}

function esperarPublicacion(actual, esperado) {
    exigir(actual.entrada === esperado.entrada && actual.hashHtml === esperado.hashHtml, 'HTTP_INDEX_NO_PUBLICADO');
    for (const nombre of assetsClave) exigir(actual.archivos[nombre] === esperado.archivos[nombre], 'HTTP_ASSET_DISTINTO: ' + nombre);
}

async function publicar({ raiz, url, id, modo }) {
    const p = planBase(raiz, modo === 'Ambos');
    const httpAntes = await publicacion(url, true);
    exigir(httpAntes.entrada === '/assets/' + INDICE, 'EL_SITIO_HTTP_APUNTA_A_OTRO_RELEASE');
    const carpeta = 'assets/fg-' + id;
    const destinoAssets = path.join(p.frontend, carpeta);
    const respaldo = path.join(raiz, 'BACKUP', 'publicacion-fg-' + id);
    fs.mkdirSync(respaldo);
    const htmlPrevio = path.join(respaldo, 'index.html');
    const authPrevio = path.join(respaldo, 'faregas-auth.service.js');
    fs.writeFileSync(htmlPrevio, p.antes, { flag: 'wx' });
    if (p.auth) {
        fs.copyFileSync(p.auth.destino, authPrevio, fs.constants.COPYFILE_EXCL);
        exigir(hash(authPrevio) === p.auth.base, 'RESPALDO_AUTH_DIFERENTE');
    }
    const archivos = poblarAssets(path.join(p.frontend, 'assets'), destinoAssets, p.reemplazos);
    const htmlNuevo = nuevaPagina(p.antes, carpeta);
    const esperado = { entrada: '/' + carpeta + '/' + INDICE, hashHtml: sha(htmlNuevo),
        archivos: Object.fromEntries(assetsClave.map(n => [n, hash(path.join(destinoAssets, n))])) };
    const meta = { id, modo, anteriorHtml: sha(p.antes), esperado, auth: p.auth && { base: p.auth.base, nueva: p.auth.nueva } };
    fs.writeFileSync(path.join(respaldo, 'estado.json'), JSON.stringify(meta), { flag: 'wx' });
    let cambioAuth = false;
    let cambioHtml = false;
    try {
        // La URL con nombre nuevo debe entregar bytes reales antes del cambio de entrada.
        for (const [nombre, h] of Object.entries(esperado.archivos)) {
            const r = await obtenerHttp(new URL('/' + carpeta + '/' + nombre, url), true);
            exigir(r.hash === h && /(?:java|ecma)script/i.test(r.tipo), 'RELEASE_HTTP_NO_ACCESIBLE: ' + nombre);
        }
        if (p.auth) {
            exigir(hash(p.auth.destino) === p.auth.base && hash(p.auth.origen) === p.auth.nueva, 'AUTH_CAMBIO_DURANTE_PUBLICACION');
            atomico(p.auth.destino, leer(p.auth.origen));
            cambioAuth = true;
            exigir(hash(p.auth.destino) === p.auth.nueva, 'AUTH_NO_PUBLICADO');
        }
        exigir(hash(p.html) === sha(p.antes), 'HTML_CAMBIO_DURANTE_PUBLICACION');
        atomico(p.html, htmlNuevo);
        cambioHtml = true;
        esperarPublicacion(await publicacion(url), esperado);
        esperarPublicacion(await publicacion(url, true), esperado);
    } catch (error) {
        if (cambioHtml && hash(p.html) === esperado.hashHtml) atomico(p.html, leer(htmlPrevio));
        if (cambioAuth && hash(p.auth.destino) === p.auth.nueva) atomico(p.auth.destino, leer(authPrevio));
        throw error;
    }
    return { resultado: 'PUBLICACION_HTTP_VERIFICADA', id, assets: archivos.length, anteriorHttp: httpAntes, actual: esperado };
}

function revertir(raiz, id) {
    const respaldo = path.join(raiz, 'BACKUP', 'publicacion-fg-' + id);
    const e = JSON.parse(leer(path.join(respaldo, 'estado.json')));
    exigir(e.id === id, 'RESPALDO_NO_CORRESPONDE');
    const html = path.join(raiz, 'FRONTEND', 'index.html');
    const anterior = path.join(respaldo, 'index.html');
    const auth = path.join(raiz, 'BACKEND', 'modules/faregas/services/faregas-auth.service.js');
    const authAnterior = path.join(respaldo, 'faregas-auth.service.js');
    exigir(hash(html) === e.esperado.hashHtml && hash(anterior) === e.anteriorHtml, 'REVERSION_HTML_NO_VERIFICADA');
    if (e.auth) exigir(hash(auth) === e.auth.nueva && hash(authAnterior) === e.auth.base, 'REVERSION_AUTH_NO_VERIFICADA');
    const instalado = leer(html);
    atomico(html, leer(anterior));
    try { if (e.auth) atomico(auth, leer(authAnterior)); }
    catch (error) { atomico(html, instalado); throw error; }
    return { resultado: 'REVERSION_COMPLETADA', id };
}

async function main() {
    const [accion, urlBruta, id, modo, autorizacion] = process.argv.slice(2);
    const raiz = 'C:/FAREGAS';
    const url = urlPermitida(urlBruta);
    if (accion === 'VerificarHttp') return publicacion(url);
    if (accion === 'Prevalidar') {
        const base = planBase(raiz, modo === 'Ambos');
        const normal = await publicacion(url);
        const fresca = await publicacion(url, true);
        const disco = Object.fromEntries(assetsClave.map(n => [n, hash(path.join(base.frontend, 'assets', n))]));
        return { resultado: 'PREVALIDACION_HTTP', disco, normal, fresca,
            ojoEsperado: hash(base.reemplazos.get(OJO)),
            diferenciasOjo: { normal: normal.archivos[OJO] !== disco[OJO], fresca: fresca.archivos[OJO] !== disco[OJO] } };
    }
    exigir(autorizacion === 'AUTORIZO_PUBLICACION_FAREGAS' && /^[a-f0-9]{32}$/.test(id || ''), 'AUTORIZACION_REQUERIDA');
    if (accion === 'Instalar') {
        exigir(['Ambos', 'Ojo'].includes(modo), 'ALCANCE_INVALIDO');
        return publicar({ raiz, url, id, modo });
    }
    if (accion === 'Revertir') return revertir(raiz, id);
    throw new Error('ACCION_INVALIDA');
}

if (require.main === module) {
    main().then(r => console.log(JSON.stringify(r, null, 2))).catch(e => {
        console.error(e.message);
        process.exitCode = 1;
    });
}
module.exports = { entradaHtml, nuevaPagina, publicacion, poblarAssets, publicar, revertir, planBase, urlPermitida, esperarPublicacion };

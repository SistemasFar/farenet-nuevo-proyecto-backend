const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');

const INDICE = 'index-Duklznp7.js';
const OJO = 'UsuariosView-DBESOZPi.js';
const API = 'faregas-usuarios.api-K1BY2KRd.js';
const RUNTIME = 'jsx-runtime-n5LQ9ujS.js';
const assetsClave = [INDICE, OJO, API, RUNTIME];
const PIN_INTEGRIDAD = 'DA95B478A96294B0F4A4EAAFBF2C0381EC9F1986EDB2B412104DCEAC654A28E7';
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
    const entrada = entradaHtml(antes);
    const prefijo = entrada.slice(0, entrada.lastIndexOf('/') + 1);
    exigir('/' + carpeta + '/' !== prefijo, 'HTML_BASE_NO_CORRESPONDE');
    exigir(!/<(?:script|link)\b[^>]*\bintegrity\s*=/i.test(antes.toString()), 'HTML_CON_SRI_REQUIERE_REVISION');
    return Buffer.from(antes.toString().replace(/(\b(?:src|href)=["'])\/assets\/(?:fg-[a-f0-9]{32}\/)?/g,
        '$1/' + carpeta + '/'));
}

function urlPermitida(valor) {
    const url = new URL(valor);
    exigir(!url.username && !url.password && !url.search && !url.hash, 'URL_SIN_CREDENCIALES_REQUERIDA');
    exigir(url.protocol === 'https:', 'URL_HTTPS_REQUERIDA');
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
    const frontend = path.join(raiz, 'FRONTEND');
    const html = path.join(frontend, 'index.html');
    const antes = leer(html);
    const entrada = entradaHtml(antes);
    const releaseActivo = entrada.startsWith('/assets/fg-');
    exigir(releaseActivo === Boolean(p.requiereRelease), 'RELEASE_BASE_INCOMPATIBLE');
    const carpetaActiva = entrada.slice(1, entrada.lastIndexOf('/'));
    const rutaActiva = destino => destino.replace(/^FRONTEND\/assets\//, 'FRONTEND/' + carpetaActiva + '/');
    for (const control of p.controlesOjo) {
        exigir(control.bases.includes(hash(path.join(raiz, rutaActiva(control.destino)))), 'CONTROL_OJO_INCOMPATIBLE: ' + control.destino);
    }
    const cambios = p.cambios.filter(c => c.grupo === 'Ojo' || incluyePropia);
    const reemplazos = new Map();
    const huellasNuevas = new Map();
    const backend = [];
    for (const cambio of cambios) {
        const destino = path.join(raiz, rutaActiva(cambio.destino));
        const base = hash(destino);
        const variante = cambio.variantes.find(v => v.bases.includes(base) || v.sha256 === base);
        exigir(variante, 'HUELLA_BASE_INCOMPATIBLE: ' + cambio.destino);
        if (cambio.destino.startsWith('FRONTEND/')) {
            const nombre = path.basename(destino);
            reemplazos.set(nombre, path.join(__dirname, variante.archivo));
            huellasNuevas.set(nombre, variante.sha256);
        } else if (base !== variante.sha256) {
            backend.push({ relativo: cambio.destino, destino, base, origen: path.join(__dirname, variante.archivo),
                nueva: variante.sha256, respaldo: path.basename(destino) });
        }
    }
    if (!incluyePropia && !p.requiereRelease) {
        const indice = p.cambios.find(c => c.destino.endsWith('/' + INDICE));
        const h = hash(path.join(frontend, carpetaActiva, INDICE));
        exigir(indice.variantes.some(v => v.bases.includes(h) || v.sha256 === h), 'INDICE_EN_DISCO_INCOMPATIBLE');
    }
    const huellasBase = Object.fromEntries([...new Set([
        ...cambios.map(c => c.destino),
        ...p.controlesOjo.map(c => c.destino),
        ...assetsClave.map(n => 'FRONTEND/assets/' + n)
    ])].map(n => [n, hash(path.join(raiz, rutaActiva(n)))]));
    const disco = { entrada: entradaHtml(antes), hashHtml: sha(antes),
        archivos: Object.fromEntries(assetsClave.map(n => [n, huellasBase['FRONTEND/assets/' + n]])) };
    return { frontend, carpetaActiva, html, antes, reemplazos, huellasNuevas, backend, huellasBase, disco };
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

function rutaPrevalidacion(raiz, id) {
    return path.join(raiz, 'BACKUP', 'prevalidacion-fg-' + id + '.json');
}

async function prevalidar({ raiz, url, id, modo }) {
    const p = planBase(raiz, modo === 'Ambos');
    const normal = await publicacion(url);
    const fresca = await publicacion(url, true);
    esperarPublicacion(fresca, p.disco);
    // Una caché anterior del ojo puede servir una variante conocida hasta el cambio de URL.
    const ojo = cargarPaquete().cambios.find(c => c.destino === 'FRONTEND/assets/' + OJO);
    const ojoConocido = ojo.variantes.some(v => v.bases.includes(normal.archivos[OJO]) || v.sha256 === normal.archivos[OJO]);
    exigir(ojoConocido, 'HTTP_ASSET_DISTINTO: ' + OJO);
    esperarPublicacion(normal, { ...p.disco, archivos: { ...p.disco.archivos, [OJO]: normal.archivos[OJO] } });
    const evidencia = { id, modo, url: url.href, fecha: new Date().toISOString(), integridad: PIN_INTEGRIDAD,
        disco: p.disco, huellasBase: p.huellasBase, normal, fresca };
    const archivo = rutaPrevalidacion(raiz, id);
    fs.writeFileSync(archivo, JSON.stringify(evidencia, null, 2), { flag: 'wx' });
    return { resultado: 'PREVALIDACION_HTTPS_REGISTRADA', id, archivo,
        ojoCacheAnterior: normal.archivos[OJO] !== p.disco.archivos[OJO] };
}

function publicar({ raiz, url, id, modo }) {
    const p = planBase(raiz, modo === 'Ambos');
    const registro = rutaPrevalidacion(raiz, id);
    exigir(fs.existsSync(registro), 'PREVALIDACION_HTTPS_REQUERIDA');
    const evidencia = JSON.parse(leer(registro));
    exigir(evidencia.id === id && evidencia.modo === modo && evidencia.url === url.href &&
        evidencia.integridad === PIN_INTEGRIDAD, 'PREVALIDACION_NO_CORRESPONDE');
    esperarPublicacion(evidencia.fresca, p.disco);
    exigir(Object.entries(p.huellasBase).every(([n, h]) => evidencia.huellasBase[n] === h),
        'HUELLA_CAMBIO_DESPUES_DE_PREVALIDAR');
    const carpeta = 'assets/fg-' + id;
    const destinoAssets = path.join(p.frontend, carpeta);
    const respaldo = path.join(raiz, 'BACKUP', 'publicacion-fg-' + id);
    fs.mkdirSync(respaldo);
    const htmlPrevio = path.join(respaldo, 'index.html');
    fs.writeFileSync(htmlPrevio, p.antes, { flag: 'wx' });
    for (const cambio of p.backend) {
        const archivo = path.join(respaldo, cambio.respaldo);
        fs.copyFileSync(cambio.destino, archivo, fs.constants.COPYFILE_EXCL);
        exigir(hash(archivo) === cambio.base, 'RESPALDO_BACKEND_DIFERENTE: ' + cambio.relativo);
    }
    const archivos = poblarAssets(path.join(p.frontend, p.carpetaActiva), destinoAssets, p.reemplazos);
    const htmlNuevo = nuevaPagina(p.antes, carpeta);
    const esperado = { entrada: '/' + carpeta + '/' + INDICE, hashHtml: sha(htmlNuevo),
        archivos: Object.fromEntries(assetsClave.map(n => {
            const h = hash(path.join(destinoAssets, n));
            exigir(h === (p.huellasNuevas.get(n) || p.disco.archivos[n]), 'ASSET_LOCAL_NO_VERIFICADO: ' + n);
            return [n, h];
        })) };
    const meta = { id, modo, url: url.href, anteriorHtml: sha(p.antes), esperado,
        backend: p.backend.map(({ relativo, base, nueva }) => ({ relativo, base, nueva })) };
    fs.writeFileSync(path.join(respaldo, 'estado.json'), JSON.stringify(meta), { flag: 'wx' });
    const aplicados = [];
    let cambioHtml = false;
    try {
        for (const cambio of p.backend) {
            exigir(hash(cambio.destino) === cambio.base && hash(cambio.origen) === cambio.nueva,
                'BACKEND_CAMBIO_DURANTE_PUBLICACION: ' + cambio.relativo);
            atomico(cambio.destino, leer(cambio.origen));
            aplicados.push(cambio);
            exigir(hash(cambio.destino) === cambio.nueva, 'BACKEND_NO_PUBLICADO: ' + cambio.relativo);
        }
        exigir(hash(p.html) === sha(p.antes), 'HTML_CAMBIO_DURANTE_PUBLICACION');
        atomico(p.html, htmlNuevo);
        cambioHtml = true;
        exigir(hash(p.html) === esperado.hashHtml, 'HTML_NO_PUBLICADO');
    } catch (error) {
        if (cambioHtml && hash(p.html) === esperado.hashHtml) atomico(p.html, leer(htmlPrevio));
        for (const cambio of aplicados.reverse()) {
            if (hash(cambio.destino) === cambio.nueva) atomico(cambio.destino, leer(path.join(respaldo, cambio.respaldo)));
        }
        throw error;
    }
    return { resultado: 'PUBLICACION_LOCAL_INSTALADA_PENDIENTE_HTTPS', id, assets: archivos.length };
}

async function verificarHttp({ raiz, url, id }) {
    const respaldo = path.join(raiz, 'BACKUP', 'publicacion-fg-' + id);
    const e = JSON.parse(leer(path.join(respaldo, 'estado.json')));
    exigir(e.id === id && e.url === url.href, 'PUBLICACION_NO_CORRESPONDE');
    esperarPublicacion(await publicacion(url), e.esperado);
    esperarPublicacion(await publicacion(url, true), e.esperado);
    return { resultado: 'PUBLICACION_HTTP_VERIFICADA', id, actual: e.esperado };
}

function revertir(raiz, id) {
    const respaldo = path.join(raiz, 'BACKUP', 'publicacion-fg-' + id);
    const e = JSON.parse(leer(path.join(respaldo, 'estado.json')));
    exigir(e.id === id, 'RESPALDO_NO_CORRESPONDE');
    const html = path.join(raiz, 'FRONTEND', 'index.html');
    const anterior = path.join(respaldo, 'index.html');
    exigir(hash(html) === e.esperado.hashHtml && hash(anterior) === e.anteriorHtml, 'REVERSION_HTML_NO_VERIFICADA');
    const permitidos = cargarPaquete().cambios.filter(c => c.destino.startsWith('BACKEND/')).map(c => c.destino);
    exigir(Array.isArray(e.backend) && new Set(e.backend.map(c => c.relativo)).size === e.backend.length, 'RESPALDO_NO_CORRESPONDE');
    const cambios = e.backend.map(cambio => {
        exigir(permitidos.includes(cambio.relativo), 'DESTINO_REVERSION_NO_AUTORIZADO');
        const destino = path.join(raiz, cambio.relativo);
        const copia = path.join(respaldo, path.basename(destino));
        exigir(hash(destino) === cambio.nueva && hash(copia) === cambio.base, 'REVERSION_BACKEND_NO_VERIFICADA: ' + cambio.relativo);
        return { destino, copia, instalado: leer(destino) };
    });
    const instalado = leer(html);
    atomico(html, leer(anterior));
    const restaurados = [];
    try {
        for (const cambio of cambios) {
            atomico(cambio.destino, leer(cambio.copia));
            restaurados.push(cambio);
        }
    } catch (error) {
        for (const cambio of restaurados.reverse()) atomico(cambio.destino, cambio.instalado);
        atomico(html, instalado);
        throw error;
    }
    return { resultado: 'REVERSION_COMPLETADA', id };
}

async function main() {
    const [accion, urlBruta, id, modo, autorizacion] = process.argv.slice(2);
    const raiz = 'C:/FAREGAS';
    const url = urlPermitida(urlBruta);
    exigir(/^[a-f0-9]{32}$/.test(id || ''), 'ID_REQUERIDO');
    exigir(modo === 'Ambos', 'ALCANCE_INVALIDO');
    if (accion === 'Prevalidar') return prevalidar({ raiz, url, id, modo });
    if (accion === 'VerificarHttp') return verificarHttp({ raiz, url, id });
    exigir(autorizacion === 'AUTORIZO_PUBLICACION_FAREGAS', 'AUTORIZACION_REQUERIDA');
    if (accion === 'Instalar') return publicar({ raiz, url, id, modo });
    if (accion === 'Revertir') return revertir(raiz, id);
    throw new Error('ACCION_INVALIDA');
}

if (require.main === module) {
    main().then(r => console.log(JSON.stringify(r, null, 2))).catch(e => {
        console.error(e.message);
        process.exitCode = 1;
    });
}
module.exports = { entradaHtml, nuevaPagina, publicacion, poblarAssets, publicar, revertir, planBase, urlPermitida,
    esperarPublicacion, prevalidar, verificarHttp };

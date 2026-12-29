const MAX_PDF_BYTES = 15 * 1024 * 1024;

const FORMATOS = {
    pdf: { ruta: /\.pdf$/i, accept: 'application/pdf' },
    xml: { ruta: /\.xml$/i, accept: 'application/xml, text/xml' },
    cdr: { ruta: /\.(cdr|xml|zip)$/i, accept: '*/*' }
};

/** Extensión y tipo reales según el contenido recibido; null si no corresponde al formato pedido. */
const reconocerContenido = (formato, buffer) => {
    if (formato === 'pdf') {
        return buffer.subarray(0, 5).toString() === '%PDF-' ? { extension: 'pdf', mime: 'application/pdf' } : null;
    }
    if (formato === 'cdr' && buffer.subarray(0, 2).toString('latin1') === 'PK') {
        return { extension: 'zip', mime: 'application/zip' };
    }
    const inicio = buffer.subarray(0, 200).toString('utf8').replace(/^\uFEFF/, '').trimStart();
    return inicio.startsWith('<') && !/^<(!doctype\s+html|html)/i.test(inicio)
        ? { extension: 'xml', mime: 'application/xml' } : null;
};

const errorConCodigo = (codigo, statusCode) => {
    const error = new Error(codigo);
    error.code = codigo;
    error.statusCode = statusCode;
    return error;
};

const validarEnlaceNubefact = (enlace, formato = 'pdf') => {
    let url;
    try {
        url = new URL(String(enlace || ''));
    } catch {
        throw errorConCodigo('ENLACE_NUBEFACT_INVALIDO', 409);
    }

    const host = url.hostname.toLowerCase();
    const hostPermitido = host === 'nubefact.com' || host.endsWith('.nubefact.com');
    if (url.protocol !== 'https:' || !hostPermitido || !FORMATOS[formato].ruta.test(url.pathname)) {
        throw errorConCodigo('ENLACE_NUBEFACT_INVALIDO', 409);
    }
    return url;
};

const descargarArchivoNubefact = async (enlace, formato = 'pdf', fetchImpl = global.fetch) => {
    const invalido = formato === 'pdf' ? 'PDF_NUBEFACT_INVALIDO' : 'ARCHIVO_NUBEFACT_INVALIDO';
    let url = validarEnlaceNubefact(enlace, formato);
    let response = null;
    for (let redireccion = 0; redireccion <= 3; redireccion += 1) {
        try {
            response = await fetchImpl(url, {
                method: 'GET',
                redirect: 'manual',
                signal: AbortSignal.timeout(20_000),
                headers: { Accept: FORMATOS[formato].accept }
            });
        } catch {
            throw errorConCodigo('DESCARGA_NUBEFACT_FALLIDA', 502);
        }
        if (response.status < 300 || response.status >= 400) break;
        const destino = response.headers.get('location');
        if (!destino || redireccion === 3) throw errorConCodigo('DESCARGA_NUBEFACT_FALLIDA', 502);
        url = validarEnlaceNubefact(new URL(destino, url).toString(), formato);
    }

    if ([404, 410].includes(response?.status)) throw errorConCodigo('ARCHIVO_NO_EXISTE_EN_NUBEFACT', 404);
    if (!response?.ok) throw errorConCodigo('DESCARGA_NUBEFACT_FALLIDA', 502);
    const contentLength = Number(response.headers.get('content-length') || 0);
    if (contentLength > MAX_PDF_BYTES) throw errorConCodigo(invalido, 502);

    const buffer = Buffer.from(await response.arrayBuffer());
    const tipo = buffer.length > 0 && buffer.length <= MAX_PDF_BYTES ? reconocerContenido(formato, buffer) : null;
    if (!tipo) throw errorConCodigo(invalido, 502);
    return { contenido: buffer, ...tipo };
};

const descargarPdfNubefact = async (enlace, fetchImpl = global.fetch) =>
    (await descargarArchivoNubefact(enlace, 'pdf', fetchImpl)).contenido;

module.exports = {
    MAX_PDF_BYTES,
    validarEnlaceNubefact,
    descargarArchivoNubefact,
    descargarPdfNubefact
};

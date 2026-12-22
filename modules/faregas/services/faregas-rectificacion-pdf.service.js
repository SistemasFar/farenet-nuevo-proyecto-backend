const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const certificadoPdfService = require('./faregas-certificado-pdf.service');

const RAIZ_BACKEND = path.resolve(__dirname, '../../..');
const rutaConfigurada = process.env.FAREGAS_RECTIFICACION_PDF_PATH?.trim();
const DIRECTORIO_VERSIONES = path.resolve(
    RAIZ_BACKEND, rutaConfigurada || 'uploads/faregas/certificados-versiones'
);

const limpiarSegmento = (valor) => String(valor || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

const rutaRelativa = (rutaAbsoluta) => path.relative(RAIZ_BACKEND, rutaAbsoluta)
    .split(path.sep)
    .join('/');

const resolverRutaAlmacenada = (enlace) => {
    if (!enlace) return null;
    const valor = String(enlace).trim();
    if (!valor) return null;
    const absoluta = path.isAbsolute(valor)
        ? valor
        : path.resolve(RAIZ_BACKEND, valor);
    return path.resolve(absoluta);
};

/**
 * Genera un PDF persistente e inmutable para una versión de rectificación.
 * Cada llamada usa un nombre único; nunca sobrescribe un PDF histórico.
 */
const generarPdfVersionPersistente = async ({
    html,
    certificadoId,
    numeroCertificado,
    numeroVersion,
    tipo = 'RECTIFICACION'
}) => {
    let temporal = null;
    let copia = null;
    let operacion = 'preparar_destino';
    try {
        const carpeta = path.join(DIRECTORIO_VERSIONES, String(Number(certificadoId) || 'sin-id'));
        fs.mkdirSync(carpeta, { recursive: true });
        const referencia = limpiarSegmento(numeroCertificado || certificadoId) || 'CERTIFICADO';
        const version = limpiarSegmento(numeroVersion || 'v');
        const tipoArchivo = limpiarSegmento(tipo) || 'RECTIFICACION';
        const destino = path.join(carpeta, `${version}-${tipoArchivo}-${crypto.randomUUID()}.pdf`);

        operacion = 'renderizar';
        temporal = await certificadoPdfService.generarPdfTemporal({
            html,
            certificadoId,
            numeroCertificado
        });
        operacion = 'validar_resultado';
        const cabecera = Buffer.alloc(5);
        const archivoTemporal = fs.openSync(temporal.pdfPath, 'r');
        try {
            fs.readSync(archivoTemporal, cabecera);
        } finally {
            fs.closeSync(archivoTemporal);
        }
        if (cabecera.toString('ascii') !== '%PDF-') {
            throw Object.assign(new Error('El motor no devolvió un archivo PDF válido.'), { code: 'PDF_INVALIDO' });
        }
        operacion = 'persistir';
        copia = path.join(carpeta, `.${crypto.randomUUID()}.tmp`);
        fs.copyFileSync(temporal.pdfPath, copia, fs.constants.COPYFILE_EXCL);
        fs.renameSync(copia, destino);
        copia = null;
        return {
            pdfPath: destino,
            enlace: rutaRelativa(destino),
            filename: `CERTIFICADO-${referencia}-${tipoArchivo}.pdf`,
            limpiar: () => {
                try {
                    if (fs.existsSync(destino)) fs.unlinkSync(destino);
                } catch (error) {
                    console.error('[FAREGAS_RECTIFICACION_PDF_CLEANUP]', error.message);
                }
            }
        };
    } catch (error) {
        error.operacionPdf = operacion;
        error.tipoPdf = tipo;
        throw error;
    } finally {
        if (copia) {
            try {
                fs.unlinkSync(copia);
            } catch (error) {
                if (error.code !== 'ENOENT') {
                    console.error('[FAREGAS_RECTIFICACION_PDF_CLEANUP]', error.code);
                }
            }
        }
        temporal?.limpiar?.();
    }
};

const existePdf = (ruta) => Boolean(ruta) && fs.existsSync(ruta);

module.exports = {
    DIRECTORIO_VERSIONES,
    generarPdfVersionPersistente,
    resolverRutaAlmacenada,
    existePdf,
    rutaRelativa
};

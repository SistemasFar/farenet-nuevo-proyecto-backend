const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const [backend, chrome] = process.argv.slice(2);
let directorio;
const generados = [];
function codigo(error) {
    return error.code || /^([A-Z0-9_]+):/.exec(error.message || '')?.[1] || 'ERROR_PDF';
}
(async () => {
    if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('PLATAFORMA_NO_COMPATIBLE: Windows x64 requerido');
    const base = path.resolve(backend, 'uploads/faregas/certificados-versiones');
    directorio = fs.mkdtempSync(path.join(base, '.sonda-motor-'));
    process.env.CHROME_BIN = chrome;
    process.env.FAREGAS_CHROME_NO_SANDBOX = 'false';
    process.env.FAREGAS_RECTIFICACION_PDF_PATH = directorio;
    const services = path.join(backend, 'modules/faregas/services');
    const motor = require(path.join(services, 'faregas-pdf-generator.service.js'));
    const detectado = motor.detectarNavegador();
    if (!detectado || path.resolve(detectado).toLowerCase() !== path.resolve(chrome).toLowerCase()) {
        throw new Error('MOTOR_PORTATIL_NO_SELECCIONADO: El generador no seleccionó el motor del paquete');
    }
    const pdf = require(path.join(services, 'faregas-rectificacion-pdf.service.js'));
    const huellas = [];
    for (const [i, tipo] of ['ORIGINAL', 'RECTIFICADA'].entries()) {
        const ruedas = i === 0 ? 6 : 4;
        const archivo = await pdf.generarPdfVersionPersistente({
            html: '<!doctype html><meta charset="utf-8"><style>body{font-family:Arial}</style><h1>Prueba técnica FAREGAS</h1><p>Ruedas: ' + ruedas + '</p>',
            certificadoId: 1, numeroCertificado: 'SONDA-LOCAL', numeroVersion: 'v' + (i + 1), tipo
        });
        generados.push(archivo);
        const ruta = pdf.resolverRutaAlmacenada(archivo.enlace);
        if (path.resolve(ruta) !== path.resolve(archivo.pdfPath)) throw new Error('ENLACE_PDF_INCONSISTENTE');
        const bytes = fs.readFileSync(ruta);
        if (!bytes.subarray(0, 5).equals(Buffer.from('%PDF-')) || bytes.length < 500) throw new Error('PDF_INVALIDO');
        huellas.push(createHash('sha256').update(bytes).digest('hex'));
    }
    if (huellas[0] === huellas[1]) throw new Error('PDF_DUPLICADO');
    console.log('SONDA_PDF_ORIGINAL_Y_RECTIFICADO_OK');
})().catch(error => {
    const resumen = String(error.message || '').split(/[\r\n(]/, 1)[0].replace(/, (open|mkdir|mkdtemp|rename|copyfile)\b.*/, '').slice(0, 180);
    console.error(JSON.stringify({ codigo: codigo(error), operacion: error.operacionPdf, tipo: error.tipoPdf, mensaje: resumen }));
    process.exitCode = 1;
}).finally(() => {
    for (const archivo of generados) archivo.limpiar();
    if (directorio) {
        try {
            const sub = path.join(directorio, '1');
            if (fs.existsSync(sub)) fs.rmdirSync(sub);
            fs.rmdirSync(directorio);
        } catch (error) {
            console.error('SONDA_TEMPORALES_PENDIENTES', codigo(error));
            process.exitCode = 1;
        }
    }
});

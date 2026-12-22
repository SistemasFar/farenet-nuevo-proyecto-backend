/**
 * Nombre único de los archivos que FAREGAS entrega para descargar. Se arma siempre con el número real del documento;
 * no interviene en las rutas donde los PDF quedan almacenados.
 */
const limpiar = (valor) => String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 100);

const unir = (partes, extension) => `${partes.map(limpiar).filter(Boolean).join('_')}.${extension}`;

const TIPOS_COMPROBANTE = {
    FACTURA: 'Factura', BOLETA: 'Boleta', CREDITO: 'Nota_Credito', NOTA_CREDITO: 'Nota_Credito',
    DEBITO: 'Nota_Debito', NOTA_DEBITO: 'Nota_Debito'
};

/** Serie y número con ocho dígitos, como aparecen en el comprobante impreso. */
const referenciaComprobante = ({ serie, numero, nroComprobante, nro_comprobante: nroFila } = {}) => {
    if (serie && numero) return `${serie}-${String(numero).padStart(8, '0')}`;
    const partes = /^\s*([A-Za-z0-9]{4})\s*-\s*0*(\d+)\s*$/.exec(String(nroComprobante || nroFila || ''));
    return partes ? `${partes[1]}-${partes[2].padStart(8, '0')}` : '';
};

const nombreComprobante = (documento = {}, { extension = 'pdf', detalle = '' } = {}) => {
    const tipo = String(documento.tipo || documento.tipo_comprobante || documento.tipoComprobante || '').toUpperCase();
    const referencia = referenciaComprobante(documento) || `sin-numero-${documento.id || 'pendiente'}`;
    return unir([TIPOS_COMPROBANTE[tipo] || 'Comprobante', referencia, detalle], extension);
};

const nombreCertificado = (numero, { detalle = '', extension = 'pdf' } = {}) =>
    unir(['Certificado', numero || 'sin-numero', detalle], extension);

const nombreDuplicado = (numero, { detalle = '' } = {}) => unir(['Certificado_Duplicado', numero, detalle], 'pdf');

/** El adjunto conserva su extensión original (PDF, DOC o DOCX). */
const nombreEsquela = (numero, nombreOriginal) => {
    const extension = /\.([A-Za-z0-9]{1,5})$/.exec(String(nombreOriginal || ''))?.[1]?.toLowerCase() || 'pdf';
    return unir(['Esquela', numero || 'sin-numero'], extension);
};

/** `Access-Control-Expose-Headers` permite que la interfaz use este mismo nombre también en el entorno local. */
const prepararDescarga = (res, nombre, { enLinea = false } = {}) => {
    res.setHeader('Content-Disposition', `${enLinea ? 'inline' : 'attachment'}; filename="${nombre}"`);
    res.append('Access-Control-Expose-Headers', 'Content-Disposition');
};

module.exports = {
    limpiar, unir, referenciaComprobante, nombreComprobante, nombreCertificado, nombreDuplicado, nombreEsquela,
    prepararDescarga
};

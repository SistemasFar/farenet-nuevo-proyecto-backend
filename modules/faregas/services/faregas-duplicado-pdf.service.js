/**
 * El duplicado parte del documento almacenado, sin sellos ni superposiciones. El
 * número nuevo y la referencia al certificado que reemplaza los agrega
 * faregas-certificado-reemplazo.service.js.
 */
const prepararHtmlDuplicado = (html) => {
    const contenido = String(html || '');
    if (!contenido.trim()) {
        const error = new Error('CERTIFICADO_SIN_CONTENIDO');
        error.statusCode = 409;
        throw error;
    }
    return contenido;
};

module.exports = { prepararHtmlDuplicado };

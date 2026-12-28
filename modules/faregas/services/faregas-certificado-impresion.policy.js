// Un certificado anulado o reemplazado conserva sus datos e historial, pero nunca vuelve a entregarse como documento vigente.
const bloqueo = (code, message) => Object.assign(new Error(message), { code, statusCode: 409 });

const errorAnulado = (numero) => bloqueo('CERTIFICADO_ANULADO_NO_IMPRIMIBLE',
    `El certificado${numero ? ` ${numero}` : ''} se encuentra ANULADO y no puede ser impreso.`);

const exigirNoAnulado = (certificado) => {
    if (String(certificado?.estado || '').toUpperCase() === 'ANULADO') {
        throw errorAnulado(certificado.numeroCertificado || certificado.numero_certificado);
    }
};

/** Reemplazado por una certificación por esquela: sigue EMITIDO en la base, pero el documento válido es el nuevo. */
const exigirSinReemplazoPorEsquela = async (queryable, certificadoId) => {
    const reemplazo = await require('./faregas-certificado-esquela.service').reemplazoVigente(queryable, certificadoId);
    if (reemplazo) {
        const { rows: [fila] } = await queryable.query('SELECT numero_certificado AS numero FROM fg_certificado WHERE id = $1', [certificadoId]);
        const numero = fila?.numero;
        throw bloqueo('CERTIFICADO_REEMPLAZADO',
            `El certificado${numero ? ` ${numero}` : ''} fue reemplazado por el ${reemplazo.numero || 'certificado emitido por esquela'} y no puede ser impreso. Imprima el certificado vigente.`);
    }
};

const esBloqueoImpresion = (error) => ['CERTIFICADO_ANULADO_NO_IMPRIMIBLE', 'CERTIFICADO_REEMPLAZADO'].includes(error?.code);

module.exports = { exigirNoAnulado, exigirSinReemplazoPorEsquela, esBloqueoImpresion };

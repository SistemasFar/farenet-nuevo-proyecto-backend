const { ESTADO_NOTA_SQL } = require('./faregas-nubefact-historial.policy');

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

/**
 * Nota de crédito autorizada que deja sin efecto todo el comprobante del certificado: motivo 01 o 02 por el importe completo.
 * Las pendientes, rechazadas, parciales y de corrección (03) no cuentan. En DEMO NubeFact nunca informa aceptación de
 * SUNAT, así que, igual que con los comprobantes, vale la nota ya generada con número y archivo. El estado se lee del
 * historial: eliminar después la nota en NubeFact no la convierte en rechazada ni devuelve la vigencia al certificado.
 */
const NOTA_CREDITO_TOTAL_SQL = (certificadoId) => `
    SELECT nct.id, nct.nro_comprobante AS numero, NOT efe.aceptada AS demo
    FROM fg_credito nct JOIN fg_facturacion fnc ON fnc.id = nct.facturacion_id
    CROSS JOIN LATERAL (SELECT ${ESTADO_NOTA_SQL('nct')} AS estado) hist
    CROSS JOIN LATERAL (SELECT hist.estado = 'ACEPTADO' AND (nct.aceptada_sunat IS TRUE OR nct.estado <> 'ACEPTADO') AS aceptada) efe
    WHERE fnc.certificado_id = ${certificadoId}
      AND LPAD(nct.motivo_codigo, 2, '0') IN ('01', '02')
      AND fnc.importe_total > 0 AND ABS(nct.importe_total - fnc.importe_total) <= 0.02
      AND (efe.aceptada
        OR (UPPER(fnc.entorno_facturador) = 'DEMO' AND hist.estado IN ('PENDIENTE', 'ACEPTADO')
            AND NULLIF(BTRIM(nct.nro_comprobante), '') IS NOT NULL
            AND COALESCE(NULLIF(BTRIM(nct.enlace_pdf), ''), NULLIF(BTRIM(nct.enlace_xml), '')) IS NOT NULL))
    ORDER BY nct.id DESC LIMIT 1`;

const notaCreditoTotal = async (queryable, certificadoId) => {
    const { rows: [nota] } = await queryable.query(NOTA_CREDITO_TOTAL_SQL('$1'), [certificadoId]);
    return nota ? { id: Number(nota.id), numero: nota.numero, demo: nota.demo } : null;
};

const exigirSinNotaCreditoTotal = async (queryable, certificadoId) => {
    const nota = await notaCreditoTotal(queryable, certificadoId);
    if (!nota) return;
    const { rows: [fila] } = await queryable.query('SELECT numero_certificado AS numero FROM fg_certificado WHERE id = $1', [certificadoId]);
    throw bloqueo('CERTIFICADO_CON_NOTA_CREDITO',
        `Certificado${fila?.numero ? ` ${fila.numero}` : ''} invalidado por nota de crédito ${nota.numero}.`);
};

const esBloqueoImpresion = (error) => ['CERTIFICADO_ANULADO_NO_IMPRIMIBLE', 'CERTIFICADO_REEMPLAZADO', 'CERTIFICADO_CON_NOTA_CREDITO'].includes(error?.code);

module.exports = {
    exigirNoAnulado, exigirSinReemplazoPorEsquela, exigirSinNotaCreditoTotal, notaCreditoTotal, NOTA_CREDITO_TOTAL_SQL, esBloqueoImpresion
};

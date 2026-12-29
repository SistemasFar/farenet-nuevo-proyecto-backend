/**
 * Qué dice realmente el historial de NubeFact sobre un documento.
 *
 * Consultar no emite ni rechaza nada. Cuando el documento fue eliminado en NubeFact (posible en DEMO), la consulta
 * responde con un error y el cliente compartido lo informa como REJECTED, igual que un rechazo de emisión. Aquí se
 * separan ambos casos: un documento ya generado no pasa a "rechazado" porque después no se lo encuentre.
 */
const CODIGO_NO_EXISTE = '24';
const PATRON_NO_EXISTE = '(documento|comprobante)[^.|]{0,60}(no existe|inexistente)|no se encontr(o|ó) el (documento|comprobante)|no fue enviado a nubefact';
const EXPRESION_NO_EXISTE = new RegExp(PATRON_NO_EXISTE, 'i');

const texto = (valor) => {
    if (valor === undefined || valor === null) return '';
    return typeof valor === 'string' ? valor : JSON.stringify(valor);
};

const esDocumentoNoEncontrado = (resultado) => {
    const data = resultado?.data || {};
    if (String(data.codigo ?? '').trim() === CODIGO_NO_EXISTE) return true;
    return [data.errors, data.error, data.sunat_description, data.mensaje, data.message, resultado?.reason, resultado?.error]
        .some((valor) => EXPRESION_NO_EXISTE.test(texto(valor)));
};

/** El proveedor generó el documento: dejó su archivo, un ticket de baja o la aceptación de SUNAT. */
const fueGenerado = (documento) => documento?.aceptada_sunat === true
    || [documento?.enlace_pdf, documento?.enlace_xml, documento?.ticket_sunat].some((valor) => String(valor || '').trim() !== '');

/** La consulta falló o no encontró el documento. Un rechazo de SUNAT llega sin `errors`, con su código o descripción. */
const consultaSinRespuestaFiscal = (resultado) => esDocumentoNoEncontrado(resultado)
    || resultado?.status === 'ERROR'
    || (resultado?.status === 'REJECTED' && texto(resultado?.data?.errors || resultado?.data?.error).trim() !== '');

const conservarEstadoTrasConsulta = (documento, resultado) => fueGenerado(documento) && consultaSinRespuestaFiscal(resultado);

const NO_ENCONTRADO_SQL = (o) => `(COALESCE(${o}.respuesta->>'codigo', '') = '${CODIGO_NO_EXISTE}'
        OR CONCAT_WS(' | ', ${o}.respuesta->>'errors', ${o}.respuesta->>'error', ${o}.error) ~* '${PATRON_NO_EXISTE}')`;

/** Última respuesta que sí informó el estado fiscal: ignora consultas fallidas, sin terminar o "no existe". */
const ULTIMO_RESULTADO_SQL = (columna, id) => `(SELECT o.estado FROM fg_documento_electronico_operacion o
        WHERE o.${columna} = ${id} AND o.operacion IN ('EMITIR', 'CONSULTAR') AND o.respuesta IS NOT NULL
          AND NOT (o.operacion = 'CONSULTAR' AND (o.estado IN ('ERROR', 'PENDIENTE')
            OR NULLIF(BTRIM(COALESCE(o.respuesta->>'errors', o.respuesta->>'error')), '') IS NOT NULL OR ${NO_ENCONTRADO_SQL('o')}))
        ORDER BY o.id DESC LIMIT 1)`;

/**
 * Estado de una nota de crédito según su historial, sin escribir en la base: corrige la lectura de las notas que
 * versiones anteriores marcaron RECHAZADO o ERROR por una consulta sin respuesta, después de haberse generado.
 */
const ESTADO_NOTA_SQL = (n) => `(CASE WHEN ${n}.estado IN ('RECHAZADO', 'ERROR')
        AND COALESCE(NULLIF(BTRIM(${n}.enlace_pdf), ''), NULLIF(BTRIM(${n}.enlace_xml), '')) IS NOT NULL
    THEN CASE ${ULTIMO_RESULTADO_SQL('credito_id', `${n}.id`)}
        WHEN 'ACEPTADO' THEN 'ACEPTADO' WHEN 'PROCESANDO' THEN 'PENDIENTE' ELSE ${n}.estado END
    ELSE ${n}.estado END)`;

/** TRUE si la última consulta terminada respondió que el documento no existe en NubeFact. */
const NO_ENCONTRADO_EN_NUBEFACT_SQL = (columna, id) => `COALESCE((SELECT ${NO_ENCONTRADO_SQL('o')}
        FROM fg_documento_electronico_operacion o
        WHERE o.${columna} = ${id} AND o.operacion = 'CONSULTAR' AND o.respuesta IS NOT NULL
        ORDER BY o.id DESC LIMIT 1), FALSE)`;

module.exports = {
    esDocumentoNoEncontrado, fueGenerado, consultaSinRespuestaFiscal, conservarEstadoTrasConsulta,
    ESTADO_NOTA_SQL, NO_ENCONTRADO_EN_NUBEFACT_SQL
};

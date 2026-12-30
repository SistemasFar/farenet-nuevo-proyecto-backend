/**
 * Número que corresponde a cada comprobante cuando el certificado fue reemplazado por rectificación o duplicado.
 *
 * El comprobante de un certificado conserva el número con el que se emitió, aunque después haya recibido otro.
 * El comprobante de un duplicado corresponde al número que entregó ese duplicado.
 */

/** @param {string} alias alias de fg_certificado */
const numeroOriginalSql = (alias) => `COALESCE((SELECT prim.numero_anterior FROM fg_certificado_reemplazo prim
    WHERE prim.certificado_id = ${alias}.id AND prim.orden = 1), ${alias}.numero_certificado)`;

/** @param {string} alias alias de fg_certificado_duplicado */
const numeroDuplicadoSql = (alias) => `COALESCE((SELECT prop.numero_nuevo FROM fg_certificado_reemplazo prop
    WHERE prop.duplicado_id = ${alias}.id), ${alias}.numero_certificado_snapshot)`;

/** Número vigente que sustituye a `numero` en ese certificado, siguiendo toda la cadena; NULL si no fue reemplazado. */
const numeroVigenteSql = (numero, certificadoId) => `(SELECT vig.numero_certificado FROM fg_certificado_reemplazo ant
    JOIN fg_certificado vig ON vig.id = ant.certificado_id WHERE ant.numero_anterior = ${numero} AND ant.certificado_id = ${certificadoId} LIMIT 1)`;

module.exports = { numeroOriginalSql, numeroDuplicadoSql, numeroVigenteSql };

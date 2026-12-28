'use strict';
/**
 * Fechas del calendario de Lima en SQL. Ninguna depende de la zona horaria de PostgreSQL ni de la del proceso Node.
 *
 * - Una columna DATE no tiene hora. Si pg la entrega como Date de JavaScript, queda a medianoche de la zona del servidor
 *   (UTC en AWS) y al mostrarla en Lima retrocede un día. Por eso sale de la consulta como texto AAAA-MM-DD.
 * - Una columna timestamp sin zona guarda la hora de la sesión que la escribió. "::timestamptz" la interpreta en esa misma
 *   zona; aplicarle directamente AT TIME ZONE 'America/Lima' la toma como si ya fuera hora de Lima y la adelanta 5 horas.
 *   Con una columna timestamptz la conversión no cambia nada, así que sirve para las dos.
 */
const instanteSql = (columna) => `(${columna})::timestamptz`;
const diaLimaSql = (columna) => `(${instanteSql(columna)} AT TIME ZONE 'America/Lima')::date`;
const fechaTextoSql = (columna) => `(${columna})::date::text`;
/** Primer instante del día indicado, en Lima. Para filtrar "desde" (>=) y, con días = 1, "hasta" (<). */
const inicioDiaLimaSql = (fecha, dias = 0) => `(((${fecha})::date + ${Number(dias)})::timestamp AT TIME ZONE 'America/Lima')`;

module.exports = { instanteSql, diaLimaSql, fechaTextoSql, inicioDiaLimaSql };

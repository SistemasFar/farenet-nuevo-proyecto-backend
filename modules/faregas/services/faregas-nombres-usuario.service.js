const db = require('../../../config/database');
const usuarioPerfilRepository = require('./faregas-usuario-perfil.repository');

/**
 * Nombre real de las personas detrás de cada login. Los registros siguen guardando el login; aquí solo se
 * resuelve cómo se muestra. Nunca se deduce un nombre a partir del login: si no está registrado, es NULL.
 */

const deTabla = (alias, razonSocial) =>
    `COALESCE(NULLIF(BTRIM(CONCAT_WS(' ', ${alias}.nombres, ${alias}.apellidos)), ''), NULLIF(BTRIM(${alias}.${razonSocial}), ''))`;

/** El perfil propio de FAREGAS manda; `persona` solo cubre a quien todavía no lo tiene. */
const nombreSql = (perfilPropio, aliasPropio, aliasLegacy) => perfilPropio
    ? `CASE WHEN ${aliasPropio}.usuario_username IS NOT NULL
           THEN ${deTabla(aliasPropio, 'nombre_razon_social')}
           ELSE ${deTabla(aliasLegacy, 'nombrerazonsocial')}
       END`
    : deTabla(aliasLegacy, 'nombrerazonsocial');

/** `prefijo` distingue los alias cuando una consulta resuelve a varias personas. */
const unionesSql = (perfilPropio, prefijo, columna) => `
    LEFT JOIN fg_usuario ${prefijo}_u ON ${prefijo}_u.username = ${columna}
    ${perfilPropio ? `LEFT JOIN ${usuarioPerfilRepository.TABLA_PERFIL} ${prefijo}_f ON ${prefijo}_f.usuario_username = ${prefijo}_u.username` : ''}
    LEFT JOIN persona ${prefijo}_p ON ${prefijo}_p.nrodocumentoidentidad = ${prefijo}_u.persona_nrodocumentoidentidad`;

const nombreDeSql = (perfilPropio, prefijo) => nombreSql(perfilPropio, `${prefijo}_f`, `${prefijo}_p`);

/** Incluye a los usuarios inactivos: siguen apareciendo en los historiales. */
const directorio = async (queryable = db) => {
    const propio = await usuarioPerfilRepository.estaDisponible(queryable);
    const { rows } = await queryable.query(`
        SELECT u.username, ${nombreDeSql(propio, 'n')} AS nombre
        FROM fg_usuario u ${unionesSql(propio, 'n', 'u.username')}
        ORDER BY u.username`);
    return rows;
};

const buscarNombre = async (queryable, username) => {
    const propio = await usuarioPerfilRepository.estaDisponible(queryable);
    const { rows } = await queryable.query(`
        SELECT ${nombreDeSql(propio, 'n')} AS nombre
        FROM (SELECT $1::varchar AS username) u ${unionesSql(propio, 'n', 'u.username')}`, [username]);
    return rows[0]?.nombre || null;
};

/** Para textos: el nombre, o el login si no hay nombre registrado. */
const nombreDe = async (queryable, username) => (await buscarNombre(queryable, username)) || username;

/** Para el inicio de sesión. Si la consulta falla devuelve NULL: el nombre nunca debe impedir el ingreso. */
const nombreRegistrado = (username) => buscarNombre(db, username).catch((error) => {
    console.error('No se pudo consultar el nombre del usuario:', error.message);
    return null;
});

module.exports = { directorio, nombreDe, nombreRegistrado, nombreDeSql, unionesSql };

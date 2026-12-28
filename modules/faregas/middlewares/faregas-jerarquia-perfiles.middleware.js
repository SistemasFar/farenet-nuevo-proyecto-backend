const db = require('../../../config/database');
const auditoriaService = require('../services/faregas-auditoria.service');

/**
 * Jerarquía de SISTEMAS. Se decide por el perfil guardado en la base, nunca por el nombre de una persona:
 *  - solo SISTEMAS asigna el perfil SISTEMAS y administra (edita, activa, desactiva, elimina, cambia o consulta la
 *    contraseña, reinicia MFA) una cuenta que lo tenga;
 *  - nadie más cambia el perfil de su propia cuenta, ni directamente ni eliminando su perfil con reasignación;
 *  - solo SISTEMAS modifica el perfil SISTEMAS.
 * Los permisos que se pueden conceder al editar otros perfiles ya están limitados al alcance de quien edita.
 */
const PERFIL_SUPERIOR = 'SISTEMAS';
const MENSAJES = {
    PERFIL_SISTEMAS_RESTRINGIDO: 'Solo un usuario con perfil SISTEMAS puede asignar o modificar el perfil SISTEMAS.',
    CUENTA_SISTEMAS_PROTEGIDA: 'Solo un usuario con perfil SISTEMAS puede administrar una cuenta de SISTEMAS.',
    PERFIL_PROPIO_NO_MODIFICABLE: 'No puede cambiar el perfil de su propia cuenta. Solicítelo a un usuario con perfil SISTEMAS.'
};

const clave = (valor) => String(valor ?? '').trim().toUpperCase();
const mismo = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
const esSuperior = (req) => clave(req.user?.perfil_id) === PERFIL_SUPERIOR;

const denegar = async (req, res, codigo) => {
    await auditoriaService.registrarEvento(auditoriaService.contextoRequest(req, {
        categoria: 'SEGURIDAD', modulo: 'USUARIOS', evento: 'CAMBIO_PERFIL_DENEGADO', exitoso: false, mensaje: MENSAJES[codigo],
        entidad: req.params.clave ? 'fg_perfil' : 'fg_usuario',
        documento_referencia: req.params.username || req.params.clave || String(req.body?.username || '') || null,
        datos: { codigo, metodo: req.method, perfilSolicitado: req.body?.perfil_id || req.body?.nuevoPerfilClave || null }
    }));
    return res.status(403).json({ success: false, codigo, message: MENSAJES[codigo] });
};

const conErrores = (manejador) => async (req, res, next, ...resto) => {
    try { return await manejador(req, res, next, ...resto); } catch (error) {
        console.error('[FAREGAS JERARQUIA PERFILES]', error.code || error.message);
        return res.status(503).json({ success: false, message: 'No se pudo verificar la autorización sobre la cuenta.' });
    }
};

/** Se registra con router.param: alcanza a toda ruta con :username, también a las que se agreguen después. */
const protegerCuentaObjetivo = conErrores(async (req, res, next, username) => {
    const { rows } = await db.query('SELECT username, perfil_id FROM fg_usuario WHERE LOWER(TRIM(username)) = LOWER(TRIM($1))', [String(username)]);
    req.cuentaObjetivo = rows.find((fila) => fila.username === username) || rows[0] || null;
    if (!esSuperior(req) && rows.some((fila) => clave(fila.perfil_id) === PERFIL_SUPERIOR)) {
        return denegar(req, res, 'CUENTA_SISTEMAS_PROTEGIDA');
    }
    return next();
});

const protegerAsignacionPerfil = conErrores(async (req, res, next) => {
    const objetivo = req.cuentaObjetivo;
    req.body = req.body || {};
    // Editar sin enviar el perfil conserva el que tiene.
    if (objetivo && req.body.perfil_id === undefined) req.body.perfil_id = objetivo.perfil_id;
    if (esSuperior(req)) return next();
    if (clave(req.body.perfil_id) === PERFIL_SUPERIOR) return denegar(req, res, 'PERFIL_SISTEMAS_RESTRINGIDO');
    if (objetivo && mismo(objetivo.username, req.user.username) && clave(req.body.perfil_id) !== clave(objetivo.perfil_id)) {
        return denegar(req, res, 'PERFIL_PROPIO_NO_MODIFICABLE');
    }
    return next();
});

const protegerPerfilSuperior = conErrores(async (req, res, next) => {
    if (esSuperior(req)) return next();
    if ([req.params.clave, req.body?.clave, req.body?.nuevoPerfilClave].some((valor) => clave(valor) === PERFIL_SUPERIOR)) {
        return denegar(req, res, 'PERFIL_SISTEMAS_RESTRINGIDO');
    }
    if (req.method === 'DELETE' && clave(req.params.clave) === clave(req.user.perfil_id)) return denegar(req, res, 'PERFIL_PROPIO_NO_MODIFICABLE');
    return next();
});

module.exports = { PERFIL_SUPERIOR, protegerCuentaObjetivo, protegerAsignacionPerfil, protegerPerfilSuperior };

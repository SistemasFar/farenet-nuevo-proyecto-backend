const express = require('express');
const router = express.Router();
const controller = require('../controllers/faregas-usuarios.controller');
const jwt = require('jsonwebtoken');
const db = require('../../../config/database');
const { authFaregasMiddleware } = require('../middlewares/faregas-auth.middleware');
const { FAREGAS_PERMISO_ADMINISTRAR_PERFILES } = require('../services/faregas-permisos-sensibles.constants');

const JWT_SECRET_FAREGAS = process.env.JWT_SECRET_FAREGAS;

const adminMiddleware = async (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: 'Token requerido' });
    }

    const token = authHeader.split(' ')[1];
    try {
        const decoded = jwt.verify(token, JWT_SECRET_FAREGAS);

        if (decoded.faregas_flow !== 'authenticated') {
            return res.status(403).json({ message: 'Flujo invalido' });
        }

        // Validacion estricta contra base de datos
        const userDb = await db.query(
            'SELECT estado, perfil_id FROM fg_usuario WHERE username = $1 LIMIT 1',
            [decoded.username]
        );

        if (userDb.rowCount === 0) {
            return res.status(401).json({ message: 'Usuario no existe' });
        }

        const user = userDb.rows[0];
        if (!user.estado) {
            return res.status(403).json({ message: 'Usuario inactivo' });
        }

        // MENU_USUARIOS es la única autorización para administrar usuarios y
        // perfiles. Los permisos sensibles se gestionan desde este mismo editor.
        const permisosDb = await db.query(
            `SELECT pp.permiso_clave
             FROM fg_perfil_permiso pp
             JOIN fg_permiso p ON p.clave = pp.permiso_clave AND p.activo = TRUE
             WHERE pp.perfil_clave = $1`,
            [user.perfil_id]
        );
        const permisos = permisosDb.rows.map((row) => row.permiso_clave);

        if (!permisos.includes(FAREGAS_PERMISO_ADMINISTRAR_PERFILES)) {
            return res.status(403).json({ message: 'No tiene permiso para administrar usuarios (MENU_USUARIOS)' });
        }

        req.user = {
            ...decoded,
            username: decoded.username,
            perfil_id: user.perfil_id,
            permisos
        };
        next();
    } catch (e) {
        console.error('Error validando token FAREGAS en ADMIN', e);
        return res.status(401).json({ message: 'Token invalido o expirado' });
    }
};

router.use(adminMiddleware);

// Listado paginado (máx. 10 por página). Es un catálogo maestro: sin filtro de
// fecha. La ruta anterior se conserva para los consumidores que la usan.
router.get('/paginado', controller.obtenerUsuariosPaginado);
router.get('/politica-password', controller.obtenerPoliticaPassword);
router.get('/inventario-credenciales/descargar', controller.descargarInventarioRenovado);

// Segundo factor MFA / TOTP para administradores
router.get('/mfa/estado', controller.obtenerEstadoMfa);
router.post('/mfa/iniciar-configuracion', controller.iniciarConfiguracionMfa);
router.post('/mfa/confirmar-configuracion', controller.confirmarConfiguracionMfa);
router.post('/mfa/desactivar', controller.desactivarMfa);
router.post('/mfa/reset-admin/:username', controller.resetMfaAdmin);

router.get('/:username/credencial-asignada', controller.consultarCredencialAsignada);
router.post('/:username/revelar-credencial', (req, res, next) => {
    if (!req.user?.session_jti) return res.status(401).json({ message: 'Inicie sesión nuevamente para verificar la credencial.' });
    return authFaregasMiddleware(req, res, () => {
        res.locals.sesionAdministrativaVerificada = true;
        next();
    });
}, controller.revelarCredencialCustodiada);
router.post('/:username/generar-credencial-temporal', controller.generarCredencialTemporal);
router.get('/', controller.obtenerUsuarios);
router.post('/', controller.crearUsuario);
router.put('/:username', controller.actualizarUsuario);
router.patch('/:username/password', controller.cambiarPassword);
router.post('/:username/desactivar', controller.desactivarUsuario);
router.post('/:username/activar', controller.activarUsuario);
router.delete('/:username', controller.eliminarUsuario);

router.get('/permisos', controller.obtenerPermisos);

router.get('/perfiles', controller.obtenerPerfiles);
router.get('/perfiles/:clave/usuarios', controller.obtenerUsuariosPorPerfil);
router.post('/perfiles', controller.crearPerfil);
router.put('/perfiles/:clave', controller.actualizarPerfil);
router.delete('/perfiles/:clave', controller.eliminarPerfil);

router.get('/plantas', controller.obtenerPlantas);

// MAESTROS
router.get('/maestros/persona', controller.getMaestrosPersona);
router.get('/maestros/departamentos/:paisKey', controller.getDepartamentos);
router.get('/maestros/provincias/:departamentoKey', controller.getProvincias);
router.get('/maestros/distritos/:provinciaKey', controller.getDistritos);

module.exports = router;

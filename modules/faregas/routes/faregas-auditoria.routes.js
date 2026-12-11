const express = require('express');
const router = express.Router();
const controller = require('../controllers/faregas-auditoria.controller');
const { authFaregasMiddleware } = require('../middlewares/faregas-auth.middleware');
const db = require('../../../config/database');

const auditoriaMiddleware = async (req, res, next) => {
    try {
        // Verificar permiso MENU_AUDITORIA contra BD
        const permisoDb = await db.query(
            `SELECT 1 FROM fg_perfil_permiso pp
             JOIN fg_permiso p ON pp.permiso_clave = p.clave
             WHERE pp.perfil_clave = $1 AND p.clave = 'MENU_AUDITORIA' AND p.activo = true`,
            [req.user.perfil_id]
        );

        if (permisoDb.rowCount === 0) {
            return res.status(403).json({ message: 'No tiene permiso para ver la auditoría (MENU_AUDITORIA)' });
        }

        req.user.usuario_id = req.user.usuario_id || null;
        next();
    } catch (e) {
        console.error("Error validando token FAREGAS en AUDITORIA", e);
        return res.status(401).json({ message: 'Token inválido o expirado' });
    }
};

router.use(authFaregasMiddleware, auditoriaMiddleware);

router.get('/accesos', controller.listarAccesos);
router.get('/exportar', controller.exportarAuditoria);
router.get('/exportar-excel', controller.exportarAuditoria);

module.exports = router;

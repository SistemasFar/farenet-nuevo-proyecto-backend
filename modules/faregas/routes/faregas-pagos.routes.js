const express = require('express');
const { authFaregasMiddleware } = require('../middlewares/faregas-auth.middleware');
const { crearMiddlewarePermisoFaregas } = require('../middlewares/faregas-permisos.middleware');
const db = require('../../../config/database');
const pagosController = require('../controllers/faregas-pagos.controller');

const router = express.Router();
router.use(authFaregasMiddleware);
const permisoOperacionesPago = crearMiddlewarePermisoFaregas(db, {
    anyOf: ['MENU_INICIO', 'MENU_CHIPS_VENTAS'],
    message: 'No tiene permiso para consultar los medios de pago de una operación.'
});

// Catálogo aislado: nunca expone las cuentas legacy de FARENET.
router.get('/maestros', permisoOperacionesPago, pagosController.obtenerMaestros);
router.post('/devoluciones', (req, res, next) => {
    if (req.user?.faregas_flow !== 'authenticated' || !req.user?.planta_key) {
        return res.status(403).json({ ok: false, code: 'DEVOLUCION_REQUIERE_SEDE',
            message: 'Seleccione una sede antes de confirmar una devolución.' });
    }
    return next();
}, pagosController.confirmarDevolucion);

module.exports = router;

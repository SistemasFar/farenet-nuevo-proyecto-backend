const express = require('express');
const router = express.Router();
const externosController = require('../controllers/externos.controller');
const db = require('../config/database');
const { authFaregasMiddleware } = require('../modules/faregas/middlewares/faregas-auth.middleware');
const { crearMiddlewarePermisoFaregas } = require('../modules/faregas/middlewares/faregas-permisos.middleware');
const { crearLimiteConsultas } = require('../modules/faregas/middlewares/faregas-limite-consultas.middleware');

// Devuelve datos personales y usa el cupo del proveedor: exige sesión, permiso y un límite por usuario.
router.use(authFaregasMiddleware, crearMiddlewarePermisoFaregas(db, {
    anyOf: ['MENU_INICIO', 'MENU_CHIPS_VENTAS', 'MENU_FACTURACION_CLIENTES'],
    message: 'No tiene permiso para consultar documentos.'
}), crearLimiteConsultas());
router.get('/dni/:numero', externosController.consultarDni);
router.get('/ruc/:numero', externosController.consultarRuc);

module.exports = router;

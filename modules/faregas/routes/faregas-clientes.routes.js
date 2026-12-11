const express = require('express');
const router = express.Router();
const clientesController = require('../controllers/faregas-clientes.controller');
const { authFaregasMiddleware } = require('../middlewares/faregas-auth.middleware');
const db = require('../../../config/database');
const vehicleLookupDebug = require('../utils/vehiculo-lookup-debug');
const { crearMiddlewarePermisoFaregas } = require('../middlewares/faregas-permisos.middleware');

const permisoConsultarClientes = crearMiddlewarePermisoFaregas(db, {
    anyOf: ['MENU_FACTURACION_CLIENTES'],
    message: 'No tiene permiso para consultar clientes de facturación.'
});
const permisoFlujoComercialClientes = crearMiddlewarePermisoFaregas(db, {
    anyOf: ['MENU_INICIO', 'MENU_CHIPS_VENTAS', 'MENU_FACTURACION_CLIENTES'],
    message: 'No tiene permiso para consultar o gestionar datos de clientes en este flujo.'
});

// GET /api/faregas/clientes
router.get('/', authFaregasMiddleware, permisoConsultarClientes, clientesController.listarClientes);

// GET /api/faregas/clientes/documento/:tipoDocumento/:nroDocumento
router.get('/documento/:tipoDocumento/:nroDocumento', authFaregasMiddleware, permisoFlujoComercialClientes, clientesController.obtenerClientePorDocumento);

// GET /api/faregas/clientes/autocompletar/:tipoDocumento/:nroDocumento
router.get('/autocompletar/:tipoDocumento/:nroDocumento', authFaregasMiddleware, permisoFlujoComercialClientes, clientesController.autocompletarPersona);
router.get('/consultar-documento', authFaregasMiddleware, permisoFlujoComercialClientes, clientesController.consultarDocumento);
router.get('/consultar-documento/:documento', authFaregasMiddleware, permisoFlujoComercialClientes, clientesController.consultarDocumento);

// GET /api/faregas/clientes/vehiculo/:placa
router.get('/vehiculo/:placa', vehicleLookupDebug.beginRequest, authFaregasMiddleware, permisoFlujoComercialClientes, clientesController.consultarVehiculoPorPlaca);

// POST /api/faregas/clientes
router.post('/', authFaregasMiddleware, permisoFlujoComercialClientes, clientesController.crearCliente);

// PATCH /api/faregas/clientes/:id
router.patch('/:id', authFaregasMiddleware, permisoFlujoComercialClientes, clientesController.actualizarCliente);

module.exports = router;

const express = require('express');
const router = express.Router();
const clientesController = require('../controllers/faregas-clientes.controller');
const { authFaregasMiddleware } = require('../middlewares/faregas-auth.middleware');
const db = require('../../../config/database');
const vehicleLookupDebug = require('../utils/vehiculo-lookup-debug');
const { crearLimiteConsultas } = require('../middlewares/faregas-limite-consultas.middleware');
const { crearMiddlewarePermisoFaregas } = require('../middlewares/faregas-permisos.middleware');

const permisoConsultarClientes = crearMiddlewarePermisoFaregas(db, {
    anyOf: ['MENU_FACTURACION_CLIENTES'],
    message: 'No tiene permiso para consultar clientes de facturación.'
});
const permisoFlujoComercialClientes = crearMiddlewarePermisoFaregas(db, {
    anyOf: ['MENU_INICIO', 'MENU_CHIPS_VENTAS', 'MENU_FACTURACION_CLIENTES'],
    message: 'No tiene permiso para consultar o gestionar datos de clientes en este flujo.'
});
// Los formularios con lupa: certificados, facturación, duplicados, chips, usuarios, empresas y campañas.
const permisoConsultarDocumento = crearMiddlewarePermisoFaregas(db, {
    anyOf: ['MENU_INICIO', 'MENU_CHIPS_VENTAS', 'MENU_FACTURACION_CLIENTES', 'MENU_USUARIOS', 'MENU_CONFIGURACION_EMPRESAS', 'MENU_DESCUENTOS'],
    message: 'No tiene permiso para consultar documentos.'
});
const limiteConsultas = crearLimiteConsultas();

// GET /api/faregas/clientes
router.get('/', authFaregasMiddleware, permisoConsultarClientes, clientesController.listarClientes);

// GET /api/faregas/clientes/documento/:tipoDocumento/:nroDocumento
router.get('/documento/:tipoDocumento/:nroDocumento', authFaregasMiddleware, permisoFlujoComercialClientes, clientesController.obtenerClientePorDocumento);

// GET /api/faregas/clientes/autocompletar/:tipoDocumento/:nroDocumento
router.get('/autocompletar/:tipoDocumento/:nroDocumento', authFaregasMiddleware, permisoFlujoComercialClientes, clientesController.autocompletarPersona);
router.get('/consultar-documento', authFaregasMiddleware, permisoConsultarDocumento, limiteConsultas, clientesController.consultarDocumento);
router.get('/consultar-documento/:documento', authFaregasMiddleware, permisoConsultarDocumento, limiteConsultas, clientesController.consultarDocumento);

// GET /api/faregas/clientes/vehiculo/:placa
router.get('/vehiculo/:placa', vehicleLookupDebug.beginRequest, authFaregasMiddleware, permisoFlujoComercialClientes, clientesController.consultarVehiculoPorPlaca);

// POST /api/faregas/clientes
router.post('/', authFaregasMiddleware, permisoFlujoComercialClientes, clientesController.crearCliente);

// PATCH /api/faregas/clientes/:id
router.patch('/:id', authFaregasMiddleware, permisoFlujoComercialClientes, clientesController.actualizarCliente);

module.exports = router;

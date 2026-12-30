const express = require('express');
const db = require('../../../config/database');
const { authFaregasMiddleware } = require('../middlewares/faregas-auth.middleware');
const { crearMiddlewarePermisoFaregas } = require('../middlewares/faregas-permisos.middleware');
const controller = require('../controllers/faregas-chips.controller');
const { PERMISOS_CENTRAL } = require('../services/faregas-chips.service');
const hojasController = require('../controllers/faregas-hojas.controller');
const { PERMISO_ADMINISTRAR: PERMISO_HOJAS } = require('../services/faregas-hojas.service');
const documentosElectronicosController = require('../controllers/faregas-documentos-electronicos.controller');
const solicitudesController = require('../controllers/faregas-solicitudes-operacion.controller');
const router = express.Router();

const permiso = (...claves) => crearMiddlewarePermisoFaregas(db, {
    anyOf: claves,
    message: 'No tiene permiso para esta operación de chips.'
});

// El submódulo es la autorización ordinaria: el middleware central hace que
// MENU_CHIPS_* cubra sus CHIPS_* habituales. Se sigue exigiendo el submódulo
// correspondiente, también al entrar por URL directa.
const inventario = (...operativo) => [permiso('MENU_CHIPS_INVENTARIO'), permiso(...operativo)];
// Almacén central: cada acción tiene su permiso y todas exigen además el submódulo Inventario y la consulta central.
const central = (...acciones) => [permiso('MENU_CHIPS_INVENTARIO'), crearMiddlewarePermisoFaregas(db, {
    allOf: acciones.map((accion) => PERMISOS_CENTRAL[accion]),
    message: 'No tiene permiso para esta operación del Almacén central de chips.'
})];
const tipos = (...operativo) => [permiso('MENU_CHIPS_TIPOS'), permiso(...operativo)];
const ventas = (...operativo) => [permiso('MENU_CHIPS_VENTAS'), permiso(...operativo)];
// Precios, ajustes, devoluciones y catálogos de las hojas para venta: permiso propio, además del submódulo.
const administrarHojas = [permiso('MENU_CHIPS_INVENTARIO', 'MENU_CHIPS_VENTAS'), crearMiddlewarePermisoFaregas(db, {
    allOf: [PERMISO_HOJAS],
    message: 'No tiene permiso para administrar las hojas para venta.'
})];
router.use(authFaregasMiddleware);
router.get('/productos/catalogos', permiso('MENU_CHIPS_TIPOS', 'MENU_CHIPS_INVENTARIO'), permiso('CHIPS_VER', 'CHIPS_CONFIGURAR'), controller.catalogosProductosInventariables);
router.get('/productos', permiso('MENU_CHIPS_TIPOS', 'MENU_CHIPS_INVENTARIO'), permiso('CHIPS_VER', 'CHIPS_CONFIGURAR'), controller.listarProductosInventariables);
// El wizard de venta necesita leer los productos habilitados para la sede,
// pero ese acceso no concede administración de inventario ni de catálogo.
router.get('/productos/venta', ...ventas('CHIPS_VER'), controller.listarProductosVendibles);
router.post('/productos',...tipos('CHIPS_CONFIGURAR'),controller.crearProductoInventariable);
router.put('/productos/:id',...tipos('CHIPS_CONFIGURAR'),controller.editarProductoInventariable);
router.get('/productos/:id/impacto',...tipos('CHIPS_CONFIGURAR'),controller.impactoProductoInventariable);
router.delete('/productos/:id',...tipos('CHIPS_CONFIGURAR'),controller.eliminarProductoInventariable);
router.get('/',...inventario('CHIPS_VER'),controller.listar);
router.get('/resumen',...inventario('CHIPS_VER'),controller.resumen);
// Se consulta desde el wizard de NuevoCertificado, no desde Chips: conserva el
// permiso amplio que tenía para no afectar el flujo de certificados.
router.get('/disponibilidad/:numeroChip',permiso('MENU_INICIO', 'MENU_CHIPS_INVENTARIO'),controller.consultarDisponibilidad);
router.get('/almacen-central', ...central('ver'), controller.almacenCentral);
router.get('/almacen-central/kardex', ...central('ver'), controller.kardexAlmacenCentral);
router.post('/almacen-central/recepciones', ...central('ver', 'recibir'), controller.recibirEnCentral);
router.post('/almacen-central/recepciones/:solicitud/anular', ...central('ver', 'recibir'), controller.anularRecepcionCentral);
router.post('/almacen-central/distribuciones', ...central('ver', 'distribuir'), controller.distribuirDesdeCentral);
router.post('/almacen-central/distribuciones/:solicitud/anular', ...central('ver', 'distribuir'), controller.anularDistribucionCentral);
router.get('/inventario-fisico/chips/:id/movimientos', ...inventario('CHIPS_VER'), controller.movimientosChipSede);
router.get('/inventario-fisico/sedes', ...inventario('CHIPS_VER'), controller.sedesInventarioFisico);
router.get('/inventario-fisico/kardex', ...inventario('CHIPS_VER'), controller.kardexChips);
router.get('/inventario-fisico', ...inventario('CHIPS_VER'), controller.inventarioFisico);
router.post('/inventario-fisico/recepciones', ...inventario('CHIPS_INGRESAR'), controller.recibirStockFisico);
router.post('/inventario-fisico/consolidaciones', ...inventario('CHIPS_INGRESAR'), controller.consolidarStockFisico);
router.post('/inventario-fisico/transferencias', ...inventario('CHIPS_TRANSFERIR'), controller.transferirPendientes);
router.post(['/ingresos', '/ingresos/proponer-codigos', '/inventario-cantidad/ingresos'], ...inventario('CHIPS_INGRESAR'), controller.ingresoDirectoRetirado);
router.get('/inventario-cantidad/:productoInventariableId/movimientos',...inventario('CHIPS_VER'),controller.listarMovimientosCantidad);
// Hojas para venta a talleres (migración 023). La sede habilitada la comprueban el servicio y la base.
router.get('/hojas/catalogo', permiso('MENU_CHIPS_INVENTARIO', 'MENU_CHIPS_VENTAS'), permiso('CHIPS_VER'), hojasController.catalogo);
router.get('/hojas/inventario', ...inventario('CHIPS_VER'), hojasController.inventario);
router.get('/hojas/movimientos', ...inventario('CHIPS_VER'), hojasController.movimientos);
router.post('/hojas/ingresos', ...inventario('CHIPS_INGRESAR'), hojasController.ingresar);
router.post('/hojas/ingresos/:id/precio', ...administrarHojas, hojasController.cambiarPrecio);
router.post('/hojas/ingresos/:id/anular', ...administrarHojas, hojasController.anularIngreso);
router.post('/hojas/ajustes', ...administrarHojas, hojasController.ajustar);
router.post('/hojas/validar', ...ventas('CHIPS_VENDER'), hojasController.validar);
router.post('/hojas/ventas/:operacionId/cancelar', ...ventas('CHIPS_VENDER'), hojasController.cancelarVenta);
router.post('/hojas/ventas/:operacionId/devolucion', ...administrarHojas, hojasController.resolverDevolucion);
router.get('/hojas/configuracion', ...administrarHojas, hojasController.configuracion);
router.post('/hojas/talleres', ...administrarHojas, hojasController.guardarTaller);
router.put('/hojas/talleres/:id', ...administrarHojas, hojasController.guardarTaller);
router.post('/hojas/puntos-venta', ...administrarHojas, hojasController.guardarPuntoVenta);
router.put('/hojas/puntos-venta/:id', ...administrarHojas, hojasController.guardarPuntoVenta);
router.put('/hojas/tipos/:clave', ...administrarHojas, hojasController.guardarProducto);
router.post('/transferencias',...inventario('CHIPS_TRANSFERIR'),controller.transferir);
// Lectura: consultar el histórico de ventas.
router.get('/ventas',...ventas('CHIPS_VER'),controller.listarVentas);
router.get('/ventas/:operacionId',...ventas('CHIPS_VER'),controller.obtenerDetalleVenta);
router.get('/ventas/:operacionId/comprobante/pdf-faregas',...ventas('CHIPS_VER'),controller.descargarPdfComercial);
router.post('/ventas/:operacionId/facturacion/solicitudes-anulacion',...ventas('CHIPS_VER'),solicitudesController.crearAnulacionVenta);
router.post('/ventas/:operacionId/facturacion/anulaciones/:anulacionId/consultar',...ventas('CHIPS_VER'),documentosElectronicosController.consultarAnulacionOperacion);
// Escritura: reservar/liberar, validar y registrar la venta con su comprobante.
router.post('/reservas',...ventas('CHIPS_VENDER'),controller.reservar);
router.post('/liberaciones',...ventas('CHIPS_VENDER'),controller.liberar);
router.post('/ventas',...ventas('CHIPS_VENDER'),controller.vender);
router.post('/venta-directa/validar',...ventas('CHIPS_VENDER'),controller.validarVentaDirecta);
router.post('/venta-directa',...ventas('CHIPS_VENDER'),controller.crearVentaDirecta);
router.post('/bajas',...inventario('CHIPS_BAJA'),controller.baja);
// Catálogo fiscal compartido con Configuración > Productos: conserva el permiso
// amplio original para no afectar ese módulo.
router.get('/catalogo-fiscales', permiso('MENU_CHIPS_TIPOS','MENU_CHIPS_INVENTARIO','CONFIGURACION_PRODUCTOS'), controller.listarCatalogoChipsFiscales);
router.get('/:id/movimientos',...inventario('CHIPS_VER'),controller.historial);
module.exports=router;

const express = require('express');
const router = express.Router();
const contingenciaController = require('../controllers/faregas-contingencia.controller');
const controller = require('../controllers/faregas-certificados.controller');
const correlativosController = require('../controllers/faregas-certificados-correlativos.controller');
const { PERMISOS: PERMISOS_CORRELATIVOS } = require('../services/faregas-correlativos-kardex.service');
const almacenCentralController = require('../controllers/faregas-almacen-central.controller');
const { PERMISOS: PERMISOS_CENTRAL } = require('../services/faregas-almacen-central.service');
const rectificacionCorrelativosController = require('../controllers/faregas-correlativos-rectificacion.controller');
const { PERMISO: PERMISO_RECTIFICAR } = require('../services/faregas-correlativos-rectificacion.service');
const { PERMISO_ACCESO_GLOBAL_SEDES } = require('../services/faregas-acceso-sedes.service');
const ciclosCorrelativosController = require('../controllers/faregas-correlativos-ciclo.controller');
const { PERMISO: PERMISO_REINICIAR } = require('../services/faregas-correlativos-ciclo.service');
const pagosController = require('../controllers/faregas-pagos.controller');
const facturacionController = require('../controllers/faregas-facturacion.controller');
const documentosElectronicosController = require('../controllers/faregas-documentos-electronicos.controller');
const facturacionAdminController = require('../controllers/faregas-facturacion-admin.controller');
const nubefactReadinessController = require('../controllers/faregas-nubefact-readiness.controller');
const { authFaregasMiddleware } = require('../middlewares/faregas-auth.middleware');
const db = require('../../../config/database');
const { crearMiddlewarePermisoFaregas } = require('../middlewares/faregas-permisos.middleware');

router.use(authFaregasMiddleware);

const permisoInicio = crearMiddlewarePermisoFaregas(db, {
    anyOf: ['MENU_INICIO'],
    message: 'No tiene permiso para consultar o gestionar certificados.'
});
// Entra a Correlativos cualquier perfil con Configuración > Correlativos habilitado, sin importar su nombre.
// Facturación > Series es independiente: ni ese permiso ni el antiguo CONFIGURACION_SERIES abren Correlativos.
const permisoCorrelativosConfiguracion = crearMiddlewarePermisoFaregas(db, {
    anyOf: ['MENU_CONFIGURACION_CORRELATIVOS'],
    message: 'No tiene permiso para gestionar correlativos de certificados.'
});
const permisoCorrelativos = Object.fromEntries(Object.entries({
    ajustar: 'No tiene permiso para registrar ajustes, pérdidas, deterioros ni inutilizaciones.',
    compensar: 'No tiene permiso para compensar movimientos del kardex.',
    cerrar: 'No tiene permiso para eliminar recepciones ni cerrar rangos.',
    activar: 'No tiene permiso para activar sedes ni regularizar rangos mixtos.',
    configurar: 'No tiene permiso para configurar las hojas y los stickers por certificado.'
}).map(([accion, message]) => [accion, [permisoCorrelativosConfiguracion,
    crearMiddlewarePermisoFaregas(db, { allOf: [PERMISOS_CORRELATIVOS[accion]], message })]]));
// Almacén central: cada acción tiene su permiso y todas exigen además el submódulo Correlativos y la consulta central.
const permisoCentral = (...acciones) => [permisoCorrelativosConfiguracion, crearMiddlewarePermisoFaregas(db, {
    allOf: acciones.map((accion) => PERMISOS_CENTRAL[accion]),
    message: 'No tiene permiso para esta operación del Almacén central.'
})];
const permisoRectificar = [permisoCorrelativosConfiguracion, crearMiddlewarePermisoFaregas(db, {
    allOf: [PERMISO_RECTIFICAR],
    message: 'No tiene permiso para rectificar correlativos.'
})];
// Reiniciar la numeración es un permiso aparte: ningún otro permiso de Correlativos lo concede.
const permisoReiniciar = [permisoCorrelativosConfiguracion, crearMiddlewarePermisoFaregas(db, {
    allOf: [PERMISOS_CENTRAL.ver, PERMISO_REINICIAR],
    message: 'No tiene permiso para reiniciar rangos de correlativos.'
})];
const permisoTodasLasSedes = crearMiddlewarePermisoFaregas(db, {
    allOf: [PERMISO_ACCESO_GLOBAL_SEDES],
    message: 'Esta operación abarca todas las sedes y requiere acceso global.'
});
// Facturación electrónica y Configuración son ámbitos separados. Solo el
// submódulo Comprobantes abre estas consultas administrativas.
const facturacionAdminMiddleware = crearMiddlewarePermisoFaregas(db, {
    anyOf: ['MENU_FACTURACION_COMPROBANTES'],
    message: 'No tiene permiso para consultar comprobantes.'
});

// El archivo del comprobante lo abren las mismas pantallas que ya muestran su enlace; la sede se valida en el servicio.
const permisoArchivoComprobante = crearMiddlewarePermisoFaregas(db, {
    anyOf: ['MENU_INICIO', 'MENU_FACTURACION_COMPROBANTES', 'MENU_CHIPS_VENTAS', 'FAREGAS_SOLICITUD_VER'],
    message: 'No tiene permiso para descargar comprobantes.'
});

// Borradores y su facturación pertenecen al flujo Inicio. Los controles
// fiscales sensibles siguen validándose dentro de los servicios respectivos.
router.use('/borradores', permisoInicio);

// Certificación por esquela. Se respalda en el comprobante original: un certificado de esquela nunca pasa por
// pagos, facturación, contingencia ni selección de otro chip, aunque se llame a la URL directamente.
const multer = require('multer');
const esquelaController = require('../controllers/faregas-certificado-esquela.controller');
const { PERMISOS: PERMISOS_ESQUELA } = require('../services/faregas-certificado-esquela.service');
const permisoEsquela = (claves, message) => crearMiddlewarePermisoFaregas(db, { anyOf: claves, message });
const permisoEsquelaRegistrar = permisoEsquela([PERMISOS_ESQUELA.REGISTRAR], 'No tiene permiso para registrar certificaciones por esquela.');
const subirEsquela = (req, res, next) => multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 5 } })
    .single('archivo')(req, res, (error) => {
        if (!error) return next();
        return res.status(400).json({ success: false, code: 'ESQUELA_DOCUMENTO_INVALIDO',
            message: 'El documento debe ser PDF, DOC o DOCX válido, de hasta 10 MB y sin macros.' });
    });
router.use('/borradores/:id/pagos', esquelaController.bloquearCobro);
router.use('/borradores/:id/facturacion', esquelaController.bloquearCobro);
router.use('/borradores/:id/contingencia', esquelaController.bloquearCobro);
router.put('/borradores/:id/chip', esquelaController.bloquearCobro);
router.get('/esquelas/buscar', permisoEsquelaRegistrar, esquelaController.buscar);
router.post('/esquelas', permisoEsquelaRegistrar, esquelaController.crear);
router.get('/esquelas/documentos/:documentoId',
    permisoEsquela([PERMISOS_ESQUELA.DOCUMENTOS, PERMISOS_ESQUELA.REGISTRAR], 'No tiene permiso para descargar documentos de esquela.'),
    esquelaController.descargarDocumento);
router.get('/esquelas/:id/descargas/:tipo',
    permisoEsquela([PERMISOS_ESQUELA.DOCUMENTOS], 'No tiene permiso para descargar documentos de esquela.'),
    esquelaController.descargarAsociado);
router.get('/esquelas/:id/historial',
    permisoEsquela([PERMISOS_ESQUELA.HISTORIAL, PERMISOS_ESQUELA.REGISTRAR], 'No tiene permiso para consultar el historial de reemplazos.'),
    esquelaController.historial);
router.get('/borradores/:id/esquela', esquelaController.resumen);
router.post('/borradores/:id/esquela/documento', permisoEsquelaRegistrar, subirEsquela, esquelaController.subirDocumento);
router.post('/borradores/:id/esquela/emitir',
    permisoEsquela([PERMISOS_ESQUELA.EMITIR], 'No tiene permiso para emitir certificaciones por esquela.'), esquelaController.emitir);
router.post('/borradores/:id/esquela/desaprobar',
    permisoEsquela([PERMISOS_ESQUELA.EMITIR], 'No tiene permiso para registrar el resultado de una reinspección por esquela.'), esquelaController.desaprobar);
router.get('/borradores/:id/contingencia', contingenciaController.contexto);
router.post('/borradores/:id/contingencia/emitir-certificado', contingenciaController.emitirSoloCertificado);
router.get('/facturacion/admin/contingencia', facturacionAdminMiddleware, contingenciaController.listar);
router.post('/facturacion/admin/contingencia/:facturacionId/reintentar', facturacionAdminMiddleware, contingenciaController.reintentar);

// Catálogo
router.get('/operaciones-disponibles', permisoInicio, controller.obtenerOperacionesDisponibles);
router.get('/catalogos/verificaciones', permisoInicio, controller.obtenerCatalogoVerificaciones);

router.get('/tipos', permisoInicio, controller.obtenerTipos);

// --- Correlativos por sede y tipo DG -----------------------------------------
// El controlador limita cada ruta a las sedes del usuario. Las rutas del modelo
// anterior quedan debajo para no romper clientes que aún las consulten.
router.get('/correlativos-sede/almacen-central', permisoCentral('ver'), almacenCentralController.resumen);
router.get('/correlativos-sede/almacen-central/movimientos', permisoCentral('ver'), almacenCentralController.movimientos);
router.get('/correlativos-sede/almacen-central/operaciones', permisoCentral('ver'), almacenCentralController.operaciones);
router.post('/correlativos-sede/almacen-central/recepciones', permisoCentral('ver', 'recibir'), almacenCentralController.recibir);
router.post('/correlativos-sede/almacen-central/recepciones/:solicitud/anular', permisoCentral('ver', 'recibir'), almacenCentralController.anularRecepcion);
router.post('/correlativos-sede/almacen-central/distribuciones', permisoCentral('ver', 'distribuir'), almacenCentralController.distribuir);
router.get('/correlativos-sede/ciclos', permisoCentral('ver'), ciclosCorrelativosController.historial);
router.get('/correlativos-sede/ciclos/resumen', permisoReiniciar, ciclosCorrelativosController.resumen);
router.post('/correlativos-sede/ciclos/reinicios', permisoReiniciar, ciclosCorrelativosController.reiniciar);
router.get('/correlativos-sede/rectificaciones', permisoRectificar, rectificacionCorrelativosController.listar);
router.post('/correlativos-sede/rectificaciones/vista-previa', permisoRectificar, rectificacionCorrelativosController.vistaPrevia);
router.post('/correlativos-sede/rectificaciones', permisoRectificar, rectificacionCorrelativosController.iniciar);
router.get('/correlativos-sede/rectificaciones/:id', permisoRectificar, rectificacionCorrelativosController.detalle);
router.post('/correlativos-sede/rectificaciones/:id/procesar', permisoRectificar, rectificacionCorrelativosController.procesar);
router.get('/correlativos-sede/central-disponible', permisoCorrelativosConfiguracion, almacenCentralController.disponible);
router.get('/correlativos-sede/catalogo', permisoCorrelativosConfiguracion, correlativosController.catalogo);
router.get('/correlativos-sede/disponibilidad', permisoCorrelativosConfiguracion, correlativosController.disponibilidad);
router.get('/correlativos-sede/recepciones', permisoCorrelativosConfiguracion, correlativosController.listarRecepciones);
router.get('/correlativos-sede/movimientos', permisoCorrelativosConfiguracion, correlativosController.listarMovimientos);
router.get('/correlativos-sede/operaciones', permisoCorrelativosConfiguracion, correlativosController.listarOperaciones);
router.get('/correlativos-sede/reservas', permisoCorrelativosConfiguracion, correlativosController.listarReservas);
router.get('/correlativos-sede/reemplazos', permisoCorrelativosConfiguracion, correlativosController.listarReemplazos);
router.get('/correlativos-sede/materiales', permisoCorrelativosConfiguracion, correlativosController.listarMateriales);
router.post('/correlativos-sede/materiales/:id/conciliar', permisoCorrelativos.ajustar, correlativosController.conciliarMaterial);
router.get('/correlativos-sede/eventos', permisoCorrelativosConfiguracion, correlativosController.listarEventos);
router.post('/correlativos-sede/ajustes', permisoCorrelativos.ajustar, correlativosController.registrarAjuste);
router.post('/correlativos-sede/movimientos/:id/compensar', permisoCorrelativos.compensar, correlativosController.compensarMovimiento);
router.put('/correlativos-sede/tipos/:tipo/configuracion', permisoCorrelativos.configurar, correlativosController.configurarTipo);
router.post('/correlativos-sede/sedes/:planta/activar', permisoCorrelativos.activar, correlativosController.activarSede);
router.post('/correlativos-sede/sedes/:planta/desactivar', permisoCorrelativos.activar, correlativosController.desactivarSede);
router.post('/correlativos-sede/:id/regularizar', permisoCorrelativos.activar, correlativosController.regularizarMixto);
router.get('/correlativos-sede/:id/eliminacion', permisoCorrelativos.cerrar, correlativosController.evaluarEliminacion);
router.post('/correlativos-sede/:id/anular', permisoCorrelativos.cerrar, correlativosController.anularRecepcion);
router.post('/correlativos-sede/:id/archivar', permisoCorrelativos.cerrar, correlativosController.archivarRango);
router.get('/correlativos-sede', permisoCorrelativosConfiguracion, correlativosController.listarRangosSede);
router.get('/correlativos-sede/resumen', permisoCorrelativosConfiguracion, correlativosController.resumenRangosSede);
router.get('/correlativos-sede/auditoria', permisoCorrelativosConfiguracion, correlativosController.auditarRangosSede);
router.get('/correlativos-sede/sugerencia', permisoCorrelativosConfiguracion, correlativosController.sugerirRangoSede);
// Recibir en una sede es la misma distribución del Almacén central, pedida desde la pantalla de la sede.
router.post('/correlativos-sede', permisoCorrelativosConfiguracion, almacenCentralController.distribuir);
router.patch('/correlativos-sede/:id', permisoCorrelativosConfiguracion, correlativosController.editarRangoSede);
router.patch('/correlativos-sede/:id/cerrar', permisoCorrelativos.cerrar, correlativosController.cerrarRangoSede);

// --- Modelo anterior, conservado ------------------------------------------
router.get('/correlativos', permisoCorrelativosConfiguracion, correlativosController.limitarListadoASedes, controller.obtenerCorrelativos);
router.get('/correlativos/:plantaKey/:tipo', permisoCorrelativosConfiguracion, correlativosController.exigirSedeIndicada, controller.obtenerRangoActivo);
router.post('/correlativos', permisoCorrelativosConfiguracion, correlativosController.modeloAnteriorRetirado);
router.patch('/correlativos/:id', permisoCorrelativosConfiguracion, correlativosController.modeloAnteriorRetirado);
router.patch('/correlativos/:id/cerrar', permisoCorrelativos.cerrar, correlativosController.exigirSedeDeRangoAnterior, controller.cerrarRango);
router.get('/correlativos-plan/auditoria', permisoCorrelativosConfiguracion, permisoTodasLasSedes, controller.auditarCorrelativos);
router.get('/correlativos-plan/plan', permisoCorrelativosConfiguracion, permisoTodasLasSedes, controller.obtenerPlanCorrelativos);
router.post('/correlativos-plan/aplicar', permisoCorrelativos.activar, correlativosController.modeloAnteriorRetirado);
router.get('/correlativos-plan/siguiente', permisoCorrelativosConfiguracion, correlativosController.exigirSedeIndicada, controller.sugerirSiguienteRango);

// Situación de un número: vigente, anulado o reemplazado, limitada a las sedes del usuario.
router.get('/numeros/:numero', permisoInicio, correlativosController.consultarNumero);

// FASE 3: BORRADORES DE CERTIFICADOS
router.get('/borradores', controller.obtenerBorradores);
router.post('/borradores', controller.crearBorrador);
router.get('/borradores/:id', controller.obtenerBorradorCompleto);
router.patch('/borradores/:id', controller.actualizarBorrador);
router.patch('/borradores/:id/paso', controller.actualizarPasoBorrador);
router.patch('/borradores/:id/anular', controller.anularBorrador);
router.get('/borradores/:id/chip', controller.obtenerChipBorrador);
router.put('/borradores/:id/chip', controller.seleccionarChipBorrador);

router.put('/borradores/:id/vehiculo', controller.guardarVehiculoBorrador);
router.put('/borradores/:id/vehiculo/confirmar', controller.confirmarVehiculoBorrador);

router.post('/borradores/:id/titulares', controller.agregarTitular);
router.patch('/borradores/:id/titulares/:titularId', controller.actualizarTitular);
router.delete('/borradores/:id/titulares/:titularId', controller.eliminarTitular);

// FASE 4: DATOS ESPECÍFICOS DE CERTIFICADOS

// GNV
router.put('/borradores/:id/gnv', controller.guardarGNV);
router.put('/borradores/:id/gnv/componentes', controller.guardarGNVComponentes);
router.put('/borradores/:id/gnv/verificaciones', controller.guardarGNVVerificaciones);
router.get('/borradores/:id/gnv', controller.obtenerGNV);

// GLP
router.put('/borradores/:id/glp', controller.guardarGLP);
router.put('/borradores/:id/glp/componentes', controller.guardarGLPComponentes);
router.put('/borradores/:id/glp/verificaciones', controller.guardarGLPVerificaciones);
router.get('/borradores/:id/glp', controller.obtenerGLP);

// CONFORMIDAD
router.put('/borradores/:id/conformidad', controller.guardarConformidad);
router.get('/borradores/:id/conformidad', controller.obtenerConformidad);

// PAGOS
router.get('/borradores/:id/cupo-correlativo', correlativosController.consultarCupo);
router.get('/borradores/:id/pagos', pagosController.obtenerPagos);
router.put('/borradores/:id/pagos', pagosController.guardarPagos);
router.post('/borradores/:id/pagos/confirmar', pagosController.confirmarCobros);
router.post('/borradores/:id/pagos/:pagoId/revertir', pagosController.revertirCobroBorrador);

// FACTURACION ELECTRONICA
router.get('/facturacion/admin/documentos', facturacionAdminMiddleware, facturacionAdminController.listar);
router.get('/facturacion/admin/readiness', facturacionAdminMiddleware, nubefactReadinessController.obtenerPanel);
router.get('/facturacion/admin/documentos/:facturacionId', facturacionAdminMiddleware, facturacionAdminController.obtenerDetalle);
router.post('/facturacion/admin/documentos/:facturacionId/detraccion-constancia', facturacionAdminMiddleware, facturacionAdminController.registrarConstanciaDetraccion);
router.get('/borradores/:id/facturacion', facturacionController.obtener);
router.get('/borradores/:id/facturacion/preflight', facturacionController.preflight);
router.put('/borradores/:id/facturacion', facturacionController.guardar);
router.post('/borradores/:id/facturacion/emitir', facturacionController.emitir);
router.get('/borradores/:id/facturacion/documentos', documentosElectronicosController.listar);
router.get('/borradores/:id/facturacion/notas/contexto', documentosElectronicosController.obtenerContextoNotaCredito);
router.post('/borradores/:id/facturacion/consultar', documentosElectronicosController.consultarComprobante);
router.post('/borradores/:id/facturacion/notas', documentosElectronicosController.emitirNota);
router.post('/borradores/:id/facturacion/notas/:tipo/:notaId/consultar', documentosElectronicosController.consultarNota);
router.post('/borradores/:id/facturacion/notas/:tipo/:notaId/emitir', documentosElectronicosController.reintentarNota);
router.get('/borradores/:id/facturacion/notas/credito/:notaId/pdf', documentosElectronicosController.descargarPdfNotaCredito);
router.post('/borradores/:id/facturacion/anulaciones', documentosElectronicosController.generarAnulacion);
router.post('/borradores/:id/facturacion/anulaciones/:anulacionId/consultar', documentosElectronicosController.consultarAnulacion);
router.get('/borradores/:id/facturacion/pdf', facturacionController.descargarPdfFaregas);
router.get('/borradores/:id/facturacion/pdf-nubefact', facturacionController.descargarPdfNubefact);
router.get('/borradores/:id/facturacion/html', facturacionController.obtenerHtmlFaregas);
router.post('/borradores/:id/facturacion/regenerar-pdf', facturacionController.regenerarPdfFaregas);
router.get('/facturacion/documentos/:origen/:documentoId/:formato', permisoArchivoComprobante,
    documentosElectronicosController.descargarDocumentoElectronico);
router.get('/facturacion/:facturacionId/pdf', facturacionAdminMiddleware, facturacionController.descargarPdfFaregasPorFacturacionId);
router.post('/facturacion/:facturacionId/regenerar-pdf', facturacionAdminMiddleware, facturacionController.regenerarPdfFaregasPorFacturacionId);

// PREVISUALIZACIÓN Y EMISIÓN
//
// Estas rutas NO pasan por facturacionAdminMiddleware, y a propósito: emitir un
// certificado desde el wizard es una operación operativa, no administración del
// módulo Facturación. Un perfil sin MENU_FACTURACION_SERIES debe poder seguir
// emitiendo sus certificados igual que antes de dividir los permisos.
router.get('/borradores/:id/previsualizacion', controller.obtenerPrevisualizacion);
router.get('/borradores/:id/certificado/pdf', controller.descargarPdfCertificado);
router.get('/borradores/:id/validar-emision', controller.validarEmision);
router.post('/borradores/:id/emitir', controller.emitir);

// TALLER INSPECCION
router.put('/borradores/:id/snapshot', controller.guardarTaller);

// TALLERES
router.get('/talleres', permisoInicio, controller.obtenerTalleresActivos);

// RECTIFICACIÓN TÉCNICA DE CERTIFICADOS EMITIDOS
// El endpoint directo entrega un número nuevo y versiona el certificado sin
// solicitudes ni comprobantes nuevos. Las rutas administrativas se
// conservan separadas para el historial y los procesos que todavía las usan.
const rectificacionesController = require('../controllers/faregas-rectificaciones.controller');
router.get('/:id/rectificacion/contexto', permisoInicio, rectificacionesController.contexto);
router.get('/:id/rectificacion/historial', permisoInicio, rectificacionesController.historial);
router.post('/:id/rectificacion/previsualizacion', permisoInicio, rectificacionesController.previsualizar);
router.post('/:id/rectificacion/directa', permisoInicio, rectificacionesController.ejecutarDirecta);
router.post('/:id/rectificacion', permisoInicio, rectificacionesController.crear);
router.get('/:id/rectificacion/versiones/:versionId/pdf', permisoInicio, rectificacionesController.descargarPdfVersion);

module.exports = router;

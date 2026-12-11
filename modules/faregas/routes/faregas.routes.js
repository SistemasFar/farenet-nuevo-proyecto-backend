const express = require('express');
const router = express.Router();
router.use(require('../middlewares/faregas-demo-compartido.middleware'));
router.use(require('../middlewares/faregas-referencia-error.middleware'));
const healthController = require('../controllers/health.controller');
const auditoriaOperativaMiddleware = require('../middlewares/faregas-auditoria-operativa.middleware');

const usuariosRoutes = require('./faregas-usuarios.routes');
const notificacionesRoutes = require('./faregas-notificaciones.routes');

// Registra cambios administrativos despuÃ©s de que cada submÃ³dulo autentica al usuario.
router.use(auditoriaOperativaMiddleware);

// Endpoint inicial de comprobaciÃ³n
router.get('/ping', healthController.ping);

// MÃ³dulo de usuarios y perfiles
router.use('/usuarios', usuariosRoutes);
router.use('/notificaciones', notificacionesRoutes);

// MÃ³dulo de auditorÃ­a
const auditoriaRoutes = require('./faregas-auditoria.routes');
router.use('/auditoria', auditoriaRoutes);

// Solicitudes administrativas de anulación y rectificación. Este módulo sólo
// registra y decide solicitudes; no ejecuta efectos técnicos ni fiscales.
const solicitudesOperacionRoutes = require('./faregas-solicitudes-operacion.routes');
router.use('/solicitudes-operacion', solicitudesOperacionRoutes);

// MÃ³dulo de certificados (Fase 1)
const certificadosRoutes = require('./faregas-certificados.routes');
router.use('/certificados', certificadosRoutes);

// Duplicados pagados de certificados emitidos (flujo aislado del certificado original)
const duplicadosRoutes = require('./faregas-duplicados.routes');
router.use('/duplicados', duplicadosRoutes);

// MÃ³dulo de clientes y autocompletado vehicular (Fase 2)
const clientesRoutes = require('./faregas-clientes.routes');
router.use('/clientes', clientesRoutes);

const tarifasRoutes = require('./faregas-tarifas.routes');
router.use('/tarifas', tarifasRoutes);

const configRoutes = require('./faregas-config.routes');
router.use('/config', configRoutes);

const descuentosRoutes = require('./faregas-descuentos.routes');
router.use('/descuentos', descuentosRoutes);

const pagosRoutes = require('./faregas-pagos.routes');
router.use('/pagos', pagosRoutes);

const chipsRoutes = require('./faregas-chips.routes');
router.use('/chips', chipsRoutes);


// Módulo de operaciones comerciales sin certificado
const operacionesRoutes = require('./faregas-operaciones.routes');
const formatosRoutes = require('./faregas-formatos.routes');
router.use('/operaciones', operacionesRoutes);
router.use('/formatos', formatosRoutes);

// Módulo de Dashboard Global y por Sede
const dashboardRoutes = require('./faregas-dashboard.routes');
router.use('/dashboard', dashboardRoutes);

module.exports = router;


const express = require('express');
const router = express.Router();
const controller = require('../controllers/faregas-notificaciones.controller');
const { authFaregasMiddleware } = require('../middlewares/faregas-auth.middleware');
router.use(authFaregasMiddleware);

router.get('/', controller.listar);
router.get('/historial', controller.historial);
router.get('/cortesias/exportar', controller.exportarCortesias);
router.get('/sin-leer', controller.contarSinLeer);
router.put('/:id/leer', controller.marcarLeida);
router.put('/leer-todas', controller.marcarTodasLeidas);

module.exports = router;

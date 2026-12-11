const express = require('express');
const router = express.Router();
const tarifasController = require('../controllers/faregas-tarifas.controller');
const { authFaregasMiddleware } = require('../middlewares/faregas-auth.middleware');

router.get('/', authFaregasMiddleware, tarifasController.obtenerTarifasPorPlanta);

module.exports = router;

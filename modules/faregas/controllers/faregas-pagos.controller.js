const pagosService = require('../services/faregas-pagos.service');
const auditoriaService = require('../services/faregas-auditoria.service');
const cuentaBancariaService = require('../services/faregas-cuenta-bancaria.service');

const responderError = (res, error) => {
    const errores = {
        CERTIFICADO_NOT_FOUND: [404, 'El certificado indicado no existe.'],
        PLANTA_NO_AUTORIZADA: [403, 'No tiene acceso a la planta de este certificado.'],
        CERTIFICADO_NO_EDITABLE: [409, 'El certificado ya no se encuentra en estado BORRADOR.'],
        IMPORTE_TOTAL_INVALIDO: [400, 'El importe total de la orden no puede ser negativo.'],
        TARIFA_NO_CONFIGURADA: [409, 'No existe una tarifa válida configurada para este certificado.'],
        SERVICIO_NO_CERTIFICACION: [409, 'La tarifa pertenece a un servicio que no genera certificados.'],
        TARIFA_NO_COINCIDE: [409, 'El importe enviado no coincide con la tarifa configurada en el servidor.'],
        IMPORTE_ORDEN_NO_MODIFICABLE: [409, 'El importe total de una orden existente no puede modificarse.'],
        TIPO_PAGO_INVALIDO: [400, 'El medio de pago indicado no es válido.'],
        IMPORTE_PAGO_INVALIDO: [400, 'Todos los pagos deben tener un importe mayor a cero.'],
        PAGO_EXCEDE_TOTAL: [409, 'La suma de pagos excede el total de la orden.'],
        DATOS_TARJETA_INCOMPLETOS: [400, 'Complete tarjeta y número de operación.'],
        MODALIDAD_TARJETA_INVALIDA: [400, 'La modalidad de tarjeta debe ser DÉBITO o CRÉDITO.'],
        MODALIDAD_TARJETA_REQUERIDA: [400, 'Seleccione si la operación fue con tarjeta de débito o crédito.'],
        TARJETA_NOT_FOUND: [404, 'La tarjeta seleccionada no existe.'],
        CONDICION_PAGO_INVALIDA: [400, 'La condición de pago debe ser CONTADO o CRÉDITO.'],
        CREDITO_NO_ADMITE_PAGOS: [409, 'El crédito puro no admite cobros de caja. Cambie a CONTADO o regularice la operación antes de continuar.'],
        CREDITO_CON_PAGOS_EXISTENTES: [409, 'No se cambió a CRÉDITO porque la orden ya tiene pagos registrados. Se conservaron y no se eliminaron.'],
        CREDITO_NO_ADMITE_DESCUENTOS: [409, 'CRÉDITO no admite descuentos ni cortesías. Retire el descuento y restaure el importe original antes de continuar.'],
        PAGOS_EXISTENTES_NO_MODIFICABLES: [409, 'Los pagos ya registrados se conservaron. No se pueden editar ni retirar desde este borrador; agregue solo un pago nuevo o regularice los pagos por el proceso autorizado.'],
        DESCUENTO_TOTAL_MENOR_A_PAGOS: [409, 'El nuevo total sería menor que el importe ya pagado. Los pagos se conservaron y no se aplicó el cambio.'],
        FECHA_INICIO_CREDITO_INVALIDA: [400, 'Seleccione una fecha de inicio válida para el crédito.'],
        FECHA_VENCIMIENTO_CREDITO_INVALIDA: [400, 'Seleccione una fecha de vencimiento válida para el crédito.'],
        PERIODO_CREDITO_INVALIDO: [400, 'La fecha de vencimiento no puede ser anterior a la fecha de inicio del crédito.'],
        OPERACION_CUPONIDAD_INVALIDA: [400, 'La operación Cuponidad debe tener exactamente 10 caracteres.'],
        OPERACION_BILLETERA_INVALIDA: [400, 'La operación Yape/Plin debe tener entre 4 y 10 dígitos.'],
        DATOS_BANCO_INCOMPLETOS: [400, 'Complete banco, cuenta, operación y fecha de depósito.'],
        CUENTA_BANCARIA_INVALIDA: [400, 'Use únicamente la cuenta bancaria autorizada de FAREGAS.'],
        CUENTA_FAREGAS_NO_CONFIGURADA: [503, 'La cuenta bancaria de FAREGAS no está configurada.'],
        FECHA_DEPOSITO_INVALIDA: [400, 'La fecha de depósito no es válida.'],
        FECHA_DEPOSITO_FUTURA: [400, 'La fecha de depósito no puede ser posterior a hoy.'],
        PRODUCTO_FISCAL_CHIP_INVALIDO: [409, 'El producto fiscal configurado para el chip está incompleto. Seleccione un producto activo con unidad NIU o ZZ y afectación IGV 10.'],
    };
    const errorMapeado = errores[error.message];
    const status = errorMapeado?.[0] || (Number(error.statusCode) >= 400 && Number(error.statusCode) < 500 ? Number(error.statusCode) : 500);
    const message = errorMapeado?.[1] || (status === 500
        ? 'No se pudo guardar el pago por un error interno. Los datos de esta pantalla se mantienen; reintente o vuelva sin guardar.'
        : 'No se pudo guardar el pago. Revise los datos y vuelva a intentarlo.');
    if (status === 500) console.error('Error FAREGAS pagos:', error);
    const codigo = status === 500 ? 'PAGO_ERROR_INTERNO' : (errores[error.message] ? error.message : 'PAGO_VALIDACION');
    return res.status(status).json({ ok: false, message, code: codigo, codigo, detalles: status === 500 ? null : error.detalles || null });
};

exports.obtenerMaestros = async (_req, res) => {
    try {
        const data = await cuentaBancariaService.obtenerMaestrosPago();
        const { obtenerUmbralComercial } = require('../services/faregas-detracciones.service');
        data.politicaSpot = { umbralComercial: obtenerUmbralComercial() };
        return res.status(200).json({ status: 'success', data });
    } catch (error) {
        return responderError(res, error);
    }
};

exports.obtenerPorOperacion = async (req, res) => {
    try {
        const operacionId = req.params.operacionId;
        if (!operacionId) return res.status(400).json({ success: false, message: 'Operacion requerida' });
        const result = await pagosService.obtenerPagosOperacion(operacionId, req.user);
        res.json({ success: true, ...result });
    } catch (error) {
        if (error.message === 'PLANTA_NO_AUTORIZADA') return responderError(res, error);
        const status = ['OPERACION_NOT_FOUND'].includes(error.message) ? 404 : 400;
        res.status(status).json({ success: false, message: error.message });
    }
};

exports.guardarPorOperacion = async (req, res) => {
    try {
        const operacionId = req.params.operacionId;
        if (!operacionId) return res.status(400).json({ success: false, message: 'Operacion requerida' });
        const result = await pagosService.guardarPagosOperacion(operacionId, req.body, req.user);
        res.json({ success: true, ...result });
    } catch (error) {
        if (['CUENTA_FAREGAS_NO_CONFIGURADA', 'PLANTA_NO_AUTORIZADA'].includes(error.message)) {
            return responderError(res, error);
        }
        const status = ['OPERACION_NOT_FOUND'].includes(error.message) ? 404 : 400;
        res.status(status).json({ success: false, message: error.message });
    }
};

exports.obtenerPagos = async (req, res) => {
    try {
        const data = await pagosService.obtenerPagos(req.params.id, req.user);
        return res.status(200).json({ ok: true, data });
    } catch (error) {
        return responderError(res, error);
    }
};

exports.guardarPagos = async (req, res) => {
    try {
        if (!Array.isArray(req.body.pagos)) {
            return res.status(400).json({ ok: false, message: 'pagos debe ser un arreglo.', code: 'PAGOS_INVALIDOS' });
        }
        const data = await pagosService.guardarPagos(req.params.id, req.body, req.user);
        await auditoriaService.registrarEventoCertificado(auditoriaService.contextoRequest(req, {
            certificado_id: Number(req.params.id),
            categoria: 'PAGO',
            evento: 'PAGOS_GUARDADOS',
            entidad: 'fg_orden_pago',
            entidad_id: data?.orden?.id || null,
            mensaje: 'Se registraron los medios de pago del certificado.',
            paso: 'PAGO',
            datos: {
                cantidadPagos: Array.isArray(data?.pagos) ? data.pagos.length : 0,
                importePagado: data?.orden?.importe_pagado || 0,
                saldoPendiente: data?.orden?.saldo_pendiente || 0,
                estadoOrden: data?.orden?.estado || null
            }
        }));
        return res.status(200).json({ ok: true, data });
    } catch (error) {
        return responderError(res, error);
    }
};

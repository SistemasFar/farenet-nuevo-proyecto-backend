const pagosService = require('../services/faregas-pagos.service');
const auditoriaService = require('../services/faregas-auditoria.service');
const cuentaBancariaService = require('../services/faregas-cuenta-bancaria.service');
const { responderErrorCorrelativo } = require('./faregas-certificados-correlativos.controller');

const responderError = (res, error) => {
    if (error.esCorrelativo) return responderErrorCorrelativo(res, error);
    const errores = {
        COBRO_REQUIERE_CONFIRMACION: [409, 'Confirma que el dinero fue recibido antes de registrar el cobro.'],
        COBRO_CONFIRMACION_INVALIDA: [400, 'Falta la confirmación de recepción o la identificación de la solicitud.'],
        COBRO_IDEMPOTENCIA_CONFLICTO: [409, 'La solicitud ya se utilizó con otros datos. Recarga el pago antes de continuar.'],
        COBRO_ESTADO_DESACTUALIZADO: [409, 'Otro usuario cambió los pagos de este borrador. Recarga la pantalla antes de confirmar.'],
        CORRECCION_PAGO_DATOS_INVALIDOS: [400, 'Indica el motivo de la corrección y confirma la operación.'],
        CORRECCION_PAGO_NO_AUTORIZADA: [403, 'Pide a un supervisor con permiso de caja en esta sede que confirme la corrección.'],
        CORRECCION_ORDEN_NO_ELEGIBLE: [409, 'La orden ya no admite correcciones desde el borrador. Pide a Caja que revise su estado.'],
        CORRECCION_COMPROBANTE_PROTEGIDO: [409, 'Ya se inició la emisión del comprobante. Consulta su estado antes de corregir el pago.'],
        CORRECCION_PAGO_NO_ELEGIBLE: [409, 'El pago no tiene una confirmación conciliable, ya tiene una devolución o fue enviado al sistema contable. Pide a Caja que lo revise.'],
        DEVOLUCION_DATOS_INVALIDOS: [400, 'Indica la fecha efectiva, la autorización, una referencia y los pagos a los que corresponde el reintegro.'],
        IMPORTE_DEVOLUCION_INVALIDO: [400, 'El importe del reintegro debe ser positivo y tener hasta dos decimales.'],
        DEVOLUCION_PAGO_DUPLICADO: [400, 'Cada pago original debe aparecer una sola vez por reintegro.'],
        DEVOLUCION_NO_AUTORIZADA: [403, 'Tu perfil no tiene permiso vigente para confirmar devoluciones.'],
        DEVOLUCION_NC_NO_ELEGIBLE: [409, 'La nota de crédito debe estar aceptada y corresponder a la orden y sede indicadas.'],
        DEVOLUCION_SUPERA_NOTA_CREDITO: [409, 'El importe acumulado de las devoluciones supera el total de la nota de crédito.'],
        DEVOLUCION_PAGO_NO_CONFIRMADO: [409, 'Algún pago no fue confirmado en caja o no corresponde a la orden y sede indicadas.'],
        DEVOLUCION_ANTERIOR_AL_COBRO: [409, 'La fecha de reintegro debe ser igual o posterior a la del cobro original.'],
        DEVOLUCION_SUPERA_PAGO: [409, 'El importe solicitado supera el saldo por devolver de un pago original.'],
        DEVOLUCION_REFERENCIA_DUPLICADA: [409, 'Esta referencia de reintegro ya existe para la sede. Consulta el registro antes de repetir.'],
        DEVOLUCION_IDEMPOTENCIA_CONFLICTO: [409, 'Esta solicitud ya se registró con otros datos o con otro usuario.'],
        ORDEN_PAGO_FALTANTE: [404, 'No se encontró la orden de pago indicada.'],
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
        MEDIO_PAGO_RETIRADO: [400, 'Este medio de pago ya no está disponible para nuevas operaciones.'],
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
            evento: 'PAGO_PREPARADO',
            entidad: 'fg_orden_pago',
            entidad_id: data?.orden?.id || null,
            mensaje: 'Se prepararon los datos de pago del certificado.',
            paso: 'PAGO',
            datos: {
                cantidadPreparados: Array.isArray(data?.pagosPreparados) ? data.pagosPreparados.length : 0,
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

exports.confirmarCobros = async (req, res) => {
    try {
        if (!Array.isArray(req.body?.pagos)) {
            return res.status(400).json({ ok: false, code: 'PAGOS_INVALIDOS' });
        }
        const data = await pagosService.guardarPagos(req.params.id, req.body, req.user, true);
        return res.status(200).json({ ok: true, data });
    } catch (error) {
        return responderError(res, error);
    }
};

exports.confirmarDevolucion = async (req, res) => {
    try {
        const data = await require('../services/faregas-caja.service').confirmarDevolucion(req.body, req.user);
        return res.status(200).json({ ok: true, data });
    } catch (error) {
        return responderError(res, error);
    }
};

exports.revertirCobroBorrador = async (req, res) => {
    try {
        if (req.user?.faregas_flow !== 'authenticated' || !req.user?.planta_key) {
            return responderError(res, new Error('CORRECCION_PAGO_NO_AUTORIZADA'));
        }
        const data = await pagosService.revertirCobroBorrador(req.params.id, req.params.pagoId, req.body, req.user);
        return res.status(200).json({ ok: true, data });
    } catch (error) {
        return responderError(res, error);
    }
};

const descuentosService = require('../services/faregas-descuentos.service');
const auditoriaService = require('../services/faregas-auditoria.service');

const MENSAJES = {
    CODIGO_NOT_FOUND: 'El código indicado no existe.', CODIGO_INACTIVO: 'El código está inactivo.',
    CODIGO_VENCIDO: 'El código está fuera de vigencia.', CODIGO_AGOTADO: 'El código ya no tiene usos disponibles.',
    DESCUENTO_INACTIVO: 'La campaña está inactiva.', DESCUENTO_VENCIDO: 'La campaña está fuera de vigencia.',
    DESCUENTO_NO_APLICA_SEDE: 'El descuento no aplica a esta sede.', DESCUENTO_NO_APLICA_SERVICIO: 'El descuento no aplica al servicio seleccionado.',
    DESCUENTO_NO_APLICA_PLACA: 'El descuento no corresponde a la placa del vehículo.',
    DESCUENTO_YA_RESERVADO: 'El certificado ya tiene otro descuento reservado.',
    ORDEN_PAGO_EXISTENTE: 'No se puede cambiar el descuento porque ya existe una orden de pago.',
    DESCUENTO_OPERACION_NO_EDITABLE: 'No se puede cambiar el descuento porque la operación ya tiene una emisión iniciada o un estado irreversible.',
    DESCUENTO_TOTAL_MENOR_A_PAGOS: 'El nuevo total sería menor que el importe ya pagado. Los pagos se conservaron y no se aplicó el cambio.',
    DESCUENTO_APLICADO_NO_MODIFICABLE: 'Este borrador ya tiene un cobro confirmado con ese descuento. Corrija primero el cobro en «Pagos registrados» y después podrá quitar o cambiar el descuento.',
    DESCUENTO_DETALLE_AMBIGUO: 'No se pudo actualizar el borrador porque tiene más de una línea de servicio asociada.',
    DESCUENTO_RESERVAS_INCONSISTENTES: 'El borrador tiene más de una reserva activa de descuento. Regularice la operación antes de continuar.',
    PAGOS_INCONSISTENTES: 'El resumen de pagos no coincide con sus registros. Se conservó la información y el descuento no se modificó.',
    CREDITO_NO_ADMITE_DESCUENTOS: 'CRÉDITO no admite descuentos ni cortesías. Vuelva a CONTADO para retirarlo o cambiarlo.',
    DESCUENTO_DUPLICADO: 'No se pudo generar el identificador interno de la campaña.', CODIGO_CLIENTE_DUPLICADO: 'Ese código ya se encuentra registrado.',
    PLACA_DESCUENTO_REQUERIDA: 'Los descuentos de tipo PLACA requieren una placa autorizada.',
    TIPO_CALCULO_INVALIDO: 'El cálculo debe ser FLAT, MONTO o PORCENTAJE.',
    VALOR_DESCUENTO_INVALIDO: 'Indique un valor válido para la regla de descuento.',
    IMPORTE_DECIMALES_INVALIDOS: 'Los importes y porcentajes admiten como máximo dos decimales. Corrija el valor sin redondearlo automáticamente.',
    IMPORTE_DESCUENTO_INVALIDO: 'El valor configurado no produce un descuento válido para la tarifa de esa sede.',
    DESCUENTO_ORIGEN_NO_AUTORIZADO: 'Este descuento heredado de FARENET no se puede ofrecer ni aplicar como descuento comercial de FAREGAS. Retire la reserva heredada por el flujo autorizado o use una campaña registrada en FAREGAS.',
    DESCUENTO_REGLA_CANONICA_AMBIGUA: 'Hay más de una regla activa para este concepto en la sede. Revise la configuración del descuento.',
    REGLA_DESCUENTO_CANONICA_DUPLICADA: 'El mismo concepto de certificado no puede repetirse dentro de una sede.',
    SERVICIOS_DESCUENTO_REQUERIDOS: 'Seleccione al menos un servicio para este descuento.',
    REGLAS_DESCUENTO_REQUERIDAS: 'Configure primero las sedes, servicios y valores del descuento antes de crear códigos.',
    REGLA_DESCUENTO_NO_CONFIGURADA: 'El descuento no tiene una regla válida para esta sede, servicio y forma de pago.',
    EJECUTIVO_NO_REGISTRADO: 'No se pudo registrar el ejecutivo de la alianza.',
    REFERENCIA_DESCUENTO_INVALIDA: 'La sede o uno de los servicios seleccionados no existe o no tiene una tarifa activa.',
    REGLA_DESCUENTO_DUPLICADA: 'No se puede repetir el mismo servicio dentro de una sede.',
    PREFIJO_CODIGO_INVALIDO: 'Indique un prefijo válido para generar los códigos.',
    CANTIDAD_CODIGOS_INVALIDA: 'La cantidad debe estar entre 1 y 10,000 códigos.',
    CODIGO_CLIENTE_INVALIDO: 'El código sólo puede contener letras, números, guion y guion bajo.',
    MAX_USOS_INVALIDO: 'La cantidad máxima de usos debe ser un entero mayor a cero.',
    VIGENCIA_CODIGO_INVALIDA: 'Debe indicar ambas fechas de vigencia o dejar ambas vacías.',
    VIGENCIA_CODIGO_FUERA_DE_CAMPANA: 'La vigencia personalizada debe estar dentro de la campaña.',
    DESCUENTO_NO_ENCONTRADO: 'La campaña o descuento no existe.',
    DESCUENTO_BLOQUEADO: 'La campaña tiene dependencias que no se pueden eliminar.',
    CONVENIO_GRATUIDAD_PROTEGIDO: 'Este convenio está protegido porque autoriza operaciones gratuitas de certificados de taller. No puede eliminarse ni desactivarse.',
    CONVENIO_GRATUIDAD_NO_ELIMINABLE: 'Este convenio está protegido porque autoriza operaciones gratuitas de certificados de taller. No puede eliminarse.',
    CODIGO_GRATUIDAD_PROTEGIDO: 'El código DESCUENTO_TALLER está protegido y no puede modificarse ni desactivarse.',
    GRATUIDAD_TALLER_CONFIGURACION_INVALIDA: 'La autorización DESCUENTO_TALLER debe cubrir exactamente el valor completo del servicio configurado.',
    OPERACION_CERO_REQUIERE_AUTORIZACION_GRATUITA: 'Un descuento comercial ordinario no puede dejar la operación en S/ 0.00. Use una autorización de gratuidad configurada.',
    AMBIENTE_PRODUCCION: 'La limpieza de campañas sólo está disponible en ambiente DEMO o desarrollo.'
};

const responderError = (res, error) => {
    const codigoError = error.code || error.message;
    const status = Number(error.statusCode) >= 400 && Number(error.statusCode) < 500
        ? Number(error.statusCode)
        : (MENSAJES[codigoError] ? 409 : 500);
    if (status === 500) console.error('Error FAREGAS descuentos:', error);
    return res.status(status).json({
        success: false,
        codigo: status === 500 ? 'DESCUENTO_ERROR_INTERNO' : (MENSAJES[codigoError] ? codigoError : 'DESCUENTO_VALIDACION'),
        message: status === 500
            ? 'No se pudo actualizar el descuento por un error interno. El borrador conserva el estado anterior.'
            : error.publicMessage || MENSAJES[codigoError] || 'No se pudo actualizar el descuento.',
        detalles: status === 500 ? null : error.detalles
    });
};

const registrarAdministracion = (req, evento, mensaje, entidad, entidadId, datos = {}) =>
    auditoriaService.registrarEvento(auditoriaService.contextoRequest(req, {
        categoria: 'DESCUENTO',
        evento,
        mensaje,
        entidad,
        entidad_id: Number(entidadId) || null,
        datos
    }));

exports.listarDescuentosDisponibles = async (req, res, next) => {
    try {
        const { certificadoId } = req.params;
        const descuentos = await descuentosService.listarDescuentosDisponibles(certificadoId, req.user);
        res.json({ success: true, descuentos });
    } catch (error) { responderError(res, error); }
};

exports.consultarDescuento = async (req, res, next) => {
    try {
        const { codigo, certificadoId } = req.body;
        if (!codigo || !certificadoId) {
            return res.status(400).json({ codigo: 'DATOS_REQUERIDOS', message: 'Debe indicar el código y el certificado.' });
        }
        const resultado = await descuentosService.consultarDescuento(codigo, certificadoId, req.user);
        res.json(resultado);
    } catch (error) { responderError(res, error); }
};

exports.aplicarDescuentoBorrador = async (req, res, next) => {
    try {
        const { certificadoId } = req.params;
        const { codigo, descuentoId } = req.body;
        if (!codigo && !descuentoId) {
            return res.status(400).json({ codigo: 'DATOS_REQUERIDOS', message: 'Debe indicar el descuento o código y el certificado.' });
        }
        let resultado;
        if (descuentoId) {
            resultado = await descuentosService.aplicarDescuentoDirectoBorrador(certificadoId, Number(descuentoId), req.user);
        } else {
            resultado = await descuentosService.aplicarDescuentoBorrador(certificadoId, codigo, req.user);
        }
        await auditoriaService.registrarEventoCertificado(auditoriaService.contextoRequest(req, {
            certificado_id: Number(certificadoId),
            categoria: 'DESCUENTO',
            evento: 'DESCUENTO_APLICADO',
            entidad: 'fg_descuentocomprobante',
            mensaje: 'Se aplicó un descuento al borrador.',
            datos: {
                codigoAutorizacion: resultado?.codigo || null,
                descuentoId: resultado?.descuentoId || null,
                sede: resultado?.plantaKey || req.user?.planta_key || null,
                autorizaGratuidad: Boolean(resultado?.autorizaGratuidad),
                importeReferencial: resultado?.tarifaOriginal || null,
                tipoCalculo: resultado?.tipoCalculo || resultado?.tipo_calculo || null,
                importeDescuento: resultado?.importeDescuento || resultado?.importe_descuento || null
            }
        }));
        res.json(resultado);
    } catch (error) { responderError(res, error); }
};

exports.quitarDescuentoBorrador = async (req, res, next) => {
    try {
        const { certificadoId } = req.params;
        const resultado = await descuentosService.quitarDescuentoBorrador(certificadoId, req.user);
        await auditoriaService.registrarEventoCertificado(auditoriaService.contextoRequest(req, {
            certificado_id: Number(certificadoId),
            categoria: 'DESCUENTO',
            evento: 'DESCUENTO_QUITADO',
            entidad: 'fg_descuentocomprobante',
            mensaje: 'Se retiró el descuento reservado del borrador.'
        }));
        res.json(resultado);
    } catch (error) { responderError(res, error); }
};

exports.obtenerDescuentoBorrador = async (req, res, next) => {
    try {
        const { certificadoId } = req.params;
        const resultado = await descuentosService.obtenerDescuentoBorrador(certificadoId, req.user);
        if (!resultado) {
            return res.status(204).send();
        }
        res.json(resultado);
    } catch (error) { responderError(res, error); }
};

exports.listarDescuentos = async (req, res) => {
    try { res.json({ success: true, descuentos: await descuentosService.listarDescuentos(req.query) }); }
    catch (error) { responderError(res, error); }
};

exports.obtenerMaestros = async (_req, res) => {
    try { res.json({ success: true, ...(await descuentosService.obtenerMaestrosAdministracion()) }); }
    catch (error) { responderError(res, error); }
};

exports.obtenerDetalle = async (req, res) => {
    try { res.json({ success: true, ...(await descuentosService.obtenerDetalleAdministracion(req.params.id)) }); }
    catch (error) { responderError(res, error); }
};

exports.crearDescuento = async (req, res) => {
    try {
        const resultado = await descuentosService.crearDescuento(req.body, req.user);
        await registrarAdministracion(req, 'DESCUENTO_CREADO', 'Creó un nuevo descuento.',
            'fg_descuento', resultado.id, { nombre: req.body.nombre, tipo: req.body.tipo });
        res.status(201).json({ success: true, ...resultado });
    }
    catch (error) { responderError(res, error); }
};

exports.actualizarDescuento = async (req, res) => {
    try {
        const resultado = await descuentosService.actualizarDescuento(req.params.id, req.body, req.user);
        await registrarAdministracion(req, 'DESCUENTO_ACTUALIZADO', 'Actualizó los datos generales de un descuento.',
            'fg_descuento', req.params.id, { nombre: req.body.nombre, tipo: req.body.tipo });
        res.json({ success: true, ...resultado });
    }
    catch (error) { responderError(res, error); }
};

exports.cambiarEstadoDescuento = async (req, res) => {
    try {
        const resultado = await descuentosService.cambiarEstadoDescuento(req.params.id, req.body.activo, req.user);
        await registrarAdministracion(req, 'DESCUENTO_ESTADO_ACTUALIZADO',
            `${req.body.activo ? 'Activó' : 'Desactivó'} un descuento.`,
            'fg_descuento', req.params.id, { activo: Boolean(req.body.activo) });
        res.json(resultado);
    }
    catch (error) { responderError(res, error); }
};

exports.impactoDescuento = async (req, res) => {
    try {
        const impacto = await descuentosService.obtenerImpactoDescuento(req.params.id);
        res.json({ success: true, impacto });
    }
    catch (error) { responderError(res, error); }
};

exports.eliminarDescuento = async (req, res) => {
    try {
        const resultado = await descuentosService.eliminarDescuento(req.params.id, req.user, req.ip);
        await registrarAdministracion(req, resultado.archivado ? 'DESCUENTO_ARCHIVADO' : 'DESCUENTO_ELIMINADO',
            resultado.archivado ? 'Retiró una campaña del catálogo.' : 'Eliminó una campaña sin usos.',
            'fg_descuento', req.params.id, resultado);
        res.json({ success: true, resultado });
    }
    catch (error) { responderError(res, error); }
};

exports.guardarReglasDescuento = async (req, res) => {
    try {
        // Verificar protección DESCUENTO_TALLER antes de permitir modificaciones
        const convenioProtegido = await descuentosService.consultarConvenioProtegidoAdmin(req.params.id);
        if (convenioProtegido) {
            throw errorNegocio('CONVENIO_GRATUIDAD_PROTEGIDO', 409);
        }
        const resultado = await descuentosService.guardarReglasDescuento(req.params.id, req.body, req.user);
        await registrarAdministracion(req, 'REGLAS_DESCUENTO_GUARDADAS',
            'Guardó el alcance y beneficio de un descuento.', 'fg_descuento', req.params.id,
            { cantidadReglas: Array.isArray(req.body.reglas) ? req.body.reglas.length : 0 });
        res.json(resultado);
    }
    catch (error) { responderError(res, error); }
};

exports.crearCodigo = async (req, res) => {
    try {
        const resultado = await descuentosService.crearCodigoCliente(req.params.id, req.body, req.user);
        await registrarAdministracion(req, 'CODIGO_DESCUENTO_CREADO',
            `Creó el código de descuento ${String(req.body.codigo || '').trim().toUpperCase()}.`,
            'fg_descuentocliente', resultado.id,
            { descuentoId: Number(req.params.id), codigo: String(req.body.codigo || '').trim().toUpperCase() });
        res.status(201).json({ success: true, ...resultado });
    }
    catch (error) { responderError(res, error); }
};

exports.listarCodigos = async (req, res) => {
    try {
        res.json({ success: true, ...(await descuentosService.listarCodigosAdministracion(req.params.id, req.query)) });
    } catch (error) { responderError(res, error); }
};

exports.generarLoteCodigos = async (req, res) => {
    try {
        const resultado = await descuentosService.generarLoteCodigos(req.params.id, req.body, req.user);
        await registrarAdministracion(req, 'CODIGOS_DESCUENTO_LOTE',
            `Generó ${resultado.creados} código(s) de descuento en lote.`,
            'fg_descuento', req.params.id, resultado);
        res.status(201).json({ success: true, ...resultado });
    } catch (error) { responderError(res, error); }
};

exports.importarCodigos = async (req, res) => {
    try {
        const resultado = await descuentosService.importarCodigos(req.params.id, req.body, req.user);
        if (!req.body.validarSolo) {
            await registrarAdministracion(req, 'CODIGOS_DESCUENTO_IMPORTADOS',
                `Importó ${resultado.creados} código(s) de descuento.`,
                'fg_descuento', req.params.id, resultado);
        }
        res.status(req.body.validarSolo ? 200 : 201).json({ success: true, ...resultado });
    } catch (error) { responderError(res, error); }
};

exports.actualizarCodigo = async (req, res) => {
    try {
        const resultado = await descuentosService.actualizarCodigoCliente(req.params.id, req.body, req.user);
        await registrarAdministracion(req, 'CODIGO_DESCUENTO_ACTUALIZADO',
            `Actualizó el código de descuento ${String(req.body.codigo || '').trim().toUpperCase()}.`,
            'fg_descuentocliente', req.params.id,
            { codigo: String(req.body.codigo || '').trim().toUpperCase() });
        res.json(resultado);
    }
    catch (error) { responderError(res, error); }
};

exports.cambiarEstadoCodigo = async (req, res) => {
    try {
        const resultado = await descuentosService.cambiarEstadoCodigo(req.params.id, req.body.activo, req.user);
        await registrarAdministracion(req, 'CODIGO_DESCUENTO_ESTADO',
            `${req.body.activo ? 'Activó' : 'Desactivó'} un código de descuento.`,
            'fg_descuentocliente', req.params.id, { activo: Boolean(req.body.activo) });
        res.json(resultado);
    }
    catch (error) { responderError(res, error); }
};

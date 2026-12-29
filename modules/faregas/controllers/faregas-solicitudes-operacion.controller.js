const solicitudesService = require('../services/faregas-solicitudes-operacion.service');
const auditoriaService = require('../services/faregas-auditoria.service');
const { MENSAJES } = require('../services/faregas-solicitudes-operacion.mensajes');

const responderError = (res, error) => {
    if (error?.code === '42P01' || error?.code === '42703') {
        return res.status(503).json({
            ok: false,
            codigo: 'FAREGAS_SOLICITUDES_NO_DISPONIBLES',
            message: 'El módulo de solicitudes todavía no está habilitado en este ambiente.'
        });
    }
    const status = error.statusCode || 500;
    if (status >= 500) console.error('[FAREGAS SOLICITUDES OPERACION]', error);
    return res.status(status).json({
        ok: false,
        codigo: error.code || 'ERROR_INTERNO',
        message: MENSAJES[error.code] || 'No se pudo procesar la solicitud.',
        detalles: error.detalles
    });
};

const auditar = async (req, evento, solicitud, mensaje) => {
    await auditoriaService.registrarEvento(auditoriaService.contextoRequest(req, {
        categoria: 'SOLICITUD_ADMINISTRATIVA',
        evento,
        entidad: 'fg_solicitud_operacion',
        entidad_id: solicitud?.id || null,
        certificado_id: solicitud?.certificadoId || Number(req.body?.certificadoId) || null,
        planta_key: solicitud?.plantaKey || null,
        numero_certificado: solicitud?.numeroCertificado || null,
        mensaje,
        paso: 'ADMINISTRACION_DOCUMENTOS',
        datos: solicitud ? {
            tipoOperacion: solicitud.tipoOperacion,
            estado: solicitud.estado,
            version: solicitud.version
        } : null
    }));
};

exports.contextoCertificado = async (req, res) => {
    try {
        const data = await solicitudesService.contextoCertificado(req.params.certificadoId, req.user, {
            tipoOperacion: req.query.tipoOperacion
        });
        return res.json({ ok: true, data });
    } catch (error) { return responderError(res, error); }
};

exports.crear = async (req, res) => {
    try {
        const tipo = String(req.body?.tipoOperacion || '').trim().toUpperCase();
        const resultado = tipo === 'ANULAR_CERTIFICADO'
            ? await solicitudesService.crearRegularizacionCertificado(req.body || {}, req.user)
            : tipo === 'EMITIR_NOTA_CREDITO' ? await solicitudesService.crearAutorizacionNotaCredito(req.body || {}, req.user)
            : await solicitudesService.crearAnulacionTotal(req.body || {}, req.user);
        await auditar(req, resultado.creada ? 'SOLICITUD_CREADA' : 'SOLICITUD_IDEMPOTENTE', resultado.solicitud,
            resultado.creada ? 'Se registró una solicitud administrativa.' : 'Se recuperó una solicitud ya registrada.');
        return res.status(resultado.creada ? 201 : 200).json({ ok: true, data: resultado.solicitud, creada: resultado.creada });
    } catch (error) { return responderError(res, error); }
};

exports.listar = async (req, res) => {
    try {
        const data = await solicitudesService.listar(req.query || {}, req.user);
        return res.json({ ok: true, ...data });
    } catch (error) { return responderError(res, error); }
};

exports.obtener = async (req, res) => {
    try {
        const data = await solicitudesService.obtenerDetalle(req.params.id, req.user);
        return res.json({ ok: true, data });
    } catch (error) { return responderError(res, error); }
};

exports.aprobar = async (req, res) => {
    try {
        const resultado = await solicitudesService.aprobarYCoordinarEjecucion(
            req.params.id,
            req.body || {},
            req.user
        );
        await auditar(
            req,
            'SOLICITUD_APROBADA',
            resultado.solicitud,
            resultado.ejecucionAutomatica?.iniciada
                ? 'Se aprobó la solicitud y se inició su ejecución automática controlada.'
                : `Se aprobó la solicitud; ejecución pendiente: ${resultado.ejecucionAutomatica?.codigo || 'NO_INICIADA'}.`
        );
        return res.json({
            ok: true,
            data: resultado.solicitud,
            ejecucionAutomatica: resultado.ejecucionAutomatica
        });
    } catch (error) { return responderError(res, error); }
};

exports.rechazar = async (req, res) => {
    try {
        const data = await solicitudesService.rechazar(req.params.id, req.body || {}, req.user);
        await auditar(req, 'SOLICITUD_RECHAZADA', data, 'Se rechazó una solicitud administrativa.');
        return res.json({ ok: true, data });
    } catch (error) { return responderError(res, error); }
};

exports.cancelar = async (req, res) => {
    try {
        const data = await solicitudesService.cancelar(req.params.id, req.body || {}, req.user);
        await auditar(req, 'SOLICITUD_CANCELADA', data, 'Se canceló una solicitud administrativa pendiente.');
        return res.json({ ok: true, data });
    } catch (error) { return responderError(res, error); }
};

exports.historial = async (req, res) => {
    try {
        const data = await solicitudesService.historial(req.params.id, req.user);
        return res.json({ ok: true, data });
    } catch (error) { return responderError(res, error); }
};

exports.ejecutarAnulacionCertificado = async (req, res) => {
    try {
        const resultado = await solicitudesService.ejecutarAnulacionCertificado(req.params.id, req.body || {}, req.user);
        await auditar(req, 'CERTIFICADO_ANULADO_TECNICAMENTE', resultado.solicitud,
            resultado.yaCompletada
                ? 'Se consultó una anulación técnica ya ejecutada.'
                : 'Se ejecutó la anulación técnica del certificado emitido.');
        return res.json({ ok: true, data: resultado.solicitud, certificado: resultado.certificado });
    } catch (error) { return responderError(res, error); }
};

/** Única ejecución parcial expuesta: invalidar un certificado cuya nota de crédito total no lo dejó sin efecto. */
exports.ejecutarInvalidacionCertificado = async (req, res) => {
    try {
        const resultado = await solicitudesService.ejecutarInvalidacionCertificado(req.params.id, req.body || {}, req.user);
        await auditar(req, 'CERTIFICADO_ANULADO_TECNICAMENTE', resultado.solicitud,
            resultado.yaCompletada
                ? 'Se consultó una invalidación de certificado ya ejecutada.'
                : 'Se invalidó el certificado por el procedimiento administrativo de regularización.');
        return res.json({ ok: true, data: resultado.solicitud, certificado: resultado.certificado });
    } catch (error) { return responderError(res, error); }
};

exports.ejecutarRectificacionCertificado = async (req, res) => {
    try {
        const resultado = await solicitudesService.ejecutarRectificacionCertificado(req.params.id, req.body || {}, req.user);
        await auditar(req, resultado.oficialAplicado ? 'CERTIFICADO_RECTIFICADO_OFICIALMENTE' : 'VERSION_RECTIFICACION_PREPARADA',
            resultado.solicitud,
            resultado.oficialAplicado
                ? 'Se aplicó oficialmente la rectificación técnica del certificado emitido.'
                : 'Se preparó la versión técnica de rectificación (pendiente de confirmación normativa).');
        return res.json({
            ok: true,
            data: resultado.solicitud,
            certificado: resultado.certificado,
            version: resultado.version,
            oficialAplicado: resultado.oficialAplicado,
            requiereIntervencion: resultado.requiereIntervencion
        });
    } catch (error) { return responderError(res, error); }
};

exports.crearAnulacionVenta = async (req, res) => {
    try {
        const resultado = await solicitudesService.crearAnulacionVenta(req.params.operacionId, req.body || {}, req.user);
        return res.status(resultado.creada ? 201 : 200).json({ ok: true, data: resultado.solicitud });
    } catch (error) { return responderError(res, error); }
};

exports.ejecutarAnulacionVenta = async (req, res) => {
    try {
        const data = await solicitudesService.ejecutarAnulacionVenta(req.params.id, req.body || {}, req.user);
        return res.json({ ok: true, data });
    } catch (error) { return responderError(res, error); }
};

exports.ejecutarAnulacionTotal = async (req, res) => {
    try {
        const resultado = await solicitudesService.ejecutarAnulacionTotal(req.params.id, req.body || {}, req.user);
        await auditar(req, 'SOLICITUD_ANULACION_TOTAL_EJECUTADA', resultado.solicitud,
            resultado.yaCompletada
                ? 'Se consultó una anulación total ya ejecutada.'
                : (resultado.solicitud?.autorizacionAutoejecucion
                    ? 'Se ejecutó la autoejecución excepcional autorizada de la anulación total.'
                    : (resultado.completada
                        ? 'Se ejecutó la anulación total de certificado y comprobante.'
                        : resultado.requiereIntervencion
                            ? 'La ejecución fiscal terminó y existe una acción técnica manual pendiente.'
                            : 'La baja fiscal quedó pendiente de confirmación del proveedor.')));
        return res.json({
            ok: true,
            data: resultado.solicitud,
            resultadoFiscal: resultado.resultadoFiscal,
            resultadoTecnico: resultado.resultadoTecnico,
            completada: resultado.completada,
            requiereIntervencion: resultado.requiereIntervencion,
            yaCompletada: resultado.yaCompletada || false
        });
    } catch (error) { return responderError(res, error); }
};

exports.aprobarYEjecutarAnulacionTotal = async (req, res) => {
    try {
        const resultado = await solicitudesService.aprobarYEjecutarAnulacionTotal(
            req.params.id,
            req.body || {},
            req.user
        );

        // Registrar evento de aprobación (siempre ocurre si no hay excepción)
        await auditar(req, 'SOLICITUD_APROBADA', resultado.solicitud,
            'Se aprobó la solicitud mediante la acción unificada aprobar-y-ejecutar.');

        // Registrar evento de ejecución solo si se inició
        if (resultado.ejecucionIniciada) {
            await auditar(req, 'SOLICITUD_ANULACION_TOTAL_EJECUTADA', resultado.solicitud,
                resultado.completada
                    ? 'Anulación total completada mediante acción unificada.'
                    : resultado.requiereIntervencion
                        ? 'Anulación total ejecutada; requiere intervención para completar el procedimiento fiscal.'
                        : 'Baja fiscal enviada; queda pendiente de confirmación del proveedor.');
        } else if (resultado.ejecucionFallida) {
            await auditar(req, 'SOLICITUD_ANULACION_TOTAL_ERROR', resultado.solicitud,
                `Aprobación registrada. La ejecución no pudo completarse: ${resultado.codigoError || 'ERROR'}.`);
        }

        return res.json({
            ok: true,
            data: resultado.solicitud,
            aprobada: resultado.aprobada,
            ejecucionIniciada: resultado.ejecucionIniciada,
            ejecucionFallida: resultado.ejecucionFallida || false,
            codigoError: resultado.codigoError || null,
            mensajeError: resultado.mensajeError || null,
            resultadoFiscal: resultado.resultadoFiscal || null,
            resultadoTecnico: resultado.resultadoTecnico || null,
            completada: resultado.completada || false,
            requiereIntervencion: resultado.requiereIntervencion || false,
            yaCompletada: resultado.yaCompletada || false
        });
    } catch (error) { return responderError(res, error); }
};

exports._private = { responderError };

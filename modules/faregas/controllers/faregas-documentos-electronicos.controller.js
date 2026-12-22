const documentosService = require('../services/faregas-documentos-electronicos.service');
const descargaNubefactService = require('../services/faregas-descarga-nubefact.service');
const auditoriaService = require('../services/faregas-auditoria.service');
const autorizacionFiscalService = require('../services/faregas-autorizacion-fiscal.service');
const {
    normalizarMotivoNotaCredito,
    requiereSolicitudNotaCredito,
    esMotivoCorreccionDescripcion,
    esMotivoImplementado
} = require('../services/faregas-notas-credito.constants');
const { nombreComprobante, prepararDescarga } = require('../services/faregas-nombre-archivo.service');

const { MENSAJES: mensajes } = require('../services/faregas-documentos-electronicos.mensajes');

const responderError = (res, error) => {
    const status = error.statusCode || 500;
    if (status >= 500) console.error('[FAREGAS DOCUMENTOS ELECTRONICOS]', error);
    return res.status(status).json({
        ok: false,
        codigo: error.code || error.message || 'ERROR_INTERNO',
        message: mensajes[error.code || error.message] || 'Error interno del servidor.',
        detalles: error.detalles || undefined
    });
};

const auditar = async (req, evento, entidad, entidadId, mensaje, datos = {}) => {
    await auditoriaService.registrarEventoCertificado(auditoriaService.contextoRequest(req, {
        certificado_id: Number(req.params.id),
        categoria: 'FACTURACION',
        evento,
        entidad,
        entidad_id: entidadId || null,
        mensaje,
        paso: 'FACTURACION',
        datos
    }));
};

exports.listar = async (req, res) => {
    try {
        const data = await documentosService.listarDocumentos(Number(req.params.id), req.user);
        return res.json({ ok: true, data });
    } catch (error) { return responderError(res, error); }
};

exports.obtenerContextoNotaCredito = async (req, res) => {
    try {
        const data = await documentosService.obtenerContextoNotaCredito(Number(req.params.id), req.user);
        return res.json({ ok: true, data });
    } catch (error) { return responderError(res, error); }
};

exports.consultarComprobante = async (req, res) => {
    try {
        const data = await documentosService.consultarFacturacion(Number(req.params.id), req.user);
        await auditar(req, 'COMPROBANTE_CONSULTADO', 'fg_facturacion', null,
            'Se consultó el estado del comprobante en Nubefact/SUNAT.', { estado: data.estado });
        return res.json({ ok: true, data });
    } catch (error) { return responderError(res, error); }
};

exports.emitirNota = async (req, res) => {
    try {
        const tipo = String(req.body?.tipo || '').toUpperCase();
        const motivoEntrada = req.body?.motivoCodigo || req.body?.motivo_codigo;
        const motivoCodigo = tipo === 'CREDITO'
            ? normalizarMotivoNotaCredito(motivoEntrada)
            : String(motivoEntrada || '').trim();
        if (tipo === 'CREDITO' && !motivoCodigo) {
            return res.status(400).json({
                ok: false,
                codigo: 'MOTIVO_NOTA_CREDITO_NO_PERMITIDO_O_INVALIDO',
                message: mensajes.MOTIVO_NOTA_CREDITO_NO_PERMITIDO_O_INVALIDO
            });
        }

        if (tipo === 'CREDITO' && !esMotivoImplementado(motivoCodigo)) {
            return res.status(400).json({
                ok: false,
                codigo: 'MOTIVO_NOTA_CREDITO_NO_IMPLEMENTADO',
                message: `El motivo ${motivoCodigo} está pendiente de implementación fiscal.`
            });
        }

        if (tipo === 'CREDITO' && requiereSolicitudNotaCredito(motivoCodigo)) {
            if (!req.body?.solicitudId) {
                return res.status(403).json({
                    ok: false,
                    codigo: 'NOTA_CREDITO_ANULACION_REQUIERE_SOLICITUD',
                    message: 'Los motivos 01 y 02 requieren una solicitud administrativa previa aprobada.'
                });
            }
        } else if (tipo === 'CREDITO' && esMotivoCorreccionDescripcion(motivoCodigo)) {
            const sustento = String(req.body?.sustento || '').trim();
            const descripcion = String(req.body?.descripcionCorregida || req.body?.descripcion || sustento).trim();
            if (!sustento || descripcion.length < 5) {
                return res.status(400).json({
                    ok: false,
                    codigo: 'SUSTENTO_NOTA_INVALIDO',
                    message: 'Debe ingresar un sustento descriptivo válido para la emisión de la nota de crédito.'
                });
            }
        }

        const data = await documentosService.emitirNota(Number(req.params.id), tipo, req.body || {}, req.user);
        await auditar(req, `NOTA_${tipo}_EMITIDA`, tipo === 'CREDITO' ? 'fg_credito' : 'fg_debito', data.id,
            `Se procesó una nota de ${tipo === 'CREDITO' ? 'crédito' : 'débito'}.`, { estado: data.estado, comprobante: data.nroComprobante, motivoCodigo });
        return res.json({ ok: true, data });
    } catch (error) { return responderError(res, error); }
};

exports.reintentarNota = async (req, res) => {
    try {
        const tipo = String(req.params.tipo || '').toUpperCase();
        const notaId = Number(req.params.notaId);
        const data = await documentosService.reintentarNota(
            Number(req.params.id), tipo, notaId, req.user, req.body || {}
        );
        await auditar(req, `NOTA_${tipo}_REINTENTADA`, tipo === 'CREDITO' ? 'fg_credito' : 'fg_debito', data.id,
            'Se reintentó la emisión de una nota electrónica.', { estado: data.estado, comprobante: data.nroComprobante });
        return res.json({ ok: true, data });
    } catch (error) { return responderError(res, error); }
};

exports.consultarNota = async (req, res) => {
    try {
        const tipo = String(req.params.tipo || '').toUpperCase();
        const notaId = Number(req.params.notaId);
        const data = await documentosService.consultarNota(Number(req.params.id), tipo, notaId, req.user);
        await auditar(req, `NOTA_${tipo}_CONSULTADA`, tipo === 'CREDITO' ? 'fg_credito' : 'fg_debito', data.id,
            'Se consultó el estado de una nota electrónica sin reenviarla.', {
                estado: data.estado,
                comprobante: data.nroComprobante
            });
        return res.json({ ok: true, data });
    } catch (error) { return responderError(res, error); }
};

exports.descargarPdfNotaCredito = async (req, res) => {
    try {
        const certificadoId = Number(req.params.id);
        const notaId = Number(req.params.notaId);
        const nota = await documentosService.obtenerNotaCreditoParaDescarga(
            certificadoId,
            notaId,
            req.user
        );
        const pdf = await descargaNubefactService.descargarPdfNubefact(nota.enlace_pdf);
        res.setHeader('Content-Type', 'application/pdf');
        prepararDescarga(res, nombreComprobante({ ...nota, tipo: 'CREDITO' }), { enLinea: true });
        res.setHeader('Cache-Control', 'private, no-store');
        return res.send(pdf);
    } catch (error) { return responderError(res, error); }
};

exports.descargarDocumentoElectronico = async (req, res) => {
    try {
        const { origen, documentoId, formato } = req.params;
        const documento = await documentosService.obtenerDocumentoParaDescarga(origen, documentoId, formato, req.user);
        const archivo = await descargaNubefactService.descargarArchivoNubefact(documento.enlace, formato);
        res.setHeader('Content-Type', archivo.mime);
        res.setHeader('Cache-Control', 'private, no-store');
        prepararDescarga(res, nombreComprobante(documento, {
            extension: archivo.extension, detalle: formato === 'cdr' ? 'CDR' : ''
        }));
        return res.send(archivo.contenido);
    } catch (error) { return responderError(res, error); }
};

exports.generarAnulacion = async (req, res) => {
    try {
        if (!req.body?.solicitudId) {
            return res.status(403).json({
                ok: false,
                codigo: 'FAREGAS_SOLICITUD_FISCAL_REQUERIDA',
                message: 'La anulación de comprobante requiere una solicitud administrativa previa aprobada por Sistemas.'
            });
        }
        await autorizacionFiscalService.validarSolicitudAprobada({
            solicitudId: req.body?.solicitudId,
            certificadoId: Number(req.params.id),
            operacion: 'ANULACION_COMPROBANTE',
            userContext: req.user
        });
        const data = await documentosService.generarAnulacion(Number(req.params.id), req.body || {}, req.user);
        await auditar(req, 'DOCUMENTO_ANULACION_ENVIADA', 'fg_documento_anulacion', data.id,
            'Se envió una solicitud de anulación a Nubefact/SUNAT.', {
                estado: data.estado,
                tipoDocumento: String(req.body?.tipoDocumento || '').toUpperCase(),
                motivo: String(req.body?.motivo || '').trim()
            });
        return res.json({ ok: true, data });
    } catch (error) { return responderError(res, error); }
};

exports.consultarAnulacion = async (req, res) => {
    try {
        const data = await documentosService.consultarAnulacion(Number(req.params.id), Number(req.params.anulacionId), req.user);
        await auditar(req, 'DOCUMENTO_ANULACION_CONSULTADA', 'fg_documento_anulacion', Number(req.params.anulacionId),
            'Se consultó el estado de una anulación.', { estado: data.estado });
        return res.json({ ok: true, data });
    } catch (error) { return responderError(res, error); }
};

const auditarOperacion = async (req, evento, entidadId, mensaje, datos = {}) => {
    await auditoriaService.registrarEvento(auditoriaService.contextoRequest(req, {
        categoria: 'FACTURACION',
        evento,
        entidad: 'fg_operacion_comercial',
        entidad_id: Number(req.params.operacionId),
        mensaje,
        paso: 'VENTA_CHIPS',
        datos: { documentoAnulacionId: entidadId || null, ...datos }
    }));
};

exports.generarAnulacionOperacion = async (req, res) => {
    try {
        autorizacionFiscalService.exigirSolicitudAdministrativaDisponible();
        const data = await documentosService.generarAnulacionOperacion(
            Number(req.params.operacionId), req.body || {}, req.user
        );
        await auditarOperacion(req, 'DOCUMENTO_ANULACION_ENVIADA', data.id,
            'Se envió una solicitud de anulación del comprobante de venta de chips.', {
                estado: data.estado,
                tipoDocumento: String(req.body?.tipoDocumento || '').toUpperCase(),
                motivo: String(req.body?.motivo || '').trim()
            });
        return res.json({ ok: true, data });
    } catch (error) { return responderError(res, error); }
};

exports.consultarAnulacionOperacion = async (req, res) => {
    try {
        const data = await documentosService.consultarAnulacionOperacion(
            Number(req.params.operacionId), Number(req.params.anulacionId), req.user
        );
        await auditarOperacion(req, 'DOCUMENTO_ANULACION_CONSULTADA', Number(req.params.anulacionId),
            'Se consultó la anulación del comprobante de venta de chips.', { estado: data.estado });
        return res.json({ ok: true, data });
    } catch (error) { return responderError(res, error); }
};

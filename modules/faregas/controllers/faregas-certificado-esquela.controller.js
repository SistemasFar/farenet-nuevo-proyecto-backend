const service = require('../services/faregas-certificado-esquela.service');
const auditoriaService = require('../services/faregas-auditoria.service');

const responder = (res, error) => {
    const status = error.statusCode || (error.code === '23505' ? 409 : null);
    if (!status) {
        console.error('[FAREGAS_ESQUELA_ERROR]', error.message);
        return res.status(500).json({ success: false, code: 'ESQUELA_ERROR', message: 'No se pudo completar la certificación por esquela.' });
    }
    return res.status(status).json({
        success: false,
        code: error.code || error.message,
        message: service.MENSAJES[error.code] || error.message,
        detalles: error.detalles
    });
};

const auditar = async (req, evento, datos, extra = {}) => {
    try {
        await auditoriaService.registrarEvento({
            ...auditoriaService.contextoRequest(req),
            categoria: 'CERTIFICADO',
            modulo: 'CERTIFICACION_ESQUELA',
            evento,
            entidad: 'fg_certificado_esquela',
            datos,
            ...extra
        });
    } catch (error) {
        // La operación ya quedó confirmada; un fallo de auditoría no la revierte.
        console.error('[FAREGAS_ESQUELA_AUDITORIA]', error.message);
    }
};

exports.buscar = async (req, res) => {
    try {
        res.json({ success: true, ...await service.buscar(req.query || {}, req.user) });
    } catch (error) { responder(res, error); }
};

exports.crear = async (req, res) => {
    try {
        const resultado = await service.crear(req.body || {}, req.user);
        await auditar(req, 'ESQUELA_REGISTRADA', {
            certificadoId: resultado.certificadoId, esquelaId: resultado.esquelaId,
            origenCertificadoId: resultado.origen.certificadoId, comprobante: resultado.comprobante?.nroComprobante
        }, { certificado_id: resultado.certificadoId, placa: resultado.origen.placa, entidad_id: String(resultado.esquelaId) });
        res.status(201).json({ success: true, ...resultado });
    } catch (error) { responder(res, error); }
};

exports.resumen = async (req, res) => {
    try {
        const certificados = require('../services/faregas-certificados.service');
        // Reutiliza la validación de sede del borrador antes de mostrar la relación.
        await certificados.obtenerBorradorCompleto(req.params.id, req.user);
        res.json({ success: true, esquela: await service.resumenPorCertificado(req.params.id) });
    } catch (error) {
        if (error.message === 'CERTIFICADO_NOT_FOUND') return res.status(404).json({ success: false, message: 'Certificado no encontrado.' });
        if (error.message === 'PLANTA_NO_AUTORIZADA') return res.status(403).json({ success: false, message: 'No tiene acceso a la sede del certificado.' });
        responder(res, error);
    }
};

exports.subirDocumento = async (req, res) => {
    try {
        const documento = await service.subirDocumento(req.params.id, req.file, req.user);
        await auditar(req, 'ESQUELA_DOCUMENTO_ADJUNTADO', { certificadoId: Number(req.params.id), documentoId: documento.id,
            sha256: documento.sha256, nombre: documento.nombre }, { certificado_id: Number(req.params.id) });
        res.status(201).json({ success: true, documento });
    } catch (error) { responder(res, error); }
};

const entregarArchivo = (res, documento) => {
        const nombre = documento.nombre.replace(/[^\w.\- ]/g, '_');
        res.setHeader('Content-Type', documento.mime);
        res.setHeader('Content-Disposition', `attachment; filename="${nombre}"; filename*=UTF-8''${encodeURIComponent(documento.nombre)}`);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        res.setHeader('Cache-Control', 'private, no-store');
        if (documento.sha256) res.setHeader('X-Documento-Sha256', documento.sha256);
        return res.send(documento.contenido);
};

exports.descargarDocumento = async (req, res) => {
    try {
        return entregarArchivo(res, await service.descargarDocumento(req.params.documentoId, req.user));
    } catch (error) { responder(res, error); }
};

exports.descargarAsociado = async (req, res) => {
    try {
        const archivo = await service.descargarAsociado(req.params.id, req.params.tipo, req.user);
        await auditar(req, 'ESQUELA_DOCUMENTO_DESCARGADO', { tipo: req.params.tipo }, { certificado_id: Number(req.params.id) });
        return entregarArchivo(res, archivo);
    } catch (error) { responder(res, error); }
};

exports.emitir = async (req, res) => {
    try {
        const resultado = await service.emitir(req.params.id, req.user);
        await auditar(req, 'ESQUELA_CERTIFICADO_EMITIDO', resultado.esquela, {
            certificado_id: Number(req.params.id), numero_certificado: resultado.numero_certificado
        });
        res.json({ success: true, ...resultado });
    } catch (error) {
        if (error.message === 'NO_VALIDO_PARA_EMISION') {
            // Se informan las validaciones técnicas reales (sección, campo y
            // motivo) para que el usuario pueda ir directamente al dato.
            const errores = (error.detalles?.errores || []).map((e) => ({
                seccion: e.seccion, campo: e.campo, codigo: e.codigo, mensaje: e.mensaje
            }));
            const detalle = errores.map((e) => e.mensaje).filter(Boolean).join(' · ');
            return res.status(422).json({ success: false, code: 'NO_VALIDO_PARA_EMISION',
                message: detalle
                    ? `La nueva inspección no cumple las validaciones técnicas: ${detalle}`
                    : 'La nueva inspección no cumple las validaciones técnicas. Corrija los datos o registre el resultado desaprobado.',
                detalles: { errores } });
        }
        if (['CERTIFICADO_NOT_FOUND', 'PLANTA_NO_AUTORIZADA', 'ESTADO_INVALIDO'].includes(error.message)) {
            return res.status(error.message === 'CERTIFICADO_NOT_FOUND' ? 404 : error.message === 'PLANTA_NO_AUTORIZADA' ? 403 : 409)
                .json({ success: false, code: error.message, message: error.message });
        }
        if (error.code === 'BORRADOR_VENCIDO') return res.status(409).json({ success: false, code: error.code, message: error.message });
        if (error.esCorrelativo) return require('./faregas-certificados-correlativos.controller').responderErrorCorrelativo(res, error);
        if (error.code === 'SEDE_SIN_CORRELATIVOS' || error.message === 'SEDE_SIN_CORRELATIVOS') {
            return res.status(409).json({ success: false, code: 'SEDE_SIN_CORRELATIVOS',
                message: error.detalles?.mensaje || require('../services/faregas-correlativos-sede.service').MENSAJES.SEDE_SIN_CORRELATIVOS });
        }
        if (error.statusCode && !service.MENSAJES[error.code]) {
            // Errores de correlativos y DEMO: se informa la causa real, sin simular la emisión.
            return res.status(error.statusCode).json({ success: false, code: error.code, message: error.message, detalles: error.detalles });
        }
        responder(res, error);
    }
};

exports.desaprobar = async (req, res) => {
    try {
        const resultado = await service.desaprobar(req.params.id, req.body || {}, req.user);
        await auditar(req, 'ESQUELA_REINSPECCION_DESAPROBADA', { ...resultado, observacion: req.body?.observacion },
            { certificado_id: Number(req.params.id) });
        res.json({ success: true, ...resultado });
    } catch (error) { responder(res, error); }
};

exports.historial = async (req, res) => {
    try {
        res.json({ success: true, ...await service.historial(req.params.id, req.user) });
    } catch (error) { responder(res, error); }
};

/** Bloquea cobros, facturación y contingencia en un certificado de esquela, también por URL directa. */
exports.bloquearCobro = async (req, res, next) => {
    try {
        if (!/^[1-9][0-9]{0,15}$/.test(String(req.params.id || ''))) return next();
        if (await service.esCertificadoEsquela(require('../../../config/database'), req.params.id)) {
            return res.status(409).json({ success: false, code: 'ESQUELA_SIN_COBRO', message: service.MENSAJES.ESQUELA_SIN_COBRO });
        }
        return next();
    } catch (error) { return next(error); }
};

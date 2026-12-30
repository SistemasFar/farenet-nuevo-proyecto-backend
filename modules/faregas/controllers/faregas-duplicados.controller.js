const duplicadosService = require('../services/faregas-duplicados.service');
const certificadoPdfService = require('../services/faregas-certificado-pdf.service');
const descargaNubefactService = require('../services/faregas-descarga-nubefact.service');
const kardexService = require('../services/faregas-correlativos-kardex.service');
const comprobanteImpresoService = require('../services/faregas-comprobante-impreso.service');
const { nombreComprobante, prepararDescarga } = require('../services/faregas-nombre-archivo.service');

const MENSAJES = {
    PLACA_INVALIDA: 'Ingrese una placa válida.',
    FECHA_HISTORIAL_INVALIDA: 'Ingrese fechas válidas para consultar el historial.',
    RANGO_FECHAS_INVALIDO: 'La fecha Desde no puede ser posterior a la fecha Hasta.',
    TIPO_CERTIFICADO_INVALIDO: 'El tipo de certificado seleccionado no es válido.',
    CERTIFICADO_NOT_FOUND: 'El certificado no existe.',
    CERTIFICADO_NO_ES_ULTIMO: 'Sólo puede solicitarse el duplicado del último certificado emitido de ese tipo.',
    CERTIFICADO_NO_DUPLICABLE: 'El certificado está anulado o superó un año desde su emisión.',
    CERTIFICADO_NO_DISPONIBLE_PARA_DUPLICADO: 'El certificado tiene una anulación activa o confirmada y no está disponible para duplicado.',
    CERTIFICADO_SIN_CONTENIDO: 'No se encontró la representación original del certificado.',
    DUPLICADO_NOT_FOUND: 'La solicitud de duplicado no existe.',
    DUPLICADO_ANULADO: 'La solicitud de duplicado está anulada.',
    DUPLICADO_NO_DISPONIBLE: 'El duplicado estará disponible después de emitir correctamente el comprobante.',
    COMPROBANTE_NO_DISPONIBLE: 'El comprobante del duplicado aún no está disponible.',
    PDF_NUBEFACT_NO_DISPONIBLE: 'El PDF oficial de NubeFact aún no está disponible.',
    DUPLICADO_CREDITO_CON_COBROS: 'El duplicado ya tiene cobros de caja. Usa contado o solicita la regularización de los cobros antes de emitir a crédito.',
    DUPLICADO_CUOTAS_TOTAL_INVALIDO: 'La suma de las cuotas debe ser S/ 50.00, el precio del duplicado.',
    DUPLICADO_CONDICION_NO_EDITABLE: 'El comprobante ya fue enviado a facturación. Conserva la condición de pago registrada para reintentar.',
    CREDITO_CON_PAGOS_EXISTENTES: 'La orden ya tiene cobros registrados. El crédito del duplicado requiere financiar el total.',
    PRECIO_DUPLICADO_INVALIDO: 'El precio configurado del duplicado no es válido.',
    DATOS_FACTURACION_INVALIDOS: 'Revise los datos requeridos para el comprobante.',
    PAGO_INCOMPLETO: 'Debe registrar el pago completo de S/ 50.00.',
    DATOS_TARJETA_INCOMPLETOS: 'Complete la tarjeta y el número de operación.',
    MODALIDAD_TARJETA_REQUERIDA: 'Seleccione si la tarjeta es de débito o crédito.',
    DATOS_BANCO_INCOMPLETOS: 'Complete la operación y la fecha del depósito bancario.',
    CUENTA_BANCARIA_INVALIDA: 'Sólo puede usarse la cuenta bancaria autorizada de FAREGAS.',
    CUENTA_FAREGAS_NO_CONFIGURADA: 'Solicite a Sistemas configurar la cuenta bancaria autorizada de FAREGAS.',
    NUBEFACT_RECHAZADO: 'NubeFact rechazó el comprobante. La solicitud quedó guardada para revisión o reintento.',
    NUBEFACT_ERROR: 'No se pudo confirmar el comprobante con NubeFact. La solicitud quedó guardada para reintento.',
    PLANTA_NO_AUTORIZADA: 'No tiene acceso a la sede del certificado.',
    PLANTA_REQUERIDA: 'Seleccione una sede antes de continuar.'
};

const responderError = (res, error) => {
    const codigo = error.code || error.message || 'ERROR_INTERNO';
    const status = Number(error.statusCode) || 500;
    if (status >= 500) console.error('[FAREGAS DUPLICADOS]', error);
    const erroresFacturacion = Array.isArray(error.detalles)
        ? error.detalles
        : Array.isArray(error.detalles?.errores)
            ? error.detalles.errores
            : null;
    const detalleFacturacion = codigo === 'DATOS_FACTURACION_INVALIDOS' && erroresFacturacion
        ? erroresFacturacion.join(' ')
        : null;
    const motivoNubefact = ['NUBEFACT_RECHAZADO', 'NUBEFACT_ERROR'].includes(codigo)
        && typeof error.detalles?.motivo === 'string'
        ? error.detalles.motivo.trim()
        : null;
    return res.status(status).json({
        ok: false,
        codigo,
        message: detalleFacturacion || motivoNubefact || MENSAJES[codigo] || kardexService.MENSAJES[codigo] || error.message || 'No se pudo procesar el duplicado.',
        detalles: error.detalles || undefined
    });
};

exports.listarTipos = async (req, res) => {
    try {
        return res.json({ ok: true, data: await duplicadosService.listarTipos(req.user) });
    } catch (error) { return responderError(res, error); }
};

exports.buscar = async (req, res) => {
    try {
        const data = await duplicadosService.buscar({ placa: req.query.placa, tipo: req.query.tipo }, req.user);
        return res.json({ ok: true, data });
    } catch (error) { return responderError(res, error); }
};

exports.listarHistorial = async (req, res) => {
    try {
        const filtros = { desde: req.query.desde, hasta: req.query.hasta, pagina: req.query.pagina };
        return res.json({ ok: true, data: await duplicadosService.listarHistorial(filtros, req.user) });
    } catch (error) { return responderError(res, error); }
};

exports.crear = async (req, res) => {
    try {
        const data = await duplicadosService.crearSolicitud(Number(req.body.certificadoId), req.user);
        return res.status(201).json({ ok: true, data });
    } catch (error) { return responderError(res, error); }
};

exports.obtener = async (req, res) => {
    try {
        return res.json({ ok: true, data: await duplicadosService.obtener(req.params.id, req.user) });
    } catch (error) { return responderError(res, error); }
};

exports.procesar = async (req, res) => {
    try {
        const data = await duplicadosService.procesar(req.params.id, req.body, req.user);
        return res.json({ ok: true, data });
    } catch (error) { return responderError(res, error); }
};

exports.verVista = async (req, res) => {
    try {
        const data = await duplicadosService.obtenerVista(req.params.id, req.user);
        return res.json({ ok: true, data });
    } catch (error) { return responderError(res, error); }
};

exports.descargarPdf = async (req, res) => {
    let temporal = null;
    try {
        const documento = await duplicadosService.obtenerDocumento(req.params.id, req.user);
        temporal = await certificadoPdfService.generarPdfTemporal({
            html: documento.html,
            certificadoId: req.params.id,
            numeroCertificado: documento.numeroCertificado
        });
        res.setHeader('Content-Type', 'application/pdf');
        prepararDescarga(res, documento.filename);
        res.setHeader('Cache-Control', 'private, no-store');
        return res.sendFile(temporal.pdfPath, (error) => {
            temporal?.limpiar();
            if (error) console.error('[FAREGAS DUPLICADO PDF SEND]', error.message);
        });
    } catch (error) {
        temporal?.limpiar();
        return responderError(res, error);
    }
};

exports.descargarComprobante = async (req, res) => {
    try {
        const facturacion = await duplicadosService.obtenerFacturacionParaDescarga(req.params.id, req.user);
        if (!facturacion.enlacePdf) {
            const error = new Error('PDF_NUBEFACT_NO_DISPONIBLE');
            error.code = 'PDF_NUBEFACT_NO_DISPONIBLE';
            error.statusCode = 404;
            throw error;
        }
        const pdf = await descargaNubefactService.descargarPdfNubefact(facturacion.enlacePdf);
        res.setHeader('Content-Type', 'application/pdf');
        prepararDescarga(res, nombreComprobante(facturacion));
        res.setHeader('Cache-Control', 'private, no-store');
        return res.send(pdf);
    } catch (error) { return responderError(res, error); }
};

/** Representación comercial FAREGAS del comprobante del duplicado. El documento fiscal sigue siendo el de NubeFact. */
exports.descargarPdfComercial = async (req, res) => {
    try {
        const facturacion = await duplicadosService.obtenerFacturacionParaDescarga(req.params.id, req.user);
        const pdf = await comprobanteImpresoService.generarPdf(facturacion.id);
        res.setHeader('Content-Type', 'application/pdf');
        prepararDescarga(res, pdf.nombreDescarga, { enLinea: true });
        res.setHeader('Cache-Control', 'private, no-store');
        return res.sendFile(pdf.pdfPath);
    } catch (error) { return responderError(res, error); }
};

exports._private = { responderError };

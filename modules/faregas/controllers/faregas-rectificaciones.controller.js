const service = require('../services/faregas-rectificaciones.service');
const auditoriaService = require('../services/faregas-auditoria.service');
const kardexService = require('../services/faregas-correlativos-kardex.service');

const { esBloqueoImpresion } = require('../services/faregas-certificado-impresion.policy');

const MENSAJES = {
    CERTIFICADO_NO_ENCONTRADO: 'El certificado indicado no existe.',
    VERSION_NO_VIGENTE: 'Esta versión ya no es la vigente y no puede imprimirse. Use la versión vigente del certificado.',
    CERTIFICADO_ID_INVALIDO: 'El certificado indicado no es válido.',
    SOLICITUD_ID_INVALIDO: 'La solicitud indicada no es válida.',
    SOLICITUD_NO_ENCONTRADA: 'La solicitud no existe.',
    SOLICITUD_PERMISO_DENEGADO: 'No tiene autorización para realizar esta acción.',
    PLANTA_NO_AUTORIZADA: 'No tiene acceso a la sede de este certificado.',
    CERTIFICADO_NO_DISPONIBLE_PARA_RECTIFICACION: 'El certificado no está disponible para rectificación.',
    CERTIFICADO_NO_EMITIDO_O_NO_RECTIFICABLE: 'Solo se pueden rectificar certificados emitidos.',
    CERTIFICADO_ANULADO: 'El certificado está anulado y no puede rectificarse.',
    ANULACION_EN_CURSO: 'El certificado tiene una anulación en curso.',
    RECTIFICACION_EN_CURSO: 'El certificado ya tiene una rectificación activa.',
    DATOS_PROPUESTOS_REQUERIDOS: 'Ingrese los datos que desea rectificar.',
    DATOS_PROPUESTOS_DEMASIADO_GRANDES: 'Los datos propuestos superan el tamaño permitido.',
    DATO_PROPUESTO_PROHIBIDO: 'Los datos propuestos contienen un campo protegido.',
    CAMPO_NO_RECTIFICABLE: 'Uno de los campos propuestos no está permitido para rectificación.',
    SIN_CAMBIOS_PARA_RECTIFICAR: 'No se detectaron cambios respecto del certificado original.',
    COMPONENTES_INVALIDOS: 'La lista de componentes no es válida.',
    CAPACIDAD_GLP_INVALIDA: 'Ingrese una capacidad GLP numérica de hasta dos decimales o deje el campo vacío.',
    VERIFICACIONES_INVALIDAS: 'La lista de verificaciones no es válida.',
    DATOS_FORMATO_INVALIDOS: 'Los datos del formato no son válidos.',
    FECHA_INVALIDA: 'Una de las fechas indicadas no es válida.',
    IDEMPOTENCIA_INVALIDA: 'No se pudo validar la operación. Actualice la página e intente nuevamente.',
    IDEMPOTENCIA_CONFLICTIVA: 'La clave de control ya fue utilizada para otra operación.',
    SOLICITUD_NO_APROBADA: 'La solicitud debe encontrarse aprobada antes de ejecutarse.',
    SOLICITUD_TIPO_NO_RECTIFICACION: 'La solicitud no corresponde a una rectificación de certificado.',
    SOLICITUD_VERSION_DESACTUALIZADA: 'La solicitud fue modificada por otro usuario. Actualice la información.',
    CERTIFICADO_MODIFICADO_DESDE_SOLICITUD: 'El certificado cambió desde que se creó la solicitud. Debe revisarse nuevamente.',
    VERSION_BASE_INVALIDA: 'La versión base de la rectificación no es válida.',
    VERSION_RECTIFICACION_DESACTUALIZADA: 'El certificado fue rectificado por otro usuario. Recargue los datos antes de continuar.',
    VERSION_CERTIFICADO_NO_ENCONTRADA: 'La versión solicitada no existe.',
    PDF_VERSION_NO_DISPONIBLE: 'El PDF histórico de esta versión no está disponible.',
    TEXTO_DEMASIADO_LARGO: 'Uno de los textos supera la longitud permitida.',
    CAMPO_OBLIGATORIO: 'Complete los campos obligatorios.',
    USUARIO_NO_ENCONTRADO: 'La sesión ya no corresponde a un usuario válido.',
    USUARIO_INACTIVO: 'El usuario se encuentra inactivo.'
};

const diagnosticarError = (error) => {
    const mensaje = String(error?.message || '');
    const codigo = /^[A-Z0-9_]+$/.test(error?.code || '') ? error.code : null;
    const familia = /^(MOTOR_PDF_NO_DISPONIBLE|ERROR_GENERACION_PDF|CERTIFICADO_SIN_CONTENIDO)\b/.exec(mensaje)?.[1];
    // Retener la primera parte útil del mensaje sin adjuntar stderr de Chrome,
    // rutas del perfil del servicio, datos SQL, cabeceras ni objetos de error.
    const detalle = !error?.severity && (familia || (error?.operacionPdf && codigo))
        ? mensaje.split(/[\r\n]/, 1)[0].split(/\s+\(|,\s+(?:open|mkdir|copyfile|rename|stat)\b|\s+['"]|https?:\/\//i, 1)[0].slice(0, 220)
        : null;
    const stack = String(error?.stack || '').split(/\r?\n/).slice(1, 9)
        .map(linea => linea.match(/^\s*at (?:[\w.<>]+ )?\(?.*?([\w.-]+\.(?:js|cjs|mjs):\d+:\d+)\)?$/)?.[1])
        .filter(Boolean);
    return { codigo: codigo || familia || null, mensaje: detalle, stack };
};

const responderError = (res, error, req) => {
    if (req && ((error?.statusCode || 500) >= 500 || error?.operacionPdf)) {
        const correlacion = res.get('X-FAREGAS-Referencia');
        const diagnostico = diagnosticarError(error);
        console.error('[FAREGAS RECTIFICACION DIRECTA]', {
            referencia: /^[a-f0-9-]{36}$/i.test(correlacion || '') ? correlacion : null,
            etapa: error?.etapaRectificacion || null,
            ...diagnostico,
            operacionPdf: error?.operacionPdf || null,
            tipoPdf: error?.tipoPdf || null,
            restriccion: /^[a-z0-9_]+$/.test(error?.constraint || '') ? error.constraint : null,
            commitIncierto: error?.commitIncierto === true
        });
        if (error?.commitIncierto) {
            return res.status(503).json({
                ok: false,
                codigo: 'RECTIFICACION_ESTADO_POR_CONFIRMAR',
                message: 'Se interrumpió la confirmación. Consulte el historial antes de volver a intentar la rectificación.'
            });
        }
        if (error?.etapaRectificacion === 'pdf') {
            const mensaje = ['preparar_destino', 'persistir'].includes(error.operacionPdf)
                ? 'No se pudo guardar el PDF en el directorio de rectificaciones. Los datos no se guardaron. Pida a Sistemas que revise los permisos y el espacio disponible.'
                : 'No se pudo generar el PDF de la rectificación. Los datos no se guardaron. Pida a Sistemas que revise el motor PDF.';
            return res.status(503).json({
                ok: false,
                codigo: 'RECTIFICACION_PDF_NO_GENERADO',
                message: mensaje
            });
        }
    }
    if (error?.code === '42P01' || error?.code === '42703') {
        return res.status(503).json({
            ok: false,
            codigo: 'FAREGAS_RECTIFICACIONES_NO_DISPONIBLES',
            message: 'El módulo de rectificaciones todavía no está habilitado en este ambiente.'
        });
    }
    const status = error?.statusCode || 500;
    if (status >= 500 && !req) console.error('[FAREGAS RECTIFICACIONES]', error);
    return res.status(status).json({
        ok: false,
        codigo: error?.code || 'ERROR_INTERNO',
        message: MENSAJES[error?.code] || kardexService.MENSAJES[error?.code] || (esBloqueoImpresion(error) && error.message)
            || 'No se pudo procesar la rectificación.',
        detalles: error?.detalles
    });
};

const auditar = async (req, evento, detalle) => {
    try {
        await auditoriaService.registrarEventoCertificado(auditoriaService.contextoRequest(req, {
            certificado_id: Number(detalle?.certificadoId || req.params?.id),
            evento,
            mensaje: detalle?.mensaje || null,
            datos: detalle?.datos || null
        }));
    } catch (error) {
        console.error('[FAREGAS RECTIFICACION AUDITORIA]', error.message);
    }
};

exports.contexto = async (req, res) => {
    try {
        const data = await service.obtenerContextoRectificacion(req.params.id, req.user);
        return res.json({ ok: true, data });
    } catch (error) {
        return responderError(res, error);
    }
};

exports.historial = async (req, res) => {
    try {
        const data = await service.obtenerHistorialRectificacion(req.params.id, req.user);
        return res.json({ ok: true, data });
    } catch (error) {
        return responderError(res, error);
    }
};

exports.previsualizar = async (req, res) => {
    try {
        const data = await service.previsualizarRectificacion(
            req.params.id,
            req.body?.datosPropuestos,
            req.user
        );
        return res.json({ ok: true, data });
    } catch (error) {
        return responderError(res, error);
    }
};

exports.crear = async (req, res) => {
    try {
        const data = await service.crearSolicitudRectificacion(req.params.id, req.body, req.user);
        await auditar(req, 'RECTIFICACION_SOLICITADA', {
            certificadoId: req.params.id,
            mensaje: 'Se registró una solicitud de rectificación técnica.',
            datos: {
                solicitudId: data?.solicitud?.id || null,
                diferencias: data?.diferencias || [],
                creada: data?.creada === true
            }
        });
        return res.status(data?.creada === false ? 200 : 201).json({ ok: true, data });
    } catch (error) {
        return responderError(res, error);
    }
};

exports.ejecutarDirecta = async (req, res) => {
    try {
        const data = await service.ejecutarRectificacionDirecta(req.params.id, req.body, req.user);
        if (!data.yaCompletada) await auditar(req, 'RECTIFICACION_DIRECTA_EJECUTADA', {
            certificadoId: req.params.id,
            mensaje: 'Se aplicó directamente la rectificación técnica y se generó una nueva versión del certificado.',
            datos: {
                versionId: data?.version?.id || null,
                version: data?.version?.numeroVersion || data?.resultado?.version || null,
                numeroAnterior: data?.resultado?.numeroAnterior || null,
                numeroNuevo: data?.resultado?.numeroCertificado || null,
                enlacePdfVersion: data?.resultado?.enlacePdfVersion || null,
                fechaEmisionOriginal: data?.resultado?.fechaEmisionOriginal || null,
                fechaAplicacionOficial: data?.resultado?.fechaAplicacionOficial || null,
                sinCambiosFiscales: true,
                flujo: 'DIRECTO'
            }
        });
        return res.status(data?.yaCompletada ? 200 : 201).json({ ok: true, data });
    } catch (error) {
        return responderError(res, error, req);
    }
};

exports.ejecutar = async (req, res) => {
    try {
        const data = await service.ejecutarRectificacionSolicitud(req.params.id, req.body, req.user);
        await auditar(req, 'RECTIFICACION_EJECUTADA', {
            certificadoId: data?.solicitud?.certificadoId,
            mensaje: 'Se aplicó la rectificación técnica y se generó una nueva versión del certificado.',
            datos: {
                solicitudId: data?.solicitud?.id || null,
                version: data?.version?.numeroVersion || data?.resultado?.version || null,
                numeroAnterior: data?.resultado?.numeroAnterior || null,
                numeroNuevo: data?.resultado?.numeroCertificado || null,
                enlacePdfVersion: data?.resultado?.enlacePdfVersion || null,
                fechaEmisionOriginal: data?.resultado?.fechaEmisionOriginal || null,
                fechaAplicacionOficial: data?.resultado?.fechaAplicacionOficial || null,
                sinCambiosFiscales: true
            }
        });
        return res.json({ ok: true, data });
    } catch (error) {
        return responderError(res, error);
    }
};

exports.descargarPdfVersion = async (req, res) => {
    try {
        const data = await service.descargarPdfVersionRectificacion(
            req.params.id,
            req.params.versionId,
            req.user
        );
        res.append('Access-Control-Expose-Headers', 'Content-Disposition');
        return res.download(data.pdfPath, data.filename, (error) => {
            data.limpiar?.();
            if (error) console.error('[FAREGAS RECTIFICACION PDF]', error.message);
        });
    } catch (error) {
        return responderError(res, error);
    }
};

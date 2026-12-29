const db = require('../../../config/database');
const { clasificarResultado } = require('./faregas-contingencia-errores');
const { exigirVentanaDiaFiscal } = require('./faregas-fecha-fiscal-dia.service');
const nubefactService = require('../integrations/nubefact-faregas.client');
const nubefactConfigService = require('./faregas-nubefact-config.service');
const correlativosNubefactService = require('./faregas-correlativos-nubefact.service');
const integrationsConfig = require('../../../config/integrations.config');
const { validarAccesoPlanta } = require('./faregas-auth.service');
const autorizacionFiscalService = require('./faregas-autorizacion-fiscal.service');
const inventarioCantidadService = require('./faregas-inventario-cantidad.service');
const {
    construirPayloadNota,
    limpiarRespuestaProveedor,
    mapearEstadoProveedor,
    mapearAceptacionSunat,
    crearCodigoUnico
} = require('../integrations/nubefact-faregas.adapter');
const { esDocumentoBaseOperable } = require('./faregas-documento-tributario-policy');
const {
    conservarEstadoTrasConsulta, esDocumentoNoEncontrado, ESTADO_NOTA_SQL, NO_ENCONTRADO_EN_NUBEFACT_SQL
} = require('./faregas-nubefact-historial.policy');
const {
    modoDemoCompartido,
    obtenerSedeDemo,
    verificarDocumentoRelacionadoCompartido
} = require('./faregas-nubefact-demo.policy');

const validarContextoDemoRelacionado = async (executor, facturacion, configuracion = null, nota = null) => {
    const sedeDemo = obtenerSedeDemo(facturacion.planta_key);
    let serieBase = null;
    let serieNota = null;
    if (!sedeDemo && configuracion) {
        serieBase = await correlativosNubefactService.obtenerSeriePrevista({
            plantaKey: facturacion.planta_key,
            empresaKey: configuracion.empresaKey,
            tipoComprobante: facturacion.tipo_comprobante,
            environment: 'DEMO'
        }, executor);
        if (nota) {
            serieNota = await correlativosNubefactService.obtenerSeriePrevista({
                plantaKey: facturacion.planta_key,
                empresaKey: configuracion.empresaKey,
                tipoComprobante: `NOTA_CREDITO_${facturacion.tipo_comprobante}`,
                environment: 'DEMO'
            }, executor);
        }
    }
    verificarDocumentoRelacionadoCompartido(facturacion, sedeDemo, configuracion, { nota, serieBase, serieNota });
    return sedeDemo;
};
const {
    resolverOperacionFiscal,
    RESULTADOS: RESULTADOS_RESOLUCION_FISCAL
} = require('./faregas-anulacion-fiscal.resolver');
const {
    validarAnulacionCertificadoPorImporte,
    esMotivoAnulacionNotaCredito
} = require('./faregas-certificado-anulacion-policy.service');
const {
    MOTIVOS_NOTA_CREDITO,
    normalizarMotivoNotaCredito,
    requiereSolicitudNotaCredito,
    esMotivoCorreccionDescripcion,
    esMotivoImplementado
} = require('./faregas-notas-credito.constants');
const {
    obtenerSnapshotFiscalOriginal,
    derivarDatosNotaCredito,
    validarFechaDocumentoOriginal
} = require('./faregas-notas-credito-fiscal.service');

const TIPOS = Object.freeze({
    CREDITO: { tabla: 'fg_credito', fk: 'credito_id', comprobante: 3, prefijo: 'FGNC' },
    DEBITO: { tabla: 'fg_debito', fk: 'debito_id', comprobante: 4, prefijo: 'FGND' }
});

const errorNegocio = (code, statusCode = 400, detalles) => {
    const error = new Error(code);
    error.code = code;
    error.statusCode = statusCode;
    if (detalles) error.detalles = detalles;
    return error;
};


const normalizarTipoNota = (value) => {
    const tipo = String(value || '').trim().toUpperCase();
    if (!TIPOS[tipo]) throw errorNegocio('TIPO_NOTA_INVALIDO');
    return tipo;
};

const validarAccesoFacturacion = async (executor, certificadoId, userContext, bloquear = false) => {
    const result = await executor.query(`
        SELECT f.*, f.fecha_documento::text AS fecha_documento_fiscal_dia,
               c.planta_key, c.estado AS certificado_estado
        FROM fg_facturacion f
        JOIN fg_certificado c ON c.id = f.certificado_id
        WHERE f.certificado_id = $1${bloquear ? ' FOR UPDATE OF f' : ''}
    `, [certificadoId]);
    if (result.rowCount === 0) throw errorNegocio('FACTURACION_FALTANTE', 404);
    const row = result.rows[0];
    const acceso = await validarAccesoPlanta(userContext.username, userContext.perfil_id, row.planta_key);
    if (!acceso) throw errorNegocio('PLANTA_NO_AUTORIZADA', 403);
    return row;
};

const validarAccesoFacturacionOperacion = async (executor, operacionId, userContext, bloquear = false) => {
    const result = await executor.query(`
        SELECT f.*, f.fecha_documento::text AS fecha_documento_fiscal_dia,
               oc.planta_key, oc.estado AS operacion_estado
        FROM fg_facturacion f
        JOIN fg_operacion_comercial oc ON oc.id = f.operacion_id
        WHERE f.operacion_id = $1
          AND f.certificado_id IS NULL
        ORDER BY f.id DESC
        LIMIT 1${bloquear ? ' FOR UPDATE OF f' : ''}
    `, [operacionId]);
    if (result.rowCount === 0) throw errorNegocio('FACTURACION_FALTANTE', 404);
    const row = result.rows[0];
    const acceso = await validarAccesoPlanta(userContext.username, userContext.perfil_id, row.planta_key);
    if (!acceso) throw errorNegocio('PLANTA_NO_AUTORIZADA', 403);
    return row;
};

const esTotalNotaCreditoIgualComprobante = (nota, facturacion) => {
    const totalNota = Number(nota?.importe_total ?? nota?.importeTotal);
    const totalComp = Number(facturacion?.importe_total ?? facturacion?.importeTotal);
    if (!Number.isFinite(totalNota) || !Number.isFinite(totalComp) || totalComp <= 0) return false;
    if (Math.abs(totalNota - totalComp) > 0.02) return false;
    const baseNota = Number(nota?.base_imponible ?? nota?.baseImponible);
    const igvNota = Number(nota?.igv);
    const baseComp = Number(facturacion?.base_imponible ?? facturacion?.baseImponible);
    const igvComp = Number(facturacion?.igv);
    const totalesCompletos = [baseNota, igvNota, baseComp, igvComp].every(Number.isFinite);
    if (totalesCompletos) {
        if (Math.abs(baseNota - baseComp) > 0.02 || Math.abs(igvNota - igvComp) > 0.02) return false;
    }
    return true;
};

const validarImporteAnulacionCertificado = async (executor, facturacion, operacion) => {
    if (!facturacion?.certificado_id) return;
    await validarAnulacionCertificadoPorImporte(executor, facturacion.certificado_id, { operacion });
};

const validarSinAnulacionActiva = async (executor, facturacionId) => {
    const result = await executor.query(`
        SELECT id, estado
        FROM fg_documento_anulacion
        WHERE facturacion_id = $1
          AND estado IN ('BORRADOR', 'PENDIENTE', 'ACEPTADO')
        ORDER BY id DESC
        LIMIT 1
    `, [facturacionId]);
    if (result.rowCount > 0) {
        throw errorNegocio('ANULACION_ACTIVA', 409, {
            anulacionId: Number(result.rows[0].id),
            estado: result.rows[0].estado
        });
    }
};

const validarPermisoNotaCredito = async (executor, userContext) => {
    const permiso = await executor.query(`
        SELECT 1
        FROM fg_perfil_permiso
        JOIN fg_permiso ON fg_permiso.clave = fg_perfil_permiso.permiso_clave
        WHERE fg_perfil_permiso.perfil_clave = $1
          AND fg_perfil_permiso.permiso_clave = 'FAREGAS_NOTA_CREDITO'
          AND fg_permiso.activo = TRUE
        LIMIT 1
    `, [userContext.perfil_id]);
    if (permiso.rowCount === 0) throw errorNegocio('PERMISO_DENEGADO_NOTA_CREDITO', 403);
};

const validarPermisoAnulacionComprobante = async (executor, userContext) => {
    const permiso = await executor.query(`
        SELECT 1
        FROM fg_perfil_permiso
        JOIN fg_permiso ON fg_permiso.clave = fg_perfil_permiso.permiso_clave
        WHERE fg_perfil_permiso.perfil_clave = $1
          AND fg_perfil_permiso.permiso_clave = 'FAREGAS_ANULAR_COMPROBANTE'
          AND fg_permiso.activo = TRUE
        LIMIT 1
    `, [userContext.perfil_id]);
    if (permiso.rowCount === 0) {
        throw errorNegocio('FAREGAS_ANULACION_NO_AUTORIZADA', 403);
    }
};


const validarDatosNota = (tipo, data, facturacion, datosFiscales = null, totalNotasAceptadas = 0) => {
    let motivoCodigo = String(data.motivoCodigo || '').trim();
    let sustento = String(data.sustento || '').trim();
    let baseImponible;
    let igv;
    let importeTotal;

    if (tipo === 'CREDITO') {
        motivoCodigo = normalizarMotivoNotaCredito(motivoCodigo);
        if (!motivoCodigo || !datosFiscales) {
            throw errorNegocio('MOTIVO_NOTA_CREDITO_NO_PERMITIDO_O_INVALIDO');
        }
        validarFechaDocumentoOriginal(datosFiscales.snapshotFiscal?.fecha_de_emision);
        sustento = String(datosFiscales.sustento || '').trim();
        baseImponible = Number(datosFiscales.baseImponible);
        igv = Number(datosFiscales.igv);
        importeTotal = Number(datosFiscales.importeTotal);
    } else {
        const limite = 3;
        if (!/^\d{1,2}$/.test(motivoCodigo) || Number(motivoCodigo) < 1 || Number(motivoCodigo) > limite) {
            throw errorNegocio('MOTIVO_NOTA_INVALIDO');
        }
        baseImponible = Number(data.baseImponible);
        igv = Number(data.igv);
        importeTotal = Number(data.importeTotal);
    }

    if (!sustento || sustento.length > 250) throw errorNegocio('SUSTENTO_NOTA_INVALIDO');

    if (tipo === 'CREDITO' && esMotivoCorreccionDescripcion(motivoCodigo)) {
        if (!datosFiscales.descripcionCorregida) {
            throw errorNegocio('SUSTENTO_NOTA_INVALIDO');
        }
    }

    if (![baseImponible, igv, importeTotal].every(Number.isFinite)
        || baseImponible < 0 || igv < 0 || importeTotal <= 0
        || (tipo !== 'CREDITO' && Math.abs((baseImponible + igv) - importeTotal) > 0.02)) {
        throw errorNegocio('IMPORTES_NOTA_INVALIDOS');
    }

    if (tipo === 'CREDITO') {
        const originalTotal = Number(datosFiscales.snapshotFiscal.total);
        if (Math.abs(importeTotal - originalTotal) > 0.02) {
            throw errorNegocio('NOTA_CREDITO_DEBE_SER_TOTAL');
        }
        if (totalNotasAceptadas > 0) {
             throw errorNegocio('NOTA_CREDITO_EXCEDE_COMPROBANTE');
        }
    }

    return { motivoCodigo, sustento, baseImponible, igv, importeTotal };
};

const reservarSerieNota = async (client, facturacion, tipo, configuracionEmisor) => {
    const referencia = facturacion.tipo_comprobante === 'FACTURA' ? 'FACTURA' : 'BOLETA';
    const tipoAdmin = `NOTA_${tipo}_${referencia}`;
    if (!integrationsConfig.nubefact.correlativosV2Enabled) {
        throw errorNegocio('MOTOR_SERIES_V2_DESHABILITADO', 503, 'El motor de series legacy fue retirado. Habilite V2.');
    }
    const reserva = await correlativosNubefactService.reservarSiguiente({
        plantaKey: facturacion.planta_key,
        empresaKey: configuracionEmisor.empresaKey,
        tipoComprobante: tipoAdmin,
        environment: configuracionEmisor.environment
    }, client);
    return {
        serie: reserva.serie,
        numero: reserva.numero,
        serieComprobanteId: reserva.id
    };
};

const registrarOperacion = async (executor, {
    referencia, operacion, numeroIntento, estado, solicitud, respuesta = null,
    httpStatus = null, error = null, username, finalizar = false
}) => {
    const columnas = Object.keys(referencia);
    const columna = columnas[0];
    const valor = referencia[columna];
    const result = await executor.query(`
        INSERT INTO fg_documento_electronico_operacion
            (${columna}, operacion, numero_intento, estado, solicitud, respuesta,
             http_status, error, usuario_creacion, fecha_finalizacion)
        VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8,$9,
                CASE WHEN $10 THEN CURRENT_TIMESTAMP ELSE NULL END)
        RETURNING id
    `, [
        valor, operacion, numeroIntento, estado, JSON.stringify(solicitud || {}),
        respuesta ? JSON.stringify(respuesta) : null, httpStatus, error, username, finalizar
    ]);
    return result.rows[0].id;
};

const finalizarOperacion = async (executor, id, resultado, respuesta) => {
    const estado = mapearEstadoProveedor(resultado, 'OPERACION');
    await executor.query(`
        UPDATE fg_documento_electronico_operacion
        SET estado = $2, respuesta = $3::jsonb, http_status = $4, error = $5,
            fecha_finalizacion = CURRENT_TIMESTAMP
        WHERE id = $1
    `, [id, estado, JSON.stringify(respuesta || {}), resultado.httpStatus || null, resultado.error || resultado.reason || null]);
    return estado;
};

const respuestaNota = (row, tipo) => ({
    id: Number(row.id),
    tipo,
    facturacionId: Number(row.facturacion_id),
    motivoCodigo: row.motivo_codigo,
    sustento: row.sustento,
    serie: row.serie,
    numero: row.numero === null ? null : Number(row.numero),
    nroComprobante: row.nro_comprobante,
    baseImponible: Number(row.base_imponible),
    igv: Number(row.igv),
    importeTotal: Number(row.importe_total),
    estado: row.estado,
    aceptadaSunat: row.aceptada_sunat,
    sunatDescription: row.sunat_description,
    enlacePdf: row.enlace_pdf,
    enlaceXml: row.enlace_xml,
    enlaceCdr: row.enlace_cdr,
    intentos: Number(row.intentos || 0),
    fechaEmision: row.fecha_creacion || null,
    usuarioEmisor: row.usuario_creacion || null,
    noEncontradaEnNubefact: row.no_encontrada_nubefact === true,
    anulacionEnPlazo: row.anulacion_en_plazo === true,
    anulacionHastaMs: row.anulacion_hasta_ms == null ? null : Number(row.anulacion_hasta_ms)
});

const recuperarResultadoIncierto = async ({ resultado, consultar, payload, credentials }) => {
    if (resultado.status !== 'ERROR' || typeof consultar !== 'function') return resultado;
    try {
        const consulta = await consultar(payload, { credentials });
        return ['ACCEPTED', 'PENDING_SUNAT', 'REJECTED'].includes(consulta.status)
            ? consulta
            : resultado;
    } catch (_error) {
        return resultado;
    }
};

const buscarNotaIdempotente = async (executor, facturacionId, motivoCodigo, sustento) => {
    const codigo = normalizarMotivoNotaCredito(motivoCodigo);
    if (!codigo) return null;
    const varianteHistorica = String(Number(codigo));
    const params = [facturacionId, codigo, varianteHistorica];
    const filtroSustento = codigo === '03'
        ? 'AND UPPER(BTRIM(sustento)) = UPPER(BTRIM($4))'
        : '';
    if (codigo === '03') params.push(String(sustento || '').trim());
    const result = await executor.query(`
        SELECT *
        FROM fg_credito
        WHERE facturacion_id = $1
          AND motivo_codigo IN ($2, $3)
          ${filtroSustento}
          AND estado <> 'ANULADO'
        ORDER BY id DESC
        LIMIT 1
        FOR UPDATE
    `, params);
    return result.rows[0] || null;
};

const resolverAccionReintentoNota = (estado) => {
    const normalizado = String(estado || '').trim().toUpperCase();
    if (normalizado === 'RECHAZADO') return 'EMITIR';
    if (normalizado === 'PENDIENTE' || normalizado === 'ERROR') return 'CONSULTAR';
    throw errorNegocio('NOTA_NO_REINTENTABLE', 409, { estado: normalizado });
};

const esMarcadorColaNotaSinDocumento = (resultadoFiscal) => {
    if (!resultadoFiscal || typeof resultadoFiscal !== 'object' || resultadoFiscal.notaId) return false;
    if (String(resultadoFiscal.tipoOperacion || '').trim().toUpperCase() !== 'NOTA_CREDITO') return false;
    return [
        'AUTORIZADA_EN_COLA',
        'ESPERANDO_COMPROBANTE',
        'EMITIENDO',
        'ERROR',
        'BLOQUEADA'
    ].includes(String(resultadoFiscal.estado || '').trim().toUpperCase());
};

const reservarNota = async (certificadoId, tipoEntrada, data, userContext, notaId = null) => {
    const tipo = normalizarTipoNota(tipoEntrada);
    const meta = TIPOS[tipo];
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        if (tipo === 'CREDITO') await validarPermisoNotaCredito(client, userContext);
        const facturacion = await validarAccesoFacturacion(client, certificadoId, userContext, true);
        let sedeDemo = null;
        if (modoDemoCompartido()) {
            if (tipo !== 'CREDITO') throw errorNegocio('NUBEFACT_DEMO_DOCUMENTO_NO_AUTORIZADO', 503);
            sedeDemo = obtenerSedeDemo(facturacion.planta_key);
            verificarDocumentoRelacionadoCompartido(facturacion, sedeDemo);
        }
        // Vale para la emisión directa, el reintento y la cola fiscal, que comparten esta reserva.
        if (tipo === 'CREDITO') await require('./faregas-certificado-esquela.service').exigirNoReemplazado(client, facturacion.certificado_id);
        if (tipo === 'CREDITO' && !notaId) exigirVentanaDiaFiscal(facturacion.fecha_documento_fiscal_dia, 'NOTA_CREDITO');
        if (!esDocumentoBaseOperable(facturacion)) throw errorNegocio('COMPROBANTE_NO_ACEPTADO', 409);
        await validarSinAnulacionActiva(client, facturacion.id);
        let nota;
        let datosFiscales = null;
        let snapshotFiscal = null;
        let autorizacion = null;

        if (notaId) {
            const existente = await client.query(`SELECT * FROM ${meta.tabla} WHERE id = $1 AND facturacion_id = $2 FOR UPDATE`, [notaId, facturacion.id]);
            if (existente.rowCount === 0) throw errorNegocio('NOTA_NO_ENCONTRADA', 404);
            nota = existente.rows[0];
            if (resolverAccionReintentoNota(nota.estado) !== 'EMITIR') {
                throw errorNegocio('NOTA_RESULTADO_INCIERTO_CONSULTAR', 409, { estado: nota.estado });
            }
        } else {
            if (tipo === 'CREDITO') {
                const motivoCodigo = normalizarMotivoNotaCredito(data.motivoCodigo || data.motivo_codigo);
                if (!motivoCodigo) throw errorNegocio('MOTIVO_NOTA_CREDITO_NO_PERMITIDO_O_INVALIDO');
                if (!esMotivoImplementado(motivoCodigo)) {
                    throw errorNegocio('MOTIVO_NOTA_CREDITO_NO_IMPLEMENTADO', 400, {
                        message: `El motivo ${motivoCodigo} está pendiente de implementación fiscal.`
                    });
                }
                if (requiereSolicitudNotaCredito(motivoCodigo)) {
                    autorizacion = await autorizacionFiscalService.validarSolicitudAprobada({
                        solicitudId: data.solicitudId,
                        certificadoId,
                        operacion: 'NOTA_CORRECTIVA',
                        userContext,
                        executor: client,
                        permitirDocumentoExistente: true,
                        permitirResultadoExistente: true
                    });
                    if (Number(autorizacion.facturacionId) !== Number(facturacion.id)) {
                        throw errorNegocio('SOLICITUD_FACTURACION_NO_CORRESPONDE', 409);
                    }
                    if (String(autorizacion.motivoCodigoNota || '') !== motivoCodigo) {
                        throw errorNegocio('SOLICITUD_MOTIVO_NOTA_NO_CORRESPONDE', 409, {
                            motivoAutorizado: autorizacion.motivoCodigoNota,
                            motivoSolicitado: motivoCodigo
                        });
                    }
                }
                const sustentoFiscal = autorizacion?.motivo || data.sustento;
                if (!esMotivoCorreccionDescripcion(motivoCodigo)) {
                    const idempotente = await buscarNotaIdempotente(
                        client,
                        facturacion.id,
                        motivoCodigo,
                        sustentoFiscal
                    );
                    if (idempotente) {
                        await client.query('COMMIT');
                        return {
                            tipo,
                            meta,
                            nota: idempotente,
                            facturacion,
                            solicitudId: autorizacion?.solicitudId || null,
                            yaExistente: true
                        };
                    }
                }
                snapshotFiscal = await obtenerSnapshotFiscalOriginal(client, facturacion);
                datosFiscales = derivarDatosNotaCredito({
                    snapshot: snapshotFiscal,
                    motivoCodigo,
                    sustento: sustentoFiscal,
                    itemIndice: data.itemIndice,
                    descripcionCorregida: data.descripcionCorregida || data.descripcion
                });
                if (esMotivoCorreccionDescripcion(motivoCodigo)) {
                    const idempotente = await buscarNotaIdempotente(
                        client,
                        facturacion.id,
                        motivoCodigo,
                        datosFiscales.sustento
                    );
                    if (idempotente) {
                        await client.query('COMMIT');
                        return {
                            tipo,
                            meta,
                            nota: idempotente,
                            facturacion,
                            solicitudId: autorizacion?.solicitudId || null,
                            yaExistente: true
                        };
                    }
                }
                if (autorizacion?.resultadoFiscal
                    && !esMarcadorColaNotaSinDocumento(autorizacion.resultadoFiscal)) {
                    throw errorNegocio('SOLICITUD_FISCAL_YA_PROCESADA', 409);
                }
            }
            const sumQuery = await client.query(`
                SELECT COALESCE(SUM(importe_total), 0) AS total
                FROM ${meta.tabla}
                WHERE facturacion_id = $1 AND estado NOT IN ('RECHAZADO', 'ANULADO')
                AND motivo_codigo NOT IN ('3', '03')
            `, [facturacion.id]);
            const totalNotasAceptadas = Number(sumQuery.rows[0].total);
            const normalizada = validarDatosNota(tipo, data, facturacion, datosFiscales, totalNotasAceptadas);
            if (tipo === 'CREDITO' && esMotivoAnulacionNotaCredito(normalizada.motivoCodigo)) {
                await validarImporteAnulacionCertificado(client, facturacion, 'NOTA_CREDITO_ANULACION');
            }
            const configuracion = await nubefactConfigService.resolverParaPlanta(facturacion.planta_key, client);
            if (modoDemoCompartido()) {
                await validarContextoDemoRelacionado(client, facturacion, configuracion);
                if (sedeDemo) {
                    const tipoSerieNota = `NOTA_CREDITO_${facturacion.tipo_comprobante}`;
                    if (!sedeDemo.series[tipoSerieNota]) {
                        throw errorNegocio('NUBEFACT_DEMO_SEDE_NO_AUTORIZADA', 503);
                    }
                }
            }
            const reserva = await reservarSerieNota(client, facturacion, tipo, configuracion);
            const insert = await client.query(`
                INSERT INTO ${meta.tabla} (
                    planta_key, facturacion_id, serie_comprobante_id, motivo_codigo,
                    sustento, serie, numero, nro_comprobante, moneda_key,
                    base_imponible, igv, importe_total, estado, proveedor,
                    empresa_key, ruc_emisor, usuario_creacion
                ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'PENDIENTE','NUBEFACT',$13,$14,$15)
                RETURNING *
            `, [
                facturacion.planta_key, facturacion.id, reserva.serieComprobanteId,
                normalizada.motivoCodigo, normalizada.sustento, reserva.serie, reserva.numero,
                `${reserva.serie}-${String(reserva.numero).padStart(8, '0')}`,
                facturacion.moneda_key, normalizada.baseImponible, normalizada.igv,
                normalizada.importeTotal, configuracion.empresaKey,
                configuracion.rucEmisor, userContext.username
            ]);
            nota = insert.rows[0];
            const codigoUnico = crearCodigoUnico(nota.id, meta.prefijo);
            const update = await client.query(`UPDATE ${meta.tabla} SET codigo_unico = $2 WHERE id = $1 RETURNING *`, [nota.id, codigoUnico]);
            nota = update.rows[0];
            const intento = Number(nota.intentos || 0) + 1;
            // Contacto vigente de la sede emisora; queda guardado con la solicitud de la nota y los reintentos lo reutilizan.
            const { rows: [sedeEmisora] } = await client.query(`
                SELECT nombre AS sede_nombre_snapshot, telefono AS sede_telefono_snapshot, correo AS sede_correo_snapshot
                FROM fg_planta WHERE key = $1
            `, [facturacion.planta_key]);
            const payload = construirPayloadNota({
                nota,
                facturacion,
                tipoNota: tipo,
                snapshotFiscal,
                datosFiscales,
                sedeEmisora
            });
            const operacionId = await registrarOperacion(client, {
                referencia: { [meta.fk]: nota.id }, operacion: 'EMITIR', numeroIntento: intento,
                estado: 'PENDIENTE', solicitud: payload, username: userContext.username
            });
            await client.query(`UPDATE ${meta.tabla} SET estado = 'PENDIENTE', intentos = $2,
                fecha_ultimo_intento = CURRENT_TIMESTAMP, usuario_modificacion = $3,
                fecha_modificacion = CURRENT_TIMESTAMP WHERE id = $1`, [nota.id, intento, userContext.username]);
            if (autorizacion?.solicitudId) {
                const resultadoReserva = {
                    tipoOperacion: 'NOTA_CREDITO',
                    notaId: Number(nota.id),
                    nroComprobante: nota.nro_comprobante || null,
                    motivoCodigo: normalizada.motivoCodigo,
                    estado: 'PENDIENTE',
                    aceptadaSunat: null
                };
                await client.query(`
                    UPDATE fg_solicitud_operacion
                    SET estado = 'EN_EJECUCION',
                        resultado_fiscal = $2::jsonb,
                        usuario_ejecucion = COALESCE(usuario_ejecucion, $3),
                        fecha_ejecucion = COALESCE(fecha_ejecucion, CURRENT_TIMESTAMP),
                        version = version + 1,
                        fecha_modificacion = CURRENT_TIMESTAMP
                    WHERE id = $1
                      AND tipo_operacion = 'EMITIR_NOTA_CREDITO'
                      AND estado IN ('APROBADA', 'EN_EJECUCION', 'ERROR')
                `, [autorizacion.solicitudId, JSON.stringify(resultadoReserva), userContext.username]);
                await client.query(`
                    INSERT INTO fg_solicitud_operacion_evento (
                        solicitud_id, tipo_evento, estado_anterior, estado_posterior,
                        usuario_responsable, comentario, metadatos
                    ) VALUES ($1, 'NOTA_CREDITO_RESERVADA', 'APROBADA', 'EN_EJECUCION', $2, $3, $4::jsonb)
                `, [
                    autorizacion.solicitudId,
                    userContext.username,
                    'Se reservó la nota de crédito y se iniciará el envío fiscal.',
                    JSON.stringify(resultadoReserva)
                ]);
            }
            await client.query('COMMIT');
            return {
                tipo,
                meta,
                nota,
                facturacion,
                payload,
                intento,
                operacionId,
                credentials: configuracion.credentials,
                solicitudId: autorizacion?.solicitudId || null
            };
        }

        if (tipo === 'CREDITO' && esMotivoAnulacionNotaCredito(nota.motivo_codigo)) {
            await validarImporteAnulacionCertificado(client, facturacion, 'NOTA_CREDITO_ANULACION');
        }
        const configuracion = await nubefactConfigService.resolverParaPlanta(facturacion.planta_key, client);
        if (modoDemoCompartido()) {
            await validarContextoDemoRelacionado(client, facturacion, configuracion, nota);
        }
        const intento = Number(nota.intentos || 0) + 1;
        const intentoAnterior = await client.query(`
            SELECT solicitud
            FROM fg_documento_electronico_operacion
            WHERE ${meta.fk} = $1 AND operacion = 'EMITIR'
            ORDER BY id DESC
            LIMIT 1
        `, [nota.id]);
        const payload = intentoAnterior.rows[0]?.solicitud;
        if (!payload || typeof payload !== 'object') throw errorNegocio('PAYLOAD_NOTA_NO_RECUPERABLE', 409);
        const operacionId = await registrarOperacion(client, {
            referencia: { [meta.fk]: nota.id }, operacion: 'EMITIR', numeroIntento: intento,
            estado: 'PENDIENTE', solicitud: payload, username: userContext.username
        });
        await client.query(`UPDATE ${meta.tabla} SET estado = 'PENDIENTE', intentos = $2,
            fecha_ultimo_intento = CURRENT_TIMESTAMP, usuario_modificacion = $3,
            fecha_modificacion = CURRENT_TIMESTAMP WHERE id = $1`, [nota.id, intento, userContext.username]);
        if (data.solicitudIdValidada) {
            const resultadoReintento = {
                tipoOperacion: 'NOTA_CREDITO',
                notaId: Number(nota.id),
                nroComprobante: nota.nro_comprobante || null,
                motivoCodigo: nota.motivo_codigo,
                estado: 'PENDIENTE',
                aceptadaSunat: null,
                reintento: true
            };
            await client.query(`
                UPDATE fg_solicitud_operacion
                SET estado = 'EN_EJECUCION',
                    resultado_fiscal = $2::jsonb,
                    usuario_ejecucion = COALESCE(usuario_ejecucion, $3),
                    fecha_ejecucion = COALESCE(fecha_ejecucion, CURRENT_TIMESTAMP),
                    version = version + 1,
                    fecha_modificacion = CURRENT_TIMESTAMP
                WHERE id = $1
                  AND tipo_operacion = 'EMITIR_NOTA_CREDITO'
                  AND estado IN ('APROBADA', 'EN_EJECUCION', 'ERROR')
            `, [data.solicitudIdValidada, JSON.stringify(resultadoReintento), userContext.username]);
        }
        await client.query('COMMIT');
        return {
            tipo,
            meta,
            nota,
            facturacion,
            payload,
            intento,
            operacionId,
            credentials: configuracion.credentials,
            solicitudId: data.solicitudIdValidada || null
        };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
};

const esResultadoInciertoProveedor = (resultado) => (
    resultado?.status === 'ERROR'
    && ['TIMEOUT', 'NETWORK_ERROR', 'PROVIDER_HTTP_ERROR', 'UNEXPECTED_PROVIDER_RESPONSE']
        .includes(String(resultado.reason || '').trim().toUpperCase())
);

const SELECT_NOTA = (tabla) => tabla === 'fg_credito'
    ? `SELECT n.*, ${ESTADO_NOTA_SQL('n')} AS estado_historial, ${NO_ENCONTRADO_EN_NUBEFACT_SQL('credito_id', 'n.id')} AS no_encontrada_nubefact FROM fg_credito n`
    : `SELECT n.*, n.estado AS estado_historial, ${NO_ENCONTRADO_EN_NUBEFACT_SQL('debito_id', 'n.id')} AS no_encontrada_nubefact FROM ${tabla} n`;

/** Nota con el estado que respalda su historial, no el que dejó una consulta sin respuesta. */
const notaSegunHistorial = (row, tipo) => respuestaNota({ ...row, estado: row.estado_historial }, tipo);

const completarNota = async (reserva, resultado, userContext, opciones = {}) => {
    const respuesta = limpiarRespuestaProveedor(resultado.data) || {};
    // Consultar una nota ya generada y no obtener respuesta (o que ya no exista en NubeFact) no es un rechazo: se deja
    // constancia en su historial y no se toca el estado fiscal, el certificado ni la solicitud.
    if (opciones.esConsulta && conservarEstadoTrasConsulta(reserva.nota, resultado)) {
        await finalizarOperacion(db, reserva.operacionId, resultado, respuesta);
        const { rows: [actual] } = await db.query(`${SELECT_NOTA(reserva.meta.tabla)} WHERE n.id = $1`, [reserva.nota.id]);
        return notaSegunHistorial(actual, reserva.tipo);
    }
    const estadoProveedor = mapearEstadoProveedor(resultado, 'DOCUMENTO_RELACIONADO');
    const estado = esResultadoInciertoProveedor(resultado) ? 'PENDIENTE' : estadoProveedor;
    const tipoNormalizado = String(reserva.tipo || '').trim().toUpperCase();
    const motivoCodigoRaw = reserva.nota?.motivo_codigo;
    // NC total por anulación de operación: motivo 01/02 y estado ACEPTADO (definitivo).
    // Parcial, ajuste o devolución que no anula totalmente (motivo 03 u otros) NO anula certificado.
    // Pendiente/Rechazado tampoco cambian el certificado.
    const esNotaCreditoAnulacionTotalConfirmada = tipoNormalizado === 'CREDITO'
        && estado === 'ACEPTADO'
        && esMotivoAnulacionNotaCredito(motivoCodigoRaw)
        && esTotalNotaCreditoIgualComprobante(reserva.nota, reserva.facturacion);
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        await client.query(`
            UPDATE ${reserva.meta.tabla} SET estado = $2, aceptada_sunat = COALESCE($3, aceptada_sunat),
                sunat_description = $4, sunat_responsecode = $5, sunat_soap_error = $6,
                enlace_pdf = COALESCE($7, enlace_pdf),
                enlace_xml = COALESCE($8, enlace_xml),
                enlace_cdr = COALESCE($9, enlace_cdr),
                respuesta_proveedor = $10::jsonb,
                fecha_aceptacion = CASE WHEN $3 THEN CURRENT_TIMESTAMP ELSE fecha_aceptacion END,
                usuario_modificacion = $11, fecha_modificacion = CURRENT_TIMESTAMP
            WHERE id = $1
        `, [
            reserva.nota.id, estado, mapearAceptacionSunat(resultado),
            respuesta.sunat_description || respuesta.errors || resultado.reason || null,
            respuesta.sunat_responsecode || null, respuesta.sunat_soap_error || resultado.error || null,
            respuesta.enlace_del_pdf || respuesta.enlace || null,
            respuesta.enlace_del_xml || null, respuesta.enlace_del_cdr || null,
            JSON.stringify(respuesta), userContext.username
        ]);
        await finalizarOperacion(client, reserva.operacionId, resultado, respuesta);
        // NUEVA REGLA: NC de anulación TOTAL confirmada (aceptada + importe total
        // igual al comprobante) => certificado ANULADO. Parciales, correcciones
        // (03) o importes distintos NO se marcan.
        if (esNotaCreditoAnulacionTotalConfirmada && reserva.facturacion?.certificado_id) {
            const certificadoId = Number(reserva.facturacion.certificado_id);
            await client.query(`
                UPDATE fg_certificado
                SET estado = 'ANULADO',
                    fecha_anulacion = COALESCE(fecha_anulacion, CURRENT_TIMESTAMP),
                    motivo_anulacion = COALESCE(motivo_anulacion, $2),
                    usuario_anulacion = COALESCE(usuario_anulacion, $3),
                    usuario_modificacion = $3,
                    fecha_modificacion = CURRENT_TIMESTAMP
                WHERE id = $1 AND estado = 'EMITIDO'
            `, [
                certificadoId,
                respuesta.sunat_description || `Nota de crédito de anulación total confirmada (motivo ${motivoCodigoRaw}).`,
                userContext.username
            ]);
        }
        if (reserva.solicitudId) {
            const estadoSolicitud = estado === 'ACEPTADO'
                ? 'COMPLETADA'
                : estado === 'PENDIENTE'
                    ? 'EN_EJECUCION'
                    : 'ERROR';
            const resultadoFiscal = {
                tipoOperacion: 'NOTA_CREDITO',
                notaId: Number(reserva.nota.id),
                nroComprobante: reserva.nota.nro_comprobante || null,
                motivoCodigo: reserva.nota.motivo_codigo,
                estado,
                aceptadaSunat: mapearAceptacionSunat(resultado),
                sunatDescription: respuesta.sunat_description || respuesta.errors || resultado.reason || null
            };
            const solicitudActualizada = await client.query(`
                UPDATE fg_solicitud_operacion
                SET estado = $2,
                    resultado_fiscal = $3::jsonb,
                    usuario_ejecucion = COALESCE(usuario_ejecucion, $4),
                    fecha_ejecucion = COALESCE(fecha_ejecucion, CURRENT_TIMESTAMP),
                    version = version + 1,
                    fecha_modificacion = CURRENT_TIMESTAMP
                WHERE id = $1
                  AND tipo_operacion = 'EMITIR_NOTA_CREDITO'
                  AND estado IN ('APROBADA', 'EN_EJECUCION', 'REQUIERE_INTERVENCION', 'ERROR')
                RETURNING id
            `, [reserva.solicitudId, estadoSolicitud, JSON.stringify(resultadoFiscal), userContext.username]);
            if (solicitudActualizada.rowCount > 0) {
                await client.query(`
                    INSERT INTO fg_solicitud_operacion_evento (
                        solicitud_id, tipo_evento, estado_anterior, estado_posterior,
                        usuario_responsable, comentario, metadatos
                    ) VALUES ($1, 'NOTA_CREDITO_PROCESADA', NULL, $2, $3, $4, $5::jsonb)
                `, [
                    reserva.solicitudId,
                    estadoSolicitud,
                    userContext.username,
                    estado === 'ACEPTADO'
                        ? 'La nota de crédito fue aceptada.'
                        : 'La nota de crédito quedó pendiente o con error fiscal.',
                    JSON.stringify(resultadoFiscal)
                ]);
            }
        }
        await client.query('COMMIT');
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
    const final = await db.query(`SELECT * FROM ${reserva.meta.tabla} WHERE id = $1`, [reserva.nota.id]);
    const nota = respuestaNota(final.rows[0], reserva.tipo);
    if (estado === 'PENDIENTE') return nota;
    if (estado !== 'ACEPTADO' && opciones.lanzarError !== false) {
        throw errorNegocio('NUBEFACT_NOTA_NO_ACEPTADA', resultado.status === 'REJECTED' ? 422 : 502, { nota, contingencia: clasificarResultado(resultado) });
    }
    return { ...nota, anulacionTotalConfirmada: esNotaCreditoAnulacionTotalConfirmada };
};

exports.emitirNota = async (certificadoId, tipo, data, userContext, dependencies = {}) => {
    const reserva = await reservarNota(certificadoId, tipo, data, userContext);
    if (reserva.yaExistente) {
        return { ...respuestaNota(reserva.nota, reserva.tipo), idempotente: true };
    }
    const proveedor = dependencies.nubefactService || nubefactService;
    let resultado = await proveedor.emitirComprobante(reserva.payload, { credentials: reserva.credentials });
    resultado = await recuperarResultadoIncierto({
        resultado,
        consultar: proveedor.consultarComprobante?.bind(proveedor),
        payload: {
            tipoDeComprobante: reserva.meta.comprobante,
            serie: reserva.nota.serie,
            numero: reserva.nota.numero
        },
        credentials: reserva.credentials
    });
    return completarNota(reserva, resultado, userContext);
};

exports.reintentarNota = async (certificadoId, tipo, notaId, userContext, data = {}, dependencies = {}) => {
    const tipoNormalizado = normalizarTipoNota(tipo);
    const meta = TIPOS[tipoNormalizado];
    if (tipoNormalizado === 'CREDITO') await validarPermisoNotaCredito(db, userContext);
    const facturacion = await validarAccesoFacturacion(db, certificadoId, userContext);
    const actual = await db.query(`${SELECT_NOTA(meta.tabla)} WHERE n.id=$1 AND n.facturacion_id=$2`, [notaId, facturacion.id]);
    if (actual.rowCount === 0) throw errorNegocio('NOTA_NO_ENCONTRADA', 404);
    // Una nota ya generada nunca se vuelve a emitir porque la hayan eliminado en NubeFact.
    const accion = resolverAccionReintentoNota(actual.rows[0].estado_historial);
    if (accion === 'CONSULTAR') {
        return exports.consultarNota(certificadoId, tipoNormalizado, notaId, userContext, dependencies);
    }
    let solicitudIdValidada = null;
    if (tipoNormalizado === 'CREDITO' && requiereSolicitudNotaCredito(actual.rows[0].motivo_codigo)) {
        const autorizacion = await autorizacionFiscalService.validarSolicitudAprobada({
            solicitudId: data.solicitudId,
            certificadoId,
            operacion: 'NOTA_CORRECTIVA',
            userContext,
            permitirDocumentoExistente: true,
            permitirResultadoExistente: true
        });
        if (Number(autorizacion.facturacionId) !== Number(facturacion.id)) {
            throw errorNegocio('SOLICITUD_FACTURACION_NO_CORRESPONDE', 409);
        }
        if (String(autorizacion.motivoCodigoNota || '') !== String(actual.rows[0].motivo_codigo || '').padStart(2, '0')) {
            throw errorNegocio('SOLICITUD_MOTIVO_NOTA_NO_CORRESPONDE', 409, {
                motivoAutorizado: autorizacion.motivoCodigoNota,
                motivoSolicitado: actual.rows[0].motivo_codigo
            });
        }
        solicitudIdValidada = autorizacion.solicitudId;
    }

    const reserva = await reservarNota(certificadoId, tipoNormalizado, { solicitudIdValidada }, userContext, notaId);
    const proveedor = dependencies.nubefactService || nubefactService;
    let resultado = await proveedor.emitirComprobante(reserva.payload, { credentials: reserva.credentials });
    resultado = await recuperarResultadoIncierto({
        resultado,
        consultar: proveedor.consultarComprobante?.bind(proveedor),
        payload: {
            tipoDeComprobante: reserva.meta.comprobante,
            serie: reserva.nota.serie,
            numero: reserva.nota.numero
        },
        credentials: reserva.credentials
    });
    return completarNota(reserva, resultado, userContext);
};

const prepararConsultaNota = async (certificadoId, tipoEntrada, notaId, userContext) => {
    const tipo = normalizarTipoNota(tipoEntrada);
    const meta = TIPOS[tipo];
    if (tipo === 'CREDITO') await validarPermisoNotaCredito(db, userContext);
    const facturacion = await validarAccesoFacturacion(db, certificadoId, userContext);
    const result = await db.query(`
        SELECT * FROM ${meta.tabla}
        WHERE id = $1 AND facturacion_id = $2
    `, [notaId, facturacion.id]);
    if (result.rowCount === 0) throw errorNegocio('NOTA_NO_ENCONTRADA', 404);
    const nota = result.rows[0];
    if (!nota.serie || nota.numero == null) throw errorNegocio('NOTA_SIN_NUMERO', 409);
    const configuracion = await nubefactConfigService.resolverParaPlanta(facturacion.planta_key);
    if (modoDemoCompartido()) {
        if (tipo !== 'CREDITO') throw errorNegocio('NUBEFACT_DEMO_DOCUMENTO_NO_AUTORIZADO', 503);
        await validarContextoDemoRelacionado(db, facturacion, configuracion, nota);
    }
    const payload = {
        tipoDeComprobante: meta.comprobante,
        serie: nota.serie,
        numero: nota.numero
    };
    const operacionId = await registrarOperacion(db, {
        referencia: { [meta.fk]: nota.id },
        operacion: 'CONSULTAR',
        numeroIntento: Math.max(1, Number(nota.intentos || 0)),
        estado: 'PENDIENTE',
        solicitud: payload,
        username: userContext.username
    });
    const solicitudRelacionada = tipo === 'CREDITO' ? await db.query(`
        SELECT id
        FROM fg_solicitud_operacion
        WHERE tipo_operacion = 'EMITIR_NOTA_CREDITO'
          AND CASE
                WHEN COALESCE(resultado_fiscal ->> 'notaId', '') ~ '^[0-9]+$'
                THEN (resultado_fiscal ->> 'notaId')::bigint
              END = $1
        ORDER BY id DESC
        LIMIT 1
    `, [nota.id]) : { rows: [] };
    return {
        tipo,
        meta,
        nota,
        facturacion,
        payload,
        operacionId,
        credentials: configuracion.credentials,
        solicitudId: solicitudRelacionada.rows[0]?.id ? Number(solicitudRelacionada.rows[0].id) : null
    };
};

exports.consultarNota = async (certificadoId, tipo, notaId, userContext, dependencies = {}) => {
    const reserva = await prepararConsultaNota(certificadoId, tipo, notaId, userContext);
    const proveedor = dependencies.nubefactService || nubefactService;
    const resultado = await proveedor.consultarComprobante(reserva.payload, {
        credentials: reserva.credentials
    });
    return completarNota(reserva, resultado, userContext, { lanzarError: false, esConsulta: true });
};

// Entrada exclusiva del reconciliador. Nunca emite: sólo consulta una nota ya
// numerada y conserva PENDIENTE cuando el proveedor sigue sin dar certeza.
exports.reconciliarNotaPendiente = async (notaId, dependencies = {}) => {
    const result = await db.query(`
        SELECT n.*, f.planta_key AS facturacion_planta_key,
               f.entorno_facturador AS facturacion_entorno_facturador,
               f.tipo_comprobante AS facturacion_tipo_comprobante,
               f.serie_comprobante_id AS facturacion_serie_comprobante_id,
               f.empresa_key AS facturacion_empresa_key,
               f.ruc_emisor AS facturacion_ruc_emisor
        FROM fg_credito n
        JOIN fg_facturacion f ON f.id = n.facturacion_id
        WHERE n.id = $1
    `, [notaId]);
    if (result.rowCount === 0) throw errorNegocio('NOTA_NO_ENCONTRADA', 404);
    const nota = result.rows[0];
    if (nota.estado !== 'PENDIENTE') return respuestaNota(nota, 'CREDITO');
    if (!nota.serie || nota.numero == null) throw errorNegocio('NOTA_SIN_NUMERO', 409);

    const plantaKey = nota.facturacion_planta_key || nota.planta_key;
    const configuracion = await nubefactConfigService.resolverParaPlanta(plantaKey);
    if (modoDemoCompartido()) {
        await validarContextoDemoRelacionado(db, {
            planta_key: plantaKey,
            entorno_facturador: nota.facturacion_entorno_facturador,
            tipo_comprobante: nota.facturacion_tipo_comprobante,
            serie_comprobante_id: nota.facturacion_serie_comprobante_id,
            empresa_key: nota.facturacion_empresa_key,
            ruc_emisor: nota.facturacion_ruc_emisor
        }, configuracion, nota);
    }
    const payload = { tipoDeComprobante: 3, serie: nota.serie, numero: nota.numero };
    const username = nota.usuario_modificacion || nota.usuario_creacion;
    const operacionId = await registrarOperacion(db, {
        referencia: { credito_id: nota.id },
        operacion: 'CONSULTAR',
        numeroIntento: Math.max(1, Number(nota.intentos || 0)),
        estado: 'PENDIENTE',
        solicitud: payload,
        username
    });
    const solicitudRelacionada = await db.query(`
        SELECT id
        FROM fg_solicitud_operacion
        WHERE tipo_operacion = 'EMITIR_NOTA_CREDITO'
          AND CASE
                WHEN COALESCE(resultado_fiscal ->> 'notaId', '') ~ '^[0-9]+$'
                THEN (resultado_fiscal ->> 'notaId')::bigint
              END = $1
        ORDER BY id DESC
        LIMIT 1
    `, [nota.id]);
    const proveedor = dependencies.nubefactService || nubefactService;
    const resultado = await proveedor.consultarComprobante(payload, {
        credentials: configuracion.credentials
    });
    return completarNota({
        tipo: 'CREDITO',
        meta: TIPOS.CREDITO,
        nota,
        payload,
        operacionId,
        solicitudId: solicitudRelacionada.rows[0]?.id ? Number(solicitudRelacionada.rows[0].id) : null
    }, resultado, { username }, { lanzarError: false, esConsulta: true });
};

exports.listarDocumentos = async (certificadoId, userContext) => {
    const facturacion = await validarAccesoFacturacion(db, certificadoId, userContext);
    const [creditos, debitos, anulaciones] = await Promise.all([
        db.query(`SELECT n.*, (clock_timestamp() >= n.fecha_creacion
            AND clock_timestamp() < n.fecha_creacion + INTERVAL '24 hours') AS anulacion_en_plazo,
            (EXTRACT(EPOCH FROM (n.fecha_creacion + INTERVAL '24 hours')::timestamptz) * 1000) AS anulacion_hasta_ms
            FROM (${SELECT_NOTA('fg_credito')}) n WHERE n.facturacion_id = $1 ORDER BY n.id DESC`, [facturacion.id]),
        db.query(`SELECT *, (clock_timestamp() >= fecha_creacion
            AND clock_timestamp() < fecha_creacion + INTERVAL '24 hours') AS anulacion_en_plazo,
            (EXTRACT(EPOCH FROM (fecha_creacion + INTERVAL '24 hours')::timestamptz) * 1000) AS anulacion_hasta_ms
            FROM fg_debito WHERE facturacion_id = $1 ORDER BY id DESC`, [facturacion.id]),
        db.query(`SELECT * FROM fg_documento_anulacion
            WHERE facturacion_id = $1
               OR credito_id IN (SELECT id FROM fg_credito WHERE facturacion_id = $1)
               OR debito_id IN (SELECT id FROM fg_debito WHERE facturacion_id = $1)
            ORDER BY id DESC`, [facturacion.id])
    ]);
    return {
        // La pantalla retira nota y anulación; el historial y los PDF se siguen consultando.
        reemplazadoPorEsquela: await require('./faregas-certificado-esquela.service').reemplazoVigente(db, facturacion.certificado_id),
        notas: [
            ...creditos.rows.map(row => notaSegunHistorial(row, 'CREDITO')),
            ...debitos.rows.map(row => respuestaNota(row, 'DEBITO'))
        ].sort((a, b) => b.id - a.id),
        anulaciones: anulaciones.rows.map(row => ({
            id: Number(row.id), motivo: row.motivo, estado: row.estado,
            tipoDocumento: row.facturacion_id ? 'FACTURACION' : row.credito_id ? 'CREDITO' : 'DEBITO',
            documentoId: Number(row.facturacion_id || row.credito_id || row.debito_id),
            ticketSunat: row.ticket_sunat, aceptadaSunat: row.aceptada_sunat,
            sunatDescription: row.sunat_description,
            enlacePdf: row.enlace_pdf, enlaceXml: row.enlace_xml, enlaceCdr: row.enlace_cdr
        }))
    };
};

// Recupera exclusivamente una nota ya persistida y vinculada al comprobante del
// certificado. No consulta al proveedor, no reserva correlativos y no emite.
exports.obtenerNotaCreditoParaDescarga = async (certificadoId, notaId, userContext) => {
    const certificado = Number(certificadoId);
    const creditoId = Number(notaId);
    if (!Number.isInteger(certificado) || certificado <= 0
        || !Number.isInteger(creditoId) || creditoId <= 0) {
        throw errorNegocio('NOTA_NO_ENCONTRADA', 404);
    }

    const facturacion = await validarAccesoFacturacion(db, certificado, userContext);
    const result = await db.query(`
        SELECT id, facturacion_id, serie, numero, nro_comprobante, estado,
               empresa_key, planta_key, enlace_pdf
        FROM fg_credito
        WHERE id = $1 AND facturacion_id = $2
    `, [creditoId, facturacion.id]);
    if (result.rowCount === 0) throw errorNegocio('NOTA_NO_ENCONTRADA', 404);

    const nota = result.rows[0];
    if (!String(nota.enlace_pdf || '').trim()) {
        throw errorNegocio('PDF_NOTA_CREDITO_NO_DISPONIBLE', 404);
    }
    return nota;
};

const ORIGENES_ARCHIVO = {
    facturacion: `SELECT f.id, f.tipo_comprobante AS tipo, f.serie, f.numero, f.nro_comprobante,
            COALESCE(c.planta_key, f.planta_key) AS planta_key, f.enlace_pdf, f.enlace_xml, f.enlace_cdr
        FROM fg_facturacion f LEFT JOIN fg_certificado c ON c.id = f.certificado_id WHERE f.id = $1`,
    credito: `SELECT id, 'CREDITO' AS tipo, serie, numero, nro_comprobante, planta_key, enlace_pdf, enlace_xml, enlace_cdr
        FROM fg_credito WHERE id = $1`,
    debito: `SELECT id, 'DEBITO' AS tipo, serie, numero, nro_comprobante, planta_key, enlace_pdf, enlace_xml, enlace_cdr
        FROM fg_debito WHERE id = $1`
};

// PDF, XML o CDR ya emitidos por el proveedor. Solo lee el enlace guardado: no emite, no consulta el estado y no
// reserva correlativos.
exports.obtenerDocumentoParaDescarga = async (origen, documentoId, formato, userContext) => {
    const id = Number(documentoId);
    if (!Object.hasOwn(ORIGENES_ARCHIVO, origen) || !['pdf', 'xml', 'cdr'].includes(formato)
        || !Number.isSafeInteger(id) || id <= 0) throw errorNegocio('DOCUMENTO_NO_ENCONTRADO', 404);
    const { rows: [documento] } = await db.query(ORIGENES_ARCHIVO[origen], [id]);
    if (!documento) throw errorNegocio('DOCUMENTO_NO_ENCONTRADO', 404);
    if (!await validarAccesoPlanta(userContext.username, userContext.perfil_id, documento.planta_key)) {
        throw errorNegocio('PLANTA_NO_AUTORIZADA', 403);
    }
    const enlace = String(documento[`enlace_${formato}`] || '').trim();
    if (!enlace) throw errorNegocio('ARCHIVO_COMPROBANTE_NO_DISPONIBLE', 404);
    return { ...documento, enlace };
};

const tipoDocumentoCliente = (codigo) => ({
    0: 'SIN DOCUMENTO',
    1: 'DNI',
    4: 'CARNÉ DE EXTRANJERÍA',
    6: 'RUC',
    7: 'PASAPORTE'
})[Number(codigo)] || `TIPO ${codigo}`;

exports.obtenerContextoNotaCredito = async (certificadoId, userContext) => {
    await validarPermisoNotaCredito(db, userContext);
    const facturacion = await validarAccesoFacturacion(db, certificadoId, userContext);
    await require('./faregas-certificado-esquela.service').exigirNoReemplazado(db, facturacion.certificado_id);
    if (!esDocumentoBaseOperable(facturacion)) throw errorNegocio('COMPROBANTE_NO_ACEPTADO', 409);
    const snapshot = await obtenerSnapshotFiscalOriginal(db, facturacion);
    const solicitudes = await db.query(`
        SELECT id, tipo_operacion, estado, motivo, observaciones, datos_propuestos,
               autorizacion_autoejecucion,
               usuario_solicitante, usuario_decision, fecha_solicitud, fecha_decision
        FROM fg_solicitud_operacion
        WHERE certificado_id = $1
          AND facturacion_id = $2
          AND tipo_operacion = 'EMITIR_NOTA_CREDITO'
          AND estado IN ('APROBADA', 'EN_EJECUCION')
          AND resultado_fiscal IS NULL
        ORDER BY fecha_decision DESC NULLS LAST, id DESC
    `, [certificadoId, facturacion.id]);

    return {
        // Si se llegó hasta aquí, validarPermisoNotaCredito ya comprobó el
        // permiso efectivo del perfil. Se expone de forma explícita para que
        // el frontend no lo infiera erróneamente desde las autorizaciones
        // administrativas, que son un requisito independiente para 01 y 02.
        puedeEmitir: true,
        motivos: Object.values(MOTIVOS_NOTA_CREDITO).map((motivo) => ({ ...motivo })),
        comprobante: {
            id: Number(facturacion.id),
            tipo: Number(snapshot.tipo_de_comprobante) === 1 ? 'FACTURA' : 'BOLETA',
            serie: snapshot.serie,
            numero: Number(snapshot.numero),
            nroComprobante: `${snapshot.serie}-${String(snapshot.numero).padStart(8, '0')}`,
            fechaEmision: snapshot.fecha_de_emision,
            cliente: {
                tipoDocumentoCodigo: Number(snapshot.cliente_tipo_de_documento),
                tipoDocumento: tipoDocumentoCliente(snapshot.cliente_tipo_de_documento),
                numeroDocumento: snapshot.cliente_numero_de_documento,
                nombreRazonSocial: snapshot.cliente_denominacion,
                direccion: snapshot.cliente_direccion || ''
            },
            monedaCodigo: Number(snapshot.moneda),
            moneda: ({ 1: 'PEN', 2: 'USD' })[Number(snapshot.moneda)] || String(snapshot.moneda),
            totales: {
                descuento: Number(snapshot.total_descuento || 0),
                gravada: Number(snapshot.total_gravada || 0),
                inafecta: Number(snapshot.total_inafecta || 0),
                exonerada: Number(snapshot.total_exonerada || 0),
                igv: Number(snapshot.total_igv || 0),
                gratuita: Number(snapshot.total_gratuita || 0),
                otrosCargos: Number(snapshot.total_otros_cargos || 0),
                total: Number(snapshot.total)
            },
            enlaces: {
                pdf: facturacion.enlace_pdf || null,
                xml: facturacion.enlace_xml || null,
                cdr: facturacion.enlace_cdr || null
            }
        },
        items: snapshot.items.map((item, indice) => ({
            indice,
            codigo: item.codigo || '',
            descripcion: item.descripcion,
            unidad: item.unidad_de_medida,
            cantidad: Number(item.cantidad),
            valorUnitario: Number(item.valor_unitario),
            precioUnitario: Number(item.precio_unitario),
            descuento: Number(item.descuento || 0),
            subtotal: Number(item.subtotal),
            tipoIgv: Number(item.tipo_de_igv),
            igv: Number(item.igv),
            total: Number(item.total)
        })),
        autorizaciones: solicitudes.rows.map((row) => ({
            id: Number(row.id),
            tipoOperacion: row.tipo_operacion,
            estado: row.estado,
            motivo: row.motivo,
            observaciones: row.observaciones,
            usuarioSolicitante: row.usuario_solicitante,
            usuarioDecision: row.usuario_decision,
            fechaSolicitud: row.fecha_solicitud,
            fechaDecision: row.fecha_decision,
            motivoCodigo: row.datos_propuestos?.motivoCodigo || null,
            ejecutablePorUsuario: row.usuario_solicitante !== userContext.username
                || row.autorizacion_autoejecucion === true
        }))
    };
};

exports.consultarFacturacion = async (certificadoId, userContext, dependencies = {}) => {
    const facturacion = await validarAccesoFacturacion(db, certificadoId, userContext);
    if (!facturacion.serie || facturacion.numero === null) throw errorNegocio('COMPROBANTE_SIN_NUMERO', 409);
    const configuracion = await nubefactConfigService.resolverParaPlanta(facturacion.planta_key);
    if (modoDemoCompartido()) {
        await validarContextoDemoRelacionado(db, facturacion, configuracion);
    }
    const payload = {
        tipoDeComprobante: facturacion.tipo_comprobante === 'FACTURA' ? 1 : 2,
        serie: facturacion.serie,
        numero: facturacion.numero
    };
    const operacionId = await registrarOperacion(db, {
        referencia: { facturacion_id: facturacion.id }, operacion: 'CONSULTAR',
        numeroIntento: Number(facturacion.intentos || 0) + 1, estado: 'PENDIENTE',
        solicitud: payload, username: userContext.username
    });
    const proveedor = dependencies.nubefactService || nubefactService;
    const resultado = await proveedor.consultarComprobante(payload, { credentials: configuracion.credentials });
    const respuesta = limpiarRespuestaProveedor(resultado.data) || {};
    // Igual que con las notas: un comprobante ya generado que NubeFact no encuentra no pasa a rechazado.
    if (conservarEstadoTrasConsulta(facturacion, resultado)) {
        await finalizarOperacion(db, operacionId, resultado, respuesta);
        return { estado: resultado.status, estadoComprobante: facturacion.estado, noEncontradoEnNubefact: esDocumentoNoEncontrado(resultado), respuesta };
    }
    const estadoProveedor = mapearEstadoProveedor(resultado, 'FACTURACION');
    const anuladaPorProveedor = respuesta.anulado === true || respuesta.anulado === 'true';
    const estadoPersistido = estadoProveedor === 'ERROR'
        ? facturacion.estado
        : (anuladaPorProveedor ? 'ANULADO' : estadoProveedor);
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        await finalizarOperacion(client, operacionId, resultado, respuesta);
        const actualizada = await client.query(`UPDATE fg_facturacion SET estado=$2,
            aceptada_sunat=CASE WHEN $2 IN ('ACEPTADO','ANULADO') THEN TRUE WHEN $2='RECHAZADO' THEN FALSE ELSE aceptada_sunat END,
            sunat_description=$3, sunat_responsecode=$4, sunat_soap_error=$5,
            enlace_pdf=COALESCE($6,enlace_pdf), enlace_xml=COALESCE($7,enlace_xml),
            enlace_cdr=COALESCE($8,enlace_cdr), respuesta_proveedor=$9::jsonb,
            fecha_aceptacion=CASE WHEN $2 IN ('ACEPTADO','ANULADO') THEN COALESCE(fecha_aceptacion,CURRENT_TIMESTAMP) ELSE fecha_aceptacion END,
            usuario_modificacion=$10, fecha_modificacion=CURRENT_TIMESTAMP
            WHERE id=$1 AND (estado IN ('PENDIENTE','PENDIENTE_SUNAT','ERROR') OR $2='ANULADO')
            RETURNING id`, [
            facturacion.id, estadoPersistido,
            respuesta.sunat_description || respuesta.errors || resultado.reason || null,
            respuesta.sunat_responsecode || null,
            respuesta.sunat_soap_error || resultado.error || null,
            respuesta.enlace_del_pdf || respuesta.enlace_pdf || respuesta.enlace || null,
            respuesta.enlace_del_xml || respuesta.enlace_xml || null,
            respuesta.enlace_del_cdr || respuesta.enlace_cdr || null,
            JSON.stringify(respuesta), userContext.username
        ]);
        if (actualizada.rowCount > 0 && estadoPersistido === 'ACEPTADO' && facturacion.operacion_id) {
            await client.query(`UPDATE fg_operacion_comercial
                SET estado='FACTURADO', usuario_modificacion=$2,
                    fecha_modificacion=CURRENT_TIMESTAMP
                WHERE id=$1`, [facturacion.operacion_id, userContext.username]);
        }
        await client.query('COMMIT');
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
    return { estado: resultado.status, respuesta };
};

const obtenerObjetivoAnulacion = async (client, facturacion, tipoDocumento, documentoId) => {
    const tipo = String(tipoDocumento || 'FACTURACION').trim().toUpperCase();
    if (tipo === 'FACTURACION') return {
        tipo, tabla: 'fg_facturacion', fk: 'facturacion_id', row: facturacion,
        tipoComprobante: facturacion.tipo_comprobante === 'FACTURA' ? 1 : 2,
        prefijo: 'F'
    };
    const notaTipo = tipo === 'CREDITO' ? 'CREDITO' : tipo === 'DEBITO' ? 'DEBITO' : null;
    if (!notaTipo) throw errorNegocio('TIPO_DOCUMENTO_ANULACION_INVALIDO');
    const meta = TIPOS[notaTipo];
    const result = await client.query(`SELECT * FROM ${meta.tabla} WHERE id=$1 AND facturacion_id=$2 FOR UPDATE`, [documentoId, facturacion.id]);
    if (result.rowCount === 0) throw errorNegocio('NOTA_NO_ENCONTRADA', 404);
    return { tipo: notaTipo, tabla: meta.tabla, fk: meta.fk, row: result.rows[0], tipoComprobante: meta.comprobante, prefijo: notaTipo === 'CREDITO' ? 'C' : 'D' };
};

const validarPlazoAnulacion = async (client, objetivo) => {
    if (objetivo.tipo === 'FACTURACION') {
        exigirVentanaDiaFiscal(objetivo.row.fecha_documento_fiscal_dia || objetivo.row.fecha_documento, 'ANULAR');
        return;
    }
    // Las anulaciones de documentos derivados conservan su control temporal actual.
    const result = objetivo.tipo === 'FACTURACION'
        ? await client.query(`
            SELECT MIN(fecha_creacion) AS fecha_emision,
                   clock_timestamp() >= MIN(fecha_creacion)
                   AND clock_timestamp() < MIN(fecha_creacion) + INTERVAL '24 hours' AS vigente
            FROM fg_facturacion_intento WHERE facturacion_id = $1
        `, [objetivo.row.id])
        : await client.query(`
            SELECT fecha_creacion AS fecha_emision,
                   clock_timestamp() >= fecha_creacion
                   AND clock_timestamp() < fecha_creacion + INTERVAL '24 hours' AS vigente
            FROM ${objetivo.tabla} WHERE id = $1
        `, [objetivo.row.id]);
    if (!result.rows[0]?.vigente) throw errorNegocio('PLAZO_ANULACION_VENCIDO', 409);
};

const generarAnulacionConAcceso = async (referenciaId, data, userContext, dependencies, validarAcceso) => {
    const client = await db.connect();
    let reserva;
    try {
        await client.query('BEGIN');
        // La autorización se valida dentro de la misma transacción y antes de
        // consultar el comprobante. De este modo ninguna ruta (certificados o
        // ventas de chips) puede iniciar una baja confiando sólo en React.
        await validarPermisoAnulacionComprobante(client, userContext);
        const motivo = String(data.motivo || '').trim();
        if (!motivo || motivo.length > 100) throw errorNegocio('MOTIVO_ANULACION_INVALIDO');
        const facturacion = await validarAcceso(client, referenciaId, userContext, true);
        const autorizacionInventario = validarAcceso === validarAccesoFacturacionOperacion
            ? await dependencies.autorizarSolicitudInventario(client, facturacion)
            : null;
        if (autorizacionInventario) {
            const notas = await client.query(`
                SELECT 1 FROM fg_credito WHERE facturacion_id = $1 AND estado NOT IN ('RECHAZADO', 'ANULADO')
                LIMIT 1
            `, [facturacion.id]);
            if (notas.rowCount) throw errorNegocio('OPERACION_FISCAL_INCOMPATIBLE', 409);
        }
        await require('./faregas-certificado-esquela.service').exigirNoReemplazado(client, facturacion.certificado_id);
        await validarImporteAnulacionCertificado(client, facturacion, 'GENERAR_ANULACION_FISCAL');
        await validarSinAnulacionActiva(client, facturacion.id);
        const objetivo = await obtenerObjetivoAnulacion(client, facturacion, data.tipoDocumento, data.documentoId);
        // La ventana operativa FAREGAS sigue siendo de 24 h. La elegibilidad
        // fiscal de la baja (7 días calendario) la decide el resolvedor.
        await validarPlazoAnulacion(client, objetivo);
        const tipoComprobante = objetivo.tipo === 'FACTURACION' ? facturacion.tipo_comprobante : objetivo.tipo;
        const resolucion = resolverOperacionFiscal({
            documento: {
                ...objetivo.row,
                tipoComprobante,
                estado: objetivo.row.estado,
                aceptadaSunat: objetivo.row.aceptada_sunat,
                fechaEmision: objetivo.row.fecha_documento || objetivo.row.fecha_creacion || facturacion.fecha_documento,
                fechaAceptacion: objetivo.row.fecha_aceptacion,
                enlaceCdr: objetivo.row.enlace_cdr,
                importeTotal: objetivo.row.importe_total,
                entorno: facturacion.entorno_facturador,
                proveedor: facturacion.proveedor
            },
            estadoProveedor: objetivo.row.estado,
            operacionesPrevias: [],
            totalNotasPrevias: 0
        });
        if (resolucion.resultado === RESULTADOS_RESOLUCION_FISCAL.YA_ANULADO) {
            throw errorNegocio('DOCUMENTO_YA_ANULADO', 409, { resolucion });
        }
        if (resolucion.resultado !== RESULTADOS_RESOLUCION_FISCAL.BAJA_ELEGIBLE) {
            throw errorNegocio('DOCUMENTO_NO_ANULABLE', 409, { resolucion });
        }
        const configuracion = await nubefactConfigService.resolverParaPlanta(facturacion.planta_key, client);
        if (modoDemoCompartido()) {
            if (objetivo.tipo === 'DEBITO') throw errorNegocio('NUBEFACT_DEMO_DOCUMENTO_NO_AUTORIZADO', 503);
            await validarContextoDemoRelacionado(
                client,
                facturacion,
                configuracion,
                objetivo.tipo === 'CREDITO' ? objetivo.row : null
            );
        }
        const codigoUnico = crearCodigoUnico(objetivo.row.id, `FGA${objetivo.prefijo}`);
        // Reenvío de una baja que el proveedor no llegó a registrar: es la misma, con el mismo código único. No se crea otra.
        const insert = dependencies.reenviarAnulacionId ? await client.query(`
            UPDATE fg_documento_anulacion SET estado = 'PENDIENTE', motivo = $3, intentos = intentos + 1, fecha_ultimo_intento = CURRENT_TIMESTAMP,
                   usuario_modificacion = $4, fecha_modificacion = CURRENT_TIMESTAMP
            WHERE id = $1 AND ${objetivo.fk} = $2 AND estado IN ('ERROR', 'RECHAZADO') AND ticket_sunat IS NULL RETURNING *
        `, [dependencies.reenviarAnulacionId, objetivo.row.id, motivo, userContext.username]) : await client.query(`
            INSERT INTO fg_documento_anulacion
                (${objetivo.fk}, motivo, codigo_unico, estado, intentos,
                 fecha_ultimo_intento, usuario_creacion)
            VALUES ($1,$2,$3,'PENDIENTE',1,CURRENT_TIMESTAMP,$4) RETURNING *
        `, [objetivo.row.id, motivo, codigoUnico, userContext.username]);
        const anulacion = insert.rows[0];
        if (!anulacion) throw errorNegocio('ANULACION_ACTIVA', 409);
        const payload = {
            tipoDeComprobante: objetivo.tipoComprobante,
            serie: objetivo.row.serie,
            numero: objetivo.row.numero,
            motivo,
            codigoUnico
        };
        const operacionId = await registrarOperacion(client, {
            referencia: { anulacion_id: anulacion.id }, operacion: 'ANULAR', numeroIntento: Number(anulacion.intentos || 1),
            estado: 'PENDIENTE', solicitud: payload, username: userContext.username
        });
        if (autorizacionInventario) await autorizacionInventario.registrarReserva(Number(anulacion.id));
        await client.query('COMMIT');
        reserva = { facturacion, objetivo, anulacion, payload, operacionId, credentials: configuracion.credentials };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }

    const proveedor = dependencies.nubefactService || nubefactService;
    let resultado = await proveedor.generarAnulacion(reserva.payload, { credentials: reserva.credentials });
    resultado = await recuperarResultadoIncierto({
        resultado,
        consultar: proveedor.consultarAnulacion?.bind(proveedor),
        payload: {
            tipoDeComprobante: reserva.objetivo.tipoComprobante,
            serie: reserva.objetivo.row.serie,
            numero: reserva.objetivo.row.numero
        },
        credentials: reserva.credentials
    });
    return completarAnulacion(reserva, resultado, userContext);
};

exports.generarAnulacion = async (certificadoId, data, userContext, dependencies = {}) =>
    generarAnulacionConAcceso(certificadoId, data, userContext, dependencies, validarAccesoFacturacion);

exports.generarAnulacionOperacion = async (operacionId, data, userContext, dependencies = {}) => {
    if (typeof dependencies.autorizarSolicitudInventario !== 'function') {
        throw errorNegocio('SOLICITUD_FISCAL_REQUERIDA', 403);
    }
    return generarAnulacionConAcceso(operacionId, { motivo: data.motivo }, userContext, dependencies, validarAccesoFacturacionOperacion);
};

const completarAnulacion = async (reserva, resultado, userContext, { esConsulta = false } = {}) => {
    const respuesta = limpiarRespuestaProveedor(resultado.data) || {};
    // Una baja ya enviada conserva su ticket y su estado si NubeFact no encuentra el documento o no responde.
    if (esConsulta && conservarEstadoTrasConsulta(reserva.anulacion, resultado)) {
        await finalizarOperacion(db, reserva.operacionId, resultado, respuesta);
        return {
            id: Number(reserva.anulacion.id), estado: reserva.anulacion.estado, ticketSunat: reserva.anulacion.ticket_sunat || null,
            respuesta, anulacionFiscalConfirmada: reserva.anulacion.estado === 'ACEPTADO',
            noEncontradoEnNubefact: esDocumentoNoEncontrado(resultado)
        };
    }
    const esVenta = !reserva.facturacion.certificado_id && reserva.objetivo.tipo === 'FACTURACION';
    const estado = esVenta && esResultadoInciertoProveedor(resultado)
        ? 'PENDIENTE' : mapearEstadoProveedor(resultado, 'DOCUMENTO_RELACIONADO');
    // Baja: confirmación fiscal definitiva => estado ACEPTADO (anulado SUNAT).
    // PENDIENTE / RECHAZADO / ERROR => NO anular certificado.
    const anulacionFiscalConfirmada = estado === 'ACEPTADO';
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        if (esVenta) {
            const actual = await client.query('SELECT estado FROM fg_documento_anulacion WHERE id = $1 FOR UPDATE', [reserva.anulacion.id]);
            if (actual.rows[0]?.estado === 'ACEPTADO') {
                await finalizarOperacion(client, reserva.operacionId, resultado, respuesta);
                await client.query('COMMIT');
                return { id: Number(reserva.anulacion.id), estado: 'ACEPTADO', anulacionFiscalConfirmada: true };
            }
        }
        await client.query(`UPDATE fg_documento_anulacion SET estado=$2,
            ticket_sunat=$3, aceptada_sunat=$4, sunat_description=$5,
            sunat_responsecode=$6, sunat_soap_error=$7, enlace_pdf=$8,
            enlace_xml=$9, enlace_cdr=$10, respuesta_proveedor=$11::jsonb,
            fecha_aceptacion=CASE WHEN $4 THEN CURRENT_TIMESTAMP ELSE fecha_aceptacion END,
            usuario_modificacion=$12, fecha_modificacion=CURRENT_TIMESTAMP WHERE id=$1`, [
            reserva.anulacion.id, estado, respuesta.sunat_ticket_numero || null,
            mapearAceptacionSunat(resultado), respuesta.sunat_description || respuesta.errors || resultado.reason || null,
            respuesta.sunat_responsecode || null, respuesta.sunat_soap_error || resultado.error || null,
            respuesta.enlace_del_pdf || respuesta.enlace || null, respuesta.enlace_del_xml || null,
            respuesta.enlace_del_cdr || null, JSON.stringify(respuesta), userContext.username
        ]);
        await finalizarOperacion(client, reserva.operacionId, resultado, respuesta);
        if (anulacionFiscalConfirmada) {
            await client.query(`UPDATE ${reserva.objetivo.tabla} SET estado='ANULADO',
                usuario_modificacion=$2, fecha_modificacion=CURRENT_TIMESTAMP WHERE id=$1`, [reserva.objetivo.row.id, userContext.username]);
            if (esVenta) {
                await inventarioCantidadService.regularizarVentaAnulada(client, {
                    operacionId: reserva.facturacion.operacion_id,
                    anulacionId: reserva.anulacion.id,
                    username: userContext.username
                });
            }
            if (reserva.facturacion?.certificado_id) {
                const certificadoId = Number(reserva.facturacion.certificado_id);
                // Baja = anulación TOTAL del comprobante: anula SOLO el certificado
                // directamente ligado a ESTA facturación (f.certificado_id).
                // Certificados de la misma operación agrupada, otro cliente/placa o
                // sin vínculo directo NO se tocan. No se busca por operacion_id.
                await client.query(`
                    UPDATE fg_certificado
                    SET estado = 'ANULADO',
                        fecha_anulacion = COALESCE(fecha_anulacion, CURRENT_TIMESTAMP),
                        motivo_anulacion = COALESCE(motivo_anulacion, $2),
                        usuario_anulacion = COALESCE(usuario_anulacion, $3),
                        usuario_modificacion = $3,
                        fecha_modificacion = CURRENT_TIMESTAMP
                    WHERE id = $1 AND estado = 'EMITIDO'
                `, [
                    certificadoId,
                    respuesta.sunat_description || 'Anulación fiscal confirmada (baja aceptada).',
                    userContext.username
                ]);
            }
        }
        if (esVenta && ['ACEPTADO', 'RECHAZADO', 'ERROR'].includes(estado)) {
            const estadoSolicitud = estado === 'ACEPTADO' ? 'COMPLETADA' : 'REQUIERE_INTERVENCION';
            const resultadoFiscal = JSON.stringify({
                tipoOperacion: 'COMUNICACION_BAJA', anulacionId: Number(reserva.anulacion.id), estado,
                aceptadaSunat: mapearAceptacionSunat(resultado)
            });
            await client.query(`
                WITH previa AS (
                    SELECT id, estado FROM fg_solicitud_operacion
                    WHERE facturacion_id = $1 AND certificado_id IS NULL
                      AND tipo_operacion = 'ANULAR_COMPROBANTE'
                      AND datos_propuestos->>'origen' = 'VENTA_INVENTARIO'
                      AND resultado_fiscal->>'anulacionId' = $2::text
                      AND estado IN ('EN_EJECUCION', 'REQUIERE_INTERVENCION')
                      AND resultado_fiscal IS DISTINCT FROM $4::jsonb
                    FOR UPDATE
                ), solicitud AS (
                    UPDATE fg_solicitud_operacion s
                    SET estado = $3, resultado_fiscal = $4::jsonb, version = s.version + 1,
                        fecha_modificacion = CURRENT_TIMESTAMP
                    FROM previa WHERE s.id = previa.id
                    RETURNING s.id, previa.estado AS estado_anterior
                )
                INSERT INTO fg_solicitud_operacion_evento
                    (solicitud_id, tipo_evento, estado_anterior, estado_posterior, usuario_responsable, metadatos)
                SELECT id, 'ANULACION_VENTA_PROCESADA', estado_anterior, $3, $5, $4::jsonb FROM solicitud
            `, [reserva.facturacion.id, reserva.anulacion.id, estadoSolicitud, resultadoFiscal, userContext.username]);
        }
        await client.query('COMMIT');
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
    return { id: Number(reserva.anulacion.id), estado, ticketSunat: respuesta.sunat_ticket_numero || null, respuesta, anulacionFiscalConfirmada };
};

const consultarAnulacionConAcceso = async (referenciaId, anulacionId, userContext, dependencies, validarAcceso) => {
    const facturacion = await validarAcceso(db, referenciaId, userContext);
    const result = await db.query(`SELECT * FROM fg_documento_anulacion
        WHERE id=$1 AND (facturacion_id=$2 OR credito_id IN (SELECT id FROM fg_credito WHERE facturacion_id=$2)
          OR debito_id IN (SELECT id FROM fg_debito WHERE facturacion_id=$2))`, [anulacionId, facturacion.id]);
    if (result.rowCount === 0) throw errorNegocio('ANULACION_NO_ENCONTRADA', 404);
    const anulacion = result.rows[0];
    if (validarAcceso === validarAccesoFacturacionOperacion && anulacion.estado === 'ACEPTADO') {
        return { id: Number(anulacion.id), estado: anulacion.estado, anulacionFiscalConfirmada: true };
    }
    const objetivo = anulacion.facturacion_id
        ? await obtenerObjetivoAnulacion(db, facturacion, 'FACTURACION')
        : anulacion.credito_id
            ? await obtenerObjetivoAnulacion(db, facturacion, 'CREDITO', anulacion.credito_id)
            : await obtenerObjetivoAnulacion(db, facturacion, 'DEBITO', anulacion.debito_id);
    const configuracion = await nubefactConfigService.resolverParaPlanta(facturacion.planta_key);
    if (modoDemoCompartido()) {
        if (objetivo.tipo === 'DEBITO') throw errorNegocio('NUBEFACT_DEMO_DOCUMENTO_NO_AUTORIZADO', 503);
        await validarContextoDemoRelacionado(
            db,
            facturacion,
            configuracion,
            objetivo.tipo === 'CREDITO' ? objetivo.row : null
        );
    }
    const payload = { tipoDeComprobante: objetivo.tipoComprobante, serie: objetivo.row.serie, numero: objetivo.row.numero };
    const operacionId = await registrarOperacion(db, {
        referencia: { anulacion_id: anulacion.id }, operacion: 'CONSULTAR_ANULACION',
        numeroIntento: Number(anulacion.intentos || 0) + 1, estado: 'PENDIENTE',
        solicitud: payload, username: userContext.username
    });
    const proveedor = dependencies.nubefactService || nubefactService;
    const resultado = await proveedor.consultarAnulacion(payload, { credentials: configuracion.credentials });
    return completarAnulacion({ facturacion, objetivo, anulacion, payload, operacionId }, resultado, userContext, { esConsulta: true });
};

exports.consultarAnulacion = async (certificadoId, anulacionId, userContext, dependencies = {}) =>
    consultarAnulacionConAcceso(certificadoId, anulacionId, userContext, dependencies, validarAccesoFacturacion);

exports.consultarAnulacionOperacion = async (operacionId, anulacionId, userContext, dependencies = {}) =>
    consultarAnulacionConAcceso(operacionId, anulacionId, userContext, dependencies, validarAccesoFacturacionOperacion);

exports._private = {
    validarDatosNota,
    validarPermisoNotaCredito,
    validarPermisoAnulacionComprobante,
    reservarSerieNota,
    registrarOperacion,
    finalizarOperacion,
    recuperarResultadoIncierto,
    buscarNotaIdempotente,
    resolverAccionReintentoNota,
    esMarcadorColaNotaSinDocumento,
    esResultadoInciertoProveedor,
    completarNota,
    completarAnulacion,
    esTotalNotaCreditoIgualComprobante,
    validarSinAnulacionActiva,
    validarPlazoAnulacion,
    normalizarTipoNota,
    errorNegocio
};

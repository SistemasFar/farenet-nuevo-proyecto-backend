const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const db = require('../../../config/database');
const integrationsConfig = require('../../../config/integrations.config');
const authService = require('./faregas-auth.service');
const tarifasService = require('./faregas-tarifas.service');
const { cargarContextoPermisosFaregas, tienePermisoFaregas } = require('./faregas-autorizacion-permisos.service');
const { modoDemoCompartido } = require('./faregas-nubefact-demo.policy');
const { esDemoGeneradoPorNubefact, esDocumentoBaseOperable } = require('./faregas-documento-tributario-policy');
const { nombreComprobante, nombreEsquela } = require('./faregas-nombre-archivo.service');

/**
 * Certificación por esquela.
 *
 * Un vehículo cuya inspección fue observada o desaprobada regresa después de subsanar. Su operación original ya
 * fue cobrada y tiene comprobante, así que el certificado nuevo se emite sin cobro ni comprobante nuevos, con el
 * comprobante original como sustento. Reglas:
 *  - La operación original es un certificado emitido o un borrador cobrado que no llegó a emitirse (FAREGAS no
 *    guarda un resultado "desaprobado": la verificación NO CUMPLE impide emitir y el borrador vence a las 24 h).
 *  - El comprobante original debe estar vigente: sin baja, sin nota de crédito total y con el cobro completo.
 *  - El certificado nuevo usa la emisión existente: número propio del DG de la sede de emisión, hoja y sticker.
 *    No consume otro chip: conserva el de la operación original.
 *  - El backend decide por la relación persistida en fg_certificado_esquela, nunca por un indicador del cliente.
 */

const PERMISOS = Object.freeze({
    REGISTRAR: 'FAREGAS_ESQUELA_REGISTRAR',
    EMITIR: 'FAREGAS_ESQUELA_EMITIR',
    DOCUMENTOS: 'FAREGAS_ESQUELA_DOCUMENTOS',
    HISTORIAL: 'FAREGAS_ESQUELA_HISTORIAL'
});
const TIPO_SOLICITUD = 'CERTIFICACION_ESQUELA';
/** Número de operación de esquela, asignado automáticamente a partir del registro. */
const numeroOperacionEsquela = (id) => `ESQ-${String(id).padStart(6, '0')}`;
const TAMANO_MAXIMO = 10 * 1024 * 1024;
const VIGENCIA_BORRADOR_MS = 24 * 60 * 60 * 1000;

const MENSAJES = Object.freeze({
    ESQUELA_NO_INSTALADA: 'La certificación por esquela requiere aplicar la migración FAREGAS 019.',
    ESQUELA_PERMISO_DENEGADO: 'Su perfil no tiene permiso para esta operación de certificación por esquela.',
    ESQUELA_CRITERIO_REQUERIDO: 'Ingrese el código del certificado anterior o la placa del vehículo.',
    ESQUELA_PLACA_REQUERIDA: 'Ingrese la placa del vehículo que regresa a la reinspección.',
    ESQUELA_MOTIVO_REQUERIDO: 'Indique el motivo u observaciones de la reinspección (máximo 500 caracteres).',
    ORIGEN_NO_ENCONTRADO: 'No se encontró un certificado ni una operación con ese código o placa.',
    ORIGEN_SEDE_NO_AUTORIZADA: 'La operación original pertenece a una sede que no tiene asignada.',
    ORIGEN_PLACA_DIFERENTE: 'La placa ingresada no coincide con la placa de la operación original.',
    ORIGEN_ANULADO: 'La operación original está anulada. No admite certificación por esquela.',
    ORIGEN_BORRADOR_VIGENTE: 'La operación original todavía está en borrador vigente: continúe ese mismo certificado.',
    ORIGEN_SIN_COBRO: 'La operación original no tiene cobro ni comprobante. No hay sustento financiero para una reinspección sin costo.',
    ORIGEN_YA_REEMPLAZADO: 'Este registro ya fue atendido por una certificación por esquela emitida. Busque el certificado que lo reemplazó.',
    ESQUELA_EN_CURSO: 'Ya existe una certificación por esquela en curso para este registro.',
    COMPROBANTE_INEXISTENTE: 'La operación original no tiene un comprobante electrónico asociado.',
    COMPROBANTE_NO_VALIDO: 'El comprobante original no está aceptado o generado completamente por el facturador.',
    COMPROBANTE_ANULADO: 'El comprobante original fue anulado o tiene una baja en trámite.',
    COMPROBANTE_NOTA_CREDITO_TOTAL: 'El comprobante original fue revertido con una nota de crédito total.',
    COMPROBANTE_NOTA_CREDITO_EN_TRAMITE: 'El comprobante original tiene una nota de crédito en trámite.',
    COMPROBANTE_SOLICITUD_ACTIVA: 'La operación original tiene una solicitud de anulación o rectificación en curso.',
    COMPROBANTE_ENTORNO_DISTINTO: 'El comprobante original no pertenece al entorno de facturación activo (DEMO o producción).',
    PAGO_NO_VALIDO: 'La operación original no tiene un pago completo y válido (saldo pendiente o crédito sin cancelar).',
    ORIGEN_CORTESIA: 'La operación original fue una cortesía sin cobro: no hay importe que respalde la reinspección.',
    TARIFA_NO_DISPONIBLE_SEDE: 'El servicio de la operación original no está habilitado en su sede activa.',
    ESQUELA_MODALIDAD_DESCONOCIDA: 'No se pudo recuperar la modalidad (INICIAL o ANUAL) de la operación original: ni su certificado ni su servicio la registran.',
    ESQUELA_MODALIDAD_DISTINTA: 'La modalidad de la reinspección debe ser la misma de la operación original.',
    ESQUELA_NO_ENCONTRADA: 'El certificado no corresponde a una certificación por esquela.',
    ESQUELA_NO_EDITABLE: 'La certificación por esquela ya no está en borrador.',
    ESQUELA_BORRADOR_VENCIDO: 'El borrador de la certificación por esquela venció. Inicie una nueva desde Nuevo Certificado.',
    ESQUELA_DOCUMENTO_REQUERIDO: 'Adjunte el documento de esquela (PDF, DOC o DOCX) antes de emitir.',
    ESQUELA_DOCUMENTO_INVALIDO: 'El documento debe ser PDF, DOC o DOCX válido, de hasta 10 MB y sin macros.',
    ESQUELA_DOCUMENTO_NO_ENCONTRADO: 'El documento de esquela no existe.',
    ESQUELA_SIN_COBRO: 'La certificación por esquela no admite pagos, comprobantes ni facturación: se respalda en el comprobante original.',
    ESQUELA_EMISION_DEDICADA: 'Este certificado es una certificación por esquela: se emite desde su etapa "Emisión del certificado".',
    CERTIFICADO_REEMPLAZADO_POR_ESQUELA: 'El certificado fue reemplazado por una certificación por esquela. No admite anulación ni nota de crédito; sus documentos e historial siguen disponibles.',
    ESQUELA_OBSERVACION_REQUERIDA: 'Describa el resultado desaprobado de la reinspección (máximo 500 caracteres).'
});

const errorNegocio = (code, statusCode = 409, detalles) => Object.assign(new Error(MENSAJES[code] || code), { code, statusCode, detalles });

const normalizarPlaca = (valor) => String(valor || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const texto = (valor, max) => {
    const limpio = String(valor ?? '').trim();
    return limpio && limpio.length <= max ? limpio : null;
};
const numero = (valor) => (valor === null || valor === undefined ? null : Number(valor));

let instalada = null;
const tablasInstaladas = async (queryable = db) => {
    if (instalada === true) return true;
    const { rows: [fila] } = await queryable.query(`SELECT to_regclass('public.fg_certificado_esquela') IS NOT NULL
        AND to_regclass('public.fg_certificado_esquela_documento') IS NOT NULL AS ok`);
    instalada = fila?.ok === true ? true : null;
    return fila?.ok === true;
};
const exigirInstalada = async (queryable) => {
    if (!await tablasInstaladas(queryable)) throw errorNegocio('ESQUELA_NO_INSTALADA', 503);
};

const contextoPermisos = (queryable, user) => cargarContextoPermisosFaregas(queryable, user?.username);
const exigirPermiso = async (queryable, user, ...claves) => {
    const { permisos, usuario } = await contextoPermisos(queryable, user);
    if (!claves.some((clave) => tienePermisoFaregas(permisos, clave))) throw errorNegocio('ESQUELA_PERMISO_DENEGADO', 403);
    return { permisos, perfilId: usuario.perfil_id };
};
const exigirSede = async (user, perfilId, plantaKey, queryable = db) => {
    if (!await authService.validarAccesoPlanta(user.username, perfilId || user.perfil_id, plantaKey, queryable)) {
        throw errorNegocio('ORIGEN_SEDE_NO_AUTORIZADA', 403);
    }
};

/** Relación de esquela de un certificado nuevo, o null. Con `bloquear` toma la fila para actualizarla. */
const relacionPorCertificado = async (queryable, certificadoId, bloquear = false) => {
    if (!await tablasInstaladas(queryable)) return null;
    const { rows: [fila] } = await queryable.query(
        `SELECT * FROM fg_certificado_esquela WHERE certificado_id = $1${bloquear ? ' FOR UPDATE' : ''}`, [certificadoId]);
    return fila || null;
};

/** Certificado emitido por esquela que reemplazó a este, o null. Un intento en borrador, desaprobado o anulado no reemplaza. */
const reemplazoVigente = async (queryable, certificadoId) => {
    if (!certificadoId || !await tablasInstaladas(queryable)) return null;
    const { rows: [fila] } = await queryable.query(
        `SELECT e.certificado_id, n.numero_certificado
         FROM fg_certificado_esquela e JOIN fg_certificado n ON n.id = e.certificado_id
         WHERE e.origen_certificado_id = $1 AND e.estado = 'EMITIDO'
         ORDER BY e.id DESC LIMIT 1`, [certificadoId]);
    return fila ? { certificadoId: Number(fila.certificado_id), numero: fila.numero_certificado || null } : null;
};

/** Regla única: un certificado reemplazado por esquela conserva su comprobante y no admite anulación ni nota de crédito. */
const exigirNoReemplazado = async (queryable, certificadoId) => {
    const reemplazo = await reemplazoVigente(queryable, certificadoId);
    if (reemplazo) {
        throw errorNegocio('CERTIFICADO_REEMPLAZADO_POR_ESQUELA', 409, {
            certificadoReemplazanteId: reemplazo.certificadoId, certificadoReemplazante: reemplazo.numero
        });
    }
};

const esCertificadoEsquela = async (queryable, certificadoId) => Boolean(await relacionPorCertificado(queryable, certificadoId));

// --- Búsqueda y elegibilidad ----------------------------------------------------------------------

/** Identificador interno del registro buscado: por número de certificado (vigente o reemplazado) o por operación. */
const resolverOrigen = async (queryable, { numeroCertificado, operacionId, placa }) => {
    const numeroBuscado = String(numeroCertificado || '').trim().toUpperCase();
    if (numeroBuscado) {
        const { rows: [porNumero] } = await queryable.query(`
            SELECT id FROM (
                SELECT id, ciclo_correlativo AS ciclo FROM fg_certificado WHERE UPPER(numero_certificado) = $1
                UNION ALL
                SELECT certificado_id, ciclo_anterior FROM fg_certificado_reemplazo WHERE numero_anterior = $1
            ) x ORDER BY ciclo DESC LIMIT 1`, [numeroBuscado]).catch(async (error) => {
            if (error.code !== '42P01') throw error;
            return queryable.query('SELECT id FROM fg_certificado WHERE UPPER(numero_certificado) = $1 LIMIT 1', [numeroBuscado]);
        });
        return porNumero ? Number(porNumero.id) : null;
    }
    const id = String(operacionId || '').trim().replace(/^(?:OP\.?\s*)?#?/i, '');
    if (!id && String(placa || '').trim()) {
        // Búsqueda solo por placa: la última operación con certificado emitido o
        // con comprobante. Así se recupera internamente la operación original.
        const placaNormalizada = String(placa).toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (!placaNormalizada) return null;
        const { rows: [porPlaca] } = await queryable.query(`
            SELECT c.id
            FROM fg_certificado c
            JOIN fg_certificado_vehiculo v ON v.certificado_id = c.id
            WHERE regexp_replace(UPPER(COALESCE(v.placa, '')), '[^A-Z0-9]', '', 'g') = $1
              AND c.estado <> 'ANULADO'
              AND (c.estado = 'EMITIDO' OR EXISTS (SELECT 1 FROM fg_facturacion f WHERE f.certificado_id = c.id))
            ORDER BY (c.estado = 'EMITIDO') DESC, c.id DESC
            LIMIT 1`, [placaNormalizada]);
        return porPlaca ? Number(porPlaca.id) : null;
    }
    if (!/^[1-9][0-9]{0,15}$/.test(id)) return null;
    const { rows: [fila] } = await queryable.query('SELECT id FROM fg_certificado WHERE id = $1', [id]);
    return fila ? Number(fila.id) : null;
};

const comprobanteValido = (doc) => {
    const entorno = String(integrationsConfig.nubefact.environment || '').toUpperCase();
    if (integrationsConfig.nubefact.simulationEnabled) {
        return ['ACEPTADO', 'PENDIENTE_SUNAT'].includes(String(doc.estado || '').toUpperCase()) || esDocumentoBaseOperable(doc);
    }
    if (modoDemoCompartido()) return esDemoGeneradoPorNubefact(doc);
    if (['PRODUCCION', 'PRODUCTION'].includes(entorno)) {
        return String(doc.estado || '').toUpperCase() === 'ACEPTADO' && doc.aceptada_sunat === true;
    }
    return esDocumentoBaseOperable(doc);
};

const verificacionesNoCumplen = async (queryable, certificadoId, tipoClave) => {
    const tabla = tipoClave === 'GNV_ANUAL' ? 'fg_certificado_gnv_verificacion'
        : tipoClave === 'GLP_ANUAL' ? 'fg_certificado_glp_verificacion' : null;
    if (!tabla) return [];
    const { rows } = await queryable.query(
        `SELECT codigo, observacion FROM ${tabla} WHERE certificado_id = $1 AND cumple = FALSE ORDER BY codigo`, [certificadoId]);
    return rows;
};

const cabecera = async (queryable, certificadoId, bloquear = false) => {
    const { rows: [fila] } = await queryable.query(`
        SELECT c.id, c.estado, c.numero_certificado, c.planta_key, c.tipo_certificado_clave, c.tarifa_codigo, c.cliente_id,
               c.fecha_creacion, c.fecha_emision, c.fecha_hora_emision, c.importe_total, c.motivo_anulacion,
               (c.estado = 'BORRADOR' AND CURRENT_TIMESTAMP >= c.fecha_creacion::timestamptz + INTERVAL '24 hours') AS borrador_vencido,
               p.nombre AS sede, p.empresa_key, t.nombre AS tipo_nombre, s.nombre AS servicio_nombre, s.familia AS servicio_familia,
               s.modalidad AS servicio_modalidad, cat.nombre AS categoria_servicio, v.placa
        FROM fg_certificado c
        LEFT JOIN fg_planta p ON p.key = c.planta_key
        LEFT JOIN fg_tipo_certificado t ON t.clave = c.tipo_certificado_clave
        LEFT JOIN fg_tarifa ta ON ta.codigo = c.tarifa_codigo AND ta.planta_key = c.planta_key
        LEFT JOIN fg_servicio s ON s.id = ta.servicio_id
        LEFT JOIN fg_categoria_servicio cat ON cat.id = s.categoria_id
        LEFT JOIN fg_certificado_vehiculo v ON v.certificado_id = c.id
        WHERE c.id = $1${bloquear ? ' FOR UPDATE OF c' : ''}`, [certificadoId]);
    return fila || null;
};

// --- Servicio y modalidad heredados de la operación original ------------------------------------------

const MODALIDADES = new Set(['INICIAL', 'ANUAL']);
const modalidadValida = (valor) => {
    const m = String(valor || '').trim().toUpperCase();
    return MODALIDADES.has(m) ? m : null;
};
/** Familia técnica del tipo de certificado: define la cabecera (GLP o GNV) que lleva la modalidad. */
const familiaTecnica = (tipoCertificado) => {
    const t = String(tipoCertificado || '').trim().toUpperCase();
    if (t.startsWith('GLP')) return 'GLP';
    if (t.startsWith('GNV')) return 'GNV';
    return t === 'CONFORMIDAD' ? 'CONFORMIDAD' : null;
};

/**
 * Servicio, categoría y modalidad de la operación original, solo con datos registrados: primero la cabecera técnica
 * con la que se emitió (lo que se imprimió), después el servicio de su tarifa. Nunca se deduce del prefijo DG.
 */
const servicioOriginal = async (queryable, origenId) => {
    const { rows: [r] } = await queryable.query(`
        SELECT c.tipo_certificado_clave, c.tarifa_codigo, t.nombre AS tipo_nombre,
               g.modalidad AS glp_modalidad, v.modalidad AS gnv_modalidad,
               c.formato_datos_snapshot #>> '{certificado,modalidad}' AS modalidad_snapshot,
               s.id AS servicio_id, s.codigo AS servicio_codigo, s.nombre AS servicio_nombre, s.modalidad AS servicio_modalidad,
               cat.nombre AS categoria
        FROM fg_certificado c
        LEFT JOIN fg_tipo_certificado t ON t.clave = c.tipo_certificado_clave
        LEFT JOIN fg_certificado_glp g ON g.certificado_id = c.id
        LEFT JOIN fg_certificado_gnv v ON v.certificado_id = c.id
        LEFT JOIN fg_tarifa ta ON ta.codigo = c.tarifa_codigo AND ta.planta_key = c.planta_key
        LEFT JOIN fg_servicio s ON s.id = ta.servicio_id
        LEFT JOIN fg_categoria_servicio cat ON cat.id = s.categoria_id
        WHERE c.id = $1`, [origenId]);
    if (!r) return null;
    const familia = familiaTecnica(r.tipo_certificado_clave);
    const tecnica = familia === 'GLP' ? modalidadValida(r.glp_modalidad) : familia === 'GNV' ? modalidadValida(r.gnv_modalidad) : null;
    const delServicio = modalidadValida(r.servicio_modalidad);
    const snapshot = modalidadValida(r.modalidad_snapshot);
    const modalidad = familia === 'CONFORMIDAD' ? null : (tecnica || snapshot || delServicio);
    return {
        servicioId: r.servicio_id ? Number(r.servicio_id) : null,
        servicioCodigo: r.servicio_codigo || null,
        servicioNombre: r.servicio_nombre || r.tipo_nombre || null,
        categoria: r.categoria || null,
        tipoCertificado: r.tipo_certificado_clave,
        tarifaCodigo: r.tarifa_codigo,
        familia,
        modalidad,
        fuenteModalidad: familia === 'CONFORMIDAD' ? 'NO_APLICA'
            : tecnica || snapshot ? 'CERTIFICADO_ORIGINAL' : delServicio ? 'SERVICIO_ORIGINAL' : null
    };
};

/**
 * Deja en la cabecera técnica del borrador de esquela la modalidad de la operación original. Solo completa una
 * cabecera sin modalidad (o la crea): nunca cambia una modalidad ya registrada. Corrige los borradores que el código
 * anterior dejó con la modalidad vacía, sin borrarlos ni recrearlos.
 */
const heredarModalidad = async (queryable, certificadoId, propuesta) => {
    if (!await tablasInstaladas(queryable)) return null;
    const { rows: [rel] } = await queryable.query(`
        SELECT e.origen_certificado_id, c.tipo_certificado_clave
        FROM fg_certificado_esquela e JOIN fg_certificado c ON c.id = e.certificado_id
        WHERE e.certificado_id = $1 AND e.estado = 'BORRADOR' AND c.estado = 'BORRADOR'`, [certificadoId]);
    if (!rel) return null;
    const familia = familiaTecnica(rel.tipo_certificado_clave);
    if (familia !== 'GLP' && familia !== 'GNV') return null;
    const servicio = await servicioOriginal(queryable, rel.origen_certificado_id);
    if (!servicio?.modalidad) throw errorNegocio('ESQUELA_MODALIDAD_DESCONOCIDA');
    const enviada = modalidadValida(propuesta);
    if (propuesta && enviada !== servicio.modalidad) throw errorNegocio('ESQUELA_MODALIDAD_DISTINTA');
    const tabla = familia === 'GLP' ? 'fg_certificado_glp' : 'fg_certificado_gnv';
    await queryable.query(`
        INSERT INTO ${tabla} (certificado_id, modalidad) VALUES ($1, $2)
        ON CONFLICT (certificado_id) DO UPDATE SET modalidad = EXCLUDED.modalidad
        WHERE NULLIF(TRIM(${tabla}.modalidad), '') IS NULL`, [certificadoId, servicio.modalidad]);
    return servicio.modalidad;
};

/** Para la carga del borrador: repara la modalidad si hace falta sin impedir la lectura ante cualquier fallo. */
const asegurarModalidadBorrador = async (certificadoId) => {
    return heredarModalidad(db, certificadoId);
};

/**
 * Describe el registro buscado y decide si admite una certificación por esquela. Devuelve los datos de solo
 * lectura que la pantalla muestra y la lista de bloqueos (vacía si es elegible).
 */
const evaluarOrigen = async (queryable, origenId, { placa = null, bloquear = false } = {}) => {
    let origen = await cabecera(queryable, origenId, bloquear);
    if (!origen) throw errorNegocio('ORIGEN_NO_ENCONTRADO', 404);
    // Un intento por esquela que resultó desaprobado se atiende desde la operación que él mismo atendía.
    let relacionPropia = await relacionPorCertificado(queryable, origen.id);
    if (relacionPropia && relacionPropia.estado !== 'EMITIDO') {
        origen = await cabecera(queryable, relacionPropia.origen_certificado_id, bloquear);
        relacionPropia = await relacionPorCertificado(queryable, origen.id);
    }
    const raizId = relacionPropia ? Number(relacionPropia.raiz_certificado_id) : Number(origen.id);
    const raiz = raizId === Number(origen.id) ? origen : await cabecera(queryable, raizId, false);
    const bloqueos = [];
    const bloquearCon = (codigo, detalles) => bloqueos.push({ codigo, mensaje: MENSAJES[codigo], ...(detalles || {}) });

    if (placa !== null && normalizarPlaca(placa) !== normalizarPlaca(origen.placa)) bloquearCon('ORIGEN_PLACA_DIFERENTE');
    if (origen.estado === 'ANULADO' || raiz.estado === 'ANULADO') bloquearCon('ORIGEN_ANULADO');
    const tipoOrigen = origen.estado === 'EMITIDO' ? 'CERTIFICADO_EMITIDO' : 'OPERACION_SIN_CERTIFICADO';
    if (origen.estado === 'BORRADOR' && !origen.borrador_vencido) bloquearCon('ORIGEN_BORRADOR_VIGENTE');

    // Comprobante y cobro de la operación que respalda toda la cadena.
    const { rows: [doc] } = await queryable.query(`
        SELECT id, tipo_comprobante, serie, numero, nro_comprobante, estado, aceptada_sunat, entorno_facturador, proveedor,
               codigo_hash, enlace_pdf, enlace_xml, importe_total, nombre_razon_social, tipo_documento_cliente, nro_documento,
               condicion_pago, fecha_documento, fecha_creacion
        FROM fg_facturacion WHERE certificado_id = $1 ORDER BY id DESC LIMIT 1${bloquear ? ' FOR SHARE' : ''}`, [raizId]);
    const { rows: [orden] } = await queryable.query(
        'SELECT id, estado, importe_total, importe_pagado, saldo_pendiente, formapago_key FROM fg_orden_pago WHERE certificado_id = $1 ORDER BY id DESC LIMIT 1',
        [raizId]);
    let notasAceptadas = 0;
    let anulacion = null;
    if (!doc) {
        bloquearCon(orden ? 'COMPROBANTE_INEXISTENTE' : 'ORIGEN_SIN_COBRO');
    } else {
        if (String(doc.estado).toUpperCase() === 'ANULADO') bloquearCon('COMPROBANTE_ANULADO');
        else if (!comprobanteValido(doc)) {
            const entornoDoc = String(doc.entorno_facturador || '').toUpperCase();
            bloquearCon(modoDemoCompartido() && entornoDoc && entornoDoc !== 'DEMO' ? 'COMPROBANTE_ENTORNO_DISTINTO' : 'COMPROBANTE_NO_VALIDO');
        }
        const { rows: [baja] } = await queryable.query(`SELECT estado FROM fg_documento_anulacion
            WHERE facturacion_id = $1 AND estado IN ('BORRADOR', 'PENDIENTE', 'ACEPTADO') ORDER BY id DESC LIMIT 1`, [doc.id]);
        anulacion = baja?.estado || null;
        if (baja && !bloqueos.some((b) => b.codigo === 'COMPROBANTE_ANULADO')) bloquearCon('COMPROBANTE_ANULADO');
        const { rows: [notas] } = await queryable.query(`
            SELECT COALESCE(SUM(importe_total) FILTER (WHERE estado = 'ACEPTADO'), 0)::numeric AS aceptadas,
                   COUNT(*) FILTER (WHERE estado IN ('BORRADOR', 'PENDIENTE'))::int AS en_tramite
            FROM fg_credito WHERE facturacion_id = $1`, [doc.id]);
        notasAceptadas = Number(notas?.aceptadas || 0);
        if (notasAceptadas > 0 && notasAceptadas >= Number(doc.importe_total) - 0.009) bloquearCon('COMPROBANTE_NOTA_CREDITO_TOTAL');
        else if (Number(notas?.en_tramite || 0) > 0) bloquearCon('COMPROBANTE_NOTA_CREDITO_EN_TRAMITE');
        const { rows: [activa] } = await queryable.query(`SELECT 1 FROM fg_solicitud_operacion
            WHERE (certificado_id = $1 OR facturacion_id = $2)
              AND estado IN ('PENDIENTE_APROBACION', 'APROBADA', 'EN_EJECUCION', 'REQUIERE_INTERVENCION') LIMIT 1`, [raizId, doc.id]);
        if (activa) bloquearCon('COMPROBANTE_SOLICITUD_ACTIVA');
    }
    if (doc && Number(doc.importe_total) <= 0.009) bloquearCon('ORIGEN_CORTESIA');
    else if (doc && (!orden || orden.estado !== 'PAGADO' || Number(orden.saldo_pendiente) > 0.009)) bloquearCon('PAGO_NO_VALIDO');

    // Reemplazos ya registrados para este mismo registro.
    let activaPrevia = null;
    if (await tablasInstaladas(queryable)) {
        const { rows: [previa] } = await queryable.query(`
            SELECT e.id, e.estado, e.certificado_id, c.numero_certificado, c.fecha_creacion,
                   (CURRENT_TIMESTAMP >= c.fecha_creacion::timestamptz + INTERVAL '24 hours') AS vencido
            FROM fg_certificado_esquela e JOIN fg_certificado c ON c.id = e.certificado_id
            WHERE e.origen_certificado_id = $1 AND e.estado IN ('BORRADOR', 'EMITIDO')`, [origen.id]);
        activaPrevia = previa || null;
        if (previa?.estado === 'EMITIDO') bloquearCon('ORIGEN_YA_REEMPLAZADO', { certificadoReemplazante: previa.numero_certificado });
        else if (previa && !previa.vencido) bloquearCon('ESQUELA_EN_CURSO', { certificadoId: Number(previa.certificado_id) });
    }

    const noCumplen = origen.estado === 'EMITIDO' ? [] : await verificacionesNoCumplen(queryable, origen.id, origen.tipo_certificado_clave);
    const resultadoAnterior = relacionPropia?.estado === 'EMITIDO' && origen.estado === 'EMITIDO'
        ? 'APROBADO (certificado emitido por esquela)'
        : origen.estado === 'EMITIDO' ? 'APROBADO (certificado emitido)'
            : noCumplen.length ? `DESAPROBADO: no cumple ${noCumplen.map((v) => v.codigo).join(', ')}`
                : 'SIN CERTIFICADO EMITIDO';
    const servicioHeredado = await servicioOriginal(queryable, origen.id);
    if (servicioHeredado && (servicioHeredado.familia === 'GLP' || servicioHeredado.familia === 'GNV') && !servicioHeredado.modalidad) {
        bloquearCon('ESQUELA_MODALIDAD_DESCONOCIDA');
    }
    const { rows: [titular] } = await queryable.query(
        'SELECT nombre_razon_social, tipo_documento, nro_documento FROM fg_certificado_titular WHERE certificado_id = $1 ORDER BY orden LIMIT 1',
        [origen.id]);
    const { rows: [vehiculo] } = await queryable.query(
        'SELECT placa, marca, modelo, categoria, anio_fabricacion, vin, serie_chasis, numero_motor, color FROM fg_certificado_vehiculo WHERE certificado_id = $1',
        [origen.id]);
    const { rows: [chip] } = await queryable.query(`
        SELECT ch.id, ch.numero_chip, ch.estado FROM fg_certificado_chip cc JOIN fg_chip ch ON ch.id = cc.chip_id
        WHERE cc.certificado_id = $1 LIMIT 1`, [raizId]);

    return {
        elegible: bloqueos.length === 0,
        bloqueos,
        origen: {
            certificadoId: Number(origen.id),
            operacionId: Number(origen.id),
            raizCertificadoId: raizId,
            tipoOrigen,
            estado: origen.estado,
            numeroCertificado: origen.numero_certificado || null,
            placa: origen.placa || null,
            vehiculo: vehiculo || null,
            propietario: titular || null,
            servicio: origen.servicio_nombre || origen.tipo_nombre || null,
            categoriaServicio: origen.categoria_servicio || origen.servicio_familia || null,
            tipoCertificado: origen.tipo_certificado_clave,
            tarifaCodigo: origen.tarifa_codigo,
            servicioOriginal: servicioHeredado,
            plantaKey: origen.planta_key,
            sede: origen.sede,
            empresaKey: origen.empresa_key,
            fechaOperacion: origen.fecha_hora_emision || origen.fecha_emision || origen.fecha_creacion,
            resultadoAnterior,
            verificacionesNoCumplen: noCumplen,
            chip: chip ? { id: Number(chip.id), numeroChip: chip.numero_chip, estado: chip.estado } : null,
            esquelaPrevia: activaPrevia ? { estado: activaPrevia.estado, certificadoId: Number(activaPrevia.certificado_id), vencida: activaPrevia.vencido === true } : null
        },
        comprobante: doc ? {
            facturacionId: Number(doc.id),
            tipoComprobante: doc.tipo_comprobante,
            serie: doc.serie,
            numero: numero(doc.numero),
            nroComprobante: doc.nro_comprobante,
            clienteFacturado: doc.nombre_razon_social,
            documentoCliente: [doc.tipo_documento_cliente, doc.nro_documento].filter(Boolean).join(' '),
            importeOriginal: Number(doc.importe_total),
            estadoFiscal: doc.estado,
            aceptadaSunat: doc.aceptada_sunat,
            entorno: doc.entorno_facturador || null,
            fechaDocumento: doc.fecha_documento || doc.fecha_creacion,
            anulacion,
            notasCreditoAceptadas: notasAceptadas
        } : null,
        pago: orden ? {
            ordenPagoId: Number(orden.id),
            estado: orden.estado,
            importeTotal: Number(orden.importe_total),
            importePagado: Number(orden.importe_pagado),
            saldoPendiente: Number(orden.saldo_pendiente),
            formaPago: orden.formapago_key
        } : null,
        _interno: { origen, raiz, doc, chip, activaPrevia }
    };
};

const publico = ({ _interno, ...resto }) => resto;

/** Búsqueda desde Datos Iniciales. Solo lectura. */
const buscar = async ({ numeroCertificado, operacionId, placa }, user) => {
    await exigirInstalada(db);
    const { perfilId } = await exigirPermiso(db, user, PERMISOS.REGISTRAR);
    if (!String(numeroCertificado || '').trim() && !String(operacionId || '').trim() && !String(placa || '').trim()) throw errorNegocio('ESQUELA_CRITERIO_REQUERIDO', 400);
    const origenId = await resolverOrigen(db, { numeroCertificado, operacionId, placa });
    if (!origenId) throw errorNegocio('ORIGEN_NO_ENCONTRADO', 404);
    const resultado = await evaluarOrigen(db, origenId, { placa: String(placa || '').trim() ? placa : null });
    await exigirSede(user, perfilId, resultado._interno.origen.planta_key);
    return publico(resultado);
};

// --- Alta del borrador ----------------------------------------------------------------------------

const copiarFilas = async (client, tabla, origenId, destinoId, excluir = ['certificado_id']) => {
    const { rows } = await client.query(`SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = $1 AND is_generated = 'NEVER' AND is_identity = 'NO'
          AND COALESCE(column_default, '') NOT LIKE 'nextval%'
        ORDER BY ordinal_position`, [tabla]);
    const columnas = rows.map((r) => r.column_name).filter((c) => !excluir.includes(c) && c !== 'id');
    if (!columnas.length) return;
    const lista = columnas.map((c) => `"${c}"`).join(', ');
    await client.query(`INSERT INTO ${tabla} (certificado_id, ${lista}) SELECT $2, ${lista} FROM ${tabla} WHERE certificado_id = $1`,
        [origenId, destinoId]);
};

/**
 * Abre el borrador de la certificación por esquela en la sede activa del usuario. Copia el vehículo y los
 * propietarios como punto de partida; los datos técnicos se capturan de nuevo porque son de la nueva inspección.
 */
const crear = async ({ numeroCertificado, operacionId, placa, motivo }, user) => {
    await exigirInstalada(db);
    const { perfilId } = await exigirPermiso(db, user, PERMISOS.REGISTRAR);
    if (!String(placa || '').trim()) throw errorNegocio('ESQUELA_PLACA_REQUERIDA', 400);
    const motivoLimpio = texto(motivo, 500);
    if (!motivoLimpio) throw errorNegocio('ESQUELA_MOTIVO_REQUERIDO', 400);
    const origenId = await resolverOrigen(db, { numeroCertificado, operacionId, placa });
    if (!origenId) throw errorNegocio('ORIGEN_NO_ENCONTRADO', 404);
    const plantaEmision = String(user.planta_key || '');
    await exigirSede(user, perfilId, plantaEmision);

    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const evaluacion = await evaluarOrigen(client, origenId, { placa, bloquear: true });
        const { origen, raiz, doc, chip, activaPrevia } = evaluacion._interno;
        await exigirSede(user, perfilId, origen.planta_key, client);
        if (raiz.planta_key !== origen.planta_key) await exigirSede(user, perfilId, raiz.planta_key, client);
        if (!evaluacion.elegible) {
            const [primero] = evaluacion.bloqueos;
            throw errorNegocio(primero.codigo, primero.codigo === 'ORIGEN_PLACA_DIFERENTE' ? 400 : 409, { bloqueos: evaluacion.bloqueos });
        }
        const tarifa = await tarifasService.obtenerTarifaOperativaPorCodigo(plantaEmision, origen.tarifa_codigo, client)
            .then((fila) => tarifasService.validarTarifaCertificacion(fila)).catch(() => null);
        const servicioId = evaluacion.origen.servicioOriginal?.servicioId;
        if (!tarifa || tarifa.tipo_certificado_clave !== origen.tipo_certificado_clave
            || !servicioId || Number(tarifa.servicio_id) !== servicioId) throw errorNegocio('TARIFA_NO_DISPONIBLE_SEDE');

        // Un borrador de esquela anterior que venció sin emitirse deja de estar activo; su historia se conserva.
        if (activaPrevia?.estado === 'BORRADOR' && activaPrevia.vencido) {
            await client.query(`UPDATE fg_certificado_esquela SET estado = 'ANULADO', usuario_cierre = $2, fecha_cierre = clock_timestamp(),
                resultado_observacion = 'Borrador vencido sin emitir' WHERE id = $1`, [activaPrevia.id, user.username]);
            await client.query(`UPDATE fg_certificado SET estado = 'ANULADO', motivo_anulacion = 'Borrador de esquela vencido',
                usuario_modificacion = $2, fecha_modificacion = CURRENT_TIMESTAMP WHERE id = $1 AND estado = 'BORRADOR'`,
            [activaPrevia.certificado_id, user.username]);
        }

        // Sin producto fiscal ni precio: la operación no genera cobro. El chip se conserva en la relación.
        const { rows: [nuevo] } = await client.query(`
            INSERT INTO fg_certificado (tipo_certificado_clave, tarifa_codigo, cliente_id, planta_key, numero_certificado, fecha_emision,
                estado, paso_actual, observaciones, usuario_creacion, usuario_modificacion, producto_facturacion_certificado_id,
                precio_certificado, producto_chip_id, producto_facturacion_chip_id, precio_chip, importe_total)
            VALUES ($1, $2, $3, $4, NULL, NULL, 'BORRADOR', 'DATOS_INICIALES', NULL, $5, $5, NULL, 0, NULL, NULL, 0, 0)
            RETURNING id`, [origen.tipo_certificado_clave, origen.tarifa_codigo, origen.cliente_id, plantaEmision, user.username]);
        await copiarFilas(client, 'fg_certificado_vehiculo', origen.id, nuevo.id);
        await copiarFilas(client, 'fg_certificado_titular', origen.id, nuevo.id);
        const { rows: [relacionCreada] } = await client.query(`
            INSERT INTO fg_certificado_esquela (certificado_id, origen_certificado_id, raiz_certificado_id, facturacion_id, tipo_origen,
                numero_certificado_origen, placa, planta_key, chip_id, motivo, usuario_creacion)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
        [nuevo.id, origen.id, raiz.id, doc.id, evaluacion.origen.tipoOrigen, origen.numero_certificado || null,
            normalizarPlaca(origen.placa).slice(0, 20), plantaEmision, chip?.id || null, motivoLimpio, user.username]);
        // El tipo de certificado y su modalidad se heredan de la operación original: el operador no los elige.
        await heredarModalidad(client, nuevo.id);
        await client.query('COMMIT');
        return { certificadoId: Number(nuevo.id), esquelaId: Number(relacionCreada.id), ...publico(evaluacion) };
    } catch (error) {
        await client.query('ROLLBACK');
        if (error.code === '23505' && String(error.constraint || '').includes('esquela_origen')) throw errorNegocio('ESQUELA_EN_CURSO');
        throw error;
    } finally {
        client.release();
    }
};

// --- Documento de esquela ------------------------------------------------------------------------

const FIRMA_PDF = Buffer.from('%PDF-');
const FIRMA_OLE = Buffer.from([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]);
const FIRMA_ZIP = Buffer.from([0x50, 0x4B, 0x03, 0x04]);
const MIMES = Object.freeze({
    pdf: ['application/pdf'],
    doc: ['application/msword'],
    docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document']
});
const MIME_GENERICO = new Set(['application/octet-stream', '']);

/** Nombres de las entradas de un ZIP leídos del directorio central, sin descomprimir nada. */
const entradasZip = (buffer) => {
    const fin = buffer.lastIndexOf(Buffer.from([0x50, 0x4B, 0x05, 0x06]));
    if (fin < 0 || fin + 22 > buffer.length) return null;
    const total = buffer.readUInt16LE(fin + 10);
    let posicion = buffer.readUInt32LE(fin + 16);
    const nombres = [];
    for (let i = 0; i < total; i += 1) {
        if (posicion + 46 > buffer.length || buffer.readUInt32LE(posicion) !== 0x02014b50) return null;
        const largoNombre = buffer.readUInt16LE(posicion + 28);
        const largoExtra = buffer.readUInt16LE(posicion + 30);
        const largoComentario = buffer.readUInt16LE(posicion + 32);
        nombres.push(buffer.toString('utf8', posicion + 46, posicion + 46 + largoNombre));
        posicion += 46 + largoNombre + largoExtra + largoComentario;
    }
    return nombres;
};

/**
 * Valida extensión, tipo declarado, firma real y ausencia de contenido activo. Nunca abre ni ejecuta el archivo:
 * un DOCX con proyecto VBA (docm renombrado) o un DOC con secciones de macros se rechazan.
 */
const validarDocumento = (archivo) => {
    const invalido = () => errorNegocio('ESQUELA_DOCUMENTO_INVALIDO', 400);
    if (!archivo?.buffer || !Buffer.isBuffer(archivo.buffer)) throw invalido();
    const buffer = archivo.buffer;
    const nombre = String(archivo.originalname || '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(-200);
    const extension = (nombre.match(/\.([a-z0-9]{1,5})$/i)?.[1] || '').toLowerCase();
    if (!MIMES[extension] || buffer.length === 0 || buffer.length > TAMANO_MAXIMO) throw invalido();
    const mime = String(archivo.mimetype || '').toLowerCase();
    if (!MIMES[extension].includes(mime) && !MIME_GENERICO.has(mime)) throw invalido();
    if (extension === 'pdf') {
        if (!buffer.subarray(0, 1024).includes(FIRMA_PDF) || !buffer.subarray(-2048).toString('latin1').includes('%%EOF')) throw invalido();
    } else if (extension === 'doc') {
        if (!buffer.subarray(0, 8).equals(FIRMA_OLE)) throw invalido();
        const contenido = buffer.toString('latin1');
        const utf16 = (s) => Buffer.from(s, 'utf16le').toString('latin1');
        if (['_VBA_PROJECT', 'Macros', 'VBA'].some((marca) => contenido.includes(utf16(marca)))) throw invalido();
    } else {
        if (!buffer.subarray(0, 4).equals(FIRMA_ZIP)) throw invalido();
        const nombres = entradasZip(buffer);
        if (!nombres || !nombres.includes('[Content_Types].xml') || !nombres.some((n) => n.startsWith('word/'))) throw invalido();
        if (nombres.some((n) => /vbaProject\.bin$|vbaData\.xml$|activeX|\.bin$/i.test(n) && !/^word\/media\//i.test(n))) throw invalido();
    }
    return {
        nombre: nombre || `esquela.${extension}`,
        extension,
        mime: MIMES[extension][0],
        sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
        tamano: buffer.length
    };
};

const exigirBorradorEsquela = async (client, certificadoId, user, permiso) => {
    const { perfilId } = await exigirPermiso(client, user, permiso);
    const relacion = await relacionPorCertificado(client, certificadoId, true);
    if (!relacion) throw errorNegocio('ESQUELA_NO_ENCONTRADA', 404);
    const { rows: [cert] } = await client.query(`SELECT id, estado, planta_key,
        (CURRENT_TIMESTAMP >= fecha_creacion::timestamptz + INTERVAL '24 hours') AS vencido
        FROM fg_certificado WHERE id = $1 FOR UPDATE`, [certificadoId]);
    await exigirSede(user, perfilId, cert.planta_key, client);
    if (relacion.estado !== 'BORRADOR' || cert.estado !== 'BORRADOR') throw errorNegocio('ESQUELA_NO_EDITABLE');
    if (cert.vencido) throw errorNegocio('ESQUELA_BORRADOR_VENCIDO');
    return { relacion, cert, perfilId };
};

const subirDocumento = async (certificadoId, archivo, user) => {
    await exigirInstalada(db);
    const meta = validarDocumento(archivo);
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const { relacion } = await exigirBorradorEsquela(client, certificadoId, user, PERMISOS.REGISTRAR);
        await client.query('UPDATE fg_certificado_esquela_documento SET vigente = FALSE WHERE esquela_id = $1 AND vigente', [relacion.id]);
        const { rows: [doc] } = await client.query(`
            INSERT INTO fg_certificado_esquela_documento (esquela_id, nombre_original, extension, mime, tamano, sha256, contenido, usuario)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            RETURNING id, nombre_original, extension, mime, tamano, sha256, subido_en, usuario`,
        [relacion.id, meta.nombre, meta.extension, meta.mime, meta.tamano, meta.sha256, archivo.buffer, user.username]);
        await client.query('COMMIT');
        return mapearDocumento(doc);
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
};

const mapearDocumento = (doc) => doc ? ({
    id: Number(doc.id), nombre: doc.nombre_original, extension: doc.extension, mime: doc.mime, tamano: Number(doc.tamano),
    sha256: doc.sha256, subidoEn: doc.subido_en, usuario: doc.usuario, vigente: doc.vigente !== false
}) : null;

/**
 * Descarga con permiso de documentos, o con el de registro mientras el usuario prepara su propio borrador.
 * El archivo sale siempre como adjunto: el navegador no lo interpreta.
 */
const descargarDocumento = async (documentoId, user) => {
    await exigirInstalada(db);
    if (!/^[1-9][0-9]{0,15}$/.test(String(documentoId))) throw errorNegocio('ESQUELA_DOCUMENTO_NO_ENCONTRADO', 404);
    const { permisos, usuario } = await contextoPermisos(db, user);
    const { rows: [doc] } = await db.query(`
        SELECT d.*, e.planta_key, e.estado AS estado_esquela, e.usuario_creacion, e.certificado_id,
               COALESCE(c.numero_certificado, e.numero_certificado_origen) AS numero_referencia
        FROM fg_certificado_esquela_documento d JOIN fg_certificado_esquela e ON e.id = d.esquela_id
        LEFT JOIN fg_certificado c ON c.id = e.certificado_id WHERE d.id = $1`, [documentoId]);
    if (!doc) throw errorNegocio('ESQUELA_DOCUMENTO_NO_ENCONTRADO', 404);
    const propio = doc.estado_esquela === 'BORRADOR' && doc.usuario_creacion === user.username
        && tienePermisoFaregas(permisos, PERMISOS.REGISTRAR);
    if (!propio && !tienePermisoFaregas(permisos, PERMISOS.DOCUMENTOS)) throw errorNegocio('ESQUELA_PERMISO_DENEGADO', 403);
    await exigirSede(user, usuario.perfil_id, doc.planta_key);
    return { nombre: nombreEsquela(doc.numero_referencia, doc.nombre_original), mime: doc.mime, contenido: doc.contenido, sha256: doc.sha256, certificadoId: Number(doc.certificado_id) };
};

const descargarAsociado = async (certificadoId, tipo, user) => {
    const { perfilId } = await exigirPermiso(db, user, PERMISOS.DOCUMENTOS);
    const relacion = await relacionPorCertificado(db, certificadoId);
    if (!relacion) throw errorNegocio('ESQUELA_NO_ENCONTRADA', 404);
    await exigirSede(user, perfilId, relacion.planta_key);
    const noDisponible = () => errorNegocio('ESQUELA_ARCHIVO_ASOCIADO_NO_DISPONIBLE', 404);

    if (tipo === 'adjunto') {
        const { rows: [documento] } = await db.query(
            'SELECT id FROM fg_certificado_esquela_documento WHERE esquela_id=$1 AND vigente ORDER BY id DESC LIMIT 1',
            [relacion.id]
        );
        if (!documento) throw noDisponible();
        return descargarDocumento(documento.id, user);
    }

    if (tipo === 'comprobante') {
        const { rows: [factura] } = await db.query(`
            SELECT f.id, f.planta_key, f.serie, f.numero, f.tipo_comprobante, f.ruc_emisor,
                   f.enlace_pdf, f.enlace_pdf_faregas
            FROM fg_facturacion f WHERE f.id=$1 AND f.certificado_id=$2`,
        [relacion.facturacion_id, relacion.raiz_certificado_id]);
        if (!factura) throw noDisponible();
        await exigirSede(user, perfilId, factura.planta_key);
        const proveedor = require('./faregas-descarga-nubefact.service');
        if (factura.enlace_pdf) {
            try {
                return { nombre: nombreComprobante(factura), mime: 'application/pdf',
                    contenido: await proveedor.descargarPdfNubefact(factura.enlace_pdf) };
            } catch (error) {
                if (!factura.enlace_pdf_faregas) throw error;
            }
        }
        const referencia = String(factura.numero ?? '').padStart(8, '0');
        if (!factura.enlace_pdf_faregas || !/^\d{11}$/.test(factura.ruc_emisor || '')
            || !/^[\w-]{1,16}$/.test(factura.serie || '') || !/^\d{8,}$/.test(referencia)) throw noDisponible();
        const clase = factura.tipo_comprobante === 'FACTURA' ? '01' : '03';
        const nombre = `${factura.ruc_emisor}-${clase}-${factura.serie}-${referencia}.pdf`;
        const carpeta = await fs.realpath(require('./faregas-comprobante-impreso.service').COMPROBANTES_STORAGE_PATH).catch(() => null);
        const archivo = carpeta && await fs.realpath(path.join(carpeta, nombre)).catch(() => null);
        if (!archivo || path.dirname(archivo) !== carpeta) throw noDisponible();
        const stat = await fs.stat(archivo);
        if (!stat.isFile() || stat.size > proveedor.MAX_PDF_BYTES) throw noDisponible();
        const contenido = await fs.readFile(archivo);
        if (contenido.subarray(0, 5).toString() !== '%PDF-') throw noDisponible();
        return { nombre: nombreComprobante(factura), mime: 'application/pdf', contenido };
    }

    if (tipo !== 'nuevo' && tipo !== 'anterior') throw noDisponible();
    if (tipo === 'nuevo' && relacion.estado !== 'EMITIDO') throw noDisponible();
    const id = tipo === 'nuevo' ? certificadoId : relacion.origen_certificado_id;
    const { rows: [certificado] } = await db.query(
        'SELECT numero_certificado, estado, planta_key FROM fg_certificado WHERE id=$1', [id]);
    if (!certificado) throw noDisponible();
    await exigirSede(user, perfilId, certificado.planta_key);
    const reservado = tipo === 'anterior' ? relacion.numero_certificado_origen : certificado.numero_certificado;
    if (!reservado) throw noDisponible();
    if (reservado !== certificado.numero_certificado) {
        const { rows: [version] } = await db.query(`SELECT version_anterior_id FROM fg_certificado_reemplazo
            WHERE certificado_id=$1 AND numero_anterior=$2 LIMIT 1`, [id, reservado]);
        if (!version) throw noDisponible();
        const guardado = await require('./faregas-rectificaciones.service').descargarPdfVersionRectificacion(
            id, version.version_anterior_id, user);
        return { nombre: guardado.filename, mime: 'application/pdf', contenido: await fs.readFile(guardado.pdfPath).finally(() => guardado.limpiar?.()) };
    }
    if (certificado.estado !== 'EMITIDO') throw noDisponible();
    let { html } = await require('./faregas-certificados.service').obtenerPrevisualizacion(id, user);
    const sucesor = await reemplazoVigente(db, id);
    if (sucesor) {
        // El anterior se conserva como antecedente, siempre marcado: el único documento válido es el nuevo.
        const { rows: [emision] } = await db.query('SELECT COALESCE(fecha_hora_emision, fecha_emision::timestamptz) AS fecha FROM fg_certificado WHERE id = $1', [sucesor.certificadoId]);
        html = require('./faregas-certificado-reemplazo.service').marcarReemplazado(html,
            { numeroNuevo: sucesor.numero, tipo: 'ESQUELA', registradoEn: emision.fecha });
    }
    const temporal = await require('./faregas-certificado-pdf.service').generarPdfTemporal({
        html, certificadoId: id, numeroCertificado: reservado
    });
    try {
        return { nombre: temporal.filename, mime: 'application/pdf', contenido: await fs.readFile(temporal.pdfPath) };
    } finally {
        temporal.limpiar();
    }
};

// --- Consulta ------------------------------------------------------------------------------------

/** Resumen de la esquela de un certificado nuevo, para el wizard y los detalles. Sin datos binarios. */
const resumenPorCertificado = async (certificadoId, queryable = db) => {
    const relacion = await relacionPorCertificado(queryable, certificadoId);
    if (!relacion) return null;
    const { rows: [datos] } = await queryable.query(`
        SELECT o.numero_certificado AS origen_numero, o.estado AS origen_estado, r.numero_certificado AS raiz_numero,
               f.nro_comprobante, f.tipo_comprobante, f.serie, f.numero, f.importe_total, f.estado AS estado_fiscal,
               f.nombre_razon_social, f.aceptada_sunat, f.entorno_facturador, ch.numero_chip,
               COALESCE(f.fecha_documento::text, f.fecha_creacion::text) AS fecha_documento,
               n.numero_certificado AS nuevo_numero, n.estado AS nuevo_estado, p.nombre AS sede_nombre
        FROM fg_certificado_esquela e
        JOIN fg_certificado n ON n.id = e.certificado_id
        LEFT JOIN fg_planta p ON p.key = n.planta_key
        JOIN fg_certificado o ON o.id = e.origen_certificado_id
        JOIN fg_certificado r ON r.id = e.raiz_certificado_id
        JOIN fg_facturacion f ON f.id = e.facturacion_id
        LEFT JOIN fg_chip ch ON ch.id = e.chip_id
        WHERE e.id = $1`, [relacion.id]);
    const { rows: documentos } = await queryable.query(`SELECT id, nombre_original, extension, mime, tamano, sha256, subido_en, usuario, vigente
        FROM fg_certificado_esquela_documento WHERE esquela_id = $1 ORDER BY id DESC`, [relacion.id]);
    return {
        id: Number(relacion.id),
        numeroOperacion: numeroOperacionEsquela(relacion.id),
        estado: relacion.estado,
        certificadoNuevoId: Number(certificadoId),
        certificadoNuevo: relacion.estado === 'EMITIDO' ? (datos.nuevo_numero || null) : null,
        sede: datos.sede_nombre || null,
        tipoOrigen: relacion.tipo_origen,
        origenCertificadoId: Number(relacion.origen_certificado_id),
        origenNumeroCertificado: datos.origen_numero || relacion.numero_certificado_origen || null,
        origenEstado: datos.origen_estado,
        raizCertificadoId: Number(relacion.raiz_certificado_id),
        raizNumeroCertificado: datos.raiz_numero || null,
        placa: relacion.placa,
        motivo: relacion.motivo,
        resultadoObservacion: relacion.resultado_observacion,
        chip: relacion.chip_id ? { id: Number(relacion.chip_id), numeroChip: datos.numero_chip } : null,
        comprobante: {
            facturacionId: Number(relacion.facturacion_id), nroComprobante: datos.nro_comprobante, tipoComprobante: datos.tipo_comprobante,
            serie: datos.serie, numero: numero(datos.numero), importeOriginal: Number(datos.importe_total), estadoFiscal: datos.estado_fiscal,
            clienteFacturado: datos.nombre_razon_social, aceptadaSunat: datos.aceptada_sunat, entorno: datos.entorno_facturador,
            fechaDocumento: datos.fecha_documento || null
        },
        importeNuevoCobro: 0,
        servicioOriginal: await servicioOriginal(queryable, relacion.origen_certificado_id).catch(() => null),
        documento: mapearDocumento(documentos.find((d) => d.vigente) || null),
        documentos: documentos.map(mapearDocumento),
        usuarioCreacion: relacion.usuario_creacion,
        fechaCreacion: relacion.fecha_creacion,
        fechaCierre: relacion.fecha_cierre,
        usuarioCierre: relacion.usuario_cierre
    };
};

/** Cómo quedó un certificado frente a las esquelas: reemplazado por otro, o emitido por esquela. */
const situacionReemplazo = async (certificadoId, queryable = db) => {
    if (!await tablasInstaladas(queryable)) return null;
    const { rows: [reemplazado] } = await queryable.query(`
        SELECT e.certificado_id, c.numero_certificado, e.fecha_cierre FROM fg_certificado_esquela e
        JOIN fg_certificado c ON c.id = e.certificado_id
        WHERE e.origen_certificado_id = $1 AND e.estado = 'EMITIDO'`, [certificadoId]);
    const propia = await relacionPorCertificado(queryable, certificadoId);
    if (!reemplazado && !propia) return null;
    return {
        reemplazadoPor: reemplazado ? { certificadoId: Number(reemplazado.certificado_id), numeroCertificado: reemplazado.numero_certificado,
            fecha: reemplazado.fecha_cierre, estadoRelacion: 'REEMPLAZADO_POR_ESQUELA' } : null,
        porEsquela: propia ? { esquelaId: Number(propia.id), estado: propia.estado, origenCertificadoId: Number(propia.origen_certificado_id),
            raizCertificadoId: Number(propia.raiz_certificado_id) } : null
    };
};

/** Cadena completa de reinspecciones de una operación original, desde el certificado que se consulte. */
const historial = async (certificadoId, user) => {
    await exigirInstalada(db);
    const { perfilId } = await exigirPermiso(db, user, PERMISOS.HISTORIAL, PERMISOS.REGISTRAR);
    const propia = await relacionPorCertificado(db, certificadoId);
    const raizId = propia ? Number(propia.raiz_certificado_id) : Number(certificadoId);
    const raiz = await cabecera(db, raizId);
    if (!raiz) throw errorNegocio('ORIGEN_NO_ENCONTRADO', 404);
    await exigirSede(user, perfilId, raiz.planta_key);
    const { rows } = await db.query(`
        SELECT e.id, e.estado, e.tipo_origen, e.origen_certificado_id, e.certificado_id, e.motivo, e.resultado_observacion,
               e.fecha_creacion, e.fecha_cierre, e.usuario_creacion, e.usuario_cierre, e.planta_key,
               o.numero_certificado AS origen_numero, n.numero_certificado AS nuevo_numero, p.nombre AS sede
        FROM fg_certificado_esquela e
        JOIN fg_certificado o ON o.id = e.origen_certificado_id
        JOIN fg_certificado n ON n.id = e.certificado_id
        LEFT JOIN fg_planta p ON p.key = e.planta_key
        WHERE e.raiz_certificado_id = $1 ORDER BY e.fecha_creacion, e.id`, [raizId]);
    return {
        raizCertificadoId: raizId,
        raizNumeroCertificado: raiz.numero_certificado || null,
        cadena: rows.map((r) => ({
            esquelaId: Number(r.id), estado: r.estado, tipoOrigen: r.tipo_origen,
            origenCertificadoId: Number(r.origen_certificado_id), origenNumero: r.origen_numero || null,
            certificadoId: Number(r.certificado_id), numeroCertificado: r.nuevo_numero || null,
            motivo: r.motivo, resultadoObservacion: r.resultado_observacion, sede: r.sede,
            fechaCreacion: r.fecha_creacion, fechaCierre: r.fecha_cierre, usuario: r.usuario_cierre || r.usuario_creacion
        }))
    };
};

// --- Emisión y cierre ----------------------------------------------------------------------------

/**
 * Ganchos que la emisión normal ejecuta dentro de su propia transacción:
 *  - verificar: con el certificado nuevo ya bloqueado, vuelve a exigir documento, borrador y comprobante vigente;
 *  - confirmar: tras asignar el número, cierra la relación y deja el registro COMPLETADO en Solicitudes.
 * La emisión normal rechaza un certificado de esquela que llegue sin estos ganchos.
 */
const ganchosEmision = (certificadoId, user) => {
    let contexto = null;
    return {
        verificar: async (client) => {
            const { relacion } = await exigirBorradorEsquela(client, certificadoId, user, PERMISOS.EMITIR);
            const { rows: [doc] } = await client.query(
                'SELECT id FROM fg_certificado_esquela_documento WHERE esquela_id = $1 AND vigente', [relacion.id]);
            if (!doc) throw errorNegocio('ESQUELA_DOCUMENTO_REQUERIDO');
            // El registro atendido conserva su relación: se evalúa ignorando la esquela que se está emitiendo.
            const evaluacion = await evaluarOrigen(client, relacion.origen_certificado_id, { placa: relacion.placa, bloquear: false });
            const bloqueos = evaluacion.bloqueos.filter((b) => b.codigo !== 'ESQUELA_EN_CURSO'
                || Number(b.certificadoId) !== Number(certificadoId));
            if (bloqueos.length) throw errorNegocio(bloqueos[0].codigo, 409, { bloqueos });
            if (Number(evaluacion.comprobante?.facturacionId) !== Number(relacion.facturacion_id)) throw errorNegocio('COMPROBANTE_NO_VALIDO');
            const heredado = evaluacion.origen.servicioOriginal;
            if (heredado?.familia === 'GLP' || heredado?.familia === 'GNV') {
                const tabla = heredado.familia === 'GLP' ? 'fg_certificado_glp' : 'fg_certificado_gnv';
                const { rows: [cab] } = await client.query(`SELECT modalidad FROM ${tabla} WHERE certificado_id = $1`, [certificadoId]);
                const actual = modalidadValida(cab?.modalidad);
                if (actual && heredado.modalidad && actual !== heredado.modalidad) {
                    throw errorNegocio('ESQUELA_MODALIDAD_DISTINTA', 409, { modalidadOriginal: heredado.modalidad, modalidadBorrador: actual });
                }
                await heredarModalidad(client, certificadoId);
            }
            contexto = { relacion, evaluacion };
            return heredado;
        },
        confirmar: async (client, { numeroCertificado }) => {
            const { relacion, evaluacion } = contexto;
            const { rows: [cert] } = await client.query(`SELECT c.planta_key, p.empresa_key FROM fg_certificado c
                JOIN fg_planta p ON p.key = c.planta_key WHERE c.id = $1`, [certificadoId]);
            const resultado = {
                certificadoNuevoId: Number(certificadoId), numeroCertificado, tipoOrigen: relacion.tipo_origen,
                numeroOperacionEsquela: numeroOperacionEsquela(relacion.id), placa: relacion.placa, resultadoInspeccion: 'APROBADO',
                origenCertificadoId: Number(relacion.origen_certificado_id), origenNumeroCertificado: evaluacion.origen.numeroCertificado,
                raizCertificadoId: Number(relacion.raiz_certificado_id), facturacionOriginalId: Number(relacion.facturacion_id),
                comprobanteOriginal: evaluacion.comprobante?.nroComprobante || null, importeNuevoCobro: 0,
                estadoRelacion: relacion.tipo_origen === 'CERTIFICADO_EMITIDO' ? 'REEMPLAZADO_POR_ESQUELA' : 'ATENDIDO_POR_ESQUELA',
                sinCambiosFiscales: true
            };
            const { rows: [solicitud] } = await client.query(`
                INSERT INTO fg_solicitud_operacion (tipo_operacion, certificado_id, facturacion_id, empresa_key, planta_key,
                    usuario_solicitante, motivo, observaciones, estado, usuario_decision, fecha_decision, justificacion_decision,
                    datos_originales_certificado, datos_originales_comprobante, fecha_emision_original, resultado_tecnico,
                    idempotencia_clave, usuario_ejecucion, fecha_ejecucion, autorizacion_autoejecucion)
                VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, 'COMPLETADA', $5, clock_timestamp(), $8, $9::jsonb, $10::jsonb, $11,
                    $12::jsonb, $13, $5, clock_timestamp(), TRUE)
                RETURNING id`,
            [TIPO_SOLICITUD, certificadoId, cert.empresa_key, cert.planta_key, user.username, relacion.motivo.slice(0, 500),
                `Certificación por esquela de la placa ${relacion.placa}.`,
                'Ejecutada directamente por usuario autorizado: sin cobro ni comprobante nuevos.',
                JSON.stringify(evaluacion.origen), JSON.stringify(evaluacion.comprobante),
                evaluacion._interno.origen.fecha_emision || null, JSON.stringify(resultado), crypto.randomUUID()]);
            await client.query(`
                INSERT INTO fg_solicitud_operacion_evento (solicitud_id, tipo_evento, estado_anterior, estado_posterior,
                    usuario_responsable, comentario, metadatos)
                VALUES ($1, 'CERTIFICACION_ESQUELA_EMITIDA', NULL, 'COMPLETADA', $2, $3, $4::jsonb)`,
            [solicitud.id, user.username, `Certificado ${numeroCertificado} emitido por esquela.`, JSON.stringify(resultado)]);
            await client.query(`UPDATE fg_certificado_esquela SET estado = 'EMITIDO', solicitud_operacion_id = $2,
                usuario_cierre = $3, fecha_cierre = clock_timestamp() WHERE id = $1`, [relacion.id, solicitud.id, user.username]);
            contexto.solicitudId = Number(solicitud.id);
            contexto.resultado = resultado;
            return resultado;
        },
        resultado: () => contexto
    };
};

const emitir = async (certificadoId, user) => {
    await exigirInstalada(db);
    await exigirPermiso(db, user, PERMISOS.EMITIR);
    const certificadosService = require('./faregas-certificados.service');
    await heredarModalidad(db, certificadoId);
    const ganchos = ganchosEmision(certificadoId, user);
    const emision = await certificadosService.emitirCertificado(certificadoId, user, { esquela: ganchos });
    return { ...emision, esquela: ganchos.resultado()?.resultado || null, solicitudId: ganchos.resultado()?.solicitudId || null };
};

/** Reinspección desaprobada: no se emite certificado y la operación original sigue disponible para otra esquela. */
const desaprobar = async (certificadoId, { observacion }, user) => {
    await exigirInstalada(db);
    const detalle = texto(observacion, 500);
    if (!detalle) throw errorNegocio('ESQUELA_OBSERVACION_REQUERIDA', 400);
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const { relacion } = await exigirBorradorEsquela(client, certificadoId, user, PERMISOS.EMITIR);
        await client.query(`UPDATE fg_certificado_esquela SET estado = 'DESAPROBADO', resultado_observacion = $2,
            usuario_cierre = $3, fecha_cierre = clock_timestamp() WHERE id = $1`, [relacion.id, detalle, user.username]);
        await client.query(`UPDATE fg_certificado SET estado = 'ANULADO', motivo_anulacion = $2, usuario_modificacion = $3,
            fecha_modificacion = CURRENT_TIMESTAMP WHERE id = $1`, [certificadoId, `Reinspección por esquela desaprobada: ${detalle}`.slice(0, 500), user.username]);
        await require('./faregas-correlativos-kardex.service').liberarSiCorresponde(client, certificadoId, 'ESQUELA_DESAPROBADA', user.username);
        // Historial permanente en Solicitudes administrativas: sin certificado nuevo ni marca de reemplazo.
        const evaluacion = await evaluarOrigen(client, relacion.origen_certificado_id, { placa: relacion.placa, bloquear: false }).catch(() => null);
        const { rows: [cert] } = await client.query(`SELECT c.planta_key, p.empresa_key FROM fg_certificado c
            JOIN fg_planta p ON p.key = c.planta_key WHERE c.id = $1`, [certificadoId]);
        const resultado = {
            certificadoNuevoId: null, numeroCertificado: null, tipoOrigen: relacion.tipo_origen,
            numeroOperacionEsquela: numeroOperacionEsquela(relacion.id), placa: relacion.placa, resultadoInspeccion: 'DESAPROBADO',
            observacion: detalle, origenCertificadoId: Number(relacion.origen_certificado_id),
            origenNumeroCertificado: evaluacion?.origen?.numeroCertificado || relacion.numero_certificado_origen || null,
            raizCertificadoId: Number(relacion.raiz_certificado_id), facturacionOriginalId: Number(relacion.facturacion_id),
            comprobanteOriginal: evaluacion?.comprobante?.nroComprobante || null, importeNuevoCobro: 0,
            estadoRelacion: 'DESAPROBADO', sinCambiosFiscales: true
        };
        const { rows: [solicitud] } = await client.query(`
            INSERT INTO fg_solicitud_operacion (tipo_operacion, certificado_id, facturacion_id, empresa_key, planta_key,
                usuario_solicitante, motivo, observaciones, estado, usuario_decision, fecha_decision, justificacion_decision,
                datos_originales_certificado, datos_originales_comprobante, fecha_emision_original, resultado_tecnico,
                idempotencia_clave, usuario_ejecucion, fecha_ejecucion, autorizacion_autoejecucion)
            VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, 'COMPLETADA', $5, clock_timestamp(), $8, $9::jsonb, $10::jsonb, NULL,
                $11::jsonb, $12, $5, clock_timestamp(), TRUE)
            RETURNING id`,
        [TIPO_SOLICITUD, certificadoId, cert.empresa_key, cert.planta_key, user.username, relacion.motivo.slice(0, 500),
            `Reinspección por esquela desaprobada de la placa ${relacion.placa}: ${detalle}`.slice(0, 1000),
            'Resultado desaprobado: no se emitió certificado ni se generó cobro.',
            JSON.stringify(evaluacion?.origen || null), JSON.stringify(evaluacion?.comprobante || null),
            JSON.stringify(resultado), crypto.randomUUID()]);
        await client.query(`
            INSERT INTO fg_solicitud_operacion_evento (solicitud_id, tipo_evento, estado_anterior, estado_posterior,
                usuario_responsable, comentario, metadatos)
            VALUES ($1, 'CERTIFICACION_ESQUELA_DESAPROBADA', NULL, 'COMPLETADA', $2, $3, $4::jsonb)`,
        [solicitud.id, user.username, `Reinspección desaprobada: ${detalle}`.slice(0, 500), JSON.stringify(resultado)]);
        await client.query('UPDATE fg_certificado_esquela SET solicitud_operacion_id = $2 WHERE id = $1', [relacion.id, solicitud.id]);
        await client.query('COMMIT');
        return { certificadoId: Number(certificadoId), estado: 'DESAPROBADO', origenCertificadoId: Number(relacion.origen_certificado_id) };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
};

module.exports = {
    PERMISOS, MENSAJES, TIPO_SOLICITUD, TAMANO_MAXIMO, VIGENCIA_BORRADOR_MS,
    tablasInstaladas, relacionPorCertificado, reemplazoVigente, exigirNoReemplazado, servicioOriginal, heredarModalidad, asegurarModalidadBorrador, esCertificadoEsquela, evaluarOrigen, resolverOrigen,
    buscar, crear, subirDocumento, descargarDocumento, descargarAsociado, resumenPorCertificado, situacionReemplazo, historial,
    emitir, desaprobar, validarDocumento, normalizarPlaca,
    _private: { entradasZip, comprobanteValido, copiarFilas, ganchosEmision }
};

const db = require('../../../config/database');
const { exigirNoAnulado, exigirSinNotaCreditoTotal } = require('./faregas-certificado-impresion.policy');
const authService = require('./faregas-auth.service');
const certificadosService = require('./faregas-certificados.service');
const clientesService = require('./faregas-clientes.service');
const pagosService = require('./faregas-pagos.service');
const facturacionService = require('./faregas-facturacion.service');
const { normalizarFacturacion, validarCuotasContraTotal } = require('./faregas-facturacion.rules');
const { prepararHtmlDuplicado } = require('./faregas-duplicado-pdf.service');
const kardex = require('./faregas-correlativos-kardex.service');
const reemplazos = require('./faregas-certificado-reemplazo.service');
const pdfVersionService = require('./faregas-rectificacion-pdf.service');
const { nombreDuplicado } = require('./faregas-nombre-archivo.service');

const PRECIO_DUPLICADO = 50;
const BASE_DUPLICADO = 42.37;
const IGV_DUPLICADO = 7.63;
const HISTORIAL_POR_PAGINA = 10;
const facturacionPreparada = (row) => Boolean(row.facturacion_estado && (row.facturacion_id || row.facturacion_estado !== 'BORRADOR'));
const debeGuardarPagos = (estadoOperacion) => ['BORRADOR', 'PENDIENTE_PAGO'].includes(String(estadoOperacion || '').toUpperCase());
const ESTADOS_ANULACION_QUE_BLOQUEAN = Object.freeze([
    'PENDIENTE_APROBACION',
    'APROBADA',
    'EN_EJECUCION',
    'REQUIERE_INTERVENCION',
    'COMPLETADA'
]);

const errorNegocio = (codigo, statusCode = 400, detalles) => {
    const error = new Error(codigo);
    error.code = codigo;
    error.statusCode = statusCode;
    error.detalles = detalles;
    return error;
};

const normalizarPlaca = (valor) => String(valor || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
const normalizarFechaFiltro = (valor) => {
    const fecha = String(valor || '').trim();
    if (!fecha) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw errorNegocio('FECHA_HISTORIAL_INVALIDA', 400);
    const date = new Date(`${fecha}T00:00:00Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== fecha) {
        throw errorNegocio('FECHA_HISTORIAL_INVALIDA', 400);
    }
    return fecha;
};
const normalizarTipoFiltro = (valor) => {
    const filtro = String(valor || 'TODOS').trim().toUpperCase();
    if (!filtro || filtro === 'TODOS') return { clave: null, modalidad: null };
    const [clave, modalidad = 'ANUAL'] = filtro.split(':');
    if (!/^(GLP|GNV)/.test(clave) || !/^(INICIAL|ANUAL)$/.test(modalidad)) {
        throw errorNegocio('TIPO_CERTIFICADO_INVALIDO', 400);
    }
    return { clave, modalidad };
};

const etiquetaTipo = (clave, modalidad) => {
    const familia = String(clave || '').toUpperCase().startsWith('GNV') ? 'GNV' : 'GLP';
    return `Certificado ${String(modalidad || 'ANUAL').toUpperCase() === 'INICIAL' ? 'Inicial' : 'Anual'} ${familia}`;
};

const validarAccesoPlanta = async (userContext, plantaKey) => {
    const acceso = await authService.validarAccesoPlanta(
        userContext?.username,
        userContext?.perfil_id,
        plantaKey
    );
    if (!acceso) throw errorNegocio('PLANTA_NO_AUTORIZADA', 403);
};

const mapearCandidato = (row) => {
    const vigente = row.vigente === true;
    const anulacionAceptada = row.anulacion_aceptada === true;
    const anulacionAdministrativaActiva = row.anulacion_administrativa_activa === true;
    const duplicable = vigente && !anulacionAceptada && !anulacionAdministrativaActiva;
    return {
        certificadoId: Number(row.certificado_id),
        numeroCertificado: row.numero_certificado,
        placa: row.placa,
        tipoCertificadoClave: row.tipo_certificado_clave,
        modalidad: row.modalidad,
        tipoNombre: etiquetaTipo(row.tipo_certificado_clave, row.modalidad),
        fechaEmision: row.fecha_emision,
        fechaLimiteDuplicado: row.fecha_limite_duplicado,
        vigente,
        anulacionAceptada,
        anulacionAdministrativaActiva,
        duplicable,
        duplicadosEmitidosCount: Number(row.duplicados_emitidos_count || 0),
        motivoNoDisponible: anulacionAdministrativaActiva
            ? 'El certificado tiene una solicitud de anulación activa.'
            : anulacionAceptada
                ? 'El certificado fue anulado.'
                : !vigente ? 'El certificado superó un año desde su emisión.' : null,
        plantaKey: row.planta_key,
        plantaNombre: row.planta_nombre,
        cliente: {
            tipoDocumento: row.cliente_tipo_documento || '',
            nroDocumento: row.cliente_documento || '',
            nombreRazonSocial: row.cliente_nombre || '',
            direccion: row.cliente_direccion || '',
            email: row.cliente_email || '',
            telefono: row.cliente_telefono || ''
        }
    };
};

const filtrarCandidatosDisponibles = (candidatos) => candidatos.filter((candidato) => candidato.duplicable);

const consultarUltimosEmitidos = async ({ placa, tipo, plantaKey }, queryable = db) => {
    const placaNormalizada = normalizarPlaca(placa);
    if (placaNormalizada.length < 5 || placaNormalizada.length > 10) {
        throw errorNegocio('PLACA_INVALIDA', 400);
    }
    const filtro = normalizarTipoFiltro(tipo);
    const result = await queryable.query(`
        WITH candidatos AS (
            SELECT c.id AS certificado_id, c.numero_certificado, c.tipo_certificado_clave,
                   c.planta_key, p.nombre AS planta_nombre,
                   v.placa,
                   COALESCE(NULLIF(UPPER(BTRIM(s.modalidad)), ''), 'ANUAL') AS modalidad,
                   to_char(c.fecha_emision, 'YYYY-MM-DD') AS fecha_emision,
                   to_char(c.fecha_emision + INTERVAL '1 year', 'YYYY-MM-DD') AS fecha_limite_duplicado,
                   (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date <= (c.fecha_emision + INTERVAL '1 year')::date AS vigente,
                   (
                       EXISTS (
                           SELECT 1
                           FROM fg_facturacion fac
                           JOIN fg_documento_anulacion anu ON anu.facturacion_id = fac.id
                           WHERE fac.certificado_id = c.id AND anu.estado = 'ACEPTADO'
                       )
                       OR EXISTS (
                           SELECT 1
                           FROM fg_facturacion fac_anulada
                           WHERE fac_anulada.certificado_id = c.id
                             AND UPPER(BTRIM(fac_anulada.estado)) = 'ANULADO'
                       )
                       OR c.fecha_anulacion IS NOT NULL
                   ) AS anulacion_aceptada,
                   EXISTS (
                       SELECT 1
                       FROM fg_solicitud_operacion so
                       WHERE so.certificado_id = c.id
                         AND so.tipo_operacion IN ('ANULAR_AMBOS', 'ANULAR_CERTIFICADO')
                         AND so.estado IN ('PENDIENTE_APROBACION', 'APROBADA', 'EN_EJECUCION', 'REQUIERE_INTERVENCION', 'COMPLETADA')
                   ) AS anulacion_administrativa_activa,
                   COALESCE(tit.tipo_documento, fac_original.tipo_documento_cliente) AS cliente_tipo_documento,
                   COALESCE(tit.nro_documento, fac_original.nro_documento) AS cliente_documento,
                   COALESCE(tit.nombre_razon_social, fac_original.nombre_razon_social) AS cliente_nombre,
                   COALESCE(tit.direccion, fac_original.direccion) AS cliente_direccion,
                   fac_original.email AS cliente_email,
                   fac_original.telefono AS cliente_telefono,
                   (
                       SELECT COUNT(*)::int
                       FROM fg_certificado_duplicado dup
                       WHERE dup.certificado_original_id = c.id
                         AND dup.estado = 'DISPONIBLE'
                   ) AS duplicados_emitidos_count,
                   ROW_NUMBER() OVER (
                       PARTITION BY c.tipo_certificado_clave,
                                    COALESCE(NULLIF(UPPER(BTRIM(s.modalidad)), ''), 'ANUAL')
                       ORDER BY c.fecha_emision DESC, c.id DESC
                   ) AS posicion
            FROM fg_certificado c
            JOIN fg_certificado_vehiculo v ON v.certificado_id = c.id
            JOIN fg_planta p ON p.key = c.planta_key
            LEFT JOIN fg_tarifa ta ON ta.codigo = c.tarifa_codigo AND ta.planta_key = c.planta_key
            LEFT JOIN fg_servicio s ON s.id = ta.servicio_id
            LEFT JOIN fg_certificado_titular tit ON tit.certificado_id = c.id AND tit.orden = 1
            LEFT JOIN fg_facturacion fac_original ON fac_original.certificado_id = c.id
            WHERE c.estado = 'EMITIDO'
              AND c.fecha_anulacion IS NULL
              AND c.fecha_emision IS NOT NULL
              AND c.numero_certificado IS NOT NULL
              AND c.planta_key = $2
              AND regexp_replace(UPPER(BTRIM(v.placa)), '[^A-Z0-9]', '', 'g') = $1
              AND (UPPER(c.tipo_certificado_clave) LIKE 'GLP%' OR UPPER(c.tipo_certificado_clave) LIKE 'GNV%')
              AND ($3::varchar IS NULL OR c.tipo_certificado_clave = $3)
              AND ($4::varchar IS NULL OR COALESCE(NULLIF(UPPER(BTRIM(s.modalidad)), ''), 'ANUAL') = $4)
        )
        SELECT *
        FROM candidatos
        WHERE posicion = 1
        ORDER BY tipo_certificado_clave, modalidad
    `, [placaNormalizada, plantaKey, filtro.clave, filtro.modalidad]);
    return result.rows.map(mapearCandidato);
};

exports.listarTipos = async (userContext) => {
    const result = await db.query(`
        SELECT DISTINCT c.tipo_certificado_clave AS clave,
               COALESCE(NULLIF(UPPER(BTRIM(s.modalidad)), ''), 'ANUAL') AS modalidad
        FROM fg_certificado c
        LEFT JOIN fg_tarifa ta ON ta.codigo = c.tarifa_codigo AND ta.planta_key = c.planta_key
        LEFT JOIN fg_servicio s ON s.id = ta.servicio_id
        WHERE c.estado = 'EMITIDO'
          AND c.planta_key = $1
          AND (UPPER(c.tipo_certificado_clave) LIKE 'GLP%' OR UPPER(c.tipo_certificado_clave) LIKE 'GNV%')
        ORDER BY c.tipo_certificado_clave, modalidad
    `, [userContext.planta_key]);
    return result.rows.map((row) => ({
        valor: `${row.clave}:${row.modalidad}`,
        clave: row.clave,
        modalidad: row.modalidad,
        nombre: etiquetaTipo(row.clave, row.modalidad)
    }));
};

exports.buscar = async (filtros, userContext) => {
    if (!userContext?.planta_key) throw errorNegocio('PLANTA_REQUERIDA', 400);
    await validarAccesoPlanta(userContext, userContext.planta_key);
    const candidatos = await consultarUltimosEmitidos({ ...filtros, plantaKey: userContext.planta_key });
    return filtrarCandidatosDisponibles(candidatos);
};

const obtenerCandidato = async (certificadoId, userContext, queryable = db, bloquear = false) => {
    const base = await queryable.query(`
        SELECT c.id, c.planta_key, c.tipo_certificado_clave, c.estado, c.fecha_anulacion,
               v.placa, COALESCE(NULLIF(UPPER(BTRIM(s.modalidad)), ''), 'ANUAL') AS modalidad
        FROM fg_certificado c
        JOIN fg_certificado_vehiculo v ON v.certificado_id = c.id
        LEFT JOIN fg_tarifa ta ON ta.codigo = c.tarifa_codigo AND ta.planta_key = c.planta_key
        LEFT JOIN fg_servicio s ON s.id = ta.servicio_id
        WHERE c.id = $1
        ${bloquear ? 'FOR UPDATE OF c' : ''}
    `, [Number(certificadoId)]);
    if (!base.rowCount) throw errorNegocio('CERTIFICADO_NOT_FOUND', 404);
    const row = base.rows[0];
    await validarAccesoPlanta(userContext, row.planta_key);
    const estado = String(row.estado || '').trim().toUpperCase();
    if ((estado && estado !== 'EMITIDO') || row.fecha_anulacion) {
        throw errorNegocio('CERTIFICADO_NO_DISPONIBLE_PARA_DUPLICADO', 409);
    }
    const candidatos = await consultarUltimosEmitidos({
        placa: row.placa,
        tipo: `${row.tipo_certificado_clave}:${row.modalidad}`,
        plantaKey: row.planta_key
    }, queryable);
    const candidato = candidatos[0];
    if (!candidato || candidato.certificadoId !== Number(certificadoId)) {
        throw errorNegocio('CERTIFICADO_NO_ES_ULTIMO', 409);
    }
    if (candidato.anulacionAdministrativaActiva || candidato.anulacionAceptada) {
        throw errorNegocio('CERTIFICADO_NO_DISPONIBLE_PARA_DUPLICADO', 409, candidato);
    }
    if (!candidato.duplicable) throw errorNegocio('CERTIFICADO_NO_DUPLICABLE', 409, candidato);
    return candidato;
};

/**
 * Número del duplicado: el que se le entregó al emitirlo. Los duplicados anteriores al reemplazo de números
 * conservan el que tenía el certificado, aunque después haya cambiado.
 */
const NUMERO_DUPLICADO_SQL = `
    CASE WHEN r.id IS NOT NULL THEN r.numero_nuevo WHEN d.estado = 'DISPONIBLE' THEN d.numero_certificado_snapshot
        ELSE c.numero_certificado END AS numero_certificado,
    r.numero_anterior, r.version_nueva_id,
    (SELECT s.numero_nuevo FROM fg_certificado_reemplazo s WHERE s.certificado_id = d.certificado_original_id AND s.numero_anterior = COALESCE(r.numero_nuevo, d.numero_certificado_snapshot)
        AND d.estado = 'DISPONIBLE') AS reemplazado_por`;

const obtenerDuplicadoAutorizado = async (duplicadoId, userContext, queryable = db, forUpdate = false) => {
    const result = await queryable.query(`
        SELECT d.*, ${NUMERO_DUPLICADO_SQL}, c.tipo_certificado_clave, c.estado AS certificado_estado,
               o.estado AS operacion_estado, o.importe_total,
               f.id AS facturacion_id_real, f.estado AS facturacion_estado,
               f.aceptada_sunat, f.entorno_facturador, f.nro_comprobante,
               f.tipo_comprobante, f.serie, f.numero, f.condicion_pago,
               CASE WHEN f.id IS NOT NULL THEN json_build_object('tipoDocumento', f.tipo_documento_cliente,
                   'nroDocumento', f.nro_documento, 'nombreRazonSocial', f.nombre_razon_social,
                   'direccion', COALESCE(f.direccion, ''), 'email', COALESCE(f.email, ''),
                   'telefono', COALESCE(f.telefono, '')) END AS cliente_facturacion,
               orden.fecha_inicio_credito::text AS fecha_inicio_credito,
               COALESCE(f.fecha_vencimiento, orden.fecha_vencimiento_credito)::text AS fecha_vencimiento_credito,
               (SELECT json_agg(json_build_object('numeroCuota', q.numero_cuota,
                       'fechaPago', q.fecha_pago::text, 'importe', q.importe) ORDER BY q.numero_cuota)
                FROM fg_facturacion_cuota q WHERE q.facturacion_id = f.id) AS cuotas_credito,
               f.enlace_pdf, f.enlace_xml, f.enlace_pdf_faregas,
               CASE
                   WHEN d.estado = 'DISPONIBLE' THEN (
                       SELECT COUNT(*)::int
                       FROM fg_certificado_duplicado prev
                       WHERE prev.certificado_original_id = d.certificado_original_id
                         AND prev.estado = 'DISPONIBLE'
                         AND (prev.fecha_disponible < d.fecha_disponible
                              OR (prev.fecha_disponible = d.fecha_disponible AND prev.id <= d.id)
                              OR (d.fecha_disponible IS NULL AND prev.id <= d.id))
                   )
                   ELSE (
                       SELECT COUNT(*)::int + 1
                       FROM fg_certificado_duplicado prev
                       WHERE prev.certificado_original_id = d.certificado_original_id
                         AND prev.estado = 'DISPONIBLE'
                   )
               END AS numero_duplicado
        FROM fg_certificado_duplicado d
        JOIN fg_certificado c ON c.id = d.certificado_original_id
        LEFT JOIN fg_certificado_reemplazo r ON r.duplicado_id = d.id
        JOIN fg_operacion_comercial o ON o.id = d.operacion_id
        LEFT JOIN fg_facturacion f ON f.operacion_id = o.id AND f.certificado_id IS NULL
        LEFT JOIN fg_orden_pago orden ON orden.operacion_id = o.id
        WHERE d.id = $1
        ${forUpdate ? 'FOR UPDATE OF d, o' : ''}
    `, [Number(duplicadoId)]);
    if (!result.rowCount) throw errorNegocio('DUPLICADO_NOT_FOUND', 404);
    const duplicado = result.rows[0];
    await validarAccesoPlanta(userContext, duplicado.planta_key);

    const pagosResult = await queryable.query(`
        SELECT p.id, p.importe, p.tipocontado_key AS "tipoContadoKey",
               p.tarjeta_key AS "tarjetaKey", p.modalidad_tarjeta AS "modalidadTarjeta",
               p.nrooperaciontarjeta AS "nroOperacionTarjeta",
               p.nrooperacionbanco AS "nroOperacionBanco",
               COALESCE(p.cuenta_bancaria_key, p.cuentacorriente_key) AS "cuentaCorrienteKey",
               COALESCE(p.entidad_bancaria_key_snapshot, p.entidadfinanciera_key) AS "entidadFinancieraKey",
               p.fechdeposito AS "fechaDeposito"
        FROM fg_orden_pago o
        JOIN fg_pago p ON p.orden_pago_id = o.id
        WHERE o.operacion_id = $1
        ORDER BY p.id ASC
    `, [duplicado.operacion_id]).catch(() => ({ rows: [] }));
    duplicado.pagos = pagosResult.rows || [];

    return duplicado;
};

const respuestaDuplicado = (row) => ({
    id: Number(row.id),
    certificadoOriginalId: Number(row.certificado_original_id),
    operacionId: Number(row.operacion_id),
    facturacionId: row.facturacion_id_real ? Number(row.facturacion_id_real) : null,
    numeroCertificado: row.numero_certificado,
    numeroAnterior: row.numero_anterior || null,
    reemplazadoPor: row.reemplazado_por || null,
    numeroDuplicado: row.numero_duplicado ? Number(row.numero_duplicado) : null,
    placa: row.placa,
    tipoNombre: row.tipo_nombre_snapshot,
    fechaEmision: row.fecha_emision_snapshot,
    fechaLimiteDuplicado: row.fecha_limite_snapshot,
    precio: Number(row.precio),
    estado: row.estado,
    operacionEstado: row.operacion_estado,
    facturacionEstado: row.facturacion_estado || null,
    planConfirmado: facturacionPreparada(row),
    clienteFacturacion: row.cliente_facturacion || null,
    nroComprobante: row.nro_comprobante || null,
    tipoComprobante: row.tipo_comprobante || null,
    condicionPago: row.condicion_pago || (row.fecha_inicio_credito ? 'CREDITO' : 'CONTADO'),
    fechaInicioCredito: row.fecha_inicio_credito || null,
    fechaVencimiento: row.fecha_vencimiento_credito || null,
    cuotas: row.cuotas_credito || [],
    fechaSolicitud: row.fecha_solicitud || null,
    fechaDisponible: row.fecha_disponible || null,
    solicitadoPor: row.solicitado_por || null,
    enlacePdf: row.enlace_pdf || null,
    enlacePdfFaregas: row.enlace_pdf_faregas || null,
    pagos: Array.isArray(row.pagos) ? row.pagos.map((p) => ({
        id: p.id ? Number(p.id) : undefined,
        tipo: String(p.tipoContadoKey || p.tipo || '').toUpperCase(),
        importe: Number(p.importe),
        tarjetaKey: p.tarjetaKey || undefined,
        modalidadTarjeta: p.modalidadTarjeta || undefined,
        nroOperacion: p.nroOperacionTarjeta || p.nroOperacionBanco || p.nroOperacion || undefined,
        entidadFinancieraKey: p.entidadFinancieraKey || undefined,
        cuentaCorrienteKey: p.cuentaCorrienteKey || undefined,
        fechaDeposito: p.fechaDeposito ? String(p.fechaDeposito).slice(0, 10) : undefined
    })) : []
});

const consultarHistorial = async (plantaKey, filtros = {}, queryable = db) => {
    const desde = normalizarFechaFiltro(filtros.desde);
    const hasta = normalizarFechaFiltro(filtros.hasta);
    if (desde && hasta && desde > hasta) throw errorNegocio('RANGO_FECHAS_INVALIDO', 400);
    const pagina = Math.max(1, Number.parseInt(filtros.pagina, 10) || 1);
    const offset = (pagina - 1) * HISTORIAL_POR_PAGINA;
    const result = await queryable.query(`
        WITH duplicados_con_ordinal AS (
            SELECT d.*,
                   ROW_NUMBER() OVER (
                       PARTITION BY d.certificado_original_id
                       ORDER BY d.fecha_disponible ASC, d.id ASC
                   ) AS numero_duplicado
            FROM fg_certificado_duplicado d
            WHERE d.estado = 'DISPONIBLE'
        ),
        historial AS (
            SELECT d.*, ${NUMERO_DUPLICADO_SQL}, c.tipo_certificado_clave,
                   o.estado AS operacion_estado, o.importe_total,
                   f.id AS facturacion_id_real, f.estado AS facturacion_estado,
                   f.aceptada_sunat, f.entorno_facturador, f.nro_comprobante,
                   f.tipo_comprobante, f.enlace_pdf, f.enlace_xml, f.enlace_pdf_faregas
            FROM duplicados_con_ordinal d
            JOIN fg_certificado c ON c.id = d.certificado_original_id
            LEFT JOIN fg_certificado_reemplazo r ON r.duplicado_id = d.id
            JOIN fg_operacion_comercial o ON o.id = d.operacion_id
            JOIN fg_facturacion f ON f.id = d.facturacion_id
            WHERE d.planta_key = $1
              AND ($2::date IS NULL OR d.fecha_disponible >= $2::date::timestamp AT TIME ZONE 'America/Lima')
              AND ($3::date IS NULL OR d.fecha_disponible < ($3::date + 1)::timestamp AT TIME ZONE 'America/Lima')
        )
        SELECT historial.*, COUNT(*) OVER() AS total_registros
        FROM historial
        ORDER BY fecha_disponible DESC NULLS LAST, id DESC
        LIMIT ${HISTORIAL_POR_PAGINA} OFFSET $4
    `, [plantaKey, desde, hasta, offset]);
    const total = Number(result.rows[0]?.total_registros || 0);
    return {
        items: result.rows.map(respuestaDuplicado),
        paginacion: {
            pagina,
            porPagina: HISTORIAL_POR_PAGINA,
            total,
            totalPaginas: Math.max(1, Math.ceil(total / HISTORIAL_POR_PAGINA))
        }
    };
};

exports.listarHistorial = async (filtros, userContext) => {
    if (!userContext?.planta_key) throw errorNegocio('PLANTA_REQUERIDA', 400);
    await validarAccesoPlanta(userContext, userContext.planta_key);
    return consultarHistorial(userContext.planta_key, filtros);
};

exports.crearSolicitud = async (certificadoId, userContext) => {
    let candidato = await obtenerCandidato(certificadoId, userContext);
    const preview = await certificadosService.obtenerPrevisualizacion(certificadoId, userContext);
    if (!preview?.html) throw errorNegocio('CERTIFICADO_SIN_CONTENIDO', 409);

    const client = await db.connect();
    try {
        await client.query('BEGIN');
        // Revalidar dentro de la transacción y bloquear el certificado para
        // serializar la creación del duplicado con una anulación concurrente.
        candidato = await obtenerCandidato(certificadoId, userContext, client, true);
        const existente = await client.query(`
            SELECT d.id
            FROM fg_certificado_duplicado d
            WHERE d.certificado_original_id = $1
              AND d.solicitado_por = $2
              AND d.estado = 'PENDIENTE_PAGO'
            ORDER BY d.id DESC LIMIT 1 FOR UPDATE
        `, [certificadoId, userContext.username]);
        if (existente.rowCount) {
            await client.query('COMMIT');
            return respuestaDuplicado(await obtenerDuplicadoAutorizado(existente.rows[0].id, userContext));
        }

        // Antes de ofrecer el cobro: la sede debe poder entregar el número y la hoja del duplicado.
        await kardex.verificarReemplazo(client, Number(certificadoId));

        const operacion = await client.query(`
            INSERT INTO fg_operacion_comercial (
                planta_key, cliente_id, tipo_documento_cliente_snapshot,
                documento_cliente_snapshot, nombre_cliente_snapshot,
                direccion_cliente_snapshot, placa, moneda_key, base_imponible,
                igv, importe_total, estado, usuario_creacion
            ) VALUES ($1, NULL, $2, $3, $4, $5, $6, 'sol', $7, $8, $9, 'BORRADOR', $10)
            RETURNING id
        `, [
            candidato.plantaKey,
            candidato.cliente.tipoDocumento || null,
            candidato.cliente.nroDocumento || null,
            candidato.cliente.nombreRazonSocial || null,
            candidato.cliente.direccion || null,
            candidato.placa,
            BASE_DUPLICADO,
            IGV_DUPLICADO,
            PRECIO_DUPLICADO,
            userContext.username
        ]);
        const operacionId = Number(operacion.rows[0].id);
        await client.query(`
            INSERT INTO fg_operacion_detalle (
                operacion_id, tipo_item, producto_facturacion_id, cantidad,
                codigo_sku_snapshot, descripcion_snapshot, unidad_snapshot,
                afectacion_igv_snapshot, codigo_sunat_snapshot, valor_unitario,
                precio_unitario, base_imponible, igv, importe_total,
                genera_certificado_snapshot, orden
            ) VALUES ($1, 'PRODUCTO', NULL, 1, 'DUPLICADO_CERTIFICADO', $2, 'ZZ',
                      '10', '82121500', $3, $4, $3, $5, $4, FALSE, 1)
        `, [operacionId, `DUPLICADO - ${candidato.tipoNombre}`, BASE_DUPLICADO, PRECIO_DUPLICADO, IGV_DUPLICADO]);

        const duplicado = await client.query(`
            INSERT INTO fg_certificado_duplicado (
                certificado_original_id, operacion_id, planta_key, placa,
                tipo_certificado_clave, modalidad, numero_certificado_snapshot,
                tipo_nombre_snapshot, fecha_emision_snapshot, fecha_limite_snapshot,
                html_original_snapshot, motivo, precio, estado, solicitado_por
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'PERDIDA',$12,'PENDIENTE_PAGO',$13)
            RETURNING id
        `, [
            candidato.certificadoId, operacionId, candidato.plantaKey, candidato.placa,
            candidato.tipoCertificadoClave, candidato.modalidad, candidato.numeroCertificado,
            candidato.tipoNombre, candidato.fechaEmision, candidato.fechaLimiteDuplicado,
            preview.html, PRECIO_DUPLICADO, userContext.username
        ]);
        await client.query('COMMIT');
        return respuestaDuplicado(await obtenerDuplicadoAutorizado(duplicado.rows[0].id, userContext));
    } catch (error) {
        await client.query('ROLLBACK');
        if (error.code === '23505' && error.constraint === 'uq_fg_certificado_duplicado_pendiente_usuario') {
            const existente = await db.query(`
                SELECT id FROM fg_certificado_duplicado
                WHERE certificado_original_id=$1 AND solicitado_por=$2
                  AND estado = 'PENDIENTE_PAGO'
                ORDER BY id DESC LIMIT 1
            `, [certificadoId, userContext.username]);
            if (existente.rowCount) {
                return respuestaDuplicado(await obtenerDuplicadoAutorizado(existente.rows[0].id, userContext));
            }
        }
        throw error;
    } finally {
        client.release();
    }
};

const facturacionOperable = (facturacion) => {
    const entorno = String(facturacion?.entornoFacturador || facturacion?.entorno_facturador || '').toUpperCase();
    // Las consultas del duplicado traen d.estado y f.estado en la misma fila.
    // Usar primero el alias fiscal evita interpretar "DISPONIBLE" como estado
    // del comprobante y bloquear documentos que sí fueron generados.
    const estado = String(
        facturacion?.facturacionEstado
        || facturacion?.facturacion_estado
        || facturacion?.estado
        || ''
    ).toUpperCase();
    return (estado === 'ACEPTADO' && (facturacion?.aceptadaSunat === true || facturacion?.aceptada_sunat === true))
        || (entorno === 'DEMO' && estado === 'PENDIENTE_SUNAT'
            && Boolean(facturacion?.nroComprobante || facturacion?.nro_comprobante)
            && Boolean(facturacion?.enlacePdf || facturacion?.enlace_pdf || facturacion?.enlaceXml || facturacion?.enlace_xml));
};

const asegurarSnapshotOperacion = async (operacionId, queryable = db) => {
    const result = await queryable.query(`
        UPDATE fg_facturacion f
        SET fecha_documento = COALESCE(f.fecha_documento, (f.fecha_creacion::timestamptz AT TIME ZONE 'America/Lima')::date,
                                       (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date),
            sede_nombre_snapshot = COALESCE(f.sede_nombre_snapshot, p.nombre),
            sede_direccion_snapshot = COALESCE(f.sede_direccion_snapshot, p.direccion),
            -- Un documento ya enviado conserva su contacto, aunque sea vacío: no se rellena con el actual.
            sede_telefono_snapshot = CASE WHEN COALESCE(f.intentos, 0) = 0 AND f.numero IS NULL
                THEN p.telefono ELSE f.sede_telefono_snapshot END,
            sede_correo_snapshot = CASE WHEN COALESCE(f.intentos, 0) = 0 AND f.numero IS NULL
                THEN p.correo ELSE f.sede_correo_snapshot END,
            fecha_modificacion = CURRENT_TIMESTAMP
        FROM fg_operacion_comercial o
        JOIN fg_planta p ON p.key = o.planta_key
        WHERE f.operacion_id = o.id
          AND f.certificado_id IS NULL
          AND o.id = $1
        RETURNING f.id
    `, [Number(operacionId)]);
    if (!result.rowCount) throw errorNegocio('FACTURACION_FALTANTE', 409);
    return Number(result.rows[0].id);
};

/**
 * Aparta el correlativo y la hoja antes de guardar el cobro, con el certificado ya bloqueado. Si no alcanza, no se
 * registra ningún pago. Un duplicado ya cobrado, también los de antes de existir el reemplazo, queda en espera de cupo.
 */
const apartarCupo = (client, duplicado, yaCobrado, usuario) => kardex.reservarDuplicado(client, {
    certificadoId: Number(duplicado.certificado_original_id), duplicadoId: Number(duplicado.id), usuario, permitirPendiente: yaCobrado
});

const MARCAR_DISPONIBLE_SQL = `
    UPDATE fg_certificado_duplicado
    SET estado = 'DISPONIBLE', facturacion_id = $2, fecha_disponible = COALESCE(fecha_disponible, CURRENT_TIMESTAMP),
        fecha_modificacion = CURRENT_TIMESTAMP
    WHERE id = $1`;

/**
 * Emite el duplicado con su número nuevo cuando el comprobante ya es válido. Es repetible: si falla, el cobro y el
 * comprobante se conservan, el certificado anterior sigue vigente y reintentar solo repite este paso.
 */
const finalizar = async (duplicadoId, facturacionId, userContext) => {
    const rectificaciones = require('./faregas-rectificaciones.service')._private;
    const archivos = [];
    const client = await db.connect();
    let confirmando = false;
    try {
        await client.query('BEGIN');
        const { rows: [base] } = await client.query('SELECT certificado_original_id AS id FROM fg_certificado_duplicado WHERE id = $1', [duplicadoId]);
        const id = Number(base.id);
        // Mismo orden que la rectificación: primero el certificado, después el duplicado y la sede.
        const { rows: [cert] } = await client.query(rectificaciones.consultaCertificadoBase(true), [id]);
        const { rows: [duplicado] } = await client.query('SELECT * FROM fg_certificado_duplicado WHERE id = $1 FOR UPDATE', [duplicadoId]);
        if (duplicado.estado === 'DISPONIBLE') { await client.query('COMMIT'); return; }
        if (duplicado.estado === 'ANULADO') throw errorNegocio('DUPLICADO_ANULADO', 409);
        if (cert.estado !== 'EMITIDO' || cert.fecha_anulacion) throw errorNegocio('CERTIFICADO_NO_DISPONIBLE_PARA_DUPLICADO', 409);

        // El certificado pudo rectificarse después de solicitar el duplicado: se parte siempre del documento vigente.
        const { html: htmlAnterior } = await certificadosService.obtenerPrevisualizacion(id, userContext);
        if (!htmlAnterior) throw errorNegocio('CERTIFICADO_SIN_CONTENIDO', 409);
        const usuario = userContext.username;
        const versionBase = await rectificaciones.obtenerVersionActual(client, id);
        const guardarPdf = async (html, numero, numeroVersion, tipo) => {
            const pdf = await pdfVersionService.generarPdfVersionPersistente({ html, certificadoId: id, numeroCertificado: numero,
                numeroVersion: `v${numeroVersion}`, tipo });
            archivos.push(pdf);
            return pdf;
        };
        const reemplazo = await reemplazos.preparar(client, id, {
            tipo: 'DUPLICADO', duplicadoId, usuario,
            generar: async (numero) => {
                const html = reemplazos.insertarReferencia(
                    reemplazos.sustituirNumero(prepararHtmlDuplicado(htmlAnterior), cert.numero_certificado, numero), cert.numero_certificado, 'DUPLICADO');
                return { html, pdf: await guardarPdf(html, numero, versionBase + 1, 'DUPLICADO') };
            }
        });
        const { rowCount: conservado } = await client.query(`SELECT 1 FROM fg_certificado_version
            WHERE certificado_id = $1 AND numero_version = 1 AND enlace_pdf_original IS NOT NULL`, [id]);
        const pdfOriginal = conservado ? null : await guardarPdf(htmlAnterior, cert.numero_certificado, versionBase, 'ORIGINAL');
        const snapshot = await rectificaciones.cargarSnapshotTecnico(client, cert, usuario, versionBase);
        const { numeroAnterior, numeroNuevo, documento } = await reemplazo.consumir();

        const original = await rectificaciones.asegurarVersionOriginal(client, cert, snapshot, usuario, pdfOriginal);
        const versionAnteriorId = await rectificaciones.obtenerVersionVigenteId(client, id, original.id);
        await client.query(`UPDATE fg_certificado_version SET es_vigente = FALSE,
            estado_version = CASE WHEN estado_version = 'ORIGINAL' THEN estado_version ELSE 'SUSTITUIDA' END
            WHERE certificado_id = $1 AND es_vigente`, [id]);
        const formatoDatosSnapshot = { ...(snapshot.formatoDatosSnapshot || {}), __representacion_html_emitida: documento.html };
        const motivo = 'Duplicado por pérdida del certificado';
        const { rows: [version] } = await client.query(`
            INSERT INTO fg_certificado_version (certificado_id, solicitud_id, numero_version, estado_version, es_vigente,
                fecha_emision_original, fecha_aplicacion_oficial, usuario_creacion, motivo, snapshot_datos, diferencias,
                enlace_pdf_original, enlace_pdf_version, metadatos)
            VALUES ($1, NULL, $2, 'VIGENTE', TRUE, $3, clock_timestamp(), $4, $5, $6::jsonb, '[]'::jsonb, $7, $8, $9::jsonb) RETURNING id`,
        [id, versionBase + 1, cert.fecha_emision, usuario, motivo,
            JSON.stringify({ ...snapshot, numeroCertificado: numeroNuevo, formatoDatosSnapshot, versionBase: versionBase + 1,
                especifico: snapshot.especifico && cert.tipo_certificado_clave === 'GLP_ANUAL'
                    ? { ...snapshot.especifico, expediente_tecnico: numeroNuevo } : snapshot.especifico }),
            original.enlace_pdf_original || pdfOriginal?.enlace || null, documento.pdf.enlace,
            JSON.stringify({ origen: 'DUPLICADO', duplicadoId, versionBase, numeroCertificado: numeroNuevo, numeroAnterior,
                fechaEmisionOriginal: cert.fecha_emision, facturacionId })]);
        await reemplazo.confirmar({ versionAnteriorId, versionNuevaId: version.id, htmlAnterior, motivo });
        await client.query(`UPDATE fg_certificado SET formato_datos_snapshot = jsonb_set(COALESCE(formato_datos_snapshot, '{}'::jsonb),
            '{__representacion_html_emitida}', to_jsonb($2::text), true) WHERE id = $1`, [id, documento.html]);
        await client.query(MARCAR_DISPONIBLE_SQL, [duplicadoId, facturacionId]);
        confirmando = true;
        await client.query('COMMIT');
    } catch (error) {
        // Una desconexión al confirmar puede ocultar un COMMIT ya aplicado: en ese caso los PDF se conservan.
        const incierto = confirmando && (!error.severity || /^08|^57P0/.test(error.code || ''));
        try { await client.query('ROLLBACK'); } catch (_) { /* la conexión ya no sirve */ }
        if (!incierto) archivos.forEach((archivo) => archivo.limpiar());
        throw error;
    } finally {
        client.release();
    }
};

exports.procesar = async (duplicadoId, payload, userContext, dependencies = {}) => {
    let duplicado = await obtenerDuplicadoAutorizado(duplicadoId, userContext);
    if (duplicado.estado === 'DISPONIBLE' && facturacionOperable(duplicado)) return respuestaDuplicado(duplicado);
    if (duplicado.estado === 'ANULADO') throw errorNegocio('DUPLICADO_ANULADO', 409);
    if (Number(duplicado.precio) !== PRECIO_DUPLICADO) throw errorNegocio('PRECIO_DUPLICADO_INVALIDO', 409);

    const fiscal = payload?.facturacion || {};
    const plan = normalizarFacturacion(fiscal);
    const esCredito = plan.condicionPago === 'CREDITO';
    const validarCondicionGuardada = (row) => {
        if (facturacionPreparada(row) && (row.condicion_pago || 'CONTADO') !== plan.condicionPago) {
            throw errorNegocio('DUPLICADO_CONDICION_NO_EDITABLE', 409);
        }
    };
    validarCondicionGuardada(duplicado);
    // Validar los datos fiscales antes de actualizar el cliente o persistir pagos.
    // Así los errores de RUC/datos no dejan cambios parciales en la solicitud.
    const servicioFacturacion = dependencies.facturacionService || facturacionService;
    const evaluarFiscal = typeof servicioFacturacion.evaluarDatosFacturacion === 'function'
        ? servicioFacturacion.evaluarDatosFacturacion.bind(servicioFacturacion)
        : facturacionService.evaluarDatosFacturacion;
    const evaluacionFiscal = evaluarFiscal(fiscal);
    const erroresFiscal = evaluacionFiscal?.errores || [];
    if (!facturacionPreparada(duplicado) && erroresFiscal.length > 0) {
        throw errorNegocio('DATOS_FACTURACION_INVALIDOS', 400, erroresFiscal);
    }

    const pagosPayload = Array.isArray(payload?.pagos) ? payload.pagos : [];
    if (esCredito && !facturacionPreparada(duplicado)) {
        if (pagosPayload.length || (duplicado.pagos || []).length || !debeGuardarPagos(duplicado.operacion_estado)) {
            throw errorNegocio('DUPLICADO_CREDITO_CON_COBROS', 409);
        }
        if (!validarCuotasContraTotal(plan.cuotas, PRECIO_DUPLICADO)) {
            throw errorNegocio('DUPLICADO_CUOTAS_TOTAL_INVALIDO', 400);
        }
    } else if (!facturacionPreparada(duplicado) && debeGuardarPagos(duplicado.operacion_estado)) {
        if (pagosPayload.length === 0) {
            throw errorNegocio('PAGOS_REQUERIDOS', 400, 'Debe registrar al menos un medio de pago.');
        }
        const totalPagos = Math.round((pagosPayload.reduce((acc, p) => acc + Number(p.importe || 0), 0) + Number.EPSILON) * 100) / 100;
        if (totalPagos < PRECIO_DUPLICADO - 0.009) {
            throw errorNegocio('PAGO_INCOMPLETO', 400, `El total de pagos (S/ ${totalPagos.toFixed(2)}) es menor al precio del duplicado (S/ ${PRECIO_DUPLICADO.toFixed(2)}).`);
        }
        if (totalPagos > PRECIO_DUPLICADO + 0.009) {
            throw errorNegocio('PAGO_EXCEDE_TOTAL', 400, `El total de pagos (S/ ${totalPagos.toFixed(2)}) excede el precio del duplicado (S/ ${PRECIO_DUPLICADO.toFixed(2)}).`);
        }
    }

    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const { rows: [certificado] } = await client.query(
            'SELECT estado, fecha_anulacion FROM fg_certificado WHERE id=$1 FOR UPDATE', [duplicado.certificado_original_id]);
        await client.query('SELECT id FROM fg_certificado_duplicado WHERE id=$1 FOR UPDATE', [duplicadoId]);
        duplicado = await obtenerDuplicadoAutorizado(duplicadoId, userContext, client, true);
        if (duplicado.estado === 'ANULADO') throw errorNegocio('DUPLICADO_ANULADO', 409);
        validarCondicionGuardada(duplicado);
        if (duplicado.estado !== 'DISPONIBLE') {
            const yaCobrado = facturacionPreparada(duplicado);
            if (!yaCobrado && (certificado?.estado !== 'EMITIDO' || certificado.fecha_anulacion)) {
                throw errorNegocio('CERTIFICADO_NO_DISPONIBLE_PARA_DUPLICADO', 409);
            }
            await apartarCupo(client, duplicado, yaCobrado, userContext.username);
        }
        if (!facturacionPreparada(duplicado)) {
            const cliente = await clientesService.asegurarCliente({
                tipoDocumento: fiscal.tipoDocumentoCliente,
                nroDocumento: fiscal.nroDocumento,
                nombreRazonSocial: fiscal.nombreRazonSocial,
                direccion: fiscal.direccion,
                correo: fiscal.email,
                telefono: fiscal.telefono
            }, client);
            await client.query(`
                UPDATE fg_operacion_comercial
                SET cliente_id=$2, tipo_documento_cliente_snapshot=$3,
                    documento_cliente_snapshot=$4, nombre_cliente_snapshot=$5,
                    direccion_cliente_snapshot=$6, usuario_modificacion=$7,
                    fecha_modificacion=CURRENT_TIMESTAMP
                WHERE id=$1
            `, [
                duplicado.operacion_id, cliente.id, fiscal.tipoDocumentoCliente,
                fiscal.nroDocumento, fiscal.nombreRazonSocial, fiscal.direccion,
                userContext.username
            ]);
            if (debeGuardarPagos(duplicado.operacion_estado)) {
                await (dependencies.pagosService || pagosService).guardarPagosOperacion(
                    duplicado.operacion_id,
                    {
                        importeTotal: PRECIO_DUPLICADO, pagos: pagosPayload, condicionPago: plan.condicionPago,
                        recepcionConfirmada: payload.recepcionConfirmada === true,
                        fechaInicioCredito: plan.fechaInicioCredito, fechaVencimientoCredito: plan.fechaVencimiento
                    },
                    userContext, client
                );
            }
            await servicioFacturacion.guardarFacturacionOperacion(duplicado.operacion_id, fiscal, userContext, client);
            const facturacionId = await asegurarSnapshotOperacion(duplicado.operacion_id, client);
            await client.query(
                "UPDATE fg_certificado_duplicado SET facturacion_id=$2, estado='PENDIENTE_COMPROBANTE', " +
                "fecha_modificacion=CURRENT_TIMESTAMP WHERE id=$1",
                [duplicadoId, facturacionId]
            );
        } else if (!facturacionOperable(duplicado)) {
            await asegurarSnapshotOperacion(duplicado.operacion_id, client);
        }
        await client.query('COMMIT');
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }

    try {
        if (duplicado.estado === 'DISPONIBLE' && facturacionOperable(duplicado)) return respuestaDuplicado(duplicado);
        const facturacionActual = await db.query(
            'SELECT estado FROM fg_facturacion WHERE operacion_id=$1 AND certificado_id IS NULL',
            [duplicado.operacion_id]
        );
        // Con un comprobante ya válido solo falta emitir el duplicado: no se vuelve a llamar a facturación.
        const facturacion = facturacionOperable(duplicado) ? duplicado : String(facturacionActual.rows[0]?.estado || '').toUpperCase() === 'RECHAZADO'
            ? await servicioFacturacion.reintentarFacturacionOperacion(duplicado.operacion_id, userContext, dependencies.nubefact || {})
            : await servicioFacturacion.emitirFacturacionOperacion(duplicado.operacion_id, userContext, dependencies.nubefact || {});
        const disponible = facturacionOperable(facturacion);
        const factRow = await db.query(
            'SELECT id FROM fg_facturacion WHERE operacion_id=$1 AND certificado_id IS NULL',
            [duplicado.operacion_id]
        );
        await db.query(`
            UPDATE fg_certificado_duplicado
            SET facturacion_id=$2, estado='PENDIENTE_COMPROBANTE', fecha_modificacion=CURRENT_TIMESTAMP
            WHERE id=$1 AND estado <> 'DISPONIBLE'
        `, [duplicadoId, factRow.rows[0]?.id || null]);
        if (disponible) await finalizar(Number(duplicadoId), factRow.rows[0]?.id || null, userContext);
        return respuestaDuplicado(await obtenerDuplicadoAutorizado(duplicadoId, userContext));
    } catch (error) {
        const detalles = Array.isArray(error.detalles)
            ? { errores: error.detalles }
            : (error.detalles && typeof error.detalles === 'object' ? error.detalles : {});
        error.detalles = { ...detalles, duplicadoId: Number(duplicadoId), operacionId: Number(duplicado.operacion_id) };
        throw error;
    }
};

exports.obtener = async (duplicadoId, userContext) => respuestaDuplicado(
    await obtenerDuplicadoAutorizado(duplicadoId, userContext)
);

/** Documento entregado al cliente. Si después se rectificó o duplicó de nuevo, sale marcado como reemplazado. */
const htmlDelDuplicado = async (duplicado) => {
    if (duplicado.reemplazado_por) {
        return reemplazos.documentoReemplazado(await reemplazos.porNumeroAnterior(duplicado.numero_certificado, duplicado.certificado_original_id));
    }
    if (!duplicado.version_nueva_id) return prepararHtmlDuplicado(duplicado.html_original_snapshot);
    const { rows: [version] } = await db.query(
        "SELECT snapshot_datos #>> '{formatoDatosSnapshot,__representacion_html_emitida}' AS html FROM fg_certificado_version WHERE id = $1",
        [duplicado.version_nueva_id]);
    return prepararHtmlDuplicado(version?.html);
};

exports.obtenerDocumento = async (duplicadoId, userContext) => {
    const duplicado = await obtenerDuplicadoAutorizado(duplicadoId, userContext);
    await exigirSinNotaCreditoTotal(db, duplicado.certificado_original_id);
    exigirNoAnulado({ estado: duplicado.certificado_estado, numeroCertificado: duplicado.numero_certificado });
    if (duplicado.estado !== 'DISPONIBLE' || !facturacionOperable(duplicado)) {
        throw errorNegocio('DUPLICADO_NO_DISPONIBLE', 409);
    }
    await db.query(`
        UPDATE fg_certificado_duplicado
        SET cantidad_descargas=cantidad_descargas+1, ultima_descarga=CURRENT_TIMESTAMP,
            fecha_modificacion=CURRENT_TIMESTAMP
        WHERE id=$1
    `, [duplicadoId]);
    return {
        html: await htmlDelDuplicado(duplicado),
        numeroCertificado: duplicado.numero_certificado || duplicado.id,
        filename: nombreDuplicado(duplicado.numero_certificado || duplicado.id, {
            detalle: duplicado.reemplazado_por ? 'Anulado_por_reemplazo' : ''
        })
    };
};

exports.obtenerVista = async (duplicadoId, userContext) => {
    const duplicado = await obtenerDuplicadoAutorizado(duplicadoId, userContext);
    await exigirSinNotaCreditoTotal(db, duplicado.certificado_original_id);
    exigirNoAnulado({ estado: duplicado.certificado_estado, numeroCertificado: duplicado.numero_certificado });
    if (duplicado.estado !== 'DISPONIBLE' || !facturacionOperable(duplicado)) {
        throw errorNegocio('DUPLICADO_NO_DISPONIBLE', 409);
    }
    return {
        html: await htmlDelDuplicado(duplicado),
        numeroAnterior: duplicado.numero_anterior || null,
        reemplazadoPor: duplicado.reemplazado_por || null,
        numeroCertificado: duplicado.numero_certificado || duplicado.numero_certificado_snapshot
    };
};

exports.obtenerFacturacionParaDescarga = async (duplicadoId, userContext) => {
    const duplicado = await obtenerDuplicadoAutorizado(duplicadoId, userContext);
    if (!duplicado.facturacion_id_real || !facturacionOperable(duplicado)) {
        throw errorNegocio('COMPROBANTE_NO_DISPONIBLE', 409);
    }
    return {
        id: Number(duplicado.facturacion_id_real),
        enlacePdf: duplicado.enlace_pdf || null,
        tipoComprobante: duplicado.tipo_comprobante || null,
        serie: duplicado.serie || null,
        numero: duplicado.numero || null
    };
};

exports._private = {
    PRECIO_DUPLICADO,
    normalizarPlaca,
    normalizarFechaFiltro,
    normalizarTipoFiltro,
    etiquetaTipo,
    mapearCandidato,
    facturacionOperable,
    asegurarSnapshotOperacion,
    consultarHistorial,
    HISTORIAL_POR_PAGINA,
    ESTADOS_ANULACION_QUE_BLOQUEAN,
    filtrarCandidatosDisponibles,
    debeGuardarPagos,
    obtenerCandidato,
    consultarUltimosEmitidos
};

const { faregasFormatosService: formatosService } = require('./faregas-formatos.service');
const db = require('../../../config/database');
const { exigirNoAnulado, exigirSinNotaCreditoTotal, notaCreditoTotal, NOTA_CREDITO_TOTAL_SQL } = require('./faregas-certificado-impresion.policy');
const { ESTADO_NOTA_SQL, NO_ENCONTRADO_EN_NUBEFACT_SQL } = require('./faregas-nubefact-historial.policy');
const MENSAJE_BORRADOR_VENCIDO = 'Borrador vencido. No se permite emitir certificados ni comprobantes';
// La columna sin zona se genera con CURRENT_TIMESTAMP en la zona de la sesión de PostgreSQL.
const VENCIMIENTO_BORRADOR_SQL = "(EXTRACT(EPOCH FROM (c.fecha_creacion::timestamptz + INTERVAL '24 hours')) * 1000)::bigint";

const exigirBorradorVigente = (certificado, ahora = Date.now()) => {
    if (certificado.estado === 'BORRADOR' && ahora >= Number(certificado.borrador_vence_en_ms)) {
        throw Object.assign(new Error(MENSAJE_BORRADOR_VENCIDO), { code: 'BORRADOR_VENCIDO', statusCode: 409 });
    }
};

exports.exigirBorradorVigente = exigirBorradorVigente;

const integrationsConfig = require('../../../config/integrations.config');
const { modoDemoEstricto, modoDemoCompartido, obtenerSedeDemo, verificarDocumentoCompartido } = require('./faregas-nubefact-demo.policy');
const { esGratuidadTallerAutorizada, esFlujoTaller } = require('./faregas-gratuidad-taller.policy');
const { esDocumentoBaseOperable, esDemoGeneradoPorNubefact } = require('./faregas-documento-tributario-policy');
const { validarAnulacionCertificadoPorImporte } = require('./faregas-certificado-anulacion-policy.service');
const { paraPlantilla } = require('../mappers/faregas-vehiculo.mapper');
const tarifasService = require('./faregas-tarifas.service');
const rangosService = require('./faregas-correlativos-rangos.service');
// Inventario de rangos por sede: el modelo vigente de correlativos de
// certificado. El servicio anterior queda importado para las rutas heredadas y
// para el puente de sedes aún no migradas.
const kardexService = require('./faregas-correlativos-kardex.service');
const chipCertificadoService = require('./faregas-chip-certificado.service');
const vehiculosService = require('./faregas-vehiculos.service');
const { normalizarNumeroChip, esNumeroChipCertificadoValido } = require('./faregas-chips.rules');
const {
    NUMERO_CERTIFICADO_PENDIENTE,
    formatDateLong,
    formatNumberWithoutTrailingZeros,
    formatTechnicalNumberExpression,
    formatCountTwoDigits,
    formatearFechaExpedicionTaller,
    formatearFechaProximaInspeccionTaller,
    parsearFechaPeru
} = require('../templates/template-utils');
const { extraerVariablesHtml } = require('./faregas-formatos-html');
const { obtenerCatalogoVariables } = require('./faregas-formatos.variables');
const {
    aplicarDisenoAHtml,
    esConfiguracionVisualSistema,
    debeAplicarDisenoVisual,
    disenoDesdeConfiguracion
} = require('./faregas-formatos-sistema-visual.service');

const VARIABLES_FORMATO_AUTOMATICAS = new Set([
    'certificado.numero',
    'certificado.fecha_emision',
    'certificado.modalidad',
    'certificado.titulo',
    'inspeccion.tipo_combustible',
    'chip.numero',
    'chip.tipo',
    'chip.nombre'
]);
const PREFIJOS_FORMATO_AUTOMATICOS = ['documento.', 'titular.', 'vehiculo.', 'conformidad.', 'esquela.'];
const esVariableFormatoAutomatica = (key) => VARIABLES_FORMATO_AUTOMATICAS.has(key)
    || PREFIJOS_FORMATO_AUTOMATICOS.some((prefijo) => String(key || '').startsWith(prefijo));

const tipoCombustibleCertificado = (tipoCertificadoClave) => {
    const clave = String(tipoCertificadoClave || '').trim().toUpperCase();
    if (clave === 'GNV_ANUAL') return 'Gas Natural Vehicular – GNV';
    if (clave === 'GLP_ANUAL') return 'Gas Licuado de Petróleo – GLP';
    return '';
};

const tituloInspeccionTaller = (tipoCertificadoClave, modalidad, fallback = '') => {
    const clave = String(tipoCertificadoClave || '').trim().toUpperCase();
    const combustible = clave === 'GNV_ANUAL' ? 'GNV' : clave === 'GLP_ANUAL' ? 'GLP' : '';
    const variante = String(modalidad || '').trim().toUpperCase();
    if (!combustible || !['INICIAL', 'ANUAL'].includes(variante)) return fallback;
    return `CERTIFICADO DE INSPECCIÓN DE TALLER ${combustible} ${variante}`;
};

/**
 * Calcula la fecha de vigencia automática: exactamente un año calendario
 * después de la fecha actual en zona horaria America/Lima.
 * Maneja años bisiestos: 29 de febrero → 28 de febrero en año no bisiesto.
 * Retorna cadena YYYY-MM-DD.
 */
const calcularVigenciaHasta = () => {
    const hoyPeruStr = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Lima',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date());

    const [year, month, day] = hoyPeruStr.split('-').map(Number);
    const anioSiguiente = year + 1;

    let diaFinal = day;
    let mesFinal = month;

    if (month === 2 && day === 29) {
        const esBisiesto = (anioSiguiente % 4 === 0 && anioSiguiente % 100 !== 0) || anioSiguiente % 400 === 0;
        if (!esBisiesto) {
            diaFinal = 28;
        }
    }

    return `${String(anioSiguiente).padStart(4, '0')}-${String(mesFinal).padStart(2, '0')}-${String(diaFinal).padStart(2, '0')}`;
};

const tituloCertificadoDinamico = ({ tipoFlujo, tipoCertificadoClave, modalidad, fallback }) => (
    tipoFlujo === 'TALLER_INSPECCION'
        ? tituloInspeccionTaller(tipoCertificadoClave, modalidad, fallback)
        : fallback
);

const normalizarNombreTaller = (value) => String(value || '').replace(/\s+/g, ' ').trim();

const validarNombreTaller = (value, { permitirVacio = false } = {}) => {
    const nombre = normalizarNombreTaller(value);
    if (!nombre) {
        if (permitirVacio) return null;
        throw new Error('NOMBRE_TALLER_REQUERIDO');
    }
    if (nombre.length > 200 || !/^[\p{L}\p{N}\s.,'&()\-\/]+$/u.test(nombre)) {
        throw new Error('NOMBRE_TALLER_INVALIDO');
    }
    return nombre;
};

const requiereExpedienteTecnicoGlp = (modalidad) => false;

const camposRequeridosComponenteGlp = (modalidad, componente) => {
    const tipo = String(componente || '').trim().toUpperCase();
    const esCilindro = tipo === 'CILINDRO';
    const esAnual = String(modalidad || '').trim().toUpperCase() === 'ANUAL';
    const campos = [
        ['marca', `Marca requerida para componente ${tipo}`],
        ['numero_serie', `Serie requerida para componente ${tipo}`]
    ];
    if (!esCilindro) {
        campos.push(['modelo', `Modelo requerido para componente ${tipo}`]);
    }
    if (esCilindro) {
        campos.push(
            ['capacidad_litros', 'Capacidad requerida para CILINDRO'],
            ['anio_fabricacion', 'Año fabricación requerido para CILINDRO']
        );
        if (!esAnual) {
            campos.push(['mes_fabricacion', 'Mes fabricación requerido para CILINDRO']);
        }
    }
    return campos;
};

// Modalidad (INICIAL/ANUAL) del servicio tarifado del borrador. Se usa cuando
// la cabecera GLP se crea implícitamente al guardar componentes o
// verificaciones, para que no quede sin modalidad.
const modalidadServicioCertificado = async (client, certificadoId) => {
    const r = await client.query(`
        SELECT s.modalidad
        FROM fg_certificado c
        JOIN fg_tarifa ta ON ta.codigo = c.tarifa_codigo AND ta.planta_key = c.planta_key
        JOIN fg_servicio s ON s.id = ta.servicio_id
        WHERE c.id = $1
        LIMIT 1
    `, [certificadoId]);
    const modalidad = String(r.rows[0]?.modalidad || '').trim().toUpperCase();
    return ['INICIAL', 'ANUAL'].includes(modalidad) ? modalidad : null;
};

const formatearNumeroCertificado = ({ tipoFlujo, tipoCodigo, anchoCorrelativo, numero }) => {
    const esInspeccionTaller = String(tipoFlujo || '').trim().toUpperCase() === 'TALLER_INSPECCION';
    const prefijo = String(tipoCodigo || '').trim();
    const anchoConfigurado = Number(anchoCorrelativo);
    const ancho = esInspeccionTaller ? Math.max(7, anchoConfigurado || 0) : anchoConfigurado;
    if (!prefijo || !Number.isInteger(ancho) || ancho <= 0) return '';
    return `DG-${prefijo}-${String(numero).padStart(ancho, '0')}`;
};

const CLAVE_VARIABLE_FORMATO = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/;

const configuracionFormato = (value) => {
    if (!value) return {};
    if (typeof value === 'string') {
        try { return JSON.parse(value); } catch (_error) { return {}; }
    }
    return typeof value === 'object' && !Array.isArray(value) ? value : {};
};

const usaFormatoDinamico = (certificado) => (
    certificado.servicio_tipo_flujo === 'TALLER_INSPECCION'
    && !(certificado.formato_es_protegido === true && certificado.formato_motor === 'SISTEMA')
) || (
    certificado.formato_es_protegido === true
    && certificado.formato_version_resuelta_id
    && certificado.formato_version_motor === 'HTML_DINAMICO'
);

const valorAnidado = (objeto, clave) => String(clave || '').split('.')
    .reduce((actual, parte) => (actual == null ? undefined : actual[parte]), objeto);

const validarVariablesFormatoDinamico = (cert, pushError) => {
    if (!cert.formato_version_resuelta_id) {
        pushError('formato', 'version', 'FORMATO_VERSION_FALTANTE', 'La operación no tiene una versión de formato configurada');
        return;
    }
    if (cert.formato_version_estado !== 'VIGENTE') {
        pushError('formato', 'version', 'FORMATO_VERSION_NO_VIGENTE', 'La versión del formato debe estar activa antes de emitir');
    }
    const configFormato = configuracionFormato(cert.formato_version_configuracion);
    const variablesConfiguradas = Array.isArray(configFormato.variables_usadas) ? configFormato.variables_usadas : [];
    const variablesHtml = cert.formato_version_motor === 'HTML_DINAMICO'
        ? extraerVariablesHtml(configFormato.html || '')
        : [];
    const isEmpresaActiva = (cert.formato_datos_snapshot || {})['__incluir_empresa'] === 'true';
    const catalogo = new Map(obtenerCatalogoVariables(configFormato).map((v) => [v.key, v]));
    const variablesAValidar = [...new Set([...variablesConfiguradas, ...variablesHtml]
        .map((key) => String(key || '').trim())
        .filter((key) => CLAVE_VARIABLE_FORMATO.test(key)))]
        .filter((key) => !esVariableFormatoAutomatica(key));

    variablesAValidar.forEach((key) => {
        const metadata = catalogo.get(key) || {};
        
        if (metadata.optionalGroup && metadata.optionalGroup.toLowerCase() === 'empresa' && !isEmpresaActiva) {
            return;
        }

        const esOpcional = metadata.requerido === false || key === 'inspeccion.observaciones' || key === 'taller.telefono';
        const valorRaw = valorAnidado(cert.formato_datos_snapshot || {}, key);
        const valor = valorRaw === null || valorRaw === undefined ? '' : String(valorRaw).trim();

        if (!valor) {
            if (!esOpcional) {
                pushError('formato', key, 'CAMPO_REQUERIDO', `Complete ${key}`);
            }
        } else {
            if (metadata.minLength && valor.length < metadata.minLength) {
                pushError('formato', key, 'LONGITUD_INVALIDA', `${metadata.label}: mínimo ${metadata.minLength} caracteres`);
            }
            if (metadata.pattern && !new RegExp(metadata.pattern).test(valor)) {
                pushError('formato', key, 'FORMATO_INVALIDO', `${metadata.label}: ${metadata.patternError || 'formato inválido'}`);
            }
        }
    });
};

const asignarValorAnidado = (objeto, clave, valor) => {
    const partes = String(clave || '').split('.');
    let actual = objeto;
    partes.forEach((parte, index) => {
        if (index === partes.length - 1) actual[parte] = valor;
        else {
            if (!actual[parte] || typeof actual[parte] !== 'object' || Array.isArray(actual[parte])) actual[parte] = {};
            actual = actual[parte];
        }
    });
};

const combinarObjetos = (base, adicional) => {
    const resultado = { ...(base || {}) };
    Object.entries(adicional || {}).forEach(([clave, valor]) => {
        if (valor && typeof valor === 'object' && !Array.isArray(valor)) {
            resultado[clave] = combinarObjetos(resultado[clave], valor);
        } else {
            resultado[clave] = valor;
        }
    });
    return resultado;
};

const TIPOS_CORRELATIVO = Object.freeze({
    GNV_INICIAL: { tipoBase: 'GNV_ANUAL', modalidad: 'INICIAL' },
    GNV_ANUAL: { tipoBase: 'GNV_ANUAL', modalidad: 'ANUAL' },
    GLP_INICIAL: { tipoBase: 'GLP_ANUAL', modalidad: 'INICIAL' },
    GLP_ANUAL: { tipoBase: 'GLP_ANUAL', modalidad: 'ANUAL' },
    CONFORMIDAD: { tipoBase: 'CONFORMIDAD', modalidad: 'UNICA' }
});

const resolverTipoCorrelativo = (clave) => TIPOS_CORRELATIVO[String(clave || '').trim().toUpperCase()] || null;

exports.obtenerTiposActivos = async () => {
    const res = await db.query(`
        SELECT DISTINCT
            CASE
                WHEN t.clave = 'CONFORMIDAD' THEN 'CONFORMIDAD'
                ELSE split_part(t.clave, '_', 1) || '_' || s.modalidad
            END AS clave,
            t.clave AS "tipoBase",
            CASE WHEN t.clave = 'CONFORMIDAD' THEN 'UNICA' ELSE s.modalidad END AS modalidad,
            t.codigo,
            CASE
                WHEN t.clave = 'CONFORMIDAD' THEN 'Conformidad'
                ELSE split_part(t.clave, '_', 1) || ' ' || initcap(lower(s.modalidad))
            END AS nombre
        FROM fg_servicio s
        JOIN fg_tipo_certificado t ON t.clave = s.tipo_certificado_clave
        WHERE t.activo = TRUE
          AND s.activo = TRUE
          AND s.requiere_certificado = TRUE
          AND (t.clave = 'CONFORMIDAD' OR s.modalidad IN ('INICIAL', 'ANUAL'))
        ORDER BY codigo, clave
    `);
    return res.rows;
};

exports.obtenerCorrelativos = async (filters) => {
    let q = `
        WITH operations AS (
            SELECT 
                s.id AS servicio_id,
                s.codigo AS servicio_codigo,
                s.nombre AS servicio_nombre,
                ta.planta_key,
                p.nombre AS planta_nombre,
                t.clave AS tipo_base,
                CASE WHEN t.clave = 'CONFORMIDAD' THEN 'UNICA' ELSE s.modalidad END AS modalidad,
                t.codigo AS tipo_codigo,
                CASE WHEN t.clave = 'CONFORMIDAD' THEN 'Conformidad' ELSE split_part(t.clave, '_', 1) || ' ' || initcap(lower(s.modalidad)) END AS tipo_nombre
            FROM fg_servicio s
            JOIN fg_tarifa ta ON ta.servicio_id = s.id
            JOIN fg_tipo_certificado t ON t.clave = s.tipo_certificado_clave
            JOIN fg_planta p ON p.key = ta.planta_key
            WHERE s.activo = TRUE 
              AND s.requiere_certificado = TRUE 
              AND ta.activo = TRUE
              AND p.activo = TRUE
        ),
        active_ranges AS (
            -- Sólo el rango ACTIVO vigente. Antes tomaba el último insertado
            -- aunque estuviera cerrado, y por eso una combinación con rango
            -- histórico aparecía como si no tuviera rango utilizable.
            SELECT DISTINCT ON (planta_key, tipo_certificado_clave, modalidad)
                id, planta_key, tipo_certificado_clave, modalidad,
                nro_inicio, nro_actual, nro_maximo, activo,
                (nro_maximo - nro_actual) AS disponibles,
                fecha_asignacion, fecha_cierre
            FROM fg_correlativo_certificado
            WHERE activo = TRUE
            ORDER BY planta_key, tipo_certificado_clave, modalidad, id DESC
        ),
        op_counts AS (
            SELECT planta_key, tipo_base, modalidad, COUNT(*) as op_count
            FROM operations
            GROUP BY planta_key, tipo_base, modalidad
        ),
        all_ranges AS (
            SELECT 
                planta_key, tipo_certificado_clave, modalidad,
                json_agg(
                    json_build_object(
                        'id', id,
                        'nroInicio', nro_inicio,
                        'nroActual', nro_actual,
                        'nroMaximo', nro_maximo,
                        'activo', activo,
                        'disponibles', (nro_maximo - nro_actual),
                        'fechaAsignacion', fecha_asignacion,
                        'fechaCierre', fecha_cierre
                    ) ORDER BY id DESC
                ) as historial
            FROM fg_correlativo_certificado
            GROUP BY planta_key, tipo_certificado_clave, modalidad
        )
        SELECT 
            o.servicio_id AS "servicioId",
            o.servicio_codigo AS "servicioCodigo",
            o.servicio_nombre AS "servicioNombre",
            o.planta_key AS "plantaKey",
            o.planta_nombre AS "plantaNombre",
            CASE WHEN o.tipo_base = 'CONFORMIDAD' THEN 'CONFORMIDAD' ELSE split_part(o.tipo_base, '_', 1) || '_' || o.modalidad END AS "tipoCertificadoClave",
            o.tipo_base AS "tipoBaseOriginal",
            o.modalidad,
            o.tipo_nombre AS "tipoNumeracionNombre",
            'DG-' || o.tipo_codigo AS "prefijo",
            r.id AS "rangoId",
            r.nro_inicio AS "nroInicio",
            r.nro_actual AS "nroActual",
            r.nro_maximo AS "nroMaximo",
            r.disponibles,
            (c.op_count > 1) AS "compartido",
            COALESCE(ar.historial, '[]'::json) AS "historial",
            CASE 
                WHEN r.id IS NULL THEN 'SIN_RANGO'
                WHEN r.activo = FALSE AND r.disponibles > 0 THEN 'HISTORICO'
                WHEN r.disponibles <= 0 THEN 'AGOTADO'
                WHEN r.disponibles > 0 AND r.disponibles <= 50 THEN 'PROXIMO_A_AGOTARSE'
                ELSE 'ACTIVO'
            END AS estado
        FROM operations o
        JOIN op_counts c ON c.planta_key = o.planta_key AND c.tipo_base = o.tipo_base AND c.modalidad = o.modalidad
        LEFT JOIN active_ranges r ON r.planta_key = o.planta_key 
                                 AND r.tipo_certificado_clave = o.tipo_base 
                                 AND r.modalidad = o.modalidad
        LEFT JOIN all_ranges ar ON ar.planta_key = o.planta_key 
                               AND ar.tipo_certificado_clave = o.tipo_base 
                               AND ar.modalidad = o.modalidad
        WHERE 1=1
    `;
    const params = [];
    if (filters.plantaKey) {
        params.push(filters.plantaKey);
        q += ` AND o.planta_key = $${params.length}`;
    }
    if (filters.tipo) {
        const tipo = resolverTipoCorrelativo(filters.tipo);
        if (!tipo) return [];
        params.push(tipo.tipoBase);
        q += ` AND o.tipo_base = $${params.length}`;
        params.push(tipo.modalidad);
        q += ` AND o.modalidad = $${params.length}`;
    }
    
    q += ` ORDER BY o.servicio_codigo`;
    
    const res = await db.query(q, params);
    return res.rows;
};

exports.obtenerRangoActivo = async (plantaKey, tipo) => {
    const tipoCorrelativo = resolverTipoCorrelativo(tipo);
    if (!tipoCorrelativo) throw new Error('TIPO_NOT_FOUND');
    const q = `
        SELECT c.id, c.planta_key AS "plantaKey", p.nombre AS "plantaNombre",
               $3 AS "tipoClave", c.tipo_certificado_clave AS "tipoBase", c.modalidad,
               t.codigo AS "tipoCodigo", t.nombre AS "tipoNombre",
               c.nro_inicio AS "nroInicio", c.nro_actual AS "nroActual", c.nro_maximo AS "nroMaximo",
               c.activo, (c.nro_maximo - c.nro_actual) AS disponibles,
               (c.nro_actual >= c.nro_maximo) AS agotado,
               c.fecha_asignacion AS "fechaAsignacion", c.fecha_cierre AS "fechaCierre"
        FROM fg_correlativo_certificado c
        JOIN fg_planta p ON p.key = c.planta_key
        JOIN fg_tipo_certificado t ON t.clave = c.tipo_certificado_clave
        WHERE c.planta_key = $1 AND c.tipo_certificado_clave = $2
          AND c.modalidad = $4 AND c.activo = true
    `;
    const res = await db.query(q, [plantaKey, tipoCorrelativo.tipoBase, String(tipo).toUpperCase(), tipoCorrelativo.modalidad]);
    if (res.rowCount === 0) throw new Error('RANGO_NOT_FOUND');
    return res.rows[0];
};

exports.cerrarRango = async (id) => {
    const qCheck = 'SELECT activo FROM fg_correlativo_certificado WHERE id = $1';
    const resCheck = await db.query(qCheck, [id]);
    if (resCheck.rowCount === 0) throw new Error('RANGO_NOT_FOUND');
    
    if (!resCheck.rows[0].activo) {
        return { message: 'El rango ya se encontraba cerrado' };
    }
    
    const qUp = `
        UPDATE fg_correlativo_certificado 
        SET activo = false, fecha_cierre = CURRENT_TIMESTAMP, fecha_modificacion = CURRENT_TIMESTAMP 
        WHERE id = $1
    `;
    await db.query(qUp, [id]);
    return { message: 'Rango cerrado correctamente' };
};

// ============================================
// FASE 3: BORRADORES DE CERTIFICADOS
// ============================================

const faregasAuthService = require('./faregas-auth.service');

const PASOS_BORRADOR = Object.freeze([
    'DATOS_INICIALES',
    'VEHICULO',
    'PREVISUALIZACION',
    'PAGO',
    'FACTURACION',
    'VERIFICACION_EMISION'
]);

// Función helper para validar si el usuario puede acceder a la planta del certificado
const validarAccesoCertificado = async (username, perfilId, plantaKey) => {
    const acceso = await faregasAuthService.validarAccesoPlanta(username, perfilId, plantaKey);
    if (!acceso) {
        throw new Error('PLANTA_NO_AUTORIZADA');
    }
};

const normalizarFechaFiltro = (valor) => {
    const fecha = String(valor || '').trim();
    if (!fecha) return '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new Error('FECHA_INVALIDA');
    const fechaUtc = new Date(`${fecha}T00:00:00.000Z`);
    if (Number.isNaN(fechaUtc.getTime()) || fechaUtc.toISOString().slice(0, 10) !== fecha) {
        throw new Error('FECHA_INVALIDA');
    }
    return fecha;
};

// Día de Lima con el que se filtra el panel: el de emisión o, si no se emitió, el de creación. La base guarda la creación
// en su propia zona horaria; sin convertirla, un borrador creado después de las 7 p. m. pasaba al día siguiente.
const DIA_DEL_PANEL = "COALESCE(c.fecha_emision, (c.fecha_creacion::timestamptz AT TIME ZONE 'America/Lima')::date)";

exports.obtenerBorradores = async (page = 1, pageSize = 10, search = '', userContext, filtrosFecha = {}) => {
    // Compatibilidad con llamadas internas anteriores: (page, pageSize, userContext).
    if (search && typeof search === 'object' && !userContext) {
        userContext = search;
        search = '';
    }
    if (page < 1) page = 1;
    if (pageSize < 1) pageSize = 10;
    if (pageSize > 100) pageSize = 100;

    const offset = (page - 1) * pageSize;

    // 1. Obtener plantas permitidas
    const pRes = await faregasAuthService.getPlantasPorUsuario(userContext.username, userContext.perfil_id);
    // Validar acceso (opcional si getPlantasPorUsuario ya valida que esté en la lista, pero la regla dice "SEDE ACTIVA" que es userContext.planta_key)
    const tieneAcceso = pRes.some(p => p.key === userContext.planta_key);
    if (!tieneAcceso) {
        return { data: [], total: 0, page, pageSize, totalPages: 0 };
    }

    const termino = String(search || '').trim();
    const fechaDesde = normalizarFechaFiltro(filtrosFecha.fechaDesde);
    const fechaHasta = normalizarFechaFiltro(filtrosFecha.fechaHasta);
    if (Boolean(fechaDesde) !== Boolean(fechaHasta)) throw new Error('RANGO_FECHAS_INCOMPLETO');
    if (fechaDesde && fechaDesde > fechaHasta) throw new Error('RANGO_FECHAS_INVALIDO');

    const parametrosBase = [userContext.planta_key];
    const condiciones = ['c.planta_key = $1']; // Se removio filtro de estado para mostrar todos
    const estadoCertificado = filtrosFecha && filtrosFecha.estado ? filtrosFecha.estado : '';
    if (estadoCertificado && estadoCertificado !== 'TODOS') {
        parametrosBase.push(estadoCertificado);
        const indiceEstado = parametrosBase.length;
        condiciones.push(`c.estado = $${indiceEstado}`);
    }
    if (termino) {
        parametrosBase.push(`%${termino}%`);
        const indiceBusqueda = parametrosBase.length;
        condiciones.push(`(
            c.id::text ILIKE $${indiceBusqueda}
            OR COALESCE(v.placa, '') ILIKE $${indiceBusqueda}
            OR COALESCE(tit.nro_documento, '') ILIKE $${indiceBusqueda}
            OR COALESCE(tit.nombre_razon_social, '') ILIKE $${indiceBusqueda}
            OR COALESCE(f.nro_documento, '') ILIKE $${indiceBusqueda}
            OR COALESCE(f.nombre_razon_social, '') ILIKE $${indiceBusqueda}
            OR COALESCE(c.numero_certificado, '') ILIKE $${indiceBusqueda}
            OR EXISTS (SELECT 1 FROM fg_certificado_reemplazo ra WHERE ra.certificado_id = c.id AND ra.numero_anterior ILIKE $${indiceBusqueda})
        )`);
    }
    if (fechaDesde && fechaHasta) {
        parametrosBase.push(fechaDesde);
        const indiceDesde = parametrosBase.length;
        parametrosBase.push(fechaHasta);
        const indiceHasta = parametrosBase.length;
        condiciones.push(`${DIA_DEL_PANEL} BETWEEN $${indiceDesde}::date AND $${indiceHasta}::date`);
    } else {
        condiciones.push(`${DIA_DEL_PANEL} = (now() AT TIME ZONE 'America/Lima')::date`);
    }
    const filtroWhere = condiciones.join('\n        AND ');
    const qTotal = `
        SELECT COUNT(DISTINCT c.id)
        FROM fg_certificado c
        LEFT JOIN fg_certificado_vehiculo v ON v.certificado_id = c.id
        LEFT JOIN fg_certificado_titular tit ON tit.certificado_id = c.id AND tit.orden = 1
        LEFT JOIN fg_facturacion f ON f.certificado_id = c.id
        WHERE ${filtroWhere}`;
    const resTotal = await db.query(qTotal, parametrosBase);
    const total = parseInt(resTotal.rows[0].count);

    if (total === 0) {
        return { data: [], total: 0, page, pageSize, totalPages: 0 };
    }

    const { tieneColumna } = require('./faregas-columna-compat.service');
    const soportaFechaHora = await tieneColumna('fg_certificado', 'fecha_hora_emision');
    const columnaFechaHora = soportaFechaHora ? 'c.fecha_hora_emision AS "fechaHoraEmision",' : 'NULL::timestamptz AS "fechaHoraEmision",';
    const columnaOrderByEmision = soportaFechaHora ? 'c.fecha_hora_emision,' : '';
    // Etiquetas "Por esquela" y "Reemplazado" con enlace en ambos sentidos. Sin la migración 019 quedan vacías.
    const columnaEsquela = await require('./faregas-certificado-esquela.service').tablasInstaladas()
        ? `(SELECT json_build_object('estado', e.estado, 'origenCertificadoId', e.origen_certificado_id,
                'origenNumero', COALESCE(o.numero_certificado, e.numero_certificado_origen))
             FROM fg_certificado_esquela e JOIN fg_certificado o ON o.id = e.origen_certificado_id
             WHERE e.certificado_id = c.id) AS "esquela",
           (SELECT json_build_object('certificadoId', e.certificado_id, 'numero', n.numero_certificado,
                'tipoOrigen', e.tipo_origen)
             FROM fg_certificado_esquela e JOIN fg_certificado n ON n.id = e.certificado_id
             WHERE e.origen_certificado_id = c.id AND e.estado = 'EMITIDO') AS "reemplazadoPorEsquela",`
        : 'NULL::json AS "esquela", NULL::json AS "reemplazadoPorEsquela",';

    const qData = `
        SELECT 
            c.id, 
            c.fecha_creacion AS "fechaCreacion",
            c.fecha_modificacion AS "fechaActualizacion",
            to_char(c.fecha_emision, 'DD/MM/YYYY') AS "fechaEmision",
            ${columnaFechaHora}
            c.numero_certificado AS "numeroCertificado",
            (SELECT json_agg(json_build_object('tipo', ra.tipo, 'numeroAnterior', ra.numero_anterior, 'numeroNuevo', ra.numero_nuevo)
                ORDER BY ra.orden) FROM fg_certificado_reemplazo ra WHERE ra.certificado_id = c.id) AS reemplazos,
            ${columnaEsquela}
            c.estado,
            c.fecha_anulacion AS "fechaAnulacion",
            c.motivo_anulacion AS "motivoAnulacion",
            c.usuario_anulacion AS "usuarioAnulacion",
            c.paso_actual AS "pasoActual",
            v.placa,
            tit.nro_documento AS "clienteDocumento",
            tit.nombre_razon_social AS "clienteNombre",
            tit.tipo_documento AS "propietarioTipoDocumento",
            tit.nro_documento AS "propietarioDocumento",
            tit.nombre_razon_social AS "propietarioNombre",
            f.tipo_documento_cliente AS "facturacionTipoDocumento",
            f.nro_documento AS "facturacionDocumento",
            f.nombre_razon_social AS "facturacionNombre",
            t.clave AS "tipoCertificadoClave",
            s.modalidad,
            COALESCE(s.nombre, t.nombre) AS "conceptoVehicular",
            op.estado AS "estadoPago",
            f.estado AS "estadoFacturacion",
            f.id AS "facturacionId",
            f.fecha_documento::text AS "fechaDocumentoFiscal",
            f.proveedor AS "facturacionProveedor",
            f.serie AS "facturacionSerie",
            f.numero AS "facturacionNumero",
            importe_final.importe_final AS "importeFinal",
            (importe_final.importe_final IS NOT NULL
             AND ABS(importe_final.importe_final) < 0.005) AS "anulacionImporteCero",
            (importe_final.importe_final IS NULL) AS "anulacionImporteNoDeterminable",
            f.aceptada_sunat AS "aceptadaSunat",
            f.entorno_facturador AS "entornoFacturador",
            f.enlace_pdf AS "enlacePdf",
            f.enlace_xml AS "enlaceXml",
            f.enlace_pdf_faregas AS "enlacePdfFaregas",
            f.nro_comprobante AS "nroComprobante",
            (clock_timestamp() >= emision_factura.fecha_emision
             AND clock_timestamp() < emision_factura.fecha_emision + INTERVAL '24 hours') AS "anulacionEnPlazo",
            (EXTRACT(EPOCH FROM (emision_factura.fecha_emision + INTERVAL '24 hours')::timestamptz) * 1000) AS "anulacionHastaMs",
            anulacion.id AS "anulacionId",
            anulacion.estado AS "estadoAnulacion",
            anulacion.sunat_description AS "descripcionAnulacion",
            nota_credito.id AS "notaCreditoId",
            nota_credito.estado AS "estadoNotaCredito",
            nota_credito.nro_comprobante AS "nroNotaCredito",
            nota_credito.tipo AS "tipoNotaCredito",
            nota_credito.no_encontrada AS "notaCreditoNoEncontrada",
            (f.id IS NOT NULL AND ${NO_ENCONTRADO_EN_NUBEFACT_SQL('facturacion_id', 'f.id')}) AS "comprobanteNoEncontrado",
            nota_total.numero AS "nroNotaCreditoTotal",
            nota_total.id AS "notaCreditoTotalId",
            nota_total.demo AS "notaCreditoTotalDemo",
            (nota_credito.enlace_pdf IS NOT NULL AND BTRIM(nota_credito.enlace_pdf) <> '') AS "notaCreditoPdfDisponible",
            solicitud."solicitudOperacionId" AS "solicitudOperacionId",
            solicitud."solicitudOperacionEstado" AS "solicitudOperacionEstado",
            solicitud."solicitudOperacionTipo" AS "solicitudOperacionTipo",
            solicitud."solicitudOperacionMotivo" AS "solicitudOperacionMotivo",
            solicitud."solicitudOperacionResultadoFiscal" AS "solicitudOperacionResultadoFiscal"
        FROM fg_certificado c
        LEFT JOIN fg_certificado_vehiculo v ON c.id = v.certificado_id
        LEFT JOIN fg_certificado_titular tit ON c.id = tit.certificado_id AND tit.orden = 1
        LEFT JOIN fg_tipo_certificado t ON c.tipo_certificado_clave = t.clave
        LEFT JOIN fg_tarifa ta ON ta.codigo = c.tarifa_codigo AND ta.planta_key = c.planta_key
        LEFT JOIN fg_servicio s ON s.id = ta.servicio_id
        LEFT JOIN fg_orden_pago op ON op.certificado_id = c.id
        LEFT JOIN fg_facturacion f ON f.certificado_id = c.id
        LEFT JOIN LATERAL (
            SELECT dc.importe_final
            FROM fg_descuentocomprobante dc
            WHERE dc.certificado_id = c.id
              AND dc.estado IN ('RESERVADO', 'APLICADO')
            ORDER BY dc.id DESC
            LIMIT 1
        ) descuento ON TRUE
        LEFT JOIN LATERAL (
            SELECT COALESCE(
                op.importe_total,
                f.importe_total,
                CASE WHEN descuento.importe_final IS NOT NULL
                     THEN descuento.importe_final + CASE WHEN c.producto_chip_id IS NOT NULL
                         THEN COALESCE(c.precio_chip, 0) ELSE 0 END
                     ELSE NULL END,
                CASE WHEN c.precio_certificado IS NOT NULL
                     THEN c.precio_certificado + CASE WHEN c.producto_chip_id IS NOT NULL
                         THEN COALESCE(c.precio_chip, 0) ELSE 0 END
                     ELSE NULL END
            ) AS importe_final
        ) importe_final ON TRUE
        LEFT JOIN LATERAL (
            SELECT MIN(COALESCE(fi.fecha_finalizacion, fi.fecha_creacion)::timestamptz) AS fecha_emision
            FROM fg_facturacion_intento fi
            WHERE fi.facturacion_id = f.id
              AND fi.estado IN ('ACEPTADO', 'PENDIENTE_SUNAT')
        ) emision_factura ON TRUE
        LEFT JOIN LATERAL (
            SELECT a.id, a.estado, a.sunat_description
            FROM fg_documento_anulacion a
            WHERE a.facturacion_id = f.id
            ORDER BY a.id DESC
            LIMIT 1
        ) anulacion ON TRUE
        LEFT JOIN LATERAL (
            SELECT nc.id, ${ESTADO_NOTA_SQL('nc')} AS estado, nc.nro_comprobante, nc.enlace_pdf,
                ${NO_ENCONTRADO_EN_NUBEFACT_SQL('credito_id', 'nc.id')} AS no_encontrada,
                CASE WHEN LPAD(nc.motivo_codigo, 2, '0') = '03' THEN 'CORRECCION'
                     WHEN LPAD(nc.motivo_codigo, 2, '0') IN ('01', '02') AND ABS(nc.importe_total - f.importe_total) <= 0.02 THEN 'TOTAL'
                     ELSE 'PARCIAL' END AS tipo
            FROM fg_credito nc
            WHERE nc.facturacion_id = f.id
            ORDER BY nc.id DESC
            LIMIT 1
        ) nota_credito ON TRUE
        LEFT JOIN LATERAL (${NOTA_CREDITO_TOTAL_SQL('c.id')}) nota_total ON TRUE
        LEFT JOIN LATERAL (
            SELECT s.id AS "solicitudOperacionId", s.estado AS "solicitudOperacionEstado",
                   s.tipo_operacion AS "solicitudOperacionTipo", s.motivo AS "solicitudOperacionMotivo",
                   s.resultado_fiscal AS "solicitudOperacionResultadoFiscal"
            FROM fg_solicitud_operacion s
            WHERE s.certificado_id = c.id
            ORDER BY (s.estado = ANY(ARRAY['PENDIENTE_APROBACION','APROBADA','EN_EJECUCION','REQUIERE_INTERVENCION'])) DESC,
                     s.fecha_solicitud DESC,
                     s.id DESC
            LIMIT 1
        ) solicitud ON TRUE
        WHERE ${filtroWhere}
        ORDER BY CASE
            WHEN c.estado = 'EMITIDO' THEN COALESCE(
                ${columnaOrderByEmision}
                (SELECT MAX(a.fecha_evento)
                 FROM fg_auditoria_acceso a
                 WHERE a.evento = 'CERTIFICADO_EMITIDO'
                   AND a.certificado_id = c.id),
                c.fecha_emision::timestamp
            )
            ELSE COALESCE(c.fecha_modificacion, c.fecha_creacion)
        END DESC,
        c.id DESC
        LIMIT $${parametrosBase.length + 1} OFFSET $${parametrosBase.length + 2}
    `;

    const resData = await db.query(qData, [...parametrosBase, pageSize, offset]);

    return {
        data: resData.rows,
        total,
        page,
        pageSize,
        totalPages: Math.ceil(total / pageSize)
    };
};

const construirImportesBorrador = (tarifa) => {
    const productoFacturacionCertificadoId = tarifa.producto_facturacion_id || null;
    const precioCertificado = Number(tarifa.precio);
    const requiereChip = tarifa.requiere_chip === true;
    const productoChipId = requiereChip ? (tarifa.producto_chip_id || null) : null;
    const productoFacturacionChipId = requiereChip ? (tarifa.chip_producto_facturacion_id || null) : null;
    const precioChip = requiereChip && tarifa.chip_precio !== null
        ? Number(tarifa.chip_precio)
        : null;
    const unidadChipFiscal = String(tarifa.chip_producto_unidad || '').trim().toUpperCase();
    const afectacionChipFiscal = String(tarifa.chip_producto_afectacion_igv || '').trim();
    const codigoSunatChipFiscal = String(tarifa.chip_producto_codigo_sunat || '').trim();
    const productoFiscalChipValido = Boolean(productoFacturacionChipId)
        && Boolean(String(tarifa.chip_producto_sku || '').trim())
        && Boolean(String(tarifa.chip_producto_descripcion || '').trim())
        && ['NIU', 'ZZ'].includes(unidadChipFiscal)
        && afectacionChipFiscal === '10'
        && (!codigoSunatChipFiscal || /^\d{8}$/.test(codigoSunatChipFiscal));
    if (requiereChip && (!productoChipId || !productoFiscalChipValido || !Number.isFinite(precioChip) || precioChip <= 0)) {
        const error = new Error('CONFIGURACION_CHIP_INCOMPLETA');
        error.status = 409;
        error.detalles = {
            productoChipId: productoChipId ? Number(productoChipId) : null,
            faltaProductoFisico: !productoChipId,
            faltaProductoFiscalVenta: !productoFiscalChipValido,
            faltaPrecioChip: !Number.isFinite(precioChip) || precioChip <= 0
        };
        throw error;
    }
    const importeTotal = Number((precioCertificado + (precioChip || 0)).toFixed(2));
    return { productoFacturacionCertificadoId, precioCertificado, productoChipId, productoFacturacionChipId, precioChip, importeTotal };
};

exports.crearBorrador = async (data, userContext) => {
    // data: tarifaCodigo, clienteId, observaciones
    // userContext: username, perfil_id, planta_key
    
    const { tarifaCodigo, clienteId, observaciones, placa, categoria, tallerNombre } = data;
    const { username, planta_key } = userContext;

    if (!tarifaCodigo) {
        throw new Error('TARIFA_REQUERIDA');
    }

    // Validar tarifa y obtener tipo_certificado_clave
    const tarifa = tarifasService.validarTarifaCertificacion(
        await tarifasService.obtenerTarifaOperativaPorCodigo(planta_key, tarifaCodigo)
    );

    const tipoCertificadoClave = tarifa.tipo_certificado_clave;
    const esInspeccionTaller = tarifa.tipo_flujo === 'TALLER_INSPECCION';
    const nombreTallerNormalizado = esInspeccionTaller ? validarNombreTaller(tallerNombre, { permitirVacio: true }) : '';

    if (observaciones && observaciones.length > 250 && tipoCertificadoClave && tipoCertificadoClave.startsWith('GNV')) {
        const err = new Error('Las observaciones no pueden superar los 250 caracteres.');
        err.status = 400;
        throw err;
    }

    // Validar tipo (sólo por si acaso)
    const tipo = await db.query('SELECT activo FROM fg_tipo_certificado WHERE clave = $1', [tipoCertificadoClave]);
    if (tipo.rowCount === 0) throw new Error('TIPO_NOT_FOUND');
    if (!tipo.rows[0].activo) throw new Error('TIPO_INACTIVO');

    // No se crea un GNV en una sede sin entidad autorizada. La misma fuente se
    // vuelve a consultar al guardar para normalizar también borradores antiguos.
    if (tipoCertificadoClave === 'GNV_ANUAL') {
        await resolverTallerGnvPorPlanta(db, planta_key);
    }

    // Validar cliente si viene informado
    if (clienteId) {
        const cli = await db.query('SELECT estado FROM fg_cliente WHERE id = $1', [clienteId]);
        if (cli.rowCount === 0) throw new Error('CLIENTE_NOT_FOUND');
        if (!cli.rows[0].estado) throw new Error('CLIENTE_INACTIVO');
    }

    const { productoFacturacionCertificadoId, precioCertificado, productoChipId, productoFacturacionChipId, precioChip, importeTotal } = construirImportesBorrador(tarifa);

    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const res = await client.query(`
            INSERT INTO fg_certificado (
                tipo_certificado_clave, tarifa_codigo, cliente_id, planta_key,
                numero_certificado, fecha_emision, estado, paso_actual,
                observaciones, usuario_creacion, usuario_modificacion,
                producto_facturacion_certificado_id, precio_certificado,
                producto_chip_id, producto_facturacion_chip_id, precio_chip, importe_total
            ) VALUES (
                $1, $2, $3, $4, NULL, NULL, 'BORRADOR', 'DATOS_INICIALES', $5, $6, $6,
                $7, $8, $9, $10, $11, $12
            ) RETURNING id, estado, paso_actual AS "pasoActual"
        `, [
            tipoCertificadoClave, tarifaCodigo, clienteId || null, planta_key,
            observaciones || null, username,
            productoFacturacionCertificadoId, precioCertificado,
            productoChipId, productoFacturacionChipId, precioChip, importeTotal
        ]);
        const borrador = res.rows[0];
        if (esInspeccionTaller) {
            await client.query(`
                UPDATE fg_certificado
                SET formato_datos_snapshot = jsonb_set(
                    COALESCE(formato_datos_snapshot, '{}'::jsonb),
                    '{taller,nombre}', to_jsonb($2::text), TRUE
                )
                WHERE id = $1
            `, [borrador.id, nombreTallerNormalizado]);
        } else {
            await client.query(`
                INSERT INTO fg_certificado_vehiculo (certificado_id, placa, categoria)
                VALUES ($1, $2, $3)
                ON CONFLICT (certificado_id) DO UPDATE
                SET placa = EXCLUDED.placa, categoria = EXCLUDED.categoria
            `, [borrador.id, placa || null, categoria || null]);
        }
        await client.query('COMMIT');
        return borrador;
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
};

exports.obtenerBorradorCompleto = async (id, userContext) => {
    // Cabecera
    const qCab = `
        SELECT c.*, ${VENCIMIENTO_BORRADOR_SQL} AS borrador_vence_en_ms,
               t.codigo AS tipo_codigo, t.nombre AS tipo_nombre,
               p.nombre AS planta_nombre,
               cl.tipo_documento AS cliente_tipo_doc, cl.nro_documento AS cliente_nro_doc, cl.nombre_razon_social AS cliente_nombre,
               s.codigo AS servicio_codigo, s.nombre AS servicio_nombre, s.modalidad AS servicio_modalidad,
               s.tipo_flujo AS servicio_tipo_flujo, s.formato_id AS servicio_formato_id,
               f.nombre AS formato_nombre, f.codigo AS formato_codigo,
               f.motor AS formato_motor, f.es_protegido AS formato_es_protegido,
               fv.id AS formato_version_resuelta_id, fv.version AS formato_version,
               fv.estado AS formato_version_estado, fv.motor AS formato_version_motor,
               fv.configuracion AS formato_version_configuracion,
               ta.precio AS tarifa_precio
        FROM fg_certificado c
        LEFT JOIN fg_tipo_certificado t ON c.tipo_certificado_clave = t.clave
        LEFT JOIN fg_planta p ON c.planta_key = p.key
        LEFT JOIN fg_cliente cl ON c.cliente_id = cl.id
        LEFT JOIN fg_tarifa ta ON ta.codigo = c.tarifa_codigo AND ta.planta_key = c.planta_key
        LEFT JOIN fg_servicio s ON s.id = ta.servicio_id
        LEFT JOIN fg_certificado_formato f ON f.id = s.formato_id
        LEFT JOIN LATERAL (
            SELECT version.id, version.version, version.estado, version.motor, version.configuracion
            FROM fg_certificado_formato_version version
            WHERE version.formato_id = f.id
              AND (
                version.id = c.formato_version_id
                OR version.estado = 'VIGENTE'
                OR (version.estado = 'BORRADOR' AND f.es_protegido = FALSE)
              )
            ORDER BY
                CASE
                    WHEN version.id = c.formato_version_id THEN 0
                    WHEN version.estado = 'VIGENTE' THEN 1
                    ELSE 2
                END,
                version.version DESC
            LIMIT 1
        ) fv ON TRUE
        WHERE c.id = $1
    `;
    const resCab = await db.query(qCab, [id]);
    if (resCab.rowCount === 0) throw new Error('CERTIFICADO_NOT_FOUND');
    
    const cert = resCab.rows[0];

    // Validar politica de planta
    await validarAccesoCertificado(userContext.username, userContext.perfil_id, cert.planta_key);

    // Certificación por esquela: la modalidad se hereda de la operación original. Completa los borradores que
    // quedaron con la cabecera técnica sin modalidad antes de leerla (no hace nada en un borrador normal).
    if (cert.estado === 'BORRADOR') {
        const modalidadEsquela = await require('./faregas-certificado-esquela.service').asegurarModalidadBorrador(id);
        if (modalidadEsquela) cert.servicio_modalidad = modalidadEsquela;
    }

    // Snapshot Vehicular
    const qVeh = `SELECT * FROM fg_certificado_vehiculo WHERE certificado_id = $1`;
    const resVeh = await db.query(qVeh, [id]);
    
    // Titulares
    const qTit = `SELECT * FROM fg_certificado_titular WHERE certificado_id = $1 ORDER BY orden ASC`;
    const resTit = await db.query(qTit, [id]);
    const esquelaService = require('./faregas-certificado-esquela.service');
    const esquela = await esquelaService.resumenPorCertificado(id).catch((error) => {
        if (error.code === '42P01') return null;
        throw error;
    });
    const situacionEsquela = await esquelaService.situacionReemplazo(id).catch(() => null);
    const chipSeleccion = cert.producto_chip_id
        ? await chipCertificadoService.obtener(db, id)
        : esquela?.chip ? {
            // Certificación por esquela: el chip ya asignado a la operación original. No se consume otro.
            requiereChip: false,
            productoChipId: null,
            seleccionado: true,
            origen: 'ESQUELA',
            chip: { id: esquela.chip.id, numeroChip: esquela.chip.numeroChip, estado: 'VENDIDO', plantaKey: null,
                productoInventariableId: null, productoCodigo: 'CHIP', productoNombre: 'Chip de la operación original' }
        } : {
            requiereChip: false,
            productoChipId: null,
            seleccionado: false,
            chip: null
        };

    const versionConfig = configuracionFormato(cert.formato_version_configuracion);
    const variablesConfiguradas = Array.isArray(versionConfig.variables_usadas)
        ? versionConfig.variables_usadas
        : [];
    const variablesHtml = cert.formato_version_motor === 'HTML_DINAMICO'
        ? extraerVariablesHtml(versionConfig.html || '')
        : [];
    const variablesUsadas = [...new Set([...variablesConfiguradas, ...variablesHtml]
        .map((key) => String(key || '').trim())
        .filter((key) => CLAVE_VARIABLE_FORMATO.test(key)))];
    const catalogoPorClave = new Map(obtenerCatalogoVariables(versionConfig).map((variable) => [variable.key, variable]));
    const valoresBase = combinarObjetos({
        certificado: {
            numero: cert.numero_certificado || '',
            fecha_emision: cert.fecha_emision || '',
            modalidad: cert.servicio_modalidad || '',
            titulo: tituloCertificadoDinamico({
                tipoFlujo: cert.servicio_tipo_flujo,
                tipoCertificadoClave: cert.tipo_certificado_clave,
                modalidad: cert.servicio_modalidad,
                fallback: cert.tipo_nombre || cert.servicio_nombre || ''
            })
        },
        taller: {
            nombre: cert.entidad_certificadora_nombre || '',
            direccion: cert.lugar_emision || '',
            telefono: cert.telefono_certificadora || '',
            ciudad: '',
            representante_legal: '',
            numero_autorizacion: cert.resolucion_directoral || ''
        },
        empresa: {
            razon_social: cert.cliente_nombre || '',
            ruc: cert.cliente_nro_doc || '',
            resolucion: cert.resolucion_directoral || '',
            direccion: cert.domicilio_fiscal || '',
            telefono: cert.telefono_certificadora || ''
        },
        inspeccion: {
            tipo_combustible: tipoCombustibleCertificado(cert.tipo_certificado_clave),
            observaciones: cert.observaciones || '',
            fecha_proxima_inspeccion: ''
        }
    }, cert.formato_datos_snapshot || {});
    const camposFormato = variablesUsadas
        .filter((key) => !esVariableFormatoAutomatica(key))
        .map((key) => {
            const variable = catalogoPorClave.get(key) || {};
            const esOpcional = variable.requerido === false || key === 'inspeccion.observaciones' || key === 'taller.telefono';
            const label = key === 'taller.telefono' ? 'TELÉFONO (OPCIONAL)' : (variable.label || key.split('.').pop().replaceAll('_', ' '));
            return {
                key,
                label,
                grupo: variable.grupo || 'Datos del certificado',
                optionalGroup: variable.optionalGroup,
                tipo: variable.tipo === 'date' ? 'date' : 'text',
                requerido: !esOpcional,
                minLength: variable.minLength,
                maxLength: variable.maxLength,
                pattern: variable.pattern,
                patternError: variable.patternError,
                inputMode: variable.inputMode,
                soloDigitos: variable.soloDigitos,
                valor: valorAnidado(valoresBase, key) ?? ''
            };
        });

    const formatoDatosSnapshot = { ...(cert.formato_datos_snapshot || {}) };
    const representacionHtmlEmitida = typeof formatoDatosSnapshot.__representacion_html_emitida === 'string'
        ? formatoDatosSnapshot.__representacion_html_emitida
        : null;
    delete formatoDatosSnapshot.__representacion_html_emitida;
    const reemplazos = cert.estado === 'BORRADOR' || !cert.numero_certificado
        ? [] : await require('./faregas-certificado-reemplazo.service').historial(cert.id);

    const respuesta = {
        id: cert.id,
        estado: cert.estado,
        pasoActual: cert.paso_actual,
        tarifaCodigo: cert.tarifa_codigo,
        servicio: cert.servicio_codigo ? {
            codigo: cert.servicio_codigo,
            nombre: cert.servicio_nombre,
            modalidad: cert.servicio_modalidad,
            tipoFlujo: cert.servicio_tipo_flujo,
            precio: cert.tarifa_precio === null ? null : Number(cert.tarifa_precio)
        } : null,
        fechaCreacion: cert.fecha_creacion,
        borradorVenceEnMs: cert.estado === 'BORRADOR' ? Number(cert.borrador_vence_en_ms) : null,
        fechaActualizacion: cert.fecha_modificacion,
        tipo: {
            clave: cert.tipo_certificado_clave,
            codigo: cert.tipo_codigo,
            nombre: cert.tipo_nombre
        },
        planta: {
            key: cert.planta_key,
            nombre: cert.planta_nombre
        },
        cliente: cert.cliente_id ? {
            id: cert.cliente_id,
            tipoDocumento: cert.cliente_tipo_doc,
            nroDocumento: cert.cliente_nro_doc,
            nombreRazonSocial: cert.cliente_nombre
        } : null,
        numeroCertificado: cert.numero_certificado,
        reemplazos,
        fechaAnulacion: cert.fecha_anulacion || null,
        motivoAnulacion: cert.motivo_anulacion || null,
        usuarioAnulacion: cert.usuario_anulacion || null,
        notaCreditoTotal: cert.estado === 'BORRADOR' ? null : await notaCreditoTotal(db, cert.id),
        fechaEmision: cert.fecha_emision,
        fechaHoraEmision: cert.fecha_hora_emision || null,
        observaciones: cert.observaciones,
        entidadCertificadoraNombre: cert.entidad_certificadora_nombre,
        resolucionDirectoral: cert.resolucion_directoral,
        domicilioFiscal: cert.domicilio_fiscal,
        telefonoCertificadora: cert.telefono_certificadora,
        lugarEmision: cert.lugar_emision,
        formatoDatosSnapshot,
        formatoVersionAsignadaId: cert.formato_version_id || null,
        formatoVersionId: cert.formato_version_resuelta_id || cert.formato_version_id || null,
        comercial: {
            productoFacturacionCertificadoId: cert.producto_facturacion_certificado_id ? Number(cert.producto_facturacion_certificado_id) : null,
            precioCertificado: cert.precio_certificado === null ? null : Number(cert.precio_certificado),
            requiereChip: Boolean(cert.producto_chip_id),
            productoChipId: cert.producto_chip_id ? Number(cert.producto_chip_id) : null,
            productoFacturacionChipId: cert.producto_facturacion_chip_id ? Number(cert.producto_facturacion_chip_id) : null,
            precioChip: cert.precio_chip === null ? null : Number(cert.precio_chip),
            importeTotal: cert.importe_total === null ? null : Number(cert.importe_total)
        },
        formatoFormulario: cert.servicio_formato_id && cert.formato_version_resuelta_id ? {
            formatoId: cert.servicio_formato_id,
            formatoNombre: cert.formato_nombre,
            formatoCodigo: cert.formato_codigo,
            versionId: cert.formato_version_resuelta_id,
            version: cert.formato_version,
            versionEstado: cert.formato_version_estado,
            motor: cert.formato_version_motor,
            configuracion: versionConfig,
            campos: camposFormato,
            valores: Object.fromEntries(camposFormato.map((campo) => [campo.key, campo.valor]))
        } : null,
        vehiculo: resVeh.rowCount > 0 ? resVeh.rows[0] : null,
        titulares: resTit.rows,
        chipSeleccion,
        tipoOperacion: esquela ? 'CERTIFICACION_ESQUELA' : 'NORMAL',
        esquela,
        reemplazoEsquela: situacionEsquela
    };
    // Se usa internamente para reimpresión histórica, pero no se serializa en
    // las respuestas generales del wizard ni expone un HTML extenso al cliente.
    Object.defineProperty(respuesta, 'representacionHtmlEmitida', {
        value: representacionHtmlEmitida,
        enumerable: false
    });
    return respuesta;
};

exports.obtenerChipBorrador = async (id, userContext) => {
    const certificado = await db.query('SELECT planta_key FROM fg_certificado WHERE id = $1', [id]);
    if (!certificado.rowCount) throw new Error('CERTIFICADO_NOT_FOUND');
    await validarAccesoCertificado(userContext.username, userContext.perfil_id, certificado.rows[0].planta_key);
    return chipCertificadoService.obtener(db, Number(id));
};

exports.seleccionarChipBorrador = async (id, numeroChip, userContext) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const certificado = await client.query('SELECT planta_key FROM fg_certificado WHERE id = $1', [id]);
        if (!certificado.rowCount) throw new Error('CERTIFICADO_NOT_FOUND');
        await validarAccesoCertificado(userContext.username, userContext.perfil_id, certificado.rows[0].planta_key);
        const seleccion = await chipCertificadoService.seleccionar(client, {
            certificadoId: Number(id),
            numeroChip
        });
        await client.query('COMMIT');
        return seleccion;
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
};

exports.actualizarPasoBorrador = async (id, pasoActual, userContext) => {
    const pasoDestino = String(pasoActual || '').trim().toUpperCase();
    const destino = PASOS_BORRADOR.indexOf(pasoDestino);
    if (destino < 0) throw new Error('PASO_INVALIDO');

    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const result = await client.query(`
            SELECT estado, planta_key, paso_actual, formato_datos_snapshot,
                   (SELECT s.tipo_flujo FROM fg_tarifa ta JOIN fg_servicio s ON s.id = ta.servicio_id WHERE ta.codigo = c.tarifa_codigo AND ta.planta_key = c.planta_key LIMIT 1) AS tipo_flujo
            FROM fg_certificado c
            WHERE c.id = $1 FOR UPDATE OF c
        `, [id]);
        if (result.rowCount === 0) throw new Error('CERTIFICADO_NOT_FOUND');
        const certificado = result.rows[0];
        await validarAccesoCertificado(userContext.username, userContext.perfil_id, certificado.planta_key);
        if (certificado.estado !== 'BORRADOR') throw new Error('CERTIFICADO_NO_EDITABLE');

        const actual = PASOS_BORRADOR.indexOf(certificado.paso_actual || 'DATOS_INICIALES');
        if (destino > actual + 1) throw new Error('TRANSICION_PASO_INVALIDA');
        if (destino > actual && destino > 0 && certificado.tipo_flujo === 'TALLER_INSPECCION') {
            const nombreTaller = certificado.formato_datos_snapshot?.taller?.nombre;
            validarNombreTaller(nombreTaller, { permitirVacio: true });
        } else if (certificado.tipo_flujo !== 'TALLER_INSPECCION') {
            // Para certificados no-taller, el nombre del taller no es requerido
            // en Datos Iniciales; la validación de placa se hará en el paso correspondiente
            // (o si el frontend muestra el campo, este validación será permisiva).
            // No ejecutar validación de nombre_taller para evitar error NOMBRE_TALLER_REQUERIDO.
        } else {
            const nombreTaller = certificado.formato_datos_snapshot?.taller?.nombre;
            validarNombreTaller(nombreTaller, { permitirVacio: false });
        }
        // Los datos parciales se guardan; lo incompatible se exige al dejar el paso del vehículo.
        if (destino > PASOS_BORRADOR.indexOf('VEHICULO') && destino > actual && certificado.tipo_flujo !== 'TALLER_INSPECCION') {
            const { rows: [tecnico] } = await client.query(`
                SELECT c.tipo_certificado_clave AS tipo, COALESCE(gv.modalidad, gl.modalidad) AS modalidad,
                       v.combustible, v.peso_neto, gv.combustible_posterior, gv.peso_neto_posterior
                FROM fg_certificado c
                LEFT JOIN fg_certificado_vehiculo v ON v.certificado_id = c.id
                LEFT JOIN fg_certificado_gnv gv ON gv.certificado_id = c.id
                LEFT JOIN fg_certificado_glp gl ON gl.certificado_id = c.id
                WHERE c.id = $1`, [id]);
            const [incompatible] = incompatibilidadesConversion(tecnico?.tipo, tecnico?.modalidad, tecnico, tecnico);
            if (incompatible) throw errorValidacionTecnica(incompatible);
        }
        // Volver a revisar una pantalla no reduce el progreso persistido.
        const pasoPersistido = destino > actual ? pasoDestino : certificado.paso_actual;
        await client.query(`
            UPDATE fg_certificado
            SET paso_actual = $2, usuario_modificacion = $3, fecha_modificacion = CURRENT_TIMESTAMP
            WHERE id = $1
        `, [id, pasoPersistido, userContext.username]);

        if (pasoDestino === 'FACTURACION') {
            await chipCertificadoService.reservarFisicamente(client, { certificadoId: id, username: userContext.username });
        }

        await client.query('COMMIT');
        return { pasoActual: pasoPersistido };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
};

exports.anularBorrador = async (id, userContext) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const result = await client.query(
            'SELECT estado, planta_key, paso_actual, numero_certificado FROM fg_certificado WHERE id = $1 FOR UPDATE',
            [id]
        );
        if (result.rowCount === 0) throw new Error('CERTIFICADO_NOT_FOUND');

        const certificado = result.rows[0];
        await validarAccesoCertificado(userContext.username, userContext.perfil_id, certificado.planta_key);
        if (certificado.estado === 'ANULADO') throw new Error('BORRADOR_YA_ANULADO');
        if (certificado.estado !== 'BORRADOR') throw new Error('CERTIFICADO_NO_EDITABLE');
        if (certificado.numero_certificado) throw new Error('BORRADOR_CON_CERTIFICADO');

        const { rows: [orden] } = await client.query(
            'SELECT id, operacion_id FROM fg_orden_pago WHERE certificado_id = $1 FOR UPDATE', [id]
        );
        // Una facturación guardada pero nunca enviada no tiene serie ni número: solo son los datos del formulario.
        const { rows: documentos } = await client.query(
            `SELECT estado, numero, nro_comprobante, aceptada_sunat FROM fg_facturacion
             WHERE certificado_id = $1 OR operacion_id = $2 FOR UPDATE`,
            [id, orden?.operacion_id || null]
        );
        if (documentos.some((f) => f.estado !== 'BORRADOR' || Number(f.numero) > 0 || f.nro_comprobante?.trim() || f.aceptada_sunat)) {
            throw new Error('FACTURACION_YA_INICIADA');
        }
        // El dinero recibido nunca se revierte por anular el borrador: primero se corrige o devuelve el cobro.
        const { rows: [cobros] } = await client.query(`
            SELECT COALESCE((SELECT SUM(importe) FROM fg_pago WHERE orden_pago_id = $1 AND estado = 'CAN'), 0)
                 - COALESCE((SELECT SUM(importe) FROM fg_pago_devolucion WHERE orden_pago_id = $1), 0) AS vigente`, [orden?.id || null]);
        if (Number(cobros.vigente) > 0.009) {
            throw Object.assign(new Error('BORRADOR_CON_COBROS'), { importe: Number(cobros.vigente) });
        }

        await client.query(
            `UPDATE fg_certificado SET estado = 'ANULADO', fecha_anulacion = CURRENT_TIMESTAMP, usuario_anulacion = $2,
                motivo_anulacion = 'Borrador anulado por el usuario', usuario_modificacion = $2, fecha_modificacion = CURRENT_TIMESTAMP
             WHERE id = $1`,
            [id, userContext.username]
        );
        await chipCertificadoService.liberarPorBorradorAnulado(client, { certificadoId: id, operacionId: orden?.operacion_id, username: userContext.username });
        await require('./faregas-descuentos.service').liberarPorBorradorAnulado(client, id, userContext.username);
        if (orden) {
            await client.query(
                "UPDATE fg_orden_pago SET estado = 'ANULADO', usuariomodi_username = $2, fechmodi = CURRENT_TIMESTAMP WHERE id = $1",
                [orden.id, userContext.username]
            );
            await client.query(
                "UPDATE fg_operacion_comercial SET estado = 'ANULADO', usuario_modificacion = $2, fecha_modificacion = CURRENT_TIMESTAMP WHERE id = $1",
                [orden.operacion_id, userContext.username]
            );
        }
        // Un borrador de certificación por esquela que se anula deja libre la operación original para otra esquela.
        if (await require('./faregas-certificado-esquela.service').tablasInstaladas(client)) {
            await client.query(`UPDATE fg_certificado_esquela SET estado = 'ANULADO', usuario_cierre = $2, fecha_cierre = clock_timestamp(),
                resultado_observacion = 'Borrador anulado por el usuario' WHERE certificado_id = $1 AND estado = 'BORRADOR'`, [id, userContext.username]);
        }
        await kardexService.liberarSiCorresponde(client, id, 'BORRADOR_ANULADO', userContext.username);
        await client.query('COMMIT');
        return {
            id: Number(id),
            estado: 'ANULADO',
            pasoActual: certificado.paso_actual,
            numeroCertificado: certificado.numero_certificado || null
        };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
};

exports.anularCertificadoEmitido = async ({ client, certificadoId, justificacion, solicitudId, usuario }) => {
    if (!client || typeof client.query !== 'function') {
        throw new Error('CLIENTE_TRANSACCIONAL_REQUERIDO');
    }
    const sid = Number(solicitudId);
    const cid = Number(certificadoId);
    const just = String(justificacion || '').trim();
    const user = String(usuario || '').trim();
    if (!sid || sid <= 0 || !cid || cid <= 0 || !user || !just) {
        throw new Error('PARAMETROS_ANULACION_INVALIDOS');
    }

    // Comprobación defensiva obligatoria: la anulación técnica exige una solicitud administrativa autorizada
    const solCheck = await client.query(
        `SELECT id, estado, tipo_operacion, certificado_id, usuario_solicitante,
                autorizacion_autoejecucion
         FROM fg_solicitud_operacion
         WHERE id = $1 FOR SHARE`,
        [sid]
    );
    if (solCheck.rowCount === 0) {
        throw new Error('SOLICITUD_AUTORIZACION_NO_ENCONTRADA');
    }
    const sol = solCheck.rows[0];
    if (Number(sol.certificado_id) !== cid) {
        throw new Error('SOLICITUD_NO_CORRESPONDE_AL_CERTIFICADO');
    }
    if (!['ANULAR_CERTIFICADO', 'ANULAR_AMBOS'].includes(sol.tipo_operacion)) {
        throw new Error('TIPO_SOLICITUD_NO_PERMITE_ANULACION');
    }
    if (!['APROBADA', 'EN_EJECUCION', 'REQUIERE_INTERVENCION'].includes(sol.estado)) {
        throw new Error('SOLICITUD_NO_AUTORIZADA_PARA_EJECUCION');
    }
    if (sol.usuario_solicitante === user && sol.autorizacion_autoejecucion !== true) {
        throw new Error('SEPARACION_FUNCIONES_VIOLADA');
    }

    await require('./faregas-certificado-esquela.service').exigirNoReemplazado(client, cid);

    // Última barrera antes de cambiar el estado irreversible del certificado.
    // Ningún flujo técnico puede omitir la regla de importe final, incluso si
    // invoca este servicio directamente en lugar del motor de solicitudes.
    await validarAnulacionCertificadoPorImporte(client, cid, {
        operacion: 'ANULAR_CERTIFICADO_EMITIDO'
    });

    const resultado = await client.query(
        `UPDATE fg_certificado
         SET estado = 'ANULADO',
             fecha_anulacion = CURRENT_TIMESTAMP,
             motivo_anulacion = $1,
             solicitud_anulacion_id = $2,
             usuario_anulacion = $3,
             usuario_modificacion = $3,
             fecha_modificacion = CURRENT_TIMESTAMP
         WHERE id = $4 AND estado = 'EMITIDO'`,
        [just, sid, user, cid]
    );
    if (resultado.rowCount > 0) {
        await kardexService.registrarAnulacion(client, cid, user, just);
        return resultado;
    }

    // Recuperación idempotente: una reanudación posterior a una confirmación
    // fiscal no vuelve a modificar un certificado ya anulado por esta solicitud.
    const actual = await client.query(
        `SELECT estado, solicitud_anulacion_id
         FROM fg_certificado
         WHERE id = $1`,
        [cid]
    );
    if (actual.rows[0]?.estado === 'ANULADO'
        && Number(actual.rows[0]?.solicitud_anulacion_id) === sid) {
        return { rowCount: 0, rows: [], yaAnulado: true };
    }
    // Cuando SUNAT acepta la baja en la misma llamada, el paso fiscal ya anuló el certificado: solo falta enlazar la solicitud.
    if (actual.rows[0]?.estado === 'ANULADO' && actual.rows[0]?.solicitud_anulacion_id === null) {
        const enlace = await client.query(
            `UPDATE fg_certificado SET solicitud_anulacion_id = $2 WHERE id = $1 AND estado = 'ANULADO' AND solicitud_anulacion_id IS NULL`, [cid, sid]);
        if (enlace.rowCount) {
            await kardexService.registrarAnulacion(client, cid, user, just);
            return { rowCount: 0, rows: [], yaAnulado: true };
        }
    }
    throw new Error('CERTIFICADO_NO_DISPONIBLE_PARA_ANULACION');
};

exports.obtenerSnapshotCompletoCertificado = async ({ client, certificadoId }) => {
    if (!client || typeof client.query !== 'function') throw new Error('CLIENTE_TRANSACCIONAL_REQUERIDO');
    const cid = Number(certificadoId);
    if (!cid || cid <= 0) throw new Error('CERTIFICADO_ID_INVALIDO');

    const certRes = await client.query(
        `SELECT c.id, c.tipo_certificado_clave, c.numero_certificado, c.cliente_id,
                c.planta_key, c.fecha_emision, c.estado, c.observaciones,
                c.entidad_certificadora_nombre, c.resolucion_directoral,
                c.lugar_emision, c.tarifa_codigo, c.formato_version_id,
                p.empresa_key
         FROM fg_certificado c
         JOIN fg_planta p ON p.key = c.planta_key
         WHERE c.id = $1`,
        [cid]
    );
    if (certRes.rowCount === 0) return null;
    const cert = certRes.rows[0];

    const vehRes = await client.query(
        `SELECT placa, categoria, clase, marca, modelo, version,
                anio_fabricacion, anio_modelo, vin, serie_chasis, numero_motor,
                combustible, color, carroceria, numero_cilindros, cilindrada,
                numero_ejes, numero_ruedas, numero_asientos, numero_pasajeros,
                longitud, ancho, alto, peso_neto, peso_bruto, carga_util,
                potencia, formula_rodante
         FROM fg_certificado_vehiculo WHERE certificado_id = $1`,
        [cid]
    );
    const vehiculo = vehRes.rows[0] || null;

    const titRes = await client.query(
        `SELECT orden, tipo_documento, nro_documento, nombre_razon_social, direccion
         FROM fg_certificado_titular WHERE certificado_id = $1 ORDER BY orden ASC`,
        [cid]
    );
    const titulares = titRes.rows;

    let especifico = null;
    const tipo = cert.tipo_certificado_clave || '';
    if (tipo.includes('GNV')) {
        const gnvRes = await client.query(
            `SELECT taller_autorizado_id, vigencia_hasta, taller_razon_social,
                    taller_sede, taller_direccion, taller_codigo_autorizacion,
                    modalidad, numero_chip, combustible_posterior,
                    peso_neto_posterior, observaciones, taller_planta_key
             FROM fg_certificado_gnv WHERE certificado_id = $1`,
            [cid]
        );
        especifico = gnvRes.rows[0] || null;
    } else if (tipo.includes('GLP')) {
        const glpRes = await client.query(
            `SELECT taller_autorizado_id, expediente_tecnico, vigencia_hasta,
                    taller_razon_social, taller_sede, taller_direccion,
                    taller_codigo_autorizacion, modalidad, combustible_posterior,
                    peso_neto_posterior, carga_util_posterior
             FROM fg_certificado_glp WHERE certificado_id = $1`,
            [cid]
        );
        especifico = glpRes.rows[0] || null;
    } else if (tipo === 'CONFORMIDAD') {
        const confRes = await client.query(
            `SELECT tipo_conformidad, tipo_tramite, caracteristica_registrable,
                    motivo, descripcion, uso_original_vehiculo
             FROM fg_certificado_conformidad WHERE certificado_id = $1`,
            [cid]
        );
        especifico = confRes.rows[0] || null;
    }

    return {
        esquema: 1,
        certificadoId: Number(cert.id),
        numeroCertificado: cert.numero_certificado,
        tipoCertificado: cert.tipo_certificado_clave,
        plantaKey: cert.planta_key,
        empresaKey: cert.empresa_key,
        fechaEmisionOriginal: cert.fecha_emision,
        estado: cert.estado,
        observaciones: cert.observaciones || null,
        vehiculo,
        titulares,
        especifico
    };
};

exports.asegurarVersionOriginal = async ({ client, certificadoId, usuario }) => {
    if (!client || typeof client.query !== 'function') throw new Error('CLIENTE_TRANSACCIONAL_REQUERIDO');
    const cid = Number(certificadoId);
    const v1Check = await client.query(
        `SELECT id, numero_version, estado_version, es_vigente
         FROM fg_certificado_version
         WHERE certificado_id = $1 AND numero_version = 1`,
        [cid]
    );
    if (v1Check.rowCount > 0) return v1Check.rows[0];

    const snapshot = await exports.obtenerSnapshotCompletoCertificado({ client, certificadoId: cid });
    if (!snapshot) throw new Error('CERTIFICADO_NO_ENCONTRADO');

    const v1 = await client.query(
        `INSERT INTO fg_certificado_version (
            certificado_id, solicitud_id, numero_version, estado_version,
            es_vigente, fecha_emision_original, usuario_creacion, motivo,
            snapshot_datos, diferencias, enlace_pdf_original, metadatos
        ) VALUES (
            $1, NULL, 1, 'ORIGINAL',
            TRUE, $2, $3, 'Versión original de emisión del certificado.',
            $4::jsonb, '[]'::jsonb, NULL, '{"origen": "EMISION_ORIGINAL"}'::jsonb
        )
        RETURNING *`,
        [cid, snapshot.fechaEmisionOriginal, usuario || 'sistema', JSON.stringify(snapshot)]
    );
    return v1.rows[0];
};

exports.prepararVersionRectificada = async ({
    client, certificadoId, solicitudId, usuario, aprobador, motivo,
    datosPropuestos, diferencias, metadatos
}) => {
    if (!client || typeof client.query !== 'function') throw new Error('CLIENTE_TRANSACCIONAL_REQUERIDO');
    const cid = Number(certificadoId);
    const sid = Number(solicitudId);
    if (!cid || !sid || !usuario || !motivo) throw new Error('PARAMETROS_INVALIDOS');

    // Comprobación defensiva sobre la solicitud
    const solCheck = await client.query(
        `SELECT id, estado, tipo_operacion, certificado_id, usuario_solicitante, usuario_decision
         FROM fg_solicitud_operacion WHERE id = $1 FOR SHARE`,
        [sid]
    );
    if (solCheck.rowCount === 0) throw new Error('SOLICITUD_AUTORIZACION_NO_ENCONTRADA');
    const sol = solCheck.rows[0];
    if (Number(sol.certificado_id) !== cid) throw new Error('SOLICITUD_NO_CORRESPONDE_AL_CERTIFICADO');
    if (sol.tipo_operacion !== 'RECTIFICAR_CERTIFICADO') throw new Error('TIPO_SOLICITUD_NO_PERMITE_RECTIFICACION');
    if (!['APROBADA', 'EN_EJECUCION', 'REQUIERE_INTERVENCION'].includes(sol.estado)) {
        throw new Error('SOLICITUD_NO_AUTORIZADA_PARA_EJECUCION');
    }
    if (sol.usuario_solicitante === usuario) throw new Error('SEPARACION_FUNCIONES_VIOLADA');

    // Asegurar que existe versión 1 (ORIGINAL)
    await exports.asegurarVersionOriginal({ client, certificadoId: cid, usuario: sol.usuario_decision || usuario });

    // Determinar siguiente número de versión
    const maxVerRes = await client.query(
        `SELECT COALESCE(MAX(numero_version), 1) AS max_version
         FROM fg_certificado_version
         WHERE certificado_id = $1`,
        [cid]
    );
    const siguienteVersion = Number(maxVerRes.rows[0]?.max_version || 1) + 1;

    // Obtener snapshot actual y fusionar con datosPropuestos
    const snapshotBase = await exports.obtenerSnapshotCompletoCertificado({ client, certificadoId: cid });
    const snapshotFusionado = JSON.parse(JSON.stringify(snapshotBase));
    snapshotFusionado.numeroVersion = siguienteVersion;
    snapshotFusionado.fechaModificacionPropuesta = new Date().toISOString();

    if (datosPropuestos && typeof datosPropuestos === 'object') {
        Object.entries(datosPropuestos).forEach(([k, v]) => {
            if (v && typeof v === 'object' && !Array.isArray(v)) {
                if (snapshotFusionado[k] && typeof snapshotFusionado[k] === 'object') {
                    Object.assign(snapshotFusionado[k], v);
                }
            } else {
                if (k in (snapshotFusionado.vehiculo || {})) {
                    snapshotFusionado.vehiculo[k] = v;
                } else if (k === 'observaciones') {
                    snapshotFusionado.observaciones = v;
                } else if (snapshotFusionado.especifico && k in snapshotFusionado.especifico) {
                    snapshotFusionado.especifico[k] = v;
                } else if (k === 'titular_nombre' && snapshotFusionado.titulares && snapshotFusionado.titulares.length > 0) {
                    snapshotFusionado.titulares[0].nombre_razon_social = v;
                } else if (k in (snapshotFusionado.titulares?.[0] || {})) {
                    snapshotFusionado.titulares[0][k] = v;
                }
            }
        });
    }

    const res = await client.query(
        `INSERT INTO fg_certificado_version (
            certificado_id, solicitud_id, numero_version, estado_version,
            es_vigente, fecha_emision_original, usuario_creacion, usuario_aprobacion,
            motivo, snapshot_datos, diferencias, enlace_pdf_original,
            enlace_pdf_version, metadatos
        ) VALUES (
            $1, $2, $3, 'PREPARADA',
            FALSE, $4, $5, $6,
            $7, $8::jsonb, $9::jsonb, NULL,
            'BORRADOR DE RECTIFICACIÓN — NO VÁLIDO COMO CERTIFICADO OFICIAL', $10::jsonb
        )
        RETURNING *`,
        [
            cid, sid, siguienteVersion, snapshotBase.fechaEmisionOriginal,
            usuario, aprobador || sol.usuario_decision, motivo,
            JSON.stringify(snapshotFusionado),
            JSON.stringify(diferencias || []),
            JSON.stringify(metadatos || { origen: 'SOLICITUD_RECTIFICACION', solicitudId: sid })
        ]
    );

    return res.rows[0];
};

exports.aplicarVersionRectificadaOficial = async ({ client, certificadoId, versionId, usuario }) => {
    if (!client || typeof client.query !== 'function') throw new Error('CLIENTE_TRANSACCIONAL_REQUERIDO');
    const cid = Number(certificadoId);
    const vid = Number(versionId);

    const verRes = await client.query(
        `SELECT * FROM fg_certificado_version WHERE id = $1 AND certificado_id = $2 FOR UPDATE`,
        [vid, cid]
    );
    if (verRes.rowCount === 0) throw new Error('VERSION_RECTIFICACION_NO_ENCONTRADA');
    const version = verRes.rows[0];

    await client.query(
        `UPDATE fg_certificado_version
         SET es_vigente = FALSE,
             estado_version = CASE WHEN estado_version = 'ORIGINAL' THEN 'SUSTITUIDA' ELSE estado_version END
         WHERE certificado_id = $1 AND es_vigente = TRUE`,
        [cid]
    );

    await client.query(
        `UPDATE fg_certificado_version
         SET es_vigente = TRUE,
             estado_version = 'VIGENTE',
             fecha_aplicacion_oficial = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [vid]
    );

    const snap = version.snapshot_datos;
    if (snap.vehiculo) {
        const v = snap.vehiculo;
        await client.query(
            `UPDATE fg_certificado_vehiculo
             SET placa = COALESCE($1, placa),
                 marca = COALESCE($2, marca),
                 modelo = COALESCE($3, modelo),
                 numero_motor = COALESCE($4, numero_motor),
                 serie_chasis = COALESCE($5, serie_chasis),
                 vin = COALESCE($6, vin),
                 color = COALESCE($7, color),
                 combustible = COALESCE($8, combustible),
                 carroceria = COALESCE($9, carroceria)
             WHERE certificado_id = $10`,
            [v.placa, v.marca, v.modelo, v.numero_motor, v.serie_chasis, v.vin, v.color, v.combustible, v.carroceria, cid]
        );
    }

    if (snap.observaciones !== undefined) {
        await client.query(
            `UPDATE fg_certificado
             SET observaciones = $1,
                 usuario_modificacion = $2,
                 fecha_modificacion = CURRENT_TIMESTAMP
             WHERE id = $3`,
            [snap.observaciones, usuario, cid]
        );
    }

    return version;
};

exports.actualizarBorrador = async (id, data, userContext) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        
        const qCheck = `SELECT estado, planta_key, tipo_certificado_clave, tarifa_codigo, numero_certificado, producto_chip_id FROM fg_certificado WHERE id = $1 FOR UPDATE`;
        const rCheck = await client.query(qCheck, [id]);
        if (rCheck.rowCount === 0) throw new Error('CERTIFICADO_NOT_FOUND');
        const cert = rCheck.rows[0];

        await validarAccesoCertificado(userContext.username, userContext.perfil_id, cert.planta_key);

        if (cert.estado !== 'BORRADOR') throw new Error('CERTIFICADO_NO_EDITABLE');

        const campos = [];
        const values = [];
        let idx = 1;
        let recalcularOrden = false;

        if (data.clienteId !== undefined) {
            campos.push(`cliente_id = $${idx++}`);
            values.push(data.clienteId);
        }
        if (data.observaciones !== undefined) {
            if (data.observaciones && data.observaciones.length > 250 && (cert.tipo_certificado_clave.startsWith('GNV') || (data.tipoCertificadoClave && data.tipoCertificadoClave.startsWith('GNV')))) {
                const err = new Error('Las observaciones no pueden superar los 250 caracteres.');
                err.status = 400;
                throw err;
            }
            campos.push(`observaciones = $${idx++}`);
            values.push(data.observaciones);
        }
        if (data.tarifaCodigo !== undefined) {
            const tarifa = tarifasService.validarTarifaCertificacion(
                await tarifasService.obtenerTarifaOperativaPorCodigo(
                    cert.planta_key,
                    data.tarifaCodigo,
                    client
                )
            );

            const cambioTarifa = data.tarifaCodigo !== cert.tarifa_codigo;
            const chipEsperado = tarifa.requiere_chip === true ? tarifa.producto_chip_id : null;
            const cambiaChip = String(cert.producto_chip_id ?? '') !== String(chipEsperado ?? '');
            const actualizarImportes = cambioTarifa || cambiaChip;
            if (actualizarImportes) {
                if (cert.numero_certificado) throw new Error('CORRELATIVO_YA_RESERVADO');
                const evidencia = await client.query(`
                    SELECT 1 FROM fg_orden_pago o
                    LEFT JOIN fg_pago p ON p.orden_pago_id = o.id AND p.estado = 'CAN'
                    WHERE o.certificado_id = $1 AND (o.estado = 'PAGADO' OR p.id IS NOT NULL)
                    UNION ALL
                    SELECT 1 FROM fg_facturacion
                    WHERE certificado_id = $1 AND estado IN ('PENDIENTE', 'PENDIENTE_SUNAT', 'ACEPTADO', 'ERROR')
                    LIMIT 1
                `, [id]);
                if (evidencia.rowCount) throw new Error('DATOS_PREVIOS_NO_EDITABLES');
                recalcularOrden = true;
                const importes = construirImportesBorrador(tarifa);
                if (cambiaChip && cert.producto_chip_id) {
                    const asociacion = await client.query(`
                        SELECT c.estado FROM fg_certificado_chip cc
                        JOIN fg_chip c ON c.id = cc.chip_id
                        WHERE cc.certificado_id = $1 FOR UPDATE OF c
                    `, [id]);
                    if (asociacion.rows.some(chip => chip.estado !== 'DISPONIBLE')) {
                        throw new Error('DATOS_PREVIOS_NO_EDITABLES');
                    }
                    await client.query('DELETE FROM fg_certificado_chip WHERE certificado_id = $1', [id]);
                }
                for (const [columna, valor] of [
                    ['producto_facturacion_certificado_id', importes.productoFacturacionCertificadoId],
                    ['precio_certificado', importes.precioCertificado],
                    ['producto_chip_id', importes.productoChipId],
                    ['producto_facturacion_chip_id', importes.productoFacturacionChipId],
                    ['precio_chip', importes.precioChip],
                    ['importe_total', importes.importeTotal]
                ]) {
                    campos.push(`${columna} = $${idx++}`);
                    values.push(valor);
                }
            }

            const tipoCertificadoClave = tarifa.tipo_certificado_clave;
            const tipo = await client.query('SELECT activo FROM fg_tipo_certificado WHERE clave = $1', 
            [tipoCertificadoClave]);
            if (tipo.rowCount === 0) throw new Error('TIPO_NOT_FOUND');
            if (!tipo.rows[0].activo) throw new Error('TIPO_INACTIVO');
            
            campos.push(`tipo_certificado_clave = $${idx++}`);
            values.push(tipoCertificadoClave);
            
            campos.push(`tarifa_codigo = $${idx++}`);
            values.push(data.tarifaCodigo);
        }

        if (campos.length > 0) {
            campos.push(`usuario_modificacion = $${idx++}`);
            values.push(userContext.username);
            campos.push(`fecha_modificacion = CURRENT_TIMESTAMP`);
            
            values.push(id);
            const qUpd = `UPDATE fg_certificado SET ${campos.join(', ')} WHERE id = $${idx}`;
            await client.query(qUpd, values);
        }
        if (recalcularOrden) {
            await require('./faregas-descuentos.service').liberarReservaPorCambioServicio(client, id, userContext.username);
            await require('./faregas-pagos.service').recalcularOrdenPorCambioServicio(client, id, userContext);
        }

        await client.query('COMMIT');
        return true;
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};

exports.guardarVehiculoBorrador = async (
    id,
    data,
    userContext,
    { sincronizarMaestro = false } = {}
) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        
        const qCheck = `SELECT estado, planta_key FROM fg_certificado WHERE id = $1 FOR UPDATE`;
        const rCheck = await client.query(qCheck, [id]);
        if (rCheck.rowCount === 0) throw new Error('CERTIFICADO_NOT_FOUND');
        const cert = rCheck.rows[0];

        await validarAccesoCertificado(userContext.username, userContext.perfil_id, cert.planta_key);
        if (cert.estado !== 'BORRADOR') throw new Error('CERTIFICADO_NO_EDITABLE');
        // El flujo vigente confirma el pago antes de completar el expediente
        // técnico. Por eso un pago no puede bloquear este guardado; la
        // facturación sí congela el snapshot vehicular que será emitido.
        const evidencia = await client.query(`
            SELECT 1
            FROM fg_facturacion
            WHERE certificado_id = $1
              AND estado IN ('PENDIENTE', 'PENDIENTE_SUNAT', 'ACEPTADO', 'ERROR')
            LIMIT 1
        `, [id]);
        if (evidencia.rowCount > 0) throw new Error('DATOS_PREVIOS_NO_EDITABLES');

        if (sincronizarMaestro) {
            const anioFabricacion = String(data.anioFabricacion ?? '').trim();
            const anioModelo = String(data.anioModelo ?? '').trim();
            if (anioFabricacion && anioModelo && !/^\*+$/.test(anioFabricacion) && !/^\*+$/.test(anioModelo) && Number(anioModelo) > Number(anioFabricacion)) {
                throw new Error('ANIO_MODELO_MAYOR_QUE_FABRICACION');
            }
        }

        const rCertGlpInfo = await client.query(`
            SELECT c.tipo_certificado_clave,
                   COALESCE(g.modalidad, gv.modalidad, s.modalidad) AS glp_modalidad
            FROM fg_certificado c
            LEFT JOIN fg_tarifa ta ON ta.codigo = c.tarifa_codigo AND ta.planta_key = c.planta_key
            LEFT JOIN fg_servicio s ON s.id = ta.servicio_id
            LEFT JOIN fg_certificado_glp g ON g.certificado_id = c.id
            LEFT JOIN fg_certificado_gnv gv ON gv.certificado_id = c.id
            WHERE c.id = $1
        `, [id]);
        const certGlpInfo = rCertGlpInfo.rows[0] || {};
        const esGlpInicial = certGlpInfo.tipo_certificado_clave === 'GLP_ANUAL'
            && String(certGlpInfo.glp_modalidad || '').trim().toUpperCase() === 'INICIAL';
        const esGnvAnual = certGlpInfo.tipo_certificado_clave === 'GNV_ANUAL'
            && String(certGlpInfo.glp_modalidad || '').trim().toUpperCase() === 'ANUAL';

        const tieneCombustible = data.combustible !== undefined
            && data.combustible !== null
            && String(data.combustible).trim() !== '';
        const combustibleNormalizado = tieneCombustible
            ? String(data.combustible).trim().toUpperCase()
            : null;

        const esGnvInicial = certGlpInfo.tipo_certificado_clave === 'GNV_ANUAL'
            && String(certGlpInfo.glp_modalidad || '').trim().toUpperCase() === 'INICIAL';
        // En una conversión inicial el combustible original puede faltar o venir ya convertido desde el historial de la
        // placa. El borrador se guarda igual, con ese campo vacío; se exige al confirmar el vehículo, al avanzar y al emitir.
        const combustibleIncompatible = incompatibilidadesConversion(
            certGlpInfo.tipo_certificado_clave, certGlpInfo.glp_modalidad, { combustible: combustibleNormalizado }
        ).find(({ campo }) => campo === 'combustible');
        if (combustibleIncompatible && sincronizarMaestro) throw errorValidacionTecnica(combustibleIncompatible);
        const vaciarCombustible = (esGlpInicial || esGnvInicial)
            && data.combustible !== undefined && (!tieneCombustible || Boolean(combustibleIncompatible));

        if (esGlpInicial) {
            if (sincronizarMaestro && (!combustibleNormalizado || !['GASOLINA', 'DIESEL'].includes(combustibleNormalizado))) {
                const error = new Error('GLP_INICIAL_COMBUSTIBLE_INVALIDO');
                error.code = 'GLP_INICIAL_COMBUSTIBLE_INVALIDO';
                error.status = 400;
                throw error;
            }
        }

        let combustible = tieneCombustible && !vaciarCombustible ? combustibleNormalizado : null;
        if (esGnvAnual) {
            const combustibleGnv = String(combustible || '')
                .trim()
                .toUpperCase()
                .replace(/\s*-\s*/g, '-')
                .replace(/\s+/g, ' ');
            combustible = combustibleGnv === 'GNV'
                ? 'GNV'
                : 'BI-COMBUSTIBLE GNV';
        }
        if (!combustible) {
            if (certGlpInfo.tipo_certificado_clave === 'GLP_ANUAL' && String(certGlpInfo.glp_modalidad || '').trim().toUpperCase() === 'ANUAL') {
                combustible = 'BI COMBUSTIBLE GLP';
            }
        }

        const qUpd = `
            INSERT INTO fg_certificado_vehiculo (
                certificado_id, placa, categoria, clase, marca, modelo, version, anio_fabricacion, 
                anio_modelo, vin, serie_chasis, numero_motor, combustible, color, carroceria, 
                numero_cilindros, cilindrada, numero_ejes, numero_ruedas, numero_asientos, 
                numero_pasajeros, longitud, ancho, alto, peso_neto, peso_bruto, carga_util, 
                potencia, formula_rodante
            ) VALUES (
                $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, 
                $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29
            )
            ON CONFLICT (certificado_id) DO UPDATE SET
                placa = COALESCE(EXCLUDED.placa, fg_certificado_vehiculo.placa),
                categoria = COALESCE(EXCLUDED.categoria, fg_certificado_vehiculo.categoria),
                clase = COALESCE(EXCLUDED.clase, fg_certificado_vehiculo.clase),
                marca = COALESCE(EXCLUDED.marca, fg_certificado_vehiculo.marca),
                modelo = COALESCE(EXCLUDED.modelo, fg_certificado_vehiculo.modelo),
                version = COALESCE(EXCLUDED.version, fg_certificado_vehiculo.version),
                anio_fabricacion = COALESCE(EXCLUDED.anio_fabricacion, fg_certificado_vehiculo.anio_fabricacion),
                anio_modelo = COALESCE(EXCLUDED.anio_modelo, fg_certificado_vehiculo.anio_modelo),
                vin = COALESCE(EXCLUDED.vin, fg_certificado_vehiculo.vin),
                serie_chasis = COALESCE(EXCLUDED.serie_chasis, fg_certificado_vehiculo.serie_chasis),
                numero_motor = COALESCE(EXCLUDED.numero_motor, fg_certificado_vehiculo.numero_motor),
                combustible = CASE WHEN $30::boolean THEN NULL ELSE COALESCE(EXCLUDED.combustible, fg_certificado_vehiculo.combustible) END,
                color = COALESCE(EXCLUDED.color, fg_certificado_vehiculo.color),
                carroceria = COALESCE(EXCLUDED.carroceria, fg_certificado_vehiculo.carroceria),
                numero_cilindros = COALESCE(EXCLUDED.numero_cilindros, fg_certificado_vehiculo.numero_cilindros),
                cilindrada = COALESCE(EXCLUDED.cilindrada, fg_certificado_vehiculo.cilindrada),
                numero_ejes = COALESCE(EXCLUDED.numero_ejes, fg_certificado_vehiculo.numero_ejes),
                numero_ruedas = COALESCE(EXCLUDED.numero_ruedas, fg_certificado_vehiculo.numero_ruedas),
                numero_asientos = COALESCE(EXCLUDED.numero_asientos, fg_certificado_vehiculo.numero_asientos),
                numero_pasajeros = COALESCE(EXCLUDED.numero_pasajeros, fg_certificado_vehiculo.numero_pasajeros),
                longitud = COALESCE(EXCLUDED.longitud, fg_certificado_vehiculo.longitud),
                ancho = COALESCE(EXCLUDED.ancho, fg_certificado_vehiculo.ancho),
                alto = COALESCE(EXCLUDED.alto, fg_certificado_vehiculo.alto),
                peso_neto = COALESCE(EXCLUDED.peso_neto, fg_certificado_vehiculo.peso_neto),
                peso_bruto = COALESCE(EXCLUDED.peso_bruto, fg_certificado_vehiculo.peso_bruto),
                carga_util = COALESCE(EXCLUDED.carga_util, fg_certificado_vehiculo.carga_util),
                potencia = COALESCE(EXCLUDED.potencia, fg_certificado_vehiculo.potencia),
                formula_rodante = COALESCE(EXCLUDED.formula_rodante, fg_certificado_vehiculo.formula_rodante)
        `;

        await client.query(qUpd, [
            id,
            data.placa || null,
            data.categoria || null,
            data.clase || null,
            data.marca || null,
            data.modelo || null,
            data.version || null,
            data.anioFabricacion || null,
            data.anioModelo || null,
            data.vin || null,
            data.serieChasis || null,
            data.numeroMotor || null,
            combustible,
            data.color || null,
            data.carroceria || null,
            data.numeroCilindros || null,
            data.cilindrada === null || data.cilindrada === undefined || String(data.cilindrada).trim() === ''
                ? null
                : data.cilindrada,
            data.numeroEjes || null,
            data.numeroRuedas || null,
            data.numeroAsientos || null,
            data.numeroPasajeros || null,
            data.longitud || null,
            data.ancho || null,
            data.alto || null,
            data.pesoNeto || null,
            data.pesoBruto || null,
            data.cargaUtil || null,
            data.potencia || null,
            data.formulaRodante || null,
            vaciarCombustible
        ]);

        let maestro = null;
        if (sincronizarMaestro) {
            maestro = await vehiculosService.sincronizarMaestroDesdeSnapshot(
                client,
                id,
                userContext.username,
                'MANUAL'
            );
        }

        await client.query('COMMIT');
        return { snapshotGuardado: true, maestro };
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};

const validarDatosTitularCompletos = (data = {}, documentoOpcional = false) => {
    const faltantes = [];
    const tipoDocumento = String(data.tipoDocumento || '').trim().toUpperCase();
    const nroDocumento = String(data.nroDocumento || '').trim();
    if (!String(data.nombreRazonSocial || '').trim()) faltantes.push('nombreRazonSocial');
    if (!documentoOpcional || tipoDocumento || nroDocumento) {
        if (!['DNI', 'RUC'].includes(tipoDocumento)) faltantes.push('tipoDocumento');
        const formato = tipoDocumento === 'DNI' ? /^\d{8}$/ : tipoDocumento === 'RUC' ? /^\d{11}$/ : null;
        if (!nroDocumento || (formato && !formato.test(nroDocumento))) faltantes.push('nroDocumento');
    }
    if (faltantes.length > 0) {
        const error = new Error('TITULAR_DATOS_INCOMPLETOS');
        error.statusCode = 400;
        error.detalles = { campos: [...new Set(faltantes)] };
        throw error;
    }
};

exports.agregarTitular = async (id, data, userContext) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        
        const qCheck = `SELECT estado, planta_key FROM fg_certificado WHERE id = $1 FOR UPDATE`;
        const rCheck = await client.query(qCheck, [id]);
        if (rCheck.rowCount === 0) throw new Error('CERTIFICADO_NOT_FOUND');
        const cert = rCheck.rows[0];

        await validarAccesoCertificado(userContext.username, userContext.perfil_id, cert.planta_key);
        if (cert.estado !== 'BORRADOR') throw new Error('CERTIFICADO_NO_EDITABLE');

        const { rows: [posicion] } = await client.query(
            'SELECT NOT EXISTS (SELECT 1 FROM fg_certificado_titular WHERE certificado_id = $1 AND orden < $2) AS principal',
            [id, data.orden]);
        validarDatosTitularCompletos(data, posicion.principal);

        if (data.clienteId) {
            const cli = await client.query('SELECT estado FROM fg_cliente WHERE id = $1', [data.clienteId]);
            if (cli.rowCount === 0) throw new Error('CLIENTE_NOT_FOUND');
        }

        const qIns = `
            INSERT INTO fg_certificado_titular (
                certificado_id, cliente_id, orden, tipo_documento, nro_documento, nombre_razon_social, direccion
            ) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id
        `;
        const res = await client.query(qIns, [
            id,
            data.clienteId || null,
            data.orden,
            String(data.tipoDocumento || '').trim().toUpperCase() || null,
            String(data.nroDocumento || '').trim() || null,
            data.nombreRazonSocial,
            data.direccion || null
        ]);

        await client.query('COMMIT');
        return res.rows[0].id;
    } catch (e) {
        await client.query('ROLLBACK');
        if (e.code === '23505' && e.constraint === 'fg_certificado_titular_certificado_id_orden_key') {
            throw new Error('ORDEN_TITULAR_DUPLICADO');
        }
        throw e;
    } finally {
        client.release();
    }
};

exports.actualizarTitular = async (id, titularId, data, userContext) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        
        const qCheck = `SELECT estado, planta_key FROM fg_certificado WHERE id = $1 FOR UPDATE`;
        const rCheck = await client.query(qCheck, [id]);
        if (rCheck.rowCount === 0) throw new Error('CERTIFICADO_NOT_FOUND');
        const cert = rCheck.rows[0];

        await validarAccesoCertificado(userContext.username, userContext.perfil_id, cert.planta_key);
        if (cert.estado !== 'BORRADOR') throw new Error('CERTIFICADO_NO_EDITABLE');

        const qTit = `SELECT * FROM fg_certificado_titular WHERE id = $1 AND certificado_id = $2`;
        const rTit = await client.query(qTit, [titularId, id]);
        if (rTit.rowCount === 0) throw new Error('TITULAR_NOT_FOUND');

        const titularActual = rTit.rows[0];
        const { rows: [posicion] } = await client.query(
            'SELECT NOT EXISTS (SELECT 1 FROM fg_certificado_titular WHERE certificado_id = $1 AND id <> $2 AND orden < $3) AS principal',
            [id, titularId, data.orden ?? titularActual.orden]);
        validarDatosTitularCompletos({
            tipoDocumento: data.tipoDocumento !== undefined ? data.tipoDocumento : titularActual.tipo_documento,
            nroDocumento: data.nroDocumento !== undefined ? data.nroDocumento : titularActual.nro_documento,
            nombreRazonSocial: data.nombreRazonSocial !== undefined ? data.nombreRazonSocial : titularActual.nombre_razon_social
        }, posicion.principal);

        if (data.clienteId) {
            const cli = await client.query('SELECT estado FROM fg_cliente WHERE id = $1', [data.clienteId]);
            if (cli.rowCount === 0) throw new Error('CLIENTE_NOT_FOUND');
        }

        const campos = [];
        const values = [];
        let idx = 1;

        if (data.clienteId !== undefined) { campos.push(`cliente_id = $${idx++}`); values.push(data.clienteId); }
        if (data.orden !== undefined) { campos.push(`orden = $${idx++}`); values.push(data.orden); }
        // Un documento vacío se guarda como ausente (propietario principal sin DNI), nunca como texto vacío.
        if (data.tipoDocumento !== undefined) { campos.push(`tipo_documento = $${idx++}`); values.push(String(data.tipoDocumento || '').trim().toUpperCase() || null); }
        if (data.nroDocumento !== undefined) { campos.push(`nro_documento = $${idx++}`); values.push(String(data.nroDocumento || '').trim() || null); }
        if (data.nombreRazonSocial !== undefined) { campos.push(`nombre_razon_social = $${idx++}`); values.push(data.nombreRazonSocial); }
        if (data.direccion !== undefined) { campos.push(`direccion = $${idx++}`); values.push(data.direccion); }

        if (campos.length > 0) {
            values.push(titularId);
            const qUpd = `UPDATE fg_certificado_titular SET ${campos.join(', ')} WHERE id = $${idx}`;
            await client.query(qUpd, values);
        }

        await client.query('COMMIT');
        return true;
    } catch (e) {
        await client.query('ROLLBACK');
        if (e.code === '23505' && e.constraint === 'fg_certificado_titular_certificado_id_orden_key') {
            throw new Error('ORDEN_TITULAR_DUPLICADO');
        }
        throw e;
    } finally {
        client.release();
    }
};

exports.eliminarTitular = async (id, titularId, userContext) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        
        const qCheck = `SELECT estado, planta_key FROM fg_certificado WHERE id = $1 FOR UPDATE`;
        const rCheck = await client.query(qCheck, [id]);
        if (rCheck.rowCount === 0) throw new Error('CERTIFICADO_NOT_FOUND');
        const cert = rCheck.rows[0];

        await validarAccesoCertificado(userContext.username, userContext.perfil_id, cert.planta_key);
        if (cert.estado !== 'BORRADOR') throw new Error('CERTIFICADO_NO_EDITABLE');

        // El propietario principal (menor orden) se corrige, no se elimina: solo se pueden quitar copropietarios.
        const { rows: [principal] } = await client.query(
            'SELECT id FROM fg_certificado_titular WHERE certificado_id = $1 ORDER BY orden, id LIMIT 1', [id]);
        if (principal && Number(principal.id) === Number(titularId)) throw new Error('TITULAR_PRINCIPAL_PROTEGIDO');

        const qDel = `DELETE FROM fg_certificado_titular WHERE id = $1 AND certificado_id = $2 RETURNING id`;
        const res = await client.query(qDel, [titularId, id]);
        
        if (res.rowCount === 0) throw new Error('TITULAR_NOT_FOUND');

        await client.query('COMMIT');
        return true;
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};

// ============================================
// FASE 4: DATOS ESPECÍFICOS DE CERTIFICADOS
// ============================================

const obtenerYValidarBorrador = async (client, id, tipoRequerido, userContext) => {
    const qCheck = `SELECT estado, planta_key, tipo_certificado_clave FROM fg_certificado WHERE id = $1 FOR UPDATE`;
    const rCheck = await client.query(qCheck, [id]);
    if (rCheck.rowCount === 0) throw new Error('CERTIFICADO_NOT_FOUND');
    const cert = rCheck.rows[0];

    await validarAccesoCertificado(userContext.username, userContext.perfil_id, cert.planta_key);
    
    if (cert.estado !== 'BORRADOR') throw new Error('CERTIFICADO_NO_EDITABLE');
    if (tipoRequerido && cert.tipo_certificado_clave !== tipoRequerido) {
        throw new Error('TIPO_CERTIFICADO_INCORRECTO');
    }
    
    return cert;
};

// ================= GNV =================

const normalizarCombustibleGnv = (valor) => String(valor || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');

const combustiblesGnvSonEquivalentes = (antes, despues) => {
    const combustibleAntes = normalizarCombustibleGnv(antes);
    const combustibleDespues = normalizarCombustibleGnv(despues);
    return Boolean(combustibleAntes && combustibleDespues && combustibleAntes === combustibleDespues);
};

/** Un vehículo que ya figura con GNV no puede ser el punto de partida de su conversión inicial a GNV. */
const esCombustibleConGnv = (valor) => normalizarCombustibleGnv(valor).includes('GNV');

/** Datos incompatibles entre "antes" y "después" de una conversión inicial. Se exigen al avanzar y al emitir, no al guardar. */
const incompatibilidadesConversion = (tipo, modalidad, vehiculo = {}, posterior = {}) => {
    if (String(modalidad || '').trim().toUpperCase() !== 'INICIAL') return [];
    const original = String(vehiculo?.combustible || '').trim();
    if (tipo === 'GLP_ANUAL') {
        return original && !['GASOLINA', 'DIESEL'].includes(original.toUpperCase())
            ? [{ seccion: 'vehiculo', campo: 'combustible', codigo: 'GLP_INICIAL_COMBUSTIBLE_INVALIDO', mensaje: 'Para GLP INICIAL el combustible original debe ser GASOLINA o DIESEL.' }]
            : [];
    }
    if (tipo !== 'GNV_ANUAL') return [];
    const errores = [];
    if (esCombustibleConGnv(original)) {
        errores.push({ seccion: 'vehiculo', campo: 'combustible', codigo: 'GNV_COMBUSTIBLE_SIN_CAMBIO', mensaje: 'El combustible original no puede ser GNV: indique el que usaba el vehículo antes de la conversión.' });
    } else if (combustiblesGnvSonEquivalentes(original, posterior?.combustible_posterior)) {
        errores.push({ seccion: 'gnv', campo: 'combustible_posterior', codigo: 'GNV_COMBUSTIBLE_SIN_CAMBIO', mensaje: 'El combustible después de la conversión debe ser diferente al combustible original.' });
    }
    if (pesosGnvSonIguales(vehiculo?.peso_neto, posterior?.peso_neto_posterior)) {
        errores.push({ seccion: 'gnv', campo: 'peso_neto_posterior', codigo: 'GNV_PESO_NETO_SIN_CAMBIO', mensaje: 'El peso neto después de la conversión debe ser diferente al peso original.' });
    }
    return errores;
};

const pesosGnvSonIguales = (antes, despues) => {
    if (![antes, despues].every((peso) => String(peso ?? '').trim() !== '')) return false;
    const pesoAntes = Number(String(antes ?? '').trim().replace(',', '.'));
    const pesoDespues = Number(String(despues ?? '').trim().replace(',', '.'));
    if (!Number.isFinite(pesoAntes) || !Number.isFinite(pesoDespues)) return false;
    return Math.abs(pesoAntes - pesoDespues) < 0.001;
};

const errorValidacionTecnica = ({ codigo, ...detalles }) => {
    const error = new Error(codigo);
    error.code = codigo;
    error.status = 400;
    error.detalles = detalles;
    return error;
};

const resolverTallerGnvPorPlanta = async (client, plantaKey) => {
    const resultado = await client.query(`
        SELECT
            ta.id,
            ta.planta_key,
            ta.razon_social,
            ta.sede,
            ta.direccion,
            ta.codigo_autorizacion
        FROM fg_taller_autorizado ta
        JOIN fg_planta p ON p.key = ta.planta_key
        WHERE ta.planta_key = $1
          AND ta.estado = true
          AND p.activo = true
        LIMIT 1
    `, [String(plantaKey)]);

    if (resultado.rowCount === 0) {
        const error = new Error('GNV_NO_HABILITADO_EN_SEDE');
        error.code = 'GNV_NO_HABILITADO_EN_SEDE';
        error.detalles = { plantaKey: String(plantaKey) };
        throw error;
    }

    return resultado.rows[0];
};

exports.guardarGNV = async (id, data, userContext) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const certificado = await obtenerYValidarBorrador(client, id, 'GNV_ANUAL', userContext);
        // El taller GNV pertenece a la sede original del certificado. Se ignora
        // cualquier tallerAutorizadoId recibido para impedir inconsistencias por
        // manipulación del request o por borradores creados con el selector viejo.
        const snapshotTaller = await resolverTallerGnvPorPlanta(client, certificado.planta_key);

        // Validar modalidad si se envía
        const modalidadGNV = await require('./faregas-certificado-esquela.service').heredarModalidad(client, id, data.modalidad)
            || (data.modalidad ? data.modalidad.trim().toUpperCase() : null);
        if (modalidadGNV && !['INICIAL', 'ANUAL'].includes(modalidadGNV)) {
            throw new Error('MODALIDAD_GNV_INVALIDA');
        }

        // Validar numero_chip
        let numeroChip = data.numeroChip ? normalizarNumeroChip(data.numeroChip) : null;
        if (numeroChip) {
            if (!esNumeroChipCertificadoValido(numeroChip)) {
                throw new Error('NUMERO_CHIP_INVALIDO');
            }
        }

        const qModActual = `SELECT modalidad, vigencia_hasta FROM fg_certificado_gnv WHERE certificado_id = $1 FOR UPDATE`;
        const rModActual = await client.query(qModActual, [id]);
        const modalidadAnterior = rModActual.rowCount > 0 ? rModActual.rows[0].modalidad : null;
        const vigenciaExistente = rModActual.rowCount > 0 ? rModActual.rows[0].vigencia_hasta : null;

        if (modalidadAnterior && modalidadGNV && modalidadAnterior !== modalidadGNV) {
            if (modalidadAnterior === 'INICIAL' && modalidadGNV === 'ANUAL') {
                numeroChip = null;
                data.combustiblePosterior = null;
                data.pesoNetoPosterior = null;
                data.cargaUtilPosterior = null;
                await client.query('DELETE FROM fg_certificado_gnv_componente WHERE certificado_id = $1', [id]);
            } else if (modalidadAnterior === 'ANUAL' && modalidadGNV === 'INICIAL') {
                await client.query('DELETE FROM fg_certificado_gnv_verificacion WHERE certificado_id = $1', [id]);
            }
        }

        // En una conversión inicial, "antes" y "después" representan estados
        // distintos del vehículo. Se compara por significado (ignorando guiones,
        // barras, espacios y tildes) para reconocer equivalencias como
        // "BI COMBUSTIBLE/GNV" y "BI - COMBUSTIBLE GNV". La regla se exige al
        // avanzar de paso y en validarEmision; el borrador admite datos parciales.
        if (modalidadGNV === 'INICIAL') {
            const rVehiculoOriginal = await client.query(`
                SELECT combustible
                FROM fg_certificado_vehiculo
                WHERE certificado_id = $1
                LIMIT 1
            `, [id]);
            const vehiculoOriginal = rVehiculoOriginal.rows[0] || {};

            // Guardar no exige que la conversión esté completa. Si ambos combustibles llegan iguales y no son GNV, el
            // incompatible es el posterior y queda vacío; si son GNV, el pendiente es el original (dato del vehículo).
            if (!esCombustibleConGnv(vehiculoOriginal.combustible)
                && combustiblesGnvSonEquivalentes(vehiculoOriginal.combustible, data.combustiblePosterior)) {
                data.combustiblePosterior = null;
            }
        }

        // Observaciones del inspector. Campo opcional: se guarda exactamente lo
        // que escribió el usuario, con recorte exterior y el mismo límite de
        // 250 caracteres que el formulario. Cadena vacía o ausente se guarda
        // como NULL (sin observación). No se toca ningún otro dato GNV.
        const LIMITE_OBSERVACIONES_GNV = 250;
        let observacionesGnv = null;
        if (typeof data.observaciones === 'string') {
            const trimmed = data.observaciones.trim();
            observacionesGnv = trimmed ? trimmed.slice(0, LIMITE_OBSERVACIONES_GNV) : null;
        }

        const tieneObservacionesExplicitas = data.observaciones !== undefined;

        // Resolver vigencia_hasta: valor explícito del frontend > valor existente en BD > auto-cálculo
        const vigenciaHastaResuelta = data.vigenciaHasta || vigenciaExistente || calcularVigenciaHasta();

        const qUpd = `
            INSERT INTO fg_certificado_gnv (
                certificado_id, taller_autorizado_id, taller_planta_key, vigencia_hasta, taller_razon_social, taller_sede, taller_direccion, taller_codigo_autorizacion, modalidad, numero_chip,
                combustible_posterior, peso_neto_posterior, observaciones
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
            ON CONFLICT (certificado_id) DO UPDATE SET
                taller_autorizado_id = EXCLUDED.taller_autorizado_id,
                taller_planta_key = EXCLUDED.taller_planta_key,
                vigencia_hasta = EXCLUDED.vigencia_hasta,
                taller_razon_social = EXCLUDED.taller_razon_social,
                taller_sede = EXCLUDED.taller_sede,
                taller_direccion = EXCLUDED.taller_direccion,
                taller_codigo_autorizacion = EXCLUDED.taller_codigo_autorizacion,
                modalidad = EXCLUDED.modalidad,
                numero_chip = EXCLUDED.numero_chip,
                combustible_posterior = CASE WHEN $15::boolean THEN EXCLUDED.combustible_posterior ELSE COALESCE(EXCLUDED.combustible_posterior, fg_certificado_gnv.combustible_posterior) END,
                peso_neto_posterior = CASE WHEN $16::boolean THEN EXCLUDED.peso_neto_posterior ELSE COALESCE(EXCLUDED.peso_neto_posterior, fg_certificado_gnv.peso_neto_posterior) END,
                observaciones = CASE WHEN $14::boolean THEN EXCLUDED.observaciones ELSE fg_certificado_gnv.observaciones END
        `;
        
        await client.query(qUpd, [
            id,
            snapshotTaller.id,
            snapshotTaller.planta_key,
            vigenciaHastaResuelta,
            snapshotTaller.razon_social,
            snapshotTaller.sede,
            snapshotTaller.direccion,
            snapshotTaller.codigo_autorizacion,
            modalidadGNV,
            numeroChip,
            data.combustiblePosterior || null,
            data.pesoNetoPosterior || null,
            observacionesGnv,
            tieneObservacionesExplicitas,
            modalidadGNV === 'INICIAL' && data.combustiblePosterior !== undefined,
            modalidadGNV === 'INICIAL' && data.pesoNetoPosterior !== undefined
        ]);

        if (tieneObservacionesExplicitas) {
            await client.query('UPDATE fg_certificado SET observaciones = $1 WHERE id = $2', [observacionesGnv, id]);
        }

        await client.query('COMMIT');
        return true;
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};

exports.guardarGNVComponentes = async (id, componentes, userContext) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        await obtenerYValidarBorrador(client, id, 'GNV_ANUAL', userContext);

        await client.query('DELETE FROM fg_certificado_gnv_componente WHERE certificado_id = $1', [id]);

        if (componentes && componentes.length > 0) {
            const qIns = `
                INSERT INTO fg_certificado_gnv_componente (certificado_id, orden, componente, marca, modelo, capacidad_litros, mes_fabricacion, anio_fabricacion, numero_serie)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            `;
            for (const c of componentes) {
                await client.query(qIns, [id, c.orden, c.componente, c.marca || null, c.modelo || null, c.capacidadLitros || null, c.mesFabricacion || null, c.anioFabricacion || null, c.numeroSerie || null]);
            }
        }

        await client.query('COMMIT');
        return true;
    } catch (e) {
        await client.query('ROLLBACK');
        if (e.code === '23505' && e.constraint === 'fg_certificado_gnv_componente_certificado_id_orden_key') {
            throw new Error('COMPONENTE_INVALIDO');
        }
        throw e;
    } finally {
        client.release();
    }
};

exports.guardarGNVVerificaciones = async (id, verificaciones, userContext) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        await obtenerYValidarBorrador(client, id, 'GNV_ANUAL', userContext);

        await client.query('DELETE FROM fg_certificado_gnv_verificacion WHERE certificado_id = $1', [id]);

        if (verificaciones && verificaciones.length > 0) {
            const qIns = `
                INSERT INTO fg_certificado_gnv_verificacion (certificado_id, codigo, orden, descripcion, cumple, observacion)
                VALUES ($1, $2, $3, $4, $5, $6)
            `;
            for (const v of verificaciones) {
                await client.query(qIns, [id, v.codigo, v.orden, v.descripcion, v.cumple, v.observacion || null]);
            }
        }

        await client.query('COMMIT');
        return true;
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};

exports.obtenerGNV = async (id, userContext) => {
    const qCert = `SELECT planta_key FROM fg_certificado WHERE id = $1`;
    const rCert = await db.query(qCert, [id]);
    if (rCert.rowCount === 0) throw new Error('CERTIFICADO_NOT_FOUND');
    await validarAccesoCertificado(userContext.username, userContext.perfil_id, rCert.rows[0].planta_key);

    const rGnv = await db.query(`SELECT * FROM fg_certificado_gnv WHERE certificado_id = $1`, [id]);
    const rVerif = await db.query(`SELECT * FROM fg_certificado_gnv_verificacion WHERE certificado_id = $1 ORDER BY orden ASC`, [id]);
    const rComp = await db.query(`SELECT * FROM fg_certificado_gnv_componente WHERE certificado_id = $1 ORDER BY orden ASC`, [id]);

    return {
        gnv: rGnv.rowCount > 0 ? rGnv.rows[0] : null,
        verificaciones: rVerif.rows,
        componentes: rComp.rows
    };
};

// ================= GLP =================

exports.guardarGLP = async (id, data, userContext) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        await obtenerYValidarBorrador(client, id, 'GLP_ANUAL', userContext);

        // FORZAR TALLER SURQUILLO PARA TODOS LOS CERTIFICADOS GLP
        const resSurquillo = await client.query("SELECT id, razon_social, sede, direccion, codigo_autorizacion FROM fg_taller_autorizado WHERE sede = 'SURQUILLO' AND estado = true LIMIT 1");
        if (resSurquillo.rowCount === 0) throw new Error("TALLER_SURQUILLO_NOT_FOUND");
        const snapshotTaller = resSurquillo.rows[0];
        data.tallerAutorizadoId = snapshotTaller.id;

        // Validar modalidad si se envía
        const modalidadGLP = await require('./faregas-certificado-esquela.service').heredarModalidad(client, id, data.modalidad)
            || (data.modalidad ? data.modalidad.trim().toUpperCase() : null);
        if (modalidadGLP && !['INICIAL', 'ANUAL'].includes(modalidadGLP)) {
            throw new Error('MODALIDAD_GLP_INVALIDA');
        }

        const qModActual = `SELECT modalidad, vigencia_hasta FROM fg_certificado_glp WHERE certificado_id = $1 FOR UPDATE`;
        const rModActual = await client.query(qModActual, [id]);
        const modalidadAnterior = rModActual.rowCount > 0 ? rModActual.rows[0].modalidad : null;
        const vigenciaExistenteGlp = rModActual.rowCount > 0 ? rModActual.rows[0].vigencia_hasta : null;

        if (modalidadAnterior && modalidadGLP && modalidadAnterior !== modalidadGLP) {
            if (modalidadAnterior === 'INICIAL' && modalidadGLP === 'ANUAL') {
                data.combustiblePosterior = null;
                data.pesoNetoPosterior = null;
                data.cargaUtilPosterior = null;
                // NO eliminamos componentes
            } else if (modalidadAnterior === 'ANUAL' && modalidadGLP === 'INICIAL') {
                await client.query('DELETE FROM fg_certificado_glp_verificacion WHERE certificado_id = $1', [id]);
            }
        }

        // Resolver vigencia_hasta: valor explícito del frontend > valor existente en BD > auto-cálculo
        const vigenciaHastaResueltaGlp = data.vigenciaHasta || vigenciaExistenteGlp || calcularVigenciaHasta();

        const qUpd = `
            INSERT INTO fg_certificado_glp (
                certificado_id, taller_autorizado_id, expediente_tecnico, vigencia_hasta, taller_razon_social, taller_sede, taller_direccion, taller_codigo_autorizacion, modalidad,
                combustible_posterior, peso_neto_posterior, carga_util_posterior
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
            ON CONFLICT (certificado_id) DO UPDATE SET
                taller_autorizado_id = EXCLUDED.taller_autorizado_id,
                expediente_tecnico = CASE
                    WHEN EXCLUDED.modalidad = 'ANUAL' THEN fg_certificado_glp.expediente_tecnico
                    WHEN EXCLUDED.modalidad = 'INICIAL' THEN fg_certificado_glp.expediente_tecnico
                    ELSE EXCLUDED.expediente_tecnico
                END,
                vigencia_hasta = EXCLUDED.vigencia_hasta,
                taller_razon_social = EXCLUDED.taller_razon_social,
                taller_sede = EXCLUDED.taller_sede,
                taller_direccion = EXCLUDED.taller_direccion,
                taller_codigo_autorizacion = EXCLUDED.taller_codigo_autorizacion,
                modalidad = EXCLUDED.modalidad,
                combustible_posterior = COALESCE(EXCLUDED.combustible_posterior, fg_certificado_glp.combustible_posterior),
                peso_neto_posterior = CASE WHEN $13::boolean THEN EXCLUDED.peso_neto_posterior ELSE COALESCE(EXCLUDED.peso_neto_posterior, fg_certificado_glp.peso_neto_posterior) END,
                carga_util_posterior = CASE WHEN $14::boolean THEN EXCLUDED.carga_util_posterior ELSE COALESCE(EXCLUDED.carga_util_posterior, fg_certificado_glp.carga_util_posterior) END
        `;
        
        await client.query(qUpd, [
            id,
            data.tallerAutorizadoId || null,
            requiereExpedienteTecnicoGlp(modalidadGLP) ? (data.expedienteTecnico || null) : null,
            vigenciaHastaResueltaGlp,
            snapshotTaller ? snapshotTaller.razon_social : null,
            snapshotTaller ? snapshotTaller.sede : null,
            snapshotTaller ? snapshotTaller.direccion : null,
            snapshotTaller ? snapshotTaller.codigo_autorizacion : null,
            modalidadGLP,
            data.combustiblePosterior || null,
            data.pesoNetoPosterior || null,
            data.cargaUtilPosterior || null,
            modalidadGLP === 'INICIAL' && data.pesoNetoPosterior !== undefined,
            modalidadGLP === 'INICIAL' && data.cargaUtilPosterior !== undefined
        ]);

        await client.query('COMMIT');
        return true;
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};

exports.guardarGLPComponentes = async (id, componentes, userContext) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        await obtenerYValidarBorrador(client, id, 'GLP_ANUAL', userContext);

        // Asegurar que exista el registro padre en fg_certificado_glp antes de insertar componentes.
        // La constraint fk_cert_glp_comp_cert referencia fg_certificado_glp(certificado_id),
        // no fg_certificado(id). Si el padre no existe (p. ej. el frontend aún no guardó la
        // cabecera GLP), se crea en esta misma transacción usando el cliente existente,
        // evitando deadlocks por conexiones anidadas.
        const rGlpParent = await client.query(
            'SELECT 1 FROM fg_certificado_glp WHERE certificado_id = $1 LIMIT 1',
            [id]
        );
        if (rGlpParent.rowCount === 0) {
            const resTaller = await client.query("SELECT id, razon_social, sede, direccion, codigo_autorizacion FROM fg_taller_autorizado WHERE sede = 'SURQUILLO' AND estado = true LIMIT 1");
            if (resTaller.rowCount === 0) throw new Error("TALLER_SURQUILLO_NOT_FOUND");
            const taller = resTaller.rows[0];
            const vigenciaHasta = calcularVigenciaHasta();
            await client.query(`
                INSERT INTO fg_certificado_glp (
                    certificado_id, taller_autorizado_id, expediente_tecnico, vigencia_hasta,
                    taller_razon_social, taller_sede, taller_direccion, taller_codigo_autorizacion,
                    modalidad, combustible_posterior, peso_neto_posterior, carga_util_posterior
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
                ON CONFLICT (certificado_id) DO NOTHING
            `, [
                id,
                taller.id,
                null,
                vigenciaHasta,
                taller.razon_social,
                taller.sede,
                taller.direccion,
                taller.codigo_autorizacion,
                await modalidadServicioCertificado(client, id),
                null,
                null,
                null
            ]);
        }

        await client.query('DELETE FROM fg_certificado_glp_componente WHERE certificado_id = $1', [id]);

        if (componentes && componentes.length > 0) {
            const qIns = `
                INSERT INTO fg_certificado_glp_componente (certificado_id, orden, componente, marca, modelo, capacidad_litros, mes_fabricacion, anio_fabricacion, numero_serie)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            `;
            for (const c of componentes) {
                await client.query(qIns, [id, c.orden, c.componente, c.marca || null, c.modelo || null, c.capacidadLitros || null, c.mesFabricacion || null, c.anioFabricacion || null, c.numeroSerie || null]);
            }
        }

        await client.query('COMMIT');
        return true;
    } catch (e) {
        await client.query('ROLLBACK');
        if (e.code === '23505' && e.constraint === 'fg_certificado_glp_componente_certificado_id_orden_key') {
            throw new Error('COMPONENTE_INVALIDO');
        }
        throw e;
    } finally {
        client.release();
    }
};

exports.guardarGLPVerificaciones = async (id, verificaciones, userContext) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        await obtenerYValidarBorrador(client, id, 'GLP_ANUAL', userContext);

        const rGlpParent = await client.query(
            'SELECT 1 FROM fg_certificado_glp WHERE certificado_id = $1 LIMIT 1',
            [id]
        );
        if (rGlpParent.rowCount === 0) {
            const resTaller = await client.query("SELECT id, razon_social, sede, direccion, codigo_autorizacion FROM fg_taller_autorizado WHERE sede = 'SURQUILLO' AND estado = true LIMIT 1");
            if (resTaller.rowCount === 0) throw new Error("TALLER_SURQUILLO_NOT_FOUND");
            const taller = resTaller.rows[0];
            const vigenciaHasta = calcularVigenciaHasta();
            await client.query(`
                INSERT INTO fg_certificado_glp (
                    certificado_id, taller_autorizado_id, expediente_tecnico, vigencia_hasta,
                    taller_razon_social, taller_sede, taller_direccion, taller_codigo_autorizacion,
                    modalidad, combustible_posterior, peso_neto_posterior, carga_util_posterior
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
                ON CONFLICT (certificado_id) DO NOTHING
            `, [
                id,
                taller.id,
                null,
                vigenciaHasta,
                taller.razon_social,
                taller.sede,
                taller.direccion,
                taller.codigo_autorizacion,
                await modalidadServicioCertificado(client, id),
                null,
                null,
                null
            ]);
        }

        await client.query('DELETE FROM fg_certificado_glp_verificacion WHERE certificado_id = $1', [id]);

        if (verificaciones && verificaciones.length > 0) {
            const qIns = `
                INSERT INTO fg_certificado_glp_verificacion (certificado_id, codigo, orden, descripcion, cumple, observacion)
                VALUES ($1, $2, $3, $4, $5, $6)
            `;
            for (const v of verificaciones) {
                await client.query(qIns, [id, v.codigo, v.orden, v.descripcion, v.cumple, v.observacion || null]);
            }
        }

        await client.query('COMMIT');
        return true;
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};

exports.obtenerGLP = async (id, userContext) => {
    const qCert = `SELECT planta_key FROM fg_certificado WHERE id = $1`;
    const rCert = await db.query(qCert, [id]);
    if (rCert.rowCount === 0) throw new Error('CERTIFICADO_NOT_FOUND');
    await validarAccesoCertificado(userContext.username, userContext.perfil_id, rCert.rows[0].planta_key);

    const rGlp = await db.query(`SELECT * FROM fg_certificado_glp WHERE certificado_id = $1`, [id]);
    const rComp = await db.query(`SELECT * FROM fg_certificado_glp_componente WHERE certificado_id = $1 ORDER BY orden ASC`, [id]);
    const rVerif = await db.query(`SELECT * FROM fg_certificado_glp_verificacion WHERE certificado_id = $1 ORDER BY orden ASC`, [id]);

    return {
        glp: rGlp.rowCount > 0 ? rGlp.rows[0] : null,
        componentes: rComp.rows,
        verificaciones: rVerif.rows
    };
};

// ================= CONFORMIDAD =================

exports.guardarConformidad = async (id, data, userContext) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        await obtenerYValidarBorrador(client, id, 'CONFORMIDAD', userContext);
        
        if (data.tipoConformidad && !['MODIFICACION', 'MONTAJE', 'FABRICACION'].includes(data.tipoConformidad)) {
            throw new Error('TIPO_CONFORMIDAD_INVALIDO');
        }

        if (data.caracteristicaRegistrable && data.caracteristicaRegistrable.length > 300) {
            const err = new Error('La característica a certificar no puede superar los 300 caracteres.');
            err.status = 400;
            throw err;
        }

        let usoOriginalVehiculo = data.usoOriginalVehiculo || null;
        if (usoOriginalVehiculo && String(usoOriginalVehiculo).trim().toUpperCase() === 'MERCANCIAS') {
            usoOriginalVehiculo = 'MERCANCÍAS';
        }

        if (usoOriginalVehiculo && usoOriginalVehiculo.length > 200) {
            const err = new Error('El uso original del vehículo no puede superar los 200 caracteres.');
            err.status = 400;
            throw err;
        }

        const qUpd = `
            INSERT INTO fg_certificado_conformidad (
                certificado_id, tipo_conformidad, tipo_tramite, caracteristica_registrable, motivo, descripcion, uso_original_vehiculo, marca_modificacion, marca_montaje, marca_fabricacion
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
            ON CONFLICT (certificado_id) DO UPDATE SET
                tipo_conformidad = COALESCE(EXCLUDED.tipo_conformidad, fg_certificado_conformidad.tipo_conformidad),
                tipo_tramite = COALESCE(EXCLUDED.tipo_tramite, fg_certificado_conformidad.tipo_tramite),
                caracteristica_registrable = COALESCE(EXCLUDED.caracteristica_registrable, fg_certificado_conformidad.caracteristica_registrable),
                motivo = COALESCE(EXCLUDED.motivo, fg_certificado_conformidad.motivo),
                descripcion = COALESCE(EXCLUDED.descripcion, fg_certificado_conformidad.descripcion),
                uso_original_vehiculo = COALESCE(EXCLUDED.uso_original_vehiculo, fg_certificado_conformidad.uso_original_vehiculo),
                marca_modificacion = EXCLUDED.marca_modificacion,
                marca_montaje = EXCLUDED.marca_montaje,
                marca_fabricacion = EXCLUDED.marca_fabricacion
        `;
        
        await client.query(qUpd, [
            id,
            data.tipoConformidad,
            data.tipoTramite || null,
            data.caracteristicaRegistrable || null,
            data.motivo || null,
            data.descripcion || null,
            usoOriginalVehiculo,
            data.marcaModificacion || false,
            data.marcaMontaje || false,
            data.marcaFabricacion || false
        ]);

        await client.query('COMMIT');
        return true;
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};

exports.obtenerConformidad = async (id, userContext) => {
    const qCert = `SELECT planta_key FROM fg_certificado WHERE id = $1`;
    const rCert = await db.query(qCert, [id]);
    if (rCert.rowCount === 0) throw new Error('CERTIFICADO_NOT_FOUND');
    await validarAccesoCertificado(userContext.username, userContext.perfil_id, rCert.rows[0].planta_key);

    const rConf = await db.query(`SELECT * FROM fg_certificado_conformidad WHERE certificado_id = $1`, [id]);
    
    return {
        conformidad: rConf.rowCount > 0 ? rConf.rows[0] : null
    };
};

// ================= TALLERES =================

exports.obtenerTalleresActivos = async () => {
    const res = await db.query(`
        SELECT id, ruc, razon_social AS "razonSocial", razon_social AS "nombre", nombre_comercial AS "nombreComercial", 
               sede, direccion, codigo_autorizacion AS "codigoAutorizacion"
        FROM fg_taller_autorizado
        WHERE estado = true
        ORDER BY razon_social ASC
    `);
    return res.rows;
};


exports.validarEmision = async (id, userContext, options = {}) => {
    const queryable = options.queryable || db;
    const rCert = await queryable.query(`
        SELECT c.*, t.clave AS tipo_clave,
               ${VENCIMIENTO_BORRADOR_SQL} AS borrador_vence_en_ms,
               s.tipo_flujo AS servicio_tipo_flujo,
               COALESCE($2::varchar, s.modalidad) AS servicio_modalidad,
               f.motor AS formato_motor,
               f.es_protegido AS formato_es_protegido,
               fv.id AS formato_version_resuelta_id,
               fv.estado AS formato_version_estado,
               fv.motor AS formato_version_motor,
               fv.configuracion AS formato_version_configuracion
        FROM fg_certificado c
        JOIN fg_tipo_certificado t ON c.tipo_certificado_clave = t.clave
        LEFT JOIN fg_tarifa ta
          ON ta.codigo = c.tarifa_codigo
         AND ta.planta_key = c.planta_key
        LEFT JOIN fg_servicio s ON s.id = ta.servicio_id
        LEFT JOIN fg_certificado_formato f ON f.id = s.formato_id
        LEFT JOIN LATERAL (
            SELECT version.id, version.estado, version.motor, version.configuracion
            FROM fg_certificado_formato_version version
            WHERE version.formato_id = f.id
              AND (
                version.id = c.formato_version_id
                OR version.estado = 'VIGENTE'
                OR (version.estado = 'BORRADOR' AND f.es_protegido = FALSE)
              )
            ORDER BY
                CASE
                    WHEN version.id = c.formato_version_id THEN 0
                    WHEN version.estado = 'VIGENTE' THEN 1
                    ELSE 2
                END,
                version.version DESC
            LIMIT 1
        ) fv ON TRUE
        WHERE c.id = $1
    `, [id, options.modalidadEsquela || null]);
    
    if (rCert.rowCount === 0) throw new Error('CERTIFICADO_NOT_FOUND');
    const cert = rCert.rows[0];

    await validarAccesoCertificado(userContext.username, userContext.perfil_id, cert.planta_key);

    exigirBorradorVigente(cert);
    if (cert.estado !== 'BORRADOR') {
        return { valido: false, errores: [{ seccion: 'general', campo: 'estado', codigo: 'ESTADO_INVALIDO', mensaje: 'El certificado no está en estado BORRADOR' }] };
    }

    const errores = [];
    const pushError = (seccion, campo, codigo, mensaje) => errores.push({ seccion, campo, codigo, mensaje });
    // Un formato SISTEMA protegido ya tiene una plantilla base utilizable. La
    // versión dinámica sólo es obligatoria para formatos personalizables.
    const esFormularioDinamico = usaFormatoDinamico(cert);

    // Las operaciones TALLER_INSPECCION se definen por las variables de su
    // formato. No deben heredar los campos vehiculares GNV/GLP de la clave
    // técnica que se reutiliza únicamente para numeración y correlativos.
    if (esFormularioDinamico) {
        validarVariablesFormatoDinamico(cert, pushError);
    }

    if (cert.tipo_clave.startsWith('GNV') && cert.observaciones && cert.observaciones.length > 250) {
        pushError('cabecera', 'observaciones', 'LONGITUD_EXCEDIDA', 'Las observaciones no pueden superar los 250 caracteres.');
    }

    // Vehículo base
    if (!esFormularioDinamico) {
        const rVeh = await queryable.query('SELECT * FROM fg_certificado_vehiculo WHERE certificado_id = $1', [id]);
        const veh = rVeh.rows[0];
        if (!veh) {
            pushError('vehiculo', 'general', 'SECCION_FALTANTE', 'Falta el snapshot de vehículo');
        } else {
            if (!veh.placa) pushError('vehiculo', 'placa', 'CAMPO_REQUERIDO', 'Placa requerida');

            const checkCampos = (campos) => {
                campos.forEach(c => {
                    if (veh[c] === null || veh[c] === undefined || veh[c] === '') {
                        pushError('vehiculo', c, 'CAMPO_REQUERIDO', `Campo vehiculo requerido: ${c}`);
                    }
                });
            };

            if (!veh.vin && !veh.serie_chasis) {
                pushError('vehiculo', 'vin', 'CAMPO_REQUERIDO', 'Se requiere VIN o Serie de Chasis');
            }

            if (cert.tipo_clave === 'GNV_ANUAL') {
                checkCampos([
                    'categoria', 'marca', 'modelo', 'version', 'anio_fabricacion', 'numero_motor',
                    'numero_cilindros', 'cilindrada', 'combustible', 'numero_ejes', 'numero_ruedas',
                    'numero_asientos', 'numero_pasajeros', 'longitud', 'ancho', 'alto', 'color',
                    'peso_neto', 'peso_bruto'
                ]);
            } else if (cert.tipo_clave === 'GLP_ANUAL') {
                const rGlpMod = await queryable.query('SELECT modalidad FROM fg_certificado_glp WHERE certificado_id = $1', [id]);
                const modalidadGlp = (rGlpMod.rows[0]?.modalidad || cert.servicio_modalidad || '').trim().toUpperCase();
                const esAnual = modalidadGlp === 'ANUAL';
                const esInicial = modalidadGlp === 'INICIAL';
                const camposRequeridos = [
                    'categoria', 'marca', 'modelo', 'version', 'anio_fabricacion', 'numero_motor',
                    'numero_cilindros', 'cilindrada', 'numero_ejes', 'numero_ruedas',
                    'numero_asientos', 'numero_pasajeros', 'longitud', 'ancho', 'alto',
                    'peso_neto', 'peso_bruto', 'carga_util'
                ];
                if (!esAnual) {
                    camposRequeridos.push('combustible');
                } else if (!veh.combustible) {
                    veh.combustible = 'BI COMBUSTIBLE GLP';
                }
                checkCampos(camposRequeridos);

                if (esInicial) {
                    const combNorm = String(veh.combustible || '').trim().toUpperCase();
                    if (!combNorm || !['GASOLINA', 'DIESEL'].includes(combNorm)) {
                        pushError('vehiculo', 'combustible', 'GLP_INICIAL_COMBUSTIBLE_INVALIDO', 'Para GLP INICIAL el combustible original debe ser GASOLINA o DIESEL.');
                    }
                }
            } else if (cert.tipo_clave === 'CONFORMIDAD') {
                checkCampos([
                    'clase', 'categoria', 'modelo', 'marca', 'numero_motor', 'color', 'carroceria',
                    'combustible', 'longitud', 'ancho', 'alto', 'peso_bruto', 'peso_neto', 'carga_util',
                    'anio_fabricacion', 'anio_modelo', 'formula_rodante', 'potencia', 'numero_ejes',
                    'numero_ruedas', 'numero_asientos', 'numero_pasajeros', 'cilindrada', 'numero_cilindros', 'version'
                ]);
            }
        }
    }

    // Titulares
    const rTit = await queryable.query('SELECT * FROM fg_certificado_titular WHERE certificado_id = $1 ORDER BY orden', [id]);
    const titulares = rTit.rows;
    
    if (!esFormularioDinamico && (cert.tipo_clave === 'GLP_ANUAL' || cert.tipo_clave === 'CONFORMIDAD')) {
        if (titulares.length === 0) {
            pushError('titular', 'general', 'TITULAR_REQUERIDO', 'Se requiere al menos 1 titular');
        } else {
            titulares.forEach((t, indice) => {
                if (indice > 0 && !t.tipo_documento) pushError('titular', 'tipo_documento', 'CAMPO_REQUERIDO', 'Tipo documento requerido');
                if (indice > 0 && !t.nro_documento) pushError('titular', 'nro_documento', 'CAMPO_REQUERIDO', 'Nro documento requerido');
                if (!t.nombre_razon_social) pushError('titular', 'nombre_razon_social', 'CAMPO_REQUERIDO', 'Nombre requerido');
                
            });
        }
    }

    // En producción, la facturación electrónica debe estar aceptada antes de
    // consumir el correlativo definitivo. El modo de simulación es explícito,
    // solo funciona fuera de producción y nunca altera el estado SUNAT.
    const facturacionSimulada = integrationsConfig.nubefact.simulationEnabled;
    // La certificación por esquela no tiene orden de pago, comprobante ni chip propios: se respalda en el
    // comprobante de la operación original, que su flujo dedicado verifica al emitir.
    const esquelaRelacion = await require('./faregas-certificado-esquela.service').relacionPorCertificado(queryable, id);
    const rFacturacion = esquelaRelacion ? { rowCount: 1, rows: [{ id: null }] } : await queryable.query(
        `SELECT id, tipo_comprobante, condicion_pago, estado, nro_comprobante, aceptada_sunat, entorno_facturador,
                proveedor, serie, numero, enlace_pdf, enlace_xml, codigo_hash, cadena_qr
         FROM fg_facturacion
         WHERE certificado_id = $1`,
        [id]
    );

    // Orden y pagos Faregas. La orden es la fuente de verdad del saldo antes de emitir.
    const rOrdenPago = esquelaRelacion ? null : await queryable.query(
        'SELECT id, estado, importe_total, importe_pagado, saldo_pendiente, formapago_key FROM fg_orden_pago WHERE certificado_id = $1',
        [id]
    );
    if (esquelaRelacion) {
        // Sin validaciones de cobro: la operación original es la que tiene el pago.
    } else if (rOrdenPago.rowCount === 0) {
        pushError('pago', 'orden', 'ORDEN_PAGO_FALTANTE', 'Falta registrar la orden de pago del certificado');
    } else {
        const orden = rOrdenPago.rows[0];
        const fact = rFacturacion.rowCount > 0 ? rFacturacion.rows[0] : null;
        const tipoComprobante = String(fact?.tipo_comprobante || '').toUpperCase();
        const condicionPago = String(fact?.condicion_pago || (orden.formapago_key === 'credito' ? 'CREDITO' : 'CONTADO')).toUpperCase();
        const esFacturaCredito = tipoComprobante === 'FACTURA' && condicionPago === 'CREDITO';

        // Validar cortesía mediante su reserva comercial persistida.
        const rReservaDesc = await queryable.query(`
            SELECT cmp.*,
                   COALESCE(
                       dc.codigo,
                       CASE WHEN d.id = 17 OR UPPER(BTRIM(d.codigo)) = 'D_CONVENIO_A88137BB742F4157' OR EXISTS (
                           SELECT 1 FROM fg_descuentocliente dcp
                           WHERE dcp.descuento_id = d.id
                             AND UPPER(BTRIM(dcp.codigo)) IN ('CORTESIA_FAREGAS', 'DESCUENTO_TALLER')
                       ) THEN 'CORTESIA_FAREGAS' END,
                       d.codigo
                   ) AS codigo_autorizacion,
                   d.nombre AS descuento_nombre
            FROM fg_descuentocomprobante cmp
            LEFT JOIN fg_descuentocliente dc ON dc.id = cmp.descuento_cliente_id
            LEFT JOIN fg_descuento d ON d.id = COALESCE(cmp.descuento_id, dc.descuento_id)
            WHERE cmp.certificado_id = $1 AND cmp.estado IN ('RESERVADO', 'APLICADO')
            ORDER BY cmp.id DESC LIMIT 1
        `, [id]);
        const reserva = rReservaDesc.rows[0] || null;
        if (!options?.soloLectura && reserva && Number(reserva.descuento_id) === 17 && !reserva.descuento_cliente_id) {
            try {
                await queryable.query(`
                    UPDATE fg_descuentocomprobante
                    SET descuento_cliente_id = 30
                    WHERE id = $1 AND descuento_cliente_id IS NULL
                `, [reserva.id]);
                reserva.descuento_cliente_id = 30;
            } catch (_) {}
        }
        const esCortesia = esGratuidadTallerAutorizada({ reserva });

        if (Number(orden.importe_total) === 0) {
            if (!esCortesia) {
                pushError('pago', 'cortesia', 'OPERACION_CERO_REQUIERE_AUTORIZACION_GRATUITA', 'Una operación con importe S/ 0.00 requiere una modalidad de cortesía persistida');
            } else {
                if (condicionPago === 'CREDITO') {
                    pushError('pago', 'condicion', 'CORTESIA_CREDITO_INVALIDO', 'Una operación de cortesía no admite condición a crédito');
                }
                const rPagos = await queryable.query('SELECT SUM(importe) AS total FROM fg_pago WHERE orden_pago_id = $1 AND estado = \'CAN\'', [orden.id]);
                if (Number(rPagos.rows[0]?.total || 0) > 0.009) {
                    pushError('pago', 'pagos', 'CORTESIA_PAGOS_INVALIDOS', 'Una operación de cortesía no debe registrar pagos');
                }
            }
        } else if (esCortesia) {
            pushError('pago', 'importe', 'CORTESIA_IMPORTE_INVALIDO', 'La operación de cortesía debe tener un total a cobrar de S/ 0.00');
        }

        if (!['BOLETA', 'FACTURA'].includes(tipoComprobante)) {
            pushError('facturacion', 'tipo_comprobante', 'COMPROBANTE_NO_SELECCIONADO', 'Debe seleccionar BOLETA o FACTURA para continuar.');
        } else if (tipoComprobante === 'BOLETA' && (condicionPago === 'CREDITO' || orden.formapago_key === 'credito')) {
            pushError('pago', 'condicion', 'BOLETA_CREDITO_INVALIDA', 'Una boleta solo puede emitirse con condición de pago CONTADO.');
        } else if (esFacturaCredito) {
            const saldoPendiente = Number(orden.saldo_pendiente || 0);
            if (saldoPendiente <= 0.009) {
                pushError('pago', 'saldo', 'CREDITO_SIN_SALDO', 'Una venta a crédito debe conservar un saldo pendiente. Cambie la condición a CONTADO o reduzca el pago inicial.');
            } else if (fact?.id) {
                const rCuotas = await queryable.query(
                    'SELECT numero_cuota, fecha_pago, importe FROM fg_facturacion_cuota WHERE facturacion_id = $1 ORDER BY numero_cuota',
                    [fact.id]
                );
                if (rCuotas.rowCount === 0) {
                    pushError('pago', 'cuotas', 'CUOTAS_REQUERIDAS', 'Una venta al crédito requiere al menos una cuota.');
                } else {
                    const sumaCuotas = rCuotas.rows.reduce((acc, c) => acc + Number(c.importe || 0), 0);
                    if (Math.abs(sumaCuotas - saldoPendiente) > 0.009) {
                        pushError('pago', 'cuotas', 'CUOTAS_SALDO_DISCREPANCIA', 'La suma de las cuotas debe ser igual al saldo pendiente.');
                    }
                }
            } else {
                pushError('pago', 'cuotas', 'CUOTAS_REQUERIDAS', 'Una venta al crédito requiere al menos una cuota.');
            }
        } else {
            if (orden.estado !== 'PAGADO' || Number(orden.saldo_pendiente) > 0.009) {
                pushError('pago', 'saldo', 'PAGO_INCOMPLETO', `Pago incompleto. Saldo pendiente: S/ ${Number(orden.saldo_pendiente).toFixed(2)}`);
            }
        }
    }

    // El requerimiento del serial proviene del Producto Fiscal, no de una
    // modalidad ni de una variable del formato. Al validar la emisión la
    // facturación ya debe haber consumido exactamente el chip seleccionado.
    if (cert.producto_chip_id && !esquelaRelacion) {
        const rChipComercial = await queryable.query(`
            SELECT c.producto_inventariable_id, c.estado, c.planta_actual_key
            FROM fg_certificado_chip cc
            JOIN fg_chip c ON c.id = cc.chip_id
            WHERE cc.certificado_id = $1
        `, [id]);
        if (rChipComercial.rowCount !== 1) {
            pushError('chip', 'numero', 'CHIP_REQUERIDO_NO_SELECCIONADO', 'Seleccione el chip físico requerido por este certificado');
        } else {
            const chip = rChipComercial.rows[0];
            if (Number(chip.producto_inventariable_id) !== Number(cert.producto_chip_id)) {
                pushError('chip', 'tipo', 'CHIP_TIPO_INVALIDO', 'El chip seleccionado no corresponde al tipo configurado');
            }
            if (chip.planta_actual_key !== cert.planta_key) {
                pushError('chip', 'sede', 'CHIP_OTRA_SEDE', 'El chip seleccionado pertenece a otra sede');
            }
            if (chip.estado !== 'VENDIDO' && !options?.ignorarChipNoConsumido) {
                pushError('chip', 'estado', 'CHIP_NO_CONSUMIDO', 'La facturación todavía no consumió el chip seleccionado');
            }
        }
    }

    if (esquelaRelacion) {
        // Sin comprobante propio.
    } else if (rFacturacion.rowCount === 0) {
        pushError('facturacion', 'general', 'FACTURACION_FALTANTE', 'Faltan los datos de facturacion');
    } else if (!facturacionSimulada && !esDocumentoBaseOperable(rFacturacion.rows[0])) {
        if (!options?.ignorarComprobanteNoEmitido) {
            pushError('facturacion', 'estado', 'FACTURACION_NO_EMITIDA', 'El comprobante debe estar aceptado por SUNAT en PRODUCCIÓN o generado completamente por NubeFact en DEMO antes de emitir el certificado');
        }
    } else {
        const anulacionActiva = await queryable.query(`
            SELECT estado
            FROM fg_documento_anulacion
            WHERE facturacion_id = $1
              AND estado IN ('BORRADOR', 'PENDIENTE', 'ACEPTADO')
            ORDER BY id DESC
            LIMIT 1
        `, [rFacturacion.rows[0].id]);
        if (anulacionActiva.rowCount > 0) {
            pushError('facturacion', 'anulacion', 'ANULACION_ACTIVA', 'El comprobante tiene una solicitud de anulación activa; el certificado queda bloqueado hasta conocer el resultado');
        }

    }

    // GNV Especifico
    if (!esFormularioDinamico && cert.tipo_clave === 'GNV_ANUAL') {
        const rGnv = await queryable.query('SELECT * FROM fg_certificado_gnv WHERE certificado_id = $1', [id]);
        if (rGnv.rowCount === 0) {
            pushError('gnv', 'general', 'SECCION_FALTANTE', 'Faltan datos de GNV');
        } else {
            const g = rGnv.rows[0];
            if (!g.taller_autorizado_id) pushError('gnv', 'taller_autorizado_id', 'CAMPO_REQUERIDO', 'Taller autorizado requerido');
            if (g.modalidad === 'ANUAL' && !g.vigencia_hasta) {
                pushError('gnv', 'vigencia_hasta', 'CAMPO_REQUERIDO', 'Vigencia requerida');
            } else if (g.modalidad === 'ANUAL' && g.vigencia_hasta) {
                const vigenciaStr = (g.vigencia_hasta instanceof Date ? g.vigencia_hasta.toISOString().slice(0, 10) : String(g.vigencia_hasta)).slice(0, 10);
                const hoyPeru = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
                if (vigenciaStr < hoyPeru) {
                    pushError('gnv', 'vigencia_hasta', 'FECHA_VENCIDA', 'La fecha de vigencia no puede ser anterior a la fecha actual.');
                }
            }
            // Modalidad requerida
            if (!g.modalidad || !['INICIAL', 'ANUAL'].includes(g.modalidad)) {
                pushError('gnv', 'modalidad', 'CAMPO_REQUERIDO', 'Modalidad GNV requerida (INICIAL o ANUAL)');
            }

            if (g.observaciones && g.observaciones.length > 250) {
                pushError('gnv', 'observaciones', 'LONGITUD_EXCEDIDA', 'Las observaciones no pueden superar los 250 caracteres.');
            }

            if (g.modalidad === 'ANUAL') {
            const rVer = await queryable.query('SELECT * FROM fg_certificado_gnv_verificacion WHERE certificado_id = $1', [id]);
            const verifCodes = rVer.rows.map(v => v.codigo);
            const reqCodes = ['a','b','c','d','e','f','g','h'];
            const missing = reqCodes.filter(c => !verifCodes.includes(c));
            if (missing.length > 0) {
                pushError('gnv', 'verificaciones', 'VERIFICACIONES_INCOMPLETAS', 'Faltan verificaciones GNV: ' + missing.join(', '));
            }

            rVer.rows.forEach(v => {
                if (v.cumple === null) {
                    pushError('gnv', 'verificaciones', 'VERIFICACION_NO_EVALUADA', `Verificación ${v.codigo} no evaluada`);
                } else if (v.cumple === false) {
                    pushError('gnv', 'verificaciones', 'VERIFICACION_NO_CUMPLE', `Verificación ${v.codigo} NO CUMPLE`);
                    const obs = (v.observacion || '').trim();
                    if (!obs) {
                        pushError('gnv', 'observaciones', 'CAMPO_REQUERIDO', `Verificación ${v.codigo} NO CUMPLE pero no tiene observación`);
                    }
                }
            });
        } else if (g.modalidad === 'INICIAL') {
            if (!g.combustible_posterior) {
                pushError('gnv', 'combustible_posterior', 'CAMPO_REQUERIDO', 'Combustible posterior requerido para GNV Inicial');
            }
            if (!g.peso_neto_posterior) {
                pushError('gnv', 'peso_neto_posterior', 'CAMPO_REQUERIDO', 'Peso neto posterior requerido para GNV Inicial');
            }
            const { rows: [vehOriginal] } = await queryable.query('SELECT combustible, peso_neto FROM fg_certificado_vehiculo WHERE certificado_id = $1', [id]);
            incompatibilidadesConversion('GNV_ANUAL', 'INICIAL', vehOriginal, g)
                .forEach((e) => pushError(e.seccion, e.campo, e.codigo, e.mensaje));
            const rComp = await queryable.query('SELECT * FROM fg_certificado_gnv_componente WHERE certificado_id = $1', [id]);
            const compTypes = rComp.rows.map(c => String(c.componente || '').toUpperCase());
            if (!compTypes.some(t => t.includes('REDUCTOR'))) {
                pushError('gnv', 'componentes', 'COMPONENTE_REQUERIDO', 'Se requiere componente Reductor para GNV Inicial');
            }
            if (!compTypes.some(t => t.includes('CILINDRO'))) {
                pushError('gnv', 'componentes', 'COMPONENTE_REQUERIDO', 'Se requiere componente Cilindro para GNV Inicial');
            }
            rComp.rows.forEach(c => {
                if (!c.marca) pushError('gnv', 'componentes', 'CAMPO_REQUERIDO', `Marca requerida para componente ${c.componente}`);
                if (!c.numero_serie) pushError('gnv', 'componentes', 'CAMPO_REQUERIDO', `Serie requerida para componente ${c.componente}`);
                const esCilindro = String(c.componente || '').toUpperCase().includes('CILINDRO');
                if (esCilindro) {
                    if (!c.capacidad_litros) pushError('gnv', 'componentes', 'CAMPO_REQUERIDO', 'Capacidad requerida para Cilindro');
                    if (!c.mes_fabricacion || !c.anio_fabricacion) pushError('gnv', 'componentes', 'CAMPO_REQUERIDO', 'Fecha de fabricación requerida para Cilindro');
                }
            });
        }
        }
    }

    // GLP Especifico
    if (!esFormularioDinamico && cert.tipo_clave === 'GLP_ANUAL') {
        let modalidadGlp = '';
        const rGlp = await queryable.query('SELECT * FROM fg_certificado_glp WHERE certificado_id = $1', [id]);
        if (rGlp.rowCount === 0) {
            pushError('glp', 'general', 'SECCION_FALTANTE', 'Faltan datos de GLP');
        } else {
            const g = rGlp.rows[0];
            modalidadGlp = String(g.modalidad || '').trim().toUpperCase();
            if (!g.taller_autorizado_id) pushError('glp', 'taller_autorizado_id', 'CAMPO_REQUERIDO', 'Taller autorizado requerido');
            if (!g.vigencia_hasta) {
                pushError('glp', 'vigencia_hasta', 'CAMPO_REQUERIDO', 'Vigencia requerida');
            } else if (g.vigencia_hasta) {
                const vigenciaStr = (g.vigencia_hasta instanceof Date ? g.vigencia_hasta.toISOString().slice(0, 10) : String(g.vigencia_hasta)).slice(0, 10);
                const hoyPeru = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
                if (vigenciaStr < hoyPeru) {
                    pushError('glp', 'vigencia_hasta', 'FECHA_VENCIDA', 'La fecha de vigencia no puede ser anterior a la fecha actual.');
                }
            }
            if (requiereExpedienteTecnicoGlp(g.modalidad) && !g.expediente_tecnico) {
                pushError('glp', 'expediente_tecnico', 'CAMPO_REQUERIDO', 'Expediente técnico requerido');
            }
            // Modalidad requerida. INICIAL y ANUAL se emiten con su propia
            // plantilla (glp-inicial / glp-anual) bajo el mismo motor SISTEMA,
            // así que la captura INICIAL ya tiene formato de emisión resuelto.
            if (!g.modalidad || !['INICIAL', 'ANUAL'].includes(g.modalidad)) {
                pushError('glp', 'modalidad', 'CAMPO_REQUERIDO', 'Modalidad GLP requerida (INICIAL o ANUAL)');
            }
        }

        const rComp = await queryable.query('SELECT * FROM fg_certificado_glp_componente WHERE certificado_id = $1', [id]);
        const compTypes = rComp.rows.map(c => c.componente);
        if (!compTypes.includes('CILINDRO')) pushError('glp', 'componentes', 'COMPONENTE_REQUERIDO', 'Se requiere al menos 1 CILINDRO');
        if (!compTypes.includes('REGULADOR')) pushError('glp', 'componentes', 'COMPONENTE_REQUERIDO', 'Se requiere al menos 1 REGULADOR');
        
        rComp.rows.forEach(c => {
            for (const [campo, mensaje] of camposRequeridosComponenteGlp(modalidadGlp, c.componente)) {
                if (!c[campo]) pushError('glp', 'componentes', 'CAMPO_REQUERIDO', mensaje);
            }
        });

        const rVer = await queryable.query('SELECT * FROM fg_certificado_glp_verificacion WHERE certificado_id = $1', [id]);
        const verifCodes = rVer.rows.map(v => v.codigo);
        const reqCodes = ['1','2','3','4','5','6','7'];
        const missing = reqCodes.filter(c => !verifCodes.includes(c));
        if (missing.length > 0) {
            pushError('glp', 'verificaciones', 'VERIFICACIONES_INCOMPLETAS', 'Faltan verificaciones GLP: ' + missing.join(', '));
        }

        rVer.rows.forEach(v => {
            if (v.cumple === null) {
                pushError('glp', 'verificaciones', 'VERIFICACION_NO_EVALUADA', `Verificación ${v.codigo} no evaluada`);
            } else if (v.cumple === false) {
                pushError('glp', 'verificaciones', 'VERIFICACION_NO_CUMPLE', `Verificación ${v.codigo} NO CUMPLE`);
                const obs = (v.observacion || '').trim();
                if (!obs) {
                    pushError('glp', 'observaciones', 'CAMPO_REQUERIDO', `Verificación ${v.codigo} NO CUMPLE pero no tiene observación`);
                }
            }
        });
    }

    // Conformidad Especifico
    // La versión HTML oficial cambia el renderer, no el formulario de negocio:
    // Conformidad sigue capturando y validando fg_certificado_conformidad.
    if ((!esFormularioDinamico || cert.formato_es_protegido) && cert.tipo_clave === 'CONFORMIDAD') {
        const rConf = await queryable.query('SELECT * FROM fg_certificado_conformidad WHERE certificado_id = $1', [id]);
        if (rConf.rowCount === 0) {
            pushError('conformidad', 'general', 'SECCION_FALTANTE', 'Faltan datos de Conformidad');
        } else {
            const c = rConf.rows[0];
            const validTipos = ['MODIFICACION', 'MONTAJE', 'FABRICACION'];
            if (c.tipo_conformidad && !validTipos.includes(c.tipo_conformidad)) {
                pushError('conformidad', 'tipo_conformidad', 'TIPO_INVALIDO', 'Tipo de conformidad inválido');
            }
            if (!c.caracteristica_registrable) pushError('conformidad', 'caracteristica_registrable', 'CAMPO_REQUERIDO', 'Característica registrable requerida');
            const usoOriginal = String(c.uso_original_vehiculo || '').trim().toUpperCase() === 'MERCANCIAS'
                ? 'MERCANCÍAS'
                : String(c.uso_original_vehiculo || '').trim().toUpperCase();
            if (!c.uso_original_vehiculo) {
                pushError('conformidad', 'uso_original_vehiculo', 'CAMPO_REQUERIDO', 'Uso original requerido');
            } else if (!['PERSONAS', 'MERCANCÍAS'].includes(usoOriginal)) {
                pushError(
                    'conformidad',
                    'uso_original_vehiculo',
                    'USO_ORIGINAL_INVALIDO',
                    'Seleccione PERSONAS o MERCANCÍAS. El valor histórico se conserva, pero no puede utilizarse en una nueva emisión.'
                );
            }
        }
    }

    return {
        valido: errores.length === 0,
        errores,
        modoFacturacion: facturacionSimulada ? 'SIMULACION' : 'NUBEFACT'
    };
};

exports.emitirCertificado = async (id, userContext, options = {}) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        
        // Bloquear certificado FOR UPDATE
        const rCert = await client.query(`
            SELECT c.*, t.clave as tipo_clave, t.codigo as tipo_codigo, t.ancho_correlativo,
                   ${VENCIMIENTO_BORRADOR_SQL} AS borrador_vence_en_ms,
                   CASE WHEN t.clave = 'CONFORMIDAD' THEN 'UNICA' ELSE s.modalidad END AS modalidad_correlativo,
                   s.formato_id AS servicio_formato_id, s.id AS servicio_id,
                   s.tipo_flujo AS servicio_tipo_flujo
            FROM fg_certificado c
            JOIN fg_tipo_certificado t ON c.tipo_certificado_clave = t.clave
            LEFT JOIN fg_tarifa ta ON ta.codigo = c.tarifa_codigo AND ta.planta_key = c.planta_key
            LEFT JOIN fg_servicio s ON s.id = ta.servicio_id
            WHERE c.id = $1 FOR UPDATE OF c
        `, [id]);
        
        if (rCert.rowCount === 0) throw new Error('CERTIFICADO_NOT_FOUND');
        const cert = rCert.rows[0];

        // Validar acceso
        const { validarAccesoCertificado } = require('./faregas-auth.service');
        if(typeof validarAccesoCertificado === 'function') {
            await validarAccesoCertificado(userContext.username, userContext.perfil_id, cert.planta_key);
        } else {
           // fallback auth check
           const { getPlantasPorUsuario } = require('./faregas-auth.service');
           const pRes = await getPlantasPorUsuario(userContext.username, userContext.perfil_id);
           const pKeys = pRes.map(p => p.key);
           if(!pKeys.includes(cert.planta_key)) throw new Error('PLANTA_NO_AUTORIZADA');
        }

        exigirBorradorVigente(cert);
        // Certificación por esquela: la decide la relación persistida, nunca el cliente. Solo se emite por su
        // flujo dedicado, que vuelve a verificar documento y comprobante original dentro de esta transacción.
        const esquelaService = require('./faregas-certificado-esquela.service');
        const relacionEsquela = await esquelaService.relacionPorCertificado(client, id);
        if (relacionEsquela && !options.esquela) {
            throw Object.assign(new Error('ESQUELA_EMISION_DEDICADA'), { code: 'ESQUELA_EMISION_DEDICADA', statusCode: 409 });
        }
        if (options.esquela && !relacionEsquela) {
            throw Object.assign(new Error('ESQUELA_NO_ENCONTRADA'), { code: 'ESQUELA_NO_ENCONTRADA', statusCode: 404 });
        }
        if (options.esquela && options.contingencia) throw new Error('ESTADO_INVALIDO');
        const servicioEsquela = options.esquela ? await options.esquela.verificar(client) : null;
        if (servicioEsquela) {
            if (!servicioEsquela.servicioId || servicioEsquela.servicioId !== Number(cert.servicio_id)) {
                throw Object.assign(new Error('TARIFA_NO_DISPONIBLE_SEDE'), { code: 'TARIFA_NO_DISPONIBLE_SEDE', statusCode: 409 });
            }
            cert.modalidad_correlativo = servicioEsquela.modalidad || cert.modalidad_correlativo;
        }
        const contingencia = options.contingencia ? require('./faregas-contingencia.service') : null;
        let rangoDemoId = null;
        if (modoDemoCompartido() && relacionEsquela) {
            // Sin comprobante propio: el comprobante DEMO original ya se verificó en el gancho. El número sigue
            // saliendo solo del rango DEMO autorizado de la sede.
            rangoDemoId = await kardexService.verificarRangoDemo(client, cert);
        } else if (modoDemoCompartido()) {
            rangoDemoId = await kardexService.verificarRangoDemo(client, cert);
            const { rows } = await client.query(
                'SELECT * FROM fg_facturacion WHERE certificado_id = $1 FOR SHARE', [id]
            );
            const documento = rows[0];
            if (contingencia || rows.length !== 1 || documento.entorno_facturador !== 'DEMO'
                || !esDemoGeneradoPorNubefact(documento)) {
                throw Object.assign(new Error('COMPROBANTE_DEMO_NO_OPERABLE'), { code: 'COMPROBANTE_DEMO_NO_OPERABLE', statusCode: 409 });
            }
            const sede = obtenerSedeDemo(cert.planta_key);
            const emisor = await require('./faregas-nubefact-config.service').resolverParaPlanta(cert.planta_key, client);
            const serie = await require('./faregas-correlativos-nubefact.service').obtenerSeriePrevista({
                plantaKey: cert.planta_key, empresaKey: emisor.empresaKey,
                tipoComprobante: documento.tipo_comprobante, environment: 'DEMO'
            }, client);
            verificarDocumentoCompartido(documento, sede, emisor, serie);
        }
        if (modoDemoEstricto()) {
            await require('./faregas-nubefact-config.service').resolverParaPlanta(cert.planta_key, client);
        }
        const trabajo = contingencia ? await contingencia.autorizarEnTransaccion(client, id, userContext) : null;
        if (trabajo?.yaEmitido) {
            await client.query('COMMIT');
            return { numero_certificado: cert.numero_certificado, estado: 'EMITIDO', estadoRegularizacion: trabajo.estado_trabajo, recuperado: true };
        }
        if (cert.estado !== 'BORRADOR') throw new Error('ESTADO_INVALIDO');

        const valRes = await exports.validarEmision(id, userContext, trabajo ? {
            ignorarComprobanteNoEmitido: true, ignorarChipNoConsumido: true, soloLectura: true
        } : servicioEsquela ? { queryable: client, modalidadEsquela: servicioEsquela.modalidad } : undefined);
        if (!valRes.valido) {
            const errorValidacion = new Error('NO_VALIDO_PARA_EMISION');
            errorValidacion.code = 'NO_VALIDO_PARA_EMISION';
            errorValidacion.detalles = { errores: valRes.errores || [] };
            throw errorValidacion;
        }
        if (trabajo) {
            const chipService = require('./faregas-chip-certificado.service');
            await chipService.consumirEnFacturacion(client, { certificadoId: id, operacionId: trabajo.operacion_id, username: userContext.username });
            await contingencia.registrar(client, trabajo, userContext.username);
        }

        // El correlativo definitivo se asigna únicamente al emitir. Los
        // certificados legacy que ya tienen número se conservan sin avanzar
        // nuevamente el rango.
        let numero_certificado = cert.numero_certificado;
        let numeroAsignado = false;
        let origenCorrelativo = null;
        if (!numero_certificado) {
            if (!cert.tipo_codigo || !cert.ancho_correlativo) {
                throw new Error('CONFIGURACION_NUMERACION_INCOMPLETA');
            }
            const formato = (nro) => formatearNumeroCertificado({
                tipoFlujo: cert.servicio_tipo_flujo,
                tipoCodigo: cert.tipo_codigo,
                anchoCorrelativo: cert.ancho_correlativo,
                numero: nro
            });

            // El número sale de los rangos de la sede: los de su código DG si la
            // sede ya fue activada por tipo, o el rango mixto histórico si no.
            const consumo = await kardexService.consumirParaCertificado(client, cert, rangoDemoId, userContext.username);
            if (consumo.migrada) {
                numero_certificado = formato(consumo.nro);
                numeroAsignado = true;
                origenCorrelativo = 'SEDE';
            } else {
                // La sede todavía no fue migrada al inventario por sede: se usa
                // el rango por (sede, tipo, modalidad) del modelo anterior para no
                // dejarla sin poder emitir. Es un puente transitorio: en cuanto la
                // sede tenga rangos cargados, esta rama deja de alcanzarse.
                origenCorrelativo = 'LEGACY';
                const rCorrelativo = await client.query(`
                    SELECT * FROM fg_correlativo_certificado
                    WHERE planta_key = $1 AND tipo_certificado_clave = $2
                      AND modalidad = $3 AND activo = true
                    FOR UPDATE
                `, [cert.planta_key, cert.tipo_clave, cert.modalidad_correlativo]);

                if (rCorrelativo.rowCount === 0) throw new Error('NO_EXISTE_RANGO_ACTIVO');
                const rango = rCorrelativo.rows[0];
                // nro_actual y nro_maximo son bigint: node-postgres los devuelve como
                // string, y "11" >= "100" es true en comparación lexicográfica. Se
                // convierten a número para no declarar agotado un rango con números
                // libres cuando el actual tiene menos dígitos que el máximo.
                if (Number(rango.nro_actual) >= Number(rango.nro_maximo)) throw new Error('RANGO_AGOTADO');

                const siguiente = parseInt(rango.nro_actual, 10) + 1;
                if (siguiente > rango.nro_maximo) throw new Error('RANGO_AGOTADO');

                numero_certificado = formato(siguiente);
                numeroAsignado = true;

                await client.query(`
                    UPDATE fg_correlativo_certificado
                    SET nro_actual = $1, fecha_modificacion = CURRENT_TIMESTAMP
                    WHERE id = $2
                `, [siguiente, rango.id]);
            }
        }

        // En GLP ANUAL el expediente técnico comparte la única fuente oficial
        // de numeración del certificado. Se sincroniza dentro de la misma
        // transacción de emisión, después de obtener el correlativo y sin
        // reservar ni consumir un número adicional.
        // En GLP (ANUAL e INICIAL) el expediente técnico comparte la única fuente oficial
        // de numeración del certificado. Se sincroniza dentro de la misma
        // transacción de emisión, después de obtener el correlativo y sin
        // reservar ni consumir un número adicional.
        if (cert.tipo_clave === 'GLP_ANUAL' && ['ANUAL', 'INICIAL'].includes(cert.modalidad_correlativo)) {
            await client.query(`
                UPDATE fg_certificado_glp
                SET expediente_tecnico = $2
                WHERE certificado_id = $1
            `, [id, numero_certificado]);
        }

        let formatoVersionId = cert.formato_version_id || null;
        if (cert.servicio_formato_id) {
            const versionVigente = await client.query(
                `SELECT id
                 FROM fg_certificado_formato_version
                 WHERE formato_id = $1 AND estado = 'VIGENTE'
                 ORDER BY version DESC
                 LIMIT 1`,
                [cert.servicio_formato_id]
            );
            formatoVersionId = versionVigente.rows[0]?.id || formatoVersionId;
        }

        // Update certificado. La versión se fija al emitir para que las
        // reimpresiones históricas no cambien cuando se publique otra versión.
        // NOTA LIMITACIÓN: fg_certificado.fecha_emision es DATE (sin hora) en
        // instalación actual. Se escribe CURRENT_DATE (fecha de negocio Lima) para
        // no perder la fecha por TZ; la hora individual histórica no es
        // recuperable sin migración a timestamptz (fuera de alcance).
        // FASE 2: compatibilidad transparente antes y después de migración.
        // Se consulta existencia de columna sin fallar ni abortar la transacción PostgreSQL.
        const { tieneColumna } = require('./faregas-columna-compat.service');
        const soportaFechaHora = await tieneColumna('fg_certificado', 'fecha_hora_emision');
        let actualizadoConHora = false;

        if (soportaFechaHora) {
            try {
                await client.query('SAVEPOINT sp_emision_fecha_hora');
                await client.query(`
                    UPDATE fg_certificado
                    SET estado = 'EMITIDO',
                        numero_certificado = $1,
                        fecha_emision = (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date,
                        fecha_hora_emision = COALESCE(fecha_hora_emision, now()),
                        usuario_modificacion = $2,
                        fecha_modificacion = CURRENT_TIMESTAMP,
                        formato_version_id = $4
                    WHERE id = $3
                `, [numero_certificado, userContext.username, id, formatoVersionId]);
                await client.query('RELEASE SAVEPOINT sp_emision_fecha_hora');
                actualizadoConHora = true;
            } catch (errHora) {
                if (errHora.code === '42703') {
                    await client.query('ROLLBACK TO SAVEPOINT sp_emision_fecha_hora');
                    await client.query(`
                        UPDATE fg_certificado
                        SET estado = 'EMITIDO',
                            numero_certificado = $1,
                            fecha_emision = (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date,
                            usuario_modificacion = $2,
                            fecha_modificacion = CURRENT_TIMESTAMP,
                            formato_version_id = $4
                        WHERE id = $3
                    `, [numero_certificado, userContext.username, id, formatoVersionId]);
                } else {
                    throw errHora;
                }
            }
        } else {
            await client.query(`
                UPDATE fg_certificado
                SET estado = 'EMITIDO',
                    numero_certificado = $1,
                    fecha_emision = (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date,
                    usuario_modificacion = $2,
                    fecha_modificacion = CURRENT_TIMESTAMP,
                    formato_version_id = $4
                WHERE id = $3
            `, [numero_certificado, userContext.username, id, formatoVersionId]);
        }

        exigirBorradorVigente(cert);
        if (options.esquela) await options.esquela.confirmar(client, { numeroCertificado: numero_certificado });
        await client.query('COMMIT');

        // Las futuras emisiones con diseño visual y las de CONFORMIDAD guardan
        // el HTML final como snapshot inmutable. Así una modificación posterior
        // del generador base no altera la reimpresión histórica.
        try {
            const emitido = await exports.obtenerBorradorCompleto(id, userContext);
            const esConformidadOficial = emitido.tipo?.clave === 'CONFORMIDAD';
            if (esConfiguracionVisualSistema(emitido.formatoFormulario?.configuracion) || esConformidadOficial) {
                const representacion = await renderizarPrevisualizacionDesdeBorrador({
                    borrador: emitido,
                    id,
                    userContext,
                    forzarGeneradorSistema: esConformidadOficial
                });
                await db.query(
                    `UPDATE fg_certificado
                     SET formato_datos_snapshot = jsonb_set(
                       COALESCE(formato_datos_snapshot, '{}'::jsonb),
                       '{__representacion_html_emitida}',
                       to_jsonb($2::text),
                       true
                     )
                     WHERE id = $1
                       AND estado = 'EMITIDO'
                       AND NOT (COALESCE(formato_datos_snapshot, '{}'::jsonb) ? '__representacion_html_emitida')`,
                    [id, representacion.html]
                );
            }
        } catch (errorSnapshot) {
            // La emisión ya fue confirmada; un fallo de snapshot no debe
            // consumir otro correlativo ni revertir el certificado emitido.
            console.error('[FAREGAS_CERTIFICADO_SNAPSHOT_ERROR]', errorSnapshot.message);
        }

        if (trabajo) {
            return { numero_certificado, numeroAsignado, origen_correlativo: origenCorrelativo, estado: 'EMITIDO', estadoRegularizacion: 'PENDIENTE' };
        }

        // Generar la representación impresa propia de FAREGAS de forma segura tras fijar el correlativo DG
        let enlacePdfFaregas = null;
        try {
            const rFact = await db.query('SELECT id FROM fg_facturacion WHERE certificado_id = $1 LIMIT 1', [id]);
            if (rFact.rowCount > 0) {
                const comprobanteImpresoService = require('./faregas-comprobante-impreso.service');
                const repResult = await comprobanteImpresoService.generarPdf(rFact.rows[0].id).catch(err => {
                    console.error('[FAREGAS_REPRESENTACION_IMPRESA_ERROR]', err.message);
                });
                if (repResult?.pdfPath) {
                    const rUpdated = await db.query('SELECT enlace_pdf_faregas FROM fg_facturacion WHERE id = $1', [rFact.rows[0].id]);
                    enlacePdfFaregas = rUpdated.rows[0]?.enlace_pdf_faregas || null;
                }
            }
        } catch (errRep) {
            console.error('[FAREGAS_REPRESENTACION_IMPRESA_ERROR]', errRep.message);
        }

        // La notificación se crea únicamente después de confirmar certificado y
        // comprobante. El evento_clave la hace idempotente ante reintentos.
        try {
            let notificacionEmitida = null;
            await client.query('BEGIN');
            const contextoCortesia = await client.query(`
                SELECT c.id, c.numero_certificado, c.planta_key, c.tipo_certificado_clave,
                       p.nombre AS sede_nombre, p.empresa_key, f.id AS facturacion_id,
                       f.importe_total AS total_cobrado
                FROM fg_certificado c
                JOIN fg_planta p ON p.key = c.planta_key
                JOIN LATERAL (
                    SELECT fact.*
                    FROM fg_facturacion fact
                    WHERE fact.certificado_id = c.id
                    ORDER BY fact.id DESC
                    LIMIT 1
                ) f ON TRUE
                JOIN LATERAL (
                    SELECT cmp.id
                    FROM fg_descuentocomprobante cmp
                    LEFT JOIN fg_descuento d ON d.id = cmp.descuento_id
                    LEFT JOIN fg_descuentocliente dc ON dc.id = cmp.descuento_cliente_id
                    WHERE cmp.certificado_id = c.id
                      AND cmp.estado IN ('RESERVADO', 'APLICADO')
                      AND (
                          UPPER(BTRIM(COALESCE(dc.codigo, ''))) IN ('CORTESIA_FAREGAS', 'DESCUENTO_TALLER')
                          OR d.id = 17
                          OR UPPER(BTRIM(COALESCE(d.codigo, ''))) IN ('CORTESIA_FAREGAS', 'DESCUENTO_TALLER', 'D_CONVENIO_A88137BB742F4157')
                          OR UPPER(BTRIM(COALESCE(d.nombre, ''))) IN ('DESCUENTO CERTIFICADO TALLER', 'CORTESIA FAREGAS', 'CORTESÍA FAREGAS')
                      )
                    ORDER BY cmp.id DESC LIMIT 1
                ) cortesia ON TRUE
                WHERE c.id = $1 AND c.estado = 'EMITIDO'
                  AND COALESCE(f.importe_total, 0) = 0
                LIMIT 1
            `, [id]);
            if (contextoCortesia.rowCount > 0) {
                const notificacionesService = require('./faregas-notificaciones.service');
                const contexto = contextoCortesia.rows[0];
                const notificacionId = await notificacionesService.crearParaCortesiaEmitida(client, {
                    certificadoId: id,
                    numeroCertificado: contexto.numero_certificado,
                    plantaKey: contexto.planta_key,
                    sedeNombre: contexto.sede_nombre,
                    empresaKey: contexto.empresa_key,
                    tipoCertificado: contexto.tipo_certificado_clave,
                    totalCobrado: contexto.total_cobrado,
                    username: userContext.username,
                    usuarioNombre: await require('./faregas-nombres-usuario.service').nombreDe(client, userContext.username)
                });
                if (notificacionId > 0) notificacionEmitida = notificacionId;
            }
            await client.query('COMMIT');
            if (notificacionEmitida) {
                const notificacionesService = require('./faregas-notificaciones.service');
                void notificacionesService.emitirNotificacionActualizada(notificacionEmitida);
            }
        } catch (errorNotificacion) {
            try { await client.query('ROLLBACK'); } catch (_) {}
            console.error('[FAREGAS_CORTESIA_NOTIFICACION_ERROR]', errorNotificacion.message);
        }
        
        return {
            numero_certificado,
            numeroAsignado,
            origen_correlativo: origenCorrelativo,
            enlace_pdf_faregas: enlacePdfFaregas
        };

    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};

const generateGnvAnualHtml = require('../templates/gnv-anual.template');
const generateGnvInicialHtml = require('../templates/gnv-inicial.template');
const generateGlpAnualHtml = require('../templates/glp-anual.template');
const generateGlpInicialHtml = require('../templates/glp-inicial.template');
const generateConformidadHtml = require('../templates/conformidad.template');

const renderizarPrevisualizacionDesdeBorrador = async ({
    borrador,
    id,
    userContext,
    datosEspecificos = null,
    forzarGeneradorSistema = false,
    barraHistorica = false
}) => {
    const tipoClave = borrador.tipo ? borrador.tipo.clave : null;
    const vehiculoPlantilla = paraPlantilla(borrador.vehiculo || {});
    // La previsualización nunca consume un correlativo. Para borradores sin
    // número se muestra únicamente un texto informativo no vinculante.
    const modoPlantilla = borrador.estado === 'EMITIDO' ? 'FINAL' : 'PREVIEW';
    const numeroCertificadoVisible = borrador.numeroCertificado
        || (borrador.estado === 'EMITIDO' ? '' : NUMERO_CERTIFICADO_PENDIENTE);
    const cabeceraComun = {
        id: borrador.id,
        numero_certificado: numeroCertificadoVisible,
        placa_nueva: vehiculoPlantilla.placa,
        fecha_emision: borrador.fechaEmision,
        observaciones: borrador.observaciones,
        entidad_certificadora_nombre: borrador.entidadCertificadoraNombre,
        resolucion_directoral: borrador.resolucionDirectoral,
        domicilio_fiscal: borrador.domicilioFiscal,
        telefono_certificadora: borrador.telefonoCertificadora,
        lugar_emision: borrador.lugarEmision
    };

    const aplicarDisenoSistema = (html, codigoEsperado) => {
        const formato = borrador.formatoFormulario;
        if (formato?.motor !== 'SISTEMA' || formato.formatoCodigo !== codigoEsperado) return html;
        const configuracionVisual = formato.configuracion;
        const puedeAplicarDiseno = debeAplicarDisenoVisual({
            estado: borrador.estado,
            versionAsignadaId: borrador.formatoVersionAsignadaId,
            versionResueltaId: borrador.formatoVersionId,
            configuracion: configuracionVisual,
            codigoFormato: codigoEsperado
        });
        return puedeAplicarDiseno
            ? aplicarDisenoAHtml(html, disenoDesdeConfiguracion(configuracionVisual, codigoEsperado), codigoEsperado)
            : html;
    };

    // Una operación con formato HTML propio se renderiza desde su versión y su
    // snapshot dinámico, aunque reutilice una clave técnica base GNV/GLP para
    // correlativos. La clave base no debe imponerle el formulario vehicular.
    // CONFORMIDAD es un formato protegido cuyo documento oficial se genera en
    // conformidad.template.js. En la base heredada existe una versión
    // HTML_DINAMICO publicada antes de calibrar el formato contra el Word; no
    // debe sustituir al generador oficial en borradores nuevos. Los emitidos
    // antiguos que no tienen snapshot siguen resolviendo su versión asignada,
    // preservando exactamente su representación histórica.
    const usaGeneradorOficialConformidad = tipoClave === 'CONFORMIDAD'
        && (borrador.estado !== 'EMITIDO' || forzarGeneradorSistema);
    const usaVersionOficialDinamica = !usaGeneradorOficialConformidad
        && borrador.formatoFormulario?.motor === 'HTML_DINAMICO'
        && (borrador.estado !== 'EMITIDO' || Boolean(borrador.formatoVersionAsignadaId));
    if ((borrador.servicio?.tipoFlujo === 'TALLER_INSPECCION' || usaVersionOficialDinamica) && borrador.formatoVersionId) {
        const datosConformidad = datosEspecificos?.conformidad !== undefined
            ? datosEspecificos
            : (tipoClave === 'CONFORMIDAD'
                ? await exports.obtenerConformidad(id, userContext)
                : {});
        const dataFormato = buildFormatoData(borrador, datosConformidad);
        const { data: html } = await formatosService.renderVersion(borrador.formatoVersionId, dataFormato, true);
        return { html, tipo: tipoClave };
    }

    if (tipoClave === 'GNV_ANUAL') {
        const dataGnv = datosEspecificos?.gnv !== undefined
            ? datosEspecificos
            : await exports.obtenerGNV(id, userContext);
        const gnv = {
            ...(dataGnv.gnv || {}),
            // El número propuesto en la rectificación tiene prioridad sobre la
            // asociación histórica de chip, que no se modifica en este flujo.
            numero_chip: dataGnv.gnv?.numero_chip
                || borrador.especifico?.numero_chip
                || borrador.chipSeleccion?.chip?.numeroChip
                || null
        };
        if (gnv.modalidad === 'INICIAL') {
            let html = generateGnvInicialHtml({
                cabecera: { ...cabeceraComun, observaciones: gnv.observaciones || null },
                vehiculo: vehiculoPlantilla,
                propietario: borrador.titulares && borrador.titulares.length > 0 ? borrador.titulares[0] : {},
                gnv: { ...gnv, componentes: dataGnv.componentes },
                componentes: dataGnv.componentes,
                taller: gnv.tallerAutorizado ? { nombre: gnv.tallerAutorizado.nombre } : {}
            }, { modo: modoPlantilla });
            html = aplicarDisenoSistema(html, 'GNV_INICIAL');
            return { html, tipo: 'GNV_INICIAL' };
        }
        let html = generateGnvAnualHtml({
            // La plantilla GNV ANUAL imprime la observación en su sección
            // OBSERVACIONES a partir de `cabecera.observaciones`. Se alimenta
            // con el dato persistido en fg_certificado_gnv, nunca con el estado
            // del navegador: el mismo render sirve para la previsualización y
            // para el documento definitivo.
            cabecera: { ...cabeceraComun, observaciones: gnv.observaciones || null },
            vehiculo: vehiculoPlantilla,
            gnv: gnv,
            verificaciones: dataGnv.verificaciones || [],
            titulares: borrador.titulares || []
        }, { modo: modoPlantilla });
        html = aplicarDisenoSistema(html, 'GNV_ANUAL');
        return { html, tipo: 'GNV_ANUAL' };
    } else if (tipoClave === 'GLP_ANUAL') {
        const dataGlp = datosEspecificos?.glp !== undefined
            ? datosEspecificos
            : await exports.obtenerGLP(id, userContext);
        const glp = dataGlp.glp || {};
        const templateData = {
            cabecera: {
                ...cabeceraComun,
                cliente_nombre: borrador.cliente?.nombreRazonSocial,
            },
            vehiculo: vehiculoPlantilla,
            glp: glp,
            componentes: dataGlp.componentes || [],
            verificaciones: dataGlp.verificaciones || [],
            titulares: borrador.titulares || []
        };
        
        let html;
        if (glp.modalidad === 'INICIAL') {
            html = generateGlpInicialHtml(templateData, { modo: modoPlantilla });
            html = aplicarDisenoSistema(html, 'GLP_INICIAL');
        } else {
            html = generateGlpAnualHtml(templateData, { modo: modoPlantilla });
            html = aplicarDisenoSistema(html, 'GLP_ANUAL');
        }
        return { html, tipo: 'GLP_ANUAL' };
    } else if (tipoClave === 'CONFORMIDAD') {
        const dataConf = datosEspecificos?.conformidad !== undefined
            ? datosEspecificos
            : await exports.obtenerConformidad(id, userContext);
        let html = generateConformidadHtml({
            cabecera: {
                ...cabeceraComun,
                cliente_nombre: borrador.cliente?.nombreRazonSocial,
            },
            vehiculo: vehiculoPlantilla,
            conformidad: dataConf.conformidad || {},
            titulares: borrador.titulares || []
        }, { modo: modoPlantilla, barraHistorica });
        html = aplicarDisenoSistema(html, 'CONFORMIDAD');
        return { html, tipo: 'CONFORMIDAD' };
    } else {
        if (!borrador.formatoVersionId) {
            throw new Error('FORMATO_NUMERO_NO_CONFIGURADO');
        }
        const dataFormato = buildFormatoData(borrador);
        const { data: html } = await formatosService.renderVersion(borrador.formatoVersionId, dataFormato, true);
        return { html, tipo: tipoClave };
    }
};

const normalizarEncabezadoConformidad = (html) => {
    if (!html || typeof html !== 'string') return html;
    if (!html.includes('CERTIFICADO DE CONFORMIDAD') || !html.includes('76.2pt')) return html;
    let fixed = html;
    fixed = fixed.replace(
        'padding: 107.45pt 56.65pt 70.9pt 84.75pt;',
        'padding: 30pt 56.65pt 60pt 84.75pt;'
    );
    fixed = fixed.replace(
        /\.header-sub\s*\{[\s\S]*?position:\s*absolute;[\s\S]*?top:\s*76\.2pt;[\s\S]*?\}/i,
        `.header-sub {
            width: 254pt;
            box-sizing: border-box;
            font-size: 8pt;
            color: #000;
            line-height: 9.6pt;
            text-align: center;
            margin: 0 0 16pt -61.55pt;
        }`
    );
    fixed = fixed.replace(
        /(\.title\s*\{[\s\S]*?)margin:\s*18\.55pt\s+0\s+0;/i,
        '$1margin: 0;'
    );
    fixed = fixed.replace(
        '<div class="header-sub" style="text-align: left;">',
        '<div class="header-sub">'
    );
    return fixed;
};

const asegurarCentradoWeb = (html) => {
    if (!html || typeof html !== 'string') return html;
    let normalizado = normalizarEncabezadoConformidad(html);
    if (/@media\s+screen[\s\S]*?body[\s\S]*?margin-(?:left|inline)/i.test(normalizado)) {
        return normalizado;
    }
    const estiloCentrado = `
    <style id="faregas-preview-centrado">
        @media screen {
            html {
                width: 100% !important;
                min-height: 100% !important;
            }
            body {
                margin-left: auto !important;
                margin-right: auto !important;
            }
        }
    </style>
`;
    if (html.includes('</head>')) {
        return html.replace('</head>', `${estiloCentrado}</head>`);
    }
    return estiloCentrado + normalizado;
};

exports.asegurarCentradoWeb = asegurarCentradoWeb;

exports.obtenerPrevisualizacion = async (id, userContext) => {
    const borrador = await exports.obtenerBorradorCompleto(id, userContext);
    await exigirSinNotaCreditoTotal(db, id);
    exigirNoAnulado(borrador);
    if (borrador.estado === 'EMITIDO' && borrador.representacionHtmlEmitida) {
        return {
            html: asegurarCentradoWeb(borrador.representacionHtmlEmitida),
            tipo: borrador.tipo?.clave || null
        };
    }
    // Aquí un emitido solo llega si no guardó su documento: se muestra igual que cuando se emitió.
    const resultado = await renderizarPrevisualizacionDesdeBorrador({ borrador, id, userContext, barraHistorica: borrador.estado === 'EMITIDO' });
    return {
        ...resultado,
        html: asegurarCentradoWeb(resultado?.html)
    };
};

/**
 * Genera la previsualización de una rectificación sin persistir nada.
 * El documento conserva la fecha de emisión original porque el borrador de base
 * ya está emitido; los cambios sólo viven en memoria. Con `numeroCertificado` se
 * imprime el número nuevo que reemplaza al actual.
 */
exports.previsualizarRectificacion = async (id, datosPropuestos, userContext, { numeroCertificado = null } = {}) => {
    const {
        aplicarPropuestaABorrador,
        calcularDiferenciasRectificacion,
        advertenciasGestionExterna,
        tipoEspecifico
    } = require('./faregas-rectificacion-datos');
    const borradorBase = await exports.obtenerBorradorCompleto(id, userContext);
    await exigirSinNotaCreditoTotal(db, id);
    const tipo = tipoEspecifico(borradorBase.tipo?.clave);
    let datosEspecificos = null;
    let especifico = null;

    if (tipo === 'GNV') {
        const actual = await exports.obtenerGNV(id, userContext);
        especifico = actual.gnv || null;
        datosEspecificos = {
            gnv: actual.gnv,
            componentes: actual.componentes || [],
            verificaciones: actual.verificaciones || []
        };
    } else if (tipo === 'GLP') {
        const actual = await exports.obtenerGLP(id, userContext);
        especifico = actual.glp || null;
        datosEspecificos = {
            glp: actual.glp,
            componentes: actual.componentes || [],
            verificaciones: actual.verificaciones || []
        };
    } else if (tipo === 'CONFORMIDAD') {
        const actual = await exports.obtenerConformidad(id, userContext);
        especifico = actual.conformidad || null;
        datosEspecificos = { conformidad: actual.conformidad };
    }

    // Conservar las colecciones originales antes de mutar la copia que se usa
    // para renderizar; así el diff compara contra el certificado vigente y no
    // contra los valores propuestos.
    const componentesOriginales = datosEspecificos?.componentes || [];
    const verificacionesOriginales = datosEspecificos?.verificaciones || [];

    const borradorParaFusion = {
        ...borradorBase,
        empresaKey: borradorBase.empresaKey,
        especifico,
        componentes: datosEspecificos?.componentes,
        verificaciones: datosEspecificos?.verificaciones
    };
    const { borrador } = aplicarPropuestaABorrador(borradorParaFusion, datosPropuestos);
    if (datosEspecificos?.gnv) datosEspecificos.gnv = borrador.especifico;
    if (datosEspecificos?.glp) datosEspecificos.glp = borrador.especifico;
    if (datosEspecificos?.conformidad) datosEspecificos.conformidad = borrador.especifico;
    if (datosEspecificos) {
        datosEspecificos.componentes = borrador.componentes || datosEspecificos.componentes;
        datosEspecificos.verificaciones = borrador.verificaciones || datosEspecificos.verificaciones;
    }
    if (numeroCertificado) {
        borrador.numeroCertificado = numeroCertificado;
        // El expediente técnico de GLP es el propio número del certificado.
        if (datosEspecificos?.glp) datosEspecificos.glp = { ...datosEspecificos.glp, expediente_tecnico: numeroCertificado };
    }

    const resultado = await renderizarPrevisualizacionDesdeBorrador({
        borrador,
        id,
        userContext,
        datosEspecificos
    });
    const snapshotBase = {
        vehiculo: borradorBase.vehiculo || {},
        titulares: borradorBase.titulares || [],
        observaciones: borradorBase.observaciones,
        especifico,
        formatoDatosSnapshot: borradorBase.formatoDatosSnapshot || {},
        componentes: componentesOriginales,
        verificaciones: verificacionesOriginales
    };
    return {
        ...resultado,
        html: asegurarCentradoWeb(resultado?.html),
        diferencias: calcularDiferenciasRectificacion(snapshotBase, datosPropuestos),
        advertencias: advertenciasGestionExterna(
            calcularDiferenciasRectificacion(snapshotBase, datosPropuestos)
        )
    };
};

/** Variables de la certificación por esquela. Vacías en un certificado normal: no agregan leyendas. */
const variablesEsquela = (borrador, numeroVisible) => {
    const esquela = borrador?.esquela;
    if (!esquela) {
        return { tipo_operacion: 'CERTIFICACIÓN NORMAL', certificado_anterior: '', operacion_original: '', certificado_nuevo: '',
            comprobante_original: '', fecha_reinspeccion: '', referencia: '' };
    }
    const fecha = borrador.fechaHoraEmision || borrador.fechaEmision || new Date();
    const fechaTexto = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: '2-digit', year: 'numeric' })
        .format(new Date(String(fecha).length === 10 ? `${fecha}T12:00:00-05:00` : fecha));
    return {
        tipo_operacion: 'CERTIFICACIÓN POR ESQUELA',
        certificado_anterior: esquela.origenNumeroCertificado || '',
        operacion_original: String(esquela.origenCertificadoId || ''),
        certificado_nuevo: numeroVisible || '',
        comprobante_original: esquela.comprobante?.nroComprobante || '',
        fecha_reinspeccion: fechaTexto,
        referencia: `ESQ-${esquela.id}`
    };
};

const buildFormatoData = (borrador, extras = {}) => {
    const cli = borrador.cliente || {};
    const veh = paraPlantilla(borrador.vehiculo || {});
    const conf = extras.conformidad || {};
    const titulares = Array.isArray(borrador.titulares) ? borrador.titulares : [];
    const tipoConformidad = String(conf.tipo_conformidad || '').toUpperCase();
    const fechaDocumento = formatDateLong(borrador.fechaEmision || new Date().toISOString().slice(0, 10));
    const fechaExpedicionTexto = formatearFechaExpedicionTaller(borrador.fechaEmision || new Date());
    const propietarioNombre = titulares.length > 0
        ? titulares.map((titular) => titular.nombre_razon_social || titular.nombreRazonSocial || '').filter(Boolean).join(' / ')
        : (cli.nombreRazonSocial || '-');
    const esConformidad = borrador.tipo?.clave === 'CONFORMIDAD';
    const propietarioDireccion = esConformidad
        ? 'LIMA'
        : (titulares[0]?.direccion || '-');
    const valorOficial = (valor, alternativa = '-') => (
        valor === null || valor === undefined || String(valor).trim() === ''
            ? alternativa
            : valor
    );
    const numeroCertificadoVisible = borrador.numeroCertificado
        || (borrador.estado === 'EMITIDO' ? '' : NUMERO_CERTIFICADO_PENDIENTE);
    const datos = combinarObjetos({
        certificado: {
            numero: numeroCertificadoVisible,
            fecha_emision: `${fechaDocumento.dia} del mes de ${fechaDocumento.mes.toLowerCase()} del ${fechaDocumento.anio}`,
            modalidad: borrador.servicio ? borrador.servicio.modalidad : '',
            titulo: tituloCertificadoDinamico({
                tipoFlujo: borrador.servicio?.tipoFlujo,
                tipoCertificadoClave: borrador.tipo?.clave,
                modalidad: borrador.servicio?.modalidad,
                fallback: borrador.tipo ? borrador.tipo.nombre : ''
            })
        },
        taller: {
            nombre: borrador.entidadCertificadoraNombre || '',
            direccion: esConformidad ? 'LIMA' : (borrador.lugarEmision || ''),
            telefono: borrador.telefonoCertificadora || '',
            representante_legal: '',
            numero_autorizacion: borrador.resolucionDirectoral || ''
        },
        empresa: {
            razon_social: cli.nombreRazonSocial || '',
            ruc: cli.nroDocumento || '',
            resolucion: borrador.resolucionDirectoral || '',
            direccion: borrador.domicilioFiscal || '',
            telefono: borrador.telefonoCertificadora || ''
        },
        inspeccion: {
            tipo_combustible: tipoCombustibleCertificado(borrador.tipo?.clave),
            observaciones: borrador.observaciones || ''
        },
        chip: {
            numero: borrador.chipSeleccion?.chip?.numeroChip || '',
            tipo: borrador.chipSeleccion?.chip?.productoCodigo || '',
            nombre: borrador.chipSeleccion?.chip?.productoNombre || ''
        },
        esquela: variablesEsquela(borrador, numeroCertificadoVisible),
        documento: {
            clase_preview: borrador.estado === 'EMITIDO' ? 'preview-hidden' : '',
            fecha_dia: fechaDocumento.dia,
            fecha_mes: fechaDocumento.mes,
            fecha_anio: fechaDocumento.anio
        },
        titular: {
            nombre: propietarioNombre,
            direccion: propietarioDireccion
        },
        vehiculo: {
            placa: valorOficial(veh.placa),
            clase: valorOficial(veh.clase),
            categoria: valorOficial(veh.categoria),
            modelo: valorOficial(veh.modelo),
            marca: valorOficial(veh.marca),
            serie_chasis: valorOficial(veh.serie || veh.vin),
            motor: valorOficial(veh.motor),
            color: valorOficial(veh.color),
            carroceria: valorOficial(veh.carroceria),
            combustible: valorOficial(veh.combustible),
            potencia: valorOficial(veh.potencia),
            asientos: valorOficial(veh.asientos),
            pasajeros: valorOficial(veh.pasajeros),
            cilindrada: valorOficial(veh.cilindrada),
            cilindros: valorOficial(veh.cilindros),
            longitud: valorOficial(veh.longitud),
            altura: valorOficial(veh.altura),
            ancho: valorOficial(veh.ancho),
            peso_bruto: valorOficial(veh.peso_bruto),
            peso_neto: valorOficial(veh.peso_seco || veh.peso_neto),
            carga_util: valorOficial(veh.carga_util),
            anio_fabricacion: valorOficial(veh.ano_fabricacion),
            anio_modelo: valorOficial(veh.ano_modelo || veh.ano_fabricacion),
            formula_rodante: valorOficial(veh.formula_rodante),
            ejes: valorOficial(veh.ejes),
            ruedas: valorOficial(veh.ruedas),
            version: valorOficial(veh.version),
            vin: valorOficial(veh.vin || veh.serie)
        },
        conformidad: {
            clase_modificacion: tipoConformidad === 'MODIFICACION' ? 'active' : '',
            clase_montaje: tipoConformidad === 'MONTAJE' ? 'active' : '',
            clase_fabricacion: tipoConformidad === 'FABRICACION' ? 'active' : '',
            marca_modificacion: conf.marca_modificacion ? 'X' : '',
            marca_montaje: conf.marca_montaje ? 'X' : '',
            marca_fabricacion: conf.marca_fabricacion ? 'X' : '',
            caracteristica_registrable: conf.caracteristica_registrable
                ? String(conf.caracteristica_registrable).toUpperCase()
                : '-',
            uso_original_vehiculo: conf.uso_original_vehiculo || '-'
        }
    }, borrador.formatoDatosSnapshot || {});
    // El número definitivo siempre proviene del certificado, nunca de un
    // snapshot de formato que pudiera contener un valor provisional antiguo.
    datos.certificado.numero = numeroCertificadoVisible;

    // Reglas de presentación para certificación de inspección de taller GNV / formatos dinámicos
    const esTaller = borrador.servicio?.tipoFlujo === 'TALLER_INSPECCION' || borrador.servicio_tipo_flujo === 'TALLER_INSPECCION';
    if (esTaller) {
        // Corrección 1: Fecha de expedición completa dinámica "DD del mes de [mes] del YYYY"
        datos.certificado.fecha_emision = fechaExpedicionTexto;
        if (!datos.documento) datos.documento = {};
        datos.documento.fecha_dia = fechaExpedicionTexto;

        // Corrección 2: Próxima inspección anual como DD/MM/AAAA sin alterar el valor guardado
        const proxRaw = datos.inspeccion?.fecha_proxima_inspeccion ?? datos['inspeccion.fecha_proxima_inspeccion'];
        if (proxRaw) {
            const proxFormateada = formatearFechaProximaInspeccionTaller(proxRaw);
            if (proxFormateada) {
                if (!datos.inspeccion) datos.inspeccion = {};
                datos.inspeccion.fecha_proxima_inspeccion = proxFormateada;
            }
        }

        // Corrección 4: Dos guiones ASCII '--' cuando no hay teléfono
        const telRaw = datos.taller?.telefono ?? datos['taller.telefono'];
        const telLimpio = String(telRaw || '').trim();
        const telVisual = telLimpio || '--';
        if (!datos.taller) datos.taller = {};
        datos.taller.telefono = telVisual;
    }

    // Un snapshot antiguo no puede reintroducir la dirección particular ni
    // los ceros de escala que PostgreSQL devuelve para NUMERIC. Esta
    // presentación se aplica sólo al modelo de Conformidad y no altera DB.
    if (esConformidad) {
        datos.taller.direccion = 'LIMA';
        datos.titular.direccion = 'LIMA';
        datos.vehiculo.altura = formatNumberWithoutTrailingZeros(datos.vehiculo.altura);
        datos.vehiculo.ancho = formatNumberWithoutTrailingZeros(datos.vehiculo.ancho);
        datos.vehiculo.longitud = formatNumberWithoutTrailingZeros(datos.vehiculo.longitud);
        datos.vehiculo.peso_bruto = formatNumberWithoutTrailingZeros(datos.vehiculo.peso_bruto);
        datos.vehiculo.peso_neto = formatNumberWithoutTrailingZeros(datos.vehiculo.peso_neto);
        datos.vehiculo.carga_util = formatNumberWithoutTrailingZeros(datos.vehiculo.carga_util);
        datos.vehiculo.cilindrada = formatNumberWithoutTrailingZeros(datos.vehiculo.cilindrada);
        datos.vehiculo.potencia = formatTechnicalNumberExpression(datos.vehiculo.potencia);
        datos.vehiculo.ejes = formatCountTwoDigits(datos.vehiculo.ejes);
        datos.vehiculo.ruedas = formatCountTwoDigits(datos.vehiculo.ruedas);
        datos.vehiculo.asientos = formatCountTwoDigits(datos.vehiculo.asientos);
        datos.vehiculo.pasajeros = formatCountTwoDigits(datos.vehiculo.pasajeros);
        datos.vehiculo.cilindros = formatCountTwoDigits(datos.vehiculo.cilindros);
    }

    // HTML usa objetos anidados. DOCX heredado puede usar la clave completa;
    // mantenemos ambos accesos sin duplicar información persistida.
    const aplanar = (objeto, prefijo = '') => Object.entries(objeto || {}).forEach(([clave, valor]) => {
        const ruta = prefijo ? `${prefijo}.${clave}` : clave;
        if (valor && typeof valor === 'object' && !Array.isArray(valor)) aplanar(valor, ruta);
        else datos[ruta] = valor;
    });
    aplanar(datos);
    return datos;
};


exports.obtenerOperacionesDisponibles = async (plantaKey) => {
    if (!plantaKey) throw new Error('plantaKey es requerido');
    
    const query = `
        SELECT 
            s.id,
            s.codigo,
            s.nombre,
            s.tipo_flujo,
            s.tipo_certificado_clave,
            s.modalidad AS formato,
            s.requiere_certificado AS genera_certificado,
            c.codigo AS categoria,
            t.precio
        FROM fg_servicio s
        JOIN fg_categoria_servicio c ON c.id = s.categoria_id
        JOIN fg_tarifa t ON t.servicio_id = s.id
        WHERE s.activo = TRUE 
          AND t.planta_key = $1
          AND t.activo = TRUE
        ORDER BY s.orden, s.nombre
    `;
    const res = await db.query(query, [plantaKey]);
    return res.rows;
};

exports.guardarTaller = async (id, payload, user) => {
    const queryVerificar = `
        SELECT c.id, c.planta_key, c.estado, c.formato_datos_snapshot
        FROM fg_certificado c
        WHERE c.id = $1
    `;
    const resVerificar = await db.query(queryVerificar, [id]);
    
    if (resVerificar.rows.length === 0) throw new Error('CERTIFICADO_NOT_FOUND');
    const cert = resVerificar.rows[0];
    
    await validarAccesoCertificado(user.username, user.perfil_id, cert.planta_key);
    
    if (cert.estado !== 'BORRADOR') throw new Error('CERTIFICADO_NO_EDITABLE');

    const updateQuery = `
        UPDATE fg_certificado 
        SET 
            formato_datos_snapshot = $1,
            fecha_modificacion = NOW(),
            usuario_modificacion = $2
        WHERE id = $3
    `;
    
    // Conserva los demás grupos de variables del formato y reemplaza únicamente
    // los datos editados en este paso.
    const snapshot = { ...(cert.formato_datos_snapshot || {}) };
    if (payload.valores && typeof payload.valores === 'object' && !Array.isArray(payload.valores)) {
        Object.entries(payload.valores).forEach(([clave, valor]) => {
            if (!CLAVE_VARIABLE_FORMATO.test(clave) || ['__proto__', 'prototype', 'constructor'].some((parte) => clave.split('.').includes(parte))) return;
            const valorPersistido = clave === 'taller.nombre'
                ? validarNombreTaller(valor, { permitirVacio: true })
                : (valor === '' || valor === undefined ? null : valor);
            asignarValorAnidado(snapshot, clave, valorPersistido);
        });
    } else {
        snapshot.taller = {
            nombre: payload.nombre === undefined ? (snapshot.taller?.nombre || null) : validarNombreTaller(payload.nombre, { permitirVacio: true }),
            direccion: payload.direccion || null,
            telefono: payload.telefono || null,
            ciudad: payload.ciudad || null,
            representante_legal: payload.representanteLegal || null,
            numero_autorizacion: payload.numeroAutorizacion || null
        };
        snapshot.inspeccion = {
            observaciones: payload.observaciones || null,
            fecha_proxima_inspeccion: payload.fechaProximaInspeccion || null
        };
    }

    await db.query(updateQuery, [
        snapshot,
        user.username,
        id
    ]);
};

exports.obtenerTaller = async (id, user) => {
    const query = `
        SELECT c.id, c.planta_key, c.formato_datos_snapshot
        FROM fg_certificado c
        WHERE c.id = $1
    `;
    const result = await db.query(query, [id]);
    if (result.rows.length === 0) throw new Error('CERTIFICADO_NOT_FOUND');
    
    const cert = result.rows[0];
    const tieneAcceso = await module.exports.verificarAccesoPlanta(user, cert.planta_key);
    if (!tieneAcceso) throw new Error('PLANTA_NO_AUTORIZADA');
    
    return cert.formato_datos_snapshot;
};

exports._private = Object.freeze({
    buildFormatoData,
    variablesEsquela,
    validarVariablesFormatoDinamico,
    usaFormatoDinamico,
    tipoCombustibleCertificado,
    tituloInspeccionTaller,
    formatearNumeroCertificado,
    resolverTallerGnvPorPlanta,
    combustiblesGnvSonEquivalentes,
    validarNombreTaller,
    normalizarNombreTaller,
    pesosGnvSonIguales,
    requiereExpedienteTecnicoGlp,
    camposRequeridosComponenteGlp,
    validarDatosTitularCompletos
});

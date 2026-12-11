const { nubefact } = require('../../../config/integrations.config');

const flag = (key) => String(process.env[key] || '').trim().toLowerCase() === 'true';
const modoDemoEstricto = () => flag('FAREGAS_NUBEFACT_DEMO_ONLY');
const claveCanonica = (clave) => /^[A-Z0-9_]+$/.test(String(clave || ''));
const valor = (clave) => String(process.env[clave] || '').trim();
const modoDemoCompartido = () => valor('FAREGAS_NUBEFACT_DEMO_COMPARTIDO').toLowerCase() === 'true';
const motivos = {
    NUBEFACT_DEMO_EMISION_DESHABILITADA: 'Sistemas debe autorizar la emisión en el perfil NubeFact DEMO.',
    NUBEFACT_DEMO_CONFIGURACION_INSEGURA: 'El perfil de pruebas requiere NubeFact DEMO, series V2 y envíos automáticos deshabilitados.',
    NUBEFACT_DEMO_BASE_NO_AISLADA: 'La emisión DEMO requiere la base aislada configurada para FAREGAS.',
    NUBEFACT_DEMO_CREDENCIALES_NO_AUTORIZADAS: 'Configure la ruta y el token exclusivos de la cuenta DEMO del emisor.',
    NUBEFACT_DEMO_CREDENCIAL_COMPARTIDA: 'La cuenta DEMO debe usar una ruta y un token independientes.',
    NUBEFACT_DEMO_DOCUMENTO_NO_AUTORIZADO: 'El documento, emisor o serie no pertenece a la prueba DEMO de la sede.',
    NUBEFACT_DEMO_SEDE_NO_AUTORIZADA: 'La sede no tiene un plan DEMO válido para el emisor y los rangos autorizados.',
    NUBEFACT_DEMO_COMPARTIDO_NO_AUTORIZABLE: 'La emisión real DEMO compartida requiere verificación previa del aislamiento.',
    NUBEFACT_RUTA_EMPRESA_INVALIDA: 'La ruta DEMO debe ser una dirección HTTPS de la API de NubeFact.'
};
const errorDemo = (code) => Object.assign(new Error(motivos[code]), { code, statusCode: 503 });

const obtenerCredenciales = (clave, entorno) => {
    if (modoDemoCompartido()) {
        const source = entorno === 'DEMO' && claveCanonica(clave) ? `NUBEFACT_${clave}_DEMO` : null;
        return Object.freeze({
            apiUrl: source ? valor(`${source}_API_URL`) : '',
            token: source ? valor(`${source}_TOKEN`) : '',
            rucEmisor: source ? valor(`${source}_RUC`) : '',
            source
        });
    }
    if (!modoDemoEstricto()) return nubefact.obtenerCredenciales(clave, entorno);
    const source = entorno === 'DEMO' && claveCanonica(clave) ? `FAREGAS_NUBEFACT_DEMO_${clave}` : null;
    return Object.freeze({
        apiUrl: source ? valor(`${source}_API_URL`) : '',
        token: source ? valor(`${source}_TOKEN`) : '',
        rucEmisor: source ? valor(`${source}_RUC`) : '',
        source
    });
};

const validarCredencialesDemo = (credentials) => {
    const prefix = 'FAREGAS_NUBEFACT_DEMO_';
    const clave = modoDemoCompartido()
        ? (String(credentials?.source || '').match(/^NUBEFACT_([A-Z0-9_]+)_DEMO$/)?.[1] || '')
        : (credentials?.source?.startsWith(prefix) ? credentials.source.slice(prefix.length) : '');
    const configuradas = obtenerCredenciales(clave, 'DEMO');
    if (!clave || !configuradas.token || credentials.token !== configuradas.token
        || credentials.apiUrl !== configuradas.apiUrl || credentials.rucEmisor !== configuradas.rucEmisor) {
        throw errorDemo('NUBEFACT_DEMO_CREDENCIALES_NO_AUTORIZADAS');
    }
    let url;
    try { url = new URL(credentials.apiUrl); } catch { throw errorDemo('NUBEFACT_RUTA_EMPRESA_INVALIDA'); }
    if (url.protocol !== 'https:' || url.host !== 'api.nubefact.com' || url.username || url.password
        || url.search || url.hash || !/^\/api\/v1\/[a-z0-9_-]+\/?$/i.test(url.pathname)) {
        throw errorDemo('NUBEFACT_RUTA_EMPRESA_INVALIDA');
    }
    const otras = [`NUBEFACT_${clave}_PRODUCCION`, `NUBEFACT_${clave}_PRODUCTION`,
        `NUBEFACT_${clave}`, 'NUBEFACT'];
    if (otras.some((prefijo) => valor(`${prefijo}_TOKEN`) === credentials.token
        || valor(`${prefijo}_API_URL`).replace(/\/$/, '') === credentials.apiUrl.replace(/\/$/, ''))) {
        throw errorDemo('NUBEFACT_DEMO_CREDENCIAL_COMPARTIDA');
    }
};

const empresasDemoAutorizadas = () => {
    const lista = (valor('FAREGAS_DEMO_EMPRESAS_AUTORIZADAS') || 'FAREGAS')
        .split(',')
        .map(item => item.trim().toUpperCase())
        .filter(Boolean);
    if (lista.length === 0 || lista.some(item => !claveCanonica(item))) {
        throw errorDemo('NUBEFACT_DEMO_CONFIGURACION_INSEGURA');
    }
    return lista;
};

const tienePlanSedesManual = () => Boolean(valor('FAREGAS_DEMO_SEDES_JSON'));

const validarConfiguracionDemo = () => {
    if (modoDemoCompartido()) {
        const detraccion = String(nubefact.detractionDecision || '').trim().toUpperCase();
        if (modoDemoEstricto()
            || nubefact.environment !== 'DEMO'
            || valor('APP_DATABASE_ENVIRONMENT').toUpperCase() !== 'DESARROLLO'
            || valor('DB_NAME') !== 'inspeccion'
            || nubefact.enviarSunat
            || nubefact.enviarCliente
            || nubefact.productionConfirmed
            || nubefact.simulationEnabled
            || !nubefact.correlativosV2Enabled
            || !['POR_OPERACION', 'APLICA', 'NO_APLICA'].includes(detraccion)
            || Boolean(valor('NUBEFACT_FAREGAS_DEMO_CREDENTIAL_ALIAS'))) {
            throw errorDemo('NUBEFACT_DEMO_CONFIGURACION_INSEGURA');
        }
        if (!nubefact.enabled || !flag('FAREGAS_NUBEFACT_DEMO_AUTORIZADO')) {
            throw errorDemo('NUBEFACT_DEMO_EMISION_DESHABILITADA');
        }
        return;
    }
    if (!modoDemoEstricto()) return;
    if (nubefact.environment !== 'DEMO' || nubefact.enviarSunat || nubefact.enviarCliente
        || nubefact.productionConfirmed || !nubefact.correlativosV2Enabled) {
        throw errorDemo('NUBEFACT_DEMO_CONFIGURACION_INSEGURA');
    }
    if (!nubefact.enabled || !flag('FAREGAS_NUBEFACT_DEMO_AUTORIZADO')) {
        throw errorDemo('NUBEFACT_DEMO_EMISION_DESHABILITADA');
    }
};

const emisionHabilitada = () => {
    try {
        validarConfiguracionDemo();
        return nubefact.enabled;
    } catch {
        return false;
    }
};

const protegerEmisionDemo = async (executor, entorno = nubefact.environment) => {
    if (modoDemoCompartido()) {
        validarConfiguracionDemo();
        if (entorno !== 'DEMO' || valor('APP_DATABASE_ENVIRONMENT').toUpperCase() !== 'DESARROLLO') {
            throw errorDemo('NUBEFACT_DEMO_CONFIGURACION_INSEGURA');
        }
        const { rows } = await executor.query('SELECT current_database() AS nombre, current_user AS rol');
        const nombreBase = rows[0]?.nombre;
        const rolActivo = rows[0]?.rol;
        const rolConfigurado = valor('DB_USER');
        if (nombreBase !== 'inspeccion'
            || (rolActivo && (rolActivo === 'postgres' || (rolConfigurado && rolActivo !== rolConfigurado)))) {
            throw errorDemo('NUBEFACT_DEMO_BASE_NO_AISLADA');
        }
        return;
    }
    if (!modoDemoEstricto()) return;
    validarConfiguracionDemo();
    const base = valor('FAREGAS_NUBEFACT_DEMO_DATABASE');
    if (entorno !== 'DEMO' || !/^faregas_demo(?:_[a-z0-9_]+)?$/.test(base)
        || valor('APP_DATABASE_ENVIRONMENT').toUpperCase() !== 'DEMO') {
        throw errorDemo('NUBEFACT_DEMO_BASE_NO_AISLADA');
    }
    const { rows } = await executor.query('SELECT pg_catalog.current_database() AS nombre');
    if (rows[0]?.nombre !== base) throw errorDemo('NUBEFACT_DEMO_BASE_NO_AISLADA');
};

const TIPOS_DEMO = ['FACTURA', 'BOLETA'];
const TIPOS_DEMO_OPCIONALES = ['NOTA_CREDITO_FACTURA', 'NOTA_CREDITO_BOLETA'];

const obtenerSedeDemo = (plantaKey) => {
    if (!tienePlanSedesManual()) return null;
    let plan;
    try { plan = JSON.parse(valor('FAREGAS_DEMO_SEDES_JSON')); } catch {
        throw errorDemo('NUBEFACT_DEMO_SEDE_NO_AUTORIZADA');
    }
    const clave = String(plantaKey || '');
    const sede = plan && Object.hasOwn(plan, clave) ? plan[clave] : null;
    const idValido = (id) => typeof id === 'string' && /^[1-9]\d*$/.test(id);
    const tiposPermitidos = new Set([...TIPOS_DEMO, ...TIPOS_DEMO_OPCIONALES]);
    const seriesEntries = sede?.series && typeof sede.series === 'object' ? Object.entries(sede.series) : [];
    const seriesIds = seriesEntries.map(([, id]) => id);
    if (!sede || typeof sede.empresa !== 'string' || !sede.empresa.trim()
        || typeof sede.ruc !== 'string' || !/^\d{11}$/.test(sede.ruc)
        || !claveCanonica(sede.credencial) || !sede.rangos || !sede.series
        || Object.keys(sede.rangos).length === 0
        || Object.entries(sede.rangos).some(([codigo, id]) => !['22', '41', '39'].includes(codigo) || !idValido(id))
        || TIPOS_DEMO.some(tipo => !idValido(sede.series[tipo]))
        || seriesEntries.some(([tipo, id]) => !tiposPermitidos.has(tipo) || !idValido(id))
        || new Set(seriesIds).size !== seriesIds.length) {
        throw errorDemo('NUBEFACT_DEMO_SEDE_NO_AUTORIZADA');
    }
    return sede;
};

const validarEmisorDemoCompartido = (filaPropietaria, alias = null) => {
    if (alias || filaPropietaria?.entorno !== 'DEMO') return false;
    if (tienePlanSedesManual()) {
        const sede = obtenerSedeDemo(filaPropietaria.planta_key);
        return filaPropietaria.empresa_key === sede.empresa
            && filaPropietaria.ruc_emisor === sede.ruc
            && filaPropietaria.credencial_clave === sede.credencial;
    }
    const autorizadas = empresasDemoAutorizadas();
    return Boolean(
        filaPropietaria.empresa_key
        && autorizadas.includes(String(filaPropietaria.empresa_key).trim().toUpperCase())
        && filaPropietaria.credencial_clave === filaPropietaria.empresa_key
        && /^\d{11}$/.test(String(filaPropietaria.ruc_emisor || ''))
    );
};

const verificarDocumentoCompartido = (facturacion, sede, configuracion, serie) => {
    const tipo = facturacion.tipo_comprobante;
    const entornoGuardado = String(facturacion.entorno_facturador || '').trim().toUpperCase();
    const tieneReserva = facturacion.serie_comprobante_id != null || facturacion.numero != null
        || Boolean(facturacion.serie || facturacion.nro_comprobante || facturacion.codigo_hash || facturacion.enlace_pdf)
        || facturacion.estado !== 'BORRADOR';
    if (!['FACTURA', 'BOLETA'].includes(tipo)
        || (entornoGuardado && entornoGuardado !== 'DEMO')
        || (tieneReserva && (entornoGuardado !== 'DEMO' || facturacion.aceptada_sunat === true))) {
        throw errorDemo('NUBEFACT_DEMO_DOCUMENTO_NO_AUTORIZADO');
    }
    if (!configuracion) return;
    const empresaEsperada = sede ? sede.empresa : configuracion.empresaKey;
    const rucEsperado = sede ? sede.ruc : configuracion.rucEmisor;
    const credencialEsperada = sede ? sede.credencial : configuracion.empresaKey;
    const serieIdEsperada = sede ? sede.series[tipo] : (serie?.id != null ? String(serie.id) : null);
    if (configuracion.environment !== 'DEMO'
        || (!sede && !empresasDemoAutorizadas().includes(String(empresaEsperada || '').trim().toUpperCase()))
        || configuracion.rucEmisor !== rucEsperado
        || configuracion.empresaKey !== empresaEsperada
        || configuracion.empresaPropietariaKey !== empresaEsperada
        || configuracion.credencialClave !== credencialEsperada
        || !serie
        || (serie.entornoEmision && serie.entornoEmision !== 'DEMO')
        || (serie.proveedorEmision && serie.proveedorEmision !== 'NUBEFACT')
        || !serieIdEsperada
        || String(serie.id) !== serieIdEsperada
        || (tieneReserva && (String(facturacion.serie_comprobante_id) !== String(serie.id)
            || facturacion.empresa_key !== empresaEsperada
            || facturacion.ruc_emisor !== rucEsperado
            || String(facturacion.planta_key || '') !== String(configuracion.plantaKey || '')
            || facturacion.serie !== serie.serie))) {
        throw errorDemo('NUBEFACT_DEMO_DOCUMENTO_NO_AUTORIZADO');
    }
};

const verificarDocumentoRelacionadoCompartido = (
    facturacion,
    sede,
    configuracion = null,
    { nota = null, serieBase = null, serieNota = null } = {}
) => {
    const tipo = facturacion?.tipo_comprobante;
    const entornoGuardado = String(facturacion?.entorno_facturador || '').trim().toUpperCase();
    const empresaEsperada = sede ? sede.empresa : (configuracion?.empresaKey || facturacion?.empresa_key);
    const rucEsperado = sede ? sede.ruc : (configuracion?.rucEmisor || facturacion?.ruc_emisor);
    const serieBaseEsperada = sede ? sede.series[tipo] : (serieBase?.id != null ? String(serieBase.id) : null);
    if (!facturacion || !TIPOS_DEMO.includes(tipo) || entornoGuardado !== 'DEMO'
        || (!sede && !empresasDemoAutorizadas().includes(String(empresaEsperada || '').trim().toUpperCase()))
        || facturacion.serie_comprobante_id == null
        || (serieBaseEsperada && String(facturacion.serie_comprobante_id) !== serieBaseEsperada)
        || (serieBase && (serieBase.entornoEmision !== 'DEMO' || serieBase.proveedorEmision !== 'NUBEFACT'))
        || facturacion.empresa_key !== empresaEsperada
        || facturacion.ruc_emisor !== rucEsperado) {
        throw errorDemo('NUBEFACT_DEMO_DOCUMENTO_NO_AUTORIZADO');
    }
    if (configuracion) {
        const credencialEsperada = sede ? sede.credencial : configuracion.empresaKey;
        if (configuracion.environment !== 'DEMO' || configuracion.rucEmisor !== rucEsperado
            || configuracion.empresaKey !== empresaEsperada || configuracion.empresaPropietariaKey !== empresaEsperada
            || configuracion.credencialClave !== credencialEsperada
            || (!sede && !serieBaseEsperada)
            || String(facturacion.planta_key || '') !== String(configuracion.plantaKey || '')) {
            throw errorDemo('NUBEFACT_DEMO_DOCUMENTO_NO_AUTORIZADO');
        }
    }
    if (nota) {
        const tipoNotaSerie = `NOTA_CREDITO_${tipo}`;
        const serieNotaEsperada = sede ? sede.series[tipoNotaSerie] : (serieNota?.id != null ? String(serieNota.id) : null);
        if (!serieNotaEsperada || nota.serie_comprobante_id == null
            || String(nota.serie_comprobante_id) !== serieNotaEsperada
            || (serieNota && (serieNota.entornoEmision !== 'DEMO' || serieNota.proveedorEmision !== 'NUBEFACT'))
            || nota.empresa_key !== empresaEsperada
            || nota.ruc_emisor !== rucEsperado) {
            throw errorDemo('NUBEFACT_DEMO_DOCUMENTO_NO_AUTORIZADO');
        }
    }
};

module.exports = {
    modoDemoEstricto, obtenerCredenciales, validarCredencialesDemo, validarConfiguracionDemo,
    protegerEmisionDemo, emisionHabilitada, modoDemoCompartido, obtenerSedeDemo,
    verificarDocumentoCompartido, verificarDocumentoRelacionadoCompartido,
    empresasDemoAutorizadas, tienePlanSedesManual, validarEmisorDemoCompartido
};

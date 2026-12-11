const db = require('../../../config/database');
const integrationsConfig = require('../../../config/integrations.config');
const { esRucValido } = require('./faregas-facturacion.rules');
const demo = require('./faregas-nubefact-demo.policy');

const errorConfiguracion = (code, message = code) => {
    const error = new Error(message);
    error.code = code;
    error.statusCode = 503;
    return error;
};

const esEntornoProduccion = (environment) => ['PRODUCCION', 'PRODUCTION'].includes(
    String(environment || '').trim().toUpperCase()
);

const esEntornoDemo = (environment) => String(environment || '').trim().toUpperCase() === 'DEMO';

// El alias es estrictamente DEMO: cualquier otro entorno devuelve null y obliga
// a usar la credencial de la propia empresa. La empresa propietaria de la fila
// nunca se reescribe; sólo cambia quién presta la credencial en DEMO.
const aliasDemoPara = (row) => {
    if (!esEntornoDemo(row?.entorno)) return null;
    const alias = integrationsConfig.nubefact.obtenerAliasDemoFacturadorPorEmpresa(row?.empresa_key);
    return alias || null;
};

const validarSeguridadProduccion = ({
    environment = integrationsConfig.nubefact.environment,
    productionConfirmed = integrationsConfig.nubefact.productionConfirmed,
    enviarSunat = integrationsConfig.nubefact.enviarSunat,
    detractionDecision = integrationsConfig.nubefact.detractionDecision,
    correlativosV2Enabled = integrationsConfig.nubefact.correlativosV2Enabled,
    cronReconciliationEnabled = integrationsConfig.nubefact.cronReconciliationEnabled
} = {}) => {
    const entorno = String(environment || '').trim().toUpperCase();
    if (!['DEMO', 'PRODUCCION', 'PRODUCTION'].includes(entorno)) {
        throw errorConfiguracion('NUBEFACT_ENTORNO_INVALIDO');
    }
    if (!esEntornoProduccion(environment)) return;
    if (!productionConfirmed) throw errorConfiguracion('NUBEFACT_PRODUCCION_NO_CONFIRMADA');
    if (!enviarSunat) throw errorConfiguracion('NUBEFACT_ENVIO_SUNAT_DESHABILITADO');
    if (!correlativosV2Enabled) throw errorConfiguracion('NUBEFACT_CORRELATIVOS_V2_DESHABILITADOS');
    if (!cronReconciliationEnabled) {
        throw errorConfiguracion('NUBEFACT_RECONCILIACION_DESHABILITADA');
    }

    const decision = String(detractionDecision || '').trim().toUpperCase();
    if (decision === 'PENDIENTE') {
        throw errorConfiguracion('NUBEFACT_DETRACCION_PENDIENTE_CONFIRMACION');
    }
    if (!['APLICA', 'NO_APLICA'].includes(decision)) {
        throw errorConfiguracion('NUBEFACT_DETRACCION_DECISION_INVALIDA');
    }
};

const contextoPublico = (row, credentials = null) => ({
    enabled: demo.emisionHabilitada(),
    simulationEnabled: !demo.modoDemoEstricto() && !demo.modoDemoCompartido() && integrationsConfig.nubefact.simulationEnabled,
    configured: Boolean(credentials?.apiUrl && credentials?.token
        && esRucValido(credentials?.rucEmisor)
        && esRucValido(row?.ruc_emisor)
        && credentials?.rucEmisor === String(row?.ruc_emisor || '')),
    provider: 'NUBEFACT',
    environment: row?.entorno || integrationsConfig.nubefact.environment,
    productionConfirmed: integrationsConfig.nubefact.productionConfirmed,
    enviarSunat: integrationsConfig.nubefact.enviarSunat,
    detractionDecision: integrationsConfig.nubefact.detractionDecision,
    correlativosV2Enabled: integrationsConfig.nubefact.correlativosV2Enabled,
    cronReconciliationEnabled: integrationsConfig.nubefact.cronReconciliationEnabled,
    notasCronReconciliationEnabled: integrationsConfig.nubefact.notasCronReconciliationEnabled,
    empresaKey: row?.empresa_key || null,
    rucEmisor: row?.ruc_emisor || null
});

const obtenerFilaConfiguracion = async (plantaKey, executor = db) => {
    const result = await executor.query(`
        SELECT p.key AS planta_key,
               e.key AS empresa_key,
               e.ruc AS ruc_emisor,
               e.nombre AS razon_social_emisor,
               e.direccion AS direccion_emisor,
               e.cuenta_banco_nacion,
               f.entorno,
               f.credencial_clave
        FROM fg_planta p
        JOIN fg_empresa e ON e.key = p.empresa_key
        LEFT JOIN fg_empresa_facturador f
          ON f.empresa_key = e.key
         AND f.proveedor = 'NUBEFACT'
         AND f.entorno = $2
         AND f.activo = TRUE
        WHERE p.key = $1
          AND p.activo = TRUE
          AND e.activo = TRUE
        LIMIT 1
    `, [plantaKey, integrationsConfig.nubefact.environment]);
    if (result.rowCount === 0) throw errorConfiguracion('EMPRESA_EMISORA_NO_CONFIGURADA');
    return result.rows[0];
};

const obtenerFilaAliasDemo = async (credencialClave, executor = db) => {
    const result = await executor.query(`
        SELECT e.key AS empresa_key,
               e.ruc AS ruc_emisor,
               e.nombre AS razon_social_emisor,
               e.direccion AS direccion_emisor,
               e.cuenta_banco_nacion,
               f.entorno,
               f.credencial_clave
        FROM fg_empresa e
        JOIN fg_empresa_facturador f
          ON f.empresa_key = e.key
         AND f.proveedor = 'NUBEFACT'
         AND f.entorno = 'DEMO'
         AND f.credencial_clave = $1
         AND f.activo = TRUE
        WHERE e.key = $1
          AND e.activo = TRUE
        LIMIT 1
    `, [credencialClave]);
    return result.rowCount === 0 ? null : result.rows[0];
};

const resolverFilaEmisora = async (filaPropietaria, executor = db) => {
    const alias = aliasDemoPara(filaPropietaria);
    if (demo.modoDemoCompartido()) {
        if (!demo.validarEmisorDemoCompartido(filaPropietaria, alias)) {
            throw errorConfiguracion('NUBEFACT_EMISOR_DEMO_NO_AUTORIZADO');
        }
    }
    if (!alias) return { filaEmisora: filaPropietaria, empresaPropietariaKey: filaPropietaria.empresa_key };
    const filaAlias = await obtenerFilaAliasDemo(alias, executor);
    if (!filaAlias) throw errorConfiguracion('NUBEFACT_ALIAS_DEMO_NO_CONFIGURADO');
    return { filaEmisora: filaAlias, empresaPropietariaKey: filaPropietaria.empresa_key };
};

exports.obtenerEstadoParaPlanta = async (plantaKey, executor = db) => {
    try {
        const row = await obtenerFilaConfiguracion(plantaKey, executor);
        if (!integrationsConfig.nubefact.enabled) {
            return { ...contextoPublico(row), empresaPropietariaKey: row.empresa_key };
        }
        const { filaEmisora, empresaPropietariaKey } = await resolverFilaEmisora(row, executor);
        const credentials = filaEmisora.credencial_clave
            ? demo.obtenerCredenciales(filaEmisora.credencial_clave, filaEmisora.entorno)
            : null;
        return { ...contextoPublico(filaEmisora, credentials), empresaPropietariaKey };
    } catch (error) {
        if (error.code === '42P01') {
            return { ...contextoPublico(null, null), reason: 'MIGRATION_PENDING' };
        }
        throw error;
    }
};

exports.resolverParaPlanta = async (plantaKey, executor = db) => {
    await demo.protegerEmisionDemo(executor);
    if (!integrationsConfig.nubefact.enabled) {
        throw errorConfiguracion('NUBEFACT_DESHABILITADO');
    }
    validarSeguridadProduccion();
    let row;
    try {
        row = await obtenerFilaConfiguracion(plantaKey, executor);
    } catch (error) {
        if (error.code === '42P01') throw errorConfiguracion('NUBEFACT_CONFIGURACION_PENDIENTE');
        throw error;
    }
    const { filaEmisora, empresaPropietariaKey } = await resolverFilaEmisora(row, executor);
    if (!filaEmisora.credencial_clave) throw errorConfiguracion('EMPRESA_EMISORA_NO_CONFIGURADA');
    if (!esRucValido(filaEmisora.ruc_emisor)) {
        throw errorConfiguracion('EMPRESA_EMISORA_RUC_INVALIDO');
    }

    const credentials = demo.obtenerCredenciales(filaEmisora.credencial_clave, filaEmisora.entorno);
    if (!credentials.apiUrl || !credentials.token) {
        throw errorConfiguracion('NUBEFACT_CREDENCIALES_EMPRESA_FALTANTES');
    }
    if (!esRucValido(credentials.rucEmisor)) {
        throw errorConfiguracion('NUBEFACT_CREDENCIALES_RUC_FALTANTE');
    }
    if (credentials.rucEmisor !== String(filaEmisora.ruc_emisor)) {
        throw errorConfiguracion('NUBEFACT_CREDENCIALES_RUC_NO_COINCIDE');
    }
    if (!/^https:\/\//i.test(credentials.apiUrl)) {
        throw errorConfiguracion('NUBEFACT_RUTA_EMPRESA_INVALIDA');
    }
    if (demo.modoDemoEstricto() || demo.modoDemoCompartido()) demo.validarCredencialesDemo(credentials);

    return {
        ...contextoPublico(filaEmisora, credentials),
        plantaKey: row.planta_key,
        empresaPropietariaKey,
        razonSocialEmisor: filaEmisora.razon_social_emisor,
        direccionEmisor: filaEmisora.direccion_emisor,
        cuentaBancoNacion: filaEmisora.cuenta_banco_nacion,
        credencialClave: filaEmisora.credencial_clave,
        credentials
    };
};

exports._private = {
    obtenerFilaConfiguracion,
    obtenerFilaAliasDemo,
    resolverFilaEmisora,
    aliasDemoPara,
    contextoPublico,
    errorConfiguracion,
    esEntornoProduccion,
    validarSeguridadProduccion
};

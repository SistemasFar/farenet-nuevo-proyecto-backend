/**
 * Configuración centralizada e inmutable de integraciones externas (Nubefact, MTC)
 */

const getBooleanEnv = (key, defaultValue = false) => {
  const val = process.env[key];
  if (val === undefined || val === null) return defaultValue;
  return val.toString().trim().toLowerCase() === 'true';
};

const getIntegerEnv = (key, defaultValue) => {
  const val = process.env[key];
  if (val === undefined || val === null) return defaultValue;
  const parsed = parseInt(val, 10);
  return isNaN(parsed) ? defaultValue : parsed;
};

const normalizarClaveCredencial = (value) => String(value || '')
  .trim()
  .toUpperCase()
  .replace(/[^A-Z0-9_]/g, '_')
  .replace(/_+/g, '_')
  .replace(/^_|_$/g, '');

const normalizarEntornoNubefact = (value = 'DEMO') => {
  const entorno = String(value || '').trim().toUpperCase();
  if (entorno === 'PRODUCTION') return 'PRODUCCION';
  return entorno || 'DEMO';
};

// El alias sólo identifica una cuenta DEMO explícitamente autorizada.  No es
// un fallback de credenciales y jamás se consulta para PRODUCCION.
//
// Se resuelve POR EMPRESA para que la empresa propietaria de una sede no tenga
// que ser la titular de la credencial: la serie y `fg_planta.empresa_key`
// siguen perteneciendo a la empresa real, sólo la credencial DEMO se presta.
// El nombre de la variable se deriva de la propia clave de empresa, de modo que
// `NUBEFACT_<EMPRESA>_DEMO_CREDENTIAL_ALIAS` es imposible de aplicar fuera de DEMO.
const obtenerAliasDemoFacturadorPorEmpresa = (empresaKey) => {
  const empresa = normalizarClaveCredencial(empresaKey);
  if (!empresa) return '';
  // Se conserva la variable histórica de FAREGAS para no romper instalaciones
  // que ya la tenían configurada antes de existir la resolución por empresa.
  const porEmpresa = normalizarClaveCredencial(
    process.env[`NUBEFACT_${empresa}_DEMO_CREDENTIAL_ALIAS`]
  );
  if (porEmpresa) return porEmpresa;
  if (empresa === 'FAREGAS') {
    return normalizarClaveCredencial(process.env.NUBEFACT_FAREGAS_DEMO_CREDENTIAL_ALIAS);
  }
  return '';
};

// Alias de FAREGAS, conservado para los llamadores existentes.
const obtenerAliasDemoFacturador = () => obtenerAliasDemoFacturadorPorEmpresa('FAREGAS');

const obtenerCredencialesNubefact = (credencialClave, environment = 'DEMO') => {
  const clave = normalizarClaveCredencial(credencialClave);
  const entorno = normalizarEntornoNubefact(environment);
  const prefijo = clave ? `NUBEFACT_${clave}_${entorno}` : '';
  const apiUrl = prefijo ? String(process.env[`${prefijo}_API_URL`] || '').trim() : '';
  const token = prefijo ? String(process.env[`${prefijo}_TOKEN`] || '').trim() : '';
  const rucEmisor = prefijo ? String(process.env[`${prefijo}_RUC`] || '').trim() : '';

  if (apiUrl && token) return Object.freeze({ apiUrl, token, rucEmisor, source: prefijo });

  // Compatibilidad limitada para instalaciones DEMO anteriores. En producción
  // las credenciales siempre deben estar separadas por ambiente.
  const permitirClaveLegacy = entorno === 'DEMO'
    && getBooleanEnv('NUBEFACT_ALLOW_LEGACY_CREDENTIAL_KEYS', false);
  const prefijoLegacy = clave ? `NUBEFACT_${clave}` : '';
  const legacyApiUrl = permitirClaveLegacy
    ? String(process.env[`${prefijoLegacy}_API_URL`] || '').trim()
    : '';
  const legacyToken = permitirClaveLegacy
    ? String(process.env[`${prefijoLegacy}_TOKEN`] || '').trim()
    : '';
  const legacyRuc = permitirClaveLegacy
    ? String(process.env[`${prefijoLegacy}_RUC`] || '').trim()
    : '';
  if (legacyApiUrl && legacyToken) {
    return Object.freeze({ apiUrl: legacyApiUrl, token: legacyToken, rucEmisor: legacyRuc, source: prefijoLegacy });
  }

  const permitirGlobal = getBooleanEnv('NUBEFACT_ALLOW_GLOBAL_FALLBACK', false);
  if (permitirGlobal && process.env.NUBEFACT_API_URL && process.env.NUBEFACT_TOKEN) {
    return Object.freeze({
      apiUrl: process.env.NUBEFACT_API_URL,
      token: process.env.NUBEFACT_TOKEN,
      source: 'NUBEFACT_GLOBAL_FALLBACK'
    });
  }

  return Object.freeze({ apiUrl: '', token: '', rucEmisor: '', source: prefijo || null });
};

const nubefactEnabled = getBooleanEnv('NUBEFACT_ENABLED', false);
const nubefactSimulationEnabled = !nubefactEnabled
  && process.env.NODE_ENV !== 'production'
  && getBooleanEnv('NUBEFACT_SIMULATION_ENABLED', false);
const nubefactEnvironment = normalizarEntornoNubefact(process.env.NUBEFACT_ENVIRONMENT || 'DEMO');
const nubefactDetractionDecision = String(
  process.env.NUBEFACT_DETRACCION_DECISION || 'PENDIENTE'
).trim().toUpperCase();

// Se congelan los objetos exportados para mantenerlos inmutables
const baseAislada = String(process.env.FAREGAS_CONTINGENCIA_DB_NAME || '').trim();
const ambienteBd = String(process.env.APP_DATABASE_ENVIRONMENT || '').trim().toUpperCase();
const flagContingencia = getBooleanEnv('FAREGAS_CONTINGENCIA_ENABLED', false);
const permitirInspeccion = getBooleanEnv('FAREGAS_CONTINGENCIA_PERMITIR_INSPECCION', false);
const lista = (valor) => Object.freeze(String(valor || '').split(',').map(item => item.trim()).filter(Boolean));
const correoUrl = String(process.env.FAREGAS_CONTINGENCIA_CORREO_URL || '').trim();
const config = Object.freeze({
  contingencia: Object.freeze({
    habilitada: flagContingencia && process.env.NODE_ENV !== 'production'
      && ['DESARROLLO', 'DEMO'].includes(ambienteBd) && nubefactEnvironment === 'DEMO' && nubefactEnabled
      && !getBooleanEnv('NUBEFACT_ENVIAR_CLIENTE', false)
      && Boolean(baseAislada) && baseAislada === String(process.env.DB_NAME || '').trim()
      && (permitirInspeccion ? !/^(farenet_bkp|postgres)$/i.test(baseAislada) : !/^(inspeccion|farenet_bkp|postgres|farenet)$/i.test(baseAislada)),
    baseAislada,
    cronHabilitado: getBooleanEnv('FAREGAS_CONTINGENCIA_CRON_AUTO', false),
    tiposDemo: lista(process.env.FAREGAS_CONTINGENCIA_TIPOS_DEMO?.toUpperCase()),
    operadoresDemo: lista(process.env.FAREGAS_CONTINGENCIA_OPERADORES_DEMO),
    correoUrl: /^https:\/\//i.test(correoUrl) ? correoUrl : '',
    correoToken: process.env.FAREGAS_CONTINGENCIA_CORREO_TOKEN || '',
    correoIdempotente: getBooleanEnv('FAREGAS_CONTINGENCIA_CORREO_IDEMPOTENTE', false),
    correoDestinoDemo: process.env.FAREGAS_CONTINGENCIA_CORREO_DESTINO_DEMO || '',
    correoAdjuntarXml: getBooleanEnv('FAREGAS_CONTINGENCIA_CORREO_XML', false)
  }),
  cron: Object.freeze({
    enabled: getBooleanEnv('FAREGAS_CRON_ENABLED', false)
  }),
  smtp: Object.freeze({
    host: String(process.env.SMTP_HOST || process.env.FAREGAS_SMTP_HOST || '').trim(),
    port: getIntegerEnv('SMTP_PORT', getIntegerEnv('FAREGAS_SMTP_PORT', 587)),
    user: String(process.env.SMTP_USER || process.env.FAREGAS_SMTP_USER || '').trim(),
    pass: String(process.env.SMTP_PASS || process.env.FAREGAS_SMTP_PASS || '').trim(),
    from: String(process.env.SMTP_FROM || process.env.FAREGAS_SMTP_FROM || '').trim(),
    secure: getBooleanEnv('SMTP_SECURE', false) || getBooleanEnv('FAREGAS_SMTP_SECURE', false),
  }),
  nubefact: Object.freeze({
    enabled: nubefactEnabled,
    simulationEnabled: nubefactSimulationEnabled,
    environment: nubefactEnvironment,
    productionConfirmed: getBooleanEnv('NUBEFACT_PRODUCTION_CONFIRMED', false),
    detractionDecision: nubefactDetractionDecision,
    allowGlobalFallback: getBooleanEnv('NUBEFACT_ALLOW_GLOBAL_FALLBACK', false),
    timeoutMs: getIntegerEnv('NUBEFACT_TIMEOUT_MS', 10000),
    retryLockMs: getIntegerEnv('NUBEFACT_RETRY_LOCK_MS', 120000),
    maxAttempts: getIntegerEnv('NUBEFACT_MAX_ATTEMPTS', 5),
    enviarSunat: getBooleanEnv('NUBEFACT_ENVIAR_SUNAT', false),
    enviarCliente: getBooleanEnv('NUBEFACT_ENVIAR_CLIENTE', false),
    correlativosV2Enabled: getBooleanEnv('NUBEFACT_CORRELATIVOS_V2_ENABLED', false),
    cronReconciliationEnabled: getBooleanEnv('NUBEFACT_RECONCILIATION_ENABLED', false),
    notasCronReconciliationEnabled: getBooleanEnv('NUBEFACT_NOTAS_RECONCILIATION_ENABLED', false),
    notasAutoEmissionEnabled: getBooleanEnv('NUBEFACT_NOTAS_AUTO_EMISSION_ENABLED', false),
    notasWorkerLeaseMs: getIntegerEnv('NUBEFACT_NOTAS_WORKER_LEASE_MS', 120000),
    notasWorkerBatchSize: getIntegerEnv('NUBEFACT_NOTAS_WORKER_BATCH_SIZE', 10),
    reconciliationRetryMs: getIntegerEnv('NUBEFACT_RECONCILIATION_RETRY_MS', 900000),
    obtenerAliasDemoFacturador,
    obtenerAliasDemoFacturadorPorEmpresa,
    obtenerCredenciales: obtenerCredencialesNubefact
  })
});

module.exports = config;

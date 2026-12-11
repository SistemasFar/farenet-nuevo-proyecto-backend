const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');

let loaded = false;

// Solo banderas de control no secretas del perfil NubeFact DEMO compartido.
// Nunca sobrescribe credenciales, tokens, rutas API, conexión PostgreSQL, HOST ni PORT.
const CLAVES_NUBEFACT_DEMO_SELECTIVO = Object.freeze([
    'FAREGAS_NUBEFACT_DEMO_ONLY',
    'FAREGAS_NUBEFACT_DEMO_COMPARTIDO',
    'FAREGAS_NUBEFACT_DEMO_AUTORIZADO',
    'FAREGAS_DEMO_EMPRESAS_AUTORIZADAS',
    'FAREGAS_DEMO_SEDES_JSON',
    'NUBEFACT_ENABLED',
    'NUBEFACT_ENVIRONMENT',
    'NUBEFACT_CORRELATIVOS_V2_ENABLED',
    'NUBEFACT_DETRACCION_DECISION',
    'NUBEFACT_ENVIAR_SUNAT',
    'NUBEFACT_ENVIAR_CLIENTE',
    'NUBEFACT_PRODUCTION_CONFIRMED',
    'NUBEFACT_SIMULATION_ENABLED',
    'NUBEFACT_ALLOW_GLOBAL_FALLBACK',
    'NUBEFACT_ALLOW_LEGACY_CREDENTIAL_KEYS',
    'NUBEFACT_FAREGAS_DEMO_CREDENTIAL_ALIAS'
]);

function aplicarSobreescrituraSelectivaDemoCompartido(parsed) {
    if (!parsed || typeof parsed !== 'object') return;
    const esDemoCompartido = String(parsed.FAREGAS_NUBEFACT_DEMO_COMPARTIDO || '').trim().toLowerCase() === 'true';
    const esEntornoDemo = String(parsed.NUBEFACT_ENVIRONMENT || '').trim().toUpperCase() === 'DEMO';
    if (!esDemoCompartido || !esEntornoDemo) return;

    for (const clave of CLAVES_NUBEFACT_DEMO_SELECTIVO) {
        if (Object.prototype.hasOwnProperty.call(parsed, clave)) {
            process.env[clave] = String(parsed[clave] ?? '').trim();
        }
    }
}

function loadEnv(force = false) {
    if (loaded && !force) return;

    if (process.env.NODE_ENV === 'test' && !force) {
        loaded = true;
        return;
    }

    const envFile = process.env.APP_ENV_FILE;
    const targetFile = envFile ? envFile : '.env';
    const envPath = path.resolve(__dirname, '..', targetFile);

    if (envFile && !fs.existsSync(envPath)) {
        throw new Error(`Configuracion abortada: El archivo de entorno solicitado '${envFile}' no existe en la ruta '${envPath}'.`);
    }

    if (fs.existsSync(envPath)) {
        const result = dotenv.config({ path: envPath });
        if (envFile && result && result.parsed) {
            aplicarSobreescrituraSelectivaDemoCompartido(result.parsed);
        }
    }

    loaded = true;
}

// Auto-carga inicial
loadEnv();

module.exports = {
    loadEnv,
    _private: {
        CLAVES_NUBEFACT_DEMO_SELECTIVO,
        aplicarSobreescrituraSelectivaDemoCompartido
    }
};

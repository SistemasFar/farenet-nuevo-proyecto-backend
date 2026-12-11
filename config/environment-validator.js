function normalizeBoolean(val) {
    if (typeof val === 'string') return val.trim().toLowerCase() === 'true';
    return Boolean(val);
}

function exigirConexionDemo() {
    for (const clave of ['DB_USER', 'DB_HOST', 'DB_NAME', 'DB_PASSWORD', 'DB_PORT', 'PORT']) {
        if (!process.env[clave]?.trim()) {
            throw new Error(`FAIL-CLOSED: Variable de entorno obligatoria '${clave}' ausente en el ambiente DEMO.`);
        }
    }
}

function validateEnvironment() {
    const dbEnv = (process.env.APP_DATABASE_ENVIRONMENT || '').trim().toUpperCase();
    const nfEnv = (process.env.NUBEFACT_ENVIRONMENT || '').trim().toUpperCase();
    const faregasDemo = (process.env.FAREGAS_NUBEFACT_DEMO_ONLY || '').toLowerCase() === 'true';
    const faregasDemoCompartido = normalizeBoolean(process.env.FAREGAS_NUBEFACT_DEMO_COMPARTIDO);

    if (faregasDemoCompartido) {
        if (faregasDemo || process.env.DB_NAME !== 'inspeccion' || dbEnv !== 'DESARROLLO' || nfEnv !== 'DEMO') {
            throw new Error('FAIL-CLOSED: El perfil FAREGAS DEMO compartido exige inspeccion, DESARROLLO/DEMO y un perfil separado del modo estricto.');
        }
        for (const clave of [
            'NUBEFACT_ENVIAR_SUNAT', 'NUBEFACT_ENVIAR_CLIENTE', 'NUBEFACT_PRODUCTION_CONFIRMED',
            'NUBEFACT_ALLOW_GLOBAL_FALLBACK', 'NUBEFACT_ALLOW_LEGACY_CREDENTIAL_KEYS', 'NUBEFACT_SIMULATION_ENABLED'
        ]) {
            if (normalizeBoolean(process.env[clave])) {
                throw new Error(`FAIL-CLOSED: ${clave} debe permanecer desactivada en DEMO compartido.`);
            }
        }
        if ((process.env.NUBEFACT_FAREGAS_DEMO_CREDENTIAL_ALIAS || '').trim()) {
            throw new Error('FAIL-CLOSED: NUBEFACT_FAREGAS_DEMO_CREDENTIAL_ALIAS no está permitido en DEMO compartido.');
        }
        if (normalizeBoolean(process.env.NUBEFACT_ENABLED)) {
            if (!normalizeBoolean(process.env.FAREGAS_NUBEFACT_DEMO_AUTORIZADO)) {
                throw new Error('FAIL-CLOSED: NUBEFACT_DEMO_COMPARTIDO_NO_AUTORIZADO: active FAREGAS_NUBEFACT_DEMO_AUTORIZADO=true solo tras completar series V2 DEMO y validaciones.');
            }
            if (!normalizeBoolean(process.env.NUBEFACT_CORRELATIVOS_V2_ENABLED)) {
                throw new Error('FAIL-CLOSED: NUBEFACT_CORRELATIVOS_V2_ENABLED debe ser true para emitir en DEMO compartido.');
            }
            const detraccion = (process.env.NUBEFACT_DETRACCION_DECISION || '').trim().toUpperCase();
            if (!['POR_OPERACION', 'APLICA', 'NO_APLICA'].includes(detraccion)) {
                throw new Error('FAIL-CLOSED: NUBEFACT_DETRACCION_DECISION debe definirse en POR_OPERACION, APLICA o NO_APLICA antes de habilitar DEMO compartido.');
            }
            const planRaw = (process.env.FAREGAS_DEMO_SEDES_JSON || '').trim();
            if (planRaw) {
                let planSedes;
                try {
                    planSedes = JSON.parse(planRaw);
                } catch {
                    planSedes = null;
                }
                if (!planSedes || typeof planSedes !== 'object' || Array.isArray(planSedes) || Object.keys(planSedes).length === 0) {
                    throw new Error('FAIL-CLOSED: FAREGAS_DEMO_SEDES_JSON contiene un plan inválido.');
                }
            } else {
                const empresasRaw = (process.env.FAREGAS_DEMO_EMPRESAS_AUTORIZADAS || 'FAREGAS').trim();
                const empresas = empresasRaw.split(',').map(e => e.trim().toUpperCase()).filter(Boolean);
                if (empresas.length === 0 || empresas.some(e => !/^[A-Z0-9_]+$/.test(e))) {
                    throw new Error('FAIL-CLOSED: FAREGAS_DEMO_EMPRESAS_AUTORIZADAS debe listar al menos una empresa emisora válida.');
                }
            }
        }
        exigirConexionDemo();
        return;
    }

    if (faregasDemo && (dbEnv !== 'DEMO' || nfEnv !== 'DEMO')) {
        throw new Error('FAIL-CLOSED: FAREGAS DEMO exige APP_DATABASE_ENVIRONMENT=DEMO y NUBEFACT_ENVIRONMENT=DEMO.');
    }

    if (dbEnv === 'DEMO') {
        if (!nfEnv) {
            throw new Error(`FAIL-CLOSED: APP_DATABASE_ENVIRONMENT es DEMO pero NUBEFACT_ENVIRONMENT está vacío.`);
        }
        const dbName = (process.env.DB_NAME || '').trim();
        if (dbName === 'inspeccion') {
            throw new Error(`FAIL-CLOSED: APP_DATABASE_ENVIRONMENT es DEMO pero DB_NAME apunta a la base de producción (inspeccion).`);
        }
        if (faregasDemo) {
            const demoDb = (process.env.FAREGAS_NUBEFACT_DEMO_DATABASE || '').trim();
            if (!/^faregas_demo(?:_[a-z0-9_]+)?$/.test(demoDb) || process.env.DB_NAME !== demoDb) {
                throw new Error('FAIL-CLOSED: DB_NAME debe coincidir con FAREGAS_NUBEFACT_DEMO_DATABASE y usar una base faregas_demo o faregas_demo_*.');
            }
        } else if (dbName !== 'farenet_demo') {
            throw new Error(`FAIL-CLOSED: APP_DATABASE_ENVIRONMENT es DEMO pero DB_NAME no es 'farenet_demo' (actual: '${dbName}').`);
        }
    }

    if (nfEnv === 'DEMO' && !dbEnv) {
        throw new Error(`FAIL-CLOSED: NUBEFACT_ENVIRONMENT es DEMO pero APP_DATABASE_ENVIRONMENT está vacío.`);
    }

    if (dbEnv && nfEnv) {
        if (dbEnv === 'DESARROLLO' && nfEnv === 'DEMO') {
            // PERMITIDO
        } else if (dbEnv === 'DEMO' && nfEnv === 'DEMO') {
            // PERMITIDO
        } else if (dbEnv === 'PRODUCCION' && nfEnv === 'PRODUCCION') {
            // PERMITIDO
        } else {
            throw new Error(`FAIL-CLOSED: Combinación de ambientes no permitida. BD='${dbEnv}', NubeFact='${nfEnv}'.`);
        }
    }

    const nfEnabled = normalizeBoolean(process.env.NUBEFACT_ENABLED);
    if (nfEnabled && !dbEnv) {
        throw new Error(`FAIL-CLOSED: NUBEFACT_ENABLED=true pero falta APP_DATABASE_ENVIRONMENT.`);
    }

    if (dbEnv === 'DEMO' || nfEnv === 'DEMO') {
        if (normalizeBoolean(process.env.NUBEFACT_ALLOW_GLOBAL_FALLBACK)) {
            throw new Error('FAIL-CLOSED: No se permite NUBEFACT_ALLOW_GLOBAL_FALLBACK=true en DEMO.');
        }
        if (normalizeBoolean(process.env.NUBEFACT_ALLOW_LEGACY_CREDENTIAL_KEYS)) {
            throw new Error('FAIL-CLOSED: No se permite NUBEFACT_ALLOW_LEGACY_CREDENTIAL_KEYS=true en DEMO.');
        }
        if (normalizeBoolean(process.env.NUBEFACT_SIMULATION_ENABLED)) {
            throw new Error('FAIL-CLOSED: No se permite simular NubeFact (NUBEFACT_SIMULATION_ENABLED=true) en el ambiente DEMO real.');
        }
        if (faregasDemo) {
            for (const v of ['NUBEFACT_ENVIAR_SUNAT', 'NUBEFACT_ENVIAR_CLIENTE', 'NUBEFACT_PRODUCTION_CONFIRMED']) {
                if (normalizeBoolean(process.env[v])) {
                    throw new Error(`FAIL-CLOSED: ${v} debe permanecer desactivada en FAREGAS DEMO.`);
                }
            }
        } else {
            if (!nfEnabled) {
                throw new Error('FAIL-CLOSED: NUBEFACT_ENABLED debe ser true en DEMO.');
            }
            if (!normalizeBoolean(process.env.NUBEFACT_ENVIAR_SUNAT)) {
                throw new Error('FAIL-CLOSED: NUBEFACT_ENVIAR_SUNAT debe ser true en DEMO.');
            }
        }

        exigirConexionDemo();
    }
}

module.exports = { validateEnvironment };

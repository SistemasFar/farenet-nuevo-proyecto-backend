'use strict';

const Module = require('node:module');
const path = require('node:path');

const RUC_AUTORIZADO_DEMO = '20521536463';
const VENTANA_LIBRE_CONSECUTIVA = 5;
const LIMITE_BUSQUEDA = 1048576;

const SERIES_DEMO_REALES = Object.freeze([
    { tipo: 'FACTURA', tipoApi: 1, serie: 'FFF1' },
    { tipo: 'BOLETA', tipoApi: 2, serie: 'BBB1' },
    { tipo: 'NOTA_CREDITO_FACTURA', tipoApi: 3, serie: 'FFF1' },
    { tipo: 'NOTA_CREDITO_BOLETA', tipoApi: 3, serie: 'BBB1' }
]);

const crearError = (code, message) => Object.assign(new Error(message || code), { code });

const crearHttpClientSoloConsulta = (httpBase) => ({
    post(url, data, config) {
        if (!data || data.operacion !== 'consultar_comprobante') {
            throw crearError(
                'EMISION_PROHIBIDA_EN_CONSULTA',
                'El capturador de correlativos DEMO solo permite operacion=consultar_comprobante.'
            );
        }
        return httpBase.post(url, data, { ...config, maxRedirects: 0 });
    }
});

const cargarPoliticaAislada = (packagePolicyPath, backendDir) => {
    const integrationsPath = path.join(backendDir, 'config', 'integrations.config.js');
    const resolvedPolicy = path.resolve(packagePolicyPath);
    const originalResolve = Module._resolveFilename;

    Module._resolveFilename = function resolveIsolated(request, parent, isMain, options) {
        if (parent?.filename && path.resolve(parent.filename) === resolvedPolicy
            && request === '../../../config/integrations.config') {
            return integrationsPath;
        }
        return originalResolve.call(this, request, parent, isMain, options);
    };
    try {
        delete require.cache[resolvedPolicy];
        return require(resolvedPolicy);
    } finally {
        Module._resolveFilename = originalResolve;
    }
};

const validarCredencialesSoloLectura = (policy, clave = 'FAREGAS', rucEsperado = RUC_AUTORIZADO_DEMO) => {
    const creds = policy.obtenerCredenciales(clave, 'DEMO');
    policy.validarCredencialesDemo(creds);
    if (String(creds.rucEmisor || '').trim() !== rucEsperado) {
        throw crearError(
            'NUBEFACT_DEMO_RUC_NO_AUTORIZADO',
            `Solo se autorizan consultas DEMO para el RUC ${rucEsperado}.`
        );
    }
    return creds;
};

const consultarCorrelativosDemo = async ({
    policy,
    nubefactService,
    guardPrivate,
    httpBase,
    series = SERIES_DEMO_REALES,
    clave = 'FAREGAS',
    rucEsperado = RUC_AUTORIZADO_DEMO,
    ventanaLibre = VENTANA_LIBRE_CONSECUTIVA,
    limite = LIMITE_BUSQUEDA
}) => {
    const creds = validarCredencialesSoloLectura(policy, clave, rucEsperado);
    const httpClient = crearHttpClientSoloConsulta(httpBase);
    const { esNoEncontrado, esDocumentoEncontrado, esDuplicado } = guardPrivate;

    const resultados = [];

    for (const item of series) {
        let consultas = 0;
        const cache = new Map();

        const existe = async (numero) => {
            if (cache.has(numero)) return cache.get(numero);
            consultas += 1;
            const res = await nubefactService.consultarComprobante(
                { tipoDeComprobante: item.tipoApi, serie: item.serie, numero },
                { credentials: creds, ignoreEnabled: true, httpClient }
            );
            if (res.status === 'REJECTED' && esNoEncontrado(res) && !esDuplicado(res)) {
                cache.set(numero, false);
                return false;
            }
            if (['ACCEPTED', 'PENDING_SUNAT'].includes(res.status)
                || esDuplicado(res)
                || (res.status === 'REJECTED' && esDocumentoEncontrado(res))) {
                cache.set(numero, true);
                return true;
            }
            throw crearError(
                'NUBEFACT_CONSULTA_INDETERMINADA',
                `Respuesta indeterminada al consultar ${item.serie}-${numero}: ${res.reason || res.status}`
            );
        };

        // 1. Localizar frontera inicial mediante expansión exponencial + búsqueda binaria.
        let candidato = 1;
        if (await existe(1)) {
            let lo = 1;
            let hi = 2;
            while (hi <= limite && (await existe(hi))) {
                lo = hi;
                hi *= 2;
            }
            if (hi > limite) {
                throw crearError('RANGO_BUSQUEDA_SUPERADO', `Superado límite de búsqueda para ${item.serie}.`);
            }
            while (lo + 1 < hi) {
                const mid = Math.floor((lo + hi) / 2);
                if (await existe(mid)) lo = mid;
                else hi = mid;
            }
            candidato = hi;
        }

        // 2. Verificar ventana hacia adelante (ventanaLibre consecutivos libres) para
        //    no asumir que un único "no encontrado" descarta huecos cercanos.
        let huecosDetectados = false;
        let avancesVentana = 0;
        while (candidato + ventanaLibre - 1 <= limite) {
            let ocupadoEnVentana = null;
            for (let offset = 0; offset < ventanaLibre; offset += 1) {
                const n = candidato + offset;
                if (await existe(n)) {
                    ocupadoEnVentana = n;
                }
            }
            if (ocupadoEnVentana === null) break;
            huecosDetectados = true;
            candidato = ocupadoEnVentana + 1;
            avancesVentana += 1;
            if (avancesVentana > 25) {
                throw crearError(
                    'HUECOS_EXTENSOS_DETECTADOS',
                    `Se detectaron múltiples huecos en ${item.serie}; confirme el último número directamente en el panel NubeFact DEMO.`
                );
            }
        }

        resultados.push({
            tipo: item.tipo,
            tipoApi: item.tipoApi,
            serie: item.serie,
            siguiente: candidato,
            ventanaLibreVerificada: `${candidato}..${candidato + ventanaLibre - 1}`,
            huecosDetectados,
            consultasRealizadas: consultas
        });
    }

    return {
        ok: true,
        soloLectura: true,
        rucVerificado: rucEsperado,
        notaLimitacion: 'NubeFact JSON V1 no expone un listado del último correlativo; cada valor confirma una ventana de 5 números consecutivos libres (NO_ENCONTRADO). Si existieran comprobantes manuales tras huecos mayores, contraste el último número en el panel NubeFact DEMO.',
        correlativos: resultados
    };
};

if (require.main === module) {
    const [, , packagePolicyPath, backendDir] = process.argv;
    if (!packagePolicyPath || !backendDir) {
        console.error('USO: node Consultar-CorrelativosDemo.cjs <ruta_policy_paquete> <ruta_backend_aws>');
        process.exit(2);
    }

    // Forzar ejecución aislada de solo lectura sin activar emisión ni tocar .env
    process.env.FAREGAS_NUBEFACT_DEMO_COMPARTIDO = 'true';
    process.env.FAREGAS_NUBEFACT_DEMO_ONLY = 'false';
    process.env.FAREGAS_NUBEFACT_DEMO_AUTORIZADO = 'false';
    process.env.NUBEFACT_ENABLED = 'false';

    const axios = require(path.join(backendDir, 'node_modules', 'axios'));
    const policy = cargarPoliticaAislada(packagePolicyPath, backendDir);
    const nubefactService = require(path.join(backendDir, 'services', 'integrations', 'nubefact.service.js'));
    const { _private: guardPrivate } = require(
        path.join(backendDir, 'modules', 'faregas', 'services', 'faregas-nubefact-correlativo-guard.service.js')
    );

    consultarCorrelativosDemo({
        policy,
        nubefactService,
        guardPrivate,
        httpBase: axios
    })
        .then((res) => {
            console.log(JSON.stringify(res, null, 2));
        })
        .catch((err) => {
            console.error(err.code || err.message);
            process.exit(1);
        });
}

module.exports = {
    RUC_AUTORIZADO_DEMO,
    SERIES_DEMO_REALES,
    crearHttpClientSoloConsulta,
    cargarPoliticaAislada,
    validarCredencialesSoloLectura,
    consultarCorrelativosDemo
};


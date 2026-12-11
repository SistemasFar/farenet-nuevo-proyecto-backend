const axios = require('axios');
const proveedor = require('../../../services/integrations/nubefact.service');
const demo = require('../services/faregas-nubefact-demo.policy');

const verificarOperacionCompartida = (metodo, payload) => {
    if (metodo === 'consultarComprobante' || metodo === 'consultarAnulacion') return;
    if (metodo === 'emitirComprobante'
        && payload?.operacion === 'generar_comprobante'
        && [1, 2, 3].includes(Number(payload.tipo_de_comprobante))
        && payload.enviar_automaticamente_a_la_sunat === false
        && payload.enviar_automaticamente_al_cliente === false) return;
    if (metodo === 'generarAnulacion'
        && [1, 2, 3].includes(Number(payload?.tipoDeComprobante))
        && /^[FB][A-Z0-9]{3}$/.test(String(payload?.serie || '').trim().toUpperCase())
        && Number.isSafeInteger(Number(payload?.numero)) && Number(payload?.numero) > 0
        && String(payload?.motivo || '').trim().length > 0) return;
    throw Object.assign(new Error('El proveedor no tiene una solicitud autorizada para DEMO compartido.'), {
        code: 'NUBEFACT_OPERACION_DEMO_NO_AUTORIZADA', statusCode: 409
    });
};

const conControlDemo = (metodo) => (payload, opciones = {}) => {
    if (!demo.modoDemoEstricto() && !demo.modoDemoCompartido()) return proveedor[metodo](payload, opciones);
    if (demo.modoDemoCompartido()) verificarOperacionCompartida(metodo, payload);
    demo.validarConfiguracionDemo();
    demo.validarCredencialesDemo(opciones.credentials);
    const http = opciones.httpClient || axios;
    return proveedor[metodo](payload, {
        ...opciones,
        ignoreEnabled: false,
        httpClient: {
            post: (url, data, config) => http.post(url, data, { ...config, maxRedirects: 0 })
        }
    });
};

module.exports = {
    ...proveedor,
    obtenerEstadoConfiguracion: (credentials) => {
        const estado = proveedor.obtenerEstadoConfiguracion(credentials);
        return demo.modoDemoEstricto() || demo.modoDemoCompartido()
            ? { ...estado, enabled: demo.emisionHabilitada() } : estado;
    },
    emitirComprobante: conControlDemo('emitirComprobante'),
    consultarComprobante: conControlDemo('consultarComprobante'),
    generarAnulacion: conControlDemo('generarAnulacion'),
    consultarAnulacion: conControlDemo('consultarAnulacion'),
    _private: { ...proveedor._private, verificarOperacionCompartida }
};

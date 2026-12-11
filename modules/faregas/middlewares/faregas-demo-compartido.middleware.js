const flujosSinVerificar = [
    /^\/certificados\/(?:borradores\/[^/]+\/(?:facturacion|contingencia|emitir|anular)(?:\/|$)|facturacion(?:\/|$))/i,
    /^\/(?:chips|operaciones|duplicados|solicitudes-operacion)(?:\/|$)/i
];

const rutasAutorizadasDemoCompartido = [
    { method: 'POST', pattern: /^\/certificados\/borradores\/[1-9]\d*\/(?:facturacion\/)?emitir$/ },
    { method: 'PUT', pattern: /^\/certificados\/borradores\/[1-9]\d*\/facturacion$/ },
    { method: 'POST', pattern: /^\/certificados\/borradores\/[1-9]\d*\/facturacion\/consultar$/ },
    { method: 'POST', pattern: /^\/certificados\/borradores\/[1-9]\d*\/facturacion\/notas$/ },
    { method: 'POST', pattern: /^\/certificados\/borradores\/[1-9]\d*\/facturacion\/notas\/credito\/[1-9]\d*\/(?:emitir|consultar)$/i },
    { method: 'POST', pattern: /^\/certificados\/borradores\/[1-9]\d*\/facturacion\/anulaciones$/ },
    { method: 'POST', pattern: /^\/certificados\/borradores\/[1-9]\d*\/facturacion\/anulaciones\/[1-9]\d*\/consultar$/ },
    { method: 'POST', pattern: /^\/certificados\/borradores\/[1-9]\d*\/facturacion\/regenerar-pdf$/ },
    { method: 'POST', pattern: /^\/duplicados\/?$/ },
    { method: 'POST', pattern: /^\/duplicados\/[1-9]\d*\/procesar$/ },
    { method: 'POST', pattern: /^\/chips\/productos\/?$/ },
    { method: 'PUT', pattern: /^\/chips\/productos\/[1-9]\d*$/ },
    { method: 'POST', pattern: /^\/chips\/ingresos(?:\/proponer-codigos)?$/ },
    { method: 'POST', pattern: /^\/chips\/inventario-cantidad\/ingresos$/ },
    { method: 'POST', pattern: /^\/chips\/(?:transferencias|reservas|liberaciones|ventas|bajas)$/ },
    { method: 'POST', pattern: /^\/chips\/venta-directa(?:\/validar)?$/ },
    { method: 'POST', pattern: /^\/chips\/ventas\/[1-9]\d*\/facturacion\/anulaciones$/ },
    { method: 'POST', pattern: /^\/chips\/ventas\/[1-9]\d*\/facturacion\/anulaciones\/[1-9]\d*\/consultar$/ },
    { method: 'PUT', pattern: /^\/operaciones\/[1-9]\d*\/(?:pagos|facturacion)$/ },
    { method: 'POST', pattern: /^\/operaciones\/[1-9]\d*\/facturacion\/(?:emitir|reintentar)$/ },
    { method: 'POST', pattern: /^\/solicitudes-operacion\/?$/ },
    { method: 'POST', pattern: /^\/solicitudes-operacion\/[1-9]\d*\/(?:aprobar|rechazar|cancelar|ejecutar|ejecutar-anulacion-total|aprobar-y-ejecutar-anulacion-total)$/ }
];

module.exports = function limitarMutacionesDemoCompartido(req, res, next) {
    if (process.env.FAREGAS_NUBEFACT_DEMO_COMPARTIDO?.trim().toLowerCase() !== 'true'
        || process.env.NUBEFACT_ENABLED?.toLowerCase() !== 'true'
        || ['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
        return next();
    }

    // La sede, el emisor, las series DEMO y el rango se comprueban con el
    // registro bloqueado en el servicio. Nunca usar un ID fijo en el router.
    if (rutasAutorizadasDemoCompartido.some(({ method, pattern }) => req.method === method && pattern.test(req.path))) {
        return next();
    }
    if (!flujosSinVerificar.some(patron => patron.test(req.path))) return next();
    return res.status(409).json({
        success: false,
        code: 'OPERACION_FUERA_DE_PRUEBA_DEMO',
        message: 'Esta operación todavía no tiene un flujo DEMO compartido verificado.'
    });
};

const flujosSinVerificar = [
    /^\/certificados\/(?:borradores\/[^/]+\/(?:facturacion|contingencia|emitir|anular|esquela)(?:\/|$)|esquelas(?:\/|$)|facturacion(?:\/|$))/i,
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
    // Anular un borrador solo cambia registros internos y nunca llama a NubeFact. El servicio comprueba con el
    // registro bloqueado la sede del usuario y que no exista comprobante, número de certificado ni cobro vigente.
    { method: 'PATCH', pattern: /^\/certificados\/borradores\/[1-9]\d*\/anular$/ },
    { method: 'POST', pattern: /^\/duplicados\/?$/ },
    { method: 'POST', pattern: /^\/duplicados\/[1-9]\d*\/procesar$/ },
    { method: 'POST', pattern: /^\/chips\/productos\/?$/ },
    { method: 'PUT', pattern: /^\/chips\/productos\/[1-9]\d*$/ },
    { method: 'POST', pattern: /^\/chips\/ingresos(?:\/proponer-codigos)?$/ },
    { method: 'POST', pattern: /^\/chips\/inventario-cantidad\/ingresos$/ },
    // Inventario físico por sede (migración 018): solo mueve saldos internos y
    // nunca llama a NubeFact. El servicio exige COLINA, SURCO o SURQUILLO
    // asignada al usuario y una solicitud idempotente.
    { method: 'POST', pattern: /^\/chips\/inventario-fisico\/(?:recepciones|consolidaciones|transferencias)$/ },
    // Almacén central de chips (migración 020): igual que el anterior, solo mueve saldos internos.
    { method: 'POST', pattern: /^\/chips\/almacen-central\/(?:recepciones|distribuciones)(?:\/[0-9a-f-]{36}\/anular)?$/i },
    { method: 'POST', pattern: /^\/chips\/(?:transferencias|reservas|liberaciones|ventas|bajas)$/ },
    // Hojas para venta (migración 023): inventario, configuración y cancelación solo cambian registros internos y nunca llaman a NubeFact.
    { method: 'POST', pattern: /^\/chips\/hojas\/(?:ingresos(?:\/[1-9]\d*\/(?:precio|anular))?|ajustes|validar|talleres|puntos-venta)$/ },
    { method: 'POST', pattern: /^\/chips\/hojas\/ventas\/[1-9]\d*\/(?:cancelar|devolucion)$/ },
    { method: 'PUT', pattern: /^\/chips\/hojas\/(?:talleres\/[1-9]\d*|puntos-venta\/[1-9]\d*|tipos\/[A-Z]+)$/ },
    { method: 'POST', pattern: /^\/chips\/venta-directa(?:\/validar)?$/ },
    { method: 'POST', pattern: /^\/chips\/ventas\/[1-9]\d*\/facturacion\/solicitudes-anulacion$/ },
    { method: 'POST', pattern: /^\/chips\/ventas\/[1-9]\d*\/facturacion\/anulaciones\/[1-9]\d*\/consultar$/ },
    { method: 'PUT', pattern: /^\/operaciones\/[1-9]\d*\/(?:pagos|facturacion)$/ },
    { method: 'POST', pattern: /^\/operaciones\/[1-9]\d*\/facturacion\/(?:emitir|reintentar)$/ },
    { method: 'POST', pattern: /^\/solicitudes-operacion\/?$/ },
    // Certificación por esquela: no crea cobro ni comprobante. El servicio verifica la operación
    // original, su comprobante DEMO y el rango DEMO de la sede con los registros bloqueados.
    { method: 'POST', pattern: /^\/certificados\/esquelas\/?$/ },
    { method: 'POST', pattern: /^\/certificados\/borradores\/[1-9]\d*\/esquela\/(?:documento|emitir|desaprobar)$/ },
    { method: 'POST', pattern: /^\/solicitudes-operacion\/[1-9]\d*\/(?:aprobar|rechazar|cancelar|ejecutar|ejecutar-anulacion-venta|ejecutar-invalidacion-certificado|ejecutar-anulacion-total|aprobar-y-ejecutar-anulacion-total)$/ }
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

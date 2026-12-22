const assert = require('node:assert/strict');
const { test } = require('node:test');
const limitar = require('../middlewares/faregas-demo-compartido.middleware');

test('el modo compartido habilita certificados, duplicados, inventario y ventas verificadas; bloquea flujos no verificados o limpiezas', t => {
    const config = {
        FAREGAS_NUBEFACT_DEMO_COMPARTIDO: 'true',
        NUBEFACT_ENABLED: 'true'
    };
    const anterior = Object.fromEntries(Object.keys(config).map(clave => [clave, process.env[clave]]));
    Object.assign(process.env, config);
    t.after(() => {
        for (const [clave, valor] of Object.entries(anterior)) {
            if (valor === undefined) delete process.env[clave];
            else process.env[clave] = valor;
        }
    });
    const probar = (path, method = 'POST') => {
        let status;
        limitar({ path, method }, {
            status(codigo) { status = codigo; return this; },
            json(body) { assert.equal(body.code, 'OPERACION_FUERA_DE_PRUEBA_DEMO'); }
        }, () => { status = 'siguiente'; });
        return status;
    };

    for (const [ruta, metodo] of [
        ['/certificados/borradores/41/emitir', 'POST'],
        ['/certificados/borradores/41/facturacion/emitir', 'POST'],
        ['/certificados/borradores/41/facturacion', 'PUT'],
        ['/certificados/borradores/41/facturacion/consultar', 'POST'],
        ['/certificados/borradores/41/facturacion/notas', 'POST'],
        ['/certificados/borradores/41/facturacion/notas/CREDITO/1/emitir', 'POST'],
        ['/certificados/borradores/41/facturacion/notas/credito/1/consultar', 'POST'],
        ['/certificados/borradores/41/facturacion/anulaciones', 'POST'],
        ['/certificados/borradores/41/facturacion/anulaciones/5/consultar', 'POST'],
        ['/certificados/borradores/41/facturacion/regenerar-pdf', 'POST'],
        ['/duplicados', 'POST'],
        ['/duplicados/', 'POST'],
        ['/duplicados/7/procesar', 'POST'],
        ['/chips/productos', 'POST'],
        ['/chips/productos/3', 'PUT'],
        ['/chips/ingresos/proponer-codigos', 'POST'],
        ['/chips/ingresos', 'POST'],
        ['/chips/inventario-cantidad/ingresos', 'POST'],
        ['/chips/transferencias', 'POST'],
        ['/chips/reservas', 'POST'],
        ['/chips/liberaciones', 'POST'],
        ['/chips/ventas', 'POST'],
        ['/chips/bajas', 'POST'],
        ['/chips/venta-directa/validar', 'POST'],
        ['/chips/venta-directa', 'POST'],
        ['/chips/ventas/12/facturacion/solicitudes-anulacion', 'POST'],
        ['/chips/ventas/12/facturacion/anulaciones/4/consultar', 'POST'],
        ['/operaciones/12/pagos', 'PUT'],
        ['/operaciones/12/facturacion', 'PUT'],
        ['/operaciones/12/facturacion/emitir', 'POST'],
        ['/operaciones/12/facturacion/reintentar', 'POST'],
        ['/solicitudes-operacion', 'POST'],
        ['/solicitudes-operacion/3/aprobar', 'POST'],
        ['/solicitudes-operacion/3/rechazar', 'POST'],
        ['/solicitudes-operacion/3/cancelar', 'POST'],
        ['/solicitudes-operacion/3/ejecutar-anulacion-total', 'POST'],
        ['/solicitudes-operacion/3/aprobar-y-ejecutar-anulacion-total', 'POST'],
        ['/solicitudes-operacion/3/ejecutar', 'POST'],
        ['/solicitudes-operacion/3/ejecutar-anulacion-venta', 'POST'],
        ['/certificados/borradores/41', 'PATCH'],
        ['/auth/login', 'POST'],
        ['/ping', 'GET']
    ]) {
        assert.equal(probar(ruta, metodo), 'siguiente', `${metodo} ${ruta}`);
    }

    for (const [ruta, metodo] of [
        ['/chips/productos/3', 'DELETE'],
        ['/certificados/borradores/41/contingencia/emitir-certificado', 'POST'],
        ['/certificados/borradores/41/facturacion/notas/DEBITO/1/emitir', 'POST'],
        ['/certificados/borradores/41/facturacion/notas/DEBITO/1/consultar', 'POST'],
        ['/certificados/facturacion/admin/contingencia/1/reintentar', 'POST'],
        ['/solicitudes-operacion/3/ejecutar-rectificacion', 'POST'],
        ['/duplicados/1', 'POST'],
        ['/duplicados/xx/procesar', 'POST'],
        ['/operaciones/xx/facturacion/emitir', 'POST'],
        ['/certificados/borradores/xx/emitir', 'POST']
    ]) {
        assert.equal(probar(ruta, metodo), 409, `${metodo} ${ruta}`);
    }

    process.env.NUBEFACT_ENABLED = 'false';
    assert.equal(probar('/chips/productos/3', 'DELETE'), 'siguiente');
    process.env.NUBEFACT_ENABLED = 'true';
    process.env.FAREGAS_NUBEFACT_DEMO_COMPARTIDO = 'false';
    assert.equal(probar('/chips/productos/3', 'DELETE'), 'siguiente');
});

const hojas = require('../services/faregas-hojas.service');
const auditoriaService = require('../services/faregas-auditoria.service');

/** Hojas para venta a talleres. Los permisos se exigen en las rutas; la sede, en el servicio y en la base. */

const ruta = (tarea) => async (req, res) => {
    try {
        await tarea(req, res);
    } catch (error) {
        const codigo = error.code || error.message;
        const status = error.statusCode || error.status || 500;
        if (status >= 500 && codigo !== 'HOJAS_NO_INSTALADAS') {
            console.error('[FAREGAS] Error de hojas para venta:', error);
            return void res.status(500).json({ success: false, codigo: 'ERROR_INTERNO', message: 'No se pudo completar la operación. Vuelve a intentarlo.' });
        }
        res.status(status).json({ success: false, codigo, message: error.mensaje || hojas.MENSAJES[codigo] || error.message, detalles: error.detalles || null });
    }
};
const auditar = async (req, evento, mensaje, datos) => {
    try {
        await auditoriaService.registrarEvento({ ...auditoriaService.contextoRequest(req), categoria: 'INVENTARIO', modulo: 'INVENTARIO', evento, mensaje, entidad: 'fg_hoja_movimiento',
            planta_key: datos.plantaKey || req.user.planta_key, datos });
    } catch (error) {
        // El movimiento ya quedó confirmado en su Kardex, que no se puede modificar.
        console.error('[FAREGAS_AUDITORIA_HOJAS]', error.message);
    }
};
const NOMBRES = { GNV: 'hojas GNV', GLP: 'hojas GLP', CONFORMIDAD: 'hojas de Conformidad' };
const sede = (req) => String((req.method === 'GET' ? req.query?.plantaKey : req.body?.plantaKey) ?? '').trim() || req.user.planta_key;
const responder = (res, data, status = 200) => res.status(status).json({ success: true, ...data });

exports.catalogo = ruta(async (req, res) => responder(res, await hojas.catalogo(req.user.planta_key, req.user)));
exports.inventario = ruta(async (req, res) => responder(res, await hojas.inventario(sede(req), req.user)));
exports.movimientos = ruta(async (req, res) => responder(res, await hojas.movimientos(sede(req), req.query, req.user)));
exports.validar = ruta(async (req, res) => responder(res, await hojas.validarDisponibilidad(req.body || {}, req.user)));

exports.ingresar = ruta(async (req, res) => {
    const r = await hojas.ingresar({ ...req.body, plantaKey: sede(req) }, req.user);
    const message = `Ingreso registrado: ${r.cantidad} ${NOMBRES[r.tipo]}`;
    if (!r.repetido) await auditar(req, 'HOJAS_INGRESO', `${message} (${r.desde}-${r.hasta}) a S/ ${r.precio.toFixed(2)}.`, r);
    responder(res, { ...r, message }, r.repetido ? 200 : 201);
});
exports.cambiarPrecio = ruta(async (req, res) => {
    const r = await hojas.cambiarPrecio(req.params.id, req.body || {}, req.user);
    if (!r.repetido) await auditar(req, 'HOJAS_CAMBIO_PRECIO', `Cambió el precio de ${NOMBRES[r.tipo]} de S/ ${r.anterior.toFixed(2)} a S/ ${r.precio.toFixed(2)}.`, { ...r, motivo: req.body.motivo });
    responder(res, { ...r, message: 'Precio actualizado' });
});
exports.anularIngreso = ruta(async (req, res) => {
    const r = await hojas.anularIngreso(req.params.id, req.body || {}, req.user);
    await auditar(req, 'HOJAS_INGRESO_ANULADO', `Anuló un ingreso de ${r.cantidad} ${NOMBRES[r.tipo]}.`, { ...r, motivo: req.body.motivo });
    responder(res, { ...r, message: 'Ingreso anulado' });
});
exports.ajustar = ruta(async (req, res) => {
    const r = await hojas.ajustar({ ...req.body, plantaKey: sede(req) }, req.user);
    if (!r.repetido) await auditar(req, 'HOJAS_AJUSTE', `Retiró ${r.cantidad} ${NOMBRES[r.tipo]} del inventario.`, { ...r, desde: req.body.desde, hasta: req.body.hasta, motivo: req.body.motivo });
    responder(res, { ...r, message: `Ajuste registrado: ${r.cantidad} ${NOMBRES[r.tipo]}` });
});
exports.cancelarVenta = ruta(async (req, res) => {
    const r = await hojas.cancelarVenta(req.params.operacionId, req.body || {}, req.user);
    if (!r.repetido) await auditar(req, 'HOJAS_VENTA_CANCELADA', `Canceló la venta ${r.operacionId} y liberó ${r.cantidad} ${NOMBRES[r.tipo]}.`, { ...r, motivo: req.body.motivo });
    responder(res, { ...r, message: 'Venta cancelada. Las hojas volvieron a estar disponibles.' });
});
exports.resolverDevolucion = ruta(async (req, res) => {
    const r = await hojas.resolverDevolucion(req.params.operacionId, req.body || {}, req.user);
    await auditar(req, 'HOJAS_DEVOLUCION', `${r.devueltas ? 'Recibió la devolución de' : 'Registró como no devueltas'} ${r.cantidad} ${NOMBRES[r.tipo]} de la venta ${r.operacionId}.`, { ...r, motivo: req.body.motivo });
    responder(res, { ...r, message: r.devueltas ? `${r.cantidad} ${NOMBRES[r.tipo]} volvieron al inventario` : 'Hojas registradas como no devueltas' });
});

exports.configuracion = ruta(async (req, res) => responder(res, await hojas.configuracion(req.user)));
const guardar = (tarea, evento, mensaje) => ruta(async (req, res) => {
    const r = await tarea(req);
    await auditar(req, evento, `${mensaje}.`, r);
    responder(res, { registro: r, message: mensaje }, req.method === 'POST' ? 201 : 200);
});
exports.guardarTaller = guardar((req) => hojas.guardarTaller(req.params.id, req.body || {}, req.user), 'HOJAS_TALLER_GUARDADO', 'Taller guardado');
exports.guardarPuntoVenta = guardar((req) => hojas.guardarPuntoVenta(req.params.id, req.body || {}, req.user), 'HOJAS_PUNTO_VENTA_GUARDADO', 'Punto de venta guardado');
exports.guardarProducto = guardar((req) => hojas.guardarProducto(req.params.clave, req.body || {}, req.user), 'HOJAS_PRODUCTO_GUARDADO', 'Producto actualizado');

const central = require('../services/faregas-almacen-central.service');
const { nombreCorrelativo } = require('../services/faregas-correlativos-nombres');
const kardex = require('../services/faregas-correlativos-kardex.service');
const auditoriaService = require('../services/faregas-auditoria.service');
const alertas = require('../services/faregas-correlativos-alertas.service');
const { ruta, plantasDe, exigirSede, tienePermiso } = require('./faregas-certificados-correlativos.controller');

/** Almacén central de correlativos, hojas y stickers. Los permisos se exigen en las rutas; la sede de destino, aquí. */

const auditar = async (req, detalle) => {
    try {
        await auditoriaService.registrarEvento(auditoriaService.contextoRequest(req, {
            categoria: 'CONFIGURACION', entidad: 'fg_almacen_central_movimiento', ...detalle }));
    } catch (error) {
        // El movimiento ya quedó confirmado y es idempotente; la auditoría no lo revierte.
        console.error('[FAREGAS_AUDITORIA_ALMACEN_CENTRAL]', error.message);
    }
};
const describir = (r) => [
    r.correlativos ? `correlativos ${r.rangoInicio}-${r.rangoFin}` : null,
    r.hojas ? `${r.hojas} hojas` : null,
    r.stickers ? `${r.stickers} stickers` : null
].filter(Boolean).join(', ');

exports.resumen = ruta(async (req, res) => {
    res.json({ ok: true, data: await central.resumen(await plantasDe(req)) });
});

/** Saldo central que ven los formularios de recepción de una sede. No exige consultar el Almacén central. */
exports.disponible = ruta(async (req, res) => {
    res.json({ ok: true, data: await central.disponible() });
});

exports.movimientos = ruta(async (req, res) => {
    res.json({ ok: true, data: await central.movimientos(req.query) });
});

/** Los mismos movimientos, una fila por operación con el detalle de cada recurso. */
exports.operaciones = ruta(async (req, res) => {
    res.json({ ok: true, data: await central.operaciones(req.query) });
});

exports.recibir = ruta(async (req, res) => {
    const data = await central.recibir(req.body || {}, req.user.username);
    if (!data.repetida) {
        await auditar(req, { evento: 'ALMACEN_CENTRAL_RECEPCION', datos: data,
            mensaje: `Recibió en el Almacén central ${nombreCorrelativo(data.serie)}: ${describir(data)}.` });
    }
    res.status(data.repetida ? 200 : 201).json({ ok: true, data });
});

/** La usan la pantalla del Almacén central y la recepción de una sede: es la misma operación. */
exports.distribuir = ruta(async (req, res) => {
    const datos = req.body || {};
    const sede = await exigirSede(req, datos.plantaKey);
    const admiteDiferencias = await tienePermiso(req, central.PERMISOS.distribuir, kardex.PERMISOS.ajustar);
    const data = await central.distribuir({ ...datos, plantaKey: sede.key }, req.user.username, { admiteDiferencias });
    if (!data.repetida) {
        await auditar(req, { evento: 'ALMACEN_CENTRAL_DISTRIBUCION', planta_key: sede.key, datos: data,
            mensaje: `Distribuyó del Almacén central a ${sede.nombre} ${nombreCorrelativo(data.serie)}: ${describir(data)}.` });
        await alertas.avisarRecepcion(data, sede, req.user.username).catch((error) => {
            console.error('[FAREGAS_AVISO_RECEPCION]', error.message); // La recepción ya está confirmada.
        });
        if (data.activada) {
            await auditar(req, { evento: 'CORRELATIVO_SEDE_ACTIVADA', entidad: 'fg_correlativo_sede_config', planta_key: sede.key,
                mensaje: `La sede ${sede.nombre} pasó sola a correlativos por tipo con su primera recepción por tipo.`,
                datos: { motivo: 'Activación automática por recepción por tipo', recepcionId: data.id } });
        }
    }
    res.status(data.repetida ? 200 : 201).json({ ok: true, data });
});

exports.anularRecepcion = ruta(async (req, res) => {
    const data = await central.anularRecepcion(req.params.solicitud, req.body || {}, req.user.username);
    if (!data.repetida) {
        await auditar(req, { evento: 'ALMACEN_CENTRAL_RECEPCION_ANULADA', mensaje: `Anuló una recepción del Almacén central ${nombreCorrelativo(data.serie)}.`,
            datos: { recepcion: req.params.solicitud, motivo: req.body?.motivo } });
    }
    res.json({ ok: true, data });
});

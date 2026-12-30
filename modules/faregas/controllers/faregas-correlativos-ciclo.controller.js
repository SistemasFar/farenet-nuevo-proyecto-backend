const ciclos = require('../services/faregas-correlativos-ciclo.service');
const { nombreCorrelativo } = require('../services/faregas-correlativos-nombres');
const auditoriaService = require('../services/faregas-auditoria.service');
const { ruta, plantasDe } = require('./faregas-certificados-correlativos.controller');

/** Reinicio de rangos de correlativos. El permiso se exige en las rutas; las sedes del usuario, en el servicio. */

const contextoDe = async (req) => ({ usuario: req.user.username, perfil: req.user.perfil_id, plantas: await plantasDe(req) });
const auditar = async (req, detalle) => {
    try {
        await auditoriaService.registrarEvento(auditoriaService.contextoRequest(req, { categoria: 'CONFIGURACION', entidad: 'fg_correlativo_reinicio', ...detalle }));
    } catch (error) {
        // El reinicio ya quedó confirmado y tiene su propio registro inmutable en la base.
        console.error('[FAREGAS_AUDITORIA_REINICIO]', error.message);
    }
};
const tiposDe = (valor) => (String(valor || '').toUpperCase() === 'TODOS' ? 'TODOS' : String(valor || '').split(',').filter(Boolean));

exports.resumen = ruta(async (req, res) => {
    res.json({ ok: true, data: await ciclos.resumen(tiposDe(req.query.tipos), await contextoDe(req)) });
});

exports.reiniciar = ruta(async (req, res) => {
    const contexto = await contextoDe(req);
    let data;
    try {
        data = await ciclos.reiniciar(req.body || {}, contexto);
    } catch (error) {
        await auditar(req, { evento: 'CORRELATIVO_REINICIO_RECHAZADO', exitoso: false, mensaje: 'No se reiniciaron los correlativos.',
            datos: { tipos: req.body?.tipos, motivo: req.body?.motivo, codigo: error.code || 'ERROR_INESPERADO', bloqueos: error.detalles?.bloqueos } });
        throw error;
    }
    if (!data.repetido) {
        await auditar(req, { evento: 'CORRELATIVO_CICLO_REINICIADO', entidad_id: data.id, datos: { motivo: req.body.motivo, antes: data.antes, despues: data.despues },
            mensaje: `Reinició ${data.antes.tipos.map((t) => `${nombreCorrelativo(t.serie)} (ciclo ${t.ciclo} a ${t.cicloNuevo})`).join(', ')}.` });
    }
    res.status(data.repetido ? 200 : 201).json({ ok: true, data });
});

exports.historial = ruta(async (_req, res) => {
    res.json({ ok: true, data: await ciclos.historial() });
});

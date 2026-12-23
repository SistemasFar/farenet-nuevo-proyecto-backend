const db = require('../../../config/database');
const { nombreCorrelativo } = require('../services/faregas-correlativos-nombres');
const rectificacion = require('../services/faregas-correlativos-rectificacion.service');
const auditoriaService = require('../services/faregas-auditoria.service');
const { cargarContextoPermisosFaregas } = require('../services/faregas-autorizacion-permisos.service');
const { ruta, plantasDe } = require('./faregas-certificados-correlativos.controller');

/** Rectificación de rangos de correlativos. El permiso se exige en las rutas; las sedes del usuario, en el servicio. */

const contextoDe = async (req) => ({
    usuario: req.user.username, user: req.user, plantas: await plantasDe(req),
    permisos: new Set((await cargarContextoPermisosFaregas(db, req.user.username)).permisos)
});
const auditar = async (req, detalle) => {
    try {
        await auditoriaService.registrarEvento(auditoriaService.contextoRequest(req, {
            categoria: 'CONFIGURACION', entidad: 'fg_correlativo_rectificacion', ...detalle }));
    } catch (error) {
        // La rectificación ya quedó confirmada y tiene su propio historial en la base; la auditoría general no la revierte.
        console.error('[FAREGAS_AUDITORIA_RECTIFICACION]', error.message);
    }
};
const describir = (v) => `${nombreCorrelativo(v.serie)} ${v.original.desde}-${v.original.hasta} por ${v.nuevo.desde}-${v.nuevo.hasta}`;

exports.vistaPrevia = ruta(async (req, res) => {
    res.json({ ok: true, data: await rectificacion.vistaPrevia(req.body || {}, await contextoDe(req)) });
});

exports.iniciar = ruta(async (req, res) => {
    const { vista, documentos, ...data } = await rectificacion.iniciar(req.body || {}, await contextoDe(req));
    if (!data.repetida) {
        await auditar(req, { evento: 'CORRELATIVO_RECTIFICACION_INICIADA', entidad_id: data.id, mensaje: `Inició la rectificación ${data.id}: ${describir(vista)}.`,
            datos: { motivo: req.body.motivo, original: vista.original, nuevo: vista.nuevo, tipoCertificado: vista.tipoCertificado, destino: vista.destino,
                sedes: vista.impacto.sedes.map((s) => s.sede), totales: vista.totales, certificados: documentos.slice(0, 200).map((d) => [d.numero, d.comprobante, d.via]) } });
        if (data.estado === 'COMPLETADA') await auditar(req, { evento: 'CORRELATIVO_RECTIFICACION_COMPLETADA', entidad_id: data.id, mensaje: `Completó la rectificación ${data.id}: ${describir(vista)}.` });
    }
    res.status(data.repetida ? 200 : 201).json({ ok: true, data });
});

exports.procesar = ruta(async (req, res) => {
    const { reintentar, documentoId } = req.body || {};
    const { completadaAhora, ...data } = await rectificacion.procesar(req.params.id, { reintentar: reintentar === true, documentoId: Number(documentoId) || null }, await contextoDe(req));
    if (completadaAhora) {
        await auditar(req, { evento: 'CORRELATIVO_RECTIFICACION_COMPLETADA', entidad_id: Number(req.params.id),
            mensaje: `Completó la rectificación ${req.params.id}: ${data.progreso.resueltos} documentos resueltos.`, datos: data.progreso });
    }
    res.json({ ok: true, data });
});

exports.listar = ruta(async (req, res) => {
    res.json({ ok: true, data: await rectificacion.listar(await contextoDe(req)) });
});

exports.detalle = ruta(async (req, res) => {
    res.json({ ok: true, data: await rectificacion.detalle(req.params.id, await contextoDe(req)) });
});

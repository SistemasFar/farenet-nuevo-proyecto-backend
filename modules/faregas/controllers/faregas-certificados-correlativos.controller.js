const db = require('../../../config/database');
const sedeRangos = require('../services/faregas-correlativos-sede.service');
const kardex = require('../services/faregas-correlativos-kardex.service');
const consultas = require('../services/faregas-correlativos-consultas.service');
const almacenCentral = require('../services/faregas-almacen-central.service');
const reemplazos = require('../services/faregas-certificado-reemplazo.service');
const auditoriaService = require('../services/faregas-auditoria.service');
const { obtenerPlantasAutorizadas } = require('../services/faregas-acceso-sedes.service');
const { cargarContextoPermisosFaregas, tienePermisoFaregas } = require('../services/faregas-autorizacion-permisos.service');

/**
 * Correlativos DG de certificados por sede y tipo. No tiene relación con las series ni con los números de
 * facturas y boletas. Todas las rutas se limitan a las sedes asignadas al usuario.
 */

const auditarConfiguracion = (req, detalle) => auditoriaService.registrarEvento(
    auditoriaService.contextoRequest(req, {
        categoria: 'CONFIGURACION',
        entidad: 'fg_correlativo_certificado_sede',
        ...detalle
    })
);

const responderErrorCorrelativo = (res, error) => {
    const codigo = error.code || error.message;
    const status = error.statusCode || error.status || 500;
    if (status >= 500 && !['KARDEX_NO_INSTALADO', 'ALMACEN_CENTRAL_NO_INSTALADO'].includes(codigo)) {
        console.error('[FAREGAS] Error de correlativos:', error);
        return res.status(500).json({ ok: false, codigo: 'ERROR_INTERNO', message: 'No se pudo completar la operación. Vuelve a intentarlo.' });
    }
    const message = error.detalles?.mensaje || kardex.MENSAJES[codigo] || sedeRangos.MENSAJES[codigo] || error.message;
    return res.status(status).json({ ok: false, codigo, code: codigo, message, detalles: error.detalles || null });
};

const ruta = (tarea) => async (req, res) => {
    try {
        await tarea(req, res);
    } catch (error) {
        responderErrorCorrelativo(res, error);
    }
};

const plantasDe = (req) => obtenerPlantasAutorizadas(db, { username: req.user.username, perfilId: req.user.perfil_id });

/** Sedes del usuario, o solo la pedida. Una sede ajena responde 403 y no revela si existe. */
const plantasConsulta = async (req, plantaKey = req.query.plantaKey) => {
    const plantas = await plantasDe(req);
    if (!plantaKey) return plantas;
    const elegida = plantas.filter((p) => String(p.key) === String(plantaKey));
    if (!elegida.length) throw Object.assign(new Error('PLANTA_NO_AUTORIZADA'), {
        code: 'PLANTA_NO_AUTORIZADA', statusCode: 403, detalles: { mensaje: 'No tienes acceso a esta sede.' } });
    return elegida;
};
const exigirSede = async (req, plantaKey) => (await plantasConsulta(req, plantaKey || 'SIN_SEDE'))[0];
const exigirSedeDeRango = async (req) => {
    const rango = await sedeRangos.obtenerRangoPorId(db, Number(req.params.id) || 0);
    if (!rango) throw kardex.errorNegocio('RANGO_NO_ENCONTRADO', 404);
    await exigirSede(req, rango.planta_key);
    return rango;
};
const exigirKardex = async () => {
    if (!await kardex.instalado(db)) throw kardex.errorNegocio('KARDEX_NO_INSTALADO', 503);
};
const rangoTexto = (r) => `${r.rango_inicio}-${r.rango_fin}`;

Object.assign(exports, { ruta, plantasDe, exigirSede }); // los reutiliza el controlador del Almacén central

// --- Consultas ------------------------------------------------------------------------------------

exports.catalogo = ruta(async (req, res) => {
    const instalado = await kardex.instalado(db);
    const contexto = await cargarContextoPermisosFaregas(db, req.user.username);
    res.json({ ok: true, data: {
        instalado,
        sedes: await plantasDe(req),
        tipos: instalado ? await consultas.catalogoTipos() : [],
        umbralBajo: kardex.UMBRAL_BAJO,
        permisos: Object.fromEntries(Object.entries(kardex.PERMISOS)
            .map(([accion, clave]) => [accion, tienePermisoFaregas(contexto.permisos, clave)])),
        central: { instalado: instalado && await almacenCentral.instalado(), ...Object.fromEntries(Object.entries(almacenCentral.PERMISOS)
            .map(([accion, clave]) => [accion, tienePermisoFaregas(contexto.permisos, clave)])) }
    } });
});

const consulta = (leer) => ruta(async (req, res) => {
    await exigirKardex();
    res.json({ ok: true, data: await leer(await plantasConsulta(req), req.query) });
});
exports.disponibilidad = consulta(consultas.disponibilidad);
exports.listarRecepciones = consulta(consultas.recepciones);
exports.listarMovimientos = consulta(consultas.movimientos);
exports.listarReservas = consulta(consultas.reservas);
exports.listarReemplazos = consulta(consultas.reemplazos);
exports.listarMateriales = consulta(consultas.materiales);
exports.listarEventos = consulta(consultas.eventos);

exports.consultarCupo = ruta(async (req, res) => {
    const { rows: [certificado] } = await db.query('SELECT planta_key FROM fg_certificado WHERE id = $1', [Number(req.params.id) || 0]);
    await exigirSede(req, certificado?.planta_key);
    res.json({ ok: true, data: await consultas.cupoCertificado(Number(req.params.id)) });
});

/** Dice si un número de certificado sigue siendo válido y, si fue reemplazado, cuál lo sustituye. */
exports.consultarNumero = ruta(async (req, res) => {
    const data = await reemplazos.situacion(req.params.numero, (await plantasDe(req)).map((p) => p.key));
    if (!data) throw Object.assign(new Error('NUMERO_NO_ENCONTRADO'), { code: 'NUMERO_NO_ENCONTRADO', statusCode: 404,
        detalles: { mensaje: 'No hay ningún certificado con ese número en tus sedes.' } });
    res.json({ ok: true, data });
});

// Rutas anteriores, con la misma respuesta y limitadas a las sedes del usuario.
exports.listarRangosSede = ruta(async (req, res) => {
    const permitidas = new Set((await plantasConsulta(req)).map((p) => String(p.key)));
    const rangos = await sedeRangos.listarRangos(db, { plantaKey: req.query.plantaKey || null, estado: req.query.estado || null });
    res.json({ ok: true, data: rangos.filter((r) => permitidas.has(String(r.planta_key))) });
});

exports.resumenRangosSede = ruta(async (req, res) => {
    const plantaKey = req.query.plantaKey || null;
    const permitidas = new Set((await plantasConsulta(req)).map((p) => String(p.key)));
    const [resumen, siguiente] = await Promise.all([
        sedeRangos.obtenerResumenPorSede(db, { plantaKey }),
        plantaKey ? sedeRangos.previsualizarProximo(db, plantaKey) : null
    ]);
    res.json({ ok: true, data: { resumen: resumen.filter((r) => permitidas.has(String(r.planta_key))), siguiente } });
});

exports.auditarRangosSede = ruta(async (req, res) => {
    const permitidas = new Set((await plantasDe(req)).map((p) => String(p.key)));
    const auditoria = await sedeRangos.auditar(db);
    const propias = (fila) => permitidas.has(String(fila.planta_key));
    res.json({ ok: true, data: { ...auditoria, anomalias: auditoria.anomalias.filter(propias), sinRango: auditoria.sinRango.filter(propias) } });
});

exports.sugerirRangoSede = ruta(async (req, res) => {
    if (req.query.plantaKey) await exigirSede(req, req.query.plantaKey);
    res.json({ ok: true, data: await sedeRangos.sugerirRango(db, { plantaKey: req.query.plantaKey || null }) });
});

// --- Recepciones ------------------------------------------------------------------------------------

exports.agregarRangoSede = ruta(async (req, res) => {
    const datos = req.body || {};
    const sede = await exigirSede(req, datos.plantaKey);
    if (!await kardex.instalado(db)) {
        // Sin la migración 016 se conserva el registro anterior, incluido su límite.
        const anterior = await sedeRangos.agregarRango({ plantaKey: sede.key, rango_inicio: datos.rangoInicio, rango_fin: datos.rangoFin,
            fechaAsignacion: datos.fechaAsignacion || null, observacion: datos.observacion || null });
        await auditarConfiguracion(req, { evento: 'CORRELATIVO_SEDE_CREADO', entidad_id: Number(anterior.id), planta_key: sede.key,
            mensaje: `Asignó el rango ${rangoTexto(anterior)} a la sede ${sede.nombre}.` });
        return res.status(201).json({ ok: true, data: anterior });
    }
    const resultado = await kardex.registrarRecepcion({ ...datos, plantaKey: sede.key }, req.user.username);
    if (!resultado.repetida) {
        await auditarConfiguracion(req, {
            evento: 'CORRELATIVO_RECEPCION_REGISTRADA',
            entidad_id: resultado.id,
            planta_key: sede.key,
            mensaje: `Registró la recepción ${datos.rangoInicio}-${datos.rangoFin} (${datos.tipoCertificado}) en ${sede.nombre}.`,
            // Las hojas no se escriben: son final - inicial + 1. El responsable es el usuario de la sesión.
            datos: { tipo: datos.tipoCertificado, desde: datos.rangoInicio, hasta: datos.rangoFin,
                hojas: Number(datos.rangoFin) - Number(datos.rangoInicio) + 1, stickers: datos.stickers ?? null, responsable: req.user.username }
        });
        if (resultado.activada) {
            await auditarConfiguracion(req, { evento: 'CORRELATIVO_SEDE_ACTIVADA', entidad: 'fg_correlativo_sede_config', planta_key: sede.key,
                mensaje: `La sede ${sede.nombre} pasó sola a correlativos por tipo con su primera recepción por tipo.`,
                datos: { motivo: 'Activación automática por recepción por tipo', recepcionId: resultado.id } });
        }
    }
    res.status(resultado.repetida ? 200 : 201).json({ ok: true, data: resultado });
});

exports.editarRangoSede = ruta(async (req, res) => {
    const previo = await exigirSedeDeRango(req);
    // Corregir números o stickers anula y vuelve a registrar la recepción: exige el mismo permiso que eliminarla.
    const contexto = await cargarContextoPermisosFaregas(db, req.user.username);
    const resultado = await kardex.editarRango(previo.id, req.body || {}, req.user.username, {
        corregirCantidades: tienePermisoFaregas(contexto.permisos, kardex.PERMISOS.cerrar)
    });
    const resumen = (r) => ({ desde: Number(r.rango_inicio), hasta: Number(r.rango_fin), observacion: r.observacion || null,
        responsable: r.responsable || null, documento: r.documento || null, stickers: r.stickers ?? null });
    await auditarConfiguracion(req, {
        evento: 'CORRELATIVO_SEDE_ACTUALIZADO',
        entidad_id: Number(resultado.id || previo.id),
        mensaje: resultado.corrigeA
            ? `Corrigió la recepción ${rangoTexto(previo)}: ahora ${rangoTexto(resultado)}.`
            : `Actualizó el rango ${rangoTexto(resultado)}.`,
        planta_key: resultado.planta_key,
        datos_previos: resumen(previo),
        datos_nuevos: resumen(resultado)
    });
    res.json({ ok: true, data: resultado });
});

exports.cerrarRangoSede = ruta(async (req, res) => {
    const previo = await exigirSedeDeRango(req);
    const resultado = await kardex.cerrarRango(previo.id, req.body || {}, req.user.username);
    await auditarConfiguracion(req, {
        evento: 'CORRELATIVO_SEDE_CERRADO',
        entidad_id: Number(previo.id),
        planta_key: previo.planta_key,
        mensaje: `Cerró el rango ${rangoTexto(previo)}.`,
        datos: { motivo: req.body?.motivo || null }
    });
    res.json({ ok: true, message: resultado.mensaje, data: resultado });
});

exports.evaluarEliminacion = ruta(async (req, res) => {
    await exigirKardex();
    const { id } = await exigirSedeDeRango(req);
    const { rows: [rango] } = await db.query('SELECT * FROM fg_correlativo_certificado_sede WHERE id = $1', [id]);
    res.json({ ok: true, data: await kardex.evaluarEliminacion(db, rango) });
});

exports.anularRecepcion = ruta(async (req, res) => {
    const previo = await exigirSedeDeRango(req);
    const resultado = await kardex.anularRecepcion(previo.id, req.body || {}, req.user.username);
    if (!resultado.repetida) {
        await auditarConfiguracion(req, { evento: 'CORRELATIVO_RECEPCION_ANULADA', entidad_id: Number(previo.id), planta_key: previo.planta_key,
            mensaje: `Anuló ${resultado.codigo_dg ? 'la recepción' : 'el rango mixto'} ${rangoTexto(previo)} sin uso.`, datos: { motivo: req.body?.motivo,
                serie: resultado.codigo_dg || kardex.MIXTO, estadoPrevio: previo.estado, contadorPrevio: Number(previo.numero_actual),
                declaradoSinUso: Boolean(resultado.declaradoSinUso), evidencia: resultado.evidencia,
                cantidad: Number(resultado.cantidad), hojas: resultado.hojas, stickers: resultado.stickers } });
    }
    res.json({ ok: true, data: resultado });
});

exports.archivarRango = ruta(async (req, res) => {
    const previo = await exigirSedeDeRango(req);
    const resultado = await kardex.archivarRango(previo.id, req.body || {}, req.user.username);
    if (!resultado.repetida) {
        await auditarConfiguracion(req, { evento: 'CORRELATIVO_RANGO_ARCHIVADO', entidad_id: Number(previo.id), planta_key: previo.planta_key,
            mensaje: `Archivó el rango ${rangoTexto(previo)}. Conserva sus certificados y movimientos.`,
            datos: { motivo: req.body?.motivo, serie: resultado.codigo_dg || kardex.MIXTO, estado: resultado.estado } });
    }
    res.json({ ok: true, data: resultado });
});

// --- Kardex, configuración y activación ---------------------------------------------------------------

exports.registrarAjuste = ruta(async (req, res) => {
    const datos = req.body || {};
    const sede = await exigirSede(req, datos.plantaKey);
    const resultado = await kardex.registrarAjuste({ ...datos, plantaKey: sede.key }, req.user.username);
    if (!resultado.repetido) {
        await auditarConfiguracion(req, { evento: 'CORRELATIVO_AJUSTE_REGISTRADO', entidad: 'fg_correlativo_movimiento', entidad_id: resultado.id,
            planta_key: sede.key, mensaje: `Registró ${String(datos.tipo).toLowerCase()} de ${String(datos.recurso).toLowerCase()} en ${sede.nombre}.`,
            datos: { serie: datos.serie, motivo: datos.motivo, reservasAfectadas: resultado.degradadas } });
    }
    res.status(resultado.repetido ? 200 : 201).json({ ok: true, data: resultado });
});

exports.compensarMovimiento = ruta(async (req, res) => {
    await exigirKardex();
    const { rows: [movimiento] } = await db.query('SELECT planta_key FROM fg_correlativo_movimiento WHERE id = $1', [Number(req.params.id) || 0]);
    const sede = await exigirSede(req, movimiento?.planta_key);
    const resultado = await kardex.compensarMovimiento(req.params.id, req.body || {}, req.user.username);
    await auditarConfiguracion(req, { evento: 'CORRELATIVO_MOVIMIENTO_COMPENSADO', entidad: 'fg_correlativo_movimiento', entidad_id: resultado.id,
        planta_key: sede.key, mensaje: `Compensó el movimiento ${req.params.id}.`, datos: { motivo: req.body?.motivo } });
    res.status(201).json({ ok: true, data: resultado });
});

exports.conciliarMaterial = ruta(async (req, res) => {
    await exigirKardex();
    if (!await kardex.reemplazosInstalados(db)) throw kardex.errorNegocio('REEMPLAZOS_NO_INSTALADOS', 503);
    const { rows: [pendiente] } = await db.query('SELECT planta_key FROM fg_correlativo_material_pendiente WHERE id = $1', [Number(req.params.id) || 0]);
    if (!pendiente) throw kardex.errorNegocio('PENDIENTE_NO_ENCONTRADO', 404);
    const sede = await exigirSede(req, pendiente.planta_key);
    const resultado = await kardex.conciliarMaterial(Number(req.params.id), req.body || {}, req.user.username);
    await auditarConfiguracion(req, { evento: 'CORRELATIVO_MATERIAL_CONCILIADO', entidad: 'fg_correlativo_material_pendiente', entidad_id: resultado.id,
        planta_key: sede.key, mensaje: `Concilió ${resultado.cantidad} ${resultado.recurso === 'HOJA' ? 'hoja(s)' : 'sticker(s)'} del DG-${resultado.codigoDg} en ${sede.nombre}.`,
        datos: { motivo: req.body?.motivo, descontado: resultado.descontado } });
    res.json({ ok: true, data: resultado });
});

exports.configurarTipo = ruta(async (req, res) => {
    const { previa, nueva } = await kardex.configurarTipo(req.params.tipo, req.body || {}, req.user.username);
    await auditarConfiguracion(req, { evento: 'CORRELATIVO_TIPO_CONFIGURADO', entidad: 'fg_correlativo_tipo_config',
        mensaje: `Configuró las hojas y los stickers por certificado de ${req.params.tipo}.`, datos_previos: previa, datos_nuevos: nueva });
    res.json({ ok: true, data: nueva });
});

const cambiarModo = (accion, evento, descripcion) => ruta(async (req, res) => {
    const sede = await exigirSede(req, req.params.planta);
    const resultado = await accion(sede.key, req.body || {}, req.user.username);
    await auditarConfiguracion(req, { evento, entidad: 'fg_correlativo_sede_config', planta_key: sede.key,
        mensaje: `${descripcion} ${sede.nombre}.`, datos: { motivo: req.body?.motivo, ...resultado } });
    res.json({ ok: true, data: resultado });
});
exports.activarSede = cambiarModo(kardex.activarSede, 'CORRELATIVO_SEDE_ACTIVADA', 'Activó los correlativos por tipo en');
exports.desactivarSede = cambiarModo(kardex.desactivarSede, 'CORRELATIVO_SEDE_DESACTIVADA', 'Devolvió al rango mixto a');

exports.regularizarMixto = ruta(async (req, res) => {
    const previo = await exigirSedeDeRango(req);
    const resultado = await kardex.regularizarMixto(previo.id, req.body || {}, req.user.username);
    await auditarConfiguracion(req, { evento: 'CORRELATIVO_MIXTO_REGULARIZADO', entidad_id: Number(previo.id), planta_key: previo.planta_key,
        mensaje: `Regularizó el rango mixto ${rangoTexto(previo)}.`, datos: { motivo: req.body?.motivo, tramos: req.body?.tramos, ...resultado } });
    res.json({ ok: true, data: resultado });
});

// --- Rutas del modelo anterior (/correlativos y /correlativos-plan) --------------------------------------
// Ninguna pantalla las usa, pero siguen publicadas: respetan las mismas sedes que el resto.

const guardia = (tarea) => async (req, res, next) => {
    try {
        await tarea(req, res);
        next();
    } catch (error) {
        responderErrorCorrelativo(res, error);
    }
};

/** Se comprueban todas las sedes que traiga la petición, para que una permitida no encubra a otra. */
exports.exigirSedeIndicada = guardia(async (req) => {
    const pedidas = [req.params.plantaKey, req.body?.plantaKey, req.query.plantaKey].filter((p) => p !== undefined);
    for (const plantaKey of pedidas.length ? pedidas : [null]) await exigirSede(req, plantaKey);
});

exports.exigirSedeDeRangoAnterior = guardia(async (req) => {
    const { rows: [rango] } = await db.query('SELECT planta_key FROM fg_correlativo_certificado WHERE id = $1', [Number(req.params.id) || 0]);
    await exigirSede(req, rango?.planta_key);
});

/** El listado anterior mezcla sedes: se devuelven solo las filas de las asignadas. */
exports.limitarListadoASedes = guardia(async (req, res) => {
    const permitidas = new Set((await plantasConsulta(req)).map((p) => String(p.key)));
    const responder = res.json.bind(res);
    res.json = (cuerpo) => responder(Array.isArray(cuerpo?.data)
        ? { ...cuerpo, data: cuerpo.data.filter((fila) => permitidas.has(String(fila.plantaKey))) } : cuerpo);
});

exports.responderErrorCorrelativo = responderErrorCorrelativo;

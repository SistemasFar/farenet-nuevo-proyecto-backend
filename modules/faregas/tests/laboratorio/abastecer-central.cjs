/**
 * Una sede solo recibe del Almacén central. Las pruebas que necesitan stock en una sede pasan por aquí: registra en el
 * central lo que le falte para cubrir la recepción pedida. La recepción de la sede la hace después cada prueba por su
 * camino real (servicio o HTTP).
 */
const { randomUUID } = require('node:crypto');

/** Solo laboratorio: por defecto, tantas hojas como números, que es como se entrega el material. */
const conHojas = (datos) => ({ ...datos, hojas: datos.hojas === undefined && datos.rangoInicio
    ? Number(datos.rangoFin) - Number(datos.rangoInicio) + 1 : datos.hojas });

const abastecerCorrelativos = async (db, datos, usuario) => {
    const central = require('../../services/faregas-almacen-central.service');
    const { rowCount } = await db.query('SELECT 1 FROM fg_almacen_central_movimiento WHERE solicitud::text = $1', [String(datos.idempotencia)]);
    if (rowCount) return;
    const fila = (await central.disponible()).find((f) => f.tipoCertificado === datos.tipoCertificado);
    const { rangoInicio, rangoFin, hojas, stickers } = datos;
    const dentro = fila && fila.tramos.some((t) => t.desde <= rangoInicio && t.hasta >= rangoFin);
    const falta = (recurso, cantidad) => Math.max(0, Number(cantidad || 0) - Number(fila?.central[recurso] || 0)) || null;
    const material = { ...(rangoInicio && !dentro ? { rangoInicio, rangoFin } : {}), hojas: falta('HOJA', hojas), stickers: falta('STICKER', stickers) };
    if (!material.rangoInicio && !material.hojas && !material.stickers) return;
    try {
        await central.recibir({ tipoCertificado: datos.tipoCertificado, idempotencia: randomUUID(), ...material }, usuario);
    } catch (error) {
        // Otra llamada simultánea ya los registró: la recepción de la sede decidirá.
        if (error.code !== 'RANGO_EN_ALMACEN_CENTRAL') throw error;
    }
};

/** Recepción completa por servicio: central y distribución a la sede. */
const recibirEnSede = async (db, datos, usuario) => {
    const central = require('../../services/faregas-almacen-central.service');
    const completos = conHojas(datos);
    await abastecerCorrelativos(db, completos, usuario);
    return central.distribuir(completos, usuario);
};

/** Chips: deja en el central los que hagan falta para que la sede pueda recibir esa cantidad. */
const abastecerChips = async ({ cantidad }, user) => {
    const chips = require('../../services/faregas-chips.service');
    await chips.moverAlmacenCentral('RECEPCION', { cantidad, solicitud: randomUUID() }, user);
};

module.exports = { conHojas, abastecerCorrelativos, recibirEnSede, abastecerChips };

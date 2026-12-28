// La consulta externa tiene costo y cupo: cada usuario puede hacer un número razonable por minuto.
const VENTANA_MS = 60 * 1000;

const crearLimiteConsultas = ({ maximo = 30, ahora = Date.now } = {}) => {
    const usos = new Map();
    return (req, res, next) => {
        const usuario = String(req.user?.username || req.ip || '').toLowerCase();
        const desde = ahora() - VENTANA_MS;
        for (const [clave, tiempos] of usos) if (tiempos[tiempos.length - 1] <= desde) usos.delete(clave);
        const recientes = (usos.get(usuario) || []).filter((t) => t > desde);
        if (recientes.length >= maximo) {
            return res.status(429).json({ ok: false, codigo: 'LIMITE_CONSULTAS', message: 'Hizo muchas consultas seguidas. Espere un minuto o complete los datos manualmente.' });
        }
        usos.set(usuario, [...recientes, ahora()]);
        return next();
    };
};

module.exports = { crearLimiteConsultas };

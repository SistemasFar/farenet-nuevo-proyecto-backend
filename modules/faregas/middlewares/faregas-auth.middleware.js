const jwt = require('jsonwebtoken');
const db = require('../../../config/database');

const JWT_SECRET_FAREGAS = process.env.JWT_SECRET_FAREGAS;

const authFaregasMiddleware = async (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: 'Token requerido' });
    }

    let decoded;
    try {
        decoded = jwt.verify(authHeader.slice('Bearer '.length), JWT_SECRET_FAREGAS, { algorithms: ['HS256'] });
    } catch {
        return res.status(401).json({ message: 'Token inválido o expirado' });
    }
    if (decoded?.faregas_flow !== 'authenticated') {
        return res.status(403).json({ message: 'Flujo inválido' });
    }
    if (!Number.isFinite(decoded.exp) || typeof decoded.username !== 'string' || !decoded.username.trim()
        || typeof decoded.session_jti !== 'string' || !decoded.session_jti.trim()
        || typeof decoded.planta_key !== 'string' || !decoded.planta_key.trim()) {
        return res.status(401).json({ message: 'Sesión FAREGAS inválida' });
    }

    let sesion;
    try {
        const { rows } = await db.query(
            'SELECT u.username, u.estado, u.perfil_id, u.user_type, ' +
            's.isactive, s.revoked_at_utc, s.access_expires_utc, s.planta_key AS session_planta_key ' +
            'FROM fg_usuario u LEFT JOIN fg_usuario_sesion s ' +
            'ON s.usuario_username = u.username AND s.session_jti = $2 ' +
            'WHERE u.username = $1 LIMIT 1',
            [decoded.username, decoded.session_jti]
        );
        [sesion] = rows;
    } catch {
        return res.status(503).json({ message: 'No se pudo verificar la sesión FAREGAS' });
    }

    if (!sesion) return res.status(401).json({ message: 'Usuario no existe' });
    if (sesion.estado !== true) return res.status(403).json({ message: 'Usuario inactivo' });

    // Mantiene la interpretación de la fecha persistida que usa el refresco.
    const expira = new Date(sesion.access_expires_utc).getTime();
    if (sesion.isactive !== true || sesion.revoked_at_utc != null
        || !Number.isFinite(expira) || expira <= Date.now()
        || sesion.session_planta_key !== decoded.planta_key) {
        return res.status(401).json({ message: 'Sesión revocada o inactiva' });
    }

    req.user = { ...decoded, username: sesion.username, perfil_id: sesion.perfil_id, user_type: sesion.user_type };
    return next();
};

module.exports = { authFaregasMiddleware };

const db = require('../../../config/database');
const bcrypt = require('bcryptjs');
const accesoSedesService = require('./faregas-acceso-sedes.service');
const faregasAuditoriaService = require('./faregas-auditoria.service');

// La lista autoriza cuentas ordinarias y, de forma explícita, la excepción de gibarra.
const PERFILES_PASSWORD_PROPIA_5 = new Set(['OPERADOR', 'CAJERO', 'CERTIFICADOR']);
const TIPOS_PASSWORD_PROPIA_5 = new Set(['USER', ...PERFILES_PASSWORD_PROPIA_5]);
const PERMISOS_PASSWORD_PROPIA_5 = [
    'MENU_INICIO', 'MENU_DASHBOARD', 'DASHBOARD_SEDE', 'MENU_CHIPS',
    'MENU_CHIPS_INVENTARIO', 'MENU_CHIPS_VENTAS', 'CHIPS_VER', 'CHIPS_VENDER',
    'MENU_FACTURACION', 'MENU_FACTURACION_CLIENTES', 'MENU_FACTURACION_COMPROBANTES',
    'MENU_FACTURACION_PREPARACION', 'FAREGAS_SOLICITUD_CREAR', 'FAREGAS_SOLICITUD_VER'
];

function passwordPropia5Autorizada(username) {
    const nombres = (process.env.FAREGAS_PASSWORD_PROPIA_5_USUARIOS || '').split(',');
    const usuario = String(username || '').trim().toLowerCase();
    return /^[a-z0-9._-]+$/.test(usuario)
        && nombres.some(nombre => nombre.trim().toLowerCase() === usuario);
}

async function permitePasswordPropia5(executor, usuario) {
    if (!passwordPropia5Autorizada(usuario.username)) return false;
    if (String(usuario.username).trim().toLowerCase() === 'gibarra') return true;
    if (!PERFILES_PASSWORD_PROPIA_5.has(String(usuario.perfil_id || '').trim().toUpperCase()) ||
        !TIPOS_PASSWORD_PROPIA_5.has(String(usuario.user_type || '').trim().toUpperCase())) return false;

    const { rows: [control] } = await executor.query(`
        SELECT NOT EXISTS (
            SELECT 1 FROM public.fg_perfil_permiso pp
            JOIN public.fg_permiso p ON p.clave = pp.permiso_clave AND p.activo = TRUE
            WHERE pp.perfil_clave = $2 AND NOT (pp.permiso_clave = ANY($3::text[]))
        ) AND NOT EXISTS (
            SELECT 1 FROM public.fg_usuario_mfa
            WHERE LOWER(username) = LOWER($1) AND
                (activo OR secreto_cifrado IS NOT NULL OR secreto_iv IS NOT NULL OR secreto_tag IS NOT NULL)
        ) AS password_propia_5
    `, [usuario.username, usuario.perfil_id, PERMISOS_PASSWORD_PROPIA_5]);
    return control?.password_propia_5 === true;
}

const normalizarTexto = (valor) => {
    return String(valor || '').trim();
};

const validarPassword = (passwordPlano, hashBD) => {
    const cleanPassword = normalizarTexto(passwordPlano);
    const cleanHash = normalizarTexto(hashBD);

    if (
        cleanHash.startsWith('$2a$') ||
        cleanHash.startsWith('$2b$') ||
        cleanHash.startsWith('$2y$')
    ) {
        return bcrypt.compareSync(cleanPassword, cleanHash);
    }
    return cleanPassword === cleanHash;
};

exports.validarFaregas = async (username, password) => {
    const cleanUsername = normalizarTexto(username);
    const cleanPassword = normalizarTexto(password);

    const query = `
        SELECT username, contrasenha, perfil_id, estado, user_type
        FROM fg_usuario
        WHERE TRIM(username) = $1
        LIMIT 1
    `;
    const result = await db.query(query, [cleanUsername]);
    const user = result.rows[0];

    if (!user) {
        return { valido: false };
    }

    if (user.estado !== true) {
        return { valido: false };
    }

    const isMatch = validarPassword(cleanPassword, user.contrasenha);
    
    if (isMatch) {
        // Si la cuenta deja de ser elegible, la excepción tampoco permite iniciar sesión.
        if (passwordPropia5Autorizada(user.username)
            && !validarPoliticaPassword(cleanPassword, user.username, { esAdmin: true }).valido
            && !await permitePasswordPropia5(db, user)) return { valido: false };
        return {
            valido: true,
            user: {
                username: user.username,
                perfil_id: user.perfil_id,
                estado: user.estado,
                user_type: user.user_type
            }
        };
    }
    
    return { valido: false };
};

exports.getPlantasPorUsuario = async (username, perfilId) => {
    return accesoSedesService.obtenerPlantasAutorizadas(db, {
        username,
        perfilId
    });
};

exports.validarAccesoPlanta = async (username, perfilId, plantaKey, queryable = db) => {
    return accesoSedesService.obtenerAccesoPlanta(queryable, {
        username,
        perfilId,
        plantaKey
    });
};

exports.getPermisosPorPerfil = async (perfilId) => {
    const query = `
        SELECT p.clave
        FROM fg_perfil_permiso pp
        JOIN fg_permiso p ON p.clave = pp.permiso_clave
        WHERE pp.perfil_clave = $1 AND p.activo = true
    `;
    const r = await db.query(query, [perfilId]);
    return r.rows.map(row => row.clave);
};

exports.crearSesion = async (username, plantaKey, ip, userAgent) => {
    // Generar jti (ID unico)
    const crypto = require('crypto');
    const jwt_jti = crypto.randomBytes(16).toString('hex');
    const session_jti = crypto.randomBytes(16).toString('hex');
    
    // access_expires_utc
    const expiresUtc = new Date(Date.now() + 8 * 60 * 60 * 1000); // 8 horas

    const query = `
        INSERT INTO fg_usuario_sesion (
            usuario_username, isactive, server_name, clienteip,
            session_jti, jwt_jti, access_expires_utc, planta_key
        ) VALUES ($1, true, $2, $3, $4, $5, $6, $7)
        RETURNING *
    `;
    const r = await db.query(query, [
        username,
        userAgent ? userAgent.substring(0, 100) : 'FAREGAS-WEB',
        ip ? ip.substring(0, 45) : '0.0.0.0',
        session_jti,
        jwt_jti,
        expiresUtc,
        plantaKey
    ]);

    return r.rows[0];
};

const passwordPolicyService = require('./faregas-password-policy.service');

const errorNegocio = (codigo, statusCode, mensaje) => {
    const error = new Error(mensaje);
    error.codigo = codigo;
    error.statusCode = statusCode;
    return error;
};

const validarPoliticaPassword = (password, username = '', opciones = {}) => {
    return passwordPolicyService.validarPoliticaPassword(password, username, opciones);
};

const intentosFallidos = new Map();
const MAX_INTENTOS_PASSWORD = 5;
const VENTANA_BLOQUEO_MS = 15 * 60 * 1000;

const verificarBloqueoIntentos = (username) => {
    const registro = intentosFallidos.get(username);
    if (!registro) return;
    if (registro.bloqueadoHasta && registro.bloqueadoHasta > Date.now()) {
        const minutosRestantes = Math.ceil((registro.bloqueadoHasta - Date.now()) / 60000);
        throw errorNegocio(
            'RATE_LIMIT_EXCEEDED',
            429,
            `Demasiados intentos fallidos. Intente nuevamente en ${minutosRestantes} minuto(s).`
        );
    }
    if (registro.bloqueadoHasta && registro.bloqueadoHasta <= Date.now()) {
        intentosFallidos.delete(username);
    }
};

const registrarIntentoFallido = (username) => {
    let registro = intentosFallidos.get(username);
    const now = Date.now();
    if (!registro || (now - registro.primerFallo > VENTANA_BLOQUEO_MS)) {
        registro = { count: 1, primerFallo: now, bloqueadoHasta: null };
    } else {
        registro.count += 1;
        if (registro.count >= MAX_INTENTOS_PASSWORD) {
            registro.bloqueadoHasta = now + VENTANA_BLOQUEO_MS;
        }
    }
    intentosFallidos.set(username, registro);
};

const limpiarIntentosFallidos = (username) => {
    intentosFallidos.delete(username);
};

exports.validarPoliticaPassword = validarPoliticaPassword;
exports.obtenerConfiguracionPolitica = passwordPolicyService.obtenerConfiguracionPolitica;
exports.limpiarIntentosFallidos = limpiarIntentosFallidos;

exports.revocarSesionesUsuario = async (username, client = db) => {
    const query = `
        UPDATE fg_usuario_sesion
        SET isactive = false,
            revoked_at_utc = timezone('UTC'::text, now()),
            logouttime_utc = timezone('UTC'::text, now())
        WHERE usuario_username = $1 AND isactive = true
        RETURNING id
    `;
    const res = await client.query(query, [username]);
    return res.rowCount;
};

exports.revocarSesionPorJti = async (sessionJti, username, client = db) => {
    const query = `
        UPDATE fg_usuario_sesion
        SET isactive = false,
            revoked_at_utc = timezone('UTC'::text, now()),
            logouttime_utc = timezone('UTC'::text, now())
        WHERE session_jti = $1 AND usuario_username = $2 AND isactive = true
        RETURNING id, usuario_username, planta_key
    `;
    const res = await client.query(query, [sessionJti, username]);
    return res.rowCount > 0 ? res.rows[0] : null;
};

exports.cambiarContrasenhaUsuario = async ({
    username,
    contrasenhaActual,
    contrasenhaNueva,
    confirmarContrasenha,
    ip,
    userAgent,
    sessionJti,
    plantaKey,
    executor = null,
    auditoria = faregasAuditoriaService
}) => {
    const cleanUsername = normalizarTexto(username);
    const cleanActual = normalizarTexto(contrasenhaActual);
    const cleanNueva = normalizarTexto(contrasenhaNueva);
    const cleanConfirmar = normalizarTexto(confirmarContrasenha);

    if (!cleanUsername) {
        throw errorNegocio('USUARIO_REQUERIDO', 400, 'Usuario no especificado.');
    }

    if (!cleanActual || !cleanNueva || !cleanConfirmar) {
        throw errorNegocio('CAMPOS_INCOMPLETOS', 400, 'Todos los campos de contraseña son obligatorios.');
    }

    if (cleanNueva !== cleanConfirmar) {
        throw errorNegocio('CONFIRMACION_NO_COINCIDE', 400, 'La nueva contraseña y su confirmación no coinciden.');
    }

    // 1. Verificar bloqueo por fuerza bruta
    verificarBloqueoIntentos(cleanUsername);

    const client = executor || await db.connect();
    const esTransaccionPropia = !executor;

    try {
        if (esTransaccionPropia) await client.query('BEGIN');

        // 3. Buscar al usuario y verificar estado
        const userRes = await client.query(`
            SELECT username, contrasenha, perfil_id, estado, user_type
            FROM fg_usuario
            WHERE TRIM(username) = $1
            LIMIT 1
            FOR UPDATE
        `, [cleanUsername]);

        if (userRes.rowCount === 0) {
            throw errorNegocio('USUARIO_NO_EXISTE', 404, 'Usuario no encontrado en FAREGAS.');
        }

        const user = userRes.rows[0];
        if (user.estado !== true) {
            throw errorNegocio('USUARIO_INACTIVO', 403, 'El usuario se encuentra inactivo.');
        }

        // 4. Verificar contraseña actual con bcryptjs
        const actualValida = validarPassword(cleanActual, user.contrasenha);
        if (!actualValida) {
            registrarIntentoFallido(cleanUsername);
            await auditoria.registrarEvento({
                username: cleanUsername,
                evento: 'CAMBIO_CONTRASENA',
                exitoso: false,
                mensaje: 'Intento de cambio de contraseña con contraseña actual incorrecta',
                categoria: 'SEGURIDAD',
                entidad: 'fg_usuario',
                planta_key: plantaKey || null,
                ip_direccion: ip || null,
                user_agent: userAgent || null,
                perfil: user.perfil_id || null,
                datos: { motivo: 'PASSWORD_ACTUAL_INCORRECTA' }
            });

            throw errorNegocio('PASSWORD_ACTUAL_INCORRECTA', 400, 'La contraseña actual es incorrecta.');
        }

        const simple = await permitePasswordPropia5(client, user);
        if (simple && Array.from(cleanNueva).length < 5) {
            throw errorNegocio('POLITICA_PASSWORD_INVALIDA', 400, 'La nueva contraseña debe tener al menos 5 caracteres.');
        }
        const chequeoPolitica = validarPoliticaPassword(cleanNueva, cleanUsername,
            simple ? { minLongitud: 5, exigirComplejidad: false } : { esAdmin: true });
        if (!chequeoPolitica.valido) {
            throw errorNegocio('POLITICA_PASSWORD_INVALIDA', 400, chequeoPolitica.mensaje);
        }
        if (Buffer.byteLength(cleanNueva, 'utf8') > 72) {
            throw errorNegocio('POLITICA_PASSWORD_INVALIDA', 400, 'La nueva contraseña no puede superar 72 bytes.');
        }

        // 5. Confirmar que la nueva contraseña sea diferente de la anterior
        const esMismaPassword = validarPassword(cleanNueva, user.contrasenha);
        if (esMismaPassword) {
            throw errorNegocio('PASSWORD_IDENTICA', 400, 'La nueva contraseña debe ser diferente de la contraseña actual.');
        }

        // Limpiar contador de intentos fallidos
        limpiarIntentosFallidos(cleanUsername);

        // 6. Generar hash bcrypt seguro
        const nuevoHash = bcrypt.hashSync(cleanNueva, 10);

        // 7. Actualizar exclusivamente fg_usuario.contrasenha
        const updateRes = await client.query(`
            UPDATE fg_usuario
            SET contrasenha = $1
            WHERE TRIM(username) = $2
        `, [nuevoHash, cleanUsername]);

        if (updateRes.rowCount === 0) {
            throw errorNegocio('ERROR_ACTUALIZACION', 500, 'No se pudo actualizar la contraseña.');
        }

        // 8. Revocar todas las sesiones activas en fg_usuario_sesion para este usuario
        const sesionesRevocadas = await exports.revocarSesionesUsuario(cleanUsername, client);

        // 9. Registrar evento de auditoría
        await auditoria.registrarEvento({
            username: cleanUsername,
            evento: 'CAMBIO_CONTRASENA',
            exitoso: true,
            mensaje: 'Cambio de contraseña exitoso y revocación de sesiones activas',
            categoria: 'SEGURIDAD',
            entidad: 'fg_usuario',
            planta_key: plantaKey || null,
            ip_direccion: ip || null,
            user_agent: userAgent || null,
            perfil: user.perfil_id || null,
            datos: {
                sesiones_revocadas: sesionesRevocadas,
                session_jti: sessionJti || null
            }
        });

        if (esTransaccionPropia) await client.query('COMMIT');

        return {
            success: true,
            sesionesRevocadas,
            mensaje: 'Contraseña actualizada correctamente.'
        };
    } catch (err) {
        if (esTransaccionPropia) {
            try { await client.query('ROLLBACK'); } catch (_) {}
        }
        throw err;
    } finally {
        if (esTransaccionPropia) client.release();
    }
};

const db = require('../../../config/database');
const bcrypt = require('bcryptjs');
const paginacion = require('./faregas-paginacion.rules');
const validacion = require('./faregas-usuarios-validacion.service');
const perfilRepository = require('./faregas-usuario-perfil.repository');
const permisosSensiblesService = require('./faregas-permisos-sensibles.service');
const authService = require('./faregas-auth.service');
const { obtenerPlantasAutorizadas } = require('./faregas-acceso-sedes.service');
const {
    PERMISOS_SENSIBLES_SET,
    PERMISOS_OBSOLETOS_SET,
    PERMISOS_SUBMODULOS_DASHBOARD,
    PERMISOS_FAREGAS_GESTIONABLES
} = require('./faregas-permisos-sensibles.constants');
const {
    PERMISOS_ORDINARIOS_POR_SUBMODULO,
    obtenerPermisosOrdinariosRevocables
} = require('./faregas-autorizacion-permisos.service');

const normalizarValorPerfil = (valor) => {
    const normalizado = String(valor ?? '').trim();
    return normalizado || null;
};

const exigirPasswordSegura = (password, username, authApi = authService, opciones = {}) => {
    const politica = authApi.validarPoliticaPassword(password, username, opciones);
    if (politica?.valido) return politica;
    const error = new Error(politica?.mensaje || 'La contraseña no cumple la política de seguridad.');
    error.code = 'POLITICA_PASSWORD_INVALIDA';
    error.statusCode = 400;
    throw error;
};

const errorPerfilHeredadoSoloLectura = (code, message, campos = []) => {
    const error = new Error(message);
    error.code = code;
    error.statusCode = 409;
    error.detalles = campos;
    return error;
};

const compararPerfilConPersonaLegacy = async (client, datos) => {
    const { rows } = await client.query(`
        SELECT tipodocumentoidentidad_key, nombres, apellidos, nombrerazonsocial,
               pais_key, departamento_key, provincia_key, distrito_key,
               direccion, email, telefono, persona_contacto
        FROM persona
        WHERE nrodocumentoidentidad = $1
        LIMIT 1
    `, [datos.nroDocumento]);
    const persona = rows[0];
    if (!persona) {
        throw errorPerfilHeredadoSoloLectura(
            'PERSONA_FARENET_NO_EXISTE',
            'El documento no existe en FARENET. No se guardaron cambios personales; aplique la migración FAREGAS para administrar perfiles propios.'
        );
    }
    const camposPerfil = [
        ['tipoDocumentoKey', 'tipodocumentoidentidad_key'],
        ['nombres', 'nombres'],
        ['apellidos', 'apellidos'],
        ['nombreRazonSocial', 'nombrerazonsocial'],
        ['paisKey', 'pais_key'],
        ['departamentoKey', 'departamento_key'],
        ['provinciaKey', 'provincia_key'],
        ['distritoKey', 'distrito_key'],
        ['direccion', 'direccion'],
        ['email', 'email'],
        ['telefono', 'telefono'],
        ['personaContacto', 'persona_contacto']
    ];
    const modificados = camposPerfil
        .filter(([entrada, columna]) => normalizarValorPerfil(datos[entrada]) !== normalizarValorPerfil(persona[columna]))
        .map(([entrada]) => entrada);

    if (modificados.length > 0) {
        throw errorPerfilHeredadoSoloLectura(
            'PERFIL_PERSONA_FARENET_SOLO_LECTURA',
            'El esquema independiente de perfiles FAREGAS aún no está instalado y persona es de solo lectura. No se guardaron los cambios personales.',
            modificados
        );
    }
    return persona;
};

const guardarPerfilPropio = async (client, username, datos) => {
    await client.query(`
        INSERT INTO public.fg_usuario_perfil (
            usuario_username, tipo_documento_key, nro_documento,
            nombres, apellidos, nombre_razon_social,
            pais_key, departamento_key, provincia_key, distrito_key,
            direccion, email, telefono, persona_contacto,
            fecha_actualizacion
        ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
            CURRENT_TIMESTAMP
        )
        ON CONFLICT (usuario_username) DO UPDATE SET
            tipo_documento_key = EXCLUDED.tipo_documento_key,
            nro_documento = EXCLUDED.nro_documento,
            nombres = EXCLUDED.nombres,
            apellidos = EXCLUDED.apellidos,
            nombre_razon_social = EXCLUDED.nombre_razon_social,
            pais_key = EXCLUDED.pais_key,
            departamento_key = EXCLUDED.departamento_key,
            provincia_key = EXCLUDED.provincia_key,
            distrito_key = EXCLUDED.distrito_key,
            direccion = EXCLUDED.direccion,
            email = EXCLUDED.email,
            telefono = EXCLUDED.telefono,
            persona_contacto = EXCLUDED.persona_contacto,
            fecha_actualizacion = CURRENT_TIMESTAMP
    `, [
        username, datos.tipoDocumentoKey, datos.nroDocumento,
        datos.nombres, datos.apellidos, datos.nombreRazonSocial,
        datos.paisKey, datos.departamentoKey, datos.provinciaKey, datos.distritoKey,
        datos.direccion, datos.email, datos.telefono, datos.personaContacto
    ]);
};

// El trim de los campos vive en `faregas-usuarios-validacion.service`, que es
// quien devuelve los valores ya normalizados y validados. Aquí no se normaliza
// nada por separado: lo que se guarda es exactamente lo que se comprobó.

const credencialesInventarioService = require('./faregas-credenciales-inventario.service');
const custodiaService = require('./faregas-credencial-custodia.service');

const crypto = require('crypto');
const generarPasswordTemporalSegura = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%&*';
    const bytes = crypto.randomBytes(16);
    let pass = 'Fg7!';
    for (let i = 0; i < 16; i++) {
        pass += chars[bytes[i] % chars.length];
    }
    return pass;
};

exports.generarCredencialTemporal = async (username, responsableUsername) => {
    const cleanUsername = String(username || '').trim();
    if (cleanUsername.toLowerCase() === 'gibarra') {
        const err = new Error('El usuario gibarra es una cuenta administrativa protegida y no puede ser modificado.');
        err.code = 'USUARIO_PROTEGIDO';
        err.statusCode = 403;
        throw err;
    }

    const passwordTemporal = generarPasswordTemporalSegura();
    const hash = bcrypt.hashSync(passwordTemporal, 10);

    const client = await db.connect();
    try {
        await client.query('BEGIN');

        const uRes = await client.query(
            'SELECT username, estado, perfil_id FROM fg_usuario WHERE LOWER(username) = LOWER($1) LIMIT 1',
            [cleanUsername]
        );
        if (uRes.rowCount === 0) {
            throw new Error('USER_NOT_FOUND');
        }

        const user = uRes.rows[0];

        await client.query(
            'UPDATE fg_usuario SET contrasenha = $1 WHERE username = $2',
            [hash, user.username]
        );

        await authService.revocarSesionesUsuario(user.username, client);

        await credencialesInventarioService.registrarActualizacionCredencial(client, {
            username: user.username,
            estadoCredencial: 'Contraseña actualizada / Vigente',
            tipoOperacion: 'RESTABLECIMIENTO_INDIVIDUAL',
            responsable: responsableUsername || 'ADMINISTRADOR',
            cambiadaPosteriormente: true,
            necesitaRestablecimiento: user.estado === false,
            observaciones: `Contraseña temporal generada por ${responsableUsername || 'ADMINISTRADOR'}; credencial anterior invalidada.`
        });

        await custodiaService.guardarEnCustodia(client, {
            username: user.username,
            password: passwordTemporal,
            responsable: responsableUsername || 'ADMINISTRADOR',
            origen: 'RESTABLECIMIENTO_TEMPORAL'
        });

        let nombreCompleto = user.username;
        let sedes = '-';
        try {
            const detRes = await client.query(`
                SELECT 
                    CASE 
                        WHEN up.tipo_documento_key = 'ruc' THEN up.nombre_razon_social
                        ELSE NULLIF(TRIM(CONCAT(up.nombres, ' ', up.apellidos)), '')
                    END AS nombre_completo,
                    STRING_AGG(p.nombre, ', ' ORDER BY p.nombre) AS sedes
                FROM fg_usuario u
                LEFT JOIN fg_usuario_perfil up ON LOWER(up.usuario_username) = LOWER(u.username)
                LEFT JOIN fg_usuario_planta upk ON LOWER(upk.usuario_username) = LOWER(u.username)
                LEFT JOIN fg_planta p ON p.key = upk.plantas_key
                WHERE LOWER(u.username) = LOWER($1)
                GROUP BY up.tipo_documento_key, up.nombre_razon_social, up.nombres, up.apellidos
            `, [user.username]);
            if (detRes.rowCount > 0) {
                if (detRes.rows[0].nombre_completo) nombreCompleto = detRes.rows[0].nombre_completo;
                if (detRes.rows[0].sedes) sedes = detRes.rows[0].sedes;
            }
        } catch {
            // no bloquea
        }

        await client.query('COMMIT');

        return {
            username: user.username,
            password: passwordTemporal,
            nombreCompleto,
            perfil: user.perfil_id,
            sede: sedes,
            fechaModificacion: new Date().toISOString(),
            responsable: responsableUsername || 'ADMINISTRADOR'
        };
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};

exports.consultarCredencialAsignada = (username) => {
    return credencialesInventarioService.consultarCredencialAsignada(username, db);
};

exports.getRutaArchivoInventario = () => {
    return credencialesInventarioService.getRutaArchivoInventario();
};

exports.generarBufferExcelInventario = (metadata) => {
    return credencialesInventarioService.generarBufferExcelInventario(db, metadata);
};

exports.obtenerUsuarios = async () => {
    const perfilPropioDisponible = await perfilRepository.estaDisponible(db);
    const perfil = (columnaPropia, columnaLegacy) => perfilPropioDisponible
        ? `CASE WHEN fp.usuario_username IS NOT NULL THEN fp.${columnaPropia} ELSE p.${columnaLegacy} END`
        : `p.${columnaLegacy}`;
    const query = `
        SELECT u.username, u.perfil_id, u.estado, u.user_type, u.persona_nrodocumentoidentidad,
               ${perfil('tipo_documento_key', 'tipodocumentoidentidad_key')} as "tipoDocumentoKey",
               td.nombre as "tipoDocumentoNombre",
               ${perfil('nro_documento', 'nrodocumentoidentidad')} as "nroDocumento",
               ${perfil('nombres', 'nombres')} as nombres,
               ${perfil('apellidos', 'apellidos')} as apellidos,
               ${perfil('nombre_razon_social', 'nombrerazonsocial')} as "nombreRazonSocial",
               ${perfil('pais_key', 'pais_key')} as "paisKey", pais.nombre as "paisNombre",
               ${perfil('departamento_key', 'departamento_key')} as "departamentoKey", dep.nombre as "departamentoNombre",
               ${perfil('provincia_key', 'provincia_key')} as "provinciaKey", prov.nombre as "provinciaNombre",
               ${perfil('distrito_key', 'distrito_key')} as "distritoKey", dis.nombre as "distritoNombre",
               ${perfil('direccion', 'direccion')} as direccion,
               ${perfil('email', 'email')} as email,
               ${perfil('telefono', 'telefono')} as telefono,
               ${perfil('persona_contacto', 'persona_contacto')} as "personaContacto",
               COALESCE(
                   (SELECT json_agg(json_build_object('key', up.plantas_key, 'nombre', pl.nombre))
                    FROM fg_usuario_planta up
                    JOIN fg_planta pl ON pl.key = up.plantas_key
                    WHERE up.usuario_username = u.username),
                   '[]'::json
               ) as sedes
        FROM fg_usuario u
        LEFT JOIN persona p ON u.persona_nrodocumentoidentidad = p.nrodocumentoidentidad
        ${perfilPropioDisponible ? 'LEFT JOIN public.fg_usuario_perfil fp ON fp.usuario_username = u.username' : ''}
        LEFT JOIN tipodocumentoidentidad td ON ${perfil('tipo_documento_key', 'tipodocumentoidentidad_key')} = td.key
        LEFT JOIN pais ON ${perfil('pais_key', 'pais_key')} = pais.key
        LEFT JOIN departamento dep ON ${perfil('departamento_key', 'departamento_key')} = dep.key
        LEFT JOIN provincia prov ON ${perfil('provincia_key', 'provincia_key')} = prov.key
        LEFT JOIN distrito dis ON ${perfil('distrito_key', 'distrito_key')} = dis.key
        ORDER BY u.username
    `;
    const result = await db.query(query);
    const credencialesInventario = require('./faregas-credenciales-inventario.service');
    return credencialesInventario.enriquecerUsuariosConCredenciales(result.rows, db);
};

/**
 * Listado paginado de usuarios. Es un catalogo maestro: NO se filtra por fecha,
 * solo se pagina. Se mantiene el ORDER BY por usuario.
 */
exports.obtenerUsuariosPaginado = async (filtros = {}) => {
    const perfilPropioDisponible = await perfilRepository.estaDisponible(db);
    const { page, limit, offset } = paginacion.normalizarPaginacion(filtros);
    const condiciones = [];
    const valores = [];
    const agregar = (sql, valor) => {
        valores.push(valor);
        condiciones.push(sql.replace('?', `$${valores.length}`));
    };
    if (filtros.buscar) {
        valores.push(`%${filtros.buscar}%`);
        const patron = `$${valores.length}`;
        condiciones.push(
            `(u.username ILIKE ${patron} OR COALESCE(${perfilPropioDisponible
                ? "CASE WHEN fp.usuario_username IS NOT NULL THEN fp.nombre_razon_social ELSE p.nombrerazonsocial END"
                : 'p.nombrerazonsocial'}, '') ILIKE ${patron})`
        );
    }
    if (filtros.perfil_id) agregar('u.perfil_id = ?', filtros.perfil_id);
    if (filtros.estado === true || filtros.estado === false) agregar('u.estado = ?', filtros.estado);

    const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
    const joins = `
        FROM fg_usuario u
        LEFT JOIN persona p ON u.persona_nrodocumentoidentidad = p.nrodocumentoidentidad
        ${perfilPropioDisponible ? 'LEFT JOIN public.fg_usuario_perfil fp ON fp.usuario_username = u.username' : ''}
    `;

    const conteo = await db.query(
        `SELECT COUNT(*)::int AS total ${joins} ${where}`,
        valores
    );

    const result = await db.query(`
        SELECT u.username, u.perfil_id, u.estado, u.user_type, u.persona_nrodocumentoidentidad,
        COALESCE(
        (SELECT json_agg(json_build_object('key', up.plantas_key, 'nombre', pl.nombre))
        FROM fg_usuario_planta up
        JOIN fg_planta pl ON pl.key = up.plantas_key
        WHERE up.usuario_username = u.username),
        '[]'::json
        ) as sedes
        ${joins} ${where}
        ORDER BY u.username
        LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}
    `, [...valores, limit, offset]);

    const credencialesInventario = require('./faregas-credenciales-inventario.service');
    const enriched = await credencialesInventario.enriquecerUsuariosConCredenciales(result.rows, db);

    return paginacion.respuestaPaginada(
        enriched,
        Number(conteo.rows[0]?.total || 0),
        page,
        limit
    );
};

exports.crearUsuario = async (data, _creadorUsername) => {
    const { perfil_id, estado, sedes, user_type, password, nombres, apellidos, nombreRazonSocial } = data;

    // Ninguna escritura llega a la base sin pasar por la validación. Se valida
    // sobre `data` completo y se usan los valores NORMALIZADOS que devuelve,
    // para que lo que se guarde sea exactamente lo que se comprobó.
    const datosValidados = validacion.exigirDatosValidos(data, { modo: 'crear' });
    const cleanUsername = datosValidados.username;

    const cleanPerfil = perfil_id === '' ? null : perfil_id;
    const passwordPlano = typeof password === 'string' ? password : '';
    exigirPasswordSegura(passwordPlano, cleanUsername, authService, {
        esAdmin: cleanPerfil === 'ADMINISTRADOR'
    });
    const hash = bcrypt.hashSync(passwordPlano, 10);
    const estadoBool = estado === true || estado === 'true';
    const tipoUsr = user_type || 'USER';

    const client = await db.connect();
    try {
        await client.query('BEGIN');

        if (!await perfilRepository.estaDisponible(client)) {
            throw perfilRepository.errorMigracionPendiente();
        }

        // Serializa altas del mismo nombre, incluso si difieren en mayúsculas.
        await client.query("SELECT pg_advisory_xact_lock(hashtext('faregas.crear_usuario'), hashtext(LOWER($1)))", [cleanUsername]);

        // 1. Verificación explícita de duplicidad de username con mensaje orientador
        const uExistente = await client.query(
            'SELECT username, estado FROM fg_usuario WHERE LOWER(TRIM(username)) = LOWER(TRIM($1))',
            [cleanUsername]
        );
        if (uExistente.rows.length > 0) {
            const esActivo = Boolean(uExistente.rows[0].estado);
            const err = new Error(
                esActivo
                    ? `El usuario ${cleanUsername} ya existe y se encuentra activo. Utilice otro nombre de usuario o edite la cuenta existente.`
                    : `El usuario ${cleanUsername} ya existe y está inactivo. Búscalo en el filtro Inactivos para editarlo o reactivarlo.`
            );
            err.code = esActivo ? 'USUARIO_DUPLICADO_ACTIVO' : 'USUARIO_DUPLICADO_INACTIVO';
            err.username = cleanUsername;
            throw err;
        }

        // 2. Verificación explícita de duplicidad de documento con mensaje orientador
        if (datosValidados.tipoDocumentoKey && datosValidados.nroDocumento) {
            const docExistente = await client.query(
                `SELECT usuario_username FROM fg_usuario_perfil
                 WHERE tipo_documento_key = $1 AND nro_documento = $2`,
                [datosValidados.tipoDocumentoKey, datosValidados.nroDocumento]
            );
            if (docExistente.rows.length > 0 && docExistente.rows[0].usuario_username.toLowerCase() !== cleanUsername.toLowerCase()) {
                const err = new Error(`El número de documento ${datosValidados.nroDocumento} ya está registrado para otro usuario. Verifique los datos ingresados.`);
                err.code = 'DOCUMENTO_DUPLICADO';
                err.nroDocumento = datosValidados.nroDocumento;
                throw err;
            }
        }

        // Nuevos usuarios FAREGAS no necesitan ni crean una persona heredada.
        const insercion = await client.query(`
            INSERT INTO fg_usuario (username, contrasenha, perfil_id, estado, user_type, persona_nrodocumentoidentidad)
            VALUES ($1, $2, $3, $4, $5, NULL)
            RETURNING username
        `, [cleanUsername, hash, cleanPerfil, estadoBool, tipoUsr]);
        const usernamePersistido = insercion.rows[0]?.username;
        if (insercion.rowCount !== 1 || !usernamePersistido) {
            throw Object.assign(new Error('El alta no devolvió la clave del usuario.'), { code: 'ALTA_USUARIO_INCOMPLETA' });
        }
        await guardarPerfilPropio(client, usernamePersistido, datosValidados);

        // 3. Asignar sedes
        if (Array.isArray(sedes) && sedes.length > 0) {
            for (const planta_key of sedes) {
                const check = await client.query('SELECT 1 FROM fg_perfil_planta WHERE perfil_clave = $1 AND planta_key = $2', [cleanPerfil, planta_key]);
                if (check.rowCount === 0) {
                    throw Object.assign(new Error(`La sede ${planta_key} no está permitida para el perfil seleccionado.`), {
                        code: 'SEDE_NO_PERMITIDA_PARA_PERFIL'
                    });
                }
                await client.query('INSERT INTO fg_usuario_planta (usuario_username, plantas_key) VALUES ($1, $2)', [usernamePersistido, planta_key]);
            }
        }

        // 4. Ejecutivo
        if (tipoUsr === 'EJECUTIVO') {
            const nomApe = (nombres || '') + ' ' + (apellidos || '');
            const nomToSave = nomApe.trim() || nombreRazonSocial || usernamePersistido;
            await client.query(`
                INSERT INTO fg_ejecutivo (nombre, activo, username)
                VALUES ($1, $2, $3)
            `, [nomToSave, estadoBool, usernamePersistido]);
        }

        await credencialesInventarioService.registrarActualizacionCredencial(client, {
            username: usernamePersistido,
            estadoCredencial: 'Contraseña actualizada / Vigente',
            tipoOperacion: 'CREACION',
            responsable: _creadorUsername || 'ADMINISTRADOR',
            cambiadaPosteriormente: false,
            necesitaRestablecimiento: false,
            observaciones: `Cuenta creada por ${_creadorUsername || 'ADMINISTRADOR'}.`
        });

        if (usernamePersistido !== 'gibarra') {
            await custodiaService.guardarEnCustodia(client, {
                username: usernamePersistido,
                password: passwordPlano,
                responsable: _creadorUsername || 'ADMINISTRADOR',
                origen: 'CREACION_USUARIO'
            });
        }

        await client.query('COMMIT');
        return { username: usernamePersistido, password: passwordPlano };
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};

exports.actualizarUsuario = async (oldUsername, data, _modificadorUsername) => {
    if (String(oldUsername || '').trim().toLowerCase() === 'gibarra') {
        const err = new Error('El usuario gibarra es una cuenta administrativa protegida y no puede ser modificado por este medio.');
        err.code = 'USUARIO_PROTEGIDO';
        err.statusCode = 403;
        throw err;
    }

    const { perfil_id, estado, sedes, user_type, nombres, apellidos, nombreRazonSocial } = data;

    // Mismas reglas que en la creación. `modo: 'editar'` deja pasar la contraseña
    // vacía, que es lo que el formulario ya entendía como "no cambiar".
    const datosValidados = validacion.exigirDatosValidos(data, { modo: 'editar' });
    const newUsername = datosValidados.username;

    const cleanPerfil = perfil_id === '' ? null : perfil_id;
    const estadoBool = estado === true || estado === 'true';
    const tipoUsr = user_type || 'USER';

    const client = await db.connect();
    try {
        await client.query('BEGIN');

        if (newUsername.toLowerCase() !== oldUsername.toLowerCase()) {
            const r = await client.query('SELECT username, estado FROM fg_usuario WHERE LOWER(TRIM(username)) = LOWER(TRIM($1))', [newUsername]);
            if (r.rowCount > 0) {
                const esActivo = Boolean(r.rows[0].estado);
                const err = new Error(
                    esActivo
                        ? `El usuario ${newUsername} ya existe y se encuentra activo. Utilice otro nombre de usuario o edite la cuenta existente.`
                        : `El usuario ${newUsername} ya existe y está inactivo. Búscalo en el filtro Inactivos para editarlo o reactivarlo.`
                );
                err.code = esActivo ? 'USUARIO_DUPLICADO_ACTIVO' : 'USUARIO_DUPLICADO_INACTIVO';
                err.username = newUsername;
                throw err;
            }
        }

        const perfilPropioDisponible = await perfilRepository.estaDisponible(client);
        if (perfilPropioDisponible && datosValidados.tipoDocumentoKey && datosValidados.nroDocumento) {
            const docExistente = await client.query(
                `SELECT usuario_username FROM fg_usuario_perfil
                 WHERE tipo_documento_key = $1 AND nro_documento = $2 AND LOWER(TRIM(usuario_username)) != LOWER(TRIM($3))`,
                [datosValidados.tipoDocumentoKey, datosValidados.nroDocumento, oldUsername]
            );
            if (docExistente.rows.length > 0) {
                const err = new Error(`El número de documento ${datosValidados.nroDocumento} ya está registrado para otro usuario. Verifique los datos ingresados.`);
                err.code = 'DOCUMENTO_DUPLICADO';
                err.nroDocumento = datosValidados.nroDocumento;
                throw err;
            }
        }
        if (!perfilPropioDisponible) {
            // Compatibilidad temporal: se mantienen los cambios administrativos
            // si el perfil remitido sigue coincidiendo con persona. El formulario
            // personal continuará bloqueado hasta desplegar fg_usuario_perfil.
            await compararPerfilConPersonaLegacy(client, datosValidados);
        }

        // UPDATE
        await client.query(`
            UPDATE fg_usuario 
            SET username = $1, perfil_id = $2, estado = $3, user_type = $4
            WHERE username = $5
        `, [newUsername, cleanPerfil, estadoBool, tipoUsr, oldUsername]);
        if (perfilPropioDisponible) {
            await guardarPerfilPropio(client, newUsername, datosValidados);
        }

        // Actualizar plantas
        await client.query('DELETE FROM fg_usuario_planta WHERE usuario_username = $1', [newUsername]);
        if (Array.isArray(sedes) && sedes.length > 0) {
            for (const planta_key of sedes) {
                const check = await client.query('SELECT 1 FROM fg_perfil_planta WHERE perfil_clave = $1 AND planta_key = $2', [cleanPerfil, planta_key]);
                if (check.rowCount === 0) {
                    const err = new Error(`La planta ${planta_key} no está permitida para el perfil ${cleanPerfil || 'sin perfil'}.`);
                    err.code = 'SEDE_NO_PERMITIDA_PARA_PERFIL';
                    err.statusCode = 400;
                    throw err;
                }
                await client.query('INSERT INTO fg_usuario_planta (usuario_username, plantas_key) VALUES ($1, $2)', [newUsername, planta_key]);
            }
        }

        // Actualizar contraseña dentro de la misma transacción si fue remitida
        if (data.password) {
            exigirPasswordSegura(data.password, newUsername, authService);
            const hash = bcrypt.hashSync(data.password, 10);
            await client.query('UPDATE fg_usuario SET contrasenha = $1 WHERE username = $2', [hash, newUsername]);
            await authService.revocarSesionesUsuario(newUsername, client);

            await credencialesInventarioService.registrarActualizacionCredencial(client, {
                username: newUsername,
                estadoCredencial: 'Contraseña actualizada / Vigente',
                tipoOperacion: 'ACTUALIZACION_PASSWORD',
                responsable: _modificadorUsername || 'ADMINISTRADOR',
                cambiadaPosteriormente: true,
                necesitaRestablecimiento: !estadoBool,
                observaciones: `Contraseña actualizada en edición de usuario por ${_modificadorUsername || 'ADMINISTRADOR'}; credencial anterior invalidada.`
            });

            if (newUsername.toLowerCase() !== 'gibarra') {
                await custodiaService.guardarEnCustodia(client, {
                    username: newUsername,
                    password: data.password,
                    responsable: _modificadorUsername || 'ADMINISTRADOR',
                    origen: 'EDICION_USUARIO'
                });
            }
        }

        // Si se desactiva el usuario, revocar sus sesiones inmediatamente
        if (!estadoBool) {
            await authService.revocarSesionesUsuario(newUsername, client);
        }

        // 4. Ejecutivo
        if (tipoUsr === 'EJECUTIVO') {
            const nomApe = (nombres || '') + ' ' + (apellidos || '');
            const nomToSave = nomApe.trim() || nombreRazonSocial || newUsername;

            const checkEjec = await client.query('SELECT id FROM fg_ejecutivo WHERE username = $1', [newUsername]);
            if (checkEjec.rowCount > 0) {
                await client.query('UPDATE fg_ejecutivo SET nombre = $1, activo = $2 WHERE username = $3', [nomToSave, estadoBool, newUsername]);
            } else {
                await client.query(`
                    INSERT INTO fg_ejecutivo (nombre, activo, username)
                    VALUES ($1, $2, $3)
                `, [nomToSave, estadoBool, newUsername]);
            }
        } else {
            // Si ya no es ejecutivo, lo desactivamos (no eliminamos historicos)
            await client.query('UPDATE fg_ejecutivo SET activo = false WHERE username = $1', [newUsername]);
        }

        await client.query('COMMIT');
        return { username: newUsername };
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};

exports.cambiarPassword = async (username, password, {
    pool = db,
    bcryptApi = bcrypt,
    authApi = authService,
    opciones = {}
} = {}) => {
    const cleanUsername = String(username || '').trim();
    const passwordPlano = typeof password === 'string' ? password : '';
    exigirPasswordSegura(passwordPlano, cleanUsername, authApi, opciones);
    const hash = bcryptApi.hashSync(passwordPlano, 10);
    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        const resFaregas = await client.query(`
            UPDATE fg_usuario
            SET contrasenha = $1
            WHERE username = $2
        `, [hash, cleanUsername]);

        if (resFaregas.rowCount === 0) {
            throw new Error('USER_NOT_FOUND');
        }

        const sesionesRevocadas = await authApi.revocarSesionesUsuario(cleanUsername, client);
        await credencialesInventarioService.registrarActualizacionCredencial(client, {
            username: cleanUsername,
            estadoCredencial: 'Contraseña actualizada / Vigente',
            tipoOperacion: 'CAMBIO_PASSWORD',
            responsable: opciones.responsable || 'ADMINISTRADOR',
            cambiadaPosteriormente: true,
            necesitaRestablecimiento: false,
            observaciones: `Contraseña modificada por ${opciones.responsable || 'ADMINISTRADOR'}; credencial anterior invalidada.`
        });

        const esCambioPersonal = cleanUsername === String(opciones.responsable || '').trim().toLowerCase();
        if (esCambioPersonal) {
            // Usuario cambió su propia contraseña: la custodia administrada se invalida y elimina
            await custodiaService.eliminarDeCustodia(client, cleanUsername);
        } else if (cleanUsername !== 'gibarra') {
            // Cambio administrativo: actualizar custodia cifrada
            await custodiaService.guardarEnCustodia(client, {
                username: cleanUsername,
                password: passwordPlano,
                responsable: opciones.responsable || 'ADMINISTRADOR',
                origen: 'CAMBIO_PASSWORD_ADMINISTRATIVO'
            });
        }

        await client.query('COMMIT');
        return { username: cleanUsername, sesionesRevocadas };
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};

exports.obtenerPerfiles = async () => {
    const result = await db.query(`
        SELECT p.clave, p.nombre, p.visible,
               (SELECT COUNT(*) FROM fg_usuario u WHERE u.perfil_id = p.clave) as num_usuarios,
               COALESCE(
                   (SELECT json_agg(planta_key)
                    FROM fg_perfil_planta pp
                    WHERE pp.perfil_clave = p.clave),
                   '[]'::json
               ) as sedes,
               COALESCE(
                   (SELECT json_agg(permiso_clave)
                    FROM fg_perfil_permiso ppe
                    WHERE ppe.perfil_clave = p.clave),
                   '[]'::json
               ) as permisos
        FROM fg_perfil p
        ORDER BY p.clave
    `);
    return result.rows.map((perfil) => ({
        ...perfil,
        permisos: Array.isArray(perfil.permisos)
            ? perfil.permisos.filter((clave) => !PERMISOS_OBSOLETOS_SET.has(clave))
            : []
    }));
};

const sedesAsignablesPerfil = async (executor, actor) => {
    const sedes = await obtenerPlantasAutorizadas(executor, { username: actor?.username, perfilId: actor?.perfil_id });
    return new Set(sedes.map(({ key }) => String(key)));
};

const validarAltasPermisosPerfil = async (executor, perfil, actor, validados, editar) => {
    const fuera = [...new Set([...(validados.permisosGestionables || []), ...(validados.permisosSensibles || [])])]
        .filter((clave) => !actor.permisos.has(clave));
    if (!fuera.length) return;
    const actuales = editar ? (await executor.query(
        'SELECT permiso_clave FROM fg_perfil_permiso WHERE perfil_clave = $1 AND permiso_clave = ANY($2::varchar[])',
        [perfil, fuera]
    )).rows.map(({ permiso_clave }) => permiso_clave) : [];
    if (fuera.some((clave) => !actuales.includes(clave))) {
        throw permisosSensiblesService._private.errorNegocio('PERMISOS_PERFIL_FUERA_DE_ALCANCE', 403,
            'Solo puede asignar permisos incluidos en su propio alcance.');
    }
};

const cambiosSedesPerfil = async (executor, perfil, actor, sedes, editar) => {
    const solicitadas = new Set(sedes.map(String));
    const actuales = new Set(editar ? (await executor.query(
        'SELECT planta_key FROM fg_perfil_planta WHERE perfil_clave = $1', [perfil]
    )).rows.map(({ planta_key }) => String(planta_key)) : []);
    const altas = [...solicitadas].filter((key) => !actuales.has(key));
    const bajas = [...actuales].filter((key) => !solicitadas.has(key));
    if (!altas.length && !bajas.length) return { altas, bajas };
    const asignables = await sedesAsignablesPerfil(executor, actor);
    if (altas.some((key) => !asignables.has(key))) {
        throw permisosSensiblesService._private.errorNegocio('SEDE_PERFIL_FUERA_DE_ALCANCE', 403,
            'Solo puede asignar sedes activas de su propio alcance.');
    }
    return { altas, bajas: bajas.filter((key) => asignables.has(key)) };
};

exports.crearPerfil = async (data, actor = null, contexto = {}) => {
    const { clave, nombre, visible, sedes, permisos, permisosSensibles } = data;
    const isVisible = visible === true || visible === 'true';
    const client = await db.connect();

    try {
        await client.query('BEGIN');

        // La autorización se comprueba dentro de la transacción y contra la BD:
        // administrar perfiles exige MENU_USUARIOS, el mismo permiso que protege
        // la ruta. No hay una segunda autorización para permisos sensibles.
        const actorAutorizado = await permisosSensiblesService.verificarAutorizacionPerfiles({
            executor: client,
            actor,
            contexto,
            perfilClave: clave
        });

        // Se valida contra el catálogo ANTES de escribir cualquier fila. La
        // lista completa `permisos` incluye también las claves sensibles.
        const validados = await permisosSensiblesService.validarPermisosGestionables({
            executor: client,
            permisos,
            permisosSensibles,
            perfilClave: clave
        });
        await validarAltasPermisosPerfil(client, clave, actorAutorizado, validados, false);
        const { altas: altasSedes } = Array.isArray(sedes)
            ? await cambiosSedesPerfil(client, clave, actorAutorizado, sedes, false) : { altas: [] };

        await client.query(`
            INSERT INTO fg_perfil (clave, nombre, visible)
            VALUES ($1, $2, $3)
        `, [clave, nombre, isVisible]);

        for (const planta_key of altasSedes) {
            await client.query('INSERT INTO fg_perfil_planta (perfil_clave, planta_key) VALUES ($1, $2)', [clave, planta_key]);
        }

        // Los permisos sensibles pasan por el servicio dedicado para auditar
        // cada concesión. Los demás se insertan directamente. Si MENU_DASHBOARD no está
        // concedido, sus submódulos tampoco se conceden.
        const tieneMenuDashboardCrear = (validados.permisosGestionables || []).includes('MENU_DASHBOARD');
        const permisosNoSensibles = (validados.permisosGestionables || [])
            .filter((permiso) => !PERMISOS_SENSIBLES_SET.has(permiso))
            .filter((permiso) => tieneMenuDashboardCrear || !PERMISOS_SUBMODULOS_DASHBOARD.includes(permiso));
        for (const permiso of permisosNoSensibles) {
            await client.query(
                'INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave) VALUES ($1, $2) ON CONFLICT DO NOTHING',
                [clave, permiso]
            );
        }

        await permisosSensiblesService.aplicarPermisosSensibles({
            executor: client,
            perfilClave: clave,
            permisosSensibles: validados.permisosSensibles,
            actor,
            actorAutorizado,
            contexto
        });

        await client.query('COMMIT');
        return { clave };
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};

exports.actualizarPerfil = async (clave, data, actor = null, contexto = {}) => {
    const { nombre, visible, sedes, permisos, permisosSensibles, permisosRevocados } = data;
    const isVisible = visible === undefined ? null : visible === true || visible === 'true';
    const client = await db.connect();

    try {
        await client.query('BEGIN');

        // Bloqueo de la fila del perfil: dos administradores que guarden a la
        // vez no pueden calcular el diff sobre estados distintos ni dejar
        // permisos sensibles a medio escribir.
        const perfilActual = await client.query(
            'SELECT 1 FROM fg_perfil WHERE clave = $1 FOR UPDATE',
            [clave]
        );
        if (perfilActual.rowCount === 0) {
            throw permisosSensiblesService._private.errorNegocio(
                'PERFIL_NO_ENCONTRADO',
                404,
                'El perfil no existe.'
            );
        }

        // Autorización única para editar perfiles. Se evalúa con los permisos
        // efectivos de la BD y dentro de la misma transacción que la escritura.
        const actorAutorizado = await permisosSensiblesService.verificarAutorizacionPerfiles({
            executor: client,
            actor,
            contexto,
            perfilClave: clave
        });

        const validados = await permisosSensiblesService.validarPermisosGestionables({
            executor: client,
            permisos,
            permisosSensibles,
            perfilClave: clave
        });
        await validarAltasPermisosPerfil(client, clave, actorAutorizado, validados, true);

        await client.query(`
            UPDATE fg_perfil
            SET nombre = COALESCE($1, nombre), visible = COALESCE($2, visible)
            WHERE clave = $3
        `, [nombre, isVisible, clave]);

        if (Array.isArray(sedes)) {
            const { altas, bajas } = await cambiosSedesPerfil(client, clave, actorAutorizado, sedes, true);
            for (const planta_key of altas) {
                await client.query('INSERT INTO fg_perfil_planta (perfil_clave, planta_key) VALUES ($1, $2)', [clave, planta_key]);
            }
            if (bajas.length) {
                await client.query('DELETE FROM fg_perfil_planta WHERE perfil_clave = $1 AND planta_key = ANY($2::varchar[])', [clave, bajas]);
                await client.query(`DELETE FROM fg_usuario_planta up USING fg_usuario u
                    WHERE up.usuario_username = u.username AND u.perfil_id = $1
                      AND up.plantas_key = ANY($2::varchar[])`, [clave, bajas]);
            }
        }

        // Los clientes que omiten una clave pueden tener un catálogo incompleto.
        // Solo una revocación explícita puede retirar una asignación.
        const revocados = permisosRevocados === undefined ? [] : (
            await permisosSensiblesService.validarPermisosGestionables({
                executor: client, permisos: permisosRevocados, perfilClave: clave
            })
        ).permisosGestionables || [];
        const revocadosOrdinarios = revocados.filter((permiso) => !PERMISOS_SENSIBLES_SET.has(permiso));
        if (revocadosOrdinarios.length > 0) {
            await client.query(`
                DELETE FROM fg_perfil_permiso
                WHERE perfil_clave = $1 AND permiso_clave = ANY($2::varchar[])
            `, [clave, revocadosOrdinarios]);
        }
        const altas = (validados.permisosGestionables || []).filter(
            (permiso) => !PERMISOS_SENSIBLES_SET.has(permiso) && !revocados.includes(permiso)
        );
        const tieneMenuDashboard = altas.includes('MENU_DASHBOARD') || (
            altas.some((permiso) => PERMISOS_SUBMODULOS_DASHBOARD.includes(permiso))
            && (await client.query(
                "SELECT 1 FROM fg_perfil_permiso WHERE perfil_clave = $1 AND permiso_clave = 'MENU_DASHBOARD'",
                [clave]
            )).rowCount > 0
        );
        for (const permiso of altas) {
            if (!tieneMenuDashboard && PERMISOS_SUBMODULOS_DASHBOARD.includes(permiso)) continue;
            await client.query(
                'INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave) VALUES ($1, $2) ON CONFLICT DO NOTHING',
                [clave, permiso]
            );
        }

        // Al revocar un módulo/submódulo gestionado en Editar Perfil, retirar
        // también sus claves ordinarias históricas (ej. DESCUENTOS_ADMINISTRAR,
        // CONFIGURACION_*, CHIPS_*) que ya no queden respaldadas por otro submódulo.
        const submodulosConOrdinarios = Object.keys(PERMISOS_ORDINARIOS_POR_SUBMODULO);
        const submodulosRevocados = revocadosOrdinarios.filter((permiso) =>
            Object.prototype.hasOwnProperty.call(PERMISOS_ORDINARIOS_POR_SUBMODULO, permiso)
        );
        if (submodulosRevocados.length > 0) {
            const vigentesRes = await client.query(`
                SELECT permiso_clave
                FROM fg_perfil_permiso
                WHERE perfil_clave = $1 AND permiso_clave = ANY($2::varchar[])
            `, [clave, submodulosConOrdinarios]);
            const submodulosVigentes = (vigentesRes.rows || []).map((row) => row.permiso_clave);
            const revocadosLegacy = obtenerPermisosOrdinariosRevocables(submodulosRevocados, submodulosVigentes);
            if (revocadosLegacy.length > 0) {
                await client.query(`
                    DELETE FROM fg_perfil_permiso
                    WHERE perfil_clave = $1 AND permiso_clave = ANY($2::varchar[])
                `, [clave, revocadosLegacy]);
            }
        }

        await permisosSensiblesService.aplicarPermisosSensibles({
            executor: client,
            perfilClave: clave,
            permisosSensibles: validados.permisosSensibles,
            revocarSensibles: revocados.filter((permiso) => PERMISOS_SENSIBLES_SET.has(permiso)),
            actor,
            actorAutorizado,
            contexto
        });

        await client.query('COMMIT');
        return { clave };
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};

exports.obtenerUsuariosPorPerfil = async (clave, executor = db) => {
    const res = await executor.query(`
        SELECT u.username, u.estado, u.user_type,
               up.nombres, up.apellidos, up.nro_documento, up.email, up.telefono
        FROM fg_usuario u
        LEFT JOIN fg_usuario_perfil up ON up.usuario_username = u.username
        WHERE u.perfil_id = $1
        ORDER BY u.username
    `, [clave]);
    return res.rows;
};

exports.eliminarPerfil = async (clave, { nuevoPerfilClave = null } = {}, actor = null, contexto = {}) => {
    if (clave === 'SISTEMAS') {
        const err = new Error('NO_DELETE_SISTEMAS');
        err.statusCode = 403;
        throw err;
    }

    const client = await db.connect();
    try {
        await client.query('BEGIN');

        // 1. Verificar existencia del perfil
        const perfilExistente = await client.query('SELECT clave, nombre FROM fg_perfil WHERE clave = $1 FOR UPDATE', [clave]);
        if (perfilExistente.rowCount === 0) {
            const err = new Error('PERFIL_NOT_FOUND');
            err.statusCode = 404;
            throw err;
        }

        // 2. Verificar que no sea el último perfil administrativo
        const perfilesAdmin = ['SISTEMAS', 'ADMINISTRADOR', 'AMINISTRADOR'];
        if (perfilesAdmin.includes(clave)) {
            const otrosAdmin = await client.query(`
                SELECT COUNT(*)::int as c 
                FROM fg_perfil 
                WHERE clave != $1 AND clave = ANY($2::varchar[])
            `, [clave, perfilesAdmin]);
            if (otrosAdmin.rows[0].c === 0 && (!nuevoPerfilClave || !perfilesAdmin.includes(nuevoPerfilClave))) {
                const err = new Error('PERFIL_ESENCIAL_REQUERIDO');
                err.statusCode = 409;
                err.message = 'No se puede eliminar el perfil porque no existe otro perfil administrativo habilitado en el sistema.';
                throw err;
            }
        }

        // 3. Consultar usuarios asignados
        const usuarios = await exports.obtenerUsuariosPorPerfil(clave, client);
        let usuariosReasignados = 0;

        if (usuarios.length > 0) {
            if (!nuevoPerfilClave) {
                const err = new Error('PERFIL_CON_USUARIOS');
                err.code = 'PERFIL_CON_USUARIOS';
                err.statusCode = 409;
                err.perfil = clave;
                err.totalUsuarios = usuarios.length;
                err.usuarios = usuarios;
                err.message = `El perfil tiene ${usuarios.length} usuario(s) asignado(s). Seleccione un perfil de reemplazo para reasignarlos.`;
                throw err;
            }

            if (nuevoPerfilClave === clave) {
                const err = new Error('PERFIL_REEMPLAZO_IDENTICO');
                err.statusCode = 400;
                err.message = 'El perfil de reemplazo debe ser diferente al perfil a eliminar.';
                throw err;
            }

            const perfilNuevo = await client.query('SELECT clave, nombre FROM fg_perfil WHERE clave = $1', [nuevoPerfilClave]);
            if (perfilNuevo.rowCount === 0) {
                const err = new Error('PERFIL_REEMPLAZO_NOT_FOUND');
                err.statusCode = 404;
                err.message = `El perfil de reemplazo '${nuevoPerfilClave}' no existe.`;
                throw err;
            }

            // Reasignar usuarios al nuevo perfil
            const reasigRes = await client.query(`
                UPDATE fg_usuario
                SET perfil_id = $1
                WHERE perfil_id = $2
            `, [nuevoPerfilClave, clave]);
            usuariosReasignados = reasigRes.rowCount;
        }

        // 4. Limpiar dependencias directas del perfil (permisos y sedes asignadas)
        await client.query('DELETE FROM fg_perfil_permiso WHERE perfil_clave = $1', [clave]);
        await client.query('DELETE FROM fg_perfil_planta WHERE perfil_clave = $1', [clave]);

        // 5. Eliminar el perfil definitivamente
        await client.query('DELETE FROM fg_perfil WHERE clave = $1', [clave]);

        await client.query('COMMIT');
        return {
            success: true,
            perfilEliminado: clave,
            usuariosReasignados,
            nuevoPerfil: nuevoPerfilClave || null
        };
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};

exports.obtenerPlantas = async (actor) => {
    const result = await db.query('SELECT key, nombre, activo FROM fg_planta ORDER BY nombre');
    if (!actor) return result.rows;
    const asignables = await sedesAsignablesPerfil(db, actor);
    return result.rows.map((sede) => ({ ...sede, asignablePerfil: asignables.has(String(sede.key)) }));
};

exports.obtenerPermisos = async () => {
    const result = await db.query(`
        SELECT clave, nombre, modulo
        FROM fg_permiso
        WHERE activo = TRUE
          AND (
              modulo = 'MENU'
              OR clave = ANY($1::varchar[])
          )
        ORDER BY modulo, nombre
    `, [PERMISOS_FAREGAS_GESTIONABLES]);
    return result.rows.filter((permiso) => !PERMISOS_OBSOLETOS_SET.has(permiso.clave));
};

/**
 * Tablas cuyo historial de negocio impide borrar un usuario, con la etiqueta que
 * se muestra al operador. Se deriva de las FK reales hacia `fg_usuario`: 30
 * constraints en 17 tablas, todas `RESTRICT` o `NO ACTION` (ninguna `CASCADE`,
 * para que el historial nunca se borre en silencio).
 *
 * `fg_usuario_sesion` y `fg_usuario_planta` NO aparecen: son dependencias
 * operativas del acceso, no historial, y se limpian antes de intentar el borrado.
 */
const HISTORIAL_USUARIO = [
    { tabla: 'fg_certificado', etiqueta: 'certificados' },
    { tabla: 'fg_operacion_comercial', etiqueta: 'operaciones comerciales' },
    { tabla: 'fg_chip', etiqueta: 'chips' },
    { tabla: 'fg_chip_movimiento', etiqueta: 'movimientos de chip' },
    { tabla: 'fg_vehiculo', etiqueta: 'vehículos' },
    { tabla: 'fg_ejecutivo', etiqueta: 'ejecutivos' },
    { tabla: 'fg_credito', etiqueta: 'créditos' },
    { tabla: 'fg_debito', etiqueta: 'débitos' },
    { tabla: 'fg_descuento', etiqueta: 'descuentos' },
    { tabla: 'fg_descuentocliente', etiqueta: 'descuentos de cliente' },
    { tabla: 'fg_descuentocomprobante', etiqueta: 'descuentos de comprobante' },
    { tabla: 'fg_descuentodetalle', etiqueta: 'detalles de descuento' },
    { tabla: 'fg_documento_anulacion', etiqueta: 'anulaciones de documento' },
    { tabla: 'fg_documento_electronico_operacion', etiqueta: 'documentos electrónicos' },
    { tabla: 'fg_auditoria_config', etiqueta: 'registros de auditoría' }
];

/** Nombres de columna por los que cada tabla referencia al usuario. */
const COLUMNAS_REFERENCIA = {
    fg_certificado: ['usuario_creacion', 'usuario_modificacion'],
    fg_operacion_comercial: ['usuario_creacion', 'usuario_modificacion'],
    fg_chip: ['creado_por', 'actualizado_por'],
    fg_chip_movimiento: ['usuario'],
    fg_vehiculo: ['usuario_creacion', 'usuario_modificacion'],
    fg_ejecutivo: ['username', 'usuario_creacion', 'usuario_modificacion'],
    fg_credito: ['usuario_creacion', 'usuario_modificacion'],
    fg_debito: ['usuario_creacion', 'usuario_modificacion'],
    fg_descuento: ['usuario_creacion', 'usuario_modificacion'],
    fg_descuentocliente: ['usuario_creacion', 'usuario_modificacion'],
    fg_descuentocomprobante: ['usuario_creacion', 'usuario_modificacion'],
    fg_descuentodetalle: ['usuario_creacion', 'usuario_modificacion'],
    fg_documento_anulacion: ['usuario_creacion', 'usuario_modificacion'],
    fg_documento_electronico_operacion: ['usuario_creacion'],
    fg_auditoria_config: ['username']
};

/**
 * Consulta qué historial bloquea a un usuario, para poder decirlo en el mensaje
 * en vez de devolver un 500 genérico. Usa `to_regclass` para no fallar si una
 * tabla llegara a no existir en alguna instalación.
 */
const detectarHistorial = async (username, executor) => {
    const bloqueos = [];
    for (const { tabla, etiqueta } of HISTORIAL_USUARIO) {
        const columnas = COLUMNAS_REFERENCIA[tabla] || ['username'];
        const existe = (await executor.query(
            `SELECT to_regclass($1::text) IS NOT NULL AS existe`, [`public.${tabla}`])).rows[0].existe;
        if (!existe) continue;
        // Los parámetros empiezan en $1: el nombre de la tabla va interpolado en
        // el FROM porque no puede ser un parámetro de binding.
        const condiciones = columnas
            .map((columna, indice) => `${columna} = $${indice + 1}`)
            .join(' OR ');
        const total = (await executor.query(
            `SELECT COUNT(*)::int AS n FROM ${tabla} WHERE ${condiciones}`,
            columnas.map(() => username))).rows[0].n;
        if (total > 0) bloqueos.push({ tabla, etiqueta, total });
    }
    return bloqueos;
};

const errorHistorial = (username, bloqueos) => {
    const error = new Error('HAS_HISTORIAL');
    error.code = 'USUARIO_CON_HISTORIAL';
    error.statusCode = 409;
    error.username = username;
    error.bloqueos = bloqueos;
    return error;
};

exports.desactivarUsuario = async (username, actor = null) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const uRes = await client.query('SELECT username, perfil_id, estado FROM fg_usuario WHERE username = $1', [username]);
        if (uRes.rowCount === 0) throw new Error('USER_NOT_FOUND');
        const usuario = uRes.rows[0];

        const esAdmin = ['SISTEMAS', 'ADMINISTRADOR', 'AMINISTRADOR'].includes(usuario.perfil_id);
        if (esAdmin && usuario.estado) {
            const activeAdmins = (await client.query(`
                SELECT COUNT(*)::int as c
                FROM fg_usuario
                WHERE estado = true
                  AND username != $1
                  AND perfil_id = ANY($2::varchar[])
            `, [username, ['SISTEMAS', 'ADMINISTRADOR', 'AMINISTRADOR']])).rows[0].c;
            if (activeAdmins === 0) {
                const err = new Error('LAST_ACTIVE_ADMIN');
                err.code = 'LAST_ACTIVE_ADMIN';
                err.statusCode = 409;
                err.message = 'No se puede desactivar la última cuenta administradora activa del sistema.';
                throw err;
            }
        }

        // Revocar sesiones activas
        const sesiones = await client.query('DELETE FROM fg_usuario_sesion WHERE usuario_username = $1 RETURNING id', [username]);
        // Se preservan sus plantas asociadas en fg_usuario_planta para que no pierda su configuración si se vuelve a activar
        await client.query('UPDATE fg_usuario SET estado = false WHERE username = $1', [username]);

        await client.query('COMMIT');
        return {
            success: true,
            username,
            estado: false,
            sesionesCerradas: sesiones.rowCount,
            mensaje: 'Usuario desactivado exitosamente y sesiones revocadas.'
        };
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};

exports.activarUsuario = async (username) => {
    const res = await db.query('UPDATE fg_usuario SET estado = true WHERE username = $1 RETURNING username, estado', [username]);
    if (res.rowCount === 0) throw new Error('USER_NOT_FOUND');
    return { success: true, username: res.rows[0].username, estado: true };
};

exports.eliminarUsuario = async (username, actor = null) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');

        const uRes = await client.query('SELECT username, perfil_id, estado FROM fg_usuario WHERE username = $1 FOR UPDATE', [username]);
        if (uRes.rowCount === 0) throw new Error('USER_NOT_FOUND');
        const usuario = uRes.rows[0];

        // Impedir eliminar el último administrador activo
        const esAdmin = ['SISTEMAS', 'ADMINISTRADOR', 'AMINISTRADOR'].includes(usuario.perfil_id);
        if (esAdmin && usuario.estado) {
            const activeAdmins = (await client.query(`
                SELECT COUNT(*)::int as c
                FROM fg_usuario
                WHERE estado = true
                  AND username != $1
                  AND perfil_id = ANY($2::varchar[])
            `, [username, ['SISTEMAS', 'ADMINISTRADOR', 'AMINISTRADOR']])).rows[0].c;
            if (activeAdmins === 0) {
                const err = new Error('No se puede eliminar la última cuenta administradora activa del sistema.');
                err.code = 'LAST_ACTIVE_ADMIN';
                err.statusCode = 409;
                throw err;
            }
        }

        // Revocar sesiones inmediatamente
        const sesiones = await client.query(
            'DELETE FROM fg_usuario_sesion WHERE usuario_username = $1 RETURNING id', [username]);

        // Comprobar historial operativo (certificados, operaciones comerciales, chips, auditoría, etc.)
        const bloqueos = await detectarHistorial(username, client);

        if (bloqueos.length > 0) {
            // Si tiene historial operativo o auditoría, se realiza desactivación lógica segura
            // Preservando fg_usuario_planta y toda trazabilidad histórica
            await client.query('UPDATE fg_usuario SET estado = false WHERE username = $1', [username]);
            await client.query('COMMIT');
            return {
                success: true,
                accion: 'DESACTIVADO',
                tipo: 'DESACTIVACION_HISTORICA',
                username,
                sesionesCerradas: sesiones.rowCount,
                mensaje: `El usuario ${username} cuenta con historial asociado (${bloqueos.map(b => `${b.total} ${b.etiqueta}`).join(', ')}). Fue desactivado y sus sesiones cerradas para preservar la trazabilidad histórica.`,
                bloqueos
            };
        }

        // Si NO tiene historial operativo ni dependencias, proceder con borrado físico limpio
        // Limpiando asignaciones a plantas de forma segura
        await client.query('DELETE FROM fg_usuario_planta WHERE usuario_username = $1', [username]);

        try {
            const eliminado = await client.query(
                'DELETE FROM fg_usuario WHERE username = $1 RETURNING username', [username]);
            await client.query('COMMIT');
            return {
                success: true,
                accion: 'ELIMINADO',
                tipo: 'ELIMINACION_DEFINITIVA',
                username: eliminado.rows[0]?.username ?? username,
                sesionesCerradas: sesiones.rowCount,
                mensaje: `Usuario ${username} eliminado definitivamente del sistema.`
            };
        } catch (delErr) {
            // Si fallara por una clave foránea residual no indexada, preservar desactivando
            if (delErr.code === '23503') {
                await client.query('UPDATE fg_usuario SET estado = false WHERE username = $1', [username]);
                await client.query('COMMIT');
                return {
                    success: true,
                    accion: 'DESACTIVADO',
                    tipo: 'DESACTIVACION_HISTORICA',
                    username,
                    sesionesCerradas: sesiones.rowCount,
                    mensaje: `El usuario ${username} posee referencias en base de datos. Fue desactivado preventivamente para preservar la integridad referencial.`
                };
            }
            throw delErr;
        }
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};

exports._private = { HISTORIAL_USUARIO, COLUMNAS_REFERENCIA, detectarHistorial };

// MAESTROS DE PERSONA Y GEOGRAFIA
exports.getMaestrosPersona = async () => {
    const doc = await db.query("SELECT key, nombre FROM tipodocumentoidentidad ORDER BY nombre");
    const paises = await db.query("SELECT key, nombre FROM pais ORDER BY nombre");
    return {
        tiposDocumentos: doc.rows,
        paises: paises.rows
    };
};

exports.getDepartamentos = async (paisKey) => {
    const res = await db.query("SELECT key, nombre FROM departamento WHERE pais_key = $1 ORDER BY nombre", [paisKey]);
    return res.rows;
};

exports.getProvincias = async (departamentoKey) => {
    const res = await db.query("SELECT key, nombre FROM provincia WHERE departamento_key = $1 ORDER BY nombre", [departamentoKey]);
    return res.rows;
};

exports.getDistritos = async (provinciaKey) => {
    const res = await db.query("SELECT key, nombre FROM distrito WHERE provincia_key = $1 ORDER BY nombre", [provinciaKey]);
    return res.rows;
};

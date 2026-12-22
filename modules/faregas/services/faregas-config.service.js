const db = require('../../../config/database');
const paginacion = require('./faregas-paginacion.rules');
const categoriasImpactoService = require('./faregas-categorias-impacto.service');
const { tieneAccesoGlobal } = require('./faregas-acceso-sedes.service');

const TIPOS_FLUJO = new Set(['CERTIFICACION', 'SERVICIO_COMPLEMENTARIO', 'TALLER_INSPECCION']);

const validarConfiguracionServicio = async (client, servicio) => {
    if (!TIPOS_FLUJO.has(servicio.tipo_flujo)) throw new Error('TIPO_FLUJO_INVALIDO');

    if (servicio.tipo_flujo === 'CERTIFICACION' || servicio.tipo_flujo === 'TALLER_INSPECCION') {
        if (!servicio.requiere_certificado) throw new Error('CERTIFICACION_REQUIERE_CERTIFICADO');

        const combinacionValida =
            ((servicio.tipo_certificado_clave === 'GNV_ANUAL' || servicio.tipo_certificado_clave === 'GLP_ANUAL')
                && ['INICIAL', 'ANUAL'].includes(servicio.modalidad))
            || (servicio.tipo_certificado_clave === 'CONFORMIDAD' && servicio.modalidad === null)
            || (servicio.tipo_flujo === 'TALLER_INSPECCION'
                && servicio.tipo_certificado_clave === 'TALLER_INSPECCION'
                && servicio.modalidad === null);
        if (!combinacionValida) throw new Error('CERTIFICADO_BASE_INCOMPATIBLE');

        const tipo = await client.query(
            'SELECT 1 FROM fg_tipo_certificado WHERE clave = $1 AND activo = TRUE',
            [servicio.tipo_certificado_clave]
        );
        if (tipo.rowCount === 0) throw new Error('CERTIFICADO_BASE_NO_DISPONIBLE');
    }

    if (servicio.tipo_flujo === 'SERVICIO_COMPLEMENTARIO' && servicio.requiere_certificado) {
        throw new Error('SERVICIO_COMPLEMENTARIO_NO_GENERA_CERTIFICADO');
    }

    if (servicio.formato_id != null) {
        if (!servicio.requiere_certificado) throw new Error('FORMATO_REQUIERE_CERTIFICADO');
        const formato = await client.query(
            'SELECT id FROM fg_certificado_formato WHERE id = $1 AND activo = TRUE',
            [servicio.formato_id]
        );
        if (formato.rowCount === 0) throw new Error('FORMATO_NO_DISPONIBLE');
    }
};

exports.validarConfiguracionServicio = validarConfiguracionServicio;

exports.registrarAuditoria = async (client, { username, entidad, accion, identificador, detalles, planta_key, ip_direccion }) => {
    await client.query(`
        INSERT INTO fg_auditoria_config 
        (username, entidad, accion, identificador, detalles, planta_key, ip_direccion)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
    `, [username, entidad, accion, identificador, JSON.stringify(detalles), planta_key, ip_direccion]);
};

exports.getSedes = async (filtros = {}) => {
    const { page, limit, offset } = paginacion.normalizarPaginacion(filtros);
    const params = [];
    const condiciones = [];
    if (filtros.buscar) {
        params.push(`%${filtros.buscar}%`);
        const patron = `$${params.length}`;
        // La condicion obligatoria es el NOMBRE de la sede. Ademas se acepta
        // el codigo y la empresa, para que el mismo campo sirva de busqueda
        // amplia. ILIKE => parcial y case-insensitive.
        condiciones.push(
            `(p.nombre ILIKE ${patron} OR p.key ILIKE ${patron} OR e.nombre ILIKE ${patron})`
        );
    }
    const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';

    const FROM = `
        FROM fg_planta p
        JOIN fg_empresa e ON e.key = p.empresa_key
    `;

    // COUNT con los MISMOS filtros que el listado, para que el total sea el del
    // resultado filtrado y no la cantidad de filas de la pagina.
    const conteo = await db.query(`SELECT COUNT(*)::int AS total ${FROM} ${where}`, params);

    // El ORDER BY de negocio se conserva; la paginacion va DESPUES.
    // `todos: true` existe para los catálogos auxiliares (selects de empresa y
    // sede) que necesitan el conjunto completo. La pantalla de administración
    // NUNCA lo usa: ahí sí va paginada.
    const paginacionSql = filtros.todos
        ? ''
        : `LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    const result = await db.query(`
    SELECT p.key, p.nombre, p.direccion, p.telefono, p.correo, p.activo,
    p.empresa_key, e.nombre AS empresa_nombre,
    (SELECT COUNT(*) FROM fg_tarifa t WHERE t.planta_key = p.key AND t.activo = true) as total_tarifas
    ${FROM} ${where}
    ORDER BY p.activo DESC, p.nombre ASC
    ${paginacionSql}
    `, filtros.todos ? params : [...params, limit, offset]);

    return paginacion.respuestaPaginada(
        result.rows,
        Number(conteo.rows[0]?.total || 0),
        page,
        limit
    );
};

exports.crearSede = async (sede, username, ip_direccion) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');

        const check = await client.query('SELECT key FROM fg_planta WHERE key = $1', [sede.key]);
        if (check.rows.length > 0) throw new Error('Ya existe una sede con ese código (key).');

        await client.query(`
            INSERT INTO fg_planta (key, nombre, direccion, telefono, correo, activo, empresa_key)
            VALUES ($1, $2, $3, $4, $5, $6, $7)
        `, [sede.key, sede.nombre, sede.direccion, sede.telefono, sede.correo || null, false, sede.empresa_key || 'FAREGAS']);

        await this.registrarAuditoria(client, {
            username, entidad: 'SEDE', accion: 'CREAR_SEDE', identificador: sede.key,
            detalles: { despues: { ...sede, activo: false } },
            planta_key: sede.key, ip_direccion
        });

        await client.query('COMMIT');
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};

// EMPRESAS

exports.getEmpresas = async () => {
    const result = await db.query(`
        SELECT e.key, e.nombre, e.ruc, e.direccion, e.telefono,
               e.cuenta_banco_nacion, e.activo,
               COUNT(p.key)::int AS total_sedes
        FROM fg_empresa e
        LEFT JOIN fg_planta p ON p.empresa_key = e.key
        GROUP BY e.key, e.nombre, e.ruc, e.direccion, e.telefono,
                 e.cuenta_banco_nacion, e.activo
        ORDER BY e.activo DESC, e.nombre ASC
    `);
    return result.rows;
};

exports.crearEmpresa = async (empresa, username, ip_direccion) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        await client.query(`
            INSERT INTO fg_empresa (
                key, nombre, ruc, direccion, telefono,
                cuenta_banco_nacion, activo
            ) VALUES ($1, $2, $3, $4, $5, $6, TRUE)
        `, [empresa.key, empresa.nombre, empresa.ruc, empresa.direccion, empresa.telefono, empresa.cuenta_banco_nacion]);
        await this.registrarAuditoria(client, {
            username, entidad: 'EMPRESA', accion: 'CREAR_EMPRESA', identificador: empresa.key,
            detalles: { despues: { ...empresa, activo: true } },
            planta_key: null, ip_direccion
        });
        await client.query('COMMIT');
    } catch (error) {
        await client.query('ROLLBACK');
        if (error.code === '23505') throw new Error('EMPRESA_DUPLICADA');
        throw error;
    } finally {
        client.release();
    }
};

exports.editarEmpresa = async (key, empresa, username, ip_direccion) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const actual = await client.query('SELECT * FROM fg_empresa WHERE key = $1 FOR UPDATE', [key]);
        if (actual.rowCount === 0) throw new Error('EMPRESA_NO_ENCONTRADA');
        await client.query(`
            UPDATE fg_empresa
            SET nombre = $1, ruc = $2, direccion = $3, telefono = $4,
                cuenta_banco_nacion = $5, fecha_modificacion = CURRENT_TIMESTAMP
            WHERE key = $6
        `, [empresa.nombre, empresa.ruc, empresa.direccion, empresa.telefono, empresa.cuenta_banco_nacion, key]);
        await this.registrarAuditoria(client, {
            username, entidad: 'EMPRESA', accion: 'EDITAR_EMPRESA', identificador: key,
            detalles: { antes: actual.rows[0], despues: { ...actual.rows[0], ...empresa } },
            planta_key: null, ip_direccion
        });
        await client.query('COMMIT');
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
};

exports.cambiarEstadoEmpresa = async (key, activo, username, ip_direccion) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const actual = await client.query('SELECT * FROM fg_empresa WHERE key = $1 FOR UPDATE', [key]);
        if (actual.rowCount === 0) throw new Error('EMPRESA_NO_ENCONTRADA');
        await client.query(`
            UPDATE fg_empresa
            SET activo = $1, fecha_modificacion = CURRENT_TIMESTAMP
            WHERE key = $2
        `, [activo, key]);
        await this.registrarAuditoria(client, {
            username, entidad: 'EMPRESA', accion: activo ? 'ACTIVAR_EMPRESA' : 'DESACTIVAR_EMPRESA',
            identificador: key,
            detalles: { antes: { activo: actual.rows[0].activo }, despues: { activo } },
            planta_key: null, ip_direccion
        });
        await client.query('COMMIT');
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
};

exports.asignarEmpresaSede = async (plantaKey, empresaKey, username, ip_direccion) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const planta = await client.query('SELECT * FROM fg_planta WHERE key = $1 FOR UPDATE', [plantaKey]);
        if (planta.rowCount === 0) throw new Error('SEDE_NO_ENCONTRADA');
        const empresa = await client.query('SELECT key, nombre FROM fg_empresa WHERE key = $1 AND activo = TRUE', [empresaKey]);
        if (empresa.rowCount === 0) throw new Error('EMPRESA_NO_DISPONIBLE');
        await client.query('UPDATE fg_planta SET empresa_key = $1 WHERE key = $2', [empresaKey, plantaKey]);
        await this.registrarAuditoria(client, {
            username, entidad: 'SEDE', accion: 'ASIGNAR_EMPRESA', identificador: plantaKey,
            detalles: {
                antes: { empresa_key: planta.rows[0].empresa_key },
                despues: { empresa_key: empresaKey, empresa_nombre: empresa.rows[0].nombre }
            },
            planta_key: plantaKey, ip_direccion
        });
        await client.query('COMMIT');
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
};

/** Alcance administrativo: incluye sedes inactivas, que esta pantalla también lista. */
const puedeAdministrarSede = async (client, usuario, plantaKey) => {
    if (await tieneAccesoGlobal(client, usuario.perfil_id)) return true;
    const asignada = await client.query(`
        SELECT 1
        FROM fg_usuario_planta up
        JOIN fg_perfil_planta pp ON pp.planta_key = up.plantas_key AND pp.perfil_clave = $2
        WHERE up.usuario_username = $1 AND up.plantas_key = $3
    `, [usuario.username, usuario.perfil_id, plantaKey]);
    return asignada.rowCount > 0;
};

exports.actualizarContactoSede = async (key, { telefono, correo }, usuario, ip_direccion) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const { rows: [sede] } = await client.query(
            'SELECT key, nombre, telefono, correo FROM fg_planta WHERE key = $1 FOR UPDATE', [key]
        );
        if (!sede) throw new Error('SEDE_NO_ENCONTRADA');
        if (!await puedeAdministrarSede(client, usuario, key)) throw new Error('SEDE_NO_AUTORIZADA');

        if (sede.telefono !== telefono || sede.correo !== correo) {
            await client.query('UPDATE fg_planta SET telefono = $1, correo = $2 WHERE key = $3', [telefono, correo, key]);
            await this.registrarAuditoria(client, {
                username: usuario.username, entidad: 'SEDE', accion: 'EDITAR_CONTACTO_SEDE', identificador: key,
                detalles: {
                    antes: { telefono: sede.telefono, correo: sede.correo },
                    despues: { telefono, correo }
                },
                planta_key: key, ip_direccion
            });
        }
        await client.query('COMMIT');
        return { key: sede.key, nombre: sede.nombre, telefono, correo };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
};

exports.editarSede = async (key, sede, username, ip_direccion) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');

        const check = await client.query('SELECT * FROM fg_planta WHERE key = $1', [key]);
        if (check.rows.length === 0) throw new Error('Sede no encontrada.');
        const anterior = check.rows[0];
        const correo = sede.correo === undefined ? anterior.correo : (sede.correo || null);

        await client.query(`
            UPDATE fg_planta SET nombre = $1, direccion = $2, telefono = $3, correo = $4
            WHERE key = $5
        `, [sede.nombre, sede.direccion, sede.telefono, correo, key]);

        await this.registrarAuditoria(client, {
            username, entidad: 'SEDE', accion: 'EDITAR_SEDE', identificador: key,
            detalles: { 
                antes: { nombre: anterior.nombre, direccion: anterior.direccion, telefono: anterior.telefono, correo: anterior.correo },
                despues: { nombre: sede.nombre, direccion: sede.direccion, telefono: sede.telefono, correo }
            },
            planta_key: key, ip_direccion
        });

        await client.query('COMMIT');
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};
exports.cambiarEstadoSede = async (key, activo, username, ip_direccion) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        
        const check = await client.query('SELECT * FROM fg_planta WHERE key = $1', [key]);
        if (check.rows.length === 0) throw new Error('Sede no encontrada.');
        const anterior = check.rows[0];

        await client.query(`
            UPDATE fg_planta SET activo = $1 WHERE key = $2
        `, [activo, key]);

        await this.registrarAuditoria(client, {
            username, entidad: 'SEDE', accion: activo ? 'ACTIVAR_SEDE' : 'DESACTIVAR_SEDE', identificador: key,
            detalles: { 
                antes: { nombre: anterior.nombre, activo: anterior.activo },
                despues: { nombre: anterior.nombre, activo: activo }
            },
            planta_key: key, ip_direccion
        });

        await client.query('COMMIT');
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};

// SERVICIOS

const tasasSpotPorCodigo = { '020': 12, '022': 12, '025': 10, '037': 12 };

const obtenerSoporteSpotServicio = async (queryable = db) => {
    const { tieneColumna } = require('./faregas-columna-compat.service');
    return (await Promise.all([
        tieneColumna('fg_servicio', 'sujeto_detraccion', queryable),
        tieneColumna('fg_servicio', 'detraccion_codigo', queryable),
        tieneColumna('fg_servicio', 'detraccion_porcentaje', queryable)
    ])).every(Boolean);
};

const normalizarClasificacionSpotServicio = (servicio) => {
    const sujeto = servicio.sujeto_detraccion == null ? null : Boolean(servicio.sujeto_detraccion);
    const codigo = sujeto === true ? String(servicio.detraccion_codigo || '').trim() : null;
    const porcentaje = sujeto === true ? Number(servicio.detraccion_porcentaje) : null;
    if (sujeto === true && (!codigo || !Number.isFinite(porcentaje) || porcentaje <= 0)) {
        throw new Error('CLASIFICACION_SPOT_INCOMPLETA');
    }
    if (sujeto === true && !tasasSpotPorCodigo[codigo]) {
        throw new Error('CLASIFICACION_SPOT_NO_RECONOCIDA');
    }
    if (sujeto === true && tasasSpotPorCodigo[codigo] !== porcentaje) {
        throw new Error('CLASIFICACION_SPOT_INCONSISTENTE');
    }
    return { sujeto, codigo, porcentaje };
};

exports.getServicios = async () => {
    const soportaSpot = await obtenerSoporteSpotServicio(db);
    const result = await db.query(`
        SELECT 
            s.id, s.codigo, s.nombre, s.familia, s.categoria_id,
            c.codigo AS categoria_codigo, c.nombre AS categoria_nombre,
            s.tipo_flujo, s.tipo_certificado_clave, s.modalidad, s.requiere_certificado,
            s.formato_id, f.codigo AS formato_codigo, f.nombre AS formato_nombre,
            f.motor AS formato_motor,
            s.requiere_vehiculo, s.activo, s.orden,
            ${soportaSpot ? 's.sujeto_detraccion' : 'NULL::boolean'} AS sujeto_detraccion,
            ${soportaSpot ? 's.detraccion_codigo' : 'NULL::varchar'} AS detraccion_codigo,
            ${soportaSpot ? 's.detraccion_porcentaje' : 'NULL::numeric'} AS detraccion_porcentaje
        FROM fg_servicio s
        JOIN fg_categoria_servicio c ON c.id = s.categoria_id
        LEFT JOIN fg_certificado_formato f ON f.id = s.formato_id
        ORDER BY s.orden ASC, c.orden ASC, s.nombre ASC
    `);
    return result.rows;
};

const obtenerCategoriaActiva = async (client, categoriaId) => {
    const result = await client.query(
        'SELECT id, codigo, nombre FROM fg_categoria_servicio WHERE id = $1 AND activo = TRUE',
        [categoriaId]
    );
    if (result.rowCount === 0) throw new Error('CATEGORIA_NO_DISPONIBLE');
    return result.rows[0];
};

exports.crearServicio = async (servicio, username, ip_direccion) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        
        const check = await client.query('SELECT codigo FROM fg_servicio WHERE codigo = $1', [servicio.codigo]);
        if (check.rows.length > 0) throw new Error('Ya existe un servicio con ese código.');
        const categoria = await obtenerCategoriaActiva(client, servicio.categoria_id);
        await validarConfiguracionServicio(client, servicio);
        const spot = normalizarClasificacionSpotServicio(servicio);
        const soportaSpot = await obtenerSoporteSpotServicio(client);
        if (!soportaSpot && spot.sujeto !== null) throw new Error('MIGRACION_DETRACCIONES_REQUERIDA');

        let familia = categoria.codigo;
        if (servicio.tipo_certificado_clave === 'GNV_ANUAL') familia = 'GNV';
        else if (servicio.tipo_certificado_clave === 'GLP_ANUAL') familia = 'GLP';
        else if (servicio.tipo_certificado_clave === 'CONFORMIDAD') familia = 'CONFORMIDAD';

        const res = await client.query(`
            INSERT INTO fg_servicio (
                codigo, nombre, familia, categoria_id, tipo_flujo, tipo_certificado_clave,
                modalidad, requiere_certificado, formato_id, requiere_vehiculo, activo, orden
                ${soportaSpot ? ', sujeto_detraccion, detraccion_codigo, detraccion_porcentaje' : ''}
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12${soportaSpot ? ', $13, $14, $15' : ''})
            RETURNING id, formato_id
        `, [
            servicio.codigo, servicio.nombre, familia, categoria.id,
            servicio.tipo_flujo, servicio.tipo_certificado_clave, servicio.modalidad,
            servicio.requiere_certificado, servicio.formato_id ?? null,
            servicio.requiere_vehiculo, true, servicio.orden,
            ...(soportaSpot ? [spot.sujeto, spot.codigo, spot.porcentaje] : [])
        ]);

        await this.registrarAuditoria(client, {
            username, 
            entidad: 'SERVICIO', 
            accion: 'CREAR_SERVICIO', 
            identificador: servicio.codigo,
            detalles: { despues: { ...servicio, familia, activo: true } },
            planta_key: null, 
            ip_direccion
        });

        await client.query('COMMIT');
        return res.rows[0];
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};

exports.editarServicio = async (id, servicio, username, ip_direccion) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        
        const check = await client.query('SELECT * FROM fg_servicio WHERE id = $1', [id]);
        if (check.rows.length === 0) throw new Error('Servicio no encontrado.');
        const anterior = check.rows[0];
        const categoria = await obtenerCategoriaActiva(client, servicio.categoria_id);
        await validarConfiguracionServicio(client, servicio);
        const spot = normalizarClasificacionSpotServicio(servicio);
        const soportaSpot = await obtenerSoporteSpotServicio(client);
        if (!soportaSpot && spot.sujeto !== null) throw new Error('MIGRACION_DETRACCIONES_REQUERIDA');

        let familia = categoria.codigo;
        if (servicio.tipo_certificado_clave === 'GNV_ANUAL') familia = 'GNV';
        else if (servicio.tipo_certificado_clave === 'GLP_ANUAL') familia = 'GLP';
        else if (servicio.tipo_certificado_clave === 'CONFORMIDAD') familia = 'CONFORMIDAD';

        // `formato_id` NO se toca salvo que venga explícitamente en la petición.
        // La plantilla del certificado se configura en otro flujo (formatos), así
        // que editar el nombre o las sedes de una operación no debe borrarle la
        // plantilla ya asignada. Un cliente antiguo que sí lo mande sigue
        // funcionando igual, y para quitarlo de verdad está
        // `asignarFormatoAServicio(id, null)`.
        const tocarFormato = Object.prototype.hasOwnProperty.call(servicio, 'formato_id')
            && servicio.formato_id !== undefined;
        let formatoFinal = tocarFormato ? servicio.formato_id : anterior.formato_id;

        // CORRECCIÓN MÍNIMA: Si se está configurando para que NO genere certificado,
        // o si cambia la clave de tipo de certificado (base incompatible),
        // el formato base pierde sentido y debe desvincularse.
        if (!servicio.requiere_certificado || servicio.tipo_certificado_clave !== anterior.tipo_certificado_clave) {
            formatoFinal = null;
        }

        await client.query(`
            UPDATE fg_servicio SET 
                nombre = $1, 
                familia = $2, 
                categoria_id = $3,
                tipo_flujo = $4,
                tipo_certificado_clave = $5,
                modalidad = $6,
                requiere_certificado = $7,
                formato_id = $8,
                requiere_vehiculo = $9,
                orden = $10
                ${soportaSpot ? ', sujeto_detraccion = $11, detraccion_codigo = $12, detraccion_porcentaje = $13' : ''}
            WHERE id = $${soportaSpot ? '14' : '11'}
            RETURNING id, formato_id
        `, [
            servicio.nombre, familia, categoria.id, servicio.tipo_flujo, servicio.tipo_certificado_clave,
            servicio.modalidad, servicio.requiere_certificado, formatoFinal,
            servicio.requiere_vehiculo, servicio.orden,
            ...(soportaSpot ? [spot.sujeto, spot.codigo, spot.porcentaje, id] : [id])
        ]);

        await this.registrarAuditoria(client, {
            username, 
            entidad: 'SERVICIO', 
            accion: 'EDITAR_SERVICIO', 
            identificador: anterior.codigo,
            detalles: {
                antes: {
                    nombre: anterior.nombre, familia: anterior.familia, categoria_id: anterior.categoria_id, tipo_flujo: anterior.tipo_flujo, tipo_certificado_clave: anterior.tipo_certificado_clave,
                    modalidad: anterior.modalidad, requiere_certificado: anterior.requiere_certificado, formato_id: anterior.formato_id,
                    requiere_vehiculo: anterior.requiere_vehiculo, orden: anterior.orden
                },
                despues: { ...servicio, familia, formato_id: formatoFinal }
            },
            planta_key: null, 
            ip_direccion
        });

        await client.query('COMMIT');
        return { id, formato_id: formatoFinal ?? null };
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};



// CATEGORÍAS

exports.getCategorias = async ({ soloActivas = false } = {}) => {
    const result = await db.query(`
        SELECT c.id, c.codigo, c.nombre, c.descripcion, c.activo,
               c.fecha_creacion, c.fecha_modificacion,
               (
                   SELECT COUNT(*)::int
                   FROM fg_producto_facturacion p
                   WHERE p.categoria_id = c.id
               ) AS productos_vinculados,
               (
                   SELECT COUNT(*)::int
                   FROM fg_servicio s
                   WHERE s.categoria_id = c.id
               ) AS servicios_vinculados
        FROM fg_categoria_servicio c
        ${soloActivas ? 'WHERE c.activo = TRUE' : ''}
        ORDER BY c.codigo ASC, c.nombre ASC
    `);
    return result.rows;
};

/**
 * Crea la categoría. `orden` NO lo define el usuario: se calcula aquí como
 * MAX(orden) + 10 para que la nueva quede al final del grupo. El valor sigue
 * siendo necesario porque Catálogo, Tarifas y Descuentos ordenan por
 * `c.orden` para agrupar los servicios de cada categoría; eliminar la columna
 * cambiaría el agrupamiento de esas pantallas.
 */
exports.crearCategoria = async (categoria, username, ip_direccion) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const result = await client.query(`
            INSERT INTO fg_categoria_servicio
                (codigo, nombre, descripcion, activo, orden)
            VALUES ($1, $2, $3, TRUE,
                (SELECT COALESCE(MAX(orden), 0) + 10 FROM fg_categoria_servicio))
            RETURNING id
        `, [categoria.codigo, categoria.nombre, categoria.descripcion]);
        await this.registrarAuditoria(client, {
            username, entidad: 'CATEGORIA', accion: 'CREAR_CATEGORIA',
            identificador: categoria.codigo,
            detalles: { despues: { ...categoria, activo: true } },
            planta_key: null, ip_direccion
        });
        await client.query('COMMIT');
        return result.rows[0].id;
    } catch (error) {
        await client.query('ROLLBACK');
        if (error.code === '23505') throw new Error('Ya existe una categoría con ese código.');
        throw error;
    } finally {
        client.release();
    }
};

exports.editarCategoria = async (id, categoria, username, ip_direccion) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const actual = await client.query('SELECT * FROM fg_categoria_servicio WHERE id = $1 FOR UPDATE', [id]);
        if (actual.rowCount === 0) throw new Error('Categoría no encontrada.');
        // `orden` NO se toca: es un valor interno de agrupación. Si se
        // actualizara con el dato del formulario, editar una categoría sin
        // mandarlo la dejaría en 0 y la reordenaría en Catálogo/Tarifas.
        await client.query(`
            UPDATE fg_categoria_servicio
            SET nombre = $1, descripcion = $2, fecha_modificacion = CURRENT_TIMESTAMP
            WHERE id = $3
        `, [categoria.nombre, categoria.descripcion, id]);
        await this.registrarAuditoria(client, {
            username, entidad: 'CATEGORIA', accion: 'EDITAR_CATEGORIA',
            identificador: actual.rows[0].codigo,
            detalles: {
                antes: actual.rows[0],
                despues: { ...actual.rows[0], ...categoria }
            },
            planta_key: null, ip_direccion
        });
        await client.query('COMMIT');
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
};

exports.eliminarCategoria = async (id, username, ip_direccion, opciones = {}) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const actual = await client.query(
            'SELECT * FROM fg_categoria_servicio WHERE id = $1 FOR UPDATE',
            [id]
        );
        if (actual.rowCount === 0) throw new Error('CATEGORIA_NO_ENCONTRADA');

        const impacto = await categoriasImpactoService.calcularImpactoEnTransaccion(
            client, id, actual.rows[0]
        );
        if (impacto.requiereConfirmacion && opciones.confirmarTodo !== true) {
            const error = new Error('CONFIRMAR_IMPACTO_CATEGORIA');
            error.detalles = { impacto };
            throw error;
        }

        let limpieza = {
            serviciosEliminados: 0,
            tarifasEliminadas: 0,
            reglasEliminadas: 0,
            operacionesEliminadas: 0,
            certificadosEliminados: 0,
            facturacionesEliminadas: 0,
            comprobantesLocalesEliminados: 0
        };
        if (impacto.servicios.length > 0) {
            limpieza = await categoriasImpactoService.eliminarServiciosYDependencias(client, impacto);
        }

        if (impacto.productos.length > 0) {
            await client.query(`
                UPDATE fg_producto_facturacion
                SET categoria_id = NULL,
                    fecha_modificacion = CURRENT_TIMESTAMP
                WHERE categoria_id = $1
            `, [id]);
        }

        const eliminado = await client.query(
            'DELETE FROM fg_categoria_servicio WHERE id = $1',
            [id]
        );
        if (eliminado.rowCount !== 1) {
            const error = new Error('CATEGORIA_NO_ELIMINADA');
            error.status = 409;
            throw error;
        }

        const resumen = {
            categoriaEliminada: {
                id: Number(actual.rows[0].id),
                codigo: actual.rows[0].codigo,
                nombre: actual.rows[0].nombre
            },
            productosDesvinculados: impacto.productos.length,
            serviciosEliminados: limpieza.serviciosEliminados,
            tarifasEliminadas: limpieza.tarifasEliminadas,
            reglasEliminadas: limpieza.reglasEliminadas,
            operacionesEliminadas: limpieza.operacionesEliminadas,
            certificadosEliminados: limpieza.certificadosEliminados,
            facturacionesEliminadas: limpieza.facturacionesEliminadas,
            comprobantesLocalesEliminados: limpieza.comprobantesLocalesEliminados,
            ambiente: impacto.ambiente
        };

        await this.registrarAuditoria(client, {
            username,
            entidad: 'CATEGORIA',
            accion: 'ELIMINAR_CATEGORIA',
            identificador: actual.rows[0].codigo,
            detalles: {
                eliminada: actual.rows[0],
                productos_desvinculados: impacto.productos,
                servicios_eliminados: impacto.servicios,
                limpieza
            },
            planta_key: null,
            ip_direccion
        });

        await client.query('COMMIT');
        return resumen;
    } catch (error) {
        await client.query('ROLLBACK');
        if (error.code === '23503') throw new Error('CATEGORIA_EN_USO');
        throw error;
    } finally {
        client.release();
    }
};

exports.obtenerImpactoCategoria = (id) => categoriasImpactoService.preview(id);

exports.cambiarEstadoCategoria = async (id, activo, username, ip_direccion) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const actual = await client.query('SELECT * FROM fg_categoria_servicio WHERE id = $1 FOR UPDATE', [id]);
        if (actual.rowCount === 0) throw new Error('Categoría no encontrada.');
        if (!activo) {
            const relacionados = await client.query(
                'SELECT COUNT(*)::int total FROM fg_servicio WHERE categoria_id = $1 AND activo = TRUE',
                [id]
            );
            if (relacionados.rows[0].total > 0) {
                throw new Error('No se puede desactivar una categoría con servicios activos.');
            }
        }
        await client.query(`
            UPDATE fg_categoria_servicio
            SET activo = $1, fecha_modificacion = CURRENT_TIMESTAMP
            WHERE id = $2
        `, [activo, id]);
        await this.registrarAuditoria(client, {
            username, entidad: 'CATEGORIA',
            accion: activo ? 'ACTIVAR_CATEGORIA' : 'DESACTIVAR_CATEGORIA',
            identificador: actual.rows[0].codigo,
            detalles: {
                antes: { activo: actual.rows[0].activo },
                despues: { activo }
            },
            planta_key: null, ip_direccion
        });
        await client.query('COMMIT');
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
};

exports.cambiarEstadoServicio = async (id, activo, username, ip_direccion) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        
        const check = await client.query('SELECT * FROM fg_servicio WHERE id = $1', [id]);
        if (check.rows.length === 0) throw new Error('Servicio no encontrado.');
        const anterior = check.rows[0];

        await client.query('UPDATE fg_servicio SET activo = $1 WHERE id = $2', [activo, id]);

        await this.registrarAuditoria(client, {
            username, 
            entidad: 'SERVICIO', 
            accion: activo ? 'ACTIVAR_SERVICIO' : 'DESACTIVAR_SERVICIO', 
            identificador: anterior.codigo,
            detalles: { 
                antes: { nombre: anterior.nombre, activo: anterior.activo },
                despues: { nombre: anterior.nombre, activo: activo }
            },
            planta_key: null, 
            ip_direccion
        });

        await client.query('COMMIT');
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};

exports.asignarFormatoAServicio = async (servicioId, formatoId, username, ip_direccion) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');

        const check = await client.query('SELECT * FROM fg_servicio WHERE id = $1 FOR UPDATE', [servicioId]);
        if (check.rows.length === 0) throw new Error('Servicio no encontrado.');
        const servicio = check.rows[0];
        if (!servicio.requiere_certificado && formatoId !== null) throw new Error('La operación no genera certificado.');

        if (formatoId !== null) {
            const fCheck = await client.query(
                'SELECT id, codigo, formato_padre_id FROM fg_certificado_formato WHERE id = $1 AND activo = TRUE',
                [formatoId]
            );
            if (fCheck.rows.length === 0) throw new Error('Formato activo no encontrado.');
            
            const formato = fCheck.rows[0];
            let rootCodigo = formato.codigo;
            
            if (formato.formato_padre_id !== null) {
                const rootCheck = await client.query(
                    'SELECT codigo FROM fg_certificado_formato WHERE id = $1',
                    [formato.formato_padre_id]
                );
                if (rootCheck.rows.length > 0) rootCodigo = rootCheck.rows[0].codigo;
            }

            let expectedRoot = null;
            if (servicio.tipo_certificado_clave === 'GNV_ANUAL' && servicio.modalidad === 'INICIAL') expectedRoot = 'GNV_INICIAL';
            else if (servicio.tipo_certificado_clave === 'GNV_ANUAL' && servicio.modalidad === 'ANUAL') expectedRoot = 'GNV_ANUAL';
            else if (servicio.tipo_certificado_clave === 'GLP_ANUAL' && servicio.modalidad === 'INICIAL') expectedRoot = 'GLP_INICIAL';
            else if (servicio.tipo_certificado_clave === 'GLP_ANUAL' && servicio.modalidad === 'ANUAL') expectedRoot = 'GLP_ANUAL';
            else if (servicio.tipo_certificado_clave === 'CONFORMIDAD') expectedRoot = 'CONFORMIDAD';

            if (expectedRoot && rootCodigo !== expectedRoot) {
                throw new Error('FORMATO_INCOMPATIBLE_CON_TIPO_CERTIFICADO');
            }
        }

        await client.query('UPDATE fg_servicio SET formato_id = $1 WHERE id = $2', [formatoId, servicioId]);

        await this.registrarAuditoria(client, {
            username,
            entidad: 'SERVICIO',
            accion: 'ASIGNAR_FORMATO',
            identificador: servicio.codigo,
            detalles: { formato_id: formatoId },
            planta_key: null,
            ip_direccion
        });

        await client.query('COMMIT');
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};

exports.crearVarianteParaServicio = async (servicioId, formatoPadreId, username, ip_direccion) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');

        const check = await client.query('SELECT * FROM fg_servicio WHERE id = $1 FOR UPDATE', [servicioId]);
        if (check.rows.length === 0) throw new Error('Servicio no encontrado.');
        const servicio = check.rows[0];
        if (!servicio.requiere_certificado) throw new Error('La operación no genera certificado.');

        const formatoBaseId = formatoPadreId || servicio.formato_id;
        if (!formatoBaseId) throw new Error('La operación no tiene un formato base para crear la variante.');

        const fCheck = await client.query(
            'SELECT * FROM fg_certificado_formato WHERE id = $1 AND activo = TRUE',
            [formatoBaseId]
        );
        if (fCheck.rows.length === 0) throw new Error('Formato base no encontrado.');
        const formatoBase = fCheck.rows[0];
        if (formatoPadreId && (!formatoBase.es_protegido || formatoBase.motor !== 'SISTEMA')) {
            throw new Error('La variante seleccionada debe partir de un formato protegido del sistema.');
        }

        const nuevoCodigo = `${formatoBase.codigo}_${servicio.codigo}`;
        const nuevoNombre = `${formatoBase.nombre} (${servicio.codigo})`;

        const query = `
          INSERT INTO fg_certificado_formato (nombre, codigo, motor, es_protegido, activo, formato_padre_id)
          VALUES ($1, $2, $3, false, true, $4)
          RETURNING *
        `;
        const res = await client.query(query, [nuevoNombre, nuevoCodigo, 'HTML_DINAMICO', formatoBase.id]);
        const nuevoFormato = res.rows[0];

        await client.query('UPDATE fg_servicio SET formato_id = $1 WHERE id = $2', [nuevoFormato.id, servicioId]);

        await this.registrarAuditoria(client, {
            username,
            entidad: 'SERVICIO',
            accion: 'CREAR_VARIANTE_FORMATO',
            identificador: servicio.codigo,
            detalles: {
                formato_base_id: formatoBase.id,
                formato_anterior_id: servicio.formato_id,
                nuevo_formato_id: nuevoFormato.id
            },
            planta_key: null,
            ip_direccion
        });

        await client.query('COMMIT');
        return nuevoFormato;
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
};
exports.obtenerSedesPorServicio = async () => {
    const query = `
        SELECT t.servicio_id, json_agg(json_build_object(
            'key', p.key, 
            'nombre', p.nombre,
            'tarifa_id', t.id,
            'precio', t.precio,
            'producto_facturacion_id', t.producto_facturacion_id,
            'activo', t.activo
        )) AS sedes
        FROM fg_tarifa t
        JOIN fg_planta p ON t.planta_key = p.key
        WHERE p.activo = true
        GROUP BY t.servicio_id
    `;
    const result = await require('../../../config/database').query(query);
    const dict = {};
    result.rows.forEach(row => {
        dict[row.servicio_id] = row.sedes;
    });
    return dict;
};

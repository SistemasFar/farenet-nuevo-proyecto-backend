const db = require('../../../config/database');
const { obtenerAlcanceSocketFaregas, salaNotificacionesFaregas } = require('./faregas-socket-session.service');
let _db = null;
const getDb = () => {
    if (!_db) _db = require('../../../config/database');
    return _db;
};
const {
    PERMISOS_SOLICITUD
} = require('./faregas-solicitudes-operacion.constants');
const {
    PERMISO_ACCESO_GLOBAL_SEDES
} = require('./faregas-acceso-sedes.service');
const usuarioPerfilRepository = require('./faregas-usuario-perfil.repository');
const nombresUsuario = require('./faregas-nombres-usuario.service');
const PERMISO_NOTIFICACION_CORTESIA = 'FAREGAS_NOTIFICACION_CORTESIA_RECIBIR';

const errorNegocio = (code, statusCode = 400, detalles) => {
    const error = new Error(code);
    error.code = code;
    error.statusCode = statusCode;
    if (detalles !== undefined) error.detalles = detalles;
    return error;
};

/**
 * Determina los usuarios destinatarios de una notificación para una planta dada.
 * Criterios:
 *  - Usuario activo (fg_usuario.estado = TRUE)
 *  - Tiene acceso a la planta por asignación individual o permiso global explícito
 *  - Tiene permiso efectivo para APROBAR o ADMINISTRAR solicitudes
 * No se usan nombres de perfil (SISTEMAS, ADMINISTRADOR, etc.) para decidir.
 */
const obtenerDestinatariosPorPlanta = async (executor, plantaKey, empresaKey = null) => {
    const permisosClave = Object.values(PERMISOS_SOLICITUD).filter((p) =>
        p === PERMISOS_SOLICITUD.APROBAR ||
        p === PERMISOS_SOLICITUD.ADMINISTRAR
    );

    const result = await executor.query(`
        SELECT DISTINCT u.username
        FROM fg_usuario u
        JOIN fg_planta p ON p.key = $1 AND p.activo = TRUE
        JOIN fg_perfil_permiso pp ON pp.perfil_clave = u.perfil_id
        JOIN fg_permiso perm ON perm.clave = pp.permiso_clave AND perm.activo = TRUE
        WHERE u.estado = TRUE
          AND pp.permiso_clave = ANY($2::varchar[])
          AND ($3::varchar IS NULL OR p.empresa_key = $3)
          AND (
              EXISTS (
                  SELECT 1
                  FROM fg_perfil_permiso global_pp
                  JOIN fg_permiso global_perm
                    ON global_perm.clave = global_pp.permiso_clave
                   AND global_perm.activo = TRUE
                  WHERE global_pp.perfil_clave = u.perfil_id
                    AND global_pp.permiso_clave = $4
              )
              OR EXISTS (
                  SELECT 1
                  FROM fg_usuario_planta up
                  JOIN fg_perfil_planta perfil_planta
                    ON perfil_planta.planta_key = up.plantas_key
                   AND perfil_planta.perfil_clave = u.perfil_id
                  WHERE up.usuario_username = u.username
                    AND up.plantas_key = $1
              )
          )
    `, [plantaKey, permisosClave, empresaKey, PERMISO_ACCESO_GLOBAL_SEDES]);

    return result.rows.map((row) => row.username);
};

const obtenerDestinatariosCortesia = async (executor, _plantaKey, _empresaKey = null) => {
    const result = await executor.query(`
        SELECT DISTINCT u.username
        FROM fg_usuario u
        WHERE u.estado = TRUE
        ORDER BY u.username
    `);
    return result.rows.map((row) => row.username);
};

/**
 * Crea una notificación y sus destinatarios. Evita duplicados por evento_clave + usuario_id.
 * Usa SAVEPOINT para que un error de notificación no aborte la transacción principal.
 * Debe llamarse DENTRO de la transacción de la solicitud (antes del COMMIT).
 */
const crear = async (executor, data, destinatarios) => {
    if (!data || !data.eventoClave || !data.tipo || !data.titulo || !data.mensaje) {
        throw errorNegocio('NOTIFICACION_DATOS_INCOMPLETOS', 400);
    }

    await executor.query('SAVEPOINT sp_notificacion_crear');

    try {
        let result = await executor.query(`
            INSERT INTO fg_notificacion (
                evento_clave, tipo, titulo, mensaje, planta_key, empresa_key,
                entidad_tipo, entidad_id, destino_navegacion, creado_por
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
            ON CONFLICT (evento_clave) DO NOTHING
            RETURNING id
        `, [
            data.eventoClave,
            data.tipo,
            data.titulo,
            data.mensaje,
            data.plantaKey || null,
            data.empresaKey || null,
            data.entidadTipo || null,
            data.entidadId || null,
            data.destinoNavegacion || null,
            data.creadoPor || null
        ]);

        let notificacionId;
        if (result.rows.length > 0) {
            notificacionId = Number(result.rows[0].id);
        } else {
            const existing = await executor.query(
                'SELECT id FROM fg_notificacion WHERE evento_clave = $1',
                [data.eventoClave]
            );
            if (existing.rows.length === 0) {
                throw errorNegocio('NOTIFICACION_NO_ENCONTRADA', 500);
            }
            notificacionId = Number(existing.rows[0].id);
        }

        for (const usuarioId of destinatarios) {
            await executor.query(`
                INSERT INTO fg_notificacion_destinatario (notificacion_id, usuario_id)
                VALUES ($1, $2)
                ON CONFLICT (notificacion_id, usuario_id) DO NOTHING
            `, [notificacionId, usuarioId]);
        }

        return notificacionId;
    } catch (error) {
        try { await executor.query('ROLLBACK TO SAVEPOINT sp_notificacion_crear'); } catch (_) {}
        return null;
    }
};

/**
 * Crea una notificación vinculada a una solicitud administrativa, notificando a
 * los usuarios autorizados para aprobar/rechazar en la planta de la solicitud.
 * Evita duplicados para el mismo evento de solicitud y destinatario.
 */
const crearParaSolicitud = async (executor, solicitud, dataBase) => {
    const destinatarios = await obtenerDestinatariosPorPlanta(
        executor,
        solicitud.planta_key,
        solicitud.empresa_key
    );

    if (destinatarios.length === 0) return 0;

    const eventoClave = `SOLICITUD_${solicitud.id}_${dataBase.eventoClave || 'CREADA'}`;
    const destinoNavegacion = `/faregas/solicitudes-operacion/${solicitud.id}`;

    const notificacionId = await crear(executor, {
        eventoClave,
        tipo: dataBase.tipo || 'SOLICITUD_PENDIENTE_APROBACION',
        titulo: dataBase.titulo || 'Nueva solicitud pendiente de aprobación',
        mensaje: dataBase.mensaje || `Se ha creado una solicitud ${solicitud.tipo_operacion} pendiente de su aprobación.`,
        plantaKey: solicitud.planta_key,
        empresaKey: solicitud.empresa_key,
        entidadTipo: 'SOLICITUD_OPERACION',
        entidadId: solicitud.id,
        destinoNavegacion,
        creadoPor: solicitud.usuario_solicitante
    }, destinatarios);

    return notificacionId ?? 0;
};

/**
 * Crea una notificación para usuarios con permiso de aprobación de notas de crédito
 * (FAREGAS_NOTA_CREDITO_APROBAR) que tengan acceso a la planta de la solicitud.
 * Se usa cuando se crea una solicitud EMITIR_NOTA_CREDITO pendiente de aprobación.
 */
const crearParaAutorizacionNotaCredito = async (executor, solicitud, dataBase) => {
    const permisosClave = [PERMISOS_SOLICITUD.NOTA_CREDITO_APROBAR, PERMISOS_SOLICITUD.ADMINISTRAR];

    const result = await executor.query(`
        SELECT DISTINCT u.username
        FROM fg_usuario u
        JOIN fg_planta p ON p.key = $1 AND p.activo = TRUE
        JOIN fg_perfil_permiso pp ON pp.perfil_clave = u.perfil_id
        JOIN fg_permiso perm ON perm.clave = pp.permiso_clave AND perm.activo = TRUE
        WHERE u.estado = TRUE
          AND pp.permiso_clave = ANY($2::varchar[])
          AND ($3::varchar IS NULL OR p.empresa_key = $3)
          AND (
              EXISTS (
                  SELECT 1
                  FROM fg_perfil_permiso global_pp
                  JOIN fg_permiso global_perm
                    ON global_perm.clave = global_pp.permiso_clave
                   AND global_perm.activo = TRUE
                  WHERE global_pp.perfil_clave = u.perfil_id
                    AND global_pp.permiso_clave = $4
              )
              OR EXISTS (
                  SELECT 1
                  FROM fg_usuario_planta up
                  JOIN fg_perfil_planta perfil_planta
                    ON perfil_planta.planta_key = up.plantas_key
                   AND perfil_planta.perfil_clave = u.perfil_id
                  WHERE up.usuario_username = u.username
                    AND up.plantas_key = $1
              )
          )
    `, [solicitud.planta_key, permisosClave, solicitud.empresa_key, PERMISO_ACCESO_GLOBAL_SEDES]);

    const destinatarios = result.rows.map((row) => row.username);
    if (destinatarios.length === 0) return 0;

    const eventoClave = `SOLICITUD_${solicitud.id}_${dataBase.eventoClave || 'CREADA'}`;
    const destinoNavegacion = `/faregas/solicitudes-operacion/${solicitud.id}`;

    return crear(executor, {
        eventoClave,
        tipo: dataBase.tipo || 'SOLICITUD_PENDIENTE_APROBACION',
        titulo: dataBase.titulo || 'Nueva solicitud de autorización de nota de crédito',
        mensaje: dataBase.mensaje || `Se ha creado una solicitud de autorización de nota de crédito pendiente de su aprobación.`,
        plantaKey: solicitud.planta_key,
        empresaKey: solicitud.empresa_key,
        entidadTipo: 'SOLICITUD_OPERACION',
        entidadId: solicitud.id,
        destinoNavegacion,
        creadoPor: solicitud.usuario_solicitante
    }, destinatarios);
};

/**
 * Crea una notificación para el usuario solicitante de una solicitud,
 * vinculada a la solicitud y su estado (aprobada/rechazada).
 * Incluye destino de navegación hacia la solicitud.
 */
const crearParaSolicitante = async (executor, solicitud, tipoEvento, titulo, mensaje, creadoPor) => {
    const eventoClave = `SOLICITUD_${solicitud.id}_${tipoEvento}`;
    const destinoNavegacion = `/faregas/solicitudes-operacion/${solicitud.id}`;

    const notificacionId = await crear(executor, {
        eventoClave,
        tipo: tipoEvento,
        titulo,
        mensaje,
        plantaKey: solicitud.planta_key || null,
        empresaKey: solicitud.empresa_key || null,
        entidadTipo: 'SOLICITUD_OPERACION',
        entidadId: solicitud.id,
        destinoNavegacion,
        creadoPor: creadoPor || null
    }, [solicitud.usuario_solicitante]);

    return notificacionId ?? 0;
};

const crearParaCortesiaEmitida = async (executor, cortesia) => {
    const destinatarios = await obtenerDestinatariosCortesia(
        executor,
        cortesia.plantaKey,
        cortesia.empresaKey || null
    );
    if (destinatarios.length === 0) return 0;
    const numero = cortesia.numeroCertificado || `#${cortesia.certificadoId}`;
    const sede = cortesia.sedeNombre || cortesia.plantaKey;
    return (await crear(executor, {
        eventoClave: `CORTESIA_CERTIFICADO_${cortesia.certificadoId}_EMITIDA`,
        tipo: 'CORTESIA_EMITIDA',
        titulo: `Certificado ${numero} emitido por cortesía`,
        mensaje: `${sede}\nOperador: ${cortesia.usuarioNombre || cortesia.username}`,
        plantaKey: cortesia.plantaKey,
        empresaKey: cortesia.empresaKey || null,
        entidadTipo: 'CERTIFICADO_CORTESIA',
        entidadId: cortesia.certificadoId,
        destinoNavegacion: `/faregas/certificados/${cortesia.certificadoId}/continuar`,
        creadoPor: cortesia.username
    }, destinatarios)) ?? 0;
};

const rangoMesCalendario = (fechaDesde, fechaHasta) => {
    const formato = /^\d{4}-\d{2}-\d{2}$/;
    if (!formato.test(String(fechaDesde || '')) || !formato.test(String(fechaHasta || ''))) {
        throw errorNegocio('RANGO_FECHAS_REQUERIDO', 400);
    }
    const [anioDesde, mesDesde, diaDesde] = fechaDesde.split('-').map(Number);
    const [anioHasta, mesHasta, diaHasta] = fechaHasta.split('-').map(Number);
    const desde = new Date(Date.UTC(anioDesde, mesDesde - 1, diaDesde));
    const hasta = new Date(Date.UTC(anioHasta, mesHasta - 1, diaHasta));
    if (Number.isNaN(desde.getTime()) || Number.isNaN(hasta.getTime()) || desde > hasta) {
        throw errorNegocio('RANGO_FECHAS_INVALIDO', 400);
    }
    if (anioDesde !== anioHasta || mesDesde !== mesHasta) {
        throw errorNegocio('RANGO_MAXIMO_UN_MES_CALENDARIO', 400);
    }
    return { fechaDesde, fechaHasta };
};

const exportarCortesias = async (usuarioId, executor, opciones = {}) => {
    if (!usuarioId) throw errorNegocio('USUARIO_REQUERIDO', 401);
    const { fechaDesde, fechaHasta } = rangoMesCalendario(opciones.fechaDesde, opciones.fechaHasta);
    const busqueda = String(opciones.busqueda || '').trim();
    const perfilPropioDisponible = await usuarioPerfilRepository.estaDisponible(executor);
    const nombreUsuario = `COALESCE(${nombresUsuario.nombreDeSql(perfilPropioDisponible, 'op')}, n.creado_por)`;
    const params = [usuarioId, fechaDesde, fechaHasta];
    let filtroBusqueda = '';
    if (busqueda) {
        params.push(`%${busqueda}%`);
        filtroBusqueda = `AND (
            n.creado_por ILIKE $4 OR ${nombreUsuario} ILIKE $4 OR pl.nombre ILIKE $4 OR c.numero_certificado ILIKE $4
            OR c.tipo_certificado_clave ILIKE $4 OR tit.nombre_razon_social ILIKE $4
            OR f.nro_comprobante ILIKE $4
        )`;
    }
    const result = await executor.query(`
        SELECT
            TO_CHAR(n.fecha_creacion AT TIME ZONE 'America/Lima', 'DD/MM/YYYY') AS fecha,
            TO_CHAR(n.fecha_creacion AT TIME ZONE 'America/Lima', 'HH24:MI:SS') AS hora,
            ${nombreUsuario} AS usuario,
            COALESCE(pl.nombre, n.planta_key) AS sede,
            c.tipo_certificado_clave AS tipo_certificado,
            c.numero_certificado AS numero,
            tit.nombre_razon_social AS titular,
            dc.importe_original::numeric AS valor_referencial,
            dc.importe_descuento::numeric AS importe_cortesia,
            COALESCE(f.importe_total, 0)::numeric AS total_cobrado,
            COALESCE(NULLIF(f.nro_comprobante, ''), CONCAT_WS('-', f.serie, f.numero::text)) AS comprobante,
            CONCAT_WS(' / ', c.estado, f.estado) AS estado
        FROM fg_notificacion n
        JOIN fg_notificacion_destinatario nd ON nd.notificacion_id = n.id AND nd.usuario_id = $1
        JOIN fg_certificado c ON c.id = n.entidad_id AND n.entidad_tipo = 'CERTIFICADO_CORTESIA'
        LEFT JOIN fg_planta pl ON pl.key = c.planta_key
        LEFT JOIN LATERAL (
            SELECT fact.*
            FROM fg_facturacion fact
            WHERE fact.certificado_id = c.id
            ORDER BY fact.id DESC
            LIMIT 1
        ) f ON TRUE
        LEFT JOIN fg_certificado_titular tit ON tit.certificado_id = c.id AND tit.orden = 1
        ${nombresUsuario.unionesSql(perfilPropioDisponible, 'op', 'n.creado_por')}
        JOIN LATERAL (
            SELECT cmp.importe_original, cmp.importe_descuento
            FROM fg_descuentocomprobante cmp
            LEFT JOIN fg_descuento d ON d.id = cmp.descuento_id
            LEFT JOIN fg_descuentocliente dcl ON dcl.id = cmp.descuento_cliente_id
            WHERE cmp.certificado_id = c.id
              AND cmp.estado IN ('RESERVADO', 'APLICADO')
              AND UPPER(BTRIM(COALESCE(dcl.codigo, d.codigo, ''))) IN ('CORTESIA_FAREGAS', 'DESCUENTO_TALLER')
            ORDER BY cmp.id DESC LIMIT 1
        ) dc ON TRUE
        WHERE n.tipo = 'CORTESIA_EMITIDA'
          AND n.fecha_creacion >= ($2::date::timestamp AT TIME ZONE 'America/Lima')
          AND n.fecha_creacion < (($3::date + 1)::timestamp AT TIME ZONE 'America/Lima')
          ${filtroBusqueda}
        ORDER BY n.fecha_creacion DESC
    `, params);
    return result.rows;
};

/**
 * Lo que la pantalla necesita para presentar una notificación sin leer su texto: sede, certificado,
 * comprobante y las personas que intervinieron. Solicitar, autorizar y ejecutar son hechos distintos.
 */
const consultaEnriquecida = (perfilPropio) => {
    const solicitante = nombresUsuario.nombreDeSql(perfilPropio, 'sol');
    const autorizador = nombresUsuario.nombreDeSql(perfilPropio, 'aut');
    const ejecutor = nombresUsuario.nombreDeSql(perfilPropio, 'eje');
    const creador = nombresUsuario.nombreDeSql(perfilPropio, 'cre');
    return {
        nombres: [solicitante, autorizador, ejecutor, creador],
        columnas: `n.id, n.evento_clave, n.tipo, n.titulo, n.mensaje, n.planta_key,
               n.empresa_key, n.entidad_tipo, n.entidad_id, n.destino_navegacion,
               n.fecha_creacion, d.leida, d.fecha_lectura,
               n.creado_por AS creador_username,
               COALESCE(${creador}, n.creado_por) AS creador_nombre,
               s.estado AS estado_solicitud,
               s.tipo_operacion AS solicitud_tipo_operacion,
               s.id AS solicitud_id,
               s.usuario_solicitante AS solicitante_username,
               COALESCE(${solicitante}, s.usuario_solicitante) AS solicitante_nombre,
               sol_pf.nombre AS solicitante_perfil,
               s.usuario_decision AS autorizador_username,
               COALESCE(${autorizador}, s.usuario_decision) AS autorizador_nombre,
               aut_pf.nombre AS autorizador_perfil,
               s.fecha_decision AS fecha_decision,
               s.usuario_ejecucion AS ejecutor_username,
               COALESCE(${ejecutor}, s.usuario_ejecucion) AS ejecutor_nombre,
               s.fecha_ejecucion AS fecha_ejecucion,
               s.motivo AS sustento_solicitud,
               s.justificacion_decision AS justificacion_decision,
               s.datos_propuestos ->> 'motivoCodigo' AS motivo_nota_codigo,
               EXISTS (
                   SELECT 1
                   FROM fg_solicitud_operacion_evento se
                   WHERE se.solicitud_id = s.id
                     AND se.tipo_evento = 'SOLICITUD_APROBADA'
                     AND se.metadatos ->> 'autoaprobacion' = 'true'
               ) AS autoaprobacion_excepcional,
               c.id AS certificado_id,
               c.numero_certificado AS certificado_numero,
               c.tipo_certificado_clave AS certificado_tipo,
               f.nro_comprobante AS comprobante_numero,
               f.tipo_comprobante AS tipo_comprobante,
               pl.nombre AS planta_nombre`,
        uniones: `
        LEFT JOIN fg_solicitud_operacion s
            ON s.id = n.entidad_id
           AND n.entidad_tipo = 'SOLICITUD_OPERACION'
        LEFT JOIN fg_certificado c
            ON c.id = CASE WHEN n.entidad_tipo = 'CERTIFICADO_CORTESIA' THEN n.entidad_id ELSE s.certificado_id END
        LEFT JOIN fg_facturacion f ON f.id = s.facturacion_id
        LEFT JOIN fg_planta pl ON pl.key = COALESCE(s.planta_key, n.planta_key)
        ${nombresUsuario.unionesSql(perfilPropio, 'sol', 's.usuario_solicitante')}
        LEFT JOIN fg_perfil sol_pf ON sol_pf.clave = sol_u.perfil_id
        ${nombresUsuario.unionesSql(perfilPropio, 'aut', 's.usuario_decision')}
        LEFT JOIN fg_perfil aut_pf ON aut_pf.clave = aut_u.perfil_id
        ${nombresUsuario.unionesSql(perfilPropio, 'eje', 's.usuario_ejecucion')}
        ${nombresUsuario.unionesSql(perfilPropio, 'cre', 'n.creado_por')}`
    };
};

/**
 * Lista el historial completo de notificaciones del usuario autenticado.
 * Incluye notificaciones leídas, atendidas, resueltas y pendientes.
 * Soporta búsqueda por texto y filtro por fechas (zona horaria America/Lima).
 * Paginado para evitar descargar todo el historial.
 */
const listarHistorial = async (usuarioId, executor, opciones = {}) => {
    if (!usuarioId) throw errorNegocio('USUARIO_REQUERIDO', 401);
    if (!executor) throw errorNegocio('EXECUTOR_REQUERIDO', 500);
    const db = executor;

    const busqueda = String(opciones.busqueda || '').trim();
    const fechaDesde = opciones.fechaDesde || null;
    const fechaHasta = opciones.fechaHasta || null;
    const pagina = Math.max(1, parseInt(opciones.pagina, 10) || 1);
    // El historial se pagina siempre con un máximo de 10 registros. El límite
    // también se impone en backend para que no pueda omitirse desde el cliente.
    const limite = Math.min(10, Math.max(1, parseInt(opciones.limite, 10) || 10));
    const offset = (pagina - 1) * limite;
    const perfilPropioDisponible = await usuarioPerfilRepository.estaDisponible(db);
    const { columnas, uniones, nombres } = consultaEnriquecida(perfilPropioDisponible);

    const conditions = ['d.usuario_id = $1'];
    const params = [usuarioId];
    let paramIndex = 2;

    if (busqueda) {
        conditions.push(`(
            n.titulo ILIKE $${paramIndex}
            OR n.mensaje ILIKE $${paramIndex}
            OR n.tipo ILIKE $${paramIndex}
            OR n.evento_clave ILIKE $${paramIndex}
            OR CAST(n.entidad_id AS TEXT) ILIKE $${paramIndex}
            OR n.destino_navegacion ILIKE $${paramIndex}
            OR n.planta_key ILIKE $${paramIndex}
            OR pl.nombre ILIKE $${paramIndex}
            OR s.usuario_solicitante ILIKE $${paramIndex}
            OR s.usuario_decision ILIKE $${paramIndex}
            OR n.creado_por ILIKE $${paramIndex}
            ${nombres.map((nombre) => `OR ${nombre} ILIKE $${paramIndex}`).join('\n            ')}
            OR c.numero_certificado ILIKE $${paramIndex}
            OR f.nro_comprobante ILIKE $${paramIndex}
            OR s.tipo_operacion ILIKE $${paramIndex}
            OR COALESCE(s.datos_propuestos ->> 'motivoCodigo', '') ILIKE $${paramIndex}
        )`);
        params.push(`%${busqueda}%`);
        paramIndex++;
    }

    if (fechaDesde) {
        conditions.push(`n.fecha_creacion >= ($${paramIndex}::date::timestamp AT TIME ZONE 'America/Lima')`);
        params.push(fechaDesde);
        paramIndex++;
    }

    if (fechaHasta) {
        conditions.push(`n.fecha_creacion < (($${paramIndex}::date + 1)::timestamp AT TIME ZONE 'America/Lima')`);
        params.push(fechaHasta);
        paramIndex++;
    }

    const whereClause = conditions.join(' AND ');

    const countResult = await db.query(`
        SELECT COUNT(*)::int AS total
        FROM fg_notificacion n
        JOIN fg_notificacion_destinatario d ON d.notificacion_id = n.id
        ${uniones}
        WHERE ${whereClause}
    `, params);

    const total = Number(countResult.rows[0].total);

    const result = await db.query(`
        SELECT ${columnas}
        FROM fg_notificacion n
        JOIN fg_notificacion_destinatario d ON d.notificacion_id = n.id
        ${uniones}
        WHERE ${whereClause}
        ORDER BY n.fecha_creacion DESC
        LIMIT $${paramIndex} OFFSET $${paramIndex + 1}
    `, [...params, limite, offset]);

    return {
        data: result.rows,
        total,
        pagina,
        limite,
        totalPaginas: Math.ceil(total / limite)
    };
};

/**
 * Lista las notificaciones de un usuario autenticado.
 * El usuario se obtiene del contexto autenticado, nunca de un ID enviado por el frontend.
 *
 * Las notificaciones de tipo SOLICITUD_PENDIENTE_APROBACION vinculadas a una solicitud
 * administrativa ya atendida (estado distinto de PENDIENTE_APROBACION) se excluyen del
 * listado, aunque no se eliminen físicamente de la base de datos (se conservan para
 * auditoría). Las notificaciones informativas al solicitante (aprobada/rechazada) no se
 * ven afectadas porque su tipo es diferente.
 */
const listar = async (usuarioId, executor) => {
    if (!usuarioId) throw errorNegocio('USUARIO_REQUERIDO', 401);
    if (!executor) throw errorNegocio('EXECUTOR_REQUERIDO', 500);
    const db = executor;

    const { columnas, uniones } = consultaEnriquecida(await usuarioPerfilRepository.estaDisponible(db));
    const result = await db.query(`
        SELECT ${columnas}
        FROM fg_notificacion n
        JOIN fg_notificacion_destinatario d ON d.notificacion_id = n.id
        ${uniones}
        WHERE d.usuario_id = $1
          AND (
              -- Solo notificaciones que requieren atención (tareas pendientes)
              (n.tipo = 'SOLICITUD_PENDIENTE_APROBACION'
               AND n.entidad_tipo = 'SOLICITUD_OPERACION'
               AND (s.estado IS NULL OR s.estado = 'PENDIENTE_APROBACION'))
              OR n.tipo IN ('CORTESIA_EMITIDA', 'CORRELATIVO_STOCK', 'CORRELATIVO_RECEPCION')
          )
        ORDER BY n.fecha_creacion DESC
        LIMIT 50
    `, [usuarioId]);

    return result.rows;
};

/**
 * Cuenta las notificaciones sin leer de un usuario autenticado.
 *
 * Las notificaciones de tipo SOLICITUD_PENDIENTE_APROBACION vinculadas a una solicitud
 * administrativa ya atendida (estado distinto de PENDIENTE_APROBACION) se excluyen del
 * conteo, aunque no se eliminen físicamente de la base de datos.
 */
const contarNoLeidas = async (usuarioId, executor) => {
    if (!usuarioId) throw errorNegocio('USUARIO_REQUERIDO', 401);
    if (!executor) throw errorNegocio('EXECUTOR_REQUERIDO', 500);
    const db = executor;

    const result = await db.query(`
        SELECT COUNT(*)::int AS c
        FROM fg_notificacion_destinatario d
        JOIN fg_notificacion n ON n.id = d.notificacion_id
        LEFT JOIN fg_solicitud_operacion s
            ON s.id = n.entidad_id
           AND n.entidad_tipo = 'SOLICITUD_OPERACION'
        WHERE d.usuario_id = $1 AND d.leida = FALSE
          AND (
              (n.tipo = 'SOLICITUD_PENDIENTE_APROBACION'
               AND n.entidad_tipo = 'SOLICITUD_OPERACION'
               AND (s.estado IS NULL OR s.estado = 'PENDIENTE_APROBACION'))
              OR n.tipo IN ('CORTESIA_EMITIDA', 'CORRELATIVO_STOCK', 'CORRELATIVO_RECEPCION')
          )
    `, [usuarioId]);

    return Number(result.rows[0].c);
};

/**
 * Marca una notificación como leída para un usuario autenticado.
 * Impide modificar notificaciones de otros usuarios.
 */
const marcarLeida = async (usuarioId, notificacionId, executor) => {
    if (!usuarioId) throw errorNegocio('USUARIO_REQUERIDO', 401);
    if (!notificacionId) throw errorNegocio('NOTIFICACION_REQUERIDA', 400);
    if (!executor) throw errorNegocio('EXECUTOR_REQUERIDO', 500);
    const db = executor;

    const result = await db.query(`
        UPDATE fg_notificacion_destinatario
        SET leida = TRUE, fecha_lectura = CURRENT_TIMESTAMP
        WHERE usuario_id = $1 AND notificacion_id = $2 AND leida = FALSE
        RETURNING id
    `, [usuarioId, Number(notificacionId)]);

    return result.rowCount > 0;
};

/**
 * Marca todas las notificaciones como leídas para un usuario autenticado.
 */
const marcarTodasLeidas = async (usuarioId, executor) => {
    if (!usuarioId) throw errorNegocio('USUARIO_REQUERIDO', 401);
    if (!executor) throw errorNegocio('EXECUTOR_REQUERIDO', 500);
    const db = executor;

    await db.query(`
        UPDATE fg_notificacion_destinatario
        SET leida = TRUE, fecha_lectura = CURRENT_TIMESTAMP
        WHERE usuario_id = $1 AND leida = FALSE
    `, [usuarioId]);

    return true;
};

let _io = null;

const setSocketIO = (io) => {
    _io = io;
};

const getSocketIO = () => _io;

const emitirNotificacionActualizada = async (notificacionId, queryable = db) => {
    if (!_io || !notificacionId) return;
    try {
        const result = await queryable.query(
            'SELECT d.usuario_id AS username, n.planta_key AS "plantaKey", p.empresa_key AS "empresaKey" ' +
            'FROM fg_notificacion n JOIN fg_notificacion_destinatario d ON d.notificacion_id = n.id ' +
            'JOIN fg_planta p ON p.key = n.planta_key AND p.activo = TRUE ' +
            'WHERE n.id = $1 AND (n.empresa_key IS NULL OR n.empresa_key = p.empresa_key)',
            [notificacionId]
        );
        const salas = new Set(result.rows.filter(fila => fila.empresaKey).map(salaNotificacionesFaregas));
        if (!salas.size) return;
        const sockets = await _io.in([...salas]).fetchSockets();
        await Promise.all(sockets.map(async socket => {
            const token = socket.data.faregas?.token;
            if (!token) return;
            const alcance = await obtenerAlcanceSocketFaregas(queryable, token);
            if (!alcance || !salas.has(salaNotificacionesFaregas(alcance))) return;
            socket.emit('notificacionActualizada', {
                plantaKey: alcance.plantaKey,
                empresaKey: alcance.empresaKey
            });
        }));
    } catch {
        console.warn('[FAREGAS] No se pudo enviar la actualización de notificaciones en vivo.');
    }
};

module.exports = {
    crear,
    crearParaSolicitud,
    crearParaAutorizacionNotaCredito,
    crearParaSolicitante,
    crearParaCortesiaEmitida,
    obtenerDestinatariosPorPlanta,
    obtenerDestinatariosCortesia,
    listar,
    listarHistorial,
    exportarCortesias,
    contarNoLeidas,
    marcarLeida,
    marcarTodasLeidas,
    setSocketIO,
    getSocketIO,
    emitirNotificacionActualizada,
    _private: { errorNegocio, rangoMesCalendario, PERMISO_NOTIFICACION_CORTESIA }
};

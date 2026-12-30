const db = require('../../../config/database');
const kardex = require('./faregas-correlativos-kardex.service');

/** Consultas de solo lectura del módulo de correlativos. Todas reciben las sedes autorizadas del usuario. */

const { MIXTO } = kardex;
const LIMITE_EXPORTACION = 5000;

const pagina = (filtros) => {
    const limite = Math.min(LIMITE_EXPORTACION, Math.max(1, Number.parseInt(filtros.limite, 10) || 50));
    const numero = Math.max(1, Number.parseInt(filtros.pagina, 10) || 1);
    return { limite, numero, salto: (numero - 1) * limite };
};
const fecha = (valor) => (/^\d{4}-\d{2}-\d{2}$/.test(String(valor || '')) ? valor : null);
const opcional = (valor) => String(valor || '').trim() || null;

const catalogoTipos = async () => (await db.query(`
    SELECT t.clave, t.codigo, t.nombre, t.ancho_correlativo AS ancho, t.activo,
           f.hojas_por_certificado AS "hojasPorCertificado", f.stickers_por_certificado AS "stickersPorCertificado",
           COALESCE(f.hojas_obligatorio, false) AS "hojasObligatorio", COALESCE(f.stickers_obligatorio, false) AS "stickersObligatorio",
           f.usuario AS "configuradoPor", f.modificado_en AS "configuradoEn"
    FROM fg_tipo_certificado t LEFT JOIN fg_correlativo_tipo_config f ON f.tipo_certificado_clave = t.clave
    WHERE t.codigo IS NOT NULL ORDER BY t.activo DESC, t.codigo`)).rows;

/** El mixto eliminado queda CERRADO en la base, que no admite ANULADO sin código DG. Su movimiento ANU| permite informarlo como anulado. */
const ESTADO_SQL = `CASE WHEN r.codigo_dg IS NULL AND r.estado = 'CERRADO'
    AND EXISTS (SELECT 1 FROM fg_correlativo_movimiento a WHERE a.clave = 'ANU|' || r.id) THEN 'ANULADO' ELSE r.estado END`;

/** Sin filtro se muestra el listado habitual, que oculta archivados y anulados. TODOS y los demás filtros los recuperan. */
const FILTRO_ESTADO_SQL = `CASE COALESCE($3::text, 'HABITUAL')
    WHEN 'HABITUAL' THEN r.archivado_en IS NULL AND ${ESTADO_SQL} <> 'ANULADO'
    WHEN 'TODOS' THEN true
    WHEN 'ARCHIVADO' THEN r.archivado_en IS NOT NULL
    WHEN 'HISTORIAL' THEN r.estado NOT IN ('VIGENTE', 'ACTIVO')
    WHEN 'VIGENTE' THEN r.estado IN ('VIGENTE', 'ACTIVO')
    WHEN 'ANULADO' THEN ${ESTADO_SQL} = 'ANULADO'
    ELSE r.archivado_en IS NULL AND ${ESTADO_SQL} = $3 END`;

const disponibilidad = async (plantas) => {
    const llaves = plantas.map((p) => p.key);
    const [tipos, modos, rangos, saldos, reservas, consumos, inutilizados, reemplazados, sueltos] = await Promise.all([
        catalogoTipos(),
        db.query('SELECT planta_key, modo FROM fg_correlativo_sede_config WHERE planta_key = ANY($1)', [llaves]),
        db.query(`SELECT planta_key, COALESCE(codigo_dg, '${MIXTO}') AS serie, COUNT(*) FILTER (WHERE estado IN ('VIGENTE', 'ACTIVO'))::int AS vigentes,
                SUM(rango_fin - numero_actual) FILTER (WHERE estado IN ('VIGENTE', 'ACTIVO')) AS restantes, MAX(fecha_recepcion)::text AS ultima,
                bool_or(hojas IS NOT NULL) AS informo_hojas, bool_or(stickers IS NOT NULL) AS informo_stickers,
                SUM(cantidad)::float8 AS recibidos, COALESCE(SUM(hojas), 0)::float8 AS hojas, COALESCE(SUM(stickers), 0)::float8 AS stickers
            FROM fg_correlativo_certificado_sede r WHERE planta_key = ANY($1) AND ${ESTADO_SQL} <> 'ANULADO'
              AND (codigo_dg IS NOT NULL OR archivado_en IS NULL) GROUP BY 1, 2`, [llaves]),
        db.query('SELECT planta_key, serie, recurso, saldo FROM fg_correlativo_saldo WHERE planta_key = ANY($1)', [llaves]),
        db.query(`SELECT planta_key, serie, COUNT(*) FILTER (WHERE estado = 'ACTIVA')::int AS activas,
                COUNT(*) FILTER (WHERE estado = 'PENDIENTE')::int AS pendientes,
                COALESCE(SUM(hojas) FILTER (WHERE estado = 'ACTIVA'), 0)::int AS hojas,
                COALESCE(SUM(stickers) FILTER (WHERE estado = 'ACTIVA'), 0)::int AS stickers
            FROM fg_correlativo_reserva WHERE planta_key = ANY($1) AND estado IN ('ACTIVA', 'PENDIENTE') GROUP BY 1, 2`, [llaves]),
        db.query(`SELECT planta_key, serie, recurso, SUM(salida) AS total FROM fg_correlativo_movimiento
            WHERE planta_key = ANY($1) AND tipo = 'CONSUMO' GROUP BY 1, 2, 3`, [llaves]),
        db.query(`SELECT r.planta_key, i.serie, COUNT(*)::int AS total FROM fg_correlativo_numero_inutilizado i
            JOIN fg_correlativo_certificado_sede r ON r.id = i.rango_id
            WHERE r.planta_key = ANY($1) AND i.compensado_por_id IS NULL GROUP BY 1, 2`, [llaves]),
        // Se agrupan por el código del número que dejó de ser válido.
        db.query(`SELECT planta_key, split_part(numero_anterior, '-', 2) AS serie, COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE tipo = 'RECTIFICACION')::int AS rectificados, COUNT(*) FILTER (WHERE tipo = 'DUPLICADO')::int AS duplicados
            FROM fg_certificado_reemplazo WHERE planta_key = ANY($1) GROUP BY 1, 2`, [llaves]),
        // Hojas o stickers que llegaron del Almacén central sin números: no pertenecen a ningún rango.
        db.query(`SELECT planta_key, serie, recurso, SUM(entrada)::float8 AS total FROM fg_correlativo_movimiento
            WHERE planta_key = ANY($1) AND tipo = 'RECEPCION' AND rango_id IS NULL GROUP BY 1, 2, 3`, [llaves])
    ]);
    const buscar = (resultado, planta, serie, recurso) => resultado.rows.find((f) => f.planta_key === planta && f.serie === serie
        && (recurso === undefined || f.recurso === recurso));
    return plantas.map((planta) => {
        const modo = buscar(modos, planta.key, undefined)?.modo || 'HISTORICO';
        const fila = (serie, tipo) => {
            const rango = buscar(rangos, planta.key, serie);
            const reserva = buscar(reservas, planta.key, serie);
            const mixtoHistorico = serie === MIXTO && modo === 'HISTORICO';
            // Antes de activar, el mixto no tiene kardex: su disponibilidad sale del propio rango.
            const saldo = mixtoHistorico ? Number(rango?.restantes || 0) : Number(buscar(saldos, planta.key, serie, 'CORRELATIVO')?.saldo || 0);
            const reservados = reserva?.activas || 0;
            const reemplazo = buscar(reemplazados, planta.key, serie);
            const fisico = (recurso, cantidad, obligatorio, reservado, informado, recibidas) => {
                const saldoFisico = Number(buscar(saldos, planta.key, serie, recurso)?.saldo || 0);
                const sinRango = buscar(sueltos, planta.key, serie, recurso)?.total || 0;
                return {
                    configurado: serie !== MIXTO && cantidad !== null && cantidad !== undefined,
                    porCertificado: serie === MIXTO ? null : cantidad ?? null,
                    obligatorio: serie !== MIXTO && Boolean(obligatorio),
                    recibido: Boolean(informado) || sinRango > 0,
                    recibidas: (recibidas || 0) + sinRango,
                    saldo: saldoFisico,
                    reservados: reservado || 0,
                    disponibles: saldoFisico - (reservado || 0),
                    consumidos: Number(buscar(consumos, planta.key, serie, recurso)?.total || 0)
                };
            };
            return {
                serie,
                tipoCertificado: tipo?.clave || null,
                nombre: tipo?.nombre || 'Mixto histórico',
                numeracionConfigurada: serie === MIXTO || Boolean(tipo?.ancho),
                enUso: serie === MIXTO ? Boolean(rango?.vigentes) : modo === 'POR_TIPO',
                rangosVigentes: rango?.vigentes || 0,
                tieneRecepciones: Boolean(rango),
                ultimaRecepcion: rango?.ultima || null,
                recibidos: rango?.recibidos || 0,
                disponibles: saldo - reservados,
                reservados,
                pendientes: reserva?.pendientes || 0,
                consumidos: Number(buscar(consumos, planta.key, serie, 'CORRELATIVO')?.total || 0),
                inutilizados: buscar(inutilizados, planta.key, serie)?.total || 0,
                // Se emitieron y después los sustituyó otro número. No son números inutilizados.
                reemplazados: reemplazo?.total || 0,
                reemplazadosPorRectificacion: reemplazo?.rectificados || 0,
                reemplazadosPorDuplicado: reemplazo?.duplicados || 0,
                nivel: rango ? kardex.nivelDe(saldo - reservados) : null,
                hojas: fisico('HOJA', tipo?.hojasPorCertificado ?? kardex.HOJAS_POR_DEFECTO, tipo?.hojasObligatorio, reserva?.hojas, rango?.informo_hojas, rango?.hojas),
                stickers: fisico('STICKER', tipo?.stickersPorCertificado, tipo?.stickersObligatorio, reserva?.stickers, rango?.informo_stickers, rango?.stickers)
            };
        };
        const series = tipos.filter((t) => t.activo || buscar(rangos, planta.key, t.codigo)).map((t) => fila(t.codigo, t));
        if (buscar(rangos, planta.key, MIXTO)) series.unshift(fila(MIXTO, null));
        return { plantaKey: planta.key, sede: planta.nombre, modo, series };
    });
};

const recepciones = async (plantas, filtros = {}) => {
    const { limite, salto, numero } = pagina(filtros);
    const { rows } = await db.query(`
        SELECT COUNT(*) OVER ()::int AS total_filas, r.id, r.planta_key AS "plantaKey", p.nombre AS sede,
               COALESCE(r.codigo_dg, '${MIXTO}') AS serie, t.nombre AS "tipoNombre", r.rango_inicio::float8 AS "rangoInicio",
               r.rango_fin::float8 AS "rangoFin", r.numero_actual::float8 AS "numeroActual", r.cantidad::float8 AS cantidad,
               CASE WHEN r.estado IN ('CERRADO', 'ANULADO') THEN 0 ELSE (r.rango_fin - r.numero_actual - i.futuros)::float8 END AS restantes,
               i.total AS inutilizados, ${ESTADO_SQL} AS estado, r.fecha_recepcion::text AS "fechaRecepcion", r.responsable, r.hojas, r.stickers,
               r.documento, r.observacion, r.usuario_registro AS "usuarioRegistro", r.fecha_creacion::timestamptz AS "registradoEn",
               r.fecha_cierre::timestamptz AS "cerradoEn", r.rango_origen_id AS "rangoOrigenId",
               r.archivado_en AS "archivadoEn", r.archivado_por AS "archivadoPor", r.archivado_motivo AS "archivadoMotivo",
               anu.motivo AS "anuladoMotivo", anu.usuario AS "anuladoPor"
        FROM fg_correlativo_certificado_sede r
        JOIN fg_planta p ON p.key = r.planta_key
        LEFT JOIN fg_tipo_certificado t ON t.clave = r.tipo_certificado_clave
        CROSS JOIN LATERAL (SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE numero > r.numero_actual)::int AS futuros
            FROM fg_correlativo_numero_inutilizado n WHERE n.rango_id = r.id AND n.compensado_por_id IS NULL) i
        LEFT JOIN LATERAL (SELECT a.motivo, a.usuario FROM fg_correlativo_movimiento a WHERE a.rango_id = r.id AND ${ESTADO_SQL} = 'ANULADO'
            AND (a.clave = 'ANU|' || r.id OR a.tipo = 'COMPENSACION') ORDER BY a.id DESC LIMIT 1) anu ON true
        WHERE r.planta_key = ANY($1)
          AND ($2::text IS NULL OR COALESCE(r.codigo_dg, '${MIXTO}') = $2)
          AND ${FILTRO_ESTADO_SQL}
          AND ($4::date IS NULL OR COALESCE(r.fecha_recepcion, r.fecha_asignacion::date) >= $4)
          AND ($5::date IS NULL OR COALESCE(r.fecha_recepcion, r.fecha_asignacion::date) <= $5)
        ORDER BY COALESCE(r.fecha_recepcion, r.fecha_asignacion::date) DESC, r.id DESC LIMIT $6 OFFSET $7
    `, [plantas.map((p) => p.key), opcional(filtros.serie), opcional(filtros.estado), fecha(filtros.desde), fecha(filtros.hasta), limite, salto]);
    return { total: rows[0]?.total_filas || 0, pagina: numero, limite, filas: rows.map(({ total_filas: _t, ...fila }) => ({ ...fila, id: Number(fila.id) })) };
};

/** Qué originó el movimiento. Un reemplazo consume un número nuevo; no es una segunda emisión ni una inutilización. */
const ORIGEN_SQL = `CASE WHEN rem.tipo IS NOT NULL THEN rem.tipo WHEN m.tipo = 'CONSUMO' THEN 'EMISION'
    WHEN m.tipo IN ('INUTILIZACION', 'PERDIDA', 'DETERIORO') THEN 'INUTILIZACION' WHEN m.tipo IN ('AJUSTE', 'COMPENSACION') THEN 'AJUSTE' END`;

const COLUMNAS_MOVIMIENTO = `m.id::float8 AS id, m.registrado_en AS "registradoEn", m.planta_key AS "plantaKey",
               p.nombre AS sede, m.serie, t.nombre AS "tipoNombre", m.recurso, m.tipo, m.entrada::float8 AS entrada, m.salida::float8 AS salida,
               m.saldo_anterior::float8 AS "saldoAnterior", m.saldo_posterior::float8 AS "saldoPosterior",
               m.numero_desde::float8 AS "numeroDesde", m.numero_hasta::float8 AS "numeroHasta", m.rango_id::float8 AS "rangoId",
               m.certificado_id::float8 AS "certificadoId", num.numero AS "numeroCertificado",
               ${ORIGEN_SQL} AS origen, rem.numero_anterior AS "numeroAnterior", rem.numero_nuevo AS "numeroNuevo",
               CASE WHEN m.tipo = 'CONSUMO' THEN (SELECT s.numero_nuevo FROM fg_certificado_reemplazo s WHERE s.certificado_id = m.certificado_id AND s.numero_anterior = num.numero) END AS "reemplazadoPor",
               m.movimiento_origen_id::float8 AS "movimientoOrigenId", m.documento, m.motivo, m.usuario, r.responsable, r.fecha_recepcion::text AS "fechaRecepcion",
               EXISTS (SELECT 1 FROM fg_correlativo_movimiento x WHERE x.movimiento_origen_id = m.id AND x.tipo = 'COMPENSACION') AS compensado,
               -- Hojas o stickers que llegaron sueltos del Almacén central: se corrigen devolviéndolos.
               (m.tipo = 'RECEPCION' AND m.rango_id IS NULL AND m.clave LIKE 'CEN|%') AS "devolvible",
               -- La recepción vino del Almacén central, o esta compensación le devolvió lo que vino de él.
               COALESCE(ori.clave, m.clave) LIKE 'CEN|%' AS "conCentral"`;
const ORIGEN_MOVIMIENTO = `FROM fg_correlativo_movimiento m
        LEFT JOIN fg_correlativo_movimiento ori ON ori.id = m.movimiento_origen_id
        JOIN fg_planta p ON p.key = m.planta_key
        LEFT JOIN fg_tipo_certificado t ON t.codigo = m.serie
        LEFT JOIN fg_certificado c ON c.id = m.certificado_id
        LEFT JOIN fg_certificado_reemplazo rem ON rem.id = m.reemplazo_id
        -- El número que entregó este movimiento, aunque el certificado ya tenga otro.
        CROSS JOIN LATERAL (SELECT COALESCE(rem.numero_nuevo, CASE WHEN m.tipo = 'CONSUMO' THEN (SELECT p.numero_anterior
            FROM fg_certificado_reemplazo p WHERE p.certificado_id = m.certificado_id AND p.orden = 1) END, c.numero_certificado) AS numero) num
        LEFT JOIN fg_correlativo_certificado_sede r ON r.id = m.rango_id`;
const FILTROS_MOVIMIENTO = `WHERE m.planta_key = ANY($1)
          AND ($9::text IS NULL OR ${ORIGEN_SQL} = $9 OR ($9 = 'REEMPLAZO' AND rem.id IS NOT NULL))
          AND ($2::text IS NULL OR m.serie = $2) AND ($3::text IS NULL OR m.tipo = $3) AND ($4::text IS NULL OR m.recurso = $4)
          AND ($5::date IS NULL OR m.registrado_en >= $5::date::timestamp AT TIME ZONE 'America/Lima')
          AND ($6::date IS NULL OR m.registrado_en < ($6::date + 1)::timestamp AT TIME ZONE 'America/Lima')`;
const valoresMovimiento = (plantas, filtros, { limite, salto }) => [plantas.map((p) => p.key), opcional(filtros.serie), opcional(filtros.movimiento),
    opcional(filtros.recurso), fecha(filtros.desde), fecha(filtros.hasta), limite, salto, opcional(filtros.origen)];

const movimientos = async (plantas, filtros = {}) => {
    const { limite, salto, numero } = pagina(filtros);
    const { rows } = await db.query(`SELECT COUNT(*) OVER ()::int AS total_filas, ${COLUMNAS_MOVIMIENTO} ${ORIGEN_MOVIMIENTO} ${FILTROS_MOVIMIENTO}
        ORDER BY m.id DESC LIMIT $7 OFFSET $8`, valoresMovimiento(plantas, filtros, { limite, salto }));
    return { total: rows[0]?.total_filas || 0, pagina: numero, limite, filas: rows.map(({ total_filas: _t, ...fila }) => fila) };
};

/**
 * Operación a la que pertenece un movimiento. Una recepción y una emisión registran sus recursos con la misma clave y distinto
 * final; anular una recepción compensa a la vez todos los suyos. Lo demás (ajustes, conciliaciones, devoluciones sueltas) es
 * una operación por sí mismo. No se agrupa por fecha ni por cantidad.
 */
const OPERACION_SQL = `CASE WHEN m.tipo IN ('RECEPCION', 'CONSUMO') AND m.clave ~ '\\|(CORRELATIVO|HOJA|STICKER)$' AND m.clave NOT LIKE 'REM|%'
        THEN regexp_replace(m.clave, '\\|[A-Z]+$', '')
    WHEN m.tipo = 'COMPENSACION' AND m.rango_id IS NOT NULL AND ori.tipo = 'RECEPCION' THEN 'ANULACION|' || regexp_replace(ori.clave, '\\|[A-Z]+$', '')
    ELSE 'MOV|' || m.id END`;

/** Los mismos movimientos reunidos por operación. Un filtro que coincide con un recurso trae la operación completa. */
const operaciones = async (plantas, filtros = {}) => {
    const { limite, salto, numero } = pagina(filtros);
    const { rows: grupos } = await db.query(`SELECT COUNT(*) OVER ()::int AS total, ${OPERACION_SQL} AS operacion ${ORIGEN_MOVIMIENTO} ${FILTROS_MOVIMIENTO}
        GROUP BY 2 ORDER BY MAX(m.id) DESC LIMIT $7 OFFSET $8`, valoresMovimiento(plantas, filtros, { limite, salto }));
    const { rows } = await db.query(`SELECT ${OPERACION_SQL} AS operacion, ${COLUMNAS_MOVIMIENTO} ${ORIGEN_MOVIMIENTO}
        WHERE m.planta_key = ANY($1) AND ${OPERACION_SQL} = ANY($2) ORDER BY m.id`, [plantas.map((p) => p.key), grupos.map((g) => g.operacion)]);
    return { total: grupos[0]?.total || 0, pagina: numero, limite, filas: grupos.map(({ operacion }) => ({ operacion,
        movimientos: rows.filter((m) => m.operacion === operacion).map(({ operacion: _o, ...fila }) => fila) })) };
};

const reservas = async (plantas, filtros = {}) => (await db.query(`
    SELECT r.id::float8 AS id, r.certificado_id::float8 AS "certificadoId", r.planta_key AS "plantaKey", p.nombre AS sede, r.serie, r.estado, r.origen,
           r.creada_en AS "creadaEn", r.duplicado_id::float8 AS "duplicadoId", c.tipo_certificado_clave AS "tipoCertificado", ${kardex.VENCIDO_SQL} AS "borradorVencido",
           (r.duplicado_id IS NOT NULL OR ${kardex.OBLIGACIONES_SQL}) AS cobrada
    FROM fg_correlativo_reserva r JOIN fg_certificado c ON c.id = r.certificado_id JOIN fg_planta p ON p.key = r.planta_key
    WHERE r.planta_key = ANY($1) AND r.estado IN ('ACTIVA', 'PENDIENTE') AND ($2::text IS NULL OR r.serie = $2)
    ORDER BY r.estado DESC, r.id LIMIT 500`, [plantas.map((p) => p.key), opcional(filtros.serie)])).rows;

/** Todos los certificados anulados por reemplazo, también los de una sede sin activar, que no tienen movimiento en el Kardex. */
const reemplazos = async (plantas, filtros = {}) => {
    const { limite, salto, numero } = pagina(filtros);
    if (!await kardex.reemplazosInstalados(db)) return { total: 0, pagina: numero, limite, filas: [] };
    const { rows } = await db.query(`
        SELECT COUNT(*) OVER ()::int AS total_filas, r.id::float8 AS id, r.registrado_en AS "registradoEn", r.planta_key AS "plantaKey", p.nombre AS sede,
               t.codigo AS "codigoDg", t.nombre AS "tipoNombre", r.serie, r.numero_anterior AS "numeroAnterior", r.numero_nuevo AS "numeroNuevo",
               r.tipo AS origen, r.motivo, r.usuario
        FROM fg_certificado_reemplazo r JOIN fg_planta p ON p.key = r.planta_key JOIN fg_certificado c ON c.id = r.certificado_id
        JOIN fg_tipo_certificado t ON t.clave = c.tipo_certificado_clave
        WHERE r.planta_key = ANY($1)
          AND ($2::date IS NULL OR r.registrado_en >= ($2::date)::timestamp AT TIME ZONE 'America/Lima')
          AND ($3::date IS NULL OR r.registrado_en < ($3::date + 1)::timestamp AT TIME ZONE 'America/Lima')
        ORDER BY r.id DESC LIMIT $4 OFFSET $5`, [plantas.map((p) => p.key), fecha(filtros.desde), fecha(filtros.hasta), limite, salto]);
    return { total: rows[0]?.total_filas || 0, pagina: numero, limite, filas: rows.map(({ total_filas: _t, ...fila }) => fila) };
};

/** Hojas y stickers usados por un reemplazo que no se descontaron. Aquí también se ven los reemplazos de una sede sin activar. */
const materiales = async (plantas, filtros = {}) => {
    const { limite, salto, numero } = pagina(filtros);
    if (!await kardex.reemplazosInstalados(db)) return { total: 0, pagina: numero, limite, filas: [] };
    const { rows } = await db.query(`
        SELECT COUNT(*) OVER ()::int AS total_filas, m.id::float8 AS id, m.registrado_en AS "registradoEn", m.planta_key AS "plantaKey", p.nombre AS sede,
               m.codigo_dg AS serie, m.recurso, m.cantidad_prevista AS "cantidadPrevista", m.causa, m.usuario, r.tipo AS origen,
               r.numero_anterior AS "numeroAnterior", r.numero_nuevo AS "numeroNuevo", g.rango_inicio::float8 AS "rangoInicio", g.rango_fin::float8 AS "rangoFin",
               m.cantidad_real AS "cantidadReal", m.movimiento_id IS NOT NULL AS descontado, m.conciliado_en AS "conciliadoEn",
               m.conciliado_por AS "conciliadoPor", m.conciliado_motivo AS "conciliadoMotivo"
        FROM fg_correlativo_material_pendiente m JOIN fg_certificado_reemplazo r ON r.id = m.reemplazo_id JOIN fg_planta p ON p.key = m.planta_key
        JOIN fg_correlativo_certificado_sede g ON g.id = r.rango_id
        WHERE m.planta_key = ANY($1) AND ($2::text IS NULL OR m.codigo_dg = $2)
          AND ($3::text IS NULL OR ($3 = 'PENDIENTE') = (m.conciliado_en IS NULL))
        ORDER BY m.id DESC LIMIT $4 OFFSET $5`, [plantas.map((p) => p.key), opcional(filtros.serie), opcional(filtros.estado), limite, salto]);
    return { total: rows[0]?.total_filas || 0, pagina: numero, limite, filas: rows.map(({ total_filas: _t, ...fila }) => fila) };
};

const eventos = async (plantas, filtros = {}) => {
    const { limite, salto, numero } = pagina(filtros);
    const { rows } = await db.query(`
        SELECT COUNT(*) OVER ()::int AS total_filas, a.id::float8 AS id, a.fecha_evento::timestamptz AS "registradoEn", a.evento, a.mensaje, a.username AS usuario,
               a.planta_key AS "plantaKey", p.nombre AS sede
        FROM fg_auditoria_acceso a LEFT JOIN fg_planta p ON p.key = a.planta_key
        WHERE ((a.entidad LIKE 'fg_correlativo%' AND a.planta_key IS NULL) OR (a.planta_key = ANY($1)
            AND (a.entidad LIKE 'fg_correlativo%' OR a.entidad = 'fg_almacen_central_movimiento')))
          AND ($2::date IS NULL OR a.fecha_evento >= $2::date::timestamp AT TIME ZONE 'America/Lima')
          AND ($3::date IS NULL OR a.fecha_evento < ($3::date + 1)::timestamp AT TIME ZONE 'America/Lima')
        ORDER BY a.id DESC LIMIT $4 OFFSET $5`, [plantas.map((p) => p.key), fecha(filtros.desde), fecha(filtros.hasta), limite, salto]);
    return { total: rows[0]?.total_filas || 0, pagina: numero, limite, filas: rows.map(({ total_filas: _t, ...fila }) => fila) };
};

/** Aviso previo al cobro. Es informativo: la reserva se decide dentro de la transacción del cobro. */
const cupoCertificado = async (certificadoId) => {
    if (!await kardex.instalado(db)) return { controlado: false };
    const cert = await kardex.cargarCertificado(db, certificadoId);
    if (!cert || await kardex.modoSede(db, cert.planta_key) !== 'POR_TIPO' || !cert.ancho_correlativo) return { controlado: false };
    const reserva = await kardex.reservaVigente(db, certificadoId);
    const serie = reserva?.serie || await kardex.serieDe(db, cert.planta_key, cert.tipo_codigo);
    const stock = await kardex.libres(db, cert.planta_key, serie);
    const fisico = kardex.consumoFisico(serie, cert);
    const faltantes = ['HOJA', 'STICKER'].filter((r) => fisico[r].obligatorio && stock[r].libre < fisico[r].cantidad);
    if (stock.CORRELATIVO.libre < 1) faltantes.unshift('CORRELATIVO');
    return { controlado: true, serie, reserva: reserva?.estado || null, disponibles: stock.CORRELATIVO.libre,
        nivel: kardex.nivelDe(stock.CORRELATIVO.libre), faltantes: reserva?.estado === 'ACTIVA' ? [] : faltantes };
};

module.exports = { catalogoTipos, disponibilidad, recepciones, movimientos, operaciones, reservas, reemplazos, materiales, eventos, cupoCertificado };

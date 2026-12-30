const { createHash, randomUUID } = require('node:crypto');
const db = require('../../../config/database');
const { nombreCorrelativo } = require('./faregas-correlativos-nombres');
const sedeRangos = require('./faregas-correlativos-sede.service');
const kardex = require('./faregas-correlativos-kardex.service');
const almacenCentral = require('./faregas-almacen-central.service');

/**
 * Reinicio de rangos de correlativos por código DG (migración 023).
 *
 * Cierra el ciclo de numeración vigente y abre otro, en una sola transacción: retira lo que queda en el Almacén central y en las
 * sedes, archiva los rangos y deja la disponibilidad en cero. Desde ahí los rangos se registran de nuevo, aunque repitan números de
 * un ciclo anterior. Certificados, comprobantes, notas, pagos, Kardex y auditoría no se tocan: conservan su ciclo.
 *
 * - Se detiene si hay reservas, cobros sin emitir, material por conciliar o una rectificación en curso.
 * - Las hojas y los stickers que queden solo se dan de baja si se confirma expresamente, y salen con su movimiento.
 * - No afecta a las hojas para venta ni a los chips: son inventarios aparte.
 *
 * Orden de bloqueos, el mismo del Kardex: sedes -> series DG.
 */

const { MIXTO, enTransaccion } = kardex;
const { exigirIdempotencia, exigirMotivo, bloquearSerie, insertarMovimiento, cerrarBloqueado } = kardex._interno;
const { insertarCentral } = almacenCentral._interno;
const PERMISO = 'FAREGAS_CORRELATIVOS_REINICIAR';
const SERIES = Object.freeze(['22', '39', '41']);
const PALABRA = 'REINICIAR';

const MENSAJES = Object.freeze({
    REINICIO_NO_INSTALADO: 'Falta instalar la actualización de base de datos de los ciclos de numeración.',
    REINICIO_TIPO_INVALIDO: 'Elige Todos, DG-22 GNV, DG-39 Conformidad o DG-41 GLP.',
    REINICIO_CONFIRMACION_INVALIDA: 'Escribe REINICIAR y confirma la operación.',
    REINICIO_SEDE_NO_AUTORIZADA: 'El reinicio alcanza a sedes que no tienes asignadas. Debe hacerlo alguien con acceso a todas ellas.',
    REINICIO_MATERIAL_SIN_TRATAR: 'Quedan hojas o stickers de estos tipos. Concílialos o confirma que se darán de baja con el reinicio.',
    REINICIO_BLOQUEADO: 'Hay operaciones pendientes. Resuélvelas antes de reiniciar. No se cambió nada.',
    REINICIO_RESUMEN_DESACTUALIZADO: 'Los datos cambiaron desde el resumen. Revísalo de nuevo antes de confirmar.',
    REINICIO_SEDE_OCUPADA: 'Una sede está emitiendo en este momento. Vuelve a intentarlo en unos segundos.',
    REINICIO_NO_COMPLETADO: 'La comprobación final no coincidió y se deshizo todo. No se cambió nada.'
});
const errorNegocio = (codigo, statusCode = 409, detalles = null) => kardex.errorNegocio(codigo, statusCode,
    { ...(MENSAJES[codigo] ? { mensaje: MENSAJES[codigo] } : {}), ...detalles });

const instalado = async (queryable = db) =>
    (await queryable.query("SELECT to_regclass('public.fg_correlativo_ciclo') IS NOT NULL AS listo")).rows?.[0]?.listo === true;
const exigirInstalado = async (queryable = db) => {
    if (!await instalado(queryable)) throw errorNegocio('REINICIO_NO_INSTALADO', 503);
};
/** 'TODOS' o una lista de códigos DG. */
const leerSeries = (tipos) => {
    const lista = tipos === 'TODOS' ? [...SERIES] : [...new Set([].concat(tipos ?? []).map(String))].sort();
    if (!lista.length || lista.some((s) => !SERIES.includes(s))) throw errorNegocio('REINICIO_TIPO_INVALIDO', 400);
    return lista;
};

const BLOQUEOS = {
    RESERVA: 'certificados cobrados que esperan su número',
    COBRO_SIN_EMITIR: 'cobros o comprobantes sin certificado emitido',
    MATERIAL_POR_CONCILIAR: 'consumos de hojas o stickers por conciliar',
    RECTIFICACION: 'rectificaciones de correlativos en curso',
    RANGO_SIN_TIPO: 'rangos históricos sin tipo que también entregan números a este código DG. Elige Todos o regularízalos'
};

/** Situación real de los códigos DG elegidos. Solo lee. */
const analizar = async (client, series, plantas) => {
    const todas = series.length === SERIES.length;
    const consulta = async (sql, valores = [series]) => (await client.query(sql, valores)).rows;
    const tipos = await consulta(`SELECT DISTINCT ON (t.codigo) t.codigo AS serie, t.clave, t.nombre, fg_corr_ciclo_vigente(t.codigo) AS ciclo
        FROM fg_tipo_certificado t WHERE t.codigo = ANY($1) ORDER BY t.codigo, t.activo DESC, t.clave`);
    if (tipos.length !== series.length) throw errorNegocio('REINICIO_TIPO_INVALIDO', 400);
    const rangos = await consulta(`SELECT r.id::float8 AS id, r.planta_key AS "plantaKey", p.nombre AS sede, r.codigo_dg AS serie, r.estado, r.rango_inicio::float8 AS desde,
            r.rango_fin::float8 AS hasta, r.numero_actual::float8 AS actual
        FROM fg_correlativo_certificado_sede r JOIN fg_planta p ON p.key = r.planta_key
        WHERE r.codigo_dg = ANY($1) AND r.ciclo = fg_corr_ciclo_vigente(r.codigo_dg) AND r.archivado_en IS NULL AND r.estado <> 'ANULADO' ORDER BY r.codigo_dg, r.rango_inicio`);
    const mixtos = await consulta(todas
        ? `SELECT r.id::float8 AS id, r.planta_key AS "plantaKey", p.nombre AS sede, r.numero_actual::float8 + 1 AS desde, r.rango_fin::float8 AS hasta, NULL AS serie
            FROM fg_correlativo_certificado_sede r JOIN fg_planta p ON p.key = r.planta_key
            WHERE r.codigo_dg IS NULL AND r.estado = 'ACTIVO' AND cardinality($1::text[]) > 0 ORDER BY r.id`
        : `SELECT m.rango_id::float8 AS id, m.planta_key AS "plantaKey", p.nombre AS sede, m.numero_desde::float8 AS desde, m.numero_hasta::float8 AS hasta, s.serie
            FROM unnest($1::text[]) s(serie) CROSS JOIN LATERAL fg_corr_mixtos_en_conflicto(s.serie, 1, 9223372036854775806) m JOIN fg_planta p ON p.key = m.planta_key ORDER BY 1`);
    const tramos = await consulta(`SELECT serie, numero_desde::float8 AS desde, numero_hasta::float8 AS hasta FROM fg_almacen_central_tramo WHERE serie = ANY($1) ORDER BY 1, 2`);
    const centrales = await consulta('SELECT serie, recurso, saldo::float8 AS saldo FROM fg_almacen_central_saldo WHERE serie = ANY($1) AND saldo <> 0');
    const saldos = await consulta(`SELECT s.planta_key AS "plantaKey", p.nombre AS sede, s.serie, s.recurso, s.saldo::float8 AS saldo
        FROM fg_correlativo_saldo s JOIN fg_planta p ON p.key = s.planta_key WHERE s.serie = ANY($1) AND s.saldo <> 0 ORDER BY 3, 2, 4`);
    const usados = await consulta(`SELECT split_part(numero, '-', 2) AS serie, count(*)::int AS total FROM fg_certificado_numero
        WHERE split_part(numero, '-', 2) = ANY($1) AND ciclo = fg_corr_ciclo_vigente(split_part(numero, '-', 2)) GROUP BY 1`);
    const reservas = await consulta(`SELECT t.codigo AS serie, count(*)::int AS total FROM fg_correlativo_reserva r JOIN fg_certificado c ON c.id = r.certificado_id
        JOIN fg_tipo_certificado t ON t.clave = c.tipo_certificado_clave
        WHERE r.estado IN ('ACTIVA', 'PENDIENTE') AND (t.codigo = ANY($1) OR r.serie = ANY($1) OR ($2 AND r.serie = '${MIXTO}')) GROUP BY 1`, [series, todas]);
    const sedes = await consulta(`SELECT key FROM fg_planta WHERE key IN (SELECT planta_key FROM fg_correlativo_certificado_sede UNION SELECT planta_key FROM fg_correlativo_sede_config
        UNION SELECT planta_key FROM fg_certificado WHERE estado = 'BORRADOR') ORDER BY key`, []);
    const cobros = new Map();
    for (const { key } of sedes) {
        const filas = await consulta(`SELECT t.codigo AS serie, count(*)::int AS total FROM (${kardex.SIN_RESERVA_SQL}) x JOIN fg_certificado c ON c.id = x.id
            JOIN fg_tipo_certificado t ON t.clave = c.tipo_certificado_clave WHERE t.codigo = ANY($2) GROUP BY 1`, [key, series]);
        for (const f of filas) cobros.set(f.serie, (cobros.get(f.serie) || 0) + f.total);
    }
    const material = await consulta(`SELECT codigo_dg AS serie, count(*)::int AS total FROM fg_correlativo_material_pendiente
        WHERE conciliado_en IS NULL AND codigo_dg = ANY($1) GROUP BY 1`);
    const rectificaciones = await consulta("SELECT serie, count(*)::int AS total FROM fg_correlativo_rectificacion WHERE estado = 'EN_PROCESO' AND serie = ANY($1) GROUP BY 1");

    const suma = (filas, serie, recurso) => filas.filter((f) => f.serie === serie && f.recurso === recurso).reduce((n, f) => n + f.saldo, 0);
    const totalDe = (filas, serie) => filas.find((f) => f.serie === serie)?.total || 0;
    const porTipo = tipos.map((t) => {
        const propios = rangos.filter((r) => r.serie === t.serie);
        const enSedes = suma(saldos, t.serie, 'CORRELATIVO');
        const enCentral = suma(centrales, t.serie, 'CORRELATIVO');
        return { ...t, etiqueta: nombreCorrelativo(t.serie), cicloNuevo: t.ciclo + 1,
            rangosActivos: propios.filter((r) => r.estado === 'VIGENTE').length + tramos.filter((x) => x.serie === t.serie).length,
            disponibles: enSedes + enCentral, enCentral, enSedes, utilizados: totalDe(usados, t.serie), reservados: totalDe(reservas, t.serie),
            hojas: suma(saldos, t.serie, 'HOJA') + suma(centrales, t.serie, 'HOJA'), stickers: suma(saldos, t.serie, 'STICKER') + suma(centrales, t.serie, 'STICKER'),
            sedes: [...new Set([...propios.map((r) => r.sede), ...saldos.filter((s) => s.serie === t.serie).map((s) => s.sede)])].sort(),
            rangos: [...tramos.filter((x) => x.serie === t.serie).map((x) => ({ lugar: 'Almacén central', desde: x.desde, hasta: x.hasta, estado: 'EN_CENTRAL' })),
                ...propios.map((r) => ({ lugar: r.sede, desde: r.desde, hasta: r.hasta, estado: r.estado, siguiente: r.estado === 'VIGENTE' && r.actual < r.hasta ? r.actual + 1 : null }))] };
    });
    const bloqueos = [];
    const bloquear = (codigo, serie, total) => { if (total) bloqueos.push({ codigo, serie, total, mensaje: `${serie ? `${nombreCorrelativo(serie)}: ` : ''}${total} ${BLOQUEOS[codigo]}.` }); };
    for (const r of reservas) bloquear('RESERVA', r.serie, r.total);
    for (const [serie, total] of cobros) bloquear('COBRO_SIN_EMITIR', serie, total);
    for (const m of material) bloquear('MATERIAL_POR_CONCILIAR', m.serie, m.total);
    for (const r of rectificaciones) bloquear('RECTIFICACION', r.serie, r.total);
    if (!todas) for (const serie of series) bloquear('RANGO_SIN_TIPO', serie, mixtos.filter((m) => m.serie === serie).length);
    const permitidas = new Set(plantas.map((p) => String(p.key)));
    const afectadas = [...rangos, ...mixtos, ...saldos];
    const huella = createHash('sha256').update(JSON.stringify([tipos, rangos, mixtos, tramos, centrales, saldos, usados, bloqueos])).digest('hex');
    return { interno: { rangos, mixtos: todas ? mixtos : [], tramos, centrales, saldos, sedes: sedes.map((s) => s.key) },
        sedeNoAutorizada: afectadas.some((r) => !permitidas.has(String(r.plantaKey))),
        vista: { todos: todas, tipos: porTipo, rangosSinTipo: todas ? mixtos.map(({ sede, desde, hasta }) => ({ sede, desde, hasta })) : [],
            hojas: porTipo.reduce((n, t) => n + t.hojas, 0), stickers: porTipo.reduce((n, t) => n + t.stickers, 0), bloqueos, permitido: bloqueos.length === 0, huella } };
};

const resumen = async (tipos, contexto) => {
    await exigirInstalado();
    const series = leerSeries(tipos);
    const client = await db.connect();
    try {
        await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const { vista, sedeNoAutorizada } = await analizar(client, series, contexto.plantas);
        if (sedeNoAutorizada) throw errorNegocio('REINICIO_SEDE_NO_AUTORIZADA', 403);
        return vista;
    } finally {
        await client.query('ROLLBACK').catch(() => {});
        client.release();
    }
};

const huellaCertificados = async (client, series) => (await client.query(`SELECT count(*)::text || md5(COALESCE(string_agg(concat_ws('|', certificado_id, numero, vigente, ciclo), ','
    ORDER BY certificado_id, numero, ciclo), '')) AS huella FROM fg_certificado_numero WHERE split_part(numero, '-', 2) = ANY($1)`, [series])).rows[0].huella;

/** Con sedes y series bloqueadas. Los movimientos originales se conservan; lo que queda sale con uno nuevo. */
const retirar = async (client, { interno, series, clave, motivo, usuario }) => {
    const nota = `Reinicio de correlativos: ${motivo}`.slice(0, 500);
    for (const m of interno.mixtos) {
        const { rows: [rango] } = await client.query('SELECT * FROM fg_correlativo_certificado_sede WHERE id = $1 FOR UPDATE', [m.id]);
        if (await kardex.modoSede(client, rango.planta_key) !== 'POR_TIPO') {
            // Sin activar, el rango sin tipo no figura en el Kardex: se asienta lo que le queda para que su cierre quede registrado.
            const restantes = Number(rango.rango_fin) - Number(rango.numero_actual) - await kardex._interno.contarInutilizados(client, rango);
            if (restantes > 0) {
                await insertarMovimiento(client, { clave: `RCS|${clave}|${rango.id}`, plantaKey: rango.planta_key, serie: MIXTO, recurso: 'CORRELATIVO', tipo: 'SALDO_INICIAL',
                    entrada: restantes, rangoId: rango.id, desde: Number(rango.numero_actual) + 1, hasta: rango.rango_fin, motivo: nota, usuario });
            }
        }
        await cerrarBloqueado(client, rango, nota, usuario, 'RCI');
    }
    for (const r of interno.rangos.filter((x) => x.estado === 'VIGENTE')) {
        const { rows: [rango] } = await client.query('SELECT * FROM fg_correlativo_certificado_sede WHERE id = $1 FOR UPDATE', [r.id]);
        await cerrarBloqueado(client, rango, nota, usuario, 'RCI');
    }
    await client.query(`UPDATE fg_correlativo_certificado_sede SET archivado_en = clock_timestamp(), archivado_por = $3, archivado_motivo = $4, fecha_modificacion = CURRENT_TIMESTAMP
        WHERE archivado_en IS NULL AND ((codigo_dg = ANY($1) AND ciclo = fg_corr_ciclo_vigente(codigo_dg)) OR id = ANY($2::bigint[]))`,
    [series, interno.mixtos.map((m) => m.id), usuario, nota]);
    for (const s of interno.saldos.filter((x) => x.recurso !== 'CORRELATIVO')) {
        await insertarMovimiento(client, { clave: `RCI|${clave}|${s.plantaKey}|${s.serie}|${s.recurso}`, plantaKey: s.plantaKey, serie: s.serie, recurso: s.recurso, tipo: 'AJUSTE',
            salida: s.saldo, motivo: nota, usuario });
    }
    const claves = new Map((await client.query('SELECT codigo, min(clave) AS clave FROM fg_tipo_certificado WHERE codigo = ANY($1) GROUP BY 1', [series])).rows.map((t) => [t.codigo, t.clave]));
    const central = (serie, datos) => insertarCentral(client, { solicitud: randomUUID(), serie, tipoClave: claves.get(serie), tipo: 'REINICIO', documento: null, observacion: nota, usuario, ...datos });
    for (const t of interno.tramos) await central(t.serie, { recurso: 'CORRELATIVO', cantidad: t.hasta - t.desde + 1, desde: t.desde, hasta: t.hasta });
    for (const c of interno.centrales.filter((x) => x.recurso !== 'CORRELATIVO')) await central(c.serie, { recurso: c.recurso, cantidad: c.saldo });
    // El modelo anterior a los rangos por sede tampoco puede seguir entregando números del ciclo cerrado.
    await client.query(`UPDATE fg_correlativo_certificado SET activo = false, fecha_cierre = COALESCE(fecha_cierre, CURRENT_TIMESTAMP), fecha_modificacion = CURRENT_TIMESTAMP
        WHERE activo AND tipo_certificado_clave IN (SELECT clave FROM fg_tipo_certificado WHERE codigo = ANY($1))`, [series]);
    // El propio reinicio no debe avisar "sin correlativos": la próxima recepción abre su aviso.
    await client.query("UPDATE fg_correlativo_saldo SET nivel_alertado = 'ROJO' WHERE serie = ANY($1) OR (serie = $2 AND saldo = 0)", [series, MIXTO]);
};

const sinInternos = ({ huella: _h, permitido: _p, bloqueos: _b, ...vista }) => vista;

const reiniciar = async (datos, contexto) => {
    await exigirInstalado();
    const series = leerSeries(datos.tipos);
    const clave = exigirIdempotencia(datos.idempotencia);
    const motivo = exigirMotivo(datos.motivo);
    const { usuario } = contexto;
    if (datos.palabra !== PALABRA || datos.confirmado !== true) throw errorNegocio('REINICIO_CONFIRMACION_INVALIDA', 400);
    const tarea = async (client) => {
        await client.query("SET LOCAL lock_timeout = '20s'");
        const { rows: sedes } = await client.query('SELECT key FROM fg_planta ORDER BY key');
        for (const { key } of sedes) await sedeRangos.bloquearSede(client, key);
        for (const serie of series) await bloquearSerie(client, serie, true);
        // Después de los bloqueos: un doble clic espera aquí y recibe el mismo resultado.
        const { rows: [previo] } = await client.query('SELECT * FROM fg_correlativo_reinicio WHERE idempotencia = $1', [clave]);
        if (previo) {
            if (previo.series.join() !== series.join() || previo.usuario !== usuario) throw errorNegocio('IDEMPOTENCIA_CONFLICTO');
            return { id: Number(previo.id), series, repetido: true, antes: previo.antes, despues: previo.despues };
        }

        const { interno, vista: antes, sedeNoAutorizada } = await analizar(client, series, contexto.plantas);
        if (sedeNoAutorizada) throw errorNegocio('REINICIO_SEDE_NO_AUTORIZADA', 403);
        if (!antes.permitido) throw errorNegocio('REINICIO_BLOQUEADO', 409, { bloqueos: antes.bloqueos });
        if (antes.huella !== datos.huella) throw errorNegocio('REINICIO_RESUMEN_DESACTUALIZADO');
        if ((antes.hojas || antes.stickers) && datos.retirarMaterial !== true) {
            throw errorNegocio('REINICIO_MATERIAL_SIN_TRATAR', 409, { hojas: antes.hojas, stickers: antes.stickers });
        }
        const certificados = await huellaCertificados(client, series);
        await retirar(client, { interno, series, clave, motivo, usuario });

        const despues = { tipos: antes.tipos.map((t) => ({ serie: t.serie, ciclo: t.cicloNuevo, rangosActivos: 0, disponibles: 0, reservados: 0, hojas: 0, stickers: 0 })) };
        const { rows: [reinicio] } = await client.query(`INSERT INTO fg_correlativo_reinicio (idempotencia, series, motivo, usuario, perfil, antes, despues)
            VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, registrado_en`, [clave, series, motivo, usuario, contexto.perfil || null, JSON.stringify(sinInternos(antes)), JSON.stringify(despues)]);
        for (const t of antes.tipos) {
            // La base solo deja cerrar un ciclo vacío: sin rangos, saldos ni operaciones pendientes.
            await client.query(`UPDATE fg_correlativo_ciclo SET estado = 'CERRADO', cerrado_en = clock_timestamp(), cerrado_por = $3 WHERE serie = $1 AND numero = $2`, [t.serie, t.ciclo, usuario]);
            await client.query('INSERT INTO fg_correlativo_ciclo (serie, numero, reinicio_id, abierto_por) VALUES ($1,$2,$3,$4)', [t.serie, t.cicloNuevo, reinicio.id, usuario]);
        }
        const final = (await analizar(client, series, contexto.plantas)).vista;
        const correcto = final.tipos.every((t, i) => t.ciclo === antes.tipos[i].cicloNuevo && !t.rangosActivos && !t.disponibles && !t.utilizados && !t.hojas && !t.stickers)
            && await huellaCertificados(client, series) === certificados;
        if (!correcto) throw errorNegocio('REINICIO_NO_COMPLETADO');
        return { id: Number(reinicio.id), series, repetido: false, registradoEn: reinicio.registrado_en, antes: sinInternos(antes), despues };
    };
    try {
        return await enTransaccion(tarea);
    } catch (error) {
        if (['55P03', '40P01'].includes(error?.code)) throw errorNegocio('REINICIO_SEDE_OCUPADA');
        throw error;
    }
};

/** Ciclos por código DG y reinicios hechos. */
const historial = async () => {
    await exigirInstalado();
    const [ciclos, reinicios] = await Promise.all([
        db.query(`SELECT c.serie, c.numero, c.estado, c.abierto_por AS "abiertoPor", c.abierto_en AS "abiertoEn", c.cerrado_por AS "cerradoPor", c.cerrado_en AS "cerradoEn", c.reinicio_id::float8 AS "reinicioId",
            (SELECT count(*)::int FROM fg_certificado_numero n WHERE split_part(n.numero, '-', 2) = c.serie AND n.ciclo = c.numero) AS certificados
            FROM fg_correlativo_ciclo c WHERE c.serie = ANY($1) ORDER BY c.serie, c.numero DESC`, [SERIES]),
        db.query(`SELECT id::float8 AS id, series, motivo, usuario, perfil, antes, despues, resultado, registrado_en AS "registradoEn" FROM fg_correlativo_reinicio ORDER BY id DESC LIMIT 100`)
    ]);
    return { ciclos: ciclos.rows, reinicios: reinicios.rows };
};

module.exports = { PERMISO, SERIES, PALABRA, MENSAJES, instalado, resumen, reiniciar, historial };

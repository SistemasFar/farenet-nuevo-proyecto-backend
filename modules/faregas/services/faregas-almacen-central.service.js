const db = require('../../../config/database');
const { nombreCorrelativo } = require('./faregas-correlativos-nombres');
const sedeRangos = require('./faregas-correlativos-sede.service');
const kardex = require('./faregas-correlativos-kardex.service');

/**
 * Almacén central de correlativos DG, hojas y stickers (migración 020).
 *
 * - No es una sede: lo que está aquí no sirve para emitir. Una distribución lo descuenta y crea la recepción de la sede.
 * - Es la única entrada de stock de una sede: su pantalla de recepción y la del central usan `distribuir` (migración 021).
 * - Correlativos, hojas y stickers se controlan por separado, siempre dentro de su código DG.
 * - Los saldos y los números que quedan los calcula PostgreSQL al insertar cada movimiento; los movimientos son inmutables.
 *
 * Orden de bloqueos, el mismo del kardex: sede -> serie DG.
 */

const { errorNegocio, enTransaccion, RECURSOS } = kardex;
const { exigirIdempotencia, normalizarRecepcion, cantidadFisica, texto, exigirMotivo, bloquearSerie, validarNumerosLibres,
    insertarRecepcion, insertarMovimiento, rebalancear } = kardex._interno;
const PERMISOS = Object.freeze({
    ver: 'FAREGAS_CORRELATIVOS_CENTRAL_VER',
    recibir: 'FAREGAS_CORRELATIVOS_CENTRAL_RECIBIR',
    distribuir: 'FAREGAS_CORRELATIVOS_CENTRAL_DISTRIBUIR'
});

let instaladoHasta = 0;
const instalado = async (queryable = db) => {
    if (Date.now() < instaladoHasta) return true;
    const { rows } = await queryable.query("SELECT to_regclass('public.fg_almacen_central_movimiento') IS NOT NULL AS listo");
    if (rows?.[0]?.listo !== true) return false;
    instaladoHasta = Date.now() + 60000;
    return true;
};
const exigirInstalado = async () => {
    if (!await instalado()) throw errorNegocio('ALMACEN_CENTRAL_NO_INSTALADO', 503);
};

/** Tipo DG, rango opcional y cantidades físicas opcionales. Al menos uno de los tres recursos debe venir. */
const normalizar = async (client, datos, usuario) => {
    const hojas = cantidadFisica(datos.hojas) || null;
    const stickers = cantidadFisica(datos.stickers) || null;
    const vacio = (valor) => valor === undefined || valor === null || valor === '';
    const conRango = !vacio(datos.rangoInicio) || !vacio(datos.rangoFin);
    if (!conRango && !hojas && !stickers) throw errorNegocio('CENTRAL_SIN_MATERIAL', 400);
    const { rows: [{ hoy }] } = await client.query("SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date::text AS hoy");
    // Sin números, el rango 1-1 solo sirve para validar el tipo con las mismas reglas de una recepción.
    const base = await normalizarRecepcion(client, { ...datos, ...(conRango ? {} : { rangoInicio: 1, rangoFin: 1 }),
        fechaRecepcion: hoy, responsable: usuario });
    return { ...base, conRango, hojas, stickers, documento: texto(datos.documento, 100), observacion: texto(datos.observacion, 500) };
};

const asientos = (r) => [
    ...(r.conRango ? [{ recurso: 'CORRELATIVO', cantidad: r.fin - r.inicio + 1, desde: r.inicio, hasta: r.fin }] : []),
    ...(r.hojas ? [{ recurso: 'HOJA', cantidad: r.hojas }] : []),
    ...(r.stickers ? [{ recurso: 'STICKER', cantidad: r.stickers }] : [])
];

const insertarCentral = (client, m) => client.query(`
    INSERT INTO fg_almacen_central_movimiento (solicitud, serie, tipo_certificado_clave, recurso, tipo, entrada, salida, numero_desde,
        numero_hasta, planta_destino, anula_solicitud, documento, observacion, usuario${m.rectificacionId ? ', rectificacion_id' : ''})
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14${m.rectificacionId ? ',$15' : ''})`, [m.solicitud, m.serie, m.tipoClave, m.recurso, m.tipo,
    m.tipo === 'RECEPCION' ? m.cantidad : 0, m.tipo === 'RECEPCION' ? 0 : m.cantidad, m.desde ?? null, m.hasta ?? null,
    m.planta || null, m.anula || null, m.documento, m.observacion, m.usuario, ...(m.rectificacionId ? [m.rectificacionId] : [])]);

/** true si la misma solicitud ya se registró con los mismos datos; con otros, conflicto. */
const yaRegistrada = async (client, solicitud, tipo, serie, planta, filas) => {
    const { rows } = await client.query('SELECT * FROM fg_almacen_central_movimiento WHERE solicitud = $1', [solicitud]);
    if (!rows.length) return false;
    const igual = rows.length === filas.length && filas.every((f) => rows.some((r) => r.recurso === f.recurso && r.tipo === tipo
        && r.serie === serie && (r.planta_destino || null) === (planta || null) && Number(r.entrada) + Number(r.salida) === f.cantidad
        && (f.desde === undefined || Number(r.numero_desde) === f.desde)));
    if (!igual) throw errorNegocio('IDEMPOTENCIA_CONFLICTO');
    return true;
};

const resumenOperacion = (r) => ({ serie: r.tipo.codigo, tipoCertificado: r.tipo.clave,
    rangoInicio: r.conRango ? r.inicio : null, rangoFin: r.conRango ? r.fin : null,
    correlativos: r.conRango ? r.fin - r.inicio + 1 : 0, hojas: r.hojas || 0, stickers: r.stickers || 0 });

const recibir = async (datos, usuario) => {
    await exigirInstalado();
    const solicitud = exigirIdempotencia(datos.idempotencia);
    return enTransaccion(async (client) => {
        const r = await normalizar(client, datos, usuario);
        const serie = r.tipo.codigo;
        await bloquearSerie(client, serie, true);
        const filas = asientos(r);
        if (await yaRegistrada(client, solicitud, 'RECEPCION', serie, null, filas)) return { ...resumenOperacion(r), repetida: true };
        if (r.conRango) await validarNumerosLibres(client, serie, r.inicio, r.fin);
        for (const f of filas) {
            await insertarCentral(client, { ...f, solicitud, serie, tipoClave: r.tipo.clave, tipo: 'RECEPCION', documento: r.documento,
                observacion: r.observacion, usuario });
        }
        return { ...resumenOperacion(r), repetida: false };
    });
};

const NOMBRES = { CORRELATIVO: 'correlativos', HOJA: 'hojas', STICKER: 'stickers' };
/** Con la serie bloqueada, comprueba que el central tenga lo pedido de este mismo código DG e informa cuánto hay. */
const exigirDisponible = async (client, serie, filas) => {
    const { rows } = await client.query('SELECT recurso, saldo FROM fg_almacen_central_saldo WHERE serie = $1', [serie]);
    for (const { recurso, cantidad } of filas) {
        const disponible = Number(rows.find((r) => r.recurso === recurso)?.saldo || 0);
        if (cantidad > disponible) {
            throw errorNegocio('CENTRAL_SALDO_INSUFICIENTE', 409, { recurso, disponible, solicitado: cantidad,
                mensaje: `El Almacén central tiene ${disponible} ${NOMBRES[recurso]} ${nombreCorrelativo(serie)} disponibles. No se puede registrar ${cantidad}.` });
        }
    }
};

/** Descuenta del central y registra la recepción de la sede. Requiere la sede y la serie ya bloqueadas. */
const entregarASede = async (client, r, { plantaKey, solicitud, filas, usuario, motivo = 'Recibido del Almacén central', rectificacionId }) => {
    const serie = r.tipo.codigo;
    await exigirDisponible(client, serie, filas);
    // Primero sale del central: así los números dejan de figurar en él antes de registrarse en la sede.
    for (const f of filas) {
        await insertarCentral(client, { ...f, solicitud, serie, tipoClave: r.tipo.clave, tipo: 'DISTRIBUCION', planta: plantaKey,
            documento: r.documento, observacion: r.observacion, usuario, rectificacionId });
    }
    const clave = `CEN|${solicitud}`;
    let id = null;
    if (r.conRango) {
        await validarNumerosLibres(client, serie, r.inicio, r.fin, { id: rectificacionId });
        id = await insertarRecepcion(client, plantaKey, r, { clave, documento: r.documento, observacion: r.observacion, motivo, usuario });
    } else {
        for (const f of filas) {
            await insertarMovimiento(client, { clave: `${clave}|${f.recurso}`, plantaKey, serie, recurso: f.recurso, tipo: 'RECEPCION',
                entrada: f.cantidad, documento: r.documento, motivo, usuario });
        }
    }
    const activada = await kardex.activarSiCorresponde(client, plantaKey, usuario, 'Activación automática por recepción por tipo');
    const { atendidas } = await rebalancear(client, plantaKey, serie);
    await kardex.evaluarAlertas(client, plantaKey, serie, { repuestos: filas.map((f) => f.recurso) });
    return { id, atendidas, activada };
};

/**
 * Sin autorización, las hojas y los stickers de una recepción son los que corresponden a su rango (una hoja por número si el
 * tipo no tiene otra cantidad). Un sticker sin cantidad configurada acompaña a cada número o no viene. Quien puede ajustar el
 * inventario o distribuir desde el central registra también diferencias reales y material suelto.
 */
const exigirCantidadesDelRango = async (client, r) => {
    const { rows: [config] } = await client.query(`SELECT hojas_por_certificado AS hojas, stickers_por_certificado AS stickers
        FROM fg_correlativo_tipo_config WHERE tipo_certificado_clave = $1`, [r.tipo.clave]);
    const numeros = r.conRango ? r.fin - r.inicio + 1 : 0;
    const hojas = numeros * (config?.hojas ?? kardex.HOJAS_POR_DEFECTO);
    const stickers = config?.stickers === null || config?.stickers === undefined ? [0, numeros] : [numeros * config.stickers];
    if (!r.conRango || (r.hojas || 0) !== hojas || !stickers.includes(r.stickers || 0)) {
        throw errorNegocio('DIFERENCIA_FISICA_NO_AUTORIZADA', 403, { hojas, stickers });
    }
};

/** Pasa material del central a una sede ya autorizada para el usuario. Todo ocurre en una sola transacción. */
const distribuir = async (datos, usuario, { admiteDiferencias = true } = {}) => {
    await exigirInstalado();
    const solicitud = exigirIdempotencia(datos.idempotencia);
    const { plantaKey } = datos;
    return enTransaccion(async (client) => {
        const r = await normalizar(client, datos, usuario);
        const serie = r.tipo.codigo;
        if (!admiteDiferencias) await exigirCantidadesDelRango(client, r);
        await sedeRangos.bloquearSede(client, plantaKey);
        await bloquearSerie(client, serie, true);
        const filas = asientos(r);
        if (await yaRegistrada(client, solicitud, 'DISTRIBUCION', serie, plantaKey, filas)) {
            const { rows: [previa] } = await client.query('SELECT rango_id::float8 AS id FROM fg_correlativo_movimiento WHERE clave = $1',
                [`CEN|${solicitud}|CORRELATIVO`]);
            return { ...resumenOperacion(r), id: previa?.id ?? null, repetida: true, atendidas: 0, activada: false };
        }
        return { ...resumenOperacion(r), repetida: false, ...await entregarASede(client, r, { plantaKey, solicitud, filas, usuario }) };
    });
};

/** Corrige una recepción mal registrada. Solo si todo lo recibido sigue en el central; el movimiento original se conserva. */
const anularRecepcion = async (solicitudRecepcion, datos, usuario) => {
    await exigirInstalado();
    const recepcion = exigirIdempotencia(solicitudRecepcion);
    const solicitud = exigirIdempotencia(datos.idempotencia);
    const motivo = exigirMotivo(datos.motivo);
    return enTransaccion(async (client) => {
        const leer = async () => (await client.query(
            "SELECT * FROM fg_almacen_central_movimiento WHERE solicitud = $1 AND tipo = 'RECEPCION' ORDER BY id", [recepcion])).rows;
        const [primera] = await leer();
        if (!primera) throw errorNegocio('CENTRAL_RECEPCION_NO_ENCONTRADA', 404);
        await bloquearSerie(client, primera.serie, true);
        const { rowCount } = await client.query('SELECT 1 FROM fg_almacen_central_movimiento WHERE anula_solicitud = $1', [recepcion]);
        if (rowCount) return { serie: primera.serie, repetida: true };
        for (const m of await leer()) {
            await insertarCentral(client, { solicitud, serie: m.serie, tipoClave: m.tipo_certificado_clave, recurso: m.recurso, tipo: 'ANULACION',
                cantidad: Number(m.entrada), desde: m.numero_desde, hasta: m.numero_hasta, anula: recepcion, documento: m.documento,
                observacion: motivo, usuario });
        }
        return { serie: primera.serie, repetida: false };
    });
};

/** Saldos del central y de las sedes del usuario por código DG. Cada unidad figura en un solo lugar. */
const resumen = async (plantas) => {
    await exigirInstalado();
    const [tipos, saldos, tramos, sedes, distribuido] = await Promise.all([
        db.query(`SELECT clave, codigo, nombre, activo AND ancho_correlativo IS NOT NULL AS recibe FROM fg_tipo_certificado
            WHERE codigo IS NOT NULL ORDER BY codigo`),
        db.query('SELECT serie, recurso, saldo::float8 AS saldo FROM fg_almacen_central_saldo'),
        db.query(`SELECT serie, numero_desde::float8 AS desde, numero_hasta::float8 AS hasta FROM fg_almacen_central_tramo ORDER BY serie, numero_desde`),
        db.query(`SELECT planta_key, serie, recurso, saldo::float8 AS saldo FROM fg_correlativo_saldo
            WHERE planta_key = ANY($1) AND serie <> '${kardex.MIXTO}'`, [plantas.map((p) => p.key)]),
        // Neto: lo devuelto ya no cuenta, y los números que una rectificación retiró de una sede vuelven a contarse corregidos.
        db.query(`SELECT serie, recurso, SUM(cantidad)::float8 AS saldo FROM (
                SELECT serie, recurso, salida - entrada AS cantidad FROM fg_almacen_central_movimiento WHERE tipo IN ('DISTRIBUCION', 'DEVOLUCION')
                UNION ALL
                SELECT m.serie, m.recurso, -m.salida FROM fg_correlativo_movimiento m WHERE m.tipo = 'RECTIFICACION' AND EXISTS (
                    SELECT 1 FROM fg_correlativo_movimiento o WHERE o.rango_id = m.rango_id AND o.tipo = 'RECEPCION' AND o.clave LIKE 'CEN|%')
            ) x GROUP BY serie, recurso`)
    ]);
    const cantidades = (filas) => Object.fromEntries(RECURSOS.map((recurso) => [recurso, filas.find((f) => f.recurso === recurso)?.saldo || 0]));
    return tipos.rows.map((t) => ({ t, central: cantidades(saldos.rows.filter((f) => f.serie === t.codigo)),
        distribuidos: cantidades(distribuido.rows.filter((f) => f.serie === t.codigo)) })).map(({ t, central, distribuidos }) => ({
        serie: t.codigo, tipoCertificado: t.clave, nombre: t.nombre, recibe: t.recibe, central, distribuidos,
        // Lo que ingresó y no se anuló está en el central o se distribuyó.
        ingresos: Object.fromEntries(RECURSOS.map((recurso) => [recurso, central[recurso] + distribuidos[recurso]])),
        tramos: tramos.rows.filter((f) => f.serie === t.codigo).map(({ desde, hasta }) => ({ desde, hasta, cantidad: hasta - desde + 1 })),
        sedes: plantas.map((p) => ({ plantaKey: p.key, sede: p.nombre,
            saldos: cantidades(sedes.rows.filter((f) => f.serie === t.codigo && f.planta_key === p.key)) }))
    })).filter((t) => t.recibe || RECURSOS.some((r) => t.central[r] || t.distribuidos[r]));
};

/** Lo que una sede puede recibir: saldos y números del central por código DG, sin las cantidades de otras sedes. */
const disponible = async () => (await resumen([])).filter((t) => t.recibe || RECURSOS.some((r) => t.central[r]))
    .map(({ sedes: _s, distribuidos: _d, ingresos: _i, ...fila }) => fila);

const fecha = (valor) => (/^\d{4}-\d{2}-\d{2}$/.test(String(valor || '')) ? valor : null);
const opcional = (valor) => String(valor || '').trim() || null;
const paginar = (filtros) => ({ limite: Math.min(5000, Math.max(1, Number.parseInt(filtros.limite, 10) || 50)),
    pagina: Math.max(1, Number.parseInt(filtros.pagina, 10) || 1) });
const COLUMNAS = `m.id::float8 AS id, m.solicitud, m.registrado_en AS "registradoEn", m.serie, t.nombre AS "tipoNombre",
               m.recurso, m.tipo, m.entrada::float8 AS entrada, m.salida::float8 AS salida, m.saldo_anterior::float8 AS "saldoAnterior",
               m.saldo_posterior::float8 AS "saldoPosterior", m.numero_desde::float8 AS "numeroDesde", m.numero_hasta::float8 AS "numeroHasta",
               p.nombre AS destino, m.anula_solicitud AS "anulaSolicitud", m.documento, m.observacion, m.usuario,
               EXISTS (SELECT 1 FROM fg_almacen_central_movimiento a WHERE a.anula_solicitud = m.solicitud AND a.recurso = m.recurso) AS anulado`;
const ORIGEN = `FROM fg_almacen_central_movimiento m
        JOIN fg_tipo_certificado t ON t.clave = m.tipo_certificado_clave
        LEFT JOIN fg_almacen_central_movimiento o ON o.solicitud = m.anula_solicitud AND o.recurso = m.recurso
        LEFT JOIN fg_planta p ON p.key = COALESCE(m.planta_destino, o.planta_destino)`;
const FILTROS = `WHERE ($1::text IS NULL OR m.serie = $1) AND ($2::text IS NULL OR m.recurso = $2) AND ($3::text IS NULL OR m.tipo = $3)
          AND ($4::date IS NULL OR m.registrado_en >= $4::date::timestamp AT TIME ZONE 'America/Lima')
          AND ($5::date IS NULL OR m.registrado_en < ($5::date + 1)::timestamp AT TIME ZONE 'America/Lima')`;
const valoresFiltro = (filtros) => [opcional(filtros.serie), opcional(filtros.recurso), opcional(filtros.movimiento),
    fecha(filtros.desde), fecha(filtros.hasta)];

const movimientos = async (filtros = {}) => {
    await exigirInstalado();
    const { limite, pagina } = paginar(filtros);
    const { rows } = await db.query(`SELECT COUNT(*) OVER ()::int AS total_filas, ${COLUMNAS} ${ORIGEN} ${FILTROS}
        ORDER BY m.id DESC LIMIT $6 OFFSET $7`, [...valoresFiltro(filtros), limite, (pagina - 1) * limite]);
    return { total: rows[0]?.total_filas || 0, pagina, limite, filas: rows.map(({ total_filas: _t, ...fila }) => fila) };
};

/**
 * Los mismos movimientos reunidos por operación: solo se juntan los que comparten `solicitud`, que la base asigna una vez por
 * recurso. Nunca se agrupa por fecha ni por cantidad. Un filtro que coincide con un recurso trae la operación completa.
 */
const operaciones = async (filtros = {}) => {
    await exigirInstalado();
    const { limite, pagina } = paginar(filtros);
    const { rows: grupos } = await db.query(`SELECT COUNT(*) OVER ()::int AS total, m.solicitud ${ORIGEN} ${FILTROS}
        GROUP BY m.solicitud ORDER BY MAX(m.id) DESC LIMIT $6 OFFSET $7`, [...valoresFiltro(filtros), limite, (pagina - 1) * limite]);
    const { rows } = await db.query(`SELECT ${COLUMNAS} ${ORIGEN} WHERE m.solicitud = ANY($1) ORDER BY m.id`, [grupos.map((g) => g.solicitud)]);
    return { total: grupos[0]?.total || 0, pagina, limite,
        filas: grupos.map(({ solicitud }) => ({ operacion: solicitud, movimientos: rows.filter((m) => m.solicitud === solicitud) })) };
};

module.exports = { PERMISOS, instalado, recibir, distribuir, anularRecepcion, resumen, disponible, movimientos, operaciones,
    _interno: { insertarCentral, entregarASede } };

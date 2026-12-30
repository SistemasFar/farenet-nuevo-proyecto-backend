const db = require('../../../config/database');
const authService = require('./faregas-auth.service');
const { obtenerPlantasAutorizadas } = require('./faregas-acceso-sedes.service');
const { redondear, esProductoFiscalChipValido } = require('./faregas-pagos.rules');
const paginacion = require('./faregas-paginacion.rules');
const { cargarContextoPermisosFaregas } = require('./faregas-autorizacion-permisos.service');

/**
 * Hojas para venta a talleres independientes (migración 023): GNV, GLP y Conformidad.
 *
 * Es un inventario comercial aparte de los correlativos de emisión: vender una hoja no consume ni reserva números DG internos.
 * - La sede queda habilitada solo si tiene un punto de venta activo. La base también lo exige.
 * - Cada hoja es una fila de fg_hoja. Vender bloquea esas filas, así dos ventas simultáneas no pueden llevarse el mismo número.
 * - El precio vive en cada ingreso. Una venta que cruza dos ingresos cobra cada hoja al precio de su ingreso.
 * - Al registrar la venta las hojas quedan reservadas; el comprobante emitido las pasa a vendidas y su anulación las deja por
 *   devolver. Solo una devolución confirmada las regresa al stock.
 */

const PERMISO_ADMINISTRAR = 'FAREGAS_HOJAS_ADMINISTRAR';
const TIPOS = Object.freeze(['GNV', 'GLP', 'CONFORMIDAD']);
const MAXIMO_HOJAS = 50000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const MENSAJES = Object.freeze({
    HOJAS_NO_INSTALADAS: 'Falta instalar la actualización de base de datos de la venta de hojas.',
    HOJAS_SEDE_NO_HABILITADA: 'La venta de hojas no está habilitada en esta sede.',
    HOJAS_TIPO_INVALIDO: 'Elige Hojas GNV, Hojas GLP u Hojas Conformidad.',
    HOJAS_RANGO_INVALIDO: 'Escribe un correlativo inicial y uno final válidos. El final no puede ser menor.',
    HOJAS_ANCHO_DISTINTO: 'Escribe el correlativo inicial y el final con la misma cantidad de dígitos.',
    HOJAS_RANGO_EXCESIVO: `Un rango admite hasta ${MAXIMO_HOJAS.toLocaleString('es-PE')} hojas.`,
    HOJAS_PRECIO_INVALIDO: 'Escribe un precio unitario mayor a cero, con dos decimales como máximo.',
    HOJAS_RANGO_REPETIDO: 'Ese rango ya fue ingresado o se cruza con otro del mismo tipo.',
    HOJAS_RANGO_NO_INGRESADO: 'El rango contiene hojas que no existen en el inventario.',
    HOJAS_RANGO_VENDIDO: 'El rango contiene hojas vendidas.',
    HOJAS_RANGO_RESERVADO: 'El rango contiene hojas reservadas por otra venta.',
    HOJAS_RANGO_NO_DISPONIBLE: 'El rango contiene hojas que no están disponibles.',
    HOJAS_STOCK_INSUFICIENTE: 'Stock insuficiente de hojas.',
    HOJAS_TALLER_REQUERIDO: 'Elige el taller vendedor.',
    HOJAS_TALLER_INVALIDO: 'El taller elegido no existe o está inactivo.',
    HOJAS_TALLER_REPETIDO: 'Ya existe un taller con ese RUC o ese nombre.',
    HOJAS_PUNTO_VENTA_INVALIDO: 'El punto de venta no existe, está inactivo o es de otra sede.',
    HOJAS_PUNTO_VENTA_REPETIDO: 'Ya existe un punto de venta con ese nombre en la sede.',
    HOJAS_PUNTO_VENTA_CON_STOCK: 'Esta sede tiene hojas en inventario. Conserva al menos un punto de venta activo.',
    HOJAS_PRODUCTO_INVALIDO: 'El producto del comprobante no está configurado o no es válido para vender hojas.',
    HOJAS_TOTAL_DISTINTO: 'El total cambió. Vuelve a validar la disponibilidad antes de confirmar.',
    HOJAS_INGRESO_NO_ENCONTRADO: 'El ingreso no existe o ya fue anulado.',
    HOJAS_INGRESO_CON_USO: 'Ese ingreso tiene hojas reservadas, vendidas o ajustadas. No se puede anular.',
    HOJAS_VENTA_NO_ENCONTRADA: 'La venta de hojas no existe.',
    HOJAS_VENTA_CON_COMPROBANTE: 'La venta ya tiene comprobante. Anúlalo desde el detalle de la venta.',
    HOJAS_VENTA_CON_COBRO: 'La venta tiene cobros. Registra primero su devolución en Caja.',
    HOJAS_VENTA_NO_CANCELABLE: 'Esta venta ya no se puede cancelar.',
    HOJAS_DEVOLUCION_NO_PENDIENTE: 'La venta no tiene hojas por devolver.',
    HOJAS_RESULTADO_INVALIDO: 'Indica si las hojas fueron devueltas o no.',
    HOJAS_DATOS_INVALIDOS: 'Revisa los datos escritos.',
    HOJAS_IDEMPOTENCIA: 'Recarga el formulario y vuelve a intentarlo.',
    HOJAS_IDEMPOTENCIA_CONFLICTO: 'La solicitud ya fue usada con otros datos. Actualiza la pantalla.',
    HOJAS_NO_AUTORIZADO: 'No tienes permiso para administrar las hojas para venta.',
    MOTIVO_REQUERIDO: 'Indica el motivo.',
    PLANTA_NO_AUTORIZADA: 'No tienes acceso a esta sede.'
});
const errorHojas = (codigo, statusCode = 409, detalles = null, mensaje = null) => Object.assign(new Error(codigo), {
    code: codigo, statusCode, mensaje: mensaje || MENSAJES[codigo], detalles });

/** Las reglas que solo la base puede garantizar vuelven como errores de negocio. */
const traducirError = (error) => {
    if (error?.constraint === 'excl_fg_hoja_ingreso' || error?.constraint === 'fg_hoja_pkey') return errorHojas('HOJAS_RANGO_REPETIDO');
    if (/^uk_fg_hoja_taller/.test(error?.constraint || '')) return errorHojas('HOJAS_TALLER_REPETIDO');
    if (error?.constraint === 'uk_fg_hoja_pv_nombre') return errorHojas('HOJAS_PUNTO_VENTA_REPETIDO');
    if (error?.code === 'P0001' && /^HOJAS_/.test(error.message)) return errorHojas(error.message);
    return error;
};
const enTransaccion = async (tarea) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const resultado = await tarea(client);
        await client.query('COMMIT');
        return resultado;
    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw traducirError(error);
    } finally {
        client.release();
    }
};

const texto = (valor) => String(valor ?? '').trim();
const formatear = (numero, ancho) => String(numero).padStart(Number(ancho), '0');
const instalado = async (queryable = db) => (await queryable.query("SELECT to_regclass('public.fg_hoja') IS NOT NULL AS listo")).rows?.[0]?.listo === true;
const exigirTipo = (valor) => {
    const tipo = texto(valor).toUpperCase();
    if (!TIPOS.includes(tipo)) throw errorHojas('HOJAS_TIPO_INVALIDO', 400);
    return tipo;
};
const exigirMotivo = (valor) => {
    const motivo = texto(valor);
    if (!motivo) throw errorHojas('MOTIVO_REQUERIDO', 400);
    return motivo.slice(0, 500);
};
const exigirIdempotencia = (valor) => {
    if (!UUID.test(texto(valor))) throw errorHojas('HOJAS_IDEMPOTENCIA', 400);
    return texto(valor).toLowerCase();
};
/** Conserva los ceros iniciales: el ancho sale de lo que se escribió. */
const leerRango = (desde, hasta) => {
    const [a, b] = [texto(desde), texto(hasta)];
    if (![a, b].every((v) => /^\d{1,15}$/.test(v)) || Number(a) < 1 || Number(b) < Number(a)) throw errorHojas('HOJAS_RANGO_INVALIDO', 400);
    if (a.length !== b.length) throw errorHojas('HOJAS_ANCHO_DISTINTO', 400);
    const rango = { desde: Number(a), hasta: Number(b), ancho: a.length, cantidad: Number(b) - Number(a) + 1 };
    if (rango.cantidad > MAXIMO_HOJAS) throw errorHojas('HOJAS_RANGO_EXCESIVO', 400);
    return rango;
};
const leerPrecio = (valor) => {
    const precio = Number(valor);
    if (!/^\d{1,7}(\.\d{1,2})?$/.test(texto(valor)) || !(precio > 0)) throw errorHojas('HOJAS_PRECIO_INVALIDO', 400);
    return precio;
};
const leerIdentificador = (valor, codigo) => {
    const id = Number(valor);
    if (!Number.isSafeInteger(id) || id <= 0) throw errorHojas(codigo, 400);
    return id;
};

const exigirAcceso = async (user, plantaKey, queryable = db) => {
    const planta = await authService.validarAccesoPlanta(user.username, user.perfil_id, plantaKey, queryable);
    if (!planta) throw errorHojas('PLANTA_NO_AUTORIZADA', 403);
    return planta;
};
const sedeHabilitada = async (queryable, plantaKey) => (await queryable.query(
    'SELECT EXISTS (SELECT 1 FROM fg_hoja_punto_venta WHERE planta_key = $1 AND activo) AS si', [plantaKey])).rows?.[0]?.si === true;
const exigirSede = async (user, plantaKey, queryable = db) => {
    if (!await instalado(queryable)) throw errorHojas('HOJAS_NO_INSTALADAS', 503);
    const planta = await exigirAcceso(user, plantaKey, queryable);
    if (!await sedeHabilitada(queryable, plantaKey)) throw errorHojas('HOJAS_SEDE_NO_HABILITADA', 403);
    return planta;
};
const puedeAdministrar = async (user) => (await cargarContextoPermisosFaregas(db, user.username)).permisos.has(PERMISO_ADMINISTRAR);

/** Bloqueo único por sede y tipo: el mismo que usa la base al calcular el saldo del Kardex. */
const bloquearInventario = (client, plantaKey, tipo) => client.query("SELECT pg_advisory_xact_lock(hashtext('fg_hoja|' || $1 || '|' || $2))", [plantaKey, tipo]);

const tramosDisponibles = (tipo = null) => `
    SELECT g.tipo, g.ingreso_id, min(g.numero) AS desde, max(g.numero) AS hasta, count(*)::int AS cantidad, i.ancho, i.precio_vigente::float8 AS precio
    FROM (SELECT h.tipo, h.ingreso_id, h.numero, h.numero - row_number() OVER (PARTITION BY h.tipo, h.ingreso_id ORDER BY h.numero) AS grupo
        FROM fg_hoja h WHERE h.planta_key = $1 AND h.estado = 'DISPONIBLE'${tipo ? ' AND h.tipo = $2' : ''}) g
    JOIN fg_hoja_ingreso i ON i.id = g.ingreso_id
    GROUP BY g.tipo, g.ingreso_id, g.grupo, i.ancho, i.precio_vigente ORDER BY g.tipo, desde`;
const mapTramo = (t) => ({ ingresoId: Number(t.ingreso_id), desde: formatear(t.desde, t.ancho), hasta: formatear(t.hasta, t.ancho), cantidad: t.cantidad, precio: t.precio });

const productoValido = (p) => Boolean(p.producto_facturacion_id) && esProductoFiscalChipValido({ activo: p.fiscal_activo, es_para_venta: p.es_para_venta, codigo_sku: p.codigo_sku,
    descripcion: p.descripcion, unidad: p.unidad, tipo_afectacion_igv: p.tipo_afectacion_igv, codigo_clasificacion_sunat: p.codigo_clasificacion_sunat });
const SQL_TIPOS = `SELECT t.clave, t.codigo_dg, t.nombre, t.leyenda, t.producto_facturacion_id, pf.codigo_sku, pf.descripcion, pf.unidad, pf.tipo_afectacion_igv,
        pf.codigo_clasificacion_sunat, pf.sujeto_detraccion, pf.detraccion_codigo, pf.detraccion_porcentaje, pf.activo AS fiscal_activo, pf.es_para_venta
    FROM fg_hoja_tipo t LEFT JOIN fg_producto_facturacion pf ON pf.id = t.producto_facturacion_id`;

const mapTaller = (t) => ({ id: Number(t.id), ruc: t.ruc, razonSocial: t.razon_social, nombreComercial: t.nombre_comercial, activo: t.activo });
const mapPuntoVenta = (v) => ({ id: Number(v.id), plantaKey: v.planta_key, sede: v.sede, nombre: v.nombre, telefono: v.telefono, correo: v.correo,
    predeterminado: v.predeterminado, activo: v.activo });

/** Lo que necesita el formulario de venta: si la sede vende hojas, qué hay disponible, talleres y puntos de venta. */
const catalogo = async (plantaKey, user) => {
    if (!await instalado()) return { instalado: false, habilitada: false, tipos: [], talleres: [], puntosVenta: [], sedesHabilitadas: [], puedeAdministrar: false };
    await exigirAcceso(user, plantaKey);
    const administra = await puedeAdministrar(user);
    const [tipos, tramos, talleres, puntos, sedes] = await Promise.all([
        db.query(`${SQL_TIPOS} ORDER BY t.orden`), db.query(tramosDisponibles(), [plantaKey]),
        db.query('SELECT * FROM fg_hoja_taller WHERE activo ORDER BY razon_social'),
        db.query('SELECT v.*, p.nombre AS sede FROM fg_hoja_punto_venta v JOIN fg_planta p ON p.key = v.planta_key WHERE v.planta_key = $1 AND v.activo ORDER BY v.predeterminado DESC, v.nombre', [plantaKey]),
        db.query('SELECT DISTINCT planta_key FROM fg_hoja_punto_venta WHERE activo ORDER BY 1')
    ]);
    const habilitada = puntos.rows.length > 0;
    return { instalado: true, habilitada, puedeAdministrar: administra, talleres: talleres.rows.map(mapTaller), puntosVenta: puntos.rows.map(mapPuntoVenta),
        sedesHabilitadas: sedes.rows.map((s) => String(s.planta_key)),
        tipos: !habilitada ? [] : tipos.rows.map((t) => {
            const rangos = tramos.rows.filter((r) => r.tipo === t.clave).map(mapTramo);
            return { clave: t.clave, codigoDg: t.codigo_dg, nombre: t.nombre, productoValido: productoValido(t), producto: t.codigo_sku ? `${t.codigo_sku} - ${t.descripcion}` : null,
                disponible: rangos.reduce((n, r) => n + r.cantidad, 0), rangos };
        }) };
};

/** Inventario de una sede por tipo. Los importes salen de cada ingreso. */
const inventario = async (plantaKey, user) => {
    const planta = await exigirSede(user, plantaKey);
    const [tipos, totales, tramos, ingresos] = await Promise.all([
        db.query(`${SQL_TIPOS} ORDER BY t.orden`),
        db.query(`SELECT h.tipo, count(*)::int AS ingresadas, count(*) FILTER (WHERE h.estado = 'DISPONIBLE')::int AS disponibles, count(*) FILTER (WHERE h.estado = 'RESERVADA')::int AS reservadas,
                count(*) FILTER (WHERE h.estado = 'VENDIDA')::int AS vendidas, count(*) FILTER (WHERE h.estado = 'PENDIENTE_DEVOLUCION')::int AS "porDevolver",
                count(*) FILTER (WHERE h.estado = 'RETIRADA')::int AS retiradas, COALESCE(sum(i.precio_vigente) FILTER (WHERE h.estado = 'DISPONIBLE'), 0)::float8 AS valor
            FROM fg_hoja h JOIN fg_hoja_ingreso i ON i.id = h.ingreso_id WHERE h.planta_key = $1 GROUP BY h.tipo`, [plantaKey]),
        db.query(tramosDisponibles(), [plantaKey]),
        db.query(`SELECT i.*, i.cantidad::int AS cantidad, u.disponibles, u.usadas FROM fg_hoja_ingreso i
            CROSS JOIN LATERAL (SELECT count(*) FILTER (WHERE h.estado = 'DISPONIBLE')::int AS disponibles, count(*) FILTER (WHERE h.estado <> 'DISPONIBLE')::int AS usadas
                FROM fg_hoja h WHERE h.ingreso_id = i.id) u
            WHERE i.planta_key = $1 ORDER BY i.id DESC LIMIT 300`, [plantaKey])
    ]);
    return { plantaKey, sede: planta.nombre, puedeAdministrar: await puedeAdministrar(user), tipos: tipos.rows.map((t) => {
        const cero = { ingresadas: 0, disponibles: 0, reservadas: 0, vendidas: 0, porDevolver: 0, retiradas: 0, valor: 0 };
        const { tipo: _tipo, ...cantidades } = totales.rows.find((x) => x.tipo === t.clave) || cero;
        const rangos = tramos.rows.filter((r) => r.tipo === t.clave).map(mapTramo);
        return { clave: t.clave, codigoDg: t.codigo_dg, nombre: t.nombre, productoValido: productoValido(t), ...cantidades, valor: redondear(cantidades.valor),
            precios: [...new Set(rangos.map((r) => r.precio))].sort((a, b) => a - b), rangos,
            ingresos: ingresos.rows.filter((i) => i.tipo === t.clave).map((i) => ({ id: Number(i.id), desde: formatear(i.numero_desde, i.ancho), hasta: formatear(i.numero_hasta, i.ancho), cantidad: i.cantidad,
                precioIngreso: Number(i.precio_ingreso), precio: Number(i.precio_vigente), valor: redondear(Number(i.precio_ingreso) * i.cantidad), observacion: i.observacion, estado: i.estado,
                disponibles: i.disponibles, anulable: i.estado === 'ACTIVO' && i.usadas === 0, usuario: i.usuario, registradoEn: i.registrado_en })) };
    }) };
};

/** Kardex de una sede: un movimiento por operación, con saldo disponible calculado por la base. */
const movimientos = async (plantaKey, filtros, user) => {
    await exigirSede(user, plantaKey);
    const { page, limit, offset } = paginacion.normalizarPaginacion(filtros);
    const valores = [plantaKey];
    const condiciones = ['m.planta_key = $1'];
    const agregar = (sql, valor) => { valores.push(valor); condiciones.push(sql.replaceAll('?', `$${valores.length}`)); };
    if (filtros.tipo) agregar('m.tipo = ?', exigirTipo(filtros.tipo));
    if (filtros.movimiento) agregar('m.movimiento = ?', texto(filtros.movimiento));
    if (/^\d{1,15}$/.test(texto(filtros.numero))) agregar('? BETWEEN m.numero_desde AND m.numero_hasta', Number(filtros.numero));
    if (/^\d{4}-\d{2}-\d{2}$/.test(texto(filtros.desde))) agregar("m.registrado_en >= ?::date::timestamp AT TIME ZONE 'America/Lima'", filtros.desde);
    if (/^\d{4}-\d{2}-\d{2}$/.test(texto(filtros.hasta))) agregar("m.registrado_en < (?::date + 1)::timestamp AT TIME ZONE 'America/Lima'", filtros.hasta);
    const donde = condiciones.join(' AND ');
    const { rows: [{ total }] } = await db.query(`SELECT count(*)::int AS total FROM fg_hoja_movimiento m WHERE ${donde}`, valores);
    const { rows } = await db.query(`SELECT m.*, m.cantidad::int AS cantidad, t.nombre AS tipo_nombre, v.operacion_id, v.taller_nombre,
            (SELECT f.nro_comprobante FROM fg_facturacion f WHERE f.operacion_id = v.operacion_id AND f.certificado_id IS NULL ORDER BY f.id DESC LIMIT 1) AS comprobante,
            COALESCE(NULLIF(btrim(concat_ws(' ', up.nombres, up.apellidos)), ''), m.usuario) AS operador
        FROM fg_hoja_movimiento m JOIN fg_hoja_tipo t ON t.clave = m.tipo LEFT JOIN fg_hoja_venta v ON v.id = m.venta_id
        LEFT JOIN fg_usuario_perfil up ON lower(up.usuario_username) = lower(m.usuario)
        WHERE ${donde} ORDER BY m.id DESC LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`, [...valores, limit, offset]);
    return paginacion.respuestaPaginada(rows.map((m) => ({ id: Number(m.id), tipo: m.tipo, tipoNombre: m.tipo_nombre, movimiento: m.movimiento, desde: formatear(m.numero_desde, m.ancho),
        hasta: formatear(m.numero_hasta, m.ancho), cantidad: m.cantidad, efecto: Number(m.efecto), saldo: Number(m.saldo_disponible), precio: m.precio_unitario == null ? null : Number(m.precio_unitario),
        operacionId: m.operacion_id == null ? null : Number(m.operacion_id), taller: m.taller_nombre, comprobante: m.comprobante, motivo: m.motivo, usuario: m.usuario, operador: m.operador,
        registradoEn: m.registrado_en })), total, page, limit);
};

const anotar = (client, m) => client.query(`INSERT INTO fg_hoja_movimiento (planta_key, tipo, movimiento, numero_desde, numero_hasta, ancho, precio_unitario, ingreso_id, venta_id, motivo, idempotencia, usuario)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [m.plantaKey, m.tipo, m.movimiento, m.desde, m.hasta, m.ancho, m.precio ?? null, m.ingresoId ?? null, m.ventaId ?? null, m.motivo ?? null, m.idempotencia ?? null, m.usuario]);
const exigirAdministrador = async (user) => { if (!await puedeAdministrar(user)) throw errorHojas('HOJAS_NO_AUTORIZADO', 403); };

const ingresar = async (datos, user) => {
    const tipo = exigirTipo(datos.tipo);
    const rango = leerRango(datos.desde, datos.hasta);
    const precio = leerPrecio(datos.precio);
    const idempotencia = exigirIdempotencia(datos.idempotencia);
    const observacion = texto(datos.observacion).slice(0, 500) || null;
    const plantaKey = texto(datos.plantaKey);
    const resultado = (i, repetido) => ({ id: Number(i.id), tipo, plantaKey, desde: formatear(rango.desde, rango.ancho), hasta: formatear(rango.hasta, rango.ancho), cantidad: rango.cantidad, precio,
        valor: redondear(precio * rango.cantidad), registradoEn: i.registrado_en, repetido });
    return enTransaccion(async (client) => {
        await exigirSede(user, plantaKey, client);
        await bloquearInventario(client, plantaKey, tipo);
        const { rows: [previo] } = await client.query('SELECT * FROM fg_hoja_ingreso WHERE idempotencia = $1', [idempotencia]);
        if (previo) {
            const igual = previo.planta_key === plantaKey && previo.tipo === tipo && Number(previo.numero_desde) === rango.desde && Number(previo.numero_hasta) === rango.hasta
                && Number(previo.precio_ingreso) === precio && previo.usuario === user.username;
            if (!igual) throw errorHojas('HOJAS_IDEMPOTENCIA_CONFLICTO');
            return resultado(previo, true);
        }
        const { rows: [ingreso] } = await client.query(`INSERT INTO fg_hoja_ingreso (idempotencia, planta_key, tipo, numero_desde, numero_hasta, ancho, precio_ingreso, precio_vigente, observacion, usuario)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$7,$8,$9) RETURNING id, registrado_en`, [idempotencia, plantaKey, tipo, rango.desde, rango.hasta, rango.ancho, precio, observacion, user.username]);
        await client.query('INSERT INTO fg_hoja (tipo, numero, ingreso_id, planta_key) SELECT $1, n, $2, $3 FROM generate_series($4::bigint, $5::bigint) n',
            [tipo, ingreso.id, plantaKey, rango.desde, rango.hasta]);
        await anotar(client, { plantaKey, tipo, movimiento: 'INGRESO', ...rango, precio, ingresoId: ingreso.id, motivo: observacion, usuario: user.username });
        return resultado(ingreso, false);
    });
};

const bloquearIngreso = async (client, id, user) => {
    const { rows: [previo] } = await client.query("SELECT planta_key, tipo FROM fg_hoja_ingreso WHERE id = $1 AND estado = 'ACTIVO'", [leerIdentificador(id, 'HOJAS_INGRESO_NO_ENCONTRADO')]);
    if (!previo) throw errorHojas('HOJAS_INGRESO_NO_ENCONTRADO', 404);
    await exigirSede(user, previo.planta_key, client);
    await bloquearInventario(client, previo.planta_key, previo.tipo);
    const { rows: [ingreso] } = await client.query("SELECT * FROM fg_hoja_ingreso WHERE id = $1 AND estado = 'ACTIVO' FOR UPDATE", [id]);
    if (!ingreso) throw errorHojas('HOJAS_INGRESO_NO_ENCONTRADO', 404);
    return { ...ingreso, base: { plantaKey: ingreso.planta_key, tipo: ingreso.tipo, desde: ingreso.numero_desde, hasta: ingreso.numero_hasta, ancho: ingreso.ancho, ingresoId: ingreso.id, usuario: user.username } };
};

/** Vale para lo que falte vender de ese ingreso. Las ventas hechas conservan su precio. */
const cambiarPrecio = async (id, datos, user) => {
    await exigirAdministrador(user);
    const precio = leerPrecio(datos.precio);
    const motivo = exigirMotivo(datos.motivo);
    return enTransaccion(async (client) => {
        const ingreso = await bloquearIngreso(client, id, user);
        const anterior = Number(ingreso.precio_vigente);
        if (anterior === precio) return { id: Number(id), anterior, precio, repetido: true };
        await client.query('UPDATE fg_hoja_ingreso SET precio_vigente = $2 WHERE id = $1', [id, precio]);
        await anotar(client, { ...ingreso.base, movimiento: 'CAMBIO_PRECIO', precio, motivo: `Antes S/ ${anterior.toFixed(2)}. ${motivo}`.slice(0, 500) });
        return { id: Number(id), tipo: ingreso.tipo, plantaKey: ingreso.planta_key, anterior, precio, repetido: false };
    });
};

const anularIngreso = async (id, datos, user) => {
    await exigirAdministrador(user);
    const motivo = exigirMotivo(datos.motivo);
    return enTransaccion(async (client) => {
        const ingreso = await bloquearIngreso(client, id, user);
        const { rowCount } = await client.query("DELETE FROM fg_hoja WHERE ingreso_id = $1 AND estado = 'DISPONIBLE'", [id]);
        if (rowCount !== Number(ingreso.cantidad)) throw errorHojas('HOJAS_INGRESO_CON_USO');
        await client.query("UPDATE fg_hoja_ingreso SET estado = 'ANULADO' WHERE id = $1", [id]);
        await anotar(client, { ...ingreso.base, movimiento: 'ANULACION_INGRESO', motivo });
        return { id: Number(id), tipo: ingreso.tipo, plantaKey: ingreso.planta_key, cantidad: rowCount };
    });
};

const NO_DISPONIBLE = { VENDIDA: 'HOJAS_RANGO_VENDIDO', RESERVADA: 'HOJAS_RANGO_RESERVADO' };
/** Hojas del rango, ya bloqueadas si se pide. Exige que existan todas, en esta sede y disponibles. */
const leerHojas = async (queryable, plantaKey, tipo, { desde, hasta, cantidad }, bloquear = false) => {
    const { rows } = await queryable.query(`SELECT h.numero::float8 AS numero, h.estado, h.planta_key, h.ingreso_id::float8 AS ingreso_id FROM fg_hoja h
        WHERE h.tipo = $1 AND h.numero BETWEEN $2 AND $3 ORDER BY h.numero ${bloquear ? 'FOR UPDATE' : ''}`, [tipo, desde, hasta]);
    const propias = rows.filter((h) => h.planta_key === plantaKey);
    const ocupada = propias.find((h) => h.estado !== 'DISPONIBLE');
    if (ocupada) throw errorHojas(NO_DISPONIBLE[ocupada.estado] || 'HOJAS_RANGO_NO_DISPONIBLE', 409, { numero: ocupada.numero, estado: ocupada.estado });
    if (propias.length !== cantidad) {
        const { rows: [{ disponibles }] } = await queryable.query("SELECT count(*)::int AS disponibles FROM fg_hoja WHERE planta_key = $1 AND tipo = $2 AND estado = 'DISPONIBLE'", [plantaKey, tipo]);
        const presentes = new Set(propias.map((h) => h.numero));
        let falta = desde;
        while (presentes.has(falta)) falta += 1;
        if (disponibles < cantidad) {
            throw errorHojas('HOJAS_STOCK_INSUFICIENTE', 409, { disponibles, solicitadas: cantidad, numero: falta }, `Stock insuficiente de hojas ${tipo === 'CONFORMIDAD' ? 'de Conformidad' : tipo}.`);
        }
        throw errorHojas('HOJAS_RANGO_NO_INGRESADO', 409, { numero: falta });
    }
    return propias;
};

/** Una línea por tramo de igual precio. El importe es precio por cantidad e incluye IGV. */
const construirLineas = async (queryable, hojas) => {
    const { rows } = await queryable.query('SELECT id::float8 AS id, precio_vigente::float8 AS precio, ancho FROM fg_hoja_ingreso WHERE id = ANY($1::bigint[]) FOR SHARE', [[...new Set(hojas.map((h) => h.ingreso_id))]]);
    const ingresos = new Map(rows.map((i) => [i.id, i]));
    const lineas = [];
    for (const h of hojas) {
        const { precio } = ingresos.get(h.ingreso_id);
        const ultima = lineas.at(-1);
        if (ultima && ultima.precio === precio) ultima.hasta = h.numero;
        else lineas.push({ desde: h.numero, hasta: h.numero, precio });
    }
    return { ancho: Math.max(...rows.map((i) => i.ancho)), lineas: lineas.map((l) => ({ ...l, cantidad: l.hasta - l.desde + 1, importe: redondear(l.precio * (l.hasta - l.desde + 1)) })) };
};
const obtenerProducto = async (queryable, tipo) => {
    const { rows: [producto] } = await queryable.query(`${SQL_TIPOS} WHERE t.clave = $1`, [tipo]);
    if (!producto || !productoValido(producto)) throw errorHojas('HOJAS_PRODUCTO_INVALIDO');
    return producto;
};
const describirLineas = (lineas, ancho) => lineas.map((l) => ({ ...l, desde: formatear(l.desde, ancho), hasta: formatear(l.hasta, ancho) }));

/** Botón «Validar disponibilidad». No reserva: la venta vuelve a comprobar todo con las hojas bloqueadas. */
const validarDisponibilidad = async (datos, user) => {
    const plantaKey = texto(user.planta_key);
    const tipo = exigirTipo(datos.tipo);
    const rango = leerRango(datos.desde, datos.hasta);
    await exigirSede(user, plantaKey);
    const producto = await obtenerProducto(db, tipo);
    const { lineas, ancho } = await construirLineas(db, await leerHojas(db, plantaKey, tipo, rango));
    return { tipo, nombre: producto.nombre, desde: formatear(rango.desde, ancho), hasta: formatear(rango.hasta, ancho), cantidad: rango.cantidad, lineas: describirLineas(lineas, ancho),
        precio: lineas.length === 1 ? lineas[0].precio : null, total: redondear(lineas.reduce((s, l) => s + l.importe, 0)),
        spotSujeto: producto.sujeto_detraccion ?? null, spotCodigo: producto.detraccion_codigo || null, spotPorcentaje: producto.detraccion_porcentaje == null ? null : Number(producto.detraccion_porcentaje),
        mensaje: `Rango ${formatear(rango.desde, ancho)}–${formatear(rango.hasta, ancho)} disponible` };
};

/** Primer paso de la venta, dentro de su transacción: bloquea las hojas y arma los renglones. */
const prepararVentaEnTransaccion = async (client, { hojas, plantaKey }) => {
    const tipo = exigirTipo(hojas?.tipo);
    const rango = leerRango(hojas.desde, hojas.hasta);
    if (!await instalado(client)) throw errorHojas('HOJAS_NO_INSTALADAS', 503);
    if (!await sedeHabilitada(client, plantaKey)) throw errorHojas('HOJAS_SEDE_NO_HABILITADA', 403);
    if (!hojas.tallerId) throw errorHojas('HOJAS_TALLER_REQUERIDO', 400);
    await bloquearInventario(client, plantaKey, tipo);
    const { rows: [taller] } = await client.query('SELECT * FROM fg_hoja_taller WHERE id = $1 AND activo FOR SHARE', [leerIdentificador(hojas.tallerId, 'HOJAS_TALLER_INVALIDO')]);
    if (!taller) throw errorHojas('HOJAS_TALLER_INVALIDO');
    const { rows: [punto] } = await client.query(`SELECT * FROM fg_hoja_punto_venta WHERE planta_key = $1 AND activo AND ($2::bigint IS NULL OR id = $2)
        ORDER BY predeterminado DESC, id LIMIT 1 FOR SHARE`, [plantaKey, hojas.puntoVentaId ? leerIdentificador(hojas.puntoVentaId, 'HOJAS_PUNTO_VENTA_INVALIDO') : null]);
    if (!punto) throw errorHojas('HOJAS_PUNTO_VENTA_INVALIDO');
    const producto = await obtenerProducto(client, tipo);
    const { lineas, ancho } = await construirLineas(client, await leerHojas(client, plantaKey, tipo, rango, true));
    const total = redondear(lineas.reduce((s, l) => s + l.importe, 0));
    if (Math.abs(total - Number(hojas.total)) > 0.004 || !Number.isFinite(Number(hojas.total))) throw errorHojas('HOJAS_TOTAL_DISTINTO', 409, { total });
    const detalles = lineas.map((l) => {
        const base = redondear(l.importe / 1.18);
        return { productoFacturacionId: Number(producto.producto_facturacion_id), codigoSku: producto.codigo_sku, descripcion: producto.descripcion, unidad: producto.unidad,
            afectacionIgv: producto.tipo_afectacion_igv, codigoSunat: producto.codigo_clasificacion_sunat, cantidad: l.cantidad, precioUnitario: l.precio, valorUnitario: redondear(l.precio / 1.18),
            baseImponible: base, igv: redondear(l.importe - base), importeTotal: l.importe,
            productoSpot: { sujeto_detraccion: producto.sujeto_detraccion ?? null, detraccion_codigo: producto.detraccion_codigo || null,
                detraccion_porcentaje: producto.detraccion_porcentaje == null ? null : Number(producto.detraccion_porcentaje) } };
    });
    return { tipo, plantaKey, rango: { ...rango, ancho }, lineas, detalles, total, taller, punto };
};

/** Segundo paso: con la operación creada, deja las hojas reservadas para ella. */
const registrarVenta = async (client, venta, { operacionId, detalleIds, usuario }) => {
    const { tipo, plantaKey, rango, taller, punto } = venta;
    const { rows: [{ id }] } = await client.query(`INSERT INTO fg_hoja_venta (operacion_id, planta_key, tipo, numero_desde, numero_hasta, ancho, importe_total, taller_id, taller_ruc, taller_nombre,
            punto_venta_id, punto_venta_nombre, punto_venta_telefono, punto_venta_correo, usuario) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
    [operacionId, plantaKey, tipo, rango.desde, rango.hasta, rango.ancho, venta.total, taller.id, taller.ruc, taller.razon_social, punto.id, punto.nombre, punto.telefono, punto.correo, usuario]);
    for (const [i, l] of venta.lineas.entries()) {
        await client.query('INSERT INTO fg_hoja_venta_linea (operacion_detalle_id, venta_id, numero_desde, numero_hasta, precio_unitario) VALUES ($1,$2,$3,$4,$5)', [detalleIds[i], id, l.desde, l.hasta, l.precio]);
    }
    const { rowCount } = await client.query(`UPDATE fg_hoja SET estado = 'RESERVADA', venta_id = $1 WHERE tipo = $2 AND numero BETWEEN $3 AND $4 AND estado = 'DISPONIBLE' AND planta_key = $5`,
        [id, tipo, rango.desde, rango.hasta, plantaKey]);
    if (rowCount !== rango.cantidad) throw errorHojas('HOJAS_RANGO_NO_DISPONIBLE');
    await anotar(client, { plantaKey, tipo, movimiento: 'RESERVA', ...rango, ventaId: id, precio: venta.lineas.length === 1 ? venta.lineas[0].precio : null, motivo: `Operación comercial #${operacionId}`, usuario });
    return { ventaId: Number(id), tipo, desde: formatear(rango.desde, rango.ancho), hasta: formatear(rango.hasta, rango.ancho), cantidad: rango.cantidad, taller: taller.razon_social, puntoVenta: punto.nombre };
};

const bloquearVenta = async (client, operacionId, user) => {
    const id = leerIdentificador(operacionId, 'HOJAS_VENTA_NO_ENCONTRADA');
    const { rows: [operacion] } = await client.query('SELECT o.id, o.estado, o.planta_key FROM fg_operacion_comercial o WHERE o.id = $1 AND EXISTS (SELECT 1 FROM fg_hoja_venta v WHERE v.operacion_id = o.id) FOR UPDATE', [id]);
    if (!operacion) throw errorHojas('HOJAS_VENTA_NO_ENCONTRADA', 404);
    await exigirAcceso(user, operacion.planta_key, client);
    const { rows: [venta] } = await client.query('SELECT * FROM fg_hoja_venta WHERE operacion_id = $1 FOR UPDATE', [id]);
    return { operacion, venta };
};

/** Cancela una venta que nunca llegó a emitirse y devuelve sus hojas al stock. */
const cancelarVenta = async (operacionId, datos, user) => {
    const motivo = exigirMotivo(datos.motivo);
    return enTransaccion(async (client) => {
        const { operacion, venta } = await bloquearVenta(client, operacionId, user);
        if (operacion.estado === 'ANULADO' && venta.estado === 'LIBERADA') return { operacionId: Number(operacionId), repetido: true };
        if (venta.estado !== 'RESERVADA' || operacion.estado === 'ANULADO') throw errorHojas(venta.estado === 'VENDIDA' ? 'HOJAS_VENTA_CON_COMPROBANTE' : 'HOJAS_VENTA_NO_CANCELABLE');
        // Con un intento de emisión hecho, NubeFact podría tener el documento: se resuelve primero desde el comprobante.
        const { rows: facturas } = await client.query('SELECT id, estado, intentos, numero FROM fg_facturacion WHERE operacion_id = $1 FOR UPDATE', [operacionId]);
        if (facturas.some((f) => f.estado !== 'BORRADOR' || Number(f.intentos || 0) > 0 || f.numero !== null)) throw errorHojas('HOJAS_VENTA_CON_COMPROBANTE');
        const { rows: ordenes } = await client.query('SELECT id FROM fg_orden_pago WHERE operacion_id = $1 FOR UPDATE', [operacionId]);
        const { rows: [{ neto }] } = await client.query(`SELECT COALESCE(sum(p.importe::numeric), 0) - COALESCE(sum(d.devuelto), 0) AS neto FROM fg_pago p
            LEFT JOIN LATERAL (SELECT sum(x.importe) AS devuelto FROM fg_pago_devolucion_detalle x WHERE x.pago_id = p.id) d ON true
            WHERE p.orden_pago_id = ANY($1::bigint[]) AND p.estado = 'CAN'`, [ordenes.map((o) => o.id)]);
        if (Number(neto) > 0.009) throw errorHojas('HOJAS_VENTA_CON_COBRO', 409, { importe: Number(neto), ordenPagoId: ordenes.map((o) => Number(o.id))[0] });
        const { rows: [{ ok }] } = await client.query("SELECT fg_hoja_cambiar_venta($1, ARRAY['RESERVADA'], 'LIBERADA', 'LIBERACION', $2, $3) AS ok", [operacionId, user.username, motivo]);
        if (!ok) throw errorHojas('HOJAS_VENTA_NO_CANCELABLE');
        await client.query("UPDATE fg_facturacion SET estado = 'ANULADO', usuario_modificacion = $2, fecha_modificacion = CURRENT_TIMESTAMP WHERE operacion_id = $1", [operacionId, user.username]);
        await client.query("UPDATE fg_orden_pago SET estado = 'ANULADO' WHERE operacion_id = $1", [operacionId]);
        await client.query("UPDATE fg_operacion_comercial SET estado = 'ANULADO' WHERE id = $1", [operacionId]);
        return { operacionId: Number(operacionId), tipo: venta.tipo, plantaKey: venta.planta_key, cantidad: Number(venta.cantidad), repetido: false };
    });
};

/** Qué pasó con las hojas de una venta anulada. Solo lo devuelto y confirmado vuelve al stock. */
const resolverDevolucion = async (operacionId, datos, user) => {
    await exigirAdministrador(user);
    const motivo = exigirMotivo(datos.motivo);
    if (!['DEVUELTAS', 'NO_DEVUELTAS'].includes(datos.resultado)) throw errorHojas('HOJAS_RESULTADO_INVALIDO', 400);
    const devueltas = datos.resultado === 'DEVUELTAS';
    return enTransaccion(async (client) => {
        const { venta } = await bloquearVenta(client, operacionId, user);
        if (venta.estado !== 'PENDIENTE_DEVOLUCION') throw errorHojas('HOJAS_DEVOLUCION_NO_PENDIENTE');
        const base = { plantaKey: venta.planta_key, tipo: venta.tipo, desde: venta.numero_desde, hasta: venta.numero_hasta, ancho: venta.ancho, ventaId: venta.id, motivo, usuario: user.username };
        await client.query(`UPDATE fg_hoja SET estado = $2, venta_id = CASE WHEN $3 THEN NULL ELSE venta_id END WHERE venta_id = $1 AND estado = 'PENDIENTE_DEVOLUCION'`,
            [venta.id, devueltas ? 'DISPONIBLE' : 'RETIRADA', devueltas]);
        await client.query("UPDATE fg_hoja_venta SET estado = 'DEVUELTA' WHERE id = $1", [venta.id]);
        await anotar(client, { ...base, movimiento: devueltas ? 'DEVOLUCION' : 'NO_DEVUELTA' });
        return { operacionId: Number(operacionId), tipo: venta.tipo, plantaKey: venta.planta_key, cantidad: Number(venta.cantidad), devueltas };
    });
};

/** Retira hojas disponibles por pérdida o deterioro. */
const ajustar = async (datos, user) => {
    await exigirAdministrador(user);
    const tipo = exigirTipo(datos.tipo);
    const rango = leerRango(datos.desde, datos.hasta);
    const motivo = exigirMotivo(datos.motivo);
    const idempotencia = exigirIdempotencia(datos.idempotencia);
    const plantaKey = texto(datos.plantaKey);
    return enTransaccion(async (client) => {
        await exigirSede(user, plantaKey, client);
        await bloquearInventario(client, plantaKey, tipo);
        const { rows: [previo] } = await client.query('SELECT tipo, numero_desde, numero_hasta FROM fg_hoja_movimiento WHERE idempotencia = $1', [idempotencia]);
        if (previo) {
            if (previo.tipo !== tipo || Number(previo.numero_desde) !== rango.desde || Number(previo.numero_hasta) !== rango.hasta) throw errorHojas('HOJAS_IDEMPOTENCIA_CONFLICTO');
            return { tipo, plantaKey, cantidad: rango.cantidad, repetido: true };
        }
        await leerHojas(client, plantaKey, tipo, rango, true);
        await client.query("UPDATE fg_hoja SET estado = 'RETIRADA' WHERE tipo = $1 AND numero BETWEEN $2 AND $3", [tipo, rango.desde, rango.hasta]);
        await anotar(client, { plantaKey, tipo, movimiento: 'AJUSTE', ...rango, motivo, idempotencia, usuario: user.username });
        return { tipo, plantaKey, cantidad: rango.cantidad, repetido: false };
    });
};

// --- Configuración: talleres, puntos de venta y producto del comprobante ---
const configuracion = async (user) => {
    await exigirAdministrador(user);
    if (!await instalado()) throw errorHojas('HOJAS_NO_INSTALADAS', 503);
    const plantas = await obtenerPlantasAutorizadas(db, { username: user.username, perfilId: user.perfil_id });
    const [talleres, puntos, tipos, productos] = await Promise.all([
        db.query('SELECT * FROM fg_hoja_taller ORDER BY activo DESC, razon_social'),
        db.query('SELECT v.*, p.nombre AS sede FROM fg_hoja_punto_venta v JOIN fg_planta p ON p.key = v.planta_key ORDER BY p.nombre, v.predeterminado DESC, v.nombre'),
        db.query(`${SQL_TIPOS} ORDER BY t.orden`),
        db.query(`SELECT id, codigo_sku, descripcion FROM fg_producto_facturacion WHERE activo AND es_para_venta AND NOT requiere_chip AND upper(btrim(unidad)) = 'NIU' AND btrim(tipo_afectacion_igv) = '10' ORDER BY codigo_sku`)
    ]);
    return { talleres: talleres.rows.map(mapTaller), puntosVenta: puntos.rows.map(mapPuntoVenta), sedes: plantas.map((p) => ({ key: String(p.key), nombre: p.nombre })),
        tipos: tipos.rows.map((t) => ({ clave: t.clave, codigoDg: t.codigo_dg, nombre: t.nombre, productoFacturacionId: t.producto_facturacion_id == null ? null : Number(t.producto_facturacion_id), productoValido: productoValido(t) })),
        productos: productos.rows.map((p) => ({ id: Number(p.id), codigo: p.codigo_sku, descripcion: p.descripcion })) };
};

const guardarTaller = async (id, datos, user) => {
    await exigirAdministrador(user);
    const ruc = texto(datos.ruc) || null;
    const razonSocial = texto(datos.razonSocial).replace(/\s+/g, ' ');
    const comercial = texto(datos.nombreComercial) || null;
    if (!razonSocial || razonSocial.length > 250 || (comercial?.length || 0) > 250 || (ruc && !/^\d{11}$/.test(ruc))) throw errorHojas('HOJAS_DATOS_INVALIDOS', 400, null, 'Escribe la razón social. El RUC, si lo pones, lleva 11 dígitos.');
    const valores = [ruc, razonSocial, comercial, datos.activo !== false, user.username];
    return enTransaccion(async (client) => {
        const { rows: [fila] } = id
            ? await client.query('UPDATE fg_hoja_taller SET ruc = $1, razon_social = $2, nombre_comercial = $3, activo = $4, usuario = $5, modificado_en = clock_timestamp() WHERE id = $6 RETURNING *', [...valores, leerIdentificador(id, 'HOJAS_TALLER_INVALIDO')])
            : await client.query('INSERT INTO fg_hoja_taller (ruc, razon_social, nombre_comercial, activo, usuario) VALUES ($1,$2,$3,$4,$5) RETURNING *', valores);
        if (!fila) throw errorHojas('HOJAS_TALLER_INVALIDO', 404);
        return mapTaller(fila);
    });
};

/** Agregar un punto de venta activo en una sede la habilita para ingresar y vender hojas. */
const guardarPuntoVenta = async (id, datos, user) => {
    await exigirAdministrador(user);
    const nombre = texto(datos.nombre).replace(/\s+/g, ' ');
    const telefono = texto(datos.telefono) || null;
    const correo = texto(datos.correo) || null;
    const activo = datos.activo !== false;
    if (!nombre || nombre.length > 120 || (telefono?.length || 0) > 50 || (correo && (correo.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)))) {
        throw errorHojas('HOJAS_DATOS_INVALIDOS', 400, null, 'Escribe el nombre del punto de venta y revisa el correo.');
    }
    return enTransaccion(async (client) => {
        const { rows: [previo] } = id ? await client.query('SELECT * FROM fg_hoja_punto_venta WHERE id = $1 FOR UPDATE', [leerIdentificador(id, 'HOJAS_PUNTO_VENTA_INVALIDO')]) : { rows: [] };
        if (id && !previo) throw errorHojas('HOJAS_PUNTO_VENTA_INVALIDO', 404);
        const plantaKey = previo?.planta_key || texto(datos.plantaKey);
        await exigirAcceso(user, plantaKey, client);
        const predeterminado = activo && datos.predeterminado === true;
        if (predeterminado) await client.query('UPDATE fg_hoja_punto_venta SET predeterminado = false WHERE planta_key = $1 AND id IS DISTINCT FROM $2', [plantaKey, previo?.id ?? null]);
        const { rows: [fila] } = previo
            ? await client.query('UPDATE fg_hoja_punto_venta SET nombre = $1, telefono = $2, correo = $3, activo = $4, predeterminado = $5, usuario = $6, modificado_en = clock_timestamp() WHERE id = $7 RETURNING *',
                [nombre, telefono, correo, activo, predeterminado, user.username, previo.id])
            : await client.query('INSERT INTO fg_hoja_punto_venta (nombre, telefono, correo, activo, predeterminado, usuario, planta_key) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
                [nombre, telefono, correo, activo, predeterminado, user.username, plantaKey]);
        if (!activo && !await sedeHabilitada(client, plantaKey)) {
            const { rowCount } = await client.query("SELECT 1 FROM fg_hoja WHERE planta_key = $1 AND estado IN ('DISPONIBLE', 'RESERVADA', 'PENDIENTE_DEVOLUCION') LIMIT 1", [plantaKey]);
            if (rowCount) throw errorHojas('HOJAS_PUNTO_VENTA_CON_STOCK');
        }
        return mapPuntoVenta(fila);
    });
};

const guardarProducto = async (clave, datos, user) => {
    await exigirAdministrador(user);
    const tipo = exigirTipo(clave);
    return enTransaccion(async (client) => {
        await client.query('UPDATE fg_hoja_tipo SET producto_facturacion_id = (SELECT id FROM fg_producto_facturacion WHERE id = $2 AND NOT requiere_chip), usuario = $3, modificado_en = clock_timestamp() WHERE clave = $1',
            [tipo, leerIdentificador(datos.productoFacturacionId, 'HOJAS_PRODUCTO_INVALIDO'), user.username]);
        const p = await obtenerProducto(client, tipo);
        return { clave: tipo, productoFacturacionId: Number(p.producto_facturacion_id), producto: `${p.codigo_sku} - ${p.descripcion}` };
    });
};

/** Datos de hojas de una operación, para listados, detalle y representación impresa. NULL si la venta no es de hojas. */
const ventaDeOperacion = async (operacionId, queryable = db) => {
    if (!operacionId || !await instalado(queryable)) return null;
    const { rows: [v] } = await queryable.query(`SELECT v.*, v.cantidad::int AS cantidad, t.nombre AS tipo_nombre, t.codigo_dg, t.leyenda FROM fg_hoja_venta v JOIN fg_hoja_tipo t ON t.clave = v.tipo WHERE v.operacion_id = $1`, [operacionId]);
    if (!v) return null;
    const { rows: lineas } = await queryable.query('SELECT numero_desde::float8 AS desde, numero_hasta::float8 AS hasta, precio_unitario::float8 AS precio FROM fg_hoja_venta_linea WHERE venta_id = $1 ORDER BY numero_desde', [v.id]);
    return { tipo: v.tipo, nombre: v.tipo_nombre, codigoDg: v.codigo_dg, desde: formatear(v.numero_desde, v.ancho), hasta: formatear(v.numero_hasta, v.ancho), cantidad: v.cantidad,
        leyenda: `VENTA DE ${v.cantidad} ${v.cantidad === 1 ? v.leyenda.replace(/^HOJAS/, 'HOJA') : v.leyenda}`, estado: v.estado, importe: Number(v.importe_total),
        lineas: lineas.map((l) => ({ desde: formatear(l.desde, v.ancho), hasta: formatear(l.hasta, v.ancho), cantidad: l.hasta - l.desde + 1, precio: l.precio })),
        taller: { id: Number(v.taller_id), ruc: v.taller_ruc, nombre: v.taller_nombre }, puntoVenta: { nombre: v.punto_venta_nombre, telefono: v.punto_venta_telefono, correo: v.punto_venta_correo } };
};

module.exports = {
    PERMISO_ADMINISTRAR, TIPOS, MENSAJES, instalado, catalogo, inventario, movimientos, ingresar, cambiarPrecio, anularIngreso, validarDisponibilidad, prepararVentaEnTransaccion, registrarVenta,
    cancelarVenta, resolverDevolucion, ajustar, configuracion, guardarTaller, guardarPuntoVenta, guardarProducto, ventaDeOperacion, _private: Object.freeze({ leerRango, leerPrecio, formatear })
};

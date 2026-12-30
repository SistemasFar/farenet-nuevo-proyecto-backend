const { createHash, randomUUID } = require('node:crypto');
const db = require('../../../config/database');
const { nombreCorrelativo } = require('./faregas-correlativos-nombres');
const sedeRangos = require('./faregas-correlativos-sede.service');
const kardex = require('./faregas-correlativos-kardex.service');
const almacenCentral = require('./faregas-almacen-central.service');
const solicitudes = require('./faregas-solicitudes-operacion.service');
const notasCreditoWorker = require('./faregas-notas-credito-worker.service');
const documentosElectronicos = require('./faregas-documentos-electronicos.service');
const { MENSAJES: MENSAJES_FISCAL } = require('./faregas-documentos-electronicos.mensajes');
const { MENSAJES: MENSAJES_SOLICITUD } = require('./faregas-solicitudes-operacion.mensajes');
const { PERMISOS_SOLICITUD, ESTADOS_QUE_BLOQUEAN } = require('./faregas-solicitudes-operacion.constants');
const { evaluarImporteFinalCertificado } = require('./faregas-certificado-anulacion-policy.service');
const { esDocumentoFiscalDeHoy, parsearFechaDocumentoFiscal } = require('./faregas-fecha-fiscal-dia.service');

/**
 * Rectificación de correlativos (migración 022): corrige un rango DG mal registrado.
 *
 * 1. Vista previa: solo lee. Devuelve una huella; si algo cambia antes de confirmar, la confirmación se rechaza.
 * 2. Inicio: una transacción retira del central y de las sedes los números sin usar del rango original y anota los
 *    certificados afectados. Desde ese momento nadie puede emitir con esos números. Si no hay documentos por resolver, en la
 *    misma transacción entra el rango corregido.
 * 3. Proceso por lotes, fuera de esa transacción: cada certificado se anula con las solicitudes que ya existen (anulación total
 *    el mismo día fiscal, nota de crédito después). Aquí no hay lógica fiscal propia: solo se crea, aprueba y consulta la
 *    solicitud. Lo que NubeFact o SUNAT ya aceptó no se deshace si algo falla después: el documento conserva su estado real.
 * 4. Cierre: solo con todos los documentos resueltos entra el rango corregido. PostgreSQL también lo exige.
 *
 * Ningún documento emitido cambia de número ni se borra, y nada se reemite. Las hojas, los stickers y los chips no se mueven: lo
 * usado sigue usado y lo que quedaba sigue en su sede.
 *
 * Orden de bloqueos, el mismo del kardex: sede -> serie DG.
 */

const { enTransaccion } = kardex;
const { exigirIdempotencia, normalizarRecepcion, texto, exigirMotivo, bloquearSerie, validarNumerosLibres, insertarMovimiento,
    rebalancear } = kardex._interno;
const { insertarCentral, entregarASede } = almacenCentral._interno;
const { consultaContextoCertificado, estadoSolicitudComprobante } = solicitudes._private;

const PERMISO = 'FAREGAS_CORRELATIVOS_RECTIFICAR';
const PERMISOS_VIA = Object.freeze({
    ANULACION: [PERMISOS_SOLICITUD.VER, PERMISOS_SOLICITUD.CREAR, PERMISOS_SOLICITUD.APROBAR, PERMISOS_SOLICITUD.AUTOAPROBAR,
        PERMISOS_SOLICITUD.AUTOEJECUTAR, PERMISOS_SOLICITUD.EJECUTAR_ANULACION_CERTIFICADO],
    BAJA_COMPROBANTE: ['FAREGAS_ANULAR_COMPROBANTE'],
    NOTA_CREDITO: [PERMISOS_SOLICITUD.VER, PERMISOS_SOLICITUD.NOTA_CREDITO_APROBAR, PERMISOS_SOLICITUD.NOTA_CREDITO_AUTOAPROBAR, 'FAREGAS_NOTA_CREDITO']
});
const LOTE = 5;
const TIEMPO_LOTE_MS = 20000;
const ESPERA_CONSULTA_SEGUNDOS = 15;

const MENSAJES = Object.freeze({
    RECTIFICACION_NO_INSTALADA: 'Falta instalar la actualización de base de datos de la rectificación de correlativos.',
    RECTIFICACION_NO_ENCONTRADA: 'La rectificación indicada no existe o incluye sedes que no tienes asignadas.',
    RECTIFICACION_SIN_CAMBIO: 'El rango corregido es igual al original.',
    RECTIFICACION_RANGO_NO_REGISTRADO: 'Parte del rango original no está registrada en el Almacén central ni en ninguna sede para este código DG.',
    RECTIFICACION_YA_REALIZADA: 'Parte del rango original ya fue rectificada.',
    RECTIFICACION_SEDE_NO_AUTORIZADA: 'El rango incluye números de sedes que no tienes asignadas. Debe rectificarlo alguien con acceso a todas ellas.',
    RECTIFICACION_DESTINO_INVALIDO: 'Para repartir los números corregidos a las mismas sedes, los dos rangos deben tener la misma cantidad.',
    RECTIFICACION_CONFIRMACION_REQUERIDA: 'Confirma expresamente la rectificación.',
    RECTIFICACION_MANUAL_CONFIRMACION_REQUERIDA: 'Hay documentos que no se pueden anular desde aquí. Confirma que los resolverás aparte.',
    RECTIFICACION_VISTA_DESACTUALIZADA: 'Los datos cambiaron desde la vista previa. Revísala de nuevo antes de confirmar.',
    RECTIFICACION_FALTAN_PERMISOS: 'Tu perfil no puede anular ni emitir notas de crédito para los documentos afectados.',
    RECTIFICACION_EN_CURSO: 'Esta rectificación ya se está procesando. Espera a que termine el lote en curso.',
    RECTIFICACION_CON_DOCUMENTOS_PENDIENTES: 'Todavía hay documentos sin resolver.',
    RECTIFICACION_SEDE_OCUPADA: 'Una de las sedes está emitiendo en este momento. Vuelve a intentarlo en unos segundos.'
});
const errorNegocio = (codigo, statusCode = 409, detalles = null) => kardex.errorNegocio(codigo, statusCode,
    { ...(MENSAJES[codigo] ? { mensaje: MENSAJES[codigo] } : {}), ...detalles });
const mensajeDe = (error) => {
    const codigo = error?.code || error?.codigo || 'ERROR_INESPERADO';
    return { codigo, mensaje: String(error?.detalles?.motivo || error?.detalles?.mensaje || MENSAJES_SOLICITUD[codigo] || MENSAJES_FISCAL[codigo] || kardex.MENSAJES[codigo]
        || (error?.statusCode ? error.message : 'No se pudo completar por un error inesperado. Puedes reintentar.')).slice(0, 1000) };
};

let instaladoHasta = 0;
const instalado = async (queryable = db) => {
    if (Date.now() < instaladoHasta) return true;
    const { rows } = await queryable.query("SELECT to_regclass('public.fg_correlativo_rectificacion') IS NOT NULL AS listo");
    if (rows?.[0]?.listo !== true) return false;
    instaladoHasta = Date.now() + 60000;
    return true;
};
const exigirInstalado = async () => {
    if (!await instalado()) throw errorNegocio('RECTIFICACION_NO_INSTALADA', 503);
};

const suma = (filas, campo) => filas.reduce((total, fila) => total + Number(fila[campo] || 0), 0);
const numeroSql = (campo) => `CASE WHEN split_part(${campo}, '-', 3) ~ '^[0-9]{1,15}$' THEN split_part(${campo}, '-', 3)::bigint END`;
/** Mismo identificador para el mismo documento e intento: repetir la llamada no crea otra solicitud. */
const uuidDe = (...partes) => {
    const h = createHash('sha256').update(partes.join('|')).digest('hex');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

// --- Análisis: solo lee ------------------------------------------------------------------------------

/** Dónde está cada número del rango original: en el central, sin usar en una sede, consumido o inutilizado. */
const ubicarRango = async (client, serie, desde, hasta) => {
    const { rows: central } = await client.query(`SELECT greatest(numero_desde, $2)::float8 AS desde, least(numero_hasta, $3)::float8 AS hasta
        FROM fg_almacen_central_tramo WHERE serie = $1 AND numero_desde <= $3 AND numero_hasta >= $2`, [serie, desde, hasta]);
    const { rows: sedes } = await client.query(`
        SELECT r.id::float8 AS "rangoId", r.planta_key AS "plantaKey", p.nombre AS sede, r.estado, r.rango_inicio::float8 AS inicio, r.rango_fin::float8 AS fin,
               r.numero_actual::float8 AS actual, greatest(r.rango_inicio, $2)::float8 AS desde, least(r.rango_fin, $3)::float8 AS hasta,
               greatest(0, least(r.numero_actual, $3) - greatest(r.rango_inicio, $2) + 1 - (SELECT count(*) FROM fg_correlativo_numero_inutilizado i
                   WHERE i.rango_id = r.id AND i.compensado_por_id IS NULL AND i.numero BETWEEN $2 AND least(r.numero_actual, $3)))::float8 AS consumidos,
               CASE WHEN r.estado = 'VIGENTE' THEN greatest(0, least(r.rango_fin, $3) - greatest(r.numero_actual + 1, $2) + 1 - (SELECT count(*)
                   FROM fg_correlativo_numero_inutilizado i WHERE i.rango_id = r.id AND i.compensado_por_id IS NULL
                     AND i.numero BETWEEN greatest(r.numero_actual + 1, $2) AND $3)) ELSE 0 END::float8 AS disponibles,
               EXISTS (SELECT 1 FROM fg_correlativo_numero_inutilizado i WHERE i.rango_id = r.id AND i.compensado_por_id IS NULL) AS "conInutilizados",
               EXISTS (SELECT 1 FROM fg_correlativo_rectificacion_tramo t WHERE t.rango_id = r.id AND t.numero_desde <= $3 AND t.numero_hasta >= $2) AS rectificado
        FROM fg_correlativo_certificado_sede r JOIN fg_planta p ON p.key = r.planta_key
        WHERE r.codigo_dg = $1 AND r.ciclo = fg_corr_ciclo_vigente($1) AND r.estado <> 'ANULADO' AND r.rango_inicio <= $3 AND r.rango_fin >= $2`, [serie, desde, hasta]);
    if (sedes.some((s) => s.rectificado)) throw errorNegocio('RECTIFICACION_YA_REALIZADA');
    const tramos = [
        ...central.map((t) => ({ ...t, rangoId: null, plantaKey: null, sede: 'Almacén central', estado: 'EN_CENTRAL', consumidos: 0,
            disponibles: t.hasta - t.desde + 1 })),
        ...sedes.map(({ rectificado: _r, ...s }) => ({ ...s,
            completo: s.inicio >= desde && s.fin <= hasta,
            // Sin ningún número entregado ni inutilizado, el rango completo queda anulado y sus números pueden recibirse más adelante.
            sinUso: s.actual < s.inicio && !s.conInutilizados }))
    ].sort((a, b) => a.desde - b.desde);
    const faltan = [];
    let siguiente = desde;
    for (const t of tramos) {
        if (t.desde > siguiente) faltan.push({ desde: siguiente, hasta: t.desde - 1, serie });
        siguiente = t.hasta + 1;
    }
    if (siguiente <= hasta) faltan.push({ desde: siguiente, hasta, serie });
    if (faltan.length) throw errorNegocio('RECTIFICACION_RANGO_NO_REGISTRADO', 409, { conflictos: faltan });
    return tramos;
};

const RESUELTO_PREVIO = { NUMERO_REEMPLAZADO: 'El certificado ya usa otro número.', YA_ANULADO: 'El certificado ya estaba anulado.' };
const manual = (codigo) => ({ via: 'MANUAL', codigo, mensaje: MENSAJES_SOLICITUD[codigo] || codigo });

/** Qué corresponde a un certificado según las reglas vigentes de anulación y nota de crédito. No decide nada fiscal nuevo. */
const clasificar = (c) => {
    const resuelto = !c.vigente ? 'NUMERO_REEMPLAZADO' : c.certificado_estado === 'ANULADO' ? 'YA_ANULADO' : null;
    if (resuelto) return { via: 'NINGUNA', codigo: resuelto, mensaje: RESUELTO_PREVIO[resuelto] };
    if (c.certificado_estado !== 'EMITIDO') return manual('SOLICITUD_CERTIFICADO_NO_EMITIDO');
    if (c.reemplazado_esquela) return manual('CERTIFICADO_REEMPLAZADO_POR_ESQUELA');
    if (c.es_esquela) return manual('ESQUELA_SIN_COMPROBANTE_PROPIO');
    if (c.sustenta_esquela) return manual('COMPROBANTE_SUSTENTA_ESQUELA');
    const importe = evaluarImporteFinalCertificado(c);
    if (importe.determinable !== true) return manual('CERTIFICADO_IMPORTE_FINAL_NO_DETERMINABLE');
    if (importe.esCero === true) return manual('CERTIFICADO_IMPORTE_CERO_NO_ANULABLE');
    if (!c.facturacion_id) return { via: 'ANULACION' };
    if (!parsearFechaDocumentoFiscal(c.fecha_documento)) return manual('FECHA_EMISION_FISCAL_NO_DISPONIBLE');
    if (esDocumentoFiscalDeHoy(c.fecha_documento)) return { via: 'ANULACION' };
    return estadoSolicitudComprobante(c).disponible ? { via: 'NOTA_CREDITO' } : manual('SOLICITUD_COMPROBANTE_NO_EMITIDO');
};

/** Certificados que recibieron un número del rango, con su comprobante y lo que falta hacer con cada uno. */
const documentosDe = async (client, numeros) => {
    const ids = [...new Set(numeros.map((n) => n.certificado_id))];
    if (!ids.length) return [];
    const { rows } = await client.query(consultaContextoCertificado(false, true), [ids]);
    const { rows: esquelas } = await client.query(`
        SELECT id, EXISTS (SELECT 1 FROM fg_certificado_esquela e WHERE e.certificado_id = id) AS es_esquela,
               EXISTS (SELECT 1 FROM fg_certificado_esquela e WHERE e.raiz_certificado_id = id AND e.estado IN ('BORRADOR', 'EMITIDO')) AS sustenta_esquela,
               EXISTS (SELECT 1 FROM fg_certificado_esquela e WHERE e.origen_certificado_id = id AND e.estado = 'EMITIDO') AS reemplazado_esquela
        FROM unnest($1::bigint[]) id`, [ids]);
    const porId = new Map(rows.map((r) => [String(r.certificado_id), r]));
    const esquela = new Map(esquelas.map((r) => [String(r.id), r]));
    return numeros.map((n) => {
        const c = { ...porId.get(String(n.certificado_id)), ...esquela.get(String(n.certificado_id)), vigente: n.vigente };
        return { certificadoId: Number(n.certificado_id), numero: n.numero, numeroVigente: c.numero_certificado, estadoCertificado: c.certificado_estado, plantaKey: n.planta_key,
            sede: c.planta_nombre, placa: c.placa || null, facturacionId: c.facturacion_id ? Number(c.facturacion_id) : null,
            comprobante: c.nro_comprobante || null, estadoComprobante: c.facturacion_estado || null, fechaComprobante: c.fecha_documento || null,
            importe: c.importe_total === null || c.importe_total === undefined ? null : Number(c.importe_total), codigo: null, mensaje: null, ...clasificar(c) };
    });
};
const numerosUsados = async (client, serie, desde, hasta) => (await client.query(`
    SELECT certificado_id, planta_key, numero, vigente FROM (
        SELECT v.*, ${numeroSql('v.numero')} AS n FROM fg_certificado_numero v WHERE split_part(v.numero, '-', 2) = $1
            AND v.ciclo = fg_corr_ciclo_vigente($1)) x
    WHERE n BETWEEN $2 AND $3 ORDER BY n`, [serie, desde, hasta])).rows;

const leerDatos = async (client, datos, usuario) => {
    const { rows: [{ hoy }] } = await client.query("SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date::text AS hoy");
    const comun = { tipoCertificado: datos.tipoCertificado, fechaRecepcion: hoy, responsable: usuario };
    const original = await normalizarRecepcion(client, { ...comun, rangoInicio: datos.originalInicio, rangoFin: datos.originalFin });
    const nuevo = await normalizarRecepcion(client, { ...comun, rangoInicio: datos.nuevoInicio, rangoFin: datos.nuevoFin });
    if (original.inicio === nuevo.inicio && original.fin === nuevo.fin) throw errorNegocio('RECTIFICACION_SIN_CAMBIO', 400);
    return { tipo: original.tipo, desde: original.inicio, hasta: original.fin, nuevoDesde: nuevo.inicio, nuevoHasta: nuevo.fin,
        mismaCantidad: original.fin - original.inicio === nuevo.fin - nuevo.inicio };
};

const analizar = async (client, d, { destino: pedido, plantas, permisos }) => {
    const serie = d.tipo.codigo;
    const tramos = await ubicarRango(client, serie, d.desde, d.hasta);
    const permitidas = new Map(plantas.map((p) => [String(p.key), p]));
    if (tramos.some((t) => t.plantaKey && !permitidas.has(String(t.plantaKey)))) throw errorNegocio('RECTIFICACION_SEDE_NO_AUTORIZADA', 403);
    const enSedes = tramos.filter((t) => t.plantaKey);
    const destino = pedido || (d.mismaCantidad && enSedes.length ? 'MISMAS_SEDES' : 'CENTRAL');
    if (!['MISMAS_SEDES', 'CENTRAL'].includes(destino) || (destino === 'MISMAS_SEDES' && !d.mismaCantidad)) throw errorNegocio('RECTIFICACION_DESTINO_INVALIDO', 400);

    await validarNumerosLibres(client, serie, d.nuevoDesde, d.nuevoHasta, { desde: d.desde, hasta: d.hasta,
        rangos: enSedes.filter((t) => t.completo && t.sinUso).map((t) => t.rangoId) });
    const documentos = await documentosDe(client, await numerosUsados(client, serie, d.desde, d.hasta));

    const corrimiento = d.nuevoDesde - d.desde;
    const detalle = tramos.map((t) => ({ ...t, nuevoDesde: destino === 'MISMAS_SEDES' ? t.desde + corrimiento : null,
        nuevoHasta: destino === 'MISMAS_SEDES' ? t.hasta + corrimiento : null }));
    const { rows: [{ saldo: saldoCentral }] } = await client.query(
        "SELECT COALESCE((SELECT saldo FROM fg_almacen_central_saldo WHERE serie = $1 AND recurso = 'CORRELATIVO'), 0)::float8 AS saldo", [serie]);
    const nuevos = d.nuevoHasta - d.nuevoDesde + 1;
    const porSede = [];
    for (const plantaKey of [...new Set(enSedes.map((t) => t.plantaKey))].sort()) {
        const propios = enSedes.filter((t) => t.plantaKey === plantaKey);
        const stock = await kardex.libres(client, plantaKey, serie);
        const salida = suma(propios, 'disponibles');
        const entrada = destino === 'MISMAS_SEDES' ? propios.reduce((n, t) => n + t.hasta - t.desde + 1, 0) : 0;
        porSede.push({ plantaKey, sede: propios[0].sede, saldo: stock.CORRELATIVO.saldo, salida, entrada, saldoFinal: stock.CORRELATIVO.saldo - salida + entrada,
            hojas: stock.HOJA.saldo, stickers: stock.STICKER.saldo, reservados: stock.CORRELATIVO.reservado,
            // Cobros sin emitir que quedarían en espera hasta que entren los números corregidos u otra recepción.
            enEspera: Math.max(0, stock.CORRELATIVO.reservado - (stock.CORRELATIVO.saldo - salida)) });
    }
    const contar = (via) => documentos.filter((x) => x.via === via).length;
    const totales = { enCentral: suma(tramos.filter((t) => !t.plantaKey), 'disponibles'), enSedes: suma(enSedes, 'disponibles'), consumidos: suma(tramos, 'consumidos'),
        certificados: documentos.length, comprobantes: new Set(documentos.map((x) => x.facturacionId).filter(Boolean)).size,
        yaResueltos: contar('NINGUNA'), porAnular: contar('ANULACION'), porNotaCredito: contar('NOTA_CREDITO'), manuales: contar('MANUAL') };
    const conBaja = documentos.some((x) => x.via === 'ANULACION' && x.facturacionId);
    const requeridos = new Set([...(totales.porAnular ? PERMISOS_VIA.ANULACION : []), ...(conBaja ? PERMISOS_VIA.BAJA_COMPROBANTE : []), ...(totales.porNotaCredito ? PERMISOS_VIA.NOTA_CREDITO : [])]);
    const vista = {
        tipoCertificado: d.tipo.clave, serie, original: { desde: d.desde, hasta: d.hasta, cantidad: d.hasta - d.desde + 1 },
        nuevo: { desde: d.nuevoDesde, hasta: d.nuevoHasta, cantidad: nuevos }, destino, mismaCantidad: d.mismaCantidad, tramos: detalle, totales, documentos,
        impacto: { central: { saldo: saldoCentral, salida: totales.enCentral, entrada: nuevos, distribuidos: suma(porSede, 'entrada'),
            saldoFinal: saldoCentral - totales.enCentral + nuevos - suma(porSede, 'entrada') }, sedes: porSede },
        permisosFaltantes: [...requeridos].filter((p) => !permisos.has(p))
    };
    const huella = createHash('sha256').update(JSON.stringify([serie, d.desde, d.hasta, d.nuevoDesde, d.nuevoHasta, destino,
        tramos.map((t) => [t.rangoId, t.desde, t.hasta, t.disponibles, t.consumidos, t.estado]),
        documentos.map((x) => [x.numero, x.via, x.codigo, x.estadoCertificado, x.estadoComprobante])])).digest('hex');
    return { ...vista, huella };
};

const vistaPrevia = async (datos, contexto) => {
    await exigirInstalado();
    const client = await db.connect();
    try {
        await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        return await analizar(client, await leerDatos(client, datos, contexto.usuario), { ...contexto, destino: datos.destino });
    } finally {
        await client.query('ROLLBACK').catch(() => {});
        client.release();
    }
};

// --- Inicio y cierre ----------------------------------------------------------------------------------

const registrarEvento = (queryable, rectificacionId, evento, usuario, { documentoId = null, detalle = null, datos = null } = {}) => queryable.query(`
    INSERT INTO fg_correlativo_rectificacion_evento (rectificacion_id, documento_id, evento, detalle, datos, usuario) VALUES ($1,$2,$3,$4,$5,$6)`,
[rectificacionId, documentoId, evento, texto(detalle, 1000), datos ? JSON.stringify(datos) : null, usuario]);

const bloquearSedes = async (client, plantas, serie) => {
    // Mismo orden que al emitir (certificado, sede, serie): al repartir cupos se anotan movimientos de estos certificados.
    await client.query(`SELECT 1 FROM fg_certificado WHERE id IN (SELECT certificado_id FROM fg_correlativo_reserva
        WHERE planta_key = ANY($1) AND serie = $2 AND estado IN ('ACTIVA', 'PENDIENTE')) ORDER BY id FOR KEY SHARE`, [plantas, serie]);
    for (const planta of [...new Set(plantas)].sort()) await sedeRangos.bloquearSede(client, planta);
    await bloquearSerie(client, serie, true);
};
/** Una factura en curso retiene su sede mientras responde NubeFact: se espera un momento y, si no, se pide reintentar. */
const conEsperaLimitada = async (tarea, intentos = 3) => {
    try {
        return await enTransaccion(async (client) => {
            await client.query("SET LOCAL lock_timeout = '20s'");
            return tarea(client);
        });
    } catch (error) {
        // Cruce con una emisión simultánea: PostgreSQL deshizo todo y aquí no hay llamadas externas, así que se puede repetir.
        if (error?.code === '40P01' && intentos > 1) return conEsperaLimitada(tarea, intentos - 1);
        if (error?.code === '55P03' || error?.code === '40P01') throw errorNegocio('RECTIFICACION_SEDE_OCUPADA');
        throw error?.code === 'P0001' && MENSAJES[error.message] ? errorNegocio(error.message) : error;
    }
};

/** Retira del central y de las sedes los números sin usar. Los movimientos originales se conservan. */
const retirarOriginales = async (client, id, vista, { motivo, usuario }) => {
    const comun = { serie: vista.serie, recurso: 'CORRELATIVO', tipo: 'RECTIFICACION', rectificacionId: id, usuario };
    for (const t of vista.tramos) {
        if (!t.plantaKey) {
            await insertarCentral(client, { ...comun, solicitud: randomUUID(), tipoClave: vista.tipoCertificado, cantidad: t.disponibles, desde: t.desde, hasta: t.hasta,
                documento: `RECTIFICACION ${id}`, observacion: motivo });
        } else {
            const primero = Math.max(t.desde, t.actual + 1);
            if (t.disponibles > 0) {
                const movimiento = await insertarMovimiento(client, { ...comun, clave: `RECT|${id}|${t.rangoId}`, plantaKey: t.plantaKey, salida: t.disponibles,
                    rangoId: t.rangoId, desde: primero, hasta: t.hasta, documento: `RECTIFICACION ${id}`, motivo });
                // De un rango que solo se corrige en parte se inutilizan sus números afectados; los demás siguen disponibles.
                if (!t.completo) {
                    await client.query(`INSERT INTO fg_correlativo_numero_inutilizado (rango_id, serie, numero, movimiento_id)
                        SELECT $1, $2, n, $5 FROM generate_series($3::bigint, $4::bigint) n WHERE NOT EXISTS (SELECT 1 FROM fg_correlativo_numero_inutilizado i
                            WHERE i.rango_id = $1 AND i.numero = n AND i.compensado_por_id IS NULL)`, [t.rangoId, vista.serie, primero, t.hasta, movimiento.id]);
                }
            }
            if (t.completo && t.estado === 'VIGENTE') {
                await client.query(`UPDATE fg_correlativo_certificado_sede SET estado = $2, fecha_cierre = CURRENT_TIMESTAMP,
                    fecha_modificacion = CURRENT_TIMESTAMP WHERE id = $1`, [t.rangoId, t.sinUso ? 'ANULADO' : 'CERRADO']);
            }
        }
        await client.query(`INSERT INTO fg_correlativo_rectificacion_tramo (rectificacion_id, planta_key, rango_id, numero_desde, numero_hasta, consumidos, retirados)
            VALUES ($1,$2,$3,$4,$5,$6,$7)`, [id, t.plantaKey, t.rangoId, t.desde, t.hasta, t.consumidos, t.disponibles]);
    }
    for (const { plantaKey } of vista.impacto.sedes) {
        await rebalancear(client, plantaKey, vista.serie);
        await kardex.evaluarAlertas(client, plantaKey, vista.serie);
    }
};

/** Registra el rango corregido en el central y, si se eligió, lo reparte a las mismas sedes. Requiere sedes y serie bloqueadas. */
const habilitarCorregidos = async (client, r, usuario) => {
    const id = Number(r.id);
    const desde = Number(r.nuevo_desde);
    const hasta = Number(r.nuevo_hasta);
    await validarNumerosLibres(client, r.serie, desde, hasta, { id });
    const { rows: [{ hoy }] } = await client.query("SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date::text AS hoy");
    const base = { ...await normalizarRecepcion(client, { tipoCertificado: r.tipo_certificado_clave, rangoInicio: desde, rangoFin: hasta, fechaRecepcion: hoy,
        responsable: usuario }), conRango: true, hojas: null, stickers: null, documento: `RECTIFICACION ${id}`, observacion: r.motivo };
    const asiento = (inicio, fin) => ({ recurso: 'CORRELATIVO', cantidad: fin - inicio + 1, desde: inicio, hasta: fin });
    await insertarCentral(client, { ...asiento(desde, hasta), solicitud: randomUUID(), serie: r.serie, tipoClave: r.tipo_certificado_clave, tipo: 'RECEPCION',
        documento: base.documento, observacion: r.motivo, usuario, rectificacionId: id });
    if (r.destino === 'MISMAS_SEDES') {
        const { rows: tramos } = await client.query(`SELECT * FROM fg_correlativo_rectificacion_tramo
            WHERE rectificacion_id = $1 AND planta_key IS NOT NULL ORDER BY planta_key, numero_desde`, [id]);
        for (const t of tramos) {
            const inicio = Number(t.numero_desde) - Number(r.original_desde) + desde;
            const fin = Number(t.numero_hasta) - Number(r.original_desde) + desde;
            const { id: rangoId } = await entregarASede(client, { ...base, inicio, fin }, { plantaKey: t.planta_key, solicitud: randomUUID(),
                filas: [asiento(inicio, fin)], usuario, motivo: `Rectificación de correlativos ${id}`, rectificacionId: id });
            await client.query('UPDATE fg_correlativo_rectificacion_tramo SET nuevo_rango_id = $2 WHERE id = $1', [t.id, rangoId]);
        }
    }
    await client.query(`UPDATE fg_correlativo_rectificacion SET estado = 'COMPLETADA', completada_en = clock_timestamp(), completada_por = $2,
        error_codigo = NULL, error_mensaje = NULL, proceso_token = NULL, proceso_hasta = NULL, actualizada_en = clock_timestamp() WHERE id = $1`, [id, usuario]);
    await registrarEvento(client, id, 'COMPLETADA', usuario, { detalle: `Rango corregido ${nombreCorrelativo(r.serie)} ${desde}-${hasta} habilitado.` });
};

/** Confirma la rectificación. Es una sola transacción: o queda registrada con sus números retirados, o no cambia nada. */
const iniciar = async (datos, contexto) => {
    await exigirInstalado();
    const { usuario } = contexto;
    const idempotencia = exigirIdempotencia(datos.idempotencia);
    const motivo = exigirMotivo(datos.motivo);
    if (datos.confirmacion !== true) throw errorNegocio('RECTIFICACION_CONFIRMACION_REQUERIDA', 400);
    return conEsperaLimitada(async (client) => {
        const d = await leerDatos(client, datos, usuario);
        const serie = d.tipo.codigo;
        const { rows: sedes } = await client.query(`SELECT DISTINCT planta_key FROM fg_correlativo_certificado_sede
            WHERE codigo_dg = $1 AND ciclo = fg_corr_ciclo_vigente($1) AND estado <> 'ANULADO' AND rango_inicio <= $3 AND rango_fin >= $2`, [serie, d.desde, d.hasta]);
        await bloquearSedes(client, sedes.map((s) => s.planta_key), serie);
        const { rows: [previa] } = await client.query('SELECT * FROM fg_correlativo_rectificacion WHERE idempotencia = $1', [idempotencia]);
        if (previa) {
            if ([previa.serie, previa.original_desde, previa.original_hasta, previa.nuevo_desde, previa.nuevo_hasta].join() !== [serie, d.desde, d.hasta,
                d.nuevoDesde, d.nuevoHasta].join() || previa.usuario !== usuario) throw errorNegocio('IDEMPOTENCIA_CONFLICTO');
            return { id: Number(previa.id), estado: previa.estado, repetida: true };
        }
        const { huella, ...vista } = await analizar(client, d, { ...contexto, destino: datos.destino });
        if (huella !== datos.huella) throw errorNegocio('RECTIFICACION_VISTA_DESACTUALIZADA');
        if (vista.permisosFaltantes.length) throw errorNegocio('RECTIFICACION_FALTAN_PERMISOS', 403, { permisos: vista.permisosFaltantes });
        if (vista.totales.manuales && datos.aceptaManuales !== true) throw errorNegocio('RECTIFICACION_MANUAL_CONFIRMACION_REQUERIDA', 409, { cantidad: vista.totales.manuales });
        const { documentos, ...resumen } = vista;
        const { rows: [r] } = await client.query(`
            INSERT INTO fg_correlativo_rectificacion (idempotencia, serie, tipo_certificado_clave, original_desde, original_hasta, nuevo_desde, nuevo_hasta,
                destino, motivo, vista_previa, usuario) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
        [idempotencia, serie, d.tipo.clave, d.desde, d.hasta, d.nuevoDesde, d.nuevoHasta, vista.destino, motivo, JSON.stringify(resumen), usuario]);
        const id = Number(r.id);
        await registrarEvento(client, id, 'INICIADA', usuario, { detalle: motivo, datos: vista.totales });
        await retirarOriginales(client, id, vista, { motivo, usuario });
        await client.query(`
            INSERT INTO fg_correlativo_rectificacion_documento (rectificacion_id, certificado_id, numero_certificado, planta_key, facturacion_id, nro_comprobante,
                via, estado, codigo, mensaje, resuelto_en)
            SELECT $1, x."certificadoId", x.numero, x."plantaKey", x."facturacionId", x.comprobante, x.via,
                   CASE x.via WHEN 'NINGUNA' THEN 'RESUELTO' WHEN 'MANUAL' THEN 'REQUIERE_INTERVENCION' ELSE 'PENDIENTE' END, x.codigo, x.mensaje,
                   CASE WHEN x.via = 'NINGUNA' THEN clock_timestamp() END
            FROM jsonb_to_recordset($2::jsonb) x("certificadoId" bigint, numero text, "plantaKey" text, "facturacionId" bigint, comprobante text, via text,
                codigo text, mensaje text)`, [id, JSON.stringify(documentos)]);
        const pendientes = documentos.length - vista.totales.yaResueltos;
        if (!pendientes) await habilitarCorregidos(client, r, usuario);
        return { id, estado: pendientes ? 'EN_PROCESO' : 'COMPLETADA', repetida: false, vista: resumen, documentos };
    });
};

/** Habilita el rango corregido si ya no queda ningún documento por resolver. */
const completar = (id, usuario) => conEsperaLimitada(async (client) => {
    const { rows: tramos } = await client.query('SELECT planta_key FROM fg_correlativo_rectificacion_tramo WHERE rectificacion_id = $1 AND planta_key IS NOT NULL', [id]);
    const { rows: [previa] } = await client.query('SELECT serie FROM fg_correlativo_rectificacion WHERE id = $1', [id]);
    await bloquearSedes(client, tramos.map((t) => t.planta_key), previa.serie);
    const { rows: [r] } = await client.query('SELECT * FROM fg_correlativo_rectificacion WHERE id = $1 FOR UPDATE', [id]);
    if (r.estado === 'COMPLETADA') return false;
    const { rowCount } = await client.query("SELECT 1 FROM fg_correlativo_rectificacion_documento WHERE rectificacion_id = $1 AND estado <> 'RESUELTO' LIMIT 1", [id]);
    if (rowCount) throw errorNegocio('RECTIFICACION_CON_DOCUMENTOS_PENDIENTES');
    await habilitarCorregidos(client, r, usuario);
    return true;
});

// --- Documentos ----------------------------------------------------------------------------------------

const guardarDocumento = async (doc, cambio, usuario, queryable = db) => {
    const nuevo = { codigo: null, mensaje: null, ...cambio };
    await queryable.query(`UPDATE fg_correlativo_rectificacion_documento SET estado = $2::varchar, via = COALESCE($3, via), solicitud_id = COALESCE($4, solicitud_id),
        ciclo = COALESCE($5, ciclo), codigo = $6, mensaje = $7, respuesta = COALESCE($8::jsonb, respuesta), actualizado_en = clock_timestamp(),
        resuelto_en = CASE WHEN $2::varchar = 'RESUELTO' THEN clock_timestamp() END WHERE id = $1`, [doc.id, nuevo.estado, nuevo.via || null, nuevo.solicitudId || null,
        nuevo.ciclo || null, nuevo.codigo, texto(nuevo.mensaje, 1000), nuevo.respuesta ? JSON.stringify(nuevo.respuesta) : null]);
    if (nuevo.estado !== doc.estado || nuevo.codigo !== doc.codigo || nuevo.solicitudId) {
        await registrarEvento(queryable, doc.rectificacion_id, `DOCUMENTO_${nuevo.estado}`, usuario, { documentoId: doc.id, detalle: nuevo.mensaje,
            datos: { numero: doc.numero_certificado, codigo: nuevo.codigo, solicitudId: nuevo.solicitudId || doc.solicitud_id, respuesta: nuevo.respuesta } });
    }
    return { ...doc, ...nuevo };
};

/** Estado real en la base: anulado, o con otro número. Nunca se da por resuelto por la respuesta de una llamada. */
const resolverSiCorresponde = async (doc, usuario, respuesta = null) => {
    const { rows: [c] } = await db.query('SELECT estado, numero_certificado FROM fg_certificado WHERE id = $1', [doc.certificado_id]);
    const anulado = c.estado === 'ANULADO';
    if (!anulado && c.numero_certificado === doc.numero_certificado) return false;
    await enTransaccion(async (client) => {
        // La nota de crédito aceptada anula el certificado sin pasar por el Kardex: la constancia se asienta aquí, una sola vez.
        if (anulado) await kardex.registrarAnulacion(client, doc.certificado_id, usuario, `Rectificación de correlativos ${doc.rectificacion_id}`);
        await guardarDocumento(doc, { estado: 'RESUELTO', codigo: anulado ? 'ANULADO' : 'NUMERO_REEMPLAZADO', respuesta,
            mensaje: anulado ? 'Certificado anulado.' : `El certificado ahora usa el número ${c.numero_certificado}.` }, usuario, client);
    });
    return true;
};

const leerSolicitud = async (id) => (id ? (await db.query(`SELECT s.id::float8 AS id, s.tipo_operacion, s.estado, s.version, s.resultado_fiscal, s.resultado_tecnico,
        t.id AS trabajo_id, t.estado AS trabajo_estado, t.credito_id, t.ultimo_error_codigo
    FROM fg_solicitud_operacion s LEFT JOIN fg_nota_credito_trabajo t ON t.solicitud_id = s.id WHERE s.id = $1`, [id])).rows[0] || null : null);

const respuestaDe = (s) => ({ solicitudId: s.id, tipoOperacion: s.tipo_operacion, estado: s.estado, resultadoFiscal: s.resultado_fiscal, resultadoTecnico: s.resultado_tecnico });
/** Traduce el estado de la solicitud al del documento. Solo se usa cuando el certificado sigue vigente. */
const situacionDe = (s) => {
    const fiscal = s.resultado_fiscal || {};
    const codigoFiscal = fiscal.errorCodigo || (fiscal.error ? fiscal.estado : null);
    const explicacion = fiscal.sunatDescription || fiscal.motivo || fiscal.errorMensaje || MENSAJES_FISCAL[codigoFiscal] || MENSAJES_SOLICITUD[codigoFiscal]
        || s.resultado_tecnico?.motivo || null;
    if (s.estado === 'APROBADA' || s.estado === 'EN_EJECUCION') {
        return { estado: 'EN_PROCESO', codigo: s.trabajo_estado || 'EN_TRAMITE', mensaje: s.tipo_operacion === 'EMITIR_NOTA_CREDITO'
            ? 'Nota de crédito autorizada; se espera la respuesta del proveedor.' : 'Anulación enviada; se espera la respuesta del proveedor.' };
    }
    if (s.estado === 'ERROR' && !['BLOQUEADA', 'RECHAZADA'].includes(s.trabajo_estado)) {
        return { estado: 'ERROR', codigo: codigoFiscal || s.ultimo_error_codigo || 'ERROR_PROVEEDOR', mensaje: explicacion || 'El proveedor no completó la operación. Puedes reintentar.' };
    }
    return { estado: 'REQUIERE_INTERVENCION', codigo: codigoFiscal || s.trabajo_estado || s.estado,
        mensaje: explicacion || `La solicitud ${s.id} terminó sin anular el certificado. Revísala en Solicitudes.` };
};

const ejecutarAnulacion = async (s, justificacion, user) => {
    const confirmaciones = { justificacion, confirmarAutoejecucion: true };
    if (s.estado === 'PENDIENTE_APROBACION') {
        const r = await solicitudes.aprobarYEjecutarAnulacionTotal(s.id, { version: s.version, ...confirmaciones, confirmarAutoaprobacion: true }, user);
        return r.ejecucionFallida ? { codigo: r.codigoError, mensaje: mensajeDe({ code: r.codigoError }).mensaje } : null;
    }
    await solicitudes.ejecutarAnulacionTotal(s.id, { ...confirmaciones, soloSincronizar: s.estado === 'EN_EJECUCION' }, user);
    return null;
};

/**
 * Reintento de una baja que falló: primero se consulta la que ya existe, porque pudo llegar al proveedor aunque no hubo
 * respuesta. Solo si el proveedor contesta que no la tiene registrada (sin ticket de SUNAT) se vuelve a enviar la misma.
 */
const recuperarBaja = async (doc, s, motivo, user) => {
    const { rows: [baja] } = await db.query('SELECT id, estado FROM fg_documento_anulacion WHERE facturacion_id = $1 ORDER BY id DESC LIMIT 1', [doc.facturacion_id]);
    if (!['ERROR', 'RECHAZADO'].includes(baja?.estado)) return;
    const consulta = await documentosElectronicos.consultarAnulacion(Number(doc.certificado_id), Number(baja.id), user);
    if (consulta.estado === 'RECHAZADO' && !consulta.ticketSunat) {
        await documentosElectronicos.generarAnulacion(Number(doc.certificado_id), { tipoDocumento: 'FACTURACION', motivo, solicitudId: s.id }, user,
            { reenviarAnulacionId: Number(baja.id) });
    }
};

/** Continúa la nota ya autorizada: el mismo trabajo fiscal, nunca otro. */
const continuarNota = async (s, justificacion, user) => {
    if (s.estado === 'PENDIENTE_APROBACION') {
        await solicitudes.aprobarYCoordinarEjecucion(s.id, { version: s.version, justificacion, confirmarAutoaprobacion: true }, user);
    } else if (['ERROR', 'RESULTADO_INCIERTO', 'PENDIENTE_SUNAT', 'ESPERANDO_COMPROBANTE'].includes(s.trabajo_estado)) {
        await db.query(`UPDATE fg_nota_credito_trabajo SET disponible_desde = CURRENT_TIMESTAMP, intentos = CASE WHEN estado = 'ERROR' THEN 0 ELSE intentos END,
            fecha_modificacion = CURRENT_TIMESTAMP WHERE id = $1 AND estado = $2`, [s.trabajo_id, s.trabajo_estado]);
    }
    await notasCreditoWorker.despertar();
};

/** Otra solicitud, nota o baja del mismo documento que no nació aquí. No se duplica ni se toma: se espera su resultado. */
const tramiteAjeno = async (doc) => {
    const { rows: [t] } = await db.query(`
        SELECT 'La solicitud ' || s.id || ' de este certificado sigue en trámite. Complétala o cancélala en Solicitudes y vuelve a intentar.' AS mensaje, 'SOLICITUD_INCOMPATIBLE_ACTIVA' AS codigo
        FROM fg_solicitud_operacion s WHERE s.estado = ANY($3) AND s.id IS DISTINCT FROM $4 AND (s.certificado_id = $1 OR s.facturacion_id = $2)
        UNION ALL SELECT 'El comprobante ya tiene la nota de crédito ' || COALESCE(n.nro_comprobante, n.id::text) || ' (' || n.estado || '). Revísala antes de continuar.', 'NOTA_CREDITO_YA_EXISTE'
        FROM fg_credito n WHERE n.facturacion_id = $2 AND n.estado NOT IN ('RECHAZADO', 'ERROR_DEFINITIVO')
        LIMIT 1`, [doc.certificado_id, doc.facturacion_id, ESTADOS_QUE_BLOQUEAN, doc.solicitud_id]);
    return t || null;
};

const claveSolicitud = (doc, via, ciclo) => uuidDe('fg-rectificacion', doc.rectificacion_id, doc.id, via, ciclo);
/** Solicitud que este mismo proceso creó y no alcanzó a anotar antes de un corte. */
const recuperarSolicitud = async (doc) => {
    const { rows: [s] } = await db.query('SELECT id FROM fg_solicitud_operacion WHERE idempotencia_clave = ANY($1::uuid[]) ORDER BY id DESC LIMIT 1',
        [['ANULACION', 'NOTA_CREDITO'].map((via) => claveSolicitud(doc, via, doc.solicitud_id ? doc.ciclo + 1 : doc.ciclo))]);
    return s ? Number(s.id) : null;
};
const crearSolicitud = async (doc, via, ciclo, motivo, user) => {
    const nota = via === 'NOTA_CREDITO';
    const entrada = { tipoOperacion: nota ? 'EMITIR_NOTA_CREDITO' : 'ANULAR_AMBOS', certificadoId: Number(doc.certificado_id), motivo: motivo.slice(0, 250),
        idempotenciaClave: claveSolicitud(doc, via, ciclo), ...(nota ? { datosPropuestos: { motivoCodigo: '01' } } : {}) };
    const { solicitud } = nota ? await solicitudes.crearAutorizacionNotaCredito(entrada, user) : await solicitudes.crearAnulacionTotal(entrada, user);
    return Number(solicitud.id);
};

const procesarDocumento = async (doc, rectificacion, user) => {
    const usuario = user.username;
    if (await resolverSiCorresponde(doc, usuario)) return 'RESUELTO';
    // SUNAT admite hasta 100 caracteres; el motivo completo queda en la rectificación.
    const motivo = `Rectificación de correlativos ${rectificacion.id}: ${rectificacion.motivo}`.slice(0, 100).trim();
    let actual = doc;
    try {
        let s = await leerSolicitud(doc.solicitud_id);
        if (doc.estado === 'PENDIENTE') await db.query('UPDATE fg_correlativo_rectificacion_documento SET intentos = intentos + 1 WHERE id = $1', [doc.id]);
        // Una solicitud del día anterior que nadie aprobó ya no puede anular: se cancela y corresponde nota de crédito.
        const [clasificacion] = await documentosDe(db, [{ certificado_id: doc.certificado_id, planta_key: doc.planta_key, numero: doc.numero_certificado, vigente: true }]);
        if (s?.estado === 'PENDIENTE_APROBACION' && s.tipo_operacion === 'ANULAR_AMBOS' && clasificacion.via === 'NOTA_CREDITO') {
            await solicitudes.cancelar(s.id, { version: s.version, comentario: 'Venció el día de emisión: corresponde nota de crédito.' }, user);
            s = { ...s, estado: 'CANCELADA' };
        }
        if (!s || ['CANCELADA', 'RECHAZADA'].includes(s.estado)) {
            if (clasificacion.via === 'MANUAL') {
                return (await guardarDocumento(doc, { estado: 'REQUIERE_INTERVENCION', via: 'MANUAL', codigo: clasificacion.codigo, mensaje: clasificacion.mensaje }, usuario)).estado;
            }
            const ciclo = s ? doc.ciclo + 1 : doc.ciclo;
            let solicitudId = await recuperarSolicitud(doc);
            const ajeno = solicitudId ? null : await tramiteAjeno(doc);
            if (ajeno) return (await guardarDocumento(doc, { estado: 'REQUIERE_INTERVENCION', ...ajeno }, usuario)).estado;
            solicitudId = solicitudId || await crearSolicitud(doc, clasificacion.via, ciclo, motivo, user);
            // Se anota antes de ejecutar: si el proceso se corta, se retoma esta misma solicitud.
            actual = { ...await guardarDocumento(doc, { estado: 'EN_PROCESO', via: clasificacion.via, solicitudId, ciclo, codigo: 'SOLICITUD_CREADA' }, usuario), solicitud_id: solicitudId };
            s = await leerSolicitud(solicitudId);
        }
        let fallo = null;
        // Una nota en cola la atiende su propio proceso; una anulación con error solo se repite cuando alguien lo pide.
        if (s.tipo_operacion === 'EMITIR_NOTA_CREDITO') {
            if (doc.estado === 'PENDIENTE' || s.estado === 'PENDIENTE_APROBACION') await continuarNota(s, motivo, user);
        } else if (s.estado !== 'COMPLETADA' && (doc.estado === 'PENDIENTE' || ['PENDIENTE_APROBACION', 'APROBADA', 'EN_EJECUCION'].includes(s.estado))) {
            if (doc.estado === 'PENDIENTE' && ['ERROR', 'REQUIERE_INTERVENCION'].includes(s.estado) && doc.facturacion_id) await recuperarBaja(doc, s, motivo, user);
            fallo = await ejecutarAnulacion(s, motivo, user);
        }
        s = await leerSolicitud(s.id);
        if (await resolverSiCorresponde(actual, usuario, respuestaDe(s))) return 'RESUELTO';
        const situacion = fallo ? { estado: 'ERROR', ...fallo } : situacionDe(s);
        return (await guardarDocumento(actual, { ...situacion, respuesta: respuestaDe(s) }, usuario)).estado;
    } catch (error) {
        if (!error?.statusCode) console.error('[FAREGAS] Rectificación de correlativos:', error);
        if (await resolverSiCorresponde(actual, usuario)) return 'RESUELTO';
        return (await guardarDocumento(actual, { estado: 'ERROR', ...mensajeDe(error) }, usuario)).estado;
    }
};

// --- Proceso por lotes ------------------------------------------------------------------------------------

const cargar = async (id, plantas) => {
    await exigirInstalado();
    const { rows: [r] } = await db.query(`SELECT r.* FROM fg_correlativo_rectificacion r WHERE r.id = $1
        AND NOT EXISTS (SELECT 1 FROM fg_correlativo_rectificacion_tramo t WHERE t.rectificacion_id = r.id AND t.planta_key IS NOT NULL AND NOT (t.planta_key = ANY($2)))`,
    [/^\d{1,15}$/.test(String(id)) ? id : 0, plantas.map((p) => String(p.key))]);
    if (!r) throw errorNegocio('RECTIFICACION_NO_ENCONTRADA', 404);
    return r;
};

const progreso = async (id) => {
    const { rows } = await db.query('SELECT estado, count(*)::int AS n FROM fg_correlativo_rectificacion_documento WHERE rectificacion_id = $1 GROUP BY estado', [id]);
    const de = (estado) => rows.find((r) => r.estado === estado)?.n || 0;
    return { total: suma(rows, 'n'), resueltos: de('RESUELTO'), pendientes: de('PENDIENTE'), enProceso: de('EN_PROCESO'), errores: de('ERROR'),
        intervencion: de('REQUIERE_INTERVENCION') };
};

/**
 * Procesa un lote y devuelve el avance. Se puede llamar las veces que haga falta, también después de un corte: cada documento
 * se retoma desde su estado real. Con `reintentar` vuelve a intentar los que fallaron o esperaban intervención.
 */
const procesar = async (id, { reintentar = false, documentoId = null } = {}, { plantas, user }) => {
    const r = await cargar(id, plantas);
    if (r.estado === 'COMPLETADA') return { estado: 'COMPLETADA', progreso: await progreso(r.id), procesados: 0 };
    const token = randomUUID();
    const tomar = `UPDATE fg_correlativo_rectificacion SET proceso_token = $2, proceso_hasta = clock_timestamp() + interval '3 minutes', actualizada_en = clock_timestamp()
        WHERE id = $1 AND estado = 'EN_PROCESO' AND`;
    if (!(await db.query(`${tomar} (proceso_hasta IS NULL OR proceso_hasta < clock_timestamp())`, [r.id, token])).rowCount) throw errorNegocio('RECTIFICACION_EN_CURSO');
    const usuario = user.username;
    let procesados = 0;
    let error = null;
    try {
        if (reintentar) {
            const { rowCount } = await db.query(`UPDATE fg_correlativo_rectificacion_documento SET estado = 'PENDIENTE', actualizado_en = clock_timestamp()
                WHERE rectificacion_id = $1 AND estado IN ('ERROR', 'REQUIERE_INTERVENCION') AND ($2::bigint IS NULL OR id = $2)`, [r.id, documentoId]);
            if (rowCount) await registrarEvento(db, r.id, 'REINTENTO', usuario, { detalle: `${rowCount} documentos`, datos: { documentoId } });
        }
        const limite = Date.now() + TIEMPO_LOTE_MS;
        const { rows: lote } = await db.query(`SELECT * FROM fg_correlativo_rectificacion_documento WHERE rectificacion_id = $1
              AND (estado = 'PENDIENTE' OR (estado = 'EN_PROCESO' AND actualizado_en < clock_timestamp() - make_interval(secs => $3)))
            ORDER BY estado = 'PENDIENTE' DESC, actualizado_en, id LIMIT $2`, [r.id, LOTE, ESPERA_CONSULTA_SEGUNDOS]);
        for (const doc of lote) {
            if (Date.now() > limite) break;
            // Si otro proceso tomó la operación porque este demoró demasiado, se deja de trabajar.
            if (!(await db.query(`${tomar} proceso_token = $2`, [r.id, token])).rowCount) break;
            await procesarDocumento(doc, r, user);
            procesados += 1;
        }
        const avance = await progreso(r.id);
        if (avance.resueltos === avance.total) {
            await completar(r.id, usuario);
        }
    } catch (fallo) {
        error = mensajeDe(fallo);
        await registrarEvento(db, r.id, 'ERROR', usuario, { detalle: error.mensaje, datos: { codigo: error.codigo } });
        if (!fallo?.statusCode) console.error('[FAREGAS] Rectificación de correlativos:', fallo);
    } finally {
        await db.query(`UPDATE fg_correlativo_rectificacion SET proceso_token = NULL, proceso_hasta = NULL, error_codigo = $3, error_mensaje = $4,
            actualizada_en = clock_timestamp() WHERE id = $1 AND proceso_token = $2`, [r.id, token, error?.codigo || null, error?.mensaje || null]);
    }
    const { rows: [final] } = await db.query('SELECT estado FROM fg_correlativo_rectificacion WHERE id = $1', [r.id]);
    return { estado: final.estado, progreso: await progreso(r.id), procesados, error, completadaAhora: final.estado === 'COMPLETADA' };
};

// --- Consultas -----------------------------------------------------------------------------------------------

const mapear = (r) => ({ id: Number(r.id), serie: r.serie, tipoCertificado: r.tipo_certificado_clave, original: { desde: Number(r.original_desde), hasta: Number(r.original_hasta) },
    nuevo: { desde: Number(r.nuevo_desde), hasta: Number(r.nuevo_hasta) }, destino: r.destino, motivo: r.motivo, estado: r.estado, error: r.error_mensaje, usuario: r.usuario,
    creadaEn: r.creada_en, completadaPor: r.completada_por, completadaEn: r.completada_en });

const listar = async ({ plantas }) => {
    await exigirInstalado();
    const { rows } = await db.query(`SELECT r.*, (SELECT count(*)::int FROM fg_correlativo_rectificacion_documento d WHERE d.rectificacion_id = r.id) AS documentos,
            (SELECT count(*)::int FROM fg_correlativo_rectificacion_documento d WHERE d.rectificacion_id = r.id AND d.estado = 'RESUELTO') AS resueltos,
            COALESCE((SELECT string_agg(DISTINCT p.nombre, ', ') FROM fg_correlativo_rectificacion_tramo t JOIN fg_planta p ON p.key = t.planta_key
                WHERE t.rectificacion_id = r.id), 'Almacén central') AS sedes
        FROM fg_correlativo_rectificacion r WHERE NOT EXISTS (SELECT 1 FROM fg_correlativo_rectificacion_tramo t
            WHERE t.rectificacion_id = r.id AND t.planta_key IS NOT NULL AND NOT (t.planta_key = ANY($1)))
        ORDER BY r.estado = 'EN_PROCESO' DESC, r.id DESC LIMIT 200`, [plantas.map((p) => String(p.key))]);
    return rows.map((r) => ({ ...mapear(r), documentos: r.documentos, resueltos: r.resueltos, sedes: r.sedes }));
};

const detalle = async (id, { plantas }) => {
    const r = await cargar(id, plantas);
    const [{ rows: tramos }, { rows: documentos }, { rows: eventos }, { rows: movimientos }, avance] = await Promise.all([
        db.query(`SELECT t.planta_key AS "plantaKey", COALESCE(p.nombre, 'Almacén central') AS sede, t.numero_desde::float8 AS desde, t.numero_hasta::float8 AS hasta,
                t.consumidos::float8 AS consumidos, t.retirados::float8 AS retirados, n.rango_inicio::float8 AS "nuevoDesde", n.rango_fin::float8 AS "nuevoHasta"
            FROM fg_correlativo_rectificacion_tramo t LEFT JOIN fg_planta p ON p.key = t.planta_key
            LEFT JOIN fg_correlativo_certificado_sede n ON n.id = t.nuevo_rango_id WHERE t.rectificacion_id = $1 ORDER BY t.numero_desde`, [r.id]),
        db.query(`SELECT d.id::float8 AS id, d.certificado_id::float8 AS "certificadoId", d.numero_certificado AS numero, p.nombre AS sede, d.nro_comprobante AS comprobante,
                d.via, d.estado, d.solicitud_id::float8 AS "solicitudId", d.intentos, d.codigo, d.mensaje, d.actualizado_en AS "actualizadoEn",
                d.respuesta->'resultadoFiscal'->>'nroComprobante' AS "notaCredito"
            FROM fg_correlativo_rectificacion_documento d JOIN fg_planta p ON p.key = d.planta_key WHERE d.rectificacion_id = $1 ORDER BY d.id`, [r.id]),
        db.query(`SELECT e.id::float8 AS id, e.evento, e.detalle, d.numero_certificado AS numero, e.usuario, e.registrado_en AS "registradoEn"
            FROM fg_correlativo_rectificacion_evento e LEFT JOIN fg_correlativo_rectificacion_documento d ON d.id = e.documento_id
            WHERE e.rectificacion_id = $1 ORDER BY e.id DESC LIMIT 500`, [r.id]),
        db.query(`SELECT * FROM (
                SELECT m.registrado_en AS "registradoEn", 'Almacén central' AS lugar, m.tipo, m.entrada::float8 AS entrada, m.salida::float8 AS salida,
                    m.saldo_posterior::float8 AS saldo, m.numero_desde::float8 AS desde, m.numero_hasta::float8 AS hasta, m.usuario
                FROM fg_almacen_central_movimiento m WHERE m.rectificacion_id = $1
                UNION ALL SELECT m.registrado_en, p.nombre, m.tipo, m.entrada::float8, m.salida::float8, m.saldo_posterior::float8, m.numero_desde::float8, m.numero_hasta::float8, m.usuario
                FROM fg_correlativo_movimiento m JOIN fg_planta p ON p.key = m.planta_key WHERE m.rectificacion_id = $1
                    OR m.rango_id IN (SELECT nuevo_rango_id FROM fg_correlativo_rectificacion_tramo WHERE rectificacion_id = $1) AND m.tipo = 'RECEPCION') x
            ORDER BY "registradoEn"`, [r.id]),
        progreso(r.id)
    ]);
    return { ...mapear(r), vistaPrevia: r.vista_previa, tramos, documentos, eventos, movimientos, progreso: avance };
};

module.exports = { PERMISO, MENSAJES, instalado, vistaPrevia, iniciar, procesar, listar, detalle, _private: { uuidDe, clasificar } };

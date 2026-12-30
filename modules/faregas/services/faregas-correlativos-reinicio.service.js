const { randomUUID } = require('node:crypto');
const kardex = require('./faregas-correlativos-kardex.service');
const sedeRangos = require('./faregas-correlativos-sede.service');

/**
 * Reinicio controlado del inventario operativo de correlativos DG, hojas y stickers.
 *
 * - Simulación por defecto: transacción READ ONLY que termina en ROLLBACK.
 * - Ejecución: una sola transacción. Ante cualquier error, o si una validación posterior falla, ROLLBACK.
 * - Nunca borra filas (la base lo impide). Las recepciones sin uso se anulan con compensación; las usadas se cierran;
 *   todas quedan archivadas. Las hojas y los stickers sobrantes salen con un ajuste. El kardex conserva todo.
 * - No toca certificados, pagos, comprobantes, notas de crédito ni series tributarias: se cuentan antes y después.
 * - No corre si hay reservas activas o pendientes, ni cobros sin emitir: dejar el saldo en cero los rompería.
 */

const { MIXTO } = kardex;
const { insertarMovimiento, cerrarBloqueado, contarInutilizados, estaAnulado, devolverAlCentral } = kardex._interno;
const USUARIO = 'REINICIO_CONTROLADO';

// Registros que el reinicio jamás modifica. Se comparan antes y después.
const PROTEGIDOS = ['fg_certificado', 'fg_certificado_version', 'fg_certificado_numero', 'fg_certificado_duplicado',
    'fg_certificado_reemplazo', 'fg_orden_pago', 'fg_pago', 'fg_pago_devolucion', 'fg_facturacion', 'fg_documento_anulacion',
    'fg_nota_credito_trabajo', 'fg_serie_comprobante'];
// Además del total, una huella completa: sus contadores no pueden moverse.
const CON_HUELLA = ['fg_serie_comprobante'];

const existe = async (client, tabla) => (await client.query('SELECT to_regclass($1) IS NOT NULL AS ok', [`public.${tabla}`])).rows[0].ok;

const fotografiarProtegidos = async (client) => {
    const foto = {};
    for (const tabla of PROTEGIDOS) {
        if (!await existe(client, tabla)) continue;
        const huella = CON_HUELLA.includes(tabla) ? `, md5(COALESCE(string_agg(t::text, '|' ORDER BY t::text), '')) AS huella` : '';
        const { rows: [fila] } = await client.query(`SELECT COUNT(*)::bigint::text AS total${huella} FROM public.${tabla} t`);
        foto[tabla] = fila;
    }
    return foto;
};

const destino = async (client) => (await client.query(`SELECT current_database() AS base, COALESCE(host(inet_server_addr()), 'socket') AS servidor,
    inet_server_port() AS puerto, current_user AS usuario, to_char(CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima', 'YYYYMMDD') AS fecha`)).rows[0];

/** Frase que debe escribirse para ejecutar. Nombra la base y el servidor, así no sirve para otro destino ni otro día. */
const fraseConfirmacion = (d) => `REINICIAR ${d.base}@${d.servidor}:${d.puerto} ${d.fecha}`;

const numerosUsados = async (client, rango) => {
    const tabla = await existe(client, 'fg_certificado_numero')
        ? 'fg_certificado_numero' : '(SELECT id AS certificado_id, planta_key, numero_certificado AS numero, ciclo_correlativo AS ciclo FROM fg_certificado) n';
    const { rows: [{ total }] } = await client.query(`SELECT COUNT(DISTINCT certificado_id)::int AS total FROM ${tabla}
        WHERE planta_key = $1 AND ($4::text IS NULL OR (split_part(numero, '-', 2) = $4 AND ciclo = $5))
          AND CASE WHEN split_part(numero, '-', 3) ~ '^[0-9]{1,15}$' THEN split_part(numero, '-', 3)::bigint END BETWEEN $2 AND $3`,
    [rango.planta_key, rango.rango_inicio, rango.rango_fin, rango.codigo_dg, rango.ciclo ?? 1]);
    return total;
};

/** Qué se hará con cada rango. Solo lee. */
const clasificarRango = async (client, rango) => {
    const entregados = Math.max(0, Number(rango.numero_actual) - Number(rango.rango_inicio) + 1);
    const inutilizados = await contarInutilizados(client, rango);
    const restantes = Math.max(0, Number(rango.rango_fin) - Number(rango.numero_actual) - inutilizados);
    const certificados = await numerosUsados(client, rango);
    const base = { id: Number(rango.id), sede: rango.planta_key, serie: rango.codigo_dg || MIXTO, estado: rango.estado,
        desde: Number(rango.rango_inicio), hasta: Number(rango.rango_fin), entregados, inutilizados, restantes, certificados };
    if (rango.archivado_en) return { ...base, accion: 'NINGUNA', clase: 'YA_ARCHIVADO' };
    if (await estaAnulado(client, rango)) return { ...base, accion: 'ARCHIVAR', clase: 'ANULADO' };
    if (['AGOTADO', 'CERRADO'].includes(rango.estado) || restantes === 0) return { ...base, accion: 'ARCHIVAR', clase: 'TERMINADO' };
    if (!entregados && !inutilizados && !certificados) {
        return { ...base, accion: rango.codigo_dg ? 'ANULAR_Y_ARCHIVAR' : 'CERRAR_Y_ARCHIVAR', clase: 'SIN_USO' };
    }
    return { ...base, accion: 'CERRAR_Y_ARCHIVAR', clase: 'USADO' };
};

const diagnosticar = async (client) => {
    if (!await kardex.instalado(client)) throw kardex.errorNegocio('KARDEX_NO_INSTALADO', 503);
    if (!await kardex.reemplazosInstalados(client)) throw kardex.errorNegocio('REEMPLAZOS_NO_INSTALADOS', 503);
    const { rows: rangos } = await client.query('SELECT * FROM fg_correlativo_certificado_sede ORDER BY planta_key, codigo_dg NULLS FIRST, rango_inicio, id');
    const plan = [];
    for (const rango of rangos) plan.push(await clasificarRango(client, rango));
    const { rows: reservas } = await client.query(`SELECT planta_key AS sede, serie, estado, origen, COUNT(*)::int AS total
        FROM fg_correlativo_reserva WHERE estado IN ('ACTIVA', 'PENDIENTE') GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4`);
    const sedes = [...new Set([...rangos.map((r) => r.planta_key),
        ...(await client.query('SELECT planta_key FROM fg_correlativo_sede_config')).rows.map((r) => r.planta_key)])].sort();
    const cobrosSinEmitir = [];
    for (const sede of sedes) {
        const { rows } = await client.query(`${kardex.SIN_RESERVA_SQL} ORDER BY c.id`, [sede]);
        if (rows.length) cobrosSinEmitir.push({ sede, certificados: rows.map((r) => Number(r.id)) });
    }
    const { rows: saldos } = await client.query(`SELECT planta_key AS sede, serie, recurso, saldo::bigint::text AS saldo
        FROM fg_correlativo_saldo WHERE saldo <> 0 ORDER BY 1, 2, 3`);
    const { rows: [material] } = await client.query(`SELECT COUNT(*)::int AS pendientes FROM fg_correlativo_material_pendiente
        WHERE conciliado_en IS NULL`);
    const { rows: dependencias } = await client.query(`SELECT conrelid::regclass::text AS tabla, conname AS restriccion
        FROM pg_constraint WHERE contype = 'f' AND confrelid = 'public.fg_correlativo_certificado_sede'::regclass ORDER BY 1, 2`);
    const bloqueos = [
        ...reservas.map((r) => ({ codigo: 'RESERVA_VIGENTE', ...r })),
        ...cobrosSinEmitir.map((c) => ({ codigo: 'COBRO_SIN_EMITIR', ...c }))
    ];
    const resumen = plan.reduce((acc, r) => ({ ...acc, [r.clase]: (acc[r.clase] || 0) + 1 }), {});
    return { rangos: plan, resumen, reservas, cobrosSinEmitir, saldos, materialPorConciliar: material.pendientes, dependencias,
        hojasYStickers: saldos.filter((s) => s.recurso !== 'CORRELATIVO'), bloqueos, ejecutable: bloqueos.length === 0 };
};

const ejecutarPlan = async (client, diagnostico, motivo) => {
    const sedes = [...new Set(diagnostico.rangos.map((r) => r.sede))].sort();
    for (const sede of sedes) await sedeRangos.bloquearSede(client, sede);
    for (const paso of diagnostico.rangos) {
        if (paso.accion === 'NINGUNA') continue;
        const { rows: [rango] } = await client.query('SELECT * FROM fg_correlativo_certificado_sede WHERE id = $1 FOR UPDATE', [paso.id]);
        if (paso.accion === 'ANULAR_Y_ARCHIVAR') {
            const { rows: [m] } = await client.query(`SELECT * FROM fg_correlativo_movimiento WHERE rango_id = $1 AND tipo = 'RECEPCION'
                AND recurso = 'CORRELATIVO' ORDER BY id LIMIT 1`, [rango.id]);
            if (m) {
                await insertarMovimiento(client, { clave: `COMP|${m.id}`, plantaKey: m.planta_key, serie: m.serie, recurso: 'CORRELATIVO',
                    tipo: 'COMPENSACION', salida: m.entrada, rangoId: rango.id, desde: m.numero_desde, hasta: m.numero_hasta,
                    origenId: m.id, motivo, usuario: USUARIO });
            }
            await client.query(`UPDATE fg_correlativo_certificado_sede SET estado = 'ANULADO', fecha_cierre = CURRENT_TIMESTAMP,
                fecha_modificacion = CURRENT_TIMESTAMP WHERE id = $1`, [rango.id]);
            // Sin esto, los números sin usar no podrían volver a distribuirse a ninguna sede.
            if (m) await devolverAlCentral(client, m, randomUUID(), motivo, USUARIO);
        } else if (paso.accion === 'CERRAR_Y_ARCHIVAR' && ['VIGENTE', 'ACTIVO'].includes(rango.estado)) {
            if (!rango.codigo_dg && await kardex.modoSede(client, rango.planta_key) !== 'POR_TIPO' && paso.restantes > 0) {
                // Sin activar, el mixto no figura en el kardex: se asienta lo que le queda para que su cierre quede registrado.
                await insertarMovimiento(client, { clave: `RIN|${rango.id}`, plantaKey: rango.planta_key, serie: MIXTO, recurso: 'CORRELATIVO',
                    tipo: 'SALDO_INICIAL', entrada: paso.restantes, rangoId: rango.id, desde: Number(rango.numero_actual) + 1,
                    hasta: rango.rango_fin, motivo, usuario: USUARIO });
            }
            await cerrarBloqueado(client, rango, motivo, USUARIO, 'RIC');
        }
        await client.query(`UPDATE fg_correlativo_certificado_sede SET
            estado = CASE WHEN estado IN ('VIGENTE', 'ACTIVO') THEN 'CERRADO' ELSE estado END,
            fecha_cierre = COALESCE(fecha_cierre, CURRENT_TIMESTAMP),
            archivado_en = clock_timestamp(), archivado_por = $2, archivado_motivo = $3, fecha_modificacion = CURRENT_TIMESTAMP
            WHERE id = $1 AND archivado_en IS NULL`, [rango.id, USUARIO, motivo]);
    }
    // Hojas y stickers no dependen de un rango: lo que quede sale con un ajuste trazable.
    const { rows: fisicos } = await client.query(`SELECT planta_key, serie, recurso, saldo FROM fg_correlativo_saldo
        WHERE recurso IN ('HOJA', 'STICKER') AND saldo > 0 ORDER BY 1, 2, 3`);
    for (const f of fisicos) {
        await insertarMovimiento(client, { clave: `RIA|${f.planta_key}|${f.serie}|${f.recurso}|${Date.now()}`, plantaKey: f.planta_key,
            serie: f.serie, recurso: f.recurso, tipo: 'AJUSTE', salida: Number(f.saldo), motivo, usuario: USUARIO });
    }
    // Un saldo en cero no debe disparar avisos de "agotado" por el propio reinicio. La próxima recepción abre un ciclo nuevo.
    await client.query("UPDATE fg_correlativo_saldo SET nivel_alertado = 'ROJO'");
};

const validarResultado = async (client, antes) => {
    const errores = [];
    const { rows: saldos } = await client.query('SELECT planta_key, serie, recurso, saldo FROM fg_correlativo_saldo WHERE saldo <> 0');
    if (saldos.length) errores.push({ codigo: 'SALDO_NO_CERO', saldos });
    const { rows: abiertos } = await client.query(`SELECT id FROM fg_correlativo_certificado_sede
        WHERE archivado_en IS NULL OR estado IN ('VIGENTE', 'ACTIVO')`);
    if (abiertos.length) errores.push({ codigo: 'RANGOS_SIN_RETIRAR', ids: abiertos.map((r) => Number(r.id)) });
    const despues = await fotografiarProtegidos(client);
    const alterados = Object.keys(antes).filter((t) => JSON.stringify(antes[t]) !== JSON.stringify(despues[t]));
    if (alterados.length) errores.push({ codigo: 'REGISTROS_PROTEGIDOS_ALTERADOS', tablas: alterados });
    return { errores, protegidos: despues };
};

/**
 * @param client  conexión pg ya abierta, sin transacción en curso.
 * @param opciones.ejecutar  false (por defecto) solo simula.
 * @param opciones.confirmacion  la frase exacta de `fraseConfirmacion` para el destino conectado.
 * @param opciones.ensayo  ejecuta todo y valida, pero termina en ROLLBACK.
 */
const reiniciar = async (client, { ejecutar = false, confirmacion = '', ensayo = false, motivo = 'Reinicio controlado del inventario de correlativos' } = {}) => {
    const objetivo = await destino(client);
    const frase = fraseConfirmacion(objetivo);
    if (!ejecutar) {
        await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        try {
            const diagnostico = await diagnosticar(client);
            return { modo: 'SIMULACION', destino: objetivo, fraseConfirmacion: frase, protegidos: await fotografiarProtegidos(client), ...diagnostico };
        } finally {
            await client.query('ROLLBACK');
        }
    }
    if (confirmacion !== frase) throw Object.assign(new Error('CONFIRMACION_INVALIDA'), { code: 'CONFIRMACION_INVALIDA', esperada: frase });
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL SERIALIZABLE');
    try {
        await client.query("SET LOCAL lock_timeout = '5s'");
        const antes = await fotografiarProtegidos(client);
        const diagnostico = await diagnosticar(client);
        if (!diagnostico.ejecutable) {
            throw Object.assign(new Error('REINICIO_BLOQUEADO'), { code: 'REINICIO_BLOQUEADO', bloqueos: diagnostico.bloqueos });
        }
        await ejecutarPlan(client, diagnostico, String(motivo).slice(0, 400));
        const { errores, protegidos } = await validarResultado(client, antes);
        if (errores.length) throw Object.assign(new Error('VALIDACION_POSTERIOR_FALLIDA'), { code: 'VALIDACION_POSTERIOR_FALLIDA', errores });
        await client.query(ensayo ? 'ROLLBACK' : 'COMMIT');
        return { modo: ensayo ? 'ENSAYO_REVERTIDO' : 'EJECUTADO', destino: objetivo, ...diagnostico, protegidos, protegidosAntes: antes };
    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
    }
};

module.exports = { reiniciar, fraseConfirmacion, PROTEGIDOS, _private: { clasificarRango, diagnosticar } };

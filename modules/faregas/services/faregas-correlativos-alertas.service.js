const db = require('../../../config/database');
const kardex = require('./faregas-correlativos-kardex.service');
const sedeRangos = require('./faregas-correlativos-sede.service');
const notificaciones = require('./faregas-notificaciones.service');
const { PERMISO_ACCESO_GLOBAL_SEDES } = require('./faregas-acceso-sedes.service');

/**
 * Proceso interno de correlativos. Cada minuto entrega las alertas pendientes y concilia las reservas.
 * No depende del cron general ni de NubeFact, no hace llamadas externas y trabaja en transacciones cortas
 * que ceden ante la operación (SKIP LOCKED). Varias instancias pueden ejecutarlo a la vez.
 */

const PERMISO_NOTIFICACION = 'FAREGAS_NOTIFICACION_CORRELATIVOS_RECIBIR';
const TIPO_NOTIFICACION = 'CORRELATIVO_STOCK';
const TIPO_RECEPCION = 'CORRELATIVO_RECEPCION';
const INTERVALO_MS = 60000;
const LOTE = 20;
const USUARIO = 'SISTEMA';
const TEXTOS = {
    CORRELATIVO: 'correlativos',
    HOJA: 'hojas',
    STICKER: 'stickers'
};
const nombreSerie = (serie, tipo) => serie === kardex.MIXTO ? 'Rango mixto' : `DG-${serie} ${tipo || ''}`.trim();

const destinatarios = async (executor, plantaKey) => (await executor.query(`
    SELECT DISTINCT u.username FROM fg_usuario u
    JOIN fg_perfil_permiso pp ON pp.perfil_clave = u.perfil_id AND pp.permiso_clave = $2
    JOIN fg_permiso p ON p.clave = pp.permiso_clave AND p.activo
    WHERE u.estado AND (
        EXISTS (SELECT 1 FROM fg_perfil_permiso g JOIN fg_permiso gp ON gp.clave = g.permiso_clave AND gp.activo
            WHERE g.perfil_clave = u.perfil_id AND g.permiso_clave = $3)
        OR EXISTS (SELECT 1 FROM fg_usuario_planta up
            JOIN fg_perfil_planta f ON f.planta_key = up.plantas_key AND f.perfil_clave = u.perfil_id
            WHERE up.usuario_username = u.username AND up.plantas_key = $1))
`, [plantaKey, PERMISO_NOTIFICACION, PERMISO_ACCESO_GLOBAL_SEDES])).rows.map((fila) => fila.username);

/** 1, 2, 4… minutos, con tope de una hora. Una alerta nunca se descarta. */
const esperaMinutos = (intentos) => Math.min(60, 2 ** Math.min(intentos, 6));

const entregarUna = () => kardex.enTransaccion(async (client) => {
    const { rows: [alerta] } = await client.query(`
        SELECT a.*, p.nombre AS sede, p.empresa_key, t.nombre AS tipo, s.ciclo AS ciclo_actual
        FROM fg_correlativo_alerta a JOIN fg_planta p ON p.key = a.planta_key
        JOIN fg_correlativo_saldo s ON s.planta_key = a.planta_key AND s.serie = a.serie AND s.recurso = a.recurso
        LEFT JOIN fg_tipo_certificado t ON t.codigo = a.serie
        WHERE a.estado = 'PENDIENTE' AND a.proximo_intento <= clock_timestamp()
        ORDER BY a.proximo_intento, a.id LIMIT 1 FOR UPDATE OF a SKIP LOCKED`);
    if (!alerta) return null;
    if (alerta.ciclo !== alerta.ciclo_actual) {
        // Ya hubo una reposición: avisar ahora del nivel anterior confundiría.
        await client.query("UPDATE fg_correlativo_alerta SET estado = 'OBSOLETA' WHERE id = $1", [alerta.id]);
        return { enviada: false };
    }
    let error = null;
    let notificacionId = null;
    await client.query('SAVEPOINT sp_alerta');
    try {
        const usuarios = await destinatarios(client, alerta.planta_key);
        if (!usuarios.length) error = 'SIN_DESTINATARIOS';
        else {
            const recurso = TEXTOS[alerta.recurso];
            const saldoHojas = alerta.recurso === 'HOJA';
            // Rojo va de 0 a 19 hojas: solo se dice "sin" cuando de verdad no queda nada.
            const agotado = alerta.nivel === 'ROJO' && Number(alerta.disponibles) <= 0;
            notificacionId = await notificaciones.crear(client, {
                eventoClave: `CORRELATIVO_STOCK_${alerta.id}`,
                tipo: TIPO_NOTIFICACION,
                titulo: agotado ? `Sin ${recurso} disponibles` : `Stock ${alerta.nivel === 'ROJO' ? 'crítico' : 'bajo'} de ${recurso}`,
                mensaje: `${nombreSerie(alerta.serie, alerta.tipo)} · ${alerta.sede}\n${agotado
                    ? 'Registrar una recepción para continuar.'
                    : saldoHojas ? `${alerta.disponibles} hojas disponibles.` : `Alcanza para ${alerta.disponibles} certificados.`}`,
                plantaKey: alerta.planta_key,
                empresaKey: alerta.empresa_key,
                entidadTipo: 'CORRELATIVO',
                entidadId: Number(alerta.id),
                // Abre la tarjeta de esa sede y tipo. La pantalla y la API vuelven a comprobar el acceso.
                destinoNavegacion: `/faregas/configuracion?tab=correlativos&sede=${encodeURIComponent(alerta.planta_key)}&serie=${encodeURIComponent(alerta.serie)}`
            }, usuarios);
            if (!notificacionId) error = 'NOTIFICACION_NO_CREADA';
        }
        await client.query('RELEASE SAVEPOINT sp_alerta');
    } catch (fallo) {
        await client.query('ROLLBACK TO SAVEPOINT sp_alerta');
        error = String(fallo.code || 'ERROR_INTERNO').slice(0, 80);
    }
    if (error) {
        await client.query(`UPDATE fg_correlativo_alerta SET intentos = intentos + 1, ultimo_error = $2,
            proximo_intento = clock_timestamp() + make_interval(mins => $3) WHERE id = $1`, [alerta.id, error, esperaMinutos(alerta.intentos)]);
        return { enviada: false };
    }
    await client.query(`UPDATE fg_correlativo_alerta SET estado = 'ENVIADA', intentos = intentos + 1, ultimo_error = NULL,
        notificacion_id = $2, enviada_en = clock_timestamp() WHERE id = $1`, [alerta.id, notificacionId]);
    return { enviada: true, notificacionId };
});

/** Aviso de una recepción ya confirmada. Informa a quienes siguen el stock de la sede; nunca afecta a la recepción. */
const avisarRecepcion = async (recepcion, sede, usuario) => {
    const detalle = [
        recepcion.correlativos ? `${recepcion.correlativos} correlativos` : null,
        recepcion.hojas ? `${recepcion.hojas} hojas` : null,
        recepcion.stickers ? `${recepcion.stickers} stickers` : null
    ].filter(Boolean).join(', ');
    if (!recepcion.id || !detalle) return null;
    const notificacionId = await kardex.enTransaccion(async (client) => {
        const usuarios = await destinatarios(client, sede.key);
        if (!usuarios.length) return null;
        const { rows: [tipo] } = await client.query('SELECT nombre FROM fg_tipo_certificado WHERE codigo = $1', [recepcion.serie]);
        return notificaciones.crear(client, {
            eventoClave: `CORRELATIVO_RECEPCION_${recepcion.id}`,
            tipo: TIPO_RECEPCION,
            titulo: 'Recepción registrada',
            mensaje: `${nombreSerie(recepcion.serie, tipo?.nombre)} · ${sede.nombre}\nRecibido: ${detalle}.`,
            plantaKey: sede.key,
            empresaKey: sede.empresa_key,
            entidadTipo: 'CORRELATIVO_RECEPCION',
            entidadId: Number(recepcion.id),
            destinoNavegacion: `/faregas/configuracion?tab=correlativos&sede=${encodeURIComponent(sede.key)}&serie=${encodeURIComponent(recepcion.serie)}`,
            creadoPor: usuario
        }, usuarios);
    });
    if (notificacionId) await notificaciones.emitirNotificacionActualizada(notificacionId);
    return notificacionId;
};

const entregarPendientes = async () => {
    let enviadas = 0;
    for (let i = 0; i < LOTE; i += 1) {
        const resultado = await entregarUna();
        if (!resultado) break;
        if (resultado.enviada) {
            enviadas += 1;
            await notificaciones.emitirNotificacionActualizada(resultado.notificacionId);
        }
    }
    return enviadas;
};

/** Cada certificado en su propia transacción; si alguien lo está usando se atiende en la siguiente vuelta. */
const porCertificado = async (ids, tarea) => {
    let hechos = 0;
    for (const id of ids) {
        hechos += await kardex.enTransaccion(async (client) => {
            const { rowCount } = await client.query('SELECT 1 FROM fg_certificado WHERE id = $1 FOR UPDATE SKIP LOCKED', [id]);
            return rowCount && await tarea(client, id) ? 1 : 0;
        });
    }
    return hechos;
};

/** Sedes con recepciones por tipo que todavía emiten con el mecanismo anterior: se activan solas. */
const activarPendientes = async () => {
    const { rows } = await db.query(`SELECT DISTINCT r.planta_key FROM fg_correlativo_certificado_sede r
        WHERE r.codigo_dg IS NOT NULL AND r.estado = 'VIGENTE' AND r.numero_actual < r.rango_fin
          AND NOT EXISTS (SELECT 1 FROM fg_correlativo_sede_config s WHERE s.planta_key = r.planta_key)`);
    let activadas = 0;
    for (const { planta_key: plantaKey } of rows) {
        activadas += await kardex.enTransaccion(async (client) => {
            await sedeRangos.bloquearSede(client, plantaKey);
            return await kardex.activarSiCorresponde(client, plantaKey, USUARIO, 'Activación automática por recepción por tipo') ? 1 : 0;
        });
    }
    return activadas;
};

const conciliar = async () => {
    await activarPendientes();
    const { rows: sedes } = await db.query("SELECT planta_key FROM fg_correlativo_sede_config WHERE modo = 'POR_TIPO'");
    const resultado = { recuperadas: 0, liberadas: 0 };
    for (const { planta_key: plantaKey } of sedes) {
        // Cobros confirmados justo mientras se activaba la sede.
        const { rows: faltantes } = await db.query(`${kardex.SIN_RESERVA_SQL} ORDER BY c.id LIMIT 50`, [plantaKey]);
        resultado.recuperadas += await porCertificado(faltantes.map((f) => f.id), (client, id) => kardex.reservar(client, id, {
            usuario: USUARIO, origen: 'CONCILIACION', permitirPendiente: true
        }));
        const { rows: liberables } = await db.query(`
            SELECT c.id FROM fg_correlativo_reserva r JOIN fg_certificado c ON c.id = r.certificado_id
            WHERE r.planta_key = $1 AND r.estado IN ('ACTIVA', 'PENDIENTE') AND r.duplicado_id IS NULL
              AND (c.estado = 'ANULADO' OR ${kardex.VENCIDO_SQL}) AND NOT (${kardex.OBLIGACIONES_SQL})
            ORDER BY c.id LIMIT 50`, [plantaKey]);
        resultado.liberadas += await porCertificado(liberables.map((f) => f.id),
            (client, id) => kardex.liberarSiCorresponde(client, id, 'VENCIDA_O_ANULADA_SIN_COBRO', USUARIO));
        // Un duplicado anulado, o cuyo certificado se anuló, ya no se va a emitir.
        const { rows: duplicados } = await db.query(`
            SELECT r.duplicado_id, r.certificado_id FROM fg_correlativo_reserva r JOIN fg_certificado_duplicado d ON d.id = r.duplicado_id
            JOIN fg_certificado c ON c.id = r.certificado_id
            WHERE r.planta_key = $1 AND r.estado IN ('ACTIVA', 'PENDIENTE') AND (d.estado = 'ANULADO' OR c.estado = 'ANULADO')
            ORDER BY r.id LIMIT 50`, [plantaKey]);
        for (const { duplicado_id: duplicadoId, certificado_id: certificadoId } of duplicados) {
            resultado.liberadas += await porCertificado([certificadoId],
                (client) => kardex.liberarDuplicado(client, duplicadoId, 'DUPLICADO_SIN_EMITIR', USUARIO));
        }
        // Una alerta que falló al registrarse se recupera comparando otra vez el saldo.
        const { rows: series } = await db.query('SELECT DISTINCT serie FROM fg_correlativo_saldo WHERE planta_key = $1', [plantaKey]);
        for (const { serie } of series) {
            await kardex.enTransaccion(async (client) => {
                await sedeRangos.bloquearSede(client, plantaKey);
                await kardex.evaluarAlertas(client, plantaKey, serie);
            });
        }
    }
    return resultado;
};

let enCurso = false;
const ejecutar = async () => {
    if (enCurso) return null;
    enCurso = true;
    try {
        if (!await kardex.instalado(db)) return null;
        // Un fallo al conciliar no detiene la entrega de los avisos.
        const conciliacion = await conciliar().catch((error) => ({ error: error.code || 'ERROR' }));
        return { ...conciliacion, enviadas: await entregarPendientes() };
    } finally {
        enCurso = false;
    }
};

let temporizador = null;
const iniciar = (intervaloMs = INTERVALO_MS) => {
    if (temporizador) return;
    const vuelta = () => ejecutar().catch((error) => {
        console.error('[FAREGAS] Proceso de correlativos pendiente de reintento:', error.code || 'SIN_CODIGO');
    });
    temporizador = setInterval(vuelta, intervaloMs);
    temporizador.unref();
};
const detener = () => {
    clearInterval(temporizador);
    temporizador = null;
};

module.exports = { PERMISO_NOTIFICACION, TIPO_NOTIFICACION, destinatarios, avisarRecepcion, entregarPendientes, conciliar, activarPendientes, ejecutar, iniciar, detener,
    _private: { esperaMinutos } };

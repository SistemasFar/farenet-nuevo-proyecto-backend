const { randomUUID } = require('node:crypto');
const db = require('../../../config/database');
const sedeRangos = require('./faregas-correlativos-sede.service');
const { modoDemoCompartido, obtenerSedeDemo } = require('./faregas-nubefact-demo.policy');

/**
 * Correlativos DG por sede y tipo: recepciones, kardex, reservas y consumo.
 *
 * - Una sede sin activar (modo HISTORICO) emite con `faregas-correlativos-sede.service`, sin cambios.
 * - Una sede activada (POR_TIPO) consume el rango de su código DG. Mientras un tipo no tenga rango propio
 *   y la sede conserve su rango mixto, ese tipo sigue saliendo del mixto.
 * - Se reserva un cupo al registrar el cobro y el número se asigna recién al emitir.
 * - El saldo lo calcula PostgreSQL al insertar cada movimiento; los movimientos son inmutables.
 * - Rectificar o duplicar entrega un número nuevo en todas las sedes: del código DG si la sede está activada, o
 *   del rango mixto si no. Sin activar, el material usado queda pendiente de conciliar; no se inventan saldos.
 *
 * Orden de bloqueos: fila del certificado -> sede -> serie DG. Ninguna función de este archivo hace
 * llamadas externas.
 */

const MIXTO = 'MIXTO';
const UMBRAL_BAJO = 10;
// Semáforo de hojas por tipo: rojo de 0 a 19, amarillo de 20 a 39, verde con 40 o más. La pantalla usa los mismos umbrales.
const UMBRAL_HOJAS = 20;
const UMBRAL_HOJAS_VERDE = 40;
// La recepción registra una hoja por número (final - inicial + 1). Sin configuración propia del tipo, cada certificado usa una.
const HOJAS_POR_DEFECTO = 1;
const RECURSOS = Object.freeze(['CORRELATIVO', 'HOJA', 'STICKER']);
const RANGO_NIVEL = { VERDE: 0, AMBAR: 1, ROJO: 2 };
// Se conceden en Usuarios > Perfiles. Además de cada uno se exige el submódulo Correlativos y la sede.
const PERMISOS = Object.freeze({
    ajustar: 'FAREGAS_CORRELATIVOS_AJUSTAR',
    compensar: 'FAREGAS_CORRELATIVOS_COMPENSAR',
    cerrar: 'FAREGAS_CORRELATIVOS_CERRAR',
    activar: 'FAREGAS_CORRELATIVOS_ACTIVAR',
    configurar: 'FAREGAS_CORRELATIVOS_CONFIGURAR'
});

const MENSAJES = Object.freeze({
    KARDEX_NO_INSTALADO: 'Falta instalar la actualización de base de datos del kardex de correlativos.',
    CUPO_NO_DISPONIBLE: 'No hay correlativos disponibles para este tipo de certificado en la sede. No se registró el cobro.',
    CUPO_SIN_ASEGURAR: 'Este certificado no puede emitirse porque su tipo no tiene numeración configurada.',
    CUPO_PENDIENTE: 'El cobro está registrado, pero la sede no tiene correlativos disponibles para este certificado. Registra una recepción para continuar.',
    TIPO_INVALIDO: 'El tipo de certificado no existe o no está activo.',
    TIPO_SIN_NUMERACION: 'Este tipo de certificado no tiene configurado el ancho de su correlativo.',
    RANGO_INICIO_INVALIDO: 'El número inicial debe ser un entero mayor que cero.',
    RANGO_FIN_INVALIDO: 'El número final debe ser un entero mayor o igual al inicial.',
    NUMERO_EXCEDE_FORMATO: 'El número final tiene más dígitos que los que admite este código DG.',
    CANTIDAD_FISICA_INVALIDA: 'Las hojas y los stickers deben ser enteros iguales o mayores que cero, o quedar en blanco.',
    FECHA_RECEPCION_INVALIDA: 'La fecha de recepción no es válida o es posterior a hoy.',
    RESPONSABLE_REQUERIDO: 'Indica el responsable de la recepción.',
    MOTIVO_REQUERIDO: 'Indica el motivo.',
    IDEMPOTENCIA_REQUERIDA: 'Falta la identificación de la solicitud. Vuelve a abrir el formulario.',
    IDEMPOTENCIA_CONFLICTO: 'Esta solicitud ya se registró con otros datos.',
    RANGO_SE_SOLAPA: 'El rango se cruza con números ya registrados para el mismo código DG en el ciclo actual.',
    RANGO_CRUZA_MIXTO: 'Una sede conserva un rango histórico sin tipo que todavía puede entregar esos números con este código DG. Ciérralo o repártelo por tipo antes de registrar el rango.',
    MIXTO_NUMERO_ASIGNADO: 'El siguiente número del rango histórico de la sede ya pertenece a un rango de este código DG. Regulariza el rango histórico en Configuración > Correlativos.',
    CICLO_CERRADO: 'Este movimiento pertenece a un ciclo de numeración ya cerrado y no puede modificarse.',
    CICLO_CON_PENDIENTES: 'Todavía hay rangos, saldos u operaciones del ciclo actual. No se reinició nada.',
    RANGO_REUTILIZA_NUMEROS_USADOS: 'El rango contiene números de certificados ya emitidos.',
    RANGO_CON_NUMEROS_INUTILIZADOS: 'El rango contiene números inutilizados.',
    RANGO_NO_ENCONTRADO: 'El rango indicado no existe.',
    RANGO_MIXTO_NO_PERMITIDO: 'Los rangos nuevos deben registrarse con su tipo de certificado.',
    RANGO_MIXTO_NO_AMPLIABLE: 'Un rango mixto histórico no se puede ampliar. Registra una recepción por tipo.',
    RECEPCION_NO_MODIFICABLE: 'Los números, las hojas y los stickers de una recepción no se editan. Si no tiene uso, anúlala: vuelve al Almacén central y se recibe de nuevo.',
    RECEPCION_CON_CONSUMO: 'La recepción ya tiene números emitidos o inutilizados y no se puede anular.',
    RECEPCION_CON_MATERIAL_USADO: 'Parte de las hojas o los stickers de esta recepción ya se usó o se retiró del inventario. No se puede anular.',
    RANGO_USADO_COMPLETO: 'Este rango ya terminó y hay registros que dependen de sus números. No se puede anular; puedes archivarlo para que no aparezca en el listado habitual.',
    RANGO_SIN_EVIDENCIA: 'El contador indica números usados, pero no hay certificados, movimientos ni otros registros que los usen.',
    DECLARACION_SIN_USO_REQUERIDA: 'Confirma que los números de este rango nunca se usaron, tampoco en hojas impresas.',
    RANGO_NO_ARCHIVABLE: 'Solo se archivan rangos agotados o cerrados. Este rango todavía puede entregar números.',
    RANGO_YA_ARCHIVADO: 'El rango ya está archivado.',
    REEMPLAZOS_NO_INSTALADOS: 'Falta instalar la actualización de base de datos para reemplazar certificados.',
    REEMPLAZO_RANGO_MIXTO_AGOTADO: 'La sede ya no tiene números en su rango actual. Registra una recepción del tipo en Configuración > Correlativos antes de continuar. El certificado actual sigue vigente.',
    REEMPLAZO_HOJAS_SIN_CONFIGURAR: 'Falta indicar cuántas hojas usa este tipo de certificado. Configúralo en Configuración > Correlativos > Disponibilidad. El certificado actual sigue vigente.',
    REEMPLAZO_NUMERO_OCUPADO: 'El siguiente número de la sede ya identifica a otro certificado de este tipo, así que no se puede usar. El certificado actual sigue vigente. Avisa a Sistemas.',
    REEMPLAZO_SIN_CORRELATIVOS: 'La sede no tiene correlativos disponibles para este tipo de certificado. Registra una recepción en Configuración > Correlativos antes de continuar. El certificado actual sigue vigente.',
    REEMPLAZO_SIN_HOJAS: 'La sede no tiene hojas suficientes para este tipo de certificado. Registra una recepción en Configuración > Correlativos antes de continuar. El certificado actual sigue vigente.',
    REEMPLAZO_SIN_STICKERS: 'La sede no tiene stickers suficientes para este tipo de certificado. Registra una recepción en Configuración > Correlativos antes de continuar. El certificado actual sigue vigente.',
    REEMPLAZO_NUMERO_NO_IMPRESO: 'El documento guardado de este certificado no muestra su número, así que no se puede preparar el duplicado. El certificado actual sigue vigente. Avisa a Sistemas.',
    REEMPLAZO_CUPO_PENDIENTE: 'El duplicado ya está cobrado, pero la sede no tiene correlativos u hojas disponibles para emitirlo. Registra una recepción del tipo y vuelve a intentarlo. No se volverá a cobrar.',
    CONCILIACION_INVALIDA: 'Indica la cantidad realmente usada, entre 0 y 50.',
    PENDIENTE_NO_ENCONTRADO: 'El consumo pendiente indicado no existe.',
    PENDIENTE_YA_CONCILIADO: 'Este consumo ya fue conciliado.',
    RANGO_CON_COBROS: 'La sede tiene certificados cobrados y todavía sin emitir que dependen de este rango. Emítelos o resuelve su pago antes de anularlo.',
    SEDE_QUEDARIA_SIN_NUMEROS: 'Este es el rango con el que emite la sede. Confirma que puede quedarse sin números.',
    RANGO_CERRADO_NO_EDITABLE: 'El rango está cerrado y no se puede modificar.',
    RANGO_CON_RESERVAS: 'Hay certificados cobrados que dependen de estos números. Resuélvelos antes de continuar.',
    SEDE_NO_ACTIVADA: 'Primero registra una recepción por tipo. Si se cierra el rango mixto antes, la sede se queda sin números para emitir.',
    SEDE_YA_ACTIVADA: 'La sede ya usa correlativos por tipo.',
    SEDE_SIN_STOCK_PARA_ACTIVAR: 'La sede no tiene números vigentes. Registra una recepción antes de activarla.',
    DESACTIVACION_NO_SEGURA: 'La sede no puede volver al modo anterior porque no conserva un rango mixto con números suficientes.',
    TRAMOS_SE_CRUZAN: 'Los tramos se cruzan entre sí. Cada número del rango mixto se asigna a un solo tipo.',
    TRAMO_FUERA_DEL_RANGO: 'Los tramos deben estar dentro de los números que el rango mixto aún no entregó.',
    AJUSTE_INVALIDO: 'Revisa el recurso, la operación y la cantidad del ajuste.',
    NUMERO_YA_ENTREGADO: 'Alguno de los números indicados ya fue entregado o inutilizado.',
    SALDO_INSUFICIENTE: 'El saldo registrado no alcanza para esta operación.',
    AJUSTE_AFECTA_RESERVAS: 'Este ajuste deja sin correlativo a certificados ya cobrados. Confirma si deseas registrarlo igual.',
    COMPENSACION_NO_PERMITIDA: 'Este movimiento no admite compensación o ya fue compensado.',
    CONFIGURACION_INVALIDA: 'Las cantidades deben estar entre 0 y 50. Un control obligatorio necesita una cantidad.',
    RANGO_DEMO_PLAN_DESACTUALIZADO: 'El siguiente rango por tipo difiere del autorizado para esta sede DEMO.',
    RANGO_DEMO_NO_DISPONIBLE: 'La sede no tiene un rango de correlativos disponible para este certificado.',
    BASE_DEMO_COMPARTIDA_INCORRECTA: 'La base de datos conectada no corresponde al DEMO compartido.',
    CERTIFICADO_DEMO_NO_AUTORIZADO: 'El certificado no está autorizado para operar en DEMO.',
    ALMACEN_CENTRAL_NO_INSTALADO: 'Falta instalar la actualización de base de datos del Almacén central.',
    CENTRAL_SIN_MATERIAL: 'Indica al menos un rango de correlativos, una cantidad de hojas o una cantidad de stickers.',
    CENTRAL_SALDO_INSUFICIENTE: 'El Almacén central no tiene saldo suficiente para esta cantidad.',
    CENTRAL_RANGO_NO_DISPONIBLE: 'Parte de esos números no está disponible en el Almacén central para este código DG.',
    CENTRAL_RECEPCION_NO_ENCONTRADA: 'La recepción del Almacén central no existe.',
    CENTRAL_DISTRIBUCION_NO_ENCONTRADA: 'La distribución del Almacén central no existe.',
    RECEPCION_SIN_ORIGEN_CENTRAL: 'Una sede solo recibe correlativos, hojas y stickers del Almacén central.',
    DIFERENCIA_FISICA_NO_AUTORIZADA: 'Las hojas y los stickers deben corresponder al rango recibido. Para registrar una diferencia real o material sin números se necesita el permiso de ajustar inventario o de distribuir desde el Almacén central.',
    MOVIMIENTO_CENTRAL_INCOMPLETO: 'El movimiento no se completó y no se registró. Vuelve a intentarlo.',
    AJUSTE_NO_SUMA_STOCK: 'Un ajuste no puede aumentar el stock de una sede. Registra el material en el Almacén central y recíbelo desde allí.',
    MODELO_ANTERIOR_RETIRADO: 'Este registro ya no está disponible. Los rangos nuevos entran por el Almacén central.',
    RANGO_EN_ALMACEN_CENTRAL: 'El rango incluye números que están en el Almacén central. Recíbelos en la sede desde Almacén / Recepción por sede.',
    RANGO_RESERVADO_RECTIFICACION: 'El rango incluye números apartados para una rectificación de correlativos en curso.'
});

const errorNegocio = (codigo, statusCode = 409, detalles = null) => Object.assign(new Error(codigo), {
    code: codigo, codigo, statusCode, status: statusCode, esCorrelativo: true,
    detalles: { mensaje: MENSAJES[codigo] || sedeRangos.MENSAJES[codigo] || codigo, ...detalles }
});

/** Los disparadores y restricciones de la base se informan con el mismo código que usa la pantalla. */
const traducirError = (error) => {
    if (error?.code === '23P01') return errorNegocio('RANGO_SE_SOLAPA');
    if (error?.code === 'P0001' && MENSAJES[error.message]) return errorNegocio(error.message);
    if (error?.code === '23505' && error.constraint === 'uk_fg_corr_inutilizado_ciclo') return errorNegocio('NUMERO_YA_ENTREGADO');
    if (error?.code === '23505' && error.constraint === 'uk_fg_corr_mov_compensado') return errorNegocio('COMPENSACION_NO_PERMITIDA');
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

const nivelDe = (disponibles, umbral = UMBRAL_BAJO) => (disponibles <= 0 ? 'ROJO' : disponibles < umbral ? 'AMBAR' : 'VERDE');
const nivelHojasDe = (disponibles) => (disponibles < UMBRAL_HOJAS ? 'ROJO' : disponibles < UMBRAL_HOJAS_VERDE ? 'AMBAR' : 'VERDE');
const entero = (valor) => (typeof valor === 'number' || /^\d{1,15}$/.test(String(valor ?? '').trim())
    ? Number(valor) : NaN);
const texto = (valor, maximo) => String(valor ?? '').trim().slice(0, maximo) || null;
const exigirMotivo = (valor) => texto(valor, 500) || (() => { throw errorNegocio('MOTIVO_REQUERIDO', 400); })();
const exigirIdempotencia = (valor) => {
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(valor || ''))) throw errorNegocio('IDEMPOTENCIA_REQUERIDA', 400);
    return String(valor).toLowerCase();
};

// --- Estado de la instalación y de la sede -------------------------------------------------------

let instaladoHasta = 0;
/** Sin la migración 016 todo el módulo se comporta como antes. */
const instalado = async (queryable) => {
    if (Date.now() < instaladoHasta) return true;
    const { rows } = await queryable.query(
        "SELECT to_regclass('public.fg_correlativo_alerta') IS NOT NULL AS kardex_instalado");
    if (rows?.[0]?.kardex_instalado !== true) return false;
    instaladoHasta = Date.now() + 60000;
    return true;
};

let reemplazosHasta = 0;
/** Migración 017. Sin ella no se reemplaza ningún certificado. */
const reemplazosInstalados = async (queryable) => {
    if (Date.now() < reemplazosHasta) return true;
    const { rows } = await queryable.query(
        "SELECT to_regclass('public.fg_certificado_reemplazo') IS NOT NULL AS reemplazos_instalados");
    if (rows?.[0]?.reemplazos_instalados !== true) return false;
    reemplazosHasta = Date.now() + 60000;
    return true;
};

const modoSede = async (queryable, plantaKey) => {
    if (!await instalado(queryable)) return 'HISTORICO';
    const { rows } = await queryable.query('SELECT modo FROM fg_correlativo_sede_config WHERE planta_key = $1', [plantaKey]);
    return rows[0]?.modo === 'POR_TIPO' ? 'POR_TIPO' : 'HISTORICO';
};

/**
 * La operación por tipo es automática: una sede pasa a POR_TIPO en cuanto tiene una recepción por tipo con números.
 * Una sede devuelta a propósito al modo anterior (fila HISTORICO en la configuración) no se reactiva sola. Solo lee.
 */
const activacionAutomaticaPendiente = async (queryable, plantaKey) => {
    if (!await instalado(queryable)) return false;
    const { rows: [fila] } = await queryable.query(`
        SELECT NOT EXISTS (SELECT 1 FROM fg_correlativo_sede_config WHERE planta_key = $1)
           AND EXISTS (SELECT 1 FROM fg_correlativo_certificado_sede WHERE planta_key = $1 AND codigo_dg IS NOT NULL
                AND estado = 'VIGENTE' AND numero_actual < rango_fin) AS pendiente`, [plantaKey]);
    return fila?.pendiente === true;
};

/** Activa la sede si corresponde. Requiere la sede bloqueada. */
const activarSiCorresponde = async (client, plantaKey, usuario, motivo) => {
    if (!await activacionAutomaticaPendiente(client, plantaKey)) return false;
    await activarSedeConBloqueo(client, plantaKey, motivo, usuario || 'SISTEMA');
    return true;
};

const bloquearSerie = (client, serie, exclusivo) => client.query(
    `SELECT pg_advisory_xact_lock${exclusivo ? '' : '_shared'}(hashtext($1))`, [`corr_dg|${serie}`]);

const cargarCertificado = async (queryable, certificadoId) => {
    const { rows } = await queryable.query(`
        SELECT c.id, c.planta_key, c.estado, c.numero_certificado, t.clave AS tipo_clave, t.codigo AS tipo_codigo,
               t.ancho_correlativo, f.hojas_por_certificado, f.stickers_por_certificado,
               f.hojas_obligatorio, f.stickers_obligatorio
        FROM fg_certificado c
        JOIN fg_tipo_certificado t ON t.clave = c.tipo_certificado_clave
        LEFT JOIN fg_correlativo_tipo_config f ON f.tipo_certificado_clave = t.clave
        WHERE c.id = $1`, [certificadoId]);
    return rows[0] || null;
};

/** Código DG si la sede ya recibió rangos de ese tipo; si no, su rango mixto mientras tenga números. */
const serieDe = async (queryable, plantaKey, codigoDg) => {
    const { rows } = await queryable.query(`
        SELECT EXISTS (SELECT 1 FROM fg_correlativo_certificado_sede
                WHERE planta_key = $1 AND codigo_dg = $2 AND estado <> 'ANULADO') AS propia,
               EXISTS (SELECT 1 FROM fg_correlativo_certificado_sede
                WHERE planta_key = $1 AND codigo_dg IS NULL AND estado = 'ACTIVO') AS mixta`, [plantaKey, codigoDg]);
    return !rows[0].propia && rows[0].mixta ? MIXTO : codigoDg;
};

/** Saldo del kardex menos lo reservado, por recurso. */
const libres = async (queryable, plantaKey, serie) => {
    const { rows } = await queryable.query(`
        SELECT recurso, saldo::bigint AS saldo, nivel_alertado, ciclo,
               (SELECT COALESCE(SUM(CASE s.recurso WHEN 'CORRELATIVO' THEN 1 WHEN 'HOJA' THEN COALESCE(r.hojas, 0)
                    ELSE COALESCE(r.stickers, 0) END), 0)
                FROM fg_correlativo_reserva r
                WHERE r.planta_key = s.planta_key AND r.serie = s.serie AND r.estado = 'ACTIVA') AS reservado
        FROM fg_correlativo_saldo s WHERE s.planta_key = $1 AND s.serie = $2`, [plantaKey, serie]);
    const resultado = Object.fromEntries(RECURSOS.map((recurso) => [recurso, { saldo: 0, reservado: 0, libre: 0 }]));
    for (const fila of rows) {
        const saldo = Number(fila.saldo);
        const reservado = Number(fila.reservado);
        resultado[fila.recurso] = { saldo, reservado, libre: saldo - reservado, nivel: fila.nivel_alertado, ciclo: fila.ciclo };
    }
    return resultado;
};

/**
 * Lo físico solo se reserva y descuenta con una cantidad conocida; el mixto no tiene control físico. Las hojas, si el tipo
 * no tiene configuración propia, son una por certificado. Los stickers no se suponen: sin configuración no se descuentan.
 */
const consumoFisico = (serie, config) => {
    const dato = (cantidad, obligatorio, defecto = null) => ({
        cantidad: serie === MIXTO ? null : (cantidad === null || cantidad === undefined ? defecto : Number(cantidad)),
        obligatorio: serie !== MIXTO && obligatorio === true
    });
    return {
        HOJA: dato(config?.hojas_por_certificado, config?.hojas_obligatorio, HOJAS_POR_DEFECTO),
        STICKER: dato(config?.stickers_por_certificado, config?.stickers_obligatorio)
    };
};

const alcanza = (stock, fisico) => stock.CORRELATIVO.libre >= 1 && ['HOJA', 'STICKER'].every((recurso) => (
    !fisico[recurso].obligatorio || stock[recurso].libre >= fisico[recurso].cantidad));

// --- Alertas --------------------------------------------------------------------------------------

/**
 * Compara el nivel actual con el último avisado. Al bajar de nivel crea una alerta pendiente; una
 * reposición abre un ciclo nuevo y habilita el siguiente aviso. Si algo falla se descarta solo esto:
 * el proceso periódico vuelve a comparar y la recupera.
 */
const evaluarAlertas = async (client, plantaKey, serie, { repuestos = [], propagar = false } = {}) => {
    await client.query('SAVEPOINT sp_correlativo_alerta');
    try {
        const stock = await libres(client, plantaKey, serie);
        const { rows: [config] } = await client.query(`
            SELECT f.* FROM fg_correlativo_tipo_config f JOIN fg_tipo_certificado t ON t.clave = f.tipo_certificado_clave
            WHERE t.codigo = $1`, [serie]);
        const fisico = consumoFisico(serie, config);
        for (const recurso of RECURSOS) {
            const dato = stock[recurso];
            if (!dato.nivel) continue;
            if (recurso === 'CORRELATIVO' && serie !== MIXTO && stock.HOJA.nivel) continue;
            if (recurso === 'STICKER' && !(fisico[recurso].obligatorio && fisico[recurso].cantidad > 0)) continue;
            const disponibles = recurso === 'STICKER' ? Math.floor(dato.libre / fisico[recurso].cantidad) : dato.libre;
            const nivel = recurso === 'HOJA' && serie !== MIXTO ? nivelHojasDe(disponibles) : nivelDe(disponibles);
            const repuesto = repuestos.includes(recurso);
            // Reponer dentro de la misma banda no repite ni invalida un aviso pendiente.
            if (nivel === dato.nivel) continue;
            if (!repuesto && RANGO_NIVEL[nivel] < RANGO_NIVEL[dato.nivel]) continue;
            await client.query(`UPDATE fg_correlativo_saldo SET nivel_alertado = $4, ciclo = ciclo + $5
                WHERE planta_key = $1 AND serie = $2 AND recurso = $3`, [plantaKey, serie, recurso, nivel, repuesto ? 1 : 0]);
            if (repuesto && (recurso !== 'HOJA' || nivel === 'VERDE')) continue;
            await client.query(`
                INSERT INTO fg_correlativo_alerta (clave, planta_key, serie, recurso, nivel, disponibles, ciclo)
                VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (clave) DO NOTHING
            `, [`${plantaKey}|${serie}|${recurso}|${dato.ciclo + (repuesto ? 1 : 0)}|${nivel}`, plantaKey, serie, recurso, nivel,
                Math.max(0, disponibles), dato.ciclo + (repuesto ? 1 : 0)]);
        }
        await client.query('RELEASE SAVEPOINT sp_correlativo_alerta');
    } catch (error) {
        await client.query('ROLLBACK TO SAVEPOINT sp_correlativo_alerta');
        if (propagar) throw error;
        console.error('[FAREGAS] Alerta de correlativos pendiente de reintento:', error.code || 'SIN_CODIGO');
    }
};

// --- Movimientos ----------------------------------------------------------------------------------

/** Devuelve null si la clave ya existía: repetir una solicitud no vuelve a mover el saldo. */
const insertarMovimiento = async (client, m) => {
    // La columna de la rectificación existe desde la migración 022: solo se nombra cuando hace falta.
    const rectifica = Boolean(m.rectificacionId);
    const { rows } = await client.query(`
        INSERT INTO fg_correlativo_movimiento (clave, planta_key, serie, recurso, tipo, entrada, salida, rango_id, certificado_id,
            numero_desde, numero_hasta, movimiento_origen_id, documento, motivo, usuario, reemplazo_id${rectifica ? ', rectificacion_id' : ''})
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16${rectifica ? ',$17' : ''}) RETURNING id, saldo_anterior, saldo_posterior
    `, [m.clave, m.plantaKey, m.serie, m.recurso, m.tipo, m.entrada || 0, m.salida || 0, m.rangoId || null, m.certificadoId || null,
        m.desde ?? null, m.hasta ?? null, m.origenId || null, texto(m.documento, 100), texto(m.motivo, 500), m.usuario,
        m.reemplazoId || null, ...(rectifica ? [m.rectificacionId] : [])]);
    return rows[0] || null;
};

// --- Reservas --------------------------------------------------------------------------------------

/**
 * Ajusta las reservas al saldo real, con la sede ya bloqueada. Si entró stock atiende las pendientes por
 * orden de llegada; si se perdió stock, las últimas activas pasan a pendientes. Nunca desaparecen.
 */
const rebalancear = async (client, plantaKey, serie) => {
    // Sin activar, el mixto no tiene saldo en el Kardex con el que comparar.
    if (serie === MIXTO && await modoSede(client, plantaKey) !== 'POR_TIPO') return { degradadas: 0, atendidas: 0 };
    if (serie !== MIXTO) {
        await client.query(`
            UPDATE fg_correlativo_reserva r SET serie = $2, actualizada_en = clock_timestamp()
            FROM fg_certificado c JOIN fg_tipo_certificado t ON t.clave = c.tipo_certificado_clave
            WHERE c.id = r.certificado_id AND t.codigo = $2 AND r.planta_key = $1 AND r.serie = $3 AND r.estado = 'PENDIENTE'
        `, [plantaKey, serie, MIXTO]);
    }
    const cambiar = (id, estado) => client.query(
        'UPDATE fg_correlativo_reserva SET estado = $2, actualizada_en = clock_timestamp() WHERE id = $1', [id, estado]);
    const { rows: activas } = await client.query(`SELECT id, hojas, stickers FROM fg_correlativo_reserva
        WHERE planta_key = $1 AND serie = $2 AND estado = 'ACTIVA' ORDER BY id DESC FOR UPDATE`, [plantaKey, serie]);
    const stock = await libres(client, plantaKey, serie);
    const mover = (reserva, signo) => {
        stock.CORRELATIVO.libre += signo;
        stock.HOJA.libre += signo * Number(reserva.hojas || 0);
        stock.STICKER.libre += signo * Number(reserva.stickers || 0);
    };
    let degradadas = 0;
    for (const reserva of activas) {
        const falta = stock.CORRELATIVO.libre < 0 || (stock.HOJA.libre < 0 && reserva.hojas > 0)
            || (stock.STICKER.libre < 0 && reserva.stickers > 0);
        if (!falta) continue;
        await cambiar(reserva.id, 'PENDIENTE');
        mover(reserva, 1);
        degradadas += 1;
    }
    if (degradadas) return { degradadas, atendidas: 0 };
    let atendidas = 0;
    const { rows: pendientes } = await client.query(`SELECT id, hojas, stickers FROM fg_correlativo_reserva
        WHERE planta_key = $1 AND serie = $2 AND estado = 'PENDIENTE' ORDER BY id FOR UPDATE`, [plantaKey, serie]);
    for (const reserva of pendientes) {
        if (stock.CORRELATIVO.libre < 1 || stock.HOJA.libre < Number(reserva.hojas || 0)
            || stock.STICKER.libre < Number(reserva.stickers || 0)) break;
        await cambiar(reserva.id, 'ACTIVA');
        mover(reserva, -1);
        atendidas += 1;
    }
    return { degradadas, atendidas };
};

/** Cupo de la emisión. El de un duplicado es aparte y se consulta con `reservaDuplicado`. */
const reservaVigente = async (queryable, certificadoId, bloquear = false) => (await queryable.query(`
    SELECT * FROM fg_correlativo_reserva WHERE certificado_id = $1 AND estado <> 'LIBERADA' AND duplicado_id IS NULL${bloquear ? ' FOR UPDATE' : ''}
`, [certificadoId])).rows[0] || null;

const reservaDuplicado = async (queryable, duplicadoId, bloquear = false) => (duplicadoId ? (await queryable.query(`
    SELECT * FROM fg_correlativo_reserva WHERE duplicado_id = $1 AND estado <> 'LIBERADA'${bloquear ? ' FOR UPDATE' : ''}
`, [duplicadoId])).rows[0] || null : null);

const cambiarALiberada = async (client, reserva, motivo, usuario) => {
    await client.query(`UPDATE fg_correlativo_reserva SET estado = 'LIBERADA', motivo = $2, usuario = $3,
        actualizada_en = clock_timestamp() WHERE id = $1`, [reserva.id, texto(motivo, 200), usuario]);
    await rebalancear(client, reserva.planta_key, reserva.serie);
};

/**
 * Asegura un cupo para el certificado, dentro de la transacción que ya bloqueó su fila. Repetirlo devuelve
 * la misma reserva. Con `permitirPendiente` la operación queda registrada aunque no haya stock.
 */
const reservar = async (client, certificadoId, { usuario, origen, permitirPendiente = false }) => {
    if (!await instalado(client)) return null;
    // Sin activar la sede, el cobro no espera el bloqueo que hoy retiene la facturación mientras responde NubeFact.
    const { rows: [certificado] } = await client.query('SELECT planta_key FROM fg_certificado WHERE id = $1', [certificadoId]);
    if (!certificado || await modoSede(client, certificado.planta_key) !== 'POR_TIPO') return null;
    const previo = await cargarCertificado(client, certificadoId);
    if (!previo || previo.numero_certificado || !previo.tipo_codigo || !previo.ancho_correlativo) return null;
    await sedeRangos.bloquearSede(client, previo.planta_key);
    if (await modoSede(client, previo.planta_key) !== 'POR_TIPO') return null;
    const plantaKey = previo.planta_key;
    const serie = await serieDe(client, plantaKey, previo.tipo_codigo);
    const existente = await reservaVigente(client, certificadoId, true);
    if (existente) {
        // El mixto sirve para cualquier tipo; una reserva por DG no sobrevive al cambio de tipo.
        if (existente.estado === 'CONSUMIDA' || existente.serie === serie
            || (existente.serie === MIXTO && existente.estado === 'ACTIVA')) return existente;
        await cambiarALiberada(client, existente, 'CAMBIO_DE_TIPO', usuario);
    }
    const fisico = consumoFisico(serie, previo);
    const disponible = alcanza(await libres(client, plantaKey, serie), fisico);
    if (!disponible && !permitirPendiente) throw errorNegocio('CUPO_NO_DISPONIBLE', 409, { serie, plantaKey });
    const { rows } = await client.query(`
        INSERT INTO fg_correlativo_reserva (certificado_id, planta_key, serie, estado, hojas, stickers, origen, usuario)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *
    `, [certificadoId, plantaKey, serie, disponible ? 'ACTIVA' : 'PENDIENTE',
        fisico.HOJA.obligatorio ? fisico.HOJA.cantidad : null, fisico.STICKER.obligatorio ? fisico.STICKER.cantidad : null,
        origen, usuario]);
    await evaluarAlertas(client, plantaKey, serie);
    return rows[0];
};

const documentoEnviado = async (queryable, certificadoId) => (await queryable.query(
    "SELECT 1 FROM fg_facturacion WHERE certificado_id = $1 AND (estado <> 'BORRADOR' OR numero IS NOT NULL)", [certificadoId])).rowCount > 0;

/** Comprobación de lectura antes del comprobante. No bloquea la sede mientras se consulta al proveedor. */
const exigirCupo = async (client, certificado) => {
    if (await modoSede(client, certificado.planta_key) !== 'POR_TIPO') return null;
    const reserva = await reservaVigente(client, certificado.id);
    if (!reserva) throw errorNegocio('CUPO_SIN_ASEGURAR');
    // Un comprobante ya enviado debe poder consultarse y recuperarse aunque falte stock.
    const enviado = await documentoEnviado(client, certificado.id);
    if (reserva.estado === 'PENDIENTE' && !enviado) throw errorNegocio('CUPO_PENDIENTE');
    return { estado: reserva.estado, enviado };
};

/** Asegura el cupo en una transacción corta y propia, y repite la tarea una sola vez. */
const conCupoAsegurado = async (certificadoId, userContext, tarea) => {
    try {
        return await tarea();
    } catch (error) {
        if (error.code !== 'CUPO_SIN_ASEGURAR') throw error;
        await asegurarReserva(certificadoId, userContext);
        return tarea();
    }
};

const asegurarReserva = async (certificadoId, userContext) => {
    return enTransaccion(async (client) => {
        const { rows: [certificado] } = await client.query(
            'SELECT id, planta_key, estado FROM fg_certificado WHERE id = $1 FOR UPDATE', [certificadoId]);
        if (!certificado || certificado.estado !== 'BORRADOR'
            || await modoSede(client, certificado.planta_key) !== 'POR_TIPO') return null;
        return reservar(client, certificadoId, {
            usuario: userContext.username, origen: 'COMPROBANTE', permitirPendiente: await documentoEnviado(client, certificadoId)
        });
    });
};

const OBLIGACIONES_SQL = `
    (COALESCE((SELECT SUM(p.importe) FROM fg_orden_pago o JOIN fg_pago p ON p.orden_pago_id = o.id AND p.estado = 'CAN'
        WHERE o.certificado_id = c.id), 0)
     - COALESCE((SELECT SUM(d.importe) FROM fg_orden_pago o JOIN fg_pago_devolucion d ON d.orden_pago_id = o.id
        WHERE o.certificado_id = c.id), 0) > 0.009
     OR EXISTS (SELECT 1 FROM fg_facturacion f WHERE f.certificado_id = c.id AND f.estado <> 'ANULADO'
        AND (f.estado <> 'BORRADOR' OR f.numero IS NOT NULL)))`;
const VENCIDO_SQL = "(c.estado = 'BORRADOR' AND CURRENT_TIMESTAMP >= c.fecha_creacion::timestamptz + INTERVAL '24 hours')";

/**
 * Libera el cupo solo si no hay dinero sin devolver ni comprobante enviado sin anular. El vencimiento del
 * borrador, por sí mismo, nunca libera una operación cobrada.
 */
const liberarSiCorresponde = async (client, certificadoId, motivo, usuario) => {
    if (!await instalado(client)) return false;
    const { rows: [c] } = await client.query(
        `SELECT c.planta_key, ${OBLIGACIONES_SQL} AS obligado FROM fg_certificado c WHERE c.id = $1`, [certificadoId]);
    if (!c || c.obligado) return false;
    await sedeRangos.bloquearSede(client, c.planta_key);
    const reserva = await reservaVigente(client, certificadoId, true);
    if (!reserva || reserva.estado === 'CONSUMIDA') return false;
    await cambiarALiberada(client, reserva, motivo, usuario);
    return true;
};

// --- Consumo en la emisión -----------------------------------------------------------------------

/** Rango que sigue por orden de recepción y su primer número utilizable, o null si solo le quedan inutilizados. */
const proximoRango = async (queryable, plantaKey, serie, bloquear) => (await queryable.query(`
    SELECT r.id, r.rango_fin, (
        SELECT MIN(n) FROM generate_series(r.numero_actual + 1, LEAST(r.rango_fin, r.numero_actual + 1 + (
            SELECT COUNT(*) FROM fg_correlativo_numero_inutilizado i WHERE i.rango_id = r.id AND i.compensado_por_id IS NULL))) n
        WHERE NOT EXISTS (SELECT 1 FROM fg_correlativo_numero_inutilizado i
            WHERE i.rango_id = r.id AND i.numero = n AND i.compensado_por_id IS NULL)) AS siguiente
    FROM fg_correlativo_certificado_sede r
    WHERE r.planta_key = $1 AND r.numero_actual < r.rango_fin
      AND CASE WHEN $2 = '${MIXTO}' THEN r.codigo_dg IS NULL AND r.estado = 'ACTIVO'
          ELSE r.codigo_dg = $2 AND r.estado = 'VIGENTE' END
    ORDER BY COALESCE(r.fecha_recepcion, r.fecha_asignacion::date), r.rango_inicio, r.id
    LIMIT 1${bloquear ? ' FOR UPDATE OF r' : ''}`, [plantaKey, serie])).rows[0] || null;

/** Primer número utilizable por orden de recepción. Salta los inutilizados y cierra los rangos sin números. */
const tomarNumero = async (client, plantaKey, serie) => {
    for (;;) {
        const rango = await proximoRango(client, plantaKey, serie, true);
        if (!rango) throw errorNegocio('CUPO_NO_DISPONIBLE', 409, { serie, plantaKey });
        const fin = Number(rango.rango_fin);
        const numero = rango.siguiente === null ? null : Number(rango.siguiente);
        await client.query("SELECT set_config('faregas.correlativo_dg', $1, true)", [serie]);
        await client.query(`UPDATE fg_correlativo_certificado_sede SET numero_actual = $2,
            estado = CASE WHEN $2 >= rango_fin THEN 'AGOTADO' ELSE estado END, fecha_modificacion = CURRENT_TIMESTAMP
            WHERE id = $1`, [rango.id, numero ?? fin]);
        await client.query("SELECT set_config('faregas.correlativo_dg', '', true)");
        if (numero !== null) return { nro: numero, rangoId: rango.id };
    }
};

/** Descuenta un correlativo y lo físico que corresponda. `reserva` trae las cantidades ya apartadas, si las hubo. Devuelve lo que no se pudo descontar. */
const registrarConsumo = async (client, base, prefijo, reserva, fisico) => {
    await insertarMovimiento(client, { ...base, clave: `${prefijo}|CORRELATIVO`, recurso: 'CORRELATIVO', salida: 1 });
    const stock = await libres(client, base.plantaKey, base.serie);
    const sinDescontar = [];
    for (const recurso of ['HOJA', 'STICKER']) {
        const reservado = (recurso === 'HOJA' ? reserva?.hojas : reserva?.stickers) ?? null;
        const cantidad = Number(reservado ?? fisico[recurso].cantidad ?? 0);
        // Sin control obligatorio, un saldo insuficiente no bloquea ni genera un descuento ficticio.
        if (cantidad > 0 && (reservado !== null || stock[recurso].libre >= cantidad)) {
            await insertarMovimiento(client, { ...base, clave: `${prefijo}|${recurso}`, recurso, salida: cantidad });
        } else if (cantidad > 0) {
            sinDescontar.push({ recurso, cantidad });
        }
    }
    return sinDescontar;
};

/**
 * Punto que entrega el número de una emisión. Se llama dentro de la transacción de emisión.
 * Devuelve el mismo contrato que `consumirNumero`.
 */
const consumirParaCertificado = async (client, cert, rangoDemoId, usuario) => {
    if (!await instalado(client)) return sedeRangos.consumirNumero(client, cert.planta_key, rangoDemoId);
    await sedeRangos.bloquearSede(client, cert.planta_key);
    await activarSiCorresponde(client, cert.planta_key, usuario, 'Activación automática al emitir');
    if (await modoSede(client, cert.planta_key) !== 'POR_TIPO') {
        const { rows: [{ n }] } = await client.query(
            'SELECT COUNT(*)::int n FROM fg_correlativo_certificado_sede WHERE planta_key = $1 AND codigo_dg IS NULL', [cert.planta_key]);
        // Recibir rangos por tipo antes de activar la sede no altera su forma de emitir.
        if (n === 0 && !rangoDemoId) {
            await bloquearSerie(client, cert.tipo_codigo, false);
            return { migrada: false };
        }
        const consumo = await sedeRangos.consumirNumero(client, cert.planta_key, rangoDemoId);
        if (consumo.migrada) await exigirNumeroMixtoLibre(client, cert.tipo_codigo, consumo.nro);
        await client.query(`UPDATE fg_correlativo_reserva SET estado = 'CONSUMIDA', actualizada_en = clock_timestamp()
            WHERE certificado_id = $1 AND estado IN ('ACTIVA', 'PENDIENTE')`, [cert.id]);
        return consumo;
    }
    const plantaKey = cert.planta_key;
    let reserva = await reservar(client, cert.id, { usuario, origen: 'EMISION' });
    if (reserva?.estado === 'PENDIENTE') {
        await rebalancear(client, plantaKey, reserva.serie);
        reserva = await reservaVigente(client, cert.id, true);
    }
    if (reserva?.estado !== 'ACTIVA') throw errorNegocio('CUPO_PENDIENTE');
    const { serie } = reserva;
    await bloquearSerie(client, cert.tipo_codigo, false);
    const { nro, rangoId } = await tomarNumero(client, plantaKey, serie);
    if (serie === MIXTO) await exigirNumeroMixtoLibre(client, cert.tipo_codigo, nro);
    if (rangoDemoId && obtenerSedeDemo(plantaKey) && String(rangoId) !== String(rangoDemoId)) {
        throw errorNegocio('RANGO_DEMO_NO_DISPONIBLE');
    }
    await client.query(`UPDATE fg_correlativo_reserva SET estado = 'CONSUMIDA', actualizada_en = clock_timestamp() WHERE id = $1`,
        [reserva.id]);
    await registrarConsumo(client, { plantaKey, serie, tipo: 'CONSUMO', rangoId, certificadoId: cert.id, desde: nro, hasta: nro, usuario },
        `EMI|${cert.id}`, reserva, consumoFisico(serie, await cargarCertificado(client, cert.id)));
    await evaluarAlertas(client, plantaKey, serie);
    return { migrada: true, nro, rangoId };
};

// --- Reemplazo por rectificación o duplicado --------------------------------------------------------

/** Primer faltante para un reemplazo, o null si alcanza. Las cantidades que ya apartó la reserva no se vuelven a exigir. */
const faltante = (stock, fisico, reserva, modo) => {
    if (stock.CORRELATIVO.libre < 1 && reserva?.estado !== 'ACTIVA') {
        return { codigo: modo === 'POR_TIPO' ? 'REEMPLAZO_SIN_CORRELATIVOS' : 'REEMPLAZO_RANGO_MIXTO_AGOTADO', disponibles: 0 };
    }
    for (const [recurso, apartado] of [['HOJA', reserva?.hojas], ['STICKER', reserva?.stickers]]) {
        const cubierto = reserva?.estado === 'ACTIVA' && apartado !== null;
        if (fisico[recurso].obligatorio && !cubierto && stock[recurso].libre < fisico[recurso].cantidad) {
            return { codigo: `REEMPLAZO_SIN_${recurso}S`, disponibles: stock[recurso].libre, necesarios: fisico[recurso].cantidad };
        }
    }
    return null;
};
/** Un duplicado ya cobrado recibe siempre el mismo aviso: está pagado y solo falta material. */
const exigirExistencias = (...args) => {
    const falta = faltante(...args);
    if (!falta) return;
    const { codigo, ...detalles } = falta;
    throw args[2] ? errorNegocio('REEMPLAZO_CUPO_PENDIENTE', 409, { ...detalles, motivo: codigo }) : errorNegocio(codigo, 409, detalles);
};

/**
 * Existencias de la sede según su modo. Sin activar no hay Kardex del mixto: los números salen del propio rango, menos
 * los que esperan otros duplicados ya cobrados. Las hojas y los stickers no tienen saldo y no se inventa ninguno.
 */
const existencias = async (queryable, { cert, modo, serie, reserva }) => {
    if (modo === 'POR_TIPO') return libres(queryable, cert.planta_key, serie);
    const { rows: [{ libre }] } = await queryable.query(`
        SELECT (COALESCE((SELECT r.rango_fin - r.numero_actual - (SELECT COUNT(*) FROM fg_correlativo_numero_inutilizado i
                    WHERE i.rango_id = r.id AND i.compensado_por_id IS NULL AND i.numero > r.numero_actual)
                FROM fg_correlativo_certificado_sede r WHERE r.planta_key = $1 AND r.codigo_dg IS NULL AND r.estado = 'ACTIVO'), 0)
            - (SELECT COUNT(*) FROM fg_correlativo_reserva v WHERE v.planta_key = $1 AND v.serie = '${MIXTO}' AND v.estado = 'ACTIVA'
                AND v.id <> $2))::int AS libre`, [cert.planta_key, reserva?.id || 0]);
    return { CORRELATIVO: { libre }, HOJA: { libre: 0 }, STICKER: { libre: 0 } };
};

/**
 * De dónde sale el número de un reemplazo:
 * - sede activada: siempre del código DG del certificado, con sus hojas. No se usa el mixto aunque conserve números;
 * - sede sin activar: del rango mixto con el que emite hoy.
 */
const contextoReemplazo = async (queryable, certificadoId, duplicadoId, bloquear) => {
    if (!await instalado(queryable) || !await reemplazosInstalados(queryable)) throw errorNegocio('REEMPLAZOS_NO_INSTALADOS', 503);
    const cert = await cargarCertificado(queryable, certificadoId);
    if (!cert?.tipo_codigo || !cert.ancho_correlativo) throw errorNegocio('TIPO_SIN_NUMERACION');
    if (bloquear) {
        await sedeRangos.bloquearSede(queryable, cert.planta_key);
        await activarSiCorresponde(queryable, cert.planta_key, null, 'Activación automática al reemplazar un certificado');
    }
    const modo = await modoSede(queryable, cert.planta_key) === 'POR_TIPO' || await activacionAutomaticaPendiente(queryable, cert.planta_key)
        ? 'POR_TIPO' : 'HISTORICO';
    const serie = modo === 'POR_TIPO' ? cert.tipo_codigo : MIXTO;
    const fisico = consumoFisico(serie, cert);
    if (modo === 'POR_TIPO') {
        // Cada reemplazo imprime una hoja: sin saber cuántas usa el tipo no se puede descontar.
        if (fisico.HOJA.cantidad === null) throw errorNegocio('REEMPLAZO_HOJAS_SIN_CONFIGURAR');
        fisico.HOJA.obligatorio = true;
    }
    const reserva = await reservaDuplicado(queryable, duplicadoId, bloquear);
    if (reserva?.estado === 'CONSUMIDA') throw errorNegocio('IDEMPOTENCIA_CONFLICTO');
    return { cert, modo, serie, fisico, reserva };
};

/**
 * Comprueba que hay con qué reemplazar el certificado y adelanta el número que le tocaría. No bloquea ni
 * consume: permite preparar el PDF sin retener la sede. `consumirParaReemplazo` vuelve a comprobarlo todo.
 */
const verificarReemplazo = async (queryable, certificadoId, { duplicadoId = null } = {}) => {
    const contexto = await contextoReemplazo(queryable, certificadoId, duplicadoId, false);
    const { cert, modo, serie, fisico, reserva } = contexto;
    const stock = await existencias(queryable, contexto);
    // Un cupo apartado en otra serie (la sede cambió de modo) no cubre esta.
    exigirExistencias(stock, fisico, reserva && reserva.serie !== serie ? { ...reserva, estado: 'PENDIENTE' } : reserva, modo);
    const rango = await proximoRango(queryable, cert.planta_key, serie, false);
    return { serie, modo, plantaKey: cert.planta_key, disponibles: stock.CORRELATIVO.libre,
        numero: rango?.siguiente === null || rango?.siguiente === undefined ? null : Number(rango.siguiente) };
};

/** Aparta el cupo de un duplicado en la transacción que registra su cobro. Repetirlo devuelve el mismo cupo. */
const reservarDuplicado = async (client, { certificadoId, duplicadoId, usuario, permitirPendiente = false }) => {
    const contexto = await contextoReemplazo(client, certificadoId, duplicadoId, true);
    const { cert, modo, serie, fisico, reserva } = contexto;
    if (reserva?.serie === serie) return reserva;
    if (reserva) await cambiarALiberada(client, reserva, 'CAMBIO_DE_MODO_DE_LA_SEDE', usuario);
    const stock = await existencias(client, { ...contexto, reserva: null });
    const falta = faltante(stock, fisico, null, modo);
    if (falta && !reserva && !permitirPendiente) exigirExistencias(stock, fisico, null, modo);
    const { rows: [nueva] } = await client.query(`
        INSERT INTO fg_correlativo_reserva (certificado_id, duplicado_id, planta_key, serie, estado, hojas, stickers, origen, usuario)
        VALUES ($1,$2,$3,$4,$5,$6,$7,'DUPLICADO',$8) RETURNING *
    `, [certificadoId, duplicadoId, cert.planta_key, serie, falta ? 'PENDIENTE' : 'ACTIVA',
        fisico.HOJA.obligatorio ? fisico.HOJA.cantidad : null, fisico.STICKER.obligatorio ? fisico.STICKER.cantidad : null, usuario]);
    if (modo === 'POR_TIPO') await evaluarAlertas(client, cert.planta_key, serie);
    return nueva;
};

/**
 * Entrega el número del reemplazo con la sede bloqueada. El descuento se asienta con `registrar`, cuando ya
 * existe la fila del reemplazo, para que cada movimiento apunte a ella. Todo ocurre en la misma transacción.
 */
const consumirParaReemplazo = async (client, certificadoId, { duplicadoId = null, usuario }) => {
    const contexto = await contextoReemplazo(client, certificadoId, duplicadoId, true);
    const { cert, modo, serie, fisico } = contexto;
    const plantaKey = cert.planta_key;
    let { reserva } = contexto;
    if (reserva && reserva.serie !== serie) reserva = await reservarDuplicado(client, { certificadoId, duplicadoId, usuario });
    if (reserva?.estado === 'PENDIENTE' && modo === 'POR_TIPO') {
        await rebalancear(client, plantaKey, serie);
        reserva = await reservaDuplicado(client, duplicadoId, true);
    }
    exigirExistencias(await existencias(client, { ...contexto, reserva }), fisico, reserva, modo);
    if (modo === 'POR_TIPO' && reserva?.estado === 'PENDIENTE') throw errorNegocio('REEMPLAZO_CUPO_PENDIENTE');
    await bloquearSerie(client, cert.tipo_codigo, false);
    const { nro, rangoId } = await tomarNumero(client, plantaKey, serie).catch((error) => {
        // Sin activar, la emisión no espera a los duplicados cobrados y puede llevarse el último número.
        throw error.codigo === 'CUPO_NO_DISPONIBLE' && reserva ? errorNegocio('REEMPLAZO_CUPO_PENDIENTE') : error;
    });
    if (serie === MIXTO) await exigirNumeroMixtoLibre(client, cert.tipo_codigo, nro);
    const registrar = async (reemplazoId, motivo) => {
        if (reserva) {
            await client.query("UPDATE fg_correlativo_reserva SET estado = 'CONSUMIDA', actualizada_en = clock_timestamp() WHERE id = $1", [reserva.id]);
        }
        const pendiente = (recurso, cantidad, causa) => client.query(`
            INSERT INTO fg_correlativo_material_pendiente (reemplazo_id, planta_key, codigo_dg, recurso, cantidad_prevista, causa, usuario)
            VALUES ($1,$2,$3,$4,$5,$6,$7)`, [reemplazoId, plantaKey, cert.tipo_codigo, recurso, cantidad, causa, usuario]);
        if (modo !== 'POR_TIPO') {
            // Se usó material que nadie contó: queda anotado para conciliar, sin crear ni descontar saldo.
            const { HOJA: hoja, STICKER: sticker } = consumoFisico(cert.tipo_codigo, cert);
            if (hoja.cantidad !== 0) await pendiente('HOJA', hoja.cantidad, 'SEDE_SIN_CONTROL');
            if (sticker.cantidad > 0) await pendiente('STICKER', sticker.cantidad, 'SEDE_SIN_CONTROL');
            return;
        }
        const sinDescontar = await registrarConsumo(client, { plantaKey, serie, tipo: 'CONSUMO', rangoId, certificadoId, desde: nro, hasta: nro,
            usuario, motivo, reemplazoId }, `REM|${reemplazoId}`, reserva, fisico);
        for (const { recurso, cantidad } of sinDescontar) await pendiente(recurso, cantidad, 'SALDO_INSUFICIENTE');
        await evaluarAlertas(client, plantaKey, serie);
    };
    return { nro, rangoId, serie, plantaKey, registrar };
};

/**
 * Cierra un consumo pendiente con la cantidad realmente usada. Con `descontar` sale del saldo del tipo, que debe
 * alcanzar; sin él solo queda constancia, porque ese material nunca entró al control.
 */
const conciliarMaterial = (id, datos, usuario) => enTransaccion(async (client) => {
    if (!await reemplazosInstalados(client)) throw errorNegocio('REEMPLAZOS_NO_INSTALADOS', 503);
    const motivo = exigirMotivo(datos.motivo);
    const cantidad = entero(datos.cantidad);
    if (!Number.isInteger(cantidad) || cantidad > 50) throw errorNegocio('CONCILIACION_INVALIDA', 400);
    const { rows: [previa] } = await client.query('SELECT planta_key FROM fg_correlativo_material_pendiente WHERE id = $1', [entero(id) || 0]);
    if (!previa) throw errorNegocio('PENDIENTE_NO_ENCONTRADO', 404);
    await sedeRangos.bloquearSede(client, previa.planta_key);
    const { rows: [p] } = await client.query(`SELECT m.*, r.certificado_id FROM fg_correlativo_material_pendiente m
        JOIN fg_certificado_reemplazo r ON r.id = m.reemplazo_id WHERE m.id = $1 FOR UPDATE OF m`, [id]);
    if (p.conciliado_en) throw errorNegocio('PENDIENTE_YA_CONCILIADO');
    let movimiento = null;
    if (datos.descontar === true && cantidad > 0) {
        if ((await libres(client, p.planta_key, p.codigo_dg))[p.recurso].libre < cantidad) throw errorNegocio('SALDO_INSUFICIENTE');
        movimiento = await insertarMovimiento(client, { clave: `REM|${p.reemplazo_id}|${p.recurso}`, plantaKey: p.planta_key, serie: p.codigo_dg,
            recurso: p.recurso, tipo: 'CONSUMO', salida: cantidad, certificadoId: p.certificado_id, reemplazoId: p.reemplazo_id, motivo, usuario });
        if (!movimiento) throw errorNegocio('PENDIENTE_YA_CONCILIADO');
        await evaluarAlertas(client, p.planta_key, p.codigo_dg);
    }
    await client.query(`UPDATE fg_correlativo_material_pendiente SET cantidad_real = $2, movimiento_id = $3, conciliado_en = clock_timestamp(),
        conciliado_por = $4, conciliado_motivo = $5 WHERE id = $1`, [id, cantidad, movimiento?.id || null, usuario, motivo]);
    return { id: Number(id), plantaKey: p.planta_key, recurso: p.recurso, codigoDg: p.codigo_dg, cantidad, descontado: Boolean(movimiento) };
});

/** Devuelve el cupo de un duplicado que ya no se va a emitir con número nuevo. */
const liberarDuplicado = async (client, duplicadoId, motivo, usuario) => {
    const previa = await reservaDuplicado(client, duplicadoId);
    if (!previa || previa.estado === 'CONSUMIDA') return false;
    await sedeRangos.bloquearSede(client, previa.planta_key);
    const reserva = await reservaDuplicado(client, duplicadoId, true);
    if (!reserva || reserva.estado === 'CONSUMIDA') return false;
    await cambiarALiberada(client, reserva, motivo, usuario);
    return true;
};

/** Deja constancia de la anulación del número vigente. Ningún número vuelve al stock. */
const registrarAnulacion = async (client, certificadoId, usuario, motivo) => {
    if (!await instalado(client)) return;
    const { rows: [consumo] } = await client.query(`SELECT * FROM fg_correlativo_movimiento
        WHERE certificado_id = $1 AND tipo = 'CONSUMO' AND recurso = 'CORRELATIVO' ORDER BY id DESC LIMIT 1`, [certificadoId]);
    if (!consumo) return;
    await sedeRangos.bloquearSede(client, consumo.planta_key);
    await insertarMovimiento(client, {
        clave: `ANU|${certificadoId}`, plantaKey: consumo.planta_key, serie: consumo.serie, recurso: 'CORRELATIVO', tipo: 'ANULACION',
        rangoId: consumo.rango_id, certificadoId, desde: consumo.numero_desde, hasta: consumo.numero_hasta, origenId: consumo.id,
        motivo, usuario
    });
};

/**
 * Guarda del DEMO compartido. En una sede activada solo lee: no retiene la sede ni el rango mientras la
 * transacción de facturación consulta a NubeFact.
 */
const verificarRangoDemo = async (client, certificado, cupo = null) => {
    // Una sede con recepciones por tipo se evalúa por tipo aunque la activación automática ocurra recién al emitir:
    // así una recepción nueva no se rechaza por buscar el rango mixto anterior.
    if (!modoDemoCompartido() || (await modoSede(client, certificado.planta_key) !== 'POR_TIPO'
        && !await activacionAutomaticaPendiente(client, certificado.planta_key))) {
        return sedeRangos.verificarRangoDemoCompartido(client, certificado);
    }
    const plan = obtenerSedeDemo(String(certificado.planta_key));
    const codigo = String(certificado.tipo_codigo || '');
    if ((plan ? !plan.rangos[codigo] : !['22', '41', '39'].includes(codigo))
        || certificado.estado !== 'BORRADOR' || certificado.numero_certificado) {
        throw errorNegocio('CERTIFICADO_DEMO_NO_AUTORIZADO');
    }
    const { rows: [origen] } = await client.query('SELECT pg_catalog.current_database() AS base');
    if (origen?.base !== 'inspeccion') throw errorNegocio('BASE_DEMO_COMPARTIDA_INCORRECTA');
    const reserva = await reservaVigente(client, certificado.id);
    const serie = reserva?.serie || await serieDe(client, certificado.planta_key, codigo);
    const { rows: [rango] } = await client.query(`
        SELECT id FROM fg_correlativo_certificado_sede r
        WHERE planta_key = $1 AND numero_actual < rango_fin
          AND CASE WHEN $2 = '${MIXTO}' THEN codigo_dg IS NULL AND estado = 'ACTIVO' ELSE codigo_dg = $2 AND estado = 'VIGENTE' END
          AND rango_fin - numero_actual > (SELECT COUNT(*) FROM fg_correlativo_numero_inutilizado i
              WHERE i.rango_id = r.id AND i.compensado_por_id IS NULL AND i.numero > r.numero_actual)
        ORDER BY COALESCE(fecha_recepcion, fecha_asignacion::date), rango_inicio, id LIMIT 1`, [certificado.planta_key, serie]);
    if (!rango && cupo?.enviado) return 'SIN_RANGO';
    if (!rango) throw errorNegocio('RANGO_DEMO_NO_DISPONIBLE');
    if (plan && String(plan.rangos[codigo]) !== String(rango.id)) throw errorNegocio('RANGO_DEMO_PLAN_DESACTUALIZADO');
    return String(rango.id);
};

// --- Recepciones y rangos --------------------------------------------------------------------------

const fechaRecepcionValida = async (client, valor) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(valor || '')) || Number.isNaN(Date.parse(`${valor}T00:00:00Z`))
        || new Date(`${valor}T00:00:00Z`).toISOString().slice(0, 10) !== valor) throw errorNegocio('FECHA_RECEPCION_INVALIDA', 400);
    const { rows: [{ futura }] } = await client.query(
        "SELECT $1::date > (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date AS futura", [valor]);
    if (futura) throw errorNegocio('FECHA_RECEPCION_INVALIDA', 400);
    return valor;
};

const cantidadFisica = (valor) => {
    if (valor === null || valor === undefined || valor === '') return null;
    const cantidad = entero(valor);
    if (!Number.isInteger(cantidad) || cantidad < 0 || cantidad > 2000000000) throw errorNegocio('CANTIDAD_FISICA_INVALIDA', 400);
    return cantidad;
};

/**
 * Con la serie bloqueada en exclusiva no puede haber otra emisión ni otro registro del mismo DG en curso.
 * `rectificacion` describe lo que una rectificación va a retirar, para validar sus números corregidos antes de retirarlo:
 * { id, desde, hasta, rangos } = la propia operación, sus números originales y los rangos de sede que quedarán anulados.
 */
const validarNumerosLibres = async (client, codigoDg, inicio, fin, rectificacion = {}) => {
    const { rows: [{ central, rectifica }] } = await client.query(`SELECT to_regclass('public.fg_almacen_central_tramo') IS NOT NULL AS central,
        to_regclass('public.fg_correlativo_rectificacion') IS NOT NULL AS rectifica`);
    if (rectifica) {
        const { rows: apartados } = await client.query(`SELECT nuevo_desde, nuevo_hasta FROM fg_correlativo_rectificacion
            WHERE serie = $1 AND estado = 'EN_PROCESO' AND nuevo_desde <= $3 AND nuevo_hasta >= $2 AND id <> $4 LIMIT 5`,
        [codigoDg, inicio, fin, rectificacion.id || 0]);
        if (apartados.length) {
            throw errorNegocio('RANGO_RESERVADO_RECTIFICACION', 409, { conflictos: apartados.map((r) => ({
                desde: Number(r.nuevo_desde), hasta: Number(r.nuevo_hasta), serie: codigoDg })) });
        }
    }
    if (central) {
        const { rows: guardados } = await client.query(`SELECT numero_desde, numero_hasta FROM fg_almacen_central_tramo
            WHERE serie = $1 AND numero_desde <= $3 AND numero_hasta >= $2
              AND NOT COALESCE(greatest(numero_desde, $2) >= $4::bigint AND least(numero_hasta, $3) <= $5::bigint, false)
            ORDER BY numero_desde LIMIT 5`, [codigoDg, inicio, fin, rectificacion.desde ?? null, rectificacion.hasta ?? null]);
        if (guardados.length) {
            throw errorNegocio('RANGO_EN_ALMACEN_CENTRAL', 409, { conflictos: guardados.map((r) => ({
                sede: 'Almacén central', desde: Number(r.numero_desde), hasta: Number(r.numero_hasta), serie: codigoDg })) });
        }
    }
    // Cada código DG tiene su propia numeración: solo se compara con el mismo código y su ciclo vigente, en todas las sedes.
    const { rows: cruces } = await client.query(`
        SELECT r.id, r.planta_key, p.nombre AS sede, r.rango_inicio, r.rango_fin, r.codigo_dg
        FROM fg_correlativo_certificado_sede r LEFT JOIN fg_planta p ON p.key = r.planta_key
        WHERE r.codigo_dg = $1 AND r.ciclo = fg_corr_ciclo_vigente($1) AND r.estado <> 'ANULADO' AND r.rango_inicio <= $3 AND r.rango_fin >= $2
          AND NOT (r.id = ANY($4::bigint[]))
        ORDER BY r.rango_inicio LIMIT 5`, [codigoDg, inicio, fin, rectificacion.rangos || []]);
    if (cruces.length) {
        throw errorNegocio('RANGO_SE_SOLAPA', 409, { conflictos: cruces.map((r) => ({
            desde: Number(r.rango_inicio), hasta: Number(r.rango_fin), serie: r.codigo_dg })) });
    }
    // Un rango histórico sin tipo todavía puede entregar sus números sin usar con este mismo código DG.
    const { rows: mixtos } = await client.query('SELECT numero_desde, numero_hasta FROM fg_corr_mixtos_en_conflicto($1, $2, $3) ORDER BY 1 LIMIT 5',
        [codigoDg, inicio, fin]);
    if (mixtos.length) {
        throw errorNegocio('RANGO_CRUZA_MIXTO', 409, { conflictos: mixtos.map((r) => ({
            desde: Number(r.numero_desde), hasta: Number(r.numero_hasta), serie: MIXTO })) });
    }
    const { rows: usados } = await client.query(`
        SELECT DISTINCT n FROM (
            SELECT CASE WHEN split_part(numero, '-', 3) ~ '^[0-9]{1,15}$' THEN split_part(numero, '-', 3)::bigint END AS n
            FROM fg_certificado_numero WHERE split_part(numero, '-', 2) = $1 AND ciclo = fg_corr_ciclo_vigente($1)
        ) x WHERE n BETWEEN $2 AND $3 ORDER BY n LIMIT 20`, [codigoDg, inicio, fin]);
    if (usados.length) throw errorNegocio('RANGO_REUTILIZA_NUMEROS_USADOS', 409, { numeros: usados.map((r) => Number(r.n)) });
    const { rows: inutilizados } = await client.query(`SELECT numero FROM fg_correlativo_numero_inutilizado
        WHERE serie = $1 AND ciclo = fg_corr_ciclo_vigente($1) AND numero BETWEEN $2 AND $3 AND compensado_por_id IS NULL ORDER BY numero LIMIT 20`,
    [codigoDg, inicio, fin]);
    if (inutilizados.length) {
        throw errorNegocio('RANGO_CON_NUMEROS_INUTILIZADOS', 409, { numeros: inutilizados.map((r) => Number(r.numero)) });
    }
};

/** Un rango sin tipo no puede entregar un número que ya pertenece a un rango o a un certificado del mismo código DG. */
const exigirNumeroMixtoLibre = async (client, codigoDg, numero) => {
    const { rowCount } = await client.query(`
        SELECT 1 FROM fg_correlativo_certificado_sede WHERE codigo_dg = $1 AND ciclo = fg_corr_ciclo_vigente($1) AND estado <> 'ANULADO'
            AND $2::bigint BETWEEN rango_inicio AND rango_fin
        UNION ALL SELECT 1 FROM fg_almacen_central_tramo WHERE serie = $1 AND $2::bigint BETWEEN numero_desde AND numero_hasta LIMIT 1`, [codigoDg, numero]);
    if (rowCount) throw errorNegocio('MIXTO_NUMERO_ASIGNADO', 409, { serie: codigoDg, numeros: [numero] });
};

const normalizarRecepcion = async (client, datos) => {
    const { rows: [tipo] } = await client.query(
        'SELECT clave, codigo, ancho_correlativo FROM fg_tipo_certificado WHERE clave = $1 AND activo', [datos.tipoCertificado || null]);
    if (!tipo?.codigo) throw errorNegocio('TIPO_INVALIDO', 400);
    if (!tipo.ancho_correlativo) throw errorNegocio('TIPO_SIN_NUMERACION', 400);
    const inicio = entero(datos.rangoInicio);
    const fin = entero(datos.rangoFin);
    if (!Number.isSafeInteger(inicio) || inicio < 1) throw errorNegocio('RANGO_INICIO_INVALIDO', 400);
    if (!Number.isSafeInteger(fin) || fin < inicio) throw errorNegocio('RANGO_FIN_INVALIDO', 400);
    if (String(fin).length > Number(tipo.ancho_correlativo)) throw errorNegocio('NUMERO_EXCEDE_FORMATO', 400);
    const responsable = texto(datos.responsable, 150);
    if (!responsable) throw errorNegocio('RESPONSABLE_REQUERIDO', 400);
    return { tipo, inicio, fin, responsable, fecha: await fechaRecepcionValida(client, datos.fechaRecepcion),
        hojas: cantidadFisica(datos.hojas), stickers: cantidadFisica(datos.stickers) };
};

/** Requiere la sede ya bloqueada. */
const insertarRecepcion = async (client, plantaKey, r, { clave, documento, observacion, origenId = null, motivo, usuario }) => {
    const { rows: [rango] } = await client.query(`
        INSERT INTO fg_correlativo_certificado_sede (planta_key, rango_inicio, rango_fin, numero_actual, estado, tipo_certificado_clave,
            codigo_dg, fecha_recepcion, responsable, hojas, stickers, documento, observacion, usuario_registro, rango_origen_id)
        VALUES ($1,$2,$3,$4,'VIGENTE',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id, cantidad
    `, [plantaKey, r.inicio, r.fin, r.inicio - 1, r.tipo.clave, r.tipo.codigo, r.fecha, r.responsable, r.hojas, r.stickers,
        texto(documento, 100), texto(observacion, 500), usuario, origenId]);
    const base = { plantaKey, serie: r.tipo.codigo, tipo: 'RECEPCION', rangoId: rango.id, documento, motivo, usuario };
    await insertarMovimiento(client, { ...base, clave: `${clave}|CORRELATIVO`, recurso: 'CORRELATIVO', entrada: rango.cantidad,
        desde: r.inicio, hasta: r.fin });
    if (r.hojas) await insertarMovimiento(client, { ...base, clave: `${clave}|HOJA`, recurso: 'HOJA', entrada: r.hojas });
    if (r.stickers) await insertarMovimiento(client, { ...base, clave: `${clave}|STICKER`, recurso: 'STICKER', entrada: r.stickers });
    return Number(rango.id);
};

/** Bloquea sede y rango, en ese orden, y entrega la versión vigente del rango. */
const bloquearRango = async (client, id) => {
    const previo = await sedeRangos.obtenerRangoPorId(client, entero(id) || 0);
    if (!previo) throw errorNegocio('RANGO_NO_ENCONTRADO', 404);
    await sedeRangos.bloquearSede(client, previo.planta_key);
    const { rows: [rango] } = await client.query('SELECT * FROM fg_correlativo_certificado_sede WHERE id = $1 FOR UPDATE', [id]);
    return rango;
};

const datosEditables = (datos, rango) => ({
    documento: datos.documento === undefined ? rango.documento : texto(datos.documento, 100),
    observacion: datos.observacion === undefined ? rango.observacion : texto(datos.observacion, 500)
});

const editarRango = async (id, datos) => {
    const previo = await sedeRangos.obtenerRangoPorId(db, entero(id) || 0);
    if (!previo) throw errorNegocio('RANGO_NO_ENCONTRADO', 404);
    const tieneKardex = await instalado(db);
    const numeros = { rango_inicio: datos.rangoInicio, rango_fin: datos.rangoFin };
    const cambiaNumeros = (rango) => (numeros.rango_inicio !== undefined && Number(numeros.rango_inicio) !== Number(rango.rango_inicio))
        || (numeros.rango_fin !== undefined && Number(numeros.rango_fin) !== Number(rango.rango_fin));
    if (!tieneKardex) {
        return sedeRangos.editarRango(id, { ...numeros, fechaAsignacion: datos.fechaAsignacion, observacion: datos.observacion });
    }
    return enTransaccion(async (client) => {
        const rango = await bloquearRango(client, id);
        if (['CERRADO', 'ANULADO'].includes(rango.estado)) throw errorNegocio('RANGO_CERRADO_NO_EDITABLE');
        const { documento, observacion } = datosEditables(datos, rango);
        if (rango.codigo_dg) {
            // Los números, las hojas y los stickers salieron del Almacén central: se corrigen anulando la recepción, que los
            // devuelve allí, y recibiéndola de nuevo.
            const cambiaCantidad = (nueva, previa) => nueva !== undefined && Number(cantidadFisica(nueva)) !== Number(previa);
            if (cambiaNumeros(rango) || cambiaCantidad(datos.hojas, rango.hojas) || cambiaCantidad(datos.stickers, rango.stickers)) {
                throw errorNegocio('RECEPCION_NO_MODIFICABLE');
            }
            // El responsable es quien registró la recepción: no se reemplaza a mano.
            const fecha = datos.fechaRecepcion === undefined ? null : await fechaRecepcionValida(client, datos.fechaRecepcion);
            return (await client.query(`UPDATE fg_correlativo_certificado_sede SET documento = $2, observacion = $3,
                fecha_recepcion = COALESCE($4::date, fecha_recepcion), fecha_modificacion = CURRENT_TIMESTAMP WHERE id = $1 RETURNING *`,
            [id, documento, observacion, fecha])).rows[0];
        }
        if (cambiaNumeros(rango)) {
            if (await modoSede(client, rango.planta_key) === 'POR_TIPO') throw errorNegocio('RECEPCION_NO_MODIFICABLE');
            const inicio = numeros.rango_inicio === undefined ? Number(rango.rango_inicio) : entero(numeros.rango_inicio);
            const fin = numeros.rango_fin === undefined ? Number(rango.rango_fin) : entero(numeros.rango_fin);
            if (!Number.isSafeInteger(inicio) || inicio < 1) throw errorNegocio('RANGO_INICIO_INVALIDO', 400);
            if (!Number.isSafeInteger(fin) || fin < inicio) throw errorNegocio('RANGO_FIN_INVALIDO', 400);
            if (Number(rango.numero_actual) >= Number(rango.rango_inicio)) {
                if (inicio !== Number(rango.rango_inicio)) throw errorNegocio('RANGO_INICIO_BLOQUEADO');
                if (fin < Number(rango.numero_actual)) throw errorNegocio('RANGO_MAXIMO_BLOQUEADO');
            }
            await client.query(`UPDATE fg_correlativo_certificado_sede SET rango_inicio = $2::bigint, rango_fin = $3::bigint,
                numero_actual = CASE WHEN numero_actual >= rango_inicio THEN numero_actual ELSE $2::bigint - 1 END,
                estado = CASE WHEN numero_actual >= rango_inicio AND numero_actual >= $3::bigint THEN 'AGOTADO' ELSE estado END WHERE id = $1`,
            [id, inicio, fin]);
        }
        return (await client.query(`UPDATE fg_correlativo_certificado_sede SET observacion = $2, documento = $3,
            fecha_modificacion = CURRENT_TIMESTAMP WHERE id = $1 RETURNING *`, [id, observacion, documento])).rows[0];
    });
};

const contarInutilizados = async (client, rango) => Number((await client.query(`
    SELECT COUNT(*) AS n FROM fg_correlativo_numero_inutilizado
    WHERE rango_id = $1 AND numero > $2 AND compensado_por_id IS NULL`, [rango.id, rango.numero_actual])).rows[0].n);

/**
 * Registros que prueban que un rango mixto se usó. El contador y el estado no bastan: pudieron cargarse a mano.
 * Un certificado de otra sede con un número del rango también cuenta, porque deja su procedencia en duda.
 */
const evidenciaDeUso = async (queryable, rango) => {
    const { rows: [e] } = await queryable.query(`
        WITH numeros AS (
            SELECT planta_key, certificado_id FROM fg_certificado_numero
            WHERE CASE WHEN split_part(numero, '-', 3) ~ '^[0-9]{1,15}$' THEN split_part(numero, '-', 3)::bigint END BETWEEN $3 AND $4
        )
        SELECT (SELECT COUNT(DISTINCT certificado_id) FROM numeros WHERE planta_key = $2)::int AS certificados,
               (SELECT COUNT(DISTINCT certificado_id) FROM numeros WHERE planta_key <> $2)::int AS certificados_otras_sedes,
               (SELECT COUNT(*) FROM fg_correlativo_movimiento WHERE rango_id = $1 AND tipo = 'CONSUMO')::int AS consumos,
               (SELECT COUNT(*) FROM fg_correlativo_numero_inutilizado WHERE rango_id = $1 AND compensado_por_id IS NULL)::int AS inutilizados,
               (SELECT COUNT(*) FROM fg_certificado_reemplazo WHERE rango_id = $1)::int AS reemplazos,
               (SELECT COUNT(*) FROM fg_correlativo_certificado_sede WHERE rango_origen_id = $1)::int AS regularizaciones
    `, [rango.id, rango.planta_key, rango.rango_inicio, rango.rango_fin]);
    const { certificados_otras_sedes: certificadosOtrasSedes, ...resto } = e;
    const evidencia = { ...resto, certificadosOtrasSedes };
    return { evidencia, conUso: Object.values(evidencia).some((n) => n > 0) };
};

/** Rangos de la sede que todavía entregan números, sin contar el indicado. */
const otrosRangosConNumeros = async (queryable, rango) => (await queryable.query(`SELECT COUNT(*)::int AS n FROM fg_correlativo_certificado_sede
    WHERE planta_key = $1 AND id <> $2 AND estado IN ('ACTIVO', 'VIGENTE') AND numero_actual < rango_fin`, [rango.planta_key, rango.id])).rows[0].n;

const estaAnulado = async (queryable, rango) => rango.estado === 'ANULADO' || (!rango.codigo_dg && rango.estado === 'CERRADO'
    && (await queryable.query('SELECT 1 FROM fg_correlativo_movimiento WHERE clave = $1', [`ANU|${rango.id}`])).rowCount > 0);

/**
 * Qué admite el botón Anular y por qué: ANULAR si el rango no tiene uso comprobable, CERRAR si conserva saldo
 * tras usarse, ARCHIVAR si terminó y hay registros que dependen de él, o nada. Solo lee; quien modifica la repite
 * con la sede bloqueada.
 */
const evaluarEliminacion = async (queryable, rango) => {
    const mixto = !rango.codigo_dg;
    const serie = rango.codigo_dg || MIXTO;
    const entregados = Math.max(0, Number(rango.numero_actual) - Number(rango.rango_inicio) + 1);
    const inutilizados = await contarInutilizados(queryable, rango);
    const restantes = Number(rango.rango_fin) - Number(rango.numero_actual) - inutilizados;
    const historica = await modoSede(queryable, rango.planta_key) !== 'POR_TIPO';
    const stock = await libres(queryable, rango.planta_key, serie);
    const base = { entregados, inutilizados, restantes, reservados: stock.CORRELATIVO.reservado };
    const rechazo = (accion, codigo, detalles) => ({ ...base, accion, permitido: false, codigo, mensaje: MENSAJES[codigo], ...detalles });

    if (rango.archivado_en) return rechazo(null, 'RANGO_YA_ARCHIVADO');
    if (await estaAnulado(queryable, rango)) return rechazo(null, 'RANGO_CERRADO_NO_EDITABLE');
    const sinMas = restantes <= 0 && entregados + inutilizados > 0;
    if (['AGOTADO', 'CERRADO'].includes(rango.estado) || (!mixto && sinMas)) {
        // Sin la migración 017 no hay dónde anotar el archivo: se conserva el rechazo anterior.
        if (!await reemplazosInstalados(queryable)) {
            return rechazo(null, rango.estado === 'CERRADO' ? 'RANGO_CERRADO_NO_EDITABLE' : 'RANGO_USADO_COMPLETO');
        }
        const terminado = { ...base, permitido: true, archivable: true, sedeSinNumeros: await otrosRangosConNumeros(queryable, rango) === 0 };
        const { evidencia, conUso } = mixto ? await evidenciaDeUso(queryable, rango) : { conUso: true };
        const codigo = conUso ? 'RANGO_USADO_COMPLETO' : 'RANGO_SIN_EVIDENCIA';
        return { ...terminado, accion: conUso ? 'ARCHIVAR' : 'ANULAR', requiereDeclaracion: !conUso, evidencia, codigo, mensaje: MENSAJES[codigo] };
    }
    const { rows: [{ pendientes }] } = await queryable.query(`SELECT COUNT(*)::int AS pendientes FROM fg_correlativo_reserva
        WHERE planta_key = $1 AND serie = $2 AND (estado = 'PENDIENTE' OR (estado = 'ACTIVA' AND $2 = '${MIXTO}'))`, [rango.planta_key, serie]);

    if (entregados || inutilizados) {
        if (restantes <= 0) return rechazo(null, 'RANGO_USADO_COMPLETO');
        if (mixto && historica) return rechazo('CERRAR', 'SEDE_NO_ACTIVADA');
        if (pendientes || stock.CORRELATIVO.libre < restantes) return rechazo('CERRAR', 'RANGO_CON_RESERVAS');
        return { ...base, accion: 'CERRAR', permitido: true };
    }
    if (mixto) {
        // Certificados de la sede numerados dentro del rango aunque su contador no haya avanzado: los números ya se usaron.
        const { rows: [{ emitidos }] } = await queryable.query(`SELECT COUNT(DISTINCT certificado_id)::int AS emitidos
            FROM ${await reemplazosInstalados(queryable) ? 'fg_certificado_numero' : '(SELECT id AS certificado_id, planta_key, numero_certificado AS numero FROM fg_certificado) n'}
            WHERE planta_key = $1 AND CASE WHEN split_part(numero, '-', 3) ~ '^[0-9]{1,15}$'
                THEN split_part(numero, '-', 3)::bigint END BETWEEN $2 AND $3`, [rango.planta_key, rango.rango_inicio, rango.rango_fin]);
        if (emitidos) return rechazo('ANULAR', 'RECEPCION_CON_CONSUMO', { emitidos });
    }
    if (mixto && historica) {
        // Sin activar no hay reservas: los cobros por emitir de la sede son los que dependen de su rango mixto.
        // Una sede que volvió al modo anterior puede conservar reservas; también saldrían de este rango.
        const { rows: [{ cobros }] } = await queryable.query(`SELECT (SELECT COUNT(*) FROM (${SIN_RESERVA_SQL}) x)::int
            + (SELECT COUNT(*) FROM fg_correlativo_reserva WHERE planta_key = $1 AND estado IN ('ACTIVA', 'PENDIENTE'))::int AS cobros`, [rango.planta_key]);
        if (cobros) return rechazo('ANULAR', 'RANGO_CON_COBROS', { cobros });
        return { ...base, accion: 'ANULAR', permitido: true, dejaSinNumeros: true };
    }
    if (stock.CORRELATIVO.libre < restantes || (mixto && pendientes)) return rechazo('ANULAR', 'RANGO_CON_RESERVAS');
    for (const [recurso, cantidad] of [['HOJA', rango.hojas], ['STICKER', rango.stickers]]) {
        if (stock[recurso].saldo < Number(cantidad || 0)) return rechazo('ANULAR', 'RECEPCION_CON_MATERIAL_USADO');
        if (stock[recurso].libre < Number(cantidad || 0)) return rechazo('ANULAR', 'RANGO_CON_RESERVAS');
    }
    return { ...base, accion: 'ANULAR', permitido: true };
};

const compensarRecepcion = (client, m, motivo, usuario) => insertarMovimiento(client, { clave: `COMP|${m.id}`, plantaKey: m.planta_key,
    serie: m.serie, recurso: m.recurso, tipo: 'COMPENSACION', salida: m.entrada, rangoId: m.rango_id, desde: m.numero_desde,
    hasta: m.numero_hasta, origenId: m.id, motivo, usuario });

/** Lo que llegó del Almacén central vuelve a él; una recepción anterior al central no tiene a dónde volver. */
const devolverAlCentral = async (client, m, solicitud, motivo, usuario) => {
    if (!m.clave.startsWith('CEN|')) return false;
    await client.query(`
        INSERT INTO fg_almacen_central_movimiento (solicitud, serie, tipo_certificado_clave, recurso, tipo, entrada, numero_desde, numero_hasta,
            anula_solicitud, documento, observacion, usuario)
        SELECT $1, serie, tipo_certificado_clave, recurso, 'DEVOLUCION', salida, numero_desde, numero_hasta, solicitud, documento, $2, $3
        FROM fg_almacen_central_movimiento WHERE solicitud = $4 AND recurso = $5 AND tipo = 'DISTRIBUCION'`,
    [solicitud, motivo, usuario, m.clave.split('|')[1], m.recurso]);
    return true;
};

/** Un mixto que quedó en cero por anularlo no debe avisar "sin correlativos" cuando la sede se active. */
const silenciarMixtoVacio = (client, plantaKey) => client.query(`UPDATE fg_correlativo_saldo SET nivel_alertado = 'ROJO'
    WHERE planta_key = $1 AND serie = '${MIXTO}' AND recurso = 'CORRELATIVO' AND saldo = 0`, [plantaKey]);

/** Oculta del listado habitual un rango terminado. No cambia sus números, sus movimientos ni sus certificados. */
const archivarRango = (id, datos, usuario) => enTransaccion(async (client) => {
    if (!await instalado(client)) throw errorNegocio('KARDEX_NO_INSTALADO', 503);
    if (!await reemplazosInstalados(client)) throw errorNegocio('REEMPLAZOS_NO_INSTALADOS', 503);
    const motivo = exigirMotivo(datos.motivo);
    const rango = await bloquearRango(client, id);
    if (rango.archivado_en) return { ...rango, repetida: true };
    // Un rango ya anulado también puede archivarse: solo cambia dónde se ve.
    if (!await estaAnulado(client, rango) && !(await evaluarEliminacion(client, rango)).archivable) throw errorNegocio('RANGO_NO_ARCHIVABLE');
    // Una recepción cuyos últimos números se inutilizaron sigue VIGENTE aunque ya no le quede ninguno.
    const { rows: [archivado] } = await client.query(`UPDATE fg_correlativo_certificado_sede SET
        estado = CASE WHEN estado = 'VIGENTE' THEN 'CERRADO' ELSE estado END,
        fecha_cierre = CASE WHEN estado = 'VIGENTE' THEN CURRENT_TIMESTAMP ELSE fecha_cierre END,
        archivado_en = clock_timestamp(), archivado_por = $2, archivado_motivo = $3, fecha_modificacion = CURRENT_TIMESTAMP
        WHERE id = $1 RETURNING *`, [rango.id, usuario, motivo]);
    return archivado;
});

/**
 * Anula una recepción sin uso: nunca borra la fila. Las recepciones por tipo se compensan movimiento por movimiento y
 * su material vuelve al Almacén central si salió de él.
 * El mixto no admite el estado ANULADO en la base: queda CERRADO, y su movimiento ANU| lo distingue de un cierre normal.
 */
const anularRecepcion = (id, datos, usuario) => enTransaccion(async (client) => {
    if (!await instalado(client)) throw errorNegocio('KARDEX_NO_INSTALADO', 503);
    const motivo = exigirMotivo(datos.motivo);
    const rango = await bloquearRango(client, id);
    if (await estaAnulado(client, rango)) return { ...rango, repetida: true };
    const evaluacion = await evaluarEliminacion(client, rango);
    if (evaluacion.accion === 'CERRAR') throw errorNegocio('RECEPCION_CON_CONSUMO');
    if (evaluacion.accion === 'ARCHIVAR' || !evaluacion.permitido) {
        throw errorNegocio(evaluacion.codigo, 409, { cobros: evaluacion.cobros, evidencia: evaluacion.evidencia });
    }
    if (evaluacion.requiereDeclaracion) {
        if (datos.confirmaSinUso !== true) throw errorNegocio('DECLARACION_SIN_USO_REQUERIDA', 409, { entregados: evaluacion.entregados });
        // Cantidad cero: el contador histórico no se corrige ni devuelve números. Solo queda constancia de quién lo declaró.
        await insertarMovimiento(client, { clave: `ANU|${rango.id}`, plantaKey: rango.planta_key, serie: MIXTO, recurso: 'CORRELATIVO',
            tipo: 'ANULACION', rangoId: rango.id, desde: rango.rango_inicio, hasta: rango.rango_fin, motivo, usuario });
        await silenciarMixtoVacio(client, rango.planta_key);
        const { rows: [anulado] } = await client.query(`UPDATE fg_correlativo_certificado_sede SET estado = 'CERRADO',
            fecha_cierre = COALESCE(fecha_cierre, CURRENT_TIMESTAMP), fecha_modificacion = CURRENT_TIMESTAMP WHERE id = $1 RETURNING *`, [rango.id]);
        return { ...anulado, evidencia: evaluacion.evidencia, declaradoSinUso: true };
    }
    if (evaluacion.dejaSinNumeros && datos.confirmaSinNumeros !== true) throw errorNegocio('SEDE_QUEDARIA_SIN_NUMEROS');
    if (!rango.codigo_dg) {
        // Sin activar, el rango aún no figura en el kardex: se asienta su saldo para que la anulación quede registrada.
        if (evaluacion.dejaSinNumeros) {
            await insertarMovimiento(client, { clave: `ANI|${rango.id}`, plantaKey: rango.planta_key, serie: MIXTO, recurso: 'CORRELATIVO',
                tipo: 'SALDO_INICIAL', entrada: evaluacion.restantes, rangoId: rango.id, desde: rango.rango_inicio, hasta: rango.rango_fin, motivo, usuario });
        }
        const cerrado = await cerrarBloqueado(client, rango, motivo, usuario, 'ANU');
        if (evaluacion.dejaSinNumeros) await silenciarMixtoVacio(client, rango.planta_key);
        else await evaluarAlertas(client, rango.planta_key, MIXTO);
        return cerrado;
    }
    await bloquearSerie(client, rango.codigo_dg, true);
    const { rows: recepciones } = await client.query(
        "SELECT * FROM fg_correlativo_movimiento WHERE rango_id = $1 AND tipo = 'RECEPCION' ORDER BY id", [id]);
    for (const m of recepciones) await compensarRecepcion(client, m, motivo, usuario);
    const { rows: [anulado] } = await client.query(`UPDATE fg_correlativo_certificado_sede SET estado = 'ANULADO',
        fecha_cierre = CURRENT_TIMESTAMP, fecha_modificacion = CURRENT_TIMESTAMP WHERE id = $1 RETURNING *`, [id]);
    // Con el rango ya anulado, sus números pueden volver a figurar en el central.
    const devolucion = randomUUID();
    let devuelto = false;
    for (const m of recepciones) devuelto = await devolverAlCentral(client, m, devolucion, motivo, usuario) || devuelto;
    await evaluarAlertas(client, rango.planta_key, rango.codigo_dg);
    return { ...anulado, devueltoAlCentral: devuelto };
});

/** Cierra un rango con la sede bloqueada. Nunca deja reservas sin respaldo. */
const cerrarBloqueado = async (client, rango, motivo, usuario, prefijo = 'CIE') => {
    const serie = rango.codigo_dg || MIXTO;
    const restantes = Number(rango.rango_fin) - Number(rango.numero_actual) - await contarInutilizados(client, rango);
    const { rows: [{ pendientes }] } = await client.query(`SELECT COUNT(*)::int AS pendientes FROM fg_correlativo_reserva
        WHERE planta_key = $1 AND serie = $2 AND (estado = 'PENDIENTE' OR (estado = 'ACTIVA' AND $2 = '${MIXTO}'))`, [rango.planta_key, serie]);
    const stock = await libres(client, rango.planta_key, serie);
    if (pendientes || stock.CORRELATIVO.libre < restantes) {
        throw errorNegocio('RANGO_CON_RESERVAS', 409, { pendientes, reservados: stock.CORRELATIVO.reservado });
    }
    if (restantes > 0) {
        await insertarMovimiento(client, { clave: `${prefijo}|${rango.id}`, plantaKey: rango.planta_key, serie, recurso: 'CORRELATIVO',
            tipo: 'CIERRE', salida: restantes, rangoId: rango.id, desde: Number(rango.numero_actual) + 1, hasta: rango.rango_fin,
            motivo, usuario });
    }
    const { rows: [cerrado] } = await client.query(`UPDATE fg_correlativo_certificado_sede SET estado = 'CERRADO',
        fecha_cierre = CURRENT_TIMESTAMP, fecha_modificacion = CURRENT_TIMESTAMP WHERE id = $1 RETURNING *`, [rango.id]);
    return cerrado;
};

const cerrarRango = async (id, datos, usuario) => {
    if (!await instalado(db)) return sedeRangos.cerrarRango(id);
    return enTransaccion(async (client) => {
        const rango = await bloquearRango(client, id);
        if (rango.estado === 'CERRADO') return { mensaje: 'El rango ya se encontraba cerrado.', ...rango };
        if (rango.estado === 'ANULADO') throw errorNegocio('RANGO_CERRADO_NO_EDITABLE');
        if (!rango.codigo_dg && rango.estado === 'ACTIVO' && await modoSede(client, rango.planta_key) !== 'POR_TIPO') {
            throw errorNegocio('SEDE_NO_ACTIVADA');
        }
        const cerrado = await cerrarBloqueado(client, rango, exigirMotivo(datos?.motivo), usuario);
        await evaluarAlertas(client, rango.planta_key, rango.codigo_dg || MIXTO);
        return { mensaje: 'Rango cerrado correctamente.', ...cerrado };
    });
};

// --- Ajustes ----------------------------------------------------------------------------------------

const registrarAjuste = (datos, usuario) => enTransaccion(async (client) => {
    if (!await instalado(client)) throw errorNegocio('KARDEX_NO_INSTALADO', 503);
    const { plantaKey, recurso, tipo } = datos;
    const serie = String(datos.serie || '');
    const motivo = exigirMotivo(datos.motivo);
    const clave = `AJU|${exigirIdempotencia(datos.idempotencia)}`;
    if (!RECURSOS.includes(recurso) || !serie || !['AJUSTE', 'PERDIDA', 'DETERIORO', 'INUTILIZACION'].includes(tipo)
        || (serie === MIXTO && recurso !== 'CORRELATIVO')) throw errorNegocio('AJUSTE_INVALIDO', 400);
    // El stock de una sede solo entra desde el Almacén central: un ajuste corrige faltantes, nunca suma.
    if (datos.sentido !== undefined && datos.sentido !== 'SALIDA') throw errorNegocio('AJUSTE_NO_SUMA_STOCK');
    await sedeRangos.bloquearSede(client, plantaKey);
    const { rows: [previo] } = await client.query('SELECT * FROM fg_correlativo_movimiento WHERE clave = $1', [clave]);
    if (previo) {
        if (previo.planta_key !== plantaKey || previo.serie !== serie || previo.recurso !== recurso || previo.tipo !== tipo) {
            throw errorNegocio('IDEMPOTENCIA_CONFLICTO');
        }
        return { id: Number(previo.id), repetido: true, degradadas: 0 };
    }
    const { rowCount: serieExiste } = await client.query('SELECT 1 FROM fg_tipo_certificado WHERE codigo = $1', [serie]);
    if (!serieExiste && serie !== MIXTO) throw errorNegocio('TIPO_INVALIDO', 400);
    let cantidad = entero(datos.cantidad);
    let rango = null;
    let desde = null;
    let hasta = null;
    if (recurso === 'CORRELATIVO') {
        desde = entero(datos.numeroDesde);
        hasta = entero(datos.numeroHasta ?? datos.numeroDesde);
        if (!(desde >= 1 && hasta >= desde)) throw errorNegocio('AJUSTE_INVALIDO', 400);
        if (serie === MIXTO && await modoSede(client, plantaKey) !== 'POR_TIPO') throw errorNegocio('SEDE_NO_ACTIVADA');
        ({ rows: [rango] } = await client.query(`SELECT * FROM fg_correlativo_certificado_sede
            WHERE planta_key = $1 AND COALESCE(codigo_dg, '${MIXTO}') = $2 AND estado IN ('VIGENTE', 'ACTIVO')
              AND rango_inicio <= $3 AND rango_fin >= $4 FOR UPDATE`, [plantaKey, serie, desde, hasta]));
        if (!rango || desde <= Number(rango.numero_actual)) throw errorNegocio('NUMERO_YA_ENTREGADO');
        cantidad = hasta - desde + 1;
    } else if (!Number.isSafeInteger(cantidad) || cantidad < 1) throw errorNegocio('AJUSTE_INVALIDO', 400);

    const stock = await libres(client, plantaKey, serie);
    if (stock[recurso].reservado > 0 && stock[recurso].libre < cantidad && datos.aceptarReservasAfectadas !== true) {
        throw errorNegocio('AJUSTE_AFECTA_RESERVAS', 409, { disponibles: stock[recurso].libre, reservados: stock[recurso].reservado });
    }
    const movimiento = await insertarMovimiento(client, { clave, plantaKey, serie, recurso, tipo, salida: cantidad,
        rangoId: rango?.id, desde, hasta, documento: datos.documento, motivo, usuario });
    if (rango) {
        await client.query(`INSERT INTO fg_correlativo_numero_inutilizado (rango_id, serie, numero, movimiento_id)
            SELECT $1, $2, n, $5 FROM generate_series($3::bigint, $4::bigint) n`, [rango.id, serie, desde, hasta, movimiento.id]);
    }
    const { degradadas } = await rebalancear(client, plantaKey, serie);
    await evaluarAlertas(client, plantaKey, serie);
    return { id: Number(movimiento.id), repetido: false, degradadas };
});

const compensarMovimiento = (id, datos, usuario) => enTransaccion(async (client) => {
    if (!await instalado(client)) throw errorNegocio('KARDEX_NO_INSTALADO', 503);
    const motivo = exigirMotivo(datos.motivo);
    const { rows: [m] } = await client.query('SELECT * FROM fg_correlativo_movimiento WHERE id = $1', [entero(id) || 0]);
    // Hojas o stickers que llegaron del central sin números: no tienen rango que anular, se devuelven desde el Kardex.
    const sueltaDelCentral = m?.tipo === 'RECEPCION' && !m.rango_id && m.clave.startsWith('CEN|');
    if (!m || !(sueltaDelCentral || ['AJUSTE', 'PERDIDA', 'DETERIORO', 'INUTILIZACION'].includes(m.tipo))) throw errorNegocio('COMPENSACION_NO_PERMITIDA');
    await sedeRangos.bloquearSede(client, m.planta_key);
    if (sueltaDelCentral) await bloquearSerie(client, m.serie, true);
    if (m.recurso === 'CORRELATIVO') {
        const { rows: [rango] } = await client.query(
            'SELECT * FROM fg_correlativo_certificado_sede WHERE id = $1 FOR UPDATE', [m.rango_id]);
        // Un número que la emisión ya saltó no puede volver: se entregaría fuera de orden.
        if (!['VIGENTE', 'ACTIVO'].includes(rango.estado) || Number(m.numero_desde) <= Number(rango.numero_actual)) {
            throw errorNegocio('COMPENSACION_NO_PERMITIDA');
        }
    }
    const devuelve = Number(m.salida) > 0;
    if (!devuelve && (await libres(client, m.planta_key, m.serie))[m.recurso].libre < Number(m.entrada)) throw errorNegocio('SALDO_INSUFICIENTE');
    const compensacion = await insertarMovimiento(client, { clave: `COMP|${m.id}`, plantaKey: m.planta_key, serie: m.serie,
        recurso: m.recurso, tipo: 'COMPENSACION', entrada: m.salida, salida: m.entrada, rangoId: m.rango_id,
        desde: m.numero_desde, hasta: m.numero_hasta, origenId: m.id, motivo, usuario });
    if (!compensacion) throw errorNegocio('COMPENSACION_NO_PERMITIDA');
    await client.query('UPDATE fg_correlativo_numero_inutilizado SET compensado_por_id = $2 WHERE movimiento_id = $1', [m.id, compensacion.id]);
    if (sueltaDelCentral) await devolverAlCentral(client, m, randomUUID(), motivo, usuario);
    await rebalancear(client, m.planta_key, m.serie);
    await evaluarAlertas(client, m.planta_key, m.serie, { repuestos: devuelve ? [m.recurso] : [] });
    return { id: Number(compensacion.id), plantaKey: m.planta_key };
});

// --- Configuración y activación por sede ----------------------------------------------------------

const configurarTipo = (tipoClave, datos, usuario) => enTransaccion(async (client) => {
    if (!await instalado(client)) throw errorNegocio('KARDEX_NO_INSTALADO', 503);
    const cantidad = (valor) => (valor === null || valor === undefined || valor === '' ? null : entero(valor));
    const hojas = cantidad(datos.hojasPorCertificado);
    const stickers = cantidad(datos.stickersPorCertificado);
    const valida = (valor, obligatorio) => (valor === null ? !obligatorio : Number.isInteger(valor) && valor >= 0 && valor <= 50);
    if (!valida(hojas, datos.hojasObligatorio === true) || !valida(stickers, datos.stickersObligatorio === true)) {
        throw errorNegocio('CONFIGURACION_INVALIDA', 400);
    }
    const { rowCount } = await client.query('SELECT 1 FROM fg_tipo_certificado WHERE clave = $1', [tipoClave]);
    if (!rowCount) throw errorNegocio('TIPO_INVALIDO', 404);
    const { rows: [previa] } = await client.query('SELECT * FROM fg_correlativo_tipo_config WHERE tipo_certificado_clave = $1 FOR UPDATE', [tipoClave]);
    const { rows: [nueva] } = await client.query(`
        INSERT INTO fg_correlativo_tipo_config (tipo_certificado_clave, hojas_por_certificado, stickers_por_certificado,
            hojas_obligatorio, stickers_obligatorio, usuario) VALUES ($1,$2,$3,$4,$5,$6)
        ON CONFLICT (tipo_certificado_clave) DO UPDATE SET hojas_por_certificado = EXCLUDED.hojas_por_certificado,
            stickers_por_certificado = EXCLUDED.stickers_por_certificado, hojas_obligatorio = EXCLUDED.hojas_obligatorio,
            stickers_obligatorio = EXCLUDED.stickers_obligatorio, usuario = EXCLUDED.usuario, modificado_en = clock_timestamp()
        RETURNING *`, [tipoClave, hojas, stickers, datos.hojasObligatorio === true, datos.stickersObligatorio === true, usuario]);
    return { previa: previa || null, nueva };
});

/** Borradores de la sede con dinero, crédito vigente, cortesía o comprobante en curso y sin cupo. */
const SIN_RESERVA_SQL = `
    SELECT c.id FROM fg_certificado c JOIN fg_tipo_certificado t ON t.clave = c.tipo_certificado_clave
    WHERE c.planta_key = $1 AND c.estado = 'BORRADOR' AND c.numero_certificado IS NULL AND t.ancho_correlativo IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM fg_correlativo_reserva r WHERE r.certificado_id = c.id AND r.estado <> 'LIBERADA')
      AND (${OBLIGACIONES_SQL} OR (NOT ${VENCIDO_SQL} AND EXISTS (SELECT 1 FROM fg_orden_pago o
        WHERE o.certificado_id = c.id AND (o.formapago_key = 'credito' OR o.estado = 'PAGADO'))))`;

const activarSede = (plantaKey, datos, usuario) => enTransaccion(async (client) => {
    if (!await instalado(client)) throw errorNegocio('KARDEX_NO_INSTALADO', 503);
    const motivo = exigirMotivo(datos.motivo);
    await sedeRangos.bloquearSede(client, plantaKey);
    return activarSedeConBloqueo(client, plantaKey, motivo, usuario);
});

const activarSedeConBloqueo = async (client, plantaKey, motivo, usuario) => {
    if (await modoSede(client, plantaKey) === 'POR_TIPO') throw errorNegocio('SEDE_YA_ACTIVADA');
    const { rows: rangos } = await client.query(`SELECT * FROM fg_correlativo_certificado_sede
        WHERE planta_key = $1 AND estado IN ('ACTIVO', 'VIGENTE') AND numero_actual < rango_fin FOR UPDATE`, [plantaKey]);
    if (!rangos.length) throw errorNegocio('SEDE_SIN_STOCK_PARA_ACTIVAR');
    const { rows: [config] } = await client.query(`
        INSERT INTO fg_correlativo_sede_config (planta_key, modo, motivo, usuario) VALUES ($1, 'POR_TIPO', $2, $3)
        ON CONFLICT (planta_key) DO UPDATE SET modo = 'POR_TIPO', motivo = EXCLUDED.motivo, usuario = EXCLUDED.usuario,
            activaciones = fg_correlativo_sede_config.activaciones + 1, modificado_en = clock_timestamp()
        RETURNING activaciones`, [plantaKey, motivo, usuario]);
    const mixto = rangos.find((r) => !r.codigo_dg);
    if (mixto) {
        // Saldo comprobable: los números que el rango mixto todavía no entregó, sin reconstruir consumos pasados.
        await insertarMovimiento(client, { clave: `INI|${mixto.id}|${config.activaciones}`, plantaKey, serie: MIXTO, recurso: 'CORRELATIVO',
            tipo: 'SALDO_INICIAL', entrada: Number(mixto.rango_fin) - Number(mixto.numero_actual) - await contarInutilizados(client, mixto),
            rangoId: mixto.id, desde: Number(mixto.numero_actual) + 1, hasta: mixto.rango_fin, motivo, usuario });
        await rebalancear(client, plantaKey, MIXTO);
        await evaluarAlertas(client, plantaKey, MIXTO, { repuestos: ['CORRELATIVO'] });
    }
    const { rows: enCurso } = await client.query(`${SIN_RESERVA_SQL} ORDER BY c.fecha_creacion, c.id`, [plantaKey]);
    let pendientes = 0;
    for (const { id } of enCurso) {
        const reserva = await reservar(client, id, { usuario, origen: 'ACTIVACION', permitirPendiente: true });
        if (reserva?.estado === 'PENDIENTE') pendientes += 1;
    }
    return { plantaKey, modo: 'POR_TIPO', conservaMixto: Boolean(mixto), reservas: enCurso.length, pendientes };
};

/** Vuelve a emitir desde el rango mixto. Solo si existe y alcanza para todo lo ya cobrado. */
const desactivarSede = (plantaKey, datos, usuario) => enTransaccion(async (client) => {
    if (!await instalado(client)) throw errorNegocio('KARDEX_NO_INSTALADO', 503);
    const motivo = exigirMotivo(datos.motivo);
    await sedeRangos.bloquearSede(client, plantaKey);
    if (await modoSede(client, plantaKey) !== 'POR_TIPO') throw errorNegocio('SEDE_NO_ACTIVADA');
    const { rows: [mixto] } = await client.query(`SELECT * FROM fg_correlativo_certificado_sede
        WHERE planta_key = $1 AND codigo_dg IS NULL AND estado = 'ACTIVO' FOR UPDATE`, [plantaKey]);
    const { rows: [{ comprometidas }] } = await client.query(`SELECT COUNT(*)::int AS comprometidas FROM fg_correlativo_reserva
        WHERE planta_key = $1 AND estado IN ('ACTIVA', 'PENDIENTE')`, [plantaKey]);
    const restantes = mixto ? Number(mixto.rango_fin) - Number(mixto.numero_actual) : 0;
    // La versión anterior no conoce los números inutilizados: con ellos en el mixto podría entregarlos.
    if (!mixto || restantes < Math.max(1, comprometidas) || await contarInutilizados(client, mixto)) {
        throw errorNegocio('DESACTIVACION_NO_SEGURA', 409, { numerosMixtos: restantes, comprometidas });
    }
    // Volver al rango sin tipo repetiría números que otro rango ya tiene asignados con su código DG.
    const { rowCount: asignados } = await client.query(`SELECT 1 FROM fg_correlativo_certificado_sede WHERE codigo_dg IS NOT NULL AND estado = 'VIGENTE'
            AND rango_inicio <= $2 AND rango_fin >= $1 UNION ALL SELECT 1 FROM fg_almacen_central_tramo WHERE numero_desde <= $2 AND numero_hasta >= $1 LIMIT 1`,
    [Number(mixto.numero_actual) + 1, mixto.rango_fin]);
    if (asignados) throw errorNegocio('DESACTIVACION_NO_SEGURA', 409, { numerosMixtos: restantes, comprometidas });
    const stock = await libres(client, plantaKey, MIXTO);
    if (stock.CORRELATIVO.saldo > 0) {
        const { rows: [{ activaciones }] } = await client.query('SELECT activaciones FROM fg_correlativo_sede_config WHERE planta_key = $1', [plantaKey]);
        await insertarMovimiento(client, { clave: `FIN|${mixto.id}|${activaciones}`, plantaKey, serie: MIXTO, recurso: 'CORRELATIVO',
            tipo: 'CIERRE', salida: stock.CORRELATIVO.saldo, rangoId: mixto.id, motivo, usuario });
    }
    await client.query(`UPDATE fg_correlativo_sede_config SET modo = 'HISTORICO', motivo = $2, usuario = $3,
        modificado_en = clock_timestamp() WHERE planta_key = $1`, [plantaKey, motivo, usuario]);
    return { plantaKey, modo: 'HISTORICO' };
});

/** Cierra el mixto y reparte, con evidencia, los números no entregados entre tipos. Todo o nada. */
const regularizarMixto = (id, datos, usuario) => enTransaccion(async (client) => {
    if (!await instalado(client)) throw errorNegocio('KARDEX_NO_INSTALADO', 503);
    const motivo = exigirMotivo(datos.motivo);
    const tramos = Array.isArray(datos.tramos) ? datos.tramos : [];
    if (!tramos.length) throw errorNegocio('TRAMO_FUERA_DEL_RANGO', 400);
    const rango = await bloquearRango(client, id);
    if (rango.codigo_dg || rango.estado !== 'ACTIVO') throw errorNegocio('RANGO_CERRADO_NO_EDITABLE');
    if (await modoSede(client, rango.planta_key) !== 'POR_TIPO') throw errorNegocio('SEDE_NO_ACTIVADA');
    const recepciones = [];
    for (const tramo of tramos) {
        const recepcion = await normalizarRecepcion(client, {
            fechaRecepcion: datos.fechaRecepcion, responsable: datos.responsable,
            // Solo números que la sede ya tenía. Las hojas y los stickers se reciben del Almacén central.
            tipoCertificado: tramo.tipoCertificado, rangoInicio: tramo.rangoInicio, rangoFin: tramo.rangoFin });
        if (recepcion.inicio <= Number(rango.numero_actual) || recepcion.fin > Number(rango.rango_fin)) throw errorNegocio('TRAMO_FUERA_DEL_RANGO', 400);
        if (recepciones.some((r) => r.inicio <= recepcion.fin && r.fin >= recepcion.inicio)) throw errorNegocio('TRAMOS_SE_CRUZAN', 400);
        recepciones.push(recepcion);
    }
    const series = [...new Set(recepciones.map((r) => r.tipo.codigo))].sort();
    for (const serie of series) await bloquearSerie(client, serie, true);
    await cerrarBloqueado(client, rango, motivo, usuario);
    const ids = [];
    for (const [i, recepcion] of recepciones.entries()) {
        await validarNumerosLibres(client, recepcion.tipo.codigo, recepcion.inicio, recepcion.fin);
        ids.push(await insertarRecepcion(client, rango.planta_key, recepcion, { clave: `REG|${rango.id}|${i}`, documento: datos.documento,
            observacion: datos.observacion, origenId: rango.id, motivo, usuario }));
    }
    for (const serie of series) {
        await rebalancear(client, rango.planta_key, serie);
        await evaluarAlertas(client, rango.planta_key, serie, { repuestos: RECURSOS });
    }
    return { plantaKey: rango.planta_key, rangoCerradoId: Number(rango.id), recepciones: ids };
});

Object.assign(exports, {
    MIXTO, UMBRAL_BAJO, UMBRAL_HOJAS, UMBRAL_HOJAS_VERDE, nivelHojasDe, HOJAS_POR_DEFECTO, RECURSOS, MENSAJES, PERMISOS, OBLIGACIONES_SQL, VENCIDO_SQL, SIN_RESERVA_SQL,
    errorNegocio, traducirError, enTransaccion, nivelDe, instalado, modoSede, serieDe, libres, consumoFisico, cargarCertificado,
    reemplazosInstalados, verificarReemplazo, reservarDuplicado, reservaDuplicado, consumirParaReemplazo, liberarDuplicado, archivarRango,
    conciliarMaterial,
    reservaVigente, evaluarAlertas, reservar, exigirCupo, conCupoAsegurado, liberarSiCorresponde, consumirParaCertificado, registrarAnulacion,
    verificarRangoDemo, editarRango, evaluarEliminacion, anularRecepcion, cerrarRango, registrarAjuste, compensarMovimiento,
    configurarTipo, activarSede, desactivarSede, regularizarMixto, activacionAutomaticaPendiente, activarSiCorresponde,
    _reiniciarCacheInstalacion: () => { instaladoHasta = 0; reemplazosHasta = 0; },
    // Solo para el procedimiento de reinicio controlado, que trabaja dentro de su propia transacción.
    // Lo último lo usa el Almacén central, que distribuye dentro de su propia transacción.
    _interno: { insertarMovimiento, cerrarBloqueado, contarInutilizados, estaAnulado, exigirIdempotencia, normalizarRecepcion,
        cantidadFisica, texto, exigirMotivo, bloquearSerie, validarNumerosLibres, insertarRecepcion, rebalancear, devolverAlCentral }
});

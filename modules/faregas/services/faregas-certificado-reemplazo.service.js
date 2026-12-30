const db = require('../../../config/database');
const kardex = require('./faregas-correlativos-kardex.service');
const certificadosService = require('./faregas-certificados.service');

/**
 * Reemplazo de un certificado emitido por rectificación o duplicado.
 *
 * El certificado conserva su registro, su comprobante y sus pagos; lo que cambia es el número impreso. El número
 * anterior queda en `fg_certificado_reemplazo` junto con su sucesor y con el documento que tenía, de modo que no
 * puede volver a usarse ni quedar sin un certificado válido que lo sustituya.
 *
 * Todo se confirma en la transacción del llamador. Si algo falla, el certificado anterior sigue vigente y no se
 * consume nada.
 */

const MOTIVOS = { RECTIFICACION: 'rectificación de datos', DUPLICADO: 'emisión de duplicado', ESQUELA: 'certificación por esquela' };
const NOTA = /\s*<!--fg-reemplazo-->[\s\S]*?<!--\/fg-reemplazo-->/g;

const errorNegocio = (code, statusCode = 409, detalles) => Object.assign(new Error(code), { code, statusCode, detalles });
const escaparHtml = (valor) => String(valor ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fechaLima = (valor) => new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: '2-digit', year: 'numeric' })
    .format(new Date(valor));

const textoReferencia = (numeroAnterior, tipo) => `Este certificado reemplaza al certificado N.° ${numeroAnterior}, anulado por ${MOTIVOS[tipo]}.`;

const antesDeCerrar = (html, bloque) => {
    const posicion = html.toLowerCase().lastIndexOf('</body>');
    return posicion < 0 ? html + bloque : html.slice(0, posicion) + bloque + html.slice(posicion);
};

/** Referencia al certificado anterior, dentro del margen inferior para no mover el contenido ni añadir una página. */
const insertarReferencia = (html, numeroAnterior, tipo) => {
    const limpio = String(html).replace(NOTA, '');
    const sinMargen = /@page\s*\{[^}]*margin:\s*0\b/i.test(limpio);
    const alto = /@page\s*\{[^}]*size:\s*letter/i.test(limpio) ? 279 : 297;
    const ubicacion = sinMargen
        ? `position:absolute;top:${alto - 7}mm;left:12mm;right:12mm;margin:0;`
        : 'margin:6pt 0 0;';
    return antesDeCerrar(limpio, `
<!--fg-reemplazo--><div data-fg-reemplazo="referencia" style="${ubicacion}font:7.5pt/9pt Arial,Helvetica,sans-serif;color:#000;text-align:center;">${
    escaparHtml(textoReferencia(numeroAnterior, tipo))}</div><!--/fg-reemplazo-->
`);
};

/** Mismo documento con el número nuevo. Un número más largo que empiece igual no se toca. */
const sustituirNumero = (html, numeroAnterior, numeroNuevo) => {
    const patron = new RegExp(`${numeroAnterior.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![0-9])`, 'g');
    const limpio = String(html).replace(NOTA, '');
    const salida = limpio.replace(patron, () => numeroNuevo);
    if (salida === limpio) throw errorNegocio('REEMPLAZO_NUMERO_NO_IMPRESO');
    return salida;
};

/** Copia de un certificado reemplazado, imposible de confundir con el vigente. El documento original no se modifica. */
const marcarReemplazado = (html, { numeroNuevo, tipo, registradoEn }) => antesDeCerrar(String(html), `
<div data-fg-reemplazo="anulado" style="position:fixed;top:42%;left:0;width:100%;text-align:center;font:bold 40pt/46pt Arial,Helvetica,sans-serif;color:rgba(185,28,28,.28);transform:rotate(-28deg);pointer-events:none;z-index:9999;">ANULADO<br>POR REEMPLAZO</div>
<div data-fg-reemplazo="sucesor" style="position:absolute;top:4mm;left:12mm;right:12mm;border:1.5pt solid #b91c1c;background:#fff;color:#b91c1c;padding:4pt 8pt;font:bold 9pt/12pt Arial,Helvetica,sans-serif;text-align:center;z-index:10000;">CERTIFICADO SIN VALIDEZ. Anulado por ${
    MOTIVOS[tipo]} el ${fechaLima(registradoEn)}. Lo reemplaza el certificado <span style="white-space:nowrap">N.° ${escaparHtml(numeroNuevo)}</span>.</div>
`);

const datosNumeracion = async (queryable, certificadoId) => {
    const { rows: [fila] } = await queryable.query(`
        SELECT c.id, c.estado, c.fecha_anulacion, c.numero_certificado, c.tipo_certificado_clave, t.codigo, t.ancho_correlativo, s.tipo_flujo
        FROM fg_certificado c JOIN fg_tipo_certificado t ON t.clave = c.tipo_certificado_clave
        LEFT JOIN fg_tarifa ta ON ta.codigo = c.tarifa_codigo AND ta.planta_key = c.planta_key
        LEFT JOIN fg_servicio s ON s.id = ta.servicio_id
        WHERE c.id = $1`, [certificadoId]);
    if (!fila) throw errorNegocio('CERTIFICADO_NO_ENCONTRADO', 404);
    return fila;
};

const formatear = (cert, numero) => certificadosService._private.formatearNumeroCertificado({
    tipoFlujo: cert.tipo_flujo, tipoCodigo: cert.codigo, anchoCorrelativo: cert.ancho_correlativo, numero
});

/** Un número que ya identificó a un certificado de ese tipo en el ciclo vigente no se entrega otra vez, ni vigente ni reemplazado. */
const exigirNumeroLibre = async (queryable, numero) => {
    const { rowCount } = await queryable.query(
        "SELECT 1 FROM fg_certificado_numero WHERE numero = $1 AND ciclo = fg_corr_ciclo_vigente(split_part($1::text, '-', 2)) LIMIT 1", [numero]);
    if (rowCount) throw errorNegocio('REEMPLAZO_NUMERO_OCUPADO', 409, { numero });
};

/** Número que recibiría el certificado si se reemplazara ahora. Informativo: puede tomarlo otra operación. */
const prever = async (queryable, certificadoId, opciones = {}) => {
    const cert = await datosNumeracion(queryable, certificadoId);
    const { numero, disponibles, serie } = await kardex.verificarReemplazo(queryable, certificadoId, opciones);
    const numeroPrevisto = numero === null ? null : formatear(cert, numero);
    if (numeroPrevisto) await exigirNumeroLibre(queryable, numeroPrevisto);
    return { cert, numeroAnterior: cert.numero_certificado, numeroPrevisto, disponibles, serie };
};

/** Igual que `prever`, pero devuelve el motivo en vez de fallar. Sirve para avisar antes de empezar. */
const consultar = async (queryable, certificadoId) => {
    try {
        const { numeroAnterior, numeroPrevisto, disponibles } = await prever(queryable, certificadoId);
        return { disponible: true, numeroAnterior, numeroPrevisto, disponibles };
    } catch (error) {
        if (!error.statusCode) throw error;
        return { disponible: false, codigo: error.code, mensaje: kardex.MENSAJES[error.code] || null };
    }
};

/**
 * Prepara el reemplazo con el certificado ya bloqueado por el llamador:
 *  1. comprueba que hay con qué reemplazarlo, y genera el documento con el número previsto, sin retener la sede;
 *  2. `consumir` toma el número con la sede bloqueada y solo repite el documento si otra operación tomó el previsto;
 *  3. `confirmar` guarda la cadena, descuenta el Kardex y cambia el número del certificado.
 */
const preparar = async (client, certificadoId, { tipo, duplicadoId = null, usuario, generar }) => {
    const { cert, numeroAnterior, numeroPrevisto } = await prever(client, certificadoId, { duplicadoId });
    let documento = numeroPrevisto ? await generar(numeroPrevisto) : null;
    let consumo = null;
    let numeroNuevo = null;
    return {
        consumir: async () => {
            consumo = await kardex.consumirParaReemplazo(client, certificadoId, { duplicadoId, usuario });
            numeroNuevo = formatear(cert, consumo.nro);
            if (numeroNuevo !== numeroPrevisto) {
                await exigirNumeroLibre(client, numeroNuevo);
                documento?.pdf?.limpiar?.();
                documento = await generar(numeroNuevo);
            }
            return { numeroAnterior, numeroNuevo, documento };
        },
        confirmar: async ({ versionAnteriorId, versionNuevaId, htmlAnterior, motivo }) => {
            const { rows: [reemplazo] } = await client.query(`
                INSERT INTO fg_certificado_reemplazo (certificado_id, orden, tipo, numero_anterior, numero_nuevo, version_anterior_id,
                    version_nueva_id, duplicado_id, planta_key, serie, rango_id, html_anterior, motivo, usuario)
                VALUES ($1, (SELECT COALESCE(MAX(orden), 0) + 1 FROM fg_certificado_reemplazo WHERE certificado_id = $1),
                    $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id, orden, registrado_en`,
            [certificadoId, tipo, numeroAnterior, numeroNuevo, versionAnteriorId, versionNuevaId, duplicadoId, consumo.plantaKey,
                consumo.serie, consumo.rangoId, htmlAnterior, String(motivo).slice(0, 500), usuario]);
            await consumo.registrar(reemplazo.id, motivo);
            await client.query(`UPDATE fg_certificado SET numero_certificado = $2, usuario_modificacion = $3,
                fecha_modificacion = CURRENT_TIMESTAMP WHERE id = $1`, [certificadoId, numeroNuevo, usuario]);
            // El expediente técnico de GLP es el propio número del certificado, igual que al emitir.
            if (cert.tipo_certificado_clave === 'GLP_ANUAL') {
                await client.query('UPDATE fg_certificado_glp SET expediente_tecnico = $2 WHERE certificado_id = $1', [certificadoId, numeroNuevo]);
            }
            return { id: Number(reemplazo.id), orden: reemplazo.orden, tipo, numeroAnterior, numeroNuevo, registradoEn: reemplazo.registrado_en };
        }
    };
};

const mapear = (fila) => ({
    id: Number(fila.id), orden: fila.orden, tipo: fila.tipo, numeroAnterior: fila.numero_anterior, numeroNuevo: fila.numero_nuevo,
    versionAnteriorId: Number(fila.version_anterior_id), versionNuevaId: Number(fila.version_nueva_id),
    duplicadoId: fila.duplicado_id === null ? null : Number(fila.duplicado_id),
    motivo: fila.motivo, usuario: fila.usuario, registradoEn: fila.registrado_en
});

/** Cadena completa, del primer reemplazo al último. */
const historial = async (certificadoId, queryable = db) => (await queryable.query(`
    SELECT id, orden, tipo, numero_anterior, numero_nuevo, version_anterior_id, version_nueva_id, duplicado_id, motivo, usuario, registrado_en
    FROM fg_certificado_reemplazo WHERE certificado_id = $1 ORDER BY orden`, [certificadoId])).rows.map(mapear);

/** Reemplazo que dejó sin validez un número de ese certificado, o null si sigue vigente. Incluye el documento que tenía. */
const porNumeroAnterior = async (numero, certificadoId, queryable = db) => (await queryable.query(
    'SELECT * FROM fg_certificado_reemplazo WHERE numero_anterior = $1 AND certificado_id = $2 ORDER BY id DESC LIMIT 1', [numero, certificadoId])).rows[0] || null;

const porVersionAnterior = async (versionId, queryable = db) => (await queryable.query(
    'SELECT * FROM fg_certificado_reemplazo WHERE version_anterior_id = $1', [versionId])).rows[0] || null;

/**
 * Situación de un número de certificado. Un número reemplazado informa cuál es hoy el único válido y la cadena completa.
 * Tras un reinicio de correlativos el mismo número puede existir en dos ciclos: responde el más reciente y los demás van en `otrosCiclos`.
 * Devuelve null si el número no existe en las sedes autorizadas.
 */
const situacion = async (numero, plantas, queryable = db) => {
    const { rows: [fila, ...anteriores] } = await queryable.query(`
        SELECT n.certificado_id, n.vigente, n.ciclo, c.estado, c.numero_certificado, c.planta_key, p.nombre AS sede, c.fecha_emision::text
        FROM fg_certificado_numero n JOIN fg_certificado c ON c.id = n.certificado_id LEFT JOIN fg_planta p ON p.key = c.planta_key
        WHERE n.numero = $1 AND c.planta_key = ANY($2) ORDER BY n.ciclo DESC, n.certificado_id DESC`, [String(numero || '').trim().toUpperCase(), plantas]);
    if (!fila) return null;
    const cadena = await historial(fila.certificado_id, queryable);
    const consultado = String(numero).trim().toUpperCase();
    const reemplazo = cadena.find((r) => r.numeroAnterior === consultado) || null;
    const certificadoAnulado = fila.estado === 'ANULADO';
    return {
        numero: consultado, ciclo: fila.ciclo, certificadoId: Number(fila.certificado_id), plantaKey: fila.planta_key, sede: fila.sede, fechaEmision: fila.fecha_emision,
        situacion: reemplazo ? 'ANULADO_POR_REEMPLAZO' : certificadoAnulado ? 'ANULADO' : 'VIGENTE',
        numeroVigente: certificadoAnulado ? null : fila.numero_certificado, reemplazo, cadena,
        otrosCiclos: anteriores.map((a) => ({ ciclo: a.ciclo, certificadoId: Number(a.certificado_id), sede: a.sede, fechaEmision: a.fecha_emision, estado: a.estado })),
        mensaje: reemplazo
            ? `El certificado ${consultado} no es válido: fue anulado por ${MOTIVOS[reemplazo.tipo]} y lo reemplazó el ${reemplazo.numeroNuevo}.${
                certificadoAnulado ? ' Ese certificado también está anulado.' : fila.numero_certificado === reemplazo.numeroNuevo ? '' : ` El vigente es el ${fila.numero_certificado}.`}`
            : certificadoAnulado ? `El certificado ${consultado} está anulado.` : `El certificado ${consultado} está vigente.`
    };
};

const documentoReemplazado = (fila) => marcarReemplazado(fila.html_anterior,
    { numeroNuevo: fila.numero_nuevo, tipo: fila.tipo, registradoEn: fila.registrado_en });

module.exports = {
    MOTIVOS, textoReferencia, insertarReferencia, sustituirNumero, marcarReemplazado, prever, consultar, preparar,
    historial, situacion, porNumeroAnterior, porVersionAnterior, documentoReemplazado
};

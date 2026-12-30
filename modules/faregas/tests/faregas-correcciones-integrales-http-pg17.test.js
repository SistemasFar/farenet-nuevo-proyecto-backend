// Rectificación y duplicado con número nuevo, y chips de hasta 40 dígitos, por HTTP, con PDF real y el DEMO compartido ENCENDIDO.
// Sólo se ejecuta con FAREGAS_LAB_PORT y FAREGAS_KARDEX_LAB_DB=inspeccion contra un PostgreSQL 17 local y aislado con la
// migraciones 016 y 017. NubeFact se sustituye en la red: ninguna petición sale del equipo.
const puerto = process.env.FAREGAS_LAB_PORT;
const activo = Boolean(puerto) && process.env.FAREGAS_KARDEX_LAB_DB === 'inspeccion';
if (activo) {
    Object.assign(process.env, {
        NODE_ENV: 'test', APP_DATABASE_ENVIRONMENT: 'DESARROLLO',
        DB_HOST: '127.0.0.1', DB_PORT: puerto, DB_NAME: 'inspeccion', DB_USER: 'faregas_app_user', DB_PASSWORD: 'lab',
        JWT_SECRET_FAREGAS: 'laboratorio', NUBEFACT_ENABLED: 'true', NUBEFACT_ENVIRONMENT: 'DEMO',
        NUBEFACT_CORRELATIVOS_V2_ENABLED: 'true', NUBEFACT_ENVIAR_SUNAT: 'false', NUBEFACT_ENVIAR_CLIENTE: 'false',
        NUBEFACT_PRODUCTION_CONFIRMED: 'false', NUBEFACT_SIMULATION_ENABLED: 'false', NUBEFACT_RETRY_LOCK_MS: '0',
        NUBEFACT_DETRACCION_DECISION: 'POR_OPERACION', NUBEFACT_FAREGAS_DEMO_CREDENTIAL_ALIAS: '',
        FAREGAS_NUBEFACT_DEMO_ONLY: 'false', FAREGAS_NUBEFACT_DEMO_COMPARTIDO: 'true', FAREGAS_NUBEFACT_DEMO_AUTORIZADO: 'true',
        FAREGAS_DEMO_SEDES_JSON: '', FAREGAS_DEMO_EMPRESAS_AUTORIZADAS: 'FAREGAS',
        NUBEFACT_FAREGAS_DEMO_API_URL: 'https://api.nubefact.com/api/v1/laboratorio', NUBEFACT_FAREGAS_DEMO_TOKEN: 'laboratorio',
        NUBEFACT_FAREGAS_DEMO_RUC: '20100070970',
        FAREGAS_RECTIFICACION_PDF_PATH: require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'fg-reemplazos-'))
    });
}
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { conHojas, abastecerCorrelativos, abastecerChips } = require('./laboratorio/abastecer-central.cjs');

test('correcciones integrales: reemplazo de certificados y chips de códigos largos', { skip: !activo }, async (t) => {
    const axios = require('axios');
    const jwt = require('jsonwebtoken');
    const db = require('../../../config/database');
    const certificados = require('../services/faregas-certificados.service');
    const admin = new Pool({ host: '127.0.0.1', port: puerto, user: 'faregas_sandbox', database: 'inspeccion' });
    const uno = async (sql, args) => (await db.query(sql, args)).rows[0];
    assert.equal((await uno('SELECT host(inet_server_addr()) AS h')).h, '127.0.0.1');

    // Los datos técnicos del vehículo no son parte de esta prueba; tienen sus propias suites.
    t.mock.method(certificados, 'validarEmision', async () => ({ valido: true, errores: [] }));
    const enviados = [];
    let fallar = false;
    let alEnviar = null;
    t.mock.method(axios, 'post', async (url, payload) => {
        assert.equal(url, process.env.NUBEFACT_FAREGAS_DEMO_API_URL);
        if (payload.operacion === 'consultar_comprobante') {
            return { status: 400, data: { errors: 'El documento no existe en NUBEFACT', codigo: 24 } };
        }
        enviados.push(payload);
        if (alEnviar) await alEnviar();
        if (fallar) throw Object.assign(new Error('timeout'), { isAxiosError: true, code: 'ECONNABORTED' });
        return { status: 200, data: { aceptada_por_sunat: false, codigo_hash: 'hash', enlace_del_pdf: 'https://www.nubefact.com/cpe/x.pdf',
            enlace: 'https://www.nubefact.com/cpe/x', serie: payload.serie, numero: payload.numero, sunat_description: null } };
    });

    await admin.query(`
        INSERT INTO moneda (key, nombre) VALUES ('sol', 'Soles') ON CONFLICT DO NOTHING;
        INSERT INTO formapago (key, nombre) VALUES ('contado', 'Contado'), ('credito', 'Crédito') ON CONFLICT DO NOTHING;
        INSERT INTO tipocontado (key, nombre) VALUES ('efectivo', 'Efectivo'), ('tarjeta', 'Tarjeta'), ('banco', 'Banco') ON CONFLICT DO NOTHING;
        INSERT INTO tarjeta (key, nombre) VALUES ('yape', 'YAPE') ON CONFLICT DO NOTHING;
        INSERT INTO fg_empresa (key, nombre) VALUES ('FAREGAS', 'Laboratorio') ON CONFLICT DO NOTHING;
        UPDATE fg_empresa SET ruc = '20100070970', activo = TRUE, direccion = 'LIMA' WHERE key = 'FAREGAS';
        INSERT INTO fg_empresa_facturador (empresa_key, credencial_clave) VALUES ('FAREGAS', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_planta (key, nombre, empresa_key) VALUES ('98', 'SURCO', 'FAREGAS'), ('99', 'OTRA', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_serie_comprobante (planta_key, tipo_comprobante, serie, es_predeterminada, proveedor_emision, entorno_emision, empresa_key)
            VALUES ('98', 'BOLETA', 'BBB1', TRUE, 'NUBEFACT', 'DEMO', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario (username, user_type, contrasenha, perfil_id, estado)
            VALUES ('f_operador', 'LAB', 'x', 'OPERADOR', TRUE), ('f_sistemas', 'LAB', 'x', 'SISTEMAS', TRUE) ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario_planta (usuario_username, plantas_key) VALUES ('f_operador', '98'), ('f_sistemas', '98') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_planta (perfil_clave, planta_key) VALUES ('OPERADOR', '98'), ('SISTEMAS', '98') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave) VALUES ('OPERADOR', 'FAREGAS_CONFIRMAR_DEVOLUCION'),
            ('OPERADOR', 'FAREGAS_CERTIFICADO_RECTIFICAR_EJECUTAR') ON CONFLICT DO NOTHING;
        DELETE FROM fg_perfil_permiso WHERE perfil_clave = 'SISTEMAS' AND permiso_clave = 'FAREGAS_ACCESO_GLOBAL_SEDES';
    `);
    const { rows: [categoria] } = await admin.query(`INSERT INTO fg_categoria_servicio(codigo, nombre) VALUES ('LAB', 'LAB')
        ON CONFLICT (codigo) DO UPDATE SET nombre = 'LAB' RETURNING id`);
    const { rows: [producto] } = await admin.query(`INSERT INTO fg_producto_facturacion(codigo_sku, descripcion, tipo_producto, unidad, precio_referencia,
        tipo_afectacion_igv, categoria_id, naturaleza_spot, sujeto_detraccion)
        VALUES ('LAB-GLP', 'CERTIFICACION GLP', 'Producto', 'ZZ', 90, '10', $1, 'SERVICIO', false) RETURNING id`, [categoria.id]);
    for (const [clave, familia, hojas] of [['GLP_ANUAL', 'GLP', 1], ['GNV_ANUAL', 'GNV', 1], ['CONFORMIDAD', 'CONFORMIDAD', 1]]) {
        const { rows: [servicio] } = await admin.query(`INSERT INTO fg_servicio(codigo, nombre, familia, categoria_id, tipo_flujo, tipo_certificado_clave, modalidad)
            VALUES ('LAB-' || $1::text, 'CERTIFICACION', $2, $3, 'CERTIFICACION', $1::text, 'ANUAL') RETURNING id`, [clave, familia, categoria.id]);
        await admin.query(`INSERT INTO fg_tarifa(planta_key, codigo, familia, nombre, tipo_certificado_clave, modalidad, precio, servicio_id, producto_facturacion_id)
            VALUES ('98', 'LAB-' || $1::text, $2, 'PRUEBA', $1::text, 'ANUAL', 90, $3, $4)`, [clave, familia, servicio.id, producto.id]);
        await admin.query(`INSERT INTO fg_correlativo_tipo_config(tipo_certificado_clave, hojas_por_certificado, hojas_obligatorio, stickers_por_certificado,
            stickers_obligatorio, usuario) VALUES ($1, $2, TRUE, $3, FALSE, 'f_sistemas')`, [clave, hojas, clave === 'CONFORMIDAD' ? null : 1]);
    }

    const express = require('express');
    const app = express();
    app.use(express.json());
    app.use('/api', require('../routes/faregas.routes'));
    const servidor = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
    t.after(async () => { await new Promise((ok) => servidor.close(ok)); await db.end(); await admin.end(); });
    const sesion = async (username, perfil_id) => {
        const session_jti = randomUUID();
        await db.query(`INSERT INTO fg_usuario_sesion (usuario_username, session_jti, planta_key, access_expires_utc)
            VALUES ($1, $2, '98', now() + interval '2 days')`, [username, session_jti]);
        return jwt.sign({ username, perfil_id, planta_key: '98', session_jti, faregas_flow: 'authenticated' }, 'laboratorio', { expiresIn: '1h' });
    };
    const tokens = { operador: await sesion('f_operador', 'OPERADOR'), sistemas: await sesion('f_sistemas', 'SISTEMAS') };
    const pedir = async (quien, metodo, ruta, body) => {
        const r = await fetch(`http://127.0.0.1:${servidor.address().port}/api${/^\/(duplicados|chips)/.test(ruta) ? ruta : `/certificados${ruta}`}`, {
            method: metodo, headers: { authorization: `Bearer ${tokens[quien]}`, 'content-type': 'application/json' },
            body: body && JSON.stringify(body)
        });
        const esPdf = (r.headers.get('content-type') || '').includes('pdf');
        return { status: r.status, archivo: r.headers.get('content-disposition'), body: esPdf ? Buffer.from(await r.arrayBuffer()) : await r.json() };
    };
    const bien = (r) => { assert.ok(r.status < 300, JSON.stringify(r)); return r.body.data; };
    const mal = (r, status, codigo) => assert.deepEqual([r.status, r.body.codigo], [status, codigo], JSON.stringify(r));

    let vehiculo = 0;
    const crear = async (tipo) => {
        const { id } = await uno(`INSERT INTO fg_certificado(tipo_certificado_clave, planta_key, estado, usuario_creacion, tarifa_codigo,
            precio_certificado, producto_facturacion_certificado_id) VALUES ($2::varchar, '98', 'BORRADOR', 'f_operador', 'LAB-' || $2::varchar, 90, $1) RETURNING id`, [producto.id, tipo]);
        vehiculo += 1;
        const placa = `LAB${100 + vehiculo}`;
        await db.query(`INSERT INTO fg_certificado_vehiculo(certificado_id, placa, marca, modelo, numero_motor, categoria, color)
            VALUES ($1, $2, 'TOYOTA', 'HILUX', 'MOT-1', 'N1', 'ROJO')`, [id, placa]);
        await db.query("INSERT INTO fg_certificado_titular(certificado_id, orden, tipo_documento, nro_documento, nombre_razon_social) VALUES ($1, 1, 'DNI', '44556677', 'TITULAR LAB')", [id]);
        if (tipo === 'GLP_ANUAL') await db.query("INSERT INTO fg_certificado_glp(certificado_id, modalidad, vigencia_hasta) VALUES ($1, 'ANUAL', CURRENT_DATE + 365)", [id]);
        if (tipo === 'GNV_ANUAL') await db.query("INSERT INTO fg_certificado_gnv(certificado_id, modalidad, vigencia_hasta) VALUES ($1, 'ANUAL', CURRENT_DATE + 365)", [id]);
        if (tipo === 'CONFORMIDAD') await db.query("INSERT INTO fg_certificado_conformidad(certificado_id, descripcion) VALUES ($1, 'PRUEBA')", [id]);
        return { id: Number(id), placa };
    };
    const efectivo = [{ tipo: 'efectivo', importe: 90 }];
    const cobrar = (id, pagos = efectivo, extra = {}) => pedir('operador', 'POST', `/borradores/${id}/pagos/confirmar`, { importeTotal: 90,
        condicionPago: 'CONTADO', tipoComprobante: 'BOLETA', pagos, recepcionConfirmada: true, idempotencia: randomUUID(), pagosConfirmadosIds: [], ...extra });
    const facturar = async (id) => {
        bien(await pedir('operador', 'PUT', `/borradores/${id}/facturacion`, { tipoComprobante: 'BOLETA', tipoDocumentoCliente: 'DNI',
            nroDocumento: '44556677', nombreRazonSocial: 'CLIENTE LABORATORIO', direccion: 'LIMA', condicionPago: 'CONTADO' }));
        return pedir('operador', 'POST', `/borradores/${id}/facturacion/emitir`);
    };
    const emitir = (id) => pedir('operador', 'POST', `/borradores/${id}/emitir`);
    const numero = async (id) => (await uno('SELECT numero_certificado AS n FROM fg_certificado WHERE id = $1', [id])).n;
    const recibir = async (rangoInicio, rangoFin, extra = {}) => {
        const datos = conHojas({ plantaKey: '98', tipoCertificado: 'CONFORMIDAD',
        rangoInicio, rangoFin, fechaRecepcion: '2026-11-16', responsable: 'DAJHANA ALVAREZ', idempotencia: randomUUID(), ...extra });
        await abastecerCorrelativos(db, datos, 'f_sistemas');
        return pedir('sistemas', 'POST', '/correlativos-sede', datos);
    };
    const emitido = async (tipo) => {
        const c = await crear(tipo);
        bien(await cobrar(c.id));
        bien(await facturar(c.id));
        bien(await emitir(c.id));
        return c;
    };
    const stock = async (serie) => {
        const { rows } = await db.query("SELECT recurso, saldo::int FROM fg_correlativo_saldo WHERE planta_key = '98' AND serie = $1", [serie]);
        return ['CORRELATIVO', 'HOJA', 'STICKER'].map((r) => rows.find((f) => f.recurso === r)?.saldo ?? 0);
    };
    const ver = async (id) => bien(await pedir('operador', 'GET', `/borradores/${id}/previsualizacion`)).html;
    const rectificar = (id, datosPropuestos, versionBase, idempotenciaClave = randomUUID()) => pedir('operador', 'POST', `/${id}/rectificacion/directa`,
        { motivo: 'Dato mal digitado', datosPropuestos, versionBase, idempotenciaClave });
    const solicitar = (certificadoId) => pedir('operador', 'POST', '/duplicados', { certificadoId });
    const cobroDuplicado = { facturacion: { tipoComprobante: 'BOLETA', tipoDocumentoCliente: 'DNI', nroDocumento: '44556677',
        nombreRazonSocial: 'CLIENTE LABORATORIO', direccion: 'LIMA', condicionPago: 'CONTADO' }, pagos: [{ tipo: 'efectivo', importe: 50 }], recepcionConfirmada: true };
    const procesar = (id, cuerpo = cobroDuplicado) => pedir('operador', 'POST', `/duplicados/${id}/procesar`, cuerpo);
    const cadena = async (id) => (await db.query('SELECT orden, tipo, numero_anterior, numero_nuevo FROM fg_certificado_reemplazo WHERE certificado_id = $1 ORDER BY orden', [id]))
        .rows.map((r) => [r.orden, r.tipo, r.numero_anterior, r.numero_nuevo]);
    const consultar = async (n) => bien(await pedir('operador', 'GET', `/numeros/${n}`));
    const pagosDe = async (id) => uno(`SELECT (SELECT COUNT(*) FROM fg_facturacion WHERE certificado_id = $1)::int AS comprobantes,
        (SELECT SUM(p.importe) FROM fg_pago p JOIN fg_orden_pago o ON o.id = p.orden_pago_id WHERE o.certificado_id = $1)::text AS pagado`, [id]);

    // Sede con el rango mixto que ya usa hoy.
    const c = await admin.connect();
    await c.query(`SET session_replication_role = replica; INSERT INTO fg_correlativo_certificado_sede(planta_key, rango_inicio, rango_fin, numero_actual, estado)
        VALUES ('98', 60001, 60040, 60000, 'ACTIVO'); SET session_replication_role = origin`);
    c.release();
    const previo = {};

    const sinCambios = async () => uno(`SELECT (SELECT COUNT(*) FROM fg_correlativo_movimiento)::int AS movimientos,
        (SELECT COALESCE(SUM(saldo), 0) FROM fg_correlativo_saldo)::int AS saldo, (SELECT COUNT(*) FROM fg_correlativo_sede_config)::int AS sedes`);
    const mixto = async () => uno("SELECT numero_actual::int AS actual, estado FROM fg_correlativo_certificado_sede WHERE planta_key = '98' AND codigo_dg IS NULL AND rango_inicio = 60001");
    const materiales = async (estado = '') => bien(await pedir('sistemas', 'GET', `/correlativos-sede/materiales?plantaKey=98&estado=${estado}`)).filas;

    await t.test('sede sin activar: rectifica los tres DG y vende duplicados con el siguiente número del rango mixto, sin inventar saldos', async () => {
        const kardexAntes = await sinCambios();
        Object.assign(previo, await emitido('GLP_ANUAL'));
        assert.equal(await numero(previo.id), 'DG-41-060001');
        const contexto = bien(await pedir('operador', 'GET', `/${previo.id}/rectificacion/contexto`));
        assert.deepEqual([contexto.permiteRectificar, contexto.numeroNuevo.numeroPrevisto], [true, 'DG-41-060002']);
        const pagado = await pagosDe(previo.id);
        bien(await rectificar(previo.id, { color: 'AZUL' }, 1));
        assert.deepEqual([await numero(previo.id), (await mixto()).actual], ['DG-41-060002', 60002]);
        assert.deepEqual(await pagosDe(previo.id), pagado, 'rectificar no cobra');
        assert.equal((await consultar('DG-41-060001')).situacion, 'ANULADO_POR_REEMPLAZO');
        assert.match(await ver(previo.id), /reemplaza al certificado N\.° DG-41-060001, anulado por rectificación/);

        const dup = bien(await solicitar(previo.id));
        assert.equal((await mixto()).actual, 60002, 'solicitar no consume');
        const listo = bien(await procesar(dup.id));
        assert.deepEqual([listo.estado, listo.numeroAnterior, listo.numeroCertificado], ['DISPONIBLE', 'DG-41-060002', 'DG-41-060003']);

        const conformidad = await emitido('CONFORMIDAD');
        bien(await rectificar(conformidad.id, { color: 'AZUL' }, 1));
        const gnv = await emitido('GNV_ANUAL');
        bien(await rectificar(gnv.id, { color: 'AZUL' }, 1));
        assert.deepEqual([await numero(conformidad.id), await numero(gnv.id), (await mixto()).actual], ['DG-39-060005', 'DG-22-0060007', 60007]);
        // Una emisión posterior sigue la misma secuencia, sin saltos ni repetidos.
        assert.equal(await numero((await emitido('GLP_ANUAL')).id), 'DG-41-060008');
        assert.deepEqual(await sinCambios(), kardexAntes, 'sin movimientos ni saldos fabricados, y la sede sigue sin activar');

        const hoy = (await uno("SELECT (now() AT TIME ZONE 'America/Lima')::date::text d")).d;
        const historial = bien(await pedir('sistemas', 'GET', `/correlativos-sede/reemplazos?plantaKey=98&desde=${hoy}&hasta=${hoy}`));
        assert.deepEqual([historial.total, historial.filas[0].codigoDg, historial.filas[0].serie, historial.filas[0].numeroNuevo], [4, '22', 'MIXTO', 'DG-22-0060007']);
        const pendientes = await materiales('PENDIENTE');
        assert.deepEqual(pendientes.map((m) => [m.recurso, m.numeroAnterior, m.numeroNuevo, m.cantidadPrevista, m.causa, m.origen]).sort(), [
            ['HOJA', 'DG-22-0060006', 'DG-22-0060007', 1, 'SEDE_SIN_CONTROL', 'RECTIFICACION'], ['HOJA', 'DG-39-060004', 'DG-39-060005', 1, 'SEDE_SIN_CONTROL', 'RECTIFICACION'],
            ['HOJA', 'DG-41-060001', 'DG-41-060002', 1, 'SEDE_SIN_CONTROL', 'RECTIFICACION'], ['HOJA', 'DG-41-060002', 'DG-41-060003', 1, 'SEDE_SIN_CONTROL', 'DUPLICADO'],
            ['STICKER', 'DG-22-0060006', 'DG-22-0060007', 1, 'SEDE_SIN_CONTROL', 'RECTIFICACION'],
            ['STICKER', 'DG-41-060001', 'DG-41-060002', 1, 'SEDE_SIN_CONTROL', 'RECTIFICACION'], ['STICKER', 'DG-41-060002', 'DG-41-060003', 1, 'SEDE_SIN_CONTROL', 'DUPLICADO']]);
    });

    await t.test('sede sin activar: concurrencia, número ocupado, rango agotado y duplicado cobrado que espera número', async () => {
        const par = [await emitido('GLP_ANUAL'), await emitido('GLP_ANUAL')];
        const antes = (await mixto()).actual;
        (await Promise.all(par.map((x) => rectificar(x.id, { color: 'ROSA' }, 1)))).forEach(bien);
        assert.equal((await mixto()).actual, antes + 2);
        assert.notEqual(await numero(par[0].id), await numero(par[1].id));
        // Otro certificado ya tiene el número siguiente: no se pisa ni se salta en silencio.
        const ajeno = await crear('GLP_ANUAL');
        await admin.query('UPDATE fg_certificado SET numero_certificado = $2 WHERE id = $1', [ajeno.id, `DG-41-0${antes + 3}`]);
        mal(await rectificar(par[0].id, { color: 'GRIS' }, 2), 409, 'REEMPLAZO_NUMERO_OCUPADO');
        await admin.query('UPDATE fg_certificado SET numero_certificado = NULL WHERE id = $1', [ajeno.id]);
        // Queda un solo número: el duplicado cobrado lo aparta, pero la emisión puede llevárselo, como hoy.
        await admin.query("UPDATE fg_correlativo_certificado_sede SET numero_actual = rango_fin - 1 WHERE planta_key = '98' AND rango_inicio = 60001");
        const nuevo = await crear('GLP_ANUAL');
        bien(await cobrar(nuevo.id));
        bien(await facturar(nuevo.id));
        const dup = bien(await solicitar(par[0].id));
        fallar = true;
        assert.ok((await procesar(dup.id)).status >= 400);
        fallar = false;
        await admin.query("UPDATE fg_facturacion SET fecha_ultimo_intento = now() - interval '1 hour' WHERE operacion_id = $1", [dup.operacionId]);
        mal(await rectificar(par[1].id, { color: 'GRIS' }, 2), 409, 'REEMPLAZO_RANGO_MIXTO_AGOTADO');
        bien(await emitir(nuevo.id));
        assert.deepEqual(await mixto(), { actual: 60040, estado: 'AGOTADO' });
        const vigente = await numero(par[0].id);
        const espera = await procesar(dup.id);
        mal(espera, 409, 'REEMPLAZO_CUPO_PENDIENTE');
        assert.match(espera.body.message, /No se volverá a cobrar/);
        assert.equal(await numero(par[0].id), vigente);
        mal(await solicitar(par[1].id), 409, 'REEMPLAZO_RANGO_MIXTO_AGOTADO');
        Object.assign(previo, { dup, original: par[0].id, vigente });
    });

    await t.test('ejemplo SURCO DG-39: 20/20, emisión 19/19, rectificación 18/18, con el documento y el Kardex enlazados', async () => {
        await admin.query(`INSERT INTO fg_perfil_permiso(perfil_clave, permiso_clave) VALUES ('SISTEMAS', 'FAREGAS_CORRELATIVOS_AJUSTAR'),
            ('SISTEMAS', 'FAREGAS_CORRELATIVOS_CERRAR'), ('SISTEMAS', 'FAREGAS_CORRELATIVOS_ACTIVAR') ON CONFLICT DO NOTHING`);
        // Simplificación 2026-12-18: la primera recepción por tipo activa la sede sola.
        assert.equal(bien(await recibir(1, 20, { hojas: 20 })).activada, true);
        assert.deepEqual(await stock('39'), [20, 20, 0]);
        const { id } = await emitido('CONFORMIDAD');
        assert.deepEqual([await numero(id), await stock('39')], ['DG-39-000001', [19, 19, 0]]);
        const antes = await pagosDe(id);
        const fecha = (await uno('SELECT fecha_emision::text f FROM fg_certificado WHERE id = $1', [id])).f;

        const vista = bien(await pedir('operador', 'POST', `/${id}/rectificacion/previsualizacion`, { datosPropuestos: { color: 'AZUL' } }));
        assert.equal(vista.numeroNuevo.numeroPrevisto, 'DG-39-000002');
        assert.deepEqual(await stock('39'), [19, 19, 0], 'la vista previa no consume');

        const r = bien(await rectificar(id, { color: 'AZUL' }, 1));
        assert.deepEqual([r.resultado.numeroAnterior, r.resultado.numeroCertificado], ['DG-39-000001', 'DG-39-000002']);
        assert.deepEqual([await numero(id), await stock('39')], ['DG-39-000002', [18, 18, 0]]);
        const html = await ver(id);
        assert.match(html, /DG-39-000002/);
        assert.match(html, /Este certificado reemplaza al certificado N\.° DG-39-000001, anulado por rectificación de datos\./);
        assert.equal((html.match(/DG-39-000001/g) || []).length, 1, 'el número anterior solo aparece en la referencia');
        assert.deepEqual(await pagosDe(id), antes);
        assert.equal((await uno('SELECT fecha_emision::text f FROM fg_certificado WHERE id = $1', [id])).f, fecha);

        const serie = bien(await pedir('sistemas', 'GET', '/correlativos-sede/disponibilidad?plantaKey=98'))[0].series.find((s) => s.serie === '39');
        assert.deepEqual([serie.recibidos, serie.disponibles, serie.consumidos, serie.inutilizados, serie.reemplazados, serie.reemplazadosPorRectificacion], [20, 18, 2, 0, 2, 2],
            'incluye el DG-39 que se rectificó con el rango mixto');
        assert.deepEqual([serie.hojas.recibidas, serie.hojas.disponibles, serie.hojas.consumidos], [20, 18, 2]);
        const { filas } = bien(await pedir('sistemas', 'GET', '/correlativos-sede/movimientos?plantaKey=98&serie=39'));
        const rem = filas.find((m) => m.origen === 'RECTIFICACION' && m.recurso === 'CORRELATIVO');
        assert.deepEqual([rem.numeroAnterior, rem.numeroNuevo, rem.numeroCertificado, rem.saldoAnterior, rem.saldoPosterior, rem.motivo, rem.usuario],
            ['DG-39-000001', 'DG-39-000002', 'DG-39-000002', 19, 18, 'Dato mal digitado', 'f_operador']);
        const emision = filas.find((m) => m.origen === 'EMISION' && m.recurso === 'CORRELATIVO');
        assert.deepEqual([emision.numeroCertificado, emision.reemplazadoPor], ['DG-39-000001', 'DG-39-000002']);
        assert.equal(bien(await pedir('sistemas', 'GET', '/correlativos-sede/movimientos?plantaKey=98&origen=RECTIFICACION')).total, 2);

        const viejo = await consultar('DG-39-000001');
        assert.deepEqual([viejo.situacion, viejo.numeroVigente], ['ANULADO_POR_REEMPLAZO', 'DG-39-000002']);
        assert.match(viejo.mensaje, /no es válido.*rectificación.*DG-39-000002/);
        assert.equal((await consultar('DG-39-000002')).situacion, 'VIGENTE');
        mal(await pedir('operador', 'GET', '/numeros/DG-39-999999'), 404, 'NUMERO_NO_ENCONTRADO');

        // Segunda y tercera rectificación: cadena completa y un solo número válido.
        bien(await rectificar(id, { color: 'VERDE' }, 2));
        bien(await rectificar(id, { color: 'NEGRO' }, 3));
        assert.deepEqual(await cadena(id), [[1, 'RECTIFICACION', 'DG-39-000001', 'DG-39-000002'], [2, 'RECTIFICACION', 'DG-39-000002', 'DG-39-000003'],
            [3, 'RECTIFICACION', 'DG-39-000003', 'DG-39-000004']]);
        assert.deepEqual(await stock('39'), [16, 16, 0]);
        assert.match((await consultar('DG-39-000001')).mensaje, /reemplazó el DG-39-000002\. El vigente es el DG-39-000004/);
        const historial = bien(await pedir('operador', 'GET', `/${id}/rectificacion/historial`));
        assert.deepEqual(historial.versiones.map((v) => [v.numeroVersion, v.numeroCertificado, v.reemplazadoPor?.numero ?? null, v.esVigente]),
            [[1, 'DG-39-000001', 'DG-39-000002', false], [2, 'DG-39-000002', 'DG-39-000003', false], [3, 'DG-39-000003', 'DG-39-000004', false],
                [4, 'DG-39-000004', null, true]]);
        // El PDF reemplazado sale siempre marcado: pedir el original por la API ya no entrega una copia que parezca vigente.
        const marcado = await pedir('operador', 'GET', `/${id}/rectificacion/versiones/${historial.versiones[0].id}/pdf`);
        assert.match(marcado.archivo, /Certificado_DG-39-000001_Anulado_por_reemplazo\.pdf/);
        const original = await pedir('operador', 'GET', `/${id}/rectificacion/versiones/${historial.versiones[0].id}/pdf?original=1`);
        for (const p of [marcado, original]) assert.equal(p.body.subarray(0, 5).toString(), '%PDF-');
        assert.equal(original.archivo, marcado.archivo);
        const lista = await pedir('operador', 'GET', '/borradores?search=DG-39-000001');
        assert.deepEqual(lista.body.data.map((f) => [f.numeroCertificado, f.reemplazos.length]), [['DG-39-000004', 3]]);
    });

    await t.test('doble clic, concurrencia y fallo del PDF: un solo número por operación y el anterior sigue vigente si algo falla', async () => {
        const { id } = await emitido('CONFORMIDAD');
        const otro = await emitido('CONFORMIDAD');
        const inicial = await stock('39');
        const clave = randomUUID();
        const doble = await Promise.all([1, 2, 3].map(() => rectificar(id, { color: 'GRIS' }, 1, clave)));
        assert.deepEqual(doble.map((r) => r.status).sort(), [200, 200, 201], JSON.stringify(doble.map((r) => r.body.codigo)));
        assert.deepEqual([await stock('39'), (await cadena(id)).length], [[inicial[0] - 1, inicial[1] - 1, 0], 1]);
        // Dos usuarios a la vez sobre el mismo certificado: el segundo recibe un aviso.
        const choque = await Promise.all([rectificar(id, { color: 'AZUL' }, 2), rectificar(id, { color: 'LILA' }, 2)]);
        assert.deepEqual(choque.map((r) => r.status).sort(), [201, 409]);
        // Dos certificados a la vez: números distintos, aunque ambos previeran el mismo.
        const par = await Promise.all([rectificar(id, { color: 'ROSA' }, 3), rectificar(otro.id, { color: 'ROSA' }, 1)]);
        par.forEach(bien);
        assert.notEqual(await numero(id), await numero(otro.id));
        for (const x of [id, otro.id]) assert.ok((await ver(x)).includes(await numero(x)), 'el documento lleva el número entregado');

        const pdf = require('../services/faregas-certificado-pdf.service');
        const antes = [await numero(id), await stock('39'), await cadena(id)];
        const fallo = t.mock.method(pdf, 'generarPdfTemporal', async () => { throw new Error('ERROR_GENERACION_PDF: prueba'); });
        mal(await rectificar(id, { color: 'CREMA' }, 4), 503, 'RECTIFICACION_PDF_NO_GENERADO');
        fallo.mock.restore();
        assert.deepEqual([await numero(id), await stock('39'), await cadena(id)], antes);
        assert.match((await ver(id)), new RegExp(antes[0]));
    });

    await t.test('duplicado DG-41: cobra una vez, entrega número y hoja nuevos y conserva la trazabilidad del comprobante', async () => {
        bien(await recibir(501, 506, { tipoCertificado: 'GLP_ANUAL', hojas: 6, stickers: 6 }));
        const { id } = await emitido('GLP_ANUAL');
        assert.deepEqual([await numero(id), await stock('41')], ['DG-41-000501', [5, 5, 5]]);
        const dup = bien(await solicitar(id));
        assert.deepEqual(await stock('41'), [5, 5, 5], 'solicitar no consume');
        // NubeFact no responde: el cobro queda guardado y el cupo apartado.
        fallar = true;
        const fallo = await procesar(dup.id);
        assert.ok(fallo.status >= 400);
        fallar = false;
        assert.equal((await uno("SELECT estado FROM fg_correlativo_reserva WHERE duplicado_id = $1", [dup.id])).estado, 'ACTIVA');
        assert.equal(await numero(id), 'DG-41-000501');
        await admin.query("UPDATE fg_facturacion SET fecha_ultimo_intento = now() - interval '1 hour' WHERE operacion_id = $1", [dup.operacionId]);
        // El comprobante sale bien y falla el PDF: no se vuelve a facturar al reintentar.
        const pdf = require('../services/faregas-certificado-pdf.service');
        const roto = t.mock.method(pdf, 'generarPdfTemporal', async () => { throw new Error('ERROR_GENERACION_PDF: prueba'); });
        assert.ok((await procesar(dup.id)).status >= 500);
        roto.mock.restore();
        assert.equal(await numero(id), 'DG-41-000501');
        const enviadosAntes = enviados.length;
        const varios = await Promise.all([procesar(dup.id), procesar(dup.id)]);
        assert.ok(varios.some((r) => r.status === 200), JSON.stringify(varios.map((r) => r.body)));
        const listo = bien(await pedir('operador', 'GET', `/duplicados/${dup.id}`));
        assert.equal(enviados.length, enviadosAntes, 'no se emitió otro comprobante');
        assert.deepEqual([listo.estado, listo.numeroCertificado, listo.numeroAnterior], ['DISPONIBLE', 'DG-41-000502', 'DG-41-000501']);
        assert.deepEqual([await numero(id), await stock('41')], ['DG-41-000502', [4, 4, 4]]);
        assert.equal((await uno('SELECT expediente_tecnico e FROM fg_certificado_glp WHERE certificado_id = $1', [id])).e, 'DG-41-000502');
        assert.equal((await uno('SELECT COUNT(*)::int n FROM fg_pago p JOIN fg_orden_pago o ON o.id = p.orden_pago_id WHERE o.operacion_id = $1', [dup.operacionId])).n, 1);
        const vista = bien(await pedir('operador', 'GET', `/duplicados/${dup.id}/vista`));
        assert.match(vista.html, /reemplaza al certificado N\.° DG-41-000501, anulado por emisión de duplicado/);
        assert.equal((vista.html.match(/DG-41-000501/g) || []).length, 1);
        const pdfDup = await pedir('operador', 'GET', `/duplicados/${dup.id}/pdf`);
        assert.deepEqual([pdfDup.body.subarray(0, 5).toString(), /Certificado_Duplicado_DG-41-000502\.pdf/.test(pdfDup.archivo)], ['%PDF-', true]);

        const comercial = await pedir('operador', 'GET', `/duplicados/${dup.id}/comprobante/pdf-faregas`);
        assert.deepEqual([comercial.status, comercial.body.subarray(0, 5).toString()], [200, '%PDF-']);
        const { id: facturado } = await uno('SELECT id FROM fg_facturacion WHERE operacion_id = (SELECT operacion_id FROM fg_certificado_duplicado WHERE id = $1)', [dup.id]);
        const htmlComercial = await require('../services/faregas-comprobante-impreso.service').generarHtml(facturado);
        assert.match(htmlComercial, /DUPLICADO DEL CERTIFICADO DG-41-000501/);
        assert.match(htmlComercial, /DG-41-000502/);
        // Rectificar el duplicado y volver a duplicar: la cadena sigue y cada comprobante conserva su número.
        bien(await rectificar(id, { color: 'AZUL' }, 2));
        const dup2 = bien(await solicitar(id));
        bien(await procesar(dup2.id));
        assert.deepEqual((await cadena(id)).map((x) => x.slice(1)), [['DUPLICADO', 'DG-41-000501', 'DG-41-000502'],
            ['RECTIFICACION', 'DG-41-000502', 'DG-41-000503'], ['DUPLICADO', 'DG-41-000503', 'DG-41-000504']]);
        const ya = bien(await pedir('operador', 'GET', `/duplicados/${dup.id}`));
        assert.deepEqual([ya.numeroCertificado, ya.reemplazadoPor], ['DG-41-000502', 'DG-41-000503']);
        assert.match((await pedir('operador', 'GET', `/duplicados/${dup.id}/pdf`)).archivo, /Certificado_Duplicado_DG-41-000502_Anulado_por_reemplazo/);
        assert.match(bien(await pedir('operador', 'GET', `/duplicados/${dup.id}/vista`)).html, /CERTIFICADO SIN VALIDEZ/);
        const historial = bien(await pedir('operador', 'GET', '/duplicados/historial'));
        assert.deepEqual(historial.items.map((i) => [i.numeroAnterior, i.numeroCertificado]).sort(),
            [['DG-41-000501', 'DG-41-000502'], ['DG-41-000503', 'DG-41-000504'], ['DG-41-060002', 'DG-41-060003']]);

        const { obtenerDatosComprobanteImpreso } = require('../services/faregas-comprobante-impreso.service');
        if (obtenerDatosComprobanteImpreso) {
            const f = await uno('SELECT id FROM fg_facturacion WHERE certificado_id = $1', [id]);
            assert.equal((await obtenerDatosComprobanteImpreso(f.id)).viewModel.numeroCertificado, 'DG-41-000501');
        }
        const { obtenerReporteFinanciero } = require('../services/faregas-reporte-financiero.service');
        const hoy = (await uno("SELECT (now() AT TIME ZONE 'America/Lima')::date::text d")).d;
        const reporte = await obtenerReporteFinanciero({ plantasAutorizadas: ['98'], plantasFiltro: [], desde: hoy, hasta: hoy, username: 'f_sistemas' });
        const lineas = reporte.lineas.filter((l) => Number(l.certificado_id) === id || [dup.id, dup2.id].includes(Number(l.duplicado_id)));
        const propias = lineas.map((l) => [l.numero_certificado, l.numero_certificado_vigente, l.vehiculo_marca]).sort();
        assert.deepEqual(propias, [['DG-41-000501', 'DG-41-000504', 'TOYOTA'], ['DG-41-000502', 'DG-41-000504', 'TOYOTA'], ['DG-41-000504', null, 'TOYOTA']]);
        // Ejecutivo: quien registró el certificado, solo si está vinculado a un ejecutivo. Sin vínculo queda vacío.
        const ejecutivos = async () => (await obtenerReporteFinanciero({ plantasAutorizadas: ['98'], plantasFiltro: [], desde: hoy, hasta: hoy, username: 'f_sistemas' }))
            .lineas.filter((l) => Number(l.certificado_id) === id || Number(l.duplicado_id) === dup.id).map((l) => l.ejecutivo_atencion);
        assert.deepEqual(await ejecutivos(), [null, null]);
        await admin.query("INSERT INTO fg_ejecutivo(nombre, usuario_creacion, username) VALUES ('EJECUTIVO LAB', 'f_sistemas', 'f_operador')");
        assert.deepEqual(await ejecutivos(), ['EJECUTIVO LAB', 'EJECUTIVO LAB']);
        await admin.query("DELETE FROM fg_ejecutivo WHERE username = 'f_operador'");
        const { obtenerDocumentosEmitidosExtendido } = require('../services/faregas-documentos-emitidos-extendido.service');
        const extendido = await obtenerDocumentosEmitidosExtendido({ plantasAutorizadas: ['98'], plantasFiltro: [], desde: hoy, hasta: hoy });
        const certificadosDoc = extendido.cabeceras.map((d) => d.certificados);
        for (const n of ['DG-41-000501', 'DG-41-000502', 'DG-41-000504']) assert.equal(certificadosDoc.filter((x) => x === n).length, 1, n);
    });

    await t.test('sin correlativos o sin hojas: aviso claro, sin cobro y con el certificado vigente', async () => {
        const { id } = await emitido('GLP_ANUAL');
        bien(await rectificar(id, { color: 'AZUL' }, 1));
        assert.deepEqual(await stock('41'), [0, 0, 0]);
        mal(await rectificar(id, { color: 'VERDE' }, 2), 409, 'REEMPLAZO_SIN_CORRELATIVOS');
        mal(await solicitar(id), 409, 'REEMPLAZO_SIN_CORRELATIVOS');
        // Llegan números sin hojas: cada material se distribuye por separado.
        bien(await recibir(601, 605, { tipoCertificado: 'GLP_ANUAL', hojas: 0 }));
        mal(await rectificar(id, { color: 'VERDE' }, 2), 409, 'REEMPLAZO_SIN_HOJAS');
        assert.deepEqual([await numero(id), (await stock('41'))[0]], ['DG-41-000506', 5]);
        // Último cupo: entre solicitar y cobrar se agota, y el cobro se rechaza completo.
        mal(await pedir('sistemas', 'POST', '/correlativos-sede/ajustes', { plantaKey: '98', serie: '41', recurso: 'HOJA', tipo: 'AJUSTE', sentido: 'ENTRADA',
            cantidad: 1, motivo: 'Hoja encontrada', idempotencia: randomUUID() }), 409, 'AJUSTE_NO_SUMA_STOCK');
        bien(await recibir(undefined, undefined, { tipoCertificado: 'GLP_ANUAL', hojas: 1 }));
        const dup = bien(await solicitar(id));
        bien(await rectificar(id, { modelo: 'RAV4' }, 2));
        mal(await procesar(dup.id), 409, 'REEMPLAZO_SIN_HOJAS');
        assert.equal((await uno('SELECT COUNT(*)::int n FROM fg_orden_pago o JOIN fg_pago p ON p.orden_pago_id = o.id WHERE o.operacion_id = $1', [dup.operacionId])).n, 0);
        // Con hojas, el duplicado sale del certificado ya rectificado.
        bien(await recibir(undefined, undefined, { tipoCertificado: 'GLP_ANUAL', hojas: 2 }));
        const listo = bien(await procesar(dup.id));
        assert.deepEqual([listo.numeroAnterior, listo.numeroCertificado], ['DG-41-000601', 'DG-41-000602']);
        assert.match(bien(await pedir('operador', 'GET', `/duplicados/${dup.id}/vista`)).html, /RAV4/);
    });

    await t.test('DG-22: emisión, rectificación y duplicado con su propio ancho; las alertas de saldo bajo también cuentan los reemplazos', async () => {
        const { n: antes } = await uno("SELECT COUNT(*)::int n FROM fg_correlativo_alerta WHERE planta_key = '98' AND serie = '22'");
        // El semáforo pasa a amarillo por debajo de 40 hojas: con 41 la emisión deja 40 (verde) y la rectificación cruza a amarillo.
        bien(await recibir(1, 41, { tipoCertificado: 'GNV_ANUAL', stickers: 11 }));
        const { id } = await emitido('GNV_ANUAL');
        assert.equal(await numero(id), 'DG-22-0000001');
        assert.equal((await uno("SELECT COUNT(*)::int n FROM fg_correlativo_alerta WHERE planta_key = '98' AND serie = '22'")).n, antes);
        bien(await rectificar(id, { color: 'AZUL' }, 1));
        assert.ok((await uno("SELECT COUNT(*)::int n FROM fg_correlativo_alerta WHERE planta_key = '98' AND serie = '22' AND recurso = 'HOJA' AND nivel = 'AMBAR'")).n > antes);
        bien(await procesar(bien(await solicitar(id)).id));
        assert.deepEqual([await numero(id), await stock('22')], ['DG-22-0000003', [38, 38, 8]]);
    });

    await t.test('un número reemplazado no vuelve a usarse y la cadena no se puede alterar', async () => {
        const otro = await crear('CONFORMIDAD');
        await assert.rejects(admin.query("UPDATE fg_certificado SET numero_certificado = 'DG-39-000001' WHERE id = $1", [otro.id]), /NUMERO_CERTIFICADO_YA_REEMPLAZADO/);
        await assert.rejects(admin.query('DELETE FROM fg_certificado_reemplazo'), /REEMPLAZO_INMUTABLE/);
        await assert.rejects(admin.query("UPDATE fg_certificado_reemplazo SET numero_nuevo = 'X'"), /REEMPLAZO_INMUTABLE/);
        await assert.rejects(recibir(1, 3), /RANGO_SE_SOLAPA/);
        const { rows } = await admin.query(`SELECT s.serie FROM fg_correlativo_saldo s LEFT JOIN (SELECT planta_key, serie, recurso, SUM(entrada - salida) t
            FROM fg_correlativo_movimiento GROUP BY 1, 2, 3) m USING (planta_key, serie, recurso) WHERE s.saldo <> COALESCE(m.t, 0)`);
        assert.deepEqual(rows, []);
        for (const p of enviados) assert.equal(p.enviar_automaticamente_a_la_sunat, false);
    });

    await t.test('al activar la sede, el duplicado que esperaba número sale del DG con su hoja y sin volver a cobrar', async () => {
        const antes = await stock('41');
        const listo = bien(await procesar(previo.dup.id));
        assert.deepEqual([listo.numeroAnterior, listo.numeroCertificado], [previo.vigente, 'DG-41-000603']);
        assert.deepEqual(await stock('41'), [antes[0] - 1, antes[1] - 1, antes[2]]);
        assert.equal((await uno('SELECT COUNT(*)::int n FROM fg_pago p JOIN fg_orden_pago o ON o.id = p.orden_pago_id WHERE o.operacion_id = $1', [previo.dup.operacionId])).n, 1);
        assert.deepEqual((await db.query('SELECT serie, estado FROM fg_correlativo_reserva WHERE duplicado_id = $1 ORDER BY id', [previo.dup.id])).rows,
            [{ serie: 'MIXTO', estado: 'LIBERADA' }, { serie: '41', estado: 'CONSUMIDA' }]);
    });

    await t.test('una sede activada nunca usa el rango mixto para reemplazar y exige saber cuántas hojas usa el tipo', async () => {
        const { id } = await emitido('CONFORMIDAD');
        const { serie } = await uno('SELECT serie FROM fg_correlativo_reserva WHERE certificado_id = $1', [id]);
        assert.equal(serie, '39');
        // Sin configuración propia el tipo usa una hoja por certificado (simplificación 2026-12-18), así que el reemplazo
        // ya no se bloquea por falta de configuración. Aunque la hoja no sea obligatoria al emitir, el reemplazo la descuenta.
        await admin.query("UPDATE fg_correlativo_tipo_config SET hojas_por_certificado = NULL, hojas_obligatorio = FALSE WHERE tipo_certificado_clave = 'CONFORMIDAD'");
        const antes = await stock('39');
        bien(await rectificar(id, { color: 'AZUL' }, 1));
        assert.deepEqual(await stock('39'), [antes[0] - 1, antes[1] - 1, 0]);
        await admin.query("UPDATE fg_correlativo_tipo_config SET hojas_por_certificado = 1 WHERE tipo_certificado_clave = 'CONFORMIDAD'");
        await admin.query("UPDATE fg_correlativo_tipo_config SET hojas_obligatorio = TRUE WHERE tipo_certificado_clave = 'CONFORMIDAD'");
    });

    await t.test('conciliar el material pendiente: con o sin descuento, una sola vez, con permiso y sin saldos ficticios', async () => {
        const pendientes = await materiales('PENDIENTE');
        const hojas = pendientes.filter((m) => m.recurso === 'HOJA' && m.serie === '39');
        const conciliar = (id, datos, quien = 'sistemas') => pedir(quien, 'POST', `/correlativos-sede/materiales/${id}/conciliar`, datos);
        assert.equal((await conciliar(hojas[0].id, { cantidad: 1, motivo: 'x' }, 'operador')).status, 403);
        mal(await conciliar(hojas[0].id, { cantidad: 1 }), 400, 'MOTIVO_REQUERIDO');
        mal(await conciliar(hojas[0].id, { cantidad: 51, motivo: 'x' }), 400, 'CONCILIACION_INVALIDA');
        const antes = await stock('39');
        mal(await conciliar(hojas[0].id, { cantidad: 50, motivo: 'x', descontar: true }), 409, 'SALDO_INSUFICIENTE');
        bien(await conciliar(hojas[0].id, { cantidad: 2, motivo: 'Una hoja se malogró', descontar: true }));
        assert.deepEqual(await stock('39'), [antes[0], antes[1] - 2, 0]);
        mal(await conciliar(hojas[0].id, { cantidad: 1, motivo: 'x' }), 409, 'PENDIENTE_YA_CONCILIADO');
        const sticker = pendientes.find((m) => m.recurso === 'STICKER');
        const saldos = await sinCambios();
        bien(await conciliar(sticker.id, { cantidad: 1, motivo: 'Era material anterior al control' }));
        assert.deepEqual(await sinCambios(), saldos, 'sin descuento solo queda la constancia');
        assert.equal((await materiales('PENDIENTE')).length, pendientes.length - 2);
        assert.deepEqual((await materiales('CONCILIADO')).map((m) => [m.cantidadReal, m.descontado]).sort(), [[1, false], [2, true]]);
        await assert.rejects(admin.query('DELETE FROM fg_correlativo_material_pendiente'), /MATERIAL_PENDIENTE_NO_ELIMINABLE/);
        await assert.rejects(admin.query('UPDATE fg_correlativo_material_pendiente SET cantidad_real = 9 WHERE conciliado_en IS NOT NULL'), /MATERIAL_PENDIENTE_INMUTABLE/);
        await assert.rejects(db.query('DELETE FROM fg_correlativo_material_pendiente'), /permiso denegado|permission denied/);
    });

    await t.test('el duplicado de Conformidad sigue sin venderse, como hoy', async () => {
        const { id } = await emitido('CONFORMIDAD');
        assert.equal((await solicitar(id)).status, 400);
    });

    await t.test('chips de 40 dígitos: ingreso, duplicados, búsqueda, transferencia, certificado, venta y reporte conservan todas las cifras', async () => {
        const { id: fiscal } = await uno(`INSERT INTO fg_producto_facturacion(codigo_sku, descripcion, tipo_producto, unidad, precio_referencia, precio_unitario,
            tipo_afectacion_igv, categoria_id, naturaleza_spot, sujeto_detraccion, es_para_venta, activo, codigo_clasificacion_sunat)
            VALUES ('LAB-CHIP', 'CHIP GNV', 'Producto', 'NIU', 30, 25.42, '10', $1, 'BIEN', false, TRUE, TRUE, '43211500') RETURNING id`, [categoria.id]);
        const { id: inventario } = await uno(`INSERT INTO fg_producto_inventariable(codigo, nombre, tipo, producto_facturacion_id, codigo_autogenerable)
            VALUES ('CHIP', 'CHIP LAB', 'CHIP_SERIALIZADO', $1, TRUE) RETURNING id`, [fiscal]);
        await admin.query("INSERT INTO fg_planta(key, nombre, empresa_key) VALUES ('13', 'SURQUILLO', 'FAREGAS') ON CONFLICT DO NOTHING");
        await admin.query("INSERT INTO fg_usuario_planta(usuario_username, plantas_key) VALUES ('f_sistemas', '13') ON CONFLICT DO NOTHING");
        await admin.query("INSERT INTO fg_perfil_planta(perfil_clave, planta_key) VALUES ('SISTEMAS', '13') ON CONFLICT DO NOTHING");
        for (const p of ['13', '98']) {
            await admin.query(`INSERT INTO fg_producto_inventariable_sede(producto_inventariable_id, planta_key, precio, stock_permitido, venta_habilitada, producto_facturacion_id)
                VALUES ($1, $2, 30, TRUE, TRUE, $3)`, [inventario, p, fiscal]);
        }
        await admin.query(`INSERT INTO fg_perfil_permiso(perfil_clave, permiso_clave) SELECT 'SISTEMAS', p FROM unnest(ARRAY['MENU_CHIPS_INVENTARIO', 'MENU_CHIPS_VENTAS',
            'MENU_CHIPS_TIPOS', 'CHIPS_VER', 'CHIPS_INGRESAR', 'CHIPS_TRANSFERIR', 'CHIPS_VENDER', 'CHIPS_CONFIGURAR']) p ON CONFLICT DO NOTHING`);
        const ceros = '0'.repeat(39);
        const codigos = [1, 2, 3].map((n) => `${ceros}${n}`);
        const consolidar = (numeros) => pedir('sistemas', 'POST', '/chips/inventario-fisico/consolidaciones', { plantaKey: '98', numeros, solicitud: randomUUID() });
        const ok = (r) => { assert.ok(r.status < 300, JSON.stringify(r)); return r.body; };
        await abastecerChips({ plantaKey: '98', cantidad: 9 }, { username: 'f_sistemas', perfil_id: 'SISTEMAS' });
        ok(await pedir('sistemas', 'POST', '/chips/inventario-fisico/recepciones', { plantaKey: '98', cantidad: 9, solicitud: randomUUID() }));
        // Escribir códigos directamente en una sede ya no existe: creaba stock sin pasar por el Almacén central.
        for (const ruta of ['ingresos', 'ingresos/proponer-codigos', 'inventario-cantidad/ingresos']) {
            assert.equal((await pedir('sistemas', 'POST', `/chips/${ruta}`, { productoInventariableId: Number(inventario), numeros: codigos, cantidad: 5 })).status, 410);
        }
        ok(await consolidar(codigos));
        assert.deepEqual((await db.query('SELECT numero_chip FROM fg_chip ORDER BY id')).rows.map((f) => f.numero_chip), codigos);
        // Un código que solo difiere en la cifra 40 es otro chip; el mismo se rechaza.
        ok(await consolidar([`${ceros}4`]));
        const repetido = await consolidar([codigos[0]]);
        assert.ok(repetido.status >= 400);
        assert.match(JSON.stringify(repetido.body), new RegExp(codigos[0]));
        for (const n of [15, 16, 20, 30]) ok(await consolidar([`${'9'.repeat(n - 1)}7`]));
        assert.equal((await uno('SELECT COUNT(*)::int n FROM fg_chip')).n, 8);
        assert.equal((await uno("SELECT numero_chip FROM fg_chip WHERE length(numero_chip) = 16")).numero_chip, '9999999999999997');

        const busqueda = ok(await pedir('sistemas', 'GET', `/chips?buscar=${codigos[1]}`));
        assert.deepEqual((busqueda.data || busqueda.chips || busqueda.items).map((c) => c.numero_chip), [codigos[1]]);
        ok(await pedir('sistemas', 'POST', '/chips/transferencias', { productoInventariableId: Number(inventario), destinoKey: '13', numeros: [codigos[2]] }));
        assert.equal((await uno('SELECT planta_actual_key p FROM fg_chip WHERE numero_chip = $1', [codigos[2]])).p, '13');

        // En el certificado el código completo, sin el tope anterior de 15 caracteres.
        const { id: cert } = await crear('GNV_ANUAL');
        await admin.query('UPDATE fg_certificado SET producto_chip_id = $2, producto_facturacion_chip_id = $3, precio_chip = 30 WHERE id = $1', [cert, inventario, fiscal]);
        ok(await pedir('operador', 'PUT', `/borradores/${cert}/chip`, { numeroChip: codigos[0] }));
        assert.equal((await uno('SELECT c.numero_chip n FROM fg_certificado_chip cc JOIN fg_chip c ON c.id = cc.chip_id WHERE cc.certificado_id = $1', [cert])).n, codigos[0]);
        await db.query('UPDATE fg_certificado_gnv SET numero_chip = $2 WHERE certificado_id = $1', [cert, codigos[0]]);

        // Venta solo de chip: sin certificado ni vehículo, y presente en los reportes.
        const venta = ok(await pedir('sistemas', 'POST', '/chips/venta-directa', { chips: [codigos[1]], tipoComprobante: 'BOLETA', tipoDocumentoCliente: 'DNI',
            nroDocumento: '44556677', nombreRazonSocial: 'CLIENTE CHIP', direccion: 'LIMA', telefono: '987654321', condicionPago: 'CONTADO',
            pagosAgregados: [{ tipo: 'efectivo', importe: 30 }], recepcionConfirmada: true }));
        assert.equal((await uno('SELECT estado FROM fg_chip WHERE numero_chip = $1', [codigos[1]])).estado, 'VENDIDO', JSON.stringify(venta));
        // PDF comercial de una venta de chips: códigos completos y sin datos de vehículo.
        const pdfChips = await pedir('sistemas', 'GET', `/chips/ventas/${venta.operacionId}/comprobante/pdf-faregas`);
        assert.deepEqual([pdfChips.status, pdfChips.body.subarray(0, 5).toString()], [200, '%PDF-']);
        const htmlChips = await require('../services/faregas-comprobante-impreso.service').generarHtml(venta.facturacion.id);
        assert.match(htmlChips, /VENTA DE 1 CHIP/);
        assert.ok(htmlChips.includes(codigos[1]));
        assert.doesNotMatch(htmlChips, /Marca Vehículo/);
        const { obtenerReporteFinanciero } = require('../services/faregas-reporte-financiero.service');
        const hoy = (await uno("SELECT (now() AT TIME ZONE 'America/Lima')::date::text d")).d;
        const reporte = await obtenerReporteFinanciero({ plantasAutorizadas: ['98'], plantasFiltro: [], desde: hoy, hasta: hoy, username: 'f_sistemas' });
        const [linea] = reporte.lineas.filter((l) => l.numero_chip === codigos[1]);
        assert.deepEqual([linea.numero_certificado, linea.vehiculo_placa, linea.vehiculo_marca, linea.vehiculo_tipo], [null, null, null, null]);
        const [comprobante] = reporte.comprobantes.filter((c) => Number(c.operacion_id) === Number(linea.operacion_id));
        assert.deepEqual([comprobante.telefono, comprobante.numero_certificado], ['987654321', null]);
    });
});

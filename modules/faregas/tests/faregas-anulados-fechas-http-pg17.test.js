// Fechas de Lima, estado y bloqueo de impresión de los certificados anulados, por HTTP y con el reloj del servidor en UTC, como en AWS.
// Sólo se ejecuta con FAREGAS_LAB_PORT y FAREGAS_KARDEX_LAB_DB=inspeccion contra un PostgreSQL 17 local y aislado.
// NubeFact se sustituye en la red: ninguna petición sale del equipo ni prueba la respuesta real de SUNAT.
process.env.TZ = 'UTC';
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
        NUBEFACT_FAREGAS_DEMO_RUC: '20100070970'
    });
}
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

test('fechas de Lima y certificados anulados', { skip: !activo }, async (t) => {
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
    let baja = 'PENDIENTE';
    t.mock.method(axios, 'post', async (url, payload) => {
        assert.equal(url, process.env.NUBEFACT_FAREGAS_DEMO_API_URL);
        if (payload.operacion === 'consultar_comprobante') {
            if (enviados.some((e) => e.operacion === 'generar_comprobante' && e.serie === payload.serie && Number(e.numero) === Number(payload.numero))) {
                return { status: 200, data: { aceptada_por_sunat: false, enlace_del_pdf: 'https://www.nubefact.com/cpe/x.pdf', serie: payload.serie, numero: payload.numero } };
            }
            return { status: 400, data: { errors: 'El documento no existe en NUBEFACT', codigo: 24 } };
        }
        enviados.push(payload);
        if (/anulacion/.test(payload.operacion)) {
            if (baja === 'ERROR') return { status: 400, data: { errors: 'La baja no procede', codigo: 24 } };
            return { status: 200, data: { sunat_ticket_numero: 'T1', aceptada_por_sunat: baja === 'ACEPTADA' } };
        }
        return { status: 200, data: { aceptada_por_sunat: false, codigo_hash: 'hash', enlace_del_pdf: 'https://www.nubefact.com/cpe/x.pdf',
            enlace: 'https://www.nubefact.com/cpe/x', serie: payload.serie, numero: payload.numero, sunat_description: null } };
    });

    await admin.query(`
        INSERT INTO formapago (key, nombre) VALUES ('credito', 'Crédito') ON CONFLICT DO NOTHING;
        INSERT INTO fg_empresa (key, nombre) VALUES ('FAREGAS', 'Laboratorio') ON CONFLICT DO NOTHING;
        UPDATE fg_empresa SET ruc = '20100070970', activo = TRUE, direccion = 'LIMA' WHERE key = 'FAREGAS';
        INSERT INTO fg_empresa_facturador (empresa_key, credencial_clave) VALUES ('FAREGAS', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_planta (key, nombre, empresa_key) VALUES ('98', 'SURCO', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_serie_comprobante (planta_key, tipo_comprobante, serie, es_predeterminada, proveedor_emision, entorno_emision, empresa_key)
            VALUES ('98', 'BOLETA', 'BBB1', TRUE, 'NUBEFACT', 'DEMO', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario (username, user_type, contrasenha, perfil_id, estado) VALUES ('r_caja', 'LAB', 'x', 'OPERADOR', TRUE) ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario_planta (usuario_username, plantas_key) VALUES ('r_caja', '98') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_planta (perfil_clave, planta_key) VALUES ('OPERADOR', '98') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave) VALUES ('OPERADOR', 'FAREGAS_CONFIRMAR_DEVOLUCION'), ('OPERADOR', 'MENU_INICIO'), ('OPERADOR', 'MENU_DASHBOARD'), ('OPERADOR', 'DASHBOARD_EXPORTAR'),
            ('OPERADOR', 'FAREGAS_SOLICITUD_CREAR'), ('OPERADOR', 'FAREGAS_SOLICITUD_VER'), ('OPERADOR', 'FAREGAS_SOLICITUD_APROBAR'),
            ('OPERADOR', 'FAREGAS_SOLICITUD_AUTOAPROBAR'), ('OPERADOR', 'FAREGAS_SOLICITUD_AUTOEJECUTAR'), ('OPERADOR', 'FAREGAS_CERTIFICADO_ANULAR_EJECUTAR'),
            ('OPERADOR', 'FAREGAS_ANULAR_COMPROBANTE') ON CONFLICT DO NOTHING;
        SET session_replication_role = replica;
        INSERT INTO fg_correlativo_certificado_sede(planta_key, rango_inicio, rango_fin, numero_actual, estado) VALUES ('98', 60001, 60040, 60000, 'ACTIVO');
        SET session_replication_role = origin;
    `);
    const fila = async (sql, args) => (await admin.query(sql, args)).rows[0].id;
    const categoria = await fila(`INSERT INTO fg_categoria_servicio(codigo, nombre) VALUES ('LAB', 'LAB') RETURNING id`);
    const servicios = {};
    for (const [codigo, precio, modalidad] of [['LAB-A', 80, 'ANUAL'], ['LAB-B', 120, 'INICIAL']]) {
        const producto = await fila(`INSERT INTO fg_producto_facturacion(codigo_sku, descripcion, tipo_producto, unidad, precio_referencia,
            tipo_afectacion_igv, categoria_id, naturaleza_spot, sujeto_detraccion)
            VALUES ($1::varchar, $1::varchar, 'Producto', 'ZZ', $2, '10', $3, 'SERVICIO', false) RETURNING id`, [codigo, precio, categoria]);
        const servicio = await fila(`INSERT INTO fg_servicio(codigo, nombre, familia, categoria_id, tipo_flujo, tipo_certificado_clave, modalidad)
            VALUES ($1::varchar, $1::varchar, 'GLP', $2, 'CERTIFICACION', 'GLP_ANUAL', $3) RETURNING id`, [codigo, categoria, modalidad]);
        await admin.query(`INSERT INTO fg_tarifa(planta_key, codigo, familia, nombre, tipo_certificado_clave, modalidad, precio, servicio_id, producto_facturacion_id)
            VALUES ('98', $1::varchar, 'GLP', $1::varchar, 'GLP_ANUAL', $4, $5, $2, $3)`, [codigo, servicio, producto, modalidad, precio]);
        servicios[codigo] = { producto, servicio, precio };
    }
    const campana = async (nombre, tipo, valor) => {
        const id = await fila(`INSERT INTO fg_descuento(codigo, nombre, tipo, tipo_calculo, valor, fecha_inicio, fecha_fin, usuario_creacion)
            VALUES ($1::varchar, $1::varchar, 'CAMPANA', $2, $3, now() - interval '1 day', now() + interval '30 days', 'r_caja') RETURNING id`, [nombre, tipo, valor]);
        for (const { servicio } of Object.values(servicios)) {
            await admin.query(`INSERT INTO fg_descuentodetalle(descuento_id, servicio_id, tipo_calculo, valor, planta_key, usuario_creacion)
                VALUES ($1, $2, $3, $4, '98', 'r_caja')`, [id, servicio, tipo, valor]);
        }
        return Number(id);
    };
    const mitad = await campana('DESCUENTITO', 'PORCENTAJE', 50);
    const diez = await campana('DIEZ SOLES', 'MONTO', 10);
    await admin.query(`INSERT INTO fg_descuentocliente(descuento_id, codigo, max_usos, usuario_creacion) VALUES ($1, 'CLIENTE-1', 1, 'r_caja')`, [mitad]);
    const cortesia = Number((await uno("SELECT id FROM fg_descuento WHERE codigo = 'CORTESIA_FAREGAS'")).id);

    const express = require('express');
    const app = express();
    app.use(express.json());
    app.use('/api', require('../routes/faregas.routes'));
    const servidor = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
    t.after(async () => { await new Promise((ok) => servidor.close(ok)); await db.end(); await admin.end(); });
    const session_jti = randomUUID();
    await db.query(`INSERT INTO fg_usuario_sesion (usuario_username, session_jti, planta_key, access_expires_utc)
        VALUES ('r_caja', $1, '98', now() + interval '2 days')`, [session_jti]);
    const token = jwt.sign({ username: 'r_caja', perfil_id: 'OPERADOR', planta_key: '98', session_jti, faregas_flow: 'authenticated' }, 'laboratorio', { expiresIn: '1h' });
    const pedir = async (metodo, ruta, body) => {
        const r = await fetch(`http://127.0.0.1:${servidor.address().port}/api${ruta}`, {
            method: metodo, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body)
        });
        const texto = await r.text();
        return { status: r.status, body: texto ? JSON.parse(texto) : null };
    };
    const bien = (r) => { assert.ok(r.status < 300, JSON.stringify(r)); return r.body?.data ?? r.body; };
    const mal = (r, codigo, status = 409) => assert.deepEqual([r.status, r.body.codigo], [status, codigo], JSON.stringify(r));

    const crear = async () => {
        const id = bien(await pedir('POST', '/certificados/borradores', { tarifaCodigo: 'LAB-A', placa: 'ABC123', categoria: 'M1' })).id;
        return Number(id);
    };
    const pagos = async (id) => bien(await pedir('GET', `/certificados/borradores/${id}/pagos`));
    const total = async (id) => Number((await pagos(id)).importeTotal);
    const poner = (id, descuentoId) => pedir('PUT', `/descuentos/borradores/${id}/aplicar`, { descuentoId });
    const ponerCodigo = (id, codigo) => pedir('PUT', `/descuentos/borradores/${id}/aplicar`, { codigo });
    const quitar = (id) => pedir('DELETE', `/descuentos/borradores/${id}/aplicar`);
    const cobrar = async (id, importes, extra = {}) => {
        const previos = (await pagos(id)).pagos.filter((p) => p.estado === 'CAN');
        return pedir('POST', `/certificados/borradores/${id}/pagos/confirmar`, { importeTotal: await total(id), condicionPago: 'CONTADO', tipoComprobante: 'BOLETA',
            pagos: importes, recepcionConfirmada: true, idempotencia: randomUUID(), pagosConfirmadosIds: previos.map((p) => p.id), ...extra });
    };
    const efectivo = (importe) => [{ tipo: 'efectivo', importe }];
    const corregir = async (id) => {
        for (const p of (await pagos(id)).pagos.filter((x) => x.estado === 'CAN')) {
            bien(await pedir('POST', `/certificados/borradores/${id}/pagos/${p.id}/revertir`, { motivo: 'Cobro registrado por error', confirmado: true }));
        }
    };
    const condicion = async (id, condicionPago) => pedir('PUT', `/certificados/borradores/${id}/pagos`, { importeTotal: await total(id), condicionPago, pagos: [], tipoComprobante: 'FACTURA',
        ...(condicionPago === 'CREDITO' ? { fechaInicioCredito: '2026-12-28', fechaVencimientoCredito: '2027-01-28' } : {}) });
    const servicio = (id, tarifaCodigo) => pedir('PATCH', `/certificados/borradores/${id}`, { tarifaCodigo });
    const emitir = async (id) => {
        bien(await pedir('PUT', `/certificados/borradores/${id}/facturacion`, { tipoComprobante: 'BOLETA', tipoDocumentoCliente: 'DNI',
            nroDocumento: '44556677', nombreRazonSocial: 'CLIENTE LABORATORIO', direccion: 'LIMA', condicionPago: 'CONTADO' }));
        bien(await pedir('POST', `/certificados/borradores/${id}/facturacion/emitir`));
        bien(await pedir('POST', `/certificados/borradores/${id}/emitir`));
        assert.equal((await uno('SELECT estado FROM fg_certificado WHERE id = $1', [id])).estado, 'EMITIDO');
        return enviados.at(-1);
    };

    const sesion = (await uno('SHOW timezone')).TimeZone;
    assert.ok(['UTC', 'Etc/UTC', 'GMT'].includes(sesion), `la sesión de PostgreSQL debe estar en UTC como en el servidor: ${sesion}`);
    const enBase = async (sql, args) => {
        const cliente = await admin.connect();
        try {
            await cliente.query("SET timezone = 'UTC'; SET session_replication_role = replica");
            await cliente.query(sql, args);
        } finally { await cliente.query('RESET session_replication_role; RESET timezone'); cliente.release(); }
    };
    const nuevo = async () => {
        const id = await crear();
        bien(await cobrar(id, efectivo(80)));
        await emitir(id);
        return id;
    };
    const certificado = (id) => uno('SELECT * FROM fg_certificado WHERE id = $1', [id]);
    const panel = async (filtros) => (await pedir('GET', `/certificados/borradores?page=1&limit=100${filtros}`)).body.data;
    const anular = async (id) => {
        const s = bien(await pedir('POST', '/solicitudes-operacion', { tipoOperacion: 'ANULAR_AMBOS', certificadoId: id, motivo: 'Placa equivocada', idempotenciaClave: randomUUID() }));
        const r = await pedir('POST', `/solicitudes-operacion/${s.id}/aprobar-y-ejecutar-anulacion-total`, { version: s.version, confirmarAutoaprobacion: true,
            confirmarAutoejecucion: true, justificacion: 'Autorizado en laboratorio' });
        bien(r);
        return { solicitud: r.body.data, ...r.body };
    };

    await t.test('baja enviada y sin respuesta de SUNAT: certificado ANULADO, comprobante con baja pendiente e impresión bloqueada', async () => {
        const id = await nuevo();
        const vigente = await nuevo();
        bien(await pedir('GET', `/certificados/borradores/${id}/previsualizacion`));
        const r = await anular(id);
        assert.deepEqual([r.solicitud.estado, r.resultadoFiscal.estado, r.resultadoTecnico.estado], ['EN_EJECUCION', 'BAJA_FISCAL_PENDIENTE', 'ANULADO']);
        const cert = await certificado(id);
        assert.deepEqual([cert.estado, cert.motivo_anulacion, cert.usuario_anulacion, Boolean(cert.fecha_anulacion)], ['ANULADO', 'Placa equivocada', 'r_caja', true]);
        assert.equal((await uno('SELECT estado FROM fg_facturacion WHERE certificado_id = $1', [id])).estado, 'PENDIENTE_SUNAT', 'el comprobante no se da por anulado');

        const anulados = await panel('&estado=ANULADO');
        const fila = anulados.find((f) => Number(f.id) === id);
        assert.deepEqual([fila.estado, fila.estadoAnulacion, fila.motivoAnulacion, fila.usuarioAnulacion, Boolean(fila.fechaAnulacion), Boolean(fila.fechaHoraEmision)],
            ['ANULADO', 'PENDIENTE', 'Placa equivocada', 'r_caja', true, true]);
        assert.ok(!anulados.some((f) => Number(f.id) === vigente));
        assert.ok(!(await panel('&estado=EMITIDO')).some((f) => Number(f.id) === id));

        for (const ruta of ['previsualizacion', 'certificado/pdf']) {
            const bloqueado = await pedir('GET', `/certificados/borradores/${id}/${ruta}`);
            mal(bloqueado, 'CERTIFICADO_ANULADO_NO_IMPRIMIBLE');
            assert.equal(bloqueado.body.message, `El certificado ${cert.numero_certificado} se encuentra ANULADO y no puede ser impreso.`);
        }
        mal(await pedir('GET', `/certificados/${id}/rectificacion/versiones/1/pdf`), 'CERTIFICADO_ANULADO_NO_IMPRIMIBLE');
        assert.equal(Number((await uno("SELECT count(*) AS n FROM fg_auditoria_acceso WHERE certificado_id = $1 AND evento = 'IMPRESION_BLOQUEADA'", [id])).n), 2);
        // El expediente sigue consultable y el certificado vigente se imprime igual que antes.
        const historico = bien(await pedir('GET', `/certificados/borradores/${id}`));
        assert.deepEqual([historico.estado, historico.numeroCertificado, historico.motivoAnulacion], ['ANULADO', cert.numero_certificado, 'Placa equivocada']);
        bien(await pedir('GET', `/certificados/borradores/${vigente}/previsualizacion`));

        // SUNAT confirma después: se cierra la misma solicitud y no se envía otra baja.
        baja = 'ACEPTADA';
        await require('../services/faregas-solicitudes-operacion.service').reconciliarAnulacionesPendientes({ limite: 10 });
        const cierre = await uno('SELECT estado, resultado_fiscal, resultado_tecnico FROM fg_solicitud_operacion WHERE certificado_id = $1', [id]);
        assert.equal(cierre.estado, 'COMPLETADA', JSON.stringify(cierre));
        const final = await certificado(id);
        assert.deepEqual([final.estado, String(final.fecha_anulacion)], ['ANULADO', String(cert.fecha_anulacion)]);
        assert.equal(enviados.filter((e) => e.operacion === 'generar_anulacion').length, 1);
        baja = 'PENDIENTE';
    });

    await t.test('si la baja es rechazada al enviarla el certificado sigue emitido', async () => {
        baja = 'ERROR';
        const id = await nuevo();
        const r = await anular(id);
        assert.equal(r.resultadoFiscal.estado, 'BAJA_RECHAZADA', JSON.stringify(r));
        assert.notEqual(r.resultadoTecnico.estado, 'ANULADO');
        assert.equal((await certificado(id)).estado, 'EMITIDO');
        baja = 'PENDIENTE';
    });

    await t.test('la reconciliación no anula por su cuenta certificados anteriores con la baja pendiente', async () => {
        const id = await nuevo();
        await anular(id);
        // Así quedaban con la versión anterior.
        await enBase("UPDATE fg_certificado SET estado = 'EMITIDO', fecha_anulacion = NULL, motivo_anulacion = NULL, usuario_anulacion = NULL, solicitud_anulacion_id = NULL WHERE id = $1", [id]);
        await require('../services/faregas-solicitudes-operacion.service').reconciliarAnulacionesPendientes({ limite: 10 });
        assert.equal((await certificado(id)).estado, 'EMITIDO');

        // El diagnóstico del instalador los encuentra en sesión de solo lectura y no los cambia.
        const { diagnosticar } = require('../instalacion/entregas/FAREGAS_CORRECCIONES_INTEGRALES_FINAL/faregas-diagnostico-anulados.cjs');
        const salida = [];
        t.mock.method(console, 'log', (linea) => salida.push(linea));
        const cliente = await admin.connect();
        try {
            await cliente.query('SET default_transaction_read_only = on');
            const filas = await diagnosticar(cliente, 'surco');
            assert.deepEqual(filas.map((f) => [Number(f.id), f.situacion]), [[id, 'BAJA PENDIENTE']]);
        } finally { await cliente.query('RESET default_transaction_read_only'); cliente.release(); console.log.mock.restore(); }
        assert.doesNotMatch(salida.join(' '), /44556677|CLIENTE LABORATORIO/);
        assert.equal((await certificado(id)).estado, 'EMITIDO');
    });

    await t.test('medianoche de Lima: emisión, anulación y filtros usan el día de Lima en todos los reportes', async () => {
        const reporte = async (ruta, desde, hasta = desde) => bien(await pedir('GET', `/dashboard/${ruta}?desde=${desde}&hasta=${hasta}&limite=500`));
        // [instante UTC, día de Lima]: 23:59 del 14, 00:00 del 15 y 23:59 del 15 de julio.
        const casos = [['2026-07-15T04:59:00Z', '2026-07-14'], ['2026-07-15T05:00:00Z', '2026-07-15'], ['2026-07-16T04:59:00Z', '2026-07-15']];
        const ids = [];
        for (const [n, [instante, dia]] of casos.entries()) {
            const id = await nuevo();
            const f = await uno('SELECT id, operacion_id FROM fg_facturacion WHERE certificado_id = $1', [id]);
            await enBase(`UPDATE fg_facturacion SET entorno_facturador = 'PRODUCCION', estado = 'ANULADO', aceptada_sunat = TRUE, fecha_documento = $2,
                fecha_hora_emision = $3::timestamptz, fecha_creacion = $3::timestamptz, fecha_aceptacion = $3::timestamptz WHERE id = $1`, [f.id, dia, instante]);
            await enBase('UPDATE fg_operacion_comercial SET fecha_creacion = $2::timestamptz WHERE id = $1', [f.operacion_id, instante]);
            await enBase(`UPDATE fg_certificado SET estado = 'ANULADO', fecha_emision = $2, fecha_hora_emision = $3::timestamptz, fecha_creacion = $3::timestamptz,
                fecha_anulacion = $3::timestamptz WHERE id = $1`, [id, dia, instante]);
            await enBase(`INSERT INTO fg_documento_anulacion(facturacion_id, motivo, codigo_unico, estado, aceptada_sunat, fecha_creacion, fecha_aceptacion, usuario_creacion)
                VALUES ($1, 'Baja', $3, 'ACEPTADO', TRUE, $2::timestamptz, $2::timestamptz, 'r_caja')`, [f.id, instante, `BAJA-FECHA-${n}`]);
            ids.push(Number(f.id));
        }
        const limaDe = (v) => new Date(v).toLocaleDateString('sv-SE', { timeZone: 'America/Lima' });
        for (const [dia, esperados] of [['2026-07-14', [ids[0]]], ['2026-07-15', [ids[1], ids[2]]], ['2026-07-16', []]]) {
            const { cabeceras } = await reporte('documentos-emitidos-extendido', dia);
            assert.deepEqual(cabeceras.map((c) => Number(c.documento_id ?? c.facturacion_id ?? c.id)).sort((a, b) => a - b), esperados, `extendido ${dia}`);
            for (const c of cabeceras) {
                assert.deepEqual([c.fecha_emision, c.fecha_documento, c.fecha_emision_certificado, limaDe(c.fecha_anulacion_solicitud), limaDe(c.fecha_anulacion_confirmacion),
                    limaDe(c.fecha_anulacion_certificado)], [dia, dia, dia, dia, dia, dia]);
            }
            const financiero = await reporte('exportacion-financiera', dia);
            assert.equal(financiero.comprobantes.length, esperados.length, `financiero ${dia}`);
            for (const c of financiero.comprobantes) {
                assert.deepEqual([c.fecha_documento, c.fecha_emision_certificado, limaDe(c.fecha_creacion), limaDe(c.fecha_anulacion_confirmacion), limaDe(c.fecha_anulacion_certificado)],
                    [dia, dia, dia, dia, dia]);
            }
            assert.equal((await panel(`&fechaDesde=${dia}&fechaHasta=${dia}`)).length, esperados.length, `panel ${dia}`);
        }
        for (const ruta of ['resumen-mensual-facturacion', 'registro-ventas-tributario']) {
            const datos = JSON.stringify(await reporte(ruta, '2026-07-01', '2026-07-28'));
            assert.ok(!/2026-07-1[3-6]T0[05]:00:00\.000Z/.test(datos.replaceAll('2026-07-15T05:00:00.000Z', '')), `${ruta} no envía días como medianoche UTC`);
        }
    });
});

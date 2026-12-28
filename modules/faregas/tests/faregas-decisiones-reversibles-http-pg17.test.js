// Decisiones reversibles del borrador por HTTP: quitar, cambiar y volver a poner el descuento, la cortesía, el crédito y el servicio.
// También comprueba que los reportes sólo toman comprobantes emitidos: un borrador, aunque esté cobrado, no suma en ninguno.
// Sólo se ejecuta con FAREGAS_LAB_PORT y FAREGAS_KARDEX_LAB_DB=inspeccion contra un PostgreSQL 17 local y aislado.
// NubeFact se sustituye en la red: ninguna petición sale del equipo.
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

test('las decisiones del borrador se pueden revertir sin tocar cobros vigentes', { skip: !activo }, async (t) => {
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
    t.mock.method(axios, 'post', async (url, payload) => {
        assert.equal(url, process.env.NUBEFACT_FAREGAS_DEMO_API_URL);
        if (payload.operacion === 'consultar_comprobante') {
            return { status: 400, data: { errors: 'El documento no existe en NUBEFACT', codigo: 24 } };
        }
        enviados.push(payload);
        return { status: 200, data: { aceptada_por_sunat: false, codigo_hash: 'hash', enlace_del_pdf: 'https://www.nubefact.com/cpe/x.pdf',
            enlace: 'https://www.nubefact.com/cpe/x', serie: payload.serie, numero: payload.numero, sunat_description: null } };
    });

    await admin.query(`
        INSERT INTO formapago (key, nombre) VALUES ('credito', 'Crédito') ON CONFLICT DO NOTHING;
        INSERT INTO fg_empresa (key, nombre) VALUES ('FAREGAS', 'Laboratorio') ON CONFLICT DO NOTHING;
        UPDATE fg_empresa SET ruc = '20100070970', activo = TRUE, direccion = 'LIMA' WHERE key = 'FAREGAS';
        INSERT INTO fg_empresa_facturador (empresa_key, credencial_clave) VALUES ('FAREGAS', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_planta (key, nombre, empresa_key) VALUES ('98', 'SURQUILLO', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_serie_comprobante (planta_key, tipo_comprobante, serie, es_predeterminada, proveedor_emision, entorno_emision, empresa_key)
            VALUES ('98', 'BOLETA', 'BBB1', TRUE, 'NUBEFACT', 'DEMO', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario (username, user_type, contrasenha, perfil_id, estado) VALUES ('r_caja', 'LAB', 'x', 'OPERADOR', TRUE) ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario_planta (usuario_username, plantas_key) VALUES ('r_caja', '98') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_planta (perfil_clave, planta_key) VALUES ('OPERADOR', '98') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave) VALUES ('OPERADOR', 'FAREGAS_CONFIRMAR_DEVOLUCION'), ('OPERADOR', 'MENU_INICIO') ON CONFLICT DO NOTHING;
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
    const reservas = async (id) => (await db.query('SELECT estado FROM fg_descuentocomprobante WHERE certificado_id = $1 ORDER BY id', [id])).rows.map((r) => r.estado);
    const usos = async () => Number((await uno("SELECT usos_realizados AS n FROM fg_descuentocliente WHERE codigo = 'CLIENTE-1'")).n);

    await t.test('caso del borrador #53: con el cobro corregido se quita el descuento, se vuelve a poner y se emite', async () => {
        const id = await crear();
        bien(await poner(id, mitad));
        assert.equal(await total(id), 40);
        bien(await cobrar(id, efectivo(40)));
        assert.deepEqual(await reservas(id), ['APLICADO']);
        await corregir(id);
        bien(await quitar(id));
        assert.equal(await total(id), 80);
        bien(await poner(id, mitad));
        assert.equal(await total(id), 40);
        bien(await cobrar(id, efectivo(40)));
        const comprobante = await emitir(id);
        assert.equal(Number(comprobante.total), 40);
        assert.deepEqual(await reservas(id), ['LIBERADO', 'APLICADO']);
    });

    await t.test('un borrador que ya quedó trabado antes de esta corrección también se puede cambiar', async () => {
        const id = await crear();
        bien(await poner(id, mitad));
        bien(await cobrar(id, efectivo(40)));
        await corregir(id);
        // Así lo dejaba la versión anterior: el cobro corregido y el descuento todavía como consumido.
        await admin.query("UPDATE fg_descuentocomprobante SET estado = 'APLICADO', fecha_aplicacion = now() WHERE certificado_id = $1", [id]);
        bien(await quitar(id));
        assert.equal(await total(id), 80);
        bien(await cobrar(id, efectivo(80)));
        assert.equal(Number((await emitir(id)).total), 80);
    });

    await t.test('se cambia directamente un descuento por otro sin quitarlo antes', async () => {
        const id = await crear();
        bien(await poner(id, mitad));
        bien(await poner(id, diez));
        assert.equal(await total(id), 70);
        bien(await poner(id, mitad));
        assert.equal(await total(id), 40);
    });

    await t.test('con un cobro vigente el descuento no cambia y el cobro queda intacto', async () => {
        const id = await crear();
        bien(await poner(id, mitad));
        bien(await cobrar(id, efectivo(40)));
        const antes = await pagos(id);
        mal(await quitar(id), 'DESCUENTO_APLICADO_NO_MODIFICABLE');
        mal(await poner(id, diez), 'DESCUENTO_APLICADO_NO_MODIFICABLE');
        assert.deepEqual(await pagos(id), antes);
        assert.deepEqual(await reservas(id), ['APLICADO']);
    });

    await t.test('un código de un solo uso se recupera al corregir el cobro', async () => {
        const id = await crear();
        bien(await ponerCodigo(id, 'CLIENTE-1'));
        bien(await cobrar(id, efectivo(40)));
        assert.equal(await usos(), 1);
        await corregir(id);
        bien(await quitar(id));
        assert.equal(await usos(), 0);
        bien(await ponerCodigo(id, 'CLIENTE-1'));
        bien(await cobrar(id, efectivo(40)));
        assert.equal(await usos(), 1);
    });

    await t.test('la cortesía guardada se cambia por un descuento y se emite', async () => {
        const id = await crear();
        bien(await poner(id, cortesia));
        bien(await pedir('PUT', `/certificados/borradores/${id}/pagos`, { importeTotal: 0, condicionPago: 'CONTADO', pagos: [], tipoComprobante: 'BOLETA' }));
        assert.deepEqual(await reservas(id), ['APLICADO']);
        bien(await quitar(id));
        assert.equal(await total(id), 80);
        assert.equal(Number((await pagos(id)).orden.saldo_pendiente), 80);
        bien(await poner(id, diez));
        bien(await cobrar(id, efectivo(70)));
        assert.equal(Number((await emitir(id)).total), 70);
    });

    await t.test('el crédito vuelve a contado y admite descuento', async () => {
        const id = await crear();
        bien(await condicion(id, 'CREDITO'));
        mal(await poner(id, mitad), 'CREDITO_NO_ADMITE_DESCUENTOS');
        bien(await condicion(id, 'CONTADO'));
        bien(await poner(id, mitad));
        bien(await cobrar(id, efectivo(40)));
        assert.equal(Number((await emitir(id)).total), 40);
    });

    await t.test('de boleta con descuento cobrado y corregido se pasa a RUC con crédito, y se vuelve a contado', async () => {
        const id = await crear();
        bien(await poner(id, mitad));
        bien(await cobrar(id, efectivo(40)));
        await corregir(id);
        bien(await quitar(id));
        const factura = { tipoComprobante: 'FACTURA', tipoDocumentoCliente: 'RUC', nroDocumento: '20100070970',
            nombreRazonSocial: 'EMPRESA LABORATORIO', direccion: 'LIMA' };
        bien(await condicion(id, 'CREDITO'));
        bien(await pedir('PUT', `/certificados/borradores/${id}/facturacion`, { ...factura, condicionPago: 'CREDITO',
            fechaInicioCredito: '2026-12-28', fechaVencimiento: '2027-01-28', cuotas: [{ numeroCuota: 1, fechaPago: '2027-01-28', importe: 80 }] }));
        const credito = await pagos(id);
        const { condicion_pago } = await uno('SELECT condicion_pago FROM fg_facturacion WHERE certificado_id = $1', [id]);
        assert.deepEqual([condicion_pago, Number(credito.orden.saldo_pendiente)], ['CREDITO', 80]);
        bien(await condicion(id, 'CONTADO'));
        bien(await poner(id, mitad));
        bien(await cobrar(id, efectivo(40)));
        assert.equal(Number((await emitir(id)).total), 40);
    });

    await t.test('el servicio elegido se cambia aunque el cobro se haya registrado y corregido', async () => {
        const id = await crear();
        bien(await servicio(id, 'LAB-B'));
        assert.equal(await total(id), 120);
        bien(await servicio(id, 'LAB-A'));
        bien(await cobrar(id, efectivo(80)));
        await corregir(id);
        bien(await servicio(id, 'LAB-B'));
        assert.equal(await total(id), 120);
        bien(await cobrar(id, efectivo(120)));
        assert.equal(Number((await emitir(id)).total), 120);
    });

    await t.test('el servicio se cambia aunque haya un descuento puesto', async () => {
        const id = await crear();
        bien(await poner(id, mitad));
        bien(await servicio(id, 'LAB-B'));
        assert.equal(await total(id), 120, 'el descuento del servicio anterior se retira');
        bien(await poner(id, mitad));
        assert.equal(await total(id), 60);
        bien(await cobrar(id, efectivo(60)));
        const comprobante = await emitir(id);
        assert.deepEqual([Number(comprobante.total), comprobante.items.map((i) => i.codigo)], [60, ['LAB-B']]);
    });

    await t.test('con crédito guardado también se cambia el servicio y la orden toma el nuevo importe', async () => {
        const id = await crear();
        bien(await condicion(id, 'CREDITO'));
        bien(await servicio(id, 'LAB-B'));
        assert.deepEqual([await total(id), Number((await pagos(id)).orden.saldo_pendiente)], [120, 120]);
        bien(await condicion(id, 'CONTADO'));
        bien(await cobrar(id, efectivo(120)));
        assert.deepEqual((await emitir(id)).items.map((i) => i.codigo), ['LAB-B']);
    });

    await t.test('con un cobro vigente, aunque sea parcial, el servicio no cambia y el cobro queda intacto', async () => {
        const id = await crear();
        bien(await cobrar(id, efectivo(30)));
        const antes = await pagos(id);
        assert.equal((await servicio(id, 'LAB-B')).status, 409);
        assert.deepEqual(await pagos(id), antes);
        // Con un cobro parcial el descuento ya se podía cambiar: el dinero recibido se conserva y baja solo el saldo.
        bien(await poner(id, diez));
        const despues = await pagos(id);
        assert.deepEqual([despues.pagos, Number(despues.orden.saldo_pendiente)], [antes.pagos, 40]);
    });

    await t.test('los reportes sólo toman comprobantes emitidos y restan descuentos, notas de crédito y anulaciones', async () => {
        await admin.query(`INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave)
            VALUES ('OPERADOR', 'MENU_DASHBOARD'), ('OPERADOR', 'DASHBOARD_EXPORTAR') ON CONFLICT DO NOTHING`);
        const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Lima' });
        const reporte = async (ruta) => bien(await pedir('GET', `/dashboard/${ruta}?desde=${hoy}&hasta=${hoy}&limite=500`));
        const reportes = async () => {
            const [resumen, sedes, pagosDetalle, descuentosDetalle, certificadosDetalle, productos, usuarios, ventas, financiero, extendido, excel] = await Promise.all([
                'resumen', 'sedes', 'detalle/pagos', 'detalle/descuentos', 'detalle/certificados', 'detalle/productos', 'detalle/usuarios',
                'ventas-emitidas', 'exportacion-financiera', 'documentos-emitidos-extendido', 'exportacion'].map(reporte));
            const kpis = Object.fromEntries(Object.entries(resumen.kpis).map(([clave, { actual }]) => [clave, actual]));
            delete kpis.certificadosPendientes; // Conteo de borradores: informa lo que falta emitir, no es una venta.
            const { operaciones, lineas, comprobantes, ordenes, pagos: cobros, descuentos, caja } = financiero;
            return {
                kpis, caja, medios: resumen.distribucionPagos, productos, usuarios,
                sedes: sedes.map(({ certificadosPendientes, ...sede }) => sede),
                totales: ventas.totales,
                detalle: [pagosDetalle, descuentosDetalle, certificadosDetalle].map((d) => d.total),
                financiero: [operaciones, lineas, comprobantes, ordenes, cobros, descuentos].map((filas) => filas.length),
                extendido: [extendido.cabeceras.length, extendido.lineas.length],
                excel: ['certificados', 'comprobantes', 'pagos', 'descuentos'].map((hoja) => excel.hojas[hoja].length)
            };
        };
        const facturaDe = (id) => uno('SELECT id, importe_total FROM fg_facturacion WHERE certificado_id = $1', [id]);
        // SUNAT acepta el comprobante: la prueba lo registra directamente porque el envío real está sustituido.
        const enBase = async (sql, args) => {
            const cliente = await admin.connect();
            try {
                await cliente.query('SET session_replication_role = replica');
                await cliente.query(sql, args);
            } finally { await cliente.query('RESET session_replication_role'); cliente.release(); }
        };
        const aceptar = (factura) => enBase(`UPDATE fg_facturacion SET entorno_facturador = 'PRODUCCION', estado = 'ACEPTADO', aceptada_sunat = TRUE,
            fecha_aceptacion = now() AT TIME ZONE 'America/Lima' WHERE id = $1`, [factura]);

        const inicial = await reportes();
        const conDescuento = await crear();
        bien(await poner(conDescuento, mitad));
        bien(await cobrar(conDescuento, efectivo(40)));
        const otro = await crear();
        bien(await cobrar(otro, efectivo(80)));
        const parcial = await crear();
        bien(await cobrar(parcial, efectivo(30)));
        const credito = await crear();
        bien(await condicion(credito, 'CREDITO'));
        assert.deepEqual(await reportes(), inicial, 'ningún borrador, cobrado o no, cambia un reporte');

        await emitir(conDescuento);
        const f1 = await facturaDe(conDescuento);
        await aceptar(f1.id);
        const emitido = await reportes();
        const cambio = (despues, antes, claves) => claves.map((c) => Math.round((despues[c] - antes[c]) * 100) / 100);
        const sumas = ['bruto', 'descuentos', 'ajustes', 'neto', 'cobrado', 'comprobantes'];
        assert.deepEqual(cambio(emitido.totales, inicial.totales, sumas), [80, 40, 0, 40, 40, 1]);
        assert.deepEqual(cambio(emitido.caja, inicial.caja, ['cobrosBrutos', 'ventasNetas']), [40, 40]);
        assert.deepEqual(cambio(emitido.kpis, inicial.kpis, ['totalCobrado', 'ventaNeta', 'montoDescontado']), [40, 40, 40]);
        assert.deepEqual(cambio(emitido.detalle, inicial.detalle, [0, 1, 2]), [1, 1, 1]);
        assert.deepEqual(cambio(emitido.financiero, inicial.financiero, [0, 1, 2, 3, 4, 5]), [1, 1, 1, 1, 1, 1]);
        assert.deepEqual(cambio(emitido.excel, inicial.excel, [0, 1, 2, 3]), [1, 1, 1, 1]);

        await enBase(`INSERT INTO fg_credito(facturacion_id, planta_key, serie, numero, nro_comprobante, motivo_codigo, importe_total, estado, aceptada_sunat,
                fecha_aceptacion, usuario_creacion)
            VALUES ($1, '98', 'BBN1', 1, 'BBN1-00000001', '01', $2, 'ACEPTADO', TRUE, now() AT TIME ZONE 'America/Lima', 'r_caja')`, [f1.id, f1.importe_total]);
        const conNota = await reportes();
        assert.deepEqual(cambio(conNota.totales, emitido.totales, sumas.slice(0, 4)), [0, 0, 40, -40]);
        assert.deepEqual(cambio(conNota.caja, emitido.caja, ['cobrosBrutos', 'ventasNetas']), [0, -40]);
        assert.deepEqual(cambio(conNota.kpis, emitido.kpis, ['ventaNeta']), [-40]);

        await emitir(otro);
        const f2 = await facturaDe(otro);
        await aceptar(f2.id);
        const segundo = await reportes();
        assert.deepEqual(cambio(segundo.totales, conNota.totales, ['neto']), [80]);
        await enBase(`INSERT INTO fg_documento_anulacion(facturacion_id, motivo, codigo_unico, estado, aceptada_sunat, fecha_aceptacion, usuario_creacion)
            VALUES ($1, 'Baja', 'BAJA-LAB-1', 'ACEPTADO', TRUE, now() AT TIME ZONE 'America/Lima', 'r_caja')`, [f2.id]);
        await enBase("UPDATE fg_facturacion SET estado = 'ANULADO' WHERE id = $1", [f2.id]);
        const anulado = await reportes();
        assert.deepEqual(cambio(anulado.totales, segundo.totales, ['ajustes', 'neto']), [80, -80]);
        assert.deepEqual(cambio(anulado.caja, segundo.caja, ['cobrosBrutos', 'ventasNetas']), [0, -80]);
        assert.deepEqual(cambio(anulado.kpis, segundo.kpis, ['ventaNeta']), [-80]);
    });
});

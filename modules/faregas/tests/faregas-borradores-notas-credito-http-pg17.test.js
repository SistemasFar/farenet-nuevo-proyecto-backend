// Anulación de borradores y bloqueo de certificados con nota de crédito total, por HTTP y con el modo DEMO compartido activo, como en AWS.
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

test('borradores anulados y notas de crédito', { skip: !activo }, async (t) => {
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
    const eliminados = new Set(); // documentos que alguien borró a mano en NubeFact
    t.mock.method(axios, 'post', async (url, payload) => {
        assert.equal(url, process.env.NUBEFACT_FAREGAS_DEMO_API_URL);
        if (payload.operacion === 'consultar_comprobante') {
            if (eliminados.has(`${payload.serie}-${Number(payload.numero)}`)) return { status: 400, data: { errors: 'El documento indicado no existe o no fue enviado a NubeFact', codigo: 24 } };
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
            VALUES ('98', 'BOLETA', 'BBB1', TRUE, 'NUBEFACT', 'DEMO', 'FAREGAS'), ('98', 'NOTA_CREDITO_BOLETA', 'BC02', TRUE, 'NUBEFACT', 'DEMO', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario (username, user_type, contrasenha, perfil_id, estado) VALUES ('r_caja', 'LAB', 'x', 'OPERADOR', TRUE) ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario_planta (usuario_username, plantas_key) VALUES ('r_caja', '98') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_planta (perfil_clave, planta_key) VALUES ('OPERADOR', '98') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave) VALUES ('OPERADOR', 'FAREGAS_CONFIRMAR_DEVOLUCION'), ('OPERADOR', 'MENU_INICIO'), ('OPERADOR', 'MENU_DASHBOARD'), ('OPERADOR', 'DASHBOARD_EXPORTAR'),
            ('OPERADOR', 'FAREGAS_SOLICITUD_CREAR'), ('OPERADOR', 'FAREGAS_SOLICITUD_VER'), ('OPERADOR', 'FAREGAS_SOLICITUD_APROBAR'),
            ('OPERADOR', 'FAREGAS_SOLICITUD_AUTOAPROBAR'), ('OPERADOR', 'FAREGAS_SOLICITUD_AUTOEJECUTAR'), ('OPERADOR', 'FAREGAS_CERTIFICADO_ANULAR_EJECUTAR'),
            ('OPERADOR', 'FAREGAS_ANULAR_COMPROBANTE'), ('OPERADOR', 'FAREGAS_NOTA_CREDITO'), ('OPERADOR', 'FAREGAS_NOTA_CREDITO_APROBAR'), ('OPERADOR', 'FAREGAS_NOTA_CREDITO_AUTOAPROBAR') ON CONFLICT DO NOTHING;
        SET session_replication_role = replica;
        INSERT INTO fg_correlativo_certificado_sede(planta_key, rango_inicio, rango_fin, numero_actual, estado) VALUES ('98', 60001, 60200, 60000, 'ACTIVO');
        SET session_replication_role = origin;
    `);
    const fila = async (sql, args) => (await admin.query(sql, args)).rows[0].id;
    const categoria = await fila(`INSERT INTO fg_categoria_servicio(codigo, nombre) VALUES ('LAB', 'LAB') RETURNING id`);
    for (const [codigo, tipo, familia, modalidad] of [['LAB-GNV', 'GNV_ANUAL', 'GNV', 'ANUAL'], ['LAB-GLP', 'GLP_ANUAL', 'GLP', 'ANUAL'], ['LAB-CONF', 'CONFORMIDAD', 'CONFORMIDAD', null]]) {
        const producto = await fila(`INSERT INTO fg_producto_facturacion(codigo_sku, descripcion, tipo_producto, unidad, precio_referencia,
            tipo_afectacion_igv, categoria_id, naturaleza_spot, sujeto_detraccion)
            VALUES ($1::varchar, $1::varchar, 'Producto', 'ZZ', 80, '10', $2, 'SERVICIO', false) RETURNING id`, [codigo, categoria]);
        const servicio = await fila(`INSERT INTO fg_servicio(codigo, nombre, familia, categoria_id, tipo_flujo, tipo_certificado_clave, modalidad)
            VALUES ($1::varchar, $1::varchar, $3, $2, 'CERTIFICACION', $4, $5) RETURNING id`, [codigo, categoria, familia, tipo, modalidad]);
        await admin.query(`INSERT INTO fg_tarifa(planta_key, codigo, familia, nombre, tipo_certificado_clave, modalidad, precio, servicio_id, producto_facturacion_id)
            VALUES ('98', $1::varchar, $4, $1::varchar, $5, $6, 80, $2, $3)`, [codigo, servicio, producto, familia, tipo, modalidad]);
    }
    const descuento = Number(await fila(`INSERT INTO fg_descuento(codigo, nombre, tipo, tipo_calculo, valor, fecha_inicio, fecha_fin, usuario_creacion)
        VALUES ('MITAD', 'MITAD', 'CAMPANA', 'PORCENTAJE', 50, now() - interval '1 day', now() + interval '30 days', 'r_caja') RETURNING id`));
    await admin.query(`INSERT INTO fg_descuentodetalle(descuento_id, servicio_id, tipo_calculo, valor, planta_key, usuario_creacion)
        SELECT $1, id, 'PORCENTAJE', 50, '98', 'r_caja' FROM fg_servicio WHERE codigo LIKE 'LAB-%'`, [descuento]);
    await admin.query(`INSERT INTO fg_descuentocliente(descuento_id, codigo, max_usos, usuario_creacion) VALUES ($1, 'CLIENTE-1', 1, 'r_caja')`, [descuento]);
    await admin.query(`INSERT INTO fg_taller_autorizado(razon_social, sede, direccion, codigo_autorizacion, planta_key, estado)
        VALUES ('TALLER LAB', 'SURCO', 'LIMA', 'LAB', '98', TRUE) ON CONFLICT DO NOTHING`);
    // Otra sede existente a la que este usuario no tiene acceso.
    await admin.query("INSERT INTO fg_planta (key, nombre, empresa_key) VALUES ('13', 'SURQUILLO', 'FAREGAS') ON CONFLICT DO NOTHING");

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
    const pedir = async (metodo, ruta, body, credencial = token) => {
        const r = await fetch(`http://127.0.0.1:${servidor.address().port}/api${ruta}`, {
            method: metodo, headers: { authorization: `Bearer ${credencial}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body)
        });
        const texto = await r.text();
        return { status: r.status, body: texto ? JSON.parse(texto) : null };
    };
    const bien = (r) => { assert.ok(r.status < 300, JSON.stringify(r)); return r.body?.data ?? r.body; };

    const crear = async (tarifaCodigo = 'LAB-GLP') => Number(bien(await pedir('POST', '/certificados/borradores', { tarifaCodigo, placa: 'ABC123', categoria: 'M1' })).id);
    const B = (id, resto = '') => `/certificados/borradores/${id}${resto}`;
    const anular = (id) => pedir('PATCH', B(id, '/anular'));
    const pagos = async (id) => bien(await pedir('GET', B(id, '/pagos')));
    const cobrar = async (id) => {
        const actual = await pagos(id);
        return bien(await pedir('POST', B(id, '/pagos/confirmar'), { importeTotal: Number(actual.importeTotal), condicionPago: 'CONTADO', tipoComprobante: 'BOLETA',
            pagos: [{ tipo: 'efectivo', importe: Number(actual.importeTotal) }], recepcionConfirmada: true, idempotencia: randomUUID(),
            pagosConfirmadosIds: actual.pagos.filter((p) => p.estado === 'CAN').map((p) => p.id) }));
    };
    const corregir = async (id) => {
        for (const p of (await pagos(id)).pagos.filter((x) => x.estado === 'CAN')) {
            bien(await pedir('POST', B(id, `/pagos/${p.id}/revertir`), { motivo: 'Cobro registrado por error', confirmado: true }));
        }
    };
    const datosFactura = { tipoComprobante: 'BOLETA', tipoDocumentoCliente: 'DNI', nroDocumento: '44556677', nombreRazonSocial: 'CLIENTE LABORATORIO', direccion: 'LIMA', condicionPago: 'CONTADO' };
    const facturar = async (id) => bien(await pedir('PUT', B(id, '/facturacion'), datosFactura));
    const emitir = async (id) => {
        await cobrar(id);
        await facturar(id);
        bien(await pedir('POST', B(id, '/facturacion/emitir')));
        bien(await pedir('POST', B(id, '/emitir')));
    };
    const llevarA = async (id, paso) => {
        for (const p of ['DATOS_INICIALES', 'VEHICULO', 'PREVISUALIZACION', 'PAGO', 'FACTURACION', 'VERIFICACION_EMISION']) {
            bien(await pedir('PATCH', B(id, '/paso'), { pasoActual: p }));
            if (p === paso) return;
        }
    };
    const certificado = (id) => uno('SELECT * FROM fg_certificado WHERE id = $1', [id]);
    const enBase = async (sql, args) => {
        const cliente = await admin.connect();
        try { await cliente.query('SET session_replication_role = replica'); return (await cliente.query(sql, args)).rows; }
        finally { await cliente.query('RESET session_replication_role'); cliente.release(); }
    };
    // Todo lo que la anulación no debe mover: números de certificado, series, comprobantes, intentos y kardex consumido.
    const numeracion = async () => JSON.stringify([
        (await admin.query('SELECT id, numero_actual, estado FROM fg_correlativo_certificado_sede ORDER BY id')).rows,
        (await admin.query('SELECT s.* FROM fg_serie_comprobante s ORDER BY id')).rows,
        (await admin.query('SELECT count(*) AS n, count(numero) AS numerados FROM fg_facturacion')).rows,
        (await admin.query('SELECT count(*) AS n FROM fg_facturacion_intento')).rows,
        (await admin.query('SELECT count(numero_certificado) AS n FROM fg_certificado')).rows
    ]);
    const panel = async (filtros = '') => (await pedir('GET', `/certificados/borradores?page=1&limit=100${filtros}`)).body.data;
    const hoy = (await uno("SELECT (now() AT TIME ZONE 'America/Lima')::date::text d")).d;
    const reportes = async () => {
        const partes = [];
        for (const ruta of ['resumen', 'ventas-emitidas', 'exportacion-financiera', 'documentos-emitidos-extendido', 'registro-ventas-tributario']) {
            const datos = bien(await pedir('GET', `/dashboard/${ruta}?desde=${hoy}&hasta=${hoy}&limite=500`));
            // El panel de gestión sí cuenta cuántos certificados quedaron anulados; eso no es una venta.
            if (datos.kpis) for (const k of ['certificadosAnulados', 'certificadosPendientes']) delete datos.kpis[k];
            delete datos.serieCertificados; delete datos.distribucionCertificados;
            partes.push(JSON.stringify(datos).replace(/"(generado|generadoEn|generado_en|actualizado|actualizadoEn|fechaGeneracion|fecha_generacion)":"[^"]*"/g, ''));
        }
        return partes;
    };

    for (const tarifa of ['LAB-GNV', 'LAB-GLP', 'LAB-CONF']) {
        await t.test(`${tarifa}: se anula desde cada paso, sin consumir numeración ni llamar a NubeFact`, async () => {
            for (const paso of ['DATOS_INICIALES', 'VEHICULO', 'PREVISUALIZACION', 'PAGO', 'FACTURACION', 'VERIFICACION_EMISION']) {
                const id = await crear(tarifa);
                await llevarA(id, paso);
                const antes = await numeracion(), llamadas = enviados.length;
                assert.deepEqual([bien(await anular(id)).estado, (await certificado(id)).paso_actual], ['ANULADO', paso]);
                const c = await certificado(id);
                assert.deepEqual([c.estado, c.usuario_anulacion, c.motivo_anulacion, c.numero_certificado, Math.abs(Date.now() - new Date(c.fecha_anulacion)) < 60000],
                    ['ANULADO', 'r_caja', 'Borrador anulado por el usuario', null, true]);
                assert.equal(await numeracion(), antes);
                assert.equal(enviados.length, llamadas);
            }
            const evento = await uno("SELECT count(*)::int n FROM fg_auditoria_acceso WHERE evento = 'CERTIFICADO_ANULADO' AND username = 'r_caja'");
            assert.ok(evento.n >= 6);
        });
    }

    await t.test('un borrador anulado no se puede continuar, editar, cobrar, facturar, emitir ni anular otra vez', async () => {
        for (const [tarifa, ruta] of [['LAB-GNV', 'gnv'], ['LAB-GLP', 'glp'], ['LAB-CONF', 'conformidad']]) {
            const id = await crear(tarifa);
            await cobrar(id);
            await facturar(id);
            await corregir(id);
            const { operacion_id: operacion } = await uno('SELECT operacion_id FROM fg_orden_pago WHERE certificado_id = $1', [id]);
            bien(await anular(id));
            const foto = async () => JSON.stringify([await certificado(id), await uno('SELECT * FROM fg_facturacion WHERE certificado_id = $1', [id]),
                await uno('SELECT * FROM fg_orden_pago WHERE certificado_id = $1', [id]), await uno('SELECT * FROM fg_operacion_comercial WHERE id = $1', [operacion])]);
            const antes = await foto(), numeros = await numeracion(), llamadas = enviados.length;
            const intentos = [
                ['PATCH', B(id), { tarifaCodigo: tarifa }], ['PATCH', B(id, '/paso'), { pasoActual: 'VEHICULO' }], ['PATCH', B(id, '/anular')],
                ['PUT', B(id, '/vehiculo'), { placa: 'XYZ987' }], ['PUT', B(id, '/vehiculo/confirmar'), {}],
                ['POST', B(id, '/titulares'), { tipoDocumento: 'DNI', nroDocumento: '44556677', nombreRazonSocial: 'OTRO' }],
                ['PUT', B(id, `/${ruta}`), {}], ['PUT', B(id, '/snapshot'), { taller: { nombre: 'X' } }], ['PUT', B(id, '/chip'), { numeroChip: '123456789012345' }],
                ['PUT', B(id, '/pagos'), { importeTotal: 80, condicionPago: 'CONTADO', pagos: [], tipoComprobante: 'BOLETA' }],
                ['POST', B(id, '/pagos/confirmar'), { importeTotal: 80, condicionPago: 'CONTADO', tipoComprobante: 'BOLETA', pagos: [{ tipo: 'efectivo', importe: 80 }],
                    recepcionConfirmada: true, idempotencia: randomUUID(), pagosConfirmadosIds: [] }],
                ['PUT', B(id, '/facturacion'), datosFactura], ['POST', B(id, '/facturacion/emitir')], ['POST', B(id, '/emitir')],
                ['PUT', `/descuentos/borradores/${id}/aplicar`, { descuentoId: descuento }],
                ['PUT', `/operaciones/${operacion}/pagos`, { importeTotal: 80, condicionPago: 'CONTADO', pagos: [] }],
                ['PUT', `/operaciones/${operacion}/facturacion`, datosFactura], ['POST', `/operaciones/${operacion}/facturacion/emitir`]
            ];
            for (const [metodo, url, cuerpo] of intentos) {
                const r = await pedir(metodo, url, cuerpo);
                assert.ok(r.status >= 400, `${metodo} ${url} no fue rechazado: ${JSON.stringify(r)}`);
            }
            assert.equal(await foto(), antes);
            assert.equal(await numeracion(), numeros);
            assert.equal(enviados.length, llamadas);
            const repetido = await anular(id);
            assert.deepEqual([repetido.status, repetido.body.codigo, repetido.body.message], [409, 'BORRADOR_YA_ANULADO', 'Este borrador ya está anulado.']);
        }
    });

    await t.test('con un cobro vigente no se anula ni se toca el dinero; al corregirlo sí, y el descuento vuelve a quedar libre', async () => {
        const id = await crear();
        bien(await pedir('PUT', `/descuentos/borradores/${id}/aplicar`, { codigo: 'CLIENTE-1' }));
        await cobrar(id);
        assert.equal((await uno("SELECT usos_realizados u FROM fg_descuentocliente WHERE codigo = 'CLIENTE-1'")).u, 1);
        const r = await anular(id);
        assert.deepEqual([r.status, r.body.codigo], [409, 'BORRADOR_CON_COBROS']);
        assert.match(r.body.message, /S\/ 40\.00/);
        assert.equal((await certificado(id)).estado, 'BORRADOR');
        assert.equal((await pagos(id)).pagos[0].estado, 'CAN');
        await corregir(id);
        bien(await anular(id));
        const orden = await uno('SELECT o.estado, c.estado AS operacion, o.importe_pagado FROM fg_orden_pago o JOIN fg_operacion_comercial c ON c.id = o.operacion_id WHERE o.certificado_id = $1', [id]);
        assert.deepEqual([orden.estado, orden.operacion, Number(orden.importe_pagado)], ['ANULADO', 'ANULADO', 0]);
        assert.equal((await uno("SELECT usos_realizados u FROM fg_descuentocliente WHERE codigo = 'CLIENTE-1'")).u, 0);
        assert.equal((await uno('SELECT estado FROM fg_descuentocomprobante WHERE certificado_id = $1', [id])).estado, 'LIBERADO');
        assert.equal((await uno('SELECT p.estado FROM fg_pago p JOIN fg_orden_pago o ON o.id = p.orden_pago_id WHERE o.certificado_id = $1', [id])).estado, 'REV');
    });

    await t.test('el chip reservado vuelve al inventario y otro certificado puede usarlo; uno vendido impide anular', async () => {
        const fiscal = await fila(`INSERT INTO fg_producto_facturacion(codigo_sku, descripcion, tipo_producto, unidad, precio_referencia, precio_unitario,
            tipo_afectacion_igv, categoria_id, naturaleza_spot, sujeto_detraccion, es_para_venta, activo, codigo_clasificacion_sunat)
            VALUES ('LAB-CHIP', 'CHIP GNV', 'Producto', 'NIU', 30, 25.42, '10', $1, 'BIEN', false, TRUE, TRUE, '43211500') RETURNING id`, [categoria]);
        const inventario = await fila(`INSERT INTO fg_producto_inventariable(codigo, nombre, tipo, producto_facturacion_id, codigo_autogenerable)
            VALUES ('CHIP', 'CHIP LAB', 'CHIP_SERIALIZADO', $1, TRUE) RETURNING id`, [fiscal]);
        const numeroChip = '123456789012345';
        const [{ id: chip }] = await enBase(`INSERT INTO fg_chip(producto_inventariable_id, numero_chip, estado, planta_actual_key, creado_por)
            VALUES ($1, $2, 'DISPONIBLE', '98', 'r_caja') RETURNING id`, [inventario, numeroChip]);
        const conChip = async () => {
            const id = await crear('LAB-GNV');
            await admin.query('UPDATE fg_certificado SET producto_chip_id = $2, producto_facturacion_chip_id = $3, precio_chip = 30 WHERE id = $1', [id, inventario, fiscal]);
            bien(await pedir('PUT', B(id, '/chip'), { numeroChip }));
            return id;
        };
        const estado = async () => (await uno('SELECT estado, reservado_en, operacion_reserva_id FROM fg_chip WHERE id = $1', [chip]));
        const id = await conChip();
        await llevarA(id, 'FACTURACION');
        assert.equal((await estado()).estado, 'RESERVADO');
        bien(await anular(id));
        assert.deepEqual(Object.values(await estado()), ['DISPONIBLE', null, null]);
        const mov = (await admin.query('SELECT tipo_movimiento t, certificado_id c, usuario u FROM fg_chip_movimiento WHERE chip_id = $1 ORDER BY id', [chip])).rows;
        assert.deepEqual(mov.slice(-2).map((m) => [m.t, Number(m.c), m.u]), [['RESERVA', id, 'r_caja'], ['LIBERACION', id, 'r_caja']]);
        const otro = await conChip();
        await enBase("UPDATE fg_chip SET estado = 'VENDIDO' WHERE id = $1", [chip]);
        const r = await anular(otro);
        assert.deepEqual([r.status, r.body.codigo, (await certificado(otro)).estado], [409, 'BORRADOR_CON_CHIP_VENDIDO', 'BORRADOR']);
    });

    await t.test('comprobantes iniciados y certificados emitidos quedan protegidos, y una sede ajena no puede anular', async () => {
        const id = await crear();
        await cobrar(id);
        await facturar(id);
        bien(await pedir('POST', B(id, '/facturacion/emitir')));
        let r = await anular(id);
        assert.deepEqual([r.status, r.body.codigo, (await certificado(id)).estado], [409, 'FACTURACION_YA_INICIADA', 'BORRADOR']);
        bien(await pedir('POST', B(id, '/emitir')));
        r = await anular(id);
        assert.deepEqual([r.status, r.body.codigo, (await certificado(id)).estado], [409, 'CERTIFICADO_NO_EDITABLE', 'EMITIDO']);
        const ajeno = await crear();
        await enBase("UPDATE fg_certificado SET planta_key = '13' WHERE id = $1", [ajeno]);
        assert.equal((await anular(ajeno)).status, 403);
        assert.equal((await certificado(ajeno)).estado, 'BORRADOR');
        // La lista del modo DEMO solo se abrió para esta ruta exacta.
        for (const [m, ruta] of [['POST', '/anular'], ['PATCH', '/anular/'], ['PATCH', '/anular/todo']]) assert.ok((await pedir(m, B(ajeno, ruta))).status >= 404, `${m} ${ruta}`);
    });

    await t.test('los borradores anulados no cambian ningún reporte de ventas y siguen en el panel', async () => {
        const antes = await reportes();
        const id = await crear();
        bien(await pedir('PUT', `/descuentos/borradores/${id}/aplicar`, { descuentoId: descuento }));
        await cobrar(id);
        await facturar(id);
        await corregir(id);
        bien(await anular(id));
        const f = (await panel('&estado=ANULADO')).find((x) => Number(x.id) === id);
        assert.deepEqual([f.estado, f.usuarioAnulacion, f.numeroCertificado, f.nroComprobante], ['ANULADO', 'r_caja', null, null]);
        assert.deepEqual(await reportes(), antes);
    });

    // ---- Notas de crédito ----
    let correlativoNota = 0;
    const nota = async (id, { estado = 'ACEPTADO', aceptada = true, motivo = '01', importe = 80, pdf = 'https://www.nubefact.com/cpe/nc.pdf', entorno } = {}) => {
        const f = await uno('SELECT id FROM fg_facturacion WHERE certificado_id = $1', [id]);
        if (entorno) await enBase("UPDATE fg_facturacion SET entorno_facturador = $2, estado = 'ACEPTADO', aceptada_sunat = TRUE WHERE id = $1", [f.id, entorno]);
        const numero = `BC01-${String(++correlativoNota).padStart(8, '0')}`;
        const [n] = await enBase(`INSERT INTO fg_credito(facturacion_id, planta_key, serie, numero, nro_comprobante, motivo_codigo, importe_total, estado, aceptada_sunat, enlace_pdf, usuario_creacion)
            VALUES ($1, '98', 'BC01', $2, $3, $4, $5, $6, $7, $8, 'r_caja') RETURNING id`, [f.id, correlativoNota, numero, motivo, importe, estado, aceptada, pdf]);
        return { id: Number(n.id), numero };
    };
    const emitido = async () => { const id = await crear(); await emitir(id); return id; };
    const enPanel = async (id) => (await panel()).find((x) => Number(x.id) === id);
    const descargas = t.mock.method(require('../services/faregas-descarga-nubefact.service'), 'descargarPdfNubefact', async () => Buffer.from('%PDF-1.4 nota'));

    await t.test('nota total autorizada: no se ve, imprime ni descarga el certificado, y la nota sigue disponible', async () => {
        const id = await emitido();
        bien(await pedir('GET', B(id, '/previsualizacion')));
        const nc = await nota(id, { entorno: 'PRODUCCION' });
        const { numero_certificado: numero } = await certificado(id);
        const mensaje = `Certificado ${numero} invalidado por nota de crédito ${nc.numero}.`;
        for (const estado of ['EMITIDO', 'ANULADO']) {
            await enBase('UPDATE fg_certificado SET estado = $2 WHERE id = $1', [id, estado]);
            for (const ruta of [B(id, '/previsualizacion'), B(id, '/certificado/pdf'), `/certificados/${id}/rectificacion/versiones/1/pdf`]) {
                const r = await pedir('GET', ruta);
                assert.deepEqual([r.status, r.body.codigo, r.body.message], [409, 'CERTIFICADO_CON_NOTA_CREDITO', mensaje], `${estado} ${ruta}`);
            }
        }
        const fila = await enPanel(id);
        assert.deepEqual([fila.nroNotaCreditoTotal, fila.notaCreditoTotalDemo, fila.tipoNotaCredito, fila.estadoNotaCredito, fila.notaCreditoPdfDisponible],
            [nc.numero, false, 'TOTAL', 'ACEPTADO', true]);
        const detalle = bien(await pedir('GET', B(id)));
        assert.deepEqual(detalle.notaCreditoTotal, { id: nc.id, numero: nc.numero, demo: false });
        assert.ok(!JSON.stringify(detalle).includes('__representacion_html_emitida'));
        const pdf = await fetch(`http://127.0.0.1:${servidor.address().port}/api${B(id, `/facturacion/notas/credito/${nc.id}/pdf`)}`, { headers: { authorization: `Bearer ${token}` } });
        assert.deepEqual([pdf.status, pdf.headers.get('content-type'), (await pdf.text()).slice(0, 5)], [200, 'application/pdf', '%PDF-']);
        assert.equal(descargas.mock.callCount(), 1);
        assert.ok((await uno("SELECT count(*)::int n FROM fg_auditoria_acceso WHERE certificado_id = $1 AND evento = 'IMPRESION_BLOQUEADA'", [id])).n >= 4);
        assert.deepEqual([(await certificado(id)).numero_certificado, (await uno('SELECT count(*)::int n FROM fg_credito WHERE id = $1', [nc.id])).n], [numero, 1]);
    });

    await t.test('pendiente, rechazada, con error, parcial y de corrección no bloquean ni cambian el certificado', async () => {
        for (const [caso, datos, tipo] of [
            ['pendiente', { estado: 'PENDIENTE', aceptada: null }, 'TOTAL'], ['rechazada', { estado: 'RECHAZADO', aceptada: false }, 'TOTAL'],
            ['error', { estado: 'ERROR', aceptada: null }, 'TOTAL'], ['parcial', { motivo: '07', importe: 30 }, 'PARCIAL'],
            ['motivo 01 por menos del total', { importe: 30 }, 'PARCIAL'], ['corrección', { motivo: '03' }, 'CORRECCION']]) {
            const id = await emitido();
            await nota(id, { ...datos, entorno: 'PRODUCCION' });
            bien(await pedir('GET', B(id, '/previsualizacion')));
            const fila = await enPanel(id);
            assert.deepEqual([fila.estado, fila.nroNotaCreditoTotal, fila.tipoNotaCredito, fila.estadoNotaCredito], ['EMITIDO', null, tipo, datos.estado || 'ACEPTADO'], caso);
            assert.equal(bien(await pedir('GET', B(id))).notaCreditoTotal, null, caso);
        }
    });

    await t.test('en DEMO bloquea la nota total ya generada por NubeFact y lo indica; sin archivo sigue pendiente', async () => {
        const id = await emitido();
        const sinArchivo = await nota(id, { estado: 'PENDIENTE', aceptada: null, pdf: null });
        bien(await pedir('GET', B(id, '/previsualizacion')));
        await enBase("UPDATE fg_credito SET enlace_pdf = 'https://www.nubefact.com/cpe/nc.pdf' WHERE id = $1", [sinArchivo.id]);
        const r = await pedir('GET', B(id, '/previsualizacion'));
        assert.deepEqual([r.status, r.body.message], [409, `Certificado ${(await certificado(id)).numero_certificado} invalidado por nota de crédito ${sinArchivo.numero}.`]);
        assert.equal((await certificado(id)).estado, 'EMITIDO');
    });

    // ---- Documentos eliminados a mano en NubeFact ----
    const emitirNota = async (id) => {
        // La nota solo se admite desde el día siguiente a la emisión.
        await enBase("UPDATE fg_facturacion SET fecha_documento = fecha_documento - 2 WHERE certificado_id = $1", [id]);
        const { nro_comprobante: comprobante } = await uno('SELECT nro_comprobante FROM fg_facturacion WHERE certificado_id = $1', [id]);
        const s = bien(await pedir('POST', '/solicitudes-operacion', { certificadoId: id, tipoOperacion: 'EMITIR_NOTA_CREDITO', motivo: 'Anulación de la operación',
            datosPropuestos: { motivoCodigo: '01' }, idempotenciaClave: randomUUID() }));
        const aprobada = bien(await pedir('POST', `/solicitudes-operacion/${s.id}/aprobar`, { version: s.version, justificacion: 'Conforme', confirmarAutoaprobacion: true }));
        const r = await pedir('POST', B(id, '/facturacion/notas'), { tipo: 'CREDITO', motivoCodigo: '01', solicitudId: s.id, version: aprobada.version, idempotencyKey: randomUUID() });
        assert.ok(r.status < 300, `${comprobante}: ${JSON.stringify(r)}`);
        return uno('SELECT nc.* FROM fg_credito nc JOIN fg_facturacion f ON f.id = nc.facturacion_id WHERE f.certificado_id = $1 ORDER BY nc.id DESC LIMIT 1', [id]);
    };
    const operacion = (nota, datos) => enBase(`INSERT INTO fg_documento_electronico_operacion(credito_id, operacion, estado, respuesta, error, numero_intento, solicitud, usuario_creacion)
        SELECT $1, $2, $3, $4, $5, count(*) + 1, '{}', 'r_caja' FROM fg_documento_electronico_operacion WHERE credito_id = $1`, [nota, datos.operacion, datos.estado, datos.respuesta, datos.error || null]);
    const NO_EXISTE = { errors: 'El documento indicado no existe o no fue enviado a NubeFact', codigo: 24 };
    const bloqueado = async (id) => {
        for (const ruta of [B(id, '/previsualizacion'), B(id, '/certificado/pdf')]) assert.deepEqual([(await pedir('GET', ruta)).status], [409], ruta);
    };

    await t.test('nota DEMO nueva eliminada en NubeFact: consultar no la vuelve rechazada, el certificado sigue bloqueado y se avisa', async () => {
        const id = await emitido();
        const nc = await emitirNota(id);
        await bloqueado(id);
        eliminados.add(`${nc.serie}-${Number(nc.numero)}`);
        const consulta = bien(await pedir('POST', B(id, `/facturacion/notas/credito/${nc.id}/consultar`)));
        assert.notEqual(consulta.estado, 'RECHAZADO');
        const despues = await uno('SELECT estado, enlace_pdf, nro_comprobante FROM fg_credito WHERE id = $1', [nc.id]);
        assert.deepEqual(despues, { estado: nc.estado, enlace_pdf: nc.enlace_pdf, nro_comprobante: nc.nro_comprobante });
        await bloqueado(id);
        const f = await enPanel(id);
        assert.deepEqual([f.estadoNotaCredito, f.notaCreditoNoEncontrada, f.nroNotaCreditoTotal, f.notaCreditoTotalDemo], ['PENDIENTE', true, nc.nro_comprobante, true]);
    });

    await t.test('nota histórica que una versión anterior marcó RECHAZADO por "no existe": bloquea sin tocar el registro', async () => {
        const id = await emitido();
        const nc = await nota(id, { estado: 'RECHAZADO', aceptada: false });
        await operacion(nc.id, { operacion: 'EMITIR', estado: 'PROCESANDO', respuesta: { enlace_del_pdf: 'https://www.nubefact.com/cpe/nc.pdf' } });
        bien(await pedir('GET', B(id, '/previsualizacion')).then((r) => (r.status === 409 ? { status: 200, body: {} } : { status: 500, body: r })));
        await operacion(nc.id, { operacion: 'CONSULTAR', estado: 'RECHAZADO', respuesta: NO_EXISTE });
        await bloqueado(id);
        const f = await enPanel(id);
        assert.deepEqual([f.estadoNotaCredito, f.notaCreditoNoEncontrada, f.nroNotaCreditoTotal], ['PENDIENTE', true, nc.numero]);
        assert.deepEqual([(await uno('SELECT estado FROM fg_credito WHERE id = $1', [nc.id])).estado, (await certificado(id)).estado], ['RECHAZADO', 'EMITIDO']);
    });

    await t.test('un rechazo real de la nota no se disfraza ni bloquea, aunque tenga archivo', async () => {
        const id = await emitido();
        const nc = await nota(id, { estado: 'RECHAZADO', aceptada: false });
        await operacion(nc.id, { operacion: 'EMITIR', estado: 'PROCESANDO', respuesta: { enlace_del_pdf: 'https://www.nubefact.com/cpe/nc.pdf' } });
        await operacion(nc.id, { operacion: 'CONSULTAR', estado: 'RECHAZADO', respuesta: { sunat_responsecode: '2335', sunat_description: 'Rechazada por SUNAT' } });
        bien(await pedir('GET', B(id, '/previsualizacion')));
        const f = await enPanel(id);
        assert.deepEqual([f.estadoNotaCredito, f.notaCreditoNoEncontrada, f.nroNotaCreditoTotal], ['RECHAZADO', false, null]);
    });

    await t.test('el diagnóstico de solo lectura distingue la nota perdida del rechazo real', async () => {
        const ruta = require('node:path').join(__dirname, '../services');
        const { diagnosticar } = require('../instalacion/entregas/FAREGAS_CORRECCION_CERTIFICADOS_CONSULTA_PLACAS_FINAL/faregas-diagnostico-nota-credito.cjs');
        const lineas = [];
        const consola = t.mock.method(console, 'log', (l) => lineas.push(l));
        const cliente = await admin.connect();
        try {
            await cliente.query('BEGIN READ ONLY');
            const todos = await diagnosticar(cliente, '', ruta);
            const estados = new Set(todos.map((f) => `${f.nota_guardada}>${f.nota_segun_historial}>${f.nota_no_encontrada}>${f.bloquea_por ? 'BLOQUEA' : 'LIBRE'}`));
            for (const caso of ['RECHAZADO>PENDIENTE>true>BLOQUEA', 'RECHAZADO>RECHAZADO>false>LIBRE', 'PENDIENTE>PENDIENTE>true>BLOQUEA']) assert.ok(estados.has(caso), [...estados].join(' '));
            const perdida = todos.find((f) => f.nota_guardada === 'RECHAZADO' && f.bloquea_por);
            assert.equal((await diagnosticar(cliente, perdida.certificado, ruta)).length, 1);
        } finally { await cliente.query('ROLLBACK'); cliente.release(); consola.mock.restore(); }
        assert.match(lineas.join('\n'), /HISTORIAL CON NUBEFACT[\s\S]*CONSULTAR[\s\S]*no existe/);
    });

    await t.test('comprobante eliminado en NubeFact sin nota: avisa, no lo anula y no bloquea el certificado', async () => {
        const id = await emitido();
        const antes = await uno('SELECT id, serie, numero, estado, enlace_pdf FROM fg_facturacion WHERE certificado_id = $1', [id]);
        eliminados.add(`${antes.serie}-${Number(antes.numero)}`);
        const r = bien(await pedir('POST', B(id, '/facturacion/consultar')));
        assert.equal(r.noEncontradoEnNubefact, true);
        assert.deepEqual(await uno('SELECT id, serie, numero, estado, enlace_pdf FROM fg_facturacion WHERE certificado_id = $1', [id]), antes);
        assert.equal((await enPanel(id)).comprobanteNoEncontrado, true);
        bien(await pedir('GET', B(id, '/previsualizacion')));
    });

    await t.test('si el archivo de la nota ya no existe se informa con un mensaje preciso', async () => {
        const id = await emitido();
        const nc = await nota(id, { entorno: 'PRODUCCION' });
        descargas.mock.mockImplementationOnce(async () => { throw Object.assign(new Error('ARCHIVO_NO_EXISTE_EN_NUBEFACT'), { code: 'ARCHIVO_NO_EXISTE_EN_NUBEFACT', statusCode: 404 }); });
        const r = await pedir('GET', B(id, `/facturacion/notas/credito/${nc.id}/pdf`));
        assert.deepEqual([r.status, r.body.codigo], [404, 'ARCHIVO_NO_EXISTE_EN_NUBEFACT']);
        assert.match(r.body.message, /no existe|ya no/i);
    });

    await t.test('regularización: solo con nota total sin efecto, aprobada, ejecutada por otro usuario de la sede, y queda auditada', async () => {
        await admin.query(`INSERT INTO fg_usuario (username, user_type, contrasenha, perfil_id, estado) VALUES ('r_jefe', 'LAB', 'x', 'OPERADOR', TRUE), ('r_ajeno', 'LAB', 'x', 'OPERADOR', TRUE);
            INSERT INTO fg_usuario_planta (usuario_username, plantas_key) VALUES ('r_jefe', '98'), ('r_ajeno', '13')`);
        const entrar = async (username, planta = '98') => {
            const jti = randomUUID();
            await db.query("INSERT INTO fg_usuario_sesion (usuario_username, session_jti, planta_key, access_expires_utc) VALUES ($1, $2, $3, now() + interval '2 days')", [username, jti, planta]);
            return jwt.sign({ username, perfil_id: 'OPERADOR', planta_key: planta, session_jti: jti, faregas_flow: 'authenticated' }, 'laboratorio', { expiresIn: '1h' });
        };
        const jefe = await entrar('r_jefe'), ajeno = await entrar('r_ajeno', '13');
        const pedido = (id) => ({ certificadoId: id, tipoOperacion: 'ANULAR_CERTIFICADO', motivo: 'La nota fue eliminada en NubeFact', idempotenciaClave: randomUUID() });

        const sano = await emitido();
        const no = await pedir('POST', '/solicitudes-operacion', pedido(sano));
        assert.deepEqual([no.status, no.body.codigo], [409, 'REGULARIZACION_NO_APLICA']);
        const parcial = await emitido();
        await nota(parcial, { estado: 'RECHAZADO', aceptada: false, motivo: '07', importe: 30 });
        assert.equal((await pedir('POST', '/solicitudes-operacion', pedido(parcial))).body.codigo, 'REGULARIZACION_NO_APLICA');

        const id = await emitido();
        const nc = await nota(id, { estado: 'RECHAZADO', aceptada: false, pdf: null });
        const fiscal = JSON.stringify(await uno('SELECT * FROM fg_facturacion WHERE certificado_id = $1', [id])), llamadas = enviados.length;
        assert.equal((await pedir('POST', '/solicitudes-operacion', pedido(id), ajeno)).status, 403);
        const s = bien(await pedir('POST', '/solicitudes-operacion', pedido(id)));
        const ver = async () => (await uno('SELECT version, estado, datos_propuestos FROM fg_solicitud_operacion WHERE id = $1', [s.id]));
        assert.deepEqual([(await ver()).estado, (await ver()).datos_propuestos.notaCredito], ['PENDIENTE_APROBACION', nc.numero]);
        const ejecutar = async (t2) => pedir('POST', `/solicitudes-operacion/${s.id}/ejecutar-invalidacion-certificado`, { version: Number((await ver()).version) }, t2);
        assert.equal((await ejecutar(jefe)).body.codigo, 'SOLICITUD_NO_APROBADA');
        bien(await pedir('POST', `/solicitudes-operacion/${s.id}/aprobar`, { version: Number((await ver()).version), justificacion: 'Verificado en NubeFact' }, jefe));
        assert.equal((await ejecutar(token)).body.codigo, 'SOLICITUD_AUTODECISION_PROHIBIDA');
        assert.equal((await ejecutar(ajeno)).status, 403);
        assert.equal((await certificado(id)).estado, 'EMITIDO');
        assert.equal(bien(await ejecutar(jefe)).estado, 'COMPLETADA');
        assert.equal((await certificado(id)).estado, 'ANULADO');
        await bloqueado(id);
        assert.equal(JSON.stringify(await uno('SELECT * FROM fg_facturacion WHERE certificado_id = $1', [id])), fiscal);
        assert.deepEqual([(await uno('SELECT estado FROM fg_credito WHERE id = $1', [nc.id])).estado, enviados.length], ['RECHAZADO', llamadas]);
        assert.ok((await uno("SELECT count(*)::int n FROM fg_auditoria_acceso WHERE evento = 'CERTIFICADO_ANULADO_TECNICAMENTE' AND username = 'r_jefe'")).n >= 1);
    });
});

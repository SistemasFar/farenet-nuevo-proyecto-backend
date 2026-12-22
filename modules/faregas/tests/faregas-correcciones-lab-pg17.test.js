// Integración sobre el esquema real de FAREGAS en un PostgreSQL 17 aislado.
// Sólo se ejecuta con FAREGAS_LAB_PORT y verifica que la base sea el laboratorio local.
const puerto = process.env.FAREGAS_LAB_PORT;
if (puerto) {
    Object.assign(process.env, {
        NODE_ENV: 'test', DB_HOST: '127.0.0.1', DB_PORT: puerto, DB_NAME: 'lab', DB_USER: 'postgres', DB_PASSWORD: 'lab',
        NUBEFACT_ENABLED: 'true', NUBEFACT_CORRELATIVOS_V2_ENABLED: 'true', NUBEFACT_ENVIRONMENT: 'DEMO', FAREGAS_NUBEFACT_DEMO_COMPARTIDO: 'true'
    });
}
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

const sede = 'LAB';
const operador = { username: 'lab_operador', perfil_id: 'OPERADOR', planta_key: sede };
const supervisor = { username: 'lab_supervisor', perfil_id: 'SUPERVISOR', planta_key: sede };

test('laboratorio PostgreSQL 17 con el esquema y los perfiles reales', { skip: !puerto }, async (t) => {
    const db = require('../../../config/database');
    const nubefactConfig = require('../services/faregas-nubefact-config.service');
    const demo = require('../services/faregas-nubefact-demo.policy');
    const solicitudes = require('../services/faregas-solicitudes-operacion.service');
    const documentos = require('../services/faregas-documentos-electronicos.service');
    const descuentos = require('../services/faregas-descuentos.service');
    const uno = async (sql, args) => (await db.query(sql, args)).rows[0];

    const origen = await uno('SELECT current_database() AS base, inet_server_port() AS puerto, host(inet_server_addr()) AS host');
    assert.deepEqual(origen, { base: 'lab', puerto: Number(puerto), host: '127.0.0.1' });
    assert.equal(demo.modoDemoCompartido(), true);

    await db.query(`
        INSERT INTO moneda (key, nombre) VALUES ('sol', 'Soles') ON CONFLICT DO NOTHING;
        INSERT INTO fg_empresa (key, nombre) VALUES ('LAB_EMP', 'Laboratorio') ON CONFLICT DO NOTHING;
        INSERT INTO fg_planta (key, nombre, empresa_key) VALUES ('LAB', 'Laboratorio', 'LAB_EMP') ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario (username, user_type, contrasenha, perfil_id, estado)
            VALUES ('lab_operador', 'LAB', 'x', 'OPERADOR', TRUE), ('lab_supervisor', 'LAB', 'x', 'SUPERVISOR', TRUE)
            ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario_planta (usuario_username, plantas_key)
            VALUES ('lab_operador', 'LAB'), ('lab_supervisor', 'LAB') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_planta (perfil_clave, planta_key)
            VALUES ('OPERADOR', 'LAB'), ('SUPERVISOR', 'LAB') ON CONFLICT DO NOTHING;
    `);

    const crearVenta = async (tipo = 'BOLETA') => {
        const n = Number((await uno('SELECT GREATEST((SELECT COALESCE(MAX(id), 0) FROM fg_facturacion), (SELECT COALESCE(MAX(id), 0) FROM fg_chip), (SELECT COALESCE(MAX(id), 0) FROM fg_producto_inventariable)) + 1 AS n')).n);
        const op = await uno(`INSERT INTO fg_operacion_comercial (planta_key, usuario_creacion, estado, importe_total)
            VALUES ('LAB', 'lab_operador', 'FACTURADO', 80) RETURNING id`);
        const prod = await uno(`INSERT INTO fg_producto_inventariable (id, codigo, nombre)
            VALUES ($1::int, 'LAB_CHIP_' || $1::int, 'Chip ' || $1::int) RETURNING id`, [n]);
        const chip = await uno(`INSERT INTO fg_chip (id, producto_inventariable_id, numero_chip, planta_actual_key, creado_por, estado)
            VALUES ($1::int, $2, 'LAB' || $1::int, 'LAB', 'lab_operador', 'VENDIDO') RETURNING id`, [n, prod.id]);
        const det = await uno(`INSERT INTO fg_operacion_detalle (operacion_id, tipo_item, cantidad, descripcion_snapshot,
            unidad_snapshot, afectacion_igv_snapshot, valor_unitario, precio_unitario, base_imponible, igv, importe_total, orden,
            codigo_sku_snapshot)
            VALUES ($1, 'PRODUCTO', 1, 'Chip', 'NIU', '10', 67.80, 80, 67.80, 12.20, 80, 1, 'CHIP') RETURNING id`, [op.id]);
        await db.query('INSERT INTO fg_operacion_detalle_chip (operacion_detalle_id, chip_id) VALUES ($1, $2)', [det.id, chip.id]);
        const f = await uno(`INSERT INTO fg_facturacion (id, operacion_id, planta_key, empresa_key, tipo_comprobante,
            tipo_documento_cliente, nro_documento, nombre_razon_social, direccion, base_imponible, igv, importe_total,
            usuario_creacion, estado, aceptada_sunat, entorno_facturador, proveedor, serie, numero, nro_comprobante,
            fecha_documento, codigo_hash, enlace_pdf, moneda_key)
            VALUES ($1::int, $2, 'LAB', 'LAB_EMP', $3::varchar, CASE WHEN $3::varchar = 'FACTURA' THEN 'RUC' ELSE 'DNI' END, '20123456789', 'Cliente', 'Lima', 67.80, 12.20, 80,
            'lab_operador', 'PENDIENTE_SUNAT', FALSE, 'DEMO', 'NUBEFACT', 'FF01', $1::int, 'FF01-' || $1::int,
            (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date, 'hash', 'https://demo/pdf', 'sol') RETURNING id`, [n, op.id, tipo]);
        return { operacionId: Number(op.id), facturacionId: Number(f.id), chipId: Number(chip.id) };
    };

    let envios = 0;
    let respuesta = { status: 'PENDING_SUNAT', data: { sunat_ticket_numero: 'T1' } };
    const proveedor = {
        async generarAnulacion() {
            envios++;
            await new Promise(resolve => setTimeout(resolve, 80));
            return respuesta;
        },
        async consultarAnulacion() { return respuesta; }
    };
    t.mock.method(nubefactConfig, 'resolverParaPlanta', async () => ({ credentials: {} }));
    // Las guardas de series del DEMO compartido tienen sus propias pruebas; aquí se aísla el flujo.
    process.env.FAREGAS_NUBEFACT_DEMO_COMPARTIDO = 'false';
    const servicio = solicitudes._private.crearServicio(db, {
        documentosService: documentos, dependencies: { nubefactService: proveedor }
    });
    const solicitar = (venta) => servicio.crearAnulacionVenta(venta.operacionId,
        { motivo: 'Error de venta', idempotenciaClave: randomUUID() }, operador);

    await t.test('dos solicitudes simultáneas dejan una sola activa', async () => {
        const venta = await crearVenta();
        const r = await Promise.allSettled([solicitar(venta), solicitar(venta)]);
        assert.equal(r.filter(x => x.status === 'fulfilled').length, 1);
        assert.equal(r.find(x => x.status === 'rejected').reason.code, 'SOLICITUD_INCOMPATIBLE_ACTIVA');
    });

    await t.test('dos ejecuciones simultáneas del Supervisor envían una sola baja', async () => {
        const venta = await crearVenta();
        const { solicitud } = await solicitar(venta);
        await assert.rejects(servicio.aprobar(solicitud.id, { version: 1 }, operador), /SOLICITUD_PERMISO_DENEGADO/);
        await servicio.aprobar(solicitud.id, { version: 1 }, supervisor);
        await assert.rejects(servicio.ejecutarAnulacionVenta(solicitud.id, { version: 2 }, operador));
        assert.equal(envios, 0);
        const r = await Promise.allSettled([
            servicio.ejecutarAnulacionVenta(solicitud.id, { version: 2 }, supervisor),
            servicio.ejecutarAnulacionVenta(solicitud.id, { version: 2 }, supervisor)
        ]);
        assert.ok(r.some(x => x.status === 'fulfilled'), r.map(x => x.reason?.stack).join('\n'));
        assert.equal(envios, 1);
        const baja = (await db.query('SELECT id, estado FROM fg_documento_anulacion WHERE facturacion_id = $1', [venta.facturacionId])).rows;
        assert.equal(baja.length, 1);
        assert.equal(baja[0].estado, 'PENDIENTE');

        respuesta = { status: 'ACCEPTED', data: { aceptada_por_sunat: true } };
        const consultar = () => documentos.consultarAnulacionOperacion(venta.operacionId, Number(baja[0].id), operador, { nubefactService: proveedor });
        await Promise.all([consultar(), consultar()]);
        assert.equal((await uno('SELECT estado FROM fg_solicitud_operacion WHERE id = $1', [solicitud.id])).estado, 'COMPLETADA');
        assert.equal((await uno('SELECT estado FROM fg_facturacion WHERE id = $1', [venta.facturacionId])).estado, 'ANULADO');
        assert.equal((await uno('SELECT estado FROM fg_chip WHERE id = $1', [venta.chipId])).estado, 'DISPONIBLE');
        const eventos = (await db.query('SELECT tipo_evento FROM fg_solicitud_operacion_evento WHERE solicitud_id = $1 ORDER BY id', [solicitud.id])).rows;
        assert.deepEqual(eventos.map(e => e.tipo_evento),
            ['SOLICITUD_CREADA', 'SOLICITUD_APROBADA', 'EJECUCION_INICIADA', 'ANULACION_VENTA_PROCESADA']);
        assert.equal(envios, 1);
    });

    await t.test('una factura sin CDR no se envía y conserva la solicitud aprobada', async () => {
        const venta = await crearVenta('FACTURA');
        const { solicitud } = await solicitar(venta);
        await servicio.aprobar(solicitud.id, { version: 1 }, supervisor);
        const antes = envios;
        await assert.rejects(servicio.ejecutarAnulacionVenta(solicitud.id, { version: 2 }, supervisor), /DOCUMENTO_NO_ANULABLE/);
        assert.equal(envios, antes);
        assert.equal((await uno('SELECT estado FROM fg_solicitud_operacion WHERE id = $1', [solicitud.id])).estado, 'APROBADA');
    });

    await t.test('el Supervisor rechaza y no se envía ninguna baja', async () => {
        const venta = await crearVenta();
        const { solicitud } = await solicitar(venta);
        const antes = envios;
        await servicio.rechazar(solicitud.id, { version: 1, justificacion: 'No corresponde' }, supervisor);
        await assert.rejects(servicio.ejecutarAnulacionVenta(solicitud.id, { version: 2 }, supervisor), /SOLICITUD_NO_APROBADA/);
        assert.equal(envios, antes);
    });

    await t.test('el tachito elimina cualquier descuento y conserva el historial del usado', async () => {
        process.env.FAREGAS_NUBEFACT_DEMO_COMPARTIDO = 'true';
        assert.equal(demo.modoDemoCompartido(), true);
        const crear = async (codigo, usos, activo = true) => {
            const d = await uno(`INSERT INTO fg_descuento (codigo, nombre, tipo, fecha_inicio, fecha_fin, usuario_creacion, valor, activo)
                VALUES ($1, $1, 'CAMPANA', now(), now() + interval '1 day', 'lab_supervisor', 10, $2) RETURNING id`, [codigo, activo]);
            await db.query(`INSERT INTO fg_descuentocliente (descuento_id, codigo, usuario_creacion, max_usos, usos_realizados)
                VALUES ($1, $2, 'lab_supervisor', 5, $3)`, [d.id, codigo + '_C', usos]);
            return Number(d.id);
        };
        // El id 17 está reservado al convenio histórico y nunca se lista.
        await db.query("SELECT setval(pg_get_serial_sequence('fg_descuento', 'id'), GREATEST((SELECT COALESCE(MAX(id), 0) FROM fg_descuento), 100))");
        const marca = Date.now();
        const libre = await crear('LAB_L' + marca, 0);
        const usado = await crear('LAB_U' + marca, 1);
        const usadoInactivo = await crear('LAB_I' + marca, 1, false);
        const listados = async (estado) => (await descuentos.listarDescuentos({ estado })).map(d => Number(d.id));
        for (const id of [libre, usado, usadoInactivo]) assert.ok((await listados()).includes(id));
        assert.equal((await descuentos.obtenerImpactoDescuento(libre)).eliminable, true);
        const eliminado = await descuentos.eliminarDescuento(libre, supervisor);
        assert.equal(eliminado.descuentoEliminado, 1);
        assert.equal(eliminado.codigosEliminados, 1);
        assert.equal(await uno('SELECT 1 FROM fg_descuento WHERE id = $1', [libre]), undefined);
        assert.equal((await descuentos.eliminarDescuento(usado, supervisor)).archivado, true);
        assert.equal((await uno('SELECT activo FROM fg_descuento WHERE id = $1', [usado])).activo, false);
        assert.equal((await uno('SELECT count(*)::int AS n FROM fg_descuentocliente WHERE descuento_id = $1', [usado])).n, 1);
        await descuentos.eliminarDescuento(usadoInactivo, supervisor);
        for (const estado of [undefined, 'ACTIVOS', 'INACTIVOS', 'VENCIDOS']) {
            const ids = await listados(estado);
            assert.ok(![libre, usado, usadoInactivo].some(id => ids.includes(id)));
        }
        // No puede reaparecer ni reactivarse.
        await assert.rejects(descuentos.cambiarEstadoDescuento(usado, true, supervisor), /DESCUENTO_NOT_FOUND/);
        await assert.rejects(descuentos.obtenerDetalleAdministracion(usado), /DESCUENTO_NOT_FOUND/);
        await assert.rejects(descuentos.eliminarDescuento(usado, supervisor), /DESCUENTO_NOT_FOUND/);
        assert.equal((await uno('SELECT nombre FROM fg_descuento WHERE id = $1', [usado])).nombre, 'LAB_U' + marca);
    });

    await t.test('una nota aprobada y en cola sólo se emite con el envío automático encendido', async () => {
        process.env.FAREGAS_NUBEFACT_DEMO_COMPARTIDO = 'false';
        const { crearWorker } = require('../services/faregas-notas-credito-worker.service')._private;
        // Mismo estado que DG-39-000512: factura DEMO PENDIENTE_SUNAT de un día anterior, sin respuesta de SUNAT.
        const venta = await crearVenta('FACTURA');
        const id = venta.facturacionId;
        await db.query(`INSERT INTO fg_tipo_certificado (clave, nombre, codigo) VALUES ('LAB_T', 'Laboratorio', 'LB') ON CONFLICT DO NOTHING`);
        await db.query(`INSERT INTO fg_certificado (id, tipo_certificado_clave, planta_key, usuario_creacion, estado)
            VALUES ($1, 'LAB_T', 'LAB', 'lab_operador', 'EMITIDO')`, [id]);
        await db.query(`UPDATE fg_facturacion SET certificado_id = $1, operacion_id = NULL, aceptada_sunat = NULL,
            enlace_xml = 'https://demo/xml', ruc_emisor = '20123456789',
            fecha_documento = (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date - 4 WHERE id = $1`, [id]);
        await db.query(`INSERT INTO fg_facturacion_intento (facturacion_id, numero_intento, estado, solicitud)
            VALUES ($1, 1, 'PENDIENTE_SUNAT', $2)`, [id, JSON.stringify({
            operacion: 'generar_comprobante', tipo_de_comprobante: 1, serie: 'FF01', numero: id, sunat_transaction: 1,
            cliente_tipo_de_documento: 6, cliente_numero_de_documento: '20123456789', cliente_denominacion: 'Cliente',
            cliente_direccion: 'Lima', moneda: 1, porcentaje_de_igv: 18, total_gravada: 67.8, total_igv: 12.2, total: 80,
            items: [{ unidad_de_medida: 'ZZ', codigo: 'S1', descripcion: 'Servicio', cantidad: 1, valor_unitario: 67.8,
                precio_unitario: 80, subtotal: 67.8, tipo_de_igv: 1, igv: 12.2, total: 80 }]
        })]);
        await db.query(`INSERT INTO fg_serie_comprobante (planta_key, tipo_comprobante, serie, es_predeterminada,
            proveedor_emision, entorno_emision, empresa_key)
            VALUES ('LAB', 'NOTA_CREDITO_FACTURA', 'FFF1', TRUE, 'NUBEFACT', 'DEMO', 'LAB_EMP') ON CONFLICT DO NOTHING`);
        const solicitud = await uno(`INSERT INTO fg_solicitud_operacion (tipo_operacion, certificado_id, facturacion_id,
            empresa_key, planta_key, usuario_solicitante, usuario_decision, fecha_decision, motivo, estado, idempotencia_clave, datos_propuestos)
            VALUES ('EMITIR_NOTA_CREDITO', $1, $1, 'LAB_EMP', 'LAB', 'lab_operador', 'lab_supervisor', now(), 'Anulación de la operación',
            'APROBADA', $2, '{"motivoCodigo":"01"}') RETURNING *`, [id, randomUUID()]);
        const trabajo = await crearWorker({ database: db }).encolarAprobacion(db, solicitud, 'lab_supervisor');

        nubefactConfig.resolverParaPlanta.mock.mockImplementation(async () => ({
            credentials: {}, environment: 'DEMO', empresaKey: 'LAB_EMP', empresaPropietariaKey: 'LAB_EMP',
            plantaKey: 'LAB', rucEmisor: '20123456789', credencialClave: 'LAB_EMP'
        }));
        const enviados = [];
        const dependencies = { nubefactService: { async emitirComprobante(payload) {
            enviados.push(payload);
            return { status: 'PENDING_SUNAT', httpStatus: 200, data: { aceptada_por_sunat: false, codigo_hash: 'h',
                enlace_del_pdf: 'https://demo/nota.pdf', enlace_del_xml: 'https://demo/nota.xml' } };
        } } };
        const procesar = (encendido) => crearWorker({ database: db, documentos, config: {
            nubefact: { enabled: true, environment: 'DEMO', notasAutoEmissionEnabled: encendido, maxAttempts: 5 }
        } }).procesarPendientes({ soloDemo: true, dependencies });

        assert.deepEqual(await procesar(false), { habilitado: false, reclamados: 0, resultados: [] });
        assert.equal((await uno('SELECT estado FROM fg_nota_credito_trabajo WHERE id = $1', [trabajo.id])).estado, 'EN_COLA');
        assert.equal(enviados.length, 0);

        const r = await procesar(true);
        assert.equal(r.resultados[0]?.estado, 'PENDIENTE_SUNAT', JSON.stringify(r));
        assert.equal(enviados.length, 1);
        assert.equal(enviados[0].tipo_de_comprobante, 3);
        const nota = await uno('SELECT * FROM fg_credito WHERE facturacion_id = $1', [id]);
        assert.equal(nota.enlace_pdf, 'https://demo/nota.pdf');
        assert.equal((await uno('SELECT estado FROM fg_facturacion WHERE id = $1', [id])).estado, 'PENDIENTE_SUNAT');
        await procesar(true);
        assert.equal(enviados.length, 1);
    });

    await db.end();
});

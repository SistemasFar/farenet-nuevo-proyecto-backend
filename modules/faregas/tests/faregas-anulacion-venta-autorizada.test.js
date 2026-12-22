const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { _private: { crearServicio } } = require('../services/faregas-solicitudes-operacion.service');
const sedes = require('../services/faregas-acceso-sedes.service');
const notificaciones = require('../services/faregas-notificaciones.service');
const documentos = require('../services/faregas-documentos-electronicos.service');

test('la baja de inventario se solicita, aprueba y ejecuta una vez con permisos separados', async (t) => {
    t.mock.method(sedes, 'obtenerPlantasAutorizadas', async () => [{ key: '98' }]);
    t.mock.method(sedes, 'obtenerAccesoPlanta', async (_db, acceso) => acceso.plantaKey === '98');
    t.mock.method(notificaciones, 'crearParaSolicitud', async () => null);
    t.mock.method(notificaciones, 'crearParaSolicitante', async () => null);
    const operador = { username: 'operador', planta_key: '98' };
    const supervisor = { username: 'supervisor', planta_key: '98' };
    const permisos = {
        operador: ['MENU_CHIPS_VENTAS', 'FAREGAS_SOLICITUD_CREAR', 'FAREGAS_SOLICITUD_VER'],
        supervisor: ['FAREGAS_SOLICITUD_VER', 'FAREGAS_SOLICITUD_APROBAR',
            'FAREGAS_SOLICITUD_RECHAZAR', 'FAREGAS_ANULAR_COMPROBANTE']
    };
    const formato = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' });
    const fiscal = {
        id: 900, facturacion_id: 900, estado: 'ACEPTADO', facturacion_estado: 'ACEPTADO', nro_comprobante: 'FF01-00000001',
        fecha_documento: formato.format(new Date()), planta_key: '98', empresa_key: 'FAREGAS',
        importe_total: '80.00', aceptada_sunat: true, certificado_id: null, tipo_comprobante: 'FACTURA'
    };
    let solicitud;
    let llamadasProveedor = 0;
    const eventos = [];
    const rows = (...filas) => ({ rows: filas, rowCount: filas.length });
    const db = {
        async connect() { return this; },
        release() {},
        async query(sql, args = []) {
            if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql)) return rows();
            if (sql.includes('SELECT username, perfil_id, estado')) return rows({ username: args[0], perfil_id: args[0], estado: true });
            if (sql.includes('SELECT pp.permiso_clave')) return rows(...permisos[args[0]].map(permiso_clave => ({ permiso_clave })));
            if (sql.includes('o.id = $1 AND f.certificado_id IS NULL')) return rows(fiscal);
            if (sql.includes('FROM fg_documento_anulacion') || sql.includes('FROM fg_credito')) return rows();
            if (sql.includes('idempotencia_clave = $2')) return solicitud?.idempotencia_clave === args[1] ? rows(solicitud) : rows();
            if (sql.includes('ORDER BY id DESC') && sql.includes('FROM fg_solicitud_operacion')) return solicitud ? rows(solicitud) : rows();
            if (sql.includes('INSERT INTO fg_solicitud_operacion (')) {
                assert.equal(args[1], null);
                assert.equal(args[2], fiscal.id);
                solicitud = {
                    id: 17, tipo_operacion: args[0], certificado_id: args[1], facturacion_id: args[2], empresa_key: args[3],
                    planta_key: args[4], usuario_solicitante: args[5], motivo: args[6], datos_propuestos: JSON.parse(args[10]),
                    idempotencia_clave: args[12], estado: 'PENDIENTE_APROBACION', version: 1
                };
                return rows(solicitud);
            }
            if (sql.includes('INSERT INTO fg_solicitud_operacion_evento')) {
                eventos.push(args[1]);
                return rows();
            }
            if (sql.includes('FROM fg_solicitud_operacion s') && sql.includes('WHERE s.id = $1')) return rows(solicitud);
            if (sql.includes('SET estado = $1, usuario_decision')) {
                solicitud = { ...solicitud, estado: args[0], usuario_decision: args[1], version: solicitud.version + 1 };
                return rows(solicitud);
            }
            if (sql.includes("SET estado = 'EN_EJECUCION'")) {
                solicitud = { ...solicitud, estado: 'EN_EJECUCION', resultado_fiscal: JSON.parse(args[1]), version: solicitud.version + 1 };
                return rows(solicitud);
            }
            throw new Error('Consulta imprevista: ' + sql);
        }
    };
    const servicio = crearServicio(db, {
        documentosService: {
            async generarAnulacionOperacion(operacionId, data, _user, dep) {
                assert.equal(operacionId, 55);
                assert.equal(data.motivo, 'Error de venta');
                const aprobacion = await dep.autorizarSolicitudInventario(db, fiscal);
                await aprobacion.registrarReserva(77);
                llamadasProveedor++;
                return { estado: 'PENDIENTE' };
            }
        }
    });
    const entrada = { motivo: 'Error de venta', idempotenciaClave: randomUUID() };
    const creada = await servicio.crearAnulacionVenta(55, entrada, operador);
    assert.equal(creada.solicitud.tipoOperacion, 'ANULAR_COMPROBANTE');
    assert.equal(creada.solicitud.certificadoId, null);
    assert.equal((await servicio.crearAnulacionVenta(55, entrada, operador)).creada, false);
    await assert.rejects(servicio.ejecutarAnulacionVenta(17, { version: 1 }, supervisor), /SOLICITUD_NO_APROBADA/);
    await assert.rejects(servicio.aprobar(17, { version: 1 }, operador), /SOLICITUD_PERMISO_DENEGADO/);
    await servicio.aprobar(17, { version: 1 }, supervisor);
    await assert.rejects(servicio.ejecutarAnulacionVenta(17, { version: 1 }, supervisor), /SOLICITUD_VERSION_DESACTUALIZADA/);
    assert.equal((await servicio.ejecutarAnulacionVenta(17, { version: 2 }, supervisor)).estado, 'EN_EJECUCION');
    assert.equal((await servicio.ejecutarAnulacionVenta(17, { version: 2 }, supervisor)).estado, 'EN_EJECUCION');
    assert.equal(llamadasProveedor, 1);
    assert.deepEqual(eventos, ['SOLICITUD_CREADA', 'SOLICITUD_APROBADA', 'EJECUCION_INICIADA']);
});

test('el servicio de baja de inventario rechaza invocaciones directas sin solicitud autorizada', async () => {
    await assert.rejects(documentos.generarAnulacionOperacion(55, { motivo: 'Prueba' }, { username: 'supervisor' }),
        /SOLICITUD_FISCAL_REQUERIDA/);
});


test('PostgreSQL 17 aislado conserva el pago y el chip durante el cierre fiscal de inventario', {
    skip: !process.env.FAREGAS_CAJA_PG17_BIN
}, async (t) => {
    const fs = require('node:fs');
    const path = require('node:path');
    const os = require('node:os');
    const { execFileSync } = require('node:child_process');
    const { Pool } = require('pg');
    const db = require('../../../config/database');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fg-baja-venta-lab-'));
    const data = path.join(root, 'data');
    const puerto = 65487;
    const bin = process.env.FAREGAS_CAJA_PG17_BIN;
    const pg = (exe, ...args) => execFileSync(path.join(bin, exe + '.exe'), args, {
        stdio: exe === 'pg_ctl' ? 'ignore' : 'pipe', timeout: 45000
    });
    pg('initdb', '-D', data, '-U', 'postgres', '-E', 'UTF8', '--no-locale', '-A', 'trust');
    pg('pg_ctl', '-D', data, '-l', path.join(root, 'pg.log'), '-o', '-h 127.0.0.1 -p ' + puerto, '-w', 'start');
    const pool = new Pool({ host: '127.0.0.1', port: puerto, user: 'postgres', database: 'postgres', connectionTimeoutMillis: 3000 });
    try {
        t.mock.method(db, 'connect', () => pool.connect());
        await pool.query(
            "CREATE TABLE fg_documento_anulacion (id int PRIMARY KEY, estado text, ticket_sunat text, aceptada_sunat bool," +
            "sunat_description text,sunat_responsecode text,sunat_soap_error text,enlace_pdf text,enlace_xml text,enlace_cdr text," +
            "respuesta_proveedor jsonb,fecha_aceptacion timestamptz,usuario_modificacion text,fecha_modificacion timestamptz);" +
            "CREATE TABLE fg_documento_electronico_operacion (id int PRIMARY KEY, estado text,respuesta jsonb,http_status int,error text,fecha_finalizacion timestamptz);" +
            "CREATE TABLE fg_facturacion (id int PRIMARY KEY,estado text,usuario_modificacion text,fecha_modificacion timestamptz);" +
            "CREATE TABLE fg_solicitud_operacion (id int PRIMARY KEY,certificado_id int,facturacion_id int,tipo_operacion text,datos_propuestos jsonb," +
            "resultado_fiscal jsonb,estado text,version int,fecha_modificacion timestamptz);" +
            "CREATE TABLE fg_solicitud_operacion_evento (solicitud_id int,tipo_evento text,estado_anterior text,estado_posterior text,usuario_responsable text,metadatos jsonb);" +
            "CREATE TABLE fg_pago (id int,importe numeric); CREATE TABLE fg_chip (id int,estado text);" +
            "INSERT INTO fg_documento_anulacion (id,estado) VALUES (77,'PENDIENTE');" +
            "INSERT INTO fg_documento_electronico_operacion (id,estado) VALUES (90,'PENDIENTE');" +
            "INSERT INTO fg_facturacion (id,estado) VALUES(900,'ACEPTADO');" +
            "INSERT INTO fg_pago VALUES (1,80); INSERT INTO fg_chip VALUES(1,'VENDIDO');" +
            "INSERT INTO fg_solicitud_operacion VALUES(17,NULL,900,'ANULAR_COMPROBANTE','{\"origen\":\"VENTA_INVENTARIO\"}'," +
            "'{\"anulacionId\":77}','EN_EJECUCION',3,NULL);"
        );
        const reserva = {
            facturacion: { id: 900, certificado_id: null }, objetivo: { tipo: 'FACTURACION', tabla: 'fg_facturacion', row: { id: 900 } },
            anulacion: { id: 77 }, operacionId: 90
        };
        const completar = documentos._private.completarAnulacion;
        await completar(reserva, { status: 'ERROR', reason: 'TIMEOUT' }, { username: 'supervisor' });
        assert.equal((await pool.query('SELECT estado FROM fg_solicitud_operacion')).rows[0].estado, 'EN_EJECUCION');
        assert.equal((await pool.query('SELECT estado FROM fg_facturacion')).rows[0].estado, 'ACEPTADO');
        await completar(reserva, { status: 'ACCEPTED', data: { aceptada_por_sunat: true } }, { username: 'supervisor' });
        await completar(reserva, { status: 'ERROR', reason: 'TIMEOUT' }, { username: 'supervisor' });
        assert.equal((await pool.query('SELECT estado FROM fg_facturacion')).rows[0].estado, 'ANULADO');
        assert.equal((await pool.query('SELECT estado FROM fg_solicitud_operacion')).rows[0].estado, 'COMPLETADA');
        assert.equal((await pool.query('SELECT * FROM fg_solicitud_operacion_evento')).rowCount, 1);
        assert.equal((await pool.query('SELECT importe FROM fg_pago')).rows[0].importe, '80');
        assert.equal((await pool.query('SELECT estado FROM fg_chip')).rows[0].estado, 'VENDIDO');
    } finally {
        await pool.end();
        pg('pg_ctl', '-D', data, '-m', 'fast', '-w', 'stop');
    }
});

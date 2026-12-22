const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../../../config/database');
const auth = require('../services/faregas-auth.service');
const tarifas = require('../services/faregas-tarifas.service');
const certificados = require('../services/faregas-certificados.service');
const pagos = require('../services/faregas-pagos.service');
const bancaria = require('../services/faregas-cuenta-bancaria.service');
const venta = require('../services/faregas-venta-directa-canonica.service');

test('la tarifa combinada actualiza el producto del escáner y protege cobros confirmados', async (t) => {
    const queries = [];
    let pagado = false;
    const cert = { planta_key: '98', estado: 'BORRADOR', tarifa_codigo: 'GLP', producto_chip_id: null };
    t.mock.method(db, 'connect', async () => ({
        query: async (sql, values) => {
            queries.push({ sql, values });
            if (sql.includes('SELECT estado, planta_key, tipo_certificado_clave')) return { rowCount: 1, rows: [cert] };
            if (sql.includes('LEFT JOIN fg_pago')) return { rowCount: pagado ? 1 : 0 };
            if (sql.includes('SELECT activo FROM fg_tipo_certificado')) return { rowCount: 1, rows: [{ activo: true }] };
            return { rowCount: 0, rows: [] };
        },
        release() {}
    }));
    t.mock.method(auth, 'validarAccesoPlanta', async () => true);
    t.mock.method(tarifas, 'obtenerTarifaOperativaPorCodigo', async (sede, codigo) => {
        assert.equal(sede, '98');
        assert.equal(codigo, 'GLP_CHIP');
        return {
            tipo_flujo: 'CERTIFICACION', requiere_certificado: true, tipo_certificado_clave: 'GLP_ANUAL',
            producto_facturacion_id: 10, precio: 80, requiere_chip: true, producto_chip_id: 12,
            chip_producto_facturacion_id: 15, chip_precio: 20, chip_producto_unidad: 'NIU',
            chip_producto_afectacion_igv: '10', chip_producto_sku: 'CHIP', chip_producto_descripcion: 'Chip'
        };
    });
    const usuario = { username: 'prueba', perfil_id: 2, planta_key: '13' };
    await certificados.actualizarBorrador(8, { tarifaCodigo: 'GLP_CHIP' }, usuario);
    const cambio = queries.find(({ sql }) => sql.startsWith('UPDATE fg_certificado SET'));
    assert.match(cambio.sql, /producto_chip_id = \$3/);
    assert.deepEqual(cambio.values.slice(0, 6), [10, 80, 12, 15, 20, 100]);
    pagado = true;
    queries.length = 0;
    await assert.rejects(certificados.actualizarBorrador(8, { tarifaCodigo: 'GLP_CHIP' }, usuario), /DATOS_PREVIOS_NO_EDITABLES/);
    assert.ok(!queries.some(({ sql }) => sql.startsWith('UPDATE')));
    assert.equal(queries.at(-1).sql, 'ROLLBACK');
});

test('los medios retirados se excluyen de maestros y se rechazan en certificados y venta directa', async () => {
    const tarjetas = [
        { key: '5', nombre: 'Cuponidad' }, { key: '6', nombre: 'Pago Web' },
        { key: 'pasarela', nombre: 'Pago_web' }, { key: 'visa', nombre: 'VISA' },
        { key: 'yape', nombre: 'Yape' }
    ];
    const client = { query: async (sql, params) => {
        if (sql.includes('fg_cuenta_bancaria')) return { rows: [{ key: 'T1', entidad_key: 'E1' }] };
        if (sql.includes('formapago')) return { rows: [] };
        const rows = params ? tarjetas.filter(tarjeta => tarjeta.key === params[0]) : tarjetas;
        return { rows, rowCount: rows.length };
    } };
    assert.deepEqual((await bancaria.obtenerMaestrosPago(client)).tarjetas.map(tarjeta => tarjeta.key), ['visa', 'yape']);
    for (const validar of [pagos._private.validarReferenciaPago, venta._private.validarPago]) {
        for (const tarjetaKey of ['5', '6', 'pasarela']) {
            await assert.rejects(validar(client, { tipo: 'tarjeta', tarjetaKey, nroOperacion: '12345' }), /MEDIO_PAGO_RETIRADO/);
        }
        await validar(client, { tipo: 'tarjeta', tarjetaKey: 'yape', nroOperacion: '12345' });
        await validar(client, { tipo: 'tarjeta', tarjetaKey: 'visa', nroOperacion: '12345', modalidadTarjeta: 'DEBITO', digitosTarjeta: '1234' });
    }
});


test('la venta de inventario rechaza un chip seleccionado en un certificado antes de registrar pagos', async (t) => {
    const queries = [];
    t.mock.method(auth, 'validarAccesoPlanta', async () => true);
    t.mock.method(db, 'connect', async () => ({
        async query(sql, params) {
            queries.push(sql);
            if (sql.includes('FROM fg_chip')) {
                assert.match(sql, /FOR UPDATE/);
                return { rowCount: 1, rows: [{ id: 55, numero_chip: 'CHIP55', estado: 'DISPONIBLE', planta_actual_key: '98' }] };
            }
            if (sql.includes('FROM fg_certificado_chip')) {
                assert.deepEqual(params, [[55]]);
                return { rowCount: 1, rows: [{ chip_id: 55 }] };
            }
            return { rowCount: 0, rows: [] };
        },
        release() {}
    }));
    await assert.rejects(venta.crearVentaDirecta({
        chips: ['CHIP55'], tipoComprobante: 'BOLETA', tipoDocumentoCliente: 'DNI',
        nroDocumento: '12345678', nombreRazonSocial: 'Cliente de prueba', telefono: '999123456'
    }, { username: 'prueba', perfil_id: 2, planta_key: '98' }), /CHIP_ASIGNADO_CERTIFICADO/);
    assert.ok(!queries.some(sql => sql.includes('INSERT')));
    assert.equal(queries.at(-1), 'ROLLBACK');
});

test('retirar un descuento con usos preserva las filas históricas', async (t) => {
    const service = require('../services/faregas-descuentos.service');
    const impacto = require('../services/faregas-descuentos-impacto.service');
    const auditoria = require('../services/faregas-auditoria.service');
    const queries = [];
    t.mock.method(db, 'connect', async () => ({
        async query(sql) {
            queries.push(sql);
            if (sql.startsWith('SELECT * FROM fg_descuento WHERE id=')) {
                return { rowCount: 1, rows: [{ id: 42, activo: true, nombre: 'Campaña de prueba' }] };
            }
            return { rowCount: 0, rows: [] };
        },
        release() {}
    }));
    t.mock.method(impacto, 'calcularImpactoEnTransaccion', async () => ({
        eliminable: false, bloqueos: [{ motivo: 'DESCUENTO_CON_HISTORIAL' }], serviciosPreservados: []
    }));
    t.mock.method(auditoria, 'registrarEvento', async (evento) => assert.equal(evento.evento, 'ELIMINAR_DESCUENTO'));
    const resultado = await service.eliminarDescuento(42, { username: 'supervisor' });
    assert.equal(resultado.archivado, true);
    assert.ok(queries.some(sql => sql.includes('UPDATE fg_descuento SET activo=FALSE')));
    assert.ok(!queries.some(sql => sql.includes('DELETE')));
    assert.ok(queries.some(sql => sql.includes('INSERT INTO fg_auditoria_config')));
    assert.equal(queries.at(-1), 'COMMIT');
});

test('el procesador dedicado sólo reclama comprobantes con entorno DEMO explícito', async () => {
    const { crearWorker } = require('../services/faregas-notas-credito-worker.service')._private;
    const queries = [];
    const database = { connect: async () => ({
        async query(sql, params) {
            queries.push({ sql, params });
            return { rowCount: 0, rows: [] };
        },
        release() {}
    }) };
    const worker = crearWorker({
        database, config: { nubefact: { notasAutoEmissionEnabled: true } }
    });
    assert.equal((await worker.procesarPendientes({ soloDemo: true })).reclamados, 0);
    const reserva = queries.find(({ sql }) => sql.includes('SKIP LOCKED'));
    assert.match(reserva.sql, /UPPER\(BTRIM\(f\.entorno_facturador\)\) = 'DEMO'/);
    assert.equal(reserva.params[2], true);
    assert.equal(queries.at(-1).sql, 'COMMIT');
});

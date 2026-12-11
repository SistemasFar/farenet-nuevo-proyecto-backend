const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.FAREGAS_DB_ENABLED = 'false';
process.env.NUBEFACT_ENABLED = 'false';
process.env.NUBEFACT_SIMULATION_ENABLED = 'false';
process.env.FAREGAS_NUBEFACT_DEMO_ONLY = 'false';
process.env.FAREGAS_CONTINGENCIA_ENABLED = 'false';
process.env.NUBEFACT_FAREGAS_DEMO_CREDENTIAL_ALIAS = 'QA_ALIAS';

const db = require('../../../config/database');
const proveedor = require('../integrations/nubefact-faregas.client');
const accesoSedes = require('../services/faregas-acceso-sedes.service');
const auditoria = require('../services/faregas-auditoria.service');
const nubefactConfig = require('../services/faregas-nubefact-config.service');
const facturacion = require('../services/faregas-facturacion.service');
const resumen = require('../services/faregas-resumen-tributario.service');
const series = require('../services/faregas-correlativos-nubefact.service');
const facturacionController = require('../controllers/faregas-facturacion.controller');
const pagosController = require('../controllers/faregas-pagos.controller');

const resultado = (rows = []) => ({ rows, rowCount: rows.length });
const req = { params: { id: '23' }, user: { username: 'qa', perfil_id: 'OPERADOR' } };
const invocar = async (handler, request = req) => {
    const res = {
        statusCode: 200,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; }
    };
    await handler(request, res);
    return res;
};

test('maestros de pago devuelve la cuenta propia con ambas banderas NubeFact apagadas', async (t) => {
    t.mock.method(db, 'query', async (sql) => {
        if (sql.includes('public.fg_cuenta_bancaria')) {
            return resultado([{ key: 'QA', entidad_key: 'QA', entidad_nombre: 'Banco QA' }]);
        }
        if (sql.includes('FROM formapago')) return resultado([{ key: 'contado' }]);
        if (sql.includes('FROM tarjeta')) return resultado();
        assert.fail('Consulta de maestros no esperada');
    });
    const res = await invocar(pagosController.obtenerMaestros);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.data.cuentaFaregas.entidad, 'Banco QA');
});

test('consulta de facturación devuelve resumen local y conserva el correlativo guardado', async (t) => {
    t.mock.method(accesoSedes, 'obtenerAccesoPlanta', async () => true);
    const resolver = t.mock.method(nubefactConfig, 'resolverParaPlanta', async () => {
        assert.fail('La consulta local no debe resolver credenciales');
    });
    t.mock.method(db, 'query', async (sql) => {
        if (sql.includes('SELECT c.*')) return resultado([{ planta_key: 'SURCO' }]);
        if (sql.includes('SELECT f.*')) {
            return resultado([{ id: 42, estado: 'BORRADOR', serie: 'B001', numero: 15 }]);
        }
        if (sql.includes('SELECT c.id AS certificado_id')) {
            return resultado([{
                planta_key: 'SURCO', empresa_key: 'FAREGAS', razon_social_emisor: 'FAREGAS QA',
                sede_nombre: 'SURCO QA', facturacion_id: 42, tipo_comprobante: 'BOLETA',
                importe_total: 80, serie_asignada: 'B001', numero_asignado: 15,
                entorno_facturador: 'DEMO', credencial_clave: 'FAREGAS'
            }]);
        }
        if (sql.includes('FROM fg_planta p')) {
            return resultado([{ empresa_key: 'FAREGAS', entorno: 'DEMO', credencial_clave: 'FAREGAS' }]);
        }
        if (sql.includes('FROM fg_facturacion_cuota') || sql.includes('FROM fg_descuentocomprobante cmp')) {
            return resultado();
        }
        assert.fail('Consulta fuera del flujo local');
    });

    const res = await invocar(facturacionController.obtener);
    assert.equal(res.statusCode, 200);
    const { facturacion: borrador, integracion, resumenTributario } = res.body.data;
    assert.equal(borrador.id, 42);
    assert.equal(integracion.enabled, false);
    assert.equal(integracion.simulationEnabled, false);
    assert.equal(resumenTributario.emisor.empresaKey, 'FAREGAS');
    assert.equal(resumenTributario.totales.total, 80);
    assert.equal(resumenTributario.comprobante.serie, 'B001');
    assert.equal(resumenTributario.comprobante.numero, 15);
    assert.equal(resolver.mock.callCount(), 0);
});

test('guardar usa la transacción local y devuelve BORRADOR sin contactar a NubeFact', async (t) => {
    t.mock.method(accesoSedes, 'obtenerAccesoPlanta', async () => true);
    t.mock.method(auditoria, 'registrarEventoCertificado', async () => {});
    const statements = [];
    let committed = false;
    const guardada = { id: 42, certificado_id: 23, estado: 'BORRADOR', numero: null };
    const client = {
        async query(sql) {
            const statement = sql.trim();
            statements.push(statement);
            if (statement.startsWith('SELECT c.*')) return resultado([{ planta_key: 'SURCO', estado: 'BORRADOR' }]);
            if (statement.startsWith('SELECT * FROM fg_orden_pago')) {
                return resultado([{ id: 9, estado: 'PAGADO', saldo_pendiente: 0, importe_total: 80 }]);
            }
            if (statement.startsWith('INSERT INTO fg_facturacion') || statement.startsWith('UPDATE fg_facturacion f')) {
                return resultado([guardada]);
            }
            if (statement.startsWith('INSERT INTO fg_cliente')) return resultado([{ id: 1 }]);
            if (statement === 'COMMIT') committed = true;
            return resultado();
        },
        release() {}
    };
    t.mock.method(db, 'connect', async () => client);
    t.mock.method(db, 'query', async (sql) => {
        assert.ok(sql.includes('FROM fg_facturacion_cuota'));
        return resultado();
    });
    const enviar = t.mock.method(proveedor, 'emitirComprobante', async () => {
        assert.fail('Guardar no debe emitir');
    });
    const res = await invocar(facturacionController.guardar, {
        ...req,
        body: { tipoComprobante: 'BOLETA', tipoDocumentoCliente: 'DNI',
            nroDocumento: '00000001', nombreRazonSocial: 'Cliente QA', condicionPago: 'CONTADO' }
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.data.estado, 'BORRADOR');
    assert.equal(res.body.data.numero, null);
    assert.equal(committed, true);
    assert.ok(statements.some((sql) => sql.startsWith('INSERT INTO fg_facturacion')));
    assert.equal(enviar.mock.callCount(), 0);
});

const tiposSeries = {
    BOLETA: 'B010', FACTURA: 'F010',
    NOTA_CREDITO_BOLETA: 'BC10', NOTA_CREDITO_FACTURA: 'FC10',
    NOTA_DEBITO_BOLETA: 'BD10', NOTA_DEBITO_FACTURA: 'FD10'
};

const serieBase = {
    id: 1, planta_key: '0008', empresa_key: 'FAREGAS', tipo_comprobante: 'BOLETA',
    serie: 'B010', proveedor_emision: 'NUBEFACT', entorno_emision: 'PRODUCCION',
    ultimo_numero: 12325, autogenerada: true, confirmada_produccion: true,
    activo: true, es_predeterminada: true
};

test('selección de solo lectura distingue seis tipos, sedes y proveedores', async () => {
    const candidatas = Object.entries(tiposSeries).flatMap(([tipo, serie], ix) => [
        { ...serieBase, id: ix + 1, tipo_comprobante: tipo, serie },
        { ...serieBase, id: ix + 20, planta_key: '0009', tipo_comprobante: tipo, serie }
    ]);
    candidatas.push(
        { ...serieBase, entorno_emision: 'DEMO' },
        { ...serieBase, proveedor_emision: 'DMS' },
        { ...serieBase, proveedor_emision: 'LEGACY' },
        { ...serieBase, activo: false },
        { ...serieBase, es_predeterminada: false },
        { ...serieBase, empresa_key: 'OTRA' }
    );
    const executor = {
        async query(sql, [sede, tipo, entorno, empresa]) {
            assert.match(sql, /^\s*SELECT/);
            assert.match(sql, /s\.planta_key = \$1 AND COALESCE\(s\.empresa_key, p\.empresa_key\) = \$4/);
            assert.match(sql, /s\.proveedor_emision = 'NUBEFACT'/);
            assert.match(sql, /s\.entorno_emision = \$3/);
            assert.match(sql, /s\.tipo_comprobante = \$2/);
            assert.match(sql, /s\.activo = TRUE/);
            assert.match(sql, /s\.es_predeterminada = TRUE/);
            assert.doesNotMatch(sql, /FOR UPDATE/);
            return resultado(candidatas.filter(row => row.planta_key === sede && row.tipo_comprobante === tipo
                && row.entorno_emision === entorno && row.empresa_key === empresa
                && row.proveedor_emision === 'NUBEFACT' && row.activo && row.es_predeterminada));
        }
    };
    const seleccionar = (plantaKey, tipoComprobante) => series.obtenerSeriePrevista({
        plantaKey, tipoComprobante, environment: 'PRODUCCION', empresaKey: 'FAREGAS'
    }, executor);
    for (const plantaKey of ['0008', '0009']) {
        for (const [tipo, serie] of Object.entries(tiposSeries)) {
            const prevista = await seleccionar(plantaKey, tipo);
            assert.equal(prevista.serie, serie);
            assert.equal(prevista.plantaKey, plantaKey);
            assert.equal(prevista.ultimoNumero, 12325);
        }
    }
    await assert.rejects(seleccionar('OTRA', 'BOLETA'), { code: 'SERIE_COMPROBANTE_NO_CONFIGURADA' });
    candidatas.push({ ...serieBase, id: 99 });
    await assert.rejects(seleccionar('0008', 'BOLETA'), { code: 'SERIE_COMPROBANTE_AMBIGUA' });
});

test('el borrador sin numeración muestra B010 aun con NubeFact apagado y distingue serie inválida', async () => {
    let fila = { ...serieBase };
    const executor = {
        async query(sql, args) {
            if (sql.includes('SELECT c.id AS certificado_id')) {
                return resultado([{
                    planta_key: '0008', empresa_key: 'FAREGAS', tipo_comprobante: 'BOLETA',
                    facturacion_id: 42, importe_total: 80
                }]);
            }
            if (sql.includes('FROM fg_descuentocomprobante cmp')) return resultado();
            assert.match(sql, /FROM fg_serie_comprobante/);
            assert.deepEqual(args, ['0008', 'BOLETA', 'PRODUCCION', 'FAREGAS']);
            return resultado([fila]);
        }
    };
    const previa = await resumen.obtenerResumenTributario(23, executor);
    assert.equal(previa.comprobante.serie, 'B010');
    assert.equal(previa.comprobante.numero, null);
    assert.equal(previa.integracion.habilitada, false);
    fila = { ...serieBase, confirmada_produccion: false };
    const invalida = await resumen.obtenerResumenTributario(23, executor);
    assert.equal(invalida.comprobante.serie, null);
    assert.equal(invalida.comprobante.codigoSerie, 'SERIE_PRODUCCION_NO_CONFIRMADA');
});

test('emisión de certificado y operación conserva el 503 antes de reservar o enviar', async (t) => {
    t.mock.method(db, 'connect', async () => assert.fail('Emisión deshabilitada no debe iniciar una transacción'));
    t.mock.method(db, 'query', async () => assert.fail('Emisión deshabilitada no debe consultar datos'));
    const enviar = t.mock.method(proveedor, 'emitirComprobante', async () => assert.fail('Emisión deshabilitada'));
    const bloqueado = { code: 'NUBEFACT_DESHABILITADO', statusCode: 503 };
    await assert.rejects(facturacion.emitirFacturacion(23, req.user), bloqueado);
    await assert.rejects(facturacion.emitirFacturacionOperacion(11, req.user), bloqueado);
    await assert.rejects(nubefactConfig.resolverParaPlanta('SURCO'), bloqueado);
    assert.equal(enviar.mock.callCount(), 0);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../../../config/database');
const auth = require('../services/faregas-auth.service');
const certificados = require('../services/faregas-certificados.service');
const facturacion = require('../services/faregas-facturacion.service');
const { obtenerDatosComprobanteImpreso } = require('../services/faregas-comprobante-impreso.service');
const { fechaPeruIso, capturarSnapshotFacturacion } = require('../services/faregas-facturacion-snapshot.service');

const mensaje = 'Borrador vencido. No se permite emitir certificados ni comprobantes';
const usuario = { username: 'fixture', perfil_id: 'OPERADOR' };
const errorVencimiento = { code: 'BORRADOR_VENCIDO', statusCode: 409, message: mensaje };

test('vence a las 24 horas de la creación aunque se edite un milisegundo antes', () => {
    const vence = new Date('2026-12-01T18:29:15.123Z').getTime();
    const borrador = { estado: 'BORRADOR', borrador_vence_en_ms: String(vence), fecha_modificacion: new Date(vence - 1) };
    assert.doesNotThrow(() => certificados.exigirBorradorVigente(borrador, vence - 1));
    assert.throws(() => certificados.exigirBorradorVigente(borrador, vence), errorVencimiento);
    assert.doesNotThrow(() => certificados.exigirBorradorVigente({ ...borrador, estado: 'EMITIDO' }, vence + 1));
});

test('certificado, contingencia y comprobante rechazan el borrador vencido antes de escrituras o proveedor', async t => {
    const cert = { id: 1, estado: 'BORRADOR', planta_key: 98, borrador_vence_en_ms: String(Date.now() - 1) };
    const consultas = [];
    const query = async sql => {
        consultas.push(sql);
        if (sql === 'BEGIN' || sql === 'ROLLBACK') return {};
        if (sql.includes('FROM fg_perfil_permiso')) return { rows: [{ acceso_global: true }] };
        if (sql.includes('FROM fg_planta')) return { rows: [{ key: 98 }] };
        assert.match(sql, /c\.fecha_creacion::timestamptz \+ INTERVAL '24 hours'/);
        return { rowCount: 1, rows: [cert] };
    };
    t.mock.method(db, 'query', query);
    t.mock.method(db, 'connect', async () => ({ query, release() {} }));
    t.mock.method(auth, 'validarAccesoPlanta', async () => true);
    t.mock.method(auth, 'getPlantasPorUsuario', async () => [{ key: 98 }]);
    await assert.rejects(certificados.validarEmision(1, usuario), errorVencimiento);
    await assert.rejects(certificados.emitirCertificado(1, usuario), errorVencimiento);
    await assert.rejects(certificados.emitirCertificado(1, usuario, { contingencia: true }), errorVencimiento);
    await assert.rejects(facturacion.emitirFacturacion(1, usuario, {
        nubefactService: {
            obtenerEstadoConfiguracion: () => ({ enabled: true }),
            emitirComprobante() { assert.fail('No debe enviarse el comprobante a NubeFact'); }
        }
    }), errorVencimiento);
    assert.equal(consultas.filter(sql => sql === 'ROLLBACK').length, 3);
    assert.ok(consultas.every(sql => !/\b(?:UPDATE|INSERT|DELETE)\s+(?:fg_|public\.)/i.test(sql)));
});

test('la medianoche fiscal se calcula en Lima y el snapshot conserva el día de intentos anteriores', async () => {
    assert.equal(fechaPeruIso(new Date('2026-12-10T04:59:59.999Z')), '2026-12-09');
    const dia = fechaPeruIso(new Date('2026-12-10T05:00:00.000Z'));
    assert.equal(dia, '2026-12-10');
    const queryable = { query: async (sql, args) => {
        assert.match(sql, /CASE WHEN \$3::date IS NOT NULL AND COALESCE\(f\.intentos, 0\) = 0/);
        assert.match(sql, /ELSE COALESCE\(f\.fecha_documento, \$3::date\) END/);
        assert.deepEqual(args, [21, 1, dia]);
        return { rowCount: 1, rows: [{ fecha_documento: dia }] };
    } };
    const documento = await capturarSnapshotFacturacion({ queryable, facturacionId: 21, certificadoId: 1, fechaDocumento: dia });
    assert.equal(documento.fecha_documento, '2026-12-10');
});

test('la representación comercial lee el día civil persistido en PostgreSQL', async t => {
    t.mock.method(db, 'query', async sql => {
        if (sql.includes('SELECT f.*')) {
            assert.match(sql, /f\.fecha_documento::text AS fecha_documento_iso/);
            return { rowCount: 1, rows: [{
                id: 21, certificado_id: 1, certificado_estado: 'EMITIDO', numero_certificado: 'DG-41-000001',
                estado: 'ACEPTADO', aceptada_sunat: true, tipo_comprobante: 'FACTURA', serie: 'FFF1', numero: 1,
                importe_total: 118, base_imponible: 100, igv: 18, condicion_pago: 'CONTADO',
                fecha_documento: new Date('2026-12-09T23:00:00Z'), fecha_documento_iso: '2026-12-10',
                ruc_emisor: '20000000001', razon_social_emisor: 'EMISOR DE PRUEBA', direccion_emisor: 'PRUEBA'
            }] };
        }
        if (sql.includes('FROM fg_facturacion_intento')) return { rows: [{ solicitud: {
            total: 118, total_gravada: 100, total_igv: 18, items: [{
                cantidad: 1, descripcion: 'SERVICIO', valor_unitario: 100,
                precio_unitario: 118, subtotal: 100, igv: 18, total: 118
            }]
        } }] };
        if (sql.includes('FROM fg_empresa')) return { rowCount: 1, rows: [{ nombre: 'FAREGAS', ruc: '20000000001' }] };
        return { rows: [] };
    });
    const documento = await obtenerDatosComprobanteImpreso(21);
    assert.equal(documento.viewModel.comprobante.fechaDocumento, '10/12/2026');
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { estadoSolicitudComprobante, consultaContextoCertificado } =
    require('../services/faregas-solicitudes-operacion.service')._private;
const { validarSolicitudAprobada } = require('../services/faregas-autorizacion-fiscal.service');
const accesoSedes = require('../services/faregas-acceso-sedes.service');

test('la solicitud de nota reconoce un comprobante DEMO respaldado por NubeFact', () => {
    const comprobante = {
        facturacion_id: 1, facturacion_estado: 'PENDIENTE_SUNAT',
        aceptada_sunat: false, entorno_facturador: 'DEMO', proveedor: 'NUBEFACT',
        nro_comprobante: 'FFF1-00000006', serie: 'FFF1', numero: 6,
        codigo_hash: 'hash-de-prueba', enlace_pdf: 'https://example.invalid/factura.pdf'
    };
    assert.equal(estadoSolicitudComprobante(comprobante).disponible, true);
    assert.equal(estadoSolicitudComprobante({ ...comprobante, codigo_hash: null }).codigo, 'SOLICITUD_COMPROBANTE_NO_EMITIDO');
    assert.equal(estadoSolicitudComprobante({ ...comprobante, enlace_pdf: null }).disponible, false);
    assert.equal(estadoSolicitudComprobante({ ...comprobante, entorno_facturador: 'PRODUCCION' }).disponible, false);
    assert.equal(estadoSolicitudComprobante({
        ...comprobante, entorno_facturador: 'PRODUCCION', facturacion_estado: 'ACEPTADO', aceptada_sunat: true
    }).disponible, true);
    assert.match(consultaContextoCertificado(false), /f\.codigo_hash/);
});

test('la ejecución DEMO mantiene los permisos, el motivo y el control de duplicados', async t => {
    t.mock.method(accesoSedes, 'obtenerAccesoPlanta', async () => true);
    const row = {
        id: 12, tipo_operacion: 'EMITIR_NOTA_CREDITO', certificado_id: 13, facturacion_id: 14,
        empresa_key: 'QA', planta_key: 'QA', estado: 'APROBADA', usuario_solicitante: 'solicitante',
        usuario_activo: true, tiene_permiso: true, perfil_id: 'QA',
        solicitud_motivo: 'Descripción incorrecta', datos_propuestos: { motivoCodigo: '03' },
        facturacion_estado: 'PENDIENTE_SUNAT', entorno_facturador: 'DEMO', proveedor: 'NUBEFACT',
        aceptada_sunat: false, nro_comprobante: 'FFF1-00000006', serie: 'FFF1', numero: 6,
        codigo_hash: 'hash-de-prueba', enlace_xml: 'https://example.invalid/factura.xml'
    };
    let ajuste = {};
    let existente = false;
    const ejecutar = () => validarSolicitudAprobada({
        solicitudId: 12, certificadoId: 13, operacion: 'NOTA_CORRECTIVA', userContext: { username: 'supervisor' },
        executor: {
            async query(sql) {
                if (sql.includes('FROM fg_solicitud_operacion')) {
                    assert.match(sql, /f\.codigo_hash/);
                    return { rowCount: 1, rows: [{ ...row, ...ajuste }] };
                }
                assert.match(sql, /FROM fg_credito/);
                return { rowCount: existente ? 1 : 0, rows: existente ? [{ id: 15, estado: 'PENDIENTE' }] : [] };
            }
        }
    });
    const autorizada = await ejecutar();
    assert.equal(autorizada.motivoCodigoNota, '03');
    assert.equal(autorizada.facturacionId, 14);
    existente = true;
    await assert.rejects(ejecutar(), { code: 'DOCUMENTO_FISCAL_CORRECTIVO_EXISTENTE' });
    existente = false;
    ajuste = { tiene_permiso: false };
    await assert.rejects(ejecutar(), { code: 'FAREGAS_EJECUCION_FISCAL_NO_AUTORIZADA' });
    ajuste = { codigo_hash: null };
    await assert.rejects(ejecutar(), { code: 'SOLICITUD_COMPROBANTE_NO_EMITIDO' });
    ajuste = { entorno_facturador: 'PRODUCCION' };
    await assert.rejects(ejecutar(), { code: 'SOLICITUD_COMPROBANTE_NO_EMITIDO' });
});

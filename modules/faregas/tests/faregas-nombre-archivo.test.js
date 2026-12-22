const test = require('node:test');
const assert = require('node:assert/strict');
const { nombreCertificado, nombreComprobante, nombreDuplicado, nombreEsquela, prepararDescarga, unir }
    = require('../services/faregas-nombre-archivo.service');
const { descargarArchivoNubefact } = require('../services/faregas-descarga-nubefact.service');

test('cada documento se descarga con su número real', () => {
    assert.equal(nombreCertificado('DG-22-0800001'), 'Certificado_DG-22-0800001.pdf');
    assert.equal(nombreCertificado('DG-39-000001', { detalle: 'Version_1_No_vigente' }), 'Certificado_DG-39-000001_Version_1_No_vigente.pdf');
    assert.equal(nombreDuplicado('DG-41-000123'), 'Certificado_Duplicado_DG-41-000123.pdf');
    assert.equal(nombreComprobante({ tipo_comprobante: 'FACTURA', serie: 'F001', numero: 1234 }), 'Factura_F001-00001234.pdf');
    assert.equal(nombreComprobante({ tipoComprobante: 'BOLETA', nroComprobante: 'B001-1234' }, { extension: 'xml' }), 'Boleta_B001-00001234.xml');
    assert.equal(nombreComprobante({ tipo: 'CREDITO', serie: 'FC01', numero: '125' }), 'Nota_Credito_FC01-00000125.pdf');
    assert.equal(nombreComprobante({ tipo: 'FACTURA', serie: 'F001', numero: 7 }, { extension: 'xml', detalle: 'CDR' }), 'Factura_F001-00000007_CDR.xml');
    assert.equal(nombreEsquela('DG-22-0800001', 'informe final.DOCX'), 'Esquela_DG-22-0800001.docx');
});

test('los nombres no admiten rutas ni caracteres que rompan el encabezado', () => {
    assert.equal(nombreCertificado('../DG-22"\r\n0800001'), 'Certificado_DG-22-0800001.pdf');
    assert.equal(unir(['Auditoría FAREGAS', null, 'TODOS'], 'csv'), 'Auditoria-FAREGAS_TODOS.csv');
    const encabezados = {};
    prepararDescarga({ setHeader: (k, v) => { encabezados[k] = v; }, append: (k, v) => { encabezados[k] = v; } }, 'Boleta_B001-00000001.pdf');
    assert.deepEqual(encabezados, {
        'Content-Disposition': 'attachment; filename="Boleta_B001-00000001.pdf"', 'Access-Control-Expose-Headers': 'Content-Disposition'
    });
});

test('XML y CDR se validan por su contenido y conservan la extensión que corresponde', async () => {
    const responder = (texto) => async () => new Response(texto, { status: 200 });
    const enlace = (ext) => `https://www.nubefact.com/cpe/abc.${ext}`;
    assert.equal((await descargarArchivoNubefact(enlace('xml'), 'xml', responder('<?xml version="1.0"?><Invoice/>'))).extension, 'xml');
    assert.equal((await descargarArchivoNubefact(enlace('cdr'), 'cdr', responder('PK\u0003\u0004zip'))).extension, 'zip');
    assert.equal((await descargarArchivoNubefact(enlace('pdf'), 'pdf', responder('%PDF-1.4'))).extension, 'pdf');
    await assert.rejects(descargarArchivoNubefact(enlace('xml'), 'xml', responder('<!doctype html><html>')), { code: 'ARCHIVO_NUBEFACT_INVALIDO' });
    await assert.rejects(descargarArchivoNubefact('https://otro.example/x.xml', 'xml', responder('<a/>')), { code: 'ENLACE_NUBEFACT_INVALIDO' });
});

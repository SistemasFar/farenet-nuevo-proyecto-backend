const test = require('node:test');
const assert = require('node:assert/strict');
const { construirPayloadNubefact, construirPayloadNota } = require('../integrations/nubefact-faregas.adapter');
const { LIMITE_OBSERVACIONES } = require('../integrations/nubefact-faregas-informacion-adicional');

const SEDE = { sede_nombre_snapshot: 'SURCO', sede_telefono_snapshot: '932601537', sede_correo_snapshot: 'cert_surco@faregas.pe' };
const CONTACTO = 'PUNTO DE VENTA: FAREGAS - SURCO · TELÉFONO 932601537 · CORREO cert_surco@faregas.pe';
const caso = ({ sede = SEDE, descripcion = 'CERTIFICADO GLP', ...extra } = {}) => ({
    facturacion: { id: 1, tipo_comprobante: 'FACTURA', serie: 'FFF1', numero: 1, tipo_documento_cliente: 'RUC', nro_documento: '20111111111',
        nombre_razon_social: 'CLIENTE', direccion: 'LIMA', email: 'cliente@ejemplo.pe', telefono: '999888777', fecha_documento: '2026-12-21',
        condicion_pago: 'CONTADO', moneda_key: 'PEN', importe_total: 800, base_imponible: 677.97, igv: 122.03, sujeto_detraccion: true,
        detraccion_codigo: '037', detraccion_porcentaje: 12, detraccion_base: 800, detraccion_monto: 96, detraccion_neto: 704,
        detraccion_estado_deposito: 'PENDIENTE', ...sede, ...extra },
    detalles: [{ unidad_snapshot: 'ZZ', codigo_sku_snapshot: '0122', descripcion_snapshot: descripcion, cantidad: 1, valor_unitario: 677.97,
        precio_unitario: 800, descuento: 0, base_imponible: 677.97, igv: 122.03, importe_total: 800, afectacion_igv_snapshot: '10' }],
    certificado: { id: 9, numero_certificado: 'DG-41-000001' }, vehiculo: { placa: 'ABC123', marca: 'TOYOTA' }, cuotas: []
});
const veces = (t, parte) => t.split(parte).length - 1;

test('el contacto aparece una vez, igual en cada reintento, y no cambia nada más del comprobante', () => {
    const con = construirPayloadNubefact(caso());
    assert.equal(veces(con.observaciones, CONTACTO), 1);
    assert.equal(construirPayloadNubefact(caso()).observaciones, con.observaciones);
    const sin = construirPayloadNubefact(caso({ sede: { sede_nombre_snapshot: 'SURCO' } }));
    assert.equal(con.observaciones.replace(CONTACTO, 'PUNTO DE VENTA: FAREGAS - SURCO'), sin.observaciones);
    assert.deepEqual({ ...con, observaciones: '' }, { ...sin, observaciones: '' }, 'cliente, detracción e importes intactos');
    assert.equal(con.cliente_email, 'cliente@ejemplo.pe');
    assert.equal(con.detraccion, true);
});

test('la leyenda de cortesía se conserva junto al contacto', () => {
    const { facturacion, ...resto } = caso({ sujeto_detraccion: false, importe_total: 0, base_imponible: 0, igv: 0 });
    const { observaciones } = construirPayloadNubefact({ ...resto, facturacion, reservaDescuento: { autorizaGratuidad: true, modalidadComercial: 'CORTESIA' } });
    assert.ok(observaciones.includes(CONTACTO) && observaciones.includes('CORTESÍA — OPERACIÓN GRATUITA') && observaciones.includes('1002 - '));
});

test('si el texto no cabe en NubeFact se retira solo el contacto de la sede', () => {
    const largo = 'X'.repeat(800);
    const { observaciones } = construirPayloadNubefact(caso({ descripcion: largo }));
    assert.ok(observaciones.length <= LIMITE_OBSERVACIONES, String(observaciones.length));
    assert.ok(!observaciones.includes('932601537'));
    for (const dato of ['PUNTO DE VENTA: FAREGAS - SURCO', 'TELÉFONO DEL CLIENTE: 999888777', largo, 'NÚMERO DE CERTIFICADO: DG-41-000001']) assert.ok(observaciones.includes(dato), dato);
});

test('la nota de crédito conserva su sustento y su referencia, sin duplicar el contacto', () => {
    const nota = (sustento) => construirPayloadNota({ tipoNota: 'CREDITO', nota: { serie: 'FFC1', numero: 1, sustento, motivo_codigo: '01', codigo_unico: 'FG-1' },
        facturacion: { serie: 'FFF1', numero: 1, tipo_comprobante: 'FACTURA', fecha_documento: '2026-12-20' }, datosFiscales: { items: [] },
        snapshotFiscal: { tipo_de_comprobante: 1, serie: 'FFF1', numero: 1, total: 800, cliente_email: 'cliente@ejemplo.pe' }, sedeEmisora: SEDE });
    const { observaciones, cliente_email: correo } = nota('ERROR EN EL RUC');
    assert.equal(observaciones, `ERROR EN EL RUC | DOC. MODIFICA: FACTURA FFF1-1 DEL 20/12/2026\n${CONTACTO}`);
    assert.equal(correo, 'cliente@ejemplo.pe');
    assert.equal(veces(nota(`ERROR. ${CONTACTO}`).observaciones, CONTACTO), 1);
    assert.ok(nota('Y'.repeat(600)).observaciones.length <= LIMITE_OBSERVACIONES);
});

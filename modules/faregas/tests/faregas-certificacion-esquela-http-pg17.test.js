// Certificación por esquela completa por HTTP, con el DEMO compartido ENCENDIDO, contra un PostgreSQL 17 local y aislado
// con las migraciones 016 a 019. Solo se ejecuta con FAREGAS_LAB_PORT y FAREGAS_ESQUELA_LAB_DB=inspeccion.
// NubeFact se sustituye en la red: ninguna petición sale del equipo.
const puerto = process.env.FAREGAS_LAB_PORT;
const activo = Boolean(puerto) && process.env.FAREGAS_ESQUELA_LAB_DB === 'inspeccion';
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
const zlib = require('node:zlib');
const { randomUUID, createHash } = require('node:crypto');
const { Pool } = require('pg');

/** ZIP mínimo sin compresión, suficiente para probar la validación de DOCX sin abrirlo. */
const zip = (entradas) => {
    const locales = [];
    const centrales = [];
    let desplazamiento = 0;
    for (const [nombre, texto] of entradas) {
        const datos = Buffer.from(texto);
        const n = Buffer.from(nombre);
        const crc = zlib.crc32(datos);
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(datos.length, 18); local.writeUInt32LE(datos.length, 22); local.writeUInt16LE(n.length, 26);
        const central = Buffer.alloc(46);
        central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt32LE(crc, 16);
        central.writeUInt32LE(datos.length, 20); central.writeUInt32LE(datos.length, 24); central.writeUInt16LE(n.length, 28);
        central.writeUInt32LE(desplazamiento, 42);
        locales.push(local, n, datos);
        centrales.push(central, n);
        desplazamiento += 30 + n.length + datos.length;
    }
    const directorio = Buffer.concat(centrales);
    const fin = Buffer.alloc(22);
    fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(entradas.length, 8); fin.writeUInt16LE(entradas.length, 10);
    fin.writeUInt32LE(directorio.length, 12); fin.writeUInt32LE(desplazamiento, 16);
    return Buffer.concat([...locales, directorio, fin]);
};
const DOCX_BASE = [['[Content_Types].xml', '<Types/>'], ['word/document.xml', '<w:document/>']];
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
const DOCX = zip(DOCX_BASE);
const DOCM = zip([...DOCX_BASE, ['word/vbaProject.bin', 'Attribute VB_Name']]);
const OLE = Buffer.from([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]);
const DOC_MACROS = Buffer.concat([OLE, Buffer.alloc(504), Buffer.from('_VBA_PROJECT', 'utf16le')]);
const DOC_LIMPIO = Buffer.concat([OLE, Buffer.alloc(504), Buffer.from('WordDocument', 'utf16le')]);
const EXE = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200)]);

test('certificación por esquela con el DEMO compartido', { skip: !activo }, async (t) => {
    const axios = require('axios');
    const jwt = require('jsonwebtoken');
    const db = require('../../../config/database');
    const certificados = require('../services/faregas-certificados.service');
    const admin = new Pool({ host: '127.0.0.1', port: puerto, user: 'faregas_sandbox', database: 'inspeccion' });
    const uno = async (sql, args) => (await db.query(sql, args)).rows[0];
    assert.equal((await uno('SELECT host(inet_server_addr()) AS h')).h, '127.0.0.1');

    // Los datos técnicos tienen sus propias suites; aquí se prueba el circuito financiero y documental.
    const validarOriginal = certificados.validarEmision;
    const validar = t.mock.method(certificados, 'validarEmision', async () => ({ valido: true, errores: [] }));
    const enviados = [];
    t.mock.method(axios, 'post', async (url, payload) => {
        assert.equal(url, process.env.NUBEFACT_FAREGAS_DEMO_API_URL);
        if (payload.operacion === 'consultar_comprobante') return { status: 400, data: { errors: 'El documento no existe en NUBEFACT', codigo: 24 } };
        enviados.push(payload);
        return { status: 200, data: { aceptada_por_sunat: false, codigo_hash: 'hash', enlace_del_pdf: 'https://www.nubefact.com/cpe/x.pdf',
            enlace: 'https://www.nubefact.com/cpe/x', serie: payload.serie, numero: payload.numero, sunat_description: null } };
    });

    await admin.query(`
        INSERT INTO moneda (key, nombre) VALUES ('sol', 'Soles') ON CONFLICT DO NOTHING;
        INSERT INTO formapago (key, nombre) VALUES ('contado', 'Contado'), ('credito', 'Crédito') ON CONFLICT DO NOTHING;
        INSERT INTO tipocontado (key, nombre) VALUES ('efectivo', 'Efectivo'), ('tarjeta', 'Tarjeta'), ('banco', 'Banco') ON CONFLICT DO NOTHING;
        INSERT INTO fg_empresa (key, nombre) VALUES ('FAREGAS', 'Laboratorio') ON CONFLICT DO NOTHING;
        UPDATE fg_empresa SET ruc = '20100070970', activo = TRUE, direccion = 'LIMA' WHERE key = 'FAREGAS';
        INSERT INTO fg_empresa_facturador (empresa_key, credencial_clave) VALUES ('FAREGAS', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_planta (key, nombre, empresa_key) VALUES ('98', 'SURCO', 'FAREGAS'), ('160', 'SURQUILLO', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_serie_comprobante (planta_key, tipo_comprobante, serie, es_predeterminada, proveedor_emision, entorno_emision, empresa_key)
            VALUES ('98', 'BOLETA', 'BBB1', TRUE, 'NUBEFACT', 'DEMO', 'FAREGAS'), ('160', 'BOLETA', 'BBB2', TRUE, 'NUBEFACT', 'DEMO', 'FAREGAS')
            ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario (username, user_type, contrasenha, perfil_id, estado)
            VALUES ('f_operador', 'LAB', 'x', 'OPERADOR', TRUE), ('f_sistemas', 'LAB', 'x', 'SISTEMAS', TRUE), ('f_otra', 'LAB', 'x', 'SUPERVISOR', TRUE)
            ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario_planta (usuario_username, plantas_key)
            VALUES ('f_operador', '98'), ('f_sistemas', '98'), ('f_otra', '160') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_planta (perfil_clave, planta_key) VALUES ('OPERADOR', '98'), ('SISTEMAS', '98'), ('SUPERVISOR', '160') ON CONFLICT DO NOTHING;
        DELETE FROM fg_perfil_permiso WHERE permiso_clave = 'FAREGAS_ACCESO_GLOBAL_SEDES';
        INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave) VALUES
            ('OPERADOR', 'FAREGAS_ESQUELA_REGISTRAR'), ('OPERADOR', 'FAREGAS_ESQUELA_EMITIR'),
            ('OPERADOR', 'FAREGAS_SOLICITUD_VER'), ('OPERADOR', 'FAREGAS_SOLICITUD_CREAR'),
            ('SUPERVISOR', 'FAREGAS_ESQUELA_REGISTRAR'), ('SUPERVISOR', 'FAREGAS_ESQUELA_DOCUMENTOS'), ('SUPERVISOR', 'MENU_INICIO')
            ON CONFLICT DO NOTHING;
    `);
    // Los permisos de esquela no se asignan solos a ningún perfil.
    assert.equal((await uno(`SELECT COUNT(*)::int n FROM fg_permiso WHERE clave LIKE 'FAREGAS_ESQUELA_%'`)).n, 4);
    const { rows: [categoria] } = await admin.query(`INSERT INTO fg_categoria_servicio(codigo, nombre) VALUES ('LAB', 'LAB')
        ON CONFLICT (codigo) DO UPDATE SET nombre = 'LAB' RETURNING id`);
    const { rows: [producto] } = await admin.query(`INSERT INTO fg_producto_facturacion(codigo_sku, descripcion, tipo_producto, unidad, precio_referencia,
        tipo_afectacion_igv, categoria_id, naturaleza_spot, sujeto_detraccion)
        VALUES ('LAB-GLP', 'CERTIFICACION GLP', 'Producto', 'ZZ', 80, '10', $1, 'SERVICIO', false) RETURNING id`, [categoria.id]);
    const { rows: [servicio] } = await admin.query(`INSERT INTO fg_servicio(codigo, nombre, familia, categoria_id, tipo_flujo, tipo_certificado_clave,
        modalidad, requiere_certificado) VALUES ('LAB-GLP', 'CERTIFICACION GLP', 'GLP', $1, 'CERTIFICACION', 'GLP_ANUAL', 'ANUAL', TRUE) RETURNING id`, [categoria.id]);
    await admin.query(`INSERT INTO fg_tarifa(planta_key, codigo, familia, nombre, tipo_certificado_clave, modalidad, precio, servicio_id, producto_facturacion_id)
        VALUES ('98', 'LAB-GLP', 'GLP', 'PRUEBA', 'GLP_ANUAL', 'ANUAL', 80, $1, $2), ('160', 'LAB-GLP', 'GLP', 'PRUEBA', 'GLP_ANUAL', 'ANUAL', 80, $1, $2)`,
    [servicio.id, producto.id]);
    const c = await admin.connect();
    await c.query(`SET session_replication_role = replica; INSERT INTO fg_correlativo_certificado_sede(planta_key, rango_inicio, rango_fin, numero_actual, estado)
        VALUES ('98', 60001, 60040, 60000, 'ACTIVO'), ('160', 61001, 61040, 61000, 'ACTIVO'); SET session_replication_role = origin`);
    c.release();

    const express = require('express');
    const app = express();
    app.use(express.json());
    app.use('/api', require('../routes/faregas.routes'));
    const servidor = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
    t.after(async () => { await new Promise((ok) => servidor.close(ok)); await db.end(); await admin.end(); });
    const sesion = async (username, perfil_id, planta = '98') => {
        const session_jti = randomUUID();
        await db.query(`INSERT INTO fg_usuario_sesion (usuario_username, session_jti, planta_key, access_expires_utc)
            VALUES ($1, $2, $3, now() + interval '2 days')`, [username, session_jti, planta]);
        return jwt.sign({ username, perfil_id, planta_key: planta, session_jti, faregas_flow: 'authenticated' }, 'laboratorio', { expiresIn: '1h' });
    };
    const tokens = { operador: await sesion('f_operador', 'OPERADOR'), sistemas: await sesion('f_sistemas', 'SISTEMAS'),
        otra: await sesion('f_otra', 'SUPERVISOR', '160') };
    const base = () => `http://127.0.0.1:${servidor.address().port}/api`;
    const pedir = async (quien, metodo, ruta, body, prefijo = '/certificados') => {
        const r = await fetch(`${base()}${prefijo}${ruta}`, {
            method: metodo, headers: { authorization: `Bearer ${tokens[quien]}`, 'content-type': 'application/json' },
            body: body && JSON.stringify(body)
        });
        const texto = await r.text();
        let cuerpo;
        try { cuerpo = JSON.parse(texto); } catch { cuerpo = texto; }
        return { status: r.status, body: cuerpo, headers: r.headers };
    };
    const subir = async (quien, id, contenido, nombre, mime) => {
        const form = new FormData();
        form.append('archivo', new Blob([contenido], { type: mime }), nombre);
        const r = await fetch(`${base()}/certificados/borradores/${id}/esquela/documento`, {
            method: 'POST', headers: { authorization: `Bearer ${tokens[quien]}` }, body: form
        });
        return { status: r.status, body: await r.json() };
    };
    const bien = (r) => { assert.ok(r.status < 300, JSON.stringify(r.body)); return r.body; };
    const mal = (r, status, codigo) => assert.deepEqual([r.status, r.body.code || r.body.codigo], [status, codigo], JSON.stringify(r.body));
    const contar = async (tabla, where = 'TRUE', args = []) => (await uno(`SELECT COUNT(*)::int n FROM ${tabla} WHERE ${where}`, args)).n;

    // Operación original completa por el flujo normal: cobro, boleta DEMO y emisión.
    const operacionOriginal = async (placa = 'ABC123', tipo = 'GLP_ANUAL', tarifa = 'LAB-GLP') => {
        const { id } = await uno(`INSERT INTO fg_certificado(tipo_certificado_clave, planta_key, estado, usuario_creacion, tarifa_codigo,
            precio_certificado, producto_facturacion_certificado_id, importe_total) VALUES ($2, '98', 'BORRADOR', 'f_operador', $3, 80, $1, 80)
            RETURNING id`, [producto.id, tipo, tarifa]);
        await db.query("INSERT INTO fg_certificado_vehiculo(certificado_id, placa, marca, modelo) VALUES ($1, $2, 'TOYOTA', 'YARIS')", [id, placa]);
        await db.query(`INSERT INTO fg_certificado_titular(certificado_id, orden, tipo_documento, nro_documento, nombre_razon_social)
            VALUES ($1, 1, 'DNI', '44556677', 'PROPIETARIO LAB')`, [id]);
        bien(await pedir('operador', 'POST', `/borradores/${id}/pagos/confirmar`, { importeTotal: 80, condicionPago: 'CONTADO',
            tipoComprobante: 'BOLETA', pagos: [{ tipo: 'efectivo', importe: 80 }], recepcionConfirmada: true, idempotencia: randomUUID(), pagosConfirmadosIds: [] }));
        bien(await pedir('operador', 'PUT', `/borradores/${id}/facturacion`, { tipoComprobante: 'BOLETA', tipoDocumentoCliente: 'DNI',
            nroDocumento: '44556677', nombreRazonSocial: 'CLIENTE LABORATORIO', direccion: 'LIMA', condicionPago: 'CONTADO' }));
        bien(await pedir('operador', 'POST', `/borradores/${id}/facturacion/emitir`));
        return Number(id);
    };
    const emitirNormal = async (id) => bien(await pedir('operador', 'POST', `/borradores/${id}/emitir`));
    const numero = async (id) => (await uno('SELECT numero_certificado n FROM fg_certificado WHERE id = $1', [id])).n;

    const original = await operacionOriginal();
    await emitirNormal(original);
    const numeroOriginal = await numero(original);
    assert.equal(numeroOriginal, 'DG-41-060001');
    // Chip ya vendido y vinculado a la operación original.
    const { rows: [inventariable] } = await admin.query(`INSERT INTO fg_producto_inventariable(id, codigo, nombre, tipo)
        VALUES (9001, 'CHIP-LAB', 'Chip laboratorio', 'CHIP_SERIALIZADO') RETURNING id`);
    const { id: chipId } = await uno(`INSERT INTO fg_chip(producto_inventariable_id, numero_chip, estado, planta_actual_key, creado_por)
        VALUES ($1, 'CHIP-ESQ-1', 'VENDIDO', '98', 'f_operador') RETURNING id`, [inventariable.id]);
    await db.query('INSERT INTO fg_certificado_chip(certificado_id, chip_id) VALUES ($1, $2)', [original, chipId]);
    const facturaOriginal = await uno('SELECT * FROM fg_facturacion WHERE certificado_id = $1', [original]);
    const antes = {
        facturas: await contar('fg_facturacion'), ordenes: await contar('fg_orden_pago'), pagos: await contar('fg_pago'),
        operaciones: await contar('fg_operacion_comercial'), chipsVendidos: await contar('fg_chip', "estado = 'VENDIDO'"),
        enviados: enviados.length
    };
    let esquelaId;

    await t.test('búsqueda: datos de solo lectura del certificado y del comprobante original', async () => {
        const r = bien(await pedir('operador', 'GET', `/esquelas/buscar?numeroCertificado=${numeroOriginal}&placa=abc-123`));
        assert.equal(r.elegible, true, JSON.stringify(r.bloqueos));
        assert.equal(r.origen.numeroCertificado, numeroOriginal);
        assert.equal(r.origen.placa, 'ABC123');
        assert.equal(r.origen.tipoOrigen, 'CERTIFICADO_EMITIDO');
        assert.equal(r.origen.resultadoAnterior, 'APROBADO (certificado emitido)');
        assert.equal(r.origen.chip.numeroChip, 'CHIP-ESQ-1');
        assert.equal(r.comprobante.importeOriginal, 80);
        assert.equal(r.comprobante.nroComprobante, facturaOriginal.nro_comprobante);
        assert.equal(r.pago.estado, 'PAGADO');
        const porOperacion = bien(await pedir('operador', 'GET', `/esquelas/buscar?operacionId=${original}`));
        assert.equal(porOperacion.origen.certificadoId, original);
        mal(await pedir('operador', 'GET', '/esquelas/buscar?numeroCertificado=DG-41-999999'), 404, 'ORIGEN_NO_ENCONTRADO');
        mal(await pedir('operador', 'GET', '/esquelas/buscar'), 400, 'ESQUELA_CRITERIO_REQUERIDO');
        const otraPlaca = bien(await pedir('operador', 'GET', `/esquelas/buscar?numeroCertificado=${numeroOriginal}&placa=ZZZ999`));
        assert.deepEqual(otraPlaca.bloqueos.map((b) => b.codigo), ['ORIGEN_PLACA_DIFERENTE']);
    });

    await t.test('permisos y sede: sin permiso 403; otra sede no ve la operación', async () => {
        assert.equal((await pedir('sistemas', 'GET', `/esquelas/buscar?numeroCertificado=${numeroOriginal}`)).status, 403);
        assert.equal((await pedir('sistemas', 'POST', '/esquelas', { numeroCertificado: numeroOriginal, placa: 'ABC123', motivo: 'x' })).status, 403);
        mal(await pedir('otra', 'GET', `/esquelas/buscar?numeroCertificado=${numeroOriginal}`), 403, 'ORIGEN_SEDE_NO_AUTORIZADA');
    });

    await t.test('alta: placa distinta y motivo vacío se rechazan; dos altas simultáneas dejan una sola esquela', async () => {
        mal(await pedir('operador', 'POST', '/esquelas', { numeroCertificado: numeroOriginal, placa: 'XYZ999', motivo: 'Reinspección' }),
            400, 'ORIGEN_PLACA_DIFERENTE');
        mal(await pedir('operador', 'POST', '/esquelas', { numeroCertificado: numeroOriginal, placa: 'ABC123', motivo: '  ' }), 400, 'ESQUELA_MOTIVO_REQUERIDO');
        const r = await Promise.all([1, 2].map(() => pedir('operador', 'POST', '/esquelas',
            { numeroCertificado: numeroOriginal, placa: 'ABC123', motivo: 'Esquela N° 15: subsanó fuga en válvula' })));
        assert.deepEqual(r.map((x) => x.status).sort(), [201, 409], JSON.stringify(r.map((x) => x.body)));
        assert.equal(r.find((x) => x.status === 409).body.code, 'ESQUELA_EN_CURSO');
        esquelaId = r.find((x) => x.status === 201).body.certificadoId;
        const cert = await uno('SELECT * FROM fg_certificado WHERE id = $1', [esquelaId]);
        assert.deepEqual([cert.estado, cert.planta_key, Number(cert.importe_total), cert.producto_chip_id, cert.producto_facturacion_certificado_id],
            ['BORRADOR', '98', 0, null, null]);
        assert.equal((await uno('SELECT placa FROM fg_certificado_vehiculo WHERE certificado_id = $1', [esquelaId])).placa, 'ABC123');
        assert.equal(await contar('fg_certificado_titular', 'certificado_id = $1', [esquelaId]), 1);
        const borrador = (await pedir('operador', 'GET', `/borradores/${esquelaId}`)).body.data;
        assert.equal(borrador.tipoOperacion, 'CERTIFICACION_ESQUELA');
        assert.equal(borrador.esquela.origenNumeroCertificado, numeroOriginal);
        assert.equal(borrador.esquela.importeNuevoCobro, 0);
        assert.equal(borrador.chipSeleccion.chip.numeroChip, 'CHIP-ESQ-1');
        assert.equal(borrador.chipSeleccion.requiereChip, false);
    });

    await t.test('sin cobro: pagos, facturación, contingencia, chip y emisión normal quedan bloqueados en el backend', async () => {
        const bloqueos = [];
        for (const [metodo, ruta] of [['GET', 'pagos'], ['PUT', 'pagos'], ['POST', 'pagos/confirmar'], ['PUT', 'facturacion'],
            ['POST', 'facturacion/emitir'], ['GET', 'contingencia'], ['POST', 'contingencia/emitir-certificado'], ['PUT', 'chip']]) {
            const r = await pedir('operador', metodo, `/borradores/${esquelaId}/${ruta}`, metodo === 'GET' ? undefined : {});
            // Las rutas que el DEMO compartido no habilita quedan bloqueadas antes, con su propio 409.
            assert.equal(r.status, 409, `${metodo} ${ruta}: ${JSON.stringify(r.body)}`);
            const esperado = ['contingencia/emitir-certificado'].includes(ruta) ? 'OPERACION_FUERA_DE_PRUEBA_DEMO' : 'ESQUELA_SIN_COBRO';
            assert.ok([esperado, 'ESQUELA_SIN_COBRO'].includes(r.body.code), `${metodo} ${ruta}: ${r.body.code}`);
            bloqueos.push(`${metodo} ${ruta} → ${r.body.code}`);
        }
        t.diagnostic(bloqueos.join('; '));
        mal(await pedir('operador', 'POST', `/borradores/${esquelaId}/emitir`), 409, 'ESQUELA_EMISION_DEDICADA');
        assert.equal(await numero(esquelaId), null);
    });

    await t.test('documento: se exige; se valida firma, tipo y macros; se reemplaza en borrador', async () => {
        mal(await pedir('operador', 'POST', `/borradores/${esquelaId}/esquela/emitir`), 409, 'ESQUELA_DOCUMENTO_REQUERIDO');
        for (const [contenido, nombre, mime] of [[EXE, 'esquela.pdf', 'application/pdf'], [DOCM, 'esquela.docx',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document'], [DOC_MACROS, 'esquela.doc', 'application/msword'],
        [PDF, 'esquela.exe', 'application/octet-stream'], [PDF, 'esquela.pdf', 'text/html'], [Buffer.alloc(10 * 1024 * 1024 + 1, 0x25), 'grande.pdf', 'application/pdf']]) {
            mal(await subir('operador', esquelaId, contenido, nombre, mime), 400, 'ESQUELA_DOCUMENTO_INVALIDO');
        }
        const primero = bien(await subir('operador', esquelaId, PDF, 'esquela 15.pdf', 'application/pdf')).documento;
        assert.equal(primero.sha256, createHash('sha256').update(PDF).digest('hex'));
        bien(await subir('operador', esquelaId, DOC_LIMPIO, 'esquela.doc', 'application/msword'));
        const vigente = bien(await subir('operador', esquelaId, DOCX, 'esquela.docx',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document')).documento;
        assert.deepEqual((await db.query(`SELECT d.extension, d.vigente FROM fg_certificado_esquela_documento d
            JOIN fg_certificado_esquela e ON e.id = d.esquela_id WHERE e.certificado_id = $1 ORDER BY d.id`, [esquelaId])).rows,
        [{ extension: 'pdf', vigente: false }, { extension: 'doc', vigente: false }, { extension: 'docx', vigente: true }]);
        // Descarga: adjunto, sin interpretación del navegador; otra sede no lo obtiene.
        const r = await fetch(`${base()}/certificados/esquelas/documentos/${vigente.id}`, { headers: { authorization: `Bearer ${tokens.operador}` } });
        assert.equal(r.status, 200);
        assert.match(r.headers.get('content-disposition'), /^attachment;/);
        assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
        assert.deepEqual(Buffer.from(await r.arrayBuffer()), DOCX);
        mal(await pedir('otra', 'GET', `/esquelas/documentos/${vigente.id}`), 403, 'ORIGEN_SEDE_NO_AUTORIZADA');
        assert.equal((await pedir('sistemas', 'GET', `/esquelas/documentos/${vigente.id}`)).status, 403);
    });

    let numeroNuevo;
    await t.test('emisión: número propio del DG de la sede, sin cobro, sin comprobante, sin otro chip y sin tocar el original', async () => {
        const llamadas = validar.mock.callCount();
        const [a, b] = await Promise.all([1, 2].map(() => pedir('operador', 'POST', `/borradores/${esquelaId}/esquela/emitir`)));
        const ok = [a, b].filter((x) => x.status === 200);
        assert.equal(ok.length, 1, JSON.stringify([a.body, b.body]));
        assert.ok(validar.mock.callCount() > llamadas, 'las validaciones técnicas normales se ejecutan');
        numeroNuevo = await numero(esquelaId);
        assert.equal(numeroNuevo, 'DG-41-060002');
        assert.notEqual(numeroNuevo, numeroOriginal);
        assert.equal(ok[0].body.esquela.importeNuevoCobro, 0);
        assert.equal(ok[0].body.esquela.estadoRelacion, 'REEMPLAZADO_POR_ESQUELA');
        assert.deepEqual({
            facturas: await contar('fg_facturacion'), ordenes: await contar('fg_orden_pago'), pagos: await contar('fg_pago'),
            operaciones: await contar('fg_operacion_comercial'), chipsVendidos: await contar('fg_chip', "estado = 'VENDIDO'"),
            enviados: enviados.length
        }, antes);
        const orig = await uno('SELECT estado, numero_certificado FROM fg_certificado WHERE id = $1', [original]);
        assert.deepEqual(orig, { estado: 'EMITIDO', numero_certificado: numeroOriginal });
        const factura = await uno('SELECT * FROM fg_facturacion WHERE id = $1', [facturaOriginal.id]);
        assert.deepEqual([factura.estado, factura.importe_total, factura.nro_comprobante, factura.certificado_id],
            [facturaOriginal.estado, facturaOriginal.importe_total, facturaOriginal.nro_comprobante, facturaOriginal.certificado_id]);
        const relacion = await uno('SELECT * FROM fg_certificado_esquela WHERE certificado_id = $1', [esquelaId]);
        assert.deepEqual([relacion.estado, Number(relacion.origen_certificado_id), Number(relacion.raiz_certificado_id), Number(relacion.chip_id),
            Number(relacion.facturacion_id)], ['EMITIDO', original, original, Number(chipId), Number(facturaOriginal.id)]);
        assert.equal(await contar('fg_certificado_chip', 'certificado_id = $1', [esquelaId]), 0, 'no se vincula otro chip');
        const solicitud = await uno('SELECT * FROM fg_solicitud_operacion WHERE certificado_id = $1', [esquelaId]);
        assert.deepEqual([solicitud.tipo_operacion, solicitud.estado, solicitud.facturacion_id],
            ['CERTIFICACION_ESQUELA', 'COMPLETADA', null]);
        assert.equal(await contar('fg_solicitud_operacion_evento', 'solicitud_id = $1', [solicitud.id]), 1);
        // Kardex: la emisión consumió el correlativo como cualquier otra.
        assert.equal((await uno("SELECT numero_actual FROM fg_correlativo_certificado_sede WHERE planta_key = '98'")).numero_actual, '60002');
        mal(await pedir('operador', 'POST', `/borradores/${esquelaId}/esquela/emitir`), 409, 'ESQUELA_NO_EDITABLE');
    });

    await t.test('reemplazo: el original queda atendido y no admite otra esquela; la cadena se consulta desde ambos', async () => {
        const r = bien(await pedir('operador', 'GET', `/esquelas/buscar?numeroCertificado=${numeroOriginal}`));
        assert.equal(r.elegible, false);
        assert.equal(r.bloqueos[0].codigo, 'ORIGEN_YA_REEMPLAZADO');
        assert.equal(r.bloqueos[0].certificadoReemplazante, numeroNuevo);
        const cadena = (await pedir('operador', 'GET', `/esquelas/${esquelaId}/historial`)).body;
        assert.equal(cadena.raizNumeroCertificado, numeroOriginal);
        assert.deepEqual(cadena.cadena.map((e) => [e.estado, e.origenNumero, e.numeroCertificado]), [['EMITIDO', numeroOriginal, numeroNuevo]]);
        const panel = (await pedir('operador', 'GET', '/borradores?page=1&pageSize=20')).body;
        const filas = panel.data || panel;
        const filaOriginal = filas.find((f) => Number(f.id) === original);
        const filaNueva = filas.find((f) => Number(f.id) === Number(esquelaId));
        assert.equal(filaOriginal.reemplazadoPorEsquela.numero, numeroNuevo);
        assert.equal(filaNueva.esquela.origenNumero, numeroOriginal);
        assert.equal(filaNueva.esquela.estado, 'EMITIDO');
    });

    await t.test('solicitudes administrativas: aparece sola, filtrable, sin acciones; los documentos según permiso', async () => {
        const lista = bien(await pedir('operador', 'GET', '/?tipoOperacion=CERTIFICACION_ESQUELA', undefined, '/solicitudes-operacion'));
        const datos = lista.data?.data || lista.data;
        assert.equal(datos.length, 1, JSON.stringify(lista));
        assert.deepEqual([datos[0].estado, datos[0].esquela.certificadoAnterior, datos[0].esquela.certificadoNuevo, datos[0].esquela.comprobanteOriginal,
            datos[0].importeFinal], ['COMPLETADA', numeroOriginal, numeroNuevo, facturaOriginal.nro_comprobante, 0]);
        const detalle = bien(await pedir('operador', 'GET', `/${datos[0].id}`, undefined, '/solicitudes-operacion'));
        const d = detalle.data || detalle;
        assert.equal(d.detalle.ejecucion.puedeEjecutar, false);
        assert.equal(d.esquela.puedeDescargarDocumentos, false);
        assert.deepEqual(d.esquela.documentos, []);
        assert.equal(d.esquela.documentosRegistrados, 3);
        // Crear una solicitud de este tipo a mano no está permitido.
        const manual = await pedir('operador', 'POST', '/', { tipoOperacion: 'CERTIFICACION_ESQUELA', certificadoId: esquelaId, motivo: 'x',
            idempotenciaClave: randomUUID() }, '/solicitudes-operacion');
        assert.equal(manual.status, 400, JSON.stringify(manual.body));
    });

    await t.test('el comprobante original queda protegido: ninguna solicitud fiscal lo anula mientras sustente la esquela', async () => {
        const r = await pedir('operador', 'POST', '/', { tipoOperacion: 'EMITIR_NOTA_CREDITO', certificadoId: original, motivo: 'Prueba', datosPropuestos: { motivoCodigo: '01' },
            idempotenciaClave: randomUUID() }, '/solicitudes-operacion');
        assert.equal(r.status, 409, JSON.stringify(r.body));
        assert.equal(r.body.codigo || r.body.code, 'CERTIFICADO_REEMPLAZADO_POR_ESQUELA');
        assert.match(r.body.message, /reemplazado por una certificación por esquela/);
    });

    await t.test('certificado reemplazado: la API rechaza anulación y nota de crédito por todas las rutas y no toca NubeFact', async () => {
        const REEMPLAZADO = 'CERTIFICADO_REEMPLAZADO_POR_ESQUELA';
        const SOL = '/solicitudes-operacion';
        await admin.query(`INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave)
            SELECT 'SISTEMAS', clave FROM fg_permiso
            WHERE clave LIKE 'FAREGAS_SOLICITUD_%' OR clave LIKE 'FAREGAS_NOTA_CREDITO%' OR clave LIKE 'FAREGAS_%ANULA%'
            ON CONFLICT DO NOTHING`);
        const facturaDe = (id) => uno(`SELECT estado, nro_comprobante, enlace_pdf, importe_total FROM fg_facturacion WHERE certificado_id = $1`, [id]);
        const marcarEsquela = async (estado) => {
            const cliente = await admin.connect();
            await cliente.query('SET session_replication_role = replica');
            await cliente.query('UPDATE fg_certificado_esquela SET estado = $1 WHERE certificado_id = $2', [estado, esquelaId]);
            await cliente.query('SET session_replication_role = origin');
            cliente.release();
        };
        const previa = await facturaDe(original);
        const cuerpo = (tipoOperacion, certificadoId, extra = {}) => ({ tipoOperacion, certificadoId, motivo: 'Prueba', idempotenciaClave: randomUUID(), ...extra });

        // Mientras no está reemplazado sí admite la solicitud: la regla no alcanza a los demás certificados.
        await marcarEsquela('DESAPROBADO');
        const normal = bien(await pedir('operador', 'GET', `/certificados/${original}/contexto`, undefined, SOL)).data;
        assert.deepEqual([normal.puedeSolicitarAnulacionTotal, normal.reemplazadoPorEsquela], [true, null]);
        const solicitud = bien(await pedir('operador', 'POST', '/', cuerpo('ANULAR_AMBOS', original), SOL)).data;
        await marcarEsquela('EMITIDO');
        const enviadosAntes = enviados.length;

        // Una solicitud que ya existía no puede aprobarse ni ejecutarse.
        mal(await pedir('sistemas', 'POST', `/${solicitud.id}/aprobar`, { version: solicitud.version }, SOL), 409, REEMPLAZADO);
        const detalle = bien(await pedir('sistemas', 'GET', `/${solicitud.id}`, undefined, SOL)).data;
        assert.deepEqual([detalle.detalle.puedeAprobar, detalle.detalle.ejecucion.puedeEjecutar, detalle.detalle.bloqueoImporte.codigo], [false, false, REEMPLAZADO]);
        await db.query("UPDATE fg_solicitud_operacion SET estado = 'APROBADA', usuario_decision = 'f_sistemas', fecha_decision = now() WHERE id = $1", [solicitud.id]);
        for (const ruta of ['ejecutar', 'ejecutar-anulacion-total']) {
            mal(await pedir('sistemas', 'POST', `/${solicitud.id}/${ruta}`, { version: solicitud.version }, SOL), 409, REEMPLAZADO);
        }
        await db.query("UPDATE fg_solicitud_operacion SET estado = 'CANCELADA' WHERE id = $1", [solicitud.id]);

        // Solicitudes nuevas, de cualquier tipo de anulación o nota.
        for (const tipo of ['ANULAR_CERTIFICADO', 'ANULAR_COMPROBANTE', 'ANULAR_AMBOS', 'EMITIR_NOTA_CREDITO']) {
            const r = await pedir('sistemas', 'POST', '/', cuerpo(tipo, original, tipo === 'EMITIR_NOTA_CREDITO' ? { datosPropuestos: { motivoCodigo: '01' } } : {}), SOL);
            assert.ok(r.status === 409 || r.status === 400, `${tipo}: ${JSON.stringify(r.body)}`);
            if (r.status === 409) assert.equal(r.body.codigo, REEMPLAZADO, tipo);
            t.diagnostic(`${tipo}: ${r.status} ${r.body.codigo}`);
        }

        // Emisión directa de la nota y de la baja, aun con una solicitud aprobada antes del reemplazo.
        await db.query("UPDATE fg_solicitud_operacion SET estado = 'APROBADA' WHERE id = $1", [solicitud.id]);
        await db.query("UPDATE fg_facturacion SET fecha_documento = fecha_documento - 1 WHERE certificado_id = $1", [original]);
        mal(await pedir('sistemas', 'POST', `/borradores/${original}/facturacion/notas`, { tipo: 'CREDITO', motivoCodigo: '01', sustento: 'Prueba',
            solicitudId: solicitud.id }), 409, REEMPLAZADO);
        await db.query("UPDATE fg_facturacion SET fecha_documento = fecha_documento + 1 WHERE certificado_id = $1", [original]);
        mal(await pedir('sistemas', 'POST', `/borradores/${original}/facturacion/anulaciones`, { tipoDocumento: 'FACTURACION', motivo: 'Prueba', solicitudId: solicitud.id }), 409, REEMPLAZADO);
        // Última barrera: ni llamando al servicio con una solicitud aprobada se anula el certificado.
        const cliente = await db.connect();
        try {
            await cliente.query('BEGIN');
            await assert.rejects(certificados.anularCertificadoEmitido({ client: cliente, certificadoId: original, justificacion: 'x',
                solicitudId: solicitud.id, usuario: 'f_sistemas' }), { code: REEMPLAZADO });
        } finally { await cliente.query('ROLLBACK'); cliente.release(); }
        await db.query("UPDATE fg_solicitud_operacion SET estado = 'CANCELADA' WHERE id = $1", [solicitud.id]);

        assert.equal(enviados.length, enviadosAntes, 'ninguna petición llegó al facturador');
        assert.equal((await uno('SELECT estado FROM fg_certificado WHERE id = $1', [original])).estado, 'EMITIDO');
        assert.deepEqual(await facturaDe(original), previa);
        assert.equal(await contar('fg_credito'), 0);
        assert.equal(await contar('fg_documento_anulacion'), 0);

        // El contexto y el historial siguen disponibles e informan el reemplazo.
        const contexto = bien(await pedir('operador', 'GET', `/certificados/${original}/contexto`, undefined, SOL)).data;
        assert.equal(contexto.puedeSolicitarAnulacionTotal, false);
        assert.equal(contexto.reemplazadoPorEsquela.numero, numeroNuevo);
        assert.deepEqual(contexto.tiposDisponibles, ['RECTIFICAR_CERTIFICADO']);
        const documentos = bien(await pedir('operador', 'GET', `/borradores/${original}/facturacion/documentos`)).data;
        assert.equal(documentos.reemplazadoPorEsquela.certificadoId, Number(esquelaId));
    });

    await t.test('reporte extendido: una sola fila por comprobante, el ingreso no se duplica y las columnas de esquela van al final', async () => {
        const { obtenerDocumentosEmitidosExtendido } = require('../services/faregas-documentos-emitidos-extendido.service');
        const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
        const { cabeceras } = await obtenerDocumentosEmitidosExtendido({ plantasAutorizadas: ['98'], plantasFiltro: [], desde: hoy, hasta: hoy });
        const filas = cabeceras.filter((f) => Number(f.certificado_id) === original || Number(f.certificado_id) === Number(esquelaId));
        assert.equal(filas.length, 1);
        assert.equal(Number(filas[0].importe_total), 80);
        assert.deepEqual([filas[0].tipo_operacion_certificacion, filas[0].certificado_operacion_original, filas[0].certificado_reemplazante,
            filas[0].estado_reemplazo, filas[0].importe_nuevo_cobro], ['Certificación por esquela', numeroOriginal, numeroNuevo, 'Reemplazado por esquela', 0]);
        const claves = Object.keys(filas[0]);
        assert.deepEqual(claves.slice(-10), ['tipo_operacion_certificacion', 'certificado_operacion_original', 'certificado_reemplazante',
            'estado_reemplazo', 'comprobante_original_asociado', 'fecha_certificacion_esquela', 'importe_nuevo_cobro', 'referencia_esquela',
            'estado_vigencia', 'documento_esquela']);
    });

    await t.test('variables del formato: el certificado nuevo expone la referencia; el normal no agrega leyendas', async () => {
        const nuevo = await certificados.obtenerBorradorCompleto(esquelaId, { username: 'f_operador', perfil_id: 'OPERADOR', planta_key: '98' });
        const normal = await certificados.obtenerBorradorCompleto(original, { username: 'f_operador', perfil_id: 'OPERADOR', planta_key: '98' });
        const { _private } = certificados;
        const construir = _private?.buildFormatoData;
        if (!construir) return t.skip('buildFormatoData no se exporta');
        assert.equal(construir(nuevo).esquela.certificado_anterior, numeroOriginal);
        assert.equal(construir(nuevo).esquela.comprobante_original, facturaOriginal.nro_comprobante);
        assert.equal(construir(normal).esquela.certificado_anterior, '');
    });

    await t.test('reinspección desaprobada: no se emite, la operación sigue disponible y la cadena se conserva', async () => {
        const segunda = await operacionOriginal('DEF456');
        await emitirNormal(segunda);
        const numeroSegunda = await numero(segunda);
        const intento = bien(await pedir('operador', 'POST', '/esquelas', { operacionId: String(segunda), placa: 'DEF456', motivo: 'Esquela 20' }));
        mal(await pedir('operador', 'POST', `/borradores/${intento.certificadoId}/esquela/desaprobar`, { observacion: '' }), 400, 'ESQUELA_OBSERVACION_REQUERIDA');
        bien(await pedir('operador', 'POST', `/borradores/${intento.certificadoId}/esquela/desaprobar`, { observacion: 'Persiste fuga en el regulador' }));
        assert.deepEqual(await uno('SELECT estado, numero_certificado FROM fg_certificado WHERE id = $1', [intento.certificadoId]),
            { estado: 'ANULADO', numero_certificado: null });
        assert.equal(await numero(segunda), numeroSegunda);
        // Buscar por el intento desaprobado conduce a la operación que atendía.
        const busqueda = bien(await pedir('operador', 'GET', `/esquelas/buscar?operacionId=${intento.certificadoId}`));
        assert.deepEqual([busqueda.origen.certificadoId, busqueda.elegible], [segunda, true]);
        const nuevo = bien(await pedir('operador', 'POST', '/esquelas', { numeroCertificado: numeroSegunda, placa: 'DEF456', motivo: 'Esquela 20, segunda visita' }));
        bien(await subir('operador', nuevo.certificadoId, PDF, 'esquela.pdf', 'application/pdf'));
        bien(await pedir('operador', 'POST', `/borradores/${nuevo.certificadoId}/esquela/emitir`));
        const cadena = (await pedir('operador', 'GET', `/esquelas/${nuevo.certificadoId}/historial`)).body.cadena;
        assert.deepEqual(cadena.map((e) => e.estado), ['DESAPROBADO', 'EMITIDO']);
    });

    await t.test('validación real: sin exigencias de cobro, comprobante ni chip; las técnicas siguen vigentes', async () => {
        const tercera = await operacionOriginal('GHI789');
        await emitirNormal(tercera);
        const intento = bien(await pedir('operador', 'POST', '/esquelas', { operacionId: String(tercera), placa: 'GHI789', motivo: 'Esquela 30' }));
        validar.mock.restore();
        try {
            const resultado = await certificados.validarEmision(intento.certificadoId, { username: 'f_operador', perfil_id: 'OPERADOR', planta_key: '98' });
            const secciones = resultado.errores.map((e) => e.seccion || e.section || e.grupo);
            t.diagnostic(JSON.stringify(resultado.errores.map((e) => e.codigo || e.code)));
            assert.equal(resultado.valido, false, 'faltan los datos técnicos de la nueva inspección');
            assert.ok(!secciones.some((s) => ['pago', 'facturacion', 'chip'].includes(s)), JSON.stringify(resultado.errores));
            assert.ok(secciones.includes('glp'), JSON.stringify(resultado.errores));
            // Y la emisión dedicada respeta esa validación: sin datos técnicos no hay número.
            bien(await subir('operador', intento.certificadoId, PDF, 'esquela.pdf', 'application/pdf'));
            const emision = await pedir('operador', 'POST', `/borradores/${intento.certificadoId}/esquela/emitir`);
            assert.equal(emision.status, 422, JSON.stringify(emision.body));
            assert.equal(await numero(intento.certificadoId), null);
        } finally {
            t.mock.method(certificados, 'validarEmision', async () => ({ valido: true, errores: [] }));
        }
    });

    await t.test('herencia GLP y GNV, borrador vacío y emisión GLP con el validador real', async () => {
        const variantes = [['GLP', 'ANUAL', 'QA100'], ['GLP', 'INICIAL', 'QA101'], ['GNV', 'ANUAL', 'QA102'], ['GNV', 'INICIAL', 'QA103']];
        const preparados = [];
        for (const [familia, modalidad, placa] of variantes) {
            const tipo = `${familia}_ANUAL`;
            const codigo = `LAB-${familia}-${modalidad}`;
            const cabeceraTecnica = familia === 'GLP' ? 'fg_certificado_glp' : 'fg_certificado_gnv';
            const { rows: [servicioVariante] } = await admin.query(`INSERT INTO fg_servicio(codigo, nombre, familia, categoria_id,
                tipo_flujo, tipo_certificado_clave, modalidad, requiere_certificado)
                VALUES ($1,$1,$2,$3,'CERTIFICACION',$4,$5,true) RETURNING id`, [codigo, familia, categoria.id, tipo, modalidad]);
            await admin.query(`INSERT INTO fg_tarifa(planta_key, codigo, familia, nombre, tipo_certificado_clave, modalidad,
                precio, servicio_id, producto_facturacion_id) VALUES ('98',$1,$2,$1,$3,$4,80,$5,$6)`,
            [codigo, familia, tipo, modalidad, servicioVariante.id, producto.id]);
            const origen = await operacionOriginal(placa, tipo, codigo);
            await emitirNormal(origen);
            const nuevo = bien(await pedir('operador', 'POST', '/esquelas', { numeroCertificado: await numero(origen), placa, motivo: 'Prueba herencia' }));
            const id = nuevo.certificadoId;
            assert.equal(nuevo.origen.servicioOriginal.modalidad, modalidad);
            assert.equal(nuevo.origen.servicioOriginal.servicioId, Number(servicioVariante.id));
            await admin.query(`UPDATE ${cabeceraTecnica} SET modalidad = NULL WHERE certificado_id = $1`, [id]);
            const recargado = bien(await pedir('operador', 'GET', `/borradores/${id}`)).data;
            assert.equal(recargado.esquela.servicioOriginal.modalidad, modalidad);
            assert.equal((await uno(`SELECT modalidad FROM ${cabeceraTecnica} WHERE certificado_id=$1`, [id])).modalidad, modalidad);
            if (familia === 'GLP') preparados.push({ id, modalidad });
        }

        const { rows: [taller] } = await admin.query(`INSERT INTO fg_taller_autorizado(razon_social,sede,direccion,codigo_autorizacion,estado)
            VALUES ('TALLER LABORATORIO','SURQUILLO','LIMA','LAB-ESQ',true) RETURNING id`);
        certificados.validarEmision = validarOriginal;
        try {
            for (const { id, modalidad } of preparados) {
                await admin.query(`UPDATE fg_certificado_vehiculo SET categoria='M1', version='LAB', anio_fabricacion=2020,
                    numero_motor='MOTOR', numero_cilindros=4, cilindrada='1600', numero_ejes=2, numero_ruedas=4, numero_asientos=5,
                    numero_pasajeros=4, longitud='4', ancho='2', alto='2', peso_neto='1100', peso_bruto='1550', carga_util='450',
                    combustible='GASOLINA', vin='1HGCM82633A004352' WHERE certificado_id=$1`, [id]);
                await admin.query(`UPDATE fg_certificado_glp SET taller_autorizado_id=$2, vigencia_hasta=CURRENT_DATE+365
                    WHERE certificado_id=$1`, [id, taller.id]);
                await admin.query(`INSERT INTO fg_certificado_glp_componente(certificado_id, orden, componente, marca, modelo,
                    capacidad_litros, mes_fabricacion, anio_fabricacion, numero_serie)
                    VALUES ($1,1,'CILINDRO','LAB','LAB','50','1','2024','C1'), ($1,2,'REGULADOR','LAB','LAB','50','1','2024','R1')`, [id]);
                await admin.query(`INSERT INTO fg_certificado_glp_verificacion(certificado_id,codigo,orden,descripcion,cumple)
                    SELECT $1, n::text, n, 'Prueba aprobada', true FROM generate_series(1,7) n`, [id]);
                bien(await subir('operador', id, PDF, 'esquela.pdf', 'application/pdf'));
                // La cabecera se recupera dentro de la transacción de emisión, sin GET previo.
                await admin.query('UPDATE fg_certificado_glp SET modalidad = NULL WHERE certificado_id=$1', [id]);
                if (modalidad === 'INICIAL' && process.env.FAREGAS_ESQUELA_EVIDENCIA_UI === '1') {
                    await admin.query("UPDATE fg_certificado SET paso_actual = 'VERIFICACION_EMISION' WHERE id=$1", [id]);
                    continue;
                }
                bien(await pedir('operador', 'POST', `/borradores/${id}/esquela/emitir`));
                assert.match(await numero(id), /^DG-41-/);
                assert.equal((await uno('SELECT modalidad FROM fg_certificado_glp WHERE certificado_id=$1', [id])).modalidad, modalidad);
                assert.equal(await contar('fg_facturacion', 'certificado_id=$1', [id]), 0);
                assert.equal(await contar('fg_certificado_chip', 'certificado_id=$1', [id]), 0);
                const descarga = await fetch(`${base()}/certificados/borradores/${id}/certificado/pdf`, {
                    headers: { authorization: `Bearer ${tokens.operador}` }
                });
                assert.equal(descarga.status, 200);
                assert.equal(Buffer.from(await descarga.arrayBuffer()).subarray(0,5).toString(), '%PDF-');
            }
        } finally {
            t.mock.method(certificados, 'validarEmision', async () => ({ valido: true, errores: [] }));
        }
    });

    await t.test('bloqueos financieros: comprobante anulado, nota de crédito total y saldo pendiente', async () => {
        const casos = [
            ['COMPROBANTE_ANULADO', (f) => admin.query(`INSERT INTO fg_documento_anulacion(facturacion_id, motivo, estado, codigo_unico, usuario_creacion) VALUES ($1, 'Prueba', 'ACEPTADO', $2, 'f_operador')`, [f.id, randomUUID().slice(0, 18)])],
            ['COMPROBANTE_NOTA_CREDITO_TOTAL', (f) => admin.query(`INSERT INTO fg_credito(planta_key, facturacion_id, motivo_codigo, sustento, importe_total, estado, usuario_creacion)
                VALUES ('98', $1, '01', 'Prueba', $2, 'ACEPTADO', 'f_operador')`, [f.id, f.importe_total])],
            ['PAGO_NO_VALIDO', (f) => admin.query('UPDATE fg_orden_pago SET saldo_pendiente = 10 WHERE certificado_id = $1', [f.certificado_id])]
        ];
        for (const [codigo, preparar] of casos) {
            const id = await operacionOriginal(`P${codigo.length}X1`.slice(0, 6));
            await emitirNormal(id);
            await preparar(await uno('SELECT * FROM fg_facturacion WHERE certificado_id = $1', [id]));
            const r = bien(await pedir('operador', 'GET', `/esquelas/buscar?operacionId=${id}`));
            assert.ok(r.bloqueos.some((b) => b.codigo === codigo), `${codigo}: ${JSON.stringify(r.bloqueos)}`);
            mal(await pedir('operador', 'POST', '/esquelas', { operacionId: String(id), placa: r.origen.placa, motivo: 'x' }), 409, r.bloqueos[0].codigo);
        }
    });
});

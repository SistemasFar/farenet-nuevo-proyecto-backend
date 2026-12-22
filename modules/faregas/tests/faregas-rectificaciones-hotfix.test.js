const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

// Comprueba la regla anterior (la rectificación conservaba el número DG) sobre un esquema sin las migraciones 016 y 017.
// La regla vigente, con número nuevo, se prueba en faregas-correcciones-integrales-http-pg17.test.js.
const habilitado = process.env.FAREGAS_RECTIFICACION_LAB === 'true';

test('rectificación de certificados con PostgreSQL y PDFs, sin servicios fiscales', { skip: !habilitado }, async (t) => {
    const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'faregas-rectificacion-pdfs-'));
    const esquema = `rect_${randomUUID().replaceAll('-', '')}`;
    const conexion = {
        host: '127.0.0.1', port: 45791, database: 'postgres', user: 'rectificacion_lab',
        options: `-c search_path=${esquema}`, connectionTimeoutMillis: 3000
    };
    const pool = new Pool(conexion);
    t.after(async () => { await pool.end(); });
    process.env.FAREGAS_RECTIFICACION_PDF_PATH = carpeta;
    process.env.NUBEFACT_ENABLED = 'false';
    const reemplazar = (modulo, exports) => {
        const id = require.resolve(modulo);
        const anterior = require.cache[id];
        require.cache[id] = { id, filename: id, loaded: true, exports };
        t.after(() => {
            if (anterior) require.cache[id] = anterior;
            else delete require.cache[id];
        });
    };
    reemplazar('../../../config/database', pool);
    let falloPdf = false;
    const certificados = require('../services/faregas-certificados.service');
    certificados.obtenerBorradorCompleto = async id => {
        const c = (await pool.query('SELECT *, fecha_emision::text AS emision FROM fg_certificado WHERE id=$1', [id])).rows[0];
        const vehiculo = (await pool.query('SELECT * FROM fg_certificado_vehiculo WHERE certificado_id=$1', [id])).rows[0];
        return {
            id, estado: c.estado, fechaEmision: c.emision, numeroCertificado: c.numero_certificado,
            tipo: { clave: c.tipo_certificado_clave }, vehiculo, titulares: [],
            formatoDatosSnapshot: c.formato_datos_snapshot || {},
            representacionHtmlEmitida: c.formato_datos_snapshot?.__representacion_html_emitida
        };
    };
    certificados.obtenerGLP = async id => ({
        glp: (await pool.query('SELECT *, vigencia_hasta::text AS vigencia_hasta FROM fg_certificado_glp WHERE certificado_id=$1', [id])).rows[0],
        componentes: (await pool.query('SELECT * FROM fg_certificado_glp_componente WHERE certificado_id=$1 ORDER BY orden', [id])).rows,
        verificaciones: []
    });
    certificados.obtenerGNV = async id => ({
        gnv: (await pool.query('SELECT *, vigencia_hasta::text AS vigencia_hasta FROM fg_certificado_gnv WHERE certificado_id=$1', [id])).rows[0],
        componentes: (await pool.query('SELECT * FROM fg_certificado_gnv_componente WHERE certificado_id=$1 ORDER BY orden', [id])).rows,
        verificaciones: []
    });
    certificados.obtenerConformidad = async id => ({
        conformidad: (await pool.query('SELECT * FROM fg_certificado_conformidad WHERE certificado_id=$1', [id])).rows[0]
    });
    const prepararHtml = certificados.previsualizarRectificacion;
    certificados.previsualizarRectificacion = async (...args) => falloPdf ? { html: '' } : prepararHtml(...args);
    const { ejecutarRectificacionDirecta } = require('../services/faregas-rectificaciones.service');
    const dump = fs.readFileSync(path.resolve(__dirname, '../../../database/MIGRACION_SCRIPT.sql'), 'utf8');
    const crearTecnica = (tabla) => {
        const ddl = dump.match(new RegExp(`^CREATE TABLE public\\.${tabla} \\(\\r?\\n[\\s\\S]*?^\\);$`, 'm'));
        assert.ok(ddl, tabla);
        return ddl[0].replace('public.', '');
    };
    await pool.query(`CREATE SCHEMA ${esquema}`);
    for (const tabla of [
        'fg_certificado_vehiculo', 'fg_certificado_glp', 'fg_certificado_glp_componente',
        'fg_certificado_glp_verificacion', 'fg_certificado_titular', 'fg_certificado_version',
        'fg_certificado_gnv', 'fg_certificado_gnv_componente', 'fg_certificado_gnv_verificacion',
        'fg_certificado_conformidad', 'fg_solicitud_operacion_evento'
    ]) await pool.query(crearTecnica(tabla));
    await pool.query(`
        ALTER TABLE fg_certificado_vehiculo ADD PRIMARY KEY (certificado_id);
        ALTER TABLE fg_certificado_glp ADD PRIMARY KEY (certificado_id);
        ALTER TABLE fg_certificado_gnv ADD PRIMARY KEY (certificado_id);
        ALTER TABLE fg_certificado_conformidad ADD PRIMARY KEY (certificado_id);
        ALTER TABLE fg_certificado_version ADD CONSTRAINT uq_fg_certificado_version_num UNIQUE (certificado_id, numero_version);
        CREATE UNIQUE INDEX uq_fg_cert_ver_unica_vigente ON fg_certificado_version (certificado_id) WHERE es_vigente;
        ALTER TABLE fg_certificado_version ALTER id ADD GENERATED BY DEFAULT AS IDENTITY;
        ALTER TABLE fg_certificado_glp_componente ALTER id ADD GENERATED BY DEFAULT AS IDENTITY;
        ALTER TABLE fg_certificado_glp_verificacion ALTER id ADD GENERATED BY DEFAULT AS IDENTITY;
        ALTER TABLE fg_certificado_gnv_componente ALTER id ADD GENERATED BY DEFAULT AS IDENTITY;
        ALTER TABLE fg_certificado_gnv_verificacion ALTER id ADD GENERATED BY DEFAULT AS IDENTITY;
        CREATE TABLE fg_usuario (username text, perfil_id text, estado boolean);
        CREATE TABLE fg_permiso (clave text, activo boolean);
        CREATE TABLE fg_perfil_permiso (perfil_clave text, permiso_clave text);
        CREATE TABLE fg_usuario_planta (usuario_username text, plantas_key text);
        CREATE TABLE fg_perfil_planta (planta_key text, perfil_clave text);
        CREATE TABLE fg_planta (key text, nombre text, empresa_key text, activo boolean);
        CREATE TABLE fg_empresa (key text, nombre text);
        CREATE TABLE fg_tipo_certificado (clave text, nombre text);
        CREATE TABLE fg_cliente (id int, tipo_documento text, nro_documento text, nombre_razon_social text);
        CREATE TABLE fg_certificado (id int PRIMARY KEY, tipo_certificado_clave text, numero_certificado text, cliente_id int,
          planta_key text, fecha_emision date, estado text, observaciones text, usuario_creacion text, fecha_creacion timestamptz,
          entidad_certificadora_nombre text, resolucion_directoral text, domicilio_fiscal text, telefono_certificadora text,
          lugar_emision text, tarifa_codigo text, formato_version_id int, formato_datos_snapshot jsonb,
          fecha_anulacion timestamptz, motivo_anulacion text, solicitud_anulacion_id int, usuario_modificacion text, fecha_modificacion timestamptz);
        CREATE TABLE fg_solicitud_operacion (id int, tipo_operacion text, estado varchar, usuario_solicitante text, fecha_solicitud timestamptz, certificado_id int);
        CREATE TABLE fg_certificado_chip (chip_id int, certificado_id int, fecha_asociacion timestamptz);
        CREATE TABLE fg_chip (id int, numero_chip text, estado text, producto_inventariable_id int);
        CREATE TABLE fg_facturacion (id int, certificado_id int, tipo_comprobante text, serie text, numero int, nro_comprobante text,
          estado text, moneda_key text, base_imponible numeric, igv numeric, importe_total numeric, enlace_pdf text, enlace_xml text,
          enlace_cdr text, fecha_aceptacion timestamptz);
        CREATE TABLE fg_pago (certificado_id int, importe numeric);
        INSERT INTO fg_usuario VALUES ('operador_lab','OPERADOR',true), ('otro_lab','OPERADOR',true);
        INSERT INTO fg_permiso VALUES ('FAREGAS_CERTIFICADO_RECTIFICAR_EJECUTAR', true);
        INSERT INTO fg_perfil_permiso VALUES ('OPERADOR', 'FAREGAS_CERTIFICADO_RECTIFICAR_EJECUTAR');
        INSERT INTO fg_usuario_planta VALUES ('operador_lab','S1'), ('otro_lab','S2');
        INSERT INTO fg_perfil_planta VALUES ('S1','OPERADOR'), ('S2','OPERADOR');
        INSERT INTO fg_planta VALUES ('S1','Sede 1','E1',true), ('S2','Sede 2','E2',true);
        INSERT INTO fg_certificado (id,tipo_certificado_clave,numero_certificado,planta_key,fecha_emision,estado,usuario_creacion)
          VALUES (1,'GLP_ANUAL','DG-41-000001','S1','2026-12-11','EMITIDO','operador_lab');
        INSERT INTO fg_certificado_vehiculo (certificado_id,combustible,numero_ruedas) VALUES (1,'GLP','4');
        INSERT INTO fg_certificado_glp (certificado_id,vigencia_hasta) VALUES (1,'2027-12-11');
        INSERT INTO fg_certificado_glp_componente (certificado_id,orden,componente,capacidad_litros) VALUES (1,1,'CILINDRO',52.50);
        INSERT INTO fg_facturacion (id,certificado_id,serie,numero,importe_total) VALUES (18,1,'B001',2,80);
        INSERT INTO fg_pago VALUES (1,80)
    `);
    const ejecutar = (datosPropuestos, versionBase, idempotenciaClave = randomUUID(), username = 'operador_lab') =>
        ejecutarRectificacionDirecta(1, { motivo: 'Prueba local', datosPropuestos, versionBase, idempotenciaClave }, { username });
    const archivos = () => fs.readdirSync(path.join(carpeta, '1')).sort();
    const clave = randomUUID();
    const resultados = await Promise.all([ejecutar({ numero_ruedas: '6' }, 1, clave), ejecutar({ numero_ruedas: '6' }, 1, clave)]);
    assert.equal(resultados.filter(resultado => resultado.yaCompletada).length, 1);
    const pdfIniciales = archivos();
    assert.equal(pdfIniciales.length, 2);
    for (const archivo of pdfIniciales) assert.equal(fs.readFileSync(path.join(carpeta, '1', archivo)).subarray(0, 5).toString(), '%PDF-');
    const segundo = await ejecutar({
        combustible: 'BICOMBUSTIBLE', numero_ruedas: '4', color: null,
        componentes: [{ orden: 1, componente: 'CILINDRO', capacidad_litros: '60,25' }]
    }, 2);
    assert.equal(segundo.resultado.version, 3);
    assert.equal(segundo.resultado.facturacionId, 18);
    const vista = await certificados.obtenerPrevisualizacion(1, { username: 'operador_lab' });
    assert.match(vista.html, /DG-41-000001/);
    assert.match(vista.html, /BICOMBUSTIBLE/);
    assert.equal(archivos().length, 3);
    assert.ok(pdfIniciales.every(archivo => archivos().includes(archivo)));
    const consulta = await pool.query(`
        SELECT c.numero_certificado, c.fecha_emision::text, c.tipo_certificado_clave,
            g.vigencia_hasta::text, v.numero_ruedas, v.combustible, v.color,
            co.capacidad_litros, f.numero, p.importe
        FROM fg_certificado c
        JOIN fg_certificado_glp g ON g.certificado_id=c.id
        JOIN fg_certificado_glp_componente co ON co.certificado_id=c.id
        JOIN fg_certificado_vehiculo v ON v.certificado_id=c.id
        JOIN fg_facturacion f ON f.certificado_id=c.id
        JOIN fg_pago p ON p.certificado_id=c.id
    `);
    assert.deepEqual(consulta.rows[0], {
        numero_certificado: 'DG-41-000001', fecha_emision: '2026-12-11', tipo_certificado_clave: 'GLP_ANUAL',
        vigencia_hasta: '2027-12-11', numero_ruedas: '4', combustible: 'BICOMBUSTIBLE', color: null,
        capacidad_litros: '60.25', numero: 2, importe: '80'
    });
    const estado = async () => (await pool.query('SELECT estado_version, es_vigente FROM fg_certificado_version ORDER BY numero_version')).rows;
    assert.deepEqual(await estado(), [
        { estado_version: 'ORIGINAL', es_vigente: false },
        { estado_version: 'SUSTITUIDA', es_vigente: false },
        { estado_version: 'VIGENTE', es_vigente: true }
    ]);
    await assert.rejects(ejecutar({ numero_ruedas: '8' }, 3, randomUUID(), 'otro_lab'), { code: 'PLANTA_NO_AUTORIZADA' });
    await assert.rejects(ejecutar({ componentes: [{ capacidad_litros: 'NO APLICA' }] }, 3), { code: 'CAPACIDAD_GLP_INVALIDA' });
    const { CAMPOS_VEHICULO } = require('../services/faregas-rectificacion-datos');
    const vehiculoAnterior = (await pool.query('SELECT * FROM fg_certificado_vehiculo WHERE certificado_id=1')).rows[0];
    const propuestaAnterior = Object.fromEntries(CAMPOS_VEHICULO.map(campo => [campo, vehiculoAnterior[campo]]));
    const previa = await require('../services/faregas-rectificaciones.service').previsualizarRectificacion(1, {
        ...propuestaAnterior, numero_ruedas: '7', vigencia_hasta: '2029-01-01'
    }, { username: 'operador_lab' });
    assert.deepEqual(previa.diferencias.map(({ campo }) => campo), ['numero_ruedas']);
    const previaFecha = await require('../services/faregas-rectificaciones.service').previsualizarRectificacion(1, {
        vigencia_hasta: '2028-12-11'
    }, { username: 'operador_lab' });
    assert.deepEqual(previaFecha.diferencias.map(({ campo }) => campo), ['vigencia_hasta']);
    falloPdf = true;
    await assert.rejects(ejecutar({ numero_ruedas: '8' }, 3), { etapaRectificacion: 'pdf', operacionPdf: 'renderizar' });
    falloPdf = false;
    const carpetaPdf = path.join(carpeta, '1');
    const carpetaTrasladada = path.join(carpeta, 'historial-lab');
    fs.renameSync(carpetaPdf, carpetaTrasladada);
    try {
        fs.writeFileSync(carpetaPdf, 'La ruta del certificado no es un directorio.');
        await assert.rejects(ejecutar({ numero_ruedas: '8' }, 3), { etapaRectificacion: 'pdf', operacionPdf: 'preparar_destino' });
    } finally {
        fs.unlinkSync(carpetaPdf);
        fs.renameSync(carpetaTrasladada, carpetaPdf);
    }
    await pool.query("ALTER TABLE fg_certificado_vehiculo ADD CHECK (numero_ruedas <> '8')");
    await assert.rejects(ejecutar({ numero_ruedas: '8' }, 3), { code: '23514', etapaRectificacion: 'datos_tecnicos' });
    assert.equal(archivos().length, 3);
    assert.equal((await estado()).length, 3);
    assert.equal((await pool.query('SELECT numero_ruedas FROM fg_certificado_vehiculo')).rows[0].numero_ruedas, '4');

    const service = require('../services/faregas-rectificaciones.service');
    const usuario = { username: 'operador_lab' };
    const comprobarHistorialYPdf = async (id, dg, secuencia) => {
        const historial = await service.obtenerHistorialRectificacion(id, usuario);
        assert.deepEqual(historial.versiones.map(v => v.numeroVersion).sort(), secuencia);
        assert.equal(historial.versiones.filter(v => v.esVigente).length, 1);
        assert.equal(historial.versiones.find(v => v.numeroVersion === 1).estadoVersion, 'ORIGINAL');
        for (const version of historial.versiones) {
            const archivo = await service.descargarPdfVersionRectificacion(id, version.id, usuario);
            assert.match(archivo.filename, new RegExp(dg));
            assert.equal(fs.readFileSync(archivo.pdfPath).subarray(0, 5).toString(), '%PDF-');
        }
        return historial.versiones;
    };
    await t.test('tercera rectificación GLP y descarga de las cuatro versiones', async () => {
        await ejecutar({ numero_ruedas: '10' }, 3);
        await comprobarHistorialYPdf(1, 'DG-41-000001', [1, 2, 3, 4]);
        assert.ok(pdfIniciales.every(archivo => archivos().includes(archivo)));
    });
    for (const caso of [
        { id: 2, dg: 'DG-22-000001', tipo: 'GNV_ANUAL', tabla: 'fg_certificado_gnv', modalidad: 'ANUAL' },
        { id: 3, dg: 'DG-39-000001', tipo: 'CONFORMIDAD', tabla: 'fg_certificado_conformidad' },
        { id: 4, dg: 'DG-41-000002', tipo: 'GLP_ANUAL', tabla: 'fg_certificado_glp', modalidad: 'INICIAL' },
        { id: 5, dg: 'DG-22-000002', tipo: 'GNV_ANUAL', tabla: 'fg_certificado_gnv', modalidad: 'INICIAL' }
    ]) {
        await t.test(`tres rectificaciones y cuatro PDFs en ${caso.tipo} ${caso.modalidad || ''}`, async () => {
            const { id, dg, tipo, tabla, modalidad } = caso;
            await pool.query(`INSERT INTO fg_certificado (id,tipo_certificado_clave,numero_certificado,planta_key,
                fecha_emision,estado,usuario_creacion) VALUES ($1,$2,$3,'S1','2026-12-11','EMITIDO','operador_lab')`, [id,tipo,dg]);
            await pool.query("INSERT INTO fg_certificado_vehiculo (certificado_id,combustible,numero_ruedas) VALUES ($1,'GASOLINA','4')", [id]);
            if (modalidad) {
                await pool.query(`INSERT INTO ${tabla} (certificado_id,vigencia_hasta,modalidad) VALUES ($1,'2027-12-11',$2)`, [id,modalidad]);
            } else {
                await pool.query(`INSERT INTO ${tabla} (certificado_id,descripcion) VALUES ($1,'ANTERIOR')`, [id]);
            }
            await pool.query("INSERT INTO fg_facturacion (id,certificado_id,serie,numero,importe_total) VALUES ($1,$2,'B001',2,80)", [18+id,id]);
            await pool.query('INSERT INTO fg_pago VALUES ($1,80)', [id]);
            const cambios = [{ numero_ruedas: '6' }, { combustible: 'BICOMBUSTIBLE' },
                modalidad
                    ? { componentes: [{ orden: 1, componente: 'CILINDRO', capacidad_litros: '65', mes_fabricacion: 3 }] }
                    : { descripcion: 'DESCRIPCIÓN CORREGIDA' }];
            for (const [indice, datosPropuestos] of cambios.entries()) {
                const entrada = { motivo: 'Prueba local', datosPropuestos, versionBase: indice+1, idempotenciaClave: randomUUID() };
                const resultado = await service.ejecutarRectificacionDirecta(id, entrada, usuario);
                assert.equal(resultado.version.numeroVersion, indice+2);
                if (indice === 2) {
                    const repetida = await service.ejecutarRectificacionDirecta(id, entrada, usuario);
                    assert.equal(repetida.yaCompletada, true);
                }
            }
            const versiones = await comprobarHistorialYPdf(id, dg, [1,2,3,4]);
            assert.equal(new Set(versiones.map(v => v.enlacePdfOriginal)).size, 1);
            const actual = (await pool.query(`SELECT c.numero_certificado,c.fecha_emision::text,f.importe_total,p.importe
                FROM fg_certificado c JOIN fg_facturacion f ON f.certificado_id=c.id JOIN fg_pago p ON p.certificado_id=c.id
                WHERE c.id=$1`, [id])).rows;
            assert.deepEqual(actual, [{ numero_certificado: dg, fecha_emision: '2026-12-11', importe_total: '80', importe: '80' }]);
            if (modalidad) {
                const actualTecnico = (await pool.query(`SELECT vigencia_hasta::text FROM ${tabla} WHERE certificado_id=$1`, [id])).rows[0];
                assert.equal(actualTecnico.vigencia_hasta, '2027-12-11');
            }
        });
    }
    const controller = require('../controllers/faregas-rectificaciones.controller');
    const errorSalida = Object.assign(new Error("EACCES: permission denied, mkdir 'C:\\perfil-privado'"), {
        code: 'EACCES', etapaRectificacion: 'pdf', operacionPdf: 'preparar_destino', tipoPdf: 'RECTIFICADA'
    });
    t.mock.method(service, 'ejecutarRectificacionDirecta', async () => { throw errorSalida; });
    const registrar = t.mock.method(console, 'error', () => {});
    const referencia = randomUUID();
    const res = {
        get: nombre => nombre === 'X-FAREGAS-Referencia' ? referencia : null,
        status(status) { this.estado = status; return this; },
        json(cuerpo) { this.cuerpo = cuerpo; return this; }
    };
    await controller.ejecutarDirecta({ params: { id: 1 }, body: {}, user: { username: 'operador_lab' } }, res);
    assert.equal(res.estado, 503);
    assert.equal(res.cuerpo.codigo, 'RECTIFICACION_PDF_NO_GENERADO');
    assert.match(res.cuerpo.message, /directorio de rectificaciones/);
    const [, diagnostico] = registrar.mock.calls[0].arguments;
    assert.equal(diagnostico.referencia, referencia);
    assert.equal(diagnostico.codigo, 'EACCES');
    assert.equal(diagnostico.mensaje, 'EACCES: permission denied');
    assert.ok(diagnostico.stack.some(linea => linea.includes('faregas-rectificaciones-hotfix.test.js')));
    assert.doesNotMatch(JSON.stringify([res.cuerpo, diagnostico]), /perfil-privado/);
});

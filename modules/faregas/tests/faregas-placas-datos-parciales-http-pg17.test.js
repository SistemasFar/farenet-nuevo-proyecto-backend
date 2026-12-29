// Consulta de placas y guardado parcial en GNV, GLP y Conformidad: los datos incompatibles quedan pendientes y se exigen al avanzar y al emitir.
// Sólo se ejecuta con FAREGAS_LAB_PORT y FAREGAS_KARDEX_LAB_DB=inspeccion contra un PostgreSQL 17 local y aislado.
process.env.TZ = 'UTC';
const puerto = process.env.FAREGAS_LAB_PORT;
const activo = Boolean(puerto) && process.env.FAREGAS_KARDEX_LAB_DB === 'inspeccion';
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
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');


test('consulta de placas y borradores con datos parciales', { skip: !activo }, async (t) => {
    const jwt = require('jsonwebtoken');
    // Las tablas de FARENET no existen en el laboratorio: la lectura complementaria responde "sin datos" y el registro técnico no se escribe.
    t.mock.method(require('../integrations/farenet-read.adapter'), 'buscarVehiculoPorPlaca', async () => null);
    t.mock.method(require('node:fs'), 'appendFileSync', () => {});
    const db = require('../../../config/database');
    const certificados = require('../services/faregas-certificados.service');
    const admin = new Pool({ host: '127.0.0.1', port: puerto, user: 'faregas_sandbox', database: 'inspeccion' });
    const uno = async (sql, args) => (await db.query(sql, args)).rows[0];
    assert.equal((await uno('SELECT host(inet_server_addr()) AS h')).h, '127.0.0.1');
    await admin.query(`
        INSERT INTO fg_empresa (key, nombre) VALUES ('FAREGAS', 'Laboratorio') ON CONFLICT DO NOTHING;
        INSERT INTO fg_planta (key, nombre, empresa_key) VALUES ('98', 'SURCO', 'FAREGAS'), ('13', 'SURQUILLO', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario (username, user_type, contrasenha, perfil_id, estado) VALUES ('r_caja', 'LAB', 'x', 'OPERADOR', TRUE);
        INSERT INTO fg_usuario_planta (usuario_username, plantas_key) VALUES ('r_caja', '98');
        INSERT INTO fg_perfil_planta (perfil_clave, planta_key) VALUES ('OPERADOR', '98') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave) VALUES ('OPERADOR', 'MENU_INICIO') ON CONFLICT DO NOTHING;
        INSERT INTO fg_taller_autorizado(razon_social, sede, direccion, codigo_autorizacion, planta_key, estado)
            VALUES ('TALLER LAB', 'SURCO', 'LIMA', 'LAB', '98', TRUE), ('TALLER GLP', 'SURQUILLO', 'LIMA', 'LAB-GLP', '13', TRUE) ON CONFLICT DO NOTHING;`);
    const fila = async (sql, args) => (await admin.query(sql, args)).rows[0].id;
    const categoria = await fila(`INSERT INTO fg_categoria_servicio(codigo, nombre) VALUES ('LAB', 'LAB') RETURNING id`);
    for (const [codigo, tipo, familia, modalidad] of [['L-GNVI', 'GNV_ANUAL', 'GNV', 'INICIAL'], ['L-GNVA', 'GNV_ANUAL', 'GNV', 'ANUAL'],
        ['L-GLPI', 'GLP_ANUAL', 'GLP', 'INICIAL'], ['L-GLPA', 'GLP_ANUAL', 'GLP', 'ANUAL'], ['L-CONF', 'CONFORMIDAD', 'CONFORMIDAD', null]]) {
        const producto = await fila(`INSERT INTO fg_producto_facturacion(codigo_sku, descripcion, tipo_producto, unidad, precio_referencia, tipo_afectacion_igv, categoria_id, naturaleza_spot, sujeto_detraccion)
            VALUES ($1::varchar, $1::varchar, 'Producto', 'ZZ', 80, '10', $2, 'SERVICIO', false) RETURNING id`, [codigo, categoria]);
        const servicio = await fila(`INSERT INTO fg_servicio(codigo, nombre, familia, categoria_id, tipo_flujo, tipo_certificado_clave, modalidad)
            VALUES ($1::varchar, $1::varchar, $3, $2, 'CERTIFICACION', $4, $5) RETURNING id`, [codigo, categoria, familia, tipo, modalidad]);
        await admin.query(`INSERT INTO fg_tarifa(planta_key, codigo, familia, nombre, tipo_certificado_clave, modalidad, precio, servicio_id, producto_facturacion_id)
            VALUES ('98', $1::varchar, $4, $1::varchar, $5, $6, 80, $2, $3)`, [codigo, servicio, producto, familia, tipo, modalidad]);
    }
    const express = require('express');
    const app = express();
    app.use(express.json());
    app.use('/api', require('../routes/faregas.routes'));
    const servidor = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
    t.after(async () => { await new Promise((ok) => servidor.close(ok)); await db.end(); await admin.end(); });
    const session_jti = randomUUID();
    await db.query(`INSERT INTO fg_usuario_sesion (usuario_username, session_jti, planta_key, access_expires_utc) VALUES ('r_caja', $1, '98', now() + interval '2 days')`, [session_jti]);
    const token = jwt.sign({ username: 'r_caja', perfil_id: 'OPERADOR', planta_key: '98', session_jti, faregas_flow: 'authenticated' }, 'laboratorio', { expiresIn: '1h' });
    const pedir = async (metodo, ruta, body) => {
        const r = await fetch(`http://127.0.0.1:${servidor.address().port}/api${ruta}`, {
            method: metodo, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body)
        });
        const texto = await r.text();
        return { status: r.status, body: texto ? JSON.parse(texto) : null };
    };
    const bien = (r) => { assert.ok(r.status < 300, JSON.stringify(r)); return r.body?.data ?? r.body; };
    const B = (id, resto = '') => `/certificados/borradores/${id}${resto}`;
    const crear = async (tarifaCodigo, placa = 'ABC123') => Number(bien(await pedir('POST', '/certificados/borradores', { tarifaCodigo, placa, categoria: 'M1' })).id);
    const vehiculo = (datos = {}) => ({ clase: 'AUTOMOVIL', carroceria: 'SEDAN', vin: 'VIN1', anioFabricacion: '2015', numeroEjes: 2, numeroRuedas: 4, placa: 'ABC123', categoria: 'M1', marca: 'TOYOTA', modelo: 'YARIS', numeroMotor: 'MOTOR-1', pesoNeto: '1100', ...datos });
    const guardado = async (id) => uno(`SELECT v.marca, v.modelo, v.combustible, v.peso_neto::float peso, g.combustible_posterior posterior, g.peso_neto_posterior::float peso_posterior
        FROM fg_certificado c LEFT JOIN fg_certificado_vehiculo v ON v.certificado_id = c.id LEFT JOIN fg_certificado_gnv g ON g.certificado_id = c.id WHERE c.id = $1`, [id]);
    const errores = async (id) => (await certificados.validarEmision(id, { username: 'r_caja', perfil_id: 'OPERADOR', planta_key: '98' })).errores;
    const gnv = (datos) => ({ modalidad: 'INICIAL', combustiblePosterior: 'BI - COMBUSTIBLE GNV', pesoNetoPosterior: '1180', ...datos });

    await t.test('ABC123 en GNV inicial con historial ya convertido: consulta y guardado responden bien y conservan los demás datos', async () => {
        // Certificado anual anterior de la misma placa, con el combustible posterior a la conversión.
        const anual = await crear('L-GNVA');
        bien(await pedir('PUT', B(anual, '/vehiculo'), vehiculo({ combustible: 'BI-COMBUSTIBLE GNV' })));
        await admin.query("BEGIN; SET LOCAL session_replication_role = replica; UPDATE fg_certificado SET estado = 'EMITIDO', numero_certificado = 'DG-41-000001', fecha_emision = now() WHERE id = " + anual + '; COMMIT');
        const historico = await uno('SELECT * FROM fg_certificado_vehiculo WHERE certificado_id = $1', [anual]);
        const id = await crear('L-GNVI');
        const recuperado = bien(await pedir('GET', `/clientes/vehiculo/ABC123?excludeCertificadoId=${id}&tipoCertificado=GNV_ANUAL&modalidad=INICIAL`));
        assert.deepEqual([recuperado.marca, recuperado.modelo, recuperado.combustible], ['TOYOTA', 'YARIS', 'BI-COMBUSTIBLE GNV']);
        // Lo mismo que envía una pantalla anterior a esta corrección, que no vacía el dato.
        bien(await pedir('PUT', B(id, '/vehiculo'), vehiculo({ combustible: 'BI-COMBUSTIBLE GNV' })));
        bien(await pedir('PUT', B(id, '/gnv'), gnv()));
        assert.deepEqual(await guardado(id), { marca: 'TOYOTA', modelo: 'YARIS', combustible: null, peso: 1100, posterior: 'BI - COMBUSTIBLE GNV', peso_posterior: 1180 });
        assert.deepEqual(await uno('SELECT * FROM fg_certificado_vehiculo WHERE certificado_id = $1', [anual]), historico);
        assert.ok((await errores(id)).some((e) => e.campo === 'combustible' && e.codigo === 'CAMPO_REQUERIDO'));
        // El operador completa el dato y el borrador se recupera completo.
        bien(await pedir('PUT', B(id, '/vehiculo'), vehiculo({ combustible: 'GASOLINA' })));
        assert.equal((await guardado(id)).combustible, 'GASOLINA');
        assert.equal(bien(await pedir('GET', B(id))).vehiculo.combustible, 'GASOLINA');
        assert.ok(!(await errores(id)).some((e) => ['GNV_COMBUSTIBLE_SIN_CAMBIO', 'GNV_PESO_NETO_SIN_CAMBIO'].includes(e.codigo) || e.campo === 'combustible'));
        for (const pasoActual of ['VEHICULO', 'PREVISUALIZACION']) bien(await pedir('PATCH', B(id, '/paso'), { pasoActual }));
    });

    await t.test('borrador #71 ya guardado con el combustible convertido: se guarda, no avanza ni se emite hasta corregirlo, y se puede anular', async () => {
        const id = await crear('L-GNVI');
        bien(await pedir('PUT', B(id, '/vehiculo'), vehiculo({ combustible: 'GASOLINA' })));
        bien(await pedir('PUT', B(id, '/gnv'), gnv()));
        await admin.query("UPDATE fg_certificado_vehiculo SET combustible = 'BI-COMBUSTIBLE GNV' WHERE certificado_id = $1", [id]);
        bien(await pedir('PUT', B(id, '/gnv'), gnv()));
        bien(await pedir('PATCH', B(id, '/paso'), { pasoActual: 'VEHICULO' }));
        const r = await pedir('PATCH', B(id, '/paso'), { pasoActual: 'PREVISUALIZACION' });
        assert.deepEqual([r.status, r.body.codigo, r.body.detalles.campo], [400, 'GNV_COMBUSTIBLE_SIN_CAMBIO', 'combustible']);
        assert.ok((await errores(id)).some((e) => e.codigo === 'GNV_COMBUSTIBLE_SIN_CAMBIO'));
        const maestro = await pedir('PUT', B(id, '/vehiculo/confirmar'), vehiculo({ combustible: 'BI-COMBUSTIBLE GNV' }));
        assert.deepEqual([maestro.status, maestro.body.codigo], [400, 'GNV_COMBUSTIBLE_SIN_CAMBIO']);
        bien(await pedir('PATCH', B(id, '/anular')));
    });

    await t.test('combustibles iguales que no son GNV: queda pendiente el posterior; vacíos y diferentes se guardan tal cual', async () => {
        const id = await crear('L-GNVI', 'NUE123');
        bien(await pedir('PUT', B(id, '/vehiculo'), vehiculo({ placa: 'NUE123', combustible: 'GASOLINA' })));
        bien(await pedir('PUT', B(id, '/gnv'), gnv({ combustiblePosterior: 'GASOLINA' })));
        assert.equal((await guardado(id)).posterior, null);
        assert.ok((await errores(id)).some((e) => e.campo === 'combustible_posterior'));
        bien(await pedir('PUT', B(id, '/gnv'), gnv()));
        assert.equal((await guardado(id)).posterior, 'BI - COMBUSTIBLE GNV');
        bien(await pedir('PUT', B(id, '/gnv'), gnv({ combustiblePosterior: '', pesoNetoPosterior: '' })));
        assert.deepEqual([(await guardado(id)).posterior, (await guardado(id)).peso_posterior], [null, null]);
        bien(await pedir('PUT', B(id, '/vehiculo'), vehiculo({ placa: 'NUE123', combustible: '' })));
        assert.equal((await guardado(id)).combustible, null);
    });

    await t.test('pesos iguales: se guardan, pero no se avanza ni se emite', async () => {
        const id = await crear('L-GNVI');
        bien(await pedir('PUT', B(id, '/vehiculo'), vehiculo({ combustible: 'GASOLINA' })));
        bien(await pedir('PUT', B(id, '/gnv'), gnv({ pesoNetoPosterior: '1100' })));
        bien(await pedir('PATCH', B(id, '/paso'), { pasoActual: 'VEHICULO' }));
        const r = await pedir('PATCH', B(id, '/paso'), { pasoActual: 'PREVISUALIZACION' });
        assert.deepEqual([r.status, r.body.codigo], [400, 'GNV_PESO_NETO_SIN_CAMBIO']);
        assert.ok((await errores(id)).some((e) => e.codigo === 'GNV_PESO_NETO_SIN_CAMBIO'));
    });

    await t.test('GLP inicial: un combustible no admitido queda pendiente y GASOLINA se conserva', async () => {
        const id = await crear('L-GLPI');
        bien(await pedir('PUT', B(id, '/vehiculo'), vehiculo({ combustible: 'BI COMBUSTIBLE GLP' })));
        bien(await pedir('PUT', B(id, '/glp'), { modalidad: 'INICIAL', combustiblePosterior: 'BI COMBUSTIBLE GLP' }));
        const g = await guardado(id);
        assert.deepEqual([g.marca, g.combustible], ['TOYOTA', null]);
        assert.ok((await errores(id)).length > 0);
        bien(await pedir('PUT', B(id, '/vehiculo'), vehiculo({ combustible: 'GASOLINA' })));
        assert.equal((await guardado(id)).combustible, 'GASOLINA');
    });

    await t.test('anual y Conformidad no cambian: el combustible convertido es válido y no se vacía', async () => {
        for (const [tarifa, ruta, combustible] of [['L-GNVA', 'gnv', 'BI-COMBUSTIBLE GNV'], ['L-GLPA', 'glp', 'BI COMBUSTIBLE GLP'], ['L-CONF', 'conformidad', 'BI-COMBUSTIBLE GNV']]) {
            const id = await crear(tarifa);
            bien(await pedir('PUT', B(id, '/vehiculo'), vehiculo({ combustible })));
            bien(await pedir('PUT', B(id, `/${ruta}`), ruta === 'conformidad' ? {} : { modalidad: 'ANUAL' }));
            assert.equal((await guardado(id)).combustible, combustible, tarifa);
            bien(await pedir('PATCH', B(id, '/paso'), { pasoActual: 'VEHICULO' }));
        }
    });
});

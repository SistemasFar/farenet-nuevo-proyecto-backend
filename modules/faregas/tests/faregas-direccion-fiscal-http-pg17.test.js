// Dirección fiscal en Nuevo certificado, Duplicados y Venta de inventario: rutas HTTP reales, PostgreSQL 17 y la API de FARENET simulada en 127.0.0.1.
// Sólo se ejecuta con FAREGAS_LAB_PORT y FAREGAS_KARDEX_LAB_DB=inspeccion contra un PostgreSQL 17 local y aislado.
const puerto = process.env.FAREGAS_LAB_PORT;
const activo = Boolean(puerto) && process.env.FAREGAS_KARDEX_LAB_DB === 'inspeccion';
if (activo) {
    Object.assign(process.env, {
        NODE_ENV: 'test', APP_DATABASE_ENVIRONMENT: 'DESARROLLO', JWT_SECRET_FAREGAS: 'laboratorio',
        DB_HOST: '127.0.0.1', DB_PORT: puerto, DB_NAME: 'inspeccion', DB_USER: 'faregas_app_user', DB_PASSWORD: 'lab'
    });
}
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

const escuchar = (manejador) => new Promise((ok) => { const s = http.createServer(manejador).listen(0, '127.0.0.1', () => ok(s)); });

test('dirección fiscal completada desde el proveedor', { skip: !activo }, async (t) => {
    const express = require('express');
    const jwt = require('jsonwebtoken');
    const db = require('../../../config/database');
    const clientes = require('../services/faregas-clientes.service');
    // La tabla de personas de FARENET no existe completa en este laboratorio: se simula su lectura.
    t.mock.method(clientes, 'buscarPersonaFarenet', async (tipo, numero) => (numero === '20900000008' ? { nombreRazonSocial: 'PERSONA DE FARENET SAC', direccion: '' } : null));
    const admin = new Pool({ host: '127.0.0.1', port: puerto, user: 'faregas_sandbox', database: 'inspeccion' });
    assert.equal((await db.query('SELECT host(inet_server_addr()) AS h')).rows[0].h, '127.0.0.1');

    const consultas = [];
    let direccionApi = 'AV. LIMA 123';
    let estadoApi = 200;
    const api = await escuchar((req, res) => {
        let cuerpo = '';
        req.on('data', (d) => { cuerpo += d; }).on('end', () => {
            consultas.push(`${req.url.split('/').pop()}:${cuerpo.match(/\r\n\r\n(\d+)\r\n/)[1]}`);
            res.writeHead(estadoApi, { 'content-type': 'application/json' });
            res.end(JSON.stringify(req.url.endsWith('dni_premium')
                ? { status: true, nombres: 'ANA', apellido_paterno: 'SOTO', apellido_materno: 'RUIZ' }
                : { status: true, razonSocial: 'NOMBRE DEL PROVEEDOR SAC', direccion: direccionApi }));
        });
    });
    Object.assign(process.env, { API_DNI_PROVEEDOR: 'FARENET', API_DNI_URL: `http://127.0.0.1:${api.address().port}`, API_DNI_FARENET_TOKEN: 'simulado' });

    await admin.query(`
        INSERT INTO fg_empresa (key, nombre) VALUES ('FAREGAS', 'Laboratorio') ON CONFLICT DO NOTHING;
        INSERT INTO fg_planta (key, nombre, empresa_key) VALUES ('98', 'SURCO', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario (username, user_type, contrasenha, perfil_id, estado) VALUES ('d_caja', 'LAB', 'x', 'OPERADOR', TRUE) ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario_planta (usuario_username, plantas_key) VALUES ('d_caja', '98') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_planta (perfil_clave, planta_key) VALUES ('OPERADOR', '98') ON CONFLICT DO NOTHING;
        INSERT INTO fg_perfil_permiso (perfil_clave, permiso_clave) VALUES ('OPERADOR', 'MENU_INICIO') ON CONFLICT DO NOTHING;
        INSERT INTO fg_cliente (tipo_documento, nro_documento, nombre_razon_social, direccion, telefono, correo, estado) VALUES
            ('RUC', '20900000001', 'CLIENTE UNO SAC', NULL, '900000001', 'uno@example.com', TRUE),
            ('RUC', '20900000002', 'CLIENTE DOS SAC', '-', NULL, NULL, TRUE),
            ('RUC', '20900000003', 'CLIENTE TRES SAC', 'JR. PROPIO 9', NULL, NULL, TRUE),
            ('RUC', '20900000004', 'CLIENTE CUATRO SAC', '', NULL, NULL, TRUE),
            ('RUC', '20900000005', 'CLIENTE CINCO SAC', NULL, NULL, NULL, TRUE),
            ('RUC', '20900000006', 'CLIENTE SEIS SAC', NULL, NULL, NULL, TRUE),
            ('DNI', '40900001', 'PERSONA UNO', NULL, NULL, NULL, TRUE);
    `);
    const app = express();
    app.use('/clientes', require('../routes/faregas-clientes.routes'));
    const servidor = await escuchar(app);
    t.after(async () => {
        await Promise.all([api, servidor].map((s) => new Promise((ok) => s.close(ok))));
        await admin.end(); await db.end?.();
    });
    const session_jti = randomUUID();
    await db.query(`INSERT INTO fg_usuario_sesion (usuario_username, session_jti, planta_key, access_expires_utc)
        VALUES ('d_caja', $1, '98', now() + interval '2 days')`, [session_jti]);
    const token = jwt.sign({ username: 'd_caja', perfil_id: 'OPERADOR', planta_key: '98', session_jti, faregas_flow: 'authenticated' }, 'laboratorio', { expiresIn: '1h' });
    const pedir = async (ruta) => {
        const r = await fetch(`http://127.0.0.1:${servidor.address().port}/clientes/${ruta}`, { headers: { Authorization: `Bearer ${token}` } });
        return { estado: r.status, ...(await r.json()) };
    };
    // Duplicados y Venta de inventario usan la primera ruta; la facturación de Nuevo certificado, la segunda.
    const lupa = (tipo, numero) => pedir(`autocompletar/${tipo}/${numero}`);
    const certificado = (tipo, numero, extra = '') => pedir(`consultar-documento?tipoDocumento=${tipo}&numeroDocumento=${numero}${extra}`);
    const maestro = async (numero) => (await admin.query('SELECT nombre_razon_social AS n, direccion AS d, telefono AS t, correo AS c FROM fg_cliente WHERE nro_documento = $1', [numero])).rows[0];

    await t.test('Duplicados y Venta de inventario: completa y guarda sólo la dirección', async () => {
        const r = await lupa('RUC', '20900000001');
        assert.deepEqual([r.estado, r.data.origen, r.data.nombreRazonSocial, r.data.direccion, r.data.correo], [200, 'FAREGAS', 'CLIENTE UNO SAC', 'AV. LIMA 123', 'uno@example.com']);
        assert.deepEqual(await maestro('20900000001'), { n: 'CLIENTE UNO SAC', d: 'AV. LIMA 123', t: '900000001', c: 'uno@example.com' });
        await lupa('RUC', '20900000001');
        await certificado('RUC', '20900000001');
        assert.deepEqual(consultas, ['ruc_premium:20900000001']); // Ya guardada: no se vuelve a consultar.
    });
    await t.test('Nuevo certificado: también cuando el registro tiene «-»', async () => {
        const r = await certificado('RUC', '20900000002');
        assert.deepEqual([r.encontrado, r.origen, r.data.nombreRazonSocial, r.data.direccion], [true, 'FAREGAS', 'CLIENTE DOS SAC', 'AV. LIMA 123']);
        assert.equal((await maestro('20900000002')).d, 'AV. LIMA 123');
    });
    await t.test('una dirección propia no se consulta ni se reemplaza; el DNI queda manual', async () => {
        const antes = consultas.length;
        assert.equal((await lupa('RUC', '20900000003')).data.direccion, 'JR. PROPIO 9');
        assert.equal((await certificado('RUC', '20900000003')).data.direccion, 'JR. PROPIO 9');
        assert.equal((await lupa('DNI', '40900001')).data.direccion, null);
        assert.equal((await certificado('DNI', '40900001')).data.direccion, null);
        assert.equal(consultas.length, antes);
    });
    await t.test('sólo consulta (registrar=0): devuelve la dirección y no escribe', async () => {
        assert.equal((await certificado('RUC', '20900000004', '&registrar=0')).data.direccion, 'AV. LIMA 123');
        assert.equal((await maestro('20900000004')).d, '');
    });
    await t.test('la API sin dirección o caída no impide usar el registro propio, y no se insiste', async () => {
        t.mock.method(console, 'warn', () => {});
        direccionApi = '-  -  -';
        assert.deepEqual([(await lupa('RUC', '20900000005')).data.nombreRazonSocial, (await maestro('20900000005')).d], ['CLIENTE CINCO SAC', null]);
        estadoApi = 500;
        const antes = consultas.length;
        for (let i = 0; i < 3; i++) assert.deepEqual([(await lupa('RUC', '20900000006')).estado, (await certificado('RUC', '20900000006')).encontrado], [200, true]);
        assert.equal(consultas.length, antes + 1);
        estadoApi = 200;
    });
    await t.test('registro de FARENET sin dirección: se completa en pantalla y no se escribe en ninguna tabla', async () => {
        direccionApi = 'AV. LIMA 123';
        const r = await lupa('RUC', '20900000008');
        assert.deepEqual([r.data.origen, r.data.nombreRazonSocial, r.data.direccion], ['FARENET', 'PERSONA DE FARENET SAC', 'AV. LIMA 123']);
        assert.equal(await maestro('20900000008'), undefined);
    });
    await t.test('un RUC que no está registrado trae nombre y dirección, y queda guardado', async () => {
        direccionApi = 'CALLE NUEVA 45';
        assert.equal((await lupa('RUC', '20900000009')).estado, 404); // El botón pasa entonces a la segunda ruta.
        const r = await certificado('RUC', '20900000009');
        assert.deepEqual([r.origen, r.data.direccion, (await maestro('20900000009')).d], ['SUNAT', 'CALLE NUEVA 45', 'CALLE NUEVA 45']);
    });
});

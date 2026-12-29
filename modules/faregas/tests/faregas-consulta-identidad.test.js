// Proveedor simulado: ninguna prueba consulta RENIEC, SUNAT ni Decolecta.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const axios = require('axios');
const db = require('../../../config/database');
const clientes = require('../services/faregas-clientes.service');
const { consultarIdentidad } = require('../integrations/consulta-identidad.adapter');
const { crearLimiteConsultas } = require('../middlewares/faregas-limite-consultas.middleware');

const conToken = (t) => {
    const previo = process.env.API_DNI_TOKEN;
    process.env.API_DNI_TOKEN = 'token-simulado';
    t.after(() => { if (previo === undefined) delete process.env.API_DNI_TOKEN; else process.env.API_DNI_TOKEN = previo; });
};
const DNI = { first_name: 'ROSA ELENA', first_last_name: 'QUISPE', second_last_name: 'MAMANI', full_name: 'QUISPE MAMANI ROSA ELENA', document_number: '40000001' };
const RUC = { razon_social: 'TALLER DE PRUEBA S.A.C.', numero_documento: '20000000001', estado: 'ACTIVO', condicion: 'HABIDO', direccion: 'AV. LIMA 123', distrito: 'SURCO', provincia: 'LIMA', departamento: 'LIMA' };

test('DNI y RUC con el formato actual del proveedor', async (t) => {
    conToken(t);
    const get = t.mock.method(axios, 'get', async (url) => ({ status: 200, data: url.endsWith('/dni') ? DNI : RUC }));
    const dni = await consultarIdentidad('DNI', '40000001');
    assert.deepEqual([dni.datos.nombres, dni.datos.apellidos, dni.datos.nombreRazonSocial], ['ROSA ELENA', 'QUISPE MAMANI', 'QUISPE MAMANI ROSA ELENA']);
    const ruc = await consultarIdentidad('RUC', '20000000001');
    assert.deepEqual([ruc.datos.nombreRazonSocial, ruc.datos.direccion, ruc.datos.distrito], ['TALLER DE PRUEBA S.A.C.', 'AV. LIMA 123', 'SURCO']);
    for (const { arguments: [url, opciones] } of get.mock.calls) {
        assert.ok(url.startsWith('https://') && !url.includes('token'));
        assert.equal(opciones.timeout, 6000);
        assert.equal(opciones.headers.Authorization, 'Bearer token-simulado');
    }
});

test('sigue leyendo el formato anterior y descarta «-» y respuestas de otra persona', async (t) => {
    conToken(t);
    const respuestas = [{ nombres: 'ANA', apellidoPaterno: 'SOTO', apellidoMaterno: 'RUIZ' }, { razonSocial: 'X SAC', direccion: '-' }, { ...DNI, document_number: '99999999' }];
    t.mock.method(axios, 'get', async () => ({ status: 200, data: respuestas.shift() }));
    assert.equal((await consultarIdentidad('DNI', '40000001')).datos.nombreRazonSocial, 'SOTO RUIZ ANA');
    assert.equal((await consultarIdentidad('RUC', '20000000001')).datos.direccion, null);
    assert.equal((await consultarIdentidad('DNI', '40000001')).error, 'ERROR_EXTERNO');
});

test('errores del proveedor: nunca lanza ni registra datos personales', async (t) => {
    conToken(t);
    const avisos = [];
    t.mock.method(console, 'warn', (...datos) => avisos.push(JSON.stringify(datos)));
    let fallo;
    t.mock.method(axios, 'get', async () => { throw fallo; });
    for (const [error, esperado] of [
        [{ response: { status: 401 } }, 'EXTERNO_NO_AUTORIZADO'], [{ response: { status: 404 } }, 'NO_ENCONTRADO'], [{ response: { status: 422 } }, 'NO_ENCONTRADO'],
        [{ response: { status: 429 } }, 'EXTERNO_LIMITE'], [{ response: { status: 500 } }, 'ERROR_EXTERNO'], [{ code: 'ECONNABORTED' }, 'EXTERNO_TIMEOUT'], [{ code: 'ECONNREFUSED' }, 'ERROR_EXTERNO']]) {
        fallo = Object.assign(new Error('Bearer token-simulado 40000001'), error);
        assert.equal((await consultarIdentidad('DNI', '40000001')).error, esperado);
    }
    assert.doesNotMatch(avisos.join(''), /40000001|token-simulado/);
    t.mock.method(axios, 'get', async () => ({ status: 200, data: '<html>' }));
    assert.equal((await consultarIdentidad('DNI', '40000001')).error, 'NO_ENCONTRADO');
});

test('sin token no se llama al proveedor; el cliente se guarda sólo cuando corresponde', async (t) => {
    conToken(t);
    const get = t.mock.method(axios, 'get', async () => ({ status: 200, data: DNI }));
    t.mock.method(clientes, 'buscarClientePropio', async () => null);
    const guardar = t.mock.method(clientes, 'asegurarCliente', async () => ({ id: 7 }));
    const guardado = await clientes.consultarDocumento('DNI', '40000001');
    assert.deepEqual([guardado.encontrado, guardado.origen, guardado.data.id, guardado.data.nombreRazonSocial], [true, 'RENIEC', 7, 'QUISPE MAMANI ROSA ELENA']);
    assert.equal((await clientes.consultarDocumento('DNI', '40000001', { registrarCliente: false })).data.id, null);
    assert.equal(guardar.mock.callCount(), 1);
    guardar.mock.mockImplementation(async () => { throw new Error('sin base'); });
    t.mock.method(console, 'warn', () => {});
    assert.equal((await clientes.consultarDocumento('DNI', '40000001')).encontrado, true);
    const llamadas = get.mock.callCount();
    delete process.env.API_DNI_TOKEN;
    assert.equal((await clientes.consultarDocumento('RUC', '20000000001')).origen, 'EXTERNO_NO_CONFIGURADO');
    for (const [tipo, numero] of [['DNI', '4000000'], ['RUC', '2000000000A'], ['DNI', '../../x']]) await assert.rejects(clientes.consultarDocumento(tipo, numero), /DOCUMENTO_INVALIDO/);
    assert.equal(get.mock.callCount(), llamadas);
});

test('registro propio de RUC sin dirección: pide sólo la dirección, no crea clientes y no repite la consulta', async (t) => {
    conToken(t);
    const get = t.mock.method(axios, 'get', async () => ({ status: 200, data: RUC }));
    const escribir = t.mock.method(db, 'query', async () => ({ rows: [], rowCount: 1 }));
    const propio = { id: 5, nombreRazonSocial: 'NOMBRE PROPIO', direccion: null, telefono: '900000001' };
    const [a, b] = await Promise.all([1, 2].map(() => clientes.completarDireccionFiscal(propio, 'RUC', '20000000001')));
    assert.deepEqual([a, b], [1, 2].map(() => ({ ...propio, direccion: 'AV. LIMA 123', direccionCompletada: true })));
    assert.deepEqual([get.mock.callCount(), escribir.mock.callCount()], [1, 2]);
    // Persona de FARENET (sin cliente propio) y consulta sin registro: no se escribe.
    await clientes.completarDireccionFiscal({ ...propio, id: undefined }, 'RUC', '20000000001');
    await clientes.completarDireccionFiscal(propio, 'RUC', '20000000001', { guardar: false });
    assert.equal(await clientes.completarDireccionFiscal(propio, 'DNI', '40000001'), propio);
    assert.equal(await clientes.completarDireccionFiscal(null, 'RUC', '20000000001'), null);
    assert.deepEqual([get.mock.callCount(), escribir.mock.callCount()], [1, 2]);
    // Si no se puede guardar, la dirección igual llega al formulario.
    t.mock.method(console, 'warn', () => {});
    escribir.mock.mockImplementation(async () => { throw new Error('sin base'); });
    assert.equal((await clientes.completarDireccionFiscal(propio, 'RUC', '20000000001')).direccion, 'AV. LIMA 123');
});

// Servidor HTTP local con el contrato de Web Tablet: comprueba lo que viaja de verdad por la red.
test('API de FARENET: POST multipart, token en el servidor y mismos datos para el formulario', async (t) => {
    conToken(t);
    t.after(() => { for (const c of ['PROVEEDOR', 'URL', 'FARENET_TOKEN']) delete process.env[`API_DNI_${c}`]; });
    const recibidas = [];
    let responder;
    const api = await new Promise((ok) => { const s = http.createServer((req, res) => {
        let cuerpo = ''; req.on('data', (d) => { cuerpo += d; }).on('end', () => {
            recibidas.push({ metodo: req.method, url: req.url, tipo: req.headers['content-type'], clave: req.headers.authorization, cuerpo });
            const [estado, datos] = responder(req.url); res.writeHead(estado, { 'content-type': 'application/json' }); res.end(JSON.stringify(datos));
        });
    }).listen(0, '127.0.0.1', () => ok(s)); });
    t.after(() => new Promise((ok) => api.close(ok)));
    process.env.API_DNI_PROVEEDOR = 'farenet';
    process.env.API_DNI_URL = `http://127.0.0.1:${api.address().port}/`;
    assert.equal((await consultarIdentidad('DNI', '40000001')).error, 'EXTERNO_NO_CONFIGURADO'); // La clave de Decolecta no se envía a FARENET.
    process.env.API_DNI_FARENET_TOKEN = 'token-farenet';
    responder = (url) => [200, url.endsWith('dni_premium') ? { status: true, nombres: 'ROSA ELENA', apellido_paterno: 'QUISPE', apellido_materno: 'MAMANI' }
        : { status: true, ruc: '20000000001', razonSocial: 'TALLER DE PRUEBA S.A.C.', direccion: '-  -  -', departamento: 'LIMA', provincia: 'LIMA', distrito: 'SURCO' }];
    assert.equal((await consultarIdentidad('DNI', '40000001')).datos.nombreRazonSocial, 'QUISPE MAMANI ROSA ELENA');
    const ruc = await consultarIdentidad('RUC', '20000000001');
    assert.deepEqual([ruc.datos.nombreRazonSocial, ruc.datos.direccion, ruc.datos.distrito], ['TALLER DE PRUEBA S.A.C.', null, 'SURCO']);
    assert.deepEqual(recibidas.map((r) => [r.metodo, r.url, r.clave]), [['POST', '/api/Cliente/dni_premium', 'Bearer token-farenet'], ['POST', '/api/Cliente/ruc_premium', 'Bearer token-farenet']]);
    for (const [r, campo, valor] of [[recibidas[0], 'dni', '40000001'], [recibidas[1], 'ruc', '20000000001']]) {
        assert.match(r.tipo, /^multipart\/form-data; boundary=/);
        assert.match(r.cuerpo, new RegExp(`name="${campo}"\\r\\n\\r\\n${valor}\\r\\n`));
    }
    t.mock.method(console, 'warn', () => {});
    for (const [respuesta, esperado] of [[[200, { status: false }], 'NO_ENCONTRADO'], [[200, null], 'NO_ENCONTRADO'], [[401, {}], 'EXTERNO_NO_AUTORIZADO'], [[500, {}], 'ERROR_EXTERNO'], [[302, {}], 'ERROR_EXTERNO']]) {
        responder = () => respuesta;
        assert.equal((await consultarIdentidad('DNI', '40000001')).error, esperado);
    }
    const llamadas = recibidas.length;
    for (const url of ['', 'no-es-url', 'ftp://127.0.0.1', 'http://u:p@127.0.0.1', 'http://127.0.0.1/otra']) {
        process.env.API_DNI_URL = url;
        assert.equal((await consultarIdentidad('DNI', '40000001')).error, 'EXTERNO_NO_CONFIGURADO', url);
    }
    process.env.API_DNI_PROVEEDOR = 'constructor';
    assert.equal((await consultarIdentidad('DNI', '40000001')).error, 'EXTERNO_NO_CONFIGURADO');
    assert.equal(recibidas.length, llamadas);
});

test('límite por usuario y ruta externa cerrada sin sesión', async (t) => {
    let reloj = 1e6;
    const limite = crearLimiteConsultas({ maximo: 2, ahora: () => reloj });
    const pedir = (username) => { let estado = 200; limite({ user: { username } }, { status: (s) => { estado = s; return { json() {} }; } }, () => {}); return estado; };
    assert.deepEqual([pedir('ana'), pedir('ANA'), pedir('ana'), pedir('luis')], [200, 200, 429, 200]);
    reloj += 61000;
    assert.equal(pedir('ana'), 200);

    const app = express();
    app.use('/api/externos', require('../../../routes/externos.routes'));
    const servidor = await new Promise((ok) => { const s = http.createServer(app).listen(0, '127.0.0.1', () => ok(s)); });
    t.after(async () => { await new Promise((ok) => servidor.close(ok)); await db.end?.(); });
    const get = t.mock.method(axios, 'get', async () => ({ status: 200, data: DNI }));
    assert.equal((await fetch(`http://127.0.0.1:${servidor.address().port}/api/externos/dni/40000001`)).status, 401);
    assert.equal(get.mock.callCount(), 0);
});

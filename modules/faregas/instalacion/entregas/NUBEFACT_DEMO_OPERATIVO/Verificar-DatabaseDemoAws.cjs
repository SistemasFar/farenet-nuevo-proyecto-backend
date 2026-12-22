'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');
const vm = require('node:vm');

const SHA_AWS_QA = '132C87344D64265D7D6ACFBDC37553801C44988D006C6EC39E980FC33064E333';
const perfilSintetico = Object.freeze({
    DB_NAME: 'faregas_demo_verificacion',
    DB_HOST: 'postgres-qa.example.invalid',
    DB_PORT: '5432',
    DB_USER: 'faregas_demo_qa',
    DB_PASSWORD: 'solo-prueba',
    NODE_ENV: 'development',
    PGSSLMODE: 'verify-full'
});

function falla(etapa, detalle) {
    const err = new Error(detalle);
    err.etapa = etapa;
    return err;
}

function comprobarPool(codigo, Client, bandera) {
    const env = { ...perfilSintetico };
    if (bandera !== undefined) env.FAREGAS_DB_ENABLED = bandera;
    let opciones;
    class PoolSinRed {
        constructor(configuracion) { opciones = configuracion; }
        on() {}
        connect() { throw falla('CONEXION_NO_PERMITIDA', 'El módulo intentó abrir una conexión de red durante la carga.'); }
        query(sql) {
            if (sql !== 'SELECT NOW()') {
                throw falla('QUERY_INESPERADA', `Consulta inesperada al cargar database.js: ${String(sql)}`);
            }
        }
    }
    const modulo = { exports: {} };
    try {
        vm.runInNewContext(codigo, {
            module: modulo,
            exports: modulo.exports,
            require(id) {
                if (id === './env-loader') return {};
                if (id !== 'pg') throw falla('DEPENDENCIA_INESPERADA', `require inesperado en database.js: ${id}`);
                return { Pool: PoolSinRed };
            },
            process: { env, nextTick: process.nextTick },
            console: { error() {}, log() {}, warn() {} }
        }, { timeout: 1000, contextCodeGeneration: { strings: false, wasm: false } });
    } catch (err) {
        if (err.etapa) throw err;
        throw falla('EJECUCION_MODULO', `Error al evaluar database.js (bandera=${String(bandera)}): ${err.message}`);
    }

    if (!opciones || typeof opciones !== 'object') {
        throw falla('CONTRATO_POOL', 'database.js no instanció Pool con un objeto de configuración.');
    }
    if (opciones.connectionString) {
        throw falla('CONTRATO_POOL', 'database.js usa connectionString en lugar de parámetros discretos.');
    }
    if (opciones.ssl !== undefined) {
        const tipoSsl = typeof opciones.ssl === 'object' && opciones.ssl !== null
            ? JSON.stringify({ rejectUnauthorized: opciones.ssl.rejectUnauthorized })
            : String(opciones.ssl);
        throw falla('OPCIONES_SSL_EXPLICITAS', `database.js fija opciones.ssl=${tipoSsl}; puede interferir con PGSSLMODE=verify-full.`);
    }

    const anterior = process.env.PGSSLMODE;
    process.env.PGSSLMODE = 'verify-full';
    let parametros;
    try {
        parametros = new Client(opciones).connectionParameters;
    } finally {
        if (anterior === undefined) delete process.env.PGSSLMODE;
        else process.env.PGSSLMODE = anterior;
    }

    if (parametros.database !== perfilSintetico.DB_NAME) {
        throw falla('CONTRATO_POOL', `database esperada=${perfilSintetico.DB_NAME}, recibida=${parametros.database}`);
    }
    if (parametros.host !== perfilSintetico.DB_HOST) {
        throw falla('CONTRATO_POOL', `host esperado=${perfilSintetico.DB_HOST}, recibido=${parametros.host}`);
    }
    if (parametros.user !== perfilSintetico.DB_USER) {
        throw falla('CONTRATO_POOL', `user esperado=${perfilSintetico.DB_USER}, recibido=${parametros.user}`);
    }
    if (parametros.port !== Number(perfilSintetico.DB_PORT)) {
        throw falla('CONTRATO_POOL', `port esperado=${perfilSintetico.DB_PORT}, recibido=${parametros.port}`);
    }
    if (parametros.ssl !== true) {
        throw falla('TLS_VERIFY_FULL', `Con PGSSLMODE=verify-full se esperaba ssl=true, recibido=${String(parametros.ssl)}`);
    }
    if (typeof modulo.exports.faregasDbEnabled !== 'boolean') {
        throw falla('CONTRATO_POOL', `pool.faregasDbEnabled debe ser boolean, recibido=${typeof modulo.exports.faregasDbEnabled}`);
    }
    return modulo.exports.faregasDbEnabled;
}

function main() {
    const objetivo = process.argv[2] || 'C:/FAREGAS/DEMO/BACKEND';
    let raiz;
    try {
        raiz = fs.realpathSync(objetivo);
    } catch (err) {
        throw falla('RUTA', `No existe o no se puede resolver ${objetivo}: ${err.code || err.message}`);
    }
    if (path.normalize(raiz).toLowerCase() !== path.normalize(objetivo).toLowerCase()) {
        throw falla('RUTA', `Ruta enlazada detectada: ${objetivo} -> ${raiz}`);
    }

    const archivoEsperado = path.join(raiz, 'config', 'database.js');
    let archivo;
    try {
        archivo = fs.realpathSync(archivoEsperado);
    } catch (err) {
        throw falla('RUTA', `No existe ${archivoEsperado}: ${err.code || err.message}`);
    }
    if (archivo.toLowerCase() !== archivoEsperado.toLowerCase()) {
        throw falla('RUTA', `database.js enlazado detectado: ${archivoEsperado} -> ${archivo}`);
    }

    const fuente = fs.readFileSync(archivo);
    const shaActual = createHash('sha256').update(fuente).digest('hex').toUpperCase();
    if (shaActual !== SHA_AWS_QA) {
        throw falla('HUELLA_SHA256', `SHA-256 distinto: actual=${shaActual}, esperado=${SHA_AWS_QA}`);
    }

    const desdeBackend = createRequire(path.join(raiz, 'package.json'));
    let versionPg;
    try {
        versionPg = desdeBackend('pg/package.json').version;
    } catch (err) {
        throw falla('DRIVER_PG', `No se pudo resolver pg desde ${raiz}: ${err.message}`);
    }
    if (versionPg !== '8.21.0') {
        throw falla('DRIVER_PG', `Versión pg inesperada: actual=${versionPg}, esperada=8.21.0`);
    }

    const { Client } = desdeBackend('pg');
    const codigo = fuente.toString('utf8');

    const resUndefined = comprobarPool(codigo, Client, undefined);
    if (resUndefined !== true) {
        throw falla('CONTRATO_POOL_UNDEFINED', `Con FAREGAS_DB_ENABLED ausente se esperaba true, recibido=${resUndefined}`);
    }
    const resFalse = comprobarPool(codigo, Client, 'false');
    if (resFalse !== false) {
        throw falla('CONTRATO_POOL_FALSE', `Con FAREGAS_DB_ENABLED='false' se esperaba false, recibido=${resFalse}`);
    }
    const resTrue = comprobarPool(codigo, Client, 'true');
    assert.equal(typeof resTrue, 'boolean');

    console.log(
        `COMPATIBLE: huella=${shaActual.slice(0, 12)}..., pg=${versionPg}, ` +
        `FAREGAS_DB_ENABLED(ausente=${resUndefined}, 'false'=${resFalse}, 'true'=${resTrue}), ` +
        'TLS verify-full verificado sin abrir conexión.'
    );
}

if (require.main === module) {
    try {
        main();
    } catch (err) {
        const etapa = err?.etapa || 'DESCONOCIDO';
        console.error(`RECHAZADO [${etapa}]: ${err?.message || 'Error inesperado'}`);
        process.exitCode = 1;
    }
}

module.exports = { comprobarPool, SHA_AWS_QA };


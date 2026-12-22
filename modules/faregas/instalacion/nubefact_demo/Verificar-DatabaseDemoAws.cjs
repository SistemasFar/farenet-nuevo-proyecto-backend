const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');
const vm = require('node:vm');

const SHA_AWS_QA = '132C87344D64265D7D6ACFBDC37553801C44988D006C6EC39E980FC33064E333';
const perfilSintetico = Object.freeze({
    DB_NAME: 'faregas_demo_verificacion', DB_HOST: 'postgres-qa.example.invalid',
    DB_PORT: '5432', DB_USER: 'faregas_demo_qa', DB_PASSWORD: 'solo-prueba',
    NODE_ENV: 'development', PGSSLMODE: 'verify-full'
});

function comprobarPool(codigo, Client, bandera) {
    const env = { ...perfilSintetico };
    if (bandera !== undefined) env.FAREGAS_DB_ENABLED = bandera;
    let opciones;
    class PoolSinRed {
        constructor(configuracion) { opciones = configuracion; }
        on() {}
        connect() { throw new Error('Conexión no permitida en esta prueba.'); }
        query(sql) { assert.equal(sql, 'SELECT NOW()'); }
    }
    const modulo = { exports: {} };
    vm.runInNewContext(codigo, {
        module: modulo,
        require(id) {
            if (id === './env-loader') return {};
            assert.equal(id, 'pg');
            return { Pool: PoolSinRed };
        },
        process: { env },
        console: { error() {}, log() {}, warn() {} }
    }, { timeout: 1000, contextCodeGeneration: { strings: false, wasm: false } });

    // Se construyen parámetros con el driver instalado. No se llama a connect().
    const anterior = process.env.PGSSLMODE;
    process.env.PGSSLMODE = 'verify-full';
    let parametros;
    try {
        assert.ok(opciones && !opciones.connectionString && opciones.ssl === undefined);
        parametros = new Client(opciones).connectionParameters;
    } finally {
        if (anterior === undefined) delete process.env.PGSSLMODE;
        else process.env.PGSSLMODE = anterior;
    }
    assert.equal(parametros.database, perfilSintetico.DB_NAME);
    assert.equal(parametros.host, perfilSintetico.DB_HOST);
    assert.equal(parametros.user, perfilSintetico.DB_USER);
    assert.equal(parametros.port, Number(perfilSintetico.DB_PORT));
    assert.equal(parametros.ssl, true);
    assert.equal(typeof modulo.exports.faregasDbEnabled, 'boolean');
    return modulo.exports.faregasDbEnabled;
}

function main() {
    const raiz = fs.realpathSync('C:/FAREGAS/DEMO/BACKEND');
    assert.equal(path.normalize(raiz).toLowerCase(), path.normalize('C:/FAREGAS/DEMO/BACKEND').toLowerCase());
    const archivo = fs.realpathSync(path.join(raiz, 'config/database.js'));
    assert.equal(archivo.toLowerCase(), path.join(raiz, 'config/database.js').toLowerCase());
    const fuente = fs.readFileSync(archivo);
    assert.equal(createHash('sha256').update(fuente).digest('hex').toUpperCase(), SHA_AWS_QA);
    const desdeBackend = createRequire(path.join(raiz, 'package.json'));
    assert.equal(desdeBackend('pg/package.json').version, '8.21.0');
    const { Client } = desdeBackend('pg');
    const codigo = fuente.toString('utf8');
    for (const [valor, esperado] of [[undefined, true], ['true', false], ['false', false]]) {
        assert.equal(comprobarPool(codigo, Client, valor), esperado);
    }
    console.log('COMPATIBLE: variable ausente habilita el pool; base DEMO y verify-full comprobados sin conexión.');
}

if (require.main === module) {
    try {
        main();
    } catch {
        console.error('RECHAZADO: no coincide la huella, el driver o el contrato del pool de la copia QA.');
        process.exitCode = 1;
    }
}

module.exports = { comprobarPool };

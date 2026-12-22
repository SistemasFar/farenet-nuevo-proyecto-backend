const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');
const { Client } = require('pg');
const { comprobarPool } = require('../instalacion/nubefact_demo/Verificar-DatabaseDemoAws.cjs');

const origen = path.join(__dirname, '../instalacion/nubefact_demo/Iniciar-FaregasDemo.cjs');
const plantilla = path.join(__dirname, '../database/faregas-demo.env.example');

test('el lanzador aísla el perfil y comprueba base, TLS y emisor sin HTTP ni escrituras', async t => {
    const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'fgt-demo-'));
    t.after(() => fs.rmSync(temporal, { recursive: true, force: true }));
    const raiz = path.join(temporal, 'DEMO');
    const guardar = (archivo, contenido) => {
        const destino = path.join(raiz, archivo);
        fs.mkdirSync(path.dirname(destino), { recursive: true });
        fs.writeFileSync(destino, contenido);
    };
    guardar('Iniciar-FaregasDemo.cjs', fs.readFileSync(origen));
    guardar('faregas-demo.env.example', fs.readFileSync(plantilla));
    guardar('ca.pem', 'CA sintética sin conexión real');
    guardar('BACKEND/config/environment-validator.js',
        fs.readFileSync(path.join(__dirname, '../../../config/environment-validator.js')));
    guardar('BACKEND/app.js', `
        const assert = require('node:assert/strict');
        assert.equal(process.env.APP_DATABASE_ENVIRONMENT, 'DEMO');
        assert.equal(process.env.NUBEFACT_ENABLED, 'false');
        assert.equal(process.env.DB_NAME, 'faregas_demo_qa');
        assert.equal(process.env.PGSSLMODE, 'verify-full');
        assert.equal(process.env.NUBEFACT_TOKEN, undefined);
        assert.equal(process.env.FAREGAS_DB_ENABLED, undefined);
        assert.equal(require('./config/database').faregasDbEnabled, true);
        console.log('ARRANQUE DE PRUEBA SIN RED');
    `);
    guardar('BACKEND/config/database.js', `
        const databaseEnabled = process.env.FAREGAS_DB_ENABLED === undefined;
        module.exports = { faregasDbEnabled: databaseEnabled };
    `);
    guardar('BACKEND/node_modules/dotenv/index.js',
        `module.exports = require(${JSON.stringify(require.resolve('dotenv'))});`);
    const pg = (base, ruc, tls = true) => guardar('BACKEND/node_modules/pg/index.js', String.raw`
        const assert = require('node:assert/strict');
        module.exports.Client = class {
            constructor(options) {
                assert.equal(options.host, 'base-qa.example.invalid');
                assert.equal(options.database, 'faregas_demo_qa');
                assert.equal(options.ssl.rejectUnauthorized, true);
                assert.ok(options.ssl.ca.length);
            }
            async connect() {}
            async end() {}
            async query(sql, parametros) {
                if (sql === 'BEGIN READ ONLY') { this.lectura = true; return {}; }
                assert.equal(this.lectura, true);
                if (sql === 'ROLLBACK') return {};
                if (sql.includes('current_database()')) return { rows: [{
                    base: ${JSON.stringify(base)}, rol: 'faregas_demo_qa', solo_lectura: true, tls: ${tls}
                }] };
                assert.match(sql, /^\s*SELECT e\.ruc/);
                assert.deepEqual(parametros, ['SURCO_QA']);
                return { rows: [{ ruc: ${JSON.stringify(ruc)} }] };
            }
        };
    `);

    const perfil = fs.readFileSync(plantilla, 'utf8')
        .replace(/^DB_HOST=$/m, 'DB_HOST=base-qa.example.invalid')
        .replace(/^DB_PORT=$/m, 'DB_PORT=5432')
        .replace(/^DB_USER=$/m, 'DB_USER=faregas_demo_qa')
        .replace(/^DB_PASSWORD=$/m, 'DB_PASSWORD=solo-prueba')
        .replace(/^JWT_SECRET_FAREGAS=$/m, 'JWT_SECRET_FAREGAS=solo-prueba')
        .replace(/^FAREGAS_NUBEFACT_DEMO_FAREGAS_RUC=$/m, 'FAREGAS_NUBEFACT_DEMO_FAREGAS_RUC=00000000001');
    const perfilRuta = 'CONFIG/nubefact-demo.env';
    guardar(perfilRuta, perfil);
    const ejecutar = (accion = '--prevalidar', bandera) => spawnSync(process.execPath,
        [path.join(raiz, 'Iniciar-FaregasDemo.cjs'), accion, path.join(raiz, 'ca.pem'), 'SURCO_QA'], {
            encoding: 'utf8',
            env: Object.fromEntries(Object.entries({
                ...process.env, DB_NAME: 'inspeccion', NUBEFACT_ENABLED: 'true',
                NUBEFACT_TOKEN: 'heredado-sintetico', FAREGAS_DB_ENABLED: bandera
            }).filter(([, valor]) => valor !== undefined))
        });

    await t.test('deja la emisión apagada y prueba el arranque únicamente en la copia', () => {
        pg('faregas_demo_qa', '00000000001');
        for (const bandera of [undefined, 'true', 'false']) {
            const resultado = ejecutar('--arrancar-qa', bandera);
            assert.equal(resultado.status, 0, resultado.stderr);
            assert.match(resultado.stdout, /ARRANQUE DE PRUEBA SIN RED/);
        }
    });
    await t.test('rechaza identidad, TLS y emisor incompatibles', () => {
        for (const escenario of [
            ['inspeccion', '00000000001'],
            ['faregas_demo_qa', '00000000001', false],
            ['faregas_demo_qa', '00000000002']
        ]) {
            pg(...escenario);
            const resultado = ejecutar('--arrancar-qa');
            assert.equal(resultado.status, 1, resultado.stderr);
            assert.doesNotMatch(resultado.stdout, /ARRANQUE DE PRUEBA/);
        }
    });
    await t.test('rechaza inspeccion, variables ajenas y emisión habilitada antes de la sonda', () => {
        pg('faregas_demo_qa', '00000000001');
        for (const prueba of [
            perfil.replace(/^DB_NAME=.*$/m, 'DB_NAME=inspeccion'),
            perfil + '\nFAREGAS_DB_ENABLED=true\n',
            perfil + '\nNODE_OPTIONS=--enable-source-maps\n',
            perfil.replace('NUBEFACT_ENABLED=false', 'NUBEFACT_ENABLED=true')
                .replace('FAREGAS_NUBEFACT_DEMO_AUTORIZADO=false', 'FAREGAS_NUBEFACT_DEMO_AUTORIZADO=true')
        ]) {
            guardar(perfilRuta, prueba);
            const resultado = ejecutar('--arrancar-qa');
            assert.equal(resultado.status, 1, resultado.stderr);
            assert.equal(resultado.stdout, '');
        }
    });
});

test('el pool con la condición reportada en AWS conserva la base y TLS con las tres variantes de la bandera', () => {
    const actual = fs.readFileSync(path.join(__dirname, '../../../config/database.js'), 'utf8');
    const condicionLocal = /process\.env\.FAREGAS_DB_ENABLED === undefined\s*\|\| process\.env\.FAREGAS_DB_ENABLED === 'true'/;
    assert.match(actual, condicionLocal);
    const condicionAws = actual.replace(condicionLocal, 'process.env.FAREGAS_DB_ENABLED === undefined');
    assert.equal(comprobarPool(condicionAws, Client, undefined), true);
    assert.equal(comprobarPool(condicionAws, Client, 'true'), false);
    assert.equal(comprobarPool(condicionAws, Client, 'false'), false);
    assert.equal(comprobarPool(actual, Client, 'true'), true);
});

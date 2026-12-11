const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const tls = require('node:tls');
const { Pool } = require('pg');
const cron = require('node-cron');

test('arranque HTTP de FAREGAS con PostgreSQL, listener y CRON controlados por mocks', async (t) => {
    const never = () => assert.fail('Esta prueba no admite conexiones reales');
    t.mock.method(net.Socket.prototype, 'connect', never);
    t.mock.method(tls, 'connect', never);
    t.mock.method(globalThis, 'fetch', never);
    const connect = t.mock.method(Pool.prototype, 'connect', never);
    const schedule = t.mock.method(cron, 'schedule', () => ({ stop() {} }));
    const listen = t.mock.method(net.Server.prototype, 'listen', function () { return this; });
    const poolQuery = t.mock.method(Pool.prototype, 'query');
    const frontend = fs.mkdtempSync(path.join(os.tmpdir(), 'faregas-spa-test-'));
    t.after(() => {
        fs.unlinkSync(path.join(frontend, 'index.html'));
        fs.unlinkSync(path.join(frontend, 'main.js'));
        fs.rmdirSync(frontend);
    });
    fs.writeFileSync(path.join(frontend, 'index.html'), '<h1>FAREGAS SPA QA</h1>');
    fs.writeFileSync(path.join(frontend, 'main.js'), '/* asset sintético */');

    Object.assign(process.env, {
        NODE_ENV: 'test', APP_DATABASE_ENVIRONMENT: 'DESARROLLO',
        NUBEFACT_ENVIRONMENT: '', NUBEFACT_ENABLED: 'false', NUBEFACT_SIMULATION_ENABLED: 'false',
        NUBEFACT_NOTAS_AUTO_EMISSION_ENABLED: 'true', NUBEFACT_RECONCILIATION_ENABLED: 'true',
        NUBEFACT_NOTAS_RECONCILIATION_ENABLED: 'true', FAREGAS_CONTINGENCIA_ENABLED: 'true',
        FAREGAS_DB_ENABLED: 'false', FAREGAS_CRON_ENABLED: 'true', AUTH_DISABLED: 'false',
        JWT_SECRET_FAREGAS: 'fixture-sintetico-arranque', PORT: '3001', HOST: '192.0.2.17',
        FRONTEND_DIR: frontend
    });

    // Load the environment loader in test mode to keep local .env files out of
    // the test, then exercise the real startup path outside NODE_ENV=test.
    require('../../../config/env-loader');
    process.env.NODE_ENV = 'development';
    const { app } = require('../../../app');
    const pool = require('../../../config/database');
    const [port, host, onListening] = listen.mock.calls[0].arguments;
    assert.equal(port, '3001');
    assert.equal(host, '192.0.2.17');
    onListening();
    assert.equal(schedule.mock.callCount(), 0);
    assert.equal(connect.mock.callCount(), 0);
    assert.equal(poolQuery.mock.callCount(), 0);
    await assert.rejects(pool.connect(), { code: 'FAREGAS_DB_DISABLED' });
    await assert.rejects(pool.query('SELECT 1'), { code: 'FAREGAS_DB_DISABLED' });
    assert.equal(connect.mock.callCount(), 0);

    const get = (url, accept = 'text/html') => new Promise((resolve, reject) => {
        const req = new http.IncomingMessage(new net.Socket());
        req.method = 'GET';
        req.url = url;
        req.headers = { accept };
        const res = new http.ServerResponse(req);
        const chunks = [];
        res.write = (chunk) => { chunks.push(Buffer.from(chunk)); return true; };
        res.end = (chunk) => {
            if (chunk) chunks.push(Buffer.from(chunk));
            resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString() });
            res.emit('finish');
            return res;
        };
        app.handle(req, res, (error) => {
            if (error) reject(error);
            else resolve({ status: 404, body: '' });
        });
    });

    assert.deepEqual(JSON.parse((await get('/api/health')).body), {
        status: 'online', empresa: 'FAREGAS S.A.C.', database: 'disabled'
    });
    assert.equal((await get('/api/ready')).status, 503);
    assert.equal((await get('/api/faregas/usuarios')).status, 503);
    assert.equal((await get('/api/externos/dni/00000000')).status, 503);
    assert.match((await get('/')).body, /FAREGAS SPA QA/);
    assert.match((await get('/faregas/inicio')).body, /FAREGAS SPA QA/);
    assert.match((await get('/main.js')).body, /asset sintético/);
    assert.equal((await get('/no-existe.js')).status, 404);

    // Exercise both handlers with controlled database outcomes. The real pool
    // above has already verified that its disabled guard cannot acquire a client.
    pool.faregasDbEnabled = true;
    const query = t.mock.method(pool, 'query', async () => ({}));
    assert.equal(JSON.parse((await get('/api/health')).body).database, 'not_checked');
    assert.equal(query.mock.callCount(), 0);
    assert.equal((await get('/api/ready')).status, 200);
    assert.equal(query.mock.calls[0].arguments[0].text, 'SELECT 1');
    query.mock.mockImplementation(async () => { throw new Error('detalle interno de la conexión'); });
    assert.deepEqual(JSON.parse((await get('/api/ready')).body), {
        status: 'not_ready', database: 'unavailable'
    });
    query.mock.mockImplementation(async () => { throw Object.assign(new Error(), { code: 'FAREGAS_DB_NOT_CONFIGURED' }); });
    assert.deepEqual(JSON.parse((await get('/api/ready')).body), {
        status: 'not_ready', database: 'not_configured'
    });
    assert.equal((await get('/api/no-existe')).status, 404);

    const { startCronJobs, stopCronJobs } = require('../../../cron_jobs');
    t.after(stopCronJobs);
    process.env.FAREGAS_CRON_ENABLED = 'false';
    assert.equal(startCronJobs().tareasRegistradas, 0);
    assert.equal(schedule.mock.callCount(), 0);
    process.env.FAREGAS_CRON_ENABLED = 'true';
    assert.equal(startCronJobs().tareasRegistradas, 2);
    const callsBeforeTicks = query.mock.callCount();
    for (const call of schedule.mock.calls) {
        await call.arguments[1]();
    }
    assert.equal(query.mock.callCount(), callsBeforeTicks);
    assert.equal(connect.mock.callCount(), 0);

    // Reimport the pool with database access requested but without explicit
    // configuration. Neither import nor connection should fall back to pg defaults.
    const databaseModule = require.resolve('../../../config/database');
    delete require.cache[databaseModule];
    process.env.FAREGAS_DB_ENABLED = 'true';
    delete process.env.DB_HOST;
    const queriesBeforeImport = poolQuery.mock.callCount();
    const unconfiguredPool = require(databaseModule);
    assert.equal(unconfiguredPool.faregasDbEnabled, true);
    assert.equal(poolQuery.mock.callCount(), queriesBeforeImport);
    await assert.rejects(unconfiguredPool.query('SELECT 1'), { code: 'FAREGAS_DB_NOT_CONFIGURED' });
    assert.equal(connect.mock.callCount(), 0);
});

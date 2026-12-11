require('./env-loader');
const { Pool } = require('pg');

// Preserve the existing default for configured deployments. An explicit disabled
// mode lets infrastructure validate HTTP and the frontend before provisioning the database.
const databaseEnabled = process.env.FAREGAS_DB_ENABLED === undefined
    || process.env.FAREGAS_DB_ENABLED === 'true';
const requiredEnvVars = [
    'DB_USER',
    'DB_HOST',
    'DB_NAME',
    'DB_PASSWORD',
    'DB_PORT'
];

const missingEnvVars = requiredEnvVars.filter((envVar) => {
    return !process.env[envVar]?.trim();
});
const port = Number(process.env.DB_PORT);
const validPort = Number.isInteger(port) && port >= 1 && port <= 65535;

if (databaseEnabled && (missingEnvVars.length > 0 || !validPort)) {
    console.error('❌ Faltan variables de entorno para PostgreSQL:');
    console.error(missingEnvVars.join(', ') || 'DB_PORT inválido');
}

const pool = new Pool({
    user: process.env.DB_USER,
    host: process.env.DB_HOST,
    database: process.env.DB_NAME,
    password: process.env.DB_PASSWORD,
    port,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000
});

const reportPostgresError = (error) => {
    const code = /^[A-Z0-9_]+$/.test(error?.code || '') ? error.code : 'SIN_CODIGO';
    console.error('[PostgreSQL] Error de conexión:', code);
};

// Un reset de la conexión puede emitirse como evento del Client después de
// liberar el pool. Sin listener, Node termina todo el proceso aunque la
// promesa del cron ya haya sido capturada.
pool.on('error', reportPostgresError);

const connectOriginal = pool.connect.bind(pool);
const clientesConManejo = new WeakSet();
const registrarCliente = (client) => {
    if (client && !clientesConManejo.has(client)) {
        clientesConManejo.add(client);
        client.on('error', reportPostgresError);
    }
    return client;
};

pool.connect = (...args) => {
    const callback = args.at(-1);
    const code = !databaseEnabled
        ? 'FAREGAS_DB_DISABLED'
        : missingEnvVars.length > 0 || !validPort ? 'FAREGAS_DB_NOT_CONFIGURED' : null;
    if (code) {
        const error = Object.assign(new Error('PostgreSQL no está habilitado o configurado.'), { code });
        if (typeof callback === 'function') {
            process.nextTick(callback, error);
            return;
        }
        return Promise.reject(error);
    }

    if (typeof callback === 'function') {
        args.pop();
        return connectOriginal(...args, (error, client, release) => {
            callback(error, registrarCliente(client), release);
        });
    }
    return connectOriginal(...args).then(registrarCliente);
};

pool.faregasDbEnabled = databaseEnabled;
module.exports = pool;

const { createDecipheriv, createHash } = require('node:crypto');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const { isIP } = require('node:net');

function derivarClave(candidata) {
    const valor = candidata.trim();
    if (!valor) throw new Error('No hay candidata.');
    return /^[0-9a-f]{64}$/i.test(valor) ? Buffer.from(valor, 'hex')
        : createHash('sha256').update(valor, 'utf8').digest();
}

function autenticar(fila, clave) {
    const cifrado = Buffer.from(fila.ciphertext, 'base64');
    const iv = Buffer.from(fila.iv, 'base64');
    const etiqueta = Buffer.from(fila.tag, 'base64');
    if (!cifrado.length || iv.length !== 12 || etiqueta.length !== 16
        || cifrado.toString('base64') !== fila.ciphertext || iv.toString('base64') !== fila.iv
        || etiqueta.toString('base64') !== fila.tag) return false;
    let texto;
    let final;
    try {
        const descifrador = createDecipheriv('aes-256-gcm', clave, iv, { authTagLength: 16 });
        descifrador.setAuthTag(etiqueta);
        texto = descifrador.update(cifrado);
        final = descifrador.final();
        return true;
    } catch {
        return false;
    } finally {
        texto?.fill(0);
        final?.fill(0);
    }
}

async function comprobar(cliente, clave, usuario) {
    await cliente.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    try {
        await cliente.query("SET LOCAL statement_timeout = '5s'");
        await cliente.query("SET LOCAL lock_timeout = '2s'");
        await cliente.query('SET LOCAL search_path = pg_catalog');
        const { rows: [contexto] } = await cliente.query(`
            SELECT current_database() AS base, current_user AS rol,
                   current_setting('transaction_read_only') AS solo_lectura,
                   row_security_active('public.fg_credencial_custodia'::regclass) AS rls,
                   EXISTS (SELECT 1 FROM pg_stat_ssl WHERE pid = pg_backend_pid() AND ssl) AS tls
        `);
        if (contexto?.base !== 'inspeccion' || contexto.rol !== usuario || contexto.solo_lectura !== 'on'
            || contexto.rls !== false || contexto.tls !== true) throw new Error('Contexto incorrecto.');

        const { rows } = await cliente.query(`
            SELECT algoritmo, version_clave, ciphertext, iv, tag
            FROM public.fg_credencial_custodia
            LIMIT 3
        `);
        if (rows.length !== 2 || rows.some(fila => fila.algoritmo !== 'aes-256-gcm' || fila.version_clave !== 1
            || [fila.ciphertext, fila.iv, fila.tag].some(valor => typeof valor !== 'string'))) {
            throw new Error('El inventario cambió.');
        }
        return rows.map(fila => autenticar(fila, clave)).every(Boolean);
    } finally {
        await cliente.query('ROLLBACK');
    }
}

async function main() {
    const [ca, ...extras] = process.argv.slice(2);
    if (!ca || extras.length || process.stdin.isTTY) throw new Error('Parámetros inválidos.');
    const entrada = fs.readFileSync(0);
    let clave;
    try { clave = derivarClave(entrada.toString('utf8')); } finally { entrada.fill(0); }

    let cliente;
    try {
        const desdeBackend = createRequire('C:/FAREGAS/BACKEND/package.json');
        const { parse } = desdeBackend('dotenv');
        const { Client } = desdeBackend('pg');
        const config = parse(fs.readFileSync('C:/FAREGAS/CONFIG/prevalidacion.env'));
        const port = Number(config.DB_PORT);
        if (config.DB_NAME !== 'inspeccion' || !config.DB_USER?.trim() || !config.DB_PASSWORD
            || !/^[a-z0-9.-]+$/i.test(config.DB_HOST || '') || !config.DB_HOST.includes('.') || isIP(config.DB_HOST)
            || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Perfil incorrecto.');
        cliente = new Client({
            host: config.DB_HOST, port, database: config.DB_NAME, user: config.DB_USER,
            password: config.DB_PASSWORD, connectionTimeoutMillis: 5000, statement_timeout: 5000,
            application_name: 'faregas_validar_clave_readonly',
            options: '-c default_transaction_read_only=on',
            ssl: { ca: fs.readFileSync(ca), rejectUnauthorized: true }
        });
        await cliente.connect();
        return await comprobar(cliente, clave, config.DB_USER);
    } finally {
        clave.fill(0);
        if (cliente) await cliente.end().catch(() => {});
    }
}

if (require.main === module) {
    main().then(valida => {
        console.log(valida ? 'CLAVE_COMPATIBLE' : 'CLAVE_INCOMPATIBLE');
        process.exitCode = valida ? 0 : 1;
    }).catch(() => {
        console.log('CLAVE_INCOMPATIBLE');
        process.exitCode = 2;
    });
}

module.exports = { derivarClave, comprobar };

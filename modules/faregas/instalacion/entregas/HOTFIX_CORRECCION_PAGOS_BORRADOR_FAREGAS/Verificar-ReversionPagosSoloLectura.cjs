const fs = require('node:fs');
const { createRequire } = require('node:module');
const { isIP } = require('node:net');

async function comprobarReversion(client) {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    try {
        const { rows: [ctx] } = await client.query(
            "SELECT current_database() AS base,current_user AS rol,current_setting('transaction_read_only') AS lectura," +
            ' (SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS tls'
        );
        if (ctx.base !== 'inspeccion' || ctx.rol !== 'faregas_app_user' || ctx.lectura !== 'on' || ctx.tls !== true) {
            return 'CONTEXTO_POSTGRES_NO_VERIFICADO';
        }
        const { rows: [resultado] } = await client.query(
            "SELECT (SELECT count(*) FROM pg_class c WHERE c.oid IN ('public.fg_pago'::regclass,'public.fg_auditoria_acceso'::regclass)" +
            ' AND NOT c.relrowsecurity) = 2 AS visibilidad, ' +
            "NOT EXISTS(SELECT 1 FROM public.fg_pago WHERE estado='REV') AND " +
            "NOT EXISTS(SELECT 1 FROM public.fg_auditoria_acceso WHERE evento='PAGO_BORRADOR_REVERTIDO') AS sin_correcciones"
        );
        if (!resultado.visibilidad) return 'VISIBILIDAD_POSTGRES_LIMITADA';
        return resultado.sin_correcciones ? 'SIN_CORRECCIONES_REGISTRADAS' : 'REVERSION_INSEGURA_CON_CORRECCIONES';
    } finally {
        await client.query('ROLLBACK');
    }
}

async function main(ca) {
    const local = createRequire('C:/FAREGAS/BACKEND/package.json');
    const { Client } = local('pg');
    const datos = local('dotenv').parse(fs.readFileSync('C:/FAREGAS/CONFIG/prevalidacion.env'));
    const port = Number(datos.DB_PORT);
    if (datos.DB_NAME !== 'inspeccion' || datos.DB_USER !== 'faregas_app_user' || !datos.DB_PASSWORD ||
        !/^[a-z0-9.-]+$/i.test(datos.DB_HOST || '') || !datos.DB_HOST.includes('.') || isIP(datos.DB_HOST) ||
        !Number.isInteger(port) || port < 1 || port > 65535) return 'PERFIL_POSTGRES_NO_VERIFICADO';
    const cliente = new Client({
        host: datos.DB_HOST, port, database: datos.DB_NAME, user: datos.DB_USER, password: datos.DB_PASSWORD,
        ssl: { ca: fs.readFileSync(ca), rejectUnauthorized: true },
        connectionTimeoutMillis: 5000, options: '-c default_transaction_read_only=on -c statement_timeout=5000 -c lock_timeout=2000',
        application_name: 'faregas_reversion_pagos_solo_lectura'
    });
    try {
        await cliente.connect();
        return await comprobarReversion(cliente);
    } finally {
        await cliente.end().catch(() => {});
    }
}

if (require.main === module) {
    main(process.argv[2]).then(resultado => {
        console.log(resultado);
        process.exitCode = resultado === 'SIN_CORRECCIONES_REGISTRADAS' ? 0 : 1;
    }).catch(error => {
        const codigo = /^[A-Z0-9_]+$/.test(error?.code || '') ? error.code : 'SIN_CODIGO';
        console.log('SONDA_REVERSION_FALLO', codigo);
        process.exitCode = 1;
    });
}

module.exports = { comprobarReversion };

#!/usr/bin/env node
/*
 * Reinicio controlado del inventario de correlativos DG, hojas y stickers de FAREGAS.
 *
 * No usa la conexión del .env de la aplicación (su pool queda desactivado): el destino se indica siempre de forma explícita,
 * para no apuntar por error a otra base. La simulación muestra base, servidor y puerto antes de cualquier ejecución.
 * La contraseña se toma de PGPASSWORD. En RDS: --ssl --ca C:\FAREGAS\CONFIG\rds-global-bundle.pem (verifica el certificado del servidor).
 *
 *   Simulación (por defecto, solo lectura):
 *     node Reiniciar-Inventario-Correlativos.js --host 127.0.0.1 --puerto 5432 --base inspeccion --usuario X
 *   Ensayo (ejecuta, valida y revierte):
 *     ... --ejecutar --ensayo --confirmar "REINICIAR <base>@<servidor>:<puerto> <AAAAMMDD>"
 *   Ejecución (requiere autorización expresa por escrito):
 *     ... --ejecutar --confirmar "REINICIAR <base>@<servidor>:<puerto> <AAAAMMDD>" --motivo "..."
 *
 * La simulación imprime la frase exacta. Sale con 0 si terminó, 2 si está bloqueado, 1 ante cualquier error.
 */
const path = require('node:path');
const { Client } = require(require.resolve('pg', { paths: [path.join(__dirname, '..', '..', '..')] }));

const argumentos = (lista) => {
    const salida = {};
    for (let i = 0; i < lista.length; i += 1) {
        const clave = lista[i].replace(/^--/, '');
        const siguiente = lista[i + 1];
        if (siguiente === undefined || siguiente.startsWith('--')) salida[clave] = true;
        else { salida[clave] = siguiente; i += 1; }
    }
    return salida;
};

const main = async () => {
    const a = argumentos(process.argv.slice(2));
    for (const requerido of ['host', 'puerto', 'base', 'usuario']) {
        if (!a[requerido] || a[requerido] === true) throw Object.assign(new Error(`Falta --${requerido}`), { code: 'PARAMETRO_FALTANTE' });
    }
    // El servicio carga la configuración de la aplicación al importarse. Se desactiva su pool para que nunca se use.
    process.env.FAREGAS_DB_ENABLED = 'false';
    const reinicio = require('../services/faregas-correlativos-reinicio.service');
    const client = new Client({ host: a.host, port: Number(a.puerto), database: a.base, user: a.usuario, password: process.env.PGPASSWORD,
        application_name: 'faregas-reinicio-correlativos', ssl: a.ssl ? { rejectUnauthorized: true, ...(typeof a.ca === 'string' ? { ca: require('node:fs').readFileSync(a.ca, 'utf8') } : {}) } : undefined });
    await client.connect();
    try {
        const resultado = await reinicio.reiniciar(client, {
            ejecutar: a.ejecutar === true, ensayo: a.ensayo === true, confirmacion: typeof a.confirmar === 'string' ? a.confirmar : '',
            motivo: typeof a.motivo === 'string' ? a.motivo : undefined
        });
        process.stdout.write(`${JSON.stringify(resultado, null, 2)}\n`);
        if (resultado.modo === 'SIMULACION' && !resultado.ejecutable) process.exitCode = 2;
    } finally {
        await client.end();
    }
};

main().catch((error) => {
    process.stderr.write(`${JSON.stringify({ error: error.code || 'ERROR', mensaje: error.message, esperada: error.esperada,
        bloqueos: error.bloqueos, errores: error.errores }, null, 2)}\n`);
    process.exitCode = error.code === 'REINICIO_BLOQUEADO' ? 2 : 1;
});

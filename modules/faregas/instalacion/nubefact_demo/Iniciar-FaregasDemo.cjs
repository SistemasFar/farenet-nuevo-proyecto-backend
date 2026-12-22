const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createRequire } = require('node:module');

async function main() {
    const [accion, caRuta, sede, ...extra] = process.argv.slice(2);
    assert.ok(['--prevalidar', '--arrancar-qa'].includes(accion) && caRuta && sede && extra.length === 0,
        'Uso: node Iniciar-FaregasDemo.cjs --prevalidar|--arrancar-qa <CA RDS PEM> <clave de sede QA>');

    const raiz = fs.realpathSync(__dirname);
    assert.equal(path.basename(raiz).toUpperCase(), 'DEMO', 'Instale este lanzador en la raíz de FAREGAS DEMO.');
    function rutaEnDemo(relativa) {
        const ruta = fs.realpathSync(path.join(raiz, relativa));
        const diferencia = path.relative(raiz, ruta);
        assert.ok(diferencia && !path.isAbsolute(diferencia) && diferencia.split(path.sep)[0] !== '..',
            'Se detectó una ruta que sale de la instalación DEMO.');
        return ruta;
    }

    const backend = rutaEnDemo('BACKEND');
    const perfil = rutaEnDemo('CONFIG/nubefact-demo.env');
    const desdeBackend = createRequire(rutaEnDemo('BACKEND/app.js'));
    const { parse } = desdeBackend('dotenv');
    const valores = parse(fs.readFileSync(perfil));
    const permitidas = parse(fs.readFileSync(rutaEnDemo('faregas-demo.env.example')));
    assert.ok(Object.keys(valores).every(clave => Object.hasOwn(permitidas, clave)),
        'El perfil incluye variables fuera de la plantilla.');
    for (const clave of ['HOST', 'PORT', 'APP_DATABASE_ENVIRONMENT', 'NUBEFACT_ENVIRONMENT',
        'FAREGAS_NUBEFACT_DEMO_ONLY', 'NUBEFACT_CORRELATIVOS_V2_ENABLED', 'MTC_ENABLED',
        'FARENET_LEGACY_ROUTES_ENABLED', 'FARENET_LEGACY_CRON_ENABLED', 'FAREGAS_CRON_ENABLED',
        'FAREGAS_CONTINGENCIA_ENABLED', 'FAREGAS_CONTINGENCIA_CRON_AUTO', 'NUBEFACT_ENVIAR_SUNAT',
        'NUBEFACT_ENVIAR_CLIENTE', 'NUBEFACT_PRODUCTION_CONFIRMED', 'NUBEFACT_SIMULATION_ENABLED',
        'NUBEFACT_ALLOW_LEGACY_CREDENTIAL_KEYS', 'NUBEFACT_ALLOW_GLOBAL_FALLBACK', 'NUBEFACT_RECONCILIATION_ENABLED',
        'NUBEFACT_NOTAS_RECONCILIATION_ENABLED', 'NUBEFACT_NOTAS_AUTO_EMISSION_ENABLED',
        'NUBEFACT_FAREGAS_DEMO_CREDENTIAL_ALIAS']) {
        assert.ok(valores[clave] === permitidas[clave], `Valor DEMO incorrecto: ${clave}.`);
    }
    assert.match(valores.DB_NAME || '', /^faregas_demo(?:_[a-z0-9_]+)?$/);
    assert.ok(valores.DB_NAME === valores.FAREGAS_NUBEFACT_DEMO_DATABASE, 'DB_NAME no coincide con la base DEMO.');
    assert.match(valores.DB_USER || '', /^faregas_demo_[a-z0-9_]+$/, 'Se requiere un rol propio de FAREGAS DEMO.');
    assert.ok(valores.JWT_SECRET_FAREGAS?.trim(), 'Falta el JWT exclusivo de DEMO.');
    assert.match(valores.FAREGAS_NUBEFACT_DEMO_FAREGAS_RUC || '', /^\d{11}$/, 'Falta el RUC del emisor DEMO.');
    const conEmision = valores.NUBEFACT_ENABLED === 'true';
    assert.ok(['true', 'false'].includes(valores.NUBEFACT_ENABLED)
        && valores.FAREGAS_NUBEFACT_DEMO_AUTORIZADO === valores.NUBEFACT_ENABLED,
    'Las dos banderas de autorización deben coincidir.');
    if (conEmision) {
        assert.ok(accion === '--prevalidar', 'Este parche sólo arranca QA con la emisión deshabilitada.');
        assert.ok(['APLICA', 'NO_APLICA'].includes(valores.NUBEFACT_DETRACCION_DECISION),
            'Falta la decisión de Contabilidad sobre detracción.');
    }

    const ca = fs.realpathSync(caRuta);
    const env = {};
    for (const clave of ['SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'PATH']) {
        if (process.env[clave]) env[clave] = process.env[clave];
    }
    Object.assign(env, valores, {
        APP_ENV_FILE: perfil, NODE_ENV: 'development', AUTH_DISABLED: 'false',
        PGSSLMODE: 'verify-full', NODE_EXTRA_CA_CERTS: ca
    });
    const validar = spawnSync(process.execPath, ['-e', `
        require('./config/environment-validator').validateEnvironment();
        if (process.env.NUBEFACT_ENABLED === 'true') {
            const demo = require('./modules/faregas/services/faregas-nubefact-demo.policy');
            demo.validarConfiguracionDemo();
            demo.validarCredencialesDemo(demo.obtenerCredenciales('FAREGAS', 'DEMO'));
        }
    `], { cwd: backend, env, stdio: 'ignore' });
    assert.ok(validar.status === 0, 'El validador o la política DEMO rechazaron el perfil.');

    // El explorador de base abre sólo una transacción de lectura y valida TLS con la CA suministrada.
    const { Client } = desdeBackend('pg');
    const cliente = new Client({
        host: valores.DB_HOST, port: Number(valores.DB_PORT), database: valores.DB_NAME,
        user: valores.DB_USER, password: valores.DB_PASSWORD, connectionTimeoutMillis: 5000,
        statement_timeout: 5000, ssl: { ca: fs.readFileSync(ca), rejectUnauthorized: true }
    });
    try {
        await cliente.connect();
        await cliente.query('BEGIN READ ONLY');
        const { rows: [identidad] } = await cliente.query(`
            SELECT current_database() AS base, current_user AS rol,
                current_setting('transaction_read_only') = 'on' AS solo_lectura,
                EXISTS (SELECT 1 FROM pg_stat_ssl WHERE pid = pg_backend_pid() AND ssl) AS tls
        `);
        assert.ok(identidad?.base === valores.DB_NAME && identidad.rol === valores.DB_USER
            && identidad.solo_lectura && identidad.tls, 'La identidad PostgreSQL DEMO no se pudo comprobar.');
        const { rows } = await cliente.query(`
            SELECT e.ruc
            FROM public.fg_planta p
            JOIN public.fg_empresa e ON e.key = p.empresa_key AND e.activo
            JOIN public.fg_empresa_facturador f ON f.empresa_key = e.key AND f.activo
            WHERE p.key = $1 AND p.activo AND f.proveedor = 'NUBEFACT'
              AND f.entorno = 'DEMO' AND f.credencial_clave = 'FAREGAS'
        `, [sede]);
        assert.ok(rows.length === 1 && rows[0].ruc === valores.FAREGAS_NUBEFACT_DEMO_FAREGAS_RUC,
            'La sede no tiene un único emisor DEMO FAREGAS con el RUC esperado.');
        await cliente.query('ROLLBACK');
        console.log('Base y rol DEMO verificados por TLS. Emisor confirmado. Consulta de solo lectura.');
    } finally {
        await cliente.end().catch(() => {});
    }

    if (accion === '--arrancar-qa') {
        const app = spawnSync(process.execPath, ['app.js'], { cwd: backend, env, stdio: 'inherit' });
        process.exitCode = app.status ?? 1;
    }
}

main().catch(error => {
    if (error.code === 'ERR_ASSERTION' && !error.generatedMessage) console.error(error.message);
    else console.error('Prevalidación DEMO rechazada. Revise archivos, CA y acceso PostgreSQL del rol QA.');
    process.exitCode = 1;
});

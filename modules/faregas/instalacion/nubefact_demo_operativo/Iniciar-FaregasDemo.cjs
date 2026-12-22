'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createRequire } = require('node:module');

const TIPOS_SERIES_DEMO_REQUERIDOS = Object.freeze([
    { tipo: 'FACTURA', prefijo: 'F' },
    { tipo: 'BOLETA', prefijo: 'B' },
    { tipo: 'NOTA_CREDITO_FACTURA', prefijo: 'F' },
    { tipo: 'NOTA_CREDITO_BOLETA', prefijo: 'B' }
]);

const CLAVES_FIJAS_DEMO = Object.freeze([
    'HOST', 'PORT', 'APP_DATABASE_ENVIRONMENT', 'NUBEFACT_ENVIRONMENT',
    'FAREGAS_NUBEFACT_DEMO_ONLY', 'NUBEFACT_CORRELATIVOS_V2_ENABLED', 'MTC_ENABLED',
    'FARENET_LEGACY_ROUTES_ENABLED', 'FARENET_LEGACY_CRON_ENABLED', 'FAREGAS_CRON_ENABLED',
    'FAREGAS_CONTINGENCIA_ENABLED', 'FAREGAS_CONTINGENCIA_CRON_AUTO', 'NUBEFACT_ENVIAR_SUNAT',
    'NUBEFACT_ENVIAR_CLIENTE', 'NUBEFACT_PRODUCTION_CONFIRMED', 'NUBEFACT_SIMULATION_ENABLED',
    'NUBEFACT_ALLOW_LEGACY_CREDENTIAL_KEYS', 'NUBEFACT_ALLOW_GLOBAL_FALLBACK', 'NUBEFACT_RECONCILIATION_ENABLED',
    'NUBEFACT_NOTAS_RECONCILIATION_ENABLED', 'NUBEFACT_NOTAS_AUTO_EMISSION_ENABLED',
    'NUBEFACT_FAREGAS_DEMO_CREDENTIAL_ALIAS'
]);

function evaluarSeriesDemo(filas) {
    const porTipo = new Map();
    for (const fila of filas) {
        const tipo = String(fila.tipo_comprobante || '').trim().toUpperCase();
        if (!porTipo.has(tipo)) porTipo.set(tipo, []);
        porTipo.get(tipo).push(fila);
    }
    const problemas = [];
    const resumen = [];
    for (const { tipo, prefijo } of TIPOS_SERIES_DEMO_REQUERIDOS) {
        const candidatas = porTipo.get(tipo) || [];
        if (candidatas.length === 0) {
            problemas.push(`${tipo}: falta serie DEMO predeterminada activa`);
            continue;
        }
        if (candidatas.length > 1) {
            problemas.push(`${tipo}: ambigua (${candidatas.length} series DEMO predeterminadas activas)`);
            continue;
        }
        const row = candidatas[0];
        const serie = String(row.serie || '').trim().toUpperCase();
        if (row.autogenerada !== true) {
            problemas.push(`${tipo} (${serie}): autogenerada debe ser TRUE`);
            continue;
        }
        if (!/^[A-Z0-9]{4}$/.test(serie) || !serie.startsWith(prefijo)) {
            problemas.push(`${tipo} (${serie}): formato o prefijo inválido (esperado ${prefijo}XXX)`);
            continue;
        }
        resumen.push(`${tipo}=${serie}(ultimo=${Number(row.ultimo_numero || 0)})`);
    }
    return { ok: problemas.length === 0, problemas, resumen };
}

function validarArgumentos(argv) {
    const [accion, caRuta, sede, ...extra] = argv;
    const accionesValidas = ['--prevalidar', '--arrancar-qa', '--arrancar-emision-demo'];
    assert.ok(accionesValidas.includes(accion) && caRuta && sede,
        'Uso: node Iniciar-FaregasDemo.cjs --prevalidar|--arrancar-qa|--arrancar-emision-demo <CA RDS PEM> <clave sede QA> [--autorizar-emision-demo]');
    const autorizarEmision = extra.includes('--autorizar-emision-demo');
    const restantes = extra.filter(arg => arg !== '--autorizar-emision-demo');
    assert.equal(restantes.length, 0, `Argumentos no reconocidos: ${restantes.join(' ')}`);
    if (accion === '--arrancar-emision-demo') {
        assert.ok(autorizarEmision,
            'El arranque con emisión NubeFact DEMO exige la bandera explícita --autorizar-emision-demo.');
    } else {
        assert.ok(!autorizarEmision,
            '--autorizar-emision-demo sólo puede utilizarse con --arrancar-emision-demo.');
    }
    return { accion, caRuta, sede, autorizarEmision };
}

function validarPerfilDemo(valores, permitidas, { accion, autorizarEmision }) {
    assert.ok(Object.keys(valores).every(clave => Object.hasOwn(permitidas, clave)),
        'El perfil incluye variables fuera de la plantilla faregas-demo.env.example.');
    for (const clave of CLAVES_FIJAS_DEMO) {
        assert.ok(valores[clave] === permitidas[clave], `Valor DEMO obligatorio alterado: ${clave}.`);
    }
    assert.match(valores.DB_NAME || '', /^faregas_demo(?:_[a-z0-9_]+)?$/,
        'DB_NAME debe usar una base aislada faregas_demo o faregas_demo_* (jamás inspeccion).');
    assert.ok(valores.DB_NAME === valores.FAREGAS_NUBEFACT_DEMO_DATABASE,
        'DB_NAME no coincide con FAREGAS_NUBEFACT_DEMO_DATABASE.');
    assert.match(valores.DB_USER || '', /^faregas_demo_[a-z0-9_]+$/,
        'Se requiere un rol dedicado faregas_demo_* (no faregas_app_user ni DBA).');
    assert.ok(valores.DB_HOST?.trim() && valores.DB_PORT?.trim() && valores.DB_PASSWORD?.trim(),
        'Faltan parámetros de conexión PostgreSQL DEMO (DB_HOST, DB_PORT o DB_PASSWORD).');
    assert.ok(valores.JWT_SECRET_FAREGAS?.trim(), 'Falta JWT_SECRET_FAREGAS exclusivo de DEMO.');
    assert.match(valores.FAREGAS_NUBEFACT_DEMO_FAREGAS_RUC || '', /^\d{11}$/,
        'Falta el RUC de 11 dígitos en FAREGAS_NUBEFACT_DEMO_FAREGAS_RUC.');

    const conEmision = valores.NUBEFACT_ENABLED === 'true';
    assert.ok(['true', 'false'].includes(valores.NUBEFACT_ENABLED)
        && valores.FAREGAS_NUBEFACT_DEMO_AUTORIZADO === valores.NUBEFACT_ENABLED,
    'NUBEFACT_ENABLED y FAREGAS_NUBEFACT_DEMO_AUTORIZADO deben coincidir (ambas true o ambas false).');

    if (accion === '--arrancar-qa') {
        assert.ok(!conEmision,
            '--arrancar-qa sólo permite emisión deshabilitada. Para emitir en DEMO use --arrancar-emision-demo --autorizar-emision-demo.');
    }
    if (accion === '--arrancar-emision-demo') {
        assert.ok(autorizarEmision && conEmision,
            '--arrancar-emision-demo exige NUBEFACT_ENABLED=true, FAREGAS_NUBEFACT_DEMO_AUTORIZADO=true y --autorizar-emision-demo.');
    }
    if (conEmision) {
        assert.ok(['APLICA', 'NO_APLICA'].includes(valores.NUBEFACT_DETRACCION_DECISION),
            'Falta la decisión de Contabilidad en NUBEFACT_DETRACCION_DECISION (APLICA o NO_APLICA).');
        assert.ok(valores.FAREGAS_NUBEFACT_DEMO_FAREGAS_API_URL?.trim()
            && valores.FAREGAS_NUBEFACT_DEMO_FAREGAS_TOKEN?.trim(),
        'Faltan FAREGAS_NUBEFACT_DEMO_FAREGAS_API_URL o FAREGAS_NUBEFACT_DEMO_FAREGAS_TOKEN.');
    }
    return { conEmision };
}

async function main() {
    const { accion, caRuta, sede, autorizarEmision } = validarArgumentos(process.argv.slice(2));

    const raiz = fs.realpathSync(__dirname);
    assert.equal(path.basename(raiz).toUpperCase(), 'DEMO', 'Instale este lanzador en C:\\FAREGAS\\DEMO.');
    function rutaEnDemo(relativa) {
        const ruta = fs.realpathSync(path.join(raiz, relativa));
        const diferencia = path.relative(raiz, ruta);
        assert.ok(diferencia && !path.isAbsolute(diferencia) && diferencia.split(path.sep)[0] !== '..',
            `Se detectó una ruta fuera de la instalación DEMO: ${relativa}`);
        return ruta;
    }

    const backend = rutaEnDemo('BACKEND');
    const perfil = rutaEnDemo('CONFIG/nubefact-demo.env');
    const desdeBackend = createRequire(rutaEnDemo('BACKEND/app.js'));
    const { parse } = desdeBackend('dotenv');
    const valores = parse(fs.readFileSync(perfil));
    const permitidas = parse(fs.readFileSync(rutaEnDemo('faregas-demo.env.example')));
    const { conEmision } = validarPerfilDemo(valores, permitidas, { accion, autorizarEmision });

    const ca = fs.realpathSync(caRuta);
    const env = {};
    for (const clave of ['SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'PATH']) {
        if (process.env[clave]) env[clave] = process.env[clave];
    }
    Object.assign(env, valores, {
        APP_ENV_FILE: perfil,
        NODE_ENV: 'development',
        AUTH_DISABLED: 'false',
        PGSSLMODE: 'verify-full',
        NODE_EXTRA_CA_CERTS: ca
    });
    const frontendDemo = path.join(raiz, 'FRONTEND');
    if (fs.existsSync(frontendDemo)) {
        env.FRONTEND_DIR = rutaEnDemo('FRONTEND');
    }

    const validar = spawnSync(process.execPath, ['-e', `
        require('./config/environment-validator').validateEnvironment();
        if (process.env.NUBEFACT_ENABLED === 'true') {
            const demo = require('./modules/faregas/services/faregas-nubefact-demo.policy');
            demo.validarConfiguracionDemo();
            demo.validarCredencialesDemo(demo.obtenerCredenciales('FAREGAS', 'DEMO'));
        }
    `], { cwd: backend, env, encoding: 'utf8' });
    if (validar.status !== 0) {
        const motivo = (validar.stderr || '').trim().split(/\r?\n/).find(l => /Error:|FAIL-CLOSED|Sistemas|Configure|ruta/i.test(l));
        throw new Error(motivo || 'El validador o la política estricta DEMO rechazaron el perfil.');
    }

    const { Client } = desdeBackend('pg');
    const cliente = new Client({
        host: valores.DB_HOST,
        port: Number(valores.DB_PORT),
        database: valores.DB_NAME,
        user: valores.DB_USER,
        password: valores.DB_PASSWORD,
        connectionTimeoutMillis: 5000,
        statement_timeout: 5000,
        ssl: { ca: fs.readFileSync(ca), rejectUnauthorized: true }
    });
    try {
        await cliente.connect();
        await cliente.query('BEGIN READ ONLY');
        const { rows: [identidad] } = await cliente.query(`
            SELECT current_database() AS base,
                   current_user AS rol,
                   current_setting('transaction_read_only') = 'on' AS solo_lectura,
                   EXISTS (SELECT 1 FROM pg_stat_ssl WHERE pid = pg_backend_pid() AND ssl) AS tls
        `);
        assert.ok(
            identidad?.base === valores.DB_NAME
            && identidad.rol === valores.DB_USER
            && identidad.solo_lectura
            && identidad.tls,
            'La identidad PostgreSQL DEMO o el cifrado TLS no se pudieron comprobar.'
        );

        const { rows: emisores } = await cliente.query(`
            SELECT e.key AS empresa_key, e.ruc, e.nombre
            FROM public.fg_planta p
            JOIN public.fg_empresa e ON e.key = p.empresa_key AND e.activo
            JOIN public.fg_empresa_facturador f ON f.empresa_key = e.key AND f.activo
            WHERE p.key = $1
              AND p.activo
              AND f.proveedor = 'NUBEFACT'
              AND f.entorno = 'DEMO'
              AND f.credencial_clave = 'FAREGAS'
        `, [sede]);
        assert.ok(
            emisores.length === 1 && emisores[0].ruc === valores.FAREGAS_NUBEFACT_DEMO_FAREGAS_RUC,
            `La sede '${sede}' no tiene un único emisor DEMO FAREGAS con RUC ${valores.FAREGAS_NUBEFACT_DEMO_FAREGAS_RUC}.`
        );
        const emisor = emisores[0];

        const { rows: seriesRows } = await cliente.query(`
            SELECT s.tipo_comprobante, s.serie, s.ultimo_numero, s.autogenerada
            FROM public.fg_serie_comprobante s
            JOIN public.fg_planta p ON p.key = s.planta_key
            WHERE COALESCE(s.empresa_key, p.empresa_key) = $1
              AND s.proveedor_emision = 'NUBEFACT'
              AND s.entorno_emision = 'DEMO'
              AND s.activo = TRUE
              AND s.es_predeterminada = TRUE
              AND p.activo = TRUE
            ORDER BY s.tipo_comprobante, s.id
        `, [emisor.empresa_key]);
        const seriesCheck = evaluarSeriesDemo(seriesRows);
        if (conEmision && !seriesCheck.ok) {
            throw new Error('Series V2 DEMO incompletas: ' + seriesCheck.problemas.join(' | '));
        }

        await cliente.query('ROLLBACK');
        console.log(
            `OK [solo lectura TLS]: base=${identidad.base}, rol=${identidad.rol}, ` +
            `emisor=${emisor.empresa_key} (RUC ${emisor.ruc}), sede=${sede}, ` +
            `emision=${conEmision ? 'HABILITADA_DEMO' : 'DESHABILITADA'}, ` +
            `seriesV2=${seriesCheck.ok ? seriesCheck.resumen.join(', ') : 'PENDIENTES: ' + seriesCheck.problemas.join('; ')}`
        );
    } finally {
        await cliente.end().catch(() => {});
    }

    if (accion === '--arrancar-qa' || accion === '--arrancar-emision-demo') {
        const modoLabel = accion === '--arrancar-emision-demo'
            ? 'EMISIÓN NUBEFACT DEMO AUTORIZADA (SUNAT=false, CLIENTE=false, PRODUCCION=false)'
            : 'QA SIN EMISIÓN';
        console.log(`Iniciando FAREGAS DEMO en http://${valores.HOST}:${valores.PORT} · modo=${modoLabel}`);
        const app = spawnSync(process.execPath, ['app.js'], { cwd: backend, env, stdio: 'inherit' });
        process.exitCode = app.status ?? 1;
    }
}

if (require.main === module) {
    main().catch(error => {
        if (error?.code === 'ERR_ASSERTION' && !error.generatedMessage) {
            console.error('RECHAZADO:', error.message);
        } else if (error?.message) {
            console.error('RECHAZADO:', error.message);
        } else {
            console.error('RECHAZADO: revise perfil DEMO, CA RDS y conectividad PostgreSQL del rol faregas_demo_*.');
        }
        process.exitCode = 1;
    });
}

module.exports = { evaluarSeriesDemo, validarArgumentos, validarPerfilDemo };


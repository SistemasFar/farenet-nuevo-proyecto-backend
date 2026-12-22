const fs = require('node:fs');
const { createRequire } = require('node:module');
const { isIP } = require('node:net');
const { createCipheriv, createDecipheriv, createHash, randomBytes, publicEncrypt, constants, X509Certificate } = require('node:crypto');

const APP = 'faregas_app_user';
const contextoCopia = Buffer.from('FAREGAS/inspeccion/custodia-v1/1');
const huella = bytes => createHash('sha256').update(bytes).digest('hex').toUpperCase();
function exigir(ok, codigo) {
    if (!ok) throw Object.assign(new Error(codigo), { control: codigo });
}

function cifrarCopia(datos, certificado) {
    const clave = randomBytes(32);
    const iv = randomBytes(12);
    try {
        const cifrador = createCipheriv('aes-256-gcm', clave, iv);
        cifrador.setAAD(contextoCopia);
        const contenido = Buffer.concat([cifrador.update(datos), cifrador.final()]);
        const envuelta = publicEncrypt({
            key: new X509Certificate(certificado).publicKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256'
        }, clave);
        return { formato: 1, clave: envuelta.toString('base64'), iv: iv.toString('base64'),
            tag: cifrador.getAuthTag().toString('base64'), contenido: contenido.toString('base64') };
    } finally { clave.fill(0); }
}

function verificarCopia(paquete, clave, esperado) {
    exigir(paquete.formato === 1 && clave.length === 32, 'FORMATO_COPIA_INVALIDO');
    const lector = createDecipheriv('aes-256-gcm', clave, Buffer.from(paquete.iv, 'base64'), { authTagLength: 16 });
    lector.setAAD(contextoCopia);
    lector.setAuthTag(Buffer.from(paquete.tag, 'base64'));
    let texto, final;
    try {
        texto = lector.update(Buffer.from(paquete.contenido, 'base64'));
        final = lector.final();
        exigir(final.length === 0 && texto.equals(esperado), 'COPIA_V1_DIFERENTE');
    } finally {
        texto?.fill(0);
        final?.fill(0);
    }
}

async function inspeccionar(db, modo) {
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    try {
        await db.query("SET LOCAL search_path = pg_catalog; SET LOCAL statement_timeout = '8s'; SET LOCAL timezone = 'UTC'");
        const { rows: [d] } = await db.query(`
            SELECT current_database() AS base, current_user AS rol,
              current_setting('transaction_read_only') = 'on' AS solo_lectura,
              EXISTS (SELECT 1 FROM pg_stat_ssl WHERE pid = pg_backend_pid() AND ssl) AS tls,
              (SELECT count(*)::int FROM pg_class WHERE oid IN (
                'public.fg_credencial_custodia'::regclass, 'public.fg_usuario_mfa'::regclass
              ) AND relkind = 'r' AND NOT relrowsecurity) = 2 AS tablas,
              to_regclass('public.fg_credencial_custodia_v1_resguardo') IS NOT NULL AS existe_resguardo,
              has_table_privilege('public.fg_credencial_custodia', 'INSERT')
                AND has_table_privilege('public.fg_credencial_custodia', 'UPDATE')
                AND has_sequence_privilege(pg_get_serial_sequence('public.fg_credencial_custodia', 'id'), 'USAGE,UPDATE') AS escritura,
              (SELECT count(*)::int FROM public.fg_credencial_custodia) AS total,
              (SELECT count(*)::int FROM public.fg_credencial_custodia WHERE version_clave = 1 AND
                algoritmo = 'aes-256-gcm' AND ciphertext <> '' AND iv <> '' AND tag <> '') AS v1,
              (SELECT count(*)::int FROM public.fg_credencial_custodia WHERE version_clave = 2 AND
                algoritmo = 'aes-256-gcm') AS v2,
              (SELECT count(*)::int FROM public.fg_usuario_mfa WHERE activo OR secreto_cifrado IS NOT NULL OR
                secreto_iv IS NOT NULL OR secreto_tag IS NOT NULL) AS mfa
        `);
        exigir(d.base === 'inspeccion' && d.rol === APP && d.solo_lectura && d.tls && d.tablas && !d.existe_resguardo,
            'ENTORNO_NO_VERIFICADO');
        exigir(d.escritura, 'PERMISOS_DML_CUSTODIA_INSUFICIENTES');
        exigir(d.v1 === 2 && d.total === d.v1 + d.v2, 'INVENTARIO_CAMBIO');
        if (modo === 'Prevalidar' || modo === 'CrearCopia') exigir(d.v2 === 0 && d.mfa === 0, 'MATERIAL_V2_O_MFA_EXISTENTE');
        const estado = { resultado: 'SOLO_LECTURA_OK', total: d.total, v1: d.v1, v2: d.v2, mfa: d.mfa };
        if (modo === 'Estado' || modo === 'Prevalidar') return { estado };
        const { rows: [copia] } = await db.query(`
            SELECT jsonb_agg(to_jsonb(c) ORDER BY id)::text AS filas FROM (
              SELECT id, username, ciphertext, iv, tag, algoritmo, version_clave, origen, creado_por,
                     fecha_creacion, fecha_actualizacion
              FROM public.fg_credencial_custodia WHERE version_clave = 1
            ) c
        `);
        return { estado, datos: Buffer.from(copia.filas, 'utf8') };
    } finally { await db.query('ROLLBACK'); }
}

async function main() {
    const [modo, ca, ruta, certificado, ...extras] = process.argv.slice(2);
    exigir(ca && extras.length === 0 && ['Estado', 'Prevalidar', 'CrearCopia', 'VerificarCopia'].includes(modo), 'ARGUMENTOS');
    exigir(modo === 'CrearCopia' ? ruta && certificado
        : modo === 'VerificarCopia' ? ruta && !certificado && !process.stdin.isTTY : !ruta && !certificado, 'ARGUMENTOS');
    const backend = createRequire('C:/FAREGAS/BACKEND/package.json');
    const config = backend('dotenv').parse(fs.readFileSync('C:/FAREGAS/CONFIG/prevalidacion.env'));
    const port = Number(config.DB_PORT);
    exigir(config.DB_NAME === 'inspeccion' && config.DB_USER === APP && config.DB_PASSWORD
        && /^[a-z0-9.-]+$/i.test(config.DB_HOST || '') && config.DB_HOST.includes('.') && !isIP(config.DB_HOST)
        && Number.isInteger(port) && port > 0 && port <= 65535, 'PERFIL_INVALIDO');
    const { Client } = backend('pg');
    const db = new Client({ host: config.DB_HOST, port, database: config.DB_NAME, user: APP, password: config.DB_PASSWORD,
        ssl: { ca: fs.readFileSync(ca), rejectUnauthorized: true }, connectionTimeoutMillis: 5000,
        options: '-c default_transaction_read_only=on', application_name: 'faregas_custodia_v2_sin_dba' });
    let datos, clave, entrada;
    try {
        await db.connect();
        const resultado = await inspeccionar(db, modo);
        datos = resultado.datos;
        if (!datos) return console.log(JSON.stringify(resultado.estado));
        if (modo === 'CrearCopia') {
            const copia = Buffer.from(JSON.stringify(cifrarCopia(datos, Buffer.from(certificado, 'base64'))));
            fs.writeFileSync(ruta, copia, { flag: 'wx' });
            return console.log(JSON.stringify({ resultado: 'COPIA_V1_CIFRADA', sha256: huella(copia) }));
        }
        entrada = fs.readFileSync(0);
        clave = Buffer.from(entrada.toString('utf8').trim(), 'base64');
        const copia = fs.readFileSync(ruta);
        verificarCopia(JSON.parse(copia), clave, datos);
        console.log(JSON.stringify({ resultado: 'COPIA_V1_VERIFICADA', filas: resultado.estado.v1, sha256: huella(copia) }));
    } finally {
        entrada?.fill(0);
        clave?.fill(0);
        datos?.fill(0);
        await db.end().catch(() => {});
    }
}

if (require.main === module) main().catch(error => {
    console.error(JSON.stringify({ resultado: 'BLOQUEADO', control: error.control || 'CONEXION_PERMISOS_O_COPIA',
        sqlstate: /^[0-9A-Z]{5}$/.test(error.code || '') ? error.code : null }));
    process.exitCode = 1;
});

module.exports = { cifrarCopia, verificarCopia, inspeccionar };

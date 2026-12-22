const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { createRequire } = require('node:module');
const { isIP } = require('node:net');

const SQL_SHA256 = '42060DB4972FD84914BF4A468C0CBAD2B5983094EBBBAB038AF0944A67FA7D67';
const ARCHIVO_SQL = 'Verificar-CustodiaMfaSoloLectura.sql';
const FALLOS = {
    ARGUMENTOS: 'Indique la ruta de la CA RDS PEM con el parámetro posicional.',
    SQL_INTEGRO: 'La consulta de auditoría no coincide con la versión aprobada.',
    PERFIL: 'El perfil no identifica una conexión explícita a inspeccion.',
    CONEXION: 'No se pudo abrir la conexión PostgreSQL con la CA aprobada.',
    CONTEXTO: 'La base, rol, TLS o modo de solo lectura no coinciden.',
    RESPUESTA: 'La respuesta de PostgreSQL está incompleta o tiene un formato inesperado.'
};

function exigir(condicion, fase) {
    if (!condicion) throw Object.assign(new Error(FALLOS[fase]), { diagnostico: fase });
}

function leerConsultas(archivo) {
    const bytes = fs.readFileSync(archivo);
    exigir(createHash('sha256').update(bytes).digest('hex').toUpperCase() === SQL_SHA256, 'SQL_INTEGRO');
    const sentencias = bytes.toString('utf8').replace(/^\s*--[^\r\n]*/gm, '')
        .split(';').map(sql => sql.trim()).filter(Boolean);
    exigir(sentencias.length === 8
        && sentencias[0] === 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'
        && sentencias[1] === "SET LOCAL statement_timeout = '5s'"
        && sentencias[2] === "SET LOCAL lock_timeout = '2s'"
        && sentencias[7] === 'ROLLBACK'
        && sentencias.slice(3, 7).every(sql => /^SELECT\b/.test(sql)), 'SQL_INTEGRO');
    return sentencias;
}

function contar(valor) {
    exigir(typeof valor === 'string' && /^\d+$/.test(valor), 'RESPUESTA');
    return valor;
}

function resumir(identidad, esquema, inventario, mfa) {
    const total = inventario.find(fila => fila.alcance === 'TOTAL');
    const filasCustodia = contar(total?.cantidad);
    const mfaConMaterial = contar(mfa?.mfa_con_material_cifrado);
    const mfaActivos = contar(mfa?.mfa_activos);
    const mfaPendientes = contar(mfa?.mfa_inactivos_o_pendientes_con_material);
    exigir(typeof identidad?.rls_custodia_activo === 'boolean'
        && typeof identidad.rls_mfa_activo === 'boolean'
        && typeof esquema?.tres_columnas_criptograficas_obligatorias === 'boolean', 'RESPUESTA');

    const visibilidadCompleta = !identidad.rls_custodia_activo && !identidad.rls_mfa_activo;
    let resultado = 'SIN_MATERIAL_CIFRADO_VISIBLE';
    if (BigInt(filasCustodia) > 0n || BigInt(mfaConMaterial) > 0n) resultado = 'RECUPERAR_CLAVE_ORIGINAL';
    else if (!visibilidadCompleta) resultado = 'VISIBILIDAD_LIMITADA_POR_RLS';
    else if (!esquema.tres_columnas_criptograficas_obligatorias || BigInt(mfaActivos) > 0n) {
        resultado = 'REVISAR_ESQUEMA_O_ESTADO_MFA';
    }

    return {
        base: 'inspeccion', tls: true, solo_lectura: true,
        rls_custodia_activo: identidad.rls_custodia_activo, rls_mfa_activo: identidad.rls_mfa_activo,
        filas_custodia: filasCustodia,
        filas_custodia_con_campos_cifrados_no_nulos: esquema.tres_columnas_criptograficas_obligatorias
            ? filasCustodia : null,
        algoritmos_y_versiones: inventario.filter(fila => fila.alcance === 'ALGORITMO_Y_VERSION').map(fila => ({
            algoritmo: fila.algoritmo === 'aes-256-gcm' ? fila.algoritmo : 'OTRO_O_NULO',
            version_clave: Number.isInteger(fila.version_clave) ? fila.version_clave : null,
            cantidad: contar(fila.cantidad)
        })),
        mfa_activos: mfaActivos, mfa_con_material_cifrado: mfaConMaterial,
        mfa_inactivos_o_pendientes_con_material: mfaPendientes, resultado
    };
}

async function diagnosticar(cliente, consultas, usuario) {
    await cliente.query(consultas[0]);
    try {
        await cliente.query(consultas[1]);
        await cliente.query(consultas[2]);
        const { rows: [identidad] } = await cliente.query(consultas[3]);
        const { rows: [cifrada] } = await cliente.query(
            'SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_stat_ssl WHERE pid = pg_catalog.pg_backend_pid() AND ssl) AS tls'
        );
        exigir(identidad?.base === 'inspeccion' && identidad?.rol === usuario
            && identidad?.solo_lectura === 'on' && cifrada?.tls === true, 'CONTEXTO');
        const { rows: [esquema] } = await cliente.query(consultas[4]);
        const { rows: inventario } = await cliente.query(consultas[5]);
        const { rows: [mfa] } = await cliente.query(consultas[6]);
        return resumir(identidad, esquema, inventario, mfa);
    } finally {
        await cliente.query(consultas[7]);
    }
}

async function main() {
    const [ca, ...otros] = process.argv.slice(2);
    exigir(ca && otros.length === 0, 'ARGUMENTOS');
    const consultas = leerConsultas(path.join(__dirname, ARCHIVO_SQL));
    const desdeBackend = createRequire('C:/FAREGAS/BACKEND/package.json');
    const { parse } = desdeBackend('dotenv');
    const { Client } = desdeBackend('pg');
    const datos = parse(fs.readFileSync('C:/FAREGAS/CONFIG/prevalidacion.env'));
    const port = Number(datos.DB_PORT);
    exigir(datos.DB_NAME === 'inspeccion' && datos.DB_USER?.trim() && datos.DB_PASSWORD
        && /^[a-z0-9.-]+$/i.test(datos.DB_HOST || '') && datos.DB_HOST.includes('.') && !isIP(datos.DB_HOST)
        && Number.isInteger(port) && port > 0 && port <= 65535, 'PERFIL');
    const cliente = new Client({
        host: datos.DB_HOST, port, database: datos.DB_NAME, user: datos.DB_USER, password: datos.DB_PASSWORD,
        connectionTimeoutMillis: 5000, statement_timeout: 5000, application_name: 'faregas_diag_custodia_readonly',
        options: '-c default_transaction_read_only=on',
        ssl: { ca: fs.readFileSync(ca), rejectUnauthorized: true }
    });
    try {
        try { await cliente.connect(); } catch { exigir(false, 'CONEXION'); }
        const salida = await diagnosticar(cliente, consultas, datos.DB_USER);
        console.log(JSON.stringify(salida, null, 2));
    } finally {
        await cliente.end().catch(() => {});
    }
}

if (require.main === module) {
    main().catch(error => {
        const codigoSql = typeof error.code === 'string' && /^[0-9A-Z]{5}$/.test(error.code) ? error.code : null;
        console.error(JSON.stringify({ resultado: 'DIAGNOSTICO_RECHAZADO',
            motivo: FALLOS[error.diagnostico] || 'Falló la comprobación de solo lectura.', codigo_sql: codigoSql }));
        process.exitCode = 1;
    });
}

module.exports = { leerConsultas, diagnosticar };

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const { isIP } = require('node:net');
const path = require('node:path');

const CONSULTAS = new Map([
    ['identidad', 'base rol_efectivo solo_lectura tls'],
    ['emisor', 'empresa ruc sede credencial_clave facturador_activo'],
    ['series_v2', 'empresa tipo id planta_key serie ultimo_numero siguiente_candidato candidato_reservado_localmente series_predeterminadas autogenerada formato_valido cruce_con_otro_entorno'],
    ['rangos', 'planta_key id estado numero_actual'],
    ['borrador_y_rango', 'borrador_id planta_key estado numero_ya_asignado estado_calculo rango_id siguiente_certificado_oficial_foto'],
    ['boleta_y_orden', 'borrador_id estado_certificado estado_facturacion tipo_comprobante importe_total condicion_pago entorno_facturador tiene_reserva_o_emision estado_orden saldo_pendiente'],
    ['membresias', 'rolname rolsuper rolcreaterole rolcreatedb rolbypassrls'],
    ['escritura_fuera_faregas', 'esquema objeto puede_insertar puede_actualizar puede_eliminar puede_truncar'],
    ['secuencias_fuera_faregas', 'esquema secuencia puede_avanzar puede_cambiar'],
    ['rutinas_privilegiadas', 'esquema rutina propietario huella'],
    ['triggers', 'esquema objeto trigger modo esquema_rutina rutina security_definer huella_rutina'],
    ['claves_foraneas', 'conname origen destino definicion'],
    ['secuencias_dependientes', 'tabla columna secuencia prefijo_faregas'],
    ['reglas', 'objeto rulename huella_regla'],
    ['particiones', 'padre hijo'],
    ['esquema_v2', 'columnas_serie_v2 admite_pendiente_sunat'],
    ['tablas_externas', 'esquema objeto']
]);

function prepararConsultas(sql) {
    const piezas = sql.replace(/^\s*--[^\r\n]*/gm, '').split(';').map(s => s.trim()).filter(Boolean);
    assert.equal(piezas.shift(), 'BEGIN READ ONLY');
    assert.equal(piezas.shift(), "SET LOCAL statement_timeout = '5s'");
    assert.equal(piezas.pop(), 'ROLLBACK');
    assert.equal(piezas.length, CONSULTAS.size);
    assert.equal(piezas.filter(s => /\bc\.id = 0\b/.test(s)).length, 2);
    return Array.from(CONSULTAS, ([nombre, columnas], i) => {
        assert.match(piezas[i], /^(SELECT|WITH)\b/);
        return { nombre, columnas: columnas.split(' '), texto: piezas[i].replace(/\bc\.id = 0\b/g, 'c.id = $1') };
    });
}

function enmascarar(valor, clave) {
    if (valor === null || typeof valor === 'boolean' || typeof valor === 'number') return valor;
    if (typeof valor !== 'string' || valor.length > 320 || /[\r\n\u0000-\u001f]/.test(valor)) return '[oculto]';
    if (clave === 'ruc' && valor !== '20521536463') return '[oculto]';
    if (clave === 'base' && valor !== 'inspeccion') return '[oculto]';
    if (/(?:\b(?:password|passwd|contrasena|contraseña|token|secret|api[_ -]?key|authorization)\b|:\/\/|@|\b(?:[0-9]{1,3}\.){3}[0-9]{1,3}\b|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\beyJ[\w-]+\.[\w-]+\.[\w-]+\b)/i.test(valor)) {
        return '[oculto]';
    }
    return valor;
}

function publicarFila(fila, columnas) {
    return Object.fromEntries(columnas.filter(clave => Object.hasOwn(fila, clave))
        .map(clave => [clave, enmascarar(fila[clave], clave)]));
}

async function capturar(cliente, consultas, borrador, rolEsperado) {
    await cliente.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    try {
        await cliente.query("SET LOCAL statement_timeout = '5s'");
        await cliente.query("SET LOCAL lock_timeout = '2s'");
        await cliente.query('SET LOCAL search_path = pg_catalog');
        const bloques = [];
        for (const consulta of consultas) {
            await cliente.query('SAVEPOINT diagnostico');
            try {
                const { rows } = await cliente.query({
                    name: `faregas_diag_${consulta.nombre}`,
                    text: consulta.texto,
                    values: consulta.texto.includes('$1') ? [borrador] : []
                });
                bloques.push({ consulta: consulta.nombre, cantidad: rows.length,
                    truncado: rows.length > 1000,
                    filas: rows.slice(0, 1000).map(fila => publicarFila(fila, consulta.columnas)) });
            } catch (error) {
                await cliente.query('ROLLBACK TO SAVEPOINT diagnostico');
                if (consulta.nombre === 'identidad') throw error;
                bloques.push({ consulta: consulta.nombre, codigoSql: /^[0-9A-Z]{5}$/.test(error.code || '')
                    ? error.code : 'SIN_CODIGO' });
            }
            await cliente.query('RELEASE SAVEPOINT diagnostico');
            if (consulta.nombre === 'identidad') {
                const identidad = bloques[0].filas[0];
                assert.ok(identidad?.base === 'inspeccion' && identidad.tls === true
                    && identidad.solo_lectura === 'on', 'La conexión no corresponde a inspeccion en TLS y sólo lectura.');
                assert.ok(identidad.rol_efectivo === rolEsperado, 'El rol efectivo no coincide con el perfil de FAREGAS.');
            }
        }
        return bloques;
    } finally {
        await cliente.query('ROLLBACK');
    }
}

async function main() {
    const [ca, borrador, salida, hash, ...extras] = process.argv.slice(2);
    assert.ok(ca && /^[1-9]\d{0,14}$/.test(borrador || '') && salida && /^[A-Fa-f\d]{64}$/.test(hash || '')
        && extras.length === 0 && path.extname(salida).toLowerCase() === '.json',
    'Uso: node Capturar-PrevalidacionDemo.cjs <CA RDS PEM> <ID borrador> <salida.json> <SHA256 del SQL>');
    assert.ok(!fs.existsSync(salida), 'La salida ya existe.');
    const fuenteSql = fs.readFileSync(path.join(__dirname, 'Prevalidar-DemoCompartido.sql'));
    const huella = createHash('sha256').update(fuenteSql).digest('hex').toUpperCase();
    assert.ok(huella === hash.toUpperCase(), 'La huella del SQL de captura es inesperada.');
    const consultas = prepararConsultas(fuenteSql.toString('utf8').replace(/^\uFEFF/, ''));
    const desdeBackend = createRequire('C:/FAREGAS/BACKEND/package.json');
    const { parse } = desdeBackend('dotenv');
    const { Client } = desdeBackend('pg');
    const conf = parse(fs.readFileSync('C:/FAREGAS/CONFIG/prevalidacion.env'));
    const puerto = Number(conf.DB_PORT);
    assert.ok(conf.DB_NAME === 'inspeccion' && /^[a-z0-9.-]+$/i.test(conf.DB_HOST || '')
        && conf.DB_HOST.includes('.') && !isIP(conf.DB_HOST) && conf.DB_USER && conf.DB_PASSWORD
        && Number.isInteger(puerto) && puerto > 0 && puerto <= 65535,
    'El perfil no identifica una conexión PostgreSQL explícita a inspeccion.');
    const cliente = new Client({
        host: conf.DB_HOST, port: puerto, database: conf.DB_NAME, user: conf.DB_USER, password: conf.DB_PASSWORD,
        connectionTimeoutMillis: 5000, statement_timeout: 5000, application_name: 'faregas_diag_demo_readonly',
        options: '-c default_transaction_read_only=on',
        ssl: { ca: fs.readFileSync(ca), rejectUnauthorized: true }
    });
    try {
        await cliente.connect();
        const bloques = await capturar(cliente, consultas, borrador, conf.DB_USER);
        const estado = bloques.some(b => b.codigoSql || b.truncado) ? 'CAPTURA_PARCIAL' : 'CAPTURA_COMPLETA';
        fs.writeFileSync(salida, JSON.stringify({
            version: 1, fechaUtc: new Date().toISOString(), borrador, sqlSha256: huella,
            estado, autorizaActivacion: false, bloques
        }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
        console.log(`${estado} (${bloques.length} consultas). Pendiente revisión para activar.`);
    } finally {
        await cliente.end().catch(() => {});
    }
}

if (require.main === module) {
    main().catch(error => {
        console.error(error.code === 'ERR_ASSERTION' && !error.generatedMessage
            ? error.message : 'Captura rechazada. Verifique archivos, CA y conexión de sólo lectura.');
        process.exitCode = 1;
    });
}

module.exports = { prepararConsultas, publicarFila, capturar };

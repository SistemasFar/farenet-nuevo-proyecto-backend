const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { prepararConsultas, publicarFila, capturar } = require('../instalacion/nubefact_demo/Capturar-PrevalidacionDemo.cjs');

const sql = fs.readFileSync(path.join(__dirname, '../instalacion/nubefact_demo/Prevalidar-DemoCompartido.sql'), 'utf8');

test('el inventario tiene 17 consultas y limita el parámetro al borrador en dos de ellas', () => {
    const consultas = prepararConsultas(sql);
    assert.equal(consultas.length, 17);
    assert.deepEqual(consultas.filter(q => q.texto.includes('$1')).map(q => q.nombre),
        ['borrador_y_rango', 'boleta_y_orden']);
    assert.equal((sql.match(/CASE WHEN c\.relkind = 'S' THEN has_sequence_privilege/g) || []).length, 3);
    assert.throws(() => prepararConsultas(sql.replace('ROLLBACK;', 'DELETE FROM public.fg_certificado; ROLLBACK;')));
});

test('la exportación publica sólo columnas permitidas y enmascara cadenas sensibles', () => {
    assert.deepEqual(publicarFila({
        sede: 'SURCO', token: 'secreto', nombre_sede: 'nombre no permitido',
        ruc: '20521536463', esquema: 'postgres://usuario:x@host', rutina: 'password=x', propietario: 'x@example.invalid'
    }, ['sede', 'ruc', 'esquema', 'rutina', 'propietario']),
    { sede: 'SURCO', ruc: '20521536463', esquema: '[oculto]', rutina: '[oculto]', propietario: '[oculto]' });
});

function simularConexion(tls = true, rol = 'faregas_app_user', fallarSerie = false) {
    const traza = [];
    const consultas = [];
    const cliente = {
        async query(q) {
            if (typeof q === 'string') {
                assert.match(q, /^(BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY|SET LOCAL|SAVEPOINT diagnostico|(?:ROLLBACK TO|RELEASE) SAVEPOINT diagnostico|ROLLBACK)/);
                traza.push(q);
                return {};
            }
            consultas.push(q);
            assert.match(q.text, /^(SELECT|WITH)\b/);
            assert.ok(traza.includes('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'));
            if (q.name.endsWith('_identidad')) return { rows: [{
                base: 'inspeccion', tls, solo_lectura: 'on', rol_efectivo: rol
            }] };
            if (fallarSerie && q.name.endsWith('_series_v2')) {
                throw Object.assign(new Error('detalle sensible'), { code: '42703' });
            }
            if (q.text.includes('$1')) assert.deepEqual(q.values, ['4']);
            return { rows: [{ token: 'no publicar', borrador_id: 4 }] };
        }
    };
    return { cliente, traza, consultas };
}

test('captura en una transacción, oculta el error detallado y revierte al terminar', async () => {
    const { cliente, traza, consultas } = simularConexion(true, 'faregas_app_user', true);
    const bloques = await capturar(cliente, prepararConsultas(sql), '4', 'faregas_app_user');
    assert.equal(bloques.length, 17);
    assert.equal(consultas.length, 17);
    assert.deepEqual(bloques.find(b => b.consulta === 'series_v2'), { consulta: 'series_v2', codigoSql: '42703' });
    assert.ok(traza.includes('ROLLBACK TO SAVEPOINT diagnostico'));
    assert.equal(traza.at(-1), 'ROLLBACK');
    assert.doesNotMatch(JSON.stringify(bloques), /no publicar|detalle sensible/);
});

test('interrumpe antes de revisar el borrador cuando falla TLS o cambia el rol', async () => {
    for (const [tls, rol] of [[false, 'faregas_app_user'], [true, 'otro_rol']]) {
        const { cliente, traza, consultas } = simularConexion(tls, rol);
        await assert.rejects(capturar(cliente, prepararConsultas(sql), '4', 'faregas_app_user'));
        assert.equal(consultas.length, 1);
        assert.equal(traza.at(-1), 'ROLLBACK');
    }
});

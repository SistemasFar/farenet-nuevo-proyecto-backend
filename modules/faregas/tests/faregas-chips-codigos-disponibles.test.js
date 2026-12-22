const test = require('node:test');
const leerSeccionSql = require('./leer-seccion-sql');
const assert = require('node:assert/strict');

test('migración 006 y esquema maestro reservan códigos globalmente sin tocar FARENET', () => {
    const incremental = leerSeccionSql('006');
    const maestro = leerSeccionSql('000');
    assert.match(incremental, /ADD COLUMN IF NOT EXISTS codigo_autogenerable boolean NOT NULL DEFAULT FALSE/i);
    assert.match(incremental, /CREATE TABLE IF NOT EXISTS public\.fg_chip_codigo_reserva/i);
    assert.match(incremental, /UNIQUE INDEX IF NOT EXISTS uq_fg_chip_codigo_reserva_numero\s+ON public\.fg_chip_codigo_reserva \(numero_chip\)/i);
    assert.doesNotMatch(incremental, /\b(?:UPDATE|INSERT|DELETE)\s+public\.(?!fg_chip_codigo_reserva)/i);
    assert.match(maestro, /codigo_autogenerable boolean DEFAULT false NOT NULL/i);
    assert.match(maestro, /CREATE TABLE public\.fg_chip_codigo_reserva/i);
    assert.match(maestro, /UNIQUE \(numero_chip\)/i);
    assert.doesNotMatch(incremental, /\b(?:ALTER|CREATE|DROP)\s+(?:TABLE|INDEX)[^;]*\b(?:persona|usuario|vehiculo|tarjetapropiedad)\b/i);
});

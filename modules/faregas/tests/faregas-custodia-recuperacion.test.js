const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { Client } = require('pg');
const { ejecutar } = require('../instalacion/custodia_v2/CustodiaV2Aws.cjs');
const custodia = require('../services/faregas-credencial-custodia.service');

const LAB_CA = process.env.FAREGAS_CUSTODIA_V2_LAB_CA;
const claveV1 = 'a1'.repeat(32);
const claveV2 = 'b2'.repeat(32);

test('V2 exige hexadecimal y separa las versiones sin intentar revelar V1', () => {
    process.env.FAREGAS_CREDENTIAL_VAULT_KEY = claveV1;
    const legado = custodia.cifrarPassword('secreto-sintetico');
    process.env.FAREGAS_CREDENTIAL_VAULT_RECOVERY_V2 = 'true';
    process.env.FAREGAS_CREDENTIAL_VAULT_KEY = 'invalida';
    assert.throws(() => custodia.cifrarPassword('prueba'), { code: 'VAULT_KEY_INVALID' });
    process.env.FAREGAS_CREDENTIAL_VAULT_KEY = claveV2;
    try {
        assert.throws(() => custodia.descifrarPassword(legado), { code: 'CREDENCIAL_NO_CUSTODIADA' });
        const actual = custodia.cifrarPassword('prueba');
        assert.equal(actual.versionClave, 2);
        assert.equal(custodia.descifrarPassword(actual), 'prueba');
    } finally {
        delete process.env.FAREGAS_CREDENTIAL_VAULT_RECOVERY_V2;
    }
});

test('resguardo, fallo transaccional, permisos y sustitución selectiva con PostgreSQL TLS', { skip: !LAB_CA }, async () => {
    const ssl = { ca: fs.readFileSync(LAB_CA), servername: 'localhost', rejectUnauthorized: true };
    const opciones = { host: '127.0.0.1', port: 55441, database: 'inspeccion', ssl };
    const dba = new Client({ ...opciones, user: 'custodia_dba' });
    const app = new Client({ ...opciones, user: 'faregas_app_user' });
    try {
        await dba.connect();
        await dba.query(`
            CREATE ROLE faregas_app_user LOGIN;
            CREATE ROLE custodia_extra;
            CREATE TABLE public.fg_credencial_custodia (
                id serial PRIMARY KEY, username text UNIQUE, ciphertext text, iv text, tag text,
                algoritmo text, version_clave integer, origen text, creado_por text,
                fecha_creacion timestamptz, fecha_actualizacion timestamptz
            );
            CREATE TABLE public.fg_usuario_mfa (
                activo boolean, secreto_cifrado text, secreto_iv text, secreto_tag text
            );
            GRANT SELECT, INSERT, UPDATE, DELETE ON public.fg_credencial_custodia TO faregas_app_user;
            GRANT USAGE ON SEQUENCE public.fg_credencial_custodia_id_seq TO faregas_app_user;
            GRANT SELECT ON public.fg_usuario_mfa TO faregas_app_user;
        `);
        process.env.FAREGAS_CREDENTIAL_VAULT_KEY = claveV1;
        await app.connect();
        await custodia.guardarEnCustodia(app, { username: 'sintetico1', password: 'clave anterior 1' });
        await custodia.guardarEnCustodia(app, { username: 'sintetico2', password: 'clave anterior 2' });
        assert.equal((await ejecutar(app, 'Prevalidar', 'faregas_app_user')).v1, 2);
        await assert.rejects(ejecutar(app, 'ValidarActivacion', 'faregas_app_user'), { control: 'FALTA_RESGUARDO' });
        await dba.query('INSERT INTO public.fg_usuario_mfa VALUES (false, NULL, NULL, \'parcial\')');
        await assert.rejects(ejecutar(dba, 'Resguardar', 'custodia_dba'), { control: 'INVENTARIO_CAMBIO' });
        await dba.query('DELETE FROM public.fg_usuario_mfa');
        await dba.query('ALTER DEFAULT PRIVILEGES GRANT SELECT ON TABLES TO custodia_extra');
        await assert.rejects(ejecutar(dba, 'Resguardar', 'custodia_dba'), { control: 'PERMISOS_RESGUARDO_INVALIDOS' });
        assert.equal((await ejecutar(app, 'Prevalidar', 'faregas_app_user')).existe_resguardo, false);
        await dba.query('ALTER DEFAULT PRIVILEGES REVOKE SELECT ON TABLES FROM custodia_extra');
        assert.equal((await ejecutar(dba, 'Resguardar', 'custodia_dba')).filas_verificadas, 2);
        assert.equal((await ejecutar(app, 'ValidarActivacion', 'faregas_app_user')).v1, 2);
        await assert.rejects(app.query('SELECT ciphertext FROM public.fg_credencial_custodia_v1_resguardo'), { code: '42501' });
        const legado = await dba.query('SELECT id, ciphertext, iv, tag FROM public.fg_credencial_custodia_v1_resguardo ORDER BY id');
        process.env.FAREGAS_CREDENTIAL_VAULT_KEY = claveV2;
        process.env.FAREGAS_CREDENTIAL_VAULT_RECOVERY_V2 = 'true';
        await assert.rejects(custodia.obtenerCredencialDescifrada(app, 'sintetico1'), { code: 'CREDENCIAL_NO_CUSTODIADA' });
        await custodia.guardarEnCustodia(app, { username: 'sintetico1', password: 'clave nueva' });
        assert.equal((await custodia.obtenerCredencialDescifrada(app, 'sintetico1')).versionClave, 2);
        assert.equal((await ejecutar(app, 'Estado', 'faregas_app_user')).v2, 1);
        await dba.query("UPDATE public.fg_credencial_custodia SET tag = 'fixture distinta' WHERE username = 'sintetico2'");
        await assert.rejects(custodia.guardarEnCustodia(app, { username: 'sintetico2', password: 'intento' }),
            { code: 'CUSTODIA_RESGUARDO_REQUERIDO' });
        assert.deepEqual((await dba.query('SELECT id, ciphertext, iv, tag FROM public.fg_credencial_custodia_v1_resguardo ORDER BY id')).rows, legado.rows);
    } finally {
        delete process.env.FAREGAS_CREDENTIAL_VAULT_RECOVERY_V2;
        await app.end().catch(() => {});
        await dba.end().catch(() => {});
    }
});

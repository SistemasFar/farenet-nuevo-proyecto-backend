// Propietario principal sin documento contra PostgreSQL 17 local y aislado (validación final 2026-12-18).
// Sólo se ejecuta con FAREGAS_LAB_PORT y FAREGAS_KARDEX_LAB_DB=inspeccion. Cubre el guardado real de agregar y editar dueños:
// el principal se guarda sin DNI, un DNI histórico se conserva, y un documento vacío queda NULL (nunca texto vacío).
// Tampoco se puede eliminar al principal.
const puerto = process.env.FAREGAS_LAB_PORT;
const activo = Boolean(puerto) && process.env.FAREGAS_KARDEX_LAB_DB === 'inspeccion';
if (activo) {
    Object.assign(process.env, {
        NODE_ENV: 'test', APP_DATABASE_ENVIRONMENT: 'DESARROLLO', JWT_SECRET_FAREGAS: 'laboratorio',
        DB_HOST: '127.0.0.1', DB_PORT: puerto, DB_NAME: 'inspeccion', DB_USER: 'faregas_app_user', DB_PASSWORD: 'lab'
    });
}
const test = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');

test('propietarios: principal sin documento y DNI histórico conservado', { skip: !activo }, async (t) => {
    const db = require('../../../config/database');
    const auth = require('../services/faregas-auth.service');
    const certificados = require('../services/faregas-certificados.service');
    const admin = new Pool({ host: '127.0.0.1', port: puerto, user: 'faregas_sandbox', database: 'inspeccion' });
    const uno = async (sql, args) => (await db.query(sql, args)).rows[0];
    assert.equal((await uno('SELECT host(inet_server_addr()) AS h, current_database() AS d')).h, '127.0.0.1');
    t.mock.method(auth, 'validarAccesoPlanta', async () => true);
    const usuario = { username: 'lab_titulares', perfil_id: 'OPERADOR' };
    await admin.query(`INSERT INTO fg_empresa (key, nombre) VALUES ('FAREGAS', 'Laboratorio') ON CONFLICT DO NOTHING;
        INSERT INTO fg_planta (key, nombre, empresa_key) VALUES ('T1P', 'SEDE TITULARES', 'FAREGAS') ON CONFLICT DO NOTHING;
        INSERT INTO fg_usuario (username, user_type, contrasenha, perfil_id, estado) VALUES ('lab_titulares', 'LAB', 'x', 'OPERADOR', TRUE) ON CONFLICT DO NOTHING`);
    const { id } = await uno(`INSERT INTO fg_certificado (tipo_certificado_clave, planta_key, estado, usuario_creacion)
        VALUES ('GLP_ANUAL', 'T1P', 'BORRADOR', 'lab_titulares') RETURNING id`);
    const titulares = async () => (await db.query(`SELECT orden, tipo_documento, nro_documento, nombre_razon_social
        FROM fg_certificado_titular WHERE certificado_id = $1 ORDER BY orden`, [id])).rows;
    const idDe = async (orden) => (await uno('SELECT id FROM fg_certificado_titular WHERE certificado_id = $1 AND orden = $2', [id, orden])).id;

    try {
        await certificados.agregarTitular(id, { orden: 1, tipoDocumento: '', nroDocumento: '', nombreRazonSocial: 'JUAN PEREZ FLORES' }, usuario);
        await assert.rejects(certificados.agregarTitular(id, { orden: 2, tipoDocumento: '', nroDocumento: '', nombreRazonSocial: 'SEGUNDO' }, usuario),
            /TITULAR_DATOS_INCOMPLETOS/, 'el segundo dueño sigue necesitando documento');
        await certificados.agregarTitular(id, { orden: 2, tipoDocumento: 'DNI', nroDocumento: '74045612', nombreRazonSocial: 'MARIA SOTO' }, usuario);
        assert.deepEqual(await titulares(), [
            { orden: 1, tipo_documento: null, nro_documento: null, nombre_razon_social: 'JUAN PEREZ FLORES' },
            { orden: 2, tipo_documento: 'DNI', nro_documento: '74045612', nombre_razon_social: 'MARIA SOTO' }]);

        // Edición: cambiar solo el nombre conserva el DNI histórico; un documento vacío se guarda NULL.
        await admin.query("UPDATE fg_certificado_titular SET tipo_documento = 'DNI', nro_documento = '10203040' WHERE certificado_id = $1 AND orden = 1", [id]);
        await certificados.actualizarTitular(id, await idDe(1), { nombreRazonSocial: 'JUAN PEREZ FLORES DE LA CRUZ' }, usuario);
        assert.deepEqual((await titulares())[0], { orden: 1, tipo_documento: 'DNI', nro_documento: '10203040', nombre_razon_social: 'JUAN PEREZ FLORES DE LA CRUZ' });
        await certificados.actualizarTitular(id, await idDe(1), { tipoDocumento: '', nroDocumento: '' }, usuario);
        assert.deepEqual((await titulares())[0], { orden: 1, tipo_documento: null, nro_documento: null, nombre_razon_social: 'JUAN PEREZ FLORES DE LA CRUZ' });
        await certificados.actualizarTitular(id, await idDe(2), { tipoDocumento: 'ruc', nroDocumento: ' 20100070970 ' , nombreRazonSocial: 'EMPRESA SAC' }, usuario);
        assert.deepEqual((await titulares())[1], { orden: 2, tipo_documento: 'RUC', nro_documento: '20100070970', nombre_razon_social: 'EMPRESA SAC' });
        await assert.rejects(certificados.actualizarTitular(id, await idDe(2), { tipoDocumento: '', nroDocumento: '' }, usuario), /TITULAR_DATOS_INCOMPLETOS/);

        // El principal se corrige, pero no se elimina; un copropietario sí se puede quitar mientras sea borrador.
        await assert.rejects(certificados.eliminarTitular(id, await idDe(1), usuario), /TITULAR_PRINCIPAL_PROTEGIDO/);
        assert.equal((await titulares()).length, 2);
        await certificados.eliminarTitular(id, await idDe(2), usuario);
        await assert.rejects(certificados.eliminarTitular(id, await idDe(1), usuario), /TITULAR_PRINCIPAL_PROTEGIDO/);
        assert.deepEqual((await titulares()).map((x) => x.orden), [1]);
    } finally {
        await admin.end();
        await db.end?.();
    }
});

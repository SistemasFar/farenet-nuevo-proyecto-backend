const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

test('corrige el registro de un cobro en PostgreSQL sin tocar el reintegro ni el comprobante', {
    skip: process.env.FAREGAS_PAGOS_REVERSO_LAB !== 'true'
}, async t => {
    const schema = `pagos_${randomUUID().replaceAll('-', '')}`;
    const pool = new Pool({
        host: '127.0.0.1', port: 45791, database: 'postgres', user: 'rectificacion_lab',
        options: `-c search_path=${schema}`, connectionTimeoutMillis: 3000
    });
    t.after(() => pool.end());
    const config = require.resolve('../../../config/database');
    require.cache[config] = { id: config, filename: config, loaded: true, exports: pool };
    const auth = require('../services/faregas-auth.service');
    const descuentos = require('../services/faregas-descuentos.service');
    t.mock.method(auth, 'validarAccesoPlanta', async () => true);
    t.mock.method(descuentos, 'obtenerResumenDescuentoCertificado', async () => ({ tarifaOriginal: 100, totalFinal: 80 }));
    const { revertirCobroBorrador, guardarPagos } = require('../services/faregas-pagos.service');
    await pool.query(`
        CREATE SCHEMA ${schema};
        CREATE TABLE fg_certificado (id int PRIMARY KEY, estado text, planta_key text, tipo_certificado_clave text, numero_certificado text,
          tarifa_codigo text, cliente_id int, producto_facturacion_certificado_id int, precio_certificado numeric,
          producto_chip_id int, producto_facturacion_chip_id int, precio_chip numeric, importe_total numeric);
        CREATE TABLE fg_tarifa (planta_key text,codigo text,servicio_id int);
        CREATE TABLE fg_servicio (id int,tipo_flujo text);
        CREATE TABLE fg_usuario (username text, perfil_id text, estado boolean);
        CREATE TABLE fg_perfil_permiso (perfil_clave text,permiso_clave text);
        CREATE TABLE fg_permiso (clave text,activo boolean);
        CREATE TABLE fg_orden_pago (id int,certificado_id int,estado text,formapago_key text,operacion_id int,
          importe_total numeric,importe_pagado numeric,saldo_pendiente numeric,fechmodi timestamptz,usuariomodi_username text,
          fecha_inicio_credito date,fecha_vencimiento_credito date);
        CREATE TABLE fg_operacion_comercial (id int,estado text,usuario_modificacion text,fecha_modificacion timestamptz);
        CREATE TABLE fg_facturacion (certificado_id int,estado text,numero int,nro_comprobante text,aceptada_sunat boolean,operacion_id int);
        CREATE TABLE fg_pago (id bigint,orden_pago_id int,importe numeric,estado text,tipocontado_key text,sendedtooffisis boolean,
          baseimponible numeric,igv numeric,fechacreacion date,fechdeposito date,tarjeta_key text,modalidad_tarjeta text,
          nrooperacionbanco text,nrooperaciontarjeta text,digitotarjeta text,cuenta_bancaria_key text,cuentacorriente_key text,
          entidad_bancaria_key_snapshot text,entidadfinanciera_key text,moneda_key text);
        CREATE TABLE fg_pago_confirmacion (pago_id bigint,importe numeric,planta_key text);
        CREATE TABLE fg_pago_devolucion_detalle (pago_id bigint);
        CREATE TABLE fg_pago_preparacion (certificado_id int PRIMARY KEY,datos jsonb,actualizado_por text,actualizado_en timestamptz);
        CREATE TABLE fg_auditoria_acceso (username text,evento text,exitoso boolean,mensaje text,planta_key text,categoria text,
          entidad text,entidad_id bigint,certificado_id int,modulo text,resultado text,datos jsonb);
        INSERT INTO fg_certificado (id,estado,planta_key,precio_certificado,importe_total) VALUES (1,'BORRADOR','QA',100,80);
        INSERT INTO fg_usuario VALUES ('supervisor','CAJA',true),('operador','OPERADOR',true);
        INSERT INTO fg_permiso VALUES ('FAREGAS_CONFIRMAR_DEVOLUCION',true);
        INSERT INTO fg_perfil_permiso VALUES ('CAJA','FAREGAS_CONFIRMAR_DEVOLUCION');
        INSERT INTO fg_orden_pago VALUES (1,1,'PAGADO','contado',1,80,80,0,NULL,NULL,NULL,NULL);
        INSERT INTO fg_operacion_comercial VALUES (1,'PAGADO',NULL,NULL);
        INSERT INTO fg_facturacion VALUES (1,'BORRADOR',NULL,NULL,false,NULL);
        INSERT INTO fg_pago (id,orden_pago_id,importe,estado,tipocontado_key,sendedtooffisis)
          VALUES (1,1,50,'CAN','efectivo',false),(2,1,30,'CAN','tarjeta',false);
        INSERT INTO fg_pago_confirmacion VALUES (1,50,'QA'),(2,30,'QA');
    `);
    const supervisor = { username:'supervisor', perfil_id:'CAJA', planta_key:'QA' };
    const datos = { confirmado:true, motivo:'El medio de pago fue registrado incorrectamente' };
    await assert.rejects(revertirCobroBorrador(1, 1, datos, { ...supervisor, username:'operador' }), { code:'CORRECCION_PAGO_NO_AUTORIZADA' });
    await assert.rejects(revertirCobroBorrador(1, 1, datos, { ...supervisor, planta_key:'OTRA' }), { code:'CORRECCION_PAGO_NO_AUTORIZADA' });
    const concurrentes = await Promise.all([1,2].map(() => revertirCobroBorrador(1, 1, datos, supervisor)));
    assert.ok(concurrentes.every(x => x.orden.saldo_pendiente === '50' && x.orden.importe_pagado === '30'));
    assert.deepEqual((await pool.query('SELECT estado FROM fg_pago ORDER BY id')).rows, [{estado:'REV'},{estado:'CAN'}]);
    assert.equal((await pool.query('SELECT count(*) FROM fg_pago_confirmacion')).rows[0].count, '2');
    assert.equal((await pool.query('SELECT count(*) FROM fg_pago_devolucion_detalle')).rows[0].count, '0');
    assert.equal((await pool.query('SELECT count(*) FROM fg_auditoria_acceso')).rows[0].count, '1');
    assert.equal(concurrentes[0].resumenComercial.descuentoCertificado, 20);
    await pool.query("ALTER TABLE fg_auditoria_acceso ADD CHECK (entidad_id <> 2)");
    await assert.rejects(revertirCobroBorrador(1, 2, datos, supervisor), { code:'23514' });
    assert.equal((await pool.query('SELECT estado FROM fg_pago WHERE id=2')).rows[0].estado, 'CAN');
    await pool.query("UPDATE fg_facturacion SET numero=50, certificado_id=NULL, operacion_id=1");
    await assert.rejects(revertirCobroBorrador(1, 2, datos, supervisor), { code:'CORRECCION_COMPROBANTE_PROTEGIDO' });
    await pool.query("UPDATE fg_certificado SET estado='EMITIDO'");
    await assert.rejects(revertirCobroBorrador(1, 2, datos, supervisor), { code:'CERTIFICADO_NO_EDITABLE' });
    await pool.query("UPDATE fg_certificado SET estado='BORRADOR'");
    const preparado = await guardarPagos(1, {
        importeTotal:80, pagos:[], pagosPreparados:[], soloPreparacion:true, pagosConfirmadosIds:['2']
    }, supervisor);
    assert.deepEqual(preparado.pagosPreparados, []);
    assert.equal(preparado.orden.importe_pagado, '30');
});

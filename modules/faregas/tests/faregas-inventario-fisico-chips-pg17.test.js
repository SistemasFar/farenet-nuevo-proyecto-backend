const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');

test('recepción, consolidación y transferencias de chips en PostgreSQL local', {
    skip: !process.env.FAREGAS_CHIPS_LAB_PORT
}, async (t) => {
    const pool = new Pool({ host: '127.0.0.1', port: Number(process.env.FAREGAS_CHIPS_LAB_PORT),
        user: 'chips_fixture', database: 'postgres' });
    t.after(() => pool.end());
    await pool.query(`
        CREATE ROLE faregas_app_user;
        CREATE TABLE fg_planta(key varchar(20) PRIMARY KEY, activo boolean NOT NULL);
        CREATE TABLE fg_producto_inventariable(id bigint PRIMARY KEY, codigo text, nombre text, tipo text, activo boolean);
        CREATE TABLE fg_producto_facturacion(id bigint PRIMARY KEY, precio_referencia numeric, activo boolean,
            es_para_venta boolean, unidad text, tipo_afectacion_igv text, codigo_clasificacion_sunat text);
        CREATE TABLE fg_producto_inventariable_sede(producto_inventariable_id bigint, planta_key varchar(20),
            producto_facturacion_id bigint, precio numeric, activo boolean, stock_permitido boolean, venta_habilitada boolean);
        CREATE TABLE fg_chip(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, producto_inventariable_id bigint,
            numero_chip varchar(120) CONSTRAINT fg_chip_numero_chip_key UNIQUE, planta_actual_key varchar(20), creado_por text,
            estado text DEFAULT 'DISPONIBLE', operacion_reserva_id bigint, reservado_en timestamptz, actualizado_por text,
            actualizado_en timestamptz);
        CREATE TABLE fg_certificado_chip(chip_id bigint, certificado_id bigint);
        CREATE TABLE fg_chip_movimiento(chip_id bigint, tipo_movimiento text, planta_origen_key text,
            planta_destino_key text, usuario text, referencia text, certificado_id bigint, operacion_comercial_id bigint,
            fecha timestamptz DEFAULT now(), detalles jsonb);
        CREATE TABLE fg_operacion_comercial(id bigint PRIMARY KEY, planta_key text, estado text);
        CREATE TABLE fg_operacion_detalle(id bigint PRIMARY KEY, operacion_id bigint,
            producto_facturacion_id bigint, certificado_id bigint);
        CREATE TABLE fg_operacion_detalle_chip(operacion_detalle_id bigint, chip_id bigint UNIQUE);
        CREATE TABLE fg_inventario_cantidad_movimiento(producto_inventariable_id bigint,
            planta_key text, tipo_movimiento text, sentido text, cantidad bigint, usuario text,
            referencia text, detalles jsonb, operacion_detalle_id bigint);
        INSERT INTO fg_planta VALUES ('98',true),('13',true);
        INSERT INTO fg_producto_inventariable VALUES(1,'CHIP','Chip y porta chip','CHIP_SERIALIZADO',true);
        INSERT INTO fg_producto_facturacion VALUES(1,180,true,true,'NIU','10',null);
        INSERT INTO fg_producto_inventariable_sede VALUES (1,'98',1,180,true,true,true),(1,'13',1,180,true,true,true);
        INSERT INTO fg_operacion_comercial VALUES(8,'98','BORRADOR');
        INSERT INTO fg_chip(producto_inventariable_id,numero_chip,planta_actual_key,creado_por,estado)
            VALUES(1,'HISTORICO','98','fixture','VENDIDO'),(1,'OTRA-SEDE','13','fixture','DISPONIBLE');
    `);
    await pool.query(readFileSync(path.join(__dirname,'../database/migrations/018_fg_chip_inventario_pendiente.sql'), 'utf8').replace(/^\uFEFF/,''));
    const db = require('../../../config/database');
    const auth = require('../services/faregas-auth.service');
    t.mock.method(db, 'query', (...args) => pool.query(...args));
    t.mock.method(db, 'connect', () => pool.connect());
    t.mock.method(auth, 'validarAccesoPlanta', (_usuario, _perfil, sede) => ['98','13'].includes(sede));
    const servicio = require('../services/faregas-chips.service');
    const usuario = { username: 'qa', perfil_id: 'SISTEMAS' };
    const mover = (tipo, datos, plantaKey = '98') => servicio.moverInventarioFisico(tipo, { plantaKey, solicitud: randomUUID(), ...datos }, usuario);
    const saldo = async (sede = '98') => (await servicio.inventarioFisico(sede, usuario)).saldos;

    // Esta base solo tiene la migración 018: las entradas se siembran como datos ya existentes. La recepción desde el
    // Almacén central se prueba en faregas-stock-solo-central-pg17.
    const sembrar = (cantidad) => pool.query(`INSERT INTO fg_chip_inventario_pendiente(solicitud, producto_inventariable_id, tipo, cantidad, sede_origen, usuario)
        VALUES ($1, 1, 'RECEPCION', $2, '98', 'qa')`, [randomUUID(), cantidad]);
    await assert.rejects(mover('RECEPCION', { cantidad: 100 }));
    await sembrar(100);
    assert.deepEqual(await saldo(), { fisico: 100, pendiente: 100, disponibles: 0, reservados: 0, vendidos: 1 });
    await assert.rejects(servicio.reservar({ plantaKey: '98', numeroChip: 'PENDIENTE', operacionId: 8 }, usuario), /CHIP_NO_ENCONTRADO/);
    const codigos = Array.from({ length: 100 }, (_, i) => String(i + 1).padStart(40,'0'));
    await mover('CONSOLIDACION', { numeros: codigos.slice(0, 60) });
    assert.deepEqual(await saldo(), { fisico: 100, pendiente: 40, disponibles: 60, reservados: 0, vendidos: 1 });
    await assert.rejects(mover('CONSOLIDACION', { numeros: ['otra-sede'] }), /CHIP_DUPLICADO/);
    await assert.rejects(mover('CONSOLIDACION', { numeros: ['A','a'] }), /LOTE_CONSOLIDACION_INVALIDO/);
    await assert.rejects(mover('CONSOLIDACION', { numeros: [...codigos.slice(60),'ALFA'] }), /CHIP_PENDIENTE_INSUFICIENTE/);
    await mover('CONSOLIDACION', { numeros: codigos.slice(60) });
    assert.deepEqual(await saldo(), { fisico: 100, pendiente: 0, disponibles: 100, reservados: 0, vendidos: 1 });

    const operacion = { plantaKey: '98', numeroChip: codigos[0], operacionId: 8 };
    await servicio.reservar(operacion, usuario);
    await assert.rejects(servicio.reservar(operacion, usuario), /CHIP_NO_DISPONIBLE/);
    assert.equal((await saldo()).reservados, 1);
    assert.equal((await saldo()).fisico, 100);
    await servicio.liberar(operacion, usuario);
    const venta = { ...operacion, numeroChip: codigos[1], detalleId: 80 };
    await servicio.reservar(venta, usuario);
    await pool.query("INSERT INTO fg_operacion_detalle VALUES (80, 8, 1, NULL)");
    await assert.rejects(servicio.vender(venta, usuario), /OPERACION_NO_PAGADA/);
    assert.equal((await saldo()).fisico, 100);
    await pool.query("UPDATE fg_operacion_comercial SET estado = 'PAGADO' WHERE id = 8");
    await servicio.vender(venta, usuario);
    assert.deepEqual(await saldo(), { fisico: 99, pendiente: 0, disponibles: 99, reservados: 0, vendidos: 2 });
    await assert.rejects(servicio.vender(venta, usuario), /RESERVA_NO_COINCIDE/);
    const inventario = require('../services/faregas-inventario-cantidad.service');
    const reversion = { operacionId: 8, anulacionId: 501, username: usuario.username };
    await inventario.regularizarVentaAnulada(pool, reversion);
    await inventario.regularizarVentaAnulada(pool, reversion);
    assert.deepEqual(await saldo(), { fisico: 100, pendiente: 0, disponibles: 100, reservados: 0, vendidos: 1 });
    const { rows } = await pool.query("SELECT count(*)::int AS total FROM fg_chip_movimiento WHERE detalles->>'origen' = 'ANULACION_VENTA'");
    assert.equal(rows[0].total, 1);
    await servicio.transferir({ origenKey: '98', destinoKey: '13', numeros: [codigos[0]] }, usuario);
    assert.equal((await saldo()).disponibles, 99);
    assert.equal((await saldo('13')).disponibles, 2);
    await assert.rejects(servicio.reservar(operacion, usuario), /CHIP_OTRA_SEDE/);
    await sembrar(5);
    const concurrentes = await Promise.allSettled([
        mover('TRANSFERENCIA',{cantidad: 4,destinoKey:'13'}),
        mover('TRANSFERENCIA',{cantidad: 4,destinoKey:'13'})
    ]);
    assert.equal(concurrentes.filter(r => r.status === 'fulfilled').length, 1);
    assert.equal((await saldo()).pendiente, 1);
    assert.equal((await saldo('13')).pendiente, 4);
});

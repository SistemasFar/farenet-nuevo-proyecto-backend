const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

const dbPath = require.resolve('../../../config/database');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {} };
const auth = require('../services/faregas-auth.service');
const validarAccesoPlanta = auth.validarAccesoPlanta;
const leerSeccionSql = require('./leer-seccion-sql');
const sqlMigracion = (nombre) => fs.readFileSync(path.join(__dirname, '../database/migrations', nombre + '.sql'), 'utf8');
const caja = require('../services/faregas-caja.service');
const { obtenerResumenCaja } = require('../services/faregas-caja-resumen.service');

const fecha = '2026-01-12T14:00:00.000Z';
const datos = (pagos, extra = {}) => ({
    ordenPagoId: '1', idempotencia: randomUUID(), devolucionConfirmada: true,
    fechaEfectiva: fecha, autorizacion: 'QA-01', motivo: 'Reintegro sintético', referencia: randomUUID(),
    pagos, ...extra
});

test('el reintegro requiere confirmación y normaliza el reparto sin duplicar pagos', () => {
    const normalizar = caja._private.normalizarDevolucion;
    const reparto = [{ pagoId: '2', importe: '20' }, { pagoId: '1', importe: '10.15' }];
    const dto = datos(reparto);
    assert.equal(normalizar(dto).total, 3015);
    assert.deepEqual(normalizar(dto), normalizar({ ...dto, pagos: [...reparto].reverse() }));
    assert.throws(() => normalizar({ ...dto, devolucionConfirmada: false }), { code: 'DEVOLUCION_DATOS_INVALIDOS' });
    assert.throws(() => normalizar({ ...dto, pagos: [reparto[0], reparto[0]] }), { code: 'DEVOLUCION_PAGO_DUPLICADO' });
});

test('un autosave con dinero sólo escribe la preparación y valida el estado del certificado', async () => {
    const consultas = [];
    const db = require(dbPath);
    db.connect = async () => ({
        async query(sql, params) {
            consultas.push({ sql, params });
            if (sql.includes('FROM fg_certificado')) return { rowCount: 1, rows: [{ id: 1, planta_key: 'QA', estado: 'BORRADOR' }] };
            if (sql.includes('SELECT p.id FROM fg_pago p')) return { rowCount: 1, rows: [{ id: '15' }] };
            if (sql.includes('SELECT datos FROM fg_pago_preparacion')) return { rowCount: 1, rows: [{ datos: { pagos: [{ tipo: 'efectivo', importe: 80 }] } }] };
            return { rowCount: 0, rows: [] };
        },
        release() {}
    });
    auth.validarAccesoPlanta = async () => true;
    const pagos = require('../services/faregas-pagos.service');
    const result = await pagos.guardarPagos(1, {
        importeTotal: 80, pagos: [{ tipo: 'EFECTIVO', importe: 80 }], recepcionConfirmada: true,
    }, { username: 'operador', perfil_id: 'QA' });
    assert.deepEqual(result.pagos, []);
    assert.equal(result.pagosPreparados[0].importe, 80);
    assert.equal(consultas.filter(({ sql }) => /INSERT|DELETE|UPDATE\s+fg_/.test(sql)).length, 1);
    assert.ok(consultas.some(({ sql }) => sql.includes('INSERT INTO fg_pago_preparacion')));
    consultas.length = 0;
    await assert.rejects(pagos.guardarPagos(1, {
        importeTotal: 80, pagos: [{ tipo: 'EFECTIVO', importe: 80 }], pagosConfirmadosIds: [],
    }, { username: 'operador', perfil_id: 'QA' }), { code: 'COBRO_ESTADO_DESACTUALIZADO' });
    assert.ok(consultas.some(({ sql }) => sql === 'ROLLBACK'));
    assert.ok(!consultas.some(({ sql }) => sql.includes('INSERT INTO fg_pago_preparacion')));

});

test('PostgreSQL aislado separa caja y fiscal, limita reintegros concurrentes y revierte errores', {
    skip: !process.env.FAREGAS_CAJA_PG17_BIN
}, async () => {
    const bin = process.env.FAREGAS_CAJA_PG17_BIN;
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fg_caja_qa_'));
    const dir = path.join(root, 'data');
    const port = Number(process.env.FAREGAS_CAJA_QA_PORT || 65483);
    const comando = (exe, args) => execFileSync(path.join(bin, exe + '.exe'), args, { stdio: exe === 'pg_ctl' ? 'ignore' : 'pipe', timeout: 45000 });
    comando('initdb', ['-D',dir,'-U','postgres','-E','UTF8','--no-locale','-A','trust']);
    const openssl = process.env.FAREGAS_CAJA_OPENSSL;
    let ssl;
    if (openssl) {
        const cert = path.join(dir,'server.crt');
        const key = path.join(dir,'server.key');
        execFileSync(openssl,['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost',
            '-addext','subjectAltName=DNS:localhost,IP:127.0.0.1','-keyout',key,'-out',cert],
            { stdio: 'pipe', env: { ...process.env, MSYS2_ARG_CONV_EXCL: '*' } });
        ssl = { ca: fs.readFileSync(cert), rejectUnauthorized: true, servername: 'localhost' };
    }
    const opciones = `-h 127.0.0.1 -p ${port}${ssl ? ' -c ssl=on' : ''}`;
    comando('pg_ctl', ['-D',dir,'-l',path.join(root,'pg.log'),'-o',opciones,'-w','start']);
    const conexion = { host: '127.0.0.1', port, database: 'inspeccion', options: '-c timezone=America/Lima', ssl };
    let server;
    const inicial = new Pool({ ...conexion, database: 'postgres', user: 'postgres' });
    const pool = new Pool({ ...conexion, user: 'postgres' });
    const app = new Pool({ ...conexion, user: 'faregas_app_user' });
    try {
        await inicial.query('CREATE DATABASE inspeccion');
        assert.match((await pool.query('SHOW server_version')).rows[0].server_version, /^17\./);
        await pool.query(`
            CREATE ROLE faregas_app_user LOGIN;
            CREATE TABLE moneda(key varchar PRIMARY KEY, nombre text);
            CREATE TABLE formapago(key varchar PRIMARY KEY, nombre text);
            CREATE TABLE cuentacorriente(key varchar PRIMARY KEY);
            CREATE TABLE entidadfinanciera(key varchar PRIMARY KEY, nombre text);
            CREATE TABLE tarjeta(key varchar PRIMARY KEY, nombre text);
            CREATE TABLE tipocontado(key varchar PRIMARY KEY, nombre text);
            CREATE TABLE persona(nrodocumentoidentidad varchar PRIMARY KEY, nombres text, apellidos text, nombrerazonsocial text);
            CREATE TABLE tipodocumentoidentidad(key varchar PRIMARY KEY);
            CREATE TABLE pais(key varchar PRIMARY KEY);
            CREATE TABLE departamento(key varchar PRIMARY KEY);
            CREATE TABLE provincia(key varchar PRIMARY KEY);
            CREATE TABLE distrito(key varchar PRIMARY KEY);
            CREATE TABLE seriedocumentobase(id integer PRIMARY KEY);
            INSERT INTO moneda VALUES ('sol','Soles');
            INSERT INTO formapago VALUES ('contado','Contado');
            INSERT INTO entidadfinanciera VALUES ('LEG','Banco sintético legado');
            INSERT INTO cuentacorriente VALUES ('LEG');
            INSERT INTO tipocontado VALUES ('banco','Banco'),('efectivo','Efectivo'),('tarjeta','Tarjeta');
            INSERT INTO tarjeta VALUES ('1','Tarjeta QA');
        `);
        // DDL del repositorio, sin cargar seeds, respaldos ni datos productivos.
        await pool.query(leerSeccionSql('000'));
        await pool.query(`
            INSERT INTO fg_empresa (key,nombre) VALUES ('FAREGAS','Empresa sintética');
            INSERT INTO fg_planta (key,nombre,empresa_key) VALUES ('QA','Sede QA','FAREGAS'), ('OTRA','Otra sede QA','FAREGAS');
            INSERT INTO fg_tipo_certificado (clave,nombre,codigo) VALUES ('GLP_ANUAL','GLP Anual','GL');
            INSERT INTO fg_perfil (clave,nombre) VALUES ('QA','QA'),('LECTOR','Lector');
            INSERT INTO fg_usuario(username,user_type,contrasenha,perfil_id,estado)
                VALUES ('operador','USER','NO-UTILIZABLE','QA',true),('sin_permiso','USER','NO-UTILIZABLE','LECTOR',true);
            INSERT INTO fg_perfil_planta (perfil_clave,planta_key) VALUES ('QA','QA');
            INSERT INTO fg_usuario_planta (usuario_username,plantas_key) VALUES ('operador','QA');
            INSERT INTO fg_certificado(id,tipo_certificado_clave,planta_key,estado,usuario_creacion)
                VALUES (1,'GLP_ANUAL','QA','BORRADOR','operador'),(2,'GLP_ANUAL','OTRA','BORRADOR','operador');
            INSERT INTO fg_orden_pago(id,certificado_id,importe_total,baseimponible,igv,saldo_pendiente,usuariocreacion_username)
                VALUES (1,1,100,84.75,15.25,0,'operador'),(2,2,200,169.49,30.51,0,'operador');
            INSERT INTO fg_pago(id,orden_pago_id,estado,importe,fechacreacion,tipocontado_key,cuentacorriente_key,entidadfinanciera_key)
                VALUES (3,1,'CAN',25,'2026-01-10 11:00','banco','LEG','LEG');
            CREATE FUNCTION fg_qa_impedir_escritura_compartida() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN RAISE EXCEPTION 'ESCRITURA COMPARTIDA EN %', TG_TABLE_NAME; END $$;
            DO $guard$
            DECLARE objeto record;
            BEGIN
                FOR objeto IN SELECT tablename FROM pg_tables
                    WHERE schemaname='public' AND left(tablename,3) <> 'fg_'
                LOOP
                    EXECUTE format('CREATE TRIGGER fg_qa_no_escribir BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.%I
                        FOR EACH STATEMENT EXECUTE FUNCTION public.fg_qa_impedir_escritura_compartida()',objeto.tablename);
                END LOOP;
            END $guard$;
        `);
        const historicoAntes = (await pool.query(`SELECT to_jsonb(p) AS fila FROM fg_pago p WHERE id=3`)).rows[0].fila;
        await pool.query(leerSeccionSql('013'));
        await pool.query(sqlMigracion('013_fg_cuenta_bancaria_minima_fase1'));
        for (const sentencia of sqlMigracion('013_fg_cuenta_bancaria_minima_fase2_online')
            .replace(/^--.*$/gm,'').split(';').map(s => s.trim()).filter(Boolean)) {
            await pool.query(sentencia);
        }
        const revisarInstalador = async (archivo) => {
            const sql = fs.readFileSync(path.join(__dirname,'../instalacion/caja015',archivo),'utf8');
            const resultados = await pool.query(sql.replaceAll(":'db'","'inspeccion'"));
            return resultados.flatMap(r => r.rows.flatMap(Object.values));
        };
        const previo015 = await revisarInstalador('Prevalidar-Caja015.sql');
        assert.ok(previo015.includes(ssl ? 'DESTINO_OK' : 'DESTINO_INVALIDO'));
        assert.ok(previo015.includes('DBA_015_OK'));
        assert.ok(previo015.includes('BANCO_013_OK'));
        assert.ok(previo015.includes('APP_ACL_OK'));
        assert.ok(previo015.includes('CAJA_015_AUSENTE'));
        await pool.query(fs.readFileSync(path.join(__dirname,'../instalacion/caja015_pgadmin/02_MIGRAR_CAJA015.sql'),'utf8'));
        if (ssl) {
            const sonda = require('../instalacion/caja015_node/Verificar-Caja015-SoloLectura.cjs');
            const tester = await app.connect();
            try {
                const resultadoSonda = await sonda.verificar(tester);
                assert.deepEqual(resultadoSonda, {
                    ok:true, base_datos:'inspeccion', version_pg_num:Number((await pool.query('SHOW server_version_num')).rows[0].server_version_num),
                    tls:true, solo_lectura:true, corte:'ESTRUCTURA_VERIFICADA',
                    huella_estructural_sha256:resultadoSonda.huella_estructural_sha256,
                });
                assert.match(resultadoSonda.huella_estructural_sha256,/^[0-9A-F]{64}$/);
                const perfil = path.join(root,'perfil-qa.env');
                fs.writeFileSync(perfil,`DB_HOST=127.0.0.1
DB_PORT=${port}
DB_NAME=inspeccion
DB_USER=faregas_app_user
DB_PASSWORD=ficticia
`);
                const salidaSonda = execFileSync(process.execPath, [
                    path.join(__dirname,'../instalacion/caja015_node/Verificar-Caja015-SoloLectura.cjs'),
                    path.resolve(__dirname,'../../..'), perfil, path.join(dir,'server.crt'),
                ], { encoding:'utf8',timeout:15000 });
                assert.deepEqual(JSON.parse(salidaSonda),{...resultadoSonda,destino_host:'127.0.0.1'});
                await pool.query('ALTER TABLE fg_pago_caja_corte RENAME TO fg_pago_caja_corte_qa');
                assert.equal((await sonda.verificar(tester)).error,'CAJA015_OBJETOS_FALTANTES');
                await pool.query('ALTER TABLE fg_pago_caja_corte_qa RENAME TO fg_pago_caja_corte');
                await pool.query('ALTER TABLE fg_pago_devolucion DROP CONSTRAINT fg_pago_devolucion_importe_check');
                assert.deepEqual((await sonda.verificar(tester)).fallos,['RESTRICCIONES_O_INDICES_015']);
                await pool.query('ALTER TABLE fg_pago_devolucion ADD CONSTRAINT fg_pago_devolucion_importe_check CHECK(importe>0)');
                await pool.query('GRANT UPDATE ON fg_pago_devolucion TO faregas_app_user');
                assert.deepEqual((await sonda.verificar(tester)).fallos,['ACL_O_PROPIETARIOS']);
                await pool.query('REVOKE UPDATE ON fg_pago_devolucion FROM faregas_app_user');
            } finally { tester.release(); }
        }
        assert.ok((await revisarInstalador('Prevalidar-Caja015.sql')).includes('CAJA_015_PRESENTE'));
        const verificacion015 = await revisarInstalador('Verificar-Caja015.sql');
        assert.ok(verificacion015.includes('ACL_OK'));
        assert.ok(verificacion015.includes('CORTE_OK'));
        assert.equal(Number((await pool.query(`SELECT count(*) FROM pg_constraint
            WHERE conrelid='fg_pago'::regclass AND convalidated
            AND conname IN ('fk_fg_pago_cuenta_bancaria','ck_fg_pago_cuenta_bancaria')`)).rows[0].count),2);
        // El reporte financiero vigente lee los reemplazos de la 017, que necesita la 016.
        for (const nombre of ['016_fg_kardex_correlativos', '017_fg_reemplazos_archivo_chips']) await pool.query(sqlMigracion(nombre));
        await pool.query(`
            INSERT INTO fg_cuenta_bancaria(key,empresa_key,entidad_key,entidad_nombre,numero,numero_corto,cci)
                VALUES ('QA-BANCO','FAREGAS','SINT','Banco sintético','1234','1234','00000000000000000001');
            SELECT fg_gestionar_cuenta_bancaria(NULL,'QA-BANCO','Prueba sintética');
            INSERT INTO fg_perfil_permiso(perfil_clave,permiso_clave) VALUES ('QA','FAREGAS_CONFIRMAR_DEVOLUCION');
        `);
        await assert.rejects(app.query(`UPDATE fg_cuenta_bancaria SET activo=false WHERE key='QA-BANCO'`), { code: '42501' });
        await assert.rejects(pool.query(`UPDATE fg_cuenta_bancaria SET activo=false WHERE key='QA-BANCO'`), /FG_USE_FUNCION/);
        await assert.rejects(app.query(`INSERT INTO fg_pago(id,orden_pago_id,estado,importe,tipocontado_key)
            VALUES (9,1,'CAN',40,'banco')`), /CUENTA|BANCO|FG_/);
        await app.query(`
            INSERT INTO fg_pago(id,orden_pago_id,estado,importe,fechacreacion,tipocontado_key)
                VALUES (1,1,'CAN',60,'2026-01-10 10:00','efectivo'),(4,2,'CAN',200,'2026-01-10 10:00','efectivo');
            INSERT INTO fg_pago(id,orden_pago_id,estado,importe,fechacreacion,tipocontado_key,cuenta_bancaria_key,
                entidad_bancaria_key_snapshot,entidad_bancaria_nombre_snapshot,nrooperacionbanco,fechdeposito)
                VALUES (2,1,'CAN',40,'2026-01-10 10:00','banco','QA-BANCO','SINT','Banco sintético','QA001','2026-01-10');
            INSERT INTO fg_pago_confirmacion(pago_id,planta_key,importe,fecha_efectiva,usuario,origen)
                VALUES (1,'QA',60,'2026-01-10 10:00-05','operador','CERTIFICADO'),
                       (2,'QA',40,'2026-01-10 10:00-05','operador','CERTIFICADO'),
                       (4,'OTRA',200,'2026-01-10 10:00-05','operador','CERTIFICADO');
        `);
        await pool.query(`
            INSERT INTO fg_facturacion(id,planta_key,certificado_id,tipo_comprobante,tipo_documento_cliente,nro_documento,
                nombre_razon_social,direccion,base_imponible,igv,importe_total,fecha_aceptacion,entorno_facturador,
                aceptada_sunat,estado,nro_comprobante,usuario_creacion)
            VALUES (1,'QA',1,'FACTURA','RUC','20000000001','Sintético','QA',84.75,15.25,100,'2026-01-10 15:00','PRODUCCION',true,'ANULADO','QA-1','operador'),
                   (2,'OTRA',2,'FACTURA','RUC','20000000001','Sintético','QA',169.49,30.51,200,'2026-01-10 15:00','PRODUCCION',true,'ACEPTADO','QA-2','operador');
            INSERT INTO fg_credito(id,facturacion_id,planta_key,importe_total,fecha_aceptacion,estado,aceptada_sunat,nro_comprobante,usuario_creacion)
            VALUES (1,1,'QA',40,'2026-01-11 15:00','ACEPTADO',true,'QNC-1','operador'),
                   (2,1,'QA',70,'2026-01-11 15:00','PENDIENTE',false,'QNC-2','operador'),
                   (3,2,'OTRA',200,'2026-01-11 15:00','ACEPTADO',true,'QNC-3','operador');
            INSERT INTO fg_documento_anulacion(facturacion_id,motivo,codigo_unico,estado,aceptada_sunat,fecha_aceptacion,usuario_creacion)
                VALUES (1,'Baja QA','BAJA-QA-1','ACEPTADO',true,'2026-01-13 16:00','operador'),
                       (2,'Baja tras NC total','BAJA-QA-2','ACEPTADO',true,'2026-01-13 17:00','operador');
        `);
        const db = require(dbPath);
        db.query = app.query.bind(app);
        db.connect = app.connect.bind(app);
        auth.validarAccesoPlanta = validarAccesoPlanta;
        const resumenTotal = await obtenerResumenCaja(['OTRA'], '2026-01-11T00:00:00-05:00','2026-01-12T00:00:00-05:00', app);
        assert.equal(resumenTotal.ventasNetas,-200);
        assert.equal(resumenTotal.saldoAFavor,200);
        assert.equal(resumenTotal.devoluciones,0);
        const bajaTrasNcTotal = await obtenerResumenCaja(['OTRA'], '2026-01-13T00:00:00-05:00','2026-01-14T00:00:00-05:00', app);
        assert.equal(bajaTrasNcTotal.ventasNetas,0);
        assert.equal(bajaTrasNcTotal.saldoAFavor,200);
        const dia = (d) => obtenerResumenCaja(['QA'], `2026-01-${d}T00:00:00-05:00`,
            `2026-01-${d + 1}T00:00:00-05:00`, app);
        const cajaDia = (cobrosBrutos, devoluciones, ventasNetas, saldoAFavor, historicosPendientes = 0) => ({
            cobrosBrutos, devoluciones, cobrosNetos: cobrosBrutos-devoluciones, ventasNetas, saldoAFavor,
            historicosPendientes, cantidadHistoricosPendientes: historicosPendientes ? 1 : 0
        });
        assert.deepEqual(await dia(10), cajaDia(100, 0, 100, 0, 25));
        assert.deepEqual(await dia(11), cajaDia(0, 0, -40, 40));
        const actor = { username: 'operador' };
        const reintegro = datos([{ pagoId: '1', importe: 12 }, { pagoId: '2', importe: 8 }], { creditoId: '1' });
        await assert.rejects(caja.confirmarDevolucion(reintegro, { username: 'sin_permiso' }, app), { code: 'DEVOLUCION_NO_AUTORIZADA' });
        await assert.rejects(caja.confirmarDevolucion({ ...reintegro, ordenPagoId: '2' }, actor, app), { code: 'PLANTA_NO_AUTORIZADA' });
        const confirmado = await caja.confirmarDevolucion(reintegro, actor, app);
        assert.deepEqual(await caja.confirmarDevolucion(reintegro, actor, app), confirmado);
        await assert.rejects(caja.confirmarDevolucion({ ...reintegro, motivo: 'Alterado' }, actor, app), { code: 'DEVOLUCION_IDEMPOTENCIA_CONFLICTO' });
        await assert.rejects(caja.confirmarDevolucion(datos([{ pagoId: '3', importe: 1 }]), actor, app), { code: 'DEVOLUCION_PAGO_NO_CONFIRMADO' });
        await assert.rejects(caja.confirmarDevolucion({ ...reintegro, idempotencia: randomUUID(), creditoId: '2' }, actor, app), { code: 'DEVOLUCION_NC_NO_ELEGIBLE' });
        assert.deepEqual(await dia(12), cajaDia(0, 20, 0, 20));
        await caja.confirmarDevolucion(datos([{ pagoId: '2', importe: 20 }], {
            creditoId: '1', fechaEfectiva: '2026-01-12T18:00:00.000Z',
        }), actor, app);
        assert.deepEqual(await dia(12), cajaDia(0, 40, 0, 0));
        assert.deepEqual(await dia(13), cajaDia(0, 0, -60, 60));
        await assert.rejects(caja.confirmarDevolucion(datos([{ pagoId: '2', importe: 1 }], { creditoId: '1' }), actor, app),
            { code: 'DEVOLUCION_SUPERA_NOTA_CREDITO' });
        const intentos = await Promise.allSettled(Array.from({ length: 2 }, () =>
            caja.confirmarDevolucion(datos([{ pagoId: '1', importe: 48 }], { fechaEfectiva: '2026-01-14T14:00:00.000Z' }), actor, app)));
        assert.equal(intentos.filter(r => r.status === 'fulfilled').length, 1);
        assert.equal(intentos.find(r => r.status === 'rejected').reason.code, 'DEVOLUCION_SUPERA_PAGO');
        assert.deepEqual(await dia(14), cajaDia(0, 48, 0, 12));
        await caja.confirmarDevolucion(datos([{ pagoId: '2', importe: 12 }], { fechaEfectiva: '2026-01-15T14:00:00.000Z' }), actor, app);
        assert.deepEqual(await dia(15), cajaDia(0, 12, 0, 0));
        assert.equal((await app.query('SELECT count(*) FROM fg_pago_caja')).rows[0].count, '3');
        await assert.rejects(app.query("UPDATE fg_pago_devolucion SET motivo='mutación'"), { code: '42501' });
        const historicoDespues = (await app.query(`SELECT to_jsonb(p) - 'cuenta_bancaria_key' -
            'entidad_bancaria_key_snapshot' - 'entidad_bancaria_nombre_snapshot' AS fila FROM fg_pago p WHERE id=3`)).rows[0].fila;
        assert.deepEqual(historicoDespues,historicoAntes);
        await pool.query(`
            INSERT INTO fg_categoria_servicio(codigo,nombre) VALUES ('GLP','Categoría QA');
            INSERT INTO fg_producto_facturacion(codigo_sku,descripcion,tipo_producto,unidad,precio_referencia,
                tipo_afectacion_igv,categoria_id,naturaleza_spot,sujeto_detraccion)
            SELECT 'CAJA-QA','Certificación sintética','Producto','ZZ',80,'10',id,'SERVICIO',false
                FROM fg_categoria_servicio WHERE codigo='GLP';
            INSERT INTO fg_servicio(codigo,nombre,familia,categoria_id,tipo_flujo,tipo_certificado_clave,modalidad)
            SELECT 'CAJA-QA','Certificación sintética','GLP',id,'CERTIFICACION','GLP_ANUAL','ANUAL'
                FROM fg_categoria_servicio WHERE codigo='GLP';
            INSERT INTO fg_tarifa(planta_key,codigo,familia,nombre,tipo_certificado_clave,modalidad,precio,servicio_id,producto_facturacion_id)
            SELECT 'QA','CAJA-QA','GLP','Prueba','GLP_ANUAL','ANUAL',80,s.id,p.id
                FROM fg_servicio s CROSS JOIN fg_producto_facturacion p WHERE s.codigo='CAJA-QA' AND p.codigo_sku='CAJA-QA';
            INSERT INTO fg_certificado(id,tipo_certificado_clave,planta_key,estado,usuario_creacion,
                tarifa_codigo,precio_certificado,producto_facturacion_certificado_id)
            SELECT 10,'GLP_ANUAL','QA','BORRADOR','operador','CAJA-QA',80,p.id
                FROM fg_producto_facturacion p WHERE p.codigo_sku='CAJA-QA';
            -- Sólo evita colisiones con IDs fijos de fixtures técnicos.
            SELECT setval('fg_pago_id_seq', 99), setval('fg_orden_pago_id_seq', 99);
        `);
        const pagosSvc = require('../services/faregas-pagos.service');
        const contexto = { ...actor, perfil_id: 'QA', planta_key: 'QA' };
        const preparacion = { importeTotal: 80, tipoComprobante: 'FACTURA', condicionPago: 'CONTADO',
            pagos: [{ tipo: 'efectivo', importe: 80 }], pagosConfirmadosIds: [] };
        await pool.query(`
            INSERT INTO fg_permiso(clave,nombre,modulo,activo) VALUES
                ('MENU_INICIO','Inicio','FAREGAS',true),('MENU_DASHBOARD','Dashboard','FAREGAS',true),
                ('DASHBOARD_EXPORTAR','Exportar','FAREGAS',true);
            INSERT INTO fg_perfil_permiso(perfil_clave,permiso_clave) VALUES
                ('QA','MENU_INICIO'),('QA','MENU_DASHBOARD'),('QA','DASHBOARD_EXPORTAR');
        `);
        const express = require('express');
        const jwt = require('jsonwebtoken');
        const sesiones = [randomUUID(), randomUUID()];
        await pool.query(`
            INSERT INTO fg_usuario_sesion (usuario_username, isactive, session_jti, jwt_jti, access_expires_utc, planta_key)
            VALUES ('operador', true, $1, $1, (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') + interval '1 hour', 'QA'),
                   ('sin_permiso', true, $2, $2, (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') + interval '1 hour', 'QA')
        `, sesiones);
        process.env.JWT_SECRET_FAREGAS = randomUUID() + randomUUID();
        const api = express();
        api.use(express.json());
        const overlay = process.env.FAREGAS_CAJA_BACKEND_OVERLAY;
        if (overlay) {
            const configOverlay = require.resolve(path.join(overlay, 'config/database.js'));
            require.cache[configOverlay] = { id: configOverlay, filename: configOverlay, loaded: true, exports: db };
        }
        const router = overlay ? require(path.join(overlay, 'modules/faregas/routes/faregas.routes.js'))
            : require('../routes/faregas.routes');
        api.use('/api/faregas', router);
        server = await new Promise((resolve, reject) => {
            const listener = api.listen(0, '127.0.0.1', () => resolve(listener));
            listener.on('error', reject);
        });
        const token = (claims) => jwt.sign(claims, process.env.JWT_SECRET_FAREGAS, { expiresIn: '1m' });
        const autorizado = token({ ...contexto, faregas_flow: 'authenticated', session_jti: sesiones[0] });
        const previo = token({ username: 'operador', faregas_flow: 'pre-select' });
        const restringido = token({ username: 'sin_permiso', planta_key: 'QA', faregas_flow: 'authenticated', session_jti: sesiones[1] });
        const http = async (url, method, body, credencial = autorizado) => {
            const r = await fetch(`http://127.0.0.1:${server.address().port}/api/faregas${url}`, {
                method, headers: { authorization: 'Bearer ' + credencial, 'content-type': 'application/json' },
                body: body === undefined ? undefined : JSON.stringify(body),
            });
            return { status: r.status, json: await r.json() };
        };
        const rutaPago = '/certificados/borradores/10/pagos';
        const guardar = await http(rutaPago, 'PUT', { ...preparacion, recepcionConfirmada: true });
        assert.equal(guardar.status,200,JSON.stringify(guardar.json));
        const preparado = (await http(rutaPago, 'GET')).json.data;
        assert.equal(preparado.pagosPreparados[0].importe,80);
        assert.equal(preparado.pagos.length,0);
        const confirmacion = { ...preparacion, recepcionConfirmada: true, idempotencia: randomUUID() };
        const bloqueado = await http(rutaPago + '/confirmar','POST',confirmacion,restringido);
        assert.equal(bloqueado.status,403);
        assert.equal((await http('/pagos/devoluciones','POST',reintegro,previo)).status,403);
        const respuestaCobro = await http(rutaPago + '/confirmar', 'POST', confirmacion);
        assert.equal(respuestaCobro.status,200,JSON.stringify(respuestaCobro.json));
        const cobro = respuestaCobro.json.data;
        assert.equal(cobro.orden.estado,'PAGADO');
        assert.equal(cobro.pagos.length,1);
        assert.deepEqual((await http(rutaPago + '/confirmar', 'POST', confirmacion)).json.data.pagos,cobro.pagos);
        assert.equal((await pagosSvc.obtenerPagos(10, contexto)).pagosPreparados.length,0);
        assert.equal((await app.query('SELECT count(*) FROM fg_pago_confirmacion WHERE pago_id=$1',[cobro.pagos[0].id])).rows[0].count,'1');
        const reintegroHttp = datos([{ pagoId: cobro.pagos[0].id, importe: 10 }],
            { ordenPagoId: cobro.orden.id, fechaEfectiva: new Date().toISOString() });
        const respuestaReintegro = await http('/pagos/devoluciones', 'POST', reintegroHttp);
        assert.equal(respuestaReintegro.status,200,JSON.stringify(respuestaReintegro.json));
        assert.equal(Number(respuestaReintegro.json.data.importe),10);
        assert.deepEqual((await http('/pagos/devoluciones','POST',reintegroHttp)).json,respuestaReintegro.json);
        await assert.rejects(pool.query("UPDATE entidadfinanciera SET nombre='Prohibido'"), /ESCRITURA COMPARTIDA/);
        await app.query(`INSERT INTO fg_pago(id,orden_pago_id,estado,importe,fechacreacion,tipocontado_key)
            VALUES (6,1,'CAN',7,CURRENT_TIMESTAMP,'efectivo')`);
        assert.deepEqual((await app.query('SELECT pago_id FROM fg_pago_historico_pendiente')).rows,[{ pago_id:'3' }]);
        const filtros = { plantasAutorizadas: ['QA'], desde: '2026-01-13', hasta: '2026-01-13' };
        const dashboard = require('../services/faregas-dashboard.service');
        const reporte = require('../services/faregas-reporte-financiero.service');
        assert.deepEqual((await dashboard.obtenerResumenDashboard(filtros)).caja, cajaDia(0,0,-60,60));
        assert.deepEqual((await reporte.obtenerReporteFinanciero(filtros)).caja, cajaDia(0,0,-60,60));
        const cobrosFlt = { ...filtros, desde: '2026-01-10', hasta: '2026-01-10' };
        const detalle = await dashboard.obtenerDetallePagos(cobrosFlt);
        assert.equal(detalle.total,2);
        assert.ok(detalle.items.every(pago => pago.estadoCertificado === 'BORRADOR'));
        const excel = await reporte.obtenerReporteFinanciero(cobrosFlt);
        assert.deepEqual(excel.historicosPendientes.map(pago => pago.pago_id),['3']);
        assert.deepEqual(excel.caja,cajaDia(100,0,100,0,25));
        const rango = 'desde=2026-01-10&hasta=2026-01-10&alcance=SEDE';
        const panelHttp = await http('/dashboard/resumen?' + rango, 'GET');
        const reporteHttp = await http('/dashboard/exportacion-financiera?' + rango, 'GET');
        assert.equal(panelHttp.status,200,JSON.stringify(panelHttp.json));
        assert.equal(reporteHttp.status,200,JSON.stringify(reporteHttp.json));
        assert.deepEqual(panelHttp.json.data.caja,excel.caja);
        assert.deepEqual(reporteHttp.json.data.caja,excel.caja);
        assert.equal((await http('/dashboard/resumen?' + rango, 'GET', undefined, restringido)).status,403);

        await pool.query(`
            INSERT INTO fg_certificado(id,tipo_certificado_clave,planta_key,estado,usuario_creacion,
                tarifa_codigo,precio_certificado,producto_facturacion_certificado_id)
            SELECT 11,tipo_certificado_clave,planta_key,'BORRADOR',usuario_creacion,
                tarifa_codigo,precio_certificado,producto_facturacion_certificado_id FROM fg_certificado WHERE id=10;
            INSERT INTO fg_perfil_permiso(perfil_clave,permiso_clave) VALUES ('LECTOR','MENU_INICIO');
            INSERT INTO fg_perfil_planta(perfil_clave,planta_key) VALUES ('LECTOR','QA');
            INSERT INTO fg_usuario_planta(usuario_username,plantas_key) VALUES ('sin_permiso','QA');
        `);
        const rutaCorreccion = '/certificados/borradores/11/pagos';
        const preparadoIncorrecto = { ...preparacion, pagos: [{ tipo:'efectivo', importe:80 }] };
        assert.equal((await http(rutaCorreccion, 'PUT', preparadoIncorrecto)).status,200);
        const eliminarPreparado = await http(rutaCorreccion,'PUT',{
            ...preparadoIncorrecto, pagos:[], pagosPreparados:[], soloPreparacion:true
        });
        assert.equal(eliminarPreparado.status,200,JSON.stringify(eliminarPreparado.json));
        assert.deepEqual((await http(rutaCorreccion,'GET')).json.data.pagosPreparados,[]);
        const confirmarPago = async (pagos, pagosConfirmadosIds=[]) => {
            const r = await http(rutaCorreccion + '/confirmar','POST',{
                ...preparacion, pagos, pagosConfirmadosIds, recepcionConfirmada:true, idempotencia:randomUUID()
            });
            assert.equal(r.status,200,JSON.stringify(r.json));
            return r.json.data;
        };
        const efectivo = await confirmarPago([{ tipo:'efectivo', importe:80 }]);
        const pagoActivo = (r, tipo) => r.pagos.find(p => p.estado === 'CAN' && p.tipoContadoKey === tipo);
        const motivo = { confirmado:true, motivo:'Corrección de medio de pago QA' };
        const quitar = (p, credencial) => http(rutaCorreccion + '/' + p.id + '/revertir','POST',motivo,credencial);
        const pagoEfectivo = pagoActivo(efectivo,'efectivo');
        const denegado = await quitar(pagoEfectivo,restringido);
        assert.equal(denegado.status,403,JSON.stringify(denegado.json));
        assert.equal(denegado.json.code,'CORRECCION_PAGO_NO_AUTORIZADA');
        const intentosReversion = await Promise.all([quitar(pagoEfectivo),quitar(pagoEfectivo)]);
        for (const r of intentosReversion) {
            assert.equal(r.status,200,JSON.stringify(r.json));
            assert.equal(Number(r.json.data.orden.saldo_pendiente),80);
        }
        const tarjeta = { tipo:'tarjeta', importe:50, tarjetaKey:'1', modalidadTarjeta:'DEBITO', nroOperacion:'QA-001' };
        const mixto = await confirmarPago([tarjeta,{ tipo:'efectivo', importe:30 }]);
        const conservado = pagoActivo(mixto,'efectivo');
        const reversionTarjeta = await quitar(pagoActivo(mixto,'tarjeta'));
        assert.equal(reversionTarjeta.status,200,JSON.stringify(reversionTarjeta.json));
        assert.equal(Number(reversionTarjeta.json.data.orden.saldo_pendiente),50);
        const hoy = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',dateStyle:'short'}).format(new Date());
        const fechaBanco = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
        assert.match(fechaBanco,/^\d{4}-\d{2}-\d{2}$/,hoy);
        const filtrosHoy = { ...filtros, desde:fechaBanco, hasta:fechaBanco };
        const cajaAntesBanco = (await dashboard.obtenerResumenDashboard(filtrosHoy)).caja;
        const banco = await confirmarPago([{ tipo:'efectivo', importe:30 },{
            tipo:'banco', importe:50, cuentaCorrienteKey:'QA-BANCO', entidadFinancieraKey:'SINT',
            nroOperacion:'QA-DEP-001', fechaDeposito:fechaBanco
        }],[conservado.id]);
        assert.equal(Number(banco.orden.importe_pagado),80);
        const cajaDespuesBanco = (await dashboard.obtenerResumenDashboard(filtrosHoy)).caja;
        assert.equal(cajaDespuesBanco.cobrosBrutos,cajaAntesBanco.cobrosBrutos,'un borrador cobrado no suma hasta emitir su comprobante');
        assert.equal(cajaDespuesBanco.devoluciones,cajaAntesBanco.devoluciones);
        assert.deepEqual((await reporte.obtenerReporteFinanciero(filtrosHoy)).caja,cajaDespuesBanco);
        const movimientos = (await pool.query(`SELECT p.estado,p.tipocontado_key,p.importe
            FROM fg_pago p WHERE p.orden_pago_id=$1 ORDER BY p.id`,[banco.orden.id])).rows;
        assert.deepEqual(movimientos.map(p=>[p.estado,p.tipocontado_key,Number(p.importe)]),[
            ['REV','efectivo',80],['CAN','efectivo',30],['REV','tarjeta',50],['CAN','banco',50]
        ]);
        assert.equal((await pool.query("SELECT count(*) FROM fg_auditoria_acceso WHERE certificado_id=11 AND evento='PAGO_BORRADOR_REVERTIDO'")).rows[0].count,'2');
        assert.equal((await pool.query('SELECT count(*) FROM fg_pago_devolucion WHERE orden_pago_id=$1',[banco.orden.id])).rows[0].count,'0');
        assert.equal((await pool.query('SELECT count(*) FROM fg_facturacion WHERE certificado_id=11')).rows[0].count,'0');
        await pool.query(`INSERT INTO fg_facturacion(id,planta_key,certificado_id,tipo_comprobante,tipo_documento_cliente,nro_documento,
                nombre_razon_social,direccion,base_imponible,igv,importe_total,entorno_facturador,estado,nro_comprobante,usuario_creacion)
            VALUES (11,'QA',11,'BOLETA','DNI','44556677','Sintético','QA',67.80,12.20,80,'PRODUCCION','PENDIENTE_SUNAT','QA-11','operador')`);
        const cajaEmitida = (await dashboard.obtenerResumenDashboard(filtrosHoy)).caja;
        assert.equal(cajaEmitida.cobrosBrutos - cajaDespuesBanco.cobrosBrutos,80);
    } finally {
        if (server) await new Promise(resolve => server.close(resolve));
        await app.end();
        await pool.end();
        await inicial.end();
        comando('pg_ctl', ['-D',dir,'-m','fast','-w','stop']);
    }
});

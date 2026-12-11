const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { Client } = require('pg');
const { hashSync } = require('bcryptjs');

Object.assign(process.env, {
    NODE_ENV: 'test',
    FAREGAS_NUBEFACT_DEMO_ONLY: 'true',
    FAREGAS_NUBEFACT_DEMO_AUTORIZADO: 'false',
    FAREGAS_NUBEFACT_DEMO_DATABASE: 'faregas_demo_banco_qa',
    FAREGAS_NUBEFACT_DEMO_FAREGAS_API_URL: 'https://api.nubefact.com/api/v1/ruta-qa-sintetica',
    FAREGAS_NUBEFACT_DEMO_FAREGAS_TOKEN: 'token-qa-sintetico',
    FAREGAS_NUBEFACT_DEMO_FAREGAS_RUC: '00000000001',
    APP_DATABASE_ENVIRONMENT: 'DEMO',
    NUBEFACT_ENABLED: 'true',
    NUBEFACT_ENVIRONMENT: 'DEMO',
    NUBEFACT_CORRELATIVOS_V2_ENABLED: 'true',
    NUBEFACT_PRODUCTION_CONFIRMED: 'false',
    NUBEFACT_ENVIAR_CLIENTE: 'false',
    NUBEFACT_ENVIAR_SUNAT: 'false',
    NUBEFACT_ALLOW_GLOBAL_FALLBACK: 'true',
    NUBEFACT_API_URL: 'https://api.nubefact.com/api/v1/produccion-sintetica',
    NUBEFACT_TOKEN: 'token-productivo-sintetico'
});

const banco = require('../services/faregas-cuenta-bancaria.service');
const demo = require('../services/faregas-nubefact-demo.policy');
const configuracion = require('../services/faregas-nubefact-config.service');
const correlativos = require('../services/faregas-correlativos-nubefact.service');
const pagos = require('../services/faregas-pagos.service');
const proveedor = require('../integrations/nubefact-faregas.client');
const certificados = require('../services/faregas-certificados.service');
const auth = require('../services/faregas-auth.service');
const db = require('../../../config/database');
const { construirPayloadNubefact, construirPayloadNota } = require('../integrations/nubefact-faregas.adapter');

test('DEMO cierra la emisión por defecto, ignora fallback y rechaza credenciales o base ajenas', async () => {
    const noConsultar = { query: () => assert.fail('No debe consultar la base con emisión deshabilitada') };
    await assert.rejects(configuracion.resolverParaPlanta('QA', noConsultar), { code: 'NUBEFACT_DEMO_EMISION_DESHABILITADA' });
    assert.throws(() => proveedor.emitirComprobante({}, { credentials: demo.obtenerCredenciales('FAREGAS', 'DEMO') }),
        { code: 'NUBEFACT_DEMO_EMISION_DESHABILITADA' });
    assert.equal(demo.obtenerCredenciales('OTRA', 'DEMO').token, '');
    assert.equal(demo.obtenerCredenciales('FAREGAS', 'PRODUCCION').token, '');
    process.env.FAREGAS_NUBEFACT_DEMO_AUTORIZADO = 'true';
    try {
        const baseCompartida = { query: async () => ({ rows: [{ nombre: 'inspeccion' }] }) };
        await assert.rejects(configuracion.resolverParaPlanta('QA', baseCompartida), { code: 'NUBEFACT_DEMO_BASE_NO_AISLADA' });
        const emisorDistinto = { query: async (sql) => sql.includes('current_database')
            ? { rows: [{ nombre: 'faregas_demo_banco_qa' }] }
            : { rowCount: 1, rows: [{
                planta_key: 'QA', empresa_key: 'FAREGAS', ruc_emisor: '10000000006',
                entorno: 'DEMO', credencial_clave: 'FAREGAS'
            }] } };
        await assert.rejects(configuracion.resolverParaPlanta('QA', emisorDistinto),
            { code: 'NUBEFACT_CREDENCIALES_RUC_NO_COINCIDE' });
        const options = { credentials: { source: 'NUBEFACT_GLOBAL_FALLBACK', token: 'token-productivo-sintetico' } };
        assert.throws(() => proveedor.emitirComprobante({}, options), { code: 'NUBEFACT_DEMO_CREDENCIALES_NO_AUTORIZADAS' });
        const clave = 'FAREGAS_NUBEFACT_DEMO_PROHIBIDA';
        process.env[`${clave}_API_URL`] = process.env.NUBEFACT_API_URL;
        process.env[`${clave}_TOKEN`] = process.env.NUBEFACT_TOKEN;
        try {
            assert.throws(() => demo.validarCredencialesDemo(demo.obtenerCredenciales('PROHIBIDA', 'DEMO')),
                { code: 'NUBEFACT_DEMO_CREDENCIAL_COMPARTIDA' });
        } finally {
            delete process.env[`${clave}_API_URL`];
            delete process.env[`${clave}_TOKEN`];
        }
    } finally {
        process.env.FAREGAS_NUBEFACT_DEMO_AUTORIZADO = 'false';
    }
});

test('DEMO no solicita envío a SUNAT o al cliente y bloquea redirecciones para los comprobantes', async () => {
    process.env.FAREGAS_NUBEFACT_DEMO_AUTORIZADO = 'true';
    try {
        const factura = {
            id: 1, tipo_comprobante: 'FACTURA', tipo_documento: 'RUC', nro_documento: '00000000001',
            serie: 'FTQA', numero: 1, codigo_unico: 'QA-1', nombre_razon_social: 'CLIENTE QA',
            email: 'cliente@example.invalid', condicion_pago: 'CONTADO', importe_total: 118,
            base_imponible: 100, igv: 18, sujeto_detraccion: false,
            servicio_codigo_snapshot: 'QA001', servicio_descripcion_snapshot: 'Certificado QA',
            fecha_documento: '2026-11-05'
        };
        const facturaPayload = construirPayloadNubefact({ facturacion: factura, certificadoData: { id: 1 } });
        const boletaPayload = construirPayloadNubefact({
            facturacion: { ...factura, tipo_comprobante: 'BOLETA', tipo_documento: 'DNI',
                nro_documento: '00000001', serie: 'BTQA', importe_total: 80, base_imponible: 67.80, igv: 12.20 },
            certificadoData: { id: 2 }
        });
        assert.equal(Number(boletaPayload.total), 80);
        assert.equal(Number(boletaPayload.total_gravada), 67.80);
        assert.equal(Number(boletaPayload.total_igv), 12.20);
        const notaPayload = construirPayloadNota({
            nota: { id: 3, serie: 'FCQA', numero: 1, motivo_codigo: '01', sustento: 'Anulación de prueba' },
            facturacion: factura, tipoNota: 'CREDITO',
            snapshotFiscal: { ...facturaPayload, fecha_de_emision: '2026-11-05' },
            datosFiscales: { items: facturaPayload.items }
        });
        const tipos = [];
        const httpClient = { post: async (_url, datos, opciones) => {
            assert.equal(opciones.maxRedirects, 0);
            assert.equal(datos.enviar_automaticamente_a_la_sunat, false);
            assert.equal(datos.enviar_automaticamente_al_cliente, false);
            tipos.push(datos.tipo_de_comprobante);
            return { status: 200, data: { aceptada_por_sunat: false,
                enlace_del_pdf: 'https://example.invalid/qa.pdf', enlace_del_xml: 'https://example.invalid/qa.xml' } };
        } };
        for (const payload of [facturaPayload, boletaPayload, notaPayload]) {
            const respuesta = await proveedor.emitirComprobante(payload, {
                credentials: demo.obtenerCredenciales('FAREGAS', 'DEMO'), httpClient
            });
            assert.equal(respuesta.status, 'PENDING_SUNAT');
            assert.match(respuesta.data.enlace_del_pdf, /\.pdf$/);
            assert.match(respuesta.data.enlace_del_xml, /\.xml$/);
        }
        assert.deepEqual(tipos, [1, 2, 3]);
    } finally {
        process.env.FAREGAS_NUBEFACT_DEMO_AUTORIZADO = 'false';
    }
});

test('PG 17 aislado: migración, pago bancario, reintento y comprobante DEMO simulado',
    { skip: process.env.FAREGAS_BANCO_QA_PG !== '1' }, async (t) => {
        const connection = { host: '127.0.0.1', port: 65457, database: 'faregas_demo_banco_qa', connectionTimeoutMillis: 2500 };
        const admin = new Client({ ...connection, user: 'faregas_qa' });
        await admin.connect();
        t.after(() => admin.end());
        const { rows: [destino] } = await admin.query('SELECT current_database() db,inet_server_addr() addr,inet_server_port() port');
        assert.deepEqual(destino, { db: connection.database, addr: connection.host, port: connection.port });
        assert.match((await admin.query('SHOW server_version')).rows[0].server_version, /^17\./);
        await admin.query(`
            DO $$ BEGIN
                IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='faregas_banco_qa_app') THEN
                    CREATE ROLE faregas_banco_qa_app LOGIN;
                END IF;
                IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='faregas_banco_qa_owner') THEN
                    CREATE ROLE faregas_banco_qa_owner NOLOGIN;
                END IF;
            END $$;
            CREATE TABLE public.fg_empresa (key varchar PRIMARY KEY, ruc text, nombre text,
                direccion text, cuenta_banco_nacion text, activo boolean NOT NULL DEFAULT true);
            CREATE TABLE public.fg_planta (key text PRIMARY KEY, empresa_key text, nombre text, activo boolean NOT NULL DEFAULT true);
            CREATE TABLE public.fg_empresa_facturador (empresa_key text, proveedor text, entorno text, activo boolean, credencial_clave text);
            CREATE TABLE public.formapago (key text PRIMARY KEY,nombre text);
            CREATE TABLE public.tarjeta (key text PRIMARY KEY,nombre text);
            CREATE TABLE public.entidadfinanciera (key text PRIMARY KEY,nombre text);
            CREATE TABLE public.cuentacorriente (key text PRIMARY KEY,nroctacorriente text);
            CREATE TABLE public.moneda (key text PRIMARY KEY);
            CREATE TABLE public.tipocontado (key text PRIMARY KEY);
            CREATE TABLE public.fg_orden_pago (
                formapago_key text CONSTRAINT fk_fg_orden_pago_formapago REFERENCES public.formapago(key),
                moneda_key text CONSTRAINT fk_fg_orden_pago_moneda REFERENCES public.moneda(key));
            CREATE TABLE public.fg_operacion_comercial (moneda_key text CONSTRAINT fk_fg_operacion_moneda REFERENCES public.moneda(key));
            CREATE TABLE public.fg_credito (moneda_key text CONSTRAINT fk_fg_credito_moneda REFERENCES public.moneda(key));
            CREATE TABLE public.fg_debito (moneda_key text CONSTRAINT fk_fg_debito_moneda REFERENCES public.moneda(key));
            CREATE TABLE public.fg_pago (
                id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, importe numeric, estado text, baseimponible numeric,
                digitotarjeta text, fechacreacion timestamp, fechdeposito timestamp, igv numeric,
                moneda_key text CONSTRAINT fk_fg_pago_moneda REFERENCES public.moneda(key),
                nrooperacionbanco text, nrooperaciontarjeta text, sendedtooffisis boolean, orden_pago_id bigint,
                cuentacorriente_key varchar(20) CONSTRAINT fk_fg_pago_cuenta REFERENCES public.cuentacorriente(key),
                entidadfinanciera_key varchar(20) CONSTRAINT fk_fg_pago_entidad REFERENCES public.entidadfinanciera(key),
                tarjeta_key text CONSTRAINT fk_fg_pago_tarjeta REFERENCES public.tarjeta(key),
                tipocontado_key text CONSTRAINT fk_fg_pago_tipo_contado REFERENCES public.tipocontado(key), modalidad_tarjeta text);
            CREATE TABLE public.fg_serie_comprobante (id bigint PRIMARY KEY, planta_key text, empresa_key text, tipo_comprobante text,
                serie text, ultimo_numero int, autogenerada boolean, proveedor_emision text, entorno_emision text,
                confirmada_produccion boolean, numero_inicial_confirmado int, activo boolean,
                es_predeterminada boolean, fecha_modificacion timestamp);
            CREATE TABLE public.fg_facturacion (id bigint PRIMARY KEY, estado text, numero int, serie_comprobante_id bigint,
                serie text, empresa_key text, entorno_facturador text, certificado_id bigint, importe_total numeric,
                moneda_key text CONSTRAINT fk_fg_facturacion_moneda REFERENCES public.moneda(key));
            CREATE TABLE public.persona(nrodocumentoidentidad text, nombres text, apellidos text, nombrerazonsocial text);
            CREATE TABLE public.fg_usuario(username text, estado boolean, persona_nrodocumentoidentidad text,
                contrasenha text, perfil_id text, user_type text);
            CREATE TABLE public.fg_usuario_planta(usuario_username text, plantas_key text);
            CREATE TABLE public.fg_perfil_planta(perfil_clave text, planta_key text);
            CREATE TABLE public.fg_perfil_permiso(perfil_clave text, permiso_clave text);
            CREATE TABLE public.fg_permiso(clave text, activo boolean);
            CREATE TABLE public.fg_descuentocomprobante(id bigint, certificado_id bigint, estado text,
                descuento_id bigint, descuento_cliente_id bigint);
            CREATE TABLE public.fg_descuento(id bigint, codigo text, nombre text);
            CREATE TABLE public.fg_descuentocliente(id bigint, codigo text);
            CREATE TABLE public.fg_tipo_certificado(clave text PRIMARY KEY, codigo text, ancho_correlativo int);
            CREATE TABLE public.fg_tarifa(codigo text, planta_key text, servicio_id bigint);
            CREATE TABLE public.fg_servicio(id bigint, modalidad text, formato_id bigint, tipo_flujo text);
            CREATE TABLE public.fg_certificado(id bigint PRIMARY KEY, planta_key text, tipo_certificado_clave text,
                tarifa_codigo text, estado text, numero_certificado text, fecha_emision date, formato_version_id bigint,
                fecha_modificacion timestamp, usuario_modificacion text);
            CREATE TABLE public.fg_correlativo_certificado_sede(id bigint PRIMARY KEY, planta_key text,
                rango_inicio int, rango_fin int, numero_actual int, estado text, fecha_asignacion timestamp, fecha_modificacion timestamp);
            INSERT INTO public.fg_empresa (key,ruc,nombre) VALUES ('FAREGAS','00000000001','FAREGAS QA');
            INSERT INTO public.fg_planta (key,empresa_key,nombre) VALUES ('QA','FAREGAS','SURCO QA');
            INSERT INTO public.fg_usuario_planta VALUES ('operador_qa','QA');
            INSERT INTO public.fg_perfil_planta VALUES ('OPERADOR','QA');
            INSERT INTO public.fg_perfil_permiso VALUES ('OPERADOR','FAREGAS_OPERAR_QA');
            INSERT INTO public.fg_permiso VALUES ('FAREGAS_OPERAR_QA',true);
            INSERT INTO public.fg_empresa_facturador VALUES ('FAREGAS','NUBEFACT','DEMO',true,'FAREGAS');
            INSERT INTO public.fg_tipo_certificado VALUES ('GNV_ANUAL','41',6);
            INSERT INTO public.fg_servicio VALUES (1,'ANUAL',NULL,'CERTIFICACION');
            INSERT INTO public.fg_tarifa VALUES ('QA-TARIFA','QA',1);
            INSERT INTO public.fg_certificado (id,planta_key,tipo_certificado_clave,tarifa_codigo,estado)
                VALUES (1,'QA','GNV_ANUAL','QA-TARIFA','BORRADOR');
            INSERT INTO public.fg_correlativo_certificado_sede
                VALUES (1,'QA',800001,800100,800000,'ACTIVO',CURRENT_TIMESTAMP,NULL);
            INSERT INTO public.formapago VALUES ('contado','CONTADO');
            INSERT INTO public.tarjeta VALUES ('qa','TARJETA QA');
            INSERT INTO public.entidadfinanciera VALUES ('legacy','BANCO LEGACY QA');
            INSERT INTO public.cuentacorriente VALUES ('legacy','999-legacy-QA');
            INSERT INTO public.moneda VALUES ('sol');
            INSERT INTO public.tipocontado VALUES ('banco'),('tarjeta'),('efectivo');
            INSERT INTO public.fg_pago(importe,estado,orden_pago_id,cuentacorriente_key,entidadfinanciera_key,tipocontado_key)
                VALUES (7,'CAN',1,'legacy','legacy','banco');
            INSERT INTO public.fg_serie_comprobante
                VALUES (1,'QA','FAREGAS','FACTURA','FQA1',0,true,'NUBEFACT','DEMO',false,0,true,true,NULL),
                       (2,'QA','FAREGAS','FACTURA','FP01',900,true,'NUBEFACT','PRODUCCION',true,900,true,true,NULL);
            GRANT USAGE, CREATE ON SCHEMA public TO faregas_banco_qa_owner;
            GRANT SELECT ON public.entidadfinanciera,public.cuentacorriente,public.formapago,
                public.tarjeta,public.moneda,public.tipocontado TO faregas_banco_qa_owner;
            ALTER TABLE public.fg_empresa OWNER TO faregas_banco_qa_owner;
            ALTER TABLE public.fg_pago OWNER TO faregas_banco_qa_owner;
            ALTER TABLE public.fg_orden_pago OWNER TO faregas_banco_qa_owner;
            ALTER TABLE public.fg_operacion_comercial OWNER TO faregas_banco_qa_owner;
            ALTER TABLE public.fg_facturacion OWNER TO faregas_banco_qa_owner;
            ALTER TABLE public.fg_credito OWNER TO faregas_banco_qa_owner;
            ALTER TABLE public.fg_debito OWNER TO faregas_banco_qa_owner;
        `);
        await admin.query(`INSERT INTO public.fg_usuario VALUES ('operador_qa',true,NULL,$1,'OPERADOR','USER')`,
            [hashSync('clave exclusiva de laboratorio', 4)]);
        const legados = async () => (await admin.query(`SELECT
            (SELECT jsonb_agg(to_jsonb(e)) FROM public.entidadfinanciera e) entidades,
            (SELECT jsonb_agg(to_jsonb(c)) FROM public.cuentacorriente c) cuentas,
            (SELECT jsonb_agg(to_jsonb(f) ORDER BY f.key) FROM public.formapago f) formas,
            (SELECT jsonb_agg(to_jsonb(t)) FROM public.tarjeta t) tarjetas,
            (SELECT jsonb_agg(to_jsonb(m)) FROM public.moneda m) monedas,
            (SELECT jsonb_agg(to_jsonb(t) ORDER BY t.key) FROM public.tipocontado t) tipos`)).rows[0];
        const antes = await legados();
        const migrar = async (sql) => {
            await admin.query('SET ROLE faregas_banco_qa_owner');
            try {
                await admin.query(sql);
            } catch (error) {
                await admin.query('ROLLBACK');
                throw error;
            } finally {
                await admin.query('RESET ROLE');
            }
        };
        const migracion = fs.readFileSync(path.join(__dirname, '../database/migrations/013_fg_cuenta_bancaria.sql'), 'utf8');
        await migrar(migracion);
        const independencia = fs.readFileSync(path.join(__dirname, '../database/migrations/014_fg_independencia_pagos.sql'), 'utf8');
        await assert.rejects(migrar(independencia), /FG_CATALOGOS_PAGO_INCOMPLETOS/);
        assert.deepEqual(await legados(), antes);
        assert.equal((await admin.query("SELECT to_regclass('public.fg_forma_pago') AS tabla")).rows[0].tabla, null);
        assert.equal((await admin.query("SELECT count(*)::int n FROM pg_constraint WHERE conname IN ('fk_fg_pago_cuenta','fk_fg_pago_entidad')")).rows[0].n, 2);
        await admin.query("INSERT INTO public.formapago VALUES ('credito','CRÉDITO')");
        const antesDelCorte = await legados();
        await migrar(independencia);
        const externas = await admin.query(`SELECT conname FROM pg_constraint
            WHERE contype='f' AND conrelid::regclass::text IN ('fg_pago','fg_orden_pago','fg_operacion_comercial','fg_facturacion','fg_credito','fg_debito')
            AND confrelid::regclass::text IN ('cuentacorriente','entidadfinanciera','moneda','tarjeta','tipocontado','formapago')`);
        assert.deepEqual(externas.rows, []);
        const historico = (await admin.query(`SELECT importe,cuentacorriente_key,entidadfinanciera_key,
            entidad_bancaria_nombre_legacy,numero_cuenta_legacy FROM public.fg_pago WHERE orden_pago_id=1`)).rows[0];
        assert.deepEqual(historico, { importe: '7', cuentacorriente_key: 'legacy', entidadfinanciera_key: 'legacy',
            entidad_bancaria_nombre_legacy: 'BANCO LEGACY QA', numero_cuenta_legacy: '999-legacy-QA' });
        await admin.query(`
            GRANT USAGE ON SCHEMA public TO faregas_banco_qa_app;
            GRANT SELECT ON public.fg_cuenta_bancaria,public.fg_forma_pago,public.fg_tarjeta_pago,
                public.fg_empresa,public.fg_planta,public.fg_empresa_facturador,public.fg_facturacion TO faregas_banco_qa_app;
            GRANT SELECT,INSERT,UPDATE ON public.fg_pago,public.fg_serie_comprobante TO faregas_banco_qa_app;
            GRANT SELECT ON public.fg_tipo_certificado,public.fg_servicio,public.fg_tarifa TO faregas_banco_qa_app;
            GRANT SELECT ON public.persona,public.fg_usuario,public.fg_usuario_planta,public.fg_perfil_planta,
                public.fg_perfil_permiso,public.fg_permiso,public.fg_descuentocomprobante,public.fg_descuento,
                public.fg_descuentocliente TO faregas_banco_qa_app;
            GRANT SELECT,UPDATE ON public.fg_correlativo_certificado_sede,public.fg_certificado TO faregas_banco_qa_app;
        `);
        const app = new Client({ ...connection, user: 'faregas_banco_qa_app' });
        await app.connect();
        t.after(() => app.end());
        assert.deepEqual(await legados(), antesDelCorte);
        await assert.rejects(app.query('SELECT * FROM public.cuentacorriente'), { code: '42501' });
        await assert.rejects(app.query('SELECT * FROM public.formapago'), { code: '42501' });
        assert.deepEqual((await pagos.listarPagosPorOrden(1, app)).map(x => x.cuentaCorrienteKey), ['legacy']);
        await assert.rejects(banco.obtenerMaestrosPago(app), { code: 'CUENTA_FAREGAS_NO_CONFIGURADA' });
        await admin.query(`INSERT INTO public.fg_cuenta_bancaria VALUES
            ('FG_QA_BANCO','FAREGAS','QA','BANCO SINTÉTICO','0000-0000','0000','00000000000000000000',false),
            ('FG_QA_BANCO2','FAREGAS','QA2','BANCO SINTÉTICO 2','0000-0002','0002','00000000000000000002',false)`);
        await admin.query("SELECT public.fg_rotar_cuenta_bancaria(NULL,'FG_QA_BANCO')");
        const maestros = await banco.obtenerMaestrosPago(app);
        assert.deepEqual(maestros.entidadesFinancieras, [{ key: 'QA', nombre: 'BANCO SINTÉTICO' }]);
        assert.equal(maestros.cuentasCorrientes[0].key, 'FG_QA_BANCO');
        await assert.rejects(banco.validarCuentaFaregas(app, 'legacy', 'legacy'), /CUENTA_BANCARIA_INVALIDA/);
        await assert.rejects(app.query('UPDATE public.fg_cuenta_bancaria SET activo=false'), { code: '42501' });
        await assert.rejects(app.query("SELECT public.fg_rotar_cuenta_bancaria('FG_QA_BANCO','FG_QA_BANCO2')"), { code: '42501' });
        await assert.rejects(app.query("INSERT INTO public.fg_pago(importe,tipocontado_key) VALUES(1,'banco')"), /CUENTA_BANCARIA_INVALIDA/);
        await assert.rejects(app.query(`INSERT INTO public.fg_pago(importe,tipocontado_key,cuentacorriente_key,entidadfinanciera_key)
            VALUES (1,'banco','legacy','legacy')`), /CUENTA_BANCARIA_INVALIDA/);
        await assert.rejects(app.query(`INSERT INTO public.fg_pago(importe,tipocontado_key,cuenta_bancaria_key,
            entidad_bancaria_key_snapshot,entidad_bancaria_nombre_snapshot)
            VALUES(1,'banco','FG_QA_BANCO','QA','ALTERADO')`), /CUENTA_BANCARIA_INVALIDA/);
        const pago = { tipo: 'banco', importe: 118, nroOperacion: 'QA001', fechaDeposito: '2026-01-01',
            cuentaCorrienteKey: 'FG_QA_BANCO', entidadFinancieraKey: 'QA' };
        await app.query('BEGIN');
        await pagos._private.insertarPagosNuevosSinAlterarExistentes(app, 2, [pago], []);
        await app.query('COMMIT');
        await admin.query("SELECT public.fg_rotar_cuenta_bancaria('FG_QA_BANCO','FG_QA_BANCO2')");
        assert.equal((await banco.obtenerMaestrosPago(app)).cuentasCorrientes[0].key, 'FG_QA_BANCO2');
        await assert.rejects(banco.validarCuentaFaregas(app, 'FG_QA_BANCO', 'QA'), /CUENTA_BANCARIA_INVALIDA/);
        await assert.rejects(admin.query("UPDATE public.fg_cuenta_bancaria SET numero='111' WHERE key='FG_QA_BANCO'"),
            /FG_CUENTA_INMUTABLE/);
        await assert.rejects(app.query("UPDATE public.fg_pago SET nrooperacionbanco='ALTERADO' WHERE orden_pago_id=2"),
            /FG_PAGO_DATOS_BANCARIOS_INMUTABLES/);
        assert.deepEqual((await admin.query('SELECT cuenta_anterior, cuenta_nueva FROM public.fg_cuenta_bancaria_rotacion ORDER BY fecha')).rows,
            [{ cuenta_anterior: null, cuenta_nueva: 'FG_QA_BANCO' }, { cuenta_anterior: 'FG_QA_BANCO', cuenta_nueva: 'FG_QA_BANCO2' }]);
        await app.query('BEGIN');
        await pagos._private.insertarPagosNuevosSinAlterarExistentes(app, 2, [pago], []);
        await app.query('COMMIT');
        assert.equal((await pagos.listarPagosPorOrden(2, app)).length, 1);
        const nuevo = (await admin.query('SELECT cuenta_bancaria_key,cuentacorriente_key,entidadfinanciera_key FROM public.fg_pago WHERE orden_pago_id=2')).rows[0];
        assert.deepEqual(nuevo, { cuenta_bancaria_key: 'FG_QA_BANCO', cuentacorriente_key: null, entidadfinanciera_key: null });
        await app.query('BEGIN');
        await pagos._private.insertarPagosNuevosSinAlterarExistentes(app, 3,
            [{ ...pago, cuentaCorrienteKey: 'FG_QA_BANCO2', entidadFinancieraKey: 'QA2', nroOperacion: 'QA002' }], []);
        await app.query('COMMIT');
        await assert.rejects(admin.query("SELECT public.fg_rotar_cuenta_bancaria('FG_QA_BANCO','FG_QA_BANCO2')"),
            /FG_CUENTA_ACTIVA_CAMBIO/);
        await admin.query("SELECT public.fg_rotar_cuenta_bancaria('FG_QA_BANCO2','FG_QA_BANCO')");
        assert.equal((await banco.obtenerMaestrosPago(app)).cuentasCorrientes[0].key, 'FG_QA_BANCO');
        assert.deepEqual((await admin.query(`SELECT cuenta_bancaria_key FROM public.fg_pago
            WHERE orden_pago_id IN (2,3) ORDER BY orden_pago_id`)).rows.map(row => row.cuenta_bancaria_key),
            ['FG_QA_BANCO', 'FG_QA_BANCO2']);
        assert.deepEqual(await legados(), antesDelCorte);
        t.mock.method(db, 'connect', async () => ({ query: app.query.bind(app), release() {} }));
        t.mock.method(db, 'query', (...args) => app.query(...args));
        t.mock.method(certificados, 'obtenerBorradorCompleto', async () => ({ tipo: { clave: 'GNV_ANUAL' } }));
        const { valido, user: usuario } = await auth.validarFaregas('operador_qa', 'clave exclusiva de laboratorio');
        assert.equal(valido, true);
        assert.deepEqual(await auth.getPermisosPorPerfil(usuario.perfil_id), ['FAREGAS_OPERAR_QA']);
        assert.deepEqual((await auth.getPlantasPorUsuario(usuario.username, usuario.perfil_id)).map(p => p.key), ['QA']);
        await assert.rejects(certificados.emitirCertificado(1, { ...usuario, username: 'sin_sede_qa' }), /PLANTA_NO_AUTORIZADA/);
        await assert.rejects(certificados.emitirCertificado(1, usuario), { code: 'NUBEFACT_DEMO_EMISION_DESHABILITADA' });
        assert.equal((await admin.query('SELECT numero_actual FROM public.fg_correlativo_certificado_sede')).rows[0].numero_actual, 800000);
        process.env.FAREGAS_NUBEFACT_DEMO_AUTORIZADO = 'true';
        try {
            const config = await configuracion.resolverParaPlanta('QA', app);
            assert.equal(config.environment, 'DEMO');
            const peticiones = [];
            const httpClient = { post: async (url, payload, options) => {
                assert.equal(url, process.env.FAREGAS_NUBEFACT_DEMO_FAREGAS_API_URL);
                assert.equal(options.maxRedirects, 0);
                peticiones.push(payload.operacion);
                if (payload.operacion === 'consultar_comprobante') return { status: 400, data: { errors: 'El comprobante no existe' } };
                assert.equal(payload.enviar_automaticamente_a_la_sunat, false);
                assert.equal(payload.enviar_automaticamente_al_cliente, false);
                return { status: 200, data: { aceptada_por_sunat: true, enlace_del_pdf: 'https://example.invalid/qa.pdf' } };
            } };
            await assert.rejects(correlativos.reservarSiguiente({ plantaKey: 'QA', tipoComprobante: 'FACTURA',
                environment: 'PRODUCCION', empresaKey: 'FAREGAS' }, app), { code: 'NUBEFACT_DEMO_BASE_NO_AISLADA' });
            await app.query('BEGIN');
            const serie = await correlativos.reservarSiguienteDisponible({
                plantaKey: 'QA', tipoComprobante: 'FACTURA', environment: config.environment,
                empresaKey: config.empresaKey, credentials: config.credentials,
                provider: { consultarComprobante: (input, opts) => proveedor.consultarComprobante(input, { ...opts, httpClient }) }
            }, app);
            await app.query('COMMIT');
            assert.equal(serie.nroComprobante, 'FQA1-00000001');
            const payload = construirPayloadNubefact({
                facturacion: { id: 1, tipo_comprobante: 'FACTURA', tipo_documento: 'RUC', nro_documento: '00000000001',
                    serie: serie.serie, numero: serie.numero, codigo_unico: 'QA-FQA1-1',
                    nombre_razon_social: 'CLIENTE QA', condicion_pago: 'CONTADO', importe_total: 118,
                    base_imponible: 100, igv: 18, sujeto_detraccion: false,
                    servicio_codigo_snapshot: 'QA001', servicio_descripcion_snapshot: 'Certificado práctico QA' },
                certificadoData: { id: 1, placa: 'QA-001' }
            });
            const respuesta = await proveedor.emitirComprobante(payload, { credentials: config.credentials, httpClient });
            assert.equal(respuesta.status, 'ACCEPTED');
            t.mock.method(certificados, 'validarEmision', async () => ({ valido: respuesta.status === 'ACCEPTED' }));
            await certificados.emitirCertificado(1, usuario);
            const emitido = (await admin.query('SELECT estado,numero_certificado FROM public.fg_certificado')).rows[0];
            assert.equal(emitido.estado, 'EMITIDO');
            assert.match(emitido.numero_certificado, /800001$/);
            assert.deepEqual(peticiones, ['consultar_comprobante', 'generar_comprobante']);
            assert.deepEqual((await admin.query('SELECT entorno_emision,ultimo_numero FROM public.fg_serie_comprobante ORDER BY id')).rows,
                [{ entorno_emision: 'DEMO', ultimo_numero: 1 }, { entorno_emision: 'PRODUCCION', ultimo_numero: 900 }]);
        } finally {
            process.env.FAREGAS_NUBEFACT_DEMO_AUTORIZADO = 'false';
        }
    });

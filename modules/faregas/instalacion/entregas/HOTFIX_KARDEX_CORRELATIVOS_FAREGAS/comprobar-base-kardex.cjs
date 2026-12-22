'use strict';
// SOLO LECTURA. Comprueba con la cuenta de la aplicacion que la migracion 016 este lista (instalar)
// o que volver al codigo anterior sea seguro (revertir). No imprime datos de conexion.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const [back, perfil, ca, modo] = process.argv.slice(2);
const local = createRequire(path.join(back, 'package.json'));
const controles = {
    instalar: `SELECT * FROM (VALUES
        ('migracion 016 instalada', obj_description(to_regclass('public.fg_correlativo_movimiento'), 'pg_class') = 'FAREGAS_KARDEX016'),
        ('la aplicacion lee y escribe la configuracion', has_table_privilege('public.fg_correlativo_tipo_config', 'SELECT') AND has_table_privilege('public.fg_correlativo_tipo_config', 'INSERT')
            AND has_table_privilege('public.fg_correlativo_tipo_config', 'UPDATE') AND has_table_privilege('public.fg_correlativo_sede_config', 'SELECT')
            AND has_table_privilege('public.fg_correlativo_sede_config', 'INSERT') AND has_table_privilege('public.fg_correlativo_sede_config', 'UPDATE')),
        ('la aplicacion registra movimientos', has_table_privilege('public.fg_correlativo_movimiento', 'SELECT') AND has_table_privilege('public.fg_correlativo_movimiento', 'INSERT')),
        ('la aplicacion lee saldos', has_table_privilege('public.fg_correlativo_saldo', 'SELECT') AND has_column_privilege('public.fg_correlativo_saldo', 'nivel_alertado', 'UPDATE')),
        ('la aplicacion reserva y alerta', has_table_privilege('public.fg_correlativo_reserva', 'INSERT') AND has_table_privilege('public.fg_correlativo_reserva', 'UPDATE')
            AND has_table_privilege('public.fg_correlativo_alerta', 'INSERT') AND has_table_privilege('public.fg_correlativo_alerta', 'UPDATE')
            AND has_table_privilege('public.fg_correlativo_numero_inutilizado', 'INSERT')),
        ('la aplicacion escribe rangos', has_table_privilege('public.fg_correlativo_certificado_sede', 'SELECT') AND has_table_privilege('public.fg_correlativo_certificado_sede', 'INSERT')
            AND has_table_privilege('public.fg_correlativo_certificado_sede', 'UPDATE')),
        ('los seis permisos existen', (SELECT count(*) = 6 FROM public.fg_permiso WHERE clave = 'FAREGAS_NOTIFICACION_CORRELATIVOS_RECIBIR' OR clave LIKE 'FAREGAS\\_CORRELATIVOS\\_%'))
        ) v(control, correcto)`,
    revertir: `SELECT * FROM (VALUES
        ('ninguna sede emite por tipo', NOT EXISTS (SELECT 1 FROM public.fg_correlativo_sede_config WHERE modo = 'POR_TIPO')),
        ('cada sede con recepciones por tipo conserva su rango mixto', NOT EXISTS (SELECT 1 FROM public.fg_correlativo_certificado_sede r GROUP BY r.planta_key
            HAVING bool_or(r.codigo_dg IS NOT NULL) AND NOT bool_or(r.codigo_dg IS NULL AND r.estado = 'ACTIVO'))),
        ('sin numeros inutilizados en rangos mixtos activos', NOT EXISTS (SELECT 1 FROM public.fg_correlativo_numero_inutilizado i
            JOIN public.fg_correlativo_certificado_sede r ON r.id = i.rango_id WHERE i.compensado_por_id IS NULL AND r.codigo_dg IS NULL AND r.estado = 'ACTIVO'))
        ) v(control, correcto)`
};
(async () => {
    if (!controles[modo]) throw { code: 'MODO_NO_RECONOCIDO' };
    const env = local('dotenv').parse(fs.readFileSync(perfil));
    if (!/^[a-z0-9.-]+\.rds\.amazonaws\.com$/i.test(env.DB_HOST || '') || !env.DB_NAME || !env.DB_USER || !env.DB_PASSWORD) throw { code: 'PERFIL_NO_VERIFICADO' };
    const { Client } = local('pg');
    const db = new Client({ host: env.DB_HOST, port: Number(env.DB_PORT || 5432), database: env.DB_NAME.trim(), user: env.DB_USER.trim(), password: env.DB_PASSWORD,
        ssl: { ca: fs.readFileSync(ca), rejectUnauthorized: true }, connectionTimeoutMillis: 8000,
        options: '-c default_transaction_read_only=on -c statement_timeout=15000 -c lock_timeout=2000', application_name: 'faregas_kardex_comprobacion' });
    await db.connect();
    let filas;
    try { filas = (await db.query(controles[modo])).rows; } finally { await db.end(); }
    for (const f of filas) console.log((f.correcto ? 'OK        ' : 'BLOQUEADO ') + f.control);
    if (filas.some((f) => !f.correcto)) throw { code: 'CONTROL_NO_APROBADO' };
    console.log('BASE_APROBADA ' + modo);
})().catch((error) => {
    const c = String(error.code || '');
    console.log(c === '42P01' || c === '42703' ? 'BLOQUEADO falta ejecutar la migracion 016' : 'BLOQUEADO ' + (/^[A-Z0-9_]{1,80}$/.test(c) ? c : 'SONDA_INCOMPLETA'));
    process.exitCode = 1;
});

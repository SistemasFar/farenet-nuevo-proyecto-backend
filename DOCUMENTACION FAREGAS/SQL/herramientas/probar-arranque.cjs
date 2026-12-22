'use strict';
// Sigue README_SQL.md en un PostgreSQL vacío, arranca el backend real con la cuenta de la aplicación y consulta sus rutas GET.
//   node "DOCUMENTACION FAREGAS/SQL/herramientas/probar-arranque.cjs" <carpeta bin de PostgreSQL 17>
// No lee .env, no activa tareas automáticas ni NubeFact y no se conecta a otra base.
const { spawn, execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const path = require('node:path');
const bcrypt = require('bcryptjs');
const { abrirLaboratorio, sql, leer, BACKEND } = require('../../../modules/faregas/tests/laboratorio/servidor-pg17.cjs');

const DOCS = path.join(BACKEND, 'DOCUMENTACION FAREGAS');
const PUERTO_PG = 65310, PUERTO = 65311, BASE = 'faregas_local';
const clave = `Aa1*${crypto.randomBytes(9).toString('hex')}`;

(async () => {
    const lab = abrirLaboratorio(process.argv[2]);
    let servidor, registro = '';
    try {
        lab.crear('servidor', PUERTO_PG);
        await sql(PUERTO_PG, 'postgres', [`CREATE DATABASE ${BASE} ENCODING 'UTF8' TEMPLATE template0`]);
        const alta = /-- primer-administrador\n([\s\S]*?)```/.exec(leer(path.join(DOCS, 'SQL/README_SQL.md')).replace(/\r/g, ''))[1]
            .replace('<RUC>', '20000000001').replaceAll('<CLAVE SEDE>', 'SEDE1').replaceAll('<USUARIO>', 'admin.prueba')
            .replace('<HASH>', bcrypt.hashSync(clave, 12)).replace(/<([A-Z ]+)>/g, '$1');
        await sql(PUERTO_PG, BASE, [...['MASTER', 'SEED'].map((n) => leer(path.join(DOCS, `SQL/FAREGAS_DATABASE_${n}.sql`))), alta]);

        const limpio = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(DB_|PG|FAREGAS_|NUBEFACT_|APP_|SMTP_)/.test(k)));
        servidor = spawn(process.execPath, ['app.js'], { cwd: BACKEND, env: { ...limpio, APP_ENV_FILE: lab.perfilVacio, HOST: '127.0.0.1', PORT: String(PUERTO),
            DB_HOST: '127.0.0.1', DB_PORT: String(PUERTO_PG), DB_NAME: BASE, DB_USER: 'faregas_app_user', DB_PASSWORD: 'laboratorio',
            JWT_SECRET_FAREGAS: crypto.randomBytes(32).toString('hex'), FAREGAS_CREDENTIAL_VAULT_KEY: crypto.randomBytes(32).toString('hex'), FAREGAS_CRON_ENABLED: 'false' } });
        servidor.stdout.on('data', (d) => { registro += d; });
        servidor.stderr.on('data', (d) => { registro += d; });
        const pedir = async (metodo, ruta, { token, cuerpo } = {}) => {
            const r = await fetch(`http://127.0.0.1:${PUERTO}${ruta}`, { method: metodo, body: cuerpo && JSON.stringify(cuerpo),
                headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) } });
            const texto = await r.text();
            let json; try { json = JSON.parse(texto); } catch { /* archivo o HTML */ }
            return { estado: r.status, json, texto };
        };
        for (let i = 0; ; i++) {
            const lista = await pedir('GET', '/api/ready').catch(() => null);
            if (lista?.estado === 200) break;
            if (i > 60) throw new Error('El backend no arrancó.');
            await new Promise((r) => setTimeout(r, 250));
        }
        const exigir = (ok, texto, detalle = '') => { if (!ok) throw new Error(`Prueba fallida: ${texto}. ${detalle}`); console.log(`OK  ${texto}`); };
        exigir(true, 'El backend arranca y llega a la base reconstruida');
        exigir((await pedir('POST', '/api/faregas/auth/login', { cuerpo: { username: 'admin.prueba', password: 'incorrecta' } })).estado === 401, 'Rechaza una contraseña incorrecta');
        const ingreso = await pedir('POST', '/api/faregas/auth/login', { cuerpo: { username: 'admin.prueba', password: clave } });
        exigir(ingreso.estado === 200 && ingreso.json.plantas.length === 1, 'El primer administrador inicia sesión y ve su sede', ingreso.texto);
        const sesion = await pedir('POST', '/api/faregas/auth/confirmar-planta', { token: ingreso.json.preToken, cuerpo: { plantaKey: 'SEDE1' } });
        const token = sesion.json?.accessToken;
        exigir(sesion.estado === 200 && token, 'Confirma la sede y recibe su sesión', sesion.texto);

        const rutas = JSON.parse(execFileSync(process.execPath, [path.join(DOCS, 'herramientas/generar-endpoints.cjs'), '--json'], { cwd: BACKEND, encoding: 'utf8', env: limpio }).match(/\[\{.*\}\]/s)[0])
            .filter(({ metodo, ruta }) => metodo === 'GET' && !/externos/.test(ruta));
        const cuenta = {}, errores = [], abiertas = [];
        for (const { ruta, acceso } of rutas) {
            const url = `${ruta.replace(/:[A-Za-z_]+/g, '1')}?desde=2026-01-01&hasta=2026-01-31`;
            if (acceso !== 'Público' && (await pedir('GET', url)).estado !== 401) abiertas.push(ruta);
            const r = await pedir('GET', url, { token });
            const grupo = `${Math.floor(r.estado / 100)}xx`;
            cuenta[grupo] = (cuenta[grupo] || 0) + 1;
            if (r.estado >= 500) errores.push(`${r.estado} ${ruta} ${r.texto.slice(0, 160)}`);
        }
        exigir(!abiertas.length, 'Sin sesión, ninguna ruta GET protegida responde', abiertas.join(', '));
        console.log(`    ${rutas.length} rutas GET con sesión:`, cuenta);
        // Respuestas esperadas en una base recién creada, explicadas en README_SQL.md.
        const previstos = /CUENTA_FAREGAS_NO_CONFIGURADA|\/api\/maestros\/(verificacion|lineas|ingenieros)/;
        if (errores.length) console.log(errores.map((e) => `    ${previstos.test(e) ? 'previsto' : 'INESPERADO'}: ${e}`).join('\n'));
        exigir(errores.every((e) => previstos.test(e)), 'Ninguna ruta falla de forma inesperada');
    } catch (error) {
        console.error(error.message, '\n', registro.split('\n').filter((l) => /error|42/i.test(l)).slice(-30).join('\n'));
        process.exitCode = 1;
    } finally {
        if (servidor) { servidor.kill(); await new Promise((r) => { servidor.once('close', r); setTimeout(r, 3000); }); }
        lab.cerrar();
    }
})();

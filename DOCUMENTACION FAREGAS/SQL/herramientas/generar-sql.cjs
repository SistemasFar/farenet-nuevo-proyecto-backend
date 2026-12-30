'use strict';
// Genera FAREGAS_DATABASE_MASTER, SEED, VERIFY y DICCIONARIO_DATOS a partir de las migraciones, y los prueba.
//   node "DOCUMENTACION FAREGAS/SQL/herramientas/generar-sql.cjs" <carpeta bin de PostgreSQL 17, con pg_dump>
// Levanta un PostgreSQL temporal en 127.0.0.1. No lee .env ni se conecta a otra base.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const { abrirLaboratorio, sql, pasosDelEsquema, leer } = require('../../../modules/faregas/tests/laboratorio/servidor-pg17.cjs');
const { INVENTARIO } = require('./inventario.cjs');

const SQL = path.resolve(__dirname, '..');
const PUERTO = 65300;
const DEPENDENCIAS = leer(path.join(SQL, 'fuentes/dependencias_farenet.sql'));
const COMPARTIDOS = leer(path.join(SQL, 'fuentes/catalogos_compartidos.sql'));
const TABLAS = JSON.parse(leer(path.join(SQL, 'fuentes/tablas.json')));
const LEGACY = [...DEPENDENCIAS.matchAll(/CREATE TABLE public\.(\w+)/g)].map((m) => m[1]);
// Las que solo se consultan al buscar un vehículo. Las otras 13 son obligatorias: hay relaciones o funciones que las usan.
const CONSULTA = ['categoria', 'vehiculoclase', 'marca', 'modelo', 'combustible', 'color', 'carroceria', 'tipopoliza', 'aseguradora', 'tarjetapropiedad', 'vehiculo'];
const OBLIGATORIAS = LEGACY.filter((t) => !CONSULTA.includes(t));
// Datos mínimos que el sistema necesita para funcionar, en orden de dependencia.
const CATALOGOS = ['fg_perfil', 'fg_permiso', 'fg_perfil_permiso', 'fg_tipo_certificado', 'fg_correlativo_ciclo', 'fg_hoja_tipo', 'fg_usuario', 'fg_descuento', 'fg_pago_caja_corte'];
// Los ciclos y los tipos de hoja dependen de otras filas: se copian tal cual de la migración que los crea.
const HOJAS = (() => {
    const texto = leer(path.resolve(SQL, '../../modules/faregas/database/migrations/023_fg_hojas_y_ciclos.sql')).replace(/\r/g, '');
    const tomar = (patron) => patron.exec(texto)[0].trim();
    return { fg_correlativo_ciclo: tomar(/INSERT INTO public\.fg_correlativo_ciclo[^;]*;/),
        fg_hoja_tipo: `${tomar(/INSERT INTO public\.fg_hoja_tipo[^;]*;/)}\n\n${tomar(/DO \$productos\$[\s\S]*?\n\$productos\$;/)}` };
})();

const lit = (v) => (v === null ? 'NULL' : typeof v === 'boolean' || typeof v === 'number' ? String(v).toUpperCase() : `'${String(v).replace(/'/g, "''")}'`);
const titulo = (n, t) => `\n-- ${'='.repeat(100)}\n-- ${n}. ${t}\n-- ${'='.repeat(100)}\n`;
const escribir = (nombre, texto) => fs.writeFileSync(path.join(SQL, nombre), `${texto.trimEnd()}\n`);

function objetos(volcado) {
    const partes = volcado.replace(/\r/g, '').split(/^--\n-- (?=Name: )/m).slice(1);
    return partes.map((p) => {
        const [, nombre, tipo] = /^Name: (.*?); Type: (.*?);/.exec(p);
        const texto = p.slice(p.indexOf('\n--\n') + 4).split(/^--\n-- PostgreSQL database dump complete/m)[0].replace(/^\\.*$/gm, '').trim();
        return { nombre, tipo, texto, tabla: nombre.split(' ')[0] };
    });
}

async function catalogosFaregas(db, soloSinPermisos) {
    const salida = [];
    for (const tabla of CATALOGOS) {
        if (HOJAS[tabla]) { salida.push(HOJAS[tabla]); continue; }
        const { rows: columnas } = await db.query(`SELECT column_name AS c FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = $1 AND is_identity = 'NO'
              AND COALESCE(column_default, '') !~* '(nextval|now\\(|current_timestamp|clock_timestamp)'
              AND data_type NOT LIKE 'timestamp%' ORDER BY ordinal_position`, [tabla]);
        const usadas = [];
        for (const { c } of columnas) {
            if ((await db.query(`SELECT 1 FROM ${tabla} WHERE ${c} IS NOT NULL LIMIT 1`)).rowCount) usadas.push(c);
        }
        if (tabla === 'fg_pago_caja_corte') {
            salida.push('-- Los cobros posteriores a esta fecha deben confirmarse en caja.\n'
                + 'INSERT INTO public.fg_pago_caja_corte (unico, instalado_en)\nSELECT TRUE, clock_timestamp() WHERE NOT EXISTS (SELECT 1 FROM public.fg_pago_caja_corte);');
            continue;
        }
        if (tabla === 'fg_descuento') {
            const { rows: [d] } = await db.query(`SELECT ${usadas.join(', ')}, fecha_inicio::text, fecha_fin::text FROM fg_descuento`);
            const c = [...usadas, 'fecha_inicio', 'fecha_fin'];
            salida.push(`INSERT INTO public.fg_descuento (${c.join(', ')})\nSELECT ${c.map((k) => (k.startsWith('fecha') ? `TIMESTAMP ${lit(d[k])}` : lit(d[k]))).join(', ')}\n`
                + `WHERE NOT EXISTS (SELECT 1 FROM public.fg_descuento WHERE upper(btrim(codigo)) = ${lit(d.codigo)});`);
            continue;
        }
        const { rows } = await db.query(`SELECT ${usadas.join(', ')} FROM ${tabla} ORDER BY ${usadas.map((_, i) => i + 1).join(', ')}`);
        const valores = rows.map((r) => `    (${usadas.map((c) => lit(r[c])).join(', ')})`).join(',\n');
        if (tabla === 'fg_perfil_permiso' && soloSinPermisos) {
            // Volver a ejecutar la semilla no devuelve permisos que un administrador haya retirado.
            salida.push(`INSERT INTO public.fg_perfil_permiso (perfil_clave, permiso_clave)\nSELECT v.perfil, v.permiso FROM (VALUES\n${valores}\n) AS v(perfil, permiso)\n`
                + 'WHERE NOT EXISTS (SELECT 1 FROM public.fg_perfil_permiso p WHERE p.perfil_clave = v.perfil);');
        } else {
            if (tabla === 'fg_usuario') salida.push('-- Cuenta técnica bloqueada: figura como autora de los datos iniciales y no puede iniciar sesión.');
            salida.push(`INSERT INTO public.${tabla} (${usadas.join(', ')}) VALUES\n${valores}\nON CONFLICT DO NOTHING;`);
        }
    }
    return salida.join('\n\n');
}

const resumen = (cte) => `SELECT CASE WHEN tipo IN ('VISTA', 'FUNCION') THEN nombre ELSE tabla END AS objeto,
           count(*)::int AS piezas, md5(string_agg(concat_ws('|', tipo, nombre, huella), ',' ORDER BY tipo COLLATE "C", nombre COLLATE "C")) AS huella
      FROM (${cte}) i WHERE tipo NOT IN ('SECUENCIA', 'PRIVILEGIO') GROUP BY 1`;

function maestro(lista, esperado, catalogos) {
    const de = (...tipos) => lista.filter((o) => tipos.includes(o.tipo));
    const propio = (o) => !LEGACY.includes(o.tabla) && !LEGACY.includes(/ON (?:TABLE )?public\.(\w+)/.exec(o.texto)?.[1]);
    const bloque = (textos) => `DO $faregas$ BEGIN\nIF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;\n\n${textos.join('\n\n')}\n\nEND $faregas$;`;
    const porModulo = (tipos, aplicar = (t) => t) => {
        const grupos = new Map(Object.values(TABLAS).map(({ modulo }) => [modulo, []]));
        for (const o of de(...tipos).filter(propio)) {
            const tabla = TABLAS[o.tabla] ? o.tabla : /ALTER TABLE (?:ONLY )?public\.(\w+)|ON public\.(\w+)/.exec(o.texto)?.slice(1).find(Boolean);
            if (!TABLAS[tabla]) throw new Error(`Describa ${tabla || o.nombre} en fuentes/tablas.json`);
            grupos.get(TABLAS[tabla].modulo).push(aplicar(o.texto, tabla));
        }
        return [...grupos].filter(([, t]) => t.length).map(([m, t]) => `-- ---- ${m} ----\n${bloque(t)}`).join('\n\n');
    };
    const juntar = (t) => t.replace(/\n    ADD CONSTRAINT/, ' ADD CONSTRAINT');
    const extra = [...LEGACY, 'tipoplaca', 'tipoinspeccion', 'conceptoinspeccion', 'conceptoinspecciondetalle', 'tipocertificado',
        'tipoautorizacion', 'tipodocumento'];
    const propios = Object.keys(TABLAS).length;
    return `-- FAREGAS_DATABASE_MASTER.sql
-- Construye desde cero la base de datos de FAREGAS: ${propios} tablas propias, con sus relaciones, funciones, permisos y catálogos.
-- Archivo generado por herramientas/generar-sql.cjs a partir de database/MIGRACION_SCRIPT.sql y las migraciones 013 a 023.
-- No lo edite a mano: agregue una migración y vuelva a generarlo.
--
-- Uso: psql -X -v ON_ERROR_STOP=1 -d <base> -f FAREGAS_DATABASE_MASTER.sql, o abrir y ejecutar el archivo completo en pgAdmin.
-- Todo ocurre en una sola transacción: si algo falla, no queda nada a medias.
--
-- Qué hace según la base que encuentre:
--   Sin objetos fg_*           Instala todo.
--   FAREGAS completo e igual   No cambia nada y lo informa.
--   FAREGAS incompleto o distinto   Se detiene y lista las diferencias. Para actualizar una base existente use las migraciones.
--
-- Dependencias de FARENET (sección 2): ${OBLIGATORIAS.length} tablas obligatorias y ${CONSULTA.length} de consulta de vehículos.
-- Si no existe ninguna, se crean con su definición real. Si están las obligatorias, se usan sin modificarlas.
-- Nunca se modifica una tabla existente que no empiece con fg_.
-- No contiene contraseñas ni datos de clientes, ventas o producción.

BEGIN;
SET LOCAL client_encoding = 'UTF8';
SET LOCAL standard_conforming_strings = on;
SET LOCAL check_function_bodies = off;
SET LOCAL client_min_messages = notice;
SET LOCAL lock_timeout = '10s';
SET LOCAL search_path = pg_catalog;
${titulo(1, 'COMPROBACIONES PREVIAS')}
CREATE TEMP TABLE fg_maestro_esperado (objeto text PRIMARY KEY, piezas int, huella text) ON COMMIT DROP;
INSERT INTO pg_temp.fg_maestro_esperado VALUES
${esperado.map((e) => `    (${lit(e.objeto)}, ${e.piezas}, ${lit(e.huella)})`).join(',\n')};

-- Estado real de la base, con la misma forma que la lista anterior.
CREATE TEMP VIEW fg_maestro_actual AS
    ${resumen(INVENTARIO)};

CREATE TEMP VIEW fg_maestro_diferencia AS
    SELECT COALESCE(e.objeto, a.objeto) AS objeto,
           CASE WHEN a.objeto IS NULL THEN 'falta' WHEN e.objeto IS NULL THEN 'no pertenece a esta versión' ELSE 'es distinto' END AS motivo
      FROM pg_temp.fg_maestro_esperado e FULL JOIN pg_temp.fg_maestro_actual a USING (objeto)
     WHERE a.huella IS DISTINCT FROM e.huella;

DO $faregas$
DECLARE
    actuales int; diferencias text; cuantas int;
BEGIN
    IF current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999 THEN
        RAISE EXCEPTION 'Este script se probó en PostgreSQL 17 y el servidor es %.', current_setting('server_version');
    END IF;
    IF pg_encoding_to_char((SELECT encoding FROM pg_database WHERE datname = current_database())) <> 'UTF8' THEN
        RAISE EXCEPTION 'La base debe usar la codificación UTF8.';
    END IF;
    SELECT count(*) INTO actuales FROM pg_temp.fg_maestro_actual;
    IF actuales = 0 THEN
        PERFORM set_config('faregas.instalar', 'si', true);
        RETURN;
    END IF;
    PERFORM set_config('faregas.instalar', 'no', true);
    SELECT count(*), string_agg(objeto || ' ' || motivo, '; ' ORDER BY objeto) FILTER (WHERE fila <= 30) INTO cuantas, diferencias
      FROM (SELECT d.*, row_number() OVER (ORDER BY objeto) AS fila FROM pg_temp.fg_maestro_diferencia d) x;
    IF cuantas > 0 THEN
        RAISE EXCEPTION 'La base ya contiene FAREGAS y no coincide con esta versión en % objetos. No se cambió nada.', cuantas
            USING DETAIL = diferencias, HINT = 'Use las migraciones incrementales. Para ver el detalle ejecute FAREGAS_DATABASE_VERIFY.sql.';
    END IF;
    RAISE NOTICE 'FAREGAS ya está instalado y completo. No se cambió nada.';
END $faregas$;
${titulo(2, 'EXTENSIÓN Y DEPENDENCIAS DE FARENET')}
-- btree_gist permite impedir que dos rangos de correlativos se superpongan.
${bloque(['CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;'])}

-- Tablas que FAREGAS lee y FARENET administra. Definición copiada del esquema real, sin columnas añadidas.
DO $faregas$
DECLARE
    obligatorias text[] := ARRAY[${OBLIGATORIAS.map(lit).join(', ')}];
    consulta text[] := ARRAY[${CONSULTA.map(lit).join(', ')}];
    presentes text; faltan text; faltan_consulta text;
BEGIN
    IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;
    SELECT string_agg(t, ', ') FILTER (WHERE to_regclass('public.' || t) IS NOT NULL),
           string_agg(t, ', ') FILTER (WHERE to_regclass('public.' || t) IS NULL AND t = ANY(obligatorias)),
           string_agg(t, ', ') FILTER (WHERE to_regclass('public.' || t) IS NULL AND t = ANY(consulta))
      INTO presentes, faltan, faltan_consulta FROM unnest(obligatorias || consulta) t;
    IF faltan IS NULL THEN
        RAISE NOTICE 'Las tablas de FARENET ya existen y se usan sin modificarlas.';
        IF faltan_consulta IS NOT NULL THEN
            RAISE WARNING 'La búsqueda de vehículos por placa necesita también: %.', faltan_consulta;
        END IF;
        RETURN;
    END IF;
    IF presentes IS NOT NULL THEN
        RAISE EXCEPTION 'FARENET está incompleto. Faltan: %. Complételo con su responsable antes de instalar FAREGAS.', faltan;
    END IF;

${DEPENDENCIAS.trim()}
END $faregas$;
${titulo(3, 'FUNCIONES')}
${bloque(de('FUNCTION').map((o) => o.texto))}
${titulo(4, 'SECUENCIAS')}
${bloque(de('SEQUENCE').filter((o) => o.texto.startsWith('CREATE')).map((o) => o.texto.replace(/\n\s+/g, ' ')))}
${titulo(5, 'TABLAS')}
${porModulo(['TABLE'], (t, tabla) => `-- ${TABLAS[tabla].descripcion}.\n${t}`)}
${titulo(6, 'NUMERACIÓN AUTOMÁTICA')}
${bloque([...de('SEQUENCE').filter((o) => o.texto.startsWith('ALTER')), ...de('SEQUENCE OWNED BY', 'DEFAULT')].map((o) => o.texto.replace(/\n\s*/g, ' ')))}
${titulo(7, 'CLAVES PRIMARIAS, ÚNICAS Y DE EXCLUSIÓN')}
${porModulo(['CONSTRAINT'], juntar)}
${titulo(8, 'RELACIONES ENTRE TABLAS')}
${porModulo(['FK CONSTRAINT'], juntar)}
${titulo(9, 'ÍNDICES')}
${porModulo(['INDEX'])}
${titulo(10, 'VISTAS')}
${bloque(de('VIEW').map((o) => o.texto))}
${titulo(11, 'TRIGGERS')}
${porModulo(['TRIGGER'])}
${titulo(12, 'COMENTARIOS')}
${bloque(de('COMMENT').filter((o) => /public\.fg_/.test(o.texto)).map((o) => o.texto))}
${titulo(13, 'CATÁLOGOS INDISPENSABLES')}
${bloque([catalogos])}
${titulo(14, 'CUENTA DE LA APLICACIÓN Y PRIVILEGIOS')}
-- La cuenta se crea sin contraseña. Asígnela después con ALTER ROLE, fuera de este archivo.
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;
IF to_regrole('faregas_app_user') IS NULL THEN
    CREATE ROLE faregas_app_user LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION CONNECTION LIMIT 50;
END IF;
REVOKE CREATE ON SCHEMA public FROM faregas_app_user;
GRANT USAGE ON SCHEMA public TO faregas_app_user;

${de('ACL').filter((o) => /public\.fg_/.test(o.texto)).map((o) => o.texto.replace(/\n+/g, '\n')).join('\n')}
END $faregas$;

-- Solo lectura sobre los catálogos de FARENET que existan.
DO $faregas$
DECLARE t text;
BEGIN
    IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;
    FOREACH t IN ARRAY ARRAY[${extra.map(lit).join(', ')}] LOOP
        IF to_regclass('public.' || t) IS NOT NULL THEN EXECUTE format('GRANT SELECT ON TABLE public.%I TO faregas_app_user', t); END IF;
    END LOOP;
END $faregas$;
${titulo(15, 'COMPROBACIÓN FINAL')}
DO $faregas$
DECLARE diferencias text;
BEGIN
    SELECT string_agg(objeto || ' ' || motivo, '; ') INTO diferencias FROM pg_temp.fg_maestro_diferencia;
    IF diferencias IS NOT NULL THEN
        RAISE EXCEPTION 'La instalación no coincide con lo esperado. Se revierte todo.' USING DETAIL = diferencias;
    END IF;
    IF current_setting('faregas.instalar') = 'si' THEN RAISE NOTICE 'FAREGAS instalado: ${propios} tablas comprobadas.'; END IF;
END $faregas$;

COMMIT;`;
}

const semilla = (catalogos) => `-- FAREGAS_DATABASE_SEED.sql
-- Datos iniciales: catálogos propios de FAREGAS y, en una instalación independiente, los que normalmente aporta FARENET.
-- Generado por herramientas/generar-sql.cjs. Ejecútelo después de FAREGAS_DATABASE_MASTER.sql.
-- Se puede repetir: agrega lo que falta, no cambia lo existente ni devuelve permisos retirados a un perfil que ya tiene otros.
-- No incluye clientes, cuentas bancarias, credenciales ni ventas.

BEGIN;
SET LOCAL client_encoding = 'UTF8';
SET LOCAL lock_timeout = '10s';
${titulo(1, 'CATÁLOGOS DE FAREGAS')}
${catalogos}

-- El código reconoce este permiso, pero el esquema inicial no lo crea. Se registra sin asignarlo a ningún perfil.
INSERT INTO public.fg_permiso (clave, nombre, modulo, descripcion, activo) VALUES
    ('FAREGAS_ACCESO_GLOBAL_SEDES', 'Acceso global a sedes', 'FAREGAS', 'Permite operar en todas las sedes activas, sin conceder permisos operativos adicionales.', TRUE)
ON CONFLICT DO NOTHING;
${titulo(2, 'CATÁLOGOS COMPARTIDOS')}
${COMPARTIDOS.trim()}

COMMIT;`;

const verificacion = (piezas) => `-- FAREGAS_DATABASE_VERIFY.sql
-- Compara la base con el esquema definitivo de FAREGAS, objeto por objeto. Solo lectura.
-- Generado por herramientas/generar-sql.cjs.
-- El primer renglón da el resultado general. Después viene un total por tipo y, si hay diferencias, una fila por cada una.

BEGIN TRANSACTION READ ONLY;
SET LOCAL search_path = pg_catalog;

WITH esperado(tipo, tabla, nombre, huella) AS (VALUES
${piezas.map((p) => `    (${lit(p.tipo)}, ${lit(p.tabla)}, ${lit(p.nombre)}, ${lit(p.huella)})`).join(',\n')}
), actual AS (${INVENTARIO}
), cruce AS (
    SELECT tipo, tabla, nombre, e.huella AS h_esperada, a.huella AS h_actual,
           CASE WHEN a.huella IS NULL THEN 'FALTA' WHEN e.huella IS NULL THEN 'SOBRA' WHEN a.huella <> e.huella THEN 'DISTINTO' ELSE 'OK' END AS estado
      FROM esperado e FULL JOIN actual a USING (tipo, tabla, nombre)
), seguridad AS (
    SELECT 'La cuenta de la aplicación no escribe en tablas ajenas' AS control,
           (SELECT count(*) FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) g
             WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND left(c.relname, 3) <> 'fg_'
               AND g.grantee = to_regrole('faregas_app_user') AND g.privilege_type <> 'SELECT') AS fallos
    UNION ALL
    SELECT 'La cuenta de la aplicación existe y no es administradora',
           (SELECT count(*) FROM (SELECT 1) x WHERE NOT EXISTS (SELECT 1 FROM pg_roles
             WHERE rolname = 'faregas_app_user' AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole))
)
SELECT seccion, detalle, esperados, encontrados, resultado FROM (
    SELECT 1 AS orden, 'RESULTADO GENERAL' AS seccion, current_database()::text || ', PostgreSQL ' || current_setting('server_version') AS detalle,
           count(h_esperada) AS esperados, count(h_actual) AS encontrados,
           CASE WHEN count(*) FILTER (WHERE estado <> 'OK') + (SELECT sum(fallos) FROM seguridad) = 0 THEN 'OK' ELSE 'HAY DIFERENCIAS' END AS resultado
      FROM cruce
    UNION ALL
    SELECT 2, 'TABLA', 'Tablas', count(DISTINCT tabla) FILTER (WHERE h_esperada IS NOT NULL), count(DISTINCT tabla) FILTER (WHERE h_actual IS NOT NULL),
           CASE WHEN count(DISTINCT tabla) FILTER (WHERE h_esperada IS NOT NULL) = count(DISTINCT tabla) FILTER (WHERE h_actual IS NOT NULL) THEN 'OK' ELSE 'REVISAR' END
      FROM cruce WHERE tipo = 'COLUMNA'
    UNION ALL
    SELECT 3, tipo, 'Total', count(h_esperada), count(h_actual), CASE WHEN bool_and(estado = 'OK') THEN 'OK' ELSE 'REVISAR' END FROM cruce GROUP BY tipo
    UNION ALL
    SELECT 4, 'SEGURIDAD', control, 0, fallos, CASE WHEN fallos = 0 THEN 'OK' ELSE 'REVISAR' END FROM seguridad
    UNION ALL
    SELECT 5, tipo, concat_ws('.', NULLIF(tabla, ''), nombre), NULL, NULL, estado FROM cruce WHERE estado <> 'OK'
) r ORDER BY orden, seccion, detalle;

ROLLBACK;`;

async function diccionario(db, totales) {
    const { rows: columnas } = await db.query(`SELECT c.relname::text AS tabla, a.attname::text AS nombre, format_type(a.atttypid, a.atttypmod) AS tipo,
            a.attnotnull AS obligatoria, a.attidentity <> '' AS identidad, pg_get_expr(d.adbin, d.adrelid) AS defecto, col_description(c.oid, a.attnum) AS nota,
            EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'p' AND a.attnum = ANY(k.conkey)) AS pk,
            (SELECT string_agg(DISTINCT format('%s.%s', k.confrelid::regclass, (SELECT attname FROM pg_attribute WHERE attrelid = k.confrelid AND attnum = k.confkey[array_position(k.conkey, a.attnum)])), ', ')
               FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'f' AND a.attnum = ANY(k.conkey)) AS fk
        FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
        LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
        WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND left(c.relname, 3) = 'fg_' ORDER BY c.relname, a.attnum`);
    const { rows: reglas } = await db.query(`SELECT conrelid::regclass::text AS tabla, conname, contype, pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE connamespace = 'public'::regnamespace AND contype IN ('u', 'c', 'x') ORDER BY 1, contype, conname`);
    const { rows: indices } = await db.query(`SELECT x.indrelid::regclass::text AS tabla, i.relname AS nombre, pg_get_indexdef(i.oid) AS def FROM pg_index x
        JOIN pg_class i ON i.oid = x.indexrelid WHERE i.relnamespace = 'public'::regnamespace
          AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conindid = i.oid AND k.contype IN ('p', 'u', 'x')) ORDER BY 1, 2`);
    const { rows: disparadores } = await db.query(`SELECT t.tgrelid::regclass::text AS tabla, t.tgname AS nombre, p.proname AS funcion
        FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE NOT t.tgisinternal ORDER BY 1, 2`);
    const { rows: usadas } = await db.query(`SELECT confrelid::regclass::text AS tabla, string_agg(DISTINCT conrelid::regclass::text, ', ') AS por
        FROM pg_constraint WHERE contype = 'f' AND confrelid <> conrelid GROUP BY 1`);
    const limpio = (t) => t.replace(/\|/g, '\\|').replace(/\s+/g, ' ').replace(/public\./g, '');
    const modulos = [...new Set(Object.values(TABLAS).map((t) => t.modulo))];
    const ancla = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
    const texto = [`# Diccionario de datos de FAREGAS

Generado desde el esquema real con \`herramientas/generar-sql.cjs\`. No lo edite a mano.

${totales}

**PK** es la clave primaria y **FK** la tabla y columna a la que apunta. "Obligatoria" significa que no admite valores vacíos.

## Índice

${modulos.map((m) => `- [${m}](#${ancla(m)}): ${Object.keys(TABLAS).filter((t) => TABLAS[t].modulo === m).map((t) => `[\`${t}\`](#${t})`).join(', ')}`).join('\n')}`];
    for (const m of modulos) {
        texto.push(`## ${m}`);
        for (const t of Object.keys(TABLAS).filter((k) => TABLAS[k].modulo === m)) {
            const filas = columnas.filter((c) => c.tabla === t).map((c) => `| \`${c.nombre}\` | ${c.tipo.replace('character varying', 'varchar').replace('timestamp without time zone', 'timestamp').replace('timestamp with time zone', 'timestamptz')} | ${c.obligatoria ? 'Sí' : 'No'} | ${c.identidad || /nextval/.test(c.defecto || '') ? 'automático' : c.defecto ? `\`${limpio(c.defecto)}\`` : ''} | ${[c.pk && 'PK', c.fk && `FK a \`${c.fk}\``].filter(Boolean).join(', ')} | ${c.nota ? limpio(c.nota) : ''} |`);
            const partes = [`### ${t}\n\n${TABLAS[t].descripcion}.`, `| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |\n|---|---|---|---|---|---|\n${filas.join('\n')}`];
            const r = reglas.filter((x) => x.tabla === t), i = indices.filter((x) => x.tabla === t), d = disparadores.filter((x) => x.tabla === t);
            if (r.length) partes.push(`Reglas:\n\n${r.map((x) => `- \`${x.conname}\`: \`${limpio(x.def)}\``).join('\n')}`);
            if (i.length) partes.push(`Índices:\n\n${i.map((x) => `- \`${x.nombre}\`: \`${limpio(x.def.replace(/^CREATE (UNIQUE )?INDEX \S+ ON \S+ USING /, '$1'))}\``).join('\n')}`);
            if (d.length) partes.push(`Triggers: ${d.map((x) => `\`${x.nombre}\` ejecuta \`${x.funcion}\``).join('; ')}.`);
            const u = usadas.find((x) => x.tabla === t);
            if (u) partes.push(`La usan: ${u.por.split(', ').map((x) => `\`${x}\``).join(', ')}.`);
            texto.push(partes.join('\n\n'));
        }
    }
    const { rows: vistas } = await db.query("SELECT viewname, definition FROM pg_views WHERE schemaname = 'public' AND left(viewname, 3) = 'fg_' ORDER BY 1");
    const { rows: funciones } = await db.query(`SELECT proname || '(' || pg_get_function_identity_arguments(oid) || ')' AS f, prosecdef, obj_description(oid) AS nota,
        (SELECT string_agg(DISTINCT tgrelid::regclass::text, ', ') FROM pg_trigger WHERE tgfoid = p.oid) AS en FROM pg_proc p
        WHERE pronamespace = 'public'::regnamespace AND left(proname, 3) = 'fg_' ORDER BY 1`);
    texto.push(`## Vistas\n\n${vistas.map((v) => `### ${v.viewname}\n\n\`\`\`sql\n${v.definition.trim()}\n\`\`\``).join('\n\n')}`);
    texto.push(`## Funciones\n\n| Función | Se ejecuta en | Con permisos del dueño |\n|---|---|---|\n${funciones.map((f) => `| \`${f.f}\` | ${f.en ? f.en.split(', ').map((x) => `\`${x}\``).join(', ') : 'Uso directo'} | ${f.prosecdef ? 'Sí' : 'No'} |`).join('\n')}`);
    return texto.join('\n\n');
}

(async () => {
    const [bin] = process.argv.slice(2);
    const lab = abrirLaboratorio(bin);
    const conectar = async (database) => {
        const db = new Client({ host: '127.0.0.1', port: PUERTO, user: 'postgres', database });
        db.on('error', () => { /* el servidor temporal se cierra al terminar */ });
        await db.connect();
        return db;
    };
    try {
        if (!lab.exe('pg_dump')) throw new Error('Falta pg_dump en la carpeta indicada.');
        lab.crear('servidor', PUERTO);
        await sql(PUERTO, 'postgres', ['CREATE DATABASE referencia', 'CREATE DATABASE vacia', 'CREATE DATABASE compartida', 'CREATE DATABASE parcial']);
        // Referencia: el mismo recorrido que siguió AWS, esquema inicial y migraciones una por una.
        await sql(PUERTO, 'referencia', [DEPENDENCIAS, ...pasosDelEsquema()]);
        const ref = await conectar('referencia');
        await ref.query('SET search_path = pg_catalog');
        const { rows: piezas } = await ref.query(`SELECT * FROM (${INVENTARIO}) i ORDER BY tipo COLLATE "C", tabla COLLATE "C", nombre COLLATE "C"`);
        const { rows: esperado } = await ref.query(`SELECT * FROM (${resumen(INVENTARIO)}) r ORDER BY objeto COLLATE "C"`);
        await ref.query('SET search_path = public');
        const volcado = execFileSync(lab.exe('pg_dump'), ['-h', '127.0.0.1', '-p', String(PUERTO), '-U', 'postgres', '-s', '--no-owner', 'referencia'],
            { encoding: 'utf8', maxBuffer: 1 << 26 });
        const enCatalogos = await catalogosFaregas(ref, false);
        escribir('FAREGAS_DATABASE_MASTER.sql', maestro(objetos(volcado), esperado, enCatalogos));
        escribir('FAREGAS_DATABASE_SEED.sql', semilla(await catalogosFaregas(ref, true)));
        escribir('FAREGAS_DATABASE_VERIFY.sql', verificacion(piezas));
        const cuenta = (t) => piezas.filter((p) => p.tipo === t).length;
        const { rows: [n] } = await ref.query(`SELECT count(*) FILTER (WHERE contype = 'p') AS pk, count(*) FILTER (WHERE contype = 'f') AS fk,
            count(*) FILTER (WHERE contype = 'u') AS un, count(*) FILTER (WHERE contype = 'c') AS ch, count(*) FILTER (WHERE contype = 'x') AS ex
            FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND left(conrelid::regclass::text, 3) = 'fg_'`);
        const { rows: [k] } = await ref.query('SELECT (SELECT count(*) FROM fg_permiso) AS permisos, (SELECT count(*) FROM fg_perfil) AS perfiles');
        const totales = `| Objeto | Cantidad |\n|---|---|\n| Tablas | ${Object.keys(TABLAS).length} |\n| Columnas | ${cuenta('COLUMNA')} |\n| Índices | ${cuenta('INDICE')} |\n`
            + `| Restricciones | ${cuenta('RESTRICCION')} (${n.pk} primarias, ${n.fk} foráneas, ${n.un} únicas, ${n.ch} de validación, ${n.ex} de exclusión) |\n`
            + `| Funciones | ${cuenta('FUNCION')} |\n| Triggers | ${cuenta('TRIGGER')} |\n| Vistas | ${cuenta('VISTA')} |\n| Secuencias | ${cuenta('SECUENCIA')} |\n`
            + `| Permisos del sistema | ${k.permisos} |\n| Perfiles iniciales | ${k.perfiles} |\n| Privilegios de la cuenta de la aplicación | ${cuenta('PRIVILEGIO')} |`;
        escribir('DICCIONARIO_DATOS.md', await diccionario(ref, totales));
        console.log(totales);

        // Pruebas sobre bases nuevas.
        const master = leer(path.join(SQL, 'FAREGAS_DATABASE_MASTER.sql')), seed = leer(path.join(SQL, 'FAREGAS_DATABASE_SEED.sql'));
        const verify = leer(path.join(SQL, 'FAREGAS_DATABASE_VERIFY.sql')), diag = leer(path.join(SQL, 'FAREGAS_DATABASE_DIAGNOSTIC.sql'));
        const exigir = (ok, texto) => { if (!ok) throw new Error(`Prueba fallida: ${texto}`); console.log(`OK  ${texto}`); };
        const verificar = async (base, mostrar = true) => {
            const { rows } = (await sql(PUERTO, base, [verify])).find((r) => r.rows?.length);
            const fallos = rows.filter((r) => r.resultado !== 'OK').slice(1, 20);
            if (mostrar && fallos.length) console.log(fallos);
            return rows[0].resultado === 'OK';
        };
        const huella = (base) => execFileSync(lab.exe('pg_dump'), ['-h', '127.0.0.1', '-p', String(PUERTO), '-U', 'postgres', '--no-owner', '--inserts', base],
            { encoding: 'utf8', maxBuffer: 1 << 27 }).replace(/^\\(un)?restrict.*$/gm, '');
        await sql(PUERTO, 'vacia', [master]);
        exigir(await verificar('vacia'), 'Instalación en una base vacía, idéntica a la referencia');
        await sql(PUERTO, 'vacia', [seed]);
        const una = huella('vacia');
        await sql(PUERTO, 'vacia', [master, seed]);
        exigir(huella('vacia') === una, 'La segunda ejecución no cambia estructura ni datos');
        await sql(PUERTO, 'compartida', [DEPENDENCIAS, "INSERT INTO moneda VALUES ('sol', 'PEN', 'Propia de FARENET', 'S/', NULL, 0)"]);
        await sql(PUERTO, 'compartida', [master, seed]);
        exigir(await verificar('compartida') && (await sql(PUERTO, 'compartida', ['SELECT nombre FROM moneda'])).rows.map((r) => r.nombre).join() === 'Propia de FARENET',
            'Base con FARENET: instala FAREGAS sin tocar sus catálogos');
        const antes = huella('referencia');
        await sql(PUERTO, 'referencia', [master]);
        exigir(huella('referencia') === antes, 'Base ya migrada: la reconoce y no la modifica');
        await sql(PUERTO, 'referencia', ['ALTER TABLE fg_cliente DROP COLUMN correo']);
        const rechazo = await sql(PUERTO, 'referencia', [master]).then(() => null, (e) => e);
        exigir(/no coincide/.test(rechazo?.message) && /fg_cliente es distinto/.test(rechazo?.detail) && !await verificar('referencia', false),
            'Base distinta: se detiene, la nombra y no la cambia');
        await sql(PUERTO, 'parcial', ['CREATE TABLE moneda (key varchar PRIMARY KEY)']);
        const parcial = await sql(PUERTO, 'parcial', [master]).then(() => null, (e) => e);
        exigir(/FARENET está incompleto/.test(parcial?.message)
            && (await sql(PUERTO, 'parcial', ["SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public'"])).rows[0].n === 1,
        'FARENET incompleto: se detiene sin dejar nada a medias');
        const filas = (await sql(PUERTO, 'vacia', [diag])).find((r) => r.rows?.length).rows;
        exigir(filas.length > 20 && !filas.some((f) => f.resultado === 'REVISAR'), `Diagnóstico de solo lectura: ${filas.length} controles, sin alertas`);
        await ref.end();
    } finally { lab.cerrar(); }
})().catch((error) => { console.error(error.message, error.detail || '', error.where || ''); process.exitCode = 1; });

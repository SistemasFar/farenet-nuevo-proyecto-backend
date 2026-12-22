'use strict';
// Consulta que describe cada objeto de FAREGAS con una huella. La comparten el maestro, la verificación y el diccionario.
// Se ignoran el orden de las columnas y los fines de línea de las funciones, que cambian según cómo se instaló cada base.
// PostgreSQL escribe de dos formas la misma lista de textos según se haya creado o restaurado: igual() las unifica.
const igual = (texto) => `regexp_replace(replace(regexp_replace(${texto}, '\\((''[^'']*''::character varying)\\)::text', '\\1', 'g'),
               '::character varying', ''), '\\((ARRAY\\[[^]]*\\])\\)::text\\[\\]', '\\1', 'g')`;

const INVENTARIO = `
    SELECT 'COLUMNA' AS tipo, c.relname::text AS tabla, a.attname::text AS nombre,
           md5(concat_ws('|', format_type(a.atttypid, a.atttypmod), a.attnotnull, a.attidentity, a.attgenerated,
               ${igual('pg_get_expr(d.adbin, d.adrelid)')})) AS huella
      FROM pg_class c
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
      LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND left(c.relname, 3) = 'fg_'
    UNION ALL
    SELECT 'RESTRICCION', c.relname::text, k.conname::text, md5(concat_ws('|', ${igual('pg_get_constraintdef(k.oid)')}, k.convalidated))
      FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
     WHERE c.relnamespace = 'public'::regnamespace AND left(c.relname, 3) = 'fg_' AND k.contype <> 'n'
    UNION ALL
    SELECT 'INDICE', c.relname::text, i.relname::text, md5(concat_ws('|', ${igual('pg_get_indexdef(x.indexrelid)')}, x.indisvalid))
      FROM pg_index x JOIN pg_class i ON i.oid = x.indexrelid JOIN pg_class c ON c.oid = x.indrelid
     WHERE c.relnamespace = 'public'::regnamespace AND left(c.relname, 3) = 'fg_'
    UNION ALL
    SELECT 'TRIGGER', c.relname::text, t.tgname::text, md5(concat_ws('|', ${igual('pg_get_triggerdef(t.oid)')}, t.tgenabled))
      FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
     WHERE c.relnamespace = 'public'::regnamespace AND left(c.relname, 3) = 'fg_' AND NOT t.tgisinternal
    UNION ALL
    SELECT 'VISTA', '', c.relname::text, md5(${igual('pg_get_viewdef(c.oid)')})
      FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('v', 'm') AND left(c.relname, 3) = 'fg_'
    UNION ALL
    SELECT 'SECUENCIA', '', c.relname::text, md5(concat_ws('|', format_type(s.seqtypid, NULL), s.seqincrement, s.seqcycle))
      FROM pg_sequence s JOIN pg_class c ON c.oid = s.seqrelid
     WHERE c.relnamespace = 'public'::regnamespace AND left(c.relname, 3) = 'fg_'
    UNION ALL
    SELECT 'FUNCION', '', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
           md5(concat_ws('|', replace(p.prosrc, E'\\r', ''), pg_get_function_result(p.oid), p.prosecdef, p.provolatile, p.proconfig))
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 3) = 'fg_'
    UNION ALL
    SELECT 'PRIVILEGIO', c.relname::text, g.privilege_type, md5('si')
      FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) g
     WHERE c.relnamespace = 'public'::regnamespace AND left(c.relname, 3) = 'fg_' AND g.grantee = to_regrole('faregas_app_user')
    UNION ALL
    SELECT 'PRIVILEGIO', c.relname::text, a.attname || ':' || g.privilege_type, md5('si')
      FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid CROSS JOIN LATERAL aclexplode(a.attacl) g
     WHERE c.relnamespace = 'public'::regnamespace AND left(c.relname, 3) = 'fg_' AND g.grantee = to_regrole('faregas_app_user')`;

module.exports = { INVENTARIO };

-- Ejecutar en inspeccion con un rol autorizado que pueda ver todas las filas.
-- Los resultados contienen sólo conteos y metadatos de cifrado.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '5s';
SET LOCAL lock_timeout = '2s';

SELECT current_database() AS base,
       current_user AS rol,
       current_setting('transaction_read_only') AS solo_lectura,
       pg_catalog.row_security_active('public.fg_credencial_custodia'::regclass) AS rls_custodia_activo,
       pg_catalog.row_security_active('public.fg_usuario_mfa'::regclass) AS rls_mfa_activo;

-- Inspección del catálogo. No selecciona ningún valor de las columnas cifradas.
SELECT COUNT(*) = 3 AND COALESCE(bool_and(attnotnull), FALSE) AS tres_columnas_criptograficas_obligatorias
FROM pg_catalog.pg_attribute
WHERE attrelid = 'public.fg_credencial_custodia'::regclass
  AND NOT attisdropped AND attname IN ('ciphertext', 'iv', 'tag');

SELECT CASE WHEN GROUPING(algoritmo) = 1 THEN 'TOTAL' ELSE 'ALGORITMO_Y_VERSION' END AS alcance,
       algoritmo, version_clave, count(*) AS cantidad
FROM public.fg_credencial_custodia
GROUP BY GROUPING SETS ((), (algoritmo, version_clave))
ORDER BY GROUPING(algoritmo) DESC, algoritmo, version_clave;

-- Se comprueba únicamente la presencia del dato TOTP, tanto activo como
-- pendiente de enrolamiento. Nunca se devuelve el secreto ni su representación.
SELECT count(*) FILTER (WHERE activo) AS mfa_activos,
       count(*) FILTER (WHERE secreto_cifrado IS NOT NULL) AS mfa_con_material_cifrado,
       count(*) FILTER (WHERE NOT activo AND secreto_cifrado IS NOT NULL) AS mfa_inactivos_o_pendientes_con_material
FROM public.fg_usuario_mfa;

ROLLBACK;

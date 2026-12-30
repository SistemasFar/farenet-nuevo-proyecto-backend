-- FAREGAS_DATABASE_MASTER.sql
-- Construye desde cero la base de datos de FAREGAS: 113 tablas propias, con sus relaciones, funciones, permisos y catálogos.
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
-- Dependencias de FARENET (sección 2): 13 tablas obligatorias y 11 de consulta de vehículos.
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

-- ====================================================================================================
-- 1. COMPROBACIONES PREVIAS
-- ====================================================================================================

CREATE TEMP TABLE fg_maestro_esperado (objeto text PRIMARY KEY, piezas int, huella text) ON COMMIT DROP;
INSERT INTO pg_temp.fg_maestro_esperado VALUES
    ('fg_almacen_central_movimiento', 48, '7e3d7a5c5c8722cc81364d4fe8bdfe10'),
    ('fg_almacen_central_saldo', 7, '458e1a186f2f84cf2c78d690bd99fc7e'),
    ('fg_almacen_central_tramo', 9, '553b4609127547937f053ba56ce4e5d1'),
    ('fg_auditoria_acceso', 39, '15838e1ca33f8b52aed842ad0694188f'),
    ('fg_auditoria_config', 11, '8e81ea98c93ffb5560cf8ddd5b1abe4d'),
    ('fg_bloquear_mutacion_movimiento_inventario_cantidad()', 1, '50c6565ee6e8e2ebd1bdd0bee1416b69'),
    ('fg_bloquear_mutacion_solicitud_evento()', 1, 'd0b507a6fce5855efec8399d99bee501'),
    ('fg_categoria_servicio', 12, '6de63cdfdb8550f8801bd7aa564e5a48'),
    ('fg_central_aplicar()', 1, '7850bb40f9a913c4c3a820abf5ade510'),
    ('fg_central_contraparte()', 1, '90c678f3d3b57e53153a1b87ed01c7e8'),
    ('fg_central_guardia_rectificacion()', 1, '86497d474f33248d3e8ea6ebf7054c86'),
    ('fg_central_guardia_sede()', 1, 'd4aa27c880b976fe5ecbb50426fc9bbb'),
    ('fg_cert_numero_no_reutilizable()', 1, 'e2ac9bc9aeb24fc4f7a7a9d7ce996b0b'),
    ('fg_cert_reemplazo_guardia()', 1, 'aa1be037a9cfbdaf9eba82a39cb8ba55'),
    ('fg_certificado', 59, '4d9ef51a64971f56db16e4ffce2bb5f8'),
    ('fg_certificado_chip', 9, '3fe67c5a59a316ddff98712bae579338'),
    ('fg_certificado_conformidad', 13, 'd62bfb49032db8546eea46854450ade7'),
    ('fg_certificado_duplicado', 42, '28c32df6b0b85ae70cb8eb81cbc1c3e8'),
    ('fg_certificado_esquela', 37, 'c9ab85fd26be89777d9a6945c6433568'),
    ('fg_certificado_esquela_documento', 19, '91015f662803b2670638448d376d7514'),
    ('fg_certificado_formato', 15, '05a6e86ad876359ce0ad0dc6f0efe66a'),
    ('fg_certificado_formato_version', 16, 'f22acf67c0886c852cda56325de58d93'),
    ('fg_certificado_glp', 16, '47e0dbdb01df3b57d454ad844f67da7f'),
    ('fg_certificado_glp_componente', 16, '8f40390bc354969e6e29e20c29546d23'),
    ('fg_certificado_glp_verificacion', 14, '3a5c81356a63ff9cf5532671d137b780'),
    ('fg_certificado_gnv', 18, 'caa414340e1bdd0106c00763d59bee01'),
    ('fg_certificado_gnv_componente', 16, '48c73aae57c2a58ff1c7976494955d46'),
    ('fg_certificado_gnv_verificacion', 14, 'a20f559280972df7f8155c9e9acd4557'),
    ('fg_certificado_numero', 1, '66e710aa76fa11505ccf86824f2e6c26'),
    ('fg_certificado_reemplazo', 42, '19af2a3be47d09486ece269edfa29c1c'),
    ('fg_certificado_titular', 15, '223b73cfaa44ef0a3120f2788803e99b'),
    ('fg_certificado_vehiculo', 32, '15156ee884e8f6aa07a2ea93e0e56f19'),
    ('fg_certificado_version', 30, '888100243d53de8f65c8b902bebfdbfb'),
    ('fg_chip', 24, '5be441ac1e43374572a603f48dcc17af'),
    ('fg_chip_almacen_central', 32, '359f170df1f559f650a6494ae9b883ab'),
    ('fg_chip_almacen_central_saldo', 6, '32895400ca0c361386ee868125ceec11'),
    ('fg_chip_central_aplicar()', 1, 'c66b1074d7898d99293dcd28b5e16eb9'),
    ('fg_chip_central_contraparte()', 1, '90aa19635827c17abd0884c470857dc2'),
    ('fg_chip_codigo_reserva', 17, 'e7b38ed255b35d2e7c8d026996ee3e38'),
    ('fg_chip_inventario_pendiente', 28, 'bf0ae931327703a8f582bbadb01375ce'),
    ('fg_chip_movimiento', 21, '7797fa76f4d634428acae755b02fa011'),
    ('fg_chip_pendiente_guardia()', 1, '9a3ea9a0e70523567e8736d63f198f3b'),
    ('fg_cliente', 14, '62f61304436bde0e4c9cf129e880ea3d'),
    ('fg_corr_aplicar_movimiento()', 1, '532b54a92b5c6b20c388d22896955718'),
    ('fg_corr_ciclo_fijar()', 1, 'a37a64a698a8bfdf2238a2b0ace48189'),
    ('fg_corr_ciclo_guardia()', 1, '3d9bbdd733f746c26fbaff14f8db2273'),
    ('fg_corr_ciclo_vigente(codigo text)', 1, '38ebc6128959383dd65a9c8f26c3172c'),
    ('fg_corr_guardia()', 1, '5a343c42412e8f8b9838b507b8e97df6'),
    ('fg_corr_guardia_origen()', 1, 'a0c811c0c66b878fcd55e4b6c17244f9'),
    ('fg_corr_material_guardia()', 1, '6a1e0a448d787e181e9a9a07b3d99dcb'),
    ('fg_corr_mixtos_en_conflicto(codigo text, desde bigint, hasta bigint)', 1, '9f3f6a63cbdddfdc2986e2d29d0695ac'),
    ('fg_corr_movimiento_inmutable()', 1, '5e2b2da0e85539d32565237ca3720a65'),
    ('fg_corr_rect_documento_guardia()', 1, 'a9bf091fcbc9b7de1bed07239e7dd863'),
    ('fg_corr_rect_guardia()', 1, '82e324f87b09b07a215226156000c30d'),
    ('fg_corr_serie(c text)', 1, 'f9a58f81f1243d3724875f2798a1b6a9'),
    ('fg_correlativo_alerta', 24, '87a32bfc223338ade73da09d2358c76d'),
    ('fg_correlativo_certificado', 27, '30ff017989931ca0f80765866b15058a'),
    ('fg_correlativo_certificado_sede', 56, 'af48a812d4e05c2c89c46d8f6deff0e9'),
    ('fg_correlativo_ciclo', 16, '92312a702cc2d90731a9d88f172feb2a'),
    ('fg_correlativo_material_pendiente', 30, '6b3163a03f2d26338f86b5a55596fca4'),
    ('fg_correlativo_movimiento', 51, '129f12cec9bdddd492b8de2f17bb5ff9'),
    ('fg_correlativo_numero_inutilizado', 15, '4dbb09991fd5ecd02805a50d720a8fe3'),
    ('fg_correlativo_rectificacion', 37, '29ff6051707f83e7bc484dd3f0fd8473'),
    ('fg_correlativo_rectificacion_documento', 32, '39be57fb6c2b72f2c771dc61ac72157b'),
    ('fg_correlativo_rectificacion_evento', 14, 'ea3a4364374c8b70a0f024226aee3688'),
    ('fg_correlativo_rectificacion_tramo', 21, '34031422858bf0787bf2ac54c0cfe313'),
    ('fg_correlativo_reinicio', 16, '25118b5f31b9c6c9cce456bd9f81180a'),
    ('fg_correlativo_reserva', 24, '34933f1660c13d8f7bf23c3c63f888d5'),
    ('fg_correlativo_saldo', 12, '6546078a7926cdbba03c90fff034d41a'),
    ('fg_correlativo_sede_config', 10, 'f68780aa2399460b43db3de57ededf72'),
    ('fg_correlativo_tipo_config', 14, '294a373c9f5c00a435b079f0690b3b11'),
    ('fg_credencial_custodia', 17, '9b23bcd7fde349d1acc6fb2b9fb5bdf0'),
    ('fg_credito', 59, '912f20f85e745c869244a3c52426f33c'),
    ('fg_cuenta_bancaria', 21, '6826274a90638262910b316cfda4eee3'),
    ('fg_cuenta_bancaria_rotacion', 14, 'b134b579af63232609bc46c6a30c932f'),
    ('fg_debito', 48, 'd2aa420cc31c7692b9dd45903cb1199f'),
    ('fg_descuento', 31, '700a5bbd6e7f86ab042e85da798c8c0c'),
    ('fg_descuentocliente', 34, '5a00400e9289a9f8e111b982ecc51c54'),
    ('fg_descuentocomprobante', 33, 'dbf8a3c6ae1744b03df7915d1b904b5a'),
    ('fg_descuentodetalle', 29, 'b665568c2c3bc22cb3a53ed364ce4a29'),
    ('fg_documento_anulacion', 39, 'ba3ab6d1ed12b7dc656090c940da4526'),
    ('fg_documento_electronico_operacion', 30, 'eca8715dff0ca7cfb1d48d0ab97a8872'),
    ('fg_ejecutivo', 15, '7e5cd222f67fd75456211406ce961b79'),
    ('fg_empresa', 16, '80f1aa02ec3e0a5dcde76699a1f5a438'),
    ('fg_empresa_facturador', 19, 'af2174d6286978b81a2b31603a1e0ebc'),
    ('fg_facturacion', 98, 'b1a8465028f06ac2f1389e00c0f5f3f0'),
    ('fg_facturacion_contingencia', 41, 'a8e4054fd41afc57f18af4e1fcc4a382'),
    ('fg_facturacion_cuota', 17, 'e8899ad2941a11c9baeb29dd573b2418'),
    ('fg_facturacion_intento', 17, '5357641c17a2b91a14edd3d7bf648200'),
    ('fg_gestionar_cuenta_bancaria(p_cuenta_esperada text, p_cuenta_nueva text, p_motivo text)', 1, 'b18d52b2ef2961f430f4c2677c58f34c'),
    ('fg_hoja', 16, 'bb767e627bd73fb6dcb1a056a1da4d2e'),
    ('fg_hoja_cambiar_venta(operacion bigint, desde text[], hasta text, nombre_movimiento text, cuenta text, detalle text)', 1, '17a95dc2352859a8666dbccefbea598b'),
    ('fg_hoja_ingreso', 28, '4699bfc58252fb1b698c0ce279cb0345'),
    ('fg_hoja_movimiento', 32, 'b22a1da2daa8ba8e52626ea50e0f7170'),
    ('fg_hoja_movimiento_aplicar()', 1, 'b1fc3047dee4d7a3d96d04cec811a7ce'),
    ('fg_hoja_punto_venta', 16, '4ff43196d2b5d6ada671795650ea8ef4'),
    ('fg_hoja_sede_habilitada()', 1, '600d38fee3636bd985504c91ae7a1447'),
    ('fg_hoja_seguir_comprobante()', 1, 'ae34b8672c11a92a45347a76541626c3'),
    ('fg_hoja_taller', 14, '268a03a3faeb54ff6fb48c71ebff2818'),
    ('fg_hoja_tipo', 13, '67d32b9a53753d1849b6aab4ceac6195'),
    ('fg_hoja_venta', 32, 'c451d9d5a768f40c7c18dbaa873059a3'),
    ('fg_hoja_venta_linea', 12, '85592e525bd348c5f8054763039ed469'),
    ('fg_inventario_cantidad_movimiento', 26, '228358757899ed1589b8820acf0a470c'),
    ('fg_nota_credito_trabajo', 39, '9ca4acfb62eaa474b43a48f511eb7ee5'),
    ('fg_notificacion', 18, 'ef3b4c6445a90407427621cafabeddca'),
    ('fg_notificacion_destinatario', 12, '60d1a129ed75532d66914ffdcd2a6cd6'),
    ('fg_operacion_comercial', 28, 'b7d93a69296f279cabdcc54cbe64d49d'),
    ('fg_operacion_detalle', 37, 'b1295d37de3c4e2eb485aa7088832d8a'),
    ('fg_operacion_detalle_chip', 8, '270594a6977f6de09c3147bf8f03a3d2'),
    ('fg_orden_pago', 33, 'ac107e28537f8a71137df861ff1a6d8d'),
    ('fg_pago', 39, '733b05f05863a54154b21988b4d88a76'),
    ('fg_pago_caja', 1, 'f9888384b39d4b8704a098dc1556f4fb'),
    ('fg_pago_caja_corte', 5, 'd1f60af775c2b57740a9c21c426ca9c9'),
    ('fg_pago_confirmacion', 17, 'a3a817cc6cc5f232c18c436dcfcbc0d7'),
    ('fg_pago_confirmacion_solicitud', 9, '9b201b6c4ec94bf6cc23b75f740227be'),
    ('fg_pago_devolucion', 27, 'd45316098ef36630267591ead1903799'),
    ('fg_pago_devolucion_detalle', 9, '31c03cc003a2c4876894545f3c607b0b'),
    ('fg_pago_historico_pendiente', 1, 'fb8eaa7dc593bf5ad377f30207796dbd'),
    ('fg_pago_preparacion', 8, 'e73e22d62ca6f14ecf6cb174e1d0b92d'),
    ('fg_perfil', 5, 'a7f1b89a9fb2614f1e1265acc4bd08df'),
    ('fg_perfil_permiso', 9, 'd03329b0c2574426d6dcdf3f8afda48f'),
    ('fg_perfil_planta', 6, '9ffc6a5540a73d391c0dfef7ccacdc77'),
    ('fg_permiso', 7, '8fcfb46596e8bef2a9953b030a3cba43'),
    ('fg_planta', 11, '073f33d10d2360b36fbbd10fcb7a6910'),
    ('fg_preservar_cuenta_bancaria()', 1, '7d3c021fc24e20fc7e39be78964a5cdf'),
    ('fg_preservar_rotacion_cuenta()', 1, 'bb7cb1e5ca759a357243b9e0bfa766a9'),
    ('fg_producto_facturacion', 50, '200053ce114144c926fdacae5e5737c3'),
    ('fg_producto_inventariable', 17, 'a126ded67119ce74ee8e9cd1f9a51715'),
    ('fg_producto_inventariable_sede', 19, 'da62450be183322f6262e5c560a4fa7d'),
    ('fg_producto_sede', 17, 'e35d620908735b29b44bb9b3e190b3cb'),
    ('fg_serie_comprobante', 44, '588b23c21a967edc27c2833ad2c3a373'),
    ('fg_servicio', 25, 'a31e7bdc6248d60b1410582c78ce6ce8'),
    ('fg_solicitud_operacion', 54, '9868cec10e32eeaf1ad1ce7a7b22e5e7'),
    ('fg_solicitud_operacion_evento', 17, '1bfd299323813a80e27b7a437668a46a'),
    ('fg_taller_autorizado', 15, '19dace4594f77b46a49262d2179c6838'),
    ('fg_tarifa', 23, '698b96876bacba342deb332d73c6a192'),
    ('fg_tipo_certificado', 16, 'e96b603df0c053b3be28b360b2c827d3'),
    ('fg_usuario', 12, '35058e9fbef227a216f3099dd1004da6'),
    ('fg_usuario_credencial', 15, '3e5cb4681478c7322426918442c0295d'),
    ('fg_usuario_mfa', 13, '8d60b02231a6c374063ffe5be5283a4f'),
    ('fg_usuario_perfil', 22, '2658966aaeba24f8ca868fbb51acc6dd'),
    ('fg_usuario_planta', 6, '3e48ecb4a3e3cb379f5dc662b0e05d93'),
    ('fg_usuario_sesion', 22, '10c73fff2a0c50f07a3771ef672d3864'),
    ('fg_validar_cuenta_pago()', 1, '7e9cdbb3c9f33259fb5fb1bec210e631'),
    ('fg_vehiculo', 48, '1d963c0d9f78882dd08c420f9bf48fb5'),
    ('fg_venta', 15, 'e08ba14f02421481dc40056a0af90ec9'),
    ('fg_venta_detalle', 12, '713c7c7830ca141a74b592a8a0023dfa');

-- Estado real de la base, con la misma forma que la lista anterior.
CREATE TEMP VIEW fg_maestro_actual AS
    SELECT CASE WHEN tipo IN ('VISTA', 'FUNCION') THEN nombre ELSE tabla END AS objeto,
           count(*)::int AS piezas, md5(string_agg(concat_ws('|', tipo, nombre, huella), ',' ORDER BY tipo COLLATE "C", nombre COLLATE "C")) AS huella
      FROM (
    SELECT 'COLUMNA' AS tipo, c.relname::text AS tabla, a.attname::text AS nombre,
           md5(concat_ws('|', format_type(a.atttypid, a.atttypmod), a.attnotnull, a.attidentity, a.attgenerated,
               regexp_replace(replace(regexp_replace(pg_get_expr(d.adbin, d.adrelid), '\((''[^'']*''::character varying)\)::text', '\1', 'g'),
               '::character varying', ''), '\((ARRAY\[[^]]*\])\)::text\[\]', '\1', 'g'))) AS huella
      FROM pg_class c
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
      LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND left(c.relname, 3) = 'fg_'
    UNION ALL
    SELECT 'RESTRICCION', c.relname::text, k.conname::text, md5(concat_ws('|', regexp_replace(replace(regexp_replace(pg_get_constraintdef(k.oid), '\((''[^'']*''::character varying)\)::text', '\1', 'g'),
               '::character varying', ''), '\((ARRAY\[[^]]*\])\)::text\[\]', '\1', 'g'), k.convalidated))
      FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
     WHERE c.relnamespace = 'public'::regnamespace AND left(c.relname, 3) = 'fg_' AND k.contype <> 'n'
    UNION ALL
    SELECT 'INDICE', c.relname::text, i.relname::text, md5(concat_ws('|', regexp_replace(replace(regexp_replace(pg_get_indexdef(x.indexrelid), '\((''[^'']*''::character varying)\)::text', '\1', 'g'),
               '::character varying', ''), '\((ARRAY\[[^]]*\])\)::text\[\]', '\1', 'g'), x.indisvalid))
      FROM pg_index x JOIN pg_class i ON i.oid = x.indexrelid JOIN pg_class c ON c.oid = x.indrelid
     WHERE c.relnamespace = 'public'::regnamespace AND left(c.relname, 3) = 'fg_'
    UNION ALL
    SELECT 'TRIGGER', c.relname::text, t.tgname::text, md5(concat_ws('|', regexp_replace(replace(regexp_replace(pg_get_triggerdef(t.oid), '\((''[^'']*''::character varying)\)::text', '\1', 'g'),
               '::character varying', ''), '\((ARRAY\[[^]]*\])\)::text\[\]', '\1', 'g'), t.tgenabled))
      FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
     WHERE c.relnamespace = 'public'::regnamespace AND left(c.relname, 3) = 'fg_' AND NOT t.tgisinternal
    UNION ALL
    SELECT 'VISTA', '', c.relname::text, md5(regexp_replace(replace(regexp_replace(pg_get_viewdef(c.oid), '\((''[^'']*''::character varying)\)::text', '\1', 'g'),
               '::character varying', ''), '\((ARRAY\[[^]]*\])\)::text\[\]', '\1', 'g'))
      FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('v', 'm') AND left(c.relname, 3) = 'fg_'
    UNION ALL
    SELECT 'SECUENCIA', '', c.relname::text, md5(concat_ws('|', format_type(s.seqtypid, NULL), s.seqincrement, s.seqcycle))
      FROM pg_sequence s JOIN pg_class c ON c.oid = s.seqrelid
     WHERE c.relnamespace = 'public'::regnamespace AND left(c.relname, 3) = 'fg_'
    UNION ALL
    SELECT 'FUNCION', '', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
           md5(concat_ws('|', replace(p.prosrc, E'\r', ''), pg_get_function_result(p.oid), p.prosecdef, p.provolatile, p.proconfig))
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 3) = 'fg_'
    UNION ALL
    SELECT 'PRIVILEGIO', c.relname::text, g.privilege_type, md5('si')
      FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) g
     WHERE c.relnamespace = 'public'::regnamespace AND left(c.relname, 3) = 'fg_' AND g.grantee = to_regrole('faregas_app_user')
    UNION ALL
    SELECT 'PRIVILEGIO', c.relname::text, a.attname || ':' || g.privilege_type, md5('si')
      FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid CROSS JOIN LATERAL aclexplode(a.attacl) g
     WHERE c.relnamespace = 'public'::regnamespace AND left(c.relname, 3) = 'fg_' AND g.grantee = to_regrole('faregas_app_user')) i WHERE tipo NOT IN ('SECUENCIA', 'PRIVILEGIO') GROUP BY 1;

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

-- ====================================================================================================
-- 2. EXTENSIÓN Y DEPENDENCIAS DE FARENET
-- ====================================================================================================

-- btree_gist permite impedir que dos rangos de correlativos se superpongan.
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;

END $faregas$;

-- Tablas que FAREGAS lee y FARENET administra. Definición copiada del esquema real, sin columnas añadidas.
DO $faregas$
DECLARE
    obligatorias text[] := ARRAY['moneda', 'formapago', 'entidadfinanciera', 'cuentacorriente', 'tarjeta', 'tipocontado', 'tipodocumentoidentidad', 'pais', 'departamento', 'provincia', 'distrito', 'persona', 'seriedocumentobase'];
    consulta text[] := ARRAY['categoria', 'vehiculoclase', 'marca', 'modelo', 'combustible', 'color', 'carroceria', 'tipopoliza', 'aseguradora', 'tarjetapropiedad', 'vehiculo'];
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

CREATE TABLE public.moneda (
    key character varying(20) NOT NULL,
    codigosunat character varying(3) NOT NULL,
    nombre character varying(75),
    simbolo character varying(5),
    txtcontabilidad character varying(1),
    valorcambio double precision NOT NULL,
    CONSTRAINT moneda_pkey PRIMARY KEY (key)
);

CREATE TABLE public.formapago (
    key character varying(20) NOT NULL,
    codigoofisis character varying(255),
    nombre character varying(200),
    CONSTRAINT formapago_pkey PRIMARY KEY (key)
);

CREATE TABLE public.entidadfinanciera (
    key character varying(20) NOT NULL,
    ctabcoofisis character varying(255),
    nombre character varying(75),
    CONSTRAINT entidadfinanciera_pkey PRIMARY KEY (key)
);

CREATE TABLE public.cuentacorriente (
    key character varying(20) NOT NULL,
    nroctacorriente character varying(50),
    entidadfinanciera_key character varying(20),
    moneda_key character varying(20),
    ctacontableofisis character varying(255),
    ctacteofisis character varying(255),
    codcptoofisis character varying(255),
    enable boolean,
    empresa_key character varying(10),
    cod_cptoofisis character varying(255),
    cta_contableofisis character varying(255),
    cta_cteofisis character varying(255),
    CONSTRAINT cuentacorriente_pkey PRIMARY KEY (key)
);

CREATE TABLE public.tarjeta (
    key character varying(20) NOT NULL,
    nombre character varying(150) NOT NULL,
    CONSTRAINT tarjeta_pkey PRIMARY KEY (key)
);

CREATE TABLE public.tipocontado (
    key character varying(20) NOT NULL,
    nombre character varying(200),
    CONSTRAINT tipocontado_pkey PRIMARY KEY (key)
);

CREATE TABLE public.tipodocumentoidentidad (
    key character varying(20) NOT NULL,
    nombre character varying(75) NOT NULL,
    codigosunat character varying(1),
    CONSTRAINT tipodocumentoidentidad_pkey PRIMARY KEY (key)
);

CREATE TABLE public.pais (
    key character varying(20) NOT NULL,
    nombre character varying(75),
    CONSTRAINT pais_pkey PRIMARY KEY (key)
);

CREATE TABLE public.departamento (
    key character varying(20) NOT NULL,
    nombre character varying(75),
    pais_key character varying(20),
    CONSTRAINT departamento_pkey PRIMARY KEY (key)
);

CREATE TABLE public.provincia (
    key character varying(20) NOT NULL,
    nombre character varying(200),
    departamento_key character varying(20),
    CONSTRAINT provincia_pkey PRIMARY KEY (key)
);

CREATE TABLE public.distrito (
    key character varying(20) NOT NULL,
    nombre character varying(75),
    provincia_key character varying(20),
    CONSTRAINT distrito_pkey PRIMARY KEY (key)
);

CREATE TABLE public.persona (
    nrodocumentoidentidad character varying(20) NOT NULL,
    estado boolean,
    fechcreacion timestamp without time zone,
    fechmodi timestamp without time zone,
    apellidos character varying(200),
    direccion character varying(500),
    email character varying(150),
    nombrerazonsocial character varying(500),
    nombres character varying(200),
    telefono character varying(100),
    usuariocreacion_username character varying(255),
    usuariomodi_id character varying(255),
    departamento_key character varying(20),
    distrito_key character varying(20),
    pais_key character varying(20),
    provincia_key character varying(20),
    tipodocumentoidentidad_key character varying(20),
    persona_contacto character varying(250),
    CONSTRAINT persona_pkey PRIMARY KEY (nrodocumentoidentidad)
);

CREATE TABLE public.seriedocumentobase (
    id bigint NOT NULL,
    estado boolean,
    fechcreacion timestamp without time zone,
    fechmodi timestamp without time zone,
    autorizacionsunat character varying(255),
    codigoproveedor character varying(255),
    nroactualinforme bigint,
    nroactualinspeccion bigint,
    nroidinspeccion bigint,
    usuariocreacion_username character varying(255),
    usuariomodi_id character varying(255),
    planta_key character varying(20),
    nroactualboleta bigint NOT NULL,
    nroactualfactura bigint NOT NULL,
    serieboleta character varying(150) NOT NULL,
    seriefactura character varying(150) NOT NULL,
    nroactualnotacreditoboleta bigint NOT NULL,
    nroactualnotacreditofactura bigint NOT NULL,
    serienotacreditoboleta character varying(150) NOT NULL,
    serienotacreditofactura character varying(255) NOT NULL,
    nroactualboletamanual bigint,
    nroactualfacturamanual bigint,
    nroactualincorporacion bigint,
    CONSTRAINT seriedocumentobase_pkey PRIMARY KEY (id)
);

CREATE TABLE public.categoria (
    key character varying(20) NOT NULL,
    nombre character varying(150) NOT NULL,
    keymtc integer,
    CONSTRAINT categoria_pkey PRIMARY KEY (key)
);

CREATE TABLE public.vehiculoclase (
    key character varying(20) NOT NULL,
    nombre character varying(150) NOT NULL,
    CONSTRAINT vehiculoclase_pkey PRIMARY KEY (key)
);

CREATE TABLE public.marca (
    key character varying(20) NOT NULL,
    nombre character varying(150),
    CONSTRAINT marca_pkey PRIMARY KEY (key)
);

CREATE TABLE public.modelo (
    key character varying(20) NOT NULL,
    nombre character varying(150),
    CONSTRAINT modelo_pkey PRIMARY KEY (key)
);

CREATE TABLE public.combustible (
    key character varying(20) NOT NULL,
    nombre character varying(150) NOT NULL,
    CONSTRAINT combustible_pkey PRIMARY KEY (key)
);

CREATE TABLE public.color (
    key character varying(20) NOT NULL,
    nombre character varying(75) NOT NULL,
    CONSTRAINT color_pkey PRIMARY KEY (key)
);

CREATE TABLE public.carroceria (
    key character varying(20) NOT NULL,
    nombre character varying(150) NOT NULL,
    CONSTRAINT carroceria_pkey PRIMARY KEY (key)
);

CREATE TABLE public.tipopoliza (
    key character varying(20) NOT NULL,
    nombre character varying(75),
    CONSTRAINT tipopoliza_pkey PRIMARY KEY (key)
);

CREATE TABLE public.aseguradora (
    key character varying(20) NOT NULL,
    nombre character varying(75),
    keymtc integer,
    tipopoliza_key character varying(20),
    tipo_poliza_key character varying(20),
    CONSTRAINT aseguradora_pkey PRIMARY KEY (key)
);

CREATE TABLE public.tarjetapropiedad (
    id bigint NOT NULL,
    estado boolean,
    fechcreacion timestamp without time zone,
    fechmodi timestamp without time zone,
    nroplaca character varying(20),
    usuariocreacion_username character varying(255),
    usuariomodi_id character varying(255),
    propietario_nrodocumentoidentidad character varying(20),
    CONSTRAINT tarjetapropiedad_pkey PRIMARY KEY (id)
);

CREATE TABLE public.vehiculo (
    nromotor character varying(255) NOT NULL,
    estado boolean,
    fechcreacion timestamp without time zone,
    fechmodi timestamp without time zone,
    alto double precision NOT NULL,
    ancho double precision NOT NULL,
    aniofabricacion integer,
    cargautil double precision NOT NULL,
    categoriaextra character varying(255),
    distanciaeje1 real NOT NULL,
    distanciaeje2 real NOT NULL,
    distanciaeje3 real NOT NULL,
    distanciaeje4 real NOT NULL,
    fechfintarjetapropiedad timestamp without time zone,
    fechiniciotarjetapropiedad timestamp without time zone,
    kilometraje double precision NOT NULL,
    longitud double precision NOT NULL,
    nroasientos integer,
    nrocilindros integer,
    nroejes integer,
    nropasajeros integer,
    nropisos integer,
    nroplacaantigua character varying(255),
    nropuertas integer,
    nroruedas integer,
    nrosalidaemergencia integer,
    nroserie character varying(255),
    nrosoat character varying(255),
    pesobruto double precision NOT NULL,
    pesoseco double precision NOT NULL,
    usuariocreacion_username character varying(255),
    usuariomodi_id character varying(255),
    aseguradora_key character varying(20),
    carroceria_key character varying(20),
    categoria_key character varying(20),
    color_key character varying(20),
    combustible_key character varying(20),
    marca_key character varying(20),
    marcacarroceria character varying(20),
    modelo_key character varying(20),
    vehiculoclase_key character varying(20),
    tipopoliza_key character varying(20),
    tarjetapropiedad_id bigint,
    codigocertificado character varying(255),
    empcertificadoragas character varying(255),
    fechemision timestamp without time zone,
    sindctos boolean,
    empcertificadoragas_key integer,
    certificadora_gas_key integer,
    CONSTRAINT vehiculo_pkey PRIMARY KEY (nromotor)
);

ALTER TABLE public.cuentacorriente ADD CONSTRAINT fk_9taqg6l0vahili1h3s1arehs7 FOREIGN KEY (entidadfinanciera_key) REFERENCES public.entidadfinanciera(key);

ALTER TABLE public.cuentacorriente ADD CONSTRAINT fk_b8xp61pxiq96atugrnavo8o6 FOREIGN KEY (moneda_key) REFERENCES public.moneda(key);
END $faregas$;

-- ====================================================================================================
-- 3. FUNCIONES
-- ====================================================================================================

DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

CREATE FUNCTION public.fg_bloquear_mutacion_movimiento_inventario_cantidad() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION 'Los movimientos de inventario por cantidad son inmutables';
END;
$$;

CREATE FUNCTION public.fg_bloquear_mutacion_solicitud_evento() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION 'El historial de solicitudes administrativas es inmutable.' USING ERRCODE = '55000';
END;
$$;

CREATE FUNCTION public.fg_central_aplicar() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
    cubiertos bigint;
    primero bigint;
    ultimo bigint;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.fg_tipo_certificado t WHERE t.clave = NEW.tipo_certificado_clave AND t.codigo = NEW.serie) THEN
        RAISE EXCEPTION 'TIPO_INVALIDO';
    END IF;
    NEW.ciclo := public.fg_corr_ciclo_vigente(NEW.serie);
    INSERT INTO public.fg_almacen_central_saldo (serie, recurso) VALUES (NEW.serie, NEW.recurso) ON CONFLICT DO NOTHING;
    SELECT saldo INTO NEW.saldo_anterior FROM public.fg_almacen_central_saldo
        WHERE serie = NEW.serie AND recurso = NEW.recurso FOR UPDATE;
    IF NEW.anula_solicitud IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM public.fg_almacen_central_movimiento r
            WHERE r.solicitud = NEW.anula_solicitud AND r.recurso = NEW.recurso AND r.serie = NEW.serie
              AND r.tipo = CASE NEW.tipo WHEN 'ANULACION' THEN 'RECEPCION' ELSE 'DISTRIBUCION' END
              AND r.entrada = NEW.salida AND r.salida = NEW.entrada AND r.numero_desde IS NOT DISTINCT FROM NEW.numero_desde) THEN
            RAISE EXCEPTION '%', CASE NEW.tipo WHEN 'ANULACION' THEN 'CENTRAL_RECEPCION_NO_ENCONTRADA' ELSE 'CENTRAL_DISTRIBUCION_NO_ENCONTRADA' END;
        END IF;
        IF EXISTS (SELECT 1 FROM public.fg_almacen_central_movimiento r WHERE r.solicitud = NEW.anula_solicitud AND r.recurso = NEW.recurso AND r.ciclo <> NEW.ciclo) THEN
            RAISE EXCEPTION 'CICLO_CERRADO';
        END IF;
    END IF;
    IF NEW.recurso = 'CORRELATIVO' AND NEW.entrada > 0 THEN
        IF EXISTS (SELECT 1 FROM public.fg_correlativo_certificado_sede r
            WHERE r.codigo_dg = NEW.serie AND r.ciclo = NEW.ciclo AND r.estado <> 'ANULADO'
              AND r.rango_inicio <= NEW.numero_hasta AND r.rango_fin >= NEW.numero_desde)
           OR EXISTS (SELECT 1 FROM public.fg_corr_mixtos_en_conflicto(NEW.serie, NEW.numero_desde, NEW.numero_hasta)) THEN
            RAISE EXCEPTION 'RANGO_SE_SOLAPA';
        END IF;
        INSERT INTO public.fg_almacen_central_tramo (serie, numero_desde, numero_hasta)
            VALUES (NEW.serie, NEW.numero_desde, NEW.numero_hasta);
    ELSIF NEW.recurso = 'CORRELATIVO' THEN
        SELECT COALESCE(sum(least(t.numero_hasta, NEW.numero_hasta) - greatest(t.numero_desde, NEW.numero_desde) + 1), 0),
               min(t.numero_desde), max(t.numero_hasta) INTO cubiertos, primero, ultimo
            FROM public.fg_almacen_central_tramo t
            WHERE t.serie = NEW.serie AND t.numero_desde <= NEW.numero_hasta AND t.numero_hasta >= NEW.numero_desde;
        IF cubiertos <> NEW.salida THEN RAISE EXCEPTION 'CENTRAL_RANGO_NO_DISPONIBLE'; END IF;
        DELETE FROM public.fg_almacen_central_tramo t
            WHERE t.serie = NEW.serie AND t.numero_desde <= NEW.numero_hasta AND t.numero_hasta >= NEW.numero_desde;
        IF primero < NEW.numero_desde THEN
            INSERT INTO public.fg_almacen_central_tramo (serie, numero_desde, numero_hasta) VALUES (NEW.serie, primero, NEW.numero_desde - 1);
        END IF;
        IF ultimo > NEW.numero_hasta THEN
            INSERT INTO public.fg_almacen_central_tramo (serie, numero_desde, numero_hasta) VALUES (NEW.serie, NEW.numero_hasta + 1, ultimo);
        END IF;
    END IF;
    NEW.saldo_posterior := NEW.saldo_anterior + NEW.entrada - NEW.salida;
    IF NEW.saldo_posterior < 0 THEN RAISE EXCEPTION 'CENTRAL_SALDO_INSUFICIENTE'; END IF;
    UPDATE public.fg_almacen_central_saldo SET saldo = NEW.saldo_posterior WHERE serie = NEW.serie AND recurso = NEW.recurso;
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.fg_central_contraparte() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
    IF NEW.tipo IN ('DISTRIBUCION', 'DEVOLUCION') AND NOT EXISTS (SELECT 1 FROM public.fg_correlativo_movimiento s
        WHERE s.clave = 'CEN|' || COALESCE(NEW.anula_solicitud, NEW.solicitud) || '|' || NEW.recurso AND (NEW.tipo = 'DISTRIBUCION' OR EXISTS (
            SELECT 1 FROM public.fg_correlativo_movimiento c WHERE c.movimiento_origen_id = s.id AND c.tipo = 'COMPENSACION' AND c.salida = NEW.entrada))) THEN
        RAISE EXCEPTION 'MOVIMIENTO_CENTRAL_INCOMPLETO';
    END IF;
    RETURN NULL;
END;
$$;

CREATE FUNCTION public.fg_central_guardia_rectificacion() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
    IF NEW.recurso = 'CORRELATIVO' AND NEW.entrada > 0 AND EXISTS (SELECT 1 FROM public.fg_correlativo_rectificacion r
        WHERE r.serie = NEW.serie AND r.estado = 'EN_PROCESO' AND r.id IS DISTINCT FROM NEW.rectificacion_id
          AND r.nuevo_desde <= NEW.numero_hasta AND r.nuevo_hasta >= NEW.numero_desde) THEN
        RAISE EXCEPTION 'RANGO_RESERVADO_RECTIFICACION';
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.fg_central_guardia_sede() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
    IF NEW.codigo_dg IS NULL THEN RETURN NEW; END IF;
    IF EXISTS (SELECT 1 FROM public.fg_almacen_central_tramo t
        WHERE t.serie = NEW.codigo_dg AND t.numero_desde <= NEW.rango_fin AND t.numero_hasta >= NEW.rango_inicio) THEN
        RAISE EXCEPTION 'RANGO_SE_SOLAPA';
    END IF;
    IF NEW.rango_origen_id IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM public.fg_correlativo_certificado_sede o WHERE o.id = NEW.rango_origen_id AND o.codigo_dg IS NULL
                AND o.estado = 'CERRADO' AND o.planta_key = NEW.planta_key AND NEW.rango_inicio > o.numero_actual AND NEW.rango_fin <= o.rango_fin)
           OR NEW.hojas > 0 OR NEW.stickers > 0
           OR EXISTS (SELECT 1 FROM public.fg_correlativo_certificado_sede h WHERE h.rango_origen_id = NEW.rango_origen_id AND h.estado <> 'ANULADO'
                AND h.rango_inicio <= NEW.rango_fin AND h.rango_fin >= NEW.rango_inicio) THEN
            RAISE EXCEPTION 'RECEPCION_SIN_ORIGEN_CENTRAL';
        END IF;
    ELSIF NOT EXISTS (SELECT 1 FROM public.fg_almacen_central_movimiento c WHERE c.tipo = 'DISTRIBUCION' AND c.recurso = 'CORRELATIVO'
        AND c.serie = NEW.codigo_dg AND c.ciclo = public.fg_corr_ciclo_vigente(NEW.codigo_dg) AND c.planta_destino = NEW.planta_key
        AND c.numero_desde = NEW.rango_inicio AND c.numero_hasta = NEW.rango_fin
        AND NOT EXISTS (SELECT 1 FROM public.fg_almacen_central_movimiento d WHERE d.anula_solicitud = c.solicitud AND d.recurso = c.recurso)) THEN
        RAISE EXCEPTION 'RECEPCION_SIN_ORIGEN_CENTRAL';
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.fg_cert_numero_no_reutilizable() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
    -- Un certificado conserva el ciclo en que recibio su numero; solo cambia si recibe otro numero.
    IF TG_OP = 'INSERT' OR NEW.numero_certificado IS DISTINCT FROM OLD.numero_certificado THEN
        NEW.ciclo_correlativo := public.fg_corr_ciclo_vigente(split_part(NEW.numero_certificado, '-', 2));
    ELSE
        NEW.ciclo_correlativo := OLD.ciclo_correlativo;
    END IF;
    IF EXISTS (SELECT 1 FROM public.fg_certificado_reemplazo r WHERE r.numero_anterior = NEW.numero_certificado AND r.ciclo_anterior = NEW.ciclo_correlativo) THEN
        RAISE EXCEPTION 'NUMERO_CERTIFICADO_YA_REEMPLAZADO';
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.fg_cert_reemplazo_guardia() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
    IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'REEMPLAZO_INMUTABLE'; END IF;
    SELECT c.ciclo_correlativo INTO NEW.ciclo_anterior FROM public.fg_certificado c WHERE c.id = NEW.certificado_id AND c.estado = 'EMITIDO'
        AND c.numero_certificado = NEW.numero_anterior;
    IF NOT FOUND THEN RAISE EXCEPTION 'REEMPLAZO_NO_CORRESPONDE_AL_VIGENTE'; END IF;
    NEW.ciclo_nuevo := public.fg_corr_ciclo_vigente(split_part(NEW.numero_nuevo, '-', 2));
    IF NEW.orden <> (SELECT COALESCE(MAX(r.orden), 0) + 1 FROM public.fg_certificado_reemplazo r WHERE r.certificado_id = NEW.certificado_id) THEN
        RAISE EXCEPTION 'REEMPLAZO_ORDEN_INVALIDO';
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.fg_chip_central_aplicar() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
    INSERT INTO public.fg_chip_almacen_central_saldo (producto_inventariable_id)
        VALUES (NEW.producto_inventariable_id) ON CONFLICT DO NOTHING;
    SELECT saldo INTO NEW.saldo_anterior FROM public.fg_chip_almacen_central_saldo
        WHERE producto_inventariable_id = NEW.producto_inventariable_id FOR UPDATE;
    IF NEW.anula_solicitud IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.fg_chip_almacen_central r WHERE r.solicitud = NEW.anula_solicitud
        AND r.tipo = CASE NEW.tipo WHEN 'ANULACION' THEN 'RECEPCION' ELSE 'DISTRIBUCION' END
        AND r.cantidad = NEW.cantidad AND r.producto_inventariable_id = NEW.producto_inventariable_id) THEN
        RAISE EXCEPTION '%', CASE NEW.tipo WHEN 'ANULACION' THEN 'CENTRAL_RECEPCION_NO_ENCONTRADA' ELSE 'CENTRAL_DISTRIBUCION_NO_ENCONTRADA' END;
    END IF;
    NEW.saldo_posterior := NEW.saldo_anterior + CASE WHEN NEW.tipo IN ('RECEPCION', 'DEVOLUCION') THEN NEW.cantidad ELSE -NEW.cantidad END;
    IF NEW.saldo_posterior < 0 THEN RAISE EXCEPTION 'CENTRAL_SALDO_INSUFICIENTE'; END IF;
    UPDATE public.fg_chip_almacen_central_saldo SET saldo = NEW.saldo_posterior
        WHERE producto_inventariable_id = NEW.producto_inventariable_id;
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.fg_chip_central_contraparte() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
    IF NEW.tipo IN ('DISTRIBUCION', 'DEVOLUCION') AND NOT EXISTS (SELECT 1 FROM public.fg_chip_inventario_pendiente p WHERE p.solicitud = NEW.solicitud
        AND p.cantidad = NEW.cantidad AND p.tipo = CASE NEW.tipo WHEN 'DISTRIBUCION' THEN 'RECEPCION' ELSE 'DEVOLUCION' END) THEN
        RAISE EXCEPTION 'MOVIMIENTO_CENTRAL_INCOMPLETO';
    END IF;
    RETURN NULL;
END;
$$;

CREATE FUNCTION public.fg_chip_pendiente_guardia() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
    original public.fg_chip_inventario_pendiente;
    saldo bigint;
BEGIN
    -- El mismo bloqueo que usa la aplicacion: dos movimientos simultaneos no leen el mismo saldo.
    PERFORM pg_advisory_xact_lock(742019, 61001);
    IF NEW.tipo = 'RECEPCION' THEN
        IF NOT EXISTS (SELECT 1 FROM public.fg_chip_almacen_central c WHERE c.solicitud = NEW.solicitud AND c.tipo = 'DISTRIBUCION'
            AND c.producto_inventariable_id = NEW.producto_inventariable_id AND c.sede_destino = NEW.sede_origen AND c.cantidad = NEW.cantidad) THEN
            RAISE EXCEPTION 'RECEPCION_SIN_ORIGEN_CENTRAL';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.tipo IN ('DEVOLUCION', 'REVERSION') THEN
        SELECT * INTO original FROM public.fg_chip_inventario_pendiente p WHERE p.solicitud = NEW.revierte_solicitud;
        IF original.tipo IS DISTINCT FROM 'RECEPCION' OR original.sede_origen <> NEW.sede_origen OR original.cantidad <> NEW.cantidad
           OR original.producto_inventariable_id <> NEW.producto_inventariable_id THEN
            RAISE EXCEPTION 'RECEPCION_NO_ENCONTRADA';
        END IF;
        IF NEW.tipo = 'DEVOLUCION' THEN
            IF NOT EXISTS (SELECT 1 FROM public.fg_chip_almacen_central c WHERE c.solicitud = NEW.solicitud AND c.tipo = 'DEVOLUCION'
                AND c.anula_solicitud = NEW.revierte_solicitud) THEN
                RAISE EXCEPTION 'DEVOLUCION_SIN_ENTRADA_CENTRAL';
            END IF;
        ELSE
            -- La reversion solo corrige recepciones sin origen central y exige nombrar la solicitud en la sesion que la autoriza.
            IF EXISTS (SELECT 1 FROM public.fg_chip_almacen_central c WHERE c.solicitud = NEW.revierte_solicitud) THEN
                RAISE EXCEPTION 'REVERSION_DE_RECEPCION_CENTRAL_NO_PERMITIDA';
            END IF;
            IF current_setting('faregas.reversion_autorizada', true) IS DISTINCT FROM NEW.revierte_solicitud::text THEN
                RAISE EXCEPTION 'REVERSION_NO_AUTORIZADA';
            END IF;
        END IF;
    END IF;
    SELECT COALESCE(sum(CASE WHEN p.tipo = 'RECEPCION' OR p.sede_destino = NEW.sede_origen THEN p.cantidad ELSE -p.cantidad END), 0) INTO saldo
        FROM public.fg_chip_inventario_pendiente p WHERE p.producto_inventariable_id = NEW.producto_inventariable_id
            AND (p.sede_origen = NEW.sede_origen OR p.sede_destino = NEW.sede_origen);
    IF saldo < NEW.cantidad THEN RAISE EXCEPTION 'CHIP_PENDIENTE_INSUFICIENTE'; END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.fg_corr_aplicar_movimiento() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
    INSERT INTO public.fg_correlativo_saldo (planta_key, serie, recurso)
        VALUES (NEW.planta_key, NEW.serie, NEW.recurso) ON CONFLICT DO NOTHING;
    SELECT saldo INTO NEW.saldo_anterior FROM public.fg_correlativo_saldo
        WHERE planta_key = NEW.planta_key AND serie = NEW.serie AND recurso = NEW.recurso FOR UPDATE;
    IF EXISTS (SELECT 1 FROM public.fg_correlativo_movimiento WHERE clave = NEW.clave) THEN RETURN NULL; END IF;
    NEW.saldo_posterior := NEW.saldo_anterior + NEW.entrada - NEW.salida;
    IF NEW.saldo_posterior < 0 THEN RAISE EXCEPTION 'SALDO_INSUFICIENTE'; END IF;
    UPDATE public.fg_correlativo_saldo SET saldo = NEW.saldo_posterior
        WHERE planta_key = NEW.planta_key AND serie = NEW.serie AND recurso = NEW.recurso;
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.fg_corr_ciclo_fijar() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
    IF TG_TABLE_NAME = 'fg_correlativo_certificado_sede' THEN
        IF TG_OP = 'UPDATE' THEN
            IF NEW.ciclo <> OLD.ciclo THEN RAISE EXCEPTION 'SERIE_NO_MODIFICABLE'; END IF;
        ELSE
            NEW.ciclo := CASE WHEN NEW.codigo_dg IS NULL THEN 1 ELSE public.fg_corr_ciclo_vigente(NEW.codigo_dg) END;
        END IF;
    ELSIF TG_TABLE_NAME = 'fg_correlativo_numero_inutilizado' THEN
        SELECT r.ciclo INTO NEW.ciclo FROM public.fg_correlativo_certificado_sede r WHERE r.id = NEW.rango_id;
    ELSE
        NEW.ciclo := COALESCE((SELECT r.ciclo FROM public.fg_correlativo_certificado_sede r WHERE r.id = NEW.rango_id),
            (SELECT o.ciclo FROM public.fg_correlativo_movimiento o WHERE o.id = NEW.movimiento_origen_id), public.fg_corr_ciclo_vigente(NEW.serie));
        -- Lo que salio en un ciclo cerrado no vuelve a sumar en el vigente.
        IF NEW.entrada > 0 AND NEW.serie <> 'MIXTO' AND NEW.ciclo <> public.fg_corr_ciclo_vigente(NEW.serie) THEN RAISE EXCEPTION 'CICLO_CERRADO'; END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.fg_corr_ciclo_guardia() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'CICLO_NO_ELIMINABLE'; END IF;
    IF TG_OP = 'INSERT' THEN
        IF NEW.estado <> 'ACTIVO' OR NEW.numero <> (SELECT COALESCE(max(c.numero), 0) + 1 FROM public.fg_correlativo_ciclo c WHERE c.serie = NEW.serie)
           OR (NEW.numero > 1 AND NEW.reinicio_id IS NULL) THEN RAISE EXCEPTION 'CICLO_INVALIDO'; END IF;
        RETURN NEW;
    END IF;
    IF OLD.estado = 'CERRADO' OR NEW.estado <> 'CERRADO' OR (NEW.serie, NEW.numero, NEW.reinicio_id, NEW.abierto_por, NEW.abierto_en)
        IS DISTINCT FROM (OLD.serie, OLD.numero, OLD.reinicio_id, OLD.abierto_por, OLD.abierto_en) THEN RAISE EXCEPTION 'CICLO_INVALIDO'; END IF;
    IF EXISTS (SELECT 1 FROM public.fg_correlativo_certificado_sede r WHERE r.codigo_dg = OLD.serie AND r.estado = 'VIGENTE')
       OR EXISTS (SELECT 1 FROM public.fg_almacen_central_tramo t WHERE t.serie = OLD.serie)
       OR EXISTS (SELECT 1 FROM public.fg_almacen_central_saldo s WHERE s.serie = OLD.serie AND s.saldo <> 0)
       OR EXISTS (SELECT 1 FROM public.fg_correlativo_saldo s WHERE s.serie = OLD.serie AND s.saldo <> 0)
       OR EXISTS (SELECT 1 FROM public.fg_correlativo_reserva v WHERE v.serie = OLD.serie AND v.estado IN ('ACTIVA', 'PENDIENTE'))
       OR EXISTS (SELECT 1 FROM public.fg_correlativo_rectificacion x WHERE x.serie = OLD.serie AND x.estado = 'EN_PROCESO') THEN
        RAISE EXCEPTION 'CICLO_CON_PENDIENTES';
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.fg_corr_ciclo_vigente(codigo text) RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
    SELECT COALESCE((SELECT c.numero FROM public.fg_correlativo_ciclo c WHERE c.serie = codigo AND c.estado = 'ACTIVO'), 1)
$$;

CREATE FUNCTION public.fg_corr_guardia() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'RANGO_NO_ELIMINABLE';
    ELSIF TG_OP = 'INSERT' THEN
        IF NEW.codigo_dg IS NULL THEN RAISE EXCEPTION 'RANGO_MIXTO_NO_PERMITIDO'; END IF;
        IF NOT EXISTS (SELECT 1 FROM public.fg_tipo_certificado t
            WHERE t.clave = NEW.tipo_certificado_clave AND t.codigo = NEW.codigo_dg) THEN
            RAISE EXCEPTION 'TIPO_NO_CORRESPONDE_AL_CODIGO_DG';
        END IF;
        IF NEW.numero_actual <> NEW.rango_inicio - 1 THEN RAISE EXCEPTION 'RANGO_NUEVO_CON_CONSUMO'; END IF;
        RETURN NEW;
    END IF;
    IF NEW.codigo_dg IS DISTINCT FROM OLD.codigo_dg OR NEW.tipo_certificado_clave IS DISTINCT FROM OLD.tipo_certificado_clave
       OR NEW.planta_key IS DISTINCT FROM OLD.planta_key THEN
        RAISE EXCEPTION 'SERIE_NO_MODIFICABLE';
    END IF;
    IF OLD.numero_actual >= OLD.rango_inicio AND NEW.rango_inicio <> OLD.rango_inicio THEN
        RAISE EXCEPTION 'RANGO_INICIO_BLOQUEADO';
    END IF;
    IF OLD.numero_actual >= OLD.rango_inicio AND NEW.numero_actual < OLD.numero_actual THEN
        RAISE EXCEPTION 'CONSUMO_NO_REVERSIBLE';
    END IF;
    IF OLD.codigo_dg IS NULL THEN
        IF NEW.rango_inicio < OLD.rango_inicio OR NEW.rango_fin > OLD.rango_fin THEN
            RAISE EXCEPTION 'RANGO_MIXTO_NO_AMPLIABLE';
        END IF;
    ELSE
        IF NEW.rango_inicio <> OLD.rango_inicio OR NEW.rango_fin <> OLD.rango_fin OR NEW.hojas IS DISTINCT FROM OLD.hojas
           OR NEW.stickers IS DISTINCT FROM OLD.stickers THEN
            RAISE EXCEPTION 'RECEPCION_NO_MODIFICABLE';
        END IF;
        IF NEW.numero_actual <> OLD.numero_actual
           AND current_setting('faregas.correlativo_dg', true) IS DISTINCT FROM OLD.codigo_dg::text THEN
            RAISE EXCEPTION 'CONSUMO_SIN_TIPO';
        END IF;
    END IF;
    IF OLD.estado IN ('CERRADO', 'ANULADO') AND NEW.estado <> OLD.estado THEN RAISE EXCEPTION 'RANGO_CERRADO_NO_EDITABLE'; END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.fg_corr_guardia_origen() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
    IF NEW.entrada = 0 THEN RETURN NEW; END IF;
    IF NEW.tipo = 'RECEPCION' AND (EXISTS (SELECT 1 FROM public.fg_almacen_central_movimiento c WHERE c.tipo = 'DISTRIBUCION'
            AND NEW.clave = 'CEN|' || c.solicitud || '|' || c.recurso AND c.recurso = NEW.recurso AND c.serie = NEW.serie
            AND c.planta_destino = NEW.planta_key AND c.salida = NEW.entrada AND c.numero_desde IS NOT DISTINCT FROM NEW.numero_desde)
        OR (NEW.recurso = 'CORRELATIVO' AND EXISTS (SELECT 1 FROM public.fg_correlativo_certificado_sede r WHERE r.id = NEW.rango_id
            AND r.rango_origen_id IS NOT NULL AND r.planta_key = NEW.planta_key AND r.codigo_dg = NEW.serie
            AND r.rango_fin - r.rango_inicio + 1 = NEW.entrada)
            AND NOT EXISTS (SELECT 1 FROM public.fg_correlativo_movimiento m WHERE m.rango_id = NEW.rango_id AND m.tipo = 'RECEPCION'))) THEN
        RETURN NEW;
    END IF;
    -- Saldo de un rango mixto anterior al Kardex: numeros que la sede ya tenia.
    IF NEW.tipo = 'SALDO_INICIAL' AND NEW.serie = 'MIXTO' AND NEW.recurso = 'CORRELATIVO' AND EXISTS (
        SELECT 1 FROM public.fg_correlativo_certificado_sede r WHERE r.id = NEW.rango_id AND r.codigo_dg IS NULL AND r.planta_key = NEW.planta_key
            AND r.rango_fin - r.numero_actual >= NEW.entrada) THEN
        RETURN NEW;
    END IF;
    IF NEW.tipo = 'COMPENSACION' AND EXISTS (SELECT 1 FROM public.fg_correlativo_movimiento o WHERE o.id = NEW.movimiento_origen_id
        AND o.tipo IN ('AJUSTE', 'PERDIDA', 'DETERIORO', 'INUTILIZACION') AND o.salida = NEW.entrada AND o.planta_key = NEW.planta_key
        AND o.serie = NEW.serie AND o.recurso = NEW.recurso) THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION '%', CASE WHEN NEW.tipo = 'AJUSTE' THEN 'AJUSTE_NO_SUMA_STOCK' ELSE 'RECEPCION_SIN_ORIGEN_CENTRAL' END;
END;
$$;

CREATE FUNCTION public.fg_corr_material_guardia() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'MATERIAL_PENDIENTE_NO_ELIMINABLE'; END IF;
    IF TG_OP = 'INSERT' THEN
        IF NEW.conciliado_en IS NOT NULL THEN RAISE EXCEPTION 'MATERIAL_PENDIENTE_INVALIDO'; END IF;
        RETURN NEW;
    END IF;
    IF OLD.conciliado_en IS NOT NULL OR NEW.conciliado_en IS NULL
       OR (NEW.id, NEW.reemplazo_id, NEW.planta_key, NEW.codigo_dg, NEW.recurso, NEW.causa, NEW.usuario, NEW.registrado_en)
          IS DISTINCT FROM (OLD.id, OLD.reemplazo_id, OLD.planta_key, OLD.codigo_dg, OLD.recurso, OLD.causa, OLD.usuario, OLD.registrado_en)
       OR NEW.cantidad_prevista IS DISTINCT FROM OLD.cantidad_prevista THEN
        RAISE EXCEPTION 'MATERIAL_PENDIENTE_INMUTABLE';
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.fg_corr_mixtos_en_conflicto(codigo text, desde bigint, hasta bigint) RETURNS TABLE(rango_id bigint, planta_key character varying, numero_desde bigint, numero_hasta bigint)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
    SELECT r.id, r.planta_key, r.numero_actual + 1, r.rango_fin FROM public.fg_correlativo_certificado_sede r
    WHERE r.codigo_dg IS NULL AND r.estado = 'ACTIVO' AND r.numero_actual < r.rango_fin AND r.numero_actual + 1 <= hasta AND r.rango_fin >= desde
      AND (NOT EXISTS (SELECT 1 FROM public.fg_correlativo_sede_config c WHERE c.planta_key = r.planta_key AND c.modo = 'POR_TIPO')
        OR NOT EXISTS (SELECT 1 FROM public.fg_correlativo_certificado_sede p WHERE p.planta_key = r.planta_key AND p.codigo_dg = codigo AND p.estado <> 'ANULADO'))
$$;

CREATE FUNCTION public.fg_corr_movimiento_inmutable() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
BEGIN
    RAISE EXCEPTION 'MOVIMIENTO_INMUTABLE';
END;
$$;

CREATE FUNCTION public.fg_corr_rect_documento_guardia() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'RECTIFICACION_INMUTABLE'; END IF;
    IF TG_OP = 'UPDATE' AND (OLD.estado = 'RESUELTO' OR (NEW.rectificacion_id, NEW.certificado_id, NEW.numero_certificado, NEW.planta_key)
        IS DISTINCT FROM (OLD.rectificacion_id, OLD.certificado_id, OLD.numero_certificado, OLD.planta_key)) THEN
        RAISE EXCEPTION 'RECTIFICACION_INMUTABLE';
    END IF;
    -- Resuelto = el certificado esta anulado de verdad, o el numero mal registrado ya no es el suyo.
    IF NEW.estado = 'RESUELTO' AND EXISTS (SELECT 1 FROM public.fg_certificado c WHERE c.id = NEW.certificado_id
        AND c.numero_certificado = NEW.numero_certificado AND c.estado <> 'ANULADO') THEN
        RAISE EXCEPTION 'RECTIFICACION_DOCUMENTO_VIGENTE';
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.fg_corr_rect_guardia() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'RECTIFICACION_INMUTABLE'; END IF;
    IF TG_OP = 'INSERT' THEN
        IF NEW.estado <> 'EN_PROCESO' THEN RAISE EXCEPTION 'RECTIFICACION_INMUTABLE'; END IF;
        IF NOT EXISTS (SELECT 1 FROM public.fg_tipo_certificado t WHERE t.clave = NEW.tipo_certificado_clave AND t.codigo = NEW.serie) THEN
            RAISE EXCEPTION 'TIPO_INVALIDO';
        END IF;
        RETURN NEW;
    END IF;
    IF OLD.estado = 'COMPLETADA' OR (NEW.idempotencia, NEW.serie, NEW.tipo_certificado_clave, NEW.original_desde, NEW.original_hasta, NEW.nuevo_desde,
            NEW.nuevo_hasta, NEW.destino, NEW.motivo, NEW.vista_previa, NEW.usuario, NEW.creada_en)
        IS DISTINCT FROM (OLD.idempotencia, OLD.serie, OLD.tipo_certificado_clave, OLD.original_desde, OLD.original_hasta, OLD.nuevo_desde,
            OLD.nuevo_hasta, OLD.destino, OLD.motivo, OLD.vista_previa, OLD.usuario, OLD.creada_en) THEN
        RAISE EXCEPTION 'RECTIFICACION_INMUTABLE';
    END IF;
    IF NEW.estado = 'COMPLETADA' THEN
        IF EXISTS (SELECT 1 FROM public.fg_correlativo_rectificacion_documento d WHERE d.rectificacion_id = NEW.id AND d.estado <> 'RESUELTO') THEN
            RAISE EXCEPTION 'RECTIFICACION_CON_DOCUMENTOS_PENDIENTES';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM public.fg_almacen_central_movimiento m WHERE m.rectificacion_id = NEW.id AND m.tipo = 'RECEPCION'
            AND m.numero_desde = NEW.nuevo_desde AND m.numero_hasta = NEW.nuevo_hasta) THEN
            RAISE EXCEPTION 'RECTIFICACION_SIN_RANGO_CORREGIDO';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.fg_corr_serie(c text) RETURNS int4range
    LANGUAGE sql IMMUTABLE PARALLEL SAFE
    SET search_path TO 'pg_catalog'
    AS $$
    SELECT CASE WHEN c IS NULL THEN int4range(NULL, NULL)
        ELSE int4range(ascii(c) * 256 + ascii(substr(c, 2, 1)), ascii(c) * 256 + ascii(substr(c, 2, 1)), '[]') END
$$;

CREATE FUNCTION public.fg_gestionar_cuenta_bancaria(p_cuenta_esperada text, p_cuenta_nueva text, p_motivo text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
DECLARE
    v_actual text;
    v_accion varchar(20);
BEGIN
    LOCK TABLE public.fg_cuenta_bancaria IN SHARE ROW EXCLUSIVE MODE;
    SELECT key INTO v_actual
    FROM public.fg_cuenta_bancaria
    WHERE empresa_key = 'FAREGAS' AND activo IS TRUE;

    IF v_actual IS DISTINCT FROM p_cuenta_esperada THEN
        RAISE EXCEPTION 'FG_CUENTA_ACTIVA_CAMBIO';
    END IF;

    IF (p_cuenta_esperada IS NULL AND p_cuenta_nueva IS NULL)
       OR (p_cuenta_esperada IS NOT NULL AND p_cuenta_esperada = p_cuenta_nueva) THEN
        RAISE EXCEPTION 'FG_ROTACION_SIN_CAMBIO';
    END IF;

    IF p_cuenta_nueva IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.fg_cuenta_bancaria
        WHERE key = p_cuenta_nueva AND empresa_key = 'FAREGAS' AND activo IS FALSE
    ) THEN
        RAISE EXCEPTION 'FG_CUENTA_NUEVA_NO_CONFIGURADA';
    END IF;

    PERFORM set_config('faregas.cuenta_rotacion_ctx', '1', true);

    IF v_actual IS NOT NULL THEN
        UPDATE public.fg_cuenta_bancaria SET activo = FALSE WHERE key = v_actual;
    END IF;
    IF p_cuenta_nueva IS NOT NULL THEN
        UPDATE public.fg_cuenta_bancaria SET activo = TRUE WHERE key = p_cuenta_nueva;
    END IF;

    v_accion := CASE
        WHEN v_actual IS NULL AND p_cuenta_nueva IS NOT NULL THEN 'ACTIVAR'
        WHEN v_actual IS NOT NULL AND p_cuenta_nueva IS NULL THEN 'DESACTIVAR'
        ELSE 'ROTAR'
    END;

    INSERT INTO public.fg_cuenta_bancaria_rotacion (usuario, accion, cuenta_anterior, cuenta_nueva, motivo)
    VALUES (session_user, v_accion, v_actual, p_cuenta_nueva, NULLIF(btrim(COALESCE(p_motivo, '')), ''));
END;
$$;

CREATE FUNCTION public.fg_hoja_cambiar_venta(operacion bigint, desde text[], hasta text, nombre_movimiento text, cuenta text, detalle text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
    v public.fg_hoja_venta;
BEGIN
    SELECT * INTO v FROM public.fg_hoja_venta WHERE operacion_id = operacion FOR UPDATE;
    IF NOT FOUND OR NOT v.estado = ANY(desde) THEN RETURN false; END IF;
    UPDATE public.fg_hoja h SET estado = CASE WHEN hasta = 'LIBERADA' THEN 'DISPONIBLE' ELSE hasta END,
        venta_id = CASE WHEN hasta = 'LIBERADA' THEN NULL ELSE v.id END WHERE h.venta_id = v.id AND h.estado = ANY(desde);
    UPDATE public.fg_hoja_venta SET estado = hasta WHERE id = v.id;
    INSERT INTO public.fg_hoja_movimiento (planta_key, tipo, movimiento, numero_desde, numero_hasta, ancho, venta_id, motivo, usuario)
        VALUES (v.planta_key, v.tipo, nombre_movimiento, v.numero_desde, v.numero_hasta, v.ancho, v.id, detalle, COALESCE(NULLIF(btrim(cuenta), ''), v.usuario));
    RETURN true;
END;
$$;

CREATE FUNCTION public.fg_hoja_movimiento_aplicar() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('fg_hoja|' || NEW.planta_key || '|' || NEW.tipo));
    NEW.efecto := CASE WHEN NEW.movimiento IN ('INGRESO', 'LIBERACION', 'DEVOLUCION') THEN 1
        WHEN NEW.movimiento IN ('RESERVA', 'AJUSTE', 'ANULACION_INGRESO') THEN -1 ELSE 0 END * (NEW.numero_hasta - NEW.numero_desde + 1);
    SELECT COALESCE((SELECT m.saldo_disponible FROM public.fg_hoja_movimiento m WHERE m.planta_key = NEW.planta_key AND m.tipo = NEW.tipo
        ORDER BY m.id DESC LIMIT 1), 0) + NEW.efecto INTO NEW.saldo_disponible;
    IF NEW.saldo_disponible < 0 THEN RAISE EXCEPTION 'HOJAS_STOCK_INSUFICIENTE'; END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.fg_hoja_sede_habilitada() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.fg_hoja_punto_venta v WHERE v.planta_key = NEW.planta_key AND v.activo) THEN
        RAISE EXCEPTION 'HOJAS_SEDE_NO_HABILITADA';
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.fg_hoja_seguir_comprobante() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
    IF NEW.operacion_id IS NULL OR NEW.certificado_id IS NOT NULL THEN RETURN NULL; END IF;
    IF NEW.estado IN ('ACEPTADO', 'PENDIENTE_SUNAT') THEN
        PERFORM public.fg_hoja_cambiar_venta(NEW.operacion_id, ARRAY['RESERVADA'], 'VENDIDA', 'VENTA',
            COALESCE(NEW.usuario_modificacion, NEW.usuario_creacion), 'Comprobante ' || COALESCE(NEW.nro_comprobante, ''));
    ELSIF NEW.estado = 'ANULADO' THEN
        PERFORM public.fg_hoja_cambiar_venta(NEW.operacion_id, ARRAY['RESERVADA', 'VENDIDA'], 'PENDIENTE_DEVOLUCION', 'ANULACION_VENTA',
            COALESCE(NEW.usuario_modificacion, NEW.usuario_creacion), 'Comprobante anulado ' || COALESCE(NEW.nro_comprobante, ''));
    END IF;
    RETURN NULL;
END;
$$;

CREATE FUNCTION public.fg_preservar_cuenta_bancaria() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.activo IS TRUE THEN
            RAISE EXCEPTION 'FG_INSERTE_CUENTA_INACTIVA_Y_ACTIVE_CON_FUNCION';
        END IF;
        RETURN NEW;
    END IF;
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'FG_CUENTA_NO_ELIMINABLE_DESACTIVE_O_ROTE';
    END IF;
    IF ROW(OLD.key, OLD.empresa_key, OLD.entidad_key, OLD.entidad_nombre, OLD.numero, OLD.numero_corto, OLD.cci, OLD.creado_en)
       IS DISTINCT FROM
       ROW(NEW.key, NEW.empresa_key, NEW.entidad_key, NEW.entidad_nombre, NEW.numero, NEW.numero_corto, NEW.cci, NEW.creado_en) THEN
        RAISE EXCEPTION 'FG_CUENTA_INMUTABLE_REGISTRE_UNA_NUEVA';
    END IF;
    IF OLD.activo IS DISTINCT FROM NEW.activo
       AND current_setting('faregas.cuenta_rotacion_ctx', true) IS DISTINCT FROM '1' THEN
        RAISE EXCEPTION 'FG_USE_FUNCION_GESTIONAR_CUENTA_BANCARIA';
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.fg_preservar_rotacion_cuenta() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
BEGIN
    RAISE EXCEPTION 'FG_ROTACION_CUENTA_INMUTABLE';
END;
$$;

CREATE FUNCTION public.fg_validar_cuenta_pago() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    AS $$
DECLARE
    cuenta public.fg_cuenta_bancaria%ROWTYPE;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        -- Permitir propagación interna ON UPDATE CASCADE de FKs legacy de FARENET
        -- (pg_trigger_depth() > 1) para no interferir jamás con catálogos compartidos.
        IF pg_trigger_depth() > 1
           AND OLD.cuenta_bancaria_key IS NULL
           AND NEW.cuenta_bancaria_key IS NULL
           AND OLD.entidad_bancaria_key_snapshot IS NULL
           AND NEW.entidad_bancaria_key_snapshot IS NULL
           AND OLD.entidad_bancaria_nombre_snapshot IS NULL
           AND NEW.entidad_bancaria_nombre_snapshot IS NULL
           AND OLD.tipocontado_key IS NOT DISTINCT FROM NEW.tipocontado_key
           AND ROW(OLD.nrooperacionbanco, OLD.fechdeposito) IS NOT DISTINCT FROM ROW(NEW.nrooperacionbanco, NEW.fechdeposito) THEN
            RETURN NEW;
        END IF;
        IF ROW(OLD.cuentacorriente_key, OLD.entidadfinanciera_key,
               OLD.cuenta_bancaria_key, OLD.entidad_bancaria_key_snapshot, OLD.entidad_bancaria_nombre_snapshot)
           IS DISTINCT FROM
           ROW(NEW.cuentacorriente_key, NEW.entidadfinanciera_key,
               NEW.cuenta_bancaria_key, NEW.entidad_bancaria_key_snapshot, NEW.entidad_bancaria_nombre_snapshot)
           OR (OLD.tipocontado_key IS DISTINCT FROM NEW.tipocontado_key
               AND (OLD.tipocontado_key = 'banco' OR NEW.tipocontado_key = 'banco'
                    OR OLD.cuentacorriente_key IS NOT NULL OR OLD.entidadfinanciera_key IS NOT NULL))
           OR ((OLD.tipocontado_key = 'banco' OR OLD.cuentacorriente_key IS NOT NULL OR OLD.entidadfinanciera_key IS NOT NULL)
               AND ROW(OLD.nrooperacionbanco, OLD.fechdeposito)
                   IS DISTINCT FROM ROW(NEW.nrooperacionbanco, NEW.fechdeposito)) THEN
            RAISE EXCEPTION 'FG_PAGO_DATOS_BANCARIOS_INMUTABLES';
        END IF;
        RETURN NEW;
    END IF;

    -- INSERT: nuevos pagos no deben escribir columnas bancarias legacy de FARENET
    IF NEW.cuentacorriente_key IS NOT NULL OR NEW.entidadfinanciera_key IS NOT NULL THEN
        RAISE EXCEPTION 'CUENTA_BANCARIA_INVALIDA';
    END IF;

    IF NEW.tipocontado_key IS DISTINCT FROM 'banco' THEN
        RETURN NEW;
    END IF;

    IF btrim(COALESCE(NEW.nrooperacionbanco, '')) = '' OR NEW.fechdeposito IS NULL THEN
        RAISE EXCEPTION 'DATOS_BANCO_INCOMPLETOS';
    END IF;

    SELECT * INTO cuenta
    FROM public.fg_cuenta_bancaria
    WHERE empresa_key = 'FAREGAS' AND activo IS TRUE
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'CUENTA_FAREGAS_NO_CONFIGURADA';
    END IF;

    IF NEW.cuenta_bancaria_key IS DISTINCT FROM cuenta.key
       OR NEW.entidad_bancaria_key_snapshot IS DISTINCT FROM cuenta.entidad_key
       OR NEW.entidad_bancaria_nombre_snapshot IS DISTINCT FROM cuenta.entidad_nombre THEN
        RAISE EXCEPTION 'CUENTA_BANCARIA_INVALIDA';
    END IF;

    RETURN NEW;
END;
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

END $faregas$;

-- ====================================================================================================
-- 4. SECUENCIAS
-- ====================================================================================================

DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

CREATE SEQUENCE public.fg_auditoria_acceso_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_auditoria_config_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_certificado_formato_id_seq AS integer START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_certificado_formato_version_id_seq AS integer START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_certificado_glp_componente_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_certificado_glp_verificacion_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_certificado_gnv_componente_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_certificado_gnv_verificacion_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_certificado_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_certificado_titular_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_certificado_version_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_cliente_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_correlativo_certificado_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_correlativo_certificado_sede_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_credencial_custodia_id_seq AS integer START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_credito_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_debito_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_descuento_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_descuentocliente_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_descuentocomprobante_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_descuentodetalle_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_ejecutivo_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_notificacion_destinatario_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_notificacion_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_operacion_comercial_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_operacion_detalle_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_producto_sede_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_servicio_id_seq AS integer START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_taller_autorizado_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_tarifa_id_seq AS integer START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_usuario_credencial_id_seq AS integer START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_usuario_sesion_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_venta_detalle_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE SEQUENCE public.fg_venta_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

END $faregas$;

-- ====================================================================================================
-- 5. TABLAS
-- ====================================================================================================

-- ---- Usuarios, perfiles y permisos ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

-- Copia cifrada de credenciales para su entrega autorizada.
CREATE TABLE public.fg_credencial_custodia (
    id integer NOT NULL,
    username character varying(100) NOT NULL,
    ciphertext text NOT NULL,
    iv character varying(64) NOT NULL,
    tag character varying(64) NOT NULL,
    algoritmo character varying(30) DEFAULT 'aes-256-gcm'::character varying NOT NULL,
    version_clave integer DEFAULT 1 NOT NULL,
    origen character varying(50) DEFAULT 'ADMINISTRACION_USUARIOS'::character varying NOT NULL,
    creado_por character varying(100) NOT NULL,
    fecha_creacion timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fecha_actualizacion timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

-- Perfiles de acceso.
CREATE TABLE public.fg_perfil (
    clave character varying(255) NOT NULL,
    nombre character varying(255) NOT NULL,
    visible boolean
);

-- Permisos concedidos a cada perfil.
CREATE TABLE public.fg_perfil_permiso (
    perfil_clave character varying(255) NOT NULL,
    permiso_clave character varying(100) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Sedes que abarca cada perfil.
CREATE TABLE public.fg_perfil_planta (
    perfil_clave character varying(255) NOT NULL,
    planta_key character varying(20) NOT NULL
);

-- Catálogo de permisos del sistema.
CREATE TABLE public.fg_permiso (
    clave character varying(100) NOT NULL,
    nombre character varying(200) NOT NULL,
    modulo character varying(100) NOT NULL,
    descripcion text,
    activo boolean DEFAULT true NOT NULL
);

-- Cuentas de acceso. La contraseña se guarda con bcrypt.
CREATE TABLE public.fg_usuario (
    username character varying(255) NOT NULL,
    user_type character varying(31) NOT NULL,
    contrasenha character varying(255) NOT NULL,
    perfil_id character varying(255),
    persona_nrodocumentoidentidad character varying(20),
    estado boolean,
    foto text
);

-- Historial del estado de las contraseñas, sin guardarlas.
CREATE TABLE public.fg_usuario_credencial (
    id integer NOT NULL,
    username character varying(100) NOT NULL,
    estado_credencial character varying(50) NOT NULL,
    tipo_operacion character varying(50) NOT NULL,
    fecha_modificacion timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    responsable character varying(100) NOT NULL,
    cambiada_posteriormente boolean DEFAULT false,
    necesita_restablecimiento boolean DEFAULT false,
    observaciones text
);

-- Segundo factor de autenticación, cifrado.
CREATE TABLE public.fg_usuario_mfa (
    username character varying(100) NOT NULL,
    activo boolean DEFAULT false NOT NULL,
    secreto_cifrado text,
    secreto_iv character varying(64),
    secreto_tag character varying(64),
    codigos_recuperacion jsonb DEFAULT '[]'::jsonb NOT NULL,
    ultimo_paso_usado bigint,
    enrolado_en timestamp with time zone,
    actualizado_en timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

-- Datos personales y de contacto de cada cuenta.
CREATE TABLE public.fg_usuario_perfil (
    usuario_username character varying(255) NOT NULL,
    tipo_documento_key character varying(20) NOT NULL,
    nro_documento character varying(20) NOT NULL,
    nombres character varying(200),
    apellidos character varying(200),
    nombre_razon_social character varying(500),
    pais_key character varying(20),
    departamento_key character varying(20),
    provincia_key character varying(20),
    distrito_key character varying(20),
    direccion character varying(500),
    email character varying(150),
    telefono character varying(100),
    persona_contacto character varying(255),
    fecha_creacion timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fecha_actualizacion timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

-- Sedes asignadas a cada usuario.
CREATE TABLE public.fg_usuario_planta (
    usuario_username character varying(255) NOT NULL,
    plantas_key character varying(20) NOT NULL
);

-- Sesiones abiertas, renovadas y revocadas.
CREATE TABLE public.fg_usuario_sesion (
    id bigint NOT NULL,
    usuario_username character varying(255) NOT NULL,
    logintime_utc timestamp without time zone DEFAULT timezone('UTC'::text, now()) NOT NULL,
    isactive boolean DEFAULT true NOT NULL,
    server_name character varying(100),
    clienteip character varying(45),
    logouttime_utc timestamp without time zone,
    session_jti uuid NOT NULL,
    revoked_at_utc timestamp without time zone,
    jwt_jti uuid,
    access_expires_utc timestamp without time zone,
    refresh_token_hash text,
    refresh_expires_utc timestamp without time zone,
    planta_key character varying(20)
);

END $faregas$;

-- ---- Empresas, sedes y configuración ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

-- Ejecutivos comerciales vinculados a descuentos.
CREATE TABLE public.fg_ejecutivo (
    id bigint NOT NULL,
    username character varying(255),
    nombre character varying(200) NOT NULL,
    activo boolean DEFAULT true NOT NULL,
    usuario_creacion character varying(255) NOT NULL,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    usuario_modificacion character varying(255),
    fecha_modificacion timestamp without time zone,
    CONSTRAINT ck_fg_ejecutivo_nombre CHECK ((btrim((nombre)::text) <> ''::text))
);

-- Empresas emisoras y sus datos de contacto.
CREATE TABLE public.fg_empresa (
    key character varying NOT NULL,
    nombre character varying NOT NULL,
    ruc character varying,
    direccion character varying,
    telefono character varying,
    cuenta_banco_nacion character varying,
    activo boolean DEFAULT true NOT NULL,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fecha_modificacion timestamp without time zone,
    CONSTRAINT chk_fg_empresa_key CHECK ((btrim((key)::text) <> ''::text)),
    CONSTRAINT chk_fg_empresa_nombre CHECK ((btrim((nombre)::text) <> ''::text)),
    CONSTRAINT chk_fg_empresa_ruc CHECK (((ruc IS NULL) OR ((ruc)::text ~ '^[0-9]{11}$'::text)))
);

-- Proveedor de facturación por empresa y entorno.
CREATE TABLE public.fg_empresa_facturador (
    id bigint NOT NULL,
    empresa_key character varying NOT NULL,
    proveedor character varying(30) DEFAULT 'NUBEFACT'::character varying NOT NULL,
    entorno character varying(20) DEFAULT 'DEMO'::character varying NOT NULL,
    credencial_clave character varying(80) NOT NULL,
    activo boolean DEFAULT true NOT NULL,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fecha_modificacion timestamp without time zone,
    CONSTRAINT ck_fg_empresa_facturador_credencial CHECK (((credencial_clave)::text ~ '^[A-Z0-9_]+$'::text)),
    CONSTRAINT ck_fg_empresa_facturador_entorno CHECK (((entorno)::text = ANY (ARRAY[('DEMO'::character varying)::text, ('PRODUCCION'::character varying)::text]))),
    CONSTRAINT ck_fg_empresa_facturador_proveedor CHECK (((proveedor)::text = 'NUBEFACT'::text))
);

-- Sedes, con su dirección, teléfono y correo corporativo.
CREATE TABLE public.fg_planta (
    key character varying(20) NOT NULL,
    nombre character varying(150) NOT NULL,
    direccion character varying(500),
    telefono character varying(255),
    activo boolean DEFAULT true NOT NULL,
    empresa_key character varying NOT NULL,
    correo character varying(255)
);

-- Talleres autorizados para GLP y GNV.
CREATE TABLE public.fg_taller_autorizado (
    id bigint NOT NULL,
    ruc character varying(11),
    razon_social character varying(300) NOT NULL,
    nombre_comercial character varying(300),
    sede character varying(200),
    direccion character varying(500),
    codigo_autorizacion character varying(100),
    estado boolean DEFAULT true NOT NULL,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fecha_modificacion timestamp without time zone,
    planta_key character varying(20)
);

END $faregas$;

-- ---- Clientes y vehículos ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

-- Clientes registrados por documento.
CREATE TABLE public.fg_cliente (
    id bigint NOT NULL,
    tipo_documento character varying(10) NOT NULL,
    nro_documento character varying(20) NOT NULL,
    nombre_razon_social character varying(300) NOT NULL,
    direccion character varying(500),
    telefono character varying(30),
    correo character varying(200),
    estado boolean DEFAULT true NOT NULL,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fecha_modificacion timestamp without time zone
);

-- Últimos datos técnicos conocidos de cada placa.
CREATE TABLE public.fg_vehiculo (
    id bigint NOT NULL,
    placa character varying(255) NOT NULL,
    placa_normalizada character varying(255) GENERATED ALWAYS AS (upper(btrim((placa)::text))) STORED,
    categoria character varying(255),
    clase character varying(255),
    marca character varying(255),
    modelo character varying(255),
    version character varying(255),
    anio_fabricacion character varying(10),
    anio_modelo character varying(10),
    vin character varying(255),
    serie_chasis character varying(255),
    numero_motor character varying(255),
    combustible character varying(255),
    color character varying(255),
    carroceria character varying(255),
    numero_cilindros character varying(50),
    cilindrada character varying(50),
    numero_ejes character varying(50),
    numero_ruedas character varying(50),
    numero_asientos character varying(50),
    numero_pasajeros character varying(50),
    longitud character varying(50),
    ancho character varying(50),
    alto character varying(50),
    peso_neto character varying(50),
    peso_bruto character varying(50),
    carga_util character varying(50),
    potencia character varying(100),
    formula_rodante character varying(50),
    fuente_ultima character varying(20) NOT NULL,
    certificado_origen_id bigint,
    confirmado boolean DEFAULT false NOT NULL,
    usuario_creacion character varying(255) NOT NULL,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    usuario_modificacion character varying(255),
    fecha_modificacion timestamp without time zone,
    CONSTRAINT ck_fg_vehiculo_fuente CHECK (((fuente_ultima)::text = ANY (ARRAY[('FARENET'::character varying)::text, ('FAREGAS'::character varying)::text, ('MANUAL'::character varying)::text]))),
    CONSTRAINT ck_fg_vehiculo_placa_no_vacia CHECK ((btrim((placa)::text) <> ''::text))
);

END $faregas$;

-- ---- Servicios, productos y tarifas ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

-- Categorías de servicio.
CREATE TABLE public.fg_categoria_servicio (
    id integer NOT NULL,
    codigo character varying(50) NOT NULL,
    nombre character varying(100) NOT NULL,
    descripcion text,
    activo boolean DEFAULT true NOT NULL,
    orden integer DEFAULT 0 NOT NULL,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fecha_modificacion timestamp without time zone
);

-- Productos y servicios fiscales usados en los comprobantes.
CREATE TABLE public.fg_producto_facturacion (
    id bigint NOT NULL,
    codigo_sku character varying(120) NOT NULL,
    descripcion character varying(300) NOT NULL,
    tipo_producto character varying(50),
    categoria_dms character varying(200),
    cuenta_por_cobrar character varying(200),
    unidad character varying(20),
    precio_unitario numeric(14,4),
    precio_referencia numeric(14,4),
    valor_referencial_unitario numeric(14,4),
    codigo_clasificacion_sunat character varying(30),
    tipo_afectacion_igv character varying(10),
    porcentaje_isc numeric(8,4),
    disponible_pos boolean DEFAULT false NOT NULL,
    es_para_venta boolean DEFAULT true NOT NULL,
    es_para_compra boolean DEFAULT false NOT NULL,
    tiene_icbper boolean DEFAULT false NOT NULL,
    activo boolean DEFAULT true NOT NULL,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fecha_modificacion timestamp without time zone,
    categoria_id integer,
    requiere_chip boolean DEFAULT false NOT NULL,
    producto_chip_id bigint,
    precio_chip numeric(12,2),
    codigo_barras character varying(120),
    codigo_afectacion_isc character varying(20),
    imagen_url text,
    sujeto_detraccion boolean,
    detraccion_codigo character varying(10),
    detraccion_porcentaje numeric(5,2),
    naturaleza_spot character varying(20),
    CONSTRAINT chk_fg_producto_facturacion_afectacion CHECK (((tipo_afectacion_igv IS NULL) OR ((tipo_afectacion_igv)::text ~ '^[0-9]{2}$'::text))),
    CONSTRAINT chk_fg_producto_facturacion_descripcion CHECK ((btrim((descripcion)::text) <> ''::text)),
    CONSTRAINT chk_fg_producto_facturacion_naturaleza_spot CHECK (((naturaleza_spot IS NULL) OR ((naturaleza_spot)::text = ANY (ARRAY[('BIEN'::character varying)::text, ('SERVICIO'::character varying)::text])))),
    CONSTRAINT chk_fg_producto_facturacion_porcentaje_isc CHECK (((porcentaje_isc IS NULL) OR (porcentaje_isc >= (0)::numeric))),
    CONSTRAINT chk_fg_producto_facturacion_precio_referencia CHECK (((precio_referencia IS NULL) OR (precio_referencia >= (0)::numeric))),
    CONSTRAINT chk_fg_producto_facturacion_precio_unitario CHECK (((precio_unitario IS NULL) OR (precio_unitario >= (0)::numeric))),
    CONSTRAINT chk_fg_producto_facturacion_sku CHECK ((btrim((codigo_sku)::text) <> ''::text)),
    CONSTRAINT chk_fg_producto_facturacion_valor_referencial CHECK (((valor_referencial_unitario IS NULL) OR (valor_referencial_unitario >= (0)::numeric))),
    CONSTRAINT ck_fg_producto_facturacion_chip CHECK ((((requiere_chip = true) AND (producto_chip_id IS NOT NULL)) OR ((requiere_chip = false) AND (producto_chip_id IS NULL)))),
    CONSTRAINT ck_fg_producto_facturacion_precio_chip CHECK (((precio_chip IS NULL) OR (precio_chip >= (0)::numeric)))
);

-- Precio y disponibilidad del producto fiscal por sede.
CREATE TABLE public.fg_producto_sede (
    id bigint NOT NULL,
    planta_key character varying NOT NULL,
    producto_facturacion_id bigint NOT NULL,
    precio numeric(14,2) NOT NULL,
    activo boolean DEFAULT true NOT NULL,
    orden integer DEFAULT 0 NOT NULL,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fecha_modificacion timestamp without time zone,
    CONSTRAINT ck_fg_producto_sede_orden CHECK ((orden >= 0)),
    CONSTRAINT ck_fg_producto_sede_precio CHECK ((precio > (0)::numeric))
);

-- Servicios ofrecidos, con su flujo y detracción.
CREATE TABLE public.fg_servicio (
    id integer NOT NULL,
    codigo character varying(50) NOT NULL,
    nombre character varying(150) NOT NULL,
    familia character varying(50) NOT NULL,
    tipo_certificado_clave character varying(50),
    modalidad character varying(50),
    requiere_certificado boolean DEFAULT true NOT NULL,
    requiere_vehiculo boolean DEFAULT true NOT NULL,
    activo boolean DEFAULT true NOT NULL,
    orden integer DEFAULT 0 NOT NULL,
    categoria_id integer NOT NULL,
    tipo_flujo character varying(30) NOT NULL,
    formato_id integer,
    sujeto_detraccion boolean,
    detraccion_codigo character varying(10),
    detraccion_porcentaje numeric(5,2),
    CONSTRAINT ck_fg_servicio_tipo_flujo CHECK (((tipo_flujo)::text = ANY (ARRAY[('CERTIFICACION'::character varying)::text, ('SERVICIO_COMPLEMENTARIO'::character varying)::text, ('VEHICULAR_EXISTENTE'::character varying)::text, ('TALLER_INSPECCION'::character varying)::text, ('PRODUCTO_SOLAMENTE'::character varying)::text])))
);

-- Precio de cada servicio por sede.
CREATE TABLE public.fg_tarifa (
    id integer NOT NULL,
    planta_key character varying(20) NOT NULL,
    codigo character varying(50) NOT NULL,
    familia character varying(30) NOT NULL,
    nombre character varying(150) NOT NULL,
    tipo_certificado_clave character varying(50),
    modalidad character varying(20),
    precio numeric(10,2) NOT NULL,
    activo boolean DEFAULT true NOT NULL,
    orden integer DEFAULT 0 NOT NULL,
    servicio_id integer NOT NULL,
    producto_facturacion_id bigint,
    CONSTRAINT chk_fg_tarifa_precio_positivo CHECK ((precio > (0)::numeric))
);

END $faregas$;

-- ---- Descuentos ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

-- Campañas, convenios y cortesías.
CREATE TABLE public.fg_descuento (
    id bigint NOT NULL,
    codigo character varying NOT NULL,
    nombre character varying NOT NULL,
    tipo character varying NOT NULL,
    empresa_aliada_ruc character varying,
    empresa_aliada_nombre character varying,
    tipo_calculo character varying,
    valor numeric(14,2),
    fecha_inicio timestamp without time zone NOT NULL,
    fecha_fin timestamp without time zone NOT NULL,
    planta_key character varying,
    activo boolean DEFAULT true NOT NULL,
    usuario_creacion character varying NOT NULL,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    usuario_modificacion character varying,
    fecha_modificacion timestamp without time zone,
    ejecutivo character varying(150),
    ejecutivo_id bigint,
    CONSTRAINT chk_fg_descuento_fechas CHECK ((fecha_fin >= fecha_inicio)),
    CONSTRAINT chk_fg_descuento_porcentaje CHECK ((((tipo_calculo)::text = 'MONTO'::text) OR (((tipo_calculo)::text = 'PORCENTAJE'::text) AND (valor <= (100)::numeric)))),
    CONSTRAINT chk_fg_descuento_tipo CHECK (((tipo)::text = ANY (ARRAY[('CAMPANA'::character varying)::text, ('ALIANZA'::character varying)::text, ('CONVENIO'::character varying)::text, ('PROMOCION'::character varying)::text]))),
    CONSTRAINT chk_fg_descuento_tipo_calculo CHECK (((tipo_calculo)::text = ANY (ARRAY[('MONTO'::character varying)::text, ('PORCENTAJE'::character varying)::text]))),
    CONSTRAINT chk_fg_descuento_valor CHECK ((valor > (0)::numeric))
);

-- Descuentos asignados a un cliente o placa.
CREATE TABLE public.fg_descuentocliente (
    id bigint NOT NULL,
    descuento_id bigint NOT NULL,
    codigo character varying NOT NULL,
    tipo_documento character varying,
    nro_documento character varying,
    placa character varying,
    fecha_inicio timestamp without time zone,
    fecha_fin timestamp without time zone,
    max_usos integer DEFAULT 1 NOT NULL,
    usos_realizados integer DEFAULT 0 NOT NULL,
    activo boolean DEFAULT true NOT NULL,
    usuario_creacion character varying NOT NULL,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    usuario_modificacion character varying,
    fecha_modificacion timestamp without time zone,
    planta_key character varying,
    tipo_calculo character varying,
    valor_contado numeric(14,2),
    valor_credito numeric(14,2),
    CONSTRAINT chk_fg_descuentocliente_fechas CHECK ((((fecha_inicio IS NULL) AND (fecha_fin IS NULL)) OR (fecha_fin >= fecha_inicio))),
    CONSTRAINT chk_fg_descuentocliente_tipo_calculo CHECK (((tipo_calculo IS NULL) OR ((tipo_calculo)::text = ANY (ARRAY[('FLAT'::character varying)::text, ('MONTO'::character varying)::text, ('PORCENTAJE'::character varying)::text])))),
    CONSTRAINT chk_fg_descuentocliente_tipo_doc CHECK (((tipo_documento IS NULL) OR ((tipo_documento)::text = ANY (ARRAY[('DNI'::character varying)::text, ('RUC'::character varying)::text])))),
    CONSTRAINT chk_fg_descuentocliente_usos CHECK (((max_usos > 0) AND (usos_realizados >= 0) AND (usos_realizados <= max_usos))),
    CONSTRAINT chk_fg_descuentocliente_valores CHECK ((((valor_contado IS NULL) OR (valor_contado > (0)::numeric)) AND ((valor_credito IS NULL) OR (valor_credito > (0)::numeric)) AND (((tipo_calculo)::text <> 'PORCENTAJE'::text) OR (((valor_contado IS NULL) OR (valor_contado <= (100)::numeric)) AND ((valor_credito IS NULL) OR (valor_credito <= (100)::numeric))))))
);

-- Descuentos reservados o aplicados en un cobro.
CREATE TABLE public.fg_descuentocomprobante (
    id bigint NOT NULL,
    descuento_cliente_id bigint,
    certificado_id bigint NOT NULL,
    orden_pago_id bigint,
    facturacion_id bigint,
    importe_original numeric(14,2) NOT NULL,
    importe_descuento numeric(14,2) NOT NULL,
    importe_final numeric(14,2) NOT NULL,
    estado character varying NOT NULL,
    reservado_hasta timestamp without time zone NOT NULL,
    fecha_aplicacion timestamp without time zone,
    usuario_creacion character varying NOT NULL,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    usuario_modificacion character varying,
    fecha_modificacion timestamp without time zone,
    descuento_id bigint,
    CONSTRAINT chk_fg_descom_descuento_ref CHECK (((descuento_id IS NOT NULL) OR (descuento_cliente_id IS NOT NULL))),
    CONSTRAINT chk_fg_descom_estado CHECK (((estado)::text = ANY (ARRAY[('RESERVADO'::character varying)::text, ('APLICADO'::character varying)::text, ('LIBERADO'::character varying)::text, ('ANULADO'::character varying)::text]))),
    CONSTRAINT chk_fg_descom_importes CHECK (((importe_original >= importe_descuento) AND (importe_final = (importe_original - importe_descuento)) AND (importe_final >= (0)::numeric)))
);

-- Valor del descuento por servicio.
CREATE TABLE public.fg_descuentodetalle (
    id bigint NOT NULL,
    descuento_id bigint NOT NULL,
    servicio_id integer NOT NULL,
    tipo_calculo character varying,
    valor numeric(14,2),
    precio_minimo numeric(14,2),
    activo boolean DEFAULT true NOT NULL,
    usuario_creacion character varying NOT NULL,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    usuario_modificacion character varying,
    fecha_modificacion timestamp without time zone,
    descuento_cliente_id bigint,
    planta_key character varying,
    valor_contado numeric(14,2),
    valor_credito numeric(14,2),
    CONSTRAINT chk_fg_descuentodetalle_precio_min CHECK (((precio_minimo IS NULL) OR (precio_minimo >= (0)::numeric))),
    CONSTRAINT chk_fg_descuentodetalle_regla_compartida CHECK (((descuento_cliente_id IS NOT NULL) OR ((planta_key IS NOT NULL) AND ((tipo_calculo)::text = ANY (ARRAY[('FLAT'::character varying)::text, ('MONTO'::character varying)::text, ('PORCENTAJE'::character varying)::text])) AND ((((tipo_calculo)::text = 'FLAT'::text) AND (valor IS NULL) AND ((valor_contado IS NOT NULL) OR (valor_credito IS NOT NULL)) AND ((valor_contado IS NULL) OR (valor_contado > (0)::numeric)) AND ((valor_credito IS NULL) OR (valor_credito > (0)::numeric))) OR (((tipo_calculo)::text = 'MONTO'::text) AND (valor > (0)::numeric) AND (valor_contado IS NULL) AND (valor_credito IS NULL)) OR (((tipo_calculo)::text = 'PORCENTAJE'::text) AND (valor > (0)::numeric) AND (valor <= (100)::numeric) AND (valor_contado IS NULL) AND (valor_credito IS NULL)))))),
    CONSTRAINT chk_fg_descuentodetalle_valor CHECK (((valor IS NULL) OR (valor > (0)::numeric)))
);

END $faregas$;

-- ---- Certificados ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

-- Certificados, desde el borrador hasta la emisión o anulación.
CREATE TABLE public.fg_certificado (
    id bigint NOT NULL,
    tipo_certificado_clave character varying(30) NOT NULL,
    numero_certificado character varying(50),
    cliente_id bigint,
    planta_key character varying(20) NOT NULL,
    fecha_emision date,
    estado character varying(30),
    observaciones text,
    usuario_creacion character varying(255) NOT NULL,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    usuario_modificacion character varying(255),
    fecha_modificacion timestamp without time zone,
    entidad_certificadora_nombre character varying(300),
    resolucion_directoral character varying(150),
    domicilio_fiscal character varying(500),
    telefono_certificadora character varying(30),
    lugar_emision character varying(150),
    tarifa_codigo character varying(50),
    paso_actual character varying(40) DEFAULT 'DATOS_INICIALES'::character varying NOT NULL,
    formato_version_id integer,
    formato_datos_snapshot jsonb,
    producto_facturacion_certificado_id bigint,
    precio_certificado numeric(10,2),
    producto_chip_id bigint,
    producto_facturacion_chip_id bigint,
    precio_chip numeric(10,2),
    importe_total numeric(10,2),
    fecha_anulacion timestamp with time zone,
    motivo_anulacion character varying(500),
    solicitud_anulacion_id bigint,
    usuario_anulacion character varying(255),
    fecha_hora_emision timestamp with time zone,
    ciclo_correlativo integer DEFAULT 1 NOT NULL,
    CONSTRAINT ck_fg_certificado_paso_actual CHECK (((paso_actual)::text = ANY (ARRAY[('DATOS_INICIALES'::character varying)::text, ('PAGO'::character varying)::text, ('VEHICULO'::character varying)::text, ('FACTURACION'::character varying)::text, ('PREVISUALIZACION'::character varying)::text, ('VERIFICACION_EMISION'::character varying)::text])))
);

-- Datos de los certificados de conformidad.
CREATE TABLE public.fg_certificado_conformidad (
    certificado_id bigint NOT NULL,
    tipo_conformidad character varying(30),
    tipo_tramite character varying(200),
    caracteristica_registrable character varying(300),
    motivo text,
    descripcion text,
    uso_original_vehiculo character varying(200),
    marca_modificacion boolean DEFAULT false,
    marca_montaje boolean DEFAULT false,
    marca_fabricacion boolean DEFAULT false
);

-- Formatos de impresión.
CREATE TABLE public.fg_certificado_formato (
    id integer NOT NULL,
    codigo character varying(50) NOT NULL,
    nombre character varying(150) NOT NULL,
    motor character varying(30) NOT NULL,
    es_protegido boolean DEFAULT false,
    activo boolean DEFAULT true,
    creado_en timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    actualizado_en timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    formato_padre_id integer,
    CONSTRAINT fg_certificado_formato_motor_check CHECK (((motor)::text = ANY (ARRAY[('SISTEMA'::character varying)::text, ('DOCX_DINAMICO'::character varying)::text, ('HTML_DINAMICO'::character varying)::text])))
);

-- Versiones de cada formato de impresión.
CREATE TABLE public.fg_certificado_formato_version (
    id integer NOT NULL,
    formato_id integer NOT NULL,
    version integer NOT NULL,
    archivo_ruta character varying(255),
    configuracion jsonb,
    estado character varying(20) NOT NULL,
    vigente_desde timestamp without time zone,
    creado_por integer,
    creado_en timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    motor character varying(50),
    CONSTRAINT fg_certificado_formato_version_estado_check CHECK (((estado)::text = ANY (ARRAY[('BORRADOR'::character varying)::text, ('VIGENTE'::character varying)::text, ('RETIRADA'::character varying)::text])))
);

-- Datos técnicos de los certificados GLP.
CREATE TABLE public.fg_certificado_glp (
    certificado_id bigint NOT NULL,
    taller_autorizado_id bigint,
    expediente_tecnico character varying(100),
    vigencia_hasta date,
    taller_razon_social character varying(300),
    taller_sede character varying(200),
    taller_direccion character varying(500),
    taller_codigo_autorizacion character varying(100),
    modalidad character varying(20),
    combustible_posterior character varying(100),
    peso_neto_posterior character varying(50),
    carga_util_posterior character varying(50)
);

-- Componentes del equipo GLP.
CREATE TABLE public.fg_certificado_glp_componente (
    id bigint NOT NULL,
    certificado_id bigint NOT NULL,
    orden smallint NOT NULL,
    componente character varying(100) NOT NULL,
    marca character varying(150),
    modelo character varying(150),
    capacidad_litros numeric(10,2),
    mes_fabricacion smallint,
    anio_fabricacion smallint,
    numero_serie character varying(200),
    CONSTRAINT fg_certificado_glp_componente_mes_fabricacion_check CHECK (((mes_fabricacion IS NULL) OR ((mes_fabricacion >= 1) AND (mes_fabricacion <= 12))))
);

-- Verificaciones técnicas GLP.
CREATE TABLE public.fg_certificado_glp_verificacion (
    id bigint NOT NULL,
    certificado_id bigint NOT NULL,
    codigo character varying(5) NOT NULL,
    orden smallint NOT NULL,
    descripcion text NOT NULL,
    cumple boolean,
    observacion text
);

-- Datos técnicos de los certificados GNV.
CREATE TABLE public.fg_certificado_gnv (
    certificado_id bigint NOT NULL,
    taller_autorizado_id bigint,
    vigencia_hasta date,
    taller_razon_social character varying(300),
    taller_sede character varying(200),
    taller_direccion character varying(500),
    taller_codigo_autorizacion character varying(100),
    modalidad character varying(20),
    numero_chip character varying(120),
    combustible_posterior character varying(100),
    peso_neto_posterior character varying(50),
    observaciones character varying(250),
    taller_planta_key character varying(20)
);

-- Componentes del equipo GNV.
CREATE TABLE public.fg_certificado_gnv_componente (
    id bigint NOT NULL,
    certificado_id bigint NOT NULL,
    orden integer NOT NULL,
    componente character varying(100) NOT NULL,
    marca character varying(150),
    modelo character varying(150),
    capacidad_litros character varying(100),
    mes_fabricacion integer,
    anio_fabricacion integer,
    numero_serie character varying(150),
    CONSTRAINT fg_certificado_gnv_componente_mes_fabricacion_check CHECK (((mes_fabricacion >= 1) AND (mes_fabricacion <= 12)))
);

-- Verificaciones técnicas GNV.
CREATE TABLE public.fg_certificado_gnv_verificacion (
    id bigint NOT NULL,
    certificado_id bigint NOT NULL,
    codigo character varying(5) NOT NULL,
    orden smallint NOT NULL,
    descripcion text NOT NULL,
    cumple boolean,
    observacion text
);

-- Propietarios que constan en el certificado.
CREATE TABLE public.fg_certificado_titular (
    id bigint NOT NULL,
    certificado_id bigint NOT NULL,
    cliente_id bigint,
    orden smallint NOT NULL,
    tipo_documento character varying(10),
    nro_documento character varying(20),
    nombre_razon_social character varying(300) NOT NULL,
    direccion character varying(500)
);

-- Datos del vehículo tal como constan en el certificado.
CREATE TABLE public.fg_certificado_vehiculo (
    certificado_id bigint NOT NULL,
    placa character varying(255),
    categoria character varying(255),
    clase character varying(255),
    marca character varying(255),
    modelo character varying(255),
    version character varying(255),
    anio_fabricacion character varying(10),
    anio_modelo character varying(10),
    vin character varying(255),
    serie_chasis character varying(255),
    numero_motor character varying(255),
    combustible character varying(255),
    color character varying(255),
    carroceria character varying(255),
    numero_cilindros character varying(50),
    cilindrada character varying(50),
    numero_ejes character varying(50),
    numero_ruedas character varying(50),
    numero_asientos character varying(50),
    numero_pasajeros character varying(50),
    longitud character varying(50),
    ancho character varying(50),
    alto character varying(50),
    peso_neto character varying(50),
    peso_bruto character varying(50),
    carga_util character varying(50),
    potencia character varying(100),
    formula_rodante character varying(50)
);

-- Versiones de un certificado rectificado y sus PDF.
CREATE TABLE public.fg_certificado_version (
    id bigint NOT NULL,
    certificado_id bigint NOT NULL,
    solicitud_id bigint,
    numero_version integer NOT NULL,
    estado_version character varying(30) NOT NULL,
    es_vigente boolean DEFAULT false NOT NULL,
    fecha_emision_original date NOT NULL,
    fecha_version timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fecha_aplicacion_oficial timestamp with time zone,
    usuario_creacion character varying(255) NOT NULL,
    usuario_aprobacion character varying(255),
    motivo text NOT NULL,
    snapshot_datos jsonb NOT NULL,
    diferencias jsonb,
    enlace_pdf_original text,
    enlace_pdf_version text,
    metadatos jsonb,
    CONSTRAINT ck_fg_certificado_version_estado CHECK (((estado_version)::text = ANY (ARRAY[('ORIGINAL'::character varying)::text, ('PROPUESTA'::character varying)::text, ('PREPARADA'::character varying)::text, ('VIGENTE'::character varying)::text, ('SUSTITUIDA'::character varying)::text, ('RECHAZADA'::character varying)::text])))
);

-- Tipos de certificado y su código DG.
CREATE TABLE public.fg_tipo_certificado (
    clave character varying(30) NOT NULL,
    nombre character varying(100) NOT NULL,
    descripcion character varying(300),
    activo boolean DEFAULT true NOT NULL,
    entidad_certificadora_nombre character varying(300),
    resolucion_directoral character varying(150),
    domicilio_fiscal character varying(500),
    telefono character varying(30),
    lugar_emision character varying(150),
    codigo character varying(2) NOT NULL,
    ancho_correlativo smallint,
    CONSTRAINT ck_fg_tipo_certificado_ancho_correlativo CHECK (((ancho_correlativo IS NULL) OR ((ancho_correlativo >= 1) AND (ancho_correlativo <= 12))))
);

END $faregas$;

-- ---- Rectificación, duplicado y esquela ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

-- Duplicados solicitados y emitidos.
CREATE TABLE public.fg_certificado_duplicado (
    id bigint NOT NULL,
    certificado_original_id bigint NOT NULL,
    operacion_id bigint NOT NULL,
    facturacion_id bigint,
    planta_key character varying(20) NOT NULL,
    placa character varying(12) NOT NULL,
    tipo_certificado_clave character varying(30) NOT NULL,
    modalidad character varying(20) NOT NULL,
    numero_certificado_snapshot character varying(50) NOT NULL,
    tipo_nombre_snapshot character varying(150) NOT NULL,
    fecha_emision_snapshot date NOT NULL,
    fecha_limite_snapshot date NOT NULL,
    html_original_snapshot text NOT NULL,
    motivo character varying(30) DEFAULT 'PERDIDA'::character varying NOT NULL,
    observacion text,
    precio numeric(10,2) DEFAULT 50.00 NOT NULL,
    estado character varying(30) DEFAULT 'PENDIENTE_PAGO'::character varying NOT NULL,
    solicitado_por character varying(255) NOT NULL,
    fecha_solicitud timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fecha_disponible timestamp without time zone,
    cantidad_descargas integer DEFAULT 0 NOT NULL,
    ultima_descarga timestamp without time zone,
    fecha_modificacion timestamp without time zone,
    CONSTRAINT ck_fg_certificado_duplicado_descargas CHECK ((cantidad_descargas >= 0)),
    CONSTRAINT ck_fg_certificado_duplicado_estado CHECK (((estado)::text = ANY (ARRAY[('PENDIENTE_PAGO'::character varying)::text, ('PENDIENTE_COMPROBANTE'::character varying)::text, ('DISPONIBLE'::character varying)::text, ('ANULADO'::character varying)::text]))),
    CONSTRAINT ck_fg_certificado_duplicado_modalidad CHECK (((modalidad)::text = ANY (ARRAY[('INICIAL'::character varying)::text, ('ANUAL'::character varying)::text]))),
    CONSTRAINT ck_fg_certificado_duplicado_motivo CHECK (((motivo)::text = 'PERDIDA'::text)),
    CONSTRAINT ck_fg_certificado_duplicado_precio CHECK ((precio = 50.00))
);

-- Certificados emitidos por esquela y el original que reemplazan.
CREATE TABLE public.fg_certificado_esquela (
    id bigint NOT NULL,
    certificado_id bigint NOT NULL,
    origen_certificado_id bigint NOT NULL,
    raiz_certificado_id bigint NOT NULL,
    facturacion_id bigint NOT NULL,
    tipo_origen character varying(30) NOT NULL,
    numero_certificado_origen character varying(50),
    estado character varying(20) DEFAULT 'BORRADOR'::character varying NOT NULL,
    placa character varying(20) NOT NULL,
    planta_key character varying(20) NOT NULL,
    chip_id bigint,
    motivo character varying(500) NOT NULL,
    resultado_observacion character varying(500),
    solicitud_operacion_id bigint,
    usuario_creacion character varying(255) NOT NULL,
    fecha_creacion timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    usuario_cierre character varying(255),
    fecha_cierre timestamp with time zone,
    CONSTRAINT fg_certificado_esquela_check CHECK ((certificado_id <> origen_certificado_id)),
    CONSTRAINT fg_certificado_esquela_check1 CHECK ((((estado)::text = 'BORRADOR'::text) = (fecha_cierre IS NULL))),
    CONSTRAINT fg_certificado_esquela_estado_check CHECK (((estado)::text = ANY ((ARRAY['BORRADOR'::character varying, 'EMITIDO'::character varying, 'DESAPROBADO'::character varying, 'ANULADO'::character varying])::text[]))),
    CONSTRAINT fg_certificado_esquela_tipo_origen_check CHECK (((tipo_origen)::text = ANY ((ARRAY['CERTIFICADO_EMITIDO'::character varying, 'OPERACION_SIN_CERTIFICADO'::character varying])::text[])))
);

-- Documentos adjuntos a cada esquela.
CREATE TABLE public.fg_certificado_esquela_documento (
    id bigint NOT NULL,
    esquela_id bigint NOT NULL,
    nombre_original character varying(255) NOT NULL,
    extension character varying(5) NOT NULL,
    mime character varying(100) NOT NULL,
    tamano integer NOT NULL,
    sha256 character(64) NOT NULL,
    contenido bytea NOT NULL,
    vigente boolean DEFAULT true NOT NULL,
    usuario character varying(255) NOT NULL,
    subido_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT fg_certificado_esquela_documento_check CHECK ((octet_length(contenido) = tamano)),
    CONSTRAINT fg_certificado_esquela_documento_extension_check CHECK (((extension)::text = ANY ((ARRAY['pdf'::character varying, 'doc'::character varying, 'docx'::character varying])::text[]))),
    CONSTRAINT fg_certificado_esquela_documento_sha256_check CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT fg_certificado_esquela_documento_tamano_check CHECK (((tamano > 0) AND (tamano <= 10485760)))
);

-- Cambios de número por rectificación o duplicado.
CREATE TABLE public.fg_certificado_reemplazo (
    id bigint NOT NULL,
    certificado_id bigint NOT NULL,
    orden integer NOT NULL,
    tipo character varying(15) NOT NULL,
    numero_anterior character varying(50) NOT NULL,
    numero_nuevo character varying(50) NOT NULL,
    version_anterior_id bigint NOT NULL,
    version_nueva_id bigint NOT NULL,
    duplicado_id bigint,
    planta_key character varying(20) NOT NULL,
    serie character varying(5) NOT NULL,
    rango_id bigint NOT NULL,
    html_anterior text NOT NULL,
    motivo character varying(500) NOT NULL,
    usuario character varying(255) NOT NULL,
    registrado_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    ciclo_anterior integer DEFAULT 1 NOT NULL,
    ciclo_nuevo integer DEFAULT 1 NOT NULL,
    CONSTRAINT fg_certificado_reemplazo_check CHECK (((numero_anterior)::text <> (numero_nuevo)::text)),
    CONSTRAINT fg_certificado_reemplazo_check1 CHECK ((((tipo)::text = 'DUPLICADO'::text) = (duplicado_id IS NOT NULL))),
    CONSTRAINT fg_certificado_reemplazo_motivo_check CHECK ((btrim((motivo)::text) <> ''::text)),
    CONSTRAINT fg_certificado_reemplazo_orden_check CHECK ((orden >= 1)),
    CONSTRAINT fg_certificado_reemplazo_tipo_check CHECK (((tipo)::text = ANY ((ARRAY['RECTIFICACION'::character varying, 'DUPLICADO'::character varying])::text[])))
);

-- Solicitudes administrativas que requieren aprobación.
CREATE TABLE public.fg_solicitud_operacion (
    id bigint NOT NULL,
    tipo_operacion character varying(40) NOT NULL,
    certificado_id bigint,
    facturacion_id bigint,
    empresa_key character varying NOT NULL,
    planta_key character varying(20) NOT NULL,
    usuario_solicitante character varying(255) NOT NULL,
    motivo character varying(500) NOT NULL,
    observaciones text,
    estado character varying(40) DEFAULT 'PENDIENTE_APROBACION'::character varying NOT NULL,
    usuario_decision character varying(255),
    fecha_solicitud timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fecha_decision timestamp with time zone,
    justificacion_decision character varying(1000),
    datos_originales_certificado jsonb,
    datos_originales_comprobante jsonb,
    datos_propuestos jsonb,
    fecha_emision_original date,
    resultado_tecnico jsonb,
    resultado_fiscal jsonb,
    idempotencia_clave uuid NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    fecha_creacion timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fecha_modificacion timestamp with time zone,
    usuario_ejecucion character varying(255),
    fecha_ejecucion timestamp with time zone,
    idempotencia_ejecucion uuid,
    autorizacion_autoejecucion boolean DEFAULT false NOT NULL,
    CONSTRAINT ck_fg_solicitud_documentos CHECK (((((tipo_operacion)::text = ANY ((ARRAY['ANULAR_CERTIFICADO'::character varying, 'RECTIFICAR_CERTIFICADO'::character varying])::text[])) AND (certificado_id IS NOT NULL)) OR (((tipo_operacion)::text = ANY ((ARRAY['ANULAR_COMPROBANTE'::character varying, 'RECTIFICAR_COMPROBANTE'::character varying])::text[])) AND (facturacion_id IS NOT NULL)) OR (((tipo_operacion)::text = 'ANULAR_AMBOS'::text) AND (certificado_id IS NOT NULL)) OR (((tipo_operacion)::text = 'RECTIFICAR_AMBOS'::text) AND (certificado_id IS NOT NULL) AND (facturacion_id IS NOT NULL)) OR (((tipo_operacion)::text = 'EMITIR_NOTA_CREDITO'::text) AND (certificado_id IS NOT NULL) AND (facturacion_id IS NOT NULL)) OR (((tipo_operacion)::text = 'CERTIFICACION_ESQUELA'::text) AND (certificado_id IS NOT NULL) AND (facturacion_id IS NULL)))),
    CONSTRAINT ck_fg_solicitud_estado CHECK (((estado)::text = ANY (ARRAY[('PENDIENTE_APROBACION'::character varying)::text, ('APROBADA'::character varying)::text, ('RECHAZADA'::character varying)::text, ('CANCELADA'::character varying)::text, ('EN_EJECUCION'::character varying)::text, ('COMPLETADA'::character varying)::text, ('ERROR'::character varying)::text, ('REQUIERE_INTERVENCION'::character varying)::text]))),
    CONSTRAINT ck_fg_solicitud_motivo CHECK ((btrim((motivo)::text) <> ''::text)),
    CONSTRAINT ck_fg_solicitud_no_autoejecucion CHECK (((usuario_ejecucion IS NULL) OR ((usuario_ejecucion)::text IS DISTINCT FROM (usuario_solicitante)::text) OR (((usuario_ejecucion)::text = (usuario_solicitante)::text) AND (autorizacion_autoejecucion = true)))),
    CONSTRAINT ck_fg_solicitud_tipo CHECK (((tipo_operacion)::text = ANY ((ARRAY['ANULAR_CERTIFICADO'::character varying, 'ANULAR_COMPROBANTE'::character varying, 'ANULAR_AMBOS'::character varying, 'EMITIR_NOTA_CREDITO'::character varying, 'RECTIFICAR_CERTIFICADO'::character varying, 'RECTIFICAR_COMPROBANTE'::character varying, 'RECTIFICAR_AMBOS'::character varying, 'CERTIFICACION_ESQUELA'::character varying])::text[]))),
    CONSTRAINT ck_fg_solicitud_version CHECK ((version > 0))
);

-- Historial inmutable de cada solicitud.
CREATE TABLE public.fg_solicitud_operacion_evento (
    id bigint NOT NULL,
    solicitud_id bigint NOT NULL,
    tipo_evento character varying(50) NOT NULL,
    estado_anterior character varying(40),
    estado_posterior character varying(40) NOT NULL,
    usuario_responsable character varying(255) NOT NULL,
    fecha_evento timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    comentario text,
    metadatos jsonb,
    CONSTRAINT ck_fg_solicitud_evento_anterior CHECK (((estado_anterior IS NULL) OR ((estado_anterior)::text = ANY (ARRAY[('PENDIENTE_APROBACION'::character varying)::text, ('APROBADA'::character varying)::text, ('RECHAZADA'::character varying)::text, ('CANCELADA'::character varying)::text, ('EN_EJECUCION'::character varying)::text, ('COMPLETADA'::character varying)::text, ('ERROR'::character varying)::text, ('REQUIERE_INTERVENCION'::character varying)::text])))),
    CONSTRAINT ck_fg_solicitud_evento_posterior CHECK (((estado_posterior)::text = ANY (ARRAY[('PENDIENTE_APROBACION'::character varying)::text, ('APROBADA'::character varying)::text, ('RECHAZADA'::character varying)::text, ('CANCELADA'::character varying)::text, ('EN_EJECUCION'::character varying)::text, ('COMPLETADA'::character varying)::text, ('ERROR'::character varying)::text, ('REQUIERE_INTERVENCION'::character varying)::text])))
);

END $faregas$;

-- ---- Ventas, caja y pagos ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

-- Cuentas bancarias propias de FAREGAS.
CREATE TABLE public.fg_cuenta_bancaria (
    key character varying(20) NOT NULL,
    empresa_key character varying(30) NOT NULL,
    entidad_key character varying(20) NOT NULL,
    entidad_nombre text NOT NULL,
    numero character varying(40) NOT NULL,
    numero_corto character varying(30) NOT NULL,
    cci character varying(30) NOT NULL,
    activo boolean DEFAULT false NOT NULL,
    creado_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT fg_cuenta_bancaria_cci_check CHECK ((((cci)::text ~ '^[0-9]+(-[0-9]+)*$'::text) AND (length(replace((cci)::text, '-'::text, ''::text)) = 20))),
    CONSTRAINT fg_cuenta_bancaria_empresa_key_check CHECK (((empresa_key)::text = 'FAREGAS'::text)),
    CONSTRAINT fg_cuenta_bancaria_entidad_key_check CHECK ((btrim((entidad_key)::text) <> ''::text)),
    CONSTRAINT fg_cuenta_bancaria_entidad_nombre_check CHECK ((btrim(entidad_nombre) <> ''::text)),
    CONSTRAINT fg_cuenta_bancaria_key_check CHECK ((btrim((key)::text) <> ''::text)),
    CONSTRAINT fg_cuenta_bancaria_numero_check CHECK (((numero)::text ~ '^[0-9]+(-[0-9]+)*$'::text)),
    CONSTRAINT fg_cuenta_bancaria_numero_corto_check CHECK (((numero_corto)::text ~ '^[0-9]+$'::text))
);

-- Historial de altas y cambios de cuenta bancaria.
CREATE TABLE public.fg_cuenta_bancaria_rotacion (
    id bigint NOT NULL,
    fecha timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    usuario name DEFAULT SESSION_USER NOT NULL,
    accion character varying(20) NOT NULL,
    cuenta_anterior character varying(20),
    cuenta_nueva character varying(20),
    motivo text,
    CONSTRAINT ck_fg_cuenta_bancaria_rotacion_accion CHECK (((((accion)::text = 'ACTIVAR'::text) AND (cuenta_anterior IS NULL) AND (cuenta_nueva IS NOT NULL)) OR (((accion)::text = 'ROTAR'::text) AND (cuenta_anterior IS NOT NULL) AND (cuenta_nueva IS NOT NULL) AND ((cuenta_anterior)::text <> (cuenta_nueva)::text)) OR (((accion)::text = 'DESACTIVAR'::text) AND (cuenta_anterior IS NOT NULL) AND (cuenta_nueva IS NULL)))),
    CONSTRAINT fg_cuenta_bancaria_rotacion_accion_check CHECK (((accion)::text = ANY ((ARRAY['ACTIVAR'::character varying, 'ROTAR'::character varying, 'DESACTIVAR'::character varying])::text[])))
);

-- Operación de venta, con o sin certificado.
CREATE TABLE public.fg_operacion_comercial (
    id bigint NOT NULL,
    planta_key character varying NOT NULL,
    cliente_id bigint,
    tipo_documento_cliente_snapshot character varying(20),
    documento_cliente_snapshot character varying(20),
    nombre_cliente_snapshot character varying(250),
    direccion_cliente_snapshot character varying(500),
    placa character varying(12),
    moneda_key character varying DEFAULT 'sol'::character varying NOT NULL,
    base_imponible numeric(14,2) DEFAULT 0 NOT NULL,
    igv numeric(14,2) DEFAULT 0 NOT NULL,
    importe_total numeric(14,2) DEFAULT 0 NOT NULL,
    estado character varying(30) DEFAULT 'BORRADOR'::character varying NOT NULL,
    usuario_creacion character varying NOT NULL,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    usuario_modificacion character varying,
    fecha_modificacion timestamp without time zone,
    CONSTRAINT ck_fg_operacion_estado CHECK (((estado)::text = ANY (ARRAY[('BORRADOR'::character varying)::text, ('PENDIENTE_PAGO'::character varying)::text, ('PAGADO'::character varying)::text, ('FACTURADO'::character varying)::text, ('ANULADO'::character varying)::text]))),
    CONSTRAINT ck_fg_operacion_importes CHECK (((base_imponible >= (0)::numeric) AND (igv >= (0)::numeric) AND (importe_total >= (0)::numeric))),
    CONSTRAINT ck_fg_operacion_placa CHECK (((placa IS NULL) OR (btrim((placa)::text) <> ''::text)))
);

-- Líneas de cada operación.
CREATE TABLE public.fg_operacion_detalle (
    id bigint NOT NULL,
    operacion_id bigint NOT NULL,
    tipo_item character varying(20) NOT NULL,
    servicio_id integer,
    tarifa_id integer,
    producto_facturacion_id bigint,
    certificado_id bigint,
    cantidad numeric(12,3) NOT NULL,
    codigo_sku_snapshot character varying(80),
    descripcion_snapshot character varying(500) NOT NULL,
    unidad_snapshot character varying(30) NOT NULL,
    afectacion_igv_snapshot character varying(2) NOT NULL,
    codigo_sunat_snapshot character varying(30),
    valor_unitario numeric(14,6) NOT NULL,
    precio_unitario numeric(14,6) NOT NULL,
    base_imponible numeric(14,2) NOT NULL,
    igv numeric(14,2) NOT NULL,
    importe_total numeric(14,2) NOT NULL,
    genera_certificado_snapshot boolean DEFAULT false NOT NULL,
    orden integer NOT NULL,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT ck_fg_operacion_detalle_cantidad CHECK ((cantidad > (0)::numeric)),
    CONSTRAINT ck_fg_operacion_detalle_concepto CHECK (((((tipo_item)::text = 'PRODUCTO'::text) AND (servicio_id IS NULL) AND (tarifa_id IS NULL) AND (certificado_id IS NULL) AND (genera_certificado_snapshot = false) AND ((producto_facturacion_id IS NOT NULL) OR ((producto_facturacion_id IS NULL) AND (codigo_sku_snapshot IS NOT NULL) AND (descripcion_snapshot IS NOT NULL) AND (unidad_snapshot IS NOT NULL) AND (afectacion_igv_snapshot IS NOT NULL) AND (valor_unitario IS NOT NULL) AND (precio_unitario IS NOT NULL) AND (base_imponible IS NOT NULL) AND (igv IS NOT NULL) AND (importe_total IS NOT NULL)))) OR (((tipo_item)::text = 'SERVICIO'::text) AND (servicio_id IS NOT NULL) AND ((tarifa_id IS NOT NULL) OR ((tarifa_id IS NULL) AND (codigo_sku_snapshot IS NOT NULL) AND (descripcion_snapshot IS NOT NULL) AND (unidad_snapshot IS NOT NULL) AND (afectacion_igv_snapshot IS NOT NULL) AND (valor_unitario IS NOT NULL) AND (precio_unitario IS NOT NULL) AND (base_imponible IS NOT NULL) AND (igv IS NOT NULL) AND (importe_total IS NOT NULL))) AND (((genera_certificado_snapshot = true) AND (certificado_id IS NOT NULL)) OR ((genera_certificado_snapshot = false) AND (certificado_id IS NULL)))))),
    CONSTRAINT ck_fg_operacion_detalle_importes CHECK (((valor_unitario >= (0)::numeric) AND (precio_unitario >= (0)::numeric) AND (base_imponible >= (0)::numeric) AND (igv >= (0)::numeric) AND (importe_total >= (0)::numeric))),
    CONSTRAINT ck_fg_operacion_detalle_orden CHECK ((orden > 0)),
    CONSTRAINT ck_fg_operacion_detalle_tipo CHECK (((tipo_item)::text = ANY (ARRAY[('SERVICIO'::character varying)::text, ('PRODUCTO'::character varying)::text])))
);

-- Chips vendidos en cada línea.
CREATE TABLE public.fg_operacion_detalle_chip (
    operacion_detalle_id bigint NOT NULL,
    chip_id bigint NOT NULL
);

-- Orden de cobro y su saldo.
CREATE TABLE public.fg_orden_pago (
    id bigint NOT NULL,
    certificado_id bigint,
    importe_total double precision NOT NULL,
    baseimponible double precision NOT NULL,
    igv double precision NOT NULL,
    importe_pagado double precision DEFAULT 0 NOT NULL,
    saldo_pendiente double precision NOT NULL,
    moneda_key character varying(20) DEFAULT 'sol'::character varying NOT NULL,
    formapago_key character varying(20) DEFAULT 'contado'::character varying NOT NULL,
    estado character varying(255) DEFAULT 'PENDIENTE'::character varying NOT NULL,
    fechacreacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fechmodi timestamp without time zone,
    usuariocreacion_username character varying(255) NOT NULL,
    usuariomodi_username character varying(255),
    operacion_id bigint,
    venta_id bigint,
    fecha_inicio_credito date,
    fecha_vencimiento_credito date,
    CONSTRAINT chk_fg_orden_pago_estado CHECK (((estado)::text = ANY (ARRAY[('PENDIENTE'::character varying)::text, ('PAGADO'::character varying)::text, ('ANULADO'::character varying)::text]))),
    CONSTRAINT chk_fg_orden_pago_importe_pagado CHECK ((importe_pagado >= (0)::double precision)),
    CONSTRAINT chk_fg_orden_pago_periodo_credito CHECK (((fecha_inicio_credito IS NULL) OR (fecha_vencimiento_credito IS NULL) OR (fecha_vencimiento_credito >= fecha_inicio_credito))),
    CONSTRAINT chk_fg_orden_pago_saldo CHECK ((saldo_pendiente >= (0)::double precision)),
    CONSTRAINT chk_fg_orden_pago_total CHECK ((importe_total >= (0)::double precision))
);

-- Pagos registrados en cada orden.
CREATE TABLE public.fg_pago (
    id bigint NOT NULL,
    baseimponible double precision,
    digitotarjeta character varying(4),
    estado character varying(255),
    fechacreacion timestamp without time zone,
    fechdeposito timestamp without time zone,
    igv double precision,
    importe double precision,
    nrooperacionbanco character varying(75),
    nrooperaciontarjeta character varying(75),
    sendedtooffisis boolean,
    orden_pago_id bigint,
    cuentacorriente_key character varying(20),
    entidadfinanciera_key character varying(20),
    moneda_key character varying(20),
    tarjeta_key character varying(20),
    tipocontado_key character varying(20),
    modalidad_tarjeta character varying(10),
    cuenta_bancaria_key character varying(20),
    entidad_bancaria_key_snapshot character varying(20),
    entidad_bancaria_nombre_snapshot text,
    CONSTRAINT chk_fg_pago_digitos CHECK (((digitotarjeta IS NULL) OR ((digitotarjeta)::text ~ '^[0-9]{4}$'::text))),
    CONSTRAINT chk_fg_pago_importe CHECK ((importe > (0)::double precision)),
    CONSTRAINT chk_fg_pago_modalidad_tarjeta CHECK (((modalidad_tarjeta IS NULL) OR ((modalidad_tarjeta)::text = ANY (ARRAY[('DEBITO'::character varying)::text, ('CREDITO'::character varying)::text])))),
    CONSTRAINT ck_fg_pago_cuenta_bancaria CHECK ((((cuenta_bancaria_key IS NULL) AND (entidad_bancaria_key_snapshot IS NULL) AND (entidad_bancaria_nombre_snapshot IS NULL)) OR ((cuenta_bancaria_key IS NOT NULL) AND (entidad_bancaria_key_snapshot IS NOT NULL) AND (entidad_bancaria_nombre_snapshot IS NOT NULL) AND (NOT ((tipocontado_key)::text IS DISTINCT FROM 'banco'::text)) AND (cuentacorriente_key IS NULL) AND (entidadfinanciera_key IS NULL))))
);

-- Confirmación de cada pago en caja.
CREATE TABLE public.fg_pago_confirmacion (
    pago_id bigint NOT NULL,
    planta_key character varying(20) NOT NULL,
    importe numeric(14,2) NOT NULL,
    fecha_efectiva timestamp with time zone NOT NULL,
    usuario text NOT NULL,
    origen text NOT NULL,
    registrado_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    evidencia text,
    CONSTRAINT fg_pago_confirmacion_check CHECK (((origen <> 'CONCILIACION'::text) OR (NULLIF(btrim(evidencia), ''::text) IS NOT NULL))),
    CONSTRAINT fg_pago_confirmacion_importe_check CHECK ((importe > (0)::numeric)),
    CONSTRAINT fg_pago_confirmacion_origen_check CHECK ((origen = ANY (ARRAY['CERTIFICADO'::text, 'OPERACION'::text, 'VENTA_DIRECTA'::text, 'CONCILIACION'::text]))),
    CONSTRAINT fg_pago_confirmacion_usuario_check CHECK ((btrim(usuario) <> ''::text))
);

-- Fecha desde la que rige la confirmación de caja.
CREATE TABLE public.fg_pago_caja_corte (
    unico boolean NOT NULL,
    instalado_en timestamp with time zone NOT NULL,
    CONSTRAINT fg_pago_caja_corte_unico_check CHECK (unico)
);

-- Evita confirmar dos veces la misma solicitud.
CREATE TABLE public.fg_pago_confirmacion_solicitud (
    certificado_id bigint NOT NULL,
    id uuid NOT NULL,
    huella text NOT NULL,
    usuario text NOT NULL,
    registrado_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT fg_pago_confirmacion_solicitud_huella_check CHECK ((length(huella) = 64))
);

-- Devoluciones de dinero.
CREATE TABLE public.fg_pago_devolucion (
    id uuid NOT NULL,
    orden_pago_id bigint NOT NULL,
    credito_id bigint,
    planta_key character varying(20) NOT NULL,
    importe numeric(14,2) NOT NULL,
    fecha_efectiva timestamp with time zone NOT NULL,
    usuario text NOT NULL,
    autorizacion text NOT NULL,
    motivo text NOT NULL,
    referencia text NOT NULL,
    huella text NOT NULL,
    registrado_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT fg_pago_devolucion_autorizacion_check CHECK ((btrim(autorizacion) <> ''::text)),
    CONSTRAINT fg_pago_devolucion_huella_check CHECK ((length(huella) = 64)),
    CONSTRAINT fg_pago_devolucion_importe_check CHECK ((importe > (0)::numeric)),
    CONSTRAINT fg_pago_devolucion_motivo_check CHECK ((btrim(motivo) <> ''::text)),
    CONSTRAINT fg_pago_devolucion_referencia_check CHECK ((btrim(referencia) <> ''::text)),
    CONSTRAINT fg_pago_devolucion_usuario_check CHECK ((btrim(usuario) <> ''::text))
);

-- Pagos que cubre cada devolución.
CREATE TABLE public.fg_pago_devolucion_detalle (
    devolucion_id uuid NOT NULL,
    pago_id bigint NOT NULL,
    importe numeric(14,2) NOT NULL,
    CONSTRAINT fg_pago_devolucion_detalle_importe_check CHECK ((importe > (0)::numeric))
);

-- Ventas directas registradas con el modelo inicial.
CREATE TABLE public.fg_venta (
    id bigint NOT NULL,
    planta_key character varying(50) NOT NULL,
    cliente_tipo_documento character varying(20) NOT NULL,
    cliente_nro_documento character varying(20) NOT NULL,
    cliente_nombre character varying(255) NOT NULL,
    cliente_direccion character varying(255),
    cliente_email character varying(255),
    base_imponible numeric(10,2) NOT NULL,
    igv numeric(10,2) NOT NULL,
    importe_total numeric(10,2) NOT NULL,
    estado character varying(50) DEFAULT 'COMPLETADO'::character varying,
    creado_por character varying(100),
    creado_en timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);

-- Pagos en borrador, todavía sin confirmar.
CREATE TABLE public.fg_pago_preparacion (
    certificado_id bigint NOT NULL,
    datos jsonb NOT NULL,
    actualizado_por text NOT NULL,
    actualizado_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT fg_pago_preparacion_datos_check CHECK ((jsonb_typeof(datos) = 'object'::text))
);

-- Líneas de las ventas del modelo inicial.
CREATE TABLE public.fg_venta_detalle (
    id bigint NOT NULL,
    venta_id bigint NOT NULL,
    chip_id bigint NOT NULL,
    producto_inventariable_id bigint NOT NULL,
    precio_unitario numeric(10,2) NOT NULL,
    cantidad integer DEFAULT 1,
    total numeric(10,2) NOT NULL
);

END $faregas$;

-- ---- Facturación electrónica ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

-- Notas de crédito.
CREATE TABLE public.fg_credito (
    id bigint NOT NULL,
    planta_key character varying NOT NULL,
    facturacion_id bigint NOT NULL,
    serie_comprobante_id bigint,
    motivo_codigo character varying(10),
    sustento text,
    serie character varying(30),
    numero bigint,
    nro_comprobante character varying(80),
    moneda_key character varying DEFAULT 'sol'::character varying NOT NULL,
    base_imponible numeric(14,2) DEFAULT 0 NOT NULL,
    igv numeric(14,2) DEFAULT 0 NOT NULL,
    importe_total numeric(14,2) DEFAULT 0 NOT NULL,
    estado character varying(20) DEFAULT 'BORRADOR'::character varying NOT NULL,
    proveedor character varying(30) DEFAULT 'NUBEFACT'::character varying NOT NULL,
    aceptada_sunat boolean,
    respuesta_proveedor jsonb,
    usuario_creacion character varying NOT NULL,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    usuario_modificacion character varying,
    fecha_modificacion timestamp without time zone,
    empresa_key character varying,
    ruc_emisor character varying(11),
    codigo_unico character varying(20),
    sunat_description text,
    sunat_responsecode character varying(50),
    sunat_soap_error text,
    enlace_pdf text,
    enlace_xml text,
    enlace_cdr text,
    intentos integer DEFAULT 0 NOT NULL,
    fecha_ultimo_intento timestamp without time zone,
    fecha_aceptacion timestamp without time zone,
    sujeto_detraccion boolean,
    detraccion_codigo character varying(10),
    detraccion_descripcion character varying(255),
    detraccion_porcentaje numeric(5,2),
    detraccion_base numeric(12,2),
    detraccion_monto numeric(12,2),
    detraccion_neto numeric(12,2),
    detraccion_estado_deposito character varying(30),
    detraccion_constancia_nro character varying(50),
    detraccion_constancia_fecha date,
    detraccion_motivo_exclusion character varying(150),
    CONSTRAINT ck_fg_credito_estado CHECK (((estado)::text = ANY (ARRAY[('BORRADOR'::character varying)::text, ('PENDIENTE'::character varying)::text, ('ACEPTADO'::character varying)::text, ('RECHAZADO'::character varying)::text, ('ERROR'::character varying)::text, ('ANULADO'::character varying)::text]))),
    CONSTRAINT ck_fg_credito_importes CHECK (((base_imponible >= (0)::numeric) AND (igv >= (0)::numeric) AND (importe_total >= (0)::numeric))),
    CONSTRAINT ck_fg_credito_numero CHECK (((numero IS NULL) OR (numero > 0)))
);

-- Notas de débito.
CREATE TABLE public.fg_debito (
    id bigint NOT NULL,
    planta_key character varying NOT NULL,
    facturacion_id bigint NOT NULL,
    serie_comprobante_id bigint,
    motivo_codigo character varying(10),
    sustento text,
    serie character varying(30),
    numero bigint,
    nro_comprobante character varying(80),
    moneda_key character varying DEFAULT 'sol'::character varying NOT NULL,
    base_imponible numeric(14,2) DEFAULT 0 NOT NULL,
    igv numeric(14,2) DEFAULT 0 NOT NULL,
    importe_total numeric(14,2) DEFAULT 0 NOT NULL,
    estado character varying(20) DEFAULT 'BORRADOR'::character varying NOT NULL,
    proveedor character varying(30) DEFAULT 'NUBEFACT'::character varying NOT NULL,
    aceptada_sunat boolean,
    respuesta_proveedor jsonb,
    usuario_creacion character varying NOT NULL,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    usuario_modificacion character varying,
    fecha_modificacion timestamp without time zone,
    empresa_key character varying,
    ruc_emisor character varying(11),
    codigo_unico character varying(20),
    sunat_description text,
    sunat_responsecode character varying(50),
    sunat_soap_error text,
    enlace_pdf text,
    enlace_xml text,
    enlace_cdr text,
    intentos integer DEFAULT 0 NOT NULL,
    fecha_ultimo_intento timestamp without time zone,
    fecha_aceptacion timestamp without time zone,
    CONSTRAINT ck_fg_debito_estado CHECK (((estado)::text = ANY (ARRAY[('BORRADOR'::character varying)::text, ('PENDIENTE'::character varying)::text, ('ACEPTADO'::character varying)::text, ('RECHAZADO'::character varying)::text, ('ERROR'::character varying)::text, ('ANULADO'::character varying)::text]))),
    CONSTRAINT ck_fg_debito_importes CHECK (((base_imponible >= (0)::numeric) AND (igv >= (0)::numeric) AND (importe_total >= (0)::numeric))),
    CONSTRAINT ck_fg_debito_numero CHECK (((numero IS NULL) OR (numero > 0)))
);

-- Comunicaciones de baja.
CREATE TABLE public.fg_documento_anulacion (
    id bigint NOT NULL,
    facturacion_id bigint,
    credito_id bigint,
    debito_id bigint,
    motivo character varying(100) NOT NULL,
    codigo_unico character varying(20) NOT NULL,
    estado character varying(20) DEFAULT 'BORRADOR'::character varying NOT NULL,
    ticket_sunat character varying(250),
    aceptada_sunat boolean,
    sunat_description text,
    sunat_responsecode character varying(50),
    sunat_soap_error text,
    enlace_pdf text,
    enlace_xml text,
    enlace_cdr text,
    respuesta_proveedor jsonb,
    intentos integer DEFAULT 0 NOT NULL,
    fecha_ultimo_intento timestamp without time zone,
    fecha_aceptacion timestamp without time zone,
    usuario_creacion character varying(255) NOT NULL,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    usuario_modificacion character varying(255),
    fecha_modificacion timestamp without time zone,
    CONSTRAINT ck_fg_anulacion_codigo CHECK (((btrim((codigo_unico)::text) <> ''::text) AND (char_length((codigo_unico)::text) <= 20))),
    CONSTRAINT ck_fg_anulacion_documento CHECK ((num_nonnulls(facturacion_id, credito_id, debito_id) = 1)),
    CONSTRAINT ck_fg_anulacion_estado CHECK (((estado)::text = ANY (ARRAY[('BORRADOR'::character varying)::text, ('PENDIENTE'::character varying)::text, ('ACEPTADO'::character varying)::text, ('RECHAZADO'::character varying)::text, ('ERROR'::character varying)::text]))),
    CONSTRAINT ck_fg_anulacion_motivo CHECK ((btrim((motivo)::text) <> ''::text))
);

-- Intentos de notas y anulaciones ante el proveedor.
CREATE TABLE public.fg_documento_electronico_operacion (
    id bigint NOT NULL,
    facturacion_id bigint,
    credito_id bigint,
    debito_id bigint,
    anulacion_id bigint,
    operacion character varying(30) NOT NULL,
    numero_intento integer NOT NULL,
    estado character varying(20) NOT NULL,
    solicitud jsonb NOT NULL,
    respuesta jsonb,
    http_status integer,
    error text,
    usuario_creacion character varying(255) NOT NULL,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fecha_finalizacion timestamp without time zone,
    CONSTRAINT ck_fg_doc_operacion_documento CHECK ((num_nonnulls(facturacion_id, credito_id, debito_id, anulacion_id) = 1)),
    CONSTRAINT ck_fg_doc_operacion_estado CHECK (((estado)::text = ANY (ARRAY[('PENDIENTE'::character varying)::text, ('ACEPTADO'::character varying)::text, ('PROCESANDO'::character varying)::text, ('RECHAZADO'::character varying)::text, ('ERROR'::character varying)::text]))),
    CONSTRAINT ck_fg_doc_operacion_intento CHECK ((numero_intento > 0)),
    CONSTRAINT ck_fg_doc_operacion_tipo CHECK (((operacion)::text = ANY (ARRAY[('EMITIR'::character varying)::text, ('CONSULTAR'::character varying)::text, ('ANULAR'::character varying)::text, ('CONSULTAR_ANULACION'::character varying)::text])))
);

-- Boletas y facturas.
CREATE TABLE public.fg_facturacion (
    id bigint NOT NULL,
    certificado_id bigint,
    tipo_comprobante character varying(10) NOT NULL,
    tipo_documento_cliente character varying(20) NOT NULL,
    nro_documento character varying(20) NOT NULL,
    nombre_razon_social character varying(250) NOT NULL,
    direccion character varying(500) NOT NULL,
    email character varying(150),
    telefono character varying(30),
    moneda_key character varying(20) DEFAULT 'sol'::character varying NOT NULL,
    base_imponible numeric(14,2) NOT NULL,
    igv numeric(14,2) NOT NULL,
    importe_total numeric(14,2) NOT NULL,
    estado character varying(20) DEFAULT 'BORRADOR'::character varying NOT NULL,
    serie character varying(20),
    numero bigint,
    nro_comprobante character varying(50),
    proveedor character varying(30) DEFAULT 'NUBEFACT'::character varying NOT NULL,
    aceptada_sunat boolean,
    sunat_description text,
    sunat_responsecode character varying(50),
    sunat_soap_error text,
    enlace_pdf text,
    enlace_xml text,
    enlace_cdr text,
    cadena_qr text,
    codigo_hash text,
    respuesta_proveedor jsonb,
    intentos integer DEFAULT 0 NOT NULL,
    fecha_ultimo_intento timestamp without time zone,
    fecha_aceptacion timestamp without time zone,
    usuario_creacion character varying(255) NOT NULL,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    usuario_modificacion character varying(255),
    fecha_modificacion timestamp without time zone,
    operacion_id bigint,
    planta_key character varying,
    empresa_key character varying,
    ruc_emisor character varying(11),
    razon_social_emisor character varying(250),
    direccion_emisor character varying(500),
    entorno_facturador character varying(20),
    codigo_unico character varying(20),
    condicion_pago character varying(10) DEFAULT 'CONTADO'::character varying NOT NULL,
    fecha_vencimiento date,
    medio_pago character varying(250),
    serie_comprobante_id bigint,
    fecha_reserva_correlativo timestamp without time zone,
    venta_id bigint,
    fecha_documento date,
    sede_nombre_snapshot character varying(150),
    sede_direccion_snapshot character varying(500),
    sede_telefono_snapshot character varying(255),
    sede_correo_snapshot character varying(255),
    codigo_descuento_snapshot character varying(120),
    enlace_pdf_faregas text,
    facturar_al_dueno_principal boolean,
    fecha_hora_emision timestamp with time zone,
    sujeto_detraccion boolean,
    detraccion_codigo character varying(10),
    detraccion_descripcion character varying(255),
    detraccion_porcentaje numeric(5,2),
    detraccion_base numeric(12,2),
    detraccion_monto numeric(12,2),
    detraccion_neto numeric(12,2),
    detraccion_estado_deposito character varying(30),
    detraccion_constancia_nro character varying(50),
    detraccion_constancia_fecha date,
    detraccion_motivo_exclusion character varying(150),
    CONSTRAINT ck_fg_facturacion_codigo_unico CHECK (((codigo_unico IS NULL) OR ((btrim((codigo_unico)::text) <> ''::text) AND (char_length((codigo_unico)::text) <= 20)))),
    CONSTRAINT ck_fg_facturacion_condicion_pago CHECK (((condicion_pago)::text = ANY (ARRAY[('CONTADO'::character varying)::text, ('CREDITO'::character varying)::text]))),
    CONSTRAINT ck_fg_facturacion_documento CHECK (((tipo_documento_cliente)::text = ANY (ARRAY[('DNI'::character varying)::text, ('RUC'::character varying)::text, ('CARNETEXTRANJERIA'::character varying)::text]))),
    CONSTRAINT ck_fg_facturacion_entorno CHECK (((entorno_facturador IS NULL) OR ((entorno_facturador)::text = ANY (ARRAY[('DEMO'::character varying)::text, ('PRODUCCION'::character varying)::text])))),
    CONSTRAINT ck_fg_facturacion_importes CHECK (((base_imponible >= (0)::numeric) AND (igv >= (0)::numeric) AND (importe_total >= (0)::numeric))),
    CONSTRAINT ck_fg_facturacion_ruc_emisor CHECK (((ruc_emisor IS NULL) OR ((ruc_emisor)::text ~ '^[0-9]{11}$'::text))),
    CONSTRAINT ck_fg_facturacion_tipo CHECK (((tipo_comprobante)::text = ANY (ARRAY[('BOLETA'::character varying)::text, ('FACTURA'::character varying)::text]))),
    CONSTRAINT fg_facturacion_estado_check CHECK (((estado)::text = ANY (ARRAY[('BORRADOR'::character varying)::text, ('PENDIENTE'::character varying)::text, ('PENDIENTE_SUNAT'::character varying)::text, ('ACEPTADO'::character varying)::text, ('RECHAZADO'::character varying)::text, ('ERROR'::character varying)::text, ('ANULADO'::character varying)::text])))
);

-- Comprobantes por regularizar tras una caída del proveedor.
CREATE TABLE public.fg_facturacion_contingencia (
    facturacion_id bigint NOT NULL,
    certificado_id bigint NOT NULL,
    intento_origen_id bigint NOT NULL,
    operacion_id bigint,
    planta_key character varying(20) NOT NULL,
    empresa_key character varying NOT NULL,
    usuario_autorizacion character varying(255) NOT NULL,
    fecha_fiscal_original date NOT NULL,
    fecha_autorizacion timestamp with time zone DEFAULT now() NOT NULL,
    diagnostico jsonb NOT NULL,
    estado character varying(20) DEFAULT 'PENDIENTE'::character varying NOT NULL,
    intentos integer DEFAULT 0 NOT NULL,
    ultimo_intento timestamp with time zone,
    siguiente_intento timestamp with time zone DEFAULT now() NOT NULL,
    ultimo_resultado character varying(80),
    fecha_regularizacion timestamp with time zone,
    correo_estado character varying(24) DEFAULT 'EN_ESPERA'::character varying NOT NULL,
    correo_intentos integer DEFAULT 0 NOT NULL,
    correo_proximo timestamp with time zone DEFAULT now() NOT NULL,
    correo_ultimo_error character varying(80),
    correo_referencia character varying(120),
    correo_fecha_envio timestamp with time zone,
    lease_token uuid,
    lease_hasta timestamp with time zone,
    CONSTRAINT fg_facturacion_contingencia_check CHECK (((lease_token IS NULL) = (lease_hasta IS NULL))),
    CONSTRAINT fg_facturacion_contingencia_correo_estado_check CHECK (((correo_estado)::text = ANY ((ARRAY['EN_ESPERA'::character varying, 'PENDIENTE'::character varying, 'ENVIADO'::character varying, 'SIN_CORREO'::character varying, 'REVISION'::character varying])::text[]))),
    CONSTRAINT fg_facturacion_contingencia_correo_intentos_check CHECK ((correo_intentos >= 0)),
    CONSTRAINT fg_facturacion_contingencia_estado_check CHECK (((estado)::text = ANY ((ARRAY['PENDIENTE'::character varying, 'REVISION'::character varying, 'REGULARIZADO'::character varying, 'CANCELADO'::character varying])::text[]))),
    CONSTRAINT fg_facturacion_contingencia_intentos_check CHECK ((intentos >= 0))
);

-- Cuotas de las ventas al crédito.
CREATE TABLE public.fg_facturacion_cuota (
    id bigint NOT NULL,
    facturacion_id bigint NOT NULL,
    numero_cuota integer NOT NULL,
    fecha_pago date NOT NULL,
    importe numeric(14,2) NOT NULL,
    estado character varying(20) DEFAULT 'PENDIENTE'::character varying NOT NULL,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fecha_modificacion timestamp without time zone,
    CONSTRAINT ck_fg_facturacion_cuota_estado CHECK (((estado)::text = ANY (ARRAY[('PENDIENTE'::character varying)::text, ('PAGADA'::character varying)::text, ('ANULADA'::character varying)::text]))),
    CONSTRAINT ck_fg_facturacion_cuota_importe CHECK ((importe > (0)::numeric)),
    CONSTRAINT ck_fg_facturacion_cuota_numero CHECK ((numero_cuota > 0))
);

-- Envíos de comprobantes al proveedor.
CREATE TABLE public.fg_facturacion_intento (
    id bigint NOT NULL,
    facturacion_id bigint NOT NULL,
    numero_intento integer NOT NULL,
    estado character varying(20) NOT NULL,
    solicitud jsonb NOT NULL,
    respuesta jsonb,
    http_status integer,
    error text,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fecha_finalizacion timestamp without time zone,
    CONSTRAINT ck_fg_facturacion_intento_estado CHECK (((estado)::text = ANY (ARRAY[('PENDIENTE'::character varying)::text, ('ACEPTADO'::character varying)::text, ('RECHAZADO'::character varying)::text, ('ERROR'::character varying)::text, ('PENDIENTE_SUNAT'::character varying)::text])))
);

-- Cola de notas de crédito aprobadas.
CREATE TABLE public.fg_nota_credito_trabajo (
    id bigint NOT NULL,
    solicitud_id bigint NOT NULL,
    certificado_id bigint NOT NULL,
    facturacion_id bigint NOT NULL,
    credito_id bigint,
    empresa_key character varying(40) NOT NULL,
    planta_key character varying(40) NOT NULL,
    motivo_codigo character varying(2) NOT NULL,
    sustento_aprobado text NOT NULL,
    datos_aprobados jsonb DEFAULT '{}'::jsonb NOT NULL,
    estado character varying(30) DEFAULT 'EN_COLA'::character varying NOT NULL,
    intentos integer DEFAULT 0 NOT NULL,
    disponible_desde timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    propietario_bloqueo uuid,
    bloqueo_hasta timestamp with time zone,
    usuario_ejecutor character varying(255) NOT NULL,
    ultimo_error_codigo character varying(100),
    ultimo_error_mensaje text,
    resultado jsonb,
    fecha_creacion timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fecha_modificacion timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fecha_inicio timestamp with time zone,
    fecha_finalizacion timestamp with time zone,
    CONSTRAINT ck_fg_nota_credito_trabajo_estado CHECK (((estado)::text = ANY (ARRAY[('EN_COLA'::character varying)::text, ('ESPERANDO_COMPROBANTE'::character varying)::text, ('EMITIENDO'::character varying)::text, ('PENDIENTE_SUNAT'::character varying)::text, ('ACEPTADA'::character varying)::text, ('RECHAZADA'::character varying)::text, ('BLOQUEADA'::character varying)::text, ('RESULTADO_INCIERTO'::character varying)::text, ('ERROR'::character varying)::text]))),
    CONSTRAINT ck_fg_nota_credito_trabajo_intentos CHECK ((intentos >= 0)),
    CONSTRAINT ck_fg_nota_credito_trabajo_motivo CHECK (((motivo_codigo)::text = ANY (ARRAY[('01'::character varying)::text, ('02'::character varying)::text, ('03'::character varying)::text])))
);

-- Series y último número por sede y entorno.
CREATE TABLE public.fg_serie_comprobante (
    id bigint NOT NULL,
    planta_key character varying(50) NOT NULL,
    tipo_comprobante character varying(30) NOT NULL,
    serie character varying(30) NOT NULL,
    ultimo_numero bigint DEFAULT 0 NOT NULL,
    es_predeterminada boolean DEFAULT false NOT NULL,
    autogenerada boolean DEFAULT true NOT NULL,
    contingencia boolean DEFAULT false NOT NULL,
    activo boolean DEFAULT true NOT NULL,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fecha_modificacion timestamp without time zone,
    tipo_documento_referencia character varying(2),
    serie_pos boolean DEFAULT false NOT NULL,
    empresa_key character varying,
    proveedor_emision character varying(30) DEFAULT 'LEGACY'::character varying NOT NULL,
    entorno_emision character varying(15) DEFAULT 'DEMO'::character varying NOT NULL,
    confirmada_produccion boolean DEFAULT false NOT NULL,
    numero_inicial_confirmado bigint,
    sistema_origen character varying(30),
    fecha_corte timestamp without time zone,
    usuario_confirmacion character varying(255),
    fecha_confirmacion timestamp without time zone,
    nombre_dms character varying(30),
    codigo_local_dms character varying(10),
    nombre_local_dms character varying(80),
    telefono_local_dms character varying(30),
    correo_local_dms character varying(120),
    direccion_comercial_dms character varying(200),
    CONSTRAINT chk_fg_serie_comprobante_numero CHECK ((ultimo_numero >= 0)),
    CONSTRAINT chk_fg_serie_comprobante_serie CHECK ((btrim((serie)::text) <> ''::text)),
    CONSTRAINT chk_fg_serie_comprobante_tipo CHECK (((tipo_comprobante)::text = ANY (ARRAY[('FACTURA'::character varying)::text, ('BOLETA'::character varying)::text, ('NOTA_CREDITO_FACTURA'::character varying)::text, ('NOTA_CREDITO_BOLETA'::character varying)::text, ('NOTA_DEBITO_FACTURA'::character varying)::text, ('NOTA_DEBITO_BOLETA'::character varying)::text]))),
    CONSTRAINT ck_fg_serie_entorno_emision CHECK (((entorno_emision)::text = ANY (ARRAY[('DEMO'::character varying)::text, ('PRODUCCION'::character varying)::text]))),
    CONSTRAINT ck_fg_serie_numero_inicial_confirmado CHECK (((numero_inicial_confirmado IS NULL) OR (numero_inicial_confirmado >= 0))),
    CONSTRAINT ck_fg_serie_proveedor_emision CHECK (((proveedor_emision)::text = ANY (ARRAY[('LEGACY'::character varying)::text, ('NUBEFACT'::character varying)::text])))
);

END $faregas$;

-- ---- Chips e inventario ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

-- Chip usado en cada certificado.
CREATE TABLE public.fg_certificado_chip (
    certificado_id bigint NOT NULL,
    chip_id bigint NOT NULL,
    fecha_asociacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

-- Chips identificados por su código, con sede y estado.
CREATE TABLE public.fg_chip (
    id bigint NOT NULL,
    producto_inventariable_id bigint NOT NULL,
    numero_chip character varying(120) NOT NULL,
    planta_actual_key character varying NOT NULL,
    estado character varying(20) DEFAULT 'DISPONIBLE'::character varying NOT NULL,
    operacion_reserva_id bigint,
    reservado_en timestamp without time zone,
    creado_por character varying NOT NULL,
    creado_en timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    actualizado_por character varying,
    actualizado_en timestamp without time zone,
    CONSTRAINT ck_fg_chip_estado CHECK (((estado)::text = ANY (ARRAY[('DISPONIBLE'::character varying)::text, ('RESERVADO'::character varying)::text, ('VENDIDO'::character varying)::text, ('BAJA'::character varying)::text]))),
    CONSTRAINT ck_fg_chip_numero CHECK ((btrim((numero_chip)::text) <> ''::text)),
    CONSTRAINT ck_fg_chip_reserva CHECK (((((estado)::text = 'RESERVADO'::text) AND (reservado_en IS NOT NULL)) OR (((estado)::text <> 'RESERVADO'::text) AND (operacion_reserva_id IS NULL) AND (reservado_en IS NULL))))
);

-- Movimientos del almacén central de chips.
CREATE TABLE public.fg_chip_almacen_central (
    id bigint NOT NULL,
    solicitud uuid NOT NULL,
    producto_inventariable_id bigint NOT NULL,
    tipo character varying(15) NOT NULL,
    cantidad integer NOT NULL,
    sede_destino character varying(20),
    anula_solicitud uuid,
    saldo_anterior bigint NOT NULL,
    saldo_posterior bigint NOT NULL,
    documento character varying(100),
    observacion character varying(500),
    usuario character varying(255) NOT NULL,
    fecha timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT chk_fg_chip_central_destino CHECK ((((tipo)::text = 'DISTRIBUCION'::text) = (sede_destino IS NOT NULL))),
    CONSTRAINT chk_fg_chip_central_reversa CHECK (((((tipo)::text = ANY ((ARRAY['ANULACION'::character varying, 'DEVOLUCION'::character varying])::text[])) = (anula_solicitud IS NOT NULL)) AND ((anula_solicitud IS NULL) OR ((observacion IS NOT NULL) AND (btrim((observacion)::text) <> ''::text))))),
    CONSTRAINT chk_fg_chip_central_saldo CHECK ((saldo_posterior = (saldo_anterior +
CASE
    WHEN ((tipo)::text = ANY ((ARRAY['RECEPCION'::character varying, 'DEVOLUCION'::character varying])::text[])) THEN cantidad
    ELSE (- cantidad)
END))),
    CONSTRAINT chk_fg_chip_central_tipo CHECK (((tipo)::text = ANY ((ARRAY['RECEPCION'::character varying, 'DISTRIBUCION'::character varying, 'ANULACION'::character varying, 'DEVOLUCION'::character varying])::text[]))),
    CONSTRAINT fg_chip_almacen_central_cantidad_check CHECK ((cantidad > 0)),
    CONSTRAINT fg_chip_almacen_central_saldo_posterior_check CHECK ((saldo_posterior >= 0))
);

-- Saldo del almacén central de chips.
CREATE TABLE public.fg_chip_almacen_central_saldo (
    producto_inventariable_id bigint NOT NULL,
    saldo bigint DEFAULT 0 NOT NULL,
    CONSTRAINT fg_chip_almacen_central_saldo_saldo_check CHECK ((saldo >= 0))
);

-- Códigos de chip reservados temporalmente.
CREATE TABLE public.fg_chip_codigo_reserva (
    id bigint NOT NULL,
    token uuid NOT NULL,
    numero_chip character varying(120) NOT NULL,
    producto_inventariable_id bigint NOT NULL,
    planta_key character varying NOT NULL,
    creado_por character varying NOT NULL,
    creado_en timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    vence_en timestamp with time zone NOT NULL,
    CONSTRAINT ck_fg_chip_codigo_reserva_no_vacio CHECK ((btrim((numero_chip)::text) <> ''::text))
);

-- Chips recibidos o transferidos por cantidad, pendientes de consolidar.
CREATE TABLE public.fg_chip_inventario_pendiente (
    solicitud uuid NOT NULL,
    producto_inventariable_id bigint NOT NULL,
    sede_origen character varying(20) NOT NULL,
    sede_destino character varying(20),
    tipo character varying(20) NOT NULL,
    cantidad integer NOT NULL,
    codigos text[] DEFAULT '{}'::text[] NOT NULL,
    usuario character varying(255) NOT NULL,
    fecha timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    revierte_solicitud uuid,
    motivo character varying(500),
    CONSTRAINT chk_fg_chip_pendiente_codigos CHECK ((cardinality(codigos) =
CASE
    WHEN ((tipo)::text = 'CONSOLIDACION'::text) THEN cantidad
    ELSE 0
END)),
    CONSTRAINT chk_fg_chip_pendiente_destino CHECK ((((tipo)::text = 'TRANSFERENCIA'::text) = (sede_destino IS NOT NULL))),
    CONSTRAINT chk_fg_chip_pendiente_reversa CHECK (((((tipo)::text = ANY ((ARRAY['DEVOLUCION'::character varying, 'REVERSION'::character varying])::text[])) = (revierte_solicitud IS NOT NULL)) AND ((revierte_solicitud IS NULL) OR ((motivo IS NOT NULL) AND (btrim((motivo)::text) <> ''::text))))),
    CONSTRAINT chk_fg_chip_pendiente_tipo CHECK (((tipo)::text = ANY ((ARRAY['RECEPCION'::character varying, 'CONSOLIDACION'::character varying, 'TRANSFERENCIA'::character varying, 'DEVOLUCION'::character varying, 'REVERSION'::character varying])::text[]))),
    CONSTRAINT fg_chip_inventario_pendiente_cantidad_check CHECK ((cantidad > 0)),
    CONSTRAINT fg_chip_inventario_pendiente_check1 CHECK (((sede_destino IS NULL) OR ((sede_origen)::text <> (sede_destino)::text)))
);

-- Historial de cada chip.
CREATE TABLE public.fg_chip_movimiento (
    id bigint NOT NULL,
    chip_id bigint NOT NULL,
    tipo_movimiento character varying(20) NOT NULL,
    planta_origen_key character varying,
    planta_destino_key character varying,
    usuario character varying NOT NULL,
    fecha timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    referencia character varying(200),
    certificado_id bigint,
    operacion_comercial_id bigint,
    detalles jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT ck_fg_chip_movimiento_tipo CHECK (((tipo_movimiento)::text = ANY (ARRAY[('INGRESO'::character varying)::text, ('TRANSFERENCIA'::character varying)::text, ('RESERVA'::character varying)::text, ('LIBERACION'::character varying)::text, ('VENTA'::character varying)::text, ('AJUSTE'::character varying)::text, ('BAJA'::character varying)::text])))
);

-- Existencias de hojas para venta por rangos sin huecos ni solapes.
CREATE TABLE public.fg_hoja (
    tipo character varying(15) NOT NULL,
    numero bigint NOT NULL,
    ingreso_id bigint NOT NULL,
    planta_key character varying(20) NOT NULL,
    estado character varying(22) DEFAULT 'DISPONIBLE'::character varying NOT NULL,
    venta_id bigint,
    CONSTRAINT chk_fg_hoja_estado CHECK (((estado)::text = ANY ((ARRAY['DISPONIBLE'::character varying, 'RESERVADA'::character varying, 'VENDIDA'::character varying, 'PENDIENTE_DEVOLUCION'::character varying, 'RETIRADA'::character varying])::text[]))),
    CONSTRAINT chk_fg_hoja_venta CHECK (
CASE
    WHEN ((estado)::text = ANY ((ARRAY['RESERVADA'::character varying, 'VENDIDA'::character varying, 'PENDIENTE_DEVOLUCION'::character varying])::text[])) THEN (venta_id IS NOT NULL)
    WHEN ((estado)::text = 'DISPONIBLE'::text) THEN (venta_id IS NULL)
    ELSE true
END)
);

-- Lotes de hojas para venta: rango, precio, fecha y quién los registró.
CREATE TABLE public.fg_hoja_ingreso (
    id bigint NOT NULL,
    idempotencia uuid NOT NULL,
    planta_key character varying(20) NOT NULL,
    tipo character varying(15) NOT NULL,
    numero_desde bigint NOT NULL,
    numero_hasta bigint NOT NULL,
    ancho smallint NOT NULL,
    cantidad bigint GENERATED ALWAYS AS (((numero_hasta - numero_desde) + 1)) STORED,
    precio_ingreso numeric(12,2) NOT NULL,
    precio_vigente numeric(12,2) NOT NULL,
    observacion character varying(500),
    estado character varying(10) DEFAULT 'ACTIVO'::character varying NOT NULL,
    usuario character varying(80) NOT NULL,
    registrado_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT chk_fg_hoja_ingreso_ancho CHECK (((ancho >= length((numero_hasta)::text)) AND (ancho <= 15))),
    CONSTRAINT chk_fg_hoja_ingreso_estado CHECK (((estado)::text = ANY ((ARRAY['ACTIVO'::character varying, 'ANULADO'::character varying])::text[]))),
    CONSTRAINT chk_fg_hoja_ingreso_precio CHECK (((precio_ingreso > (0)::numeric) AND (precio_vigente > (0)::numeric))),
    CONSTRAINT chk_fg_hoja_ingreso_rango CHECK (((numero_desde >= 1) AND (numero_hasta >= numero_desde) AND ((numero_hasta - numero_desde) < 50000)))
);

-- Kardex de hojas para venta. Inmutable.
CREATE TABLE public.fg_hoja_movimiento (
    id bigint NOT NULL,
    planta_key character varying(20) NOT NULL,
    tipo character varying(15) NOT NULL,
    movimiento character varying(20) NOT NULL,
    numero_desde bigint NOT NULL,
    numero_hasta bigint NOT NULL,
    ancho smallint NOT NULL,
    cantidad bigint GENERATED ALWAYS AS (((numero_hasta - numero_desde) + 1)) STORED,
    efecto bigint DEFAULT 0 NOT NULL,
    saldo_disponible bigint DEFAULT 0 NOT NULL,
    precio_unitario numeric(12,2),
    ingreso_id bigint,
    venta_id bigint,
    motivo character varying(500),
    idempotencia uuid,
    usuario character varying(80) NOT NULL,
    registrado_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT chk_fg_hoja_mov_motivo CHECK ((((movimiento)::text <> ALL ((ARRAY['ANULACION_INGRESO'::character varying, 'AJUSTE'::character varying, 'DEVOLUCION'::character varying, 'NO_DEVUELTA'::character varying, 'CAMBIO_PRECIO'::character varying])::text[])) OR ((motivo IS NOT NULL) AND (btrim((motivo)::text) <> ''::text)))),
    CONSTRAINT chk_fg_hoja_mov_rango CHECK ((numero_hasta >= numero_desde)),
    CONSTRAINT chk_fg_hoja_mov_tipo CHECK (((movimiento)::text = ANY ((ARRAY['INGRESO'::character varying, 'ANULACION_INGRESO'::character varying, 'RESERVA'::character varying, 'LIBERACION'::character varying, 'VENTA'::character varying, 'ANULACION_VENTA'::character varying, 'DEVOLUCION'::character varying, 'NO_DEVUELTA'::character varying, 'AJUSTE'::character varying, 'CAMBIO_PRECIO'::character varying])::text[]))),
    CONSTRAINT chk_fg_hoja_mov_venta CHECK ((((movimiento)::text <> ALL ((ARRAY['RESERVA'::character varying, 'LIBERACION'::character varying, 'VENTA'::character varying, 'ANULACION_VENTA'::character varying, 'DEVOLUCION'::character varying, 'NO_DEVUELTA'::character varying])::text[])) OR (venta_id IS NOT NULL)))
);

-- Puntos de venta de hojas y sus datos de contacto.
CREATE TABLE public.fg_hoja_punto_venta (
    id bigint NOT NULL,
    planta_key character varying(20) NOT NULL,
    nombre character varying(120) NOT NULL,
    telefono character varying(50),
    correo character varying(150),
    predeterminado boolean DEFAULT false NOT NULL,
    activo boolean DEFAULT true NOT NULL,
    usuario character varying(80) NOT NULL,
    creado_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    modificado_en timestamp with time zone,
    CONSTRAINT chk_fg_hoja_pv_nombre CHECK ((btrim((nombre)::text) <> ''::text))
);

-- Talleres independientes que venden hojas.
CREATE TABLE public.fg_hoja_taller (
    id bigint NOT NULL,
    ruc character varying(11),
    razon_social character varying(250) NOT NULL,
    nombre_comercial character varying(250),
    activo boolean DEFAULT true NOT NULL,
    usuario character varying(80) NOT NULL,
    creado_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    modificado_en timestamp with time zone,
    CONSTRAINT chk_fg_hoja_taller_nombre CHECK ((btrim((razon_social)::text) <> ''::text)),
    CONSTRAINT chk_fg_hoja_taller_ruc CHECK (((ruc IS NULL) OR ((ruc)::text ~ '^[0-9]{11}$'::text)))
);

-- Hojas para venta: GNV, GLP y Conformidad, con su código DG y su producto fiscal.
CREATE TABLE public.fg_hoja_tipo (
    clave character varying(15) NOT NULL,
    codigo_dg character varying(5) NOT NULL,
    nombre character varying(60) NOT NULL,
    leyenda character varying(60) NOT NULL,
    producto_facturacion_id bigint,
    orden integer NOT NULL,
    usuario character varying(80),
    modificado_en timestamp with time zone
);

-- Venta de hojas: rango, taller, importe y estado.
CREATE TABLE public.fg_hoja_venta (
    id bigint NOT NULL,
    operacion_id bigint NOT NULL,
    planta_key character varying(20) NOT NULL,
    tipo character varying(15) NOT NULL,
    numero_desde bigint NOT NULL,
    numero_hasta bigint NOT NULL,
    ancho smallint NOT NULL,
    cantidad bigint GENERATED ALWAYS AS (((numero_hasta - numero_desde) + 1)) STORED,
    importe_total numeric(14,2) NOT NULL,
    taller_id bigint NOT NULL,
    taller_ruc character varying(11),
    taller_nombre character varying(250) NOT NULL,
    punto_venta_id bigint NOT NULL,
    punto_venta_nombre character varying(120) NOT NULL,
    punto_venta_telefono character varying(50),
    punto_venta_correo character varying(150),
    estado character varying(22) DEFAULT 'RESERVADA'::character varying NOT NULL,
    usuario character varying(80) NOT NULL,
    registrado_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT chk_fg_hoja_venta_estado CHECK (((estado)::text = ANY ((ARRAY['RESERVADA'::character varying, 'VENDIDA'::character varying, 'PENDIENTE_DEVOLUCION'::character varying, 'DEVUELTA'::character varying, 'LIBERADA'::character varying])::text[]))),
    CONSTRAINT chk_fg_hoja_venta_rango CHECK (((numero_desde >= 1) AND (numero_hasta >= numero_desde)))
);

-- Tramos de cada venta de hojas con el precio de su lote.
CREATE TABLE public.fg_hoja_venta_linea (
    operacion_detalle_id bigint NOT NULL,
    venta_id bigint NOT NULL,
    numero_desde bigint NOT NULL,
    numero_hasta bigint NOT NULL,
    precio_unitario numeric(12,2) NOT NULL,
    CONSTRAINT chk_fg_hoja_linea CHECK (((numero_hasta >= numero_desde) AND (precio_unitario > (0)::numeric)))
);

-- Movimientos de productos sin número de serie. Inmutable.
CREATE TABLE public.fg_inventario_cantidad_movimiento (
    id bigint NOT NULL,
    producto_inventariable_id bigint NOT NULL,
    planta_key character varying NOT NULL,
    tipo_movimiento character varying(20) NOT NULL,
    sentido character varying(10) NOT NULL,
    cantidad numeric(12,3) NOT NULL,
    operacion_detalle_id bigint,
    usuario character varying NOT NULL,
    referencia character varying(250),
    detalles jsonb DEFAULT '{}'::jsonb NOT NULL,
    fecha_creacion timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT fg_inventario_cantidad_movimiento_cantidad_check CHECK ((cantidad > (0)::numeric)),
    CONSTRAINT fg_inventario_cantidad_movimiento_sentido_check CHECK (((sentido)::text = ANY (ARRAY[('ENTRADA'::character varying)::text, ('SALIDA'::character varying)::text]))),
    CONSTRAINT fg_inventario_cantidad_movimiento_tipo_movimiento_check CHECK (((tipo_movimiento)::text = ANY (ARRAY[('INGRESO'::character varying)::text, ('VENTA'::character varying)::text, ('AJUSTE'::character varying)::text, ('DEVOLUCION'::character varying)::text]))),
    CONSTRAINT fg_inventario_cantidad_movimiento_tipo_sentido_ck CHECK (((((tipo_movimiento)::text = ANY (ARRAY[('INGRESO'::character varying)::text, ('DEVOLUCION'::character varying)::text])) AND ((sentido)::text = 'ENTRADA'::text)) OR (((tipo_movimiento)::text = 'VENTA'::text) AND ((sentido)::text = 'SALIDA'::text)) OR ((tipo_movimiento)::text = 'AJUSTE'::text)))
);

-- Productos con control de stock.
CREATE TABLE public.fg_producto_inventariable (
    id bigint NOT NULL,
    codigo character varying(60) NOT NULL,
    nombre character varying(200) NOT NULL,
    producto_facturacion_id bigint,
    control_stock boolean DEFAULT true NOT NULL,
    activo boolean DEFAULT true NOT NULL,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fecha_modificacion timestamp without time zone,
    tipo character varying(100) DEFAULT 'OTRO_PRODUCTO_FISICO'::character varying NOT NULL,
    codigo_autogenerable boolean DEFAULT false NOT NULL,
    CONSTRAINT ck_fg_producto_inventariable_codigo CHECK ((btrim((codigo)::text) <> ''::text)),
    CONSTRAINT ck_fg_producto_inventariable_nombre CHECK ((btrim((nombre)::text) <> ''::text))
);

-- Precio, stock y venta permitidos por sede.
CREATE TABLE public.fg_producto_inventariable_sede (
    id bigint NOT NULL,
    producto_inventariable_id bigint NOT NULL,
    planta_key character varying NOT NULL,
    precio numeric(14,2) NOT NULL,
    activo boolean DEFAULT true NOT NULL,
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fecha_modificacion timestamp without time zone,
    stock_permitido boolean DEFAULT false NOT NULL,
    venta_habilitada boolean DEFAULT false NOT NULL,
    producto_facturacion_id bigint,
    CONSTRAINT ck_fg_producto_inventariable_sede_precio CHECK ((precio > (0)::numeric))
);

END $faregas$;

-- ---- Correlativos, hojas y stickers ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

-- Movimientos del almacén central de correlativos.
CREATE TABLE public.fg_almacen_central_movimiento (
    id bigint NOT NULL,
    solicitud uuid NOT NULL,
    serie character varying(5) NOT NULL,
    tipo_certificado_clave character varying(30) NOT NULL,
    recurso character varying(12) NOT NULL,
    tipo character varying(15) NOT NULL,
    entrada bigint DEFAULT 0 NOT NULL,
    salida bigint DEFAULT 0 NOT NULL,
    saldo_anterior bigint NOT NULL,
    saldo_posterior bigint NOT NULL,
    numero_desde bigint,
    numero_hasta bigint,
    planta_destino character varying(20),
    anula_solicitud uuid,
    documento character varying(100),
    observacion character varying(500),
    usuario character varying(80) NOT NULL,
    registrado_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    rectificacion_id bigint,
    ciclo integer DEFAULT 1 NOT NULL,
    CONSTRAINT chk_fg_central_destino CHECK ((((tipo)::text = 'DISTRIBUCION'::text) = (planta_destino IS NOT NULL))),
    CONSTRAINT chk_fg_central_reversa CHECK (((((tipo)::text = ANY ((ARRAY['ANULACION'::character varying, 'DEVOLUCION'::character varying])::text[])) = (anula_solicitud IS NOT NULL)) AND ((anula_solicitud IS NULL) OR ((observacion IS NOT NULL) AND (btrim((observacion)::text) <> ''::text))))),
    CONSTRAINT chk_fg_central_sentido CHECK (
CASE
    WHEN ((tipo)::text = ANY ((ARRAY['RECEPCION'::character varying, 'DEVOLUCION'::character varying])::text[])) THEN ((entrada > 0) AND (salida = 0))
    ELSE ((salida > 0) AND (entrada = 0))
END),
    CONSTRAINT chk_fg_central_tipo CHECK (((tipo)::text = ANY ((ARRAY['RECEPCION'::character varying, 'DISTRIBUCION'::character varying, 'ANULACION'::character varying, 'DEVOLUCION'::character varying, 'RECTIFICACION'::character varying, 'REINICIO'::character varying])::text[]))),
    CONSTRAINT chk_fg_rect_central CHECK ((((tipo)::text <> 'RECTIFICACION'::text) OR ((rectificacion_id IS NOT NULL) AND ((recurso)::text = 'CORRELATIVO'::text) AND (observacion IS NOT NULL) AND (btrim((observacion)::text) <> ''::text)))),
    CONSTRAINT fg_almacen_central_movimiento_check1 CHECK ((saldo_posterior = ((saldo_anterior + entrada) - salida))),
    CONSTRAINT fg_almacen_central_movimiento_check5 CHECK (
CASE
    WHEN ((recurso)::text = 'CORRELATIVO'::text) THEN ((numero_desde IS NOT NULL) AND (numero_hasta IS NOT NULL) AND (numero_desde >= 1) AND (((numero_hasta - numero_desde) + 1) = (entrada + salida)))
    ELSE ((numero_desde IS NULL) AND (numero_hasta IS NULL))
END),
    CONSTRAINT fg_almacen_central_movimiento_entrada_check CHECK ((entrada >= 0)),
    CONSTRAINT fg_almacen_central_movimiento_recurso_check CHECK (((recurso)::text = ANY ((ARRAY['CORRELATIVO'::character varying, 'HOJA'::character varying, 'STICKER'::character varying])::text[]))),
    CONSTRAINT fg_almacen_central_movimiento_saldo_posterior_check CHECK ((saldo_posterior >= 0)),
    CONSTRAINT fg_almacen_central_movimiento_salida_check CHECK ((salida >= 0))
);

-- Saldos del almacén central.
CREATE TABLE public.fg_almacen_central_saldo (
    serie character varying(5) NOT NULL,
    recurso character varying(12) NOT NULL,
    saldo bigint DEFAULT 0 NOT NULL,
    CONSTRAINT fg_almacen_central_saldo_recurso_check CHECK (((recurso)::text = ANY ((ARRAY['CORRELATIVO'::character varying, 'HOJA'::character varying, 'STICKER'::character varying])::text[]))),
    CONSTRAINT fg_almacen_central_saldo_saldo_check CHECK ((saldo >= 0))
);

-- Rangos de números disponibles en el almacén central.
CREATE TABLE public.fg_almacen_central_tramo (
    id bigint NOT NULL,
    serie character varying(5) NOT NULL,
    numero_desde bigint NOT NULL,
    numero_hasta bigint NOT NULL,
    CONSTRAINT fg_almacen_central_tramo_check CHECK (((numero_desde >= 1) AND (numero_hasta >= numero_desde)))
);

-- Avisos de stock bajo y su entrega.
CREATE TABLE public.fg_correlativo_alerta (
    id bigint NOT NULL,
    clave character varying(80) NOT NULL,
    planta_key character varying(20) NOT NULL,
    serie character varying(5) NOT NULL,
    recurso character varying(12) NOT NULL,
    nivel character varying(5) NOT NULL,
    ciclo integer NOT NULL,
    disponibles bigint NOT NULL,
    estado character varying(10) DEFAULT 'PENDIENTE'::character varying NOT NULL,
    intentos integer DEFAULT 0 NOT NULL,
    proximo_intento timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    ultimo_error character varying(80),
    notificacion_id bigint,
    creada_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    enviada_en timestamp with time zone,
    CONSTRAINT fg_correlativo_alerta_estado_check CHECK (((estado)::text = ANY ((ARRAY['PENDIENTE'::character varying, 'ENVIADA'::character varying, 'OBSOLETA'::character varying])::text[]))),
    CONSTRAINT fg_correlativo_alerta_nivel_check CHECK (((nivel)::text = ANY ((ARRAY['AMBAR'::character varying, 'ROJO'::character varying])::text[])))
);

-- Numeración del modelo inicial. Se conserva por compatibilidad.
CREATE TABLE public.fg_correlativo_certificado (
    id bigint NOT NULL,
    tipo_certificado_clave character varying(30) NOT NULL,
    nro_actual bigint DEFAULT 0 NOT NULL,
    activo boolean DEFAULT true NOT NULL,
    fecha_modificacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    planta_key character varying(20) NOT NULL,
    nro_inicio bigint NOT NULL,
    nro_maximo bigint NOT NULL,
    fecha_asignacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fecha_cierre timestamp without time zone,
    modalidad character varying(20) NOT NULL,
    CONSTRAINT chk_cierre CHECK (((activo = false) OR (fecha_cierre IS NULL))),
    CONSTRAINT chk_fg_correlativo_modalidad CHECK (((modalidad)::text = ANY (ARRAY[('INICIAL'::character varying)::text, ('ANUAL'::character varying)::text, ('UNICA'::character varying)::text]))),
    CONSTRAINT chk_nro_actual_max CHECK ((nro_actual <= nro_maximo)),
    CONSTRAINT chk_nro_actual_min CHECK ((nro_actual >= (nro_inicio - 1))),
    CONSTRAINT chk_nro_inicio CHECK ((nro_inicio > 0)),
    CONSTRAINT chk_nro_maximo CHECK ((nro_maximo >= nro_inicio))
);

-- Rangos de números DG recibidos por sede.
CREATE TABLE public.fg_correlativo_certificado_sede (
    id bigint NOT NULL,
    planta_key character varying NOT NULL,
    rango_inicio bigint NOT NULL,
    rango_fin bigint NOT NULL,
    numero_actual bigint NOT NULL,
    cantidad bigint GENERATED ALWAYS AS (((rango_fin - rango_inicio) + 1)) STORED,
    disponibles bigint GENERATED ALWAYS AS ((rango_fin - numero_actual)) STORED,
    estado character varying DEFAULT 'ACTIVO'::character varying NOT NULL,
    fecha_asignacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fecha_cierre timestamp without time zone,
    observacion character varying(500),
    fecha_creacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fecha_modificacion timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    tipo_certificado_clave character varying(30),
    codigo_dg character varying(2),
    fecha_recepcion date,
    responsable character varying(150),
    hojas integer,
    stickers integer,
    documento character varying(100),
    usuario_registro character varying(80),
    rango_origen_id bigint,
    archivado_en timestamp with time zone,
    archivado_por character varying(80),
    archivado_motivo character varying(500),
    ciclo integer DEFAULT 1 NOT NULL,
    CONSTRAINT chk_corr_sede_actual CHECK (((numero_actual >= (rango_inicio - 1)) AND (numero_actual <= rango_fin))),
    CONSTRAINT chk_corr_sede_agotado_coherente CHECK ((((estado)::text <> 'AGOTADO'::text) OR (numero_actual >= rango_fin))),
    CONSTRAINT chk_corr_sede_agotado_sin_cierre CHECK ((((estado)::text <> 'AGOTADO'::text) OR (fecha_cierre IS NULL))),
    CONSTRAINT chk_corr_sede_anulado CHECK ((((estado)::text <> 'ANULADO'::text) OR (fecha_cierre IS NOT NULL))),
    CONSTRAINT chk_corr_sede_archivado CHECK ((((archivado_en IS NULL) AND (archivado_por IS NULL) AND (archivado_motivo IS NULL)) OR ((archivado_en IS NOT NULL) AND (archivado_por IS NOT NULL) AND (archivado_motivo IS NOT NULL) AND (btrim((archivado_motivo)::text) <> ''::text) AND ((estado)::text = ANY ((ARRAY['AGOTADO'::character varying, 'CERRADO'::character varying, 'ANULADO'::character varying])::text[]))))),
    CONSTRAINT chk_corr_sede_cantidad_minima CHECK ((((rango_fin - rango_inicio) + 1) >= 1)),
    CONSTRAINT chk_corr_sede_cierre CHECK ((((estado)::text <> 'CERRADO'::text) OR (fecha_cierre IS NOT NULL))),
    CONSTRAINT chk_corr_sede_desde CHECK ((rango_inicio > 0)),
    CONSTRAINT chk_corr_sede_estado_serie CHECK ((((codigo_dg IS NULL) AND ((estado)::text = ANY ((ARRAY['ACTIVO'::character varying, 'AGOTADO'::character varying, 'CERRADO'::character varying])::text[]))) OR ((codigo_dg IS NOT NULL) AND ((estado)::text = ANY ((ARRAY['VIGENTE'::character varying, 'AGOTADO'::character varying, 'CERRADO'::character varying, 'ANULADO'::character varying])::text[]))))),
    CONSTRAINT chk_corr_sede_fisicos CHECK (((hojas >= 0) AND (stickers >= 0))),
    CONSTRAINT chk_corr_sede_hasta CHECK ((rango_fin >= rango_inicio)),
    CONSTRAINT chk_corr_sede_recepcion CHECK (((codigo_dg IS NULL) OR ((fecha_recepcion IS NOT NULL) AND (btrim((responsable)::text) <> ''::text) AND (usuario_registro IS NOT NULL)))),
    CONSTRAINT chk_corr_sede_tipo_completo CHECK (((codigo_dg IS NULL) = (tipo_certificado_clave IS NULL)))
);

-- Ciclos de numeración de cada código DG.
CREATE TABLE public.fg_correlativo_ciclo (
    serie character varying(5) NOT NULL,
    numero integer NOT NULL,
    estado character varying(8) DEFAULT 'ACTIVO'::character varying NOT NULL,
    reinicio_id bigint,
    abierto_por character varying(80) NOT NULL,
    abierto_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    cerrado_por character varying(80),
    cerrado_en timestamp with time zone,
    CONSTRAINT chk_fg_corr_ciclo_cierre CHECK ((((estado)::text = 'CERRADO'::text) = ((cerrado_en IS NOT NULL) AND (cerrado_por IS NOT NULL)))),
    CONSTRAINT chk_fg_corr_ciclo_estado CHECK (((estado)::text = ANY ((ARRAY['ACTIVO'::character varying, 'CERRADO'::character varying])::text[]))),
    CONSTRAINT chk_fg_corr_ciclo_numero CHECK ((numero >= 1))
);

-- Materiales por conciliar tras un reemplazo.
CREATE TABLE public.fg_correlativo_material_pendiente (
    id bigint NOT NULL,
    reemplazo_id bigint NOT NULL,
    planta_key character varying(20) NOT NULL,
    codigo_dg character varying(5) NOT NULL,
    recurso character varying(12) NOT NULL,
    cantidad_prevista smallint,
    causa character varying(20) NOT NULL,
    usuario character varying(255) NOT NULL,
    registrado_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    cantidad_real smallint,
    movimiento_id bigint,
    conciliado_en timestamp with time zone,
    conciliado_por character varying(255),
    conciliado_motivo character varying(500),
    CONSTRAINT chk_fg_corr_material_conciliado CHECK ((((conciliado_en IS NULL) AND (conciliado_por IS NULL) AND (conciliado_motivo IS NULL) AND (cantidad_real IS NULL) AND (movimiento_id IS NULL)) OR ((conciliado_en IS NOT NULL) AND (conciliado_por IS NOT NULL) AND (cantidad_real IS NOT NULL) AND (conciliado_motivo IS NOT NULL) AND (btrim((conciliado_motivo)::text) <> ''::text)))),
    CONSTRAINT fg_correlativo_material_pendiente_cantidad_prevista_check CHECK ((cantidad_prevista > 0)),
    CONSTRAINT fg_correlativo_material_pendiente_cantidad_real_check CHECK (((cantidad_real >= 0) AND (cantidad_real <= 50))),
    CONSTRAINT fg_correlativo_material_pendiente_causa_check CHECK (((causa)::text = ANY ((ARRAY['SEDE_SIN_CONTROL'::character varying, 'SALDO_INSUFICIENTE'::character varying])::text[]))),
    CONSTRAINT fg_correlativo_material_pendiente_recurso_check CHECK (((recurso)::text = ANY ((ARRAY['HOJA'::character varying, 'STICKER'::character varying])::text[])))
);

-- Kardex por sede. Inmutable.
CREATE TABLE public.fg_correlativo_movimiento (
    id bigint NOT NULL,
    clave character varying(120) NOT NULL,
    planta_key character varying(20) NOT NULL,
    serie character varying(5) NOT NULL,
    recurso character varying(12) NOT NULL,
    tipo character varying(15) NOT NULL,
    entrada bigint DEFAULT 0 NOT NULL,
    salida bigint DEFAULT 0 NOT NULL,
    saldo_anterior bigint NOT NULL,
    saldo_posterior bigint NOT NULL,
    rango_id bigint,
    certificado_id bigint,
    numero_desde bigint,
    numero_hasta bigint,
    movimiento_origen_id bigint,
    documento character varying(100),
    motivo character varying(500),
    usuario character varying(80) NOT NULL,
    registrado_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    reemplazo_id bigint,
    rectificacion_id bigint,
    ciclo integer DEFAULT 1 NOT NULL,
    CONSTRAINT chk_fg_corr_mov_rectificacion CHECK ((((tipo)::text <> 'RECTIFICACION'::text) OR ((rectificacion_id IS NOT NULL) AND ((recurso)::text = 'CORRELATIVO'::text) AND (salida > 0) AND (rango_id IS NOT NULL) AND (motivo IS NOT NULL) AND (btrim((motivo)::text) <> ''::text)))),
    CONSTRAINT chk_fg_corr_mov_tipo CHECK (((tipo)::text = ANY ((ARRAY['RECEPCION'::character varying, 'SALDO_INICIAL'::character varying, 'CONSUMO'::character varying, 'ANULACION'::character varying, 'AJUSTE'::character varying, 'PERDIDA'::character varying, 'DETERIORO'::character varying, 'INUTILIZACION'::character varying, 'CIERRE'::character varying, 'COMPENSACION'::character varying, 'RECTIFICACION'::character varying])::text[]))),
    CONSTRAINT fg_correlativo_movimiento_check CHECK (((saldo_posterior = ((saldo_anterior + entrada) - salida)) AND (saldo_posterior >= 0))),
    CONSTRAINT fg_correlativo_movimiento_check1 CHECK (((entrada = 0) OR (salida = 0))),
    CONSTRAINT fg_correlativo_movimiento_check2 CHECK ((((entrada + salida) > 0) OR ((tipo)::text = 'ANULACION'::text))),
    CONSTRAINT fg_correlativo_movimiento_check3 CHECK ((((tipo)::text <> ALL ((ARRAY['AJUSTE'::character varying, 'PERDIDA'::character varying, 'DETERIORO'::character varying, 'INUTILIZACION'::character varying, 'COMPENSACION'::character varying])::text[])) OR (btrim((motivo)::text) <> ''::text))),
    CONSTRAINT fg_correlativo_movimiento_check4 CHECK ((((tipo)::text <> 'COMPENSACION'::text) OR (movimiento_origen_id IS NOT NULL))),
    CONSTRAINT fg_correlativo_movimiento_entrada_check CHECK ((entrada >= 0)),
    CONSTRAINT fg_correlativo_movimiento_recurso_check CHECK (((recurso)::text = ANY ((ARRAY['CORRELATIVO'::character varying, 'HOJA'::character varying, 'STICKER'::character varying])::text[]))),
    CONSTRAINT fg_correlativo_movimiento_salida_check CHECK ((salida >= 0))
);

-- Números perdidos o anulados.
CREATE TABLE public.fg_correlativo_numero_inutilizado (
    id bigint NOT NULL,
    rango_id bigint NOT NULL,
    serie character varying(5) NOT NULL,
    numero bigint NOT NULL,
    movimiento_id bigint NOT NULL,
    compensado_por_id bigint,
    ciclo integer DEFAULT 1 NOT NULL
);

-- Rectificaciones de rangos mal registrados: original, corregido, motivo y estado.
CREATE TABLE public.fg_correlativo_rectificacion (
    id bigint NOT NULL,
    idempotencia uuid NOT NULL,
    serie character varying(5) NOT NULL,
    tipo_certificado_clave character varying(30) NOT NULL,
    original_desde bigint NOT NULL,
    original_hasta bigint NOT NULL,
    nuevo_desde bigint NOT NULL,
    nuevo_hasta bigint NOT NULL,
    destino character varying(12) NOT NULL,
    motivo character varying(500) NOT NULL,
    estado character varying(12) DEFAULT 'EN_PROCESO'::character varying NOT NULL,
    vista_previa jsonb NOT NULL,
    error_codigo character varying(80),
    error_mensaje character varying(1000),
    proceso_token uuid,
    proceso_hasta timestamp with time zone,
    usuario character varying(80) NOT NULL,
    creada_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    actualizada_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    completada_por character varying(80),
    completada_en timestamp with time zone,
    CONSTRAINT chk_fg_corr_rect_cierre CHECK ((((estado)::text = 'COMPLETADA'::text) = ((completada_en IS NOT NULL) AND (completada_por IS NOT NULL)))),
    CONSTRAINT chk_fg_corr_rect_destino CHECK ((((destino)::text = 'CENTRAL'::text) OR (((destino)::text = 'MISMAS_SEDES'::text) AND ((nuevo_hasta - nuevo_desde) = (original_hasta - original_desde))))),
    CONSTRAINT chk_fg_corr_rect_distinto CHECK (((nuevo_desde <> original_desde) OR (nuevo_hasta <> original_hasta))),
    CONSTRAINT chk_fg_corr_rect_estado CHECK (((estado)::text = ANY ((ARRAY['EN_PROCESO'::character varying, 'COMPLETADA'::character varying])::text[]))),
    CONSTRAINT chk_fg_corr_rect_motivo CHECK ((btrim((motivo)::text) <> ''::text)),
    CONSTRAINT chk_fg_corr_rect_nuevo CHECK (((nuevo_desde >= 1) AND (nuevo_hasta >= nuevo_desde))),
    CONSTRAINT chk_fg_corr_rect_original CHECK (((original_desde >= 1) AND (original_hasta >= original_desde)))
);

-- Certificados y comprobantes de cada rectificación y lo que falta resolver.
CREATE TABLE public.fg_correlativo_rectificacion_documento (
    id bigint NOT NULL,
    rectificacion_id bigint NOT NULL,
    certificado_id bigint NOT NULL,
    numero_certificado character varying(100) NOT NULL,
    planta_key character varying(20) NOT NULL,
    facturacion_id bigint,
    nro_comprobante character varying(100),
    via character varying(15) NOT NULL,
    estado character varying(22) DEFAULT 'PENDIENTE'::character varying NOT NULL,
    solicitud_id bigint,
    ciclo integer DEFAULT 1 NOT NULL,
    intentos integer DEFAULT 0 NOT NULL,
    codigo character varying(80),
    mensaje character varying(1000),
    respuesta jsonb,
    actualizado_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    resuelto_en timestamp with time zone,
    CONSTRAINT chk_fg_corr_rect_doc_estado CHECK (((estado)::text = ANY ((ARRAY['PENDIENTE'::character varying, 'EN_PROCESO'::character varying, 'RESUELTO'::character varying, 'ERROR'::character varying, 'REQUIERE_INTERVENCION'::character varying])::text[]))),
    CONSTRAINT chk_fg_corr_rect_doc_resuelto CHECK ((((estado)::text = 'RESUELTO'::text) = (resuelto_en IS NOT NULL))),
    CONSTRAINT chk_fg_corr_rect_doc_via CHECK (((via)::text = ANY ((ARRAY['NINGUNA'::character varying, 'ANULACION'::character varying, 'NOTA_CREDITO'::character varying, 'MANUAL'::character varying])::text[])))
);

-- Historial de cada rectificación. No se edita.
CREATE TABLE public.fg_correlativo_rectificacion_evento (
    id bigint NOT NULL,
    rectificacion_id bigint NOT NULL,
    documento_id bigint,
    evento character varying(40) NOT NULL,
    detalle character varying(1000),
    datos jsonb,
    usuario character varying(80) NOT NULL,
    registrado_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

-- Parte de cada rango rectificado que estaba en el central o en una sede.
CREATE TABLE public.fg_correlativo_rectificacion_tramo (
    id bigint NOT NULL,
    rectificacion_id bigint NOT NULL,
    planta_key character varying(20),
    rango_id bigint,
    numero_desde bigint NOT NULL,
    numero_hasta bigint NOT NULL,
    consumidos bigint NOT NULL,
    retirados bigint NOT NULL,
    nuevo_rango_id bigint,
    CONSTRAINT chk_fg_corr_rect_tramo_cantidades CHECK (((consumidos >= 0) AND (retirados >= 0) AND ((consumidos + retirados) <= ((numero_hasta - numero_desde) + 1)))),
    CONSTRAINT chk_fg_corr_rect_tramo_lugar CHECK (((planta_key IS NULL) = (rango_id IS NULL))),
    CONSTRAINT chk_fg_corr_rect_tramo_numeros CHECK (((numero_desde >= 1) AND (numero_hasta >= numero_desde)))
);

-- Reinicios de numeración: quién, cuándo, motivo y resumen. Inmutable.
CREATE TABLE public.fg_correlativo_reinicio (
    id bigint NOT NULL,
    idempotencia uuid NOT NULL,
    series text[] NOT NULL,
    motivo character varying(500) NOT NULL,
    usuario character varying(80) NOT NULL,
    perfil character varying(100),
    antes jsonb NOT NULL,
    despues jsonb NOT NULL,
    resultado character varying(20) DEFAULT 'COMPLETADO'::character varying NOT NULL,
    registrado_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT chk_fg_corr_reinicio CHECK (((btrim((motivo)::text) <> ''::text) AND (cardinality(series) > 0)))
);

-- Números y materiales reservados durante la emisión.
CREATE TABLE public.fg_correlativo_reserva (
    id bigint NOT NULL,
    certificado_id bigint NOT NULL,
    planta_key character varying(20) NOT NULL,
    serie character varying(5) NOT NULL,
    estado character varying(10) NOT NULL,
    hojas smallint,
    stickers smallint,
    origen character varying(15) NOT NULL,
    motivo character varying(200),
    usuario character varying(80) NOT NULL,
    creada_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    actualizada_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    duplicado_id bigint,
    CONSTRAINT fg_correlativo_reserva_estado_check CHECK (((estado)::text = ANY ((ARRAY['ACTIVA'::character varying, 'PENDIENTE'::character varying, 'CONSUMIDA'::character varying, 'LIBERADA'::character varying])::text[]))),
    CONSTRAINT fg_correlativo_reserva_hojas_check CHECK ((hojas >= 0)),
    CONSTRAINT fg_correlativo_reserva_stickers_check CHECK ((stickers >= 0))
);

-- Saldo de números, hojas y stickers por sede.
CREATE TABLE public.fg_correlativo_saldo (
    planta_key character varying(20) NOT NULL,
    serie character varying(5) NOT NULL,
    recurso character varying(12) NOT NULL,
    saldo bigint DEFAULT 0 NOT NULL,
    ciclo integer DEFAULT 0 NOT NULL,
    nivel_alertado character varying(5) DEFAULT 'VERDE'::character varying NOT NULL,
    CONSTRAINT fg_correlativo_saldo_nivel_alertado_check CHECK (((nivel_alertado)::text = ANY ((ARRAY['VERDE'::character varying, 'AMBAR'::character varying, 'ROJO'::character varying])::text[]))),
    CONSTRAINT fg_correlativo_saldo_recurso_check CHECK (((recurso)::text = ANY ((ARRAY['CORRELATIVO'::character varying, 'HOJA'::character varying, 'STICKER'::character varying])::text[]))),
    CONSTRAINT fg_correlativo_saldo_saldo_check CHECK ((saldo >= 0))
);

-- Modo de control de correlativos en cada sede.
CREATE TABLE public.fg_correlativo_sede_config (
    planta_key character varying(20) NOT NULL,
    modo character varying(12) NOT NULL,
    activaciones integer DEFAULT 1 NOT NULL,
    motivo character varying(500) NOT NULL,
    usuario character varying(80) NOT NULL,
    modificado_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT fg_correlativo_sede_config_modo_check CHECK (((modo)::text = ANY ((ARRAY['HISTORICO'::character varying, 'POR_TIPO'::character varying])::text[])))
);

-- Hojas y stickers que consume cada tipo de certificado.
CREATE TABLE public.fg_correlativo_tipo_config (
    tipo_certificado_clave character varying(30) NOT NULL,
    hojas_por_certificado smallint,
    stickers_por_certificado smallint,
    hojas_obligatorio boolean DEFAULT false NOT NULL,
    stickers_obligatorio boolean DEFAULT false NOT NULL,
    usuario character varying(80) NOT NULL,
    modificado_en timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT fg_correlativo_tipo_config_check CHECK (((NOT hojas_obligatorio) OR (hojas_por_certificado IS NOT NULL))),
    CONSTRAINT fg_correlativo_tipo_config_check1 CHECK (((NOT stickers_obligatorio) OR (stickers_por_certificado IS NOT NULL))),
    CONSTRAINT fg_correlativo_tipo_config_hojas_por_certificado_check CHECK (((hojas_por_certificado >= 0) AND (hojas_por_certificado <= 50))),
    CONSTRAINT fg_correlativo_tipo_config_stickers_por_certificado_check CHECK (((stickers_por_certificado >= 0) AND (stickers_por_certificado <= 50)))
);

END $faregas$;

-- ---- Auditoría y notificaciones ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

-- Registro de accesos y acciones de los usuarios.
CREATE TABLE public.fg_auditoria_acceso (
    id bigint NOT NULL,
    username character varying(255),
    evento character varying(100) NOT NULL,
    exitoso boolean NOT NULL,
    mensaje text,
    planta_key character varying(20),
    ip_direccion character varying(45),
    user_agent character varying(1000),
    fecha_evento timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    categoria character varying(50) DEFAULT 'ACCESO'::character varying NOT NULL,
    entidad character varying(50),
    entidad_id bigint,
    certificado_id bigint,
    numero_certificado character varying(80),
    placa character varying(20),
    tipo_certificado character varying(50),
    paso character varying(50),
    datos jsonb,
    perfil character varying(50),
    usuario_id bigint,
    modulo character varying(50),
    resultado character varying(20) DEFAULT 'EXITO'::character varying NOT NULL,
    motivo_error text,
    documento_referencia character varying(100),
    es_automatico boolean DEFAULT false NOT NULL,
    correlacion_id character varying(100),
    datos_previos jsonb,
    datos_nuevos jsonb
);

-- Cambios de configuración.
CREATE TABLE public.fg_auditoria_config (
    id bigint NOT NULL,
    username character varying(255) NOT NULL,
    entidad character varying(50) NOT NULL,
    accion character varying(50) NOT NULL,
    identificador character varying(100) NOT NULL,
    detalles jsonb,
    planta_key character varying(20),
    fecha timestamp with time zone DEFAULT now() NOT NULL,
    ip_direccion character varying(50)
);

-- Avisos del sistema.
CREATE TABLE public.fg_notificacion (
    id bigint NOT NULL,
    evento_clave character varying(80) NOT NULL,
    tipo character varying(40) NOT NULL,
    titulo character varying(160) NOT NULL,
    mensaje character varying(500) NOT NULL,
    planta_key character varying(80),
    empresa_key character varying(80),
    entidad_tipo character varying(60),
    entidad_id bigint,
    destino_navegacion character varying(200),
    fecha_creacion timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    creado_por character varying(80)
);

-- Usuarios que reciben cada aviso y su lectura.
CREATE TABLE public.fg_notificacion_destinatario (
    id bigint NOT NULL,
    notificacion_id bigint NOT NULL,
    usuario_id character varying(80) NOT NULL,
    leida boolean DEFAULT false NOT NULL,
    fecha_lectura timestamp with time zone
);

END $faregas$;

-- ====================================================================================================
-- 6. NUMERACIÓN AUTOMÁTICA
-- ====================================================================================================

DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

ALTER TABLE public.fg_almacen_central_movimiento ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY ( SEQUENCE NAME public.fg_almacen_central_movimiento_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_almacen_central_tramo ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY ( SEQUENCE NAME public.fg_almacen_central_tramo_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_categoria_servicio ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY ( SEQUENCE NAME public.fg_categoria_servicio_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_certificado_duplicado ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY ( SEQUENCE NAME public.fg_certificado_duplicado_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_certificado_esquela_documento ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY ( SEQUENCE NAME public.fg_certificado_esquela_documento_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_certificado_esquela ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY ( SEQUENCE NAME public.fg_certificado_esquela_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_certificado_reemplazo ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY ( SEQUENCE NAME public.fg_certificado_reemplazo_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_chip_almacen_central ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY ( SEQUENCE NAME public.fg_chip_almacen_central_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_chip_codigo_reserva ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY ( SEQUENCE NAME public.fg_chip_codigo_reserva_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_chip ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY ( SEQUENCE NAME public.fg_chip_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_chip_movimiento ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY ( SEQUENCE NAME public.fg_chip_movimiento_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_correlativo_alerta ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY ( SEQUENCE NAME public.fg_correlativo_alerta_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_correlativo_material_pendiente ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY ( SEQUENCE NAME public.fg_correlativo_material_pendiente_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_correlativo_movimiento ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY ( SEQUENCE NAME public.fg_correlativo_movimiento_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_correlativo_numero_inutilizado ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY ( SEQUENCE NAME public.fg_correlativo_numero_inutilizado_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_correlativo_rectificacion_documento ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY ( SEQUENCE NAME public.fg_correlativo_rectificacion_documento_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_correlativo_rectificacion_evento ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY ( SEQUENCE NAME public.fg_correlativo_rectificacion_evento_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_correlativo_rectificacion ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY ( SEQUENCE NAME public.fg_correlativo_rectificacion_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_correlativo_rectificacion_tramo ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY ( SEQUENCE NAME public.fg_correlativo_rectificacion_tramo_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_correlativo_reinicio ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY ( SEQUENCE NAME public.fg_correlativo_reinicio_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_correlativo_reserva ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY ( SEQUENCE NAME public.fg_correlativo_reserva_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_cuenta_bancaria_rotacion ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY ( SEQUENCE NAME public.fg_cuenta_bancaria_rotacion_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_documento_anulacion ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY ( SEQUENCE NAME public.fg_documento_anulacion_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_documento_electronico_operacion ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY ( SEQUENCE NAME public.fg_documento_electronico_operacion_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_empresa_facturador ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY ( SEQUENCE NAME public.fg_empresa_facturador_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_facturacion_cuota ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY ( SEQUENCE NAME public.fg_facturacion_cuota_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_facturacion ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY ( SEQUENCE NAME public.fg_facturacion_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_facturacion_intento ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY ( SEQUENCE NAME public.fg_facturacion_intento_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_hoja_ingreso ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY ( SEQUENCE NAME public.fg_hoja_ingreso_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_hoja_movimiento ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY ( SEQUENCE NAME public.fg_hoja_movimiento_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_hoja_punto_venta ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY ( SEQUENCE NAME public.fg_hoja_punto_venta_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_hoja_taller ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY ( SEQUENCE NAME public.fg_hoja_taller_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_hoja_venta ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY ( SEQUENCE NAME public.fg_hoja_venta_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_inventario_cantidad_movimiento ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY ( SEQUENCE NAME public.fg_inventario_cantidad_movimiento_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_nota_credito_trabajo ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY ( SEQUENCE NAME public.fg_nota_credito_trabajo_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_orden_pago ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY ( SEQUENCE NAME public.fg_orden_pago_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_pago ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY ( SEQUENCE NAME public.fg_pago_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_producto_facturacion ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY ( SEQUENCE NAME public.fg_producto_facturacion_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_producto_inventariable ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY ( SEQUENCE NAME public.fg_producto_inventariable_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_producto_inventariable_sede ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY ( SEQUENCE NAME public.fg_producto_inventariable_sede_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_serie_comprobante ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY ( SEQUENCE NAME public.fg_serie_comprobante_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_solicitud_operacion_evento ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY ( SEQUENCE NAME public.fg_solicitud_operacion_evento_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_solicitud_operacion ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY ( SEQUENCE NAME public.fg_solicitud_operacion_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER TABLE public.fg_vehiculo ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY ( SEQUENCE NAME public.fg_vehiculo_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1 );

ALTER SEQUENCE public.fg_auditoria_acceso_id_seq OWNED BY public.fg_auditoria_acceso.id;

ALTER SEQUENCE public.fg_auditoria_config_id_seq OWNED BY public.fg_auditoria_config.id;

ALTER SEQUENCE public.fg_certificado_formato_id_seq OWNED BY public.fg_certificado_formato.id;

ALTER SEQUENCE public.fg_certificado_formato_version_id_seq OWNED BY public.fg_certificado_formato_version.id;

ALTER SEQUENCE public.fg_certificado_glp_componente_id_seq OWNED BY public.fg_certificado_glp_componente.id;

ALTER SEQUENCE public.fg_certificado_glp_verificacion_id_seq OWNED BY public.fg_certificado_glp_verificacion.id;

ALTER SEQUENCE public.fg_certificado_gnv_componente_id_seq OWNED BY public.fg_certificado_gnv_componente.id;

ALTER SEQUENCE public.fg_certificado_gnv_verificacion_id_seq OWNED BY public.fg_certificado_gnv_verificacion.id;

ALTER SEQUENCE public.fg_certificado_id_seq OWNED BY public.fg_certificado.id;

ALTER SEQUENCE public.fg_certificado_titular_id_seq OWNED BY public.fg_certificado_titular.id;

ALTER SEQUENCE public.fg_certificado_version_id_seq OWNED BY public.fg_certificado_version.id;

ALTER SEQUENCE public.fg_cliente_id_seq OWNED BY public.fg_cliente.id;

ALTER SEQUENCE public.fg_correlativo_certificado_id_seq OWNED BY public.fg_correlativo_certificado.id;

ALTER SEQUENCE public.fg_correlativo_certificado_sede_id_seq OWNED BY public.fg_correlativo_certificado_sede.id;

ALTER SEQUENCE public.fg_credencial_custodia_id_seq OWNED BY public.fg_credencial_custodia.id;

ALTER SEQUENCE public.fg_credito_id_seq OWNED BY public.fg_credito.id;

ALTER SEQUENCE public.fg_debito_id_seq OWNED BY public.fg_debito.id;

ALTER SEQUENCE public.fg_descuento_id_seq OWNED BY public.fg_descuento.id;

ALTER SEQUENCE public.fg_descuentocliente_id_seq OWNED BY public.fg_descuentocliente.id;

ALTER SEQUENCE public.fg_descuentocomprobante_id_seq OWNED BY public.fg_descuentocomprobante.id;

ALTER SEQUENCE public.fg_descuentodetalle_id_seq OWNED BY public.fg_descuentodetalle.id;

ALTER SEQUENCE public.fg_ejecutivo_id_seq OWNED BY public.fg_ejecutivo.id;

ALTER SEQUENCE public.fg_notificacion_destinatario_id_seq OWNED BY public.fg_notificacion_destinatario.id;

ALTER SEQUENCE public.fg_notificacion_id_seq OWNED BY public.fg_notificacion.id;

ALTER SEQUENCE public.fg_operacion_comercial_id_seq OWNED BY public.fg_operacion_comercial.id;

ALTER SEQUENCE public.fg_operacion_detalle_id_seq OWNED BY public.fg_operacion_detalle.id;

ALTER SEQUENCE public.fg_producto_sede_id_seq OWNED BY public.fg_producto_sede.id;

ALTER SEQUENCE public.fg_servicio_id_seq OWNED BY public.fg_servicio.id;

ALTER SEQUENCE public.fg_taller_autorizado_id_seq OWNED BY public.fg_taller_autorizado.id;

ALTER SEQUENCE public.fg_tarifa_id_seq OWNED BY public.fg_tarifa.id;

ALTER SEQUENCE public.fg_usuario_credencial_id_seq OWNED BY public.fg_usuario_credencial.id;

ALTER SEQUENCE public.fg_usuario_sesion_id_seq OWNED BY public.fg_usuario_sesion.id;

ALTER SEQUENCE public.fg_venta_detalle_id_seq OWNED BY public.fg_venta_detalle.id;

ALTER SEQUENCE public.fg_venta_id_seq OWNED BY public.fg_venta.id;

ALTER TABLE ONLY public.fg_auditoria_acceso ALTER COLUMN id SET DEFAULT nextval('public.fg_auditoria_acceso_id_seq'::regclass);

ALTER TABLE ONLY public.fg_auditoria_config ALTER COLUMN id SET DEFAULT nextval('public.fg_auditoria_config_id_seq'::regclass);

ALTER TABLE ONLY public.fg_certificado ALTER COLUMN id SET DEFAULT nextval('public.fg_certificado_id_seq'::regclass);

ALTER TABLE ONLY public.fg_certificado_formato ALTER COLUMN id SET DEFAULT nextval('public.fg_certificado_formato_id_seq'::regclass);

ALTER TABLE ONLY public.fg_certificado_formato_version ALTER COLUMN id SET DEFAULT nextval('public.fg_certificado_formato_version_id_seq'::regclass);

ALTER TABLE ONLY public.fg_certificado_glp_componente ALTER COLUMN id SET DEFAULT nextval('public.fg_certificado_glp_componente_id_seq'::regclass);

ALTER TABLE ONLY public.fg_certificado_glp_verificacion ALTER COLUMN id SET DEFAULT nextval('public.fg_certificado_glp_verificacion_id_seq'::regclass);

ALTER TABLE ONLY public.fg_certificado_gnv_componente ALTER COLUMN id SET DEFAULT nextval('public.fg_certificado_gnv_componente_id_seq'::regclass);

ALTER TABLE ONLY public.fg_certificado_gnv_verificacion ALTER COLUMN id SET DEFAULT nextval('public.fg_certificado_gnv_verificacion_id_seq'::regclass);

ALTER TABLE ONLY public.fg_certificado_titular ALTER COLUMN id SET DEFAULT nextval('public.fg_certificado_titular_id_seq'::regclass);

ALTER TABLE ONLY public.fg_certificado_version ALTER COLUMN id SET DEFAULT nextval('public.fg_certificado_version_id_seq'::regclass);

ALTER TABLE ONLY public.fg_cliente ALTER COLUMN id SET DEFAULT nextval('public.fg_cliente_id_seq'::regclass);

ALTER TABLE ONLY public.fg_correlativo_certificado ALTER COLUMN id SET DEFAULT nextval('public.fg_correlativo_certificado_id_seq'::regclass);

ALTER TABLE ONLY public.fg_correlativo_certificado_sede ALTER COLUMN id SET DEFAULT nextval('public.fg_correlativo_certificado_sede_id_seq'::regclass);

ALTER TABLE ONLY public.fg_credencial_custodia ALTER COLUMN id SET DEFAULT nextval('public.fg_credencial_custodia_id_seq'::regclass);

ALTER TABLE ONLY public.fg_credito ALTER COLUMN id SET DEFAULT nextval('public.fg_credito_id_seq'::regclass);

ALTER TABLE ONLY public.fg_debito ALTER COLUMN id SET DEFAULT nextval('public.fg_debito_id_seq'::regclass);

ALTER TABLE ONLY public.fg_descuento ALTER COLUMN id SET DEFAULT nextval('public.fg_descuento_id_seq'::regclass);

ALTER TABLE ONLY public.fg_descuentocliente ALTER COLUMN id SET DEFAULT nextval('public.fg_descuentocliente_id_seq'::regclass);

ALTER TABLE ONLY public.fg_descuentocomprobante ALTER COLUMN id SET DEFAULT nextval('public.fg_descuentocomprobante_id_seq'::regclass);

ALTER TABLE ONLY public.fg_descuentodetalle ALTER COLUMN id SET DEFAULT nextval('public.fg_descuentodetalle_id_seq'::regclass);

ALTER TABLE ONLY public.fg_ejecutivo ALTER COLUMN id SET DEFAULT nextval('public.fg_ejecutivo_id_seq'::regclass);

ALTER TABLE ONLY public.fg_notificacion ALTER COLUMN id SET DEFAULT nextval('public.fg_notificacion_id_seq'::regclass);

ALTER TABLE ONLY public.fg_notificacion_destinatario ALTER COLUMN id SET DEFAULT nextval('public.fg_notificacion_destinatario_id_seq'::regclass);

ALTER TABLE ONLY public.fg_operacion_comercial ALTER COLUMN id SET DEFAULT nextval('public.fg_operacion_comercial_id_seq'::regclass);

ALTER TABLE ONLY public.fg_operacion_detalle ALTER COLUMN id SET DEFAULT nextval('public.fg_operacion_detalle_id_seq'::regclass);

ALTER TABLE ONLY public.fg_producto_sede ALTER COLUMN id SET DEFAULT nextval('public.fg_producto_sede_id_seq'::regclass);

ALTER TABLE ONLY public.fg_servicio ALTER COLUMN id SET DEFAULT nextval('public.fg_servicio_id_seq'::regclass);

ALTER TABLE ONLY public.fg_taller_autorizado ALTER COLUMN id SET DEFAULT nextval('public.fg_taller_autorizado_id_seq'::regclass);

ALTER TABLE ONLY public.fg_tarifa ALTER COLUMN id SET DEFAULT nextval('public.fg_tarifa_id_seq'::regclass);

ALTER TABLE ONLY public.fg_usuario_credencial ALTER COLUMN id SET DEFAULT nextval('public.fg_usuario_credencial_id_seq'::regclass);

ALTER TABLE ONLY public.fg_usuario_sesion ALTER COLUMN id SET DEFAULT nextval('public.fg_usuario_sesion_id_seq'::regclass);

ALTER TABLE ONLY public.fg_venta ALTER COLUMN id SET DEFAULT nextval('public.fg_venta_id_seq'::regclass);

ALTER TABLE ONLY public.fg_venta_detalle ALTER COLUMN id SET DEFAULT nextval('public.fg_venta_detalle_id_seq'::regclass);

END $faregas$;

-- ====================================================================================================
-- 7. CLAVES PRIMARIAS, ÚNICAS Y DE EXCLUSIÓN
-- ====================================================================================================

-- ---- Usuarios, perfiles y permisos ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

ALTER TABLE ONLY public.fg_credencial_custodia ADD CONSTRAINT fg_credencial_custodia_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_credencial_custodia ADD CONSTRAINT fg_credencial_custodia_username_key UNIQUE (username);

ALTER TABLE ONLY public.fg_perfil ADD CONSTRAINT fg_perfil_pkey PRIMARY KEY (clave);

ALTER TABLE ONLY public.fg_perfil_planta ADD CONSTRAINT fg_perfil_planta_pkey PRIMARY KEY (perfil_clave, planta_key);

ALTER TABLE ONLY public.fg_permiso ADD CONSTRAINT fg_permiso_pkey PRIMARY KEY (clave);

ALTER TABLE ONLY public.fg_usuario_credencial ADD CONSTRAINT fg_usuario_credencial_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_usuario_credencial ADD CONSTRAINT fg_usuario_credencial_username_key UNIQUE (username);

ALTER TABLE ONLY public.fg_usuario_mfa ADD CONSTRAINT fg_usuario_mfa_pkey PRIMARY KEY (username);

ALTER TABLE ONLY public.fg_usuario_perfil ADD CONSTRAINT fg_usuario_perfil_pkey PRIMARY KEY (usuario_username);

ALTER TABLE ONLY public.fg_usuario ADD CONSTRAINT fg_usuario_pkey PRIMARY KEY (username);

ALTER TABLE ONLY public.fg_usuario_sesion ADD CONSTRAINT fg_usuario_sesion_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_usuario_sesion ADD CONSTRAINT fg_usuario_sesion_session_jti_key UNIQUE (session_jti);

ALTER TABLE ONLY public.fg_perfil_permiso ADD CONSTRAINT pk_fg_perfil_permiso PRIMARY KEY (perfil_clave, permiso_clave);

ALTER TABLE ONLY public.fg_usuario_planta ADD CONSTRAINT pk_fg_usuario_planta PRIMARY KEY (usuario_username, plantas_key);

ALTER TABLE ONLY public.fg_usuario_perfil ADD CONSTRAINT uq_fg_usuario_perfil_documento UNIQUE (tipo_documento_key, nro_documento);

END $faregas$;

-- ---- Empresas, sedes y configuración ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

ALTER TABLE ONLY public.fg_ejecutivo ADD CONSTRAINT fg_ejecutivo_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_empresa_facturador ADD CONSTRAINT fg_empresa_facturador_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_empresa ADD CONSTRAINT fg_empresa_pkey PRIMARY KEY (key);

ALTER TABLE ONLY public.fg_planta ADD CONSTRAINT fg_planta_pkey PRIMARY KEY (key);

ALTER TABLE ONLY public.fg_taller_autorizado ADD CONSTRAINT fg_taller_autorizado_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_empresa_facturador ADD CONSTRAINT uq_fg_empresa_facturador UNIQUE (empresa_key, proveedor, entorno);

ALTER TABLE ONLY public.fg_empresa_facturador ADD CONSTRAINT uq_fg_empresa_facturador_credencial UNIQUE (proveedor, entorno, credencial_clave);

END $faregas$;

-- ---- Clientes y vehículos ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

ALTER TABLE ONLY public.fg_cliente ADD CONSTRAINT fg_cliente_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_cliente ADD CONSTRAINT fg_cliente_tipo_documento_nro_documento_key UNIQUE (tipo_documento, nro_documento);

ALTER TABLE ONLY public.fg_vehiculo ADD CONSTRAINT fg_vehiculo_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_vehiculo ADD CONSTRAINT uq_fg_vehiculo_placa_normalizada UNIQUE (placa_normalizada);

END $faregas$;

-- ---- Servicios, productos y tarifas ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

ALTER TABLE ONLY public.fg_categoria_servicio ADD CONSTRAINT fg_categoria_servicio_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_producto_facturacion ADD CONSTRAINT fg_producto_facturacion_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_producto_sede ADD CONSTRAINT fg_producto_sede_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_servicio ADD CONSTRAINT fg_servicio_codigo_key UNIQUE (codigo);

ALTER TABLE ONLY public.fg_servicio ADD CONSTRAINT fg_servicio_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_tarifa ADD CONSTRAINT fg_tarifa_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_categoria_servicio ADD CONSTRAINT uk_fg_categoria_servicio_codigo UNIQUE (codigo);

ALTER TABLE ONLY public.fg_producto_facturacion ADD CONSTRAINT uk_fg_producto_facturacion_sku UNIQUE (codigo_sku);

ALTER TABLE ONLY public.fg_tarifa ADD CONSTRAINT uk_fg_tarifa_planta_codigo UNIQUE (planta_key, codigo);

ALTER TABLE ONLY public.fg_producto_sede ADD CONSTRAINT uq_fg_producto_sede UNIQUE (planta_key, producto_facturacion_id);

END $faregas$;

-- ---- Descuentos ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

ALTER TABLE ONLY public.fg_descuento ADD CONSTRAINT fg_descuento_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_descuentocliente ADD CONSTRAINT fg_descuentocliente_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_descuentocomprobante ADD CONSTRAINT fg_descuentocomprobante_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_descuentodetalle ADD CONSTRAINT fg_descuentodetalle_pkey PRIMARY KEY (id);

END $faregas$;

-- ---- Certificados ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

ALTER TABLE ONLY public.fg_certificado_conformidad ADD CONSTRAINT fg_certificado_conformidad_pkey PRIMARY KEY (certificado_id);

ALTER TABLE ONLY public.fg_certificado_formato ADD CONSTRAINT fg_certificado_formato_codigo_key UNIQUE (codigo);

ALTER TABLE ONLY public.fg_certificado_formato ADD CONSTRAINT fg_certificado_formato_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_certificado_formato_version ADD CONSTRAINT fg_certificado_formato_version_formato_id_version_key UNIQUE (formato_id, version);

ALTER TABLE ONLY public.fg_certificado_formato_version ADD CONSTRAINT fg_certificado_formato_version_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_certificado_glp_componente ADD CONSTRAINT fg_certificado_glp_componente_certificado_id_orden_key UNIQUE (certificado_id, orden);

ALTER TABLE ONLY public.fg_certificado_glp_componente ADD CONSTRAINT fg_certificado_glp_componente_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_certificado_glp ADD CONSTRAINT fg_certificado_glp_pkey PRIMARY KEY (certificado_id);

ALTER TABLE ONLY public.fg_certificado_glp_verificacion ADD CONSTRAINT fg_certificado_glp_verificacion_certificado_id_codigo_key UNIQUE (certificado_id, codigo);

ALTER TABLE ONLY public.fg_certificado_glp_verificacion ADD CONSTRAINT fg_certificado_glp_verificacion_certificado_id_orden_key UNIQUE (certificado_id, orden);

ALTER TABLE ONLY public.fg_certificado_glp_verificacion ADD CONSTRAINT fg_certificado_glp_verificacion_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_certificado_gnv_componente ADD CONSTRAINT fg_certificado_gnv_componente_certificado_id_orden_key UNIQUE (certificado_id, orden);

ALTER TABLE ONLY public.fg_certificado_gnv_componente ADD CONSTRAINT fg_certificado_gnv_componente_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_certificado_gnv ADD CONSTRAINT fg_certificado_gnv_pkey PRIMARY KEY (certificado_id);

ALTER TABLE ONLY public.fg_certificado_gnv_verificacion ADD CONSTRAINT fg_certificado_gnv_verificacion_certificado_id_codigo_key UNIQUE (certificado_id, codigo);

ALTER TABLE ONLY public.fg_certificado_gnv_verificacion ADD CONSTRAINT fg_certificado_gnv_verificacion_certificado_id_orden_key UNIQUE (certificado_id, orden);

ALTER TABLE ONLY public.fg_certificado_gnv_verificacion ADD CONSTRAINT fg_certificado_gnv_verificacion_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_certificado ADD CONSTRAINT fg_certificado_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_certificado_titular ADD CONSTRAINT fg_certificado_titular_certificado_id_orden_key UNIQUE (certificado_id, orden);

ALTER TABLE ONLY public.fg_certificado_titular ADD CONSTRAINT fg_certificado_titular_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_certificado_vehiculo ADD CONSTRAINT fg_certificado_vehiculo_pkey PRIMARY KEY (certificado_id);

ALTER TABLE ONLY public.fg_certificado_version ADD CONSTRAINT fg_certificado_version_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_tipo_certificado ADD CONSTRAINT fg_tipo_certificado_codigo_key UNIQUE (codigo);

ALTER TABLE ONLY public.fg_tipo_certificado ADD CONSTRAINT fg_tipo_certificado_pkey PRIMARY KEY (clave);

ALTER TABLE ONLY public.fg_certificado ADD CONSTRAINT uk_fg_cert_numero_ciclo UNIQUE (numero_certificado, ciclo_correlativo);

ALTER TABLE ONLY public.fg_certificado_version ADD CONSTRAINT uq_fg_certificado_version_num UNIQUE (certificado_id, numero_version);

END $faregas$;

-- ---- Rectificación, duplicado y esquela ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

ALTER TABLE ONLY public.fg_certificado_duplicado ADD CONSTRAINT fg_certificado_duplicado_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_certificado_esquela ADD CONSTRAINT fg_certificado_esquela_certificado_id_key UNIQUE (certificado_id);

ALTER TABLE ONLY public.fg_certificado_esquela_documento ADD CONSTRAINT fg_certificado_esquela_documento_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_certificado_esquela ADD CONSTRAINT fg_certificado_esquela_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_certificado_reemplazo ADD CONSTRAINT fg_certificado_reemplazo_duplicado_id_key UNIQUE (duplicado_id);

ALTER TABLE ONLY public.fg_certificado_reemplazo ADD CONSTRAINT fg_certificado_reemplazo_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_certificado_reemplazo ADD CONSTRAINT fg_certificado_reemplazo_version_nueva_id_key UNIQUE (version_nueva_id);

ALTER TABLE ONLY public.fg_solicitud_operacion_evento ADD CONSTRAINT fg_solicitud_operacion_evento_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_solicitud_operacion ADD CONSTRAINT fg_solicitud_operacion_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_certificado_reemplazo ADD CONSTRAINT uk_fg_cert_reemplazo_anterior_ciclo UNIQUE (numero_anterior, ciclo_anterior);

ALTER TABLE ONLY public.fg_certificado_reemplazo ADD CONSTRAINT uk_fg_cert_reemplazo_nuevo_ciclo UNIQUE (numero_nuevo, ciclo_nuevo);

ALTER TABLE ONLY public.fg_certificado_reemplazo ADD CONSTRAINT uk_fg_cert_reemplazo_orden UNIQUE (certificado_id, orden);

ALTER TABLE ONLY public.fg_certificado_duplicado ADD CONSTRAINT uq_fg_certificado_duplicado_facturacion UNIQUE (facturacion_id);

ALTER TABLE ONLY public.fg_certificado_duplicado ADD CONSTRAINT uq_fg_certificado_duplicado_operacion UNIQUE (operacion_id);

ALTER TABLE ONLY public.fg_solicitud_operacion ADD CONSTRAINT uq_fg_solicitud_idempotencia UNIQUE (usuario_solicitante, idempotencia_clave);

END $faregas$;

-- ---- Ventas, caja y pagos ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

ALTER TABLE ONLY public.fg_cuenta_bancaria ADD CONSTRAINT fg_cuenta_bancaria_pkey PRIMARY KEY (key);

ALTER TABLE ONLY public.fg_cuenta_bancaria_rotacion ADD CONSTRAINT fg_cuenta_bancaria_rotacion_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_operacion_comercial ADD CONSTRAINT fg_operacion_comercial_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_operacion_detalle_chip ADD CONSTRAINT fg_operacion_detalle_chip_chip_id_key UNIQUE (chip_id);

ALTER TABLE ONLY public.fg_operacion_detalle_chip ADD CONSTRAINT fg_operacion_detalle_chip_pkey PRIMARY KEY (operacion_detalle_id);

ALTER TABLE ONLY public.fg_operacion_detalle ADD CONSTRAINT fg_operacion_detalle_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_orden_pago ADD CONSTRAINT fg_orden_pago_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_pago_caja_corte ADD CONSTRAINT fg_pago_caja_corte_pkey PRIMARY KEY (unico);

ALTER TABLE ONLY public.fg_pago_confirmacion ADD CONSTRAINT fg_pago_confirmacion_pkey PRIMARY KEY (pago_id);

ALTER TABLE ONLY public.fg_pago_confirmacion_solicitud ADD CONSTRAINT fg_pago_confirmacion_solicitud_pkey PRIMARY KEY (certificado_id, id);

ALTER TABLE ONLY public.fg_pago_devolucion_detalle ADD CONSTRAINT fg_pago_devolucion_detalle_pkey PRIMARY KEY (devolucion_id, pago_id);

ALTER TABLE ONLY public.fg_pago_devolucion ADD CONSTRAINT fg_pago_devolucion_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_pago_devolucion ADD CONSTRAINT fg_pago_devolucion_planta_key_referencia_key UNIQUE (planta_key, referencia);

ALTER TABLE ONLY public.fg_pago ADD CONSTRAINT fg_pago_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_pago_preparacion ADD CONSTRAINT fg_pago_preparacion_pkey PRIMARY KEY (certificado_id);

ALTER TABLE ONLY public.fg_venta_detalle ADD CONSTRAINT fg_venta_detalle_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_venta ADD CONSTRAINT fg_venta_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_operacion_detalle ADD CONSTRAINT uq_fg_operacion_detalle_orden UNIQUE (operacion_id, orden);

ALTER TABLE ONLY public.fg_orden_pago ADD CONSTRAINT uq_fg_orden_pago_certificado UNIQUE (certificado_id);

END $faregas$;

-- ---- Facturación electrónica ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

ALTER TABLE ONLY public.fg_credito ADD CONSTRAINT fg_credito_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_debito ADD CONSTRAINT fg_debito_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_documento_anulacion ADD CONSTRAINT fg_documento_anulacion_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_documento_electronico_operacion ADD CONSTRAINT fg_documento_electronico_operacion_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_facturacion ADD CONSTRAINT fg_facturacion_certificado_id_key UNIQUE (certificado_id);

ALTER TABLE ONLY public.fg_facturacion_contingencia ADD CONSTRAINT fg_facturacion_contingencia_certificado_id_key UNIQUE (certificado_id);

ALTER TABLE ONLY public.fg_facturacion_contingencia ADD CONSTRAINT fg_facturacion_contingencia_pkey PRIMARY KEY (facturacion_id);

ALTER TABLE ONLY public.fg_facturacion_cuota ADD CONSTRAINT fg_facturacion_cuota_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_facturacion_intento ADD CONSTRAINT fg_facturacion_intento_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_facturacion ADD CONSTRAINT fg_facturacion_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_nota_credito_trabajo ADD CONSTRAINT fg_nota_credito_trabajo_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_serie_comprobante ADD CONSTRAINT fg_serie_comprobante_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_serie_comprobante ADD CONSTRAINT uk_fg_serie_comprobante_sede_tipo_serie UNIQUE (planta_key, tipo_comprobante, serie);

ALTER TABLE ONLY public.fg_documento_anulacion ADD CONSTRAINT uq_fg_anulacion_codigo UNIQUE (codigo_unico);

ALTER TABLE ONLY public.fg_facturacion_cuota ADD CONSTRAINT uq_fg_facturacion_cuota_numero UNIQUE (facturacion_id, numero_cuota);

ALTER TABLE ONLY public.fg_facturacion ADD CONSTRAINT uq_fg_facturacion_emisor_serie_numero UNIQUE (ruc_emisor, entorno_facturador, tipo_comprobante, serie, numero);

ALTER TABLE ONLY public.fg_facturacion_intento ADD CONSTRAINT uq_fg_facturacion_intento_numero UNIQUE (facturacion_id, numero_intento);

ALTER TABLE ONLY public.fg_nota_credito_trabajo ADD CONSTRAINT uq_fg_nota_credito_trabajo_solicitud UNIQUE (solicitud_id);

END $faregas$;

-- ---- Chips e inventario ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

ALTER TABLE ONLY public.fg_hoja_ingreso ADD CONSTRAINT excl_fg_hoja_ingreso EXCLUDE USING gist (tipo WITH =, int8range(numero_desde, numero_hasta, '[]'::text) WITH &&) WHERE (((estado)::text = 'ACTIVO'::text));

ALTER TABLE ONLY public.fg_certificado_chip ADD CONSTRAINT fg_certificado_chip_pkey PRIMARY KEY (certificado_id, chip_id);

ALTER TABLE ONLY public.fg_chip_almacen_central ADD CONSTRAINT fg_chip_almacen_central_anula_solicitud_key UNIQUE (anula_solicitud);

ALTER TABLE ONLY public.fg_chip_almacen_central ADD CONSTRAINT fg_chip_almacen_central_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_chip_almacen_central_saldo ADD CONSTRAINT fg_chip_almacen_central_saldo_pkey PRIMARY KEY (producto_inventariable_id);

ALTER TABLE ONLY public.fg_chip_almacen_central ADD CONSTRAINT fg_chip_almacen_central_solicitud_key UNIQUE (solicitud);

ALTER TABLE ONLY public.fg_chip_codigo_reserva ADD CONSTRAINT fg_chip_codigo_reserva_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_chip_inventario_pendiente ADD CONSTRAINT fg_chip_inventario_pendiente_pkey PRIMARY KEY (solicitud);

ALTER TABLE ONLY public.fg_chip_movimiento ADD CONSTRAINT fg_chip_movimiento_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_chip ADD CONSTRAINT fg_chip_numero_chip_key UNIQUE (numero_chip);

ALTER TABLE ONLY public.fg_chip ADD CONSTRAINT fg_chip_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_hoja_ingreso ADD CONSTRAINT fg_hoja_ingreso_idempotencia_key UNIQUE (idempotencia);

ALTER TABLE ONLY public.fg_hoja_ingreso ADD CONSTRAINT fg_hoja_ingreso_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_hoja_movimiento ADD CONSTRAINT fg_hoja_movimiento_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_hoja ADD CONSTRAINT fg_hoja_pkey PRIMARY KEY (tipo, numero);

ALTER TABLE ONLY public.fg_hoja_punto_venta ADD CONSTRAINT fg_hoja_punto_venta_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_hoja_taller ADD CONSTRAINT fg_hoja_taller_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_hoja_tipo ADD CONSTRAINT fg_hoja_tipo_codigo_dg_key UNIQUE (codigo_dg);

ALTER TABLE ONLY public.fg_hoja_tipo ADD CONSTRAINT fg_hoja_tipo_pkey PRIMARY KEY (clave);

ALTER TABLE ONLY public.fg_hoja_venta_linea ADD CONSTRAINT fg_hoja_venta_linea_pkey PRIMARY KEY (operacion_detalle_id);

ALTER TABLE ONLY public.fg_hoja_venta ADD CONSTRAINT fg_hoja_venta_operacion_id_key UNIQUE (operacion_id);

ALTER TABLE ONLY public.fg_hoja_venta ADD CONSTRAINT fg_hoja_venta_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_inventario_cantidad_movimiento ADD CONSTRAINT fg_inventario_cantidad_movimiento_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_inventario_cantidad_movimiento ADD CONSTRAINT fg_inventario_cantidad_movimiento_venta_uk UNIQUE (operacion_detalle_id);

ALTER TABLE ONLY public.fg_producto_inventariable ADD CONSTRAINT fg_producto_inventariable_codigo_key UNIQUE (codigo);

ALTER TABLE ONLY public.fg_producto_inventariable ADD CONSTRAINT fg_producto_inventariable_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_producto_inventariable_sede ADD CONSTRAINT fg_producto_inventariable_sede_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_hoja_venta_linea ADD CONSTRAINT uk_fg_hoja_linea UNIQUE (venta_id, numero_desde);

ALTER TABLE ONLY public.fg_certificado_chip ADD CONSTRAINT uq_fg_certificado_chip_chip UNIQUE (chip_id);

ALTER TABLE ONLY public.fg_chip_codigo_reserva ADD CONSTRAINT uq_fg_chip_codigo_reserva_numero UNIQUE (numero_chip);

ALTER TABLE ONLY public.fg_producto_inventariable_sede ADD CONSTRAINT uq_fg_producto_inventariable_sede UNIQUE (producto_inventariable_id, planta_key);

END $faregas$;

-- ---- Correlativos, hojas y stickers ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

ALTER TABLE ONLY public.fg_almacen_central_tramo ADD CONSTRAINT excl_fg_central_tramo EXCLUDE USING gist (serie WITH =, int8range(numero_desde, numero_hasta, '[]'::text) WITH &&);

ALTER TABLE ONLY public.fg_correlativo_certificado_sede ADD CONSTRAINT excl_fg_corr_dg_ciclo_numero EXCLUDE USING gist (codigo_dg WITH =, ciclo WITH =, int8range(rango_inicio, rango_fin, '[]'::text) WITH &&) WHERE (((codigo_dg IS NOT NULL) AND ((estado)::text <> 'ANULADO'::text)));

ALTER TABLE ONLY public.fg_correlativo_certificado_sede ADD CONSTRAINT excl_fg_corr_mixto_numero EXCLUDE USING gist (int8range(rango_inicio, rango_fin, '[]'::text) WITH &&) WHERE (((codigo_dg IS NULL) AND ((estado)::text = 'ACTIVO'::text)));

ALTER TABLE ONLY public.fg_correlativo_rectificacion ADD CONSTRAINT excl_fg_corr_rect_nuevo EXCLUDE USING gist (serie WITH =, int8range(nuevo_desde, nuevo_hasta, '[]'::text) WITH &&) WHERE (((estado)::text = 'EN_PROCESO'::text));

ALTER TABLE ONLY public.fg_correlativo_certificado ADD CONSTRAINT excl_fg_correlativo_rango EXCLUDE USING gist (tipo_certificado_clave WITH =, int8range(nro_inicio, nro_maximo, '[]'::text) WITH &&);

ALTER TABLE ONLY public.fg_almacen_central_movimiento ADD CONSTRAINT fg_almacen_central_movimiento_anula_solicitud_recurso_key UNIQUE (anula_solicitud, recurso);

ALTER TABLE ONLY public.fg_almacen_central_movimiento ADD CONSTRAINT fg_almacen_central_movimiento_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_almacen_central_movimiento ADD CONSTRAINT fg_almacen_central_movimiento_solicitud_recurso_key UNIQUE (solicitud, recurso);

ALTER TABLE ONLY public.fg_almacen_central_saldo ADD CONSTRAINT fg_almacen_central_saldo_pkey PRIMARY KEY (serie, recurso);

ALTER TABLE ONLY public.fg_almacen_central_tramo ADD CONSTRAINT fg_almacen_central_tramo_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_correlativo_alerta ADD CONSTRAINT fg_correlativo_alerta_clave_key UNIQUE (clave);

ALTER TABLE ONLY public.fg_correlativo_alerta ADD CONSTRAINT fg_correlativo_alerta_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_correlativo_certificado ADD CONSTRAINT fg_correlativo_certificado_hist_key UNIQUE (planta_key, tipo_certificado_clave, modalidad, nro_inicio, nro_maximo);

ALTER TABLE ONLY public.fg_correlativo_certificado ADD CONSTRAINT fg_correlativo_certificado_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_correlativo_certificado_sede ADD CONSTRAINT fg_correlativo_certificado_sede_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_correlativo_ciclo ADD CONSTRAINT fg_correlativo_ciclo_pkey PRIMARY KEY (serie, numero);

ALTER TABLE ONLY public.fg_correlativo_material_pendiente ADD CONSTRAINT fg_correlativo_material_pendiente_movimiento_id_key UNIQUE (movimiento_id);

ALTER TABLE ONLY public.fg_correlativo_material_pendiente ADD CONSTRAINT fg_correlativo_material_pendiente_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_correlativo_movimiento ADD CONSTRAINT fg_correlativo_movimiento_clave_key UNIQUE (clave);

ALTER TABLE ONLY public.fg_correlativo_movimiento ADD CONSTRAINT fg_correlativo_movimiento_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_correlativo_numero_inutilizado ADD CONSTRAINT fg_correlativo_numero_inutilizado_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_correlativo_rectificacion_documento ADD CONSTRAINT fg_correlativo_rectificacion_documento_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_correlativo_rectificacion_evento ADD CONSTRAINT fg_correlativo_rectificacion_evento_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_correlativo_rectificacion ADD CONSTRAINT fg_correlativo_rectificacion_idempotencia_key UNIQUE (idempotencia);

ALTER TABLE ONLY public.fg_correlativo_rectificacion ADD CONSTRAINT fg_correlativo_rectificacion_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_correlativo_rectificacion_tramo ADD CONSTRAINT fg_correlativo_rectificacion_tramo_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_correlativo_reinicio ADD CONSTRAINT fg_correlativo_reinicio_idempotencia_key UNIQUE (idempotencia);

ALTER TABLE ONLY public.fg_correlativo_reinicio ADD CONSTRAINT fg_correlativo_reinicio_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_correlativo_reserva ADD CONSTRAINT fg_correlativo_reserva_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_correlativo_saldo ADD CONSTRAINT fg_correlativo_saldo_pkey PRIMARY KEY (planta_key, serie, recurso);

ALTER TABLE ONLY public.fg_correlativo_sede_config ADD CONSTRAINT fg_correlativo_sede_config_pkey PRIMARY KEY (planta_key);

ALTER TABLE ONLY public.fg_correlativo_tipo_config ADD CONSTRAINT fg_correlativo_tipo_config_pkey PRIMARY KEY (tipo_certificado_clave);

ALTER TABLE ONLY public.fg_correlativo_material_pendiente ADD CONSTRAINT uk_fg_corr_material_reemplazo UNIQUE (reemplazo_id, recurso);

ALTER TABLE ONLY public.fg_correlativo_rectificacion_documento ADD CONSTRAINT uk_fg_corr_rect_doc UNIQUE (rectificacion_id, numero_certificado);

ALTER TABLE ONLY public.fg_correlativo_rectificacion_tramo ADD CONSTRAINT uk_fg_corr_rect_tramo UNIQUE (rectificacion_id, numero_desde);

END $faregas$;

-- ---- Auditoría y notificaciones ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

ALTER TABLE ONLY public.fg_auditoria_acceso ADD CONSTRAINT fg_auditoria_acceso_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_auditoria_config ADD CONSTRAINT fg_auditoria_config_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_notificacion_destinatario ADD CONSTRAINT fg_notificacion_destinatario_notificacion_id_usuario_id_key UNIQUE (notificacion_id, usuario_id);

ALTER TABLE ONLY public.fg_notificacion_destinatario ADD CONSTRAINT fg_notificacion_destinatario_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fg_notificacion ADD CONSTRAINT fg_notificacion_evento_clave_key UNIQUE (evento_clave);

ALTER TABLE ONLY public.fg_notificacion ADD CONSTRAINT fg_notificacion_pkey PRIMARY KEY (id);

END $faregas$;

-- ====================================================================================================
-- 8. RELACIONES ENTRE TABLAS
-- ====================================================================================================

-- ---- Usuarios, perfiles y permisos ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

ALTER TABLE ONLY public.fg_perfil_planta ADD CONSTRAINT fg_perfil_planta_perfil_clave_fkey FOREIGN KEY (perfil_clave) REFERENCES public.fg_perfil(clave) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_perfil_planta ADD CONSTRAINT fg_perfil_planta_planta_key_fkey FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key);

ALTER TABLE ONLY public.fg_credencial_custodia ADD CONSTRAINT fk_fg_credencial_custodia_user FOREIGN KEY (username) REFERENCES public.fg_usuario(username) ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_perfil_permiso ADD CONSTRAINT fk_fg_pp_perfil FOREIGN KEY (perfil_clave) REFERENCES public.fg_perfil(clave) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_perfil_permiso ADD CONSTRAINT fk_fg_pp_permiso FOREIGN KEY (permiso_clave) REFERENCES public.fg_permiso(clave);

ALTER TABLE ONLY public.fg_usuario_planta ADD CONSTRAINT fk_fg_up_planta FOREIGN KEY (plantas_key) REFERENCES public.fg_planta(key);

ALTER TABLE ONLY public.fg_usuario_planta ADD CONSTRAINT fk_fg_up_usuario FOREIGN KEY (usuario_username) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE;

ALTER TABLE ONLY public.fg_usuario_sesion ADD CONSTRAINT fk_fg_us_planta FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key);

ALTER TABLE ONLY public.fg_usuario_sesion ADD CONSTRAINT fk_fg_us_usuario FOREIGN KEY (usuario_username) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE;

ALTER TABLE ONLY public.fg_usuario_credencial ADD CONSTRAINT fk_fg_usuario_credencial_user FOREIGN KEY (username) REFERENCES public.fg_usuario(username) ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_usuario_mfa ADD CONSTRAINT fk_fg_usuario_mfa_user FOREIGN KEY (username) REFERENCES public.fg_usuario(username) ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_usuario ADD CONSTRAINT fk_fg_usuario_perfil FOREIGN KEY (perfil_id) REFERENCES public.fg_perfil(clave);

ALTER TABLE ONLY public.fg_usuario_perfil ADD CONSTRAINT fk_fg_usuario_perfil_usuario FOREIGN KEY (usuario_username) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_usuario ADD CONSTRAINT fk_fg_usuario_persona FOREIGN KEY (persona_nrodocumentoidentidad) REFERENCES public.persona(nrodocumentoidentidad) ON UPDATE CASCADE ON DELETE SET NULL;

END $faregas$;

-- ---- Empresas, sedes y configuración ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

ALTER TABLE ONLY public.fg_ejecutivo ADD CONSTRAINT fk_fg_ejecutivo_usu_crea FOREIGN KEY (usuario_creacion) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE;

ALTER TABLE ONLY public.fg_ejecutivo ADD CONSTRAINT fk_fg_ejecutivo_usu_mod FOREIGN KEY (usuario_modificacion) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE;

ALTER TABLE ONLY public.fg_ejecutivo ADD CONSTRAINT fk_fg_ejecutivo_usuario FOREIGN KEY (username) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE;

ALTER TABLE ONLY public.fg_empresa_facturador ADD CONSTRAINT fk_fg_empresa_facturador_empresa FOREIGN KEY (empresa_key) REFERENCES public.fg_empresa(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_planta ADD CONSTRAINT fk_fg_planta_empresa FOREIGN KEY (empresa_key) REFERENCES public.fg_empresa(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_taller_autorizado ADD CONSTRAINT fk_fg_taller_autorizado_planta FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key) ON UPDATE CASCADE ON DELETE RESTRICT;

END $faregas$;

-- ---- Clientes y vehículos ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

ALTER TABLE ONLY public.fg_vehiculo ADD CONSTRAINT fk_fg_vehiculo_certificado_origen FOREIGN KEY (certificado_origen_id) REFERENCES public.fg_certificado(id) ON UPDATE CASCADE ON DELETE SET NULL;

ALTER TABLE ONLY public.fg_vehiculo ADD CONSTRAINT fk_fg_vehiculo_usuario_creacion FOREIGN KEY (usuario_creacion) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE;

ALTER TABLE ONLY public.fg_vehiculo ADD CONSTRAINT fk_fg_vehiculo_usuario_modificacion FOREIGN KEY (usuario_modificacion) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE;

END $faregas$;

-- ---- Servicios, productos y tarifas ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

ALTER TABLE ONLY public.fg_servicio ADD CONSTRAINT fg_servicio_formato_id_fkey FOREIGN KEY (formato_id) REFERENCES public.fg_certificado_formato(id);

ALTER TABLE ONLY public.fg_servicio ADD CONSTRAINT fg_servicio_tipo_certificado_clave_fkey FOREIGN KEY (tipo_certificado_clave) REFERENCES public.fg_tipo_certificado(clave);

ALTER TABLE ONLY public.fg_producto_facturacion ADD CONSTRAINT fk_fg_producto_facturacion_categoria FOREIGN KEY (categoria_id) REFERENCES public.fg_categoria_servicio(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_producto_facturacion ADD CONSTRAINT fk_fg_producto_facturacion_chip FOREIGN KEY (producto_chip_id) REFERENCES public.fg_producto_inventariable(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_producto_sede ADD CONSTRAINT fk_fg_producto_sede_planta FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_producto_sede ADD CONSTRAINT fk_fg_producto_sede_producto FOREIGN KEY (producto_facturacion_id) REFERENCES public.fg_producto_facturacion(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_servicio ADD CONSTRAINT fk_fg_servicio_categoria FOREIGN KEY (categoria_id) REFERENCES public.fg_categoria_servicio(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_tarifa ADD CONSTRAINT fk_fg_tarifa_planta FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key);

ALTER TABLE ONLY public.fg_tarifa ADD CONSTRAINT fk_fg_tarifa_producto_facturacion FOREIGN KEY (producto_facturacion_id) REFERENCES public.fg_producto_facturacion(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_tarifa ADD CONSTRAINT fk_fg_tarifa_servicio FOREIGN KEY (servicio_id) REFERENCES public.fg_servicio(id) ON UPDATE CASCADE ON DELETE RESTRICT;

END $faregas$;

-- ---- Descuentos ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

ALTER TABLE ONLY public.fg_descuentocomprobante ADD CONSTRAINT fk_fg_descom_cert FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_descuentocomprobante ADD CONSTRAINT fk_fg_descom_descli FOREIGN KEY (descuento_cliente_id) REFERENCES public.fg_descuentocliente(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_descuentocomprobante ADD CONSTRAINT fk_fg_descom_descuento FOREIGN KEY (descuento_id) REFERENCES public.fg_descuento(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_descuentocomprobante ADD CONSTRAINT fk_fg_descom_fact FOREIGN KEY (facturacion_id) REFERENCES public.fg_facturacion(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_descuentocomprobante ADD CONSTRAINT fk_fg_descom_orden FOREIGN KEY (orden_pago_id) REFERENCES public.fg_orden_pago(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_descuentocomprobante ADD CONSTRAINT fk_fg_descom_usu_crea FOREIGN KEY (usuario_creacion) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_descuentocomprobante ADD CONSTRAINT fk_fg_descom_usu_mod FOREIGN KEY (usuario_modificacion) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_descuento ADD CONSTRAINT fk_fg_descuento_ejecutivo FOREIGN KEY (ejecutivo_id) REFERENCES public.fg_ejecutivo(id) ON UPDATE CASCADE;

ALTER TABLE ONLY public.fg_descuento ADD CONSTRAINT fk_fg_descuento_planta FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_descuento ADD CONSTRAINT fk_fg_descuento_usu_crea FOREIGN KEY (usuario_creacion) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_descuento ADD CONSTRAINT fk_fg_descuento_usu_mod FOREIGN KEY (usuario_modificacion) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_descuentocliente ADD CONSTRAINT fk_fg_descuentocliente_descuento FOREIGN KEY (descuento_id) REFERENCES public.fg_descuento(id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_descuentocliente ADD CONSTRAINT fk_fg_descuentocliente_planta FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_descuentocliente ADD CONSTRAINT fk_fg_descuentocliente_usu_crea FOREIGN KEY (usuario_creacion) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_descuentocliente ADD CONSTRAINT fk_fg_descuentocliente_usu_mod FOREIGN KEY (usuario_modificacion) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_descuentodetalle ADD CONSTRAINT fk_fg_descuentodetalle_codigo FOREIGN KEY (descuento_cliente_id) REFERENCES public.fg_descuentocliente(id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_descuentodetalle ADD CONSTRAINT fk_fg_descuentodetalle_descuento FOREIGN KEY (descuento_id) REFERENCES public.fg_descuento(id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_descuentodetalle ADD CONSTRAINT fk_fg_descuentodetalle_planta FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_descuentodetalle ADD CONSTRAINT fk_fg_descuentodetalle_servicio FOREIGN KEY (servicio_id) REFERENCES public.fg_servicio(id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_descuentodetalle ADD CONSTRAINT fk_fg_descuentodetalle_usu_crea FOREIGN KEY (usuario_creacion) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_descuentodetalle ADD CONSTRAINT fk_fg_descuentodetalle_usu_mod FOREIGN KEY (usuario_modificacion) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE ON DELETE RESTRICT;

END $faregas$;

-- ---- Certificados ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

ALTER TABLE ONLY public.fg_certificado_formato ADD CONSTRAINT fg_certificado_formato_formato_padre_id_fkey FOREIGN KEY (formato_padre_id) REFERENCES public.fg_certificado_formato(id);

ALTER TABLE ONLY public.fg_certificado_formato_version ADD CONSTRAINT fg_certificado_formato_version_formato_id_fkey FOREIGN KEY (formato_id) REFERENCES public.fg_certificado_formato(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_certificado ADD CONSTRAINT fg_certificado_formato_version_id_fkey FOREIGN KEY (formato_version_id) REFERENCES public.fg_certificado_formato_version(id);

ALTER TABLE ONLY public.fg_certificado_gnv_componente ADD CONSTRAINT fg_certificado_gnv_componente_certificado_id_fkey FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado_gnv(certificado_id) ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_certificado ADD CONSTRAINT fg_certificado_producto_chip_id_fkey FOREIGN KEY (producto_chip_id) REFERENCES public.fg_producto_inventariable(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_certificado ADD CONSTRAINT fg_certificado_producto_facturacion_certificado_id_fkey FOREIGN KEY (producto_facturacion_certificado_id) REFERENCES public.fg_producto_facturacion(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_certificado ADD CONSTRAINT fg_certificado_producto_facturacion_chip_id_fkey FOREIGN KEY (producto_facturacion_chip_id) REFERENCES public.fg_producto_facturacion(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_certificado_version ADD CONSTRAINT fg_certificado_version_certificado_id_fkey FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_certificado_version ADD CONSTRAINT fg_certificado_version_solicitud_id_fkey FOREIGN KEY (solicitud_id) REFERENCES public.fg_solicitud_operacion(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.fg_certificado_version ADD CONSTRAINT fg_certificado_version_usuario_aprobacion_fkey FOREIGN KEY (usuario_aprobacion) REFERENCES public.fg_usuario(username) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_certificado_version ADD CONSTRAINT fg_certificado_version_usuario_creacion_fkey FOREIGN KEY (usuario_creacion) REFERENCES public.fg_usuario(username) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_certificado_conformidad ADD CONSTRAINT fk_cert_conf_cert FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado(id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_certificado_glp ADD CONSTRAINT fk_cert_glp_cert FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado(id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_certificado_glp_componente ADD CONSTRAINT fk_cert_glp_comp_cert FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado_glp(certificado_id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_certificado_glp ADD CONSTRAINT fk_cert_glp_taller FOREIGN KEY (taller_autorizado_id) REFERENCES public.fg_taller_autorizado(id) ON UPDATE CASCADE;

ALTER TABLE ONLY public.fg_certificado_glp_verificacion ADD CONSTRAINT fk_cert_glp_verif_cert FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado_glp(certificado_id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_certificado_gnv ADD CONSTRAINT fk_cert_gnv_cert FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado(id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_certificado_gnv ADD CONSTRAINT fk_cert_gnv_taller FOREIGN KEY (taller_autorizado_id) REFERENCES public.fg_taller_autorizado(id) ON UPDATE CASCADE;

ALTER TABLE ONLY public.fg_certificado_gnv_verificacion ADD CONSTRAINT fk_cert_gnv_verif_cert FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado_gnv(certificado_id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_certificado_titular ADD CONSTRAINT fk_cert_titular_cert FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado(id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_certificado_titular ADD CONSTRAINT fk_cert_titular_cliente FOREIGN KEY (cliente_id) REFERENCES public.fg_cliente(id) ON UPDATE CASCADE;

ALTER TABLE ONLY public.fg_certificado_vehiculo ADD CONSTRAINT fk_cert_vehiculo_cert FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado(id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_certificado ADD CONSTRAINT fk_certificado_cliente FOREIGN KEY (cliente_id) REFERENCES public.fg_cliente(id) ON UPDATE CASCADE;

ALTER TABLE ONLY public.fg_certificado ADD CONSTRAINT fk_certificado_planta FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key) ON UPDATE CASCADE;

ALTER TABLE ONLY public.fg_certificado ADD CONSTRAINT fk_certificado_tipo FOREIGN KEY (tipo_certificado_clave) REFERENCES public.fg_tipo_certificado(clave) ON UPDATE CASCADE;

ALTER TABLE ONLY public.fg_certificado ADD CONSTRAINT fk_certificado_usuarioc FOREIGN KEY (usuario_creacion) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE;

ALTER TABLE ONLY public.fg_certificado ADD CONSTRAINT fk_certificado_usuariom FOREIGN KEY (usuario_modificacion) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE;

ALTER TABLE ONLY public.fg_certificado_gnv ADD CONSTRAINT fk_fg_certificado_gnv_taller_planta FOREIGN KEY (taller_planta_key) REFERENCES public.fg_planta(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_certificado ADD CONSTRAINT fk_fg_certificado_solicitud FOREIGN KEY (solicitud_anulacion_id) REFERENCES public.fg_solicitud_operacion(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_certificado ADD CONSTRAINT fk_fg_certificado_usuario_anulacion FOREIGN KEY (usuario_anulacion) REFERENCES public.fg_usuario(username) ON DELETE RESTRICT;

END $faregas$;

-- ---- Rectificación, duplicado y esquela ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

ALTER TABLE ONLY public.fg_certificado_esquela ADD CONSTRAINT fg_certificado_esquela_certificado_id_fkey FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado(id);

ALTER TABLE ONLY public.fg_certificado_esquela ADD CONSTRAINT fg_certificado_esquela_chip_id_fkey FOREIGN KEY (chip_id) REFERENCES public.fg_chip(id);

ALTER TABLE ONLY public.fg_certificado_esquela_documento ADD CONSTRAINT fg_certificado_esquela_documento_esquela_id_fkey FOREIGN KEY (esquela_id) REFERENCES public.fg_certificado_esquela(id);

ALTER TABLE ONLY public.fg_certificado_esquela ADD CONSTRAINT fg_certificado_esquela_facturacion_id_fkey FOREIGN KEY (facturacion_id) REFERENCES public.fg_facturacion(id);

ALTER TABLE ONLY public.fg_certificado_esquela ADD CONSTRAINT fg_certificado_esquela_origen_certificado_id_fkey FOREIGN KEY (origen_certificado_id) REFERENCES public.fg_certificado(id);

ALTER TABLE ONLY public.fg_certificado_esquela ADD CONSTRAINT fg_certificado_esquela_planta_key_fkey FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key);

ALTER TABLE ONLY public.fg_certificado_esquela ADD CONSTRAINT fg_certificado_esquela_raiz_certificado_id_fkey FOREIGN KEY (raiz_certificado_id) REFERENCES public.fg_certificado(id);

ALTER TABLE ONLY public.fg_certificado_esquela ADD CONSTRAINT fg_certificado_esquela_solicitud_operacion_id_fkey FOREIGN KEY (solicitud_operacion_id) REFERENCES public.fg_solicitud_operacion(id);

ALTER TABLE ONLY public.fg_certificado_reemplazo ADD CONSTRAINT fg_certificado_reemplazo_certificado_id_fkey FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado(id);

ALTER TABLE ONLY public.fg_certificado_reemplazo ADD CONSTRAINT fg_certificado_reemplazo_duplicado_id_fkey FOREIGN KEY (duplicado_id) REFERENCES public.fg_certificado_duplicado(id);

ALTER TABLE ONLY public.fg_certificado_reemplazo ADD CONSTRAINT fg_certificado_reemplazo_planta_key_fkey FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key);

ALTER TABLE ONLY public.fg_certificado_reemplazo ADD CONSTRAINT fg_certificado_reemplazo_rango_id_fkey FOREIGN KEY (rango_id) REFERENCES public.fg_correlativo_certificado_sede(id);

ALTER TABLE ONLY public.fg_certificado_reemplazo ADD CONSTRAINT fg_certificado_reemplazo_version_anterior_id_fkey FOREIGN KEY (version_anterior_id) REFERENCES public.fg_certificado_version(id);

ALTER TABLE ONLY public.fg_certificado_reemplazo ADD CONSTRAINT fg_certificado_reemplazo_version_nueva_id_fkey FOREIGN KEY (version_nueva_id) REFERENCES public.fg_certificado_version(id);

ALTER TABLE ONLY public.fg_certificado_duplicado ADD CONSTRAINT fk_fg_certificado_duplicado_certificado FOREIGN KEY (certificado_original_id) REFERENCES public.fg_certificado(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_certificado_duplicado ADD CONSTRAINT fk_fg_certificado_duplicado_facturacion FOREIGN KEY (facturacion_id) REFERENCES public.fg_facturacion(id) ON UPDATE CASCADE ON DELETE SET NULL;

ALTER TABLE ONLY public.fg_certificado_duplicado ADD CONSTRAINT fk_fg_certificado_duplicado_operacion FOREIGN KEY (operacion_id) REFERENCES public.fg_operacion_comercial(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_certificado_duplicado ADD CONSTRAINT fk_fg_certificado_duplicado_planta FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_solicitud_operacion ADD CONSTRAINT fk_fg_solicitud_certificado FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_solicitud_operacion ADD CONSTRAINT fk_fg_solicitud_decisor FOREIGN KEY (usuario_decision) REFERENCES public.fg_usuario(username) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_solicitud_operacion ADD CONSTRAINT fk_fg_solicitud_ejecutor FOREIGN KEY (usuario_ejecucion) REFERENCES public.fg_usuario(username) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_solicitud_operacion ADD CONSTRAINT fk_fg_solicitud_empresa FOREIGN KEY (empresa_key) REFERENCES public.fg_empresa(key) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_solicitud_operacion_evento ADD CONSTRAINT fk_fg_solicitud_evento_solicitud FOREIGN KEY (solicitud_id) REFERENCES public.fg_solicitud_operacion(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_solicitud_operacion_evento ADD CONSTRAINT fk_fg_solicitud_evento_usuario FOREIGN KEY (usuario_responsable) REFERENCES public.fg_usuario(username) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_solicitud_operacion ADD CONSTRAINT fk_fg_solicitud_facturacion FOREIGN KEY (facturacion_id) REFERENCES public.fg_facturacion(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_solicitud_operacion ADD CONSTRAINT fk_fg_solicitud_planta FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_solicitud_operacion ADD CONSTRAINT fk_fg_solicitud_solicitante FOREIGN KEY (usuario_solicitante) REFERENCES public.fg_usuario(username) ON DELETE RESTRICT;

END $faregas$;

-- ---- Ventas, caja y pagos ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

ALTER TABLE ONLY public.fg_cuenta_bancaria ADD CONSTRAINT fg_cuenta_bancaria_empresa_key_fkey FOREIGN KEY (empresa_key) REFERENCES public.fg_empresa(key) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_cuenta_bancaria_rotacion ADD CONSTRAINT fg_cuenta_bancaria_rotacion_cuenta_anterior_fkey FOREIGN KEY (cuenta_anterior) REFERENCES public.fg_cuenta_bancaria(key) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_cuenta_bancaria_rotacion ADD CONSTRAINT fg_cuenta_bancaria_rotacion_cuenta_nueva_fkey FOREIGN KEY (cuenta_nueva) REFERENCES public.fg_cuenta_bancaria(key) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_operacion_detalle_chip ADD CONSTRAINT fg_operacion_detalle_chip_chip_id_fkey FOREIGN KEY (chip_id) REFERENCES public.fg_chip(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_operacion_detalle_chip ADD CONSTRAINT fg_operacion_detalle_chip_operacion_detalle_id_fkey FOREIGN KEY (operacion_detalle_id) REFERENCES public.fg_operacion_detalle(id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_orden_pago ADD CONSTRAINT fg_orden_pago_venta_id_fkey FOREIGN KEY (venta_id) REFERENCES public.fg_venta(id);

ALTER TABLE ONLY public.fg_pago_confirmacion ADD CONSTRAINT fg_pago_confirmacion_pago_id_fkey FOREIGN KEY (pago_id) REFERENCES public.fg_pago(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_pago_confirmacion ADD CONSTRAINT fg_pago_confirmacion_planta_key_fkey FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key);

ALTER TABLE ONLY public.fg_pago_confirmacion_solicitud ADD CONSTRAINT fg_pago_confirmacion_solicitud_certificado_id_fkey FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_pago_devolucion ADD CONSTRAINT fg_pago_devolucion_credito_id_fkey FOREIGN KEY (credito_id) REFERENCES public.fg_credito(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_pago_devolucion_detalle ADD CONSTRAINT fg_pago_devolucion_detalle_devolucion_id_fkey FOREIGN KEY (devolucion_id) REFERENCES public.fg_pago_devolucion(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_pago_devolucion_detalle ADD CONSTRAINT fg_pago_devolucion_detalle_pago_id_fkey FOREIGN KEY (pago_id) REFERENCES public.fg_pago_confirmacion(pago_id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_pago_devolucion ADD CONSTRAINT fg_pago_devolucion_orden_pago_id_fkey FOREIGN KEY (orden_pago_id) REFERENCES public.fg_orden_pago(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_pago_devolucion ADD CONSTRAINT fg_pago_devolucion_planta_key_fkey FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key);

ALTER TABLE ONLY public.fg_pago_preparacion ADD CONSTRAINT fg_pago_preparacion_certificado_id_fkey FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_venta_detalle ADD CONSTRAINT fg_venta_detalle_chip_id_fkey FOREIGN KEY (chip_id) REFERENCES public.fg_chip(id);

ALTER TABLE ONLY public.fg_venta_detalle ADD CONSTRAINT fg_venta_detalle_producto_inventariable_id_fkey FOREIGN KEY (producto_inventariable_id) REFERENCES public.fg_producto_inventariable(id);

ALTER TABLE ONLY public.fg_venta_detalle ADD CONSTRAINT fg_venta_detalle_venta_id_fkey FOREIGN KEY (venta_id) REFERENCES public.fg_venta(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_operacion_comercial ADD CONSTRAINT fk_fg_operacion_cliente FOREIGN KEY (cliente_id) REFERENCES public.fg_cliente(id) ON UPDATE CASCADE ON DELETE SET NULL;

ALTER TABLE ONLY public.fg_operacion_detalle ADD CONSTRAINT fk_fg_operacion_detalle_certificado FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_operacion_detalle ADD CONSTRAINT fk_fg_operacion_detalle_operacion FOREIGN KEY (operacion_id) REFERENCES public.fg_operacion_comercial(id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_operacion_detalle ADD CONSTRAINT fk_fg_operacion_detalle_producto FOREIGN KEY (producto_facturacion_id) REFERENCES public.fg_producto_facturacion(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_operacion_detalle ADD CONSTRAINT fk_fg_operacion_detalle_servicio FOREIGN KEY (servicio_id) REFERENCES public.fg_servicio(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_operacion_detalle ADD CONSTRAINT fk_fg_operacion_detalle_tarifa FOREIGN KEY (tarifa_id) REFERENCES public.fg_tarifa(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_operacion_comercial ADD CONSTRAINT fk_fg_operacion_moneda FOREIGN KEY (moneda_key) REFERENCES public.moneda(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_operacion_comercial ADD CONSTRAINT fk_fg_operacion_planta FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_operacion_comercial ADD CONSTRAINT fk_fg_operacion_usuario_creacion FOREIGN KEY (usuario_creacion) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_operacion_comercial ADD CONSTRAINT fk_fg_operacion_usuario_modificacion FOREIGN KEY (usuario_modificacion) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_orden_pago ADD CONSTRAINT fk_fg_orden_pago_certificado FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado(id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_orden_pago ADD CONSTRAINT fk_fg_orden_pago_formapago FOREIGN KEY (formapago_key) REFERENCES public.formapago(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_orden_pago ADD CONSTRAINT fk_fg_orden_pago_moneda FOREIGN KEY (moneda_key) REFERENCES public.moneda(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_orden_pago ADD CONSTRAINT fk_fg_orden_pago_operacion FOREIGN KEY (operacion_id) REFERENCES public.fg_operacion_comercial(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_pago ADD CONSTRAINT fk_fg_pago_cuenta FOREIGN KEY (cuentacorriente_key) REFERENCES public.cuentacorriente(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_pago ADD CONSTRAINT fk_fg_pago_cuenta_bancaria FOREIGN KEY (cuenta_bancaria_key) REFERENCES public.fg_cuenta_bancaria(key) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_pago ADD CONSTRAINT fk_fg_pago_entidad FOREIGN KEY (entidadfinanciera_key) REFERENCES public.entidadfinanciera(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_pago ADD CONSTRAINT fk_fg_pago_moneda FOREIGN KEY (moneda_key) REFERENCES public.moneda(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_pago ADD CONSTRAINT fk_fg_pago_orden FOREIGN KEY (orden_pago_id) REFERENCES public.fg_orden_pago(id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_pago ADD CONSTRAINT fk_fg_pago_tarjeta FOREIGN KEY (tarjeta_key) REFERENCES public.tarjeta(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_pago ADD CONSTRAINT fk_fg_pago_tipo_contado FOREIGN KEY (tipocontado_key) REFERENCES public.tipocontado(key) ON UPDATE CASCADE ON DELETE RESTRICT;

END $faregas$;

-- ---- Facturación electrónica ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

ALTER TABLE ONLY public.fg_facturacion_contingencia ADD CONSTRAINT fg_facturacion_contingencia_certificado_id_fkey FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado(id);

ALTER TABLE ONLY public.fg_facturacion_contingencia ADD CONSTRAINT fg_facturacion_contingencia_empresa_key_fkey FOREIGN KEY (empresa_key) REFERENCES public.fg_empresa(key);

ALTER TABLE ONLY public.fg_facturacion_contingencia ADD CONSTRAINT fg_facturacion_contingencia_facturacion_id_fkey FOREIGN KEY (facturacion_id) REFERENCES public.fg_facturacion(id);

ALTER TABLE ONLY public.fg_facturacion_contingencia ADD CONSTRAINT fg_facturacion_contingencia_intento_origen_id_fkey FOREIGN KEY (intento_origen_id) REFERENCES public.fg_facturacion_intento(id);

ALTER TABLE ONLY public.fg_facturacion_contingencia ADD CONSTRAINT fg_facturacion_contingencia_operacion_id_fkey FOREIGN KEY (operacion_id) REFERENCES public.fg_operacion_comercial(id);

ALTER TABLE ONLY public.fg_facturacion_contingencia ADD CONSTRAINT fg_facturacion_contingencia_planta_key_fkey FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key);

ALTER TABLE ONLY public.fg_facturacion ADD CONSTRAINT fg_facturacion_venta_id_fkey FOREIGN KEY (venta_id) REFERENCES public.fg_venta(id);

ALTER TABLE ONLY public.fg_nota_credito_trabajo ADD CONSTRAINT fg_nota_credito_trabajo_certificado_id_fkey FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_nota_credito_trabajo ADD CONSTRAINT fg_nota_credito_trabajo_credito_id_fkey FOREIGN KEY (credito_id) REFERENCES public.fg_credito(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_nota_credito_trabajo ADD CONSTRAINT fg_nota_credito_trabajo_empresa_key_fkey FOREIGN KEY (empresa_key) REFERENCES public.fg_empresa(key) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_nota_credito_trabajo ADD CONSTRAINT fg_nota_credito_trabajo_facturacion_id_fkey FOREIGN KEY (facturacion_id) REFERENCES public.fg_facturacion(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_nota_credito_trabajo ADD CONSTRAINT fg_nota_credito_trabajo_planta_key_fkey FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_nota_credito_trabajo ADD CONSTRAINT fg_nota_credito_trabajo_solicitud_id_fkey FOREIGN KEY (solicitud_id) REFERENCES public.fg_solicitud_operacion(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_nota_credito_trabajo ADD CONSTRAINT fg_nota_credito_trabajo_usuario_ejecutor_fkey FOREIGN KEY (usuario_ejecutor) REFERENCES public.fg_usuario(username) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_documento_anulacion ADD CONSTRAINT fk_fg_anulacion_credito FOREIGN KEY (credito_id) REFERENCES public.fg_credito(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_documento_anulacion ADD CONSTRAINT fk_fg_anulacion_debito FOREIGN KEY (debito_id) REFERENCES public.fg_debito(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_documento_anulacion ADD CONSTRAINT fk_fg_anulacion_facturacion FOREIGN KEY (facturacion_id) REFERENCES public.fg_facturacion(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_documento_anulacion ADD CONSTRAINT fk_fg_anulacion_usuario_creacion FOREIGN KEY (usuario_creacion) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_documento_anulacion ADD CONSTRAINT fk_fg_anulacion_usuario_modificacion FOREIGN KEY (usuario_modificacion) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_credito ADD CONSTRAINT fk_fg_credito_empresa FOREIGN KEY (empresa_key) REFERENCES public.fg_empresa(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_credito ADD CONSTRAINT fk_fg_credito_facturacion FOREIGN KEY (facturacion_id) REFERENCES public.fg_facturacion(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_credito ADD CONSTRAINT fk_fg_credito_moneda FOREIGN KEY (moneda_key) REFERENCES public.moneda(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_credito ADD CONSTRAINT fk_fg_credito_planta FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_credito ADD CONSTRAINT fk_fg_credito_serie FOREIGN KEY (serie_comprobante_id) REFERENCES public.fg_serie_comprobante(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_credito ADD CONSTRAINT fk_fg_credito_usuario_creacion FOREIGN KEY (usuario_creacion) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_credito ADD CONSTRAINT fk_fg_credito_usuario_modificacion FOREIGN KEY (usuario_modificacion) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_debito ADD CONSTRAINT fk_fg_debito_empresa FOREIGN KEY (empresa_key) REFERENCES public.fg_empresa(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_debito ADD CONSTRAINT fk_fg_debito_facturacion FOREIGN KEY (facturacion_id) REFERENCES public.fg_facturacion(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_debito ADD CONSTRAINT fk_fg_debito_moneda FOREIGN KEY (moneda_key) REFERENCES public.moneda(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_debito ADD CONSTRAINT fk_fg_debito_planta FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_debito ADD CONSTRAINT fk_fg_debito_serie FOREIGN KEY (serie_comprobante_id) REFERENCES public.fg_serie_comprobante(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_debito ADD CONSTRAINT fk_fg_debito_usuario_creacion FOREIGN KEY (usuario_creacion) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_debito ADD CONSTRAINT fk_fg_debito_usuario_modificacion FOREIGN KEY (usuario_modificacion) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_documento_electronico_operacion ADD CONSTRAINT fk_fg_doc_operacion_anulacion FOREIGN KEY (anulacion_id) REFERENCES public.fg_documento_anulacion(id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_documento_electronico_operacion ADD CONSTRAINT fk_fg_doc_operacion_credito FOREIGN KEY (credito_id) REFERENCES public.fg_credito(id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_documento_electronico_operacion ADD CONSTRAINT fk_fg_doc_operacion_debito FOREIGN KEY (debito_id) REFERENCES public.fg_debito(id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_documento_electronico_operacion ADD CONSTRAINT fk_fg_doc_operacion_facturacion FOREIGN KEY (facturacion_id) REFERENCES public.fg_facturacion(id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_documento_electronico_operacion ADD CONSTRAINT fk_fg_doc_operacion_usuario FOREIGN KEY (usuario_creacion) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_facturacion ADD CONSTRAINT fk_fg_facturacion_certificado FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado(id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_facturacion_cuota ADD CONSTRAINT fk_fg_facturacion_cuota_facturacion FOREIGN KEY (facturacion_id) REFERENCES public.fg_facturacion(id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_facturacion ADD CONSTRAINT fk_fg_facturacion_empresa FOREIGN KEY (empresa_key) REFERENCES public.fg_empresa(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_facturacion_intento ADD CONSTRAINT fk_fg_facturacion_intento_facturacion FOREIGN KEY (facturacion_id) REFERENCES public.fg_facturacion(id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_facturacion ADD CONSTRAINT fk_fg_facturacion_moneda FOREIGN KEY (moneda_key) REFERENCES public.moneda(key) ON UPDATE CASCADE;

ALTER TABLE ONLY public.fg_facturacion ADD CONSTRAINT fk_fg_facturacion_operacion FOREIGN KEY (operacion_id) REFERENCES public.fg_operacion_comercial(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_facturacion ADD CONSTRAINT fk_fg_facturacion_planta FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_facturacion ADD CONSTRAINT fk_fg_facturacion_serie_comprobante FOREIGN KEY (serie_comprobante_id) REFERENCES public.fg_serie_comprobante(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_serie_comprobante ADD CONSTRAINT fk_fg_serie_comprobante_planta FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_serie_comprobante ADD CONSTRAINT fk_fg_serie_empresa FOREIGN KEY (empresa_key) REFERENCES public.fg_empresa(key) ON UPDATE CASCADE ON DELETE RESTRICT;

END $faregas$;

-- ---- Chips e inventario ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

ALTER TABLE ONLY public.fg_certificado_chip ADD CONSTRAINT fg_certificado_chip_certificado_id_fkey FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_certificado_chip ADD CONSTRAINT fg_certificado_chip_chip_id_fkey FOREIGN KEY (chip_id) REFERENCES public.fg_chip(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_chip ADD CONSTRAINT fg_chip_actualizado_por_fkey FOREIGN KEY (actualizado_por) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_chip_almacen_central ADD CONSTRAINT fg_chip_almacen_central_anula_solicitud_fkey FOREIGN KEY (anula_solicitud) REFERENCES public.fg_chip_almacen_central(solicitud);

ALTER TABLE ONLY public.fg_chip_almacen_central ADD CONSTRAINT fg_chip_almacen_central_producto_inventariable_id_fkey FOREIGN KEY (producto_inventariable_id) REFERENCES public.fg_producto_inventariable(id);

ALTER TABLE ONLY public.fg_chip_almacen_central_saldo ADD CONSTRAINT fg_chip_almacen_central_saldo_producto_inventariable_id_fkey FOREIGN KEY (producto_inventariable_id) REFERENCES public.fg_producto_inventariable(id);

ALTER TABLE ONLY public.fg_chip_almacen_central ADD CONSTRAINT fg_chip_almacen_central_sede_destino_fkey FOREIGN KEY (sede_destino) REFERENCES public.fg_planta(key);

ALTER TABLE ONLY public.fg_chip ADD CONSTRAINT fg_chip_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_chip_inventario_pendiente ADD CONSTRAINT fg_chip_inventario_pendiente_producto_inventariable_id_fkey FOREIGN KEY (producto_inventariable_id) REFERENCES public.fg_producto_inventariable(id);

ALTER TABLE ONLY public.fg_chip_inventario_pendiente ADD CONSTRAINT fg_chip_inventario_pendiente_revierte_solicitud_fkey FOREIGN KEY (revierte_solicitud) REFERENCES public.fg_chip_inventario_pendiente(solicitud);

ALTER TABLE ONLY public.fg_chip_inventario_pendiente ADD CONSTRAINT fg_chip_inventario_pendiente_sede_destino_fkey FOREIGN KEY (sede_destino) REFERENCES public.fg_planta(key);

ALTER TABLE ONLY public.fg_chip_inventario_pendiente ADD CONSTRAINT fg_chip_inventario_pendiente_sede_origen_fkey FOREIGN KEY (sede_origen) REFERENCES public.fg_planta(key);

ALTER TABLE ONLY public.fg_chip_movimiento ADD CONSTRAINT fg_chip_movimiento_certificado_id_fkey FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_chip_movimiento ADD CONSTRAINT fg_chip_movimiento_chip_id_fkey FOREIGN KEY (chip_id) REFERENCES public.fg_chip(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_chip_movimiento ADD CONSTRAINT fg_chip_movimiento_operacion_comercial_id_fkey FOREIGN KEY (operacion_comercial_id) REFERENCES public.fg_operacion_comercial(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_chip_movimiento ADD CONSTRAINT fg_chip_movimiento_planta_destino_key_fkey FOREIGN KEY (planta_destino_key) REFERENCES public.fg_planta(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_chip_movimiento ADD CONSTRAINT fg_chip_movimiento_planta_origen_key_fkey FOREIGN KEY (planta_origen_key) REFERENCES public.fg_planta(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_chip_movimiento ADD CONSTRAINT fg_chip_movimiento_usuario_fkey FOREIGN KEY (usuario) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_chip ADD CONSTRAINT fg_chip_operacion_reserva_id_fkey FOREIGN KEY (operacion_reserva_id) REFERENCES public.fg_operacion_comercial(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_chip ADD CONSTRAINT fg_chip_planta_actual_key_fkey FOREIGN KEY (planta_actual_key) REFERENCES public.fg_planta(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_chip ADD CONSTRAINT fg_chip_producto_inventariable_id_fkey FOREIGN KEY (producto_inventariable_id) REFERENCES public.fg_producto_inventariable(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_hoja ADD CONSTRAINT fg_hoja_ingreso_id_fkey FOREIGN KEY (ingreso_id) REFERENCES public.fg_hoja_ingreso(id);

ALTER TABLE ONLY public.fg_hoja_ingreso ADD CONSTRAINT fg_hoja_ingreso_planta_key_fkey FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key) ON UPDATE CASCADE;

ALTER TABLE ONLY public.fg_hoja_ingreso ADD CONSTRAINT fg_hoja_ingreso_tipo_fkey FOREIGN KEY (tipo) REFERENCES public.fg_hoja_tipo(clave);

ALTER TABLE ONLY public.fg_hoja_movimiento ADD CONSTRAINT fg_hoja_movimiento_ingreso_id_fkey FOREIGN KEY (ingreso_id) REFERENCES public.fg_hoja_ingreso(id);

ALTER TABLE ONLY public.fg_hoja_movimiento ADD CONSTRAINT fg_hoja_movimiento_planta_key_fkey FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key) ON UPDATE CASCADE;

ALTER TABLE ONLY public.fg_hoja_movimiento ADD CONSTRAINT fg_hoja_movimiento_tipo_fkey FOREIGN KEY (tipo) REFERENCES public.fg_hoja_tipo(clave);

ALTER TABLE ONLY public.fg_hoja_movimiento ADD CONSTRAINT fg_hoja_movimiento_venta_id_fkey FOREIGN KEY (venta_id) REFERENCES public.fg_hoja_venta(id);

ALTER TABLE ONLY public.fg_hoja_punto_venta ADD CONSTRAINT fg_hoja_punto_venta_planta_key_fkey FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key) ON UPDATE CASCADE;

ALTER TABLE ONLY public.fg_hoja ADD CONSTRAINT fg_hoja_tipo_fkey FOREIGN KEY (tipo) REFERENCES public.fg_hoja_tipo(clave);

ALTER TABLE ONLY public.fg_hoja_tipo ADD CONSTRAINT fg_hoja_tipo_producto_facturacion_id_fkey FOREIGN KEY (producto_facturacion_id) REFERENCES public.fg_producto_facturacion(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_hoja ADD CONSTRAINT fg_hoja_venta_id_fkey FOREIGN KEY (venta_id) REFERENCES public.fg_hoja_venta(id);

ALTER TABLE ONLY public.fg_hoja_venta_linea ADD CONSTRAINT fg_hoja_venta_linea_operacion_detalle_id_fkey FOREIGN KEY (operacion_detalle_id) REFERENCES public.fg_operacion_detalle(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_hoja_venta_linea ADD CONSTRAINT fg_hoja_venta_linea_venta_id_fkey FOREIGN KEY (venta_id) REFERENCES public.fg_hoja_venta(id);

ALTER TABLE ONLY public.fg_hoja_venta ADD CONSTRAINT fg_hoja_venta_operacion_id_fkey FOREIGN KEY (operacion_id) REFERENCES public.fg_operacion_comercial(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_hoja_venta ADD CONSTRAINT fg_hoja_venta_planta_key_fkey FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key) ON UPDATE CASCADE;

ALTER TABLE ONLY public.fg_hoja_venta ADD CONSTRAINT fg_hoja_venta_punto_venta_id_fkey FOREIGN KEY (punto_venta_id) REFERENCES public.fg_hoja_punto_venta(id);

ALTER TABLE ONLY public.fg_hoja_venta ADD CONSTRAINT fg_hoja_venta_taller_id_fkey FOREIGN KEY (taller_id) REFERENCES public.fg_hoja_taller(id);

ALTER TABLE ONLY public.fg_hoja_venta ADD CONSTRAINT fg_hoja_venta_tipo_fkey FOREIGN KEY (tipo) REFERENCES public.fg_hoja_tipo(clave);

ALTER TABLE ONLY public.fg_inventario_cantidad_movimiento ADD CONSTRAINT fg_inventario_cantidad_movimient_producto_inventariable_id_fkey FOREIGN KEY (producto_inventariable_id) REFERENCES public.fg_producto_inventariable(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_inventario_cantidad_movimiento ADD CONSTRAINT fg_inventario_cantidad_movimiento_operacion_detalle_id_fkey FOREIGN KEY (operacion_detalle_id) REFERENCES public.fg_operacion_detalle(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_inventario_cantidad_movimiento ADD CONSTRAINT fg_inventario_cantidad_movimiento_planta_key_fkey FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key) ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_inventario_cantidad_movimiento ADD CONSTRAINT fg_inventario_cantidad_movimiento_usuario_fkey FOREIGN KEY (usuario) REFERENCES public.fg_usuario(username) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_producto_inventariable ADD CONSTRAINT fg_producto_inventariable_producto_facturacion_id_fkey FOREIGN KEY (producto_facturacion_id) REFERENCES public.fg_producto_facturacion(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_producto_inventariable_sede ADD CONSTRAINT fg_producto_inventariable_sede_planta_key_fkey FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_producto_inventariable_sede ADD CONSTRAINT fg_producto_inventariable_sede_producto_inventariable_id_fkey FOREIGN KEY (producto_inventariable_id) REFERENCES public.fg_producto_inventariable(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.fg_chip_codigo_reserva ADD CONSTRAINT fk_fg_chip_codigo_reserva_planta FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key) ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_chip_codigo_reserva ADD CONSTRAINT fk_fg_chip_codigo_reserva_producto FOREIGN KEY (producto_inventariable_id) REFERENCES public.fg_producto_inventariable(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.fg_producto_inventariable_sede ADD CONSTRAINT fk_fg_producto_inventariable_sede_producto_facturacion FOREIGN KEY (producto_facturacion_id) REFERENCES public.fg_producto_facturacion(id) ON UPDATE CASCADE ON DELETE RESTRICT;

END $faregas$;

-- ---- Correlativos, hojas y stickers ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

ALTER TABLE ONLY public.fg_almacen_central_movimiento ADD CONSTRAINT fg_almacen_central_movimiento_anula_solicitud_recurso_fkey FOREIGN KEY (anula_solicitud, recurso) REFERENCES public.fg_almacen_central_movimiento(solicitud, recurso);

ALTER TABLE ONLY public.fg_almacen_central_movimiento ADD CONSTRAINT fg_almacen_central_movimiento_planta_destino_fkey FOREIGN KEY (planta_destino) REFERENCES public.fg_planta(key);

ALTER TABLE ONLY public.fg_almacen_central_movimiento ADD CONSTRAINT fg_almacen_central_movimiento_rectificacion_id_fkey FOREIGN KEY (rectificacion_id) REFERENCES public.fg_correlativo_rectificacion(id);

ALTER TABLE ONLY public.fg_almacen_central_movimiento ADD CONSTRAINT fg_almacen_central_movimiento_tipo_certificado_clave_fkey FOREIGN KEY (tipo_certificado_clave) REFERENCES public.fg_tipo_certificado(clave);

ALTER TABLE ONLY public.fg_correlativo_alerta ADD CONSTRAINT fg_correlativo_alerta_notificacion_id_fkey FOREIGN KEY (notificacion_id) REFERENCES public.fg_notificacion(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.fg_correlativo_alerta ADD CONSTRAINT fg_correlativo_alerta_planta_key_fkey FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key);

ALTER TABLE ONLY public.fg_correlativo_certificado_sede ADD CONSTRAINT fg_correlativo_certificado_sede_planta_key_fkey FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key);

ALTER TABLE ONLY public.fg_correlativo_certificado_sede ADD CONSTRAINT fg_correlativo_certificado_sede_rango_origen_id_fkey FOREIGN KEY (rango_origen_id) REFERENCES public.fg_correlativo_certificado_sede(id);

ALTER TABLE ONLY public.fg_correlativo_certificado_sede ADD CONSTRAINT fg_correlativo_certificado_sede_tipo_certificado_clave_fkey FOREIGN KEY (tipo_certificado_clave) REFERENCES public.fg_tipo_certificado(clave);

ALTER TABLE ONLY public.fg_correlativo_ciclo ADD CONSTRAINT fg_correlativo_ciclo_reinicio_id_fkey FOREIGN KEY (reinicio_id) REFERENCES public.fg_correlativo_reinicio(id);

ALTER TABLE ONLY public.fg_correlativo_material_pendiente ADD CONSTRAINT fg_correlativo_material_pendiente_movimiento_id_fkey FOREIGN KEY (movimiento_id) REFERENCES public.fg_correlativo_movimiento(id);

ALTER TABLE ONLY public.fg_correlativo_material_pendiente ADD CONSTRAINT fg_correlativo_material_pendiente_planta_key_fkey FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key);

ALTER TABLE ONLY public.fg_correlativo_material_pendiente ADD CONSTRAINT fg_correlativo_material_pendiente_reemplazo_id_fkey FOREIGN KEY (reemplazo_id) REFERENCES public.fg_certificado_reemplazo(id);

ALTER TABLE ONLY public.fg_correlativo_movimiento ADD CONSTRAINT fg_correlativo_movimiento_certificado_id_fkey FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado(id);

ALTER TABLE ONLY public.fg_correlativo_movimiento ADD CONSTRAINT fg_correlativo_movimiento_movimiento_origen_id_fkey FOREIGN KEY (movimiento_origen_id) REFERENCES public.fg_correlativo_movimiento(id);

ALTER TABLE ONLY public.fg_correlativo_movimiento ADD CONSTRAINT fg_correlativo_movimiento_planta_key_fkey FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key);

ALTER TABLE ONLY public.fg_correlativo_movimiento ADD CONSTRAINT fg_correlativo_movimiento_rango_id_fkey FOREIGN KEY (rango_id) REFERENCES public.fg_correlativo_certificado_sede(id);

ALTER TABLE ONLY public.fg_correlativo_movimiento ADD CONSTRAINT fg_correlativo_movimiento_rectificacion_id_fkey FOREIGN KEY (rectificacion_id) REFERENCES public.fg_correlativo_rectificacion(id);

ALTER TABLE ONLY public.fg_correlativo_movimiento ADD CONSTRAINT fg_correlativo_movimiento_reemplazo_id_fkey FOREIGN KEY (reemplazo_id) REFERENCES public.fg_certificado_reemplazo(id);

ALTER TABLE ONLY public.fg_correlativo_numero_inutilizado ADD CONSTRAINT fg_correlativo_numero_inutilizado_compensado_por_id_fkey FOREIGN KEY (compensado_por_id) REFERENCES public.fg_correlativo_movimiento(id);

ALTER TABLE ONLY public.fg_correlativo_numero_inutilizado ADD CONSTRAINT fg_correlativo_numero_inutilizado_movimiento_id_fkey FOREIGN KEY (movimiento_id) REFERENCES public.fg_correlativo_movimiento(id);

ALTER TABLE ONLY public.fg_correlativo_numero_inutilizado ADD CONSTRAINT fg_correlativo_numero_inutilizado_rango_id_fkey FOREIGN KEY (rango_id) REFERENCES public.fg_correlativo_certificado_sede(id);

ALTER TABLE ONLY public.fg_correlativo_rectificacion_documento ADD CONSTRAINT fg_correlativo_rectificacion_documento_certificado_id_fkey FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado(id);

ALTER TABLE ONLY public.fg_correlativo_rectificacion_documento ADD CONSTRAINT fg_correlativo_rectificacion_documento_facturacion_id_fkey FOREIGN KEY (facturacion_id) REFERENCES public.fg_facturacion(id);

ALTER TABLE ONLY public.fg_correlativo_rectificacion_documento ADD CONSTRAINT fg_correlativo_rectificacion_documento_planta_key_fkey FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key);

ALTER TABLE ONLY public.fg_correlativo_rectificacion_documento ADD CONSTRAINT fg_correlativo_rectificacion_documento_rectificacion_id_fkey FOREIGN KEY (rectificacion_id) REFERENCES public.fg_correlativo_rectificacion(id);

ALTER TABLE ONLY public.fg_correlativo_rectificacion_documento ADD CONSTRAINT fg_correlativo_rectificacion_documento_solicitud_id_fkey FOREIGN KEY (solicitud_id) REFERENCES public.fg_solicitud_operacion(id);

ALTER TABLE ONLY public.fg_correlativo_rectificacion_evento ADD CONSTRAINT fg_correlativo_rectificacion_evento_documento_id_fkey FOREIGN KEY (documento_id) REFERENCES public.fg_correlativo_rectificacion_documento(id);

ALTER TABLE ONLY public.fg_correlativo_rectificacion_evento ADD CONSTRAINT fg_correlativo_rectificacion_evento_rectificacion_id_fkey FOREIGN KEY (rectificacion_id) REFERENCES public.fg_correlativo_rectificacion(id);

ALTER TABLE ONLY public.fg_correlativo_rectificacion ADD CONSTRAINT fg_correlativo_rectificacion_tipo_certificado_clave_fkey FOREIGN KEY (tipo_certificado_clave) REFERENCES public.fg_tipo_certificado(clave);

ALTER TABLE ONLY public.fg_correlativo_rectificacion_tramo ADD CONSTRAINT fg_correlativo_rectificacion_tramo_nuevo_rango_id_fkey FOREIGN KEY (nuevo_rango_id) REFERENCES public.fg_correlativo_certificado_sede(id);

ALTER TABLE ONLY public.fg_correlativo_rectificacion_tramo ADD CONSTRAINT fg_correlativo_rectificacion_tramo_planta_key_fkey FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key);

ALTER TABLE ONLY public.fg_correlativo_rectificacion_tramo ADD CONSTRAINT fg_correlativo_rectificacion_tramo_rango_id_fkey FOREIGN KEY (rango_id) REFERENCES public.fg_correlativo_certificado_sede(id);

ALTER TABLE ONLY public.fg_correlativo_rectificacion_tramo ADD CONSTRAINT fg_correlativo_rectificacion_tramo_rectificacion_id_fkey FOREIGN KEY (rectificacion_id) REFERENCES public.fg_correlativo_rectificacion(id);

ALTER TABLE ONLY public.fg_correlativo_reserva ADD CONSTRAINT fg_correlativo_reserva_certificado_id_fkey FOREIGN KEY (certificado_id) REFERENCES public.fg_certificado(id);

ALTER TABLE ONLY public.fg_correlativo_reserva ADD CONSTRAINT fg_correlativo_reserva_duplicado_id_fkey FOREIGN KEY (duplicado_id) REFERENCES public.fg_certificado_duplicado(id);

ALTER TABLE ONLY public.fg_correlativo_reserva ADD CONSTRAINT fg_correlativo_reserva_planta_key_fkey FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key);

ALTER TABLE ONLY public.fg_correlativo_saldo ADD CONSTRAINT fg_correlativo_saldo_planta_key_fkey FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key);

ALTER TABLE ONLY public.fg_correlativo_sede_config ADD CONSTRAINT fg_correlativo_sede_config_planta_key_fkey FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key);

ALTER TABLE ONLY public.fg_correlativo_tipo_config ADD CONSTRAINT fg_correlativo_tipo_config_tipo_certificado_clave_fkey FOREIGN KEY (tipo_certificado_clave) REFERENCES public.fg_tipo_certificado(clave);

ALTER TABLE ONLY public.fg_correlativo_certificado ADD CONSTRAINT fk_correlativo_planta FOREIGN KEY (planta_key) REFERENCES public.fg_planta(key) ON UPDATE CASCADE;

ALTER TABLE ONLY public.fg_correlativo_certificado ADD CONSTRAINT fk_correlativo_tipo FOREIGN KEY (tipo_certificado_clave) REFERENCES public.fg_tipo_certificado(clave) ON UPDATE CASCADE;

END $faregas$;

-- ---- Auditoría y notificaciones ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

ALTER TABLE ONLY public.fg_notificacion_destinatario ADD CONSTRAINT fg_notificacion_destinatario_notificacion_id_fkey FOREIGN KEY (notificacion_id) REFERENCES public.fg_notificacion(id) ON DELETE CASCADE;

END $faregas$;

-- ====================================================================================================
-- 9. ÍNDICES
-- ====================================================================================================

-- ---- Usuarios, perfiles y permisos ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

CREATE INDEX idx_fg_credencial_custodia_username ON public.fg_credencial_custodia USING btree (lower((username)::text));

CREATE INDEX idx_fg_perfil_permiso_perfil ON public.fg_perfil_permiso USING btree (perfil_clave);

CREATE INDEX idx_fg_perfil_permiso_permiso ON public.fg_perfil_permiso USING btree (permiso_clave);

CREATE INDEX idx_fg_usuario_credencial_username ON public.fg_usuario_credencial USING btree (lower((username)::text));

CREATE INDEX idx_fg_usuario_mfa_username ON public.fg_usuario_mfa USING btree (lower((username)::text));

CREATE INDEX idx_fg_usuario_perfil_nombre ON public.fg_usuario_perfil USING btree (nombre_razon_social, apellidos, nombres);

CREATE INDEX idx_fg_usuario_persona_nrodocumento ON public.fg_usuario USING btree (persona_nrodocumentoidentidad) WHERE (persona_nrodocumentoidentidad IS NOT NULL);

CREATE INDEX idx_fg_usuario_sesion_user_active ON public.fg_usuario_sesion USING btree (usuario_username, isactive);

CREATE INDEX ix_fg_usuario_sesion_planta_key ON public.fg_usuario_sesion USING btree (planta_key) WHERE (planta_key IS NOT NULL);

END $faregas$;

-- ---- Empresas, sedes y configuración ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

CREATE INDEX idx_fg_empresa_facturador_activo ON public.fg_empresa_facturador USING btree (empresa_key, proveedor, entorno, activo);

CREATE INDEX idx_fg_empresa_listado ON public.fg_empresa USING btree (activo DESC, nombre);

CREATE INDEX idx_fg_planta_empresa ON public.fg_planta USING btree (empresa_key, activo, nombre);

CREATE UNIQUE INDEX uq_fg_ejecutivo_nombre ON public.fg_ejecutivo USING btree (lower(btrim((nombre)::text)));

CREATE UNIQUE INDEX uq_fg_empresa_ruc ON public.fg_empresa USING btree (ruc) WHERE (ruc IS NOT NULL);

CREATE UNIQUE INDEX uq_fg_taller_autorizado_planta ON public.fg_taller_autorizado USING btree (planta_key) WHERE (planta_key IS NOT NULL);

END $faregas$;

-- ---- Clientes y vehículos ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

CREATE INDEX idx_fg_vehiculo_numero_motor ON public.fg_vehiculo USING btree (upper((numero_motor)::text)) WHERE (numero_motor IS NOT NULL);

CREATE INDEX idx_fg_vehiculo_vin ON public.fg_vehiculo USING btree (upper((vin)::text)) WHERE (vin IS NOT NULL);

END $faregas$;

-- ---- Servicios, productos y tarifas ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

CREATE INDEX idx_fg_producto_facturacion_categoria ON public.fg_producto_facturacion USING btree (categoria_id, activo);

CREATE INDEX idx_fg_producto_facturacion_descripcion ON public.fg_producto_facturacion USING btree (descripcion);

CREATE INDEX idx_fg_producto_facturacion_filtros ON public.fg_producto_facturacion USING btree (activo, es_para_venta, unidad);

CREATE INDEX idx_fg_servicio_categoria ON public.fg_servicio USING btree (categoria_id);

CREATE INDEX idx_fg_tarifa_producto_facturacion ON public.fg_tarifa USING btree (producto_facturacion_id);

CREATE INDEX idx_fg_tarifa_servicio ON public.fg_tarifa USING btree (servicio_id);

CREATE INDEX ix_fg_producto_sede_catalogo ON public.fg_producto_sede USING btree (planta_key, activo, orden, producto_facturacion_id);

CREATE UNIQUE INDEX uk_fg_tarifa_planta_servicio ON public.fg_tarifa USING btree (planta_key, servicio_id);

END $faregas$;

-- ---- Descuentos ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

CREATE INDEX idx_fg_descom_cert ON public.fg_descuentocomprobante USING btree (certificado_id);

CREATE INDEX idx_fg_descom_descli ON public.fg_descuentocomprobante USING btree (descuento_cliente_id);

CREATE INDEX idx_fg_descom_descuento_id ON public.fg_descuentocomprobante USING btree (descuento_id);

CREATE INDEX idx_fg_descom_estado ON public.fg_descuentocomprobante USING btree (estado);

CREATE INDEX idx_fg_descuentocliente_doc ON public.fg_descuentocliente USING btree (nro_documento);

CREATE INDEX idx_fg_descuentocliente_placa ON public.fg_descuentocliente USING btree (placa);

CREATE INDEX idx_fg_descuentocliente_planta ON public.fg_descuentocliente USING btree (planta_key);

CREATE INDEX idx_fg_descuentodetalle_codigo ON public.fg_descuentodetalle USING btree (descuento_cliente_id);

CREATE INDEX idx_fg_descuentodetalle_planta_servicio ON public.fg_descuentodetalle USING btree (planta_key, servicio_id);

CREATE INDEX ix_fg_descuento_ejecutivo ON public.fg_descuento USING btree (ejecutivo_id) WHERE (ejecutivo_id IS NOT NULL);

CREATE UNIQUE INDEX uq_fg_descom_certificado_activo ON public.fg_descuentocomprobante USING btree (certificado_id) WHERE ((estado)::text = ANY (ARRAY[('RESERVADO'::character varying)::text, ('APLICADO'::character varying)::text]));

CREATE UNIQUE INDEX uq_fg_descuento_codigo_upper ON public.fg_descuento USING btree (upper(btrim((codigo)::text)));

CREATE UNIQUE INDEX uq_fg_descuentocliente_codigo_upper ON public.fg_descuentocliente USING btree (upper(btrim((codigo)::text)));

CREATE UNIQUE INDEX uq_fg_descuentodetalle_descuento_sede_servicio ON public.fg_descuentodetalle USING btree (descuento_id, planta_key, servicio_id) WHERE (descuento_cliente_id IS NULL);

END $faregas$;

-- ---- Certificados ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

CREATE INDEX idx_fg_cert_titular_cli ON public.fg_certificado_titular USING btree (cliente_id);

CREATE INDEX idx_fg_cert_ver_certificado ON public.fg_certificado_version USING btree (certificado_id, numero_version DESC);

CREATE INDEX idx_fg_cert_ver_estado ON public.fg_certificado_version USING btree (estado_version, fecha_version DESC);

CREATE INDEX idx_fg_cert_ver_solicitud ON public.fg_certificado_version USING btree (solicitud_id);

CREATE INDEX idx_fg_certificado_anulado ON public.fg_certificado USING btree (estado, fecha_anulacion DESC) WHERE ((estado)::text = 'ANULADO'::text);

CREATE INDEX idx_fg_certificado_cli ON public.fg_certificado USING btree (cliente_id);

CREATE INDEX idx_fg_certificado_estado ON public.fg_certificado USING btree (estado);

CREATE INDEX idx_fg_certificado_fecha ON public.fg_certificado USING btree (fecha_emision);

CREATE INDEX idx_fg_certificado_planta ON public.fg_certificado USING btree (planta_key);

CREATE INDEX idx_fg_certificado_solicitud_anulacion ON public.fg_certificado USING btree (solicitud_anulacion_id) WHERE (solicitud_anulacion_id IS NOT NULL);

CREATE INDEX idx_fg_certificado_tipo ON public.fg_certificado USING btree (tipo_certificado_clave);

CREATE INDEX ix_fg_certificado_borradores_panel ON public.fg_certificado USING btree (planta_key, estado, fecha_modificacion DESC, id DESC);

CREATE INDEX ix_fg_certificado_panel_fecha_creacion ON public.fg_certificado USING btree (planta_key, estado, fecha_creacion DESC, id DESC);

CREATE UNIQUE INDEX uq_fg_cert_ver_unica_vigente ON public.fg_certificado_version USING btree (certificado_id) WHERE (es_vigente = true);

END $faregas$;

-- ---- Rectificación, duplicado y esquela ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

CREATE INDEX idx_fg_certificado_duplicado_busqueda ON public.fg_certificado_duplicado USING btree (planta_key, placa, tipo_certificado_clave, modalidad, fecha_emision_snapshot DESC);

CREATE INDEX idx_fg_certificado_duplicado_estado ON public.fg_certificado_duplicado USING btree (estado, fecha_solicitud DESC);

CREATE INDEX idx_fg_certificado_duplicado_original ON public.fg_certificado_duplicado USING btree (certificado_original_id);

CREATE INDEX idx_fg_solicitud_cert_tipo_estado ON public.fg_solicitud_operacion USING btree (certificado_id, tipo_operacion, estado, fecha_solicitud DESC);

CREATE INDEX idx_fg_solicitud_ejecutor ON public.fg_solicitud_operacion USING btree (usuario_ejecucion, fecha_ejecucion DESC) WHERE (usuario_ejecucion IS NOT NULL);

CREATE INDEX idx_fg_solicitud_empresa ON public.fg_solicitud_operacion USING btree (empresa_key, fecha_solicitud DESC);

CREATE INDEX idx_fg_solicitud_estado ON public.fg_solicitud_operacion USING btree (estado, fecha_solicitud DESC);

CREATE INDEX idx_fg_solicitud_evento_historial ON public.fg_solicitud_operacion_evento USING btree (solicitud_id, fecha_evento, id);

CREATE INDEX idx_fg_solicitud_planta ON public.fg_solicitud_operacion USING btree (planta_key, fecha_solicitud DESC);

CREATE INDEX idx_fg_solicitud_solicitante ON public.fg_solicitud_operacion USING btree (usuario_solicitante, fecha_solicitud DESC);

CREATE INDEX idx_fg_solicitud_tipo ON public.fg_solicitud_operacion USING btree (tipo_operacion, fecha_solicitud DESC);

CREATE INDEX ix_fg_certificado_esquela_facturacion ON public.fg_certificado_esquela USING btree (facturacion_id);

CREATE INDEX ix_fg_certificado_esquela_fecha ON public.fg_certificado_esquela USING btree (planta_key, fecha_creacion DESC);

CREATE INDEX ix_fg_certificado_esquela_raiz ON public.fg_certificado_esquela USING btree (raiz_certificado_id);

CREATE UNIQUE INDEX uq_fg_certificado_duplicado_pendiente_usuario ON public.fg_certificado_duplicado USING btree (certificado_original_id, solicitado_por) WHERE ((estado)::text = 'PENDIENTE_PAGO'::text);

CREATE UNIQUE INDEX uq_fg_certificado_esquela_documento_vigente ON public.fg_certificado_esquela_documento USING btree (esquela_id) WHERE vigente;

CREATE UNIQUE INDEX uq_fg_certificado_esquela_origen_activa ON public.fg_certificado_esquela USING btree (origen_certificado_id) WHERE ((estado)::text = ANY ((ARRAY['BORRADOR'::character varying, 'EMITIDO'::character varying])::text[]));

CREATE UNIQUE INDEX uq_fg_solicitud_activa_certificado ON public.fg_solicitud_operacion USING btree (certificado_id) WHERE ((certificado_id IS NOT NULL) AND ((estado)::text = ANY (ARRAY[('PENDIENTE_APROBACION'::character varying)::text, ('APROBADA'::character varying)::text, ('EN_EJECUCION'::character varying)::text, ('REQUIERE_INTERVENCION'::character varying)::text])));

CREATE UNIQUE INDEX uq_fg_solicitud_activa_facturacion ON public.fg_solicitud_operacion USING btree (facturacion_id) WHERE ((facturacion_id IS NOT NULL) AND ((estado)::text = ANY (ARRAY[('PENDIENTE_APROBACION'::character varying)::text, ('APROBADA'::character varying)::text, ('EN_EJECUCION'::character varying)::text, ('REQUIERE_INTERVENCION'::character varying)::text])));

END $faregas$;

-- ---- Ventas, caja y pagos ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

CREATE INDEX fg_pago_confirmacion_periodo_idx ON public.fg_pago_confirmacion USING btree (planta_key, fecha_efectiva);

CREATE INDEX fg_pago_devolucion_credito_idx ON public.fg_pago_devolucion USING btree (credito_id);

CREATE INDEX fg_pago_devolucion_detalle_pago_idx ON public.fg_pago_devolucion_detalle USING btree (pago_id);

CREATE INDEX fg_pago_devolucion_periodo_idx ON public.fg_pago_devolucion USING btree (planta_key, fecha_efectiva);

CREATE INDEX idx_fg_pago_fecha ON public.fg_pago USING btree (fechacreacion);

CREATE INDEX idx_fg_pago_orden ON public.fg_pago USING btree (orden_pago_id);

CREATE INDEX idx_fg_pago_tipo ON public.fg_pago USING btree (tipocontado_key);

CREATE INDEX ix_fg_operacion_detalle_operacion ON public.fg_operacion_detalle USING btree (operacion_id, orden);

CREATE INDEX ix_fg_operacion_panel ON public.fg_operacion_comercial USING btree (planta_key, estado, fecha_creacion DESC, id DESC);

CREATE INDEX ix_fg_pago_cuenta_bancaria ON public.fg_pago USING btree (cuenta_bancaria_key) WHERE (cuenta_bancaria_key IS NOT NULL);

CREATE UNIQUE INDEX uq_fg_operacion_detalle_certificado ON public.fg_operacion_detalle USING btree (certificado_id) WHERE (certificado_id IS NOT NULL);

CREATE UNIQUE INDEX uq_fg_orden_pago_operacion ON public.fg_orden_pago USING btree (operacion_id) WHERE (operacion_id IS NOT NULL);

CREATE UNIQUE INDEX ux_fg_cuenta_bancaria_activa ON public.fg_cuenta_bancaria USING btree (empresa_key) WHERE activo;

END $faregas$;

-- ---- Facturación electrónica ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

CREATE INDEX fg_contingencia_correo_pendiente_idx ON public.fg_facturacion_contingencia USING btree (correo_proximo, facturacion_id) WHERE (((estado)::text = 'REGULARIZADO'::text) AND ((correo_estado)::text = 'PENDIENTE'::text));

CREATE INDEX fg_contingencia_fiscal_pendiente_idx ON public.fg_facturacion_contingencia USING btree (siguiente_intento, facturacion_id) WHERE ((estado)::text = 'PENDIENTE'::text);

CREATE INDEX idx_fg_facturacion_detraccion ON public.fg_facturacion USING btree (sujeto_detraccion, detraccion_estado_deposito) WHERE (sujeto_detraccion = true);

CREATE INDEX idx_fg_facturacion_detraccion_constancia ON public.fg_facturacion USING btree (detraccion_constancia_nro) WHERE (detraccion_constancia_nro IS NOT NULL);

CREATE INDEX idx_fg_facturacion_emisor ON public.fg_facturacion USING btree (empresa_key, entorno_facturador, fecha_creacion DESC);

CREATE INDEX idx_fg_facturacion_estado ON public.fg_facturacion USING btree (estado);

CREATE INDEX idx_fg_facturacion_intento_facturacion ON public.fg_facturacion_intento USING btree (facturacion_id, numero_intento DESC);

CREATE INDEX idx_fg_nota_credito_trabajo_bloqueo ON public.fg_nota_credito_trabajo USING btree (bloqueo_hasta) WHERE ((estado)::text = 'EMITIENDO'::text);

CREATE INDEX idx_fg_nota_credito_trabajo_pendiente ON public.fg_nota_credito_trabajo USING btree (estado, disponible_desde, id) WHERE ((estado)::text = ANY (ARRAY[('EN_COLA'::character varying)::text, ('ESPERANDO_COMPROBANTE'::character varying)::text, ('PENDIENTE_SUNAT'::character varying)::text, ('RESULTADO_INCIERTO'::character varying)::text, ('ERROR'::character varying)::text]));

CREATE INDEX idx_fg_serie_comprobante_listado ON public.fg_serie_comprobante USING btree (planta_key, tipo_comprobante, activo);

CREATE INDEX ix_fg_credito_facturacion ON public.fg_credito USING btree (facturacion_id, fecha_creacion DESC);

CREATE INDEX ix_fg_debito_facturacion ON public.fg_debito USING btree (facturacion_id, fecha_creacion DESC);

CREATE INDEX ix_fg_doc_operacion_anulacion ON public.fg_documento_electronico_operacion USING btree (anulacion_id, fecha_creacion DESC);

CREATE INDEX ix_fg_doc_operacion_credito ON public.fg_documento_electronico_operacion USING btree (credito_id, fecha_creacion DESC);

CREATE INDEX ix_fg_doc_operacion_debito ON public.fg_documento_electronico_operacion USING btree (debito_id, fecha_creacion DESC);

CREATE INDEX ix_fg_doc_operacion_facturacion ON public.fg_documento_electronico_operacion USING btree (facturacion_id, fecha_creacion DESC);

CREATE INDEX ix_fg_facturacion_cuota_vencimiento ON public.fg_facturacion_cuota USING btree (facturacion_id, fecha_pago, numero_cuota);

CREATE INDEX ix_fg_facturacion_pendiente_monitoreo ON public.fg_facturacion USING btree (estado, fecha_ultimo_intento) WHERE ((estado)::text = ANY (ARRAY[('PENDIENTE'::character varying)::text, ('ERROR'::character varying)::text, ('RECHAZADO'::character varying)::text]));

CREATE UNIQUE INDEX uk_fg_serie_comprobante_predeterminada_activa ON public.fg_serie_comprobante USING btree (planta_key, tipo_comprobante, proveedor_emision, entorno_emision) WHERE ((activo = true) AND (es_predeterminada = true));

CREATE UNIQUE INDEX uq_fg_anulacion_credito_activa ON public.fg_documento_anulacion USING btree (credito_id) WHERE ((credito_id IS NOT NULL) AND ((estado)::text = ANY (ARRAY[('BORRADOR'::character varying)::text, ('PENDIENTE'::character varying)::text, ('ACEPTADO'::character varying)::text])));

CREATE UNIQUE INDEX uq_fg_anulacion_debito_activa ON public.fg_documento_anulacion USING btree (debito_id) WHERE ((debito_id IS NOT NULL) AND ((estado)::text = ANY (ARRAY[('BORRADOR'::character varying)::text, ('PENDIENTE'::character varying)::text, ('ACEPTADO'::character varying)::text])));

CREATE UNIQUE INDEX uq_fg_anulacion_facturacion_activa ON public.fg_documento_anulacion USING btree (facturacion_id) WHERE ((facturacion_id IS NOT NULL) AND ((estado)::text = ANY (ARRAY[('BORRADOR'::character varying)::text, ('PENDIENTE'::character varying)::text, ('ACEPTADO'::character varying)::text])));

CREATE UNIQUE INDEX uq_fg_credito_proveedor_codigo_unico ON public.fg_credito USING btree (proveedor, codigo_unico) WHERE (codigo_unico IS NOT NULL);

CREATE UNIQUE INDEX uq_fg_credito_serie_numero ON public.fg_credito USING btree (planta_key, serie, numero) WHERE ((serie IS NOT NULL) AND (numero IS NOT NULL));

CREATE UNIQUE INDEX uq_fg_debito_proveedor_codigo_unico ON public.fg_debito USING btree (proveedor, codigo_unico) WHERE (codigo_unico IS NOT NULL);

CREATE UNIQUE INDEX uq_fg_debito_serie_numero ON public.fg_debito USING btree (planta_key, serie, numero) WHERE ((serie IS NOT NULL) AND (numero IS NOT NULL));

CREATE UNIQUE INDEX uq_fg_facturacion_operacion ON public.fg_facturacion USING btree (operacion_id) WHERE (operacion_id IS NOT NULL);

CREATE UNIQUE INDEX uq_fg_facturacion_proveedor_codigo_unico ON public.fg_facturacion USING btree (proveedor, codigo_unico) WHERE (codigo_unico IS NOT NULL);

CREATE UNIQUE INDEX uq_fg_serie_nubefact_demo_emisor_tipo ON public.fg_serie_comprobante USING btree (empresa_key, tipo_comprobante, entorno_emision) WHERE (((proveedor_emision)::text = 'NUBEFACT'::text) AND ((entorno_emision)::text = 'DEMO'::text) AND (activo = true) AND (es_predeterminada = true));

CREATE UNIQUE INDEX uq_fg_serie_nubefact_empresa_documento ON public.fg_serie_comprobante USING btree (empresa_key, tipo_comprobante, serie) WHERE ((proveedor_emision)::text = 'NUBEFACT'::text);

END $faregas$;

-- ---- Chips e inventario ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

CREATE INDEX fg_inventario_cantidad_movimiento_operacion_idx ON public.fg_inventario_cantidad_movimiento USING btree (operacion_detalle_id) WHERE (operacion_detalle_id IS NOT NULL);

CREATE INDEX fg_inventario_cantidad_movimiento_stock_idx ON public.fg_inventario_cantidad_movimiento USING btree (producto_inventariable_id, planta_key, fecha_creacion, id);

CREATE INDEX idx_fg_chip_codigo_reserva_token ON public.fg_chip_codigo_reserva USING btree (token);

CREATE INDEX idx_fg_chip_codigo_reserva_vencimiento ON public.fg_chip_codigo_reserva USING btree (vence_en);

CREATE INDEX ix_fg_chip_movimiento_chip ON public.fg_chip_movimiento USING btree (chip_id, fecha DESC, id DESC);

CREATE INDEX ix_fg_chip_pendiente_destino ON public.fg_chip_inventario_pendiente USING btree (sede_destino, producto_inventariable_id, fecha DESC) WHERE (sede_destino IS NOT NULL);

CREATE INDEX ix_fg_chip_pendiente_origen ON public.fg_chip_inventario_pendiente USING btree (sede_origen, producto_inventariable_id, fecha DESC);

CREATE INDEX ix_fg_chip_stock ON public.fg_chip USING btree (planta_actual_key, estado, producto_inventariable_id);

CREATE INDEX ix_fg_hoja_ingreso_id ON public.fg_hoja USING btree (ingreso_id);

CREATE INDEX ix_fg_hoja_ingreso_sede ON public.fg_hoja_ingreso USING btree (planta_key, tipo, numero_desde);

CREATE INDEX ix_fg_hoja_mov_kardex ON public.fg_hoja_movimiento USING btree (planta_key, tipo, id DESC);

CREATE INDEX ix_fg_hoja_mov_venta ON public.fg_hoja_movimiento USING btree (venta_id) WHERE (venta_id IS NOT NULL);

CREATE INDEX ix_fg_hoja_sede ON public.fg_hoja USING btree (planta_key, tipo, estado, numero);

CREATE INDEX ix_fg_hoja_venta_id ON public.fg_hoja USING btree (venta_id) WHERE (venta_id IS NOT NULL);

CREATE INDEX ix_fg_hoja_venta_sede ON public.fg_hoja_venta USING btree (planta_key, tipo, numero_desde);

CREATE INDEX ix_fg_producto_inventariable_sede_producto_fiscal ON public.fg_producto_inventariable_sede USING btree (producto_facturacion_id);

CREATE UNIQUE INDEX uk_fg_chip_pendiente_revierte ON public.fg_chip_inventario_pendiente USING btree (revierte_solicitud);

CREATE UNIQUE INDEX uk_fg_hoja_mov_idempotencia ON public.fg_hoja_movimiento USING btree (idempotencia) WHERE (idempotencia IS NOT NULL);

CREATE UNIQUE INDEX uk_fg_hoja_pv_nombre ON public.fg_hoja_punto_venta USING btree (planta_key, upper(btrim((nombre)::text)));

CREATE UNIQUE INDEX uk_fg_hoja_pv_predeterminado ON public.fg_hoja_punto_venta USING btree (planta_key) WHERE (predeterminado AND activo);

CREATE UNIQUE INDEX uk_fg_hoja_taller_nombre ON public.fg_hoja_taller USING btree (upper(btrim((razon_social)::text))) WHERE (ruc IS NULL);

CREATE UNIQUE INDEX uk_fg_hoja_taller_ruc ON public.fg_hoja_taller USING btree (ruc) WHERE (ruc IS NOT NULL);

END $faregas$;

-- ---- Correlativos, hojas y stickers ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

CREATE UNIQUE INDEX fg_correlativo_certificado_activo_idx ON public.fg_correlativo_certificado USING btree (planta_key, tipo_certificado_clave, modalidad) WHERE (activo = true);

CREATE INDEX idx_fg_corr_sede_consumo ON public.fg_correlativo_certificado_sede USING btree (planta_key) WHERE ((estado)::text = 'ACTIVO'::text);

CREATE INDEX idx_fg_corr_sede_estado ON public.fg_correlativo_certificado_sede USING btree (estado, fecha_asignacion);

CREATE INDEX idx_fg_corr_sede_planta ON public.fg_correlativo_certificado_sede USING btree (planta_key, rango_inicio);

CREATE INDEX idx_fg_correlativo_certificado_listado ON public.fg_correlativo_certificado USING btree (planta_key, tipo_certificado_clave, modalidad, activo);

CREATE INDEX ix_fg_central_mov_rectificacion ON public.fg_almacen_central_movimiento USING btree (rectificacion_id) WHERE (rectificacion_id IS NOT NULL);

CREATE INDEX ix_fg_central_mov_serie ON public.fg_almacen_central_movimiento USING btree (serie, recurso, id DESC);

CREATE INDEX ix_fg_corr_alerta_pendiente ON public.fg_correlativo_alerta USING btree (proximo_intento) WHERE ((estado)::text = 'PENDIENTE'::text);

CREATE INDEX ix_fg_corr_inutilizado_rango ON public.fg_correlativo_numero_inutilizado USING btree (rango_id, numero);

CREATE INDEX ix_fg_corr_material_pendiente ON public.fg_correlativo_material_pendiente USING btree (planta_key, id) WHERE (conciliado_en IS NULL);

CREATE INDEX ix_fg_corr_mov_certificado ON public.fg_correlativo_movimiento USING btree (certificado_id);

CREATE INDEX ix_fg_corr_mov_fecha ON public.fg_correlativo_movimiento USING btree (registrado_en DESC, id DESC);

CREATE INDEX ix_fg_corr_mov_rectificacion ON public.fg_correlativo_movimiento USING btree (rectificacion_id) WHERE (rectificacion_id IS NOT NULL);

CREATE INDEX ix_fg_corr_mov_serie ON public.fg_correlativo_movimiento USING btree (planta_key, serie, recurso, id DESC);

CREATE INDEX ix_fg_corr_rect_doc_certificado ON public.fg_correlativo_rectificacion_documento USING btree (certificado_id);

CREATE INDEX ix_fg_corr_rect_doc_estado ON public.fg_correlativo_rectificacion_documento USING btree (rectificacion_id, estado, id);

CREATE INDEX ix_fg_corr_rect_evento ON public.fg_correlativo_rectificacion_evento USING btree (rectificacion_id, id);

CREATE INDEX ix_fg_corr_rect_fecha ON public.fg_correlativo_rectificacion USING btree (id DESC, estado);

CREATE INDEX ix_fg_corr_rect_tramo_rango ON public.fg_correlativo_rectificacion_tramo USING btree (rango_id);

CREATE INDEX ix_fg_corr_reserva_serie ON public.fg_correlativo_reserva USING btree (planta_key, serie, estado, id) WHERE ((estado)::text = ANY ((ARRAY['ACTIVA'::character varying, 'PENDIENTE'::character varying])::text[]));

CREATE INDEX ix_fg_corr_sede_fifo ON public.fg_correlativo_certificado_sede USING btree (planta_key, codigo_dg, fecha_recepcion, rango_inicio, id) WHERE ((estado)::text = 'VIGENTE'::text);

CREATE UNIQUE INDEX uk_fg_corr_ciclo_activo ON public.fg_correlativo_ciclo USING btree (serie) WHERE ((estado)::text = 'ACTIVO'::text);

CREATE UNIQUE INDEX uk_fg_corr_inutilizado_ciclo ON public.fg_correlativo_numero_inutilizado USING btree (serie, ciclo, numero) WHERE (compensado_por_id IS NULL);

CREATE UNIQUE INDEX uk_fg_corr_mov_compensado ON public.fg_correlativo_movimiento USING btree (movimiento_origen_id) WHERE ((tipo)::text = 'COMPENSACION'::text);

CREATE UNIQUE INDEX uk_fg_corr_reserva_duplicado ON public.fg_correlativo_reserva USING btree (duplicado_id) WHERE (((estado)::text <> 'LIBERADA'::text) AND (duplicado_id IS NOT NULL));

CREATE UNIQUE INDEX uk_fg_corr_reserva_emision ON public.fg_correlativo_reserva USING btree (certificado_id) WHERE (((estado)::text <> 'LIBERADA'::text) AND (duplicado_id IS NULL));

CREATE UNIQUE INDEX uk_fg_corr_sede_activo ON public.fg_correlativo_certificado_sede USING btree (planta_key) WHERE ((estado)::text = 'ACTIVO'::text);

END $faregas$;

-- ---- Auditoría y notificaciones ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

CREATE INDEX idx_fg_auditoria_acceso_evento ON public.fg_auditoria_acceso USING btree (evento);

CREATE INDEX idx_fg_auditoria_acceso_fecha_evento ON public.fg_auditoria_acceso USING btree (fecha_evento);

CREATE INDEX idx_fg_auditoria_acceso_username ON public.fg_auditoria_acceso USING btree (username);

CREATE INDEX idx_fg_auditoria_doc_ref ON public.fg_auditoria_acceso USING btree (documento_referencia);

CREATE INDEX idx_fg_auditoria_modulo_fecha ON public.fg_auditoria_acceso USING btree (modulo, fecha_evento DESC);

CREATE INDEX idx_fg_auditoria_resultado ON public.fg_auditoria_acceso USING btree (resultado);

CREATE INDEX idx_fg_notificacion_destinatario_leida ON public.fg_notificacion_destinatario USING btree (leida);

CREATE INDEX idx_fg_notificacion_destinatario_usuario ON public.fg_notificacion_destinatario USING btree (usuario_id);

CREATE INDEX idx_fg_notificacion_evento_clave ON public.fg_notificacion USING btree (evento_clave);

CREATE INDEX idx_fg_notificacion_fecha ON public.fg_notificacion USING btree (fecha_creacion DESC);

CREATE INDEX ix_fg_auditoria_categoria_fecha ON public.fg_auditoria_acceso USING btree (categoria, fecha_evento DESC);

CREATE INDEX ix_fg_auditoria_certificado ON public.fg_auditoria_acceso USING btree (certificado_id, fecha_evento DESC) WHERE (certificado_id IS NOT NULL);

CREATE INDEX ix_fg_auditoria_placa ON public.fg_auditoria_acceso USING btree (placa, fecha_evento DESC) WHERE (placa IS NOT NULL);

END $faregas$;

-- ====================================================================================================
-- 10. VISTAS
-- ====================================================================================================

DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

CREATE VIEW public.fg_certificado_numero AS
 SELECT c.id AS certificado_id,
    c.planta_key,
    c.numero_certificado AS numero,
    true AS vigente,
    c.ciclo_correlativo AS ciclo
   FROM public.fg_certificado c
  WHERE (c.numero_certificado IS NOT NULL)
UNION ALL
 SELECT r.certificado_id,
    r.planta_key,
    r.numero_anterior AS numero,
    false AS vigente,
    r.ciclo_anterior AS ciclo
   FROM public.fg_certificado_reemplazo r;

CREATE VIEW public.fg_pago_caja AS
 SELECT p.id,
    p.baseimponible,
    p.digitotarjeta,
    p.estado,
    p.fechacreacion,
    p.fechdeposito,
    p.igv,
    p.importe,
    p.nrooperacionbanco,
    p.nrooperaciontarjeta,
    p.sendedtooffisis,
    p.orden_pago_id,
    p.cuentacorriente_key,
    p.entidadfinanciera_key,
    p.moneda_key,
    p.tarjeta_key,
    p.tipocontado_key,
    p.modalidad_tarjeta,
    p.cuenta_bancaria_key,
    p.entidad_bancaria_key_snapshot,
    p.entidad_bancaria_nombre_snapshot,
    c.fecha_efectiva,
    c.importe AS importe_confirmado,
    c.usuario AS confirmado_por,
    c.planta_key AS planta_caja_key
   FROM (public.fg_pago p
     JOIN public.fg_pago_confirmacion c ON ((c.pago_id = p.id)));

CREATE VIEW public.fg_pago_historico_pendiente AS
 SELECT p.id AS pago_id,
    o.id AS orden_pago_id,
    COALESCE(c.planta_key, oc.planta_key, v.planta_key) AS planta_key,
    (COALESCE(p.fechacreacion, o.fechacreacion) AT TIME ZONE 'America/Lima'::text) AS fecha_registro,
    p.importe,
    p.tipocontado_key AS medio_pago
   FROM (((((public.fg_pago p
     JOIN public.fg_orden_pago o ON ((o.id = p.orden_pago_id)))
     LEFT JOIN public.fg_certificado c ON ((c.id = o.certificado_id)))
     LEFT JOIN public.fg_operacion_comercial oc ON ((oc.id = o.operacion_id)))
     LEFT JOIN public.fg_venta v ON ((v.id = o.venta_id)))
     CROSS JOIN public.fg_pago_caja_corte corte)
  WHERE (((p.estado)::text = 'CAN'::text) AND ((COALESCE(p.fechacreacion, o.fechacreacion) AT TIME ZONE 'America/Lima'::text) < corte.instalado_en) AND (NOT (EXISTS ( SELECT 1
           FROM public.fg_pago_confirmacion evidencia
          WHERE (evidencia.pago_id = p.id)))));

END $faregas$;

-- ====================================================================================================
-- 11. TRIGGERS
-- ====================================================================================================

-- ---- Certificados ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

CREATE TRIGGER fg_cert_numero_no_reutilizable BEFORE INSERT OR UPDATE OF numero_certificado, ciclo_correlativo ON public.fg_certificado FOR EACH ROW WHEN ((new.numero_certificado IS NOT NULL)) EXECUTE FUNCTION public.fg_cert_numero_no_reutilizable();

END $faregas$;

-- ---- Rectificación, duplicado y esquela ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

CREATE TRIGGER fg_cert_reemplazo_guardia BEFORE INSERT OR DELETE OR UPDATE ON public.fg_certificado_reemplazo FOR EACH ROW EXECUTE FUNCTION public.fg_cert_reemplazo_guardia();

CREATE TRIGGER trg_fg_solicitud_evento_inmutable BEFORE DELETE OR UPDATE ON public.fg_solicitud_operacion_evento FOR EACH ROW EXECUTE FUNCTION public.fg_bloquear_mutacion_solicitud_evento();

END $faregas$;

-- ---- Ventas, caja y pagos ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

CREATE TRIGGER fg_preservar_cuenta_bancaria_trg BEFORE INSERT OR DELETE OR UPDATE ON public.fg_cuenta_bancaria FOR EACH ROW EXECUTE FUNCTION public.fg_preservar_cuenta_bancaria();

CREATE TRIGGER fg_preservar_rotacion_cuenta_trg BEFORE DELETE OR UPDATE ON public.fg_cuenta_bancaria_rotacion FOR EACH ROW EXECUTE FUNCTION public.fg_preservar_rotacion_cuenta();

CREATE TRIGGER fg_validar_cuenta_pago_trg BEFORE INSERT OR UPDATE OF tipocontado_key, cuentacorriente_key, entidadfinanciera_key, cuenta_bancaria_key, entidad_bancaria_key_snapshot, entidad_bancaria_nombre_snapshot, nrooperacionbanco, fechdeposito ON public.fg_pago FOR EACH ROW EXECUTE FUNCTION public.fg_validar_cuenta_pago();

END $faregas$;

-- ---- Facturación electrónica ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

CREATE TRIGGER fg_hoja_seguir_comprobante AFTER INSERT OR UPDATE OF estado ON public.fg_facturacion FOR EACH ROW EXECUTE FUNCTION public.fg_hoja_seguir_comprobante();

END $faregas$;

-- ---- Chips e inventario ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

CREATE TRIGGER fg_chip_central_aplicar BEFORE INSERT ON public.fg_chip_almacen_central FOR EACH ROW EXECUTE FUNCTION public.fg_chip_central_aplicar();

CREATE CONSTRAINT TRIGGER fg_chip_central_contraparte AFTER INSERT ON public.fg_chip_almacen_central DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.fg_chip_central_contraparte();

CREATE TRIGGER fg_chip_central_inmutable BEFORE DELETE OR UPDATE OR TRUNCATE ON public.fg_chip_almacen_central FOR EACH STATEMENT EXECUTE FUNCTION public.fg_corr_movimiento_inmutable();

CREATE TRIGGER fg_chip_pendiente_guardia BEFORE INSERT ON public.fg_chip_inventario_pendiente FOR EACH ROW EXECUTE FUNCTION public.fg_chip_pendiente_guardia();

CREATE TRIGGER fg_chip_pendiente_inmutable BEFORE DELETE OR UPDATE OR TRUNCATE ON public.fg_chip_inventario_pendiente FOR EACH STATEMENT EXECUTE FUNCTION public.fg_corr_movimiento_inmutable();

CREATE TRIGGER fg_hoja_ingreso_sede BEFORE INSERT ON public.fg_hoja_ingreso FOR EACH ROW EXECUTE FUNCTION public.fg_hoja_sede_habilitada();

CREATE TRIGGER fg_hoja_movimiento_aplicar BEFORE INSERT ON public.fg_hoja_movimiento FOR EACH ROW EXECUTE FUNCTION public.fg_hoja_movimiento_aplicar();

CREATE TRIGGER fg_hoja_movimiento_inmutable BEFORE DELETE OR UPDATE OR TRUNCATE ON public.fg_hoja_movimiento FOR EACH STATEMENT EXECUTE FUNCTION public.fg_corr_movimiento_inmutable();

CREATE TRIGGER fg_hoja_venta_sede BEFORE INSERT ON public.fg_hoja_venta FOR EACH ROW EXECUTE FUNCTION public.fg_hoja_sede_habilitada();

CREATE TRIGGER fg_inventario_cantidad_movimiento_inmutable BEFORE DELETE OR UPDATE ON public.fg_inventario_cantidad_movimiento FOR EACH ROW EXECUTE FUNCTION public.fg_bloquear_mutacion_movimiento_inventario_cantidad();

END $faregas$;

-- ---- Correlativos, hojas y stickers ----
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

CREATE TRIGGER fg_central_aplicar BEFORE INSERT ON public.fg_almacen_central_movimiento FOR EACH ROW EXECUTE FUNCTION public.fg_central_aplicar();

CREATE CONSTRAINT TRIGGER fg_central_contraparte AFTER INSERT ON public.fg_almacen_central_movimiento DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.fg_central_contraparte();

CREATE TRIGGER fg_central_guardia_rectificacion BEFORE INSERT ON public.fg_almacen_central_movimiento FOR EACH ROW EXECUTE FUNCTION public.fg_central_guardia_rectificacion();

CREATE TRIGGER fg_central_guardia_sede BEFORE INSERT ON public.fg_correlativo_certificado_sede FOR EACH ROW EXECUTE FUNCTION public.fg_central_guardia_sede();

CREATE TRIGGER fg_central_inmutable BEFORE DELETE OR UPDATE OR TRUNCATE ON public.fg_almacen_central_movimiento FOR EACH STATEMENT EXECUTE FUNCTION public.fg_corr_movimiento_inmutable();

CREATE TRIGGER fg_corr_aplicar_movimiento BEFORE INSERT ON public.fg_correlativo_movimiento FOR EACH ROW EXECUTE FUNCTION public.fg_corr_aplicar_movimiento();

CREATE TRIGGER fg_corr_ciclo_fijar BEFORE INSERT OR UPDATE OF ciclo ON public.fg_correlativo_certificado_sede FOR EACH ROW EXECUTE FUNCTION public.fg_corr_ciclo_fijar();

CREATE TRIGGER fg_corr_ciclo_fijar BEFORE INSERT ON public.fg_correlativo_movimiento FOR EACH ROW EXECUTE FUNCTION public.fg_corr_ciclo_fijar();

CREATE TRIGGER fg_corr_ciclo_fijar BEFORE INSERT ON public.fg_correlativo_numero_inutilizado FOR EACH ROW EXECUTE FUNCTION public.fg_corr_ciclo_fijar();

CREATE TRIGGER fg_corr_ciclo_guardia BEFORE INSERT OR DELETE OR UPDATE ON public.fg_correlativo_ciclo FOR EACH ROW EXECUTE FUNCTION public.fg_corr_ciclo_guardia();

CREATE TRIGGER fg_corr_guardia BEFORE INSERT OR DELETE OR UPDATE ON public.fg_correlativo_certificado_sede FOR EACH ROW EXECUTE FUNCTION public.fg_corr_guardia();

CREATE TRIGGER fg_corr_guardia_origen BEFORE INSERT ON public.fg_correlativo_movimiento FOR EACH ROW EXECUTE FUNCTION public.fg_corr_guardia_origen();

CREATE TRIGGER fg_corr_material_guardia BEFORE INSERT OR DELETE OR UPDATE ON public.fg_correlativo_material_pendiente FOR EACH ROW EXECUTE FUNCTION public.fg_corr_material_guardia();

CREATE TRIGGER fg_corr_movimiento_inmutable BEFORE DELETE OR UPDATE OR TRUNCATE ON public.fg_correlativo_movimiento FOR EACH STATEMENT EXECUTE FUNCTION public.fg_corr_movimiento_inmutable();

CREATE TRIGGER fg_corr_rect_documento_guardia BEFORE INSERT OR DELETE OR UPDATE ON public.fg_correlativo_rectificacion_documento FOR EACH ROW EXECUTE FUNCTION public.fg_corr_rect_documento_guardia();

CREATE TRIGGER fg_corr_rect_evento_inmutable BEFORE DELETE OR UPDATE OR TRUNCATE ON public.fg_correlativo_rectificacion_evento FOR EACH STATEMENT EXECUTE FUNCTION public.fg_corr_movimiento_inmutable();

CREATE TRIGGER fg_corr_rect_guardia BEFORE INSERT OR DELETE OR UPDATE ON public.fg_correlativo_rectificacion FOR EACH ROW EXECUTE FUNCTION public.fg_corr_rect_guardia();

CREATE TRIGGER fg_corr_reinicio_inmutable BEFORE DELETE OR UPDATE OR TRUNCATE ON public.fg_correlativo_reinicio FOR EACH STATEMENT EXECUTE FUNCTION public.fg_corr_movimiento_inmutable();

END $faregas$;

-- ====================================================================================================
-- 12. COMENTARIOS
-- ====================================================================================================

DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

COMMENT ON FUNCTION public.fg_chip_pendiente_guardia() IS 'FAREGAS_CENTRAL021';

COMMENT ON TABLE public.fg_almacen_central_movimiento IS 'FAREGAS_ALMACEN020';

COMMENT ON TABLE public.fg_auditoria_acceso IS 'Bitácora inmutable de accesos y operaciones relevantes del subsistema FAREGAS';

COMMENT ON COLUMN public.fg_auditoria_acceso.datos IS 'Resumen técnico no sensible del evento; no debe almacenar contraseñas, tokens ni datos completos de pago';

COMMENT ON COLUMN public.fg_auditoria_acceso.perfil IS 'Perfil histórico que tenía el usuario al momento de la operación';

COMMENT ON COLUMN public.fg_auditoria_acceso.usuario_id IS 'ID del usuario en fg_usuario que ejecutó la acción';

COMMENT ON COLUMN public.fg_auditoria_acceso.modulo IS 'Módulo funcional de FAREGAS (CERTIFICADOS, FACTURACION, PAGOS, etc.)';

COMMENT ON COLUMN public.fg_auditoria_acceso.resultado IS 'Resultado del evento: EXITO, ERROR, RECHAZADO, ADVERTENCIA';

COMMENT ON COLUMN public.fg_auditoria_acceso.motivo_error IS 'Descripción técnica o mensaje de error en caso de fallo';

COMMENT ON COLUMN public.fg_auditoria_acceso.documento_referencia IS 'Identificador visible del documento: serie-correlativo, placa, o clave';

COMMENT ON COLUMN public.fg_auditoria_acceso.es_automatico IS 'Indica si la acción fue generada por worker/cron job o por usuario humano';

COMMENT ON COLUMN public.fg_auditoria_acceso.correlacion_id IS 'Identificador de correlación o sesión para trazabilidad distribuida';

COMMENT ON COLUMN public.fg_auditoria_acceso.datos_previos IS 'Snapshot de los valores auditables antes de la modificación';

COMMENT ON COLUMN public.fg_auditoria_acceso.datos_nuevos IS 'Snapshot de los valores auditables después de la modificación';

COMMENT ON COLUMN public.fg_certificado.fecha_hora_emision IS 'Instante real de emisión (transacción BORRADOR->EMITIDO). NULL=histórico sin hora.';

COMMENT ON TABLE public.fg_certificado_esquela IS 'FAREGAS_ESQUELA019';

COMMENT ON TABLE public.fg_certificado_esquela_documento IS 'FAREGAS_ESQUELA019';

COMMENT ON COLUMN public.fg_certificado_gnv.observaciones IS 'Observaciones del certificado GNV escritas por el inspector. Opcional. Limite 250 caracteres.';

COMMENT ON TABLE public.fg_certificado_reemplazo IS 'FAREGAS_REEMPLAZO017';

COMMENT ON TABLE public.fg_chip_almacen_central IS 'FAREGAS_ALMACEN020';

COMMENT ON TABLE public.fg_correlativo_certificado IS 'Rangos de numeracion de certificados FAREGAS por sede, tipo y modalidad. Los rangos 100000+ son provisionales de desarrollo.';

COMMENT ON COLUMN public.fg_correlativo_certificado.modalidad IS 'Modalidad exacta del rango: INICIAL, ANUAL o UNICA para Conformidad.';

COMMENT ON TABLE public.fg_correlativo_ciclo IS 'FAREGAS_CICLOS023';

COMMENT ON TABLE public.fg_correlativo_material_pendiente IS 'FAREGAS_MATERIAL017';

COMMENT ON COLUMN public.fg_correlativo_material_pendiente.cantidad_prevista IS 'NULL = el tipo no tiene configurada la cantidad; no se supone ninguna';

COMMENT ON TABLE public.fg_correlativo_movimiento IS 'FAREGAS_KARDEX016';

COMMENT ON TABLE public.fg_correlativo_rectificacion IS 'FAREGAS_RECTIFICACION022';

COMMENT ON COLUMN public.fg_descuento.tipo IS 'Tipo de campaña FAREGAS: CAMPANA, ALIANZA, CONVENIO o PROMOCION';

COMMENT ON COLUMN public.fg_descuento.ejecutivo IS 'Nombre histórico del ejecutivo al momento de registrar el descuento';

COMMENT ON COLUMN public.fg_descuento.ejecutivo_id IS 'Ejecutivo FAREGAS relacionado con la alianza';

COMMENT ON TABLE public.fg_ejecutivo IS 'Catálogo de colaboradores responsables de alianzas FAREGAS';

COMMENT ON COLUMN public.fg_empresa_facturador.credencial_clave IS 'Identificador de variables de entorno; nunca contiene ruta ni token.';

COMMENT ON COLUMN public.fg_facturacion.codigo_unico IS 'Idempotencia Nubefact estable para todos los reintentos de una facturacion.';

COMMENT ON COLUMN public.fg_facturacion.fecha_hora_emision IS 'Instante local de generación del comprobante (registro creado). NULL=sin registro.';

COMMENT ON COLUMN public.fg_orden_pago.fecha_inicio_credito IS 'Fecha inicial del período de crédito capturada en el paso Pago.';

COMMENT ON COLUMN public.fg_orden_pago.fecha_vencimiento_credito IS 'Fecha final del período de crédito capturada en el paso Pago.';

COMMENT ON VIEW public.fg_pago_caja IS 'FAREGAS_CAJA015_CONFIRMADA_20261202';

COMMENT ON VIEW public.fg_pago_historico_pendiente IS 'FAREGAS_CAJA015_HISTORICOS_20261202';

COMMENT ON COLUMN public.fg_producto_facturacion.precio_referencia IS 'Precio de venta unitario del maestro comercial; no reemplaza la tarifa por sede.';

COMMENT ON COLUMN public.fg_producto_facturacion.categoria_id IS 'Categoría funcional principal del producto fiscal. Puede ser NULL solo para datos históricos pendientes de clasificación.';

COMMENT ON COLUMN public.fg_producto_facturacion.codigo_barras IS 'Código de barras opcional proveniente del maestro comercial DMS.';

COMMENT ON COLUMN public.fg_producto_facturacion.codigo_afectacion_isc IS 'Código de afectación ISC opcional del maestro fiscal DMS.';

COMMENT ON COLUMN public.fg_producto_facturacion.imagen_url IS 'URL opcional de la imagen del producto; no almacena binarios.';

COMMENT ON COLUMN public.fg_producto_facturacion.naturaleza_spot IS 'Naturaleza fiscal según SUNAT SPOT: BIEN o SERVICIO. Permite que productos comerciales tributen como servicios bajo código 037 (12%).';

COMMENT ON CONSTRAINT ck_fg_solicitud_documentos ON public.fg_solicitud_operacion IS 'FG019_PREVIA CHECK (((((tipo_operacion)::text = ANY (ARRAY[(''ANULAR_CERTIFICADO''::character varying)::text, (''RECTIFICAR_CERTIFICADO''::character varying)::text])) AND (certificado_id IS NOT NULL)) OR (((tipo_operacion)::text = ANY (ARRAY[(''ANULAR_COMPROBANTE''::character varying)::text, (''RECTIFICAR_COMPROBANTE''::character varying)::text])) AND (facturacion_id IS NOT NULL)) OR (((tipo_operacion)::text = ''ANULAR_AMBOS''::text) AND (certificado_id IS NOT NULL)) OR (((tipo_operacion)::text = ''RECTIFICAR_AMBOS''::text) AND (certificado_id IS NOT NULL) AND (facturacion_id IS NOT NULL)) OR (((tipo_operacion)::text = ''EMITIR_NOTA_CREDITO''::text) AND (certificado_id IS NOT NULL) AND (facturacion_id IS NOT NULL))))';

COMMENT ON CONSTRAINT ck_fg_solicitud_tipo ON public.fg_solicitud_operacion IS 'FG019_PREVIA CHECK (((tipo_operacion)::text = ANY (ARRAY[(''ANULAR_CERTIFICADO''::character varying)::text, (''ANULAR_COMPROBANTE''::character varying)::text, (''ANULAR_AMBOS''::character varying)::text, (''EMITIR_NOTA_CREDITO''::character varying)::text, (''RECTIFICAR_CERTIFICADO''::character varying)::text, (''RECTIFICAR_COMPROBANTE''::character varying)::text, (''RECTIFICAR_AMBOS''::character varying)::text])))';

COMMENT ON TABLE public.fg_usuario_mfa IS 'Almacén de segundo factor TOTP (RFC 6238) y códigos de recuperación únicos para administradores FAREGAS.';

END $faregas$;

-- ====================================================================================================
-- 13. CATÁLOGOS INDISPENSABLES
-- ====================================================================================================

DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;

INSERT INTO public.fg_perfil (clave, nombre, visible) VALUES
    ('ADMINISTRADOR', 'ADMINISTRADOR', TRUE),
    ('AMINISTRADOR', 'ADMINISTRADOR', TRUE),
    ('CAJERO', 'CAJERO', TRUE),
    ('CERTIFICADOR', 'CERTIFICADOR', TRUE),
    ('CONSULTA', 'CONSULTA', TRUE),
    ('CONTADOR', 'CONTADOR', TRUE),
    ('JEFE_PLANTA', 'Jefe de Planta', TRUE),
    ('OPERADOR', 'operador/emisor/ventas', TRUE),
    ('SISTEMAS', 'Sistemas', TRUE),
    ('SUPERVISOR', 'SUPERVISOR', TRUE),
    ('TALLER', 'TALLER', TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO public.fg_permiso (clave, nombre, modulo, descripcion, activo) VALUES
    ('CHIPS_BAJA', 'Dar de baja chips', 'FAREGAS', 'Dar de baja chips disponibles', TRUE),
    ('CHIPS_CONFIGURAR', 'Configurar productos inventariables', 'FAREGAS', 'Crear y editar productos inventariables y su disponibilidad por sede', TRUE),
    ('CHIPS_INGRESAR', 'Ingresar chips al inventario', 'FAREGAS', 'Registrar compras y stock inicial de chips', TRUE),
    ('CHIPS_TRANSFERIR', 'Transferir chips entre sedes', 'FAREGAS', 'Transferir chips disponibles a otras sedes autorizadas', TRUE),
    ('CHIPS_VENDER', 'Vender chips sueltos', 'FAREGAS', 'Vender chips a talleres autorizados', TRUE),
    ('CHIPS_VER', 'Consultar inventario de chips', 'FAREGAS', 'Ver stock y movimientos de chips en las sedes asignadas', TRUE),
    ('CONFIGURACION_CATEGORIAS', 'Configurar categorías', 'FAREGAS', 'Administrar categorías de servicios', TRUE),
    ('CONFIGURACION_EMPRESAS', 'Configurar empresas', 'FAREGAS', 'Administrar empresas emisoras y facturadores', TRUE),
    ('CONFIGURACION_PRODUCTOS', 'Configurar productos', 'FAREGAS', 'Administrar productos de facturación y mapeos DMS', TRUE),
    ('CONFIGURACION_SEDES', 'Configurar sedes', 'FAREGAS', 'Administrar configuración operativa de sedes', TRUE),
    ('CONFIGURACION_SERIES', 'Configurar series', 'FAREGAS', 'Administrar series de comprobantes por sede y tipo', TRUE),
    ('CONFIGURACION_SERVICIOS', 'Configurar servicios', 'FAREGAS', 'Administrar servicios prestados en sedes', TRUE),
    ('CONFIGURACION_TARIFAS', 'Configurar tarifas', 'FAREGAS', 'Administrar tarifas y precios por sede', TRUE),
    ('DASHBOARD_EXPORTAR', 'Exportar métricas de gestión', 'FAREGAS', 'Exportar reportes del panel de control de FAREGAS', TRUE),
    ('DASHBOARD_GLOBAL', 'Ver métricas de todas las sedes', 'FAREGAS', 'Acceder a métricas consolidadas de todas las sedes en el dashboard', TRUE),
    ('DASHBOARD_SEDE', 'Ver métricas de sedes asignadas', 'FAREGAS', 'Acceder a métricas de las sedes asignadas en el dashboard', TRUE),
    ('DESCUENTOS_ADMINISTRAR', 'Administrar descuentos comerciales', 'FAREGAS', 'Crear, editar y activar reglas comerciales de descuento y convenios', TRUE),
    ('FAREGAS_ANULAR_COMPROBANTE', 'Anular comprobante electrónico FAREGAS', 'FAREGAS', 'Permite iniciar la baja fiscal de comprobantes electrónicos FAREGAS; no incluye rectificaciones ni notas de crédito.', TRUE),
    ('FAREGAS_CERTIFICADO_ANULAR_EJECUTAR', 'Ejecutar anulación técnica de certificado', 'FAREGAS', 'Aplica en base de datos la anulación técnica del certificado luego de verificaciones fiscales y de flujo.', TRUE),
    ('FAREGAS_CERTIFICADO_RECTIFICAR_EJECUTAR', 'Ejecutar rectificación técnica de certificado', 'FAREGAS', 'Aplica la versión rectificada vigente del certificado manteniendo el histórico inmutable.', TRUE),
    ('FAREGAS_CHIPS_CENTRAL_DISTRIBUIR', 'Almacen central de chips: distribuir a sedes', 'FAREGAS', 'Distribuye chips a las sedes asignadas al usuario. Requiere consultar el almacen central de chips', TRUE),
    ('FAREGAS_CHIPS_CENTRAL_RECIBIR', 'Almacen central de chips: registrar recepciones', 'FAREGAS', 'Registra y anula recepciones generales de chips. Requiere consultar el almacen central de chips', TRUE),
    ('FAREGAS_CHIPS_CENTRAL_VER', 'Almacen central de chips: consultar', 'FAREGAS', 'Consulta saldos y Kardex del almacen central de chips. Requiere el submodulo Inventario y Kardex', TRUE),
    ('FAREGAS_CONFIRMAR_DEVOLUCION', 'Confirmar devolución de caja', 'FAREGAS', 'Registrar un reintegro de dinero, con evidencia y alcance por sede', TRUE),
    ('FAREGAS_CORRELATIVOS_ACTIVAR', 'Correlativos: activar sedes y regularizar rangos mixtos', 'FAREGAS', 'Activa o desactiva una sede y regulariza su rango mixto. Requiere el submodulo Correlativos', TRUE),
    ('FAREGAS_CORRELATIVOS_AJUSTAR', 'Correlativos: ajustes, perdidas, deterioros e inutilizaciones', 'FAREGAS', 'Registra ajustes, perdidas, deterioros e inutilizaciones en el kardex. Requiere el submodulo Correlativos', TRUE),
    ('FAREGAS_CORRELATIVOS_CENTRAL_DISTRIBUIR', 'Almacen central de correlativos: distribuir a sedes', 'FAREGAS', 'Distribuye correlativos, hojas y stickers a las sedes asignadas al usuario. Requiere consultar el almacen central', TRUE),
    ('FAREGAS_CORRELATIVOS_CENTRAL_RECIBIR', 'Almacen central de correlativos: registrar recepciones', 'FAREGAS', 'Registra y anula recepciones centrales de correlativos y materiales. Requiere consultar el almacen central', TRUE),
    ('FAREGAS_CORRELATIVOS_CENTRAL_VER', 'Almacen central de correlativos: consultar', 'FAREGAS', 'Consulta saldos y Kardex centrales de correlativos, hojas y stickers. Requiere el submodulo Correlativos', TRUE),
    ('FAREGAS_CORRELATIVOS_CERRAR', 'Correlativos: cerrar, anular y archivar rangos', 'FAREGAS', 'Cierra rangos, anula los que no tienen uso y archiva los terminados. Requiere el submodulo Correlativos', TRUE),
    ('FAREGAS_CORRELATIVOS_COMPENSAR', 'Correlativos: compensar movimientos', 'FAREGAS', 'Corrige un movimiento del kardex con su compensacion. Requiere el submodulo Correlativos', TRUE),
    ('FAREGAS_CORRELATIVOS_CONFIGURAR', 'Correlativos: configurar hojas y stickers (todas las sedes)', 'FAREGAS', 'Define cuantas hojas y stickers consume cada tipo, para todas las sedes. Requiere el submodulo Correlativos', TRUE),
    ('FAREGAS_CORRELATIVOS_RECTIFICAR', 'Rectificar correlativos', 'FAREGAS', 'Corrige un rango de correlativos mal registrado, con la anulacion de sus certificados y comprobantes. Requiere el submodulo Correlativos', TRUE),
    ('FAREGAS_CORRELATIVOS_REINICIAR', 'Reiniciar rangos de correlativos', 'FAREGAS', 'Cierra el ciclo de numeracion de un codigo DG y abre otro. Requiere el submodulo Correlativos y ver el Almacen central', TRUE),
    ('FAREGAS_ESQUELA_DOCUMENTOS', 'Certificación por esquela: consultar documentos', 'FAREGAS', 'Descarga los documentos de esquela de sus sedes', TRUE),
    ('FAREGAS_ESQUELA_EMITIR', 'Certificación por esquela: emitir', 'FAREGAS', 'Emite el certificado por esquela o registra que la reinspección resultó desaprobada', TRUE),
    ('FAREGAS_ESQUELA_HISTORIAL', 'Certificación por esquela: consultar historial de reemplazos', 'FAREGAS', 'Consulta la cadena de reemplazos por esquela y su detalle', TRUE),
    ('FAREGAS_ESQUELA_REGISTRAR', 'Certificación por esquela: registrar', 'FAREGAS', 'Busca la operación original, abre la certificación por esquela y adjunta el documento. Requiere Inicio', TRUE),
    ('FAREGAS_HOJAS_ADMINISTRAR', 'Administrar hojas para venta', 'FAREGAS', 'Precios, productos, puntos de venta, talleres vendedores, ajustes y devoluciones de hojas. Requiere el submodulo Inventario por sede', TRUE),
    ('FAREGAS_NOTA_CREDITO', 'Emitir nota de crédito', 'FAREGAS', 'Permite preparar y emitir notas de crédito electrónicas vinculadas a comprobantes de FAREGAS.', TRUE),
    ('FAREGAS_NOTA_CREDITO_APROBAR', 'Aprobar solicitudes de nota de crédito', 'FAREGAS', 'Permite aprobar solicitudes de nota de crédito creadas por sedes u operadores.', TRUE),
    ('FAREGAS_NOTA_CREDITO_AUTOAPROBAR', 'Aprobación automática de nota de crédito', 'FAREGAS', 'Permite que notas de crédito bajo umbral o reglas específicas no requieran aprobación de un tercero.', TRUE),
    ('FAREGAS_NOTIFICACION_CORRELATIVOS_RECIBIR', 'Recibir alertas de correlativos', 'FAREGAS', 'Recibe en la campanita los avisos de stock bajo o agotado de sus sedes', TRUE),
    ('FAREGAS_NOTIFICACION_CORTESIA_RECIBIR', 'Recibir notificaciones de cortesías', 'FAREGAS', 'Recibe avisos informativos cuando se emite una cortesía en una sede autorizada. No autoriza a emitir cortesías.', TRUE),
    ('FAREGAS_SOLICITUD_ADMINISTRAR', 'Administrar panel de solicitudes operativas', 'FAREGAS', 'Acceso a la bandeja global de solicitudes de anulación, rectificación y notas de crédito.', TRUE),
    ('FAREGAS_SOLICITUD_APROBAR', 'Aprobar solicitudes operativas', 'FAREGAS', 'Permite autorizar formalmente una solicitud de anulación o rectificación.', TRUE),
    ('FAREGAS_SOLICITUD_AUTOAPROBAR', 'Auto-aprobar solicitudes propias', 'FAREGAS', 'Permite auto-aprobar solicitudes creadas por el mismo usuario cuando la regla lo permite.', TRUE),
    ('FAREGAS_SOLICITUD_AUTOEJECUTAR', 'Auto-ejecutar solicitudes aprobadas', 'FAREGAS', 'Permite disparar la ejecución automática tras la aprobación sin intervención adicional.', TRUE),
    ('FAREGAS_SOLICITUD_CREAR', 'Crear solicitudes administrativas', 'FAREGAS', 'Permite a un operador crear solicitudes de anulación, rectificación o nota de crédito.', TRUE),
    ('FAREGAS_SOLICITUD_RECHAZAR', 'Rechazar solicitudes operativas', 'FAREGAS', 'Permite desestimar o rechazar solicitudes pendientes de aprobación.', TRUE),
    ('FAREGAS_SOLICITUD_VER', 'Consultar solicitudes operativas', 'FAREGAS', 'Ver el estado, historial y trazabilidad de solicitudes de su sede o ámbito.', TRUE),
    ('MENU_AUDITORIA', 'Menú Auditoría', 'FAREGAS', 'Acceso al módulo de auditoría de accesos y operaciones', TRUE),
    ('MENU_CHIPS', 'Menú Chips', 'FAREGAS', 'Acceso al módulo principal de control de chips', TRUE),
    ('MENU_CHIPS_INVENTARIO', 'Submenú Inventario Chips', 'FAREGAS', 'Acceso a inventario y stock físico de chips', TRUE),
    ('MENU_CHIPS_TIPOS', 'Submenú Tipos de Chip', 'FAREGAS', 'Acceso a tipos y especificaciones técnicas de chips', TRUE),
    ('MENU_CHIPS_VENTAS', 'Submenú Ventas Chips', 'FAREGAS', 'Acceso al registro de venta de chips sueltos', TRUE),
    ('MENU_CONFIGURACION', 'Menú Configuración', 'FAREGAS', 'Acceso al menú principal de configuración', TRUE),
    ('MENU_CONFIGURACION_CATALOGO', 'Submenú Catálogo', 'FAREGAS', 'Acceso a catálogos operativos del sistema', TRUE),
    ('MENU_CONFIGURACION_CORRELATIVOS', 'Submenú Correlativos', 'FAREGAS', 'Acceso a correlativos y series de certificados', TRUE),
    ('MENU_CONFIGURACION_EMPRESAS', 'Submenú Empresas', 'FAREGAS', 'Acceso a configuración de empresas y facturadores', TRUE),
    ('MENU_CONFIGURACION_SEDES', 'Submenú Sedes', 'FAREGAS', 'Acceso a administración de sedes y plantas', TRUE),
    ('MENU_CONFIGURACION_TARIFAS', 'Submenú Tarifas', 'FAREGAS', 'Acceso a configuración de tarifas y precios', TRUE),
    ('MENU_DASHBOARD', 'Menú Dashboard', 'FAREGAS', 'Acceso al panel de control y analítica', TRUE),
    ('MENU_DESCUENTOS', 'Menú Descuentos', 'FAREGAS', 'Acceso al módulo de descuentos comerciales y cortesías', TRUE),
    ('MENU_FACTURACION', 'Menú Facturación', 'FAREGAS', 'Acceso al módulo principal de facturación electrónica', TRUE),
    ('MENU_FACTURACION_CLIENTES', 'Submenú Clientes Facturación', 'FAREGAS', 'Acceso a clientes locales de facturación', TRUE),
    ('MENU_FACTURACION_COMPROBANTES', 'Submenú Comprobantes', 'FAREGAS', 'Acceso a comprobantes emitidos y notas de crédito', TRUE),
    ('MENU_FACTURACION_PREPARACION', 'Submenú Preparación Facturación', 'FAREGAS', 'Acceso al flujo de preparación de comprobantes', TRUE),
    ('MENU_FACTURACION_SERIES', 'Submenú Series Facturación', 'FAREGAS', 'Acceso a series de comprobantes electrónicos', TRUE),
    ('MENU_INICIO', 'Menú Inicio', 'FAREGAS', 'Acceso a la pantalla principal del sistema', TRUE),
    ('MENU_USUARIOS', 'Menú Usuarios', 'FAREGAS', 'Acceso a la gestión de usuarios y perfiles', TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO public.fg_perfil_permiso (perfil_clave, permiso_clave) VALUES
    ('ADMINISTRADOR', 'CHIPS_BAJA'),
    ('ADMINISTRADOR', 'CHIPS_CONFIGURAR'),
    ('ADMINISTRADOR', 'CHIPS_INGRESAR'),
    ('ADMINISTRADOR', 'CHIPS_TRANSFERIR'),
    ('ADMINISTRADOR', 'CHIPS_VENDER'),
    ('ADMINISTRADOR', 'CHIPS_VER'),
    ('ADMINISTRADOR', 'CONFIGURACION_CATEGORIAS'),
    ('ADMINISTRADOR', 'CONFIGURACION_EMPRESAS'),
    ('ADMINISTRADOR', 'CONFIGURACION_PRODUCTOS'),
    ('ADMINISTRADOR', 'CONFIGURACION_SEDES'),
    ('ADMINISTRADOR', 'CONFIGURACION_SERIES'),
    ('ADMINISTRADOR', 'CONFIGURACION_SERVICIOS'),
    ('ADMINISTRADOR', 'CONFIGURACION_TARIFAS'),
    ('ADMINISTRADOR', 'DASHBOARD_EXPORTAR'),
    ('ADMINISTRADOR', 'DASHBOARD_GLOBAL'),
    ('ADMINISTRADOR', 'DASHBOARD_SEDE'),
    ('ADMINISTRADOR', 'DESCUENTOS_ADMINISTRAR'),
    ('ADMINISTRADOR', 'FAREGAS_ANULAR_COMPROBANTE'),
    ('ADMINISTRADOR', 'FAREGAS_CERTIFICADO_ANULAR_EJECUTAR'),
    ('ADMINISTRADOR', 'FAREGAS_CERTIFICADO_RECTIFICAR_EJECUTAR'),
    ('ADMINISTRADOR', 'FAREGAS_NOTA_CREDITO'),
    ('ADMINISTRADOR', 'FAREGAS_NOTA_CREDITO_APROBAR'),
    ('ADMINISTRADOR', 'FAREGAS_NOTA_CREDITO_AUTOAPROBAR'),
    ('ADMINISTRADOR', 'FAREGAS_NOTIFICACION_CORTESIA_RECIBIR'),
    ('ADMINISTRADOR', 'FAREGAS_SOLICITUD_ADMINISTRAR'),
    ('ADMINISTRADOR', 'FAREGAS_SOLICITUD_APROBAR'),
    ('ADMINISTRADOR', 'FAREGAS_SOLICITUD_AUTOAPROBAR'),
    ('ADMINISTRADOR', 'FAREGAS_SOLICITUD_AUTOEJECUTAR'),
    ('ADMINISTRADOR', 'FAREGAS_SOLICITUD_CREAR'),
    ('ADMINISTRADOR', 'FAREGAS_SOLICITUD_RECHAZAR'),
    ('ADMINISTRADOR', 'FAREGAS_SOLICITUD_VER'),
    ('ADMINISTRADOR', 'MENU_AUDITORIA'),
    ('ADMINISTRADOR', 'MENU_CHIPS'),
    ('ADMINISTRADOR', 'MENU_CHIPS_INVENTARIO'),
    ('ADMINISTRADOR', 'MENU_CHIPS_TIPOS'),
    ('ADMINISTRADOR', 'MENU_CHIPS_VENTAS'),
    ('ADMINISTRADOR', 'MENU_CONFIGURACION'),
    ('ADMINISTRADOR', 'MENU_CONFIGURACION_CATALOGO'),
    ('ADMINISTRADOR', 'MENU_CONFIGURACION_CORRELATIVOS'),
    ('ADMINISTRADOR', 'MENU_CONFIGURACION_EMPRESAS'),
    ('ADMINISTRADOR', 'MENU_CONFIGURACION_SEDES'),
    ('ADMINISTRADOR', 'MENU_CONFIGURACION_TARIFAS'),
    ('ADMINISTRADOR', 'MENU_DASHBOARD'),
    ('ADMINISTRADOR', 'MENU_DESCUENTOS'),
    ('ADMINISTRADOR', 'MENU_FACTURACION'),
    ('ADMINISTRADOR', 'MENU_FACTURACION_CLIENTES'),
    ('ADMINISTRADOR', 'MENU_FACTURACION_COMPROBANTES'),
    ('ADMINISTRADOR', 'MENU_FACTURACION_PREPARACION'),
    ('ADMINISTRADOR', 'MENU_FACTURACION_SERIES'),
    ('ADMINISTRADOR', 'MENU_INICIO'),
    ('ADMINISTRADOR', 'MENU_USUARIOS'),
    ('AMINISTRADOR', 'CHIPS_BAJA'),
    ('AMINISTRADOR', 'CHIPS_CONFIGURAR'),
    ('AMINISTRADOR', 'CHIPS_INGRESAR'),
    ('AMINISTRADOR', 'CHIPS_TRANSFERIR'),
    ('AMINISTRADOR', 'CHIPS_VENDER'),
    ('AMINISTRADOR', 'CHIPS_VER'),
    ('AMINISTRADOR', 'CONFIGURACION_CATEGORIAS'),
    ('AMINISTRADOR', 'CONFIGURACION_EMPRESAS'),
    ('AMINISTRADOR', 'CONFIGURACION_PRODUCTOS'),
    ('AMINISTRADOR', 'CONFIGURACION_SEDES'),
    ('AMINISTRADOR', 'CONFIGURACION_SERIES'),
    ('AMINISTRADOR', 'CONFIGURACION_SERVICIOS'),
    ('AMINISTRADOR', 'CONFIGURACION_TARIFAS'),
    ('AMINISTRADOR', 'DASHBOARD_EXPORTAR'),
    ('AMINISTRADOR', 'DASHBOARD_GLOBAL'),
    ('AMINISTRADOR', 'DASHBOARD_SEDE'),
    ('AMINISTRADOR', 'DESCUENTOS_ADMINISTRAR'),
    ('AMINISTRADOR', 'FAREGAS_ANULAR_COMPROBANTE'),
    ('AMINISTRADOR', 'FAREGAS_CERTIFICADO_ANULAR_EJECUTAR'),
    ('AMINISTRADOR', 'FAREGAS_CERTIFICADO_RECTIFICAR_EJECUTAR'),
    ('AMINISTRADOR', 'FAREGAS_NOTA_CREDITO'),
    ('AMINISTRADOR', 'FAREGAS_NOTA_CREDITO_APROBAR'),
    ('AMINISTRADOR', 'FAREGAS_NOTA_CREDITO_AUTOAPROBAR'),
    ('AMINISTRADOR', 'FAREGAS_NOTIFICACION_CORTESIA_RECIBIR'),
    ('AMINISTRADOR', 'FAREGAS_SOLICITUD_ADMINISTRAR'),
    ('AMINISTRADOR', 'FAREGAS_SOLICITUD_APROBAR'),
    ('AMINISTRADOR', 'FAREGAS_SOLICITUD_AUTOAPROBAR'),
    ('AMINISTRADOR', 'FAREGAS_SOLICITUD_AUTOEJECUTAR'),
    ('AMINISTRADOR', 'FAREGAS_SOLICITUD_CREAR'),
    ('AMINISTRADOR', 'FAREGAS_SOLICITUD_RECHAZAR'),
    ('AMINISTRADOR', 'FAREGAS_SOLICITUD_VER'),
    ('AMINISTRADOR', 'MENU_AUDITORIA'),
    ('AMINISTRADOR', 'MENU_CHIPS'),
    ('AMINISTRADOR', 'MENU_CHIPS_INVENTARIO'),
    ('AMINISTRADOR', 'MENU_CHIPS_TIPOS'),
    ('AMINISTRADOR', 'MENU_CHIPS_VENTAS'),
    ('AMINISTRADOR', 'MENU_CONFIGURACION'),
    ('AMINISTRADOR', 'MENU_CONFIGURACION_CATALOGO'),
    ('AMINISTRADOR', 'MENU_CONFIGURACION_CORRELATIVOS'),
    ('AMINISTRADOR', 'MENU_CONFIGURACION_EMPRESAS'),
    ('AMINISTRADOR', 'MENU_CONFIGURACION_SEDES'),
    ('AMINISTRADOR', 'MENU_CONFIGURACION_TARIFAS'),
    ('AMINISTRADOR', 'MENU_DASHBOARD'),
    ('AMINISTRADOR', 'MENU_DESCUENTOS'),
    ('AMINISTRADOR', 'MENU_FACTURACION'),
    ('AMINISTRADOR', 'MENU_FACTURACION_CLIENTES'),
    ('AMINISTRADOR', 'MENU_FACTURACION_COMPROBANTES'),
    ('AMINISTRADOR', 'MENU_FACTURACION_PREPARACION'),
    ('AMINISTRADOR', 'MENU_FACTURACION_SERIES'),
    ('AMINISTRADOR', 'MENU_INICIO'),
    ('AMINISTRADOR', 'MENU_USUARIOS'),
    ('CAJERO', 'CHIPS_VENDER'),
    ('CAJERO', 'CHIPS_VER'),
    ('CAJERO', 'MENU_CHIPS'),
    ('CAJERO', 'MENU_CHIPS_VENTAS'),
    ('CAJERO', 'MENU_FACTURACION'),
    ('CAJERO', 'MENU_FACTURACION_CLIENTES'),
    ('CAJERO', 'MENU_FACTURACION_COMPROBANTES'),
    ('CAJERO', 'MENU_FACTURACION_PREPARACION'),
    ('CAJERO', 'MENU_INICIO'),
    ('CERTIFICADOR', 'FAREGAS_SOLICITUD_CREAR'),
    ('CERTIFICADOR', 'FAREGAS_SOLICITUD_VER'),
    ('CERTIFICADOR', 'MENU_INICIO'),
    ('CONSULTA', 'CHIPS_VER'),
    ('CONSULTA', 'DASHBOARD_SEDE'),
    ('CONSULTA', 'FAREGAS_SOLICITUD_VER'),
    ('CONSULTA', 'MENU_DASHBOARD'),
    ('CONSULTA', 'MENU_FACTURACION_COMPROBANTES'),
    ('CONSULTA', 'MENU_INICIO'),
    ('CONTADOR', 'DASHBOARD_EXPORTAR'),
    ('CONTADOR', 'DASHBOARD_GLOBAL'),
    ('CONTADOR', 'MENU_DASHBOARD'),
    ('CONTADOR', 'MENU_FACTURACION'),
    ('CONTADOR', 'MENU_FACTURACION_COMPROBANTES'),
    ('CONTADOR', 'MENU_INICIO'),
    ('JEFE_PLANTA', 'CHIPS_TRANSFERIR'),
    ('JEFE_PLANTA', 'CHIPS_VER'),
    ('JEFE_PLANTA', 'DASHBOARD_SEDE'),
    ('JEFE_PLANTA', 'FAREGAS_ANULAR_COMPROBANTE'),
    ('JEFE_PLANTA', 'FAREGAS_SOLICITUD_CREAR'),
    ('JEFE_PLANTA', 'FAREGAS_SOLICITUD_VER'),
    ('JEFE_PLANTA', 'MENU_CHIPS'),
    ('JEFE_PLANTA', 'MENU_CHIPS_INVENTARIO'),
    ('JEFE_PLANTA', 'MENU_DASHBOARD'),
    ('JEFE_PLANTA', 'MENU_FACTURACION'),
    ('JEFE_PLANTA', 'MENU_FACTURACION_COMPROBANTES'),
    ('JEFE_PLANTA', 'MENU_INICIO'),
    ('OPERADOR', 'CHIPS_VENDER'),
    ('OPERADOR', 'CHIPS_VER'),
    ('OPERADOR', 'DASHBOARD_EXPORTAR'),
    ('OPERADOR', 'DASHBOARD_GLOBAL'),
    ('OPERADOR', 'FAREGAS_SOLICITUD_CREAR'),
    ('OPERADOR', 'FAREGAS_SOLICITUD_VER'),
    ('OPERADOR', 'MENU_CHIPS'),
    ('OPERADOR', 'MENU_CHIPS_INVENTARIO'),
    ('OPERADOR', 'MENU_CHIPS_VENTAS'),
    ('OPERADOR', 'MENU_DASHBOARD'),
    ('OPERADOR', 'MENU_FACTURACION'),
    ('OPERADOR', 'MENU_FACTURACION_CLIENTES'),
    ('OPERADOR', 'MENU_FACTURACION_COMPROBANTES'),
    ('OPERADOR', 'MENU_FACTURACION_PREPARACION'),
    ('OPERADOR', 'MENU_INICIO'),
    ('SISTEMAS', 'CHIPS_BAJA'),
    ('SISTEMAS', 'CHIPS_CONFIGURAR'),
    ('SISTEMAS', 'CHIPS_INGRESAR'),
    ('SISTEMAS', 'CHIPS_TRANSFERIR'),
    ('SISTEMAS', 'CHIPS_VENDER'),
    ('SISTEMAS', 'CHIPS_VER'),
    ('SISTEMAS', 'CONFIGURACION_CATEGORIAS'),
    ('SISTEMAS', 'CONFIGURACION_EMPRESAS'),
    ('SISTEMAS', 'CONFIGURACION_PRODUCTOS'),
    ('SISTEMAS', 'CONFIGURACION_SEDES'),
    ('SISTEMAS', 'CONFIGURACION_SERIES'),
    ('SISTEMAS', 'CONFIGURACION_SERVICIOS'),
    ('SISTEMAS', 'CONFIGURACION_TARIFAS'),
    ('SISTEMAS', 'DASHBOARD_EXPORTAR'),
    ('SISTEMAS', 'DASHBOARD_GLOBAL'),
    ('SISTEMAS', 'DASHBOARD_SEDE'),
    ('SISTEMAS', 'DESCUENTOS_ADMINISTRAR'),
    ('SISTEMAS', 'FAREGAS_ANULAR_COMPROBANTE'),
    ('SISTEMAS', 'FAREGAS_CERTIFICADO_ANULAR_EJECUTAR'),
    ('SISTEMAS', 'FAREGAS_CERTIFICADO_RECTIFICAR_EJECUTAR'),
    ('SISTEMAS', 'FAREGAS_NOTA_CREDITO'),
    ('SISTEMAS', 'FAREGAS_NOTA_CREDITO_APROBAR'),
    ('SISTEMAS', 'FAREGAS_NOTA_CREDITO_AUTOAPROBAR'),
    ('SISTEMAS', 'FAREGAS_NOTIFICACION_CORRELATIVOS_RECIBIR'),
    ('SISTEMAS', 'FAREGAS_NOTIFICACION_CORTESIA_RECIBIR'),
    ('SISTEMAS', 'FAREGAS_SOLICITUD_ADMINISTRAR'),
    ('SISTEMAS', 'FAREGAS_SOLICITUD_APROBAR'),
    ('SISTEMAS', 'FAREGAS_SOLICITUD_AUTOAPROBAR'),
    ('SISTEMAS', 'FAREGAS_SOLICITUD_AUTOEJECUTAR'),
    ('SISTEMAS', 'FAREGAS_SOLICITUD_CREAR'),
    ('SISTEMAS', 'FAREGAS_SOLICITUD_RECHAZAR'),
    ('SISTEMAS', 'FAREGAS_SOLICITUD_VER'),
    ('SISTEMAS', 'MENU_AUDITORIA'),
    ('SISTEMAS', 'MENU_CHIPS'),
    ('SISTEMAS', 'MENU_CHIPS_INVENTARIO'),
    ('SISTEMAS', 'MENU_CHIPS_TIPOS'),
    ('SISTEMAS', 'MENU_CHIPS_VENTAS'),
    ('SISTEMAS', 'MENU_CONFIGURACION'),
    ('SISTEMAS', 'MENU_CONFIGURACION_CATALOGO'),
    ('SISTEMAS', 'MENU_CONFIGURACION_CORRELATIVOS'),
    ('SISTEMAS', 'MENU_CONFIGURACION_EMPRESAS'),
    ('SISTEMAS', 'MENU_CONFIGURACION_SEDES'),
    ('SISTEMAS', 'MENU_CONFIGURACION_TARIFAS'),
    ('SISTEMAS', 'MENU_DASHBOARD'),
    ('SISTEMAS', 'MENU_DESCUENTOS'),
    ('SISTEMAS', 'MENU_FACTURACION'),
    ('SISTEMAS', 'MENU_FACTURACION_CLIENTES'),
    ('SISTEMAS', 'MENU_FACTURACION_COMPROBANTES'),
    ('SISTEMAS', 'MENU_FACTURACION_PREPARACION'),
    ('SISTEMAS', 'MENU_FACTURACION_SERIES'),
    ('SISTEMAS', 'MENU_INICIO'),
    ('SISTEMAS', 'MENU_USUARIOS'),
    ('SUPERVISOR', 'CHIPS_VER'),
    ('SUPERVISOR', 'DASHBOARD_EXPORTAR'),
    ('SUPERVISOR', 'DASHBOARD_GLOBAL'),
    ('SUPERVISOR', 'FAREGAS_ANULAR_COMPROBANTE'),
    ('SUPERVISOR', 'FAREGAS_NOTA_CREDITO'),
    ('SUPERVISOR', 'FAREGAS_NOTA_CREDITO_APROBAR'),
    ('SUPERVISOR', 'FAREGAS_NOTIFICACION_CORRELATIVOS_RECIBIR'),
    ('SUPERVISOR', 'FAREGAS_NOTIFICACION_CORTESIA_RECIBIR'),
    ('SUPERVISOR', 'FAREGAS_SOLICITUD_ADMINISTRAR'),
    ('SUPERVISOR', 'FAREGAS_SOLICITUD_APROBAR'),
    ('SUPERVISOR', 'FAREGAS_SOLICITUD_RECHAZAR'),
    ('SUPERVISOR', 'FAREGAS_SOLICITUD_VER'),
    ('SUPERVISOR', 'MENU_AUDITORIA'),
    ('SUPERVISOR', 'MENU_CHIPS'),
    ('SUPERVISOR', 'MENU_CHIPS_INVENTARIO'),
    ('SUPERVISOR', 'MENU_DASHBOARD'),
    ('SUPERVISOR', 'MENU_DESCUENTOS'),
    ('SUPERVISOR', 'MENU_FACTURACION'),
    ('SUPERVISOR', 'MENU_FACTURACION_COMPROBANTES'),
    ('SUPERVISOR', 'MENU_INICIO'),
    ('TALLER', 'MENU_INICIO')
ON CONFLICT DO NOTHING;

INSERT INTO public.fg_tipo_certificado (clave, nombre, activo, codigo, ancho_correlativo) VALUES
    ('CONFORMIDAD', 'Certificado de Conformidad', TRUE, '39', 6),
    ('GLP_ANUAL', 'Certificado de Inspección GLP', TRUE, '41', 6),
    ('GNV_ANUAL', 'Certificado de Inspección Anual GNV', TRUE, '22', 7),
    ('TALLER_GLP', 'Taller GLP', TRUE, 'T1', NULL),
    ('TALLER_GNV', 'Taller GNV', TRUE, 'T2', NULL)
ON CONFLICT DO NOTHING;

INSERT INTO public.fg_correlativo_ciclo (serie, numero, abierto_por)
    SELECT DISTINCT t.codigo, 1, 'MIGRACION_023' FROM public.fg_tipo_certificado t
    WHERE t.codigo IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.fg_correlativo_ciclo c WHERE c.serie = t.codigo);

INSERT INTO public.fg_hoja_tipo (clave, codigo_dg, nombre, leyenda, orden) VALUES
    ('GNV', '22', 'Hojas GNV', 'HOJAS DE GNV', 1),
    ('GLP', '41', 'Hojas GLP', 'HOJAS DE GLP', 2),
    ('CONFORMIDAD', '39', 'Hojas Conformidad', 'HOJAS DE CONFORMIDAD', 3)
ON CONFLICT (clave) DO NOTHING;

DO $productos$
DECLARE
    t record;
    producto bigint;
BEGIN
    FOR t IN SELECT * FROM (VALUES ('GNV', 'HOJA-GNV', 'HOJAS DE CERTIFICADO GNV'), ('GLP', 'HOJA-GLP', 'HOJAS DE CERTIFICADO GLP'),
        ('CONFORMIDAD', 'HOJA-CONF', 'HOJAS DE CERTIFICADO CONFORMIDAD')) v(clave, sku, descripcion)
        JOIN public.fg_hoja_tipo h USING (clave) WHERE h.producto_facturacion_id IS NULL
    LOOP
        producto := NULL;
        IF t.clave = 'CONFORMIDAD' THEN
            SELECT id INTO producto FROM public.fg_producto_facturacion WHERE codigo_sku = '0132' AND descripcion ILIKE '%CONFORMIDAD%'
                AND activo AND es_para_venta AND NOT requiere_chip;
        END IF;
        IF producto IS NULL THEN SELECT id INTO producto FROM public.fg_producto_facturacion WHERE codigo_sku = t.sku; END IF;
        IF producto IS NULL THEN
            INSERT INTO public.fg_producto_facturacion (codigo_sku, descripcion, unidad, tipo_afectacion_igv, es_para_venta, activo, naturaleza_spot, sujeto_detraccion)
                VALUES (t.sku, t.descripcion, 'NIU', '10', true, true, 'BIEN', false) RETURNING id INTO producto;
        END IF;
        UPDATE public.fg_hoja_tipo SET producto_facturacion_id = producto WHERE clave = t.clave;
    END LOOP;
END;
$productos$;

-- Cuenta técnica bloqueada: figura como autora de los datos iniciales y no puede iniciar sesión.

INSERT INTO public.fg_usuario (username, user_type, contrasenha, perfil_id, estado) VALUES
    ('SISTEMAS_FAREGAS', 'SISTEMA', 'CUENTA_TECNICA_INICIAL_BLOQUEADA', 'SISTEMAS', FALSE)
ON CONFLICT DO NOTHING;

INSERT INTO public.fg_descuento (codigo, nombre, tipo, tipo_calculo, valor, activo, usuario_creacion, usuario_modificacion, fecha_inicio, fecha_fin)
SELECT 'CORTESIA_FAREGAS', 'CORTESÍA FAREGAS', 'PROMOCION', 'PORCENTAJE', '100.00', TRUE, 'SISTEMAS_FAREGAS', 'SISTEMAS_FAREGAS', TIMESTAMP '2020-01-01 00:00:00', TIMESTAMP '2099-12-31 23:59:59'
WHERE NOT EXISTS (SELECT 1 FROM public.fg_descuento WHERE upper(btrim(codigo)) = 'CORTESIA_FAREGAS');

-- Los cobros posteriores a esta fecha deben confirmarse en caja.
INSERT INTO public.fg_pago_caja_corte (unico, instalado_en)
SELECT TRUE, clock_timestamp() WHERE NOT EXISTS (SELECT 1 FROM public.fg_pago_caja_corte);

END $faregas$;

-- ====================================================================================================
-- 14. CUENTA DE LA APLICACIÓN Y PRIVILEGIOS
-- ====================================================================================================

-- La cuenta se crea sin contraseña. Asígnela después con ALTER ROLE, fuera de este archivo.
DO $faregas$ BEGIN
IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;
IF to_regrole('faregas_app_user') IS NULL THEN
    CREATE ROLE faregas_app_user LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION CONNECTION LIMIT 50;
END IF;
REVOKE CREATE ON SCHEMA public FROM faregas_app_user;
GRANT USAGE ON SCHEMA public TO faregas_app_user;

REVOKE ALL ON FUNCTION public.fg_central_aplicar() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fg_central_contraparte() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fg_central_guardia_rectificacion() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fg_central_guardia_sede() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fg_cert_numero_no_reutilizable() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fg_cert_reemplazo_guardia() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fg_chip_central_aplicar() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fg_chip_central_contraparte() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fg_chip_pendiente_guardia() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fg_corr_aplicar_movimiento() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fg_corr_ciclo_fijar() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fg_corr_ciclo_guardia() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fg_corr_ciclo_vigente(codigo text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fg_corr_ciclo_vigente(codigo text) TO faregas_app_user;
REVOKE ALL ON FUNCTION public.fg_corr_guardia_origen() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fg_corr_material_guardia() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fg_corr_mixtos_en_conflicto(codigo text, desde bigint, hasta bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fg_corr_mixtos_en_conflicto(codigo text, desde bigint, hasta bigint) TO faregas_app_user;
REVOKE ALL ON FUNCTION public.fg_corr_rect_documento_guardia() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fg_corr_rect_guardia() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fg_gestionar_cuenta_bancaria(p_cuenta_esperada text, p_cuenta_nueva text, p_motivo text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fg_hoja_cambiar_venta(operacion bigint, desde text[], hasta text, nombre_movimiento text, cuenta text, detalle text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fg_hoja_cambiar_venta(operacion bigint, desde text[], hasta text, nombre_movimiento text, cuenta text, detalle text) TO faregas_app_user;
REVOKE ALL ON FUNCTION public.fg_hoja_movimiento_aplicar() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fg_hoja_sede_habilitada() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fg_hoja_seguir_comprobante() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fg_preservar_cuenta_bancaria() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fg_preservar_rotacion_cuenta() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fg_validar_cuenta_pago() FROM PUBLIC;
GRANT SELECT,INSERT ON TABLE public.fg_almacen_central_movimiento TO faregas_app_user;
GRANT SELECT ON TABLE public.fg_almacen_central_saldo TO faregas_app_user;
GRANT SELECT ON TABLE public.fg_almacen_central_tramo TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_auditoria_acceso TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_auditoria_acceso_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_auditoria_config TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_auditoria_config_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_categoria_servicio TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_certificado TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_certificado_chip TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_certificado_conformidad TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_certificado_duplicado TO faregas_app_user;
GRANT SELECT,INSERT,UPDATE ON TABLE public.fg_certificado_esquela TO faregas_app_user;
GRANT SELECT,INSERT,UPDATE ON TABLE public.fg_certificado_esquela_documento TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_certificado_esquela_documento_id_seq TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_certificado_esquela_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_certificado_formato TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_certificado_formato_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_certificado_formato_version TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_certificado_formato_version_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_certificado_glp TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_certificado_glp_componente TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_certificado_glp_componente_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_certificado_glp_verificacion TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_certificado_glp_verificacion_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_certificado_gnv TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_certificado_gnv_componente TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_certificado_gnv_componente_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_certificado_gnv_verificacion TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_certificado_gnv_verificacion_id_seq TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_certificado_id_seq TO faregas_app_user;
GRANT SELECT,INSERT ON TABLE public.fg_certificado_reemplazo TO faregas_app_user;
GRANT SELECT ON TABLE public.fg_certificado_numero TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_certificado_titular TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_certificado_titular_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_certificado_vehiculo TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_certificado_version TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_certificado_version_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_chip TO faregas_app_user;
GRANT SELECT,INSERT ON TABLE public.fg_chip_almacen_central TO faregas_app_user;
GRANT SELECT ON TABLE public.fg_chip_almacen_central_saldo TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_chip_codigo_reserva TO faregas_app_user;
GRANT SELECT,INSERT ON TABLE public.fg_chip_inventario_pendiente TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_chip_movimiento TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_cliente TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_cliente_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,UPDATE ON TABLE public.fg_correlativo_alerta TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_correlativo_certificado TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_correlativo_certificado_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_correlativo_certificado_sede TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_correlativo_certificado_sede_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,UPDATE ON TABLE public.fg_correlativo_ciclo TO faregas_app_user;
GRANT SELECT,INSERT ON TABLE public.fg_correlativo_material_pendiente TO faregas_app_user;
GRANT UPDATE(cantidad_real) ON TABLE public.fg_correlativo_material_pendiente TO faregas_app_user;
GRANT UPDATE(movimiento_id) ON TABLE public.fg_correlativo_material_pendiente TO faregas_app_user;
GRANT UPDATE(conciliado_en) ON TABLE public.fg_correlativo_material_pendiente TO faregas_app_user;
GRANT UPDATE(conciliado_por) ON TABLE public.fg_correlativo_material_pendiente TO faregas_app_user;
GRANT UPDATE(conciliado_motivo) ON TABLE public.fg_correlativo_material_pendiente TO faregas_app_user;
GRANT SELECT,INSERT ON TABLE public.fg_correlativo_movimiento TO faregas_app_user;
GRANT SELECT,INSERT ON TABLE public.fg_correlativo_numero_inutilizado TO faregas_app_user;
GRANT UPDATE(compensado_por_id) ON TABLE public.fg_correlativo_numero_inutilizado TO faregas_app_user;
GRANT SELECT,INSERT,UPDATE ON TABLE public.fg_correlativo_rectificacion TO faregas_app_user;
GRANT SELECT,INSERT,UPDATE ON TABLE public.fg_correlativo_rectificacion_documento TO faregas_app_user;
GRANT SELECT,INSERT ON TABLE public.fg_correlativo_rectificacion_evento TO faregas_app_user;
GRANT SELECT,INSERT ON TABLE public.fg_correlativo_rectificacion_tramo TO faregas_app_user;
GRANT UPDATE(nuevo_rango_id) ON TABLE public.fg_correlativo_rectificacion_tramo TO faregas_app_user;
GRANT SELECT,INSERT ON TABLE public.fg_correlativo_reinicio TO faregas_app_user;
GRANT SELECT,INSERT,UPDATE ON TABLE public.fg_correlativo_reserva TO faregas_app_user;
GRANT SELECT ON TABLE public.fg_correlativo_saldo TO faregas_app_user;
GRANT UPDATE(ciclo) ON TABLE public.fg_correlativo_saldo TO faregas_app_user;
GRANT UPDATE(nivel_alertado) ON TABLE public.fg_correlativo_saldo TO faregas_app_user;
GRANT SELECT,INSERT,UPDATE ON TABLE public.fg_correlativo_sede_config TO faregas_app_user;
GRANT SELECT,INSERT,UPDATE ON TABLE public.fg_correlativo_tipo_config TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_credencial_custodia TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_credencial_custodia_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_credito TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_credito_id_seq TO faregas_app_user;
GRANT SELECT ON TABLE public.fg_cuenta_bancaria TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_debito TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_debito_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_descuento TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_descuento_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_descuentocliente TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_descuentocliente_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_descuentocomprobante TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_descuentocomprobante_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_descuentodetalle TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_descuentodetalle_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_documento_anulacion TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_documento_electronico_operacion TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_ejecutivo TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_ejecutivo_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_empresa TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_empresa_facturador TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_facturacion TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_facturacion_contingencia TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_facturacion_cuota TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_facturacion_intento TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_hoja TO faregas_app_user;
GRANT SELECT,INSERT,UPDATE ON TABLE public.fg_hoja_ingreso TO faregas_app_user;
GRANT SELECT,INSERT ON TABLE public.fg_hoja_movimiento TO faregas_app_user;
GRANT SELECT,INSERT,UPDATE ON TABLE public.fg_hoja_punto_venta TO faregas_app_user;
GRANT SELECT,INSERT,UPDATE ON TABLE public.fg_hoja_taller TO faregas_app_user;
GRANT SELECT,INSERT,UPDATE ON TABLE public.fg_hoja_tipo TO faregas_app_user;
GRANT SELECT,INSERT,UPDATE ON TABLE public.fg_hoja_venta TO faregas_app_user;
GRANT SELECT,INSERT ON TABLE public.fg_hoja_venta_linea TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_inventario_cantidad_movimiento TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_nota_credito_trabajo TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_notificacion TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_notificacion_destinatario TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_notificacion_destinatario_id_seq TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_notificacion_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_operacion_comercial TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_operacion_comercial_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_operacion_detalle TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_operacion_detalle_chip TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_operacion_detalle_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_orden_pago TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_pago TO faregas_app_user;
GRANT SELECT,INSERT ON TABLE public.fg_pago_confirmacion TO faregas_app_user;
GRANT SELECT ON TABLE public.fg_pago_caja TO faregas_app_user;
GRANT SELECT,INSERT ON TABLE public.fg_pago_confirmacion_solicitud TO faregas_app_user;
GRANT SELECT,INSERT ON TABLE public.fg_pago_devolucion TO faregas_app_user;
GRANT SELECT,INSERT ON TABLE public.fg_pago_devolucion_detalle TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_venta TO faregas_app_user;
GRANT SELECT ON TABLE public.fg_pago_historico_pendiente TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_pago_preparacion TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_perfil TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_perfil_permiso TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_perfil_planta TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_permiso TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_planta TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_producto_facturacion TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_producto_inventariable TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_producto_inventariable_sede TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_producto_sede TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_producto_sede_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_serie_comprobante TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_servicio TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_servicio_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_solicitud_operacion TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_solicitud_operacion_evento TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_taller_autorizado TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_taller_autorizado_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_tarifa TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_tarifa_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_tipo_certificado TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_usuario TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_usuario_credencial TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_usuario_credencial_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_usuario_mfa TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_usuario_perfil TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_usuario_planta TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_usuario_sesion TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_usuario_sesion_id_seq TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_vehiculo TO faregas_app_user;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fg_venta_detalle TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_venta_detalle_id_seq TO faregas_app_user;
GRANT SELECT,USAGE ON SEQUENCE public.fg_venta_id_seq TO faregas_app_user;
END $faregas$;

-- Solo lectura sobre los catálogos de FARENET que existan.
DO $faregas$
DECLARE t text;
BEGIN
    IF current_setting('faregas.instalar') <> 'si' THEN RETURN; END IF;
    FOREACH t IN ARRAY ARRAY['moneda', 'formapago', 'entidadfinanciera', 'cuentacorriente', 'tarjeta', 'tipocontado', 'tipodocumentoidentidad', 'pais', 'departamento', 'provincia', 'distrito', 'persona', 'seriedocumentobase', 'categoria', 'vehiculoclase', 'marca', 'modelo', 'combustible', 'color', 'carroceria', 'tipopoliza', 'aseguradora', 'tarjetapropiedad', 'vehiculo', 'tipoplaca', 'tipoinspeccion', 'conceptoinspeccion', 'conceptoinspecciondetalle', 'tipocertificado', 'tipoautorizacion', 'tipodocumento'] LOOP
        IF to_regclass('public.' || t) IS NOT NULL THEN EXECUTE format('GRANT SELECT ON TABLE public.%I TO faregas_app_user', t); END IF;
    END LOOP;
END $faregas$;

-- ====================================================================================================
-- 15. COMPROBACIÓN FINAL
-- ====================================================================================================

DO $faregas$
DECLARE diferencias text;
BEGIN
    SELECT string_agg(objeto || ' ' || motivo, '; ') INTO diferencias FROM pg_temp.fg_maestro_diferencia;
    IF diferencias IS NOT NULL THEN
        RAISE EXCEPTION 'La instalación no coincide con lo esperado. Se revierte todo.' USING DETAIL = diferencias;
    END IF;
    IF current_setting('faregas.instalar') = 'si' THEN RAISE NOTICE 'FAREGAS instalado: 113 tablas comprobadas.'; END IF;
END $faregas$;

COMMIT;

# FAREGAS · Independencia bancaria y de pagos

## Causa y alcance

La 013 original guardaba las transferencias nuevas mediante `fg_cuenta_bancaria`, pero `fg_pago` conservaba `fk_fg_pago_cuenta` y `fk_fg_pago_entidad` hacia FARENET. Algunos reportes todavía consultaban `entidadfinanciera` y las pantallas de pago cargaban `formapago` y `tarjeta` compartidas. Además, pago, orden y documentos del flujo conservaban claves foráneas a moneda, modalidad de contado o tarjeta compartidas.

- [013](migrations/013_fg_cuenta_bancaria.sql) prepara la cuenta propia y los campos de pagos nuevos. Si ya está instalada, se continúa con la 014.
- [014](migrations/014_fg_independencia_pagos.sql) copia por única vez los catálogos necesarios a `fg_forma_pago`, `fg_tarjeta_pago`, `fg_tipo_contado_pago` y `fg_moneda_pago`. Captura el nombre bancario y el número de cuenta histórico cuando existen, conserva las claves originales y valida las claves foráneas nuevas antes de retirar las anteriores. La consulta histórica usa exclusivamente columnas y catálogos FAREGAS después del corte. Si una etiqueta o cuenta original no está disponible, la clave histórica se conserva y el campo desconocido queda en NULL.
- Los pagos bancarios nuevos requieren la cuenta FAREGAS activa incluso si se intentan insertar directamente en PostgreSQL. Los datos bancarios de un pago registrado quedan protegidos ante actualizaciones. Una cuenta corregida o sustituida requiere una clave nueva. La rotación deja un registro con fecha, usuario y claves anterior y nueva.
- Certificados, duplicados y ventas de inventario mantienen el contrato de la API de maestros y pagos. Se actualizaron también las consultas de facturación, documento impreso, reportes, resumen tributario y documentos emitidos. Identidad y otros catálogos ajenos al circuito de pago quedan fuera de esta migración.
- La revisión de rutas y del esquema encontró un servicio antiguo `faregas-ventas.service.js` sin registro de ruta, que menciona `fg_venta_pago`. El circuito operativo usa `fg_pago`. Se conservó el código antiguo.

La 014 ejecuta DDL y escrituras sobre objetos `fg_*`. Los catálogos compartidos se leen para la copia inicial y la captura histórica. PostgreSQL elimina los disparadores internos asociados al retirar las claves foráneas y puede tomar bloqueos en los catálogos referenciados. Las bajas de las restricciones se reservan para el final de la transacción y se aplica `lock_timeout=5s`. [ALTER TABLE en PostgreSQL 17](https://www.postgresql.org/docs/17/sql-altertable.html)

## Despliegue autorizado

1. Mantenga la emisión deshabilitada. Pause únicamente los escritores del proceso FAREGAS y revise las transacciones en curso con el DBA. Verifique el destino y la versión. Guarde la versión de código desplegada y registre los conteos de pagos e históricos antes del cambio.
2. Use el rol dueño de los objetos FAREGAS, con acceso de lectura a los catálogos originales. Aplique 013 si falta y después 014 en PostgreSQL 17. Use `ON_ERROR_STOP` en cada ejecución. No reejecute el instalador consolidado. Si la 014 detecta un catálogo incompleto, una FK inesperada o un bloqueo, aborte y revise con el DBA.

```powershell
$files = @('013_fg_cuenta_bancaria.sql', '014_fg_independencia_pagos.sql')
# Omita el primer elemento solo si la 013 ya está confirmada.
foreach ($file in $files) {
    & $psql -X -v ON_ERROR_STOP=1 -h $hostAprobado -U $rolDba -d inspeccion -f "$backend\modules\faregas\database\migrations\$file"
    if ($LASTEXITCODE -ne 0) { throw "Se detuvo la migración en $file" }
}
```

3. Conceda lectura al backend sobre la cuenta y los catálogos nuevos. Confirme que el rol de aplicación carece de permisos de modificación sobre la cuenta, el historial de rotaciones y los catálogos, incluso vía roles heredados o concesiones por columna. El administrador autorizado configura y rota las cuentas. No cambie los permisos de los catálogos ajenos.

```sql
GRANT SELECT ON public.fg_cuenta_bancaria, public.fg_forma_pago, public.fg_tarjeta_pago,
    public.fg_tipo_contado_pago, public.fg_moneda_pago TO faregas_app_user;
```

4. Cargue una cuenta aprobada como inactiva y actívela con la función. Use parámetros de psql suministrados por el DBA desde una fuente protegida. Para la primera cuenta pase `NULL` como anterior. Para reemplazarla pase la clave vigente esperada. Cada alta y rotación puede realizarse en la misma transacción.

```sql
BEGIN;
INSERT INTO public.fg_cuenta_bancaria
    (key, empresa_key, entidad_key, entidad_nombre, numero, numero_corto, cci, activo)
VALUES (:'cuenta_key', 'FAREGAS', :'banco_key', :'banco_nombre',
        :'cuenta_numero', :'cuenta_corta', :'cuenta_cci', false);
SELECT public.fg_rotar_cuenta_bancaria(NULL, :'cuenta_key');
COMMIT;
-- Para reemplazo use la clave anterior aprobada en lugar de NULL:
-- SELECT public.fg_rotar_cuenta_bancaria(:'cuenta_anterior', :'cuenta_key');
```

5. Instale los archivos de servicio de esta revisión en el backend FAREGAS y levante solo ese proceso cuando el DBA confirme el corte. Compruebe maestros con la cuenta activa, un pago histórico y la consulta de órdenes antes de permitir escrituras. Valide la captura de pagos con datos sintéticos en QA. Mantenga NubeFact real y DEMO apagados. EC2, IIS, PostgreSQL y FARECOM no requieren reinicio.

## Verificación y recuperación

```sql
SELECT conrelid::regclass AS tabla, conname, confrelid::regclass AS referencia
FROM pg_constraint
WHERE contype = 'f' AND conrelid IN (
    'public.fg_pago'::regclass, 'public.fg_orden_pago'::regclass,
    'public.fg_operacion_comercial'::regclass, 'public.fg_facturacion'::regclass,
    'public.fg_credito'::regclass, 'public.fg_debito'::regclass)
  AND confrelid IN ('public.entidadfinanciera'::regclass, 'public.cuentacorriente'::regclass,
    'public.formapago'::regclass, 'public.tarjeta'::regclass,
    'public.tipocontado'::regclass, 'public.moneda'::regclass);

SELECT count(*) AS total, count(*) FILTER (
    WHERE cuentacorriente_key IS NOT NULL OR entidadfinanciera_key IS NOT NULL) AS historicos_bancarios
FROM public.fg_pago;
SELECT fecha, usuario, cuenta_anterior, cuenta_nueva
FROM public.fg_cuenta_bancaria_rotacion ORDER BY fecha DESC;
```

La primera consulta debe devolver cero filas. Compare los conteos con los de la ventana de mantenimiento. Un fallo antes del commit de la 014 revierte la fase completa. Si la 013 ya estaba confirmada, sus objetos aditivos se conservan.

Tras confirmar la 014, conserve los pagos y sus datos históricos. Si el backend falla, vuelva a mantenimiento o restaure una versión compatible con el esquema independiente. El binario anterior al corte consulta catálogos compartidos y sería incompatible con el requisito de independencia. No vuelva a crear las FKs antiguas. Si solo debe revertir una sustitución de cuenta, llame `fg_rotar_cuenta_bancaria` con la actual como esperada y la anterior como destino. La reversión se audita y los pagos ya emitidos mantienen su cuenta.

## Pruebas de corte

La prueba local de PostgreSQL 17.12 aplica ambas migraciones con un propietario de objetos FAREGAS que solo lee los catálogos compartidos. Antes y después compara sus filas. Verifica el rollback ante un catálogo incompleto, la captura histórica, cero claves foráneas hacia catálogos de pago externos, y la carga de maestros y los pagos con una cuenta de aplicación sin lectura sobre los catálogos compartidos. Prueba también dos cuentas, su rotación y reversión auditadas y la conservación de los pagos ya registrados. El único transporte fiscal de la prueba es simulado.

Vitest aprobó 40 casos de certificados, duplicados e inventario, incluidos los dos estados de cuenta activa.

## Archivos de esta revisión

- Base de datos en `modules/faregas/database`: migraciones 013 y 014, este procedimiento y actualización de `README.md` y `PAGOS_NUBEFACT_DEMO_AWS.md`.
- Backend en `modules/faregas/services`: `faregas-cuenta-bancaria.service.js`, `faregas-pagos.service.js`, `faregas-venta-directa-canonica.service.js`, `faregas-comprobante-impreso.service.js`, `faregas-facturacion.service.js`, `faregas-documentos-emitidos-extendido.service.js`, `faregas-reporte-financiero.service.js` y `faregas-resumen-tributario.service.js`.
- Regresión: `modules/faregas/tests/faregas-banco-demo.test.js` y `pago-periodo-credito.test.tsx` en el frontend.

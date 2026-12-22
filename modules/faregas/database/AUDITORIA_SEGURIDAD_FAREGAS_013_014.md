# Auditoría de seguridad FAREGAS 013 y 014

**Resultado general · NO APTO para ejecutar 013–014 como corte en `inspeccion` bajo la restricción vigente.** La 014 pide bloqueos exclusivos sobre seis catálogos compartidos y, si confirma, PostgreSQL elimina disparadores internos de integridad en esos catálogos. Esto se observó en PostgreSQL 17.12 local. La 013 es aditiva y su alcance es FAREGAS, pero por sí sola no completa la independencia y también requiere una ventana con los escritores de pagos FAREGAS en pausa. Las correcciones y las alternativas quedan en una [propuesta separada](PROPUESTA_SEGURA_FAREGAS_013_014.md).

Fecha de revisión · 1 de diciembre de 2026. Alcance · scripts originales, servicios de banca y pagos, consultas históricas, rutas y contrato frontend. La prueba usó una base sintética en loopback con el modelo de FKs del consolidado. No se inspeccionaron las sesiones, los permisos efectivos, los volúmenes ni los triggers adicionales de AWS.

## 1. Matriz SQL y bloqueos

Los números apuntan a los archivos auditados. Los bloqueos indicados son de relación salvo donde se especifica fila. Dentro de una misma transacción se conservan los bloqueos adquiridos hasta el commit o rollback. Una solicitud exclusiva en espera también puede hacer esperar a lectores que llegan después. [Bloqueos explícitos en PostgreSQL 17](https://www.postgresql.org/docs/17/explicit-locking.html)

| Archivo y líneas | Operación y objeto | Dependencias y bloqueos | Efecto sobre sistemas compartidos |
|---|---|---|---|
| 013 · 2–3, 64 | `BEGIN`, `SET LOCAL lock_timeout`, `COMMIT` | Se aplica un límite de 5 s por solicitud de bloqueo. Los efectos se confirman juntos. | El límite reduce la espera individual. No limita la transacción completa. |
| 013 · 5–15 | `CREATE TABLE fg_cuenta_bancaria`, PK, checks y FK a `fg_empresa` | Exclusivo en el objeto nuevo. Alta de FK puede tomar `ShareRowExclusiveLock` en `fg_empresa`. | Bloqueo de escritores sobre una tabla FAREGAS. Sin dependencia de catálogos FARENET. |
| 013 · 17–18 | `CREATE UNIQUE INDEX` de cuenta activa | Índice normal con `ShareLock` en la tabla nueva, ya protegida por su creación. | Solo FAREGAS. Impide dos cuentas activas de la misma empresa. |
| 013 · 20–34 | `ALTER TABLE fg_pago` con tres columnas, FK y check | `AccessExclusiveLock` por el `ALTER` combinado. La validación de constraints puede escanear `fg_pago`. La FK toma bloqueos sobre la cuenta propia. | Puede detener temporalmente lecturas y escrituras en pagos FAREGAS. No elimina las FKs previas. |
| 013 · 36–37 | `CREATE INDEX` parcial sobre `fg_pago` | `ShareLock` para el índice normal y prevalece el exclusivo anterior. Lectura de `fg_pago`. | Solo FAREGAS. Duración dependiente del volumen. |
| 013 · 39–58 | `CREATE FUNCTION` y `REVOKE` de `fg_validar_cuenta_pago` | Cambia metadatos de la función propia. El cuerpo usa una tabla calificada y un `search_path` fijo. Al ejecutarse, `FOR SHARE` toma bloqueo de relación `RowShareLock` y de fila sobre la cuenta activa. | Solo cuenta FAREGAS. Una rotación o actualización simultánea de esa cuenta puede esperar. |
| 013 · 60–62 | `CREATE TRIGGER` en `fg_pago` | `ShareRowExclusiveLock` para el alta y prevalece el exclusivo anterior. Se ejecuta en insert y cambios de campos especificados. | Solo FAREGAS. La fase transitoria todavía admite campos bancarios legacy. |
| 014 · 1–7, 196 | `BEGIN`, parámetros locales, `LOCK TABLE`, `COMMIT` | `ShareRowExclusiveLock` inicial sobre las seis tablas FAREGAS. Bloquea escritura ordinaria. Algunos pasos posteriores escalan a exclusivo. | No toma de entrada bloqueos explícitos sobre tablas FARENET. El corte sí los toma más adelante. |
| 014 · 9–12 | Cuatro `CREATE TABLE` con PK | Bloqueos exclusivos de creación e índices de PK en `fg_forma_pago`, `fg_tarjeta_pago`, `fg_tipo_contado_pago` y `fg_moneda_pago`. | Solo objetos nuevos de FAREGAS. |
| 014 · 15–18 | Cuatro `INSERT … SELECT` hacia catálogos propios | Escritura en `fg_*` con `RowExclusiveLock`. Lectura con `AccessShareLock` sobre `formapago`, `tarjeta`, `tipocontado` y `moneda`. | Compatible con lectura y DML ordinario. Puede esperar o retrasar DDL exclusivo en catálogos compartidos. |
| 014 · 20–28 | `DO` de integridad de catálogos | Consulta estática a tablas propias. Un código base faltante aborta la transacción. | Solo FAREGAS. |
| 014 · 30–39 | `ALTER TABLE` y `UPDATE` de descripción histórica en `fg_pago` | Exclusivo en `fg_pago` por las columnas nuevas. El `UPDATE` escribe dos columnas propias y toma bloqueos de fila. Los subselects adquieren `AccessShareLock` en `entidadfinanciera` y `cuentacorriente`. | No cambia filas compartidas. Los triggers adicionales de AWS en `fg_pago` podrían ejecutar efectos indirectos que el script no verifica. |
| 014 · 42–61 | Nueve `ADD CONSTRAINT … FOREIGN KEY` validadas | `ShareRowExclusiveLock` en tablas referenciantes y catálogos propios referenciados. `fg_pago` ya tiene exclusivo. Validación recorre filas existentes. | Las FKs nuevas apuntan a `fg_*`. Las antiguas continúan hasta el final. |
| 014 · 63–109 | `CREATE OR REPLACE FUNCTION`, `REVOKE` y `CREATE OR REPLACE TRIGGER` de validación | Metadatos propios. Reemplazo del trigger con `ShareRowExclusiveLock` sobre `fg_pago` ya bloqueada. En un insert bancario el cuerpo usa `FOR SHARE` únicamente sobre la cuenta propia. | Solo FAREGAS. Rechaza el formato bancario antiguo en nuevas inserciones. |
| 014 · 111–116 | `CREATE TABLE fg_cuenta_bancaria_rotacion` con dos FKs | Exclusivo sobre la tabla nueva. Las referencias toman bloqueo de alta de FK sobre la cuenta propia. | Solo FAREGAS. |
| 014 · 118–132 | `CREATE FUNCTION`, `CREATE TRIGGER` y `REVOKE` de protección del maestro | Metadatos propios y `ShareRowExclusiveLock` en `fg_cuenta_bancaria` para el trigger. Protege datos descriptivos en `UPDATE`, permite cambiar `activo`. | Solo FAREGAS. Un cambio directo de `activo` no genera un evento de rotación. |
| 014 · 134–153 | `CREATE FUNCTION fg_rotar_cuenta_bancaria` y `REVOKE`. Su ejecución hace un `LOCK`, dos `UPDATE` y un `INSERT` | `ShareRowExclusiveLock` sobre la cuenta y bloqueos de fila al cambiar estado. Inserta historial propio. La FK del historial comprueba las dos cuentas. | Solo FAREGAS. La función serializa rotaciones y puede esperar un pago en curso. |
| 014 · 156–177 | Seis `ALTER TABLE … DROP CONSTRAINT`, 11 bajas en total | `AccessExclusiveLock` sobre las tablas FAREGAS alteradas. Al eliminar triggers internos asociados, PostgreSQL toma también `AccessExclusiveLock` sobre las seis tablas referenciadas de FARENET. | **Crítico.** Bloquea incluso `SELECT` concurrentes. Si confirma, elimina metadatos de triggers internos en tablas compartidas. |
| 014 · 179–194 | `DO` de comprobación en `pg_constraint` | Lectura de catálogo. Revisa que las seis tablas del alcance queden sin referencias a los seis catálogos externos. | Mientras se ejecuta siguen vigentes los bloqueos exclusivos tomados antes. |

No hay `GRANT`, `DELETE`, `TRUNCATE`, `DROP TABLE`, DDL explícito sobre tablas compartidas ni SQL dinámico en estos dos archivos. Los `REVOKE` actúan sobre funciones `fg_*`. En cambio, el motor sí elimina las entradas de triggers internos dependientes de las FKs. `RemoveTriggerById` adquiere el bloqueo exclusivo y lo conserva hasta el cierre de la transacción. [Documentación de ALTER TABLE](https://www.postgresql.org/docs/17/sql-altertable.html) · [Código de PostgreSQL 17, RemoveTriggerById](https://github.com/postgres/postgres/blob/REL_17_STABLE/src/backend/commands/trigger.c)

## 2. Dependencias y alcance compartido

| Referencia de FARENET | FKs que se retiran de FAREGAS | Resultado del ensayo confirmado |
|---|---|---|
| `cuentacorriente` | `fk_fg_pago_cuenta` | 2 triggers internos menos en el catálogo y bloqueo exclusivo |
| `entidadfinanciera` | `fk_fg_pago_entidad` | 2 triggers internos menos y bloqueo exclusivo |
| `moneda` | `fk_fg_pago_moneda`, `fk_fg_orden_pago_moneda`, `fk_fg_operacion_moneda`, `fk_fg_facturacion_moneda`, `fk_fg_credito_moneda`, `fk_fg_debito_moneda` | 12 triggers internos menos y bloqueo exclusivo |
| `tarjeta` | `fk_fg_pago_tarjeta` | 2 triggers internos menos y bloqueo exclusivo |
| `tipocontado` | `fk_fg_pago_tipo_contado` | 2 triggers internos menos y bloqueo exclusivo |
| `formapago` | `fk_fg_orden_pago_formapago` | 2 triggers internos menos y bloqueo exclusivo |

Solo se contaron los triggers de las FKs FAREGAS del laboratorio. No se extrapola la cantidad de triggers internos o de terceros en AWS. La 013 deja activas todas esas referencias. Pasar NULL a los campos bancarios legacy evita que esas dos FKs verifiquen la fila nueva, pero en el flujo completo siguen existiendo referencias compartidas no nulas a moneda y forma de pago.

## 3. Historia, operación y hallazgos

En la prueba se compararon las columnas originales del pago, incluidas las claves, importes, fechas, referencia bancaria y el indicador de envío. La 014 agregó dos valores históricos en columnas nuevas. La etiqueta y el número proceden del catálogo visible al momento de copiar y no prueban qué valores estaban vigentes al registrar el pago. Si el catálogo no devuelve un valor, la clave original se conserva. También se compararon certificados, facturación, notas y rangos o series sintéticos. No hubo emisión ni modificación de estos registros durante el corte.

| Severidad | Hallazgo | Acción propuesta antes de un despliegue |
|---|---|---|
| Crítica | La 014 puede bloquear lectores y escritores de los seis catálogos. El commit elimina 22 triggers internos en el modelo probado. | Separar el desacoplamiento y posponer las bajas. Si la restricción de metadatos compartidos sigue vigente, mantener las FKs originales en `inspeccion` y usar un diseño adicional que no las invoque en el flujo nuevo. |
| Alta | Un `UPDATE` de los históricos en `fg_pago` puede ejecutar triggers adicionales del destino. La auditoría local no conoce esos triggers ni el número de filas. | Revisar los triggers del destino antes de cualquier corte autorizado. Preferir una tabla histórica separada y una copia verificable para proteger los valores originales. |
| Alta | La BD admite una transferencia directa con cuenta activa y snapshot válidos aunque falten número de operación y fecha. El backend ordinario exige ambos. El trigger tampoco protege todas las columnas financieras frente a cualquier DML directo. | Hacer que la BD rechace datos bancarios incompletos en filas nuevas y definir una protección de inmutabilidad o privilegios de columnas para pagos históricos. |
| Alta | Se puede desactivar la cuenta con `UPDATE activo` sin crear una fila de rotación. La función actual solo alterna entre cuentas y deja el acceso efectivo sujeto al rol. | Usar un procedimiento auditado de activación, rotación y desactivación. Verificar ACL directas, heredadas, por columna y por defecto de las tablas y funciones propias. |
| Alta | La ruta de pagos de operaciones exige autenticación y `MENU_INICIO`. La revisión estática encontró que `obtenerPagosOperacion` y `guardarPagosOperacion` no validan la sede de la operación en el servicio. La ruta de pagos por certificado sí tiene una comprobación de sede. | Validar explícitamente el acceso a la sede tanto en lectura como en escritura. Añadir pruebas de autorización para una sede asignada y otra ajena. [Ruta de operaciones](../routes/faregas-operaciones.routes.js) · [Servicio de pagos](../services/faregas-pagos.service.js) |
| Media | El nombre de tarjeta de los documentos históricos se resuelve desde un catálogo local mutable. Cambiar esa etiqueta puede afectar reportes antiguos. | Capturar el nombre de tarjeta si el negocio exige reproducir exactamente una representación histórica. |
| Alta para conservación | La limpieza de productos y categorías ya podía eliminar pagos de operaciones mixtas. Tiene guardas de estado fiscal, que no equivalen a una prohibición general de eliminar pagos históricos. | Excluir esa operación del corte y revisar por separado una regla que preserve también pagos registrados sin comprobante protegido. [Servicio de impacto de productos](../services/faregas-productos-impacto.service.js) |

## 4. Backend y frontend

El análisis de rutas y SQL revisó maestros, certificado, duplicado, inventario, factura, impresión, reportes, resumen tributario y documentos emitidos. En servicios y controladores activos no hallé `FROM` ni `JOIN` a los seis catálogos externos de pagos. Las dos rutas de escritura en `fg_pago` usan cuenta propia y snapshot. Los campos legacy se consultan en `fg_pago` para conservar el contrato y reconocer pagos históricos. La validación, impresión y reportes usan `fg_tarjeta_pago` y snapshots bancarios. La cuenta SPOT de Banco de la Nación permanece en `fg_empresa`. Se conservan las lecturas compartidas de identidad fuera del circuito de pago.

La API mantiene `formasPago`, `tarjetas`, `entidadesFinancieras`, `cuentasCorrientes`, `cuentaFaregas` y los campos de claves que ya consumen los tres formularios. Pasaron **40 pruebas Vitest** de certificado, duplicado y venta de inventario, incluidas ambas cuentas en el formulario. El ensayo de PostgreSQL también comprobó el servicio de maestros y el registro bancario con un rol sin permisos de lectura sobre los seis catálogos compartidos. La prueba valida compatibilidad técnica y no certifica la infraestructura de AWS.

Pasaron **28 pruebas de backend** de consistencia de pagos, crédito puro, duplicados, inventario por cantidad y reporte financiero. El alcance de esta ejecución no incluye una suite completa de FAREGAS.

## 5. Evidencia en PostgreSQL 17.12

| Ensayo local aislado | Resultado observado |
|---|---|
| 013 mientras un lector mantenía `AccessShareLock` en `cuentacorriente` | Terminó en 22 ms en la primera corrida, con el lector abierto. |
| 014 con el mismo lector en `cuentacorriente` | Solicitó `AccessExclusiveLock`, falló con `55P03` en 5.064 ms y un segundo lector esperó 4.989 ms. El rollback conservó los triggers y eliminó los objetos parciales de la 014. |
| 014 con `RowExclusiveLock` sintético en `moneda`, sin ejecutar DML compartido | Solicitó `AccessExclusiveLock`, falló con `55P03` en 5.050 ms y otro lector esperó 4.987 ms. El rollback conservó filas y restricciones anteriores. |
| 014 retenida justo antes de confirmar, sin modificar el archivo fuente | Se observaron los seis `AccessExclusiveLock` concedidos. Después se revirtió esa transacción y se volvió a ejecutar el archivo completo. |
| 014 confirmada sin contención | 37 ms en el fixture inicial. Cero FKs externas del alcance, 22 triggers internos retirados y hashes de las filas de los seis catálogos sin cambios. Estos tiempos no predicen producción. |
| Historia y documentos | Comparación de columnas originales del pago y snapshots de certificados, comprobantes, notas y numeraciones de prueba. El nombre y el número de cuenta esperados quedaron en columnas nuevas. |
| Pago y rotación concurrentes | La rotación esperó el cierre del pago que usaba la cuenta anterior. Se observó la cuenta nueva en maestros y un pago posterior. El pago anterior conservó su clave y rechazó cambiar su referencia. |
| Desactivación y pago incompleto | `activo=false` por DML directo bloqueó los maestros pero no registró historial. Un insert de prueba sin operación ni depósito fue aceptado y se revirtió. |

El laboratorio se ejecutó en `127.0.0.1:65457`, base sintética `faregas_auditoria_bancos_qa`. Las sesiones compartidas se simularon mediante lectura y bloqueos, sin cerrar sesiones ajenas. Se midió el tiempo desde el inicio de cada operación. `lock_timeout` aplica por intento de adquisición y la latencia de una migración real también depende de escaneos, índices y contención. [Parámetros de cliente de PostgreSQL 17](https://www.postgresql.org/docs/17/runtime-config-client.html)

Una segunda corrida, con referencia y fechas bancarias no nulas y documentos fiscales sintéticos, reprodujo ambos timeouts y las seis concesiones de bloqueo exclusivo. En esa corrida, la espera total fue de 5.120 ms para `cuentacorriente` y 5.056 ms para `moneda`. Los lectores en cola esperaron 4.980 y 4.993 ms, respectivamente. Los pagos, documentos y correlativos de prueba conservaron sus valores originales.

Huellas originales verificadas:

| Archivo | SHA‑256 |
|---|---|
| `013_fg_cuenta_bancaria.sql` | `8402e7bf75c7572bd457137739bea31faf1480fb92faf19dc61079a5442814f8` |
| `014_fg_independencia_pagos.sql` | `1bb7a2b21bf747559f3af9af84f7503b884dc9e53fa5045d06dc2d3edc9fc043` |

## 6. Despliegue y recuperación

1. Mantener ambas migraciones fuera de AWS en este estado. Aprobar primero el diseño separado y probar el corte funcional y las consultas históricas en QA.
2. Crear objetos propios y cargar catálogos e historial desde una fuente aprobada en réplica o exportación. Aplicar el esquema aditivo de FAREGAS en una ventana propia, tras validar privilegios y dependencias. Mantener herramientas fiscales y de limpieza deshabilitadas durante las pruebas.
3. Activar el backend independiente cuando se verifiquen pagos nuevos con una cuenta sin permisos sobre catálogos compartidos y conciliación histórica completa. Si las FKs legacy permanecen, validar que todas las transacciones nuevas eviten esas rutas, no solo el insert en `fg_pago`.
4. Considerar retirar las FKs antiguas solo si existe autorización posterior que permita modificar esos metadatos y una ventana aprobada con FARENET. Con la prohibición actual, se omite esa fase. No cancelar conexiones ni reiniciar servicios de otros sistemas.

**Rollback de esquema.** Si una de las fases transaccionales falla antes del commit, revertir esa transacción y verificar objetos y conteos. Si la 013 ya había confirmado, conservarla. Si el esquema independiente ya recibe pagos, no volver a los binarios que consultan catálogos externos, no borrar ni recodificar filas y no reintroducir las FKs. Mantener FAREGAS en mantenimiento de escritura o volver a una versión compatible con el esquema propio, manteniendo las lecturas históricas. Revertir una cuenta solo mediante una rotación auditada. La propuesta define los puntos de reversión de un despliegue por fases.

## 7. Inventario exacto de la revisión

Este inventario identifica los archivos del corte que se revisó. **No constituye una orden de copia a AWS.** En una entrega posterior deben incluirse las dependencias que importen las versiones elegidas y volver a probarse sus huellas.

| Uso | Archivos relativos a `farenetBackend/modules/faregas` |
|---|---|
| Esquema auditado, retenido para AWS | `database/migrations/013_fg_cuenta_bancaria.sql`, `database/migrations/014_fg_independencia_pagos.sql` |
| Maestros, escritura y lectura de pagos | `services/faregas-cuenta-bancaria.service.js`, `services/faregas-pagos.service.js`, `services/faregas-venta-directa-canonica.service.js`, `services/faregas-duplicados.service.js`, `services/faregas-chips.service.js`, `services/faregas-dashboard.service.js` |
| Facturación, reportes e impresión | `services/faregas-comprobante-impreso.service.js`, `services/faregas-facturacion.service.js`, `services/faregas-documentos-emitidos-extendido.service.js`, `services/faregas-reporte-financiero.service.js`, `services/faregas-resumen-tributario.service.js` |
| Respuestas de API | `controllers/faregas-pagos.controller.js`, `controllers/faregas-duplicados.controller.js`, `controllers/faregas-chips.controller.js` |
| Dependencias de la versión local de facturación y resumen | `integrations/nubefact-faregas.client.js`, `services/faregas-nubefact-demo.policy.js`. Su presencia no autoriza encender la emisión. |
| Operación, documentación y pruebas, fuera del runtime | `database/INDEPENDENCIA_BANCARIA_013_014.md`, `database/README.md`, `tests/faregas-banco-demo.test.js` y este informe con su propuesta. |

Frontend · el corte bancario no exige cambiar componentes en ejecución. Se probó `src/modules/faregas/views/NuevoCertificado/pago-periodo-credito.test.tsx`, `src/modules/faregas/views/Inicio/DuplicadoCertificadoModal.test.tsx` y `src/modules/faregas/views/Chips/ModalVentaChips.test.tsx` en `farenetFrontend`. No se transfieren archivos de prueba como parte del runtime.

# Auditoría de separación de base de datos FAREGAS

**Estado · Diseño para aprobación. Despliegue sin autorizar.** Auditoría estática del árbol local de FAREGAS y de su DDL de referencia, con revisión de la documentación de PostgreSQL 17 y Amazon RDS. Fecha de revisión · 1 de diciembre de 2026.

El instalador local declara **74 tablas `fg_*` únicas, 53 secuencias técnicas y 12 claves foráneas hacia siete tablas externas**. También exige 13 contratos compartidos, algunos utilizados únicamente mediante consultas. Los SQL locales 013/014 definen seis tablas adicionales y se inventarían aparte. Estos números corresponden al código local. La versión, el catálogo, las filas, los permisos y la carga actuales de RDS quedan pendientes de comprobación autorizada. Los 29 usuarios son el número indicado por el equipo y requieren conciliación con el origen al corte.

## 1. Dependencias declaradas y objetos de base de datos

[DDL unificado de referencia](../../../database/MIGRACION_SCRIPT.sql). Su prevalidación exige `moneda`, `formapago`, `cuentacorriente`, `entidadfinanciera`, `tarjeta`, `tipocontado`, `persona`, `tipodocumentoidentidad`, `pais`, `departamento`, `provincia`, `distrito` y `seriedocumentobase`. La sección de privilegios también enumera lecturas compartidas. Este instalador presupone una base compartida. El destino requiere un DDL propio derivado del inventario y revisado por el DBA.

| Restricción | Columna FAREGAS | Referencia compartida | Acción declarada | Línea |
|---|---|---|---|---|
| `fk_fg_credito_moneda` | `moneda_key` | `moneda.key` | ON UPDATE CASCADE ON DELETE RESTRICT | [6542](../../../database/MIGRACION_SCRIPT.sql#L6542) |
| `fk_fg_debito_moneda` | `moneda_key` | `moneda.key` | ON UPDATE CASCADE ON DELETE RESTRICT | [6549](../../../database/MIGRACION_SCRIPT.sql#L6549) |
| `fk_fg_facturacion_moneda` | `moneda_key` | `moneda.key` | ON UPDATE CASCADE | [6556](../../../database/MIGRACION_SCRIPT.sql#L6556) |
| `fk_fg_operacion_moneda` | `moneda_key` | `moneda.key` | ON UPDATE CASCADE ON DELETE RESTRICT | [6563](../../../database/MIGRACION_SCRIPT.sql#L6563) |
| `fk_fg_orden_pago_formapago` | `formapago_key` | `formapago.key` | ON UPDATE CASCADE ON DELETE RESTRICT | [6570](../../../database/MIGRACION_SCRIPT.sql#L6570) |
| `fk_fg_orden_pago_moneda` | `moneda_key` | `moneda.key` | ON UPDATE CASCADE ON DELETE RESTRICT | [6577](../../../database/MIGRACION_SCRIPT.sql#L6577) |
| `fk_fg_pago_cuenta` | `cuentacorriente_key` | `cuentacorriente.key` | ON UPDATE CASCADE ON DELETE RESTRICT | [6584](../../../database/MIGRACION_SCRIPT.sql#L6584) |
| `fk_fg_pago_entidad` | `entidadfinanciera_key` | `entidadfinanciera.key` | ON UPDATE CASCADE ON DELETE RESTRICT | [6591](../../../database/MIGRACION_SCRIPT.sql#L6591) |
| `fk_fg_pago_moneda` | `moneda_key` | `moneda.key` | ON UPDATE CASCADE ON DELETE RESTRICT | [6598](../../../database/MIGRACION_SCRIPT.sql#L6598) |
| `fk_fg_pago_tarjeta` | `tarjeta_key` | `tarjeta.key` | ON UPDATE CASCADE ON DELETE RESTRICT | [6605](../../../database/MIGRACION_SCRIPT.sql#L6605) |
| `fk_fg_pago_tipo_contado` | `tipocontado_key` | `tipocontado.key` | ON UPDATE CASCADE ON DELETE RESTRICT | [6612](../../../database/MIGRACION_SCRIPT.sql#L6612) |
| `fk_fg_usuario_persona` | `persona_nrodocumentoidentidad` | `persona.nrodocumentoidentidad` | ON UPDATE CASCADE ON DELETE SET NULL | [6619](../../../database/MIGRACION_SCRIPT.sql#L6619) |

Once FKs corresponden al circuito comercial y una a usuarios. Los triggers internos de integridad en origen permanecen intactos. En el destino las 12 referencias se crean directamente contra tablas propias y se validan. Se comprueba también la dirección inversa en el inventario de origen. Una FK de otro sistema hacia una tabla `fg_*`, si existe, requiere evaluar el consumo posterior al corte y mantener el origen histórico disponible.

| Tipo | Hallazgo local | Diseño o verificación |
|---|---|---|
| Funciones y triggers base | `fg_bloquear_mutacion_movimiento_inventario_cantidad` y `fg_bloquear_mutacion_solicitud_evento` protegen movimientos y eventos con sus triggers propios. Su cuerpo no consulta tablas externas. | Conservar ambas protecciones, los índices, restricciones, valores por defecto y expresiones de exclusión. Reponer `btree_gist` y comprobar compatibilidad de versión. |
| Variantes bancarias 013 y 014 | 013 agrega `fg_cuenta_bancaria` y el trigger `fg_validar_cuenta_pago_trg`. 014 define `fg_forma_pago`, `fg_tarjeta_pago`, `fg_tipo_contado_pago`, `fg_moneda_pago` y `fg_cuenta_bancaria_rotacion`; incluye copia desde catálogos, actualización histórica y baja de 11 FKs. Agrega `fg_preservar_cuenta_bancaria` y `fg_rotar_cuenta_bancaria`. | Diseñar el esquema de destino directamente con referencias internas y auditoría de activación, desactivación y rotación. Conservar datos existentes de esos objetos si se confirma su presencia. Cualquier SQL 013/014 queda fuera de la ejecución en origen. |
| Vistas, rutinas, conexiones y jobs | El DDL base no declara vistas ni vistas materializadas. Los cron revisados se registran en Node. El análisis estático no certifica objetos instalados fuera del repositorio. | Obtener definición y dependencias de vistas, funciones, triggers, jobs y extensiones instalados. Revisar `pg_depend`, `pg_rewrite`, `pg_proc` y cuerpos con SQL dinámico; verificar FDW, `dblink`, publicaciones, suscripciones y listeners externos. Identificar entradas de origen y destino por OID y esquema. |
| Secuencias | 53 nombres únicos por `CREATE SEQUENCE` y `SEQUENCE NAME`; hay secuencias con `OWNED BY/nextval` e identidades. Los correlativos comerciales también se guardan en tablas propias. | Inventariar propietario y columna, tipo, incremento, límites, ciclo, caché, `last_value` e `is_called`. Buscar secuencias sin prefijo referenciadas por defaults u objetos fuera del DDL local. Ajustar solo el destino y demostrar que el siguiente ID queda fuera del rango ya usado o reservado. |
| Código sin definición local | `faregas-ventas.service.js` menciona `fg_orden_pago_movimiento` y `fg_talonario_serie`, ausentes del DDL analizado. La búsqueda estática no encontró una importación de ese servicio por una ruta activa. | Verificar ambos objetos, consumidores y datos en el origen. Si existen, clasificar y conservar su historial; si una ruta resulta activa y falta su esquema, bloquear el corte. |

Fuentes locales · [013](migrations/013_fg_cuenta_bancaria.sql) · [014](migrations/014_fg_independencia_pagos.sql) · [Auditoría bancaria previa](AUDITORIA_SEGURIDAD_FAREGAS_013_014.md).

## 2. Dependencias de ejecución y conversión de datos

| Área | Dependencia observada | Resolución propuesta en `faregas_prod` |
|---|---|---|
| Usuarios, perfiles, credenciales y nombres visibles | El alta, edición, listados y validación de identidad usan `persona`, `tipodocumentoidentidad`, `pais`, `departamento`, `provincia`, `distrito`. Certificados, dashboard, notificaciones y reporte financiero aún consultan `persona`. | Crear `fg_persona` con mínimo de datos autorizados y una clave estable por tipo y documento. Conservar la clave documental anterior para conciliar la FK actual. Consolidar los nombres del perfil propio y el historial sin inventar identidades. Crear `fg_tipo_documento_identidad`, `fg_pais`, `fg_departamento`, `fg_provincia`, `fg_distrito` con jerarquía interna. [Usuarios](../services/faregas-usuarios.service.js) · [Validación](../services/faregas-usuarios-validacion.service.js) · [Notificaciones](../services/faregas-notificaciones.service.js) · [Reporte](../services/faregas-reporte-financiero.service.js) |
| Personas y vehículos | El adaptador lee `persona`, `tarjetapropiedad`, `vehiculo`, `categoria`, `vehiculoclase`, `marca`, `modelo`, `combustible`, `color`, `carroceria`. Es utilizado por clientes/vehículos. La búsqueda de vehículo contempla placa actual, anterior y número de motor. | Migrar `fg_cliente`, `fg_vehiculo` y snapshots. Incorporar registros externos solo para expedientes FAREGAS con procedencia y datos mínimos. Agregar identificadores alternativos propios si la búsqueda se conserva, y maestros `fg_categoria_vehicular`, `fg_clase_vehiculo`, `fg_marca_vehiculo`, `fg_modelo_vehiculo`, `fg_combustible`, `fg_color`, `fg_carroceria`. Placa desconocida y DNI/RUC nuevo se resuelven con captura propia o proveedor autorizado, con contrato y alcance aprobados. [Adaptador y mapeo](../integrations/farenet-read.adapter.js) |
| Maestros de caja, inspección y vehículos | `/api/maestros` consulta además `tipoplaca`, `conceptoinspeccion`, `conceptoinspecciondetalle`, `tipoinspeccion`, `tipocertificado`, `tipoautorizacion`, `tipodocumento`, `tipopoliza`, `aseguradora`, `linea`, `usuario`, `perfil` y `usuario_planta`. También devuelve catálogos bancarios y de pago legacy. | Medir el uso real por ruta y comparar respuesta con el frontend. Conservar contratos usados, con fuentes propias. Reusar `fg_tarifa`, `fg_servicio`, `fg_tipo_certificado`, `fg_planta` y asignaciones FAREGAS donde haya equivalencia comprobada. Para los restantes usados, crear maestros del mismo dominio con prefijo `fg_`, con claves activas e históricas necesarias. No copiar cuentas, usuarios, perfiles o líneas de FARENET en bloque. Aprobar cualquier retiro de ruta. [Rutas](../../../routes/maestros.routes.js) · [Consultas](../../../controllers/maestros.controller.js) |
| Pagos, caja y detracción | Las FKs cubren los seis catálogos de pago. El servicio local de cuentas ya consulta objetos propios, mientras los maestros globales aún usan tablas compartidas. | Conservar claves de moneda, forma, tarjeta y medio en los cuatro maestros `fg_*` definidos por la variante bancaria. Migrar claves históricas de entidad y cuenta referenciadas a catálogos legacy propios, con descripción/número solo si existe autorización, provenance y acceso restringido. Conservar las claves originales aunque falte una descripción. Usar `fg_cuenta_bancaria` para cuentas operativas y snapshot inmutable por pago nuevo. Preservar cuenta SPOT, bases, impuestos, cuotas y cálculo vigente. [Servicio bancario](../services/faregas-cuenta-bancaria.service.js) |
| Series, correlativos e impuestos | `faregas-series.service.js` y `faregas-resumen-tributario.service.js` consultan `seriedocumentobase`. La primera tiene lecturas con `LATERAL`. | Materializar solo las bases de serie usadas en `fg_serie_documento_base` y mapear su identidad/criterios de vigencia explícitamente. Mantener `fg_serie_comprobante`, rangos de certificados, estados, ambiente, prefijo, último emitido/reservado y configuración por empresa/sede. Conciliar registros fiscales y reservas antes de abrir escritores. [Series](../services/faregas-series.service.js) · [Resumen tributario](../services/faregas-resumen-tributario.service.js) |
| Empresas, certificados, inventario y tarifas | Tablas propias y relaciones internas del DDL. Algunas vistas agregan nombres o catálogos mediante las consultas anteriores. | Copiar íntegro el grafo propio con IDs, ventas, lotes y movimientos, certificados y versiones, solicitudes y eventos. No volver a sembrar maestros encima de tarifas, series, descuentos ni formatos reales. Conservar la trazabilidad histórica aun si un catálogo deja de estar activo. |
| NubeFact, contingencia, correo y procesos | Trabajos, intentos, facturación, series, tokens de lease y configuración por empresa están repartidos entre tablas `fg_*` y variables del proceso; cron en Node. | Preservar estados e idempotencia, separar trabajos activos y vencidos durante la pausa. Sin petición al facturador, al correo ni recuperación automática en pruebas/corte. Configuración externa y secretos se provisionan por canal seguro, sin copiarlos a SQL o informe. [Cron](../../../cron_jobs.js) · [Configuración](../../../config/integrations.config.js) |
| Formatos y recursos | Versiones en BD y archivos referenciados por `storageKey`; el servicio usa `FAREGAS_FORMATOS_STORAGE_PATH`. | Copia con inventario y hashes de DOCX, HTML, CSS, imágenes, logos y recursos realmente utilizados. Verificar una apertura y render por familia, además de archivos legibles de versiones históricas. [Formatos](../services/faregas-formatos.service.js) |

## 3. Modelo objetivo y backend

- **Identidad y ámbito.** `fg_usuario` → `fg_persona`, perfiles, permisos y sedes propias. Mantener `fg_usuario_perfil`, `fg_usuario_planta`, `fg_perfil_permiso`, `fg_perfil_planta`, sesiones, inventario de credenciales, custodia y MFA. Las cuentas técnicas de PostgreSQL son distintas de los usuarios de la aplicación. El perfil y la sede efectivos se comparan por usuario con la matriz aprobada.
- **Operación técnica.** Sede/empresa → categorías/servicio/tarifa/producto → cliente/vehículo → certificado con versión, datos técnicos GLP/GNV/conformidad, titular, duplicados, chip y rangos. Mantener las FKs y snapshots internos existentes y los archivos por versión.
- **Operación comercial y fiscal.** Operación/detalle → orden → pago; operación/certificado → factura → cuotas, intentos, documentos electrónicos, crédito/débito, anulaciones, contingencia y notas en cola. Moneda, medio y forma referencian sus maestros propios. La cuenta nueva referencia una cuenta interna auditable. Los campos históricos de entidad y cuenta pueden referenciar catálogos legacy propios cuando el valor exista y esté autorizado; una discrepancia queda en conciliación, con la clave original preservada. Índices, unicidad, reglas de estado e idempotencia se mantienen.
- **Alcance.** Mantener las tablas `public.fg_*` y sus nombres para minimizar cambios. Usar esquemas de staging sin acceso del backend y fuera del contrato operativo. Verificar con catálogo y pruebas que toda FK de negocio apunta a tablas propias, que las vistas, funciones, defaults y triggers no salen de la base y que no existen FDW ni conexiones auxiliares a FARENET. Los objetos internos del motor y `btree_gist` siguen disponibles.
- **Pool y arranque.** `config/database.js` usa un solo `pg.Pool` configurado por `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` y `DB_PASSWORD`, sin opción TLS explícita en este checkout. Preparar un perfil independiente en `APP_ENV_FILE`, definir CA RDS y verificación de certificado/hostname, comprobar `current_database()`, versión de esquema y rol efectivo en el arranque/readiness. Fallar en cerrado si no coinciden y bloquear workers antes del chequeo. Probar un arranque fallido contra destino incorrecto con credenciales sintéticas. [Pool](../../../config/database.js) · [Arranque](../../../app.js) · [TLS de RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/PostgreSQL.Concepts.General.SSL.html)
- **APIs y UI.** Sustituir el adaptador FARENET y todos los joins y maestros indicados en la sección 2. Mantener los contratos de `/api/faregas`, `/api/maestros`, `/api/externos`, `/api/global-auth` y Socket.IO que los consumidores actuales usan. `global-auth` delega a auth FAREGAS. `/api/externos` delega en clientes; verificar específicamente el comportamiento de DNI/RUC con y sin proveedor y sin datos en origen. Aislar el backend FAREGAS como proceso con pool y credenciales propios en el corte.
- **Permisos.** Dueño de objetos sin login, rol de migración separado con vigencia limitada, rol de aplicación con DML y secuencias estrictamente necesarios y rol lector para auditoría. Limitar DDL, temp/staging, custodia, inventario de credenciales y funciones con privilegios elevados. Probar grants efectivos e indirectos y fijar `search_path` de funciones sensibles. Ningún rol operativo recibe permisos de escritura en la base compartida para efectuar el corte.

## 4. Preservación y controles de copia

1. Construir el padrón de los **29 usuarios reportados** a partir del listado vigente autorizado, discriminando activos, históricos e identidades pendientes. Mantener usernames exactos, hashes bcrypt sin rehash, MFA cifrado, inventario y custodia de credenciales, perfiles, empresas y sedes. Comparar a nivel de registro sin emitir valores de hash ni datos personales en reportes. No reactivar cuentas ni reaplicar filtros de importaciones anteriores. Un conteo discrepante se explica por registro y requiere aprobación.
2. Las claves de cifrado de MFA y custodia provienen de `FAREGAS_CREDENTIAL_VAULT_KEY` en el código. Validar la versión y el descifrado en un ambiente de acceso controlado. El equipo decide si preserva sesiones activas o exige nuevo login al corte. En ambos casos se conserva historial de sesión y auditoría. Si se invalidan sesiones, coordinar expiración/revocación y probar logout y Socket.IO. [Custodia](../services/faregas-credencial-custodia.service.js) · [MFA](../services/faregas-mfa.service.js)
3. Exportar tablas propias completas, incluidos registros inactivos, cancelaciones y reintentos, conservando IDs, timestamps, estados y referencias. Para tablas compartidas exportar únicamente columnas y registros aprobados, derivados de referencias con una consulta reproducible. Los catálogos públicos de selección pueden requerir valores vigentes adicionales; cada inclusión tiene finalidad y titular responsable. Mantener un manifiesto con tablas, PK, tamaños, conteos, digests ordenados por PK, excepciones, procedencia, versión y punto de corte.
4. Conciliar series por empresa, sede, tipo y entorno, certificado por rangos y tipo, y documentos por clave fiscal, incluidos reservados, anulados o pendientes. Igualar el estado comercial y demostrar unicidad. Los valores de secuencia técnica se capturan después de drenar escritores. La comparación con `MAX(id)` es un control adicional y deja margen para valores ya reservados por caché. Separar esa validación de cualquier numeración que se asigna comercialmente.
5. Validar importes, saldos, IGV, SPOT, descuentos y cortesías por sede/período/moneda, relaciones órdenes-pagos-facturas, referencias históricas y huellas de plantillas. Proteger archivos de datos y copias de MFA, custodia y credenciales con cifrado, acceso reducido, registro de acceso y retención acordada.

## 5. Procedimiento de ensayo, sincronización y corte

| Etapa | Acción propuesta | Condición para avanzar |
|---|---|---|
| Inventario autorizado | Un DBA ejecuta consultas de catálogo de solo lectura en una sesión acotada o sobre un clon autorizado. Comparar `pg_class`, `pg_constraint` en ambos sentidos, `pg_trigger` internos/usuario, `pg_proc`, `pg_sequences`, `pg_attrdef`, `pg_depend`, vistas, roles y ACL, fórmulas de defaults, objetos grandes y tablas sin PK. Revisar versión, extensiones, tamaño, codificación, collation, zonas y jobs. | Sin objetos o consumidores desconocidos y con manifiesto firmado. La auditoría actual carece de acceso a esa evidencia. |
| Ensayo aislado | Crear destino vacío y DDL dedicado en QA. Exportar desde clon o réplica autorizada si es viable. Con acceso directo autorizado, usar dump de solo lectura de tablas propias y proyecciones compartidas en una instantánea `REPEATABLE READ READ ONLY` coordinada con `pg_export_snapshot()` y `pg_dump --snapshot` si se usan varias sesiones. Incluir explícitamente secuencias y dependencias aprobadas; un filtro de tablas por prefijo no garantiza un dump autocontenido. | Exportación reproducible y estimación medida de tiempos. Si se usa réplica, verificar atraso y que soporte el mecanismo elegido; validar contra el punto de corte del primario. |
| Restauración controlada | Dump de datos en formato custom, lista de objetos revisada con `pg_restore --list`, inspección offline de SQL, restauración a staging y después al esquema dedicado. Evitar restaurar dueños/ACL del origen (`--no-owner --no-acl`), usar `--exit-on-error`, validando la base esperada. Cargar maestros, datos y después índices/FKs cuando corresponda; validar todas las constraints antes de abrir la app. | Cero divergencias inexplicadas. Recuperación reproducida desde respaldo. |
| Preparación del corte | Precargar recursos y ensayar snapshot inicial `S0`. Preparar instancia FAREGAS destino cerrada a escrituras, con endpoint de salud y configuración verificados. Autorizar una ventana de mantenimiento **solo FAREGAS**. Registrar todos los escritores, accesos directos, cron, leases en curso e integraciones; preparar responsables, criterios de abortar y presupuesto de tiempo/carga. | Se puede drenar FAREGAS sin detener FARECOM, IIS, EC2 ni RDS. |
| Cierre de brecha final | Cerrar entradas mutantes FAREGAS, drenar solicitudes y transacciones iniciadas, detener sus workers y verificar que ningún escritor autorizado de `fg_*` quede activo. Registrar checkpoint temporal y de WAL como evidencia, sin asumir que el LSN sustituye al snapshot. Obtener `S1` consistente de todos los datos FAREGAS y de las proyecciones compartidas requeridas. Si el volumen lo permite, recargar desde `S1` en **otro destino vacío**. Si se usa precarga, comparar `S0` y `S1` por PK y digest incluyendo altas, cambios y bajas, con carga transaccional al staging/destino. Para tablas sin PK o con claves mutables usar copia completa en `S1` y preservar las filas de `S0` en respaldo. Capturar secuencias y archivos finales con escritores drenados. | Se verifica `S1` completo, incluidas borraduras legítimas, filas antiguas modificadas y catálogo usado. Ningún filtro por `updated_at` o ID máximo se acepta como única garantía. |
| Cambio de backend | Apuntar solamente el proceso FAREGAS al DSN nuevo y probar de punta a punta en modo lectura. Mantener sellada la escritura de origen para FAREGAS y evitar dual-write. Cambiar el upstream/ruta FAREGAS según su topología autorizada, sin intervención sobre FARECOM. Validar TLS, rol, rutas, Socket.IO y parámetros de emisión antes de abrir la escritura. | Autorizar un solo escritor sobre el destino. NubeFact, correo y tareas pendientes siguen bloqueados hasta una aprobación aparte. |
| Estabilización | Revisar informes, métricas, conteos, colas, respaldo y alertas. Mantener fuente y respaldos con fecha de retención, access log y sin borrados. | Firmas de operaciones FAREGAS, DBA, seguridad, finanzas y responsable de FARECOM. |

Una exportación lógica consistente puede convivir con lecturas y escrituras ordinarias, pero toma bloqueos de lectura y consume I/O, CPU, conexiones y espacio. Se debe fijar presupuesto de espera de bloqueo, duración y carga. `pg_restore` se limita a la base destino y a los elementos del manifiesto. El camino base excluye CDC/publicaciones y slots en origen. Habilitar replicación lógica puede exigir modificar un parámetro estático y reiniciar RDS, y los slots retienen WAL; además, la replicación lógica no sincroniza por sí sola DDL ni secuencias. [pg_dump 17](https://www.postgresql.org/docs/17/app-pgdump.html) · [pg_restore 17](https://www.postgresql.org/docs/17/app-pgrestore.html) · [Replicación lógica en RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/PostgreSQL.Concepts.General.FeatureSupport.LogicalReplication.html) · [Restricciones de PostgreSQL 17](https://www.postgresql.org/docs/17/logical-replication-restrictions.html)

## 6. Riesgos, recuperación y alternativas de RDS

| Riesgo | Prevención y decisión |
|---|---|
| Carga o espera en RDS compartido | Establecer línea base y umbrales aprobados de CPU, IOPS, latencia/cola de disco, espacio, conexiones, atraso de réplica y latencia por sistema. Usar exportación deliberadamente de baja concurrencia y ensayar tiempos; vigilar transacciones antiguas, `pg_locks`, `pg_stat_activity` y CloudWatch. Si se supera el presupuesto, terminar solo el exportador propio. Validar con responsables de FARECOM y FARENET. |
| Datos sensibles y acceso accidental al origen | Segregar perfiles y redes, usar CA y cuentas con privilegios mínimos, proteger archivos de exportación y revisar el DSN efectivo. En la misma instancia los roles son de clúster. Si el origen concede `CONNECT` a `PUBLIC`, retirar un grant individual no bloquea ese permiso efectivo; si el aislamiento exigido no puede demostrarse sin cambiar ACL de origen, usar instancia dedicada. |
| FKs, metadatos y huérfanos | Foto de dependencias y ACL al inicio y al final del ensayo. Ninguna modificación de objetos, triggers ni FKs de origen. Validar referencias internas y trazabilidad de claves legacy. Mantener consumidores externos identificados en la planificación. |
| Respaldos y restauración | Cifrar exportación y archivos, validar SHA-256 y ensayo de restauración, acordar RPO/RTO y retención. RDS PITR restaura una **instancia nueva**. Verificar tiempo de disponibilidad y recuperación selectiva de FAREGAS en un destino protegido antes de abrir operación. |
| Vuelta atrás antes de la primera escritura destino | Verificar que el destino sigue sin nuevas operaciones y que los workers están detenidos. Volver el backend FAREGAS a configuración anterior y reabrir origen una vez constatada la única instancia escritora. |
| Incidente después de la primera escritura destino | Cerrar mutaciones en destino y preservar las dos copias y sus registros. Bajo las restricciones actuales se recupera hacia adelante en `faregas_prod` o desde respaldo/PITR a otra instancia, conciliando todo evento posterior y evitando reutilizar correlativos. Reabrir `inspeccion` directamente perdería esas escrituras. Una reconciliación de regreso que escriba en la base compartida requiere autorización y diseño aparte. |

| Dimensión | Base nueva en el RDS actual | Instancia RDS dedicada |
|---|---|---|
| Datos y permisos | Separación de base, esquemas y ACL de objetos. Endpoint, roles del clúster y parte de la administración compartidos. | Endpoint, roles, red y permisos independientes. Más fácil demostrar ausencia de acceso desde el backend FAREGAS al origen. |
| FARECOM y FARENET | Comparten CPU, memoria, I/O, conexiones, almacenamiento, mantenimientos y fallas de instancia. La restauración inicial agrega carga al mismo RDS. | Aislamiento de capacidad, mantenimiento y failover. El origen todavía soporta el costo de su exportación o preparación de un clon. |
| Backups, PITR y costo | Menor costo incremental estimado si existe capacidad disponible. PITR a instancia nueva contiene la instancia compartida. Acordar control de acceso y restauración selectiva. | Costo adicional de instancia, almacenamiento, HA/backups y operación; permite dimensionar, probar restores y acordar RPO/RTO propios. Cotizar con región, carga y retención reales. |
| Decisión | Opción transitoria si capacidad, carga, permisos efectivos y ventanas cumplen las pruebas. | Opción recomendada para reducir el impacto sobre FARECOM y tener recuperación operativa independiente. |

Referencias de infraestructura · [Métricas de Amazon RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/rds-metrics.html) · [Restauración a un punto en el tiempo](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_PIT.html).

## 7. Matriz de pruebas y aprobación

Todas las siguientes comprobaciones quedan pendientes de un ensayo autorizado. Esta auditoría no ejecutó una migración ni una certificación funcional.

| Prueba | Criterio de aceptación |
|---|---|
| Integridad estructural | Manifiesto origen/destino firmado, todas las relaciones internas validadas, cero objetos, endpoints o rutinas operativas con conexión a FARENET, cero grants imprevistos, extensiones y triggers correctos. |
| Usuarios y autorización | Conciliar uno por uno los 29 usuarios esperados y el histórico. Login autorizado, MFA, recuperación, sesión, cambio de sede, perfil y permisos efectivos. Rechazo por sede ajena y verificación de los contratos de listado y Socket.IO. |
| Certificados y formatos | GLP/GNV/conformidad, borrador, emisión técnica simulada, versión, rectificación, duplicado, PDF y etiquetas de impresiones históricas. Huellas de plantillas y recursos completos. |
| Inventario, caja y bancos | Venta de chip/hojas, stock, reservas, pago bancario autorizado, activación/desactivación/rotación auditadas, validación de fecha/número de operación y conservación de históricos. Contado, crédito, cuotas, pagos combinados, cortesía y detracciones comparados contra origen. |
| Facturación y reportes | Comparar series, duplicidad, estados, saldos, impuestos, solicitudes, notas, colas y reportes por sede/fecha. Integraciones simuladas sin salida a NubeFact ni correo. Verificar que cron no procese trabajos durante el corte. |
| Continuidad y seguridad | Simular copia interrumpida, pérdida de conexión, fallo de validación, rollback antes de apertura y recuperación en destino después de escrituras. Medir tiempo de corte y comprobar alertas y ausencia de impacto fuera del SLA. |

**Antes de autorizar** deben estar aprobados el inventario real de origen, la matriz de datos autorizados, el DDL y los cambios de backend revisados, los resultados del ensayo con tiempos y métricas, el presupuesto de parada FAREGAS, los RPO/RTO, el procedimiento de recuperación, el responsable de apertura y la verificación de emisión deshabilitada. Si falla una condición, se preserva el origen como autoridad y se pospone el cambio.

## Anexo A. Tablas del DDL local

El número de línea corresponde a la primera definición activa en `database/MIGRACION_SCRIPT.sql`. Se deduplican declaraciones defensivas. El inventario de producción deberá conservar también objetos adicionales confirmados en el catálogo real.

| Tabla | Línea del DDL |
|---|---|
| `fg_auditoria_acceso` | [200](../../../database/MIGRACION_SCRIPT.sql#L200) |
| `fg_auditoria_config` | [278](../../../database/MIGRACION_SCRIPT.sql#L278) |
| `fg_categoria_servicio` | [316](../../../database/MIGRACION_SCRIPT.sql#L316) |
| `fg_certificado` | [347](../../../database/MIGRACION_SCRIPT.sql#L347) |
| `fg_certificado_chip` | [396](../../../database/MIGRACION_SCRIPT.sql#L396) |
| `fg_certificado_conformidad` | [408](../../../database/MIGRACION_SCRIPT.sql#L408) |
| `fg_certificado_duplicado` | [427](../../../database/MIGRACION_SCRIPT.sql#L427) |
| `fg_certificado_formato` | [478](../../../database/MIGRACION_SCRIPT.sql#L478) |
| `fg_certificado_formato_version` | [518](../../../database/MIGRACION_SCRIPT.sql#L518) |
| `fg_certificado_glp` | [559](../../../database/MIGRACION_SCRIPT.sql#L559) |
| `fg_certificado_glp_componente` | [580](../../../database/MIGRACION_SCRIPT.sql#L580) |
| `fg_certificado_glp_verificacion` | [620](../../../database/MIGRACION_SCRIPT.sql#L620) |
| `fg_certificado_gnv` | [656](../../../database/MIGRACION_SCRIPT.sql#L656) |
| `fg_certificado_gnv_componente` | [685](../../../database/MIGRACION_SCRIPT.sql#L685) |
| `fg_certificado_gnv_verificacion` | [725](../../../database/MIGRACION_SCRIPT.sql#L725) |
| `fg_certificado_titular` | [781](../../../database/MIGRACION_SCRIPT.sql#L781) |
| `fg_certificado_vehiculo` | [818](../../../database/MIGRACION_SCRIPT.sql#L818) |
| `fg_certificado_version` | [856](../../../database/MIGRACION_SCRIPT.sql#L856) |
| `fg_chip` | [903](../../../database/MIGRACION_SCRIPT.sql#L903) |
| `fg_chip_codigo_reserva` | [2437](../../../database/MIGRACION_SCRIPT.sql#L2437) |
| `fg_chip_movimiento` | [940](../../../database/MIGRACION_SCRIPT.sql#L940) |
| `fg_cliente` | [975](../../../database/MIGRACION_SCRIPT.sql#L975) |
| `fg_correlativo_certificado` | [1014](../../../database/MIGRACION_SCRIPT.sql#L1014) |
| `fg_correlativo_certificado_sede` | [1074](../../../database/MIGRACION_SCRIPT.sql#L1074) |
| `fg_credencial_custodia` | [7591](../../../database/MIGRACION_SCRIPT.sql#L7591) |
| `fg_credito` | [1124](../../../database/MIGRACION_SCRIPT.sql#L1124) |
| `fg_debito` | [1200](../../../database/MIGRACION_SCRIPT.sql#L1200) |
| `fg_descuento` | [1265](../../../database/MIGRACION_SCRIPT.sql#L1265) |
| `fg_descuentocliente` | [1338](../../../database/MIGRACION_SCRIPT.sql#L1338) |
| `fg_descuentocomprobante` | [1391](../../../database/MIGRACION_SCRIPT.sql#L1391) |
| `fg_descuentodetalle` | [1439](../../../database/MIGRACION_SCRIPT.sql#L1439) |
| `fg_documento_anulacion` | [1490](../../../database/MIGRACION_SCRIPT.sql#L1490) |
| `fg_documento_electronico_operacion` | [1540](../../../database/MIGRACION_SCRIPT.sql#L1540) |
| `fg_ejecutivo` | [1582](../../../database/MIGRACION_SCRIPT.sql#L1582) |
| `fg_empresa` | [1627](../../../database/MIGRACION_SCRIPT.sql#L1627) |
| `fg_empresa_facturador` | [1648](../../../database/MIGRACION_SCRIPT.sql#L1648) |
| `fg_facturacion` | [1689](../../../database/MIGRACION_SCRIPT.sql#L1689) |
| `fg_facturacion_contingencia` | [7533](../../../database/MIGRACION_SCRIPT.sql#L7533) |
| `fg_facturacion_cuota` | [1789](../../../database/MIGRACION_SCRIPT.sql#L1789) |
| `fg_facturacion_intento` | [1837](../../../database/MIGRACION_SCRIPT.sql#L1837) |
| `fg_inventario_cantidad_movimiento` | [1871](../../../database/MIGRACION_SCRIPT.sql#L1871) |
| `fg_nota_credito_trabajo` | [1909](../../../database/MIGRACION_SCRIPT.sql#L1909) |
| `fg_notificacion` | [1958](../../../database/MIGRACION_SCRIPT.sql#L1958) |
| `fg_notificacion_destinatario` | [1979](../../../database/MIGRACION_SCRIPT.sql#L1979) |
| `fg_operacion_comercial` | [2033](../../../database/MIGRACION_SCRIPT.sql#L2033) |
| `fg_operacion_detalle` | [2082](../../../database/MIGRACION_SCRIPT.sql#L2082) |
| `fg_operacion_detalle_chip` | [2117](../../../database/MIGRACION_SCRIPT.sql#L2117) |
| `fg_orden_pago` | [2148](../../../database/MIGRACION_SCRIPT.sql#L2148) |
| `fg_pago` | [2208](../../../database/MIGRACION_SCRIPT.sql#L2208) |
| `fg_perfil` | [2252](../../../database/MIGRACION_SCRIPT.sql#L2252) |
| `fg_perfil_permiso` | [2264](../../../database/MIGRACION_SCRIPT.sql#L2264) |
| `fg_perfil_planta` | [2276](../../../database/MIGRACION_SCRIPT.sql#L2276) |
| `fg_permiso` | [2287](../../../database/MIGRACION_SCRIPT.sql#L2287) |
| `fg_planta` | [2301](../../../database/MIGRACION_SCRIPT.sql#L2301) |
| `fg_producto_facturacion` | [2317](../../../database/MIGRACION_SCRIPT.sql#L2317) |
| `fg_producto_inventariable` | [2416](../../../database/MIGRACION_SCRIPT.sql#L2416) |
| `fg_producto_inventariable_sede` | [2474](../../../database/MIGRACION_SCRIPT.sql#L2474) |
| `fg_producto_sede` | [2508](../../../database/MIGRACION_SCRIPT.sql#L2508) |
| `fg_serie_comprobante` | [2547](../../../database/MIGRACION_SCRIPT.sql#L2547) |
| `fg_servicio` | [2604](../../../database/MIGRACION_SCRIPT.sql#L2604) |
| `fg_solicitud_operacion` | [2651](../../../database/MIGRACION_SCRIPT.sql#L2651) |
| `fg_solicitud_operacion_evento` | [2694](../../../database/MIGRACION_SCRIPT.sql#L2694) |
| `fg_taller_autorizado` | [2742](../../../database/MIGRACION_SCRIPT.sql#L2742) |
| `fg_tarifa` | [2782](../../../database/MIGRACION_SCRIPT.sql#L2782) |
| `fg_tipo_certificado` | [2825](../../../database/MIGRACION_SCRIPT.sql#L2825) |
| `fg_usuario` | [2846](../../../database/MIGRACION_SCRIPT.sql#L2846) |
| `fg_usuario_credencial` | [7574](../../../database/MIGRACION_SCRIPT.sql#L7574) |
| `fg_usuario_mfa` | [7513](../../../database/MIGRACION_SCRIPT.sql#L7513) |
| `fg_usuario_perfil` | [6482](../../../database/MIGRACION_SCRIPT.sql#L6482) |
| `fg_usuario_planta` | [2862](../../../database/MIGRACION_SCRIPT.sql#L2862) |
| `fg_usuario_sesion` | [2873](../../../database/MIGRACION_SCRIPT.sql#L2873) |
| `fg_vehiculo` | [2916](../../../database/MIGRACION_SCRIPT.sql#L2916) |
| `fg_venta` | [2978](../../../database/MIGRACION_SCRIPT.sql#L2978) |
| `fg_venta_detalle` | [3000](../../../database/MIGRACION_SCRIPT.sql#L3000) |

## Anexo B. Secuencias técnicas del DDL local

| Secuencia | Primera definición o cláusula de identidad |
|---|---|
| `fg_auditoria_acceso_id_seq` | [258](../../../database/MIGRACION_SCRIPT.sql#L258) |
| `fg_auditoria_config_id_seq` | [296](../../../database/MIGRACION_SCRIPT.sql#L296) |
| `fg_categoria_servicio_id_seq` | [334](../../../database/MIGRACION_SCRIPT.sql#L334) |
| `fg_certificado_duplicado_id_seq` | [465](../../../database/MIGRACION_SCRIPT.sql#L465) |
| `fg_certificado_formato_id_seq` | [497](../../../database/MIGRACION_SCRIPT.sql#L497) |
| `fg_certificado_formato_version_id_seq` | [538](../../../database/MIGRACION_SCRIPT.sql#L538) |
| `fg_certificado_glp_componente_id_seq` | [600](../../../database/MIGRACION_SCRIPT.sql#L600) |
| `fg_certificado_glp_verificacion_id_seq` | [636](../../../database/MIGRACION_SCRIPT.sql#L636) |
| `fg_certificado_gnv_componente_id_seq` | [705](../../../database/MIGRACION_SCRIPT.sql#L705) |
| `fg_certificado_gnv_verificacion_id_seq` | [741](../../../database/MIGRACION_SCRIPT.sql#L741) |
| `fg_certificado_id_seq` | [761](../../../database/MIGRACION_SCRIPT.sql#L761) |
| `fg_certificado_titular_id_seq` | [798](../../../database/MIGRACION_SCRIPT.sql#L798) |
| `fg_certificado_version_id_seq` | [883](../../../database/MIGRACION_SCRIPT.sql#L883) |
| `fg_chip_id_seq` | [927](../../../database/MIGRACION_SCRIPT.sql#L927) |
| `fg_chip_movimiento_id_seq` | [962](../../../database/MIGRACION_SCRIPT.sql#L962) |
| `fg_cliente_id_seq` | [994](../../../database/MIGRACION_SCRIPT.sql#L994) |
| `fg_correlativo_certificado_id_seq` | [1054](../../../database/MIGRACION_SCRIPT.sql#L1054) |
| `fg_correlativo_certificado_sede_id_seq` | [1104](../../../database/MIGRACION_SCRIPT.sql#L1104) |
| `fg_credito_id_seq` | [1180](../../../database/MIGRACION_SCRIPT.sql#L1180) |
| `fg_debito_id_seq` | [1245](../../../database/MIGRACION_SCRIPT.sql#L1245) |
| `fg_descuento_id_seq` | [1318](../../../database/MIGRACION_SCRIPT.sql#L1318) |
| `fg_descuentocliente_id_seq` | [1371](../../../database/MIGRACION_SCRIPT.sql#L1371) |
| `fg_descuentocomprobante_id_seq` | [1419](../../../database/MIGRACION_SCRIPT.sql#L1419) |
| `fg_descuentodetalle_id_seq` | [1470](../../../database/MIGRACION_SCRIPT.sql#L1470) |
| `fg_documento_anulacion_id_seq` | [1527](../../../database/MIGRACION_SCRIPT.sql#L1527) |
| `fg_documento_electronico_operacion_id_seq` | [1569](../../../database/MIGRACION_SCRIPT.sql#L1569) |
| `fg_ejecutivo_id_seq` | [1607](../../../database/MIGRACION_SCRIPT.sql#L1607) |
| `fg_empresa_facturador_id_seq` | [1676](../../../database/MIGRACION_SCRIPT.sql#L1676) |
| `fg_facturacion_cuota_id_seq` | [1810](../../../database/MIGRACION_SCRIPT.sql#L1810) |
| `fg_facturacion_id_seq` | [1824](../../../database/MIGRACION_SCRIPT.sql#L1824) |
| `fg_facturacion_intento_id_seq` | [1858](../../../database/MIGRACION_SCRIPT.sql#L1858) |
| `fg_inventario_cantidad_movimiento_id_seq` | [1896](../../../database/MIGRACION_SCRIPT.sql#L1896) |
| `fg_nota_credito_trabajo_id_seq` | [1945](../../../database/MIGRACION_SCRIPT.sql#L1945) |
| `fg_notificacion_destinatario_id_seq` | [1993](../../../database/MIGRACION_SCRIPT.sql#L1993) |
| `fg_notificacion_id_seq` | [2013](../../../database/MIGRACION_SCRIPT.sql#L2013) |
| `fg_operacion_comercial_id_seq` | [2062](../../../database/MIGRACION_SCRIPT.sql#L2062) |
| `fg_operacion_detalle_id_seq` | [2128](../../../database/MIGRACION_SCRIPT.sql#L2128) |
| `fg_orden_pago_id_seq` | [2195](../../../database/MIGRACION_SCRIPT.sql#L2195) |
| `fg_pago_id_seq` | [2239](../../../database/MIGRACION_SCRIPT.sql#L2239) |
| `fg_producto_facturacion_id_seq` | [2403](../../../database/MIGRACION_SCRIPT.sql#L2403) |
| `fg_producto_inventariable_id_seq` | [2461](../../../database/MIGRACION_SCRIPT.sql#L2461) |
| `fg_producto_inventariable_sede_id_seq` | [2495](../../../database/MIGRACION_SCRIPT.sql#L2495) |
| `fg_producto_sede_id_seq` | [2527](../../../database/MIGRACION_SCRIPT.sql#L2527) |
| `fg_serie_comprobante_id_seq` | [2591](../../../database/MIGRACION_SCRIPT.sql#L2591) |
| `fg_servicio_id_seq` | [2630](../../../database/MIGRACION_SCRIPT.sql#L2630) |
| `fg_solicitud_operacion_evento_id_seq` | [2715](../../../database/MIGRACION_SCRIPT.sql#L2715) |
| `fg_solicitud_operacion_id_seq` | [2729](../../../database/MIGRACION_SCRIPT.sql#L2729) |
| `fg_taller_autorizado_id_seq` | [2762](../../../database/MIGRACION_SCRIPT.sql#L2762) |
| `fg_tarifa_id_seq` | [2804](../../../database/MIGRACION_SCRIPT.sql#L2804) |
| `fg_usuario_sesion_id_seq` | [2896](../../../database/MIGRACION_SCRIPT.sql#L2896) |
| `fg_vehiculo_id_seq` | [2965](../../../database/MIGRACION_SCRIPT.sql#L2965) |
| `fg_venta_detalle_id_seq` | [3016](../../../database/MIGRACION_SCRIPT.sql#L3016) |
| `fg_venta_id_seq` | [3036](../../../database/MIGRACION_SCRIPT.sql#L3036) |

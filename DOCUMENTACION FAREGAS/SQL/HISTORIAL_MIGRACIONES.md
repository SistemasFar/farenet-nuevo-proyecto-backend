# Historial de migraciones

Los archivos originales se conservan completos. Las migraciones 000 a 013 están dentro de `database/MIGRACION_SCRIPT.sql`; las demás, en `modules/faregas/database/migrations/`.

"Instalada en AWS" se basa en los reportes de instalación, no en una lectura del servidor. Para comprobarlo ejecute `FAREGAS_DATABASE_VERIFY.sql` en AWS, que es de solo lectura.

## Esquema inicial: `database/MIGRACION_SCRIPT.sql`

| N.º | Archivo original | Qué hizo |
|---|---|---|
| 000 | `000_faregas_schema_completo` | Tablas, relaciones, índices, secuencias y funciones base |
| 001 | `001_faregas_datos_iniciales` | Perfiles, permisos, tipos de certificado y descuento de cortesía |
| 002 | `002_ampliacion_auditoria_integral` | Más detalle en la auditoría |
| 003 | `003_migracion_fg_usuario_perfil_independiente` | Datos personales de las cuentas en `fg_usuario_perfil`, para no escribir en `persona` de FARENET |
| 004 | `004_implementacion_detracciones_spot` | Detracciones en comprobantes, notas y catálogos |
| 005 | `005_optimizacion_eliminacion_usuarios_perfiles` | Reglas al eliminar usuarios y perfiles. Su resultado ya está en la 000 |
| 006 | `006_codigos_chip_autogenerables` | Códigos de chip generados por producto |
| 007 | `007_permisos_dashboard_perfiles_operativos` | Permisos del Dashboard para CONTADOR y OPERADOR |
| 008 | `008_habilitar_naturaleza_fiscal_spot` | Clasificación de productos como bien o servicio |
| 009 | `009_actualizacion_masiva_spot_productos` | Clasificación masiva por ID. Solo referencia: depende de los productos de cada base |
| 010 | `010_crear_fg_usuario_mfa` | Segundo factor de autenticación |
| 011 | `011_crear_fg_facturacion_contingencia` | Regularización de comprobantes en contingencia |
| 012 | `012_credenciales_y_custodia` | Custodia cifrada de credenciales |
| 013 | `013_rol_minimos_privilegios_faregas` | Cuenta `faregas_app_user` con escritura solo en tablas `fg_*` |

Al final, ese archivo guarda comentadas otras propuestas: notificación de cortesías, plantilla de roles, fecha y hora de emisión, carga histórica de vehículos y un instalador anterior. No se ejecutan.

## Migraciones posteriores

| Orden | Archivo | Qué hizo | En AWS |
|---|---|---|---|
| 1 | `013_fg_cuenta_bancaria_minima_fase1` | Cuentas bancarias propias, sin tocar FARENET | Instalada |
| 2 | `013_fg_cuenta_bancaria_minima_fase2_online` | Valida e indexa sin bloquear. Se ejecuta fuera de una transacción | Instalada |
| 3 | `015_fg_confirmacion_y_devolucion_caja` | Separa pago preparado, confirmado y devuelto | Instalada |
| 4 | `016_fg_kardex_correlativos` | Correlativos por sede y tipo, Kardex, reservas y alertas | Instalada |
| 5 | `017_fg_reemplazos_archivo_chips` | Certificados reemplazados, archivo de rangos y chips con código largo | Instalada |
| 6 | `018_fg_chip_inventario_pendiente` | Chips recibidos o transferidos que falta identificar | Instalada |
| 7 | `019_fg_certificacion_esquela` | Certificación por esquela | Instalada |
| 8 | `020_fg_almacen_central` | Almacén central de chips y de correlativos | Instalada |
| 9 | `021_fg_stock_solo_central` | El almacén central pasa a ser el único origen de stock. Devoluciones y reversiones autorizadas | Pendiente |
| 10 | `022_fg_rectificacion_correlativos` | Rectificación de rangos de correlativos: operación, documentos, historial y movimiento `RECTIFICACION` | Pendiente |
| 11 | `023_fg_hojas_y_ciclos` | Hojas para venta, ciclos de numeración por código DG y dos permisos | Pendiente |

Las 016, 017, 019, 020, 021, 022 y 023 tienen tres archivos de apoyo: `_previa` y `_verificacion`, de solo lectura, y `_reversion`, que se niega a actuar si el módulo ya se usó. `020_fg_almacen_central_primera_asignacion.sql` da los permisos del almacén central a los perfiles que ya manejaban inventario o correlativos. Se aplica una sola vez.

La 021 no cambia ningún saldo ni registro. Trae además dos archivos:

- `021_fg_stock_solo_central_diagnostico.sql`, de solo lectura, que se puede ejecutar antes y después de instalarla. Lista el stock de sede que no salió del central y todo desacuerdo entre saldos y Kardex.
- `021_fg_stock_solo_central_reversion_recepcion.sql`, que revierte una sola recepción antigua sin origen, con la solicitud, el motivo y el nombre de quien autoriza. No se ejecuta como parte de la instalación.

La `_reversion` de la 021 vuelve a la estructura de la 020 y se niega si ya hay devoluciones o reversiones registradas.

La 022 requiere la 021 y tampoco cambia ningún saldo ni registro. `022_fg_rectificacion_correlativos_primera_asignacion.sql` entrega su permiso a un solo perfil, el que se indique. **No repita la 021 después de la 022**: restauraría la lista anterior de tipos de movimiento. Su `_reversion` vuelve a la estructura de la 021 y se niega si ya hay una rectificación registrada.

La 023 requiere la 022. No reinicia ningún correlativo ni registra hojas: los rangos existentes quedan en el ciclo 1. `023_fg_hojas_y_ciclos_primera_asignacion.sql` entrega sus dos permisos a un solo perfil. **No repita la 021 ni la 022 después de la 023**: repondrían funciones anteriores a los ciclos. Su `_reversion` se niega si ya hay hojas registradas o un reinicio.

### Archivos que no forman parte de la secuencia

| Archivo | Motivo |
|---|---|
| `013_fg_cuenta_bancaria.sql` y `014_fg_independencia_pagos.sql` | Variante completa que la auditoría desaconsejó para la base compartida. **No instalar** |
| `013_alta_y_rotacion_cuenta_bancaria_plantilla.sql` | Plantilla para registrar o cambiar una cuenta bancaria |

## Relación con el SQL maestro

`FAREGAS_DATABASE_MASTER.sql` contiene el resultado de esta secuencia, no la suma de los archivos. Se genera instalándolos en un PostgreSQL temporal y extrayendo la estructura final. Ese mismo proceso compara ambas bases y falla si difieren en una columna, restricción, índice, función, trigger o privilegio.

No existe una tabla que registre la versión instalada. El maestro no la agrega, porque la haría distinta de AWS. `FAREGAS_DATABASE_VERIFY.sql` cumple esa función: dice si la base coincide con la versión actual y qué le falta.

## Agregar una migración

1. Cree `NNN_fg_descripcion.sql` en una sola transacción, con `lock_timeout`, que se pueda repetir y que solo toque objetos `fg_*`.
2. Agregue sus archivos `_previa`, `_verificacion` y `_reversion`.
3. Súmela a `modules/faregas/tests/laboratorio/servidor-pg17.cjs` y describa sus tablas en `fuentes/tablas.json`.
4. Regenere los archivos SQL como indica [README_SQL.md](README_SQL.md) y anote la migración aquí.
5. En AWS: respaldo, `_previa`, migración, `_verificacion` y después el código.

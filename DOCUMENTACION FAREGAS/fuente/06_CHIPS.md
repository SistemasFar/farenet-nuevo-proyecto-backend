# Inventario y venta de chips

## Dos almacenes distintos

| | Almacén central | Inventario de sede |
|---|---|---|
| Qué guarda | Cantidades, sin códigos | Cantidades por identificar y chips con código |
| Se puede vender o usar | No | Sí, solo los chips con código |
| Tablas | `fg_chip_almacen_central` | `fg_chip`, `fg_chip_movimiento`, `fg_chip_inventario_pendiente` |
| Permisos | `FAREGAS_CHIPS_CENTRAL_VER`, `_RECIBIR`, `_DISTRIBUIR` | `MENU_CHIPS_INVENTARIO` |

El almacén central no es una sede: no emite, no vende y no factura.

## De dónde sale el stock

**El almacén central es el único origen de chips.** Una sede solo aumenta su stock de dos formas: con lo que sale del central o con lo que otra sede le transfiere. No existe otra entrada, ni desde la pantalla, ni por la API, ni con SQL directo.

| Regla | Dónde se cumple |
|---|---|
| Una sede recibe como máximo el saldo del central en ese momento | Pantalla, servicio y base |
| Recibir 30 chips descuenta 30 del central y suma 30 pendientes a la sede, en una sola transacción | `moverAlmacenCentral` |
| Con el central en cero, el botón de recepción queda deshabilitado y la API responde `CENTRAL_SALDO_INSUFICIENTE` | Pantalla y servicio |
| Una recepción en `fg_chip_inventario_pendiente` exige su salida del central con la misma solicitud, sede, producto y cantidad | Trigger `fg_chip_pendiente_guardia` |
| Los movimientos no se editan ni se borran | Trigger `fg_chip_pendiente_inmutable` |
| Repetir una solicitud no registra otro movimiento | Clave única `solicitud` |

La distribución desde el central y la recepción en la sede son **la misma operación**, vista desde dos pantallas. Basta con registrarla en una. Lo que el central ya distribuyó aparece sumado en la sede y no se registra de nuevo; la pantalla lo recuerda y muestra el último ingreso.

La pantalla tiene tres pestañas:

| Pestaña | Contenido |
|---|---|
| Inventario por sede | Un solo selector de sede para el stock, los registros, los chips con código y el Kardex |
| Ventas | Venta sin certificado e historial |
| Almacén central | Saldo, recepción, distribución y su Kardex |

## Recorrido de un chip

![Un chip se recibe, se distribuye, queda pendiente en la sede y se consolida antes de venderse](imagenes/recorrido_chip.png)

- **Recepción general**: ingresa una cantidad comprada al almacén central. Es la única entrada de chips nuevos.
- **Distribución o recepción de sede**: descuenta del central y deja la misma cantidad pendiente en la sede.
- **Consolidación**: registra los códigos, a mano, con lector o por Excel. No se pueden consolidar más de los pendientes, y el stock físico no cambia: los pendientes pasan a disponibles. Desde ese momento el chip se puede vender.
- **Transferencia**: mueve chips pendientes o identificados entre sedes. Descuenta la de origen, que no puede enviar más de lo que tiene.

Solo COLINA, SURCO y SURQUILLO manejan inventario y venta. La lista está en el código (`SEDES_OPERATIVAS_CHIPS`), así que agregar otra sede exige un cambio de programa.

Un código de chip no se repite en ninguna sede y admite hasta 40 caracteres. Cada consolidación admite hasta 1000. Un tipo de producto puede generar códigos automáticos si se habilita en su configuración.

## Kardex

El Kardex suma tres fuentes: movimientos del almacén central, movimientos por cantidad y movimientos de cada chip. Se filtra por fecha y por tipo de movimiento, sin alterar el saldo de cada fila. Nada de esto se edita ni se borra. Las recepciones del almacén central no piden documento: cada movimiento muestra su número interno (`Mov. 12`). 

### Corregir un error

| Error | Corrección |
|---|---|
| Recepción general equivocada | **Anular** en el Kardex del central, si esos chips no se distribuyeron |
| Distribución o recepción de sede equivocada | **Anular** en el Kardex del central, con el permiso de distribuir. Los chips vuelven al central si la sede todavía los tiene pendientes |
| Recepción de sede anterior a la migración 021, sin salida del central | Reversión controlada por el DBA. Ver abajo |

Toda corrección pide un motivo y agrega un movimiento contrario. El original se conserva.

### Recepciones antiguas sin origen

Hasta la versión anterior, la sede podía escribir cualquier cantidad. Así entraron 999 chips en SURCO. La migración 021 no cambia esos saldos. Se resuelven en dos pasos:

1. `021_fg_stock_solo_central_diagnostico.sql`, de solo lectura, lista cada recepción sin salida del central, con su solicitud, usuario, fecha y si todavía se puede revertir completa.
2. `021_fg_stock_solo_central_reversion_recepcion.sql` revierte **una** recepción. Exige escribir la solicitud, el motivo y quién autoriza. Agrega un movimiento `REVERSION` y su registro de auditoría; no borra nada. Se niega si la recepción vino del central, si ya se revirtió o si la sede ya consolidó esos chips.

El ejecutor `sql021.cjs` del paquete hace los dos pasos desde PowerShell.

La base calcula el saldo al insertar cada movimiento, con la fila bloqueada. Dos personas distribuyendo a la vez no pueden dejar el saldo en negativo.

## Venta

**Chips > Ventas** registra la venta sin certificado:

1. Se eligen los chips y el cliente.
2. En una sola transacción se crean la operación (`fg_operacion_comercial`), su detalle, la orden y los pagos, y los chips pasan a vendidos.
3. Después se emite el comprobante.

Si el comprobante falla, la venta queda registrada y se reintenta desde el historial. **No la registre de nuevo.**

El precio sale del producto fiscal de la sede. Al anular una venta, los chips vuelven según el estado del comprobante.

## Dónde está el código

`faregas-chips.service.js` (`moverAlmacenCentral` y `moverInventarioFisico`), `faregas-inventario-cantidad.service.js` y `faregas-venta-directa-*.service.js`. En el frontend, `views/Chips`.

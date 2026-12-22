# Inventario y venta de chips

## Dos almacenes distintos

| | Almacén central | Inventario de sede |
|---|---|---|
| Qué guarda | Cantidades, sin códigos | Cantidades por identificar y chips con código |
| Se puede vender o usar | No | Sí, solo los chips con código |
| Tablas | `fg_chip_almacen_central` | `fg_chip`, `fg_chip_movimiento`, `fg_chip_inventario_pendiente` |
| Permisos | `FAREGAS_CHIPS_CENTRAL_VER`, `_RECIBIR`, `_DISTRIBUIR` | `MENU_CHIPS_INVENTARIO` |

El almacén central no es una sede: no emite, no vende y no factura.

La pantalla tiene tres pestañas:

| Pestaña | Contenido |
|---|---|
| Inventario por sede | Un solo selector de sede para el stock, los registros, los chips con código y el Kardex |
| Ventas | Venta sin certificado e historial |
| Almacén central | Saldo, recepción, distribución y su Kardex |

## Recorrido de un chip

```
Recepción central ─> Distribución ─> Pendiente de consolidar en la sede ─> Consolidación ─> DISPONIBLE
                                                                                            │
                                              Transferencia a otra sede <───────────────────┤
                                                                                            ├─> RESERVADO ─> VENDIDO
                                                                                            └─> BAJA
```

- **Recepción**: ingresa una cantidad, en el almacén central o directamente en la sede.
- **Distribución**: descuenta del central y deja la misma cantidad pendiente en la sede.
- **Consolidación**: registra los códigos, a mano, con lector o por Excel. No se pueden consolidar más de los pendientes. Desde ese momento el chip se puede vender.
- **Transferencia**: mueve una cantidad pendiente entre sedes. La sede que recibe debe consolidar.

Solo COLINA, SURCO y SURQUILLO manejan inventario y venta. La lista está en el código (`SEDES_OPERATIVAS_CHIPS`), así que agregar otra sede exige un cambio de programa.

Un código de chip no se repite en ninguna sede y admite hasta 40 caracteres. Cada consolidación admite hasta 1000. Un tipo de producto puede generar códigos automáticos si se habilita en su configuración.

## Kardex

El Kardex suma tres fuentes: movimientos del almacén central, movimientos por cantidad y movimientos de cada chip. Se filtra por fecha y por tipo de movimiento, sin alterar el saldo de cada fila. Nada de esto se edita ni se borra. Las recepciones del almacén central no piden documento: cada movimiento muestra su número interno (`Mov. 12`). Una recepción central equivocada se anula con motivo, si todavía no se distribuyó.

La base calcula el saldo al insertar cada movimiento, con la fila bloqueada. Dos personas distribuyendo a la vez no pueden dejar el saldo en negativo.

## Venta

**Chips > Ventas** registra la venta sin certificado:

1. Se eligen los chips y el cliente.
2. En una sola transacción se crean la operación (`fg_operacion_comercial`), su detalle, la orden y los pagos, y los chips pasan a vendidos.
3. Después se emite el comprobante.

Si el comprobante falla, la venta queda registrada y se reintenta desde el historial. **No la registre de nuevo.**

El precio sale del producto fiscal de la sede. Al anular una venta, los chips vuelven según el estado del comprobante.

## Dónde está el código

`faregas-chips.service.js`, `faregas-inventario-cantidad.service.js` y `faregas-venta-directa-*.service.js`. En el frontend, `views/Chips`.

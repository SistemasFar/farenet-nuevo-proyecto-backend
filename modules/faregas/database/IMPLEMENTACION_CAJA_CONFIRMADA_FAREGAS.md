# Caja confirmada y ventas netas de FAREGAS

## Modelo y transiciones

| Acción | Estado o registro afectado | Efecto económico |
|---|---|---|
| Agregar un medio de pago y dejar actuar el autosave | `fg_pago_preparacion`. El certificado permanece `BORRADOR`. | No se registra ingreso ni se cambia el importe pagado de la orden. |
| Confirmar dinero recibido | Nuevas filas `fg_pago` en `CAN` y su evidencia en `fg_pago_confirmacion`, en una transacción. La orden queda `PENDIENTE` si resta saldo o `PAGADO` cuando se completa. | Aumentan los cobros brutos. El Dashboard identifica el certificado si sigue pendiente de emisión. |
| Registrar crédito puro | La orden conserva el flujo de cuotas y su saldo pendiente. | La factura aceptada puede aumentar ventas fiscales aunque caja siga en cero. |
| Confirmar un reintegro | Cabecera en `fg_pago_devolucion` y reparto por `pago_id` en `fg_pago_devolucion_detalle`. | Aumentan las devoluciones y disminuyen los cobros netos en la fecha del reintegro. |
| Aceptar una nota de crédito | Se consume el estado fiscal de `fg_credito` y su fecha de aceptación. | Reduce las ventas desde su aceptación, hasta el importe de la factura. Se recalcula la obligación de la orden a partir del importe fiscal todavía exigible, la caja confirmada y los reintegros. |
| Aceptar una baja fiscal | Se conserva el flujo existente en `fg_documento_anulacion`. | La baja del comprobante reduce su valor fiscal remanente. Las notas de débito válidas aumentan el importe fiscal y su baja revierte ese aumento. La baja de una NC revierte su ajuste fiscal si el comprobante base sigue vigente. La caja conserva sus registros. |

`CAN` es un estado operativo existente. El ingreso reconocido exige evidencia en `fg_pago_confirmacion`. Una devolución exige autorización por perfil y sede, referencia única, motivo, fecha efectiva e importe por cada pago original. La misma solicitud con los mismos datos devuelve el registro existente. La orden se bloquea mientras se verifica el saldo restante y se escribe el reintegro. Cuando se indica una NC, se comprueban aceptación fiscal, vínculo con la orden y límite acumulado. Para un reintegro derivado de una NC, se debe indicar su ID al registrarlo.

El período usa límites de día en Lima. Efectivo y tarjeta usan el instante de la confirmación. Una transferencia usa el día de depósito validado en el flujo bancario, con inicio de día cuando la fuente sólo provee fecha. El registro conserva también la hora en que la confirmación quedó asentada. Las ventas fiscales usan la fecha de aceptación, interpretada en Lima para las columnas históricas `timestamp without time zone`. Antes de una instalación futura, verificar la convención de almacenamiento con una aceptación conocida y la zona efectiva de la sesión del backend.

## Matriz de importes esperados

Cada fila corresponde al efecto de un evento en su propio día. El saldo es la obligación estimada al cierre del día para los datos del ejemplo.

| Escenario | Cobros brutos | Devoluciones | Cobros netos | Ventas netas | Saldo a favor |
|---|---:|---:|---:|---:|---:|
| Autosave de un borrador con S/ 100 preparados | 0 | 0 | 0 | 0 | 0 |
| Día 1. Confirmación de S/ 60 en efectivo y S/ 40 en tarjeta, factura pendiente | 100 | 0 | 100 | 0 | 0 |
| Día 2. Aceptación de factura de S/ 100 | 0 | 0 | 0 | 100 | 0 |
| Día 3. NC pendiente o rechazada por S/ 40 | 0 | 0 | 0 | 0 | 0 |
| Día 4. NC de S/ 40 aceptada, aún sin reintegro | 0 | 0 | 0 | −40 | 40 |
| Día 5. Reintegro de S/ 20, S/ 12 en el primer pago y S/ 8 en el segundo | 0 | 20 | −20 | 0 | 20 |
| Día 5. Reintento exacto del reintegro anterior | 0 adicionales | 0 adicionales | 0 adicionales | 0 | 20 |
| Día 6. Reintegro de los S/ 20 restantes de la NC | 0 | 20 | −20 | 0 | 0 |
| Día 7. Baja aceptada del comprobante original, después de devolver íntegramente la NC parcial | 0 | 0 | 0 | −60 | 60 |
| Día 8. Reintegro de los S/ 60 restantes por la baja | 0 | 60 | −60 | 0 | 0 |
| Escenario independiente. NC total de S/ 100 y devolución total el mismo día | 0 | 100 | −100 | −100 | 0 |
| Escenario independiente. FACTURA a crédito aceptada por S/ 100, sin adelanto | 0 | 0 | 0 | 100 | 0 |

## Instalación y reversión para revisión

1. Comparar el esquema efectivo mediante catálogo de solo lectura. Verificar las fases 013 ya instaladas, claves de orden, permisos de lectura y existencia de los objetos que usa 015. Validar la convención de fechas y examinar la proporción de cobros históricos que quedaría fuera de los totales.
2. Ensayar en una copia aislada de la misma versión PostgreSQL que el destino, con datos sintéticos y sin NubeFact. Ejecutar `015_fg_confirmacion_y_devolucion_caja.sql` como propietario autorizado de los objetos FAREGAS. La transacción aborta si no adquiere el bloqueo en cinco segundos.
3. Coordinar un intervalo sin operadores de FAREGAS. Tras aprobación independiente, aplicar primero 015, luego backend y frontend de la misma revisión. El frontend anterior guarda preparaciones, pero no ofrece la confirmación exigida por el backend nuevo. El frontend nuevo requiere la ruta nueva.
4. Verificar con un usuario autorizado y otro sin permiso. Revisar autorización por sede, tarjeta, transferencia, cortesía, crédito puro, duplicado, inventario, borradores, panel y Excel. Usar pruebas aisladas para escenarios de NC aceptada y baja.
5. Otorgar `FAREGAS_CONFIRMAR_DEVOLUCION` sólo al perfil que apruebe Tesorería. La migración crea el permiso sin asignarlo. El rol de aplicación requiere lectura e inserción sobre los registros de caja, y actualización únicamente sobre la preparación. Revisar que no sea propietario de los objetos nuevos.
6. Para reversión, respaldar y conservar la evidencia de caja. Con la operación en pausa, revertir frontend y backend en conjunto tras revisar que las operaciones creadas por la nueva versión quedaron conciliadas. No reabrir autosave con recepción implícita sin decisión operativa. Mantener las estructuras 015 si ya tienen movimientos y conservar todas las referencias.

## Alcance de la conciliación histórica

Los pagos anteriores quedan intactos. Una fila en estado `CAN` puede provenir del autosave anterior. Por eso queda fuera de los cobros hasta contar con evidencia externa: cierre de caja, voucher o abono de banco. La estructura admite registrar esa evidencia como `CONCILIACION`, con responsable y fecha efectiva, mediante un procedimiento separado. Esta entrega no realiza ese respaldo de saldos ni carga histórica. Los informes conservan la consulta comercial de órdenes y comprobantes por separado de las métricas de caja.

El Dashboard muestra importe y cantidad de CAN anteriores al corte de 015 sin evidencia. El Excel permite identificar los pagos en la hoja **CAN pendientes**. La consulta usa fecha de registro del pago o, si falta, la de su orden. La sede debe resolverse por certificado, operación o venta. Es una vista de solo lectura y ningún registro histórico se reclasifica automáticamente. Los pagos sin orden o sede identificable quedan para conciliación administrativa específica.

El saldo a favor es el mayor valor entre cero y el dinero recibido con evidencia menos los reintegros confirmados y el importe fiscal todavía exigible en la orden. Por ejemplo, al cobrar S/ 100, devolver S/ 40 por una NC parcial y luego aceptar la baja, el importe fiscal pendiente llega a cero y el cliente conserva S/ 60 por recuperar. Fiscalmente se computan S/ 40 por la NC y sólo S/ 60 por la baja. Con una NC total aceptada, una baja posterior tiene ajuste fiscal cero y conserva el saldo a favor que siga pendiente. No se implementa la aplicación del saldo a una venta posterior.

## Verificación local de 013 y 015

La prueba integrada usa el DDL real de FAREGAS de la sección 000 de `database/MIGRACION_SCRIPT.sql`, la sección de rol aplicativo y los scripts bancarios 013 de ambas fases, seguidos de 015. Crea catálogos compatibles y datos sintéticos. Levanta y detiene un clúster PostgreSQL 17.12 en loopback. No restaura respaldos productivos.

- Resultado: 94 pruebas de backend y 142 de frontend aprobadas. `npm run build` y `git diff --check` terminaron correctamente.
- Controles comprobados: restricciones validadas de 013, trigger de cuenta activa, rechazo de transferencia incompleta, transferencia con cuenta propia, conservación de la fila CAN histórica, preparación sin cobro, confirmación explícita y reintento, permisos por perfil y sede, concurrencia de reintegros, NC total y parcial, baja, Dashboard y reporte financiero. La prueba impide con triggers DML o TRUNCATE sobre cada tabla sintética ajena a `fg_*`, incluso para el dueño, y verifica el rechazo mediante un intento controlado. El rol aplicativo usa lectura de catálogos compartidos.
- SPOT: la expectativa anterior pedía cobrar S/ 1 109 al contado sobre una factura de S/ 1 260. El procedimiento vigente registra S/ 1 260 en caja y separa S/ 151 que deposita la empresa. En crédito usa el neto para las cuotas. Se corrigieron las expectativas de las pruebas de interfaz y backend sin cambiar las reglas de negocio.
- Reproducción en PowerShell desde el backend: definir `FAREGAS_CAJA_PG17_BIN` con el directorio `bin` de PostgreSQL 17 para Windows y ejecutar `node --test modules/faregas/tests/faregas-caja-confirmada.test.js`. La prueba usa por defecto el puerto 65483, que debe estar libre. Puede indicarse otro mediante `FAREGAS_CAJA_QA_PORT`.

## Condiciones para preparar el despliegue

La validación local permite preparar el plan de instalación. Antes de autorizar instalación, cotejar por solo lectura los objetos, restricciones, permisos y fechas del destino con el esquema probado, revisar con Tesorería los históricos que requieren conciliación y recorrer el flujo con sesión y navegador. La concesión general de privilegios sobre `fg_*` pertenece al esquema base y se ejecutó antes de 013 bancaria y 015. Preservar las concesiones restringidas de ambas migraciones en el plan de instalación. El cliente `pg` actual advierte sobre consultas encoladas en una misma conexión durante la prueba. Revisar ese comportamiento antes de migrar a `pg` 9.

En inventario, si se pierde la respuesta de una compra registrada, consultar la operación existente antes de enviarla de nuevo. La garantía de reintento por identificador corresponde a confirmaciones de borrador y devoluciones. Esta validación no autoriza despliegue ni reconciliación automática.

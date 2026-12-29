# Facturación y caja

## Empresas y contactos

Una sede pertenece a una empresa. La empresa define el RUC emisor y la razón social; la sede, la dirección, el teléfono y el correo.

El teléfono y el correo se editan en **Configuración > Empresas** (`PUT /api/faregas/config/sedes/:key/contacto`). Cada comprobante guarda una copia de los datos de la sede al prepararse, en las columnas `sede_*_snapshot` de `fg_facturacion`. Por eso cambiar un contacto no altera comprobantes ya emitidos.

## Comprobantes

Con **Facturar al dueño principal** marcado, el comprobante usa el nombre del dueño. El DNI o RUC, la dirección y el teléfono se escriben siempre en «Datos para facturación» y no se copian al dueño. Si la búsqueda por documento devuelve otro nombre, la pantalla avisa y conserva el del dueño. Sin marcar, el cliente es un tercero: sus datos no se copian al dueño ni al revés.

Los datos de facturación se guardan al pasar de Pago a Facturación y Emisión. Si se recarga la página antes, hay que escribirlos otra vez.

`fg_facturacion` guarda boletas y facturas. El recorrido es:

1. **Preparación.** Se guardan los datos del cliente y los importes. Estado `BORRADOR`.
2. **Número.** Se reserva el siguiente de la serie de esa sede, empresa, tipo y ambiente (`fg_serie_comprobante`).
3. **Envío.** El backend llama a NubeFact y registra el intento en `fg_facturacion_intento`.
4. **Resultado.** `ACEPTADO`, `RECHAZADO`, `PENDIENTE_SUNAT` o `ERROR`.

El número se reserva **antes** de llamar a NubeFact y nunca se reutiliza. Si se corta la conexión, no vuelva a emitir: use **Consultar**, que pregunta a NubeFact qué pasó con ese número.

El programa que habla con NubeFact es `integrations/nubefact-faregas.client.js`, y el que arma el documento, `nubefact-faregas.adapter.js`. Las credenciales se leen del `.env` por empresa y ambiente. No están en la base ni en el código.

### Modo DEMO

| Modo | Para qué |
|---|---|
| Estricto: `FAREGAS_NUBEFACT_DEMO_ONLY` | Base aparte, llamada `faregas_demo` o `faregas_demo_*` |
| Compartido: `FAREGAS_NUBEFACT_DEMO_COMPARTIDO` | Base `inspeccion` con NubeFact DEMO. Exige series propias y sedes autorizadas |

En ambos el backend no arranca si están activos el envío a SUNAT, el envío al cliente o la confirmación de producción. El modo compartido solo permite las operaciones de una lista cerrada, en `middlewares/faregas-demo-compartido.middleware.js`. Si se agrega una función nueva que escribe, hay que sumarla ahí o responderá que no está habilitada.

En DEMO un comprobante vale cuando NubeFact lo genera con su identidad y archivos. En producción se exige la aceptación de SUNAT.

### Detracciones

`faregas-detracciones.service.js` las evalúa en facturas de servicios que superan S/ 700 (código 037, 12 %, para certificaciones). La clasificación se toma del producto fiscal, no del nombre ni del importe. Boletas y chips no la llevan. El monto se redondea a soles enteros. **Al contado el cliente paga el total** y la empresa deposita la detracción; a crédito, las cuotas suman el neto. Es poco frecuente, porque los productos valen menos de S/ 700. La constancia del depósito se registra en Facturación.

### Contingencia

Si NubeFact falla después de cobrar, se puede autorizar la emisión del certificado y regularizar el comprobante luego (`fg_facturacion_contingencia`). Está limitado a ambientes que no son producción.

## Caja y pagos

La migración 015 separó tres momentos que antes se confundían:

| Momento | Tabla | ¿Cuenta como ingreso? |
|---|---|---|
| Preparado: el cajero escribió el pago | `fg_pago_preparacion` | No |
| Confirmado: el dinero se recibió | `fg_pago` y `fg_pago_confirmacion` | Sí |
| Devuelto | `fg_pago_devolucion` y su detalle | Resta, en la fecha de la devolución |

- Medios: efectivo, tarjeta o billetera y depósito bancario. Un depósito exige la cuenta propia activa (`fg_cuenta_bancaria`).
- A crédito no se registran pagos: se crean cuotas en `fg_facturacion_cuota`.
- Repetir la misma confirmación no duplica el cobro.
- Los pagos anteriores a la 015 sin evidencia aparecen como **CAN pendientes** y no se suman. La fecha de corte está en `fg_pago_caja_corte`.

El detalle y los casos calculados están en `modules/faregas/database/IMPLEMENTACION_CAJA_CONFIRMADA_FAREGAS.md`.

## Anulaciones, notas de crédito y devoluciones

Son tres cosas distintas. Una no produce las otras.

| Operación | Qué cambia | Quién puede |
|---|---|---|
| **Anulación del comprobante** | Baja en SUNAT. `fg_documento_anulacion` | `FAREGAS_ANULAR_COMPROBANTE` |
| **Nota de crédito** | Reduce el valor del comprobante. `fg_credito` | `FAREGAS_NOTA_CREDITO` y su aprobación |
| **Anulación del certificado** | Deja sin validez el certificado | `FAREGAS_CERTIFICADO_ANULAR_EJECUTAR` |
| **Devolución** | Sale dinero de caja | `FAREGAS_CONFIRMAR_DEVOLUCION`, que nadie recibe por defecto |

- Se piden en **Solicitudes administrativas**. Pasan por pendiente, aprobada, en ejecución y completada. Quien solicita no aprueba, salvo con el permiso de autoaprobación, y en ese caso debe ejecutarla otra persona.
- **Plazo.** Una boleta o factura se anula solo el mismo día de su emisión, en hora de Lima. Desde el día siguiente corresponde nota de crédito. Es la regla que en la operación se llama "de 24 horas", pero el sistema cuenta el día fiscal y no las horas. Las notas sí usan 24 horas exactas.
- Un certificado de S/ 0.00 no admite anulación.
- Una baja y una nota de crédito no pueden estar en curso a la vez sobre el mismo comprobante.
- Las notas aprobadas entran en la cola `fg_nota_credito_trabajo`, que las emite una sola vez aunque el servidor se reinicie.
- El historial de solicitudes es inmutable.
- [Rectificar correlativos](07_CORRELATIVOS.md#rectificar-correlativos) usa estas mismas solicitudes. No tiene una facturación propia.
- Si una baja falló, el reintento consulta primero la que ya existe. Solo si el proveedor dice que no la tiene se envía otra vez **la misma**, nunca una segunda.

## Precios del catálogo

En **Configuración > Catálogo > Productos fiscales** se escribe solo el **precio de venta unitario**. Lo demás se calcula: 40.00 gravado da 33.90 sin IGV, 6.10 de IGV y 40.00 referencial.

- La tasa sale de la afectación del producto: 18 % con código 10 y 4 % con 17. Lo exonerado, inafecto, gratuito o de exportación no lleva IGV.
- El servidor hace el cálculo y rechaza importes que no cuadran.
- Un producto anterior conserva sus importes mientras no se cambien su precio ni su afectación. Las tarifas por sede y los documentos emitidos no cambian.
- Lo que se cobra es el precio de venta (`precio_referencia`). `precio_unitario` va sin IGV y no se usa como tarifa.

## Consulta de DNI y RUC

La lupa busca primero en FAREGAS y FARENET. Si no está, el servidor consulta a la API de FARENET (la de Web Tablet) o a Decolecta, según `API_DNI_PROVEEDOR`: el DNI trae nombres y apellidos, y el RUC, razón social y dirección fiscal.

- Está en certificados, datos para facturación, duplicado, venta de chips, usuarios, empresas y campañas con RUC aliado. El dueño principal sigue llevando solo el nombre.
- El token es `API_DNI_FARENET_TOKEN` o `API_DNI_TOKEN`, según el proveedor, en la configuración del servidor. Nunca llega al navegador ni a Git.
- Espera hasta 6 segundos y admite 30 consultas por minuto y usuario. Si falla, los datos se escriben a mano.
- Pregunta antes de reemplazar un nombre o una dirección ya escritos.
- La placa se busca solo en FAREGAS y FARENET. No hay un proveedor externo configurado.

## Fechas de los reportes

Todos los reportes usan el día de Lima. En la hoja **Anulados**, la emisión del comprobante y la anulación van en columnas distintas. Una fecha sin hora viaja como texto y no se convierte de zona: ver `faregas-fecha-lima.sql.js`.

## Descuentos y cortesías

`fg_descuento` guarda reglas con vigencia, sede y alcance. Al aplicarlo se crea una reserva en `fg_descuentocomprobante`, que se confirma al emitir o se libera si se cancela. Una cortesía total permite continuar sin pagos y avisa a quienes tengan `FAREGAS_NOTIFICACION_CORTESIA_RECIBIR`.

## Dónde está el código

`faregas-facturacion`, `faregas-documentos-electronicos`, `faregas-pagos`, `faregas-caja`, `faregas-solicitudes-operacion`, `faregas-notas-credito-worker` y `faregas-descuentos`, todos en `modules/faregas/services/`.

# Correlativos, hojas y stickers

Cada certificado consume tres recursos, y los tres se controlan por separado dentro de su código DG:

| Recurso | Qué es |
|---|---|
| Correlativo | El número del certificado |
| Hoja | El papel. Una por certificado, salvo otra configuración |
| Sticker | La etiqueta, si el tipo la usa |

La pantalla está en **Configuración > Correlativos** y tiene cuatro submódulos:

| Submódulo | Contenido |
|---|---|
| Almacén central | Ingresos del proveedor, stock y rangos por tipo, consulta de lo distribuido a cada sede e historial. Solo con su permiso |
| Almacén / Recepción por sede | Lo disponible en el central, recepción de la sede y gestión de sus rangos. **Es el único lugar donde se entrega material a una sede** |
| Kardex por sede | Disponibilidad con semáforo, historial, exportación, ajustes y anulaciones |
| Rectificar correlativos | Corrige un rango registrado con números equivocados, incluso si ya se usó. Solo con su permiso |

## Nombres de los correlativos

En pantalla, avisos y Excel se muestran siempre así:

| Código | Nombre |
|---|---|
| DG-22 | **DG-22 GNV** |
| DG-39 | **DG-39 Conformidad** |
| DG-41 | **DG-41 GLP** |

Salen de un solo archivo por repositorio: `src/modules/faregas/utils/correlativo-dg.ts` y `services/faregas-correlativos-nombres.js`. Es solo el texto. No cambian los códigos, los rangos, el stock, el nombre impreso en el certificado ni el servicio de los comprobantes.

## Almacén central y sede

El almacén central recibe rangos, hojas y stickers y los reparte (`fg_almacen_central_movimiento` y `fg_almacen_central_saldo`). Lo que está ahí **no sirve para emitir** hasta distribuirlo. Se puede distribuir una parte del rango.

Al recibir en la sede, en una sola operación, sale del central y se crea la recepción (`fg_correlativo_certificado_sede`). El Almacén central ya no tiene el botón **Distribuir**, porque hacía lo mismo. Su ruta de la API se conserva.

### Registrar un ingreso o una recepción

1. Elija el tipo. En la sede, elija también un rango disponible, o escriba una parte.
2. Escriba el número inicial y el final. La cantidad, las hojas y los stickers se completan solos según la configuración del tipo.
3. Revise la tabla: lo disponible en el central, lo que recibe y lo que queda. Si un recurso no alcanza, su fila lo indica y no se puede confirmar.
4. Confirme una sola vez.

Las hojas y los stickers son una propuesta. En una sede, solo quien tenga el permiso de ajustar o el de distribuir puede registrar una cantidad distinta o material sin números, y debe escribir la observación. El backend rechaza a los demás con `DIFERENCIA_FISICA_NO_AUTORIZADA`. Si el tipo no tiene stickers configurados se propone uno por número, y si el central no los tiene se recibe sin ellos.

**El almacén central es el único origen.** Cada saldo es independiente por código DG y por recurso:

| Regla | Respuesta de la API |
|---|---|
| No se recibe más de lo que el central tiene de ese DG y ese recurso | `CENTRAL_SALDO_INSUFICIENTE`, con lo disponible |
| Los números deben estar, todos, en el central para ese mismo DG | `CENTRAL_RANGO_NO_DISPONIBLE` |
| El saldo de un DG no sirve para otro. Las hojas no cubren stickers | `CENTRAL_SALDO_INSUFICIENTE` |
| Un ajuste solo descuenta. No puede sumar | `AJUSTE_NO_SUMA_STOCK` |
| Los números, las hojas y los stickers de una recepción no se editan | `RECEPCION_NO_MODIFICABLE` |

Las mismas reglas están en la base: un trigger de `fg_correlativo_movimiento` rechaza una entrada de sede sin su salida del central, y otro de `fg_correlativo_certificado_sede` rechaza ampliar un rango. Por eso tampoco se puede con SQL directo.

Las sedes no se transfieren correlativos entre sí. Para mover material se anula la recepción, que vuelve al central, y se recibe en la otra sede.

## Modos de una sede

| Modo | Cómo emite |
|---|---|
| Histórico | Usa un rango mixto, compartido por todos los tipos |
| Por tipo | Cada código DG tiene su rango, sus hojas y sus stickers |

La sede pasa a "por tipo" sola, al registrar la primera recepción de un DG. Los tipos que aún no tienen rango propio siguen usando el mixto mientras le queden números.

## Reserva y consumo

1. Al cobrar se **reserva** un cupo (`fg_correlativo_reserva`), sin número.
2. Al emitir se **asigna** el siguiente número y se descuentan la hoja y los stickers.
3. Si la operación se cancela, la reserva se libera.

Disponible = saldo menos reservas. Por eso puede faltar cupo aunque el rango muestre números libres.

## Kardex

`fg_correlativo_movimiento` guarda cada entrada y salida con el saldo anterior y el posterior. **Nadie puede editar ni borrar esas filas**, tampoco desde la base. Un error se corrige con un movimiento de compensación.

La pantalla muestra una fila por operación, con sus correlativos, hojas y stickers juntos. Se agrupa solo lo que comparte la misma solicitud, recepción o emisión registrada. **Ver detalle** muestra cada movimiento, y el Excel los sigue exportando uno por uno. En el central, ingresos menos distribuidos es siempre igual al stock.

### Descargar el Kardex del almacén central

En **Almacén central**, **Descargar Kardex** genera un Excel con una hoja por tipo de certificado. Tiene las mismas columnas que el Kardex que se llevaba a mano: arriba, ingreso de proveedor, distribución a sedes y stock; debajo, los ingresos y los despachos con sus números. Incluye todos los movimientos, no solo los de la página visible. No importa datos del Excel antiguo.

## Botones

| Botón | Aspecto |
|---|---|
| Ver detalle, distribución o movimientos | Celeste, ojo |
| Editar, descargar | Celeste, con su icono |
| Anular | Rojo, círculo tachado. Pide el motivo y conserva el registro |

Los estilos están en `views/components/botones-accion.ts` y se usan también en Inventario.

## Alertas

| Color | Disponibles |
|---|---|
| Verde | 40 o más |
| Amarillo | De 20 a 39 |
| Rojo | De 0 a 19 |

El aviso llega a la campana de quienes tengan `FAREGAS_NOTIFICACION_CORRELATIVOS_RECIBIR` y la sede. Se envía una vez por cada cruce de nivel, y se rearma después de una reposición.

## Rectificar correlativos

Corrige un rango que se registró con números equivocados, por ejemplo DG-22 800001-800100 en lugar de 900001-900100. Sirve para cualquier cantidad, todo el rango o una parte, esté en el central, en una o varias sedes, sin usar, usado en parte o agotado. Usa la migración 022.

### Cómo se usa

1. Entre a **Configuración > Correlativos > Rectificar correlativos**. Elija el tipo y escriba el rango original y el corregido.
2. Pulse **Ver qué cambia**. Nada se guarda todavía. Muestra las sedes, los números disponibles y consumidos, los certificados y comprobantes afectados, los que ya estaban anulados, los que requieren anulación o nota de crédito, y el impacto en el inventario y el Kardex.
3. Elija dónde quedan los números corregidos: repartidos igual que antes o todos en el central. Repartirlos igual exige que los dos rangos tengan la misma cantidad.
4. Escriba el motivo, marque la confirmación y pulse **Rectificar correlativos**. No se puede deshacer.
5. Si hay documentos, la pantalla muestra el avance de cada uno. Se puede cerrar y volver más tarde.
6. En los que fallen, corrija la causa y pulse **Reintentar**.

### Qué hace el sistema

| Momento | Qué ocurre |
|---|---|
| Al confirmar | En una sola operación salen del central y de las sedes los números sin usar. Desde ese instante nadie emite con ellos |
| Si no hay documentos por resolver | En esa misma operación entran los números corregidos |
| Si hay documentos | Se procesan en lotes de 5. Los números corregidos quedan apartados y nadie puede registrarlos |
| Cuando todos están resueltos | Entran los corregidos y la rectificación pasa a **Completada**. La base rechaza completarla antes |

### Qué corresponde a cada documento

Se aplican las reglas de siempre, con las solicitudes administrativas que ya existían:

| Situación | Qué se hace |
|---|---|
| Ya anulado, o el certificado ya tiene otro número | Nada. Cuenta como resuelto |
| Sin comprobante, o comprobante emitido hoy | Anulación total |
| Comprobante de un día anterior | Nota de crédito por anulación de la operación |
| Importe S/ 0.00, relacionado con una esquela, o sin fecha o importe claros | **Se resuelve aparte.** Las reglas vigentes no permiten anularlo |

Un documento cuenta como resuelto solo cuando su certificado está anulado, o ya no usa ese número. La respuesta de NubeFact no basta por sí sola. Un documento que se resuelve aparte impide completar: la pantalla lo avisa antes de confirmar y pide aceptarlo.

### Lo que nunca hace

- Cambiar el número de un certificado o comprobante emitido, ni borrarlo. Los originales quedan anulados, con su número.
- Volver a emitir certificados o comprobantes. Eso lo decide una persona.
- Devolver al inventario hojas, stickers o chips. Los usados siguen usados.
- Deshacer lo que SUNAT ya aceptó. Si algo falla después, el documento conserva su estado real y se continúa desde ahí.

### En el Kardex

Los movimientos originales no se tocan. Los números mal registrados salen con un movimiento `RECTIFICACION`, en el central o en la sede, y los corregidos entran al central como `RECEPCION` y pasan a cada sede como `DISTRIBUCION`. Todos llevan el número de la rectificación, así que aparecen en el Kardex, el historial, la disponibilidad y las exportaciones.

Los cobros que aún no emitieron conservan su cupo. Si la sede queda sin números, esperan hasta que entren los corregidos u otra recepción.

### Protecciones

| Riesgo | Cómo se evita |
|---|---|
| Doble clic o corte de red | Una misma confirmación crea una sola rectificación |
| Los datos cambiaron después de la vista previa | Se rechaza y pide revisar otra vez |
| Dos personas procesando lo mismo | Solo un proceso a la vez. Si se corta, otro puede continuar a los 3 minutos |
| Dos notas de crédito o dos bajas | Una solicitud por documento e intento. Una nota o solicitud ajena en trámite se respeta y se informa |
| Números corregidos repetidos, usados o de largo incorrecto | Se rechazan antes de cambiar nada |
| Alguien emite a la vez | Se usa el mismo orden de bloqueos que al emitir |

### Permisos y auditoría

Hacen falta el submenú Correlativos y `FAREGAS_CORRELATIVOS_RECTIFICAR`, que **ningún perfil recibe solo**. Además, el usuario debe tener todas las sedes del rango. Si hay documentos, también los permisos habituales para anular, aprobar y emitir notas de crédito: la vista previa dice cuáles faltan.

Queda registrado quién, cuándo y por qué, los dos rangos, las sedes, los movimientos, cada documento con su solicitud y la respuesta del proveedor, cada reintento y cada error. El detalle se descarga en Excel.

| Tabla | Contenido |
|---|---|
| `fg_correlativo_rectificacion` | La operación, su vista previa y su estado |
| `fg_correlativo_rectificacion_tramo` | Qué parte estaba en cada lugar y qué rango la reemplaza |
| `fg_correlativo_rectificacion_documento` | Cada certificado, su comprobante y su estado |
| `fg_correlativo_rectificacion_evento` | Historial. No se edita ni se borra |

## Reiniciar correlativos

Sirve cuando llega papel nuevo que repite números ya usados. Está en **Configuración > Correlativos > Almacén central**, en el botón dorado **Reiniciar correlativos**. Usa la migración 023.

Cada código DG tiene **ciclos de numeración**. Reiniciar cierra el ciclo vigente y abre otro. Desde ahí se registran rangos nuevos, aunque repitan números de un ciclo cerrado.

1. Elija un código DG o todos. La pantalla muestra el ciclo, los rangos, los números usados y disponibles, las hojas, los stickers y las sedes afectadas.
2. Si quedan hojas o stickers, confirme que se dan de baja, o cancele y concílielos antes.
3. Escriba el motivo y la palabra REINICIAR, y confirme.

| Qué pasa | Detalle |
|---|---|
| Se retira | Lo que queda en el central y en las sedes, con un movimiento `REINICIO` en el Kardex |
| Se conserva | Certificados, comprobantes, pagos, reportes, Kardex y auditoría, cada uno con su ciclo |
| No se toca | Las hojas para venta ni los chips |

**Se niega** si hay cobros que esperan su número, comprobantes sin certificado, material por conciliar, una rectificación en curso o un rango mixto que también usa ese código. La pantalla dice cuáles. Todo ocurre en una sola transacción: si algo falla, no cambia nada. No se puede deshacer.

Dentro de un mismo código y ciclo, dos rangos no se solapan aunque estén en sedes distintas; lo impide la base. Entre códigos distintos sí se pueden repetir números. Un número sin usar de un ciclo cerrado puede volver a registrarse en el siguiente.

El permiso es `FAREGAS_CORRELATIVOS_REINICIAR`, y ningún perfil lo recibe solo. Quien reinicia necesita además todas las sedes afectadas.

## Operaciones delicadas

| Permiso | Permite |
|---|---|
| `FAREGAS_CORRELATIVOS_CENTRAL_VER`, `_RECIBIR` | Ver el Almacén central y registrar ingresos |
| `FAREGAS_CORRELATIVOS_CENTRAL_DISTRIBUIR` | Recibir en una sede cantidades distintas a las del rango o material sin números |
| `FAREGAS_CORRELATIVOS_AJUSTAR` | Pérdidas, deterioros y ajustes. También recibir cantidades distintas a las del rango |
| `FAREGAS_CORRELATIVOS_COMPENSAR` | Compensar un movimiento |
| `FAREGAS_CORRELATIVOS_CERRAR` | Cerrar, anular o archivar rangos |
| `FAREGAS_CORRELATIVOS_ACTIVAR` | Cambiar el modo de una sede |
| `FAREGAS_CORRELATIVOS_CONFIGURAR` | Hojas y stickers por tipo |
| `FAREGAS_CORRELATIVOS_RECTIFICAR` | Rectificar un rango mal registrado |
| `FAREGAS_CORRELATIVOS_REINICIAR` | Cerrar el ciclo de numeración de un código DG y abrir otro |

Una recepción sin uso se anula: queda en el historial y su material **vuelve al almacén central**, desde donde se recibe de nuevo con los datos correctos. Una usada solo se cierra. Las hojas o los stickers que llegaron sin rango se devuelven desde el Kardex de la sede, con el permiso de compensar.

Una recepción anterior al almacén central no tiene a dónde volver: se anula, se registra el material en el central y se recibe en la sede. Al regularizar un rango mixto solo se reparten sus números; las hojas y los stickers se reciben del central.

Para dejar todo el inventario en cero antes de una carga real existe un procedimiento con simulación previa: `modules/faregas/database/PROCEDIMIENTO_REINICIO_CONTROLADO_CORRELATIVOS.md`. No borra filas y se niega a correr si hay cobros sin emitir.

## Dónde está el código

`faregas-correlativos-kardex` (reglas), `-consultas`, `-alertas`, `-sede`, `-rangos`, `-reinicio`, `-rectificacion`, `-ciclo` y `faregas-almacen-central`. En el frontend, `views/Configuracion/components/`; la rectificación está en `correlativos/PanelRectificar.tsx` y `DetalleRectificacion.tsx`.

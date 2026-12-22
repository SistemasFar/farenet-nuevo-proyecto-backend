# Reglas, riesgos y pendientes

No hay bloqueantes técnicos conocidos para instalar.

## De dónde sale el número nuevo

| | Sede sin activar (todas, hoy) | Sede activada por DG |
|---|---|---|
| Número | El siguiente de su rango actual | El siguiente del DG del certificado |
| Hojas y stickers | Quedan en "Material por conciliar". No se crea ni descuenta saldo. | Se descuentan del saldo del tipo |
| Sin números | Aviso: registrar recepciones por tipo y activar la sede | Aviso: registrar una recepción del tipo |

En los dos casos el número anterior queda anulado por reemplazo y la base impide reutilizarlo. El duplicado cuesta S/ 50 y la rectificación no se cobra, como hasta ahora.

Ninguna sede se activa sola.

## Antes de activar una sede

1. En Disponibilidad, definir cuántas hojas y stickers usa cada certificado. **Sin la cantidad de hojas, una sede activada no puede rectificar ni duplicar.** Una hoja descontada es obligatoria en cada reemplazo.
2. Registrar una recepción por cada tipo: DG-22, DG-39 y DG-41, con sus hojas.
3. Activar la sede en Disponibilidad.

**Registra los tres tipos antes de activar.** La regla instalada con la 016 permite que un tipo sin recepción propia siga *emitiendo* con el rango mixto. No se cambió. Rectificar y duplicar, en cambio, exigen siempre el rango de su DG.

## Números que quedan hoy

Los reemplazos gastan números del mismo rango que las emisiones. Según el diagnóstico del 16/12, el saldo más bajo era el de SURCO, con 31, seguido de INDEPENDENCIA, con 37.

En una sede sin activar, un duplicado cobrado reserva su número frente a otros reemplazos, pero no frente a una emisión. Si una emisión se lleva el último, el duplicado espera la siguiente recepción sin volver a cobrar.

Los duplicados cobrados y sin terminar antes de instalar también recibirán un número nuevo.

## Reporte extendido

| Columna | Origen |
|---|---|
| Ejecutivo | 1. El ejecutivo asignado en el descuento aplicado. 2. Si no hay, quien atendió la venta, **solo si su usuario está vinculado a un ejecutivo** en `fg_ejecutivo.username`. 3. Si no, vacío. |
| Orden Trabajo | Vacía. Se revisaron todas las tablas de FAREGAS y ninguna guarda ese número. |

"Quien atendió" es quien registró el certificado (`fg_certificado.usuario_creacion`), quien solicitó el duplicado (`fg_certificado_duplicado.solicitado_por`) o quien creó la venta (`fg_venta.creado_por` o `fg_operacion_comercial.usuario_creacion`). Nunca se usa a quien cobró. Un operador que no está registrado como ejecutivo no aparece: para verlo, su usuario debe ser de tipo EJECUTIVO.

En la representación impresa del comprobante existe la etiqueta "Orden Trabajo", pero se llena con la placa del vehículo. No es un número de orden y no se usó.

## Riesgos

- **Volver atrás.** Desde el primer certificado reemplazado ya no se puede volver a la versión anterior. Se recupera hacia adelante, como explica `INSTALACION.md`.
- **Archivos distintos en AWS.** Si alguno no coincide con la versión conocida, `Prevalidar` lo nombra y no cambia nada.
- **Pausa del servicio.** En el ensayo fueron unos 10 segundos. En AWS puede ser algo más. Instalar sin cobros ni emisiones en curso.
- **No probado en AWS.** Todo se probó en una copia local y con NubeFact simulado.
- **Factura al contado con detracción.** Una prueba anterior a este parche espera que se acepte el neto, y el sistema pide el total. No se tocó. Conviene que Contabilidad confirme la regla.

## Pendientes de Kelly

Ninguno impide instalar.

| Tema | Cómo queda por ahora |
|---|---|
| Duplicado de Conformidad (DG-39) | Sin habilitar. Su rectificación sí funciona. |
| Permiso para cerrar, anular y archivar rangos | Sin asignar a ningún perfil. |
| Permiso para conciliar material | Es el de registrar ajustes. Tampoco se asignó. |
| Cantidad de hojas y stickers por certificado | Sin definir. |
| DG-38 | No se creó ni se usa. |

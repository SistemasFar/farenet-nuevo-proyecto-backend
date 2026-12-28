# Certificados

## Tipos

| Tipo | Código DG del número |
|---|---|
| GNV | 22 |
| Conformidad | 39 |
| GLP | 41 |

Las inspecciones de taller son una modalidad de GNV o GLP y usan los números de ese tipo. Los códigos T1 y T2 siguen en el catálogo, pero no se emite con ellos.

## Emisión normal

| Paso | Qué ocurre | Tablas |
|---|---|---|
| 1. Datos iniciales | Se elige el tipo y nace un borrador | `fg_certificado` |
| 2. Pago | Se preparan y confirman los pagos. **Al cobrar se reserva un número** del rango de la sede | `fg_orden_pago`, `fg_pago`, `fg_correlativo_reserva` |
| 3. Vehículo | Placa, ficha técnica y propietarios | `fg_certificado_vehiculo`, `fg_certificado_titular` |
| 4. Facturación | Datos del comprobante | `fg_facturacion` |
| 5. Vista previa | Se revisa el documento | |
| 6. Emisión | Se emite el comprobante y, si es válido, el certificado recibe su número | `fg_certificado`, `fg_correlativo_movimiento`, `fg_chip` |

Reglas:

- **Un borrador vence a las 24 horas.** Después no permite emitir ni facturar.
- El número definitivo se asigna al emitir, no al cobrar. La reserva solo asegura que habrá uno.
- El certificado, su chip, la hoja y el sticker se descuentan en la misma transacción. Si algo falla, no se descuenta nada.
- Si el comprobante fue aceptado y el certificado falló, se reintenta solo el certificado. No se cobra ni se factura otra vez.
- **Propietario.** Del dueño principal solo se pide el nombre completo, en todos los certificados. Su DNI o RUC no se muestra ni se exige: el documento se escribe únicamente en «Datos para facturación». GNV no pide propietario. El documento que ya tenga un borrador anterior se conserva mientras no se cambie el nombre.
- El dueño principal se corrige, no se elimina (`TITULAR_PRINCIPAL_PROTEGIDO`). Ya no se agregan copropietarios. Los que tenga un borrador anterior se conservan, se muestran y se pueden quitar.
- La pantalla nunca exige un campo que no muestra. Si falta algo, el aviso dice qué es y al cerrarlo el cursor queda en ese campo.

La placa se busca primero en `fg_vehiculo`, después en certificados anteriores y al final en FARENET.

Al emitir, el asistente cierra el borrador: descarta los guardados automáticos pendientes y **Ir a Inicio** sale sin guardar. Si al salir el servidor responde 409, la pantalla consulta el estado real antes de mostrar un error.

## Rectificación

Corrige un certificado emitido. Entrega un **número nuevo** y el anterior queda reemplazado en `fg_certificado_reemplazo`. No cambia pagos, comprobante ni fecha de emisión. Guarda la versión anterior con su PDF en `fg_certificado_version`.

Se pide en Solicitudes administrativas. Ejecutarla exige `FAREGAS_CERTIFICADO_RECTIFICAR_EJECUTAR`.

## Duplicado

Se cobra y factura aparte (`fg_certificado_duplicado`). Aparta el número al cobrar y lo asigna cuando el comprobante es válido. El certificado conserva su registro y cambia de número, igual que en la rectificación.

## Certificación por esquela

Es para un vehículo observado o desaprobado que vuelve después de subsanar. Su operación original ya se cobró, así que se emite un certificado nuevo **sin cobro ni comprobante nuevos**.

1. Se busca la operación original: un certificado emitido, o un borrador cobrado que no llegó a emitirse.
2. El backend comprueba que su comprobante siga vigente: sin baja, sin nota de crédito total y cobrado por completo.
3. Se crea el borrador con referencia `ESQ-000001` y se adjunta el sustento, de hasta 10 MB.
4. Al emitir usa número, hoja y sticker nuevos. **No consume otro chip.**
5. El certificado original queda como **Reemplazado**. Los dos se enlazan entre sí.

El backend decide por la relación guardada en `fg_certificado_esquela`, nunca por lo que envíe la pantalla. Los cuatro permisos `FAREGAS_ESQUELA_*` separan registrar, emitir, ver documentos y ver historial.

El certificado reemplazado **no admite anulación ni nota de crédito**, porque su comprobante sostiene al nuevo. La regla está en un solo lugar, `exigirNoReemplazado`, y la usan las solicitudes, su aprobación y ejecución, la emisión directa y la cola de notas. Responde 409 `CERTIFICADO_REEMPLAZADO_POR_ESQUELA`. Un intento de esquela en borrador, desaprobado o anulado no bloquea nada. Sus documentos y su historial se siguen consultando.

## Formatos e impresión

Los diseños están en `templates/` y se ajustan en **Configuración > Formatos**. Cada formato tiene versiones y el certificado recuerda con cuál se emitió, de modo que cambiar un diseño no altera los anteriores. El PDF se genera con Chrome o Edge instalado en el servidor.

## Nombres de los archivos descargados

Todo documento se descarga con su número real. El nombre lo arma el backend en un solo lugar, `faregas-nombre-archivo.service.js`, y la pantalla lo respeta:

| Documento | Ejemplo |
|---|---|
| Certificado | `Certificado_DG-22-0800001.pdf` |
| Duplicado | `Certificado_Duplicado_DG-39-000001.pdf` |
| Sustento de esquela | `Esquela_DG-22-0800001.pdf`, con la extensión del archivo que se adjuntó |
| Comprobantes, en PDF, XML y CDR | `Factura_F001-00001234.pdf`, `Boleta_B001-00001234.xml`, `Nota_Credito_FC01-00000125.pdf` |
| Reportes y listados | Nombre del reporte, sede y periodo o filtros |

Los archivos guardados en el servidor conservan sus rutas: solo cambia el nombre con que se descargan.

## Certificados anulados

- Al ejecutarse la anulación, el certificado pasa a **ANULADO** en cuanto la baja queda registrada, sin esperar a SUNAT. El comprobante sigue aparte, como baja pendiente, hasta la respuesta. Si la baja se rechaza al enviarla, el certificado sigue emitido.
- Un anulado se consulta, pero no se previsualiza, imprime ni descarga. El servidor responde `CERTIFICADO_ANULADO_NO_IMPRIMIBLE` y registra `IMPRESION_BLOQUEADA`. Los comprobantes no cambian.
- Un certificado reemplazado por esquela, duplicado o rectificación no es un anulado. Solo se imprime el vigente. Los anteriores se entregan marcados.
- Los que quedaron **Emitido** con la versión anterior no se corrigen solos. Se listan, sin cambiar nada, con `-Accion Diagnosticar -Sede SURCO`. Corregirlos necesita autorización.

## Qué certificados muestra el panel

Inicio muestra **todos** los certificados de la sede activa en el período elegido, sin importar quién los creó. Solo filtra por sede, fechas, estado y texto buscado. La respuesta viene por páginas: el total está sobre la tabla.

- La fecha es la de emisión. Un borrador no la tiene, y usa el día en que se creó, en hora de Lima.
- Un certificado con número no se elimina nunca, tampoco si después se anuló. Eliminar un producto o una categoría que los tenga responde `CERTIFICADOS_EMITIDOS_PROTEGIDOS`.

### Si faltan certificados

Revise primero la sede activa y las fechas. Si la duda sigue, ejecute el diagnóstico. Solo lee, usa la conexión que FAREGAS ya tiene y no pide credenciales:

```
.\Administrar-Actualizacion.ps1 -Accion Diagnosticar -Sede SURQUILLO -Desde 2026-12-01 -Hasta 2026-12-23
```

Ese diagnóstico está en el paquete `FAREGAS_REDISENO_VISUAL_FINAL`.

Compare el total de la sección 2 con el del panel. Si coinciden, el panel está bien y los que faltan no están en esa sede y período: las secciones siguientes muestran en qué sede, mes o estado están, y si hay huecos.

## Dónde está el código

| Tema | Archivo en `modules/faregas/services/` |
|---|---|
| Borradores y emisión | `faregas-certificados.service.js` |
| Esquela | `faregas-certificado-esquela.service.js` |
| Cambio de número | `faregas-certificado-reemplazo.service.js` |
| Rectificación y duplicado | `faregas-rectificaciones.service.js`, `faregas-duplicados.service.js` |
| Nombre de los archivos | `faregas-nombre-archivo.service.js` |
| Formatos y PDF | `faregas-formatos*.js`, `faregas-certificado-pdf.service.js`, `faregas-pdf-generator.service.js` |

En el frontend: `views/NuevoCertificado` y `views/Inicio`.

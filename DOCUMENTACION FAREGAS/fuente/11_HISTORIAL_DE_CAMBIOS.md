# Historial de cambios

El detalle está en Git: `git log test_final`. Las migraciones se explican en [SQL/HISTORIAL_MIGRACIONES.md](../SQL/HISTORIAL_MIGRACIONES.md).

## Etapas

| Etapa | Qué se incorporó | Dónde quedó |
|---|---|---|
| Octubre a noviembre de 2026 | Formatos de certificados, duplicados, anulaciones, rectificaciones, notificaciones, descuentos, reportes en Excel y detracciones | Commits hasta "FASE PRE PRODUCCION 13" |
| 23 a 30 de noviembre | Separación de FARENET, cuenta con privilegios mínimos, sesiones revocables, primera migración a RDS | `f8b03e7` a `fff8567` |
| 11 de diciembre | Ventas, usuarios, emisión, cuentas bancarias propias (013) y caja confirmada (015) | `6d1f0a2`, `106f40a`. Frontend: `07200d0` a `f36e583` |
| Diciembre, hasta el 22 | Lo que se instaló en AWS con paquetes y no estaba en Git. Ver abajo | `b060048`. Frontend: `7e2658c` |
| 22 de diciembre | Cinco correcciones finales, SQL maestro y esta documentación | `c42aa2e` y posteriores. Frontend: `63a45a7` |
| 22 de diciembre | Stock solo desde el almacén central (021) | Commits "almacén central" de `test_final` en ambos repositorios |
| 23 de diciembre | Documento del propietario, Correlativos simplificado y botones unificados | Commits del 23/12 de `test_final` en ambos repositorios |
| 23 de diciembre | Diseño nuevo, nombres completos de usuarios, notificaciones e historial, y descarga del Kardex central | Commits "actualización integral" de `test_final` y `test` en ambos repositorios |
| 22 de diciembre | Rectificar correlativos (022), nombres de los archivos descargados y retiro del botón de llave | Commits "rectificación" de `test_final` y `test` en ambos repositorios |
| 23 de diciembre | Rediseño según la imagen aprobada, nombres DG, panel histórico y certificados numerados protegidos | Commits "rediseño" y "panel histórico" de `test_final` y `test` |
| 28 de diciembre | Dueño principal solo con nombre | Commits "dueño principal" de `test_final` y `test` en ambos repositorios |
| 29 de diciembre | Consulta de DNI y RUC con la API de FARENET, la misma de Web Tablet | Commit "API de FARENET" de `test_final` y `test` en el backend |
| 29 de diciembre | Venta de hojas, ciclos de numeración (023) y PDF comercial en ventas y duplicados | Commits "venta de hojas" de `test_final` y `test` en ambos repositorios |

## Recuperado el 22/12/2026

Estos desarrollos estaban solo en la carpeta de trabajo o dentro de los ZIP. Ahora tienen commit:

- Correlativos por sede y tipo, con Kardex, reservas, alertas y reinicio controlado (016).
- Certificados reemplazados y chips con código largo (017).
- Recepción y consolidación de chips por sede (018).
- Certificación por esquela (019).
- Almacén central de chips y de correlativos (020).
- Contacto de cada sede en los comprobantes.
- Corrección de pagos en borradores y detalle de devoluciones.
- Permisos por submódulo, editor de perfiles y reglas al asignar permisos.
- Custodia de credenciales V2 y excepciones de contraseña autorizadas.
- NubeFact DEMO compartido, con sus protecciones.
- Gráficos y ventas emitidas del Dashboard, y exportaciones a Excel.
- Diseño unificado y adaptado a pantallas pequeñas.
- Los instaladores y ejecutores de cada entrega, en `modules/faregas/instalacion/entregas/`.

## Cinco correcciones del 22/12/2026

1. Un certificado reemplazado por esquela no admite anulación ni nota de crédito, ni en pantalla ni por la API.
2. Inventario de chips con tres pestañas. El Kardex quedó dentro de Inventario por sede.
3. Correlativos con tres submódulos.
4. Sin error 409 al pulsar **Ir a Inicio** después de emitir.
5. Perfiles con los nombres nuevos, casillas azules para módulos y doradas para funcionalidades. Las recepciones centrales ya no piden documento.

No cambian la base de datos ni los permisos asignados. Están en el paquete `FAREGAS_CORRECCIONES_ESQUELA_KARDEX_PERFILES_FINAL`.

## Stock solo desde el almacén central, 22/12/2026

Auditoría completa de chips y correlativos, a partir de una recepción de 999 chips en SURCO sin origen. Migración `021_fg_stock_solo_central`.

| Se encontró | Ahora |
|---|---|
| La recepción de chips en una sede no miraba el central ni lo descontaba | Es la misma operación que la distribución: descuenta y suma juntas |
| La recepción de correlativos en una sede creaba números, hojas y stickers | Igual: solo recibe lo que hay en el central de ese DG y recurso |
| Editar una recepción podía ampliar el rango o los stickers | Solo se editan fecha, documento y observación |
| Un ajuste podía sumar hojas o stickers | Un ajuste solo descuenta |
| Anular una recepción perdía el material | Vuelve al central |
| Una distribución equivocada no se podía deshacer | Se anula y vuelve al central, también en DEMO |
| Regularizar un mixto aceptaba hojas, stickers y tramos repetidos entre tipos | Solo reparte los números que la sede ya tenía, una vez |
| Quedaban rutas antiguas que creaban chips, cantidades y rangos | Responden 410 |
| La base no impedía insertar stock directo | Lo impiden dos triggers |

Los permisos no cambian. Los saldos existentes tampoco: las recepciones antiguas sin origen se listan con el diagnóstico y se revierten una por una, con autorización. Ver [Chips](06_CHIPS.md#recepciones-antiguas-sin-origen).

## Rectificación de correlativos y nombres de archivos, 22/12/2026

| Se pidió | Qué quedó |
|---|---|
| Corregir rangos mal registrados | Submódulo **Rectificar correlativos**, con la migración `022_fg_rectificacion_correlativos`. Ver [Correlativos](07_CORRELATIVOS.md#rectificar-correlativos) |
| Descargas con el número real | Un solo lugar arma los nombres en el backend y otro en el frontend. Ver [Certificados](04_CERTIFICADOS.md#nombres-de-los-archivos-descargados) |
| Quitar el botón de llave | Retirado de la lista de usuarios. La consulta autorizada quedó en Editar > Seguridad |

Al probarlo se corrigieron dos errores anteriores de las anulaciones, que están en [Errores conocidos](10_ERRORES_CONOCIDOS.md#problemas-ya-resueltos).

Permiso nuevo: `FAREGAS_CORRELATIVOS_RECTIFICAR`, sin perfil. Rutas nuevas: cinco de `/correlativos-sede/rectificaciones` y la descarga de comprobantes `/facturacion/documentos/…`. Ningún saldo, certificado ni comprobante existente cambia al instalarlo.

`test` y `test_final` quedan en el mismo commit en cada repositorio.

## Propietario y Correlativos simplificado, 23/12/2026

| Se pidió | Qué quedó |
|---|---|
| Corregir «Faltan 2 datos para continuar» | El documento del dueño se ve, se guarda y se recupera. Ver [Certificados](04_CERTIFICADOS.md) |
| Quitar **Agregar Dueño** | Retirado. Los copropietarios anteriores se conservan |
| Facturar al dueño o a un tercero | Al dueño, los datos se escriben una vez. A un tercero, cada identidad queda separada |
| Simplificar Correlativos | Cada submódulo tiene una sola función y un solo formulario. Ver [Correlativos](07_CORRELATIVOS.md) |
| Unificar botones | Los mismos colores e iconos en Inventario y Correlativos |

Sin migraciones ni permisos nuevos. Ningún saldo cambia. Rutas nuevas, solo de consulta: `/correlativos-sede/operaciones` y `/correlativos-sede/almacen-central/operaciones`.

**Cambio de regla:** en una sede, sin permiso de ajustar ni de distribuir, ya no se reciben hojas o stickers distintos a los del rango.

## Rediseño visual y consolidación, 23/12/2026

| Se pidió | Qué quedó |
|---|---|
| Parecerse a la imagen aprobada | Menú, encabezado, panel, ingreso y sedes nuevos. Ver [Diseño visual](01_ARQUITECTURA.md#diseño-visual) |
| Nombres exactos de los correlativos | DG-22 GNV, DG-39 Conformidad y DG-41 GLP desde un solo archivo |
| Ingreso del proveedor | Ventana con selector propio, rango, cantidad y material físico |
| Notificaciones breves | "Certificado DG-41-013910 emitido.", "Stock bajo — DG-22 GNV: quedan 8" |
| Certificados históricos | No faltaba ninguno: la consulta era de otra sede. Se conservan dos correcciones preventivas: no se borran certificados con número y los borradores nocturnos cuentan en su día |

Sin migraciones ni permisos nuevos. Ningún saldo ni certificado cambia.

## Dueño principal solo con nombre, 28/12/2026

- «Dueño 1 (PRINCIPAL)» muestra solo **Nombre completo** en todos los certificados. El DNI o RUC se escribe en «Datos para facturación».
- **Facturar al dueño principal** copia solo el nombre. Cambiar entre boleta y factura ya no desmarca la casilla ni borra el nombre.
- La validación del dueño es una sola y pide solo el nombre. Un documento de facturación faltante se marca en facturación.
- Un borrador anterior conserva el documento de su dueño mientras no cambie el nombre. Si estaba incompleto, se retira al guardar.
- Solo cambia el frontend. El servidor ya admitía al dueño principal sin documento, y a los copropietarios antiguos se les sigue exigiendo.

## Correcciones integrales, 28/12/2026

- En un borrador se puede quitar o cambiar el descuento, la cortesía, el crédito y el servicio mientras no haya un cobro vigente.
- Los reportes solo suman comprobantes emitidos. Las anulaciones y notas de crédito confirmadas salen de la venta neta y se informan en su hoja.
- Las fechas de anulación y los filtros usan el día de Lima.
- El certificado queda anulado al registrarse la baja y ya no se imprime.
- Solo SISTEMAS asigna SISTEMAS y administra esas cuentas.
- Los precios del catálogo se calculan desde el precio de venta.
- La consulta de DNI y RUC vuelve a funcionar, y la lupa está en más formularios. `/api/externos` ahora exige sesión.
- Sin migraciones ni permisos nuevos.

## Venta de hojas y ciclos de numeración, 29/12/2026

- SURCO vende hojas GNV, GLP y Conformidad a talleres, con inventario, precio y Kardex propios. Ver [Inventario](06_CHIPS.md#hojas-para-venta).
- Cada código DG tiene ciclos de numeración y un botón para reiniciarlos. Ver [Correlativos](07_CORRELATIVOS.md#reiniciar-correlativos).
- La base impide rangos repetidos o solapados dentro del mismo código y ciclo, aunque estén en sedes distintas.
- PDF comercial en ventas de chips, de hojas y duplicados.
- Listado, Dashboard y Excel incluyen las hojas. Una venta de inventario anulada ya no cuenta unidades.
- Migración 023 y dos permisos nuevos, sin perfil.

## Cómo registrar el próximo cambio

1. Trabaje en `test_final` y haga el commit con las rutas exactas de los archivos.
2. Si cambia la base, cree una migración nueva con `_previa`, `_verificacion` y `_reversion`. No edite una que ya se instaló.
3. Agréguela a `pasosDelEsquema()` en `modules/faregas/tests/laboratorio/servidor-pg17.cjs` y a la tabla de migraciones.
4. Regenere el SQL maestro con `generar-sql.cjs` y las rutas con `generar-endpoints.cjs`.
5. Ejecute las pruebas, actualice en `fuente/` el texto del tema, agregue una línea a este historial y genere los Word con `generar-word.cjs`.
6. Guarde el instalador en `entregas/`.

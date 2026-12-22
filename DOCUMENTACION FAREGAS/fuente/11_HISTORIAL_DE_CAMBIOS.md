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

No cambian la base de datos ni los permisos asignados. Están en el paquete `FAREGAS_CORRECCIONES_ESQUELA_KARDEX_PERFILES_FINAL`, que todavía no se instaló en AWS.

## Cómo registrar el próximo cambio

1. Trabaje en `test_final` y haga el commit con las rutas exactas de los archivos.
2. Si cambia la base, cree una migración nueva con `_previa`, `_verificacion` y `_reversion`. No edite una que ya se instaló.
3. Agréguela a `pasosDelEsquema()` en `modules/faregas/tests/laboratorio/servidor-pg17.cjs` y a la tabla de migraciones.
4. Regenere el SQL maestro con `generar-sql.cjs` y las rutas con `generar-endpoints.cjs`.
5. Ejecute las pruebas, actualice en `fuente/` el texto del tema, agregue una línea a este historial y genere los Word con `generar-word.cjs`.
6. Guarde el instalador en `entregas/`.

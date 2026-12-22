# Informe de consolidación de FAREGAS

22 de diciembre de 2026. Todo está guardado en commits locales. **No se publicó en GitHub ni se desplegó en AWS.** No se borró ninguna rama ni historial.

## Repositorios

| | Backend | Frontend |
|---|---|---|
| Ruta | `C:\Users\Sistemas2\Desktop\farenet nuevo proyecto\farenetBackend` | `C:\Users\Sistemas2\Desktop\farenet nuevo proyecto\farenetFrontend` |
| Rama | `test_final` | `test_final` |
| Antes | `106f40a` | `f36e583` |
| Línea base | `b060048` | `7e2658c` |
| Código final | `c42aa2e74bc79f0243b7057ca55f73a068005133` | `63a45a7e398baf4b7ba7c4f602f800c626812d50`. Después, `96c552b` corrige una prueba |

Después de `c42aa2e`, el backend solo recibió el instalador (`3457e79`) y esta documentación. El commit que contiene este informe se obtiene con `git log -1`.

`git status` muestra dos elementos sin seguimiento, a propósito: `database/MIGRACION_SCRIPT.zip`, que es una copia de un archivo ya guardado, y `uploads/faregas/certificados-versiones/2/`, que contiene documentos de certificados.

## Qué se recuperó

La línea base guardó 198 archivos del backend y 142 del frontend que estaban en la carpeta de trabajo sin commit. Después se añadieron 201 archivos, casi todos instaladores y ejecutores que solo existían en los ZIP. La lista por funcionalidad está en el [historial de cambios](11_HISTORIAL_DE_CAMBIOS.md).

| Funcionalidad | Migración | Estado en el repositorio |
|---|---|---|
| Emisión, borradores, formatos y PDF | Inicial | Incorporada |
| Certificación por esquela y reemplazo | 017, 019 | Incorporada y probada |
| Rectificación y duplicado | 017 | Incorporada. Una de sus suites con PostgreSQL no se ejecutó |
| Facturación, notas, anulaciones, detracciones y DEMO | Inicial | Incorporada. No se emitió con NubeFact real |
| Caja confirmada y devoluciones | 013, 015 | Incorporada |
| Correlativos, hojas, stickers, Kardex y alertas | 016 | Incorporada y probada |
| Chips por sede, consolidación y venta | 018 | Incorporada y probada |
| Almacén central de chips y correlativos | 020 | Incorporada y probada |
| Usuarios, perfiles, permisos y custodia | Inicial | Incorporada |
| Contacto por sede | Sin migración | Incorporada y probada |
| Cinco correcciones finales | Sin migración | Incorporadas y probadas |

### Regla de la versión más reciente

Kelly indicó que, entre dos versiones de un archivo, vale la de fecha más reciente. Se comparó cada repositorio con las demás carpetas del proyecto, las carpetas de entregas compartidas y los 94 ZIP que contienen.

**No hizo falta reemplazar ningún archivo.** Los repositorios ya tenían la versión más nueva:

- De 602 archivos de FAREGAS encontrados en entregas y ZIP, 445 son iguales al repositorio y 6 son la versión anterior a las cinco correcciones.
- Otros 151 son distintos. En 150, el repositorio es más reciente.
- El restante es `faregas-reporte-financiero.service.js`, del paquete `FAREGAS_CORRECCIONES_INTEGRALES` del 16/12, que figura 39 minutos más nuevo. Es la misma lógica: el paquete se armó ese día copiando dentro `faregas-ventas-emitidas.service.js`. Se conservó el repositorio, que tiene los dos archivos separados.
- Las copias en `FAREGAS SEPARACION QA`, `FARENET SISTEMA NUEVO` y `scratch` son todas más antiguas.
- Ninguna rama tiene commits que falten en `test_final`.

### Lo que no se pudo comprobar

- **No se leyó el servidor de AWS.** La comparación usa los paquetes instalados y sus reportes.
- Algunas hojas de credenciales, certificados TLS y programas incluidos en los ZIP no se copiaron, a propósito.
- Una versión intermedia que nunca llegó a un paquete ni quedó en la PC no se puede detectar.

## Base de datos

El maestro está en `farenetBackend\DOCUMENTACION FAREGAS\SQL\FAREGAS_DATABASE_MASTER.sql`. Cantidades reales, solo de FAREGAS:

| Objeto | Cantidad |
|---|---|
| Tablas / columnas | 99 / 1320 |
| Índices | 321 |
| Restricciones | 658: 99 claves primarias, 256 foráneas, 63 únicas, 237 de validación y 3 de exclusión |
| Funciones / triggers | 16 / 16 |
| Vistas / secuencias | 3 / 68 |
| Permisos del sistema | 69, con 11 perfiles y 226 asignaciones |
| Privilegios de la cuenta de la aplicación | 428 |

### Reconstrucción

Se hizo en un PostgreSQL 17 aislado y vacío, nunca sobre `inspeccion`.

| Prueba | Resultado |
|---|---|
| Instalar maestro y semilla en una base vacía | Correcto |
| Comparar 2830 objetos con la base hecha por migraciones | Idénticos |
| Comparar el volcado completo de ambas estructuras | Sin diferencias |
| Ejecutar por segunda vez | No cambia nada |
| Ejecutar sobre una base ya migrada | La reconoce y no la modifica |
| Ejecutar sobre una base distinta o incompleta | Se detiene, dice qué falta y no deja nada a medias |
| Arrancar el backend con la cuenta de la aplicación | Correcto |
| Ingreso, sede y sesión del primer administrador | Correcto. Rechaza una contraseña errónea |
| Recorrer 179 consultas de la API | 175 responden como se espera. 4 dan error interno en una base recién creada: 3 dependen de tablas de FARENET y 1 de la cuenta bancaria |

## Documentación

La carpeta `farenetBackend\DOCUMENTACION FAREGAS` contiene 18 documentos de Word: el índice general, 16 temas numerados y este informe. Todos usan el mismo diseño, con contenido, títulos y tablas. Los textos originales están en `fuente/`, y los scripts, en `SQL/`.

## Pruebas y compilación

| | Resultado |
|---|---|
| Backend general | 466 aprobadas, 1 fallida, 28 omitidas |
| Frontend | 884 aprobadas, 4 fallidas |
| Base de datos con PostgreSQL 17 | 13 suites completas y 8 con fallos |
| Compilación de producción | Correcta |

Los fallos ya existían antes de las últimas correcciones. La causa de cada uno está en [Pruebas](09_PRUEBAS.md).

**Detracción de S/ 1,260.** Kelly confirmó que casi no usan detracción y que sus productos valen menos de S/ 700, así que el caso no es habitual. La prueba estaba desactualizada: esperaba cobrar S/ 1,109 al contado, pero el procedimiento documentado cobra el total y la empresa deposita la detracción. Se corrigió la prueba y no se cambió el sistema.

## Paquete para AWS

| | |
|---|---|
| Ubicación | `C:\Users\Sistemas2\Desktop\farenet nuevo proyecto\output\FAREGAS_CORRECCIONES_ESQUELA_KARDEX_PERFILES_FINAL\FAREGAS_CORRECCIONES_ESQUELA_KARDEX_PERFILES_FINAL.zip` |
| SHA-256 | `FF198C25668F1C02998A26E41A4E6EA5E81B676D8F98E05D918FD93BACFC5C3E` |
| Contenido | 9 archivos de backend y el frontend. Sin cambios en la base |

Se comprobó que sale de estos repositorios: los 9 archivos coinciden con `c42aa2e`, y al compilar `63a45a7` se obtiene el mismo frontend. Dos archivos cambian solo en el orden de una lista interna, y `index.html`, en un fin de línea.

El instalador se simuló, pero no se ejecutó en Windows ni en el servidor.

## Diferencias pendientes con AWS

| Diferencia | Se resuelve |
|---|---|
| Cinco correcciones finales | Al instalar el paquete anterior |
| `config/database.js`: valida la configuración y no muestra detalles en los errores | Próxima entrega |
| `faregas-auth.service.js`: admite trabajar dentro de una transacción | Próxima entrega |
| `faregas-reporte-financiero.service.js` y `faregas-ventas-emitidas.service.js`: mismo cálculo, separado en dos archivos | Próxima entrega, siempre juntos |
| `faregas-contingencia`, `faregas-contingencia-worker` y `faregas-nubefact-cron`: usan el cliente de NubeFact propio | Próxima entrega |
| `faregas-autorizacion-permisos.service.js`: un comentario | No hace falta |

El repositorio es igual o más nuevo en todos los casos.

## Hallazgos que requieren atención

1. **Las rutas `/api/maestros` y `/api/externos` responden sin iniciar sesión.** No se cambió, porque son heredadas de FARENET.
2. **Los repositorios de GitHub son públicos.** Antes de publicar conviene hacerlos privados: los instaladores contienen nombres internos del servidor y de la base, y el historial, PDF antiguos.
3. La carpeta `scripts/` no está completa en Git. Respáldela aparte.

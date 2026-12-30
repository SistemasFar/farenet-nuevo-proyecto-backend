# Archivo de instaladores y ejecutores entregados

Estos archivos solo existían dentro de los ZIP entregados o en la carpeta de descargas. Se guardan aquí desde el 22/12/2026 para que el
repositorio no dependa de esos paquetes. Cada carpeta lleva el nombre de la entrega original y contiene la última versión de cada archivo.

**Son un registro histórico. No los ejecute desde aquí: la instalación se hace con el ZIP completo.** Cada instalador exige la versión exacta que había al entregarlo.

| Carpeta | Contenido |
|---|---|
| `EJECUTORES_SQL` | `sql017.cjs`, `sql018.cjs`, `sql020.cjs`, `sql021.cjs`, `sql022.cjs` y `sql023.cjs`: aplican las migraciones 017, 018, 020, 021, 022 y 023 desde PowerShell, sin pgAdmin |
| `FAREGAS_CONTACTOS_ALMACEN_CENTRAL_CONFORMIDAD_FINAL` | Instalador y herramienta de esa entrega |
| `FAREGAS_VENTA_HOJAS_REINICIO_CORRELATIVOS_FINAL` | Preparada el 29/12/2026. Backend, frontend y migración 023: venta de hojas en SURCO, ciclos de numeración y PDF comercial de inventario y duplicados. Requiere la siguiente |
| `FAREGAS_CORRECCION_CERTIFICADOS_CONSULTA_PLACAS_FINAL` | Instalada en AWS el 29/12/2026 (respaldo 20261229-193617). Backend y frontend: notas de crédito eliminadas en NubeFact y consulta de placas con datos parciales. Trae un diagnóstico por certificado. Requiere la siguiente |
| `FAREGAS_CORRECCION_BORRADORES_NOTAS_CREDITO` | Instalada el 29/12/2026. Backend y frontend: anular borradores en DEMO y bloquear certificados con nota de crédito total. Requiere la siguiente |
| `FAREGAS_DIRECCION_FISCAL_RUC` | Instalada el 29/12/2026. Dos archivos de backend: completa la dirección fiscal del RUC. Requiere la siguiente |
| `FAREGAS_CONSULTA_DNI_RUC_FARENET` | Instalada el 29/12/2026. Un archivo de backend, para consultar DNI y RUC con la API de FARENET. Requiere la siguiente |
| `FAREGAS_CORRECCIONES_INTEGRALES_FINAL` | Preparada el 28/12/2026. Backend y frontend, sin migraciones. Requiere `FAREGAS_DUENO_SOLO_NOMBRE_FINAL`. Trae el diagnóstico de anulados |
| `FAREGAS_DUENO_SOLO_NOMBRE_FINAL` | Instalada el 28/12/2026. Solo frontend, sin migraciones ni detener servicios. Requiere `FAREGAS_REDISENO_VISUAL_FINAL` |
| `FAREGAS_REDISENO_VISUAL_FINAL` | Preparada el 23/12/2026. Sin migraciones. Requiere `FAREGAS_ACTUALIZACION_INTEGRAL_FINAL`. Trae el diagnóstico de certificados |
| `FAREGAS_ACTUALIZACION_INTEGRAL_FINAL` | Instalada en AWS el 23/12/2026. Incluye la migración 022 y acepta como base cualquiera de las dos siguientes. |
| `FAREGAS_RECTIFICACION_CORRELATIVOS_FINAL` | Rectificación de correlativos, con la migración 022. Requiere `FAREGAS_STOCK_CENTRAL_FINAL` |
| `FAREGAS_STOCK_CENTRAL_FINAL` | Stock solo desde el almacén central, con la migración 021 |
| `ESQUELA_PERFILES_FINAL` | Notas técnicas de esquela y perfiles |
| `FAREGAS_IMPORTADOR_DEFINITIVO_AWS`, `FAREGAS_MIGRACION_AUTORIZACION_UNICA`, `FAREGAS_CORRECCION_*` | Importador inicial de la base de AWS |
| `HOTFIX_*`, `NUBEFACT_DEMO_*`, `CORRECCIONES_INTEGRALES`, resto | Un instalador por entrega, con sus instrucciones y pruebas |

## Huellas de los SQL

Los ejecutores comparan el SHA-256 de cada SQL, y el fin de línea cambia esa huella:

- `sql020.cjs` espera los SQL de la 020 con fin de línea CRLF, como iban en el ZIP. En el repositorio están con LF. El texto es el mismo.
- `sql018.cjs` espera los bytes exactos de `018_fg_chip_inventario_pendiente.sql`. Por eso `.gitattributes` impide que Git los convierta.

## Qué no se copió

- Los archivos de código, porque ya están en el repositorio.
- Los programas incluidos en algunos paquetes: Node y Chromium.
- Las hojas con usuarios y contraseñas, los certificados TLS y los resultados de auditorías de seguridad.
- Las versiones intermedias que otra posterior reemplazó.

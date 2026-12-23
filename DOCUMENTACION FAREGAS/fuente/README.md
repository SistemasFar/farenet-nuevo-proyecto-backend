# Documentación de FAREGAS

Con estos documentos, los dos repositorios y los scripts de esta carpeta se puede instalar, mantener y continuar FAREGAS. Actualizada el 23/12/2026, rama `test_final`.

## Por dónde empezar

| Necesito… | Documento |
|---|---|
| Entender cómo está hecho | [01 Arquitectura](01_ARQUITECTURA.md) |
| Instalarlo en una PC | [02 Instalación local](02_INSTALACION_LOCAL.md) |
| Crear la base de datos | [14 Base de datos, instalación](../SQL/README_SQL.md) |
| Publicar, respaldar o recuperar | [08 AWS, respaldos y recuperación](08_AWS_RESPALDO_Y_RECUPERACION.md) |
| Resolver un error | [10 Errores conocidos](10_ERRORES_CONOCIDOS.md) |
| Hacer un cambio | [11 Historial de cambios](11_HISTORIAL_DE_CAMBIOS.md#cómo-registrar-el-próximo-cambio) |

## Por tema

| Tema | Documento |
|---|---|
| Arquitectura general, backend, frontend, diseño visual, componentes, carpetas, tecnologías y versiones | [01 Arquitectura](01_ARQUITECTURA.md) |
| Variables de entorno y configuración de PostgreSQL | [02 Instalación local](02_INSTALACION_LOCAL.md) |
| Autenticación, usuarios, perfiles, permisos, sedes, notificaciones, nombres e historiales | [03 Seguridad y permisos](03_SEGURIDAD_Y_PERMISOS.md) |
| Los 69 permisos y los perfiles que los reciben | [13 Permisos y perfiles](PERMISOS.md) |
| Emisión, esquela, rectificación, duplicado, reemplazo y formatos | [04 Certificados](04_CERTIFICADOS.md) |
| Empresas, contactos, NubeFact, DEMO, detracciones, caja, pagos, anulaciones y devoluciones | [05 Facturación y caja](05_FACTURACION_Y_CAJA.md) |
| Almacén central, recepción por sede, inventario, consolidación, transferencias, Kardex y venta de chips | [06 Chips](06_CHIPS.md) |
| Correlativos, hojas, stickers, almacén central, Kardex y rectificación de rangos | [07 Correlativos](07_CORRELATIVOS.md) |
| Pruebas automáticas y funcionales | [09 Pruebas](09_PRUEBAS.md) |
| Las 376 rutas de la API, con sus permisos | [12 Catálogo de endpoints](ENDPOINTS.md) |

## Base de datos

| Archivo | Contenido |
|---|---|
| [14 Base de datos, instalación](../SQL/README_SQL.md) | Cómo crear, comprobar y diagnosticar la base |
| [`FAREGAS_DATABASE_MASTER.sql`](../SQL/FAREGAS_DATABASE_MASTER.sql) | Toda la estructura, en un solo archivo |
| [`FAREGAS_DATABASE_SEED.sql`](../SQL/FAREGAS_DATABASE_SEED.sql) | Datos iniciales |
| [`FAREGAS_DATABASE_VERIFY.sql`](../SQL/FAREGAS_DATABASE_VERIFY.sql) | Comprueba una base sin modificarla |
| [`FAREGAS_DATABASE_DIAGNOSTIC.sql`](../SQL/FAREGAS_DATABASE_DIAGNOSTIC.sql) | Revisa la salud de una base sin modificarla |
| [15 Diccionario de datos](../SQL/DICCIONARIO_DATOS.md) | Tablas, columnas, relaciones, índices, secuencias, funciones, triggers y permisos |
| [16 Historial de migraciones](../SQL/HISTORIAL_MIGRACIONES.md) | Cada migración y cómo actualizar una base existente |

## Cómo está organizada la carpeta

| Contenido | Dónde |
|---|---|
| Documentos para leer e imprimir, en Word | En esta carpeta |
| Scripts de la base de datos | `SQL/` |
| Textos de los que se generan los Word | `fuente/` |
| Programas que generan documentos | `herramientas/` |

Para corregir un documento de forma permanente, edite su texto en `fuente/` y ejecute `node "DOCUMENTACION FAREGAS/herramientas/generar-word.cjs"` desde el backend. **Lo que se escriba directamente en un Word se pierde al volver a generarlo.**

## Informes y documentos anteriores

- [Informe de consolidación del 22/12/2026](INFORME_CONSOLIDACION_20261222.md)
- `HISTORICO_2026-11/`: los ocho manuales de Word de noviembre. **Describen una versión anterior.** Se conservan como referencia.
- `modules/faregas/DOCUMENTACION FAREGAS/`: copia más antigua de esos manuales.
- `modules/faregas/database/*.md` y `docs/nubefact/`: auditorías, procedimientos e informes de cada etapa.

Si un documento antiguo contradice a estos, valen estos. Si estos contradicen al código, vale el código.

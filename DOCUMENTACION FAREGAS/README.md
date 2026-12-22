# Documentación de FAREGAS

Con estos documentos, los dos repositorios y los scripts de esta carpeta se puede instalar, mantener y continuar FAREGAS. Actualizada el 22/12/2026, rama `test_final`.

## Por dónde empezar

| Necesito… | Documento |
|---|---|
| Entender cómo está hecho | [01 Arquitectura](01_ARQUITECTURA.md) |
| Instalarlo en una PC | [02 Instalación local](02_INSTALACION_LOCAL.md) |
| Crear la base de datos | [SQL/README_SQL](SQL/README_SQL.md) |
| Publicar, respaldar o recuperar | [08 AWS, respaldos y recuperación](08_AWS_RESPALDO_Y_RECUPERACION.md) |
| Resolver un error | [10 Errores conocidos](10_ERRORES_CONOCIDOS.md) |
| Hacer un cambio | [11 Historial](11_HISTORIAL_DE_CAMBIOS.md#cómo-registrar-el-próximo-cambio) |

## Por tema

| Tema | Documento |
|---|---|
| Arquitectura general, backend, frontend, carpetas, tecnologías y versiones | [01](01_ARQUITECTURA.md) |
| Variables de entorno y configuración de PostgreSQL | [02](02_INSTALACION_LOCAL.md) |
| Autenticación, usuarios, perfiles, permisos, sedes y seguridad | [03](03_SEGURIDAD_Y_PERMISOS.md) |
| Los 69 permisos y los perfiles que los reciben | [PERMISOS](PERMISOS.md) |
| Emisión, esquela, rectificación, duplicado, reemplazo y formatos | [04](04_CERTIFICADOS.md) |
| Empresas, contactos, NubeFact, DEMO, detracciones, caja, pagos, anulaciones y devoluciones | [05](05_FACTURACION_Y_CAJA.md) |
| Almacén central, inventario por sede, consolidación, transferencias, Kardex y venta de chips | [06](06_CHIPS.md) |
| Correlativos, hojas, stickers, almacén central y Kardex | [07](07_CORRELATIVOS.md) |
| Pruebas automáticas y funcionales | [09](09_PRUEBAS.md) |
| Las 366 rutas de la API, con sus permisos | [ENDPOINTS](ENDPOINTS.md) |

## Base de datos

| Archivo en `SQL/` | Contenido |
|---|---|
| [`FAREGAS_DATABASE_MASTER.sql`](SQL/FAREGAS_DATABASE_MASTER.sql) | Toda la estructura, en un solo archivo |
| [`FAREGAS_DATABASE_SEED.sql`](SQL/FAREGAS_DATABASE_SEED.sql) | Datos iniciales |
| [`FAREGAS_DATABASE_VERIFY.sql`](SQL/FAREGAS_DATABASE_VERIFY.sql) | Comprueba una base sin modificarla |
| [`FAREGAS_DATABASE_DIAGNOSTIC.sql`](SQL/FAREGAS_DATABASE_DIAGNOSTIC.sql) | Revisa la salud de una base sin modificarla |
| [`DICCIONARIO_DATOS.md`](SQL/DICCIONARIO_DATOS.md) | Tablas, columnas, relaciones, índices, secuencias, funciones, triggers y permisos |
| [`HISTORIAL_MIGRACIONES.md`](SQL/HISTORIAL_MIGRACIONES.md) | Cada migración y cómo actualizar una base existente |

## Informes y documentos anteriores

- [Informe de consolidación del 22/12/2026](INFORME_CONSOLIDACION_20261222.md)
- `HISTORICO_2026-11/`: los ocho manuales de Word de noviembre. **Describen una versión anterior.** Se conservan como referencia.
- `modules/faregas/DOCUMENTACION FAREGAS/`: copia más antigua de esos manuales.
- `modules/faregas/database/*.md` y `docs/nubefact/`: auditorías, procedimientos e informes de cada etapa.

Si un documento antiguo contradice a estos, valen estos. Si estos contradicen al código, vale el código.

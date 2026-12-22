# Consolidación local de FAREGAS para GitHub

**Resultado del 11 de diciembre de 2026.** Ambos proyectos originales tienen sus correcciones y documentación consolidadas en `test_final`. La publicación permanece pendiente por la condición de evitar cualquier despliegue automático.

| Proyecto | Repositorio actual | Nombre solicitado | HEAD local de `test_final` | `origin/test_final` verificado | Rama predeterminada en GitHub |
| --- | --- | --- | --- | --- | --- |
| Backend | [farenet-nuevo-proyecto-backend](https://github.com/SistemasFar/farenet-nuevo-proyecto-backend) | `faregasbackend` | `106f40a861c46afd225f5f01b37161515ff9b0c2` | `6d1f0a2b8a70be9be934c3e230c7206b9d317e53` | `test` |
| Frontend | [farenet-nuevo-proyecto-frontend](https://github.com/SistemasFar/farenet-nuevo-proyecto-frontend) | `faregasfrontend` | `f36e58305e61d361452c20873aa23a9631c3ee9a` | `9efb85f6c274712e8e4f77bd25c1bbe371b2ec9c` | `test` |

Las carpetas originales `farenetBackend` y `farenetFrontend` se conservaron. El backend quedó un commit por delante de su remoto y el frontend, dos. No se realizó push, renombramiento ni cambio de rama predeterminada. Los README se verificaron en los commits locales. Su publicación en GitHub sigue pendiente.

## Correcciones y documentación

- **Backend.** Los nueve archivos FG-01 coinciden en contenido con el diferencial final tras normalizar los saltos de línea. Se verificaron las nueve huellas internas del paquete y se conservó la ruta de confirmación de Caja 015. Se consolidaron la validación de sesiones operativas, los servicios de confirmación y devoluciones, y sus consultas de Dashboard y reportes. Se ajustaron las pruebas de Caja para incluir sesiones operativas y la del reporte financiero para comprobar la consulta de emisión de certificados.
- **Frontend.** Se consolidaron los cambios de Caja 015 en certificados, duplicados, inventario, Dashboard y reportes. Los gráficos estadísticos, las vistas del Dashboard y las correcciones previas de usuarios, permisos y vencimiento ya estaban versionadas. El historial del backend conserva las correcciones previas de ventas, usuarios, emisión y banco 013. La comprobación de paridad de contenido con el paquete productivo se limitó a FG-01. No se verificó una equivalencia archivo por archivo del resto de la instalación AWS.
- **Documentación.** Se creó `README.md` en backend, se actualizó el de frontend y se creó `docs/FAREGAS_TECNICO.md` en ambos. Describen arquitectura, desarrollo, módulos, JWT y permisos, PostgreSQL, NubeFact, certificados, pagos, Dashboard, reportes, variables por nombre, pruebas y publicación con reversión. Ambos identifican FAREGAS y dejan el manual de usuario pendiente.
- **Configuración.** Se retiraron del índice de frontend los perfiles `.env` y `.env.demo` previamente versionados. Sus copias locales se conservaron y se añadió `.env.example`. Se excluyeron los ZIP, respaldos, informes operativos y pruebas exploratorias de los commits de consolidación. La revisión de secretos del diferencial es una comprobación de lo añadido. El historial anterior se conservó. Backend conserva cambios locales fuera del commit, incluidos dos cambios de líneas en blanco de la migración 013 y archivos operativos.

## Validaciones

| Comprobación | Resultado |
| --- | --- |
| Sintaxis backend | `node --check` satisfactorio para los archivos JavaScript modificados. |
| Pruebas dirigidas backend | 123 aprobadas, 0 fallidas, 1 omitida. FG-01 se probó por rutas Express con PostgreSQL simulado. La prueba opcional de Caja 015 con PostgreSQL 17 quedó pendiente. |
| Vitest frontend | 748 aprobadas, 5 fallidas. En la base anterior fueron 747 aprobadas y los mismos 5 fallos. |
| Fallos preexistentes de frontend | Rechazo de refresco de sesión, estructura de columnas del Excel extendido, dos expectativas de cortesías en reportes y un caso de SPOT. |
| Build frontend | `npm run build` satisfactorio desde el árbol final sin perfiles locales versionados. |
| Revisión de Git | Cambios de los commits sin errores en `git diff --check`. Frontend quedó limpio y el trabajo local fuera de alcance del backend se conservó. |

## GitHub y ramas

GitHub confirmó que ambos repositorios son públicos y que la cuenta tiene permisos de administración. La consulta de solo lectura devolvió cero webhooks de repositorio, despliegues registrados, entornos y PR abiertos. En el backend no había workflows. El workflow de frontend declarado para `main` y `master` ejecuta pruebas. La consulta de aplicaciones instaladas a nivel de cuenta (`/user/installations`) devolvió HTTP 403 con la credencial disponible. Los consumidores externos que observan o consultan el repositorio tampoco pudieron descartarse. Por la restricción de producción, se aplazaron las escrituras de GitHub y se conservaron los `origin` actuales.

- **Ramas eliminadas:** ninguna.
- **Ramas locales conservadas en ambos:** `test_final`, `test`, `main`, `Test-2`, `Test-3` y `separacion-fisica-faregas`.
- **Ramas remotas conservadas en ambos:** `test_final`, `test`, `main`, `Test-2`, `Test-3` y `test7`.
- Las ramas candidatas no tenían commits exclusivos respecto de `test_final`. Se conservaron sus referencias, el historial y los entornos de trabajo existentes. La limpieza quedó pendiente de que se confirme la publicación y que las ramas no tengan consumidores externos.

### Respaldos recuperables

Ambos archivos se generaron con `git bundle create --all` antes de los commits y se comprobaron mediante `git bundle verify`. Contienen el historial Git y las referencias previas. Los commits nuevos permanecen en los clones originales. Conserva los bundles en almacenamiento local protegido.

| Archivo en esta carpeta | SHA-256 |
| --- | --- |
| `farenetBackend-antes.bundle` | `DF3C7EBE2A7EA0EF4CDB0744D650CED8F10E761202A89FA0DB0D630107BB895D` |
| `farenetFrontend-antes.bundle` | `9929629CC6039C8CD2448B6D88F12CD18B775FAF3B6BA4FC07A8FE83D0B02CD6` |

## Estado productivo

El trabajo se realizó en los repositorios locales y mediante consultas de solo lectura a GitHub. No se ejecutaron despliegues, cambios en AWS o PostgreSQL, emisiones de NubeFact ni intervenciones en FARENET o FARECOM.

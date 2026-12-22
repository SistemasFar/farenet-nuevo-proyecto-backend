# Pruebas

**Nunca use la base del `.env`.** Las pruebas de base de datos crean su propio PostgreSQL 17 temporal y lo borran al terminar.

## Cómo ejecutarlas

Backend, en PowerShell. Los dos secretos pueden ser cualquier valor de prueba:

```
$env:NODE_ENV = "test"
$env:JWT_SECRET_FAREGAS = "solo-para-pruebas"
$env:FAREGAS_CREDENTIAL_VAULT_KEY = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
npm run test:all
```

Base de datos y API, con la carpeta `bin` de PostgreSQL 17:

```
node modules/faregas/tests/laboratorio/ejecutar-pruebas-pg17.cjs "C:\ruta\PostgreSQL17\bin"
node modules/faregas/tests/laboratorio/ejecutar-pruebas-pg17.cjs --maestro "C:\ruta\PostgreSQL17\bin"
```

La primera instala las migraciones una por una. La segunda usa el SQL maestro y la semilla. No ejecute las dos a la vez, porque usan el mismo puerto. Un segundo argumento filtra por nombre, por ejemplo `esquela`.

Frontend:

```
npx vitest run
npm run build
```

SQL maestro y arranque sobre una base nueva:

```
node "DOCUMENTACION FAREGAS/SQL/herramientas/generar-sql.cjs" "C:\ruta\PostgreSQL17\bin"
node "DOCUMENTACION FAREGAS/SQL/herramientas/probar-arranque.cjs" "C:\ruta\PostgreSQL17\bin"
```

## Resultado del 22/12/2026

Sobre los commits `c42aa2e` (backend) y `63a45a7` (frontend).

| Grupo | Aprobadas | Fallidas | Omitidas |
|---|---|---|---|
| Backend general | 466 | 1 | 28 |
| Frontend | 884 | 4 | 0 |

| Suite con PostgreSQL 17 | Resultado |
|---|---|
| Certificación por esquela | 17 de 17 |
| Almacén central, API / asignación | 15 de 15 / 5 de 5 |
| Contacto por sede | 12 de 12 |
| Inventario de chips por sedes / físico | 11 de 11 / 1 de 1 |
| Correlativos, flujo completo / reinicio | 10 de 10 / 6 de 6 |
| Correcciones de laboratorio | 7 de 7 |
| Anulación de ventas | 6 de 6 |
| Alta de usuarios | 6 de 6 |
| Propietario sin documento | 1 de 1 |
| Contingencia, integración | 9 de 9 con migraciones |

### Prueba de detracción corregida

La prueba de una factura de S/ 1,260 al contado esperaba cobrar solo S/ 1,109. El procedimiento vigente cobra los S/ 1,260 en caja y la empresa deposita los S/ 151. Se corrigió la prueba en `96c552b`, sin tocar el cálculo. Se repitieron las 5 pruebas de ese archivo y todas aprueban; el total de la tabla ya lo incluye.

### Las que fallan

Fallaban igual antes de las últimas correcciones. No se modificaron para que pasen.

| Prueba | Causa |
|---|---|
| Backend general: contingencia de laboratorio (1) | Necesita base de datos. Dentro del laboratorio pasa |
| Frontend: cortesía (2) | Esperan el número 0 y el reporte muestra "S/ 0.00" |
| Frontend: líneas de productos (1) | Espera 13 columnas y hay 15 |
| Frontend: sesión rechazada (1) | Espera otro texto en el mensaje |
| `correlativos-permisos` (8) y `perfiles-dashboard` (1) | El usuario de prueba reparte permisos que no tiene, y desde diciembre eso se rechaza |
| `correlativos-kardex` (3) | Esperan un aviso repetido al reponer hojas sin cambiar de color |
| `correcciones-integrales` (1) | Usa el ingreso directo de chips, que ya no existe |
| `cortesia-transaccion`, `spot-cierre`, `usuarios-integridad` | Sus tablas de ensayo no tienen todas las columnas actuales |
| `contingencia.pg` (1) | Usa un perfil que la regla vigente no admite |
| Las dos de contingencia con `--maestro` | Sus datos usan una columna de moneda que no existe en la tabla real |

### Sin ejecutar en esta consolidación

Emisión real con NubeFact, generación de PDF con Chrome, conexión TLS de la custodia y las pruebas de `rectificaciones-hotfix`, `reversion-pago-borrador` y `banco-demo` con PostgreSQL. El instalador para AWS se simuló, pero no se ejecutó en Windows.

## Prueba funcional antes de publicar

En DEMO, con un usuario de cada perfil:

1. Entrar y elegir sede. Una sede ajena no debe aparecer.
2. Emitir un certificado con boleta, uno con factura y uno con chip. Pulsar **Ir a Inicio**.
3. Dejar un borrador, volver y continuarlo.
4. Emitir por esquela y comprobar que el original queda reemplazado, sin anulación ni nota de crédito.
5. Vender chips, revisar el Kardex y exportar.
6. Recibir en el almacén central, distribuir y consolidar en la sede.
7. Solicitar, aprobar y ejecutar una anulación y una nota de crédito.
8. Rectificar y duplicar un certificado.
9. Revisar la caja del día y el reporte en Excel.

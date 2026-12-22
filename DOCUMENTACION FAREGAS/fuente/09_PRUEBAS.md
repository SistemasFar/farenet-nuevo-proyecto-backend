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

Con la migración 021, que hace del almacén central el único origen de stock.

| Grupo | Aprobadas | Fallidas | Omitidas |
|---|---|---|---|
| Backend general | 459 | 1 | 29 |
| Frontend | 897 | 4 | 0 |

| Suite con PostgreSQL 17 | Resultado |
|---|---|
| **Stock solo desde el almacén central** | 17 de 17 |
| Almacén central, API / asignación | 15 de 15 / 5 de 5 |
| Inventario de chips por sedes / físico | 11 de 11 / 1 de 1 |
| Correlativos: Kardex / flujo completo / permisos / reinicio | 32 de 32 / 10 de 10 / 11 de 11 / 6 de 6 |
| Certificación por esquela | 17 de 17 |
| Anulación de ventas | 6 de 6 |
| Correcciones integrales / de laboratorio | 14 de 14 / 7 de 7 |
| Contacto por sede | 12 de 12 |
| Alta de usuarios | 6 de 6 |
| Propietario sin documento | 1 de 1 |
| Contingencia, integración | 9 de 9 con migraciones |

Se ejecutaron con las migraciones una por una y con el SQL maestro.

### Qué comprueba la suite de stock

`faregas-stock-solo-central-pg17.test.js`, por HTTP y con SQL directo:

- Con 100 chips en el central, rechaza 101 y 999. Al recibir 30, quedan 70 en el central y 30 pendientes en la sede.
- Consolidar no aumenta el stock físico. Transferir descuenta la sede de origen. Vender sigue funcionando.
- Con el central en cero no hay recepciones.
- DG-22, DG-39 y DG-41, y correlativos, hojas y stickers, no comparten saldo. Rechaza números fuera del central.
- Diez personas a la vez no gastan el mismo saldo. Repetir una solicitud no registra otro movimiento. Un fallo a la mitad no deja rastro.
- Ni la cuenta de la aplicación ni el dueño de las tablas pueden insertar stock sin su salida del central.
- Encuentra una recepción de 999 chips sin origen, la revierte con autorización y conserva la auditoría.

### Las que fallan

Fallaban igual antes de estos cambios y no dependen del inventario. No se modificaron para que pasen.

| Prueba | Causa |
|---|---|
| Backend general: contingencia de laboratorio (1) | Necesita base de datos. Dentro del laboratorio pasa |
| Frontend: cortesía (2) | Esperan el número 0 y el reporte muestra "S/ 0.00" |
| Frontend: líneas de productos (1) | Espera 13 columnas y hay 15 |
| Frontend: sesión rechazada (1) | Espera otro texto en el mensaje |
| `perfiles-dashboard` (1) | El usuario de prueba reparte permisos que no tiene, y desde diciembre eso se rechaza |
| `cortesia-transaccion`, `spot-cierre`, `usuarios-integridad` | Sus tablas de ensayo no tienen todas las columnas actuales |
| `contingencia.pg` | Usa un perfil que la regla vigente no admite |
| Las dos de contingencia con `--maestro` | Sus datos usan una columna de moneda que no existe en la tabla real |

### Sin ejecutar

Emisión real con NubeFact, conexión TLS de la custodia y las pruebas de `rectificaciones-hotfix`, `reversion-pago-borrador` y `banco-demo` con PostgreSQL. El instalador para AWS se simuló con PowerShell 7, pero no se ejecutó en Windows.

## Prueba funcional antes de publicar

En DEMO, con un usuario de cada perfil:

1. Entrar y elegir sede. Una sede ajena no debe aparecer.
2. Emitir un certificado con boleta, uno con factura y uno con chip. Pulsar **Ir a Inicio**.
3. Dejar un borrador, volver y continuarlo.
4. Emitir por esquela y comprobar que el original queda reemplazado, sin anulación ni nota de crédito.
5. Vender chips, revisar el Kardex y exportar.
6. Recibir en el almacén central y distribuir a una sede. En la sede, comprobar que aparece sumado, intentar recibir más de lo disponible (no debe dejar) y consolidar.
7. Solicitar, aprobar y ejecutar una anulación y una nota de crédito.
8. Rectificar y duplicar un certificado.
9. Revisar la caja del día y el reporte en Excel.

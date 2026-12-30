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

## Venta de hojas y ciclos de numeración, 29/12/2026

Con la migración 023.

| Grupo | Aprobadas | Fallidas | Omitidas |
|---|---|---|---|
| Backend general | 475 | 0 | 41 |
| Frontend | 1014 | 0 | 0 |
| PostgreSQL 17, 26 suites `-pg17` | 277 | 0 | 0 |

Las omitidas necesitan una base y se ejecutan en el laboratorio. NubeFact se sustituyó en la red: no se emitió ningún comprobante, ni en DEMO.

- `faregas-venta-hojas-http-pg17`: permisos y sede, precio por lote, venta que cruza lotes, dos ventas simultáneas del mismo rango, caída del proveedor, cancelación, anulación con devolución, y los mismos totales en Dashboard, reporte y Excel.
- `faregas-correlativos-ciclos-http-pg17`: rangos repetidos y solapados, reinicio por código y de todos, bloqueos, concurrencia, números repetidos en otro ciclo y búsquedas del ciclo anterior.
- La 023 se aplicó dos veces, se verificó y se revirtió: la estructura vuelve a ser idéntica.
- El código anterior a esta versión funciona sobre una base con la 023, así que se puede revertir solo el código. Única diferencia: al inutilizar dos veces un número lo rechaza con un mensaje general.
- En el navegador, contra una base temporal: ingreso, talleres, venta, PDF comercial, Excel, anulación con devolución, reinicio, Dashboard, pantalla de celular, y COLINA sin hojas.

Las cinco suites antiguas que ya fallaban siguen igual. Ver [Las que fallan](#las-que-fallan).

## Correcciones integrales, 28/12/2026

- Frontend: 968 aprobadas y 4 fallidas, las mismas de antes.
- Backend: 451 aprobadas, 4 fallidas, las mismas de antes, y 34 omitidas que se ejecutan aparte con PostgreSQL.
- PostgreSQL 17: 23 suites completas. Fallan las mismas 5 de antes: `cortesia-transaccion`, `spot-cierre`, `perfiles-dashboard`, `usuarios-integridad` y `contingencia`.
- Suites nuevas: `anulados-fechas-http-pg17` (medianoche de Lima, estados e impresión), `jerarquia-perfiles-http-pg17` (escalada por API directa) y `precio-catalogo-pg17`.
- NubeFact, SUNAT, RENIEC y Decolecta se simularon. No se hizo ninguna consulta ni emisión real.

## Dueño principal solo con nombre, 28/12/2026

- Frontend: 950 aprobadas y 4 fallidas, las mismas de antes.
- PostgreSQL 17: `propietario-sin-documento-pg17` y `certificacion-esquela-http-pg17`, esta última con el dueño sin documento, completas.
- En el navegador, contra una base temporal y con NubeFact simulado, de principio a fin: GLP con boleta al dueño, GLP con boleta a un tercero y Conformidad con factura al dueño. Los tres certificados se emitieron con el dueño sin documento.

## Rediseño visual, 23/12/2026

| Grupo | Aprobadas | Fallidas |
|---|---|---|
| Backend general | 442 | 4 |
| Frontend | 946 | 4 |
| PostgreSQL 17, 17 suites completas | Todas | 0 |

Son las mismas fallas de antes. La suite nueva `panel-historico-pg17` comprueba que el panel muestra los certificados de todos los operadores, que el borrador nocturno cuenta en su día y que no se eliminan certificados con número.

En el navegador, contra una base temporal: 16 pantallas en cinco tamaños, ingreso real con usuario y clave, cambio de sede, ingreso del proveedor, recepción en sede, bloqueo sin saldo y 28 certificados históricos en tres páginas. El instalador se simuló: instala, se niega cuando debe, se recupera de una falla y revierte dejando los archivos idénticos.

## Actualización integral, 23/12/2026

Diseño nuevo, nombres de usuario, notificaciones y descarga del Kardex. Sin migraciones nuevas.

| Grupo | Aprobadas | Fallidas | Omitidas |
|---|---|---|---|
| Backend general | 442 | 4 | 30 |
| Frontend | 941 | 4 | 0 |
| PostgreSQL 17, 18 suites completas | 205 | 0 | 0 |
| PostgreSQL 17, 5 suites que ya fallaban | 6 | 22 | 0 |

Son las mismas fallas que con el código anterior a estos cambios, ejecutado en el mismo equipo. Las cinco suites son `cortesia-transaccion`, `spot-cierre`, `perfiles-dashboard`, `usuarios-integridad` y `contingencia.pg`.

En el navegador, contra una base temporal: 16 pantallas en cinco tamaños, sin desbordes; propietario en GLP y Conformidad, con facturación al dueño, a un tercero y con el documento vacío; ingreso al central, recepción en sede y su notificación; Kardex descargado y comparado con los movimientos; pago en efectivo. No se emitió ningún comprobante real.

## Resultado del 23/12/2026, primera parte

Con la corrección del propietario y Correlativos simplificado. Sin migraciones nuevas.

| Grupo | Aprobadas | Fallidas | Omitidas |
|---|---|---|---|
| Backend general | 442 | 4 | 30 |
| Frontend | 933 | 4 | 0 |
| Almacén central, API con PostgreSQL 17 | 18 | 0 | 0 |

Las que fallan son las mismas que fallaban con el código anterior, ejecutado en el mismo equipo. En el backend general, tres más que el 22/12 dependen de ese entorno. Las demás suites de correlativos, chips, esquela y propietario con PostgreSQL 17 pasan completas.

También se recorrió la aplicación en el navegador, contra una base temporal: propietario en GLP, Conformidad y GNV, facturación al dueño y a un tercero, recarga del borrador, copropietario anterior, ingreso al central, recepción en sede, rechazos por saldo y por permiso, y anulaciones. Una recepción y un ingreso anulados devolvieron el saldo y quedaron en el historial.

## Resultado del 22/12/2026

Con la migración 022, que agrega la rectificación de correlativos.

| Grupo | Aprobadas | Fallidas | Omitidas |
|---|---|---|---|
| Backend general | 462 | 1 | 30 |
| Frontend | 910 | 4 | 0 |

| Suite con PostgreSQL 17 | Resultado |
|---|---|
| **Rectificación de correlativos** | 21 de 21 |
| Stock solo desde el almacén central | 17 de 17 |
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

Se ejecutaron con las migraciones una por una y con el SQL maestro. NubeFact se simuló: ninguna prueba emite, anula ni acredita documentos reales. Las omitidas del backend general son las que necesitan PostgreSQL y se ejecutan en el laboratorio.

### Qué comprueba la suite de rectificación

`faregas-rectificacion-correlativos-pg17.test.js`, por HTTP, con la cuenta de la aplicación y revisando después las tablas:

| Caso | Resultado comprobado |
|---|---|
| Rango sin distribuir, en una sede y en varias | Los números cambian de lugar con movimientos nuevos. Hojas y stickers no se mueven |
| 1000 números, una parte del rango y distinta cantidad | Solo cambia lo pedido |
| Certificados con comprobante del día | Anulación total. El rango corregido entra solo al final |
| Comprobantes de días anteriores | Una sola nota de crédito por comprobante, aunque se repita, se corte o se procese a la vez |
| 60 certificados con comprobante | Lotes completos, sin repetir ninguno |
| Documentos ya anulados | Se reconocen y no se vuelven a tramitar |
| Error de NubeFact y respuesta perdida | Queda anotado, no completa, y el reintento continúa con la misma solicitud |
| Rangos superpuestos, números usados o de largo incorrecto | Rechazados sin dejar rastro |
| Sin permiso, sin una sede o sin permisos fiscales | Rechazado por el backend |
| Emisiones simultáneas | Ningún certificado sale con un número retirado |
| Corte a la mitad | Se retoma la misma solicitud |
| Después de cada caso | Kardex central y de sede cuadran con sus saldos, nada es negativo y ningún número se repite |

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

Emisión real con NubeFact, conexión TLS de la custodia y las pruebas de `rectificaciones-hotfix`, `reversion-pago-borrador` y `banco-demo` con PostgreSQL. El instalador para AWS se simuló con PowerShell 7.4 (25 comprobaciones), pero no se ejecutó en Windows Server.

## Prueba funcional antes de publicar

En DEMO, con un usuario de cada perfil:

1. Entrar y elegir sede. Una sede ajena no debe aparecer.
2. Emitir un certificado con boleta, uno con factura y uno con chip. Pulsar **Ir a Inicio**.
3. Dejar un borrador, volver y continuarlo.
4. Emitir por esquela y comprobar que el original queda reemplazado, sin anulación ni nota de crédito.
5. Vender chips, revisar el Kardex y exportar.
6. Chips: recibir en el almacén central y en una sede, intentar recibir más de lo disponible (no debe dejar) y consolidar. Correlativos: registrar un ingreso, recibir una parte en una sede y comprobar el saldo en los dos lugares.
7. Solicitar, aprobar y ejecutar una anulación y una nota de crédito.
8. Rectificar y duplicar un certificado.
9. Revisar la caja del día y el reporte en Excel.
10. Con un rango de prueba sin usar, abrir **Rectificar correlativos**, revisar la vista previa y confirmar. Comprobar el Kardex del central y de la sede.
11. Descargar un certificado, una boleta en PDF y XML, y un reporte. El nombre debe llevar el número o los filtros.

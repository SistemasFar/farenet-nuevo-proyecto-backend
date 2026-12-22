# Informe de pruebas

Se hicieron en local, con PostgreSQL 17.12 aislado. En AWS no se ejecutó nada. NubeFact se simuló.

## Sobre los archivos que se instalan (versión de AWS más este paquete)

| Suite | Resultado |
|---|---|
| Correcciones integrales por HTTP, con PDF real | 13 casos de 13 |
| Kardex y correlativos | 30 de 30 |
| Permisos de correlativos | 11 de 11 |
| Flujo cobro, comprobante y certificado | 9 de 9 |
| Anulación de ventas en DEMO | 6 de 6 |
| Versión instalada hoy en AWS, con el SQL 017 ya aplicado: flujo | 9 de 9 |
| Versión instalada hoy en AWS, con el SQL 017 ya aplicado: Kardex | 29 de 29 |

### Sede sin activar

- Se rectificaron certificados DG-22, DG-39 y DG-41 y se vendió un duplicado DG-41. Cada uno tomó el siguiente número del rango mixto, sin saltos, y la emisión siguiente continuó la misma secuencia.
- No se creó ningún saldo ni movimiento de material, y la sede siguió sin activar. Cada hoja y sticker usado quedó pendiente de conciliar.
- Dos rectificaciones a la vez recibieron números distintos.
- Si el siguiente número ya identifica a otro certificado, se detiene con un aviso y no consume nada.
- Con el rango agotado se bloquea con un aviso y el certificado sigue vigente. Un duplicado ya cobrado espera, sin volver a cobrar.

### Sede activada por DG

- Ejemplo de SURCO DG-39: 20 correlativos y 20 hojas, emisión con saldo 19 y 19, rectificación con saldo 18 y 18.
- Al activar la sede, el duplicado que esperaba número lo recibió de su DG, con su hoja.
- Nunca usa el rango mixto para reemplazar. Sin correlativos, sin hojas o sin la cantidad de hojas configurada, se detiene con un aviso y sin cobrar.

### Otros casos

- Conciliar material: con o sin descuento, una sola vez, con permiso y sin permitir un saldo negativo.
- El duplicado de Conformidad (DG-39) sigue sin venderse.
- Doble clic, dos usuarios a la vez, fallo de NubeFact y fallo del PDF: un solo cobro y un solo número.
- Un número reemplazado no puede volver a usarse. Lo impide la base, también con la versión anterior del sistema.
- Chips de 40 dígitos en ingreso, búsqueda, traslado, certificado, venta y reporte.

## Navegador

Se recorrieron en Edge, sin errores de página, las pantallas que se instalan. Son 7 recorridos: rectificar, buscar un número reemplazado, duplicado con cobro, correlativos, chips, reporte, y rectificar en una sede sin activar con la conciliación del material.

## Migración SQL 017

Se comparó la base completa antes y después, con certificados, pagos, rangos, reservas y movimientos cargados.

| Lo que pediste confirmar | Resultado |
|---|---|
| Solo objetos de FAREGAS | Sí. Todo lo creado o cambiado empieza con `fg_`, o es un índice o restricción de esas tablas. |
| Transaccional | Sí. Con un error provocado al final no quedó ningún rastro. |
| Conserva certificados, rangos, recepciones, pagos y movimientos | Sí. De 106 tablas, 105 quedaron idénticas. La otra es `fg_permiso`: cambia el texto de un permiso. |
| No altera numeración ni saldos | Sí. La migración compara los datos por su cuenta y se cancela si algo cambia. |
| No activa sedes | Sí. |
| Validaciones previas y posteriores de solo lectura | Sí: 13 controles antes y 10 después. Ninguna modificó la base. |
| Permisos mínimos | Sí. La cuenta de la aplicación puede leer y agregar reemplazos, pero no modificarlos ni borrarlos. En el material pendiente solo puede completar la conciliación. No se cambió ningún permiso de perfil. |
| No afecta a FARENET ni FARECOM | Sí. Ninguna tabla, función ni cuenta ajena cambió. |
| Se puede repetir | Sí. La segunda ejecución no cambió nada. |

## Instalador

Se ensayó sobre una copia de `C:\FAREGAS`, con un arranque equivalente a la tarea programada:

- Se niega a instalar sin el SQL 017, sin autorización, dos veces o con un archivo desconocido.
- Si FAREGAS no arranca, restaura la versión anterior y la inicia.
- Con un certificado reemplazado, `Revertir` se niega y no cambia nada.
- `Recuperar` repuso 4 archivos dañados o borrados, inició FAREGAS y conservó el reemplazo.
- Sin reemplazos, `Revertir` deja los archivos idénticos a como estaban.
- Otro proceso Node abierto a la vez siguió funcionando.

## Pruebas que fallan: comparación antes y después

Se ejecutaron las dos versiones en carpetas separadas, con los mismos paquetes, la misma configuración y sin credenciales.

| | Antes del parche | Después del parche |
|---|---|---|
| Servidor | 452 pruebas: 429 pasan, 4 fallan, 19 se omiten | 453 pruebas: 429 pasan, 4 fallan, 20 se omiten |
| Pantallas | 809 pruebas: 804 pasan, 5 fallan | 839 pruebas: 834 pasan, 5 fallan |
| Archivo que no se ejecuta | 1 | El mismo |

Las que fallan son las mismas en las dos versiones. Las omitidas necesitan una base de laboratorio; las de este trabajo se ejecutaron aparte y están en la primera tabla. Los totales del servidor no coinciden con los 461 del informe anterior porque aquellos salieron de otra configuración.

### Servidor

El informe anterior nombraba 3. En esta comparación aparece una cuarta, que necesita una base propia. Las cuatro fallan por falta de configuración de laboratorio, no por el código.

| Prueba | Mensaje | Con la configuración de laboratorio |
|---|---|---|
| `faregas-cambio-contrasena.test.js` (archivo completo) | `JWT_SECRET_FAREGAS missing in env` | Pasan sus 18 pruebas, antes y después |
| `faregas-usuarios-password-individual`: "alta manual guarda el hash exacto y permite iniciar sesión con la contraseña introducida" | Falta `FAREGAS_CREDENTIAL_VAULT_KEY` | Pasa, antes y después |
| `faregas-usuarios-password-individual`: "cambio individual guarda bcrypt, invalida la clave anterior y revoca sesiones en la misma transacción" | Falta `FAREGAS_CREDENTIAL_VAULT_KEY` | Pasa, antes y después |
| `faregas-contingencia-integracion-lab`: "Suite de integración, contingencia NubeFact en laboratorio aislado" | `PostgreSQL no está habilitado o configurado` | Pasan sus 9 pruebas, antes y después |

### Pantallas

| Prueba | Qué esperaba y qué recibió | Causa |
|---|---|---|
| `api.faregas-session`: "no convierte un rechazo de sesión en acceso permitido" | Esperaba "Sesión expirada o no autenticada. Vuelva a iniciar sesión." y recibió "Sesión FAREGAS expirada." | Compara un texto antiguo. Ver el punto siguiente. |
| `faregas-reestructuracion-4hojas`, caso 5 | 13 columnas en "Líneas de productos" y hay 15 | Las dos columnas ya existían antes de este parche. |
| `pago-cortesia-taller`, caso 6 | El número 0 y recibió el texto "S/ 0.00" | El reporte muestra las cortesías como texto. |
| `pago-cortesia-taller`, caso 7 | El número 0 y recibió el texto "S/ 0.00" | La misma. |
| `pago-spot-detracciones`, caso 2 | Aceptar S/ 1,109.00 por una factura al contado de S/ 1,260.00 con detracción, y pide el total | El sistema descuenta la detracción solo a crédito. El archivo no cambió. |

### Inicio de sesión

No hay un fallo de acceso. La prueba envía un token vencido, el servidor responde 401 y el sistema **sí rechaza la sesión**. Solo difiere la frase: ahora se muestra la que envía el servidor.

La pantalla cierra la sesión según el código de respuesta, no según la frase. Se comprobó aparte, en las dos versiones, que un token vencido (401) y uno bloqueado (403) se rechazan con su código. Las pruebas de contraseña, inicio de sesión y cierre de sesiones del servidor pasan completas con claves de laboratorio. Los archivos `api.ts` y `App.tsx` no son parte de este parche.

### El archivo que no se ejecuta

`scripts/publicar-contrasenas-faregas.test.cjs` está escrito para el ejecutor de Node, no para el de las pantallas, que informa "No test suite found". Con `node --test` pasan sus 5 pruebas, antes y después.

## Pruebas existentes que se modificaron

Se cambiaron porque la regla cambió a pedido, no para ocultar fallos:

- Correcciones integrales: los casos que esperaban un bloqueo en las sedes sin activar ahora comprueban que sí rectifican y duplican.
- Duplicados en DEMO compartido: simula la entrega del número nuevo. Antes esperaba que el duplicado conservara el número.
- Historial de correlativos: la lista de reemplazados se consulta en su propia ruta para incluir las sedes sin activar.
- Kardex: dos resultados, por la regla de anular o archivar rangos.
- `faregas-rectificaciones-hotfix`: se anotó que comprueba la regla anterior. Sigue omitida sin su laboratorio.

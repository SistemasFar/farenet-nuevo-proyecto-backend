# Los 14 fallos existían antes del Kardex

## Cómo se comprobó

Se prepararon dos copias aparte, sin tocar el proyecto, y se ejecutaron las mismas suites en las tres versiones:

1. **Commit base:** lo que hay en Git (backend `106f40a`, frontend `f36e583`), sin ningún cambio local.
2. **Sin Kardex:** el commit base más los cambios locales que ya existían antes de este trabajo. Una búsqueda confirmó que no contiene código del Kardex.
3. **Actual:** con el Kardex y los permisos nuevos.

| Suite | Commit base | Sin Kardex | Actual |
|---|---|---|---|
| Backend general | 4 fallan de 408 | 4 fallan de 448 | 4 fallan de 452 |
| Frontend | 5 fallan de 753 | 5 fallan de 755 | 5 fallan de 805 |
| Backend con PostgreSQL | 4 de los 5 fallan; el quinto aún no existía (allí falla además la prueba de caja, porque necesita un SQL que no está en Git) | los mismos 5 | los mismos 5 |

Los nombres de las pruebas que fallan coinciden en las tres versiones. Salidas completas en `evidencia/fallos-previos/`.

## Causa de cada uno

### Backend general (4)

| Prueba | Causa |
|---|---|
| Archivo `faregas-cambio-contrasena.test.js` | Falta la variable `JWT_SECRET_FAREGAS` en el entorno de pruebas |
| Alta manual guarda el hash exacto… | Falta `FAREGAS_CREDENTIAL_VAULT_KEY` |
| Cambio individual guarda bcrypt… | Falta `FAREGAS_CREDENTIAL_VAULT_KEY` |
| Contingencia NubeFact en laboratorio aislado | Necesita una base de datos que esta suite no levanta |

Las tres primeras se repitieron con claves ficticias de prueba: pasan 21 de 21, sin Kardex y con él. No son defectos del sistema.

### Backend con PostgreSQL (5)

| Prueba | Causa |
|---|---|
| Cierre fiscal de inventario | Su base de prueba no crea la tabla `fg_operacion_detalle_chip` |
| Cortesía con PostgreSQL real | Su base de prueba no crea la tabla `moneda` |
| Productos fiscales y SPOT | Su base de prueba no crea la tabla `moneda` |
| Crear y editar perfiles | Espera un PostgreSQL en el puerto 55439, que no está levantado |
| Cuentas y perfiles | Espera un PostgreSQL en el puerto 55439, que no está levantado |

### Frontend (5)

| Prueba | Qué espera y qué recibe |
|---|---|
| Líneas de productos del reporte | Espera 13 columnas; el reporte tiene 15 |
| Cortesía, hoja Datos | Espera el número 0 y recibe el texto "S/ 0.00" |
| Cortesía, hoja Consolidado | Igual que la anterior |
| Detracción en factura de S/ 1,260 | Espera que no haya error y recibe "El pago debe completar S/ 1260.00…" |
| Rechazo de sesión | Espera "Sesión expirada o no autenticada…" y recibe "Sesión FAREGAS expirada." |

No pertenecen a Correlativos y no las modifiqué. La de detracción conviene revisarla aparte: no confirmé si lo desactualizado es la prueba o el cálculo.

## Otras dos observaciones

- **Una prueba intermitente:** "separa caja y fiscal, limita reintegros…" falló una vez en la copia **sin Kardex** y pasó en las otras tres. En la versión actual pasó las cuatro veces. Registra un cobro y enseguida un reintegro, y compara la hora de la base con la de Node; la explicación más probable es una diferencia de milisegundos.
- **Un archivo que no carga:** `publicar-contrasenas-faregas.test.cjs` no es una prueba de vitest. Tampoco cargaba antes. Está en una carpeta que Git ignora, por eso no figura en las copias y los totales difieren de la medición inicial (759).

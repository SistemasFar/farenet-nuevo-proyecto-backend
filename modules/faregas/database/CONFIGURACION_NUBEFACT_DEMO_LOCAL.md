# Configuración local de NubeFact DEMO para FAREGAS

## Diagnóstico

El backend resuelve sede y emisor en `fg_planta` y `fg_empresa`, lee la fila activa de `fg_empresa_facturador` para NubeFact y el entorno solicitado, y usa su `credencial_clave` para localizar las variables. Comprueba que el RUC de la credencial sea válido y coincida con el emisor de la base. El modo estricto exige HTTPS en `api.nubefact.com`, desautoriza credenciales compartidas y verifica en PostgreSQL el resultado de `current_database()`. Usar un alias cambia el emisor fiscal en DEMO. El perfil nuevo deja el alias vacío para FAREGAS.

El motor V2 comprueba una serie NUBEFACT, activa, autogenerada y del entorno DEMO para el emisor, la sede y el tipo de documento. El preflight inspecciona el esquema, incluido el estado `PENDIENTE_SUNAT`. La consulta de la serie prevista no reserva numeración. La emisión reserva su correlativo con bloqueo y consulta al proveedor antes de enviar si se requiere verificar disponibilidad. Una respuesta incierta se contrasta con una consulta del mismo documento. El flujo conserva la referencia para conciliación y evita emitir si el documento ya existe o si no puede verificar disponibilidad.

El certificado se finaliza cuando el comprobante cumple la política de documento operable. En DEMO una generación confirmada por NubeFact puede quedar en `PENDIENTE_SUNAT` y permitir la emisión del certificado si tiene identidad, hash y artefacto. Un timeout o una respuesta ambigua no constituyen esa confirmación.

## Cuatro bloqueos

| Bloqueo | Qué valida el código | Situación del laboratorio |
|---|---|---|
| Credenciales | Sin modo estricto, la clave FAREGAS usa `NUBEFACT_FAREGAS_DEMO_API_URL`, `NUBEFACT_FAREGAS_DEMO_TOKEN` y `NUBEFACT_FAREGAS_DEMO_RUC`. En modo estricto usa `FAREGAS_NUBEFACT_DEMO_FAREGAS_API_URL`, `FAREGAS_NUBEFACT_DEMO_FAREGAS_TOKEN` y `FAREGAS_NUBEFACT_DEMO_FAREGAS_RUC`. | Las tres claves estrictas quedan vacías. El propietario completa los valores de la cuenta propia y verifica la coincidencia del RUC con `fg_empresa` de QA. La clave DEMO activa en `fg_empresa_facturador` debe ser `FAREGAS`. |
| Detracción | `PENDIENTE` bloquea el preflight del comprobante. `APLICA` y `NO_APLICA` registran la decisión para el flujo. La clasificación SPOT de cada concepto, el comprobante, el importe y los datos del emisor determinan el tratamiento tributario. | El perfil queda en `PENDIENTE`. Contabilidad debe confirmar la decisión y las condiciones del caso sintético. |
| Motor V2 | `NUBEFACT_CORRELATIVOS_V2_ENABLED=true` es obligatorio en modo estricto. También hacen falta el esquema fiscal compatible y las series DEMO activas de QA. | La bandera está configurada. No se verificaron datos de series en una base QA y no se asignó ningún número. |
| Activación | `NUBEFACT_ENABLED=true` y `FAREGAS_NUBEFACT_DEMO_AUTORIZADO=true` son ambos necesarios. | Quedan en `false`. El validador y la política estricta tienen requisitos incompatibles. |

## Variables del perfil preparado

| Variables | Valor esperado para una emisión DEMO autorizada | Estado |
|---|---|---|
| `APP_ENV_FILE` | `.env.faregas-demo.local` | Selección explícita desde la raíz del backend. El comando existente `npm run start:demo` selecciona `.env.demo`. |
| `APP_DATABASE_ENVIRONMENT`, `NUBEFACT_ENVIRONMENT` | `DEMO`, `DEMO` | En plantilla. |
| `DB_NAME`, `FAREGAS_NUBEFACT_DEMO_DATABASE` | Mismo nombre aislado y verificado, previsto `faregas_demo_qa` | En plantilla. `config/environment-validator.js` exige `farenet_demo` y `faregas-nubefact-demo.policy.js` sólo admite `faregas_demo` o `faregas_demo_*`. |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `JWT_SECRET_FAREGAS` | Valores de laboratorio y JWT independiente | Vacías. |
| `HOST`, `PORT` | `127.0.0.1`, `3001` o un puerto local libre | Valores de la plantilla. |
| `FAREGAS_NUBEFACT_DEMO_ONLY`, `FAREGAS_NUBEFACT_DEMO_AUTORIZADO` | `true`, `true` tras autorización | `true`, `false`. |
| `NUBEFACT_ENABLED`, `NUBEFACT_SIMULATION_ENABLED` | `true`, `false` | Ambas en `false`. La simulación previa se realiza con pruebas y proveedor simulado. |
| `NUBEFACT_ENVIAR_SUNAT`, `NUBEFACT_ENVIAR_CLIENTE`, `NUBEFACT_PRODUCTION_CONFIRMED` | Todas en `false` | Configuradas así. El arranque actual exige `NUBEFACT_ENVIAR_SUNAT=true` en DEMO y el adaptador envía el valor al proveedor como `enviar_automaticamente_a_la_sunat`. |
| `NUBEFACT_ALLOW_GLOBAL_FALLBACK`, `NUBEFACT_ALLOW_LEGACY_CREDENTIAL_KEYS` | `false` | Configuradas así. |
| `NUBEFACT_FAREGAS_DEMO_CREDENTIAL_ALIAS` | Vacía | Verificar también que el proceso no herede un alias para el emisor. |
| `NUBEFACT_DETRACCION_DECISION` | `APLICA` o `NO_APLICA` según la decisión de Contabilidad | `PENDIENTE`. |
| `NUBEFACT_CORRELATIVOS_V2_ENABLED` | `true` | En plantilla. |
| `FAREGAS_NUBEFACT_DEMO_FAREGAS_API_URL`, `FAREGAS_NUBEFACT_DEMO_FAREGAS_TOKEN`, `FAREGAS_NUBEFACT_DEMO_FAREGAS_RUC` | URL HTTPS, token y RUC propios de FAREGAS DEMO | Vacías. |
| Reconciliación, notas automáticas, cron y contingencia | Mantener los valores inactivos del perfil para la primera prueba | En plantilla. |

`config/env-loader.js` resuelve `APP_ENV_FILE` a partir de la raíz del backend y llama a dotenv sin sobrescribir variables heredadas. Seleccione una consola limpia y revise los nombres de variables heredadas antes de arrancar. El modo de prueba de Node omite esa carga automática. Mantenga los secretos sólo en el archivo ignorado `.env.faregas-demo.local`.

## Base aislada y corrección mínima pendiente

La configuración por defecto referencia `inspeccion`. El perfil existente `.env.demo` referencia otra base en un host no local y contiene entradas de otra empresa. Su existencia, aislamiento y series no quedaron acreditados. Hay un PostgreSQL local de un laboratorio de importación distinto que no se utilizó. El perfil nuevo carece de conexión configurada. No se ejecutaron DDL, migraciones ni emisiones.

El candidato de corrección afecta a `config/environment-validator.js`. Se propone alinear su rama DEMO estricta con la política FAREGAS existente, exigir coincidencia entre `DB_NAME` y `FAREGAS_NUBEFACT_DEMO_DATABASE` dentro de la familia autorizada, y exigir envío a SUNAT y clientes desactivado. Las demás ramas conservarían su comportamiento. La comprobación de `current_database()` seguiría activa. El riesgo principal es admitir una conexión no aislada si se valida sólo una etiqueta. Las pruebas deben comprobar también el nombre entregado por PostgreSQL, credenciales de otra empresa y ausencia de envío. La corrección funcional y cualquier DDL requieren aprobación previa.

## Habilitación después de la aprobación

1. Aprobar la corrección del arranque. Luego validar una base QA independiente con un rol dedicado y comprobar su identidad de conexión, el esquema, el emisor, la sede y las series DEMO. Si no existe la base, autorizar explícitamente su creación y las migraciones FAREGAS necesarias. Preparar datos sintéticos y series reservadas de la cuenta nueva.
2. Abrir `.env.faregas-demo.local` localmente. El propietario completa conexión de QA, JWT y las tres credenciales de FAREGAS DEMO. Contabilidad confirma la decisión de detracción para el caso. Mantener desactivados SUNAT, correo y procesos automáticos.
3. Una vez superado el preflight aislado y obtenida autorización expresa para una emisión, fijar `NUBEFACT_ENABLED=true` y `FAREGAS_NUBEFACT_DEMO_AUTORIZADO=true` sólo en ese perfil. Abrir PowerShell en la raíz del backend y arrancar con el perfil seleccionado.

   ```powershell
   $env:APP_ENV_FILE = '.env.faregas-demo.local'
   node app.js
   ```

4. Usar el frontend de laboratorio apuntando a ese backend. Preparar un certificado sintético, verificar sede, emisor, entorno, serie y vista previa tributaria antes del clic de emisión. Tras emitir, verificar número, estado y PDF. Si la respuesta es incierta, consultar el mismo comprobante antes de reintentar.

## Pruebas realizadas

Se ejecutó `node --test` bajo `NODE_ENV=test`, `FAREGAS_DB_ENABLED=false`, `NUBEFACT_ENABLED=false` y `FAREGAS_BANCO_QA_PG=0` con estos archivos en `modules/faregas/tests`:

- `faregas-banco-demo.test.js`
- `faregas-facturacion-nubefact-deshabilitado.test.js`
- `faregas-nubefact-correlativo-guard.test.js`
- `faregas-series-dms.service.test.js`
- `faregas-detracciones.test.js`
- `faregas-detracciones-integracion-mock.test.js`
- `faregas-nubefact-cron.service.test.js`

Resultado: 58 aprobadas, cero fallos y una omitida, correspondiente a la prueba que inicializa PostgreSQL de laboratorio. Se verificaron además cuatro casos directos del conflicto de arranque y política estricta, con datos sintéticos y sin conexiones. Las pruebas de proveedor utilizaron respuestas simuladas. No se enviaron solicitudes reales a NubeFact o SUNAT.


# Instalación local desde cero

Con esta guía se levanta FAREGAS en una PC vacía usando solo los dos repositorios.

## 1. Programas necesarios

| Programa | Versión | Para qué |
|---|---|---|
| Node.js | 22 | Backend y frontend |
| PostgreSQL | 17, con pgAdmin | Base de datos |
| Git | Actual | Código |
| Chrome o Edge | Actual | Generar PDF. Si no lo encuentra, indique la ruta en `CHROME_BIN` |

## 2. Código

Coloque `farenetBackend` y `farenetFrontend` en la misma carpeta, ambos en la rama `test_final`. En cada uno ejecute:

```
npm ci
```

## 3. Base de datos

Siga [SQL/README_SQL.md](../SQL/README_SQL.md). Al terminar tendrá la base, los catálogos, la cuenta `faregas_app_user`, una sede y el primer administrador.

Configuración de PostgreSQL:

- La codificación debe ser UTF8. La extensión `btree_gist` viene incluida y el maestro la activa.
- El backend abre hasta 10 conexiones y espera 10 segundos por cada una. `faregas_app_user` admite 50.
- No use `postgres` ni el dueño de las tablas en el `.env`. La cuenta de la aplicación solo puede escribir en `fg_*`, y eso protege a FARENET.
- En RDS la conexión debe ir cifrada. `PGSSLMODE` controla ese comportamiento.

## 4. Variables del backend

Cree `farenetBackend\.env`. Git lo ignora. **Nunca lo suba ni lo copie a un documento.**

```
NODE_ENV=development
HOST=127.0.0.1
PORT=3000

DB_HOST=127.0.0.1
DB_PORT=5432
DB_NAME=faregas_local
DB_USER=faregas_app_user
DB_PASSWORD=<contraseña de faregas_app_user>

JWT_SECRET_FAREGAS=<texto aleatorio largo>
FAREGAS_CREDENTIAL_VAULT_KEY=<64 caracteres hexadecimales>

FAREGAS_CRON_ENABLED=false
NUBEFACT_ENABLED=false
```

Genere los dos secretos con este comando, uno para cada variable:

```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

`FAREGAS_CREDENTIAL_VAULT_KEY` cifra las credenciales guardadas. Si se pierde, no se pueden recuperar.

### Todas las variables

| Variable | Para qué sirve |
|---|---|
| **Servidor** | |
| `APP_ENV_FILE` | Usa otro archivo en lugar de `.env` |
| `NODE_ENV` | `production` activa las protecciones de producción. `test` no lee el `.env` |
| `APP_DATABASE_ENVIRONMENT` | `DESARROLLO`, `DEMO` o `PRODUCCION`. Debe coincidir con `NUBEFACT_ENVIRONMENT` |
| `HOST`, `PORT` | Dirección y puerto. Por defecto 127.0.0.1 y 3000 |
| `FRONTEND_DIR` | Carpeta del frontend compilado |
| `FAREGAS_DB_ENABLED` | `false` arranca sin base, para probar la instalación |
| `CHROME_BIN`, `PUPPETEER_EXECUTABLE_PATH`, `FAREGAS_CHROME_NO_SANDBOX` | Navegador que genera los PDF |
| **Base de datos** | |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `PGSSLMODE` | Conexión |
| **Seguridad** | |
| `JWT_SECRET_FAREGAS` | Firma las sesiones. Cambiarla cierra todas |
| `FAREGAS_CREDENTIAL_VAULT_KEY`, `FAREGAS_CREDENTIAL_VAULT_RECOVERY_V2`, `FAREGAS_CREDENTIAL_VAULT_V1_INMUTABLE` | Custodia cifrada de credenciales |
| `FAREGAS_CUSTODIA_V2_REVELAR_SESION_USUARIOS`, `FAREGAS_PASSWORD_PROPIA_5_USUARIOS` | Usuarios con excepciones autorizadas, separados por comas |
| `FAREGAS_MIN_PASSWORD_LENGTH` | Longitud mínima fuera de producción. En producción son 12 |
| `AUTH_DISABLED` | Solo desarrollo. En producción impide arrancar |
| **Tareas automáticas** | |
| `FAREGAS_CRON_ENABLED`, `FAREGAS_NOTAS_CREDITO_CRON_DEMO_ENABLED` | Ver [Arquitectura](01_ARQUITECTURA.md#tareas-automáticas) |
| **NubeFact** | |
| `NUBEFACT_ENABLED`, `NUBEFACT_ENVIRONMENT`, `NUBEFACT_SIMULATION_ENABLED` | Activación, ambiente (`DEMO` o `PRODUCCION`) y simulador local |
| `NUBEFACT_<EMPRESA>_<AMBIENTE>_API_URL`, `_TOKEN`, `_RUC` | Credenciales por empresa y ambiente |
| `NUBEFACT_CORRELATIVOS_V2_ENABLED` | Series propias por sede y ambiente |
| `NUBEFACT_DETRACCION_DECISION` | `POR_OPERACION`, `APLICA` o `NO_APLICA` |
| `NUBEFACT_PRODUCTION_CONFIRMED`, `NUBEFACT_ENVIAR_SUNAT`, `NUBEFACT_ENVIAR_CLIENTE` | Confirmación de producción y envíos automáticos |
| `NUBEFACT_RECONCILIATION_ENABLED`, `NUBEFACT_NOTAS_RECONCILIATION_ENABLED`, `NUBEFACT_NOTAS_AUTO_EMISSION_ENABLED` | Tareas fiscales |
| `NUBEFACT_TIMEOUT_MS`, `NUBEFACT_MAX_ATTEMPTS`, `NUBEFACT_RETRY_LOCK_MS`, `NUBEFACT_RECONCILIATION_RETRY_MS`, `NUBEFACT_NOTAS_WORKER_BATCH_SIZE`, `NUBEFACT_NOTAS_WORKER_LEASE_MS` | Tiempos y reintentos |
| `NUBEFACT_API_URL`, `NUBEFACT_TOKEN`, `NUBEFACT_ALLOW_GLOBAL_FALLBACK`, `NUBEFACT_ALLOW_LEGACY_CREDENTIAL_KEYS`, `NUBEFACT_FAREGAS_DEMO_CREDENTIAL_ALIAS`, `NUBEFACT_ENTORNO` | Compatibilidad con configuraciones antiguas. No usar en instalaciones nuevas |
| `FAREGAS_NUBEFACT_DEMO_ONLY`, `FAREGAS_NUBEFACT_DEMO_COMPARTIDO`, `FAREGAS_NUBEFACT_DEMO_AUTORIZADO`, `FAREGAS_NUBEFACT_DEMO_DATABASE`, `FAREGAS_DEMO_EMPRESAS_AUTORIZADAS`, `FAREGAS_DEMO_SEDES_JSON` | Modo DEMO. Ver [Facturación](05_FACTURACION_Y_CAJA.md#modo-demo) |
| **Reglas de negocio** | |
| `FAREGAS_TARIFA_DEFAULT`, `FAREGAS_TARIFA_<TIPO>` | Tarifa de respaldo |
| `FAREGAS_SPOT_UMBRAL_COMERCIAL` | Límite para evaluar detracciones |
| `FAREGAS_REPRESENTACION_DIRECCION` | Dirección en los comprobantes |
| `FAREGAS_HABILITAR_ANULACION_TECNICA`, `FAREGAS_HABILITAR_RECTIFICACION_OFICIAL`, `FAREGAS_ANULACION_AUTOMATICA_ENABLED`, `FAREGAS_ANULACION_AUTOMATICA_PRODUCCION_AUTORIZADA`, `FAREGAS_TIPOS_ANULACION_LOCAL`, `FAREGAS_PERMITIR_ANULACION_LOCAL_TODOS` | Habilitan anulaciones y rectificaciones según el ambiente |
| `FAREGAS_CONTINGENCIA_*` | Regularización de comprobantes en contingencia. No se activa en producción |
| **Otros** | |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_SECURE` y sus variantes `FAREGAS_SMTP_*` | Correo |
| `API_DNI_TOKEN` | Clave de Decolecta para consultar DNI y RUC. Solo en el servidor. Sin ella, los datos se escriben a mano |
| `API_DNI_PROVEEDOR`, `API_DNI_URL`, `API_DNI_FARENET_TOKEN` | Con `FARENET`, la dirección de su API y su clave, usa la misma consulta que Web Tablet. Sin ellas se usa Decolecta |
| `FAREGAS_COMPROBANTES_STORAGE_PATH`, `FAREGAS_FORMATOS_STORAGE_PATH`, `FAREGAS_RECTIFICACION_PDF_PATH` | Carpetas de archivos |

Hay ejemplos sin credenciales en `modules/faregas/database/faregas-demo.env.example` y `faregas-aws.env.example`.

## 5. Variables del frontend

Copie `.env.example` a `.env`. Todo lo que empieza con `VITE_` queda visible en el navegador, así que **no ponga secretos**.

| Variable | Para qué sirve |
|---|---|
| `VITE_API_URL` | Dirección de la API. `/api` en local y en AWS |
| `VITE_FARENET_LEGACY_ROUTES_ENABLED` | `false` oculta las pantallas de FARENET |
| `VITE_FAREGAS_MIN_PASSWORD_LENGTH` | Mínimo que valida el formulario |
| `VITE_NOTA_CREDITO_SIN_PLAZO_24H`, `VITE_FAREGAS_SIMULAR_NC_DG_41_000444` | Solo para probar. No activar al compilar para AWS |

## 6. Arrancar

En dos terminales:

```
cd farenetBackend
npm run dev

cd farenetFrontend
npm run dev
```

1. `http://127.0.0.1:3000/api/health` debe responder `online`, y `/api/ready`, `ready`.
2. Abra `http://localhost:5173`, entre con el administrador y elija la sede.
3. Registre en Configuración empresas, sedes, tarifas, productos, series y correlativos.

Para probar como en AWS, con un solo servidor: `npm run build` en el frontend y `npm start` en el backend. El sistema queda en `http://127.0.0.1:3000`.

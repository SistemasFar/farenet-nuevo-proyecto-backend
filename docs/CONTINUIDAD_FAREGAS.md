# Continuidad de FAREGAS

Guía para retomar el proyecto solo con estos repositorios. Complementa a [FAREGAS_TECNICO.md](FAREGAS_TECNICO.md), que describe la
arquitectura al 11/12/2026. Aquí está lo que se añadió después y cómo reproducirlo.

## Repositorios

| | Carpeta en la PC | Rama |
|---|---|---|
| Backend | `farenet nuevo proyecto\farenetBackend` | `test_final` |
| Frontend | `farenet nuevo proyecto\farenetFrontend` | `test_final` |

La consolidación del 22/12/2026 empieza en los commits `b060048` (backend) y `7e2658c` (frontend). Ese código es el del paquete
`FAREGAS_CONTACTOS_ALMACEN_CENTRAL_CONFORMIDAD_FINAL` (SHA-256 `270CD2D9…`), el último que se reportó instalado en AWS:

- Los 28 archivos de backend y SQL del paquete tienen el mismo contenido que el repositorio.
- Al compilar el frontend desde el commit se obtienen los 58 archivos del paquete. Solo `web.config` cambia, en el fin de línea.

## Qué se añadió después del 11/12

| Área | Dónde empezar a leer (backend, `modules/faregas/services/`) |
|---|---|
| Certificación por esquela | `faregas-certificado-esquela.service.js` |
| Rectificación y duplicado con número nuevo | `faregas-certificado-reemplazo.service.js` |
| Correlativos, hojas, stickers, kardex y alertas | `faregas-correlativos-kardex`, `-consultas`, `-alertas`, `-reinicio` |
| Almacén central de chips y de correlativos | `faregas-almacen-central.service.js`, `faregas-chips.service.js` |
| Corrección de pagos en borrador y devoluciones | `faregas-pagos.service.js` |
| Contacto por sede en los comprobantes | `faregas-config.service.js`, `faregas-facturacion-snapshot.service.js` |
| Permisos y perfiles | `faregas-usuarios.service.js`, `faregas-permisos-sensibles.constants.js` |
| DEMO compartido de NubeFact | `faregas-nubefact-demo.policy.js`, `middlewares/faregas-demo-compartido.middleware.js` |

En el frontend, las pantallas están en `src/modules/faregas/views/` y el diseño común en los cuatro `src/modules/faregas/faregas-*.css`.

## Migraciones

Están en `modules/faregas/database/migrations/`. El esquema inicial es `database/MIGRACION_SCRIPT.sql`. Orden de instalación:

| Migración | Para qué | En AWS |
|---|---|---|
| `013_…_minima_fase1` y `fase2_online` | Cuentas bancarias propias | Instalada, según los reportes |
| `015_…_caja` | Confirmación y devolución de caja | Instalada, según los reportes |
| `016_fg_kardex_correlativos` | Correlativos por sede y kardex | Instalada, según los reportes |
| `017_fg_reemplazos_archivo_chips` | Reemplazos y chips de 40 dígitos | Instalada, según los reportes |
| `018_fg_chip_inventario_pendiente` | Chips recibidos por consolidar | Instalada, según los reportes |
| `019_fg_certificacion_esquela` | Certificación por esquela | Instalada, según los reportes |
| `020_fg_almacen_central` | Almacén central | Instalada, según los reportes |

La 016, 017, 019 y 020 traen además `_previa`, `_verificacion` y `_reversion`. La 018 no tiene esos archivos.

No instalar `013_fg_cuenta_bancaria.sql` ni `014_fg_independencia_pagos.sql`: son la variante completa que la auditoría desaconsejó para la
base compartida. `013_alta_y_rotacion_…_plantilla.sql` es una plantilla de operación, no una migración.

## Pruebas

Nunca use la base del `.env`. Las pruebas de base de datos crean su propio PostgreSQL 17 temporal.

```
# Backend
npm ci
npm run test:all
node modules/faregas/tests/laboratorio/ejecutar-pruebas-pg17.cjs "C:\ruta\PostgreSQL17\bin"

# Frontend
npm ci
npx vitest run
npm run build
```

El laboratorio instala el esquema y las migraciones, y corre cada suite sobre una copia aislada. Algunas pruebas leen archivos del frontend, así
que las dos carpetas deben estar juntas y conservar sus nombres.

### Pruebas que fallan y por qué

Medido el 22/12/2026. En todos los casos la prueba quedó desactualizada o su base de ensayo está incompleta, salvo la de detracción, que falta aclarar.

| Prueba | Causa |
|---|---|
| Frontend: cortesía (2) | Esperan el número 0 y el reporte muestra "S/ 0.00" |
| Frontend: líneas de productos (1) | Espera 13 columnas y hay 15 |
| Frontend: sesión rechazada (1) | Espera otro texto en el mensaje |
| Frontend: detracción de S/ 1,260 (1) | Espera que no haya error y recibe "El pago debe completar…". Falta decidir si se corrige la prueba o el cálculo |
| `correlativos-permisos-pg17` (8) y `perfiles-dashboard.pg` (1) | El usuario de prueba reparte permisos que no tiene, y desde diciembre eso se rechaza |
| `correlativos-kardex-pg17` (3) | Esperan un aviso repetido al reponer hojas sin salir de la misma banda |
| `correcciones-integrales-http-pg17` (1) | Usa el ingreso directo de chips, reemplazado por recepción y consolidación |
| `cortesia-transaccion.pg`, `spot-cierre.pg` y `usuarios-integridad.pg` | Sus tablas de ensayo no tienen todas las columnas actuales. Fallan igual en el commit del 11/12 |
| `contingencia.pg` (1) | Usa un perfil que la regla vigente no admite. Falla igual en el commit del 11/12 |
| `contingencia-integracion-lab` | Falla sin base de datos. Dentro del laboratorio pasan sus 9 pruebas |

## Compilar para AWS

La página se publica en una carpeta por versión, dentro de `assets`. Con estas variables se reproduce el paquete instalado:

```
VITE_API_URL=/api
VITE_FARENET_LEGACY_ROUTES_ENABLED=false
npx vite build --base=/assets/fg-almacen-central-v1/ --assetsDir=. --outDir=<salida>
```

Compile en una copia sin `.env`. El `.env` local activa opciones de prueba, como la nota de crédito sin plazo de 24 horas. Para una versión
nueva cambie `fg-almacen-central-v1` por otro nombre, para que el navegador no mezcle archivos.

Si un paquete incluye `faregas-reporte-financiero.service.js`, debe incluir también `faregas-ventas-emitidas.service.js`. La versión de AWS
llevaba ese cálculo dentro del primer archivo, y el segundo nunca se entregó por separado.

Los instaladores anteriores están en [modules/faregas/instalacion/entregas](../modules/faregas/instalacion/entregas/README.md).

## Diferencias conocidas con AWS

Se obtuvieron reconstruyendo AWS a partir de los paquetes instalados. No se leyó el servidor. El repositorio es igual o más nuevo en todos los casos:

| Archivo | Diferencia |
|---|---|
| `config/database.js` | Valida la configuración y no muestra detalles en los errores |
| `faregas-auth.service.js` | Acepta una conexión opcional para trabajar dentro de una transacción |
| `faregas-reporte-financiero.service.js` | Mismo cálculo, separado en `faregas-ventas-emitidas.service.js` |
| `faregas-contingencia.service.js`, `faregas-contingencia-worker.service.js`, `faregas-nubefact-cron.service.js` | Usan el cliente NubeFact propio de FAREGAS |
| `faregas-autorizacion-permisos.service.js` | Solo un comentario |

Antes de instalar cualquiera de ellos, compare la huella del archivo que está en el servidor.

## Fuera de Git a propósito

- `.env*`, credenciales y certificados TLS.
- `scripts/`, salvo los cinco listados en `.gitignore`: algunos pueden contener credenciales o ejecutar emisiones. Existen solo en la PC.
- `uploads/faregas/certificados-versiones/2/` y `database/MIGRACION_SCRIPT.zip`, copia comprimida de `MIGRACION_SCRIPT.sql`.

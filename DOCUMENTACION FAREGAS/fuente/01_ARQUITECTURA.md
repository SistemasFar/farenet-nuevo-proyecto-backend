# Arquitectura

## Vista general

FAREGAS emite certificados de GNV, GLP y conformidad, cobra, factura y controla chips y correlativos por sede.

![El navegador usa la API del backend, que guarda en PostgreSQL y se conecta con NubeFact, la consulta de DNI y RUC, el correo y el navegador que genera los PDF](imagenes/arquitectura.png)

- El **frontend** muestra pantallas y valida formularios. Oculta lo que el usuario no puede usar, pero eso es comodidad, no seguridad.
- El **backend** decide. Comprueba sesión, permisos, sede, importes y estados en cada petición.
- **PostgreSQL** guarda todo y protege lo que no debe cambiar: los movimientos de inventario son inmutables y los rangos no se superponen, aunque el código falle.

FAREGAS comparte la base `inspeccion` con FARENET. Sus tablas empiezan con `fg_`. De FARENET solo lee catálogos, y la búsqueda de personas y vehículos pasa por un único archivo: `integrations/farenet-read.adapter.js`.

## Tecnologías

Versiones instaladas según `package-lock.json` al 22/12/2026. Se probó con Node.js 22.

| Backend | Versión | Uso |
|---|---|---|
| Express | 5.2.1 | API |
| pg | 8.21.0 | Conexión a PostgreSQL. El SQL se escribe a mano, sin ORM |
| jsonwebtoken / bcryptjs | 9.0.3 / 3.0.3 | Sesiones y contraseñas |
| Socket.IO | 4.8.3 | Notificaciones en vivo |
| node-cron | 4.5.0 | Tareas automáticas |
| multer | 2.2.0 | Carga de archivos |
| docxtemplater / mammoth | 3.69.3 / 1.11.0 | Plantillas de Word |
| nodemailer | 10.6.1 | Correo |
| axios | 1.18.1 | Llamadas externas |

| Frontend | Versión | Uso |
|---|---|---|
| React / React Router | 19.2.7 / 7.17.0 | Pantallas y navegación |
| TypeScript | 6.0.3 | Lenguaje |
| Vite | 8.0.16 | Desarrollo y compilación |
| Tailwind CSS | 4.3.0 | Estilos |
| TipTap | 3.31.3 | Editor de formatos de certificados |
| SweetAlert2 | 11.26.25 | Avisos y confirmaciones |
| read-excel-file | 9.3.10 | Lectura de Excel |
| Vitest | 5.0.0 | Pruebas |

Base de datos: PostgreSQL 17. AWS usa 17.9 en RDS y las pruebas corren en 17.12.

## Backend

`app.js` arranca en este orden: carga el `.env`, valida que el ambiente sea coherente, abre la conexión, registra rutas, sirve el frontend compilado y activa las tareas automáticas. Si la configuración mezcla ambientes, por ejemplo NubeFact DEMO con base de producción, **no arranca**.

Cada petición recorre estas capas:

| Capa | Carpeta en `modules/faregas/` | Responsabilidad |
|---|---|---|
| Rutas | `routes/` | Dirección, método y permisos exigidos |
| Middlewares | `middlewares/` | Sesión, permisos, auditoría y protección del modo DEMO |
| Controladores | `controllers/` | Leen la petición y arman la respuesta |
| Servicios | `services/` | Reglas de negocio, SQL y transacciones |
| Integraciones | `integrations/` | NubeFact, correo de contingencia y lectura de FARENET |
| Plantillas | `templates/` | HTML de certificados y comprobantes |

La lista completa de rutas está en [ENDPOINTS.md](ENDPOINTS.md).

### Tareas automáticas

| Tarea | Frecuencia | Se activa con |
|---|---|---|
| Alertas de stock y conciliación de reservas de correlativos | Cada minuto | Siempre que haya base de datos |
| Emisión de notas de crédito aprobadas | Cada minuto | `FAREGAS_CRON_ENABLED` y `NUBEFACT_NOTAS_AUTO_EMISSION_ENABLED` |
| Consulta a SUNAT de comprobantes y anulaciones pendientes | Cada 10 minutos | `FAREGAS_CRON_ENABLED` y `NUBEFACT_RECONCILIATION_ENABLED` |
| Consulta a SUNAT de notas de crédito | Cada 10 minutos | `FAREGAS_CRON_ENABLED` y `NUBEFACT_NOTAS_RECONCILIATION_ENABLED` |
| Regularización de contingencia | Cada hora | `FAREGAS_CRON_ENABLED` y el perfil de contingencia, solo fuera de producción |

### Archivos que genera

Se guardan en `uploads/`, fuera de la base. Hay que respaldarlos junto con ella.

| Contenido | Ubicación por defecto | Variable para cambiarla |
|---|---|---|
| PDF de comprobantes | `uploads/comprobantes` | `FAREGAS_COMPROBANTES_STORAGE_PATH` |
| Formatos de Word | `uploads/formatos` | `FAREGAS_FORMATOS_STORAGE_PATH` |
| Versiones de certificados rectificados | `uploads/faregas/certificados-versiones` | `FAREGAS_RECTIFICACION_PDF_PATH` |

## Frontend

| Carpeta en `src/` | Contenido |
|---|---|
| `App.tsx` | Rutas, sesión y acceso por permiso |
| `modules/faregas/views/` | Una carpeta por pantalla: Inicio, NuevoCertificado, Chips, Facturacion, Configuracion, Usuarios, Dashboard, Auditoria, Descuentos, SolicitudesOperacion |
| `modules/faregas/services/` | Una función por llamada a la API. `faregas-http-client.ts` agrega el token |
| `modules/faregas/utils/` | Permisos de navegación, fechas y exportaciones a Excel |
| `modules/faregas/components/ui/` | Botones, etiquetas, tablas, filtros y avisos comunes |
| `modules/faregas/faregas-*.css` | Diseño común: colores, tipografía y ventanas |
| `components/` | Menú, barra superior, campana e historial de notificaciones |

Las pantallas de FARENET siguen en el repositorio. En FAREGAS se desactivan con `VITE_FARENET_LEGACY_ROUTES_ENABLED=false` al compilar.

### Diseño visual

El tema está en `faregas-tema.css`. Se aplica solo dentro de FAREGAS, así que las pantallas heredadas de FARENET no cambian.

| Uso | Color | Fondo |
|---|---|---|
| Azul marino: menú, botón principal | `#06235C` | |
| Azul de acción: Buscar, enlaces | `#0754C7` | |
| Amarillo: opción activa, botón destacado | `#FFCC26` | |
| Pantalla / superficies | | `#E5F1FC` / `#FFFFFF` |
| Texto | `#102044` | |
| Éxito | `#18764C` | `#E7F6EF` |
| Advertencia | `#A57308`, más oscuro en textos pequeños | `#FFF3D6` |
| Error | `#C8303E` | `#FDEBEC` |
| Información | `#1755A1` | `#E8F1FD` |
| Nota de crédito | `#7942B3` | `#F0E7FC` |
| Consulta de nota de crédito | `#C57819` | `#FFF0DE` |

- **Tipografía:** Inter, guardada en `src/assets/fonts` con su licencia. No se descarga de internet. El título de cada pantalla mide 34 px en escritorio.
- **Menú:** azul marino con franjas diagonales, abierto en escritorio y con la opción activa en amarillo. Se puede contraer. En celular se abre desde el encabezado.
- **Encabezado:** claro, con la sede activa, el estado de la conexión, la campana y el nombre real de la persona. La sede se cambia desde ahí.
- **Botones principales:** van debajo del título de la pantalla.
- **Ingreso y selección de sede:** la foto original del equipo a la izquierda y el formulario a la derecha. No llevan el texto "Sistema en línea".
- **Textos:** se escriben como una frase normal. Las mayúsculas quedan para siglas, estados que vienen de la base y campos numerados como en el certificado oficial.

| Componente | Para qué |
|---|---|
| `Button` | Botón con texto: primario, destacado, secundario, neutro, peligro y Excel |
| `IconButton` y `acciones.ts` | Botón de una acción. Cada acción tiene un solo icono y un solo color en todo FAREGAS |
| `StatusBadge` | Etiqueta de estado |
| `PageHeader`, `MetricCard`, `Tabs`, `FilterBar`, `FormField`, `DataTable` | Encabezado, indicador, pestañas, filtros, campo y tabla |
| `Alert`, `confirmar` | Aviso dentro de la pantalla y ventana de confirmación |
| `UserDisplayName` | Nombre real de un usuario |
| `NotificationItem`, `NotificationHistory` | Notificación y su historial |
| `AccesoLayout` | Marco del ingreso y de la selección de sede |
| `ListaSedes`, `SelectorSede` | Lista con buscador para elegir la sede, y el selector del encabezado |
| `SelectorDG` | Elegir DG-22 GNV, DG-39 Conformidad o DG-41 GLP |
| `Calendario` | Calendario propio para todos los campos de fecha |
| `EstadoConexion` | Un solo indicador: conectado, reconectando o sin conexión |

Para un botón nuevo, agregue la acción en `acciones.ts` y use `IconButton`. No elija un icono suelto. Los iconos son de Lucide.

| Acción | Icono | Acción | Icono |
|---|---|---|---|
| Ver | Ojo | Anular | Hoja con X |
| Editar | Lápiz en cuadro | Eliminar | Papelera |
| Actualizar | Flechas en círculo | Documento | Hoja |

Las pantallas se comprobaron en 1920×1080, 1366×768, 1280×720, tableta y celular. Las tablas anchas se desplazan dentro de su recuadro, y en Inicio la columna de acciones queda siempre a la vista.

## Estructura de carpetas

```
farenet nuevo proyecto\
├── farenetBackend\
│   ├── app.js, cron_jobs.js        Arranque y tareas automáticas
│   ├── config\                     Variables, base de datos e integraciones
│   ├── controllers\, routes\       Rutas heredadas: maestros y consulta de DNI y RUC
│   ├── global-auth\                Detecta en qué empresa existe un usuario
│   ├── modules\faregas\            Todo FAREGAS
│   │   ├── database\migrations\    Migraciones originales
│   │   ├── instalacion\            Instaladores y su historial
│   │   └── tests\                  Pruebas
│   ├── database\                   Esquema inicial
│   ├── DOCUMENTACION FAREGAS\      Esta documentación y el SQL maestro
│   └── uploads\                    Archivos generados
└── farenetFrontend\
    └── src\modules\faregas\        Todo FAREGAS
```

Las dos carpetas deben estar juntas y conservar sus nombres. El backend busca el frontend compilado en `..\farenetFrontend\dist` y varias pruebas leen archivos del otro repositorio.

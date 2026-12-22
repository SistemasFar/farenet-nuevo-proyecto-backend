# FAREGAS · Series, módulos y permisos

**Resultado.** Correcciones implementadas y probadas localmente para ambos defectos. Se revisaron el backend `test_final` sobre `fff8567`, el frontend `test_final` sobre `4668fd2` y los artefactos locales indicados abajo. La comparación con los archivos efectivamente instalados en AWS queda pendiente. El trabajo no accedió a AWS, no ejecutó SQL, no generó otro ZIP y no envió solicitudes a NubeFact.

## A. Diagnóstico de series

El incremental anterior evitaba el 503 del borrador cuando NubeFact estaba apagado. En ese caso dejaba `emisor = null` y omitía también `obtenerSerie()`. El resumen luego interpretaba la ausencia de una serie **sin haber hecho la consulta** como «No existe una serie productiva». Este defecto se reproduce con B010 configurada correctamente y afecta a toda sede con una factura o boleta sin número asignado. La corrección consulta el maestro propio para la previsualización productiva con NubeFact apagado, usando la empresa de la sede y el tipo del borrador. Una validación esperada de serie devuelve `comprobante.codigoSerie` y su mensaje en el resumen, sin hacer fallar la recuperación local. Si aún no hay tipo, se espera que el operador lo elija. La serie y el número históricos se conservan.

La administración lista filas del maestro `fg_serie_comprobante` según sus filtros. La selección operativa además exige sede y empresa coherentes en producción, planta activa, tipo exacto, proveedor NUBEFACT, ambiente, fila activa y predeterminada. Valida autogeneración, formato y confirmación productiva. Una fila visible y activa puede incumplir alguno de esos requisitos. No se comprobó en AWS que la planta `0008`, el dueño de la serie, la confirmación y la autogeneración de B010 satisfagan esos filtros. Si la serie no es elegible, el parche identifica la causa en lugar de recurrir a otra.

La lectura reutiliza el selector de correlativos en modo sin bloqueo de fila. Reemplaza la consulta antigua de `seriedocumentobase` en el resumen fiscal. El guardado de borradores conserva su circuito local, y las rutas de emisión mantienen sus comprobaciones antes de reservar o llamar al proveedor. Las notas de crédito y débito ya utilizan el mismo selector al reservar, con sede del comprobante original y tipo derivado de su familia. No se cambió su asignación ni su vínculo con el original.

## B. Matriz de series y alcance

Filas de SURCO comunicadas por el equipo. `Activo` corresponde a la pantalla reportada. Las pruebas usan filas sintéticas con `autogenerada` y `confirmada_produccion` verdaderos, sin consultar AWS.

| Sede | Tipo en BD | Código SUNAT | Serie reportada | Proveedor / ambiente | Estado reportado |
|---|---|---|---|---|---|
| SURCO `0008` | `BOLETA` | 03 | B010 | NUBEFACT / PRODUCCION | Activa y predeterminada. Último 12325 |
| SURCO `0008` | `FACTURA` | 01 | F010 | NUBEFACT / PRODUCCION | Activa |
| SURCO `0008` | `NOTA_CREDITO_BOLETA` | 07 | BC10 | NUBEFACT / PRODUCCION | Activa |
| SURCO `0008` | `NOTA_CREDITO_FACTURA` | 07 | FC10 | NUBEFACT / PRODUCCION | Activa |
| SURCO `0008` | `NOTA_DEBITO_BOLETA` | 08 | BD10 | NUBEFACT / PRODUCCION | Activa |
| SURCO `0008` | `NOTA_DEBITO_FACTURA` | 08 | FD10 | NUBEFACT / PRODUCCION | Activa |

| Caso | Resultado del selector |
|---|---|
| Otra sede en PRODUCCION | Exige coincidencia con la sede solicitante, la empresa de esa sede y la empresa resuelta de la serie. Las dos sedes sintéticas cubren los seis tipos. El inventario efectivo del resto de las sedes se obtiene con el SELECT de este informe. |
| DEMO | Alcance por empresa emisora efectiva según el alias DEMO configurado. Las sedes autorizadas de ese emisor usan su contador común. La vista local con integración apagada consulta PRODUCCION y jamás usa DEMO para completar una serie faltante. |
| DMS o LEGACY | Se muestran en administración según sus filtros. El selector requiere `proveedor_emision = 'NUBEFACT'`. La administración clasifica DMS/LEGACY por metadatos de homologación y conserva esa procedencia. |
| Inactiva, no predeterminada o sin candidata | No se selecciona. La inexistencia se distingue mediante `SERIE_COMPROBANTE_NO_CONFIGURADA`. |
| Dos candidatas elegibles | Falla con `SERIE_COMPROBANTE_AMBIGUA`. El orden del resultado jamás desempata una configuración fiscal. |
| No autogenerada, formato incorrecto o no confirmada | Falla con el código específico, por ejemplo `SERIE_PRODUCCION_NO_CONFIRMADA`. |
| NubeFact apagado | El resumen puede mostrar una serie productiva elegible. La emisión continúa bloqueada con 503 y no asigna número. |

## C. Diagnóstico del editor de perfiles

El catálogo administrativo anterior sólo incluía filas con `modulo = 'MENU'` y unas claves operativas explícitas. El SQL local del despliegue define `MENU_INICIO`, `MENU_FACTURACION_SERIES` y otros menús con `modulo = 'FAREGAS'`. La combinación explica un catálogo parcial aun cuando `fg_perfil_permiso` contenga las asignaciones. El panel calcula el permiso efectivo a partir del usuario vigente, el perfil y las claves activas, con independencia de esa etiqueta. La clasificación y el contenido del API efectivo de AWS aún requieren comprobarse con las lecturas indicadas más abajo.

Se agregó una allowlist de los menús vigentes para admitir ambas clasificaciones sin cambiar las filas de `fg_permiso`. La lectura y validación usan el mismo conjunto. El editor conserva el estado marcado de las claves devueltas, muestra submódulos admitidos cuyo padre falte y envía sólo altas y revocaciones explícitas. El backend anterior calculaba una sustitución con `DELETE` por grupos de permisos, incluidos permisos ordinarios legacy. El nuevo backend conserva las claves omitidas, inactivas u obsoletas y limita las revocaciones a las claves explícitamente validadas. Los cambios de permisos sensibles siguen auditándose en la misma transacción. Si una edición parcial omite las sedes, las asignaciones quedan intactas. Cuando incluye sedes, rige la política previa de compatibilidad entre sede de usuario y sede de perfil.

En Facturación, `TabFacturacion` requiere una clave por pestaña. `MENU_FACTURACION_COMPROBANTES` abre sólo Comprobantes. Series y Clientes exigen sus propias claves. Se comprobó que una URL directa con `?tab=series` no muestra Series al usuario de Comprobantes. Los endpoints también verifican sus permisos y no se cambiaron los controles.

## D. Auditoría de permisos

| Módulo | Claves y controles revisados |
|---|---|
| Inicio | `MENU_INICIO`; `FAREGAS_SOLICITUD_CREAR/VER/APROBAR/AUTOAPROBAR/AUTOEJECUTAR/RECHAZAR/ADMINISTRAR`, `FAREGAS_CERTIFICADO_ANULAR_EJECUTAR`, `FAREGAS_CERTIFICADO_RECTIFICAR_EJECUTAR`, `FAREGAS_NOTA_CREDITO`, `FAREGAS_NOTA_CREDITO_APROBAR`, `FAREGAS_NOTA_CREDITO_AUTOAPROBAR`, `FAREGAS_ANULAR_COMPROBANTE`. Los pasos protegidos siguen requiriendo su permiso efectivo. |
| Dashboard y reportes | `MENU_DASHBOARD`, `DASHBOARD_SEDE`, `DASHBOARD_GLOBAL`, `DASHBOARD_EXPORTAR`. El editor mantiene el requisito del padre para nuevas altas. Alcance global y exportación se verifican por separado. |
| Inventario | `MENU_CHIPS` y `MENU_CHIPS_INVENTARIO/TIPOS/VENTAS`. Las capacidades ordinarias `CHIPS_VER/INGRESAR/TRANSFERIR/BAJA/CONFIGURAR/VENDER` autorizan según submódulo. La venta no hereda anulación fiscal. |
| Configuración | `MENU_CONFIGURACION` y `MENU_CONFIGURACION_SEDES/CATALOGO/TARIFAS/CORRELATIVOS/EMPRESAS`. Las capacidades `CONFIGURACION_CATEGORIAS/PRODUCTOS/SERVICIOS/SEDES/TARIFAS/SERIES/EMPRESAS` pueden existir como permisos legacy o implícitos. Revocar un menú no implica revocar un permiso operativo distinto que el perfil ya posee. |
| Facturación | `MENU_FACTURACION` y `MENU_FACTURACION_SERIES/COMPROBANTES/CLIENTES`. Configuración de series también reconoce `CONFIGURACION_SERIES` por el endpoint autorizado. |
| Usuarios, descuentos y auditoría | `MENU_USUARIOS` protege la gestión de perfiles y usuarios. `MENU_DESCUENTOS` y `DESCUENTOS_ADMINISTRAR` gobiernan el acceso y las acciones del módulo. `MENU_AUDITORIA` protege auditoría. |
| Excepciones y sede | `FAREGAS_ACCESO_GLOBAL_SEDES` controla el alcance global y `FAREGAS_NOTIFICACION_CORTESIA_RECIBIR` el circuito de notificaciones correspondiente. El resolver efectivo inspeccionado usa `fg_usuario.perfil_id` y permisos activos en `fg_perfil_permiso`. Las excepciones individuales comprobadas son las asignaciones de sede intersectadas con el perfil. Ese resolver no consulta una tabla de concesiones individuales de módulos. |
| Compatibilidad | `MENU_FACTURACION_PREPARACION` y `FAREGAS_PERMISOS_SENSIBLES_ADMINISTRAR` se excluyen del editor y se conserva cualquier asignación histórica. `UsuariosView` conserva el evento de refresco y `App` vuelve a consultar la sesión. Los guards backend usan el perfil vigente de BD. La edición de usuario conserva su flujo de perfil, sede y credenciales. |

La siguiente matriz se obtuvo del `INSERT INTO fg_perfil_permiso` del SQL local. Describe **asignaciones semilla**, incluidas las históricas. El perfil efectivo requiere usuario activo, permiso activo y verificación de sede. No debe usarse esta matriz para volver a sembrar permisos en AWS.

| Perfil | Claves semilla | Asignaciones |
|---|---:|---|
| ADMINISTRADOR | 51 | `CHIPS_BAJA`, `CHIPS_CONFIGURAR`, `CHIPS_INGRESAR`, `CHIPS_TRANSFERIR`, `CHIPS_VENDER`, `CHIPS_VER`, `CONFIGURACION_CATEGORIAS`, `CONFIGURACION_EMPRESAS`, `CONFIGURACION_PRODUCTOS`, `CONFIGURACION_SEDES`, `CONFIGURACION_SERIES`, `CONFIGURACION_SERVICIOS`, `CONFIGURACION_TARIFAS`, `DASHBOARD_EXPORTAR`, `DASHBOARD_GLOBAL`, `DASHBOARD_SEDE`, `DESCUENTOS_ADMINISTRAR`, `FAREGAS_ANULAR_COMPROBANTE`, `FAREGAS_CERTIFICADO_ANULAR_EJECUTAR`, `FAREGAS_CERTIFICADO_RECTIFICAR_EJECUTAR`, `FAREGAS_NOTA_CREDITO`, `FAREGAS_NOTA_CREDITO_APROBAR`, `FAREGAS_NOTA_CREDITO_AUTOAPROBAR`, `FAREGAS_NOTIFICACION_CORTESIA_RECIBIR`, `FAREGAS_SOLICITUD_ADMINISTRAR`, `FAREGAS_SOLICITUD_APROBAR`, `FAREGAS_SOLICITUD_AUTOAPROBAR`, `FAREGAS_SOLICITUD_AUTOEJECUTAR`, `FAREGAS_SOLICITUD_CREAR`, `FAREGAS_SOLICITUD_RECHAZAR`, `FAREGAS_SOLICITUD_VER`, `MENU_AUDITORIA`, `MENU_CHIPS`, `MENU_CHIPS_INVENTARIO`, `MENU_CHIPS_TIPOS`, `MENU_CHIPS_VENTAS`, `MENU_CONFIGURACION`, `MENU_CONFIGURACION_CATALOGO`, `MENU_CONFIGURACION_CORRELATIVOS`, `MENU_CONFIGURACION_EMPRESAS`, `MENU_CONFIGURACION_SEDES`, `MENU_CONFIGURACION_TARIFAS`, `MENU_DASHBOARD`, `MENU_DESCUENTOS`, `MENU_FACTURACION`, `MENU_FACTURACION_CLIENTES`, `MENU_FACTURACION_COMPROBANTES`, `MENU_FACTURACION_PREPARACION`, `MENU_FACTURACION_SERIES`, `MENU_INICIO`, `MENU_USUARIOS` |
| SISTEMAS | 51 | `CHIPS_BAJA`, `CHIPS_CONFIGURAR`, `CHIPS_INGRESAR`, `CHIPS_TRANSFERIR`, `CHIPS_VENDER`, `CHIPS_VER`, `CONFIGURACION_CATEGORIAS`, `CONFIGURACION_EMPRESAS`, `CONFIGURACION_PRODUCTOS`, `CONFIGURACION_SEDES`, `CONFIGURACION_SERIES`, `CONFIGURACION_SERVICIOS`, `CONFIGURACION_TARIFAS`, `DASHBOARD_EXPORTAR`, `DASHBOARD_GLOBAL`, `DASHBOARD_SEDE`, `DESCUENTOS_ADMINISTRAR`, `FAREGAS_ANULAR_COMPROBANTE`, `FAREGAS_CERTIFICADO_ANULAR_EJECUTAR`, `FAREGAS_CERTIFICADO_RECTIFICAR_EJECUTAR`, `FAREGAS_NOTA_CREDITO`, `FAREGAS_NOTA_CREDITO_APROBAR`, `FAREGAS_NOTA_CREDITO_AUTOAPROBAR`, `FAREGAS_NOTIFICACION_CORTESIA_RECIBIR`, `FAREGAS_SOLICITUD_ADMINISTRAR`, `FAREGAS_SOLICITUD_APROBAR`, `FAREGAS_SOLICITUD_AUTOAPROBAR`, `FAREGAS_SOLICITUD_AUTOEJECUTAR`, `FAREGAS_SOLICITUD_CREAR`, `FAREGAS_SOLICITUD_RECHAZAR`, `FAREGAS_SOLICITUD_VER`, `MENU_AUDITORIA`, `MENU_CHIPS`, `MENU_CHIPS_INVENTARIO`, `MENU_CHIPS_TIPOS`, `MENU_CHIPS_VENTAS`, `MENU_CONFIGURACION`, `MENU_CONFIGURACION_CATALOGO`, `MENU_CONFIGURACION_CORRELATIVOS`, `MENU_CONFIGURACION_EMPRESAS`, `MENU_CONFIGURACION_SEDES`, `MENU_CONFIGURACION_TARIFAS`, `MENU_DASHBOARD`, `MENU_DESCUENTOS`, `MENU_FACTURACION`, `MENU_FACTURACION_CLIENTES`, `MENU_FACTURACION_COMPROBANTES`, `MENU_FACTURACION_PREPARACION`, `MENU_FACTURACION_SERIES`, `MENU_INICIO`, `MENU_USUARIOS` |
| CAJERO | 9 | `CHIPS_VENDER`, `CHIPS_VER`, `MENU_CHIPS`, `MENU_CHIPS_VENTAS`, `MENU_FACTURACION`, `MENU_FACTURACION_CLIENTES`, `MENU_FACTURACION_COMPROBANTES`, `MENU_FACTURACION_PREPARACION`, `MENU_INICIO` |
| CERTIFICADOR | 3 | `FAREGAS_SOLICITUD_CREAR`, `FAREGAS_SOLICITUD_VER`, `MENU_INICIO` |
| CONSULTA | 6 | `CHIPS_VER`, `DASHBOARD_SEDE`, `FAREGAS_SOLICITUD_VER`, `MENU_DASHBOARD`, `MENU_FACTURACION_COMPROBANTES`, `MENU_INICIO` |
| CONTADOR | 6 | `DASHBOARD_EXPORTAR`, `DASHBOARD_GLOBAL`, `MENU_DASHBOARD`, `MENU_FACTURACION`, `MENU_FACTURACION_COMPROBANTES`, `MENU_INICIO` |
| JEFE_PLANTA | 12 | `CHIPS_TRANSFERIR`, `CHIPS_VER`, `DASHBOARD_SEDE`, `FAREGAS_ANULAR_COMPROBANTE`, `FAREGAS_SOLICITUD_CREAR`, `FAREGAS_SOLICITUD_VER`, `MENU_CHIPS`, `MENU_CHIPS_INVENTARIO`, `MENU_DASHBOARD`, `MENU_FACTURACION`, `MENU_FACTURACION_COMPROBANTES`, `MENU_INICIO` |
| OPERADOR | 15 | `CHIPS_VENDER`, `CHIPS_VER`, `DASHBOARD_EXPORTAR`, `DASHBOARD_GLOBAL`, `FAREGAS_SOLICITUD_CREAR`, `FAREGAS_SOLICITUD_VER`, `MENU_CHIPS`, `MENU_CHIPS_INVENTARIO`, `MENU_CHIPS_VENTAS`, `MENU_DASHBOARD`, `MENU_FACTURACION`, `MENU_FACTURACION_CLIENTES`, `MENU_FACTURACION_COMPROBANTES`, `MENU_FACTURACION_PREPARACION`, `MENU_INICIO` |
| SUPERVISOR | 19 | `CHIPS_VER`, `DASHBOARD_EXPORTAR`, `DASHBOARD_GLOBAL`, `FAREGAS_ANULAR_COMPROBANTE`, `FAREGAS_NOTA_CREDITO`, `FAREGAS_NOTA_CREDITO_APROBAR`, `FAREGAS_NOTIFICACION_CORTESIA_RECIBIR`, `FAREGAS_SOLICITUD_ADMINISTRAR`, `FAREGAS_SOLICITUD_APROBAR`, `FAREGAS_SOLICITUD_RECHAZAR`, `FAREGAS_SOLICITUD_VER`, `MENU_AUDITORIA`, `MENU_CHIPS`, `MENU_CHIPS_INVENTARIO`, `MENU_DASHBOARD`, `MENU_DESCUENTOS`, `MENU_FACTURACION`, `MENU_FACTURACION_COMPROBANTES`, `MENU_INICIO` |

## E. Archivos corregidos

| Componente | Archivo | Cambio |
|---|---|---|
| Backend | [faregas-resumen-tributario.service.js](../services/faregas-resumen-tributario.service.js) | Consulta de series en borradores con NubeFact apagado, retorno de causa de configuración y conservación de correlativo ya guardado. |
| Backend | [faregas-correlativos-nubefact.service.js](../services/faregas-correlativos-nubefact.service.js) | El selector común comprueba también la empresa propietaria de la sede en PRODUCCION. |
| Backend | [faregas-permisos-sensibles.constants.js](../services/faregas-permisos-sensibles.constants.js) | Reconoce menús vigentes con etiqueta FAREGAS. Incluye en la administración auditada los permisos existentes de aprobación y autoaprobación de notas de crédito. |
| Backend | [faregas-permisos-sensibles.service.js](../services/faregas-permisos-sensibles.service.js) | Integra revocaciones sensibles explícitas preservando asignaciones omitidas. |
| Backend | [faregas-usuarios.service.js](../services/faregas-usuarios.service.js) | Catálogo autorizado, exclusión de obsoletos y guardado por cambios sin borrar claves ajenas a la edición. |
| Frontend | `src/modules/faregas/views/Usuarios/UsuariosView.tsx` | Guarda diferencias respecto a la apertura del editor y muestra submódulos admitidos con padre ausente. |
| Frontend | `src/modules/faregas/views/Usuarios/permisosSensibles.ts` | Calcula altas y bajas visibles y etiqueta las acciones sensibles de notas. |
| Frontend | `src/modules/faregas/types/faregas-api.ts` | Contratos aditivos `codigoSerie` y `permisosRevocados`. |

Pruebas añadidas o ajustadas en backend `faregas-facturacion-nubefact-deshabilitado.test.js` y `faregas-perfiles-edicion-parcial.test.js`, y en frontend `permisosSensibles.test.ts`, `FaregasConfiguracionView.test.tsx` y `TabFacturacion.permisos.test.tsx`. En la suite de Configuración se corrigió el montaje con Router y se alineó la expectativa de acceso denegado ya implementada.

## F. Pruebas y límites

- **Backend.** 72 aprobadas, 0 fallidas, 2 omitidas por requerir PostgreSQL de integración. Incluye lectores de los seis tipos para dos sedes, condiciones de selección, conservación de numeración, guardado de borrador, emisión deshabilitada, catálogo legacy, guardado de los nueve perfiles, auditoría de revocaciones sensibles, autorización efectiva y regresión de la banca 013.
- **Frontend.** 40 aprobadas en siete suites. Incluye diferencias explícitas del editor, permisos de navegación y clic directo a una pestaña denegada. `npm run build` completó TypeScript y Vite.
- **Método.** Servicios y controladores con datos simulados, pruebas DOM en Vitest y verificación de sintaxis de cinco módulos backend. No hubo validación sobre el catálogo de AWS ni ejecución fiscal. Las asignaciones de los nueve perfiles se ensayaron como fixtures, separadas de la matriz semilla real.

## G. Compatibilidad y huellas

Se compararon los artefactos archivados. El resumen de `faregas-backend-deploy.zip`, el de 013 y el del incremental tienen versiones distintas. Se partió del resumen local que ya incorporaba el incremental. Sus consultas de pagos y lectura de snapshot bancario se conservan. Banco, rotación, tablas, scripts SQL y banderas de integración quedan fuera de los cambios.

| Artefacto archivado | SHA-256 |
|---|---|
| `faregas-backend-deploy.zip` | `56343AA37538C95BFD13FBEDB2C1D11E10454CCEA72B8BB3FE4ADA1D5164CC51` |
| `faregas-frontend-deploy.zip` | `EB74C1B6A38365A72CFBD31B166BFC3F3397953065107C853E72F26783D550B9` |
| `FAREGAS_PARCHE_BANCARIO_MINIMO_AWS.zip` | `F37A61FBF880BA2AC0C948732B036584AE176C3769E67D311C45A2614ACC727F` |
| `FAREGAS_AWS_INCREMENTAL_NUBEFACT_DESHABILITADO.zip` | `44EAE41A90F013C4540FFC93EDA6F5F47BE48D1873F927F123439B2C32B55706` |

| Servicio | SHA-256 base de referencia | SHA-256 local corregido |
|---|---|---|
| Resumen tributario | `2B76195B2B62F079225C05A204B0F3F4AA4841F9CA9F656B2764E280092B8D86` (incremental) | `8F2E695C353C974B2306F866DAE0F665AF0555B28D27D9E0D5452F82FDB88AE3` |
| Correlativos NubeFact | `62A52646587A3ABC564B5252BB68FBEC69D981AD19922E5746F708338A8EAEC9` (ZIP base) | `3CF626A6D9572196F0C4621976BCD3FF0205E78DFEBA3D9A4E633ED1EE842629` |
| Usuarios | `300C3CB7D98C175E3E88840C291CB82A8FB5FE7619F98CB00CE88C63A6D57ABB` (ZIP base) | `0460E64EDAB123131864F1A356DFDF8A45019D0723B7FE297824107FF668A861` |
| Constantes sensibles | `0C23F2E5FD4068547FBB2A2BB6FE8F61C44F9C13B3B51112816D29894C9F6BF0` (ZIP base) | `2FABD9F98CC04811397D31ACBDFED5F0D0224FA27B5861BF49DB2C85C9B9AB74` |
| Servicio sensible | `3D8D0173C3DF52277C82BF51FE17D4A5C7D95480096EF4BB60C00EB76DB3C367` (ZIP base) | `A2A85FA67B6C09622E3E9A099451AE8E6FB030E018CF4AC3D829F2333D03825D` |

La huella esperada del `faregas-nubefact-config.service.js` ya instalado por el incremental es `A37BFDC9C5BA6141B9CCB3C1357972AA7A4A04EAE07AF95690AA6BC8300CDC1D`. Este archivo se verifica y se conserva. Las huellas de referencia identifican los artefactos locales. Un SHA distinto en AWS exige cotejar bytes y aplicar únicamente los cambios aprobados sobre la base desplegada.

## H. Verificación de solo lectura y despliegue posterior

**En la EC2, cuando se autorice la lectura.** Los hashes se comparan con la sección G. El `index.html` y los archivos JS referenciados sirven para identificar la compilación que el navegador recibe. Si se usa Git en AWS, registrar `git rev-parse HEAD` de cada aplicación cuando el checkout exista. Para configuración, mostrar sólo las cuatro claves admitidas del archivo y confirmar por separado los overrides efectivos del proceso con el responsable, sin volcar el entorno.

```powershell
$base = 'C:\FAREGAS\BACKEND\modules\faregas\services'
$archivos = @('faregas-resumen-tributario.service.js','faregas-correlativos-nubefact.service.js',
  'faregas-usuarios.service.js','faregas-permisos-sensibles.constants.js',
  'faregas-permisos-sensibles.service.js','faregas-nubefact-config.service.js')
$archivos | ForEach-Object { Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $base $_) }
Get-FileHash -Algorithm SHA256 -LiteralPath 'C:\FAREGAS\FRONTEND\index.html'
Get-Content -LiteralPath 'C:\FAREGAS\FRONTEND\index.html' | Select-String 'assets/'
Get-Content -LiteralPath 'C:\FAREGAS\CONFIG\prevalidacion.env' |
  Select-String '^\s*(NUBEFACT_ENABLED|NUBEFACT_SIMULATION_ENABLED|NUBEFACT_ENVIRONMENT|NUBEFACT_CORRELATIVOS_V2_ENABLED)\s*='
```

**Inventario PostgreSQL de solo lectura con el acceso autorizado y desde la base esperada.** Ejecutar como diagnóstico, con ventana aprobada por infraestructura si aplica. No exportar sesiones o credenciales.

```sql
BEGIN READ ONLY;
SELECT p.key AS sede, p.nombre, p.activo AS sede_activa, p.empresa_key,
       COALESCE(s.empresa_key, p.empresa_key) AS empresa_serie,
       s.tipo_comprobante, s.serie, s.proveedor_emision, s.entorno_emision,
       s.activo, s.es_predeterminada, s.autogenerada,
       s.confirmada_produccion, s.ultimo_numero
FROM public.fg_planta p
LEFT JOIN public.fg_serie_comprobante s ON s.planta_key = p.key
WHERE p.empresa_key = 'FAREGAS'
ORDER BY p.key, s.tipo_comprobante, s.proveedor_emision, s.entorno_emision, s.serie;

SELECT modulo, activo, count(*) AS permisos
FROM public.fg_permiso GROUP BY modulo, activo ORDER BY modulo, activo;

SELECT pp.perfil_clave, p.clave, p.modulo, p.activo
FROM public.fg_perfil_permiso pp JOIN public.fg_permiso p ON p.clave = pp.permiso_clave
WHERE pp.perfil_clave IN ('ADMINISTRADOR','SISTEMAS','CAJERO','CERTIFICADOR',
  'CONSULTA','CONTADOR','JEFE_PLANTA','OPERADOR','SUPERVISOR')
ORDER BY pp.perfil_clave, p.clave;
ROLLBACK;
```

**API e interfaz.** En la pestaña Network de una sesión autorizada registrar URL, estado y forma JSON de `GET /api/faregas/usuarios/permisos` (claves y clasificación), `GET /api/faregas/usuarios/perfiles` (permisos y sedes de perfiles), `GET /api/faregas/config/series/maestro` (proveedor, entorno y estado) y `GET /api/faregas/certificados/borradores/:id/facturacion` (sólo `integracion.enabled` y `resumenTributario.comprobante`). Comparar también qué pestañas efectivas ve cada perfil habilitado. No copiar cabeceras de autenticación, cookies, clientes, datos personales ni credenciales al informe.

**Orden propuesto tras aprobación.**

1. Comparar huellas y respaldar los cinco servicios backend y el frontend completo servido, con registro de los hashes previos. Si una base efectiva difiere, portar los deltas y repetir regresión con esa base. Conservar el incremental del 503 y el parche bancario.
2. Programar una ventana exclusiva de FAREGAS para el editor de perfiles. Aplicar primero los cinco servicios backend y desplegar la compilación frontend coherente como unidad. El frontend nuevo envía deltas y el backend viejo los interpretaría como reemplazo. Mantener el editor cerrado durante la transición y verificar que el navegador cargó los recursos nuevos. Para el backend, usar el procedimiento de recarga de FAREGAS únicamente si se autoriza expresamente.
3. Validar las rutas de lectura con una sede y un perfil representativos. Con NubeFact apagado, verificar B010 o el código específico de rechazo y comprobar el contador antes y después del GET. Validar cambios de perfil sólo en un ambiente aislado. La apertura productiva depende de huellas, comprobaciones de lectura y aprobación de operaciones.
4. Para revertir, cerrar el editor durante el cambio y restaurar el conjunto previo de frontend y backend como pareja. Comparar huellas y conservar la auditoría. El rollback de archivos deja los cambios administrativos ya realizados registrados en BD. Cualquier reversión de permisos guardados requiere conciliación puntual y autorización independiente.

## I. Riesgos pendientes

- Inventario real de todas las sedes, claves efectivas de los dos usuarios comparados y estado real de las series de SURCO. Una diferencia adicional de clave, origen, empresa, confirmación o estado requiere corregir la configuración investigada por su dueño, con autorización.
- Las pestañas reducidas pueden ser legítimas. La corrección del catálogo de administración no añade automáticamente permisos a ningún perfil.
- Una UI anterior no envía revocaciones expresas y el backend corregido conserva esas claves. Usar el par de versiones y verificarlo antes de editar perfiles.
- Las validaciones con PostgreSQL aislado quedaron fuera de esta corrida. El flujo bancario y de certificación se comprobó mediante regresiones locales con mocks y por comparación con los parches archivados.

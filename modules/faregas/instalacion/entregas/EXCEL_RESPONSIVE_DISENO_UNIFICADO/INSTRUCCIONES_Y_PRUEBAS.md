# FAREGAS · Excel, responsive y diseño unificado

## Alcance

Actualización directa sobre CORRECCIONES_INTEGRALES_R2. El ZIP contiene un servicio backend de lectura, un índice, los recursos del mismo build de Vite, el instalador, el manifiesto y la evidencia. La migración 017 instalada sigue siendo la base de los flujos de correlativos y reemplazos. Esta instalación no ejecuta SQL.

Consolidado_Datos elimina Tipo Descuento y Orden Trabajo. Referencia de pago identifica las operaciones registradas según el medio de pago, conserva ceros iniciales y vincula las notas al comprobante original cuando corresponde. Conserva las filas y los importes.

La capa visual usa la misma pila de Inicio, ui-sans-serif, system-ui, sans-serif y los fallbacks de emoji Apple Color Emoji, Segoe UI Emoji, Segoe UI Symbol y Noto Color Emoji. La fuente del sistema efectiva depende del navegador y del entorno. La escala usa rem y conserva el zoom.

| Elemento | Tamaño / interlineado | Peso |
|---|---|---|
| Título principal y título de diálogo | 20 / 28 px | 700 |
| Título de sección | 16 / 24 px | 600 |
| Texto operativo, registros y campos | 14 / 20 px | 400 |
| Botones y selectores | 14 / 20 px | 600 |
| Etiquetas y encabezados de tabla | 12 / 16 px | 600 / 700 |

Las superficies blancas neutras usan borde suave #e2e8f0, radio de 12 px y sombra ligera. Los controles usan radio de 8 px, altura mínima de 36 px en escritorio y 40 px en móvil, borde de campo #cbd5e1 y foco #174f91. Los botones conservan los fondos y colores funcionales. Dashboard conserva el color de sus gráficos e indicadores. Login, PDF, representación comercial y plantillas de impresión quedan fuera del alcance.

Solicitudes tenía bordes sin color y un segundo margen dentro del layout. Solicitudes y Reportes limitaban el ancho útil en escritorio. Los listados y formularios usaban alturas, radios y espaciados dispares. La actualización usa el margen del layout de Inicio, unifica dimensiones y mantiene el desplazamiento de tablas dentro de sus contenedores. Las notificaciones, el contador y el selector de sede mantienen la adaptación a móvil.

## Inventario de pantallas

- Inicio, emisión, continuar certificado, rectificación y duplicados.
- Dashboard, reporte financiero y exportación extendida.
- Usuarios, perfiles y permisos.
- Auditoría, solicitudes, anulaciones y notas de crédito.
- Descuentos.
- Configuración de sedes, catálogo, tarifas, empresas y correlativos. Pestañas de disponibilidad, recepciones, Kardex, historial y material por conciliar.
- Facturación, series, comprobantes, clientes y contingencia.
- Inventario, tipos, ventas, transferencias y cobro.
- Sesión, selección de sede, notificaciones y navegación.

El inventario incluye rutas, pestañas y diálogos. Las pruebas de navegador usan respuestas simuladas y no completan operaciones fiscales, cobros, transferencias ni cambios de permisos. Algunas pestañas profundas se revisaron a través de sus componentes y el CSS común, sin ejecutar todas sus acciones por separado.

## Archivos fuente

- Backend (farenetBackend) — modules/faregas/services/faregas-documentos-emitidos-extendido.service.js.
- Diseño (farenetFrontend) — src/modules/faregas/faregas-diseno.css, src/modules/faregas/faregas-tipografia.css, src/modules/faregas/components/FaregasTypography.tsx, src/index.css.
- Diseño y navegación acumulados — src/components/{Header,BackendStatus,NetworkStatus,FaregasNotificationBell}.tsx, src/modules/faregas/views/Dashboard/{MainLayout,FaregasDashboardView,ReportesFinancierosView}.tsx.
- Pantallas — src/modules/faregas/views/{Inicio/InicioView,Inicio/DuplicadoCertificadoModal,SolicitudesOperacion/SolicitudesOperacionView,Auditoria/AuditoriaView,Chips/ChipsView,Configuracion/FaregasConfiguracionView,Descuentos/DescuentosView,Facturacion/FaregasFacturacionView,Usuarios/UsuariosView,SeleccionPlanta/SeleccionPlantaView,NuevoCertificado/NuevoCertificadoView}.tsx y los formularios src/modules/faregas/views/NuevoCertificado/components/NuevoCertificado/{SharedForms,CombustibleOriginalSelect,PagoStep}.tsx.
- Excel — src/modules/faregas/utils/{faregas-documentos-emitidos-extendido,faregas-reporte-financiero,faregas-consolidado-datos-relacionados.test}.ts.

## Pruebas

- Build de TypeScript y Vite aprobado. Pruebas frontend FAREGAS: 814 aprobadas, 4 fallidas. Las mismas cuatro fallaron con las mismas aserciones en una copia de HEAD de test_final: columnas de Líneas de productos, dos comparaciones de formato monetario de cortesía y cálculo SPOT. Esos comportamientos quedan fuera del parche.
- Backend: 10 pruebas dirigidas aprobadas y sintaxis del servicio aprobada. El SQL del Excel ya fue comprobado con PostgreSQL 17.12 aislado en el primer incremental y el servicio conserva su huella.
- Las capturas y mediciones comparan el build local inmediatamente anterior, que ya contiene el trabajo tipográfico, contra el compilado del ZIP. Los JSON muestran rutas, resoluciones, estilos computados y eventuales limitaciones del fixture. El índice de producción se usa como base de compatibilidad de despliegue, no como fuente de capturas con datos reales.
- La prueba aislada de Windows PowerShell 5.1 sustituye las operaciones del proceso productivo por funciones de laboratorio. Las huellas finales y el resultado de HTTPS se comprueban en AWS durante una instalación autorizada.

## Instalación en AWS

Copiar ZIP y .sha256 a C:FAREGASINSTALL. Verificar la huella con la entregada por Codex y ejecutar con FAREGAS activo.

```powershell
$zip = 'C:\FAREGAS\INSTALL\FAREGAS_EXCEL_RESPONSIVE_DISENO_UNIFICADO.zip'
$destino = 'C:\FAREGAS\INSTALL\EXCEL_RESPONSIVE_DISENO_UNIFICADO'
$sha = ((Get-Content -LiteralPath "$zip.sha256" -Raw).Trim() -split '\s+')[0]
if ($sha -cnotmatch '^[0-9A-F]{64}$' -or (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -cne $sha) { throw 'ZIP_NO_COINCIDE' }
if (Test-Path -LiteralPath $destino) { throw 'USE_UN_DIRECTORIO_DE_EXTRACCION_NUEVO' }
Expand-Archive -LiteralPath $zip -DestinationPath $destino
Set-Location -LiteralPath $destino
.\Administrar-ExcelResponsive.ps1 -Accion Prevalidar
```

Continuar únicamente con PREVALIDACION_APROBADA_R2 y autorización de instalación.

```powershell
$id = Get-Date -Format 'yyyyMMdd-HHmmss'
$auth = 'AUTORIZO_FAREGAS_EXCEL_RESPONSIVE'
.\Administrar-ExcelResponsive.ps1 -Accion Instalar -Id $id -Autorizacion $auth
.\Administrar-ExcelResponsive.ps1 -Accion Verificar
```

El instalador guarda el índice y servicio R2, comprueba la identidad del proceso en el puerto 3001 y reinicia exclusivamente Node.js de FAREGAS mediante su tarea programada. Verificar comprueba los archivos, la salud del backend y los hashes servidos por HTTPS.

Si falla la publicación, conservar el ID mostrado y revertir con la misma autorización.

```powershell
.\Administrar-ExcelResponsive.ps1 -Accion Revertir -Id $id -Autorizacion $auth
```

La reversión recupera el índice y el servicio R2. Los recursos publicados con nombres nuevos quedan sin referencia. Los correlativos, reemplazos, reservas y registros permanecen en la base existente.

Resultado del recorrido final — 152 combinaciones de pantalla y resolución, ocho resoluciones, sin desbordamientos registrados ni errores de renderizado. Inicio y Solicitudes comparten borde #e2e8f0, tarjeta de radio 12 px, título 20/28 y control de al menos 40 px en móvil.

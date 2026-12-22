# Archivos modificados

El paquete solo contiene archivos cambiados. No incluye configuración, credenciales ni otros sistemas.

## Backend: 22 archivos en `C:\FAREGAS\BACKEND`

| Archivo | Cambio |
|---|---|
| `modules/faregas/controllers/faregas-certificados-correlativos.controller.js` | Archivar, consultar un número, reemplazos y conciliar material |
| `modules/faregas/controllers/faregas-duplicados.controller.js` | Mensajes claros cuando falta correlativo, hoja o activación |
| `modules/faregas/controllers/faregas-rectificaciones.controller.js` | Mensajes y descarga del PDF marcado u original |
| `modules/faregas/routes/faregas-certificados.routes.js` | Rutas para consultar un número, los reemplazos y el material por conciliar |
| `modules/faregas/services/faregas-certificado-numero.sql.js` (nuevo) | Número original, vigente y del duplicado para listas y reportes |
| `modules/faregas/services/faregas-certificado-reemplazo.service.js` (nuevo) | Regla única del reemplazo: número nuevo, hoja, trazabilidad y anulación del anterior |
| `modules/faregas/services/faregas-certificados.service.js` | Búsqueda por número reemplazado y referencia en el documento |
| `modules/faregas/services/faregas-chips-codigos-disponibles.rules.js` | Códigos de hasta 40 dígitos sin pérdida de cifras |
| `modules/faregas/services/faregas-chips.rules.js` | Validación de códigos largos como texto |
| `modules/faregas/services/faregas-comprobante-impreso.service.js` | El comprobante conserva el número con el que se emitió |
| `modules/faregas/services/faregas-correlativos-alertas.service.js` | Las alertas también se revisan tras un reemplazo |
| `modules/faregas/services/faregas-correlativos-consultas.service.js` | Kardex con origen, filtros, reemplazados, material por conciliar y rangos archivados |
| `modules/faregas/services/faregas-correlativos-kardex.service.js` | Número y material de cada reemplazo según el modo de la sede, conciliación, anular y archivar |
| `modules/faregas/services/faregas-correlativos-rangos.service.js` | Los rangos archivados salen del listado habitual |
| `modules/faregas/services/faregas-correlativos-sede.service.js` | Entrega del número nuevo |
| `modules/faregas/services/faregas-dashboard.service.js` | Números correctos en los listados |
| `modules/faregas/services/faregas-documentos-emitidos-extendido.service.js` | 11 columnas nuevas en Consolidado_Datos |
| `modules/faregas/services/faregas-duplicado-pdf.service.js` | PDF del duplicado con su número nuevo |
| `modules/faregas/services/faregas-duplicados.service.js` | Duplicado con número y hoja nuevos, un solo cobro |
| `modules/faregas/services/faregas-rectificaciones.service.js` | Rectificación con número y hoja nuevos e historial |
| `modules/faregas/services/faregas-reporte-financiero.service.js` | Número correcto y ejecutivo que atendió |
| `modules/faregas/services/faregas-resumen-tributario.service.js` | Número correcto en el resumen |

## Pantallas

Se instalan en una carpeta nueva, `FRONTEND\assets\fg-integral-1194ae15b45849c9`, y se cambia `index.html`. La carpeta anterior se conserva. Los demás archivos se copian de la versión ya instalada.

| Archivo | Cambio |
|---|---|
| `ChipsView-BxUW7SXu.js` | Ingreso por rango de hasta 40 dígitos e importación de Excel más segura |
| `faregas-correlativos-sede.api-kardex01.js` | Consultas nuevas de correlativos |
| `faregas-integral-INTEGRAL.js` | Piezas comunes de reemplazos (archivo nuevo) |
| `FaregasConfiguracionView-DwS8iCKv.js` | Correlativos: material por conciliar, anular, archivar, filtros, origen y reemplazados |
| `fecha-fiscal-dia-RDlkumpO.js` | Columnas del reporte extendido |
| `index-DeMoiB5L.css` | Estilos de los avisos nuevos |
| `InicioView-Dj5D4G5m.js` | Búsqueda por número, aviso de número no válido y duplicados |
| `NuevoCertificadoView-Ck5fL3aV.js` | Rectificación, historial y consulta del certificado |
| `PagoStep-D232dhzd.js` | Validación de códigos largos de chip |
| `ReportesFinancierosView-CpvXC6Pi.js` | Reporte extendido |
| `SolicitudesOperacionView-BccvLS9B.js` | Texto de la solicitud de rectificación |
| `UsuariosView-DBESOZPi.js` | Nombre del permiso de correlativos |

## SQL nuevo: migración 017

Solo tablas `fg_` de FAREGAS. No cambia números, rangos, certificados, sedes ni permisos asignados.

- Tabla nueva `fg_certificado_reemplazo` y vista `fg_certificado_numero`.
- Tabla nueva `fg_correlativo_material_pendiente`: hojas y stickers usados que falta conciliar.
- Columnas de archivo en `fg_correlativo_certificado_sede`.
- Enlace al reemplazo en `fg_correlativo_movimiento` y al duplicado en `fg_correlativo_reserva`.
- `fg_certificado_gnv.numero_chip` pasa de 15 a 120 caracteres. Sin esto se rechazaba un chip de 40 dígitos en el certificado.
- Nuevo texto del permiso "Correlativos: cerrar, anular y archivar rangos". No se asigna a nadie.

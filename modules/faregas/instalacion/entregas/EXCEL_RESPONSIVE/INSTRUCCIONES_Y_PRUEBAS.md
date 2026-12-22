# FAREGAS · Excel y diseño responsive

## Cambios

- Consolidado_Datos retira «Tipo Descuento (BV, FT)» y «Orden Trabajo». «Cortesía / Descuento» y la placa conservan sus columnas.
- «Referencia de Pago» identifica los medios realmente registrados. Los pagos mixtos conservan una sola fila por documento y varios números de operación en la misma celda. La nota de crédito o débito usa la referencia del comprobante original cuando existe el vínculo. La celda queda vacía si no hay número. Las referencias se producen como texto para conservar ceros iniciales.
- En móvil, la campana y el contador permanecen en la barra superior. El panel cabe en la pantalla y permite desplazarse y marcar avisos. Se adaptaron también los indicadores de conexión, los controles de navegación y los contenedores que desbordaban en Inicio, Descuentos, Inventario y Usuarios. Las tablas extensas pueden desplazarse dentro de su área.

## Archivos fuente · test_final

Backend, relativo a farenetBackend

- modules/faregas/services/faregas-documentos-emitidos-extendido.service.js

Frontend, relativos a farenetFrontend

- src/components/BackendStatus.tsx
- src/components/FaregasNotificationBell.tsx
- src/components/Header.tsx
- src/components/NetworkStatus.tsx
- src/index.css
- src/modules/faregas/utils/faregas-reporte-financiero.ts
- src/modules/faregas/utils/faregas-documentos-emitidos-extendido.ts
- src/modules/faregas/utils/faregas-consolidado-datos-relacionados.test.ts
- src/modules/faregas/views/Chips/ChipsView.tsx
- src/modules/faregas/views/Dashboard/MainLayout.tsx
- src/modules/faregas/views/Descuentos/DescuentosView.tsx
- src/modules/faregas/views/Inicio/InicioView.tsx
- src/modules/faregas/views/Usuarios/UsuariosView.tsx

## Pruebas

- TypeScript y Vite completaron npm run build. Se utilizaron VITE_FARENET_LEGACY_ROUTES_ENABLED=false y VITE_API_URL=/api.
- 103 pruebas dirigidas de Vitest aprobadas. Una suite adicional tiene una expectativa previa de 13 columnas en «Líneas de productos», que actualmente contiene 15 desde la incorporación de SPOT. Esa hoja queda fuera de esta corrección.
- En PostgreSQL 17.12 aislado, cuatro resultados esperados del fragmento SQL real. Incluye pagos mixtos, ceros iniciales, rechazo de referencias de otra operación y exclusión de pagos reversados.
- Chromium local con datos sintéticos y tráfico externo bloqueado. Revisar EVIDENCIAS/RESULTADOS_RESPONSIVE.json y las capturas para el resultado por resolución. También se abrieron los modales de duplicado y venta de inventario a 320 y 768 px. Las pruebas no registran transacciones comerciales.
- Prevalidación, reemplazo, reversión y rechazo de una huella desconocida en Windows PowerShell 5.1. La simulación utiliza el R2 exacto y sustituye los controles de proceso de AWS por funciones locales. Las comprobaciones del proceso y la publicación efectiva quedan a cargo del instalador durante la intervención.

## Instalar en AWS

Copiar el ZIP y su archivo .sha256 a C:FAREGASINSTALL. Desde PowerShell con acceso a la tarea FAREGAS-Prevalidacion y a las carpetas FAREGAS, ejecutar con FAREGAS activo.

```powershell
$install = 'C:\FAREGAS\INSTALL'
$zip = Join-Path $install 'FAREGAS_EXCEL_RESPONSIVE.zip'
$origen = Join-Path $install 'EXCEL_RESPONSIVE'
$sha = ((Get-Content -LiteralPath "$zip.sha256" -Raw).Trim() -split '\s+')[0]
if ($sha -cnotmatch '^[0-9A-F]{64}$' -or (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -cne $sha) { throw 'ZIP_NO_COINCIDE' }
if (Test-Path -LiteralPath $origen) { throw 'USE_UN_DIRECTORIO_DE_EXTRACCION_NUEVO' }
Expand-Archive -LiteralPath $zip -DestinationPath $origen
Set-Location -LiteralPath $origen
.\Administrar-ExcelResponsive.ps1 -Accion Prevalidar
```

Verificar también que la huella obtenida coincida con la entregada por Codex. Continuar únicamente si devuelve PREVALIDACION_APROBADA_R2.

```powershell
$id = Get-Date -Format 'yyyyMMdd-HHmmss'
$auth = 'AUTORIZO_FAREGAS_EXCEL_RESPONSIVE'
.\Administrar-ExcelResponsive.ps1 -Accion Instalar -Id $id -Autorizacion $auth
.\Administrar-ExcelResponsive.ps1 -Accion Verificar
```

El instalador respalda los dos archivos sustituidos, publica los recursos nuevos en su propio directorio y reinicia únicamente el Node de FAREGAS del puerto 3001. Verificar comprueba la salud del backend y las huellas del índice y del punto de entrada servidos por HTTPS. La migración 017 aplicada permanece disponible. Este parche no ejecuta SQL.

Para revertir usar el mismo ID de instalación (aparece en INSTALACION_APROBADA).

```powershell
.\Administrar-ExcelResponsive.ps1 -Accion Revertir -Id $id -Autorizacion $auth
```

La reversión restaura el índice y el servicio R2 desde el respaldo. Los recursos con nombres nuevos quedan sin referencia para no afectar otras publicaciones.

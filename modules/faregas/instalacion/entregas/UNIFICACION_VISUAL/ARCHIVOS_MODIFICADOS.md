# FAREGAS · Unificación visual: archivos modificados

Rutas relativas a `farenetFrontend/src`. Comparación contra la copia del código tomada antes de empezar: 4 archivos nuevos y 69 modificados. No hay cambios en `farenetBackend`, SQL, `index.html` ni dependencias.

## Nuevos

- `modules/faregas/faregas-unificacion.css`: fondos, bordes, sombras, pestañas, tablas, filtros y tamaños táctiles.
- `modules/faregas/faregas-modales.css`: estructura común de las ventanas (encabezado, cuerpo con desplazamiento y botones fijos).
- `modules/faregas/utils/useAltoVisible.ts`: ajusta las ventanas al alto visible cuando aparece el teclado.
- `modules/faregas/utils/useConservarDesplazamiento.ts`: conserva el lugar de la página al cerrar una ventana.

## Modificados

### Estructura y estilos generales

- `components/CambiarContrasenaModal.tsx`
- `components/FaregasNotificationBell.tsx`
- `components/Header.tsx`
- `components/HistorialNotificacionesModal.tsx`
- `components/Sidebar.tsx`
- `index.css`
- `modules/faregas/faregas-diseno.css`
- `modules/faregas/faregas-tipografia.css`
- `modules/faregas/views/Dashboard/GenericView.tsx`
- `modules/faregas/views/Dashboard/MainLayout.tsx`
- `modules/faregas/views/components/Paginacion.tsx`

### Inicio, duplicados y notas de crédito

- `modules/faregas/views/Inicio/DuplicadoCertificadoModal.tsx`
- `modules/faregas/views/Inicio/InicioView.tsx`
- `modules/faregas/views/Inicio/NotaCreditoModal.tsx`
- `modules/faregas/views/Inicio/SolicitudNotaCreditoModal.tsx`
- `modules/faregas/views/Inicio/SolicitudOperacionModal.tsx`

### Emisión y rectificación

- `modules/faregas/views/NuevoCertificado/NuevoCertificadoView.tsx`
- `modules/faregas/views/NuevoCertificado/components/NuevoCertificado/CajaStep.tsx`
- `modules/faregas/views/NuevoCertificado/components/NuevoCertificado/ConsultaDescuento.tsx`
- `modules/faregas/views/NuevoCertificado/components/NuevoCertificado/DocumentosElectronicosPanel.tsx`
- `modules/faregas/views/NuevoCertificado/components/NuevoCertificado/EmisionStep.tsx`
- `modules/faregas/views/NuevoCertificado/components/NuevoCertificado/FacturacionStep.tsx`
- `modules/faregas/views/NuevoCertificado/components/NuevoCertificado/PagoStep.tsx`
- `modules/faregas/views/NuevoCertificado/components/NuevoCertificado/PropietarioStep.tsx`
- `modules/faregas/views/NuevoCertificado/components/NuevoCertificado/ReservaChipAdicional.tsx`
- `modules/faregas/views/NuevoCertificado/components/NuevoCertificado/SharedForms.tsx`
- `modules/faregas/views/NuevoCertificado/components/NuevoCertificado/TitularesList.tsx`
- `modules/faregas/views/NuevoCertificado/components/NuevoCertificado/VehiculoStep.tsx`
- `modules/faregas/views/NuevoCertificado/components/NuevoCertificado/VerificacionStep.tsx`
- `modules/faregas/views/NuevoCertificado/components/NuevoCertificado/conformidad/CaracteristicasFinalesStep.tsx`
- `modules/faregas/views/NuevoCertificado/components/NuevoCertificado/conformidad/TipoConformidadStep.tsx`
- `modules/faregas/views/NuevoCertificado/components/NuevoCertificado/glp/ComponentesGlpStep.tsx`
- `modules/faregas/views/NuevoCertificado/components/NuevoCertificado/glp/DatosGlpStep.tsx`
- `modules/faregas/views/NuevoCertificado/components/NuevoCertificado/gnv/InspeccionGnvStep.tsx`
- `modules/faregas/views/NuevoCertificado/faregas-wizard-errores.tsx`

### Configuración, correlativos, Kardex y facturación

- `modules/faregas/views/Configuracion/FaregasConfiguracionView.tsx`
- `modules/faregas/views/Configuracion/TabSedes.tsx`
- `modules/faregas/views/Configuracion/components/CatalogoFiscalImportModal.tsx`
- `modules/faregas/views/Configuracion/components/FormatoAsignadorModal.tsx`
- `modules/faregas/views/Configuracion/components/FormatoDetalleModal.tsx`
- `modules/faregas/views/Configuracion/components/FormatoHtmlVariablesEditor.tsx`
- `modules/faregas/views/Configuracion/components/FormatosVariablesEditor.tsx`
- `modules/faregas/views/Configuracion/components/PlantillaSistemaEditor.tsx`
- `modules/faregas/views/Configuracion/components/ServicioModal.tsx`
- `modules/faregas/views/Configuracion/components/TabCatalogo.tsx`
- `modules/faregas/views/Configuracion/components/TabCategorias.tsx`
- `modules/faregas/views/Configuracion/components/TabCertificadosBase.tsx`
- `modules/faregas/views/Configuracion/components/TabClientesFacturacion.tsx`
- `modules/faregas/views/Configuracion/components/TabCorrelativos.tsx`
- `modules/faregas/views/Configuracion/components/TabDocumentosFacturacion.tsx`
- `modules/faregas/views/Configuracion/components/TabEmpresas.tsx`
- `modules/faregas/views/Configuracion/components/TabFacturacion.tsx`
- `modules/faregas/views/Configuracion/components/TabFormatos.tsx`
- `modules/faregas/views/Configuracion/components/TabProductos.tsx`
- `modules/faregas/views/Configuracion/components/TabSeries.tsx`
- `modules/faregas/views/Configuracion/components/TabTarifas.tsx`
- `modules/faregas/views/Configuracion/components/correlativos/PanelKardex.tsx`
- `modules/faregas/views/Configuracion/components/correlativos/PanelMateriales.tsx`
- `modules/faregas/views/Configuracion/components/correlativos/PanelRecepciones.tsx`
- `modules/faregas/views/Configuracion/components/correlativos/comun.tsx`

### Inventario y chips

- `modules/faregas/views/Chips/ChipScannerInput.tsx`
- `modules/faregas/views/Chips/ChipsView.tsx`
- `modules/faregas/views/Chips/ModalDetalleVentaChips.tsx`
- `modules/faregas/views/Chips/ModalVentaChips.tsx`

### Descuentos, usuarios, auditoría y solicitudes

- `modules/faregas/views/Auditoria/AuditoriaView.tsx`
- `modules/faregas/views/Descuentos/DescuentosView.tsx`
- `modules/faregas/views/Descuentos/components/CodigosListadoModal.tsx`
- `modules/faregas/views/SolicitudesOperacion/SolicitudesOperacionView.tsx`
- `modules/faregas/views/Usuarios/UsuariosView.tsx`

## Cambios que no son solo estilos

Ninguno toca reglas de negocio, permisos, llamadas al servidor ni cálculos:

- Campanita: contador visible, lista con desplazamiento propio y avisos accesibles con teclado.
- Menú del celular: se cierra también con Escape.
- Aviso "Faltan datos" en la emisión: al buscar el campo pendiente ya no abre la campanita por error.
- Lector de chips: recibe el foco sin mover la pantalla.
- Venta de inventario: la lista de requisitos pendientes aparece antes de los botones.
- Botones de cerrar sin texto: ahora tienen nombre para lectores de pantalla.
- Etiquetas escritas en mayúsculas en el código pasaron a minúsculas. Los textos dicen lo mismo.

## Lo que se instala

- `FRONTEND/assets/*`: 58 archivos compilados que van a `C:\FAREGAS\FRONTEND\assets\fg-unificacion-visual-v1`.
- `FRONTEND/index.html`: reemplaza a `C:\FAREGAS\FRONTEND\index.html`.

Las huellas SHA-256 están en `MANIFIESTO.json` y `SHA256SUMS.txt`.

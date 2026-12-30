# Catálogo de endpoints

Generado desde las rutas reales con `herramientas/generar-endpoints.cjs`. Son **398 rutas** en 20 archivos, más tres que define `app.js`: `GET /api/health` (el servicio responde), `GET /api/ready` (la base responde) y `/api-docs` (Swagger).

Cómo leer la columna **Acceso**:

- "Sesión" exige el token de una sesión FAREGAS abierta, con su sede.
- Las claves separadas por punto y coma se exigen todas. Las unidas con "o" son alternativas.
- "Público" no pasa por un control de la ruta. Algunas de esas funciones comprueban el acceso por dentro.
- Muchas funciones comprueban además la sede y permisos más finos dentro del servicio.

## faregas-auth

Archivo: `modules/faregas/routes/faregas-auth.routes.js`

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| POST | `/api/faregas/auth/validar` | Público | `faregas-auth.controller → validar` |
| POST | `/api/faregas/auth/login` | Público | `faregas-auth.controller → login` |
| POST | `/api/faregas/auth/confirmar-planta` | Público | `faregas-auth.controller → confirmarPlanta` |
| POST | `/api/faregas/auth/cambiar-planta` | Sesión | `faregas-auth.controller → cambiarPlanta` |
| POST | `/api/faregas/auth/sesion/refrescar` | Sesión | `faregas-auth.controller → refrescarSesion` |
| POST | `/api/faregas/auth/cambiar-contrasena` | Sesión | `faregas-auth.controller → cambiarContrasena` |
| POST | `/api/faregas/auth/logout` | Sesión | `faregas-auth.controller → logout` |

## faregas

Archivo: `modules/faregas/routes/faregas.routes.js`

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| GET | `/api/faregas/ping` | Público | `health.controller → ping` |

## faregas-usuarios

Archivo: `modules/faregas/routes/faregas-usuarios.routes.js`

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| GET | `/api/faregas/usuarios/nombres` | Sesión | `faregas-usuarios.controller → obtenerNombres` |
| GET | `/api/faregas/usuarios/paginado` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → obtenerUsuariosPaginado` |
| GET | `/api/faregas/usuarios/politica-password` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → obtenerPoliticaPassword` |
| GET | `/api/faregas/usuarios/inventario-credenciales/descargar` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → descargarInventarioRenovado` |
| GET | `/api/faregas/usuarios/mfa/estado` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → obtenerEstadoMfa` |
| POST | `/api/faregas/usuarios/mfa/iniciar-configuracion` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → iniciarConfiguracionMfa` |
| POST | `/api/faregas/usuarios/mfa/confirmar-configuracion` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → confirmarConfiguracionMfa` |
| POST | `/api/faregas/usuarios/mfa/desactivar` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → desactivarMfa` |
| POST | `/api/faregas/usuarios/mfa/reset-admin/:username` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → resetMfaAdmin` |
| GET | `/api/faregas/usuarios/:username/credencial-asignada` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → consultarCredencialAsignada` |
| POST | `/api/faregas/usuarios/:username/revelar-credencial` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → revelarCredencialCustodiada` |
| POST | `/api/faregas/usuarios/:username/generar-credencial-temporal` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → generarCredencialTemporal` |
| GET | `/api/faregas/usuarios` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → obtenerUsuarios` |
| POST | `/api/faregas/usuarios` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → crearUsuario` |
| PUT | `/api/faregas/usuarios/:username` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → actualizarUsuario` |
| PATCH | `/api/faregas/usuarios/:username/password` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → cambiarPassword` |
| POST | `/api/faregas/usuarios/:username/desactivar` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → desactivarUsuario` |
| POST | `/api/faregas/usuarios/:username/activar` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → activarUsuario` |
| DELETE | `/api/faregas/usuarios/:username` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → eliminarUsuario` |
| GET | `/api/faregas/usuarios/permisos` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → obtenerPermisos` |
| GET | `/api/faregas/usuarios/perfiles` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → obtenerPerfiles` |
| GET | `/api/faregas/usuarios/perfiles/:clave/usuarios` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → obtenerUsuariosPorPerfil` |
| POST | `/api/faregas/usuarios/perfiles` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → crearPerfil` |
| PUT | `/api/faregas/usuarios/perfiles/:clave` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → actualizarPerfil` |
| DELETE | `/api/faregas/usuarios/perfiles/:clave` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → eliminarPerfil` |
| GET | `/api/faregas/usuarios/plantas` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → obtenerPlantas` |
| GET | `/api/faregas/usuarios/maestros/persona` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → getMaestrosPersona` |
| GET | `/api/faregas/usuarios/maestros/departamentos/:paisKey` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → getDepartamentos` |
| GET | `/api/faregas/usuarios/maestros/provincias/:departamentoKey` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → getProvincias` |
| GET | `/api/faregas/usuarios/maestros/distritos/:provinciaKey` | Sesión; control `adminMiddleware` | `faregas-usuarios.controller → getDistritos` |

## faregas-notificaciones

Archivo: `modules/faregas/routes/faregas-notificaciones.routes.js`

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| GET | `/api/faregas/notificaciones` | Sesión | `faregas-notificaciones.controller → listar` |
| GET | `/api/faregas/notificaciones/historial` | Sesión | `faregas-notificaciones.controller → historial` |
| GET | `/api/faregas/notificaciones/cortesias/exportar` | Sesión | `faregas-notificaciones.controller → exportarCortesias` |
| GET | `/api/faregas/notificaciones/sin-leer` | Sesión | `faregas-notificaciones.controller → contarSinLeer` |
| PUT | `/api/faregas/notificaciones/:id/leer` | Sesión | `faregas-notificaciones.controller → marcarLeida` |
| PUT | `/api/faregas/notificaciones/leer-todas` | Sesión | `faregas-notificaciones.controller → marcarTodasLeidas` |

## faregas-auditoria

Archivo: `modules/faregas/routes/faregas-auditoria.routes.js`

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| GET | `/api/faregas/auditoria/accesos` | Sesión; control `auditoriaMiddleware` | `faregas-auditoria.controller → listarAccesos` |
| GET | `/api/faregas/auditoria/exportar` | Sesión; control `auditoriaMiddleware` | `faregas-auditoria.controller → exportarAuditoria` |
| GET | `/api/faregas/auditoria/exportar-excel` | Sesión; control `auditoriaMiddleware` | `faregas-auditoria.controller → exportarAuditoria` |

## faregas-solicitudes-operacion

Archivo: `modules/faregas/routes/faregas-solicitudes-operacion.routes.js`

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| GET | `/api/faregas/solicitudes-operacion/certificados/:certificadoId/contexto` | Sesión | `faregas-solicitudes-operacion.controller → contextoCertificado` |
| POST | `/api/faregas/solicitudes-operacion` | Sesión | `faregas-solicitudes-operacion.controller → crear` |
| GET | `/api/faregas/solicitudes-operacion` | Sesión | `faregas-solicitudes-operacion.controller → listar` |
| GET | `/api/faregas/solicitudes-operacion/:id` | Sesión | `faregas-solicitudes-operacion.controller → obtener` |
| POST | `/api/faregas/solicitudes-operacion/:id/aprobar` | Sesión | `faregas-solicitudes-operacion.controller → aprobar` |
| POST | `/api/faregas/solicitudes-operacion/:id/aprobar-y-ejecutar-anulacion-total` | Sesión | `faregas-solicitudes-operacion.controller → aprobarYEjecutarAnulacionTotal` |
| POST | `/api/faregas/solicitudes-operacion/:id/rechazar` | Sesión | `faregas-solicitudes-operacion.controller → rechazar` |
| POST | `/api/faregas/solicitudes-operacion/:id/cancelar` | Sesión | `faregas-solicitudes-operacion.controller → cancelar` |
| POST | `/api/faregas/solicitudes-operacion/:id/ejecutar-anulacion-total` | Sesión | `faregas-solicitudes-operacion.controller → ejecutarAnulacionTotal` |
| POST | `/api/faregas/solicitudes-operacion/:id/ejecutar-anulacion-venta` | Sesión | `faregas-solicitudes-operacion.controller → ejecutarAnulacionVenta` |
| POST | `/api/faregas/solicitudes-operacion/:id/ejecutar-invalidacion-certificado` | Sesión | `faregas-solicitudes-operacion.controller → ejecutarInvalidacionCertificado` |
| POST | `/api/faregas/solicitudes-operacion/:id/ejecutar-rectificacion` | Sesión | `faregas-rectificaciones.controller → ejecutar` |
| POST | `/api/faregas/solicitudes-operacion/:id/ejecutar` | Sesión | `faregas-solicitudes-operacion.controller → ejecutarAnulacionTotal` |
| GET | `/api/faregas/solicitudes-operacion/:id/eventos` | Sesión | `faregas-solicitudes-operacion.controller → historial` |

## faregas-certificados

Archivo: `modules/faregas/routes/faregas-certificados.routes.js`

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| PUT | `/api/faregas/certificados/borradores/:id/chip` | Sesión; `MENU_INICIO` | `faregas-certificado-esquela.controller → bloquearCobro` |
| GET | `/api/faregas/certificados/esquelas/buscar` | Sesión; `FAREGAS_ESQUELA_REGISTRAR` | `faregas-certificado-esquela.controller → buscar` |
| POST | `/api/faregas/certificados/esquelas` | Sesión; `FAREGAS_ESQUELA_REGISTRAR` | `faregas-certificado-esquela.controller → crear` |
| GET | `/api/faregas/certificados/esquelas/documentos/:documentoId` | Sesión; `FAREGAS_ESQUELA_DOCUMENTOS` o `FAREGAS_ESQUELA_REGISTRAR` | `faregas-certificado-esquela.controller → descargarDocumento` |
| GET | `/api/faregas/certificados/esquelas/:id/descargas/:tipo` | Sesión; `FAREGAS_ESQUELA_DOCUMENTOS` | `faregas-certificado-esquela.controller → descargarAsociado` |
| GET | `/api/faregas/certificados/esquelas/:id/historial` | Sesión; `FAREGAS_ESQUELA_HISTORIAL` o `FAREGAS_ESQUELA_REGISTRAR` | `faregas-certificado-esquela.controller → historial` |
| GET | `/api/faregas/certificados/borradores/:id/esquela` | Sesión; `MENU_INICIO` | `faregas-certificado-esquela.controller → resumen` |
| POST | `/api/faregas/certificados/borradores/:id/esquela/documento` | Sesión; `MENU_INICIO`; `FAREGAS_ESQUELA_REGISTRAR` | `faregas-certificado-esquela.controller → subirDocumento` |
| POST | `/api/faregas/certificados/borradores/:id/esquela/emitir` | Sesión; `MENU_INICIO`; `FAREGAS_ESQUELA_EMITIR` | `faregas-certificado-esquela.controller → emitir` |
| POST | `/api/faregas/certificados/borradores/:id/esquela/desaprobar` | Sesión; `MENU_INICIO`; `FAREGAS_ESQUELA_EMITIR` | `faregas-certificado-esquela.controller → desaprobar` |
| GET | `/api/faregas/certificados/borradores/:id/contingencia` | Sesión; `MENU_INICIO` | `faregas-contingencia.controller → contexto` |
| POST | `/api/faregas/certificados/borradores/:id/contingencia/emitir-certificado` | Sesión; `MENU_INICIO` | `faregas-contingencia.controller → emitirSoloCertificado` |
| GET | `/api/faregas/certificados/facturacion/admin/contingencia` | Sesión; `MENU_FACTURACION_COMPROBANTES` | `faregas-contingencia.controller → listar` |
| POST | `/api/faregas/certificados/facturacion/admin/contingencia/:facturacionId/reintentar` | Sesión; `MENU_FACTURACION_COMPROBANTES` | `faregas-contingencia.controller → reintentar` |
| GET | `/api/faregas/certificados/operaciones-disponibles` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → obtenerOperacionesDisponibles` |
| GET | `/api/faregas/certificados/catalogos/verificaciones` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → obtenerCatalogoVerificaciones` |
| GET | `/api/faregas/certificados/tipos` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → obtenerTipos` |
| GET | `/api/faregas/certificados/correlativos-sede/almacen-central` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_CENTRAL_VER` | `faregas-almacen-central.controller → resumen` |
| GET | `/api/faregas/certificados/correlativos-sede/almacen-central/movimientos` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_CENTRAL_VER` | `faregas-almacen-central.controller → movimientos` |
| GET | `/api/faregas/certificados/correlativos-sede/almacen-central/operaciones` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_CENTRAL_VER` | `faregas-almacen-central.controller → operaciones` |
| POST | `/api/faregas/certificados/correlativos-sede/almacen-central/recepciones` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_CENTRAL_VER` y `FAREGAS_CORRELATIVOS_CENTRAL_RECIBIR` | `faregas-almacen-central.controller → recibir` |
| POST | `/api/faregas/certificados/correlativos-sede/almacen-central/recepciones/:solicitud/anular` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_CENTRAL_VER` y `FAREGAS_CORRELATIVOS_CENTRAL_RECIBIR` | `faregas-almacen-central.controller → anularRecepcion` |
| POST | `/api/faregas/certificados/correlativos-sede/almacen-central/distribuciones` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_CENTRAL_VER` y `FAREGAS_CORRELATIVOS_CENTRAL_DISTRIBUIR` | `faregas-almacen-central.controller → distribuir` |
| GET | `/api/faregas/certificados/correlativos-sede/ciclos` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_CENTRAL_VER` | `faregas-correlativos-ciclo.controller → historial` |
| GET | `/api/faregas/certificados/correlativos-sede/ciclos/resumen` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_CENTRAL_VER` y `FAREGAS_CORRELATIVOS_REINICIAR` | `faregas-correlativos-ciclo.controller → resumen` |
| POST | `/api/faregas/certificados/correlativos-sede/ciclos/reinicios` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_CENTRAL_VER` y `FAREGAS_CORRELATIVOS_REINICIAR` | `faregas-correlativos-ciclo.controller → reiniciar` |
| GET | `/api/faregas/certificados/correlativos-sede/rectificaciones` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_RECTIFICAR` | `faregas-correlativos-rectificacion.controller → listar` |
| POST | `/api/faregas/certificados/correlativos-sede/rectificaciones/vista-previa` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_RECTIFICAR` | `faregas-correlativos-rectificacion.controller → vistaPrevia` |
| POST | `/api/faregas/certificados/correlativos-sede/rectificaciones` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_RECTIFICAR` | `faregas-correlativos-rectificacion.controller → iniciar` |
| GET | `/api/faregas/certificados/correlativos-sede/rectificaciones/:id` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_RECTIFICAR` | `faregas-correlativos-rectificacion.controller → detalle` |
| POST | `/api/faregas/certificados/correlativos-sede/rectificaciones/:id/procesar` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_RECTIFICAR` | `faregas-correlativos-rectificacion.controller → procesar` |
| GET | `/api/faregas/certificados/correlativos-sede/central-disponible` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS` | `faregas-almacen-central.controller → disponible` |
| GET | `/api/faregas/certificados/correlativos-sede/catalogo` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS` | `faregas-certificados-correlativos.controller → catalogo` |
| GET | `/api/faregas/certificados/correlativos-sede/disponibilidad` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS` | `faregas-certificados-correlativos.controller → disponibilidad` |
| GET | `/api/faregas/certificados/correlativos-sede/recepciones` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS` | `faregas-certificados-correlativos.controller → listarRecepciones` |
| GET | `/api/faregas/certificados/correlativos-sede/movimientos` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS` | `faregas-certificados-correlativos.controller → listarMovimientos` |
| GET | `/api/faregas/certificados/correlativos-sede/operaciones` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS` | `faregas-certificados-correlativos.controller → listarOperaciones` |
| GET | `/api/faregas/certificados/correlativos-sede/reservas` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS` | `faregas-certificados-correlativos.controller → listarReservas` |
| GET | `/api/faregas/certificados/correlativos-sede/reemplazos` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS` | `faregas-certificados-correlativos.controller → listarReemplazos` |
| GET | `/api/faregas/certificados/correlativos-sede/materiales` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS` | `faregas-certificados-correlativos.controller → listarMateriales` |
| POST | `/api/faregas/certificados/correlativos-sede/materiales/:id/conciliar` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_AJUSTAR` | `faregas-certificados-correlativos.controller → conciliarMaterial` |
| GET | `/api/faregas/certificados/correlativos-sede/eventos` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS` | `faregas-certificados-correlativos.controller → listarEventos` |
| POST | `/api/faregas/certificados/correlativos-sede/ajustes` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_AJUSTAR` | `faregas-certificados-correlativos.controller → registrarAjuste` |
| POST | `/api/faregas/certificados/correlativos-sede/movimientos/:id/compensar` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_COMPENSAR` | `faregas-certificados-correlativos.controller → compensarMovimiento` |
| PUT | `/api/faregas/certificados/correlativos-sede/tipos/:tipo/configuracion` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_CONFIGURAR` | `faregas-certificados-correlativos.controller → configurarTipo` |
| POST | `/api/faregas/certificados/correlativos-sede/sedes/:planta/activar` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_ACTIVAR` | `faregas-certificados-correlativos.controller → activarSede` |
| POST | `/api/faregas/certificados/correlativos-sede/sedes/:planta/desactivar` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_ACTIVAR` | `faregas-certificados-correlativos.controller → desactivarSede` |
| POST | `/api/faregas/certificados/correlativos-sede/:id/regularizar` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_ACTIVAR` | `faregas-certificados-correlativos.controller → regularizarMixto` |
| GET | `/api/faregas/certificados/correlativos-sede/:id/eliminacion` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_CERRAR` | `faregas-certificados-correlativos.controller → evaluarEliminacion` |
| POST | `/api/faregas/certificados/correlativos-sede/:id/anular` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_CERRAR` | `faregas-certificados-correlativos.controller → anularRecepcion` |
| POST | `/api/faregas/certificados/correlativos-sede/:id/archivar` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_CERRAR` | `faregas-certificados-correlativos.controller → archivarRango` |
| GET | `/api/faregas/certificados/correlativos-sede` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS` | `faregas-certificados-correlativos.controller → listarRangosSede` |
| GET | `/api/faregas/certificados/correlativos-sede/resumen` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS` | `faregas-certificados-correlativos.controller → resumenRangosSede` |
| GET | `/api/faregas/certificados/correlativos-sede/auditoria` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS` | `faregas-certificados-correlativos.controller → auditarRangosSede` |
| GET | `/api/faregas/certificados/correlativos-sede/sugerencia` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS` | `faregas-certificados-correlativos.controller → sugerirRangoSede` |
| POST | `/api/faregas/certificados/correlativos-sede` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS` | `faregas-almacen-central.controller → distribuir` |
| PATCH | `/api/faregas/certificados/correlativos-sede/:id` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS` | `faregas-certificados-correlativos.controller → editarRangoSede` |
| PATCH | `/api/faregas/certificados/correlativos-sede/:id/cerrar` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_CERRAR` | `faregas-certificados-correlativos.controller → cerrarRangoSede` |
| GET | `/api/faregas/certificados/correlativos` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS` | `faregas-certificados.controller → obtenerCorrelativos` |
| GET | `/api/faregas/certificados/correlativos/:plantaKey/:tipo` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS` | `faregas-certificados.controller → obtenerRangoActivo` |
| POST | `/api/faregas/certificados/correlativos` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS` | `faregas-certificados-correlativos.controller → modeloAnteriorRetirado` |
| PATCH | `/api/faregas/certificados/correlativos/:id` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS` | `faregas-certificados-correlativos.controller → modeloAnteriorRetirado` |
| PATCH | `/api/faregas/certificados/correlativos/:id/cerrar` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_CERRAR` | `faregas-certificados.controller → cerrarRango` |
| GET | `/api/faregas/certificados/correlativos-plan/auditoria` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_ACCESO_GLOBAL_SEDES` | `faregas-certificados.controller → auditarCorrelativos` |
| GET | `/api/faregas/certificados/correlativos-plan/plan` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_ACCESO_GLOBAL_SEDES` | `faregas-certificados.controller → obtenerPlanCorrelativos` |
| POST | `/api/faregas/certificados/correlativos-plan/aplicar` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS`; `FAREGAS_CORRELATIVOS_ACTIVAR` | `faregas-certificados-correlativos.controller → modeloAnteriorRetirado` |
| GET | `/api/faregas/certificados/correlativos-plan/siguiente` | Sesión; `MENU_CONFIGURACION_CORRELATIVOS` | `faregas-certificados.controller → sugerirSiguienteRango` |
| GET | `/api/faregas/certificados/numeros/:numero` | Sesión; `MENU_INICIO` | `faregas-certificados-correlativos.controller → consultarNumero` |
| GET | `/api/faregas/certificados/borradores` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → obtenerBorradores` |
| POST | `/api/faregas/certificados/borradores` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → crearBorrador` |
| GET | `/api/faregas/certificados/borradores/:id` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → obtenerBorradorCompleto` |
| PATCH | `/api/faregas/certificados/borradores/:id` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → actualizarBorrador` |
| PATCH | `/api/faregas/certificados/borradores/:id/paso` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → actualizarPasoBorrador` |
| PATCH | `/api/faregas/certificados/borradores/:id/anular` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → anularBorrador` |
| GET | `/api/faregas/certificados/borradores/:id/chip` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → obtenerChipBorrador` |
| PUT | `/api/faregas/certificados/borradores/:id/chip` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → seleccionarChipBorrador` |
| PUT | `/api/faregas/certificados/borradores/:id/vehiculo` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → guardarVehiculoBorrador` |
| PUT | `/api/faregas/certificados/borradores/:id/vehiculo/confirmar` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → confirmarVehiculoBorrador` |
| POST | `/api/faregas/certificados/borradores/:id/titulares` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → agregarTitular` |
| PATCH | `/api/faregas/certificados/borradores/:id/titulares/:titularId` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → actualizarTitular` |
| DELETE | `/api/faregas/certificados/borradores/:id/titulares/:titularId` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → eliminarTitular` |
| PUT | `/api/faregas/certificados/borradores/:id/gnv` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → guardarGNV` |
| PUT | `/api/faregas/certificados/borradores/:id/gnv/componentes` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → guardarGNVComponentes` |
| PUT | `/api/faregas/certificados/borradores/:id/gnv/verificaciones` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → guardarGNVVerificaciones` |
| GET | `/api/faregas/certificados/borradores/:id/gnv` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → obtenerGNV` |
| PUT | `/api/faregas/certificados/borradores/:id/glp` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → guardarGLP` |
| PUT | `/api/faregas/certificados/borradores/:id/glp/componentes` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → guardarGLPComponentes` |
| PUT | `/api/faregas/certificados/borradores/:id/glp/verificaciones` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → guardarGLPVerificaciones` |
| GET | `/api/faregas/certificados/borradores/:id/glp` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → obtenerGLP` |
| PUT | `/api/faregas/certificados/borradores/:id/conformidad` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → guardarConformidad` |
| GET | `/api/faregas/certificados/borradores/:id/conformidad` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → obtenerConformidad` |
| GET | `/api/faregas/certificados/borradores/:id/cupo-correlativo` | Sesión; `MENU_INICIO` | `faregas-certificados-correlativos.controller → consultarCupo` |
| GET | `/api/faregas/certificados/borradores/:id/pagos` | Sesión; `MENU_INICIO` | `faregas-pagos.controller → obtenerPagos` |
| PUT | `/api/faregas/certificados/borradores/:id/pagos` | Sesión; `MENU_INICIO` | `faregas-pagos.controller → guardarPagos` |
| POST | `/api/faregas/certificados/borradores/:id/pagos/confirmar` | Sesión; `MENU_INICIO` | `faregas-pagos.controller → confirmarCobros` |
| POST | `/api/faregas/certificados/borradores/:id/pagos/:pagoId/revertir` | Sesión; `MENU_INICIO` | `faregas-pagos.controller → revertirCobroBorrador` |
| GET | `/api/faregas/certificados/facturacion/admin/documentos` | Sesión; `MENU_FACTURACION_COMPROBANTES` | `faregas-facturacion-admin.controller → listar` |
| GET | `/api/faregas/certificados/facturacion/admin/readiness` | Sesión; `MENU_FACTURACION_COMPROBANTES` | `faregas-nubefact-readiness.controller → obtenerPanel` |
| GET | `/api/faregas/certificados/facturacion/admin/documentos/:facturacionId` | Sesión; `MENU_FACTURACION_COMPROBANTES` | `faregas-facturacion-admin.controller → obtenerDetalle` |
| POST | `/api/faregas/certificados/facturacion/admin/documentos/:facturacionId/detraccion-constancia` | Sesión; `MENU_FACTURACION_COMPROBANTES` | `faregas-facturacion-admin.controller → registrarConstanciaDetraccion` |
| GET | `/api/faregas/certificados/borradores/:id/facturacion` | Sesión; `MENU_INICIO` | `faregas-facturacion.controller → obtener` |
| GET | `/api/faregas/certificados/borradores/:id/facturacion/preflight` | Sesión; `MENU_INICIO` | `faregas-facturacion.controller → preflight` |
| PUT | `/api/faregas/certificados/borradores/:id/facturacion` | Sesión; `MENU_INICIO` | `faregas-facturacion.controller → guardar` |
| POST | `/api/faregas/certificados/borradores/:id/facturacion/emitir` | Sesión; `MENU_INICIO` | `faregas-facturacion.controller → emitir` |
| GET | `/api/faregas/certificados/borradores/:id/facturacion/documentos` | Sesión; `MENU_INICIO` | `faregas-documentos-electronicos.controller → listar` |
| GET | `/api/faregas/certificados/borradores/:id/facturacion/notas/contexto` | Sesión; `MENU_INICIO` | `faregas-documentos-electronicos.controller → obtenerContextoNotaCredito` |
| POST | `/api/faregas/certificados/borradores/:id/facturacion/consultar` | Sesión; `MENU_INICIO` | `faregas-documentos-electronicos.controller → consultarComprobante` |
| POST | `/api/faregas/certificados/borradores/:id/facturacion/notas` | Sesión; `MENU_INICIO` | `faregas-documentos-electronicos.controller → emitirNota` |
| POST | `/api/faregas/certificados/borradores/:id/facturacion/notas/:tipo/:notaId/consultar` | Sesión; `MENU_INICIO` | `faregas-documentos-electronicos.controller → consultarNota` |
| POST | `/api/faregas/certificados/borradores/:id/facturacion/notas/:tipo/:notaId/emitir` | Sesión; `MENU_INICIO` | `faregas-documentos-electronicos.controller → reintentarNota` |
| GET | `/api/faregas/certificados/borradores/:id/facturacion/notas/credito/:notaId/pdf` | Sesión; `MENU_INICIO` | `faregas-documentos-electronicos.controller → descargarPdfNotaCredito` |
| POST | `/api/faregas/certificados/borradores/:id/facturacion/anulaciones` | Sesión; `MENU_INICIO` | `faregas-documentos-electronicos.controller → generarAnulacion` |
| POST | `/api/faregas/certificados/borradores/:id/facturacion/anulaciones/:anulacionId/consultar` | Sesión; `MENU_INICIO` | `faregas-documentos-electronicos.controller → consultarAnulacion` |
| GET | `/api/faregas/certificados/borradores/:id/facturacion/pdf` | Sesión; `MENU_INICIO` | `faregas-facturacion.controller → descargarPdfFaregas` |
| GET | `/api/faregas/certificados/borradores/:id/facturacion/pdf-nubefact` | Sesión; `MENU_INICIO` | `faregas-facturacion.controller → descargarPdfNubefact` |
| GET | `/api/faregas/certificados/borradores/:id/facturacion/html` | Sesión; `MENU_INICIO` | `faregas-facturacion.controller → obtenerHtmlFaregas` |
| POST | `/api/faregas/certificados/borradores/:id/facturacion/regenerar-pdf` | Sesión; `MENU_INICIO` | `faregas-facturacion.controller → regenerarPdfFaregas` |
| GET | `/api/faregas/certificados/facturacion/documentos/:origen/:documentoId/:formato` | Sesión; `MENU_INICIO` o `MENU_FACTURACION_COMPROBANTES` o `MENU_CHIPS_VENTAS` o `FAREGAS_SOLICITUD_VER` | `faregas-documentos-electronicos.controller → descargarDocumentoElectronico` |
| GET | `/api/faregas/certificados/facturacion/:facturacionId/pdf` | Sesión; `MENU_FACTURACION_COMPROBANTES` | `faregas-facturacion.controller → descargarPdfFaregasPorFacturacionId` |
| POST | `/api/faregas/certificados/facturacion/:facturacionId/regenerar-pdf` | Sesión; `MENU_FACTURACION_COMPROBANTES` | `faregas-facturacion.controller → regenerarPdfFaregasPorFacturacionId` |
| GET | `/api/faregas/certificados/borradores/:id/previsualizacion` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → obtenerPrevisualizacion` |
| GET | `/api/faregas/certificados/borradores/:id/certificado/pdf` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → descargarPdfCertificado` |
| GET | `/api/faregas/certificados/borradores/:id/validar-emision` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → validarEmision` |
| POST | `/api/faregas/certificados/borradores/:id/emitir` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → emitir` |
| PUT | `/api/faregas/certificados/borradores/:id/snapshot` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → guardarTaller` |
| GET | `/api/faregas/certificados/talleres` | Sesión; `MENU_INICIO` | `faregas-certificados.controller → obtenerTalleresActivos` |
| GET | `/api/faregas/certificados/:id/rectificacion/contexto` | Sesión; `MENU_INICIO` | `faregas-rectificaciones.controller → contexto` |
| GET | `/api/faregas/certificados/:id/rectificacion/historial` | Sesión; `MENU_INICIO` | `faregas-rectificaciones.controller → historial` |
| POST | `/api/faregas/certificados/:id/rectificacion/previsualizacion` | Sesión; `MENU_INICIO` | `faregas-rectificaciones.controller → previsualizar` |
| POST | `/api/faregas/certificados/:id/rectificacion/directa` | Sesión; `MENU_INICIO` | `faregas-rectificaciones.controller → ejecutarDirecta` |
| POST | `/api/faregas/certificados/:id/rectificacion` | Sesión; `MENU_INICIO` | `faregas-rectificaciones.controller → crear` |
| GET | `/api/faregas/certificados/:id/rectificacion/versiones/:versionId/pdf` | Sesión; `MENU_INICIO` | `faregas-rectificaciones.controller → descargarPdfVersion` |

## faregas-duplicados

Archivo: `modules/faregas/routes/faregas-duplicados.routes.js`

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| GET | `/api/faregas/duplicados/tipos` | Sesión; `MENU_INICIO` | `faregas-duplicados.controller → listarTipos` |
| GET | `/api/faregas/duplicados/buscar` | Sesión; `MENU_INICIO` | `faregas-duplicados.controller → buscar` |
| GET | `/api/faregas/duplicados/historial` | Sesión; `MENU_INICIO` | `faregas-duplicados.controller → listarHistorial` |
| POST | `/api/faregas/duplicados` | Sesión; `MENU_INICIO` | `faregas-duplicados.controller → crear` |
| GET | `/api/faregas/duplicados/:id` | Sesión; `MENU_INICIO` | `faregas-duplicados.controller → obtener` |
| POST | `/api/faregas/duplicados/:id/procesar` | Sesión; `MENU_INICIO` | `faregas-duplicados.controller → procesar` |
| GET | `/api/faregas/duplicados/:id/vista` | Sesión; `MENU_INICIO` | `faregas-duplicados.controller → verVista` |
| GET | `/api/faregas/duplicados/:id/pdf` | Sesión; `MENU_INICIO` | `faregas-duplicados.controller → descargarPdf` |
| GET | `/api/faregas/duplicados/:id/comprobante/pdf` | Sesión; `MENU_INICIO` | `faregas-duplicados.controller → descargarComprobante` |
| GET | `/api/faregas/duplicados/:id/comprobante/pdf-faregas` | Sesión; `MENU_INICIO` | `faregas-duplicados.controller → descargarPdfComercial` |

## faregas-clientes

Archivo: `modules/faregas/routes/faregas-clientes.routes.js`

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| GET | `/api/faregas/clientes` | Sesión; `MENU_FACTURACION_CLIENTES` | `faregas-clientes.controller → listarClientes` |
| GET | `/api/faregas/clientes/documento/:tipoDocumento/:nroDocumento` | Sesión; `MENU_INICIO` o `MENU_CHIPS_VENTAS` o `MENU_FACTURACION_CLIENTES` | `faregas-clientes.controller → obtenerClientePorDocumento` |
| GET | `/api/faregas/clientes/autocompletar/:tipoDocumento/:nroDocumento` | Sesión; `MENU_INICIO` o `MENU_CHIPS_VENTAS` o `MENU_FACTURACION_CLIENTES` | `faregas-clientes.controller → autocompletarPersona` |
| GET | `/api/faregas/clientes/consultar-documento` | Sesión; `MENU_INICIO` o `MENU_CHIPS_VENTAS` o `MENU_FACTURACION_CLIENTES` o `MENU_USUARIOS` o `MENU_CONFIGURACION_EMPRESAS` o `MENU_DESCUENTOS` | `faregas-clientes.controller → consultarDocumento` |
| GET | `/api/faregas/clientes/consultar-documento/:documento` | Sesión; `MENU_INICIO` o `MENU_CHIPS_VENTAS` o `MENU_FACTURACION_CLIENTES` o `MENU_USUARIOS` o `MENU_CONFIGURACION_EMPRESAS` o `MENU_DESCUENTOS` | `faregas-clientes.controller → consultarDocumento` |
| GET | `/api/faregas/clientes/vehiculo/:placa` | Sesión; `MENU_INICIO` o `MENU_CHIPS_VENTAS` o `MENU_FACTURACION_CLIENTES` | `faregas-clientes.controller → consultarVehiculoPorPlaca` |
| POST | `/api/faregas/clientes` | Sesión; `MENU_INICIO` o `MENU_CHIPS_VENTAS` o `MENU_FACTURACION_CLIENTES` | `faregas-clientes.controller → crearCliente` |
| PATCH | `/api/faregas/clientes/:id` | Sesión; `MENU_INICIO` o `MENU_CHIPS_VENTAS` o `MENU_FACTURACION_CLIENTES` | `faregas-clientes.controller → actualizarCliente` |

## faregas-tarifas

Archivo: `modules/faregas/routes/faregas-tarifas.routes.js`

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| GET | `/api/faregas/tarifas` | Sesión | `faregas-tarifas.controller → obtenerTarifasPorPlanta` |

## faregas-config

Archivo: `modules/faregas/routes/faregas-config.routes.js`

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| GET | `/api/faregas/config/sedes` | Sesión; `CONFIGURACION_SEDES` | `faregas-config.controller → getSedes` |
| POST | `/api/faregas/config/sedes` | Sesión; `CONFIGURACION_SEDES` | `faregas-config.controller → crearSede` |
| PUT | `/api/faregas/config/sedes/:key` | Sesión; `CONFIGURACION_SEDES` | `faregas-config.controller → editarSede` |
| PUT | `/api/faregas/config/sedes/:key/estado` | Sesión; `CONFIGURACION_SEDES` | `faregas-config.controller → cambiarEstadoSede` |
| GET | `/api/faregas/config/empresas` | Sesión; `CONFIGURACION_EMPRESAS` | `faregas-config.controller → getEmpresas` |
| GET | `/api/faregas/config/empresas/sedes` | Sesión; `CONFIGURACION_EMPRESAS` | `faregas-config.controller → getSedesEmpresas` |
| POST | `/api/faregas/config/empresas` | Sesión; `CONFIGURACION_EMPRESAS` | `faregas-config.controller → crearEmpresa` |
| PUT | `/api/faregas/config/empresas/:key` | Sesión; `CONFIGURACION_EMPRESAS` | `faregas-config.controller → editarEmpresa` |
| PUT | `/api/faregas/config/empresas/:key/estado` | Sesión; `CONFIGURACION_EMPRESAS` | `faregas-config.controller → cambiarEstadoEmpresa` |
| PUT | `/api/faregas/config/sedes/:key/empresa` | Sesión; `CONFIGURACION_EMPRESAS` | `faregas-config.controller → asignarEmpresaSede` |
| PUT | `/api/faregas/config/sedes/:key/contacto` | Sesión; `CONFIGURACION_EMPRESAS` | `faregas-config.controller → actualizarContactoSede` |
| GET | `/api/faregas/config/servicios` | Sesión; `CONFIGURACION_SERVICIOS` o `CONFIGURACION_PRODUCTOS` | `faregas-config.controller → getServicios` |
| GET | `/api/faregas/config/servicios/sedes` | Sesión; `CONFIGURACION_SERVICIOS` o `CONFIGURACION_PRODUCTOS` | `faregas-config.controller → obtenerSedesPorServicio` |
| POST | `/api/faregas/config/servicios` | Sesión; `CONFIGURACION_SERVICIOS` | `faregas-config.controller → crearServicio` |
| PUT | `/api/faregas/config/servicios/:id` | Sesión; `CONFIGURACION_SERVICIOS` | `faregas-config.controller → editarServicio` |
| PUT | `/api/faregas/config/servicios/:id/estado` | Sesión; `CONFIGURACION_SERVICIOS` | `faregas-config.controller → cambiarEstadoServicio` |
| PUT | `/api/faregas/config/servicios/:id/formato` | Sesión; `CONFIGURACION_SERVICIOS` | `faregas-config.controller → asignarFormato` |
| POST | `/api/faregas/config/servicios/:id/formato/variante` | Sesión; `CONFIGURACION_SERVICIOS` | `faregas-config.controller → crearVarianteParaServicio` |
| GET | `/api/faregas/config/categorias` | Sesión; `CONFIGURACION_CATEGORIAS` o `CONFIGURACION_SERVICIOS` o `CONFIGURACION_PRODUCTOS` | `faregas-config.controller → getCategorias` |
| POST | `/api/faregas/config/categorias` | Sesión; `CONFIGURACION_CATEGORIAS` | `faregas-config.controller → crearCategoria` |
| PUT | `/api/faregas/config/categorias/:id` | Sesión; `CONFIGURACION_CATEGORIAS` | `faregas-config.controller → editarCategoria` |
| PUT | `/api/faregas/config/categorias/:id/estado` | Sesión; `CONFIGURACION_CATEGORIAS` | `faregas-config.controller → cambiarEstadoCategoria` |
| GET | `/api/faregas/config/categorias/:id/impacto` | Sesión; `CONFIGURACION_CATEGORIAS` | `faregas-config.controller → obtenerImpactoCategoria` |
| DELETE | `/api/faregas/config/categorias/:id` | Sesión; `CONFIGURACION_CATEGORIAS` | `faregas-config.controller → eliminarCategoria` |
| GET | `/api/faregas/config/productos` | Sesión; `CONFIGURACION_PRODUCTOS` | `faregas-productos.controller → listar` |
| GET | `/api/faregas/config/productos/por-categoria` | Sesión; `CONFIGURACION_PRODUCTOS` | `faregas-productos.controller → listarPorCategoria` |
| POST | `/api/faregas/config/productos` | Sesión; `CONFIGURACION_PRODUCTOS` | `faregas-productos.controller → crear` |
| PUT | `/api/faregas/config/productos/:id` | Sesión; `CONFIGURACION_PRODUCTOS` | `faregas-productos.controller → editar` |
| PUT | `/api/faregas/config/productos/:id/estado` | Sesión; `CONFIGURACION_PRODUCTOS` | `faregas-productos.controller → cambiarEstado` |
| GET | `/api/faregas/config/productos/:id/impacto` | Sesión; `CONFIGURACION_PRODUCTOS` | `faregas-productos.controller → obtenerImpacto` |
| DELETE | `/api/faregas/config/productos/:id` | Sesión; `CONFIGURACION_PRODUCTOS` | `faregas-productos.controller → eliminar` |
| GET | `/api/faregas/config/tarifas/sedes` | Sesión; `CONFIGURACION_TARIFAS` | `faregas-tarifas-admin.controller → listarSedes` |
| GET | `/api/faregas/config/tarifas/servicios-disponibles` | Sesión; `CONFIGURACION_TARIFAS` | `faregas-tarifas-admin.controller → listarServiciosDisponibles` |
| GET | `/api/faregas/config/tarifas/productos` | Sesión; `CONFIGURACION_TARIFAS` | `faregas-tarifas-admin.controller → buscarProductos` |
| GET | `/api/faregas/config/tarifas` | Sesión; `CONFIGURACION_TARIFAS` | `faregas-tarifas-admin.controller → listar` |
| GET | `/api/faregas/config/nubefact/readiness` | Sesión; `CONFIGURACION_TARIFAS` | `faregas-nubefact-readiness.controller → obtenerPanel` |
| POST | `/api/faregas/config/tarifas/importar/previsualizar` | Sesión; `CONFIGURACION_TARIFAS` | `faregas-nubefact-readiness.controller → previsualizarCatalogo` |
| POST | `/api/faregas/config/tarifas/importar/aplicar` | Sesión; `CONFIGURACION_TARIFAS` | `faregas-nubefact-readiness.controller → aplicarCatalogo` |
| POST | `/api/faregas/config/tarifas` | Sesión; `CONFIGURACION_TARIFAS` | `faregas-tarifas-admin.controller → crear` |
| PUT | `/api/faregas/config/tarifas/:id` | Sesión; `CONFIGURACION_TARIFAS` | `faregas-tarifas-admin.controller → editar` |
| PUT | `/api/faregas/config/tarifas/:id/estado` | Sesión; `CONFIGURACION_TARIFAS` | `faregas-tarifas-admin.controller → cambiarEstado` |
| GET | `/api/faregas/config/series/sedes` | Sesión; `MENU_FACTURACION_SERIES` | `faregas-series.controller → listarSedes` |
| GET | `/api/faregas/config/series/maestro` | Sesión; `MENU_FACTURACION_SERIES` | `faregas-series.controller → listarMaestro` |
| GET | `/api/faregas/config/series` | Sesión; `MENU_FACTURACION_SERIES` | `faregas-series.controller → listar` |
| POST | `/api/faregas/config/series` | Sesión; `MENU_FACTURACION_SERIES` | `faregas-series.controller → crear` |
| PUT | `/api/faregas/config/series/:id` | Sesión; `MENU_FACTURACION_SERIES` | `faregas-series.controller → editar` |
| PUT | `/api/faregas/config/series/:id/estado` | Sesión; `MENU_FACTURACION_SERIES` | `faregas-series.controller → cambiarEstado` |
| PUT | `/api/faregas/config/series/:id/confirmacion-produccion` | Sesión; `MENU_FACTURACION_SERIES` | `faregas-series.controller → confirmarProduccion` |

## faregas-descuentos

Archivo: `modules/faregas/routes/faregas-descuentos.routes.js`

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| POST | `/api/faregas/descuentos/consultar` | Sesión; `MENU_INICIO` | `faregas-descuentos.controller → consultarDescuento` |
| GET | `/api/faregas/descuentos/borradores/:certificadoId/disponibles` | Sesión; `MENU_INICIO` | `faregas-descuentos.controller → listarDescuentosDisponibles` |
| GET | `/api/faregas/descuentos/borradores/:certificadoId` | Sesión; `MENU_INICIO` | `faregas-descuentos.controller → obtenerDescuentoBorrador` |
| PUT | `/api/faregas/descuentos/borradores/:certificadoId/aplicar` | Sesión; `MENU_INICIO` | `faregas-descuentos.controller → aplicarDescuentoBorrador` |
| DELETE | `/api/faregas/descuentos/borradores/:certificadoId/aplicar` | Sesión; `MENU_INICIO` | `faregas-descuentos.controller → quitarDescuentoBorrador` |
| GET | `/api/faregas/descuentos/maestros` | Sesión; `MENU_DESCUENTOS` y `DESCUENTOS_ADMINISTRAR` | `faregas-descuentos.controller → obtenerMaestros` |
| GET | `/api/faregas/descuentos` | Sesión; `MENU_DESCUENTOS` y `DESCUENTOS_ADMINISTRAR` | `faregas-descuentos.controller → listarDescuentos` |
| POST | `/api/faregas/descuentos` | Sesión; `MENU_DESCUENTOS` y `DESCUENTOS_ADMINISTRAR` | `faregas-descuentos.controller → crearDescuento` |
| GET | `/api/faregas/descuentos/:id` | Sesión; `MENU_DESCUENTOS` y `DESCUENTOS_ADMINISTRAR` | `faregas-descuentos.controller → obtenerDetalle` |
| PUT | `/api/faregas/descuentos/:id` | Sesión; `MENU_DESCUENTOS` y `DESCUENTOS_ADMINISTRAR` | `faregas-descuentos.controller → actualizarDescuento` |
| PATCH | `/api/faregas/descuentos/:id/estado` | Sesión; `MENU_DESCUENTOS` y `DESCUENTOS_ADMINISTRAR` | `faregas-descuentos.controller → cambiarEstadoDescuento` |
| GET | `/api/faregas/descuentos/:id/impacto` | Sesión; `MENU_DESCUENTOS` y `DESCUENTOS_ADMINISTRAR` | `faregas-descuentos.controller → impactoDescuento` |
| DELETE | `/api/faregas/descuentos/:id` | Sesión; `MENU_DESCUENTOS` y `DESCUENTOS_ADMINISTRAR` | `faregas-descuentos.controller → eliminarDescuento` |
| PUT | `/api/faregas/descuentos/:id/reglas` | Sesión; `MENU_DESCUENTOS` y `DESCUENTOS_ADMINISTRAR` | `faregas-descuentos.controller → guardarReglasDescuento` |
| GET | `/api/faregas/descuentos/:id/codigos` | Sesión; `MENU_DESCUENTOS` y `DESCUENTOS_ADMINISTRAR` | `faregas-descuentos.controller → listarCodigos` |
| POST | `/api/faregas/descuentos/:id/codigos/lote` | Sesión; `MENU_DESCUENTOS` y `DESCUENTOS_ADMINISTRAR` | `faregas-descuentos.controller → generarLoteCodigos` |
| POST | `/api/faregas/descuentos/:id/codigos/importar` | Sesión; `MENU_DESCUENTOS` y `DESCUENTOS_ADMINISTRAR` | `faregas-descuentos.controller → importarCodigos` |
| POST | `/api/faregas/descuentos/:id/codigos` | Sesión; `MENU_DESCUENTOS` y `DESCUENTOS_ADMINISTRAR` | `faregas-descuentos.controller → crearCodigo` |
| PUT | `/api/faregas/descuentos/codigos/:id` | Sesión; `MENU_DESCUENTOS` y `DESCUENTOS_ADMINISTRAR` | `faregas-descuentos.controller → actualizarCodigo` |
| PATCH | `/api/faregas/descuentos/codigos/:id/estado` | Sesión; `MENU_DESCUENTOS` y `DESCUENTOS_ADMINISTRAR` | `faregas-descuentos.controller → cambiarEstadoCodigo` |

## faregas-pagos

Archivo: `modules/faregas/routes/faregas-pagos.routes.js`

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| GET | `/api/faregas/pagos/maestros` | Sesión; `MENU_INICIO` o `MENU_CHIPS_VENTAS` | `faregas-pagos.controller → obtenerMaestros` |
| POST | `/api/faregas/pagos/devoluciones` | Sesión | `faregas-pagos.controller → confirmarDevolucion` |

## faregas-chips

Archivo: `modules/faregas/routes/faregas-chips.routes.js`

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| GET | `/api/faregas/chips/productos/catalogos` | Sesión; `MENU_CHIPS_TIPOS` o `MENU_CHIPS_INVENTARIO`; `CHIPS_VER` o `CHIPS_CONFIGURAR` | `faregas-chips.controller → catalogosProductosInventariables` |
| GET | `/api/faregas/chips/productos` | Sesión; `MENU_CHIPS_TIPOS` o `MENU_CHIPS_INVENTARIO`; `CHIPS_VER` o `CHIPS_CONFIGURAR` | `faregas-chips.controller → listarProductosInventariables` |
| GET | `/api/faregas/chips/productos/venta` | Sesión; `MENU_CHIPS_VENTAS`; `CHIPS_VER` | `faregas-chips.controller → listarProductosVendibles` |
| POST | `/api/faregas/chips/productos` | Sesión; `MENU_CHIPS_TIPOS`; `CHIPS_CONFIGURAR` | `faregas-chips.controller → crearProductoInventariable` |
| PUT | `/api/faregas/chips/productos/:id` | Sesión; `MENU_CHIPS_TIPOS`; `CHIPS_CONFIGURAR` | `faregas-chips.controller → editarProductoInventariable` |
| GET | `/api/faregas/chips/productos/:id/impacto` | Sesión; `MENU_CHIPS_TIPOS`; `CHIPS_CONFIGURAR` | `faregas-chips.controller → impactoProductoInventariable` |
| DELETE | `/api/faregas/chips/productos/:id` | Sesión; `MENU_CHIPS_TIPOS`; `CHIPS_CONFIGURAR` | `faregas-chips.controller → eliminarProductoInventariable` |
| GET | `/api/faregas/chips` | Sesión; `MENU_CHIPS_INVENTARIO`; `CHIPS_VER` | `faregas-chips.controller → listar` |
| GET | `/api/faregas/chips/resumen` | Sesión; `MENU_CHIPS_INVENTARIO`; `CHIPS_VER` | `faregas-chips.controller → resumen` |
| GET | `/api/faregas/chips/disponibilidad/:numeroChip` | Sesión; `MENU_INICIO` o `MENU_CHIPS_INVENTARIO` | `faregas-chips.controller → consultarDisponibilidad` |
| GET | `/api/faregas/chips/almacen-central` | Sesión; `MENU_CHIPS_INVENTARIO`; `FAREGAS_CHIPS_CENTRAL_VER` | `faregas-chips.controller → almacenCentral` |
| GET | `/api/faregas/chips/almacen-central/kardex` | Sesión; `MENU_CHIPS_INVENTARIO`; `FAREGAS_CHIPS_CENTRAL_VER` | `faregas-chips.controller → kardexAlmacenCentral` |
| POST | `/api/faregas/chips/almacen-central/recepciones` | Sesión; `MENU_CHIPS_INVENTARIO`; `FAREGAS_CHIPS_CENTRAL_VER` y `FAREGAS_CHIPS_CENTRAL_RECIBIR` | `faregas-chips.controller → recibirEnCentral` |
| POST | `/api/faregas/chips/almacen-central/recepciones/:solicitud/anular` | Sesión; `MENU_CHIPS_INVENTARIO`; `FAREGAS_CHIPS_CENTRAL_VER` y `FAREGAS_CHIPS_CENTRAL_RECIBIR` | `faregas-chips.controller → anularRecepcionCentral` |
| POST | `/api/faregas/chips/almacen-central/distribuciones` | Sesión; `MENU_CHIPS_INVENTARIO`; `FAREGAS_CHIPS_CENTRAL_VER` y `FAREGAS_CHIPS_CENTRAL_DISTRIBUIR` | `faregas-chips.controller → distribuirDesdeCentral` |
| POST | `/api/faregas/chips/almacen-central/distribuciones/:solicitud/anular` | Sesión; `MENU_CHIPS_INVENTARIO`; `FAREGAS_CHIPS_CENTRAL_VER` y `FAREGAS_CHIPS_CENTRAL_DISTRIBUIR` | `faregas-chips.controller → anularDistribucionCentral` |
| GET | `/api/faregas/chips/inventario-fisico/chips/:id/movimientos` | Sesión; `MENU_CHIPS_INVENTARIO`; `CHIPS_VER` | `faregas-chips.controller → movimientosChipSede` |
| GET | `/api/faregas/chips/inventario-fisico/sedes` | Sesión; `MENU_CHIPS_INVENTARIO`; `CHIPS_VER` | `faregas-chips.controller → sedesInventarioFisico` |
| GET | `/api/faregas/chips/inventario-fisico/kardex` | Sesión; `MENU_CHIPS_INVENTARIO`; `CHIPS_VER` | `faregas-chips.controller → kardexChips` |
| GET | `/api/faregas/chips/inventario-fisico` | Sesión; `MENU_CHIPS_INVENTARIO`; `CHIPS_VER` | `faregas-chips.controller → inventarioFisico` |
| POST | `/api/faregas/chips/inventario-fisico/recepciones` | Sesión; `MENU_CHIPS_INVENTARIO`; `CHIPS_INGRESAR` | `faregas-chips.controller → recibirStockFisico` |
| POST | `/api/faregas/chips/inventario-fisico/consolidaciones` | Sesión; `MENU_CHIPS_INVENTARIO`; `CHIPS_INGRESAR` | `faregas-chips.controller → consolidarStockFisico` |
| POST | `/api/faregas/chips/inventario-fisico/transferencias` | Sesión; `MENU_CHIPS_INVENTARIO`; `CHIPS_TRANSFERIR` | `faregas-chips.controller → transferirPendientes` |
| POST | `/api/faregas/chips/ingresos,/ingresos/proponer-codigos,/inventario-cantidad/ingresos` | Sesión; `MENU_CHIPS_INVENTARIO`; `CHIPS_INGRESAR` | `faregas-chips.controller → ingresoDirectoRetirado` |
| GET | `/api/faregas/chips/inventario-cantidad/:productoInventariableId/movimientos` | Sesión; `MENU_CHIPS_INVENTARIO`; `CHIPS_VER` | `faregas-chips.controller → listarMovimientosCantidad` |
| GET | `/api/faregas/chips/hojas/catalogo` | Sesión; `MENU_CHIPS_INVENTARIO` o `MENU_CHIPS_VENTAS`; `CHIPS_VER` | `faregas-hojas.controller → catalogo` |
| GET | `/api/faregas/chips/hojas/inventario` | Sesión; `MENU_CHIPS_INVENTARIO`; `CHIPS_VER` | `faregas-hojas.controller → inventario` |
| GET | `/api/faregas/chips/hojas/movimientos` | Sesión; `MENU_CHIPS_INVENTARIO`; `CHIPS_VER` | `faregas-hojas.controller → movimientos` |
| POST | `/api/faregas/chips/hojas/ingresos` | Sesión; `MENU_CHIPS_INVENTARIO`; `CHIPS_INGRESAR` | `faregas-hojas.controller → ingresar` |
| POST | `/api/faregas/chips/hojas/ingresos/:id/precio` | Sesión; `MENU_CHIPS_INVENTARIO` o `MENU_CHIPS_VENTAS`; `FAREGAS_HOJAS_ADMINISTRAR` | `faregas-hojas.controller → cambiarPrecio` |
| POST | `/api/faregas/chips/hojas/ingresos/:id/anular` | Sesión; `MENU_CHIPS_INVENTARIO` o `MENU_CHIPS_VENTAS`; `FAREGAS_HOJAS_ADMINISTRAR` | `faregas-hojas.controller → anularIngreso` |
| POST | `/api/faregas/chips/hojas/ajustes` | Sesión; `MENU_CHIPS_INVENTARIO` o `MENU_CHIPS_VENTAS`; `FAREGAS_HOJAS_ADMINISTRAR` | `faregas-hojas.controller → ajustar` |
| POST | `/api/faregas/chips/hojas/validar` | Sesión; `MENU_CHIPS_VENTAS`; `CHIPS_VENDER` | `faregas-hojas.controller → validar` |
| POST | `/api/faregas/chips/hojas/ventas/:operacionId/cancelar` | Sesión; `MENU_CHIPS_VENTAS`; `CHIPS_VENDER` | `faregas-hojas.controller → cancelarVenta` |
| POST | `/api/faregas/chips/hojas/ventas/:operacionId/devolucion` | Sesión; `MENU_CHIPS_INVENTARIO` o `MENU_CHIPS_VENTAS`; `FAREGAS_HOJAS_ADMINISTRAR` | `faregas-hojas.controller → resolverDevolucion` |
| GET | `/api/faregas/chips/hojas/configuracion` | Sesión; `MENU_CHIPS_INVENTARIO` o `MENU_CHIPS_VENTAS`; `FAREGAS_HOJAS_ADMINISTRAR` | `faregas-hojas.controller → configuracion` |
| POST | `/api/faregas/chips/hojas/talleres` | Sesión; `MENU_CHIPS_INVENTARIO` o `MENU_CHIPS_VENTAS`; `FAREGAS_HOJAS_ADMINISTRAR` | `faregas-hojas.controller → guardarTaller` |
| PUT | `/api/faregas/chips/hojas/talleres/:id` | Sesión; `MENU_CHIPS_INVENTARIO` o `MENU_CHIPS_VENTAS`; `FAREGAS_HOJAS_ADMINISTRAR` | `faregas-hojas.controller → guardarTaller` |
| POST | `/api/faregas/chips/hojas/puntos-venta` | Sesión; `MENU_CHIPS_INVENTARIO` o `MENU_CHIPS_VENTAS`; `FAREGAS_HOJAS_ADMINISTRAR` | `faregas-hojas.controller → guardarPuntoVenta` |
| PUT | `/api/faregas/chips/hojas/puntos-venta/:id` | Sesión; `MENU_CHIPS_INVENTARIO` o `MENU_CHIPS_VENTAS`; `FAREGAS_HOJAS_ADMINISTRAR` | `faregas-hojas.controller → guardarPuntoVenta` |
| PUT | `/api/faregas/chips/hojas/tipos/:clave` | Sesión; `MENU_CHIPS_INVENTARIO` o `MENU_CHIPS_VENTAS`; `FAREGAS_HOJAS_ADMINISTRAR` | `faregas-hojas.controller → guardarProducto` |
| POST | `/api/faregas/chips/transferencias` | Sesión; `MENU_CHIPS_INVENTARIO`; `CHIPS_TRANSFERIR` | `faregas-chips.controller → transferir` |
| GET | `/api/faregas/chips/ventas` | Sesión; `MENU_CHIPS_VENTAS`; `CHIPS_VER` | `faregas-chips.controller → listarVentas` |
| GET | `/api/faregas/chips/ventas/:operacionId` | Sesión; `MENU_CHIPS_VENTAS`; `CHIPS_VER` | `faregas-chips.controller → obtenerDetalleVenta` |
| GET | `/api/faregas/chips/ventas/:operacionId/comprobante/pdf-faregas` | Sesión; `MENU_CHIPS_VENTAS`; `CHIPS_VER` | `faregas-chips.controller → descargarPdfComercial` |
| POST | `/api/faregas/chips/ventas/:operacionId/facturacion/solicitudes-anulacion` | Sesión; `MENU_CHIPS_VENTAS`; `CHIPS_VER` | `faregas-solicitudes-operacion.controller → crearAnulacionVenta` |
| POST | `/api/faregas/chips/ventas/:operacionId/facturacion/anulaciones/:anulacionId/consultar` | Sesión; `MENU_CHIPS_VENTAS`; `CHIPS_VER` | `faregas-documentos-electronicos.controller → consultarAnulacionOperacion` |
| POST | `/api/faregas/chips/reservas` | Sesión; `MENU_CHIPS_VENTAS`; `CHIPS_VENDER` | `faregas-chips.controller → reservar` |
| POST | `/api/faregas/chips/liberaciones` | Sesión; `MENU_CHIPS_VENTAS`; `CHIPS_VENDER` | `faregas-chips.controller → liberar` |
| POST | `/api/faregas/chips/ventas` | Sesión; `MENU_CHIPS_VENTAS`; `CHIPS_VENDER` | `faregas-chips.controller → vender` |
| POST | `/api/faregas/chips/venta-directa/validar` | Sesión; `MENU_CHIPS_VENTAS`; `CHIPS_VENDER` | `faregas-chips.controller → validarVentaDirecta` |
| POST | `/api/faregas/chips/venta-directa` | Sesión; `MENU_CHIPS_VENTAS`; `CHIPS_VENDER` | `faregas-chips.controller → crearVentaDirecta` |
| POST | `/api/faregas/chips/bajas` | Sesión; `MENU_CHIPS_INVENTARIO`; `CHIPS_BAJA` | `faregas-chips.controller → baja` |
| GET | `/api/faregas/chips/catalogo-fiscales` | Sesión; `MENU_CHIPS_TIPOS` o `MENU_CHIPS_INVENTARIO` o `CONFIGURACION_PRODUCTOS` | `faregas-chips.controller → listarCatalogoChipsFiscales` |
| GET | `/api/faregas/chips/:id/movimientos` | Sesión; `MENU_CHIPS_INVENTARIO`; `CHIPS_VER` | `faregas-chips.controller → historial` |

## faregas-operaciones

Archivo: `modules/faregas/routes/faregas-operaciones.routes.js`

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| GET | `/api/faregas/operaciones/:operacionId/pagos` | Sesión; `MENU_INICIO` | `faregas-pagos.controller → obtenerPorOperacion` |
| PUT | `/api/faregas/operaciones/:operacionId/pagos` | Sesión; `MENU_INICIO` | `faregas-pagos.controller → guardarPorOperacion` |
| GET | `/api/faregas/operaciones/:operacionId/facturacion` | Sesión; `MENU_INICIO` | `faregas-facturacion.controller → obtenerPorOperacion` |
| PUT | `/api/faregas/operaciones/:operacionId/facturacion` | Sesión; `MENU_INICIO` | `faregas-facturacion.controller → guardarPorOperacion` |
| POST | `/api/faregas/operaciones/:operacionId/facturacion/emitir` | Sesión; `MENU_INICIO` | `faregas-facturacion.controller → emitirPorOperacion` |
| POST | `/api/faregas/operaciones/:operacionId/facturacion/reintentar` | Sesión; `MENU_INICIO` | `faregas-facturacion.controller → reintentarPorOperacion` |

## faregas-formatos

Archivo: `modules/faregas/routes/faregas-formatos.routes.js`

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| GET | `/api/faregas/formatos/variables` | Sesión; `CONFIGURACION_SERVICIOS` | En el propio archivo |
| GET | `/api/faregas/formatos` | Sesión; `CONFIGURACION_SERVICIOS` | En el propio archivo |
| POST | `/api/faregas/formatos` | Sesión; `CONFIGURACION_SERVICIOS` | En el propio archivo |
| GET | `/api/faregas/formatos/:id/operaciones` | Sesión; `CONFIGURACION_SERVICIOS` | En el propio archivo |
| GET | `/api/faregas/formatos/:id/versiones` | Sesión; `CONFIGURACION_SERVICIOS` | En el propio archivo |
| POST | `/api/faregas/formatos/:id/versiones` | Sesión; `CONFIGURACION_SERVICIOS` | En el propio archivo |
| POST | `/api/faregas/formatos/:id/versiones/html` | Sesión; `CONFIGURACION_SERVICIOS` | En el propio archivo |
| POST | `/api/faregas/formatos/:id/versiones/protegido` | Sesión; `CONFIGURACION_SERVICIOS` | En el propio archivo |
| POST | `/api/faregas/formatos/:id/versiones/html/importar-docx` | Sesión; `CONFIGURACION_SERVICIOS` | En el propio archivo |
| GET | `/api/faregas/formatos/:id/versiones/:versionId/estructura` | Sesión; `CONFIGURACION_SERVICIOS` | En el propio archivo |
| POST | `/api/faregas/formatos/:id/versiones/:versionId/mappings` | Sesión; `CONFIGURACION_SERVICIOS` | En el propio archivo |
| PUT | `/api/faregas/formatos/:id/versiones/:versionId` | Sesión; `CONFIGURACION_SERVICIOS` | En el propio archivo |
| GET | `/api/faregas/formatos/:id/versiones/:versionId/preview` | Sesión; `CONFIGURACION_SERVICIOS` | En el propio archivo |
| PUT | `/api/faregas/formatos/:id/versiones/:versionId/activar` | Sesión; `CONFIGURACION_SERVICIOS` | En el propio archivo |
| GET | `/api/faregas/formatos/:id/diseno-sistema` | Sesión; `CONFIGURACION_SERVICIOS` | En el propio archivo |
| POST | `/api/faregas/formatos/:id/diseno-sistema/borrador` | Sesión; `CONFIGURACION_SERVICIOS` | En el propio archivo |
| PUT | `/api/faregas/formatos/:id/diseno-sistema/borrador/:versionId` | Sesión; `CONFIGURACION_SERVICIOS` | En el propio archivo |
| POST | `/api/faregas/formatos/:id/diseno-sistema/preview` | Sesión; `CONFIGURACION_SERVICIOS` | En el propio archivo |
| PUT | `/api/faregas/formatos/:id/diseno-sistema/borrador/:versionId/activar` | Sesión; `CONFIGURACION_SERVICIOS` | En el propio archivo |
| PUT | `/api/faregas/formatos/:id/versiones/:versionId/desactivar` | Sesión; `CONFIGURACION_SERVICIOS` | En el propio archivo |
| PUT | `/api/faregas/formatos/:id/estado` | Sesión; `CONFIGURACION_SERVICIOS` | En el propio archivo |
| DELETE | `/api/faregas/formatos/:id` | Sesión; `CONFIGURACION_SERVICIOS` | En el propio archivo |
| DELETE | `/api/faregas/formatos/:id/versiones/:versionId` | Sesión; `CONFIGURACION_SERVICIOS` | En el propio archivo |

## faregas-dashboard

Archivo: `modules/faregas/routes/faregas-dashboard.routes.js`

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| GET | `/api/faregas/dashboard/resumen` | Sesión; control `verificarAccesoDashboard` | `faregas-dashboard.controller → obtenerResumen` |
| GET | `/api/faregas/dashboard/ventas-emitidas` | Sesión; control `verificarAccesoDashboard` | `faregas-dashboard.controller → obtenerVentasEmitidas` |
| GET | `/api/faregas/dashboard/ventas-emitidas/exportacion` | Sesión; control `verificarAccesoDashboard` | `faregas-dashboard.controller → exportarVentasEmitidas` |
| GET | `/api/faregas/dashboard/sedes` | Sesión; control `verificarAccesoDashboard` | `faregas-dashboard.controller → obtenerSedes` |
| GET | `/api/faregas/dashboard/detalle/certificados` | Sesión; control `verificarAccesoDashboard` | `faregas-dashboard.controller → obtenerCertificados` |
| GET | `/api/faregas/dashboard/detalle/duplicados` | Sesión; control `verificarAccesoDashboard` | `faregas-dashboard.controller → obtenerDuplicados` |
| GET | `/api/faregas/dashboard/detalle/productos` | Sesión; control `verificarAccesoDashboard` | `faregas-dashboard.controller → obtenerProductos` |
| GET | `/api/faregas/dashboard/detalle/comprobantes` | Sesión; control `verificarAccesoDashboard` | `faregas-dashboard.controller → obtenerComprobantes` |
| GET | `/api/faregas/dashboard/detalle/pagos` | Sesión; control `verificarAccesoDashboard` | `faregas-dashboard.controller → obtenerPagos` |
| GET | `/api/faregas/dashboard/detalle/descuentos` | Sesión; control `verificarAccesoDashboard` | `faregas-dashboard.controller → obtenerDescuentos` |
| GET | `/api/faregas/dashboard/detalle/usuarios` | Sesión; control `verificarAccesoDashboard` | `faregas-dashboard.controller → obtenerUsuarios` |
| GET | `/api/faregas/dashboard/exportacion` | Sesión; control `verificarAccesoDashboard` | `faregas-dashboard.controller → obtenerExportacion` |
| GET | `/api/faregas/dashboard/exportacion-financiera` | Sesión; control `verificarAccesoDashboard` | `faregas-dashboard.controller → obtenerReporteFinanciero` |
| GET | `/api/faregas/dashboard/documentos-emitidos-extendido` | Sesión; control `verificarAccesoDashboard` | `faregas-dashboard.controller → obtenerDocumentosEmitidosExtendido` |
| GET | `/api/faregas/dashboard/resumen-mensual-facturacion` | Sesión; control `verificarAccesoDashboard` | `faregas-dashboard.controller → obtenerResumenMensualFacturacion` |
| GET | `/api/faregas/dashboard/registro-ventas-tributario` | Sesión; control `verificarAccesoDashboard` | `faregas-dashboard.controller → obtenerRegistroVentasTributario` |

## global-auth

Archivo: `global-auth/global-auth.routes.js`

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| POST | `/api/global-auth/detectar-empresas` | Público | `global-auth.controller → detectarEmpresas` |

## maestros

Archivo: `routes/maestros.routes.js`

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| GET | `/api/maestros/caja` | Público | `maestros.controller → obtenerMaestrosCaja` |
| GET | `/api/maestros/precio` | Público | `maestros.controller → obtenerPrecioConcepto` |
| GET | `/api/maestros/pago` | Público | `maestros.controller → obtenerMaestrosPago` |
| GET | `/api/maestros/vehiculo` | Público | `maestros.controller → obtenerMaestrosVehiculo` |
| GET | `/api/maestros/vehiculo/modelos` | Público | `maestros.controller → buscarModelosVehiculo` |
| GET | `/api/maestros/vehiculo/colores` | Público | `maestros.controller → buscarColoresVehiculo` |
| POST | `/api/maestros/agregar` | Público | `maestros.controller → agregarNuevoMaestro` |
| GET | `/api/maestros/propietario` | Público | `maestros.controller → obtenerMaestrosPropietario` |
| GET | `/api/maestros/provincias/:departamento_key` | Público | `maestros.controller → obtenerProvincias` |
| GET | `/api/maestros/distritos/:provincia_key` | Público | `maestros.controller → obtenerDistritos` |
| GET | `/api/maestros/verificacion` | Público | `maestros.controller → obtenerMaestrosVerificacion` |
| GET | `/api/maestros/lineas/:planta_key` | Público | `maestros.controller → obtenerLineasPorPlanta` |
| GET | `/api/maestros/ingenieros/:planta_key` | Público | `maestros.controller → obtenerIngenieros` |

## externos

Archivo: `routes/externos.routes.js`

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| GET | `/api/externos/dni/:numero` | Sesión; `MENU_INICIO` o `MENU_CHIPS_VENTAS` o `MENU_FACTURACION_CLIENTES` | `externos.controller → consultarDni` |
| GET | `/api/externos/ruc/:numero` | Sesión; `MENU_INICIO` o `MENU_CHIPS_VENTAS` o `MENU_FACTURACION_CLIENTES` | `externos.controller → consultarRuc` |

# Guía técnica del backend FAREGAS

## Arquitectura y controles

La API operativa se monta bajo `/api/faregas`. Express aplica autenticación y permisos en sus rutas. Los servicios SQL aplican permisos de sede, transacciones y reglas comerciales. PostgreSQL conserva el estado de usuarios, sesiones, catálogo y operaciones. Socket.IO valida sesión y alcance antes de emitir notificaciones.

- **Sesión y permisos.** La preselección de sede usa un token de alcance limitado. Las rutas operativas de FG-01 verifican JWT HS256, expiración y correspondencia con una sesión activa en `fg_usuario_sesion` para el usuario y la sede. Los permisos sensibles se validan en el servidor. Cerrar sesión revoca esa sesión. El cambio de contraseña revoca las sesiones de la cuenta según su política.
- **Custodia y MFA.** El inicio de sesión usa bcrypt para hashes administrados. Custodia V2 cifra datos recuperables con AES-256-GCM y aplica permisos de acceso, auditoría y control de caché. La revelación por sesión depende de su autorización explícita. MFA y las custodias V1 tienen controles propios. La política de contraseñas y sus excepciones dependen del perfil y la configuración del backend.
- **Certificados y facturación.** El flujo conserva borradores, pagos, series por sede, integración fiscal, PDF/XML, notas, anulaciones y regularización. El servidor controla el vencimiento de borradores a las 24 horas y la fecha fiscal de Lima. Mantén separadas las credenciales, series y entornos DEMO y producción.
- **Caja 015.** Distingue pagos preparados, pagos confirmados, históricos pendientes y devoluciones. El guardado del borrador no confirma dinero. Se conserva la ruta `POST /api/faregas/certificados/borradores/:id/pagos/confirmar`. El esquema 015 debe estar disponible para desplegar esos flujos.
- **Dashboard y exportaciones.** El resumen de ventas emitidas y el reporte financiero usan información fiscal y comercial de la API. La vista operativa y los reportes mantienen reglas de sede, usuario y permisos de exportación.

## Variables de entorno

| Nombre | Descripción |
|---|---|
| `APP_ENV_FILE`, `NODE_ENV`, `APP_DATABASE_ENVIRONMENT` | Archivo de perfil y clasificación de entorno. |
| `HOST`, `PORT`, `FRONTEND_DIR` | Escucha HTTP y distribución estática, si se habilita. |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Conexión PostgreSQL. Gestionar el secreto y TLS según el entorno autorizado. |
| `FAREGAS_DB_ENABLED` | Disponibilidad del acceso a PostgreSQL en modos operativos y de prevalidación. |
| `JWT_SECRET_FAREGAS` | Clave de firma de JWT. |
| `FAREGAS_CREDENTIAL_VAULT_KEY`, `FAREGAS_CREDENTIAL_VAULT_RECOVERY_V2`, `FAREGAS_CREDENTIAL_VAULT_V1_INMUTABLE` | Custodia y compatibilidad con registros legados. Componentes secretos fuera del repositorio. |
| `FAREGAS_CUSTODIA_V2_REVELAR_SESION_USUARIOS`, `FAREGAS_PASSWORD_PROPIA_5_USUARIOS` | Listas autorizadas de los flujos existentes. Su gestión es administrativa. |
| `NUBEFACT_ENABLED`, `NUBEFACT_SIMULATION_ENABLED`, `NUBEFACT_ENVIRONMENT`, `NUBEFACT_CORRELATIVOS_V2_ENABLED` | Activación, simulación, entorno y selección de series. |
| `NUBEFACT_API_URL`, `NUBEFACT_TOKEN`, `NUBEFACT_FAREGAS_DEMO_API_URL`, `NUBEFACT_FAREGAS_DEMO_TOKEN` | Credenciales y endpoints según perfil. El resolver por emisor y la política DEMO deciden qué nombres y alias se admiten. |
| `NUBEFACT_DETRACCION_DECISION`, `NUBEFACT_ENVIAR_SUNAT`, `NUBEFACT_ENVIAR_CLIENTE` | Clasificación fiscal y controles de envío. |
| `FAREGAS_FORMATOS_STORAGE_PATH`, `FAREGAS_COMPROBANTES_STORAGE_PATH` | Almacenamiento de plantillas y representaciones. |

Las plantillas `.env.example` de `modules/faregas/database/` documentan perfiles de referencia. Las credenciales y las listas de personal autorizado se suministran por canales controlados. No copies configuración real a Git ni al frontend.

## Pruebas y cambios de esquema

`npm test` ejecuta el grupo fiscal. `node --test modules/faregas/tests/faregas-sesion-operativa.test.js` verifica FG-01 con PostgreSQL simulado. `faregas-caja-confirmada.test.js` incluye pruebas sin conexión y una prueba PostgreSQL 17 que requiere `FAREGAS_CAJA_PG17_BIN`; esa prueba levanta un clúster temporal de loopback con datos sintéticos. Otras suites requieren sus variables QA explícitas. Consulta el [inventario de base](../modules/faregas/database/README.md) y [migraciones](../modules/faregas/database/migrations/README.md).

## Publicación y reversión

1. Verifica commit aprobado, artefactos y huellas, compatibilidad con el esquema efectivo, integraciones y respaldos recuperables. Prevalida sin ejecutar migraciones.
2. Instala backend y frontend autorizados para FAREGAS en una ventana coordinada. Limita cualquier reinicio al proceso de FAREGAS. Verifica salud, sesión, permisos y los flujos acordados.
3. Ante una regresión, restaura los artefactos anteriores verificados y comprueba salud. Los cambios de esquema requieren su propio procedimiento de recuperación. Respeta la separación entre servicios y el acceso autorizado a catálogos compartidos.

Manual de usuario: pendiente de elaboración.

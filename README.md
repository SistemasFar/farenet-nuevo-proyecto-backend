# FAREGAS

**Sistema de Gestión Operativa, Comercial y Facturación**

Desarrollado para la gestión de operaciones de FAREGAS.

> **Este repositorio es para FAREGAS.** Contiene el backend de FAREGAS. Aunque su nombre dice "farenet", no es el sistema FARENET ni FARECOM.

| | |
|---|---|
| Sistema | FAREGAS |
| Parte | Backend |
| Rama actual | `test_final` |
| Última actualización | 22 de diciembre de 2026 |
| La otra parte | [Frontend de FAREGAS](https://github.com/SistemasFar/farenet-nuevo-proyecto-frontend/tree/test_final) |
| Documentación | [Leer en GitHub](DOCUMENTACION%20FAREGAS/fuente/README.md) o [descargar en Word](DOCUMENTACION%20FAREGAS/00_INDICE_GENERAL.docx) |

## Backend

API REST de FAREGAS en Node.js y Express, con PostgreSQL para persistencia y Socket.IO para notificaciones. Los módulos administran certificados GLP, GNV y de conformidad, inventario y ventas, usuarios y sedes, pagos y devoluciones, descuentos, comprobantes electrónicos, notas de crédito, anulaciones, contingencia, auditoría y reportes. NubeFact se integra desde el backend.

| Ruta | Responsabilidad |
|---|---|
| `app.js`, `config/` | Arranque, configuración, conexión, API y Socket.IO. |
| `modules/faregas/routes/`, `controllers/`, `middlewares/` | Rutas FAREGAS, contratos de entrada y controles de acceso. |
| `modules/faregas/services/`, `integrations/` | Reglas de negocio, acceso a PostgreSQL y proveedor fiscal. |
| `database/`, `modules/faregas/database/` | Esquema, migraciones revisadas y documentación de instalaciones. |
| `modules/faregas/tests/` | Pruebas de regresión y escenarios aislados. |

## Desarrollo

1. Usa la rama `test_final`, una versión compatible de Node.js y `npm ci`.
2. Configura un perfil local excluido de Git con una instancia PostgreSQL exclusiva de desarrollo y datos sintéticos. Mantén NubeFact apagado o usa el simulador para tests.
3. Ejecuta `npm run dev`. Consulta `/api/health` para arranque y `/api/ready` para disponibilidad de PostgreSQL.
4. Ejecuta `npm test` para el grupo de facturación o selecciona suites con `node --test`. Las pruebas PostgreSQL requieren un entorno aislado y habilitación explícita.

**La documentación completa empieza en [DOCUMENTACION FAREGAS](DOCUMENTACION%20FAREGAS/fuente/README.md).** Consulta también la [guía técnica](docs/FAREGAS_TECNICO.md) para variables, seguridad, integraciones, pruebas, publicación y reversión.



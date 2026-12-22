# FAREGAS: esquela y perfiles, punto de corte (21/12/2026)

Repos: `farenetBackend` y `farenetFrontend`, rama `test_final`. Sin commits. Los cambios no confirmados que ya había se mantienen.

## Hecho y probado en local (PG17 de laboratorio, interfaz real, validador sin simular)

Causa del error del borrador #41: el borrador tenía la cabecera GLP con `modalidad` NULL y se retomaba directamente en Emisión. La corrección anterior solo volvía a guardar la cabecera al pasar por Vehículo. `validarEmision` lee con `db.query`, fuera de la transacción, y por eso fallaba.

### Backend

**`modules/faregas/services/faregas-certificado-esquela.service.js`**
- Funciones nuevas:
  - `modalidadValida`, `familiaTecnica`;
  - `servicioOriginal(queryable, origenId)`: servicio, categoría, tipo y modalidad del original. Prioridad: primero la cabecera técnica del original, luego `fg_servicio.modalidad`. Conformidad = NO_APLICA;
  - `heredarModalidad(queryable, certId)`: INSERT ... ON CONFLICT que solo completa una modalidad vacía, en un borrador de esquela GLP/GNV;
  - `asegurarModalidadBorrador(certId)`.
- `evaluarOrigen`: bloquea con `ESQUELA_MODALIDAD_DESCONOCIDA` si no hay modalidad verificable, y devuelve `origen.servicioOriginal`.
- `crear`: hereda la modalidad antes del COMMIT. La variable local se renombró `relacion` → `relacionCreada`.
- `emitir`: hereda la modalidad antes de emitir. Además, `ganchosEmision.verificar` rechaza con `ESQUELA_MODALIDAD_DISTINTA` si la modalidad del borrador difiere de la del original.
- `resumenPorCertificado`: devuelve `servicioOriginal`.

**`modules/faregas/services/faregas-certificados.service.js`**
- `obtenerBorradorCompleto` llama a `asegurarModalidadBorrador(id)` cuando el estado es BORRADOR. Así, al abrir el borrador #41 se repara solo, sin borrarlo ni recrearlo.

### Frontend

**`src/modules/faregas/services/faregas-esquela.api.ts`**
- Tipo nuevo `ServicioOriginalEsquela`, y el campo `servicioOriginal` en `OrigenEsquela` y en `ResumenEsquela`.

**`src/modules/faregas/views/NuevoCertificado/EsquelaSteps.tsx`**
- Componente nuevo `ServicioHeredado`, solo lectura: código original, servicio, categoría, modalidad, placa y comprobante original.
- Se muestra en la búsqueda y en el paso Emisión.

### Pruebas por la interfaz (capturas 01–05 en `evidencias/`)
- Borrador 8, que emula al #41 (modalidad NULL, retomado en Emisión): se reparó a ANUAL al abrirlo y se emitió DG-41-017842.
- Inicial GLP por código DG-41-017791: la cabecera se creó con INICIAL, se mantuvo al recargar y se emitió DG-41-017843.

## Pendiente

1. Esquela GNV anual (placa GNA100) e inicial (GNI439): registrar desde la interfaz y comprobar que `fg_certificado_gnv.modalidad` = ANUAL / INICIAL.
2. Contar facturación, orden_pago, pago, movimientos de chip y llamadas a NubeFact antes y después, para confirmar que no hay duplicados. Revisar el historial en Solicitudes y Extendido, y descargar el PDF.
3. Opcional: dejar el selector de modalidad de VehiculoStep en solo lectura en modo esquela.
4. Actualizar el test HTTP `tests/faregas-certificacion-esquela-http-pg17.test.js` (lleva campos nuevos) y correr vitest y las regresiones.
5. Perfiles (Usuarios > Editar Perfil): todavía no se empezó.
   - Sedes: seleccionar y deseleccionar todas, buscador, contador, mostrar u ocultar inactivas, sin perder asignaciones inactivas.
   - Etiquetas reales: Inventario / Ventas / Kardex en lugar de "Tipos de producto"; revisar sus dependencias y solo ocultarlo.
   - Acordeón por módulos con contador, expandir y contraer todo, buscador, acceso frente a acción, marca de permisos sensibles y Guardar/Cancelar fijos.
   - Los permisos sensibles no se activan solos.
   - No cambiar claves, datos ni la validación backend. Comparar `fg_perfil_permiso` y `fg_perfil_planta` antes y después.
6. ZIP `FAREGAS_ESQUELA_PERFILES_FINAL.zip` sobre EMISION_FINAL.
   - Plantilla: `..\ESQUELA_EMISION_FINAL\paquete\Administrar-EsquelaEmision.ps1`. Hashes base en su `MANIFIESTO.json`.
   - Namespace nuevo `fg-esquela-perfiles-v4`. Instalador ASCII con CRLF.
   - Sin SQL nueva.

## Laboratorio
- PG17: 127.0.0.1:55480, BD `inspeccion`, usuario `faregas_sandbox`. psql en `%TEMP%\codex-fg-postgres17-runtime\pgsql\bin`.
- Servidor: `node scratchpad\lab\servidor.js <dist> 5199`. Login con `/lab/token/<usuario>` y luego `sessionStorage.faregasAccessToken`.
- Originales sembrados: id 4 GLA130 (GLP anual), 5 GLI122 (GLP inicial), 6 GNA100 (GNV anual), 7 GNI439 (GNV inicial).
- Copias de los archivos antes de estos cambios: `scratchpad\v4orig\`.

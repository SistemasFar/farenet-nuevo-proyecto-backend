# FAREGAS — Correcciones funcionales

## Después de la instalación CORRECCIONES-20261215-211452 (15/12/2026)

- Instalado en AWS por Kelly. Funcionan el retiro de hojas, Cuponidad y Pago Web, y el tachito de descuentos. No se tocan.
- **Anulación de ventas.** Causa: `middlewares/faregas-demo-compartido.middleware.js` solo deja pasar una lista de rutas cuando el DEMO compartido está encendido. El parche creó `POST /chips/ventas/:id/facturacion/solicitudes-anulacion` y `POST /solicitudes-operacion/:id/ejecutar-anulacion-venta` y no las agregó a esa lista. Las pruebas anteriores no lo vieron porque llamaban a los servicios sin pasar por el middleware. Corregido en `INCREMENTAL_ANULACION_VENTAS`, junto con la devolución del chip o de la cantidad al stock cuando la baja queda ACEPTADA. Probado por HTTP en PostgreSQL 17 aislado con el DEMO compartido encendido y NubeFact sustituido. Pendiente probar en AWS.
- **Escáner GNV + CHIP.** El escáner no depende del nombre ni del código de la tarifa, sino de `requiere_chip` y `producto_chip_id` del producto fiscal. En localhost, SURCO usa el producto 0439: el 02/10/2026 se marcó "El certificado incluye chip" y el 05/10/2026 su P. venta bajó de 250 a 70, porque el chip suma 180. El 0429 existe, también vale 250 y en localhost no tiene chip ni tarifa. Confirmado con el diagnóstico de AWS: 0439 (SURCO y COLINA) y 0434 (SURQUILLO) valen 250 y no tienen la marca ni el chip. Se corrige en Configuración, sin código ni SQL: 0439 con precios 70 y tipo de chip CHIP, en un solo guardado. 0434 espera a que SURQUILLO tenga chips. 0424, 0429 y 0452 no tienen tarifa y no se tocan.
- **Notas DEMO.** Siguen en cola porque la activación no está autorizada.

## Estado al 15/12/2026, antes de instalar

El paquete está armado: 22 archivos backend y 7 recursos frontend más el índice. No se desplegó nada en AWS. Las notas de Codex que siguen abajo son anteriores; donde difieran, vale esta sección.

- Anulación de venta de inventario: el Operador solicita y el Supervisor aprueba, rechaza y envía la baja, con el flujo de solicitudes existente. Para ejecutar basta el permiso `FAREGAS_ANULAR_COMPROBANTE`.
- Descuentos: un descuento sin usos se elimina de verdad también en el entorno DEMO compartido. Uno usado se elimina de forma lógica: queda inactivo, con una marca `ELIMINAR` en `fg_auditoria_config`, sale del listado y no puede reactivarse. En pantalla ambos casos son iguales. No requiere SQL.
- Frontend: las correcciones se aplicaron sobre los archivos publicados. El repositorio no contiene la revelación de contraseña custodiada que sí está en AWS, por lo que publicar un build completo la eliminaría.
- `faregas-reporte-financiero.service.js` queda fuera: la versión de AWS tiene lógica que el repositorio no tiene.
- La mejora visual de rectificación del repositorio sigue fuera de la publicación, igual que en el parche de pagos.
- Seis archivos backend no estaban en `BASE_CORRECCIONES_FAREGAS.json`. Su versión base se dedujo de los paquetes anteriores. El diagnóstico confirmó dos: documentos-electronicos y el servicio de solicitudes-operacion. Faltan confirmar cuatro: controlador, constantes y rutas de solicitudes-operacion, y rutas de chips. El instalador comprueba los 22 y se detiene si alguno difiere.
- Notas de crédito: causa confirmada con `DIAGNOSTICO_NOTAS_CREDITO_AWS.json`. `NUBEFACT_NOTAS_AUTO_EMISSION_ENABLED` no está definida y la nota de DG-39-000512 quedó aprobada y `EN_COLA`. En PostgreSQL 17 aislado, el mismo caso queda en cola con la bandera apagada y se emite una sola vez con ella encendida. La activación espera autorización. No se probó contra NubeFact DEMO real.
- DG-41-000517 es una baja fiscal, no una nota de crédito. No se toca.

## Notas anteriores de Codex

Cambios locales en `test_final` de los repositorios originales. La publicación comprobada por HTTPS usa `assets/fg-pagos-borrador-334c60ee02c89106`. Su `index.html` tiene SHA-256 `0B5B078B717806E39E2D77ED15814A140DC97F7014FE2D37FF2F002D66B5E852`.

| Incidencia | Comparación puntual y estado |
| --- | --- |
| Notas de crédito | El bundle desplegado conserva la acción y los estados separados de baja. El worker periódico estaba subordinado al cron general. Se añadió un disparador opcional exclusivo para DEMO que recupera trabajos persistentes y selecciona sólo comprobantes marcados explícitamente como DEMO. Se conserva la elegibilidad con hash y PDF/XML y la regla del día fiscal de Lima. Pendiente comprobar la configuración efectiva, los dos expedientes y la emisión y descarga completas. |
| Hojas GLP y Conformidad | Retiradas localmente del catálogo operativo y bloqueadas para nuevos ingresos y ventas. Se reconocen los códigos y nombres de esos productos. Los movimientos y documentos históricos permanecen consultables. |
| Anulación de venta de inventario | La publicación presenta una acción de solicitud. El código actual la conecta directamente con la baja fiscal de la operación. La tabla de solicitudes admite tipo `ANULAR_COMPROBANTE`, pero las funciones de decisión excluyen ese tipo y el ejecutor de anulación total exige un certificado y su DG. Falta enlazar el flujo fiscal de una venta sin certificado con la aprobación y el seguimiento existentes. |
| Certificado + Chip | El escáner existe en AWS. En el servicio local, cambiar la tarifa del borrador guardaba el código sin actualizar el producto que controla el escáner. Se sincroniza ese producto y los importes al cambiar el servicio combinado, con protección ante cobros y evidencia fiscal. La venta independiente rechaza chips seleccionados por un certificado bajo bloqueo de fila. Aún falta verificar en AWS el catálogo efectivo de sede y el recorrido de emisión. |
| Descuentos | La acción de eliminar existe en el frontend publicado. El código previo condicionaba la eliminación al modo de limpieza y podía borrar usos en un entorno de pruebas. Se conserva el permiso del módulo. Cuando hay usos o el despliegue protege la limpieza, se desactiva el descuento y se conserva su historial. La eliminación física queda limitada a campañas sin usos en un ambiente que ya admite limpieza. |
| Cuponidad y Pago Web | El catálogo y los controles locales permitían ambos medios. Se filtran en el maestro operativo y se rechazan en el registro de nuevos pagos incluidos certificados, duplicados y ventas directas. Se conserva la representación de pagos históricos. |

## Archivos funcionales modificados

Backend, bajo `modules/faregas`, salvo `cron_jobs.js` en la raíz:

- `controllers/` — `faregas-certificados.controller.js`, `faregas-chips.controller.js`, `faregas-descuentos.controller.js`, `faregas-pagos.controller.js`.
- `services/` — `faregas-certificados.service.js`, `faregas-chips.rules.js`, `faregas-chips.service.js`, `faregas-cuenta-bancaria.service.js`, `faregas-descuentos-impacto.service.js`, `faregas-descuentos.service.js`, `faregas-inventario-cantidad.service.js`, `faregas-notas-credito-worker.service.js`, `faregas-pagos.rules.js`, `faregas-pagos.service.js`, `faregas-venta-directa-canonica.service.js`.

Frontend, bajo `src/modules/faregas`:

- `services/faregas-chips.api.ts`, `services/faregas-descuentos.api.ts`, `services/faregas-pagos.api.ts`, `views/Descuentos/DescuentosView.tsx` y `views/NuevoCertificado/NuevoCertificadoView.tsx`.

## Evidencia y siguiente paso

- Aprobadas 64 pruebas backend de la batería dirigida, incluida la integración de Caja con PostgreSQL 17 aislado. Tras el ajuste del disparador DEMO, aprobadas 13 pruebas dirigidas que incluyen el filtro de recuperación, pagos, descuento y chip. 
- Aprobadas 7 pruebas adicionales con PostgreSQL 17.12 aislado: rectificación GLP, GNV y Conformidad con archivos PDF y corrección de cobros en borrador.
- Aprobadas 62 pruebas frontend y `npm run build`. El build quedó en un directorio temporal.
- Se comprobó la sintaxis de los 16 archivos backend y la sonda de huellas en PowerShell 5.1 con un escenario simulado.
- No se probaron cambios de sede, autenticación productiva ni emisión y descarga contra la API DEMO real de AWS.

El disparador dedicado permanece apagado por defecto. Sus requisitos de configuración son `FAREGAS_CRON_ENABLED=false`, `FAREGAS_NOTAS_CREDITO_CRON_DEMO_ENABLED=true`, `NUBEFACT_ENABLED=true`, `NUBEFACT_ENVIRONMENT=DEMO`, `NUBEFACT_NOTAS_AUTO_EMISSION_ENABLED=true`, `NUBEFACT_ENVIAR_SUNAT=false`, `NUBEFACT_ENVIAR_CLIENTE=false` y ausencia de confirmación productiva. La habilitación debe esperar la revisión de la cola real y de los controles DEMO vigentes.

Para capturar las huellas estrictamente necesarias en AWS, copiar `Verificar-BaseCorreccionesFaregas.ps1` y ejecutar desde su carpeta:

```powershell
.\Verificar-BaseCorreccionesFaregas.ps1 |
  Set-Content -LiteralPath .\BASE_CORRECCIONES_FAREGAS.json -Encoding UTF8
```

El diagnóstico de notas de crédito del hotfix V2 aporta los estados de ambos expedientes y las banderas declaradas. Su salida no prueba por sí sola las variables efectivas de un proceso si el lanzador las sobrescribe.

No hay instalador aprobado ni ZIP de despliegue. Faltan el cotejo de los archivos backend efectivos, el flujo autorizado de inventario y la prueba de notas DEMO. No se requieren migraciones para los cambios locales ya realizados.


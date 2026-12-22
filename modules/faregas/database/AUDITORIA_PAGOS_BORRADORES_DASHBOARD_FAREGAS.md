# Auditoría del ciclo de pagos, borradores y Dashboard FAREGAS

**Dictamen · existe una brecha de diseño y de implementación.** El flujo convierte filas introducidas en el wizard en cobros `CAN` mediante un guardado automático. No existe una confirmación separada de recepción en esa ruta. El Dashboard se comporta según la clasificación persistida. Puede mostrar cobros legítimos de certificados sin emitir y también importes que el operador sólo preparó.

Auditoría local del 2 de diciembre de 2026. Código, DDL, pruebas y regresiones sobre datos simulados. El catálogo efectivo de AWS, el cierre de caja y los registros del caso comunicado quedan pendientes de verificación por el equipo autorizado.

## A. Reconstrucción del flujo real

| Tramo | Función, endpoint o componente | Operación y estado |
|---|---|---|
| Creación del borrador y selección de tarifa | `NuevoCertificadoView.tsx` llama a `faregasCertificadosApi.crearBorrador`. `POST /api/faregas/certificados/borradores` llega a `faregas-certificados.service.js → crearBorrador`. | Valida sede, tarifa, producto y tipo. Inserta `fg_certificado` con estado `BORRADOR`, paso inicial y snapshots de precios/productos. Puede guardar `fg_certificado_vehiculo`. El alta del certificado por sí sola no inserta `fg_pago`. |
| Guardado técnico y recuperación | En `NuevoCertificadoView.tsx`, `ControlAutosave`, `encolarAutosave`, `guardarPasoVehiculo` y `persistirPaso` guardan datos y avance. `obtenerBorradorCompleto`, `obtenerPagos` y `obtenerFacturacion` reconstruyen el estado. | El guardado técnico usa sus propias rutas. El GET de pagos devuelve orden nula y lista vacía si todavía no hay orden. Si existen pagos, el wizard repuebla las filas con sus IDs y referencias. |
| Preparar un medio | `PagoStep.tsx → AGREGAR PAGO` invoca `handleAgregarPago` en `NuevoCertificadoView.tsx`. | Teclear el importe solamente cambia `formPago`. Agregar valida datos, agrega la fila a `pagosAgregados` y actualiza el snapshot que vigila el autosave. El texto visible indica que la información se guarda en el borrador. |
| Persistir y confirmar de hecho | Efecto del paso PAGO, `guardarPasoPagoCompleto` → `guardarPasoPagos` → `PUT /api/faregas/certificados/borradores/:id/pagos` → `faregas-pagos.controller.js → guardarPagos` → servicio homónimo. También lo invocan Continuar y las rutas de salida/guardado del wizard. | El efecto programa el guardado a **1.200 ms** con un borrador editable, total positivo y cambios pendientes. Para contado puede persistir pagos aun cuando los datos de facturación estén incompletos. El payload envía medios, importes y referencias. Carece de un indicador que diferencie preparación y recepción confirmada. |
| Orden, operación y dinero | `faregas-pagos.service.js → guardarPagos`, `asegurarOperacionComercial`, `insertarPagosNuevosSinAlterarExistentes`. | En una transacción bloquea certificado, orden existente y filas de pago. Crea `fg_orden_pago` si falta y materializa `fg_operacion_comercial` y sus detalles. Cada medio nuevo llega a `fg_pago` directamente como **`CAN`**, con `fechacreacion = CURRENT_TIMESTAMP`. Actualiza `importe_pagado`, `saldo_pendiente` y estado de orden y operación. Una orden parcial permanece `PENDIENTE` aunque ya tenga cobros `CAN`. Confirma con `COMMIT`. Después, el controlador intenta registrar `PAGOS_GUARDADOS` en `fg_auditoria_acceso`. |
| Guardar facturación | `PUT …/facturacion` → `faregas-facturacion.controller.js → guardar` → `faregas-facturacion.service.js → guardarFacturacion`. | Transacción distinta. Al contado requiere orden pagada y sin saldo pendiente. Valida datos/condición, conserva historial, guarda `fg_facturacion` como `BORRADOR`, cuotas de crédito cuando corresponda y snapshots fiscales. Reutiliza importes y medios de pago ya guardados. |
| Preflight y comprobante | `GET …/facturacion/preflight` y `POST …/facturacion/emitir` → `obtenerPreflight` y `emitirFacturacion/reservarEmision`. | Preflight comprueba datos técnicos/fiscales. Con NubeFact apagado, la emisión ordinaria devuelve 503 antes de reservar correlativo. Si está habilitada y aprobada, la reserva usa bloqueo, identidad fiscal e intento en `fg_facturacion_intento`; luego se consulta/envía y se persiste el resultado. Los cobros previos pertenecen a otra transacción. |
| Certificado final | `faregas-emision.ts → ejecutarEmisionCombinada` y `faregas-certificados.service.js → emitirCertificado`. | Secuencia normal: comprobante, verificación y emisión técnica. El servicio bloquea el certificado, valida y asigna número definitivo en su circuito. La contingencia excepcional tiene su autorización propia y no cambia el registro de caja. |
| Dashboard y reportes | `GET /api/faregas/dashboard/detalle/pagos` → `obtenerDetallePagos` → `DashboardPagos.tsx`. El resumen usa `pagos_reales` y `consultarDistribucionPagos`. `faregas-reporte-financiero.service.js` entrega el dataset de reportes. | El panel cuenta y suma `fg_pago.estado = 'CAN'` por sede y `fechacreacion`. No requiere certificado emitido ni comprobante aceptado; tampoco comprueba el estado de la orden para ese indicador. El reporte financiero aplica filtros adicionales de operación/período al construir las hojas. |

Enlaces de código · [Rutas de certificados](../routes/faregas-certificados.routes.js) · [Controlador de pagos](../controllers/faregas-pagos.controller.js) · [Servicio de pagos](../services/faregas-pagos.service.js) · [Facturación](../services/faregas-facturacion.service.js) · [Certificados](../services/faregas-certificados.service.js) · [Dashboard](../services/faregas-dashboard.service.js) · [Reporte financiero](../services/faregas-reporte-financiero.service.js) · [Wizard](../../../../farenetFrontend/src/modules/faregas/views/NuevoCertificado/NuevoCertificadoView.tsx) · [Dashboard de pagos](../../../../farenetFrontend/src/modules/faregas/views/Dashboard/components/DashboardPagos.tsx).

### Estados y evidencia persistida

| Entidad | Estados y campos comprobados en el código o DDL |
|---|---|
| `fg_certificado` | La ruta ordinaria escribe `BORRADOR`, `EMITIDO` y `ANULADO`. El DDL de referencia deja `estado` como texto y restringe `paso_actual` por separado. «Pendiente» puede ser una etiqueta de interfaz. |
| `fg_facturacion` | CHECK con `BORRADOR`, `PENDIENTE`, `PENDIENTE_SUNAT`, `ACEPTADO`, `RECHAZADO`, `ERROR`, `ANULADO`. En Inicio, sin fila, `BORRADOR` y `PENDIENTE` comparten la etiqueta **Pendiente**. Revisar intento, número asignado y fechas para distinguirlos. |
| `fg_orden_pago` | CHECK con `PENDIENTE`, `PAGADO`, `ANULADO`; importes total/pagado y saldo. `PAGADO` también se usa para cortesía con total cero y sin filas de pago. |
| `fg_pago` | Texto `estado`; en los escritores activos revisados el ingreso nuevo se inserta como `CAN`. El DDL base valida importe positivo, dígitos de tarjeta y modalidad. No almacena en esta ruta una etapa de preparación, un evento separado de confirmación ni un egreso de devolución. `sendedtooffisis` empieza en falso y no clasifica la recepción física. |
| `fg_operacion_comercial` | `BORRADOR`, `PENDIENTE_PAGO`, `PAGADO`, `FACTURADO`, `ANULADO`. La fiscalización y el cierre de caja no son el mismo estado. |
| Fiscal y auditoría | `fg_facturacion_intento`, `fg_credito`, `fg_debito`, `fg_documento_anulacion`, `fg_solicitud_operacion`, `fg_auditoria_acceso` y las entidades de contingencia capturan su propio tramo. `PAGOS_GUARDADOS` tiene actor/fecha y resumen de orden, no prueba recepción física. El detalle del Dashboard atribuye «Registrado por» al creador de la orden, que puede ser otra persona distinta de quien añadió el pago. |

[DDL de referencia](../../../database/MIGRACION_SCRIPT.sql) · [013 mínima y trigger bancario](migrations/013_fg_cuenta_bancaria_minima_fase1.sql) · [Estado de comprobante en Inicio](../../../../farenetFrontend/src/modules/faregas/utils/documentos-electronicos.ts).

## B. Diagnóstico del diseño y del Dashboard

**Sí, el sistema puede confundir preparación con ingreso.** La transición ocurre cuando el backend confirma el `PUT` de pagos. El efecto de autosave envía ese mismo `PUT` que un guardado voluntario. En efectivo, un importe válido y dentro del total basta para producir la fila `CAN`. La BD registra que el sistema contabilizó el importe. El código no recibe un dato separado que diga si el cajero lo recibió. Dicho problema antecede a NubeFact y puede ocurrir incluso sin fila fiscal.

- **Borrador sin pago** · una orden pendiente o inexistente, sin `CAN`, aporta cero a caja.
- **Borrador con pago escrito pero no agregado** · el importe sólo está en el formulario. Al **agregar** la fila y acabar el autosave, deja de existir una distinción persistida entre preparación y cobro físico.
- **Borrador con dinero recibido** · la fila `CAN` puede representar un cobro legítimo previo a la emisión. Excluir por estado del certificado eliminaría del indicador estos cobros.
- **Certificado emitido o emisión fallida con cobro** · ambos pueden aportar el mismo pago `CAN`. Es adecuado para caja si se recibió el dinero. El estado fiscal debe poder consultarse por separado.
- **Pago revertido** · el Dashboard omite estados diferentes de `CAN`, pero las rutas revisadas no registran una devolución de tesorería ligada al pago original. Un documento fiscal anulado no disminuye ese indicador por sí solo.
- **Conciliación** · el reporte financiero devuelve órdenes/pagos y `en_periodo`, y el consolidador frontend aplica su propia agrupación y condiciones comerciales. Su clasificador reconoce `CAN`, `CONFIRMADO` y `PAGADO`, mientras el Dashboard y el reporte de venta mensual usan `CAN`. El exportable de operación no sustituye un libro de caja por fecha/medio. Validar qué vocabulario aparece en AWS y conciliar períodos, medios y saldos antes de unificar métricas.

La falla de presentación es secundaria. «Pagos reales» comunica un grado de certeza que hoy el dato `CAN` no garantiza. El vínculo fiscal y el contabilizado de caja son ejes distintos. Separar ambos evita esconder ingresos legítimos y permite investigar los registros sin evidencia.

## C. Caso ABC123 · qué está comprobado y cómo verificarlo

El equipo reporta borrador #2, orden #1, pago #1 de S/ 80 en efectivo y «Comprobante pendiente» en la interfaz. El código y el ensayo local explican cómo esa combinación resulta visible en caja. La etiqueta fiscal no confirma que se haya contactado NubeFact. Primer paso: cotejar la conexión entre IDs, estado real y marcas de tiempo. Segundo paso: conciliar con el cierre de caja, recibo o constancia disponible y confirmación del cajero. `PAGOS_GUARDADOS` explica que hubo una persistencia, sin identificar de forma concluyente si el envío fue automático o si el dinero cambió de manos.

Ejecutar únicamente con acceso autorizado, en la base esperada y en lectura. Si una columna de auditoría difiere, consultar el catálogo antes de adaptar el SELECT.

```sql
BEGIN READ ONLY;

SELECT c.id AS certificado_id, v.placa, c.planta_key, pl.nombre AS sede,
       pl.empresa_key, c.estado AS estado_certificado, c.paso_actual,
       o.id AS orden_id, o.estado AS estado_orden,
       o.importe_total, o.importe_pagado, o.saldo_pendiente,
       p.id AS pago_id, p.estado AS estado_pago, p.tipocontado_key,
       p.importe, p.fechacreacion AS registrado_en,
       o.usuariocreacion_username AS creador_orden,
       oc.id AS operacion_id, oc.estado AS estado_operacion
FROM public.fg_certificado c
LEFT JOIN public.fg_certificado_vehiculo v ON v.certificado_id = c.id
LEFT JOIN public.fg_planta pl ON pl.key = c.planta_key
LEFT JOIN public.fg_orden_pago o ON o.certificado_id = c.id
LEFT JOIN public.fg_operacion_comercial oc ON oc.id = o.operacion_id
LEFT JOIN public.fg_pago p ON p.orden_pago_id = o.id
WHERE c.id = 2
ORDER BY o.id, p.id;

SELECT f.id, f.estado, f.serie, f.numero, f.fecha_creacion,
       f.fecha_ultimo_intento, i.numero_intento, i.estado AS estado_intento,
       i.fecha_creacion AS inicio_intento
FROM public.fg_facturacion f
LEFT JOIN public.fg_facturacion_intento i ON i.facturacion_id = f.id
WHERE f.certificado_id = 2 OR f.operacion_id IN (
    SELECT operacion_id FROM public.fg_orden_pago WHERE certificado_id = 2
)
ORDER BY f.id, i.numero_intento;

SELECT o.id, o.importe_pagado, count(p.id) AS filas_can,
       round(COALESCE(sum(p.importe), 0)::numeric, 2) AS suma_can
FROM public.fg_orden_pago o
LEFT JOIN public.fg_pago p ON p.orden_pago_id = o.id AND p.estado = 'CAN'
WHERE o.id = 1 AND o.certificado_id = 2
GROUP BY o.id, o.importe_pagado;

SELECT fecha_evento, evento, exitoso, username, entidad, entidad_id, paso,
       datos->>'importePagado' AS importe_pagado_evento,
       datos->>'estadoOrden' AS estado_orden_evento
FROM public.fg_auditoria_acceso
WHERE certificado_id = 2
  AND (categoria IN ('PAGO','FACTURACION') OR evento = 'PAGOS_GUARDADOS')
ORDER BY fecha_evento, id
LIMIT 100;

ROLLBACK;
```

Clasificación del caso tras verificar. Si caja confirma recepción, mantener el cobro y tratar la emisión como pendiente. Si caja confirma que no hubo ingreso, clasificar el registro como discrepancia a conciliar. Si no hay evidencia suficiente, dejarlo pendiente de revisión. En ninguna de esas tres situaciones esta auditoría habilita una modificación del pago #1.

## D. Riesgos, dinero real y medios de pago

| Escenario | Comportamiento comprobado y riesgo |
|---|---|
| Registra S/ 80 sin cobrar | Agregar y dejar vencer el autosave puede crear `CAN` y marcar orden pagada. Es el defecto principal. Para un parcial también puede ingresar a caja aun con orden pendiente. |
| Cobra y NubeFact falla | El cobro previo queda confirmado en su transacción. Con NubeFact deshabilitado, se comprobó el 503 antes de conectar a la BD para emisión. Una falla posterior a una reserva puede dejar comprobante e intento pendientes; se debe reconciliar antes de reenviar. Facturación fallida no equivale a reversa de dinero. |
| Abandono, navegador cerrado y recuperación | Si el envío no llegó, se pueden perder datos locales. Si el servidor confirmó y se perdió la respuesta, subsisten las filas y se recuperan por GET. Un cierre entre los PUT de pagos y facturación puede dejar ambos en estados distintos. La transacción de un solo PUT sí revierte si falla antes del commit. |
| Dos operadores o doble guardado | El servicio bloquea certificado y orden y usa un multiconjunto de firmas para banco/tarjeta y total para efectivo. Reenviar el mismo conjunto bajo la misma orden conserva filas. Coincidir por importe no distingue dos recibos de efectivo idénticos; las firmas no constituyen una clave idempotente global entre órdenes y el código permite nuevas ocurrencias de una firma si se mandan como otra fila y el total lo permite. Carrera real con dos conexiones pendiente de QA. |
| Doble emisión o reintento fiscal | El flujo usa bloqueo del comprobante durante reserva, intentos y verificación fiscal, y la UI reutiliza el comprobante ya emitido. El ejercicio con ambas banderas apagadas verificó dos rechazos antes de reservar. La carrera con proveedor habilitado sólo debe ensayarse con transporte simulado. |
| Cambio de importe | Rechaza cambiar el total capturado de la orden y cambiar/retirar efectivo ya persistido. El flujo de descuentos también evita rebajar por debajo de lo ya pagado. Conservar registros legítimos y resolver diferencias por una operación auditada. |
| Anula después de cobrar | `anularBorrador` admite determinados pasos si no hay fila de facturación y cambia el certificado, sin devolver dinero ni borrar el pago. Una NC total aceptada puede anular un certificado emitido, sin registrar un egreso. No usar la anulación fiscal como evidencia de devolución. |
| Devuelve dinero | En los flujos auditados no se encontró un evento de tesorería de devolución, con importe, actor, fecha, autorización y vínculo al ingreso. El trigger 013 protege datos bancarios; su propósito no es el arqueo ni la reversión. Existe una ruta de impacto de productos que puede borrar pagos y órdenes en operaciones alcanzadas y se protege según condiciones fiscales. También hay cascadas en el DDL base. Auditar guardas de conservación de pagos antes de usar cualquier limpieza. |

**Medios.** Efectivo se agrupa por importe. Tarjeta exige referencia y modalidad cuando corresponde. Yape y Plin se identifican como filas del catálogo de tarjeta si están configuradas; la UI contempla referencia específica, sin que ello demuestre conciliación del depósito. La transferencia exige cuenta FAREGAS activa, referencia y fecha; 013 guarda `cuenta_bancaria_key` y snapshot y protege los valores históricos. Pago mixto agrega medios a la misma orden. Parciales pueden ingresar en caja con saldo pendiente. Crédito puro impide generar pagos y persiste sus cuotas en facturación. Descuentos cambian el total exigible conforme a sus reglas; cortesía autorizada liquida la orden a cero sin entrada de caja. SPOT conserva su evaluación fiscal separada.

Fuentes · [Reglas de pagos](../services/faregas-pagos.rules.js) · [Impacto de productos](../services/faregas-productos-impacto.service.js) · [Documentos electrónicos y NC](../services/faregas-documentos-electronicos.service.js) · [Consolidación de reportes](../../../../farenetFrontend/src/modules/faregas/utils/faregas-reporte-financiero.ts).

## E. Propuestas para aprobación

| Opción | Alcance | Ventaja y riesgo |
|---|---|---|
| Corrección mínima con confirmación explícita | Dejar de enviar el PUT confirmatorio desde el autosave del paso Pago. Mantener la edición de preparaciones sólo en memoria por el momento, o usar un almacenamiento de borrador autorizado si persiste entre dispositivos. Usar una acción de caja explícita que indique importe y medios recibidos, valide sede/rol y confirme en servidor. Cambiar también el contrato backend para que un cliente antiguo no convierta un guardado técnico en `CAN`. Los flujos de emisión siguen operando sobre cobros confirmados. | Acota el cambio y puede preservar todas las filas actuales. La versión sin persistencia de preparación pierde avances al salir. Requiere coordinar clientes y probar crédito, parciales, SPOT y ventas que hoy reutilizan validadores. |
| Rediseño de cobranza | Persistir intención de pago separada del movimiento contable. Registrar confirmación y devolución/reversión como eventos trazables, con actor, sede/caja, fecha efectiva, motivo, importe, vínculo al original e idempotencia. Validar que el total a devolver no supere lo recibido. Exponer dimensiones separadas de estado técnico, fiscal y de tesorería. | Conserva borradores editables, arqueo y trazabilidad de reintegros. Requiere modelo, permisos, integridad, migraciones propias y conciliación histórica aprobadas. Mantener `fg_pago` legado y sus snapshots. El estado de certificados viejos no permite decidir qué cobros revertir. |

Prioridad propuesta para revisión: exigir confirmación explícita para nuevos cobros y conciliar los históricos por evidencia. Evitar una reclasificación masiva basada en `BORRADOR`. Cualquier cambio posterior debe preservar la cuenta 013, el guardado local con NubeFact apagado, la selección de series y las reglas de autorización ya instaladas.

## F. Pruebas y cobertura

| Prueba | Resultado |
|---|---|
| Regresiones backend seleccionadas | **85 aprobadas, 0 fallidas, 1 omitida** que requería PostgreSQL aislado. Incluyen guardado de facturación con integración apagada, crédito, mezcla de medios, idempotencia por reenvío, descuentos y cortesías, SPOT, reglas del parche 013, reportes y reservas simuladas. |
| Regresiones frontend seleccionadas | **110 aprobadas, 1 fallida**. Una expectativa ya presente en el árbol local de la prueba de contingencia pide el texto «desactivada en este ambiente» ante cupo DEMO agotado. El componente sí muestra el diagnóstico de 50 comprobantes y la acción excepcional permanece ausente. Se deja el hallazgo registrado para revisión independiente. Las suites de orden del wizard, recuperación, crédito, emisión y reportes se ejecutaron sin cambios. |
| Ensayo dirigido con servicios reales y BD simulada | El GET inicial devuelve cero pagos; el guardado vacío crea orden pendiente; un fallo tras INSERT solicita rollback; un parcial persiste como `CAN`; efectivo 30 + tarjeta 50 suma 80; doble guardado conserva IDs; el GET recupera pagos; se rechaza cambiar un cobro o el total; doble emisión con bandera apagada se bloquea antes de reservar; Dashboard incluye 80 con certificado borrador. |
| Anulación y devolución | Ensayo dirigido de `anularBorrador` sin fila fiscal: cambia a `ANULADO`, conserva orden pagada y el Dashboard mantiene 80. Devolución quedó como brecha estática porque el flujo revisado carece de una acción de egreso equivalente. No se simuló como exitosa. |
| Límites de evidencia | Los ensayos usan mocks y código de servicios; no prueban la concurrencia PostgreSQL, recepción física ni el cierre de caja de SURCO. La comprobación del autosave combina lectura estática de la llamada y regresiones del wizard; no se abrió navegador real ni se hicieron escrituras en ninguna base. |

## G. Plan sin ejecutar

1. Acordar con Caja y Finanzas qué acción prueba recepción, quién puede confirmar y devolver, regla por medio y alcance por sede/caja. Conciliar la evidencia de ABC123 antes de clasificarlo.
2. Diseñar el contrato de intención y confirmación en `faregas-certificados.api.ts`, `NuevoCertificadoView.tsx`, `PagoStep.tsx`, rutas, validador, controlador y `faregas-pagos.service.js`. Aplicar idempotencia explícita y conservar el bloqueo por orden. Revisar aparte venta directa y duplicados para mantener su semántica.
3. Diseñar lectura de caja y conciliación en `faregas-dashboard.service.js`, `DashboardPagos.tsx` y reportes. Mostrar confirmados, estado fiscal y reversas sin deducir la realidad de caja desde un borrador. Revisar las rutas de abandono/limpieza y la auditoría de actor y timestamp dentro de la transacción de dinero.
4. Ensayar carrera de dos operadores, respuesta perdida, doble confirmación, devolución parcial/total, reversión idempotente, arqueo y conservación de snapshots de 013 con base aislada y transporte fiscal simulado. Validar diferencias por versión contra AWS mediante hashes y las consultas de solo lectura antes de proponer el parche.
5. Solicitar autorización de implementación y cualquier migración `fg_*` estrictamente necesaria. Planificar transición compatible de frontend/backend y tratamiento caso a caso de los pagos históricos. Mantener apagada la emisión y dejar intactas las tablas de otros sistemas.

**Control de alcance.** Se añadió únicamente este informe para esta auditoría. Los pagos, certificados, scripts de producción, correlativos, cuentas bancarias y procesos de AWS quedaron fuera de la ejecución.

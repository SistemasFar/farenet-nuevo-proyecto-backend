# Errores conocidos

El código aparece en la respuesta de la API, en la pestaña Red del navegador. Los errores internos traen también una `referencia` que permite ubicarlos en el registro del servidor.

## Mensajes frecuentes

| Código | Causa | Solución |
|---|---|---|
| `BORRADOR_VENCIDO` | Pasaron 24 horas | Crear otro expediente. Si estaba cobrado, puede sustentar una esquela |
| `CUENTA_FAREGAS_NO_CONFIGURADA` | No hay cuenta bancaria activa, o falta la migración 013 | Registrar la cuenta con la plantilla `013_alta_y_rotacion_…` |
| `PERMISOS_PERFIL_FUERA_DE_ALCANCE` | Quien edita no tiene el permiso que quiere dar | Que lo haga alguien que lo tenga, o el DBA la primera vez |
| `SALDO_INSUFICIENTE` | No quedan números, hojas o stickers libres | Revisar saldo y reservas. Distribuir más |
| `CENTRAL_SALDO_INSUFICIENTE` | El almacén central no tiene la cantidad pedida de ese material | Registrar antes la recepción general en el central, o pedir menos |
| `CENTRAL_RANGO_NO_DISPONIBLE` | Algún número del rango no está en el central para ese DG | Usar los números que muestra la pantalla |
| `INGRESO_DIRECTO_RETIRADO` | Se llamó a un ingreso directo, ya retirado | Recibir del almacén central |
| `RECEPCION_NO_MODIFICABLE` | Se quiso cambiar la cantidad o los números de una recepción | Anularla y recibirla de nuevo |
| `DIFERENCIA_FISICA_NO_AUTORIZADA` | Hojas o stickers distintos a los del rango, sin permiso de ajustar ni de distribuir | Recibir lo que propone la pantalla, o pedirlo a quien tenga el permiso |
| `TITULAR_PRINCIPAL_PROTEGIDO` | Se quiso eliminar al propietario principal | Corregir sus datos |
| `AJUSTE_NO_SUMA_STOCK` | Se quiso sumar con un ajuste | Recibir del almacén central |
| `RECTIFICACION_NO_INSTALADA` | Falta la migración 022 | Instalarla |
| `HOJAS_NO_INSTALADAS`, `REINICIO_NO_INSTALADO` | Falta la migración 023 | Instalarla antes que el código |
| `HOJAS_SEDE_NO_HABILITADA` | La sede no tiene un punto de venta de hojas activo | Cambiar a SURCO, o agregar el punto de venta |
| `HOJAS_RANGO_VENDIDO`, `_RESERVADO`, `_NO_INGRESADO` | Algún número del rango ya se vendió, está en otra venta o nunca se ingresó | Revisar los rangos disponibles en Inventario |
| `HOJAS_VENTA_CON_COBRO` | Se quiso cancelar una venta con el cobro confirmado | Devolver el cobro en caja y cancelar después |
| `REINICIO_BLOQUEADO` | Hay operaciones pendientes de ese código DG | Resolver lo que muestra la pantalla |
| `REINICIO_RESUMEN_DESACTUALIZADO` | Los datos cambiaron mientras se revisaba el resumen | Revisarlo de nuevo |
| `RECTIFICACION_RANGO_NO_REGISTRADO` | Algún número del rango original no está en el central ni en una sede | Revisar el tipo y los números en el Kardex |
| `RECTIFICACION_SEDE_NO_AUTORIZADA` | El rango incluye una sede que el usuario no tiene | Que lo haga alguien con todas las sedes del rango |
| `RECTIFICACION_FALTAN_PERMISOS` | El perfil no puede anular o emitir notas de crédito | Asignar los permisos que muestra la vista previa |
| `RECTIFICACION_VISTA_DESACTUALIZADA` | Algo cambió desde la vista previa | Pulsar otra vez **Ver qué cambia** |
| `RECTIFICACION_CON_DOCUMENTOS_PENDIENTES` | Quedan documentos sin resolver | Resolverlos y reintentar |
| `RECTIFICACION_EN_CURSO` | Otra persona la está procesando, o el proceso anterior se cortó | Esperar hasta 3 minutos |
| `RECTIFICACION_SEDE_OCUPADA` | Una sede está emitiendo en ese momento | Repetir en unos segundos |
| `RANGO_RESERVADO_RECTIFICACION` | Los números son los corregidos de una rectificación en proceso | Terminar esa rectificación |
| `ALMACEN_CENTRAL_NO_INSTALADO` | Falta la migración 020 | Instalarla |
| `ESQUELA_NO_INSTALADA` | Falta la migración 019 | Instalarla |
| `SEDE_ALMACEN_CHIP_NO_HABILITADA` | La sede no maneja chips | Usar COLINA, SURCO o SURQUILLO |
| `IDEMPOTENCIA_CONFLICTO` | La misma solicitud llegó con datos distintos | Recargar y registrar de nuevo |
| `CERTIFICADO_REEMPLAZADO_POR_ESQUELA` | Se intentó anular o acreditar un certificado reemplazado | No corresponde. El comprobante sostiene al certificado nuevo |
| `PLAZO_ANULACION_VENCIDO` | Terminó el plazo para anular el documento | Evaluar nota de crédito |
| `CERTIFICADO_IMPORTE_CERO_NO_ANULABLE` | El certificado fue de cortesía | No admite anulación |
| `NUBEFACT_DEMO_*` | El perfil DEMO no está completo o la sede no está autorizada | Revisar las variables DEMO |
| `MOTOR_PDF_NO_DISPONIBLE` | No encuentra Chrome ni Edge | Instalarlo o definir `CHROME_BIN` |
| `MEDIO_PAGO_RETIRADO` | Se usó Cuponidad o Pago Web | Elegir otro medio |
| `CERTIFICADO_ANULADO_NO_IMPRIMIBLE` | Se quiso ver o imprimir un certificado anulado | No corresponde. Sus datos siguen en el expediente |
| `CERTIFICADO_REEMPLAZADO` | Se quiso imprimir como vigente uno reemplazado por esquela | Imprimir el nuevo |
| `PERFIL_SISTEMAS_RESTRINGIDO`, `CUENTA_SISTEMAS_PROTEGIDA` | Quien opera no tiene el perfil SISTEMAS | Pedirlo a alguien que lo tenga |
| `PERFIL_PROPIO_NO_MODIFICABLE` | Se quiso cambiar el perfil de la propia cuenta | Pedirlo a otra persona autorizada |
| `PRECIOS_INCONSISTENTES` | El precio sin IGV no corresponde al de venta | Volver a escribir el precio de venta |
| `EXTERNO_NO_CONFIGURADO` | Falta `API_DNI_TOKEN`, o `API_DNI_URL` y `API_DNI_FARENET_TOKEN` cuando el proveedor es `FARENET` | Agregarlos a la configuración del servidor y arrancar otra vez el Node de FAREGAS |

## Problemas ya resueltos

| Problema | Causa | Corrección |
|---|---|---|
| Un borrador creado después de las 7 p. m. aparecía en el día siguiente | El filtro usaba el día de UTC | Usa el día de Lima |
| Eliminar un producto podía borrar certificados emitidos | La limpieza del conjunto los incluía si no tenían comprobante aceptado | Se rechaza con `CERTIFICADOS_EMITIDOS_PROTEGIDOS` |
| El 23/12/2026 parecían faltar certificados de SURQUILLO en AWS | La consulta se hizo en otra sede. No se confirmó ninguna pérdida | Ninguna. Revise primero la sede activa en el encabezado |
| El aviso de una notificación cerraba la ventana abierta | Las dos usaban la misma ventana emergente | El aviso espera |
| «Faltan 2 datos para continuar» pedía el documento del dueño sin mostrar dónde escribirlo | La pantalla lo había ocultado y dado por opcional, pero una segunda validación lo seguía exigiendo en GLP y Conformidad | Desde el 28/12/2026 el documento del dueño no se pide en ningún certificado y ninguna validación lo exige. Solo se escribe en facturación |
| Un pago guardado contaba como cobrado | El autoguardado registraba ingresos | Migración 015: preparar y confirmar son pasos distintos |
| Una sede sumó 999 chips que nadie le entregó | La recepción de sede no miraba ni descontaba el almacén central | Migración 021: todo ingreso sale del central |
| Una solicitud de anulación quedaba en error aunque todo estaba anulado | SUNAT aceptaba al instante y el certificado se anulaba antes de cerrar la solicitud | La ejecución reconoce esa anulación, la enlaza y la registra en el Kardex |
| Una baja que falló no se podía reintentar | Se intentaba registrar otra con el mismo código | Se consulta y, si no llegó, se reenvía la misma |
| Los archivos se descargaban como `documento.pdf` o `certificado.pdf` | Cada pantalla ponía su nombre | Un solo lugar arma el nombre con el número real |
| Una recepción anulada desaparecía del inventario | El material no volvía al central | La anulación lo devuelve |
| Error 409 al emitir en DEMO | La sede no tenía rango activo para ese tipo | Activación automática al registrar la recepción |
| Error 409 al pulsar Ir a Inicio después de emitir | El guardado automático trataba de editar un certificado ya emitido | El asistente cierra el borrador al emitir |
| Chips de 40 dígitos rechazados | La columna era corta | Migración 017 |
| Falla al instalar la 017 y la 018 desde pgAdmin | Diferencias de fin de línea y edición del archivo | Ejecutores `sql017.cjs` y `sql018.cjs`, que comprueban la huella |
| El teléfono de los comprobantes era siempre el mismo | Se tomaba de la empresa | Contacto por sede |
| La caída de una conexión cerraba el backend | Evento de error sin atender | `config/database.js` |
| El SQL maestro parecía distinto de una base igual | PostgreSQL escribe los `CHECK` de dos formas equivalentes | El inventario las unifica antes de comparar |
| Una anulación del 28 salía con fecha 27 en el Excel | Una fecha sin hora se convertía a medianoche UTC y luego a Lima | `faregas-fecha-lima.sql.js` y `fecha-fiscal-dia.ts` |
| Después de las 7 p. m., un listado abierto sin fechas salía vacío | El servidor tomaba el día en UTC | `faregas-paginacion.rules.js` usa el día de Lima |
| La consulta de DNI y RUC nunca encontraba datos | El proveedor cambió los nombres de sus campos | `consulta-identidad.adapter.js` lee los dos formatos |

## Pendientes conocidos

- `GET /api/faregas/dashboard/documentos-emitidos-extendido` sin fechas responde 500 en lugar de 400. La pantalla siempre las envía.
- Las rutas de `/api/maestros` no exigen sesión. Ver [Seguridad](03_SEGURIDAD_Y_PERMISOS.md#puntos-que-conviene-revisar).
- El tipo de documento del titular y del cliente admite 10 caracteres en la base. `CARNETEXTRANJERIA` no cabe. Ampliarlo requiere una migración.
- Los datos de facturación escritos en el paso Vehículo se guardan desde el paso Pago. Si se recarga la página antes, hay que escribirlos otra vez. Los del propietario sí se conservan.
- Pruebas desactualizadas: ver [Pruebas](09_PRUEBAS.md).

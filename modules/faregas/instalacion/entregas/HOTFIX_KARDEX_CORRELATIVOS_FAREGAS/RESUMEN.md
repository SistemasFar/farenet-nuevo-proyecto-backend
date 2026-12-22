# Correlativos por sede y DG: resumen de la implementación local

> **Paquetes para AWS (16/12/2026):** carpeta `PAQUETES_AWS`, con su propio `INSTRUCCIONES_AWS.md` y `BLOQUEANTES.md`. Reemplazan los pasos 1, 2 y 4 de `INSTALACION.md`.

Estado: terminado y probado en esta computadora. No se hizo commit, push ni despliegue, y no se ejecutó nada en AWS. Los paquetes de `PAQUETES_AWS` ya están contrastados con el diagnóstico real y esperan autorización.

## Qué hace ahora Configuración > Correlativos

- **Disponibilidad.** Por sede y tipo: disponibles, reservados, cobrados sin correlativo, consumidos, inutilizados, hojas y stickers, con semáforo (verde desde 10, ámbar de 1 a 9, rojo en 0).
- **Recepciones.** Registro por sede y tipo del catálogo, sin el límite de 50. Se admiten varias recepciones a la vez y se consumen por orden de llegada. Dos sedes no pueden tener el mismo número de un mismo DG; dos DG distintos sí pueden coincidir. Se rechazan números que ya figuran en certificados emitidos.
- **Kardex.** Movimientos que no se editan ni se borran. Un error se corrige con un movimiento compensatorio. Filtros y Excel.
- **Historial.** Reservas vigentes y quién hizo cada cambio.
- **Campanita.** Un aviso por cada cruce de nivel para los perfiles que tengan el permiso de recibirlo, según su sede. Al pulsarlo se abre la sede y el tipo del aviso. Si falla la entrega, un proceso interno reintenta cada minuto, sin el cron general ni NubeFact. Registrar una recepción pequeña no genera aviso, porque no es una bajada de stock.

## Permisos: todo se administra en Usuarios > Perfiles

Ningún acceso depende del nombre del perfil. El backend lee los permisos vigentes en cada petición, así que un cambio de perfil vale de inmediato, incluso con la sesión abierta. Los botones de la pantalla se actualizan cuando la sesión vuelve a cargar los permisos.

| Casilla, dentro de Configuración | Qué permite | Asignación inicial |
|---|---|---|
| Correlativos | Disponibilidad, Recepciones (registrar y editar), Kardex, Historial y Excel | La que ya tenga cada perfil |
| Registrar ajustes, pérdidas, deterioros e inutilizaciones | Esas cuatro operaciones | Nadie |
| Compensar movimientos del kardex | Corregir un movimiento | Nadie |
| Cerrar rangos y anular recepciones | Ambas | Nadie |
| Activar sedes y regularizar rangos mixtos | Activar, desactivar y regularizar | Nadie |
| Configurar hojas y stickers por certificado | Vale para todas las sedes | Nadie |
| Recibir alertas de stock bajo o agotado | Aviso en la campanita | Supervisor y Sistemas |

- Las cinco operaciones sensibles solo funcionan junto con Correlativos. Al quitar Correlativos se quitan con él.
- El permiso de avisos es independiente. Quien lo tenga sin Correlativos ve el aviso, pero no puede abrir el registro.
- La asignación inicial de los avisos se hace una sola vez. Repetir el SQL no devuelve lo que se haya retirado en la pantalla.
- Cada consulta y cada cambio exige además que la sede esté asignada al usuario, también en las rutas antiguas de correlativos, que antes no lo comprobaban. Las que abarcan todas las sedes exigen el permiso de acceso global.

### Series y Correlativos son independientes (confirmado el 15/12/2026)

| Casillas del perfil | Facturación > Series | Configuración > Correlativos |
|---|---|---|
| Solo Series | Entra | No entra |
| Solo Correlativos | No entra | Entra |
| Ambas | Entra | Entra |
| Ninguna | No entra | No entra |

Vale en la pantalla y en la API. Antes estaban cruzados en los dos sentidos: Series abría Correlativos, y la API de Series aceptaba también a quien solo tenía Correlativos.

Existía además un permiso antiguo, `CONFIGURACION_SERIES`, que abría ambos sin que la casilla estuviera marcada. **Ya no abre ninguno de los dos.** Sigue en el catálogo y no se borra de ningún perfil.

Consecuencia: un perfil que hoy entra a Correlativos solo por Series o por el permiso antiguo dejará de entrar hasta que se le marque la casilla. No se asigna nada automáticamente; el diagnóstico los lista con sus usuarios y sedes.

## Reserva al cobrar (solo en sedes activadas)

- El cobro aparta un cupo, no un número. El número definitivo se entrega al emitir.
- Una operación cobrada o con comprobante enviado conserva su cupo aunque venza el borrador.
- Sin stock, el efectivo se rechaza. Si el dinero ya entró por un medio externo, se puede registrar el cobro y el certificado queda pendiente hasta la próxima recepción.
- Ninguna transacción nueva espera respuestas externas. No cambió la numeración tributaria ni NubeFact.

## Rangos actuales

Quedan como "Mixto histórico", sin asignarles ningún DG. Instalar no cambia la forma de emitir: cada sede sigue igual hasta que se active desde la pantalla.

## Archivos

Los marcados con * ya tenían cambios anteriores sin commit, que se conservaron.

Backend, nuevos (`modules/faregas/`):
- `database/migrations/016_fg_kardex_correlativos.sql`, `..._verificacion.sql`, `..._reversion.sql`
- `services/faregas-correlativos-kardex.service.js`, `faregas-correlativos-consultas.service.js`, `faregas-correlativos-alertas.service.js`
- `tests/faregas-correlativos-kardex-pg17.test.js`, `faregas-correlativos-flujo-http-pg17.test.js`, `faregas-correlativos-sin-migracion.test.js`, `faregas-correlativos-permisos-pg17.test.js`

Backend, modificados:
- `app.js`
- `controllers/`: `faregas-certificados-correlativos`, `faregas-contingencia`, `faregas-facturacion`, `faregas-pagos`*, `faregas-certificados`*
- `routes/faregas-certificados.routes.js`*, `routes/faregas-config.routes.js` (solo un comentario)
- `middlewares/faregas-config-permissions.middleware.js` (Series exige solo su casilla)
- `tests/`: `faregas-acceso-universal`*, `faregas-config-permissions`, `faregas-modulos-autorizacion` (expectativas, por la separación)
- `services/`: `faregas-autorizacion-permisos` (solo un comentario), `faregas-correlativos-sede`, `faregas-facturacion`, `faregas-notificaciones`, `faregas-permisos-sensibles.constants`, `faregas-certificados`*, `faregas-pagos`*

Frontend, nuevos (`src/modules/faregas/views/`):
- `Configuracion/components/correlativos/` (6 archivos) y `TabCorrelativos.test.tsx`
- `Configuracion/FaregasConfiguracionView.enlace.test.tsx`, `Usuarios/UsuariosView.correlativos.test.tsx` y `src/components/FaregasNotificationBell.correlativos.test.tsx`
- `NuevoCertificado/components/NuevoCertificado/AvisoCupoCorrelativo.tsx`

Frontend, modificados:
- `src/components/FaregasNotificationBell.tsx`
- `src/modules/faregas/services/faregas-correlativos-sede.api.ts`, `faregas-certificados.api.ts`*
- `src/modules/faregas/utils/configuracion-permisos.ts` y su prueba
- `src/modules/faregas/views/Configuracion/FaregasConfiguracionView.tsx` y su prueba
- `src/modules/faregas/views/Configuracion/components/TabCorrelativos.tsx`, `Usuarios/UsuariosView.tsx`, `Usuarios/permisosSensibles.ts`, `NuevoCertificado/NuevoCertificadoView.tsx`*

Estado de Git de ambos repositorios: `evidencia/git-farenetBackend.txt` y `evidencia/git-farenetFrontend.txt`. Se cambiaron las expectativas de **ocho pruebas existentes**, todas por la separación entre Series y Correlativos (detalle en PRUEBAS.md).

## Pendiente de que lo confirmes

1. DG 38: no existe en el catálogo; no se creó. Conformidad usa hoy el 39.
2. Hojas y stickers por certificado de cada tipo. Mientras no se configuren, no se controlan ni se descuentan.
3. Consumo físico en duplicados y rectificaciones. Hoy no descuentan nada.
4. Si las hojas vienen preimpresas con el número.
5. Numeración de T1 y T2. Sin ancho en el catálogo no pueden recibir rangos.
6. Traslados entre sedes: no se implementaron.

Ya resuelto: quién ajusta, cierra o activa, y si el Supervisor entra a Correlativos, se decide en la gestión de perfiles. En el repositorio el Supervisor recibe los avisos, pero no tiene marcada la casilla Correlativos.

## Riesgos y hallazgos

- **Fallo propio, corregido.** La regresión final mostró que el cobro fallaba si el código nuevo corría sin la migración. Se corrigió, se añadió una prueba y se repitieron las suites del backend. De paso, el cobro en sedes sin activar ya no espera un bloqueo de la facturación.
- **Fallo anterior, corregido.** Al entrar a Configuración por un enlace con pestaña, como el de la campanita, no se podía cambiar a otra pestaña.
- **Orden obligatorio: SQL primero, código después.** Entre ambos pasos no se pueden registrar rangos nuevos desde la pantalla antigua. Emitir sí funciona.
- **Regularizar un rango mixto no tiene vuelta atrás segura.** Conviene hacerlo en una sede, observarla y luego seguir.
- En una sede sin activar, un rango mixto ya no se puede cerrar desde la pantalla.
- Un borrador cobrado y vencido conserva su cupo, pero la regla actual de 24 horas sigue impidiendo emitirlo. Hay que regularizarlo.
- Un comprobante rechazado también conserva el cupo hasta que se regularice.
- En sedes sin activar sigue existiendo el bloqueo actual de la sede mientras la facturación consulta a NubeFact.
- El repositorio tiene un perfil mal escrito, "AMINISTRADOR". No se tocó.
- Hay pruebas antiguas que ya fallaban antes de este trabajo (ver PRUEBAS.md). No se modificaron.
- La conexión real a RDS con TLS no se puede probar desde aquí.

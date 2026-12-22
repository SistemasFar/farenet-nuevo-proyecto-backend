# FAREGAS: simplificación de propietarios, correlativos e inventario. Informe final (2026-12-18)

Trabajo exclusivamente local en `farenetBackend` y `farenetFrontend`, rama `test_final`. No se tocó AWS, EC2, IIS, FARENET,
FARECOM, GitHub ni la base `inspeccion` de AWS. No se hicieron commits ni push. La migración 016 no se modificó y no hizo
falta una migración nueva (018). Las pruebas de base de datos corrieron en un PostgreSQL 17 desechable en `127.0.0.1:55450`
(comprobado en cada conexión); el `.env` del backend apunta a 192.168.14.19 y no se usó.

## A. Estado encontrado

- Codex dejó sin commit: propietario principal sin documento en el asistente y en la validación del backend, pantalla de
  Correlativos con dos pestañas, semáforo, recepción con usuario automático y hojas calculadas, simulación SQL de reinicio y
  mensajes de facturación.
- Faltaba o estaba incompleto: la activación por tipo seguía siendo manual (botón), las hojas sin configurar bloqueaban la
  emisión, el semáforo y la campanita no usaban el mismo umbral, Kardex no se abría desde la fila de Disponibilidad, la
  edición de recepciones no permitía corregir números ni stickers, no había un reinicio ejecutable y el 409 no estaba
  explicado. Las pruebas existentes seguían esperando el comportamiento anterior.

## B. Trabajo realizado

Backend (`modules/faregas`):
- `services/faregas-correlativos-kardex.service.js`: activación automática por tipo al registrar la primera recepción, al
  emitir, en DEMO y en la conciliación periódica (nunca reactiva una sede que se desactivó a propósito); una hoja por
  certificado por defecto; umbral 20 para el semáforo y la campanita, con hojas = mínimo entre hojas y correlativos; sin aviso
  duplicado de correlativos cuando ya se avisan hojas; edición de recepción: responsable fijo (el usuario que registró),
  corrección de número final y stickers solo sin uso y con permiso de cierre, con asientos de compensación.
- `services/faregas-correlativos-consultas.service.js`, `services/faregas-correlativos-alertas.service.js`.
- `controllers/faregas-certificados-correlativos.controller.js` (auditoría de la recepción y de la activación automática),
  `controllers/faregas-facturacion.controller.js` (conserva el código real del error).
- `services/faregas-certificados.service.js`: tipo y número de documento vacíos se guardan como NULL.
- Nuevo `services/faregas-correlativos-reinicio.service.js` y `database/Reiniciar-Inventario-Correlativos.js`.
- Nuevo `database/Diagnostico-409-Correlativos-DEMO.sql` (solo lectura). Actualizado
  `database/PROCEDIMIENTO_REINICIO_CONTROLADO_CORRELATIVOS.md`.
- Pruebas: actualizadas kardex, permisos, flujo HTTP DEMO e integrales (cada cambio comentado "Simplificación 2026-12-18");
  nuevas `faregas-correlativos-reinicio-pg17.test.js` y `faregas-propietario-sin-documento.test.js`.

Frontend (`src/modules/faregas`):
- `TabCorrelativos.tsx`: solo Disponibilidad y Recepciones; Kardex dentro de Disponibilidad; sin Historial ni botón de
  activación; "Material por conciliar" solo aparece si hay pendientes.
- `correlativos/PanelDisponibilidad.tsx` (botón "Ver movimientos" por fila, semáforo), `PanelKardex.tsx`, `utilidades.ts`,
  `ModalesRecepcion.tsx` (corrección de números y stickers, aviso de activación), `PanelRecepciones.tsx`,
  `services/faregas-correlativos-sede.api.ts`.
- Pruebas: `TabCorrelativos.test.tsx` (sin Historial, nuevas de movimientos, semáforo, corrección y activación) y
  `TitularesList.test.tsx` (principal sin documento; la búsqueda con lupa se prueba en el segundo dueño).

Migraciones: ninguna nueva.

## C. Matriz final

| # | Punto | Estado | Evidencia |
| --- | --- | --- | --- |
| 1 | Propietario principal solo nombre; DNI histórico; facturar al principal | COMPLETADO Y VERIFICADO (local) | TitularesList 10/10, wizard, `faregas-propietario-sin-documento` 3/3 |
| 2 | Dos pestañas, Kardex en Disponibilidad, sin Kardex/Material/Historial, activación automática | COMPLETADO Y VERIFICADO (local) | TabCorrelativos 47/47; kardex PG17 31/31 |
| 3 | Solo DG-22, DG-39, DG-41; Taller GLP | COMPLETADO Y VERIFICADO | Respaldo AWS 2026-11-27: Taller GLP usa DG-41, DG-42 no existe |
| 4 | Disponibilidad compacta, filtros, semáforo 20/1–19/0, avisos sin duplicar | COMPLETADO Y VERIFICADO (local) | kardex PG17 (alertas), TabCorrelativos |
| 5 | Recepciones sin Responsable/Documento, solo Editar/Eliminar | COMPLETADO Y VERIFICADO (local) | kardex PG17, integrales 14/14 |
| 6 | Formulario con hojas calculadas y validaciones | COMPLETADO Y VERIFICADO (local) | kardex PG17, TabCorrelativos |
| 7 | Reinicio controlado con simulación | IMPLEMENTADO Y PROBADO EN LABORATORIO; no ejecutado en ninguna base real | reinicio PG17 6/6 |
| 8 | DEMO y 409 | CORREGIDO EN LOCAL; causa en AWS PENDIENTE de diagnóstico de solo lectura | flujo HTTP DEMO 10/10 |
| 9 | Pruebas | COMPLETADO | sección D |
| 10 | Restricciones de infraestructura | CUMPLIDO | sin AWS, GitHub, commits ni migraciones productivas |

## D. Pruebas

| Suite | Total | Pasan | Fallan | Omitidas |
| --- | --- | --- | --- | --- |
| Backend completo (`run-faregas-tests --scope=all`) | 457 | 432 | 4 (previos) | 21 (requieren PG) |
| PG17 kardex / permisos / flujo DEMO / integrales / anulación DEMO / laboratorio / reinicio | 31 / 11 / 10 / 14 / 6 / 7 / 6 | todas | 0 | 0 |
| Frontend vitest | 847 | 842 | 5 (previos) | 0 |
| `tsc -b` | | sin errores | | |
| `vite build` (producción, salida en carpeta temporal) | | correcto | | |
| eslint de los archivos de Correlativos | | sin errores | | |

Fallos previos (fallan igual en la copia anterior a este trabajo): backend `faregas-cambio-contrasena` (sin BD),
`contingencia-integracion-lab` y dos de `usuarios-password-individual` (sin `FAREGAS_CREDENTIAL_VAULT_KEY`); frontend
`publicar-contrasenas-faregas.test.cjs`, `faregas-reestructuracion-4hojas` (5), cortesía (6 y 7), SPOT (caso 2) y
`api.faregas-session`. Los archivos del asistente (`NuevoCertificadoView`, `faregas-wizard.validation`) arrastran avisos
de eslint anteriores (`any`, hooks) que no se tocaron.

## E. Reinicio controlado

- Procedimiento: `database/PROCEDIMIENTO_REINICIO_CONTROLADO_CORRELATIVOS.md`.
- Simulación: solo lectura y ROLLBACK; muestra destino, rangos y su acción, reservas, cobros sin emitir, saldos, hojas y
  stickers, material pendiente, dependencias, bloqueos y la frase de confirmación.
- Ejecución: exige `--ejecutar` y la frase `REINICIAR <base>@<servidor>:<puerto> <AAAAMMDD>`; `--ensayo` ejecuta y revierte.
  Compensa, cierra y archiva; no borra filas; se bloquea con reservas o cobros sin emitir.
- Registros protegidos (contados antes y después, revierte si cambian): certificados, números, duplicados, reemplazos,
  órdenes de pago, pagos, facturación, anulaciones, notas de crédito y series Nubefact (con huella).
- No se ejecutó en la base local de trabajo ni en AWS.

## F. Git

| Repo | Rama | Último commit | Sin commit | Commits locales sin subir |
| --- | --- | --- | --- | --- |
| farenetBackend | test_final | 106f40a | 63 modificados, 57 nuevos (incluye trabajo previo) | 1 (anterior) |
| farenetFrontend | test_final | f36e583 | 97 modificados, 16 nuevos (incluye trabajo previo) | 2 (anteriores) |

Sin stash, sin ramas nuevas ni eliminadas.

## G. Bloqueos y pendientes

1. Confirmar la causa exacta del 409 en AWS con `Diagnostico-409-Correlativos-DEMO.sql` (solo lectura). Requiere
   autorización.
2. Revisar los cambios, hacer los commits y preparar el paquete incremental para AWS (no un build completo).
3. Decidir cuándo y dónde ejecutar el reinicio, con autorización escrita para ese destino.
4. Los fallos previos listados en D no son parte de este encargo.

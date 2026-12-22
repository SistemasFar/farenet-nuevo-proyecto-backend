# Pruebas de estos paquetes (PostgreSQL 17.12 de laboratorio; AWS usa 17.9)

Backend: se reconstruyó el estado publicado a partir de los parches instalados y encima se aplicaron los 17 archivos.

| Prueba | Resultado |
|---|---|
| Kardex: FIFO, reservas, recepciones, hojas, stickers, semáforo, avisos, concurrencia | 27 de 27 |
| Permisos por perfil y sede, Series y Correlativos independientes | 11 de 11 |
| Cobro y emisión por HTTP, con DEMO compartido y DG-22, DG-39 y DG-41 | 9 de 9. NubeFact simulado: todos los envíos en DEMO, sin SUNAT ni cliente |
| Política DEMO y aislamiento de NubeFact (pruebas existentes) | 53 de 53 |
| Migración sobre los 74 rangos del diagnóstico | Misma huella de rangos, 442 números y 16 certificados antes y después |
| Operación sobre esos rangos | SURCO sin activar continúa en 520; activada, DG-41 y DG-22 usan su rango nuevo y DG-39 sigue en el mixto |
| Siete correcciones y anulación de ventas, con el incremental ya instalado en AWS | 7 de 7 y 6 de 6. Las siete correcciones se probaron con el paquete anterior, que solo difiere en la validación de recepciones |
| Migración ejecutada dos veces, verificación y reversión | 11 de 11 OK, rangos sin cambios, reversión con los mismos datos |
| Cuenta de aplicación: escribe el kardex, no puede modificar movimientos ni saldos | Correcto, sea o no dueña de la tabla |

Frontend: cinco archivos publicados modificados y dos nuevos. Se probó en Edge contra ese backend: disponibilidad, recepciones, kardex, Excel, historial, campanita, aviso al cobrar, cobro externo pendiente, perfiles y celular. Sin errores de página.

Instalador en una copia de `C:\FAREGAS` con PowerShell 5.1: instala, verifica, revierte al estado idéntico y reinstala. Se detiene sin cambios si falta el SQL, el puerto está activo, falta la autorización, un archivo del servidor o del paquete no coincide, o hay una sede activada al revertir. Ante una falla a mitad de camino restauró todo solo.

No se probó en AWS ni se envió ningún comprobante a NubeFact. Los rangos son los del diagnóstico; los números exactos de los 16 certificados se reconstruyeron, porque el diagnóstico solo trae cantidades y extremos. La prueba del frontend en Edge se hizo con el paquete anterior; sus pantallas no cambiaron.

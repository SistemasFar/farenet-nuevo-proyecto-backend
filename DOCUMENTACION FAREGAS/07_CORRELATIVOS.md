# Correlativos, hojas y stickers

Cada certificado consume tres recursos, y los tres se controlan por separado dentro de su código DG:

| Recurso | Qué es |
|---|---|
| Correlativo | El número del certificado |
| Hoja | El papel. Una por certificado, salvo otra configuración |
| Sticker | La etiqueta, si el tipo la usa |

La pantalla está en **Configuración > Correlativos** y tiene tres submódulos:

| Submódulo | Contenido |
|---|---|
| Kardex por sede | Disponibilidad con semáforo, movimientos, exportación y ajustes |
| Almacén / Recepción por sede | Ingreso de rangos, hojas y stickers, y gestión de rangos |
| Almacén central | Saldos, recepción general, distribución y su Kardex. Solo con su permiso |

## Almacén central y sede

El almacén central recibe rangos, hojas y stickers y los reparte (`fg_almacen_central_movimiento` y `fg_almacen_central_saldo`). Lo que está ahí **no sirve para emitir** hasta distribuirlo. Se puede distribuir una parte del rango.

Al distribuir, en una sola operación, sale del central y se crea la recepción en la sede (`fg_correlativo_certificado_sede`). La base impide registrar en una sede números que siguen en el central.

## Modos de una sede

| Modo | Cómo emite |
|---|---|
| Histórico | Usa un rango mixto, compartido por todos los tipos |
| Por tipo | Cada código DG tiene su rango, sus hojas y sus stickers |

La sede pasa a "por tipo" sola, al registrar la primera recepción de un DG. Los tipos que aún no tienen rango propio siguen usando el mixto mientras le queden números.

## Reserva y consumo

1. Al cobrar se **reserva** un cupo (`fg_correlativo_reserva`), sin número.
2. Al emitir se **asigna** el siguiente número y se descuentan la hoja y los stickers.
3. Si la operación se cancela, la reserva se libera.

Disponible = saldo menos reservas. Por eso puede faltar cupo aunque el rango muestre números libres.

## Kardex

`fg_correlativo_movimiento` guarda cada entrada y salida con el saldo anterior y el posterior. **Nadie puede editar ni borrar esas filas**, tampoco desde la base. Un error se corrige con un movimiento de compensación.

## Alertas

| Color | Disponibles |
|---|---|
| Verde | 40 o más |
| Amarillo | De 20 a 39 |
| Rojo | De 0 a 19 |

El aviso llega a la campana de quienes tengan `FAREGAS_NOTIFICACION_CORRELATIVOS_RECIBIR` y la sede. Se envía una vez por cada cruce de nivel, y se rearma después de una reposición.

## Operaciones delicadas

| Permiso | Permite |
|---|---|
| `FAREGAS_CORRELATIVOS_CENTRAL_VER`, `_RECIBIR`, `_DISTRIBUIR` | Almacén central |
| `FAREGAS_CORRELATIVOS_AJUSTAR` | Pérdidas, deterioros y ajustes |
| `FAREGAS_CORRELATIVOS_COMPENSAR` | Compensar un movimiento |
| `FAREGAS_CORRELATIVOS_CERRAR` | Cerrar, anular o archivar rangos |
| `FAREGAS_CORRELATIVOS_ACTIVAR` | Cambiar el modo de una sede |
| `FAREGAS_CORRELATIVOS_CONFIGURAR` | Hojas y stickers por tipo |

Una recepción sin uso se puede corregir o anular. Una usada solo se cierra.

Para dejar todo el inventario en cero antes de una carga real existe un procedimiento con simulación previa: `modules/faregas/database/PROCEDIMIENTO_REINICIO_CONTROLADO_CORRELATIVOS.md`. No borra filas y se niega a correr si hay cobros sin emitir.

## Dónde está el código

`faregas-correlativos-kardex` (reglas), `-consultas`, `-alertas`, `-sede`, `-rangos`, `-reinicio` y `faregas-almacen-central`. En el frontend, `views/Configuracion/components/`.

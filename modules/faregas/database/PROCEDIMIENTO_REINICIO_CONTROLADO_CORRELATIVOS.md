# Reinicio controlado del inventario de correlativos DG, hojas y stickers

Objetivo: dejar en cero el inventario operativo de correlativos (DG-22, DG-39, DG-41, mixto histórico), hojas y stickers de
una base FAREGAS, para registrar después el inventario físico real, sin perder trazabilidad.

**No se ejecuta en AWS ni en ninguna base productiva sin autorización expresa y por escrito de Kelly para ese destino y ese día.**
La simulación es de solo lectura y puede correrse antes para revisar el resultado.

## Qué hace y qué no hace

| Elemento | Tratamiento |
| --- | --- |
| Recepción por tipo sin ningún número usado | Se anula con un asiento de compensación y se archiva. Si vino del almacén central, sus números vuelven a él y se pueden distribuir de nuevo. |
| Recepción por tipo con números usados | Se cierra el saldo restante con un asiento de cierre y se archiva. Sus números no vuelven a usarse. |
| Rango mixto histórico con números | Se asienta el saldo pendiente (si la sede no estaba por tipo), se cierra y se archiva. |
| Rangos ya anulados, agotados o cerrados | Se archivan. Los ya archivados no se tocan. |
| Hojas y stickers sobrantes | Salen con un ajuste trazable (usuario `REINICIO_CONTROLADO`). |
| Avisos de stock | El reinicio no dispara avisos de "agotado"; la próxima recepción abre un ciclo nuevo. |
| Certificados, versiones, números, duplicados, reemplazos, órdenes de pago, pagos, devoluciones, facturación, anulaciones, notas de crédito y series Nubefact | **Nunca se modifican.** Se cuentan antes y después (las series con una huella completa). Si algo cambia, se revierte todo. |
| Filas | **No se borra ninguna.** La base además lo impide (`RANGO_NO_ELIMINABLE`, movimientos inmutables). |

El reinicio se **bloquea** (no hace nada) si hay reservas activas o pendientes, o certificados cobrados sin emitir:
dejar el saldo en cero los dejaría sin número. Primero hay que emitirlos o regularizar su pago.

## Herramientas

- `Reiniciar-Inventario-Correlativos.js` (recomendado): simulación, ensayo y ejecución. Usa
  `services/faregas-correlativos-reinicio.service.js`. Exige `--host --puerto --base --usuario` explícitos (contraseña en
  `PGPASSWORD`); no usa la conexión del `.env`.
- `Simular-Reinicio-Controlado-Correlativos.sql`: consulta de solo lectura (`BEGIN READ ONLY` … `ROLLBACK`) para revisar
  rangos, reservas, obligaciones, saldos y dependencias con `psql`.

## Pasos

1. **Identificar el destino.** Confirmar base, servidor y puerto. No confundir la base local `inspeccion` con la de AWS.
2. **Simular** (solo lectura, termina en ROLLBACK):
   ```
   PGPASSWORD=... node Reiniciar-Inventario-Correlativos.js --host <h> --puerto <p> --base <b> --usuario <u>
   ```
   Revisar en la salida: `destino`, `rangos` (clase y acción de cada uno: SIN_USO, USADO, TERMINADO, ANULADO, YA_ARCHIVADO),
   `reservas`, `cobrosSinEmitir`, `saldos`, `hojasYStickers`, `materialPorConciliar`, `dependencias`, `bloqueos`,
   `protegidos` (conteos) y `fraseConfirmacion`. Código de salida 2 = bloqueado.
3. **Resolver bloqueos** sin liberar reservas a la fuerza: emitir lo cobrado o regularizar el pago. Volver a simular.
4. **Respaldo** completo de la base antes de ejecutar.
5. **Ensayo** (ejecuta todo, valida y revierte):
   ```
   ... --ejecutar --ensayo --confirmar "REINICIAR <base>@<servidor>:<puerto> <AAAAMMDD>"
   ```
   La frase sale de la simulación y solo vale para ese destino y ese día (hora de Lima).
6. **Ejecutar**, solo con autorización escrita, en una ventana sin cobros ni emisiones:
   ```
   ... --ejecutar --confirmar "REINICIAR <base>@<servidor>:<puerto> <AAAAMMDD>" --motivo "Inicio del inventario real"
   ```
   Corre en una transacción SERIALIZABLE con `lock_timeout` de 5 s. Al final valida: saldos en cero, ningún rango abierto y
   registros protegidos idénticos. Si algo falla, ROLLBACK completo (`VALIDACION_POSTERIOR_FALLIDA`).
7. **Verificar** con una nueva simulación: todos los rangos deben salir como `YA_ARCHIVADO` y los saldos en cero.
8. **Registrar el inventario real** en Configuración > Correlativos > Almacén central y distribuirlo a cada sede. Los números
   anulados sin uso ya figuran ahí. Las hojas y los stickers contados se registran de nuevo. Un número ya usado no se vuelve a recibir.

## Evidencia de laboratorio

Probado en PostgreSQL 17 local y desechable (`tests/faregas-correlativos-reinicio-pg17.test.js`): simulación sin cambios,
bloqueo por cobro sin emitir, frase inválida, ensayo revertido, ejecución con saldos en cero, rangos archivados, nada borrado,
registros protegidos intactos, kardex cuadrado y nueva recepción posterior sin repetir números.

## Consideración para sedes con rango mixto

Después del reinicio, una sede que solo tenía rango mixto queda sin números hasta que se registre su primera recepción por
tipo, que la activa automáticamente.

## En el servidor AWS (después de instalar el paquete Correlativos final)

Simulación sin credenciales nuevas, con la cuenta de la aplicación en solo lectura:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Administrar-CorrelativosFinal.ps1 -Accion SimularReinicio
```

Ensayo y ejecución: solo con autorización escrita, con la cuenta dueña de las tablas FAREGAS (la escribe el DBA, no se guarda)
y verificando el certificado de RDS:

```powershell
$env:PGPASSWORD = (Get-Credential -UserName 'fareserver' -Message 'Cuenta duena FAREGAS').GetNetworkCredential().Password
& (Get-ChildItem C:\FAREGAS\runtime\node\*\node.exe).FullName C:\FAREGAS\BACKEND\modules\faregas\database\Reiniciar-Inventario-Correlativos.js `
  --host <servidor RDS> --puerto 5432 --base inspeccion --usuario fareserver --ssl --ca C:\FAREGAS\CONFIG\rds-global-bundle.pem
Remove-Item Env:PGPASSWORD
```

La primera llamada (sin `--ejecutar`) vuelve a simular e imprime la frase; después se agrega `--ejecutar --ensayo --confirmar "<frase>"`
y, con autorización, `--ejecutar --confirmar "<frase>" --motivo "..."`. Antes de ejecutar, respaldo completo de la base.

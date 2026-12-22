# Instalación y reversión

Nada de esto está autorizado todavía para producción. Es el procedimiento preparado.

## 0. Antes de instalar: diagnóstico

Solo lee. No ejecuta migraciones, no cambia permisos, no toca servicios ni procesos, y no consulta nada de FARENET ni FARECOM. FAREGAS puede seguir funcionando.

1. Copiar al servidor **solo estos dos archivos**, juntos, en `C:\FAREGAS\INSTALL\DIAGNOSTICO_KARDEX` (crear la carpeta):
   - `Diagnosticar-KardexAws.ps1`
   - `Diagnostico-Kardex-SoloLectura.sql`
2. Abrir PowerShell **como administrador** y ejecutar, en una sola línea:

   ```powershell
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File "C:\FAREGAS\INSTALL\DIAGNOSTICO_KARDEX\Diagnosticar-KardexAws.ps1" | Set-Content -LiteralPath "C:\FAREGAS\INSTALL\DIAGNOSTICO_KARDEX\resultado-diagnostico-kardex.json" -Encoding UTF8
   ```

3. Devolver el archivo `resultado-diagnostico-kardex.json`. Es lo único que se escribe en el servidor. Si en vez de eso aparece un texto rojo, devolver ese texto completo.

**Duración:** en el laboratorio tardó menos de 3 segundos. En AWS no se ha medido; debería bastar con un minuto. Cada consulta se corta sola a los 15 segundos. Si pasa de 5 minutos, cancelar con Ctrl+C: no deja nada a medias.

| Mensaje | Qué significa |
|---|---|
| `CA_NO_IDENTIFICADA` | No encontró el certificado de RDS. Agregar `-CaPostgres "ruta"` después del nombre del .ps1 |
| `ARCHIVO_SQL_MODIFICADO` | El .sql no es el original. Volver a copiar los dos archivos |
| `PROCESO_3001_NO_IDENTIFICADO` | FAREGAS no está escuchando en el puerto 3001 |
| `IDENTIDAD_DE_BASE_NO_CONFIRMADA`, `BACKEND_USA_OTRO_SERVIDOR` | La base no es la esperada; se detuvo sin consultar datos |

Qué trae sobre permisos:

- `accesos_resumen`: perfiles con Series sin Correlativos, con ambos, solo con Correlativos, solo con el permiso antiguo, y los que perderían Correlativos (`perderian_correlativos`).
- `accesos_por_perfil`: cada perfil con sus sedes y sus usuarios activos. De los usuarios solo muestra la cuenta y sus sedes, sin nombres, documentos ni correos.
- `reglas_publicadas`: qué permisos exige hoy el código instalado en AWS. "Entra hoy" está calculado con la regla del repositorio; si la publicada fuera otra, se ve aquí.

Después se revisa qué perfiles necesitan la casilla Correlativos y se confirman los pendientes de RESUMEN.md. Con el mismo resultado se prepara el **parche incremental sobre los archivos publicados**. No se debe copiar el repositorio completo ni un build completo: se perderían diferencias que solo existen en AWS.

## 1. Base de datos

1. Con la cuenta administradora, en la base que el diagnóstico confirme como la de FAREGAS, ejecutar `sql/016_fg_kardex_correlativos.sql`. Es una sola transacción: si algo no cuadra, no cambia nada. Si otra operación tiene la tabla ocupada, se detiene a los 5 segundos y se puede repetir.
2. Ejecutar `sql/016_fg_kardex_correlativos_verificacion.sql`. Las 11 filas deben decir `OK` y todas las sedes deben aparecer como `HISTORICO`. La última tabla muestra, por perfil, quién entra a Correlativos, quién recibe avisos y qué operaciones sensibles tiene.

Requiere la extensión `btree_gist`. Si falta, el SQL se detiene con `FG016_FALTA_BTREE_GIST`.

## 2. Código

1. Aplicar el parche incremental del backend y reiniciar únicamente el proceso de FAREGAS.
2. Aplicar el parche del frontend.
3. Comprobar con una sede sin activar: abrir Configuración > Correlativos, cobrar y emitir un certificado. Debe funcionar igual que antes.

## 3. Activación, sede por sede

Es un paso aparte de la instalación.

1. En Usuarios > Perfiles, dar las operaciones sensibles a los perfiles que se decida. Nacen sin asignar, también cerrar rangos.
2. Registrar las recepciones por tipo de la sede. Antes de activar no alteran la emisión.
3. En Disponibilidad, activar la sede. El sistema registra el saldo inicial y reserva cupo para lo ya cobrado.
4. Observar cobros y emisiones. Cada tipo usa sus propios rangos si los tiene; los demás siguen con el mixto.
5. Solo cuando esté confirmado con el documento físico, regularizar el mixto: asignar sus números no usados a los tipos que correspondan.

## 4. Reversión

| Situación | Qué hacer |
|---|---|
| Instalado y sin ningún uso | Restaurar el código anterior y después ejecutar `sql/016_fg_kardex_correlativos_reversion.sql`. |
| Hay recepciones por tipo, pero ninguna sede activada | Restaurar solo el código anterior. **El SQL se queda.** |
| Sede activada, mixto sin regularizar | 1) Desactivar cada sede desde la pantalla. 2) Restaurar el código anterior. **El SQL se queda.** |
| Mixto regularizado, cerrado o agotado | **No volver al código anterior:** la sede podría quedar sin números para emitir. Corregir hacia adelante. |

- El SQL de reversión se niega con `FG016_REVERSION_NO_SEGURA` si encuentra cualquier uso, y no cambia nada.
- Desactivar se rechaza si los números mixtos restantes no alcanzan para lo comprometido, o si en el mixto hay números inutilizados (el código anterior podría entregarlos). En ese caso tampoco es seguro volver al código anterior.
- Nunca restaurar el código anterior con una sede activada: emitiría del mixto sin pasar por el kardex.
- Ninguna ruta borra ni renumera certificados.

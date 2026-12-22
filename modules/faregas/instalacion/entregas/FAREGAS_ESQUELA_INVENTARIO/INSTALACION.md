# FAREGAS: certificación por esquela e inventario de chips por sede

Paquete incremental sobre **Inventario de chips** (`fg-inventario-chips-v1`, migración 018 aplicada).
Espacio publicado nuevo: `fg-esquela-inventario-v1`. No reinstala nada anterior.

## Qué cambia

- **Backend:** 13 archivos modificados y 2 nuevos (`faregas-certificado-esquela.service.js` y su controlador).
  Cada archivo modificado es exactamente el instalado más los cambios de este encargo. Se verificó contra
  los paquetes instalados (Inventario de chips, Correlativos Final, Excel Responsive, Correcciones Integrales R2,
  Kardex, Anulación de ventas y Correcciones funcionales).
- **Frontend:** `index.html` y la carpeta `assets\fg-esquela-inventario-v1` (57 archivos).
- **Base de datos:** migración `019_fg_certificacion_esquela.sql`. Crea solo objetos `fg_`, amplía dos CHECK de
  `fg_solicitud_operacion` y registra 4 permisos **sin asignar**. No toca certificados, comprobantes, pagos ni chips.

El instalador **no ejecuta SQL**, no usa AWS CLI ni IAM y solo detiene el Node de FAREGAS (puerto 3001).
No toca IIS, FARENET, FARECOM ni la instancia.

## Orden

1. Copiar el ZIP y su `.sha256` a `C:\FAREGAS\INSTALL`. Comparar el SHA-256 con el entregado:

   ```powershell
   (Get-FileHash C:\FAREGAS\INSTALL\FAREGAS_ESQUELA_INVENTARIO.zip -Algorithm SHA256).Hash
   ```

2. Extraer en `C:\FAREGAS\INSTALL\ESQUELA_INVENTARIO` y entrar en esa carpeta.

3. Prevalidar (solo lectura, no detiene nada):

   ```powershell
   .\Administrar-EsquelaInventario.ps1 -Accion Prevalidar
   ```

   Debe terminar en `PREVALIDACION_APROBADA`. Si dice `NO_COINCIDE` o `BASE_DISTINTA`, el servidor no tiene la
   versión esperada: no continuar y enviar la salida.

4. **DBA, con la cuenta dueña de las tablas `fg_` (fareserver), no con la cuenta de la aplicación.**
   Ningún paso necesita privilegios nuevos ni cambia roles. Ejecutar en este orden y guardar cada salida:

   ```powershell
   $c = "host=<servidor RDS> port=5432 dbname=inspeccion user=fareserver sslmode=verify-full sslrootcert=C:\FAREGAS\CONFIG\rds-global-bundle.pem"
   psql $c -X -v ON_ERROR_STOP=1 -f SQL\019_fg_certificacion_esquela_previa.sql
   ```

   Todas las filas deben decir `OK`. Si alguna restricción dice `BLOQUEA`, la salida muestra su definición real:
   enviarla y no seguir. Guardar la última fila (la "foto").

   ```powershell
   psql $c -X -v ON_ERROR_STOP=1 -f SQL\019_fg_certificacion_esquela.sql
   psql $c -X -v ON_ERROR_STOP=1 -f SQL\019_fg_certificacion_esquela_verificacion.sql
   ```

   La verificación debe decir `OK` en todas las filas y su "foto" debe ser idéntica a la de la previa.
   La 019 es idempotente: repetirla no duplica nada. Si se detiene con `FG019_...`, no cambió nada.

5. Instalar (detiene y arranca solo el Node de FAREGAS; exige que la 019 esté verificada):

   ```powershell
   $id = Get-Date -Format yyyyMMdd-HHmmss
   .\Administrar-EsquelaInventario.ps1 -Accion Instalar -Id $id -Autorizacion AUTORIZO_FAREGAS_ESQUELA_INVENTARIO
   ```

   Si algo falla, restaura sola la versión anterior y lo informa. Guardar el `$id`.

6. Verificar:

   ```powershell
   .\Administrar-EsquelaInventario.ps1 -Accion Verificar
   ```

7. Asignar permisos en **Usuarios > Perfiles**, solo a quien corresponda (nadie los recibe automáticamente):
   `FAREGAS_ESQUELA_REGISTRAR`, `FAREGAS_ESQUELA_EMITIR`, `FAREGAS_ESQUELA_DOCUMENTOS`, `FAREGAS_ESQUELA_HISTORIAL`.

## Revertir

```powershell
.\Administrar-EsquelaInventario.ps1 -Accion Revertir -Id $id -Autorizacion AUTORIZO_FAREGAS_ESQUELA_INVENTARIO
```

Devuelve backend e índice a lo anterior, byte a byte. El código anterior funciona con la 019 instalada, así que la
019 **no** se revierte en este paso. `SQL\019_fg_certificacion_esquela_reversion.sql` solo sirve si la 019 no se usó:
se niega si hay esquelas, documentos, registros en Solicitudes o permisos asignados, porque son evidencia.
Si se ejecuta, primero va el código anterior y después ese SQL.

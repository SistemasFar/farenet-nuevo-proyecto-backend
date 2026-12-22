# FAREGAS: esquela e inventario de chips por sede

Se instala encima de Inventario de chips (migración 018 ya aplicada). Solo detiene y arranca el Node de FAREGAS.
No toca IIS, FARENET, FARECOM ni la instancia, y no usa AWS CLI ni IAM.

## Instalar

1. Copiar el ZIP a `C:\FAREGAS\INSTALL`, comprobar su SHA-256 y extraerlo en `C:\FAREGAS\INSTALL\ESQUELA_INVENTARIO`:

   ```powershell
   (Get-FileHash C:\FAREGAS\INSTALL\FAREGAS_ESQUELA_INVENTARIO_DEFINITIVO.zip -Algorithm SHA256).Hash
   Expand-Archive C:\FAREGAS\INSTALL\FAREGAS_ESQUELA_INVENTARIO_DEFINITIVO.zip C:\FAREGAS\INSTALL\ESQUELA_INVENTARIO
   cd C:\FAREGAS\INSTALL\ESQUELA_INVENTARIO
   ```

2. Aplicar `SQL\019_fg_certificacion_esquela.sql` con el propietario autorizado en PostgreSQL (la misma cuenta y
   herramienta con que se aplicó la 018), sobre la base `inspeccion`. Si algo no coincide, se detiene con un
   mensaje `FG019_...` sin cambiar nada. Repetirla no duplica nada.

3. Instalar (comprueba la 019 y los archivos, respalda, instala y verifica solo):

   ```powershell
   .\Administrar-EsquelaInventario.ps1 -Accion Instalar -Autorizacion AUTORIZO_FAREGAS_ESQUELA_INVENTARIO
   ```

   Debe mostrar `INSTALACION_APROBADA` y `FAREGAS_ESQUELA_INVENTARIO_VERIFICADO`. Si algo falla durante la
   instalación, vuelve solo a la versión anterior.

4. En **Usuarios > Perfiles**, asignar a quien corresponda: `FAREGAS_ESQUELA_REGISTRAR` (crear la esquela),
   `FAREGAS_ESQUELA_EMITIR` (emitir), `FAREGAS_ESQUELA_DOCUMENTOS` (descargar el documento) y
   `FAREGAS_ESQUELA_HISTORIAL` (ver la cadena de intentos). Nadie los recibe automáticamente.

## Revertir

```powershell
.\Administrar-EsquelaInventario.ps1 -Accion Revertir -Autorizacion AUTORIZO_FAREGAS_ESQUELA_INVENTARIO
```

Vuelve al código anterior usando el último respaldo (o el indicado con `-Id`). La 019 y las esquelas registradas
se conservan: el código anterior funciona con ellas.

## Opcional

- `-Accion Prevalidar`: revisa sin cambiar nada si el servidor tiene la versión esperada.
- `SQL\019_fg_certificacion_esquela_previa.sql` y `..._verificacion.sql`: comprobaciones de solo lectura antes y
  después de la 019.
- `SQL\019_fg_certificacion_esquela_reversion.sql`: quita la 019 solo si nunca se usó (se niega si hay esquelas,
  documentos, solicitudes o permisos asignados). Ejecutar después de Revertir.

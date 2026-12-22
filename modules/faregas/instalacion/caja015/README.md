# FAREGAS Caja 015 · actualización incremental para Windows

Incluye el backend de caja, el build y el índice de Vite, la migración 015 y los controles de instalación. El frontend usa `/api` en el mismo origen y las rutas exclusivas de FARENET están deshabilitadas. El proceso de despliegue preserva `web.config`, los recursos públicos, los archivos de entorno, IIS y los assets versionados anteriores. La base de referencia son los artefactos locales de la instalación inicial, el parche bancario 013, el incremental NubeFact deshabilitado y la actualización Series y Permisos. El instalador exige sus huellas efectivas en destino.

## Verificación previa

Verifique el SHA-256 del ZIP con la huella del canal de entrega antes de extraer. El instalador comprueba después la huella incorporada del manifiesto y los archivos. Expanda el paquete en una carpeta vacía dentro de `C:/FAREGAS/INSTALL`, por ejemplo `CAJA015_PAQUETE`.

Para consultar PostgreSQL, configure el servicio libpq `faregas_dba` con el rol DBA autorizado, certificado raíz de RDS y autenticación segura. Puede usar `PGSERVICEFILE` y el archivo de contraseñas protegido que administre el DBA. Los ejecutables `psql.exe` y `pg_dump.exe` deben estar juntos. El instalador toma nombre, host y puerto de `C:/FAREGAS/CONFIG/prevalidacion.env` e impone TLS `verify-full`. Use la huella SHA-256 del lanzador exclusivo previamente aprobada en `FAREGAS_SHA256_ARRANQUE_APROBADO`. Verifique que el lanzador aprobado conserve el entorno actual de NubeFact.

```powershell
Set-Location 'C:/FAREGAS/INSTALL/CAJA015_PAQUETE'
.\Instalar-FaregasCaja015.ps1 -Accion Prevalidar -DbaServicio faregas_dba -Sha256Arranque $env:FAREGAS_SHA256_ARRANQUE_APROBADO
```

Si la base difiere, el mensaje de error identifica la primera ruta y su hash. Conserve esa versión para cotejo y reconstruya el manifiesto contra artefactos aprobados. El script carece de opción para sobreescribir una base distinta.

## Instalación autorizada

Con operadores y supervisores de FAREGAS coordinados, desde la misma carpeta:

```powershell
.\Instalar-FaregasCaja015.ps1 -Accion Instalar -AutorizarInstalacion -AutorizarMigracion -DbaServicio faregas_dba -Sha256Arranque $env:FAREGAS_SHA256_ARRANQUE_APROBADO
```

El instalador respalda y verifica los archivos de destino que va a reemplazar y guarda un dump **sólo de esquema `fg_*`** con su huella. Antes de detenerlo exige identificar al dueño de 3001 como el Node exclusivo de FAREGAS. La identificación requiere la ruta absoluta de `app.js` o un hijo directo del lanzador aprobado con el runtime exclusivo. Aplica 015 como DBA, verifica el corte y permisos, publica el backend y los assets, arranca Node con el lanzador existente y publica el nuevo índice cuando pasan las comprobaciones HTTP. Conserva los assets anteriores para que un cliente con caché pueda terminar de cargar su versión. El permiso `FAREGAS_CONFIRMAR_DEVOLUCION` se crea sin concederlo a usuarios. La asignación se coordina después con el administrador.

Valide en la ventana autorizada una sesión, la preparación de un pago sin aumento de los cobros, el Dashboard y la exportación. Coordine con Tesorería cualquier confirmación real de dinero. Mantenga a los operadores fuera del flujo mientras transcurra la ventana de cambio.

## Reversión

El instalador emite `IdRespaldo`. Con la reversión autorizada:

```powershell
.\Instalar-FaregasCaja015.ps1 -Accion Revertir -AutorizarInstalacion -IdRespaldo '<IdRespaldo>' -Sha256Arranque $env:FAREGAS_SHA256_ARRANQUE_APROBADO
```

Restaura el backend y el índice verificados. Conserva la migración aditiva, sus registros de auditoría y el respaldo. Si ya hubo actividad de caja con 015, mantenga la operación en pausa hasta conciliarla. No utilice un rollback de código como procedimiento para retirar evidencia de caja. Tras un fallo que deje el proceso relanzándose, verifique primero que el supervisor exclusivo haya terminado su intento.

## Pruebas

La prueba local con PostgreSQL 17.12 cubre las fases bancarias 013 y 015 simultáneamente, rol aplicativo, rutas HTTP y JSON del wizard, Dashboard y exportación, permisos por sede, devoluciones e idempotencia. Incluye restricciones contra DML en catálogos compartidos sintéticos. Las pruebas de frontend cubren el asistente, cuotas, SPOT, inventario, duplicados, Dashboard, Excel y permisos. La base efectiva de AWS se confirma durante la prevalidación autorizada.

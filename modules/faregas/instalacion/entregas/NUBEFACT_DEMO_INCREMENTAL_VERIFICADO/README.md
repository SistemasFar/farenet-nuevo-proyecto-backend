# FAREGAS AWS · Incremental de protecciones NubeFact DEMO

Este incremental consolida seis archivos identificados por SHA-256 en AWS. Conserva la facturación del parche bancario 013 y la reserva V2 del parche de Series y Permisos. El validador publicado conserva sus reglas anteriores y agrega únicamente la rama de prevalidación compartida. El nuevo código comprueba el borrador, la sede, el rango reservado, el emisor y la serie de boleta fijada. Comprueba otra vez la serie electrónica bajo bloqueo antes de consultar al proveedor.

**Estado de la entrega: instalable con emisión apagada.** El validador sigue rechazando la activación de DEMO compartido. Los pendientes son limitar todas las demás rutas fiscales y procesos automáticos, probar los efectos indirectos y privilegios efectivos en `inspeccion`, confirmar las series y el rango y realizar la primera emisión DEMO autorizada. El instalador no cambia el lanzador, el perfil ni la base de datos.

## Verificación en AWS

Copiar la carpeta completa conservando su estructura a `C:\FAREGAS\INSTALL\NUBEFACT_DEMO_INCREMENTAL_VERIFICADO`. Verificar las huellas del script y del manifiesto contra las publicadas con la entrega.

```powershell
Set-Location 'C:\FAREGAS\INSTALL\NUBEFACT_DEMO_INCREMENTAL_VERIFICADO'
$sha = '9A6A85D94A87ED6785C2B5E8CB8E6BFF6964F3F8F657CA73377D17FD559C08E5'
Get-FileHash -LiteralPath '.\Instalar-FaregasDemoIncremental.ps1' -Algorithm SHA256
.\Instalar-FaregasDemoIncremental.ps1 -Accion Verificar -Sha256Manifiesto $sha
```

`Verificar` comprueba los seis orígenes instalados y los seis contenidos a copiar. Si hay una diferencia, detenerse y conservar el archivo instalado.

## Instalación y arranque durante una ventana autorizada

1. Identificar el proceso Node.js que escucha en el puerto 3001 y comprobar que su ejecutable, línea de comando y lanzador corresponden a `C:\FAREGAS\BACKEND` y `C:\FAREGAS\INSTALL\iniciar-faregas.ps1`. Si su identidad es ambigua, detener el procedimiento. Usar el mecanismo aprobado para detener únicamente ese proceso.
2. Ejecutar el bloque siguiente en la misma consola. Se respalda cada original en `C:\FAREGAS\BACKUP\NUBEFACT_DEMO_INCREMENTAL_9A6A85D94A87`. El instalador exige que el lanzador mantenga NubeFact apagado y comprueba los hashes de los archivos instalados.

```powershell
.\Instalar-FaregasDemoIncremental.ps1 -Accion Instalar -Sha256Manifiesto $sha -AutorizarCambio
```

3. Volver a iniciar únicamente FAREGAS con el procedimiento de arranque vigente. Confirmar `GET /api/health`, `GET /api/faregas/ping` y que NubeFact continúa deshabilitado. Si se dispone de una sola ventana de reinicio para la activación, ejecutar ahora sólo `Verificar` y reservar la instalación para cuando se cierren los pendientes de emisión.

## Reversión

Detener el mismo proceso verificado. El instalador exige que los seis archivos actuales todavía coincidan con los instalados por este incremental y verifica los seis respaldos antes de restaurar.

```powershell
.\Instalar-FaregasDemoIncremental.ps1 -Accion Revertir -Sha256Manifiesto $sha -AutorizarCambio
.\Instalar-FaregasDemoIncremental.ps1 -Accion Verificar -Sha256Manifiesto $sha
```

Arrancar FAREGAS con su procedimiento vigente y comprobar las mismas rutas. La reversión opera sólo sobre archivos. Cualquier número ya consumido permanece utilizado.

## Pruebas de la carpeta entregada

93 aprobadas, cero fallidas y una omitida porque provisiona PostgreSQL de laboratorio. Se ejecutaron los seis archivos consolidados en el contexto de las dependencias locales. Se comprobó la copia y la reversión en una estructura Windows temporal inicializada con los seis originales exactos. El entorno AWS y una boleta real por la API DEMO permanecen sin probar.

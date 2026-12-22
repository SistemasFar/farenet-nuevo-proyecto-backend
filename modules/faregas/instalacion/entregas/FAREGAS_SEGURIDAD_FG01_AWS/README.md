# FAREGAS · FG-01 compatible con AWS

Parche para Windows PowerShell 5.1. Contiene nueve reemplazos de backend. Mantiene la ruta POST de confirmación de cobros de Caja 015. No requiere frontend ni SQL.

## Compatibilidad

El manifiesto exige las huellas AWS confirmadas para las rutas de certificados y clientes. Verificamos byte por byte sus bases en los ZIP históricos de Caja 015 y del backend. Las siete entradas que pasaron la prevalidación anterior conservan sus condiciones. Los archivos instalados deben volver a pasar juntos la comprobación automática.

Los JWT operativos deben tener una sesión activa, vigente y vinculada a usuario y sede. Si una sesión antigua no tiene esa asociación, el usuario deberá volver a iniciar sesión.

## Prevalidar con FAREGAS activo

1. Verifica el SHA-256 del ZIP con Get-FileHash y la huella entregada. Extrae el ZIP en C:\FAREGAS\INSTALL\FAREGAS_SEGURIDAD_FG01_AWS.
2. Desde esa carpeta, verifica SHA256SUMS.txt y ejecuta la prevalidación. El script comprueba también el manifiesto fijado y los nueve archivos del paquete y del backend.

~~~powershell
Set-Location 'C:\FAREGAS\INSTALL\FAREGAS_SEGURIDAD_FG01_AWS'
$lineas = @(Get-Content -LiteralPath '.\SHA256SUMS.txt')
if ($lineas.Count -ne 12) { throw 'Inventario SHA-256 incompleto' }
foreach ($l in $lineas) {
    if ($l -notmatch '^([A-F0-9]{64})  (Administrar-FG01\.ps1|MANIFIESTO_FG01\.json|README\.md|BACKEND/modules/faregas/(?:controllers|middlewares|routes)/faregas-[a-z-]+\.js)$') { throw 'Entrada de integridad inválida' }
    if ((Get-FileHash -LiteralPath $Matches[2] -Algorithm SHA256).Hash -cne $Matches[1]) { throw "Huella inesperada: $($Matches[2])" }
}
.\Administrar-FG01.ps1 -Accion Prevalidar
~~~

Continúa únicamente con **PREVALIDACION_APROBADA 9/9**. Una sola diferencia bloquea la actualización, aunque los otros ocho archivos coincidan.

## Instalar durante la ventana autorizada

Identifica el listener de TCP 3001 y comprueba que su ejecutable, entrada y proceso pertenecen a **Node FAREGAS**. Detén únicamente ese proceso con el procedimiento vigente. El instalador no detiene ni inicia procesos. Rechaza la instalación si el puerto sigue en escucha.

~~~powershell
$id = 'FG01-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
$id
.\Administrar-FG01.ps1 -Accion Instalar -Id $id -Autorizacion AUTORIZO_FG01
~~~

Conserva el ID. El instalador respalda y verifica los nueve archivos antes de reemplazarlos. Si ocurre un fallo después de empezar a escribir, intenta revertir desde el respaldo comprobado sin sobrescribir archivos desconocidos. El respaldo queda en C:\FAREGAS\INSTALL\FG01_RESPALDOS\<ID>.

Tras **INSTALACION_LOCAL_APROBADA 9/9**, inicia solo Node FAREGAS con su lanzador habitual y comprueba:

~~~powershell
.\Administrar-FG01.ps1 -Accion Verificar
Invoke-RestMethod -Uri 'http://127.0.0.1:3001/api/health' -TimeoutSec 10
~~~

En la interfaz, comprueba con una cuenta de prueba que cerrar una sesión impide reutilizarla, que una segunda sesión activa conserva acceso y que siguen disponibles cambio de sede, usuarios y clientes. La prueba local de Caja 015 comprobó la ruta y su autorización con un controlador simulado.

## Revertir

Detén solo el proceso FAREGAS verificado. Desde la carpeta del mismo paquete, usa el **ID de esa instalación**:

~~~powershell
.\Administrar-FG01.ps1 -Accion Revertir -Id $id -Autorizacion AUTORIZO_FG01
~~~

Tras **REVERSION_APROBADA 9/9**, inicia solo FAREGAS y verifica la salud. La reversión devuelve los bytes originales de los nueve archivos.

## Evidencia local

84 pruebas con PostgreSQL simulado o deshabilitado y NubeFact deshabilitado. Los nueve JavaScript pasaron node --check. Windows PowerShell 5.1 verificó prevalidación 9/9, bloqueo por proceso activo, falta de autorización y huella inesperada, respaldo, instalación, verificación, reversión y recuperación tras error parcial. No se ejecutó en AWS.

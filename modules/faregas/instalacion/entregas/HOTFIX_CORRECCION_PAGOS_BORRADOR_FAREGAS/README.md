# Instalación incremental FAREGAS: corrección de cobros en borrador

## Paquetes y prueba de las bases

- Backend. Siete archivos, reconciliados con las siete huellas exactas entregadas desde AWS. El reporte financiero parte de la copia AWS con su lógica de ventas histórica y solo excluye los movimientos corregidos. Se conservan FG-01, los hotfix de rectificación, Caja 015 y el parche bancario 013.
- Frontend. Se verificó por HTTPS el índice A2FDCFC8DEB43057F01606628D57523D1761C5406D08C0A64F68B50BF2380902. Carga index-Duklznp7.js dentro de assets/fg-1ff4d71ebc5243d0932b993bd268c071. Sus dependencias de pago incluyen NuevoCertificadoView-Ck5fL3aV.js, PagoStep-D232dhzd.js, faregas-pagos.api-D2j7xuVy.js y faregas-comprobante-visor.service-CSfE1Af8.js. Se adaptaron solo tres recursos efectivos y el índice. Los demás recursos se copian del namespace estático instalado para crear un namespace nuevo con los mismos nombres internos. Se respaldará únicamente el índice anterior y se preservan todos los recursos históricos. La mejora de interfaz de rectificación se mantiene fuera de este paquete para conservar la publicación activa.
- Pruebas. Integración HTTP con PostgreSQL 17.12, TLS, migraciones 013 y 015 y rol de aplicación. Se verificaron eliminación de preparación vacía, denegación a perfil sin permiso, doble confirmación concurrente, efectivo a tarjeta y efectivo mixto, reversión de tarjeta y alta bancaria. Caja, Dashboard y reporte financiero usaron los mismos movimientos. La auditoría retuvo ambos reversos y no se registraron egresos ni comprobantes. Las pruebas se repitieron con los siete archivos del ZIP backend, incluido el reporte adaptado a AWS. Se simularon prevalidación, instalación, verificación y reversión en PowerShell 5.1 sobre copias aisladas. El frontend de origen local compiló y pasó 34 pruebas dirigidas. Los tres recursos exactos adaptados pasaron la revisión de sintaxis y se verificaron contra las huellas públicas. La aceptación en el navegador AWS sigue pendiente.

## Copia y prevalidación

Copiar ambos ZIP y el SHA256SUMS.txt a C:\FAREGAS\INSTALL\HOTFIX_CORRECCION_PAGOS_BORRADOR_FAREGAS. Verificar las dos huellas contra el archivo entregado y extraer a directorios distintos:

~~~powershell
Set-Location -LiteralPath 'C:\FAREGAS\INSTALL\HOTFIX_CORRECCION_PAGOS_BORRADOR_FAREGAS'
foreach ($linea in Get-Content -LiteralPath '.\SHA256SUMS.txt') {
    if ($linea -cnotmatch '^([A-F0-9]{64})  ([A-Z0-9_]+\.zip)$') { throw 'FORMATO_DE_HUELLA_INVALIDO' }
    $esperada = $Matches[1]
    $archivo = $Matches[2]
    if ((Get-FileHash -LiteralPath $archivo).Hash -cne $esperada) { throw "ZIP_ALTERADO: $archivo" }
}
Expand-Archive -LiteralPath '.\HOTFIX_CORRECCION_PAGOS_BORRADOR_FAREGAS_BACKEND.zip' -DestinationPath '.\backend'
Expand-Archive -LiteralPath '.\HOTFIX_CORRECCION_PAGOS_BORRADOR_FAREGAS_FRONTEND.zip' -DestinationPath '.\frontend'
& '.\backend\Administrar-PagosBorrador.ps1' -Accion Prevalidar
~~~

## Instalación autorizada

Si backend devuelve PREVALIDACION_APROBADA 7/7, verifica el PID activo del puerto 3001, confirma que es Node de C:\FAREGAS\BACKEND y detén únicamente ese proceso con autorización. El instalador exige que el puerto esté libre. Mantén el lanzador vigente de FAREGAS, incluido su mecanismo actual para CHROME_BIN. No instales dependencias ni cambies la configuración de NubeFact.

~~~powershell
$id = 'PAGOS-BORRADOR-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
& '.\backend\Administrar-PagosBorrador.ps1' -Accion Instalar -Id $id -Autorizacion AUTORIZO_PAGOS_BORRADOR
& '.\backend\Administrar-PagosBorrador.ps1' -Accion Verificar
~~~

Arranca únicamente el backend con su lanzador actual. Cuando el servicio responda, ejecuta:

~~~powershell
& '.\frontend\Administrar-PagosBorradorFrontend.ps1' -Accion Prevalidar
& '.\frontend\Administrar-PagosBorradorFrontend.ps1' -Accion Instalar -Id $id -Autorizacion AUTORIZO_PAGOS_BORRADOR
& '.\frontend\Administrar-PagosBorradorFrontend.ps1' -Accion Verificar
~~~

Prevalidar el frontend exige la nueva API backend instalada y verifica el índice y los archivos del namespace activo en disco. Si una huella o ruta difiere, conservar el frontend vigente. El namespace nuevo se completa y se valida antes de cambiar el índice. No se reinicia IIS ni se borra el namespace anterior.

Prueba un borrador sintético con una cuenta autorizada. Elimina un pago preparado, confirma otro y prueba una corrección con motivo. Verifica saldo, auditoría y que el nuevo medio se registra solo una vez. Un operador sin el permiso existente recibe una instrucción para pedir autorización en su sede.

## Reversión

Revertir frontend con el mismo ID restaura el índice previo sin eliminar activos. Antes de detener Node para revertir backend, comprueba en lectura estricta con la CA RDS autorizada que todavía no existen correcciones registradas.

~~~powershell
& '.\frontend\Administrar-PagosBorradorFrontend.ps1' -Accion Revertir -Id $id -Autorizacion AUTORIZO_PAGOS_BORRADOR
& '.\backend\Administrar-PagosBorrador.ps1' -Accion PrevalidarReversion -CaPostgres $caRdsAprobada
~~~

Solo cuando esa sonda devuelve SIN_CORRECCIONES_REGISTRADAS, y después de detener exclusivamente el Node autorizado:

~~~powershell
& '.\backend\Administrar-PagosBorrador.ps1' -Accion Revertir -Id $id -Autorizacion AUTORIZO_PAGOS_BORRADOR -CaPostgres $caRdsAprobada
~~~

Con correcciones registradas, volver al código de caja anterior reintroduciría cobros retirados en los totales. El instalador bloquea esa reversión. Conserva los lectores de caja nuevos y atiende el fallo puntual sin modificar registros financieros. No se ejecutó ningún cambio ni emisión en AWS.

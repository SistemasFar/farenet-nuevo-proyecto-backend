
# HOTFIX RECTIFICACIÓN DE CERTIFICADOS FAREGAS V2

## Qué corrige

- La descarga normal y la rectificación usan `faregas-certificado-pdf.service.js` y el mismo generador Chromium. La normal devuelve el PDF temporal. La rectificación además prepara su directorio y publica un archivo persistente de historial. El PDF se genera del HTML ya preparado. El motor PDF no consulta PostgreSQL. La previsualización usa lecturas del pool antes de las escrituras y aplica los cambios en memoria. Los errores de almacenamiento y renderizado siguen provocando rollback de la rectificación.
- Las rutas de rectificación configuradas se resuelven respecto al backend cuando son relativas. Se mantienen los enlaces existentes. Los PDF nuevos se comprueban y se publican mediante copia temporal en la carpeta de destino y renombrado. Un fallo deja intactos los PDF históricos. Ante COMMIT incierto se preservan los PDF de ese intento, conforme a V1.
- El registro interno usa el mismo `X-FAREGAS-Referencia` que el middleware HTTP. Incluye fase, tipo de PDF, código de la excepción, mensaje acotado y ubicaciones del stack. Omite stderr bruto, rutas sensibles y detalle SQL. La respuesta HTTP conserva un mensaje operativo.
- El frontend anterior envía el formulario completo con una vigencia calculada. El backend V2 conserva la fecha en ese flujo. El frontend del hotfix V1 envía propuestas de campos editados y permite indicar de manera explícita un cambio de vigencia. No hace falta un ZIP de interfaz nuevo.

El registro V1 de AWS solo contiene `etapa: pdf`. No permite distinguir motor, temporales o destino. Si V2 reporta `EACCES/EPERM`, `ENOSPC` o falta del motor, se requiere resolver la condición concreta en la cuenta o carpeta de FAREGAS. No se desvían los archivos a un directorio temporal ni se guarda una rectificación sin PDF.

## Diagnóstico de AWS de solo lectura

Ejecutar desde la carpeta extraída. El diagnóstico no inicia Chrome, no prueba escritura y no consulta PostgreSQL. La disponibilidad de binarios y ACL visibles no acredita los permisos efectivos sobre temporales de la cuenta del proceso.

~~~powershell
.\Diagnosticar-RectificacionPdf.ps1 -Referencia '6e2d8f29-e8e6-459b-822b-080bb58b51b2'
~~~

Tras un intento autorizado con V2, usar la nueva referencia del HTTP. Para determinar la causa, correlacionar `operacionPdf` (`preparar_destino`, `renderizar`, `validar_resultado` o `persistir`), `tipoPdf`, `codigo` y `mensaje`. Compartir solo el registro técnico sanitizado.

## Instalación incremental

Copiar el ZIP a `C:\FAREGAS\INSTALL\HOTFIX_RECTIFICACION_CERTIFICADOS_FAREGAS_V2`. Comprobar el SHA-256 externo y extraer en esa carpeta. Desde allí, con Node iniciado:

~~~powershell
.\Administrar-RectificacionV2.ps1 -Accion Prevalidar
~~~

Se exige `PREVALIDACION_APROBADA 3/3`. Los dos archivos de V1 se autentican contra sus huellas instaladas por V1. El adaptador PDF, que V1 no reemplazó, se coteja contra la copia histórica exacta. Si hay una huella distinta, no detener el proceso ni sustituir ese archivo. Basta con compartir el nombre y la huella o entregar la copia exacta para comparación.

Con autorización, verificar en el puerto 3001 el PID actual y que corresponde exclusivamente al lanzador de FAREGAS. Detener solo ese Node, conforme al procedimiento V1. El instalador vuelve a comprobar el puerto libre y respalda únicamente los tres archivos afectados.

~~~powershell
$idV2 = 'RECTIFICACION-V2-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
.\Administrar-RectificacionV2.ps1 -Accion Instalar -Id $idV2 -Autorizacion AUTORIZO_RECTIFICACION_V2
.\Administrar-RectificacionV2.ps1 -Accion Verificar
~~~

Arrancar únicamente FAREGAS con su lanzador vigente y el perfil actual con NubeFact deshabilitado. Comprobar `/api/health` y `/api/faregas/ping`. Revisar el historial del certificado antes del reintento. Validar primero con un certificado de prueba autorizado. Deben quedar el PDF anterior y el nuevo descargables, una sola nueva versión, mismo DG y fecha de emisión, misma vigencia si no se tocó, mismo comprobante y mismos pagos. V2 no modifica el frontend, NubeFact, SQL ni otros servicios. El ZIP frontend anterior se puede usar si pasa su prevalidación estricta, de manera independiente.

Ante fallo, detener exclusivamente el Node verificado y ejecutar la reversión utilizando el identificador generado **por V2**. La reversión devuelve el código a V1 y no cambia registros.

~~~powershell
.\Administrar-RectificacionV2.ps1 -Accion Revertir -Id $idV2 -Autorizacion AUTORIZO_RECTIFICACION_V2
~~~

## Evidencia local

Windows con Chromium, plantilla GLP y motor PDF reales, PostgreSQL 12 aislado y datos sintéticos. Se probaron dos rectificaciones, persistencia de PDFs y archivo histórico, reintento concurrente, protección de vigencia del UI anterior, cambio de vigencia explícito, destino inválido de almacenamiento, error de renderizado y rollback por fallo SQL. Las lecturas de presentación se conectaron al fixture. Se probó el registro y la exclusión de rutas privadas. La simulación de PowerShell 5.1 usa las dos bases de V1 y la copia original del adaptador. Pasaron prevalidación, instalación, verificación, reversión y rechazo de una base modificada. La prueba contra el proceso y la cuenta reales de AWS queda pendiente.

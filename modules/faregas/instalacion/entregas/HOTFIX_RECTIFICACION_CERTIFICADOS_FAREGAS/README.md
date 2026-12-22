# Rectificación de certificados, diferencial de interfaz

Incluye el índice Vite y 44 recursos con nombre versionado que cambiaron en el build. Se compilaron desde `test_final` sin archivos de entorno locales. Se mantienen los assets anteriores para sesiones abiertas y para revertir. El ZIP de backend se instala de forma independiente y tiene prioridad para corregir el guardado.

**La instalación frontend queda condicionada a una coincidencia exacta con la publicación AWS.** La base compilada localmente tiene índice SHA-256 `0E8F813CCA4762B8D33A80517991897A5E449F360D480334B2751A57320158E6`. El ZIP histórico disponible tiene otro índice. No se obtuvo el índice instalado actual. Si la prevalidación falla, no copiar ningún asset ni reemplazar el índice. Para generar el diferencial real hará falta identificar la revisión de origen de los assets activos y reconstruir sobre ella estos tres cambios fuente.

## Cambios fuente

- `src/modules/faregas/views/NuevoCertificado/NuevoCertificadoView.tsx`
- `src/modules/faregas/views/NuevoCertificado/rectificacion-propuesta.ts`
- `src/modules/faregas/views/NuevoCertificado/components/NuevoCertificado/RectificacionConfirmacionStep.tsx`
- `src/modules/faregas/views/NuevoCertificado/rectificacion-propuesta.test.ts` queda en el repositorio para regresión.

## Instalación autorizada

1. Validar el SHA-256 del ZIP antes de extraer. Ejecutar desde la carpeta extraída con FAREGAS activo. Instalar el backend primero y comprobar su salud.
2. Ejecutar los siguientes comandos en Windows PowerShell 5.1. `Instalar` vuelve a verificar el índice y los assets existentes, respalda solo el índice anterior, copia assets nuevos y cambia el índice al final. Si se detecta una colisión, el índice anterior sigue publicado. El instalador no toca IIS ni procesos.

~~~powershell
.\Administrar-RectificacionFrontend.ps1 -Accion Prevalidar
$idFrontend = 'RECT-UI-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
.\Administrar-RectificacionFrontend.ps1 -Accion Instalar -Id $idFrontend -Autorizacion AUTORIZO_RECTIFICACION
.\Administrar-RectificacionFrontend.ps1 -Accion Verificar
Invoke-WebRequest -UseBasicParsing 'https://faregas.farenet.net/' -Headers @{'Cache-Control'='no-cache'} | Select-Object StatusCode
~~~

Verificar la confirmación de rectificación en la interfaz con un certificado de prueba autorizado. Debe conservarse la vigencia sin editar. Los cambios de componentes deben mostrar el atributo y sus valores anterior y nuevo. Si falla, revertir y repetir la comprobación HTTPS.

~~~powershell
.\Administrar-RectificacionFrontend.ps1 -Accion Revertir -Id $idFrontend -Autorizacion AUTORIZO_RECTIFICACION
Invoke-WebRequest -UseBasicParsing 'https://faregas.farenet.net/' -Headers @{'Cache-Control'='no-cache'} | Select-Object StatusCode
~~~

Las 16 pruebas frontend dirigidas pasaron y `npm run build` finalizó correctamente. Prevalidación, instalación, verificación, reversión y rechazo de índice incompatible se simularon en Windows PowerShell 5.1. No se modificó AWS.

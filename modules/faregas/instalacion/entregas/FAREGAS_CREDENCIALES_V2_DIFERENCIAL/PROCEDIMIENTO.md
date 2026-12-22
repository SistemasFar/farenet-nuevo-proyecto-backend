# Diferencial de Administración de Usuarios y Custodia V2

El diferencial reutiliza el cambio manual, la generación temporal, las rutas de credenciales y el instalador Custodia V2 existentes. El ZIP histórico de frontend contiene la vista con el botón del ojo. El código anterior lo muestra cuando la consulta por usuario devuelve `custodiada` o una contraseña. El backend anterior de inventario también podía leer un archivo histórico en claro. La consulta diferencial devuelve metadatos y usa el endpoint de revelación con reautenticación. La credencial consultada o generada desde el modal se descarta al ocultarla, cerrar, salir de la pestaña o transcurrir un minuto.

## 1. Comparación AWS de solo lectura

Extrae el ZIP diferencial en `C:\FAREGAS\INSTALL\CREDENCIALES_V2_DIFERENCIAL`. Ejecuta Windows PowerShell 5.1.

```powershell
Set-Location 'C:\FAREGAS\INSTALL\CREDENCIALES_V2_DIFERENCIAL'
$sha = Read-Host 'SHA-256 aprobado de SHA256SUMS.txt'
if ((Get-FileHash -LiteralPath .\SHA256SUMS.txt).Hash -ne $sha) { throw 'Manifiesto incompatible' }
.\Administrar-Diferencial.ps1 -Accion Verificar -Sha256Manifiesto $sha
```

El ZIP conocido `faregas-frontend-deploy.zip` contiene `UsuariosView-ZVegcZIl.js` con SHA-256 `B2705E07900C110D664173CF2AED7AEFE3CF4EB0D0A9640B96333BE2FF127C7C`. Contrasta la huella con el archivo que **carga la sesión del navegador**, identificado desde Red en las herramientas de desarrollo. Archivos sobrantes en assets no identifican el build activo. Desde esa sesión abre Gestión de Credencial Administrada y comprueba solo los campos booleanos `custodiada` y `puedeRevelar` de la consulta `/usuarios/:username/credencial-asignada`. No exportes la respuesta, cabeceras, cookies ni tokens.

El instalador diferencial exige `BASE_CONOCIDA` para los cuatro archivos de backend. Si alguno devuelve `DESCONOCIDA`, recupera exclusivamente ese archivo para fusionar contra la versión efectiva. Mantén sin cambios AWS hasta contar con la fuente frontend correspondiente al build publicado y sus variables de compilación aprobadas.

## 2. Preparación de frontend en una copia de la fuente publicada

Desde la raíz de esa copia, con Git y dependencias del proyecto:

```powershell
$parche = 'C:\FAREGAS\INSTALL\CREDENCIALES_V2_DIFERENCIAL\frontend-custodia.patch'
git apply --check $parche
if ($LASTEXITCODE -ne 0) { throw 'La fuente frontend requiere conciliacion' }
git apply $parche
if ($LASTEXITCODE -ne 0) { throw 'No se aplico el parche' }
npm ci
if ($LASTEXITCODE -ne 0) { throw 'Dependencias incompatibles' }
npm run build
if ($LASTEXITCODE -ne 0) { throw 'Compilacion frontend incompleta' }
```

El parche incluye solo los cambios de custodia del modal. Publícalo como un build completo de Vite basado en esa misma fuente. Respalda el build activo de FAREGAS y conserva su configuración de hosting. Publica los nuevos assets antes de cambiar el HTML de entrada, y conserva los assets anteriores para revertir.

## 3. Certificado CMS y despliegue con autorización

Usa la misma cuenta Windows que ejecutará el instalador Custodia V2. El PFX y su contraseña deben quedar en el mecanismo de custodia aprobado, separados del CMS, con recuperación probada en otro perfil Windows. Usa un directorio de resguardo aprobado con acceso restringido.

```powershell
$pfx = Read-Host 'Ruta nueva y protegida del respaldo PFX fuera del perfil Windows'
if (Test-Path -LiteralPath $pfx) { throw 'La ruta ya existe' }
$passPfx = Read-Host 'Contrasena fuerte para proteger el PFX' -AsSecureString
try {
    $cmsCert = New-SelfSignedCertificate -Subject 'CN=FAREGAS Custodia V2 CMS' `
        -Type DocumentEncryptionCert -KeyLength 3072 -KeyAlgorithm RSA `
        -CertStoreLocation 'Cert:\CurrentUser\My' -KeyExportPolicy ExportableEncrypted
    $null = Export-PfxCertificate -Cert $cmsCert -FilePath $pfx -Password $passPfx -NoClobber
    $info = Get-PfxData -FilePath $pfx -Password $passPfx
    if ($info.EndEntityCertificates.Thumbprint -notcontains $cmsCert.Thumbprint) { throw 'PFX diferente del certificado CMS' }
    $prueba = [guid]::NewGuid().ToString('N')
    $cifrada = Protect-CmsMessage -To $cmsCert -Content $prueba
    if ((Unprotect-CmsMessage -To $cmsCert -Content $cifrada) -ne $prueba) { throw 'Fallo CMS' }
    $cmsCert.Thumbprint
} finally { $passPfx.Dispose() }
```

Verifica la recuperación del PFX en un perfil Windows autorizado independiente con `Import-PfxCertificate -FilePath $pfx -CertStoreLocation Cert:\CurrentUser\My -Password $passPfx`. Usa la misma huella para abrir una prueba CMS sin mostrar su contenido. Repite la comprobación protegida con el CMS real después de instalar, comparando en memoria según el procedimiento V2. El certificado de Windows Management Service queda fuera del flujo.

Con la autorización correspondiente, sigue `C:\FAREGAS\INSTALL\CUSTODIA_V2\PROCEDIMIENTO.md` para verificar la identidad del Node de FAREGAS, detener únicamente ese proceso, ejecutar `Resguardar` con DBA y activar V2 con el certificado anterior. Antes de arrancar Node, ejecuta:

```powershell
Set-Location 'C:\FAREGAS\INSTALL\CREDENCIALES_V2_DIFERENCIAL'
$id = [guid]::NewGuid().ToString('N')
"IdRespaldo=$id"
.\Administrar-Diferencial.ps1 -Accion Instalar -Sha256Manifiesto $sha -IdRespaldo $id `
    -Autorizacion AUTORIZO_DIFERENCIAL_CREDENCIALES_FAREGAS
```

Publica el build frontend verificado y arranca solo FAREGAS con su lanzador anterior. Confirma `/api/health` y `/api/faregas/ping`. Con una cuenta de prueba autorizada, verifica acceso existente, rotación manual, revocación de su sesión anterior, acceso con la contraseña nueva, generación temporal y consulta V2 tras contraseña o MFA. Verifica que una custodia V1 sin clave muestra el aviso de restablecimiento y que el evento de revelación aparece sin secretos en auditoría. No pruebes con las dos cuentas históricas.

## 4. Reversión

Antes de aceptar cambios de credenciales, usa la ventana y el control del PID de la guía base. Restaura el HTML y assets de la publicación frontend respaldada. Con Node FAREGAS detenido y el mismo ID de respaldo:

```powershell
.\Administrar-Diferencial.ps1 -Accion Revertir -Sha256Manifiesto $sha -IdRespaldo $id `
    -Autorizacion AUTORIZO_DIFERENCIAL_CREDENCIALES_FAREGAS
```

La reversión diferencial solo restaura cuatro archivos. Sigue la reversión independiente del paquete Custodia V2 si no se han creado credenciales V2 ni material MFA. Si ya hubo escrituras con V2, conserva la clave, el resguardo y el código compatible con esos datos, y corrige hacia adelante. El backend anterior permite revelar con la sola sesión administrativa. Mantén restringido ese acceso si restauras temporalmente tal versión.

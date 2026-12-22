# FAREGAS · Custodia V2 sin DBA

Esta variante habilita V2 para cuentas sin fila histórica V1. PostgreSQL admite ambas versiones para usuarios diferentes. Cada username admite una sola fila. La variante bloquea sustituir o borrar las dos V1 y no requiere DDL. Para restablecer administrativamente esas dos cuentas conservando el material anterior, el DBA autorizado tendría que crear el resguardo exclusivo public.fg_credencial_custodia_v1_resguardo y exponer al rol de aplicación únicamente sus columnas de comprobación, según la instalación original. El resguardo conserva las copias históricas antes de cualquier sustitución autorizada de la fila activa.

## 1. Solo lectura y copia externa

Transfiere esta carpeta a C:/FAREGAS/INSTALL/CUSTODIA_V2_SIN_DBA. Usa Windows PowerShell 5.1 y la cuenta Windows que tiene el certificado CMS FAREGAS con clave privada. Guarda una copia protegida del PFX fuera de EC2 y la contraseña del PFX por separado. Usa rutas externas a EC2 para el resguardo V1 y el CMS V2. Se reutiliza la CA oficial RDS y el perfil actual. El instalador conecta como faregas_app_user por TLS y comprueba los permisos DML existentes.

    $ErrorActionPreference = 'Stop'
    $raiz = 'C:/FAREGAS/INSTALL/CUSTODIA_V2_SIN_DBA'
    $sha = [ordered]@{
        CUSTODIA = 'E66DF6570AA292F3046571DFEE8748A1573C2A1BFB5ADF5BC83562F0CE341DC9'
        BACKEND  = '091F5C5EA54B88E91C8BE90483DF0384CBB62218C731D25E56D91B1D481E6551'
        OJO      = '781E97F66D9C5C0232FA1936A8725AB0F4BBC7ADE46059B2B6F182C5FCAC4EE9'
    }
    foreach ($unidad in $sha.Keys) {
        $dir = Join-Path $raiz $unidad
        $m = Join-Path $dir 'SHA256SUMS.txt'
        if ((Get-FileHash -LiteralPath $m).Hash -ne $sha[$unidad]) { throw "Manifiesto inesperado: $unidad" }
        Get-Content -LiteralPath $m | ForEach-Object {
            if ($_ -notmatch '^([A-F0-9]{64})  ([\w./-]+)$') { throw 'Manifiesto invalido' }
            $esperada, $archivo = $Matches[1], $Matches[2]
            if ((Get-FileHash -LiteralPath (Join-Path $dir $archivo)).Hash -ne $esperada) { throw "Archivo inesperado: $archivo" }
        }
    }
    $v2 = Join-Path $raiz 'CUSTODIA/Administrar-CustodiaV2.ps1'
    $dif = Join-Path $raiz 'BACKEND/Administrar-Diferencial.ps1'
    $ojo = Join-Path $raiz 'OJO/Administrar-BundleOjo.ps1'
    $ca = Read-Host 'Ruta de la CA oficial RDS PEM'
    $node = Read-Host 'Ruta del Node FAREGAS del proceso exclusivo en 3001'
    $cert = Read-Host 'Huella del certificado CMS FAREGAS validado'
    $archivoV1 = Read-Host 'Ruta nueva del respaldo V1 cifrado fuera de EC2'
    $paramV2 = @{ NodeExe = $node; CaPostgres = $ca; CertificadoRecuperacion = $cert; ArchivoV1 = $archivoV1 }

    & $v2 -Accion Prevalidar -NodeExe $node -CaPostgres $ca
    & $dif -Accion Verificar -Sha256Manifiesto $sha.BACKEND
    & $ojo -Accion Verificar
    & $v2 -Accion ResguardarExterno @paramV2 -Autorizacion AUTORIZO_COPIA_EXTERNA_V1

Espera SOLO_LECTURA_OK con V1=2, V2=0, MFA=0, cuatro BASE_CONOCIDA, BASE_VERIFICADA y COPIA_V1_VERIFICADA con dos filas. El respaldo usa AES-256-GCM con una clave aleatoria envuelta por el certificado autorizado mediante RSA-OAEP-SHA256. Se coteja con las dos filas completas en memoria. La salida contiene solo los conteos y la huella del archivo cifrado.

## 2. Ventana autorizada de FAREGAS

Comprueba que el lanzador habitual carga C:/FAREGAS/CONFIG/prevalidacion.env y que ninguno de los tres parámetros de custodia está heredado de otro perfil. Identifica y detén exclusivamente Node FAREGAS del puerto 3001 con el control de PID y fecha de creación del procedimiento existente en C:/FAREGAS/INSTALL/CUSTODIA_V2/PROCEDIMIENTO.md. Aísla el relanzamiento de ese proceso durante la intervención. Ejecuta las tres acciones por separado y detente ante cualquier error.

    $cms = Read-Host 'Ruta nueva del CMS V2 protegido fuera de EC2'
    $sid = @((Read-Host 'SID adicionales autorizados del perfil, separados por coma').Split(',') | ForEach-Object { $_.Trim() } | Where-Object { $_ })
    $idV2  = [guid]::NewGuid().ToString('N')
    $idDif = [guid]::NewGuid().ToString('N')
    $idOjo = [guid]::NewGuid().ToString('N')
    [pscustomobject]@{ CustodiaV2 = $idV2; Backend = $idDif; Ojo = $idOjo }

    & $v2 -Accion Instalar @paramV2 -ArchivoCms $cms -SidAccesoPerfil $sid -IdRespaldo $idV2 -Autorizacion AUTORIZO_ACTIVAR_FAREGAS_CUSTODIA_V2
    & $dif -Accion Instalar -Sha256Manifiesto $sha.BACKEND -IdRespaldo $idDif -Autorizacion AUTORIZO_DIFERENCIAL_CREDENCIALES_FAREGAS
    & $ojo -Accion Instalar -IdRespaldo $idOjo -Autorizacion AUTORIZO_BUNDLE_OJO_FAREGAS

Guarda los tres IDs de respaldo. Tras completar los tres instaladores, arranca solo Node FAREGAS con su lanzador habitual bajo su identidad operativa.

## 3. Aceptación y reversión

Verifica el servicio y recarga Administración de Usuarios con caché deshabilitada. Usa una cuenta de prueba sin custodia V1. Cambia su contraseña desde **Llave amarilla → Editar manualmente**. Comprueba acceso con la nueva, rechazo de la anterior y revocación de su sesión. Abre el ojo y confirma la reautenticación y el evento CREDENCIAL_REVELADA sin material secreto. Verifica que las cuentas históricas muestran su bloqueo sin solicitar descifrado. Comprueba sus filas tras la prueba con el comando siguiente.

    & $v2 -Accion VerificarCopia @paramV2

Para revertir antes del primer cambio V2 o alta MFA, confirma con Estado que los contadores V2 y MFA siguen en cero. Detén de nuevo solo Node FAREGAS y revierte únicamente los pasos completados, en orden inverso.

    & $v2 -Accion Estado -CaPostgres $ca -NodeExe $node
    & $ojo -Accion Revertir -IdRespaldo $idOjo -Autorizacion AUTORIZO_BUNDLE_OJO_FAREGAS
    & $dif -Accion Revertir -Sha256Manifiesto $sha.BACKEND -IdRespaldo $idDif -Autorizacion AUTORIZO_DIFERENCIAL_CREDENCIALES_FAREGAS
    & $v2 -Accion Revertir @paramV2 -SidAccesoPerfil $sid -IdRespaldo $idV2 -Autorizacion AUTORIZO_REVERSION_FAREGAS_CUSTODIA

Con material V2 o MFA ya escrito, conserva el CMS, la clave y el backend compatible. No restaures el perfil anterior.

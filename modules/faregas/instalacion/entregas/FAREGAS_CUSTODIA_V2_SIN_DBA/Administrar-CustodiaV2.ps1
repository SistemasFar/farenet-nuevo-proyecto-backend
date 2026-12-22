[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Prevalidar','ResguardarExterno','VerificarCopia','Estado','Instalar','Revertir')]
    [string]$Accion,
    [Parameter(Mandatory)][string]$CaPostgres,
    [string]$NodeExe,
    [string]$ArchivoV1,
    [string]$Autorizacion,
    [string]$Sha256Parche,
    [string]$CertificadoRecuperacion,
    [string]$ArchivoCms,
    [string[]]$SidAccesoPerfil,
    [string]$IdRespaldo
)
$ErrorActionPreference = 'Stop'
$perfil = 'C:\FAREGAS\CONFIG\prevalidacion.env'
$destino = 'C:\FAREGAS\BACKEND\modules\faregas\services\faregas-credencial-custodia.service.js'
$parche = Join-Path $PSScriptRoot 'faregas-credencial-custodia.service.js'
$sonda = Join-Path $PSScriptRoot 'CustodiaV2SinDba.cjs'
$shaBase = '182B29A3DF1B2914BB1E146C453EA6370C2853CC926C42C4C564E659CF2070E1'
$shaV2 = 'D5AC796FF351A0501325B9424E4C0B5ACFCABA893F2EA411EAD1597A00888DA6'
$shaSonda = 'E6CA680C4EA3B1E3A0053269EEF79E32F027943D61833BFC12D790DDC2B799B5'

function Assert-Archivo($ruta, $sha, $codigo) {
    if (!(Test-Path -LiteralPath $ruta -PathType Leaf)) {
        throw "${codigo}: archivo ausente en $ruta"
    }
    if ((Get-FileHash -LiteralPath $ruta -Algorithm SHA256).Hash -ne $sha) {
        throw "${codigo}: SHA-256 inesperado en $ruta"
    }
}

function Obtener-VersionInstalada {
    if (!(Test-Path -LiteralPath $destino -PathType Leaf)) {
        throw "SERVICIO_INSTALADO_AUSENTE: $destino"
    }
    switch ((Get-FileHash -LiteralPath $destino -Algorithm SHA256).Hash) {
        $shaBase { return 'V1' }
        $shaV2 { return 'V2' }
        default { throw "SERVICIO_INSTALADO_DESCONOCIDO: SHA-256 inesperado en $destino" }
    }
}

function Assert-Cerrado {
    if (Get-NetTCPConnection -ErrorAction Stop | Where-Object { $_.LocalPort -eq 3001 -and $_.State -eq 'Listen' }) {
        throw 'FAREGAS sigue escuchando en el puerto 3001.'
    }
}

function Consulta($modo) {
    $salida = & $NodeExe $sonda $modo $CaPostgres
    if ($LASTEXITCODE -ne 0) { throw 'La comprobacion PostgreSQL fue rechazada.' }
    return ($salida | ConvertFrom-Json)
}

function Assert-AclPerfil {
    if (!$SidAccesoPerfil) { throw 'Indique los SID autorizados adicionales del perfil de FAREGAS.' }
    $aprobados = @('S-1-5-18', 'S-1-5-32-544') + $SidAccesoPerfil
    $acl = Get-Acl -LiteralPath $perfil
    $reglas = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
    if ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -notin $aprobados -or
        ($reglas | Where-Object { $_.AccessControlType -eq 'Allow' -and $_.IdentityReference.Value -notin $aprobados })) {
        throw 'El perfil tiene un propietario o acceso no aprobado.'
    }
    return $acl
}

function Reemplazar-Perfil([byte[]]$bytes, $acl) {
    $temporal = Join-Path (Split-Path $perfil) ('prevalidacion.custodia.' + [guid]::NewGuid().ToString('N') + '.tmp')
    try {
        [IO.File]::WriteAllBytes($temporal, [byte[]]@())
        Set-Acl -LiteralPath $temporal -AclObject $acl
        [IO.File]::WriteAllBytes($temporal, $bytes)
        [IO.File]::Replace($temporal, $perfil, [System.Management.Automation.Language.NullString]::Value)
    } finally {
        if (Test-Path -LiteralPath $temporal) { Remove-Item -LiteralPath $temporal }
    }
}

if (!$NodeExe) { $NodeExe = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source }
if (!(Test-Path -LiteralPath $CaPostgres -PathType Leaf)) { throw 'Falta la CA oficial RDS en formato PEM.' }
if ($PSBoundParameters.ContainsKey('Sha256Parche') -and $Sha256Parche.Trim() -ne $shaV2) {
    throw 'PARAMETRO_SHA256_PARCHE_INVALIDO: la huella indicada no corresponde al V2 distribuido.'
}
Assert-Archivo $parche $shaV2 'PARCHE_V2_INCOMPATIBLE'
Assert-Archivo $sonda $shaSonda 'SONDA_CUSTODIA_INCOMPATIBLE'

if ($Accion -in 'Prevalidar','Estado') {
    $versionInstalada = Obtener-VersionInstalada
    if ($Accion -eq 'Prevalidar') {
        if ($versionInstalada -ne 'V1') { throw 'SERVICIO_YA_EN_V2: use -Accion Estado.' }
        & $NodeExe --check $parche
        if ($LASTEXITCODE -ne 0) { throw 'El JavaScript del parche no pasa la verificacion de sintaxis.' }
    }
    $estado = Consulta $Accion
    $estado | Add-Member -NotePropertyName servicio_instalado -NotePropertyValue $versionInstalada
    $estado | ConvertTo-Json -Compress
    return
}


function Certificado-Custodia {
    if ($CertificadoRecuperacion -notmatch '^[a-f0-9]{40}$') { throw 'Indique la huella CMS FAREGAS.' }
    $cert = Get-Item -LiteralPath "Cert:\CurrentUser\My\$CertificadoRecuperacion"
    if (!$cert.HasPrivateKey -or $cert.NotAfter -le (Get-Date) -or $cert.NotBefore -gt (Get-Date)) {
        throw 'Certificado CMS sin clave privada utilizable.'
    }
    return $cert
}

function Verificar-CopiaV1 {
    if (!$ArchivoV1) { throw 'Indique el archivo externo cifrado V1.' }
    $cert = Certificado-Custodia
    $paquete = Get-Content -LiteralPath $ArchivoV1 -Raw | ConvertFrom-Json
    $rsa = [Security.Cryptography.X509Certificates.RSACertificateExtensions]::GetRSAPrivateKey($cert)
    if (!$rsa) { throw 'Clave RSA CMS no disponible.' }
    $clave = $null
    try {
        $clave = $rsa.Decrypt([Convert]::FromBase64String($paquete.clave), [Security.Cryptography.RSAEncryptionPadding]::OaepSHA256)
        $salida = [Convert]::ToBase64String($clave) | & $NodeExe $sonda VerificarCopia $CaPostgres $ArchivoV1
        if ($LASTEXITCODE -ne 0) { throw 'No se verifico el resguardo V1.' }
        $evidencia = $salida | ConvertFrom-Json
        if ($evidencia.resultado -cne 'COPIA_V1_VERIFICADA' -or $evidencia.filas -ne 2) {
            throw 'Se esperaban dos filas V1 identicas.'
        }
        $evidencia
    } finally {
        if ($clave) { [Array]::Clear($clave, 0, $clave.Length) }
        $rsa.Dispose()
    }
}

if ($Accion -eq 'ResguardarExterno') {
    if ($Autorizacion -cne 'AUTORIZO_COPIA_EXTERNA_V1' -or !$ArchivoV1) { throw 'Falta autorizacion del resguardo externo.' }
    $cert = Certificado-Custodia
    $publica = [Convert]::ToBase64String($cert.RawData)
    $null = & $NodeExe $sonda CrearCopia $CaPostgres $ArchivoV1 $publica
    if ($LASTEXITCODE -ne 0) { throw 'No se creo el archivo externo cifrado.' }
    Verificar-CopiaV1
    return
}
if ($Accion -eq 'VerificarCopia') {
    Verificar-CopiaV1
    return
}

Assert-Cerrado
if ($IdRespaldo -notmatch '^[0-9a-fA-F]{32}$') { throw 'Indique un ID de respaldo de 32 caracteres hexadecimales.' }
$bakPerfil = "$perfil.custodia.$IdRespaldo.bak"
$bakCodigo = "C:\FAREGAS\BACKUP\custodia.$IdRespaldo.service.js"

if ($Accion -eq 'Revertir') {
    if ($Autorizacion -cne 'AUTORIZO_REVERSION_FAREGAS_CUSTODIA') { throw 'Falta autorizacion de reversion.' }
    Assert-Archivo $destino $shaV2 'REVERSION_REQUIERE_V2'
    Assert-Archivo $bakCodigo $shaBase 'RESPALDO_V1_INCOMPATIBLE'
    $aclPerfil = Assert-AclPerfil
    $null = Consulta Prevalidar
    $null = Verificar-CopiaV1
    $estado = Consulta Estado
    if ($estado.v2 -ne 0 -or $estado.mfa -ne 0) { throw 'Conservar la clave y el parche V2. Hay material generado tras la activacion.' }
    $previo = [IO.File]::ReadAllBytes($bakPerfil)
    $activo = [IO.File]::ReadAllBytes($perfil)
    try {
        $utf8 = [Text.UTF8Encoding]::new($false, $true)
        $textoPrevio = $utf8.GetString($previo)
        $textoActivo = $utf8.GetString($activo)
        if (!$textoActivo.StartsWith($textoPrevio, [StringComparison]::Ordinal) -or
            $textoActivo.Substring($textoPrevio.Length) -cnotmatch '\A\r\nFAREGAS_CREDENTIAL_VAULT_KEY=[0-9a-f]{64}\r\nFAREGAS_CREDENTIAL_VAULT_RECOVERY_V2=true\r\nFAREGAS_CREDENTIAL_VAULT_V1_INMUTABLE=true\r\n\z') {
            throw 'El perfil vigente difiere de la instalacion. No se sobrescribira.'
        }
        Reemplazar-Perfil $previo $aclPerfil
    } finally {
        [Array]::Clear($previo, 0, $previo.Length)
        [Array]::Clear($activo, 0, $activo.Length)
    }
    Copy-Item -LiteralPath $bakCodigo -Destination $destino
    Assert-Archivo $destino $shaBase 'REVERSION_V1_INCOMPATIBLE'
    'REVERSION_DE_ARCHIVOS_COMPLETADA'
    return
}

if ($Autorizacion -cne 'AUTORIZO_ACTIVAR_FAREGAS_CUSTODIA_V2') { throw 'Falta autorizacion de instalacion.' }
Assert-Archivo $destino $shaBase 'INSTALACION_REQUIERE_V1'
$aclPerfil = Assert-AclPerfil
$null = Consulta Prevalidar
    $null = Verificar-CopiaV1
if ((Test-Path -LiteralPath $bakPerfil) -or (Test-Path -LiteralPath $bakCodigo) -or
    !$ArchivoCms -or (Test-Path -LiteralPath $ArchivoCms) -or
    $CertificadoRecuperacion -notmatch '^[0-9a-fA-F]{40}$') {
    throw 'Verifique las rutas nuevas de respaldo y el certificado de recuperacion.'
}
$cert = Get-Item -LiteralPath "Cert:\CurrentUser\My\$CertificadoRecuperacion"
if (!$cert.HasPrivateKey -or $cert.NotAfter -le (Get-Date) -or $cert.NotBefore -gt (Get-Date)) {
    throw 'El certificado de recuperacion aprobado no esta disponible para verificar el respaldo.'
}

$original = [IO.File]::ReadAllBytes($perfil)
$azar = [byte[]]::new(32)
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$copiaPerfilVerificada = $false
$copiaCodigoVerificada = $false
$inicioPublicacion = $false
$paso = 'VALIDAR_PERFIL'
try {
    $utf8 = [Text.UTF8Encoding]::new($false, $true)
    $contenido = $utf8.GetString($original).TrimStart([char]0xFEFF)
    if ($contenido -match '(?m)^\s*(?:export\s+)?FAREGAS_CREDENTIAL_VAULT_(?:KEY|RECOVERY_V2|V1_INMUTABLE)\s*=' -or
        (Test-Path Env:FAREGAS_CREDENTIAL_VAULT_KEY) -or (Test-Path Env:FAREGAS_CREDENTIAL_VAULT_RECOVERY_V2) -or
        (Test-Path Env:FAREGAS_CREDENTIAL_VAULT_V1_INMUTABLE)) {
        throw 'Ya existe una configuracion de custodia. No se sustituira.'
    }
    $paso = 'GENERAR_Y_VERIFICAR_CMS'
    $rng.GetBytes($azar)
    $clave = ([BitConverter]::ToString($azar)).Replace('-', '').ToLowerInvariant()
    Protect-CmsMessage -To $cert -Content $clave -OutFile $ArchivoCms
    $recuperada = Unprotect-CmsMessage -To $cert -LiteralPath $ArchivoCms
    if ($recuperada -cne $clave) { throw 'El respaldo CMS no paso la prueba de recuperacion.' }

    $paso = 'VERIFICAR_RESPALDOS_DE_ARCHIVOS'
    [IO.File]::WriteAllBytes($bakPerfil, [byte[]]@())
    Set-Acl -LiteralPath $bakPerfil -AclObject $aclPerfil
    [IO.File]::WriteAllBytes($bakPerfil, $original)
    Assert-Archivo $bakPerfil (Get-FileHash -LiteralPath $perfil).Hash 'RESPALDO_PERFIL_INCOMPATIBLE'
    $copiaPerfilVerificada = $true
    Copy-Item -LiteralPath $destino -Destination $bakCodigo
    Assert-Archivo $bakCodigo $shaBase 'RESPALDO_V1_INCOMPATIBLE'
    $copiaCodigoVerificada = $true

    $paso = 'PUBLICAR_ARCHIVOS'
    $sufijo = $utf8.GetBytes("`r`nFAREGAS_CREDENTIAL_VAULT_KEY=$clave`r`nFAREGAS_CREDENTIAL_VAULT_RECOVERY_V2=true`r`nFAREGAS_CREDENTIAL_VAULT_V1_INMUTABLE=true`r`n")
    $nuevo = [byte[]]($original + $sufijo)
    Assert-Cerrado
    Assert-Archivo $perfil (Get-FileHash -LiteralPath $bakPerfil).Hash 'PERFIL_CAMBIO_DURANTE_INSTALACION'
    Assert-Archivo $destino $shaBase 'INSTALACION_REQUIERE_V1'
    Assert-Archivo $parche $shaV2 'PARCHE_V2_INCOMPATIBLE'
    $inicioPublicacion = $true
    Copy-Item -LiteralPath $parche -Destination $destino
    Assert-Archivo $destino $shaV2 'SERVICIO_V2_PUBLICADO_INCOMPATIBLE'
    Reemplazar-Perfil $nuevo $aclPerfil
    'FAREGAS_CUSTODIA_V2_INSTALADA'
} catch {
    if ($inicioPublicacion -and $copiaCodigoVerificada -and $copiaPerfilVerificada) {
        Assert-Cerrado
        Reemplazar-Perfil $original $aclPerfil
        Copy-Item -LiteralPath $bakCodigo -Destination $destino
        Assert-Archivo $destino $shaBase 'REVERSION_V1_INCOMPATIBLE'
    }
    throw "Instalacion de custodia abortada en $paso. Mantenga detenido FAREGAS y verifique los respaldos."
} finally {
    $rng.Dispose()
    [Array]::Clear($original, 0, $original.Length)
    [Array]::Clear($azar, 0, $azar.Length)
    if ($sufijo) { [Array]::Clear($sufijo, 0, $sufijo.Length) }
    if ($nuevo) { [Array]::Clear($nuevo, 0, $nuevo.Length) }
    $clave = $null
    $recuperada = $null
}

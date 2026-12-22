[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Prevalidar','Resguardar','Estado','Instalar','Revertir')]
    [string]$Accion,
    [Parameter(Mandatory)][string]$CaPostgres,
    [string]$NodeExe,
    [string]$Dba,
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
$sonda = Join-Path $PSScriptRoot 'CustodiaV2Aws.cjs'
$shaBase = '182B29A3DF1B2914BB1E146C453EA6370C2853CC926C42C4C564E659CF2070E1'

function Assert-Archivo($ruta, $sha) {
    if ($sha -notmatch '^[0-9a-fA-F]{64}$' -or (Get-FileHash -LiteralPath $ruta -Algorithm SHA256).Hash -ne $sha) {
        throw 'Huella inesperada. Detener la instalacion.'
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
if ($Accion -in 'Prevalidar','Estado') {
    if ($Accion -eq 'Prevalidar') {
        Assert-Archivo $destino $shaBase
        Assert-Archivo $parche $Sha256Parche
        & $NodeExe --check $parche
        if ($LASTEXITCODE -ne 0) { throw 'El JavaScript del parche no pasa la verificacion de sintaxis.' }
    }
    Consulta $Accion | ConvertTo-Json -Compress
    return
}

if ($Accion -eq 'Resguardar') {
    if ($Autorizacion -cne 'AUTORIZO_RESPALDO_FG_CUSTODIA_V1' -or !$Dba) { throw 'Falta autorizacion DBA.' }
    Assert-Cerrado
    $segura = Read-Host 'Contrasena PostgreSQL de la cuenta DBA autorizada' -AsSecureString
    $puntero = [IntPtr]::Zero
    try {
        $puntero = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($segura)
        $OutputEncoding = [Text.UTF8Encoding]::new($false)
        [Runtime.InteropServices.Marshal]::PtrToStringBSTR($puntero) |
            & $NodeExe $sonda Resguardar $CaPostgres $Dba $Autorizacion
        if ($LASTEXITCODE -ne 0) { throw 'El resguardo PostgreSQL fue rechazado.' }
    } finally {
        if ($puntero -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($puntero) }
        $segura.Dispose()
    }
    return
}

Assert-Cerrado
Assert-Archivo $parche $Sha256Parche
if ($IdRespaldo -notmatch '^[0-9a-fA-F]{32}$') { throw 'Indique un ID de respaldo de 32 caracteres hexadecimales.' }
$bakPerfil = "$perfil.custodia.$IdRespaldo.bak"
$bakCodigo = "C:\FAREGAS\BACKUP\custodia.$IdRespaldo.service.js"
$aclPerfil = Assert-AclPerfil

if ($Accion -eq 'Revertir') {
    if ($Autorizacion -cne 'AUTORIZO_REVERSION_FAREGAS_CUSTODIA') { throw 'Falta autorizacion de reversion.' }
    $null = Consulta ValidarActivacion
    Assert-Archivo $destino $Sha256Parche
    Assert-Archivo $bakCodigo $shaBase
    $estado = Consulta Estado
    if ($estado.v2 -ne 0 -or $estado.mfa -ne 0) { throw 'Conservar la clave y el parche V2. Hay material generado tras la activacion.' }
    $previo = [IO.File]::ReadAllBytes($bakPerfil)
    $activo = [IO.File]::ReadAllBytes($perfil)
    try {
        $utf8 = [Text.UTF8Encoding]::new($false, $true)
        $textoPrevio = $utf8.GetString($previo)
        $textoActivo = $utf8.GetString($activo)
        if (!$textoActivo.StartsWith($textoPrevio, [StringComparison]::Ordinal) -or
            $textoActivo.Substring($textoPrevio.Length) -cnotmatch '\A\r\nFAREGAS_CREDENTIAL_VAULT_KEY=[0-9a-f]{64}\r\nFAREGAS_CREDENTIAL_VAULT_RECOVERY_V2=true\r\n\z') {
            throw 'El perfil vigente difiere de la instalacion. No se sobrescribira.'
        }
        Reemplazar-Perfil $previo $aclPerfil
    } finally {
        [Array]::Clear($previo, 0, $previo.Length)
        [Array]::Clear($activo, 0, $activo.Length)
    }
    Copy-Item -LiteralPath $bakCodigo -Destination $destino
    Assert-Archivo $destino $shaBase
    'REVERSION_DE_ARCHIVOS_COMPLETADA'
    return
}

if ($Autorizacion -cne 'AUTORIZO_ACTIVAR_FAREGAS_CUSTODIA_V2') { throw 'Falta autorizacion de instalacion.' }
$null = Consulta ValidarActivacion
Assert-Archivo $destino $shaBase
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
    if ($contenido -match '(?m)^\s*(?:export\s+)?FAREGAS_CREDENTIAL_VAULT_(?:KEY|RECOVERY_V2)\s*=' -or
        (Test-Path Env:FAREGAS_CREDENTIAL_VAULT_KEY) -or (Test-Path Env:FAREGAS_CREDENTIAL_VAULT_RECOVERY_V2)) {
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
    Assert-Archivo $bakPerfil (Get-FileHash -LiteralPath $perfil).Hash
    $copiaPerfilVerificada = $true
    Copy-Item -LiteralPath $destino -Destination $bakCodigo
    Assert-Archivo $bakCodigo $shaBase
    $copiaCodigoVerificada = $true

    $paso = 'PUBLICAR_ARCHIVOS'
    $sufijo = $utf8.GetBytes("`r`nFAREGAS_CREDENTIAL_VAULT_KEY=$clave`r`nFAREGAS_CREDENTIAL_VAULT_RECOVERY_V2=true`r`n")
    $nuevo = [byte[]]($original + $sufijo)
    Assert-Cerrado
    Assert-Archivo $perfil (Get-FileHash -LiteralPath $bakPerfil).Hash
    Assert-Archivo $destino $shaBase
    $inicioPublicacion = $true
    Copy-Item -LiteralPath $parche -Destination $destino
    Assert-Archivo $destino $Sha256Parche
    Reemplazar-Perfil $nuevo $aclPerfil
    'FAREGAS_CUSTODIA_V2_INSTALADA'
} catch {
    if ($inicioPublicacion -and $copiaCodigoVerificada -and $copiaPerfilVerificada) {
        Assert-Cerrado
        Reemplazar-Perfil $original $aclPerfil
        Copy-Item -LiteralPath $bakCodigo -Destination $destino
        Assert-Archivo $destino $shaBase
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

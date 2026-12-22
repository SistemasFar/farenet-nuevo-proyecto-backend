[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$CaPostgres,
    [string]$NodeExe
)

$ErrorActionPreference = 'Stop'
$codigo = 2
$resultado = 'CLAVE_INCOMPATIBLE'
$codificacionAnterior = $OutputEncoding
$secreto = $null
$puntero = [IntPtr]::Zero
try {
    if (!$NodeExe) {
        $NodeExe = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
    }
    $script = Join-Path $PSScriptRoot 'Verificar-ClaveCustodiaAws.cjs'
    if (!(Test-Path -LiteralPath $NodeExe -PathType Leaf) -or
        !(Test-Path -LiteralPath $CaPostgres -PathType Leaf) -or
        !(Test-Path -LiteralPath $script -PathType Leaf)) {
        throw 'Archivo requerido ausente.'
    }
    $secreto = Read-Host 'Clave candidata autorizada' -AsSecureString
    $puntero = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secreto)
    $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $PSNativeCommandUseErrorActionPreference = $false
    $ErrorActionPreference = 'Continue'
    $salida = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($puntero) |
        & $NodeExe $script $CaPostgres 2>$null
    $codigoNode = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    if ($codigoNode -eq 0 -and $salida -ceq 'CLAVE_COMPATIBLE') {
        $codigo = 0
        $resultado = 'CLAVE_COMPATIBLE'
    } elseif ($codigoNode -eq 1 -and $salida -ceq 'CLAVE_INCOMPATIBLE') {
        $codigo = 1
    }
} catch {
    $codigo = 2
    $resultado = 'CLAVE_INCOMPATIBLE'
} finally {
    if ($puntero -ne [IntPtr]::Zero) {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($puntero)
    }
    if ($null -ne $secreto) {
        $secreto.Dispose()
    }
    $OutputEncoding = $codificacionAnterior
}
Write-Output $resultado
exit $codigo

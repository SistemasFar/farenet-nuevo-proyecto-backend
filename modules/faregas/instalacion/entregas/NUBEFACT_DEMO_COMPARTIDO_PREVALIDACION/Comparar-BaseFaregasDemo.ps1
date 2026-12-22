param()
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$base = 'C:\FAREGAS\BACKEND'
$datos = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'MANIFIESTO.json') -Raw | ConvertFrom-Json
foreach ($item in $datos.archivos) {
    if ($item.ruta -notmatch '^(app\.js|config/[a-z-]+(?:\.config)?\.js|modules/faregas/(services|integrations)/[a-z-]+\.(service\.|policy\.|client\.|adapter\.)?js)$') {
        throw "Ruta inesperada en el inventario: $($item.ruta)"
    }
    $archivo = Join-Path $base $item.ruta
    $hash = $null
    if (Test-Path -LiteralPath $archivo -PathType Leaf) {
        $hash = (Get-FileHash -LiteralPath $archivo -Algorithm SHA256).Hash
    }
    [pscustomobject]@{
        Archivo = $item.ruta
        SHA256_AWS = $hash
        CoincideConLocal = [bool]($hash -and $hash -eq $item.sha256Local)
        CoincideConZipHistorico = [bool]($hash -and $hash -eq $item.sha256ZipBaseHistorico)
        CoincideConAWSConfirmado = $(if ($item.sha256AwsConfirmado) {$hash -eq $item.sha256AwsConfirmado} else {$null})
    }
}


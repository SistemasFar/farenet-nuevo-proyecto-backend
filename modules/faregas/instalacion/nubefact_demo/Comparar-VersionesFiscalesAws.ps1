[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$backend = 'C:\FAREGAS\BACKEND'
$rutas = @(
    'modules/faregas/services/faregas-nubefact-config.service.js',
    'modules/faregas/integrations/nubefact-faregas.client.js',
    'modules/faregas/routes/faregas.routes.js',
    'modules/faregas/routes/faregas-certificados.routes.js',
    'modules/faregas/services/faregas-documentos-electronicos.service.js',
    'modules/faregas/services/faregas-documento-tributario-policy.js',
    'services/integrations/nubefact.service.js',
    'cron_jobs.js'
)
$archivos = foreach ($ruta in $rutas) {
    $archivo = Join-Path $backend $ruta
    [pscustomobject]@{
        ruta = $ruta
        sha256 = if (Test-Path -LiteralPath $archivo -PathType Leaf) {
            (Get-FileHash -LiteralPath $archivo -Algorithm SHA256).Hash
        } else { $null }
    }
}
[pscustomobject]@{ archivos = @($archivos) } | ConvertTo-Json -Depth 3

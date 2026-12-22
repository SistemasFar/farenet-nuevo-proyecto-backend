#requires -Version 5.1
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$root = 'C:\FAREGAS'
$paths = @(
    'BACKEND\cron_jobs.js',
    'BACKEND\modules\faregas\controllers\faregas-certificados.controller.js',
    'BACKEND\modules\faregas\controllers\faregas-chips.controller.js',
    'BACKEND\modules\faregas\controllers\faregas-descuentos.controller.js',
    'BACKEND\modules\faregas\controllers\faregas-pagos.controller.js',
    'BACKEND\modules\faregas\services\faregas-certificados.service.js',
    'BACKEND\modules\faregas\services\faregas-chips.rules.js',
    'BACKEND\modules\faregas\services\faregas-chips.service.js',
    'BACKEND\modules\faregas\services\faregas-cuenta-bancaria.service.js',
    'BACKEND\modules\faregas\services\faregas-descuentos-impacto.service.js',
    'BACKEND\modules\faregas\services\faregas-descuentos.service.js',
    'BACKEND\modules\faregas\services\faregas-inventario-cantidad.service.js',
    'BACKEND\modules\faregas\services\faregas-notas-credito-worker.service.js',
    'BACKEND\modules\faregas\services\faregas-pagos.rules.js',
    'BACKEND\modules\faregas\services\faregas-pagos.service.js',
    'BACKEND\modules\faregas\services\faregas-venta-directa-canonica.service.js',
    'FRONTEND\index.html'
)
$huellasConfirmadas = @{
    'BACKEND\modules\faregas\controllers\faregas-pagos.controller.js' = '8158063F4B015F5B86370DBFCF9829AC3C35D3697F9BBAD8E693C9975E4EE690'
    'BACKEND\modules\faregas\services\faregas-pagos.service.js' = '8E100F59395A2F8B5D67DA608D5D7C229CEE74B6440358C1157DB9669CFC1EAB'
    'BACKEND\modules\faregas\services\faregas-notas-credito-worker.service.js' = '2BC83B0412E5961259681D0BC4C48CC0C8A8BA4FF483E3D9EE37C2ACDCE7E7A1'
    'FRONTEND\index.html' = '0B5B078B717806E39E2D77ED15814A140DC97F7014FE2D37FF2F002D66B5E852'
}
$directorio = Get-Item -LiteralPath $root
if (!$directorio.PSIsContainer -or ($directorio.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'RAIZ_FAREGAS_NO_VERIFICADA'
}
$archivos = foreach ($path in $paths) {
    $estado = 'NO_LEGIBLE'
    $sha = $null
    try {
        $entry = $directorio
        foreach ($part in ($path -split '\\')) {
            $entry = Get-Item -LiteralPath (Join-Path $entry.FullName $part) -ErrorAction Stop
            if ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'RUTA_REDIRECCIONADA' }
        }
        if ($entry.PSIsContainer) { throw 'RUTA_NO_VERIFICADA' }
        $sha = (Get-FileHash -LiteralPath $entry.FullName -Algorithm SHA256).Hash
        $estado = if (!$huellasConfirmadas.ContainsKey($path)) { 'CAPTURADA' }
            elseif ($sha -eq $huellasConfirmadas[$path]) { 'BASE_CONOCIDA' }
            else { 'HUELLA_DIFERENTE' }
    } catch {}
    [ordered]@{ ruta = $path; estado = $estado; sha256 = $sha }
}
[ordered]@{ archivos = @($archivos) } | ConvertTo-Json -Depth 4


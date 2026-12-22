#requires -Version 5.1
$ErrorActionPreference='Stop'
$root='C:\FAREGAS'
$paths=@(
 'BACKEND\modules\faregas\controllers\faregas-pagos.controller.js',
 'BACKEND\modules\faregas\routes\faregas-certificados.routes.js',
 'BACKEND\modules\faregas\services\faregas-pagos.service.js',
 'BACKEND\modules\faregas\services\faregas-caja.service.js',
 'BACKEND\modules\faregas\services\faregas-caja-resumen.service.js',
 'BACKEND\modules\faregas\services\faregas-dashboard.service.js',
 'BACKEND\modules\faregas\services\faregas-reporte-financiero.service.js',
 'FRONTEND\index.html'
)
function Ruta-Propia([string]$ruta){
    $f=Join-Path $root $ruta
    $cur=$f
    while($cur -and $cur.Length -ge $root.Length){
        $item=Get-Item -LiteralPath $cur -Force -ErrorAction SilentlyContinue
        if($item -and ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){return $null}
        if($cur -ieq $root){return $f}
        $cur=Split-Path -Parent $cur
    }
}
$fr=Ruta-Propia 'FRONTEND\assets'
if($fr -and (Test-Path -LiteralPath $fr -PathType Container)){
    $paths+=@(Get-ChildItem -LiteralPath $fr -File -Filter '*.js' |
        Where-Object {$_.Name -match '^(index|NuevoCertificadoView|PagoStep|faregas-pagos\.api)-[A-Za-z0-9_-]+\.js$'} |
        ForEach-Object {'FRONTEND\assets\'+$_.Name})
}
@(
    foreach($r in $paths){
        $f=Ruta-Propia $r
        [ordered]@{ruta=$r; sha256=if($f -and (Test-Path -LiteralPath $f -PathType Leaf)){(Get-FileHash -LiteralPath $f -Algorithm SHA256).Hash}}
    }
) | ConvertTo-Json -Depth 4

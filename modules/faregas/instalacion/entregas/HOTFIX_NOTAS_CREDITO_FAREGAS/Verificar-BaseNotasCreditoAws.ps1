#requires -Version 5.1
$ErrorActionPreference='Stop'
$base='C:\FAREGAS\BACKEND\modules\faregas\services'
@('faregas-solicitudes-operacion.service.js','faregas-autorizacion-fiscal.service.js','faregas-notas-credito-worker.service.js') |
 ForEach-Object {
   $p=Join-Path $base $_
   [pscustomobject]@{ruta=$p;sha256=(Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash}
 } | ConvertTo-Json

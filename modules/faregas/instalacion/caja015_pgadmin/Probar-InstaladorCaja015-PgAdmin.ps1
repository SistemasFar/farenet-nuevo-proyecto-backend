[CmdletBinding()]
param([string]$Instalador)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (!$Instalador) { $Instalador = Join-Path $PSScriptRoot 'Instalar-FaregasCaja015-PgAdmin.ps1' }

# 1. Confirmar AST limpio y ausencia total de psql.exe / pg_dump.exe / faregas_dba
$rawInstaller = Get-Content -LiteralPath $Instalador -Raw -Encoding UTF8
if ($rawInstaller -match '(?i)psql\.exe|pg_dump\.exe|faregas_dba|DbaServicio') {
    throw 'El instalador adaptado todavía referencia psql.exe, pg_dump.exe o faregas_dba.'
}

$source = $null
$errors = $null
$ast = [Management.Automation.Language.Parser]::ParseFile($Instalador, [ref]$source, [ref]$errors)
if ($errors.Count) { throw ($errors.Message -join '; ') }
$functions = $ast.FindAll({
    param($n)
    $n -is [Management.Automation.Language.FunctionDefinitionAst]
}, $false)
. ([scriptblock]::Create(($functions.Extent.Text -join [Environment]::NewLine)))

function Assert-Throws([scriptblock]$Action,[string]$Message) {
    try {
        & $Action
    } catch {
        if ($_.Exception.Message -like $Message) { return }
        throw
    }
    throw "Se esperaba rechazo: $Message"
}

$objetosEsperados015 = @(
    'fg_pago_caja',
    'fg_pago_caja_corte',
    'fg_pago_confirmacion',
    'fg_pago_confirmacion_solicitud',
    'fg_pago_devolucion',
    'fg_pago_devolucion_detalle',
    'fg_pago_historico_pendiente',
    'fg_pago_preparacion'
)

$root = Join-Path ([IO.Path]::GetTempPath()) ('fg-pgadmin-qa-' + [guid]::NewGuid().ToString('N'))
try {
    $backend = Join-Path $root 'back'
    $frontend = Join-Path $root 'front'
    $run = Join-Path $root 'respaldo'
    $pkg = Join-Path $root 'paquete'
    $releaseManifestSha = 'QA-015-PGADMIN'
    $null = New-Item -ItemType Directory -Path $backend,$frontend,$pkg
    Set-Content -LiteralPath (Join-Path $backend 'pagos.js') -Value 'viejo'
    Set-Content -LiteralPath (Join-Path $frontend 'index.html') -Value 'anterior'
    Set-Content -LiteralPath (Join-Path $pkg 'pagos.js') -Value 'nuevo'
    Set-Content -LiteralPath (Join-Path $pkg 'caja.js') -Value 'nuevo archivo'
    Set-Content -LiteralPath (Join-Path $pkg 'index.html') -Value 'nuevo index'

    $previo = Get-ShaOrEmpty (Join-Path $backend 'pagos.js')
    $indexAnterior = Get-ShaOrEmpty (Join-Path $frontend 'index.html')
    $manifest = @{
        backend = @(
            @{ ruta='pagos.js'; base=$previo; sha256=(Get-ShaOrEmpty (Join-Path $pkg 'pagos.js')) }
            @{ ruta='caja.js'; base=''; sha256=(Get-ShaOrEmpty (Join-Path $pkg 'caja.js')) }
        )
        frontend = @(@{ ruta='index.html'; sha256=(Get-ShaOrEmpty (Join-Path $pkg 'index.html')) })
        indexAnterior = $indexAnterior
        compatibilidadBackend = @()
        compatibilidadFrontend = @(@{ ruta='index.html'; sha256=$indexAnterior })
    }

    # 2. Seguridad de rutas y bases
    Assert-Throws { Resolve-SafePath $backend '../fuera.js' } '*Ruta relativa incorrecta*'
    Assert-Base
    Set-Content -LiteralPath (Join-Path $backend 'caja.js') -Value 'version desconocida'
    Assert-Throws { Assert-Base } '*BASE_NO_COINCIDE*'
    Remove-Item -LiteralPath (Join-Path $backend 'caja.js') -Force

    # 3. Validación estricta del comprobante de Fase A + cruce con sonda en vivo
    $huellaValida = 'A' * 64
    $ahoraUtc = [datetime]::UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'")
    $recOkPath = Join-Path $root 'comprobante-ok.json'
    $recBadPath = Join-Path $root 'comprobante-bad.json'
    $recOldPath = Join-Path $root 'comprobante-vencido.json'
    $recBase = @{
        formato = 'FAREGAS_CAJA015_COMPROBANTE_FASE_A_V1'
        estado_global = 'FASE_A_VERIFICADA'
        base_datos = 'inspeccion'
        version_pg_num = 170009
        banco_013_ok = $true
        objetos_015_presentes = 8
        objetos_015 = $objetosEsperados015
        propietarios_no_app_ok = $true
        corte_unico_ok = $true
        comentario_vista_caja = 'FAREGAS_CAJA015_CONFIRMADA_20261202'
        comentario_vista_historicos = 'FAREGAS_CAJA015_HISTORICOS_20261202'
        permiso_devolucion_activo = $true
        acl_app_user_ok = $true
        generado_en_utc = $ahoraUtc
        huella_estructural_sha256 = $huellaValida
    }
    ($recBase | ConvertTo-Json -Depth 4) | Set-Content -LiteralPath $recOkPath -Encoding UTF8

    # Rechazo sin comprobante
    Assert-Throws { Assert-FaseAConfirmada '' 24 $true } '*FASE_A_SIN_EVIDENCIA*'

    # Rechazo cuando estado_global != FASE_A_VERIFICADA
    $recBad = $recBase.Clone(); $recBad.estado_global = 'FASE_A_INCOMPLETA_BLOQUEAR_FASE_B'
    ($recBad | ConvertTo-Json -Depth 4) | Set-Content -LiteralPath $recBadPath -Encoding UTF8
    Assert-Throws { Read-ComprobanteFaseA $recBadPath 24 } '*FASE_A_NO_VERIFICADA*'

    # Rechazo cuando comprobante vencido (> 24h)
    $recOld = $recBase.Clone(); $recOld.generado_en_utc = [datetime]::UtcNow.AddHours(-30).ToString("yyyy-MM-dd'T'HH:mm:ss'Z'")
    ($recOld | ConvertTo-Json -Depth 4) | Set-Content -LiteralPath $recOldPath -Encoding UTF8
    Assert-Throws { Read-ComprobanteFaseA $recOldPath 24 } '*COMPROBANTE_FASE_A_VENCIDO*'

    # Cruce con sonda en vivo simulada (detecta desfase estructural!)
    $script:huellaVivaSimulada = 'B' * 64
    function Invoke-SondaFaseAEnVivo([psobject]$Comprobante) {
        if ($script:huellaVivaSimulada -ne $Comprobante.huella_estructural_sha256) {
            throw "SONDA_FASE_A_DESFASE | vivo=$($script:huellaVivaSimulada) vs pgAdmin=$($Comprobante.huella_estructural_sha256)"
        }
        return [pscustomobject]@{ ok = $true; huella_estructural_sha256 = $script:huellaVivaSimulada }
    }
    Assert-Throws { Assert-FaseAConfirmada $recOkPath 24 $false } '*SONDA_FASE_A_DESFASE*'

    $script:huellaVivaSimulada = $huellaValida
    $resFaseA = Assert-FaseAConfirmada $recOkPath 24 $false
    if ($resFaseA.modo -ne 'COMPROBANTE_Y_SONDA_VIVA') { throw 'Modo de validación Fase A inesperado.' }

    # 4. Respaldo, copia atómica, PID exclusivo 3001 y reversión
    Save-Deployment $run $recOkPath
    if (!(Test-Path -LiteralPath (Join-Path $run 'comprobante-faseA.json'))) { throw 'No respaldó el comprobante Fase A.' }
    foreach ($entry in $manifest.backend) {
        Copy-Checked (Join-Path $pkg $entry.ruta) (Join-Path $backend $entry.ruta) $entry.sha256
    }
    Copy-Checked (Join-Path $pkg 'index.html') (Join-Path $frontend 'index.html') $manifest.frontend[0].sha256

    $script:pidPrueba = 688
    $script:comandoPrueba = 'node C:\FARECOM\BACKEND\app.js'
    function Get-NetTCPConnection { param($State) [pscustomobject]@{ LocalPort=3001; OwningProcess=$script:pidPrueba } }
    function Get-CimInstance {
        param($class,$Filter)
        [pscustomobject]@{ Name='node.exe'; ExecutablePath='C:\runtime\node.exe'; CommandLine=$script:comandoPrueba;
            ProcessId=$script:pidPrueba; ParentProcessId=1234; CreationDate=[datetime]'2026-01-01' }
    }
    Assert-Throws { Resolve-ExclusiveListener } '*no demuestra ejecutar*'
    $script:comandoPrueba = 'node "C:/FAREGAS/BACKEND/app.js"'
    if ((Resolve-ExclusiveListener).ProcessId -ne $script:pidPrueba) { throw 'No reconoció el Node exclusivo de FAREGAS.' }

    $script:arranques = 0
    function Stop-ExclusiveListener {}
    function Start-ExclusiveBackend { $script:arranques++ }
    Set-Content -LiteralPath (Join-Path $backend 'caja.js') -Value 'cambio externo no autorizado'
    Assert-Throws { Restore-Deployment $run } '*cambios externos*'
    if ($script:arranques -ne 0) { throw 'La reversión avanzó ante cambio externo.' }
    Copy-Checked (Join-Path $pkg 'caja.js') (Join-Path $backend 'caja.js') $manifest.backend[1].sha256
    Restore-Deployment $run
    Assert-Base
    if ($script:arranques -ne 1) { throw 'Faltó relanzamiento exclusivo simulado en reversión.' }

    Write-Host 'QA PgAdmin OK: sin psql/pg_dump/faregas_dba; rutas, hashes base, comprobante Fase A + cruce sonda viva, respaldo, PID 3001 exclusivo y reversión aprobados.'
} finally {
    if (Test-Path -LiteralPath $root) { Remove-Item -LiteralPath $root -Recurse -Force }
}

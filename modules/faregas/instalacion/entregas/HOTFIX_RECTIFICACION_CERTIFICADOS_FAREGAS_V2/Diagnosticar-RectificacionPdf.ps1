#requires -Version 5.1
[CmdletBinding()]
param([string]$Referencia = '6e2d8f29-e8e6-459b-822b-080bb58b51b2')
$ErrorActionPreference = 'Stop'
if ($Referencia -notmatch '^[0-9a-f-]{36}$') { throw 'REFERENCIA_INVALIDA' }
$backend = 'C:\FAREGAS\BACKEND'
$perfil = 'C:\FAREGAS\CONFIG\prevalidacion.env'
$logs = 'C:\FAREGAS\LOGS'
$own = @(Get-NetTCPConnection -LocalPort 3001 -State Listen | Select-Object -ExpandProperty OwningProcess -Unique)
if ($own.Count -ne 1) { throw 'NODE_FAREGAS_NO_INEQUIVOCO' }
$p = Get-CimInstance Win32_Process -Filter "ProcessId = $($own[0])"
if ($p.Name -ine 'node.exe') { throw 'PUERTO_3001_NO_ES_NODE' }
$owner = Invoke-CimMethod -InputObject $p -MethodName GetOwner
[pscustomobject]@{Pid3001=$own[0]; Nodo=$p.Name; CuentaNodo=($owner.Domain + '\' + $owner.User);
    RutaBackendVisible=($p.CommandLine -match '(?i)C:\\FAREGAS\\BACKEND\\');
    PerfilExiste=(Test-Path -LiteralPath $perfil -PathType Leaf)}
$flags = @{}
if (Test-Path -LiteralPath $perfil -PathType Leaf) {
    Get-Content -LiteralPath $perfil | ForEach-Object {
        if ($_ -match '^\s*(?:export\s+)?(CHROME_BIN|PUPPETEER_EXECUTABLE_PATH|FAREGAS_RECTIFICACION_PDF_PATH)\s*=\s*(.*)$') {
            $flags[$Matches[1]] = $Matches[2].Trim().Trim('"').Trim("'")
        }
    }
}
$carpeta = $flags['FAREGAS_RECTIFICACION_PDF_PATH']
if (!$carpeta) { $carpeta = Join-Path $backend 'uploads\faregas\certificados-versiones' }
elseif (![IO.Path]::IsPathRooted($carpeta)) { $carpeta = Join-Path $backend $carpeta }
$carpeta = [IO.Path]::GetFullPath($carpeta)
if (!$carpeta.StartsWith('C:\FAREGAS\', [StringComparison]::OrdinalIgnoreCase)) {
    'Destino configurado fuera de C:\FAREGAS: se omitió su inspección'
} else {
    foreach ($ruta in $carpeta,(Join-Path $carpeta '13')) {
        $item = Get-Item -LiteralPath $ruta -Force -ErrorAction SilentlyContinue
        $acl = if ($item -and -not ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            Get-Acl -LiteralPath $ruta -ErrorAction SilentlyContinue
        }
        [pscustomobject]@{Ruta=$ruta; Existe=[bool]$item; EsDirectorio=[bool]($item -and $item.PSIsContainer);
            ACL_Visible=[bool]$acl}
        if ($acl) { $acl.Access | Select-Object IdentityReference,FileSystemRights,AccessControlType,IsInherited }
    }
}
$browserPaths = @(
    'C:\Program Files\Google\Chrome\Application\chrome.exe',
    'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
    'C:\Program Files\Microsoft\Edge\Application\msedge.exe'
)
foreach ($browser in $browserPaths) {
    $bin = Get-Item -LiteralPath $browser -ErrorAction SilentlyContinue
    [pscustomobject]@{Motor=(Split-Path -Leaf $browser); Detectado=[bool]$bin; Version=if ($bin) {$bin.VersionInfo.FileVersion}}
}
'CHROME_BIN','PUPPETEER_EXECUTABLE_PATH' | ForEach-Object {
    [pscustomobject]@{Variable=$_; DefinidaEnPerfil=($flags.ContainsKey($_) -and [bool]$flags[$_])}
}
Get-PSDrive -Name C | Select-Object Name,Free
Get-ChildItem -LiteralPath $logs -File -ErrorAction Stop |
    Where-Object { $_.Extension -in '.log','.txt','.err','.out' -and -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) } |
    Select-String -SimpleMatch -Pattern $Referencia -Context 15,12 |
    ForEach-Object {
        $bloque = @($_.Context.PreContext) + @($_.Line) + @($_.Context.PostContext)
        [pscustomobject]@{Archivo=(Split-Path -Leaf $_.Path); Linea=$_.LineNumber; Referencia=$Referencia;
            Indicadores=(([regex]::Matches(($bloque -join ' '), '\b(?:EACCES|EPERM|ENOENT|EEXIST|ENOSPC|ENAMETOOLONG|PDF_INVALIDO|MOTOR_PDF_NO_DISPONIBLE|ERROR_GENERACION_PDF|preparar_destino|renderizar|validar_resultado|persistir)\b') |
                ForEach-Object Value | Sort-Object -Unique) -join ', ')}
    }

[CmdletBinding()]
param([ValidateRange(1,2147483647)][int]$PidEsperado = 5724)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$propietarios = @(Get-NetTCPConnection -LocalPort 3001 -State Listen |
    Select-Object -ExpandProperty OwningProcess -Unique)
if ($propietarios.Count -ne 1 -or $propietarios[0] -ne $PidEsperado) {
    throw 'El proceso que escucha en el puerto 3001 cambió o no es único. No se detuvo ningún proceso.'
}
$proceso = Get-CimInstance Win32_Process -Filter ("ProcessId={0}" -f $PidEsperado)
if (!$proceso -or $proceso.Name -ne 'node.exe') {
    throw 'El propietario del puerto 3001 no se identifica como Node.js.'
}
$marcaApp = '(?i)(?:^|[\s"])(?:C:[/\\]FAREGAS[/\\]BACKEND[/\\]app\.js)(?=$|[\s"])'
$marcaLauncher = '(?i)(?:^|\s)-File\s+"?C:[/\\]FAREGAS[/\\]INSTALL[/\\]iniciar-faregas\.ps1(?=$|[\s"])'
if ($proceso.CommandLine -notmatch $marcaApp) {
    $padre = Get-CimInstance Win32_Process -Filter ("ProcessId={0}" -f $proceso.ParentProcessId)
    if (!$padre -or $padre.CommandLine -notmatch $marcaLauncher -or
        $proceso.CommandLine -notmatch '(?i)(?:^|\s)"?(?:\.[/\\])?app\.js"?\s*$') {
        throw 'No se pudo demostrar que el proceso carga exclusivamente el backend FAREGAS.'
    }
}
[pscustomobject]@{
    FAREGAS = 'Identidad verificada'
    PID = $PidEsperado
    Puerto = 3001
    Cambio = 'BLOQUEADO HASTA VERIFICAR INSPECCION'
}
Write-Output 'Ejecutar Prevalidar-DemoCompartido.sql con el rol efectivo de FAREGAS. Conservar activo el proceso actual.'

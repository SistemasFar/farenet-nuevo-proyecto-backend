# FAREGAS · Correlativos final: instalación en AWS

Paquete incremental sobre lo instalado hoy en el servidor: Correcciones Integrales R2 (con SQL 016 y 017) y Excel Responsive.
También acepta Unificación visual si ya se hubiera instalado.

- No trae migraciones ni SQL de escritura. Las consultas son de solo lectura (transacción READ ONLY) con la cuenta de la aplicación.
- Cambia 6 archivos del backend y agrega 2. Detiene e inicia solo el Node de FAREGAS (puerto 3001); unos segundos.
- Copia el frontend a una carpeta nueva (`C:\FAREGAS\FRONTEND\assets\fg-correlativos-final-v1`) y al final cambia `index.html`.
- No toca IIS, FARENET, FARECOM, NubeFact, la configuración, la instancia EC2 ni tablas ajenas a FAREGAS.
- El frontend incluye la Unificación visual (las pantallas de correlativos están construidas sobre ella). No instale aparte el ZIP de Unificación visual.

Abra Windows PowerShell 5.1 como administrador en el servidor, con FAREGAS funcionando.

## 1. Copiar y comprobar el ZIP

Copie `FAREGAS_CORRELATIVOS_FINAL.zip` y `FAREGAS_CORRELATIVOS_FINAL.zip.sha256` a `C:\FAREGAS\INSTALL`.

```powershell
$install = 'C:\FAREGAS\INSTALL'
$zip = Join-Path $install 'FAREGAS_CORRELATIVOS_FINAL.zip'
$origen = Join-Path $install 'CORRELATIVOS_FINAL'
$sha = ((Get-Content -LiteralPath "$zip.sha256" -Raw).Trim() -split '\s+')[0]
if ($sha -cnotmatch '^[0-9A-F]{64}$' -or (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -cne $sha) { throw 'ZIP_NO_COINCIDE' }
if (Test-Path -LiteralPath $origen) { throw 'USE_UNA_CARPETA_NUEVA' }
Expand-Archive -LiteralPath $zip -DestinationPath $origen
Set-Location -LiteralPath $origen
```

## 2. Prevalidar (solo lectura)

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Administrar-CorrelativosFinal.ps1 -Accion Prevalidar
```

Debe terminar en `PREVALIDACION_APROBADA`. Comprueba el paquete, que los 6 archivos instalados sean exactamente los conocidos,
que `index.html` sea Excel Responsive (o Unificación visual), que las tablas y funciones de las migraciones 016 y 017 existan,
y muestra Taller GNV / Taller GLP con su DG (`TALLER_GNV_DG22_GLP_DG41=OK`) y el modo de cada sede.

Si responde `VERSION_INSTALADA_NO_RECONOCIDA`, `BASE_DISTINTA` o `ESQUEMA_016_017=INCOMPLETO`, no cambió nada: no fuerce la instalación y envíe la salida.

## 3. Diagnóstico del 409 (solo lectura, recomendado antes de instalar)

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Administrar-CorrelativosFinal.ps1 -Accion Diagnosticar
```

Muestra, por sede, si el 409 venía de una sede sin activar con su rango mixto cerrado y recepciones por tipo vigentes; los
borradores cobrados sin número; y cuántas veces aparece cada código de error en `C:\FAREGAS\LOGS` (solo conteos). Guarde la salida.

## 4. Instalar

```powershell
$id = Get-Date -Format 'yyyyMMdd-HHmmss'
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Administrar-CorrelativosFinal.ps1 -Accion Instalar -Id $id -Autorizacion AUTORIZO_FAREGAS_CORRELATIVOS_FINAL
```

Debe terminar en `INSTALACION_APROBADA`. Anote el identificador: hace falta para revertir. El respaldo queda en
`C:\FAREGAS\INSTALL\CORRELATIVOS_FINAL_RESPALDOS\<identificador>`. Si algo falla, el instalador repone solo la versión
anterior y responde `INSTALACION_FALLO; VERSION_ANTERIOR_RESTAURADA_Y_EN_MARCHA`.

## 5. Verificar

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Administrar-CorrelativosFinal.ps1 -Accion Verificar
```

Debe responder `FAREGAS_CORRELATIVOS_FINAL_VERIFICADO`. Quienes tengan FAREGAS abierto ven el cambio al recargar (F5).

Revisión manual (5 minutos): Configuración > Correlativos muestra solo Disponibilidad y Recepciones; una recepción sin uso se
puede editar (número inicial, final y stickers); una emisión de Taller GLP toma DG-41 y una de Taller GNV, DG-22.

## 6. Simular el reinicio de correlativos (solo lectura; no ejecuta nada)

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Administrar-CorrelativosFinal.ps1 -Accion SimularReinicio
```

Lista los rangos que se cerrarían y archivarían, los saldos que quedarían en cero y los bloqueos (reservas o cobros sin emitir).
El reinicio real se hace después, solo con autorización escrita, siguiendo `DOCUMENTOS\PROCEDIMIENTO_REINICIO_CONTROLADO_CORRELATIVOS.md`.

## 7. Revertir (si hiciera falta)

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Administrar-CorrelativosFinal.ps1 -Accion Revertir -Id PONGA_AQUI_EL_IDENTIFICADOR -Autorizacion AUTORIZO_FAREGAS_CORRELATIVOS_FINAL
```

Debe responder `REVERSION_APROBADA`. Repone los 6 archivos y el índice del respaldo, retira los 2 archivos nuevos y reinicia solo
el Node de FAREGAS. No toca la base: la versión anterior funciona con los datos que deje la nueva (sedes activadas, recepciones
editadas). Si el índice cambió después de instalar (otro parche), responde `REVERSION_NO_SEGURA` y no toca nada.

# Instalación en AWS, paso a paso

Este ZIP reemplaza al entregado antes con el mismo nombre. El paso 1 solo acepta el nuevo.

No hace falta activar ninguna sede. Todas podrán rectificar y vender duplicados con el rango que usan hoy.

Hazlo cuando nadie esté cobrando ni emitiendo. Copia `FAREGAS_CORRECCIONES_INTEGRALES.zip` al Escritorio del servidor y abre PowerShell como administrador. Usa la misma ventana para todos los pasos.

La instancia no se reinicia. No se toca IIS, FARENET, FARECOM, NubeFact ni la configuración.

## 1. Descomprimir y comprobar

No cambia nada instalado.

```powershell
$ErrorActionPreference = 'Stop'
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
$zip = Join-Path ([Environment]::GetFolderPath('Desktop')) 'FAREGAS_CORRECCIONES_INTEGRALES.zip'
if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne '6DB2B7D7771252575127273A09EDD15F817CBE734F09F6637C600248768A54D6') { throw 'ZIP_NO_RECONOCIDO' }
$carpeta = 'C:\FAREGAS\INSTALL\CORRECCIONES_INTEGRALES'
if (Test-Path -LiteralPath $carpeta) { throw 'LA_CARPETA_YA_EXISTE' }
Expand-Archive -LiteralPath $zip -DestinationPath $carpeta
& "$carpeta\Administrar-Integral.ps1" -Accion Prevalidar
```

Debe terminar en `PREVALIDACION_APROBADA 23/23 archivos. Falta el SQL 017`. Si aparece `NO_COINCIDE` u otro error, no continúes y envíame la salida.

## 2. SQL 017

Lo ejecuta el DBA con la cuenta `fareserver`, en una ventana que pide la contraseña. No se guarda ni se muestra. Primero valida en solo lectura y luego pide escribir `MIGRAR 017`.

```powershell
& 'C:\FAREGAS\INSTALL\CORRECCIONES_INTEGRALES\Administrar-Integral.ps1' -Accion MigrarSQL
```

La validación debe mostrar 13 controles en OK y la verificación 10. Debe terminar en `SQL_017_TERMINADO`. Solo cambia tablas `fg_` de FAREGAS. La 016 no se vuelve a ejecutar. La versión actual sigue funcionando con este SQL, así que el paso 3 puede hacerse después.

## 3. Instalar

Respalda solo los archivos que cambia, detiene solo el Node de FAREGAS, instala, inicia la tarea `FAREGAS-Prevalidacion` y espera la respuesta 200. Si algo falla, restaura la versión anterior y la vuelve a iniciar.

```powershell
$id = 'INTEGRAL-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
$id
& 'C:\FAREGAS\INSTALL\CORRECCIONES_INTEGRALES\Administrar-Integral.ps1' -Accion Instalar -Id $id -Autorizacion AUTORIZO_CORRECCIONES_INTEGRALES
```

Anota el `$id`. Debe terminar en `INSTALACION_APROBADA 23/23`.

## 4. Verificar

```powershell
& 'C:\FAREGAS\INSTALL\CORRECCIONES_INTEGRALES\Administrar-Integral.ps1' -Accion Verificar
```

Debe terminar en `CORRECCIONES_INTEGRALES_VERIFICADAS 23/23. Salud 200.` Luego recarga FAREGAS con Ctrl+F5.

## 5. Revisar en pantalla

1. Configuración > Correlativos > Recepciones: el rango 451-500 de SURCO tiene la papelera, con las opciones Anular y Archivar. Requiere el permiso "Correlativos: cerrar, anular y archivar rangos".
2. Inventario > Ingresar productos > Ingresar rango consecutivo: acepta hasta 40 dígitos. Este método solo aparece en los tipos de chip que ya lo tenían autorizado.
3. Reportes financieros > Documentos emitidos extendido: la hoja Consolidado_Datos tiene 11 columnas más al final.
4. Configuración > Correlativos > Material por conciliar: aparece vacío hasta la primera rectificación o duplicado.
5. La primera rectificación real: el certificado recibe el siguiente número de la sede y el anterior figura como anulado por reemplazo.

## Si algo falla

Lo que corresponde depende de si ya hay certificados reemplazados. `Verificar` lo muestra en la línea `REEMPLAZOS=`.

| Situación | Qué hacer |
|---|---|
| Falla durante `Instalar` | Nada: restaura solo la versión anterior y la inicia. Envíame la salida. |
| `REEMPLAZOS=0` y hay que volver atrás | Usar `Revertir`. |
| `REEMPLAZOS` mayor que 0 | No se puede volver atrás. Usar `Recuperar`. |

### Recuperar, hacia adelante

Sirve cuando FAREGAS no arranca o hay archivos dañados o borrados. Repone los archivos de esta misma versión, inicia FAREGAS y comprueba la respuesta 200. No toca la base: conserva certificados, números, movimientos y cobros. Lo que había se guarda aparte.

```powershell
$id = 'RECUPERAR-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
& 'C:\FAREGAS\INSTALL\CORRECCIONES_INTEGRALES\Administrar-Integral.ps1' -Accion Recuperar -Id $id -Autorizacion AUTORIZO_CORRECCIONES_INTEGRALES
```

Debe terminar en `RECUPERACION_APROBADA`. Si el problema no es de archivos sino de funcionamiento:

1. No rectifiquen ni vendan duplicados hasta corregirlo. Cobrar y emitir puede seguir.
2. No restaures copias antiguas de la base ni cambies números a mano. Se perdería la relación entre el certificado anterior y el nuevo.
3. Envíame el mensaje y el número del certificado. La corrección se entrega como un cambio pequeño sobre esta versión.

### Revertir, solo si aún no se usó

```powershell
& 'C:\FAREGAS\INSTALL\CORRECCIONES_INTEGRALES\Administrar-Integral.ps1' -Accion Revertir -Id 'PEGAR_AQUI_EL_ID_ANOTADO' -Autorizacion AUTORIZO_CORRECCIONES_INTEGRALES
```

Con un solo certificado reemplazado o un duplicado en curso, se detiene sin cambiar nada. No hay opción para forzarlo.

El SQL 017 puede quedarse: la versión anterior funciona con él, y la base sigue impidiendo reutilizar un número reemplazado. Quitarlo exige haber revertido antes y que no se haya usado:

```powershell
& 'C:\FAREGAS\INSTALL\CORRECCIONES_INTEGRALES\Administrar-Integral.ps1' -Accion RevertirSQL
```

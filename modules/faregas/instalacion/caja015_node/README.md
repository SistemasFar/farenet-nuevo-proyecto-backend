# FAREGAS Caja 015 · instalación de aplicación

El ZIP mantiene byte por byte el backend y el frontend del paquete v2. Incluye exclusivamente la instalación de aplicación y una sonda Node.js. No contiene la migración de PostgreSQL ni un método para repetirla.

## Prevalidación

Compare la huella externa SHA-256 publicada antes de extraer el ZIP en `C:/FAREGAS/INSTALL/CAJA015_FINAL`. El instalador verifica el manifiesto interno y la base esperada de AWS. La sonda usa Node.js, `pg`, `dotenv` y `C:/FAREGAS/CONFIG/prevalidacion.env` de FAREGAS. La conexión debe ser `faregas_app_user` hacia `inspeccion` en PostgreSQL 17 por TLS validado. Use una CA RDS confiable presente en el perfil, en `PGSSLROOTCERT`, en la confianza del runtime o indicada con `-CaPostgres` (en los comandos, `$ca` es la ruta del archivo PEM oficial ya validado). La sonda sólo ejecuta consultas de lectura y exige resultados compatibles con 013 y 015.

```powershell
Set-Location 'C:/FAREGAS/INSTALL/CAJA015_FINAL'
.\Instalar-FaregasCaja015.ps1 -Accion Prevalidar -Sha256Arranque $env:FAREGAS_SHA256_ARRANQUE_APROBADO -CaPostgres $ca
```

Si el rol carece de lectura directa del corte de caja, como contempla 015, la sonda verifica su estructura, restricciones y la vista consumida por el rol. La comprobación del contenido de la fila corresponde a la evidencia DBA existente de Fase A. La sonda no amplía privilegios.

## Instalación expresamente autorizada

La opción `-AutorizarSinRespaldoPostgreSQL` acepta expresamente continuar sin un respaldo nuevo de PostgreSQL y el riesgo de no disponer de una recuperación completa. El instalador muestra el aviso y registra la autorización en `autorizacion-sin-respaldo-postgresql.json`, dentro de la carpeta del respaldo de archivos. Ese registro documenta la decisión operativa. La reversión de archivos conserva 015 y la evidencia contable.

El instalador exige autorización de instalación y reinicio exclusivo, además de la huella aprobada de `iniciar-faregas.ps1`. Valida la base de código y vuelve a consultar el contrato antes del respaldo automático de archivos. Sólo interviene el Node que posee el puerto 3001 y cuya identidad demuestra pertenencia exclusiva a FAREGAS. Tampoco cambia la configuración de NubeFact, perfiles, series ni correlativos.

```powershell
.\Instalar-FaregasCaja015.ps1 -Accion Instalar -AutorizarInstalacion -AutorizarReinicioFaregas -Sha256Arranque $env:FAREGAS_SHA256_ARRANQUE_APROBADO -AutorizarSinRespaldoPostgreSQL -CaPostgres $ca
```

## Reversión

Respete la ventana autorizada y use el identificador de respaldo emitido por el instalador. Se recuperan los archivos verificados. PostgreSQL y la evidencia de caja se conservan. Si hubo operación de caja después del corte, mantenga la aplicación operativa en pausa hasta reconciliar el movimiento antes de reabrir con el backend anterior.

```powershell
.\Instalar-FaregasCaja015.ps1 -Accion Revertir -AutorizarInstalacion -AutorizarReinicioFaregas -IdRespaldo '<id>' -Sha256Arranque $env:FAREGAS_SHA256_ARRANQUE_APROBADO
```

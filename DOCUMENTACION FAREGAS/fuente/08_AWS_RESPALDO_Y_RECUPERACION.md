# AWS, respaldos y recuperación

## Qué hay en AWS

| Pieza | Dónde |
|---|---|
| Servidor | EC2 con Windows. FAREGAS ocupa `C:\FAREGAS`: `BACKEND`, `FRONTEND` e `INSTALL` |
| Backend | Node en el puerto 3001 |
| Frontend | Carpeta por versión dentro de `FRONTEND\assets`, que indica `index.html` |
| Base | RDS PostgreSQL 17.9, base `inspeccion`, compartida con FARENET |

En el mismo servidor funcionan FARENET, FARECOM e IIS. **Un despliegue de FAREGAS no debe tocarlos.**

## Instalar una versión

Se entrega un ZIP hecho desde estos repositorios, con solo los archivos que cambian. Contiene `INSTALACION.txt`, el instalador de PowerShell, `MANIFIESTO.json` y las huellas de cada archivo.

1. Compare la huella del ZIP con la entregada: `(Get-FileHash .\paquete.zip -Algorithm SHA256).Hash`.
2. Respalde la base si hay migración.
3. Ejecute el SQL en este orden: `_previa` (ninguna fila debe decir BLOQUEA), migración, `_verificacion` (todo OK). Los paquetes de la 021, la 022 y la 023 lo hacen solos, con respaldo de las tablas que tocan: `-Accion PrevalidarBase`, `-Accion MigrarBase` y `-Accion VerificarBase`.
4. `-Accion Prevalidar`. Comprueba que el servidor tiene la versión esperada. No cambia nada.
5. `-Accion Instalar`. Respalda, copia, reinicia solo el Node de FAREGAS y comprueba. Si falla, restaura.
6. `-Accion Verificar` y prueba en el navegador con Ctrl+F5.

Los pasos 2 y 3 solo se hacen si el paquete trae SQL. Primero va la base y después el código. Cada instalador exige la versión exacta anterior, así que no se saltan entregas ni se repiten las antiguas. Los que ya se usaron están en `modules/faregas/instalacion/entregas/`, como registro.

### Próxima entrega: correcciones integrales

En AWS están `FAREGAS_REDISENO_VISUAL_FINAL` y `FAREGAS_DUENO_SOLO_NOMBRE_FINAL`, según la instalación `20261228-165445`. El paquete siguiente es `FAREGAS_CORRECCIONES_INTEGRALES_FINAL_20261228` y solo acepta esa versión. No trae migraciones.

```
.\Administrar-Actualizacion.ps1 -Accion Prevalidar
$id = Get-Date -Format yyyyMMdd-HHmmss
.\Administrar-Actualizacion.ps1 -Accion Instalar -Id $id -Autorizacion AUTORIZO_FAREGAS_CORRECCIONES
.\Administrar-Actualizacion.ps1 -Accion Verificar
```

`-Accion Diagnosticar -Sede SURCO` lista, sin cambiar nada, los certificados que siguen emitidos con su comprobante ya anulado, y dice si falta configurar `API_DNI_TOKEN`.

Para volver atrás: `-Accion Revertir -Id $id -Autorizacion AUTORIZO_FAREGAS_CORRECCIONES`. Devuelve los archivos de backend y el índice, y no toca la base.

- El Node de FAREGAS se detiene unos segundos, porque cambian archivos de backend.
- No repita la migración 021 después de la 022: volvería a la lista anterior de tipos de movimiento. Tampoco repita la 021 ni la 022 después de la 023: repondrían funciones sin ciclos.

### Entrega de venta de hojas

`FAREGAS_VENTA_HOJAS_REINICIO_CORRELATIVOS_FINAL` se instala sobre `FAREGAS_CORRECCION_CERTIFICADOS_CONSULTA_PLACAS_FINAL`. Trae la migración 023 y el código. Orden: `Prevalidar`, `PrevalidarBase`, `MigrarBase`, `Instalar`, `Verificar`, `AsignarPermiso`. Los comandos exactos están en su `INSTALACION.txt`. No reinicia ningún correlativo.

### Compilar el frontend para AWS

En una copia sin `.env`, con PowerShell:

```
$env:VITE_API_URL = "/api"
$env:VITE_FARENET_LEGACY_ROUTES_ENABLED = "false"
npx tsc -b
npx vite build --base=/assets/<version>/ --assetsDir=. --outDir=<salida>
```

Use un nombre de versión nuevo cada vez, para que el navegador no mezcle archivos.

Si un paquete incluye `faregas-reporte-financiero.service.js`, debe incluir también `faregas-ventas-emitidas.service.js`. Hasta las correcciones integrales, AWS tenía ese cálculo en el primer archivo y no el segundo. Ese paquete lleva los dos.

## Fuera de Git a propósito

- `.env*`, credenciales y certificados TLS.
- `scripts/`, salvo cinco listados en `.gitignore`: algunos pueden contener credenciales o ejecutar emisiones. **Existen solo en la PC**, así que respalde esa carpeta aparte.
- `uploads/faregas/certificados-versiones/2/`, que tiene documentos de certificados.
- `database/MIGRACION_SCRIPT.zip`, copia comprimida de `MIGRACION_SCRIPT.sql`.

## Respaldos

Hay que guardar **tres cosas**. La base sola no alcanza.

| Qué | Cómo |
|---|---|
| Base | Copia automática de RDS, y antes de un cambio `pg_dump` |
| Archivos | `BACKEND\uploads`: comprobantes, formatos y versiones de certificados |
| Configuración | `.env` y `FAREGAS_CREDENTIAL_VAULT_KEY`, en un lugar seguro y separado |

```
pg_dump -h <host> -U <usuario> -d inspeccion -Fc -f inspeccion_AAAAMMDD.dump
pg_restore --list inspeccion_AAAAMMDD.dump
```

Para guardar solo FAREGAS agregue `-t "public.fg_*"`. Esa copia no incluye las funciones, que se recuperan con el SQL maestro.

### Restaurar

Restaure siempre en una base **nueva** y compruebe antes de usarla:

```
createdb -h <host> -U <usuario> inspeccion_restaurada
pg_restore -h <host> -U <usuario> -d inspeccion_restaurada --no-owner inspeccion_AAAAMMDD.dump
psql -d inspeccion_restaurada -f FAREGAS_DATABASE_VERIFY.sql
```

`VERIFY` debe responder OK. Luego se cambia `DB_NAME` en el `.env` y se reinicia el backend. No sobrescriba la base dañada: puede hacer falta para saber qué pasó.

## Volver a la versión anterior

`-Accion Revertir -Id <id de la instalación>` devuelve el código. **La migración normalmente se deja**: el código anterior funciona con ella. Los archivos `_reversion` solo sirven si el módulo nuevo no se usó, y se niegan a continuar si hay datos.

## Recuperación ante fallas

| Situación | Qué hacer |
|---|---|
| La página no abre | Revise `/api/health`. Si no responde, el Node está detenido: inicie solo el de FAREGAS |
| `/api/health` bien y `/api/ready` con 503 | El backend no llega a la base. Revise RDS, red, `DB_*` y certificado |
| El backend se cierra al iniciar con `FAIL-CLOSED` | El `.env` mezcla ambientes. El mensaje dice qué variable corregir |
| Página en blanco tras instalar | Ctrl+F5. Si sigue, compruebe que existe la carpeta que indica `index.html` |
| NubeFact no responde | No vuelva a emitir. Use **Consultar** en el comprobante |
| Comprobante aceptado y certificado sin emitir | Reintente la emisión desde el borrador. No vuelve a cobrar ni a facturar |
| Una operación se queda esperando | Ejecute `FAREGAS_DATABASE_DIAGNOSTIC.sql` y mire las sesiones bloqueadas |
| Se perdió el servidor | [Instalación](02_INSTALACION_LOCAL.md), restaurar base, `uploads` y `.env` |
| Se perdió la clave de custodia | Las credenciales guardadas no se recuperan. Genere una clave nueva y renueve contraseñas |

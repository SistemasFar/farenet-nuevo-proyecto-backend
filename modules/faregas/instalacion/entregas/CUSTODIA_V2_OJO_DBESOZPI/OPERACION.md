# FAREGAS AWS · Ojo de Custodia V2

## 1. Verificación inmediata de solo lectura

Copia esta carpeta a `C:\FAREGAS\INSTALL\CUSTODIA_V2_OJO_DBESOZPI`. Verifica las huellas contra el manifiesto aprobado antes de ejecutar el script.

```powershell
Set-Location 'C:\FAREGAS\INSTALL\CUSTODIA_V2_OJO_DBESOZPI'
$sha = Read-Host 'SHA-256 aprobado de SHA256SUMS.txt'
if ((Get-FileHash -LiteralPath .\SHA256SUMS.txt).Hash -ne $sha) { throw 'Manifiesto incompatible' }
Get-Content -LiteralPath .\SHA256SUMS.txt | ForEach-Object {
    if ($_ -notmatch '^([0-9A-F]{64})  ([\w.-]+)$') { throw 'Manifiesto invalido' }
    if ((Get-FileHash -LiteralPath $Matches[2]).Hash -ne $Matches[1]) { throw 'Archivo incompatible' }
}
.\Administrar-BundleOjo.ps1 -Accion Verificar
```

Resultado esperado `BASE_VERIFICADA`, huella `420120BBC131CCB39C6E2E4A0E5CBE9D0CF9422A9F534E4EF5290F50A25C4659`. Si la huella difiere, se necesita la copia exacta de ese asset para adaptar el cambio.

En la sesión administrativa de AWS, comprueba el estado del **usuario destinatario**. Utiliza el origen y la ruta del módulo API confirmados en Red. El siguiente bloque hace únicamente la consulta GET y emite booleanos, versión o estado HTTP. Evita exportar la respuesta completa.

```javascript
{
  const sesion = JSON.parse(sessionStorage.getItem('faregasUser') || '{}');
  const usuario = prompt('Username del usuario a diagnosticar');
  if (usuario && sesion.permisos?.includes('MENU_USUARIOS')) {
    try {
      const { faregasUsuariosApi } = await import('/assets/faregas-usuarios.api-K1BY2KRd.js');
      const d = await faregasUsuariosApi.consultarCredencialAsignada(usuario.trim());
      console.table({ menuUsuarios: true, custodiada: d.custodiada === true,
        puedeRevelar: d.puedeRevelar === true, versionClave: d.versionClave ?? null,
        protegida: d.esProtegida === true, vigente: d.vigente === true });
    } catch (e) {
      console.table({ estadoHttp: e.status ?? null, codigo: e.codigo ?? null });
    }
  } else {
    console.table({ menuUsuarios: sesion.permisos?.includes('MENU_USUARIOS') === true });
  }
}
```

En el bundle base la **llave amarilla** requiere `MENU_USUARIOS` en la sesión del administrador. El servidor verifica el permiso vigente del perfil. El caso protegido se evalúa sobre el destinatario de la consulta. Dentro del modal, el **ojo** solo se renderiza si `E.datos.custodiada || E.datos.password`; `disabled:tt` lo desactiva mientras está en curso la consulta. `disabled:!E.datos?.password` corresponde a otros botones, incluido Copiar. En el backend anterior, `puedeRevelar` no acredita el descifrado efectivo. El bundle base invoca la revelación sin factor reciente, aunque su cliente API ya puede enviarlo.

## 2. Activación autorizada en una sola ventana

1. Valida las huellas del backend con `C:\FAREGAS\INSTALL\CREDENCIALES_V2_DIFERENCIAL\Administrar-Diferencial.ps1 -Accion Verificar` y el SHA-256 de su manifiesto. Usa el diferencial de backend ya probado. La sección de compilación frontend de esa guía queda sustituida por este único asset.
2. Prepara el certificado exclusivo para FAREGAS con el procedimiento CMS del paquete diferencial y prueba el PFX en un perfil independiente. Usa el certificado de cifrado documental aprobado. Reserva el PFX y su contraseña en el mecanismo de custodia.
3. Sigue el procedimiento de `C:\FAREGAS\INSTALL\CUSTODIA_V2`: detén solo el Node exclusivo de FAREGAS tras verificar su PID, ejecuta `Resguardar` con DBA y confirma `RESGUARDO_CONFIRMADO` para las dos filas. Ejecuta `Instalar` de Custodia V2 con la CA y el certificado. Mantén los respaldos.
4. Antes de arrancar FAREGAS, instala los cuatro archivos del diferencial de backend con su script. Estos exigen permiso, sesión vigente, reautenticación y auditoría para revelar. Si alguno falla, resuelve su huella antes de abrir el flujo.
5. Publica el único asset de frontend con la aprobación de la ventana:

```powershell
Set-Location 'C:\FAREGAS\INSTALL\CUSTODIA_V2_OJO_DBESOZPI'
$idOjo = [guid]::NewGuid().ToString('N')
"IdRespaldoOjo=$idOjo"
.\Administrar-BundleOjo.ps1 -Accion Instalar -IdRespaldo $idOjo `
    -Autorizacion AUTORIZO_BUNDLE_OJO_FAREGAS
```

Arranca exclusivamente FAREGAS con su lanzador habitual. Como se reutiliza el nombre del asset, recarga la pantalla con la caché deshabilitada desde Red y confirma que se sirve la versión nueva. Si se continúa sirviendo la anterior, comprueba la caché del sitio FAREGAS antes de intervenir infraestructura compartida. Si el navegador conserva el JavaScript anterior, el backend estricto rechaza la revelación sin factor.

## 3. Aceptación y reversión

Con una cuenta de prueba autorizada, verifica el cambio manual y que la contraseña anterior se invalida. Consulta luego la V2 resultante con contraseña administrativa o MFA y confirma que queda auditada. Genera una temporal separada y comprueba su entrega única. Prueba un destinatario con solo bcrypt y uno con V1 sin la clave original. Comprueba que nunca se envía una solicitud de revelación desde el ojo para esos casos.

Para revertir el asset, usa la ventana exclusiva de FAREGAS y el mismo ID de respaldo:

```powershell
.\Administrar-BundleOjo.ps1 -Accion Revertir -IdRespaldo $idOjo `
    -Autorizacion AUTORIZO_BUNDLE_OJO_FAREGAS
```

La reversión conserva el backend estricto. El frontend anterior no puede completar la reautenticación con ese backend. La reversión de Custodia V2 tiene su propio procedimiento y se bloquea si ya existe material V2 o MFA generado con la nueva clave.

# FAREGAS: emisión de certificados por esquela (corrección definitiva)

Se instala **encima del ZIP ESQUELA_KARDEX** (namespace `fg-esquela-kardex-v2`), que ya está en el servidor.
No trae SQL ni migraciones nuevas: usa la 018 y la 019 ya aplicadas. Solo detiene y arranca el Node de FAREGAS
(puerto 3001, tarea `FAREGAS-Prevalidacion`). No toca IIS, FARENET, FARECOM, la instancia EC2 ni tablas fuera de `fg_`.

## Qué corrige

- **Causa del error «La nueva inspección no cumple las validaciones técnicas…»**: al abrir un borrador de esquela,
  el asistente marcaba la cabecera GLP/GNV (modalidad ANUAL o INICIAL) como «ya guardada» aunque no existía.
  Nunca se grababa; al guardar componentes y verificaciones se creaba la fila técnica con modalidad vacía y la
  validación normal fallaba («Modalidad GLP requerida», «Mes fabricación requerido para CILINDRO»). Ahora la cabecera
  se graba siempre y, si faltara, toma la modalidad del servicio. Las validaciones son las mismas de siempre.
- El rechazo indica la sección, el campo y el motivo exactos, y lleva al campo.
- Búsqueda solo por **Código del certificado** o **Placa** (el N.º de operación se recupera internamente).
- En esquela se oculta «Datos para facturación» y se muestra el comprobante original en solo lectura.
- Historial permanente: N.º de operación `ESQ-000001`, resultado (aprobado/desaprobado), placa, sede, certificado
  anterior y nuevo, documento de esquela y comprobante original, visibles y descargables en Solicitudes administrativas.
  La desaprobada también queda registrada, sin emitir ni marcar el original como reemplazado.
- Corrige que los perfiles con permiso de documentos de esquela no pudieran descargarlos en Solicitudes.
- Documentos emitidos — Extendido: 10 columnas de esquela al final (se agregan N.º de operación, Estado de vigencia y
  Documento de esquela); una sola fila por comprobante, sin duplicar ingresos.

Archivos de backend (5, reconocidos por contenido contra lo instalado):
`faregas-certificados.service.js`, `faregas-certificado-esquela.controller.js`, `faregas-certificado-esquela.service.js`,
`faregas-solicitudes-operacion.service.js`, `faregas-documentos-emitidos-extendido.service.js`.
Frontend: index.html nuevo y carpeta `assets\fg-esquela-emision-v3` (58 archivos).

## Instalar

En `C:\FAREGAS\INSTALL`, en PowerShell como administrador:

```powershell
(Get-FileHash .\FAREGAS_ESQUELA_EMISION_FINAL.zip -Algorithm SHA256).Hash
Expand-Archive .\FAREGAS_ESQUELA_EMISION_FINAL.zip .\ESQUELA_EMISION; cd .\ESQUELA_EMISION
.\Administrar-EsquelaEmision.ps1 -Accion Prevalidar
.\Administrar-EsquelaEmision.ps1 -Accion Instalar -Autorizacion AUTORIZO_FAREGAS_ESQUELA_EMISION
```

1. El hash debe coincidir con el `.sha256` entregado.
2. Prevalidar no cambia nada. Debe terminar en `PREVALIDACION_APROBADA 5 archivos de backend (0 nuevos), index y 58 activos`.
   Si dice `BASE_DISTINTA` o `VERSION_INSTALADA_NO_RECONOCIDA`, no siga: lo instalado no es el ZIP ESQUELA_KARDEX.
3. Instalar respalda, reemplaza, reinicia el Node y verifica solo. Debe terminar en `FAREGAS_ESQUELA_EMISION_VERIFICADO 5/5`.
   Si algo falla, vuelve sola a la versión anterior.

Para volver a comprobar más tarde: `.\Administrar-EsquelaEmision.ps1 -Accion Verificar`

## Después de instalar

Cerrar sesión y volver a entrar (o Ctrl+F5). El borrador #41 de SURCO puede continuarse: al pasar por
«Vehículo y Datos Técnicos» y pulsar «Siguiente» se graba la cabecera técnica; luego «Emitir certificado».

## Revertir

```powershell
.\Administrar-EsquelaEmision.ps1 -Accion Revertir -Autorizacion AUTORIZO_FAREGAS_ESQUELA_EMISION
```

Usa el último respaldo de `C:\FAREGAS\INSTALL\ESQUELA_EMISION_RESPALDOS` y deja el backend e index del ZIP ESQUELA_KARDEX.
Las esquelas emitidas, sus documentos y la 019 se conservan.

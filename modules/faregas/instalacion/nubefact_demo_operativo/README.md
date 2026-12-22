# FAREGAS AWS — Paquete Operativo Definitivo NubeFact DEMO (`FAREGAS_NUBEFACT_DEMO_OPERATIVO_AWS`)

Paquete autocontenido para operar la instancia aislada **FAREGAS DEMO** (`C:\FAREGAS\DEMO`, puerto `3101`) con emisión electrónica de prueba contra la cuenta NubeFact DEMO, sin tocar `C:\FAREGAS\BACKEND`, `C:\FAREGAS\CONFIG\prevalidacion.env`, IIS (puerto `80`), puerto `3001`, FARENET, FARECOM ni la base compartida `inspeccion`.

- **Conserva intacto** `C:\FAREGAS\DEMO\BACKEND\config\database.js` (`132C8734...`), verificado automáticamente por `Verificar-DatabaseDemoAws.cjs` (V2).
- **Mantiene bloqueados en todo momento:** base `inspeccion`, rol `faregas_app_user`/DBA, credenciales de producción, `NUBEFACT_ENVIAR_SUNAT=false`, `NUBEFACT_ENVIAR_CLIENTE=false`, `NUBEFACT_PRODUCTION_CONFIRMED=false` y `NUBEFACT_SIMULATION_ENABLED=false`.
- **Exige antes de emitir en DEMO:** base aislada `faregas_demo_*` validada por PostgreSQL sobre TLS `verify-full`, rol `faregas_demo_*`, emisor único coincidente con `FAREGAS_NUBEFACT_DEMO_FAREGAS_RUC`, las 4 series V2 DEMO (`FACTURA`, `BOLETA`, `NOTA_CREDITO_FACTURA`, `NOTA_CREDITO_BOLETA`), decisión de Contabilidad (`APLICA`/`NO_APLICA`) y autorización explícita (`--arrancar-emision-demo --autorizar-emision-demo`).

---

## 1. Instalación controlada en `C:\FAREGAS\DEMO`

Extraer `FAREGAS_NUBEFACT_DEMO_OPERATIVO_AWS.zip` (tras confirmar su SHA-256 contra `.zip.sha256`) en `C:\FAREGAS\INSTALL\NUBEFACT_DEMO_OPERATIVO`:

```powershell
$zip = 'C:\FAREGAS\INSTALL\FAREGAS_NUBEFACT_DEMO_OPERATIVO_AWS.zip'
(Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash

$pkg = 'C:\FAREGAS\INSTALL\NUBEFACT_DEMO_OPERATIVO'
Expand-Archive -LiteralPath $zip -DestinationPath $pkg -Force
Set-Location $pkg

# 1. Verificar integridad del paquete (solo lectura)
.\Instalar-FaregasDemoOperativo.ps1 -Accion VerificarPaquete

# 2. Prevalidar copia DEMO + 9/9 compatibilidad + database.js V2 (solo lectura)
.\Instalar-FaregasDemoOperativo.ps1 -Accion Prevalidar

# 3. Aplicar exclusivamente en C:\FAREGAS\DEMO (con autorización)
.\Instalar-FaregasDemoOperativo.ps1 -Accion Instalar -AutorizarInstalacion
```

---

## 2. Configuración privada de `C:\FAREGAS\DEMO\CONFIG\nubefact-demo.env`

Copiar `C:\FAREGAS\DEMO\faregas-demo.env.example` a `C:\FAREGAS\DEMO\CONFIG\nubefact-demo.env` (restringiendo ACL NTFS solo a Administradores/cuenta de servicio) y completar **directamente en el servidor (nunca en scripts ni frontend)**:

- Conexión aislada: `DB_NAME` y `FAREGAS_NUBEFACT_DEMO_DATABASE` (idénticos, patrón `faregas_demo_*`), `DB_HOST`, `DB_PORT`, `DB_USER` (patrón `faregas_demo_*`), `DB_PASSWORD`, `JWT_SECRET_FAREGAS` (exclusivo DEMO).
- Credenciales NubeFact DEMO propias: `FAREGAS_NUBEFACT_DEMO_FAREGAS_API_URL`, `FAREGAS_NUBEFACT_DEMO_FAREGAS_TOKEN`, `FAREGAS_NUBEFACT_DEMO_FAREGAS_RUC` (11 dígitos exactos del emisor DEMO).
- Decisión de Contabilidad: `NUBEFACT_DETRACCION_DECISION=APLICA` o `NO_APLICA`.
- Etapa 1 (prevalidación apagada): `NUBEFACT_ENABLED=false` y `FAREGAS_NUBEFACT_DEMO_AUTORIZADO=false`.
- Etapa 2 (emisión DEMO autorizada): `NUBEFACT_ENABLED=true` y `FAREGAS_NUBEFACT_DEMO_AUTORIZADO=true`.

---

## 3. Prevalidación, arranque y activación de emisión DEMO

```powershell
$node = 'C:\FAREGAS\RUNTIME\node\node-v22.23.5-win-x64\node.exe'
$ca   = 'C:\FAREGAS\DEMO\CONFIG\rds-ca-qa.pem'
$sede = '<CLAVE_SEDE_QA>' # ej. SURCO (en la base faregas_demo_*)

# A. Prevalidación de solo lectura (TLS, base faregas_demo_*, rol, emisor RUC y 4 series V2)
& $node 'C:\FAREGAS\DEMO\Iniciar-FaregasDemo.cjs' --prevalidar $ca $sede
if ($LASTEXITCODE -ne 0) { throw 'Prevalidación DEMO rechazada.' }

# B. Arranque QA sin emisión (solo si NUBEFACT_ENABLED=false)
# & $node 'C:\FAREGAS\DEMO\Iniciar-FaregasDemo.cjs' --arrancar-qa $ca $sede

# C. Arranque operativo con emisión NubeFact DEMO (solo cuando Etapa A aprobó con NUBEFACT_ENABLED=true)
if (Get-NetTCPConnection -LocalPort 3101 -State Listen -ErrorAction SilentlyContinue) { throw 'Puerto 3101 ocupado.' }
& $node 'C:\FAREGAS\DEMO\Iniciar-FaregasDemo.cjs' --arrancar-emision-demo $ca $sede --autorizar-emision-demo
```

---

## 4. Acceso de usuarios a la instancia DEMO sin alterar rutas ni puertos publicados

El backend publicado sigue intocado en `3001` y FARECOM/IIS en `80`. La instancia DEMO escucha exclusivamente en `http://127.0.0.1:3101` y sirve el frontend React SPA en el mismo origen (`/api` apunta automáticamente a `127.0.0.1:3101`, usando `C:\FAREGAS\DEMO\FRONTEND` si existe o `C:\FAREGAS\FRONTEND` en solo lectura).

- **Método recomendado (cero cambios de IIS ni Security Groups):**
  - **Desde sesión RDP en la EC2:** abrir `http://127.0.0.1:3101`.
  - **Desde la PC del usuario de pruebas (sin abrir puertos públicos):** usar AWS SSM Port Forwarding hacia el puerto `3101`:
    ```powershell
    aws ssm start-session --target i-0d79015a1c2551a23 --document-name AWS-StartPortForwardingSession --parameters '{"portNumber":["3101"],"localPortNumber":["3101"]}'
    ```
    Luego el usuario abre `http://localhost:3101` en su navegador local.
- **Método alternativo corporativo (solo si Redes/Seguridad lo aprueba):** exponer un puerto/proxy interno separado apuntando únicamente a `127.0.0.1:3101`, sin modificar ningún binding ni regla de los puertos `80` o `3001`.

---

## 5. Prueba funcional controlada (DEMO)

1. Confirmar `GET http://127.0.0.1:3101/api/health` y `/api/faregas/ping` (`HTTP 200`).
2. En el asistente de certificado (sede QA), pulsar **Validar preparación** (`GET .../preflight`): debe devolver `estado: LISTO`, `0 bloqueos` y la serie DEMO prevista.
3. Emitir **1 Boleta DEMO** sintética: verificar correlativo V2 incrementado en +1, `enviar_a_sunat=false`, `enviar_cliente=false`, `detraccion=false`, PDF y XML generados.
4. Emitir **1 Factura DEMO** ≤ S/ 700 (sin SPOT) y **1 Factura DEMO** > S/ 700 (con SPOT 12 % según catálogo): verificar payload SPOT y PDF/XML.
5. Emitir **1 Nota de Crédito DEMO** sobre boleta y **1 Nota de Crédito DEMO** sobre factura: verificar series NC DEMO, correlación al documento original y ajuste en ventas netas.

---

## 6. Reversión (solo `C:\FAREGAS\DEMO`)

Detener el proceso `node.exe` de la instancia DEMO en puerto `3101` (nunca tocar puerto `3001` ni IIS) y ejecutar:

```powershell
Set-Location 'C:\FAREGAS\INSTALL\NUBEFACT_DEMO_OPERATIVO'
.\Instalar-FaregasDemoOperativo.ps1 -Accion Revertir -AutorizarInstalacion
```


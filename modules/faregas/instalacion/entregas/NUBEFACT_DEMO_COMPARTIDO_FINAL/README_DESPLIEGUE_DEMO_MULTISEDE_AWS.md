# Despliegue Controlado — NubeFact DEMO Multisede FAREGAS AWS (v1.1.1)

## Resumen Técnico
Paquete incremental único compatible con el baseline certificado de `C:\FAREGAS\BACKEND` (conserva Bancario 013, `NUBEFACT_DESHABILITADO`, Series/Permisos y Caja 015).

- **Series reales NubeFact DEMO (RUC `20521536463`):** solo **4 filas** en `fg_serie_comprobante`, compartidas por las 14 sedes activas de `FAREGAS` conforme a los índices únicos reales (`uq_fg_serie_nubefact_demo_emisor_tipo` y `uq_fg_serie_nubefact_empresa_documento`):
  - `FACTURA` → `FFF1` (tipo API 1)
  - `BOLETA` → `BBB1` (tipo API 2)
  - `NOTA_CREDITO_FACTURA` → `FFF1` (tipo API 3)
  - `NOTA_CREDITO_BOLETA` → `BBB1` (tipo API 3)
- **Multisede automático sin JSON manual:** NO requiere declarar `FAREGAS_DEMO_SEDES_JSON` ni copiar 56 series o 14 rangos a mano; el sistema autoriza automáticamente todas las sedes activas de `FAREGAS` (`FAREGAS_DEMO_EMPRESAS_AUTORIZADAS=FAREGAS`) y bloquea el rango activo de certificado por sede en `fg_correlativo_certificado_sede`.
- **Política tributaria SPOT por operación:** acepta `NUBEFACT_DETRACCION_DECISION=POR_OPERACION` en DEMO, dejando que el motor SPOT existente (`faregas-detracciones.service.js`) evalúe cada comprobante (boletas excluidas, facturas ≤ S/ 700 excluidas, facturas > S/ 700 con clasificación SPOT verificada y cuenta Banco de la Nación) sin desactivar controles productivos.

## Secuencia de Instalación y Activación en AWS

### 1. Verificar paquete y prevalidar (solo lectura)
```powershell
cd C:\FAREGAS\INSTALL\NUBEFACT_DEMO_MULTISEDE
.\Instalar-FaregasDemoMultisede.ps1 -Accion VerificarPaquete
.\Instalar-FaregasDemoMultisede.ps1 -Accion Prevalidar
```

### 2. Comprobar los 4 correlativos libres reales en NubeFact DEMO (solo lectura, antes o después de instalar)
```powershell
.\Instalar-FaregasDemoMultisede.ps1 -Accion ConsultarCorrelativosDemo
```
Ejecuta `Consultar-CorrelativosDemo.cjs` de forma aislada con la política del paquete (sin sobrescribir `C:\FAREGAS\BACKEND`, bloqueando cualquier operación distinta de `consultar_comprobante` y exigiendo RUC `20521536463`). Comprueba una ventana de **5 correlativos consecutivos libres** por serie (`FFF1` y `BBB1`) para detectar huecos cercanos. Limitación de NubeFact JSON V1: la API no expone listado del último correlativo; si hubiera comprobantes emitidos tras huecos amplios, contrastar el último número en el panel NubeFact DEMO.

### 3. Instalar código incremental (con `NUBEFACT_ENABLED=false`)
```powershell
.\Instalar-FaregasDemoMultisede.ps1 -Accion Instalar -AutorizarCambio
```

### 4. Registrar las 4 series DEMO en PostgreSQL (`inspeccion` vía pgAdmin)
1. Ejecutar en solo lectura:
   - `sql\Verificar-EfectosFase1Demo.sql`
   - `sql\Verificar-EfectosNotasYAnulacionesDemo.sql`
2. Abrir `sql\Registrar-SeriesV2Demo-Multisede.sql`, pegar los 4 enteros verificados en `"siguiente"`, revisar con `aplicar := FALSE` y ejecutar con `aplicar := TRUE` y `dependencias_verificadas_por_dba := TRUE`.

### 5. Activar en `C:\FAREGAS\CONFIG\prevalidacion.env` y validar antes de reiniciar
Configurar (sin secretos en logs ni repositorios; conservar `NUBEFACT_FAREGAS_DEMO_API_URL`, `TOKEN` y `RUC` ya cargados):
```env
APP_DATABASE_ENVIRONMENT=DESARROLLO
DB_NAME=inspeccion
FAREGAS_NUBEFACT_DEMO_ONLY=false
FAREGAS_NUBEFACT_DEMO_COMPARTIDO=true
FAREGAS_NUBEFACT_DEMO_AUTORIZADO=true
FAREGAS_DEMO_EMPRESAS_AUTORIZADAS=FAREGAS
NUBEFACT_ENABLED=true
NUBEFACT_ENVIRONMENT=DEMO
NUBEFACT_CORRELATIVOS_V2_ENABLED=true
NUBEFACT_DETRACCION_DECISION=POR_OPERACION
NUBEFACT_ENVIAR_SUNAT=false
NUBEFACT_ENVIAR_CLIENTE=false
NUBEFACT_PRODUCTION_CONFIRMED=false
NUBEFACT_SIMULATION_ENABLED=false
NUBEFACT_ALLOW_GLOBAL_FALLBACK=false
NUBEFACT_ALLOW_LEGACY_CREDENTIAL_KEYS=false
NUBEFACT_FAREGAS_DEMO_CREDENTIAL_ALIAS=
```
Validar configuración antes de reiniciar:
```powershell
.\Instalar-FaregasDemoMultisede.ps1 -Accion ValidarActivacion
```

### 6. Reiniciar exclusivamente el proceso Node.js de FAREGAS (puerto 3001)
Reiniciar únicamente FAREGAS mediante `C:\FAREGAS\INSTALL\iniciar-faregas.ps1` (sin tocar FARENET, FARECOM ni IIS) y emitir la primera boleta DEMO (`BBB1`).

## Rollback Inmediato
1. Volver `NUBEFACT_ENABLED=false` y `FAREGAS_NUBEFACT_DEMO_AUTORIZADO=false` en `C:\FAREGAS\CONFIG\prevalidacion.env`.
2. Ejecutar:
```powershell
.\Instalar-FaregasDemoMultisede.ps1 -Accion Revertir -AutorizarCambio -BackupDir "C:\FAREGAS\BACKUPS\NUBEFACT_DEMO_MULTISEDE_<timestamp>"
```
3. Reiniciar únicamente el puerto `3001`.

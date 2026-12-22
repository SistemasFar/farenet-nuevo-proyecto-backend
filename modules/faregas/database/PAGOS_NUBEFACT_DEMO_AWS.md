# FAREGAS · Cuenta bancaria propia y pruebas NubeFact DEMO

Para el despliegue bancario vigente, siga el [procedimiento 013–014](INDEPENDENCIA_BANCARIA_013_014.md). Esta guía conserva la referencia del perfil de pruebas. El corte bancario mantiene la emisión DEMO y real deshabilitadas.

El bloqueo de maestros de pago se originaba en la consulta a `entidadfinanciera` y `cuentacorriente`. La clave de la cuenta FAREGAS tenía que existir allí y las dos claves foráneas de `fg_pago` obligaban a usar esos catálogos para guardar transferencias. No existía una tabla FAREGAS que modelara la cuenta autorizada. La 013 agrega `fg_cuenta_bancaria` y una referencia propia en `fg_pago`. Conserva la clave y el nombre del banco al registrar el pago.

- Las transferencias nuevas requieren una cuenta activa de FAREGAS. La ausencia sigue devolviendo `CUENTA_FAREGAS_NO_CONFIGURADA` y una selección ajena devuelve `CUENTA_BANCARIA_INVALIDA`. Una restricción impide que existan dos cuentas activas.
- Certificados y duplicados usan el mismo registro de pagos. La venta directa de inventario usa la misma validación. Facturación, impresión, dashboards y reportes muestran la información del pago nuevo y mantienen la lectura de los bancos históricos. Efectivo, tarjeta, detracción y cálculo de tarifas mantienen sus reglas. `formapago` y `tarjeta` conservan el acceso de solo lectura. La cuenta de detracciones mantiene su fuente en `fg_empresa.cuenta_banco_nacion`.
- El perfil estricto lee solo `FAREGAS_NUBEFACT_DEMO_<CLAVE>_API_URL`, `_TOKEN` y `_RUC`. Usa la `credencial_clave` de la fila activa `DEMO` en `fg_empresa_facturador` y valida que el RUC corresponda al emisor. El host HTTPS de la integración es `api.nubefact.com` y las solicitudes rechazan redirecciones. El DBA y Sistemas deben confirmar en el portal de NubeFact que la ruta y el token corresponden al ambiente DEMO. El nombre del host por sí solo no acredita el tipo de cuenta.
- La emisión de comprobantes y certificados en este perfil exige una base de nombre `faregas_demo_*` y comprueba el nombre efectivo en PostgreSQL antes de usar la numeración. `inspeccion` puede recibir la corrección bancaria aprobada, mientras la prueba de emisión se ejecuta en una base QA aislada con series y rangos propios. Mantenga el perfil alternativo de pruebas separado del proceso que atiende la base compartida.

## Aplicación autorizada en AWS

1. Guarde la versión del backend y la configuración efectiva de FAREGAS. El DBA comprueba host y base de destino con `SELECT current_database(), current_user;`, revisa la 013 y prepara la ventana del proceso Node de FAREGAS. Use solo la migración incremental en una base ya instalada. Ejecútela primero en QA.

   ```powershell
   & $psql -X -v ON_ERROR_STOP=1 -h $hostAprobado -U $rolDba -d $baseAprobada -f "$backend\modules\faregas\database\migrations\013_fg_cuenta_bancaria.sql"
   if ($LASTEXITCODE -ne 0) { throw 'Migración bancaria revertida o pendiente de revisión' }
   ```

2. Con el rol propietario de los objetos, habilite lectura de la tabla nueva para el rol de aplicación y compruebe que los privilegios efectivos de escritura estén deshabilitados. Para QA sustituya el nombre de usuario por el rol propio de QA. Revise concesiones heredadas o por columna antes de continuar.

   ```sql
   REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.fg_cuenta_bancaria FROM faregas_app_user;
   GRANT SELECT ON public.fg_cuenta_bancaria TO faregas_app_user;
   SELECT has_table_privilege('faregas_app_user','public.fg_cuenta_bancaria','SELECT') AS lee,
          has_table_privilege('faregas_app_user','public.fg_cuenta_bancaria','INSERT,UPDATE,DELETE,TRUNCATE')
          OR has_any_column_privilege('faregas_app_user','public.fg_cuenta_bancaria','INSERT,UPDATE') AS escribe;
   ```

   Contabilidad confirma el titular, banco, clave, número, CCI y autorización de uso. En psql, el DBA carga las variables de la sesión de forma protegida y registra la cuenta aprobada, sin reutilizar números de otros sistemas. Una colisión requiere revisión antes de activar.

   ```sql
   BEGIN;
   INSERT INTO public.fg_cuenta_bancaria
       (key, empresa_key, entidad_key, entidad_nombre, numero, numero_corto, cci, activo)
   VALUES (:'cuenta_key', 'FAREGAS', :'banco_key', :'banco_nombre',
           :'cuenta_numero', :'cuenta_corta', :'cuenta_cci', true);
   COMMIT;
   SELECT key, empresa_key, activo FROM public.fg_cuenta_bancaria;
   ```

3. Instale los archivos propios de FAREGAS en una copia del backend. Prepare una instancia Node en un puerto libre, ligada a loopback, con `APP_ENV_FILE` apuntando a un perfil protegido creado a partir de `faregas-demo.env.example`. Disponga un frontend QA apuntando a ese backend. Revise la configuración efectiva con los crons y el correo apagados. Use la base QA aislada para sus pruebas y conserve los catálogos y permisos. No repita el importador de maestros sobre la base activa.
4. Inicie con `NUBEFACT_ENABLED=false` y `FAREGAS_NUBEFACT_DEMO_AUTORIZADO=false`. Compruebe el acceso del usuario autorizado y de la sede SURCO, el permiso de operación y los maestros de pago. Compare el inventario de usuarios activos, sus asignaciones y una tarifa operativa con el plan de importación aprobado. No exponga hashes de contraseñas ni secretos.
5. En QA, verifique la empresa emisora en `fg_empresa_facturador` con `entorno='DEMO'`, una serie exclusiva DEMO por tipo y emisor en `fg_serie_comprobante`, y rangos de certificados propios de QA. Tras verificar credenciales DEMO y aprobar una prueba controlada, habilite temporalmente ambas banderas y recargue únicamente el proceso Node de QA. Mantenga deshabilitados los envíos a SUNAT y al cliente. Use un cliente y un pago sintéticos acordados para registrar el cobro y emitir. Compruebe el resultado del proveedor, el certificado, la orden, el comprobante y sus archivos cuando estén disponibles. Compare los correlativos antes y después. La habilitación continua requiere la aprobación del resultado de esta prueba.

## Rollback

Cierre primero la emisión con las dos banderas en `false` y recargue únicamente el proceso QA. Si la migración falla, PostgreSQL revierte la 013 completa. Si ya se confirmó, conserve el esquema aditivo y todos los pagos. Antes de volver al código anterior, verifique en la base afectada el siguiente conteo.

```sql
SELECT count(*) FROM public.fg_pago WHERE cuenta_bancaria_key IS NOT NULL;
```

Con cero filas, se puede volver a la versión anterior del proceso FAREGAS y conservar la 013 para la nueva versión. Si hay filas, mantenga los lectores actualizados y la emisión deshabilitada hasta preparar una reversión compatible que preserve la información bancaria. No reinicie EC2, IIS, PostgreSQL ni FARECOM. Los objetos compartidos no requieren cambios.

## Evidencia local

Las dos pruebas de `faregas-banco-demo.test.js` pasan con PostgreSQL 17.12 aislado y un transporte HTTP simulado. Verifican la migración frente a un pago histórico, la validación bancaria, un reintento sin duplicación, el permiso de lectura de la cuenta, el bloqueo fiscal por base y por credenciales ajenas, el acceso de un usuario sintético a su sede, la emisión del certificado y que la serie productiva de control no avance. El operador de otra sede quedó rechazado. En el respaldo aprobado se verificaron offline 175 tarifas, 28 usuarios elegibles, 4 perfiles, 50 permisos y 83 relaciones perfil–permiso. Las comprobaciones contra los datos ya instalados en AWS y la prueba con el proveedor real quedan pendientes para el despliegue autorizado.

La regresión de backend dio 349 de 352 resultados aprobados. La revisión de la versión Git anterior reprodujo los tres fallos, correspondientes a la política de contraseñas y al texto de detracción en el paso de pago.

## Archivos del cambio

- Migración y operación en `database/`: `migrations/013_fg_cuenta_bancaria.sql`, `faregas-demo.env.example`, `PAGOS_NUBEFACT_DEMO_AWS.md` y `README.md`.
- Pagos en `services/`: `faregas-cuenta-bancaria.service.js`, `faregas-pagos.service.js`, `faregas-venta-directa-canonica.service.js`, `faregas-chips.service.js` y `faregas-duplicados.service.js`.
- Lectura de pagos en `services/`: `faregas-comprobante-impreso.service.js`, `faregas-dashboard.service.js`, `faregas-documentos-emitidos-extendido.service.js`, `faregas-reporte-financiero.service.js` y `faregas-resumen-tributario.service.js`.
- Emisión y configuración en `services/`: `faregas-facturacion.service.js`, `faregas-certificados.service.js`, `faregas-nubefact-demo.policy.js`, `faregas-nubefact-config.service.js`, `faregas-correlativos-nubefact.service.js`, `faregas-nubefact-readiness.service.js`, `faregas-documentos-electronicos.service.js`, `faregas-nubefact-cron.service.js`, `faregas-contingencia.service.js` y `faregas-contingencia-worker.service.js`.
- API y verificación: `controllers/faregas-pagos.controller.js`, `controllers/faregas-duplicados.controller.js`, `controllers/faregas-chips.controller.js`, `integrations/nubefact-faregas.client.js` y `tests/faregas-banco-demo.test.js`.

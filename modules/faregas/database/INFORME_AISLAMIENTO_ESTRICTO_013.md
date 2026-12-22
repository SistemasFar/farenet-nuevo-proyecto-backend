# INFORME DE AUDITORÍA DE AISLAMIENTO ESTRICTO — PARCHE BANCARIO 013 FAREGAS

**Dictamen:** **APTO — CUMPLE 100% LA REGLA PRINCIPAL: NINGUNA TABLA SIN PREFIJO `fg_` PUEDE RESULTAR MODIFICADA (DIRECTA NI INDIRECTAMENTE).**  
**Ámbito auditado:** 3 scripts SQL `013`, 4 funciones PostgreSQL, 3 triggers, todas las FKs (nuevas y legacy), 16 archivos JS del parche backend y procedimientos de alta/rotación bancaria.  
**Pruebas ejecutadas:** Exclusivamente en PostgreSQL local aislado (`127.0.0.1:65462`), sin ejecutar cambios en AWS ni tocar `inspeccion` productiva.

---

## 1. Inventario exhaustivo de tablas modificables por el parche 013

**Únicamente 3 tablas (100% con prefijo `fg_`):**

| Tabla | Prefijo válido | Operaciones permitidas por el parche | Alcance |
|---|---|---|---|
| `public.fg_cuenta_bancaria` | `fg_` | `CREATE TABLE`, `CREATE UNIQUE INDEX`, `INSERT` (solo `activo=false`), `UPDATE activo` (exclusivamente vía `fg_gestionar_cuenta_bancaria`), `LOCK TABLE IN SHARE ROW EXCLUSIVE MODE` durante rotación, `GRANT SELECT` a `faregas_app_user`. | Exclusivo FAREGAS |
| `public.fg_cuenta_bancaria_rotacion` | `fg_` | `CREATE TABLE`, `INSERT` (exclusivamente desde `fg_gestionar_cuenta_bancaria`), *append-only* (`UPDATE`/`DELETE` bloqueados por trigger). | Exclusivo FAREGAS |
| `public.fg_pago` | `fg_` | `ALTER TABLE ADD COLUMN` (3 columnas `NULL`), `ADD CONSTRAINT ... NOT VALID`, `VALIDATE CONSTRAINT`, `CREATE INDEX CONCURRENTLY`, `CREATE TRIGGER`, `INSERT` de pagos nuevos y `UPDATE` solo de columnas no bancarias. | Exclusivo FAREGAS |

- **Tablas sin prefijo `fg_` modificadas (DDL o DML):** **NINGUNA (`0`)**.
- **Tablas sin prefijo `fg_` consultadas en el backend (estrictamente `SELECT` / `LEFT JOIN`):**
  - `formapago` (`SELECT` en `faregas-cuenta-bancaria.service.js`)
  - `tarjeta` (`SELECT` / `LEFT JOIN` en `faregas-cuenta-bancaria`, `faregas-pagos`, `faregas-venta-directa-canonica`, `faregas-comprobante-impreso`, `faregas-documentos-emitidos-extendido`, `faregas-facturacion`, `faregas-reporte-financiero`, `faregas-resumen-tributario`)
  - `entidadfinanciera` (`LEFT JOIN ... AND p.entidad_bancaria_nombre_snapshot IS NULL` solo para lectura histórica en los 5 servicios de comprobantes/reportes)
  - `cuentacorriente`: **0 consultas (ni siquiera `SELECT`)** en todo el parche bancario.
- **Esquemas, roles y permisos globales:** Los 3 scripts SQL `013` **NO** ejecutan `ALTER SCHEMA`, `REVOKE/GRANT ON SCHEMA`, `ALTER ROLE`, `CREATE/DROP ROLE` ni `ALTER DEFAULT PRIVILEGES`. Todos los `GRANT`/`REVOKE` actúan exclusivamente sobre los nuevos objetos `fg_cuenta_bancaria`, `fg_cuenta_bancaria_rotacion`, `fg_cuenta_bancaria_rotacion_id_seq` y las 4 nuevas funciones `fg_*`.

> **Nota operativa sobre el procedimiento:** Para respetar estrictamente la condición *"No modificar esquemas, roles ni permisos globales"* durante el despliegue del parche 013, **omitir el paso opcional 2.3** (`REVOKE CREATE ON SCHEMA public FROM faregas_app_user`) del runbook y ejecutar únicamente los scripts `013` y la actualización del backend.

---

## 2. Auditoría de las 4 funciones PostgreSQL creadas por el parche

| Función | Seguridad y `search_path` | Tablas leídas | Tablas escritas | Efecto en tablas sin prefijo `fg_` |
|---|---|---|---|---|
| `public.fg_preservar_cuenta_bancaria()` | `INVOKER`, `SET search_path = pg_catalog, pg_temp` | Ninguna (`OLD`/`NEW`) | Ninguna (solo valida y lanza excepciones) | **NINGUNO** |
| `public.fg_preservar_rotacion_cuenta()` | `INVOKER`, `SET search_path = pg_catalog, pg_temp` | Ninguna | Ninguna (bloquea `UPDATE`/`DELETE`) | **NINGUNO** |
| `public.fg_gestionar_cuenta_bancaria(text, text, text)` | `INVOKER`, `SET search_path = pg_catalog, pg_temp` | `public.fg_cuenta_bancaria` | `UPDATE public.fg_cuenta_bancaria`, `INSERT INTO public.fg_cuenta_bancaria_rotacion` | **NINGUNO** |
| `public.fg_validar_cuenta_pago()` | `DEFINER`, `SET search_path = pg_catalog, pg_temp` | `SELECT ... FOR SHARE FROM public.fg_cuenta_bancaria` (solo cuando `tipocontado_key = 'banco'`) | Ninguna (solo valida y retorna `NEW`) | **NINGUNO** |

---

## 3. Auditoría de los 3 triggers y efectos secundarios

| Trigger | Tabla destino | Evento | Función | Efectos secundarios sobre tablas sin prefijo `fg_` |
|---|---|---|---|---|
| `fg_preservar_cuenta_bancaria_trg` | `public.fg_cuenta_bancaria` | `BEFORE INSERT OR UPDATE OR DELETE` | `fg_preservar_cuenta_bancaria()` | **NINGUNO** (solo impide `INSERT activo=true`, mutaciones de datos, `DELETE` y cambios directos de `activo`). |
| `fg_preservar_rotacion_cuenta_trg` | `public.fg_cuenta_bancaria_rotacion` | `BEFORE UPDATE OR DELETE` | `fg_preservar_rotacion_cuenta()` | **NINGUNO** (garantiza historial *append-only*). |
| `fg_validar_cuenta_pago_trg` | `public.fg_pago` | `BEFORE INSERT OR UPDATE OF tipocontado_key, cuentacorriente_key, entidadfinanciera_key, cuenta_bancaria_key, entidad_bancaria_key_snapshot, entidad_bancaria_nombre_snapshot, nrooperacionbanco, fechdeposito` | `fg_validar_cuenta_pago()` | **NINGUNO.** Además incluye guarda `pg_trigger_depth() > 1` para no bloquear jamás un `ON UPDATE CASCADE` originado en catálogos FARENET hacia pagos históricos, y sale inmediatamente para `efectivo`/`tarjeta` sin tocar `fg_cuenta_bancaria`. |

---

## 4. Auditoría de claves foráneas (`ON UPDATE` / `ON DELETE`)

### Claves foráneas creadas por el parche 013 (100% internas `fg_* → fg_*`)
| Constraint | Tabla hija | Tabla padre | `ON UPDATE` | `ON DELETE` | Impacto en tablas no `fg_` |
|---|---|---|---|---|---|
| `fg_cuenta_bancaria_empresa_key_fkey` | `public.fg_cuenta_bancaria` | `public.fg_empresa(key)` | `RESTRICT` | `RESTRICT` | **NINGUNO** |
| `fg_cuenta_bancaria_rotacion_cuenta_anterior_fkey` | `public.fg_cuenta_bancaria_rotacion` | `public.fg_cuenta_bancaria(key)` | `RESTRICT` | `RESTRICT` | **NINGUNO** |
| `fg_cuenta_bancaria_rotacion_cuenta_nueva_fkey` | `public.fg_cuenta_bancaria_rotacion` | `public.fg_cuenta_bancaria(key)` | `RESTRICT` | `RESTRICT` | **NINGUNO** |
| `fk_fg_pago_cuenta_bancaria` | `public.fg_pago` | `public.fg_cuenta_bancaria(key)` | `RESTRICT` | `RESTRICT` | **NINGUNO** |

### Claves foráneas legacy existentes en `public.fg_pago`
- `fk_fg_pago_cuenta`, `fk_fg_pago_entidad`, `fk_fg_pago_moneda`, `fk_fg_pago_tarjeta`, `fk_fg_pago_tipo_contado`: **0 eliminadas, 0 alteradas, 0 triggers internos removidos en tablas de FARENET**.
- Al insertar pagos bancarios nuevos con `cuentacorriente_key = NULL` y `entidadfinanciera_key = NULL`, las FKs hacia `cuentacorriente` y `entidadfinanciera` no se evalúan ni adquieren bloqueos sobre ellas.
- En PostgreSQL, ninguna operación `INSERT`/`UPDATE`/`DELETE` sobre una tabla hija (`fg_pago`) escribe jamás sobre una tabla padre referenciada.

---

## 5. Auditoría de consultas SQL en los 16 archivos backend del parche

El análisis de `git diff HEAD` sobre los 16 archivos JS del parche confirmó:
- **Escrituras (`INSERT`/`UPDATE`/`DELETE`):** exclusivamente `INSERT INTO fg_pago` en `faregas-pagos.service.js` y `faregas-venta-directa-canonica.service.js`. **0 escrituras sobre tablas sin prefijo `fg_`.**
- **Lecturas:** `SELECT` en `public.fg_cuenta_bancaria`, `formapago`, `tarjeta`, y `LEFT JOIN entidadfinanciera ef ON ef.key = p.entidadfinanciera_key AND p.entidad_bancaria_nombre_snapshot IS NULL`.
- **0 referencias** a objetos de la migración `014` y **0 referencias** a `cuentacorriente`.

---

## 6. Demostración empírica en PostgreSQL local aislado (`127.0.0.1:65462`)

Se ejecutó el ciclo completo (`013` Fase 1 → Fase 2 online → Alta Cuenta #1 → Activación → Pago banco / efectivo / tarjeta / `UPDATE sendedtooffisis` → Alta Cuenta #2 → Rotación → Pago Cuenta #2 → Desactivación → Reactivación → Reporte unificado) bajo **tres barreras independientes simultáneas**:

1. **Privación total de permisos al ejecutor (`fareserver`):** Se aplicó `REVOKE ALL` sobre las 7 tablas sin prefijo `fg_*` (`cuentacorriente`, `entidadfinanciera`, `formapago`, `inspeccion`, `moneda`, `tarjeta`, `tipocontado`) antes de ejecutar `013`, alta y rotaciones. **Resultado:** 100% exitoso sin ningún error `42501`, demostrando que `013` y la gestión bancaria ni siquiera leen tablas ajenas a `fg_*`.
2. **Trampas anti-escritura (`BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE`)** instaladas en las 7 tablas sin prefijo `fg_*`: **0 disparos** durante todo el ciclo.
3. **Verificación de estadísticas del motor (`pg_stat_user_tables`) y hashes SHA-256 antes y después:**

| Tabla | Dominio | `delta_ins` | `delta_upd` | `delta_del` |
|---|---|---:|---:|---:|
| `cuentacorriente` | FARENET (NO `fg_*`) | **0** | **0** | **0** |
| `entidadfinanciera` | FARENET (NO `fg_*`) | **0** | **0** | **0** |
| `formapago` | FARENET (NO `fg_*`) | **0** | **0** | **0** |
| `inspeccion` | FARENET (NO `fg_*`) | **0** | **0** | **0** |
| `moneda` | FARENET (NO `fg_*`) | **0** | **0** | **0** |
| `tarjeta` | FARENET (NO `fg_*`) | **0** | **0** | **0** |
| `tipocontado` | FARENET (NO `fg_*`) | **0** | **0** | **0** |
| `fg_cuenta_bancaria` | FAREGAS (`fg_*`) | 2 | 5 | 0 |
| `fg_cuenta_bancaria_rotacion` | FAREGAS (`fg_*`) | 4 | 0 | 0 |

- **SHA-256 datos tablas NO `fg_*` (antes = después):** `8C75183C2CF15D3E83F75C73F3762128BA2E1930C6DF75B950B3D5BD5E5738EE`
- **SHA-256 metadatos/columnas/constraints/triggers/ACL tablas NO `fg_*` (antes = después):** `6572F96DE5722F395CAF4FC6447825DBD7FF7CA8CABD047F0FC8354586BA4105`
- **SHA-256 ACL esquema `public` (antes = después):** `A7BB2A3EAEABB1EB7AF6DE04D51A9E7E4F7CF0F93611780D2FF241AD1685F664`

---

## Conclusión

No se encontró ninguna función, trigger, FK, procedimiento ni consulta del parche bancario `013` capaz de modificar directa o indirectamente una tabla sin prefijo `fg_`. No fue necesario alterar el ZIP bancario ([FAREGAS_PARCHE_BANCARIO_MINIMO_AWS.zip](file:///C:/Users/Sistemas2/Desktop/FAREGAS_DEPLOY_AWS/FAREGAS_PARCHE_BANCARIO_MINIMO_AWS.zip), SHA-256 `F37A61FBF880BA2AC0C948732B036584AE176C3769E67D311C45A2614ACC727F`). Ningún cambio fue ejecutado en AWS.


# Diccionario de datos de FAREGAS

Generado desde el esquema real con `herramientas/generar-sql.cjs`. No lo edite a mano.

| Objeto | Cantidad |
|---|---|
| Tablas | 113 |
| Columnas | 1491 |
| Índices | 367 |
| Restricciones | 753 (113 primarias, 290 foráneas, 71 únicas, 271 de validación, 6 de exclusión) |
| Funciones | 31 |
| Triggers | 35 |
| Vistas | 3 |
| Secuencias | 78 |
| Permisos del sistema | 71 |
| Perfiles iniciales | 11 |
| Privilegios de la cuenta de la aplicación | 467 |

**PK** es la clave primaria y **FK** la tabla y columna a la que apunta. "Obligatoria" significa que no admite valores vacíos.

## Índice

- [Usuarios, perfiles y permisos](#usuarios-perfiles-y-permisos): [`fg_usuario`](#fg_usuario), [`fg_usuario_perfil`](#fg_usuario_perfil), [`fg_usuario_planta`](#fg_usuario_planta), [`fg_usuario_sesion`](#fg_usuario_sesion), [`fg_usuario_mfa`](#fg_usuario_mfa), [`fg_usuario_credencial`](#fg_usuario_credencial), [`fg_credencial_custodia`](#fg_credencial_custodia), [`fg_perfil`](#fg_perfil), [`fg_permiso`](#fg_permiso), [`fg_perfil_permiso`](#fg_perfil_permiso), [`fg_perfil_planta`](#fg_perfil_planta)
- [Empresas, sedes y configuración](#empresas-sedes-y-configuración): [`fg_empresa`](#fg_empresa), [`fg_planta`](#fg_planta), [`fg_empresa_facturador`](#fg_empresa_facturador), [`fg_ejecutivo`](#fg_ejecutivo), [`fg_taller_autorizado`](#fg_taller_autorizado)
- [Clientes y vehículos](#clientes-y-vehículos): [`fg_cliente`](#fg_cliente), [`fg_vehiculo`](#fg_vehiculo)
- [Servicios, productos y tarifas](#servicios-productos-y-tarifas): [`fg_categoria_servicio`](#fg_categoria_servicio), [`fg_servicio`](#fg_servicio), [`fg_tarifa`](#fg_tarifa), [`fg_producto_facturacion`](#fg_producto_facturacion), [`fg_producto_sede`](#fg_producto_sede)
- [Descuentos](#descuentos): [`fg_descuento`](#fg_descuento), [`fg_descuentodetalle`](#fg_descuentodetalle), [`fg_descuentocliente`](#fg_descuentocliente), [`fg_descuentocomprobante`](#fg_descuentocomprobante)
- [Certificados](#certificados): [`fg_tipo_certificado`](#fg_tipo_certificado), [`fg_certificado`](#fg_certificado), [`fg_certificado_vehiculo`](#fg_certificado_vehiculo), [`fg_certificado_titular`](#fg_certificado_titular), [`fg_certificado_glp`](#fg_certificado_glp), [`fg_certificado_glp_componente`](#fg_certificado_glp_componente), [`fg_certificado_glp_verificacion`](#fg_certificado_glp_verificacion), [`fg_certificado_gnv`](#fg_certificado_gnv), [`fg_certificado_gnv_componente`](#fg_certificado_gnv_componente), [`fg_certificado_gnv_verificacion`](#fg_certificado_gnv_verificacion), [`fg_certificado_conformidad`](#fg_certificado_conformidad), [`fg_certificado_formato`](#fg_certificado_formato), [`fg_certificado_formato_version`](#fg_certificado_formato_version), [`fg_certificado_version`](#fg_certificado_version)
- [Rectificación, duplicado y esquela](#rectificación-duplicado-y-esquela): [`fg_certificado_duplicado`](#fg_certificado_duplicado), [`fg_certificado_reemplazo`](#fg_certificado_reemplazo), [`fg_certificado_esquela`](#fg_certificado_esquela), [`fg_certificado_esquela_documento`](#fg_certificado_esquela_documento), [`fg_solicitud_operacion`](#fg_solicitud_operacion), [`fg_solicitud_operacion_evento`](#fg_solicitud_operacion_evento)
- [Ventas, caja y pagos](#ventas-caja-y-pagos): [`fg_operacion_comercial`](#fg_operacion_comercial), [`fg_operacion_detalle`](#fg_operacion_detalle), [`fg_operacion_detalle_chip`](#fg_operacion_detalle_chip), [`fg_venta`](#fg_venta), [`fg_venta_detalle`](#fg_venta_detalle), [`fg_orden_pago`](#fg_orden_pago), [`fg_pago`](#fg_pago), [`fg_pago_preparacion`](#fg_pago_preparacion), [`fg_pago_confirmacion`](#fg_pago_confirmacion), [`fg_pago_confirmacion_solicitud`](#fg_pago_confirmacion_solicitud), [`fg_pago_devolucion`](#fg_pago_devolucion), [`fg_pago_devolucion_detalle`](#fg_pago_devolucion_detalle), [`fg_pago_caja_corte`](#fg_pago_caja_corte), [`fg_cuenta_bancaria`](#fg_cuenta_bancaria), [`fg_cuenta_bancaria_rotacion`](#fg_cuenta_bancaria_rotacion)
- [Facturación electrónica](#facturación-electrónica): [`fg_serie_comprobante`](#fg_serie_comprobante), [`fg_facturacion`](#fg_facturacion), [`fg_facturacion_cuota`](#fg_facturacion_cuota), [`fg_facturacion_intento`](#fg_facturacion_intento), [`fg_facturacion_contingencia`](#fg_facturacion_contingencia), [`fg_credito`](#fg_credito), [`fg_debito`](#fg_debito), [`fg_nota_credito_trabajo`](#fg_nota_credito_trabajo), [`fg_documento_anulacion`](#fg_documento_anulacion), [`fg_documento_electronico_operacion`](#fg_documento_electronico_operacion)
- [Chips e inventario](#chips-e-inventario): [`fg_producto_inventariable`](#fg_producto_inventariable), [`fg_producto_inventariable_sede`](#fg_producto_inventariable_sede), [`fg_inventario_cantidad_movimiento`](#fg_inventario_cantidad_movimiento), [`fg_chip`](#fg_chip), [`fg_chip_movimiento`](#fg_chip_movimiento), [`fg_certificado_chip`](#fg_certificado_chip), [`fg_chip_codigo_reserva`](#fg_chip_codigo_reserva), [`fg_chip_inventario_pendiente`](#fg_chip_inventario_pendiente), [`fg_chip_almacen_central`](#fg_chip_almacen_central), [`fg_chip_almacen_central_saldo`](#fg_chip_almacen_central_saldo), [`fg_hoja_tipo`](#fg_hoja_tipo), [`fg_hoja_ingreso`](#fg_hoja_ingreso), [`fg_hoja`](#fg_hoja), [`fg_hoja_taller`](#fg_hoja_taller), [`fg_hoja_punto_venta`](#fg_hoja_punto_venta), [`fg_hoja_venta`](#fg_hoja_venta), [`fg_hoja_venta_linea`](#fg_hoja_venta_linea), [`fg_hoja_movimiento`](#fg_hoja_movimiento)
- [Correlativos, hojas y stickers](#correlativos-hojas-y-stickers): [`fg_correlativo_certificado`](#fg_correlativo_certificado), [`fg_correlativo_certificado_sede`](#fg_correlativo_certificado_sede), [`fg_correlativo_tipo_config`](#fg_correlativo_tipo_config), [`fg_correlativo_sede_config`](#fg_correlativo_sede_config), [`fg_correlativo_saldo`](#fg_correlativo_saldo), [`fg_correlativo_movimiento`](#fg_correlativo_movimiento), [`fg_correlativo_reserva`](#fg_correlativo_reserva), [`fg_correlativo_numero_inutilizado`](#fg_correlativo_numero_inutilizado), [`fg_correlativo_material_pendiente`](#fg_correlativo_material_pendiente), [`fg_correlativo_alerta`](#fg_correlativo_alerta), [`fg_almacen_central_movimiento`](#fg_almacen_central_movimiento), [`fg_almacen_central_saldo`](#fg_almacen_central_saldo), [`fg_almacen_central_tramo`](#fg_almacen_central_tramo), [`fg_correlativo_rectificacion`](#fg_correlativo_rectificacion), [`fg_correlativo_rectificacion_tramo`](#fg_correlativo_rectificacion_tramo), [`fg_correlativo_rectificacion_documento`](#fg_correlativo_rectificacion_documento), [`fg_correlativo_rectificacion_evento`](#fg_correlativo_rectificacion_evento), [`fg_correlativo_ciclo`](#fg_correlativo_ciclo), [`fg_correlativo_reinicio`](#fg_correlativo_reinicio)
- [Auditoría y notificaciones](#auditoría-y-notificaciones): [`fg_auditoria_acceso`](#fg_auditoria_acceso), [`fg_auditoria_config`](#fg_auditoria_config), [`fg_notificacion`](#fg_notificacion), [`fg_notificacion_destinatario`](#fg_notificacion_destinatario)

## Usuarios, perfiles y permisos

### fg_usuario

Cuentas de acceso. La contraseña se guarda con bcrypt.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `username` | varchar(255) | Sí |  | PK |  |
| `user_type` | varchar(31) | Sí |  |  |  |
| `contrasenha` | varchar(255) | Sí |  |  |  |
| `perfil_id` | varchar(255) | No |  | FK a `fg_perfil.clave` |  |
| `persona_nrodocumentoidentidad` | varchar(20) | No |  | FK a `persona.nrodocumentoidentidad` |  |
| `estado` | boolean | No |  |  |  |
| `foto` | text | No |  |  |  |

Índices:

- `idx_fg_usuario_persona_nrodocumento`: `btree (persona_nrodocumentoidentidad) WHERE (persona_nrodocumentoidentidad IS NOT NULL)`

La usan: `fg_certificado`, `fg_certificado_version`, `fg_chip`, `fg_chip_movimiento`, `fg_credencial_custodia`, `fg_credito`, `fg_debito`, `fg_descuento`, `fg_descuentocliente`, `fg_descuentocomprobante`, `fg_descuentodetalle`, `fg_documento_anulacion`, `fg_documento_electronico_operacion`, `fg_ejecutivo`, `fg_inventario_cantidad_movimiento`, `fg_nota_credito_trabajo`, `fg_operacion_comercial`, `fg_solicitud_operacion`, `fg_solicitud_operacion_evento`, `fg_usuario_credencial`, `fg_usuario_mfa`, `fg_usuario_perfil`, `fg_usuario_planta`, `fg_usuario_sesion`, `fg_vehiculo`.

### fg_usuario_perfil

Datos personales y de contacto de cada cuenta.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `usuario_username` | varchar(255) | Sí |  | PK, FK a `fg_usuario.username` |  |
| `tipo_documento_key` | varchar(20) | Sí |  |  |  |
| `nro_documento` | varchar(20) | Sí |  |  |  |
| `nombres` | varchar(200) | No |  |  |  |
| `apellidos` | varchar(200) | No |  |  |  |
| `nombre_razon_social` | varchar(500) | No |  |  |  |
| `pais_key` | varchar(20) | No |  |  |  |
| `departamento_key` | varchar(20) | No |  |  |  |
| `provincia_key` | varchar(20) | No |  |  |  |
| `distrito_key` | varchar(20) | No |  |  |  |
| `direccion` | varchar(500) | No |  |  |  |
| `email` | varchar(150) | No |  |  |  |
| `telefono` | varchar(100) | No |  |  |  |
| `persona_contacto` | varchar(255) | No |  |  |  |
| `fecha_creacion` | timestamptz | Sí | `CURRENT_TIMESTAMP` |  |  |
| `fecha_actualizacion` | timestamptz | Sí | `CURRENT_TIMESTAMP` |  |  |

Reglas:

- `uq_fg_usuario_perfil_documento`: `UNIQUE (tipo_documento_key, nro_documento)`

Índices:

- `idx_fg_usuario_perfil_nombre`: `btree (nombre_razon_social, apellidos, nombres)`

### fg_usuario_planta

Sedes asignadas a cada usuario.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `usuario_username` | varchar(255) | Sí |  | PK, FK a `fg_usuario.username` |  |
| `plantas_key` | varchar(20) | Sí |  | PK, FK a `fg_planta.key` |  |

### fg_usuario_sesion

Sesiones abiertas, renovadas y revocadas.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `usuario_username` | varchar(255) | Sí |  | FK a `fg_usuario.username` |  |
| `logintime_utc` | timestamp | Sí | `timezone('UTC'::text, now())` |  |  |
| `isactive` | boolean | Sí | `true` |  |  |
| `server_name` | varchar(100) | No |  |  |  |
| `clienteip` | varchar(45) | No |  |  |  |
| `logouttime_utc` | timestamp | No |  |  |  |
| `session_jti` | uuid | Sí |  |  |  |
| `revoked_at_utc` | timestamp | No |  |  |  |
| `jwt_jti` | uuid | No |  |  |  |
| `access_expires_utc` | timestamp | No |  |  |  |
| `refresh_token_hash` | text | No |  |  |  |
| `refresh_expires_utc` | timestamp | No |  |  |  |
| `planta_key` | varchar(20) | No |  | FK a `fg_planta.key` |  |

Reglas:

- `fg_usuario_sesion_session_jti_key`: `UNIQUE (session_jti)`

Índices:

- `idx_fg_usuario_sesion_user_active`: `btree (usuario_username, isactive)`
- `ix_fg_usuario_sesion_planta_key`: `btree (planta_key) WHERE (planta_key IS NOT NULL)`

### fg_usuario_mfa

Segundo factor de autenticación, cifrado.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `username` | varchar(100) | Sí |  | PK, FK a `fg_usuario.username` |  |
| `activo` | boolean | Sí | `false` |  |  |
| `secreto_cifrado` | text | No |  |  |  |
| `secreto_iv` | varchar(64) | No |  |  |  |
| `secreto_tag` | varchar(64) | No |  |  |  |
| `codigos_recuperacion` | jsonb | Sí | `'[]'::jsonb` |  |  |
| `ultimo_paso_usado` | bigint | No |  |  |  |
| `enrolado_en` | timestamptz | No |  |  |  |
| `actualizado_en` | timestamptz | Sí | `CURRENT_TIMESTAMP` |  |  |

Índices:

- `idx_fg_usuario_mfa_username`: `btree (lower((username)::text))`

### fg_usuario_credencial

Historial del estado de las contraseñas, sin guardarlas.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | integer | Sí | automático | PK |  |
| `username` | varchar(100) | Sí |  | FK a `fg_usuario.username` |  |
| `estado_credencial` | varchar(50) | Sí |  |  |  |
| `tipo_operacion` | varchar(50) | Sí |  |  |  |
| `fecha_modificacion` | timestamptz | Sí | `CURRENT_TIMESTAMP` |  |  |
| `responsable` | varchar(100) | Sí |  |  |  |
| `cambiada_posteriormente` | boolean | No | `false` |  |  |
| `necesita_restablecimiento` | boolean | No | `false` |  |  |
| `observaciones` | text | No |  |  |  |

Reglas:

- `fg_usuario_credencial_username_key`: `UNIQUE (username)`

Índices:

- `idx_fg_usuario_credencial_username`: `btree (lower((username)::text))`

### fg_credencial_custodia

Copia cifrada de credenciales para su entrega autorizada.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | integer | Sí | automático | PK |  |
| `username` | varchar(100) | Sí |  | FK a `fg_usuario.username` |  |
| `ciphertext` | text | Sí |  |  |  |
| `iv` | varchar(64) | Sí |  |  |  |
| `tag` | varchar(64) | Sí |  |  |  |
| `algoritmo` | varchar(30) | Sí | `'aes-256-gcm'::character varying` |  |  |
| `version_clave` | integer | Sí | `1` |  |  |
| `origen` | varchar(50) | Sí | `'ADMINISTRACION_USUARIOS'::character varying` |  |  |
| `creado_por` | varchar(100) | Sí |  |  |  |
| `fecha_creacion` | timestamptz | Sí | `CURRENT_TIMESTAMP` |  |  |
| `fecha_actualizacion` | timestamptz | Sí | `CURRENT_TIMESTAMP` |  |  |

Reglas:

- `fg_credencial_custodia_username_key`: `UNIQUE (username)`

Índices:

- `idx_fg_credencial_custodia_username`: `btree (lower((username)::text))`

### fg_perfil

Perfiles de acceso.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `clave` | varchar(255) | Sí |  | PK |  |
| `nombre` | varchar(255) | Sí |  |  |  |
| `visible` | boolean | No |  |  |  |

La usan: `fg_perfil_permiso`, `fg_perfil_planta`, `fg_usuario`.

### fg_permiso

Catálogo de permisos del sistema.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `clave` | varchar(100) | Sí |  | PK |  |
| `nombre` | varchar(200) | Sí |  |  |  |
| `modulo` | varchar(100) | Sí |  |  |  |
| `descripcion` | text | No |  |  |  |
| `activo` | boolean | Sí | `true` |  |  |

La usan: `fg_perfil_permiso`.

### fg_perfil_permiso

Permisos concedidos a cada perfil.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `perfil_clave` | varchar(255) | Sí |  | PK, FK a `fg_perfil.clave` |  |
| `permiso_clave` | varchar(100) | Sí |  | PK, FK a `fg_permiso.clave` |  |
| `created_at` | timestamptz | Sí | `now()` |  |  |

Índices:

- `idx_fg_perfil_permiso_perfil`: `btree (perfil_clave)`
- `idx_fg_perfil_permiso_permiso`: `btree (permiso_clave)`

### fg_perfil_planta

Sedes que abarca cada perfil.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `perfil_clave` | varchar(255) | Sí |  | PK, FK a `fg_perfil.clave` |  |
| `planta_key` | varchar(20) | Sí |  | PK, FK a `fg_planta.key` |  |

## Empresas, sedes y configuración

### fg_empresa

Empresas emisoras y sus datos de contacto.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `key` | varchar | Sí |  | PK |  |
| `nombre` | varchar | Sí |  |  |  |
| `ruc` | varchar | No |  |  |  |
| `direccion` | varchar | No |  |  |  |
| `telefono` | varchar | No |  |  |  |
| `cuenta_banco_nacion` | varchar | No |  |  |  |
| `activo` | boolean | Sí | `true` |  |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `fecha_modificacion` | timestamp | No |  |  |  |

Reglas:

- `chk_fg_empresa_key`: `CHECK ((btrim((key)::text) <> ''::text))`
- `chk_fg_empresa_nombre`: `CHECK ((btrim((nombre)::text) <> ''::text))`
- `chk_fg_empresa_ruc`: `CHECK (((ruc IS NULL) OR ((ruc)::text ~ '^[0-9]{11}$'::text)))`

Índices:

- `idx_fg_empresa_listado`: `btree (activo DESC, nombre)`
- `uq_fg_empresa_ruc`: `UNIQUE btree (ruc) WHERE (ruc IS NOT NULL)`

La usan: `fg_credito`, `fg_cuenta_bancaria`, `fg_debito`, `fg_empresa_facturador`, `fg_facturacion`, `fg_facturacion_contingencia`, `fg_nota_credito_trabajo`, `fg_planta`, `fg_serie_comprobante`, `fg_solicitud_operacion`.

### fg_planta

Sedes, con su dirección, teléfono y correo corporativo.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `key` | varchar(20) | Sí |  | PK |  |
| `nombre` | varchar(150) | Sí |  |  |  |
| `direccion` | varchar(500) | No |  |  |  |
| `telefono` | varchar(255) | No |  |  |  |
| `activo` | boolean | Sí | `true` |  |  |
| `empresa_key` | varchar | Sí |  | FK a `fg_empresa.key` |  |
| `correo` | varchar(255) | No |  |  |  |

Índices:

- `idx_fg_planta_empresa`: `btree (empresa_key, activo, nombre)`

La usan: `fg_almacen_central_movimiento`, `fg_certificado`, `fg_certificado_duplicado`, `fg_certificado_esquela`, `fg_certificado_gnv`, `fg_certificado_reemplazo`, `fg_chip`, `fg_chip_almacen_central`, `fg_chip_codigo_reserva`, `fg_chip_inventario_pendiente`, `fg_chip_movimiento`, `fg_correlativo_alerta`, `fg_correlativo_certificado`, `fg_correlativo_certificado_sede`, `fg_correlativo_material_pendiente`, `fg_correlativo_movimiento`, `fg_correlativo_rectificacion_documento`, `fg_correlativo_rectificacion_tramo`, `fg_correlativo_reserva`, `fg_correlativo_saldo`, `fg_correlativo_sede_config`, `fg_credito`, `fg_debito`, `fg_descuento`, `fg_descuentocliente`, `fg_descuentodetalle`, `fg_facturacion`, `fg_facturacion_contingencia`, `fg_hoja_ingreso`, `fg_hoja_movimiento`, `fg_hoja_punto_venta`, `fg_hoja_venta`, `fg_inventario_cantidad_movimiento`, `fg_nota_credito_trabajo`, `fg_operacion_comercial`, `fg_pago_confirmacion`, `fg_pago_devolucion`, `fg_perfil_planta`, `fg_producto_inventariable_sede`, `fg_producto_sede`, `fg_serie_comprobante`, `fg_solicitud_operacion`, `fg_taller_autorizado`, `fg_tarifa`, `fg_usuario_planta`, `fg_usuario_sesion`.

### fg_empresa_facturador

Proveedor de facturación por empresa y entorno.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `empresa_key` | varchar | Sí |  | FK a `fg_empresa.key` |  |
| `proveedor` | varchar(30) | Sí | `'NUBEFACT'::character varying` |  |  |
| `entorno` | varchar(20) | Sí | `'DEMO'::character varying` |  |  |
| `credencial_clave` | varchar(80) | Sí |  |  | Identificador de variables de entorno; nunca contiene ruta ni token. |
| `activo` | boolean | Sí | `true` |  |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `fecha_modificacion` | timestamp | No |  |  |  |

Reglas:

- `ck_fg_empresa_facturador_credencial`: `CHECK (((credencial_clave)::text ~ '^[A-Z0-9_]+$'::text))`
- `ck_fg_empresa_facturador_entorno`: `CHECK (((entorno)::text = ANY (ARRAY[('DEMO'::character varying)::text, ('PRODUCCION'::character varying)::text])))`
- `ck_fg_empresa_facturador_proveedor`: `CHECK (((proveedor)::text = 'NUBEFACT'::text))`
- `uq_fg_empresa_facturador`: `UNIQUE (empresa_key, proveedor, entorno)`
- `uq_fg_empresa_facturador_credencial`: `UNIQUE (proveedor, entorno, credencial_clave)`

Índices:

- `idx_fg_empresa_facturador_activo`: `btree (empresa_key, proveedor, entorno, activo)`

### fg_ejecutivo

Ejecutivos comerciales vinculados a descuentos.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `username` | varchar(255) | No |  | FK a `fg_usuario.username` |  |
| `nombre` | varchar(200) | Sí |  |  |  |
| `activo` | boolean | Sí | `true` |  |  |
| `usuario_creacion` | varchar(255) | Sí |  | FK a `fg_usuario.username` |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `usuario_modificacion` | varchar(255) | No |  | FK a `fg_usuario.username` |  |
| `fecha_modificacion` | timestamp | No |  |  |  |

Reglas:

- `ck_fg_ejecutivo_nombre`: `CHECK ((btrim((nombre)::text) <> ''::text))`

Índices:

- `uq_fg_ejecutivo_nombre`: `UNIQUE btree (lower(btrim((nombre)::text)))`

La usan: `fg_descuento`.

### fg_taller_autorizado

Talleres autorizados para GLP y GNV.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `ruc` | varchar(11) | No |  |  |  |
| `razon_social` | varchar(300) | Sí |  |  |  |
| `nombre_comercial` | varchar(300) | No |  |  |  |
| `sede` | varchar(200) | No |  |  |  |
| `direccion` | varchar(500) | No |  |  |  |
| `codigo_autorizacion` | varchar(100) | No |  |  |  |
| `estado` | boolean | Sí | `true` |  |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `fecha_modificacion` | timestamp | No |  |  |  |
| `planta_key` | varchar(20) | No |  | FK a `fg_planta.key` |  |

Índices:

- `uq_fg_taller_autorizado_planta`: `UNIQUE btree (planta_key) WHERE (planta_key IS NOT NULL)`

La usan: `fg_certificado_glp`, `fg_certificado_gnv`.

## Clientes y vehículos

### fg_cliente

Clientes registrados por documento.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `tipo_documento` | varchar(10) | Sí |  |  |  |
| `nro_documento` | varchar(20) | Sí |  |  |  |
| `nombre_razon_social` | varchar(300) | Sí |  |  |  |
| `direccion` | varchar(500) | No |  |  |  |
| `telefono` | varchar(30) | No |  |  |  |
| `correo` | varchar(200) | No |  |  |  |
| `estado` | boolean | Sí | `true` |  |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `fecha_modificacion` | timestamp | No |  |  |  |

Reglas:

- `fg_cliente_tipo_documento_nro_documento_key`: `UNIQUE (tipo_documento, nro_documento)`

La usan: `fg_certificado`, `fg_certificado_titular`, `fg_operacion_comercial`.

### fg_vehiculo

Últimos datos técnicos conocidos de cada placa.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `placa` | varchar(255) | Sí |  |  |  |
| `placa_normalizada` | varchar(255) | No | `upper(btrim((placa)::text))` |  |  |
| `categoria` | varchar(255) | No |  |  |  |
| `clase` | varchar(255) | No |  |  |  |
| `marca` | varchar(255) | No |  |  |  |
| `modelo` | varchar(255) | No |  |  |  |
| `version` | varchar(255) | No |  |  |  |
| `anio_fabricacion` | varchar(10) | No |  |  |  |
| `anio_modelo` | varchar(10) | No |  |  |  |
| `vin` | varchar(255) | No |  |  |  |
| `serie_chasis` | varchar(255) | No |  |  |  |
| `numero_motor` | varchar(255) | No |  |  |  |
| `combustible` | varchar(255) | No |  |  |  |
| `color` | varchar(255) | No |  |  |  |
| `carroceria` | varchar(255) | No |  |  |  |
| `numero_cilindros` | varchar(50) | No |  |  |  |
| `cilindrada` | varchar(50) | No |  |  |  |
| `numero_ejes` | varchar(50) | No |  |  |  |
| `numero_ruedas` | varchar(50) | No |  |  |  |
| `numero_asientos` | varchar(50) | No |  |  |  |
| `numero_pasajeros` | varchar(50) | No |  |  |  |
| `longitud` | varchar(50) | No |  |  |  |
| `ancho` | varchar(50) | No |  |  |  |
| `alto` | varchar(50) | No |  |  |  |
| `peso_neto` | varchar(50) | No |  |  |  |
| `peso_bruto` | varchar(50) | No |  |  |  |
| `carga_util` | varchar(50) | No |  |  |  |
| `potencia` | varchar(100) | No |  |  |  |
| `formula_rodante` | varchar(50) | No |  |  |  |
| `fuente_ultima` | varchar(20) | Sí |  |  |  |
| `certificado_origen_id` | bigint | No |  | FK a `fg_certificado.id` |  |
| `confirmado` | boolean | Sí | `false` |  |  |
| `usuario_creacion` | varchar(255) | Sí |  | FK a `fg_usuario.username` |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `usuario_modificacion` | varchar(255) | No |  | FK a `fg_usuario.username` |  |
| `fecha_modificacion` | timestamp | No |  |  |  |

Reglas:

- `ck_fg_vehiculo_fuente`: `CHECK (((fuente_ultima)::text = ANY (ARRAY[('FARENET'::character varying)::text, ('FAREGAS'::character varying)::text, ('MANUAL'::character varying)::text])))`
- `ck_fg_vehiculo_placa_no_vacia`: `CHECK ((btrim((placa)::text) <> ''::text))`
- `uq_fg_vehiculo_placa_normalizada`: `UNIQUE (placa_normalizada)`

Índices:

- `idx_fg_vehiculo_numero_motor`: `btree (upper((numero_motor)::text)) WHERE (numero_motor IS NOT NULL)`
- `idx_fg_vehiculo_vin`: `btree (upper((vin)::text)) WHERE (vin IS NOT NULL)`

## Servicios, productos y tarifas

### fg_categoria_servicio

Categorías de servicio.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | integer | Sí | automático | PK |  |
| `codigo` | varchar(50) | Sí |  |  |  |
| `nombre` | varchar(100) | Sí |  |  |  |
| `descripcion` | text | No |  |  |  |
| `activo` | boolean | Sí | `true` |  |  |
| `orden` | integer | Sí | `0` |  |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `fecha_modificacion` | timestamp | No |  |  |  |

Reglas:

- `uk_fg_categoria_servicio_codigo`: `UNIQUE (codigo)`

La usan: `fg_producto_facturacion`, `fg_servicio`.

### fg_servicio

Servicios ofrecidos, con su flujo y detracción.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | integer | Sí | automático | PK |  |
| `codigo` | varchar(50) | Sí |  |  |  |
| `nombre` | varchar(150) | Sí |  |  |  |
| `familia` | varchar(50) | Sí |  |  |  |
| `tipo_certificado_clave` | varchar(50) | No |  | FK a `fg_tipo_certificado.clave` |  |
| `modalidad` | varchar(50) | No |  |  |  |
| `requiere_certificado` | boolean | Sí | `true` |  |  |
| `requiere_vehiculo` | boolean | Sí | `true` |  |  |
| `activo` | boolean | Sí | `true` |  |  |
| `orden` | integer | Sí | `0` |  |  |
| `categoria_id` | integer | Sí |  | FK a `fg_categoria_servicio.id` |  |
| `tipo_flujo` | varchar(30) | Sí |  |  |  |
| `formato_id` | integer | No |  | FK a `fg_certificado_formato.id` |  |
| `sujeto_detraccion` | boolean | No |  |  |  |
| `detraccion_codigo` | varchar(10) | No |  |  |  |
| `detraccion_porcentaje` | numeric(5,2) | No |  |  |  |

Reglas:

- `ck_fg_servicio_tipo_flujo`: `CHECK (((tipo_flujo)::text = ANY (ARRAY[('CERTIFICACION'::character varying)::text, ('SERVICIO_COMPLEMENTARIO'::character varying)::text, ('VEHICULAR_EXISTENTE'::character varying)::text, ('TALLER_INSPECCION'::character varying)::text, ('PRODUCTO_SOLAMENTE'::character varying)::text])))`
- `fg_servicio_codigo_key`: `UNIQUE (codigo)`

Índices:

- `idx_fg_servicio_categoria`: `btree (categoria_id)`

La usan: `fg_descuentodetalle`, `fg_operacion_detalle`, `fg_tarifa`.

### fg_tarifa

Precio de cada servicio por sede.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | integer | Sí | automático | PK |  |
| `planta_key` | varchar(20) | Sí |  | FK a `fg_planta.key` |  |
| `codigo` | varchar(50) | Sí |  |  |  |
| `familia` | varchar(30) | Sí |  |  |  |
| `nombre` | varchar(150) | Sí |  |  |  |
| `tipo_certificado_clave` | varchar(50) | No |  |  |  |
| `modalidad` | varchar(20) | No |  |  |  |
| `precio` | numeric(10,2) | Sí |  |  |  |
| `activo` | boolean | Sí | `true` |  |  |
| `orden` | integer | Sí | `0` |  |  |
| `servicio_id` | integer | Sí |  | FK a `fg_servicio.id` |  |
| `producto_facturacion_id` | bigint | No |  | FK a `fg_producto_facturacion.id` |  |

Reglas:

- `chk_fg_tarifa_precio_positivo`: `CHECK ((precio > (0)::numeric))`
- `uk_fg_tarifa_planta_codigo`: `UNIQUE (planta_key, codigo)`

Índices:

- `idx_fg_tarifa_producto_facturacion`: `btree (producto_facturacion_id)`
- `idx_fg_tarifa_servicio`: `btree (servicio_id)`
- `uk_fg_tarifa_planta_servicio`: `UNIQUE btree (planta_key, servicio_id)`

La usan: `fg_operacion_detalle`.

### fg_producto_facturacion

Productos y servicios fiscales usados en los comprobantes.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `codigo_sku` | varchar(120) | Sí |  |  |  |
| `descripcion` | varchar(300) | Sí |  |  |  |
| `tipo_producto` | varchar(50) | No |  |  |  |
| `categoria_dms` | varchar(200) | No |  |  |  |
| `cuenta_por_cobrar` | varchar(200) | No |  |  |  |
| `unidad` | varchar(20) | No |  |  |  |
| `precio_unitario` | numeric(14,4) | No |  |  |  |
| `precio_referencia` | numeric(14,4) | No |  |  | Precio de venta unitario del maestro comercial; no reemplaza la tarifa por sede. |
| `valor_referencial_unitario` | numeric(14,4) | No |  |  |  |
| `codigo_clasificacion_sunat` | varchar(30) | No |  |  |  |
| `tipo_afectacion_igv` | varchar(10) | No |  |  |  |
| `porcentaje_isc` | numeric(8,4) | No |  |  |  |
| `disponible_pos` | boolean | Sí | `false` |  |  |
| `es_para_venta` | boolean | Sí | `true` |  |  |
| `es_para_compra` | boolean | Sí | `false` |  |  |
| `tiene_icbper` | boolean | Sí | `false` |  |  |
| `activo` | boolean | Sí | `true` |  |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `fecha_modificacion` | timestamp | No |  |  |  |
| `categoria_id` | integer | No |  | FK a `fg_categoria_servicio.id` | Categoría funcional principal del producto fiscal. Puede ser NULL solo para datos históricos pendientes de clasificación. |
| `requiere_chip` | boolean | Sí | `false` |  |  |
| `producto_chip_id` | bigint | No |  | FK a `fg_producto_inventariable.id` |  |
| `precio_chip` | numeric(12,2) | No |  |  |  |
| `codigo_barras` | varchar(120) | No |  |  | Código de barras opcional proveniente del maestro comercial DMS. |
| `codigo_afectacion_isc` | varchar(20) | No |  |  | Código de afectación ISC opcional del maestro fiscal DMS. |
| `imagen_url` | text | No |  |  | URL opcional de la imagen del producto; no almacena binarios. |
| `sujeto_detraccion` | boolean | No |  |  |  |
| `detraccion_codigo` | varchar(10) | No |  |  |  |
| `detraccion_porcentaje` | numeric(5,2) | No |  |  |  |
| `naturaleza_spot` | varchar(20) | No |  |  | Naturaleza fiscal según SUNAT SPOT: BIEN o SERVICIO. Permite que productos comerciales tributen como servicios bajo código 037 (12%). |

Reglas:

- `chk_fg_producto_facturacion_afectacion`: `CHECK (((tipo_afectacion_igv IS NULL) OR ((tipo_afectacion_igv)::text ~ '^[0-9]{2}$'::text)))`
- `chk_fg_producto_facturacion_descripcion`: `CHECK ((btrim((descripcion)::text) <> ''::text))`
- `chk_fg_producto_facturacion_naturaleza_spot`: `CHECK (((naturaleza_spot IS NULL) OR ((naturaleza_spot)::text = ANY (ARRAY[('BIEN'::character varying)::text, ('SERVICIO'::character varying)::text]))))`
- `chk_fg_producto_facturacion_porcentaje_isc`: `CHECK (((porcentaje_isc IS NULL) OR (porcentaje_isc >= (0)::numeric)))`
- `chk_fg_producto_facturacion_precio_referencia`: `CHECK (((precio_referencia IS NULL) OR (precio_referencia >= (0)::numeric)))`
- `chk_fg_producto_facturacion_precio_unitario`: `CHECK (((precio_unitario IS NULL) OR (precio_unitario >= (0)::numeric)))`
- `chk_fg_producto_facturacion_sku`: `CHECK ((btrim((codigo_sku)::text) <> ''::text))`
- `chk_fg_producto_facturacion_valor_referencial`: `CHECK (((valor_referencial_unitario IS NULL) OR (valor_referencial_unitario >= (0)::numeric)))`
- `ck_fg_producto_facturacion_chip`: `CHECK ((((requiere_chip = true) AND (producto_chip_id IS NOT NULL)) OR ((requiere_chip = false) AND (producto_chip_id IS NULL))))`
- `ck_fg_producto_facturacion_precio_chip`: `CHECK (((precio_chip IS NULL) OR (precio_chip >= (0)::numeric)))`
- `uk_fg_producto_facturacion_sku`: `UNIQUE (codigo_sku)`

Índices:

- `idx_fg_producto_facturacion_categoria`: `btree (categoria_id, activo)`
- `idx_fg_producto_facturacion_descripcion`: `btree (descripcion)`
- `idx_fg_producto_facturacion_filtros`: `btree (activo, es_para_venta, unidad)`

La usan: `fg_certificado`, `fg_hoja_tipo`, `fg_operacion_detalle`, `fg_producto_inventariable`, `fg_producto_inventariable_sede`, `fg_producto_sede`, `fg_tarifa`.

### fg_producto_sede

Precio y disponibilidad del producto fiscal por sede.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `planta_key` | varchar | Sí |  | FK a `fg_planta.key` |  |
| `producto_facturacion_id` | bigint | Sí |  | FK a `fg_producto_facturacion.id` |  |
| `precio` | numeric(14,2) | Sí |  |  |  |
| `activo` | boolean | Sí | `true` |  |  |
| `orden` | integer | Sí | `0` |  |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `fecha_modificacion` | timestamp | No |  |  |  |

Reglas:

- `ck_fg_producto_sede_orden`: `CHECK ((orden >= 0))`
- `ck_fg_producto_sede_precio`: `CHECK ((precio > (0)::numeric))`
- `uq_fg_producto_sede`: `UNIQUE (planta_key, producto_facturacion_id)`

Índices:

- `ix_fg_producto_sede_catalogo`: `btree (planta_key, activo, orden, producto_facturacion_id)`

## Descuentos

### fg_descuento

Campañas, convenios y cortesías.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `codigo` | varchar | Sí |  |  |  |
| `nombre` | varchar | Sí |  |  |  |
| `tipo` | varchar | Sí |  |  | Tipo de campaña FAREGAS: CAMPANA, ALIANZA, CONVENIO o PROMOCION |
| `empresa_aliada_ruc` | varchar | No |  |  |  |
| `empresa_aliada_nombre` | varchar | No |  |  |  |
| `tipo_calculo` | varchar | No |  |  |  |
| `valor` | numeric(14,2) | No |  |  |  |
| `fecha_inicio` | timestamp | Sí |  |  |  |
| `fecha_fin` | timestamp | Sí |  |  |  |
| `planta_key` | varchar | No |  | FK a `fg_planta.key` |  |
| `activo` | boolean | Sí | `true` |  |  |
| `usuario_creacion` | varchar | Sí |  | FK a `fg_usuario.username` |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `usuario_modificacion` | varchar | No |  | FK a `fg_usuario.username` |  |
| `fecha_modificacion` | timestamp | No |  |  |  |
| `ejecutivo` | varchar(150) | No |  |  | Nombre histórico del ejecutivo al momento de registrar el descuento |
| `ejecutivo_id` | bigint | No |  | FK a `fg_ejecutivo.id` | Ejecutivo FAREGAS relacionado con la alianza |

Reglas:

- `chk_fg_descuento_fechas`: `CHECK ((fecha_fin >= fecha_inicio))`
- `chk_fg_descuento_porcentaje`: `CHECK ((((tipo_calculo)::text = 'MONTO'::text) OR (((tipo_calculo)::text = 'PORCENTAJE'::text) AND (valor <= (100)::numeric))))`
- `chk_fg_descuento_tipo`: `CHECK (((tipo)::text = ANY (ARRAY[('CAMPANA'::character varying)::text, ('ALIANZA'::character varying)::text, ('CONVENIO'::character varying)::text, ('PROMOCION'::character varying)::text])))`
- `chk_fg_descuento_tipo_calculo`: `CHECK (((tipo_calculo)::text = ANY (ARRAY[('MONTO'::character varying)::text, ('PORCENTAJE'::character varying)::text])))`
- `chk_fg_descuento_valor`: `CHECK ((valor > (0)::numeric))`

Índices:

- `ix_fg_descuento_ejecutivo`: `btree (ejecutivo_id) WHERE (ejecutivo_id IS NOT NULL)`
- `uq_fg_descuento_codigo_upper`: `UNIQUE btree (upper(btrim((codigo)::text)))`

La usan: `fg_descuentocliente`, `fg_descuentocomprobante`, `fg_descuentodetalle`.

### fg_descuentodetalle

Valor del descuento por servicio.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `descuento_id` | bigint | Sí |  | FK a `fg_descuento.id` |  |
| `servicio_id` | integer | Sí |  | FK a `fg_servicio.id` |  |
| `tipo_calculo` | varchar | No |  |  |  |
| `valor` | numeric(14,2) | No |  |  |  |
| `precio_minimo` | numeric(14,2) | No |  |  |  |
| `activo` | boolean | Sí | `true` |  |  |
| `usuario_creacion` | varchar | Sí |  | FK a `fg_usuario.username` |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `usuario_modificacion` | varchar | No |  | FK a `fg_usuario.username` |  |
| `fecha_modificacion` | timestamp | No |  |  |  |
| `descuento_cliente_id` | bigint | No |  | FK a `fg_descuentocliente.id` |  |
| `planta_key` | varchar | No |  | FK a `fg_planta.key` |  |
| `valor_contado` | numeric(14,2) | No |  |  |  |
| `valor_credito` | numeric(14,2) | No |  |  |  |

Reglas:

- `chk_fg_descuentodetalle_precio_min`: `CHECK (((precio_minimo IS NULL) OR (precio_minimo >= (0)::numeric)))`
- `chk_fg_descuentodetalle_regla_compartida`: `CHECK (((descuento_cliente_id IS NOT NULL) OR ((planta_key IS NOT NULL) AND ((tipo_calculo)::text = ANY (ARRAY[('FLAT'::character varying)::text, ('MONTO'::character varying)::text, ('PORCENTAJE'::character varying)::text])) AND ((((tipo_calculo)::text = 'FLAT'::text) AND (valor IS NULL) AND ((valor_contado IS NOT NULL) OR (valor_credito IS NOT NULL)) AND ((valor_contado IS NULL) OR (valor_contado > (0)::numeric)) AND ((valor_credito IS NULL) OR (valor_credito > (0)::numeric))) OR (((tipo_calculo)::text = 'MONTO'::text) AND (valor > (0)::numeric) AND (valor_contado IS NULL) AND (valor_credito IS NULL)) OR (((tipo_calculo)::text = 'PORCENTAJE'::text) AND (valor > (0)::numeric) AND (valor <= (100)::numeric) AND (valor_contado IS NULL) AND (valor_credito IS NULL))))))`
- `chk_fg_descuentodetalle_valor`: `CHECK (((valor IS NULL) OR (valor > (0)::numeric)))`

Índices:

- `idx_fg_descuentodetalle_codigo`: `btree (descuento_cliente_id)`
- `idx_fg_descuentodetalle_planta_servicio`: `btree (planta_key, servicio_id)`
- `uq_fg_descuentodetalle_descuento_sede_servicio`: `UNIQUE btree (descuento_id, planta_key, servicio_id) WHERE (descuento_cliente_id IS NULL)`

### fg_descuentocliente

Descuentos asignados a un cliente o placa.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `descuento_id` | bigint | Sí |  | FK a `fg_descuento.id` |  |
| `codigo` | varchar | Sí |  |  |  |
| `tipo_documento` | varchar | No |  |  |  |
| `nro_documento` | varchar | No |  |  |  |
| `placa` | varchar | No |  |  |  |
| `fecha_inicio` | timestamp | No |  |  |  |
| `fecha_fin` | timestamp | No |  |  |  |
| `max_usos` | integer | Sí | `1` |  |  |
| `usos_realizados` | integer | Sí | `0` |  |  |
| `activo` | boolean | Sí | `true` |  |  |
| `usuario_creacion` | varchar | Sí |  | FK a `fg_usuario.username` |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `usuario_modificacion` | varchar | No |  | FK a `fg_usuario.username` |  |
| `fecha_modificacion` | timestamp | No |  |  |  |
| `planta_key` | varchar | No |  | FK a `fg_planta.key` |  |
| `tipo_calculo` | varchar | No |  |  |  |
| `valor_contado` | numeric(14,2) | No |  |  |  |
| `valor_credito` | numeric(14,2) | No |  |  |  |

Reglas:

- `chk_fg_descuentocliente_fechas`: `CHECK ((((fecha_inicio IS NULL) AND (fecha_fin IS NULL)) OR (fecha_fin >= fecha_inicio)))`
- `chk_fg_descuentocliente_tipo_calculo`: `CHECK (((tipo_calculo IS NULL) OR ((tipo_calculo)::text = ANY (ARRAY[('FLAT'::character varying)::text, ('MONTO'::character varying)::text, ('PORCENTAJE'::character varying)::text]))))`
- `chk_fg_descuentocliente_tipo_doc`: `CHECK (((tipo_documento IS NULL) OR ((tipo_documento)::text = ANY (ARRAY[('DNI'::character varying)::text, ('RUC'::character varying)::text]))))`
- `chk_fg_descuentocliente_usos`: `CHECK (((max_usos > 0) AND (usos_realizados >= 0) AND (usos_realizados <= max_usos)))`
- `chk_fg_descuentocliente_valores`: `CHECK ((((valor_contado IS NULL) OR (valor_contado > (0)::numeric)) AND ((valor_credito IS NULL) OR (valor_credito > (0)::numeric)) AND (((tipo_calculo)::text <> 'PORCENTAJE'::text) OR (((valor_contado IS NULL) OR (valor_contado <= (100)::numeric)) AND ((valor_credito IS NULL) OR (valor_credito <= (100)::numeric))))))`

Índices:

- `idx_fg_descuentocliente_doc`: `btree (nro_documento)`
- `idx_fg_descuentocliente_placa`: `btree (placa)`
- `idx_fg_descuentocliente_planta`: `btree (planta_key)`
- `uq_fg_descuentocliente_codigo_upper`: `UNIQUE btree (upper(btrim((codigo)::text)))`

La usan: `fg_descuentocomprobante`, `fg_descuentodetalle`.

### fg_descuentocomprobante

Descuentos reservados o aplicados en un cobro.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `descuento_cliente_id` | bigint | No |  | FK a `fg_descuentocliente.id` |  |
| `certificado_id` | bigint | Sí |  | FK a `fg_certificado.id` |  |
| `orden_pago_id` | bigint | No |  | FK a `fg_orden_pago.id` |  |
| `facturacion_id` | bigint | No |  | FK a `fg_facturacion.id` |  |
| `importe_original` | numeric(14,2) | Sí |  |  |  |
| `importe_descuento` | numeric(14,2) | Sí |  |  |  |
| `importe_final` | numeric(14,2) | Sí |  |  |  |
| `estado` | varchar | Sí |  |  |  |
| `reservado_hasta` | timestamp | Sí |  |  |  |
| `fecha_aplicacion` | timestamp | No |  |  |  |
| `usuario_creacion` | varchar | Sí |  | FK a `fg_usuario.username` |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `usuario_modificacion` | varchar | No |  | FK a `fg_usuario.username` |  |
| `fecha_modificacion` | timestamp | No |  |  |  |
| `descuento_id` | bigint | No |  | FK a `fg_descuento.id` |  |

Reglas:

- `chk_fg_descom_descuento_ref`: `CHECK (((descuento_id IS NOT NULL) OR (descuento_cliente_id IS NOT NULL)))`
- `chk_fg_descom_estado`: `CHECK (((estado)::text = ANY (ARRAY[('RESERVADO'::character varying)::text, ('APLICADO'::character varying)::text, ('LIBERADO'::character varying)::text, ('ANULADO'::character varying)::text])))`
- `chk_fg_descom_importes`: `CHECK (((importe_original >= importe_descuento) AND (importe_final = (importe_original - importe_descuento)) AND (importe_final >= (0)::numeric)))`

Índices:

- `idx_fg_descom_cert`: `btree (certificado_id)`
- `idx_fg_descom_descli`: `btree (descuento_cliente_id)`
- `idx_fg_descom_descuento_id`: `btree (descuento_id)`
- `idx_fg_descom_estado`: `btree (estado)`
- `uq_fg_descom_certificado_activo`: `UNIQUE btree (certificado_id) WHERE ((estado)::text = ANY (ARRAY[('RESERVADO'::character varying)::text, ('APLICADO'::character varying)::text]))`

## Certificados

### fg_tipo_certificado

Tipos de certificado y su código DG.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `clave` | varchar(30) | Sí |  | PK |  |
| `nombre` | varchar(100) | Sí |  |  |  |
| `descripcion` | varchar(300) | No |  |  |  |
| `activo` | boolean | Sí | `true` |  |  |
| `entidad_certificadora_nombre` | varchar(300) | No |  |  |  |
| `resolucion_directoral` | varchar(150) | No |  |  |  |
| `domicilio_fiscal` | varchar(500) | No |  |  |  |
| `telefono` | varchar(30) | No |  |  |  |
| `lugar_emision` | varchar(150) | No |  |  |  |
| `codigo` | varchar(2) | Sí |  |  |  |
| `ancho_correlativo` | smallint | No |  |  |  |

Reglas:

- `ck_fg_tipo_certificado_ancho_correlativo`: `CHECK (((ancho_correlativo IS NULL) OR ((ancho_correlativo >= 1) AND (ancho_correlativo <= 12))))`
- `fg_tipo_certificado_codigo_key`: `UNIQUE (codigo)`

La usan: `fg_almacen_central_movimiento`, `fg_certificado`, `fg_correlativo_certificado`, `fg_correlativo_certificado_sede`, `fg_correlativo_rectificacion`, `fg_correlativo_tipo_config`, `fg_servicio`.

### fg_certificado

Certificados, desde el borrador hasta la emisión o anulación.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `tipo_certificado_clave` | varchar(30) | Sí |  | FK a `fg_tipo_certificado.clave` |  |
| `numero_certificado` | varchar(50) | No |  |  |  |
| `cliente_id` | bigint | No |  | FK a `fg_cliente.id` |  |
| `planta_key` | varchar(20) | Sí |  | FK a `fg_planta.key` |  |
| `fecha_emision` | date | No |  |  |  |
| `estado` | varchar(30) | No |  |  |  |
| `observaciones` | text | No |  |  |  |
| `usuario_creacion` | varchar(255) | Sí |  | FK a `fg_usuario.username` |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `usuario_modificacion` | varchar(255) | No |  | FK a `fg_usuario.username` |  |
| `fecha_modificacion` | timestamp | No |  |  |  |
| `entidad_certificadora_nombre` | varchar(300) | No |  |  |  |
| `resolucion_directoral` | varchar(150) | No |  |  |  |
| `domicilio_fiscal` | varchar(500) | No |  |  |  |
| `telefono_certificadora` | varchar(30) | No |  |  |  |
| `lugar_emision` | varchar(150) | No |  |  |  |
| `tarifa_codigo` | varchar(50) | No |  |  |  |
| `paso_actual` | varchar(40) | Sí | `'DATOS_INICIALES'::character varying` |  |  |
| `formato_version_id` | integer | No |  | FK a `fg_certificado_formato_version.id` |  |
| `formato_datos_snapshot` | jsonb | No |  |  |  |
| `producto_facturacion_certificado_id` | bigint | No |  | FK a `fg_producto_facturacion.id` |  |
| `precio_certificado` | numeric(10,2) | No |  |  |  |
| `producto_chip_id` | bigint | No |  | FK a `fg_producto_inventariable.id` |  |
| `producto_facturacion_chip_id` | bigint | No |  | FK a `fg_producto_facturacion.id` |  |
| `precio_chip` | numeric(10,2) | No |  |  |  |
| `importe_total` | numeric(10,2) | No |  |  |  |
| `fecha_anulacion` | timestamptz | No |  |  |  |
| `motivo_anulacion` | varchar(500) | No |  |  |  |
| `solicitud_anulacion_id` | bigint | No |  | FK a `fg_solicitud_operacion.id` |  |
| `usuario_anulacion` | varchar(255) | No |  | FK a `fg_usuario.username` |  |
| `fecha_hora_emision` | timestamptz | No |  |  | Instante real de emisión (transacción BORRADOR->EMITIDO). NULL=histórico sin hora. |
| `ciclo_correlativo` | integer | Sí | `1` |  |  |

Reglas:

- `ck_fg_certificado_paso_actual`: `CHECK (((paso_actual)::text = ANY (ARRAY[('DATOS_INICIALES'::character varying)::text, ('PAGO'::character varying)::text, ('VEHICULO'::character varying)::text, ('FACTURACION'::character varying)::text, ('PREVISUALIZACION'::character varying)::text, ('VERIFICACION_EMISION'::character varying)::text])))`
- `uk_fg_cert_numero_ciclo`: `UNIQUE (numero_certificado, ciclo_correlativo)`

Índices:

- `idx_fg_certificado_anulado`: `btree (estado, fecha_anulacion DESC) WHERE ((estado)::text = 'ANULADO'::text)`
- `idx_fg_certificado_cli`: `btree (cliente_id)`
- `idx_fg_certificado_estado`: `btree (estado)`
- `idx_fg_certificado_fecha`: `btree (fecha_emision)`
- `idx_fg_certificado_planta`: `btree (planta_key)`
- `idx_fg_certificado_solicitud_anulacion`: `btree (solicitud_anulacion_id) WHERE (solicitud_anulacion_id IS NOT NULL)`
- `idx_fg_certificado_tipo`: `btree (tipo_certificado_clave)`
- `ix_fg_certificado_borradores_panel`: `btree (planta_key, estado, fecha_modificacion DESC, id DESC)`
- `ix_fg_certificado_panel_fecha_creacion`: `btree (planta_key, estado, fecha_creacion DESC, id DESC)`

Triggers: `fg_cert_numero_no_reutilizable` ejecuta `fg_cert_numero_no_reutilizable`.

La usan: `fg_certificado_chip`, `fg_certificado_conformidad`, `fg_certificado_duplicado`, `fg_certificado_esquela`, `fg_certificado_glp`, `fg_certificado_gnv`, `fg_certificado_reemplazo`, `fg_certificado_titular`, `fg_certificado_vehiculo`, `fg_certificado_version`, `fg_chip_movimiento`, `fg_correlativo_movimiento`, `fg_correlativo_rectificacion_documento`, `fg_correlativo_reserva`, `fg_descuentocomprobante`, `fg_facturacion`, `fg_facturacion_contingencia`, `fg_nota_credito_trabajo`, `fg_operacion_detalle`, `fg_orden_pago`, `fg_pago_confirmacion_solicitud`, `fg_pago_preparacion`, `fg_solicitud_operacion`, `fg_vehiculo`.

### fg_certificado_vehiculo

Datos del vehículo tal como constan en el certificado.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `certificado_id` | bigint | Sí |  | PK, FK a `fg_certificado.id` |  |
| `placa` | varchar(255) | No |  |  |  |
| `categoria` | varchar(255) | No |  |  |  |
| `clase` | varchar(255) | No |  |  |  |
| `marca` | varchar(255) | No |  |  |  |
| `modelo` | varchar(255) | No |  |  |  |
| `version` | varchar(255) | No |  |  |  |
| `anio_fabricacion` | varchar(10) | No |  |  |  |
| `anio_modelo` | varchar(10) | No |  |  |  |
| `vin` | varchar(255) | No |  |  |  |
| `serie_chasis` | varchar(255) | No |  |  |  |
| `numero_motor` | varchar(255) | No |  |  |  |
| `combustible` | varchar(255) | No |  |  |  |
| `color` | varchar(255) | No |  |  |  |
| `carroceria` | varchar(255) | No |  |  |  |
| `numero_cilindros` | varchar(50) | No |  |  |  |
| `cilindrada` | varchar(50) | No |  |  |  |
| `numero_ejes` | varchar(50) | No |  |  |  |
| `numero_ruedas` | varchar(50) | No |  |  |  |
| `numero_asientos` | varchar(50) | No |  |  |  |
| `numero_pasajeros` | varchar(50) | No |  |  |  |
| `longitud` | varchar(50) | No |  |  |  |
| `ancho` | varchar(50) | No |  |  |  |
| `alto` | varchar(50) | No |  |  |  |
| `peso_neto` | varchar(50) | No |  |  |  |
| `peso_bruto` | varchar(50) | No |  |  |  |
| `carga_util` | varchar(50) | No |  |  |  |
| `potencia` | varchar(100) | No |  |  |  |
| `formula_rodante` | varchar(50) | No |  |  |  |

### fg_certificado_titular

Propietarios que constan en el certificado.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `certificado_id` | bigint | Sí |  | FK a `fg_certificado.id` |  |
| `cliente_id` | bigint | No |  | FK a `fg_cliente.id` |  |
| `orden` | smallint | Sí |  |  |  |
| `tipo_documento` | varchar(10) | No |  |  |  |
| `nro_documento` | varchar(20) | No |  |  |  |
| `nombre_razon_social` | varchar(300) | Sí |  |  |  |
| `direccion` | varchar(500) | No |  |  |  |

Reglas:

- `fg_certificado_titular_certificado_id_orden_key`: `UNIQUE (certificado_id, orden)`

Índices:

- `idx_fg_cert_titular_cli`: `btree (cliente_id)`

### fg_certificado_glp

Datos técnicos de los certificados GLP.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `certificado_id` | bigint | Sí |  | PK, FK a `fg_certificado.id` |  |
| `taller_autorizado_id` | bigint | No |  | FK a `fg_taller_autorizado.id` |  |
| `expediente_tecnico` | varchar(100) | No |  |  |  |
| `vigencia_hasta` | date | No |  |  |  |
| `taller_razon_social` | varchar(300) | No |  |  |  |
| `taller_sede` | varchar(200) | No |  |  |  |
| `taller_direccion` | varchar(500) | No |  |  |  |
| `taller_codigo_autorizacion` | varchar(100) | No |  |  |  |
| `modalidad` | varchar(20) | No |  |  |  |
| `combustible_posterior` | varchar(100) | No |  |  |  |
| `peso_neto_posterior` | varchar(50) | No |  |  |  |
| `carga_util_posterior` | varchar(50) | No |  |  |  |

La usan: `fg_certificado_glp_componente`, `fg_certificado_glp_verificacion`.

### fg_certificado_glp_componente

Componentes del equipo GLP.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `certificado_id` | bigint | Sí |  | FK a `fg_certificado_glp.certificado_id` |  |
| `orden` | smallint | Sí |  |  |  |
| `componente` | varchar(100) | Sí |  |  |  |
| `marca` | varchar(150) | No |  |  |  |
| `modelo` | varchar(150) | No |  |  |  |
| `capacidad_litros` | numeric(10,2) | No |  |  |  |
| `mes_fabricacion` | smallint | No |  |  |  |
| `anio_fabricacion` | smallint | No |  |  |  |
| `numero_serie` | varchar(200) | No |  |  |  |

Reglas:

- `fg_certificado_glp_componente_mes_fabricacion_check`: `CHECK (((mes_fabricacion IS NULL) OR ((mes_fabricacion >= 1) AND (mes_fabricacion <= 12))))`
- `fg_certificado_glp_componente_certificado_id_orden_key`: `UNIQUE (certificado_id, orden)`

### fg_certificado_glp_verificacion

Verificaciones técnicas GLP.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `certificado_id` | bigint | Sí |  | FK a `fg_certificado_glp.certificado_id` |  |
| `codigo` | varchar(5) | Sí |  |  |  |
| `orden` | smallint | Sí |  |  |  |
| `descripcion` | text | Sí |  |  |  |
| `cumple` | boolean | No |  |  |  |
| `observacion` | text | No |  |  |  |

Reglas:

- `fg_certificado_glp_verificacion_certificado_id_codigo_key`: `UNIQUE (certificado_id, codigo)`
- `fg_certificado_glp_verificacion_certificado_id_orden_key`: `UNIQUE (certificado_id, orden)`

### fg_certificado_gnv

Datos técnicos de los certificados GNV.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `certificado_id` | bigint | Sí |  | PK, FK a `fg_certificado.id` |  |
| `taller_autorizado_id` | bigint | No |  | FK a `fg_taller_autorizado.id` |  |
| `vigencia_hasta` | date | No |  |  |  |
| `taller_razon_social` | varchar(300) | No |  |  |  |
| `taller_sede` | varchar(200) | No |  |  |  |
| `taller_direccion` | varchar(500) | No |  |  |  |
| `taller_codigo_autorizacion` | varchar(100) | No |  |  |  |
| `modalidad` | varchar(20) | No |  |  |  |
| `numero_chip` | varchar(120) | No |  |  |  |
| `combustible_posterior` | varchar(100) | No |  |  |  |
| `peso_neto_posterior` | varchar(50) | No |  |  |  |
| `observaciones` | varchar(250) | No |  |  | Observaciones del certificado GNV escritas por el inspector. Opcional. Limite 250 caracteres. |
| `taller_planta_key` | varchar(20) | No |  | FK a `fg_planta.key` |  |

La usan: `fg_certificado_gnv_componente`, `fg_certificado_gnv_verificacion`.

### fg_certificado_gnv_componente

Componentes del equipo GNV.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `certificado_id` | bigint | Sí |  | FK a `fg_certificado_gnv.certificado_id` |  |
| `orden` | integer | Sí |  |  |  |
| `componente` | varchar(100) | Sí |  |  |  |
| `marca` | varchar(150) | No |  |  |  |
| `modelo` | varchar(150) | No |  |  |  |
| `capacidad_litros` | varchar(100) | No |  |  |  |
| `mes_fabricacion` | integer | No |  |  |  |
| `anio_fabricacion` | integer | No |  |  |  |
| `numero_serie` | varchar(150) | No |  |  |  |

Reglas:

- `fg_certificado_gnv_componente_mes_fabricacion_check`: `CHECK (((mes_fabricacion >= 1) AND (mes_fabricacion <= 12)))`
- `fg_certificado_gnv_componente_certificado_id_orden_key`: `UNIQUE (certificado_id, orden)`

### fg_certificado_gnv_verificacion

Verificaciones técnicas GNV.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `certificado_id` | bigint | Sí |  | FK a `fg_certificado_gnv.certificado_id` |  |
| `codigo` | varchar(5) | Sí |  |  |  |
| `orden` | smallint | Sí |  |  |  |
| `descripcion` | text | Sí |  |  |  |
| `cumple` | boolean | No |  |  |  |
| `observacion` | text | No |  |  |  |

Reglas:

- `fg_certificado_gnv_verificacion_certificado_id_codigo_key`: `UNIQUE (certificado_id, codigo)`
- `fg_certificado_gnv_verificacion_certificado_id_orden_key`: `UNIQUE (certificado_id, orden)`

### fg_certificado_conformidad

Datos de los certificados de conformidad.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `certificado_id` | bigint | Sí |  | PK, FK a `fg_certificado.id` |  |
| `tipo_conformidad` | varchar(30) | No |  |  |  |
| `tipo_tramite` | varchar(200) | No |  |  |  |
| `caracteristica_registrable` | varchar(300) | No |  |  |  |
| `motivo` | text | No |  |  |  |
| `descripcion` | text | No |  |  |  |
| `uso_original_vehiculo` | varchar(200) | No |  |  |  |
| `marca_modificacion` | boolean | No | `false` |  |  |
| `marca_montaje` | boolean | No | `false` |  |  |
| `marca_fabricacion` | boolean | No | `false` |  |  |

### fg_certificado_formato

Formatos de impresión.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | integer | Sí | automático | PK |  |
| `codigo` | varchar(50) | Sí |  |  |  |
| `nombre` | varchar(150) | Sí |  |  |  |
| `motor` | varchar(30) | Sí |  |  |  |
| `es_protegido` | boolean | No | `false` |  |  |
| `activo` | boolean | No | `true` |  |  |
| `creado_en` | timestamp | No | `CURRENT_TIMESTAMP` |  |  |
| `actualizado_en` | timestamp | No | `CURRENT_TIMESTAMP` |  |  |
| `formato_padre_id` | integer | No |  | FK a `fg_certificado_formato.id` |  |

Reglas:

- `fg_certificado_formato_motor_check`: `CHECK (((motor)::text = ANY (ARRAY[('SISTEMA'::character varying)::text, ('DOCX_DINAMICO'::character varying)::text, ('HTML_DINAMICO'::character varying)::text])))`
- `fg_certificado_formato_codigo_key`: `UNIQUE (codigo)`

La usan: `fg_certificado_formato_version`, `fg_servicio`.

### fg_certificado_formato_version

Versiones de cada formato de impresión.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | integer | Sí | automático | PK |  |
| `formato_id` | integer | Sí |  | FK a `fg_certificado_formato.id` |  |
| `version` | integer | Sí |  |  |  |
| `archivo_ruta` | varchar(255) | No |  |  |  |
| `configuracion` | jsonb | No |  |  |  |
| `estado` | varchar(20) | Sí |  |  |  |
| `vigente_desde` | timestamp | No |  |  |  |
| `creado_por` | integer | No |  |  |  |
| `creado_en` | timestamp | No | `CURRENT_TIMESTAMP` |  |  |
| `motor` | varchar(50) | No |  |  |  |

Reglas:

- `fg_certificado_formato_version_estado_check`: `CHECK (((estado)::text = ANY (ARRAY[('BORRADOR'::character varying)::text, ('VIGENTE'::character varying)::text, ('RETIRADA'::character varying)::text])))`
- `fg_certificado_formato_version_formato_id_version_key`: `UNIQUE (formato_id, version)`

La usan: `fg_certificado`.

### fg_certificado_version

Versiones de un certificado rectificado y sus PDF.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `certificado_id` | bigint | Sí |  | FK a `fg_certificado.id` |  |
| `solicitud_id` | bigint | No |  | FK a `fg_solicitud_operacion.id` |  |
| `numero_version` | integer | Sí |  |  |  |
| `estado_version` | varchar(30) | Sí |  |  |  |
| `es_vigente` | boolean | Sí | `false` |  |  |
| `fecha_emision_original` | date | Sí |  |  |  |
| `fecha_version` | timestamptz | Sí | `CURRENT_TIMESTAMP` |  |  |
| `fecha_aplicacion_oficial` | timestamptz | No |  |  |  |
| `usuario_creacion` | varchar(255) | Sí |  | FK a `fg_usuario.username` |  |
| `usuario_aprobacion` | varchar(255) | No |  | FK a `fg_usuario.username` |  |
| `motivo` | text | Sí |  |  |  |
| `snapshot_datos` | jsonb | Sí |  |  |  |
| `diferencias` | jsonb | No |  |  |  |
| `enlace_pdf_original` | text | No |  |  |  |
| `enlace_pdf_version` | text | No |  |  |  |
| `metadatos` | jsonb | No |  |  |  |

Reglas:

- `ck_fg_certificado_version_estado`: `CHECK (((estado_version)::text = ANY (ARRAY[('ORIGINAL'::character varying)::text, ('PROPUESTA'::character varying)::text, ('PREPARADA'::character varying)::text, ('VIGENTE'::character varying)::text, ('SUSTITUIDA'::character varying)::text, ('RECHAZADA'::character varying)::text])))`
- `uq_fg_certificado_version_num`: `UNIQUE (certificado_id, numero_version)`

Índices:

- `idx_fg_cert_ver_certificado`: `btree (certificado_id, numero_version DESC)`
- `idx_fg_cert_ver_estado`: `btree (estado_version, fecha_version DESC)`
- `idx_fg_cert_ver_solicitud`: `btree (solicitud_id)`
- `uq_fg_cert_ver_unica_vigente`: `UNIQUE btree (certificado_id) WHERE (es_vigente = true)`

La usan: `fg_certificado_reemplazo`.

## Rectificación, duplicado y esquela

### fg_certificado_duplicado

Duplicados solicitados y emitidos.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `certificado_original_id` | bigint | Sí |  | FK a `fg_certificado.id` |  |
| `operacion_id` | bigint | Sí |  | FK a `fg_operacion_comercial.id` |  |
| `facturacion_id` | bigint | No |  | FK a `fg_facturacion.id` |  |
| `planta_key` | varchar(20) | Sí |  | FK a `fg_planta.key` |  |
| `placa` | varchar(12) | Sí |  |  |  |
| `tipo_certificado_clave` | varchar(30) | Sí |  |  |  |
| `modalidad` | varchar(20) | Sí |  |  |  |
| `numero_certificado_snapshot` | varchar(50) | Sí |  |  |  |
| `tipo_nombre_snapshot` | varchar(150) | Sí |  |  |  |
| `fecha_emision_snapshot` | date | Sí |  |  |  |
| `fecha_limite_snapshot` | date | Sí |  |  |  |
| `html_original_snapshot` | text | Sí |  |  |  |
| `motivo` | varchar(30) | Sí | `'PERDIDA'::character varying` |  |  |
| `observacion` | text | No |  |  |  |
| `precio` | numeric(10,2) | Sí | `50.00` |  |  |
| `estado` | varchar(30) | Sí | `'PENDIENTE_PAGO'::character varying` |  |  |
| `solicitado_por` | varchar(255) | Sí |  |  |  |
| `fecha_solicitud` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `fecha_disponible` | timestamp | No |  |  |  |
| `cantidad_descargas` | integer | Sí | `0` |  |  |
| `ultima_descarga` | timestamp | No |  |  |  |
| `fecha_modificacion` | timestamp | No |  |  |  |

Reglas:

- `ck_fg_certificado_duplicado_descargas`: `CHECK ((cantidad_descargas >= 0))`
- `ck_fg_certificado_duplicado_estado`: `CHECK (((estado)::text = ANY (ARRAY[('PENDIENTE_PAGO'::character varying)::text, ('PENDIENTE_COMPROBANTE'::character varying)::text, ('DISPONIBLE'::character varying)::text, ('ANULADO'::character varying)::text])))`
- `ck_fg_certificado_duplicado_modalidad`: `CHECK (((modalidad)::text = ANY (ARRAY[('INICIAL'::character varying)::text, ('ANUAL'::character varying)::text])))`
- `ck_fg_certificado_duplicado_motivo`: `CHECK (((motivo)::text = 'PERDIDA'::text))`
- `ck_fg_certificado_duplicado_precio`: `CHECK ((precio = 50.00))`
- `uq_fg_certificado_duplicado_facturacion`: `UNIQUE (facturacion_id)`
- `uq_fg_certificado_duplicado_operacion`: `UNIQUE (operacion_id)`

Índices:

- `idx_fg_certificado_duplicado_busqueda`: `btree (planta_key, placa, tipo_certificado_clave, modalidad, fecha_emision_snapshot DESC)`
- `idx_fg_certificado_duplicado_estado`: `btree (estado, fecha_solicitud DESC)`
- `idx_fg_certificado_duplicado_original`: `btree (certificado_original_id)`
- `uq_fg_certificado_duplicado_pendiente_usuario`: `UNIQUE btree (certificado_original_id, solicitado_por) WHERE ((estado)::text = 'PENDIENTE_PAGO'::text)`

La usan: `fg_certificado_reemplazo`, `fg_correlativo_reserva`.

### fg_certificado_reemplazo

Cambios de número por rectificación o duplicado.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `certificado_id` | bigint | Sí |  | FK a `fg_certificado.id` |  |
| `orden` | integer | Sí |  |  |  |
| `tipo` | varchar(15) | Sí |  |  |  |
| `numero_anterior` | varchar(50) | Sí |  |  |  |
| `numero_nuevo` | varchar(50) | Sí |  |  |  |
| `version_anterior_id` | bigint | Sí |  | FK a `fg_certificado_version.id` |  |
| `version_nueva_id` | bigint | Sí |  | FK a `fg_certificado_version.id` |  |
| `duplicado_id` | bigint | No |  | FK a `fg_certificado_duplicado.id` |  |
| `planta_key` | varchar(20) | Sí |  | FK a `fg_planta.key` |  |
| `serie` | varchar(5) | Sí |  |  |  |
| `rango_id` | bigint | Sí |  | FK a `fg_correlativo_certificado_sede.id` |  |
| `html_anterior` | text | Sí |  |  |  |
| `motivo` | varchar(500) | Sí |  |  |  |
| `usuario` | varchar(255) | Sí |  |  |  |
| `registrado_en` | timestamptz | Sí | `clock_timestamp()` |  |  |
| `ciclo_anterior` | integer | Sí | `1` |  |  |
| `ciclo_nuevo` | integer | Sí | `1` |  |  |

Reglas:

- `fg_certificado_reemplazo_check`: `CHECK (((numero_anterior)::text <> (numero_nuevo)::text))`
- `fg_certificado_reemplazo_check1`: `CHECK ((((tipo)::text = 'DUPLICADO'::text) = (duplicado_id IS NOT NULL)))`
- `fg_certificado_reemplazo_motivo_check`: `CHECK ((btrim((motivo)::text) <> ''::text))`
- `fg_certificado_reemplazo_orden_check`: `CHECK ((orden >= 1))`
- `fg_certificado_reemplazo_tipo_check`: `CHECK (((tipo)::text = ANY ((ARRAY['RECTIFICACION'::character varying, 'DUPLICADO'::character varying])::text[])))`
- `fg_certificado_reemplazo_duplicado_id_key`: `UNIQUE (duplicado_id)`
- `fg_certificado_reemplazo_version_nueva_id_key`: `UNIQUE (version_nueva_id)`
- `uk_fg_cert_reemplazo_anterior_ciclo`: `UNIQUE (numero_anterior, ciclo_anterior)`
- `uk_fg_cert_reemplazo_nuevo_ciclo`: `UNIQUE (numero_nuevo, ciclo_nuevo)`
- `uk_fg_cert_reemplazo_orden`: `UNIQUE (certificado_id, orden)`

Triggers: `fg_cert_reemplazo_guardia` ejecuta `fg_cert_reemplazo_guardia`.

La usan: `fg_correlativo_material_pendiente`, `fg_correlativo_movimiento`.

### fg_certificado_esquela

Certificados emitidos por esquela y el original que reemplazan.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `certificado_id` | bigint | Sí |  | FK a `fg_certificado.id` |  |
| `origen_certificado_id` | bigint | Sí |  | FK a `fg_certificado.id` |  |
| `raiz_certificado_id` | bigint | Sí |  | FK a `fg_certificado.id` |  |
| `facturacion_id` | bigint | Sí |  | FK a `fg_facturacion.id` |  |
| `tipo_origen` | varchar(30) | Sí |  |  |  |
| `numero_certificado_origen` | varchar(50) | No |  |  |  |
| `estado` | varchar(20) | Sí | `'BORRADOR'::character varying` |  |  |
| `placa` | varchar(20) | Sí |  |  |  |
| `planta_key` | varchar(20) | Sí |  | FK a `fg_planta.key` |  |
| `chip_id` | bigint | No |  | FK a `fg_chip.id` |  |
| `motivo` | varchar(500) | Sí |  |  |  |
| `resultado_observacion` | varchar(500) | No |  |  |  |
| `solicitud_operacion_id` | bigint | No |  | FK a `fg_solicitud_operacion.id` |  |
| `usuario_creacion` | varchar(255) | Sí |  |  |  |
| `fecha_creacion` | timestamptz | Sí | `clock_timestamp()` |  |  |
| `usuario_cierre` | varchar(255) | No |  |  |  |
| `fecha_cierre` | timestamptz | No |  |  |  |

Reglas:

- `fg_certificado_esquela_check`: `CHECK ((certificado_id <> origen_certificado_id))`
- `fg_certificado_esquela_check1`: `CHECK ((((estado)::text = 'BORRADOR'::text) = (fecha_cierre IS NULL)))`
- `fg_certificado_esquela_estado_check`: `CHECK (((estado)::text = ANY ((ARRAY['BORRADOR'::character varying, 'EMITIDO'::character varying, 'DESAPROBADO'::character varying, 'ANULADO'::character varying])::text[])))`
- `fg_certificado_esquela_tipo_origen_check`: `CHECK (((tipo_origen)::text = ANY ((ARRAY['CERTIFICADO_EMITIDO'::character varying, 'OPERACION_SIN_CERTIFICADO'::character varying])::text[])))`
- `fg_certificado_esquela_certificado_id_key`: `UNIQUE (certificado_id)`

Índices:

- `ix_fg_certificado_esquela_facturacion`: `btree (facturacion_id)`
- `ix_fg_certificado_esquela_fecha`: `btree (planta_key, fecha_creacion DESC)`
- `ix_fg_certificado_esquela_raiz`: `btree (raiz_certificado_id)`
- `uq_fg_certificado_esquela_origen_activa`: `UNIQUE btree (origen_certificado_id) WHERE ((estado)::text = ANY ((ARRAY['BORRADOR'::character varying, 'EMITIDO'::character varying])::text[]))`

La usan: `fg_certificado_esquela_documento`.

### fg_certificado_esquela_documento

Documentos adjuntos a cada esquela.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `esquela_id` | bigint | Sí |  | FK a `fg_certificado_esquela.id` |  |
| `nombre_original` | varchar(255) | Sí |  |  |  |
| `extension` | varchar(5) | Sí |  |  |  |
| `mime` | varchar(100) | Sí |  |  |  |
| `tamano` | integer | Sí |  |  |  |
| `sha256` | character(64) | Sí |  |  |  |
| `contenido` | bytea | Sí |  |  |  |
| `vigente` | boolean | Sí | `true` |  |  |
| `usuario` | varchar(255) | Sí |  |  |  |
| `subido_en` | timestamptz | Sí | `clock_timestamp()` |  |  |

Reglas:

- `fg_certificado_esquela_documento_check`: `CHECK ((octet_length(contenido) = tamano))`
- `fg_certificado_esquela_documento_extension_check`: `CHECK (((extension)::text = ANY ((ARRAY['pdf'::character varying, 'doc'::character varying, 'docx'::character varying])::text[])))`
- `fg_certificado_esquela_documento_sha256_check`: `CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text))`
- `fg_certificado_esquela_documento_tamano_check`: `CHECK (((tamano > 0) AND (tamano <= 10485760)))`

Índices:

- `uq_fg_certificado_esquela_documento_vigente`: `UNIQUE btree (esquela_id) WHERE vigente`

### fg_solicitud_operacion

Solicitudes administrativas que requieren aprobación.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `tipo_operacion` | varchar(40) | Sí |  |  |  |
| `certificado_id` | bigint | No |  | FK a `fg_certificado.id` |  |
| `facturacion_id` | bigint | No |  | FK a `fg_facturacion.id` |  |
| `empresa_key` | varchar | Sí |  | FK a `fg_empresa.key` |  |
| `planta_key` | varchar(20) | Sí |  | FK a `fg_planta.key` |  |
| `usuario_solicitante` | varchar(255) | Sí |  | FK a `fg_usuario.username` |  |
| `motivo` | varchar(500) | Sí |  |  |  |
| `observaciones` | text | No |  |  |  |
| `estado` | varchar(40) | Sí | `'PENDIENTE_APROBACION'::character varying` |  |  |
| `usuario_decision` | varchar(255) | No |  | FK a `fg_usuario.username` |  |
| `fecha_solicitud` | timestamptz | Sí | `CURRENT_TIMESTAMP` |  |  |
| `fecha_decision` | timestamptz | No |  |  |  |
| `justificacion_decision` | varchar(1000) | No |  |  |  |
| `datos_originales_certificado` | jsonb | No |  |  |  |
| `datos_originales_comprobante` | jsonb | No |  |  |  |
| `datos_propuestos` | jsonb | No |  |  |  |
| `fecha_emision_original` | date | No |  |  |  |
| `resultado_tecnico` | jsonb | No |  |  |  |
| `resultado_fiscal` | jsonb | No |  |  |  |
| `idempotencia_clave` | uuid | Sí |  |  |  |
| `version` | integer | Sí | `1` |  |  |
| `fecha_creacion` | timestamptz | Sí | `CURRENT_TIMESTAMP` |  |  |
| `fecha_modificacion` | timestamptz | No |  |  |  |
| `usuario_ejecucion` | varchar(255) | No |  | FK a `fg_usuario.username` |  |
| `fecha_ejecucion` | timestamptz | No |  |  |  |
| `idempotencia_ejecucion` | uuid | No |  |  |  |
| `autorizacion_autoejecucion` | boolean | Sí | `false` |  |  |

Reglas:

- `ck_fg_solicitud_documentos`: `CHECK (((((tipo_operacion)::text = ANY ((ARRAY['ANULAR_CERTIFICADO'::character varying, 'RECTIFICAR_CERTIFICADO'::character varying])::text[])) AND (certificado_id IS NOT NULL)) OR (((tipo_operacion)::text = ANY ((ARRAY['ANULAR_COMPROBANTE'::character varying, 'RECTIFICAR_COMPROBANTE'::character varying])::text[])) AND (facturacion_id IS NOT NULL)) OR (((tipo_operacion)::text = 'ANULAR_AMBOS'::text) AND (certificado_id IS NOT NULL)) OR (((tipo_operacion)::text = 'RECTIFICAR_AMBOS'::text) AND (certificado_id IS NOT NULL) AND (facturacion_id IS NOT NULL)) OR (((tipo_operacion)::text = 'EMITIR_NOTA_CREDITO'::text) AND (certificado_id IS NOT NULL) AND (facturacion_id IS NOT NULL)) OR (((tipo_operacion)::text = 'CERTIFICACION_ESQUELA'::text) AND (certificado_id IS NOT NULL) AND (facturacion_id IS NULL))))`
- `ck_fg_solicitud_estado`: `CHECK (((estado)::text = ANY (ARRAY[('PENDIENTE_APROBACION'::character varying)::text, ('APROBADA'::character varying)::text, ('RECHAZADA'::character varying)::text, ('CANCELADA'::character varying)::text, ('EN_EJECUCION'::character varying)::text, ('COMPLETADA'::character varying)::text, ('ERROR'::character varying)::text, ('REQUIERE_INTERVENCION'::character varying)::text])))`
- `ck_fg_solicitud_motivo`: `CHECK ((btrim((motivo)::text) <> ''::text))`
- `ck_fg_solicitud_no_autoejecucion`: `CHECK (((usuario_ejecucion IS NULL) OR ((usuario_ejecucion)::text IS DISTINCT FROM (usuario_solicitante)::text) OR (((usuario_ejecucion)::text = (usuario_solicitante)::text) AND (autorizacion_autoejecucion = true))))`
- `ck_fg_solicitud_tipo`: `CHECK (((tipo_operacion)::text = ANY ((ARRAY['ANULAR_CERTIFICADO'::character varying, 'ANULAR_COMPROBANTE'::character varying, 'ANULAR_AMBOS'::character varying, 'EMITIR_NOTA_CREDITO'::character varying, 'RECTIFICAR_CERTIFICADO'::character varying, 'RECTIFICAR_COMPROBANTE'::character varying, 'RECTIFICAR_AMBOS'::character varying, 'CERTIFICACION_ESQUELA'::character varying])::text[])))`
- `ck_fg_solicitud_version`: `CHECK ((version > 0))`
- `uq_fg_solicitud_idempotencia`: `UNIQUE (usuario_solicitante, idempotencia_clave)`

Índices:

- `idx_fg_solicitud_cert_tipo_estado`: `btree (certificado_id, tipo_operacion, estado, fecha_solicitud DESC)`
- `idx_fg_solicitud_ejecutor`: `btree (usuario_ejecucion, fecha_ejecucion DESC) WHERE (usuario_ejecucion IS NOT NULL)`
- `idx_fg_solicitud_empresa`: `btree (empresa_key, fecha_solicitud DESC)`
- `idx_fg_solicitud_estado`: `btree (estado, fecha_solicitud DESC)`
- `idx_fg_solicitud_planta`: `btree (planta_key, fecha_solicitud DESC)`
- `idx_fg_solicitud_solicitante`: `btree (usuario_solicitante, fecha_solicitud DESC)`
- `idx_fg_solicitud_tipo`: `btree (tipo_operacion, fecha_solicitud DESC)`
- `uq_fg_solicitud_activa_certificado`: `UNIQUE btree (certificado_id) WHERE ((certificado_id IS NOT NULL) AND ((estado)::text = ANY (ARRAY[('PENDIENTE_APROBACION'::character varying)::text, ('APROBADA'::character varying)::text, ('EN_EJECUCION'::character varying)::text, ('REQUIERE_INTERVENCION'::character varying)::text])))`
- `uq_fg_solicitud_activa_facturacion`: `UNIQUE btree (facturacion_id) WHERE ((facturacion_id IS NOT NULL) AND ((estado)::text = ANY (ARRAY[('PENDIENTE_APROBACION'::character varying)::text, ('APROBADA'::character varying)::text, ('EN_EJECUCION'::character varying)::text, ('REQUIERE_INTERVENCION'::character varying)::text])))`

La usan: `fg_certificado`, `fg_certificado_esquela`, `fg_certificado_version`, `fg_correlativo_rectificacion_documento`, `fg_nota_credito_trabajo`, `fg_solicitud_operacion_evento`.

### fg_solicitud_operacion_evento

Historial inmutable de cada solicitud.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `solicitud_id` | bigint | Sí |  | FK a `fg_solicitud_operacion.id` |  |
| `tipo_evento` | varchar(50) | Sí |  |  |  |
| `estado_anterior` | varchar(40) | No |  |  |  |
| `estado_posterior` | varchar(40) | Sí |  |  |  |
| `usuario_responsable` | varchar(255) | Sí |  | FK a `fg_usuario.username` |  |
| `fecha_evento` | timestamptz | Sí | `CURRENT_TIMESTAMP` |  |  |
| `comentario` | text | No |  |  |  |
| `metadatos` | jsonb | No |  |  |  |

Reglas:

- `ck_fg_solicitud_evento_anterior`: `CHECK (((estado_anterior IS NULL) OR ((estado_anterior)::text = ANY (ARRAY[('PENDIENTE_APROBACION'::character varying)::text, ('APROBADA'::character varying)::text, ('RECHAZADA'::character varying)::text, ('CANCELADA'::character varying)::text, ('EN_EJECUCION'::character varying)::text, ('COMPLETADA'::character varying)::text, ('ERROR'::character varying)::text, ('REQUIERE_INTERVENCION'::character varying)::text]))))`
- `ck_fg_solicitud_evento_posterior`: `CHECK (((estado_posterior)::text = ANY (ARRAY[('PENDIENTE_APROBACION'::character varying)::text, ('APROBADA'::character varying)::text, ('RECHAZADA'::character varying)::text, ('CANCELADA'::character varying)::text, ('EN_EJECUCION'::character varying)::text, ('COMPLETADA'::character varying)::text, ('ERROR'::character varying)::text, ('REQUIERE_INTERVENCION'::character varying)::text])))`

Índices:

- `idx_fg_solicitud_evento_historial`: `btree (solicitud_id, fecha_evento, id)`

Triggers: `trg_fg_solicitud_evento_inmutable` ejecuta `fg_bloquear_mutacion_solicitud_evento`.

## Ventas, caja y pagos

### fg_operacion_comercial

Operación de venta, con o sin certificado.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `planta_key` | varchar | Sí |  | FK a `fg_planta.key` |  |
| `cliente_id` | bigint | No |  | FK a `fg_cliente.id` |  |
| `tipo_documento_cliente_snapshot` | varchar(20) | No |  |  |  |
| `documento_cliente_snapshot` | varchar(20) | No |  |  |  |
| `nombre_cliente_snapshot` | varchar(250) | No |  |  |  |
| `direccion_cliente_snapshot` | varchar(500) | No |  |  |  |
| `placa` | varchar(12) | No |  |  |  |
| `moneda_key` | varchar | Sí | `'sol'::character varying` | FK a `moneda.key` |  |
| `base_imponible` | numeric(14,2) | Sí | `0` |  |  |
| `igv` | numeric(14,2) | Sí | `0` |  |  |
| `importe_total` | numeric(14,2) | Sí | `0` |  |  |
| `estado` | varchar(30) | Sí | `'BORRADOR'::character varying` |  |  |
| `usuario_creacion` | varchar | Sí |  | FK a `fg_usuario.username` |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `usuario_modificacion` | varchar | No |  | FK a `fg_usuario.username` |  |
| `fecha_modificacion` | timestamp | No |  |  |  |

Reglas:

- `ck_fg_operacion_estado`: `CHECK (((estado)::text = ANY (ARRAY[('BORRADOR'::character varying)::text, ('PENDIENTE_PAGO'::character varying)::text, ('PAGADO'::character varying)::text, ('FACTURADO'::character varying)::text, ('ANULADO'::character varying)::text])))`
- `ck_fg_operacion_importes`: `CHECK (((base_imponible >= (0)::numeric) AND (igv >= (0)::numeric) AND (importe_total >= (0)::numeric)))`
- `ck_fg_operacion_placa`: `CHECK (((placa IS NULL) OR (btrim((placa)::text) <> ''::text)))`

Índices:

- `ix_fg_operacion_panel`: `btree (planta_key, estado, fecha_creacion DESC, id DESC)`

La usan: `fg_certificado_duplicado`, `fg_chip`, `fg_chip_movimiento`, `fg_facturacion`, `fg_facturacion_contingencia`, `fg_hoja_venta`, `fg_operacion_detalle`, `fg_orden_pago`.

### fg_operacion_detalle

Líneas de cada operación.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `operacion_id` | bigint | Sí |  | FK a `fg_operacion_comercial.id` |  |
| `tipo_item` | varchar(20) | Sí |  |  |  |
| `servicio_id` | integer | No |  | FK a `fg_servicio.id` |  |
| `tarifa_id` | integer | No |  | FK a `fg_tarifa.id` |  |
| `producto_facturacion_id` | bigint | No |  | FK a `fg_producto_facturacion.id` |  |
| `certificado_id` | bigint | No |  | FK a `fg_certificado.id` |  |
| `cantidad` | numeric(12,3) | Sí |  |  |  |
| `codigo_sku_snapshot` | varchar(80) | No |  |  |  |
| `descripcion_snapshot` | varchar(500) | Sí |  |  |  |
| `unidad_snapshot` | varchar(30) | Sí |  |  |  |
| `afectacion_igv_snapshot` | varchar(2) | Sí |  |  |  |
| `codigo_sunat_snapshot` | varchar(30) | No |  |  |  |
| `valor_unitario` | numeric(14,6) | Sí |  |  |  |
| `precio_unitario` | numeric(14,6) | Sí |  |  |  |
| `base_imponible` | numeric(14,2) | Sí |  |  |  |
| `igv` | numeric(14,2) | Sí |  |  |  |
| `importe_total` | numeric(14,2) | Sí |  |  |  |
| `genera_certificado_snapshot` | boolean | Sí | `false` |  |  |
| `orden` | integer | Sí |  |  |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |

Reglas:

- `ck_fg_operacion_detalle_cantidad`: `CHECK ((cantidad > (0)::numeric))`
- `ck_fg_operacion_detalle_concepto`: `CHECK (((((tipo_item)::text = 'PRODUCTO'::text) AND (servicio_id IS NULL) AND (tarifa_id IS NULL) AND (certificado_id IS NULL) AND (genera_certificado_snapshot = false) AND ((producto_facturacion_id IS NOT NULL) OR ((producto_facturacion_id IS NULL) AND (codigo_sku_snapshot IS NOT NULL) AND (descripcion_snapshot IS NOT NULL) AND (unidad_snapshot IS NOT NULL) AND (afectacion_igv_snapshot IS NOT NULL) AND (valor_unitario IS NOT NULL) AND (precio_unitario IS NOT NULL) AND (base_imponible IS NOT NULL) AND (igv IS NOT NULL) AND (importe_total IS NOT NULL)))) OR (((tipo_item)::text = 'SERVICIO'::text) AND (servicio_id IS NOT NULL) AND ((tarifa_id IS NOT NULL) OR ((tarifa_id IS NULL) AND (codigo_sku_snapshot IS NOT NULL) AND (descripcion_snapshot IS NOT NULL) AND (unidad_snapshot IS NOT NULL) AND (afectacion_igv_snapshot IS NOT NULL) AND (valor_unitario IS NOT NULL) AND (precio_unitario IS NOT NULL) AND (base_imponible IS NOT NULL) AND (igv IS NOT NULL) AND (importe_total IS NOT NULL))) AND (((genera_certificado_snapshot = true) AND (certificado_id IS NOT NULL)) OR ((genera_certificado_snapshot = false) AND (certificado_id IS NULL))))))`
- `ck_fg_operacion_detalle_importes`: `CHECK (((valor_unitario >= (0)::numeric) AND (precio_unitario >= (0)::numeric) AND (base_imponible >= (0)::numeric) AND (igv >= (0)::numeric) AND (importe_total >= (0)::numeric)))`
- `ck_fg_operacion_detalle_orden`: `CHECK ((orden > 0))`
- `ck_fg_operacion_detalle_tipo`: `CHECK (((tipo_item)::text = ANY (ARRAY[('SERVICIO'::character varying)::text, ('PRODUCTO'::character varying)::text])))`
- `uq_fg_operacion_detalle_orden`: `UNIQUE (operacion_id, orden)`

Índices:

- `ix_fg_operacion_detalle_operacion`: `btree (operacion_id, orden)`
- `uq_fg_operacion_detalle_certificado`: `UNIQUE btree (certificado_id) WHERE (certificado_id IS NOT NULL)`

La usan: `fg_hoja_venta_linea`, `fg_inventario_cantidad_movimiento`, `fg_operacion_detalle_chip`.

### fg_operacion_detalle_chip

Chips vendidos en cada línea.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `operacion_detalle_id` | bigint | Sí |  | PK, FK a `fg_operacion_detalle.id` |  |
| `chip_id` | bigint | Sí |  | FK a `fg_chip.id` |  |

Reglas:

- `fg_operacion_detalle_chip_chip_id_key`: `UNIQUE (chip_id)`

### fg_venta

Ventas directas registradas con el modelo inicial.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `planta_key` | varchar(50) | Sí |  |  |  |
| `cliente_tipo_documento` | varchar(20) | Sí |  |  |  |
| `cliente_nro_documento` | varchar(20) | Sí |  |  |  |
| `cliente_nombre` | varchar(255) | Sí |  |  |  |
| `cliente_direccion` | varchar(255) | No |  |  |  |
| `cliente_email` | varchar(255) | No |  |  |  |
| `base_imponible` | numeric(10,2) | Sí |  |  |  |
| `igv` | numeric(10,2) | Sí |  |  |  |
| `importe_total` | numeric(10,2) | Sí |  |  |  |
| `estado` | varchar(50) | No | `'COMPLETADO'::character varying` |  |  |
| `creado_por` | varchar(100) | No |  |  |  |
| `creado_en` | timestamp | No | `CURRENT_TIMESTAMP` |  |  |

La usan: `fg_facturacion`, `fg_orden_pago`, `fg_venta_detalle`.

### fg_venta_detalle

Líneas de las ventas del modelo inicial.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `venta_id` | bigint | Sí |  | FK a `fg_venta.id` |  |
| `chip_id` | bigint | Sí |  | FK a `fg_chip.id` |  |
| `producto_inventariable_id` | bigint | Sí |  | FK a `fg_producto_inventariable.id` |  |
| `precio_unitario` | numeric(10,2) | Sí |  |  |  |
| `cantidad` | integer | No | `1` |  |  |
| `total` | numeric(10,2) | Sí |  |  |  |

### fg_orden_pago

Orden de cobro y su saldo.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `certificado_id` | bigint | No |  | FK a `fg_certificado.id` |  |
| `importe_total` | double precision | Sí |  |  |  |
| `baseimponible` | double precision | Sí |  |  |  |
| `igv` | double precision | Sí |  |  |  |
| `importe_pagado` | double precision | Sí | `0` |  |  |
| `saldo_pendiente` | double precision | Sí |  |  |  |
| `moneda_key` | varchar(20) | Sí | `'sol'::character varying` | FK a `moneda.key` |  |
| `formapago_key` | varchar(20) | Sí | `'contado'::character varying` | FK a `formapago.key` |  |
| `estado` | varchar(255) | Sí | `'PENDIENTE'::character varying` |  |  |
| `fechacreacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `fechmodi` | timestamp | No |  |  |  |
| `usuariocreacion_username` | varchar(255) | Sí |  |  |  |
| `usuariomodi_username` | varchar(255) | No |  |  |  |
| `operacion_id` | bigint | No |  | FK a `fg_operacion_comercial.id` |  |
| `venta_id` | bigint | No |  | FK a `fg_venta.id` |  |
| `fecha_inicio_credito` | date | No |  |  | Fecha inicial del período de crédito capturada en el paso Pago. |
| `fecha_vencimiento_credito` | date | No |  |  | Fecha final del período de crédito capturada en el paso Pago. |

Reglas:

- `chk_fg_orden_pago_estado`: `CHECK (((estado)::text = ANY (ARRAY[('PENDIENTE'::character varying)::text, ('PAGADO'::character varying)::text, ('ANULADO'::character varying)::text])))`
- `chk_fg_orden_pago_importe_pagado`: `CHECK ((importe_pagado >= (0)::double precision))`
- `chk_fg_orden_pago_periodo_credito`: `CHECK (((fecha_inicio_credito IS NULL) OR (fecha_vencimiento_credito IS NULL) OR (fecha_vencimiento_credito >= fecha_inicio_credito)))`
- `chk_fg_orden_pago_saldo`: `CHECK ((saldo_pendiente >= (0)::double precision))`
- `chk_fg_orden_pago_total`: `CHECK ((importe_total >= (0)::double precision))`
- `uq_fg_orden_pago_certificado`: `UNIQUE (certificado_id)`

Índices:

- `uq_fg_orden_pago_operacion`: `UNIQUE btree (operacion_id) WHERE (operacion_id IS NOT NULL)`

La usan: `fg_descuentocomprobante`, `fg_pago`, `fg_pago_devolucion`.

### fg_pago

Pagos registrados en cada orden.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `baseimponible` | double precision | No |  |  |  |
| `digitotarjeta` | varchar(4) | No |  |  |  |
| `estado` | varchar(255) | No |  |  |  |
| `fechacreacion` | timestamp | No |  |  |  |
| `fechdeposito` | timestamp | No |  |  |  |
| `igv` | double precision | No |  |  |  |
| `importe` | double precision | No |  |  |  |
| `nrooperacionbanco` | varchar(75) | No |  |  |  |
| `nrooperaciontarjeta` | varchar(75) | No |  |  |  |
| `sendedtooffisis` | boolean | No |  |  |  |
| `orden_pago_id` | bigint | No |  | FK a `fg_orden_pago.id` |  |
| `cuentacorriente_key` | varchar(20) | No |  | FK a `cuentacorriente.key` |  |
| `entidadfinanciera_key` | varchar(20) | No |  | FK a `entidadfinanciera.key` |  |
| `moneda_key` | varchar(20) | No |  | FK a `moneda.key` |  |
| `tarjeta_key` | varchar(20) | No |  | FK a `tarjeta.key` |  |
| `tipocontado_key` | varchar(20) | No |  | FK a `tipocontado.key` |  |
| `modalidad_tarjeta` | varchar(10) | No |  |  |  |
| `cuenta_bancaria_key` | varchar(20) | No |  | FK a `fg_cuenta_bancaria.key` |  |
| `entidad_bancaria_key_snapshot` | varchar(20) | No |  |  |  |
| `entidad_bancaria_nombre_snapshot` | text | No |  |  |  |

Reglas:

- `chk_fg_pago_digitos`: `CHECK (((digitotarjeta IS NULL) OR ((digitotarjeta)::text ~ '^[0-9]{4}$'::text)))`
- `chk_fg_pago_importe`: `CHECK ((importe > (0)::double precision))`
- `chk_fg_pago_modalidad_tarjeta`: `CHECK (((modalidad_tarjeta IS NULL) OR ((modalidad_tarjeta)::text = ANY (ARRAY[('DEBITO'::character varying)::text, ('CREDITO'::character varying)::text]))))`
- `ck_fg_pago_cuenta_bancaria`: `CHECK ((((cuenta_bancaria_key IS NULL) AND (entidad_bancaria_key_snapshot IS NULL) AND (entidad_bancaria_nombre_snapshot IS NULL)) OR ((cuenta_bancaria_key IS NOT NULL) AND (entidad_bancaria_key_snapshot IS NOT NULL) AND (entidad_bancaria_nombre_snapshot IS NOT NULL) AND (NOT ((tipocontado_key)::text IS DISTINCT FROM 'banco'::text)) AND (cuentacorriente_key IS NULL) AND (entidadfinanciera_key IS NULL))))`

Índices:

- `idx_fg_pago_fecha`: `btree (fechacreacion)`
- `idx_fg_pago_orden`: `btree (orden_pago_id)`
- `idx_fg_pago_tipo`: `btree (tipocontado_key)`
- `ix_fg_pago_cuenta_bancaria`: `btree (cuenta_bancaria_key) WHERE (cuenta_bancaria_key IS NOT NULL)`

Triggers: `fg_validar_cuenta_pago_trg` ejecuta `fg_validar_cuenta_pago`.

La usan: `fg_pago_confirmacion`.

### fg_pago_preparacion

Pagos en borrador, todavía sin confirmar.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `certificado_id` | bigint | Sí |  | PK, FK a `fg_certificado.id` |  |
| `datos` | jsonb | Sí |  |  |  |
| `actualizado_por` | text | Sí |  |  |  |
| `actualizado_en` | timestamptz | Sí | `clock_timestamp()` |  |  |

Reglas:

- `fg_pago_preparacion_datos_check`: `CHECK ((jsonb_typeof(datos) = 'object'::text))`

### fg_pago_confirmacion

Confirmación de cada pago en caja.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `pago_id` | bigint | Sí |  | PK, FK a `fg_pago.id` |  |
| `planta_key` | varchar(20) | Sí |  | FK a `fg_planta.key` |  |
| `importe` | numeric(14,2) | Sí |  |  |  |
| `fecha_efectiva` | timestamptz | Sí |  |  |  |
| `usuario` | text | Sí |  |  |  |
| `origen` | text | Sí |  |  |  |
| `registrado_en` | timestamptz | Sí | `clock_timestamp()` |  |  |
| `evidencia` | text | No |  |  |  |

Reglas:

- `fg_pago_confirmacion_check`: `CHECK (((origen <> 'CONCILIACION'::text) OR (NULLIF(btrim(evidencia), ''::text) IS NOT NULL)))`
- `fg_pago_confirmacion_importe_check`: `CHECK ((importe > (0)::numeric))`
- `fg_pago_confirmacion_origen_check`: `CHECK ((origen = ANY (ARRAY['CERTIFICADO'::text, 'OPERACION'::text, 'VENTA_DIRECTA'::text, 'CONCILIACION'::text])))`
- `fg_pago_confirmacion_usuario_check`: `CHECK ((btrim(usuario) <> ''::text))`

Índices:

- `fg_pago_confirmacion_periodo_idx`: `btree (planta_key, fecha_efectiva)`

La usan: `fg_pago_devolucion_detalle`.

### fg_pago_confirmacion_solicitud

Evita confirmar dos veces la misma solicitud.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `certificado_id` | bigint | Sí |  | PK, FK a `fg_certificado.id` |  |
| `id` | uuid | Sí |  | PK |  |
| `huella` | text | Sí |  |  |  |
| `usuario` | text | Sí |  |  |  |
| `registrado_en` | timestamptz | Sí | `clock_timestamp()` |  |  |

Reglas:

- `fg_pago_confirmacion_solicitud_huella_check`: `CHECK ((length(huella) = 64))`

### fg_pago_devolucion

Devoluciones de dinero.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | uuid | Sí |  | PK |  |
| `orden_pago_id` | bigint | Sí |  | FK a `fg_orden_pago.id` |  |
| `credito_id` | bigint | No |  | FK a `fg_credito.id` |  |
| `planta_key` | varchar(20) | Sí |  | FK a `fg_planta.key` |  |
| `importe` | numeric(14,2) | Sí |  |  |  |
| `fecha_efectiva` | timestamptz | Sí |  |  |  |
| `usuario` | text | Sí |  |  |  |
| `autorizacion` | text | Sí |  |  |  |
| `motivo` | text | Sí |  |  |  |
| `referencia` | text | Sí |  |  |  |
| `huella` | text | Sí |  |  |  |
| `registrado_en` | timestamptz | Sí | `clock_timestamp()` |  |  |

Reglas:

- `fg_pago_devolucion_autorizacion_check`: `CHECK ((btrim(autorizacion) <> ''::text))`
- `fg_pago_devolucion_huella_check`: `CHECK ((length(huella) = 64))`
- `fg_pago_devolucion_importe_check`: `CHECK ((importe > (0)::numeric))`
- `fg_pago_devolucion_motivo_check`: `CHECK ((btrim(motivo) <> ''::text))`
- `fg_pago_devolucion_referencia_check`: `CHECK ((btrim(referencia) <> ''::text))`
- `fg_pago_devolucion_usuario_check`: `CHECK ((btrim(usuario) <> ''::text))`
- `fg_pago_devolucion_planta_key_referencia_key`: `UNIQUE (planta_key, referencia)`

Índices:

- `fg_pago_devolucion_credito_idx`: `btree (credito_id)`
- `fg_pago_devolucion_periodo_idx`: `btree (planta_key, fecha_efectiva)`

La usan: `fg_pago_devolucion_detalle`.

### fg_pago_devolucion_detalle

Pagos que cubre cada devolución.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `devolucion_id` | uuid | Sí |  | PK, FK a `fg_pago_devolucion.id` |  |
| `pago_id` | bigint | Sí |  | PK, FK a `fg_pago_confirmacion.pago_id` |  |
| `importe` | numeric(14,2) | Sí |  |  |  |

Reglas:

- `fg_pago_devolucion_detalle_importe_check`: `CHECK ((importe > (0)::numeric))`

Índices:

- `fg_pago_devolucion_detalle_pago_idx`: `btree (pago_id)`

### fg_pago_caja_corte

Fecha desde la que rige la confirmación de caja.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `unico` | boolean | Sí |  | PK |  |
| `instalado_en` | timestamptz | Sí |  |  |  |

Reglas:

- `fg_pago_caja_corte_unico_check`: `CHECK (unico)`

### fg_cuenta_bancaria

Cuentas bancarias propias de FAREGAS.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `key` | varchar(20) | Sí |  | PK |  |
| `empresa_key` | varchar(30) | Sí |  | FK a `fg_empresa.key` |  |
| `entidad_key` | varchar(20) | Sí |  |  |  |
| `entidad_nombre` | text | Sí |  |  |  |
| `numero` | varchar(40) | Sí |  |  |  |
| `numero_corto` | varchar(30) | Sí |  |  |  |
| `cci` | varchar(30) | Sí |  |  |  |
| `activo` | boolean | Sí | `false` |  |  |
| `creado_en` | timestamptz | Sí | `clock_timestamp()` |  |  |

Reglas:

- `fg_cuenta_bancaria_cci_check`: `CHECK ((((cci)::text ~ '^[0-9]+(-[0-9]+)*$'::text) AND (length(replace((cci)::text, '-'::text, ''::text)) = 20)))`
- `fg_cuenta_bancaria_empresa_key_check`: `CHECK (((empresa_key)::text = 'FAREGAS'::text))`
- `fg_cuenta_bancaria_entidad_key_check`: `CHECK ((btrim((entidad_key)::text) <> ''::text))`
- `fg_cuenta_bancaria_entidad_nombre_check`: `CHECK ((btrim(entidad_nombre) <> ''::text))`
- `fg_cuenta_bancaria_key_check`: `CHECK ((btrim((key)::text) <> ''::text))`
- `fg_cuenta_bancaria_numero_check`: `CHECK (((numero)::text ~ '^[0-9]+(-[0-9]+)*$'::text))`
- `fg_cuenta_bancaria_numero_corto_check`: `CHECK (((numero_corto)::text ~ '^[0-9]+$'::text))`

Índices:

- `ux_fg_cuenta_bancaria_activa`: `UNIQUE btree (empresa_key) WHERE activo`

Triggers: `fg_preservar_cuenta_bancaria_trg` ejecuta `fg_preservar_cuenta_bancaria`.

La usan: `fg_cuenta_bancaria_rotacion`, `fg_pago`.

### fg_cuenta_bancaria_rotacion

Historial de altas y cambios de cuenta bancaria.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `fecha` | timestamptz | Sí | `clock_timestamp()` |  |  |
| `usuario` | name | Sí | `SESSION_USER` |  |  |
| `accion` | varchar(20) | Sí |  |  |  |
| `cuenta_anterior` | varchar(20) | No |  | FK a `fg_cuenta_bancaria.key` |  |
| `cuenta_nueva` | varchar(20) | No |  | FK a `fg_cuenta_bancaria.key` |  |
| `motivo` | text | No |  |  |  |

Reglas:

- `ck_fg_cuenta_bancaria_rotacion_accion`: `CHECK (((((accion)::text = 'ACTIVAR'::text) AND (cuenta_anterior IS NULL) AND (cuenta_nueva IS NOT NULL)) OR (((accion)::text = 'ROTAR'::text) AND (cuenta_anterior IS NOT NULL) AND (cuenta_nueva IS NOT NULL) AND ((cuenta_anterior)::text <> (cuenta_nueva)::text)) OR (((accion)::text = 'DESACTIVAR'::text) AND (cuenta_anterior IS NOT NULL) AND (cuenta_nueva IS NULL))))`
- `fg_cuenta_bancaria_rotacion_accion_check`: `CHECK (((accion)::text = ANY ((ARRAY['ACTIVAR'::character varying, 'ROTAR'::character varying, 'DESACTIVAR'::character varying])::text[])))`

Triggers: `fg_preservar_rotacion_cuenta_trg` ejecuta `fg_preservar_rotacion_cuenta`.

## Facturación electrónica

### fg_serie_comprobante

Series y último número por sede y entorno.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `planta_key` | varchar(50) | Sí |  | FK a `fg_planta.key` |  |
| `tipo_comprobante` | varchar(30) | Sí |  |  |  |
| `serie` | varchar(30) | Sí |  |  |  |
| `ultimo_numero` | bigint | Sí | `0` |  |  |
| `es_predeterminada` | boolean | Sí | `false` |  |  |
| `autogenerada` | boolean | Sí | `true` |  |  |
| `contingencia` | boolean | Sí | `false` |  |  |
| `activo` | boolean | Sí | `true` |  |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `fecha_modificacion` | timestamp | No |  |  |  |
| `tipo_documento_referencia` | varchar(2) | No |  |  |  |
| `serie_pos` | boolean | Sí | `false` |  |  |
| `empresa_key` | varchar | No |  | FK a `fg_empresa.key` |  |
| `proveedor_emision` | varchar(30) | Sí | `'LEGACY'::character varying` |  |  |
| `entorno_emision` | varchar(15) | Sí | `'DEMO'::character varying` |  |  |
| `confirmada_produccion` | boolean | Sí | `false` |  |  |
| `numero_inicial_confirmado` | bigint | No |  |  |  |
| `sistema_origen` | varchar(30) | No |  |  |  |
| `fecha_corte` | timestamp | No |  |  |  |
| `usuario_confirmacion` | varchar(255) | No |  |  |  |
| `fecha_confirmacion` | timestamp | No |  |  |  |
| `nombre_dms` | varchar(30) | No |  |  |  |
| `codigo_local_dms` | varchar(10) | No |  |  |  |
| `nombre_local_dms` | varchar(80) | No |  |  |  |
| `telefono_local_dms` | varchar(30) | No |  |  |  |
| `correo_local_dms` | varchar(120) | No |  |  |  |
| `direccion_comercial_dms` | varchar(200) | No |  |  |  |

Reglas:

- `chk_fg_serie_comprobante_numero`: `CHECK ((ultimo_numero >= 0))`
- `chk_fg_serie_comprobante_serie`: `CHECK ((btrim((serie)::text) <> ''::text))`
- `chk_fg_serie_comprobante_tipo`: `CHECK (((tipo_comprobante)::text = ANY (ARRAY[('FACTURA'::character varying)::text, ('BOLETA'::character varying)::text, ('NOTA_CREDITO_FACTURA'::character varying)::text, ('NOTA_CREDITO_BOLETA'::character varying)::text, ('NOTA_DEBITO_FACTURA'::character varying)::text, ('NOTA_DEBITO_BOLETA'::character varying)::text])))`
- `ck_fg_serie_entorno_emision`: `CHECK (((entorno_emision)::text = ANY (ARRAY[('DEMO'::character varying)::text, ('PRODUCCION'::character varying)::text])))`
- `ck_fg_serie_numero_inicial_confirmado`: `CHECK (((numero_inicial_confirmado IS NULL) OR (numero_inicial_confirmado >= 0)))`
- `ck_fg_serie_proveedor_emision`: `CHECK (((proveedor_emision)::text = ANY (ARRAY[('LEGACY'::character varying)::text, ('NUBEFACT'::character varying)::text])))`
- `uk_fg_serie_comprobante_sede_tipo_serie`: `UNIQUE (planta_key, tipo_comprobante, serie)`

Índices:

- `idx_fg_serie_comprobante_listado`: `btree (planta_key, tipo_comprobante, activo)`
- `uk_fg_serie_comprobante_predeterminada_activa`: `UNIQUE btree (planta_key, tipo_comprobante, proveedor_emision, entorno_emision) WHERE ((activo = true) AND (es_predeterminada = true))`
- `uq_fg_serie_nubefact_demo_emisor_tipo`: `UNIQUE btree (empresa_key, tipo_comprobante, entorno_emision) WHERE (((proveedor_emision)::text = 'NUBEFACT'::text) AND ((entorno_emision)::text = 'DEMO'::text) AND (activo = true) AND (es_predeterminada = true))`
- `uq_fg_serie_nubefact_empresa_documento`: `UNIQUE btree (empresa_key, tipo_comprobante, serie) WHERE ((proveedor_emision)::text = 'NUBEFACT'::text)`

La usan: `fg_credito`, `fg_debito`, `fg_facturacion`.

### fg_facturacion

Boletas y facturas.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `certificado_id` | bigint | No |  | FK a `fg_certificado.id` |  |
| `tipo_comprobante` | varchar(10) | Sí |  |  |  |
| `tipo_documento_cliente` | varchar(20) | Sí |  |  |  |
| `nro_documento` | varchar(20) | Sí |  |  |  |
| `nombre_razon_social` | varchar(250) | Sí |  |  |  |
| `direccion` | varchar(500) | Sí |  |  |  |
| `email` | varchar(150) | No |  |  |  |
| `telefono` | varchar(30) | No |  |  |  |
| `moneda_key` | varchar(20) | Sí | `'sol'::character varying` | FK a `moneda.key` |  |
| `base_imponible` | numeric(14,2) | Sí |  |  |  |
| `igv` | numeric(14,2) | Sí |  |  |  |
| `importe_total` | numeric(14,2) | Sí |  |  |  |
| `estado` | varchar(20) | Sí | `'BORRADOR'::character varying` |  |  |
| `serie` | varchar(20) | No |  |  |  |
| `numero` | bigint | No |  |  |  |
| `nro_comprobante` | varchar(50) | No |  |  |  |
| `proveedor` | varchar(30) | Sí | `'NUBEFACT'::character varying` |  |  |
| `aceptada_sunat` | boolean | No |  |  |  |
| `sunat_description` | text | No |  |  |  |
| `sunat_responsecode` | varchar(50) | No |  |  |  |
| `sunat_soap_error` | text | No |  |  |  |
| `enlace_pdf` | text | No |  |  |  |
| `enlace_xml` | text | No |  |  |  |
| `enlace_cdr` | text | No |  |  |  |
| `cadena_qr` | text | No |  |  |  |
| `codigo_hash` | text | No |  |  |  |
| `respuesta_proveedor` | jsonb | No |  |  |  |
| `intentos` | integer | Sí | `0` |  |  |
| `fecha_ultimo_intento` | timestamp | No |  |  |  |
| `fecha_aceptacion` | timestamp | No |  |  |  |
| `usuario_creacion` | varchar(255) | Sí |  |  |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `usuario_modificacion` | varchar(255) | No |  |  |  |
| `fecha_modificacion` | timestamp | No |  |  |  |
| `operacion_id` | bigint | No |  | FK a `fg_operacion_comercial.id` |  |
| `planta_key` | varchar | No |  | FK a `fg_planta.key` |  |
| `empresa_key` | varchar | No |  | FK a `fg_empresa.key` |  |
| `ruc_emisor` | varchar(11) | No |  |  |  |
| `razon_social_emisor` | varchar(250) | No |  |  |  |
| `direccion_emisor` | varchar(500) | No |  |  |  |
| `entorno_facturador` | varchar(20) | No |  |  |  |
| `codigo_unico` | varchar(20) | No |  |  | Idempotencia Nubefact estable para todos los reintentos de una facturacion. |
| `condicion_pago` | varchar(10) | Sí | `'CONTADO'::character varying` |  |  |
| `fecha_vencimiento` | date | No |  |  |  |
| `medio_pago` | varchar(250) | No |  |  |  |
| `serie_comprobante_id` | bigint | No |  | FK a `fg_serie_comprobante.id` |  |
| `fecha_reserva_correlativo` | timestamp | No |  |  |  |
| `venta_id` | bigint | No |  | FK a `fg_venta.id` |  |
| `fecha_documento` | date | No |  |  |  |
| `sede_nombre_snapshot` | varchar(150) | No |  |  |  |
| `sede_direccion_snapshot` | varchar(500) | No |  |  |  |
| `sede_telefono_snapshot` | varchar(255) | No |  |  |  |
| `sede_correo_snapshot` | varchar(255) | No |  |  |  |
| `codigo_descuento_snapshot` | varchar(120) | No |  |  |  |
| `enlace_pdf_faregas` | text | No |  |  |  |
| `facturar_al_dueno_principal` | boolean | No |  |  |  |
| `fecha_hora_emision` | timestamptz | No |  |  | Instante local de generación del comprobante (registro creado). NULL=sin registro. |
| `sujeto_detraccion` | boolean | No |  |  |  |
| `detraccion_codigo` | varchar(10) | No |  |  |  |
| `detraccion_descripcion` | varchar(255) | No |  |  |  |
| `detraccion_porcentaje` | numeric(5,2) | No |  |  |  |
| `detraccion_base` | numeric(12,2) | No |  |  |  |
| `detraccion_monto` | numeric(12,2) | No |  |  |  |
| `detraccion_neto` | numeric(12,2) | No |  |  |  |
| `detraccion_estado_deposito` | varchar(30) | No |  |  |  |
| `detraccion_constancia_nro` | varchar(50) | No |  |  |  |
| `detraccion_constancia_fecha` | date | No |  |  |  |
| `detraccion_motivo_exclusion` | varchar(150) | No |  |  |  |

Reglas:

- `ck_fg_facturacion_codigo_unico`: `CHECK (((codigo_unico IS NULL) OR ((btrim((codigo_unico)::text) <> ''::text) AND (char_length((codigo_unico)::text) <= 20))))`
- `ck_fg_facturacion_condicion_pago`: `CHECK (((condicion_pago)::text = ANY (ARRAY[('CONTADO'::character varying)::text, ('CREDITO'::character varying)::text])))`
- `ck_fg_facturacion_documento`: `CHECK (((tipo_documento_cliente)::text = ANY (ARRAY[('DNI'::character varying)::text, ('RUC'::character varying)::text, ('CARNETEXTRANJERIA'::character varying)::text])))`
- `ck_fg_facturacion_entorno`: `CHECK (((entorno_facturador IS NULL) OR ((entorno_facturador)::text = ANY (ARRAY[('DEMO'::character varying)::text, ('PRODUCCION'::character varying)::text]))))`
- `ck_fg_facturacion_importes`: `CHECK (((base_imponible >= (0)::numeric) AND (igv >= (0)::numeric) AND (importe_total >= (0)::numeric)))`
- `ck_fg_facturacion_ruc_emisor`: `CHECK (((ruc_emisor IS NULL) OR ((ruc_emisor)::text ~ '^[0-9]{11}$'::text)))`
- `ck_fg_facturacion_tipo`: `CHECK (((tipo_comprobante)::text = ANY (ARRAY[('BOLETA'::character varying)::text, ('FACTURA'::character varying)::text])))`
- `fg_facturacion_estado_check`: `CHECK (((estado)::text = ANY (ARRAY[('BORRADOR'::character varying)::text, ('PENDIENTE'::character varying)::text, ('PENDIENTE_SUNAT'::character varying)::text, ('ACEPTADO'::character varying)::text, ('RECHAZADO'::character varying)::text, ('ERROR'::character varying)::text, ('ANULADO'::character varying)::text])))`
- `fg_facturacion_certificado_id_key`: `UNIQUE (certificado_id)`
- `uq_fg_facturacion_emisor_serie_numero`: `UNIQUE (ruc_emisor, entorno_facturador, tipo_comprobante, serie, numero)`

Índices:

- `idx_fg_facturacion_detraccion`: `btree (sujeto_detraccion, detraccion_estado_deposito) WHERE (sujeto_detraccion = true)`
- `idx_fg_facturacion_detraccion_constancia`: `btree (detraccion_constancia_nro) WHERE (detraccion_constancia_nro IS NOT NULL)`
- `idx_fg_facturacion_emisor`: `btree (empresa_key, entorno_facturador, fecha_creacion DESC)`
- `idx_fg_facturacion_estado`: `btree (estado)`
- `ix_fg_facturacion_pendiente_monitoreo`: `btree (estado, fecha_ultimo_intento) WHERE ((estado)::text = ANY (ARRAY[('PENDIENTE'::character varying)::text, ('ERROR'::character varying)::text, ('RECHAZADO'::character varying)::text]))`
- `uq_fg_facturacion_operacion`: `UNIQUE btree (operacion_id) WHERE (operacion_id IS NOT NULL)`
- `uq_fg_facturacion_proveedor_codigo_unico`: `UNIQUE btree (proveedor, codigo_unico) WHERE (codigo_unico IS NOT NULL)`

Triggers: `fg_hoja_seguir_comprobante` ejecuta `fg_hoja_seguir_comprobante`.

La usan: `fg_certificado_duplicado`, `fg_certificado_esquela`, `fg_correlativo_rectificacion_documento`, `fg_credito`, `fg_debito`, `fg_descuentocomprobante`, `fg_documento_anulacion`, `fg_documento_electronico_operacion`, `fg_facturacion_contingencia`, `fg_facturacion_cuota`, `fg_facturacion_intento`, `fg_nota_credito_trabajo`, `fg_solicitud_operacion`.

### fg_facturacion_cuota

Cuotas de las ventas al crédito.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `facturacion_id` | bigint | Sí |  | FK a `fg_facturacion.id` |  |
| `numero_cuota` | integer | Sí |  |  |  |
| `fecha_pago` | date | Sí |  |  |  |
| `importe` | numeric(14,2) | Sí |  |  |  |
| `estado` | varchar(20) | Sí | `'PENDIENTE'::character varying` |  |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `fecha_modificacion` | timestamp | No |  |  |  |

Reglas:

- `ck_fg_facturacion_cuota_estado`: `CHECK (((estado)::text = ANY (ARRAY[('PENDIENTE'::character varying)::text, ('PAGADA'::character varying)::text, ('ANULADA'::character varying)::text])))`
- `ck_fg_facturacion_cuota_importe`: `CHECK ((importe > (0)::numeric))`
- `ck_fg_facturacion_cuota_numero`: `CHECK ((numero_cuota > 0))`
- `uq_fg_facturacion_cuota_numero`: `UNIQUE (facturacion_id, numero_cuota)`

Índices:

- `ix_fg_facturacion_cuota_vencimiento`: `btree (facturacion_id, fecha_pago, numero_cuota)`

### fg_facturacion_intento

Envíos de comprobantes al proveedor.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `facturacion_id` | bigint | Sí |  | FK a `fg_facturacion.id` |  |
| `numero_intento` | integer | Sí |  |  |  |
| `estado` | varchar(20) | Sí |  |  |  |
| `solicitud` | jsonb | Sí |  |  |  |
| `respuesta` | jsonb | No |  |  |  |
| `http_status` | integer | No |  |  |  |
| `error` | text | No |  |  |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `fecha_finalizacion` | timestamp | No |  |  |  |

Reglas:

- `ck_fg_facturacion_intento_estado`: `CHECK (((estado)::text = ANY (ARRAY[('PENDIENTE'::character varying)::text, ('ACEPTADO'::character varying)::text, ('RECHAZADO'::character varying)::text, ('ERROR'::character varying)::text, ('PENDIENTE_SUNAT'::character varying)::text])))`
- `uq_fg_facturacion_intento_numero`: `UNIQUE (facturacion_id, numero_intento)`

Índices:

- `idx_fg_facturacion_intento_facturacion`: `btree (facturacion_id, numero_intento DESC)`

La usan: `fg_facturacion_contingencia`.

### fg_facturacion_contingencia

Comprobantes por regularizar tras una caída del proveedor.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `facturacion_id` | bigint | Sí |  | PK, FK a `fg_facturacion.id` |  |
| `certificado_id` | bigint | Sí |  | FK a `fg_certificado.id` |  |
| `intento_origen_id` | bigint | Sí |  | FK a `fg_facturacion_intento.id` |  |
| `operacion_id` | bigint | No |  | FK a `fg_operacion_comercial.id` |  |
| `planta_key` | varchar(20) | Sí |  | FK a `fg_planta.key` |  |
| `empresa_key` | varchar | Sí |  | FK a `fg_empresa.key` |  |
| `usuario_autorizacion` | varchar(255) | Sí |  |  |  |
| `fecha_fiscal_original` | date | Sí |  |  |  |
| `fecha_autorizacion` | timestamptz | Sí | `now()` |  |  |
| `diagnostico` | jsonb | Sí |  |  |  |
| `estado` | varchar(20) | Sí | `'PENDIENTE'::character varying` |  |  |
| `intentos` | integer | Sí | `0` |  |  |
| `ultimo_intento` | timestamptz | No |  |  |  |
| `siguiente_intento` | timestamptz | Sí | `now()` |  |  |
| `ultimo_resultado` | varchar(80) | No |  |  |  |
| `fecha_regularizacion` | timestamptz | No |  |  |  |
| `correo_estado` | varchar(24) | Sí | `'EN_ESPERA'::character varying` |  |  |
| `correo_intentos` | integer | Sí | `0` |  |  |
| `correo_proximo` | timestamptz | Sí | `now()` |  |  |
| `correo_ultimo_error` | varchar(80) | No |  |  |  |
| `correo_referencia` | varchar(120) | No |  |  |  |
| `correo_fecha_envio` | timestamptz | No |  |  |  |
| `lease_token` | uuid | No |  |  |  |
| `lease_hasta` | timestamptz | No |  |  |  |

Reglas:

- `fg_facturacion_contingencia_check`: `CHECK (((lease_token IS NULL) = (lease_hasta IS NULL)))`
- `fg_facturacion_contingencia_correo_estado_check`: `CHECK (((correo_estado)::text = ANY ((ARRAY['EN_ESPERA'::character varying, 'PENDIENTE'::character varying, 'ENVIADO'::character varying, 'SIN_CORREO'::character varying, 'REVISION'::character varying])::text[])))`
- `fg_facturacion_contingencia_correo_intentos_check`: `CHECK ((correo_intentos >= 0))`
- `fg_facturacion_contingencia_estado_check`: `CHECK (((estado)::text = ANY ((ARRAY['PENDIENTE'::character varying, 'REVISION'::character varying, 'REGULARIZADO'::character varying, 'CANCELADO'::character varying])::text[])))`
- `fg_facturacion_contingencia_intentos_check`: `CHECK ((intentos >= 0))`
- `fg_facturacion_contingencia_certificado_id_key`: `UNIQUE (certificado_id)`

Índices:

- `fg_contingencia_correo_pendiente_idx`: `btree (correo_proximo, facturacion_id) WHERE (((estado)::text = 'REGULARIZADO'::text) AND ((correo_estado)::text = 'PENDIENTE'::text))`
- `fg_contingencia_fiscal_pendiente_idx`: `btree (siguiente_intento, facturacion_id) WHERE ((estado)::text = 'PENDIENTE'::text)`

### fg_credito

Notas de crédito.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `planta_key` | varchar | Sí |  | FK a `fg_planta.key` |  |
| `facturacion_id` | bigint | Sí |  | FK a `fg_facturacion.id` |  |
| `serie_comprobante_id` | bigint | No |  | FK a `fg_serie_comprobante.id` |  |
| `motivo_codigo` | varchar(10) | No |  |  |  |
| `sustento` | text | No |  |  |  |
| `serie` | varchar(30) | No |  |  |  |
| `numero` | bigint | No |  |  |  |
| `nro_comprobante` | varchar(80) | No |  |  |  |
| `moneda_key` | varchar | Sí | `'sol'::character varying` | FK a `moneda.key` |  |
| `base_imponible` | numeric(14,2) | Sí | `0` |  |  |
| `igv` | numeric(14,2) | Sí | `0` |  |  |
| `importe_total` | numeric(14,2) | Sí | `0` |  |  |
| `estado` | varchar(20) | Sí | `'BORRADOR'::character varying` |  |  |
| `proveedor` | varchar(30) | Sí | `'NUBEFACT'::character varying` |  |  |
| `aceptada_sunat` | boolean | No |  |  |  |
| `respuesta_proveedor` | jsonb | No |  |  |  |
| `usuario_creacion` | varchar | Sí |  | FK a `fg_usuario.username` |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `usuario_modificacion` | varchar | No |  | FK a `fg_usuario.username` |  |
| `fecha_modificacion` | timestamp | No |  |  |  |
| `empresa_key` | varchar | No |  | FK a `fg_empresa.key` |  |
| `ruc_emisor` | varchar(11) | No |  |  |  |
| `codigo_unico` | varchar(20) | No |  |  |  |
| `sunat_description` | text | No |  |  |  |
| `sunat_responsecode` | varchar(50) | No |  |  |  |
| `sunat_soap_error` | text | No |  |  |  |
| `enlace_pdf` | text | No |  |  |  |
| `enlace_xml` | text | No |  |  |  |
| `enlace_cdr` | text | No |  |  |  |
| `intentos` | integer | Sí | `0` |  |  |
| `fecha_ultimo_intento` | timestamp | No |  |  |  |
| `fecha_aceptacion` | timestamp | No |  |  |  |
| `sujeto_detraccion` | boolean | No |  |  |  |
| `detraccion_codigo` | varchar(10) | No |  |  |  |
| `detraccion_descripcion` | varchar(255) | No |  |  |  |
| `detraccion_porcentaje` | numeric(5,2) | No |  |  |  |
| `detraccion_base` | numeric(12,2) | No |  |  |  |
| `detraccion_monto` | numeric(12,2) | No |  |  |  |
| `detraccion_neto` | numeric(12,2) | No |  |  |  |
| `detraccion_estado_deposito` | varchar(30) | No |  |  |  |
| `detraccion_constancia_nro` | varchar(50) | No |  |  |  |
| `detraccion_constancia_fecha` | date | No |  |  |  |
| `detraccion_motivo_exclusion` | varchar(150) | No |  |  |  |

Reglas:

- `ck_fg_credito_estado`: `CHECK (((estado)::text = ANY (ARRAY[('BORRADOR'::character varying)::text, ('PENDIENTE'::character varying)::text, ('ACEPTADO'::character varying)::text, ('RECHAZADO'::character varying)::text, ('ERROR'::character varying)::text, ('ANULADO'::character varying)::text])))`
- `ck_fg_credito_importes`: `CHECK (((base_imponible >= (0)::numeric) AND (igv >= (0)::numeric) AND (importe_total >= (0)::numeric)))`
- `ck_fg_credito_numero`: `CHECK (((numero IS NULL) OR (numero > 0)))`

Índices:

- `ix_fg_credito_facturacion`: `btree (facturacion_id, fecha_creacion DESC)`
- `uq_fg_credito_proveedor_codigo_unico`: `UNIQUE btree (proveedor, codigo_unico) WHERE (codigo_unico IS NOT NULL)`
- `uq_fg_credito_serie_numero`: `UNIQUE btree (planta_key, serie, numero) WHERE ((serie IS NOT NULL) AND (numero IS NOT NULL))`

La usan: `fg_documento_anulacion`, `fg_documento_electronico_operacion`, `fg_nota_credito_trabajo`, `fg_pago_devolucion`.

### fg_debito

Notas de débito.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `planta_key` | varchar | Sí |  | FK a `fg_planta.key` |  |
| `facturacion_id` | bigint | Sí |  | FK a `fg_facturacion.id` |  |
| `serie_comprobante_id` | bigint | No |  | FK a `fg_serie_comprobante.id` |  |
| `motivo_codigo` | varchar(10) | No |  |  |  |
| `sustento` | text | No |  |  |  |
| `serie` | varchar(30) | No |  |  |  |
| `numero` | bigint | No |  |  |  |
| `nro_comprobante` | varchar(80) | No |  |  |  |
| `moneda_key` | varchar | Sí | `'sol'::character varying` | FK a `moneda.key` |  |
| `base_imponible` | numeric(14,2) | Sí | `0` |  |  |
| `igv` | numeric(14,2) | Sí | `0` |  |  |
| `importe_total` | numeric(14,2) | Sí | `0` |  |  |
| `estado` | varchar(20) | Sí | `'BORRADOR'::character varying` |  |  |
| `proveedor` | varchar(30) | Sí | `'NUBEFACT'::character varying` |  |  |
| `aceptada_sunat` | boolean | No |  |  |  |
| `respuesta_proveedor` | jsonb | No |  |  |  |
| `usuario_creacion` | varchar | Sí |  | FK a `fg_usuario.username` |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `usuario_modificacion` | varchar | No |  | FK a `fg_usuario.username` |  |
| `fecha_modificacion` | timestamp | No |  |  |  |
| `empresa_key` | varchar | No |  | FK a `fg_empresa.key` |  |
| `ruc_emisor` | varchar(11) | No |  |  |  |
| `codigo_unico` | varchar(20) | No |  |  |  |
| `sunat_description` | text | No |  |  |  |
| `sunat_responsecode` | varchar(50) | No |  |  |  |
| `sunat_soap_error` | text | No |  |  |  |
| `enlace_pdf` | text | No |  |  |  |
| `enlace_xml` | text | No |  |  |  |
| `enlace_cdr` | text | No |  |  |  |
| `intentos` | integer | Sí | `0` |  |  |
| `fecha_ultimo_intento` | timestamp | No |  |  |  |
| `fecha_aceptacion` | timestamp | No |  |  |  |

Reglas:

- `ck_fg_debito_estado`: `CHECK (((estado)::text = ANY (ARRAY[('BORRADOR'::character varying)::text, ('PENDIENTE'::character varying)::text, ('ACEPTADO'::character varying)::text, ('RECHAZADO'::character varying)::text, ('ERROR'::character varying)::text, ('ANULADO'::character varying)::text])))`
- `ck_fg_debito_importes`: `CHECK (((base_imponible >= (0)::numeric) AND (igv >= (0)::numeric) AND (importe_total >= (0)::numeric)))`
- `ck_fg_debito_numero`: `CHECK (((numero IS NULL) OR (numero > 0)))`

Índices:

- `ix_fg_debito_facturacion`: `btree (facturacion_id, fecha_creacion DESC)`
- `uq_fg_debito_proveedor_codigo_unico`: `UNIQUE btree (proveedor, codigo_unico) WHERE (codigo_unico IS NOT NULL)`
- `uq_fg_debito_serie_numero`: `UNIQUE btree (planta_key, serie, numero) WHERE ((serie IS NOT NULL) AND (numero IS NOT NULL))`

La usan: `fg_documento_anulacion`, `fg_documento_electronico_operacion`.

### fg_nota_credito_trabajo

Cola de notas de crédito aprobadas.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `solicitud_id` | bigint | Sí |  | FK a `fg_solicitud_operacion.id` |  |
| `certificado_id` | bigint | Sí |  | FK a `fg_certificado.id` |  |
| `facturacion_id` | bigint | Sí |  | FK a `fg_facturacion.id` |  |
| `credito_id` | bigint | No |  | FK a `fg_credito.id` |  |
| `empresa_key` | varchar(40) | Sí |  | FK a `fg_empresa.key` |  |
| `planta_key` | varchar(40) | Sí |  | FK a `fg_planta.key` |  |
| `motivo_codigo` | varchar(2) | Sí |  |  |  |
| `sustento_aprobado` | text | Sí |  |  |  |
| `datos_aprobados` | jsonb | Sí | `'{}'::jsonb` |  |  |
| `estado` | varchar(30) | Sí | `'EN_COLA'::character varying` |  |  |
| `intentos` | integer | Sí | `0` |  |  |
| `disponible_desde` | timestamptz | Sí | `CURRENT_TIMESTAMP` |  |  |
| `propietario_bloqueo` | uuid | No |  |  |  |
| `bloqueo_hasta` | timestamptz | No |  |  |  |
| `usuario_ejecutor` | varchar(255) | Sí |  | FK a `fg_usuario.username` |  |
| `ultimo_error_codigo` | varchar(100) | No |  |  |  |
| `ultimo_error_mensaje` | text | No |  |  |  |
| `resultado` | jsonb | No |  |  |  |
| `fecha_creacion` | timestamptz | Sí | `CURRENT_TIMESTAMP` |  |  |
| `fecha_modificacion` | timestamptz | Sí | `CURRENT_TIMESTAMP` |  |  |
| `fecha_inicio` | timestamptz | No |  |  |  |
| `fecha_finalizacion` | timestamptz | No |  |  |  |

Reglas:

- `ck_fg_nota_credito_trabajo_estado`: `CHECK (((estado)::text = ANY (ARRAY[('EN_COLA'::character varying)::text, ('ESPERANDO_COMPROBANTE'::character varying)::text, ('EMITIENDO'::character varying)::text, ('PENDIENTE_SUNAT'::character varying)::text, ('ACEPTADA'::character varying)::text, ('RECHAZADA'::character varying)::text, ('BLOQUEADA'::character varying)::text, ('RESULTADO_INCIERTO'::character varying)::text, ('ERROR'::character varying)::text])))`
- `ck_fg_nota_credito_trabajo_intentos`: `CHECK ((intentos >= 0))`
- `ck_fg_nota_credito_trabajo_motivo`: `CHECK (((motivo_codigo)::text = ANY (ARRAY[('01'::character varying)::text, ('02'::character varying)::text, ('03'::character varying)::text])))`
- `uq_fg_nota_credito_trabajo_solicitud`: `UNIQUE (solicitud_id)`

Índices:

- `idx_fg_nota_credito_trabajo_bloqueo`: `btree (bloqueo_hasta) WHERE ((estado)::text = 'EMITIENDO'::text)`
- `idx_fg_nota_credito_trabajo_pendiente`: `btree (estado, disponible_desde, id) WHERE ((estado)::text = ANY (ARRAY[('EN_COLA'::character varying)::text, ('ESPERANDO_COMPROBANTE'::character varying)::text, ('PENDIENTE_SUNAT'::character varying)::text, ('RESULTADO_INCIERTO'::character varying)::text, ('ERROR'::character varying)::text]))`

### fg_documento_anulacion

Comunicaciones de baja.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `facturacion_id` | bigint | No |  | FK a `fg_facturacion.id` |  |
| `credito_id` | bigint | No |  | FK a `fg_credito.id` |  |
| `debito_id` | bigint | No |  | FK a `fg_debito.id` |  |
| `motivo` | varchar(100) | Sí |  |  |  |
| `codigo_unico` | varchar(20) | Sí |  |  |  |
| `estado` | varchar(20) | Sí | `'BORRADOR'::character varying` |  |  |
| `ticket_sunat` | varchar(250) | No |  |  |  |
| `aceptada_sunat` | boolean | No |  |  |  |
| `sunat_description` | text | No |  |  |  |
| `sunat_responsecode` | varchar(50) | No |  |  |  |
| `sunat_soap_error` | text | No |  |  |  |
| `enlace_pdf` | text | No |  |  |  |
| `enlace_xml` | text | No |  |  |  |
| `enlace_cdr` | text | No |  |  |  |
| `respuesta_proveedor` | jsonb | No |  |  |  |
| `intentos` | integer | Sí | `0` |  |  |
| `fecha_ultimo_intento` | timestamp | No |  |  |  |
| `fecha_aceptacion` | timestamp | No |  |  |  |
| `usuario_creacion` | varchar(255) | Sí |  | FK a `fg_usuario.username` |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `usuario_modificacion` | varchar(255) | No |  | FK a `fg_usuario.username` |  |
| `fecha_modificacion` | timestamp | No |  |  |  |

Reglas:

- `ck_fg_anulacion_codigo`: `CHECK (((btrim((codigo_unico)::text) <> ''::text) AND (char_length((codigo_unico)::text) <= 20)))`
- `ck_fg_anulacion_documento`: `CHECK ((num_nonnulls(facturacion_id, credito_id, debito_id) = 1))`
- `ck_fg_anulacion_estado`: `CHECK (((estado)::text = ANY (ARRAY[('BORRADOR'::character varying)::text, ('PENDIENTE'::character varying)::text, ('ACEPTADO'::character varying)::text, ('RECHAZADO'::character varying)::text, ('ERROR'::character varying)::text])))`
- `ck_fg_anulacion_motivo`: `CHECK ((btrim((motivo)::text) <> ''::text))`
- `uq_fg_anulacion_codigo`: `UNIQUE (codigo_unico)`

Índices:

- `uq_fg_anulacion_credito_activa`: `UNIQUE btree (credito_id) WHERE ((credito_id IS NOT NULL) AND ((estado)::text = ANY (ARRAY[('BORRADOR'::character varying)::text, ('PENDIENTE'::character varying)::text, ('ACEPTADO'::character varying)::text])))`
- `uq_fg_anulacion_debito_activa`: `UNIQUE btree (debito_id) WHERE ((debito_id IS NOT NULL) AND ((estado)::text = ANY (ARRAY[('BORRADOR'::character varying)::text, ('PENDIENTE'::character varying)::text, ('ACEPTADO'::character varying)::text])))`
- `uq_fg_anulacion_facturacion_activa`: `UNIQUE btree (facturacion_id) WHERE ((facturacion_id IS NOT NULL) AND ((estado)::text = ANY (ARRAY[('BORRADOR'::character varying)::text, ('PENDIENTE'::character varying)::text, ('ACEPTADO'::character varying)::text])))`

La usan: `fg_documento_electronico_operacion`.

### fg_documento_electronico_operacion

Intentos de notas y anulaciones ante el proveedor.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `facturacion_id` | bigint | No |  | FK a `fg_facturacion.id` |  |
| `credito_id` | bigint | No |  | FK a `fg_credito.id` |  |
| `debito_id` | bigint | No |  | FK a `fg_debito.id` |  |
| `anulacion_id` | bigint | No |  | FK a `fg_documento_anulacion.id` |  |
| `operacion` | varchar(30) | Sí |  |  |  |
| `numero_intento` | integer | Sí |  |  |  |
| `estado` | varchar(20) | Sí |  |  |  |
| `solicitud` | jsonb | Sí |  |  |  |
| `respuesta` | jsonb | No |  |  |  |
| `http_status` | integer | No |  |  |  |
| `error` | text | No |  |  |  |
| `usuario_creacion` | varchar(255) | Sí |  | FK a `fg_usuario.username` |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `fecha_finalizacion` | timestamp | No |  |  |  |

Reglas:

- `ck_fg_doc_operacion_documento`: `CHECK ((num_nonnulls(facturacion_id, credito_id, debito_id, anulacion_id) = 1))`
- `ck_fg_doc_operacion_estado`: `CHECK (((estado)::text = ANY (ARRAY[('PENDIENTE'::character varying)::text, ('ACEPTADO'::character varying)::text, ('PROCESANDO'::character varying)::text, ('RECHAZADO'::character varying)::text, ('ERROR'::character varying)::text])))`
- `ck_fg_doc_operacion_intento`: `CHECK ((numero_intento > 0))`
- `ck_fg_doc_operacion_tipo`: `CHECK (((operacion)::text = ANY (ARRAY[('EMITIR'::character varying)::text, ('CONSULTAR'::character varying)::text, ('ANULAR'::character varying)::text, ('CONSULTAR_ANULACION'::character varying)::text])))`

Índices:

- `ix_fg_doc_operacion_anulacion`: `btree (anulacion_id, fecha_creacion DESC)`
- `ix_fg_doc_operacion_credito`: `btree (credito_id, fecha_creacion DESC)`
- `ix_fg_doc_operacion_debito`: `btree (debito_id, fecha_creacion DESC)`
- `ix_fg_doc_operacion_facturacion`: `btree (facturacion_id, fecha_creacion DESC)`

## Chips e inventario

### fg_producto_inventariable

Productos con control de stock.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `codigo` | varchar(60) | Sí |  |  |  |
| `nombre` | varchar(200) | Sí |  |  |  |
| `producto_facturacion_id` | bigint | No |  | FK a `fg_producto_facturacion.id` |  |
| `control_stock` | boolean | Sí | `true` |  |  |
| `activo` | boolean | Sí | `true` |  |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `fecha_modificacion` | timestamp | No |  |  |  |
| `tipo` | varchar(100) | Sí | `'OTRO_PRODUCTO_FISICO'::character varying` |  |  |
| `codigo_autogenerable` | boolean | Sí | `false` |  |  |

Reglas:

- `ck_fg_producto_inventariable_codigo`: `CHECK ((btrim((codigo)::text) <> ''::text))`
- `ck_fg_producto_inventariable_nombre`: `CHECK ((btrim((nombre)::text) <> ''::text))`
- `fg_producto_inventariable_codigo_key`: `UNIQUE (codigo)`

La usan: `fg_certificado`, `fg_chip`, `fg_chip_almacen_central`, `fg_chip_almacen_central_saldo`, `fg_chip_codigo_reserva`, `fg_chip_inventario_pendiente`, `fg_inventario_cantidad_movimiento`, `fg_producto_facturacion`, `fg_producto_inventariable_sede`, `fg_venta_detalle`.

### fg_producto_inventariable_sede

Precio, stock y venta permitidos por sede.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `producto_inventariable_id` | bigint | Sí |  | FK a `fg_producto_inventariable.id` |  |
| `planta_key` | varchar | Sí |  | FK a `fg_planta.key` |  |
| `precio` | numeric(14,2) | Sí |  |  |  |
| `activo` | boolean | Sí | `true` |  |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `fecha_modificacion` | timestamp | No |  |  |  |
| `stock_permitido` | boolean | Sí | `false` |  |  |
| `venta_habilitada` | boolean | Sí | `false` |  |  |
| `producto_facturacion_id` | bigint | No |  | FK a `fg_producto_facturacion.id` |  |

Reglas:

- `ck_fg_producto_inventariable_sede_precio`: `CHECK ((precio > (0)::numeric))`
- `uq_fg_producto_inventariable_sede`: `UNIQUE (producto_inventariable_id, planta_key)`

Índices:

- `ix_fg_producto_inventariable_sede_producto_fiscal`: `btree (producto_facturacion_id)`

### fg_inventario_cantidad_movimiento

Movimientos de productos sin número de serie. Inmutable.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `producto_inventariable_id` | bigint | Sí |  | FK a `fg_producto_inventariable.id` |  |
| `planta_key` | varchar | Sí |  | FK a `fg_planta.key` |  |
| `tipo_movimiento` | varchar(20) | Sí |  |  |  |
| `sentido` | varchar(10) | Sí |  |  |  |
| `cantidad` | numeric(12,3) | Sí |  |  |  |
| `operacion_detalle_id` | bigint | No |  | FK a `fg_operacion_detalle.id` |  |
| `usuario` | varchar | Sí |  | FK a `fg_usuario.username` |  |
| `referencia` | varchar(250) | No |  |  |  |
| `detalles` | jsonb | Sí | `'{}'::jsonb` |  |  |
| `fecha_creacion` | timestamptz | Sí | `CURRENT_TIMESTAMP` |  |  |

Reglas:

- `fg_inventario_cantidad_movimiento_cantidad_check`: `CHECK ((cantidad > (0)::numeric))`
- `fg_inventario_cantidad_movimiento_sentido_check`: `CHECK (((sentido)::text = ANY (ARRAY[('ENTRADA'::character varying)::text, ('SALIDA'::character varying)::text])))`
- `fg_inventario_cantidad_movimiento_tipo_movimiento_check`: `CHECK (((tipo_movimiento)::text = ANY (ARRAY[('INGRESO'::character varying)::text, ('VENTA'::character varying)::text, ('AJUSTE'::character varying)::text, ('DEVOLUCION'::character varying)::text])))`
- `fg_inventario_cantidad_movimiento_tipo_sentido_ck`: `CHECK (((((tipo_movimiento)::text = ANY (ARRAY[('INGRESO'::character varying)::text, ('DEVOLUCION'::character varying)::text])) AND ((sentido)::text = 'ENTRADA'::text)) OR (((tipo_movimiento)::text = 'VENTA'::text) AND ((sentido)::text = 'SALIDA'::text)) OR ((tipo_movimiento)::text = 'AJUSTE'::text)))`
- `fg_inventario_cantidad_movimiento_venta_uk`: `UNIQUE (operacion_detalle_id)`

Índices:

- `fg_inventario_cantidad_movimiento_operacion_idx`: `btree (operacion_detalle_id) WHERE (operacion_detalle_id IS NOT NULL)`
- `fg_inventario_cantidad_movimiento_stock_idx`: `btree (producto_inventariable_id, planta_key, fecha_creacion, id)`

Triggers: `fg_inventario_cantidad_movimiento_inmutable` ejecuta `fg_bloquear_mutacion_movimiento_inventario_cantidad`.

### fg_chip

Chips identificados por su código, con sede y estado.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `producto_inventariable_id` | bigint | Sí |  | FK a `fg_producto_inventariable.id` |  |
| `numero_chip` | varchar(120) | Sí |  |  |  |
| `planta_actual_key` | varchar | Sí |  | FK a `fg_planta.key` |  |
| `estado` | varchar(20) | Sí | `'DISPONIBLE'::character varying` |  |  |
| `operacion_reserva_id` | bigint | No |  | FK a `fg_operacion_comercial.id` |  |
| `reservado_en` | timestamp | No |  |  |  |
| `creado_por` | varchar | Sí |  | FK a `fg_usuario.username` |  |
| `creado_en` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `actualizado_por` | varchar | No |  | FK a `fg_usuario.username` |  |
| `actualizado_en` | timestamp | No |  |  |  |

Reglas:

- `ck_fg_chip_estado`: `CHECK (((estado)::text = ANY (ARRAY[('DISPONIBLE'::character varying)::text, ('RESERVADO'::character varying)::text, ('VENDIDO'::character varying)::text, ('BAJA'::character varying)::text])))`
- `ck_fg_chip_numero`: `CHECK ((btrim((numero_chip)::text) <> ''::text))`
- `ck_fg_chip_reserva`: `CHECK (((((estado)::text = 'RESERVADO'::text) AND (reservado_en IS NOT NULL)) OR (((estado)::text <> 'RESERVADO'::text) AND (operacion_reserva_id IS NULL) AND (reservado_en IS NULL))))`
- `fg_chip_numero_chip_key`: `UNIQUE (numero_chip)`

Índices:

- `ix_fg_chip_stock`: `btree (planta_actual_key, estado, producto_inventariable_id)`

La usan: `fg_certificado_chip`, `fg_certificado_esquela`, `fg_chip_movimiento`, `fg_operacion_detalle_chip`, `fg_venta_detalle`.

### fg_chip_movimiento

Historial de cada chip.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `chip_id` | bigint | Sí |  | FK a `fg_chip.id` |  |
| `tipo_movimiento` | varchar(20) | Sí |  |  |  |
| `planta_origen_key` | varchar | No |  | FK a `fg_planta.key` |  |
| `planta_destino_key` | varchar | No |  | FK a `fg_planta.key` |  |
| `usuario` | varchar | Sí |  | FK a `fg_usuario.username` |  |
| `fecha` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `referencia` | varchar(200) | No |  |  |  |
| `certificado_id` | bigint | No |  | FK a `fg_certificado.id` |  |
| `operacion_comercial_id` | bigint | No |  | FK a `fg_operacion_comercial.id` |  |
| `detalles` | jsonb | Sí | `'{}'::jsonb` |  |  |

Reglas:

- `ck_fg_chip_movimiento_tipo`: `CHECK (((tipo_movimiento)::text = ANY (ARRAY[('INGRESO'::character varying)::text, ('TRANSFERENCIA'::character varying)::text, ('RESERVA'::character varying)::text, ('LIBERACION'::character varying)::text, ('VENTA'::character varying)::text, ('AJUSTE'::character varying)::text, ('BAJA'::character varying)::text])))`

Índices:

- `ix_fg_chip_movimiento_chip`: `btree (chip_id, fecha DESC, id DESC)`

### fg_certificado_chip

Chip usado en cada certificado.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `certificado_id` | bigint | Sí |  | PK, FK a `fg_certificado.id` |  |
| `chip_id` | bigint | Sí |  | PK, FK a `fg_chip.id` |  |
| `fecha_asociacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |

Reglas:

- `uq_fg_certificado_chip_chip`: `UNIQUE (chip_id)`

### fg_chip_codigo_reserva

Códigos de chip reservados temporalmente.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `token` | uuid | Sí |  |  |  |
| `numero_chip` | varchar(120) | Sí |  |  |  |
| `producto_inventariable_id` | bigint | Sí |  | FK a `fg_producto_inventariable.id` |  |
| `planta_key` | varchar | Sí |  | FK a `fg_planta.key` |  |
| `creado_por` | varchar | Sí |  |  |  |
| `creado_en` | timestamptz | Sí | `CURRENT_TIMESTAMP` |  |  |
| `vence_en` | timestamptz | Sí |  |  |  |

Reglas:

- `ck_fg_chip_codigo_reserva_no_vacio`: `CHECK ((btrim((numero_chip)::text) <> ''::text))`
- `uq_fg_chip_codigo_reserva_numero`: `UNIQUE (numero_chip)`

Índices:

- `idx_fg_chip_codigo_reserva_token`: `btree (token)`
- `idx_fg_chip_codigo_reserva_vencimiento`: `btree (vence_en)`

### fg_chip_inventario_pendiente

Chips recibidos o transferidos por cantidad, pendientes de consolidar.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `solicitud` | uuid | Sí |  | PK |  |
| `producto_inventariable_id` | bigint | Sí |  | FK a `fg_producto_inventariable.id` |  |
| `sede_origen` | varchar(20) | Sí |  | FK a `fg_planta.key` |  |
| `sede_destino` | varchar(20) | No |  | FK a `fg_planta.key` |  |
| `tipo` | varchar(20) | Sí |  |  |  |
| `cantidad` | integer | Sí |  |  |  |
| `codigos` | text[] | Sí | `'{}'::text[]` |  |  |
| `usuario` | varchar(255) | Sí |  |  |  |
| `fecha` | timestamptz | Sí | `clock_timestamp()` |  |  |
| `revierte_solicitud` | uuid | No |  | FK a `fg_chip_inventario_pendiente.solicitud` |  |
| `motivo` | varchar(500) | No |  |  |  |

Reglas:

- `chk_fg_chip_pendiente_codigos`: `CHECK ((cardinality(codigos) = CASE WHEN ((tipo)::text = 'CONSOLIDACION'::text) THEN cantidad ELSE 0 END))`
- `chk_fg_chip_pendiente_destino`: `CHECK ((((tipo)::text = 'TRANSFERENCIA'::text) = (sede_destino IS NOT NULL)))`
- `chk_fg_chip_pendiente_reversa`: `CHECK (((((tipo)::text = ANY ((ARRAY['DEVOLUCION'::character varying, 'REVERSION'::character varying])::text[])) = (revierte_solicitud IS NOT NULL)) AND ((revierte_solicitud IS NULL) OR ((motivo IS NOT NULL) AND (btrim((motivo)::text) <> ''::text)))))`
- `chk_fg_chip_pendiente_tipo`: `CHECK (((tipo)::text = ANY ((ARRAY['RECEPCION'::character varying, 'CONSOLIDACION'::character varying, 'TRANSFERENCIA'::character varying, 'DEVOLUCION'::character varying, 'REVERSION'::character varying])::text[])))`
- `fg_chip_inventario_pendiente_cantidad_check`: `CHECK ((cantidad > 0))`
- `fg_chip_inventario_pendiente_check1`: `CHECK (((sede_destino IS NULL) OR ((sede_origen)::text <> (sede_destino)::text)))`

Índices:

- `ix_fg_chip_pendiente_destino`: `btree (sede_destino, producto_inventariable_id, fecha DESC) WHERE (sede_destino IS NOT NULL)`
- `ix_fg_chip_pendiente_origen`: `btree (sede_origen, producto_inventariable_id, fecha DESC)`
- `uk_fg_chip_pendiente_revierte`: `UNIQUE btree (revierte_solicitud)`

Triggers: `fg_chip_pendiente_guardia` ejecuta `fg_chip_pendiente_guardia`; `fg_chip_pendiente_inmutable` ejecuta `fg_corr_movimiento_inmutable`.

### fg_chip_almacen_central

Movimientos del almacén central de chips.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `solicitud` | uuid | Sí |  |  |  |
| `producto_inventariable_id` | bigint | Sí |  | FK a `fg_producto_inventariable.id` |  |
| `tipo` | varchar(15) | Sí |  |  |  |
| `cantidad` | integer | Sí |  |  |  |
| `sede_destino` | varchar(20) | No |  | FK a `fg_planta.key` |  |
| `anula_solicitud` | uuid | No |  | FK a `fg_chip_almacen_central.solicitud` |  |
| `saldo_anterior` | bigint | Sí |  |  |  |
| `saldo_posterior` | bigint | Sí |  |  |  |
| `documento` | varchar(100) | No |  |  |  |
| `observacion` | varchar(500) | No |  |  |  |
| `usuario` | varchar(255) | Sí |  |  |  |
| `fecha` | timestamptz | Sí | `clock_timestamp()` |  |  |

Reglas:

- `chk_fg_chip_central_destino`: `CHECK ((((tipo)::text = 'DISTRIBUCION'::text) = (sede_destino IS NOT NULL)))`
- `chk_fg_chip_central_reversa`: `CHECK (((((tipo)::text = ANY ((ARRAY['ANULACION'::character varying, 'DEVOLUCION'::character varying])::text[])) = (anula_solicitud IS NOT NULL)) AND ((anula_solicitud IS NULL) OR ((observacion IS NOT NULL) AND (btrim((observacion)::text) <> ''::text)))))`
- `chk_fg_chip_central_saldo`: `CHECK ((saldo_posterior = (saldo_anterior + CASE WHEN ((tipo)::text = ANY ((ARRAY['RECEPCION'::character varying, 'DEVOLUCION'::character varying])::text[])) THEN cantidad ELSE (- cantidad) END)))`
- `chk_fg_chip_central_tipo`: `CHECK (((tipo)::text = ANY ((ARRAY['RECEPCION'::character varying, 'DISTRIBUCION'::character varying, 'ANULACION'::character varying, 'DEVOLUCION'::character varying])::text[])))`
- `fg_chip_almacen_central_cantidad_check`: `CHECK ((cantidad > 0))`
- `fg_chip_almacen_central_saldo_posterior_check`: `CHECK ((saldo_posterior >= 0))`
- `fg_chip_almacen_central_anula_solicitud_key`: `UNIQUE (anula_solicitud)`
- `fg_chip_almacen_central_solicitud_key`: `UNIQUE (solicitud)`

Triggers: `fg_chip_central_aplicar` ejecuta `fg_chip_central_aplicar`; `fg_chip_central_contraparte` ejecuta `fg_chip_central_contraparte`; `fg_chip_central_inmutable` ejecuta `fg_corr_movimiento_inmutable`.

### fg_chip_almacen_central_saldo

Saldo del almacén central de chips.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `producto_inventariable_id` | bigint | Sí |  | PK, FK a `fg_producto_inventariable.id` |  |
| `saldo` | bigint | Sí | `0` |  |  |

Reglas:

- `fg_chip_almacen_central_saldo_saldo_check`: `CHECK ((saldo >= 0))`

### fg_hoja_tipo

Hojas para venta: GNV, GLP y Conformidad, con su código DG y su producto fiscal.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `clave` | varchar(15) | Sí |  | PK |  |
| `codigo_dg` | varchar(5) | Sí |  |  |  |
| `nombre` | varchar(60) | Sí |  |  |  |
| `leyenda` | varchar(60) | Sí |  |  |  |
| `producto_facturacion_id` | bigint | No |  | FK a `fg_producto_facturacion.id` |  |
| `orden` | integer | Sí |  |  |  |
| `usuario` | varchar(80) | No |  |  |  |
| `modificado_en` | timestamptz | No |  |  |  |

Reglas:

- `fg_hoja_tipo_codigo_dg_key`: `UNIQUE (codigo_dg)`

La usan: `fg_hoja`, `fg_hoja_ingreso`, `fg_hoja_movimiento`, `fg_hoja_venta`.

### fg_hoja_ingreso

Lotes de hojas para venta: rango, precio, fecha y quién los registró.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `idempotencia` | uuid | Sí |  |  |  |
| `planta_key` | varchar(20) | Sí |  | FK a `fg_planta.key` |  |
| `tipo` | varchar(15) | Sí |  | FK a `fg_hoja_tipo.clave` |  |
| `numero_desde` | bigint | Sí |  |  |  |
| `numero_hasta` | bigint | Sí |  |  |  |
| `ancho` | smallint | Sí |  |  |  |
| `cantidad` | bigint | No | `((numero_hasta - numero_desde) + 1)` |  |  |
| `precio_ingreso` | numeric(12,2) | Sí |  |  |  |
| `precio_vigente` | numeric(12,2) | Sí |  |  |  |
| `observacion` | varchar(500) | No |  |  |  |
| `estado` | varchar(10) | Sí | `'ACTIVO'::character varying` |  |  |
| `usuario` | varchar(80) | Sí |  |  |  |
| `registrado_en` | timestamptz | Sí | `clock_timestamp()` |  |  |

Reglas:

- `chk_fg_hoja_ingreso_ancho`: `CHECK (((ancho >= length((numero_hasta)::text)) AND (ancho <= 15)))`
- `chk_fg_hoja_ingreso_estado`: `CHECK (((estado)::text = ANY ((ARRAY['ACTIVO'::character varying, 'ANULADO'::character varying])::text[])))`
- `chk_fg_hoja_ingreso_precio`: `CHECK (((precio_ingreso > (0)::numeric) AND (precio_vigente > (0)::numeric)))`
- `chk_fg_hoja_ingreso_rango`: `CHECK (((numero_desde >= 1) AND (numero_hasta >= numero_desde) AND ((numero_hasta - numero_desde) < 50000)))`
- `fg_hoja_ingreso_idempotencia_key`: `UNIQUE (idempotencia)`
- `excl_fg_hoja_ingreso`: `EXCLUDE USING gist (tipo WITH =, int8range(numero_desde, numero_hasta, '[]'::text) WITH &&) WHERE (((estado)::text = 'ACTIVO'::text))`

Índices:

- `ix_fg_hoja_ingreso_sede`: `btree (planta_key, tipo, numero_desde)`

Triggers: `fg_hoja_ingreso_sede` ejecuta `fg_hoja_sede_habilitada`.

La usan: `fg_hoja`, `fg_hoja_movimiento`.

### fg_hoja

Existencias de hojas para venta por rangos sin huecos ni solapes.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `tipo` | varchar(15) | Sí |  | PK, FK a `fg_hoja_tipo.clave` |  |
| `numero` | bigint | Sí |  | PK |  |
| `ingreso_id` | bigint | Sí |  | FK a `fg_hoja_ingreso.id` |  |
| `planta_key` | varchar(20) | Sí |  |  |  |
| `estado` | varchar(22) | Sí | `'DISPONIBLE'::character varying` |  |  |
| `venta_id` | bigint | No |  | FK a `fg_hoja_venta.id` |  |

Reglas:

- `chk_fg_hoja_estado`: `CHECK (((estado)::text = ANY ((ARRAY['DISPONIBLE'::character varying, 'RESERVADA'::character varying, 'VENDIDA'::character varying, 'PENDIENTE_DEVOLUCION'::character varying, 'RETIRADA'::character varying])::text[])))`
- `chk_fg_hoja_venta`: `CHECK ( CASE WHEN ((estado)::text = ANY ((ARRAY['RESERVADA'::character varying, 'VENDIDA'::character varying, 'PENDIENTE_DEVOLUCION'::character varying])::text[])) THEN (venta_id IS NOT NULL) WHEN ((estado)::text = 'DISPONIBLE'::text) THEN (venta_id IS NULL) ELSE true END)`

Índices:

- `ix_fg_hoja_ingreso_id`: `btree (ingreso_id)`
- `ix_fg_hoja_sede`: `btree (planta_key, tipo, estado, numero)`
- `ix_fg_hoja_venta_id`: `btree (venta_id) WHERE (venta_id IS NOT NULL)`

### fg_hoja_taller

Talleres independientes que venden hojas.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `ruc` | varchar(11) | No |  |  |  |
| `razon_social` | varchar(250) | Sí |  |  |  |
| `nombre_comercial` | varchar(250) | No |  |  |  |
| `activo` | boolean | Sí | `true` |  |  |
| `usuario` | varchar(80) | Sí |  |  |  |
| `creado_en` | timestamptz | Sí | `clock_timestamp()` |  |  |
| `modificado_en` | timestamptz | No |  |  |  |

Reglas:

- `chk_fg_hoja_taller_nombre`: `CHECK ((btrim((razon_social)::text) <> ''::text))`
- `chk_fg_hoja_taller_ruc`: `CHECK (((ruc IS NULL) OR ((ruc)::text ~ '^[0-9]{11}$'::text)))`

Índices:

- `uk_fg_hoja_taller_nombre`: `UNIQUE btree (upper(btrim((razon_social)::text))) WHERE (ruc IS NULL)`
- `uk_fg_hoja_taller_ruc`: `UNIQUE btree (ruc) WHERE (ruc IS NOT NULL)`

La usan: `fg_hoja_venta`.

### fg_hoja_punto_venta

Puntos de venta de hojas y sus datos de contacto.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `planta_key` | varchar(20) | Sí |  | FK a `fg_planta.key` |  |
| `nombre` | varchar(120) | Sí |  |  |  |
| `telefono` | varchar(50) | No |  |  |  |
| `correo` | varchar(150) | No |  |  |  |
| `predeterminado` | boolean | Sí | `false` |  |  |
| `activo` | boolean | Sí | `true` |  |  |
| `usuario` | varchar(80) | Sí |  |  |  |
| `creado_en` | timestamptz | Sí | `clock_timestamp()` |  |  |
| `modificado_en` | timestamptz | No |  |  |  |

Reglas:

- `chk_fg_hoja_pv_nombre`: `CHECK ((btrim((nombre)::text) <> ''::text))`

Índices:

- `uk_fg_hoja_pv_nombre`: `UNIQUE btree (planta_key, upper(btrim((nombre)::text)))`
- `uk_fg_hoja_pv_predeterminado`: `UNIQUE btree (planta_key) WHERE (predeterminado AND activo)`

La usan: `fg_hoja_venta`.

### fg_hoja_venta

Venta de hojas: rango, taller, importe y estado.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `operacion_id` | bigint | Sí |  | FK a `fg_operacion_comercial.id` |  |
| `planta_key` | varchar(20) | Sí |  | FK a `fg_planta.key` |  |
| `tipo` | varchar(15) | Sí |  | FK a `fg_hoja_tipo.clave` |  |
| `numero_desde` | bigint | Sí |  |  |  |
| `numero_hasta` | bigint | Sí |  |  |  |
| `ancho` | smallint | Sí |  |  |  |
| `cantidad` | bigint | No | `((numero_hasta - numero_desde) + 1)` |  |  |
| `importe_total` | numeric(14,2) | Sí |  |  |  |
| `taller_id` | bigint | Sí |  | FK a `fg_hoja_taller.id` |  |
| `taller_ruc` | varchar(11) | No |  |  |  |
| `taller_nombre` | varchar(250) | Sí |  |  |  |
| `punto_venta_id` | bigint | Sí |  | FK a `fg_hoja_punto_venta.id` |  |
| `punto_venta_nombre` | varchar(120) | Sí |  |  |  |
| `punto_venta_telefono` | varchar(50) | No |  |  |  |
| `punto_venta_correo` | varchar(150) | No |  |  |  |
| `estado` | varchar(22) | Sí | `'RESERVADA'::character varying` |  |  |
| `usuario` | varchar(80) | Sí |  |  |  |
| `registrado_en` | timestamptz | Sí | `clock_timestamp()` |  |  |

Reglas:

- `chk_fg_hoja_venta_estado`: `CHECK (((estado)::text = ANY ((ARRAY['RESERVADA'::character varying, 'VENDIDA'::character varying, 'PENDIENTE_DEVOLUCION'::character varying, 'DEVUELTA'::character varying, 'LIBERADA'::character varying])::text[])))`
- `chk_fg_hoja_venta_rango`: `CHECK (((numero_desde >= 1) AND (numero_hasta >= numero_desde)))`
- `fg_hoja_venta_operacion_id_key`: `UNIQUE (operacion_id)`

Índices:

- `ix_fg_hoja_venta_sede`: `btree (planta_key, tipo, numero_desde)`

Triggers: `fg_hoja_venta_sede` ejecuta `fg_hoja_sede_habilitada`.

La usan: `fg_hoja`, `fg_hoja_movimiento`, `fg_hoja_venta_linea`.

### fg_hoja_venta_linea

Tramos de cada venta de hojas con el precio de su lote.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `operacion_detalle_id` | bigint | Sí |  | PK, FK a `fg_operacion_detalle.id` |  |
| `venta_id` | bigint | Sí |  | FK a `fg_hoja_venta.id` |  |
| `numero_desde` | bigint | Sí |  |  |  |
| `numero_hasta` | bigint | Sí |  |  |  |
| `precio_unitario` | numeric(12,2) | Sí |  |  |  |

Reglas:

- `chk_fg_hoja_linea`: `CHECK (((numero_hasta >= numero_desde) AND (precio_unitario > (0)::numeric)))`
- `uk_fg_hoja_linea`: `UNIQUE (venta_id, numero_desde)`

### fg_hoja_movimiento

Kardex de hojas para venta. Inmutable.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `planta_key` | varchar(20) | Sí |  | FK a `fg_planta.key` |  |
| `tipo` | varchar(15) | Sí |  | FK a `fg_hoja_tipo.clave` |  |
| `movimiento` | varchar(20) | Sí |  |  |  |
| `numero_desde` | bigint | Sí |  |  |  |
| `numero_hasta` | bigint | Sí |  |  |  |
| `ancho` | smallint | Sí |  |  |  |
| `cantidad` | bigint | No | `((numero_hasta - numero_desde) + 1)` |  |  |
| `efecto` | bigint | Sí | `0` |  |  |
| `saldo_disponible` | bigint | Sí | `0` |  |  |
| `precio_unitario` | numeric(12,2) | No |  |  |  |
| `ingreso_id` | bigint | No |  | FK a `fg_hoja_ingreso.id` |  |
| `venta_id` | bigint | No |  | FK a `fg_hoja_venta.id` |  |
| `motivo` | varchar(500) | No |  |  |  |
| `idempotencia` | uuid | No |  |  |  |
| `usuario` | varchar(80) | Sí |  |  |  |
| `registrado_en` | timestamptz | Sí | `clock_timestamp()` |  |  |

Reglas:

- `chk_fg_hoja_mov_motivo`: `CHECK ((((movimiento)::text <> ALL ((ARRAY['ANULACION_INGRESO'::character varying, 'AJUSTE'::character varying, 'DEVOLUCION'::character varying, 'NO_DEVUELTA'::character varying, 'CAMBIO_PRECIO'::character varying])::text[])) OR ((motivo IS NOT NULL) AND (btrim((motivo)::text) <> ''::text))))`
- `chk_fg_hoja_mov_rango`: `CHECK ((numero_hasta >= numero_desde))`
- `chk_fg_hoja_mov_tipo`: `CHECK (((movimiento)::text = ANY ((ARRAY['INGRESO'::character varying, 'ANULACION_INGRESO'::character varying, 'RESERVA'::character varying, 'LIBERACION'::character varying, 'VENTA'::character varying, 'ANULACION_VENTA'::character varying, 'DEVOLUCION'::character varying, 'NO_DEVUELTA'::character varying, 'AJUSTE'::character varying, 'CAMBIO_PRECIO'::character varying])::text[])))`
- `chk_fg_hoja_mov_venta`: `CHECK ((((movimiento)::text <> ALL ((ARRAY['RESERVA'::character varying, 'LIBERACION'::character varying, 'VENTA'::character varying, 'ANULACION_VENTA'::character varying, 'DEVOLUCION'::character varying, 'NO_DEVUELTA'::character varying])::text[])) OR (venta_id IS NOT NULL)))`

Índices:

- `ix_fg_hoja_mov_kardex`: `btree (planta_key, tipo, id DESC)`
- `ix_fg_hoja_mov_venta`: `btree (venta_id) WHERE (venta_id IS NOT NULL)`
- `uk_fg_hoja_mov_idempotencia`: `UNIQUE btree (idempotencia) WHERE (idempotencia IS NOT NULL)`

Triggers: `fg_hoja_movimiento_aplicar` ejecuta `fg_hoja_movimiento_aplicar`; `fg_hoja_movimiento_inmutable` ejecuta `fg_corr_movimiento_inmutable`.

## Correlativos, hojas y stickers

### fg_correlativo_certificado

Numeración del modelo inicial. Se conserva por compatibilidad.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `tipo_certificado_clave` | varchar(30) | Sí |  | FK a `fg_tipo_certificado.clave` |  |
| `nro_actual` | bigint | Sí | `0` |  |  |
| `activo` | boolean | Sí | `true` |  |  |
| `fecha_modificacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `planta_key` | varchar(20) | Sí |  | FK a `fg_planta.key` |  |
| `nro_inicio` | bigint | Sí |  |  |  |
| `nro_maximo` | bigint | Sí |  |  |  |
| `fecha_asignacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `fecha_cierre` | timestamp | No |  |  |  |
| `modalidad` | varchar(20) | Sí |  |  | Modalidad exacta del rango: INICIAL, ANUAL o UNICA para Conformidad. |

Reglas:

- `chk_cierre`: `CHECK (((activo = false) OR (fecha_cierre IS NULL)))`
- `chk_fg_correlativo_modalidad`: `CHECK (((modalidad)::text = ANY (ARRAY[('INICIAL'::character varying)::text, ('ANUAL'::character varying)::text, ('UNICA'::character varying)::text])))`
- `chk_nro_actual_max`: `CHECK ((nro_actual <= nro_maximo))`
- `chk_nro_actual_min`: `CHECK ((nro_actual >= (nro_inicio - 1)))`
- `chk_nro_inicio`: `CHECK ((nro_inicio > 0))`
- `chk_nro_maximo`: `CHECK ((nro_maximo >= nro_inicio))`
- `fg_correlativo_certificado_hist_key`: `UNIQUE (planta_key, tipo_certificado_clave, modalidad, nro_inicio, nro_maximo)`
- `excl_fg_correlativo_rango`: `EXCLUDE USING gist (tipo_certificado_clave WITH =, int8range(nro_inicio, nro_maximo, '[]'::text) WITH &&)`

Índices:

- `fg_correlativo_certificado_activo_idx`: `UNIQUE btree (planta_key, tipo_certificado_clave, modalidad) WHERE (activo = true)`
- `idx_fg_correlativo_certificado_listado`: `btree (planta_key, tipo_certificado_clave, modalidad, activo)`

### fg_correlativo_certificado_sede

Rangos de números DG recibidos por sede.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `planta_key` | varchar | Sí |  | FK a `fg_planta.key` |  |
| `rango_inicio` | bigint | Sí |  |  |  |
| `rango_fin` | bigint | Sí |  |  |  |
| `numero_actual` | bigint | Sí |  |  |  |
| `cantidad` | bigint | No | `((rango_fin - rango_inicio) + 1)` |  |  |
| `disponibles` | bigint | No | `(rango_fin - numero_actual)` |  |  |
| `estado` | varchar | Sí | `'ACTIVO'::character varying` |  |  |
| `fecha_asignacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `fecha_cierre` | timestamp | No |  |  |  |
| `observacion` | varchar(500) | No |  |  |  |
| `fecha_creacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `fecha_modificacion` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `tipo_certificado_clave` | varchar(30) | No |  | FK a `fg_tipo_certificado.clave` |  |
| `codigo_dg` | varchar(2) | No |  |  |  |
| `fecha_recepcion` | date | No |  |  |  |
| `responsable` | varchar(150) | No |  |  |  |
| `hojas` | integer | No |  |  |  |
| `stickers` | integer | No |  |  |  |
| `documento` | varchar(100) | No |  |  |  |
| `usuario_registro` | varchar(80) | No |  |  |  |
| `rango_origen_id` | bigint | No |  | FK a `fg_correlativo_certificado_sede.id` |  |
| `archivado_en` | timestamptz | No |  |  |  |
| `archivado_por` | varchar(80) | No |  |  |  |
| `archivado_motivo` | varchar(500) | No |  |  |  |
| `ciclo` | integer | Sí | `1` |  |  |

Reglas:

- `chk_corr_sede_actual`: `CHECK (((numero_actual >= (rango_inicio - 1)) AND (numero_actual <= rango_fin)))`
- `chk_corr_sede_agotado_coherente`: `CHECK ((((estado)::text <> 'AGOTADO'::text) OR (numero_actual >= rango_fin)))`
- `chk_corr_sede_agotado_sin_cierre`: `CHECK ((((estado)::text <> 'AGOTADO'::text) OR (fecha_cierre IS NULL)))`
- `chk_corr_sede_anulado`: `CHECK ((((estado)::text <> 'ANULADO'::text) OR (fecha_cierre IS NOT NULL)))`
- `chk_corr_sede_archivado`: `CHECK ((((archivado_en IS NULL) AND (archivado_por IS NULL) AND (archivado_motivo IS NULL)) OR ((archivado_en IS NOT NULL) AND (archivado_por IS NOT NULL) AND (archivado_motivo IS NOT NULL) AND (btrim((archivado_motivo)::text) <> ''::text) AND ((estado)::text = ANY ((ARRAY['AGOTADO'::character varying, 'CERRADO'::character varying, 'ANULADO'::character varying])::text[])))))`
- `chk_corr_sede_cantidad_minima`: `CHECK ((((rango_fin - rango_inicio) + 1) >= 1))`
- `chk_corr_sede_cierre`: `CHECK ((((estado)::text <> 'CERRADO'::text) OR (fecha_cierre IS NOT NULL)))`
- `chk_corr_sede_desde`: `CHECK ((rango_inicio > 0))`
- `chk_corr_sede_estado_serie`: `CHECK ((((codigo_dg IS NULL) AND ((estado)::text = ANY ((ARRAY['ACTIVO'::character varying, 'AGOTADO'::character varying, 'CERRADO'::character varying])::text[]))) OR ((codigo_dg IS NOT NULL) AND ((estado)::text = ANY ((ARRAY['VIGENTE'::character varying, 'AGOTADO'::character varying, 'CERRADO'::character varying, 'ANULADO'::character varying])::text[])))))`
- `chk_corr_sede_fisicos`: `CHECK (((hojas >= 0) AND (stickers >= 0)))`
- `chk_corr_sede_hasta`: `CHECK ((rango_fin >= rango_inicio))`
- `chk_corr_sede_recepcion`: `CHECK (((codigo_dg IS NULL) OR ((fecha_recepcion IS NOT NULL) AND (btrim((responsable)::text) <> ''::text) AND (usuario_registro IS NOT NULL))))`
- `chk_corr_sede_tipo_completo`: `CHECK (((codigo_dg IS NULL) = (tipo_certificado_clave IS NULL)))`
- `excl_fg_corr_dg_ciclo_numero`: `EXCLUDE USING gist (codigo_dg WITH =, ciclo WITH =, int8range(rango_inicio, rango_fin, '[]'::text) WITH &&) WHERE (((codigo_dg IS NOT NULL) AND ((estado)::text <> 'ANULADO'::text)))`
- `excl_fg_corr_mixto_numero`: `EXCLUDE USING gist (int8range(rango_inicio, rango_fin, '[]'::text) WITH &&) WHERE (((codigo_dg IS NULL) AND ((estado)::text = 'ACTIVO'::text)))`

Índices:

- `idx_fg_corr_sede_consumo`: `btree (planta_key) WHERE ((estado)::text = 'ACTIVO'::text)`
- `idx_fg_corr_sede_estado`: `btree (estado, fecha_asignacion)`
- `idx_fg_corr_sede_planta`: `btree (planta_key, rango_inicio)`
- `ix_fg_corr_sede_fifo`: `btree (planta_key, codigo_dg, fecha_recepcion, rango_inicio, id) WHERE ((estado)::text = 'VIGENTE'::text)`
- `uk_fg_corr_sede_activo`: `UNIQUE btree (planta_key) WHERE ((estado)::text = 'ACTIVO'::text)`

Triggers: `fg_central_guardia_sede` ejecuta `fg_central_guardia_sede`; `fg_corr_ciclo_fijar` ejecuta `fg_corr_ciclo_fijar`; `fg_corr_guardia` ejecuta `fg_corr_guardia`.

La usan: `fg_certificado_reemplazo`, `fg_correlativo_movimiento`, `fg_correlativo_numero_inutilizado`, `fg_correlativo_rectificacion_tramo`.

### fg_correlativo_tipo_config

Hojas y stickers que consume cada tipo de certificado.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `tipo_certificado_clave` | varchar(30) | Sí |  | PK, FK a `fg_tipo_certificado.clave` |  |
| `hojas_por_certificado` | smallint | No |  |  |  |
| `stickers_por_certificado` | smallint | No |  |  |  |
| `hojas_obligatorio` | boolean | Sí | `false` |  |  |
| `stickers_obligatorio` | boolean | Sí | `false` |  |  |
| `usuario` | varchar(80) | Sí |  |  |  |
| `modificado_en` | timestamptz | Sí | `clock_timestamp()` |  |  |

Reglas:

- `fg_correlativo_tipo_config_check`: `CHECK (((NOT hojas_obligatorio) OR (hojas_por_certificado IS NOT NULL)))`
- `fg_correlativo_tipo_config_check1`: `CHECK (((NOT stickers_obligatorio) OR (stickers_por_certificado IS NOT NULL)))`
- `fg_correlativo_tipo_config_hojas_por_certificado_check`: `CHECK (((hojas_por_certificado >= 0) AND (hojas_por_certificado <= 50)))`
- `fg_correlativo_tipo_config_stickers_por_certificado_check`: `CHECK (((stickers_por_certificado >= 0) AND (stickers_por_certificado <= 50)))`

### fg_correlativo_sede_config

Modo de control de correlativos en cada sede.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `planta_key` | varchar(20) | Sí |  | PK, FK a `fg_planta.key` |  |
| `modo` | varchar(12) | Sí |  |  |  |
| `activaciones` | integer | Sí | `1` |  |  |
| `motivo` | varchar(500) | Sí |  |  |  |
| `usuario` | varchar(80) | Sí |  |  |  |
| `modificado_en` | timestamptz | Sí | `clock_timestamp()` |  |  |

Reglas:

- `fg_correlativo_sede_config_modo_check`: `CHECK (((modo)::text = ANY ((ARRAY['HISTORICO'::character varying, 'POR_TIPO'::character varying])::text[])))`

### fg_correlativo_saldo

Saldo de números, hojas y stickers por sede.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `planta_key` | varchar(20) | Sí |  | PK, FK a `fg_planta.key` |  |
| `serie` | varchar(5) | Sí |  | PK |  |
| `recurso` | varchar(12) | Sí |  | PK |  |
| `saldo` | bigint | Sí | `0` |  |  |
| `ciclo` | integer | Sí | `0` |  |  |
| `nivel_alertado` | varchar(5) | Sí | `'VERDE'::character varying` |  |  |

Reglas:

- `fg_correlativo_saldo_nivel_alertado_check`: `CHECK (((nivel_alertado)::text = ANY ((ARRAY['VERDE'::character varying, 'AMBAR'::character varying, 'ROJO'::character varying])::text[])))`
- `fg_correlativo_saldo_recurso_check`: `CHECK (((recurso)::text = ANY ((ARRAY['CORRELATIVO'::character varying, 'HOJA'::character varying, 'STICKER'::character varying])::text[])))`
- `fg_correlativo_saldo_saldo_check`: `CHECK ((saldo >= 0))`

### fg_correlativo_movimiento

Kardex por sede. Inmutable.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `clave` | varchar(120) | Sí |  |  |  |
| `planta_key` | varchar(20) | Sí |  | FK a `fg_planta.key` |  |
| `serie` | varchar(5) | Sí |  |  |  |
| `recurso` | varchar(12) | Sí |  |  |  |
| `tipo` | varchar(15) | Sí |  |  |  |
| `entrada` | bigint | Sí | `0` |  |  |
| `salida` | bigint | Sí | `0` |  |  |
| `saldo_anterior` | bigint | Sí |  |  |  |
| `saldo_posterior` | bigint | Sí |  |  |  |
| `rango_id` | bigint | No |  | FK a `fg_correlativo_certificado_sede.id` |  |
| `certificado_id` | bigint | No |  | FK a `fg_certificado.id` |  |
| `numero_desde` | bigint | No |  |  |  |
| `numero_hasta` | bigint | No |  |  |  |
| `movimiento_origen_id` | bigint | No |  | FK a `fg_correlativo_movimiento.id` |  |
| `documento` | varchar(100) | No |  |  |  |
| `motivo` | varchar(500) | No |  |  |  |
| `usuario` | varchar(80) | Sí |  |  |  |
| `registrado_en` | timestamptz | Sí | `clock_timestamp()` |  |  |
| `reemplazo_id` | bigint | No |  | FK a `fg_certificado_reemplazo.id` |  |
| `rectificacion_id` | bigint | No |  | FK a `fg_correlativo_rectificacion.id` |  |
| `ciclo` | integer | Sí | `1` |  |  |

Reglas:

- `chk_fg_corr_mov_rectificacion`: `CHECK ((((tipo)::text <> 'RECTIFICACION'::text) OR ((rectificacion_id IS NOT NULL) AND ((recurso)::text = 'CORRELATIVO'::text) AND (salida > 0) AND (rango_id IS NOT NULL) AND (motivo IS NOT NULL) AND (btrim((motivo)::text) <> ''::text))))`
- `chk_fg_corr_mov_tipo`: `CHECK (((tipo)::text = ANY ((ARRAY['RECEPCION'::character varying, 'SALDO_INICIAL'::character varying, 'CONSUMO'::character varying, 'ANULACION'::character varying, 'AJUSTE'::character varying, 'PERDIDA'::character varying, 'DETERIORO'::character varying, 'INUTILIZACION'::character varying, 'CIERRE'::character varying, 'COMPENSACION'::character varying, 'RECTIFICACION'::character varying])::text[])))`
- `fg_correlativo_movimiento_check`: `CHECK (((saldo_posterior = ((saldo_anterior + entrada) - salida)) AND (saldo_posterior >= 0)))`
- `fg_correlativo_movimiento_check1`: `CHECK (((entrada = 0) OR (salida = 0)))`
- `fg_correlativo_movimiento_check2`: `CHECK ((((entrada + salida) > 0) OR ((tipo)::text = 'ANULACION'::text)))`
- `fg_correlativo_movimiento_check3`: `CHECK ((((tipo)::text <> ALL ((ARRAY['AJUSTE'::character varying, 'PERDIDA'::character varying, 'DETERIORO'::character varying, 'INUTILIZACION'::character varying, 'COMPENSACION'::character varying])::text[])) OR (btrim((motivo)::text) <> ''::text)))`
- `fg_correlativo_movimiento_check4`: `CHECK ((((tipo)::text <> 'COMPENSACION'::text) OR (movimiento_origen_id IS NOT NULL)))`
- `fg_correlativo_movimiento_entrada_check`: `CHECK ((entrada >= 0))`
- `fg_correlativo_movimiento_recurso_check`: `CHECK (((recurso)::text = ANY ((ARRAY['CORRELATIVO'::character varying, 'HOJA'::character varying, 'STICKER'::character varying])::text[])))`
- `fg_correlativo_movimiento_salida_check`: `CHECK ((salida >= 0))`
- `fg_correlativo_movimiento_clave_key`: `UNIQUE (clave)`

Índices:

- `ix_fg_corr_mov_certificado`: `btree (certificado_id)`
- `ix_fg_corr_mov_fecha`: `btree (registrado_en DESC, id DESC)`
- `ix_fg_corr_mov_rectificacion`: `btree (rectificacion_id) WHERE (rectificacion_id IS NOT NULL)`
- `ix_fg_corr_mov_serie`: `btree (planta_key, serie, recurso, id DESC)`
- `uk_fg_corr_mov_compensado`: `UNIQUE btree (movimiento_origen_id) WHERE ((tipo)::text = 'COMPENSACION'::text)`

Triggers: `fg_corr_aplicar_movimiento` ejecuta `fg_corr_aplicar_movimiento`; `fg_corr_ciclo_fijar` ejecuta `fg_corr_ciclo_fijar`; `fg_corr_guardia_origen` ejecuta `fg_corr_guardia_origen`; `fg_corr_movimiento_inmutable` ejecuta `fg_corr_movimiento_inmutable`.

La usan: `fg_correlativo_material_pendiente`, `fg_correlativo_numero_inutilizado`.

### fg_correlativo_reserva

Números y materiales reservados durante la emisión.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `certificado_id` | bigint | Sí |  | FK a `fg_certificado.id` |  |
| `planta_key` | varchar(20) | Sí |  | FK a `fg_planta.key` |  |
| `serie` | varchar(5) | Sí |  |  |  |
| `estado` | varchar(10) | Sí |  |  |  |
| `hojas` | smallint | No |  |  |  |
| `stickers` | smallint | No |  |  |  |
| `origen` | varchar(15) | Sí |  |  |  |
| `motivo` | varchar(200) | No |  |  |  |
| `usuario` | varchar(80) | Sí |  |  |  |
| `creada_en` | timestamptz | Sí | `clock_timestamp()` |  |  |
| `actualizada_en` | timestamptz | Sí | `clock_timestamp()` |  |  |
| `duplicado_id` | bigint | No |  | FK a `fg_certificado_duplicado.id` |  |

Reglas:

- `fg_correlativo_reserva_estado_check`: `CHECK (((estado)::text = ANY ((ARRAY['ACTIVA'::character varying, 'PENDIENTE'::character varying, 'CONSUMIDA'::character varying, 'LIBERADA'::character varying])::text[])))`
- `fg_correlativo_reserva_hojas_check`: `CHECK ((hojas >= 0))`
- `fg_correlativo_reserva_stickers_check`: `CHECK ((stickers >= 0))`

Índices:

- `ix_fg_corr_reserva_serie`: `btree (planta_key, serie, estado, id) WHERE ((estado)::text = ANY ((ARRAY['ACTIVA'::character varying, 'PENDIENTE'::character varying])::text[]))`
- `uk_fg_corr_reserva_duplicado`: `UNIQUE btree (duplicado_id) WHERE (((estado)::text <> 'LIBERADA'::text) AND (duplicado_id IS NOT NULL))`
- `uk_fg_corr_reserva_emision`: `UNIQUE btree (certificado_id) WHERE (((estado)::text <> 'LIBERADA'::text) AND (duplicado_id IS NULL))`

### fg_correlativo_numero_inutilizado

Números perdidos o anulados.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `rango_id` | bigint | Sí |  | FK a `fg_correlativo_certificado_sede.id` |  |
| `serie` | varchar(5) | Sí |  |  |  |
| `numero` | bigint | Sí |  |  |  |
| `movimiento_id` | bigint | Sí |  | FK a `fg_correlativo_movimiento.id` |  |
| `compensado_por_id` | bigint | No |  | FK a `fg_correlativo_movimiento.id` |  |
| `ciclo` | integer | Sí | `1` |  |  |

Índices:

- `ix_fg_corr_inutilizado_rango`: `btree (rango_id, numero)`
- `uk_fg_corr_inutilizado_ciclo`: `UNIQUE btree (serie, ciclo, numero) WHERE (compensado_por_id IS NULL)`

Triggers: `fg_corr_ciclo_fijar` ejecuta `fg_corr_ciclo_fijar`.

### fg_correlativo_material_pendiente

Materiales por conciliar tras un reemplazo.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `reemplazo_id` | bigint | Sí |  | FK a `fg_certificado_reemplazo.id` |  |
| `planta_key` | varchar(20) | Sí |  | FK a `fg_planta.key` |  |
| `codigo_dg` | varchar(5) | Sí |  |  |  |
| `recurso` | varchar(12) | Sí |  |  |  |
| `cantidad_prevista` | smallint | No |  |  | NULL = el tipo no tiene configurada la cantidad; no se supone ninguna |
| `causa` | varchar(20) | Sí |  |  |  |
| `usuario` | varchar(255) | Sí |  |  |  |
| `registrado_en` | timestamptz | Sí | `clock_timestamp()` |  |  |
| `cantidad_real` | smallint | No |  |  |  |
| `movimiento_id` | bigint | No |  | FK a `fg_correlativo_movimiento.id` |  |
| `conciliado_en` | timestamptz | No |  |  |  |
| `conciliado_por` | varchar(255) | No |  |  |  |
| `conciliado_motivo` | varchar(500) | No |  |  |  |

Reglas:

- `chk_fg_corr_material_conciliado`: `CHECK ((((conciliado_en IS NULL) AND (conciliado_por IS NULL) AND (conciliado_motivo IS NULL) AND (cantidad_real IS NULL) AND (movimiento_id IS NULL)) OR ((conciliado_en IS NOT NULL) AND (conciliado_por IS NOT NULL) AND (cantidad_real IS NOT NULL) AND (conciliado_motivo IS NOT NULL) AND (btrim((conciliado_motivo)::text) <> ''::text))))`
- `fg_correlativo_material_pendiente_cantidad_prevista_check`: `CHECK ((cantidad_prevista > 0))`
- `fg_correlativo_material_pendiente_cantidad_real_check`: `CHECK (((cantidad_real >= 0) AND (cantidad_real <= 50)))`
- `fg_correlativo_material_pendiente_causa_check`: `CHECK (((causa)::text = ANY ((ARRAY['SEDE_SIN_CONTROL'::character varying, 'SALDO_INSUFICIENTE'::character varying])::text[])))`
- `fg_correlativo_material_pendiente_recurso_check`: `CHECK (((recurso)::text = ANY ((ARRAY['HOJA'::character varying, 'STICKER'::character varying])::text[])))`
- `fg_correlativo_material_pendiente_movimiento_id_key`: `UNIQUE (movimiento_id)`
- `uk_fg_corr_material_reemplazo`: `UNIQUE (reemplazo_id, recurso)`

Índices:

- `ix_fg_corr_material_pendiente`: `btree (planta_key, id) WHERE (conciliado_en IS NULL)`

Triggers: `fg_corr_material_guardia` ejecuta `fg_corr_material_guardia`.

### fg_correlativo_alerta

Avisos de stock bajo y su entrega.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `clave` | varchar(80) | Sí |  |  |  |
| `planta_key` | varchar(20) | Sí |  | FK a `fg_planta.key` |  |
| `serie` | varchar(5) | Sí |  |  |  |
| `recurso` | varchar(12) | Sí |  |  |  |
| `nivel` | varchar(5) | Sí |  |  |  |
| `ciclo` | integer | Sí |  |  |  |
| `disponibles` | bigint | Sí |  |  |  |
| `estado` | varchar(10) | Sí | `'PENDIENTE'::character varying` |  |  |
| `intentos` | integer | Sí | `0` |  |  |
| `proximo_intento` | timestamptz | Sí | `clock_timestamp()` |  |  |
| `ultimo_error` | varchar(80) | No |  |  |  |
| `notificacion_id` | bigint | No |  | FK a `fg_notificacion.id` |  |
| `creada_en` | timestamptz | Sí | `clock_timestamp()` |  |  |
| `enviada_en` | timestamptz | No |  |  |  |

Reglas:

- `fg_correlativo_alerta_estado_check`: `CHECK (((estado)::text = ANY ((ARRAY['PENDIENTE'::character varying, 'ENVIADA'::character varying, 'OBSOLETA'::character varying])::text[])))`
- `fg_correlativo_alerta_nivel_check`: `CHECK (((nivel)::text = ANY ((ARRAY['AMBAR'::character varying, 'ROJO'::character varying])::text[])))`
- `fg_correlativo_alerta_clave_key`: `UNIQUE (clave)`

Índices:

- `ix_fg_corr_alerta_pendiente`: `btree (proximo_intento) WHERE ((estado)::text = 'PENDIENTE'::text)`

### fg_almacen_central_movimiento

Movimientos del almacén central de correlativos.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `solicitud` | uuid | Sí |  |  |  |
| `serie` | varchar(5) | Sí |  |  |  |
| `tipo_certificado_clave` | varchar(30) | Sí |  | FK a `fg_tipo_certificado.clave` |  |
| `recurso` | varchar(12) | Sí |  | FK a `fg_almacen_central_movimiento.recurso` |  |
| `tipo` | varchar(15) | Sí |  |  |  |
| `entrada` | bigint | Sí | `0` |  |  |
| `salida` | bigint | Sí | `0` |  |  |
| `saldo_anterior` | bigint | Sí |  |  |  |
| `saldo_posterior` | bigint | Sí |  |  |  |
| `numero_desde` | bigint | No |  |  |  |
| `numero_hasta` | bigint | No |  |  |  |
| `planta_destino` | varchar(20) | No |  | FK a `fg_planta.key` |  |
| `anula_solicitud` | uuid | No |  | FK a `fg_almacen_central_movimiento.solicitud` |  |
| `documento` | varchar(100) | No |  |  |  |
| `observacion` | varchar(500) | No |  |  |  |
| `usuario` | varchar(80) | Sí |  |  |  |
| `registrado_en` | timestamptz | Sí | `clock_timestamp()` |  |  |
| `rectificacion_id` | bigint | No |  | FK a `fg_correlativo_rectificacion.id` |  |
| `ciclo` | integer | Sí | `1` |  |  |

Reglas:

- `chk_fg_central_destino`: `CHECK ((((tipo)::text = 'DISTRIBUCION'::text) = (planta_destino IS NOT NULL)))`
- `chk_fg_central_reversa`: `CHECK (((((tipo)::text = ANY ((ARRAY['ANULACION'::character varying, 'DEVOLUCION'::character varying])::text[])) = (anula_solicitud IS NOT NULL)) AND ((anula_solicitud IS NULL) OR ((observacion IS NOT NULL) AND (btrim((observacion)::text) <> ''::text)))))`
- `chk_fg_central_sentido`: `CHECK ( CASE WHEN ((tipo)::text = ANY ((ARRAY['RECEPCION'::character varying, 'DEVOLUCION'::character varying])::text[])) THEN ((entrada > 0) AND (salida = 0)) ELSE ((salida > 0) AND (entrada = 0)) END)`
- `chk_fg_central_tipo`: `CHECK (((tipo)::text = ANY ((ARRAY['RECEPCION'::character varying, 'DISTRIBUCION'::character varying, 'ANULACION'::character varying, 'DEVOLUCION'::character varying, 'RECTIFICACION'::character varying, 'REINICIO'::character varying])::text[])))`
- `chk_fg_rect_central`: `CHECK ((((tipo)::text <> 'RECTIFICACION'::text) OR ((rectificacion_id IS NOT NULL) AND ((recurso)::text = 'CORRELATIVO'::text) AND (observacion IS NOT NULL) AND (btrim((observacion)::text) <> ''::text))))`
- `fg_almacen_central_movimiento_check1`: `CHECK ((saldo_posterior = ((saldo_anterior + entrada) - salida)))`
- `fg_almacen_central_movimiento_check5`: `CHECK ( CASE WHEN ((recurso)::text = 'CORRELATIVO'::text) THEN ((numero_desde IS NOT NULL) AND (numero_hasta IS NOT NULL) AND (numero_desde >= 1) AND (((numero_hasta - numero_desde) + 1) = (entrada + salida))) ELSE ((numero_desde IS NULL) AND (numero_hasta IS NULL)) END)`
- `fg_almacen_central_movimiento_entrada_check`: `CHECK ((entrada >= 0))`
- `fg_almacen_central_movimiento_recurso_check`: `CHECK (((recurso)::text = ANY ((ARRAY['CORRELATIVO'::character varying, 'HOJA'::character varying, 'STICKER'::character varying])::text[])))`
- `fg_almacen_central_movimiento_saldo_posterior_check`: `CHECK ((saldo_posterior >= 0))`
- `fg_almacen_central_movimiento_salida_check`: `CHECK ((salida >= 0))`
- `fg_almacen_central_movimiento_anula_solicitud_recurso_key`: `UNIQUE (anula_solicitud, recurso)`
- `fg_almacen_central_movimiento_solicitud_recurso_key`: `UNIQUE (solicitud, recurso)`

Índices:

- `ix_fg_central_mov_rectificacion`: `btree (rectificacion_id) WHERE (rectificacion_id IS NOT NULL)`
- `ix_fg_central_mov_serie`: `btree (serie, recurso, id DESC)`

Triggers: `fg_central_aplicar` ejecuta `fg_central_aplicar`; `fg_central_contraparte` ejecuta `fg_central_contraparte`; `fg_central_guardia_rectificacion` ejecuta `fg_central_guardia_rectificacion`; `fg_central_inmutable` ejecuta `fg_corr_movimiento_inmutable`.

### fg_almacen_central_saldo

Saldos del almacén central.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `serie` | varchar(5) | Sí |  | PK |  |
| `recurso` | varchar(12) | Sí |  | PK |  |
| `saldo` | bigint | Sí | `0` |  |  |

Reglas:

- `fg_almacen_central_saldo_recurso_check`: `CHECK (((recurso)::text = ANY ((ARRAY['CORRELATIVO'::character varying, 'HOJA'::character varying, 'STICKER'::character varying])::text[])))`
- `fg_almacen_central_saldo_saldo_check`: `CHECK ((saldo >= 0))`

### fg_almacen_central_tramo

Rangos de números disponibles en el almacén central.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `serie` | varchar(5) | Sí |  |  |  |
| `numero_desde` | bigint | Sí |  |  |  |
| `numero_hasta` | bigint | Sí |  |  |  |

Reglas:

- `fg_almacen_central_tramo_check`: `CHECK (((numero_desde >= 1) AND (numero_hasta >= numero_desde)))`
- `excl_fg_central_tramo`: `EXCLUDE USING gist (serie WITH =, int8range(numero_desde, numero_hasta, '[]'::text) WITH &&)`

### fg_correlativo_rectificacion

Rectificaciones de rangos mal registrados: original, corregido, motivo y estado.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `idempotencia` | uuid | Sí |  |  |  |
| `serie` | varchar(5) | Sí |  |  |  |
| `tipo_certificado_clave` | varchar(30) | Sí |  | FK a `fg_tipo_certificado.clave` |  |
| `original_desde` | bigint | Sí |  |  |  |
| `original_hasta` | bigint | Sí |  |  |  |
| `nuevo_desde` | bigint | Sí |  |  |  |
| `nuevo_hasta` | bigint | Sí |  |  |  |
| `destino` | varchar(12) | Sí |  |  |  |
| `motivo` | varchar(500) | Sí |  |  |  |
| `estado` | varchar(12) | Sí | `'EN_PROCESO'::character varying` |  |  |
| `vista_previa` | jsonb | Sí |  |  |  |
| `error_codigo` | varchar(80) | No |  |  |  |
| `error_mensaje` | varchar(1000) | No |  |  |  |
| `proceso_token` | uuid | No |  |  |  |
| `proceso_hasta` | timestamptz | No |  |  |  |
| `usuario` | varchar(80) | Sí |  |  |  |
| `creada_en` | timestamptz | Sí | `clock_timestamp()` |  |  |
| `actualizada_en` | timestamptz | Sí | `clock_timestamp()` |  |  |
| `completada_por` | varchar(80) | No |  |  |  |
| `completada_en` | timestamptz | No |  |  |  |

Reglas:

- `chk_fg_corr_rect_cierre`: `CHECK ((((estado)::text = 'COMPLETADA'::text) = ((completada_en IS NOT NULL) AND (completada_por IS NOT NULL))))`
- `chk_fg_corr_rect_destino`: `CHECK ((((destino)::text = 'CENTRAL'::text) OR (((destino)::text = 'MISMAS_SEDES'::text) AND ((nuevo_hasta - nuevo_desde) = (original_hasta - original_desde)))))`
- `chk_fg_corr_rect_distinto`: `CHECK (((nuevo_desde <> original_desde) OR (nuevo_hasta <> original_hasta)))`
- `chk_fg_corr_rect_estado`: `CHECK (((estado)::text = ANY ((ARRAY['EN_PROCESO'::character varying, 'COMPLETADA'::character varying])::text[])))`
- `chk_fg_corr_rect_motivo`: `CHECK ((btrim((motivo)::text) <> ''::text))`
- `chk_fg_corr_rect_nuevo`: `CHECK (((nuevo_desde >= 1) AND (nuevo_hasta >= nuevo_desde)))`
- `chk_fg_corr_rect_original`: `CHECK (((original_desde >= 1) AND (original_hasta >= original_desde)))`
- `fg_correlativo_rectificacion_idempotencia_key`: `UNIQUE (idempotencia)`
- `excl_fg_corr_rect_nuevo`: `EXCLUDE USING gist (serie WITH =, int8range(nuevo_desde, nuevo_hasta, '[]'::text) WITH &&) WHERE (((estado)::text = 'EN_PROCESO'::text))`

Índices:

- `ix_fg_corr_rect_fecha`: `btree (id DESC, estado)`

Triggers: `fg_corr_rect_guardia` ejecuta `fg_corr_rect_guardia`.

La usan: `fg_almacen_central_movimiento`, `fg_correlativo_movimiento`, `fg_correlativo_rectificacion_documento`, `fg_correlativo_rectificacion_evento`, `fg_correlativo_rectificacion_tramo`.

### fg_correlativo_rectificacion_tramo

Parte de cada rango rectificado que estaba en el central o en una sede.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `rectificacion_id` | bigint | Sí |  | FK a `fg_correlativo_rectificacion.id` |  |
| `planta_key` | varchar(20) | No |  | FK a `fg_planta.key` |  |
| `rango_id` | bigint | No |  | FK a `fg_correlativo_certificado_sede.id` |  |
| `numero_desde` | bigint | Sí |  |  |  |
| `numero_hasta` | bigint | Sí |  |  |  |
| `consumidos` | bigint | Sí |  |  |  |
| `retirados` | bigint | Sí |  |  |  |
| `nuevo_rango_id` | bigint | No |  | FK a `fg_correlativo_certificado_sede.id` |  |

Reglas:

- `chk_fg_corr_rect_tramo_cantidades`: `CHECK (((consumidos >= 0) AND (retirados >= 0) AND ((consumidos + retirados) <= ((numero_hasta - numero_desde) + 1))))`
- `chk_fg_corr_rect_tramo_lugar`: `CHECK (((planta_key IS NULL) = (rango_id IS NULL)))`
- `chk_fg_corr_rect_tramo_numeros`: `CHECK (((numero_desde >= 1) AND (numero_hasta >= numero_desde)))`
- `uk_fg_corr_rect_tramo`: `UNIQUE (rectificacion_id, numero_desde)`

Índices:

- `ix_fg_corr_rect_tramo_rango`: `btree (rango_id)`

### fg_correlativo_rectificacion_documento

Certificados y comprobantes de cada rectificación y lo que falta resolver.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `rectificacion_id` | bigint | Sí |  | FK a `fg_correlativo_rectificacion.id` |  |
| `certificado_id` | bigint | Sí |  | FK a `fg_certificado.id` |  |
| `numero_certificado` | varchar(100) | Sí |  |  |  |
| `planta_key` | varchar(20) | Sí |  | FK a `fg_planta.key` |  |
| `facturacion_id` | bigint | No |  | FK a `fg_facturacion.id` |  |
| `nro_comprobante` | varchar(100) | No |  |  |  |
| `via` | varchar(15) | Sí |  |  |  |
| `estado` | varchar(22) | Sí | `'PENDIENTE'::character varying` |  |  |
| `solicitud_id` | bigint | No |  | FK a `fg_solicitud_operacion.id` |  |
| `ciclo` | integer | Sí | `1` |  |  |
| `intentos` | integer | Sí | `0` |  |  |
| `codigo` | varchar(80) | No |  |  |  |
| `mensaje` | varchar(1000) | No |  |  |  |
| `respuesta` | jsonb | No |  |  |  |
| `actualizado_en` | timestamptz | Sí | `clock_timestamp()` |  |  |
| `resuelto_en` | timestamptz | No |  |  |  |

Reglas:

- `chk_fg_corr_rect_doc_estado`: `CHECK (((estado)::text = ANY ((ARRAY['PENDIENTE'::character varying, 'EN_PROCESO'::character varying, 'RESUELTO'::character varying, 'ERROR'::character varying, 'REQUIERE_INTERVENCION'::character varying])::text[])))`
- `chk_fg_corr_rect_doc_resuelto`: `CHECK ((((estado)::text = 'RESUELTO'::text) = (resuelto_en IS NOT NULL)))`
- `chk_fg_corr_rect_doc_via`: `CHECK (((via)::text = ANY ((ARRAY['NINGUNA'::character varying, 'ANULACION'::character varying, 'NOTA_CREDITO'::character varying, 'MANUAL'::character varying])::text[])))`
- `uk_fg_corr_rect_doc`: `UNIQUE (rectificacion_id, numero_certificado)`

Índices:

- `ix_fg_corr_rect_doc_certificado`: `btree (certificado_id)`
- `ix_fg_corr_rect_doc_estado`: `btree (rectificacion_id, estado, id)`

Triggers: `fg_corr_rect_documento_guardia` ejecuta `fg_corr_rect_documento_guardia`.

La usan: `fg_correlativo_rectificacion_evento`.

### fg_correlativo_rectificacion_evento

Historial de cada rectificación. No se edita.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `rectificacion_id` | bigint | Sí |  | FK a `fg_correlativo_rectificacion.id` |  |
| `documento_id` | bigint | No |  | FK a `fg_correlativo_rectificacion_documento.id` |  |
| `evento` | varchar(40) | Sí |  |  |  |
| `detalle` | varchar(1000) | No |  |  |  |
| `datos` | jsonb | No |  |  |  |
| `usuario` | varchar(80) | Sí |  |  |  |
| `registrado_en` | timestamptz | Sí | `clock_timestamp()` |  |  |

Índices:

- `ix_fg_corr_rect_evento`: `btree (rectificacion_id, id)`

Triggers: `fg_corr_rect_evento_inmutable` ejecuta `fg_corr_movimiento_inmutable`.

### fg_correlativo_ciclo

Ciclos de numeración de cada código DG.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `serie` | varchar(5) | Sí |  | PK |  |
| `numero` | integer | Sí |  | PK |  |
| `estado` | varchar(8) | Sí | `'ACTIVO'::character varying` |  |  |
| `reinicio_id` | bigint | No |  | FK a `fg_correlativo_reinicio.id` |  |
| `abierto_por` | varchar(80) | Sí |  |  |  |
| `abierto_en` | timestamptz | Sí | `clock_timestamp()` |  |  |
| `cerrado_por` | varchar(80) | No |  |  |  |
| `cerrado_en` | timestamptz | No |  |  |  |

Reglas:

- `chk_fg_corr_ciclo_cierre`: `CHECK ((((estado)::text = 'CERRADO'::text) = ((cerrado_en IS NOT NULL) AND (cerrado_por IS NOT NULL))))`
- `chk_fg_corr_ciclo_estado`: `CHECK (((estado)::text = ANY ((ARRAY['ACTIVO'::character varying, 'CERRADO'::character varying])::text[])))`
- `chk_fg_corr_ciclo_numero`: `CHECK ((numero >= 1))`

Índices:

- `uk_fg_corr_ciclo_activo`: `UNIQUE btree (serie) WHERE ((estado)::text = 'ACTIVO'::text)`

Triggers: `fg_corr_ciclo_guardia` ejecuta `fg_corr_ciclo_guardia`.

### fg_correlativo_reinicio

Reinicios de numeración: quién, cuándo, motivo y resumen. Inmutable.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `idempotencia` | uuid | Sí |  |  |  |
| `series` | text[] | Sí |  |  |  |
| `motivo` | varchar(500) | Sí |  |  |  |
| `usuario` | varchar(80) | Sí |  |  |  |
| `perfil` | varchar(100) | No |  |  |  |
| `antes` | jsonb | Sí |  |  |  |
| `despues` | jsonb | Sí |  |  |  |
| `resultado` | varchar(20) | Sí | `'COMPLETADO'::character varying` |  |  |
| `registrado_en` | timestamptz | Sí | `clock_timestamp()` |  |  |

Reglas:

- `chk_fg_corr_reinicio`: `CHECK (((btrim((motivo)::text) <> ''::text) AND (cardinality(series) > 0)))`
- `fg_correlativo_reinicio_idempotencia_key`: `UNIQUE (idempotencia)`

Triggers: `fg_corr_reinicio_inmutable` ejecuta `fg_corr_movimiento_inmutable`.

La usan: `fg_correlativo_ciclo`.

## Auditoría y notificaciones

### fg_auditoria_acceso

Registro de accesos y acciones de los usuarios.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `username` | varchar(255) | No |  |  |  |
| `evento` | varchar(100) | Sí |  |  |  |
| `exitoso` | boolean | Sí |  |  |  |
| `mensaje` | text | No |  |  |  |
| `planta_key` | varchar(20) | No |  |  |  |
| `ip_direccion` | varchar(45) | No |  |  |  |
| `user_agent` | varchar(1000) | No |  |  |  |
| `fecha_evento` | timestamp | Sí | `CURRENT_TIMESTAMP` |  |  |
| `categoria` | varchar(50) | Sí | `'ACCESO'::character varying` |  |  |
| `entidad` | varchar(50) | No |  |  |  |
| `entidad_id` | bigint | No |  |  |  |
| `certificado_id` | bigint | No |  |  |  |
| `numero_certificado` | varchar(80) | No |  |  |  |
| `placa` | varchar(20) | No |  |  |  |
| `tipo_certificado` | varchar(50) | No |  |  |  |
| `paso` | varchar(50) | No |  |  |  |
| `datos` | jsonb | No |  |  | Resumen técnico no sensible del evento; no debe almacenar contraseñas, tokens ni datos completos de pago |
| `perfil` | varchar(50) | No |  |  | Perfil histórico que tenía el usuario al momento de la operación |
| `usuario_id` | bigint | No |  |  | ID del usuario en fg_usuario que ejecutó la acción |
| `modulo` | varchar(50) | No |  |  | Módulo funcional de FAREGAS (CERTIFICADOS, FACTURACION, PAGOS, etc.) |
| `resultado` | varchar(20) | Sí | `'EXITO'::character varying` |  | Resultado del evento: EXITO, ERROR, RECHAZADO, ADVERTENCIA |
| `motivo_error` | text | No |  |  | Descripción técnica o mensaje de error en caso de fallo |
| `documento_referencia` | varchar(100) | No |  |  | Identificador visible del documento: serie-correlativo, placa, o clave |
| `es_automatico` | boolean | Sí | `false` |  | Indica si la acción fue generada por worker/cron job o por usuario humano |
| `correlacion_id` | varchar(100) | No |  |  | Identificador de correlación o sesión para trazabilidad distribuida |
| `datos_previos` | jsonb | No |  |  | Snapshot de los valores auditables antes de la modificación |
| `datos_nuevos` | jsonb | No |  |  | Snapshot de los valores auditables después de la modificación |

Índices:

- `idx_fg_auditoria_acceso_evento`: `btree (evento)`
- `idx_fg_auditoria_acceso_fecha_evento`: `btree (fecha_evento)`
- `idx_fg_auditoria_acceso_username`: `btree (username)`
- `idx_fg_auditoria_doc_ref`: `btree (documento_referencia)`
- `idx_fg_auditoria_modulo_fecha`: `btree (modulo, fecha_evento DESC)`
- `idx_fg_auditoria_resultado`: `btree (resultado)`
- `ix_fg_auditoria_categoria_fecha`: `btree (categoria, fecha_evento DESC)`
- `ix_fg_auditoria_certificado`: `btree (certificado_id, fecha_evento DESC) WHERE (certificado_id IS NOT NULL)`
- `ix_fg_auditoria_placa`: `btree (placa, fecha_evento DESC) WHERE (placa IS NOT NULL)`

### fg_auditoria_config

Cambios de configuración.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `username` | varchar(255) | Sí |  |  |  |
| `entidad` | varchar(50) | Sí |  |  |  |
| `accion` | varchar(50) | Sí |  |  |  |
| `identificador` | varchar(100) | Sí |  |  |  |
| `detalles` | jsonb | No |  |  |  |
| `planta_key` | varchar(20) | No |  |  |  |
| `fecha` | timestamptz | Sí | `now()` |  |  |
| `ip_direccion` | varchar(50) | No |  |  |  |

### fg_notificacion

Avisos del sistema.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `evento_clave` | varchar(80) | Sí |  |  |  |
| `tipo` | varchar(40) | Sí |  |  |  |
| `titulo` | varchar(160) | Sí |  |  |  |
| `mensaje` | varchar(500) | Sí |  |  |  |
| `planta_key` | varchar(80) | No |  |  |  |
| `empresa_key` | varchar(80) | No |  |  |  |
| `entidad_tipo` | varchar(60) | No |  |  |  |
| `entidad_id` | bigint | No |  |  |  |
| `destino_navegacion` | varchar(200) | No |  |  |  |
| `fecha_creacion` | timestamptz | Sí | `CURRENT_TIMESTAMP` |  |  |
| `creado_por` | varchar(80) | No |  |  |  |

Reglas:

- `fg_notificacion_evento_clave_key`: `UNIQUE (evento_clave)`

Índices:

- `idx_fg_notificacion_evento_clave`: `btree (evento_clave)`
- `idx_fg_notificacion_fecha`: `btree (fecha_creacion DESC)`

La usan: `fg_correlativo_alerta`, `fg_notificacion_destinatario`.

### fg_notificacion_destinatario

Usuarios que reciben cada aviso y su lectura.

| Columna | Tipo | Obligatoria | Por defecto | Clave | Nota |
|---|---|---|---|---|---|
| `id` | bigint | Sí | automático | PK |  |
| `notificacion_id` | bigint | Sí |  | FK a `fg_notificacion.id` |  |
| `usuario_id` | varchar(80) | Sí |  |  |  |
| `leida` | boolean | Sí | `false` |  |  |
| `fecha_lectura` | timestamptz | No |  |  |  |

Reglas:

- `fg_notificacion_destinatario_notificacion_id_usuario_id_key`: `UNIQUE (notificacion_id, usuario_id)`

Índices:

- `idx_fg_notificacion_destinatario_leida`: `btree (leida)`
- `idx_fg_notificacion_destinatario_usuario`: `btree (usuario_id)`

## Vistas

### fg_certificado_numero

```sql
SELECT c.id AS certificado_id,
    c.planta_key,
    c.numero_certificado AS numero,
    true AS vigente,
    c.ciclo_correlativo AS ciclo
   FROM fg_certificado c
  WHERE (c.numero_certificado IS NOT NULL)
UNION ALL
 SELECT r.certificado_id,
    r.planta_key,
    r.numero_anterior AS numero,
    false AS vigente,
    r.ciclo_anterior AS ciclo
   FROM fg_certificado_reemplazo r;
```

### fg_pago_caja

```sql
SELECT p.id,
    p.baseimponible,
    p.digitotarjeta,
    p.estado,
    p.fechacreacion,
    p.fechdeposito,
    p.igv,
    p.importe,
    p.nrooperacionbanco,
    p.nrooperaciontarjeta,
    p.sendedtooffisis,
    p.orden_pago_id,
    p.cuentacorriente_key,
    p.entidadfinanciera_key,
    p.moneda_key,
    p.tarjeta_key,
    p.tipocontado_key,
    p.modalidad_tarjeta,
    p.cuenta_bancaria_key,
    p.entidad_bancaria_key_snapshot,
    p.entidad_bancaria_nombre_snapshot,
    c.fecha_efectiva,
    c.importe AS importe_confirmado,
    c.usuario AS confirmado_por,
    c.planta_key AS planta_caja_key
   FROM (fg_pago p
     JOIN fg_pago_confirmacion c ON ((c.pago_id = p.id)));
```

### fg_pago_historico_pendiente

```sql
SELECT p.id AS pago_id,
    o.id AS orden_pago_id,
    COALESCE(c.planta_key, oc.planta_key, v.planta_key) AS planta_key,
    (COALESCE(p.fechacreacion, o.fechacreacion) AT TIME ZONE 'America/Lima'::text) AS fecha_registro,
    p.importe,
    p.tipocontado_key AS medio_pago
   FROM (((((fg_pago p
     JOIN fg_orden_pago o ON ((o.id = p.orden_pago_id)))
     LEFT JOIN fg_certificado c ON ((c.id = o.certificado_id)))
     LEFT JOIN fg_operacion_comercial oc ON ((oc.id = o.operacion_id)))
     LEFT JOIN fg_venta v ON ((v.id = o.venta_id)))
     CROSS JOIN fg_pago_caja_corte corte)
  WHERE (((p.estado)::text = 'CAN'::text) AND ((COALESCE(p.fechacreacion, o.fechacreacion) AT TIME ZONE 'America/Lima'::text) < corte.instalado_en) AND (NOT (EXISTS ( SELECT 1
           FROM fg_pago_confirmacion evidencia
          WHERE (evidencia.pago_id = p.id)))));
```

## Funciones

| Función | Se ejecuta en | Con permisos del dueño |
|---|---|---|
| `fg_bloquear_mutacion_movimiento_inventario_cantidad()` | `fg_inventario_cantidad_movimiento` | No |
| `fg_bloquear_mutacion_solicitud_evento()` | `fg_solicitud_operacion_evento` | No |
| `fg_central_aplicar()` | `fg_almacen_central_movimiento` | Sí |
| `fg_central_contraparte()` | `fg_almacen_central_movimiento` | Sí |
| `fg_central_guardia_rectificacion()` | `fg_almacen_central_movimiento` | Sí |
| `fg_central_guardia_sede()` | `fg_correlativo_certificado_sede` | Sí |
| `fg_cert_numero_no_reutilizable()` | `fg_certificado` | Sí |
| `fg_cert_reemplazo_guardia()` | `fg_certificado_reemplazo` | Sí |
| `fg_chip_central_aplicar()` | `fg_chip_almacen_central` | Sí |
| `fg_chip_central_contraparte()` | `fg_chip_almacen_central` | Sí |
| `fg_chip_pendiente_guardia()` | `fg_chip_inventario_pendiente` | Sí |
| `fg_corr_aplicar_movimiento()` | `fg_correlativo_movimiento` | Sí |
| `fg_corr_ciclo_fijar()` | `fg_correlativo_certificado_sede`, `fg_correlativo_movimiento`, `fg_correlativo_numero_inutilizado` | Sí |
| `fg_corr_ciclo_guardia()` | `fg_correlativo_ciclo` | Sí |
| `fg_corr_ciclo_vigente(codigo text)` | Uso directo | Sí |
| `fg_corr_guardia()` | `fg_correlativo_certificado_sede` | No |
| `fg_corr_guardia_origen()` | `fg_correlativo_movimiento` | Sí |
| `fg_corr_material_guardia()` | `fg_correlativo_material_pendiente` | No |
| `fg_corr_mixtos_en_conflicto(codigo text, desde bigint, hasta bigint)` | Uso directo | Sí |
| `fg_corr_movimiento_inmutable()` | `fg_almacen_central_movimiento`, `fg_chip_almacen_central`, `fg_chip_inventario_pendiente`, `fg_correlativo_movimiento`, `fg_correlativo_rectificacion_evento`, `fg_correlativo_reinicio`, `fg_hoja_movimiento` | No |
| `fg_corr_rect_documento_guardia()` | `fg_correlativo_rectificacion_documento` | Sí |
| `fg_corr_rect_guardia()` | `fg_correlativo_rectificacion` | Sí |
| `fg_corr_serie(c text)` | Uso directo | No |
| `fg_gestionar_cuenta_bancaria(p_cuenta_esperada text, p_cuenta_nueva text, p_motivo text)` | Uso directo | No |
| `fg_hoja_cambiar_venta(operacion bigint, desde text[], hasta text, nombre_movimiento text, cuenta text, detalle text)` | Uso directo | Sí |
| `fg_hoja_movimiento_aplicar()` | `fg_hoja_movimiento` | Sí |
| `fg_hoja_sede_habilitada()` | `fg_hoja_ingreso`, `fg_hoja_venta` | Sí |
| `fg_hoja_seguir_comprobante()` | `fg_facturacion` | Sí |
| `fg_preservar_cuenta_bancaria()` | `fg_cuenta_bancaria` | No |
| `fg_preservar_rotacion_cuenta()` | `fg_cuenta_bancaria_rotacion` | No |
| `fg_validar_cuenta_pago()` | `fg_pago` | Sí |

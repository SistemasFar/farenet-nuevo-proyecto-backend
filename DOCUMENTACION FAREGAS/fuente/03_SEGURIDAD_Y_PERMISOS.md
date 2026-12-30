# Seguridad, usuarios y permisos

## Ingreso

1. `POST /api/faregas/auth/login` comprueba usuario y contraseña, y devuelve las sedes del usuario con un token provisional de 15 minutos.
2. `POST /api/faregas/auth/confirmar-planta` recibe la sede elegida, crea la sesión en `fg_usuario_sesion` y entrega el token definitivo.
3. Cada petición envía ese token. El backend comprueba la firma, y además **consulta la base**: usuario activo, sesión abierta, no revocada y con la misma sede.

La sesión dura 8 horas y se renueva con `/sesion/refrescar`. Cerrar sesión, cambiar la contraseña o desactivar al usuario la invalida de inmediato. Cada intento queda en `fg_auditoria_acceso`.

Las contraseñas se guardan con bcrypt. En producción deben tener al menos 12 caracteres con complejidad. Hay segundo factor opcional por aplicación (`fg_usuario_mfa`) y una custodia cifrada para credenciales entregadas a usuarios, con AES-256-GCM.

## Quién puede hacer qué

Para usar una función hacen falta tres cosas:

| | Se define en | Tabla |
|---|---|---|
| **Permiso** del perfil | Usuarios > Perfiles | `fg_perfil_permiso` |
| **Sede** asignada al usuario | Usuarios | `fg_usuario_planta` |
| **Sede** asignada al perfil | Usuarios > Perfiles | `fg_perfil_planta` |

El usuario entra a las sedes que están en **ambas** listas. `FAREGAS_ACCESO_GLOBAL_SEDES` reemplaza esa regla y abre todas las sedes activas.

Los permisos tienen dos niveles:

- `MENU_*` abre un módulo o submódulo, y ya incluye sus funciones habituales. Por ejemplo, `MENU_CHIPS_INVENTARIO` permite consultar, recibir del almacén central, transferir y dar de baja. Recibir en la propia sede no exige los permisos del almacén central, que abren su pantalla, sus saldos y la distribución a cualquier sede.
- Los demás habilitan acciones delicadas y se conceden uno por uno: anular, aprobar, devolver dinero, ajustar o rectificar correlativos, emitir por esquela o usar el almacén central.

La tabla completa, con los perfiles que recibe cada uno al instalar, está en [Permisos y perfiles](PERMISOS.md).

En el editor de perfiles, las casillas **azules** son módulos y submódulos, y las **doradas**, funcionalidades.

### Administración de usuarios

La columna de acciones tiene dos botones: editar y eliminar. El botón de llave se retiró. Quien está autorizado a consultar la credencial asignada la encuentra en **Editar > Seguridad**, con las mismas reglas y la misma auditoría.

### Jerarquía de SISTEMAS

- Solo quien tiene el perfil `SISTEMAS` puede asignarlo.
- Una cuenta con ese perfil solo la administra otra que también lo tenga: editar, activar, desactivar, eliminar, cambiar o consultar la contraseña y reiniciar el segundo factor.
- Nadie más cambia el perfil de su propia cuenta, ni directamente ni eliminando su perfil con reasignación.
- La regla está en el servidor (`faregas-jerarquia-perfiles.middleware.js`), que responde 403. La pantalla solo oculta lo que sería rechazado. Se decide por el perfil guardado en la base, nunca por el nombre de una persona.
- Los rechazos quedan en Auditoría como `CAMBIO_PERFIL_DENEGADO`. Los cambios autorizados, como `PERFIL_USUARIO_CAMBIADO`, con el perfil anterior y el nuevo.
- Al cambiar el perfil de una cuenta se cierran sus sesiones.

### Reglas al editar perfiles

- Hace falta `MENU_USUARIOS`.
- **Nadie puede dar un permiso que no tiene.** El backend responde `PERMISOS_PERFIL_FUERA_DE_ALCANCE`.
- Por eso, los permisos nuevos de una migración, que nacen sin asignar, los entrega el DBA la primera vez con el archivo `_primera_asignacion`. El de la 022 pide la clave del perfil que recibirá **Rectificar correlativos**, y el de la 023, la del que recibirá **Administrar hojas para venta** y **Reiniciar rangos de correlativos**.
- El cambio se aplica en la siguiente petición, pero el menú se actualiza al volver a entrar.

El sistema no decide por el nombre del perfil, sino por sus permisos. `AMINISTRADOR` es un perfil antiguo con el nombre mal escrito. Se conserva porque puede tener usuarios.

## Nombres de usuario

Las pantallas, notificaciones, historiales y reportes muestran el nombre completo, no el usuario de ingreso. El nombre sale de `fg_usuario_perfil` y, si falta, del registro de personas. Si una cuenta antigua no tiene nombre, aparece su usuario con el texto «(sin nombre registrado)». Se completa en **Usuarios > Editar**.

En la base se sigue guardando el usuario de ingreso. No se modificó ningún registro anterior.

`GET /api/faregas/usuarios/nombres` entrega solo usuario y nombre, y pide sesión. Está en `faregas-nombres-usuario.service.js`.

## Notificaciones e historial

Cada notificación dice qué pasó, en qué documento y sede, y quién lo hizo. Quién la recibe no cambió: depende del permiso y de la sede.

| Aviso | Cuándo |
|---|---|
| Cortesía emitida | Al emitir un certificado sin costo |
| Solicitud por autorizar, aprobada, rechazada o con error | Anulaciones, notas de crédito y rectificaciones |
| Stock bajo, stock crítico o sin existencias | Al cruzar cada nivel de hojas, stickers o correlativos |
| Recepción registrada | Cuando una sede recibe del almacén central |

**Ver historial**, en la campana, separa **Solicitado por**, **Autorizado por** y **Ejecutado por**, cada uno con su fecha, y muestra el estado de ejecución. Si la misma persona solicitó y autorizó, lo indica. Una nota de crédito aprobada aparece **por ejecutar** hasta que se emite: aprobarla no es emitirla.

**Auditoría** muestra el nombre y la sede. Se puede buscar por nombre o por usuario, y el archivo exportado lleva los mismos datos.

## Protección de datos

| Medida | Dónde |
|---|---|
| La cuenta de la aplicación solo escribe en tablas `fg_*` | Privilegios del SQL maestro |
| Movimientos de inventario y solicitudes que no se pueden editar ni borrar | Triggers `*_inmutable` |
| Ninguna sede suma stock que no salió del almacén central o de otra sede | Servicios y triggers de la migración 021 |
| Dos personas a la vez no gastan el mismo saldo | Bloqueo por sede, código DG y almacén central, dentro de la transacción |
| Un número de certificado no se usa dos veces | Trigger e índice en `fg_certificado` |
| Dos rangos de correlativos no se superponen | Restricciones de exclusión |
| Doble clic o reintento no duplica cobros, ventas ni movimientos | Clave de solicitud única |
| Credenciales fuera del código y de la base | `.env` y variables de cada empresa |
| Respuestas de la API sin caché y sin indexar | `app.js` |

## Puntos que conviene revisar

Se encontraron al documentar. No se modificó nada.

- **Las rutas de `/api/maestros` no piden sesión.** Son heredadas de FARENET. Entre ellas, `POST /api/maestros/agregar` intenta escribir en catálogos de FARENET. En una base con los privilegios del maestro esa escritura falla, porque la cuenta solo puede leerlos. Conviene exigir sesión.
- Los repositorios de GitHub son públicos. Los instaladores guardados contienen nombres internos del servidor y de la base, sin contraseñas.

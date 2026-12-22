# Base de datos de FAREGAS

Con estos archivos se crea la base completa en un PostgreSQL 17 vacío, se comprueba y se diagnostica.

| Archivo | Para qué sirve | Modifica la base |
|---|---|---|
| `FAREGAS_DATABASE_MASTER.sql` | Crea toda la estructura, los permisos y los catálogos indispensables | Solo si no hay ningún objeto `fg_*` |
| `FAREGAS_DATABASE_SEED.sql` | Completa los datos iniciales | Agrega lo que falta, no cambia lo existente |
| `FAREGAS_DATABASE_VERIFY.sql` | Compara cada objeto con la versión definitiva | No |
| `FAREGAS_DATABASE_DIAGNOSTIC.sql` | Revisa salud, bloqueos, tamaños y saldos | No |
| [`DICCIONARIO_DATOS.md`](DICCIONARIO_DATOS.md) | Describe tablas, columnas, relaciones e índices | |
| [`HISTORIAL_MIGRACIONES.md`](HISTORIAL_MIGRACIONES.md) | Explica cada migración y cómo se actualiza una base existente | |

`fuentes/` guarda las definiciones de las que parte el maestro y `herramientas/` el programa que lo genera.

## Producción

**El maestro no es para actualizar AWS.** Sirve para reconstruir en un servidor vacío. En una base que ya tiene FAREGAS no aplica cambios: informa que está completa o se detiene con la lista de diferencias. Para actualizarla se usa la migración que corresponda.

`VERIFY` y `DIAGNOSTIC` abren una transacción de solo lectura, así que se pueden ejecutar en AWS.

## Instalar desde cero

Requisitos: PostgreSQL 17, codificación UTF8, la extensión `btree_gist` disponible (viene con PostgreSQL y con RDS) y un usuario que pueda crear roles, como `postgres` o el usuario maestro de RDS.

### 1. Crear la base

```sql
CREATE DATABASE faregas_local ENCODING 'UTF8' TEMPLATE template0;
```

El backend protege el nombre `inspeccion`, que es el de producción. Use otro en pruebas.

### 2. Ejecutar los archivos, en este orden

Con psql, desde esta carpeta:

```
psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -U postgres -d faregas_local -f FAREGAS_DATABASE_MASTER.sql
psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -U postgres -d faregas_local -f FAREGAS_DATABASE_SEED.sql
psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -U postgres -d faregas_local -f FAREGAS_DATABASE_VERIFY.sql
```

Con pgAdmin: conéctese a la base nueva, abra **Query Tool**, cargue cada archivo y pulse **Execute script** (F5) sin seleccionar texto. La primera fila de `VERIFY` debe decir **OK**.

### 3. Dar contraseña a la cuenta de la aplicación

El maestro crea `faregas_app_user` sin contraseña. Asígnela con `\password faregas_app_user` en psql, o en pgAdmin desde las propiedades del rol. Es la que va en `DB_USER` y `DB_PASSWORD` del `.env`.

### 4. Crear la empresa, una sede y el primer administrador

Genere el hash de la contraseña en la carpeta del backend. La contraseña debe tener al menos 12 caracteres, con mayúsculas, minúsculas, números y símbolos:

```
node -e "console.log(require('bcryptjs').hashSync(process.argv[1], 12))" "ESCRIBA_AQUI_LA_CONTRASENA"
```

Reemplace los valores entre `<` y `>` y ejecute:

```sql
-- primer-administrador
BEGIN;
INSERT INTO fg_empresa (key, nombre, ruc, direccion) VALUES ('FAREGAS', 'FAREGAS S.A.C.', '<RUC>', '<DIRECCION FISCAL>');
INSERT INTO fg_planta (key, nombre, direccion, empresa_key) VALUES ('<CLAVE SEDE>', '<NOMBRE SEDE>', '<DIRECCION SEDE>', 'FAREGAS');
INSERT INTO fg_usuario (username, user_type, contrasenha, perfil_id, estado) VALUES ('<USUARIO>', 'USER', '<HASH>', 'SISTEMAS', TRUE);
INSERT INTO fg_usuario_planta (usuario_username, plantas_key) VALUES ('<USUARIO>', '<CLAVE SEDE>');
INSERT INTO fg_perfil_planta (perfil_clave, planta_key) VALUES ('SISTEMAS', '<CLAVE SEDE>');
COMMIT;
```

Un usuario entra a una sede cuando la tienen asignada tanto él como su perfil. El permiso `FAREGAS_ACCESO_GLOBAL_SEDES` evita esa asignación y abre todas las sedes activas: la semilla lo registra, pero no se lo da a ningún perfil.

Las demás sedes, usuarios, tarifas, series, correlativos y la cuenta bancaria se registran desde el sistema. Mientras no haya cuenta bancaria, la pantalla de pagos responde `CUENTA_FAREGAS_NO_CONFIGURADA`.

## Dependencias de FARENET

FAREGAS lee tablas que pertenecen a FARENET. En la base compartida ya existen y el maestro no las toca.

| Grupo | Tablas | Para qué |
|---|---|---|
| Obligatorias (13) | `moneda`, `formapago`, `entidadfinanciera`, `cuentacorriente`, `tarjeta`, `tipocontado`, `tipodocumentoidentidad`, `pais`, `departamento`, `provincia`, `distrito`, `persona`, `seriedocumentobase` | Hay relaciones o funciones de FAREGAS que las usan |
| Consulta de vehículos (11) | `vehiculo`, `tarjetapropiedad`, `categoria`, `vehiculoclase`, `marca`, `modelo`, `combustible`, `color`, `carroceria`, `tipopoliza`, `aseguradora` | El asistente de emisión busca la placa y llena sus listas |

- **Si no existe ninguna**, el maestro crea las 24 con su definición real, tomada de la base de desarrollo del 16/11/2026.
- **Si existen las 13 obligatorias**, se usan como están. Si falta alguna de consulta, solo avisa.
- **Si faltan algunas obligatorias**, se detiene. Una base FARENET incompleta debe resolverla su responsable.

La semilla carga los catálogos generales. `persona`, `cuentacorriente`, `seriedocumentobase`, `vehiculo` y `tarjetapropiedad` quedan vacías porque sus datos son privados. `modelo` y `color` también, porque son textos libres que escribieron los usuarios.

Quedan fuera las tablas que solo usan pantallas propias de FARENET: `linea`, `usuario`, `perfil`, `usuario_planta`, `tipoinspeccion`, `tipocertificado`, `tipoautorizacion`, `tipoplaca`, `tipodocumento`, `conceptoinspeccion` y `conceptoinspecciondetalle`. En una instalación independiente fallan tres rutas heredadas que ninguna pantalla de FAREGAS llama: `/api/maestros/verificacion`, `/api/maestros/lineas/:planta_key` y `/api/maestros/ingenieros/:planta_key`.

## Volver a generar los archivos

Después de agregar una migración, súmela a la lista de `modules/faregas/tests/laboratorio/servidor-pg17.cjs`, describa las tablas nuevas en `fuentes/tablas.json` y ejecute desde la carpeta del backend:

```
node "DOCUMENTACION FAREGAS/SQL/herramientas/generar-sql.cjs" "C:\Program Files\PostgreSQL\17\bin"
node "DOCUMENTACION FAREGAS/SQL/herramientas/probar-arranque.cjs" "C:\Program Files\PostgreSQL\17\bin"
```

El primero crea un PostgreSQL temporal, aplica las migraciones, escribe el maestro, la semilla, la verificación y el diccionario, y los prueba en bases vacías, repetidas, compartidas e incompletas. El segundo sigue esta guía paso a paso y arranca el backend sobre el resultado. Ninguno lee el `.env` ni toca otra base.

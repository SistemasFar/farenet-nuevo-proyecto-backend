# FAREGAS · Unificación visual: riesgos y pendientes

## Antes de instalar

- **El cambio se ve en todas las pantallas.** Las funciones no cambian, pero los equipos notarán otra apariencia: ventanas con encabezado claro, pestañas iguales en todos los módulos, textos en minúscula y filtros apilados en el celular. Conviene avisar.
- **Incluye la capa "diseño unificado"** que se preparó antes (`EXCEL_RESPONSIVE_DISENO_UNIFICADO`) y que nunca se instaló. El código local ya la contenía. Este parche la reemplaza: ese ZIP anterior no debe instalarse.
- **Solo se instala sobre Excel Responsive.** Si antes se publica otro parche de frontend, el instalador se detiene y habrá que volver a generar este paquete sobre la nueva base.
- **Deja sin base a otros paquetes pendientes** que esperen Excel Responsive: tendrán que generarse de nuevo.

## Lo que no se pudo comprobar aquí

- **No se probó en un iPhone ni en un Android físicos.** Se usaron los motores Chromium (Chrome de Android) y WebKit (Safari) con pantalla táctil emulada. Los gestos táctiles reales solo se pueden simular en Chromium.
- **El teclado del celular se simuló** reduciendo el alto visible. En cada teléfono puede comportarse con pequeñas diferencias. Las zonas seguras (muesca y barra inferior) están contempladas, pero solo se confirman en un equipo real.
- **Los datos son simulados.** No se usaron datos, usuarios ni servicios de producción, así que textos reales muy largos podrían acomodarse distinto.
- **El instalador se ensayó en una copia simulada** de las carpetas del servidor, con Windows PowerShell 5.1. No se ejecutó nada en AWS.

Por eso `INSTALACION.md` incluye una revisión de 5 minutos en un celular real después de instalar.

## Decisiones que conviene conocer

- En el celular, las ventanas ocupan toda la pantalla y los botones principales quedan fijos abajo.
- Las tablas con muchas columnas conservan su desplazamiento horizontal propio. Se desplaza la tabla, no la página.
- En laptop y tableta las tablas usan letra de 13 px y márgenes algo menores, para que entren más columnas.
- La campanita muestra el número de avisos también cuando hay más de 9. La versión instalada mostraba solo un punto rojo.
- El Login quedó igual. En el Dashboard solo se ajustó el acomodo en pantallas pequeñas.

## Fallos que ya existían (no se tocaron)

Cinco pruebas automáticas ya fallaban antes de este cambio y siguen igual. No son visuales y corregirlas implicaría tocar lógica o expectativas de negocio:

1. Sesión: el rechazo de sesión al refrescar el acceso.
2. Reporte financiero: "Líneas de productos" tiene 15 columnas y la prueba espera 13.
3. Cortesía: hoja Datos del reporte extendido.
4. Cortesía: hoja Consolidado_Datos.
5. SPOT: caso de factura de S/ 1,260.00.

Además, el archivo de pruebas `scripts/publicar-contrasenas-faregas.test.cjs` no carga, igual que antes.

## Estado del código

Los cambios están en la copia local de `farenetFrontend`, sin commit ni push. `farenetBackend` no se modificó.

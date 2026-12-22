# FAREGAS · Unificación visual: informe de pruebas

Fecha: 17 de diciembre de 2026. Todo se hizo en un equipo local, con datos simulados y un servidor de prueba que rechaza y registra cualquier intento de guardar, emitir o pagar. No se usó producción, PostgreSQL ni NubeFact. En la repetición final no se registró ningún intento.

Los resultados corresponden a la compilación incluida en este ZIP (índice `1880F6F7E28A9537…`).

## Resumen

| Prueba | Alcance | Resultado |
|---|---|---|
| Pantallas | 594 combinaciones: 27 rutas × 11 tamaños × Chromium y WebKit | Sin observaciones |
| Ventanas emergentes | 1110 combinaciones: 56 ventanas × 10 tamaños × Chromium y WebKit | Sin observaciones |
| Campanita, menú, teclado y giro | 894 comprobaciones en Chromium y WebKit | 894 pasan |
| Login | 5 tamaños × 2 navegadores, comparado punto por punto | Idéntico al instalado |
| Dashboard | Colores y gráficos, 5 tamaños × 2 navegadores | Mismos colores |
| Tablas en laptop | 22 vistas a 1366 px, comparadas con lo instalado | Ninguna muestra menos que antes |
| Pruebas automáticas (Vitest) | 840 pruebas, comparadas con la línea base | 835 pasan y 5 fallan, las mismas 5 de antes |
| Compilación | TypeScript y Vite | Correcta |
| Instalador | 28 ensayos en Windows PowerShell 5.1 | 28 pasan |

Tamaños: 320×568, 360×640, 375×667, 390×844, 414×896, 768×1024, 1024×768, 1366×768, 1920×1080 y celular horizontal 844×390. Las pantallas y la campanita usaron además un tamaño extra de celular horizontal.

"Nueva nota de crédito por solicitud" solo tiene botón en la vista de celular, igual que antes. Por eso esa ventana se probó únicamente en los tamaños menores de 768 px.

## Qué se comprobó

**Pantallas.** La página no se desplaza a los lados, se llega al último elemento, hay una sola familia tipográfica, los botones táctiles miden 44 px o más y no aparecen errores.

**Ventanas.** Se abre cada una, se llega al final, se comprueba que los botones de guardar, cancelar y cerrar se puedan tocar al inicio y al final, se cierra y se vuelve a abrir. También que el fondo no se mueva y que la página vuelva al lugar donde estaba.

**Campanita.** Con 45 avisos: contador visible, panel dentro de la pantalla, deslizamiento del primero al último, acciones accesibles y la página de fondo quieta. Los gestos táctiles reales se ejecutaron en Chromium; en WebKit se comprobó el mismo recorrido con desplazamiento directo.

**Menú.** Abrir, cerrar y entrar a los módulos desde el celular.

**Teclado.** Simulado reduciendo el alto visible: el campo activo y los botones siguen a la vista.

**Instalador.** Sobre una copia simulada de las carpetas del servidor: instalar, verificar, revertir y reinstalar; y los casos en que debe negarse (base distinta, paquete alterado, falta de autorización, FAREGAS sin responder, identificador repetido). Cuando algo falla después del cambio, repone solo la versión anterior. Al revertir, los archivos quedan byte por byte como antes.

## Correcciones que salieron de las pruebas

- La campanita se abría sola después del aviso "Faltan datos" en la emisión. Ya ocurría en la versión instalada.
- La página perdía su lugar al cerrar "Duplicado" y "Detalle de formato".
- Inicio, Reportes, Usuarios y Dashboard se desbordaban a los lados en WebKit en algunos tamaños.
- Cuatro tablas habían quedado más anchas que las instaladas a 1366 px. Se compactaron.

## Evidencia

`EVIDENCIA/` contiene siete láminas antes / después (36 vistas de celular y 32 de escritorio). Las 136 capturas en tamaño completo están en la carpeta de entrega, fuera del ZIP.

## Límites

No se probó en teléfonos físicos. Vea `RIESGOS_Y_PENDIENTES.md`, que también detalla las cinco pruebas que ya fallaban.

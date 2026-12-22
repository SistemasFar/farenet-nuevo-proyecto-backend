# Bloqueantes reales

## Para instalar

Ninguno técnico. Falta únicamente la **autorización de Kelly** para ejecutar el SQL y los dos instaladores.

## Qué confirmó el diagnóstico de AWS

| Punto | Resultado |
|---|---|
| Huellas publicadas | Las 10 que el paquete reemplaza y el diagnóstico incluye coinciden. Las otras 4 las compara el instalador antes de tocar nada |
| Esquema | Las 18 tablas revisadas, las 11 restricciones y los 6 índices son iguales a los del laboratorio |
| Base | PostgreSQL 17.9, base `inspeccion`, TLS verificado, `btree_gist` instalado y ningún nombre ocupado |
| Cuenta de la aplicación | Escribe las tablas necesarias, pero **no es dueña**: la migración se ejecuta con la cuenta administradora |
| Rangos | 74: 10 activos, 64 agotados y 442 números disponibles. No se modifican |
| Certificados | Ninguno fuera de rango ni con código distinto al catálogo |
| DG-38 | No existe en el catálogo ni en certificados. No se creó |
| Acceso | Ningún perfil pierde Correlativos: ya lo tienen Operador, Supervisor y Sistemas |
| `INCREMENTAL_ANULACION_VENTAS` | Ya está instalado |

## NubeFact DEMO

La política no se modificó y no hace falta modificarla. AWS no tiene `FAREGAS_DEMO_SEDES_JSON`, así que no hay rangos fijados que choquen con los nuevos: en una sede activada manda el kardex. **No agregar esa variable con rangos antiguos**, porque la emisión se rechazaría con `RANGO_DEMO_NO_DISPONIBLE`. Las protecciones que exigen DEMO, sin envío a SUNAT ni al cliente y sin producción confirmada siguen intactas.

## Rangos ambiguos

- **Rango 149 de SURCO (501-550):** de 19 números entregados hay 16 certificados: 11 DG-41, 3 DG-22 y 2 DG-39. Es mixto comprobado. Los otros 3 números no tienen certificado en el sistema.
- **Los otros 73 rangos:** ningún certificado digital indica su tipo. 64 están agotados y 9 activos.

Todos quedan como "Mixto histórico". Una recepción nueva no puede repetir los números ya entregados en los agotados. Si aparece `RANGO_CRUZA_HISTORICO`, revisar la guía física.

## Antes de activar sedes por tipo DG (no impide instalar)

1. Decidir hojas y stickers por certificado de cada tipo. Sin configurarlos no se controlan ni se descuentan.
2. Decidir qué perfil recibe los permisos de activar, ajustar, compensar, cerrar y configurar. El SQL los crea y no los asigna a nadie.
3. FAUCETT, PIURA, SAN BORJA, SAN JUAN DE LURIGANCHO, TRENEMAN y VICTORIA emiten certificados y no tienen rango por sede. Siguen como hoy; para activarlas necesitan primero una recepción.
4. AREQUIPA y JESÚS MARÍA tienen rango activo, pero ningún usuario de Supervisor o Sistemas asignado. Sus avisos quedarían pendientes hasta que se asigne uno.

Con la instalación, los 19 usuarios del perfil Operador podrán ver el kardex y registrar recepciones, porque ya tienen la casilla Correlativos. Si no corresponde, quitarla en Usuarios > Perfiles.

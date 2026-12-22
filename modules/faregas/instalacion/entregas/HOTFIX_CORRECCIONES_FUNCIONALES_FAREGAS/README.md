# FAREGAS: anulación de ventas de inventario (parche incremental)

Se instala encima de CORRECCIONES-20261215-211452. Cinco archivos backend. Sin SQL y sin frontend.

- Middleware del DEMO compartido: autoriza las dos rutas de solicitud y ejecución de la anulación de ventas.
- Cuando la baja queda ACEPTADA, el chip vuelve a DISPONIBLE (o la cantidad vuelve al stock) una sola vez, con su movimiento.
- Un chip devuelto puede venderse otra vez; la venta anulada conserva su serial en el historial.

`Diagnosticar-Incidencias.ps1` solo lee.

Para revertir todo: primero este parche y después el anterior.

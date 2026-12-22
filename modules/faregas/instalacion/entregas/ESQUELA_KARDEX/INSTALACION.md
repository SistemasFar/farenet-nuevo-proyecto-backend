# FAREGAS: Kardex de chips y esquela visible

Se instala encima del ZIP DEFINITIVO de esquela e inventario, que ya está en el servidor. No trae SQL nuevo
(la 019 ya está aplicada). Solo detiene y arranca el Node de FAREGAS. No toca IIS, FARENET, FARECOM ni la instancia.

Qué cambia:
- Inventario tiene una tercera pestaña, **Kardex**, con entradas, salidas y saldo por sede (SURCO, SURQUILLO, COLINA).
- Nuevo Certificado muestra siempre el selector **Tipo de operación**. Sin permiso, la esquela aparece deshabilitada
  y explica qué permiso falta.
- En Usuarios > Perfiles, los 4 permisos de esquela salen juntos en el bloque **Certificación por esquela**.

## Instalar

En `C:\FAREGAS\INSTALL`:

```powershell
(Get-FileHash .\FAREGAS_ESQUELA_KARDEX.zip -Algorithm SHA256).Hash
Expand-Archive .\FAREGAS_ESQUELA_KARDEX.zip .\ESQUELA_KARDEX; cd .\ESQUELA_KARDEX
.\Administrar-EsquelaKardex.ps1 -Accion Instalar -Autorizacion AUTORIZO_FAREGAS_ESQUELA_KARDEX
```

Debe terminar en `FAREGAS_ESQUELA_KARDEX_VERIFICADO`. Si algo falla, vuelve solo a la versión anterior.

Después, en **Usuarios > Perfiles**, marcar en el bloque **Certificación por esquela** las casillas para los
perfiles que la usarán (como mínimo «Registrar esquela» y «Emitir certificado por esquela»). Cada usuario ve el
cambio al volver a entrar.

## Revertir

```powershell
.\Administrar-EsquelaKardex.ps1 -Accion Revertir -Autorizacion AUTORIZO_FAREGAS_ESQUELA_KARDEX
```

Vuelve al ZIP DEFINITIVO anterior. La 019, las esquelas y los permisos asignados se conservan.

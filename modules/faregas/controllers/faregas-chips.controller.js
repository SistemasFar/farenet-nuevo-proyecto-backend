const service = require('../services/faregas-chips.service');
const auditoriaService = require('../services/faregas-auditoria.service');
const ventaDirectaValidacionService = require('../services/faregas-venta-directa-validacion.service');
const ventaDirectaFase2Service = require('../services/faregas-venta-directa-fase2.service');
const inventarioCantidadService = require('../services/faregas-inventario-cantidad.service');

const respond = (res, error) => {
    const mensajes = {
        PRODUCTO_FISCAL_INVALIDO: 'El producto fiscal seleccionado está incompleto. Debe estar activo, habilitado para venta, usar unidad NIU o ZZ y afectación IGV 10.',
        VENTA_REQUIERE_PRODUCTO_FISCAL: 'Para habilitar la venta debe seleccionar un producto fiscal válido para el chip.',
        CHIPS_REQUERIDOS: 'Debe enviar al menos un chip.',
        CHIP_NUMERO_INVALIDO: 'Uno o más códigos de chip no son válidos.',
        CHIP_DUPLICADO: 'El request contiene códigos de chip duplicados.',
        CHIP_CODIGO_RESERVADO: 'Uno o más códigos están apartados temporalmente por otra propuesta. Revise los códigos indicados o vuelva a proponerlos.',
        CODIGOS_DISPONIBLES_SOLICITUD_INVALIDA: 'Revise el prefijo, la cantidad, los dígitos y el número mínimo solicitado.',
        CODIGOS_DISPONIBLES_NO_ENCONTRADOS: 'No se pudo completar la cantidad dentro del límite de búsqueda. No se registró ningún chip; aumente el número mínimo o intente luego.',
        CODIGOS_DISPONIBLES_CONFIGURACION_REQUERIDA: 'La generación automática está deshabilitada para este producto. Solo habilítela si el proveedor permite asignar códigos internos.',
        CODIGOS_DISPONIBLES_SOLO_CHIP_SERIALIZADO: 'La generación automática solo está disponible para productos clasificados como Chip serializado.',
        CODIGOS_PROPUESTA_INVALIDA: 'La lista no coincide con la propuesta reservada. Vuelva a generar una propuesta antes de confirmar.',
        CODIGOS_PROPUESTA_EXPIRADA: 'La propuesta venció o ya no está disponible. Genere una nueva lista antes de confirmar.',
        PRODUCTO_NO_HABILITADO_SEDE_INGRESO: 'Este producto no está habilitado para ingresar inventario en la sede activa.',
        CONFIGURACION_CODIGO_AUTOGENERABLE_INVALIDA: 'La opción de códigos autogenerables debe ser verdadera o falsa.',
        MIGRACION_006_REQUERIDA: 'La generación de códigos disponibles requiere aplicar la migración FAREGAS 006. El ingreso exacto de códigos continúa disponible.',
        CHIP_NO_ENCONTRADO: 'Uno o más chips no existen.',
        CHIP_OTRA_SEDE: 'Uno o más chips pertenecen a otra sede.',
        CHIP_NO_DISPONIBLE: 'Uno o más chips ya no están disponibles.',
        STOCK_CHIP_NO_PERMITIDO: 'El producto de chip no tiene stock permitido en esta sede.',
        VENTA_CHIP_NO_HABILITADA: 'El producto de chip no está habilitado para venta en esta sede.',
        CHIP_PRODUCTO_FISCAL_NO_CONFIGURADO: 'Falta vincular un producto fiscal al tipo de chip en esta sede.',
        PRODUCTO_FISCAL_CHIP_INVALIDO: 'El producto fiscal configurado para el chip no es válido.',
        PRECIO_PRODUCTO_INVALIDO: 'El precio configurado del chip no es válido.',
        PRECIO_VENTA_FISCAL_CHIP_INVALIDO: 'El producto fiscal vinculado no tiene un P. venta válido.',
        DATOS_FACTURACION_INVALIDOS: 'Los datos fiscales no permiten emitir el comprobante.',
        DATOS_CLIENTE_REQUERIDOS: 'Complete los datos del cliente.',
        DATOS_CLIENTE_INVALIDOS: 'Los datos del cliente no son válidos.',
        CONDICION_PAGO_INVALIDA: 'La condición de pago no es válida.',
        PRODUCTO_INVENTARIO_RETIRADO: 'Este producto está retirado del inventario operativo.',
        MEDIO_PAGO_RETIRADO: 'Este medio de pago ya no está disponible para nuevas operaciones.',
        CONDICION_PAGO_NO_DISPONIBLE: 'Selecciona Factura para usar crédito. La boleta requiere pago al contado.',
        CREDITO_NO_ADMITE_PAGOS: 'El crédito de inventario financia el saldo sin cobros de caja. Retira los medios de pago antes de confirmar.',
        VENTA_CREDITO_SIN_SALDO: 'La factura a crédito requiere un saldo pendiente para financiar.',
        CUOTAS_NO_COINCIDEN_CON_SALDO: 'La suma de las cuotas no cubre el saldo a financiar. Revisa sus importes antes de confirmar.',
        PAGO_INCOMPLETO: 'El pago no cubre el total de la venta.',
        PAGO_EXCEDE_TOTAL: 'El pago no puede superar el total de la venta.',
        TIPO_COMPROBANTE_INVALIDO: 'El tipo de comprobante no es válido.',
        TIPO_PAGO_INVALIDO: 'El medio de pago no es válido.',
        IMPORTE_PAGO_INVALIDO: 'Todos los pagos deben tener un importe mayor a cero.',
        DATOS_TARJETA_INCOMPLETOS: 'Complete la tarjeta y el número de operación.',
        TARJETA_NOT_FOUND: 'La tarjeta seleccionada no existe.',
        DATOS_BANCO_INCOMPLETOS: 'Complete los datos bancarios del pago.',
        CUENTA_BANCARIA_INVALIDA: 'Use únicamente la cuenta bancaria autorizada de FAREGAS.',
        CUENTA_FAREGAS_NO_CONFIGURADA: 'Solicite a Sistemas configurar la cuenta bancaria autorizada de FAREGAS.',
        PLANTA_REQUERIDA: 'No tiene una sede seleccionada.',
        OPERACION_NOT_FOUND: 'La operación de venta no existe.',
        OPERACION_ID_INVALIDO: 'El identificador de la operación no es válido.',
        FECHA_INVALIDA: 'Las fechas deben tener formato AAAA-MM-DD.',
        RANGO_FECHAS_INVALIDO: 'La fecha Desde no puede ser posterior a la fecha Hasta.',
        PLANTA_NO_AUTORIZADA: 'No tiene acceso a la sede de la operación.',
        TIPO_CHIP_NO_ENCONTRADA: 'El tipo de chip no existe.',
        TIPO_CHIP_BLOQUEADO: 'El tipo de chip tiene dependencias que no se pueden eliminar.',
        SEDE_ALMACEN_CHIP_NO_HABILITADA: 'El ingreso de chips sólo está habilitado en los almacenes de COLINA, SURCO y SURQUILLO.',
        SEDE_TRANSFERENCIA_CHIP_NO_PERMITIDA: 'Los chips sólo pueden transferirse entre COLINA, SURCO y SURQUILLO.',
        SEDE_CHIP_NO_HABILITADA: 'La venta de chips sólo está habilitada en COLINA, SURCO y SURQUILLO.',
        PRODUCTO_CHIP_NO_SERIALIZADO: 'El producto CHIP debe estar configurado como serializado.',
        PRODUCTO_INVENTARIABLE_NO_CONFIGURADO_SEDE: 'El producto CHIP no está habilitado en la sede activa.',
        ALMACEN_CENTRAL_NO_INSTALADO: 'Falta instalar la actualización de base de datos del Almacén central.',
        CENTRAL_SALDO_INSUFICIENTE: 'La cantidad supera el saldo del Almacén central.',
        CENTRAL_RECEPCION_NO_ENCONTRADA: 'La recepción del Almacén central no existe.',
        MOTIVO_REQUERIDO: 'Indique el motivo.',
        SOLICITUD_CHIP_INVALIDA: 'Recargue el formulario y vuelva a intentarlo.',
        SOLICITUD_CHIP_CONFLICTIVA: 'La solicitud ya fue utilizada con datos distintos. Actualice el inventario antes de reintentar.',
        LOTE_CONSOLIDACION_INVALIDO: 'Ingrese de 1 a 1000 códigos únicos. Cada código admite hasta 40 caracteres.',
        CHIP_PENDIENTE_INSUFICIENTE: 'La cantidad supera el saldo pendiente de consolidar de la sede.',
        CANTIDAD_INVALIDA: 'Ingrese una cantidad entera mayor a cero.',
        REFERENCIA_INVALIDA: 'La referencia admite como máximo 250 caracteres.',
        PRODUCTO_CANTIDAD_NO_CONFIGURADO_SEDE: 'El producto por cantidad no está configurado para esta sede.',
        STOCK_PRODUCTO_NO_PERMITIDO: 'El producto no tiene control de stock habilitado en esta sede.',
        VENTA_PRODUCTO_NO_HABILITADA: 'El producto no está habilitado para venta en esta sede.',
        STOCK_INSUFICIENTE: 'Stock insuficiente.',
        MODO_VENTA_INVALIDO: 'Seleccione chips serializados o un producto por cantidad.',
        SEDES_IGUALES: 'Seleccione una sede destino diferente a la sede de origen.',
        AMBIENTE_PRODUCCION: 'La limpieza de tipos de chip sólo está disponible en ambiente DEMO o desarrollo.'
    };
    const status = error.statusCode || error.status
        || ['CHIP_DUPLICADO','CHIP_CODIGO_RESERVADO','CHIP_NO_DISPONIBLE','CHIP_OTRA_SEDE','CHIP_ASIGNADO_CERTIFICADO','RESERVA_NO_COINCIDE','PRODUCTO_INVENTARIABLE_DUPLICADO','PAGO_INCOMPLETO','PAGO_EXCEDE_TOTAL','VENTA_CHIP_NO_HABILITADA','STOCK_CHIP_NO_PERMITIDO','CHIP_PRODUCTO_FISCAL_NO_CONFIGURADO','PRODUCTO_FISCAL_CHIP_INVALIDO','PRECIO_VENTA_FISCAL_CHIP_INVALIDO','CONDICION_PAGO_NO_DISPONIBLE','TIPO_CHIP_BLOQUEADO','AMBIENTE_PRODUCCION','SEDE_ALMACEN_CHIP_NO_HABILITADA','SEDE_TRANSFERENCIA_CHIP_NO_PERMITIDA','SEDE_CHIP_NO_HABILITADA','SEDES_IGUALES','STOCK_INSUFICIENTE','VENTA_PRODUCTO_NO_HABILITADA','STOCK_PRODUCTO_NO_PERMITIDO','CODIGOS_DISPONIBLES_CONFIGURACION_REQUERIDA','CODIGOS_DISPONIBLES_NO_ENCONTRADOS','CODIGOS_PROPUESTA_EXPIRADA','PRODUCTO_NO_HABILITADO_SEDE_INGRESO','PRODUCTO_INVENTARIO_RETIRADO'].includes(error.message) ? 409
        : ['OPERACION_NOT_FOUND','TIPO_CHIP_NO_ENCONTRADO'].includes(error.message) ? 404
        : ['PLANTA_NO_AUTORIZADA'].includes(error.message) ? 403 : 400;
    let message = mensajes[error.message] || error.message;
    if (error.message === 'CHIP_DUPLICADO' && Array.isArray(error.detalles) && error.detalles.length) {
        message = `Estos códigos ya existen en el inventario y no se ingresaron: ${error.detalles.join(', ')}.`;
    }
    if (error.message === 'CHIP_CODIGO_RESERVADO' && Array.isArray(error.detalles) && error.detalles.length) {
        message = `Estos códigos están reservados por otra propuesta activa: ${error.detalles.join(', ')}.`;
    }
    res.status(status).json({ success:false, codigo:error.message, message, detalles:error.detalles });
};

exports.listar = async(req,res)=>{try{res.json({success:true,...await service.listar({plantaKey:req.user.planta_key,...req.query},req.user)});}catch(e){respond(res,e);}};
exports.resumen = async(req,res)=>{try{res.json({success:true,resumen:await service.resumen(String(req.query.plantaKey||'').trim()||req.user.planta_key,req.user,req.query.productoInventariableId)});}catch(e){respond(res,e);}};
exports.listarProductosInventariables = async(req,res)=>{try{res.json({success:true,productos:await service.listarProductosInventariables(req.user.planta_key,req.user)});}catch(e){respond(res,e);}};
exports.listarProductosVendibles = async(req,res)=>{try{res.json({success:true,productos:await service.listarProductosVendibles(req.user.planta_key,req.user)});}catch(e){respond(res,e);}};
exports.catalogosProductosInventariables = async(req,res)=>{try{res.json({success:true,...await service.catalogosProductosInventariables(req.user.planta_key,req.user)});}catch(e){respond(res,e);}};
exports.crearProductoInventariable = async(req,res)=>{try{res.status(201).json({success:true,producto:await service.crearProductoInventariable(req.body,req.user,req.ip)});}catch(e){respond(res,e);}};
exports.editarProductoInventariable = async(req,res)=>{try{res.json({success:true,producto:await service.editarProductoInventariable(Number(req.params.id),req.body,req.user,req.ip)});}catch(e){respond(res,e);}};
exports.impactoProductoInventariable = async(req,res)=>{try{res.json({success:true,impacto:await service.obtenerImpactoTipoChip(Number(req.params.id))});}catch(e){respond(res,e);}};
exports.eliminarProductoInventariable = async(req,res)=>{try{res.json({success:true,resultado:await service.eliminarProductoInventariable(Number(req.params.id),req.user,req.ip)});}catch(e){respond(res,e);}};
exports.consultarDisponibilidad = async(req,res)=>{try{res.json({success:true,chip:await service.consultarDisponibilidad({plantaKey:req.user.planta_key,numeroChip:req.params.numeroChip,certificadoId:req.query.certificadoId},req.user)});}catch(e){respond(res,e);}};
// Sede elegida en Inventario físico. La sede activa solo se usa si el cliente no
// envía ninguna (compatibilidad). El servicio vuelve a exigir COLINA, SURCO o
// SURQUILLO y que la sede esté asignada al usuario.
const sedeInventario = (req) => {
    const elegida = req.method === 'GET' ? req.query?.plantaKey : req.body?.plantaKey;
    return String(elegida ?? '').trim() || req.user.planta_key;
};
exports.sedesInventarioFisico = async (req, res) => {
    try { res.json({ success: true, sedes: await service.sedesInventarioFisico(req.user) }); }
    catch (error) { respond(res, error); }
};
exports.movimientosChipSede = async (req, res) => {
    try { res.json({ success: true, movimientos: await service.movimientosChipSede(sedeInventario(req), req.params.id, req.user) }); }
    catch (error) { respond(res, error); }
};
exports.kardexChips = async (req, res) => {
    try {
        const { desde, hasta, tipo, page, pageSize } = req.query || {};
        res.json({ success: true, ...await service.kardexChips(sedeInventario(req), { desde, hasta, tipo, page, pageSize }, req.user) });
    } catch (error) { respond(res, error); }
};
exports.inventarioFisico = async (req, res) => {
    try { res.json({ success: true, ...await service.inventarioFisico(sedeInventario(req), req.user) }); }
    catch (error) { respond(res, error); }
};
const moverInventarioFisico = (tipo) => async (req, res) => {
    try {
        const { cantidad, numeros, destinoKey, solicitud } = req.body || {};
        const plantaKey = sedeInventario(req);
        const movimiento = await service.moverInventarioFisico(tipo, {
            plantaKey, cantidad, numeros, destinoKey, solicitud
        }, req.user);
        try {
            await auditoriaService.registrarEvento({
                ...auditoriaService.contextoRequest(req),
                categoria: 'INVENTARIO',
                modulo: 'INVENTARIO',
                evento: `CHIP_INVENTARIO_${tipo}`,
                mensaje: `${tipo} de ${movimiento.cantidad} chips en sede ${plantaKey}${destinoKey ? ` hacia sede ${destinoKey}` : ''}`,
                entidad: 'fg_chip_inventario_pendiente',
                datos: { solicitud, plantaKey, destinoKey: destinoKey || null, cantidad: movimiento.cantidad }
            });
        } catch (errorAuditoria) {
            // El movimiento ya quedó confirmado y es idempotente; la auditoría no lo revierte.
            console.error('[FAREGAS_AUDITORIA_INVENTARIO_CHIPS]', errorAuditoria.message);
        }
        res.status(201).json({ success: true, ...movimiento });
    } catch (error) { respond(res, error); }
};
exports.recibirStockFisico = moverInventarioFisico('RECEPCION');
exports.consolidarStockFisico = moverInventarioFisico('CONSOLIDACION');
exports.transferirPendientes = moverInventarioFisico('TRANSFERENCIA');
exports.almacenCentral = async (req, res) => {
    try { res.json({ success: true, ...await service.resumenAlmacenCentral(req.user) }); }
    catch (error) { respond(res, error); }
};
exports.kardexAlmacenCentral = async (req, res) => {
    try { res.json({ success: true, ...await service.kardexAlmacenCentral(req.query) }); }
    catch (error) { respond(res, error); }
};
const moverAlmacenCentral = (tipo) => async (req, res) => {
    try {
        const { plantaKey, cantidad, documento, observacion, solicitud } = req.body || {};
        const movimiento = await service.moverAlmacenCentral(tipo, {
            plantaKey, cantidad, documento, observacion, solicitud, recepcion: req.params.solicitud
        }, req.user);
        if (!movimiento.repetida) {
            try {
                await auditoriaService.registrarEvento({
                    ...auditoriaService.contextoRequest(req),
                    categoria: 'INVENTARIO',
                    modulo: 'INVENTARIO',
                    evento: `CHIP_ALMACEN_CENTRAL_${tipo}`,
                    mensaje: `${tipo} de ${movimiento.cantidad} chips en el Almacén central${tipo === 'DISTRIBUCION' ? ` hacia sede ${plantaKey}` : ''}`,
                    entidad: 'fg_chip_almacen_central',
                    datos: { solicitud, plantaKey: plantaKey || null, cantidad: movimiento.cantidad, saldo: movimiento.saldo,
                        recepcion: req.params.solicitud || null, observacion: observacion || null }
                });
            } catch (errorAuditoria) {
                console.error('[FAREGAS_AUDITORIA_ALMACEN_CENTRAL_CHIPS]', errorAuditoria.message);
            }
        }
        res.status(201).json({ success: true, ...movimiento });
    } catch (error) { respond(res, error); }
};
exports.recibirEnCentral = moverAlmacenCentral('RECEPCION');
exports.distribuirDesdeCentral = moverAlmacenCentral('DISTRIBUCION');
exports.anularRecepcionCentral = moverAlmacenCentral('ANULACION');
exports.ingresoSerialAnterior = (_req, res) => res.status(410).json({
    success: false, codigo: 'INGRESO_CHIP_ACTUALIZADO',
    message: 'Registre primero la recepción física y después consolide sus códigos. Recargue Inventario si aún ve el formulario anterior.'
});
exports.ingresar = async (req, res) => {
    try {
        const chips = await service.ingresar({ plantaKey: req.user.planta_key, ...req.body }, req.user);
        await auditoriaService.registrarEvento({
            ...auditoriaService.contextoRequest(req),
            categoria: 'INVENTARIO',
            modulo: 'INVENTARIO',
            evento: 'CHIP_INGRESADO',
            mensaje: `Ingresados ${chips?.length || 1} chips en sede ${req.user.planta_key}`,
            entidad: 'fg_chip',
            datos: { cantidad: chips?.length || 1 }
        });
        res.status(201).json({ success: true, chips });
    } catch (e) { respond(res, e); }
};
exports.proponerCodigosDisponibles = async (req, res) => {
    try {
        const propuesta = await service.proponerCodigosDisponibles({ plantaKey: req.user.planta_key, ...req.body }, req.user);
        res.json({ success: true, propuesta });
    } catch (e) { respond(res, e); }
};
exports.ingresarCantidad = async (req, res) => {
    try {
        const movimiento = await inventarioCantidadService.registrarIngreso({ plantaKey: req.user.planta_key, ...req.body }, req.user);
        await auditoriaService.registrarEvento({
            ...auditoriaService.contextoRequest(req),
            categoria: 'INVENTARIO',
            modulo: 'INVENTARIO',
            evento: 'INVENTARIO_INGRESO',
            mensaje: `Ingreso de ${req.body.cantidad} unidades a inventario en sede ${req.user.planta_key}`,
            entidad: 'fg_inventario_cantidad_movimiento',
            datos: { cantidad: req.body.cantidad, producto_id: req.body.productoInventariableId }
        });
        res.status(201).json({ success: true, movimiento });
    } catch (e) { respond(res, e); }
};
exports.listarMovimientosCantidad = async(req,res)=>{try{res.json({success:true,movimientos:await inventarioCantidadService.listarMovimientos({plantaKey:req.user.planta_key,productoInventariableId:Number(req.params.productoInventariableId),limite:req.query.limite},req.user)});}catch(e){respond(res,e);}};
exports.transferir = async (req, res) => {
    try {
        // La sede de origen es la elegida en Inventario; el servicio exige que esté asignada al usuario.
        const origenKey = String(req.body?.origenKey ?? '').trim() || req.user.planta_key;
        const cantidad = await service.transferir({ ...req.body, origenKey }, req.user);
        await auditoriaService.registrarEvento({
            ...auditoriaService.contextoRequest(req),
            categoria: 'INVENTARIO',
            modulo: 'INVENTARIO',
            evento: 'CHIP_TRANSFERIDO',
            mensaje: `Transferencia de ${cantidad} chips desde sede ${origenKey} a sede ${req.body.destinoKey}`,
            entidad: 'fg_chip',
            datos: { cantidad, destinoKey: req.body.destinoKey }
        });
        res.json({ success: true, cantidad });
    } catch (e) { respond(res, e); }
};
exports.reservar = async (req, res) => {
    try {
        const chip = await service.reservar({ plantaKey: req.user.planta_key, ...req.body }, req.user);
        await auditoriaService.registrarEvento({
            ...auditoriaService.contextoRequest(req),
            categoria: 'INVENTARIO',
            modulo: 'INVENTARIO',
            evento: 'CHIP_RESERVADO',
            mensaje: `Chip ${req.body.numeroChip} reservado en sede ${req.user.planta_key}`,
            entidad: 'fg_chip',
            documento_referencia: req.body.numeroChip,
            datos: { numeroChip: req.body.numeroChip, certificadoId: req.body.certificadoId }
        });
        res.json({ success: true, chip });
    } catch (e) { respond(res, e); }
};
exports.liberar = async (req, res) => {
    try {
        await service.liberar({ plantaKey: req.user.planta_key, ...req.body }, req.user);
        await auditoriaService.registrarEvento({
            ...auditoriaService.contextoRequest(req),
            categoria: 'INVENTARIO',
            modulo: 'INVENTARIO',
            evento: 'CHIP_RESERVA_LIBERADA',
            mensaje: `Reserva liberada para chip ${req.body.numeroChip} en sede ${req.user.planta_key}`,
            entidad: 'fg_chip',
            documento_referencia: req.body.numeroChip
        });
        res.json({ success: true });
    } catch (e) { respond(res, e); }
};
exports.vender = async (req, res) => {
    try {
        await service.vender({ plantaKey: req.user.planta_key, ...req.body }, req.user);
        await auditoriaService.registrarEvento({
            ...auditoriaService.contextoRequest(req),
            categoria: 'INVENTARIO',
            modulo: 'INVENTARIO',
            evento: 'CHIP_VENDIDO',
            mensaje: `Chip ${req.body.numeroChip} marcado como vendido en sede ${req.user.planta_key}`,
            entidad: 'fg_chip',
            documento_referencia: req.body.numeroChip
        });
        res.json({ success: true });
    } catch (e) { respond(res, e); }
};
exports.iniciarVentaSoloChip = async(req,res)=>{try{res.json({success:true,venta:await service.iniciarVentaSoloChip({plantaKey:req.user.planta_key,...req.body},req.user)});}catch(e){respond(res,e);}};
exports.baja = async (req, res) => {
    try {
        await service.baja({ plantaKey: req.user.planta_key, ...req.body }, req.user);
        await auditoriaService.registrarEvento({
            ...auditoriaService.contextoRequest(req),
            categoria: 'INVENTARIO',
            modulo: 'INVENTARIO',
            evento: 'CHIP_DADO_BAJA',
            mensaje: `Chip ${req.body.numeroChip} dado de baja en sede ${req.user.planta_key}`,
            entidad: 'fg_chip',
            documento_referencia: req.body.numeroChip,
            motivo_error: req.body.motivo
        });
        res.json({ success: true });
    } catch (e) { respond(res, e); }
};
exports.historial = async(req,res)=>{try{res.json({success:true,movimientos:await service.historial(Number(req.params.id),req.user)});}catch(e){respond(res,e);}};

exports.listarCatalogoChipsFiscales = async (req, res) => {
    try {
        const chips = await service.listarCatalogoChipsFiscales();
        res.json({ success: true, chips });
    } catch (e) {
        respond(res, e);
    }
};

exports.listarVentas = async (req, res) => {
  try {
    const resultado = await service.listarVentas(req.user.planta_key, req.user, req.query || {});
    // El sobre de paginacion va en la raiz y se conserva `ventas` como arreglo
    // para no romper a los consumidores actuales.
    res.json({
      success: true,
      items: resultado.items,
      total: resultado.total,
      page: resultado.page,
      limit: resultado.limit,
      totalPages: resultado.totalPages,
      ventas: resultado.items
    });
  } catch (e) {
    respond(res, e);
  }
};

exports.obtenerDetalleVenta = async (req, res) => {
    try {
        const venta = await service.obtenerDetalleVenta(req.params.operacionId, req.user);
        return res.json({ success: true, venta });
    } catch (e) {
        return respond(res, e);
    }
};

exports.validarVentaDirecta = async (req, res) => {
    try {
        const result = await ventaDirectaValidacionService.validarVentaDirecta(
            req.body || {},
            req.user
        );
        return res.json({ success: true, ...result });
    } catch (e) {
        return respond(res, e);
    }
};

exports.crearVentaDirecta = async (req, res) => {
    try {
        const result = await ventaDirectaFase2Service.crearVentaDirectaYEmitir(
            { ...req.body, plantaKey: req.user.planta_key },
            req.user
        );
        const docRef = result.comprobante ? `${result.comprobante.serie}-${result.comprobante.numero || ''}` : null;
        await auditoriaService.registrarEvento({
            ...auditoriaService.contextoRequest(req),
            categoria: 'FACTURACION',
            modulo: 'FACTURACION',
            evento: 'VENTA_DIRECTA_EMITIDA',
            mensaje: `Venta directa emitida en sede ${req.user.planta_key}: ${docRef || 'Operación #' + result.operacionId}`,
            entidad: 'fg_operacion_comercial',
            documento_referencia: docRef,
            datos: { operacionId: result.operacionId, total: result.comprobante?.total }
        });
        return res.status(Number(result.httpStatus) || 200).json(result);
    } catch (e) {
        return respond(res, e);
    }
};

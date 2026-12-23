const productosService = require('../services/faregas-productos.service');

const textoNullable = (value) => {
    if (value === null || value === undefined || String(value).trim() === '') return null;
    return String(value).trim();
};

const numeroNullable = (value, campo) => {
    if (value === null || value === undefined || value === '') return null;
    const numero = Number(value);
    if (!Number.isFinite(numero) || numero < 0) {
        const error = new Error(`${campo} debe ser un número mayor o igual a cero.`);
        error.status = 400;
        throw error;
    }
    return numero;
};

const booleano = (value, campo, valorDefault) => {
    if (value === undefined) return valorDefault;
    if (typeof value !== 'boolean') {
        const error = new Error(`${campo} debe ser booleano.`);
        error.status = 400;
        throw error;
    }
    return value;
};

const idProducto = (value) => {
    const id = Number(value);
    if (!Number.isSafeInteger(id) || id <= 0) {
        const error = new Error('Identificador de producto inválido.');
        error.status = 400;
        throw error;
    }
    return id;
};

const idCategoria = (value) => {
    const id = Number(value);
    if (!Number.isSafeInteger(id) || id <= 0) {
        const error = new Error('La categoría es obligatoria.');
        error.status = 400;
        throw error;
    }
    return id;
};

const normalizarSpot = (body) => {
    const keys = ['sujeto_detraccion', 'detraccion_codigo', 'detraccion_porcentaje', 'naturaleza_spot'];
    const naturaleza = textoNullable(body.naturaleza_spot)?.toUpperCase() || null;
    if (naturaleza && !['BIEN', 'SERVICIO'].includes(naturaleza)) throw Object.assign(new Error('Seleccione naturaleza fiscal Bien o Servicio.'), {status: 400});
    const configurado = keys.some((key) => Object.prototype.hasOwnProperty.call(body, key));
    const sujeto = body.sujeto_detraccion == null
        ? null
        : booleano(body.sujeto_detraccion, 'Sujeto a detracción', null);
    const codigo = textoNullable(body.detraccion_codigo);
    const porcentaje = numeroNullable(body.detraccion_porcentaje, 'Porcentaje de detracción');
    const tasas = naturaleza === 'SERVICIO' ? { '020': 12, '022': 12, '025': 10, '037': 12 } : {
        '002': 4, '004': 10, '005': 10, '006': 15, '007': 10, '009': 4,
        '011': 10, '012': 4, '015': 4, '017': 10,
        '021': 1.5, '023': 15
    };

    if (sujeto === true) {
        if (!codigo || tasas[codigo] === undefined || porcentaje === null) {
            const error = new Error('La clasificación SPOT del producto está incompleta: seleccione un código válido y su tasa.');
            error.status = 400;
            throw error;
        }
        if (Number(porcentaje) !== tasas[codigo]) {
            const error = new Error(`La tasa SPOT para el código ${codigo} debe ser ${tasas[codigo]}%.`);
            error.status = 400;
            throw error;
        }
    } else if (codigo !== null || porcentaje !== null) {
        const error = new Error('Un producto pendiente o no sujeto no puede tener código ni tasa SPOT.');
        error.status = 400;
        throw error;
    }

    return {
        sujeto_detraccion: sujeto,
        detraccion_codigo: sujeto === true ? codigo : null,
        detraccion_porcentaje: sujeto === true ? porcentaje : null,
        naturaleza_spot: naturaleza,
        naturaleza_configurada: Object.prototype.hasOwnProperty.call(body, 'naturaleza_spot'),
        spot_configurado: configurado
    };
};

const normalizar = (body, { crear = false } = {}) => {
    const codigoSku = textoNullable(body.codigo_sku);
    const descripcion = textoNullable(body.descripcion);
    if (crear && !codigoSku) {
        const error = new Error('El código SKU es obligatorio.');
        error.status = 400;
        throw error;
    }
    if (!descripcion) {
        const error = new Error('La descripción es obligatoria.');
        error.status = 400;
        throw error;
    }
    const afectacion = textoNullable(body.tipo_afectacion_igv);
    if (afectacion && !/^\d{2}$/.test(afectacion)) {
        const error = new Error('El tipo de afectación IGV debe contener dos dígitos.');
        error.status = 400;
        throw error;
    }

    const requiereChip = booleano(body.requiere_chip, 'Requiere chip', false);
    let productoChipId = null;
    let precioChip = null;
    if (requiereChip) {
        if (body.producto_chip_id === null || body.producto_chip_id === undefined) {
            const error = new Error('El chip es obligatorio si requiere chip está marcado.');
            error.status = 400;
            throw error;
        }
        productoChipId = idProducto(body.producto_chip_id);
        precioChip = numeroNullable(body.precio_chip, 'Monto del chip');
        if (precioChip !== null && precioChip <= 0) {
            const error = new Error('El monto del chip debe ser mayor que cero.');
            error.status = 400;
            throw error;
        }
    }

    return {
        ...(crear ? { codigo_sku: codigoSku } : {}),
        descripcion,
        tipo_producto: textoNullable(body.tipo_producto),
        categoria_dms: textoNullable(body.categoria_dms),
        categoria_id: idCategoria(body.categoria_id),
        cuenta_por_cobrar: textoNullable(body.cuenta_por_cobrar),
        codigo_barras: textoNullable(body.codigo_barras),
        unidad: textoNullable(body.unidad),
        precio_unitario: numeroNullable(body.precio_unitario, 'Precio unitario'),
        precio_referencia: numeroNullable(body.precio_referencia, 'Precio de venta unitario'),
        valor_referencial_unitario: numeroNullable(body.valor_referencial_unitario, 'Valor referencial'),
        codigo_clasificacion_sunat: textoNullable(body.codigo_clasificacion_sunat),
        tipo_afectacion_igv: afectacion,
        codigo_afectacion_isc: textoNullable(body.codigo_afectacion_isc),
        porcentaje_isc: numeroNullable(body.porcentaje_isc, 'Porcentaje ISC'),
        disponible_pos: booleano(body.disponible_pos, 'Disponible POS', false),
        es_para_venta: booleano(body.es_para_venta, 'Es para venta', true),
        es_para_compra: booleano(body.es_para_compra, 'Es para compra', false),
        tiene_icbper: booleano(body.tiene_icbper, 'Tiene ICBPER', false),
        imagen_url: textoNullable(body.imagen_url),
        activo: booleano(body.activo, 'Activo', crear ? true : undefined),
        requiere_chip: requiereChip,
        producto_chip_id: productoChipId,
        precio_chip: precioChip,
        ...normalizarSpot(body)
    };
};

const responderError = (res, error, fallback) => {
    const mensajes = {
        SKU_DUPLICADO: 'Ya existe un producto con ese código SKU.',
        PRODUCTO_NO_ENCONTRADO: 'Producto no encontrado.',
        CATEGORIA_NO_DISPONIBLE: 'La categoría seleccionada no existe o está inactiva.',
        CHIP_REQUERIDO: 'El chip es obligatorio si requiere_chip es verdadero.',
        CHIP_NOT_FOUND: 'El producto de chip seleccionado no existe.',
        CHIP_INACTIVO: 'El producto de chip seleccionado está inactivo.',
        CHIP_SIN_CONTROL_STOCK: 'El producto seleccionado no tiene control de stock.',
        CHIP_TIPO_INVALIDO: 'El producto seleccionado no tiene clasificación CHIP_SERIALIZADO.',
        CHIP_PRECIO_INVALIDO: 'El monto del chip debe ser mayor que cero.'
    };
    const conflicto = [
        'SKU_DUPLICADO',
        'CATEGORIA_NO_DISPONIBLE',
        'HISTORICO_SIN_SNAPSHOT',
        'CERTIFICADO_SIN_SNAPSHOT',
        'DEPENDENCIA_NO_CLASIFICADA',
        'MIGRACION_HISTORICO_REQUERIDA',
        'CONFIRMAR_IMPACTO',
        'FACTURACION_PROTEGIDA'
    ].includes(error.message);
    const badRequest = ['CHIP_REQUERIDO', 'CHIP_NOT_FOUND', 'CHIP_INACTIVO', 'CHIP_SIN_CONTROL_STOCK', 'CHIP_TIPO_INVALIDO', 'CHIP_PRECIO_INVALIDO'].includes(error.message);
    const noEncontrado = error.message === 'PRODUCTO_NO_ENCONTRADO';
    res.status(error.status || (noEncontrado ? 404 : (conflicto ? 409 : (badRequest ? 400 : 500)))).json({
        success: false,
        message: mensajes[error.message] || error.message || fallback,
        ...(error.detalles ? { detalles: error.detalles } : {})
    });
};

exports._private = { normalizar };

exports.listar = async (req, res) => {
    try {
        const convertirBooleano = (value) => value === 'true' ? true : value === 'false' ? false : undefined;
        const resultado = await productosService.listar({
            buscar: textoNullable(req.query.buscar),
            estado: convertirBooleano(req.query.activo),
            paraVenta: convertirBooleano(req.query.es_para_venta),
            unidad: textoNullable(req.query.unidad),
            categoriaId: req.query.categoria_id === 'SIN_CATEGORIA'
                ? 'SIN_CATEGORIA'
                : (req.query.categoria_id ? idCategoria(req.query.categoria_id) : undefined),
            page: req.query.page,
            pageSize: req.query.pageSize ?? req.query.limite
        });
        // Sobre de paginacion en la raiz; `productos` se conserva como arreglo.
        res.json({
            success: true,
            items: resultado.items,
            total: resultado.total,
            page: resultado.page,
            limit: resultado.limit,
            totalPages: resultado.totalPages,
            // Catálogo de unidades del catálogo completo, para el desplegable
            // de filtro. No depende de la búsqueda ni de la página.
            unidades: resultado.unidades || [],
            productos: resultado.items
        });
    } catch (error) {
        responderError(res, error, 'Error al obtener productos.');
    }
};

exports.listarPorCategoria = async (_req, res) => {
    try {
        // La pantalla "Operación y formatos" necesita el producto de cada
        // categoría operativa, no una página del catálogo completo.
        const resultado = await productosService.listarPorCategoria();
        res.json({
            success: true,
            porCategoria: resultado.porCategoria,
            productos: resultado.productos,
            total: resultado.total
        });
    } catch (error) {
        responderError(res, error, 'Error al obtener los productos por categoría.');
    }
};

exports.crear = async (req, res) => {
    try {
        const producto = normalizar(req.body, { crear: true });
        const id = await productosService.crear(producto, req.user.username, req.ip);
        res.status(201).json({ success: true, id, message: 'Producto creado exitosamente.' });
    } catch (error) {
        responderError(res, error, 'Error al crear producto.');
    }
};

exports.editar = async (req, res) => {
    try {
        const producto = normalizar(req.body);
        await productosService.editar(idProducto(req.params.id), producto, req.user.username, req.ip);
        res.json({ success: true, message: 'Producto actualizado exitosamente.' });
    } catch (error) {
        responderError(res, error, 'Error al editar producto.');
    }
};

exports.cambiarEstado = async (req, res) => {
    try {
        if (typeof req.body.activo !== 'boolean') {
            return res.status(400).json({ success: false, message: 'Estado inválido.' });
        }
        await productosService.cambiarEstado(
            idProducto(req.params.id), req.body.activo, req.user.username, req.ip
        );
        res.json({ success: true, message: `Producto ${req.body.activo ? 'activado' : 'desactivado'} exitosamente.` });
    } catch (error) {
        responderError(res, error, 'Error al cambiar estado del producto.');
    }
};

exports.obtenerImpacto = async (req, res) => {
    try {
        const impacto = await productosService.obtenerImpacto(idProducto(req.params.id));
        res.json({ success: true, impacto });
    } catch (error) {
        responderError(res, error, 'Error al obtener el impacto de eliminación.');
    }
};

exports.eliminar = async (req, res) => {
    try {
        const confirmarConjunto = req.body?.confirmarConjunto === true;
        const resumen = await productosService.eliminar(
            idProducto(req.params.id), req.user.username, req.ip, { confirmarConjunto }
        );
        res.json({
            success: true,
            message: 'Producto y configuración relacionada eliminados exitosamente.',
            ...resumen
        });
    } catch (error) {
        if (error.message === 'CONFIRMAR_IMPACTO') {
            return res.status(409).json({
                success: false,
                code: 'CONFIRMAR_IMPACTO',
                message: 'La eliminación requiere confirmar el conjunto de operaciones de prueba. No se eliminó nada.',
                impacto: error.detalles?.impacto
            });
        }
        if (error.message === 'HISTORICO_SIN_SNAPSHOT' || error.message === 'CERTIFICADO_SIN_SNAPSHOT') {
            return res.status(409).json({
                success: false,
                code: error.message,
                message: 'No se puede eliminar el producto porque existe un histórico sin snapshot fiscal completo. No se eliminó nada.',
                detalles: error.detalles
            });
        }
        if (error.message === 'MIGRACION_HISTORICO_REQUERIDA') {
            return res.status(409).json({
                success: false,
                code: error.message,
                message: 'Falta aplicar la migración temporal de snapshots históricos antes de eliminar este producto. No se eliminó nada.'
            });
        }
        if (error.message === 'CERTIFICADOS_EMITIDOS_PROTEGIDOS') {
            return res.status(409).json({
                success: false,
                code: error.message,
                message: 'No se puede eliminar: el producto tiene certificados emitidos. Desactívelo para dejar de venderlo.',
                detalles: error.detalles
            });
        }
        if (error.message === 'FACTURACION_PROTEGIDA') {
            return res.status(409).json({
                success: false,
                code: error.message,
                message: 'No se puede eliminar el conjunto porque contiene facturación con estado fiscal protegido. No se eliminó nada.',
                detalles: error.detalles
            });
        }
        if (error.message === 'DEPENDENCIA_NO_CLASIFICADA') {
            return res.status(409).json({
                success: false,
                code: error.message,
                message: 'No se pudo eliminar el producto porque apareció una dependencia no clasificada. No se eliminó nada.'
            });
        }
        responderError(res, error, 'Error al eliminar el producto.');
    }
};

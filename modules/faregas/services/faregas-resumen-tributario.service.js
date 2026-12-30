const { sedeReporteSql } = require('./faregas-hojas-reporte.sql');
const db = require('../../../config/database');
const { numeroOriginalSql } = require('./faregas-certificado-numero.sql');
const integrationsConfig = require('../../../config/integrations.config');
const { obtenerCredenciales } = require('./faregas-nubefact-demo.policy');
const correlativosNubefactService = require('./faregas-correlativos-nubefact.service');
const nubefactConfigService = require('./faregas-nubefact-config.service');
const tarifasService = require('./faregas-tarifas.service');
const { esUnidadTributariaAdmitida } = require('./faregas-producto-fiscal.rules');
const { esCodigoClasificacionSunatValidoOpcional } = require('./faregas-pagos.rules');
const { derivarMedioPago } = require('./faregas-facturacion.rules');
const { esGratuidadTallerAutorizada } = require('./faregas-gratuidad-taller.policy');

const redondear = (value) => Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
const texto = (value) => String(value ?? '').trim();
const mayusculas = (value) => texto(value).toUpperCase();

const mediosPago = (rows = []) => derivarMedioPago(rows) || '';

const agregarSi = (lista, condicion, mensaje) => {
    if (condicion && !lista.includes(mensaje)) lista.push(mensaje);
};

const construirResumenUnitario = ({ contexto, detalle, descuento, pagos, serie }) => {
    const errores = [];
    const advertencias = [];
    const facturacionGuardada = Boolean(contexto.facturacion_id);
    const productoConfigurado = Boolean(detalle?.producto_facturacion_id);
    const productoActivo = detalle?.producto_activo !== false;
    const tipoComprobante = mayusculas(contexto.tipo_comprobante);
    const esFactura = tipoComprobante === 'FACTURA';
    const seriePrevista = texto(contexto.serie_asignada)
        || texto(esFactura ? serie?.seriefactura : serie?.serieboleta).toUpperCase();

    const precioLista = redondear(descuento?.importe_original ?? detalle?.tarifa_precio ?? contexto.importe_total);
    const importeDescuento = redondear(descuento?.importe_descuento || 0);
    const total = redondear(contexto.importe_total ?? descuento?.importe_final ?? precioLista);
    const baseImponible = redondear(contexto.base_imponible ?? (total / 1.18));
    const igv = redondear(contexto.igv ?? (total - baseImponible));
    const totalCeroPorDescuentoCompleto = total === 0
        && precioLista > 0
        && importeDescuento > 0
        && Math.abs(precioLista - importeDescuento) <= 0.01;
    const gratuidadTallerAutorizada = totalCeroPorDescuentoCompleto
        && esGratuidadTallerAutorizada({
            reserva: descuento,
            tipoFlujo: contexto.servicio_tipo_flujo
        });
    const descuentoComercial = gratuidadTallerAutorizada ? 0 : importeDescuento;
    const cantidad = Number(detalle?.cantidad || 1);
    // Una operación ya creada debe conservar exactamente la definición fiscal
    // con la que se cotizó, aunque el maestro del producto cambie después.
    const unidad = mayusculas(detalle?.unidad_snapshot || detalle?.producto_unidad);
    const codigoInterno = texto(detalle?.codigo_sku_snapshot || detalle?.producto_sku || detalle?.servicio_codigo);
    const codigoSunat = texto(detalle?.codigo_sunat_snapshot || detalle?.producto_codigo_sunat);
    const descripcion = texto(detalle?.descripcion_snapshot || detalle?.producto_descripcion || detalle?.servicio_nombre);
    const afectacionIgv = texto(detalle?.afectacion_igv_snapshot || detalle?.producto_afectacion_igv);
    const condicionPago = mayusculas(contexto.condicion_pago || contexto.formapago_key || 'CONTADO');
    const medioPago = texto(contexto.medio_pago) || mediosPago(pagos) || null;
    const credenciales = contexto.credencial_clave
        ? obtenerCredenciales(contexto.credencial_clave, contexto.entorno_facturador)
        : null;

    agregarSi(errores, !facturacionGuardada, 'Guarde los datos de facturación antes de emitir.');
    agregarSi(errores, !texto(contexto.ruc_emisor) || !/^\d{11}$/.test(texto(contexto.ruc_emisor)), 'El RUC de la empresa emisora no está configurado correctamente.');
    agregarSi(errores, !texto(contexto.razon_social_emisor), 'La razón social de la empresa emisora no está configurada.');
    agregarSi(errores, !texto(contexto.sede_nombre), 'La sede emisora no está configurada.');
    agregarSi(errores, !productoConfigurado, 'La tarifa seleccionada no tiene un producto de facturación vinculado.');
    agregarSi(errores, productoConfigurado && !productoActivo, 'El producto de facturación vinculado está inactivo.');
    agregarSi(errores, !codigoInterno, 'Falta el código interno/SKU del servicio.');
    agregarSi(errores, !descripcion, 'Falta la descripción tributaria del servicio.');
    agregarSi(errores, !unidad, 'Falta la unidad de medida tributaria del servicio.');
    agregarSi(
        errores,
        Boolean(unidad) && !esUnidadTributariaAdmitida(unidad),
        'La unidad tributaria debe ser NIU o ZZ.'
    );
    agregarSi(errores, !esCodigoClasificacionSunatValidoOpcional(codigoSunat), 'El código de clasificación SUNAT debe contener 8 dígitos.');
    agregarSi(errores, afectacionIgv !== '10', 'El tipo de afectación IGV del servicio debe ser 10.');
    agregarSi(errores, !seriePrevista && Boolean(tipoComprobante), serie?.mensaje
        || `No existe una serie de ${esFactura ? 'factura' : 'boleta'} para la sede.`);
    agregarSi(
        errores,
        !Number.isFinite(total) || total < 0 || (total === 0 && !gratuidadTallerAutorizada),
        'El total de la operación no es válido.'
    );
    agregarSi(errores, Math.abs(redondear(baseImponible + igv) - total) > 0.01, 'La base imponible y el IGV no coinciden con el total.');
    agregarSi(advertencias, !texto(contexto.email), 'No se registró un correo; Nubefact no enviará automáticamente el comprobante al cliente.');
    agregarSi(advertencias, !codigoSunat, 'No se registró código de clasificación SUNAT/UNSPSC; es un dato opcional.');
    agregarSi(advertencias, !integrationsConfig.nubefact.enabled, 'Nubefact está deshabilitado en el backend.');
    agregarSi(advertencias, integrationsConfig.nubefact.simulationEnabled, 'El backend está en modo simulación y no enviará el comprobante a Nubefact/SUNAT.');
    agregarSi(advertencias, Boolean(contexto.credencial_clave) && !(credenciales?.apiUrl && credenciales?.token), 'La empresa emisora no tiene ruta y token Nubefact disponibles en variables de entorno.');
    agregarSi(advertencias, Boolean(credenciales?.apiUrl && credenciales?.token)
        && credenciales.rucEmisor !== texto(contexto.ruc_emisor),
    'El RUC declarado para las credenciales Nubefact no coincide con la empresa emisora.');

    const itemsList = [];
    const requiereChip = Boolean(detalle?.producto_requiere_chip);
    const precioChip = Number(detalle?.producto_precio_chip || 0);

    if (requiereChip && precioChip > 0 && precioChip < precioLista) {
        const totalChip = precioChip;
        const baseImponibleChip = redondear(totalChip / 1.18);
        const igvChip = redondear(totalChip - baseImponibleChip);

        const precioCertificado = redondear(precioLista - precioChip);
        const importeDescuentoCertificado = importeDescuento;
        const totalCertificado = redondear(total - totalChip);
        
        // Garantizar que la suma de bases imponibles cuadre con el total general
        const baseImponibleCert = redondear(baseImponible - baseImponibleChip);
        const igvCert = redondear(igv - igvChip);

        itemsList.push({
            orden: Number(detalle?.orden || 1),
            tipoItem: String(detalle?.tipo_item || 'SERVICIO').toUpperCase(),
            productoFacturacionId: detalle?.producto_facturacion_id ? Number(detalle.producto_facturacion_id) : null,
            codigoInterno,
            codigoSunat: codigoSunat || null,
            descripcion,
            unidad: unidad || null,
            cantidad,
            afectacionIgv: afectacionIgv || null,
            valorUnitario: redondear((precioCertificado / Math.max(cantidad, 1)) / 1.18),
            precioUnitario: redondear(precioCertificado / Math.max(cantidad, 1)),
            descuentoSinIgv: redondear(importeDescuentoCertificado / 1.18),
            baseImponible: baseImponibleCert,
            igv: igvCert,
            total: totalCertificado
        });

        itemsList.push({
            orden: Number(detalle?.orden || 1) + 1,
            tipoItem: 'PRODUCTO',
            productoFacturacionId: null,
            codigoInterno: 'CHIP',
            codigoSunat: null,
            descripcion: 'Chip y porta chip',
            unidad: 'NIU',
            cantidad: 1,
            afectacionIgv: '10',
            valorUnitario: redondear(totalChip / 1.18),
            precioUnitario: totalChip,
            descuentoSinIgv: 0,
            baseImponible: baseImponibleChip,
            igv: igvChip,
            total: totalChip
        });
    } else {
        itemsList.push({
            orden: Number(detalle?.orden || 1),
            tipoItem: String(detalle?.tipo_item || 'SERVICIO').toUpperCase(),
            productoFacturacionId: detalle?.producto_facturacion_id ? Number(detalle.producto_facturacion_id) : null,
            codigoInterno,
            codigoSunat: codigoSunat || null,
            descripcion,
            unidad: unidad || null,
            cantidad,
            afectacionIgv: afectacionIgv || null,
            valorUnitario: redondear((precioLista / Math.max(cantidad, 1)) / 1.18),
            precioUnitario: redondear(precioLista / Math.max(cantidad, 1)),
            descuentoSinIgv: redondear(importeDescuento / 1.18),
            baseImponible,
            igv,
            total
        });
    }

    return {
        estado: errores.length === 0 ? 'LISTO' : 'INCOMPLETO',
        errores,
        advertencias,
        emisor: {
            empresaKey: texto(contexto.empresa_key) || null,
            razonSocial: texto(contexto.razon_social_emisor) || null,
            ruc: texto(contexto.ruc_emisor) || null,
            direccion: texto(contexto.direccion_emisor) || null
        },
        sede: {
            key: texto(contexto.planta_key) || null,
            nombre: texto(contexto.sede_nombre) || null,
            direccion: texto(contexto.sede_direccion) || null,
            telefono: texto(contexto.sede_telefono) || null,
            correo: texto(contexto.sede_correo) || null
        },
        integracion: {
            proveedor: 'NUBEFACT',
            entorno: mayusculas(contexto.entorno_facturador || integrationsConfig.nubefact.environment || 'DEMO'),
            habilitada: integrationsConfig.nubefact.enabled,
            simulacion: integrationsConfig.nubefact.simulationEnabled,
            configurada: Boolean(credenciales?.apiUrl && credenciales?.token
                && credenciales.rucEmisor === texto(contexto.ruc_emisor))
        },
        comprobante: {
            tipo: tipoComprobante || null,
            serie: seriePrevista || null,
            numero: contexto.numero_asignado === null || contexto.numero_asignado === undefined
                ? null
                : Number(contexto.numero_asignado),
            numeroAsignado: contexto.numero_asignado !== null && contexto.numero_asignado !== undefined,
            fuenteSerie: serie?.fuente || 'SIN_CONFIGURAR',
            codigoSerie: serie?.codigo || null,
            fechaDocumento: contexto.fecha_documento || null
        },
        cliente: {
            tipoDocumento: texto(contexto.tipo_documento_cliente) || null,
            numeroDocumento: texto(contexto.nro_documento) || null,
            nombreRazonSocial: texto(contexto.nombre_razon_social) || null,
            direccion: texto(contexto.direccion_cliente) || null,
            email: texto(contexto.email) || null,
            telefono: texto(contexto.telefono_cliente) || null
        },
        vehiculo: {
            placa: texto(contexto.vehiculo_placa) || null,
            tipo: texto(contexto.vehiculo_clase || contexto.vehiculo_categoria) || null,
            marca: texto(contexto.vehiculo_marca) || null,
            modelo: texto(contexto.vehiculo_modelo) || null,
            motor: texto(contexto.vehiculo_motor) || null
        },
        certificado: {
            id: contexto.certificado_id == null ? null : Number(contexto.certificado_id),
            tipo: texto(contexto.tipo_certificado_clave) || null,
            numero: texto(contexto.numero_certificado) || null,
            servicio: itemsList[0]?.descripcion || null
        },
        servicio: {
            tipoFlujo: texto(contexto.servicio_tipo_flujo) || null
        },
        taller: {
            nombre: texto(contexto.formato_datos_snapshot?.taller?.nombre) || null
        },
        operacion: {
            id: contexto.operacion_id == null ? null : Number(contexto.operacion_id)
        },
        descuento: {
            codigo: texto(contexto.codigo_descuento_snapshot || descuento?.codigo) || null,
            importeOriginal: precioLista,
            importe: descuentoComercial,
            importeFinal: total,
            autorizacionGratuita: gratuidadTallerAutorizada,
            importeReferencialGratuito: gratuidadTallerAutorizada ? precioLista : 0
        },
        items: itemsList,
        totales: {
            moneda: mayusculas(contexto.moneda_key) === 'SOL' ? 'PEN' : mayusculas(contexto.moneda_key || 'PEN'),
            precioAntesDescuento: precioLista,
            descuento: descuentoComercial,
            baseImponible,
            igv,
            total,
            gratuita: gratuidadTallerAutorizada ? precioLista : 0
        },
        pago: {
            condicion: condicionPago === 'CREDITO' ? 'CREDITO' : 'CONTADO',
            medio: medioPago,
            fechaVencimiento: contexto.fecha_vencimiento || null
        }
    };
};

const construirResumen = (args) => {
    if (!Array.isArray(args.detalles)) return construirResumenUnitario(args);
    if (args.detalles.length === 0) {
        return construirResumenUnitario({ ...args, detalle: null });
    }

    const parciales = args.detalles.map((detalle, index) => {
        const esCertificado = String(detalle.tipo_item || 'SERVICIO').toUpperCase() !== 'PRODUCTO' && index === 0;
        const contextoItem = {
            ...args.contexto,
            base_imponible: detalle.detalle_base_imponible,
            igv: detalle.detalle_igv,
            importe_total: detalle.detalle_importe_total
        };
        return construirResumenUnitario({
            contexto: contextoItem,
            detalle,
            descuento: esCertificado ? args.descuento : null,
            pagos: args.pagos,
            serie: args.serie
        });
    });

    const principal = parciales[0];
    const items = parciales.flatMap((parcial) => parcial.items);
    const errores = [...new Set(parciales.flatMap((parcial) => parcial.errores))];
    const advertencias = [...new Set(parciales.flatMap((parcial) => parcial.advertencias))];
    const precioAntesDescuento = redondear(parciales.reduce((total, parcial) => total + parcial.totales.precioAntesDescuento, 0));
    const descuentoTotal = redondear(parciales.reduce((total, parcial) => total + parcial.totales.descuento, 0));
    const totalItems = redondear(items.reduce((total, item) => total + item.total, 0));
    const total = redondear(args.contexto.importe_total ?? totalItems);
    const baseImponible = redondear(args.contexto.base_imponible ?? items.reduce((suma, item) => suma + item.baseImponible, 0));
    const igv = redondear(args.contexto.igv ?? items.reduce((suma, item) => suma + item.igv, 0));
    agregarSi(errores, Math.abs(totalItems - total) > 0.01, 'La suma de los conceptos no coincide con el total facturado.');

    return {
        ...principal,
        estado: errores.length === 0 ? 'LISTO' : 'INCOMPLETO',
        errores,
        advertencias,
        items,
        totales: {
            ...principal.totales,
            precioAntesDescuento,
            descuento: descuentoTotal,
            baseImponible,
            igv,
            total
        }
    };
};

const obtenerContexto = async (certificadoId, queryable) => {
    const result = await queryable.query(`
        SELECT c.id AS certificado_id, c.planta_key, c.tarifa_codigo,
               c.tipo_certificado_clave, ${numeroOriginalSql('c')} AS numero_certificado,
               c.formato_datos_snapshot,
               s.tipo_flujo AS servicio_tipo_flujo,
               ${sedeReporteSql('f', 'p')} AS sede_nombre,
               COALESCE(f.sede_direccion_snapshot, p.direccion) AS sede_direccion,
               COALESCE(f.sede_telefono_snapshot, p.telefono) AS sede_telefono,
               COALESCE(f.sede_correo_snapshot, p.correo) AS sede_correo,
               e.key AS empresa_key, e.nombre AS razon_social_emisor,
               e.ruc AS ruc_emisor, e.direccion AS direccion_emisor,
               ef.entorno AS entorno_facturador, ef.credencial_clave,
               f.id AS facturacion_id, f.tipo_comprobante, f.tipo_documento_cliente,
               f.nro_documento, f.nombre_razon_social, f.direccion AS direccion_cliente,
               f.email, f.telefono AS telefono_cliente,
               f.fecha_documento, f.codigo_descuento_snapshot,
               f.moneda_key, f.base_imponible, f.igv, f.importe_total,
               f.condicion_pago, f.fecha_vencimiento, f.medio_pago,
               f.serie AS serie_asignada, f.numero AS numero_asignado,
               op.id AS orden_pago_id, op.formapago_key, op.operacion_id,
               v.placa AS vehiculo_placa, v.categoria AS vehiculo_categoria,
               v.clase AS vehiculo_clase, v.marca AS vehiculo_marca,
               v.modelo AS vehiculo_modelo, v.numero_motor AS vehiculo_motor
        FROM fg_certificado c
        LEFT JOIN fg_tarifa tf
          ON tf.planta_key = c.planta_key
         AND tf.codigo = c.tarifa_codigo
        LEFT JOIN fg_servicio s ON s.id = tf.servicio_id
        JOIN fg_planta p ON p.key = c.planta_key
        JOIN fg_empresa e ON e.key = p.empresa_key
        LEFT JOIN fg_empresa_facturador ef
          ON ef.empresa_key = e.key
         AND ef.proveedor = 'NUBEFACT'
         AND ef.entorno = $2
         AND ef.activo = TRUE
        LEFT JOIN fg_facturacion f ON f.certificado_id = c.id
        LEFT JOIN fg_orden_pago op ON op.certificado_id = c.id
        LEFT JOIN fg_certificado_vehiculo v ON v.certificado_id = c.id
        WHERE c.id = $1
        LIMIT 1
    `, [certificadoId, integrationsConfig.nubefact.environment]);
    if (result.rowCount === 0) {
        const error = new Error('CERTIFICADO_NOT_FOUND');
        error.code = 'CERTIFICADO_NOT_FOUND';
        throw error;
    }
    return result.rows[0];
};

const obtenerDetalle = async (contexto, queryable) => {
    if (!contexto.tarifa_codigo) return null;
    const result = await queryable.query(`
        SELECT od.id AS detalle_id, od.cantidad, od.orden,
               od.codigo_sku_snapshot, od.descripcion_snapshot, od.unidad_snapshot,
               od.afectacion_igv_snapshot, od.codigo_sunat_snapshot,
               t.id AS tarifa_id, t.precio AS precio_tarifa,
               s.id AS servicio_id, s.codigo AS servicio_codigo, s.nombre AS servicio_nombre,
               pf.id AS producto_facturacion_id, pf.codigo_sku AS producto_sku,
               pf.descripcion AS producto_descripcion, pf.unidad AS producto_unidad,
               pf.codigo_clasificacion_sunat AS producto_codigo_sunat,
               pf.tipo_afectacion_igv AS producto_afectacion_igv,
               pf.activo AS producto_activo,
               pf.precio_referencia AS producto_precio_referencia,
               pf.precio_unitario AS producto_precio_unitario,
               pf.requiere_chip AS producto_requiere_chip,
               pf.precio_chip AS producto_precio_chip
        FROM fg_tarifa t
        JOIN fg_servicio s ON s.id = t.servicio_id
        LEFT JOIN fg_operacion_detalle od
          ON od.certificado_id = $3
         AND od.tarifa_id = t.id
        LEFT JOIN fg_producto_facturacion pf
          ON pf.id = COALESCE(od.producto_facturacion_id, t.producto_facturacion_id)
        WHERE t.planta_key = $1
          AND t.codigo = $2
          AND t.activo = TRUE
          AND s.activo = TRUE
        ORDER BY od.id DESC NULLS LAST
        LIMIT 1
    `, [contexto.planta_key, contexto.tarifa_codigo, contexto.certificado_id]);
    if (result.rowCount === 0) return null;
    const detalle = result.rows[0];
    return {
        ...detalle,
        tarifa_precio: tarifasService.resolverPrecioComercial({
            productoFacturacionId: detalle.producto_facturacion_id,
            precioReferencia: detalle.producto_precio_referencia,
            precioUnitario: detalle.producto_precio_unitario,
            precioTarifa: detalle.precio_tarifa
        })
    };
};

const obtenerDetalles = async (contexto, queryable) => {
    if (!contexto.operacion_id) {
        const detalle = await obtenerDetalle(contexto, queryable);
        return detalle ? [detalle] : [];
    }
    const result = await queryable.query(`
        SELECT od.id AS detalle_id, od.tipo_item, od.cantidad, od.orden,
               od.codigo_sku_snapshot, od.descripcion_snapshot, od.unidad_snapshot,
               od.afectacion_igv_snapshot, od.codigo_sunat_snapshot,
               od.valor_unitario, od.precio_unitario,
               od.base_imponible AS detalle_base_imponible,
               od.igv AS detalle_igv,
               od.importe_total AS detalle_importe_total,
               od.precio_unitario AS tarifa_precio,
               pf.id AS producto_facturacion_id, pf.codigo_sku AS producto_sku,
               pf.descripcion AS producto_descripcion, pf.unidad AS producto_unidad,
               pf.codigo_clasificacion_sunat AS producto_codigo_sunat,
               pf.tipo_afectacion_igv AS producto_afectacion_igv,
               pf.activo AS producto_activo,
               pf.requiere_chip AS producto_requiere_chip,
               pf.precio_chip AS producto_precio_chip
        FROM fg_operacion_detalle od
        LEFT JOIN fg_producto_facturacion pf ON pf.id = od.producto_facturacion_id
        WHERE od.operacion_id = $1
        ORDER BY od.orden, od.id
    `, [contexto.operacion_id]);
    return result.rows;
};

const obtenerDescuento = async (certificadoId, queryable) => {
    const result = await queryable.query(`
        SELECT cmp.importe_original, cmp.importe_descuento, cmp.importe_final,
               cmp.estado,
               COALESCE(dc.codigo, CASE WHEN d.id = 17 OR UPPER(BTRIM(d.codigo)) = 'D_CONVENIO_A88137BB742F4157' OR EXISTS (SELECT 1 FROM fg_descuentocliente dcp WHERE dcp.descuento_id = d.id AND UPPER(BTRIM(dcp.codigo)) IN ('CORTESIA_FAREGAS', 'DESCUENTO_TALLER')) THEN 'CORTESIA_FAREGAS' ELSE d.codigo END) AS codigo,
               COALESCE(dc.codigo, CASE WHEN d.id = 17 OR UPPER(BTRIM(d.codigo)) = 'D_CONVENIO_A88137BB742F4157' OR EXISTS (SELECT 1 FROM fg_descuentocliente dcp WHERE dcp.descuento_id = d.id AND UPPER(BTRIM(dcp.codigo)) IN ('CORTESIA_FAREGAS', 'DESCUENTO_TALLER')) THEN 'CORTESIA_FAREGAS' ELSE d.codigo END) AS codigo_autorizacion,
               d.tipo AS descuento_tipo, d.activo AS descuento_activo
        FROM fg_descuentocomprobante cmp
        LEFT JOIN fg_descuentocliente dc ON dc.id = cmp.descuento_cliente_id
        LEFT JOIN fg_descuento d ON d.id = COALESCE(cmp.descuento_id, dc.descuento_id)
        WHERE cmp.certificado_id = $1
          AND cmp.estado IN ('RESERVADO', 'APLICADO')
        ORDER BY cmp.id DESC
        LIMIT 1
    `, [certificadoId]);
    return result.rows[0] || null;
};

const obtenerPagos = async (ordenPagoId, queryable) => {
    if (!ordenPagoId) return [];
    const result = await queryable.query(`
        SELECT p.tipocontado_key, p.tarjeta_key, p.modalidad_tarjeta, p.importe,
               t.nombre AS tarjeta_nombre, COALESCE(p.entidad_bancaria_nombre_snapshot, ef.nombre) AS entidad_nombre
        FROM fg_pago p
        LEFT JOIN tarjeta t ON t.key = p.tarjeta_key
        LEFT JOIN entidadfinanciera ef ON ef.key = p.entidadfinanciera_key AND p.entidad_bancaria_nombre_snapshot IS NULL
        WHERE p.orden_pago_id = $1
          AND p.estado = 'CAN'
        ORDER BY p.id ASC
    `, [ordenPagoId]);
    return result.rows;
};

const obtenerSerie = async (contexto, emisor, queryable) => {
    const { planta_key: plantaKey, tipo_comprobante: tipoComprobante } = contexto;
    if (!['FACTURA', 'BOLETA'].includes(tipoComprobante) || (!emisor && contexto.serie_asignada)) return null;
    try {
        const serie = await correlativosNubefactService.obtenerSeriePrevista({
            plantaKey,
            empresaKey: emisor?.empresaKey || contexto.empresa_key,
            tipoComprobante,
            environment: emisor?.environment || 'PRODUCCION'
        }, queryable);
        return tipoComprobante === 'FACTURA'
            ? { seriefactura: serie.serie, fuente: 'FG_SERIE_COMPROBANTE' }
            : { serieboleta: serie.serie, fuente: 'FG_SERIE_COMPROBANTE' };
    } catch (error) {
        if (emisor || error.statusCode !== 409) throw error;
        const documento = tipoComprobante === 'FACTURA' ? 'factura' : 'boleta';
        return {
            codigo: error.code,
            mensaje: error.code === 'SERIE_COMPROBANTE_NO_CONFIGURADA'
                ? `No existe una serie NubeFact de producción predeterminada para ${documento} en esta sede.`
                : `La serie NubeFact de producción para ${documento} requiere revisión (${error.code}).`
        };
    }
};


exports.obtenerResumenTributarioPorOperacion = async (operacionId, queryable = db) => {
    const r = await queryable.query('SELECT * FROM fg_operacion_comercial WHERE id=$1', [operacionId]);
    if(!r.rowCount) return { estado: 'ERROR', errores: ['OPERACION_NOT_FOUND'] };
    const op = r.rows[0];

    const det = await queryable.query('SELECT * FROM fg_operacion_detalle WHERE operacion_id=$1', [operacionId]);
    const items = det.rows.map((row, i) => ({
        id: i+1,
        orden: i + 1,
        productoFacturacionId: Number(row.producto_facturacion_id),
        codigoInterno: row.codigo_sku_snapshot || null,
        descripcion: row.descripcion_snapshot,
        unidad: row.unidad_snapshot,
        cantidad: Number(row.cantidad),
        precioUnitario: Number(row.precio_unitario),
        valorUnitario: Number(row.valor_unitario),
        descuentoSinIgv: 0,
        baseImponible: Number(row.base_imponible),
        igv: Number(row.igv),
        total: Number(row.importe_total),
        codigoSunat: row.codigo_sunat_snapshot || null,
        afectacionIgv: row.afectacion_igv_snapshot || '10'
    }));

    return {
        estado: 'LISTO',
        errores: [],
        resumenTotales: {
            moneda: op.moneda_key,
            totalGravado: Number(op.base_imponible),
            totalInafecto: 0,
            totalExonerado: 0,
            totalIgv: Number(op.igv),
            totalIsc: 0,
            totalBolsasPlastico: 0,
            totalVenta: Number(op.importe_total),
            totalDescuentos: 0,
            totalAnticipos: 0
        },
        items
    };
};

exports.obtenerResumenTributario = async (certificadoId, queryable = db) => {
    const contextoBase = await obtenerContexto(certificadoId, queryable);
    // La sede conserva su empresa propietaria; el emisor sólo puede cambiar
    // mediante la resolución explícita y cerrada de configuración DEMO.
    const emisor = integrationsConfig.nubefact.enabled
        ? await nubefactConfigService.resolverParaPlanta(contextoBase.planta_key, queryable)
        : null;
    const contexto = emisor ? {
        ...contextoBase,
        empresa_key: emisor.empresaKey,
        ruc_emisor: emisor.rucEmisor,
        razon_social_emisor: emisor.razonSocialEmisor,
        direccion_emisor: emisor.direccionEmisor,
        entorno_facturador: emisor.environment,
        credencial_clave: emisor.credencialClave
    } : { ...contextoBase, credencial_clave: null };
    const [detalles, descuento, pagos, serie] = await Promise.all([
        obtenerDetalles(contexto, queryable),
        obtenerDescuento(certificadoId, queryable),
        obtenerPagos(contexto.orden_pago_id, queryable),
        obtenerSerie(contexto, emisor, queryable)
    ]);
    return construirResumen({ contexto, detalles, descuento, pagos, serie });
};

exports.construirDetallesNubefact = (resumen) => (resumen?.items || []).map(item => ({
    tipo_item: String(item.tipoItem || '').toUpperCase(),
    orden: item.orden,
    producto_facturacion_id: item.productoFacturacionId,
    unidad_snapshot: item.unidad,
    codigo_sku_snapshot: item.codigoInterno,
    codigo_sunat_snapshot: item.codigoSunat,
    descripcion_snapshot: item.descripcion,
    cantidad: item.cantidad,
    valor_unitario: item.valorUnitario,
    precio_unitario: item.precioUnitario,
    descuento: item.descuentoSinIgv,
    base_imponible: item.baseImponible,
    afectacion_igv_snapshot: item.afectacionIgv,
    igv: item.igv,
    importe_total: item.total
}));

exports._private = {
    construirResumen,
    obtenerDetalle,
    mediosPago,
    redondear
};

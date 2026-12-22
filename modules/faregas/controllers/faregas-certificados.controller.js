const service = require('../services/faregas-certificados.service');
const rangosService = require('../services/faregas-correlativos-rangos.service');
const sedeRangosService = require('../services/faregas-correlativos-sede.service');
const { responderErrorCorrelativo } = require('./faregas-certificados-correlativos.controller');
const db = require('../../../config/database');
const auditoriaService = require('../services/faregas-auditoria.service');
const certificadoPdfService = require('../services/faregas-certificado-pdf.service');

const auditarCertificado = (req, detalle) => auditoriaService.registrarEventoCertificado(
    auditoriaService.contextoRequest(req, {
        certificado_id: Number(detalle.certificado_id || req.params?.id),
        ...detalle
    })
);

const auditarConfiguracion = (req, detalle) => auditoriaService.registrarEvento(
    auditoriaService.contextoRequest(req, {
        categoria: 'CONFIGURACION',
        entidad: 'fg_correlativo_certificado',
        ...detalle
    })
);

exports.obtenerTipos = async (req, res) => {
    try {
        const data = await service.obtenerTiposActivos();
        res.json({ ok: true, data });
    } catch (e) {
        console.error(e);
        res.status(500).json({ ok: false, message: 'Error interno del servidor' });
    }
};

exports.obtenerCorrelativos = async (req, res) => {
    try {
        const filters = {
            plantaKey: req.query.plantaKey,
            tipo: req.query.tipo
        };
        const data = await service.obtenerCorrelativos(filters);
        res.json({ ok: true, data });
    } catch (e) {
        console.error(e);
        res.status(500).json({ ok: false, message: 'Error interno del servidor' });
    }
};

exports.obtenerRangoActivo = async (req, res) => {
    try {
        const { plantaKey, tipo } = req.params;
        const data = await service.obtenerRangoActivo(plantaKey, tipo);
        res.json({ ok: true, data });
    } catch (e) {
        if (e.message === 'RANGO_NOT_FOUND') {
            return res.status(404).json({ ok: false, message: 'No existe un rango activo configurado para la planta y tipo de certificado.' });
        }
        console.error(e);
        res.status(500).json({ ok: false, message: 'Error interno del servidor' });
    }
};

exports.crearRango = async (req, res) => {
    try {
        const { plantaKey, tipoCertificadoClave, nroInicio, nroMaximo } = req.body;
        
        if (!plantaKey) return res.status(400).json({ ok: false, message: 'plantaKey es obligatorio' });
        if (!tipoCertificadoClave) return res.status(400).json({ ok: false, message: 'tipoCertificadoClave es obligatorio' });
        if (nroInicio === undefined || nroInicio === null) return res.status(400).json({ ok: false, message: 'nroInicio es obligatorio' });
        if (nroMaximo === undefined || nroMaximo === null) return res.status(400).json({ ok: false, message: 'nroMaximo es obligatorio' });
        
        if (!Number.isInteger(nroInicio) || nroInicio <= 0) return res.status(400).json({ ok: false, message: 'nroInicio debe ser entero > 0' });
        if (!Number.isInteger(nroMaximo)) return res.status(400).json({ ok: false, message: 'nroMaximo debe ser entero' });
        if (nroMaximo < nroInicio) return res.status(400).json({ ok: false, message: 'nroMaximo debe ser mayor o igual a nroInicio' });
        
        const result = await service.crearRango(req.body);
        await auditarConfiguracion(req, {
            evento: 'CORRELATIVO_CERTIFICADO_CREADO',
            entidad_id: Number(result.id),
            mensaje: 'Asignó un nuevo rango de correlativos de certificados.',
            planta_key: plantaKey,
            datos: { tipo: tipoCertificadoClave, nroInicio, nroMaximo }
        });
        res.status(201).json({ ok: true, data: result });
    } catch (e) {
        if (e.message === 'PLANTA_NOT_FOUND') return res.status(404).json({ ok: false, message: 'La planta indicada no existe' });
        if (e.message === 'TARIFA_REQUERIDA') return res.status(400).json({ ok: false, message: 'tarifaCodigo es obligatorio' });
        if (e.message === 'TARIFA_NO_CONFIGURADA') return res.status(400).json({ ok: false, message: 'Tarifa no configurada para la sede actual' });
        if (e.message === 'TIPO_NOT_FOUND') return res.status(404).json({ ok: false, message: 'El tipo de certificado indicado no existe' });
        if (e.message === 'TIPO_INACTIVO') return res.status(400).json({ ok: false, message: 'El tipo de certificado está inactivo' });
        if (e.message === 'RANGO_ACTIVO_EXISTENTE') return res.status(409).json({ ok: false, message: 'Ya existe un rango activo para esta sede y modalidad exacta de certificado.' });
        if (e.message === 'RANGO_SOLAPADO') {
            const sugerencia = e.maxSugerido ? ` El último número registrado a nivel nacional es ${e.maxSugerido}. Sugerencia: iniciar desde ${e.maxSugerido + 1}.` : '';
            return res.status(409).json({ ok: false, message: 'El rango se cruza con otro rango del mismo prefijo.' + sugerencia });
        }
        if (e.message === 'RANGO_DUPLICADO') return res.status(409).json({ ok: false, message: 'Ya existe exactamente el mismo rango histórico (mismo inicio y máximo).' });
        
        console.error(e);
        res.status(500).json({ ok: false, message: 'Error interno del servidor' });
    }
};

exports.cerrarRango = async (req, res) => {
    try {
        const { id } = req.params;
        const result = await service.cerrarRango(id);
        await auditarConfiguracion(req, {
            evento: 'CORRELATIVO_CERTIFICADO_CERRADO',
            entidad_id: Number(id),
            mensaje: 'Cerró un rango de correlativos de certificados.'
        });
        res.json({ ok: true, message: result.message });
    } catch (e) {
        if (e.message === 'RANGO_NOT_FOUND') {
            return res.status(404).json({ ok: false, message: 'El rango indicado no existe' });
        }
        console.error(e);
        res.status(500).json({ ok: false, message: 'Error interno del servidor' });
    }
};

const MENSAJES_RANGO = {
    RANGO_NO_CUMPLE_TAMANO: 'El rango debe tener exactamente 100 números (inicio + 99).',
    RANGO_SE_SOLAPA: 'El rango se solapa con otro rango de la misma familia de certificado.',
    RANGO_REUTILIZA_NUMEROS_USADOS: 'El rango contiene números de certificado ya emitidos.',
    YA_EXISTE_RANGO_ACTIVO: 'La combinación ya tiene un rango activo.',
    RANGO_YA_USADO_NO_EDITABLE: 'El rango ya emitió certificados: ciérrelo y asigne un rango nuevo.',
    NRO_INICIO_INVALIDO: 'El correlativo inicial debe ser un número entero mayor que cero.',
    NRO_MAXIMO_INVALIDO: 'El correlativo final debe ser un número entero mayor o igual al inicial.'
};

const responderErrorRango = (res, error) => {
    const codigo = error.code || error.message;
    const status = error.statusCode || error.status || 400;
    res.status(status).json({
        ok: false,
        codigo,
        message: MENSAJES_RANGO[codigo] || error.message,
        detalles: error.detalles
    });
};

exports.auditarCorrelativos = async (req, res) => {
    try {
        res.json({ ok: true, data: await rangosService.auditar(db) });
    } catch (error) {
        responderErrorRango(res, error);
    }
};

exports.obtenerPlanCorrelativos = async (req, res) => {
    try {
        res.json({ ok: true, data: await rangosService.calcularPlan(db) });
    } catch (error) {
        responderErrorRango(res, error);
    }
};

exports.aplicarPlanCorrelativos = async (req, res) => {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const plan = await rangosService.calcularPlan(client);
        if (!plan.aplicable) {
            return res.status(409).json({
                ok: false,
                codigo: 'PLAN_NO_APLICABLE',
                message: 'El plan tiene inconsistencias: no se aplicó ningún cambio.',
                detalles: { inconsistencias: plan.inconsistencias }
            });
        }
        const resultado = await rangosService.aplicarPlan(client, plan);
        await client.query('COMMIT');
        await auditarConfiguracion(req, {
            evento: 'CORRELATIVOS_NORMALIZADOS',
            entidad_id: null,
            mensaje: `Normalizó ${resultado.aplicados.length} combinación(es) de correlativos.`,
            datos: { pasos: resultado.aplicados }
        });
        res.json({ ok: true, data: resultado });
    } catch (error) {
        await client.query('ROLLBACK');
        responderErrorRango(res, error);
    } finally {
        client.release();
    }
};

exports.sugerirSiguienteRango = async (req, res) => {
    try {
        const data = await rangosService.sugerirSiguienteRango(db, {
            tipo: String(req.query.tipo || '').trim().toUpperCase(),
            planta_key: String(req.query.plantaKey || '').trim(),
            modalidad: rangosService.normalizarModalidad(req.query.modalidad),
            ignorarRangoId: req.query.ignorarRangoId || null
        });
        res.json({ ok: true, data });
    } catch (error) {
        responderErrorRango(res, error);
    }
};

exports.obtenerCatalogoVerificaciones = async (req, res) => {
    try {
        const catalogo = {
            GNV_ANUAL: [
                { codigo: 'a', orden: 1, descripcion: 'El equipo completo instalado en el vehículo está compuesto con los elementos, partes o piezas registradas en la base de datos del sistema de control de carga de GNV.' },
                { codigo: 'b', orden: 2, descripcion: 'El cilindro y el Kit de montaje no han sido alterados ni se encuentran deteriorados por el uso, ni han sido cambiados.' },
                { codigo: 'c', orden: 3, descripcion: 'Cada uno de los componentes están instalados de manera segura, incluyendo las tuberías de alta y baja presión, y que dichos componentes están ubicados en los sitios originales.' },
                { codigo: 'd', orden: 4, descripcion: 'No existan fugas en los empalmes o uniones.' },
                { codigo: 'e', orden: 5, descripcion: 'Los elementos de cierre actúan herméticamente.' },
                { codigo: 'f', orden: 6, descripcion: 'El sistema de combustión a GNV responda a las características originales recomendadas por el fabricante del vehículo, o el Proveedor de Equipos Completos – PEC.' },
                { codigo: 'g', orden: 7, descripcion: 'Los controles ubicados en el tablero del vehículo responden a las exigencias para los cuales fueron montados.' },
                { codigo: 'h', orden: 8, descripcion: 'Las exigencias sobre ventilación en las distintas zonas de instalación no han sido alteradas, y demás exigencias establecidas por la normativa vigente en la materia.' }
            ],
            GLP_ANUAL: [
                { codigo: '1', orden: 1, descripcion: 'El sistema de combustión a GLP (cilindro y kit de conversión) responde a las características originales recomendadas por el fabricante del vehículo y/o el Proveedor de Equipos Completos de Conversión a GLP (PEC-GLP), cumple con la Norma Técnica Peruana NTP 321.115:2003 y su montaje cumple las exigencias sobre ventilación en las distintas zonas de la instalación.' },
                { codigo: '2', orden: 2, descripcion: 'El vaporizador/regulador cuenta con sistema de corte de gas automático, en caso que el motor deje de funcionar.' },
                { codigo: '3', orden: 3, descripcion: 'El tanque de almacenamiento de GLP ha sido fabricado bajo normas ASME Sección VIII y cumple con las normas dictadas para recipientes a presión, asimismo, cuenta con una válvula check en la entrada de gas, un limitador automático de carga al 80% , una válvula de exceso de presión y una válvula de exceso de flujo.' },
                { codigo: '4', orden: 4, descripcion: 'Los accesorios e insumos (mangueras, tuberías y válvulas) utilizados en la instalación han sido certificados para el uso de GLP y están instalados de manera segura.' },
                { codigo: '5', orden: 5, descripcion: 'Los equipos y accesorios utilizados en la modificación para uso de GLP cumplen con la Norma Técnica Peruana NTP 321.115:2003.' },
                { codigo: '6', orden: 6, descripcion: 'No existan fugas en los empalmes o uniones y los elementos de cierre actúan herméticamente.' },
                { codigo: '7', orden: 7, descripcion: 'Los controles ubicados en el tablero del vehículo responden a las exigencias para los cuales fueron montados.' }
            ]
        };
        res.json(catalogo);
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: e.message });
    }
};

// ============================================
// FASE 3: BORRADORES DE CERTIFICADOS
// ============================================

exports.obtenerBorradores = async (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const pageSize = parseInt(req.query.pageSize) || 10;
        const search = String(req.query.search || '').trim();
        const fechaDesde = String(req.query.fechaDesde || '').trim();
        const fechaHasta = String(req.query.fechaHasta || '').trim();
        const estado = String(req.query.estado || '').trim();
        const data = await service.obtenerBorradores(page, pageSize, search, req.user, { fechaDesde, fechaHasta, estado });
        res.status(200).json({ ok: true, ...data });
    } catch (e) {
        if (e.message === 'FECHA_INVALIDA') return res.status(400).json({ ok: false, message: 'La fecha indicada no es válida.' });
        if (e.message === 'RANGO_FECHAS_INCOMPLETO') return res.status(400).json({ ok: false, message: 'Debe indicar las fechas Desde y Hasta.' });
        if (e.message === 'RANGO_FECHAS_INVALIDO') return res.status(400).json({ ok: false, message: 'La fecha Desde no puede ser posterior a la fecha Hasta.' });
        res.status(500).json({ ok: false, message: e.message });
    }
};

exports.crearBorrador = async (req, res) => {
    try {
        const { tarifaCodigo, clienteId, observaciones } = req.body;
        if (!tarifaCodigo) return res.status(400).json({ ok: false, message: 'tarifaCodigo es obligatorio' });
        
        const data = await service.crearBorrador(req.body, req.user);
        await auditarCertificado(req, {
            certificado_id: data.id,
            evento: 'BORRADOR_CREADO',
            mensaje: 'Se creó un nuevo borrador de certificado.',
            paso: data.pasoActual,
            datos: { tarifaCodigo: req.body.tarifaCodigo }
        });
        res.status(201).json({ ok: true, data });
    } catch (e) {
        if (e.message === 'TARIFA_REQUERIDA') return res.status(400).json({ ok: false, message: 'tarifaCodigo es obligatorio' });
        if (e.message === 'TARIFA_NO_CONFIGURADA') return res.status(400).json({ ok: false, message: 'Tarifa no configurada para la sede actual' });
        if (e.message === 'SERVICIO_NO_CERTIFICACION') return res.status(409).json({ ok: false, message: 'El servicio seleccionado no pertenece al flujo de certificación.' });
        if (e.message === 'TIPO_NOT_FOUND') return res.status(404).json({ ok: false, message: 'El tipo de certificado indicado no existe' });
        if (e.message === 'TIPO_INACTIVO') return res.status(400).json({ ok: false, message: 'El tipo de certificado está inactivo' });
        if (e.message === 'CLIENTE_NOT_FOUND') return res.status(404).json({ ok: false, message: 'El cliente indicado no existe' });
        if (e.message === 'CLIENTE_INACTIVO') return res.status(400).json({ ok: false, message: 'El cliente está inactivo' });
        if (e.message === 'NOMBRE_TALLER_REQUERIDO') return res.status(400).json({ ok: false, codigo: e.message, message: 'El nombre del taller es obligatorio.' });
        if (e.message === 'NOMBRE_TALLER_INVALIDO') return res.status(400).json({ ok: false, codigo: e.message, message: 'Ingrese un nombre de taller válido.' });
        if (e.code === 'GNV_NO_HABILITADO_EN_SEDE' || e.message === 'GNV_NO_HABILITADO_EN_SEDE') return res.status(409).json({
            ok: false,
            codigo: 'GNV_NO_HABILITADO_EN_SEDE',
            message: 'La sede activa no está habilitada para certificados GNV.'
        });
        if (e.message === 'CONFIGURACION_CHIP_INCOMPLETA') return res.status(409).json({
            ok: false,
            codigo: 'CONFIGURACION_CHIP_INCOMPLETA',
            message: 'El serial del chip se escaneará después. Antes de continuar, configure el producto fiscal que se usará para facturar este tipo de chip en la sede actual.',
            detalles: e.detalles || null
        });
        
        console.error(e);
        res.status(500).json({ ok: false, message: 'Error interno del servidor' });
    }
};

exports.obtenerBorradorCompleto = async (req, res) => {
    try {
        const { id } = req.params;
        const data = await service.obtenerBorradorCompleto(id, req.user);
        res.status(200).json({ ok: true, data });
    } catch (e) {
        if (e.message === 'CERTIFICADO_NOT_FOUND') return res.status(404).json({ ok: false, message: 'El certificado indicado no existe' });
        if (e.message === 'PLANTA_NO_AUTORIZADA') return res.status(403).json({ ok: false, message: 'No tiene acceso a la planta de este certificado.' });
        
        console.error(e);
        res.status(500).json({ ok: false, message: 'Error interno del servidor' });
    }
};

const responderErrorChip = (res, error) => {
    const mensajes = {
        CERTIFICADO_NO_REQUIERE_CHIP: 'El producto fiscal de este certificado no requiere chip.',
        CERTIFICADO_NO_EDITABLE: 'El certificado ya no se puede editar.',
        NUMERO_CHIP_INVALIDO: 'El código del chip no tiene un formato válido.',
        CHIP_NO_ENCONTRADO: 'El chip no existe en el inventario.',
        CHIP_TIPO_INVALIDO: 'El chip no corresponde al tipo configurado para este certificado.',
        CHIP_OTRA_SEDE: 'El chip pertenece a otra sede.',
        CHIP_NO_DISPONIBLE: 'El chip no se encuentra disponible.',
        CHIP_ASIGNADO_OTRO_CERTIFICADO: 'El chip ya fue seleccionado por otro certificado.',
        CHIP_YA_CONSUMIDO: 'El chip asociado ya fue consumido y no puede reemplazarse.'
    };
    if (error.message === 'CERTIFICADO_NOT_FOUND') return res.status(404).json({ ok: false, message: 'Certificado no encontrado.' });
    if (error.message === 'PLANTA_NO_AUTORIZADA') return res.status(403).json({ ok: false, message: 'No tiene acceso a esta sede.' });
    const status = ['CHIP_NO_DISPONIBLE', 'CHIP_ASIGNADO_OTRO_CERTIFICADO', 'CHIP_YA_CONSUMIDO', 'CERTIFICADO_NO_EDITABLE'].includes(error.message) ? 409 : 400;
    return res.status(status).json({ ok: false, codigo: error.message, message: mensajes[error.message] || error.message });
};

exports.obtenerChipBorrador = async (req, res) => {
    try {
        res.json({ ok: true, data: await service.obtenerChipBorrador(req.params.id, req.user) });
    } catch (error) {
        responderErrorChip(res, error);
    }
};

exports.seleccionarChipBorrador = async (req, res) => {
    try {
        res.json({ ok: true, data: await service.seleccionarChipBorrador(req.params.id, req.body.numeroChip, req.user) });
    } catch (error) {
        responderErrorChip(res, error);
    }
};

exports.actualizarBorrador = async (req, res) => {
    try {
        const { id } = req.params;
        await service.actualizarBorrador(id, req.body, req.user);
        await auditarCertificado(req, {
            evento: 'DATOS_INICIALES_GUARDADOS',
            mensaje: 'Se actualizaron los datos iniciales del borrador.',
            datos: { camposActualizados: Object.keys(req.body || {}).filter((campo) => !['observaciones'].includes(campo)) }
        });
        res.status(200).json({ ok: true, message: 'Borrador actualizado correctamente' });
    } catch (e) {
        if (e.message === 'CERTIFICADO_NOT_FOUND') return res.status(404).json({ ok: false, message: 'El certificado indicado no existe' });
        if (e.message === 'PLANTA_NO_AUTORIZADA') return res.status(403).json({ ok: false, message: 'No tiene acceso a la planta de este certificado.' });
        if (e.message === 'CERTIFICADO_NO_EDITABLE') return res.status(409).json({ ok: false, message: 'El certificado ya no se encuentra en estado BORRADOR.' });
        if (e.message === 'CONFIGURACION_CHIP_INCOMPLETA') return res.status(409).json({
            ok: false, codigo: e.message, detalles: e.detalles,
            message: 'La tarifa requiere un producto físico, un producto fiscal válido y un precio de chip.'
        });
        if (e.message === 'CORRELATIVO_YA_RESERVADO') return res.status(409).json({
            ok: false, codigo: e.message, message: 'El borrador ya tiene un correlativo reservado.'
        });
        if (e.message === 'DATOS_PREVIOS_NO_EDITABLES') return res.status(409).json({ ok: false, message: 'No se pueden modificar servicio o datos técnicos después de confirmar el pago o la facturación.' });
        if (e.message === 'TARIFA_REQUERIDA') return res.status(400).json({ ok: false, message: 'tarifaCodigo es obligatorio' });
        if (e.message === 'TARIFA_NO_CONFIGURADA') return res.status(400).json({ ok: false, message: 'Tarifa no configurada para la sede actual' });
        if (e.message === 'SERVICIO_NO_CERTIFICACION') return res.status(409).json({ ok: false, message: 'El servicio seleccionado no pertenece al flujo de certificación.' });
        if (e.message === 'TIPO_NOT_FOUND') return res.status(404).json({ ok: false, message: 'El tipo de certificado indicado no existe' });
        if (e.message === 'TIPO_INACTIVO') return res.status(400).json({ ok: false, message: 'El tipo de certificado está inactivo' });
        
        console.error(e);
        res.status(500).json({ ok: false, message: 'Error interno del servidor' });
    }
};

exports.guardarVehiculoBorrador = async (req, res) => {
    try {
        const { id } = req.params;
        await service.guardarVehiculoBorrador(id, req.body, req.user);
        await auditarCertificado(req, {
            evento: 'VEHICULO_GUARDADO',
            mensaje: 'Se guardaron los datos técnicos del vehículo.',
            paso: 'VEHICULO_Y_DATOS_TECNICOS'
        });
        res.status(200).json({ ok: true, message: 'Snapshot vehicular guardado correctamente' });
    } catch (e) {
        if (e.message === 'CERTIFICADO_NOT_FOUND') return res.status(404).json({ ok: false, message: 'El certificado indicado no existe' });
        if (e.message === 'PLANTA_NO_AUTORIZADA') return res.status(403).json({ ok: false, message: 'No tiene acceso a la planta de este certificado.' });
        if (e.message === 'CERTIFICADO_NO_EDITABLE') return res.status(409).json({ ok: false, message: 'El certificado ya no se encuentra en estado BORRADOR.' });
        if (e.message === 'DATOS_PREVIOS_NO_EDITABLES') return res.status(409).json({ ok: false, message: 'Los datos técnicos ya no se pueden modificar porque la facturación del certificado ya fue iniciada.' });
        if (e.message === 'GLP_INICIAL_COMBUSTIBLE_INVALIDO' || e.code === 'GLP_INICIAL_COMBUSTIBLE_INVALIDO') {
            return res.status(400).json({
                ok: false,
                code: 'GLP_INICIAL_COMBUSTIBLE_INVALIDO',
                message: 'Para GLP INICIAL solo se aceptan GASOLINA o DIESEL como combustible original.'
            });
        }
        
        console.error(e);
        res.status(500).json({ ok: false, message: 'Error interno del servidor' });
    }
};

exports.confirmarVehiculoBorrador = async (req, res) => {
    try {
        const { id } = req.params;
        const resultado = await service.guardarVehiculoBorrador(id, req.body, req.user, {
            sincronizarMaestro: true
        });
        await auditarCertificado(req, {
            evento: 'VEHICULO_MAESTRO_SINCRONIZADO',
            mensaje: 'Se confirmó el snapshot técnico y se sincronizó el maestro vehicular.',
            paso: 'VEHICULO_Y_DATOS_TECNICOS'
        });
        res.status(200).json({
            ok: true,
            message: 'Snapshot y maestro vehicular guardados correctamente',
            data: { maestro: resultado.maestro }
        });
    } catch (e) {
        if (e.message === 'CERTIFICADO_NOT_FOUND') return res.status(404).json({ ok: false, message: 'El certificado indicado no existe' });
        if (e.message === 'PLANTA_NO_AUTORIZADA') return res.status(403).json({ ok: false, message: 'No tiene acceso a la planta de este certificado.' });
        if (e.message === 'CERTIFICADO_NO_EDITABLE') return res.status(409).json({ ok: false, message: 'El certificado ya no se encuentra en estado BORRADOR.' });
        if (e.message === 'DATOS_PREVIOS_NO_EDITABLES') return res.status(409).json({ ok: false, message: 'Los datos técnicos ya no se pueden modificar porque la facturación del certificado ya fue iniciada.' });
        if (e.message === 'ANIO_MODELO_MAYOR_QUE_FABRICACION') return res.status(400).json({ ok: false, message: 'El Año Modelo no puede ser mayor que el Año de Fabricación.' });
        if (e.message === 'VEHICULO_MAESTRO_INCOMPLETO') return res.status(400).json({ ok: false, message: 'Complete y valide los datos técnicos obligatorios antes de confirmar el maestro vehicular.' });
        if (e.message === 'GLP_INICIAL_COMBUSTIBLE_INVALIDO' || e.code === 'GLP_INICIAL_COMBUSTIBLE_INVALIDO') {
            return res.status(400).json({
                ok: false,
                code: 'GLP_INICIAL_COMBUSTIBLE_INVALIDO',
                message: 'Para GLP INICIAL solo se aceptan GASOLINA o DIESEL como combustible original.'
            });
        }

        console.error(e);
        res.status(500).json({ ok: false, message: 'Error interno del servidor' });
    }
};

exports.agregarTitular = async (req, res) => {
    try {
        const { id } = req.params;
        const { nombreRazonSocial, orden } = req.body;
        if (!nombreRazonSocial) return res.status(400).json({ ok: false, message: 'nombreRazonSocial es obligatorio' });
        if (orden === undefined || orden === null || !Number.isInteger(orden) || orden <= 0) return res.status(400).json({ ok: false, message: 'orden debe ser entero > 0' });

        const titularId = await service.agregarTitular(id, req.body, req.user);
        await auditarCertificado(req, {
            evento: 'TITULAR_AGREGADO',
            mensaje: 'Se agregó un titular al certificado.',
            entidad: 'fg_certificado_titular',
            entidad_id: titularId,
            datos: { orden }
        });
        res.status(201).json({ ok: true, data: { id: titularId } });
    } catch (e) {
        if (e.message === 'CERTIFICADO_NOT_FOUND') return res.status(404).json({ ok: false, message: 'El certificado indicado no existe' });
        if (e.message === 'PLANTA_NO_AUTORIZADA') return res.status(403).json({ ok: false, message: 'No tiene acceso a la planta de este certificado.' });
        if (e.message === 'CERTIFICADO_NO_EDITABLE') return res.status(409).json({ ok: false, message: 'El certificado ya no se encuentra en estado BORRADOR.' });
        if (e.message === 'CLIENTE_NOT_FOUND') return res.status(404).json({ ok: false, message: 'El cliente indicado no existe' });
        if (e.message === 'TITULAR_DATOS_INCOMPLETOS') return res.status(400).json({
            ok: false,
            codigo: e.message,
            message: 'Registre un DNI válido de 8 dígitos o un RUC válido de 11 dígitos, además del nombre o razón social del titular.',
            detalles: e.detalles
        });
        if (e.message === 'ORDEN_TITULAR_DUPLICADO') return res.status(409).json({ ok: false, message: 'Ya existe un titular con ese orden en el certificado.' });
        
        console.error(e);
        res.status(500).json({ ok: false, message: 'Error interno del servidor' });
    }
};

exports.actualizarTitular = async (req, res) => {
    try {
        const { id, titularId } = req.params;
        await service.actualizarTitular(id, titularId, req.body, req.user);
        await auditarCertificado(req, {
            evento: 'TITULAR_ACTUALIZADO',
            mensaje: 'Se actualizó un titular del certificado.',
            entidad: 'fg_certificado_titular',
            entidad_id: Number(titularId)
        });
        res.status(200).json({ ok: true, message: 'Titular actualizado correctamente' });
    } catch (e) {
        if (e.message === 'CERTIFICADO_NOT_FOUND') return res.status(404).json({ ok: false, message: 'El certificado indicado no existe' });
        if (e.message === 'TITULAR_NOT_FOUND') return res.status(404).json({ ok: false, message: 'El titular indicado no existe' });
        if (e.message === 'PLANTA_NO_AUTORIZADA') return res.status(403).json({ ok: false, message: 'No tiene acceso a la planta de este certificado.' });
        if (e.message === 'CERTIFICADO_NO_EDITABLE') return res.status(409).json({ ok: false, message: 'El certificado ya no se encuentra en estado BORRADOR.' });
        if (e.message === 'CLIENTE_NOT_FOUND') return res.status(404).json({ ok: false, message: 'El cliente indicado no existe' });
        if (e.message === 'TITULAR_DATOS_INCOMPLETOS') return res.status(400).json({
            ok: false,
            codigo: e.message,
            message: 'Registre un DNI válido de 8 dígitos o un RUC válido de 11 dígitos, además del nombre o razón social del titular.',
            detalles: e.detalles
        });
        if (e.message === 'ORDEN_TITULAR_DUPLICADO') return res.status(409).json({ ok: false, message: 'Ya existe un titular con ese orden en el certificado.' });
        
        console.error(e);
        res.status(500).json({ ok: false, message: 'Error interno del servidor' });
    }
};

exports.eliminarTitular = async (req, res) => {
    try {
        const { id, titularId } = req.params;
        await service.eliminarTitular(id, titularId, req.user);
        await auditarCertificado(req, {
            evento: 'TITULAR_ELIMINADO',
            mensaje: 'Se eliminó un titular del certificado.',
            entidad: 'fg_certificado_titular',
            entidad_id: Number(titularId)
        });
        res.status(200).json({ ok: true, message: 'Titular eliminado correctamente' });
    } catch (e) {
        if (e.message === 'CERTIFICADO_NOT_FOUND') return res.status(404).json({ ok: false, message: 'El certificado indicado no existe' });
        if (e.message === 'TITULAR_NOT_FOUND') return res.status(404).json({ ok: false, message: 'El titular indicado no existe' });
        if (e.message === 'PLANTA_NO_AUTORIZADA') return res.status(403).json({ ok: false, message: 'No tiene acceso a la planta de este certificado.' });
        if (e.message === 'CERTIFICADO_NO_EDITABLE') return res.status(409).json({ ok: false, message: 'El certificado ya no se encuentra en estado BORRADOR.' });
        
        console.error(e);
        res.status(500).json({ ok: false, message: 'Error interno del servidor' });
    }
};

// ============================================
// FASE 4: DATOS ESPECÍFICOS DE CERTIFICADOS
// ============================================

// GNV
exports.guardarGNV = async (req, res) => {
    try {
        const userContext = { username: req.user.username, perfil_id: req.user.perfil_id };
        await service.guardarGNV(req.params.id, req.body, userContext);
        await auditarCertificado(req, { evento: 'DATOS_GNV_GUARDADOS', mensaje: 'Se guardó la información específica GNV.' });
        res.json({ ok: true, message: 'Datos GNV guardados correctamente' });
    } catch (error) {
        console.error('Error en guardarGNV:', error);
        if (error.code === 'GNV_NO_HABILITADO_EN_SEDE' || error.message === 'GNV_NO_HABILITADO_EN_SEDE') {
            return res.status(409).json({
                ok: false,
                codigo: 'GNV_NO_HABILITADO_EN_SEDE',
                message: 'La sede del certificado no está habilitada para certificados GNV.'
            });
        }
        if (error.code === 'GNV_COMBUSTIBLE_SIN_CAMBIO' || error.message === 'GNV_COMBUSTIBLE_SIN_CAMBIO') {
            return res.status(400).json({
                ok: false,
                codigo: 'GNV_COMBUSTIBLE_SIN_CAMBIO',
                message: 'El combustible después de la conversión debe ser diferente al combustible original.'
            });
        }
        if (error.code === 'GNV_PESO_NETO_SIN_CAMBIO' || error.message === 'GNV_PESO_NETO_SIN_CAMBIO') {
            return res.status(400).json({
                ok: false,
                codigo: 'GNV_PESO_NETO_SIN_CAMBIO',
                message: 'El peso neto después de la conversión debe ser diferente al peso original.'
            });
        }
        res.status(400).json({ ok: false, message: error.message });
    }
};

exports.guardarGNVComponentes = async (req, res) => {
    try {
        const userContext = { username: req.user.username, perfil_id: req.user.perfil_id };
        await service.guardarGNVComponentes(req.params.id, req.body.componentes, userContext);
        await auditarCertificado(req, {
            evento: 'COMPONENTES_GNV_GUARDADOS',
            mensaje: 'Se guardaron los componentes GNV.',
            datos: { cantidad: Array.isArray(req.body.componentes) ? req.body.componentes.length : 0 }
        });
        res.json({ ok: true, message: 'Componentes GNV guardados' });
    } catch (error) {
        console.error('Error en guardarGNVComponentes:', error);
        res.status(400).json({ ok: false, message: error.message });
    }
};

exports.actualizarRango = async (req, res) => {
    try {
        const id = Number(req.params.id);
        const nroInicio = Number(req.body.nroInicio);
        const nroMaximo = Number(req.body.nroMaximo);
        if (!Number.isSafeInteger(id) || id <= 0) {
            return res.status(400).json({ ok: false, message: 'El rango indicado es inválido' });
        }
        if (!Number.isSafeInteger(nroInicio) || nroInicio <= 0
            || !Number.isSafeInteger(nroMaximo) || nroMaximo < nroInicio) {
            return res.status(400).json({ ok: false, message: 'El inicio y fin del rango deben ser enteros válidos' });
        }

        const result = await service.actualizarRango(id, { nroInicio, nroMaximo });
        await auditarConfiguracion(req, {
            evento: 'CORRELATIVO_CERTIFICADO_ACTUALIZADO',
            entidad_id: id,
            mensaje: 'Actualizó el rango de correlativos de certificados.',
            datos: { nroInicio, nroMaximo }
        });
        res.json({ ok: true, data: result });
    } catch (error) {
        if (error.message === 'RANGO_NOT_FOUND') {
            return res.status(404).json({ ok: false, message: 'El rango indicado no existe' });
        }
        if (error.message === 'RANGO_CERRADO_NO_EDITABLE') {
            return res.status(409).json({ ok: false, message: 'Un rango cerrado no puede editarse' });
        }
        if (error.message === 'RANGO_INICIO_NO_EDITABLE') {
            return res.status(409).json({ ok: false, message: 'El correlativo inicial no puede cambiar porque el rango ya fue utilizado' });
        }
        if (error.message === 'RANGO_MAXIMO_MENOR_ACTUAL') {
            return res.status(409).json({ ok: false, message: 'El correlativo final no puede ser menor que el número actual' });
        }
        if (error.message === 'RANGO_SOLAPADO') {
            return res.status(409).json({ ok: false, message: 'El nuevo rango se cruza con otro rango del mismo prefijo' });
        }
        if (error.message === 'RANGO_DUPLICADO') {
            return res.status(409).json({ ok: false, message: 'Ya existe el mismo rango para esta combinación' });
        }
        if (error.message === 'RANGO_INVALIDO') {
            return res.status(400).json({ ok: false, message: 'El rango indicado es inválido' });
        }
        console.error(error);
        res.status(500).json({ ok: false, message: 'Error interno del servidor' });
    }
};

exports.actualizarPasoBorrador = async (req, res) => {
    try {
        const data = await service.actualizarPasoBorrador(req.params.id, req.body.pasoActual, req.user);
        await auditarCertificado(req, {
            evento: 'PASO_ACTUALIZADO',
            mensaje: `El borrador avanzó al paso ${req.body.pasoActual}.`,
            paso: req.body.pasoActual,
            datos: { pasoActual: req.body.pasoActual }
        });
        res.status(200).json({ ok: true, data });
    } catch (e) {
        if (e.message === 'CERTIFICADO_NOT_FOUND') return res.status(404).json({ ok: false, message: 'El certificado indicado no existe' });
        if (e.message === 'PLANTA_NO_AUTORIZADA') return res.status(403).json({ ok: false, message: 'No tiene acceso a la planta de este certificado.' });
        if (e.message === 'CERTIFICADO_NO_EDITABLE') return res.status(409).json({ ok: false, message: 'El certificado ya no se encuentra en estado BORRADOR.' });
        if (e.message === 'DATOS_PREVIOS_NO_EDITABLES') return res.status(409).json({ ok: false, message: 'Los datos técnicos ya no son editables después de confirmar el pago o la facturación.' });
        if (e.message === 'PASO_INVALIDO') return res.status(400).json({ ok: false, message: 'El paso indicado no es válido.' });
        if (e.message === 'TRANSICION_PASO_INVALIDA') return res.status(409).json({ ok: false, message: 'No se puede omitir un paso sin guardar el anterior.' });
        console.error(e);
        res.status(500).json({ ok: false, message: 'Error interno del servidor' });
    }
};

exports.anularBorrador = async (req, res) => {
    try {
        const data = await service.anularBorrador(req.params.id, req.user);
        await auditarCertificado(req, {
            evento: 'CERTIFICADO_ANULADO',
            mensaje: 'El borrador fue anulado sin eliminar su información relacionada.',
            paso: data.pasoActual,
            datos: { numeroCertificado: data.numeroCertificado }
        });
        res.status(200).json({ ok: true, data });
    } catch (e) {
        if (e.message === 'CERTIFICADO_NOT_FOUND') return res.status(404).json({ ok: false, message: 'El certificado indicado no existe.' });
        if (e.message === 'PLANTA_NO_AUTORIZADA') return res.status(403).json({ ok: false, message: 'No tiene acceso a la planta de este certificado.' });
        if (e.message === 'CERTIFICADO_NO_EDITABLE') return res.status(409).json({ ok: false, message: 'Solo se puede anular un certificado en estado BORRADOR.' });
        if (e.message === 'NO_ANULABLE_EN_ESTE_PASO') return res.status(409).json({ ok: false, message: 'El certificado ya no puede anularse desde el paso actual.' });
        if (e.message === 'FACTURACION_YA_INICIADA') return res.status(409).json({ ok: false, message: 'No se puede anular porque la facturación ya fue iniciada.' });
        console.error('Error en anularBorrador:', e);
        res.status(500).json({ ok: false, message: 'Error interno del servidor.' });
    }
};

exports.guardarGNVVerificaciones = async (req, res) => {
    try {
        const userContext = { username: req.user.username, perfil_id: req.user.perfil_id };
        await service.guardarGNVVerificaciones(req.params.id, req.body.verificaciones, userContext);
        await auditarCertificado(req, {
            evento: 'VERIFICACIONES_GNV_GUARDADAS',
            mensaje: 'Se guardaron las verificaciones GNV.',
            datos: { cantidad: Array.isArray(req.body.verificaciones) ? req.body.verificaciones.length : 0 }
        });
        res.json({ ok: true, message: 'Verificaciones GNV guardadas' });
    } catch (error) {
        console.error('Error en guardarGNVVerificaciones:', error);
        res.status(400).json({ ok: false, message: error.message });
    }
};

exports.obtenerGNV = async (req, res) => {
    try {
        const userContext = { username: req.user.username, perfil_id: req.user.perfil_id };
        const data = await service.obtenerGNV(req.params.id, userContext);
        res.json({ ok: true, data });
    } catch (error) {
        console.error('Error en obtenerGNV:', error);
        res.status(400).json({ ok: false, message: error.message });
    }
};

// GLP
exports.guardarGLP = async (req, res) => {
    try {
        const userContext = { username: req.user.username, perfil_id: req.user.perfil_id };
        await service.guardarGLP(req.params.id, req.body, userContext);
        await auditarCertificado(req, { evento: 'DATOS_GLP_GUARDADOS', mensaje: 'Se guardó la información específica GLP.' });
        res.json({ ok: true, message: 'Datos GLP guardados' });
    } catch (error) {
        console.error('Error en guardarGLP:', error);
        if (error.code === 'GLP_COMBUSTIBLE_SIN_CAMBIO' || error.message === 'GLP_COMBUSTIBLE_SIN_CAMBIO') {
            return res.status(400).json({
                ok: false,
                codigo: 'GLP_COMBUSTIBLE_SIN_CAMBIO',
                message: 'El combustible original debe ser diferente a BI-COMBUSTIBLE GLP, que es el resultado de la conversión.'
            });
        }
        if (error.code === 'GLP_INICIAL_COMBUSTIBLE_INVALIDO' || error.message === 'GLP_INICIAL_COMBUSTIBLE_INVALIDO') {
            return res.status(400).json({
                ok: false,
                code: 'GLP_INICIAL_COMBUSTIBLE_INVALIDO',
                codigo: 'GLP_INICIAL_COMBUSTIBLE_INVALIDO',
                message: 'Para GLP INICIAL solo se aceptan GASOLINA o DIESEL como combustible original.'
            });
        }
        res.status(400).json({ ok: false, message: error.message });
    }
};

exports.guardarGLPComponentes = async (req, res) => {
    try {
        const userContext = { username: req.user.username, perfil_id: req.user.perfil_id };
        await service.guardarGLPComponentes(req.params.id, req.body.componentes, userContext);
        await auditarCertificado(req, {
            evento: 'COMPONENTES_GLP_GUARDADOS',
            mensaje: 'Se guardaron los componentes GLP.',
            datos: { cantidad: Array.isArray(req.body.componentes) ? req.body.componentes.length : 0 }
        });
        res.json({ ok: true, message: 'Componentes GLP guardados' });
    } catch (error) {
        console.error('Error en guardarGLPComponentes:', error);
        res.status(400).json({ ok: false, message: error.message });
    }
};

exports.guardarGLPVerificaciones = async (req, res) => {
    try {
        const userContext = { username: req.user.username, perfil_id: req.user.perfil_id };
        await service.guardarGLPVerificaciones(req.params.id, req.body.verificaciones, userContext);
        await auditarCertificado(req, {
            evento: 'VERIFICACIONES_GLP_GUARDADAS',
            mensaje: 'Se guardaron las verificaciones GLP.',
            datos: { cantidad: Array.isArray(req.body.verificaciones) ? req.body.verificaciones.length : 0 }
        });
        res.json({ ok: true, message: 'Verificaciones GLP guardadas' });
    } catch (error) {
        console.error('Error en guardarGLPVerificaciones:', error);
        res.status(400).json({ ok: false, message: error.message });
    }
};

exports.obtenerGLP = async (req, res) => {
    try {
        const userContext = { username: req.user.username, perfil_id: req.user.perfil_id };
        const data = await service.obtenerGLP(req.params.id, userContext);
        res.json({ ok: true, data });
    } catch (error) {
        console.error('Error en obtenerGLP:', error);
        res.status(400).json({ ok: false, message: error.message });
    }
};

// CONFORMIDAD
exports.guardarConformidad = async (req, res) => {
    try {
        const userContext = { username: req.user.username, perfil_id: req.user.perfil_id };
        await service.guardarConformidad(req.params.id, req.body, userContext);
        await auditarCertificado(req, { evento: 'CONFORMIDAD_GUARDADA', mensaje: 'Se guardaron los datos de conformidad.' });
        res.json({ ok: true, message: 'Datos Conformidad guardados' });
    } catch (error) {
        console.error('Error en guardarConformidad:', error);
        res.status(400).json({ ok: false, message: error.message });
    }
};

exports.obtenerConformidad = async (req, res) => {
    try {
        const userContext = { username: req.user.username, perfil_id: req.user.perfil_id };
        const data = await service.obtenerConformidad(req.params.id, userContext);
        res.json({ ok: true, data });
    } catch (error) {
        console.error('Error en obtenerConformidad:', error);
        res.status(400).json({ ok: false, message: error.message });
    }
};

// TALLERES
exports.obtenerTalleresActivos = async (req, res) => {
    try {
        const data = await service.obtenerTalleresActivos();
        res.json({ ok: true, data });
    } catch (error) {
        console.error('Error en obtenerTalleresActivos:', error);
        res.status(400).json({ ok: false, message: error.message });
    }
};


exports.validarEmision = async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        const result = await service.validarEmision(id, req.user);
        await auditarCertificado(req, {
            certificado_id: id,
            evento: 'EMISION_VALIDADA',
            exitoso: result?.valido !== false,
            mensaje: result?.valido === false ? 'El certificado presenta observaciones para emitir.' : 'El certificado fue validado para emisión.',
            datos: { valido: result?.valido !== false }
        });
        res.json({ ok: true, data: result });
    } catch (error) {
        if (error.code === 'BORRADOR_VENCIDO') {
            return res.status(409).json({ ok: false, codigo: error.code, message: error.message });
        }
        if (error.message === 'CERTIFICADO_NOT_FOUND' || error.message === 'PLANTA_NO_AUTORIZADA') {
            return res.status(403).json({ ok: false, message: 'No autorizado o no encontrado' });
        }
        res.status(500).json({ ok: false, message: error.message });
    }
};

exports.emitir = async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        const result = await service.emitirCertificado(id, req.user);
        if (result?.numeroAsignado) {
            await auditarCertificado(req, {
                certificado_id: id,
                evento: 'CERTIFICADO_NUMERO_ASIGNADO',
                mensaje: 'Se asignó el número definitivo al certificado durante la emisión.',
                datos: { numeroCertificado: result.numero_certificado }
            });
        }
        await auditarCertificado(req, {
            certificado_id: id,
            evento: 'CERTIFICADO_EMITIDO',
            mensaje: 'Se emitió el certificado y se asignó su número definitivo.',
            datos: { numeroCertificado: result?.numeroCertificado || result?.numero_certificado || null }
        });
        res.json({ ok: true, data: result });
    } catch (error) {
        if (error.code === 'BORRADOR_VENCIDO') {
            return res.status(409).json({ ok: false, codigo: error.code, message: error.message });
        }
        if (error.code === 'ESQUELA_EMISION_DEDICADA') {
            return res.status(409).json({ ok: false, codigo: error.code,
                message: require('../services/faregas-certificado-esquela.service').MENSAJES.ESQUELA_EMISION_DEDICADA });
        }
        if (error.message === 'CERTIFICADO_NOT_FOUND' || error.message === 'PLANTA_NO_AUTORIZADA') {
            return res.status(403).json({ ok: false, message: 'No autorizado o no encontrado' });
        }
        if (['NO_VALIDO_PARA_EMISION', 'NO_EXISTE_RANGO_ACTIVO', 'RANGO_AGOTADO', 'FORMATO_NUMERO_NO_CONFIGURADO'].includes(error.message)) {
            return res.status(400).json({ ok: false, codigo: error.message, message: error.message });
        }
        if (error.esCorrelativo) return responderErrorCorrelativo(res, error);
        // Sede sin correlativos en el inventario por sede. Se devuelve el texto
        // acordado en lugar del código, para que el operador sepa qué hacer.
        if (error.code === 'SEDE_SIN_CORRELATIVOS' || error.message === 'SEDE_SIN_CORRELATIVOS') {
            return res.status(409).json({
                ok: false,
                codigo: 'SEDE_SIN_CORRELATIVOS',
                message: error.detalles?.mensaje
                    || sedeRangosService.MENSAJES.SEDE_SIN_CORRELATIVOS
            });
        }
        res.status(500).json({ ok: false, message: error.message });
    }
};

exports.obtenerPrevisualizacion = async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        const result = await service.obtenerPrevisualizacion(id, req.user);
        await auditarCertificado(req, {
            certificado_id: id,
            evento: 'PREVISUALIZACION_CONSULTADA',
            mensaje: 'Se consultó la previsualización del certificado.'
        });
        res.json({ ok: true, data: result });
    } catch (error) {
        if (['NO_EXISTE_RANGO_ACTIVO', 'RANGO_AGOTADO', 'FORMATO_NUMERO_NO_CONFIGURADO'].includes(error.message)) {
            return res.status(400).json({ ok: false, codigo: error.message, message: error.message });
        }
        if (error.message === 'FORMATO_PREVIEW_PENDIENTE') {
            return res.status(400).json({
                ok: false,
                codigo: 'FORMATO_PREVIEW_PENDIENTE',
                message: 'El formato oficial de previsualización para esta modalidad aún está pendiente.'
            });
        }
        if (error.message === 'CERTIFICADO_NOT_FOUND' || error.message === 'PLANTA_NO_AUTORIZADA') {
            return res.status(403).json({ ok: false, message: 'No autorizado o no encontrado' });
        }
        res.status(500).json({ ok: false, message: error.message });
    }
};

exports.descargarPdfCertificado = async (req, res) => {
    let pdfTemporal = null;
    try {
        const id = Number(req.params.id);
        const borrador = await service.obtenerBorradorCompleto(id, req.user);
        if (borrador.estado !== 'EMITIDO') {
            const error = new Error('CERTIFICADO_NO_EMITIDO');
            error.statusCode = 409;
            throw error;
        }
        const preview = await service.obtenerPrevisualizacion(id, req.user);
        pdfTemporal = await certificadoPdfService.generarPdfTemporal({
            html: preview?.html,
            certificadoId: id,
            numeroCertificado: borrador.numeroCertificado || borrador.numero_certificado
        });
        await auditarCertificado(req, {
            certificado_id: id,
            evento: 'CERTIFICADO_PDF_DESCARGADO',
            mensaje: 'Se descargó el PDF del certificado emitido.'
        });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${pdfTemporal.filename}"`);
        res.setHeader('Cache-Control', 'private, no-store');
        return res.sendFile(pdfTemporal.pdfPath, (error) => {
            pdfTemporal?.limpiar();
            if (error) console.error('[FAREGAS_CERTIFICADO_PDF_SEND]', error.message);
        });
    } catch (error) {
        pdfTemporal?.limpiar();
        if (error.message === 'CERTIFICADO_NOT_FOUND' || error.message === 'PLANTA_NO_AUTORIZADA') {
            return res.status(403).json({ ok: false, message: 'No autorizado o no encontrado' });
        }
        if (error.message === 'CERTIFICADO_NO_EMITIDO' || error.message === 'CERTIFICADO_SIN_CONTENIDO') {
            return res.status(409).json({ ok: false, codigo: error.message, message: 'El certificado emitido no está disponible para descargar.' });
        }
        console.error('[FAREGAS_CERTIFICADO_PDF]', error);
        return res.status(500).json({ ok: false, message: 'No se pudo generar el PDF del certificado.' });
    }
};


exports.obtenerOperacionesDisponibles = async (req, res) => {
    try {
        const { plantaKey } = req.query;
        if (!plantaKey) {
            return res.status(400).json({ ok: false, message: 'Falta plantaKey' });
        }
        const data = await service.obtenerOperacionesDisponibles(plantaKey);
        res.json({ ok: true, data });
    } catch (e) {
        console.error('[obtenerOperacionesDisponibles]', e);
        res.status(500).json({ ok: false, message: 'Error interno del servidor' });
    }
};

exports.guardarTaller = async (req, res) => {
    try {
        const { id } = req.params;
        await service.guardarTaller(id, req.body, req.user);
        await auditarCertificado(req, {
            evento: 'TALLER_GUARDADO',
            mensaje: 'Se guardaron los datos del taller en el borrador.',
            paso: 'DATOS_DEL_TALLER'
        });
        res.status(200).json({ ok: true, message: 'Datos de taller guardados correctamente' });
    } catch (e) {
        if (e.message === 'CERTIFICADO_NOT_FOUND') return res.status(404).json({ ok: false, message: 'El certificado indicado no existe' });
        if (e.message === 'PLANTA_NO_AUTORIZADA') return res.status(403).json({ ok: false, message: 'No tiene acceso a la planta de este certificado.' });
        if (e.message === 'CERTIFICADO_NO_EDITABLE') return res.status(409).json({ ok: false, message: 'El certificado ya no se encuentra en estado BORRADOR.' });
        
        console.error(e);
        res.status(500).json({ ok: false, message: 'Error interno del servidor' });
    }
};

exports.obtenerTaller = async (req, res) => {
    try {
        const { id } = req.params;
        const data = await service.obtenerTaller(id, req.user);
        res.status(200).json({ ok: true, data });
    } catch (e) {
        if (e.message === 'CERTIFICADO_NOT_FOUND') return res.status(404).json({ ok: false, message: 'El certificado indicado no existe' });
        if (e.message === 'PLANTA_NO_AUTORIZADA') return res.status(403).json({ ok: false, message: 'No tiene acceso a la planta de este certificado.' });
        
        console.error(e);
        res.status(500).json({ ok: false, message: 'Error interno del servidor' });
    }
};

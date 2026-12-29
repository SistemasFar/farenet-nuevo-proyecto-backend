const clientesService = require('../services/faregas-clientes.service');
const vehicleLookupDebug = require('../utils/vehiculo-lookup-debug');

exports.listarClientes = async (req, res) => {
    try {
        const resultado = await clientesService.listarClientes(req.query);
        return res.status(200).json({ ok: true, data: resultado });
    } catch (e) {
        if (e.message === 'ESTADO_CLIENTE_INVALIDO') {
            return res.status(400).json({ ok: false, message: 'El estado del cliente no es válido.' });
        }
        console.error('Error en listarClientes:', e);
        return res.status(500).json({ ok: false, message: 'No se pudo cargar el listado de clientes.' });
    }
};

exports.obtenerClientePorDocumento = async (req, res) => {
    try {
        const { tipoDocumento, nroDocumento } = req.params;
        const cliente = await clientesService.buscarClientePropio(tipoDocumento, nroDocumento);
        
        if (!cliente) {
            return res.status(404).json({ ok: false, message: 'Cliente FAREGAS no encontrado.' });
        }
        
        res.status(200).json({ ok: true, data: cliente });
    } catch (e) {
        console.error('Error en obtenerClientePorDocumento:', e);
        res.status(500).json({ ok: false, message: 'Error interno del servidor.' });
    }
};

exports.autocompletarPersona = async (req, res) => {
    try {
        const { tipoDocumento, nroDocumento } = req.params;
        
        // 1. Buscar en FAREGAS
        const cliente = await clientesService.buscarClientePropio(tipoDocumento, nroDocumento);
        if (cliente) {
            return res.status(200).json({
                ok: true,
                data: {
                    origen: 'FAREGAS',
                    clienteExistente: true,
                    ...await clientesService.completarDireccionFiscal(cliente, tipoDocumento, nroDocumento)
                }
            });
        }
        
        // 2. Buscar en FARENET
        const persona = await clientesService.buscarPersonaFarenet(tipoDocumento, nroDocumento);
        if (persona) {
            return res.status(200).json({
                ok: true,
                data: {
                    origen: 'FARENET',
                    clienteExistente: false,
                    ...await clientesService.completarDireccionFiscal(persona, tipoDocumento, nroDocumento, { guardar: false })
                }
            });
        }
        
        res.status(404).json({ ok: false, message: 'Persona no encontrada.' });
    } catch (e) {
        console.error('Error en autocompletarPersona:', e);
        res.status(500).json({ ok: false, message: 'Error interno del servidor.' });
    }
};

exports.crearCliente = async (req, res) => {
    try {
        const { tipoDocumento, nroDocumento, nombreRazonSocial, direccion, telefono, correo } = req.body;
        
        if (!tipoDocumento || !nroDocumento || !nombreRazonSocial) {
            return res.status(400).json({ ok: false, message: 'Faltan datos obligatorios.' });
        }
        
        const data = {
            tipoDocumento: String(tipoDocumento).trim(),
            nroDocumento: String(nroDocumento).trim(),
            nombreRazonSocial: String(nombreRazonSocial).trim(),
            direccion: direccion ? String(direccion).trim() : null,
            telefono: telefono ? String(telefono).trim() : null,
            correo: correo ? String(correo).trim() : null
        };
        
        if (data.nroDocumento === '' || data.nombreRazonSocial === '') {
            return res.status(400).json({ ok: false, message: 'Documento o nombre no pueden estar vacíos.' });
        }
        
        const id = await clientesService.crearCliente(data);
        res.status(201).json({ ok: true, data: { id } });
    } catch (e) {
        if (e.message === 'CLIENTE_DUPLICADO') {
            return res.status(409).json({ ok: false, message: 'Ya existe un cliente FAREGAS con este tipo y número de documento.' });
        }
        console.error('Error en crearCliente:', e);
        res.status(500).json({ ok: false, message: 'Error interno del servidor.' });
    }
};

exports.actualizarCliente = async (req, res) => {
    try {
        const { id } = req.params;
        const body = req.body;
        
        const data = {};
        if (body.nombreRazonSocial !== undefined) data.nombreRazonSocial = String(body.nombreRazonSocial).trim();
        if (body.direccion !== undefined) data.direccion = body.direccion ? String(body.direccion).trim() : null;
        if (body.telefono !== undefined) data.telefono = body.telefono ? String(body.telefono).trim() : null;
        if (body.correo !== undefined) data.correo = body.correo ? String(body.correo).trim() : null;
        if (body.estado !== undefined) data.estado = Boolean(body.estado);
        
        await clientesService.actualizarCliente(id, data);
        res.status(200).json({ ok: true, message: 'Cliente actualizado correctamente.' });
    } catch (e) {
        if (e.message === 'CLIENTE_NOT_FOUND') {
            return res.status(404).json({ ok: false, message: 'Cliente FAREGAS no encontrado.' });
        }
        console.error('Error en actualizarCliente:', e);
        res.status(500).json({ ok: false, message: 'Error interno del servidor.' });
    }
};

exports.consultarVehiculoPorPlaca = async (req, res) => {
    vehicleLookupDebug.log('CONTROLLER_START');
    try {
        const { placa } = req.params;
        if (!placa) {
            return res.status(400).json({ ok: false, message: 'Placa obligatoria.' });
        }
        
        const excludeCertificadoIdRaw = req.query.excludeCertificadoId;
        const excludeCertificadoId = excludeCertificadoIdRaw === undefined
            ? null
            : Number(excludeCertificadoIdRaw);
        if (excludeCertificadoIdRaw !== undefined
            && (!Number.isSafeInteger(excludeCertificadoId) || excludeCertificadoId <= 0)) {
            return res.status(400).json({ ok: false, message: 'excludeCertificadoId inválido.' });
        }

        const tipoCertificadoRaw = req.query.tipoCertificado;
        const tipoCertificado = tipoCertificadoRaw ? String(tipoCertificadoRaw).trim() : null;
        const modalidadRaw = req.query.modalidad;
        const modalidad = modalidadRaw ? String(modalidadRaw).trim().toUpperCase() : null;

        const vehiculo = await clientesService.buscarVehiculoPorPlaca(String(placa).trim(), {
            excludeCertificadoId,
            tipoCertificado,
            modalidad
        });
        vehicleLookupDebug.log('SERVICE_RESULT', { found: Boolean(vehiculo) });
        if (!vehiculo) {
            return res.status(404).json({ ok: false, message: 'Vehículo no encontrado.' });
        }
        
        res.status(200).json({ ok: true, data: vehiculo });
    } catch (e) {
        vehicleLookupDebug.logError('CONTROLLER_ERROR', e, 500);
        res.status(500).json({ ok: false, message: 'Error interno del servidor.' });
    }
};

exports.consultarDocumento = async (req, res) => {
    try {
        const tipoDocumento = req.query.tipoDocumento || req.query.tipo;
        const numeroDocumento = req.query.numeroDocumento || req.query.numero || req.params.documento;
        // registrar=0: sólo se consulta (usuarios, empresas); no se crea un cliente.
        const opciones = { registrarCliente: req.query.registrar !== '0' };
        const resultado = tipoDocumento
            ? await clientesService.consultarDocumento(tipoDocumento, numeroDocumento, opciones)
            : await clientesService.consultarDocumento(numeroDocumento);
        return res.status(200).json({ ok: true, ...resultado });
    } catch (e) {
        if (e.message === 'TIPO_DOCUMENTO_INVALIDO') {
            return res.status(400).json({
                ok: false,
                encontrado: false,
                message: 'Seleccione un tipo de documento válido.'
            });
        }
        if (e.message === 'DOCUMENTO_INVALIDO') {
            return res.status(400).json({
                ok: false,
                encontrado: false,
                message: 'El número no cumple la regla del tipo de documento seleccionado.'
            });
        }
        console.error('Error en consultarDocumento controller:', e);
        return res.status(500).json({ ok: false, message: 'Error interno al consultar documento.' });
    }
};

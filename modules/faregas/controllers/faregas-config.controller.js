const configService = require('../services/faregas-config.service');

const erroresConfiguracionServicio = new Set([
    'TIPO_FLUJO_INVALIDO',
    'CERTIFICACION_REQUIERE_CERTIFICADO',
    'CERTIFICADO_BASE_INCOMPATIBLE',
    'CERTIFICADO_BASE_NO_DISPONIBLE',
    'SERVICIO_COMPLEMENTARIO_NO_GENERA_CERTIFICADO',
    'CATEGORIA_NO_DISPONIBLE'
]);

const textoOpcional = (value) => {
    const texto = String(value || '').trim();
    return texto || null;
};

/** Un teléfono, o varios separados por "/": dígitos, espacios, guiones, paréntesis y prefijo "+". */
const telefonoValido = (value) => value.length <= 100 && value.split('/').every((parte) => {
    const numero = parte.trim();
    const digitos = numero.replace(/\D/g, '').length;
    return /^\+?[\d\s()-]+$/.test(numero) && digitos >= 6 && digitos <= 15;
});
const correoValido = (value) => value.length <= 150
    && /^[A-Z0-9_%+-]+(?:\.[A-Z0-9_%+-]+)*@(?:[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?\.)+[A-Z]{2,}$/i.test(value);

const validarContactoSede = ({ telefono, correo }) => {
    if (telefono && !telefonoValido(telefono)) {
        return { campo: 'telefono', message: 'Teléfono no válido. Use de 6 a 15 dígitos, por ejemplo 932601537.' };
    }
    if (correo && !correoValido(correo)) {
        return { campo: 'correo', message: 'Correo no válido. Use un formato como cert_surco@faregas.pe.' };
    }
    return null;
};

exports.getEmpresas = async (_req, res) => {
    try {
        res.json({ success: true, empresas: await configService.getEmpresas() });
    } catch (_error) {
        res.status(500).json({ success: false, message: 'Error al obtener empresas.' });
    }
};

exports.getSedesEmpresas = async (_req, res) => {
    try {
        // Este endpoint NO es paginado: es un catálogo auxiliar para selects de
        // empresa/sede, así que pide el conjunto completo y entrega el arreglo.
        // `getSedes` ahora devuelve el sobre de paginación, de ahí el `.items`.
        const resultado = await configService.getSedes({ todos: true });
        res.json({ success: true, sedes: resultado.items });
    } catch (_error) {
        res.status(500).json({ success: false, message: 'Error al obtener las sedes de empresas.' });
    }
};

exports.crearEmpresa = async (req, res) => {
    try {
        const key = String(req.body.key || '').trim().toUpperCase();
        const nombre = String(req.body.nombre || '').trim();
        const ruc = textoOpcional(req.body.ruc);
        if (!/^[A-Z0-9_]{2,30}$/.test(key)) {
            return res.status(400).json({ success: false, message: 'El código debe tener entre 2 y 30 caracteres: letras, números o guion bajo.' });
        }
        if (!nombre) return res.status(400).json({ success: false, message: 'El nombre es obligatorio.' });
        if (ruc && !/^\d{11}$/.test(ruc)) {
            return res.status(400).json({ success: false, message: 'El RUC debe contener exactamente 11 dígitos.' });
        }
        await configService.crearEmpresa({
            key, nombre, ruc,
            direccion: textoOpcional(req.body.direccion),
            telefono: textoOpcional(req.body.telefono),
            cuenta_banco_nacion: textoOpcional(req.body.cuenta_banco_nacion)
        }, req.user.username, req.ip);
        res.status(201).json({ success: true, message: 'Empresa creada exitosamente.' });
    } catch (error) {
        const status = error.message === 'EMPRESA_DUPLICADA' ? 409 : 500;
        res.status(status).json({ success: false, message: status === 409 ? 'Ya existe una empresa con ese código o RUC.' : (error.message || 'Error al crear empresa.') });
    }
};

exports.editarEmpresa = async (req, res) => {
    try {
        const nombre = String(req.body.nombre || '').trim();
        const ruc = textoOpcional(req.body.ruc);
        if (!nombre) return res.status(400).json({ success: false, message: 'El nombre es obligatorio.' });
        if (ruc && !/^\d{11}$/.test(ruc)) {
            return res.status(400).json({ success: false, message: 'El RUC debe contener exactamente 11 dígitos.' });
        }
        await configService.editarEmpresa(req.params.key, {
            nombre,
            ruc,
            direccion: textoOpcional(req.body.direccion),
            telefono: textoOpcional(req.body.telefono),
            cuenta_banco_nacion: textoOpcional(req.body.cuenta_banco_nacion)
        }, req.user.username, req.ip);
        res.json({ success: true, message: 'Empresa actualizada exitosamente.' });
    } catch (error) {
        const status = error.message === 'EMPRESA_NO_ENCONTRADA' ? 404 : 500;
        res.status(status).json({ success: false, message: status === 404 ? 'Empresa no encontrada.' : (error.message || 'Error al editar empresa.') });
    }
};

exports.cambiarEstadoEmpresa = async (req, res) => {
    try {
        if (typeof req.body.activo !== 'boolean') {
            return res.status(400).json({ success: false, message: 'Estado inválido.' });
        }
        await configService.cambiarEstadoEmpresa(
            req.params.key,
            req.body.activo,
            req.user.username,
            req.ip
        );
        res.json({
            success: true,
            message: `Empresa ${req.body.activo ? 'activada' : 'desactivada'} exitosamente.`
        });
    } catch (error) {
        const mapa = {
            EMPRESA_NO_ENCONTRADA: [404, 'Empresa no encontrada.']
        };
        const [status, message] = mapa[error.message] || [500, error.message || 'Error al cambiar el estado de la empresa.'];
        res.status(status).json({ success: false, message });
    }
};

exports.asignarEmpresaSede = async (req, res) => {
    try {
        const empresaKey = String(req.body.empresa_key || '').trim().toUpperCase();
        if (!empresaKey) return res.status(400).json({ success: false, message: 'La empresa es obligatoria.' });
        await configService.asignarEmpresaSede(req.params.key, empresaKey, req.user.username, req.ip);
        res.json({ success: true, message: 'Empresa asignada a la sede exitosamente.' });
    } catch (error) {
        const mapa = {
            SEDE_NO_ENCONTRADA: [404, 'Sede no encontrada.'],
            EMPRESA_NO_DISPONIBLE: [409, 'La empresa no existe o está inactiva.']
        };
        const [status, message] = mapa[error.message] || [500, error.message || 'Error al asignar empresa.'];
        res.status(status).json({ success: false, message });
    }
};

/** Teléfono y correo corporativo de una sede, desde Configuración > Empresas. */
exports.actualizarContactoSede = async (req, res) => {
    try {
        const { telefono, correo } = req.body || {};
        if ([telefono, correo].some((valor) => valor !== null && typeof valor !== 'string')) {
            return res.status(400).json({ success: false, message: 'Envíe el teléfono y el correo de la sede.' });
        }
        const contacto = { telefono: textoOpcional(telefono), correo: textoOpcional(correo) };
        const invalido = validarContactoSede(contacto);
        if (invalido) return res.status(400).json({ success: false, ...invalido });
        const sede = await configService.actualizarContactoSede(req.params.key, contacto, req.user, req.ip);
        res.json({ success: true, message: `Contacto de ${sede.nombre} guardado.`, sede });
    } catch (error) {
        const mapa = {
            SEDE_NO_ENCONTRADA: [404, 'Sede no encontrada.'],
            SEDE_NO_AUTORIZADA: [403, 'Su usuario no tiene asignada esta sede.']
        };
        const [status, message] = mapa[error.message] || [500, 'No se pudo guardar el contacto de la sede.'];
        res.status(status).json({ success: false, message });
    }
};

exports.getSedes = async (req, res) => {
    try {
        const resultado = await configService.getSedes({
            buscar: req.query.buscar,
            page: req.query.page,
            pageSize: req.query.pageSize ?? req.query.limite,
            // `todos=1` devuelve el resultado completo del filtro, sin
            // LIMIT/OFFSET. Lo usa la exportación a Excel, que debe escribir
            // todas las filas del filtro y no sólo la página visible. El modo
            // paginado por defecto no cambia.
            todos: req.query.todos === '1' || req.query.todos === 'true'
        });
        // Sobre de paginacion en la raiz; `sedes` se conserva como arreglo para
        // no romper a los consumidores actuales.
        res.json({
            success: true,
            items: resultado.items,
            total: resultado.total,
            page: resultado.page,
            limit: resultado.limit,
            totalPages: resultado.totalPages,
            sedes: resultado.items
        });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Error al obtener sedes.' });
    }
};

exports.crearSede = async (req, res) => {
    try {
        const { key, nombre, direccion, telefono } = req.body;
        const correo = textoOpcional(req.body.correo);
        if (!key || !nombre) return res.status(400).json({ success: false, message: 'Código y nombre son obligatorios.' });
        const invalido = validarContactoSede({ correo });
        if (invalido) return res.status(400).json({ success: false, ...invalido });
        
        await configService.crearSede({ key, nombre, direccion, telefono, correo }, req.user.username, req.ip);
        res.json({ success: true, message: 'Sede creada exitosamente (Inactiva por defecto).' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message || 'Error al crear sede.' });
    }
};

exports.editarSede = async (req, res) => {
    try {
        const { key } = req.params;
        const { nombre, direccion, telefono } = req.body;
        // Sin `correo` en la petición se conserva el registrado; vacío lo quita.
        const correo = req.body.correo === undefined ? undefined : textoOpcional(req.body.correo);
        if (!nombre) return res.status(400).json({ success: false, message: 'El nombre es obligatorio.' });
        const invalido = validarContactoSede({ correo });
        if (invalido) return res.status(400).json({ success: false, ...invalido });
        
        await configService.editarSede(key, { nombre, direccion, telefono, correo }, req.user.username, req.ip);
        res.json({ success: true, message: 'Sede actualizada exitosamente.' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message || 'Error al editar sede.' });
    }
};

exports.cambiarEstadoSede = async (req, res) => {
    try {
        const { key } = req.params;
        const { activo } = req.body;
        if (typeof activo !== 'boolean') return res.status(400).json({ success: false, message: 'Estado inválido.' });
        
        await configService.cambiarEstadoSede(key, activo, req.user.username, req.ip);
        res.json({ success: true, message: `Sede ${activo ? 'activada' : 'desactivada'} exitosamente.` });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message || 'Error al cambiar estado.' });
    }
};

// SERVICIOS

exports.getServicios = async (req, res) => {
    try {
        const servicios = await configService.getServicios();
        res.json({ success: true, servicios });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Error al obtener servicios.' });
    }
};

exports.crearServicio = async (req, res) => {
    try {
        const { codigo, nombre, categoria_id, tipo_flujo, requiere_certificado, tipo_certificado_clave, modalidad, formato_id, requiere_vehiculo, orden } = req.body;

        if (!codigo || !nombre || !Number.isInteger(Number(categoria_id)) || Number(categoria_id) <= 0) {
            return res.status(400).json({ success: false, message: 'Código, nombre y categoría son obligatorios.' });
        }

        const data = {
            codigo: codigo.toUpperCase().replace(/\s+/g, '_'),
            nombre,
            categoria_id: Number(categoria_id),
            tipo_flujo,
            requiere_certificado: !!requiere_certificado,
            tipo_certificado_clave: requiere_certificado ? tipo_certificado_clave : null,
            modalidad: requiere_certificado ? modalidad : null,
            // `formato_id` es opcional al crear: la plantilla se asigna después.
            // Sólo se incluye si viene, para no fijarlo a null innecesariamente.
            requiere_vehiculo: !!requiere_vehiculo,
            orden: orden || 0
        };
        if (formato_id !== undefined && formato_id !== null && formato_id !== '') {
            data.formato_id = Number(formato_id);
        }

        const nuevo = await configService.crearServicio(data, req.user.username, req.ip);
        res.json({ success: true, message: 'Servicio creado exitosamente.', servicio_id: nuevo.id, formato_id: nuevo.formato_id });
    } catch (error) {
        const status = erroresConfiguracionServicio.has(error.message) ? 400 : 500;
        res.status(status).json({ success: false, message: error.message || 'Error al crear servicio.' });
    }
};

exports.editarServicio = async (req, res) => {
    try {
        const { id } = req.params;
        const { nombre, categoria_id, tipo_flujo, requiere_certificado, tipo_certificado_clave, modalidad, formato_id, requiere_vehiculo, orden } = req.body;

        if (!nombre || !Number.isInteger(Number(categoria_id)) || Number(categoria_id) <= 0) {
            return res.status(400).json({ success: false, message: 'El nombre y la categoría son obligatorios.' });
        }

        const data = {
            nombre,
            categoria_id: Number(categoria_id),
            tipo_flujo,
            requiere_certificado: !!requiere_certificado,
            tipo_certificado_clave: requiere_certificado ? tipo_certificado_clave : null,
            modalidad: requiere_certificado ? modalidad : null,
            requiere_vehiculo: !!requiere_vehiculo,
            orden: orden || 0
        };
        // `formato_id` sólo se propaga si el cliente lo manda. Si viene ausente,
        // el service conserva la plantilla ya asignada: editar el nombre o las
        // sedes no debe borrarla. Para quitarla está `asignarFormato(id, null)`.
        if (formato_id !== undefined) {
            data.formato_id = formato_id === null || formato_id === '' ? null : Number(formato_id);
        }

        const actualizado = await configService.editarServicio(id, data, req.user.username, req.ip);
        res.json({ success: true, message: 'Servicio actualizado exitosamente.', formato_id: actualizado.formato_id });
    } catch (error) {
        const status = erroresConfiguracionServicio.has(error.message) ? 400 : 500;
        res.status(status).json({ success: false, message: error.message || 'Error al editar servicio.' });
    }
};

// CATEGORÍAS

exports.getCategorias = async (req, res) => {
    try {
        const soloActivas = req.query.activas === 'true';
        const categorias = await configService.getCategorias({ soloActivas });
        res.json({ success: true, categorias });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Error al obtener categorías.' });
    }
};

exports.crearCategoria = async (req, res) => {
    try {
        // `orden` no se acepta: es un valor interno que calcula el service.
        const { codigo, nombre, descripcion } = req.body;
        if (!codigo || !nombre) {
            return res.status(400).json({ success: false, message: 'Código y nombre son obligatorios.' });
        }
        const data = {
            codigo: String(codigo).trim().toUpperCase().replace(/\s+/g, '_'),
            nombre: String(nombre).trim(),
            descripcion: descripcion ? String(descripcion).trim() : null
        };
        if (!/^[A-Z0-9_]+$/.test(data.codigo)) {
            return res.status(400).json({ success: false, message: 'El código solo admite letras, números y guion bajo.' });
        }
        const id = await configService.crearCategoria(data, req.user.username, req.ip);
        res.status(201).json({ success: true, id, message: 'Categoría creada exitosamente.' });
    } catch (error) {
        res.status(409).json({ success: false, message: error.message || 'Error al crear categoría.' });
    }
};

exports.editarCategoria = async (req, res) => {
    try {
        // `orden` no se acepta ni se reenvía: el service lo conserva intacto.
        const { nombre, descripcion } = req.body;
        if (!nombre) {
            return res.status(400).json({ success: false, message: 'El nombre es obligatorio.' });
        }
        await configService.editarCategoria(Number(req.params.id), {
            nombre: String(nombre).trim(),
            descripcion: descripcion ? String(descripcion).trim() : null
        }, req.user.username, req.ip);
        res.json({ success: true, message: 'Categoría actualizada exitosamente.' });
    } catch (error) {
        res.status(409).json({ success: false, message: error.message || 'Error al editar categoría.' });
    }
};

exports.obtenerImpactoCategoria = async (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isSafeInteger(id) || id <= 0) {
            return res.status(400).json({ success: false, message: 'Identificador de categoría inválido.' });
        }
        const impacto = await configService.obtenerImpactoCategoria(id);
        res.json({ success: true, impacto });
    } catch (error) {
        if (error.message === 'CATEGORIA_NO_ENCONTRADA') {
            return res.status(404).json({ success: false, code: error.message, message: 'Categoría no encontrada.' });
        }
        res.status(500).json({ success: false, message: error.message || 'Error al obtener impacto de la categoría.' });
    }
};

exports.eliminarCategoria = async (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isSafeInteger(id) || id <= 0) {
            return res.status(400).json({ success: false, message: 'Identificador de categoría inválido.' });
        }
        const confirmarTodo = req.body?.confirmarTodo === true;
        const resumen = await configService.eliminarCategoria(
            id, req.user.username, req.ip, { confirmarTodo }
        );
        res.json({
            success: true,
            message: resumen.serviciosEliminados > 0
                ? `Categoría, servicios y configuración eliminados. ${resumen.productosDesvinculados} producto(s) permanecen en el catálogo.`
                : resumen.productosDesvinculados > 0
                    ? `Categoría eliminada. ${resumen.productosDesvinculados} producto(s) quedaron sin categoría.`
                    : 'Categoría eliminada exitosamente.',
            ...resumen
        });
    } catch (error) {
        if (error.message === 'CATEGORIA_NO_ENCONTRADA') {
            return res.status(404).json({ success: false, code: error.message, message: 'Categoría no encontrada.' });
        }
        if (error.message === 'CONFIRMAR_IMPACTO_CATEGORIA') {
            return res.status(409).json({
                success: false,
                code: error.message,
                message: 'La categoría tiene servicios vinculados. Confirma la eliminación del conjunto para continuar.',
                impacto: error.detalles?.impacto
            });
        }
        if (error.message === 'OPERACION_MIXTA_CATEGORIA') {
            return res.status(409).json({
                success: false,
                code: error.message,
                message: 'No se puede eliminar: hay operaciones de prueba que comparten información con otros servicios o productos fiscales. No se eliminó nada.',
                detalles: error.detalles
            });
        }
        if (error.message === 'CERTIFICADOS_EMITIDOS_PROTEGIDOS') {
            return res.status(409).json({
                success: false,
                code: error.message,
                message: 'No se puede eliminar: la categoría tiene certificados con número. Desactívela para dejar de usarla.',
                detalles: error.detalles
            });
        }
        if (error.codigo === 'FACTURACION_PROTEGIDA' || error.message === 'FACTURACION_PROTEGIDA') {
            return res.status(409).json({
                success: false,
                code: 'FACTURACION_PROTEGIDA',
                message: 'No se puede eliminar: existen comprobantes fiscales emitidos o aceptados por SUNAT. No se eliminó nada.',
                detalles: error.detalles
            });
        }
        if (error.message === 'CATEGORIA_EN_USO') {
            return res.status(409).json({
                success: false,
                code: error.message,
                message: 'No se puede eliminar la categoría porque tiene dependencias operativas no clasificadas. No se eliminó nada.',
                detalles: error.detalles
            });
        }
        res.status(error.status || 500).json({
            success: false,
            message: error.message || 'Error al eliminar categoría.'
        });
    }
};

exports.cambiarEstadoCategoria = async (req, res) => {
    try {
        const { activo } = req.body;
        if (typeof activo !== 'boolean') {
            return res.status(400).json({ success: false, message: 'Estado inválido.' });
        }
        await configService.cambiarEstadoCategoria(
            Number(req.params.id), activo, req.user.username, req.ip
        );
        res.json({ success: true, message: `Categoría ${activo ? 'activada' : 'desactivada'} exitosamente.` });
    } catch (error) {
        res.status(409).json({ success: false, message: error.message || 'Error al cambiar estado de categoría.' });
    }
};

exports.cambiarEstadoServicio = async (req, res) => {
    try {
        const { id } = req.params;
        const { activo } = req.body;
        if (typeof activo !== 'boolean') return res.status(400).json({ success: false, message: 'Estado inválido.' });
        
        await configService.cambiarEstadoServicio(id, activo, req.user.username, req.ip);
        res.json({ success: true, message: `Servicio ${activo ? 'activado' : 'desactivado'} exitosamente.` });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message || 'Error al cambiar estado de servicio.' });
    }
};

exports.asignarFormato = async (req, res) => {
    try {
        const { id } = req.params;
        const { formato_id } = req.body;
        await configService.asignarFormatoAServicio(id, formato_id, req.user.username, req.ip);
        res.json({ success: true, message: 'Formato asignado exitosamente.' });
    } catch (error) {
        res.status(400).json({ success: false, message: error.message || 'Error al asignar formato.' });
    }
};

exports.crearVarianteParaServicio = async (req, res) => {
    try {
        const { id } = req.params;
        const formatoPadreId = req.body.formato_padre_id ? Number(req.body.formato_padre_id) : null;
        const result = await configService.crearVarianteParaServicio(id, formatoPadreId, req.user.username, req.ip);
        res.json({ success: true, message: 'Variante creada y asignada exitosamente.', formato: result });
    } catch (error) {
        res.status(400).json({ success: false, message: error.message || 'Error al crear variante.' });
    }
};

exports.obtenerSedesPorServicio = async (req, res) => {
    try {
        const dict = await configService.obtenerSedesPorServicio();
        res.status(200).json({ success: true, sedesPorServicio: dict });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message || 'Error al obtener sedes por servicio' });
    }
};

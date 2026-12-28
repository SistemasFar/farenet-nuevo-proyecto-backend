// Única frontera con el proveedor externo de DNI y RUC (Decolecta). El token sólo vive en la configuración del servidor.
const BASE_URL = 'https://api.decolecta.com/v1';
const TIEMPO_MAXIMO_MS = 6000;

const limpio = (valor) => {
    const texto = String(valor ?? '').replace(/\s+/g, ' ').trim();
    return texto && !/^-+$/.test(texto) ? texto : null; // SUNAT responde «-» cuando no tiene el dato.
};
const primero = (...valores) => valores.map(limpio).find(Boolean) || null;

// El proveedor responde en snake_case; se aceptan también los nombres de la versión anterior de su API.
const normalizarDni = (d = {}) => {
    const nombres = primero(d.first_name, d.nombres);
    const apellidos = limpio([primero(d.first_last_name, d.apellidoPaterno), primero(d.second_last_name, d.apellidoMaterno)].filter(Boolean).join(' '));
    const nombreRazonSocial = limpio([apellidos, nombres].filter(Boolean).join(' ')) || primero(d.full_name, d.nombre);
    return nombreRazonSocial && { nombreRazonSocial, nombres, apellidos, direccion: null };
};
const normalizarRuc = (d = {}) => {
    const nombreRazonSocial = primero(d.razon_social, d.razonSocial, d.nombre);
    return nombreRazonSocial && {
        nombreRazonSocial, direccion: limpio(d.direccion), departamento: limpio(d.departamento), provincia: limpio(d.provincia),
        distrito: limpio(d.distrito), estadoSunat: limpio(d.estado), condicionSunat: limpio(d.condicion)
    };
};
const SERVICIOS = {
    DNI: { ruta: '/reniec/dni', normalizar: normalizarDni, campoNumero: ['document_number', 'numeroDocumento'] },
    RUC: { ruta: '/sunat/ruc', normalizar: normalizarRuc, campoNumero: ['numero_documento', 'numeroDocumento', 'ruc'] }
};

/** Devuelve { datos } o { error }. Nunca lanza: si el proveedor falla, el formulario sigue a mano. */
exports.consultarIdentidad = async (tipo, numero) => {
    const token = String(process.env.API_DNI_TOKEN || '').trim();
    if (!token) return { error: 'EXTERNO_NO_CONFIGURADO' };
    const servicio = SERVICIOS[tipo];
    try {
        const respuesta = await require('axios').get(`${BASE_URL}${servicio.ruta}`, {
            params: { numero }, timeout: TIEMPO_MAXIMO_MS, maxRedirects: 0, maxContentLength: 200000,
            headers: { Accept: 'application/json', Authorization: `Bearer ${token}` }
        });
        const recibido = respuesta.data && typeof respuesta.data === 'object' ? respuesta.data : {};
        const devuelto = primero(...servicio.campoNumero.map((campo) => recibido[campo]));
        // Una respuesta de otra persona no se usa.
        if (devuelto && devuelto !== numero) return { error: 'ERROR_EXTERNO', httpStatus: respuesta.status };
        const datos = servicio.normalizar(recibido);
        return datos ? { datos, httpStatus: respuesta.status } : { error: 'NO_ENCONTRADO', httpStatus: respuesta.status };
    } catch (error) {
        const httpStatus = error.response?.status || null;
        const tardanza = ['ECONNABORTED', 'ETIMEDOUT'].includes(error.code) || [408, 504].includes(httpStatus) || /timeout/i.test(error.message || '');
        const codigo = [401, 403].includes(httpStatus) ? 'EXTERNO_NO_AUTORIZADO'
            : [404, 422].includes(httpStatus) ? 'NO_ENCONTRADO'
            : httpStatus === 429 ? 'EXTERNO_LIMITE' : tardanza ? 'EXTERNO_TIMEOUT' : 'ERROR_EXTERNO';
        // Sin número de documento, nombre ni token en el registro.
        if (codigo !== 'NO_ENCONTRADO') console.warn('Consulta externa de documentos no disponible.', { tipoDocumento: tipo, httpStatus, codigo: error.code || codigo });
        return { error: codigo, httpStatus };
    }
};

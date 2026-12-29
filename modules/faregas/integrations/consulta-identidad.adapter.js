// Única frontera con el proveedor externo de DNI y RUC. El proveedor, la dirección y el token sólo viven en la configuración del servidor:
//   API_DNI_PROVEEDOR=FARENET usa la API de FARENET (la misma de Web Tablet), en API_DNI_URL y con API_DNI_FARENET_TOKEN.
//   Sin esa línea se usa Decolecta con API_DNI_TOKEN. Son dos claves para que la de un proveedor nunca llegue al otro.
const BASE_URL = 'https://api.decolecta.com/v1';
const TIEMPO_MAXIMO_MS = 6000;
const TIEMPO_MAXIMO_FARENET_MS = 10000;

const limpio = (valor) => {
    const texto = String(valor ?? '').replace(/\s+/g, ' ').trim();
    return texto && !/^[-\s]+$/.test(texto) ? texto : null; // SUNAT responde «-» o «- - -» cuando no tiene el dato.
};
const primero = (...valores) => valores.map(limpio).find(Boolean) || null;

// El proveedor responde en snake_case; se aceptan también los nombres de la versión anterior de su API.
const normalizarDni = (d = {}) => {
    const nombres = primero(d.first_name, d.nombres);
    const apellidos = limpio([primero(d.first_last_name, d.apellido_paterno, d.apellidoPaterno), primero(d.second_last_name, d.apellido_materno, d.apellidoMaterno)].filter(Boolean).join(' '));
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

const PETICIONES = {
    DECOLECTA: (tipo, numero, headers) => require('axios').get(`${BASE_URL}${SERVICIOS[tipo].ruta}`, {
        params: { numero }, timeout: TIEMPO_MAXIMO_MS, maxRedirects: 0, maxContentLength: 200000, headers
    }),
    // Contrato de Web Tablet: POST multipart con el campo «dni» o «ruc».
    FARENET: (tipo, numero, headers, base) => require('axios').post(`${base}/api/Cliente/${tipo.toLowerCase()}_premium`, { [tipo.toLowerCase()]: numero }, {
        timeout: TIEMPO_MAXIMO_FARENET_MS, maxRedirects: 0, maxContentLength: 200000, headers: { ...headers, 'Content-Type': 'multipart/form-data' }
    })
};

/** Sin token, con un proveedor desconocido o sin dirección válida no se consulta a nadie. */
const leerConfiguracion = () => {
    const proveedor = String(process.env.API_DNI_PROVEEDOR || 'DECOLECTA').trim().toUpperCase();
    const token = String((proveedor === 'FARENET' ? process.env.API_DNI_FARENET_TOKEN : process.env.API_DNI_TOKEN) || '').trim();
    if (!token || !Object.hasOwn(PETICIONES, proveedor)) return null;
    if (proveedor !== 'FARENET') return { token, proveedor };
    try {
        const url = new URL(String(process.env.API_DNI_URL || '').trim());
        const valida = ['http:', 'https:'].includes(url.protocol) && url.pathname === '/' && !url.username && !url.password && !url.search && !url.hash;
        return valida ? { token, proveedor, base: url.origin } : null;
    } catch { return null; }
};

/** Devuelve { datos } o { error }. Nunca lanza: si el proveedor falla, el formulario sigue a mano. */
exports.consultarIdentidad = async (tipo, numero) => {
    const configuracion = leerConfiguracion();
    if (!configuracion) return { error: 'EXTERNO_NO_CONFIGURADO' };
    const { token, proveedor, base } = configuracion;
    const servicio = SERVICIOS[tipo];
    try {
        const respuesta = await PETICIONES[proveedor](tipo, numero, { Accept: 'application/json', Authorization: `Bearer ${token}` }, base);
        const recibido = respuesta.data && typeof respuesta.data === 'object' ? respuesta.data : {};
        const devuelto = primero(...servicio.campoNumero.map((campo) => recibido[campo]));
        // Una respuesta de otra persona no se usa.
        if (devuelto && devuelto !== numero) return { error: 'ERROR_EXTERNO', httpStatus: respuesta.status };
        const datos = recibido.status === false ? null : servicio.normalizar(recibido);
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

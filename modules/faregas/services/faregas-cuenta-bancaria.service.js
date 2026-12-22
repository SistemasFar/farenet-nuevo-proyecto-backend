const db = require('../../../config/database');
const { esMedioPagoRetirado } = require('./faregas-pagos.rules');

const obtenerCuentaAutorizada = async (queryable) => {
    try {
        const { rows } = await queryable.query(`
            SELECT key, entidad_key, entidad_nombre, numero, numero_corto, cci
            FROM public.fg_cuenta_bancaria
            WHERE empresa_key = 'FAREGAS' AND activo IS TRUE
        `);
        if (rows.length === 1) return rows[0];
    } catch (error) {
        if (error.code !== '42P01') throw error;
    }
    throw Object.assign(new Error('CUENTA_FAREGAS_NO_CONFIGURADA'), {
        code: 'CUENTA_FAREGAS_NO_CONFIGURADA', statusCode: 503
    });
};

const obtenerMaestrosPago = async (queryable = db) => {
    const cuenta = await obtenerCuentaAutorizada(queryable);
    const formasPago = await queryable.query('SELECT key, nombre FROM formapago ORDER BY nombre ASC');
    const tarjetas = await queryable.query('SELECT key, nombre FROM tarjeta ORDER BY nombre ASC');
    return {
        formasPago: formasPago.rows,
        tarjetas: tarjetas.rows.filter(tarjeta => !esMedioPagoRetirado(tarjeta)),
        entidadesFinancieras: [{ key: cuenta.entidad_key, nombre: cuenta.entidad_nombre }],
        cuentasCorrientes: [{ key: cuenta.key, nombre: cuenta.numero, entidadfinanciera_key: cuenta.entidad_key }],
        cuentaFaregas: {
            numero: cuenta.numero_corto,
            numeroCompleto: cuenta.numero,
            cci: cuenta.cci,
            entidad: cuenta.entidad_nombre
        }
    };
};

const validarCuentaFaregas = async (queryable, cuentaCorrienteKey, entidadFinancieraKey) => {
    const cuenta = await obtenerCuentaAutorizada(queryable);
    if (String(cuentaCorrienteKey || '') !== cuenta.key || String(entidadFinancieraKey || '') !== cuenta.entidad_key) {
        throw new Error('CUENTA_BANCARIA_INVALIDA');
    }
    return cuenta;
};

module.exports = { obtenerMaestrosPago, validarCuentaFaregas };

const normalizarNumeroChip = (valor) => String(valor || '').trim().toUpperCase();

// Mismo formato y longitud que admite el inventario: un código que se pudo ingresar también se puede certificar.
const MAX_LONGITUD_CHIP = 120;
const FORMATO_CHIP = /^[A-Z0-9._\/-]+$/;
const esNumeroChipCertificadoValido = (valor) => {
    const numero = normalizarNumeroChip(valor);
    return numero.length <= MAX_LONGITUD_CHIP && FORMATO_CHIP.test(numero);
};

const normalizarLoteScanner = (valor) => {
    const vistos = new Set();
    const validos = [];
    const duplicados = [];
    const errores = [];
    String(valor || '').split(/[\r\n,;\t]+/).forEach((entrada) => {
        const numero = normalizarNumeroChip(entrada);
        if (!numero) return;
        if (!esNumeroChipCertificadoValido(numero)) {
            errores.push(numero);
        } else if (vistos.has(numero)) {
            duplicados.push(numero);
        } else {
            vistos.add(numero);
            validos.push(numero);
        }
    });
    return { validos, duplicados, errores };
};

const esHojaInventarioRetirada = ({ codigo, nombre }) => {
    const normalizar = valor => String(valor ?? '').trim().toUpperCase().replace(/[\s_-]+/g, ' ');
    return [codigo, nombre].some(valor => /^HOJAS? (?:DE (?:CERTIFICADOS? )?)?(?:GLP|CONFORMIDAD)$/.test(normalizar(valor)));
};

module.exports = { normalizarNumeroChip, esNumeroChipCertificadoValido, normalizarLoteScanner, esHojaInventarioRetirada };

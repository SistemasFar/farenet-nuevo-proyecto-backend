// Nombres con los que se muestran los correlativos. Son solo etiquetas: el código que se guarda es la clave.
const NOMBRES_DG = { 22: 'DG-22 GNV', 39: 'DG-39 Conformidad', 41: 'DG-41 GLP' };

exports.nombreCorrelativo = (serie) => (serie === 'MIXTO' ? 'Mixto histórico' : NOMBRES_DG[serie] || `DG-${serie}`);

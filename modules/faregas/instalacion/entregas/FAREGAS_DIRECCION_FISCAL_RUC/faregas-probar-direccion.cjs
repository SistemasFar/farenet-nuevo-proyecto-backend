'use strict';
// FAREGAS: indica si la API de RUC entrega la direccion fiscal. Una sola consulta real por ejecucion.
//   node faregas-probar-direccion.cjs <raiz> <ruc>
// No usa la base, no guarda nada y nunca muestra el token, el numero ni los datos.
const fs = require('fs'), path = require('path');
const { createRequire } = require('module');
(async () => {
  const [raiz, ruc] = process.argv.slice(2);
  const back = createRequire(path.join(raiz, 'BACKEND', 'package.json'));
  const env = back('dotenv').parse(fs.readFileSync(path.join(raiz, 'CONFIG', 'prevalidacion.env')));
  for (const clave of ['API_DNI_PROVEEDOR', 'API_DNI_URL', 'API_DNI_FARENET_TOKEN', 'API_DNI_TOKEN']) {
    if (env[clave] === undefined) delete process.env[clave]; else process.env[clave] = env[clave];
  }
  const r = await back('./modules/faregas/integrations/consulta-identidad.adapter').consultarIdentidad('RUC', ruc);
  if (r.error) { console.log(`CONSULTA_NO_COMPLETADA ${r.error}`); process.exitCode = 1; return; }
  console.log(r.datos.direccion
    ? `DIRECCION_RECIBIDA (${r.datos.direccion.length} caracteres)`
    : 'SIN_DIRECCION: la API respondio, pero no publica direccion para ese RUC. Se escribe a mano.');
})().catch(() => { console.log('DETENIDO ERROR_NO_IDENTIFICADO'); process.exitCode = 1; });

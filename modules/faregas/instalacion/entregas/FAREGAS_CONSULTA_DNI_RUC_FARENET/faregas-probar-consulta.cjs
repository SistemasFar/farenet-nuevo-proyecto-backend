'use strict';
// FAREGAS: prueba la consulta externa de DNI y RUC con la configuracion del servidor. Una sola consulta por ejecucion.
//   node faregas-probar-consulta.cjs <raiz> [DNI|RUC numero]
// No usa la base, no guarda nada y nunca muestra el token, el numero ni los datos de la persona.
const fs = require('fs'), path = require('path');
const { createRequire } = require('module');
const di = (t) => console.log(t);
const AYUDA = {
  EXTERNO_NO_CONFIGURADO: 'falta API_DNI_FARENET_TOKEN, API_DNI_PROVEEDOR o API_DNI_URL, o la direccion no es valida',
  EXTERNO_NO_AUTORIZADO: 'la API recibio la consulta y rechazo el token',
  EXTERNO_TIMEOUT: 'la API no respondio a tiempo: revise el grupo de seguridad y el puerto',
  ERROR_EXTERNO: 'no hubo conexion o la API fallo: revise direccion, puerto y que el servicio este en marcha',
  EXTERNO_LIMITE: 'la API indica que se alcanzo el limite de consultas',
  NO_ENCONTRADO: 'la API respondio, sin datos para ese numero'
};
(async () => {
  const [raiz, tipo, numero] = process.argv.slice(2);
  const back = createRequire(path.join(raiz, 'BACKEND', 'package.json'));
  const env = back('dotenv').parse(fs.readFileSync(path.join(raiz, 'CONFIG', 'prevalidacion.env')));
  for (const clave of ['API_DNI_PROVEEDOR', 'API_DNI_URL', 'API_DNI_FARENET_TOKEN']) {
    if (env[clave] === undefined) delete process.env[clave]; else process.env[clave] = env[clave];
    di(`${clave}: ${String(env[clave] || '').trim() ? 'CONFIGURADA' : 'FALTA'}`);
  }
  if (String(env.API_DNI_PROVEEDOR || '').trim().toUpperCase() !== 'FARENET') di('AVISO: sin API_DNI_PROVEEDOR=FARENET se consultaria a Decolecta');
  if (!tipo) return;
  const largo = { DNI: 8, RUC: 11 }[tipo];
  if (!largo || !new RegExp(`^\\d{${largo}}$`).test(numero || '')) { di('DETENIDO DOCUMENTO_INVALIDO'); process.exitCode = 1; return; }
  const inicio = Date.now();
  const r = await back('./modules/faregas/integrations/consulta-identidad.adapter').consultarIdentidad(tipo, numero);
  const detalle = `${r.httpStatus ? 'HTTP ' + r.httpStatus + ', ' : ''}${Date.now() - inicio} ms`;
  if (r.error) { di(`CONSULTA_NO_COMPLETADA ${r.error} (${detalle}): ${AYUDA[r.error] || ''}`); process.exitCode = 1; return; }
  di(`CONSULTA_APROBADA ${tipo} (${detalle}). Campos recibidos: ${Object.keys(r.datos).filter((k) => r.datos[k]).join(', ')}`);
})().catch(() => { di('DETENIDO ERROR_NO_IDENTIFICADO'); process.exitCode = 1; });

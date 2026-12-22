const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');

const sha = bytes => createHash('sha256').update(bytes).digest('hex').toUpperCase();
const backend = path.resolve(__dirname, '../../../..');
const frontend = path.resolve(backend, '../farenetFrontend');
const { actualizarIndice } = require(path.join(frontend, 'scripts/preparar-contrasena-propia-aws.cjs'));
const { actualizarBundle } = require(path.join(frontend, 'scripts/preparar-usuarios-ojo-aws.cjs'));

const [salida, paquetes] = process.argv.slice(2);
if (!salida || !paquetes) throw new Error('Indique salida nueva y raíz de expediciones verificadas.');
fs.mkdirSync(salida);
const publicar = (nombre, bytes) => {
    fs.writeFileSync(path.join(salida, nombre), bytes, { flag: 'wx' });
    return { archivo: nombre, sha256: sha(bytes) };
};
const leerAsset = nombre => fs.readFileSync(path.join(frontend, 'dist/assets', nombre));
const index = 'index-Duklznp7.js';
const ojo = 'UsuariosView-DBESOZPi.js';
const auth = 'modules/faregas/services/faregas-auth.service.js';
const authOriginal = execFileSync('git', ['show', 'HEAD:' + auth], { cwd: backend });
if (sha(authOriginal) !== '833EB43D8CBE61AA92A686A8A110493A043A52902045DFC3A10B9330BDC5F90A') {
    throw new Error('La base de autenticación cambió.');
}
const authNuevo = fs.readFileSync(path.join(backend, auth), 'utf8').replace(/\r\n/g, '\n');
const authConQuery = authOriginal.toString().replace(/\r\n/g, '\n')
    .replace('exports.validarAccesoPlanta = async (username, perfilId, plantaKey) => {\n    return accesoSedesService.obtenerAccesoPlanta(db, {',
        'exports.validarAccesoPlanta = async (username, perfilId, plantaKey, queryable = db) => {\n    return accesoSedesService.obtenerAccesoPlanta(queryable, {');
const pinAuth = publicar('faregas-auth.service.js', authNuevo.replace(
    'exports.validarAccesoPlanta = async (username, perfilId, plantaKey, queryable = db) => {\n    return accesoSedesService.obtenerAccesoPlanta(queryable, {',
    'exports.validarAccesoPlanta = async (username, perfilId, plantaKey) => {\n    return accesoSedesService.obtenerAccesoPlanta(db, {'));
if (pinAuth.sha256 === sha(authNuevo) || authConQuery === authOriginal.toString()) throw new Error('Variante de acceso a planta no identificada.');
const pins = texto => [sha(texto), sha(texto.replace(/\r?\n/g, '\r\n'))];
const pinAuthConQuery = publicar('faregas-auth.service.queryable.js', authNuevo);
const ojoBase = leerAsset(ojo);
const ojoPrevio = fs.readFileSync(path.join(paquetes, 'CUSTODIA_V2_OJO_DBESOZPI', ojo));
if (sha(ojoPrevio) !== '8426DAE8AA527DE12D87145DFA8E2840F80C83FF83CBA7E88F33D58157251AC6') {
    throw new Error('El ojo anterior no coincide con la versión distribuida.');
}
const p4Bytes = fs.readFileSync(path.join(paquetes, 'CONTRASENA_PROPIA_OJO', 'INTEGRIDAD.json'));
if (sha(p4Bytes) !== '011D245DDA5F65CE248272CE8AD1F9BC0637AE72C12AE908F01A5247C44EB064') {
    throw new Error('La base del diferencial de cuatro caracteres cambió.');
}
const p4 = JSON.parse(p4Bytes);
const p4Variantes = destino => p4.cambios.find(c => c.destino === destino).variantes;
const authP4 = p4Variantes('BACKEND/' + auth);
const indexP4 = p4Variantes('FRONTEND/assets/' + index)[0].sha256;
const ojoP4 = p4Variantes('FRONTEND/assets/' + ojo)[0].sha256;
const manifiesto = {
    cambios: [
        { grupo: 'Propia', destino: 'BACKEND/' + auth, variantes: [
            { bases: [...pins(authOriginal.toString().replace(/\r\n/g, '\n')), authP4[0].sha256], ...pinAuth },
            { bases: [...pins(authConQuery), authP4[1].sha256], ...pinAuthConQuery }
        ] },
        { grupo: 'Propia', destino: 'FRONTEND/assets/' + index, variantes: [
            { bases: [...new Set([sha(leerAsset(index)), indexP4])], ...publicar(index, actualizarIndice(leerAsset(index))) }
        ] },
        { grupo: 'Ojo', destino: 'FRONTEND/assets/' + ojo, variantes: [
            { bases: [sha(ojoBase), sha(ojoPrevio), ojoP4], ...publicar(ojo, actualizarBundle(ojoBase)) }
        ] }
    ],
    controlesOjo: [
        { destino: 'FRONTEND/assets/faregas-usuarios.api-K1BY2KRd.js',
            bases: ['EAD993D726D24F2FC35945AA28597F896E3AE0CE39F3BD440047DEA5C3880887'] }
    ]
};
const rutas = ['controllers/faregas-usuarios.controller.js','routes/faregas-usuarios.routes.js',
    'services/faregas-auditoria.service.js','services/faregas-credenciales-inventario.service.js'];
for (const ruta of rutas) {
    const carpeta = ['CREDENCIALES_V2_DIFERENCIAL', 'CUSTODIA_V2_SIN_DBA_FINAL/BACKEND'];
    const rutaPaquete = 'backend/modules/faregas/' + ruta;
    const bases = carpeta.map(nombre => {
        const ubicacion = path.join(paquetes, nombre);
        const manifiesto = fs.readFileSync(path.join(ubicacion, 'SHA256SUMS.txt'), 'utf8');
        const digest = sha(fs.readFileSync(path.join(ubicacion, rutaPaquete)));
        if (!manifiesto.split(/\r?\n/).includes(digest + '  ' + rutaPaquete)) throw new Error('Base backend no coincide.');
        return digest;
    });
    manifiesto.controlesOjo.push({ destino: 'BACKEND/modules/faregas/' + ruta, bases: [...new Set(bases)] });
}
console.log(publicar('INTEGRIDAD.json', JSON.stringify(manifiesto, null, 2) + '\n').sha256);

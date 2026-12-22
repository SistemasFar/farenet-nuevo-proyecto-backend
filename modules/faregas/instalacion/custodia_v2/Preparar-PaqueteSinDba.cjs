const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const sha = bytes => createHash('sha256').update(bytes).digest('hex').toUpperCase();
const baseV2 = '22C95CA9B50DCEE8397BAD5925CF095B45300DE3E86583044E1DC3D5F2C0E578';
const baseControlador = '59831229F32A411425F71DF514DC9E16EB0F768173ACAADFDA9DFAE8D94BC260';
const raizModulo = path.resolve(__dirname, '../..');

function reemplazar(original, antes, despues) {
    const i = original.indexOf(antes);
    if (i === -1 || original.indexOf(antes, i + antes.length) !== -1) throw new Error('Ancla de paquete inesperada: ' + antes);
    return original.slice(0, i) + despues + original.slice(i + antes.length);
}

const comandosCopia = String.raw`
function Certificado-Custodia {
    if ($CertificadoRecuperacion -notmatch '^[a-f0-9]{40}$') { throw 'Indique la huella CMS FAREGAS.' }
    $cert = Get-Item -LiteralPath "Cert:\CurrentUser\My\$CertificadoRecuperacion"
    if (!$cert.HasPrivateKey -or $cert.NotAfter -le (Get-Date) -or $cert.NotBefore -gt (Get-Date)) {
        throw 'Certificado CMS sin clave privada utilizable.'
    }
    return $cert
}

function Verificar-CopiaV1 {
    if (!$ArchivoV1) { throw 'Indique el archivo externo cifrado V1.' }
    $cert = Certificado-Custodia
    $paquete = Get-Content -LiteralPath $ArchivoV1 -Raw | ConvertFrom-Json
    $rsa = [Security.Cryptography.X509Certificates.RSACertificateExtensions]::GetRSAPrivateKey($cert)
    if (!$rsa) { throw 'Clave RSA CMS no disponible.' }
    $clave = $null
    try {
        $clave = $rsa.Decrypt([Convert]::FromBase64String($paquete.clave), [Security.Cryptography.RSAEncryptionPadding]::OaepSHA256)
        $salida = [Convert]::ToBase64String($clave) | & $NodeExe $sonda VerificarCopia $CaPostgres $ArchivoV1
        if ($LASTEXITCODE -ne 0) { throw 'No se verifico el resguardo V1.' }
        $evidencia = $salida | ConvertFrom-Json
        if ($evidencia.resultado -cne 'COPIA_V1_VERIFICADA' -or $evidencia.filas -ne 2) {
            throw 'Se esperaban dos filas V1 identicas.'
        }
        $evidencia
    } finally {
        if ($clave) { [Array]::Clear($clave, 0, $clave.Length) }
        $rsa.Dispose()
    }
}

if ($Accion -eq 'ResguardarExterno') {
    if ($Autorizacion -cne 'AUTORIZO_COPIA_EXTERNA_V1' -or !$ArchivoV1) { throw 'Falta autorizacion del resguardo externo.' }
    $cert = Certificado-Custodia
    $publica = [Convert]::ToBase64String($cert.RawData)
    $null = & $NodeExe $sonda CrearCopia $CaPostgres $ArchivoV1 $publica
    if ($LASTEXITCODE -ne 0) { throw 'No se creo el archivo externo cifrado.' }
    Verificar-CopiaV1
    return
}
if ($Accion -eq 'VerificarCopia') {
    Verificar-CopiaV1
    return
}
`;

function preparar(origen, destino) {
    const raiz = path.resolve(origen);
    const salida = path.resolve(destino);
    const carpetas = [
        ['CUSTODIA_V2_SHA256_CORREGIDO', 'D9793EA08AF18D84052D908F7C53A9C1EAA1448EF5883FC6C036EB5168666468'],
        ['CREDENCIALES_V2_DIFERENCIAL', 'E327BED90EF7D447F92653CCA626B6637C1EE0B115DBB9E8B3F57E5345D55B3B'],
        ['CUSTODIA_V2_OJO_DBESOZPI', '88FC742F10E016B151FA4237249537BB2C1E934D11A4700888C42D327519F43F']
    ];
    const fuentes = carpetas.map(([carpeta, firma]) => {
        const prefijo = path.join(raiz, carpeta);
        const manifiesto = fs.readFileSync(path.join(prefijo, 'SHA256SUMS.txt'));
        if (sha(manifiesto) !== firma) throw new Error('Manifiesto base inesperado: ' + carpeta);
        const archivos = new Map();
        for (const linea of manifiesto.toString().trim().split(/\r?\n/)) {
            const [, esperado, ruta] = /^([A-F0-9]{64})  ([\w./-]+)$/.exec(linea) || [];
            if (!ruta || ruta.startsWith('/') || ruta.split('/').includes('..')) throw new Error('Manifiesto inválido');
            const bytes = fs.readFileSync(path.join(prefijo, ruta));
            if (sha(bytes) !== esperado) throw new Error('Archivo base modificado: ' + ruta);
            archivos.set(ruta, bytes);
        }
        return archivos;
    });
    const [custodia, diferencial, ojo] = fuentes;
    const rama = 'backend/modules/faregas/controllers/faregas-usuarios.controller.js';
    const inventario = 'backend/modules/faregas/services/faregas-credenciales-inventario.service.js';
    const nuevoServicio = fs.readFileSync(path.join(raizModulo, 'services/faregas-credencial-custodia.service.js'));
    const nuevoControlador = fs.readFileSync(path.join(raizModulo, 'controllers/faregas-usuarios.controller.js'));
    const nuevoInventario = fs.readFileSync(path.join(raizModulo, 'services/faregas-credenciales-inventario.service.js'));
    const sonda = fs.readFileSync(path.join(__dirname, 'CustodiaV2SinDba.cjs'));

    let instalar = custodia.get('Administrar-CustodiaV2.ps1').toString().replace(/\r\n/g, '\n');
    instalar = reemplazar(instalar, "'Prevalidar','Resguardar','Estado','Instalar','Revertir'", "'Prevalidar','ResguardarExterno','VerificarCopia','Estado','Instalar','Revertir'");
    instalar = reemplazar(instalar, '[string]$Dba,', '[string]$ArchivoV1,');
    instalar = reemplazar(instalar, 'CustodiaV2Aws.cjs', 'CustodiaV2SinDba.cjs');
    instalar = reemplazar(instalar, baseV2, sha(nuevoServicio));
    instalar = reemplazar(instalar, sha(custodia.get('CustodiaV2Aws.cjs')), sha(sonda));
    const bloqueDba = instalar.slice(instalar.indexOf("if ($Accion -eq 'Resguardar') {"), instalar.indexOf('\nAssert-Cerrado\n'));
    instalar = reemplazar(instalar, bloqueDba, comandosCopia);
    instalar = instalar.replaceAll('$null = Consulta ValidarActivacion', '$null = Consulta Prevalidar\n    $null = Verificar-CopiaV1');
    instalar = reemplazar(instalar, 'KEY|RECOVERY_V2)', 'KEY|RECOVERY_V2|V1_INMUTABLE)');
    instalar = reemplazar(instalar, "(Test-Path Env:FAREGAS_CREDENTIAL_VAULT_RECOVERY_V2))", "(Test-Path Env:FAREGAS_CREDENTIAL_VAULT_RECOVERY_V2) -or\n        (Test-Path Env:FAREGAS_CREDENTIAL_VAULT_V1_INMUTABLE))");
    instalar = reemplazar(instalar, 'FAREGAS_CREDENTIAL_VAULT_RECOVERY_V2=true\\r\\n\\z', 'FAREGAS_CREDENTIAL_VAULT_RECOVERY_V2=true\\r\\nFAREGAS_CREDENTIAL_VAULT_V1_INMUTABLE=true\\r\\n\\z');
    instalar = reemplazar(instalar, 'FAREGAS_CREDENTIAL_VAULT_RECOVERY_V2=true`r`n"', 'FAREGAS_CREDENTIAL_VAULT_RECOVERY_V2=true`r`nFAREGAS_CREDENTIAL_VAULT_V1_INMUTABLE=true`r`n"');

    const entrega = [
        new Map([['Administrar-CustodiaV2.ps1', Buffer.from(instalar)], ['CustodiaV2SinDba.cjs', sonda],
            ['faregas-credencial-custodia.service.js', nuevoServicio]]),
        new Map([...diferencial].filter(([ruta]) => ruta.startsWith('backend/'))),
        new Map([['UsuariosView-DBESOZPi.js', ojo.get('UsuariosView-DBESOZPi.js')]])
    ];
    entrega[1].set(rama, nuevoControlador);
    entrega[1].set(inventario, nuevoInventario);
    entrega[1].set('Administrar-Diferencial.ps1', Buffer.from(reemplazar(
        diferencial.get('Administrar-Diferencial.ps1').toString(), baseV2, sha(nuevoServicio))));
    let instalarOjo = reemplazar(ojo.get('Administrar-BundleOjo.ps1').toString(), baseV2, sha(nuevoServicio));
    instalarOjo = reemplazar(instalarOjo, baseControlador, sha(nuevoControlador));
    instalarOjo = reemplazar(instalarOjo, sha(diferencial.get(inventario)), sha(nuevoInventario));
    entrega[2].set('Administrar-BundleOjo.ps1', Buffer.from(instalarOjo));
    fs.mkdirSync(salida);
    for (const [indice, nombre] of ['CUSTODIA', 'BACKEND', 'OJO'].entries()) {
        const carpeta = path.join(salida, nombre);
        const manifiesto = [];
        for (const [ruta, bytes] of entrega[indice]) {
            const archivo = path.join(carpeta, ruta);
            fs.mkdirSync(path.dirname(archivo), { recursive: true });
            fs.writeFileSync(archivo, bytes, { flag: 'wx' });
            manifiesto.push(sha(bytes) + '  ' + ruta);
        }
        const bytes = Buffer.from(manifiesto.join('\r\n') + '\r\n');
        fs.writeFileSync(path.join(carpeta, 'SHA256SUMS.txt'), bytes, { flag: 'wx' });
        console.log(nombre + ' ' + sha(bytes));
    }
}

if (require.main === module) preparar(...process.argv.slice(2));

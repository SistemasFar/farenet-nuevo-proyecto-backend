const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const BACKEND_ROOT = path.resolve(__dirname, '..', '..', '..');

const cargaPdfGeneratorLimpio = (envOverrides = {}) => {
    const modPath = require.resolve('../services/faregas-pdf-generator.service');
    delete require.cache[modPath];
    const prevEnv = {};
    for (const [k, v] of Object.entries(envOverrides)) {
        prevEnv[k] = process.env[k];
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
    }
    const mod = require(modPath);
    const restore = () => {
        delete require.cache[modPath];
        for (const [k, v] of Object.entries(prevEnv)) {
            if (v === undefined) delete process.env[k];
            else process.env[k] = v;
        }
    };
    return { mod, restore };
};

test('env-loader carga CHROME_BIN desde APP_ENV_FILE sin alterar otras variables globales', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'faregas-chrome-env-'));
    const envPath = path.join(tmpDir, 'prevalidacion.env');
    const fakeChrome = path.join(tmpDir, 'chrome.exe');
    fs.writeFileSync(fakeChrome, 'MZ', 'utf8');
    fs.writeFileSync(envPath, [
        'NODE_ENV=development',
        'APP_DATABASE_ENVIRONMENT=DESARROLLO',
        'DB_HOST=127.0.0.1',
        'DB_PORT=5432',
        'DB_NAME=inspeccion',
        'DB_USER=faregas_app_user',
        'DB_PASSWORD=secret',
        'PORT=3001',
        `CHROME_BIN=${fakeChrome}`
    ].join('\r\n'), 'utf8');

    try {
        const out = execFileSync(process.execPath, ['-e', `
            require('./config/env-loader');
            const { detectarNavegador } = require('./modules/faregas/services/faregas-pdf-generator.service');
            console.log(JSON.stringify({
                chromeBin: process.env.CHROME_BIN,
                detectado: detectarNavegador()
            }));
        `], {
            cwd: BACKEND_ROOT,
            env: {
                PATH: process.env.PATH,
                SYSTEMROOT: process.env.SYSTEMROOT,
                TEMP: process.env.TEMP,
                TMP: process.env.TMP,
                APP_ENV_FILE: envPath
            },
            encoding: 'utf8'
        });
        const line = out.trim().split(/\r?\n/).reverse().find((l) => l.startsWith('{'));
        const parsed = JSON.parse(line);
        assert.equal(parsed.chromeBin, fakeChrome);
        assert.equal(parsed.detectado, fakeChrome);
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});

test('generarPdfDesdeHtml lanza MOTOR_PDF_NO_DISPONIBLE si no hay CHROME_BIN ni navegador valido', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'faregas-no-chrome-'));
    const outPdf = path.join(tmpDir, 'out.pdf');
    const { mod, restore } = cargaPdfGeneratorLimpio({
        CHROME_BIN: path.join(tmpDir, 'inexistente.exe'),
        PUPPETEER_EXECUTABLE_PATH: undefined
    });

    try {
        if (!mod.detectarNavegador()) {
            await assert.rejects(
                () => mod.generarPdfDesdeHtml('<html><body>Test</body></html>', outPdf),
                /MOTOR_PDF_NO_DISPONIBLE/
            );
            assert.equal(fs.existsSync(outPdf), false);
        }
    } finally {
        restore();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});

test('generarPdfVersionPersistente conserva PDF ORIGINAL y v2/v3 consecutivos sin parciales al fallar', async (t) => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'faregas-rect-pdf-'));
    const prevRoot = process.env.FAREGAS_RECTIFICACION_PDF_PATH;
    process.env.FAREGAS_RECTIFICACION_PDF_PATH = tmpDir;

    const certPdfPath = require.resolve('../services/faregas-certificado-pdf.service');
    const rectPdfPath = require.resolve('../services/faregas-rectificacion-pdf.service');
    delete require.cache[rectPdfPath];
    const certPdfService = require(certPdfPath);
    const rectPdfService = require(rectPdfPath);

    let failRender = false;
    t.mock.method(certPdfService, 'generarPdfTemporal', async ({ numeroCertificado }) => {
        if (failRender) {
            throw new Error('MOTOR_PDF_NO_DISPONIBLE: falla simulada');
        }
        const pdfTemp = path.join(tmpDir, `tmp-${Date.now()}-${Math.random()}.pdf`);
        fs.writeFileSync(pdfTemp, Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n'));
        return {
            pdfPath: pdfTemp,
            filename: `${numeroCertificado}.pdf`,
            limpiar: () => { if (fs.existsSync(pdfTemp)) fs.unlinkSync(pdfTemp); }
        };
    });

    try {
        const orig = await rectPdfService.generarPdfVersionPersistente({
            html: '<html>v1</html>',
            certificadoId: 13,
            numeroCertificado: 'DG-41-000514',
            numeroVersion: 'v1',
            tipo: 'ORIGINAL'
        });
        const v2 = await rectPdfService.generarPdfVersionPersistente({
            html: '<html>v2</html>',
            certificadoId: 13,
            numeroCertificado: 'DG-41-000514',
            numeroVersion: 'v2',
            tipo: 'RECTIFICADA'
        });
        const v3 = await rectPdfService.generarPdfVersionPersistente({
            html: '<html>v3</html>',
            certificadoId: 13,
            numeroCertificado: 'DG-41-000514',
            numeroVersion: 'v3',
            tipo: 'RECTIFICADA'
        });

        assert.notEqual(orig.pdfPath, v2.pdfPath);
        assert.notEqual(v2.pdfPath, v3.pdfPath);
        assert.equal(fs.existsSync(orig.pdfPath), true);
        assert.equal(fs.existsSync(v2.pdfPath), true);
        assert.equal(fs.existsSync(v3.pdfPath), true);

        // Ante fallo de renderizado no deja archivos parciales
        failRender = true;
        const antes = fs.readdirSync(path.join(tmpDir, '13')).length;
        await assert.rejects(
            () => rectPdfService.generarPdfVersionPersistente({
                html: '<html>v4</html>',
                certificadoId: 13,
                numeroCertificado: 'DG-41-000514',
                numeroVersion: 'v4',
                tipo: 'RECTIFICADA'
            }),
            (err) => err.operacionPdf === 'renderizar' && /MOTOR_PDF_NO_DISPONIBLE/.test(err.message)
        );
        const despues = fs.readdirSync(path.join(tmpDir, '13')).length;
        assert.equal(despues, antes);
    } finally {
        delete require.cache[rectPdfPath];
        if (prevRoot === undefined) delete process.env.FAREGAS_RECTIFICACION_PDF_PATH;
        else process.env.FAREGAS_RECTIFICACION_PDF_PATH = prevRoot;
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});

const chromeReal = process.env.FAREGAS_TEST_CHROME_BIN;
test('Chrome for Testing real genera PDFs validos para las 5 plantillas y versiones consecutivas v1/v2/v3', { skip: !chromeReal }, async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'faregas-real-chrome-'));
    const prevRectPath = process.env.FAREGAS_RECTIFICACION_PDF_PATH;
    process.env.FAREGAS_RECTIFICACION_PDF_PATH = tmpDir;

    const { mod: pdfGen, restore } = cargaPdfGeneratorLimpio({ CHROME_BIN: chromeReal });
    delete require.cache[require.resolve('../services/faregas-certificado-pdf.service')];
    delete require.cache[require.resolve('../services/faregas-rectificacion-pdf.service')];
    const rectPdfService = require('../services/faregas-rectificacion-pdf.service');

    const glpAnual = require('../templates/glp-anual.template');
    const glpInicial = require('../templates/glp-inicial.template');
    const gnvAnual = require('../templates/gnv-anual.template');
    const gnvInicial = require('../templates/gnv-inicial.template');
    const conformidad = require('../templates/conformidad.template');

    const sample = {
        cabecera: { numero_certificado: 'DG-41-PRUEBA', fecha_emision: '2026-12-14', cliente_nombre: 'QA PRUEBA', entidad_certificadora_nombre: 'FAREGAS', lugar_emision: 'SURCO' },
        vehiculo: { placa: 'QA1234', combustible: 'GLP', numero_ruedas: '4', marca: 'TOYOTA', modelo: 'YARIS', anio_fabricacion: '2022' },
        glp: { vigencia_hasta: '2027-12-14', taller_razon_social: 'TALLER QA', taller_direccion: 'LIMA' },
        gnv: { vigencia_hasta: '2027-12-14', taller_razon_social: 'TALLER QA', taller_direccion: 'LIMA', numero_chip: 'CHIP123' },
        conformidad: { tipo_conformidad: 'CONFORMIDAD', tipo_tramite: 'MODIFICACION', motivo: 'QA', descripcion: 'PRUEBA', uso_original_vehiculo: 'PARTICULAR' },
        componentes: [{ orden: 1, componente: 'CILINDRO', marca: 'QA', modelo: 'M1', capacidad_litros: '52.5', mes_fabricacion: 10, anio_fabricacion: 2022, numero_serie: 'SER1' }],
        verificaciones: [{ codigo: '1', cumple: true }],
        titulares: [{ nombre_razon_social: 'TITULAR QA', tipo_documento: 'DNI', nro_documento: '12345678' }]
    };

    try {
        for (const fn of [glpAnual, glpInicial, gnvAnual, gnvInicial, conformidad]) {
            const renderer = typeof fn === 'function' ? fn : Object.values(fn).find((v) => typeof v === 'function');
            const out = path.join(tmpDir, `tpl-${Math.random()}.pdf`);
            await pdfGen.generarPdfDesdeHtml(renderer(sample), out);
            const buf = fs.readFileSync(out);
            assert.equal(buf.subarray(0, 5).toString('ascii'), '%PDF-');
            assert.ok(buf.length > 10000);
        }

        const orig = await rectPdfService.generarPdfVersionPersistente({
            html: glpAnual(sample), certificadoId: 99, numeroCertificado: 'DG-41-PRUEBA', numeroVersion: 'v1', tipo: 'ORIGINAL'
        });
        const v2 = await rectPdfService.generarPdfVersionPersistente({
            html: glpAnual({ ...sample, vehiculo: { ...sample.vehiculo, numero_ruedas: '6' } }),
            certificadoId: 99, numeroCertificado: 'DG-41-PRUEBA', numeroVersion: 'v2', tipo: 'RECTIFICADA'
        });
        const v3 = await rectPdfService.generarPdfVersionPersistente({
            html: glpAnual({ ...sample, vehiculo: { ...sample.vehiculo, numero_ruedas: '4', combustible: 'BICOMBUSTIBLE' } }),
            certificadoId: 99, numeroCertificado: 'DG-41-PRUEBA', numeroVersion: 'v3', tipo: 'RECTIFICADA'
        });

        for (const p of [orig.pdfPath, v2.pdfPath, v3.pdfPath]) {
            const head = fs.readFileSync(p).subarray(0, 5).toString('ascii');
            assert.equal(head, '%PDF-');
        }
    } finally {
        restore();
        delete require.cache[require.resolve('../services/faregas-certificado-pdf.service')];
        delete require.cache[require.resolve('../services/faregas-rectificacion-pdf.service')];
        if (prevRectPath === undefined) delete process.env.FAREGAS_RECTIFICACION_PDF_PATH;
        else process.env.FAREGAS_RECTIFICACION_PDF_PATH = prevRectPath;
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});


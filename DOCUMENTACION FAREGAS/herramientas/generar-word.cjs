// Uso: node "DOCUMENTACION FAREGAS/herramientas/generar-word.cjs" [parte-del-nombre]
// Convierte los textos de fuente/ y SQL/ en documentos Word con el mismo diseño. Edite el .md y vuelva a ejecutarlo.
// Con LibreOffice instalado, el índice sale con números de página. Sin él, se completan en Word: clic derecho > Actualizar campos.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const {
    AlignmentType, BookmarkEnd, BookmarkStart, BorderStyle, Document, ExternalHyperlink, Footer, Header, HeadingLevel, ImageRun, InternalHyperlink,
    LevelFormat, LineRuleType, Packer, PageNumber, PageOrientation, Paragraph, ShadingType, Table, TableCell, TableLayoutType, TableOfContents,
    TableRow, TabStopType, TextRun, VerticalAlign, WidthType
} = require('docx');

const DOCS = path.resolve(__dirname, '..');
const FECHA = '23 de diciembre de 2026';
const AZUL = '0B2E6B', DORADO = 'F5B800', GRIS = '475569', LINEA = 'CBD5E1';
const TEXTO = 'Calibri', CODIGO = 'Consolas';
const h = true; // Hoja horizontal, para las tablas anchas.

const DOCUMENTOS = [
    ['fuente/README.md', '00_INDICE_GENERAL', 'Punto de partida de toda la documentación'],
    ['fuente/01_ARQUITECTURA.md', '01_ARQUITECTURA', 'Cómo está construido el sistema'],
    ['fuente/02_INSTALACION_LOCAL.md', '02_INSTALACION_LOCAL', 'De una PC vacía al sistema funcionando'],
    ['fuente/03_SEGURIDAD_Y_PERMISOS.md', '03_SEGURIDAD_Y_PERMISOS', 'Ingreso, perfiles, sedes y protección de datos'],
    ['fuente/04_CERTIFICADOS.md', '04_CERTIFICADOS', 'Emisión, esquela, rectificación y duplicado'],
    ['fuente/05_FACTURACION_Y_CAJA.md', '05_FACTURACION_Y_CAJA', 'Comprobantes, pagos, anulaciones y devoluciones'],
    ['fuente/06_CHIPS.md', '06_CHIPS', 'Almacén central, sedes, Kardex y ventas'],
    ['fuente/07_CORRELATIVOS.md', '07_CORRELATIVOS', 'Números, hojas y stickers de los certificados'],
    ['fuente/08_AWS_RESPALDO_Y_RECUPERACION.md', '08_AWS_RESPALDO_Y_RECUPERACION', 'Publicar, respaldar y recuperar el sistema'],
    ['fuente/09_PRUEBAS.md', '09_PRUEBAS', 'Cómo probar el sistema y resultados'],
    ['fuente/10_ERRORES_CONOCIDOS.md', '10_ERRORES_CONOCIDOS', 'Causas y soluciones'],
    ['fuente/11_HISTORIAL_DE_CAMBIOS.md', '11_HISTORIAL_DE_CAMBIOS', 'Etapas del desarrollo y cambios recientes'],
    ['fuente/ENDPOINTS.md', '12_CATALOGO_DE_ENDPOINTS', 'Todas las rutas de la API', h],
    ['fuente/PERMISOS.md', '13_PERMISOS_Y_PERFILES', 'Quién recibe cada permiso al instalar', h],
    ['SQL/README_SQL.md', '14_BASE_DE_DATOS_INSTALACION', 'Crear, comprobar y diagnosticar la base'],
    ['SQL/DICCIONARIO_DATOS.md', '15_DICCIONARIO_DE_DATOS', 'Tablas, columnas, relaciones e índices', h],
    ['SQL/HISTORIAL_MIGRACIONES.md', '16_HISTORIAL_DE_MIGRACIONES', 'Cambios de la base de datos'],
    ['fuente/INFORME_CONSOLIDACION_20261222.md', 'INFORME_CONSOLIDACION_20261222', 'Evidencias y resultados']
];
const WORD = new Map(DOCUMENTOS.map(([md, word]) => [md, `${word}.docx`]));

const ancla = (texto) => texto.toLowerCase().replace(/`/g, '').replace(/[^\p{L}\p{N}_\- ]/gu, '').trim().replace(/ /g, '-');
const plano = (texto) => texto.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*\*|`/g, '');
// Word admite marcadores de hasta 40 caracteres y sin espacios.
const marcador = (texto) => `m_${ancla(texto).normalize('NFD').replace(/[^a-z0-9_]/g, '_')}`.slice(0, 40);

/** Negrita, código y enlaces dentro de una línea. */
function linea(texto, doc, base = {}) {
    const piezas = [];
    const patron = /\*\*(.+?)\*\*|`([^`]+)`|\[((?:`[^`]*`|[^\]])+)\]\(([^)]+)\)/g;
    let desde = 0;
    const poner = (t) => { if (t) piezas.push(new TextRun({ ...base, text: t })); };
    for (const m of texto.matchAll(patron)) {
        poner(texto.slice(desde, m.index));
        desde = m.index + m[0].length;
        if (m[1]) piezas.push(...linea(m[1], doc, { ...base, bold: true }));
        else if (m[2]) piezas.push(new TextRun({ ...base, text: m[2], font: CODIGO, size: (base.size || 22) - 2, color: base.color || '1E3A5F' }));
        else {
            const [ruta, seccion] = m[4].split('#');
            const destino = path.posix.normalize(path.posix.join(path.posix.dirname(doc.md), decodeURI(ruta)));
            // Si el texto del enlace es el nombre del .md, se muestra el del Word.
            const nombre = WORD.has(destino) && /^[\w/]+(\.md)?$/.test(plano(m[3])) && /[A-Z]{3}/.test(m[3]) ? WORD.get(destino).replace('.docx', '') : plano(m[3]);
            const children = [new TextRun({ ...base, text: nombre, color: '0B5CAD', underline: {} })];
            if (!ruta) {
                piezas.push(doc.anclas.has(seccion) ? new InternalHyperlink({ anchor: doc.anclas.get(seccion), children }) : new TextRun({ ...base, text: plano(m[3]) }));
            } else if (/^https?:/.test(ruta)) piezas.push(new ExternalHyperlink({ link: m[4], children }));
            else piezas.push(new ExternalHyperlink({ link: encodeURI(WORD.get(destino) || destino), children }));
        }
    }
    poner(texto.slice(desde));
    return piezas;
}

const celdasDe = (fila) => fila.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));

/** Reparte el ancho según el contenido, sin partir la palabra más larga de cada columna si hay lugar. */
function anchos(filas, total) {
    const largo = (t) => [...plano(t)].length * (t.includes('`') ? 1.12 : 1);
    const datos = filas[0].map((_, i) => {
        const columna = filas.map((f) => f[i] || '');
        return {
            min: Math.max(...columna.map((t, n) => (n ? 1 : 1.12) * Math.max(...plano(t).split(/\s+/).map((p) => p.length * (t.includes('`') ? 1.12 : 1))))) * 108 + 260,
            ideal: Math.min(Math.max(...columna.map(largo)), 70) * 104 + 260
        };
    });
    const suma = (k) => datos.reduce((s, d) => s + d[k], 0);
    let r;
    if (suma('ideal') <= total) r = datos.map((d) => d.ideal * (total / suma('ideal')));
    else if (suma('min') <= total) {
        const peso = datos.map((d) => Math.sqrt(Math.max(d.ideal - d.min, 0)));
        const pesos = peso.reduce((a, b) => a + b, 0) || 1;
        r = datos.map((d, i) => d.min + (total - suma('min')) * peso[i] / pesos);
    } else {
        const tope = total * 0.5, corto = datos.map((d) => Math.min(d.min, tope)), s = corto.reduce((a, b) => a + b, 0);
        r = corto.map((c) => c * total / s);
    }
    r = r.map(Math.floor);
    r[r.length - 1] += total - r.reduce((a, b) => a + b, 0);
    return r;
}

function tabla(filas, doc) {
    let cabecera = celdasDe(filas[0]);
    let cuerpo = filas.slice(2).map(celdasDe);
    const usadas = cabecera.map((_, i) => cuerpo.some((f) => f[i])); // Una columna vacía en todas las filas no aporta nada.
    cabecera = cabecera.filter((_, i) => usadas[i]);
    cuerpo = cuerpo.map((f) => f.filter((_, i) => usadas[i]));
    const sinTitulo = cabecera.every((c) => !c);
    const ancho = anchos([cabecera, ...cuerpo], doc.ancho);
    const borde = { style: BorderStyle.SINGLE, size: 4, color: LINEA };
    const celda = (texto, i, opciones) => new TableCell({
        columnSpan: opciones.columnas, width: { size: opciones.columnas ? doc.ancho : ancho[i], type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER,
        margins: { top: 60, bottom: 60, left: 110, right: 110 },
        shading: { type: ShadingType.CLEAR, color: 'auto', fill: opciones.fondo },
        children: [new Paragraph({ keepNext: opciones.unir, spacing: { before: 0, after: 0 }, children: linea(texto, doc, { size: 19, ...opciones.letra }) })]
    });
    const grupo = (f) => f.length > 1 && /^\*\*[^*]+\*\*$/.test(f[0]) && f.slice(1).every((c) => !c); // Subtítulo dentro de la tabla.
    // Una tabla corta no se parte entre dos páginas. En una larga no quedan solas ni la primera ni la última fila.
    const junta = (n) => n < cuerpo.length - 1 && (cuerpo.length <= 7 || n === 0 || n === cuerpo.length - 2);
    const filaTitulo = new TableRow({ tableHeader: true, cantSplit: true, children: cabecera.map((t, i) =>
        celda(t, i, { fondo: AZUL, unir: true, letra: { bold: true, color: 'FFFFFF' } })) });
    return new Table({
        width: { size: doc.ancho, type: WidthType.DXA }, columnWidths: ancho, layout: TableLayoutType.FIXED,
        borders: { top: borde, bottom: borde, left: borde, right: borde, insideHorizontal: borde, insideVertical: borde },
        rows: [...(sinTitulo ? [] : [filaTitulo]), ...cuerpo.map((f, n) => new TableRow({ cantSplit: true, children: grupo(f) ? [celda(f[0], 0, { fondo: 'E3EAF5', unir: n < cuerpo.length - 1, letra: { color: AZUL }, columnas: f.length })] : cabecera.map((_, i) =>
            celda(f[i] || '', i, { fondo: n % 2 ? 'F5F8FC' : 'FFFFFF', unir: junta(n) })) }))]
    });
}

function codigo(lineas) {
    const borde = (color, size) => ({ style: BorderStyle.SINGLE, size, color, space: 6 });
    return lineas.map((t, i) => new Paragraph({
        keepNext: i < lineas.length - 1 && lineas.length < 30, keepLines: true, alignment: AlignmentType.LEFT,
        shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F1F5F9' }, border: { left: borde(DORADO, 18) },
        indent: { left: 160 }, spacing: { before: i ? 0 : 60, after: i === lineas.length - 1 ? 180 : 0, line: 252, lineRule: LineRuleType.AUTO },
        children: [new TextRun({ text: t || ' ', font: CODIGO, size: 18 })]
    }));
}

const tamanoPng = (datos) => [datos.readUInt32BE(16), datos.readUInt32BE(20)];
function imagen(archivo, alt, anchoPx) {
    const data = fs.readFileSync(archivo), [w, alto] = tamanoPng(data);
    return new ImageRun({ type: 'png', data, transformation: { width: anchoPx, height: Math.round(anchoPx * alto / w) },
        altText: { name: path.basename(archivo), title: alt, description: alt } });
}

/** Convierte el cuerpo del .md en párrafos y tablas de Word. */
function cuerpo(lineas, doc) {
    const salida = [];
    const parrafo = (texto, extra = {}) => salida.push(new Paragraph({ children: linea(texto, doc), ...extra }));
    for (let i = 0; i < lineas.length; i += 1) {
        const t = lineas[i];
        const titulo = /^(#{2,4}) (.+)$/.exec(t);
        if (!t.trim()) continue;
        if (titulo) {
            // El índice de enlaces del .md se reemplaza por el índice de Word.
            if (ancla(titulo[2]) === 'índice') { while (i + 1 < lineas.length && !/^## /.test(lineas[i + 1])) i += 1; continue; }
            doc.marca += 1; // Bookmark repite el identificador y Word podría marcar el archivo como dañado.
            const nivel = titulo[1].length - 1, id = marcador(titulo[2]);
            salida.push(new Paragraph({ heading: HeadingLevel[`HEADING_${nivel}`], children: [new BookmarkStart(id, doc.marca), new TextRun(plano(titulo[2])), new BookmarkEnd(doc.marca)] }));
        } else if (t.startsWith('```')) {
            const bloque = [];
            for (i += 1; !lineas[i].startsWith('```'); i += 1) bloque.push(lineas[i]);
            salida.push(...codigo(bloque));
        } else if (t.startsWith('|')) {
            const filas = [];
            for (; i < lineas.length && lineas[i].startsWith('|'); i += 1) filas.push(lineas[i]);
            i -= 1;
            salida.push(tabla(filas, doc), new Paragraph({ spacing: { before: 0, after: 60, line: 120, lineRule: LineRuleType.EXACT }, children: [] }));
        } else if (/^!\[/.test(t)) {
            const [, alt, ruta] = /^!\[([^\]]*)\]\(([^)]+)\)/.exec(t);
            salida.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 120, after: 200 },
                children: [imagen(path.join(DOCS, path.dirname(doc.md), ruta), alt, 620)] }));
        } else if (/^- /.test(t)) {
            parrafo(t.slice(2), { numbering: { reference: 'vinetas', level: 0 }, spacing: { before: 0, after: 80 } });
        } else if (/^\d+\. /.test(t)) {
            if (/^1\. /.test(t)) doc.lista += 1;
            parrafo(t.replace(/^\d+\. /, ''), { numbering: { reference: 'pasos', level: 0, instance: doc.lista }, spacing: { before: 0, after: 80 } });
        } else {
            const siguiente = lineas.slice(i + 1).find((x) => x.trim()) || '';
            parrafo(t, { keepNext: /^(\||```|- |1\. )/.test(siguiente) });
        }
    }
    return salida;
}

const fuente = (size, color, extra = {}) => ({ font: TEXTO, size, color, ...extra });

function construir([md, nombre, subtitulo, horizontal], paginas) {
    const lineas = fs.readFileSync(path.join(DOCS, md), 'utf8').replace(/\r\n/g, '\n').split('\n');
    const titulo = plano(lineas.find((x) => x.startsWith('# ')).slice(2));
    const titulos = [];
    let dentro = false;
    for (const x of lineas) {
        if (x.startsWith('```')) dentro = !dentro;
        const m = !dentro && /^(#{2,3}) (.+)$/.exec(x);
        if (m && ancla(m[2]) !== 'índice') titulos.push({ level: m[1].length - 1, title: plano(m[2]), href: marcador(m[2]) });
    }
    const doc = { md, ancho: horizontal ? 14570 : 9638, lista: 0, marca: 0, anclas: new Map(titulos.map((x) => [ancla(x.title), x.href])) };
    const resto = lineas.slice(lineas.findIndex((x) => x.startsWith('# ')) + 1);
    const pie = (children) => new Paragraph({ style: 'Pie', spacing: { before: 0, after: 0 }, tabStops: [{ type: TabStopType.RIGHT, position: doc.ancho }], children });
    const gris = (o) => new TextRun({ ...o, size: 17, color: GRIS });
    const conIndice = titulos.length > 2;
    class Indice extends TableOfContents { // La librería fija el número de página a 9026 y no llega al margen.
        getTabStopsForLevel() { return [{ type: TabStopType.RIGHT, position: doc.ancho, leader: 'dot' }]; }
    }
    const documento = new Document({
        creator: 'FAREGAS', title: `FAREGAS. ${titulo}`, description: subtitulo, lastModifiedBy: 'FAREGAS',
        styles: {
            default: {
                document: { run: fuente(22, '1F2937', { language: { value: 'es-PE' } }), paragraph: { spacing: { before: 0, after: 140, line: 276, lineRule: LineRuleType.AUTO } } },
                title: { run: fuente(56, AZUL, { bold: true }), paragraph: { spacing: { before: 360, after: 60 }, keepNext: true } },
                heading1: { run: fuente(32, AZUL, { bold: true }), paragraph: { spacing: { before: 360, after: 140 }, keepNext: true,
                    border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: DORADO, space: 4 } } } },
                heading2: { run: fuente(26, '174F91', { bold: true }), paragraph: { spacing: { before: 280, after: 100 }, keepNext: true } },
                heading3: { run: fuente(23, GRIS, { bold: true }), paragraph: { spacing: { before: 200, after: 80 }, keepNext: true } }
            },
            paragraphStyles: [{ id: 'Pie', name: 'Pie', basedOn: 'Normal', run: { size: 17, color: GRIS } }, ...[1, 2].map((n) => ({ id: `TOC${n}`, name: `toc ${n}`, basedOn: 'Normal', next: 'Normal',
                run: n === 1 ? { bold: true, color: AZUL } : { size: 20 }, paragraph: { spacing: { before: n === 1 ? 80 : 0, after: 30 }, indent: { left: (n - 1) * 280 },
                    tabStops: [{ type: TabStopType.RIGHT, position: doc.ancho, leader: 'dot' }] } }))]
        },
        numbering: { config: [
            { reference: 'vinetas', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 500, hanging: 260 } }, run: { color: AZUL } } }] },
            { reference: 'pasos', levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 560, hanging: 360 } }, run: { bold: true, color: AZUL } } }] }
        ] },
        sections: [{
            properties: { titlePage: true, page: {
                size: { width: 11906, height: 16838, orientation: horizontal ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT },
                margin: { top: 1300, bottom: 1134, left: 1134, right: 1134, header: 560, footer: 500 }
            } },
            headers: { first: new Header({ children: [pie([])] }), default: new Header({ children: [new Paragraph({
                spacing: { before: 0, after: 0 }, tabStops: [{ type: TabStopType.RIGHT, position: doc.ancho }],
                border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: LINEA, space: 4 } },
                children: [gris({ text: 'FAREGAS', bold: true }), gris({ text: `\t${titulo}` })] })] }) },
            footers: Object.fromEntries(['first', 'default'].map((k) => [k, new Footer({ children: [
                pie([gris({ text: `Actualizado el ${FECHA}` }), gris({ text: '\tPágina ' }), gris({ children: [PageNumber.CURRENT] }), gris({ text: ' de ' }), gris({ children: [PageNumber.TOTAL_PAGES] })])] })])),
            children: [
                new Paragraph({ spacing: { before: 0, after: 0 }, children: [imagen(path.join(DOCS, 'fuente/imagenes/faregas_logo.png'), 'Logotipo de FAREGAS', 250)] }),
                new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(titulo)] }),
                new Paragraph({ spacing: { before: 0, after: 300 }, border: { bottom: { style: BorderStyle.SINGLE, size: 18, color: DORADO, space: 10 } },
                    children: [new TextRun({ text: subtitulo, size: 26, color: GRIS })] }),
                ...(conIndice ? [
                    new Paragraph({ spacing: { before: 200, after: 120 }, keepNext: true, children: [new TextRun({ text: 'Contenido', bold: true, size: 30, color: AZUL })] }),
                    new Indice('Contenido', { hyperlink: true, headingStyleRange: '1-2', cachedEntries: titulos.map((x, i) => ({ ...x, page: paginas?.[i] })) }),
                    new Paragraph({ pageBreakBefore: true, spacing: { before: 0, after: 0, line: 20, lineRule: LineRuleType.EXACT }, children: [] })
                ] : []),
                ...cuerpo(resto, doc)
            ]
        }]
    });
    return { documento, titulos: conIndice ? titulos : [], nombre };
}

/** Páginas de cada título, leídas de un PDF temporal. Sin LibreOffice devuelve null. */
function paginasDe(archivo, titulos) {
    const carpeta = path.dirname(archivo);
    try {
        execFileSync('soffice', [`-env:UserInstallation=file://${carpeta}/perfil`, '--headless', '--convert-to', 'pdf', '--outdir', carpeta, archivo], { stdio: 'ignore' });
        const hojas = execFileSync('pdftotext', ['-layout', archivo.replace(/docx$/, 'pdf'), '-'], { maxBuffer: 1 << 28 }).toString().split('\f')
            .map((x) => x.split('\n').map((l) => l.trim().replace(/\s+/g, ' ')));
        let hoja = hojas.findIndex((x, i) => i > 0 && x.includes(titulos[0].title)), fila = 0;
        return titulos.map(({ title }) => {
            for (let p = hoja; p < hojas.length; p += 1) {
                const f = hojas[p].indexOf(title, p === hoja ? fila : 0);
                if (f >= 0) { hoja = p; fila = f + 1; return p + 1; }
            }
            return undefined;
        });
    } catch { return null; }
}

(async () => {
    const filtro = process.argv[2] || '';
    for (const datos of DOCUMENTOS.filter(([md, word]) => `${md} ${word}`.toLowerCase().includes(filtro.toLowerCase()))) {
        let r = construir(datos);
        let paginas = null;
        if (r.titulos.length) {
            const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'word-'));
            const prueba = path.join(temporal, 'a.docx');
            fs.writeFileSync(prueba, await Packer.toBuffer(construir(datos, r.titulos.map(() => 1)).documento));
            paginas = paginasDe(prueba, r.titulos);
            fs.rmSync(temporal, { recursive: true, force: true });
            r = construir(datos, paginas);
        }
        fs.writeFileSync(path.join(DOCS, `${r.nombre}.docx`), await Packer.toBuffer(r.documento));
        console.log(`${r.nombre}.docx${paginas ? `, ${paginas.filter(Boolean).length} de ${r.titulos.length} títulos con página` : ''}`);
    }
})().catch((error) => { console.error(error); process.exit(1); });

// Leer materiales (PDF, Excel, texto) y generar PDFs desde HTML.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import ExcelJS from 'exceljs';
import { config } from './config.js';

export async function leerArchivo(ruta, { desde = 1, hasta, max = 20000 } = {}) {
  const archivo = path.resolve(ruta);
  if (!fs.existsSync(archivo)) throw new Error(`No existe: ${archivo}`);
  const ext = path.extname(archivo).toLowerCase();
  let texto;
  if (ext === '.pdf') texto = await leerPdf(archivo, desde, hasta);
  else if (ext === '.xlsx') texto = await leerExcel(archivo);
  else if (['.txt', '.md', '.html', '.htm', '.csv', '.json'].includes(ext)) texto = fs.readFileSync(archivo, 'utf8');
  else throw new Error(`Formato no soportado: ${ext} (usa PDF, XLSX o texto)`);
  return texto.length > max ? texto.slice(0, max) + `\n… [recortado: ${texto.length} caracteres en total]` : texto;
}

async function leerPdf(archivo, desde, hasta) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(archivo)), verbosity: 0 }).promise;
  const fin = Math.min(Number(hasta || doc.numPages), doc.numPages);
  const salida = [`[${path.basename(archivo)}: ${doc.numPages} páginas]`];
  for (let p = Number(desde); p <= fin; p++) {
    const { items } = await (await doc.getPage(p)).getTextContent();
    // pdf.js devuelve trozos sueltos: los unimos en líneas según su altura (y)
    const lineas = [];
    let linea = '', y = null;
    for (const it of items) {
      const yy = Math.round(it.transform[5]);
      if (y !== null && Math.abs(yy - y) > 2) { lineas.push(linea); linea = ''; }
      linea += it.str; y = yy;
    }
    lineas.push(linea);
    salida.push(`\n--- página ${p} ---\n` + lineas.filter((l) => l.trim()).join('\n'));
  }
  return salida.join('\n');
}

async function leerExcel(archivo) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(archivo);
  const salida = [];
  wb.eachSheet((hoja) => {
    salida.push(`\n=== Hoja: ${hoja.name}`);
    hoja.eachRow({ includeEmpty: false }, (fila) => {
      const celdas = [];
      fila.eachCell({ includeEmpty: false }, (c) => {
        let v = c.value;
        if (v && typeof v === 'object') {
          v = v.result ?? v.text ?? (v.richText ? v.richText.map((t) => t.text).join('') : v.formula ? '=' + v.formula : JSON.stringify(v));
        }
        if (v !== null && v !== undefined && String(v).trim()) celdas.push(`${c.address}=${String(v).replace(/\s+/g, ' ')}`);
      });
      if (celdas.length) salida.push(celdas.join(' | '));
    });
  });
  return salida.join('\n');
}

// HTML local → PDF A4 con pie de página numerado (usa el mismo navegador, sin ventana).
export async function generarPdf(html, salida, pie = '') {
  const entrada = path.resolve(html);
  if (!fs.existsSync(entrada)) throw new Error(`No existe: ${entrada}`);
  const destino = path.resolve(salida);
  const escapar = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const browser = await chromium.launch({
    channel: config.navegador === 'chromium' ? undefined : config.navegador,
    headless: true,
  });
  try {
    const page = await browser.newPage();
    await page.goto('file:///' + entrada.replace(/\\/g, '/'), { waitUntil: 'load' });
    await page.pdf({
      path: destino, format: 'A4', printBackground: true, preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: `<div style="width:100%;font-size:8px;color:#555;padding:0 2cm;display:flex;justify-content:space-between">
        <span>${escapar(pie)}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
    });
  } finally {
    await browser.close();
  }
  return { pdf: destino, bytes: fs.statSync(destino).size };
}

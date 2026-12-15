import { DEFAULT_STYLE, edgePath, MAP_STYLES, MAX_MAP_IMAGE_DATA, nodeFont, validateMap } from './map.js';
import { generateMap } from './generate.js';
import { extractPdfLines, pdfOutline } from './pdf-outline.js';
import { insertPdfFigures, readPdfFigures, readPdfRegions } from './pdf-figures.js';
import { generateSlideMap } from './slides.js';
import { planStudyGuide } from './study-guide.js';
import { formulaSvg } from './math.js';

const ATTACHMENT = 'clareia-mapa.json';
const MAX_FILE = 30 * 1024 * 1024;
const MAX_PAGES = 200;

async function openPdf(file) {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false, useWasm: false, disableFontFace: true });
  try {
    return { pdf: await task.promise, task, ops: pdfjs.OPS };
  } catch (error) {
    await task.destroy();
    if (error.name === 'PasswordException') throw new Error('Remova a senha do PDF antes de abrir o arquivo.');
    throw new Error('Não foi possível ler o PDF. Verifique se ele abre em um leitor de PDF.');
  }
}

async function readPdf(file, onlyMap) {
  const { pdf, task, ops } = await openPdf(file);
  try {
    const attachments = await pdf.getAttachments();
    const attachmentId = [...(attachments ?? [])].find(([id, metadata]) =>
      id === ATTACHMENT || metadata.filename === ATTACHMENT)?.[0];
    if (attachmentId) {
      try {
        const data = await pdf.getAttachmentContent(attachmentId);
        if (!data || data.byteLength > MAX_FILE) throw new Error();
        const saved = JSON.parse(new TextDecoder().decode(data));
        if (saved.version !== 1 || saved.format !== 'clareia') throw new Error();
        const theme = ['light', 'dark'].includes(saved.theme) ? saved.theme : undefined;
        return { root: validateMap(saved.root), style: MAP_STYLES.includes(saved.style) ? saved.style : DEFAULT_STYLE, theme };
      } catch {
        throw new Error('Os dados editáveis deste PDF estão incompletos ou usam uma versão incompatível.');
      }
    }
    if (onlyMap) throw new Error('Este PDF não tem um mapa editável do Clareia. Use “Gerar de arquivo” para extrair o texto.');
    if (pdf.numPages > MAX_PAGES) throw new Error('Divida o PDF em arquivos de até 200 páginas para gerar um mapa.');
    const pages = [];
    const budget = { bytes: MAX_MAP_IMAGE_DATA, count: 0 };
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const { items } = await page.getTextContent();
      const width = page.view[2] - page.view[0];
      const height = page.view[3] - page.view[1];
      const landscape = width / height >= 1.35;
      const lines = extractPdfLines(page, items, landscape && pdf.numPages >= 3);
      pages.push({ landscape, lines, width });
      page.cleanup();
    }
    let guide = planStudyGuide(pages);
    if (guide) {
      budget.maxCount = 48;
      budget.maxImageData = Math.floor(MAX_MAP_IMAGE_DATA / budget.maxCount);
      for (const index of guide.daysWithoutTextFormulas) {
        const page = await pdf.getPage(index + 1);
        const data = pages[index];
        const figures = await readPdfFigures(page, ops, budget);
        if (figures.length) data.lines = insertPdfFigures(data.lines, figures, data.width);
        page.cleanup();
      }
      guide = planStudyGuide(pages);
      for (const [index, regions] of guide.regions) {
        const page = await pdf.getPage(index + 1);
        await readPdfRegions(page, regions, budget);
        page.cleanup();
      }
      return { generatedMap: guide.root };
    }
    for (const [index, data] of pages.entries()) {
      const page = await pdf.getPage(index + 1);
      const figures = await readPdfFigures(page, ops, budget);
      if (figures.length) data.lines = insertPdfFigures(data.lines, figures, data.width);
      page.cleanup();
    }
    const slideMap = generateSlideMap(pages, file.name);
    return slideMap ? { generatedMap: slideMap } : pdfOutline(pages.map(page => page.lines));
  } finally {
    await task.destroy();
  }
}

function docxOutline(html) {
  const document = new DOMParser().parseFromString(html, 'text/html');
  const lines = [];
  function visit(element, depth = 0) {
    if (/^H[1-6]$/.test(element.tagName)) {
      lines.push('#'.repeat(Number(element.tagName[1])) + ' ' + element.textContent.trim());
    } else if (element.matches('li')) {
      const children = [...element.children].filter(child => child.matches('ul, ol'));
      const label = [...element.childNodes].filter(child => !children.includes(child)).map(child => child.textContent).join(' ');
      lines.push('  '.repeat(depth) + '- ' + label.trim());
      children.forEach(child => visit(child, depth + 1));
    } else if (element.matches('p, tr')) {
      lines.push(element.textContent.trim(), '');
    } else {
      [...element.children].forEach(child => visit(child, depth));
    }
  }
  visit(document.body);
  return lines.join('\n');
}

export async function importFile(file, onlyMap = false) {
  if (file.size > MAX_FILE) throw new Error('Escolha um arquivo de até 30 MB.');
  const extension = file.name.toLowerCase().split('.').at(-1);
  if (extension === 'pdf') {
    const data = await readPdf(file, onlyMap);
    if (data.root) return { ...data, restored: true };
    if (data.generatedMap) return { root: data.generatedMap, restored: false };
    return { root: generateMap(data.text, file.name, data.figures), restored: false };
  }
  if (onlyMap) throw new Error('Escolha um PDF salvo pelo Clareia.');
  if (extension === 'docx') {
    const { default: mammoth } = await import('mammoth/mammoth.browser.js');
    const html = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() }, {
      convertImage: mammoth.images.imgElement(() => Promise.resolve({ src: '' }))
    });
    return { root: generateMap(docxOutline(html.value), file.name), restored: false };
  }
  if (['txt', 'md', 'markdown'].includes(extension)) {
    return { root: generateMap(await file.text(), file.name), restored: false };
  }
  throw new Error('Use um arquivo PDF, DOCX, TXT ou Markdown.');
}

export async function exportPdf(root, diagram, { style, theme, background, palette }) {
  const { PDFDocument } = await import('pdf-lib');
  const canvas = document.createElement('canvas');
  const scale = Math.min(2.5, 8192 / Math.max(diagram.width, diagram.height),
    Math.sqrt(16_000_000 / (diagram.width * diagram.height)));
  canvas.width = Math.ceil(diagram.width * scale);
  canvas.height = Math.ceil(diagram.height * scale);
  const context = canvas.getContext('2d');
  context.scale(scale, scale);
  context.fillStyle = background;
  context.fillRect(0, 0, diagram.width, diagram.height);
  context.lineWidth = 2;
  const formulas = [];
  for (const edge of diagram.edges) {
    context.strokeStyle = edge.child.theme.accent;
    context.stroke(new Path2D(edgePath(edge)));
  }
  for (const node of diagram.nodes) {
    const { fill, border, ink } = palette.get(node.node.id);
    const left = node.x - node.width / 2;
    const top = node.y - node.height / 2;
    context.beginPath();
    context.roundRect(left, top, node.width, node.height, 11);
    context.fillStyle = fill;
    context.fill();
    context.lineWidth = 1.5;
    context.strokeStyle = border;
    context.stroke();
    context.font = nodeFont(!node.depth);
    context.fillStyle = ink;
    context.textBaseline = 'middle';
    node.lines.forEach((line, index) => context.fillText(line, left + 14, top + node.textHeight / 2 + (index - (node.lines.length - 1) / 2) * 18));
    let rowTop = top + (node.textHeight - node.contentHeight) / 2;
    for (const row of node.rows ?? []) {
      const middle = rowTop + row.height / 2;
      for (const run of row.runs) {
        const x = left + 14 + run.x;
        if (run.markup) {
          formulas.push({ run, ink, x, y: middle - run.height / 2 });
        } else context.fillText(run.text, x, middle);
      }
      rowTop += row.height;
    }
  }
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('O navegador não conseguiu desenhar este mapa em PDF.');
  const pdf = await PDFDocument.create();
  const image = await pdf.embedPng(await blob.arrayBuffer());
  const units = Math.min(.75, 12000 / Math.max(diagram.width, diagram.height));
  const page = pdf.addPage([diagram.width * units, diagram.height * units]);
  page.drawImage(image, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
  const formulaCanvas = document.createElement('canvas');
  const formulaContext = formulaCanvas.getContext('2d');
  const serializer = new XMLSerializer();
  for (const { run, ink, x, y } of formulas) {
    const resolution = Math.min(3, 1800 / Math.max(run.width, run.height));
    formulaCanvas.width = Math.ceil(run.width * resolution);
    formulaCanvas.height = Math.ceil(run.height * resolution);
    const svg = serializer.serializeToString(formulaSvg(run, ink, resolution));
    const source = new Image();
    source.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await source.decode();
    formulaContext.drawImage(source, 0, 0, formulaCanvas.width, formulaCanvas.height);
    const formula = await pdf.embedPng(formulaCanvas.toDataURL('image/png'));
    page.drawImage(formula, {
      x: x * units, y: page.getHeight() - (y + run.height) * units,
      width: run.width * units, height: run.height * units
    });
  }
  for (const node of diagram.nodes) {
    if (!node.image) continue;
    const { src, width, height } = node.image;
    const figure = await (src.startsWith('data:image/png;') ? pdf.embedPng(src) : pdf.embedJpg(src));
    page.drawImage(figure, { x: (node.x - width / 2) * units,
      y: page.getHeight() - (node.y - node.height / 2 + node.textHeight + height) * units,
      width: width * units, height: height * units });
  }
  await pdf.attach(new TextEncoder().encode(JSON.stringify({ version: 1, format: 'clareia', root, style, theme })), ATTACHMENT, {
    mimeType: 'application/json',
    description: 'Mapa editável do Clareia'
  });
  pdf.setTitle(root.text.trim() || 'Mapa mental');
  pdf.setCreator('Clareia');
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}

import { edgePoints, nodeFont, validateMap } from './map.js';
import { generateMap } from './generate.js';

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
    return { pdf: await task.promise, task };
  } catch (error) {
    await task.destroy();
    if (error.name === 'PasswordException') throw new Error('Remova a senha do PDF antes de abrir o arquivo.');
    throw new Error('Não foi possível ler o PDF. Verifique se ele abre em um leitor de PDF.');
  }
}

async function readPdf(file, onlyMap) {
  const { pdf, task } = await openPdf(file);
  try {
    const attachments = await pdf.getAttachments();
    const attachmentId = [...(attachments ?? [])].find(([id, metadata]) =>
      id === ATTACHMENT || metadata.filename === ATTACHMENT)?.[0];
    if (attachmentId) {
      try {
        const data = await pdf.getAttachmentContent(attachmentId);
        if (!data || data.byteLength > 500_000) throw new Error();
        const saved = JSON.parse(new TextDecoder().decode(data));
        if (saved.version !== 1 || saved.format !== 'clareia') throw new Error();
        return { root: validateMap(saved.root) };
      } catch {
        throw new Error('Os dados editáveis deste PDF estão incompletos ou usam uma versão incompatível.');
      }
    }
    if (onlyMap) throw new Error('Este PDF não tem um mapa editável do Clareia. Use “Gerar de arquivo” para extrair o texto.');
    if (pdf.numPages > MAX_PAGES) throw new Error('Divida o PDF em arquivos de até 200 páginas para gerar um mapa.');
    const pages = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const { items } = await page.getTextContent();
      let previous = null;
      let text = '';
      for (const item of items) {
        if (!('str' in item) || !item.str.trim()) {
          if (item.hasEOL && !text.endsWith('\n')) text += '\n';
          continue;
        }
        const y = item.transform[5];
        const height = Math.max(1, item.height);
        if (previous && Math.abs(y - previous.y) > Math.max(height / 2, 2)) {
          const gap = Math.abs(y - previous.y);
          if (!text.endsWith('\n')) text += '\n';
          if (gap > 1.65 * Math.max(height, previous.height)) text += '\n';
        } else if (text && !/\s$/.test(text)) {
          text += ' ';
        }
        text += item.str;
        if (item.hasEOL) text += '\n';
        previous = { y, height };
      }
      pages.push(text.trim());
      page.cleanup();
    }
    return { text: pages.join('\n\n') };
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
    if (data.root) return { root: data.root, restored: true };
    return { root: generateMap(data.text, file.name), restored: false };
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

export async function exportPdf(root, diagram) {
  const { PDFDocument } = await import('pdf-lib');
  const canvas = document.createElement('canvas');
  const scale = Math.min(2.5, 8192 / Math.max(diagram.width, diagram.height),
    Math.sqrt(16_000_000 / (diagram.width * diagram.height)));
  canvas.width = Math.ceil(diagram.width * scale);
  canvas.height = Math.ceil(diagram.height * scale);
  const context = canvas.getContext('2d');
  context.scale(scale, scale);
  context.fillStyle = '#fbfdfb';
  context.fillRect(0, 0, diagram.width, diagram.height);
  context.lineWidth = 2;
  for (const edge of diagram.edges) {
    const { start, end, mid, fromY, toY } = edgePoints(edge);
    context.strokeStyle = edge.child.theme.accent;
    context.beginPath();
    context.moveTo(start, fromY);
    context.bezierCurveTo(mid, fromY, mid, toY, end, toY);
    context.stroke();
  }
  for (const node of diagram.nodes) {
    const left = node.x - node.width / 2;
    const top = node.y - node.height / 2;
    context.beginPath();
    context.roundRect(left, top, node.width, node.height, 11);
    context.fillStyle = node.theme.fill;
    context.fill();
    context.lineWidth = 1.5;
    context.strokeStyle = node.theme.border;
    context.stroke();
    context.font = nodeFont(!node.depth);
    context.fillStyle = node.theme.ink;
    context.textBaseline = 'middle';
    node.lines.forEach((line, index) => context.fillText(line, left + 14, node.y + (index - (node.lines.length - 1) / 2) * 18));
  }
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('O navegador não conseguiu desenhar este mapa em PDF.');
  const pdf = await PDFDocument.create();
  const image = await pdf.embedPng(await blob.arrayBuffer());
  const units = Math.min(.75, 12000 / Math.max(diagram.width, diagram.height));
  const page = pdf.addPage([diagram.width * units, diagram.height * units]);
  page.drawImage(image, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
  await pdf.attach(new TextEncoder().encode(JSON.stringify({ version: 1, format: 'clareia', root })), ATTACHMENT, {
    mimeType: 'application/json',
    description: 'Mapa editável do Clareia'
  });
  pdf.setTitle(root.text.trim() || 'Mapa mental');
  pdf.setCreator('Clareia');
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}

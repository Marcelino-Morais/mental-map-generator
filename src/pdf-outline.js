const partHeading = /^(?:parte|capítulo|seção|part|chapter|section)\s+(?:\d+|[ivxlcdm]+)\b/i;
const numberedHeading = /^\d+(?:\.\d+)+\s+\p{Lu}/u;
const namedHeading = /^[^\p{L}\d]*(?:questão|exercício|dica|resolução da questão)\s+\d+\b/iu;
const headingLabel = /^\p{Lu}[^:=?!]{10,95}:$/u;
const listItem = /^(?:[-+*•]|\d+[.)])\s+/;
const pageNumber = /^(?:(?:página|page)\s+)?\d+(?:\s*(?:\/|de|of)\s*\d+)?$/i;

export function extractPdfLines(page, items) {
  const [left, bottom, right, top] = page.view;
  const lines = [];
  for (const item of items) {
    if (!('str' in item) || !item.str.trim()) continue;
    const [, , , , x, y] = item.transform;
    const size = Math.max(1, item.height);
    const previous = lines.at(-1);
    if (previous && Math.abs(y - previous.y) <= Math.max(2, Math.min(size, previous.size) * .35) &&
        x >= previous.x && x - previous.endX < Math.max(size * 4, 24)) {
      const needsSpace = x - previous.endX > size * .2 && !/\s$/.test(previous.text) && !/^\s/.test(item.str);
      previous.text += (needsSpace ? ' ' : '') + item.str;
      previous.size = Math.max(previous.size, size);
      previous.endX = x + item.width;
    } else {
      const margin = (top - bottom) * .055;
      lines.push({ text: item.str, size, x, y, endX: x + item.width,
        edge: y < bottom + margin || y > top - margin, pageWidth: right - left });
    }
  }
  return lines.map(line => ({ ...line, text: line.text.trim() }));
}

function edgeKey(line) {
  return line.text.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ');
}

export function pdfOutline(pages) {
  const margins = new Map();
  for (const page of pages) {
    const keys = new Set(page.filter(line => line.edge).map(edgeKey));
    for (const key of keys) margins.set(key, (margins.get(key) ?? 0) + 1);
  }
  const content = pages.flatMap((page, index) => page
    .filter(line => !line.edge || (!pageNumber.test(line.text) && margins.get(edgeKey(line)) === 1))
    .map(line => ({ ...line, page: index })));
  if (!content.length) return '';

  const sizes = new Map();
  for (const line of content) {
    const size = Math.round(line.size * 2) / 2;
    sizes.set(size, (sizes.get(size) ?? 0) + line.text.length);
  }
  const bodySize = [...sizes].sort((a, b) => b[1] - a[1])[0][0];
  const hasParts = content.some(line => partHeading.test(line.text));
  const isHeading = line => line.text.length < 140 && /^\p{L}/u.test(line.text) &&
    !/[.!?]$/.test(line.text) && line.size >= bodySize * 1.1;
  const firstPart = content.findIndex(line => partHeading.test(line.text));
  const titlePool = content.slice(0, firstPart > 0 ? firstPart : 3).filter(line =>
    line.page === 0 && line.size >= bodySize * 1.3);
  const titleSize = Math.max(0, ...titlePool.map(line => line.size));
  const titleLines = titlePool.filter(line => line.size >= titleSize * .95);
  const title = titleLines.map(line => line.text).join(' ');
  const result = title ? ['# ' + title] : [];
  const left = content.reduce((min, line) => line.size >= bodySize ? Math.min(min, line.x) : min, Infinity);
  const start = title && firstPart > 0 ? firstPart : 0;
  let previous = null;
  let lastIndent = 0;

  for (const line of content.slice(start)) {
    if (titleLines.includes(line)) continue;
    const explicitPart = partHeading.test(line.text);
    const explicitSection = numberedHeading.test(line.text) || namedHeading.test(line.text);
    const list = listItem.test(line.text);
    const sameColumn = previous && line.page === previous.page && line.y < previous.y && Math.abs(line.x - previous.x) < line.pageWidth * .12;
    const close = sameColumn && previous.y - line.y <= Math.max(line.size, previous.size) * 1.6;
    const label = hasParts && !close && headingLabel.test(line.text);
    const heading = !list && (explicitPart || explicitSection || isHeading(line) || label);
    if (heading) {
      const level = explicitPart || !hasParts ? '## ' : '### ';
      result.push((label && !explicitPart && !explicitSection && !isHeading(line) &&
        line.text !== line.text.toUpperCase() ? '#### ' : level) + line.text);
      lastIndent = 0;
    } else if (list) {
      const indent = Math.min(4, Math.max(0, Math.round((line.x - left) / 10)));
      result.push('  '.repeat(indent) + line.text);
      lastIndent = indent;
    } else if (close && previous.kind !== 'heading' && !/[.!?:]$/.test(previous.text) &&
               (previous.endX - previous.x > line.pageWidth * .35 || /^[=)\]]/.test(line.text))) {
      result[result.length - 1] += ' ' + line.text;
    } else {
      if (previous?.kind !== 'heading' && !close) result.push('');
      result.push('  '.repeat(lastIndent) + line.text);
    }
    previous = { ...line, kind: heading ? 'heading' : 'body' };
  }

  return result.join('\n');
}

const partHeading = /^(?:parte|capítulo|seção|part|chapter|section)\s+(?:\d+|[ivxlcdm]+)\b/i;
const numberedHeading = /^\d+(?:\.\d+)+\s+\p{Lu}/u;
const numberedLesson = /^\d+[.)]\s+(?:aula|lição|lesson|módulo|unidade)\b/i;
const namedHeading = /^[^\p{L}\d]*(?:questão|exercício|dica|resolução da questão)\s+\d+\b/iu;
const inlineExercise = /^((?:questão|exercício)\s+\d+\s*\([^)]*\)\s*:)[ \t]+(.+)$/iu;
const headingLabel = /^\p{Lu}[^:=?!]{10,95}:$/u;
const listItem = /^(?:[-+*•]|\d+[.)])\s+/;
const pageNumber = /^(?:(?:página|page)\s+)?\d+(?:\s*(?:\/|de|of)\s*\d+)?$/i;

export function extractPdfLines(page, items, columnAware = false) {
  const [left, bottom, right, top] = page.view;
  const lines = [];
  for (const item of items) {
    if (!('str' in item) || !item.str.trim()) continue;
    const [, , , , x, y] = item.transform;
    const size = Math.max(1, item.height);
    const previous = lines.at(-1);
    if (previous && Math.abs(y - previous.y) <= Math.max(2, Math.min(size, previous.size) * .35) &&
        x >= previous.x && x - previous.endX < (columnAware ? Math.max(size * 1.25, 12) : Math.max(size * 4, 24))) {
      const needsSpace = x - previous.endX > size * .2 && !/\s$/.test(previous.text) && !/^\s/.test(item.str);
      previous.text += (needsSpace ? ' ' : '') + item.str;
      previous.size = Math.max(previous.size, size);
      previous.endX = x + item.width;
    } else {
      const margin = (top - bottom) * .07;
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
  const figures = new Map();
  const textLines = content.filter(line => !line.image);
  if (!textLines.length) return { text: '', figures };

  const sizes = new Map();
  for (const line of textLines) {
    const size = Math.round(line.size * 2) / 2;
    sizes.set(size, (sizes.get(size) ?? 0) + line.text.length);
  }
  const bodySize = [...sizes].sort((a, b) => b[1] - a[1])[0][0];
  const hasParts = content.some(line => partHeading.test(line.text));
  const isHeading = line => !line.image && line.text.length < 140 && /^\p{L}/u.test(line.text) &&
    /\p{L}{2}/u.test(line.text) && !/[=∫∑∇∂≈→×÷≠≤≥]/u.test(line.text) &&
    !/[.!?]$/.test(line.text) && line.size >= bodySize * 1.1;
  const firstPart = content.findIndex(line => partHeading.test(line.text));
  const titlePool = content.slice(0, firstPart > 0 ? firstPart : 3).filter(line =>
    !line.image && line.page === 0 && line.size >= bodySize * 1.3);
  const titleSize = Math.max(0, ...titlePool.map(line => line.size));
  const titleLines = titlePool.filter(line => line.size >= titleSize * .95);
  const title = titleLines.map(line => line.text).join(' ');
  const result = title ? ['# ' + title] : [];
  const left = content.reduce((min, line) => line.size >= bodySize ? Math.min(min, line.x) : min, Infinity);
  const start = title && firstPart > 0 ? firstPart : 0;
  let previous = null;
  let lastIndent = 0;

  for (let i = start; i < content.length; i++) {
    const line = content[i];
    if (titleLines.includes(line)) continue;
    if (line.image) {
      figures.set(result.length, { text: line.text, image: line.image });
      result.push('');
      previous = null;
      continue;
    }
    const explicitPart = partHeading.test(line.text);
    const explicitSection = numberedHeading.test(line.text) || numberedLesson.test(line.text) || namedHeading.test(line.text);
    const list = listItem.test(line.text);
    const sameColumn = previous && line.page === previous.page && line.y < previous.y && Math.abs(line.x - previous.x) < line.pageWidth * .12;
    const close = sameColumn && previous.y - line.y <= Math.max(line.size, previous.size) * 1.6;
    const label = hasParts && !close && headingLabel.test(line.text);
    const heading = explicitPart || explicitSection || (!list && (isHeading(line) || label));
    if (heading) {
      const level = explicitPart || !hasParts ? '## ' : '### ';
      const next = content[i + 1];
      const wraps = explicitPart && next && !next.image && next.page === line.page && Math.abs(next.x - line.x) < 4 &&
        Math.abs(next.size - line.size) < .15 && line.y > next.y && line.y - next.y < line.size * 1.6 &&
        !partHeading.test(next.text) && (line.endX - line.x > line.pageWidth * .65 || next.text.startsWith('('));
      const exercise = line.text.match(inlineExercise);
      const title = exercise?.[1] ?? (wraps ? line.text + ' ' + next.text : line.text);
      if (wraps) i++;
      result.push((label && !explicitPart && !explicitSection && !isHeading(line) &&
        line.text !== line.text.toUpperCase() ? '#### ' : level) + title);
      lastIndent = 0;
      if (exercise) {
        result.push(exercise[2]);
        previous = { ...line, text: exercise[2], kind: 'body' };
        continue;
      }
    } else if (list) {
      const indent = Math.min(4, Math.max(0, Math.round((line.x - left) / 10)));
      result.push('  '.repeat(indent) + line.text);
      lastIndent = indent;
    } else if (close && previous.kind !== 'heading' && !/[.!?:]$/.test(previous.text) &&
               (previous.endX - previous.x > line.pageWidth * .35 || /^(?:\p{Ll}|[=)\]])/u.test(line.text))) {
      result[result.length - 1] += ' ' + line.text;
    } else {
      if (previous?.kind !== 'heading' && !close) result.push('');
      result.push('  '.repeat(lastIndent) + line.text);
    }
    previous = { ...line, kind: heading ? 'heading' : 'body' };
  }

  return { text: result.join('\n'), figures };
}

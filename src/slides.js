import { MAX_NODES, topic, topicTextBoundary } from './map.js';

const questionLabel = /^(?:questão|questões|question|questions)\b.*?[·–—:|]\s*/iu;
const bibliography = /^(?:referências|bibliografia|fontes consultadas|references|bibliography|sources)$/iu;
const emptyCell = /^\[.*_{2,}.*\]$/u;
const meaningful = text => /[\p{L}\p{N}]/u.test(text) && !emptyCell.test(text);
const capText = text => text.slice(0, topicTextBoundary(text));
const numberedPoint = /^\d+[.)]\s+(?=\p{L})/u;
const metric = /^[+≈=]?\s*\d+(?:[,.]\d+)?\+?(?:\s+(?:portas?|modos?|m²))?$/iu;

function mergeLines(lines) {
  const blocks = [];
  for (const line of lines.filter(line => line.image || meaningful(line.text))) {
    const previous = blocks.at(-1);
    const gap = previous ? previous.lastY - line.y : 0;
    if (previous && !previous.image && !line.image && Math.abs(previous.x - line.x) <= 4 &&
        Math.abs(previous.size - line.size) < .75 && gap > previous.size * .5 && gap < previous.size * 1.55 &&
        (line.size >= 18 || /^[^\p{Lu}]/u.test(line.text) || /\b(?:a|o|as|os|de|do|da|com|e|um|uma|em|por)$/iu.test(previous.text)) &&
        !/[.!?]$/.test(previous.text) && !/^(?:[•–]|\d+[.)])\s/u.test(line.text)) {
      previous.text += ' ' + line.text;
      previous.lastY = line.y;
    } else {
      blocks.push({ ...line, lastY: line.y });
    }
  }
  return blocks;
}

function slideHeader(lines) {
  const text = lines.filter(line => !line.image);
  if (!text.length) return {};
  const first = text[0];
  const title = first.text.length <= 90 && text.slice(1, 4).find(line => line.y < first.y &&
    Math.abs(line.x - first.x) < 8 && line.size > first.size * 1.35);
  return title ? { title, label: first } : { title: first };
}

function tableTopics(lines) {
  const axis = lines.findIndex(line => /^(?:critério|criterion|característica|feature)$/iu.test(line.text));
  if (axis < 0) return null;
  const baseline = lines[axis].y;
  const headings = lines.slice(axis + 1).filter(line => !line.image && Math.abs(line.y - baseline) < 3).slice(0, 4);
  if (headings.length < 2) return null;
  const rows = lines.slice(axis + 1).filter(line => !line.image && Math.abs(line.x - lines[axis].x) < 6 && line.y < baseline);
  if (rows.length < 2) return null;
  return rows.map((row, index) => {
    const lower = rows[index + 1]?.y ?? row.y - (baseline - rows[0].y);
    const details = headings.flatMap(column => {
      const value = lines.filter(line => !line.image && Math.abs(line.x - column.x) < 7 && line.y <= row.y + 2 && line.y > lower + 2)
        .map(line => line.text).join(' ');
      return value ? [column.text + ' — ' + value] : [];
    });
    return { label: [row.text, ...details].join(' · '), details: [] };
  });
}

function slideTopics(blocks, title, label) {
  const body = blocks.filter(block => block !== title && block !== label && (!title || block.y < title.y));
  const text = body.filter(block => !block.image);
  const sizes = new Map();
  for (const line of text) sizes.set(Math.round(line.size), (sizes.get(Math.round(line.size)) ?? 0) + line.text.length);
  const usual = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 14;
  const figures = body.filter(line => line.image).map(line => ({ label: line.text, image: line.image, details: [] }));
  const table = tableTopics(text);
  if (table) return [...table, ...figures];
  const groups = [];
  let current;
  for (const line of text) {
    const words = line.text.split(/\s+/u).length;
    const attachesToMetric = current && metric.test(current.label) && Math.abs(current.x - line.x) < 90 && line.size < current.size * .8;
    if (attachesToMetric) {
      current.label += ' ' + line.text;
      continue;
    }
    if (current && /^802\.11[a-z]+$/i.test(current.label) && Math.abs(current.x - line.x) < 12 && line.text.endsWith('?')) {
      current.details.push(line.text);
      continue;
    }
    if (numberedPoint.test(line.text) || (line.size >= usual * 1.18 && words <= 9 && line.text.length <= 68)) {
      current = { label: line.text.replace(numberedPoint, ''), x: line.x, size: line.size, details: [], priority: 3 };
      groups.push(current);
      continue;
    }
    if (current && Math.abs(current.x - line.x) < 27) {
      current.details.push(line.text);
      continue;
    }
    const definition = line.text.match(/^([^:]{2,48}):\s+(.+)$/u);
    const terms = words > 10 ? [...new Set(line.text.match(/\b(?:802\.11[\w/]*|IPv[46]|[A-Z]{2,}(?:[-/][A-Z0-9]+)*\d*|\d+(?:[,.]\d+)?\s*(?:GHz|MHz|[MG]bps|bits))\b/g) ?? [])].slice(0, 3) : [];
    current = undefined;
    if (definition) groups.push({ label: definition[1], details: [definition[2]], priority: 3 });
    else if (terms.length) groups.push({ label: terms.join(' · '), details: [line.text], priority: 2 });
    else groups.push({ label: line.text, details: [], priority: words > 3 ? 2 : 1 });
  }
  const seen = new Set();
  const unique = groups.filter(({ label }) => {
    const key = label.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const picked = new Set([...unique].sort((a, b) => b.priority - a.priority).slice(0, 8));
  return [...figures, ...unique.filter(group => picked.has(group))];
}

export function generateSlideMap(pages, filename) {
  if (pages.length < 3) return null;
  const slides = pages.filter(({ landscape, lines }) => landscape && lines.length > 0 && lines.length <= 65 &&
    lines.some(line => line.size >= 22));
  if (slides.length < Math.ceil(pages.length * .75)) return null;
  const cover = mergeLines(pages[0].lines);
  const firstTitle = slideHeader(cover).title;
  const nextTitle = slideHeader(mergeLines(pages[1].lines)).title;
  const coverTitle = firstTitle && nextTitle && firstTitle.size >= nextTitle.size * 1.35 && cover.length <= 10 ?
    firstTitle.text : undefined;
  const root = topic(capText(coverTitle ?? filename.replace(/\.[^.]+$/u, '')));
  const sections = pages.slice(coverTitle ? 1 : 0).flatMap(({ lines }, index) => {
    const blocks = mergeLines(lines);
    const { title, label } = slideHeader(blocks);
    if (!blocks.length || [title?.text, label?.text].some(text => text && bibliography.test(text))) return [];
    const name = label?.text.replace(questionLabel, '') || title?.text || `Slide ${index + (coverTitle ? 2 : 1)}`;
    return [{ name, topics: slideTopics(blocks, title, label) }];
  }).slice(0, MAX_NODES - 1);
  let remaining = MAX_NODES - 1;
  for (const [index, section] of sections.entries()) {
    const budget = Math.floor(remaining / (sections.length - index)) - 1;
    const selected = section.topics.slice(0, budget);
    const children = selected.map(({ label, image }) => {
      const node = topic(capText(label));
      if (image) node.image = image;
      return node;
    });
    let detailsBudget = budget - children.length;
    for (let line = 0; line < 2 && detailsBudget > 0; line++) {
      for (const [i, entry] of selected.entries()) {
        if (!detailsBudget) break;
        if (!entry.details[line]) continue;
        children[i].children.push(topic(capText(entry.details[line])));
        detailsBudget--;
      }
    }
    root.children.push(topic(capText(section.name), children));
    remaining -= 1 + budget - detailsBudget;
  }
  return root.children.length ? root : null;
}

import { MAX_DEPTH, MAX_NODES, topic, topicTextBoundary } from './map.js';

export const MAX_SOURCE_TEXT = 220_000;

const STOP = new Set(('a à ao aos as às com como da das de dela dele do dos e é ela ele em entre era essa esse esta este eu foi há isso isto já mais mas me menos muito na nas no nos nós o os ou para pelas pelo por porque qual quando que quem se sem ser seu seus sua suas são sobre também tem ter toda todos um uma uns vai você the and are for from has have how into its not that their them these they this was were what when where which who will with you').split(' '));
const clean = line => line.replace(/[\t ]+/g, ' ').trim();
const words = text => (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(word => word.length > 2 && !STOP.has(word) && !/^\d+$/.test(word));
const heading = /^\s*(#{1,6})[ \t]+(.+?)\s*#*\s*$/;
const bullet = /^([ \t]*)(?:[-+*•]|\d+[.)])\s+(.+)$/;
const exerciseHeading = /^(?:exercício|questão)\s+\d+\b/iu;
const exerciseItem = /(?:(?<=[.;:])\s+|\n[ \t]*)(?=(?:\([a-z]\)|[a-z]\))\s+)/iu;
const timedHeading = /^\s*(?:#{1,6}\s+)?(\d+\s*[-–—]\s*\d+\s*min(?:utos)?)\s*[·:–—-]\s*(\S.*)$/iu;
const shortLabel = /^([^.:\\]{1,70})[.:]\s+(.+)$/su;
const segmenter = new Intl.Segmenter('pt-BR', { granularity: 'sentence' });

export function topicChunks(text) {
  let rest = text.trim();
  const chunks = [];
  let end = topicTextBoundary(rest);
  while (end < rest.length) {
    const prefix = rest.slice(0, end);
    const boundary = prefix.search(/\s+\S*$/u);
    const split = boundary > end / 2 ? boundary : end;
    chunks.push(rest.slice(0, split).trimEnd());
    rest = rest.slice(split).trimStart();
    end = topicTextBoundary(rest);
  }
  if (rest) chunks.push(rest);
  return chunks;
}

function distinct(items) {
  const seen = new Set();
  return items.filter(item => {
    const key = clean(item).toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return key.length > 0;
  });
}

function sentences(text, exercise = false) {
  if (exercise) {
    return text.split(/\n\s*\n/).flatMap(paragraph => paragraph.split(exerciseItem).flatMap(part =>
      [...segmenter.segment(clean(part.replace(/\n/g, ' ')))].map(({ segment }) => segment.trim()).filter(Boolean)));
  }
  return distinct(text.split(/\n\s*\n/).flatMap(paragraph =>
    [...segmenter.segment(clean(paragraph))].map(({ segment }) => segment.trim())
  )).filter(line => words(line).length >= 3);
}

function rankTopics(lines, count) {
  const tokens = lines.map(line => new Set(words(line)));
  const frequency = new Map();
  for (const group of tokens) {
    for (const word of group) frequency.set(word, (frequency.get(word) ?? 0) + 1);
  }
  const ranked = lines.map((line, index) => {
    const group = tokens[index];
    const score = [...group].reduce((sum, word) => sum + Math.log(frequency.get(word) + 1), 0);
    return { line, index, score: score / Math.sqrt(Math.max(5, group.size)) + 1 / (index + 2) };
  }).sort((a, b) => b.score - a.score);
  return ranked.slice(0, count).sort((a, b) => a.index - b.index).map(({ line }) => line);
}

function timedPlan(lines, fallbackTitle) {
  const sections = lines.flatMap((line, index) => {
    const match = line.match(timedHeading);
    return match ? [{ index, title: `${match[1]} · ${match[2].trim()}` }] : [];
  });
  if (sections.length < 2) return null;

  const intro = lines.slice(0, sections[0].index).filter(line => line.trim());
  const [title, ...titleContinuation] = topicChunks(intro.shift()?.replace(/^#\s+/u, '') || fallbackTitle);
  const reservedSections = sections.slice(0, MAX_NODES - 1).map(({ title: label }) => topic(topicChunks(label)[0]));
  const root = topic(title, reservedSections);
  let remaining = MAX_NODES - 1 - reservedSections.length;

  function add(parent, text) {
    const entries = topicChunks(text).slice(0, remaining).map(part => topic(part));
    remaining -= entries.length;
    parent.children.push(...entries);
    return entries[0];
  }

  if (intro.length || titleContinuation.length) {
    const notes = add(root, 'Introdução');
    if (notes) add(notes, [...titleContinuation, ...intro].join('\n'));
  }
  for (const [number, section] of reservedSections.entries()) {
    const body = lines.slice(sections[number].index + 1, sections[number + 1]?.index);
    for (let index = 0; index < body.length && remaining; index++) {
      const line = body[index].trim();
      if (!line) continue;
      if (line === '\\[') {
        const end = body.findIndex((entry, position) => position > index && entry.trim() === '\\]');
        if (end > index) {
          add(section, body.slice(index, end + 1).join('\n'));
          index = end;
          continue;
        }
      }
      if (/\S[^\t]*\t(?=\s*\S)/u.test(line)) {
        const [label, ...values] = line.split('\t').map(cell => cell.trim());
        if (index === 0 && /^(?:operação|tipo de questão|conceito|item)$/iu.test(label) &&
            /^(?:como\b|fórmula\b|descrição\b|explicação\b)/iu.test(values[0])) continue;
        const row = add(section, label);
        if (row) add(row, values.join('\n'));
        continue;
      }
      const item = (line.match(bullet)?.[2] ?? line).trim();
      const match = item.match(shortLabel);
      if (match) {
        const entry = add(section, match[1]);
        if (entry) add(entry, match[2]);
      } else add(section, item);
    }
  }
  return root;
}

function parseStructure(lines, title, figures) {
  const first = lines.findIndex(line => clean(line));
  const firstGuess = lines[first]?.match(heading);
  const loneTop = firstGuess?.[1] === '#' && lines.filter(line => /^\s*#\s/.test(line)).length === 1;
  const [rootLabel, ...titleContinuation] = topicChunks(loneTop ? clean(firstGuess[2]) : title);
  const root = topic(rootLabel ?? title);
  const stack = [{ node: root, level: 0 }];
  let section = stack[0];
  let current = root;
  const bullets = [];
  const paragraphs = new Map();
  const exercises = new Set();
  let remaining = MAX_NODES - 1;
  let remainingFigures = figures.size;

  function add(parent, text, image) {
    const pieces = topicChunks(clean(text)).slice(0, remaining - remainingFigures);
    const entries = pieces.map(piece => topic(piece));
    if (image && entries.length) entries[0].image = image;
    remaining -= entries.length;
    parent.children.push(...entries);
    return entries[0] ?? parent;
  }

  titleContinuation.forEach(line => add(root, line));
  for (let index = 0; index < lines.length; index++) {
    const figure = figures.get(index);
    if (figure) {
      remainingFigures--;
      add(stack.length <= MAX_DEPTH ? section.node : stack[MAX_DEPTH - 1].node, figure.text, figure.image);
      continue;
    }
    if (loneTop && index === first) continue;
    const line = lines[index];
    const matchHeading = line.match(heading);
    const matchBullet = line.match(bullet);
    if (matchHeading) {
      const level = matchHeading[1].length;
      while (stack.length > 1 && stack.at(-1).level >= level) stack.pop();
      const parent = stack.at(-1).node;
      section = { node: add(parent, matchHeading[2]), level };
      if (section.node !== parent && exerciseHeading.test(matchHeading[2])) exercises.add(section.node);
      stack.push(section);
      current = section.node;
      bullets.length = 0;
    } else if (matchBullet) {
      const indent = matchBullet[1].replace(/\t/g, '    ').length;
      while (bullets.length && (bullets.at(-1).indent >= indent || stack.length + bullets.length > MAX_DEPTH)) bullets.pop();
      current = add(bullets.at(-1)?.node ?? section.node, matchBullet[2]);
      bullets.push({ indent, node: current });
    } else {
      const parts = paragraphs.get(current) ?? [];
      parts.push(line);
      paragraphs.set(current, parts);
    }
  }
  for (const exercise of exercises) {
    for (const line of sentences(paragraphs.get(exercise)?.join('\n') ?? '', true)) add(exercise, line);
  }
  const populate = (node, depth) => {
    node.children.forEach(child => populate(child, depth + 1));
    if (depth >= MAX_DEPTH || exercises.has(node)) return;
    const source = paragraphs.get(node)?.join('\n') ?? '';
    const details = sentences(source);
    if (!details.length && clean(source)) details.push(clean(source));
    rankTopics(details, 3).forEach(line => add(node, line));
  };
  populate(root, 0);
  return root;
}

function clusterTopics(lines, limit) {
  const tokens = lines.map(words);
  const counts = new Map();
  for (const chunk of tokens) {
    for (const word of new Set(chunk)) counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  const clusters = [];
  const unused = new Set(lines.map((_, index) => index));
  let remaining = limit;
  function detailTopics(details) {
    const entries = details.flatMap(topicChunks).slice(0, remaining).map(line => topic(line));
    remaining -= entries.length;
    return entries;
  }
  for (const [word, count] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
    if (count < 2 || clusters.length >= 6 || remaining < 2) break;
    const members = [...unused].filter(index => tokens[index].includes(word));
    if (members.length < 2) continue;
    const chosen = rankTopics(members.map(index => lines[index]), 4);
    for (const index of members) {
      if (chosen.includes(lines[index])) unused.delete(index);
    }
    const label = topicChunks(word[0].toUpperCase() + word.slice(1))[0];
    remaining--;
    clusters.push(topic(label, detailTopics(chosen)));
  }
  const other = rankTopics([...unused].map(index => lines[index]), clusters.length ? 4 : 8);
  if (!clusters.length) return detailTopics(other);
  if (other.length && remaining > 1) {
    remaining--;
    clusters.push(topic('Outros pontos', detailTopics(other)));
  }
  return clusters;
}

export function generateMap(text, filename, figures = new Map()) {
  const lines = text.replace(/\r\n?/g, '\n').slice(0, MAX_SOURCE_TEXT).split('\n');
  const name = filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Material de estudo';
  if (!clean(lines.join(' '))) throw new Error('O arquivo não tem texto legível. Para PDF digitalizado, aplique OCR antes de importar.');
  const importedFigures = new Map([...figures].filter(([index]) => index < lines.length));
  if (!importedFigures.size) {
    const plan = timedPlan(lines, name);
    if (plan) return plan;
  }
  if (lines.some(line => heading.test(line) || bullet.test(line))) return parseStructure(lines, name, importedFigures);
  const details = sentences(lines.join('\n'));
  const limit = MAX_NODES - 1 - importedFigures.size;
  const branches = details.length ? clusterTopics(details, limit) :
    distinct(lines.map(clean)).slice(0, 8).flatMap(topicChunks).slice(0, limit).map(line => topic(line));
  for (const { text, image } of importedFigures.values()) {
    branches.push({ ...topic(topicChunks(text)[0] ?? 'Imagem'), image });
  }
  return topic(topicChunks(name)[0], branches);
}

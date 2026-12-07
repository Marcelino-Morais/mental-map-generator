import { MAX_DEPTH, MAX_NODES, topic } from './map.js';

const STOP = new Set(('a à ao aos as às com como da das de dela dele do dos e é ela ele em entre era essa esse esta este eu foi há isso isto já mais mas me menos muito na nas no nos nós o os ou para pelas pelo por porque qual quando que quem se sem ser seu seus sua suas são sobre também tem ter toda todos um uma uns vai você the and are for from has have how into its not that their them these they this was were what when where which who will with you').split(' '));
const clean = line => line.replace(/[\t ]+/g, ' ').trim();
const shorten = (text, max) => text.length <= max ? text : text.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
const words = text => (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(word => word.length > 2 && !STOP.has(word) && !/^\d+$/.test(word));
const heading = /^\s*(#{1,6})[ \t]+(.+?)\s*#*\s*$/;
const bullet = /^([ \t]*)(?:[-+*•]|\d+[.)])\s+(.+)$/;

function distinct(items) {
  const seen = new Set();
  return items.filter(item => {
    const key = clean(item).toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return key.length > 0;
  });
}

function sentences(text) {
  const segmenter = new Intl.Segmenter('pt-BR', { granularity: 'sentence' });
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

function parseStructure(lines, title, figures) {
  const first = lines.findIndex(line => clean(line));
  const firstGuess = lines[first]?.match(heading);
  const loneTop = firstGuess?.[1] === '#' && lines.filter(line => /^\s*#\s/.test(line)).length === 1;
  const root = topic(shorten(loneTop ? clean(firstGuess[2]) : title, 110));
  const stack = [{ node: root, level: 0 }];
  let section = stack[0];
  let current = root;
  const bullets = [];
  const paragraphs = new Map();
  let remaining = MAX_NODES - 1;
  let remainingFigures = figures.size;

  function add(parent, text, image) {
    if (remaining <= remainingFigures || !clean(text)) return parent;
    remaining--;
    const node = topic(shorten(clean(text), 150));
    if (image) node.image = image;
    parent.children.push(node);
    return node;
  }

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
      section = { node: add(stack.at(-1).node, matchHeading[2]), level };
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
  const populate = (node, depth) => {
    node.children.forEach(child => populate(child, depth + 1));
    if (depth >= MAX_DEPTH) return;
    const source = paragraphs.get(node)?.join('\n') ?? '';
    const details = sentences(source);
    if (!details.length && clean(source)) details.push(clean(source));
    rankTopics(details, 3).forEach(line => add(node, line));
  };
  populate(root, 0);
  return root;
}

function clusterTopics(lines) {
  const tokens = lines.map(words);
  const counts = new Map();
  for (const chunk of tokens) {
    for (const word of new Set(chunk)) counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  const clusters = [];
  const unused = new Set(lines.map((_, index) => index));
  for (const [word, count] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
    if (count < 2 || clusters.length >= 6) break;
    const members = [...unused].filter(index => tokens[index].includes(word));
    if (members.length < 2) continue;
    const chosen = rankTopics(members.map(index => lines[index]), 4);
    for (const index of members) {
      if (chosen.includes(lines[index])) unused.delete(index);
    }
    const label = shorten(word[0].toUpperCase() + word.slice(1), 110);
    clusters.push(topic(label, chosen.map(line => topic(shorten(line, 150)))));
  }
  const other = rankTopics([...unused].map(index => lines[index]), clusters.length ? 4 : 8)
    .map(line => topic(shorten(line, 150)));
  if (!clusters.length) return other;
  if (other.length) clusters.push(topic('Outros pontos', other));
  return clusters;
}

export function generateMap(text, filename, figures = new Map()) {
  const lines = text.replace(/\r\n?/g, '\n').slice(0, 220_000).split('\n');
  const name = filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Material de estudo';
  if (!clean(lines.join(' '))) throw new Error('O arquivo não tem texto legível. Para PDF digitalizado, aplique OCR antes de importar.');
  const importedFigures = new Map([...figures].filter(([index]) => index < lines.length));
  if (lines.some(line => heading.test(line) || bullet.test(line))) return parseStructure(lines, name, importedFigures);
  const details = sentences(lines.join('\n'));
  const branches = details.length ? clusterTopics(details) :
    distinct(lines.map(clean)).slice(0, 8).map(line => topic(shorten(line, 150)));
  for (const { text, image } of importedFigures.values()) {
    branches.push({ ...topic(shorten(text, 150)), image });
  }
  return topic(shorten(name, 110), branches);
}

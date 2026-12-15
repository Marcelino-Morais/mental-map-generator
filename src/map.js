import { mathRows } from './math.js';

export const MAX_NODES = 180;
export const MAX_DEPTH = 8;
export const MAX_TOPIC_TEXT = 500;
export const DEFAULT_STYLE = 'radial';
export const MAP_STYLES = ['radial', 'cascade', 'outline', 'tree', 'boards'];
export const MAX_IMAGE_DATA = 180_000;
export const MAX_MAP_IMAGE_DATA = 2_000_000;
export const PALETTE = [
  { name: 'Verde', ink: '#176347', fill: '#e8f5ee', border: '#a0d0b8', accent: '#318968' },
  { name: 'Azul', ink: '#23547e', fill: '#eaf4ff', border: '#adcae7', accent: '#578abe' },
  { name: 'Violeta', ink: '#624780', fill: '#f3edfb', border: '#d2bae9', accent: '#9070ba' },
  { name: 'Âmbar', ink: '#795022', fill: '#fff4df', border: '#e8c68d', accent: '#bc8638' },
  { name: 'Rosa', ink: '#854659', fill: '#fcecf1', border: '#e8b7c6', accent: '#bf728b' }
];
const ROOT = { ink: '#fff', fill: '#194d3c', border: '#194d3c', accent: '#287c5e' };

export function topic(text, children = [], color = null) {
  return { id: crypto.randomUUID(), text, color, children };
}

export function topicTextLength(text) {
  return (text.match(/[\p{L}\p{N}]/gu) ?? []).length;
}

export function topicTextBoundary(text, limit = MAX_TOPIC_TEXT) {
  let count = 0;
  for (const character of text.matchAll(/[\p{L}\p{N}]/gu)) {
    if (count++ === limit) return character.index;
  }
  return text.length;
}

export function example() {
  return topic('Aprendizagem ativa', [
    topic('Entender', [topic('Explique com suas palavras'), topic('Conecte ideias novas')], 0),
    topic('Praticar', [topic('Resolva exemplos'), topic('Teste sem consultar')], 1),
    topic('Revisar', [topic('Faça revisões espaçadas'), topic('Volte aos pontos difíceis')], 2),
    topic('Organizar', [topic('Defina metas de estudo'), topic('Alterne os temas')], 3)
  ]);
}

export function validateMap(root) {
  const ids = new Set();
  let imageData = 0;
  function visit(node, depth) {
    if (!node || typeof node !== 'object' || typeof node.id !== 'string' || node.id.length > 64 ||
        ids.has(node.id) || typeof node.text !== 'string' || topicTextBoundary(node.text) !== node.text.length ||
        !Array.isArray(node.children) || depth > MAX_DEPTH || ids.size >= MAX_NODES ||
        !(node.color === null || (Number.isInteger(node.color) && PALETTE[node.color]))) {
      throw new Error('O PDF contém um mapa que não é compatível com esta versão do Clareia.');
    }
    ids.add(node.id);
    const result = { id: node.id, text: node.text, color: node.color, children: node.children.map(child => visit(child, depth + 1)) };
    if (node.image !== undefined) {
      const { src, width, height, page } = node.image ?? {};
      if (typeof src !== 'string' || src.length > MAX_IMAGE_DATA || !/^data:image\/(?:png|jpeg);base64,[a-z\d+/]+=*$/i.test(src) ||
          !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || width > 960 || height < 1 || height > 680 ||
          !Number.isInteger(page) || page < 1 || page > 200 || (imageData += src.length) > MAX_MAP_IMAGE_DATA) {
        throw new Error('O mapa contém imagens inválidas ou grandes demais.');
      }
      result.image = { src, width, height, page };
    }
    return result;
  }
  return visit(root, 0);
}

export function indexTree(root) {
  const nodes = new Map();
  function visit(node, parent, depth) {
    nodes.set(node.id, { node, parent, depth });
    node.children.forEach(child => visit(child, node, depth + 1));
  }
  visit(root, null, 0);
  return nodes;
}

export function displayText(node) {
  return node.text.trim() || 'Sem título';
}

const NODE_WIDTH = 154;
const ROOT_WIDTH = 172;
const COLUMN_GAP = 31;
const ROW_GAP = 14;
const PADDING = 24;

export function nodeFont(isRoot) {
  return isRoot ? '700 17px "Inter Variable", "Segoe UI", system-ui, sans-serif' : '650 14px "Inter Variable", "Segoe UI", system-ui, sans-serif';
}

function wrap(text, width, context) {
  const lines = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.trim().split(/\s+/)) {
      const candidate = line ? line + ' ' + word : word;
      if (context.measureText(candidate).width <= width) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      for (const character of word) {
        if (line && context.measureText(line + character).width > width) {
          lines.push(line);
          line = '';
        }
        line += character;
      }
    }
    lines.push(line);
  }
  return lines;
}

export function layout(root, context, style = DEFAULT_STYLE) {
  const nodes = [];
  const edges = [];
  const widthsByDepth = [];
  const outline = style === 'outline';
  const boards = style === 'boards';

  function prepare(node, depth, color) {
    const baseWidth = outline || (boards && !depth) ? 320 : node.image ? 282 : boards ? 246 : depth ? NODE_WIDTH : ROOT_WIDTH;
    const minimumWidth = Math.max(baseWidth, node.text.length > 300 ? 320 : node.text.length > 150 ? 240 : 0);
    const theme = depth ? PALETTE[node.color ?? color] : ROOT;
    context.font = nodeFont(!depth);
    const text = displayText(node);
    const math = mathRows(text, minimumWidth - 31, context, depth ? 14 : 17);
    const width = math ? math.width + 31 : minimumWidth;
    widthsByDepth[depth] = Math.max(widthsByDepth[depth] ?? 0, width);
    const rows = math?.rows;
    const lines = rows ? [] : wrap(text, width - 31, context);
    const contentHeight = rows ? rows.reduce((sum, row) => sum + row.height, 0) : lines.length * 18;
    const textHeight = Math.max(depth ? 43 : 54, contentHeight + 20);
    const imageScale = node.image ? Math.min((width - 28) / node.image.width, 154 / node.image.height, 1) : 0;
    const image = node.image && { ...node.image, width: imageScale * node.image.width, height: imageScale * node.image.height };
    const height = textHeight + (image ? image.height + 12 : 0);
    const children = node.children.map((child, index) =>
      prepare(child, depth + 1, depth ? node.color ?? color : index % PALETTE.length));
    const rowSpan = Math.max(height, children.reduce((sum, item) => sum + item.rowSpan + ROW_GAP, -ROW_GAP));
    const columnSpan = Math.max(width, children.reduce((sum, item) => sum + item.columnSpan + COLUMN_GAP, -COLUMN_GAP));
    return { node, width, height, textHeight, contentHeight, image, lines, rows, theme, children, depth, rowSpan, columnSpan };
  }

  const columnStarts = [];
  function placeRadial(column, parent, top, direction) {
    for (const child of column) {
      const distance = columnStarts[child.depth] + widthsByDepth[child.depth] / 2;
      child.x = distance * direction;
      child.y = top + child.rowSpan / 2;
      nodes.push(child);
      edges.push({ parent, child, direction, orthogonal: style === 'tree' });
      const height = child.children.reduce((sum, item) => sum + item.rowSpan + ROW_GAP, -ROW_GAP);
      placeRadial(child.children, child, child.y - height / 2, direction);
      top += child.rowSpan + ROW_GAP;
    }
  }

  function placeCascade(node, x, top, parent) {
    Object.assign(node, { x, y: top + node.height / 2 });
    nodes.push(node);
    if (parent) edges.push({ parent, child: node });
    const width = node.children.reduce((sum, child) => sum + child.columnSpan + COLUMN_GAP, -COLUMN_GAP);
    let left = x - width / 2;
    for (const child of node.children) {
      placeCascade(child, left + child.columnSpan / 2, top + node.height + COLUMN_GAP, node);
      left += child.columnSpan + COLUMN_GAP;
    }
  }

  function placeList(node, x, top, indent) {
    Object.assign(node, { x: x + node.width / 2, y: top + node.height / 2 });
    nodes.push(node);
    let next = top + node.height + ROW_GAP / 2;
    for (const child of node.children) next = placeList(child, x + indent, next, indent);
    return next;
  }

  const center = prepare(root, 0, 0);
  if (style === 'cascade') {
    placeCascade(center, 0, 0);
  } else if (outline) {
    placeList(center, 0, 0, 24);
  } else if (boards) {
    const columns = Math.min(3, center.children.length);
    const stride = Math.max(...widthsByDepth) + 32 + (widthsByDepth.length - 2) * 16;
    Object.assign(center, { x: columns ? (columns * stride - 32) / 2 : center.width / 2, y: center.height / 2 });
    nodes.push(center);
    let top = center.height + 30;
    for (let first = 0; first < center.children.length; first += columns) {
      const bottom = center.children.slice(first, first + columns).map((child, index) => placeList(child, index * stride, top, 16));
      top = Math.max(...bottom) + 24;
    }
  } else {
    Object.assign(center, { x: 0, y: 0 });
    nodes.push(center);
    let left = center.width / 2 + COLUMN_GAP;
    for (let depth = 1; depth < widthsByDepth.length; depth++) {
      columnStarts[depth] = left;
      left += widthsByDepth[depth] + COLUMN_GAP;
    }
    for (const direction of style === 'tree' ? [1] : [1, -1]) {
      const column = style === 'tree' ? center.children : center.children.filter((_, index) => index % 2 === (direction === 1 ? 0 : 1));
      const height = column.reduce((sum, child) => sum + child.rowSpan + ROW_GAP, -ROW_GAP);
      placeRadial(column, center, -height / 2, direction);
    }
  }
  const minX = Math.min(...nodes.map(node => node.x - node.width / 2)) - PADDING;
  const maxX = Math.max(...nodes.map(node => node.x + node.width / 2)) + PADDING;
  const minY = Math.min(...nodes.map(node => node.y - node.height / 2)) - PADDING;
  const maxY = Math.max(...nodes.map(node => node.y + node.height / 2)) + PADDING;
  nodes.forEach(node => { node.x -= minX; node.y -= minY; });
  return { nodes, edges, width: maxX - minX, height: maxY - minY };
}

export function edgePath({ parent, child, direction, orthogonal }) {
  if (direction === undefined) {
    const start = parent.y + parent.height / 2;
    const end = child.y - child.height / 2;
    const mid = (start + end) / 2;
    return `M ${parent.x} ${start} C ${parent.x} ${mid} ${child.x} ${mid} ${child.x} ${end}`;
  }
  const start = parent.x + direction * parent.width / 2;
  const end = child.x - direction * child.width / 2;
  const mid = (start + end) / 2;
  if (orthogonal) return `M ${start} ${parent.y} H ${mid} V ${child.y} H ${end}`;
  return `M ${start} ${parent.y} C ${mid} ${parent.y} ${mid} ${child.y} ${end} ${child.y}`;
}

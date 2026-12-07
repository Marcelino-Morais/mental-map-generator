export const MAX_NODES = 180;
export const MAX_DEPTH = 8;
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
  function visit(node, depth) {
    if (!node || typeof node !== 'object' || typeof node.id !== 'string' || node.id.length > 64 ||
        ids.has(node.id) || typeof node.text !== 'string' || node.text.length > 240 ||
        !Array.isArray(node.children) || depth > MAX_DEPTH || ids.size >= MAX_NODES ||
        !(node.color === null || (Number.isInteger(node.color) && PALETTE[node.color]))) {
      throw new Error('O PDF contém um mapa que não é compatível com esta versão do Clareia.');
    }
    ids.add(node.id);
    return { id: node.id, text: node.text, color: node.color, children: node.children.map(child => visit(child, depth + 1)) };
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

export function layout(root, context) {
  const nodes = [];
  const edges = [];

  function prepare(node, depth, color, direction) {
    const width = depth ? NODE_WIDTH : ROOT_WIDTH;
    const theme = depth ? PALETTE[node.color ?? color] : ROOT;
    context.font = nodeFont(!depth);
    const lines = wrap(displayText(node), width - 31, context);
    const height = Math.max(depth ? 43 : 54, lines.length * 18 + 20);
    const children = node.children.map(child => prepare(child, depth + 1, node.color ?? color, direction));
    const stack = children.reduce((sum, item) => sum + item.span + ROW_GAP, -ROW_GAP);
    return { node, width, height, lines, theme, children, direction, depth, span: Math.max(height, stack) };
  }

  const center = prepare({ ...root, children: [] }, 0, 0, 0);
  const columns = [[], []];
  root.children.forEach((child, index) => {
    const side = index % 2;
    columns[side].push(prepare(child, 1, index % PALETTE.length, side ? -1 : 1));
  });
  function place(column, parent, top) {
    for (const child of column) {
      const distance = center.width / 2 + COLUMN_GAP + child.width / 2 + (child.depth - 1) * (NODE_WIDTH + COLUMN_GAP);
      child.x = distance * child.direction;
      child.y = top + child.span / 2;
      nodes.push(child);
      edges.push({ parent, child });
      const height = child.children.reduce((sum, item) => sum + item.span + ROW_GAP, -ROW_GAP);
      place(child.children, child, child.y - height / 2);
      top += child.span + ROW_GAP;
    }
  }

  Object.assign(center, { x: 0, y: 0, node: root });
  nodes.push(center);
  for (const column of columns) {
    const height = column.reduce((sum, child) => sum + child.span + ROW_GAP, -ROW_GAP);
    place(column, center, -height / 2);
  }
  const minX = Math.min(...nodes.map(node => node.x - node.width / 2)) - PADDING;
  const maxX = Math.max(...nodes.map(node => node.x + node.width / 2)) + PADDING;
  const minY = Math.min(...nodes.map(node => node.y - node.height / 2)) - PADDING;
  const maxY = Math.max(...nodes.map(node => node.y + node.height / 2)) + PADDING;
  nodes.forEach(node => { node.x -= minX; node.y -= minY; });
  return { nodes, edges, width: maxX - minX, height: maxY - minY };
}

export function edgePoints({ parent, child }) {
  const start = parent.x + child.direction * parent.width / 2;
  const end = child.x - child.direction * child.width / 2;
  const mid = (start + end) / 2;
  return { start, end, mid, fromY: parent.y, toY: child.y };
}

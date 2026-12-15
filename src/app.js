import '@fontsource-variable/inter';
import './style.css';
import boards from 'lucide-static/icons/layout-grid.svg?raw';
import branch from 'lucide-static/icons/git-branch.svg?raw';
import cascade from 'lucide-static/icons/git-fork.svg?raw';
import chevron from 'lucide-static/icons/chevron-right.svg?raw';
import download from 'lucide-static/icons/download.svg?raw';
import expand from 'lucide-static/icons/maximize.svg?raw';
import fileText from 'lucide-static/icons/file-text.svg?raw';
import folder from 'lucide-static/icons/folder-open.svg?raw';
import github from 'lucide-static/icons/code-xml.svg?raw';
import minus from 'lucide-static/icons/minus.svg?raw';
import moon from 'lucide-static/icons/moon.svg?raw';
import mouse from 'lucide-static/icons/mouse-pointer-2.svg?raw';
import network from 'lucide-static/icons/network.svg?raw';
import outline from 'lucide-static/icons/list-tree.svg?raw';
import panel from 'lucide-static/icons/panel-right.svg?raw';
import plus from 'lucide-static/icons/plus.svg?raw';
import redo from 'lucide-static/icons/redo-2.svg?raw';
import shield from 'lucide-static/icons/shield-check.svg?raw';
import shrink from 'lucide-static/icons/minimize.svg?raw';
import sun from 'lucide-static/icons/sun.svg?raw';
import trash from 'lucide-static/icons/trash-2.svg?raw';
import undo from 'lucide-static/icons/undo-2.svg?raw';
import upload from 'lucide-static/icons/upload.svg?raw';
import workflow from 'lucide-static/icons/workflow.svg?raw';
import { DEFAULT_STYLE, displayText, edgePath, example, indexTree, layout, MAP_STYLES, MAX_DEPTH, MAX_MAP_IMAGE_DATA, MAX_NODES, MAX_TOPIC_TEXT, nodeFont, PALETTE, topic, topicTextBoundary, topicTextLength, validateMap } from './map.js';
import { exportPdf, importFile } from './files.js';
import { generateMap, MAX_SOURCE_TEXT } from './generate.js';
import { containsFormula, formulaSvg, loadFormulaRenderer } from './math.js';

const icons = { boards, branch, cascade, chevron, download, expand, fileText, folder, github, minus, moon, mouse, network, outline, panel, plus, redo, shield, shrink, sun, trash, undo, upload, workflow };
const $ = id => document.getElementById(id);
document.querySelectorAll('[data-icon]').forEach(element => {
  element.setAttribute('aria-hidden', 'true');
  element.innerHTML = icons[element.dataset.icon];
});

const themeKey = 'clareia-theme';
const systemTheme = matchMedia('(prefers-color-scheme: dark)');
const themeButton = $('theme-toggle');
let preferredTheme;
try {
  preferredTheme = localStorage.getItem(themeKey);
} catch {
  // The theme can still be changed for this session.
}

function applyTheme() {
  const dark = preferredTheme === 'dark' || (preferredTheme !== 'light' && systemTheme.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  themeButton.setAttribute('aria-pressed', String(dark));
  document.querySelector('meta[name="theme-color"]').content = dark ? '#101815' : '#f5f7f4';
}

function selectTheme(theme) {
  preferredTheme = theme;
  try {
    localStorage.setItem(themeKey, preferredTheme);
  } catch {
    // The current preference is already held in memory.
  }
  applyTheme();
}

themeButton.addEventListener('click', () => {
  selectTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
});
systemTheme.addEventListener('change', applyTheme);
applyTheme();

const storageKey = 'clareia-draft-v1';
const editor = $('editor');
const fullscreen = $('fullscreen');
const stylePanel = $('map-styles');
const viewport = $('viewport');
const diagram = $('diagram');
const inspector = $('topic-inspector');
const inspectorToggle = $('inspector-toggle');
const inspectorKey = 'clareia-inspector';
const dragPreview = $('drag-preview');
const context = document.createElement('canvas').getContext('2d');
let root = example();
let mapStyle = DEFAULT_STYLE;
let isExample = true;
let saved = '';
try {
  const draft = JSON.parse(localStorage.getItem(storageKey));
  if (draft) {
    root = validateMap(draft.root);
    mapStyle = MAP_STYLES.includes(draft.style) ? draft.style : DEFAULT_STYLE;
    saved = draft.saved ?? '';
    if (draft.pdfSaved || (!draft.style && saved === JSON.stringify(root))) saved = serializeMap();
    isExample = draft.isExample === true;
  }
} catch {
  // A draft can be missing or unavailable in private browsing.
}
let selected = root.id;
let indexed;
let drawing;
let formulasReady;
let zoom = 1;
let mousePoint;
let gesture;
let dragFrame;
let panSpace = { left: 0, right: 0, top: 0, bottom: 0 };
let busy = false;
let editedThisFocus = false;
let storageAvailable = true;
let changingFullscreen = false;
const before = [];
const after = [];

function toast(message, error = false, persistent = false) {
  const notice = $('notice');
  clearTimeout(toast.timer);
  notice.textContent = message;
  notice.classList.toggle('error', error);
  notice.hidden = false;
  if (!persistent) toast.timer = setTimeout(() => { notice.hidden = true; }, error ? 8500 : 4300);
}

function serializeMap() {
  return JSON.stringify({ root, style: mapStyle });
}

function persist() {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ root, pdfSaved: serializeMap() === saved, style: mapStyle, isExample }));
  } catch {
    storageAvailable = false;
  }
}

function renderHeader() {
  $('map-title').textContent = displayText(root);
  $('map-status').textContent = busy || (isExample ? 'Mapa de exemplo' :
    serializeMap() === saved ? 'PDF salvo' : storageAvailable ? 'Rascunho neste navegador' : 'Alterações nesta sessão');
  $('undo').disabled = Boolean(busy) || !before.length;
  $('redo').disabled = Boolean(busy) || !after.length;
  $('export').disabled = Boolean(busy);
  stylePanel.disabled = Boolean(busy);
}

function snapshot(editsContent = true) {
  before.push({ root: structuredClone(root), mapStyle, selected, isExample });
  if (before.length > 60) before.shift();
  after.length = 0;
  if (editsContent) isExample = false;
}

function history(from, to) {
  if (!from.length) return;
  const previousStyle = mapStyle;
  to.push({ root, mapStyle, selected, isExample });
  ({ root, mapStyle, selected, isExample } = from.pop());
  persist();
  editedThisFocus = false;
  render();
  if (mapStyle !== previousStyle) resetZoom();
  if (document.activeElement === document.body) focusNode();
}

function svg(tag, attributes = {}) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value));
  return element;
}

function renderDiagram() {
  endGesture();
  if (!formulasReady && [...indexed.values()].some(({ node }) => containsFormula(node.text))) {
    formulasReady = loadFormulaRenderer().then(renderDiagram, () => {
      toast('Não foi possível carregar a visualização das fórmulas.', true);
    });
  }
  drawing = layout(root, context, mapStyle);
  const sheet = document.createElement('div');
  sheet.className = 'sheet';
  sheet.style.width = drawing.width + 'px';
  sheet.style.height = drawing.height + 'px';
  const lines = svg('svg', { width: drawing.width, height: drawing.height, 'aria-hidden': 'true' });
  for (const edge of drawing.edges) {
    lines.append(svg('path', {
      d: edgePath(edge),
      fill: 'none', stroke: edge.child.theme.accent, 'stroke-width': 2
    }));
  }
  sheet.append(lines);
  for (const entry of drawing.nodes) {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = entry.depth ? 'node' : 'node root';
    node.dataset.id = entry.node.id;
    node.setAttribute('aria-label', displayText(entry.node));
    node.setAttribute('aria-pressed', entry.node.id === selected);
    node.tabIndex = entry.node.id === selected ? 0 : -1;
    Object.assign(node.style, {
      width: entry.width + 'px', height: entry.height + 'px',
      left: entry.x - entry.width / 2 + 'px', top: entry.y - entry.height / 2 + 'px'
    });
    for (const [key, value] of Object.entries(entry.theme)) node.style.setProperty('--node-' + key, value);
    const label = document.createElement('span');
    label.className = 'node-label';
    label.style.height = entry.textHeight + 'px';
    for (const row of entry.rows ?? []) {
      const caption = document.createElement('span');
      caption.className = 'math-row';
      caption.style.height = row.height + 'px';
      for (const run of row.runs) {
        const part = run.markup ? formulaSvg(run) : document.createElement('span');
        if (run.text) part.textContent = run.text;
        part.style.left = run.x + 'px';
        caption.append(part);
      }
      label.append(caption);
    }
    for (const line of entry.lines) {
      const caption = document.createElement('span');
      caption.textContent = line || '\u00a0';
      label.append(caption);
    }
    node.append(label);
    if (entry.image) {
      const image = document.createElement('img');
      image.alt = '';
      image.draggable = false;
      image.src = entry.image.src;
      image.decoding = 'async';
      image.style.width = entry.image.width + 'px';
      image.style.height = entry.image.height + 'px';
      node.append(image);
    }
    sheet.append(node);
  }
  diagram.replaceChildren(sheet);
  applyZoom();
}

function applyZoom() {
  const width = Math.max(viewport.clientWidth, Math.ceil(drawing.width * zoom));
  const height = Math.max(viewport.clientHeight, Math.ceil(drawing.height * zoom));
  diagram.style.width = width + panSpace.left + panSpace.right + 'px';
  diagram.style.height = height + panSpace.top + panSpace.bottom + 'px';
  const { style } = diagram.firstElementChild;
  style.left = (width - drawing.width * zoom) / 2 + panSpace.left + 'px';
  style.top = (height - drawing.height * zoom) / 2 + panSpace.top + 'px';
  style.transform = 'scale(' + zoom + ')';
  $('zoom-value').textContent = Math.round(zoom * 100) + '%';
}

function setZoom(value, x = viewport.clientWidth / 2, y = viewport.clientHeight / 2) {
  const next = Math.min(2, Math.max(.015, value));
  if (next === zoom) return;
  const sheet = diagram.firstElementChild;
  const mapX = (viewport.scrollLeft + x - sheet.offsetLeft) / zoom;
  const mapY = (viewport.scrollTop + y - sheet.offsetTop) / zoom;
  zoom = next;
  applyZoom();
  viewport.scrollLeft = sheet.offsetLeft + mapX * zoom - x;
  viewport.scrollTop = sheet.offsetTop + mapY * zoom - y;
}

function zoomAtPointer(value, { clientX, clientY }) {
  const { left, top } = viewport.getBoundingClientRect();
  setZoom(value, clientX - left, clientY - top);
}

function zoomStep(direction) {
  return direction > 0 ? Math.max(zoom * 1.2, zoom + .03) : zoom / 1.2;
}

function centerSelection() {
  const center = drawing.nodes.find(entry => entry.node.id === selected);
  viewport.scrollLeft = diagram.firstElementChild.offsetLeft + center.x * zoom - viewport.clientWidth / 2;
  viewport.scrollTop = diagram.firstElementChild.offsetTop + center.y * zoom - viewport.clientHeight / 2;
}

function setInspectorExpanded(expanded) {
  inspector.hidden = !expanded;
  inspectorToggle.setAttribute('aria-expanded', String(expanded));
  const action = expanded ? 'Recolher painel de edição' : 'Abrir painel de edição';
  inspectorToggle.setAttribute('aria-label', action);
  inspectorToggle.title = action;
}

function toggleInspector(expanded) {
  if (!drawing || expanded === !inspector.hidden) return;
  const sheet = diagram.firstElementChild;
  const x = viewport.scrollLeft + viewport.clientWidth / 2 - sheet.offsetLeft;
  const y = viewport.scrollTop + viewport.clientHeight / 2 - sheet.offsetTop;
  setInspectorExpanded(expanded);
  applyZoom();
  viewport.scrollLeft = sheet.offsetLeft + x - viewport.clientWidth / 2;
  viewport.scrollTop = sheet.offsetTop + y - viewport.clientHeight / 2;
  try { localStorage.setItem(inspectorKey, expanded ? 'open' : 'closed'); } catch { /* Storage is optional. */ }
}

function focusTopicText(selectText = false) {
  toggleInspector(true);
  const field = $('topic-text');
  field.focus({ preventScroll: true });
  if (selectText) field.select();
}

function resetZoom() {
  panSpace = { left: 0, right: 0, top: 0, bottom: 0 };
  applyZoom();
  const ideal = Math.min(1, (viewport.clientWidth - 16) / drawing.width, (viewport.clientHeight - 37) / drawing.height);
  setZoom(Math.max(.72, ideal));
  centerSelection();
}

function renderFullscreen() {
  const active = document.fullscreenElement === editor || editor.classList.contains('is-fullscreen');
  fullscreen.classList.toggle('is-active', active);
  $('fullscreen-label').textContent = active ? 'Sair da tela inteira' : 'Tela inteira';
  requestAnimationFrame(() => {
    applyZoom();
    centerSelection();
  });
}

async function toggleFullscreen() {
  if (changingFullscreen) return;
  changingFullscreen = true;
  try {
    if (editor.classList.contains('is-fullscreen')) {
      editor.classList.remove('is-fullscreen');
    } else if (document.fullscreenElement === editor) {
      await document.exitFullscreen();
    } else if (editor.requestFullscreen) {
      try {
        await editor.requestFullscreen();
      } catch {
        editor.classList.add('is-fullscreen');
      }
    } else {
      editor.classList.add('is-fullscreen');
    }
  } finally {
    changingFullscreen = false;
    renderFullscreen();
  }
}

function focusNode() {
  const node = [...diagram.querySelectorAll('.node')].find(button => button.dataset.id === selected);
  node?.focus({ preventScroll: true });
  node?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function branchLimits(node) {
  const descendants = indexTree(node);
  const height = Math.max(...[...descendants.values()].map(entry => entry.depth));
  return { descendants, height };
}

function acceptsBranch(entry, { descendants, height }) {
  return !descendants.has(entry.node.id) && entry.depth + height < MAX_DEPTH;
}

function moveBranch({ node, parent }, destination, index = destination.children.length) {
  const from = parent.children.indexOf(node);
  if (parent === destination && from < index) index--;
  if (parent === destination && from === index) return;
  update(() => {
    parent.children.splice(from, 1);
    destination.children.splice(index, 0, node);
    selected = node.id;
  });
}

function renderInspector() {
  const { node, parent, depth } = indexed.get(selected);
  $('topic-text').value = node.text;
  renderTopicCount(node.text);
  $('open-image').hidden = !node.image;
  $('position-field').hidden = !parent;
  $('color-field').hidden = !parent;
  $('add-sibling').disabled = !parent || indexed.size >= MAX_NODES;
  $('add-child').disabled = depth >= MAX_DEPTH || indexed.size >= MAX_NODES;
  $('delete').disabled = !parent;
  if (!parent) return;

  const limits = branchLimits(node);
  const candidates = [...indexed.values()].filter(entry => acceptsBranch(entry, limits));
  $('parent-topic').replaceChildren(...candidates.map(entry =>
    new Option('  '.repeat(entry.depth) + displayText(entry.node), entry.node.id, false, entry.node === parent)));
  const colorField = $('colors');
  for (const swatch of colorField.children) {
    swatch.setAttribute('aria-pressed', node.color === Number(swatch.dataset.color));
  }
}

function render() {
  indexed = indexTree(root);
  stylePanel.querySelector(`[value="${mapStyle}"]`).checked = true;
  renderHeader();
  renderDiagram();
  renderInspector();
}

function select(id) {
  selected = id;
  editedThisFocus = false;
  for (const node of diagram.querySelectorAll('.node')) {
    const active = node.dataset.id === id;
    node.setAttribute('aria-pressed', active);
    node.tabIndex = active ? 0 : -1;
  }
  renderInspector();
}

function update(change) {
  snapshot();
  change();
  persist();
  render();
}

function add(child) {
  const { node, parent, depth } = indexed.get(selected);
  const target = child ? node : parent;
  if (!target || indexed.size >= MAX_NODES || (child && depth >= MAX_DEPTH)) return;
  update(() => {
    const entry = topic('');
    const index = child ? target.children.length : target.children.indexOf(node) + 1;
    target.children.splice(index, 0, entry);
    selected = entry.id;
  });
  focusNode();
  focusTopicText();
}

function remove() {
  const { node, parent } = indexed.get(selected);
  if (!parent) return;
  update(() => {
    parent.children.splice(parent.children.indexOf(node), 1);
    selected = parent.id;
  });
  focusNode();
}

function replace(next, restored = false, style = mapStyle) {
  update(() => {
    root = next;
    mapStyle = style;
    selected = root.id;
    saved = restored ? serializeMap() : '';
  });
  resetZoom();
}

async function confirmReplace() {
  if (isExample || serializeMap() === saved) return true;
  const dialog = $('replace-dialog');
  if (dialog.open) return false;
  dialog.returnValue = 'cancel';
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'replace'), { once: true }));
}

function setBusy(message) {
  if (message) endGesture();
  busy = message;
  document.querySelector('.workspace').inert = Boolean(message);
  for (const id of ['import', 'from-text', 'new', 'open']) $(id).disabled = Boolean(message);
  renderHeader();
}

async function openFiles(files, onlyMap) {
  if (!files.length || busy) return;
  if (files.length > 8) {
    toast('Escolha até oito arquivos de cada vez.', true);
    return;
  }
  if (!await confirmReplace()) return;
  setBusy('Lendo arquivo…');
  toast('Gerando ou reabrindo o mapa…', false, true);
  try {
    const imports = [];
    for (const file of files) imports.push(await importFile(file, onlyMap));
    if (imports.length === 1) {
      const { root, restored, style, theme } = imports[0];
      replace(root, restored, style);
      if (theme) selectTheme(theme);
      toast(imports[0].restored ? 'PDF reaberto. Você pode continuar editando.' : 'Mapa gerado. Clique em um tópico para editar.');
    } else {
      const combined = topic('Materiais de estudo', imports.map(({ root }) => root));
      const entries = [...indexTree(combined).values()];
      if (entries.length > MAX_NODES || entries.some(entry => entry.depth > MAX_DEPTH)) {
        throw new Error('O mapa combinado ficou grande demais. Importe menos arquivos por vez.');
      }
      if (entries.reduce((total, { node }) => total + (node.image?.src.length ?? 0), 0) > MAX_MAP_IMAGE_DATA) {
        throw new Error('O mapa combinado tem muitas imagens. Importe menos arquivos por vez.');
      }
      replace(combined);
      toast('Mapa criado com ' + files.length + ' arquivos.');
    }
  } catch (error) {
    toast(error.message || 'Não foi possível importar o arquivo.', true);
  } finally {
    setBusy(false);
  }
}

for (const [color, value] of PALETTE.entries()) {
  const swatch = document.createElement('button');
  swatch.type = 'button';
  swatch.className = 'swatch';
  swatch.dataset.color = color;
  swatch.title = value.name;
  swatch.setAttribute('aria-label', value.name);
  swatch.style.setProperty('--swatch', value.accent);
  $('colors').append(swatch);
}
$('colors').addEventListener('click', event => {
  const swatch = event.target.closest('[data-color]');
  if (!swatch) return;
  const { node } = indexed.get(selected);
  const color = Number(swatch.dataset.color);
  update(() => { node.color = node.color === color ? null : color; });
});
$('parent-topic').addEventListener('change', event => {
  const source = indexed.get(selected);
  const target = indexed.get(event.target.value);
  if (source.parent && target && acceptsBranch(target, branchLimits(source.node))) moveBranch(source, target.node);
});
function renderTopicCount(text) {
  $('topic-count').textContent = `${topicTextLength(text)}/${MAX_TOPIC_TEXT} letras e números`;
}

function updateTopicText() {
  const field = $('topic-text');
  const { node } = indexed.get(selected);
  const value = field.value;
  if (topicTextBoundary(value) !== value.length) {
    const cursor = field.selectionStart;
    let start = 0;
    while (start < cursor && value[start] === node.text[start]) start++;
    const prefix = value.slice(0, start);
    const suffix = value.slice(cursor);
    const budget = MAX_TOPIC_TEXT - topicTextLength(prefix + suffix);
    const insertion = value.slice(start, cursor);
    const kept = insertion.slice(0, topicTextBoundary(insertion, Math.max(0, budget)));
    field.value = budget >= 0 ? prefix + kept + suffix : value.slice(0, topicTextBoundary(value));
    field.setSelectionRange(start + kept.length, start + kept.length);
  }
  renderTopicCount(field.value);
  if (node.text === field.value) return;
  if (!editedThisFocus) {
    snapshot();
    editedThisFocus = true;
  }
  node.text = field.value;
  persist();
  renderHeader();
  renderDiagram();
}

$('topic-text').addEventListener('input', event => {
  if (!event.isComposing) updateTopicText();
});
$('topic-text').addEventListener('compositionend', updateTopicText);
$('topic-text').addEventListener('blur', () => { editedThisFocus = false; });
$('topic-text').addEventListener('keydown', event => {
  if (event.key === 'Escape') focusNode();
});
$('open-image').addEventListener('click', () => {
  const { node } = indexed.get(selected);
  if (!node.image) return;
  $('image-title').textContent = displayText(node);
  $('image-page').textContent = 'Página ' + node.image.page + ' do PDF original';
  $('image-preview').src = node.image.src;
  $('image-preview').alt = displayText(node);
  $('image-dialog').showModal();
});
diagram.addEventListener('click', event => {
  const node = event.target.closest('.node');
  if (node) select(node.dataset.id);
});
diagram.addEventListener('dblclick', event => {
  if (!event.target.closest('.node')) return;
  focusTopicText(true);
});

function endGesture() {
  if (!gesture) return;
  const { pointerId, sourceElement, marked } = gesture;
  gesture = undefined;
  cancelAnimationFrame(dragFrame);
  if (viewport.hasPointerCapture(pointerId)) viewport.releasePointerCapture(pointerId);
  delete viewport.dataset.gesture;
  sourceElement?.classList.remove('drag-source');
  if (marked) delete marked.dataset.drop;
  dragPreview.hidden = true;
}

function panTo(x, y) {
  const width = viewport.clientWidth;
  const height = viewport.clientHeight;
  const maxX = Math.max(0, Math.ceil(drawing.width * zoom) - width);
  const maxY = Math.max(0, Math.ceil(drawing.height * zoom) - height);
  x = Math.round(Math.max(-width / 2, Math.min(maxX + width / 2, x)));
  y = Math.round(Math.max(-height / 2, Math.min(maxY + height / 2, y)));
  panSpace = { left: Math.max(0, -x), right: Math.max(0, x - maxX), top: Math.max(0, -y), bottom: Math.max(0, y - maxY) };
  applyZoom();
  viewport.scrollLeft = x + panSpace.left;
  viewport.scrollTop = y + panSpace.top;
}

function markDrop() {
  const { x, y } = gesture;
  if (gesture.marked) delete gesture.marked.dataset.drop;
  gesture.marked = null;
  gesture.destination = null;
  const element = document.elementFromPoint(x, y)?.closest('.node');
  if (!element || !diagram.contains(element)) return;
  const target = indexed.get(element.dataset.id);
  const horizontal = mapStyle === 'cascade';
  const bounds = element.getBoundingClientRect();
  const relative = horizontal ? (x - bounds.left) / bounds.width : (y - bounds.top) / bounds.height;
  const before = target.parent && relative < .24;
  const after = target.parent && relative > .76;
  const parent = before || after ? target.parent : target.node;
  if (!acceptsBranch(indexed.get(parent.id), gesture.limits)) return;
  const index = before || after ? parent.children.indexOf(target.node) + Number(Boolean(after)) : parent.children.length;
  const from = gesture.source.parent.children.indexOf(gesture.source.node);
  if (parent === gesture.source.parent && (index === from || index === from + 1)) return;
  element.dataset.drop = before ? (horizontal ? 'left' : 'top') : after ? (horizontal ? 'right' : 'bottom') : 'inside';
  gesture.marked = element;
  gesture.destination = { parent, index };
}

function scrollDuringDrag() {
  const { x, y } = gesture;
  const { left, right, top, bottom } = viewport.getBoundingClientRect();
  if (x >= left && x <= right && y >= top && y <= bottom) {
    const edgeSpeed = (value, start, end) => Math.max(0, 32 - (end - value)) - Math.max(0, 32 - (value - start));
    const { scrollLeft, scrollTop } = viewport;
    viewport.scrollBy(edgeSpeed(x, left, right) / 3, edgeSpeed(y, top, bottom) / 3);
    if (scrollLeft !== viewport.scrollLeft || scrollTop !== viewport.scrollTop) markDrop();
  }
  dragFrame = requestAnimationFrame(scrollDuringDrag);
}

viewport.addEventListener('pointerdown', event => {
  if (busy || gesture || !event.isPrimary) return;
  const { button, clientX, clientY, pointerId } = event;
  if (button === 1) {
    event.preventDefault();
    gesture = { pointerId, kind: 'pan', startX: clientX, startY: clientY,
      left: viewport.scrollLeft - panSpace.left, top: viewport.scrollTop - panSpace.top };
    viewport.dataset.gesture = 'pan';
    viewport.setPointerCapture(pointerId);
  } else if (button === 0) {
    const sourceElement = event.target.closest('.node:not(.root)');
    if (!sourceElement) return;
    gesture = { pointerId, kind: 'pending', sourceElement, source: indexed.get(sourceElement.dataset.id),
      startX: clientX, startY: clientY };
  }
});

document.addEventListener('pointermove', event => {
  if (!gesture || event.pointerId !== gesture.pointerId) return;
  const { clientX, clientY } = event;
  const dx = clientX - gesture.startX;
  const dy = clientY - gesture.startY;
  if (gesture.kind === 'pan') {
    if (!(event.buttons & 4)) return endGesture();
    panTo(gesture.left - dx, gesture.top - dy);
    return;
  }
  if (!(event.buttons & 1)) return endGesture();
  if (gesture.kind === 'pending') {
    if (Math.hypot(dx, dy) < 5) return;
    gesture.kind = 'drag';
    gesture.limits = branchLimits(gesture.source.node);
    viewport.dataset.gesture = 'drag';
    viewport.setPointerCapture(event.pointerId);
    gesture.sourceElement.classList.add('drag-source');
    dragPreview.textContent = displayText(gesture.source.node);
    dragPreview.hidden = false;
    dragFrame = requestAnimationFrame(scrollDuringDrag);
  }
  gesture.x = clientX;
  gesture.y = clientY;
  dragPreview.style.left = Math.min(clientX + 12, window.innerWidth - dragPreview.offsetWidth - 8) + 'px';
  dragPreview.style.top = Math.min(clientY + 12, window.innerHeight - dragPreview.offsetHeight - 8) + 'px';
  markDrop();
});

document.addEventListener('pointerup', event => {
  if (!gesture || event.pointerId !== gesture.pointerId) return;
  if (gesture.kind === 'drag') {
    gesture.x = event.clientX;
    gesture.y = event.clientY;
    markDrop();
  }
  const { source, destination } = gesture;
  endGesture();
  if (destination) {
    moveBranch(source, destination.parent, destination.index);
    focusNode();
  }
});

document.addEventListener('pointercancel', event => {
  if (event.pointerId === gesture?.pointerId) endGesture();
});
viewport.addEventListener('lostpointercapture', event => {
  if (event.target === viewport && event.pointerId === gesture?.pointerId) endGesture();
});
viewport.addEventListener('auxclick', event => {
  if (event.button === 1) event.preventDefault();
});

diagram.addEventListener('keydown', event => {
  if (!event.target.closest('.node') || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === 'Insert' || event.key === 'Enter' || event.key === 'Delete' || event.key === 'F2') {
    event.preventDefault();
    if (event.key === 'Insert') add(true);
    if (event.key === 'Enter') add(selected === root.id);
    if (event.key === 'Delete') remove();
    if (event.key === 'F2') focusTopicText();
  } else if (event.key.startsWith('Arrow')) {
    const list = [...indexed.keys()];
    const step = ['ArrowDown', 'ArrowRight'].includes(event.key) ? 1 : -1;
    const index = list.indexOf(selected) + step;
    if (list[index]) {
      event.preventDefault();
      select(list[index]);
      focusNode();
    }
  }
});

$('add-child').addEventListener('click', () => add(true));
$('add-sibling').addEventListener('click', () => add(false));
$('delete').addEventListener('click', remove);
$('undo').addEventListener('click', () => history(before, after));
$('redo').addEventListener('click', () => history(after, before));
document.addEventListener('keydown', event => {
  if (busy || !(event.ctrlKey || event.metaKey) || event.altKey || event.target.matches('textarea, input, select')) return;
  if (event.key.toLowerCase() === 'z') {
    event.preventDefault();
    if (event.shiftKey) history(after, before);
    else history(before, after);
  } else if (event.key.toLowerCase() === 'y') {
    event.preventDefault();
    history(after, before);
  }
});
$('zoom-in').addEventListener('click', () => setZoom(zoomStep(1)));
$('zoom-out').addEventListener('click', () => setZoom(zoomStep(-1)));

viewport.addEventListener('wheel', event => {
  if (busy || !event.ctrlKey || !event.deltaY) return;
  event.preventDefault();
  const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 :
    event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? viewport.clientHeight : 1;
  const distance = Math.min(240, Math.max(-240, event.deltaY * unit));
  zoomAtPointer(zoom * Math.exp(-distance / 600), event);
}, { passive: false });

document.addEventListener('pointermove', event => {
  if (event.pointerType === 'mouse') mousePoint = { clientX: event.clientX, clientY: event.clientY };
});
document.addEventListener('pointerout', event => {
  if (event.pointerType === 'mouse' && !event.relatedTarget) mousePoint = undefined;
});
window.addEventListener('blur', () => {
  mousePoint = undefined;
  endGesture();
});

document.addEventListener('keydown', event => {
  if (busy || event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.altKey || !mousePoint) return;
  const increase = event.key === '+' || event.key === '=' || event.code === 'NumpadAdd';
  const decrease = event.key === '-' || event.key === '_' || event.code === 'NumpadSubtract';
  if ((!increase && !decrease) ||
      !viewport.contains(document.elementFromPoint(mousePoint.clientX, mousePoint.clientY))) return;
  event.preventDefault();
  zoomAtPointer(zoomStep(increase ? 1 : -1), mousePoint);
});

fullscreen.addEventListener('click', toggleFullscreen);
inspectorToggle.addEventListener('click', () => toggleInspector(inspector.hidden));
document.addEventListener('fullscreenchange', renderFullscreen);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && gesture) {
    event.preventDefault();
    endGesture();
    return;
  }
  if (event.key === 'Escape' && editor.classList.contains('is-fullscreen') && !document.querySelector('dialog[open]')) {
    toggleFullscreen();
    fullscreen.focus({ preventScroll: true });
  }
});

stylePanel.addEventListener('change', event => {
  const style = event.target.value;
  if (!MAP_STYLES.includes(style) || style === mapStyle || busy) return;
  snapshot(false);
  mapStyle = style;
  persist();
  renderHeader();
  renderDiagram();
  resetZoom();
});

$('import').addEventListener('click', () => $('source-file').click());
$('open').addEventListener('click', () => $('map-file').click());

const textDialog = $('text-dialog');
const sourceText = $('source-text');
$('from-text').addEventListener('click', () => textDialog.showModal());
sourceText.addEventListener('input', () => sourceText.setCustomValidity(''));
textDialog.querySelector('form').addEventListener('submit', async event => {
  if (event.submitter?.value === 'cancel') return;
  event.preventDefault();
  const input = sourceText.value.trim();
  if (!input || input.length > MAX_SOURCE_TEXT) {
    sourceText.setCustomValidity(input ? 'O texto deve ter até 220 mil caracteres.' : 'Cole ou digite um texto para gerar o mapa.');
    sourceText.reportValidity();
    return;
  }

  let next;
  try {
    next = generateMap(input, 'Texto escrito');
  } catch {
    sourceText.setCustomValidity('Não foi possível gerar um mapa com este texto.');
    sourceText.reportValidity();
    return;
  }
  textDialog.close();
  if (!await confirmReplace()) {
    textDialog.showModal();
    return;
  }
  replace(next);
  sourceText.value = '';
  focusNode();
  toast('Mapa gerado. Clique em um tópico para editar.');
});

$('new').addEventListener('click', async () => {
  if (!await confirmReplace()) return;
  replace(topic('Ideia central'));
  focusTopicText(true);
});
for (const id of ['source-file', 'map-file']) {
  $(id).addEventListener('change', event => {
    const files = [...event.target.files];
    event.target.value = '';
    openFiles(files, id === 'map-file');
  });
}
window.addEventListener('dragover', event => {
  if (event.dataTransfer.types.includes('Files')) event.preventDefault();
});
window.addEventListener('drop', event => {
  if (!event.dataTransfer.files.length) return;
  event.preventDefault();
  if (textDialog.open) return;
  openFiles([...event.dataTransfer.files], false);
});

$('export').addEventListener('click', async () => {
  const snapshot = structuredClone(root);
  const style = mapStyle;
  const theme = document.documentElement.dataset.theme;
  const background = getComputedStyle(viewport).backgroundColor;
  const palette = new Map([...diagram.querySelectorAll('.node')].map(element => {
    const colors = getComputedStyle(element);
    return [element.dataset.id, { fill: colors.backgroundColor, border: colors.borderTopColor, ink: colors.color }];
  }));
  const savedMap = serializeMap();
  setBusy('Preparando PDF…');
  try {
    await formulasReady;
    const blob = await exportPdf(snapshot, drawing, { style, theme, background, palette });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = (snapshot.text.trim().replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 80).trim() || 'mapa-mental') + '.pdf';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    saved = savedMap;
    persist();
    toast('PDF salvo com os dados para reabrir e editar.');
  } catch (error) {
    toast(error.message || 'Não foi possível salvar o PDF.', true);
  } finally {
    setBusy(false);
  }
});

await Promise.allSettled([document.fonts.load(nodeFont(true)), document.fonts.load(nodeFont(false))]);
try { setInspectorExpanded(localStorage.getItem(inspectorKey) !== 'closed'); } catch { /* Storage is optional. */ }
render();
resetZoom();
new ResizeObserver(applyZoom).observe(viewport);

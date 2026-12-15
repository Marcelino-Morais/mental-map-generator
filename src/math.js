const delimiters = /\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]/gu;
let convert;

export function containsFormula(text) {
  return text.search(delimiters) !== -1;
}

export async function loadFormulaRenderer() {
  ({ convert } = await import('./math-renderer.js'));
}

export function mathRows(text, minimumWidth, context, fontSize) {
  if (!convert) return null;
  const formulas = Array.from(text.matchAll(delimiters), match => {
    const [, inline, block] = match;
    const display = block !== undefined;
    return { match, display, formula: convert(inline ?? block, display), size: Math.max(fontSize, display ? 21 : 17) };
  });
  if (!formulas.length) return null;
  const preferredWidth = Math.ceil(Math.max(...formulas.map(({ formula, size }) => (formula?.width ?? 0) * size)));
  const width = Math.max(minimumWidth, Math.min(600, preferredWidth));
  const rows = [];
  let row = { runs: [], width: 0, height: 18 };
  let gap = 0;

  function nextRow() {
    if (row.runs.length) rows.push(row);
    row = { runs: [], width: 0, height: 18 };
    gap = 0;
  }

  function append(run) {
    if (row.width + gap + run.width > width) nextRow();
    run.x = row.width + (row.runs.length ? gap : 0);
    row.width = run.x + run.width;
    row.height = Math.max(row.height, run.height + (run.markup ? 4 : 0));
    row.runs.push(run);
    gap = 0;
  }

  function appendText(value) {
    for (const token of value.split(/(\s+)/u).filter(Boolean)) {
      if (/^\s/u.test(token)) {
        if (token.includes('\n')) nextRow();
        else gap = context.measureText(' ').width;
        continue;
      }
      const tokenWidth = context.measureText(token).width;
      if (tokenWidth <= width) append({ text: token, width: tokenWidth, height: 18 });
      else for (const character of token) append({ text: character, width: context.measureText(character).width, height: 18 });
    }
  }

  let cursor = 0;
  for (const { match, formula, display, size } of formulas) {
    const [source] = match;
    const { index } = match;
    appendText(text.slice(cursor, index));
    if (formula) {
      if (display) nextRow();
      const scale = Math.min(size, width / formula.width);
      append({ markup: formula.markup, width: formula.width * scale, height: formula.height * scale });
      if (display) nextRow();
    } else appendText(source);
    cursor = index + source.length;
  }
  appendText(text.slice(cursor));
  nextRow();
  return { width, rows };
}

export function formulaSvg(run, ink, scale = 1) {
  const svg = new DOMParser().parseFromString(run.markup, 'image/svg+xml').documentElement;
  svg.setAttribute('width', run.width * scale);
  svg.setAttribute('height', run.height * scale);
  svg.setAttribute('aria-hidden', 'true');
  if (ink) svg.style.color = ink;
  return svg;
}

const delimiters = /\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]/gu;
let convert;

export function containsFormula(text) {
  return text.search(delimiters) !== -1;
}

export async function loadFormulaRenderer() {
  ({ convert } = await import('./math-renderer.js'));
}

export function mathRows(text, width, context, fontSize) {
  if (!convert) return null;
  const matches = [...text.matchAll(delimiters)];
  if (!matches.length) return null;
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
  for (const match of matches) {
    const [source, inline, block] = match;
    const { index } = match;
    appendText(text.slice(cursor, index));
    const formula = convert(inline ?? block, block !== undefined);
    if (formula) {
      if (block !== undefined) nextRow();
      const scale = Math.min(fontSize, width / formula.width);
      append({ markup: formula.markup, width: formula.width * scale, height: formula.height * scale });
      if (block !== undefined) nextRow();
    } else appendText(source);
    cursor = index + source.length;
  }
  appendText(text.slice(cursor));
  nextRow();
  return rows;
}

export function formulaSvg(run, ink) {
  const svg = new DOMParser().parseFromString(run.markup, 'image/svg+xml').documentElement;
  svg.setAttribute('width', run.width);
  svg.setAttribute('height', run.height);
  svg.setAttribute('aria-hidden', 'true');
  if (ink) svg.style.color = ink;
  return svg;
}

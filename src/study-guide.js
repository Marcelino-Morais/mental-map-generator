import { MAX_NODES, topic } from './map.js';
import { topicChunks } from './generate.js';

const dayLabel = /^dia\s+(\d{1,2})(?=\s*(?:[/:·–—-]|$))/iu;
const exercises = /^(?:exercícios|questões)\s+resolvid[oa]s$/iu;
const revision = /^revisão(?:\s+final)?$/iu;
const resolution = /^resolu[çc][ãa]o\s*:?$/iu;

function pageHeader({ lines }) {
  const visible = lines.filter(line => !line.edge && !line.image);
  const top = visible.slice(0, 5);
  const largest = Math.max(0, ...top.map(line => line.size));
  const index = visible.findIndex(line => line.size >= largest * .85 && /\p{L}{2}/u.test(line.text));
  if (index < 0) return null;
  const title = visible[index];
  let last = index;
  while (visible[last + 1] && Math.abs(visible[last + 1].size - title.size) < .6 &&
    Math.abs(visible[last + 1].x - title.x) < 4 && visible[last].y - visible[last + 1].y > 0 &&
    visible[last].y - visible[last + 1].y < title.size * 1.35) last++;
  return {
    title: visible.slice(index, last + 1).map(line => line.text).join(' '),
    label: visible[index - 1]?.text ?? '',
    body: lines.filter((line) => !line.edge && line.y < visible[last].y - 3),
    x: title.x,
    size: title.size
  };
}

function prose(lines) {
  const rows = [];
  for (const line of lines) {
    const previous = rows.at(-1);
    const sameBaseline = previous && Math.abs(line.y - previous.y) <= previous.size * .67 && line.x >= previous.endX - 2;
    if (sameBaseline) {
      const dy = line.y - previous.y;
      if (line.size < previous.size * .94 && Math.abs(dy) >= 2) {
        previous.text += `${dy > 0 ? '^' : '_'}(${line.text})`;
      } else {
        const gap = line.x - previous.endX;
        previous.text += (gap > 32 ? ' — ' : gap > 1 && !/^[,.;:)/]/u.test(line.text) ? ' ' : '') + line.text;
      }
      previous.endX = line.endX;
    } else {
      rows.push({ ...line });
    }
  }
  const paragraphs = [];
  let last;
  for (const row of rows) {
    const wraps = last && row.y < last.y && last.y - row.y <= row.size * 1.55 &&
      Math.abs(row.size - last.size) < 1 && (Math.abs(row.x - last.x) < 4 || last.text.includes(' — ') && row.x > last.x);
    if (wraps) paragraphs[paragraphs.length - 1] += ' ' + row.text;
    else paragraphs.push(row.text);
    last = row;
  }
  return paragraphs;
}

function formulaBounds(lines) {
  return [
    Math.min(...lines.map(line => line.x)) - 4,
    Math.min(...lines.map(line => line.y)) - 5,
    Math.max(...lines.map(line => line.endX)) + 5,
    Math.max(...lines.map(line => line.y + line.size * .86)) + 3
  ];
}

export function planStudyGuide(pages) {
  const headers = pages.map(pageHeader);
  const days = headers.flatMap((header, index) => {
    const match = header?.label.match(dayLabel);
    return match && !pages[index].landscape ? [{ number: Number(match[1]), header, index }] : [];
  });
  if (days.length < 3 || days[0].index === 0 || new Set(days.map(day => day.number)).size !== days.length) return null;
  const root = topic(topicChunks(headers[0]?.title || 'Guia de estudo')[0]);
  const regions = new Map();
  let remaining = MAX_NODES - 1;
  const add = (parent, text) => {
    const entries = topicChunks(text).slice(0, remaining).map(line => topic(line));
    parent.children.push(...entries);
    remaining -= entries.length;
    return entries[0];
  };
  const addProse = (parent, lines) => {
    for (const paragraph of prose(lines)) add(parent, paragraph);
  };
  const addRegion = (node, lines, index, before, following) => {
    if (!node || !lines.length) return;
    if (!regions.has(index)) regions.set(index, []);
    const rect = formulaBounds(lines);
    rect[0] = Math.min(rect[0], before.x - 4);
    rect[2] = Math.max(rect[2], before.endX + 5);
    rect[3] = Math.max(rect[3], before.y + before.size);
    if (following && !following.image && following.y < rect[1]) {
      rect[1] = Math.min(rect[1] + 4, Math.max(rect[1], following.y + following.size * .77 + 1));
    }
    regions.get(index).push({ rect, node });
  };
  for (const { number, header, index } of days.sort((a, b) => a.number - b.number)) {
    const day = add(root, `Dia ${number} · ${header.title}`);
    if (!day) break;
    const body = header.body;
    const bodySize = body.find(line => /^objetivo\s*:/iu.test(line.text))?.size ?? header.size * .37;
    let pending = [];
    let group = day;
    let indented = false;
    let formulaNumber = 1;
    const flush = () => {
      addProse(group, pending);
      pending = [];
    };
    for (let i = 0; i < body.length; i++) {
      const line = body[i];
      const next = body[i + 1];
      if (line.image) {
        flush();
        const node = add(day, /^Imagem da página \d+$/iu.test(line.text) ? `Fórmula ${formulaNumber++}` : line.text);
        if (node) node.image = line.image;
      } else if (next && line.x > header.x + 5 && line.size <= bodySize * .94 && /\p{L}{2}/u.test(line.text) &&
                 next.size >= bodySize * 1.3 && line.y - next.y > 0 && line.y - next.y < bodySize * 3) {
        flush();
        group = add(day, line.text) ?? day;
        indented = true;
        const formula = [];
        while (body[i + 1] && !body[i + 1].image && body[i + 1].size >= bodySize * 1.3) formula.push(body[++i]);
        addRegion(group === day ? null : group, formula, index, line, body[i + 1]);
      } else if (line.size < bodySize && line.x <= header.x + 4 &&
          /^(?:prática|checagem)\b/iu.test(line.text)) {
        flush();
        group = add(day, line.text) ?? day;
        indented = false;
      } else {
        if (indented && line.x <= header.x + 4) {
          flush();
          group = day;
          indented = false;
        }
        pending.push(line);
      }
    }
    flush();
  }
  let exerciseSection;
  let reviewSection;
  for (const [index, header] of headers.entries()) {
    if (!header) continue;
    if (exercises.test(header.label)) {
      exerciseSection ??= add(root, 'Exercícios resolvidos');
      if (!exerciseSection) break;
      const startsExercise = line => line.size >= header.size * .48 && /^\d{1,2}(?:[.)])?\s+\p{L}/u.test(line.text);
      const indexes = header.body.flatMap((line, position) => startsExercise(line) ? [position] : []);
      for (const [position, start] of indexes.entries()) {
        const block = header.body.slice(start + 1, indexes[position + 1]);
        const exercise = add(exerciseSection, header.body[start].text);
        if (!exercise) break;
        const solution = block.findIndex(line => resolution.test(line.text));
        addProse(exercise, solution < 0 ? block : block.slice(0, solution));
        if (solution < 0) continue;
        const solutionBlock = block.slice(solution + 1);
        const answer = solutionBlock.findIndex(line => /^resposta\b/iu.test(line.text));
        const solutionNode = add(exercise, 'Resolução');
        const equationText = answer < 0 ? solutionBlock : solutionBlock.slice(0, answer);
        const resolutionLabel = block[solution];
        const answerLine = solutionBlock[answer];
        if (equationText.length) addRegion(solutionNode, equationText, index, resolutionLabel, answerLine);
        else if (solutionNode && answerLine && resolutionLabel.y - answerLine.y > answerLine.size * 2) {
          if (!regions.has(index)) regions.set(index, []);
          regions.get(index).push({
            rect: [resolutionLabel.x - 4, answerLine.y + answerLine.size, resolutionLabel.pageWidth - header.x, resolutionLabel.y - 3],
            node: solutionNode
          });
        }
        if (answer >= 0) addProse(exercise, solutionBlock.slice(answer));
      }
    } else if (revision.test(header.label)) {
      reviewSection ??= add(root, 'Revisão final');
      if (reviewSection) addProse(reviewSection, header.body);
    }
  }
  return { root, regions, daysWithoutTextFormulas: days.filter(({ index }) => !regions.has(index)).map(({ index }) => index) };
}

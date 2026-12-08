import { MAX_IMAGE_DATA } from './map.js';

const caption = /^(?:figura|imagem|gráfico|figure|image|chart)\s+\d+\b/i;

function cropPage(canvas, crop, { left, top, right, bottom }, page, budget) {
  const width = right - left;
  const height = bottom - top;
  if (width <= 0 || height <= 0 || budget.count >= (budget.maxCount ?? 32)) return null;
  const scale = Math.min(1, 960 / width, 680 / height);
  crop.width = Math.max(1, Math.round(width * scale));
  crop.height = Math.max(1, Math.round(height * scale));
  crop.getContext('2d').drawImage(canvas, left, top, width, height, 0, 0, crop.width, crop.height);
  const limit = Math.min(budget.maxImageData ?? MAX_IMAGE_DATA, budget.bytes);
  let src = crop.toDataURL('image/png');
  if (src.length > limit) src = crop.toDataURL('image/jpeg', .9);
  if (src.length > limit && budget.maxImageData) src = crop.toDataURL('image/jpeg', .7);
  if (src.length > limit) return null;
  budget.bytes -= src.length;
  budget.count++;
  return { src, width: crop.width, height: crop.height, page };
}

export async function readPdfRegions(page, regions, budget) {
  if (!regions.length || budget.count >= (budget.maxCount ?? 32)) return;
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(2.6, 2200 / Math.max(base.width, base.height)) });
  const canvas = document.createElement('canvas');
  const crop = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  try {
    await page.render({ canvas, viewport }).promise;
    for (const { rect: [left, bottom, right, top], node } of regions) {
      const [x1, y1] = viewport.convertToViewportPoint(left, bottom);
      const [x2, y2] = viewport.convertToViewportPoint(right, top);
      const image = cropPage(canvas, crop, {
        left: Math.max(0, Math.floor(Math.min(x1, x2))),
        top: Math.max(0, Math.floor(Math.min(y1, y2))),
        right: Math.min(canvas.width, Math.ceil(Math.max(x1, x2))),
        bottom: Math.min(canvas.height, Math.ceil(Math.max(y1, y2)))
      }, page.pageNumber, budget);
      if (image) node.image = image;
    }
  } finally {
    canvas.width = canvas.height = 0;
  }
}

export async function readPdfFigures(page, ops, budget) {
  const maxCount = budget.maxCount ?? 32;
  if (budget.bytes < 1000 || budget.count >= maxCount) return [];
  const { fnArray } = await page.getOperatorList();
  const paintOps = new Set([ops.paintImageXObject, ops.paintInlineImageXObject,
    ops.paintInlineImageXObjectGroup, ops.paintImageXObjectRepeat]);
  if (!fnArray.some(op => paintOps.has(op))) return [];

  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(2.6, 2048 / Math.max(base.width, base.height)) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  try {
    const task = page.render({ canvas, viewport, recordImages: true });
    await task.promise;
    const coordinates = page.imageCoordinates ?? [];
    const crop = document.createElement('canvas');
    const figures = [];
    const seenBounds = new Set();
    for (let i = 0; i + 5 < coordinates.length && budget.count < maxCount; i += 6) {
      const [x1, y1, x2, y2, x3, y3] = coordinates.slice(i, i + 6);
      const x4 = x2 + x3 - x1;
      const y4 = y2 + y3 - y1;
      const left = Math.max(0, Math.floor(Math.min(x1, x2, x3, x4) * canvas.width));
      const top = Math.max(0, Math.floor(Math.min(y1, y2, y3, y4) * canvas.height));
      const right = Math.min(canvas.width, Math.ceil(Math.max(x1, x2, x3, x4) * canvas.width));
      const bottom = Math.min(canvas.height, Math.ceil(Math.max(y1, y2, y3, y4) * canvas.height));
      const width = right - left;
      const height = bottom - top;
      if (width < 45 || height < 20 || width * height > canvas.width * canvas.height * .8) continue;
      const bounds = [left, top, right, bottom].join(',');
      if (seenBounds.has(bounds)) continue;
      seenBounds.add(bounds);

      const image = cropPage(canvas, crop, { left, top, right, bottom }, page.pageNumber, budget);
      if (!image) continue;

      const [px1, py1] = viewport.convertToPdfPoint(left, top);
      const [px2, py2] = viewport.convertToPdfPoint(right, bottom);
      figures.push({
        x: Math.min(px1, px2), endX: Math.max(px1, px2),
        y: Math.max(py1, py2), bottom: Math.min(py1, py2),
        image
      });
    }
    return figures.sort((a, b) => b.y - a.y || a.x - b.x);
  } finally {
    canvas.width = canvas.height = 0;
  }
}

export function insertPdfFigures(lines, figures, pageWidth) {
  const afterLine = new Map();
  const usedCaptions = new Set();
  for (const figure of figures) {
    const overlaps = line => line.endX > figure.x && line.x < figure.endX;
    const captionIndex = lines.findIndex((line, index) => !usedCaptions.has(index) && caption.test(line.text) &&
      overlaps(line) && figure.bottom - line.y >= -3 && figure.bottom - line.y < 32);
    let index = captionIndex;
    if (captionIndex >= 0) {
      usedCaptions.add(captionIndex);
    } else {
      let nearest = Infinity;
      for (const [position, line] of lines.entries()) {
        const distance = line.y - figure.y;
        if (!line.edge && overlaps(line) && distance >= -2 && distance < nearest) {
          index = position;
          nearest = distance;
        }
      }
      if (index === -1) index = lines.findLastIndex(line => !line.edge);
    }
    const text = lines[captionIndex]?.text ?? `Imagem da página ${figure.image.page}`;
    const entries = afterLine.get(index) ?? [];
    entries.push({ text, image: figure.image, pageWidth, y: figure.bottom, x: figure.x, endX: figure.endX });
    afterLine.set(index, entries);
  }
  return [
    ...(afterLine.get(-1) ?? []),
    ...lines.flatMap((line, index) => [
      ...(usedCaptions.has(index) ? [] : [line]),
      ...(afterLine.get(index) ?? [])
    ])
  ];
}

import { mathjax } from '@mathjax/src/js/mathjax.js';
import { TeX } from '@mathjax/src/js/input/tex.js';
import { SVG } from '@mathjax/src/js/output/svg.js';
import { liteAdaptor } from '@mathjax/src/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from '@mathjax/src/js/handlers/html.js';
import '@mathjax/src/js/input/tex/base/BaseConfiguration.js';
import '@mathjax/src/js/input/tex/ams/AmsConfiguration.js';
import { MathJaxTexFont } from '@mathjax/mathjax-tex-font/js/svg.js';

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const mathDocument = mathjax.document('', {
  InputJax: new TeX({ packages: ['base', 'ams'] }),
  OutputJax: new SVG({ fontData: MathJaxTexFont, fontCache: 'none', linebreaks: { inline: false }, displayOverflow: 'overflow' })
});
const cache = new Map();

export function convert(expression, display) {
  const key = (display ? 'display:' : 'inline:') + expression;
  if (cache.has(key)) return cache.get(key);
  let result;
  try {
    const element = adaptor.firstChild(mathDocument.convert(expression, { display }));
    const markup = adaptor.serializeXML(element);
    const box = adaptor.getAttribute(element, 'viewBox')?.split(/\s+/).map(Number);
    if (box?.[2] > 0 && box[3] > 0 && !markup.includes('data-mml-node="merror"')) {
      result = { markup, width: box[2] / 1000, height: box[3] / 1000 };
    }
  } catch {
    // Keep the source text visible when a formula cannot be parsed.
  }
  if (cache.size >= 256) cache.delete(cache.keys().next().value);
  cache.set(key, result);
  return result;
}

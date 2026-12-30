import { copyFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { extname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFont, woff2 } from 'fonteditor-core';
import { viewLabels, viewLabelLocales } from '../src/views/labels.js';

const theme = fileURLToPath(new URL('../', import.meta.url));
const sourceDir = resolve(theme, 'src');
const fontDir = resolve(sourceDir, 'fonts');
const sourcePackage = resolve(theme, 'node_modules/@fontsource/noto-serif-sc');
const uiFont = resolve(fontDir, 'tealcloud-monitor-ui.woff2');
const detailFont = resolve(fontDir, 'tealcloud-monitor-detail.woff2');
const glyphModule = resolve(fontDir, 'ui-font-glyphs.js');
const detailFiles = new Set(['views/ServerDetail.vue', 'components/MetricChart.vue', 'components/SegmentedControl.vue']);

export function requiredUiCodePoints(view = 'all') {
  const inputs = readdirSync(sourceDir, { recursive: true })
    .map(name => resolve(sourceDir, name))
    .filter(path => path !== glyphModule && ['.vue', '.js', '.css'].includes(extname(path)))
    .filter(path => view !== 'overview' || !detailFiles.has(relative(sourceDir, path).replaceAll('\\', '/')))
    .filter(path => view !== 'overview' || path !== resolve(sourceDir, 'views/labels.js'));
  inputs.push(resolve(theme, '../../src/frontend/utils/server.js'));
  // The startup notice uses a system font, including when the UI font fails.
  const entry = readFileSync(resolve(theme, 'index.html'), 'utf8')
    .replace(/<section id="font-loading"[^>]*>[\s\S]*?<\/section>/, '');

  const localizedUnits = ['zh', 'zh-TW', 'ja'].flatMap(locale =>
    ['second', 'minute', 'hour', 'day'].map(unit =>
      new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'short' }).format(1)));

  let source = inputs.map(path => readFileSync(path, 'utf8')).join('\n') + entry +
    '年月日时時分秒天周週星期上午下午点點' + localizedUnits.join('');
  if (view === 'overview') {
    // View labels are shared by the two routes. Include the keys read by the
    // overview, including the network labels looked up through metrics.js.
    const keys = new Set([...source.matchAll(/\b(?:labels|names)\.(\w+)/g)].map(([, key]) => key));
    source += viewLabelLocales.flatMap(locale =>
      Object.entries(viewLabels(locale)).filter(([key]) => keys.has(key)).map(([, value]) => value)).join('');
  }
  const characters = source.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff01-\uffee]/gu) ?? [];
  const required = new Set(characters.map(character => character.codePointAt(0)));
  for (let code = 0x20; code <= 0x7e; code++) required.add(code);
  return required;
}

export async function readUiFontCodePoints(view = 'all') {
  await woff2.init();
  const paths = view === 'all' ? [uiFont, detailFont] : [view === 'detail' ? detailFont : uiFont];
  return new Set(paths.flatMap(path => Object.keys(createFont(readFileSync(path), { type: 'woff2' }).get().cmap).map(Number)));
}

async function generateUiFont() {
  const required = requiredUiCodePoints();
  const overview = requiredUiCodePoints('overview');
  // Include common diacritics, punctuation, and network labels used by node names.
  for (let code = 0xa0; code <= 0xff; code++) overview.add(code);
  for (const character of '–—‘’“”•…‧双栈雙棧') overview.add(character.codePointAt(0));
  const codePoints = new Set([...required, ...overview]);

  await woff2.init();
  const css = readFileSync(resolve(sourcePackage, '400.css'), 'utf8');
  const glyphs = new Map();
  let template;
  for (const [, filename, codes] of css.matchAll(/url\(\.\/files\/([^)].+?\.woff2)\)[^}]*?unicode-range:\s*([^;]+);/g)) {
    const ranges = [...codes.matchAll(/U\+([a-f\d]+)(?:-([a-f\d]+))?/gi)]
      .map(([, start, end]) => [parseInt(start, 16), parseInt(end ?? start, 16)]);
    const subset = [...codePoints].filter(code => ranges.some(([first, last]) => code >= first && code <= last));
    if (!subset.length) continue;

    const source = createFont(readFileSync(resolve(sourcePackage, 'files', filename)),
      { type: 'woff2', subset, compound2simple: true }).get();
    // Fontsource's fragments share the same metrics. Keep glyph zero for .notdef.
    template ??= { ...source, glyf: [source.glyf[0]], cmap: {} };
    if (source.head.unitsPerEm !== template.head.unitsPerEm) throw new Error('Unexpected font units in ' + filename);
    for (const glyph of source.glyf) {
      for (const code of glyph.unicode ?? []) {
        if (codePoints.has(code)) glyphs.set(code, glyph);
      }
    }
  }

  if (!template) throw new Error('No usable UI glyphs were found.');
  Object.assign(template.name, {
    fontFamily: 'TealCloud Monitor UI',
    fontSubFamily: 'Regular',
    uniqueSubFamily: 'TealCloud Monitor UI Regular',
    fullName: 'TealCloud Monitor UI Regular',
    postScriptName: 'TealCloudMonitorUI-Regular',
    preferredFamily: 'TealCloud Monitor UI',
    preferredSubFamily: 'Regular',
    licence: 'SIL Open Font License, Version 1.1',
    urlOfLicence: 'https://openfontlicense.org/',
  });


  function encodeSubset(codes) {
    const font = structuredClone(template);
    const points = new Set(codes);
    for (const glyph of new Set(codes.map(code => glyphs.get(code)))) {
      const selected = structuredClone(glyph);
      // Overlapping source shards may carry aliases for the same code point.
      selected.unicode = [...new Set(glyph.unicode)].filter(code => points.has(code) && glyphs.get(code) === glyph);
      font.glyf.push(selected);
    }
    const bytes = woff2.encode(createFont().set(font).write({ type: 'ttf' }));
    const encoded = createFont(bytes, { type: 'woff2' }).get();
    const missing = codes.filter(code => !encoded.cmap[code]);
    if (missing.length) throw new Error('Missing encoded interface glyphs: ' + String.fromCodePoint(...missing));
    return bytes;
  }

  const missing = [...required].filter(code => !glyphs.has(code));
  if (missing.length) throw new Error('Missing interface glyphs: ' + String.fromCodePoint(...missing));
  const covered = [...codePoints].filter(code => glyphs.has(code)).sort((a, b) => a - b);
  const overviewCodes = covered.filter(code => overview.has(code));
  const detailCodes = covered.filter(code => !overview.has(code));
  const overviewBytes = encodeSubset(overviewCodes);
  const detailBytes = encodeSubset(detailCodes);
  writeFileSync(uiFont, overviewBytes);
  writeFileSync(detailFont, detailBytes);
  writeFileSync(glyphModule, '// Generated with npm run build:ui-font.\nexport const uiFontGlyphs = ' +
    JSON.stringify(String.fromCodePoint(...covered)) + '\nexport const detailUiGlyphs = ' +
    JSON.stringify(String.fromCodePoint(...detailCodes)) + '\n');
  copyFileSync(resolve(sourcePackage, 'LICENSE'), resolve(fontDir, 'OFL.txt'));
  console.log('Overview UI: ' + overviewCodes.length + ' characters (' + overviewBytes.length + ' bytes).');
  console.log('Detail additions: ' + detailCodes.length + ' characters (' + detailBytes.length + ' bytes).');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await generateUiFont();
}

import { copyFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFont, woff2 } from 'fonteditor-core';

const theme = fileURLToPath(new URL('../', import.meta.url));
const sourceDir = resolve(theme, 'src');
const fontDir = resolve(sourceDir, 'fonts');
const sourcePackage = resolve(theme, 'node_modules/@fontsource/noto-serif-sc');
const uiFont = resolve(fontDir, 'tealcloud-monitor-ui.woff2');
const glyphModule = resolve(fontDir, 'ui-font-glyphs.js');

export function requiredUiCodePoints() {
  const inputs = readdirSync(sourceDir, { recursive: true })
    .map(name => resolve(sourceDir, name))
    .filter(path => path !== glyphModule && ['.vue', '.js', '.css'].includes(extname(path)));
  inputs.push(resolve(theme, 'index.html'), resolve(theme, '../../src/frontend/utils/server.js'));

  const localizedUnits = ['zh', 'zh-TW', 'ja'].flatMap(locale =>
    ['second', 'minute', 'hour', 'day'].map(unit =>
      new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'short' }).format(1)));

  const source = inputs.map(path => readFileSync(path, 'utf8')).join('\n') +
    '年月日时時分秒天周週星期上午下午点點' + localizedUnits.join('');
  const characters = source.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff01-\uffee]/gu) ?? [];
  const required = new Set(characters.map(character => character.codePointAt(0)));
  for (let code = 0x20; code <= 0x7e; code++) required.add(code);
  return required;
}

export async function readUiFontCodePoints() {
  await woff2.init();
  const font = createFont(readFileSync(uiFont), { type: 'woff2' }).get();
  return new Set(Object.keys(font.cmap).map(Number));
}

async function generateUiFont() {
  const required = requiredUiCodePoints();
  const codePoints = new Set(required);
  // Include common diacritics, punctuation, and network labels used by node names.
  for (let code = 0xa0; code <= 0xff; code++) codePoints.add(code);
  for (const character of '–—‘’“”…‧双栈雙棧') codePoints.add(character.codePointAt(0));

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
  template.glyf.push(...new Set(glyphs.values()));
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

  const bytes = woff2.encode(createFont().set(template).write({ type: 'ttf' }));
  const encoded = createFont(bytes, { type: 'woff2' }).get();
  const missing = [...required].filter(code => !encoded.cmap[code]);
  if (missing.length) throw new Error('Missing interface glyphs: ' + String.fromCodePoint(...missing));

  const covered = [...codePoints].filter(code => encoded.cmap[code]).sort((a, b) => a - b);
  writeFileSync(uiFont, bytes);
  writeFileSync(glyphModule, '// Generated with npm run build:ui-font.\nexport const uiFontGlyphs = ' +
    JSON.stringify(String.fromCodePoint(...covered)) + '\n');
  copyFileSync(resolve(sourcePackage, 'LICENSE'), resolve(fontDir, 'OFL.txt'));
  console.log('Generated interface font for ' + covered.length + ' characters (' + bytes.byteLength + ' bytes).');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await generateUiFont();
}

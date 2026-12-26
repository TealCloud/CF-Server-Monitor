import { uiFontGlyphs } from './ui-font-glyphs.js'

const covered = new Set(uiFontGlyphs)

export function nodeNameFont(name) {
  const text = String(name ?? '').trim()
  if (/^[\x20-\x7e\s]*$/.test(text)) return ''
  const useInterfaceFont = [...text].every(character => /\s/.test(character) || covered.has(character))
  return useInterfaceFont ? 'node-name--ui' : 'node-name--system'
}

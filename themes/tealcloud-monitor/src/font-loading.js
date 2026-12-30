import { ref, watch } from 'vue'
import detailFontUrl from './fonts/tealcloud-monitor-detail.woff2?url'
import { detailUiGlyphs } from './fonts/ui-font-glyphs.js'

const detailCharacters = new Set(detailUiGlyphs)
const detailRange = [...detailCharacters].map(character => 'U+' + character.codePointAt(0).toString(16)).join(',')
export const pageFontsReady = ref(false)
export const detailFontState = ref('idle')
let detailFontRequest

export function usesDetailGlyphs(text) {
  return [...String(text ?? '')].some(character => detailCharacters.has(character))
}

export function requestDetailFont() {
  if (detailFontRequest) return
  detailFontState.value = 'pending'
  const face = new FontFace('TealCloud Monitor UI', `url("${detailFontUrl}") format("woff2")`, {
    unicodeRange: detailRange,
  })
  // Add the supplemental face only once it is usable to avoid a fallback paint.
  detailFontRequest = face.load().then(loaded => {
    document.fonts.add(loaded)
    detailFontState.value = 'ready'
  }).catch(() => {
    detailFontRequest = undefined
    detailFontState.value = 'failed'
  })
}

export function useDetailFont(required) {
  watch(required, needed => {
    if (needed) requestDetailFont()
  }, { immediate: true })
}

export function loadPageStyles() {
  return Promise.all([...document.querySelectorAll('link[data-font-stylesheet]')].map(preload =>
    new Promise((resolve, reject) => {
      const stylesheet = preload.cloneNode()
      stylesheet.rel = 'stylesheet'
      stylesheet.removeAttribute('as')
      stylesheet.removeAttribute('data-font-stylesheet')
      stylesheet.addEventListener('load', resolve, { once: true })
      stylesheet.addEventListener('error', reject, { once: true })
      preload.replaceWith(stylesheet)
    }),
  ))
}

async function requireFont(font, text) {
  const faces = await document.fonts.load(font, text)
  if (!faces.length) throw new Error(`Missing dashboard font: ${font}`)
}

export async function showWhenFontsReady(mounted) {
  const root = document.documentElement
  const slowTimer = setTimeout(() => { root.dataset.pageFonts = 'slow' }, 15000)
  document.querySelector('#font-loading [data-font-retry]').addEventListener('click', () => location.reload())

  try {
    // The mounted app can fetch metrics while the shell is still hidden.
    await mounted
    await Promise.all([
      requireFont('1em "Fugaz One"', 'Server Monitor'),
      requireFont('1em "Noto Serif Variable"', 'A'),
      requireFont('1em "TealCloud Monitor UI"', '探针'),
    ])
    document.getElementById('app').getBoundingClientRect()
    await document.fonts.ready
    if ([...document.fonts].some(face => face.status === 'error')) throw new Error('A dashboard font failed to load.')
    root.dataset.pageFonts = 'ready'
    pageFontsReady.value = true
  } catch {
    root.dataset.pageFonts = 'failed'
  } finally {
    clearTimeout(slowTimer)
  }
}

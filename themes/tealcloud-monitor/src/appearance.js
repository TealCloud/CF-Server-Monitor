import { onBeforeUnmount, ref } from 'vue'

export function readMeta(name) {
  return document.querySelector(`meta[name="${name}"]`)?.content?.trim() || ''
}

export function localeFor(preferred) {
  const value = String(preferred || 'auto').toLowerCase()
  if (['zh-tw', 'zh-hk', 'zh-hant'].includes(value)) return 'zh-TW'
  if (value.startsWith('zh')) return 'zh'
  if (['en', 'ja', 'fr', 'es', 'id'].includes(value)) return value
  if (/^zh-(tw|hk|hant)(-|$)/i.test(navigator.language)) return 'zh-TW'
  return /^zh(?:-|$)/i.test(navigator.language) ? 'zh' : 'en'
}

export function imageFor(config) {
  const value = config?.custom_bg || config?.background_image || readMeta('theme-background-image')
  if (!value || typeof value !== 'string') return ''
  try {
    const url = new URL(value, window.location.href)
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : ''
  } catch {
    return ''
  }
}

export function useAppearance() {
  const root = document.documentElement
  const readTheme = () => root.dataset.theme === 'dark' ? 'dark' : 'light'
  const theme = ref(readTheme())
  const syncTheme = () => { theme.value = readTheme() }
  document.addEventListener('site-theme-change', syncTheme)
  onBeforeUnmount(() => document.removeEventListener('site-theme-change', syncTheme))

  function toggleTheme() {
    const mode = theme.value === 'dark' ? 'light' : 'dark'
    document.dispatchEvent(new CustomEvent('site-theme-select', { detail: mode }))
  }

  return { theme, toggleTheme }
}

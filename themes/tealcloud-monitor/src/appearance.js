import { computed, onBeforeUnmount, onMounted, ref, watchEffect } from 'vue'

const preferenceKey = 'cfsm-display-mode'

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

function sessionMode() {
  try {
    const saved = sessionStorage.getItem(preferenceKey)
    return saved === 'light' || saved === 'dark' ? saved : null
  } catch {
    return null
  }
}

function themeAt(date) {
  const hour = date.getHours()
  return hour >= 20 || hour < 8 ? 'dark' : 'light'
}

export function useAppearance(config) {
  const clockTheme = ref(themeAt(new Date()))
  const manual = ref(sessionMode())
  const theme = computed(() => {
    const preferred = config.value?.preferred_theme
    return manual.value ?? (preferred === 'dark' || preferred === 'light' ? preferred : clockTheme.value)
  })
  let timer

  function syncClock() {
    clearTimeout(timer)
    if (manual.value) return
    const now = new Date()
    clockTheme.value = themeAt(now)
    const next = new Date(now)
    next.setHours(clockTheme.value === 'dark' ? 8 : 20, 0, 0, 0)
    if (now.getHours() >= 20) next.setDate(next.getDate() + 1)
    timer = setTimeout(syncClock, Math.max(50, next.getTime() - now.getTime()))
  }

  function toggleTheme() {
    manual.value = theme.value === 'dark' ? 'light' : 'dark'
    clearTimeout(timer)
    try {
      sessionStorage.setItem(preferenceKey, manual.value)
    } catch {
      // A tab can still switch its palette when storage is unavailable.
    }
  }

  onMounted(() => {
    syncClock()
    window.addEventListener('focus', syncClock)
  })
  onBeforeUnmount(() => {
    clearTimeout(timer)
    window.removeEventListener('focus', syncClock)
  })
  watchEffect(() => { document.documentElement.dataset.theme = theme.value })

  return { theme, toggleTheme }
}

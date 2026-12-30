import { createApp } from 'vue'
import '@fontsource/fugaz-one/latin-400.css'
import '@fontsource-variable/noto-serif'
import './theme.css'
import App from './App.vue'
import { readMeta } from './appearance.js'
import faviconUrl from './favicon.ico'
import { router } from './router.js'
import { loadPageStyles, showWhenFontsReady } from './font-loading.js'

document.title = readMeta('theme-title') || 'TealCloud | 探针'
const favicon = document.head.querySelector('link[rel~="icon"]') ?? document.createElement('link')
favicon.rel = 'icon'
favicon.type = 'image/x-icon'
favicon.href = faviconUrl
if (!favicon.isConnected) document.head.append(favicon)

const app = createApp(App).use(router)
const mounted = Promise.all([router.isReady(), loadPageStyles()]).then(() => app.mount('#app'))
showWhenFontsReady(mounted)

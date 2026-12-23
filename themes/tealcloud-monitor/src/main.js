import { createApp } from 'vue'
import '@fontsource/fugaz-one/latin-400.css'
import '@fontsource-variable/noto-serif'
import '@fontsource/noto-serif-sc/400.css'
import './theme.css'
import App from './App.vue'
import { router } from './router.js'

const app = createApp(App).use(router)
router.isReady().then(() => app.mount('#app'))

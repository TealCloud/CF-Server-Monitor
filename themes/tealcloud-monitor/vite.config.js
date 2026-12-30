import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import vue from '@vitejs/plugin-vue'
import { defineConfig, loadEnv } from 'vite'

const turnstileOrigin = 'https://challenges.cloudflare.com'
const fonts = {
  'fugaz-one': '@fontsource/fugaz-one',
  'noto-serif': '@fontsource-variable/noto-serif',
  'noto-serif-sc': '@fontsource/noto-serif-sc',
}

function themeFonts(assetsDir) {
  return {
    name: 'tealcloud-theme-fonts',
    enforce: 'pre',
    transform(source, id) {
      if (!/\/@fontsource(?:-variable)?\//.test(id) || !id.endsWith('.css')) return
      return source
        .replace(/,\s*url\([^)]*\.woff\)\s+format\(['"]woff['"]\)/g, '')
    },
    transformIndexHtml: {
      order: 'post',
      // Download the application CSS without delaying the inline loading screen.
      handler: html => html.replace(/<link\b[^>]*>/g, tag =>
        tag.replace(/\brel="stylesheet"/, 'rel="preload" as="style" data-font-stylesheet')),
    },
    generateBundle() {
      for (const [name, packageName] of Object.entries(fonts)) {
        this.emitFile({
          type: 'asset',
          fileName: `${assetsDir}/licenses/${name}.txt`,
          source: readFileSync(new URL(`./node_modules/${packageName}/LICENSE`, import.meta.url), 'utf8'),
        })
      }
    },
  }
}

function themePreference(assetsDir, base) {
  const source = readFileSync(new URL('./src/theme-preference.js', import.meta.url), 'utf8')
  const version = createHash('sha256').update(source).digest('hex').slice(0, 12)
  const fileName = assetsDir + '/theme-preference-' + version + '.js'
  return {
    name: 'tealcloud-theme-preference',
    transformIndexHtml(_html, { server }) {
      return [{
        tag: 'script',
        attrs: { src: server ? '/src/theme-preference.js' : base + fileName },
        injectTo: 'head-prepend',
      }]
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName, source })
    },
  }
}

function origins(name, value, protocols = ['https:', 'http:']) {
  return [...new Set(String(value ?? '').split(',').map((item) => item.trim()).filter(Boolean).map((item) => {
    const url = new URL(item)
    if (!protocols.includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      throw new Error(`${name} requires comma-separated origins without paths or credentials`)
    }
    return url.origin
  }))]
}

function publicBackground(value) {
  if (!value) return ''
  const url = new URL(value)
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('BACKGROUND_IMAGE requires an HTTP(S) URL without credentials')
  }
  return url.href
}

function htmlConfig(env) {
  const api = origins('API_BASE', env.API_BASE)
  const staticOrigins = origins('CSP_STATIC', env.CSP_STATIC)
  const connections = origins('CSP_API', env.CSP_API, ['https:', 'http:', 'wss:', 'ws:'])
  const background = publicBackground(env.BACKGROUND_IMAGE?.trim())
  const metadata = {
    apiBase: api.join(','),
    'theme-title': env.TITLE?.trim(),
    'theme-background-image': background,
  }
  const tags = Object.entries(metadata).filter(([, value]) => value).map(([name, content]) => ({
    tag: 'meta', attrs: { name, content }, injectTo: 'head',
  }))

  if (staticOrigins.length || connections.length) {
    const sockets = api.map((origin) => origin.replace(/^http/, 'ws'))
    const imageOrigins = [...staticOrigins, ...api, ...(background ? [new URL(background).origin] : [])]
    const directives = [
      "default-src 'self'",
      `script-src 'self' ${turnstileOrigin} ${staticOrigins.join(' ')}`,
      `style-src 'self' 'unsafe-inline' ${staticOrigins.join(' ')}`,
      `img-src 'self' data: ${imageOrigins.join(' ')}`,
      `font-src 'self' ${staticOrigins.join(' ')}`,
      `connect-src 'self' ${[...new Set([turnstileOrigin, ...api, ...sockets, ...connections])].join(' ')}`,
      `frame-src ${turnstileOrigin}`,
      "object-src 'none'",
      "base-uri 'self'",
    ]
    tags.unshift({ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: directives.join('; ') }, injectTo: 'head-prepend' })
  }

  return { name: 'cfsm-theme-config', transformIndexHtml: () => tags }
}

export default defineConfig(({ mode }) => {
  const embedded = mode === 'worker'
  const assetsDir = embedded ? 'tealcloud-monitor-assets' : 'assets'
  const base = embedded ? '/' : './'
  const plugins = [vue(), themeFonts(assetsDir)]
  if (!embedded) plugins.push(htmlConfig({ ...loadEnv(mode, process.cwd(), ''), ...process.env }))

  plugins.push(themePreference(assetsDir, base))

  return {
    base,
    publicDir: false,
    plugins,
    build: { assetsDir, assetsInlineLimit: 0 },
  }
})

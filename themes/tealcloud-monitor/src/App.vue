<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch, watchEffect } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import { LogOut, Moon, Settings, Sun, TriangleAlert } from 'lucide-vue-next'
import { createMonitor } from './monitor.js'
import { imageFor, localeFor, useAppearance } from './appearance.js'
import { shellLabels } from './labels.js'
import TurnstileGate from './components/TurnstileGate.vue'

const route = useRoute()
const monitor = createMonitor()
const state = monitor.state
const config = computed(() => state.config)
const locale = computed(() => localeFor(config.value?.default_language))
const labels = computed(() => shellLabels(locale.value))
const { theme, toggleTheme } = useAppearance(config)
const themeHasChanged = ref(false)
const headerHidden = ref(false)
const scrollThreshold = 20
let lastScrollY = 0
let scrollFrame = 0
const background = computed(() => imageFor(config.value))
const routeKey = computed(() => `${route.name ?? ''}:${route.params.id ?? ''}:${route.query.source ?? 0}`)
const gateKey = computed(() => state.challenge ? `${state.challenge.id}:${state.challenge.siteKey}` : '')

const connectionMessage = computed(() => {
  if (state.status === 'timeout') return labels.value.timeout
  if (state.status === 'reconnecting') return labels.value.reconnecting
  if (state.status === 'offline') return labels.value.offline
  return ''
})

const serverData = computed(() => ({
  server: state.server,
  history: state.history,
  historyHours: state.historyHours,
  hours: state.hours,
  config: state.config,
  locale: locale.value,
}))
const displayedDetail = shallowRef(null)

function sameServer(left, right) {
  return left?.id === right?.id && left?.apiIndex === right?.apiIndex
}

watch([() => route.name, serverData, () => state.historyError], ([name, detail, historyError]) => {
  if (name !== 'server') {
    displayedDetail.value = null
  } else if (detail.server && (
    !displayedDetail.value || sameServer(displayedDetail.value.server, detail.server) ||
    detail.historyHours != null || historyError
  )) {
    displayedDetail.value = detail
  }
})

const viewProps = computed(() => {
  if (route.name === 'server') {
    const previous = displayedDetail.value
    const switchingServer = Boolean(previous && !sameServer(previous.server, state.server) &&
      !state.error && !state.challenge && !state.authRequired)
    return {
      ...(switchingServer ? previous : serverData.value),
      servers: state.servers,
      loading: state.loading,
      historyLoading: !switchingServer && state.historyLoading,
      error: state.error,
      historyError: switchingServer ? '' : state.historyError,
      switchingServer,
    }
  }
  return {
    servers: state.servers,
    configs: state.dashboardConfigs,
    config: state.config,
    loading: state.loading,
    error: state.error,
    locale: locale.value,
  }
})

function applyRoute() {
  if (route.name === 'server') {
    const source = Number(route.query.source ?? 0)
    monitor.enterServer(String(route.params.id), Number.isSafeInteger(source) && source >= 0 ? source : 0)
  } else if (route.name === 'dashboard') {
    monitor.enterDashboard()
  } else {
    monitor.leavePage?.()
  }
}

function switchTheme() {
  themeHasChanged.value = true
  toggleTheme()
}

function focusMain() {
  document.getElementById('main-content')?.focus()
}

function updateHeader() {
  scrollFrame = 0
  const currentY = Math.max(0, window.scrollY)
  const delta = currentY - lastScrollY
  if (currentY > 0 && Math.abs(delta) < scrollThreshold) return

  headerHidden.value = delta > 0 && currentY > scrollThreshold
  lastScrollY = currentY
}

function onScroll() {
  if (!scrollFrame) scrollFrame = window.requestAnimationFrame(updateHeader)
}

watchEffect(() => {
  document.documentElement.lang = locale.value === 'zh' ? 'zh-CN' : locale.value
})

watch(routeKey, applyRoute, { immediate: true })
onMounted(() => {
  lastScrollY = Math.max(0, window.scrollY)
  window.addEventListener('scroll', onScroll, { passive: true })
  return monitor.start()
})
onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll)
  window.cancelAnimationFrame(scrollFrame)
  monitor.dispose()
})
</script>

<template>
  <a class="skip-link" href="#main-content" @click.prevent="focusMain">{{ labels.skip }}</a>
  <div class="site-shell" :class="{ 'site-shell--monitor': route.name === 'dashboard' || route.name === 'server' }">
    <div v-if="background" class="site-background" :style="{ backgroundImage: `url(${JSON.stringify(background)})` }" aria-hidden="true"></div>
    <header class="site-header" :class="{ 'site-header--hidden': headerHidden }">
      <nav class="site-nav" :aria-label="labels.menu">
        <RouterLink class="overview-link" :to="{ name: 'dashboard' }">
          <span>{{ labels.overview }}</span>
        </RouterLink>
        <RouterLink class="wordmark" :to="{ name: 'dashboard' }">Server Monitor</RouterLink>
        <div class="nav-actions">
          <a class="icon-button" :href="state.adminUrl || '/admin#/admin'" :aria-label="labels.admin" :title="labels.admin">
            <Settings :size="20" aria-hidden="true" />
          </a>
          <button
            type="button"
            class="icon-button theme-toggle"
            data-testid="theme-toggle"
            :title="labels.switchTheme"
            :aria-label="theme === 'dark' ? labels.light : labels.dark"
            :aria-pressed="theme === 'dark'"
            @click="switchTheme"
          >
            <component :is="theme === 'dark' ? Sun : Moon" :key="theme" :class="{ 'theme-spin': themeHasChanged }" :size="20" aria-hidden="true" />
          </button>
          <a class="icon-button" href="https://tealcloud.cc/" :aria-label="labels.blogHome" :title="labels.blogHome">
            <LogOut :size="20" aria-hidden="true" />
          </a>
        </div>
      </nav>
    </header>

    <main id="main-content" class="site-main" tabindex="-1">
      <section v-if="route.name === 'not-found'" class="shell-notice">
        <h1>{{ labels.missing }}</h1>
        <RouterLink :to="{ name: 'dashboard' }">{{ labels.overview }}</RouterLink>
      </section>
      <section v-else-if="state.authRequired" class="shell-notice" role="status">
        <h1>{{ labels.auth }}</h1>
        <a :href="state.adminUrl || '/admin#/admin'">{{ labels.admin }}</a>
      </section>
      <section v-else-if="!state.config && state.error && !state.challenge" class="shell-notice" role="alert">
        <h1>{{ labels.unavailable }}</h1>
        <p>{{ state.error }}</p>
        <button type="button" class="action-button" @click="monitor.retry()">{{ labels.retry }}</button>
      </section>
      <template v-else>
        <TurnstileGate
          v-if="state.challenge"
          :key="gateKey"
          :challenge="state.challenge"
          :labels="labels"
          :language="locale === 'zh' ? 'zh-CN' : locale"
          :theme="theme"
          @token="monitor.verifyTurnstile($event)"
          @retry="monitor.retry()"
        />
        <template v-if="!state.challenge?.blocking">
          <aside v-if="connectionMessage && state.config" class="connection-notice" role="status">
            <TriangleAlert :size="16" aria-hidden="true" />
            <span>{{ connectionMessage }}</span>
            <button v-if="state.status !== 'reconnecting'" type="button" class="text-button" @click="monitor.resume()">
              {{ state.status === 'timeout' ? labels.continue : labels.retry }}
            </button>
          </aside>
          <RouterView v-slot="{ Component }">
            <component
              :is="Component"
              :key="route.name"
              v-bind="viewProps"
              @retry="monitor.retry()"
              @update:hours="monitor.setHours($event)"
              @refresh-history="monitor.refreshHistory()"
            />
          </RouterView>
        </template>
      </template>
    </main>
  </div>
</template>

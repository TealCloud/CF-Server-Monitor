<script setup>
import { computed, ref, watch } from 'vue'
import { isEnabledFlag } from '../../../../src/frontend/utils/server.js'
import { detailFontState, pageFontsReady, requestDetailFont, useDetailFont, usesDetailGlyphs } from '../font-loading.js'
import { nodeNameFont } from '../fonts/node-name-font.js'
import { flagUrl, networkKeys, networkName, useStatusClock } from '../metrics.js'
import { useSelectionHighlight } from '../useSelectionHighlight.js'
import DetailFontStatus from '../components/DetailFontStatus.vue'
import { viewLabels } from './labels.js'
import DashboardSummary from './DashboardSummary.vue'
import ServerCard from './ServerCard.vue'

const props = defineProps({
  servers: { type: Array, default: () => [] },
  configs: { type: Object, default: () => ({}) },
  config: { type: Object, default: null },
  loading: Boolean,
  error: { type: String, default: '' },
  locale: { type: String, default: 'en' },
})

defineEmits(['retry'])

const labels = computed(() => viewLabels(props.locale))
const now = useStatusClock(() => props.servers)
const regionFilter = ref(null)
const regionFilterBar = ref(null)
const serverGrid = ref(null)
const overviewIconsReady = ref(false)
const regionNames = computed(() => new Intl.DisplayNames(props.locale, { type: 'region', fallback: 'none' }))
const regions = computed(() => {
  const byRegion = new Map()
  for (const server of props.servers) {
    const code = String(server.region || '').trim().toUpperCase()
    if (!/^[A-Z]{2}$/.test(code) || code === 'XX' || code === 'ZZ') continue
    const name = regionNames.value.of(code)
    if (!name) continue

    if (!byRegion.has(code)) byRegion.set(code, { code, name, flag: flagUrl(server), servers: [] })
    byRegion.get(code).servers.push(server)
  }
  return [...byRegion.values()]
})

const activeRegion = computed(() => regions.value.find(region => region.code === regionFilter.value))
const visibleServers = computed(() => activeRegion.value?.servers ?? props.servers)
const regionLayout = computed(() => regions.value.map(region => region.code).join(','))
const initialIconSources = computed(() => overviewIconsReady.value ? '' : JSON.stringify(
  visibleServers.value.map(server => [server.id, server.apiIndex, server.region, server.os || server.system]),
))

const regionHighlight = useSelectionHighlight(regionFilterBar, () => activeRegion.value?.code, regionLayout)

function serverConfig(server) {
  return props.configs[server.apiIndex ?? 0] ?? props.config
}

const cardFontsNeedDetail = computed(() => props.servers.some(server => {
  if (nodeNameFont(server.name) === 'node-name--ui' && usesDetailGlyphs(server.name)) return true
  if ([server.tags, server.os, server.system].some(usesDetailGlyphs)) return true
  const config = serverConfig(server)
  return isEnabledFlag(config?.show_three_net_details) &&
    networkKeys.some(key => usesDetailGlyphs(networkName(config, key, labels.value)))
}))
useDetailFont(cardFontsNeedDetail)
const cardFontsReady = computed(() => !cardFontsNeedDetail.value || detailFontState.value === 'ready')

watch([regionFilterBar, serverGrid, initialIconSources], async ([filter, grid], _, onCleanup) => {
  if (!filter || !grid || overviewIconsReady.value) return
  const pending = new Set([
    ...filter.querySelectorAll('.region-flag'),
    ...grid.querySelectorAll('.card-header img'),
  ])
  let cancelled = false
  let finishWaiting
  let timer
  const deadline = new Promise(resolve => {
    finishWaiting = resolve
    timer = setTimeout(resolve, 3000)
  })
  onCleanup(() => {
    cancelled = true
    finishWaiting()
  })
  const decoded = Promise.all([...pending].map(async image => {
    try {
      await image.decode()
    } catch {
      if (!cancelled) image.hidden = true
    }
    pending.delete(image)
  }))
  await Promise.race([decoded, deadline])
  clearTimeout(timer)
  if (cancelled) return
  for (const image of pending) image.hidden = true
  overviewIconsReady.value = true
}, { flush: 'post' })

watch(() => pageFontsReady.value && overviewIconsReady.value && props.servers.length > 0 && detailFontState.value === 'idle', (ready, _, onCleanup) => {
  if (!ready) return
  // Give the overview cards a paint before starting the background request.
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => {
      if (detailFontState.value === 'idle') requestDetailFont()
    })
  })
  onCleanup(() => cancelAnimationFrame(frame))
}, { immediate: true, flush: 'post' })
</script>

<template>
  <section class="dashboard" aria-labelledby="server-overview-heading">
    <h1 id="server-overview-heading" class="sr-only">{{ labels.overview }}</h1>
    <DashboardSummary
      class="dashboard-grid"
      :servers="servers"
      :server-config="serverConfig"
      :labels="labels"
      :locale="locale"
      :now="now"
      :ready="servers.length > 0 || (!loading && !error)"
    />

    <div v-if="error" class="notice" role="alert">
      <p>{{ error }}</p>
      <button type="button" class="action-button" @click="$emit('retry')">{{ labels.retry }}</button>
    </div>
    <div v-if="loading && !servers.length" class="loading-state" role="status" :aria-label="labels.loading">
      <span class="loading-spinner" aria-hidden="true"></span>
    </div>
    <p v-else-if="!servers.length && !error" class="notice">{{ labels.noServers }}</p>

    <div v-if="servers.length" ref="regionFilterBar" class="region-filter" :class="{ 'overview-icons-pending': !overviewIconsReady }" :aria-label="labels.regions" role="group">
      <span v-if="regionHighlight" class="region-filter-highlight" :style="regionHighlight" aria-hidden="true"></span>
      <button type="button" :aria-pressed="!activeRegion" @click="regionFilter = null">{{ labels.total }}</button>
      <button
        v-for="region in regions"
        :key="region.code"
        type="button"
        :aria-label="region.name + ' (' + region.code + ')'"
        :aria-pressed="activeRegion?.code === region.code"
        :title="region.name"
        @click="regionFilter = region.code"
      >
        <img :key="region.flag" :src="region.flag" class="region-flag" alt="" width="22" height="15" @error="$event.currentTarget.hidden = true" />
        <span>{{ region.code }}</span>
      </button>
    </div>
    <DetailFontStatus v-if="!cardFontsReady" :locale="locale" />
    <ul v-if="servers.length" v-show="cardFontsReady" ref="serverGrid" class="dashboard-grid server-grid" :class="{ 'overview-icons-pending': !overviewIconsReady }">
      <li v-for="server in visibleServers" :key="(server.apiIndex || 0) + ':' + server.id">
        <ServerCard :server="server" :config="serverConfig(server)" :labels="labels" :locale="locale" :now="now" />
      </li>
    </ul>
  </section>
</template>

<style scoped>
.dashboard {
  display: grid;
  gap: 1rem;
  min-width: 0;
}

.dashboard-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: .85rem;
}

.overview-icons-pending { visibility: hidden; }

.region-filter {
  --filter-radius: 1rem;
  --filter-padding: .3125rem;
  --filter-border-width: 1px;
  --option-radius: calc(var(--filter-radius) - var(--filter-padding) - var(--filter-border-width));
  position: relative;
  display: flex;
  flex-wrap: wrap;
  gap: .36rem;
  width: 100%;
  min-width: 0;
  padding: var(--filter-padding);
  padding-inline-start: calc(var(--filter-padding) + .1rem);
  border: var(--filter-border-width) solid var(--border);
  border-radius: var(--filter-radius);
  background: var(--card);
}
.region-filter-highlight {
  position: absolute;
  inset: 0 auto auto 0;
  border: 1px solid var(--border);
  border-radius: var(--option-radius);
  background: var(--surface-muted);
  pointer-events: none;
}
@media (prefers-reduced-motion: no-preference) {
  .region-filter-highlight {
    transition: transform .24s ease-out, width .24s ease-out, height .24s ease-out;
  }
}
.region-filter button {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: .43rem;
  min-height: 2rem;
  padding: .15rem .67rem;
  border: 1px solid transparent;
  border-radius: var(--option-radius);
  background: transparent;
  color: var(--muted);
  font-size: .875rem;
  font-weight: 650;
}
.region-filter button:not([aria-pressed="true"]):hover { background: var(--ghost-hover); }
.region-filter button:is(:hover, [aria-pressed="true"]) { color: var(--text); }

.region-flag {
  flex: none;
  border-radius: .15rem;
  object-fit: cover;
}

.server-grid {
  padding: 0;
  margin: 0;
  list-style: none;
}

.server-grid > li {
  display: grid;
  /* Share the header, content, and two footer rows across neighboring cards. */
  grid-template-rows: subgrid;
  grid-row: span 4;
  min-width: 0;
}

.notice {
  margin: 0;
  padding: .85rem 1rem;
  border: 1px solid var(--border);
  border-radius: 1rem;
  color: var(--muted);
  background: var(--surface-muted);
}

.notice p { margin: 0; }

@media (max-width: 72rem) {
  .dashboard-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

@media (max-width: 35rem) {
  .dashboard-grid { grid-template-columns: minmax(0, 1fr); gap: .55rem; }
}
</style>

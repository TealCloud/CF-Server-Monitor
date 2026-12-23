<script setup>
import { computed } from 'vue'
import NodeLatency from '../components/metrics/NodeLatency.vue'
import {
  flagUrl, formatBytes, formatNumber, formatPercent, isOnline, osIconUrl, percentage, useStatusClock,
} from '../metrics.js'
import { viewLabels } from './labels.js'

const props = defineProps({
  servers: { type: Array, default: () => [] },
  stats: { type: Object, default: null },
  config: { type: Object, default: null },
  loading: Boolean,
  error: { type: String, default: '' },
  locale: { type: String, default: 'en' },
})

defineEmits(['retry'])

const labels = computed(() => viewLabels(props.locale))
const now = useStatusClock(() => props.servers)
const groups = computed(() => {
  const byGroup = new Map()
  for (const server of props.servers) {
    const name = String(server.server_group || '').trim()
    const key = name.toLowerCase() === 'default' ? '' : name
    if (!byGroup.has(key)) byGroup.set(key, [])
    byGroup.get(key).push(server)
  }
  return [...byGroup].map(([key, servers]) => ({ key, name: key || labels.value.defaultGroup, servers }))
})

const totals = computed(() => [
  { key: 'total', label: labels.value.total },
  { key: 'online', label: labels.value.online },
  { key: 'offline', label: labels.value.offline },
])

function meters(server) {
  return [
    { id: 'cpu', label: 'CPU', value: percentage(server.cpu) },
    { id: 'ram', label: labels.value.memory, value: percentage(server.ram_used, server.ram_total) },
    { id: 'disk', label: labels.value.storage, value: percentage(server.disk_used, server.disk_total) },
  ]
}

function serverRoute(server) {
  const query = server.apiIndex > 0 ? { source: server.apiIndex } : {}
  return { name: 'server', params: { id: server.id }, query }
}

function networkRate(server, value) {
  return isOnline(server, now.value) ? formatBytes(value, props.locale, true) : '—'
}

function hideFlag(event) {
  event.currentTarget.hidden = true
}
</script>

<template>
  <section class="dashboard" aria-labelledby="server-overview-heading">
    <header class="dashboard-header">
      <h1 id="server-overview-heading">{{ labels.overview }}</h1>
      <dl class="totals" :aria-label="labels.current">
        <div v-for="item in totals" :key="item.key" class="total" :class="item.key">
          <dt><span v-if="item.key !== 'total'" class="dot" aria-hidden="true"></span>{{ item.label }}</dt>
          <dd>{{ formatNumber(stats?.[item.key], locale, 0) }}</dd>
        </div>
      </dl>
    </header>

    <div v-if="error" class="notice" role="alert">
      <p>{{ error }}</p>
      <button type="button" @click="$emit('retry')">{{ labels.retry }}</button>
    </div>
    <p v-if="loading && !servers.length" class="notice" role="status">{{ labels.loading }}</p>
    <p v-else-if="!servers.length && !error" class="notice">{{ labels.noServers }}</p>

    <section v-for="group in groups" :key="group.key" class="group">
      <header class="group-title">
        <h2>{{ group.name }}</h2>
        <span>{{ formatNumber(group.servers.length, locale, 0) }}</span>
      </header>
      <div class="node-table">
        <div class="headings node-grid" aria-hidden="true">
          <span>{{ labels.server }}</span>
          <span>CPU</span>
          <span>{{ labels.memory }}</span>
          <span>{{ labels.storage }}</span>
          <span>{{ labels.network }}</span>
          <span></span>
        </div>
        <ul class="nodes">
          <li v-for="server in group.servers" :key="(server.apiIndex || 0) + ':' + server.id">
            <RouterLink :to="serverRoute(server)" class="node">
              <div class="node-grid">
                <div class="node-identity">
                  <span class="node-status" :class="isOnline(server, now) ? 'online' : 'offline'">
                    <span class="dot" aria-hidden="true"></span>
                    {{ isOnline(server, now) ? labels.online : labels.offline }}
                  </span>
                  <strong class="node-name">{{ server.name || labels.server }}</strong>
                  <span v-if="server.region || server.os || server.system" class="node-place">
                    <img
                      v-if="flagUrl(server)"
                      :key="flagUrl(server)"
                      :src="flagUrl(server)"
                      alt=""
                      width="16"
                      height="12"
                      loading="lazy"
                      @error="hideFlag"
                    />
                    <span v-if="server.region">{{ String(server.region).toUpperCase() }}</span>
                    <span v-if="server.os || server.system" class="os-label">
                      <img :key="osIconUrl(server)" :src="osIconUrl(server)" alt="" width="13" height="13" loading="lazy" @error="hideFlag" />
                      <span>{{ server.os || server.system }}</span>
                    </span>
                  </span>
                </div>
                <div v-for="meter in meters(server)" :key="meter.id" class="node-meter">
                  <span class="mobile-label">{{ meter.label }}</span>
                  <span class="meter-value" :aria-label="meter.label + ' ' + formatPercent(meter.value, locale)">
                    {{ formatPercent(meter.value, locale) }}
                  </span>
                  <span class="meter-bar" aria-hidden="true">
                    <span :style="{ width: (meter.value || 0) + '%' }"></span>
                  </span>
                </div>
                <div class="node-network">
                  <span :aria-label="labels.receive + ' ' + networkRate(server, server.net_in_speed)">
                    <span class="direction" aria-hidden="true">↓</span>{{ networkRate(server, server.net_in_speed) }}
                  </span>
                  <span :aria-label="labels.send + ' ' + networkRate(server, server.net_out_speed)">
                    <span class="direction" aria-hidden="true">↑</span>{{ networkRate(server, server.net_out_speed) }}
                  </span>
                </div>
                <span class="node-arrow" :title="labels.detail" aria-hidden="true">→</span>
              </div>
              <NodeLatency :server="server" :config="config" :labels="labels" :locale="locale" />
            </RouterLink>
          </li>
        </ul>
      </div>
    </section>
  </section>
</template>

<style scoped>
.dashboard {
  min-width: 0;
}

.dashboard-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 1.4rem 2rem;
  margin-bottom: 2.8rem;
  padding: .35rem 0 1.4rem;
  border-bottom: 1px solid var(--border);
}

h1, h2 {
  margin: 0;
}

h1 {
  font: 850 clamp(2rem, 5.3vw, 3.7rem)/1.17 var(--font-body);
  letter-spacing: -.055em;
  overflow-wrap: anywhere;
}

.totals {
  flex: none;
  display: flex;
  margin: 0;
  padding: 0;
}

.total {
  display: grid;
  align-content: start;
  gap: .02rem;
  padding: 0 clamp(.6rem, 2vw, 1.25rem);
  border-left: 1px solid var(--border);
}

.total:first-child {
  padding-left: 0;
  border-left: 0;
}

.total:last-child {
  padding-right: 0;
}

.total dt {
  display: flex;
  align-items: center;
  gap: .38rem;
  min-height: 1.1rem;
  color: var(--muted);
  font-size: .75rem;
  font-weight: 650;
}

.total dd {
  margin: 0;
  font: 750 1.7rem/1.18 var(--font-body);
  font-variant-numeric: tabular-nums;
}

.total.online {
  color: var(--online);
}

.total.offline .dot {
  background: var(--offline);
}

.group + .group {
  margin-top: 1.85rem;
}

.group-title {
  display: flex;
  align-items: center;
  gap: .65rem;
  margin-bottom: .64rem;
}

.group-title h2 {
  font: 760 1.24rem/1.45 var(--font-body);
}

.group-title > span {
  color: var(--muted);
  font: .7rem/1.4 var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.node-table {
  border: 1px solid var(--border);
  border-radius: 1rem;
  background: var(--surface);
}

.node-grid {
  display: grid;
  grid-template-columns: minmax(9rem, 2fr) repeat(3, minmax(3.45rem, .75fr)) minmax(5.8rem, 1.02fr) 1rem;
  align-items: center;
  gap: .7rem clamp(.45rem, 2vw, 1.1rem);
}

.headings {
  padding: .58rem clamp(.75rem, 2.4vw, 1.2rem);
  border-bottom: 1px solid var(--border);
  border-radius: .96rem .96rem 0 0;
  color: var(--muted);
  background: var(--surface-muted);
  font-size: .73rem;
  font-weight: 650;
}

.nodes {
  padding: 0;
  margin: 0;
  list-style: none;
}

.nodes li + li {
  border-top: 1px solid var(--border);
}

.node {
  display: grid;
  gap: .52rem;
  padding: .75rem clamp(.75rem, 2.4vw, 1.2rem);
  min-width: 0;
  color: var(--text);
  text-decoration: none;
}

.nodes li:first-child > .node {
  border-top-left-radius: .94rem;
  border-top-right-radius: .94rem;
}

.nodes li:last-child > .node {
  border-bottom-left-radius: .94rem;
  border-bottom-right-radius: .94rem;
}

.node:hover, .node:focus-visible {
  color: var(--text);
  background: color-mix(in srgb, var(--accent) 5%, var(--surface));
}

.node-identity {
  display: grid;
  min-width: 0;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: .26rem .48rem;
  align-items: center;
}

.node-name {
  grid-row: 1;
  grid-column: 1/-1;
  display: block;
  font-weight: 750;
  font-size: 1rem;
  line-height: 1.38;
  overflow-wrap: anywhere;
}

.node:hover .node-name, .node:focus-visible .node-name {
  color: var(--accent);
}

.node-place {
  min-width: 0;
  display: flex;
  gap: .32rem;
  align-items: center;
  color: var(--muted);
  font-size: .69rem;
}

.node-place img {
  object-fit: cover;
  border-radius: .16rem;
  flex: none;
}

.os-label {
  min-width: 0;
  display: inline-flex;
  align-items: center;
  gap: .27rem;
}

.node-place span {
  text-overflow: ellipsis;
  white-space: nowrap;
  overflow: hidden;
}

.node-status {
  grid-row: 2;
  grid-column: 1/-1;
  width: fit-content;
  min-width: 4.5rem;
  display: flex;
  align-items: center;
  gap: .33rem;
  font-size: .68rem;
  font-weight: 720;
  line-height: 1.25;
}

.node-place {
  grid-row: 3;
  grid-column: 1/-1;
}

.dot {
  flex: none;
  display: inline-block;
  width: .43rem;
  height: .43rem;
  border-radius: 50%;
  background: var(--online);
}

.node-status.online {
  color: var(--online);
}

.node-status.offline {
  color: var(--muted);
}

.node-status.offline .dot {
  background: var(--offline);
}

.node-meter, .node-network {
  min-width: 0;
  display: grid;
  gap: .32rem;
}

.meter-value, .node-network {
  font: .75rem/1.45 var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.meter-bar {
  display: block;
  height: .22rem;
  max-width: 6.4rem;
  border-radius: 999px;
  background: var(--track);
  overflow: hidden;
}

.meter-bar > span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--accent);
}

.node-network span {
  white-space: nowrap;
}

.direction {
  display: inline-block;
  width: 1.1rem;
  color: var(--accent);
}

.node-arrow {
  color: var(--accent);
  justify-self: end;
  font: 1.05rem/1 var(--font-mono);
}

.mobile-label {
  display: none;
}

.notice {
  display: flex;
  align-items: center;
  gap: .7rem;
  padding: .9rem 1rem;
  margin: .75rem 0;
  border: 1px solid var(--border);
  border-radius: .8rem;
  background: var(--surface);
  color: var(--muted);
  overflow-wrap: anywhere;
}

.notice p {
  margin: 0;
}

.notice button {
  border: 1px solid var(--border);
  border-radius: .45rem;
  padding: .25rem .62rem;
  cursor: pointer;
  color: var(--accent);
  background: var(--page);
}

@media (max-width: 800px) {
  .dashboard-header {
    align-items: flex-start;
    flex-direction: column;
  }

  .total {
    padding: 0 .85rem;
  }
}

@media (max-width: 640px) {
  .dashboard-header {
    margin-bottom: 1.7rem;
  }

  .headings {
    display: none;
  }

  .node-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr)) 1rem;
    gap: .62rem .65rem;
  }

  .node-identity {
    grid-column: 1/4;
  }

  .node-arrow {
    grid-row: 1;
    grid-column: 4;
  }

  .node-meter {
    grid-row: 2;
    grid-template-columns: minmax(0, 1fr);
    gap: .2rem;
  }

  .mobile-label {
    display: block;
    color: var(--muted);
    font-size: .65rem;
  }

  .node-network {
    grid-row: 3;
    grid-column: 1/-1;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>

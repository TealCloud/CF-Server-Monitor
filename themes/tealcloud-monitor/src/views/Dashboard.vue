<script setup>
import { computed, ref } from 'vue'
import { useStatusClock } from '../metrics.js'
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
const groupFilter = ref(null)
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

const activeGroup = computed(() => groups.value.find(group => group.key === groupFilter.value))

function serverConfig(server) {
  return props.configs[server.apiIndex ?? 0] ?? props.config
}
</script>

<template>
  <section class="dashboard" aria-labelledby="server-overview-heading">
    <h1 id="server-overview-heading" class="sr-only">{{ labels.overview }}</h1>
    <DashboardSummary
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
    <p v-if="loading && !servers.length" class="notice" role="status">{{ labels.loading }}</p>
    <p v-else-if="!servers.length && !error" class="notice">{{ labels.noServers }}</p>

    <div v-if="groups.length > 1" class="group-filter" :aria-label="labels.groups" role="group">
      <button type="button" :aria-pressed="!activeGroup" @click="groupFilter = null">{{ labels.total }}</button>
      <button
        v-for="group in groups"
        :key="group.key"
        type="button"
        :aria-pressed="activeGroup?.key === group.key"
        @click="groupFilter = group.key"
      >
        {{ group.name }}
      </button>
    </div>
    <ul v-if="servers.length" class="server-grid">
      <li v-for="server in activeGroup?.servers ?? servers" :key="(server.apiIndex || 0) + ':' + server.id">
        <ServerCard :server="server" :config="serverConfig(server)" :labels="labels" :locale="locale" :now="now" />
      </li>
    </ul>
  </section>
</template>

<style scoped>
.dashboard {
  display: grid;
  gap: clamp(1.35rem, 2.6vw, 2.15rem);
  min-width: 0;
}

.group-filter { display: flex; flex-wrap: wrap; gap: .33rem; margin-bottom: -.5rem; }
.group-filter button {
  min-height: 2rem;
  padding: .15rem .69rem;
  border: 1px solid transparent;
  border-radius: 999px;
  background: transparent;
  color: var(--muted);
  font-size: .8rem;
  font-weight: 650;
}
.group-filter button:hover { background: var(--ghost-hover); color: var(--text); }
.group-filter button[aria-pressed="true"] {
  background: var(--surface-muted);
  border-color: var(--border);
  color: var(--text);
}

.server-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 22rem), 1fr));
  gap: 1rem;
  align-items: start;
  padding: 0;
  margin: 0;
  list-style: none;
}

.server-grid > li { min-width: 0; }

.notice {
  margin: 0;
  padding: .85rem 1rem;
  border: 1px solid var(--border);
  border-radius: 1rem;
  color: var(--muted);
  background: var(--surface-muted);
}

.notice p { margin: 0; }
</style>

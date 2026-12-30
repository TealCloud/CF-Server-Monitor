<script setup>
import { computed, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  ArrowDown, ArrowLeft, ArrowUp, ChevronDown, CircuitBoard, Clock3, Cpu, Database,
  Gauge, HardDrive, ListTree, MemoryStick, Monitor, Network, Radio, RefreshCw, Terminal,
} from 'lucide-vue-next'
import { isEnabledFlag } from '../../../../src/frontend/utils/server.js'
import { GB, getTrafficUsageBytes, normalizeTrafficLimitGb } from '../../../../src/utils/traffic.js'
import MetricChart from '../components/MetricChart.vue'
import SegmentedControl from '../components/SegmentedControl.vue'
import TrafficDirectionIcon from '../components/TrafficDirectionIcon.vue'
import { nodeNameFont } from '../fonts/node-name-font.js'
import {
  flagUrl, formatBytes, formatNumber, formatPercent, formatUptime, historyNetworkValue, isOnline,
  loadAverages, megabytes, metricPoints, networkKeys, networkName, numeric, parseGpuInfo, percentage,
  periods, serverTimestamp, timestamp, useStatusClock,
} from '../metrics.js'
import { periodLabel, viewLabels } from './labels.js'

const props = defineProps({
  server: { type: Object, default: null },
  servers: { type: Array, default: () => [] },
  history: { type: Array, default: () => [] },
  historyHours: { type: Number, default: null },
  config: { type: Object, default: null },
  hours: { type: Number, default: 0.167 },
  loading: Boolean,
  historyLoading: Boolean,
  error: { type: String, default: '' },
  historyError: { type: String, default: '' },
  locale: { type: String, default: 'en' },
})

defineEmits(['update:hours', 'refresh-history', 'retry'])

const router = useRouter()
const labels = computed(() => viewLabels(props.locale))
const overviewPending = computed(() => props.loading && !props.server && !props.error)
const now = useStatusClock(() => props.server ? [props.server] : [])
const online = computed(() => isOnline(props.server, now.value))
const flag = computed(() => props.server ? flagUrl(props.server) : '')
const reportTime = computed(() => serverTimestamp(props.server))
const reportLabel = computed(() => reportTime.value == null ? '—' : new Intl.DateTimeFormat(props.locale, {
  dateStyle: 'medium',
  timeStyle: 'short',
}).format(reportTime.value))
const visiblePeriods = computed(() => periods.filter(period =>
  period <= 24 || props.config?.show_long_history === true && props.config?.authorization === true,
))

function serverKey(server) {
  return (server?.apiIndex ?? 0) + ':' + (server?.id ?? '')
}

const otherServers = computed(() => props.servers.filter(server => serverKey(server) !== serverKey(props.server)))
const nodePickerFont = computed(() => otherServers.value.some(server => nodeNameFont(server.name) === 'node-name--system')
  ? 'node-name--system' : 'node-name--ui')

function selectServer(event) {
  const next = otherServers.value.find(server => serverKey(server) === event.currentTarget.value)
  if (!next) return
  event.currentTarget.value = ''
  router.push({
    name: 'server',
    params: { id: next.id },
    query: next.apiIndex > 0 ? { source: next.apiIndex } : {},
  })
}

const mode = ref('load')
const probe = ref('ping')
const connectGaps = ref(false)
const summaryGrid = ref(null)
const chartMinHeight = ref('')

watch(summaryGrid, (grid, _, onCleanup) => {
  if (!grid) return
  const cards = [...grid.children]
  const measure = () => {
    const height = Math.max(0, ...cards.map(card => card.getBoundingClientRect().height))
    chartMinHeight.value = height ? height + 'px' : ''
  }
  const observer = new ResizeObserver(measure)
  cards.forEach(card => observer.observe(card))
  measure()
  onCleanup(() => observer.disconnect())
})

const overviewKey = computed(() => props.server ? serverKey(props.server) : null)
const paintedOverview = ref(null)
watch(overviewKey, (key, _, onCleanup) => {
  if (!key) return
  // Give the browser a frame to paint the overview before mounting the charts.
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => { paintedOverview.value = key })
  })
  onCleanup(() => cancelAnimationFrame(frame))
}, { immediate: true, flush: 'post' })

const chartHours = computed(() => props.historyHours ?? props.hours)
const firstHistoryPending = computed(() => !props.historyError && (
  paintedOverview.value !== overviewKey.value ||
  (props.historyHours == null && (props.loading || props.historyLoading))
))
const rangeLabel = hours => hours === 0.167 ? labels.value.realTime : periodLabel(hours, props.locale)
const viewOptions = computed(() => [
  { value: 'load', label: labels.value.load },
  { value: 'ping', label: 'Ping' },
])
const periodOptions = computed(() => visiblePeriods.value.map(period => ({
  value: period, label: rangeLabel(period), attrs: { 'data-hours': period },
})))
const probeOptions = computed(() => [
  { value: 'ping', label: labels.value.latency },
  { value: 'loss', label: labels.value.loss },
])
const showProbes = computed(() => {
  const flag = props.config?.show_three_net_details
  return flag == null || isEnabledFlag(flag)
})
const pingMode = computed(() => mode.value === 'ping' && showProbes.value)

const colors = [
  'var(--accent)', 'var(--series-secondary)', 'var(--capacity-color)', 'var(--online)',
  'var(--offline)',
  'color-mix(in oklab, var(--accent) 55%, var(--series-secondary))',
  'color-mix(in oklab, var(--online) 55%, var(--text))',
  'color-mix(in oklab, var(--series-secondary) 52%, var(--text))',
]

function capacityLine(used, total) {
  if (numeric(total) == null || numeric(total) <= 0) return ''
  return formatBytes(megabytes(used), props.locale) + ' / ' + formatBytes(megabytes(total), props.locale)
}

const ram = computed(() => capacityLine(props.server?.ram_used, props.server?.ram_total))
const disk = computed(() => capacityLine(props.server?.disk_used, props.server?.disk_total))
const loadText = computed(() => {
  const values = loadAverages(props.server?.load_avg)
  return values.some(value => value != null) ? values.map(value => formatNumber(value, props.locale, 2)).join(' / ') : ''
})
const cores = computed(() => {
  const count = numeric(props.server?.cpu_cores)
  return count > 0 ? formatNumber(count, props.locale, 0) + ' ' + labels.value.cores : ''
})
const cpuModel = computed(() => String(props.server?.cpu_info ?? '').trim())
const compactCpuModel = computed(() => cpuModel.value
  .replace(/\((?:R|TM)\)|[®™]/gi, '')
  .replace(/\s+CPU(?=\s*(?:@|$))/i, '')
  .replace(/\s+/g, ' ')
  .trim() || cpuModel.value)
const cpuDescription = computed(() => [cpuModel.value, cores.value].filter(Boolean).join(' · '))
const systemRows = computed(() => {
  const server = props.server
  const protocols = [
    isEnabledFlag(server?.ip_v4) && 'IPv4',
    isEnabledFlag(server?.ip_v6) && 'IPv6',
  ].filter(Boolean).join(' / ')
  return [
    { label: labels.value.operatingSystem, icon: Monitor, value: server?.os || server?.system },
    { label: labels.value.kernelVersion, icon: Terminal, value: String(server?.kernel_version || '').trim() },
    { label: 'IP', icon: Network, value: protocols },
  ]
})
const resourceRows = computed(() => [
  { label: labels.value.memory, icon: MemoryStick, value: ram.value },
  { label: labels.value.storage, icon: HardDrive, value: disk.value },
  { label: labels.value.load, icon: Gauge, value: loadText.value },
  { label: labels.value.uptime, icon: Clock3, value: formatUptime(props.server, now.value, props.locale) },
])
const directionRows = computed(() => {
  const server = props.server
  return [
    { key: 'up', icon: ArrowUp, name: labels.value.send, totalName: labels.value.outbound, speed: server?.net_out_speed, total: server?.net_tx },
    { key: 'down', icon: ArrowDown, name: labels.value.receive, totalName: labels.value.inbound, speed: server?.net_in_speed, total: server?.net_rx },
  ]
})
const monthly = computed(() => {
  if (!props.server || !isEnabledFlag(props.config?.show_tf)) return null
  const { net_rx_monthly: rx, net_tx_monthly: tx, traffic_limit, traffic_calc_type } = props.server
  if (numeric(rx) == null && numeric(tx) == null) return null
  const used = getTrafficUsageBytes(rx, tx, traffic_calc_type)
  const limit = normalizeTrafficLimitGb(traffic_limit) * GB
  return { used, limit, percent: percentage(used, limit) ?? 0 }
})

const liveRows = shallowRef([])
watch(
  () => [props.server?.id, props.server?.apiIndex, reportTime.value],
  ([id, source, time], previous) => {
    if (!previous || previous[0] !== id || previous[1] !== source) liveRows.value = []
    if (id == null || time == null) return
    const sample = { ...props.server, timestamp: time }
    const keep = liveRows.value.filter(row => row.timestamp !== time).slice(-239)
    liveRows.value = [...keep, sample]
  },
  { immediate: true },
)

const historyRows = computed(() => {
  const byTime = new Map()
  for (const row of props.history) {
    if (!row || typeof row !== 'object') continue
    const time = timestamp(row.timestamp ?? row.ts ?? row.time)
    if (time != null) byTime.set(time, { ...row, timestamp: time })
  }
  const cutoff = Date.now() - chartHours.value * 3600 * 1000
  for (const row of liveRows.value) {
    if (row.timestamp >= cutoff) byTime.set(row.timestamp, { ...byTime.get(row.timestamp), ...row })
  }
  return [...byTime.values()].sort((a, b) => a.timestamp - b.timestamp)
})

function series(label, color, read) {
  return { label, color, points: metricPoints(historyRows.value, read) }
}

function formatRate(value) {
  return formatBytes(value, props.locale, true)
}

function percentLabel(value) {
  return formatPercent(value, props.locale)
}

function countLabel(value) {
  return formatNumber(value, props.locale, 0)
}

function diskRate(row, direction) {
  return numeric(row.disk?.[direction + '_bps']) ?? numeric(row['disk_' + direction + '_bps']) ?? undefined
}

function keepChart(chart) {
  return chart.series.some(item => item.points.length)
}

const loadCharts = computed(() => {
  const names = labels.value
  const server = props.server
  const speeds = [server?.net_out_speed, server?.net_in_speed]
    .map(numeric).filter(speed => speed != null && speed >= 0)
  const totalSpeed = speeds.length ? speeds.reduce((total, speed) => total + speed, 0) : null
  const charts = [
    {
      key: 'cpu', title: 'CPU', icon: Cpu, accent: colors[0], format: percentLabel, maximum: 100,
      summary: percentLabel(percentage(server?.cpu)), note: cores.value,
      series: [series('CPU', colors[0], row => percentage(row.cpu) ?? undefined)],
    },
    {
      key: 'memory', title: names.memory, icon: MemoryStick, accent: colors[1], format: percentLabel, maximum: 100,
      summary: ram.value,
      series: [series(names.memory, colors[1], row => percentage(row.ram_used, row.ram_total) ?? undefined)],
    },
    {
      key: 'disk-io', title: names.diskIO, icon: HardDrive, accent: colors[2], format: formatRate,
      series: [
        series(names.read, colors[0], row => diskRate(row, 'read')),
        series(names.write, colors[1], row => diskRate(row, 'write')),
      ],
    },
    {
      key: 'network', title: names.transfer, icon: Gauge, accent: colors[3], format: formatRate,
      summary: online.value ? formatRate(totalSpeed) : '',
      series: [
        series(names.send, colors[1], row => numeric(row.net_out_speed) ?? undefined),
        series(names.receive, colors[3], row => numeric(row.net_in_speed) ?? undefined),
      ],
    },
  ]

  const connections = {
    key: 'connections', title: names.connections, icon: Network, accent: colors[1], format: countLabel,
    summary: [
      ['TCP', server?.tcp_conn],
      ['UDP', server?.udp_conn],
    ].filter(([, value]) => numeric(value) != null).map(([key, value]) => key + ' ' + countLabel(value)).join(' / '),
    series: [
      series('TCP', colors[1], row => numeric(row.tcp_conn) ?? undefined),
      series('UDP', colors[3], row => numeric(row.udp_conn) ?? undefined),
    ],
  }
  const processes = {
    key: 'processes', title: names.processes, icon: ListTree, accent: colors[2], format: countLabel,
    summary: numeric(server?.processes) != null ? countLabel(server.processes) : '',
    note: loadText.value && names.load + ' ' + loadText.value,
    series: [series(names.processes, colors[2], row => numeric(row.processes) ?? undefined)],
  }
  const load = {
    key: 'load', title: names.load, icon: Gauge, accent: colors[2],
    summary: loadText.value,
    series: [1, 5, 15].map((minutes, index) => series(
      periodLabel(minutes / 60, props.locale), colors[index],
      row => loadAverages(row.load_avg)[index] ?? undefined,
    )),
  }
  charts.push(connections, processes)
  if (!keepChart(processes) && load.series.some(item => item.points.length > 1)) charts.push(load)

  const gpus = new Map()
  for (const row of historyRows.value) {
    for (const gpu of parseGpuInfo(row.gpu_info)) {
      if (gpu?.id != null && !gpus.has(gpu.id)) gpus.set(gpu.id, gpu.name || 'GPU ' + gpu.id)
    }
  }
  const gpuChart = {
    key: 'gpu', title: 'GPU', icon: CircuitBoard, accent: colors[1], format: percentLabel, maximum: 100,
    series: [...gpus].map(([id, label], index) => series(
      label, colors[index % colors.length],
      row => percentage(parseGpuInfo(row.gpu_info).find(gpu => gpu.id === id)?.info) ?? undefined,
    )),
  }
  if (keepChart(gpuChart)) charts.push(gpuChart)
  return charts
})

const pingChart = computed(() => {
  const kind = probe.value
  const loss = kind === 'loss'
  return {
    key: kind, title: loss ? labels.value.loss : labels.value.latency, icon: Radio, accent: colors[3],
    format: loss ? percentLabel : value => formatNumber(value, props.locale) + ' ms',
    maximum: loss ? 100 : null,
    series: networkKeys.map((key, index) => series(
      networkName(props.config, key, labels.value), colors[index], row => historyNetworkValue(row, kind, key),
    )),
  }
})

const chartGroups = computed(() => {
  const groups = [{ key: 'load', charts: loadCharts.value }]
  if (pingMode.value) groups.push({ key: 'ping', charts: [pingChart.value] })
  return groups
})
</script>

<template>
  <section class="server-detail" aria-labelledby="server-detail-heading">
    <RouterLink :to="{ name: 'dashboard' }" class="return-link">
      <ArrowLeft :size="16" aria-hidden="true" />{{ labels.back }}
    </RouterLink>

    <section class="detail-overview" aria-labelledby="server-detail-heading">
      <header class="detail-header" :aria-busy="loading">
        <div class="node-heading">
          <img
            v-if="flag"
            :key="flag"
            :src="flag"
            :alt="server.region"
            width="25"
            height="18"
            @error="$event.currentTarget.hidden = true"
          />
          <h1 id="server-detail-heading" :aria-label="server?.name ? null : labels.server" :class="nodeNameFont(server?.name)">{{ server?.name }}</h1>
          <span v-if="server" class="status" :class="{ online }">
            <span aria-hidden="true"></span>{{ online ? labels.online : labels.offline }}
          </span>
        </div>

        <label v-if="server && otherServers.length" class="node-select">
          <span class="sr-only">{{ labels.switchNode }}</span>
          <select value="" :disabled="loading" :class="nodePickerFont" @change="selectServer">
            <option value="" disabled>{{ labels.switchNode }}</option>
            <option v-for="node in otherServers" :key="serverKey(node)" :value="serverKey(node)">
              {{ node.name || labels.server }} · {{ isOnline(node, now) ? labels.online : labels.offline }}
            </option>
          </select>
          <ChevronDown :size="16" aria-hidden="true" />
        </label>
      </header>

      <div v-if="error" class="notice" role="alert">
        <p>{{ error }}</p>
        <button type="button" class="detail-button" @click="$emit('retry')">{{ labels.retry }}</button>
      </div>

      <div v-if="server || overviewPending" class="overview-body">
        <div
          ref="summaryGrid"
          class="detail-summary-grid"
          :class="{ 'summary-grid--pending': overviewPending }"
          :aria-hidden="overviewPending"
        >
          <section class="detail-summary">
            <h2>{{ labels.system }}</h2>
            <dl>
              <div class="detail-row">
                <dt><Cpu :size="15" aria-hidden="true" />CPU</dt>
                <dd class="cpu-spec" :title="cpuDescription || undefined">
                  <span v-if="compactCpuModel" class="cpu-model">{{ compactCpuModel }}</span>
                  <span v-if="cores" class="cpu-core-count">{{ compactCpuModel ? '· ' + cores : cores }}</span>
                  <span v-else-if="!compactCpuModel">—</span>
                </dd>
              </div>
              <div v-for="row in systemRows" :key="row.label" class="detail-row">
                <dt><component :is="row.icon" :size="15" aria-hidden="true" />{{ row.label }}</dt>
                <dd>{{ row.value || '—' }}</dd>
              </div>
            </dl>
          </section>

          <section class="detail-summary">
            <h2>{{ labels.resourceInfo }}</h2>
            <dl>
              <div v-for="row in resourceRows" :key="row.label" class="detail-row">
                <dt><component :is="row.icon" :size="15" aria-hidden="true" />{{ row.label }}</dt>
                <dd>{{ row.value || '—' }}</dd>
              </div>
            </dl>
          </section>

          <section class="detail-summary">
            <h2>{{ labels.network }}</h2>
            <dl>
              <div class="detail-row">
                <dt><Gauge :size="15" aria-hidden="true" />{{ labels.bandwidth }}</dt>
                <dd v-if="online || overviewPending" class="direction-pair">
                  <span v-for="direction in directionRows" :key="direction.key">
                    <component :is="direction.icon" :size="14" aria-hidden="true" />
                    <span class="sr-only">{{ direction.name }}</span>
                    {{ formatRate(direction.speed) }}
                  </span>
                </dd>
                <dd v-else>—</dd>
              </div>
              <div class="detail-row">
                <dt><Clock3 :size="15" aria-hidden="true" />{{ labels.lastReport }}</dt>
                <dd>{{ reportLabel }}</dd>
              </div>
              <div class="detail-row">
                <dt><HardDrive :size="15" aria-hidden="true" />{{ labels.cumulativeTraffic }}</dt>
                <dd class="direction-pair">
                  <span v-for="direction in directionRows" :key="direction.key">
                    <TrafficDirectionIcon :outbound="direction.key === 'up'" :size="14" />
                    <span class="sr-only">{{ direction.totalName }}</span>
                    {{ formatBytes(direction.total, locale) }}
                  </span>
                </dd>
              </div>
              <div class="detail-row">
                <dt><Database :size="15" aria-hidden="true" />{{ labels.traffic }}</dt>
                <dd class="quota-value">
                  <span>
                    {{ monthly ? formatBytes(monthly.used, locale) : '—' }}
                    <template v-if="monthly?.limit"> / {{ formatBytes(monthly.limit, locale) }}</template>
                  </span>
                  <span class="quota-track" :class="{ 'quota-track--empty': !monthly?.limit }" aria-hidden="true">
                    <span v-if="monthly?.limit" :style="{ width: monthly.percent + '%' }"></span>
                  </span>
                </dd>
              </div>
            </dl>
          </section>
        </div>
        <div v-if="overviewPending" class="overview-pending" role="status" :aria-label="labels.loading">
          <span class="loading-spinner" aria-hidden="true"></span>
        </div>
      </div>
    </section>

    <section v-if="server" class="history" aria-labelledby="history-heading">
      <div class="history-controls">
        <SegmentedControl v-if="showProbes" v-model="mode" :options="viewOptions" :aria-label="labels.history" />
        <SegmentedControl
          class="periods"
          :model-value="hours"
          :options="periodOptions"
          :disabled="loading"
          :aria-label="labels.range"
          @update:model-value="$emit('update:hours', $event)"
        />
      </div>

      <div class="history-panel">
        <header class="history-heading">
          <h2 id="history-heading">{{ pingMode ? 'Ping' : labels.loadCharts }}</h2>
          <div class="history-tools">
            <button
              type="button"
              class="gap-toggle"
              role="switch"
              :aria-label="labels.connectGaps"
              :aria-checked="connectGaps"
              @click="connectGaps = !connectGaps"
            >
              <span>{{ labels.connectGaps }}</span>
              <span class="gap-track" aria-hidden="true"><span class="gap-thumb"></span></span>
              <span class="gap-state" aria-hidden="true">{{ connectGaps ? labels.enabled : labels.disabled }}</span>
            </button>
            <button
              type="button"
              class="detail-button"
              :disabled="loading || historyLoading"
              @click="$emit('refresh-history')"
            >
              <RefreshCw :size="15" aria-hidden="true" />{{ labels.refresh }}
            </button>
          </div>
        </header>

        <div v-if="historyError" class="notice" role="alert">
          <p>{{ historyError }}</p>
          <button type="button" class="detail-button" @click="$emit('refresh-history')">{{ labels.retry }}</button>
        </div>
        <div class="history-body" :style="chartMinHeight ? { '--metric-card-min-height': chartMinHeight } : null">
          <div v-if="firstHistoryPending" class="chart-grid history-initial" role="status" :aria-label="labels.loading">
            <span v-for="chart in loadCharts" :key="chart.key" class="history-chart-space" aria-hidden="true"></span>
            <span class="loading-spinner" aria-hidden="true"></span>
          </div>
          <div
            v-for="group in firstHistoryPending ? [] : chartGroups"
            :key="group.key"
            class="chart-grid"
            :class="{ 'ping-grid': group.key === 'ping', 'chart-grid--inactive': pingMode && group.key === 'load' }"
            :inert="pingMode && group.key === 'load'"
            :aria-busy="historyLoading"
          >
            <MetricChart
              v-for="chart in group.charts"
              :key="group.key === 'ping' ? group.key : chart.key"
              :data-chart="chart.key"
              :title="chart.title"
              :icon="chart.icon"
              :accent="chart.accent"
              :summary="chart.summary"
              :note="chart.note"
              :series="chart.series"
              :locale="locale"
              :maximum="chart.maximum"
              :empty-text="labels.emptyHistory"
              :timeout-text="labels.timeout"
              :format-value="chart.format"
              :connect-gaps="connectGaps"
              :selectable="group.key === 'ping'"
              :expanded="group.key === 'ping'"
            >
              <template v-if="group.key === 'ping'" #tools>
                <SegmentedControl v-model="probe" :options="probeOptions" class="probe-modes" aria-label="Ping" />
              </template>
            </MetricChart>
          </div>
          <div v-if="historyLoading && !firstHistoryPending" class="history-pending" role="status" :aria-label="labels.loading">
            <span class="loading-spinner" aria-hidden="true"></span>
          </div>
        </div>
      </div>
    </section>
  </section>
</template>

<style scoped>
.server-detail, .history {
  display: grid;
  gap: 1rem;
  min-width: 0;
}

.return-link, .detail-button {
  display: inline-flex;
  align-items: center;
  gap: .38rem;
  border-radius: .5rem;
  color: var(--muted);
  font-size: .8rem;
  font-weight: 680;
  text-decoration: none;
}

.return-link {
  justify-self: start;
  padding: .18rem .28rem;
  font-size: var(--overview-label-size);
}
.return-link:hover, .detail-button:hover:not(:disabled) { color: var(--accent); }

.detail-overview, .history-panel {
  min-width: 0;
  padding: clamp(.7rem, 1.55vw, 1.22rem);
  border: 1px solid var(--border);
  border-radius: 1rem;
  background: var(--card);
}

.history-panel { overflow-anchor: none; }

.detail-header {
  --node-select-height: 2.15rem;
  display: flex;
  min-block-size: var(--node-select-height);
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .58rem 1rem;
}

.node-heading {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: .35rem .6rem;
  min-width: 0;
}

h1, h2 { margin: 0; }
h1 {
  color: var(--text);
  font-size: clamp(1.35rem, 1.12rem + 1.15vw, 2.08rem);
  font-weight: 780;
  line-height: 1.23;
  min-block-size: 1lh;
  letter-spacing: -.035em;
  overflow-wrap: anywhere;
}
h2 { font-family: var(--font-ui); font-size: .96rem; font-weight: 750; line-height: 1.35; }

.node-heading img { flex: none; object-fit: cover; border-radius: .18rem; }
.status {
  display: inline-flex;
  align-items: center;
  gap: .32rem;
  padding: .15rem .49rem;
  border: 1px solid color-mix(in oklab, currentColor 18%, transparent);
  border-radius: .45rem;
  color: var(--offline);
  font-size: .72rem;
  font-weight: 680;
  line-height: 1.3;
}
.status.online { color: var(--online); }
.status > span {
  width: .4rem;
  height: .4rem;
  flex: none;
  border-radius: 50%;
  background: currentColor;
}

.node-select {
  position: relative;
  max-width: 100%;
  color: var(--muted);
}
.node-select select {
  appearance: none;
  display: block;
  min-block-size: var(--node-select-height);
  width: 100%;
  min-width: 0;
  max-width: 14rem;
  padding: .35rem 1.65rem .35rem .63rem;
  border: 1px solid var(--border);
  border-radius: .55rem;
  background: var(--surface);
  cursor: pointer;
  color: inherit;
  font-size: .8rem;
  font-weight: 650;
}
.node-select select:disabled { cursor: wait; }
.node-select svg {
  position: absolute;
  inset-inline-end: .43rem;
  top: 50%;
  transform: translateY(-50%);
  pointer-events: none;
}

.detail-summary-grid, .chart-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: .75rem;
}

.overview-body { position: relative; margin-top: .9rem; }
.summary-grid--pending .detail-summary > * { visibility: hidden; }
.overview-pending { position: absolute; inset: 0; display: grid; place-items: center; }
.detail-summary {
  min-width: 0;
  padding: .72rem .87rem .36rem;
  border: 1px solid var(--border);
  border-radius: .76rem;
  background: var(--surface);
}
.detail-summary dl { margin: .34rem 0 0; }

.detail-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: baseline;
  gap: .3rem .62rem;
  padding: .38rem 0;
  font-size: .81rem;
  line-height: 1.42;
}

.detail-row + .detail-row { border-top: 1px solid color-mix(in oklab, var(--border) 64%, transparent); }
.detail-row dt { color: var(--muted); font-family: var(--font-ui); }
.detail-row dt svg {
  margin-inline-end: .35rem;
  color: var(--muted);
  vertical-align: -.21em;
}
.detail-row dd {
  margin: 0;
  font-weight: 630;
  font-variant-numeric: tabular-nums;
  text-align: end;
  overflow-wrap: anywhere;
}

.cpu-spec {
  display: flex;
  align-items: baseline;
  justify-content: flex-end;
  gap: .28rem;
}

.cpu-model {
  min-width: 0;
  overflow: hidden;
  text-align: start;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cpu-core-count { flex: none; white-space: nowrap; }

.direction-pair {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: .15rem .58rem;
}
.direction-pair > span { display: inline-flex; align-items: center; gap: .16rem; white-space: nowrap; }
.direction-pair > span > svg { flex: none; }
.direction-pair .lucide-arrow-up, .direction-pair .lucide-arrow-down { color: var(--accent); }

.quota-value { display: grid; gap: .35rem; }
.quota-track { height: .3rem; overflow: hidden; border-radius: 99px; background: var(--track); }
.quota-track--empty { visibility: hidden; }
.quota-track span { display: block; height: 100%; border-radius: inherit; background: var(--online); }

.history-controls, .history-tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .5rem .72rem;
}
.history-controls { justify-content: center; }

.probe-modes {
  --segment-accent: var(--online);
  align-self: flex-start;
  margin-top: .5rem;
}

.history-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .35rem .75rem;
  margin-bottom: .85rem;
}
.history-heading h2 { font-size: 1.08rem; }
.history-tools { gap: .42rem .65rem; }
.gap-toggle {
  display: inline-flex;
  align-items: center;
  gap: .4rem;
  min-height: 2rem;
  padding: .27rem .55rem;
  border: 0;
  border-radius: .55rem;
  background: var(--surface-muted);
  color: var(--text);
  font-size: .78rem;
  font-weight: 680;
  cursor: pointer;
}

.gap-toggle:hover { background: var(--ghost-hover); }
.gap-track {
  display: inline-flex;
  flex: none;
  align-items: center;
  width: 2.2rem;
  height: 1.25rem;
  padding: .14rem;
  border-radius: 99px;
  background: var(--track);
  transition: background-color .22s ease;
}
.gap-thumb {
  width: .97rem;
  height: .97rem;
  border-radius: 50%;
  background: var(--surface);
  box-shadow: 0 1px 3px color-mix(in oklab, var(--text) 25%, transparent);
  transition: transform .22s ease;
}
.gap-toggle[aria-checked="true"] .gap-track { background: var(--accent); }
.gap-toggle[aria-checked="true"] .gap-thumb { transform: translateX(.95rem); }
.gap-state { min-inline-size: 2em; text-align: center; }

.history-body { position: relative; }
.history-initial {
  position: relative;
  border-radius: 1rem;
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--border);
}
.history-chart-space { min-block-size: var(--metric-card-min-height, 11.5rem); }
.history-initial .loading-spinner {
  position: absolute;
  inset: 0;
  margin: auto;
}
.chart-grid--inactive { visibility: hidden; }
.history-pending {
  --spinner-size: 1rem;
  display: grid;
  place-items: center;
  position: absolute;
  z-index: 1;
  inset: .38rem auto auto 50%;
  transform: translateX(-50%);
  padding: .33rem;
  border: 1px solid var(--border);
  border-radius: 50%;
  background: var(--surface);
  pointer-events: none;
}

@media (prefers-reduced-motion: reduce) {
  .gap-track, .gap-thumb { transition: none; }
}
.detail-button { padding: .3rem .52rem; border: 1px solid var(--border); background: var(--surface); }
.detail-button:disabled { opacity: .6; }

.chart-grid.ping-grid {
  position: absolute;
  inset: 0;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
}

.notice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .65rem;
  padding: .7rem .85rem;
  margin: .65rem 0 0;
  border: 1px solid var(--border);
  border-radius: .65rem;
  background: var(--surface-muted);
  color: var(--muted);
  overflow-wrap: anywhere;
}
.notice p { margin: 0; }

@media (max-width: 67rem) {
  .detail-summary-grid, .chart-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .detail-summary:last-child { grid-column: 1 / -1; }
}

@media (max-width: 44rem) {
  .detail-summary-grid, .chart-grid { grid-template-columns: minmax(0, 1fr); }
  .history-controls { flex-direction: column; gap: .45rem; }
  .history-heading { align-items: flex-start; }
  .detail-summary { padding-inline: .69rem; }
}

@media (max-width: 32rem) {
  .detail-header { display: grid; grid-template-rows: auto var(--node-select-height); }
  .node-select { grid-row: 2; justify-self: end; }
}

@media (max-width: 29rem) {
  .detail-summary:first-child .detail-row:nth-child(2) dd { min-block-size: 2lh; }
}

@media (max-width: 22rem) {
  .detail-summary:last-child .detail-row:first-child dd { min-block-size: calc(2lh + .15rem); }
}
</style>

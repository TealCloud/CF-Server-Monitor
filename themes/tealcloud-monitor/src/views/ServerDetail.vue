<script setup>
import { computed, shallowRef, watch } from 'vue'
import MetricChart from '../components/MetricChart.vue'
import {
  flagUrl, formatBytes, formatNumber, formatPercent, historyNetworkValue, isOnline,
  megabytes, metricPoints, networkKeys, networkName, numeric, osIconUrl, parseGpuInfo, percentage,
  periods, serverTimestamp, timestamp, useStatusClock,
} from '../metrics.js'
import { periodLabel, viewLabels } from './labels.js'

const props = defineProps({
  server: { type: Object, default: null },
  history: { type: Array, default: () => [] },
  config: { type: Object, default: null },
  hours: { type: Number, default: 0.167 },
  loading: Boolean,
  historyLoading: Boolean,
  error: { type: String, default: '' },
  historyError: { type: String, default: '' },
  locale: { type: String, default: 'en' },
})

defineEmits(['update:hours', 'retry'])

const labels = computed(() => viewLabels(props.locale))
const now = useStatusClock(() => props.server ? [props.server] : [])
const online = computed(() => isOnline(props.server, now.value))
const reportTime = computed(() => serverTimestamp(props.server))
const visiblePeriods = computed(() => periods.filter(period =>
  period <= 24 || props.config?.show_long_history === true && props.config?.authorization === true,
))
const reportLabel = computed(() => reportTime.value == null ? '—' : new Intl.DateTimeFormat(props.locale, {
  dateStyle: 'medium',
  timeStyle: 'short',
}).format(reportTime.value))

const colors = [
  'var(--accent)', 'var(--series-secondary)', 'var(--online)', 'var(--offline)',
  'color-mix(in srgb, var(--accent) 50%, var(--series-secondary))',
  'color-mix(in srgb, var(--online) 60%, var(--text))',
  'color-mix(in srgb, var(--accent) 65%, var(--text))',
  'color-mix(in srgb, var(--offline) 60%, var(--text))',
]

const currentMeters = computed(() => {
  const server = props.server
  if (!server) return []
  return [
    { key: 'cpu', label: 'CPU', value: percentage(server.cpu), note: server.cpu_info || '' },
    {
      key: 'ram', label: labels.value.memory, value: percentage(server.ram_used, server.ram_total),
      note: capacityLine(server.ram_used, server.ram_total),
    },
    {
      key: 'disk', label: labels.value.storage, value: percentage(server.disk_used, server.disk_total),
      note: capacityLine(server.disk_used, server.disk_total),
    },
  ]
})

function capacityLine(used, total) {
  if (numeric(total) == null || numeric(total) <= 0) return ''
  return formatBytes(megabytes(used), props.locale) + ' / ' + formatBytes(megabytes(total), props.locale)
}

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
  const cutoff = Date.now() - props.hours * 3600 * 1000
  for (const row of liveRows.value) {
    if (row.timestamp >= cutoff) byTime.set(row.timestamp, { ...byTime.get(row.timestamp), ...row })
  }
  return [...byTime.values()].sort((a, b) => a.timestamp - b.timestamp)
})

function series(label, color, read) {
  return { label, color, points: metricPoints(historyRows.value, read) }
}

function formatLatency(value) {
  return formatNumber(value, props.locale) + ' ms'
}

function formatRate(value) {
  return formatBytes(value, props.locale, true)
}

function percentLabel(value) {
  return formatPercent(value, props.locale)
}

function diskRate(row, direction) {
  const disk = row.disk
  if (!disk || Array.isArray(disk) || typeof disk !== 'object') return undefined
  return numeric(disk[direction + '_bps']) ?? undefined
}

function gpuPercent(value) {
  return percentage(value?.info)
}

const currentGpus = computed(() => parseGpuInfo(props.server?.gpu_info).map(gpu => ({ ...gpu, percent: gpuPercent(gpu) })))

const chartList = computed(() => {
  const charts = [
    {
      key: 'resource', title: labels.value.resources, format: percentLabel, maximum: 100,
      series: [
        series('CPU', colors[0], row => percentage(row.cpu) ?? undefined),
        series(labels.value.memory, colors[1], row => percentage(row.ram_used, row.ram_total) ?? undefined),
        series(labels.value.storage, colors[2], row => percentage(row.disk_used, row.disk_total) ?? undefined),
      ],
    },
    {
      key: 'network', title: labels.value.transfer, format: formatRate,
      series: [
        series(labels.value.receive, colors[0], row => numeric(row.net_in_speed) ?? undefined),
        series(labels.value.send, colors[1], row => numeric(row.net_out_speed) ?? undefined),
      ],
    },
  ]

  if (props.config?.show_three_net_details !== false) {
    const networkChart = (kind, title, format, maximum) => ({
      key: kind, title, format, maximum,
      series: networkKeys.map((key, index) => series(
        networkName(props.config, key, labels.value), colors[index], row => historyNetworkValue(row, kind, key),
      )),
    })
    for (const chart of [
      networkChart('ping', labels.value.latency, formatLatency),
      networkChart('loss', labels.value.loss, percentLabel, 100),
    ]) {
      if (chart.series.some(item => item.points.length)) charts.push(chart)
    }
  }

  if (props.server?.disk && typeof props.server.disk === 'object') {
    const disk = [
      series(labels.value.read, colors[0], row => diskRate(row, 'read')),
      series(labels.value.write, colors[1], row => diskRate(row, 'write')),
    ]
    if (disk.some(item => item.points.length)) {
      charts.push({ key: 'disk', title: labels.value.diskIO, format: formatRate, series: disk })
    }
  }

  const gpus = new Map()
  for (const row of historyRows.value) {
    for (const gpu of parseGpuInfo(row.gpu_info)) {
      if (gpu?.id != null && !gpus.has(gpu.id)) gpus.set(gpu.id, gpu.name || 'GPU ' + gpu.id)
    }
  }
  const gpuSeries = [...gpus].map(([id, name], index) => series(
    name, colors[index % colors.length],
    row => gpuPercent(parseGpuInfo(row.gpu_info).find(gpu => gpu.id === id)) ?? undefined,
  ))
  if (gpuSeries.some(item => item.points.length)) {
    charts.push({ key: 'gpu', title: 'GPU', format: percentLabel, maximum: 100, series: gpuSeries })
  }

  return charts
})

function hideFlag(event) {
  event.currentTarget.hidden = true
}
</script>

<template>
  <section class="server-detail" aria-labelledby="server-detail-heading">
    <RouterLink :to="{ name: 'dashboard' }" class="return-link">
      <span aria-hidden="true">←</span> {{ labels.back }}
    </RouterLink>

    <header class="detail-header">
      <div>
        <h1 id="server-detail-heading">{{ server?.name || labels.server }}</h1>
        <p v-if="server" class="identity-meta">
          <span class="status" :class="online ? 'online' : 'offline'">
            <span class="status-dot" aria-hidden="true"></span>
            {{ online ? labels.online : labels.offline }}
          </span>
          <span v-if="server.region" class="region">
            <img v-if="flagUrl(server)" :key="flagUrl(server)" :src="flagUrl(server)" width="16" height="12" alt="" @error="hideFlag" />
            {{ String(server.region).toUpperCase() }}
          </span>
          <span v-if="server.os || server.system" class="region">
            <img :key="osIconUrl(server)" :src="osIconUrl(server)" width="14" height="14" alt="" @error="hideFlag" />
            {{ server.os || server.system }}
          </span>
          <span v-if="server.server_group && server.server_group.toLowerCase() !== 'default'">{{ server.server_group }}</span>
        </p>
      </div>
      <dl v-if="server" class="last-report">
        <dt>{{ labels.lastReport }}</dt>
        <dd>{{ reportLabel }}</dd>
      </dl>
    </header>

    <div v-if="error" class="notice" role="alert">
      <p>{{ error }}</p>
      <button type="button" @click="$emit('retry')">{{ labels.retry }}</button>
    </div>
    <p v-else-if="loading && !server" class="notice" role="status">{{ labels.loading }}</p>

    <template v-if="server">
      <section class="current" aria-labelledby="current-status-heading">
        <h2 id="current-status-heading">{{ labels.current }}</h2>
        <dl class="current-grid">
          <div v-for="meter in currentMeters" :key="meter.key" class="reading">
            <dt>{{ meter.label }}</dt>
            <dd>
              <strong class="reading-value">{{ formatPercent(meter.value, locale) }}</strong>
              <span class="reading-bar" aria-hidden="true">
                <span :style="{ width: (meter.value || 0) + '%' }"></span>
              </span>
              <small v-if="meter.note">{{ meter.note }}</small>
            </dd>
          </div>
          <div class="reading network-reading">
            <dt>{{ labels.network }}</dt>
            <dd>
              <span :title="labels.receive"><span class="direction" aria-hidden="true">↓</span>{{ online ? formatRate(server.net_in_speed) : '—' }}</span>
              <span :title="labels.send"><span class="direction" aria-hidden="true">↑</span>{{ online ? formatRate(server.net_out_speed) : '—' }}</span>
            </dd>
          </div>
        </dl>

        <ul v-if="currentGpus.length" class="gpu-list">
          <li v-for="gpu in currentGpus" :key="gpu.id ?? gpu.name">
            <span>{{ gpu.name || 'GPU' }}</span>
            <strong v-if="gpu.percent != null">{{ formatPercent(gpu.percent, locale) }}</strong>
          </li>
        </ul>
      </section>

      <section class="history" aria-labelledby="history-heading">
        <header class="history-heading">
          <h2 id="history-heading">{{ labels.history }}</h2>
          <div class="periods" role="group" :aria-label="labels.range">
            <button
              v-for="period in visiblePeriods"
              :key="period"
              type="button"
              :data-hours="period"
              :aria-pressed="hours === period"
              @click="$emit('update:hours', period)"
            >
              {{ periodLabel(period, locale) }}
            </button>
          </div>
        </header>
        <div v-if="historyError" class="notice" role="alert">
          <p>{{ historyError }}</p>
          <button type="button" @click="$emit('retry')">{{ labels.retry }}</button>
        </div>
        <p v-if="historyLoading" class="notice" role="status">{{ labels.loading }}</p>
        <div v-else class="chart-grid">
          <MetricChart
            v-for="chart in chartList"
            :key="chart.key"
            :title="chart.title"
            :series="chart.series"
            :locale="locale"
            :maximum="chart.maximum"
            :empty-text="labels.emptyHistory"
            :timeout-text="labels.timeout"
            :format-value="chart.format"
          />
        </div>
      </section>
    </template>
  </section>
</template>

<style scoped>
.server-detail {
  min-width: 0;
}

.return-link {
  display: inline-flex;
  align-items: center;
  gap: .4rem;
  margin-bottom: .9rem;
  color: var(--accent);
  font-size: .78rem;
  font-weight: 700;
  text-underline-offset: .2em;
}

.detail-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: .75rem 1rem;
  padding-bottom: 1.15rem;
  border-bottom: 1px solid var(--border);
  margin-bottom: 1.65rem;
}

.detail-header > div {
  min-width: 0;
}

h1, h2 {
  margin: 0;
}

h1 {
  font: 850 clamp(1.95rem, 5vw, 3.45rem)/1.18 var(--font-body);
  letter-spacing: -.045em;
  overflow-wrap: anywhere;
}

h2 {
  font: 750 1.24rem/1.4 var(--font-body);
}

.identity-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .25rem .85rem;
  color: var(--muted);
  font-size: .8rem;
  margin: .53rem 0 0;
}

.status, .region {
  display: inline-flex;
  align-items: center;
  gap: .36rem;
}

.region img {
  object-fit: cover;
  border-radius: .16rem;
}

.status {
  font-weight: 680;
}

.status.online {
  color: var(--online);
}

.status-dot {
  width: .43rem;
  height: .43rem;
  flex: none;
  display: inline-block;
  border-radius: 50%;
  background: var(--online);
}

.status.offline .status-dot {
  background: var(--offline);
}

.last-report {
  margin: 0;
  color: var(--muted);
  font-size: .7rem;
}

.last-report dd {
  margin: .15rem 0 0;
  color: var(--text);
  font: .75rem/1.5 var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.current-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: .64rem;
  margin: .7rem 0 0;
}

.reading {
  display: grid;
  align-content: start;
  gap: .38rem;
  min-width: 0;
  padding: .82rem .9rem;
  border: 1px solid var(--border);
  border-radius: .85rem;
  background: var(--surface);
}

.reading dt, .reading small {
  color: var(--muted);
  font-size: .72rem;
  overflow-wrap: anywhere;
}

.reading dd {
  margin: 0;
  display: grid;
  gap: .38rem;
}

.reading-value {
  color: var(--text);
  font: 650 clamp(1.1rem, 2.4vw, 1.55rem)/1.18 var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.reading-bar {
  height: .23rem;
  overflow: hidden;
  border-radius: 999px;
  background: var(--track);
}

.reading-bar span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--accent);
}

.network-reading dd {
  gap: .37rem;
  font: 520 .79rem/1.5 var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.direction {
  display: inline-block;
  width: 1.05rem;
  color: var(--accent);
}

.gpu-list {
  display: flex;
  flex-wrap: wrap;
  gap: .5rem .95rem;
  padding: 0;
  margin: .6rem 0 0;
  list-style: none;
  color: var(--muted);
  font-size: .74rem;
}

.gpu-list li {
  display: flex;
  gap: .45rem;
  align-items: center;
}

.gpu-list strong {
  color: var(--text);
  font: .72rem/1.5 var(--font-mono);
}

.history {
  margin-top: 1.75rem;
}

.history-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .7rem 1rem;
  margin-bottom: .75rem;
}

.periods {
  display: flex;
  flex-wrap: wrap;
  gap: .16rem;
  padding: .19rem;
  border: 1px solid var(--border);
  border-radius: .7rem;
  background: var(--surface);
}

button {
  font-family: var(--font-body);
  cursor: pointer;
}

.periods button {
  min-height: 2rem;
  padding: .16rem .52rem;
  border: 1px solid transparent;
  border-radius: .52rem;
  background: transparent;
  color: var(--muted);
  font-size: .74rem;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}

.periods button:hover {
  color: var(--accent);
}

.periods button[aria-pressed="true"] {
  border-color: color-mix(in srgb, var(--accent) 24%, var(--border));
  background: color-mix(in srgb, var(--accent) 11%, var(--surface));
  color: var(--accent);
}

.chart-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: .7rem;
}

.notice {
  display: flex;
  align-items: center;
  gap: .7rem;
  padding: .8rem .95rem;
  margin: .7rem 0;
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
  color: var(--accent);
  background: var(--page);
}

@media (max-width: 660px) {
  .current-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .chart-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

<script setup>
import { computed } from 'vue'
import { isEnabledFlag } from '../../../../../src/frontend/utils/server.js'
import { formatProbeValue, historyNetworkValue, networkKeys, networkName, numeric, probeReported, timestamp } from '../../metrics.js'

const props = defineProps({
  server: { type: Object, required: true },
  config: { type: Object, default: null },
  labels: { type: Object, required: true },
  locale: { type: String, default: 'en' },
})

const pointCount = 18

function samples(kind) {
  const window = Array.isArray(props.server[kind]) ? props.server[kind] : []
  return window.flatMap(row => {
    const time = timestamp(row?.ts ?? row?.timestamp)
    return time == null ? [] : [{ time, row }]
  }).sort((a, b) => a.time - b.time).slice(-pointCount)
}

function series(points, kind, key) {
  return points.map(({ time, row }) => {
    const field = historyNetworkValue(row, kind, key)
    return { time, value: field === undefined ? row[key] : field }
  })
}

function lastValue(points) {
  const last = points.findLast(point => point.value !== undefined)?.value
  return probeReported(last) ? last : undefined
}

function tone(value, kind) {
  if (value === null) return 'poor'
  const amount = numeric(value)
  if (amount == null) return 'empty'
  const [good, fair, poor] = kind === 'ping' ? [90, 180, 320] : [1, 5, 20]
  if (amount < good) return 'good'
  if (amount < fair) return 'fair'
  if (amount < poor) return 'slow'
  return 'poor'
}

const columns = computed(() => [
  { kind: 'ping', label: props.labels.latency, unit: ' ms' },
  { kind: 'loss', label: props.labels.loss, unit: '%' },
])

const probes = computed(() => {
  if (!isEnabledFlag(props.config?.show_three_net_details)) return []
  const histories = { ping: samples('ping'), loss: samples('loss') }
  return networkKeys.flatMap(key => {
    const traces = columns.value.map(column => {
      const points = series(histories[column.kind], column.kind, key)
      const empty = Array(pointCount - points.length).fill(null)
      return { ...column, points: [...empty, ...points], last: lastValue(points) }
    })
    if (traces.every(trace => trace.last === undefined)) return []
    return [{ key, name: networkName(props.config, key, props.labels), traces }]
  })
})
</script>

<template>
  <div v-if="probes.length" class="probe-section">
    <div class="probe-column-headings" aria-hidden="true">
      <span>{{ labels.latency }}</span>
      <span>{{ labels.loss }}</span>
    </div>
    <ul class="node-probes" :aria-label="labels.latency + ' · ' + labels.loss">
      <li v-for="probe in probes" :key="probe.key">
        <span class="probe-name">{{ probe.name }}</span>
        <div v-for="trace in probe.traces" :key="trace.kind" class="probe-reading">
          <span class="probe-value" :class="tone(trace.last, trace.kind)" :title="trace.label">
            <span class="sr-only">{{ trace.label }} </span>
            {{ formatProbeValue(trace.last, trace.unit, labels, locale) }}
          </span>
          <div class="probe-track" :style="{ '--points': pointCount }" aria-hidden="true">
            <span
              v-for="(point, index) in trace.points"
              :key="index"
              :class="tone(point?.value, trace.kind)"
              :title="probeReported(point?.value) ? formatProbeValue(point.value, trace.unit, labels, locale) : undefined"
            ></span>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.probe-section {
  display: grid;
  grid-template-columns: minmax(2.1rem, auto) repeat(2, minmax(0, 1fr));
  column-gap: .6rem;
  margin-top: .92rem;
  padding-top: .7rem;
  border-top: 1px solid var(--border);
}

.probe-column-headings, .node-probes, .node-probes li {
  display: grid;
  grid-template-columns: subgrid;
  grid-column: 1 / -1;
}

.probe-column-headings {
  color: var(--muted);
  font-size: .68rem;
  line-height: 1.3;
  text-align: right;
}
.probe-column-headings span:first-child { grid-column: 2; }

.node-probes {
  row-gap: .46rem;
  padding: 0;
  margin: .28rem 0 0;
  list-style: none;
}

.node-probes li { align-items: baseline; }

.probe-name {
  max-width: 6rem;
  color: var(--text);
  font-size: .75rem;
  font-weight: 680;
  line-height: 1.33;
}

.probe-reading {
  display: grid;
  gap: .24rem;
  min-width: 0;
  text-align: right;
}

.probe-value {
  color: var(--reading-color, var(--muted));
  font-size: .77rem;
  font-weight: 740;
  line-height: 1.2;
}

.probe-track {
  display: grid;
  grid-template-columns: repeat(var(--points), minmax(0, 1fr));
  gap: 2px;
  height: .4rem;
}

.probe-track > span {
  min-width: 0;
  border-radius: 2px;
  background: var(--reading-color, var(--track));
}

.good { --reading-color: var(--online); }
.fair { --reading-color: var(--series-secondary); }
.slow { --reading-color: var(--capacity-color); }
.poor { --reading-color: var(--offline); }

@media (max-width: 24rem) {
  .probe-section { column-gap: .38rem; }
  .probe-track { gap: 1px; }
}
</style>

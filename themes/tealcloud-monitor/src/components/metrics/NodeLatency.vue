<script setup>
import { computed } from 'vue'
import { formatProbeValue, historyNetworkValue, networkKeys, networkName, numeric, probeReported, timestamp } from '../../metrics.js'

const props = defineProps({
  server: { type: Object, required: true },
  config: { type: Object, default: null },
  labels: { type: Object, required: true },
  locale: { type: String, default: 'en' },
})

function samples(kind, key) {
  const window = Array.isArray(props.server[kind]) ? props.server[kind] : []
  return window.flatMap(row => {
    if (!row || typeof row !== 'object') return []
    const time = timestamp(row.ts ?? row.timestamp)
    if (time == null) return []
    const full = historyNetworkValue(row, kind, key)
    return [{ time, value: full === undefined ? row[key] : full }]
  }).sort((a, b) => a.time - b.time)
}

function sparkline(points) {
  const max = Math.max(1, ...points.map(point => numeric(point.value) ?? 0))
  const start = points[0]?.time
  const span = points.at(-1)?.time - start
  let path = ''
  let continuing = false
  points.forEach(point => {
    const amount = numeric(point.value)
    if (amount == null) {
      continuing = false
      return
    }
    const x = span > 0 ? 1 + 39 * (point.time - start) / span : 20
    const y = 12 - 10 * Math.min(1, amount / max)
    path += (continuing ? 'L' : 'M') + x.toFixed(2) + ',' + y.toFixed(2)
    continuing = true
  })
  return path
}

const probes = computed(() => {
  if (props.config?.show_three_net_details !== true) return []
  return networkKeys.flatMap(key => {
    const ping = samples('ping', key)
    const loss = samples('loss', key)
    const lastPing = ping.findLast(point => probeReported(point.value))
    const lastLoss = loss.findLast(point => probeReported(point.value))
    if (!lastPing && !lastLoss) return []
    return [{
      key,
      name: networkName(props.config, key, props.labels),
      lastPing: lastPing?.value,
      lastLoss: lastLoss?.value,
      pingTrace: sparkline(ping),
      lossTrace: sparkline(loss),
    }]
  })
})
</script>

<template>
  <ul v-if="probes.length" class="node-probes" :aria-label="labels.latency + ' · ' + labels.loss">
    <li v-for="probe in probes" :key="probe.key">
      <span class="probe-name">{{ probe.name }}</span>
      <svg v-if="probe.pingTrace || probe.lossTrace" viewBox="0 0 41 14" aria-hidden="true">
        <path :d="probe.pingTrace" class="ping-trace" vector-effect="non-scaling-stroke" />
        <path :d="probe.lossTrace" class="loss-trace" vector-effect="non-scaling-stroke" />
      </svg>
      <span v-if="probe.lastPing !== undefined" :title="labels.latency">
        {{ formatProbeValue(probe.lastPing, ' ms', labels, locale) }}
      </span>
      <span v-if="probe.lastLoss !== undefined" :title="labels.loss">
        {{ formatProbeValue(probe.lastLoss, '%', labels, locale) }}
      </span>
    </li>
  </ul>
</template>

<style scoped>
.node-probes {
  display: flex;
  flex-wrap: wrap;
  gap: .35rem 1rem;
  padding: .48rem 0 0;
  margin: 0;
  list-style: none;
  border-top: 1px dashed var(--border);
  color: var(--muted);
  font: .67rem/1.5 var(--font-mono);
  font-variant-numeric: tabular-nums;
}

li {
  display: inline-flex;
  flex-wrap: wrap;
  gap: .3rem;
  align-items: center;
}

.probe-name {
  font-family: var(--font-body);
  font-weight: 650;
  color: var(--text);
}

svg {
  display: block;
  width: 2rem;
  height: .75rem;
  overflow: visible;
}

path {
  fill: none;
  stroke-width: 1.15;
  stroke-linecap: round;
}

.ping-trace {
  stroke: var(--accent);
}

.loss-trace {
  stroke: var(--series-secondary);
  stroke-dasharray: 2 1;
}
</style>

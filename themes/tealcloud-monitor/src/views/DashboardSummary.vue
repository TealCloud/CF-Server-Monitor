<script setup>
import { computed } from 'vue'
import { ArrowDown, ArrowUp, Banknote, Gauge, HardDrive, Server } from 'lucide-vue-next'
import { getReferenceExchangeRates, normalizeFinanceCurrency } from '../../../../src/frontend/utils/finance.js'
import {
  detectBillingCycle, detectCurrencySymbol, getBillingCycleOption, isEnabledFlag, normalizePrice,
} from '../../../../src/frontend/utils/server.js'
import TrafficDirectionIcon from '../components/TrafficDirectionIcon.vue'
import { byteAmount, formatBytes, formatNumber, isOnline, numeric } from '../metrics.js'

const props = defineProps({
  servers: { type: Array, required: true },
  serverConfig: { type: Function, required: true },
  labels: { type: Object, required: true },
  locale: { type: String, required: true },
  now: { type: Number, required: true },
  ready: Boolean,
})

const exchangeRates = getReferenceExchangeRates()

const topline = computed(() => {
  const totals = { online: 0, down: 0, up: 0, inbound: 0, outbound: 0 }
  for (const server of props.servers) {
    if (isOnline(server, props.now)) {
      totals.online++
      totals.down += numeric(server.net_in_speed) ?? 0
      totals.up += numeric(server.net_out_speed) ?? 0
    }
    totals.inbound += numeric(server.net_rx) ?? 0
    totals.outbound += numeric(server.net_tx) ?? 0
  }
  return totals
})

const nodeStatus = computed(() => {
  const total = props.servers.length
  const online = topline.value.online
  const segmentCount = Math.min(total, 24)
  const onlineSegments = segmentCount ? online / total * segmentCount : 0
  const segments = Array.from({ length: segmentCount }, (_, index) => {
    return 100 * Math.max(0, Math.min(1, onlineSegments - index))
  })
  return { total, online, segments }
})

const metrics = computed(() => [
  {
    key: 'bandwidth', label: props.labels.bandwidth, icon: Gauge, rate: true,
    up: topline.value.up, down: topline.value.down,
    upLabel: props.labels.send, downLabel: props.labels.receive,
  },
  {
    key: 'traffic', label: props.labels.cumulativeTraffic, icon: HardDrive, rate: false,
    up: topline.value.outbound, down: topline.value.inbound,
    upLabel: props.labels.outbound, downLabel: props.labels.inbound,
  },
].map(metric => ({
  ...metric,
  amount: props.ready ? byteAmount(metric.up + metric.down, props.locale, metric.rate) : null,
})))

const assets = computed(() => {
  const { labels, ready, servers } = props
  if (!ready || !servers.length) return { amount: null, caption: labels.assetCalculation }

  const visiblePrices = servers.filter(server => isEnabledFlag(props.serverConfig(server)?.show_price))
  if (!visiblePrices.length) return { amount: null, caption: labels.hiddenPrices }

  let monthlyCost = 0
  let hasPrice = false
  let converted = false
  for (const server of visiblePrices) {
    const rawPrice = normalizePrice(server.price)
    if (!rawPrice) continue
    hasPrice = true
    const price = Number(rawPrice)
    if (price <= 0) continue

    const currency = normalizeFinanceCurrency(server.currency || detectCurrencySymbol(server.price))
    const cycle = getBillingCycleOption(detectBillingCycle(server.price) || server.billing_cycle)
    monthlyCost += price / cycle.months / exchangeRates[currency]
    converted ||= currency !== 'CNY'
  }

  if (!hasPrice) return { amount: null, caption: labels.missingPrices }
  const amount = new Intl.NumberFormat(props.locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(monthlyCost)
  const hint = converted ? labels.monthlyCost + ' · ' + labels.referenceRate : labels.monthlyCost
  return { amount: '￥' + amount, caption: labels.assetCalculation, hint }
})
</script>

<template>
  <div class="dashboard-summary">
    <dl class="summary-panel nodes">
      <dt class="summary-label">
        <span>{{ labels.onlineNodes }}</span><Server :size="18" aria-hidden="true" />
      </dt>
      <dd class="summary-value">
        <strong>{{ ready ? formatNumber(nodeStatus.online, locale, 0) : '—' }}</strong>
        <small v-if="ready">/ {{ formatNumber(nodeStatus.total, locale, 0) }}</small>
      </dd>
      <dd class="node-track" aria-hidden="true">
        <template v-if="ready && nodeStatus.segments.length">
          <span v-for="(segment, index) in nodeStatus.segments" :key="index" :style="{ '--online-fill': segment + '%' }"></span>
        </template>
        <span v-else class="empty-track"></span>
      </dd>
    </dl>

    <dl v-for="metric in metrics" :key="metric.key" class="summary-panel" :class="metric.key">
      <dt class="summary-label">
        <span>{{ metric.label }}</span><component :is="metric.icon" :size="18" aria-hidden="true" />
      </dt>
      <dd class="summary-value">
        <strong>{{ metric.amount?.value ?? '—' }}</strong>
        <small v-if="metric.amount?.unit">{{ metric.amount.unit }}</small>
      </dd>
      <dd v-if="ready" class="summary-directions">
        <span>
          <ArrowUp v-if="metric.rate" :size="14" aria-hidden="true" />
          <TrafficDirectionIcon v-else outbound :size="14" />
          <span class="sr-only">{{ metric.upLabel }}</span>
          {{ formatBytes(metric.up, locale, metric.rate) }}
        </span>
        <span>
          <ArrowDown v-if="metric.rate" :size="14" aria-hidden="true" />
          <TrafficDirectionIcon v-else :size="14" />
          <span class="sr-only">{{ metric.downLabel }}</span>
          {{ formatBytes(metric.down, locale, metric.rate) }}
        </span>
      </dd>
    </dl>

    <dl class="summary-panel assets">
      <dt class="summary-label">
        <span>{{ labels.assets }}</span><Banknote :size="18" aria-hidden="true" />
      </dt>
      <dd class="summary-value"><strong>{{ assets.amount ?? '—' }}</strong></dd>
      <dd class="summary-caption" :title="assets.hint">{{ assets.caption }}</dd>
    </dl>
  </div>
</template>

<style scoped>
.summary-panel {
  --panel-accent: var(--accent);
  --detail-line-height: .9rem;
  display: grid;
  grid-template-rows: auto minmax(2.6rem, 1fr) minmax(var(--detail-line-height), auto);
  gap: .32rem;
  min-width: 0;
  min-height: 7.15rem;
  margin: 0;
  padding: .75rem clamp(.78rem, 1.32vw, 1.2rem);
  border: 1px solid var(--border);
  border-radius: 1rem;
  background:
    radial-gradient(ellipse at 0% 0%, color-mix(in oklab, var(--panel-accent) 7%, transparent), transparent 75%),
    var(--card);
  font-variant-numeric: lining-nums tabular-nums;
}

.nodes { --panel-accent: var(--online); }
.traffic { --panel-accent: var(--series-secondary); }
.assets { --panel-accent: var(--capacity-color); }

.summary-label {
  display: flex;
  font-family: var(--font-ui);
  justify-content: space-between;
  align-items: center;
  gap: .4rem;
  color: var(--muted);
  font-size: var(--overview-label-size);
  font-weight: 700;
  line-height: 1.3;
}

.summary-label svg { flex-shrink: 0; color: var(--panel-accent); }

.summary-value {
  display: flex;
  align-self: center;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 0 .28rem;
  min-width: 0;
  margin: 0;
  line-height: 1.1;
}

.summary-value strong {
  font-size: clamp(1.55rem, 3.4vw, 2.22rem);
  font-weight: 760;
  letter-spacing: -.045em;
}

:is(.bandwidth, .traffic) .summary-value strong { color: var(--panel-accent); }

.summary-value small {
  color: var(--muted);
  font-size: .75rem;
  font-weight: 540;
}

.summary-caption, .summary-directions {
  align-self: center;
  margin: 0;
  color: var(--text);
  font-size: .82rem;
  font-weight: 700;
  line-height: var(--detail-line-height);
}

.summary-directions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .2rem .85rem;
}

.summary-directions > span {
  display: inline-flex;
  align-items: center;
  gap: .2rem;
  white-space: nowrap;
}

.summary-directions svg { flex: none; }
.bandwidth .summary-directions svg { color: var(--panel-accent); }

.node-track {
  --node-bar-height: 6px;
  --online-segment: light-dark(#3a8f67, #54c486);
  --offline-segment: light-dark(#c8433c, #f16f68);
  display: flex;
  align-self: center;
  align-items: center;
  gap: .18rem;
  height: var(--detail-line-height);
  margin: 0;
}

.node-track > span {
  flex: 1 1 0;
  height: var(--node-bar-height);
  border-radius: .17rem;
  background: linear-gradient(90deg,
    var(--online-segment) var(--online-fill), var(--offline-segment) var(--online-fill));
}

.node-track .empty-track { background: var(--track); }

@media (max-width: 35rem) {
  .summary-panel { min-height: 0; padding-block: .6rem; }
}
</style>

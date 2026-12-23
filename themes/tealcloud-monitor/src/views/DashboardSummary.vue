<script setup>
import { computed } from 'vue'
import { ArrowDown, ArrowUp, Banknote, Gauge, HardDrive } from 'lucide-vue-next'
import { normalizeFinanceCurrency } from '../../../../src/frontend/utils/finance.js'
import {
  detectBillingCycle, detectCurrencySymbol, getBillingCycleOption, isEnabledFlag, normalizePrice,
} from '../../../../src/frontend/utils/server.js'
import { byteAmount, formatBytes, formatNumber, isOnline, numeric } from '../metrics.js'

const props = defineProps({
  servers: { type: Array, required: true },
  serverConfig: { type: Function, required: true },
  labels: { type: Object, required: true },
  locale: { type: String, required: true },
  now: { type: Number, required: true },
  ready: Boolean,
})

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

const metrics = computed(() => [
  {
    key: 'bandwidth', label: props.labels.bandwidth, icon: Gauge, rate: true,
    up: topline.value.up, down: topline.value.down,
  },
  {
    key: 'traffic', label: props.labels.cumulativeTraffic, icon: HardDrive, rate: false,
    up: topline.value.outbound, down: topline.value.inbound,
  },
].map(metric => ({
  ...metric,
  amount: props.ready ? byteAmount(metric.up + metric.down, props.locale, metric.rate) : null,
})))

const assets = computed(() => {
  const byCurrency = new Map()
  let visible = false
  let free = false
  for (const server of props.servers) {
    if (!isEnabledFlag(props.serverConfig(server)?.show_price)) continue
    visible = true
    const rawPrice = normalizePrice(server.price)
    if (!rawPrice) continue
    const price = Number(rawPrice)
    if (price <= 0) {
      free = true
      continue
    }
    const currency = normalizeFinanceCurrency(server.currency || detectCurrencySymbol(server.price))
    const months = getBillingCycleOption(detectBillingCycle(server.price) || server.billing_cycle).months
    byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + price / months)
  }

  const amounts = [...byCurrency].map(([currency, value]) => new Intl.NumberFormat(props.locale, {
    style: 'currency',
    currency,
    currencyDisplay: byCurrency.size > 1 ? 'code' : 'symbol',
  }).format(value))

  if (!props.ready || !props.servers.length) return { amounts, caption: props.labels.monthlyCost }
  if (!visible) return { amounts, caption: props.labels.hiddenPrices }
  if (!amounts.length && !free) return { amounts, caption: props.labels.missingPrices }
  return { amounts: amounts.length ? amounts : [props.labels.free], caption: props.labels.monthlyCost }
})

const statuses = computed(() => [
  { key: 'total', label: props.labels.total, number: props.servers.length },
  { key: 'online', label: props.labels.online, number: topline.value.online },
  { key: 'offline', label: props.labels.offline, number: props.servers.length - topline.value.online },
])
</script>

<template>
  <div class="dashboard-summary">
    <dl v-for="metric in metrics" :key="metric.key" class="summary-panel" :class="metric.key">
      <dt class="summary-label"><component :is="metric.icon" :size="17" aria-hidden="true" />{{ metric.label }}</dt>
      <dd class="summary-value">
        <strong>{{ metric.amount?.value ?? '—' }}</strong><small v-if="metric.amount?.unit">{{ metric.amount.unit }}</small>
      </dd>
      <dd v-if="ready" class="summary-directions">
        <span :title="metric.rate ? labels.send : labels.outbound">
          <ArrowUp :size="14" aria-hidden="true" />
          <span class="sr-only">{{ metric.rate ? labels.send : labels.outbound }} </span>
          {{ formatBytes(metric.up, locale, metric.rate) }}
        </span>
        <span :title="metric.rate ? labels.receive : labels.inbound">
          <ArrowDown :size="14" aria-hidden="true" />
          <span class="sr-only">{{ metric.rate ? labels.receive : labels.inbound }} </span>
          {{ formatBytes(metric.down, locale, metric.rate) }}
        </span>
      </dd>
    </dl>

    <dl class="summary-panel assets">
      <dt class="summary-label"><Banknote :size="17" aria-hidden="true" />{{ labels.assets }}</dt>
      <dd class="summary-value" :class="{ 'multi-currency': assets.amounts.length > 1 }">
        <strong v-for="value in assets.amounts.length ? assets.amounts : ['—']" :key="value">{{ value }}</strong>
      </dd>
      <dd class="summary-caption">{{ assets.caption }}</dd>
    </dl>

    <dl class="node-counts" :aria-label="labels.current">
      <div v-for="status in statuses" :key="status.key" :class="status.key">
        <dt><span v-if="status.key !== 'total'" class="status-dot" aria-hidden="true"></span>{{ status.label }}</dt>
        <dd>{{ ready ? formatNumber(status.number, locale, 0) : '—' }}</dd>
      </div>
    </dl>
  </div>
</template>

<style scoped>
.dashboard-summary {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr)) minmax(13.15rem, .83fr);
  gap: .9rem;
  align-items: stretch;
}

.summary-panel {
  --panel-accent: var(--accent);
  min-width: 0;
  display: grid;
  grid-template-rows: auto 1fr auto;
  align-items: center;
  gap: .37rem;
  min-height: 8.55rem;
  margin: 0;
  padding: .8rem clamp(.85rem, 1.42vw, 1.25rem) .86rem;
  border: 1px solid var(--border);
  border-radius: 1rem;
  background:
    radial-gradient(ellipse at 0% 0%, color-mix(in oklab, var(--panel-accent) 7%, transparent), transparent 75%),
    var(--card);
}

.traffic { --panel-accent: var(--series-secondary); }
.assets { --panel-accent: var(--online); }

.summary-label {
  display: flex;
  gap: .44rem;
  align-items: center;
  color: var(--muted);
  font-size: .875rem;
  font-weight: 700;
  line-height: 1.3;
}

.summary-label svg { flex-shrink: 0; color: var(--panel-accent); }

.summary-value, .summary-directions, .summary-caption, .node-counts dd { margin: 0; }

.summary-value {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 0 .4rem;
  font-variant-numeric: lining-nums tabular-nums;
  line-height: 1.14;
}

.summary-value strong {
  font-size: clamp(1.55rem, 3.4vw, 2.22rem);
  font-weight: 760;
  letter-spacing: -.045em;
}

.bandwidth .summary-value { color: var(--accent); }
.summary-value.multi-currency { gap: .15rem .83rem; }
.summary-value.multi-currency strong { font-size: clamp(1.15rem, 2.1vw, 1.45rem); }

.summary-value small, .summary-caption, .summary-directions {
  color: var(--muted);
  font-size: .76rem;
  font-weight: 540;
}

.summary-directions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: .14rem .72rem;
  font-variant-numeric: lining-nums tabular-nums;
}

.summary-directions > span { display: inline-flex; align-items: center; gap: .17rem; }
.summary-directions svg { color: var(--panel-accent); flex-shrink: 0; }

.node-counts {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-items: stretch;
  align-self: end;
  margin: 0;
  padding-block: .65rem .35rem;
  font-variant-numeric: lining-nums tabular-nums;
}

.node-counts > div {
  padding-inline: .56rem;
  border-left: 1px solid var(--border);
}

.node-counts > div:first-child { border-left: 0; }
.node-counts dt {
  display: flex;
  align-items: center;
  gap: .29rem;
  color: var(--muted);
  font-size: .74rem;
  font-weight: 650;
  line-height: 1.3;
}
.node-counts dd { font-size: 1.78rem; font-weight: 750; line-height: 1.22; }
.node-counts .online dd { color: var(--online); }
.status-dot {
  width: .42rem;
  height: .42rem;
  flex: 0 0 .42rem;
  border-radius: 50%;
  background: var(--online);
}
.offline .status-dot { background: var(--offline); }

@media (max-width: 65rem) {
  .dashboard-summary { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .node-counts { grid-column: 1 / -1; width: min(100%, 22rem); }
  .node-counts > div:first-child { padding-left: 0; }
}

@media (max-width: 37rem) {
  .dashboard-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .65rem; }
  .summary-panel { min-height: 7.35rem; padding: .66rem .73rem; }
  .summary-directions { column-gap: .48rem; }
  .node-counts { grid-column: auto; align-self: center; }
  .node-counts > div { padding-inline: .33rem; }
  .node-counts dt { font-size: .68rem; }
  .node-counts dd { font-size: 1.45rem; }
}
</style>

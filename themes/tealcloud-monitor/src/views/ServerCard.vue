<script setup>
import { computed } from 'vue'
import {
  ArrowDown, ArrowUp, ArrowUpRight, CalendarDays, CircleDollarSign, Clock3, Cpu, Database, Gauge, HardDrive, MemoryStick,
} from 'lucide-vue-next'
import { formatBillingPrice, formatSystemOs, isEnabledFlag } from '../../../../src/frontend/utils/server.js'
import { GB, getTrafficUsageBytes, normalizeTrafficLimitGb } from '../../../../src/utils/traffic.js'
import {
  byteAmount, flagUrl, formatBytes, formatNumber, formatUptime, isOnline, loadAverages,
  megabytes, numeric, osIconUrl, percentage, timestamp,
} from '../metrics.js'
import NodeLatency from '../components/metrics/NodeLatency.vue'
import TrafficDirectionIcon from '../components/TrafficDirectionIcon.vue'
import { nodeNameFont } from '../fonts/node-name-font.js'

const props = defineProps({
  server: { type: Object, required: true },
  config: { type: Object, default: null },
  labels: { type: Object, required: true },
  locale: { type: String, required: true },
  now: { type: Number, required: true },
})

const online = computed(() => isOnline(props.server, props.now))
const flag = computed(() => flagUrl(props.server))
const osIcon = computed(() => osIconUrl(props.server))
const operatingSystem = computed(() => props.server.os || props.server.system)
const operatingSystemLabel = computed(() => formatSystemOs(operatingSystem.value))
const tags = computed(() => String(props.server.tags || '').split(',').map(tag => tag.trim()).filter(Boolean))
const serverRoute = computed(() => ({
  name: 'server',
  params: { id: props.server.id },
  query: props.server.apiIndex > 0 ? { source: props.server.apiIndex } : {},
}))

function usage(used, total) {
  if (numeric(used) == null && numeric(total) == null) return '—'
  return formatBytes(megabytes(used), props.locale) + ' / ' + formatBytes(megabytes(total), props.locale)
}

function percentLabel(value) {
  return value == null ? '—' : formatNumber(value, props.locale, 2) + '%'
}

const meters = computed(() => {
  const { server, labels, locale } = props
  const cpu = percentage(server.cpu)
  const memory = percentage(server.ram_used, server.ram_total)
  const disk = percentage(server.disk_used, server.disk_total)
  const cores = numeric(server.cpu_cores)
  const load = loadAverages(server.load_avg)
  const firstLoad = load[0]
  return [
    {
      id: 'cpu', label: 'CPU', icon: Cpu, value: cpu, text: percentLabel(cpu),
      detail: cores > 0 ? formatNumber(cores, locale, 0) + ' ' + labels.cores : '—',
    },
    {
      id: 'memory', label: labels.memory, icon: MemoryStick, value: memory, text: percentLabel(memory),
      detail: usage(server.ram_used, server.ram_total),
    },
    {
      id: 'disk', label: labels.storage, icon: HardDrive, value: disk, text: percentLabel(disk),
      detail: usage(server.disk_used, server.disk_total),
    },
    {
      id: 'load', label: labels.load, icon: Gauge, value: percentage(firstLoad, cores),
      text: formatNumber(firstLoad, locale, 2),
      detail: firstLoad == null ? '—' : load.map(value => formatNumber(value, locale, 2)).join(' / '),
    },
  ]
})

const directions = computed(() => [
  {
    key: 'upload', icon: ArrowUp, label: props.labels.send, totalLabel: props.labels.outbound,
    rate: props.server.net_out_speed, total: props.server.net_tx,
  },
  {
    key: 'download', icon: ArrowDown, label: props.labels.receive, totalLabel: props.labels.inbound,
    rate: props.server.net_in_speed, total: props.server.net_rx,
  },
].map(direction => ({
  ...direction,
  speed: online.value ? byteAmount(direction.rate, props.locale, true) : null,
})))

const monthly = computed(() => {
  if (!isEnabledFlag(props.config?.show_tf)) return null
  const { net_rx_monthly: rx, net_tx_monthly: tx, traffic_limit, traffic_calc_type } = props.server
  const limit = normalizeTrafficLimitGb(traffic_limit) * GB
  const used = numeric(rx) == null && numeric(tx) == null ? null : getTrafficUsageBytes(rx, tx, traffic_calc_type)
  return {
    limit,
    used,
    remaining: limit && used != null ? Math.max(0, limit - used) : null,
    percent: percentage(used, limit),
  }
})

const uptime = computed(() => formatUptime(props.server, props.now, props.locale))

const expiry = computed(() => {
  if (!isEnabledFlag(props.config?.show_expire)) return null
  const value = timestamp(props.server.expire_date)
  if (value == null) return null
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return null
  return {
    date: date.toISOString().slice(0, 10),
    label: new Intl.DateTimeFormat(props.locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(date),
    expired: value < props.now,
  }
})

const price = computed(() => isEnabledFlag(props.config?.show_price) ? formatBillingPrice(props.server, props.locale) : '')
</script>

<template>
  <article class="server-card" :aria-label="server.name || labels.server">
    <header class="card-header">
      <div class="card-heading">
        <img v-if="flag" :key="flag" class="flag" :src="flag" :alt="server.region" width="21" height="15" @error="$event.currentTarget.hidden = true" />
        <h2>
          <RouterLink :to="serverRoute" :title="labels.detail" :class="nodeNameFont(server.name || labels.server)">
            {{ server.name || labels.server }}<ArrowUpRight :size="14" aria-hidden="true" />
          </RouterLink>
        </h2>
        <span class="card-status" :class="{ online }">
          <span aria-hidden="true"></span>{{ online ? labels.online : labels.offline }}
        </span>
      </div>
      <div class="server-meta">
        <span v-if="isEnabledFlag(server.ip_v4)" class="chip protocol">IPv4</span>
        <span v-if="isEnabledFlag(server.ip_v6)" class="chip protocol">IPv6</span>
        <span v-for="(tag, index) in tags" :key="index" class="chip">{{ tag }}</span>
        <span v-if="operatingSystem" class="os" :title="operatingSystem">
          <img :key="osIcon" :src="osIcon" alt="" width="15" height="15" @error="$event.currentTarget.hidden = true" />
          <span>{{ operatingSystemLabel }}</span>
        </span>
      </div>
    </header>

    <div class="card-content">
      <dl class="resource-grid">
        <div v-for="meter in meters" :key="meter.id" class="resource" :class="meter.id">
          <dt><component :is="meter.icon" :size="16" aria-hidden="true" />{{ meter.label }}</dt>
          <dd class="resource-value">{{ meter.text }}</dd>
          <dd class="resource-detail">{{ meter.detail }}</dd>
          <dd class="meter" aria-hidden="true">
            <span :style="{ width: (meter.value ?? 0) + '%' }"></span>
          </dd>
        </div>
      </dl>

      <div class="transfer-grid">
        <dl v-for="direction in directions" :key="direction.key" class="transfer">
          <div class="transfer-rate">
            <dt><component :is="direction.icon" :size="16" aria-hidden="true" />{{ direction.label }}</dt>
            <dd><strong>{{ direction.speed?.value ?? '—' }}</strong><small v-if="direction.speed">{{ direction.speed.unit }}</small></dd>
          </div>
          <div class="transfer-total">
            <dt><TrafficDirectionIcon :outbound="direction.key === 'upload'" />{{ direction.totalLabel }}</dt>
            <dd>{{ formatBytes(direction.total, locale) }}</dd>
          </div>
        </dl>
      </div>

      <dl v-if="monthly" class="quota">
        <dt><Database :size="16" aria-hidden="true" />{{ monthly.limit ? labels.remainingTraffic : labels.traffic }}</dt>
        <dd class="quota-value">{{ formatBytes(monthly.limit ? monthly.remaining : monthly.used, locale) }}</dd>
        <dd class="quota-detail" :title="labels.traffic">
          <template v-if="monthly.limit">{{ formatBytes(monthly.used, locale) }} / {{ formatBytes(monthly.limit, locale) }}</template>
          <template v-else>{{ labels.unlimitedTraffic }}</template>
        </dd>
        <dd class="meter" :class="{ 'meter--unlimited': !monthly.limit }" aria-hidden="true">
          <span v-if="monthly.limit" :style="{ width: (monthly.percent ?? 0) + '%' }"></span>
        </dd>
      </dl>

      <NodeLatency :server="server" :config="config" :labels="labels" :locale="locale" />
    </div>

    <dl v-if="uptime || expiry || price" class="card-footer">
      <div v-if="uptime" class="uptime">
        <dt><Clock3 :size="15" aria-hidden="true" />{{ labels.uptime }}</dt>
        <dd>{{ uptime }}</dd>
      </div>
      <div v-if="expiry" class="expiry">
        <dt><CalendarDays :size="15" aria-hidden="true" />{{ labels.expiry }}</dt>
        <dd :class="{ expired: expiry.expired }"><time :datetime="expiry.date">{{ expiry.label }}</time></dd>
      </div>
      <div v-if="price" class="price">
        <dt><CircleDollarSign :size="15" aria-hidden="true" />{{ labels.price }}</dt>
        <dd>{{ price }}</dd>
      </div>
    </dl>
  </article>
</template>

<style scoped>
.server-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: subgrid;
  grid-row: 1 / -1;
  row-gap: 0;
  min-width: 0;
  padding: clamp(.9rem, 1.5vw, 1.26rem);
  border: 1px solid var(--border);
  border-radius: 1rem;
  background: var(--card);
  font-variant-numeric: lining-nums tabular-nums;
}

.card-header, .card-content, .card-footer { grid-column: 1; }
.card-header { grid-row: 1; }
.card-content { grid-row: 2; container-type: inline-size; min-width: 0; }

.card-heading {
  display: flex;
  align-items: center;
  gap: .53rem;
}

.card-heading h2 { flex: 1; min-width: 0; margin: 0; font-size: 1.19rem; line-height: 1.36; }
.card-heading a {
  border-radius: .2rem;
  color: var(--text);
  font-weight: 760;
  text-decoration: none;
}
.card-heading a:hover, .card-heading a:focus-visible { color: var(--accent); }
.card-heading a svg { margin-left: .22rem; vertical-align: -.08em; color: var(--muted); }
.flag { flex-shrink: 0; border-radius: .2rem; object-fit: cover; }

.card-status {
  display: inline-flex;
  align-items: center;
  gap: .35rem;
  max-width: 35%;
  color: var(--offline);
  font-size: .72rem;
  font-weight: 680;
  line-height: 1.2;
}

.card-status > span {
  width: .44rem;
  height: .44rem;
  flex-shrink: 0;
  border-radius: 50%;
  background: currentColor;
}

.card-status.online { color: var(--online); }

.server-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .34rem;
  min-width: 0;
  margin-top: .55rem;
  color: var(--muted);
  font-size: .72rem;
  line-height: 1.45;
}

.server-meta:empty { display: none; }

.chip {
  padding: .09rem .43rem;
  border: 1px solid color-mix(in oklab, var(--border) 65%, transparent);
  border-radius: .36rem;
  background: var(--surface-muted);
  font-weight: 620;
}

.chip.protocol {
  color: var(--online);
  border-color: color-mix(in oklab, var(--online) 18%, transparent);
  background: color-mix(in oklab, var(--online) 6%, var(--card));
}

.os {
  display: inline-flex;
  flex: 1 1 5.5rem;
  align-items: center;
  justify-content: flex-end;
  gap: .3rem;
  min-width: 0;
}
.os span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.os img { flex-shrink: 0; }

.resource-grid, .transfer-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: .95rem;
  margin: 1.02rem 0 0;
}

.resource, .transfer {
  display: grid;
  grid-template-rows: subgrid;
  min-width: 0;
}

.resource, .quota, .transfer-total {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  column-gap: .35rem;
}

.resource, .quota, .transfer-rate, .transfer-total {
  align-items: baseline;
  line-height: 1.35;
}
.resource { grid-row: span 3; --meter-color: var(--accent); }
.resource:nth-child(-n + 2) { padding-bottom: .9rem; }
.resource.memory { --meter-color: var(--series-secondary); }
.resource.disk { --meter-color: var(--capacity-color); }
.resource.load { --meter-color: var(--online); }

dt, .transfer-rate small { color: var(--muted); font-size: .77rem; }
dt { font-family: var(--font-ui); font-weight: 610; }
dd { margin: 0; }

dt svg { margin-inline-end: .33rem; vertical-align: -.22em; }
.resource-value, .quota-value, .transfer dd { text-align: right; }
.resource-value { font-size: .98rem; font-weight: 740; }
.resource-detail, .quota-detail { grid-column: 1 / -1; color: var(--muted); font-size: .76rem; line-height: 1.4; }
.resource-detail { margin-top: .23rem; }

.meter {
  grid-column: 1 / -1;
  height: .375rem;
  margin-top: .38rem;
  overflow: hidden;
  border-radius: 999px;
  background: var(--track);
}

.meter > span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--meter-color);
}

.transfer-grid, .quota, .card-footer {
  margin: .92rem 0 0;
  padding-top: .78rem;
  border-top: 1px solid var(--border);
}

.transfer { grid-row: span 2; margin: 0; }
.transfer-rate {
  display: flex;
  flex-wrap: wrap;
  column-gap: .2rem;
  color: var(--accent);
}

.resource dt svg, .transfer dt svg { margin-inline-end: .16rem; }
.transfer-rate svg { color: var(--accent); }
.transfer-rate dd { margin-inline-start: auto; white-space: nowrap; }
.transfer-rate small { display: inline-block; margin-inline-start: .16rem; }
.transfer-rate strong {
  font-size: clamp(.9rem, calc(13cqi - 1.25rem), 1.3rem);
  font-weight: 760;
  letter-spacing: -.035em;
}
.transfer-total { margin-top: .32rem; color: var(--muted); font-size: .72rem; }

.quota { --meter-color: var(--online); }
.quota-value { font-size: .88rem; font-weight: 730; }
.quota-detail { margin-top: .22rem; text-align: right; }
.meter--unlimited { background: #7725CF; }

.card-footer {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  grid-template-rows: subgrid;
  grid-row: 3 / -1;
  gap: .25rem .34rem;
  font-size: .74rem;
  line-height: 1.35;
}
.card-footer > div {
  display: grid;
  grid-template-rows: subgrid;
  grid-row: 1 / -1;
  align-items: baseline;
  min-width: 0;
}
.uptime { grid-column: 1; }
.expiry { grid-column: 2; }
.price { grid-column: 3; }
.card-footer dd { font-weight: 640; }
.card-footer .expired { color: var(--offline); }

@container (max-width: 17rem) {
  .transfer-grid { column-gap: .55rem; }
  .transfer-rate svg { inline-size: 14px; block-size: 14px; }
}

@container (max-width: 15.25rem) {
  .resource-grid { column-gap: .7rem; }
  .transfer-grid { grid-template-columns: minmax(0, 1fr); }
  .transfer + .transfer { margin-top: .55rem; }
  dt svg { margin-inline-end: .24rem; }
}
</style>

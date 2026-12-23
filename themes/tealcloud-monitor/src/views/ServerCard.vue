<script setup>
import { computed } from 'vue'
import {
  ArrowDown, ArrowUp, ArrowUpRight, CalendarDays, Clock3, Cpu, Database, Gauge, HardDrive, MemoryStick,
} from 'lucide-vue-next'
import { formatBillingPrice, isEnabledFlag } from '../../../../src/frontend/utils/server.js'
import { GB, getTrafficUsageBytes, normalizeTrafficLimitGb } from '../../../../src/utils/traffic.js'
import {
  byteAmount, flagUrl, formatBytes, formatNumber, isOnline, megabytes, numeric, osIconUrl,
  percentage, serverTimestamp, timestamp,
} from '../metrics.js'
import NodeLatency from '../components/metrics/NodeLatency.vue'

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
  const load = String(server.load_avg ?? '').trim().split(/[\s,]+/).slice(0, 3).map(numeric)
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
  if (!limit && used == null) return null
  return {
    limit,
    used,
    remaining: limit && used != null ? Math.max(0, limit - used) : null,
    percent: percentage(used, limit),
  }
})

const uptime = computed(() => {
  const boot = timestamp(props.server.boot_time)
  const measuredAt = online.value ? props.now : serverTimestamp(props.server)
  if (boot == null || measuredAt == null || measuredAt < boot) return ''
  const minutes = Math.floor((measuredAt - boot) / 60_000)
  const { value, unit } = minutes >= 1440
    ? { value: Math.floor(minutes / 1440), unit: 'day' }
    : minutes >= 60
      ? { value: Math.floor(minutes / 60), unit: 'hour' }
      : { value: minutes, unit: 'minute' }
  return new Intl.NumberFormat(props.locale, { style: 'unit', unit, unitDisplay: 'short' }).format(value)
})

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
        <img v-if="flag" :key="flag" class="flag" :src="flag" :alt="server.region" width="21" height="15" loading="lazy" @error="$event.currentTarget.hidden = true" />
        <h2>
          <RouterLink :to="serverRoute" :title="labels.detail">
            {{ server.name || labels.server }}<ArrowUpRight :size="14" aria-hidden="true" />
          </RouterLink>
        </h2>
        <span class="card-status" :class="{ online }">
          <span aria-hidden="true"></span>{{ online ? labels.online : labels.offline }}
        </span>
      </div>
      <div class="server-meta">
        <span class="chip">{{ server.server_group || labels.defaultGroup }}</span>
        <span v-if="isEnabledFlag(server.ip_v4)" class="chip protocol">IPv4</span>
        <span v-if="isEnabledFlag(server.ip_v6)" class="chip protocol">IPv6</span>
        <span v-for="(tag, index) in tags" :key="index" class="chip">{{ tag }}</span>
        <span v-if="operatingSystem" class="os" :title="operatingSystem">
          <img :key="osIcon" :src="osIcon" alt="" width="15" height="15" loading="lazy" @error="$event.currentTarget.hidden = true" />
          <span>{{ operatingSystem }}</span>
        </span>
      </div>
    </header>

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
      <dl v-for="direction in directions" :key="direction.key" class="transfer" :class="direction.key">
        <div class="transfer-rate">
          <dt><component :is="direction.icon" :size="17" aria-hidden="true" />{{ direction.label }}</dt>
          <dd><strong>{{ direction.speed?.value ?? '—' }}</strong><small v-if="direction.speed">{{ direction.speed.unit }}</small></dd>
        </div>
        <div class="transfer-total">
          <dt>{{ direction.totalLabel }}</dt>
          <dd>{{ formatBytes(direction.total, locale) }}</dd>
        </div>
      </dl>
    </div>

    <dl v-if="monthly" class="quota">
      <dt><Database :size="16" aria-hidden="true" />{{ monthly.limit ? labels.remainingTraffic : labels.traffic }}</dt>
      <dd class="quota-value">{{ formatBytes(monthly.limit ? monthly.remaining : monthly.used, locale) }}</dd>
      <dd v-if="monthly.limit" class="quota-detail" :title="labels.traffic">
        {{ formatBytes(monthly.used, locale) }} / {{ formatBytes(monthly.limit, locale) }}
      </dd>
      <dd v-if="monthly.limit" class="meter" aria-hidden="true">
        <span :style="{ width: (monthly.percent ?? 0) + '%' }"></span>
      </dd>
    </dl>

    <NodeLatency :server="server" :config="config" :labels="labels" :locale="locale" />

    <dl v-if="uptime || expiry || price" class="card-footer">
      <div v-if="uptime">
        <dt><Clock3 :size="15" aria-hidden="true" />{{ labels.uptime }}</dt>
        <dd>{{ uptime }}</dd>
      </div>
      <div v-if="expiry">
        <dt><CalendarDays :size="15" aria-hidden="true" />{{ labels.expiry }}</dt>
        <dd :class="{ expired: expiry.expired }"><time :datetime="expiry.date">{{ expiry.label }}</time></dd>
      </div>
      <div v-if="price">
        <dt>{{ labels.price }}</dt>
        <dd>{{ price }}</dd>
      </div>
    </dl>
  </article>
</template>

<style scoped>
.server-card {
  min-width: 0;
  padding: clamp(.9rem, 1.5vw, 1.26rem);
  border: 1px solid var(--border);
  border-radius: 1rem;
  background: var(--card);
  font-variant-numeric: lining-nums tabular-nums;
}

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

.os { display: inline-flex; gap: .3rem; align-items: center; min-width: 0; margin-left: auto; }
.os span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.os img { flex-shrink: 0; }

.resource-grid, .transfer-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: .9rem .95rem;
  margin: 1.02rem 0 0;
}

.resource, .transfer { min-width: 0; }
.resource, .quota {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  column-gap: .35rem;
  align-items: baseline;
  line-height: 1.35;
}
.resource { --meter-color: var(--accent); }
.resource.memory { --meter-color: var(--series-secondary); }
.resource.disk { --meter-color: var(--capacity-color); }
.resource.load { --meter-color: var(--online); }

.transfer-rate, .transfer-total {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: .24rem .5rem;
  line-height: 1.35;
}

dt { color: var(--muted); font-size: .77rem; font-weight: 610; }
dd { margin: 0; }

.resource dt, .transfer-rate dt, .quota dt, .card-footer dt {
  display: inline-flex;
  gap: .33rem;
  align-items: center;
}

dt svg { flex-shrink: 0; }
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

.transfer { margin: 0; }
.transfer-rate {
  flex-wrap: wrap;
  color: var(--accent);
}

.transfer-rate svg { color: var(--series-secondary); }
.download .transfer-rate svg { color: var(--online); }
.transfer-rate dd { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 .21rem; }
.transfer-rate strong { font-size: 1.3rem; font-weight: 760; letter-spacing: -.035em; }
.transfer-rate small, .transfer-total { color: var(--muted); font-size: .72rem; }
.transfer-total { flex-wrap: wrap; margin-top: .32rem; }
.transfer-total dt { font-size: inherit; }

.quota { --meter-color: var(--online); }
.quota-value { font-size: .88rem; font-weight: 730; }
.quota-detail { margin-top: .22rem; text-align: right; }

.card-footer {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  flex-wrap: wrap;
  gap: .25rem .5rem;
  font-size: .74rem;
}
.card-footer > div { display: inline-flex; gap: .33rem; align-items: baseline; }
.card-footer dd { font-weight: 640; }
.card-footer .expired { color: var(--offline); }

@media (max-width: 25rem) {
  .resource-grid, .transfer-grid { column-gap: .7rem; }
  .resource dt, .transfer-rate dt, .quota dt { gap: .24rem; }
  .transfer-rate strong { font-size: 1.16rem; }
}
</style>

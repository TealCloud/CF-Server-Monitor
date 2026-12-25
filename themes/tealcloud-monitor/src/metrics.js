import { onScopeDispose, ref, watch } from 'vue'

export const periods = [0.167, 0.5, 1, 6, 12, 24, 48, 96, 168]
export const onlineWindow = 5 * 60 * 1000

const byteUnits = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB']
const formatters = new Map()
const operatingSystemIcons = [
  [/alma/i, 'os-alma.svg'],
  [/alpine/i, 'os-alpine.webp'],
  [/cent\s?os/i, 'os-centos.svg'],
  [/ubuntu|elementary/i, 'os-ubuntu.svg'],
  [/debian/i, 'os-debian.svg'],
  [/mac\s?os|darwin|os x/i, 'os-macos.svg'],
  [/windows|win32|win64|win1[01]/i, 'os-windows.svg'],
  [/\barch(?:linux)?\b/i, 'os-arch.svg'],
  [/kali/i, 'os-kail.svg'],
  [/istore/i, 'os-istore.png'],
  [/open.?wrt|immortal/i, 'os-openwrt.svg'],
  [/nixos|nix os/i, 'os-nix.svg'],
  [/rocky/i, 'os-rocky.svg'],
  [/fedora/i, 'os-fedora.svg'],
  [/suse/i, 'os-openSUSE.svg'],
  [/gentoo/i, 'os-gentoo.svg'],
  [/red\s?hat|rhel/i, 'os-redhat.svg'],
  [/\bmint\b/i, 'os-mint.svg'],
  [/manjaro/i, 'os-manjaro-.svg'],
  [/armbian/i, 'os-armbian.png'],
  [/synology|\bdsm\b/i, 'os-synology.ico'],
  [/proxmox/i, 'os-proxmox.ico'],
  [/alibaba|aliyun|alinux|anolis|阿里|龙蜥/i, 'os-alibaba.svg'],
  [/opencloud/i, 'os-opencloud.svg'],
  [/oracle/i, 'os-oracle.svg'],
]

export function numeric(value) {
  if (value == null || typeof value === 'boolean' || typeof value === 'object') return null
  if (typeof value === 'string' && !value.trim()) return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

export function formatNumber(value, locale = 'en', digits = 1) {
  const number = numeric(value)
  if (number == null) return '—'
  const key = locale + ':' + digits
  if (!formatters.has(key)) {
    formatters.set(key, new Intl.NumberFormat(locale || 'en', { maximumFractionDigits: digits }))
  }
  return formatters.get(key).format(number)
}

export function byteAmount(value, locale = 'en', perSecond = false) {
  const bytes = numeric(value)
  if (bytes == null || bytes < 0) return null
  let amount = bytes
  let unit = 0
  while (amount >= 1024 && unit < byteUnits.length - 1) {
    amount /= 1024
    unit += 1
  }
  return { value: formatNumber(amount, locale), unit: byteUnits[unit] + (perSecond ? '/s' : '') }
}

export function formatBytes(value, locale = 'en', perSecond = false) {
  const amount = byteAmount(value, locale, perSecond)
  return amount ? amount.value + ' ' + amount.unit : '—'
}

export function megabytes(value) {
  const size = numeric(value)
  return size == null ? null : size * 1024 ** 2
}

export function percentage(used, total = 100) {
  const count = numeric(used)
  const capacity = numeric(total)
  return count == null || capacity == null || capacity <= 0 ? null : Math.max(0, Math.min(100, count / capacity * 100))
}

export function formatPercent(value, locale) {
  return numeric(value) == null ? '—' : formatNumber(value, locale) + '%'
}

export function timestamp(value) {
  if (value == null || value === '') return null
  const number = numeric(value)
  if (number != null) return number > 0 ? (number < 1e11 ? number * 1000 : number) : null
  if (typeof value !== 'string') return null
  const utcSqlDate = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?:\.\d+)?$/
  const parsed = Date.parse(utcSqlDate.test(value) ? value.replace(' ', 'T') + 'Z' : value)
  return Number.isFinite(parsed) ? parsed : null
}

export function serverTimestamp(server) {
  return timestamp(server?.last_updated ?? server?.ts)
}

export function isOnline(server, now = Date.now()) {
  const updated = serverTimestamp(server)
  return updated != null && now - updated < onlineWindow
}

export function loadAverages(value) {
  return String(value ?? '').trim().split(/[\s,]+/).slice(0, 3).map(numeric)
}

export function formatUptime(server, now, locale) {
  const boot = timestamp(server?.boot_time)
  const measuredAt = isOnline(server, now) ? now : serverTimestamp(server)
  if (boot == null || measuredAt == null || measuredAt < boot) return ''
  const minutes = Math.floor((measuredAt - boot) / 60_000)
  const { value, unit } = minutes >= 1440
    ? { value: Math.floor(minutes / 1440), unit: 'day' }
    : minutes >= 60
      ? { value: Math.floor(minutes / 60), unit: 'hour' }
      : { value: minutes, unit: 'minute' }
  return new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'short' }).format(value)
}

export function useStatusClock(getServers) {
  const now = ref(Date.now())
  let expiryTimer

  function refresh(timestamps) {
    clearTimeout(expiryTimer)
    now.value = Date.now()
    const nextExpiry = timestamps.reduce((earliest, updated) => {
      if (updated == null) return earliest
      const expires = updated + onlineWindow
      return expires > now.value ? Math.min(earliest, expires) : earliest
    }, Infinity)
    if (Number.isFinite(nextExpiry)) {
      expiryTimer = setTimeout(() => refresh(timestamps), Math.min(nextExpiry - now.value, 2 ** 31 - 1))
    }
  }

  watch(() => getServers().map(serverTimestamp), refresh, { immediate: true })
  onScopeDispose(() => clearTimeout(expiryTimer))
  return now
}

export function assetOrigin(index = 0) {
  const bases = document.querySelector('meta[name="apiBase"]')?.content?.split(',') || []
  try {
    return new URL(bases[index]?.trim() || window.location.origin, window.location.origin).origin
  } catch {
    return window.location.origin
  }
}

export function flagUrl(server) {
  const region = String(server?.region || '').trim().toLowerCase()
  if (!/^[a-z]{2}$/.test(region) || region === 'xx') return ''
  return assetOrigin(server?.apiIndex) + '/flags/' + region + '.svg'
}

export function osIconUrl(server) {
  const name = server?.os || server?.system
  if (!name) return ''
  const icon = operatingSystemIcons.find(([pattern]) => pattern.test(name))?.[1] || 'os-unknown.svg'
  return assetOrigin(server?.apiIndex) + '/os-icons/' + icon
}

export function parseGpuInfo(value) {
  if (Array.isArray(value)) return value
  if (typeof value !== 'string' || !value.trim().startsWith('[')) return []
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export const networkKeys = ['ct', 'cu', 'cm', 'bd', '1', '2', '3', '4']

export function networkName(config, key, names) {
  if (key === 'ct') return config?.custom_ct_name || names.ct
  if (key === 'cu') return config?.custom_cu_name || names.cu
  if (key === 'cm') return config?.custom_cm_name || names.cm
  if (key === 'bd') return config?.custom_bd_name || 'BGP'
  return config?.['node_' + key + '_name'] || 'Node ' + key
}

export function historyNetworkValue(row, kind, key) {
  const value = key.length === 1 ? row[kind + '_node_' + key] : row[kind + '_' + key]
  return value === undefined ? row[kind + '_' + key] : value
}

export function probeReported(value) {
  return value !== undefined && value !== false && value !== 'false'
}

export function metricPoints(rows, getValue) {
  return rows.flatMap(row => {
    if (!row || typeof row !== 'object') return []
    const time = timestamp(row.timestamp ?? row.ts ?? row.time)
    const raw = getValue(row)
    if (time == null || !probeReported(raw)) return []
    return [{ time, value: numeric(raw) }]
  }).sort((a, b) => a.time - b.time)
}

export function formatProbeValue(value, unit, labels, locale) {
  if (value === null) return labels.timeout
  const number = numeric(value)
  return number == null ? '—' : formatNumber(number, locale) + unit
}

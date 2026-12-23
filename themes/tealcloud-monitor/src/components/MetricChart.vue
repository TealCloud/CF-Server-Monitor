<script setup>
import { computed, ref } from 'vue'
import { formatNumber } from '../metrics.js'

const props = defineProps({
  title: { type: String, required: true },
  series: { type: Array, required: true },
  locale: { type: String, default: 'en' },
  emptyText: { type: String, required: true },
  timeoutText: { type: String, required: true },
  formatValue: { type: Function, default: null },
  maximum: { type: Number, default: null },
})

const width = 520
const height = 138
const padding = 5
const cursor = ref(null)
const plotted = computed(() => props.series.filter(item => item.points.length))
const allTimes = computed(() => [...new Set(plotted.value.flatMap(item => item.points.map(point => point.time)))].sort((a, b) => a - b))
const start = computed(() => allTimes.value[0] || 0)
const end = computed(() => allTimes.value.at(-1) || start.value)
const span = computed(() => end.value - start.value)
const ceiling = computed(() => {
  if (props.maximum != null) return props.maximum
  const peak = plotted.value.reduce((highest, item) => item.points.reduce((max, point) => Math.max(max, point.value ?? 0), highest), 0)
  if (peak <= 0) return 1
  const scale = 10 ** Math.floor(Math.log10(peak))
  const step = [1, 2, 2.5, 5, 10].find(number => number * scale >= peak) || 10
  return step * scale
})

const grid = computed(() => [ceiling.value, ceiling.value / 2, 0])
const timeFormat = computed(() => new Intl.DateTimeFormat(props.locale, span.value > 24 * 3600 * 1000
  ? { month: 'short', day: 'numeric' }
  : { hour: '2-digit', minute: '2-digit' }))
const format = value => props.formatValue ? props.formatValue(value) : formatNumber(value, props.locale)
const x = time => span.value ? padding + (time - start.value) / span.value * (width - padding * 2) : width / 2
const y = value => height - padding - Math.min(1, Math.max(0, value / ceiling.value)) * (height - padding * 2)

function line(points) {
  let trace = ''
  let segment = false
  for (const point of points) {
    if (point.value === null) {
      segment = false
    } else {
      trace += (segment ? 'L' : 'M') + x(point.time).toFixed(2) + ',' + y(point.value).toFixed(2)
      segment = true
    }
  }
  return trace
}

function closest(points, time) {
  return points.reduce((best, point) => !best || Math.abs(point.time - time) < Math.abs(best.time - time) ? point : best, null)
}

function inspect(event) {
  const bounds = event.currentTarget.getBoundingClientRect()
  const ratio = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width))
  const time = start.value + span.value * ratio
  cursor.value = allTimes.value.reduce((best, next) =>
    best == null || Math.abs(next - time) < Math.abs(best - time) ? next : best,
  null)
}

function seek(direction) {
  const times = allTimes.value
  const current = cursor.value == null ? times.length - 1 : times.indexOf(cursor.value)
  cursor.value = times[Math.min(times.length - 1, Math.max(0, current + direction))] ?? null
}

function activePoint(item) {
  return cursor.value == null ? item.points.at(-1) : closest(item.points, cursor.value)
}
</script>

<template>
  <article class="metric-chart">
    <h3>{{ title }}</h3>
    <template v-if="allTimes.length">
      <ul class="legend" aria-label="series">
        <li v-for="(item, index) in plotted" :key="index">
          <span class="swatch" :style="{ '--swatch': item.color }" aria-hidden="true"></span>
          <span>{{ item.label }}</span>
          <strong>{{ activePoint(item)?.value == null ? timeoutText : format(activePoint(item).value) }}</strong>
        </li>
      </ul>
      <div class="plot-layout">
        <div class="axis" aria-hidden="true">
          <span v-for="mark in grid" :key="mark">{{ format(mark) }}</span>
        </div>
        <svg
          :viewBox="'0 0 ' + width + ' ' + height"
          preserveAspectRatio="none"
          role="img"
          :aria-label="title"
          tabindex="0"
          @pointermove="inspect"
          @pointerleave="cursor = null"
          @keydown.left.prevent="seek(-1)"
          @keydown.right.prevent="seek(1)"
          @blur="cursor = null"
        >
          <line v-for="mark in grid" :key="mark" class="grid-line" x1="0" :x2="width" :y1="y(mark)" :y2="y(mark)" vector-effect="non-scaling-stroke" />
          <g v-for="(item, index) in plotted" :key="index" :style="{ color: item.color }">
            <path class="trace" :d="line(item.points)" vector-effect="non-scaling-stroke" />
            <circle v-if="activePoint(item)?.value != null" :cx="x(activePoint(item).time)" :cy="y(activePoint(item).value)" r="3" />
          </g>
          <line v-if="cursor != null" class="cursor" :x1="x(cursor)" :x2="x(cursor)" y1="0" :y2="height" vector-effect="non-scaling-stroke" />
        </svg>
      </div>
      <div class="time-axis" aria-hidden="true">
        <span>{{ timeFormat.format(start) }}</span>
        <span v-if="cursor != null" class="cursor-time">{{ timeFormat.format(cursor) }}</span>
        <span>{{ timeFormat.format(end) }}</span>
      </div>
    </template>
    <p v-else class="empty">{{ emptyText }}</p>
  </article>
</template>

<style scoped>
.metric-chart {
  min-width: 0;
  display: flex;
  flex-direction: column;
  padding: 1.15rem 1.15rem .9rem;
  border: 1px solid var(--border);
  border-radius: 1rem;
  background: var(--surface);
}

h3 {
  margin: 0;
  font: 700 1.05rem/1.45 var(--font-body);
}

.legend {
  display: flex;
  flex-wrap: wrap;
  gap: .3rem .95rem;
  list-style: none;
  min-height: 1.65rem;
  padding: 0;
  margin: .45rem 0 .7rem;
  color: var(--muted);
  font-size: .73rem;
}

.legend li {
  display: inline-flex;
  align-items: center;
  gap: .35rem;
}

.legend strong {
  font: 600 .72rem/1.5 var(--font-mono);
  font-variant-numeric: tabular-nums;
  color: var(--text);
}

.swatch {
  width: .46rem;
  height: .46rem;
  border-radius: 50%;
  background: var(--swatch);
  flex: none;
}

.plot-layout {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  align-items: stretch;
  gap: .45rem;
  margin-top: auto;
}

.axis, .time-axis {
  font: .63rem/1.3 var(--font-mono);
  font-variant-numeric: tabular-nums;
  color: var(--muted);
}

.axis {
  min-width: 2rem;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: flex-end;
}

svg {
  display: block;
  width: 100%;
  height: 8.6rem;
  overflow: visible;
  cursor: crosshair;
}

.grid-line {
  stroke: var(--border);
  stroke-width: 1;
  stroke-dasharray: 3 3;
}

.trace {
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

circle {
  fill: currentColor;
}

.cursor {
  stroke: var(--muted);
  stroke-width: 1;
  stroke-dasharray: 3 3;
  opacity: .65;
}

.time-axis {
  margin: .35rem 0 0 2.55rem;
  display: flex;
  justify-content: space-between;
  gap: .6rem;
}

.cursor-time {
  color: var(--text);
}

.empty {
  min-height: 9rem;
  display: grid;
  place-items: center;
  margin: 0;
  color: var(--muted);
  font-size: .85rem;
}
</style>

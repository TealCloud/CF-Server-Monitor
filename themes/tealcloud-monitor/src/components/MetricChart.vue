<script setup>
import { computed, ref, useId, watch } from 'vue'
import { formatNumber } from '../metrics.js'

const props = defineProps({
  title: { type: String, required: true },
  icon: { type: [Object, Function], default: null },
  accent: { type: String, default: 'var(--accent)' },
  summary: { type: String, default: '' },
  note: { type: String, default: '' },
  series: { type: Array, required: true },
  locale: { type: String, default: 'en' },
  emptyText: { type: String, required: true },
  timeoutText: { type: String, required: true },
  formatValue: { type: Function, default: null },
  maximum: { type: Number, default: null },
  connectGaps: Boolean,
  selectable: Boolean,
  expanded: Boolean,
})

const width = 520
const height = 150
const padding = 5
const cursor = ref(null)
const hiddenSeries = ref(new Set())
const gradientId = useId() + '-area'
const traceClip = gradientId + '-clip'
const revealVersion = ref(0)
const plotted = computed(() => props.series.map((item, index) => ({ ...item, index })).filter(item => item.points.length))
const allTimes = computed(() => [...new Set(plotted.value.flatMap(item => item.points.map(point => point.time)))].sort((a, b) => a - b))
const start = computed(() => allTimes.value[0] || 0)
const end = computed(() => allTimes.value.at(-1) || start.value)
const span = computed(() => end.value - start.value)
const cursorTime = computed(() => allTimes.value.includes(cursor.value) ? cursor.value : null)
const ceiling = computed(() => {
  if (props.maximum > 0) return props.maximum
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
const pointLabel = point => point?.value == null ? props.timeoutText : format(point.value)

watch(() => props.connectGaps, () => { revealVersion.value++ })

watch(() => props.title, () => {
  hiddenSeries.value = new Set()
  cursor.value = null
})

function toggle(index) {
  if (!props.selectable) return
  const hidden = hiddenSeries.value
  if (hidden.has(index)) hidden.delete(index)
  else hidden.add(index)
}

function paths(points) {
  const segments = []
  let segment = []
  for (const point of points) {
    if (point.value != null) {
      segment.push([x(point.time).toFixed(2), y(point.value).toFixed(2)])
    } else if (!props.connectGaps && segment.length) {
      segments.push(segment)
      segment = []
    }
  }
  if (segment.length) segments.push(segment)

  let line = ''
  let area = ''
  const baseline = y(0).toFixed(2)
  for (const points of segments) {
    const trace = 'M' + points.map(point => point.join(',')).join('L')
    line += trace
    if (points.length > 1) area += trace + 'L' + points.at(-1)[0] + ',' + baseline + 'L' + points[0][0] + ',' + baseline + 'Z'
  }
  return { line, area }
}

const traces = computed(() => plotted.value.map(item => ({
  ...item,
  color: item.color || props.accent,
  ...paths(item.points),
})))
const visibleTraces = computed(() => traces.value.filter(item => !props.selectable || !hiddenSeries.value.has(item.index)))

function closest(points, time) {
  return points.reduce((best, point) => !best || Math.abs(point.time - time) < Math.abs(best.time - time) ? point : best, null)
}

function inspect(event) {
  const bounds = event.currentTarget.getBoundingClientRect()
  if (!bounds.width) return
  const plotX = (event.clientX - bounds.left) / bounds.width * width
  const ratio = Math.max(0, Math.min(1, (plotX - padding) / (width - 2 * padding)))
  const time = start.value + span.value * ratio
  cursor.value = allTimes.value.reduce((best, next) =>
    best == null || Math.abs(next - time) < Math.abs(best - time) ? next : best,
  null)
}

function seek(direction) {
  const times = allTimes.value
  const position = times.indexOf(cursorTime.value)
  const current = position < 0 ? times.length - 1 : position
  cursor.value = times[Math.min(times.length - 1, Math.max(0, current + direction))] ?? null
}

function activePoint(item) {
  return cursorTime.value == null ? item.points.at(-1) : closest(item.points, cursorTime.value)
}
</script>

<template>
  <article class="metric-chart" :class="{ 'metric-chart--expanded': expanded }" :style="{ '--chart-accent': accent }">
    <header class="chart-heading">
      <h3>
        <component v-if="icon" :is="icon" :size="17" aria-hidden="true" />
        <span>{{ title }}</span>
      </h3>
      <div v-if="summary || note" class="chart-reading">
        <strong v-if="summary">{{ summary }}</strong>
        <small v-if="note">{{ note }}</small>
      </div>
    </header>
    <slot name="tools" />

    <template v-if="allTimes.length">
      <ul class="legend" :aria-label="title">
        <li v-for="item in traces" :key="item.index">
          <component
            :is="selectable ? 'button' : 'span'"
            class="legend-item"
            :type="selectable ? 'button' : undefined"
            :aria-pressed="selectable ? !hiddenSeries.has(item.index) : undefined"
            @click="toggle(item.index)"
          >
            <span class="swatch" :style="{ '--swatch': item.color }" aria-hidden="true"></span>
            <span>{{ item.label }}</span>
            <strong>{{ pointLabel(activePoint(item)) }}</strong>
          </component>
        </li>
      </ul>
      <div class="plot-layout">
        <div class="axis" aria-hidden="true">
          <span v-for="mark in grid" :key="mark">{{ format(mark) }}</span>
        </div>
        <svg
          class="chart-plot"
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
          <defs>
            <clipPath :id="traceClip">
              <rect
                :key="revealVersion"
                :class="{ 'trace-sweep': revealVersion > 0 }"
                :x="-padding"
                :y="-padding"
                :width="width + padding * 2"
                :height="height + padding * 2"
              />
            </clipPath>
            <linearGradient
              v-for="item in visibleTraces"
              :id="gradientId + '-' + item.index"
              :key="item.index"
              gradientUnits="userSpaceOnUse"
              x1="0"
              x2="0"
              y1="0"
              :y2="height"
            >
              <stop offset="0%" :stop-color="item.color" stop-opacity=".22" />
              <stop offset="100%" :stop-color="item.color" stop-opacity=".025" />
            </linearGradient>
          </defs>
          <line v-for="mark in grid" :key="mark" class="grid-line" x1="0" :x2="width" :y1="y(mark)" :y2="y(mark)" vector-effect="non-scaling-stroke" />
          <g :clip-path="'url(#' + traceClip + ')'">
            <path v-for="item in visibleTraces" :key="item.index" :d="item.area" :fill="'url(#' + gradientId + '-' + item.index + ')'" />
            <g v-for="item in visibleTraces" :key="item.index" :style="{ color: item.color }">
              <path class="trace" :d="item.line" vector-effect="non-scaling-stroke" />
              <path
                v-if="activePoint(item)?.value != null"
                class="chart-point"
                :d="'M' + x(activePoint(item).time) + ',' + y(activePoint(item).value) + 'h0'"
                vector-effect="non-scaling-stroke"
              />
            </g>
          </g>
          <line v-if="cursorTime != null" class="cursor" :x1="x(cursorTime)" :x2="x(cursorTime)" y1="0" :y2="height" vector-effect="non-scaling-stroke" />
        </svg>
        <div class="time-axis" aria-hidden="true">
          <span>{{ timeFormat.format(start) }}</span>
          <span v-if="cursorTime != null" class="cursor-time">{{ timeFormat.format(cursorTime) }}</span>
          <span v-if="span > 0" class="axis-end">{{ timeFormat.format(end) }}</span>
        </div>
      </div>
    </template>
    <p v-else class="empty">{{ emptyText }}</p>
  </article>
</template>

<style scoped>
.metric-chart {
  min-width: 0;
  min-block-size: var(--metric-card-min-height, 11.5rem);
  display: flex;
  flex-direction: column;
  padding: .68rem .8rem .55rem;
  border: 1px solid var(--border);
  border-radius: 1rem;
  background:
    radial-gradient(ellipse at 0% 0%, color-mix(in oklab, var(--chart-accent) 6%, transparent), transparent 70%),
    var(--card);
}

.chart-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: .28rem .72rem;
  min-width: 0;
}

h3 {
  display: flex;
  align-items: center;
  gap: .45rem;
  min-width: 0;
  margin: 0;
  font: 730 1rem/1.4 var(--font-heading);
}

h3 svg {
  flex: none;
  color: var(--chart-accent);
}

.chart-reading {
  min-width: 0;
  margin-inline-start: auto;
  text-align: end;
  line-height: 1.15;
}

.chart-reading strong {
  color: var(--chart-accent);
  font: 760 clamp(.94rem, 1.45vw, 1.2rem)/1.15 var(--font-body);
  font-variant-numeric: lining-nums tabular-nums;
}

.chart-reading small {
  display: block;
  margin-top: .2rem;
  color: var(--muted);
  font-size: .66rem;
}

.legend {
  display: flex;
  flex-wrap: wrap;
  gap: .22rem .6rem;
  margin: .23rem 0 .35rem;
  padding: 0;
  list-style: none;
  color: var(--muted);
  font-size: .72rem;
}

.legend-item {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .14rem .33rem;
  min-height: 1.35rem;
  max-width: 100%;
}

.legend strong {
  color: var(--text);
  font: 600 .7rem/1.4 var(--font-mono);
  font-variant-numeric: tabular-nums;
}

button.legend-item {
  padding: .11rem .38rem;
  border: 1px solid color-mix(in oklab, var(--border) 58%, transparent);
  border-radius: .42rem;
  background: transparent;
}

button.legend-item:hover { background: var(--ghost-hover); }

button.legend-item[aria-pressed="false"] {
  border-style: dashed;
  opacity: .66;
}

button.legend-item[aria-pressed="false"] .swatch { background: var(--muted); }

.swatch {
  flex: none;
  width: .46rem;
  height: .46rem;
  border-radius: 50%;
  background: var(--swatch);
}

.plot-layout {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  column-gap: .44rem;
  row-gap: .27rem;
  margin-top: auto;
}

.metric-chart--expanded .plot-layout {
  flex: 1;
  min-height: 0;
  grid-template-rows: minmax(4.6rem, 1fr) auto;
  margin-top: .35rem;
}

.metric-chart--expanded .chart-plot { height: 100%; }

.axis, .time-axis {
  color: var(--muted);
  font: .62rem/1.3 var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.axis {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: flex-end;
}

.chart-plot {
  display: block;
  width: 100%;
  height: 4.6rem;
  overflow: visible;
  cursor: crosshair;
}

.chart-plot:focus-visible {
  outline: 2px solid var(--chart-accent);
  outline-offset: 2px;
  border-radius: .18rem;
}

.grid-line {
  stroke: var(--border);
  stroke-width: 1;
  stroke-dasharray: 3 4;
  opacity: .78;
}

.trace {
  fill: none;
  stroke: currentColor;
  stroke-width: 1.65;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.chart-point {
  fill: none;
  stroke: currentColor;
  stroke-width: 6;
  stroke-linecap: round;
}

@media (prefers-reduced-motion: no-preference) {
  .trace-sweep {
    transform-box: fill-box;
    transform-origin: left center;
    animation: reveal-trace .54s cubic-bezier(.23, .65, .28, 1) both;
  }

  @keyframes reveal-trace {
    from { transform: scaleX(0); }
    to { transform: scaleX(1); }
  }
}

.cursor {
  stroke: var(--muted);
  stroke-width: 1;
  stroke-dasharray: 3 3;
  opacity: .65;
}

.time-axis {
  grid-column: 2;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: start;
  gap: .24rem;
}

.axis-end {
  grid-column: 3;
  text-align: end;
}

.cursor-time { color: var(--text); }

.empty {
  flex: 1;
  min-height: 3.75rem;
  display: grid;
  place-items: center;
  margin: .4rem 0 0;
  color: var(--muted);
  font-size: .84rem;
  text-align: center;
}
</style>

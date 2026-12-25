<script setup>
import { ref } from 'vue'
import { useSelectionHighlight } from '../useSelectionHighlight.js'

const props = defineProps({
  modelValue: { type: [String, Number], required: true },
  options: { type: Array, required: true },
  disabled: Boolean,
})
defineEmits(['update:modelValue'])

const group = ref(null)
const highlight = useSelectionHighlight(group, () => props.modelValue, () => props.options)
</script>

<template>
  <div ref="group" class="segmented" role="group">
    <span v-if="highlight" class="segmented-highlight" :style="highlight" aria-hidden="true"></span>
    <button
      v-for="option in options"
      :key="option.value"
      v-bind="option.attrs"
      type="button"
      :aria-pressed="modelValue === option.value"
      :disabled="disabled"
      @click="$emit('update:modelValue', option.value)"
    >
      {{ option.label }}
    </button>
  </div>
</template>

<style scoped>
.segmented {
  position: relative;
  display: inline-flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: .16rem;
  max-width: 100%;
  padding: .25rem;
  border: 1px solid var(--border);
  border-radius: .7rem;
  background: var(--card);
}

.segmented-highlight {
  position: absolute;
  inset: 0 auto auto 0;
  border: 1px solid color-mix(in oklab, var(--segment-accent, var(--accent)) 22%, var(--border));
  border-radius: .46rem;
  background: color-mix(in oklab, var(--segment-accent, var(--accent)) 9%, var(--surface));
  pointer-events: none;
}

@media (prefers-reduced-motion: no-preference) {
  .segmented-highlight { transition: transform .24s ease-out, width .24s ease-out, height .24s ease-out; }
}

.segmented button {
  position: relative;
  min-height: 2rem;
  padding: .17rem .55rem;
  border: 1px solid transparent;
  border-radius: .46rem;
  background: transparent;
  color: var(--muted);
  font-size: .79rem;
  font-weight: 650;
}

.segmented button:not([aria-pressed="true"]):not(:disabled):hover { background: var(--ghost-hover); }
.segmented button:not(:disabled):hover, .segmented button[aria-pressed="true"] {
  color: var(--segment-accent, var(--accent));
}
</style>

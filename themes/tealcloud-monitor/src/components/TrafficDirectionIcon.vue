<script setup>
defineProps({
  outbound: Boolean,
  size: { type: Number, default: 16 },
})
</script>

<template>
  <svg
    class="traffic-direction-icon"
    :class="{ outbound }"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <circle cx="10" cy="10" r="8.5" />
    <path d="M1.5 10h17M10 1.5c4.8 5.2 4.8 11.8 0 17-4.8-5.2-4.8-11.8 0-17Z" />
    <path v-if="outbound" d="M19 22v-8m-3.5 3.5 3.5-3.5 3.5 3.5" />
    <path v-else d="M19 14v8m-3.5-3.5 3.5 3.5 3.5-3.5" />
  </svg>
</template>

<style scoped>
.traffic-direction-icon { color: var(--series-secondary); }
</style>

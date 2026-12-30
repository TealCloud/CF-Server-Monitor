<script setup>
import { computed } from 'vue'
import { detailFontState, requestDetailFont } from '../font-loading.js'
import { viewLabels } from '../views/labels.js'

const props = defineProps({ locale: String })
const labels = computed(() => viewLabels(props.locale))
</script>

<template>
  <div class="loading-state" data-detail-font-status role="status" :aria-label="labels.loading">
    <button v-if="detailFontState === 'failed'" type="button" class="action-button" @click="requestDetailFont">
      {{ labels.retry }}
    </button>
    <span v-else class="loading-spinner" aria-hidden="true"></span>
  </div>
</template>

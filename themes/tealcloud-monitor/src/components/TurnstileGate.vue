<script>
let widgetLoader

function loadWidget() {
  if (window.turnstile?.render) return Promise.resolve(window.turnstile)
  if (widgetLoader) return widgetLoader
  widgetLoader = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    const fail = () => {
      clearTimeout(timeout)
      script.remove()
      reject(new Error('Turnstile unavailable'))
    }
    const timeout = setTimeout(fail, 15000)
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.async = true
    script.onload = () => {
      if (!window.turnstile?.render) return fail()
      clearTimeout(timeout)
      resolve(window.turnstile)
    }
    script.onerror = fail
    document.head.append(script)
  }).catch((error) => {
    widgetLoader = undefined
    throw error
  })
  return widgetLoader
}
</script>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ShieldCheck } from 'lucide-vue-next'

const props = defineProps({
  challenge: { type: Object, required: true },
  labels: { type: Object, required: true },
  theme: { type: String, required: true },
  language: { type: String, required: true },
})

const emit = defineEmits(['token', 'retry'])
const target = ref(null)
const pending = ref(false)
const widgetFailed = ref(false)
const failed = computed(() => widgetFailed.value || props.challenge.retryRequired)
let active = true
let widget = null

function removeWidget() {
  if (widget !== null) window.turnstile?.remove(widget)
  widget = null
}

async function renderWidget() {
  if (pending.value || props.challenge.verifying) return
  removeWidget()
  widgetFailed.value = false
  pending.value = true
  try {
    const turnstile = await loadWidget()
    if (!active || !target.value) return
    widget = turnstile.render(target.value, {
      sitekey: props.challenge.siteKey,
      theme: props.theme,
      language: props.language,
      size: 'flexible',
      retry: 'never',
      'refresh-expired': 'manual',
      'refresh-timeout': 'manual',
      callback: (token) => { if (active) emit('token', token) },
      'error-callback': () => { if (active) widgetFailed.value = true },
      'expired-callback': () => { if (active) widgetFailed.value = true },
      'timeout-callback': () => { if (active) widgetFailed.value = true },
    })
  } catch {
    if (active) widgetFailed.value = true
  } finally {
    if (active) pending.value = false
  }
}

function retryWidget() {
  if (props.challenge.retryRequired) emit('retry')
  else renderWidget()
}

watch(failed, (value) => { if (value) removeWidget() })
onMounted(() => { if (!failed.value) renderWidget() })
onBeforeUnmount(() => {
  active = false
  removeWidget()
})
</script>

<template>
  <section class="shell-notice shell-notice--verification" aria-labelledby="verification-title">
    <ShieldCheck :size="24" aria-hidden="true" />
    <div>
      <h1 id="verification-title">{{ labels.verification }}</h1>
      <p>{{ labels.verify }}</p>
      <div ref="target" class="turnstile-target"></div>
      <p v-if="challenge.verifying" role="status">{{ labels.checking }}</p>
      <template v-if="failed">
        <p role="alert">{{ labels.challengeError }}</p>
        <button class="action-button" type="button" @click="retryWidget">{{ labels.retry }}</button>
      </template>
    </div>
  </section>
</template>

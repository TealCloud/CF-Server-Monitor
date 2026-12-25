import { ref, watch } from 'vue'

export function useSelectionHighlight(group, selected, layout) {
  const highlight = ref(null)

  function update() {
    const element = group.value
    const button = element?.querySelector('button[aria-pressed="true"]')
    if (!button) {
      highlight.value = null
      return
    }

    const container = element.getBoundingClientRect()
    const target = button.getBoundingClientRect()
    highlight.value = {
      width: target.width + 'px',
      height: target.height + 'px',
      transform: 'translate(' + (target.x - container.x - element.clientLeft) + 'px, ' +
        (target.y - container.y - element.clientTop) + 'px)',
    }
  }

  watch(selected, update, { flush: 'post' })
  watch([group, layout], ([element], _, onCleanup) => {
    update()
    if (!element) return

    const observer = new ResizeObserver(update)
    observer.observe(element)
    for (const button of element.querySelectorAll('button')) observer.observe(button)
    onCleanup(() => observer.disconnect())
  }, { flush: 'post' })

  return highlight
}

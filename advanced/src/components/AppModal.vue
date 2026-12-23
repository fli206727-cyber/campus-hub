<script setup>
import { watch, onBeforeUnmount } from 'vue'

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: '' },
  subtitle: { type: String, default: '' },
  eyebrow: { type: String, default: 'CAMPUS LIFE' },
  confirmText: { type: String, default: '确认' },
  cancelText: { type: String, default: '再想想' },
  wide: { type: Boolean, default: false },
  hideCancel: { type: Boolean, default: false }
})
const emit = defineEmits(['update:open', 'confirm'])

function onKey(e) {
  if (e.key === 'Escape' && props.open) emit('update:open', false)
}

watch(() => props.open, (open) => {
  document.body.classList.toggle('has-modal', open)
  if (open) document.addEventListener('keydown', onKey)
  else document.removeEventListener('keydown', onKey)
}, { immediate: true })

onBeforeUnmount(() => {
  document.body.classList.remove('has-modal')
  document.removeEventListener('keydown', onKey)
})

function close() { emit('update:open', false) }
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="modal-root is-open" role="dialog" aria-modal="true" :aria-label="title || '对话框'">
      <div class="modal-backdrop" @click="close"></div>
      <div class="modal-panel" :class="{ 'modal-panel--wide': wide }" role="document">
        <button type="button" class="modal-close" aria-label="关闭弹窗" @click="close">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>
        </button>
        <div class="modal-head">
          <span class="eyebrow">{{ eyebrow }}</span>
          <h2>{{ title }}</h2>
          <p v-if="subtitle">{{ subtitle }}</p>
        </div>
        <div class="modal-body"><slot /></div>
        <div class="modal-foot">
          <button v-if="!hideCancel" type="button" class="btn btn--ghost" @click="close">{{ cancelText }}</button>
          <button type="button" class="btn btn--primary" @click="emit('confirm')">{{ confirmText }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

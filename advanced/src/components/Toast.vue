<script setup>
import { useUiStore } from '../stores'
const ui = useUiStore()
</script>

<template>
  <Teleport to="body">
    <div class="toast-root" role="status" aria-live="polite">
      <div v-for="t in ui.toasts" :key="t.id" class="toast is-in" :class="`toast--${t.type}`">
        <span class="toast-dot" aria-hidden="true"></span>
        <span>{{ t.message }}</span>
      </div>
    </div>
  </Teleport>
</template>

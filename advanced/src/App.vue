<script setup>
import { onMounted, onBeforeUnmount } from 'vue'
import { useUiStore, SEED } from './stores'
import SiteHeader from './components/SiteHeader.vue'
import SiteFooter from './components/SiteFooter.vue'
import Toast from './components/Toast.vue'
import AppModal from './components/AppModal.vue'

const ui = useUiStore()

function handleImageError(e) {
  const t = e.target
  if (t && t.tagName && t.tagName.toLowerCase() === 'img') {
    t.classList.add('is-broken')
    t.setAttribute('alt', '')
  }
}

onMounted(() => {
  ui.startClock()
  document.addEventListener('error', handleImageError, true)
})

onBeforeUnmount(() => {
  document.removeEventListener('error', handleImageError, true)
  ui.stopClock()
})
</script>

<template>
  <SiteHeader />
  <main class="site-main">
    <RouterView v-slot="{ Component }">
      <Transition name="route-fade" mode="out-in">
        <component :is="Component" :key="$route.fullPath" />
      </Transition>
    </RouterView>
  </main>
  <SiteFooter />
  <Toast />

  <!-- 全局确认弹窗：所有详情页的确认操作共用，避免每个页面重复实现 -->
  <AppModal
    :open="!!ui.confirmDialog"
    :title="ui.confirmDialog?.title || ''"
    :subtitle="ui.confirmDialog?.message || ''"
    :confirm-text="ui.confirmDialog?.confirmText || '确认'"
    :cancel-text="ui.confirmDialog?.cancelText || '取消'"
    @update:open="(v) => { if (!v) ui.resolveConfirm(false) }"
    @confirm="ui.resolveConfirm(true)"
  >
    <p class="modal-lead">{{ ui.confirmDialog?.message }}</p>
  </AppModal>

  <!-- 地点联想数据源：全站共用一份 datalist -->
  <datalist id="campus-places">
    <option v-for="place in SEED.places" :key="place" :value="place"></option>
  </datalist>
</template>

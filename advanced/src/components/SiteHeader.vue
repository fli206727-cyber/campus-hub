<script setup>
import { ref, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useUserStore, useAuthStore, useDataStore, useUiStore, creditScore } from '../stores'

const route = useRoute()
const router = useRouter()
const userStore = useUserStore()
const authStore = useAuthStore()
const dataStore = useDataStore()
const ui = useUiStore()
const navOpen = ref(false)

const credit = computed(() => creditScore(userStore.session?.credit))

const NAV = [
  { name: 'home', label: '首页' },
  { name: 'lost', label: '失物招领' },
  { name: 'errand', label: '跑腿任务' },
  { name: 'idle', label: '校园闲置' },
  { name: 'profile', label: '个人中心' },
  { name: 'feedback', label: '意见反馈' }
]

const activeName = computed(() => {
  if (route.name === 'detail') {
    return { lost: 'lost', errand: 'errand', idle: 'idle' }[route.params.type] || 'home'
  }
  return route.name
})

function closeNav() { navOpen.value = false }
function doLogout() {
  ui.confirm({
    title: '退出登录？',
    message: dataStore.online ? '退出后需重新登录才能发布与操作。' : '你的发布、收藏与积分都会安全保存在本机。',
    confirmText: '退出登录',
    onConfirm: async () => {
      await authStore.logout()
      closeNav()
      if (route.name === 'profile') router.push('/')
    }
  })
}
</script>

<template>
  <header class="site-header">
    <div class="header-inner container">
      <RouterLink class="brand" to="/" aria-label="校园生活志首页" @click="closeNav">
        <span class="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 40 40"><path d="M6 29c8-3 12-9 14-18 3 9 8 15 14 18"/><path d="M11 32h18"/><circle cx="20" cy="8" r="2"/></svg>
        </span>
        <span class="brand-text"><strong>校园生活志</strong><small>CAMPUS LIFE</small></span>
      </RouterLink>

      <nav id="main-nav" class="main-nav" :class="{ 'is-open': navOpen }" aria-label="主导航">
        <RouterLink
          v-for="item in NAV" :key="item.name"
          :to="{ name: item.name }"
          :class="{ 'is-active': activeName === item.name }"
          :aria-current="activeName === item.name ? 'page' : undefined"
          @click="closeNav"
        >{{ item.label }}</RouterLink>
      </nav>

      <div class="header-actions">
        <button type="button" class="icon-btn theme-btn" :aria-label="ui.theme === 'dark' ? '切换日光模式' : '切换深色模式'" title="切换明暗主题" @click="ui.toggleTheme()">
          <svg class="icon-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2v2.4M12 19.6V22M2 12h2.4M19.6 12H22M4.9 4.9l1.7 1.7M17.4 17.4l1.7 1.7M19.1 4.9l-1.7 1.7M6.6 17.4l-1.7 1.7"/></svg>
          <svg class="icon-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 019.5 4 8.5 8.5 0 1020 14.5z"/></svg>
        </button>
        <span class="header-sep" aria-hidden="true"></span>
        <RouterLink v-if="userStore.isLoggedIn" class="account-chip" to="/profile" @click="closeNav" :title="`${userStore.session.points} 积分 · 信用 ${credit.toFixed(1)}`">
          <span class="avatar-mini">{{ userStore.session.username.slice(0, 1) }}</span>
          <span class="account-name">{{ userStore.session.username }}</span>
          <span class="account-stats">{{ userStore.session.points }} 分 · {{ credit.toFixed(1) }} 信用</span>
        </RouterLink>
        <button v-if="userStore.isLoggedIn" type="button" class="icon-btn logout-btn" title="退出登录" aria-label="退出登录" @click="doLogout">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>
        </button>
        <RouterLink v-else class="account-chip account-chip--login" to="/login" @click="closeNav">登录 / 注册</RouterLink>
        <button type="button" class="menu-toggle" :aria-expanded="navOpen ? 'true' : 'false'" aria-controls="main-nav" aria-label="展开导航菜单" @click="navOpen = !navOpen">
          <span></span><span></span>
        </button>
      </div>
    </div>
  </header>
</template>

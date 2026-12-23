import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { router } from './router'
import { useDataStore, useUserStore, useWalletStore, useUiStore, useAuthStore } from './stores'
import { detect } from './api'
import './styles/base.css'
import './styles/layout.css'

const app = createApp(App)
const pinia = createPinia()
app.use(pinia)

// 必须在 mount 之前同步初始化：子视图的 onMounted 早于 App.onMounted，
// 若放在 App 中初始化，个人中心会误判为未登录。
useDataStore(pinia).init()
useUserStore(pinia).init()
useWalletStore(pinia).init()
useUiStore(pinia).initTheme()

app.use(router)
app.mount('#app')

// 后端探测：在线时恢复 JWT 会话并同步服务端数据；探测失败自动保留离线 localStorage 数据
detect().then(async (online) => {
  const dataStore = useDataStore(pinia)
  dataStore.setOnline(online)
  if (online) {
    await useAuthStore(pinia).restore()
    await dataStore.syncFromServer()
  }
})

import { createRouter, createWebHashHistory } from 'vue-router'

// 9 条路由：全部使用路由懒加载，首屏只下载 HomeView 对应的 chunk。
const routes = [
  { path: '/', name: 'home', component: () => import('../views/HomeView.vue'), meta: { title: '首页' } },
  { path: '/lost', name: 'lost', component: () => import('../views/LostView.vue'), meta: { title: '失物招领' } },
  { path: '/errand', name: 'errand', component: () => import('../views/ErrandView.vue'), meta: { title: '跑腿任务' } },
  { path: '/idle', name: 'idle', component: () => import('../views/IdleView.vue'), meta: { title: '校园闲置' } },
  { path: '/detail/:type/:id', name: 'detail', component: () => import('../views/DetailView.vue'), meta: { title: '详情' }, props: true },
  { path: '/login', name: 'login', component: () => import('../views/LoginView.vue'), meta: { title: '登录 / 注册' } },
  { path: '/profile', name: 'profile', component: () => import('../views/ProfileView.vue'), meta: { title: '个人中心' } },
  { path: '/feedback', name: 'feedback', component: () => import('../views/FeedbackView.vue'), meta: { title: '意见反馈' } },
  { path: '/:pathMatch(.*)*', name: 'not-found', component: () => import('../views/NotFoundView.vue'), meta: { title: '页面走丢了' } }
]

export const router = createRouter({
  history: createWebHashHistory(),
  routes,
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) return savedPosition
    return { top: 0 }
  }
})

router.afterEach((to) => {
  document.title = `${to.meta.title || '校园生活志'} · 李婕`
})

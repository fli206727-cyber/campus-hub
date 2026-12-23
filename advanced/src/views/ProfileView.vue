<script setup>
import { computed, reactive, ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useDataStore, useUserStore, useAuthStore, useWalletStore, useUiStore, formatDate, creditScore, statusClass } from '../stores'
import { get as apiGet } from '../api'
import EmptyState from '../components/EmptyState.vue'
import AppModal from '../components/AppModal.vue'

const router = useRouter()
const dataStore = useDataStore()
const userStore = useUserStore()
const authStore = useAuthStore()
const walletStore = useWalletStore()
const ui = useUiStore()

const tab = ref('publish')
const user = computed(() => userStore.session)
const credit = computed(() => creditScore(user.value?.credit))
const renameOpen = ref(false)
const renameForm = reactive({ username: '', reason: '' })
const renameRequests = ref([])
// 学生显示「学号」，校园员工 / 职能部门显示「工号」
const idLabel = computed(() => (user.value && user.value.identity && user.value.identity !== 'student' ? '工号' : '学号'))

const published = computed(() => {
  const rows = []
  const u = user.value
  if (!u) return rows
  ;['lost', 'errand', 'idle'].forEach((type) => {
    dataStore.getList(type).forEach((item) => {
      if (item.ownerId === u.id || item.owner === u.username) rows.push({ type, item })
    })
  })
  return rows
})
const favoriteRows = computed(() => dataStore.favorites.map((id) => {
  for (const type of ['lost', 'errand', 'idle']) {
    const item = dataStore.getItem(type, id)
    if (item) return { type, item }
  }
  return null
}).filter(Boolean))
const taskRows = computed(() => {
  const u = user.value
  if (!u) return []
  const rows = []
  dataStore.errands.forEach((x) => {
    if (x.acceptedById === u.id || x.ownerId === u.id || x.owner === u.username) rows.push({ type: 'errand', item: x })
  })
  dataStore.lost.forEach((x) => { if (x.claimedById === u.id) rows.push({ type: 'lost', item: x }) })
  return rows
})
const taskCount = computed(() => taskRows.value.length)
const ledgerRows = computed(() => walletStore.ledger)
const counts = computed(() => ({ publish: published.value.length, favorite: favoriteRows.value.length, task: taskCount.value }))

const TYPE_NAME = { lost: '失物', errand: '跑腿', idle: '闲置' }

function detailTo(type, itemId) { return { name: 'detail', params: { type, id: itemId } } }
function logout() {
  ui.confirm({
    title: '退出登录？',
    message: dataStore.online ? '退出后需重新登录才能发布与操作。' : '你的发布、收藏与积分都会安全保存在本机。',
    confirmText: '退出登录',
    onConfirm: async () => {
      await authStore.logout()
      router.push('/')
    }
  })
}
async function loadRenameRequests() {
  if (!dataStore.online || !authStore.isLoggedIn) return
  const res = await apiGet('/api/users/me')
  if (res.ok && res.data) renameRequests.value = res.data.renameRequests || res.data.user?.renameRequests || []
}
function openRename() {
  renameForm.username = user.value?.username || ''
  renameForm.reason = ''
  renameOpen.value = true
}
async function submitRename() {
  const res = await authStore.requestRename(renameForm.username, renameForm.reason)
  if (!res.ok) { ui.toast(res.message, 'warn'); return }
  renameOpen.value = false
  loadRenameRequests()
}

onMounted(() => {
  if (!userStore.isLoggedIn) {
    ui.toast('请先登录，再查看个人中心', 'warn')
    router.replace({ path: '/login', query: { redirect: '/profile' } })
    return
  }
  loadRenameRequests()
})
</script>

<template>
  <div v-if="user" class="container">
    <section class="profile-hero">
      <div class="profile-avatar" aria-hidden="true">{{ user.username.slice(0, 1) }}</div>
      <div>
        <h1>{{ user.username }}</h1>
        <p>{{ idLabel }} {{ user.studentId }}<template v-if="user.identityLabel"> · {{ user.identityLabel }}</template> · 加入于 {{ user.joined }}</p>
      </div>
      <div class="profile-score">
        <div class="points">{{ user.points.toLocaleString('zh-CN') }}</div>
        <span class="points-label">AVAILABLE POINTS · 可用积分</span>
        <div class="profile-rating">
          <span class="rating-text">信用 <b>{{ credit.toFixed(1) }}</b><template v-if="user.credit && user.credit.count">（{{ user.credit.count }} 次评价）</template></span>
          <span class="stars" aria-label="信用星级">
            <svg v-for="n in 5" :key="n" class="star" viewBox="0 0 24 24" :style="{ opacity: n <= Math.round(credit) ? 1 : .28 }"><path d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5L2.6 9.4l6.5-.9z"/></svg>
          </span>
        </div>
        <button v-if="dataStore.online" type="button" class="btn btn--quiet btn--sm profile-logout-btn" @click="openRename">申请改名</button>
        <button type="button" class="btn btn--quiet btn--sm profile-logout-btn" @click="logout">退出登录</button>
      </div>
    </section>

    <div class="profile-counts">
      <div><b>{{ counts.publish }}</b><span>我的发布</span></div>
      <div><b>{{ counts.favorite }}</b><span>我的收藏</span></div>
      <div><b>{{ counts.task }}</b><span>我的任务</span></div>
    </div>

    <div class="profile-tabs" role="tablist" aria-label="个人中心标签">
      <button v-for="t in [{k:'publish',label:'我的发布'},{k:'favorite',label:'我的收藏'},{k:'task',label:'我的任务'},{k:'ledger',label:'积分流水'}]" :key="t.k"
        type="button" role="tab" :aria-selected="tab === t.k ? 'true' : 'false'" :class="{ 'is-active': tab === t.k }" @click="tab = t.k">{{ t.label }}</button>
    </div>

    <div class="profile-list">
      <template v-if="tab === 'publish'">
        <EmptyState v-if="!published.length" title="还没有发布过内容" text="去失物招领、任务墙或闲置角写下第一条。" />
        <template v-else>
        <div class="profile-row" v-for="row in published" :key="row.type + row.item.id">
          <RouterLink class="profile-media" :to="detailTo(row.type, row.item.id)"><div class="media"><img :src="row.item.image" :alt="row.item.title" loading="lazy"></div></RouterLink>
          <div class="profile-row-body">
            <span class="eyebrow">{{ TYPE_NAME[row.type] }} · {{ row.item.category || '' }}</span>
            <RouterLink :to="detailTo(row.type, row.item.id)"><strong>{{ row.item.title }}</strong></RouterLink>
            <span class="profile-row-note">{{ row.item.place || '' }} · {{ formatDate(row.item.date || row.item.createdAt) }}</span>
          </div>
          <div class="profile-row-side">
            <span class="status-badge" :class="statusClass(row.item.status)"><i aria-hidden="true"></i>{{ row.item.status }}</span>
            <RouterLink class="text-link" :to="detailTo(row.type, row.item.id)">管理 →</RouterLink>
          </div>
        </div>
        </template>
      </template>

      <template v-else-if="tab === 'favorite'">
        <EmptyState v-if="!favoriteRows.length" title="收藏夹还是空的" text="去闲置角逛逛，点亮喜欢的心形。" />
        <template v-else>
        <div class="profile-row" v-for="row in favoriteRows" :key="row.type + row.item.id">
          <RouterLink class="profile-media" :to="detailTo(row.type, row.item.id)"><div class="media"><img :src="row.item.image" :alt="row.item.title" loading="lazy"></div></RouterLink>
          <div class="profile-row-body">
            <span class="eyebrow">{{ TYPE_NAME[row.type] }} · {{ row.item.category || '' }}</span>
            <RouterLink :to="detailTo(row.type, row.item.id)"><strong>{{ row.item.title }}</strong></RouterLink>
            <span class="profile-row-note">{{ row.item.place || '' }}</span>
          </div>
          <div class="profile-row-side"><span class="status-badge" :class="statusClass(row.item.status)"><i aria-hidden="true"></i>{{ row.item.status }}</span></div>
        </div>
        </template>
      </template>

      <template v-else-if="tab === 'task'">
        <EmptyState v-if="!taskRows.length" title="还没有相关任务" text="接一单跑腿，赚下第一笔积分。" />
        <template v-else>
        <div class="profile-row" v-for="row in taskRows" :key="row.type + row.item.id">
          <RouterLink class="profile-media" :to="detailTo(row.type, row.item.id)"><div class="media"><img :src="row.item.image" :alt="row.item.title" loading="lazy"></div></RouterLink>
          <div class="profile-row-body">
            <span class="eyebrow">{{ TYPE_NAME[row.type] }} · {{ row.item.category || '' }}</span>
            <RouterLink :to="detailTo(row.type, row.item.id)"><strong>{{ row.item.title }}</strong></RouterLink>
            <span class="profile-row-note">{{ row.item.place || '' }}</span>
          </div>
          <div class="profile-row-side"><span class="status-badge" :class="statusClass(row.item.status)"><i aria-hidden="true"></i>{{ row.item.status }}</span></div>
        </div>
        </template>
      </template>

      <template v-else>
        <EmptyState v-if="!ledgerRows.length" title="还没有积分流水" text="发布、认领、接单都会记录在这里。" />
        <div v-else class="ledger-table">
          <div class="ledger-head"><span>日期</span><span>说明</span><span>变动</span><span>余额</span></div>
          <div v-for="row in ledgerRows" :key="row.id" class="ledger-row">
            <time>{{ formatDate(row.date) }}</time>
            <span>{{ row.title }}</span>
            <b :class="row.delta > 0 ? 'is-plus' : 'is-minus'">{{ row.delta > 0 ? '+' : '' }}{{ row.delta }}</b>
            <span class="balance">{{ row.balance }}</span>
          </div>
        </div>
      </template>
    </div>

    <div v-if="renameRequests.length" class="rename-notes">
      <span class="eyebrow">RENAME REQUESTS · 改名申请</span>
      <div v-for="r in renameRequests" :key="r.id" class="rename-row">
        <span>{{ r.oldName }} → <b>{{ r.newName }}</b></span>
        <span class="status-badge" :class="r.status === 'approved' ? 'is-done' : r.status === 'rejected' ? 'is-off' : 'is-wait'">{{ r.statusLabel }}</span>
      </div>
    </div>
  </div>

  <AppModal
    :open="renameOpen" title="申请修改姓名" subtitle="需管理员审核，通过后姓名与帖子署名同步更新。"
    confirm-text="提交申请" eyebrow="RENAME · 改名"
    @update:open="renameOpen = $event" @confirm="submitRename"
  >
    <form class="form-stack" novalidate @submit.prevent>
      <label class="field"><span>新姓名</span><input v-model="renameForm.username" maxlength="20"></label>
      <label class="field"><span>申请理由（可选）</span><textarea v-model="renameForm.reason" rows="3" maxlength="100" placeholder="例如：录入时姓名有误"></textarea></label>
    </form>
  </AppModal>
</template>

<script setup>
import { reactive, ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import { useDataStore, useUserStore, useUiStore, creditScore, SEED } from '../stores'
import FilterBar from '../components/FilterBar.vue'
import ItemCard from '../components/ItemCard.vue'
import Skeleton from '../components/Skeleton.vue'
import EmptyState from '../components/EmptyState.vue'
import AppModal from '../components/AppModal.vue'
import ImagePicker from '../components/ImagePicker.vue'

const router = useRouter()
const dataStore = useDataStore()
const userStore = useUserStore()
const ui = useUiStore()

const loading = ref(true)
const shown = ref(6)
const showPublish = ref(false)
const state = reactive({ category: '全部', status: '全部', sort: 'latest' })
const errors = reactive({})
const form = reactive({})
let timer = null

const groups = [
  { key: 'category', label: '分类', options: ['全部', ...SEED.categories.errand] },
  { key: 'status', label: '状态', options: ['全部', '待接单', '进行中', '已完成'] }
]
const sortOptions = [
  { value: 'latest', label: '按时间排序' },
  { value: 'reward', label: '按酬劳排序' },
  { value: 'deadline', label: '按截止时间排序' }
]

const filtered = computed(() => {
  const list = dataStore.errands.filter((x) => {
    if (state.category !== '全部' && x.category !== state.category) return false
    if (state.status !== '全部' && x.status !== state.status) return false
    return true
  })
  if (state.sort === 'reward') return list.sort((a, b) => (b.reward || 0) - (a.reward || 0))
  if (state.sort === 'deadline') return list.sort((a, b) => new Date(a.deadline) - new Date(b.deadline))
  return list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
})

watch(state, () => { shown.value = 6 }, { deep: true })
onMounted(() => { timer = window.setTimeout(() => { loading.value = false }, 380) })
onBeforeUnmount(() => { if (timer) window.clearTimeout(timer) })

function resetForm() {
  Object.assign(form, {
    title: '', category: SEED.categories.errand[0], reward: 60, place: '',
    doorstep: false, deadlineHours: 4, desc: '', image: SEED.images.parcel, anonymous: false
  })
  Object.keys(errors).forEach((k) => delete errors[k])
}
function openPublish() {
  if (!userStore.requireAuth('发布跑腿任务')) return
  resetForm()
  showPublish.value = true
}
async function submit() {
  Object.keys(errors).forEach((k) => delete errors[k])
  ;['title', 'place', 'desc'].forEach((key) => {
    if (!String(form[key] || '').trim()) errors[key] = '这一项不能为空'
  })
  if (Object.keys(errors).length) { ui.toast('请把必填项补充完整', 'warn'); return }
  const place = form.place.trim() + (form.doorstep ? ' · 送上门' : '')
  const record = await dataStore.addItem('errand', {
    title: form.title.trim(), category: form.category, place,
    reward: Number(form.reward) || 10,
    deadline: new Date(Date.now() + Number(form.deadlineHours) * 3600000).toISOString(),
    desc: form.desc.trim(), image: await dataStore.resolveImage(form.image || SEED.images.parcel),
    tags: ['新发布', form.category], status: '待接单',
    credit: creditScore(userStore.session.credit),
    anonymous: !!form.anonymous,
    owner: userStore.session.username, ownerId: userStore.session.id
  })
  if (!record) return
  showPublish.value = false
  ui.toast('任务已贴上任务墙')
  router.push({ name: 'detail', params: { type: 'errand', id: record.id } })
}
</script>

<template>
  <div class="container">
    <section class="page-intro">
      <div>
        <span class="eyebrow">02 / ERRAND WALL</span>
        <h1>跑腿<em>任务墙</em></h1>
        <p>快递站太远、下课走不开？写下地点与酬劳，剩下的交给校园里的人。</p>
      </div>
      <div class="page-intro-side">
        <span class="count-note">共 {{ filtered.length }} 条</span>
        <button type="button" class="btn btn--primary" @click="openPublish">托一件小事</button>
      </div>
    </section>

    <FilterBar
      v-model="state"
      v-model:sort-value="state.sort"
      :groups="groups"
      :sort-options="sortOptions"
    />

    <section class="list-section">
      <Skeleton v-if="loading" :count="4" />
      <template v-else>
        <ItemCard v-for="item in filtered.slice(0, shown)" :key="item.id" type="errand" :item="item" />
        <EmptyState v-if="!filtered.length" title="暂时没有待办差事" text="休息一下，或者自己发一个任务。">
          <RouterLink class="btn btn--ghost" to="/">回到首页</RouterLink>
        </EmptyState>
        <button v-if="shown < filtered.length" type="button" class="btn btn--ghost load-more" @click="shown += 6">
          再看一些（还有 {{ filtered.length - shown }} 条）
        </button>
      </template>
    </section>

    <AppModal
      :open="showPublish" title="托一件小事给同学" subtitle="写下地点与酬劳，剩下的交给校园里的人。"
      eyebrow="02 / ERRAND WALL" confirm-text="发布任务" wide
      @update:open="showPublish = $event" @confirm="submit"
    >
      <form class="form-grid" novalidate @submit.prevent>
        <label class="field field--wide" :class="{ 'has-error': errors.title }"><span>任务标题</span><input v-model="form.title" maxlength="40" placeholder="例如：本科快递站代取三件快递"><small class="field-error">{{ errors.title }}</small></label>
        <label class="field"><span>分类</span><select v-model="form.category"><option v-for="c in SEED.categories.errand" :key="c">{{ c }}</option></select></label>
        <label class="field"><span>悬赏积分</span><input v-model.number="form.reward" type="number" min="10" max="500"></label>
        <label class="field" :class="{ 'has-error': errors.place }"><span>地点 / 路线</span><input v-model="form.place" list="campus-places" maxlength="40" placeholder="例如：本科快递站 → C7 宿舍"><small class="field-error">{{ errors.place }}</small></label>
        <label class="field field--wide"><span class="inline-label">送达方式</span><label class="check-line"><input v-model="form.doorstep" type="checkbox"><span>送上门（送到宿舍门口）</span></label></label>
        <label class="field"><span>截止时间</span><select v-model.number="form.deadlineHours"><option :value="2">2 小时后</option><option :value="4">4 小时后</option><option :value="8">8 小时后</option><option :value="24">明天此时</option></select></label>
        <label class="field field--wide" :class="{ 'has-error': errors.desc }"><span>详细说明</span><textarea v-model="form.desc" rows="4" placeholder="取件码、送达位置、注意事项…"></textarea><small class="field-error">{{ errors.desc }}</small></label>
        <div class="field field--wide"><span>任务照片</span><ImagePicker v-model="form.image" :fallback="SEED.images.parcel" /></div>
        <label class="field field--wide"><span class="inline-label">发布身份</span><label class="check-line"><input v-model="form.anonymous" type="checkbox"><span>匿名发布（前台不显示真实姓名）</span></label></label>
      </form>
    </AppModal>
  </div>
</template>

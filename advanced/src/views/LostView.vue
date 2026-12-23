<script setup>
import { reactive, ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import { useDataStore, useUserStore, useUiStore, SEED } from '../stores'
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
const state = reactive({ category: '全部', kind: '全部', status: '全部', sort: 'latest', q: '' })
const errors = reactive({})
const form = reactive({})
let timer = null

const groups = [
  { key: 'category', label: '分类', options: ['全部', ...SEED.categories.lost] },
  { key: 'kind', label: '类型', options: ['全部', '寻物', '拾物'] },
  { key: 'status', label: '状态', options: ['全部', ...SEED.statuses.lost] }
]
const sortOptions = [
  { value: 'latest', label: '按时间排序' },
  { value: 'reward', label: '按悬赏排序' }
]

const filtered = computed(() => {
  const q = state.q.trim().toLowerCase()
  const list = dataStore.lost.filter((x) => {
    if (state.category !== '全部' && x.category !== state.category) return false
    if (state.kind !== '全部' && x.kind !== state.kind) return false
    if (state.status !== '全部' && x.status !== state.status) return false
    if (q) {
      const hay = [x.title, x.desc, x.place, (x.tags || []).join('')].join(' ').toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
  return list.sort((a, b) => state.sort === 'reward'
    ? (b.reward || 0) - (a.reward || 0)
    : new Date(b.date || b.createdAt) - new Date(a.date || a.createdAt))
})

watch(state, () => { shown.value = 6 }, { deep: true })
onMounted(() => { timer = window.setTimeout(() => { loading.value = false }, 380) })
onBeforeUnmount(() => { if (timer) window.clearTimeout(timer) })

function resetForm() {
  Object.assign(form, {
    kind: '寻物', category: SEED.categories.lost[0], title: '', place: '', reward: 60,
    desc: '', image: SEED.images.card, date: new Date().toISOString().slice(0, 10),
    question: '', answer: '', anonymous: false
  })
  Object.keys(errors).forEach((k) => delete errors[k])
}
function openPublish() {
  if (!userStore.requireAuth('发布失物信息')) return
  resetForm()
  showPublish.value = true
}
async function submit() {
  Object.keys(errors).forEach((k) => delete errors[k])
  ;['title', 'place', 'desc', 'question', 'answer'].forEach((key) => {
    if (!String(form[key] || '').trim()) errors[key] = '这一项不能为空'
  })
  if (Object.keys(errors).length) { ui.toast('请把必填项补充完整', 'warn'); return }
  const record = await dataStore.addItem('lost', {
    kind: form.kind, category: form.category, title: form.title.trim(),
    place: form.place.trim(), reward: Number(form.reward) || 0,
    desc: form.desc.trim(), image: await dataStore.resolveImage(form.image || SEED.images.card),
    date: form.date || new Date().toISOString().slice(0, 10),
    question: form.question.trim(), answer: form.answer.trim(),
    tags: ['新发布', form.category], status: '待认领',
    anonymous: !!form.anonymous,
    owner: userStore.session.username, ownerId: userStore.session.id
  })
  if (!record) return
  showPublish.value = false
  ui.toast('启事已发布，愿它早日物归原主')
  router.push({ name: 'detail', params: { type: 'lost', id: record.id } })
}
</script>

<template>
  <div class="container">
    <section class="page-intro">
      <div>
        <span class="eyebrow">01 / LOST & FOUND</span>
        <h1>失物<em>招领</em></h1>
        <p>一件物品背后总有一段小小的故事。描述细节、回答问题，让它回到主人身边。</p>
      </div>
      <div class="page-intro-side">
        <span class="count-note">共 {{ filtered.length }} 条</span>
        <button type="button" class="btn btn--primary" @click="openPublish">写一张寻物启事</button>
      </div>
    </section>

    <FilterBar
      v-model="state"
      v-model:sort-value="state.sort"
      v-model:search-value="state.q"
      :groups="groups"
      :sort-options="sortOptions"
      :show-search="true"
    />

    <section class="list-section">
      <Skeleton v-if="loading" :count="4" />
      <template v-else>
        <ItemCard v-for="item in filtered.slice(0, shown)" :key="item.id" type="lost" :item="item" />
        <EmptyState v-if="!filtered.length" title="这里还没有匹配的失物" text="换个分类或关键词，也许它就在别处。">
          <RouterLink class="btn btn--ghost" to="/">回到首页</RouterLink>
        </EmptyState>
        <button v-if="shown < filtered.length" type="button" class="btn btn--ghost load-more" @click="shown += 6">
          再看一些（还有 {{ filtered.length - shown }} 条）
        </button>
      </template>
    </section>

    <AppModal
      :open="showPublish" title="写一张寻物启事" subtitle="细节越具体，越容易找到它。"
      eyebrow="01 / LOST & FOUND" confirm-text="发布启事" wide
      @update:open="showPublish = $event" @confirm="submit"
    >
      <form class="form-grid" novalidate @submit.prevent>
        <label class="field" :class="{ 'has-error': errors.kind }"><span>类型</span><select v-model="form.kind"><option>寻物</option><option>拾物</option></select></label>
        <label class="field" :class="{ 'has-error': errors.category }"><span>分类</span><select v-model="form.category"><option v-for="c in SEED.categories.lost" :key="c">{{ c }}</option></select></label>
        <label class="field field--wide" :class="{ 'has-error': errors.title }"><span>标题</span><input v-model="form.title" maxlength="40" placeholder="例如：图书馆自习室捡到一卡通"><small class="field-error">{{ errors.title }}</small></label>
        <label class="field" :class="{ 'has-error': errors.place }"><span>地点</span><input v-model="form.place" list="campus-places" maxlength="30" placeholder="例如：图书馆三楼自习室"><small class="field-error">{{ errors.place }}</small></label>
        <label class="field"><span>悬赏积分</span><input v-model.number="form.reward" type="number" min="0" max="1000"></label>
        <label class="field field--wide" :class="{ 'has-error': errors.desc }"><span>详细描述</span><textarea v-model="form.desc" rows="4" placeholder="写下颜色、贴纸、磨损等识别细节"></textarea><small class="field-error">{{ errors.desc }}</small></label>
        <div class="field field--wide"><span>物品照片</span><ImagePicker v-model="form.image" :fallback="SEED.images.card" /></div>
        <label class="field"><span>日期</span><input v-model="form.date" type="date"></label>
        <label class="field" :class="{ 'has-error': errors.question }"><span>认领特征问题</span><input v-model="form.question" maxlength="50" placeholder="例如：卡片背面贴纸是什么？"><small class="field-error">{{ errors.question }}</small></label>
        <label class="field" :class="{ 'has-error': errors.answer }"><span>正确答案</span><input v-model="form.answer" maxlength="30" placeholder="例如：银杏叶"><small class="field-error">{{ errors.answer }}</small></label>
        <label class="field field--wide"><span class="inline-label">发布身份</span><label class="check-line"><input v-model="form.anonymous" type="checkbox"><span>匿名发布（前台不显示真实姓名）</span></label></label>
      </form>
    </AppModal>
  </div>
</template>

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
const favOnly = ref(false)
const state = reactive({ category: '全部', sort: 'default', q: '' })
const errors = reactive({})
const form = reactive({})
let timer = null

const groups = [{ key: 'category', label: '分类', options: ['全部', ...SEED.categories.idle] }]
const sortOptions = [
  { value: 'default', label: '综合排序' },
  { value: 'asc', label: '价格从低到高' },
  { value: 'desc', label: '价格从高到低' }
]

const filtered = computed(() => {
  const q = state.q.trim().toLowerCase()
  const list = dataStore.idle.filter((x) => {
    if (state.category !== '全部' && x.category !== state.category) return false
    if (favOnly.value && !dataStore.isFavorite(x.id)) return false
    if (q) {
      const hay = [x.title, x.desc, x.place, (x.tags || []).join('')].join(' ').toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
  if (state.sort === 'asc') return list.sort((a, b) => a.price - b.price)
  if (state.sort === 'desc') return list.sort((a, b) => b.price - a.price)
  return list
})

watch([state, favOnly], () => { shown.value = 6 })
onMounted(() => { timer = window.setTimeout(() => { loading.value = false }, 380) })
onBeforeUnmount(() => { if (timer) window.clearTimeout(timer) })

function resetForm() {
  Object.assign(form, {
    title: '', category: SEED.categories.idle[0], price: 30, place: '',
    deduct: 0.5, desc: '', image: SEED.images.book, anonymous: false
  })
  Object.keys(errors).forEach((k) => delete errors[k])
}
function openPublish() {
  if (!userStore.requireAuth('上架闲置物品')) return
  resetForm()
  showPublish.value = true
}
async function submit() {
  Object.keys(errors).forEach((k) => delete errors[k])
  ;['title', 'place', 'desc'].forEach((key) => {
    if (!String(form[key] || '').trim()) errors[key] = '这一项不能为空'
  })
  if (Object.keys(errors).length) { ui.toast('请把必填项补充完整', 'warn'); return }
  const record = await dataStore.addItem('idle', {
    title: form.title.trim(), category: form.category, place: form.place.trim(),
    price: Number(form.price) || 1, deduct: Number(form.deduct) || 0.5,
    desc: form.desc.trim(), image: await dataStore.resolveImage(form.image || SEED.images.book),
    tags: ['新上架', form.category], status: '在售',
    anonymous: !!form.anonymous,
    owner: userStore.session.username, ownerId: userStore.session.id,
    credit: creditScore(userStore.session.credit)
  })
  if (!record) return
  showPublish.value = false
  ui.toast('旧物已上架，等待有缘人')
  router.push({ name: 'detail', params: { type: 'idle', id: record.id } })
}
async function toggleFavorite(id) {
  const added = await dataStore.toggleFavorite(id)
  ui.toast(added ? '已放进我的收藏' : '已取消收藏')
}
</script>

<template>
  <div class="container">
    <section class="page-intro">
      <div>
        <span class="eyebrow">03 / IDLE CORNER</span>
        <h1>校园<em>闲置</em></h1>
        <p>教材、数码、生活好物。写清成色与故事，它会被温柔对待。</p>
      </div>
      <div class="page-intro-side">
        <span class="count-note">共 {{ filtered.length }} 条</span>
        <button type="button" class="btn btn--primary" @click="openPublish">上架一件旧物</button>
      </div>
    </section>

    <FilterBar
      v-model="state"
      v-model:sort-value="state.sort"
      v-model:search-value="state.q"
      :groups="groups"
      :sort-options="sortOptions"
      :show-search="true"
      :show-fav="true"
      :fav-active="favOnly"
      @toggle-fav="favOnly = !favOnly"
    />

    <section class="list-section">
      <Skeleton v-if="loading" :count="6" />
      <template v-else>
        <div class="goods-grid">
          <ItemCard v-for="item in filtered.slice(0, shown)" :key="item.id" type="idle" :item="item" @favorite="toggleFavorite" />
        </div>
        <EmptyState v-if="!filtered.length" title="这里还没有合适的旧物" text="换个分类看看，或把手边的旧物上架。">
          <RouterLink class="btn btn--ghost" to="/">回到首页</RouterLink>
        </EmptyState>
        <button v-if="shown < filtered.length" type="button" class="btn btn--ghost load-more" @click="shown += 6">
          再看一些（还有 {{ filtered.length - shown }} 条）
        </button>
      </template>
    </section>

    <AppModal
      :open="showPublish" title="让旧物去往新主人" subtitle="写清成色与故事，它会被温柔对待。"
      eyebrow="03 / IDLE CORNER" confirm-text="确认上架" wide
      @update:open="showPublish = $event" @confirm="submit"
    >
      <form class="form-grid" novalidate @submit.prevent>
        <label class="field field--wide" :class="{ 'has-error': errors.title }"><span>物品名称</span><input v-model="form.title" maxlength="40" placeholder="例如：《设计心理学》精装版"><small class="field-error">{{ errors.title }}</small></label>
        <label class="field"><span>分类</span><select v-model="form.category"><option v-for="c in SEED.categories.idle" :key="c">{{ c }}</option></select></label>
        <label class="field"><span>价格（元）</span><input v-model.number="form.price" type="number" min="1" max="5000"></label>
        <label class="field" :class="{ 'has-error': errors.place }"><span>所在位置</span><input v-model="form.place" list="campus-places" maxlength="30" placeholder="例如：C7 宿舍"><small class="field-error">{{ errors.place }}</small></label>
        <label class="field"><span>积分抵扣比例</span><select v-model.number="form.deduct"><option :value="0.3">30%</option><option :value="0.5">50%</option><option :value="0.6">60%</option></select></label>
        <label class="field field--wide" :class="{ 'has-error': errors.desc }"><span>描述</span><textarea v-model="form.desc" rows="4" placeholder="购入时间、使用痕迹、附赠的小东西…"></textarea><small class="field-error">{{ errors.desc }}</small></label>
        <div class="field field--wide"><span>物品照片</span><ImagePicker v-model="form.image" :fallback="SEED.images.book" /></div>
        <label class="field field--wide"><span class="inline-label">发布身份</span><label class="check-line"><input v-model="form.anonymous" type="checkbox"><span>匿名发布（前台不显示真实姓名）</span></label></label>
      </form>
    </AppModal>
  </div>
</template>

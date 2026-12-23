<script setup>
import { computed } from 'vue'
import { useUiStore, useDataStore, useUserStore, formatDate, timeLeft, statusClass } from '../stores'

const props = defineProps({
  type: { type: String, required: true },
  item: { type: Object, required: true }
})
const emit = defineEmits(['favorite'])

const ui = useUiStore()
const dataStore = useDataStore()
const userStore = useUserStore()

const detailTo = computed(() => ({ name: 'detail', params: { type: props.type, id: props.item.id } }))
const shortDesc = computed(() => {
  const s = String(props.item.desc || '')
  const n = props.type === 'idle' ? 52 : 86
  return s.length > n ? s.slice(0, n) + '…' : s
})
const left = computed(() => timeLeft(props.item.deadline, ui.now))
const isFav = computed(() => dataStore.isFavorite(props.item.id))
const deductPoints = computed(() => Math.round((props.item.price || 0) * (props.item.deduct || 0) * 10))

function imgError(e) {
  e.target.classList.add('is-broken')
  e.target.setAttribute('alt', '')
}
function onFav() {
  if (!userStore.requireAuth('收藏喜欢的旧物')) return
  emit('favorite', props.item.id)
}
</script>

<template>
  <!-- 失物招领：编辑式列表行 -->
  <article v-if="type === 'lost'" class="item-row">
    <RouterLink class="row-media" :to="detailTo" :aria-label="`查看 ${item.title}`">
      <div class="media"><img :src="item.image" :alt="item.title" loading="lazy" decoding="async" @error="imgError"><span class="media-note" aria-hidden="true">校园生活志 · CAMPUS</span></div>
    </RouterLink>
    <div class="row-body">
      <div class="row-meta"><span class="eyebrow">{{ item.kind }} · {{ item.category }}</span><time>{{ formatDate(item.date || item.createdAt) }}</time></div>
      <h3><RouterLink :to="detailTo">{{ item.title }}</RouterLink></h3>
      <p>{{ shortDesc }}</p>
      <div class="row-tags"><span v-for="tag in item.tags || []" :key="tag">#{{ tag }}</span></div>
      <div class="row-foot">
        <span class="place">{{ item.place }}</span>
        <span class="reward">悬赏 <b>{{ item.reward }}</b> 积分</span>
        <span class="status-badge" :class="statusClass(item.status)"><i aria-hidden="true"></i>{{ item.status }}</span>
      </div>
    </div>
  </article>

  <!-- 跑腿任务：带倒计时 -->
  <article v-else-if="type === 'errand'" class="task-row">
    <RouterLink class="task-media" :to="detailTo" :aria-label="`查看 ${item.title}`">
      <div class="media"><img :src="item.image" :alt="item.title" loading="lazy" decoding="async" @error="imgError"><span class="media-note" aria-hidden="true">校园生活志 · CAMPUS</span></div>
    </RouterLink>
    <div class="task-body">
      <div class="row-meta"><span class="eyebrow">{{ item.category }} · {{ item.place }}</span><span class="credit">信用 {{ item.credit || 4.8 }}</span></div>
      <h3><RouterLink :to="detailTo">{{ item.title }}</RouterLink></h3>
      <p>{{ shortDesc }}</p>
      <div class="task-foot">
        <span class="countdown" :class="{ 'is-urgent': left.urgent, 'is-expired': left.expired }">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>{{ left.text }}
        </span>
        <span class="reward-badge">+{{ item.reward }} <small>积分</small></span>
        <span class="status-badge" :class="statusClass(item.status)"><i aria-hidden="true"></i>{{ item.status }}</span>
      </div>
    </div>
  </article>

  <!-- 校园闲置：错落网格卡片 -->
  <article v-else class="goods-card">
    <div class="goods-media-wrap">
      <RouterLink :to="detailTo" :aria-label="`查看 ${item.title}`">
        <div class="media media--tall"><img :src="item.image" :alt="item.title" loading="lazy" decoding="async" @error="imgError"><span class="media-note" aria-hidden="true">校园生活志 · CAMPUS</span></div>
      </RouterLink>
      <button type="button" class="fav-btn" :class="{ 'is-active': isFav }" :aria-label="`${isFav ? '取消收藏' : '收藏'} ${item.title}`" :aria-pressed="isFav ? 'true' : 'false'" @click="onFav">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-9.4A4.3 4.3 0 0112 8.2a4.3 4.3 0 017.5 2.4C19.5 15.4 12 20 12 20z"/></svg>
      </button>
      <span class="goods-corner">{{ item.category }}</span>
    </div>
    <div class="goods-body">
      <h3><RouterLink :to="detailTo">{{ item.title }}</RouterLink></h3>
      <p>{{ shortDesc }}</p>
      <div class="goods-price"><b>¥{{ item.price }}</b><span>可用 {{ deductPoints }} 积分抵扣</span></div>
      <div class="goods-foot">
        <span class="status-badge" :class="statusClass(item.status)"><i aria-hidden="true"></i>{{ item.status }}</span>
        <span>{{ item.place }}</span>
      </div>
    </div>
  </article>
</template>

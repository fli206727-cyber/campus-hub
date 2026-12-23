<script setup>
import { ref, computed } from 'vue'
import { useDataStore, useWalletStore, SEED, formatDate } from '../stores'
import StatBoard from '../components/StatBoard.vue'
import EmptyState from '../components/EmptyState.vue'
import PhotoWall from '../components/PhotoWall.vue'

const dataStore = useDataStore()
const walletStore = useWalletStore()

const keyword = ref('')
const searched = ref(false)
const results = ref([])

const stats = computed(() => dataStore.stats())
const ledger = computed(() => walletStore.ledger)

const feed = computed(() => {
  const all = []
  dataStore.lost.forEach((x) => all.push({ type: 'lost', label: '失物', item: x, time: x.date || x.createdAt }))
  dataStore.errands.forEach((x) => all.push({ type: 'errand', label: '跑腿', item: x, time: x.createdAt }))
  dataStore.idle.forEach((x) => all.push({ type: 'idle', label: '闲置', item: x, time: x.createdAt }))
  return all.sort((a, b) => new Date(b.time) - new Date(a.time)).slice(0, 6)
})

const modules = [
  {
    num: '01', en: 'LOST & FOUND', title: '失物', em: '招领',
    desc: '一卡通、钥匙、耳机……描述细节认领它。答对发布者的小问题，才算是真正的主人。',
    tags: ['认领特征问答', '悬赏积分', '状态机流转'],
    image: SEED.images.card, to: '/lost'
  },
  {
    num: '02', en: 'ERRAND WALL', title: '跑腿', em: '任务墙',
    desc: '快递站太远、下课走不开？把小事托给同学，送上门与倒计时，让校园更便利。',
    tags: ['送上门', '倒计时', '接单结算'],
    image: SEED.images.parcel, to: '/errand'
  },
  {
    num: '03', en: 'IDLE CORNER', title: '校园', em: '闲置角',
    desc: '教材、数码、生活好物。用跑腿赚来的积分抵扣，让旧物去往新的主人手里。',
    tags: ['收藏留言', '积分抵扣', '上架下架'],
    image: SEED.images.book, to: '/idle'
  }
]

function doSearch() {
  const q = keyword.value.trim()
  if (!q) { document.getElementById('global-search-input')?.focus(); return }
  results.value = dataStore.search(q)
  searched.value = true
  window.setTimeout(() => {
    document.getElementById('search-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, 60)
}

function detailTo(type, id) { return { name: 'detail', params: { type, id } } }
</script>

<template>
  <div>
    <section class="hero container">
      <div class="hero-copy">
        <span class="eyebrow"><i aria-hidden="true"></i>CAMPUS LIFE · 校园生活志</span>
        <h1>把校园日常，<br>写成一本<br><em>生活志。</em></h1>
        <p class="lead">可以发布寻物启事、托同学跑腿、把闲置旧物传给下一位主人。三个模块用积分串在一起。</p>
        <form id="global-search-form" class="hero-search" @submit.prevent="doSearch">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M16 16l4 4"/></svg>
          <input id="global-search-input" v-model="keyword" type="search" placeholder="找一卡通？找快递代取？找教材？" aria-label="全局搜索">
          <button type="submit">搜索 →</button>
        </form>
        <div class="hero-links">
          <RouterLink to="/lost">翻看失物招领</RouterLink>
          <RouterLink to="/errand">逛逛任务墙</RouterLink>
          <RouterLink to="/idle">去闲置角</RouterLink>
        </div>
      </div>
      <div class="hero-scene" aria-hidden="true">
        <div class="hero-main"><div class="media"><img :src="SEED.images.campus" alt="校园" loading="lazy"><span class="media-note">校园</span></div></div>
        <div class="hero-sub"><div class="media"><img :src="SEED.images.library" alt="图书馆" loading="lazy"><span class="media-note">图书馆</span></div></div>
        <div class="hero-stamp"><span>志</span><small>校园生活志</small></div>
        <svg class="hero-scribble" viewBox="0 0 160 80"><path d="M4 60c30-38 62-50 96-42 22 5 38 18 56 34"/></svg>
      </div>
    </section>

    <div class="ticker" aria-hidden="true">
      <div class="container ticker-row">
        <span>LOST & FOUND</span><span>失物招领</span><span>ERRAND WALL</span><span>跑腿任务</span><span>IDLE CORNER</span><span>校园闲置</span>
      </div>
    </div>

    <PhotoWall />

    <!-- 全局搜索结果 -->
    <section v-if="searched" id="search-results" class="search-results section container">
      <div class="search-head">
        <span class="eyebrow">SEARCH RESULT</span>
        <h2>关于「{{ keyword }}」，找到 <em>{{ results.length }}</em> 条</h2>
      </div>
      <EmptyState v-if="!results.length" title="没有找到相关内容" text="试试「图书馆」「快递」「教材」这样的词。">
        <RouterLink class="btn btn--ghost" to="/">回到首页</RouterLink>
      </EmptyState>
      <div v-else class="search-list">
        <RouterLink v-for="r in results.slice(0, 12)" :key="r.type + r.item.id" class="search-hit" :to="detailTo(r.type, r.item.id)">
          <span class="eyebrow">{{ r.label }}</span>
          <strong>{{ r.item.title }}</strong>
          <span>{{ String(r.item.desc || '').slice(0, 44) }}</span>
          <b aria-hidden="true">→</b>
        </RouterLink>
      </div>
    </section>

    <section class="section container">
      <div class="section-head">
        <div><span class="eyebrow">THREE CHAPTERS · 三个章节</span><h2>校园生活的<em>三种打开方式</em></h2></div>
        <p>从找回一件小东西，到帮彼此跑一趟腿，再到把旧物交给下一位主人。</p>
      </div>
      <RouterLink v-for="m in modules" :key="m.num" class="module-feature" :to="m.to">
        <div class="module-num">{{ m.num }}<span>{{ m.en }}</span></div>
        <div class="module-text">
          <h2>{{ m.title }}<em>{{ m.em }}</em></h2>
          <p>{{ m.desc }}</p>
          <ul class="module-tags"><li v-for="t in m.tags" :key="t">{{ t }}</li></ul>
          <span class="arrow-link">进入这一章 <span>→</span></span>
        </div>
        <div class="module-visual"><div class="media"><img :src="m.image" :alt="m.title + m.em" loading="lazy"><span class="media-note">校园生活志</span></div></div>
      </RouterLink>
    </section>

    <StatBoard :stats="stats" :ledger="ledger" />

    <section class="section container">
      <div class="section-head">
        <div><span class="eyebrow">LATEST · 最新动态</span><h2>此刻的<em>校园</em></h2></div>
        <p>刚刚发生的小事，也许就与你有关。</p>
      </div>
      <div class="latest-list">
        <RouterLink v-for="row in feed" :key="row.type + row.item.id" class="feed-row" :to="detailTo(row.type, row.item.id)">
          <span class="feed-index">{{ row.label }}</span>
          <span class="feed-title">{{ row.item.title }}</span>
          <span class="feed-place">{{ row.item.place || row.item.category }}</span>
          <time>{{ formatDate(row.time) }}</time>
        </RouterLink>
      </div>
      <div class="loop-flow">
        <div class="loop-step"><b>01</b><h3>寻物悬赏</h3><p>找回失物，发布者用积分表达谢意。</p></div>
        <div class="loop-step"><b>02</b><h3>跑腿赚取</h3><p>帮同学取快递、代买东西，赚到积分。</p></div>
        <div class="loop-step"><b>03</b><h3>闲置抵扣</h3><p>用积分抵扣旧物价格，让好东西继续流转。</p></div>
      </div>
      <p class="loop-quote">“一份积分，串起失物、跑腿和闲置。”</p>
    </section>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useDataStore } from '../stores'

const dataStore = useDataStore()

function pick(list, type, tag) {
  return list.slice(0, 4).map((item) => ({
    type,
    id: item.id,
    tag,
    title: item.title,
    meta: item.place || item.category || '',
    image: item.image,
    url: { name: 'detail', params: { type, id: item.id } }
  }))
}

const cards = computed(() => [
  ...pick(dataStore.lost, 'lost', '失物'),
  ...pick(dataStore.errands, 'errand', '跑腿'),
  ...pick(dataStore.idle, 'idle', '闲置')
])
const doubled = computed(() => [...cards.value, ...cards.value])

function imgError(e) {
  e.target.classList.add('is-broken')
  e.target.setAttribute('alt', '')
}
</script>

<template>
  <section class="gallery section container" aria-labelledby="gallery-title">
    <div class="section-head">
      <div><span class="eyebrow">GALLERY / 校园剪影</span><h2 id="gallery-title">校园里的<em>那些瞬间</em></h2></div>
      <p>失物、跑腿、闲置——每一张照片背后，都是一件正在发生的小事。</p>
    </div>
    <div class="gallery-viewport">
      <div class="gallery-track">
        <RouterLink
          v-for="(c, i) in doubled"
          :key="c.type + c.id + '-' + i"
          class="gallery-card"
          :to="c.url"
          :aria-label="`查看 ${c.title}`"
        >
          <div class="gallery-thumb">
            <img :src="c.image" :alt="c.title" loading="lazy" decoding="async" @error="imgError">
            <span class="gallery-num" aria-hidden="true">{{ String(i % 12 + 1).padStart(2, '0') }} / 12</span>
          </div>
          <div class="gallery-info">
            <span class="gallery-tag">{{ c.tag }}</span>
            <strong>{{ c.title }}</strong>
            <span class="gallery-meta">{{ c.meta }}</span>
          </div>
        </RouterLink>
      </div>
    </div>
  </section>
</template>

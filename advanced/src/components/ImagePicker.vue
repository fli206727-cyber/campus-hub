<script setup>
import { computed, ref } from 'vue'
import { SEED, useUiStore } from '../stores'

const props = defineProps({
  modelValue: { type: String, default: '' },
  fallback: { type: String, default: '' }
})
const emit = defineEmits(['update:modelValue'])
const ui = useUiStore()
const photo = ref('')

const current = computed(() => props.modelValue || props.fallback)

function select(url) {
  photo.value = ''
  emit('update:modelValue', url)
}

/** FileReader + canvas 缩放到宽 ≤720px、JPEG 0.7，避免 localStorage 爆仓 */
function onFile(e) {
  const file = e.target.files && e.target.files[0]
  if (!file) return
  if (!/^image\//.test(file.type)) { ui.toast('请选择图片文件', 'warn'); return }
  const reader = new FileReader()
  reader.onerror = () => ui.toast('照片读取失败，请换一张试试', 'warn')
  reader.onload = () => {
    const img = new Image()
    img.onerror = () => ui.toast('照片处理失败，请换一张试试', 'warn')
    img.onload = () => {
      try {
        const scale = Math.min(1, 720 / img.width)
        const w = Math.max(1, Math.round(img.width * scale))
        const h = Math.max(1, Math.round(img.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, w, h)
        ctx.drawImage(img, 0, 0, w, h)
        const dataUrl = canvas.toDataURL('image/jpeg', 0.7)
        photo.value = dataUrl
        emit('update:modelValue', dataUrl)
        ui.toast('照片已添加')
      } catch {
        ui.toast('照片处理失败，请换一张试试', 'warn')
      }
    }
    img.src = reader.result
  }
  reader.readAsDataURL(file)
}

function imgError(e) { e.target.classList.add('is-broken') }
</script>

<template>
  <div class="image-picker">
    <div class="picker-grid">
      <label class="picker-tile picker-tile--camera" :class="{ 'has-photo': photo }" title="拍照或从相册选择">
        <input type="file" accept="image/*" capture="environment" class="picker-file" tabindex="-1" @change="onFile">
        <img v-if="photo" :src="photo" alt="已拍摄的照片">
        <span v-else class="picker-cam" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 8h3l1.5-2h7L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.4"/></svg></span>
        <span class="picker-name">{{ photo ? '已拍摄' : '拍照 / 上传' }}</span>
      </label>
      <button
        v-for="(url, key) in SEED.images" :key="key"
        type="button" class="picker-tile"
        :class="{ 'is-selected': !photo && current === url }"
        :aria-pressed="!photo && current === url ? 'true' : 'false'"
        @click="select(url)"
      >
        <img :src="url" :alt="SEED.imageNames[key] || key" loading="lazy" @error="imgError">
        <span class="picker-name">{{ SEED.imageNames[key] || key }}</span>
      </button>
    </div>
    <p class="picker-tip">可拍照、可从上方选一张，也可以不选（将使用默认配图）。</p>
  </div>
</template>

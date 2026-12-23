<script setup>
import { reactive } from 'vue'
import { useDataStore, useUiStore, SEED } from '../stores'

const dataStore = useDataStore()
const ui = useUiStore()
const errors = reactive({})
const form = reactive({ name: '', contact: '', type: '功能建议', content: '' })

async function submit() {
  Object.keys(errors).forEach((k) => delete errors[k])
  ;['name', 'contact', 'type', 'content'].forEach((key) => {
    if (!String(form[key] || '').trim()) errors[key] = '这一项不能为空'
  })
  const contact = String(form.contact || '').trim()
  const isPhone = /^1\d{10}$/.test(contact)
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)
  if (contact && !isPhone && !isEmail) errors.contact = '请填写手机号或邮箱'
  const content = String(form.content || '').trim()
  if (content && content.length < 10) errors.content = '再多写几句吧（至少 10 个字）'
  if (Object.keys(errors).length) { ui.toast('请把表单填写完整', 'warn'); return }

  const row = await dataStore.addFeedback({
    name: form.name.trim(), contact, type: form.type, content
  })
  if (!row) return
  form.name = ''
  form.contact = ''
  form.content = ''
  ui.confirm({
    title: '已经收到啦',
    message: `感谢你的建议！反馈编号 ${row.id}，我们会在 3 个工作日内阅读。`,
    confirmText: '好的',
    cancelText: '继续逛逛'
  })
}
</script>

<template>
  <div class="container feedback-page">
    <aside class="feedback-side">
      <span class="eyebrow">WRITE TO US · 意见反馈</span>
      <h1>让这本生活志<br><em>变得更好</em></h1>
      <p>发现了 bug？想到一个新功能？或者只是想说一句谢谢——都欢迎写下来。每一条反馈都会被认真阅读。</p>
      <div class="media"><img :src="SEED.images.walkway" alt="校园校道" loading="lazy"><span class="media-note" aria-hidden="true">校园生活志 · CAMPUS</span></div>
    </aside>

    <section class="feedback-form-wrap">
      <span class="eyebrow">FEEDBACK FORM</span>
      <h2 class="feedback-form-title">写下你的想法</h2>
      <form class="feedback-form" novalidate @submit.prevent="submit">
        <label class="field" :class="{ 'has-error': errors.name }"><span>称呼</span><input v-model="form.name" placeholder="怎么称呼你？"><small class="field-error">{{ errors.name }}</small></label>
        <label class="field" :class="{ 'has-error': errors.contact }"><span>联系方式</span><input v-model="form.contact" placeholder="手机号或邮箱，便于回访"><small class="field-error">{{ errors.contact }}</small></label>
        <label class="field" :class="{ 'has-error': errors.type }"><span>反馈类型</span><select v-model="form.type"><option>功能建议</option><option>问题反馈</option><option>内容纠错</option><option>其他</option></select><small class="field-error">{{ errors.type }}</small></label>
        <label class="field" :class="{ 'has-error': errors.content }"><span>详细内容</span><textarea v-model="form.content" rows="6" placeholder="至少 10 个字，描述得越具体越好…"></textarea><small class="field-error">{{ errors.content }}</small></label>
        <button type="submit" class="btn btn--primary">提交反馈</button>
        <p class="feedback-note">{{ dataStore.online ? '反馈会提交到校园生活志后端，管理员可在后台查看。' : '反馈会保存在本机浏览器中，仅用于本地演示。' }}</p>
      </form>
    </section>
  </div>
</template>

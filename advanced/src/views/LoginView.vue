<script setup>
import { reactive, ref, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore, useUiStore } from '../stores'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const ui = useUiStore()

const tab = ref('login')
const submitting = ref(false)
const errors = reactive({})
const loginForm = reactive({ username: '', password: '' })
const registerForm = reactive({ username: '', studentId: '', confirmId: '' })

const redirect = computed(() => {
  const r = route.query.redirect
  const value = Array.isArray(r) ? r[0] : r
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('/login') ? value : '/'
})

function switchTab(name) {
  tab.value = name
  Object.keys(errors).forEach((k) => delete errors[k])
}
async function submitLogin() {
  Object.keys(errors).forEach((k) => delete errors[k])
  if (!loginForm.username.trim()) errors.username = '请填写姓名或学号'
  if (!loginForm.password.trim()) errors.password = '请填写密码'
  if (Object.keys(errors).length) return
  submitting.value = true
  try {
    const res = await authStore.login(loginForm.username, loginForm.password)
    if (!res.ok) {
      errors.password = res.message
      ui.toast(res.message, 'error')
      return
    }
    ui.toast(`欢迎回来，${res.user.username}`)
    router.push(redirect.value)
  } finally {
    submitting.value = false
  }
}
async function submitRegister() {
  Object.keys(errors).forEach((k) => delete errors[k])
  if (!registerForm.username.trim()) errors.username = '请填写姓名'
  if (!registerForm.studentId.trim()) errors.studentId = '请填写学号 / 工号'
  else if (!/^\d{11}$/.test(registerForm.studentId)) errors.studentId = '学号 / 工号应为 11 位数字'
  if (registerForm.confirmId !== registerForm.studentId) errors.confirmId = '两次输入的学号 / 工号不一致'
  if (Object.keys(errors).length) return
  submitting.value = true
  try {
    const res = await authStore.register({
      username: registerForm.username,
      studentId: registerForm.studentId,
      password: registerForm.studentId
    })
    if (!res.ok) {
      // 未在注册名单 / 姓名与学号不匹配：把原因标在学号 / 工号输入框下方
      errors.studentId = res.message
      ui.toast(res.message, 'error')
      return
    }
    ui.toast(res.message || '注册成功，赠送 70 积分')
    router.push(redirect.value)
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="container auth-page">
    <aside class="auth-aside">
      <span class="eyebrow auth-aside-eyebrow">MEMBERS ONLY · 校园通行证</span>
      <h1 class="auth-intro">欢迎回到<em>生活志</em></h1>
      <p class="auth-lead">登录后可发布启事、认领失物、接下差事、收藏旧物，让积分在校园里流动起来。</p>
      <blockquote class="auth-quote">“每一次小小的帮忙，都会在某处回到你身上。”</blockquote>
      <div class="auth-demo">
        <span class="auth-demo-label">DEMO ACCOUNT · 演示账号</span>
        <span class="auth-demo-name">李婕 / 20260000001</span>
        <span class="auth-demo-tip">学号 / 工号即密码，可直接登录体验。</span>
      </div>
    </aside>

    <section class="auth-panel">
      <div class="auth-tabs" role="tablist" aria-label="登录与注册">
        <button type="button" role="tab" :aria-selected="tab === 'login' ? 'true' : 'false'" :class="{ 'is-active': tab === 'login' }" @click="switchTab('login')">登录</button>
        <button type="button" role="tab" :aria-selected="tab === 'register' ? 'true' : 'false'" :class="{ 'is-active': tab === 'register' }" @click="switchTab('register')">注册</button>
      </div>

      <form v-if="tab === 'login'" class="auth-form" novalidate @submit.prevent="submitLogin">
        <label class="field" :class="{ 'has-error': errors.username }"><span>姓名 / 学号 / 工号</span><input v-model="loginForm.username" autocomplete="username" placeholder="例如：李婕"><small class="field-error">{{ errors.username }}</small></label>
        <label class="field" :class="{ 'has-error': errors.password }"><span>密码</span><input v-model="loginForm.password" type="password" autocomplete="current-password" placeholder="默认密码即学号 / 工号"><small class="field-error">{{ errors.password }}</small></label>
        <button type="submit" class="btn btn--primary" :disabled="submitting">登录校园生活志</button>
        <p class="auth-form-note">仅限本校在册学生与教职工：姓名需与 11 位学号 / 工号一致。还没有账号？<button type="button" class="text-link" style="border:0;background:transparent" @click="switchTab('register')">注册一个新账号</button>，立得 70 积分。</p>
      </form>

      <form v-else class="auth-form" novalidate @submit.prevent="submitRegister">
        <label class="field" :class="{ 'has-error': errors.username }"><span>姓名</span><input v-model="registerForm.username" placeholder="你的真实姓名"><small class="field-error">{{ errors.username }}</small></label>
        <label class="field" :class="{ 'has-error': errors.studentId }"><span>学号 / 工号（11 位，即密码）</span><input v-model="registerForm.studentId" inputmode="numeric" maxlength="11" placeholder="11 位数字"><small class="field-error">{{ errors.studentId }}</small></label>
        <label class="field" :class="{ 'has-error': errors.confirmId }"><span>确认学号 / 工号</span><input v-model="registerForm.confirmId" inputmode="numeric" maxlength="11" placeholder="再输入一次学号 / 工号"><small class="field-error">{{ errors.confirmId }}</small></label>
        <button type="submit" class="btn btn--primary" :disabled="submitting">注册并领取 70 积分</button>
        <p class="auth-form-note">仅限本校在册学生与教职工注册：姓名需与 11 位学号 / 工号一致（快递员、保洁员、保安等校园员工使用工号，管理员使用专属工号）。若无法注册，请联系辅导员、所在学院或相关职能部门（管理员）核对名单。注册后密码默认为学号 / 工号，可在演示环境直接使用。</p>
      </form>
    </section>
  </div>
</template>

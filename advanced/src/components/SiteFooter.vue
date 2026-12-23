<script setup>
import { useUiStore } from '../stores'
const ui = useUiStore()
</script>

<template>
  <footer class="site-footer">
    <div class="container footer-grid">
      <div class="footer-brand">
        <span class="eyebrow">CAMPUS LIFE · 校园生活志</span>
        <h2>把校园日常，<br><em>写成一本生活志。</em></h2>
        <p>失物招领、跑腿任务、校园闲置——三个模块，一套积分。<br>作者：李婕</p>
      </div>
      <div class="footer-col">
        <h3>漫游目录</h3>
        <RouterLink to="/lost">失物招领</RouterLink>
        <RouterLink to="/errand">跑腿任务墙</RouterLink>
        <RouterLink to="/idle">校园闲置</RouterLink>
        <RouterLink to="/profile">个人中心</RouterLink>
      </div>
      <div class="footer-col">
        <h3>关于本站</h3>
        <RouterLink to="/feedback">意见反馈</RouterLink>
        <RouterLink to="/login">登录与注册</RouterLink>
        <span class="footer-quiet">原生 HTML / CSS / JavaScript</span>
      </div>
      <div class="footer-col footer-loop">
        <h3>积分闭环</h3>
        <p><b>寻物悬赏</b> → <b>跑腿赚取</b> → <b>闲置抵扣</b></p>
        <span class="footer-quiet">寻物悬赏 → 跑腿赚取 → 闲置抵扣</span>
      </div>
    </div>
    <div class="container footer-bottom">
      <span>© 2026 校园生活志 · 李婕</span>
      <span>Vue 3 进阶版 · {{ ui.theme === 'dark' ? '夜读模式' : '日光模式' }}</span>
    </div>
  </footer>
</template>

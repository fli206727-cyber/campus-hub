<script setup>
import EmptyState from '../components/EmptyState.vue'
</script>

<template>
  <div class="container section">
    <EmptyState title="这一页走丢了" text="它可能被认领、下架，或者从来没有存在过。回首页重新出发吧。">
      <RouterLink class="btn btn--primary" to="/">回到首页</RouterLink>
    </EmptyState>
  </div>
</template>

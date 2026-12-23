<script setup>
defineProps({
  title: { type: String, default: '这里暂时空空的' },
  text: { type: String, default: '换一个关键词，或者去别处走走。' }
})
</script>

<template>
  <div class="empty-state">
    <div class="empty-illustration" aria-hidden="true"><span></span><span></span><span></span></div>
    <h3>{{ title }}</h3>
    <p>{{ text }}</p>
    <slot />
  </div>
</template>

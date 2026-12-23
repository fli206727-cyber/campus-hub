<script setup>
defineProps({ count: { type: Number, default: 4 } })
</script>

<template>
  <div aria-hidden="true">
    <div v-for="n in count" :key="n" class="skeleton-row">
      <span class="sk-media"></span>
      <span class="sk-lines"><i></i><i></i><i></i></span>
    </div>
  </div>
</template>

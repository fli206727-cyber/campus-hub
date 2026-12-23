<script setup>
const props = defineProps({
  groups: { type: Array, default: () => [] },
  modelValue: { type: Object, default: () => ({}) },
  sortOptions: { type: Array, default: () => [] },
  sortValue: { type: String, default: '' },
  searchValue: { type: String, default: '' },
  showSearch: { type: Boolean, default: false },
  showFav: { type: Boolean, default: false },
  favActive: { type: Boolean, default: false },
  publishLabel: { type: String, default: '' }
})
const emit = defineEmits(['update:modelValue', 'update:sortValue', 'update:searchValue', 'toggle-fav', 'publish'])

function pick(group, option) {
  emit('update:modelValue', { ...props.modelValue, [group]: option })
}
</script>

<template>
  <div class="filter-bar">
    <div v-for="group in groups" :key="group.key" class="filter-group">
      <span class="filter-label">{{ group.label }}</span>
      <div class="chip-set">
        <button
          v-for="option in group.options" :key="option"
          type="button" class="chip"
          :class="{ 'is-active': modelValue[group.key] === option }"
          :aria-pressed="modelValue[group.key] === option ? 'true' : 'false'"
          @click="pick(group.key, option)"
        >{{ option }}</button>
      </div>
    </div>

    <label v-if="sortOptions.length" class="field--compact">
      <span>排序</span>
      <select class="filter-select" :value="sortValue" @change="emit('update:sortValue', $event.target.value)">
        <option v-for="opt in sortOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
      </select>
    </label>

    <label v-if="showSearch" class="filter-search">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M16 16l4 4"/></svg>
      <input type="search" :value="searchValue" placeholder="搜索标题、地点或标签" @input="emit('update:searchValue', $event.target.value)">
    </label>

    <button v-if="showFav" type="button" class="filter-toggle" :class="{ 'is-active': favActive }" :aria-pressed="favActive ? 'true' : 'false'" @click="emit('toggle-fav')">只看收藏</button>
    <button v-if="publishLabel" type="button" class="btn btn--primary" @click="emit('publish')">{{ publishLabel }}</button>
  </div>
</template>

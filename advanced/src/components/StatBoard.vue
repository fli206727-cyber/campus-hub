<script setup>
import { reactive, computed, onMounted, onBeforeUnmount, watch, ref } from 'vue'

const props = defineProps({
  stats: { type: Object, required: true },
  ledger: { type: Array, default: () => [] }
})

const display = reactive({ lost: 0, errand: 0, idle: 0, total: 0, pointsFlow: 0 })
const canvas = ref(null)
let rafId = null

function animate() {
  const target = {
    lost: props.stats.lost || 0,
    errand: props.stats.errand || 0,
    idle: props.stats.idle || 0,
    total: props.stats.total || 0,
    pointsFlow: props.stats.pointsFlow || 0
  }
  const t0 = performance.now()
  const duration = 1100
  function frame(now) {
    const p = Math.min(1, (now - t0) / duration)
    const eased = 1 - Math.pow(1 - p, 4)
    for (const key of Object.keys(target)) display[key] = Math.round(target[key] * eased)
    if (p < 1) rafId = requestAnimationFrame(frame)
  }
  rafId = requestAnimationFrame(frame)
}

const bars = computed(() => {
  const max = Math.max(props.stats.lost || 0, props.stats.errand || 0, props.stats.idle || 0, 1)
  return [
    { label: '失物', key: 'lost', pct: Math.round((props.stats.lost || 0) / max * 100) },
    { label: '跑腿', key: 'errand', pct: Math.round((props.stats.errand || 0) / max * 100) },
    { label: '闲置', key: 'idle', pct: Math.round((props.stats.idle || 0) / max * 100) }
  ]
})

/** 纯 Canvas 余额曲线：无第三方图表库，跟随 ledger 与窗口尺寸重绘 */
function drawChart() {
  const el = canvas.value
  if (!el || !el.getContext) return
  const data = props.ledger.slice().reverse().map((r) => r.balance)
  if (data.length < 2) data.push(0, 500, 300, 800, 600, 1280)
  const ctx = el.getContext('2d')
  const w = el.clientWidth || 480
  const h = el.clientHeight || 120
  const dpr = window.devicePixelRatio || 1
  el.width = w * dpr
  el.height = h * dpr
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)

  const min = Math.min.apply(null, data)
  const max = Math.max.apply(null, data)
  const span = max - min || 1
  const pts = data.map((v, i) => ({
    x: 8 + i * (w - 16) / (data.length - 1),
    y: h - 14 - (v - min) / span * (h - 30)
  }))

  ctx.strokeStyle = 'rgba(15,10,103,.10)'
  ctx.lineWidth = 1
  for (let i = 1; i <= 3; i++) {
    ctx.beginPath(); ctx.moveTo(0, h * i / 4); ctx.lineTo(w, h * i / 4); ctx.stroke()
  }

  const grad = ctx.createLinearGradient(0, 0, 0, h)
  grad.addColorStop(0, 'rgba(148,193,131,.38)')
  grad.addColorStop(1, 'rgba(148,193,131,0)')
  ctx.beginPath(); ctx.moveTo(pts[0].x, h)
  pts.forEach((p) => ctx.lineTo(p.x, p.y))
  ctx.lineTo(pts[pts.length - 1].x, h); ctx.closePath()
  ctx.fillStyle = grad; ctx.fill()

  ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y)
  pts.slice(1).forEach((p) => ctx.lineTo(p.x, p.y))
  ctx.strokeStyle = '#0F0A67'; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke()

  const last = pts[pts.length - 1]
  ctx.beginPath(); ctx.arc(last.x, last.y, 4, 0, Math.PI * 2)
  ctx.fillStyle = '#ffcd57'; ctx.fill()
  ctx.strokeStyle = '#0F0A67'; ctx.lineWidth = 1.5; ctx.stroke()
}

onMounted(() => {
  animate()
  drawChart()
  window.addEventListener('resize', drawChart)
})
watch(() => props.ledger, drawChart, { deep: true })
onBeforeUnmount(() => {
  if (rafId) cancelAnimationFrame(rafId)
  window.removeEventListener('resize', drawChart)
})
</script>

<template>
  <section class="dashboard">
    <div class="container">
      <div class="dashboard-head">
        <div>
          <span class="eyebrow">THE NUMBERS · 数据看板</span>
          <h2>校园里的<em>流动</em></h2>
        </div>
        <p class="dashboard-note">每一条启事、每一单差事、每一件旧物，都是这座校园正在发生的小事。</p>
      </div>

      <div class="stat-grid">
        <div class="stat-cell"><b>{{ display.lost.toLocaleString('zh-CN') }}</b><span>失物招领</span><small>待认领 {{ stats.pendingLost || 0 }} 条</small></div>
        <div class="stat-cell"><b>{{ display.errand.toLocaleString('zh-CN') }}</b><span>跑腿任务</span><small>待接单 {{ stats.openErrand || 0 }} 条</small></div>
        <div class="stat-cell"><b>{{ display.idle.toLocaleString('zh-CN') }}</b><span>校园闲置</span><small>在售 {{ stats.onSale || 0 }} 件</small></div>
        <div class="stat-cell"><b>{{ display.pointsFlow.toLocaleString('zh-CN') }}</b><span>积分流转</span><small>{{ stats.transactions || 0 }} 笔流水</small></div>
      </div>

      <div class="dash-lower">
        <div class="chart-box">
          <header><h3>POINTS FLOW · 积分余额曲线</h3><span>最近 {{ Math.min(ledger.length, 12) }} 笔</span></header>
          <canvas ref="canvas" id="flow-chart" aria-label="积分余额趋势图" role="img"></canvas>
        </div>
        <div class="bar-list">
          <div v-for="bar in bars" :key="bar.key" class="bar-item">
            <span>{{ bar.label }}</span>
            <span class="bar-track"><i class="bar-fill" :style="{ width: bar.pct + '%' }"></i></span>
            <span>{{ stats[bar.key] || 0 }}</span>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

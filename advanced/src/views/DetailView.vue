<script setup>
import { computed, reactive, ref } from 'vue'
import { useRoute } from 'vue-router'
import {
  useDataStore, useUserStore, useWalletStore, useUiStore,
  SEED, formatDate, formatFullDate, timeLeft, statusClass
} from '../stores'
import AppModal from '../components/AppModal.vue'
import ImagePicker from '../components/ImagePicker.vue'
import ItemCard from '../components/ItemCard.vue'
import EmptyState from '../components/EmptyState.vue'

const route = useRoute()
const dataStore = useDataStore()
const userStore = useUserStore()
const walletStore = useWalletStore()
const ui = useUiStore()

const type = computed(() => route.params.type || 'lost')
const id = computed(() => route.params.id)
const item = computed(() => dataStore.getItem(type.value, id.value))
const typeName = computed(() => ({ lost: '失物招领', errand: '跑腿任务', idle: '校园闲置' }[type.value] || '校园生活志'))
const listTo = computed(() => ({ name: type.value === 'errand' ? 'errand' : type.value === 'idle' ? 'idle' : 'lost' }))
const label = computed(() => !item.value ? '' : type.value === 'lost' ? `${item.value.kind} · ${item.value.category}` : item.value.category)
const left = computed(() => timeLeft(item.value?.deadline, ui.now))
const isFav = computed(() => dataStore.isFavorite(id.value))
const deductPoints = computed(() => Math.round((item.value?.price || 0) * (item.value?.deduct || 0) * 10))
const related = computed(() => item.value
  ? dataStore.getList(type.value).filter((x) => x.id !== item.value.id).slice(0, 3)
  : [])

const meta = computed(() => {
  const it = item.value
  if (!it) return []
  if (type.value === 'lost') return [
    ['地点', it.place], ['时间', it.date], ['悬赏', `${it.reward} 积分`], ['发布者', userStore.ownerLabel(it)]
  ]
  if (type.value === 'errand') return [
    ['路线', it.place], ['酬劳', `${it.reward} 积分`], ['截止', formatFullDate(it.deadline)], ['发布者', userStore.ownerLabel(it)]
  ]
  return [
    ['成色', (it.tags || []).join(' / ')], ['位置', it.place], ['价格', `¥${it.price}`], ['发布者', userStore.ownerLabel(it)]
  ]
})
const asideValue = computed(() => {
  const it = item.value
  if (!it) return ''
  if (type.value === 'lost') return `${it.reward} <small>积分悬赏</small>`
  if (type.value === 'errand') return `+${it.reward} <small>积分酬劳</small>`
  return `¥${it.price} <small>可积分抵扣</small>`
})

const claimOpen = ref(false)
const messageOpen = ref(false)
const contactOpen = ref(false)
const claimForm = reactive({ answer: '', contact: '', claimPhoto: '' })
const messageForm = reactive({ text: '' })
const claimError = ref('')
const messageError = ref('')

const isOwner = computed(() => !!item.value && userStore.isMine(item.value) && (item.value.ownerId === userStore.session?.id || item.value.owner === userStore.session?.username))
const canReturn = computed(() => !!item.value && item.value.status === '认领中' &&
  (item.value.claimedById === userStore.session?.id || isOwner.value))
const canFinish = computed(() => !!item.value && item.value.status === '进行中' &&
  (item.value.acceptedById === userStore.session?.id || isOwner.value))

function detailTo(t, itemId) { return { name: 'detail', params: { type: t, id: itemId } } }
function imgError(e) { e.target.classList.add('is-broken'); e.target.setAttribute('alt', '') }

function doAction(act) {
  if (!item.value) return
  if (act !== 'contact' && !userStore.requireAuth('完成这个操作', route.fullPath)) return
  switch (act) {
    case 'claim': openClaim(); break
    case 'return': confirmReturn(); break
    case 'accept': acceptErrand(); break
    case 'finish': finishErrand(); break
    case 'cancel': cancelErrand(); break
    case 'buy': buyIdle(); break
    case 'favorite': toggleDetailFavorite(); break
    case 'message': openMessage(); break
    case 'contact': contactOpen.value = true; break
    case 'shelf': toggleShelf(); break
  }
}

function openClaim() {
  claimForm.answer = ''
  claimForm.contact = ''
  claimForm.claimPhoto = ''
  claimError.value = ''
  claimOpen.value = true
}
function submitClaim() {
  const it = item.value
  if (!String(claimForm.answer).trim() || !String(claimForm.contact).trim()) {
    claimError.value = '请填写回答与联系方式'; return
  }
  const answer = String(claimForm.answer).trim().toLowerCase()
  const expected = String(it.answer || '').toLowerCase()
  if (!answer.includes(expected) && !expected.includes(answer)) {
    claimError.value = '细节似乎不太对，再想想？'; return
  }
  dataStore.updateItem('lost', it.id, {
    status: '认领中',
    claimedBy: userStore.session.username,
    claimedById: userStore.session.id,
    claimContact: claimForm.contact.trim(),
    claimPhoto: claimForm.claimPhoto || ''
  })
  claimOpen.value = false
  ui.toast('认领申请已提交，等待确认归还')
}
function confirmReturn() {
  const it = item.value
  ui.confirm({
    title: '确认物归原主',
    message: `确认后状态变为「已归还」，${it.reward || 0} 积分悬赏将发放给认领者。`,
    confirmText: '确认归还',
    onConfirm: () => {
      dataStore.updateItem('lost', it.id, { status: '已归还', returnedAt: new Date().toISOString() })
      if (it.claimedById) {
        if (userStore.session?.id === it.claimedById) {
          walletStore.addPoints(it.reward, `悬赏入账 · ${it.title}`, 'lost')
        } else {
          walletStore.creditUser(it.claimedById, it.reward, `悬赏入账 · ${it.title}`)
        }
      }
      ui.toast('已归还，悬赏积分已发放')
    }
  })
}
function acceptErrand() {
  const it = item.value
  if (it.ownerId === userStore.session.id || it.owner === userStore.session.username) {
    ui.toast('这是你自己发布的任务，不能自己接单', 'warn'); return
  }
  ui.confirm({
    title: '接下这单差事',
    message: `接单后任务变为「进行中」，完成后将获得 ${it.reward} 积分。`,
    confirmText: '接下任务',
    onConfirm: () => {
      dataStore.updateItem('errand', it.id, { status: '进行中', acceptedBy: userStore.session.username, acceptedById: userStore.session.id })
      ui.toast('已接单，记得按时完成')
    }
  })
}
function finishErrand() {
  const it = item.value
  ui.confirm({
    title: '任务完成了吗？',
    message: `确认后任务变为「已完成」，${it.reward} 积分将结算给接单者。`,
    confirmText: '确认完成',
    onConfirm: () => {
      dataStore.updateItem('errand', it.id, { status: '已完成', finishedAt: new Date().toISOString() })
      const targetId = it.acceptedById || it.ownerId
      if (targetId) {
        if (userStore.session?.id === targetId) walletStore.addPoints(it.reward, `完成跑腿 · ${it.title}`, 'errand')
        else walletStore.creditUser(targetId, it.reward, `完成跑腿 · ${it.title}`)
      }
      ui.toast('积分已结算，校园因你更便利')
    }
  })
}
function cancelErrand() {
  const it = item.value
  ui.confirm({
    title: '取消这个任务', message: '取消后任务不再接受接单。', confirmText: '确认取消',
    onConfirm: () => {
      dataStore.updateItem('errand', it.id, { status: '已取消' })
      ui.toast('任务已取消')
    }
  })
}
function buyIdle() {
  const it = item.value
  if (it.ownerId === userStore.session.id || it.owner === userStore.session.username) {
    ui.toast('这是你自己的物品，无法购买', 'warn'); return
  }
  if (it.status !== '在售') { ui.toast('这件物品已经不能购买了', 'warn'); return }
  const usePoints = deductPoints.value
  const yuan = usePoints / 10
  const cashLeft = Math.max(0, Math.round((it.price - yuan) * 100) / 100)
  if (userStore.session.points < usePoints) {
    ui.toast(`积分不足：本次抵扣需 ${usePoints} 积分，当前 ${userStore.session.points}`, 'warn')
    return
  }
  ui.confirm({
    title: '确认带回这件旧物',
    message: `将使用 ${usePoints} 积分抵扣 ¥${yuan}（抵扣积分同额转给卖家），剩余 ¥${cashLeft} 线下结清。当前积分 ${userStore.session.points}。`,
    confirmText: '确认购买',
    onConfirm: () => {
      if (!walletStore.spendPoints(usePoints, `闲置抵扣 · ${it.title}`, 'idle')) {
        ui.toast('积分不足，去做几单跑腿赚积分吧', 'warn')
        return false
      }
      dataStore.updateItem('idle', it.id, { status: '已售', buyer: userStore.session.username, buyerId: userStore.session.id, pointsUsed: usePoints, cashDue: cashLeft })
      walletStore.creditUser(it.ownerId, usePoints, `旧物售出 · ${it.title}`)
      ui.toast('交易达成，旧物有了新的故事')
    }
  })
}
function toggleDetailFavorite() {
  const added = dataStore.toggleFavorite(id.value)
  ui.toast(added ? '已放进我的收藏' : '已取消收藏')
}
function openMessage() {
  messageForm.text = ''
  messageError.value = ''
  messageOpen.value = true
}
function submitMessage() {
  if (!String(messageForm.text).trim()) { messageError.value = '写点什么再发送吧'; return }
  dataStore.addMessage({
    itemId: id.value, itemTitle: item.value.title,
    from: userStore.session.username, text: messageForm.text.trim()
  })
  messageOpen.value = false
  ui.toast('留言已送达发布者')
}
function toggleShelf() {
  const next = item.value.status === '已下架' ? '在售' : '已下架'
  dataStore.updateItem('idle', id.value, { status: next })
  ui.toast(next === '在售' ? '已重新上架' : '已下架')
}
</script>

<template>
  <div class="container" v-if="item">
    <div class="detail-head">
      <nav class="breadcrumb" aria-label="面包屑">
        <RouterLink to="/">首页</RouterLink><span>/</span>
        <RouterLink :to="listTo">{{ typeName }}</RouterLink><span>/</span><em>详情</em>
      </nav>
      <div class="detail-heading">
        <span class="eyebrow">{{ label }}</span>
        <h1>{{ item.title }}</h1>
        <div class="detail-badges">
          <span class="status-badge" :class="statusClass(item.status)"><i aria-hidden="true"></i>{{ item.status }}</span>
          <span v-for="t in item.tags || []" :key="t" class="mini-tag">#{{ t }}</span>
        </div>
      </div>
    </div>

    <div class="detail-grid">
      <div class="detail-main">
        <div class="media media--detail">
          <img :src="item.image" :alt="item.title" loading="lazy" @error="imgError">
          <span class="media-note" aria-hidden="true">校园生活志 · CAMPUS</span>
        </div>

        <section class="detail-section">
          <h2>关于这件事</h2>
          <p class="detail-desc">{{ item.desc }}</p>
        </section>

        <section class="detail-section">
          <h2>关键信息</h2>
          <div class="fact-grid">
            <div v-for="m in meta" :key="m[0]"><span>{{ m[0] }}</span><strong>{{ m[1] }}</strong></div>
          </div>
        </section>

        <section v-if="item.question" class="detail-section note-section">
          <h2>认领提示</h2>
          <p>发布者留了一道小问题，答对才算是真正的主人：</p>
          <blockquote>{{ item.question }}</blockquote>
        </section>

        <section v-if="item.claimPhoto" class="detail-section">
          <h2>认领凭证</h2>
          <div class="media media--detail">
            <img :src="item.claimPhoto" alt="认领凭证照片" @error="imgError">
            <span class="media-note" aria-hidden="true">校园生活志 · CAMPUS</span>
          </div>
        </section>
      </div>

      <aside class="detail-aside">
        <div class="aside-card">
          <span class="eyebrow">{{ typeName }}</span>
          <div class="aside-value" v-html="asideValue"></div>
          <div v-if="type === 'errand'" class="aside-countdown countdown" :class="{ 'is-urgent': left.urgent, 'is-expired': left.expired }">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>{{ left.text }}
          </div>
          <p v-if="type === 'idle'" class="aside-note">可用 <b>{{ deductPoints }}</b> 积分抵扣 ¥{{ deductPoints / 10 }}。</p>
          <div class="aside-actions">
            <template v-if="type === 'lost'">
              <button v-if="item.status === '待认领'" type="button" class="btn btn--primary btn--full" @click="doAction('claim')">我要认领</button>
              <button v-if="canReturn" type="button" class="btn btn--primary btn--full" @click="doAction('return')">确认已归还</button>
              <button type="button" class="btn btn--ghost btn--full" @click="doAction('contact')">联系发布者</button>
            </template>
            <template v-else-if="type === 'errand'">
              <button v-if="item.status === '待接单'" type="button" class="btn btn--primary btn--full" @click="doAction('accept')">接下这单</button>
              <button v-if="item.status === '待接单' && isOwner" type="button" class="btn btn--ghost btn--full" @click="doAction('cancel')">取消任务</button>
              <button v-if="canFinish" type="button" class="btn btn--primary btn--full" @click="doAction('finish')">标记完成</button>
              <p v-if="item.acceptedBy" class="aside-note">接单者：{{ item.acceptedBy }}</p>
              <button type="button" class="btn btn--ghost btn--full" @click="doAction('contact')">联系发布者</button>
            </template>
            <template v-else>
              <button v-if="item.status === '在售'" type="button" class="btn btn--primary btn--full" @click="doAction('buy')">积分抵扣购买</button>
              <button type="button" class="btn btn--ghost btn--full" @click="doAction('favorite')">{{ isFav ? '取消收藏' : '收藏这件旧物' }}</button>
              <button type="button" class="btn btn--ghost btn--full" @click="doAction('message')">留言询价</button>
              <button v-if="isOwner" type="button" class="btn btn--quiet btn--full" @click="doAction('shelf')">{{ item.status === '已下架' ? '重新上架' : '下架物品' }}</button>
            </template>
            <p v-if="!userStore.isLoggedIn" class="aside-note">登录后可认领、接单、收藏与购买。</p>
          </div>
        </div>
        <div class="aside-card aside-card--plain">
          <h3>校园小贴士</h3>
          <p>见面交易请选择图书馆、食堂等明亮公共场所；认领时描述细节，是对拾获者最好的回应。</p>
        </div>
      </aside>
    </div>

    <section class="related-section">
      <div class="section-head"><span class="eyebrow">MORE FROM CAMPUS</span><h2>校园里还有这些</h2></div>
      <div class="related-grid">
        <ItemCard v-for="r in related" :key="r.id" :type="type" :item="r" />
      </div>
    </section>

    <!-- 认领弹窗：问答 + 拍照凭证 -->
    <AppModal
      :open="claimOpen" :title="`认领 · ${item.title}`" subtitle="先回答发布者的问题，证明你认得出它。"
      confirm-text="提交认领" eyebrow="VERIFY · 认领验证"
      @update:open="claimOpen = $event" @confirm="submitClaim"
    >
      <form class="form-stack" novalidate @submit.prevent>
        <div class="question-box"><span class="eyebrow">VERIFY</span><p>{{ item.question }}</p></div>
        <label class="field"><span>你的回答</span><input v-model="claimForm.answer" placeholder="请准确描述细节"></label>
        <label class="field"><span>联系方式</span><input v-model="claimForm.contact" placeholder="手机号 / 微信号，便于联系"></label>
        <div class="field"><span>认领凭证照片（可选）</span><ImagePicker v-model="claimForm.claimPhoto" /></div>
        <p class="field-error form-error">{{ claimError }}</p>
      </form>
    </AppModal>

    <!-- 留言弹窗 -->
    <AppModal
      :open="messageOpen" title="给发布者留言" subtitle="问问成色、问问故事，都可以在这里说。"
      confirm-text="发送留言" eyebrow="MESSAGE · 留言"
      @update:open="messageOpen = $event" @confirm="submitMessage"
    >
      <form class="form-stack" novalidate @submit.prevent>
        <label class="field"><span>你的留言</span><textarea v-model="messageForm.text" rows="4" placeholder="你好，这件物品还在吗？能否周末在图书馆看看？"></textarea></label>
        <p class="field-error form-error">{{ messageError }}</p>
      </form>
    </AppModal>

    <!-- 联系发布者：不要求登录 -->
    <AppModal
      :open="contactOpen" :title="`联系 ${userStore.ownerLabel(item) || '发布者'}`" subtitle="请说明你是从「校园生活志」看到的，礼貌沟通更容易成功。"
      confirm-text="知道了" eyebrow="CONTACT · 联系方式"
      @update:open="contactOpen = $event" @confirm="contactOpen = false"
    >
      <div class="contact-box">
        <p><span>发布者</span><b>{{ userStore.ownerLabel(item) || '—' }}</b></p>
        <p><span>物品 / 任务</span><b>{{ item.title }}</b></p>
        <p><span>地点</span><b>{{ item.place || '校园内' }}</b></p>
        <p v-if="item.claimContact" class="contact-hint"><span>认领联系方式</span><b>{{ item.claimContact }}</b></p>
        <p class="contact-hint">建议约在图书馆一楼大厅、食堂门口等人多明亮的地方见面。</p>
      </div>
    </AppModal>
  </div>

  <div class="container" v-else>
    <section class="section">
      <EmptyState title="这件东西已经不在了" text="它可能已被认领或下架，回列表看看吧。">
        <RouterLink class="btn btn--primary" :to="listTo">返回列表</RouterLink>
      </EmptyState>
    </section>
  </div>
</template>

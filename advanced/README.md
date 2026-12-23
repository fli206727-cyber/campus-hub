# 校园生活志 · Vue 3 进阶版

> 项目作者 · 李婕

这是原生 JavaScript 版的**框架重构版**。
功能与视觉沿用原生版，独立放在 `campus-hub/advanced/`，**不改动根目录下任何原生版文件**。

---

## 一、运行方式

环境要求：Node.js ≥ 20.19（实测 v22.23.4）、npm ≥ 10。

```bash
cd campus-hub/advanced
npm install
npm run dev        # 开发：http://localhost:5173
npm run build      # 构建：输出 dist/
npm run preview    # 预览构建产物
```

**双击打开**：构建完成后直接双击 `dist/index.html` 即可运行，无需服务器（产物只有一个 HTML 文件）。
实现要点：
1. `vite.config.js` 设置 `base: './'`；
2. 路由使用 `createWebHashHistory()`（hash 模式不依赖服务端 rewrite）；
3. 使用 `vite-plugin-singlefile` 把 JS/CSS 全部内联进 `dist/index.html`。
   这一步是必需的：Chrome 在 `file://` 协议下会以 CORS 策略拦截外部 `<script type="module">` 和 CSS，若保留外链产物会白屏。源码中的路由懒加载 `() => import()` 仍然保留，仅在构建时合并为单文件。

演示账号：**李婕 / 20260000001**（11 位学号即密码，身份：超级管理员）。注册新账号送 70 积分（1 元 = 10 积分；闲置抵扣为标价 × 比例 × 10，同额转给卖家）；注册与登录都校验**注册名单**：姓名 + 11 位学号 / 工号必须与 `stores/index.js` 的 `ROSTER` 精确匹配（学生用学号，快递员 / 保洁员 / 保安等校园员工用工号，管理员用专属工号），未命中会提示联系辅导员、所在学院或相关职能部门（管理员）核对名单。

---

## 二、原生版 vs 框架版对比说明

| 维度 | 原生版（`campus-hub/`） | 框架版（`campus-hub/advanced/`） |
|---|---|---|
| 视图层 | `innerHTML` 字符串拼装 + 手动 `querySelector` | Vue 3 `<script setup>` SFC，声明式模板 + 响应式数据 |
| 组件化 | 无组件，UI 逻辑集中在 `ui.js` 字符串函数 | 11 个可复用组件（页头/页脚/卡片/筛选/图片选择器/照片墙/弹窗/看板/Toast/空状态/骨架屏） |
| 工程化 | 静态 `index.html` 逐个页面引入脚本 | Vite 8 构建，HMR、依赖预打包、Tree-shaking、产物分包 |
| 路由 | 8 个独立 HTML 文件，整页跳转 | Vue Router 5 单页应用，9 条路由 + 路由懒加载 + 404 兜底，切换无刷新 |
| 状态管理 | `window.CampusStore` 全局对象 + 直接读写 localStorage | Pinia 4 四个 Store 各司其职（user / wallet / data / ui），响应式派生状态 |
| 数据流 | 事件委托、手动 DOM 更新 | 单向数据流 + computed 派生；一处修改，所有视图同步 |
| 生命周期 | `pagehide` 手动清理计时器 | `onMounted` / `onBeforeUnmount` 成对清理，全局时钟只有一份 |
| 数据持久化 | `campusHub.*` | `campus-vue-*`，与原生版完全隔离，互不污染 |
| 首屏体验 | 所有脚本与样式一次性加载 | 路由级 `() => import()` 懒加载 + 骨架屏 + 加载更多分页 |
| 代码组织 | 按页面分 HTML，逻辑耦合在单个 app.js | views / components / stores / router / styles 分层清晰 |

**技术选型理由**

- **Vue 3 Composition API**：`<script setup>` 语法紧凑，多个表单与状态机的逻辑能写在一起；`reactive` + `computed` 让数据变化自动同步到视图，不用像原生版那样手动更新 DOM。
- **Vite 8**：启动快、配置少，`base: './'` 一条配置即可支持双击打开。
- **Vue Router 5（hash 模式）**：SPA 页面切换不刷新；hash 模式是 `file://` 双击打开能正常路由的稳妥选择。
- **Pinia 4**：比 Vuex 更轻、无 mutation 样板代码；把"登录态 / 积分钱包 / 三模块数据 / UI 状态"拆成四个 Store，各管各的。
- **不引入 UI 组件库**：设计 token 沿用原生版，Tailwind/Bootstrap 都不用，直接复用原版 CSS，保证两版视觉一致。

---

## 三、功能清单（与原生版逐项对齐）

### 三模块 CRUD + 状态机
- **失物招领**：发布寻物/拾物启事；认领特征问答（答不出会被拒绝）；认领凭证拍照上传并在详情页展示；确认归还后悬赏积分发放给认领者。`待认领 → 认领中 → 已归还`
- **跑腿任务**：发布任务、"送上门"勾选、截止时间选择；倒计时每秒刷新（全局单一时钟）；接单/取消/完成结算，积分给接单者。`待接单 → 进行中 → 已完成 / 已取消`
- **校园闲置**：收藏、留言询价、积分抵扣购买（余额不足有提示）、上架/下架切换。`在售 → 已售 / 已下架`

### 账号与积分闭环
- 默认账号登录（李婕 / 20260000001）、注册（姓名 + 11 位学号 / 工号，须命中预设注册名单；两次一致校验）、注册送 70 积分
- 注册名单（`stores/index.js` 的 `ROSTER`，与原生版 `js/data.js` 的同一份数据）：命中后写入注册角色 `role`（学生 / 员工 → user，职能部门 → admin，李婕 → superadmin）与身份标识 `identity / identityLabel`，个人中心按身份显示「学号 / 工号 + 具体身份」
- 未登录拦截发布/认领/接单/收藏/购买等核心操作，跳转登录页并带回跳地址
- **寻物悬赏 → 跑腿赚积分 → 闲置抵扣** 完整闭环，钱包流水同步记录，个人中心可查

### 通用能力
- 全局搜索（跨三模块）+ 无结果空状态
- 个人中心四标签：我的发布 / 我的收藏 / 我的任务 / 积分流水
- 意见反馈表单校验（联系方式格式、内容 ≥10 字）+ localStorage 持久化
- 数据看板：数字滚动动画 + 纯 Canvas 余额曲线 + 三模块比例条
- 图片选择器：拍照上传（FileReader + canvas 缩放至宽 ≤720px + JPEG 0.7）、32 个中文标签图库选图、可不选走默认图
- 地点输入 `datalist` 联想（本校真实地点库：快递站、C/B/D 栋、一教~十教、图书馆自习室、饭堂、商业街、乐活小镇等）
- 暗色模式持久化、375 / 768 / 1200 三档响应式、图片加载失败渐变占位不裂图

### 进阶优化
- **自动滚动照片墙（PhotoWall.vue）**：首页 ticker 下方，从 lost/errands/idle 各取 4 条真实数据生成 12 张图文卡片，复制一份首尾相接后用 CSS `@keyframes translateX(-50%)` 无缝循环滚动；悬停暂停、`prefers-reduced-motion` 降级；卡片用 RouterLink 对象传参跳转详情。与原生版同源设计，两版首页均有此墙。
- 路由懒加载（源码 9 条路由全部 `() => import()`；开发/常规构建按需分包，单文件构建会合并）
- 列表骨架屏（首屏 380ms 模拟加载态）
- 分页"加载更多"（每页 6 条）
- 单一全局时钟驱动所有倒计时，避免 N 个组件 N 个 `setInterval`
- 声明式 Toast 与全局确认弹窗，卸载时自动清理事件监听

---

## 四、目录结构

```
advanced/
├── package.json / vite.config.js / index.html / README.md
└── src/
    ├── main.js / App.vue
    ├── router/index.js                 9 条路由（hash）
    ├── stores/index.js                 4 个 Pinia Store + 45 条种子数据 + 工具函数
    ├── views/                          9 个页面
    └── components/                     11 个组件（含 PhotoWall 照片墙）
    └── styles/                         base.css（token）+ layout.css（布局/页面/响应式）
```

---

## 五、已知边界

1. **纯前端演示**：无后端，所有数据存于浏览器 localStorage；换浏览器或清缓存后数据重置为 45 条种子数据。
2. **凭据为明文**：密码存储在 localStorage，仅用于本地演示，不可用于真实账号体系（真实项目应走 httpOnly Cookie + 服务端哈希）。
3. **图片来源**：默认图使用 Unsplash 固定链接，离线时自动降级为渐变占位（不裂图）；拍照上传的 dataURL 受 localStorage 容量限制（已压缩至 ≤720px / JPEG 0.7）。
4. **浏览器**：Chrome / Edge 现代版本实测；`file://` 双击打开已适配（hash 路由 + 相对资源路径），其他浏览器未逐一测试。
5. **数据规模**：种子 45 条，列表采用"加载更多"分页而非虚拟滚动；若数据上万条需引入 TanStack Virtual 或 AG Grid。
6. **无服务端校验**：认领问答、积分余额等校验均在前端，仅演示业务逻辑，不具备安全意义。
7. **与原生版数据不互通**：使用 `campus-vue-*` 独立命名空间，刻意避免互相污染；两个版本可同时打开互不影响。

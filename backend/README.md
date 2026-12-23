# 校园生活志 · 后端服务与权限系统

> Node.js + Express + SQLite + JWT，提供用户账户、三级角色权限（普通用户 / 管理员 / 超级管理员）、内容审核、积分结算与操作审计。
> 前端原生版在检测到本服务后自动进入「在线模式」，未启动时自动回退原有 `localStorage` 离线模式。

---

## 一、启动方式

环境要求：**Node.js ≥ 22.5**（使用内置 `node:sqlite`，无需安装 MySQL，也无需编译原生模块）。

```bash
cd campus-hub/backend
npm install          # 安装 express / bcryptjs / jsonwebtoken
npm start            # 默认 http://localhost:3001
```

启动后访问：

| 地址 | 说明 |
|---|---|
| `http://localhost:3001/` | 网站前台（在线模式，自动连接同源接口） |
| `http://localhost:3001/admin.html` | 管理后台（仅管理员 / 超级管理员可进） |
| `http://localhost:3001/api/health` | 健康检查（前端靠它判断是否在线） |

- 首次启动会自动建表并写入：**45 条种子内容**（与前端 `js/data.js` 完全一致）、**3 个演示账号**、李婕的 6 条初始积分流水、2 条示例反馈。
- 端口可用环境变量 `PORT` 覆盖；数据库文件默认 `backend/data/campus.db`，可用 `CAMPUS_DB` 覆盖。
- 生产部署请设置 `JWT_SECRET` 环境变量（默认值是开发用密钥）。
- 也直接双击打开 `index.html`（`file://`）：前端会尝试连接 `http://localhost:3001`，连不上则自动走离线模式，**不影响离线版的独立运行**。

### 常用命令

```bash
npm start                  # 启动服务
npm run dev                # 启动并监听文件变化（node --watch）
npm run seed -- --reset    # 清空业务表并重建种子数据（谨慎，会清掉在线模式下的改动）
npm test                   # 接口与权限回归测试（125 项，使用独立测试库 test-api.db，不污染正式数据）
npm i --no-save puppeteer-core   # 仅首次跑端到端测试需要（不写入 package.json，不下载浏览器）
node test/e2e.js           # 真实浏览器端到端测试（需先 npm start；使用本机 Chrome）
```

---

## 二、演示账号

| 角色 | 登录名 | 密码 | 说明 |
|---|---|---|---|
| 超级管理员 | `李婕` | `20260001` | 默认账号；可任命 / 撤销管理员、删除用户、查看全部后台 |
| 管理员 | `管理员` | `admin123456` | 可审核内容、封禁普通用户、调整积分、处理反馈；不能改角色、不能删用户 |
| 普通用户 | `林知夏` | `5224210101` | 用于演示「普通用户进入后台被拦截」与正常前台操作 |

> 登录时姓名或学号都可以作为账号；密码使用 bcrypt 加盐哈希存储，数据库中不保存明文。

---

## 三、角色与权限模型（RBAC）

权限矩阵的唯一事实来源是 `src/lib/roles.js`，前端通过 `GET /api/meta/permissions` 读取同一份数据。

| 权限点 | 说明 | 游客 | 普通用户 | 管理员 | 超级管理员 |
|---|---|:--:|:--:|:--:|:--:|
| `item:browse` | 浏览 / 搜索 / 查看详情 | ✓ | ✓ | ✓ | ✓ |
| `item:create` | 发布失物 / 跑腿 / 闲置 | | ✓ | ✓ | ✓ |
| `item:own` | 编辑 / 删除自己的条目 | | ✓ | ✓ | ✓ |
| `item:operate` | 认领 / 接单 / 购买 / 收藏 / 留言 | | ✓ | ✓ | ✓ |
| `feedback:submit` | 提交反馈 | ✓ | ✓ | ✓ | ✓ |
| `admin:moderate` | 审核 / 下架 / 删除任意内容 | | | ✓ | ✓ |
| `admin:user:manage` | 查看用户、封禁 / 解封、调整积分 | | | ✓ | ✓ |
| `admin:feedback:manage` | 处理反馈并回复 | | | ✓ | ✓ |
| `admin:stats:view` | 查看运营统计 | | | ✓ | ✓ |
| `admin:logs:view` | 查看操作审计日志 | | | ✓ | ✓ |
| `admin:role:manage` | 任命 / 撤销管理员、修改角色 | | | | ✓ |
| `admin:user:delete` | 删除用户 | | | | ✓ |

**关键设计**

- 前端隐藏按钮只是体验优化，**每个接口都由后端中间件再次校验**（`authRequired` / `requirePerm` / `requireRole`），并额外校验「是否是本人发布」。
- 每次请求都按 token 里的 `sub` 查库取最新用户，**角色变更、封禁立即生效**，不信任 token 中的角色快照。
- 防锁死规则：不能封禁自己、不能修改自己的角色、不能封禁 / 删除超级管理员；删除用户仅超管可做。
- 所有后台写操作写入 `audit_logs`，可在「操作日志」查看。

---

## 四、数据表（SQLite）

| 表 | 用途 | 关键字段 |
|---|---|---|
| `users` | 账号 | id、username、student_id、password_hash、role、status、points、credit、tasks_done |
| `items` | 三类业务条目 | id、type(lost/errand/idle)、category、title、description、status、owner_id、owner_name、reward、price、image、extra(JSON) |
| `ledger` | 积分流水 | id、user_id、delta、title、type、balance、ref |
| `favorites` | 收藏 | user_id + item_id 联合主键 |
| `feedback` | 反馈 | id、user_id、name、contact、type、content、status、reply |
| `messages` | 站内消息 | id、user_id、title、body、read |
| `audit_logs` | 审计日志 | id、actor_id、actor_name、actor_role、action、target_type、target_id、detail |

> `items.extra` 保存与前端字段一致的可扩展数据：`kind`（拾物/寻物）、`tags`、`question`、`answer`、`deadline`、`deadlineHours`、`deduct`、`credit`、`acceptedBy`、`claimedBy`、`buyer` 等。接口返回的字段名与前端种子数据保持一致，前端无需改动渲染代码。

---

## 五、接口清单

统一返回结构：`{ ok: boolean, data: any, message: string, code?: string }`。
需要登录的接口带请求头 `Authorization: Bearer <token>`。

### 认证

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| POST | `/api/auth/register` | 公开 | 注册：`{ username, studentId, password? }`，密码缺省为学号，赠送 70 积分 |
| POST | `/api/auth/login` | 公开 | 登录：`{ username, password }`，返回 `token`、`user`、`permissions` |
| GET | `/api/auth/me` | 登录 | 当前用户与权限点 |
| POST | `/api/auth/logout` | 登录 | 登出（JWT 无状态，客户端丢弃 token） |

### 条目（失物 / 跑腿 / 闲置）

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/api/items?type=&category=&status=&q=&page=&limit=` | 公开 | 列表、筛选、关键词搜索、分页 |
| GET | `/api/items/:id` | 公开 | 详情（登录时附带 `favorited`） |
| POST | `/api/items` | 登录 | 发布；状态由服务端按类型设定，客户端传入的 `status` 会被忽略 |
| PATCH | `/api/items/:id` | 本人或管理员 | 修改标题 / 描述 / 分类 / 地点 / 图片 / 悬赏 / 价格 / 问答等；普通用户不能直接改状态 |
| DELETE | `/api/items/:id` | 本人或管理员 | 删除条目 |
| POST | `/api/items/:id/actions` | 登录 | 状态机动作：`{ action, answer?, usePoints? }` |
| POST | `/api/items/:id/messages` | 登录 | 给发布者留言，写入对方站内消息 |

**状态机**

| 类型 | 动作 | 流转 | 积分结算（发布时已预扣托管 `escrow`） |
|---|---|---|---|
| lost | `claim`（需答对特征问题，非发布者） | 待认领 → 认领中 | — |
| lost | `return`（发布者 / 管理员） | 认领中 → 已归还 | 托管 `escrow` 发放给认领者，`escrow` 清零 |
| lost | `cancel`（发布者 / 认领人 / 管理员） | 认领中 → 待认领 | 不退回，悬赏继续托管 |
| errand | `accept`（非发布者） | 待接单 → 进行中 | — |
| errand | `complete`（发布者 / 接单人 / 管理员） | 进行中 → 已完成 | 托管 `escrow` 发放给接单者，`tasksDone + 1` |
| errand | `cancel`（发布者 / 接单人 / 管理员） | 待接单 / 进行中 → 已取消 | 托管 `escrow` 全额退回发布者 |
| idle | `buy`（非发布者，`usePoints` 须等于服务端计算的抵扣积分） | 在售 → 已售 | 买家 − `pointsDue`，卖家 + `pointsDue`（同额转移）；线下补 `price × (1 − deduct)`；平台手续费 0% |
| idle | `off` / `on`（发布者 / 管理员） | 在售 ⇄ 已下架 | — |

> 删除条目（本人或管理员）：尚未结算的托管 `escrow` 退回发布者；管理员强制修改状态（`PATCH /api/admin/items/:id`）不触发任何结算，托管保持不变。

### 定价与积分规则（`src/lib/constants.js` 的 `PRICING`，与前端 `js/data.js` 的 `pricing` 一致）

| 项目 | 规则 |
|---|---|
| 换算 | **1 元 = 10 积分**；平台手续费 0%（不抽成） |
| 注册赠送 | 70 积分（增发渠道仅注册赠送与管理员调整） |
| 失物悬赏 | 0–1000 积分整数，默认 60；档位参考 20 / 50 / 100 / 200 / 300 / 500；拾物可为 0 |
| 跑腿酬劳 | 10–500 积分整数，默认 60；参考：取快递 / 代买 20–60、大件搬楼 60–120、代办 30–100；送上门 +10、加急 ×1.5 仅提示不自动加价 |
| 闲置标价 | 1–5000 元整数，默认 30 |
| 闲置抵扣比例 | 仅 30% / 50% / 60% 三档，默认 50% |
| 抵扣积分 | `round(price × deduct × 10)`，成交时由买家同额转给卖家；剩余 `price × (1 − deduct)` 线下结清 |
| 发布托管 | 失物悬赏 / 跑腿酬劳发布时从发布者余额预扣（`extra.escrow`），余额不足拒绝发布（`INSUFFICIENT_POINTS`） |
| 悬赏 / 酬劳修改 | 仅「待认领 / 待接单」状态可改，按差额补扣或退回托管；已认领 / 已接单后拒绝（`REWARD_LOCKED`） |
| 管理员调分 | 单次 ±5000 积分，必须填写 2–60 字原因，写流水与审计 |
| 种子数据 | 45 条种子中未结算的失物 / 跑腿条目按「已托管」处理（`escrow = reward`），已终结条目 `escrow = 0` |

### 当前用户

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/users/me` | 资料 + 积分流水 + 收藏 + 消息（前端同步用） |
| PATCH | `/api/users/me` | 修改姓名（同步更新其发布条目的展示名） |
| POST | `/api/users/me/password` | 修改密码：`{ oldPassword, newPassword }` |
| GET | `/api/users/me/ledger` | 积分流水 |
| GET | `/api/users/me/favorites` | 收藏列表 |
| POST | `/api/users/me/favorites/:itemId` | 收藏 / 取消收藏（toggle） |
| GET | `/api/users/me/messages` | 站内消息 |
| POST | `/api/users/me/messages/:id/read` | 标记已读 |

### 反馈

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| POST | `/api/feedback` | 公开（游客可投） | 提交反馈 |
| GET | `/api/feedback/mine` | 登录 | 我的反馈 |

### 管理后台（`/api/admin/*`，均需登录且角色 ≥ 管理员）

| 方法 | 路径 | 所需权限 | 说明 |
|---|---|---|---|
| GET | `/api/admin/stats` | `admin:stats:view` | 用户 / 内容 / 积分 / 反馈统计 + 最近内容与日志 |
| GET | `/api/admin/users?q=&role=&status=&page=&limit=` | `admin:user:manage` | 用户列表（含发布数，不含密码哈希） |
| GET | `/api/admin/users/:id` | `admin:user:manage` | 用户详情与流水 |
| PATCH | `/api/admin/users/:id` | `admin:user:manage`（status）/ `admin:role:manage`（role） | 封禁 / 解封、修改角色 |
| POST | `/api/admin/users/:id/points` | `admin:user:manage` | 调整积分：`{ delta, reason }`，写流水与审计 |
| DELETE | `/api/admin/users/:id` | `admin:user:delete` | 删除用户（仅超管） |
| GET | `/api/admin/items?type=&status=&q=&page=&limit=` | `admin:moderate` | 全部内容审核列表 |
| PATCH | `/api/admin/items/:id` | `admin:moderate` | 强制修改状态（审核下架 / 恢复，不触发积分） |
| DELETE | `/api/admin/items/:id` | `admin:moderate` | 删除内容 |
| GET | `/api/admin/feedback?status=` | `admin:feedback:manage` | 反馈列表 |
| PATCH | `/api/admin/feedback/:id` | `admin:feedback:manage` | 保存状态与回复，自动给提交者发站内消息 |
| GET | `/api/admin/logs?limit=` | `admin:logs:view` | 审计日志 |

### 元信息

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 健康检查（`mode: "online"`），前端据此判断在线 / 离线 |
| GET | `/api/meta/permissions` | 角色、权限矩阵、分类、状态机定义 |

---

## 六、安全设计

- **密码**：bcrypt（cost 10）加盐哈希，任何接口都不返回哈希与明文。
- **登录态**：JWT（7 天）通过 `Authorization: Bearer` 传递，不使用 Cookie，避免 `file://` 下 Cookie 不生效的问题。
- **越权防护**：修改 / 删除条目必须满足「本人或管理员」；认领 / 接单 / 购买禁止操作自己的条目；状态流转只允许合法前置状态。
- **即时失效**：封禁、改角色、删用户在下一个请求立即生效（中间件每次查库）。
- **防后台锁死**：不能封禁自己、不能改自己的角色、不能封禁 / 删除超级管理员、不能删除自己。
- **输入校验**：学号 6–12 位数字、密码 6–32 位、标题 / 描述长度、分类必须属于对应模块、图片地址格式与体积限制、请求体上限 6MB。
- **积分安全**：所有扣减走 `addLedger`，余额不足直接拒绝并回滚事务；积分调整写流水且记审计。
- **审计**：管理员的内容审核、用户封禁、角色变更、积分调整、删除、反馈回复全部写入 `audit_logs`。
- **静态目录隔离**：`/backend/*` 一律 404，数据库文件与后端源码无法通过 HTTP 下载；仅托管前端静态页面。
- **CORS**：允许 `file://` 打开页面时的跨域调用（仅 `Authorization` 头，不允许携带 Cookie）。

---

## 七、目录结构

```
backend/
├── package.json
├── README.md
├── data/
│   └── campus.db                 SQLite 数据库（首次启动自动生成）
├── src/
│   ├── server.js                 入口：建表 / 种子 / 中间件 / 路由 / 静态托管
│   ├── db.js                     连接、建表、行 → 前端口径对象
│   ├── seed.js                   种子数据（vm 加载前端 js/data.js 保证 45 条一致）
│   ├── lib/
│   │   ├── roles.js              角色与权限矩阵（单一事实来源）
│   │   ├── constants.js          分类、状态、默认状态、统一 PRICING 定价常量
│   │   ├── pricing.js            抵扣换算、托管预扣 / 结算 / 退回
│   │   ├── http.js               ApiError / ok / wrap 等响应助手
│   │   └── tx.js                 事务、积分流水、审计
│   ├── middleware/
│   │   └── auth.js               JWT 校验、requirePerm、requireRole
│   └── routes/
│       ├── auth.js               注册 / 登录 / 当前用户
│       ├── users.js              我的资料、流水、收藏、消息
│       ├── items.js              条目 CRUD、状态机、留言
│       ├── feedback.js           反馈提交
│       └── admin.js              后台：统计 / 用户 / 内容 / 反馈 / 日志
└── test/
    ├── api.test.js               接口与权限回归测试（125 项）
    └── e2e.js                    浏览器端到端测试（32 项）
```

---

## 八、与前端的关系（双模式）

| 场景 | 行为 |
|---|---|
| 通过 `http://localhost:3001/` 打开页面 | 同源请求 `/api/health` 成功 → 在线模式：登录、发布、认领、接单、购买、收藏、反馈全部走后端 |
| 后端未启动，直接双击 `index.html` | 探测失败 → 自动回退离线模式：完全沿用原 `localStorage` 逻辑，页面功能不受影响 |
| 浏览器扩展 / 其它端口打开 `file://` 页面 | 默认探测 `http://localhost:3001`，可在控制台设置 `localStorage.setItem('campusHub.apiBase.v1','http://localhost:端口')` 指定后端地址 |
| 在线模式下刷新页面 | 前端先渲染本地缓存，随后拉取 `/api/items` 与 `/api/users/me` 覆盖缓存；若内容有变化自动刷新一次 |

**为什么在线模式改动不影响离线版**

- 前端只新增了 `js/api.js`，并在 `store.js` 中增加在线分支；离线分支的读写、seed、积分、搜索逻辑全部保留。
- 发布与状态动作改为 `Promise` 后，离线时立即 `resolve`，页面行为与原来一致。
- 在线模式会以服务器数据覆盖本地缓存（同一浏览器先离线用、后开在线时请注意）；两者数据不会自动合并。

> 说明：Vue 3 进阶版（`advanced/`）当前仍为纯前端演示版，未接入后端；接入方式与原生版相同（引入 `js/api.js` 或改用 `fetch` 封装）。

---

## 九、验证记录

| 测试 | 内容 | 结果 |
|---|---|---|
| `npm test`（`test/api.test.js`） | 游客权限、注册登录、越权防护、管理员 / 超管权限边界、三类状态机与积分结算、定价范围与抵扣校验、发布托管与退回、内容审核、反馈与站内消息、审计日志、用户删除、静态目录保护 | 125 / 125 通过 |
| `node test/e2e.js` | 在线探测、管理员 / 超管 / 普通用户登录跳转、后台视图、个人中心角色徽标、普通用户权限拦截页、在线发布、在线接单、后端不可达时回退离线 | 32 / 32 通过 |

端到端测试截图保存在工作区 `lab_shots/online/`（管理员与超管后台、用户管理、内容审核、反馈处理、操作日志、权限说明、普通用户拦截页、在线首页等）。

---

## 十、常见问题

**Q：启动时报端口被占用？**
换端口：`PORT=3002 npm start`，然后访问 `http://localhost:3002/`。

**Q：想重新开始演示数据？**
`npm run seed -- --reset`（或直接删除 `backend/data/campus.db` 后重新 `npm start`）。

**Q：为什么登录后直接进了管理后台？**
管理员 / 超级管理员登录后按角色跳转到 `admin.html`；在后台左下角点「返回网站前台」即可回到 `index.html`。普通用户登录后回到前台。

**Q：`npm test` 会不会改动演示数据？**
不会。测试使用独立数据库 `backend/data/test-api.db` 与端口 3012，结束后自动清理。

**Q：Node 版本低于 22.5？**
本项目使用内置 `node:sqlite`。请升级 Node 22.5+；或把 `db.js` 换成 `better-sqlite3`（API 基本一致）。

---

*后端扩展模块 · 李婕*

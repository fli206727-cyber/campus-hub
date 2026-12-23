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

- 首次启动会自动建表并写入：**45 条种子内容**（与前端 `js/data.js` 完全一致）、**3 个演示账号**、**14 条预设注册名单**（读取前端 `js/data.js` 的 `CampusData.roster`，三个演示账号对应行标记为已注册）、李婕的 6 条初始积分流水、2 条示例反馈。
- 端口可用环境变量 `PORT` 覆盖；数据库文件默认 `backend/data/campus.db`，可用 `CAMPUS_DB` 覆盖。
- 生产部署必须设置 `JWT_SECRET`：`NODE_ENV=production` 且未设置 `JWT_SECRET` 时服务打印 `[启动失败]` 并直接退出（`exit 1`），避免误用开发默认密钥；开发环境未设置仅打印 `[安全提示]`。
- 也直接双击打开 `index.html`（`file://`）：前端会尝试连接 `http://localhost:3001`，连不上则自动走离线模式，**不影响离线版的独立运行**。

### 生产部署、备份与 CI

- **生产启动**：`NODE_ENV=production JWT_SECRET=<至少 32 位随机串> npm start`；缺少 `JWT_SECRET` 会拒绝启动。建议由反向代理（Nginx 等）终止 HTTPS 并转发到 `127.0.0.1:3001`。
- **数据库备份**：`npm run backup` 调用 `scripts/backup.js`，通过 SQLite 的 `VACUUM INTO` 在线生成一致性快照（不阻塞正在运行的服务），输出到 `backend/data/backups/campus-YYYYMMDD-HHmmss.db` 并打印路径与体积；目录不存在会自动创建。可用 `CAMPUS_DB` 指定其他库文件、`CAMPUS_BACKUP_DIR` 指定输出目录。备份目录已写入根目录 `.gitignore`，不会入库。
- **CI**：`.github/workflows/ci.yml` 在 push / pull_request 时于 `ubuntu-latest` 上使用 Node 22，进入 `backend` 目录（有 `package-lock.json` 则 `npm ci`，否则 `npm install`）执行 `npm test`。

### 常用命令

```bash
npm start                  # 启动服务
npm run dev                # 启动并监听文件变化（node --watch）
npm run seed -- --reset    # 清空业务表并重建种子数据（谨慎，会清掉在线模式下的改动）
npm run backup             # 在线备份数据库到 backend/data/backups/
npm test                   # 接口与权限回归测试（310 项，使用独立测试库 test-api.db，不污染正式数据）
npm i --no-save puppeteer-core   # 仅首次跑端到端测试需要（不写入 package.json，不下载浏览器）
node test/e2e.js           # 真实浏览器端到端测试（85 项，需先 npm start；使用本机 Chrome）
```

---

## 二、演示账号

| 角色 | 姓名 | 学号 / 工号（11 位） | 密码 | 说明 |
|---|---|---|---|---|
| 超级管理员 | `李婕` | `20260000001` | `20260000001` | 默认账号；学生工作处，可任命 / 撤销管理员、删除用户、查看全部后台 |
| 管理员 | `管理员` | `90000000001` | `admin123456` | 信息中心系统管理员；可审核内容、封禁普通用户、调整积分、处理反馈、维护注册名单 |
| 普通用户 | `林知夏` | `52242101001` | `52242101001` | 计算机学院学生；用于演示「普通用户进入后台被拦截」与正常前台操作 |

> 登录时姓名或学号 / 工号都可以作为账号；密码使用 bcrypt 加盐哈希存储，数据库中不保存明文。
> 三个演示账号统一使用 **11 位** 学号 / 工号；旧版 8 位 / 10 位学号的数据库需 `npm run seed -- --reset` 重建后使用新账号登录。

### 注册名单（白名单）

注册与登录都以 `roster` 表为唯一准入依据，**姓名 + 11 位学号 / 工号必须精确配对**（同时匹配同一条记录）。

| 字段 | 说明 |
|---|---|
| `name` | 姓名 |
| `code` | 11 位学号 / 工号（`/^\d{11}$/`，唯一） |
| `kind` | 身份类别：`student` 学生 / `staff` 校园员工 / `admin` 教职工·职能部门 |
| `title` | 具体身份：学生 / 快递员 / 保洁员 / 保安 / 辅导员 / 学院教务 / 系统管理员 / 超级管理员 |
| `dept` | 院系或部门（可空） |
| `role` | 账号角色（注册成功后写入 `users.role`）：`user` 普通用户或 `admin` 管理员，新增名单时独立选择；种子里的李婕为 `superadmin` |
| `used_by` / `used_at` | 已注册用户 id 与注册时间；非空表示该名额已使用 |

- **身份类别与账号角色分开**：学生用学号；快递员、保洁员、保安等校园员工用工号；教职工 / 职能部门（辅导员、学院教务、行政、系统管理员）用专属工号。`POST /api/admin/roster` 支持显式传 `role`（仅 `user` / `admin`，不允许 `superadmin`）；未传时学生与校园员工默认 `user`，教职工 / 职能部门默认 `admin`。因此可以把学生 / 员工单独设为管理员，也可以把教职工设为普通用户。
- **注册**：名单未命中 → `400 NOT_IN_ROSTER`（提示联系辅导员、所在学院或相关职能部门（管理员）核对）；已注册（`used_by` 非空或 `users` 已有同名 / 同编码）→ `409 ALREADY_EXISTS`；成功则写入 `role / identity / identity_label`、名单行回写 `used_by / used_at`，并赠送 70 积分（流水标题「新同学报到礼」）。
- **登录**：密码校验通过后校验名单准入：存在名单行满足 `code = users.student_id AND (name = users.username OR used_by = users.id)` 即通过（改名时已同步姓名与 `used_by`，不会再锁死账号）；无则 `403 IDENTITY_MISMATCH`。
- **改名（需管理员审批）**：`PATCH /api/users/me`（或 `POST /api/users/me/rename`）只**提交改名申请**，写入 `rename_requests` 表，不立即修改姓名。提交时校验：新姓名 2–20 字、不能与当前姓名相同（`400 SAME_USERNAME`）、不能与**其他用户**重名（`409 DUPLICATE_USERNAME`）、不能与名单内**其他人员**重名（`409 DUPLICATE_ROSTER_NAME`）、同一用户不能有两条待审核申请（`409 PENDING_RENAME_EXISTS`），并写审计 `rename.request`。`GET /api/users/me` 返回 `renameRequests` 列表（含状态与审核备注）。管理员在后台「改名审批」通过（`PATCH /api/admin/renames/:id { action: 'approve' }`）时才在事务内同步 `users.username`、`items.owner_name`、`roster.name`，并给申请人发站内消息、写审计 `rename.approve`；通过前会再次校验重名 / 名单冲突（冲突返回 `409 DUPLICATE_ROSTER_NAME` / `DUPLICATE_USERNAME`，申请保持待审核，可改为拒绝）。拒绝（`action: 'reject'`）可带 200 字内备注，写站内消息与审计 `rename.reject`；已处理申请不可重复审核（`409 RENAME_NOT_PENDING`）。
- **登录失败限流**：`src/lib/rateLimit.js` 零依赖内存 Map，以 `IP|账号（小写）` 为键统计 10 分钟窗口内的失败次数，最多 10 次；超出后登录直接返回 `429 TOO_MANY_ATTEMPTS`（「登录尝试次数过多，请 10 分钟后再试」，并带 `Retry-After` 头）；账号不存在或密码错误时计数，封禁 / 名单不符不计数，登录成功清零；按账号隔离。
- **权限收口**：`POST /api/admin/roster` 与批量导入中，最终 `role = admin`（含 `kind = admin` 且未传 `role` 的默认情形）仅超级管理员（`admin:role:manage`）可新增，普通管理员返回 `403 FORBIDDEN`（「只有超级管理员可以新增管理员名单；如仅需普通用户账号，请选择账号角色为普通用户」）。
- **后台维护接口**（权限点 `admin:roster:manage`，`admin` 与 `superadmin` 均可）：
  - `GET /api/admin/roster?q=&kind=&role=&status=`：`q` 模糊匹配姓名 / 编码 / 部门，`role` 取 `user` / `admin` / `superadmin`，`status` 取 `used` / `unused`；返回 `{ roster, total, stats: { total, used, unused } }`，最多 500 条。
  - `POST /api/admin/roster`：`{ name, code, kind, role?, title, dept }`；姓名 2–20 字、编码 11 位、`kind` 合法、`role` 取 `user` / `admin`（缺省按类别推导）、`title` 1–20 字（缺省用类别名）、`dept` ≤30 字；重复编码或姓名 `409 ALREADY_EXISTS`；`role = admin` 需超管；写入审计 `roster.add`。
  - `POST /api/admin/roster/import`：`{ rows: [{ name, code, kind?, role?, title?, dept? }] }`，`rows` 必须为 1–500 项数组（否则 `400 INVALID_ROWS`）；单事务逐行按单条规则校验，非法字段 / 批内或库内重复编码 / 重复姓名 / 普通管理员新增管理员行 → 记入 `skipped[{ index(1 起), name, code, reason }]`，不影响其余行；返回 `{ created, skipped, entries }` 与文案「导入完成：成功 X 条，跳过 Y 条」；写入审计 `roster.import`。
  - `DELETE /api/admin/roster/:id`：不存在 `404 ROSTER_NOT_FOUND`；已注册 `409 ROSTER_USED`（`该名单已完成注册，不能删除；如需限制登录请封禁对应用户`）；写入审计 `roster.delete`。
- 前端配套：后台「注册名单」支持**批量导入**（每行 2–6 列，中英文逗号或 Tab 分隔，身份类别 / 角色支持中文别名，解析失败的行由后端跳过并弹窗列出明细，最多列前 50 条）与**导出 CSV**（按当前筛选条件，UTF-8 BOM + RFC4180 转义，文件名 `注册名单-YYYYMMDD.csv`）；「用户管理」标题右侧显示「注册名单另有 X 个名额待注册」或「名单已全部注册」并可一键跳到名单视图（`GET /api/admin/users` 返回体新增 `roster` 统计）。
- **预设名单**（14 条，定义在 `js/data.js` 的 `CampusData.roster`，`seed.js` 通过 `loadFrontendData()` 读取写入）：
  - 学生：林知夏 `52242101001`（已注册）、周予安 `20260000002`、苏晚 `20260000003`、许知远 `20260000004`、陈屿 `20260000005`、沈星回 `20260000006`
  - 校园员工：王大力 `86000000001`（快递员 / 校园快递服务中心）、王秀兰 `86000000002`（保洁员 / 后勤保障部）、赵立军 `86000000003`（保安 / 保卫处）
  - 教职工 / 职能部门：管理员 `90000000001`（系统管理员 / 信息中心，已注册）、张明 `91000000001`（辅导员 / 计算机学院）、李敏 `91000000002`（学院教务 / 计算机学院）、郑海 `91000000003`（后勤管理员 / 后勤保障部）
  - 超级管理员：李婕 `20260000001`（超级管理员 / 学生工作处，已注册）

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
| `admin:roster:manage` | 维护注册名单（学号 / 工号） | | | ✓ | ✓ |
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
| `users` | 账号 | id、username、student_id、password_hash、role、identity（身份类别）、identity_label（具体身份）、status、points、credit、tasks_done |
| `roster` | 注册名单（白名单） | id、name、code（11 位，唯一）、kind、title、dept、role、used_by、used_at、created_at |
| `items` | 三类业务条目 | id、type(lost/errand/idle)、category、title、description、status、owner_id、owner_name、reward、price、image、extra(JSON) |
| `ledger` | 积分流水 | id、user_id、delta、title、type、balance、ref |
| `favorites` | 收藏 | user_id + item_id 联合主键 |
| `feedback` | 反馈 | id、user_id、name、contact、type、content、status、reply |
| `messages` | 站内消息（含留言与回复） | id、user_id、title、body、read、parent_id（父留言）、item_id（关联条目）、sender_id、sender_name（发送者）、reply_to_name（被回复人） |
| `audit_logs` | 审计日志 | id、actor_id、actor_name、actor_role、action、target_type、target_id、detail |
| `ratings` | 信用评价 | id、item_id、from_user_id、to_user_id、score（1–5）、comment、created_at，`UNIQUE(item_id, from_user_id)`（每人每单一次） |

> `items.extra` 保存与前端字段一致的可扩展数据：`kind`（拾物/寻物）、`tags`、`question`、`answer`、`deadline`、`deadlineHours`、`deduct`、`credit`、`acceptedBy`、`claimedBy`、`buyer` 等。接口返回的字段名与前端种子数据保持一致，前端无需改动渲染代码。

---

## 五、接口清单

统一返回结构：`{ ok: boolean, data: any, message: string, code?: string }`。
需要登录的接口带请求头 `Authorization: Bearer <token>`。

### 认证

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| POST | `/api/auth/register` | 公开 | 注册：`{ username, studentId, password? }`；`studentId` 为 11 位学号 / 工号，必须与姓名同时命中注册名单（否则 `400 NOT_IN_ROSTER`）；密码缺省为学号 / 工号，赠送 70 积分；同一 IP 10 分钟最多 20 次请求（请求进入即计数，校验失败也计），超限 `429 TOO_MANY_REQUESTS` + `Retry-After` |
| POST | `/api/auth/login` | 公开 | 登录：`{ username, password }`，返回 `token`、`user`、`permissions`；同一 IP + 账号 10 分钟内失败 10 次后返回 `429 TOO_MANY_ATTEMPTS`；密码通过后校验名单准入（`code` 相同且姓名一致或 `used_by` 为本人），否则 `403 IDENTITY_MISMATCH` |
| GET | `/api/auth/me` | 登录 | 当前用户与权限点 |
| POST | `/api/auth/logout` | 登录 | 登出（JWT 无状态，客户端丢弃 token） |

### 条目（失物 / 跑腿 / 闲置）

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/api/items?type=&category=&status=&q=&ownerId=&page=&limit=` | 公开 | 列表、筛选、关键词搜索、分页。`ownerId` 过滤口径：仅发布者本人或管理员可列出其全部条目（含匿名）；游客与其他用户只能看到该发布者的非匿名条目（匿名条目不能被按 `ownerId` 反查） |
| GET | `/api/items/:id` | 公开 | 详情（登录时附带 `favorited` 与 `myRating: { score, comment } | null`，公开列表同样附带 `myRating`，不泄露他人评分明细） |
| POST | `/api/items` | 登录 | 发布；状态由服务端按类型设定，客户端传入的 `status` 会被忽略；传 `anonymous: true` 为匿名发布 |
| PATCH | `/api/items/:id` | 本人或管理员 | 修改标题 / 描述 / 分类 / 地点 / 图片 / 悬赏 / 价格 / 问答 / `anonymous`（切换匿名）等；普通用户不能直接改状态 |
| DELETE | `/api/items/:id` | 本人或管理员 | 删除条目 |
| POST | `/api/items/:id/actions` | 登录 | 状态机动作：`{ action, answer?, usePoints? }` |
| POST | `/api/items/:id/messages` | 登录 | 给发布者留言，写入对方站内消息；同一 `IP|用户` 10 分钟最多 40 次，超限 `429 TOO_MANY_REQUESTS` + `Retry-After`。v8 起支持 `{ text, parentId? }`：带 `parentId` 为回复该条目下的指定留言，仅原留言接收人 / 条目发布者 / 已完成方参与者 / 管理员可回复（否则 `403 REPLY_FORBIDDEN`），父留言不存在或不属于该条目返回 `400 INVALID_PARENT`；留言写入 `item_id / sender_id / sender_name` |
| POST | `/api/items/:id/rating` | 登录 | 提交信用评价：`{ score（1–5 整数）, comment?（≤200 字） }`；仅已完成条目（失物已归还 / 跑腿已完成 / 闲置已售）的交易双方可评价，每人每单一次、禁止自评；返回 `{ rating, credit }`；未完成 `409 NOT_COMPLETED`、非参与者 `403 NOT_PARTICIPANT`、重复 `409 ALREADY_RATED`、非法评分 `400 INVALID_SCORE` |

> **匿名发布口径**：`items.anonymous = 1` 的条目在公开列表、详情、搜索、收藏夹、状态动作返回中对游客与其他用户显示 `owner: '匿名同学'`、`ownerId: null`，且公开搜索 `q` 不会按真实发布者姓名命中匿名条目；`GET /api/items?ownerId=` 也只有发布者本人或管理员能看到匿名条目（游客与其他用户只能列出该发布者的非匿名条目，不能按 `ownerId` 枚举匿名内容）；发布者本人与管理员调用公开接口时仍返回真实 `owner` / `ownerId`。管理后台 `GET /api/admin/items` 始终返回真实发布者并附带 `ownerStudentId` / `ownerIdentity` / `ownerIdentityLabel`，可按真实姓名搜索，并可用 `anonymous=1` 只看匿名条目。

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

### 图片上传与信用评价 / 站内消息（v8）

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| POST | `/api/uploads` | 登录 | 图片上传落盘：`{ dataUrl }`（仅 png / jpeg / jpg / webp / gif 的 base64 dataURL，解码后 ≤ 2MB），写入 `backend/data/uploads/<id>.<ext>`，返回 `{ url: '/uploads/<文件名>', size }`；同一 `IP|用户` 10 分钟最多 30 次（`429 TOO_MANY_REQUESTS` + `Retry-After`）；非法格式 `400 INVALID_IMAGE`、超限 `413 IMAGE_TOO_LARGE` |
| GET | `/uploads/<文件名>` | 公开 | 上传图片静态访问（`maxAge: 7d`，`fallthrough: false`），文件不存在返回 JSON 404 |
| GET | `/api/ratings?userId=&itemId=&fromUserId=` | 公开 | 信用评价列表（按 `created_at DESC`，最多 200 条）；`userId` / `itemId` / `fromUserId` 可任意组合过滤；传 `userId` 时按 `to_user_id` 过滤并同时返回 `credit: { avgScore, count, level }`，不传则返回 `{ ratings }`；每条含 `id / itemId / itemTitle / score / comment / createdAt / fromId / toId / fromName`；匿名条目对游客、其他用户隐藏评价者姓名（`fromName: '匿名同学'`），管理员 / 评价者本人 / 交易参与者可见真实姓名 |
| GET | `/api/messages?itemId=` | 登录 | 当前用户站内消息；传 `itemId` 仅返回该条目关联留言；每条含 `id / title / body / read / createdAt / parentId / itemId / senderId / senderName / replyToName / parentSenderName`（旧消息对应字段为 `null`） |

> **信用聚合 `credit`**：`toUser()` 与 `GET /api/ratings?userId=` 返回 `{ avgScore, count, level }`；无评价时 `avgScore: null / count: 0 / level: '暂无评价'`，有评价按均分取 `≥4.5 优秀`、`≥3.5 良好`、`≥2.5 一般`、其余 `待提升`。`GET /api/items/:id` 与公开列表在登录时附带 `myRating: { score, comment }`（当前用户对该条目的评价，未评为 `null`，不泄露他人评分明细）。
> **匿名条目下的评价保护**：评价对象本身 `fromId` / `toId` 保留用于判断「我是否已评过」，仅在匿名条目场景隐藏非授权访问者的 `fromName`。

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
| GET | `/api/users/me` | 资料（含信用聚合 `credit: { avgScore, count, level }`）+ 积分流水 + 收藏 + 消息 + 我的改名申请 `renameRequests`（前端同步用） |
| PATCH | `/api/users/me`（别名 `POST /api/users/me/rename`） | **提交改名申请**（不立即生效，需管理员审核通过）：`{ username, reason? }`；与当前姓名相同 `400 SAME_USERNAME`，与名单内其他人员重名 `409 DUPLICATE_ROSTER_NAME`，users 内重名 `409 DUPLICATE_USERNAME`，已有待审核申请 `409 PENDING_RENAME_EXISTS` |
| GET | `/api/users/me/renames` | 我的改名申请列表（最近 20 条） |
| POST | `/api/users/me/password` | 修改密码：`{ oldPassword, newPassword }`（原密码错误 `400 BAD_PASSWORD`，新密码 6–32 位） |
| GET | `/api/users/me/ledger` | 积分流水 |
| GET | `/api/users/me/favorites` | 收藏列表 |
| POST | `/api/users/me/favorites/:itemId` | 收藏 / 取消收藏（toggle） |
| GET | `/api/users/me/messages` | 站内消息 |
| POST | `/api/users/me/messages/:id/read` | 标记已读（只能操作本人消息，否则 `404`） |

### 反馈

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| POST | `/api/feedback` | 公开（游客可投） | 提交反馈；同一 IP 10 分钟最多 15 次，超限 `429 TOO_MANY_REQUESTS` + `Retry-After` |
| GET | `/api/feedback/mine` | 登录 | 我的反馈 |

### 管理后台（`/api/admin/*`，均需登录且角色 ≥ 管理员）

| 方法 | 路径 | 所需权限 | 说明 |
|---|---|---|---|
| GET | `/api/admin/stats` | `admin:stats:view` | 用户 / 内容 / 积分 / 反馈 / 注册名单 / 待审核改名（`renames.pending`）/ 信用评价（`ratings: { total, avgScore }`）统计、近 7 日趋势数组 `daily[{ date, items, users, feedback, ratings }]` + 最近内容（含匿名条目真实发布者）与日志 |
| GET | `/api/admin/users?q=&role=&identity=&status=&page=&limit=` | `admin:user:manage` | 用户列表（含发布数、身份 `identity` 与具体身份，不含密码哈希）；`identity` 取 `student` / `staff` / `admin`，可与 `role` 组合筛选；返回体额外带 `roster: { total, used, unused }` 供「待注册提示」使用 |
| GET | `/api/admin/users/:id` | `admin:user:manage` | 用户详情与流水 |
| PATCH | `/api/admin/users/:id` | `admin:user:manage`（status）/ `admin:role:manage`（role） | 封禁 / 解封、修改角色 |
| POST | `/api/admin/users/:id/points` | `admin:user:manage` | 调整积分：`{ delta, reason }`，写流水与审计 |
| DELETE | `/api/admin/users/:id` | `admin:user:delete` | 删除用户（仅超管）；同时释放其占用的注册名单名额（`roster.used_by / used_at` 置空），原姓名 + 学号 / 工号可重新注册，该名单行也可被删除 |
| GET | `/api/admin/roster?q=&kind=&role=&status=` | `admin:roster:manage` | 注册名单列表（姓名 / 编码 / 部门搜索，身份类别、账号角色与注册状态筛选）+ `{ total, stats: { total, used, unused } }`，最多 500 条 |
| POST | `/api/admin/roster` | `admin:roster:manage` | 新增名单：`{ name, code, kind, role?, title, dept }`；`role` 仅 `user` / `admin`，缺省时 admin 类别 → 管理员、其余 → 普通用户；`role = admin` 仅超管可加（否则 `403 FORBIDDEN`）；写审计 `roster.add` |
| POST | `/api/admin/roster/import` | `admin:roster:manage` | 批量导入：`{ rows }`（1–500 项）；单事务逐行校验，失败行进 `skipped` 明细；返回 `{ created, skipped, entries }`；写审计 `roster.import` |
| DELETE | `/api/admin/roster/:id` | `admin:roster:manage` | 删除未注册名单；已注册 `409 ROSTER_USED`；写审计 `roster.delete` |
| GET | `/api/admin/renames?status=pending\|approved\|rejected` | `admin:user:manage` | 改名申请列表（含申请人姓名 / 学号工号 / 身份、原姓名 → 新姓名、理由、审核人 / 备注 / 时间）；返回 `{ renames, total, pending }`，`pending` 为全部待审核数量 |
| PATCH | `/api/admin/renames/:id` | `admin:user:manage` | 审核改名：`{ action: 'approve' \| 'reject', note?<200字 }`；通过时二次校验重名并在事务内更新 `users.username` / `items.owner_name` / `roster.name`、发站内消息、写审计 `rename.approve`；拒绝写审计 `rename.reject`；已处理 `409 RENAME_NOT_PENDING` |
| GET | `/api/admin/items?type=&status=&q=&anonymous=&page=&limit=` | `admin:moderate` | 全部内容审核列表：**始终返回真实发布者**，每条含 `anonymous`、`ownerStudentId`、`ownerIdentity`、`ownerIdentityLabel`；`q` 可按真实发布者姓名搜索（含匿名内容）；`anonymous=1` 只返回匿名发布的条目（仅认 `1`，其他值忽略） |
| PATCH | `/api/admin/items/:id` | `admin:moderate` | 强制修改状态（审核下架 / 恢复，不触发积分） |
| DELETE | `/api/admin/items/:id` | `admin:moderate` | 删除内容 |
| GET | `/api/admin/feedback?status=&from=&to=` | `admin:feedback:manage` | 反馈列表；`from` / `to` 为 `YYYY-MM-DD` 闭区间日期筛选（非法格式 `400 INVALID_DATE`） |
| PATCH | `/api/admin/feedback/:id` | `admin:feedback:manage` | 保存状态与回复，自动给提交者发站内消息 |
| GET | `/api/admin/ratings` | `admin:moderate` | 评价管理列表（按 `created_at DESC`，最多 200 条 + `total`）；返回真实双方姓名（含 `toName`），不隐藏匿名条目的评价者 |
| GET | `/api/admin/logs?limit=&from=&to=` | `admin:logs:view` | 审计日志；支持 `from` / `to` 日期筛选（非法格式 `400 INVALID_DATE`） |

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
- **输入校验**：学号 / 工号 11 位数字（`/^\d{11}$/`）、密码 6–32 位、姓名 2–20 字、标题 / 描述长度、分类必须属于对应模块、图片地址格式与体积限制、请求体上限 6MB。
- **注册准入**：注册与登录都以 `roster` 表为准（注册需姓名 + 11 位学号 / 工号精确配对；登录以编码为锚点、姓名一致或已绑定本人即通过）；名单行 `used_by` 标记防止同一名额重复注册；已注册名单禁止删除（`ROSTER_USED`）；改名需管理员审核通过后才同步名单姓名，仍不允许改成名单内其他人员姓名（`DUPLICATE_ROSTER_NAME`）。
- **改名审批**：`rename_requests` 表记录每次申请（`old_name` / `new_name` / `reason` / `status` / `review_note` / `reviewed_by` / `reviewed_at`）；只有 `status = 'pending'` 可审核，通过时事务内同步 `users.username`、`items.owner_name`、`roster.name` 并发站内消息，拒绝时记录原因并通知申请人；删除用户会级联清理其改名申请。
- **权限收口**：管理员名单（`role = admin`，含 `kind = admin` 默认角色）仅超级管理员可新增（单条与批量导入同规则）；普通管理员只能新增普通用户名单。
- **登录防爆破**：同一 IP + 账号 10 分钟窗口内失败 10 次后返回 `429 TOO_MANY_ATTEMPTS`（`Retry-After`），登录成功清零，按账号隔离（内存 Map，进程重启清零）。
- **通用接口限流**：`src/lib/rateLimit.js` 的 `hit / limitMiddleware` 滑动窗口计数（与登录失败计数互相独立，请求进入即计数、不区分成功失败）：`POST /api/auth/register` 按 IP 20 次 / 10 分钟、`POST /api/feedback` 按 IP 15 次 / 10 分钟、`POST /api/items/:id/messages` 按 `IP|用户` 40 次 / 10 分钟；超限返回 `429 TOO_MANY_REQUESTS`（「操作过于频繁，请稍后重试」）并带 `Retry-After`（秒）。
- **生产密钥保护**：`NODE_ENV=production` 且未设置 `JWT_SECRET` 时服务打印 `[启动失败]` 并 `exit 1` 拒绝启动；开发环境仅提示 `[安全提示]`。
- **匿名防反查**：公开 `GET /api/items?ownerId=` 对游客与其他用户强制附加 `anonymous = 0`，仅发布者本人与管理员可列出其匿名条目。
- **删除用户释放名额**：`DELETE /api/admin/users/:id` 在同一事务内清空该用户占用的 `roster.used_by / used_at`，原姓名 + 学号 / 工号可重新注册，名单行也可再删除。
- **积分安全**：所有扣减走 `addLedger`，余额不足直接拒绝并回滚事务；积分调整写流水且记审计。
- **审计**：管理员的内容审核、用户封禁、角色变更、积分调整、删除、反馈回复、注册名单增删与批量导入全部写入 `audit_logs`。
- **静态目录隔离**：`/backend/*` 一律 404，数据库文件与后端源码无法通过 HTTP 下载；仅托管前端静态页面。上传目录 `backend/data/uploads/` 中的文件经 `/uploads/<文件名>` 只读访问（文件名由服务端 `uid('IMG')` 生成、扩展名白名单映射，`fallthrough: false` 下不存在返回 JSON 404，不暴露目录列表）。
- **图片上传校验**：`POST /api/uploads` 仅接受 png / jpeg / jpg / webp / gif 的 base64 dataURL，解码后 ≤ 2MB，不接受外部 URL 或任意文件名；条目 `image` 字段只允许 `http(s)://`、`data:image/`、`images/`、`screenshots/` 或 `/uploads/[A-Za-z0-9._-]+`，拒绝 `..` 目录穿越（`400 INVALID_IMAGE`）。
- **信用评价防刷与权限**：仅已完成条目的交易双方可互评（`completedParticipants` 按 lost 已归还 / errand 已完成 / idle 已售 判定参与者），评分为 1–5 整数、评语 ≤ 200 字，`UNIQUE(item_id, from_user_id)` 防重复，禁止自评；写评价同时写审计 `rating.create`；匿名条目下的评价者对非授权访问者显示「匿名同学」，不泄露身份，且不通过 `myRating` 暴露他人评分。
- **留言回复权限**：带 `parentId` 的回复仅允许原留言接收人、条目发布者、已完成条目参与者或管理员发起，父留言必须属于同一 `itemId`；回复写入 `parent_id / item_id / sender_id / sender_name / reply_to_name` 并进入站内消息，前端可按 `itemId` 拉取留言串。
- **后台日期筛选**：`from` / `to` 经 `dateRangeWhere` 严格校验 `YYYY-MM-DD` 并映射 `T00:00:00.000Z`–`T23:59:59.999Z` 闭区间，非法日期返回 `400 INVALID_DATE`。
- **CORS**：允许 `file://` 打开页面时的跨域调用（仅 `Authorization` 头，不允许携带 Cookie）。

---

## 七、目录结构

```
backend/
├── package.json
├── README.md
├── data/
│   ├── campus.db                 SQLite 数据库（首次启动自动生成）
│   ├── backups/                  npm run backup 生成的备份（不入库）
│   └── uploads/                  图片上传落盘目录（/uploads 静态访问，不入库）
├── scripts/
│   └── backup.js                 在线备份（VACUUM INTO → data/backups/campus-YYYYMMDD-HHmmss.db）
├── src/
│   ├── server.js                 入口：建表 / 种子 / 中间件 / 路由 / 静态托管（生产缺 JWT_SECRET 拒绝启动）
│   ├── db.js                     连接、建表、行 → 前端口径对象
│   ├── seed.js                   种子数据（vm 加载前端 js/data.js 保证 45 条内容与 14 条注册名单一致）
│   ├── lib/
│   │   ├── roles.js              角色与权限矩阵（单一事实来源）
│   │   ├── constants.js          分类、状态、默认状态、统一 PRICING 定价常量
│   │   ├── pricing.js            抵扣换算、托管预扣 / 结算 / 退回
│   │   ├── http.js               ApiError / ok / wrap 等响应助手
│   │   ├── rateLimit.js          登录失败限流 + 通用接口计数限流（hit / ipOf / limitMiddleware）
│   │   ├── ratings.js            信用评价创建、参与者 / 重复 / 自评校验与序列化（匿名保护）
│   │   └── tx.js                 事务、积分流水、审计
│   ├── middleware/
│   │   └── auth.js               JWT 校验、requirePerm、requireRole
│   └── routes/
│       ├── auth.js               注册（IP 限流）/ 登录（失败限流 + 名单校验）/ 当前用户
│       ├── users.js              我的资料（提交改名申请 / 我的改名申请）、流水、收藏、消息、修改密码
│       ├── items.js              条目 CRUD、状态机、留言与回复（IP|用户 限流）、ownerId 防反查、评价入口
│       ├── uploads.js            图片上传落盘 POST /api/uploads（IP|用户 限流、≤2MB、格式白名单）
│       ├── ratings.js            公开评价列表 GET /api/ratings（组合过滤、匿名保护）
│       ├── messages.js           当前用户站内消息 GET /api/messages?itemId=
│       ├── feedback.js           反馈提交（IP 限流）
│       └── admin.js              后台：统计（含 ratings / daily）/ 用户（删除释放名单）/ 注册名单（含批量导入）/ 内容（anonymous=1）/ 反馈与日志（from/to）/ 评价管理
└── test/
    ├── api.test.js               接口与权限回归测试（310 项）
    └── e2e.js                    浏览器端到端测试（85 项）
```

仓库根目录 `deploy/` 存放生产部署配置：`ecosystem.config.cjs`（PM2 单实例）、`nginx.conf.example`（Nginx 反代与上传代理）、`campus-hub.service`（systemd 单元示例），详见「十二、生产部署」。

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

> 说明：Vue 3 进阶版（`advanced/`）已通过 `advanced/src/api.js` 接入同一套后端接口（JWT 登录、在线分页拉全同步，后端不可达时自动回退本地种子数据），支持匿名发布、编辑、图片上传、留言回复与信用评价；构建产物在 `advanced/dist/`。

---

## 九、验证记录

| 测试 | 内容 | 结果 |
|---|---|---|
| `npm test`（`test/api.test.js`） | 游客权限、注册登录、越权防护、管理员 / 超管权限边界、三类状态机与积分结算、定价范围与抵扣校验、发布托管与退回、内容审核、反馈与站内消息、审计日志、用户删除、静态目录保护、注册名单与身份角色（未入册 / 配对失败 / 名单注册与登录 / 后台增删名单 / 已注册不可删）、改名申请与管理员审批（待审核不改名 / 重复申请 / 重名冲突 / 通过后同步名单与条目 / 拒绝通知 / 审核时二次冲突校验）、管理员名单权限收口、登录失败限流、批量导入与跳过明细、用户列表名单统计、修改密码与消息已读、匿名发布（公开列表与详情隐藏 / 搜索防反查 / 后台可见真实发布者与学号 / 本人可管理 / 切换匿名 / 收藏夹与动作返回）、`ownerId` 过滤防反查（游客 / 其他用户 / 本人 / 管理员四种视角）、后台 `anonymous=1` 只看匿名、删除用户释放名单名额并可重新注册登录、通用限流（反馈 / 留言 / 注册触发 `429 TOO_MANY_REQUESTS` + `Retry-After`）、图片上传（401 / 格式校验 / ≤2MB / 落盘与静态访问 404 / 上传限流 429 / 条目 image 允许 `/uploads` 与拒绝目录穿越）、信用评价（非参与者 403 / 非法评分与超长评语 400 / 未完成 409 / 重复 409 / 自评 400 / `myRating` / `credit` 聚合与等级 / 匿名保护与后台可见真实姓名 / 组合过滤）、留言双向回复（字段完整 / `itemId` 过滤 / 非法 parentId 400 / 无关用户 403 / 发布者与参与者与管理员可回复）、后台统计 `ratings` 与 `daily`、反馈与日志 `from/to` 日期筛选与非法日期 400 | 310 / 310 通过 |
| `node test/e2e.js` | 在线探测、管理员 / 超管 / 普通用户登录跳转、后台视图（注册名单视图与导入导出按钮、超管 / 非超管名单弹窗差异、改名审批视图 / 拒绝弹窗 / 已拒绝筛选 / 侧栏待审核徽标、匿名条目后台可见真实发布者、内容审核「只看匿名发布」筛选、概览信用评价卡片与近 7 日趋势图、评价管理视图真实双方姓名与评语）、个人中心角色徽标与「消息通知 / 账号安全」（含改名申请表单与历史记录、我的信用与收到的评价）、前台发布弹窗匿名勾选与游客视角匿名展示、发布者「编辑内容」并切换匿名、图片上传与留言回复、评价入口与展示、弹窗 `role="dialog"` / Tab 焦点陷阱 / Esc 关闭 / 焦点还原、普通用户权限拦截页、在线发布、在线接单、后端不可达时回退离线 | 85 / 85 通过 |

端到端测试截图保存在工作区 `lab_shots/online/`（管理员与超管后台、用户管理、内容审核、反馈处理、操作日志、权限说明、普通用户拦截页、在线首页等）。

---

## 十、常见问题

**Q：启动时报端口被占用？**
换端口：`PORT=3002 npm start`，然后访问 `http://localhost:3002/`。

**Q：想重新开始演示数据？**
`npm run seed -- --reset`（或直接删除 `backend/data/campus.db` 后重新 `npm start`）。

**Q：为什么登录后直接进了管理后台？**
管理员 / 超级管理员登录后按角色跳转到 `admin.html`；在后台左下角点「返回网站前台」即可回到 `index.html`。普通用户登录后回到前台。

**Q：为什么提示「未在注册名单中」？**
注册采用名单制：姓名与 11 位学号 / 工号必须由辅导员、所在学院或相关职能部门（管理员）提前录入注册名单（学生用学号，快递员 / 保洁员 / 保安等校园员工用工号，管理员用专属工号），并在后台「注册名单」视图中可见。核对无误仍无法注册时请管理员在「注册名单」新增该条记录。

**Q：为什么登录提示「姓名与学号 / 工号不在注册名单中」？**
账号的学号 / 工号在名单中找不到对应记录（例如从旧版本数据库升级而来、或名单行被管理员删除）。改名申请经管理员审批通过时会自动同步名单姓名，不会再因改名触发；如仍出现请联系管理员核对名单，旧版数据库请执行 `npm run seed -- --reset` 重建种子账号与名单。

**Q：提交改名申请后多久生效？**
改名不会立即生效：申请进入后台「改名审批」队列，管理员通过后才会更新账号姓名、已发布内容的展示名与注册名单，并给你发站内消息；被拒绝时会附上原因，可修改后重新提交。待审核期间不能重复提交，新姓名也不能与名单内其他人员或已有用户重名。

**Q：为什么提示「登录尝试次数过多，请 10 分钟后再试」？**
同一 IP + 同一账号在 10 分钟内连续登录失败（账号不存在或密码错误）达到 10 次触发限流（`429 TOO_MANY_ATTEMPTS`），等待窗口过去或登录成功即清零；限流按账号隔离，不影响其他账号。

**Q：普通管理员为什么新增不了管理员名单？**
权限收口：`role = admin` 的名单（含 `kind = admin` 默认角色）仅超级管理员（李婕）可新增，普通管理员只能新增普通用户名单（只能先建成普通用户，再由超级管理员在用户管理中任命管理员）。批量导入中这类行会被跳过并在明细中说明。

**Q：`npm test` 会不会改动演示数据？**
不会。测试使用独立数据库 `backend/data/test-api.db` 与端口 3012，结束后自动清理。

**Q：怎么备份在线数据库？备份会不会中断服务？**
执行 `npm run backup`（`node scripts/backup.js`），通过 SQLite `VACUUM INTO` 生成一致性快照到 `backend/data/backups/campus-YYYYMMDD-HHmmss.db`，不阻塞正在运行的服务；备份目录已被 `.gitignore` 忽略。恢复时停服后用备份文件替换 `backend/data/campus.db`（并删除同名 `-wal` / `-shm`）即可。

**Q：生产环境启动直接退出并提示 `[启动失败]`？**
`NODE_ENV=production` 时必须显式设置 `JWT_SECRET` 环境变量，否则服务拒绝启动，防止误用开发默认密钥。执行 `NODE_ENV=production JWT_SECRET=<随机长串> npm start` 即可。

**Q：Node 版本低于 22.5？**
本项目使用内置 `node:sqlite`。请升级 Node 22.5+；或把 `db.js` 换成 `better-sqlite3`（API 基本一致）。

---

*后端扩展模块 · 李婕*

---

## 十一、v8 新接口与数据

### 图片上传落盘

| 项目 | 说明 |
|---|---|
| 接口 | `POST /api/uploads`，需登录；请求体 `{ dataUrl }`（png / jpeg / jpg / webp / gif 的 base64 dataURL）；同一 `IP|用户` 10 分钟最多 30 次（`429 TOO_MANY_REQUESTS` + `Retry-After`） |
| 校验 | 格式不合法 `400 INVALID_IMAGE`；解码后为空或 > 2MB 返回 `413 IMAGE_TOO_LARGE`；服务端生成文件名 `IMG-<id>.<ext>`，不接受客户端文件名 |
| 存储与访问 | 写入 `backend/data/uploads/`（已加入 `.gitignore`），返回 `{ url: '/uploads/<文件名>', size }`；`/uploads` 静态服务 7 天缓存，`fallthrough: false` 下不存在返回 JSON 404 |
| 条目兼容 | 条目 `image` 允许 `/uploads/[A-Za-z0-9._-]+`，同时保留既有 `data:image/`、`http(s)://`、`images/`、`screenshots/` 路径；`/uploads/../` 等目录穿越返回 `400 INVALID_IMAGE` |

### 信用评价

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/items/:id/rating` | `{ score: 1–5 整数, comment?: ≤200 字 }`；仅已完成条目（lost 已归还 / errand 已完成 / idle 已售）的交易双方可互评，每人每单一次、不可自评；返回 `{ rating, credit }`；错误码 `400 INVALID_SCORE / INVALID_COMMENT / CANNOT_RATE_SELF`、`403 NOT_PARTICIPANT`、`404 NOT_FOUND`、`409 NOT_COMPLETED / ALREADY_RATED`；写入审计 `rating.create` |
| GET | `/api/ratings?userId=&itemId=&fromUserId=` | 公开；三个参数任意组合过滤，按 `created_at DESC` 最多 200 条；`userId` 按 `to_user_id` 过滤并同时返回 `credit`，不传 `userId` 只返回 `{ ratings }`；每条含 `fromId / toId / fromName / toName?`，后台接口额外返回 `toName`；匿名条目对游客与其他用户隐藏 `fromName` 为「匿名同学」，管理员 / 评价者本人 / 交易参与者可见真实姓名 |
| 数据表 `ratings` | `id, item_id, from_user_id, to_user_id, score(1–5), comment, created_at`，`UNIQUE(item_id, from_user_id)`，索引 `idx_ratings_to(to_user_id)` |
| 信用聚合 | `creditOf(userId)` 返回 `{ avgScore, count, level }`：无评价为 `{ avgScore: null, count: 0, level: '暂无评价' }`；均分 `≥4.5 优秀`、`≥3.5 良好`、`≥2.5 一般`、其余 `待提升`；挂载在 `toUser().credit` 与 `GET /api/ratings?userId=` 返回体 |
| 条目附带 | `GET /api/items/:id` 与公开列表为登录用户附带 `myRating: { score, comment } | null`（仅当前用户自己的评价） |
| 后台 | `GET /api/admin/ratings`（`admin:moderate`）：`{ ratings, total }`，展示真实双方姓名；`GET /api/admin/stats` 新增 `stats.ratings: { total, avgScore }` 与近 7 天 `stats.daily[{ date, items, users, feedback, ratings }]` |

### 留言双向回复

- `messages` 表新增列：`parent_id`（回复的父留言）、`item_id`（关联条目）、`sender_id`、`sender_name`、`reply_to_name`；旧库在 `initSchema()` 中自动 `ALTER TABLE` 补齐，索引 `idx_messages_parent` / `idx_messages_item` 在列补齐后创建。
- `POST /api/items/:id/messages`：`{ text, parentId? }`；不带 `parentId` 为给发布者留言；带 `parentId` 为回复该条目下的指定留言，权限为原留言接收人 / 条目发布者 / 已完成方参与者 / 管理员，否则 `403 REPLY_FORBIDDEN`；父留言不存在或 `parent.item_id !== :id` 返回 `400 INVALID_PARENT`；保留 `IP|用户` 10 分钟 40 次限流。
- `GET /api/messages?itemId=<id>`：当前用户站内消息，可按 `itemId` 过滤；返回 `{ messages }`，每条含 `id / title / body / read / createdAt / parentId / itemId / senderId / senderName / replyToName / parentSenderName`。

### 后台日期筛选

- `GET /api/admin/feedback?status=&from=&to=` 与 `GET /api/admin/logs?limit=&from=&to=` 支持 `from` / `to`（`YYYY-MM-DD`），按 `created_at` 取 `[from T00:00:00.000Z, to T23:59:59.999Z]` 闭区间；格式非法或日期不存在返回 `400 INVALID_DATE`。
- 审计日志新增 `rating.create` 动作标签。

### 数据迁移与验证

- 旧库升级：`initSchema()` 幂等补建 `ratings` 表与 `messages` 新列；`npm run seed -- --reset` 的清空列表已包含 `ratings`（与 `items / ledger / favorites / feedback / messages / audit_logs / roster / rename_requests / users` 一并清空后再种）。
- 测试：接口 `npm test` **310 / 310 通过**（第 19 节 38 项覆盖上传 / 评价 / 回复 / 后台趋势与日期筛选）；浏览器端到端 `node test/e2e.js` **85 / 85 通过**。

---

## 十二、生产部署

配置文件位于仓库根 `deploy/`：`ecosystem.config.cjs`（PM2）、`nginx.conf.example`（Nginx 反代示例）、`campus-hub.service`（Linux systemd 单元示例）。以下用 `<仓库根>` 表示项目根目录的绝对路径，请按实际部署位置替换，不要写死本机用户名目录。

### 第一步：配置 `JWT_SECRET`

`NODE_ENV=production` 且未设置 `JWT_SECRET` 时服务会打印 `[启动失败]` 并 `exit 1`，拒绝启动；`deploy/ecosystem.config.cjs` 中**不硬编码密钥**，需由外部环境提供：

```bash
# Linux / macOS：生成至少 32 位随机串
export JWT_SECRET="$(openssl rand -hex 32)"
# 如需重启后仍生效（PM2 开机自启场景），写入独立文件并限制权限：
#   sudo umask 077 && printf 'JWT_SECRET=%s\n' "$JWT_SECRET" | sudo tee /etc/campus-hub.env
```

> 若 PM2 daemon 在设置 `JWT_SECRET` 之前已运行，执行 `pm2 restart campus-hub --update-env` 后再 `pm2 save`；改完环境变量后普通 `restart` 不会更新旧值。

### 第二步：启动服务（PM2 或 systemd 二选一）

**方案 A：PM2（推荐，配置见 `deploy/ecosystem.config.cjs`）**

单实例 `fork` 模式（`instances: 1`）：SQLite 为单文件，刻意不开多实例以避免写入竞争；`max_memory_restart: 256M`、`shutdown_signal: SIGTERM`、`kill_timeout: 5000`，与 `server.js` 中的 SIGTERM 优雅关闭配套。

```bash
cd <仓库根>
mkdir -p deploy/logs
pm2 start deploy/ecosystem.config.cjs --env production
pm2 save                       # 黄金法则：每次改配置 / 加进程 / 换环境后立即执行
pm2 status
pm2 logs campus-hub --lines 50
```

Linux 免登录自启与日志轮转：

```bash
pm2 startup                    # 复制输出中的 sudo 命令完整执行
pm2 save
pm2 install pm2-logrotate      # Linux/macOS 标准轮转方案
pm2 set pm2-logrotate:max_size 10M
pm2 set pm2-logrotate:retain 15
pm2 set pm2-logrotate:compress true
```

Windows 差异：无内置自启，使用 [pm2-installer](https://github.com/jessety/pm2-installer) 安装为 Windows 服务后 `pm2 save`；`pm2-logrotate` 不可用，启用 `ecosystem.config.cjs` 中注释的 `max_size` / `retain` 降级字段。

**方案 B：systemd（单实例直启，配置见 `deploy/campus-hub.service`）**

按文件内注释修改 `User`、`WorkingDirectory`、`EnvironmentFile` 与 `ExecStart` 的 node 绝对路径后：

```bash
sudo cp deploy/campus-hub.service /etc/systemd/system/campus-hub.service
sudo systemctl daemon-reload && sudo systemctl enable --now campus-hub
systemctl status campus-hub && journalctl -u campus-hub -n 50
```

> 启动后日志：PM2 方案在 `deploy/logs/out.log` 与 `deploy/logs/error.log`；systemd 方案在 journald。修改 `ecosystem.config.cjs` 字段后需 `pm2 delete campus-hub` 再重新 `start`（单纯 `restart` 不重读配置）。

### 第三步：Nginx 反代与健康检查

```bash
sudo cp deploy/nginx.conf.example /etc/nginx/conf.d/campus-hub.conf
# 编辑：server_name 改实际域名，root 改 <仓库根> 绝对路径；按需启用文末 HTTPS 段
sudo nginx -t && sudo systemctl reload nginx
```

Nginx 将静态 HTML 直出，`/api/` 与预留的 `/uploads/` 反代到 `127.0.0.1:3001`，并封禁 `/backend/`、`/deploy/`、`.git` 与 `*.db` 防止源码和数据库被下载；含 gzip、静态缓存、4m 上传上限与安全响应头。验证：

```bash
curl -f http://127.0.0.1:3001/api/health      # 应用直连健康检查
curl -f http://campus.example.com/api/health  # 经 Nginx 健康检查（替换为实际域名）
curl -I http://campus.example.com/            # 静态首页
```

### 每日定时备份

`npm run backup` 通过 SQLite `VACUUM INTO` 在线生成一致性快照（不阻塞服务），输出到 `backend/data/backups/campus-YYYYMMDD-HHmmss.db`。crontab 示例（每天 02:00，按需清理 30 天前旧备份）：

```cron
0 2 * * * cd <仓库根>/backend && /usr/bin/npm run backup >> <仓库根>/deploy/logs/backup.log 2>&1 && find <仓库根>/backend/data/backups -name 'campus-*.db' -mtime +30 -delete
```

> 若 `npm` 不在 `/usr/bin/npm`，以 `which npm` 的实际路径为准；NVM 环境建议用绝对路径调用 `node`，或在 crontab 顶部设置 `PATH`。

### 回滚方式

**数据回滚**（误删 / 误改数据）：先停服，再用备份文件覆盖正式库并重启，避免 WAL 残留导致数据错乱：

```bash
pm2 stop campus-hub                         # 或：sudo systemctl stop campus-hub
cd <仓库根>/backend/data
rm -f campus.db-wal campus.db-shm
cp backups/campus-YYYYMMDD-HHmmss.db campus.db
pm2 start campus-hub                        # 或：sudo systemctl start campus-hub
curl -f http://127.0.0.1:3001/api/health
```

**代码回滚**：回退到旧版本后重新 `pm2 delete campus-hub && pm2 start deploy/ecosystem.config.cjs --env production && pm2 save`（或 systemd 下 `sudo systemctl restart campus-hub`）；若 `ecosystem.config.cjs` 本身有变更，必须 delete + start，不能只 `restart`。


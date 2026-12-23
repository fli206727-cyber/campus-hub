# 校园生活志

> 项目作者 · 李婕

一套**原生 HTML5 + CSS3 + JavaScript** 实现的校园生活平台，涵盖失物招领、跑腿任务与校园闲置三个模块，并以「积分钱包」串起完整闭环。

> **v2 更新（本校场景适配 + 拍照选图）**
> - 地点全面换成学校真实场景：**专科快递站 / 本科快递站**（快递不进图书馆，一律送宿舍）、宿舍楼 **C1–C8、B1–B4、B9、D1**、教学楼 **一教至十教**（无七教九教）、**一饭 / 二饭**、四教六教小书吧、四教小超市、C1 楼下打印店、商业街、乐活小镇等；图书馆仅一座，三/四楼为自习室。
> - 三个发布表单新增**拍照 / 选图组件**：可调用摄像头拍照上传（自动压缩≤720px JPEG，防 localStorage 溢出），可从**中文标签图库**选默认图，也可不选走默认配图；失物认领另可上传**认领凭证照片**并在详情页展示。
> - 发布表单地点输入框带**真实地点联想**；跑腿发布新增「**送上门（送到宿舍门口）**」勾选。
> - 提示：若此前已在浏览器打开过旧版，清除站点数据（localStorage）后刷新即可载入本校新数据。

> **v3 更新（可选后端 + 权限系统）**
> - 新增 `backend/` 后端服务（Node 22 + Express + SQLite + JWT），提供真实账号体系、**普通用户 / 管理员 / 超级管理员**三级权限与管理后台 `admin.html`
> - 前端新增 `js/api.js`：检测到后端自动进入**在线模式**（登录、发布、认领、接单、购买全部走接口），检测不到则回退原有 localStorage **离线模式**；离线版仍可双击 `index.html` 独立运行
> - 启动方式、演示账号、接口清单与权限矩阵见 [`backend/README.md`](backend/README.md)

> **v4 更新（定价与积分规范）**
> - 统一定价：**1 元 = 10 积分**，平台手续费 0%（不抽成）；注册赠送 **70 积分**
> - 失物悬赏 **0–1000** 积分、跑腿酬劳 **10–500** 积分，发布时从发布者余额**预扣托管**；归还 / 完成转给认领人 / 接单人，跑腿取消或删除条目退回，失物取消认领不退
> - 闲置标价 **1–5000 元**，抵扣比例固定 **30% / 50% / 60%** 三档；抵扣积分 = `标价 × 比例 × 10`，成交时同额转给卖家，剩余部分线下结清
> - 前端卡片、详情页、购买确认与发布表单同步新口径；Vue 3 进阶版（`advanced/`）同步数字并重新构建 `dist/`

> **v5 更新（注册白名单与身份角色）**
> - 注册改为**名单制**：姓名 + **11 位学号 / 工号**必须与注册名单（`js/data.js` 的 `CampusData.roster`，后端 `roster` 表由同一份名单初始化）精确匹配才能注册；未命中返回 `NOT_IN_ROSTER`，并提示联系辅导员 / 所在学院 / 相关职能部门（管理员）核对
> - 三类身份：**学生**（学号）、**校园员工**（快递员 / 保洁员 / 保安，使用工号）、**教职工 / 职能部门**（辅导员 / 学院教务 / 行政 / 系统管理员，专属工号）；身份类别与账号角色（普通用户 / 管理员）在后台**分开选择**，学生或员工也可单独设为管理员，教职工也可设为普通用户；名单里的李婕为超级管理员
> - 登录同样校验姓名 + 学号 / 工号与名单的配对（`IDENTITY_MISMATCH`）；演示账号统一升为 11 位：李婕 `20260000001`、管理员 `admin123456`（工号 `90000000001`）、林知夏 `52242101001`
> - 管理后台新增「注册名单」视图（统计 / 搜索 / 按身份类别、账号角色与状态筛选 / 新增时分开选择身份类别与账号角色 / 删除），接口 `GET / POST / DELETE /api/admin/roster`，权限点 `admin:roster:manage`，增删写入审计日志；「用户管理」新增**身份列**与**身份筛选（学生 / 校园员工 / 教职工·职能部门）**，可与角色筛选组合；个人中心按身份显示「学号 / 工号 + 具体身份」

> **v6 更新（免审核优化：改名修复、权限收口、限流、批量导入、个人信息）**
> - **改名不再锁死账号**：`PATCH /api/users/me` 改名时在事务内同步更新该用户绑定的名单行（`roster.name`），登录校验改为「名单行编码相同，且姓名一致或已绑定该用户（`used_by`）」即通过；新姓名与名单内其他人员重名返回 `409 DUPLICATE_ROSTER_NAME`（但不能改成名单内他人姓名）
> - **权限收口**：普通管理员只能新增普通用户名单，`role=admin`（含 `kind=admin` 默认角色）的名单仅超级管理员可加（`403 FORBIDDEN`）；后台新增弹窗对非超管只保留「普通用户」角色并提示
> - **登录失败限流**：同一 IP + 账号 10 分钟内最多 10 次失败，超出返回 `429 TOO_MANY_ATTEMPTS`（`Retry-After` 头），登录成功清零；按账号隔离，不影响其他账号
> - **注册名单批量导入 / 导出 CSV**：`POST /api/admin/roster/import`（1–500 行，单事务逐行校验，不合法行进入 `skipped` 明细，写审计 `roster.import`）；后台支持「批量导入」文本解析（中英文逗号或 Tab，2–6 列）与「导出 CSV」（按当前筛选，UTF-8 BOM + RFC4180 转义）
> - **用户管理待注册提示**：`GET /api/admin/users` 返回名单统计 `roster`，用户列表标题右侧显示「注册名单另有 X 个名额待注册」+「查看注册名单」快捷入口
> - **个人中心新增「消息通知」「账号安全」**：消息列表支持标为已读（写回服务端 `/api/users/me/messages/:id/read`）；账号安全提供修改密码表单（校验原密码与 6–32 位新密码，在线走 `/api/users/me/password`，离线校验本地密码）；`Store` 新增 `changePassword` / `markMessageRead`
> - 后端启动时若未设置 `JWT_SECRET` 会打印安全提示；测试数更新为 209 项接口测试

> **v7 更新（改名审批 + 匿名发布）**
> - **改名需管理员审批**：`PATCH /api/users/me`（别名 `POST /api/users/me/rename`）改为**提交改名申请**，不再立即生效：新增 `rename_requests` 表（待审核 / 已通过 / 已拒绝），提交时预检与当前姓名相同（`SAME_USERNAME`）、与名单内他人重名（`DUPLICATE_ROSTER_NAME`）、与已有用户重名（`DUPLICATE_USERNAME`）以及重复申请（`PENDING_RENAME_EXISTS`）；个人中心「账号安全」新增「申请修改姓名」表单与「我的改名申请」记录（含审核状态、审核备注）
> - **后台「改名审批」视图**：`GET /api/admin/renames?status=pending|approved|rejected`（权限 `admin:user:manage`）查看申请人姓名 / 学号工号 / 身份与申请理由；`PATCH /api/admin/renames/:id` `{ action: 'approve' | 'reject', note? }` 通过或拒绝——通过时再次校验重名并在事务内同步更新 `users.username`、`items.owner_name`、`roster.name`，写入站内通知与审计日志（`rename.request` / `rename.approve` / `rename.reject`）；已处理申请不可重复审核（`RENAME_NOT_PENDING`）；运营概览新增「待审核改名」统计
> - **匿名发布**：失物招领 / 跑腿任务 / 校园闲置发布弹窗新增**匿名发布**勾选（`POST /api/items` 接受 `anonymous`，`items` 表新增 `anonymous` 列，`PATCH /api/items/:id` 可切换）；匿名条目在公开列表 / 详情 / 搜索 / 收藏夹 / 动作返回中对游客与其他用户显示「匿名同学」并隐藏 `ownerId`，且无法通过按发布者姓名搜索反查；发布者本人仍可在详情页与个人中心管理自己的匿名内容
> - **管理员后台可见真实发布者**：`GET /api/admin/items` 与运营概览最近内容始终返回真实发布者，匿名条目附带 `anonymous` 标记与发布者学号工号 / 身份（`ownerStudentId` / `ownerIdentity` / `ownerIdentityLabel`），后台内容审核列表显示「匿名发布」徽标 + 实际发布者，且支持按真实姓名搜索；前台页面（游客 / 普通用户视角）不泄露真实姓名
> - 测试数更新为 **251 项接口测试**（新增改名审批全流程、审核冲突回退、匿名发布隐藏与后台可见等用例）与 **55 项端到端测试**；Vue 3 进阶版（`advanced/`）发布弹窗与详情页同步匿名发布并重新构建 `dist/`

> **v7.1 更新（安全加固 + 编辑能力 + 运维配置）**
> - **匿名防反查**：公开 `GET /api/items?ownerId=` 仅发布者本人与管理员能查到匿名条目，游客与其他用户查询自动排除匿名内容（`anonymous = 0`），堵住通过用户 id 反查匿名作者的漏洞
> - **删除用户释放名单名额**：超级管理员删除用户时同步清空 `roster.used_by / used_at`，原姓名 + 学号 / 工号可重新注册，名单行也可正常删除
> - **通用频率限制**：`POST /api/feedback`（IP，15 次 / 10 分钟）、`POST /api/items/:id/messages`（IP + 用户，40 次 / 10 分钟）、`POST /api/auth/register`（IP，20 次 / 10 分钟）超限返回 `429 TOO_MANY_REQUESTS` 并带 `Retry-After`；与登录失败限流互相独立
> - **发布者编辑已发布内容**：详情页为发布者新增「编辑内容」按钮，可修改标题 / 描述 / 地点 / 闲置标价 / 悬赏酬劳（仅待认领 / 待接单状态可改）以及**匿名开关**（匿名 ↔ 实名随时切换）；在线走 `PATCH /api/items/:id`，离线走本地编辑，`Store` 新增 `editItem`
> - **后台细节**：内容审核新增「只看匿名发布」筛选（`GET /api/admin/items?anonymous=1`）；侧栏「改名审批」显示待审核数量徽标并随审核实时更新
> - **在线同步分页拉全**：`Store.syncFromServer` 按 `total` 分页拉取全部条目（最多 10 页 / 2000 条），不再受单次 200 条上限限制
> - **生产与运维**：`NODE_ENV=production` 且未设置 `JWT_SECRET` 时拒绝启动；新增 `npm run backup`（`VACUUM INTO` 在线备份到 `backend/data/backups/`）；新增 GitHub Actions CI（`.github/workflows/ci.yml` 自动跑接口测试）
> - 测试数更新为 **272 项接口测试** 与 **64 项端到端测试**（新增编辑内容 / 匿名切换、后台只看匿名与徽标、限流等用例）

> **v8 更新（图片上传 + 信用评价 + 留言回复 + 后台趋势与无障碍）**
> - **图片上传落盘**：新增 `POST /api/uploads`（需登录，同一 `IP|用户` 10 分钟最多 30 次限流；接受 `{ dataUrl }`，仅 png / jpeg / webp / gif 的 base64 dataURL 且解码后 ≤ 2MB），写入 `backend/data/uploads/<id>.<ext>`，通过静态路径 `/uploads/...` 访问（7 天缓存，缺失文件返回 JSON 404）；条目 `image` 校验兼容 `/uploads/...` 与既有 base64 / 外链图片，旧数据不受影响；前端发布 / 编辑弹窗在线时先上传再提交地址，离线模式仍走原 base64 压缩
> - **信用评价机制**：新增 `ratings` 表（`UNIQUE(item_id, from_user_id)`）与 `POST /api/items/:id/rating`（1–5 星整数 + ≤200 字评语；仅已完成条目——失物已归还 / 跑腿已完成 / 闲置已售的交易双方可互评，每人每单一次，禁止自评，未完成 `409 NOT_COMPLETED`，非参与者 `403 NOT_PARTICIPANT`，重复评价 `409 ALREADY_RATED`）；新增 `GET /api/ratings?userId=&itemId=&fromUserId=` 任意组合过滤（不传 `userId` 返回全部评价，最多 200 条；传 `userId` 同时返回 `credit` 信用聚合）；用户对象统一带 `credit: { avgScore, count, level }`（≥4.5 优秀 / ≥3.5 良好 / ≥2.5 一般 / 其余待提升 / 无评价暂无评价）；条目详情与列表为当前登录用户附带 `myRating: { score, comment } | null`；匿名条目下的评价者对游客与其他用户显示「匿名同学」（管理员 / 评价者本人 / 交易参与者可见真实姓名），`fromId` / `toId` 始终保留；个人中心新增「我的信用」与收到的评价列表，详情页提供「评价对方 / 已评价」入口
> - **留言双向回复**：`messages` 表新增 `parent_id / item_id / sender_id / sender_name / reply_to_name`（兼容旧库自动迁移）；`POST /api/items/:id/messages` 支持 `{ text, parentId }` 回复指定留言（仅原留言接收人、条目发布者、已完成方参与者或管理员可回复，否则 `403 REPLY_FORBIDDEN`；父留言不存在或不属于该条目 `400 INVALID_PARENT`）；`GET /api/messages?itemId=<id>` 可按条目过滤站内消息，返回 `parentId / itemId / senderId / senderName / replyToName / parentSenderName`；详情页留言串按层级展示并带「回复」入口
> - **后台趋势与筛选**：运营概览新增「信用评价」统计卡片（`stats.ratings: { total, avgScore }`）与近 7 日纯 CSS 趋势图（`stats.daily`，含内容 / 用户 / 反馈 / 评价四项）；新增「评价管理」视图（`GET /api/admin/ratings`，权限 `admin:moderate`，展示真实双方姓名与评语，最多 200 条 + `total`）；反馈管理 `GET /api/admin/feedback` 与操作日志 `GET /api/admin/logs` 支持 `from/to`（`YYYY-MM-DD` 闭区间，非法日期 `400 INVALID_DATE`）
> - **无障碍**：前台 / 后台弹窗统一 `role="dialog" aria-modal="true"`，支持 Tab 焦点陷阱、Esc 关闭与关闭后焦点还原；表单错误提示使用 `aria-live="polite"` 播报
> - **Vue 3 进阶版接入后端**：新增 `advanced/src/api.js`，与原生版共用同一套 Node 后端（JWT 登录、在线分页拉全同步、离线自动回退本地种子数据），支持匿名发布、编辑内容、图片上传、留言回复与信用评价，`dist/` 已重新构建（约 302.86 kB）
> - **生产部署配置**：新增 `deploy/ecosystem.config.cjs`（PM2 单实例、`max_memory_restart`、SIGTERM 优雅退出）、`deploy/nginx.conf.example`（反代 `/api/` 与 `/uploads/`、封禁 `/backend/` 与 `*.db`、HTTPS 示例）、`deploy/campus-hub.service`（systemd 单元示例）；部署、备份与回滚步骤见 [`backend/README.md`](backend/README.md)「生产部署」章节
> - 测试数更新为 **310 项接口测试** 与 **85 项端到端测试**（新增图片上传 / 信用评价 / 留言双向回复 / 后台趋势与日期筛选 / 评价管理 / 弹窗焦点陷阱等用例）

---

## 一、运行方式

**方式 A（离线模式，默认）：直接双击 `index.html` 即可运行**，无需安装依赖、无需本地服务器、无需构建步骤。

- 推荐浏览器：Chrome / Edge / Firefox 最新版
- 首次打开会自动把种子数据写入浏览器 `localStorage`
- 网络可用时加载 Google Fonts（Cormorant Garamond + Plus Jakarta Sans）与 Unsplash 图片；离线时字体自动回退到系统衬线 / 无衬线字体，图片自动回退为 CSS 渐变占位块，**不会裂图**
- 数据仅保存在当前浏览器本地；清除站点数据即可恢复初始状态

**方式 B（在线模式，启用后端与权限系统）**：

```bash
cd backend
npm install
npm start          # http://localhost:3001
```

然后访问 `http://localhost:3001/`（前台）或 `http://localhost:3001/admin.html`（管理后台）。前端会自动探测 `/api/health`，探测成功即进入在线模式，数据以服务器 SQLite 为准；后端未启动时自动回退方式 A。详见 [`backend/README.md`](backend/README.md)。

## 二、默认账号

| 项目 | 值 |
|---|---|
| 姓名 | `李婕` |
| 学号 / 工号（11 位，即密码） | `20260000001` |
| 身份 | 超级管理员（职能部门 · 学生工作处） |
| 初始积分 | 1280 |

也可在登录页切换「注册」，用**注册名单内**的姓名 + 11 位学号 / 工号开通账号，注册即赠 70 积分，密码默认为学号 / 工号。名单以外的姓名与学号 / 工号无法注册，需联系辅导员、所在学院或相关职能部门（管理员）核对名单；名单示例：周予安 `20260000002`、王大力（快递员）`86000000001`、张明（辅导员）`91000000001`。

> 前端演示项目：账号与密码以明文形式存在浏览器 localStorage 中，仅用于本地演示，**不可用于真实生产环境**。

## 三、页面截图

`screenshots/` 目录存放 9 张页面截图源图（首页、失物招领、跑腿任务、校园闲置、详情页、登录页、意见反馈、个人中心、Vue 3 进阶版首页），均为本项目实际页面效果；截图与演示视频等本地材料不随代码仓库上传。

## 四、功能清单

### 共享底座
- 全站统一页头 / 页脚，桌面横向导航，窄屏折叠菜单
- 首页搜索框跨三模块检索标题、描述、分类、地点、标签，支持空状态
- 注册 / 登录 / 退出，表单非空与格式校验（11 位学号 / 工号 + 注册名单精确配对），登录态持久化；个人中心按身份显示「学号 / 工号 + 具体身份」
- 未登录拦截发布、认领、接单、收藏、购买、留言
- 数据看板：模块数量、累计积分流水、Canvas 余额曲线、比例条、数字滚动动效
- 暗色模式切换（导航栏右上角按钮），偏好存 localStorage
- Toast 提示、弹窗、骨架屏、空状态、加载更多、滚动入场动效
- **自动滚动照片墙（校园剪影）**：首页 ticker 下方的横向事件墙，从三个模块各取若干条真实数据生成图文卡片；用两份相同卡片首尾相接 + CSS `@keyframes translateX(-50%)` 实现无缝循环滚动，鼠标悬停暂停，并对 `prefers-reduced-motion` 用户停止动画；卡片可点击跳转对应详情
- 响应式适配 ≈1200px / ≈768px / ≈375px 三档

### 01 失物招领
- 15 条种子数据，3 个分类（证件卡类 / 电子设备 / 生活用品），每类 5 条
- 分类、类型（寻物 / 拾物）、状态（待认领 / 认领中 / 已归还）、关键词、悬赏排序
- 详情页 + 发布启事表单
- 认领操作：特征问答校验 + 联系方式；确认归还后发放悬赏积分
- 状态流转：待认领 → 认领中 → 已归还

### 02 跑腿任务墙
- 15 条种子数据，3 个分类（取快递 / 代买代购 / 代办服务），每类 5 条
- 分类 / 状态筛选，按最新、酬劳、截止时间排序
- 任务卡片带酬劳角标与实时倒计时，进入 2 小时内标红，超时划线
- 详情页 + 发布任务表单 + 接单 / 取消 / 标记完成
- 完成后积分结算给接单者；状态流转：待接单 → 进行中 → 已完成 / 已取消

### 03 校园闲置
- 15 条种子数据，3 个分类（教材书籍 / 数码电子 / 生活好物），每类 5 条
- 错落网格瀑布感布局，分类导航、价格排序、关键词搜索、只看收藏
- 详情页 + 心形收藏（状态动效）+ 留言询价 + 上架 / 下架
- 发布商品表单，支持设置积分抵扣比例
- 积分抵扣购买：余额校验 → 扣减积分 → 商品标记已售 → 卖家积分结算
- 状态流转：在售 → 已售 / 已下架

### 个人中心
- 信用星级、可用积分、发布 / 收藏 / 任务数量统计
- 身份标识：学生显示「学号」、校园员工与职能部门显示「工号」，并展示具体身份（学生 / 快递员 / 辅导员 / 系统管理员等）
- 六个标签页：我的发布、我的收藏、我的任务、积分钱包流水、**消息通知**（未读标记 / 标为已读，在线同步服务端）、**账号安全**（修改密码：校验当前密码与 6–32 位新密码，表单错误提示与清空重置）
- 退出登录

### 意见反馈
- 姓名、联系方式、类型、内容四字段校验（手机 / 邮箱格式、内容长度）
- 提交成功弹窗 + localStorage 持久化

### 积分经济闭环
`发布失物悬赏 → 接跑腿任务赚积分 → 闲置商品积分抵扣`，首页看板与个人中心流水同步体现。

## 五、目录结构

```
campus-hub/
├── index.html        首页：Hero / 跨模块搜索 / 三栏目 / 数据看板 / 积分闭环 / 最新动态
├── lost.html         失物招领列表页
├── errand.html       跑腿任务墙列表页
├── idle.html         校园闲置列表页
├── detail.html       通用详情页（?type=lost|errand|idle&id=...）
├── login.html        注册 / 登录页
├── profile.html      个人中心
├── feedback.html     用户反馈页
├── admin.html        管理后台（仅管理员 / 超级管理员，需后端在线）
├── css/
│   ├── base.css      设计 token、reset、排版、按钮、表单、弹窗、动效
│   ├── layout.css    页头导航、页脚、栅格、响应式断点
│   ├── pages.css     各页面专属样式
│   └── admin.css     管理后台样式
├── js/
│   ├── data.js       45 条种子数据 + 预设注册名单（CampusData.roster）+ 图片地址映射
│   ├── api.js        在线 / 离线探测与请求层（双模式核心）
│   ├── store.js      localStorage 封装、登录态、注册名单校验、修改密码、消息已读、积分钱包、搜索统计（含在线分支）
│   ├── ui.js         页头页脚注入、toast、弹窗、空状态、骨架屏、图片回退
│   ├── app.js        各页面逻辑（按 body[data-page] 分派；个人中心含消息通知与账号安全）
│   └── admin.js      管理后台逻辑（统计 / 用户 / 注册名单 / 批量导入与导出 CSV / 内容审核 / 反馈 / 日志 / 权限说明）
├── screenshots/      页面截图源图
├── advanced/         Vue 3 进阶版源码与构建产物（src/api.js 接入后端，离线自动回退本地种子）
├── backend/          可选后端服务：Express + SQLite + JWT + RBAC（详见 backend/README.md）
│   ├── scripts/backup.js           在线备份（VACUUM INTO → data/backups/）
│   ├── data/uploads/               图片上传落盘目录（不入库，经 /uploads/ 静态访问）
│   ├── src/lib/ratings.js          信用评价创建、校验与序列化
│   ├── src/routes/uploads.js       图片上传 POST /api/uploads
│   ├── src/routes/ratings.js       公开评价列表 GET /api/ratings
│   ├── src/routes/messages.js      站内消息 GET /api/messages?itemId=
│   └── test/                       api.test.js（310 项接口测试）/ e2e.js（85 项端到端测试）
├── deploy/           生产部署配置：ecosystem.config.cjs / nginx.conf.example / campus-hub.service
└── README.md
```

脚本加载顺序固定为 `data.js → api.js → store.js → ui.js → app.js`（`admin.html` 只加载 `api.js → admin.js`）；每个前端文件用 IIFE 封装，只向 `window` 暴露一个命名空间对象（`CampusData` / `CampusAPI` / `CampusStore` / `CampusUI`），不污染全局。

## 六、技术实现说明

- **无框架、无 CDN 组件库、无 npm（基础版）**：所有交互均为原生 DOM 事件与 ES6+ 语法（使用 `var` + function 以兼容更广的浏览器解析）；后端为独立可选模块，不引入前端构建依赖
- **双模式运行**：`js/api.js` 启动时探测 `/api/health`；在线时 `CampusStore` 的登录、发布、状态动作、收藏、反馈调用真实接口（JWT），本地仅作缓存；离线时完全走原有 localStorage 逻辑。在线模式下所有权限校验由后端中间件完成，前端隐藏按钮只是体验优化
- **数据持久化**：统一走 `CampusStore`，所有 localStorage 键名集中定义在 `store.js` 顶部 `KEYS`，带 `campusHub.` 前缀与 `v1` 版本位；读写异常有 try/catch 兜底
- **首次运行 seeding**：`Store.init()` 只在 `campusHub.seeded.v1` 不存在时写入种子数据，后续刷新不覆盖用户修改；缺失的键会自动补全；旧版 8 位默认学号会自愈升级为 11 位
- **注册白名单**：`js/data.js` 的 `CampusData.roster` 是注册名单单一事实来源（姓名、11 位学号 / 工号、身份类别、具体身份、院系部门、注册角色）；离线注册 / 登录在 `store.js` 中按「姓名 + 编码」精确配对，在线由后端 `roster` 表校验，命中后写入 `role / identity / identityLabel` 并赠送 70 积分
- **图片容错**：`ui.js` 在捕获阶段监听全局 `error` 事件，图片加载失败即添加 `.is-broken` 隐藏自身，露出 `.media` 的渐变 + 网点占位背景
- **无死链**：所有导航、卡片、按钮均有对应页面或交互；需登录的操作统一走 `Store.requireAuth()` 并带回跳地址
- **无障碍**：语义化标签、真实 button、`aria-current` / `aria-selected` / `aria-pressed` / `role` 标注、`:focus-visible` 焦点环、`prefers-reduced-motion` 降级
- **无需服务器**：未使用 ES Module、fetch 或 history API，`file://` 协议下完整可用

## 七、已知边界

- 数据保存在浏览器本地，不同浏览器 / 设备之间不互通；换浏览器需重新注册
- 倒计时基于首次 seed 时生成的截止时间，清除数据重新 seed 会重置
- Google Fonts 与 Unsplash 需要联网获取；离线时自动降级但视觉细节会略有差异
- 离线模式为前端演示：账号密码以明文存在 localStorage，无服务端校验；如需真实权限，请启动 `backend/` 进入在线模式
- 在线模式下以服务器数据为准：同一浏览器先离线使用、后启动后端时，本地离线数据不会自动合并；Vue 3 进阶版（`advanced/`）已通过 `advanced/src/api.js` 接入同一套后端接口（在线分页拉全同步，后端不可达时自动回退本地种子）

## 八、后端与权限系统（可选扩展）

| 角色 | 姓名 | 学号 / 工号与密码 | 能力 |
|---|---|---|---|
| 超级管理员 | `李婕` | `20260000001` | 全部后台能力 + 任命 / 撤销管理员、删除用户 |
| 管理员 | `管理员` | `admin123456`（工号 `90000000001`） | 内容审核、封禁 / 解封用户、调整积分、处理反馈、维护注册名单、查看统计与日志 |
| 普通用户 | `林知夏` | `52242101001` | 前台浏览、发布、认领、接单、购买、收藏、反馈；不能进入后台 |

- 启动：`cd backend && npm install && npm start`，访问 `http://localhost:3001/`，后台为 `/admin.html`
- 技术：Node.js 22（内置 `node:sqlite`）+ Express 4 + bcryptjs + jsonwebtoken；10 张表（含注册名单 `roster`、改名申请 `rename_requests`、信用评价 `ratings`）、40+ 接口
- 注册名单：注册要求「姓名 + 11 位学号 / 工号」精确命中 `roster`；身份类别（学生 / 校园员工 / 教职工·职能部门）与账号角色（普通用户 / 管理员）分开设置，未指定角色时学生与校园员工默认普通用户、教职工 / 职能部门默认管理员；未命中 `NOT_IN_ROSTER`；后台维护接口 `GET / POST / DELETE /api/admin/roster`（权限点 `admin:roster:manage`，已注册的名单不可删除 `ROSTER_USED`），另提供批量导入 `POST /api/admin/roster/import`（跳过明细 + 审计 `roster.import`）；普通管理员不能新增管理员名单（仅超管可加，`403 FORBIDDEN`）；后台用户管理支持按身份（`identity`）与角色组合筛选，返回体带名单统计 `roster`
- 改名与登录配对：`PATCH /api/users/me` 改名会同步更新绑定的名单行 `name`，改名后新姓名 / 原工号均可登录；新姓名与名单内其他人员重名返回 `409 DUPLICATE_ROSTER_NAME`（登录时名单行编码相同且 `name` 一致或 `used_by` 为本人即通过，仍无则 `403 IDENTITY_MISMATCH`）
- 登录限流：同一 IP + 账号 10 分钟内最多 10 次失败（`backend/src/lib/rateLimit.js`，零依赖内存 Map），超出返回 `429 TOO_MANY_ATTEMPTS` 并带 `Retry-After`；账号不存在或密码错才计数，登录成功清零，按账号隔离
- 个人中心：消息通知（`POST /api/users/me/messages/:id/read`，只能操作本人消息）与账号安全（`POST /api/users/me/password`，校验原密码与新密码 6–32 位）
- 权限模型：RBAC 权限矩阵（`backend/src/lib/roles.js`），后端每个接口二次校验，封禁 / 改角色即时生效，管理员操作全部写审计日志
- 定价与积分：统一常量 `PRICING`（`backend/src/lib/constants.js` 与 `js/data.js` 的 `pricing` 一致）；托管由 `backend/src/lib/pricing.js` 统一处理，状态机与删除均在同一事务内结算 / 退回；管理员调分单次 ±5000
- 测试：`npm test` 310 项接口与权限测试（含定价范围、抵扣换算、托管预扣 / 结算 / 退回、注册名单与身份角色、改名审批全流程、匿名发布与 `ownerId` 防反查、管理员名单权限收口、登录失败限流与通用限流、批量导入与跳过明细、修改密码与消息已读、图片上传落盘、信用评价与匿名评价保护、留言双向回复、后台趋势与日期筛选）；`node test/e2e.js` 85 项浏览器端到端测试（含前台 / 后台 v8 功能与弹窗无障碍焦点）
- 完整说明（启动方式、演示账号、接口清单、状态机、安全设计与 FAQ）见 [`backend/README.md`](backend/README.md)

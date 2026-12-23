'use strict';
/**
 * ecosystem.config.cjs — 《校园生活志》生产环境 PM2 配置
 *
 * 启动：JWT_SECRET=<至少 32 位随机串> pm2 start deploy/ecosystem.config.cjs --env production
 * 保存：pm2 save（黄金法则：改配置 / 加进程 / 换环境后立即执行，否则重启后进程列表丢失）
 * 修改本文件字段后：pm2 delete campus-hub 再重新 start（单纯 restart 不重读 ecosystem）
 *
 * 平台差异：
 * - Linux / macOS：pm2 startup + pm2 save 做免登录自启；日志轮转用 pm2-logrotate
 *   （pm2 install pm2-logrotate && pm2 set pm2-logrotate:max_size 10M && pm2 set pm2-logrotate:retain 15）
 * - Windows：无内置自启（用 pm2-installer），pm2-logrotate 不可用，启用下方 max_size / retain 降级字段
 */
const path = require('node:path');

// 仓库根目录 = 本文件所在 deploy/ 的上一级；不写死本机用户名或绝对路径
// Windows 下 PM2 对反斜杠转义不稳，统一转为正斜杠
const REPO_ROOT = path.resolve(__dirname, '..').replace(/\\/g, '/');

module.exports = {
  apps: [
    {
      name: 'campus-hub',
      script: 'backend/src/server.js',
      cwd: REPO_ROOT,

      // SQLite 单文件（backend/data/campus.db）：固定单实例 fork，避免多进程写入竞争
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 10,
      min_uptime: '10s',
      restart_delay: 1000,

      // 内存守护：RSS 超 256M 由 PM2 重启；V8 堆上限需明显低于该阈值
      max_memory_restart: '256M',
      node_args: '--max-old-space-size=160',

      // 优雅关闭：backend/src/server.js 已监听 SIGTERM（server.close + db.close，1.5s 兜底退出）
      // 注意：应用未调用 process.send('ready')，因此不能启用 wait_ready，否则会等待就绪超时
      shutdown_signal: 'SIGTERM',
      kill_timeout: 5000,

      // 日志路径相对 cwd（仓库根），启动前需 mkdir -p deploy/logs
      error_file: 'deploy/logs/error.log',
      out_file: 'deploy/logs/out.log',
      merge_logs: true,
      time: true,
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',

      // Windows 日志轮转降级（Linux/macOS 由 pm2-logrotate 接管，保持注释即可）
      // max_size: '10M',
      // retain: 15,

      env: {
        NODE_ENV: 'development',
        PORT: 3001,
      },

      env_production: {
        NODE_ENV: 'production',   // Express 生产模式必设，性能约 3 倍差
        PORT: 3001,               // 80/443 留给 Nginx，应用只监听本机 3001
        // JWT_SECRET 不在此硬编码，由启动时的外部环境注入：
        //   export JWT_SECRET="$(openssl rand -hex 32)"
        //   pm2 start deploy/ecosystem.config.cjs --env production && pm2 save
        // 若 PM2 daemon 在设置该变量之前已运行，需 pm2 restart campus-hub --update-env 再 pm2 save。
        // 留空时 backend/src/server.js 会打印 [启动失败] 并 exit 1，拒绝启动（防止误用开发默认密钥）。
      },
    },
  ],
};

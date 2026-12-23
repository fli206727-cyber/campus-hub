/**
 * ui.js — 通用 UI 组件层
 * 负责：全站页头页脚注入、toast、弹窗、空状态、骨架屏、图片回退、时间格式化。
 * 暴露单个全局：window.CampusUI
 */
(function (global) {
  'use strict';

  var doc = global.document;
  var toastTimer = [];
  var activeModal = null;

  /* ------------------------------ 基础工具 ------------------------------ */
  function escapeHtml(value) {
    return String(value === undefined || value === null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function debounce(fn, wait) {
    var timer = null;
    return function () {
      var self = this, args = arguments;
      global.clearTimeout(timer);
      timer = global.setTimeout(function () { fn.apply(self, args); }, wait || 250);
    };
  }

  function formatDate(value) {
    if (!value) return '—';
    var d = new Date(value);
    if (isNaN(d.getTime())) return String(value);
    return (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }

  function formatFullDate(value) {
    if (!value) return '—';
    var d = new Date(value);
    if (isNaN(d.getTime())) return String(value);
    return d.getFullYear() + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + String(d.getDate()).padStart(2, '0');
  }

  /** 倒计时：返回文本、是否已过期、是否进入最后 2 小时的紧急态 */
  function timeLeft(deadline) {
    if (!deadline) return { text: '不限时间', expired: false, urgent: false };
    var diff = new Date(deadline).getTime() - Date.now();
    if (diff <= 0) return { text: '已超时', expired: true, urgent: true };
    var h = Math.floor(diff / 3600000);
    var m = Math.floor((diff % 3600000) / 60000);
    var s = Math.floor((diff % 60000) / 1000);
    var text = h > 0
      ? h + ' 小时 ' + String(m).padStart(2, '0') + ' 分'
      : String(m).padStart(2, '0') + ' 分 ' + String(s).padStart(2, '0') + ' 秒';
    return { text: text, expired: false, urgent: h < 2 };
  }

  /* ------------------------------ 图片与标记 ------------------------------ */
  /** 统一处理上传后的 /uploads/ 路径：file:// 离线打开时指向本机后端，其余原样返回 */
  function assetUrl(url) {
    var s = String(url || '');
    if (s.indexOf('/uploads/') === 0 && global.location && global.location.protocol === 'file:') {
      return 'http://localhost:3001' + s;
    }
    return s;
  }

  /** 所有图片统一经此渲染：失败时 CSS 渐变占位自动露出，不出现裂图 */
  function media(url, alt, className) {
    return '<div class="media ' + escapeHtml(className || '') + '">' +
      '<img src="' + escapeHtml(assetUrl(url)) + '" alt="' + escapeHtml(alt || '') + '" loading="lazy" decoding="async">' +
      '<span class="media-note" aria-hidden="true">校园生活志 · CAMPUS</span>' +
      '</div>';
  }

  /**
   * 图片选择器：默认图库（中文标签缩略图）+ 拍照/上传磁贴。
   * 返回 HTML 字符串，调用方放进表单；确认时用 UI.pickerValue(root, name) 取最终图片地址。
   * opts: { name, value, label }
   */
  function imagePicker(opts) {
    var opt = opts || {};
    var name = opt.name || 'image';
    var data = global.CampusData || {};
    var images = data.images || {};
    var names = data.imageNames || {};
    var value = opt.value || '';
    var html = '<div class="image-picker" data-image-picker="' + escapeHtml(name) + '">' +
      '<input type="hidden" name="' + escapeHtml(name) + '" value="' + escapeHtml(assetUrl(value)) + '">' +
      '<div class="picker-grid">';
    // 拍照 / 上传磁贴（已有上传图 / dataURL 时显示预览）
    var hasCustomPhoto = !!value && (value.indexOf('/uploads/') === 0 || value.indexOf('data:image/') === 0);
    html += '<label class="picker-tile picker-tile--camera' + (hasCustomPhoto ? ' has-photo' : '') + '" title="拍照或从相册选择" aria-label="拍照或上传图片">' +
      '<input type="file" accept="image/*" capture="environment" class="picker-file" tabindex="-1" aria-label="选择本地图片">' +
      (hasCustomPhoto ? '<img src="' + escapeHtml(assetUrl(value)) + '" alt="已选择的照片">' : '') +
      '<span class="picker-cam" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 8h3l1.5-2h7L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.4"/></svg></span>' +
      '<span class="picker-name">拍照 / 上传</span></label>';
    Object.keys(images).forEach(function (k) {
      var selected = assetUrl(value) === assetUrl(images[k]) ? ' is-selected' : '';
      html += '<button type="button" class="picker-tile' + selected + '" data-value="' + escapeHtml(images[k]) + '" aria-pressed="' + (selected ? 'true' : 'false') + '" aria-label="选择图片：' + escapeHtml(names[k] || k) + '">' +
        '<img src="' + escapeHtml(assetUrl(images[k])) + '" alt="' + escapeHtml(names[k] || k) + '" loading="lazy">' +
        '<span class="picker-name">' + escapeHtml(names[k] || k) + '</span></button>';
    });
    html += '</div><p class="picker-tip">可拍照、可从上方选一张，也可以不选（将使用默认配图）。</p></div>';
    return html;
  }

  /** 在弹窗 root 内初始化所有图片选择器：选中态切换 + 拍照压缩 / 在线上传 */
  function bindImagePickers(root) {
    if (!root) return;
    var pickers = root.querySelectorAll('[data-image-picker]');
    Array.prototype.forEach.call(pickers, function (picker) {
      var hidden = picker.querySelector('input[type="hidden"]');
      var fileInput = picker.querySelector('.picker-file');
      var tip = picker.querySelector('.picker-tip');
      var defaultTip = tip ? tip.textContent : '';
      var tiles = picker.querySelectorAll('.picker-tile:not(.picker-tile--camera)');
      function select(tile) {
        picker.removeAttribute('data-upload-error');
        if (tip) tip.textContent = defaultTip;
        Array.prototype.forEach.call(tiles, function (t) {
          t.classList.remove('is-selected');
          t.setAttribute('aria-pressed', 'false');
        });
        if (tile) { tile.classList.add('is-selected'); tile.setAttribute('aria-pressed', 'true'); }
      }
      Array.prototype.forEach.call(tiles, function (tile) {
        tile.addEventListener('click', function () {
          hidden.value = tile.getAttribute('data-value');
          select(tile);
        });
      });
      function showPhoto(src) {
        hidden.value = src;
        select(null);
        var cam = picker.querySelector('.picker-tile--camera');
        if (cam) {
          cam.classList.add('has-photo');
          var img = cam.querySelector('img');
          if (!img) {
            img = doc.createElement('img');
            img.alt = '已拍摄的照片';
            cam.insertBefore(img, cam.firstChild);
          }
          img.src = src;
        }
      }
      if (fileInput) {
        fileInput.addEventListener('change', function () {
          var file = fileInput.files && fileInput.files[0];
          if (!file) return;
          if (!/^image\//.test(file.type)) { toast('请选择图片文件', 'warn'); return; }
          compressImage(file, 720, 0.7, function (dataUrl) {
            var online = !!(global.CampusStore && global.CampusStore.isOnline()) &&
              !!(global.CampusAPI && global.CampusAPI.post);
            if (!online) { showPhoto(dataUrl); toast('照片已添加'); return; }
            // 在线模式：先上传获取静态 URL，失败时清空隐藏值并禁止提交表单
            global.CampusAPI.post('/api/uploads', { dataUrl: dataUrl }).then(function (res) {
              if (!res.ok || !res.data || !res.data.url) {
                hidden.value = '';
                picker.setAttribute('data-upload-error', '1');
                if (tip) tip.textContent = '图片上传失败，请重新选择或换一张';
                fileInput.value = '';
                toast((res && res.message) || '图片上传失败，请重试', 'error');
                return;
              }
              showPhoto(assetUrl(res.data.url));
              toast('照片已上传');
            }).catch(function () {
              hidden.value = '';
              picker.setAttribute('data-upload-error', '1');
              if (tip) tip.textContent = '图片上传失败，请重新选择或换一张';
              toast('图片上传失败，请重试', 'error');
            });
          }, function () { toast('照片处理失败，请换一张试试', 'warn'); });
        });
      }
    });
  }

  /** 读取图片选择器最终值：拍照 / 上传的 URL 或选中的默认图 URL；上传失败返回 null */
  function pickerValue(root, name) {
    if (!root) return '';
    var picker = root.querySelector('[data-image-picker="' + name + '"]');
    if (!picker) return '';
    if (picker.getAttribute('data-upload-error') === '1') return null;
    var hidden = picker.querySelector('input[type="hidden"]');
    return hidden ? hidden.value : '';
  }

  function pickerError(root, name) {
    if (!root) return false;
    var picker = root.querySelector('[data-image-picker="' + name + '"]');
    return !!(picker && picker.getAttribute('data-upload-error') === '1');
  }

  /** 将图片文件压缩为 dataURL，避免超出 localStorage 容量 */
  function compressImage(file, maxWidth, quality, done, fail) {
    var reader = new FileReader();
    reader.onerror = function () { if (fail) fail(); };
    reader.onload = function () {
      var img = new Image();
      img.onerror = function () { if (fail) fail(); };
      img.onload = function () {
        try {
          var scale = Math.min(1, (maxWidth || 720) / img.width);
          var w = Math.max(1, Math.round(img.width * scale));
          var h = Math.max(1, Math.round(img.height * scale));
          var canvas = doc.createElement('canvas');
          canvas.width = w; canvas.height = h;
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          done(canvas.toDataURL('image/jpeg', quality || 0.7));
        } catch (e) { if (fail) fail(); }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  function statusClass(status) {
    var map = {
      '待认领': 'is-wait', '认领中': 'is-doing', '已归还': 'is-done',
      '待接单': 'is-wait', '进行中': 'is-doing', '已完成': 'is-done', '已取消': 'is-off',
      '在售': 'is-wait', '已售': 'is-done', '已下架': 'is-off'
    };
    return map[status] || 'is-off';
  }

  function statusBadge(status) {
    return '<span class="status-badge ' + statusClass(status) + '"><i aria-hidden="true"></i>' + escapeHtml(status) + '</span>';
  }

  function stars(rating) {
    var full = Math.round((Number(rating) || 0) * 2) / 2;
    var out = '<span class="stars" aria-label="信用 ' + full + ' 分">';
    for (var i = 1; i <= 5; i++) {
      var fill = full >= i ? 100 : (full >= i - 0.5 ? 50 : 0);
      var gid = 'sg' + i + '-' + Math.random().toString(36).slice(2, 7);
      out += '<svg viewBox="0 0 24 24" aria-hidden="true" class="star"><defs><linearGradient id="' + gid + '"><stop offset="' + fill + '%" stop-color="currentColor"/><stop offset="' + fill + '%" stop-color="transparent"/></linearGradient></defs><path fill="url(#' + gid + ')" d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5L2.6 9.4l6.5-.9z"/></svg>';
    }
    return out + '</span>';
  }

  /* ------------------------------ Toast ------------------------------ */
  function toast(message, type) {
    var host = doc.getElementById('toast-root');
    if (!host) {
      host = doc.createElement('div');
      host.id = 'toast-root';
      host.className = 'toast-root';
      host.setAttribute('role', 'status');
      host.setAttribute('aria-live', 'polite');
      doc.body.appendChild(host);
    }
    var el = doc.createElement('div');
    el.className = 'toast toast--' + (type || 'success');
    el.innerHTML = '<span class="toast-dot" aria-hidden="true"></span><span>' + escapeHtml(message) + '</span>';
    host.appendChild(el);
    requestAnimationFrame(function () { el.classList.add('is-in'); });
    var timer = global.setTimeout(function () {
      el.classList.remove('is-in');
      global.setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 320);
    }, 3200);
    toastTimer.push(timer);
  }

  /* ------------------------------ 弹窗 ------------------------------ */
  /**
   * openModal({ title, subtitle, body, confirmText, cancelText, wide, onConfirm, onOpen })
   * onConfirm 返回 false 可阻止关闭；返回 Promise 时等待其 resolve。
   */
  function openModal(options) {
    closeModal();
    var opt = options || {};
    var root = doc.createElement('div');
    root.className = 'modal-root';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', opt.title || '对话框');
    root.innerHTML =
      '<div class="modal-backdrop" data-close="1"></div>' +
      '<div class="modal-panel ' + (opt.wide ? 'modal-panel--wide' : '') + '" role="document">' +
        '<button type="button" class="modal-close" data-close="1" aria-label="关闭弹窗">' +
          '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg></button>' +
        '<div class="modal-head">' +
          '<span class="eyebrow">' + escapeHtml(opt.eyebrow || 'CAMPUS LIFE') + '</span>' +
          '<h2>' + escapeHtml(opt.title || '') + '</h2>' +
          (opt.subtitle ? '<p>' + escapeHtml(opt.subtitle) + '</p>' : '') +
        '</div>' +
        '<div class="modal-body">' + (opt.body || '') + '</div>' +
        '<div class="modal-foot">' +
          '<button type="button" class="btn btn--ghost" data-close="1">' + escapeHtml(opt.cancelText || '再想想') + '</button>' +
          '<button type="button" class="btn btn--primary" data-confirm="1">' + escapeHtml(opt.confirmText || '确认') + '</button>' +
        '</div>' +
      '</div>';
    doc.body.appendChild(root);
    activeModal = root;
    root._previousFocus = doc.activeElement;
    doc.body.classList.add('has-modal');
    requestAnimationFrame(function () { root.classList.add('is-open'); });

    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); closeModal(); return; }
      if (e.key !== 'Tab') return;
      var list = focusable(root);
      if (!list.length) return;
      var first = list[0];
      var last = list[list.length - 1];
      if (e.shiftKey && (doc.activeElement === first || !root.contains(doc.activeElement))) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && (doc.activeElement === last || !root.contains(doc.activeElement))) {
        e.preventDefault(); first.focus();
      }
    }
    root._onKey = onKey;
    doc.addEventListener('keydown', onKey);

    root.addEventListener('click', function (e) {
      if (e.target.closest('[data-close]')) { closeModal(); return; }
      if (e.target.closest('[data-confirm]')) {
        var btn = e.target.closest('[data-confirm]');
        var result = opt.onConfirm ? opt.onConfirm(root, btn) : true;
        if (result === false) return;
        if (result && typeof result.then === 'function') {
          btn.disabled = true;
          result.then(function (v) { if (v !== false) closeModal(); else btn.disabled = false; })
                .catch(function () { btn.disabled = false; });
          return;
        }
        closeModal();
      }
    });

    bindImagePickers(root);
    if (opt.onOpen) opt.onOpen(root);
    var first = focusable(root)[0];
    if (first) global.setTimeout(function () { if (activeModal === root) first.focus(); }, 80);
    return root;
  }

  /** 取容器内可见、可 Tab 聚焦的元素（弹窗焦点陷阱用） */
  function focusable(root) {
    if (!root) return [];
    var list = root.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
    return Array.prototype.filter.call(list, function (node) {
      return node.getAttribute('aria-hidden') !== 'true' &&
        (node.offsetWidth > 0 || node.offsetHeight > 0 || node.getClientRects().length > 0);
    });
  }

  function closeModal() {
    if (!activeModal) return;
    var root = activeModal;
    var prev = root._previousFocus;
    activeModal = null;
    doc.removeEventListener('keydown', root._onKey || function () {});
    doc.body.classList.remove('has-modal');
    root.classList.remove('is-open');
    global.setTimeout(function () { if (root.parentNode) root.parentNode.removeChild(root); }, 240);
    // 关闭后焦点还原到触发元素（若紧接着打开了新弹窗则不抢焦点）
    global.setTimeout(function () {
      if (!activeModal && prev && typeof prev.focus === 'function' && doc.contains(prev)) prev.focus();
    }, 0);
  }

  function confirm(options) {
    var opt = options || {};
    openModal({
      title: opt.title || '确认操作',
      subtitle: opt.message || '',
      confirmText: opt.confirmText || '确认',
      cancelText: opt.cancelText || '取消',
      body: '<p class="modal-lead">' + escapeHtml(opt.message || '') + '</p>',
      onConfirm: opt.onConfirm
    });
  }

  /* ------------------------------ 状态占位 ------------------------------ */
  function emptyState(title, text, actionHtml) {
    return '<div class="empty-state">' +
      '<div class="empty-illustration" aria-hidden="true"><span></span><span></span><span></span></div>' +
      '<h3>' + escapeHtml(title || '这里暂时空空的') + '</h3>' +
      '<p>' + escapeHtml(text || '换一个关键词，或者去别处走走。') + '</p>' +
      (actionHtml || '') + '</div>';
  }

  function skeleton(count) {
    var out = '';
    for (var i = 0; i < (count || 6); i++) {
      out += '<div class="skeleton-row" aria-hidden="true"><span class="sk-media"></span><span class="sk-lines"><i></i><i></i><i></i></span></div>';
    }
    return out;
  }

  function countUp(el, target, duration) {
    if (!el) return;
    var start = 0;
    var d = duration || 1100;
    var t0 = performance.now();
    function frame(now) {
      var p = Math.min(1, (now - t0) / d);
      var eased = 1 - Math.pow(1 - p, 4); // ease-out-quart
      el.textContent = Math.round(start + (target - start) * eased).toLocaleString('zh-CN');
      if (p < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  /* ------------------------------ 全站页头页脚 ------------------------------ */
  var NAV = [
    { href: 'index.html', key: 'home', label: '首页' },
    { href: 'lost.html', key: 'lost', label: '失物招领' },
    { href: 'errand.html', key: 'errand', label: '跑腿任务' },
    { href: 'idle.html', key: 'idle', label: '校园闲置' },
    { href: 'profile.html', key: 'profile', label: '个人中心' },
    { href: 'feedback.html', key: 'feedback', label: '意见反馈' }
  ];

  function renderHeader(active) {
    var host = doc.getElementById('site-header');
    if (!host) return;
    var store = global.CampusStore;
    var user = store ? store.currentUser() : null;
    var links = NAV.map(function (n) {
      return '<a href="' + n.href + '" class="' + (n.key === active ? 'is-active' : '') + '"' +
        (n.key === active ? ' aria-current="page"' : '') + '>' + n.label + '</a>';
    }).join('');

    host.className = 'site-header';
    host.innerHTML =
      '<div class="header-inner container">' +
        '<a class="brand" href="index.html" aria-label="校园生活志首页">' +
          '<span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 40 40"><path d="M6 29c8-3 12-9 14-18 3 9 8 15 14 18"/><path d="M11 32h18"/><circle cx="20" cy="8" r="2"/></svg></span>' +
          '<span class="brand-text"><strong>校园生活志</strong><small>CAMPUS LIFE</small></span>' +
        '</a>' +
        '<nav class="main-nav" id="main-nav" aria-label="主导航">' + links + '</nav>' +
        '<div class="header-actions">' +
          '<button type="button" class="icon-btn theme-btn" id="theme-toggle" aria-label="切换深色模式" title="切换明暗主题">' +
            '<svg class="icon-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2v2.4M12 19.6V22M2 12h2.4M19.6 12H22M4.9 4.9l1.7 1.7M17.4 17.4l1.7 1.7M19.1 4.9l-1.7 1.7M6.6 17.4l-1.7 1.7"/></svg>' +
            '<svg class="icon-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 019.5 4 8.5 8.5 0 1020 14.5z"/></svg>' +
          '</button>' +
          '<span class="header-sep" aria-hidden="true"></span>' +
          (user
            ? '<a class="account-chip" href="profile.html"><span class="avatar-mini">' + escapeHtml(user.username.slice(0, 1)) + '</span><span class="account-name">' + escapeHtml(user.username) + '</span></a>'
            : '<a class="account-chip account-chip--login" href="login.html">登录 / 注册</a>') +
          '<button type="button" class="menu-toggle" id="menu-toggle" aria-expanded="false" aria-controls="main-nav" aria-label="展开导航菜单">' +
            '<span></span><span></span></button>' +
        '</div>' +
      '</div>';

    var toggle = doc.getElementById('menu-toggle');
    var nav = doc.getElementById('main-nav');
    function closeNav() { nav.classList.remove('is-open'); toggle.setAttribute('aria-expanded', 'false'); }
    toggle.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = nav.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    nav.addEventListener('click', function (e) { if (e.target.closest('a')) closeNav(); });
    doc.addEventListener('click', function (e) {
      if (!host.contains(e.target)) closeNav();
    });
    doc.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeNav(); });

    var themeBtn = doc.getElementById('theme-toggle');
    if (themeBtn) {
      themeBtn.addEventListener('click', function () {
        var next = doc.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        applyTheme(next);
        if (global.CampusStore) global.CampusStore.setTheme(next);
        toast(next === 'dark' ? '已切换到夜读模式' : '已切换到日光模式');
      });
    }
  }

  function applyTheme(theme) {
    doc.documentElement.dataset.theme = theme === 'dark' ? 'dark' : 'light';
  }

  function renderFooter() {
    var host = doc.getElementById('site-footer');
    if (!host) return;
    host.className = 'site-footer';
    host.innerHTML =
      '<div class="container footer-grid">' +
        '<div class="footer-brand">' +
          '<span class="eyebrow">CAMPUS LIFE · 校园生活志</span>' +
          '<h2>把校园日常，<br><em>写成一本生活志。</em></h2>' +
          '<p>失物招领、跑腿任务、校园闲置——三个模块，一套积分。<br>作者：李婕</p>' +
        '</div>' +
        '<div class="footer-col">' +
          '<h3>漫游目录</h3>' +
          '<a href="lost.html">失物招领</a><a href="errand.html">跑腿任务墙</a>' +
          '<a href="idle.html">校园闲置</a><a href="profile.html">个人中心</a>' +
        '</div>' +
        '<div class="footer-col">' +
          '<h3>关于本站</h3>' +
          '<a href="feedback.html">意见反馈</a><a href="login.html">登录与注册</a>' +
          '<span class="footer-quiet">原生 HTML / CSS / JavaScript</span>' +
        '</div>' +
        '<div class="footer-col footer-loop">' +
          '<h3>积分闭环</h3>' +
          '<p><b>寻物悬赏</b> → <b>跑腿赚取</b> → <b>闲置抵扣</b></p>' +
          '<span class="footer-quiet">寻物悬赏 → 跑腿赚取 → 闲置抵扣</span>' +
        '</div>' +
      '</div>' +
      '<div class="container footer-bottom"><span>© 2026 校园生活志 · 李婕</span><span>原生 HTML / CSS / JavaScript 制作</span></div>';
  }

  /** 初始化全局图片回退：error 不冒泡，必须捕获阶段监听 */
  function initGlobalListeners() {
    doc.addEventListener('error', function (e) {
      var t = e.target;
      if (t && t.tagName && t.tagName.toLowerCase() === 'img') {
        t.classList.add('is-broken');
        t.setAttribute('alt', '');
      }
    }, true);
  }

  global.CampusUI = {
    escapeHtml: escapeHtml, debounce: debounce,
    formatDate: formatDate, formatFullDate: formatFullDate, timeLeft: timeLeft,
    media: media, statusBadge: statusBadge, statusClass: statusClass, stars: stars,
    imagePicker: imagePicker, pickerValue: pickerValue, pickerError: pickerError, compressImage: compressImage, assetUrl: assetUrl,
    toast: toast, openModal: openModal, closeModal: closeModal, confirm: confirm,
    emptyState: emptyState, skeleton: skeleton, countUp: countUp,
    renderHeader: renderHeader, renderFooter: renderFooter,
    applyTheme: applyTheme, initGlobalListeners: initGlobalListeners,
    NAV: NAV
  };
})(window);

/**
 * app.js — 页面逻辑总入口
 * 通过 body[data-page] 分派到各页面模块；所有 DOM 事件在此文件内绑定。
 * 依赖：data.js → store.js → ui.js → app.js（加载顺序不可调整）
 */
(function (global) {
  'use strict';

  var doc = global.document;
  var Store = global.CampusStore;
  var UI = global.CampusUI;
  var Data = global.CampusData;

  var timers = [];
  var PAGE_SIZE = 6;
  var PRICING = Data.pricing || { POINTS_PER_YUAN: 10, DEDUCT_DEFAULT: 0.5, SIGNUP_BONUS: 70 };

  /* ---------- 定价换算：1 元 = 10 积分；抵扣积分 = round(标价 × 比例 × 10) ---------- */
  function pointsFor(item) {
    return Math.round((Number(item.price) || 0) * (Number(item.deduct) || PRICING.DEDUCT_DEFAULT) * PRICING.POINTS_PER_YUAN);
  }
  function pointsToYuan(points) {
    return Math.round(points / PRICING.POINTS_PER_YUAN * 100) / 100;
  }
  function cashLeft(item) {
    return Math.max(0, Math.round((item.price - pointsToYuan(pointsFor(item))) * 100) / 100);
  }

  function byId(id) { return doc.getElementById(id); }
  function qs(sel, root) { return (root || doc).querySelector(sel); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || doc).querySelectorAll(sel)); }
  function val(form, name) {
    var el = form.elements[name];
    return el ? String(el.value || '').trim() : '';
  }
  function detailUrl(type, id) {
    return 'detail.html?type=' + encodeURIComponent(type) + '&id=' + encodeURIComponent(id);
  }
  function user() { return Store.currentUser(); }
  function isMine(item) {
    var u = user();
    if (!u) return false;
    return item.ownerId === u.id || item.owner === u.username || item.acceptedById === u.id || item.claimedById === u.id;
  }
  function clearErrors(form) {
    qsa('.field-error', form).forEach(function (e) { e.textContent = ''; });
    qsa('.has-error', form).forEach(function (e) { e.classList.remove('has-error'); });
  }
  function setError(form, name, message) {
    var wrap = form.elements[name];
    if (!wrap) return;
    var box = wrap.closest('.field');
    var tip = box ? qs('.field-error', box) : null;
    if (tip) {
      tip.setAttribute('aria-live', 'polite');
      tip.textContent = message;
    }
    if (box) box.classList.add('has-error');
  }
  function requireFields(form, names) {
    clearErrors(form);
    var ok = true;
    names.forEach(function (name) {
      if (!val(form, name)) { setError(form, name, '这一项不能为空'); ok = false; }
    });
    return ok;
  }
  function imageOptions() {
    return Object.keys(Data.images).map(function (k) {
      return '<option value="' + k + '">' + k + '</option>';
    }).join('');
  }
  function categoryOptions(type) {
    return Data.categories[type].map(function (c) {
      return '<option value="' + c + '">' + c + '</option>';
    }).join('');
  }
  /** 真实地点联想列表（供发布表单地点输入框） */
  function placeDataList() {
    var places = Data.places || [];
    return '<datalist id="campus-places">' + places.map(function (p) {
      return '<option value="' + escape(p) + '"></option>';
    }).join('') + '</datalist>';
  }
  /** 取图片选择器的最终图：上传失败返回 null 阻止提交；否则拍照/上传 URL 优先，其次选中图，最后回退默认 */
  function pickedImage(root, name, fallbackKey) {
    if (UI.pickerError && UI.pickerError(root, name)) return null;
    return UI.pickerValue(root, name) || Data.images[fallbackKey] || '';
  }
  function imageUploadFailed(image) {
    if (image !== null) return false;
    UI.toast('图片上传失败，未提交表单，请重新选择或换一张', 'error');
    return true;
  }
  function truncate(text, n) {
    var s = String(text || '');
    return s.length > n ? s.slice(0, n) + '…' : s;
  }
  function escape(s) { return UI.escapeHtml(s); }

  /* ===================================================================== */
  /* 卡片渲染                                                              */
  /* ===================================================================== */
  function lostCard(item) {
    return '<article class="item-row reveal">' +
      '<a class="row-media" href="' + detailUrl('lost', item.id) + '" aria-label="查看 ' + escape(item.title) + '">' +
        UI.media(item.image, item.title) + '</a>' +
      '<div class="row-body">' +
        '<div class="row-meta"><span class="eyebrow">' + escape(item.kind) + ' · ' + escape(item.category) + '</span>' +
          '<time>' + UI.formatDate(item.date) + '</time></div>' +
        '<h3><a href="' + detailUrl('lost', item.id) + '">' + escape(item.title) + '</a></h3>' +
        '<p>' + escape(truncate(item.desc, 86)) + '</p>' +
        '<div class="row-tags">' + (item.tags || []).map(function (t) { return '<span>#' + escape(t) + '</span>'; }).join('') + '</div>' +
        '<div class="row-foot"><span class="place">' + escape(item.place) + '</span>' +
          '<span class="reward">悬赏 <b>' + item.reward + '</b> 积分</span>' + UI.statusBadge(item.status) + '</div>' +
      '</div></article>';
  }

  function errandCard(item) {
    var left = UI.timeLeft(item.deadline);
    return '<article class="task-row reveal">' +
      '<a class="task-media" href="' + detailUrl('errand', item.id) + '" aria-label="查看 ' + escape(item.title) + '">' +
        UI.media(item.image, item.title) + '</a>' +
      '<div class="task-body">' +
        '<div class="row-meta"><span class="eyebrow">' + escape(item.category) + ' · ' + escape(item.place) + '</span>' +
          '<span class="credit">信用 ' + (item.credit || 4.8) + '</span></div>' +
        '<h3><a href="' + detailUrl('errand', item.id) + '">' + escape(item.title) + '</a></h3>' +
        '<p>' + escape(truncate(item.desc, 78)) + '</p>' +
        '<div class="task-foot">' +
          '<span class="countdown' + (left.urgent ? ' is-urgent' : '') + '" data-deadline="' + escape(item.deadline) + '">' +
            '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>' + left.text + '</span>' +
          '<span class="reward-badge">+' + item.reward + ' <small>积分</small></span>' +
          UI.statusBadge(item.status) +
        '</div>' +
      '</div></article>';
  }

  function idleCard(item) {
    var fav = Store.isFavorite(item.id);
    return '<article class="goods-card reveal">' +
      '<div class="goods-media-wrap">' +
        '<a href="' + detailUrl('idle', item.id) + '" aria-label="查看 ' + escape(item.title) + '">' + UI.media(item.image, item.title, 'media--tall') + '</a>' +
        '<button type="button" class="fav-btn' + (fav ? ' is-active' : '') + '" data-fav="' + escape(item.id) + '" aria-label="' + (fav ? '取消收藏' : '收藏') + ' ' + escape(item.title) + '" aria-pressed="' + fav + '">' +
          '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-9.4A4.3 4.3 0 0112 8.2a4.3 4.3 0 017.5 2.4C19.5 15.4 12 20 12 20z"/></svg>' +
        '</button>' +
        '<span class="goods-corner">' + escape(item.category) + '</span>' +
      '</div>' +
      '<div class="goods-body">' +
        '<h3><a href="' + detailUrl('idle', item.id) + '">' + escape(item.title) + '</a></h3>' +
        '<p>' + escape(truncate(item.desc, 52)) + '</p>' +
        '<div class="goods-price"><b>¥' + item.price + '</b><span>可用 ' + pointsFor(item) + ' 积分抵扣</span></div>' +
        '<div class="goods-foot">' + UI.statusBadge(item.status) + '<span>' + escape(item.place) + '</span></div>' +
      '</div></article>';
  }

  var CARD_RENDER = { lost: lostCard, errand: errandCard, idle: idleCard };

  /** 带「加载更多」的列表容器 */
  function mountList(container, items, type, emptyTitle, emptyText) {
    if (!container) return;
    // 保留容器自身的布局类（例如闲置页的 goods-grid），避免重绘后栅格失效
    var baseClass = container.className;
    var shown = PAGE_SIZE;
    function paint() {
      if (!items.length) {
        container.className = baseClass.replace('goods-grid', '').trim();
        container.innerHTML = UI.emptyState(emptyTitle, emptyText, '<a class="btn btn--ghost" href="index.html">回到首页</a>');
        return;
      }
      container.className = baseClass;
      container.innerHTML = items.slice(0, shown).map(CARD_RENDER[type]).join('');

      refreshCountdowns();
      observeReveals();
      var more = byId('load-more');
      if (more) {
        more.hidden = shown >= items.length;
        more.textContent = '再看一些（还有 ' + Math.max(0, items.length - shown) + ' 条）';
      }
    }
    var moreBtn = byId('load-more');
    if (moreBtn) {
      moreBtn.onclick = function () { shown += PAGE_SIZE; paint(); };
    }
    paint();
  }

  function refreshCountdowns() {
    qsa('.countdown[data-deadline]').forEach(function (el) {
      var left = UI.timeLeft(el.getAttribute('data-deadline'));
      el.classList.toggle('is-urgent', left.urgent);
      var text = el.textContent;
      // 保留 SVG 图标，只更新后面的文本节点
      var last = el.lastChild;
      if (last && last.nodeType === 3) last.textContent = left.text;
      else el.appendChild(doc.createTextNode(left.text));
      if (left.expired) el.classList.add('is-expired');
    });
  }

  /** 滚动入场：IntersectionObserver 不可用时直接显示 */
  var revealObserver = null;
  function observeReveals() {
    var nodes = qsa('.reveal:not(.is-shown)');
    if (!('IntersectionObserver' in global)) {
      nodes.forEach(function (n) { n.classList.add('is-shown'); });
      return;
    }
    if (!revealObserver) {
      revealObserver = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-shown');
            revealObserver.unobserve(entry.target);
          }
        });
      }, { threshold: 0.06 });
    }
    nodes.forEach(function (n) { revealObserver.observe(n); });
  }

  /** 生成筛选按钮组 */
  function filterGroup(host, options, current, attr, groupName) {
    if (!host) return;
    host.innerHTML = options.map(function (o) {
      var value = typeof o === 'string' ? o : o.value;
      var label = typeof o === 'string' ? o : o.label;
      return '<button type="button" class="chip' + (value === current ? ' is-active' : '') +
        '" data-group="' + groupName + '" data-' + attr + '="' + escape(value) + '" aria-pressed="' + (value === current) + '">' + escape(label) + '</button>';
    }).join('');
  }

  function bindChips(host, state, onChange) {
    if (!host) return;
    host.addEventListener('click', function (e) {
      var btn = e.target.closest('.chip');
      if (!btn) return;
      var group = btn.getAttribute('data-group');
      qsa('.chip[data-group="' + group + '"]', host).forEach(function (b) {
        b.classList.toggle('is-active', b === btn);
        b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
      });
      state[group] = btn.getAttribute('data-value');
      onChange();
    });
  }

  function showSkeleton(host, n) {
    if (host) host.innerHTML = UI.skeleton(n || 4);
  }

  /* ===================================================================== */
  /* 首页                                                                  */
  /* ===================================================================== */
  /** 校园剪影：三模块各取前 4 条，拼成 12 张卡片；复制两份实现无缝滚动。
   *  图片加载失败沿用 ui.js 的全局 img error 捕获监听，此处不另绑 onerror。 */
  function renderGallery() {
    var host = byId('gallery-track');
    if (!host || !Data) return;
    var groups = [
      { list: Data.lost, type: 'lost', tag: '失物' },
      { list: Data.errands || Data.errand, type: 'errand', tag: '跑腿' },
      { list: Data.idle, type: 'idle', tag: '闲置' }
    ];
    var cards = [];
    groups.forEach(function (g) {
      (g.list || []).slice(0, 4).forEach(function (item) {
        if (!item) return;
        var title = escape(item.title || '');
        var meta = escape(item.place || item.category || '');
        cards.push('<a class="gallery-card" href="' + detailUrl(g.type, item.id) + '">' +
          '<div class="gallery-thumb"><img src="' + escape(item.image || '') + '" alt="' + title + '" loading="lazy"></div>' +
          '<div class="gallery-info"><span class="gallery-tag">' + g.tag + '</span>' +
          '<strong>' + title + '</strong>' +
          '<span class="gallery-meta">' + meta + '</span></div></a>');
      });
    });
    if (!cards.length) return;
    var strip = cards.join('');
    host.innerHTML = strip + strip;
  }

  function initHome() {
    var stats = Store.stats();

    renderGallery();

    // 数据看板：数字滚动 + 比例条
    qsa('[data-stat]').forEach(function (el) {
      var key = el.getAttribute('data-stat');
      UI.countUp(el, stats[key] || 0);
    });
    qsa('[data-bar]').forEach(function (el) {
      var key = el.getAttribute('data-bar');
      var max = Math.max(stats.lost, stats.errand, stats.idle, 1);
      el.style.width = Math.round((stats[key] || 0) / max * 100) + '%';
    });
    drawChart(Store.ledger());

    // 首页跨模块搜索
    var form = byId('global-search-form');
    var input = byId('global-search-input');
    var resultHost = byId('search-results');
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var q = input.value.trim();
        if (!q) { input.focus(); UI.toast('先写一个想找的关键词吧', 'warn'); return; }
        var found = Store.search(q);
        resultHost.hidden = false;
        var head = '<div class="search-head"><span class="eyebrow">SEARCH RESULT</span>' +
          '<h2>关于「' + escape(q) + '」，找到 <em>' + found.length + '</em> 条</h2></div>';
        if (!found.length) {
          resultHost.innerHTML = head + UI.emptyState('没有找到相关内容', '试试「图书馆」「快递」「教材」这样的词。');
        } else {
          resultHost.innerHTML = head + '<div class="search-list">' + found.slice(0, 12).map(function (r) {
            return '<a class="search-hit" href="' + detailUrl(r.type, r.item.id) + '">' +
              '<span class="eyebrow">' + r.label + '</span><strong>' + escape(r.item.title) + '</strong>' +
              '<span>' + escape(truncate(r.item.desc, 44)) + '</span><b aria-hidden="true">→</b></a>';
          }).join('') + '</div>';
        }
        resultHost.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }

    // 最新动态：三模块混合
    var feedHost = byId('latest-list');
    if (feedHost) {
      var all = [];
      Store.getList('lost').forEach(function (x) { all.push({ t: '失物', item: x, time: x.date || x.createdAt }); });
      Store.getList('errand').forEach(function (x) { all.push({ t: '跑腿', item: x, time: x.createdAt }); });
      Store.getList('idle').forEach(function (x) { all.push({ t: '闲置', item: x, time: x.createdAt }); });
      all.sort(function (a, b) { return new Date(b.time) - new Date(a.time); });
      feedHost.innerHTML = all.slice(0, 6).map(function (r) {
        return '<a class="feed-row" href="' + detailUrl(r.t === '跑腿' ? 'errand' : r.t === '闲置' ? 'idle' : 'lost', r.item.id) + '">' +
          '<span class="feed-index">' + r.t + '</span>' +
          '<span class="feed-title">' + escape(r.item.title) + '</span>' +
          '<span class="feed-place">' + escape(r.item.place || r.item.category) + '</span>' +
          '<time>' + UI.formatDate(r.time) + '</time></a>';
      }).join('');
    }
    observeReveals();
  }

  /** 纯 Canvas 流水趋势线：无第三方图表库 */
  function drawChart(rows) {
    var canvas = byId('flow-chart');
    if (!canvas || !canvas.getContext) return;
    var data = rows.slice().reverse().map(function (r) { return r.balance; });
    if (data.length < 2) data = [0, 500, 300, 800, 600, 1280];
    var ctx = canvas.getContext('2d');
    var w = canvas.clientWidth || 480, h = canvas.clientHeight || 110;
    var dpr = global.devicePixelRatio || 1;
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    var min = Math.min.apply(null, data), max = Math.max.apply(null, data);
    var span = max - min || 1;
    var pts = data.map(function (v, i) {
      return { x: 8 + i * (w - 16) / (data.length - 1), y: h - 14 - (v - min) / span * (h - 30) };
    });
    // 参考横线
    ctx.strokeStyle = 'rgba(15,10,103,.10)';
    ctx.lineWidth = 1;
    for (var i = 1; i <= 3; i++) {
      ctx.beginPath(); ctx.moveTo(0, h * i / 4); ctx.lineTo(w, h * i / 4); ctx.stroke();
    }
    // 面积
    var grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(148,193,131,.38)');
    grad.addColorStop(1, 'rgba(148,193,131,0)');
    ctx.beginPath(); ctx.moveTo(pts[0].x, h);
    pts.forEach(function (p) { ctx.lineTo(p.x, p.y); });
    ctx.lineTo(pts[pts.length - 1].x, h); ctx.closePath();
    ctx.fillStyle = grad; ctx.fill();
    // 折线
    ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
    pts.slice(1).forEach(function (p) { ctx.lineTo(p.x, p.y); });
    ctx.strokeStyle = '#0F0A67'; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();
    // 端点
    var last = pts[pts.length - 1];
    ctx.beginPath(); ctx.arc(last.x, last.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#ffcd57'; ctx.fill();
    ctx.strokeStyle = '#0F0A67'; ctx.lineWidth = 1.5; ctx.stroke();
  }

  /* ===================================================================== */
  /* 列表页：失物 / 跑腿 / 闲置                                             */
  /* ===================================================================== */
  function initLostPage() {
    var state = { category: '全部', kind: '全部', status: '全部', sort: 'latest', q: '' };
    var host = byId('lost-list');
    filterGroup(byId('filter-lost-category'), ['全部'].concat(Data.categories.lost), '全部', 'value', 'category');
    filterGroup(byId('filter-lost-kind'), ['全部', '寻物', '拾物'], '全部', 'value', 'kind');
    filterGroup(byId('filter-lost-status'), ['全部'].concat(Data.statuses.lost), '全部', 'value', 'status');

    function render() {
      var list = Store.getList('lost').filter(function (x) {
        if (state.category !== '全部' && x.category !== state.category) return false;
        if (state.kind !== '全部' && x.kind !== state.kind) return false;
        if (state.status !== '全部' && x.status !== state.status) return false;
        if (state.q) {
          var hay = [x.title, x.desc, x.place, (x.tags || []).join('')].join(' ').toLowerCase();
          if (hay.indexOf(state.q.toLowerCase()) === -1) return false;
        }
        return true;
      });
      if (state.sort === 'reward') list.sort(function (a, b) { return b.reward - a.reward; });
      else list.sort(function (a, b) { return new Date(b.date || b.createdAt) - new Date(a.date || a.createdAt); });
      mountList(host, list, 'lost', '这里还没有匹配的失物', '换个分类或关键词，也许它就在别处。');
      updateCount(byId('result-count'), list.length);
    }

    bindChips(byId('lost-filters'), state, render);
    var sortSel = byId('lost-sort');
    if (sortSel) sortSel.addEventListener('change', function () { state.sort = sortSel.value; render(); });
    var search = byId('lost-search');
    if (search) search.addEventListener('input', UI.debounce(function () { state.q = search.value.trim(); render(); }, 220));

    var publish = byId('publish-lost');
    if (publish) publish.addEventListener('click', openLostPublish);
    showSkeleton(host, 4);
    global.setTimeout(render, 380);
  }

  function openLostPublish() {
    if (!Store.requireAuth('发布失物信息')) return;
    UI.openModal({
      title: '写一张寻物启事',
      subtitle: '细节越具体，越容易找到它。',
      eyebrow: '01 / LOST & FOUND',
      confirmText: '发布启事',
      wide: true,
      body:
        '<form id="form-lost" class="form-grid" novalidate>' +
        '<label class="field"><span>类型</span><select name="kind"><option>寻物</option><option>拾物</option></select></label>' +
        '<label class="field"><span>分类</span><select name="category">' + categoryOptions('lost') + '</select></label>' +
        '<label class="field field--wide"><span>标题</span><input name="title" placeholder="例如：图书馆自习室捡到一卡通" maxlength="40"></label>' +
        '<label class="field"><span>地点</span><input name="place" list="campus-places" placeholder="例如：图书馆三楼自习室" maxlength="30"></label>' +
        '<label class="field"><span>悬赏积分（0–1000）</span><input name="reward" type="number" min="0" max="1000" step="1" value="60"></label>' +
        '<p class="field-note">1 元 = 10 积分；悬赏在发布时从你的余额预扣托管，确认归还后发放给认领者，取消认领不退。</p>' +
        '<label class="field field--wide"><span>详细描述</span><textarea name="desc" rows="4" placeholder="写下颜色、贴纸、磨损等识别细节"></textarea></label>' +
        '<div class="field field--wide"><span>物品照片</span>' + UI.imagePicker({ name: 'image', value: Data.images.card }) + '</div>' +
        '<label class="field"><span>日期</span><input name="date" type="date" value="' + new Date().toISOString().slice(0, 10) + '"></label>' +
        '<label class="field"><span>认领特征问题</span><input name="question" placeholder="例如：卡片背面贴纸是什么？" maxlength="50"></label>' +
        '<label class="field"><span>正确答案</span><input name="answer" placeholder="例如：银杏叶" maxlength="30"></label>' +
        '<label class="field field--wide"><label class="check-line"><input type="checkbox" name="anonymous"><span>匿名发布（前台不显示真实姓名，管理员后台仍可查看真实发布者）</span></label></label>' +
        placeDataList() +
        '</form>',
      onConfirm: function (root) {
        var form = qs('#form-lost', root);
        if (!requireFields(form, ['title', 'place', 'desc', 'question', 'answer'])) {
          UI.toast('请把必填项补充完整', 'warn'); return false;
        }
        var image = pickedImage(root, 'image', 'card');
        if (imageUploadFailed(image)) return false;
        var u = user();
        Store.publish('lost', {
          kind: val(form, 'kind'), category: val(form, 'category'), title: val(form, 'title'),
          place: val(form, 'place'), reward: Number(val(form, 'reward')) || 0,
          desc: val(form, 'desc'), image: image,
          date: val(form, 'date') || new Date().toISOString().slice(0, 10),
          question: val(form, 'question'), answer: val(form, 'answer'),
          tags: ['新发布', val(form, 'category')],
          anonymous: !!(form.elements.anonymous && form.elements.anonymous.checked),
          owner: u.username, ownerId: u.id
        }).then(function (res) {
          if (!res.ok) { UI.toast(res.message || '发布失败，请稍后重试', 'error'); return; }
          UI.toast('启事已发布，愿它早日物归原主');
          global.setTimeout(function () { global.location.href = detailUrl('lost', res.item.id); }, 500);
        });
        return true;
      }
    });
  }

  function initErrandPage() {
    var state = { category: '全部', status: '全部', sort: 'latest' };
    var host = byId('errand-list');
    filterGroup(byId('filter-errand-category'), ['全部'].concat(Data.categories.errand), '全部', 'value', 'category');
    filterGroup(byId('filter-errand-status'), ['全部', '待接单', '进行中', '已完成'], '全部', 'value', 'status');

    function render() {
      var list = Store.getList('errand').filter(function (x) {
        if (state.category !== '全部' && x.category !== state.category) return false;
        if (state.status !== '全部' && x.status !== state.status) return false;
        return true;
      });
      if (state.sort === 'reward') list.sort(function (a, b) { return b.reward - a.reward; });
      else if (state.sort === 'deadline') list.sort(function (a, b) { return new Date(a.deadline) - new Date(b.deadline); });
      else list.sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); });
      mountList(host, list, 'errand', '暂时没有待办差事', '休息一下，或者自己发一个任务。');
      updateCount(byId('result-count'), list.length);
    }

    bindChips(byId('errand-filters'), state, render);
    var sortSel = byId('errand-sort');
    if (sortSel) sortSel.addEventListener('change', function () { state.sort = sortSel.value; render(); });
    var publish = byId('publish-errand');
    if (publish) publish.addEventListener('click', openErrandPublish);

    showSkeleton(host, 4);
    global.setTimeout(render, 380);
    // 倒计时每秒刷新
    timers.push(global.setInterval(refreshCountdowns, 1000));
  }

  function openErrandPublish() {
    if (!Store.requireAuth('发布跑腿任务')) return;
    UI.openModal({
      title: '托一件小事给同学', subtitle: '写下地点与酬劳，剩下的交给校园里的人。',
      eyebrow: '02 / ERRAND WALL', confirmText: '发布任务', wide: true,
      body:
        '<form id="form-errand" class="form-grid" novalidate>' +
        '<label class="field field--wide"><span>任务标题</span><input name="title" placeholder="例如：本科快递站代取三件快递" maxlength="40"></label>' +
        '<label class="field"><span>分类</span><select name="category">' + categoryOptions('errand') + '</select></label>' +
        '<label class="field"><span>酬劳积分（10–500）</span><input name="reward" type="number" min="10" max="500" step="1" value="60"></label>' +
        '<p class="field-note">发布时预扣托管，完成时转给接单人；取消任务全额退回。参考：送上门 +10 积分，2 小时内加急建议 ×1.5（仅参考，不自动加价）。</p>' +
        '<label class="field"><span>地点 / 路线</span><input name="place" list="campus-places" placeholder="例如：本科快递站 → C7 宿舍" maxlength="40"></label>' +
        '<label class="field field--wide"><label class="check-line"><input type="checkbox" name="doorstep"><span>送上门（送到宿舍门口）</span></label></label>' +
        '<label class="field"><span>截止时间</span><select name="deadlineHours"><option value="2">2 小时后</option><option value="4" selected>4 小时后</option><option value="8">8 小时后</option><option value="24">明天此时</option></select></label>' +
        '<label class="field field--wide"><span>详细说明</span><textarea name="desc" rows="4" placeholder="取件码、送达位置、注意事项…"></textarea></label>' +
        '<div class="field field--wide"><span>任务照片</span>' + UI.imagePicker({ name: 'image', value: Data.images.parcel }) + '</div>' +
        '<label class="field field--wide"><label class="check-line"><input type="checkbox" name="anonymous"><span>匿名发布（前台不显示真实姓名，管理员后台仍可查看真实发布者）</span></label></label>' +
        placeDataList() +
        '</form>',
      onConfirm: function (root) {
        var form = qs('#form-errand', root);
        if (!requireFields(form, ['title', 'place', 'desc'])) { UI.toast('请把必填项补充完整', 'warn'); return false; }
        var image = pickedImage(root, 'image', 'parcel');
        if (imageUploadFailed(image)) return false;
        var u = user();
        var doorstep = form.elements.doorstep && form.elements.doorstep.checked;
        var placeText = val(form, 'place') + (doorstep ? ' · 送上门' : '');
        var hours = Number(val(form, 'deadlineHours')) || 4;
        Store.publish('errand', {
          title: val(form, 'title'), category: val(form, 'category'), place: placeText,
          reward: Number(val(form, 'reward')) || 10, deadlineHours: hours,
          deadline: new Date(Date.now() + hours * 3600000).toISOString(),
          desc: val(form, 'desc'), image: image,
          tags: ['新发布', val(form, 'category')], credit: (typeof u.credit === 'number' ? u.credit : 5),
          anonymous: !!(form.elements.anonymous && form.elements.anonymous.checked),
          owner: u.username, ownerId: u.id
        }).then(function (res) {
          if (!res.ok) { UI.toast(res.message || '发布失败，请稍后重试', 'error'); return; }
          UI.toast('任务已贴上任务墙');
          global.setTimeout(function () { global.location.href = detailUrl('errand', res.item.id); }, 500);
        });
        return true;
      }
    });
  }

  function initIdlePage() {
    var state = { category: '全部', sort: 'default', q: '', favOnly: false };
    var host = byId('idle-list');
    filterGroup(byId('filter-idle-category'), ['全部'].concat(Data.categories.idle), '全部', 'value', 'category');

    function render() {
      var list = Store.getList('idle').filter(function (x) {
        if (state.category !== '全部' && x.category !== state.category) return false;
        if (state.favOnly && !Store.isFavorite(x.id)) return false;
        if (state.q) {
          var hay = [x.title, x.desc, x.place, (x.tags || []).join('')].join(' ').toLowerCase();
          if (hay.indexOf(state.q.toLowerCase()) === -1) return false;
        }
        return true;
      });
      if (state.sort === 'asc') list.sort(function (a, b) { return a.price - b.price; });
      else if (state.sort === 'desc') list.sort(function (a, b) { return b.price - a.price; });
      mountList(host, list, 'idle', '这里还没有合适的旧物', '换个分类看看，或把手边的旧物上架。');
      updateCount(byId('result-count'), list.length);
    }

    bindChips(byId('idle-filters'), state, render);
    var sortSel = byId('idle-sort');
    if (sortSel) sortSel.addEventListener('change', function () { state.sort = sortSel.value; render(); });
    var search = byId('idle-search');
    if (search) search.addEventListener('input', UI.debounce(function () { state.q = search.value.trim(); render(); }, 220));
    var favToggle = byId('fav-only');
    if (favToggle) favToggle.addEventListener('click', function () {
      state.favOnly = !state.favOnly;
      favToggle.classList.toggle('is-active', state.favOnly);
      favToggle.setAttribute('aria-pressed', String(state.favOnly));
      render();
    });
    var publish = byId('publish-idle');
    if (publish) publish.addEventListener('click', openIdlePublish);

    // 心形按钮事件委托（含加载更多后的新节点）
    doc.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-fav]');
      if (!btn) return;
      e.preventDefault();
      if (!Store.requireAuth('收藏喜欢的旧物')) return;
      var favKey = btn.getAttribute('data-fav');
      var wantFav = !Store.isFavorite(favKey);
      Store.setFavorite(favKey, wantFav).then(function (res) {
        if (!res.ok) { UI.toast(res.message || '操作失败，请稍后重试', 'error'); return; }
        btn.classList.toggle('is-active', wantFav);
        btn.setAttribute('aria-pressed', String(wantFav));
        UI.toast(wantFav ? '已放进我的收藏' : '已取消收藏');
        if (state.favOnly) render();
      });
    });

    showSkeleton(host, 6);
    global.setTimeout(render, 380);
  }

  function openIdlePublish() {
    if (!Store.requireAuth('上架闲置物品')) return;
    UI.openModal({
      title: '让旧物去往新主人', subtitle: '写清成色与故事，它会被温柔对待。',
      eyebrow: '03 / IDLE CORNER', confirmText: '确认上架', wide: true,
      body:
        '<form id="form-idle" class="form-grid" novalidate>' +
        '<label class="field field--wide"><span>物品名称</span><input name="title" placeholder="例如：《设计心理学》精装版" maxlength="40"></label>' +
        '<label class="field"><span>分类</span><select name="category">' + categoryOptions('idle') + '</select></label>' +
        '<label class="field"><span>价格（元，1–5000）</span><input name="price" type="number" min="1" max="5000" step="1" value="30"></label>' +
        '<label class="field"><span>所在位置</span><input name="place" list="campus-places" placeholder="例如：C7 宿舍" maxlength="30"></label>' +
        '<label class="field"><span>积分抵扣比例</span><select name="deduct"><option value="0.3">30%</option><option value="0.5" selected>50%</option><option value="0.6">60%</option></select></label>' +
        '<p class="field-note">1 元 = 10 积分；成交时买家抵扣的积分（标价 × 比例 × 10）同额转给卖家，剩余部分线下结清，平台不抽成。</p>' +
        '<label class="field field--wide"><span>描述</span><textarea name="desc" rows="4" placeholder="购入时间、使用痕迹、附赠的小东西…"></textarea></label>' +
        '<div class="field field--wide"><span>物品照片</span>' + UI.imagePicker({ name: 'image', value: Data.images.book }) + '</div>' +
        '<label class="field field--wide"><label class="check-line"><input type="checkbox" name="anonymous"><span>匿名发布（前台不显示真实姓名，管理员后台仍可查看真实发布者）</span></label></label>' +
        placeDataList() +
        '</form>',
      onConfirm: function (root) {
        var form = qs('#form-idle', root);
        if (!requireFields(form, ['title', 'place', 'desc'])) { UI.toast('请把必填项补充完整', 'warn'); return false; }
        var image = pickedImage(root, 'image', 'book');
        if (imageUploadFailed(image)) return false;
        var u = user();
        Store.publish('idle', {
          title: val(form, 'title'), category: val(form, 'category'), place: val(form, 'place'),
          price: Number(val(form, 'price')) || 1, deduct: Number(val(form, 'deduct')) || 0.5,
          desc: val(form, 'desc'), image: image,
          tags: ['新上架', val(form, 'category')],
          anonymous: !!(form.elements.anonymous && form.elements.anonymous.checked),
          owner: u.username, ownerId: u.id, credit: (typeof u.credit === 'number' ? u.credit : 5)
        }).then(function (res) {
          if (!res.ok) { UI.toast(res.message || '发布失败，请稍后重试', 'error'); return; }
          UI.toast('旧物已上架，等待有缘人');
          global.setTimeout(function () { global.location.href = detailUrl('idle', res.item.id); }, 500);
        });
        return true;
      }
    });
  }

  function updateCount(el, count) {
    if (el) el.textContent = '共 ' + count + ' 条';
  }

  /* ===================================================================== */
  /* 详情页                                                                */
  /* ===================================================================== */
  function initDetailPage() {
    var params = new URLSearchParams(global.location.search);
    var type = params.get('type') || 'lost';
    var id = params.get('id');
    var host = byId('detail-root');
    if (!host) return;
    var item = Store.getItem(type, id);
    if (!item) {
      host.innerHTML = UI.emptyState('这件东西已经不在了', '它可能已被认领或下架，回列表看看吧。',
        '<a class="btn btn--primary" href="' + (type === 'lost' ? 'lost.html' : type === 'errand' ? 'errand.html' : 'idle.html') + '">返回列表</a>');
      return;
    }

    var typeName = { lost: '失物招领', errand: '跑腿任务', idle: '校园闲置' }[type];
    var label = type === 'lost' ? (item.kind + ' · ' + item.category) : item.category;
    var meta = type === 'lost'
      ? [['地点', item.place], ['时间', item.date], ['悬赏', item.reward + ' 积分'], ['发布者', Store.ownerLabel(item)]]
      : type === 'errand'
        ? [['路线', item.place], ['酬劳', item.reward + ' 积分'], ['截止', UI.formatFullDate(item.deadline)], ['发布者', Store.ownerLabel(item)]]
        : [['成色', (item.tags || []).join(' / ')], ['位置', item.place], ['价格', '¥' + item.price], ['发布者', Store.ownerLabel(item)]];

    var asideValue = type === 'lost' ? item.reward + ' <small>积分悬赏</small>'
      : type === 'errand' ? '+' + item.reward + ' <small>积分酬劳</small>'
        : '¥' + item.price + ' <small>可积分抵扣</small>';

    host.innerHTML =
      '<div class="detail-head">' +
        '<nav class="breadcrumb" aria-label="面包屑"><a href="index.html">首页</a><span>/</span>' +
          '<a href="' + (type === 'lost' ? 'lost.html' : type === 'errand' ? 'errand.html' : 'idle.html') + '">' + typeName + '</a><span>/</span><em>详情</em></nav>' +
        '<div class="detail-heading"><span class="eyebrow">' + escape(label) + '</span>' +
          '<h1>' + escape(item.title) + '</h1>' +
          '<div class="detail-badges">' + UI.statusBadge(item.status) +
            (item.tags || []).map(function (t) { return '<span class="mini-tag">#' + escape(t) + '</span>'; }).join('') + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="detail-grid">' +
        '<div class="detail-main">' +
          UI.media(item.image, item.title, 'media--detail') +
          '<section class="detail-section"><h2>关于这件事</h2><p class="detail-desc">' + escape(item.desc) + '</p></section>' +
          '<section class="detail-section"><h2>关键信息</h2><div class="fact-grid">' +
            meta.map(function (m) { return '<div><span>' + m[0] + '</span><strong>' + escape(String(m[1])) + '</strong></div>'; }).join('') +
          '</div></section>' +
          (item.question ? '<section class="detail-section note-section"><h2>认领提示</h2><p>发布者留了一道小问题，答对才算是真正的主人：</p><blockquote>' + escape(item.question) + '</blockquote></section>' : '') +
          (item.claimPhoto ? '<section class="detail-section"><h2>认领凭证</h2>' + UI.media(item.claimPhoto, '认领凭证照片', 'media--detail') + '</section>' : '') +
          '<section class="detail-section" id="detail-messages" aria-label="留言互动">' +
            '<div class="section-head"><div><h2>留言互动</h2><p>向发布者提问，或回复其他同学的留言。</p></div>' +
              '<button type="button" class="btn btn--ghost btn--sm" data-act="message" aria-label="写一条留言">写留言</button></div>' +
            '<div class="detail-msg-list" id="detail-message-list" aria-live="polite">正在加载留言…</div>' +
          '</section>' +
        '</div>' +
        '<aside class="detail-aside">' +
          '<div class="aside-card">' +
            '<span class="eyebrow">' + typeName + '</span>' +
            '<div class="aside-value">' + asideValue + '</div>' +
            (type === 'errand' ? '<div class="aside-countdown countdown' + (UI.timeLeft(item.deadline).urgent ? ' is-urgent' : '') + '" data-deadline="' + escape(item.deadline) + '">' + UI.timeLeft(item.deadline).text + '</div>' : '') +
            (type === 'idle' ? '<p class="aside-note">可用 <b>' + pointsFor(item) + '</b> 积分抵扣 ¥' + pointsToYuan(pointsFor(item)) + '，剩余 ¥' + cashLeft(item) + ' 线下结清。</p>' : '') +
            '<div class="aside-actions" id="detail-actions"></div>' +
          '</div>' +
          '<div class="aside-card aside-card--plain">' +
            '<h3>校园小贴士</h3>' +
            '<p>见面交易请选择图书馆、食堂等明亮公共场所；认领时描述细节，是对拾获者最好的回应。</p>' +
          '</div>' +
        '</aside>' +
      '</div>' +
      '<section class="related-section"><div class="section-head"><span class="eyebrow">MORE FROM CAMPUS</span><h2>校园里还有这些</h2></div>' +
        '<div class="related-grid" id="related-grid"></div></section>';

    renderActions(type, item);
    timers.push(global.setInterval(refreshCountdowns, 1000));

    var msgHost = byId('detail-messages');
    if (msgHost) {
      msgHost.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-act="message"], [data-msg-reply]');
        if (!btn) return;
        var reply = btn.hasAttribute('data-msg-reply')
          ? { parentId: btn.getAttribute('data-msg-reply'), replyToName: btn.getAttribute('data-reply-to') || '同学' }
          : null;
        if (!Store.requireAuth(reply ? '回复留言' : '发表留言')) return;
        openMessage(item, reply);
      });
    }
    loadDetailMessages(item);

    var related = Store.getList(type).filter(function (x) { return x.id !== item.id; }).slice(0, 3);
    var relatedHost = byId('related-grid');
    if (relatedHost) relatedHost.innerHTML = related.map(CARD_RENDER[type]).join('');
    observeReveals();
  }

  function renderActions(type, item) {
    var host = byId('detail-actions');
    if (!host) return;
    var u = user();
    var html = '';
    if (type === 'lost') {
      if (item.status === '待认领') {
        html += '<button class="btn btn--primary btn--full" data-act="claim">我要认领</button>';
      } else if (item.status === '认领中' && (item.claimedById === (u && u.id) || item.ownerId === (u && u.id) || item.owner === (u && u.username))) {
        html += '<button class="btn btn--primary btn--full" data-act="return">确认已归还</button>';
      }
      html += '<button class="btn btn--ghost btn--full" data-act="contact">联系发布者</button>';
    } else if (type === 'errand') {
      if (item.status === '待接单') {
        html += '<button class="btn btn--primary btn--full" data-act="accept">接下这单</button>';
        if (item.ownerId === (u && u.id) || item.owner === (u && u.username)) html += '<button class="btn btn--ghost btn--full" data-act="cancel">取消任务</button>';
      } else if (item.status === '进行中' && (item.acceptedById === (u && u.id) || item.ownerId === (u && u.id) || item.owner === (u && u.username))) {
        html += '<button class="btn btn--primary btn--full" data-act="finish">标记完成</button>';
      }
      if (item.acceptedBy) html += '<p class="aside-note">接单者：' + escape(item.acceptedBy) + '</p>';
      html += '<button class="btn btn--ghost btn--full" data-act="contact">联系发布者</button>';
    } else {
      if (item.status === '在售') {
        html += '<button class="btn btn--primary btn--full" data-act="buy">积分抵扣购买</button>';
      }
      html += '<button class="btn btn--ghost btn--full" data-act="favorite">' + (Store.isFavorite(item.id) ? '取消收藏' : '收藏这件旧物') + '</button>';
      html += '<button class="btn btn--ghost btn--full" data-act="message">留言询价</button>';
      if (item.ownerId === (u && u.id) || item.owner === (u && u.username)) {
        html += '<button class="btn btn--quiet btn--full" data-act="shelf">' + (item.status === '已下架' ? '重新上架' : '下架物品') + '</button>';
      }
    }
    // 发布者本人（含匿名发布者）可编辑已发布内容的文字 / 价格或悬赏 / 匿名设置
    if (u && (item.ownerId === u.id || item.owner === u.username)) {
      html += '<button class="btn btn--ghost btn--full" data-act="edit">编辑内容</button>';
    }
    // 终态条目参与者可评价对方；已评价则展示自己的评分
    var rateCtx = ratingContext(type, item);
    if (rateCtx) {
      if (item.myRating && item.myRating.score) {
        html += '<button type="button" class="btn btn--quiet btn--full" disabled>已评价（' + escape(item.myRating.score) + ' 星）</button>';
        if (item.myRating.comment) html += '<p class="aside-note">我的评语：' + escape(item.myRating.comment) + '</p>';
      } else {
        html += '<button class="btn btn--primary btn--full" data-act="rate" aria-label="评价 ' + escape(rateCtx.targetName) + '">评价对方</button>';
      }
    }
    if (!u) html += '<p class="aside-note">登录后可认领、接单、收藏与购买。</p>';
    host.innerHTML = html;

    host.onclick = function (e) {
      var btn = e.target.closest('[data-act]');
      if (!btn) return;
      var act = btn.getAttribute('data-act');
      if (act !== 'contact' && !Store.requireAuth('完成这个操作')) return;
      switch (act) {
        case 'claim': claimLost(item); break;
        case 'return': confirmReturn(item); break;
        case 'accept': acceptErrand(item); break;
        case 'finish': finishErrand(item); break;
        case 'cancel': cancelErrand(item); break;
        case 'buy': buyIdle(item); break;
        case 'favorite': toggleDetailFavorite(item); break;
        case 'message': openMessage(item); break;
        case 'contact': contactOwner(item); break;
        case 'shelf': toggleShelf(item); break;
        case 'edit': openEditItem(type, item); break;
        case 'rate': openRating(item, ratingContext(type, item)); break;
      }
    };
  }

  var TERMINAL_STATUS = { lost: '已归还', errand: '已完成', idle: '已售' };
  /** 终态条目且当前登录用户是参与者时，返回可评价对象信息 */
  function ratingContext(type, item) {
    var u = user();
    if (!u || item.status !== TERMINAL_STATUS[type]) return null;
    var owner = (item.ownerId && String(item.ownerId) === String(u.id)) || item.owner === u.username;
    var otherId = type === 'lost' ? item.claimedById : (type === 'errand' ? item.acceptedById : item.buyerId);
    var other = otherId && String(otherId) === String(u.id);
    if (!owner && !other) return null;
    var targetName = owner
      ? (type === 'lost' ? (item.claimedBy || '认领者') : type === 'errand' ? (item.acceptedBy || '接单者') : (item.buyer || '买家'))
      : (Store.ownerLabel(item) || '发布者');
    return { targetName: targetName };
  }

  /** 渲染条目留言串（支持父子回复与「回复 XXX：」前缀） */
  function loadDetailMessages(item) {
    var host = byId('detail-message-list');
    if (!host) return;
    function render(list) {
      if (!list.length) { host.innerHTML = '<p class="aside-note">还没有留言，来问第一个问题吧。</p>'; return; }
      var rows = list.slice().sort(function (a, b) {
        return new Date(a.createdAt || a.date || 0).getTime() - new Date(b.createdAt || b.date || 0).getTime();
      });
      host.innerHTML = rows.map(function (m) {
        var replyTo = m.replyToName || m.parentSenderName || '';
        var isReply = !!(m.parentId || replyTo);
        var sender = m.senderName || m.from || '同学';
        if (item.anonymous && item.ownerId && m.senderId && String(m.senderId) === String(item.ownerId)) sender = '匿名同学';
        var text = String(m.text || m.body || '');
        var rawPrefix = (m.senderName || m.from || '') + '：';
        var prefix = sender + '：';
        if (rawPrefix.length > 1 && text.indexOf(rawPrefix) === 0) text = text.slice(rawPrefix.length);
        else if (text.indexOf(prefix) === 0) text = text.slice(prefix.length);
        else if (!m.text && m.body) text = text.replace(/^[^：]{1,20}：/, '');
        return '<article class="detail-msg' + (isReply ? ' is-reply' : '') + '" data-msg-id="' + escape(m.id) + '">' +
          '<div class="detail-msg-head"><strong>' + escape(sender) + '</strong>' +
            (isReply ? '<span class="detail-msg-replyto">回复 ' + escape(replyTo || '同学') + '：</span>' : '') +
            '<time>' + UI.formatDate(m.createdAt || m.date) + '</time></div>' +
          '<p>' + escape(text) + '</p>' +
          '<button type="button" class="btn btn--ghost btn--sm" data-msg-reply="' + escape(m.id) + '" data-reply-to="' + escape(sender) + '" aria-label="回复 ' + escape(sender) + '">回复</button>' +
        '</article>';
      }).join('');
    }
    // 等待在线探测完成再决定走接口还是本地缓存，避免首屏 detect 未结束误判离线
    Store.ensureReady().then(function (online) {
      if (online && global.CampusAPI && global.CampusAPI.get) {
        global.CampusAPI.get('/api/messages?itemId=' + encodeURIComponent(item.id)).then(function (res) {
          var list = (res.ok && res.data && (res.data.messages || res.data.items)) || [];
          list = list.filter(function (m) { return !m.itemId || String(m.itemId) === String(item.id); });
          // 合并本地刚发出的留言 / 回复（仅当后端未返回，按内容去重避免同一条展示两次）
          function msgKey(m) {
            var t = String(m.text || m.body || '');
            if (!m.text) {
              var rawPrefix = (m.senderName || m.from || '') + '：';
              if (rawPrefix.length > 1 && t.indexOf(rawPrefix) === 0) t = t.slice(rawPrefix.length);
              else t = t.replace(/^[^：]{1,20}：/, '');
            }
            return [m.senderName || m.from || '', t, String(m.parentId || '')].join('|');
          }
          var keys = {};
          list.forEach(function (m) { keys[msgKey(m)] = true; });
          Store.itemMessages(item.id).forEach(function (local) {
            var k = msgKey(local);
            if (!keys[k]) { keys[k] = true; list.push(local); }
          });
          render(list);
        });
      } else {
        render(Store.itemMessages(item.id));
      }
    });
  }

  /** 终态条目信用评价弹窗（1–5 星 + 评语 ≤200 字） */
  function openRating(item, ctx) {
    var starsHtml = '';
    for (var i = 1; i <= 5; i += 1) {
      starsHtml += '<label class="star-option" title="' + i + ' 星">' +
        '<input type="radio" name="score" value="' + i + '"' + (i === 5 ? ' checked' : '') + '>' +
        '<span aria-hidden="true">★</span><span class="sr-only">' + i + ' 星</span></label>';
    }
    UI.openModal({
      title: '评价 ' + ((ctx && ctx.targetName) || '对方'),
      subtitle: '你的信用评价会帮助更多同学放心交易。',
      eyebrow: 'CREDIT REVIEW',
      confirmText: '提交评价',
      body: '<form id="form-rating" class="form-stack" novalidate>' +
        '<div class="field"><span>评分（1–5 星）</span><div class="star-picker" role="radiogroup" aria-label="评分，1 到 5 星">' + starsHtml + '</div></div>' +
        '<label class="field"><span>评语（可选，最多 200 字）</span><textarea name="comment" rows="3" maxlength="200" placeholder="守时、沟通顺畅、物品与描述一致…"></textarea></label>' +
        '<p class="field-error form-error" id="rating-error" aria-live="polite"></p></form>',
      onConfirm: function (root) {
        var form = qs('#form-rating', root);
        var score = Number(val(form, 'score'));
        if (!isFinite(score) || score < 1 || score > 5) {
          qs('#rating-error', root).textContent = '请选择 1–5 星评分';
          return false;
        }
        return Store.rateItem(item.id, score, val(form, 'comment')).then(function (res) {
          if (!res.ok) { UI.toast(res.message || '评价提交失败', 'error'); return false; }
          UI.toast('评价已提交，感谢你的反馈');
          global.setTimeout(function () { global.location.reload(); }, 450);
          return true;
        });
      }
    });
  }

  /** 发布者编辑已发布内容：标题 / 描述 / 地点 / 价格或悬赏 / 匿名开关 */
  function openEditItem(type, item) {
    var isIdle = type === 'idle';
    // 悬赏 / 酬劳仅在「待认领 / 待接单」时可调，其余状态锁定（旧离线条目缺 status 视为仍待认领 / 待接单）
    var rewardLocked = false;
    if (!isIdle) {
      var openStatus = type === 'lost' ? '待认领' : '待接单';
      rewardLocked = !!item.status && item.status !== openStatus;
    }
    var rewardLabel = type === 'lost' ? '悬赏积分' : '酬劳积分';
    var rewardMin = type === 'lost' ? 0 : 10;
    var rewardMax = type === 'lost' ? 1000 : 500;

    var valueFields = '';
    if (isIdle) {
      valueFields +=
        '<label class="field"><span>价格（元，1–5000）</span>' +
          '<input name="price" type="number" min="1" max="5000" step="1" value="' + escape(item.price == null ? '' : item.price) + '">' +
        '</label>';
    } else {
      valueFields +=
        '<label class="field"><span>' + rewardLabel + '（' + rewardMin + '–' + rewardMax + '）</span>' +
          '<input name="reward" type="number" min="' + rewardMin + '" max="' + rewardMax + '" step="1" value="' + escape(item.reward == null ? 0 : item.reward) + '"' +
          (rewardLocked ? ' disabled' : '') + '>' +
        '</label>';
      if (rewardLocked) {
        valueFields += '<p class="field-note">当前状态不可修改悬赏 / 酬劳，仅可改文字与匿名设置</p>';
      }
    }

    var statusNote = '当前状态：' + (item.status || '—') + '。';
    if (isIdle) statusNote += '价格调整后前台展示与积分抵扣会同步更新。';
    else if (rewardLocked) statusNote += '当前状态不可修改悬赏 / 酬劳，仅可改文字与匿名设置。';
    else statusNote += rewardLabel + '调整会同步托管积分。';

    UI.openModal({
      title: '编辑已发布内容',
      subtitle: '保存后会立即同步到前台展示。',
      eyebrow: 'EDIT POST',
      confirmText: '保存修改',
      wide: true,
      body:
        '<form id="form-edit" class="form-grid" novalidate>' +
          '<label class="field field--wide"><span>标题</span><input name="title" maxlength="60" value="' + escape(item.title || '') + '"></label>' +
          '<label class="field field--wide"><span>详细描述</span><textarea name="desc" rows="4" maxlength="800">' + escape(item.desc || '') + '</textarea></label>' +
          '<label class="field"><span>地点</span><input name="place" maxlength="60" value="' + escape(item.place || '') + '"></label>' +
          valueFields +
          '<div class="field field--wide"><span>照片（可选，拍照 / 上传会替换当前配图）</span>' + UI.imagePicker({ name: 'image', value: item.image }) + '</div>' +
          '<label class="field field--wide"><label class="check-line"><input type="checkbox" name="anonymous"' + (item.anonymous ? ' checked' : '') + '><span>匿名发布（前台不显示真实姓名，管理员后台仍可查看真实发布者）</span></label></label>' +
          '<p class="field-note">' + escape(statusNote) + '</p>' +
        '</form>',
      onConfirm: function (root) {
        var form = qs('#form-edit', root);
        clearErrors(form);
        var title = val(form, 'title');
        var desc = val(form, 'desc');
        var place = val(form, 'place');
        var ok = true;
        if (title.length < 2) { setError(form, 'title', '标题至少需要 2 个字符'); ok = false; }
        if (desc.length < 5) { setError(form, 'desc', '描述至少需要 5 个字符'); ok = false; }
        if (!ok) { UI.toast('请把必填项补充完整', 'warn'); return false; }
        var image = pickedImage(root, 'image');
        if (imageUploadFailed(image)) return false;

        var patch = {
          title: title,
          desc: desc,
          place: place,
          anonymous: !!(form.elements.anonymous && form.elements.anonymous.checked)
        };
        // 仅当照片确实更换时才提交，避免重发已有的 /uploads/ 路径或旧 dataURL
        if (image && image !== UI.assetUrl(item.image || '')) patch.image = image;
        if (isIdle) {
          var price = Number(val(form, 'price'));
          if (!isFinite(price) || Math.floor(price) !== price || price < 1 || price > 5000) {
            setError(form, 'price', '价格需为 1–5000 元的整数');
            UI.toast('价格需为 1–5000 元的整数', 'warn');
            return false;
          }
          patch.price = price;
        } else if (!rewardLocked) {
          var reward = Number(val(form, 'reward'));
          if (!isFinite(reward) || Math.floor(reward) !== reward || reward < rewardMin || reward > rewardMax) {
            setError(form, 'reward', rewardLabel + '需为 ' + rewardMin + '–' + rewardMax + ' 的整数');
            UI.toast(rewardLabel + '需为 ' + rewardMin + '–' + rewardMax + ' 的整数', 'warn');
            return false;
          }
          patch.reward = reward;
        }
        // 返回 Promise：保存失败保留弹窗并提示，成功则关闭弹窗后刷新页面
        return Store.editItem(type, item.id, patch).then(function (res) {
          if (!res.ok) {
            UI.toast(res.message || '保存失败', 'error');
            return false;
          }
          UI.toast(res.message || '已保存');
          global.setTimeout(function () { global.location.reload(); }, 450);
          return true;
        });
      }
    });
  }

  function contactOwner(item) {
    var ownerName = Store.ownerLabel(item) || '发布者';
    UI.openModal({
      title: '联系 ' + escape(ownerName),
      subtitle: '请说明你是从「校园生活志」看到的，礼貌沟通更容易成功。',
      confirmText: '知道了',
      body: '<div class="contact-box"><p><span>发布者</span><b>' + escape(ownerName) + '</b></p>' +
        '<p><span>物品 / 任务</span><b>' + escape(item.title) + '</b></p>' +
        '<p><span>地点</span><b>' + escape(item.place || '校园内') + '</b></p>' +
        '<p class="contact-hint">建议约在图书馆一楼大厅、食堂门口等人多明亮的地方见面。</p></div>'
    });
  }

  function claimLost(item) {
    UI.openModal({
      title: '认领 · ' + escape(item.title),
      subtitle: '先回答发布者的问题，证明你认得出它。',
      confirmText: '提交认领',
      body: '<form id="form-claim" class="form-stack" novalidate>' +
        '<div class="question-box"><span class="eyebrow">VERIFY</span><p>' + escape(item.question) + '</p></div>' +
        '<label class="field"><span>你的回答</span><input name="answer" placeholder="请准确描述细节"></label>' +
        '<label class="field"><span>联系方式</span><input name="contact" placeholder="手机号 / 微信号，便于联系"></label>' +
        '<div class="field"><span>认领凭证照片（可选）</span>' + UI.imagePicker({ name: 'claimPhoto' }) + '</div>' +
        '<p class="field-error form-error" id="claim-error" aria-live="polite"></p></form>',
      onConfirm: function (root) {
        var form = qs('#form-claim', root);
        if (!requireFields(form, ['answer', 'contact'])) return false;
        var answer = val(form, 'answer').toLowerCase();
        var expected = String(item.answer || '').toLowerCase();
        if (answer.indexOf(expected) === -1 && expected.indexOf(answer) === -1) {
          qs('#claim-error', root).textContent = '细节似乎不太对，再想想？';
          return false;
        }
        if (Store.isOnline()) {
          Store.action('lost', item.id, 'claim', { answer: val(form, 'answer') }).then(function (res) {
            if (!res.ok) { UI.toast(res.message || '认领失败，请稍后重试', 'error'); return; }
            UI.toast('认领申请已提交，等待确认归还');
            global.setTimeout(function () { global.location.reload(); }, 600);
          });
          return true;
        }
        var u = user();
        Store.updateItem('lost', item.id, {
          status: '认领中', claimedBy: u.username, claimedById: u.id, claimContact: val(form, 'contact'),
          claimPhoto: UI.pickerValue(root, 'claimPhoto')
        });
        UI.toast('认领申请已提交，等待确认归还');
        global.setTimeout(function () { global.location.reload(); }, 600);
        return true;
      }
    });
  }

  function confirmReturn(item) {
    UI.confirm({
      title: '确认物归原主',
      message: '确认后状态变为「已归还」，' + (item.reward || 0) + ' 积分悬赏将发放给认领者。',
      confirmText: '确认归还',
      onConfirm: function () {
        if (Store.isOnline()) {
          Store.action('lost', item.id, 'return').then(function (res) {
            if (!res.ok) { UI.toast(res.message || '操作失败，请稍后重试', 'error'); return; }
            UI.toast('已归还，悬赏积分已发放');
            global.setTimeout(function () { global.location.reload(); }, 600);
          });
          return;
        }
        var held = item.escrow == null ? (item.reward || 0) : item.escrow;
        Store.updateItem('lost', item.id, { status: '已归还', returnedAt: new Date().toISOString(), escrow: 0 });
        if (item.claimedById && held > 0) {
          if (user() && item.claimedById === user().id) Store.addPoints(held, '悬赏入账 · ' + item.title, 'lost');
          else Store.creditUser(item.claimedById, held, '悬赏入账 · ' + item.title);
        }
        UI.toast('已归还，悬赏积分已发放');
        global.setTimeout(function () { global.location.reload(); }, 600);
      }
    });
  }

  function acceptErrand(item) {
    if (item.ownerId === user().id || item.owner === user().username) {
      UI.toast('这是你自己发布的任务，不能自己接单', 'warn'); return;
    }
    UI.confirm({
      title: '接下这单差事',
      message: '接单后任务变为「进行中」，完成后将获得 ' + item.reward + ' 积分。',
      confirmText: '接下任务',
      onConfirm: function () {
        if (Store.isOnline()) {
          Store.action('errand', item.id, 'accept').then(function (res) {
            if (!res.ok) { UI.toast(res.message || '接单失败，请稍后重试', 'error'); return; }
            UI.toast('已接单，记得按时完成');
            global.setTimeout(function () { global.location.reload(); }, 600);
          });
          return;
        }
        Store.updateItem('errand', item.id, { status: '进行中', acceptedBy: user().username, acceptedById: user().id });
        UI.toast('已接单，记得按时完成');
        global.setTimeout(function () { global.location.reload(); }, 600);
      }
    });
  }

  function finishErrand(item) {
    UI.confirm({
      title: '任务完成了吗？',
      message: '确认后任务变为「已完成」，' + item.reward + ' 积分将结算给接单者。',
      confirmText: '确认完成',
      onConfirm: function () {
        if (Store.isOnline()) {
          Store.action('errand', item.id, 'complete').then(function (res) {
            if (!res.ok) { UI.toast(res.message || '操作失败，请稍后重试', 'error'); return; }
            UI.toast('积分已结算，校园因你更便利');
            global.setTimeout(function () { global.location.reload(); }, 600);
          });
          return;
        }
        var held = item.escrow == null ? (item.reward || 0) : item.escrow;
        Store.updateItem('errand', item.id, { status: '已完成', finishedAt: new Date().toISOString(), escrow: 0 });
        var targetId = item.acceptedById || item.ownerId;
        var target = Store.userById(targetId);
        if (target && held > 0) {
          if (user() && target.id === user().id) Store.addPoints(held, '完成跑腿 · ' + item.title, 'errand');
          else Store.creditUser(target.id, held, '完成跑腿 · ' + item.title);
        }
        UI.toast('积分已结算，校园因你更便利');
        global.setTimeout(function () { global.location.reload(); }, 600);
      }
    });
  }

  function cancelErrand(item) {
    UI.confirm({
      title: '取消这个任务',
      message: '取消后任务不再接受接单。', confirmText: '确认取消',
      onConfirm: function () {
        if (Store.isOnline()) {
          Store.action('errand', item.id, 'cancel').then(function (res) {
            if (!res.ok) { UI.toast(res.message || '取消失败，请稍后重试', 'error'); return; }
            UI.toast('任务已取消');
            global.setTimeout(function () { global.location.reload(); }, 600);
          });
          return;
        }
        var held = item.escrow == null ? (item.reward || 0) : item.escrow;
        Store.updateItem('errand', item.id, { status: '已取消', escrow: 0, refundedAt: new Date().toISOString() });
        if (held > 0 && item.ownerId) {
          if (user() && item.ownerId === user().id) Store.addPoints(held, '任务取消退回 · ' + item.title, 'refund');
          else Store.creditUser(item.ownerId, held, '任务取消退回 · ' + item.title);
        }
        UI.toast(held > 0 ? '任务已取消，托管报酬 ' + held + ' 积分已退回' : '任务已取消');
        global.setTimeout(function () { global.location.reload(); }, 600);
      }
    });
  }

  function buyIdle(item) {
    if (item.ownerId === user().id || item.owner === user().username) {
      UI.toast('这是你自己的物品，无法购买', 'warn'); return;
    }
    if (item.status !== '在售') { UI.toast('这件物品已经不能购买了', 'warn'); return; }
    var usePoints = pointsFor(item);
    var u = user();
    if (u.points < usePoints) {
      UI.toast('积分不足：本次抵扣需 ' + usePoints + ' 积分，当前 ' + u.points + '，还差 ' + (usePoints - u.points) + '。去做几单跑腿赚积分吧', 'warn');
      return;
    }
    UI.confirm({
      title: '确认带回这件旧物',
      message: '将使用 ' + usePoints + ' 积分抵扣 ¥' + pointsToYuan(usePoints) + '（抵扣积分同额转给卖家），剩余 ¥' + cashLeft(item) + ' 线下结清。当前积分 ' + u.points + '。',
      confirmText: '确认购买',
      onConfirm: function () {
        if (Store.isOnline()) {
          Store.action('idle', item.id, 'buy', { usePoints: usePoints }).then(function (res) {
            if (!res.ok) { UI.toast(res.message || '购买失败，请稍后重试', 'error'); return; }
            UI.toast('交易达成，旧物有了新的故事');
            global.setTimeout(function () { global.location.reload(); }, 600);
          });
          return;
        }
        if (!Store.spendPoints(usePoints, '闲置抵扣 · ' + item.title, 'idle')) {
          UI.toast('积分不足，去做几单跑腿赚积分吧', 'warn'); return false;
        }
        Store.updateItem('idle', item.id, { status: '已售', buyer: user().username, buyerId: user().id, pointsUsed: usePoints, cashDue: cashLeft(item) });
        Store.creditUser(item.ownerId, usePoints, '旧物售出 · ' + item.title);
        UI.toast('交易达成，旧物有了新的故事');
        global.setTimeout(function () { global.location.reload(); }, 600);
      }
    });
  }

  function toggleDetailFavorite(item) {
    var next = !Store.isFavorite(item.id);
    Store.setFavorite(item.id, next).then(function (res) {
      if (!res.ok) { UI.toast(res.message || '操作失败，请稍后重试', 'error'); return; }
      UI.toast(next ? '已放进我的收藏' : '已取消收藏');
      global.setTimeout(function () { global.location.reload(); }, 350);
    });
  }

  function openMessage(item, reply) {
    var isReply = !!reply;
    UI.openModal({
      title: isReply ? '回复 ' + (reply.replyToName || '同学') : '给发布者留言',
      subtitle: isReply ? '你的回复会与原留言串在一起展示。' : '问问成色、问问故事，都可以在这里说。',
      eyebrow: 'MESSAGE',
      confirmText: isReply ? '发送回复' : '发送留言',
      body: '<form id="form-message" class="form-stack" novalidate>' +
        (isReply ? '<p class="field-note">正在回复 <b>' + escape(reply.replyToName || '同学') + '</b> 的留言</p>' : '') +
        '<label class="field"><span>' + (isReply ? '你的回复' : '你的留言') + '</span><textarea name="text" rows="4" placeholder="你好，这件物品还在吗？能否周末在图书馆看看？"></textarea></label>' +
        '<p class="field-error form-error" id="message-error" aria-live="polite"></p></form>',
      onConfirm: function (root) {
        var form = qs('#form-message', root);
        if (!requireFields(form, ['text'])) return false;
        return Store.leaveMessage(item, val(form, 'text'), isReply ? reply.parentId : undefined, isReply ? reply.replyToName : undefined).then(function (res) {
          if (!res.ok) { UI.toast(res.message || '留言发送失败', 'error'); return false; }
          UI.toast(isReply ? '回复已送达' : '留言已送达发布者');
          global.setTimeout(function () { global.location.reload(); }, 450);
          return true;
        });
      }
    });
  }

  function toggleShelf(item) {
    if (Store.isOnline()) {
      var act = item.status === '已下架' ? 'on' : 'off';
      Store.action('idle', item.id, act).then(function (res) {
        if (!res.ok) { UI.toast(res.message || '操作失败，请稍后重试', 'error'); return; }
        UI.toast(act === 'on' ? '已重新上架' : '已下架');
        global.setTimeout(function () { global.location.reload(); }, 450);
      });
      return;
    }
    var next = item.status === '已下架' ? '在售' : '已下架';
    Store.updateItem('idle', item.id, { status: next });
    UI.toast(next === '在售' ? '已重新上架' : '已下架');
    global.setTimeout(function () { global.location.reload(); }, 450);
  }

  /* ===================================================================== */
  /* 登录 / 注册                                                           */
  /* ===================================================================== */
  function initLoginPage() {
    var tabs = qsa('[data-auth-tab]');
    var forms = { login: byId('form-login'), register: byId('form-register') };
    function switchTab(name) {
      tabs.forEach(function (t) {
        var on = t.getAttribute('data-auth-tab') === name;
        t.classList.toggle('is-active', on);
        t.setAttribute('aria-selected', String(on));
      });
      Object.keys(forms).forEach(function (k) {
        if (forms[k]) forms[k].hidden = k !== name;
      });
    }
    tabs.forEach(function (t) {
      t.addEventListener('click', function () { switchTab(t.getAttribute('data-auth-tab')); });
    });

    function goBack() {
      var redirect = new URLSearchParams(global.location.search).get('redirect');
      global.location.href = redirect && redirect.indexOf('login.html') === -1 ? redirect : 'index.html';
    }

    if (forms.login) {
      forms.login.addEventListener('submit', function (e) {
        e.preventDefault();
        if (!requireFields(forms.login, ['username', 'password'])) return;
        var btn = forms.login.querySelector('button[type="submit"]');
        if (btn) btn.disabled = true;
        Store.login(val(forms.login, 'username'), val(forms.login, 'password')).then(function (res) {
          if (btn) btn.disabled = false;
          if (!res.ok) { setError(forms.login, 'password', res.message); UI.toast(res.message, 'error'); return; }
          UI.toast('欢迎回来，' + res.user.username);
          UI.renderHeader('home');
          // 管理员 / 超级管理员登录后直接进入管理后台（仅在线模式，后台依赖后端接口）
          if ((res.role === 'admin' || res.role === 'superadmin') && Store.isOnline()) {
            global.setTimeout(function () { global.location.href = 'admin.html'; }, 550);
            return;
          }
          global.setTimeout(goBack, 550);
        });
      });
    }
    if (forms.register) {
      forms.register.addEventListener('submit', function (e) {
        e.preventDefault();
        if (!requireFields(forms.register, ['username', 'studentId', 'confirmId'])) return;
        var sid = val(forms.register, 'studentId');
        if (!/^\d{11}$/.test(sid)) { setError(forms.register, 'studentId', '学号 / 工号应为 11 位数字'); return; }
        if (val(forms.register, 'confirmId') !== sid) { setError(forms.register, 'confirmId', '两次输入的学号 / 工号不一致'); return; }
        var btn = forms.register.querySelector('button[type="submit"]');
        if (btn) btn.disabled = true;
        Store.register({ username: val(forms.register, 'username'), studentId: sid }).then(function (res) {
          if (btn) btn.disabled = false;
          if (!res.ok) {
            // 未在注册名单 / 姓名与学号不匹配：把原因直接标在学号 / 工号输入框下方
            clearErrors(forms.register);
            setError(forms.register, 'studentId', res.message || '注册失败，请稍后重试');
            UI.toast(res.message || '注册失败，请稍后重试', 'error');
            return;
          }
          UI.toast('注册成功，赠送 ' + (PRICING.SIGNUP_BONUS || 70) + ' 积分');
          UI.renderHeader('home');
          global.setTimeout(goBack, 650);
        });
      });
    }
  }

  /* ===================================================================== */
  /* 个人中心                                                              */
  /* ===================================================================== */
  /** 兼容 v8 信用对象 {avgScore,count,level} 与旧版数值信用 */
  function creditInfo(u) {
    var c = u && u.credit;
    if (c && typeof c === 'object') {
      var avg = (c.avgScore === null || c.avgScore === undefined || c.avgScore === '') ? null : Number(c.avgScore);
      return {
        avg: (avg !== null && !isNaN(avg)) ? avg : null,
        count: Number(c.count) || 0,
        level: c.level || '暂无评价'
      };
    }
    var num = Number(c);
    return { avg: (!isNaN(num) && num > 0) ? num : null, count: 0, level: '暂无评价' };
  }

  function initProfilePage() {
    var u = user();
    if (!u) { Store.requireAuth('查看个人中心', 'profile.html'); return; }
    byId('profile-name').textContent = u.username;
    byId('profile-avatar').textContent = u.username.slice(0, 1);
    // 学生显示「学号」，校园员工 / 职能部门显示「工号」，并带上具体身份（如 快递员 / 辅导员）
    byId('profile-id').textContent = (u.identity === 'student' || !u.identity ? '学号 ' : '工号 ') +
      u.studentId + (u.identityLabel ? ' · ' + u.identityLabel : '') + ' · 加入于 ' + u.joined;
    byId('profile-points').textContent = u.points.toLocaleString('zh-CN');
    var info = creditInfo(u);
    byId('profile-stars').innerHTML = UI.stars(info.avg || 0);
    byId('profile-credit').textContent = info.avg === null ? '暂无' : info.avg.toFixed(1);
    var creditText = byId('profile-credit').parentNode;
    var creditLevelEl = byId('profile-credit-level');
    if (!creditLevelEl && creditText) {
      creditLevelEl = doc.createElement('span');
      creditLevelEl.id = 'profile-credit-level';
      creditLevelEl.className = 'credit-level';
      creditText.appendChild(creditLevelEl);
    }
    if (creditLevelEl) creditLevelEl.textContent = ' · ' + info.level + (info.count ? '（' + info.count + ' 条）' : '');

    var creditData = null;
    var creditLoading = false;
    function applyCredit(credit) {
      if (!credit) return;
      info = creditInfo({ credit: credit });
      byId('profile-stars').innerHTML = UI.stars(info.avg || 0);
      byId('profile-credit').textContent = info.avg === null ? '暂无' : info.avg.toFixed(1);
      if (creditLevelEl) creditLevelEl.textContent = ' · ' + info.level + (info.count ? '（' + info.count + ' 条）' : '');
    }
    function loadCredit() {
      if (creditData || creditLoading) return;
      if (!Store.isOnline() || !(global.CampusAPI && global.CampusAPI.getToken && global.CampusAPI.getToken())) return;
      creditLoading = true;
      global.CampusAPI.get('/api/ratings?userId=' + encodeURIComponent(u.id)).then(function (res) {
        creditLoading = false;
        if (!res.ok || !res.data) return;
        creditData = res.data;
        applyCredit(res.data.credit);
        if (currentTab === 'credit') select('credit');
      });
    }

    // 在线模式：显示角色徽标；管理员 / 超级管理员显示后台入口（管理后台需要后端签发的令牌，离线演示不显示）
    var roleEl = byId('profile-role');
    if (roleEl && u.role) { roleEl.textContent = Store.roleLabel() || u.role; roleEl.hidden = false; }
    var adminEntry = byId('admin-entry');
    var hasBackendToken = !!(global.CampusAPI && global.CampusAPI.getToken && global.CampusAPI.getToken());
    if (adminEntry && Store.isAdmin() && hasBackendToken) adminEntry.hidden = false;

    var published = [];
    ['lost', 'errand', 'idle'].forEach(function (type) {
      Store.getList(type).forEach(function (x) {
        if (x.ownerId === u.id || x.owner === u.username) published.push({ type: type, item: x });
      });
    });
    byId('count-publish').textContent = published.length;
    byId('count-fav').textContent = Store.favorites().length;
    byId('count-task').textContent = Store.getList('errand').filter(function (x) {
      return x.acceptedById === u.id || x.ownerId === u.id || x.owner === u.username;
    }).length;

    var tabHost = byId('profile-tabs');
    var listHost = byId('profile-list');
    var currentTab = 'publish';
    var views = {
      publish: function () {
        if (!published.length) return UI.emptyState('还没有发布过内容', '去失物招领、任务墙或闲置角写下第一条。');
        return published.map(function (r) { return profileRow(r.type, r.item, true); }).join('');
      },
      favorite: function () {
        var favs = Store.favorites().map(function (id) {
          var out = null;
          ['lost', 'errand', 'idle'].some(function (type) {
            var it = Store.getItem(type, id);
            if (it) { out = { type: type, item: it }; return true; }
            return false;
          });
          return out;
        }).filter(Boolean);
        if (!favs.length) return UI.emptyState('收藏夹还是空的', '去闲置角逛逛，点亮喜欢的心形。');
        return favs.map(function (r) { return profileRow(r.type, r.item, false); }).join('');
      },
      task: function () {
        var rows = [];
        Store.getList('errand').forEach(function (x) {
          if (x.acceptedById === u.id || x.ownerId === u.id || x.owner === u.username) rows.push({ type: 'errand', item: x });
        });
        Store.getList('lost').forEach(function (x) {
          if (x.claimedById === u.id) rows.push({ type: 'lost', item: x });
        });
        if (!rows.length) return UI.emptyState('还没有相关任务', '接一单跑腿，赚下第一笔积分。');
        return rows.map(function (r) { return profileRow(r.type, r.item, false); }).join('');
      },
      ledger: function () {
        var rows = Store.ledger();
        if (!rows.length) return UI.emptyState('还没有积分流水', '发布、认领、接单都会记录在这里。');
        return '<div class="ledger-table"><div class="ledger-head"><span>日期</span><span>说明</span><span>变动</span><span>余额</span></div>' +
          rows.map(function (r) {
            var plus = r.delta > 0;
            return '<div class="ledger-row"><time>' + UI.formatDate(r.date) + '</time>' +
              '<span>' + escape(r.title) + '</span>' +
              '<b class="' + (plus ? 'is-plus' : 'is-minus') + '">' + (plus ? '+' : '') + r.delta + '</b>' +
              '<span class="balance">' + r.balance + '</span></div>';
          }).join('') + '</div>';
      },
      messages: function () {
        var list = Store.messages() || [];
        if (!list.length) return UI.emptyState('暂时没有新通知', '账号角色变更、反馈回复、留言回复等系统通知会出现在这里。');
        return '<div class="msg-list">' + list.map(function (m) {
          var unread = !m.read;
          var ctx = [];
          if (m.senderName || m.from) ctx.push('发送者：' + (m.senderName || m.from));
          if (m.replyToName || m.parentSenderName) ctx.push('回复：' + (m.replyToName || m.parentSenderName));
          return '<article class="msg-card' + (unread ? ' is-unread' : '') + '" data-msg-card="' + escape(m.id) + '">' +
            '<div class="msg-head"><strong>' + (unread ? '<span class="msg-dot" aria-hidden="true"></span>' : '') + escape(m.title || '系统通知') + '</strong>' +
              '<time>' + UI.formatDate(m.date || m.createdAt) + '</time></div>' +
            (ctx.length ? '<p class="msg-context">' + escape(ctx.join(' · ')) + '</p>' : '') +
            '<p>' + escape(m.body || m.text || '') + '</p>' +
            (unread
              ? '<button type="button" class="btn btn--ghost btn--sm msg-read-btn" data-msg-read="' + escape(m.id) + '">标为已读</button>'
              : '<span class="msg-read-tag">已读</span>') +
            '</article>';
        }).join('') + '</div>';
      },
      credit: function () {
        if (!Store.isOnline() || !(global.CampusAPI && global.CampusAPI.getToken && global.CampusAPI.getToken())) {
          return '<div class="credit-card"><div class="credit-summary"><span class="eyebrow">MY CREDIT / 我的信用</span>' +
            '<div class="credit-score">' + UI.stars(info.avg || 0) + '<b>' + (info.avg === null ? '暂无' : info.avg.toFixed(1)) + '</b>' +
            '<span>' + escape(info.level) + (info.count ? ' · 共 ' + info.count + ' 条评价' : '') + '</span></div>' +
            '<p>在线模式下可查看收到的真实信用评价；完成失物归还、跑腿任务或闲置交易后，参与者可互相评价。</p></div></div>';
        }
        if (!creditData) return '<div class="admin-loading">正在加载我的信用…</div>';
        var c = creditInfo({ credit: creditData.credit || u.credit });
        var list = creditData.ratings || [];
        var rows = list.length ? list.map(function (r) {
          return '<article class="msg-card rating-card">' +
            '<div class="msg-head"><strong>' + escape(r.fromName || '匿名同学') + '</strong>' +
              '<span class="rating-card-score">' + UI.stars(Number(r.score) || 0) + ' <b>' + Number(r.score || 0).toFixed(1) + '</b></span>' +
              '<time>' + UI.formatDate(r.createdAt) + '</time></div>' +
            '<p>' + escape(r.comment || '（未填写评语）') + '</p>' +
            '<span class="msg-read-tag">条目：' + escape(r.itemTitle || r.itemId || '—') + '</span>' +
          '</article>';
        }).join('') : '<div class="admin-empty">还没有收到评价，完成一次交易后邀请对方评价吧。</div>';
        return '<div class="credit-card"><div class="credit-summary"><span class="eyebrow">MY CREDIT / 我的信用</span>' +
          '<div class="credit-score">' + UI.stars(c.avg || 0) + '<b>' + (c.avg === null ? '暂无' : c.avg.toFixed(1)) + '</b>' +
          '<span>' + escape(c.level) + ' · 共 ' + c.count + ' 条评价</span></div>' +
          '<p>信用等级由收到的真实评价计算；匿名条目评价者在前台显示为「匿名同学」。</p></div>' +
          '<h3 class="credit-subtitle">收到的评价</h3><div class="msg-list">' + rows + '</div></div>';
      },
      security: function () {
        var renames = Store.renameRequests() || [];
        var pending = renames.filter(function (r) { return r.status === 'pending'; })[0];
        var historyHtml = '';
        if (renames.length) {
          historyHtml = '<div class="profile-form-head" style="margin-top:18px"><h3>我的改名申请</h3>' +
            '<p>审核结果会同时发送到「消息通知」；被拒绝后可修改姓名重新提交。</p></div>' +
            '<div class="msg-list">' + renames.map(function (r) {
              var cls = r.status === 'pending' ? 'is-pending' : (r.status === 'approved' ? 'is-approved' : 'is-rejected');
              return '<article class="msg-card rename-card">' +
                '<div class="msg-head"><strong>' + escape(r.oldName || '') + ' → ' + escape(r.newName || '') + '</strong>' +
                '<span class="rename-status ' + cls + '">' + escape(r.statusLabel || r.status) + '</span></div>' +
                '<p>申请时间：' + UI.formatDate(r.createdAt) + (r.reason ? ' · 理由：' + escape(r.reason) : '') + '</p>' +
                (r.reviewNote ? '<p>管理员备注：' + escape(r.reviewNote) + '</p>' : '') +
                (r.status === 'pending' ? '<p>等待管理员审核，通过后请使用新姓名登录。</p>' : '') +
                '</article>';
            }).join('') + '</div>';
        }
        return '<form id="form-rename" class="profile-form form-stack" novalidate>' +
            '<div class="profile-form-head"><h3>申请修改姓名</h3>' +
              '<p>当前姓名：' + escape(u.username) + '。改名需管理员审核，审核通过后才会生效（同步更新已发布内容与注册名单），通过后请使用新姓名登录。</p></div>' +
            '<label class="field"><span>新姓名（2–20 个字符）</span><input name="newName" maxlength="20" placeholder="输入新的姓名" autocomplete="off"></label>' +
            '<label class="field"><span>申请说明（可选，最多 60 字）</span><input name="reason" maxlength="60" placeholder="例如：登记姓名有误"></label>' +
            (pending ? '<p class="field-note">你有一条待审核的改名申请（' + escape(pending.oldName || '') + ' → ' + escape(pending.newName || '') + '），请等待管理员处理后再提交新申请。</p>' : '') +
            '<p class="form-error" id="rename-error" aria-live="polite"></p>' +
            '<button type="submit" class="btn btn--primary"' + (pending ? ' disabled' : '') + '>' + (pending ? '已有待审核申请' : '提交改名申请') + '</button>' +
          '</form>' + historyHtml +
          '<form id="form-password" class="profile-form form-stack" novalidate>' +
          '<div class="profile-form-head"><h3>修改密码</h3>' +
            '<p>密码默认与学号 / 工号相同，建议修改为只有自己知道的密码；如需更名请在上方提交申请，等待管理员审核通过。</p></div>' +
          '<label class="field"><span>当前密码</span><input name="oldPassword" type="password" autocomplete="current-password" maxlength="32" placeholder="输入当前密码"></label>' +
          '<label class="field"><span>新密码（6–32 位）</span><input name="newPassword" type="password" autocomplete="new-password" maxlength="32" placeholder="6–32 位新密码"></label>' +
          '<label class="field"><span>确认新密码</span><input name="confirmPassword" type="password" autocomplete="new-password" maxlength="32" placeholder="再次输入新密码"></label>' +
          '<p class="form-error" id="password-error" aria-live="polite"></p>' +
          '<button type="submit" class="btn btn--primary">保存新密码</button>' +
          '</form>';
      }
    };

    function select(name) {
      if (!views[name]) name = 'publish';
      currentTab = name;
      qsa('[data-profile-tab]', tabHost).forEach(function (b) {
        var on = b.getAttribute('data-profile-tab') === name;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-selected', String(on));
      });
      listHost.innerHTML = views[name]();
      if (name === 'credit') loadCredit();
    }
    tabHost.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-profile-tab]');
      if (btn) select(btn.getAttribute('data-profile-tab'));
    });

    // 消息通知：点击卡片或「标为已读」按钮 → 标记已读后保持当前 tab 重绘
    listHost.addEventListener('click', function (e) {
      var target = e.target.closest('[data-msg-read], [data-msg-card]');
      if (!target) return;
      var id = target.getAttribute('data-msg-read') || target.getAttribute('data-msg-card');
      if (!id) return;
      Store.markMessageRead(id).then(function () {
        if (currentTab === 'messages') select('messages');
      });
    });

    // 账号安全：修改密码 / 申请改名表单（事件委托挂在 listHost 上，切换 tab 后仍然有效）
    listHost.addEventListener('submit', function (e) {
      if (!e.target) return;
      if (e.target.id === 'form-password') {
        e.preventDefault();
        submitPasswordForm(e.target);
      } else if (e.target.id === 'form-rename') {
        e.preventDefault();
        submitRenameForm(e.target, function () { select('security'); });
      }
    });

    select('publish');

    var logoutBtn = byId('logout-btn');
    if (logoutBtn) logoutBtn.addEventListener('click', function () {
      UI.confirm({
        title: '退出登录？', message: '你的发布、收藏与积分都会安全保存在本机。', confirmText: '退出登录',
        onConfirm: function () { Store.logout(); global.location.href = 'index.html'; }
      });
    });
  }

  function profileRow(type, item, showManage) {
    var name = { lost: '失物', errand: '跑腿', idle: '闲置' }[type];
    return '<div class="profile-row">' +
      '<a class="profile-media" href="' + detailUrl(type, item.id) + '">' + UI.media(item.image, item.title) + '</a>' +
      '<div class="profile-row-body"><span class="eyebrow">' + name + ' · ' + escape(item.category || '') + '</span>' +
        '<a href="' + detailUrl(type, item.id) + '"><strong>' + escape(item.title) + '</strong></a>' +
        '<span class="profile-row-note">' + escape(item.place || '') + ' · ' + UI.formatDate(item.date || item.createdAt) + '</span></div>' +
      '<div class="profile-row-side">' + UI.statusBadge(item.status) +
        (showManage ? '<a class="text-link" href="' + detailUrl(type, item.id) + '">管理 →</a>' : '') + '</div>' +
      '</div>';
  }

  /** 个人中心 · 账号安全：修改密码表单提交 */
  function submitPasswordForm(form) {
    var errEl = byId('password-error');
    function showErr(msg) { if (errEl) errEl.textContent = msg; }
    var oldPassword = val(form, 'oldPassword');
    var newPassword = val(form, 'newPassword');
    var confirmPassword = val(form, 'confirmPassword');
    if (!oldPassword) { showErr('请填写当前密码'); return; }
    if (newPassword.length < 6 || newPassword.length > 32) { showErr('新密码长度需为 6–32 位'); return; }
    if (newPassword !== confirmPassword) { showErr('两次输入的新密码不一致'); return; }
    showErr('');
    var btn = form.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    Store.changePassword(oldPassword, newPassword).then(function (res) {
      if (btn) btn.disabled = false;
      if (!res.ok) {
        showErr(res.message || '修改失败，请稍后重试');
        UI.toast(res.message || '修改失败，请稍后重试', 'error');
        return;
      }
      form.reset();
      showErr('');
      UI.toast('密码已修改');
    });
  }

  /** 个人中心 · 账号安全：提交改名申请（需管理员审核，通过前不生效） */
  function submitRenameForm(form, onDone) {
    var errEl = byId('rename-error');
    function showErr(msg) { if (errEl) errEl.textContent = msg; }
    var u = user();
    var newName = val(form, 'newName');
    var reason = val(form, 'reason');
    if (newName.length < 2 || newName.length > 20) { showErr('新姓名长度需为 2–20 个字符'); return; }
    if (u && newName === u.username) { showErr('新姓名与当前姓名相同，无需修改'); return; }
    showErr('');
    var btn = form.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    Store.requestRename(newName, reason).then(function (res) {
      if (!res.ok) {
        if (btn) btn.disabled = false;
        showErr(res.message || '提交失败，请稍后重试');
        UI.toast(res.message || '提交失败，请稍后重试', 'error');
        return;
      }
      UI.toast(res.message || '改名申请已提交，等待管理员审核');
      if (typeof onDone === 'function') onDone();
    });
  }

  /* ===================================================================== */
  /* 意见反馈                                                              */
  /* ===================================================================== */
  function initFeedbackPage() {
    var form = byId('form-feedback');
    if (!form) return;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!requireFields(form, ['name', 'contact', 'type', 'content'])) {
        UI.toast('四个字段都需要填写', 'warn'); return;
      }
      var contact = val(form, 'contact');
      var isPhone = /^1\d{10}$/.test(contact);
      var isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact);
      if (!isPhone && !isEmail) { setError(form, 'contact', '请填写手机号或邮箱'); return; }
      var content = val(form, 'content');
      if (content.length < 10) { setError(form, 'content', '再多写几句吧（至少 10 个字）'); return; }
      Store.submitFeedback({ name: val(form, 'name'), contact: contact, type: val(form, 'type'), content: content }).then(function (res) {
        if (!res.ok) { UI.toast(res.message || '提交失败，请稍后重试', 'error'); return; }
        form.reset();
        UI.openModal({
          title: '已经收到啦', subtitle: '谢谢你愿意帮这本生活志变得更好。',
          body: '<div class="thanks-box"><span> feedback no. ' + String(Store.feedback().length).padStart(3, '0') + '</span>' +
            '<p>我们会在 3 个工作日内阅读你的建议。若留下的是手机号，也可能收到一条来自学生会的回访。</p></div>',
          confirmText: '好的', cancelText: '继续逛逛'
        });
      });
    });
  }

  /** 右下角轻提示：仅在检测到后端时显示，不改变离线版任何行为 */
  function markMode() {
    if (!global.CampusAPI || !global.CampusAPI.detect) return;
    global.CampusAPI.detect(function (online) {
      var old = byId('mode-chip');
      if (old && old.parentNode) old.parentNode.removeChild(old);
      if (!online) return;
      var chip = doc.createElement('div');
      chip.id = 'mode-chip';
      chip.className = 'mode-chip';
      chip.textContent = '在线模式 · 后端已连接';
      doc.body.appendChild(chip);
    });
  }

  /* ===================================================================== */
  /* 启动                                                                  */
  /* ===================================================================== */
  function boot() {
    Store.init();
    UI.initGlobalListeners();
    UI.applyTheme(Store.getTheme());
    var page = doc.body.getAttribute('data-page') || 'home';
    UI.renderHeader(page);
    UI.renderFooter();
    markMode();

    switch (page) {
      case 'home': initHome(); break;
      case 'lost': initLostPage(); break;
      case 'errand': initErrandPage(); break;
      case 'idle': initIdlePage(); break;
      case 'detail': initDetailPage(); break;
      case 'login': initLoginPage(); break;
      case 'profile': initProfilePage(); break;
      case 'feedback': initFeedbackPage(); break;
    }
    observeReveals();

    global.addEventListener('pagehide', function () {
      timers.forEach(function (t) { global.clearInterval(t); });
      timers = [];
    });
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);


(function () {
  'use strict';

  /* 内容配置预览：?preview=<base64url(JSON)> 只覆盖 module_items，不写库。
     预览模式同时关闭访问上报与打卡上报，避免测试数据进生产统计。 */
  var MI_PREVIEW = (function () {
    try {
      var raw = new URLSearchParams(location.search).get('preview');
      if (!raw) return null;
      var b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      var text = decodeURIComponent(escape(atob(b64)));
      var data = JSON.parse(text);
      if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
      return data.module_items && typeof data.module_items === 'object' ? data : null;
    } catch (e) { return null; }
  })();
  var miConfig = null;

  /* 节目卡展示配置：与 module_items 同一条发布/回滚链路，键名 program-cards。 */
  var PC_PROGRAMS = {
    yushan: { label: '宇宙闪烁请注意2', goalId: 'ys2' },
    shengsheng: { label: '声生不息 · 天涯共此时', goalId: 'ssbx' }
  };
  var PC_GOAL_PROGRAM = { ys2: 'yushan', ssbx: 'shengsheng' };
  var PC_DEFAULTS = {
    tabColor: 'default',
    background: '',
    episodeOrder: 'default',
    deltaPeriod: '1h',
    statScope: 'both',
    danmakuMode: 'valid'
  };
  /* 只有爱奇艺的弹幕接口同时提供 valid / sum；其它节目没有这个口径。 */
  var PC_DANMAKU_GOALS = { ys2: true };
  var PC_COLORS = {
    rose: { bg: '#fdecef', fg: '#8a2f47', line: '#e58aa0', border: 'rgba(229, 138, 160, .55)' },
    amber: { bg: '#fdf3e3', fg: '#8a5a12', line: '#e0b05a', border: 'rgba(224, 176, 90, .55)' },
    emerald: { bg: '#e9f6ee', fg: '#1f6b40', line: '#6fbf8f', border: 'rgba(111, 191, 143, .55)' },
    indigo: { bg: '#edf0fb', fg: '#3d4a8a', line: '#8e9bdc', border: 'rgba(142, 155, 220, .55)' },
    graphite: { bg: '#eef0f3', fg: '#3a3d42', line: '#8b9098', border: 'rgba(139, 144, 152, .55)' }
  };
  var PC_DELTA_MS = { '5m': 5 * 60 * 1000, '15m': 15 * 60 * 1000, '1h': 60 * 60 * 1000, '24h': 24 * 60 * 60 * 1000 };
  var PC_DELTA_LABEL = { '5m': '5 分钟', '15m': '15 分钟', '1h': '1 小时', '24h': '24 小时' };

  function pcPick(value, allowed, fallback) {
    return allowed.indexOf(value) >= 0 ? value : fallback;
  }

  function pcNormalize(raw) {
    var value = raw && typeof raw === 'object' ? raw : {};
    var background = typeof value.background === 'string' ? value.background.trim() : '';
    if (background && !/^(https?:\/\/|\.?\/?assets\/)/i.test(background)) background = '';
    return {
      tabColor: pcPick(value.tabColor, ['default'].concat(Object.keys(PC_COLORS)), PC_DEFAULTS.tabColor),
      background: background,
      episodeOrder: pcPick(value.episodeOrder, ['default', 'asc', 'desc'], PC_DEFAULTS.episodeOrder),
      deltaPeriod: pcPick(value.deltaPeriod, Object.keys(PC_DELTA_MS), PC_DEFAULTS.deltaPeriod),
      statScope: pcPick(value.statScope, ['current', 'both'], PC_DEFAULTS.statScope),
      danmakuMode: pcPick(value.danmakuMode, ['valid', 'sum'], PC_DEFAULTS.danmakuMode)
    };
  }

  function pcFor(programKey) {
    var all = miConfig && miConfig['program-cards'];
    return pcNormalize(all && all[programKey]);
  }

  function pcForGoal(goalId) {
    return pcFor(PC_GOAL_PROGRAM[String(goalId)] || String(goalId));
  }

  function pcDanmakuMode(goalId) {
    if (!PC_DANMAKU_GOALS[String(goalId || '')]) return 'valid';
    return pcForGoal(goalId).danmakuMode;
  }

  /* 弹幕口径：sum 取爱奇艺接口的累计值；valid 取旧字段 danmaku（脚本里是 valid > 0 ? valid : sum）。
     评论等其它指标不受口径影响。 */
  function goalMetricRaw(selected, key, mode) {
    if (!selected || !key) return null;
    var raw = key === 'danmaku' && mode === 'sum' ? selected.danmakuSum : selected[key];
    if (raw === null || typeof raw === 'undefined' || raw === '') return null;
    var n = Number(raw);
    return isFinite(n) && n >= 0 ? n : null;
  }

  function pcTabConfig(tabKey) {
    if (PC_PROGRAMS[tabKey]) return pcFor(tabKey);
    return pcForGoal(tabKey);
  }

  function pcApplyTabs() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-program-tab],[data-goal-tab]'), function (btn) {
      var key = btn.getAttribute('data-program-tab') || btn.getAttribute('data-goal-tab');
      var cfg = pcTabConfig(key);
      var color = PC_COLORS[cfg.tabColor];
      if (color) {
        btn.setAttribute('data-pc-color', cfg.tabColor);
        btn.style.setProperty('--pc-tab-bg', color.bg);
        btn.style.setProperty('--pc-tab-fg', color.fg);
        btn.style.setProperty('--pc-tab-line', color.line);
        btn.style.setProperty('--pc-tab-border', color.border);
      } else {
        btn.removeAttribute('data-pc-color');
        btn.style.removeProperty('--pc-tab-bg');
        btn.style.removeProperty('--pc-tab-fg');
        btn.style.removeProperty('--pc-tab-line');
        btn.style.removeProperty('--pc-tab-border');
      }
    });
  }

  function applyProgramCards() {
    pcApplyTabs();
    if (typeof applyGoalBackgrounds === 'function') applyGoalBackgrounds();
  }

  function miPreviewBadge() {
    if (!MI_PREVIEW || document.getElementById('miPreviewBadge')) return;
    var el = document.createElement('div');
    el.id = 'miPreviewBadge';
    el.textContent = '预览模式 · 未发布 · 不计入统计';
    el.setAttribute('style', 'position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:9999;padding:6px 12px;border-radius:999px;background:#2b2e33;color:#fff;font-size:11px;line-height:1.5;box-shadow:0 4px 14px rgba(0,0,0,.18);pointer-events:none;opacity:.92');
    document.body.appendChild(el);
  }

  function miKeyList(list) {
    return Array.isArray(list) ? list.filter(function (key) { return typeof key === 'string' && key; }) : [];
  }

  function miRankMap(list) {
    var rank = {};
    miKeyList(list).forEach(function (key, index) {
      if (rank[key] === undefined) rank[key] = index;
    });
    return rank;
  }

  var miOriginalOrder = null;

  function miCaptureOriginal(nodes) {
    if (miOriginalOrder) return;
    var parents = [];
    nodes.forEach(function (node) {
      if (node.parentNode && parents.indexOf(node.parentNode) < 0) parents.push(node.parentNode);
    });
    miOriginalOrder = parents.map(function (parent) {
      return {
        parent: parent,
        nodes: nodes.filter(function (node) { return node.parentNode === parent; })
      };
    });
  }

  function miReorder(parent, list) {
    if (!parent || list.length < 2) return;
    // 标记按当前 DOM 顺序插入，再把目标顺序的节点填回这些槽位。
    var current = [];
    Array.prototype.forEach.call(parent.children, function (child) {
      if (list.indexOf(child) >= 0) current.push(child);
    });
    if (current.length !== list.length) return;
    var marks = current.map(function (node) {
      var mark = document.createComment('mi');
      parent.insertBefore(mark, node);
      return mark;
    });
    list.forEach(function (node, index) { parent.insertBefore(node, marks[index]); });
    marks.forEach(function (mark) { if (mark.parentNode) mark.parentNode.removeChild(mark); });
  }

  function applyDataSections(value) {
    var cfg = value && value['data-sections'];
    var nodes = Array.prototype.slice.call(document.querySelectorAll('[data-mi-section]'));
    if (!nodes.length) return;
    miCaptureOriginal(nodes);
    var hidden = {};
    var order = [];
    if (cfg && typeof cfg === 'object') {
      miKeyList(cfg.hidden).forEach(function (key) { hidden[key] = true; });
      order = miKeyList(cfg.order);
    }
    nodes.forEach(function (node) {
      var key = node.getAttribute('data-mi-section');
      if (hidden[key]) node.classList.add('mi-off');
      else node.classList.remove('mi-off');
    });
    if (!order.length) {
      (miOriginalOrder || []).forEach(function (group) { miReorder(group.parent, group.nodes); });
      return;
    }
    var rank = miRankMap(order);
    (miOriginalOrder || []).forEach(function (group) {
      var list = group.nodes.slice();
      var base = {};
      list.forEach(function (node, index) {
        base[node.getAttribute('data-mi-section')] = index;
      });
      list.sort(function (a, b) {
        var ka = a.getAttribute('data-mi-section');
        var kb = b.getAttribute('data-mi-section');
        var ra = rank[ka] === undefined ? 100000 + base[ka] : rank[ka];
        var rb = rank[kb] === undefined ? 100000 + base[kb] : rank[kb];
        return ra - rb;
      });
      miReorder(group.parent, list);
    });
  }

  function applyModuleItems(value) {
    miConfig = value && typeof value === 'object' ? value : null;
    applyDataSections(miConfig);
    applyProgramCards();
    if (typeof goalRerenderDynamic === 'function') goalRerenderDynamic();
  }

  var pad = function (n) { return String(n).padStart(2, '0'); };
  var keyOf = function (y, m, d) { return y + '-' + pad(m + 1) + '-' + pad(d); };
  var parseKey = function (key) {
    var p = key.split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2]);
  };
  var today = new Date();
  var todayKey = keyOf(today.getFullYear(), today.getMonth(), today.getDate());
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var WEEK = '日一二三四五六';

  /* ---------- Bottom tab views ---------- */
  var VIEW_KEY = 'manyue.view.v1';
var TAB_NAMES = ['calendar', 'tasks', 'outbound', 'records'];
  var tabButtons = Array.prototype.slice.call(document.querySelectorAll('.tab-btn[data-view-target]'));
  var viewPanels = Array.prototype.slice.call(document.querySelectorAll('.view[data-view]'));
  var activeView = 'calendar';
  var cfgModules = null;
  var cfgOrder = [];

  function isModuleEnabled(name) {
    return !cfgModules || !cfgModules[name] || cfgModules[name].enabled;
  }

function firstEnabledView() {
for (var i = 0; i < cfgOrder.length; i += 1) {
if (cfgOrder[i].enabled && cfgOrder[i].id !== 'variety') return cfgOrder[i].id;
    }
    return 'calendar';
  }

function savedView() {
try {
var value = sessionStorage.getItem(VIEW_KEY);
if (value === 'variety') return '';
return TAB_NAMES.indexOf(value) >= 0 ? value : '';
    } catch (e) {
      return '';
    }
  }

  function activateView(name, opts) {
    if (TAB_NAMES.indexOf(name) < 0 || !isModuleEnabled(name)) name = firstEnabledView();
    activeView = name;
    tabButtons.forEach(function (button) {
      var on = button.dataset.viewTarget === name;
      button.setAttribute('aria-selected', on ? 'true' : 'false');
      button.tabIndex = on ? 0 : -1;
    });
    viewPanels.forEach(function (panel) {
      panel.hidden = panel.dataset.view !== name;
    });
    try { sessionStorage.setItem(VIEW_KEY, name); } catch (e) {}
    if (!opts || !opts.keepScroll) {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }
    if (name === 'records' && typeof renderRecords === 'function') renderRecords();
    if (name === 'tasks' && typeof renderUnfinished === 'function') renderUnfinished();
  }

  tabButtons.forEach(function (button, index) {
    button.addEventListener('click', function () {
      activateView(button.dataset.viewTarget);
    });
    button.addEventListener('keydown', function (event) {
      var dir = event.key === 'ArrowRight' ? 1 : (event.key === 'ArrowLeft' ? -1 : 0);
      if (!dir) return;
      event.preventDefault();
      var current = tabButtons.indexOf(button);
      if (current < 0) return;
      var next = (current + dir + tabButtons.length) % tabButtons.length;
      tabButtons[next].focus();
      activateView(tabButtons[next].dataset.viewTarget);
    });
  });

  /* ---------- 数据页：综艺 / 音乐分区 ---------- */
  var dataSwitchButtons = Array.prototype.slice.call(document.querySelectorAll('.data-switch-btn[data-data-panel]'));
  var dataPanels = Array.prototype.slice.call(document.querySelectorAll('.data-panel[data-data-panel]'));
  function activateDataPanel(name) {
    dataSwitchButtons.forEach(function (button) {
      var on = button.dataset.dataPanel === name;
      button.classList.toggle('is-active', on);
      button.setAttribute('aria-selected', on ? 'true' : 'false');
      button.tabIndex = on ? 0 : -1;
    });
    dataPanels.forEach(function (panel) {
      panel.hidden = panel.dataset.dataPanel !== name;
    });
  }
  dataSwitchButtons.forEach(function (button, index) {
    button.addEventListener('click', function () {
      activateDataPanel(button.dataset.dataPanel);
    });
    button.addEventListener('keydown', function (event) {
      var dir = event.key === 'ArrowRight' ? 1 : (event.key === 'ArrowLeft' ? -1 : 0);
      if (!dir) return;
      event.preventDefault();
      var next = (index + dir + dataSwitchButtons.length) % dataSwitchButtons.length;
      dataSwitchButtons[next].focus();
      activateDataPanel(dataSwitchButtons[next].dataset.dataPanel);
    });
  });

  /* ---------- Tasks ---------- */
  var TASK_KEY = 'manyue.tasks.v1';
  var TASK_HISTORY_KEY = 'manyue.tasks.history.v1';
  var boxes = Array.prototype.slice.call(document.querySelectorAll('#taskList input[type="checkbox"]'));
  var progress = document.getElementById('taskProgress');

  function loadTasks() {
    try { return JSON.parse(localStorage.getItem(TASK_KEY) || '{}') || {}; }
    catch (e) { return {}; }
  }
  function saveTasks(map) {
    try { localStorage.setItem(TASK_KEY, JSON.stringify(map)); } catch (e) {}
  }
  function loadTaskHistory() {
    try {
      var value = JSON.parse(localStorage.getItem(TASK_HISTORY_KEY) || '{}');
      return value && typeof value === 'object' ? value : {};
    } catch (e) {
      return {};
    }
  }
  function saveTaskHistory(history) {
    try { localStorage.setItem(TASK_HISTORY_KEY, JSON.stringify(history)); } catch (e) {}
  }
  function updateHeroStats() {
    var heroTaskDone = document.getElementById('heroTaskDone');
    var heroTaskTotal = document.getElementById('heroTaskTotal');
    var heroStreak = document.getElementById('heroStreak');
    var heroMonth = document.getElementById('heroMonth');
    var statDone = boxes.filter(function (b) { return b.checked; }).length;
    var statTotal = boxes.length;
    if (goalsCache && Array.isArray(goalsCache.goals) && goalsCache.goals.length) {
      var map = loadGoalTasks();
      var seen = {};
      statDone = 0;
      statTotal = 0;
      goalsCache.goals.forEach(function (goal) {
        if (!goal || !goal.id) return;
        (Array.isArray(goal.tasks) ? goal.tasks : []).forEach(function (task) {
          if (!task || !task.id || !task.label || task.checkin === false) return;
          var key = goalTaskKey(goal, task.id);
          if (seen[key]) return;
          seen[key] = 1;
          statTotal += 1;
          if (goalTaskChecked(map[key], task.resetStart, task.resetEnd)) statDone += 1;
        });
        if (Array.isArray(goalDbRows)) {
          goalDbRows.forEach(function (row) {
            if (!row || row.goal_id !== goal.id || !row.title) return;
            if (row.is_checkin === false) return;
            if (!goalDbVisible(row)) return;
            var key = goalTaskKey(goal, 'db:' + row.id);
            if (seen[key]) return;
            seen[key] = 1;
            statTotal += 1;
            if (goalTaskChecked(map[key], row.reset_start, row.reset_end)) statDone += 1;
          });
        }
      });
    }
    if (heroTaskDone) heroTaskDone.textContent = statDone;
    if (heroTaskTotal) heroTaskTotal.textContent = statTotal;
    if (heroStreak) heroStreak.textContent = loadCheckin().streak;
    if (heroMonth && typeof state !== 'undefined' && state && typeof EVENTS !== 'undefined' && EVENTS) {
      var prefix = state.viewYear + '-' + pad(state.viewMonth + 1) + '-';
      var count = 0;
      EVENTS.forEach(function (event) {
        if (String(event.date || '').indexOf(prefix) === 0) count += 1;
      });
      heroMonth.textContent = count;
    }
  }
  function renderProgress() {
    var done = boxes.filter(function (b) { return b.checked; }).length;
    if (progress) progress.textContent = '今日任务 ' + done + ' / ' + boxes.length;
    updateHeroStats();
  }
  function snapshotTasks() {
    var done = boxes.filter(function (b) { return b.checked; });
    var history = loadTaskHistory();
    if (done.length) {
      history[todayKey] = {
        done: done.length,
        total: boxes.length,
        tasks: done.map(function (b) {
          var text = b.parentNode.querySelector('.task-text');
          return text ? text.textContent : b.dataset.task;
        })
      };
    } else {
      delete history[todayKey];
    }
    saveTaskHistory(history);
    if (typeof renderRecords === 'function') renderRecords();
  }

  var taskMap = loadTasks();
  boxes.forEach(function (box) {
    box.checked = !!taskMap[box.dataset.task];
    box.addEventListener('change', function () {
      taskMap[box.dataset.task] = box.checked;
      saveTasks(taskMap);
      renderProgress();
      snapshotTasks();
    });
  });
  renderProgress();

  /* ---------- Daily check-in ---------- */
  var CHECK_KEY = 'manyue.checkin.v1';
  var unfinishedList = document.getElementById('unfinishedList');
  var unfinishedCount = document.getElementById('unfinishedCount');

  function loadCheckin() {
    try {
      var o = JSON.parse(localStorage.getItem(CHECK_KEY) || 'null');
      if (o && typeof o.streak === 'number') return o;
    } catch (e) {}
    return { last: '', streak: 0, total: 0 };
  }
  function saveCheckin(o) {
    try { localStorage.setItem(CHECK_KEY, JSON.stringify(o)); } catch (e) {}
  }

  /* ---------- 今日未完成 ---------- */
  var ROUTINE_TASK_KEY = 'manyue.routine.tasks.v1';
  var ROUTINE_TASK_DAY_KEY = ROUTINE_TASK_KEY + '.date';
  function routineTodayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function routineCheckChecked(item, key, map) {
    var entry = map[key];
    if (!entry) return false;
    var day = entry && typeof entry === 'object' ? String(entry.d || '') : '';
    var start = item.getAttribute('data-reset-start') || '';
    var end = item.getAttribute('data-reset-end') || '';
    var today = routineTodayKey();
    if (!start && !end) return day === today;
    var inRange = (!start || today >= start) && (!end || today <= end);
    return inRange ? day === today : true;
  }
  function loadRoutineChecks() {
    try {
      var map = JSON.parse(localStorage.getItem(ROUTINE_TASK_KEY) || '{}') || {};
      var storedDay = localStorage.getItem(ROUTINE_TASK_DAY_KEY) || routineTodayKey();
      var changed = false;
      Object.keys(map).forEach(function (key) {
        if (map[key] === 1 || map[key] === true) {
          map[key] = { d: storedDay };
          changed = true;
        }
      });
      if (localStorage.getItem(ROUTINE_TASK_DAY_KEY) !== routineTodayKey()) {
        localStorage.setItem(ROUTINE_TASK_DAY_KEY, routineTodayKey());
      }
      if (changed) {
        try { localStorage.setItem(ROUTINE_TASK_KEY, JSON.stringify(map)); } catch (e) {}
      }
      return map;
    } catch (e) { return {}; }
  }
  function collectUnfinishedTasks() {
    var out = [];
    var seen = {};
    var map = loadGoalTasks();
    var goals = goalsCache && Array.isArray(goalsCache.goals) ? goalsCache.goals : [];
    goals.forEach(function (goal) {
      if (!goal || !goal.id) return;
      var group = goal.short || goal.name || '';
      (Array.isArray(goal.tasks) ? goal.tasks : []).forEach(function (task) {
        if (!task || !task.id || !task.label || task.checkin === false) return;
        var key = goalTaskKey(goal, task.id);
        if (seen[key]) return;
        seen[key] = 1;
        if (!goalTaskChecked(map[key], task.resetStart, task.resetEnd)) {
          out.push({ label: String(task.label), group: group, kind: 'goal', goalId: goal.id, key: key, bold: !!task.bold, red: !!task.red, sort: Number(task.sort_order) || 0 });
        }
      });
      goalDbForGoal(goal.id).forEach(function (row) {
        if (!row || !row.title || row.is_checkin === false) return;
        var key = goalTaskKey(goal, 'db:' + row.id);
        if (seen[key]) return;
        seen[key] = 1;
        if (!goalTaskChecked(map[key], row.reset_start, row.reset_end)) {
          out.push({ label: String(row.title), group: group, kind: 'goal', goalId: goal.id, key: key, bold: row.is_bold === true, red: row.is_red === true, sort: Number(row.sort_order) || 0 });
        }
      });
    });
    var routineMap = loadRoutineChecks();
    Array.prototype.forEach.call(document.querySelectorAll('#routineList .routine-item'), function (item) {
      var dot = item.querySelector('[data-routine-check]');
      var nameEl = item.querySelector('.routine-name');
      if (!dot || !nameEl) return;
      if (routineCheckChecked(item, dot.getAttribute('data-routine-check'), routineMap)) return;
      var label = String(nameEl.textContent || '').trim();
      if (!label) return;
      var key = dot.getAttribute('data-routine-check');
      if (!key || seen[key]) return;
      seen[key] = 1;
      out.push({
        label: label,
        group: '常规任务',
        kind: 'routine',
        key: key,
        bold: nameEl.classList.contains('is-bold'),
        red: nameEl.classList.contains('is-red'),
        sort: routineWeight(item)
      });
    });
    out.forEach(function (task, index) { task.seq = index; });
    out.sort(function (a, b) { return (a.sort - b.sort) || (a.seq - b.seq); });
    return out;
  }
  function unfinishedCap() {
    if (!unfinishedList) return;
    var rows = unfinishedList.querySelectorAll('.unfinished-item');
    if (rows.length <= 5) {
      unfinishedList.classList.remove('is-scroll');
      unfinishedList.style.maxHeight = '';
      unfinishedList.removeAttribute('tabindex');
      unfinishedList.removeAttribute('aria-label');
      return;
    }
    var first = rows[0].getBoundingClientRect().height;
    if (!first) return;
    var gap = parseFloat(getComputedStyle(unfinishedList).rowGap) || 0;
    var height = gap * 4;
    for (var i = 0; i < 5; i++) height += rows[i].getBoundingClientRect().height;
    unfinishedList.style.maxHeight = Math.round(height) + 'px';
    unfinishedList.classList.add('is-scroll');
    unfinishedList.setAttribute('tabindex', '0');
    unfinishedList.setAttribute('aria-label', '今日未完成，共 ' + rows.length + ' 项，可上下滚动查看');
  }
  function renderUnfinished() {
    if (!unfinishedList) return;
    var items = collectUnfinishedTasks();
    if (unfinishedCount) unfinishedCount.textContent = items.length ? items.length + ' 项' : '已完成';
    if (!items.length) {
      unfinishedList.innerHTML = '<li class="unfinished-empty">今天的任务都完成了。</li>';
      unfinishedCap();
      return;
    }
    unfinishedList.innerHTML = items.map(function (task) {
      return '<li class="unfinished-item">' +
        '<button type="button" class="unfinished-jump" data-unfinished-key="' + esc(task.key || '') + '"' +
        ' data-unfinished-kind="' + esc(task.kind || 'goal') + '"' +
        (task.goalId ? ' data-unfinished-goal="' + esc(task.goalId) + '"' : '') + '>' +
        '<span class="unfinished-text' + (task.bold ? ' is-bold' : '') + (task.red ? ' is-red' : '') + '">' + esc(task.label) + '</span>' +
        (task.group ? '<span class="unfinished-src">' + esc(task.group) + '</span>' : '') +
        '</button></li>';
    }).join('');
    unfinishedCap();
    requestAnimationFrame(unfinishedCap);
  }
  function unfinishedFindGoalTask(key) {
    var list = document.getElementById('goalList');
    if (!list) return null;
    var rows = list.querySelectorAll('.goal-task');
    for (var i = 0; i < rows.length; i += 1) {
      if (rows[i].getAttribute('data-goal-task-key') === key) return rows[i];
    }
    return null;
  }
  function unfinishedFindRoutineTask(key) {
    var list = document.getElementById('routineList');
    if (!list) return null;
    var rows = list.querySelectorAll('.routine-item');
    for (var i = 0; i < rows.length; i += 1) {
      var dot = rows[i].querySelector('[data-routine-check]');
      if (dot && dot.getAttribute('data-routine-check') === key) return rows[i];
    }
    return null;
  }
  function unfinishedFlash(target) {
    if (!target) return;
    target.classList.remove('is-jump-target');
    void target.offsetWidth;
    target.classList.add('is-jump-target');
    setTimeout(function () { target.classList.remove('is-jump-target'); }, 1700);
    if (target.scrollIntoView) target.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  function unfinishedJump(button) {
    var key = button.getAttribute('data-unfinished-key') || '';
    var kind = button.getAttribute('data-unfinished-kind') || 'goal';
    if (kind === 'routine') {
      var routineTab = document.getElementById('task-tab-routine');
      if (routineTab) routineTab.click();
      unfinishedFlash(unfinishedFindRoutineTask(key));
      return;
    }
    var goalsTab = document.getElementById('task-tab-goals');
    if (goalsTab) goalsTab.click();
    var target = unfinishedFindGoalTask(key);
    var goalId = button.getAttribute('data-unfinished-goal') || '';
    if (!target && goalId && goalId !== goalTab) {
      var tab = document.querySelector('#task-panel-goals .pg-tabs [data-goal-tab="' + goalId + '"]');
      if (tab) {
        tab.click();
        target = unfinishedFindGoalTask(key);
      } else if (typeof renderGoals === 'function' && goalsCache) {
        goalTab = goalId;
        renderGoals(goalsCache);
        target = unfinishedFindGoalTask(key);
      }
    }
    unfinishedFlash(target);
  }
  if (unfinishedList) {
    unfinishedList.addEventListener('click', function (event) {
      var button = event.target && event.target.closest ? event.target.closest('[data-unfinished-key]') : null;
      if (button && unfinishedList.contains(button)) unfinishedJump(button);
    });
  }
  renderUnfinished();
  (function observeUnfinished() {
    var list = document.getElementById('routineList');
    if (!list || !window.MutationObserver) return;
    new MutationObserver(renderUnfinished).observe(list, {
      childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'aria-pressed']
    });
  })();
  (function trackUnfinishedViewport() {
    if (window.IntersectionObserver && unfinishedList) {
      new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) { if (entry.isIntersecting) unfinishedCap(); });
      }, { threshold: 0.05 }).observe(unfinishedList);
    }
    var timer = 0;
    window.addEventListener('resize', function () {
      clearTimeout(timer);
      timer = setTimeout(unfinishedCap, 120);
    });
  })();

  /* ---------- 重点任务：阶梯目标 ---------- */
  var GOALS_URL = './goals.json';
  var TASK_PROGRESS_URL = './task-progress.json';
  var taskProgressCache = { tasks: {} };
  var TASK_PROGRESS_METRICS = {
    'mango.dynamic.comments': { label: '评论', unit: '条' },
    'mango.dynamic.likes': { label: '点赞', unit: '个' },
    'mango.dynamic.shares': { label: '转发', unit: '次' },
    'mango.video.comments': { label: '评论', unit: '条' },
    'mango.video.danmaku': { label: '弹幕', unit: '条' },
    'iqiyi.video.comments': { label: '评论', unit: '条' },
    'iqiyi.video.danmaku': { label: '弹幕', unit: '条' },
    'iqiyi.album.heat': { label: '热度', unit: '' },
    'douyin.topic.plays': { label: '播放', unit: '次' }
  };
  var TASK_PROGRESS_LINKS = [
    { kind: 'mango.dynamic', label: '芒果TV动态', metrics: ['mango.dynamic.comments', 'mango.dynamic.likes', 'mango.dynamic.shares'],
      detect: function (url) { var m = url.match(/[?&]dynamicId=(\d+)/); return /mgtv\.com\//.test(url) && m ? { id: m[1] } : null; } },
    { kind: 'mango.video', label: '芒果TV视频', metrics: ['mango.video.comments', 'mango.video.danmaku'],
      detect: function (url) { var m = url.match(/mgtv\.com\/b\/(\d+)\/(\d+)\.html/i); return m ? { cid: m[1], id: m[2] } : null; } },
    { kind: 'iqiyi.album', label: '爱奇艺节目', metrics: ['iqiyi.album.heat'],
      detect: function (url) { return /iqiyi\.com\/a_[a-z0-9]+\.html/i.test(url) ? {} : null; } },
    { kind: 'douyin.topic', label: '抖音话题', metrics: ['douyin.topic.plays'],
      detect: function (url) { var m = url.match(/douyin\.com\/hashtag\/(\d+)/i); return m ? { id: m[1] } : null; } }
  ];
  function taskProgressDetect(url) {
    var text = String(url || '').trim();
    if (!text) return null;
    for (var i = 0; i < TASK_PROGRESS_LINKS.length; i++) {
      var def = TASK_PROGRESS_LINKS[i];
      var info = def.detect(text);
      if (!info) continue;
      return {
        kind: def.kind,
        label: def.label,
        info: info,
        metrics: def.metrics.map(function (key) {
          return { key: key, label: TASK_PROGRESS_METRICS[key].label, unit: TASK_PROGRESS_METRICS[key].unit };
        })
      };
    }
    return null;
  }
  function taskProgressParse(value) {
    var list = value;
    if (typeof list === 'string') {
      try { list = JSON.parse(list); } catch (e) { list = []; }
    }
    if (!Array.isArray(list)) return [];
    return list.map(function (item) {
      var metric = String(item && item.metric || '');
      var target = Number(item && item.target);
      if (!TASK_PROGRESS_METRICS[metric] || !isFinite(target) || target <= 0) return null;
      return { metric: metric, label: TASK_PROGRESS_METRICS[metric].label, unit: TASK_PROGRESS_METRICS[metric].unit, target: Math.floor(target) };
    }).filter(function (item) { return !!item; });
  }
  var IQIYI_METRICS_URL = './iqiyi-metrics.json';
  var MANGO_METRICS_URL = './mango-metrics.json';
  var BROADCAST_HEAT_URL = './ys2-broadcast-heat.json';
  var goalMetrics = null;
  var goalTargets = {};
  var goalsCache = null;
  var broadcastHeat = null;
  var goalSelection = {};
  var goalTutIndex = 0;
  var goalTutExpanded = false;
  var goalTutLbBound = false;
  var goalGroupSelection = {};
  var goalScope = {};
  var goalTab = 'ys2';

  function goalNumber(value) {
    var n = Number(value);
    return isFinite(n) && n > 0 ? n : 0;
  }
  function goalExact(value) {
    var n = Number(value);
    if (!isFinite(n) || n < 0) return '-';
    return String(Math.floor(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function goalFormat(value) {
    if (value === 0 || value === '0') return '0';
    var n = goalNumber(value);
    if (!n) return '-';
    if (n >= 1e8) return (n / 1e8).toFixed(n % 1e8 === 0 ? 0 : 2).replace(/\.0+$/, '') + '亿';
    if (n >= 1e4) return (n / 1e4).toFixed(n % 1e4 === 0 ? 0 : 1).replace(/\.0$/, '') + '万';
    return String(n);
  }
  function goalMetric(goal) {
    if (!goal || !goal.metric || !goalMetrics || !goalMetrics.items) return null;
    return goalMetrics.items[goal.metric] || null;
  }
  function goalCapturedStamp(value) {
    if (!value) return '';
    var d = new Date(value);
    if (isNaN(d.getTime())) return '';
    return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function goalCaptured(value) {
    var stamp = goalCapturedStamp(value);
    return stamp ? '采集于 ' + stamp : '';
  }
  function goalCapturedLine(selected) {
    if (!selected) return '';
    var d = Date.parse(selected.danmakuCapturedAt || '');
    var c = Date.parse(selected.commentCapturedAt || '');
    /* 两个指标各自节流，取较旧的一个作为“数据截至”，避免时间往前走了、数字却没动。 */
    if (isFinite(d) && isFinite(c) && d !== c) return '数据截至 ' + goalCapturedStamp(new Date(Math.min(d, c)).toISOString());
    var one = goalCapturedStamp(selected.danmakuCapturedAt) || goalCapturedStamp(selected.commentCapturedAt) || goalCapturedStamp(selected.capturedAt);
    return one ? '采集于 ' + one : '';
  }
  function goalCapturedTime(selected) {
    if (!selected) return 0;
    var d = Date.parse(selected.danmakuCapturedAt || '');
    var c = Date.parse(selected.commentCapturedAt || '');
    /* 两个指标各自节流，取较旧的一个作为“数据截至”，避免时间往前走了、数字却没动。 */
    if (isFinite(d) && isFinite(c) && d !== c) return Math.min(d, c);
    if (isFinite(d)) return d;
    if (isFinite(c)) return c;
    var t = Date.parse(selected.capturedAt || '');
    return isFinite(t) ? t : 0;
  }
  function taskProgressEntry(taskId) {
    var id = String(taskId || '').replace(/^db:/, '');
    var tasks = taskProgressCache && taskProgressCache.tasks;
    return id && tasks ? tasks[id] : null;
  }
  function taskProgressHtml(taskId, metrics) {
    if (!metrics || !metrics.length) return '';
    var entry = taskProgressEntry(taskId);
    var items = entry && Array.isArray(entry.items) ? entry.items : [];
    var lookup = {};
    items.forEach(function (item) {
      if (item && item.metric) lookup[item.metric] = item;
    });
    var rows = metrics.map(function (metric) {
      var def = TASK_PROGRESS_METRICS[metric.metric] || { label: metric.label || metric.metric, unit: metric.unit || '' };
      var item = lookup[metric.metric];
      var value = item && typeof item.value === 'number' && isFinite(item.value) ? item.value : null;
      var target = Number(metric.target);
      if (!(target > 0)) target = item && Number(item.target) > 0 ? Number(item.target) : 0;
      var unit = def.unit || '';
      var unitText = unit ? ' ' + esc(unit) : '';
      var head = '<div class="task-progress-head"><span class="task-progress-label">' + esc(def.label) + '</span>';
      if (value === null || !target) {
        return '<div class="task-progress-item">' +
          '<div class="task-progress-row is-pending">' + head +
          '<span class="task-progress-num">— / ' + esc(goalFormat(target || 0)) + unitText + '</span>' +
          '<span class="task-progress-gap">接入中</span></div>' +
          '<div class="task-progress-track"><span class="task-progress-fill" style="width:0%"></span></div>' +
          '</div>';
      }
      var pct = Math.max(0, Math.min(100, value / target * 100));
      var done = value >= target;
      var gap = Math.max(0, target - value);
      return '<div class="task-progress-item">' +
        '<div class="task-progress-row">' + head +
        '<span class="task-progress-num">' + esc(goalFormat(value)) + ' / ' + esc(goalFormat(target)) + unitText + '</span>' +
        (done
          ? '<span class="task-progress-gap is-done">已达成</span>'
          : '<span class="task-progress-gap">还差 ' + esc(goalFormat(gap)) + '</span>') +
        '</div>' +
        '<div class="task-progress-track"><span class="task-progress-fill" style="width:' + pct.toFixed(1) + '%"></span></div>' +
        '</div>';
    }).join('');
    var stamp = entry && entry.updatedAt ? goalCaptured(entry.updatedAt) : '';
    return '<div class="goal-task-progress" aria-label="任务进度">' + rows +
      (stamp ? '<span class="task-progress-time">' + esc(stamp) + '</span>' : '') +
      '</div>';
  }
  function metricValue(value) {
    return typeof value === 'number' && isFinite(value) && value >= 0 ? goalFormat(value) : '-';
  }
  var METRIC_GROUPS = ['main', 'pure', 'unreleased', 'extra', 'press', 'promo', 'special', 'companion', 'tidbits', 'material'];
  var METRIC_GROUP_LABELS = { main: '正片', pure: '纯享', unreleased: '未播', extra: '番外', press: '发布会', promo: '宣传片', special: '超前营业', companion: '陪录', tidbits: '花絮', material: '物料' };
  function metricGroup(ep) {
    if (!ep) return 'material';
    var group = String(ep.group || '').trim();
    var aliases = {
      episode: 'main', main: 'main',
      pure: 'pure',
      trailer: 'unreleased', preview: 'unreleased', unreleased: 'unreleased',
      recap: 'extra', extra: 'extra',
      press: 'press', promo: 'promo', special: 'special', companion: 'companion', tidbits: 'tidbits', material: 'material'
    };
    if (aliases[group]) return aliases[group];
    if (ep.kind === 'episode') return 'main';
    var label = String(ep.label || '').trim();
    var text = label + ' ' + String(ep.title || '');
    if (/^第\s*\d+\s*期预告/.test(label) || /第\s*\d+\s*期预告/.test(text)) return 'unreleased';
    if (/^抢先看/.test(label) || /抢先看/.test(text)) return 'unreleased';
    if (/^(高能回顾|高光回顾)/.test(label) || /(高能回顾|高光回顾)/.test(text)) return 'extra';
    if (/^发布会/.test(label) || /发布会/.test(text)) return 'press';
    if (/^宣传片/.test(label) || /宣传片/.test(text)) return 'promo';
    return 'material';
  }
  function episodeNumber(ep) {
    if (!ep || typeof ep !== 'object') return null;
    var direct = Number(ep.episode);
    if (isFinite(direct) && direct > 0) return direct;
    var match = String(ep.label || ep.title || '').match(/第\s*(\d+)\s*期/);
    return match ? Number(match[1]) : null;
  }
  function orderEpisodeChunk(chunk, dir) {
    var known = [];
    var unknown = [];
    chunk.forEach(function (ep) {
      if (episodeNumber(ep) === null) unknown.push(ep);
      else known.push(ep);
    });
    known = known.map(function (ep, index) { return { ep: ep, index: index, no: episodeNumber(ep) }; })
      .sort(function (a, b) {
        if (a.no !== b.no) return dir === 'desc' ? b.no - a.no : a.no - b.no;
        return a.index - b.index;
      })
      .map(function (item) { return item.ep; });
    return known.concat(unknown);
  }
  function metricEpisodes(metric, goalId) {
    if (!metric) return [];
    var eps = [];
    if (Array.isArray(metric.episodes) && metric.episodes.length) {
      eps = metric.episodes.filter(function (ep) {
        return ep && (ep.tvId || typeof ep.danmaku === 'number' || typeof ep.comments === 'number');
      });
    } else if (metric.tvId || typeof metric.danmaku === 'number' || typeof metric.comments === 'number') {
      eps = [metric];
    }
    /* 纯享只保留刘耀文的作品（数据侧已带 performers，旧快照则按标题判断） */
    eps = eps.filter(function (ep) {
      if (metricGroup(ep) !== 'pure') return true;
      return /刘耀文/.test([ep.title, ep.label, ep.note, ep.performers].join(' '));
    });
    var focus = String(metric.focus || '').trim();
    if (focus) {
      /* 只过滤「物料」分组；正片 / 纯享 / 未播 / 番外 / 发布会 / 宣传片照常展示 */
      eps = eps.filter(function (ep) {
        if (metricGroup(ep) !== 'material') return true;
        return [ep.title, ep.label, ep.note].join(' ').indexOf(focus) !== -1;
      });
    }
    var sorted = eps.map(function (ep, index) {
      return { ep: ep, index: index };
    }).sort(function (a, b) {
      var ga = METRIC_GROUPS.indexOf(metricGroup(a.ep));
      var gb = METRIC_GROUPS.indexOf(metricGroup(b.ep));
      return ga === gb ? a.index - b.index : ga - gb;
    }).map(function (item) {
      return item.ep;
    });
    var order = goalId ? pcForGoal(goalId).episodeOrder : 'default';
    if (order === 'asc' || order === 'desc') {
      var out = [];
      for (var i = 0; i < sorted.length;) {
        var group = metricGroup(sorted[i]);
        var j = i;
        while (j < sorted.length && metricGroup(sorted[j]) === group) j += 1;
        out = out.concat(orderEpisodeChunk(sorted.slice(i, j), order));
        i = j;
      }
      sorted = out;
    }
    return sorted;
  }
  function episodeKey(ep, index) {
    return String((ep && (ep.key || ep.tvId)) || ('ep-' + index));
  }
  function goalEpisodeSum(eps, key, mode) {
    var total = 0;
    var covered = 0;
    (eps || []).forEach(function (ep) {
      var value = goalMetricRaw(ep, key, mode);
      if (value !== null) {
        total += value;
        covered += 1;
      }
    });
    return covered ? total : null;
  }
  function pickEpisode(goal, metric) {
    var eps = metricEpisodes(metric, goal && goal.id);
    if (!eps.length) return null;
    var wanted = goal && goal.metric ? goalSelection[goal.metric] : '';
    var i;
    for (i = 0; i < eps.length; i++) {
      if (episodeKey(eps[i], i) === wanted) return { ep: eps[i], index: i };
    }
    return { ep: eps[0], index: 0 };
  }
  function goalEpisodeSelect(goal, metric, eps, selectedIndex) {
    if (!goal || !goal.metric || !eps.length) return '';
    if (eps.length < 2 && !(metric && metric.focus)) return '';
    var groupLabels = METRIC_GROUP_LABELS;
    var groups = [];
    eps.forEach(function (ep, index) {
      var key = metricGroup(ep);
      var last = groups[groups.length - 1];
      if (!last || last.key !== key) {
        last = { key: key, items: [] };
        groups.push(last);
      }
      last.items.push({ ep: ep, index: index });
    });
    var options = groups.map(function (group) {
      var items = group.items.map(function (item) {
        var ep = item.ep;
        var text = ep.label || ep.title || ('第 ' + (item.index + 1) + ' 期');
        return '<option value="' + esc(episodeKey(ep, item.index)) + '"' +
          (item.index === selectedIndex ? ' selected' : '') + '>' + esc(text) + '</option>';
      }).join('');
      return '<optgroup label="' + esc(groupLabels[group.key] || '内容') + '">' + items + '</optgroup>';
    }).join('');
    var label = metric && metric.selectorLabel ? metric.selectorLabel : '期数';
    return '<label class="goal-episode"><span>' + esc(label) + '</span>' +
      '<select data-goal-episode="' + esc(goal.metric) + '">' + options + '</select></label>';
  }
  /* 内容浏览：分组由节目配置，物料单独放；默认爱奇艺六组 */
  var GOAL_BROWSER_GROUPS = ['main', 'pure', 'unreleased', 'extra', 'press', 'promo'];
  function metricBrowserGroups(metric) {
    var custom = metric && Array.isArray(metric.browserGroups) ? metric.browserGroups : null;
    var list = custom && custom.length ? custom : GOAL_BROWSER_GROUPS;
    var out = [];
    list.forEach(function (key) {
      if (METRIC_GROUPS.indexOf(key) >= 0 && out.indexOf(key) < 0) out.push(key);
    });
    return out;
  }
  function metricBrowserLabels(metric) {
    var custom = metric && metric.browserLabels && typeof metric.browserLabels === 'object' ? metric.browserLabels : null;
    if (!custom) return METRIC_GROUP_LABELS;
    var out = {};
    Object.keys(METRIC_GROUP_LABELS).forEach(function (key) {
      out[key] = custom[key] ? String(custom[key]) : METRIC_GROUP_LABELS[key];
    });
    return out;
  }
  function goalTitleHasFocus(ep) {
    return /刘耀文/.test([ep && ep.title, ep && ep.label, ep && ep.note, ep && ep.performers].join(' '));
  }
  function goalCardParts(ep) {
    var label = ep && ep.label ? String(ep.label).trim() : '';
    var title = ep && ep.title ? String(ep.title).trim() : label;
    if (!goalTitleHasFocus(ep)) return { kicker: '', topic: label || title };
    var kicker = '';
    var topic = title;
    var sep = title.indexOf('：');
    if (sep > 0) {
      kicker = title.slice(0, sep).trim();
      topic = title.slice(sep + 1).trim();
    }
    if (label && label !== title && topic.indexOf(label) < 0 && label.indexOf(topic) < 0) kicker = label;
    if (!topic) topic = label || title;
    if (metricGroup(ep) === 'pure') kicker = '';
    return { kicker: kicker, topic: topic };
  }
  function goalBrowserGroups(eps, groupKeys) {
    var keys = groupKeys && groupKeys.length ? groupKeys : GOAL_BROWSER_GROUPS;
    var out = {};
    keys.forEach(function (key) { out[key] = []; });
    (eps || []).forEach(function (ep, index) {
      var group = metricGroup(ep);
      if (group === 'material' || !out[group]) return;
      out[group].push({ ep: ep, index: index });
    });
    return out;
  }
  /* 默认定位到指定期数；改 goals.json 的 defaultEpisode 即可调整或撤销。 */
  function goalPreferredPick(goal, groups, groupKeys) {
    var want = goal && goal.defaultEpisode ? String(goal.defaultEpisode).trim() : '';
    if (!want) return null;
    var pools = [];
    (groupKeys || []).forEach(function (key) { pools = pools.concat(groups[key] || []); });
    for (var i = 0; i < pools.length; i++) {
      var ep = pools[i] && pools[i].ep;
      var label = ep && ep.label ? String(ep.label).trim() : '';
      var title = ep && ep.title ? String(ep.title).trim() : '';
      if (label === want || title.indexOf(want) === 0) {
        return { group: metricGroup(ep), item: pools[i] };
      }
    }
    return null;
  }
  function goalBrowserPick(goal, metric, eps) {
    var groupKeys = metricBrowserGroups(metric);
    var groups = goalBrowserGroups(eps, groupKeys);
    var metricKey = goal && goal.metric ? goal.metric : '';
    var savedGroup = metricKey ? goalGroupSelection[metricKey] : '';
    var savedKey = metricKey ? goalSelection[metricKey] : '';
    function findByKey(list) {
      for (var i = 0; i < list.length; i++) {
        if (episodeKey(list[i].ep, list[i].index) === savedKey) return list[i];
      }
      return null;
    }
    if (savedGroup && groups[savedGroup]) {
      var savedList = groups[savedGroup];
      return { group: savedGroup, item: findByKey(savedList) || savedList[0] || null };
    }
    var all = [];
    groupKeys.forEach(function (key) { all = all.concat(groups[key]); });
    var savedItem = findByKey(all);
    if (savedItem) return { group: metricGroup(savedItem.ep), item: savedItem };
    var preferred = goalPreferredPick(goal, groups, groupKeys);
    if (preferred) return preferred;
    if (groups.main && groups.main.length) return { group: 'main', item: groups.main[0] };
    if (groups.press && groups.press.length) return { group: 'press', item: groups.press[0] };
    var latest = null;
    all.forEach(function (item) {
      var t = Date.parse(item.ep && item.ep.capturedAt || '');
      if (!latest || (isFinite(t) && (!latest.time || t > latest.time))) {
        latest = { item: item, time: isFinite(t) ? t : 0 };
      }
    });
    if (latest) return { group: metricGroup(latest.item.ep), item: latest.item };
    return { group: 'main', item: null };
  }
  function goalTutorialHtml(goal) {
    if (!goal || goal.id !== 'ys2') return '';
    var tpl = document.getElementById('goalTutTpl');
    return tpl ? tpl.innerHTML : '';
  }
  function goalBrowserHtml(goal, metric, eps, picked) {
    var groupKeys = metricBrowserGroups(metric);
    var labels = metricBrowserLabels(metric);
    var groups = goalBrowserGroups(eps, groupKeys);
    var active = picked && picked.group ? picked.group : (groupKeys[0] || 'main');
    if (!groups[active]) active = groupKeys[0] || 'main';
    var selectedIndex = picked && picked.item ? picked.item.index : -1;
    var tabs = groupKeys.map(function (key) {
      var on = key === active;
      return '<button type="button" class="goal-browser-tab' + (on ? ' is-active' : '') + '"' +
        ' data-goal-group="' + esc(goal.metric) + '" data-group="' + key + '"' +
        ' role="tab" aria-selected="' + (on ? 'true' : 'false') + '">' + esc(labels[key] || METRIC_GROUP_LABELS[key]) + '</button>';
    }).join('');
    var items = groups[active] || [];
    var withTime = goal && goal.metric === 'ys2';
    if (withTime && active === 'main') {
      /* 正片期数按更新时间倒序；时间相同按列表靠后的期数在前；抢鲜等非期数内容排在期数之后。 */
      var numbered = [];
      var rest = [];
      items.forEach(function (item) {
        var text = String(item.ep.label || item.ep.title || '');
        (/^第\s*\d+\s*期/.test(text) ? numbered : rest).push(item);
      });
      numbered.sort(function (a, b) {
        var ta = goalCapturedTime(a.ep);
        var tb = goalCapturedTime(b.ep);
        if (ta !== tb) return tb - ta;
        /* 同一批采集时间相同时，列表靠后的更新期数排前面。 */
        return b.index - a.index;
      });
      items = numbered.concat(rest);
    }
    var cards = items.length ? items.map(function (item) {
      var ep = item.ep;
      var on = item.index === selectedIndex;
      var parts = goalCardParts(ep);
      var captured = withTime ? goalCapturedTime(ep) : 0;
      var title = goalTitleHasFocus(ep) ? (ep.title || ep.label || ('第 ' + (item.index + 1) + ' 期')) : (ep.label || ep.title || ('第 ' + (item.index + 1) + ' 期'));
      var jump = /^https?:\/\//i.test(String(ep.pageUrl || '')) ? String(ep.pageUrl) : '';
      return '<div class="goal-browser-item' + (jump ? ' has-jump' : '') + '">' +
        '<button type="button" class="goal-browser-card' + (on ? ' is-selected' : '') + '"' +
        ' data-goal-pick="' + esc(goal.metric) + '" data-goal-key="' + esc(episodeKey(ep, item.index)) + '"' +
        ' data-group="' + active + '" role="option" aria-selected="' + (on ? 'true' : 'false') + '"' +
        ' title="' + esc(title) + '">' +
        (parts.kicker ? '<span class="goal-browser-kicker">' + esc(parts.kicker) + '</span>' : '') +
        '<span class="goal-browser-title">' + esc(parts.topic) + '</span>' +
        (captured ? '<span class="goal-browser-time">更新 ' + esc(goalCapturedStamp(captured)) + '</span>' : '') +
        '</button>' +
        (jump ? '<a class="goal-browser-jump" href="' + esc(jump) + '" target="_blank" rel="noopener" title="打开节目页" aria-label="打开节目页">↗</a>' : '') +
        '</div>';
    }).join('') : '<div class="goal-browser-empty">这组还没有上线内容</div>';
    var groupHint = metric && metric.browserHints && metric.browserHints[active]
      ? String(metric.browserHints[active])
      : '';
    return '<div class="goal-browser" aria-label="节目内容分组">' +
      goalTutorialHtml(goal) +
      '<div class="goal-browser-tabs' + (groupKeys.length > 5 ? ' is-many' : '') + '" role="tablist">' + tabs + '</div>' +
      '<div class="goal-browser-rail' + (items.length === 1 ? ' is-single' : '') + '" role="listbox" aria-label="' + esc(labels[active] || '内容') + '">' + cards + '</div>' +
      (groupHint ? '<p class="goal-hint">' + esc(groupHint) + '</p>' : '') +
      '</div>';
  }
  function goalForMetric(metricKey) {
    var goals = goalsCache && Array.isArray(goalsCache.goals) ? goalsCache.goals : [];
    for (var i = 0; i < goals.length; i++) {
      if (goals[i] && goals[i].metric === metricKey) return goals[i];
    }
    return null;
  }
  function goalMaterialHtml(metric, eps, watchUrl) {
    var focus = metric && metric.focus ? String(metric.focus) : '';
    var items = (eps || []).filter(function (ep) { return metricGroup(ep) === 'material'; });
    if (!items.length) return '';
    var links = items.map(function (ep) {
      var label = ep.label || ep.title || '物料';
      var title = ep.title || label;
      var url = /^https?:\/\//i.test(String(ep.pageUrl || '')) ? String(ep.pageUrl) : '';
      return url && url !== watchUrl
        ? '<a href="' + esc(url) + '" target="_blank" rel="noopener" title="' + esc(title) + '">' + esc(label) + ' ↗</a>'
        : '<span title="' + esc(title) + '">' + esc(label) + '</span>';
    }).join('');
    return '<p class="goal-material"><span>物料' + (focus ? ' · <b>' + esc(focus) + '</b>：' : '') + '</span>' + links + '</p>';
  }
  /* ---------- 站内热度曲线 ---------- */
  function heatBj(ms) { return new Date(ms + 8 * 3600 * 1000); }
  function heatPad(n) { return n < 10 ? '0' + n : String(n); }
  function heatClock(ms, withDate) {
    var d = heatBj(ms);
    var hm = heatPad(d.getUTCHours()) + ':' + heatPad(d.getUTCMinutes());
    if (!withDate) return hm;
    return heatPad(d.getUTCMonth() + 1) + '-' + heatPad(d.getUTCDate()) + ' ' + hm;
  }
  function heatDayPoints(metric, offsetDays) {
    var bj = heatBj(Date.now());
    var start = Date.UTC(bj.getUTCFullYear(), bj.getUTCMonth(), bj.getUTCDate() + offsetDays) - 8 * 3600 * 1000;
    var end = start + 24 * 3600 * 1000;
    var list = metric && Array.isArray(metric.heatHistory) ? metric.heatHistory : [];
    var out = [];
    list.forEach(function (p) {
      var t = Date.parse(p && p.t);
      var v = Number(p && p.v);
      if (!isFinite(t) || !isFinite(v)) return;
      if (t < start || t >= end) return;
      out.push({ t: t, v: v, m: (t - start) / 60000 });
    });
    out.sort(function (a, b) { return a.m - b.m; });
    return out;
  }
  var HEAT_SERIES = [
    { key: 'today', label: '今日', offset: 0, color: '#2f6fed', fill: true },
    { key: 'prev', label: '前一日', offset: -1, color: '#d98a2b', fill: false },
    { key: 'week', label: '上周同一天', offset: -7, color: '#8a7bd8', fill: false }
  ];
  function heatSvg(series) {
    var W = 320, H = 112, L = 30, R = 8, T = 10, B = 18;
    var iw = W - L - R, ih = H - T - B;
    var lo = Infinity, hi = -Infinity;
    series.forEach(function (s) {
      s.pts.forEach(function (p) {
        if (p.v < lo) lo = p.v;
        if (p.v > hi) hi = p.v;
      });
    });
    if (!isFinite(lo)) return '';
    var pad = Math.max(2, Math.round((hi - lo) * 0.18));
    lo -= pad;
    hi += pad;
    if (hi - lo < 4) hi = lo + 4;
    function X(m) { return L + (m / 1440) * iw; }
    function Y(v) { return T + ih - (v - lo) / (hi - lo) * ih; }
    var grid = '';
    for (var g = 0; g < 3; g++) {
      var val = lo + (hi - lo) * g / 2;
      var gy = Y(val).toFixed(1);
      grid += '<line x1="' + L + '" y1="' + gy + '" x2="' + (W - R) + '" y2="' + gy + '" stroke="rgba(141,150,162,.22)" stroke-width="0.8" />';
      grid += '<text x="' + (L - 4) + '" y="' + (Number(gy) + 2.6).toFixed(1) + '" text-anchor="end" font-size="7.5" fill="#9a9da2">' + Math.round(val) + '</text>';
    }
    var xLabels = '';
    [0, 6, 12, 18, 24].forEach(function (hour, index) {
      var x = X(hour * 60).toFixed(1);
      var anchor = index === 0 ? 'start' : (index === 4 ? 'end' : 'middle');
      xLabels += '<text x="' + x + '" y="' + (H - 4) + '" text-anchor="' + anchor + '" font-size="7" fill="#9a9da2">' + heatPad(hour) + ':00</text>';
    });
    var paths = '';
    var dots = '';
    series.forEach(function (s) {
      var pts = s.pts;
      if (pts.length < 2) return;
      var line = pts.map(function (p) { return X(p.m).toFixed(1) + ',' + Y(p.v).toFixed(1); });
      if (s.fill) {
        var base = (T + ih).toFixed(1);
        var area = 'M' + X(pts[0].m).toFixed(1) + ' ' + Y(pts[0].v).toFixed(1);
        pts.forEach(function (p, i) {
          if (i) area += 'L' + X(p.m).toFixed(1) + ' ' + Y(p.v).toFixed(1);
        });
        area += 'L' + X(pts[pts.length - 1].m).toFixed(1) + ' ' + base +
          'L' + X(pts[0].m).toFixed(1) + ' ' + base + 'Z';
        paths += '<path d="' + area + '" fill="rgba(47,111,237,.10)" stroke="none" />';
      }
      paths += '<polyline points="' + line.join(' ') + '" fill="none" stroke="' + s.color + '" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" />';
      var last = pts[pts.length - 1];
      paths += '<circle cx="' + X(last.m).toFixed(1) + '" cy="' + Y(last.v).toFixed(1) + '" r="2.2" fill="' + s.color + '" />';
      pts.forEach(function (p, index) {
        var cx = X(p.m).toFixed(1);
        var cy = Y(p.v).toFixed(1);
        var text = s.label + ' ' + heatClock(p.t, true) + ' · ' + goalFormat(p.v);
        dots += '<circle class="gh-dot" data-k="' + esc(s.key) + '" data-i="' + index + '" cx="' + cx + '" cy="' + cy + '" r="1.2" fill="' + s.color + '" />';
        dots += '<circle class="gh-hit" cx="' + cx + '" cy="' + cy + '" r="6" fill="transparent"' +
          ' data-k="' + esc(s.key) + '" data-i="' + index + '"' +
          ' data-name="' + esc(s.label) + '" data-time="' + esc(heatClock(p.t, true)) + '"' +
          ' data-v="' + esc(goalFormat(p.v)) + '"><title>' + esc(text) + '</title></circle>';
      });
    });
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet" role="img" aria-label="爱奇艺站内热度曲线：今日、前一日、上周同一天">' +
      grid + xLabels + paths + dots + '</svg>';
  }
  function goalHeatBlock(goal, metric) {
    if (!metric || !Array.isArray(metric.heatHistory) || !metric.heatHistory.length) return '';
    var series = HEAT_SERIES.map(function (def) {
      var pts = heatDayPoints(metric, def.offset);
      return { def: def, pts: pts, last: pts.length ? pts[pts.length - 1] : null };
    });
    var html = '<div class="goal-heat" data-goal-heat="' + esc(goal.metric || '') + '">' +
      '<div class="goal-heat-head"><span class="goal-heat-title">爱奇艺站内热度曲线</span></div>' +
      '<div class="goal-heat-legend">' + series.map(function (s) {
        return '<span class="gh-item' + (s.last ? '' : ' is-empty') + '">' +
          '<i style="background:' + s.def.color + '"></i>' + s.def.label +
          '<b>' + (s.last ? goalFormat(s.last.v) : '—') + '</b></span>';
      }).join('') + '</div>';
    var drawable = series.filter(function (s) { return s.pts.length >= 2; });
    if (drawable.length) {
      html += '<div class="gh-chart">' +
        heatSvg(drawable.map(function (s) { return { pts: s.pts, color: s.def.color, fill: s.def.fill, key: s.def.key, label: s.def.label }; })) +
        '<div class="gh-tip" role="status" hidden></div></div>';
    } else {
      html += '<p class="goal-heat-empty">曲线积累中 · 每 30 分钟一个点，今日已记录 ' + series[0].pts.length + ' 个</p>';
    }
    var todayLast = series[0].last;
    html += '<div class="goal-heat-foot"><span>今日最新 <b>' + (todayLast ? goalFormat(todayLast.v) : '-') + '</b></span><span>' +
      (todayLast ? esc(heatClock(todayLast.t, true)) : '—') + '</span></div>';
    html += '</div>';
    return html;
  }
  /* 开播热度表：正片播出窗口内每 10 分钟一个点，展示增量 */
  function heatInt(value) {
    return String(Math.round(Number(value) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function heatDelta(value) {
    var n = Math.round(Number(value) || 0);
    return n > 0 ? '+' + heatInt(n) : heatInt(n);
  }
  function heatTableHtml(goal, data) {
    if (!goal || goal.metric !== 'ys2') return '';
    var entries = data && Array.isArray(data.broadcasts) ? data.broadcasts : [];
    entries = entries
      .filter(function (item) { return item && Array.isArray(item.points); })
      .map(function (item) {
        var points = item.points
          .map(function (p) {
            var t = Date.parse(p && p.t);
            var v = Number(p && p.v);
            return isFinite(t) && isFinite(v) ? { t: t, v: v } : null;
          })
          .filter(Boolean)
          .sort(function (a, b) { return a.t - b.t; });
        return { item: item, points: points };
      })
      .sort(function (a, b) { return (Date.parse(a.item.start || '') || 0) - (Date.parse(b.item.start || '') || 0); });
    var ready = entries.filter(function (entry) { return entry.points.length >= 2; });
    var latest = ready.length ? ready[ready.length - 1].item : null;
    var points = ready.length ? ready[ready.length - 1].points : [];
    if (points.length < 2) {
      var next = nextBroadcast();
      var nextText = next
        ? '下一场 ' + (heatBj(next.t).getUTCMonth() + 1) + '月' + heatBj(next.t).getUTCDate() + '日 ' + heatClock(next.t) + ' · ' + esc(next.short || '正片')
        : '以官方上线时间为准';
      return '<div class="goal-heat-table">' +
        '<p class="ght-title">开播热度数据</p>' +
        '<div class="ght-wrap"><table class="ght-table">' +
        '<thead><tr><th>时间</th><th>热度数值</th><th>较上一次增量</th><th>较开播累计增量</th></tr></thead>' +
        '<tbody><tr><td colspan="4" class="ght-empty">' + nextText + ' 开播后自动生成</td></tr></tbody>' +
        '</table></div>' +
        '<p class="ght-note">表格每天都展示；仅正片播出日采集并更新文件</p>' +
        '</div>';
    }
    var first = points[0].v;
    var rows = points.map(function (point, index) {
      var delta = index ? point.v - points[index - 1].v : null;
      var cumulative = point.v - first;
      var mark = index === 0 || index === points.length - 1 ? ' class="is-mark"' : '';
      return '<tr' + mark + '>' +
        '<td>' + esc(heatClock(point.t)) + '</td>' +
        '<td>' + heatInt(point.v) + '</td>' +
        '<td>' + (index ? heatDelta(delta) : '基准') + '</td>' +
        '<td>' + (index ? heatDelta(cumulative) : '0') + '</td>' +
        '</tr>';
    }).join('');
    var title = (latest.label ? String(latest.label) + ' · ' : '') + '开播热度数据（' + (function () {
      var d = heatBj(points[0].t);
      return (d.getUTCMonth() + 1) + '月' + d.getUTCDate() + '日 ';
    })() + heatClock(points[0].t) + '—' + heatClock(points[points.length - 1].t) + '）';
    return '<div class="goal-heat-table">' +
      '<p class="ght-title">' + esc(title) + '</p>' +
      '<div class="ght-wrap"><table class="ght-table">' +
      '<thead><tr><th>时间</th><th>热度数值</th><th>较上一次增量</th><th>较开播累计增量</th></tr></thead>' +
      '<tbody>' + rows + '</tbody>' +
      '</table></div>' +
      '<p class="ght-note">每天展示最近一场；仅正片播出日采集并更新文件</p>' +
      '</div>';
  }
  /* 下一场宇宙闪烁请注意2正片（北京时间） */
  function nextBroadcast() {
    if (typeof EVENTS === 'undefined' || !EVENTS) return null;
    var now = Date.now();
    var list = EVENTS.filter(function (ev) {
      return ev && ev.type === 'variety' && /宇宙闪烁请注意2/.test(ev.title || '') && /正片/.test(ev.title || '');
    }).map(function (ev) {
      var t = Date.parse(String(ev.date) + 'T' + (/^\d{2}:\d{2}$/.test(ev.time || '') ? ev.time : '12:00') + ':00+08:00');
      return { t: t, short: ev.short || '正片' };
    }).filter(function (item) { return isFinite(item.t) && item.t >= now - 300000; });
    list.sort(function (a, b) { return a.t - b.t; });
    return list.length ? list[0] : null;
  }

  /* 曲线节点：点按/悬停显示该点时间与热度 */
  function bindHeatTips(scope) {
    Array.prototype.forEach.call(scope.querySelectorAll('.gh-chart'), function (chart) {
      var svg = chart.querySelector('svg');
      var tip = chart.querySelector('.gh-tip');
      if (!svg || !tip) return;
      var activeDot = null;
      var activeHit = null;
      var pinned = false;
      function clear() {
        if (activeDot) activeDot.setAttribute('r', '1.2');
        activeDot = null;
        activeHit = null;
        pinned = false;
        tip.hidden = true;
      }
      function show(hit) {
        if (!hit) return;
        var vb = svg.viewBox && svg.viewBox.baseVal;
        var W = vb && vb.width ? vb.width : 320;
        var H = vb && vb.height ? vb.height : 112;
        if (activeDot) activeDot.setAttribute('r', '1.2');
        var dot = svg.querySelector('.gh-dot[data-k="' + hit.getAttribute('data-k') + '"][data-i="' + hit.getAttribute('data-i') + '"]');
        if (dot) { dot.setAttribute('r', '3'); activeDot = dot; }
        activeHit = hit;
        tip.innerHTML = '<span class="gh-tip-k">' + esc(hit.getAttribute('data-name')) + '</span>' +
          '<b>' + esc(hit.getAttribute('data-v')) + '</b>' +
          '<span class="gh-tip-t">' + esc(hit.getAttribute('data-time')) + '</span>';
        tip.style.left = Math.max(10, Math.min(90, Number(hit.getAttribute('cx')) / W * 100)) + '%';
        tip.style.top = (Number(hit.getAttribute('cy')) / H * 100) + '%';
        tip.hidden = false;
      }
      svg.addEventListener('click', function (event) {
        var rect = svg.getBoundingClientRect();
        if (!rect.width) return;
        var vb = svg.viewBox && svg.viewBox.baseVal;
        var W = vb && vb.width ? vb.width : 320;
        var H = vb && vb.height ? vb.height : 112;
        var x = (event.clientX - rect.left) / rect.width * W;
        var y = (event.clientY - rect.top) / rect.height * H;
        var best = null;
        var bestD = Infinity;
        Array.prototype.forEach.call(svg.querySelectorAll('.gh-hit'), function (hit) {
          var dx = Number(hit.getAttribute('cx')) - x;
          var dy = Number(hit.getAttribute('cy')) - y;
          var d = dx * dx + dy * dy * 0.35;
          if (d < bestD) { bestD = d; best = hit; }
        });
        if (!best || bestD > 1600) { clear(); return; }
        if (best === activeHit && pinned) { clear(); return; }
        show(best);
        pinned = true;
      });
      chart.addEventListener('mouseleave', function () { if (!pinned) clear(); });
      Array.prototype.forEach.call(svg.querySelectorAll('.gh-hit'), function (hit) {
        hit.addEventListener('mouseenter', function () { if (!pinned) show(hit); });
      });
    });
  }

  /* ---------- 外务热度看板 + 团建任务卡（feat/external-heat） ---------- */
  var TEAM_BUILD_URL = './team-build.json';
  var XH_MAX_DAYS = 14;
  var XH_COLOR_SELECTED = '#2f6fed';
  var XH_COLOR_PREV = '#d98a2b';
  var xhState = { selected: '', grid: true, compare: false };
  var teamBuildCache = null;

  function xhNum(value) {
    var n = Number(value);
    if (!isFinite(n)) return '—';
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function xhValue(value) {
    if (value === null || typeof value === 'undefined' || value === '') return '—';
    var n = Number(value);
    return isFinite(n) ? xhNum(n) : '—';
  }
  function xhDayKey(ms) {
    var d = new Date(ms + 8 * 3600 * 1000);
    return d.getUTCFullYear() + '-' + heatPad(d.getUTCMonth() + 1) + '-' + heatPad(d.getUTCDate());
  }
  function xhTodayKey() { return xhDayKey(Date.now()); }
  function xhDayStart(key) {
    var parts = String(key || '').split('-');
    if (parts.length !== 3) return NaN;
    return Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])) - 8 * 3600 * 1000;
  }
  function xhDayAdd(key, offset) {
    var start = xhDayStart(key);
    return isFinite(start) ? xhDayKey(start + offset * 86400000) : key;
  }
  function xhWeekday(key) {
    var start = xhDayStart(key);
    return isFinite(start) ? '日一二三四五六'.charAt(new Date(start + 8 * 3600 * 1000).getUTCDay()) : '';
  }
  function xhDayShort(key) {
    var start = xhDayStart(key);
    if (!isFinite(start)) return key || '';
    var d = new Date(start + 8 * 3600 * 1000);
    return heatPad(d.getUTCMonth() + 1) + '-' + heatPad(d.getUTCDate());
  }
  function xhDayChip(key) {
    var md = xhDayShort(key);
    if (key === xhTodayKey()) return '今天 ' + md;
    if (key === xhDayAdd(xhTodayKey(), -1)) return '昨天 ' + md;
    return md + ' 周' + xhWeekday(key);
  }
  function xhDayFull(key) {
    var start = xhDayStart(key);
    if (!isFinite(start)) return key || '';
    var d = new Date(start + 8 * 3600 * 1000);
    return d.getUTCFullYear() + '-' + heatPad(d.getUTCMonth() + 1) + '-' + heatPad(d.getUTCDate()) + ' 周' + xhWeekday(key);
  }
  function xhParsePoints(metric) {
    var list = metric && Array.isArray(metric.heatHistory) ? metric.heatHistory : [];
    var out = [];
    list.forEach(function (p) {
      var t = Date.parse(p && p.t);
      var v = Number(p && p.v);
      if (!isFinite(t) || !isFinite(v)) return;
      out.push({ t: t, v: v });
    });
    out.sort(function (a, b) { return a.t - b.t; });
    return out;
  }
  /* 热度按半小时展示：每个整点/半点只取最接近该时刻的一条真实采样；不插值、不估算。 */
  function xhHalfHour(points) {
    var slots = {};
    var order = [];
    (points || []).forEach(function (p) {
      var boundary = Math.round((p.t + 8 * 3600 * 1000) / 1800000) * 1800000 - 8 * 3600 * 1000;
      var cur = slots[boundary];
      if (!cur) { slots[boundary] = p; order.push(boundary); }
      else if (Math.abs(p.t - boundary) < Math.abs(cur.t - boundary)) { slots[boundary] = p; }
    });
    order.sort(function (a, b) { return a - b; });
    return order.map(function (key) { return slots[key]; });
  }
  function xhDayPoints(all, key) {
    var start = xhDayStart(key);
    if (!isFinite(start)) return [];
    var end = start + 86400000;
    return all.filter(function (p) { return p.t >= start && p.t < end; })
      .map(function (p) { return { t: p.t, v: p.v, m: (p.t - start) / 60000 }; });
  }
  function xhDays(all) {
    var seen = {};
    var days = [];
    all.forEach(function (p) {
      var key = xhDayKey(p.t);
      if (!seen[key]) { seen[key] = 1; days.push(key); }
    });
    days.sort(function (a, b) { return xhDayStart(b) - xhDayStart(a); });
    var today = xhTodayKey();
    if (days.indexOf(today) < 0) days.unshift(today);
    return days.slice(0, XH_MAX_DAYS);
  }
  function xhLast(pts) { return pts && pts.length ? pts[pts.length - 1] : null; }
  function xhPeak(pts) {
    var max = null;
    (pts || []).forEach(function (p) { if (max === null || p.v > max) max = p.v; });
    return max;
  }
  function xhNearestByMinute(pts, minute, tolerance) {
    var best = null;
    var bestD = tolerance + 1;
    (pts || []).forEach(function (p) {
      var d = Math.abs(p.m - minute);
      if (d <= tolerance && d < bestD) { best = p; bestD = d; }
    });
    return best;
  }
  function xhDeltaText(delta) {
    if (delta === null || typeof delta === 'undefined' || !isFinite(Number(delta))) {
      return { text: '—', cls: 'is-empty' };
    }
    var n = Math.round(Number(delta));
    return { text: (n > 0 ? '+' : '') + xhNum(n), cls: n > 0 ? 'is-up' : (n < 0 ? 'is-down' : '') };
  }
  function xhStats(all, selected) {
    var selPts = xhDayPoints(all, selected);
    var prevPts = xhDayPoints(all, xhDayAdd(selected, -1));
    var latest = xhLast(selPts);
    var delta = null;
    var deltaFrom = null;
    if (latest) {
      var match = xhNearestByMinute(prevPts, latest.m, 15);
      if (match) { delta = latest.v - match.v; deltaFrom = match; }
    }
    return {
      current: latest ? latest.v : null,
      latest: latest,
      selectedPeak: xhPeak(selPts),
      prevPeak: xhPeak(prevPts),
      historyPeak: xhPeak(all),
      delta: delta,
      deltaFrom: deltaFrom
    };
  }
  function xhMedianInterval(series) {
    var gaps = [];
    series.forEach(function (s) {
      for (var i = 1; i < s.pts.length; i++) {
        var d = s.pts[i].t - s.pts[i - 1].t;
        if (d > 0) gaps.push(d);
      }
    });
    if (!gaps.length) return 0;
    gaps.sort(function (a, b) { return a - b; });
    return gaps[Math.floor(gaps.length / 2)];
  }
  function xhSplit(pts, gapMs) {
    var segs = [];
    var cur = [];
    (pts || []).forEach(function (p) {
      if (cur.length && p.t - cur[cur.length - 1].t > gapMs) { segs.push(cur); cur = []; }
      cur.push(p);
    });
    if (cur.length) segs.push(cur);
    return segs;
  }
  function xhChart(series, opts) {
    opts = opts || {};
    var W = 340, H = 150, L = 32, R = 10, T = 11, B = 21;
    var iw = W - L - R;
    var ih = H - T - B;
    var allPts = [];
    series.forEach(function (s) { allPts = allPts.concat(s.pts || []); });
    if (!allPts.length) return '';
    var lo = Infinity;
    var hi = -Infinity;
    allPts.forEach(function (p) { if (p.v < lo) lo = p.v; if (p.v > hi) hi = p.v; });
    var pad = Math.max(2, Math.round((hi - lo) * 0.18));
    lo -= pad;
    hi += pad;
    if (hi - lo < 4) hi = lo + 4;
    function X(m) { return L + (Math.max(0, Math.min(1440, m)) / 1440) * iw; }
    function Y(v) { return T + ih - (v - lo) / (hi - lo) * ih; }
    var grid = '';
    if (opts.grid !== false) {
      for (var g = 0; g < 3; g++) {
        var val = lo + (hi - lo) * g / 2;
        var gy = Y(val).toFixed(1);
        grid += '<line x1="' + L + '" y1="' + gy + '" x2="' + (W - R) + '" y2="' + gy + '" stroke="rgba(141,150,162,.26)" stroke-width="0.8" />';
      }
      [0, 6, 12, 18, 24].forEach(function (hour) {
        var gx = X(hour * 60).toFixed(1);
        grid += '<line x1="' + gx + '" y1="' + T + '" x2="' + gx + '" y2="' + (T + ih) + '" stroke="rgba(141,150,162,.16)" stroke-width="0.7" />';
      });
    }
    var axis = '';
    for (var a = 0; a < 3; a++) {
      var av = lo + (hi - lo) * a / 2;
      axis += '<text x="' + (L - 4) + '" y="' + (Number(Y(av).toFixed(1)) + 2.6).toFixed(1) + '" text-anchor="end" font-size="7.5" fill="#9a9da2">' + Math.round(av) + '</text>';
    }
    [0, 6, 12, 18, 24].forEach(function (hour, index) {
      var anchor = index === 0 ? 'start' : (index === 4 ? 'end' : 'middle');
      axis += '<text x="' + X(hour * 60).toFixed(1) + '" y="' + (H - 4) + '" text-anchor="' + anchor + '" font-size="7.5" fill="#9a9da2">' + heatPad(hour) + ':00</text>';
    });
    var gapMs = Math.max(75 * 60000, xhMedianInterval(series.filter(function (s) { return s.pts.length > 1; })) * 2.5);
    var paths = '';
    var dots = '';
    var lit = false;
    series.forEach(function (s, si) {
      var pts = s.pts || [];
      var segs = xhSplit(pts, gapMs);
      segs.forEach(function (seg) {
        lit = true;
        if (s.fill && seg.length >= 2) {
          var base = (T + ih).toFixed(1);
          var area = 'M' + X(seg[0].m).toFixed(1) + ' ' + base;
          seg.forEach(function (p) { area += 'L' + X(p.m).toFixed(1) + ' ' + Y(p.v).toFixed(1); });
          area += 'L' + X(seg[seg.length - 1].m).toFixed(1) + ' ' + base + 'Z';
          paths += '<path d="' + area + '" fill="' + s.color + '" fill-opacity=".10" stroke="none" />';
        }
        if (seg.length >= 2) {
          var line = seg.map(function (p) { return X(p.m).toFixed(1) + ',' + Y(p.v).toFixed(1); });
          paths += '<polyline points="' + line.join(' ') + '" fill="none" stroke="' + s.color + '" stroke-width="' + (s.width || 1.7) + '" stroke-linejoin="round" stroke-linecap="round" />';
        }
      });
      pts.forEach(function (p, index) {
        var cx = X(p.m).toFixed(1);
        var cy = Y(p.v).toFixed(1);
        dots += '<circle class="xh-dot" data-k="' + esc(s.key) + '" data-i="' + index + '" cx="' + cx + '" cy="' + cy + '" r="' + (pts.length === 1 ? 2.6 : 1.5) + '" fill="' + s.color + '" />';
        dots += '<circle class="xh-hit" cx="' + cx + '" cy="' + cy + '" r="7" fill="transparent"' +
          ' data-k="' + esc(s.key) + '" data-i="' + index + '"' +
          ' data-name="' + esc(s.tipLabel || s.label) + '" data-time="' + esc(heatClock(p.t, true)) + '"' +
          ' data-v="' + esc(xhNum(p.v)) + '"><title>' + esc((s.tipLabel || s.label) + ' ' + heatClock(p.t, true) + ' · ' + xhNum(p.v)) + '</title></circle>';
      });
    });
    if (!lit && !dots) return '';
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet" role="img" aria-label="' + esc(opts.aria || '日内热度曲线') + '">' +
      grid + axis + paths + dots + '</svg>';
  }
  function xhBindTips(scope) {
    Array.prototype.forEach.call(scope.querySelectorAll('.xh-chart'), function (chart) {
      var svg = chart.querySelector('svg');
      var tip = chart.querySelector('.xh-tip');
      if (!svg || !tip) return;
      var activeDot = null;
      var activeHit = null;
      var pinned = false;
      function clear() {
        if (activeDot) activeDot.setAttribute('r', activeDot.getAttribute('data-r') || '1.5');
        activeDot = null;
        activeHit = null;
        pinned = false;
        tip.hidden = true;
      }
      function show(hit) {
        if (!hit) return;
        var vb = svg.viewBox && svg.viewBox.baseVal;
        var W = vb && vb.width ? vb.width : 340;
        var H = vb && vb.height ? vb.height : 150;
        if (activeDot) activeDot.setAttribute('r', activeDot.getAttribute('data-r') || '1.5');
        var dot = svg.querySelector('.xh-dot[data-k="' + hit.getAttribute('data-k') + '"][data-i="' + hit.getAttribute('data-i') + '"]');
        if (dot) {
          if (!dot.getAttribute('data-r')) dot.setAttribute('data-r', dot.getAttribute('r'));
          dot.setAttribute('r', '3.4');
          activeDot = dot;
        }
        activeHit = hit;
        tip.innerHTML = '<i>' + esc(hit.getAttribute('data-name')) + '</i> <b>' + esc(hit.getAttribute('data-v')) + '</b> <i>' + esc(hit.getAttribute('data-time')) + '</i>';
        tip.style.left = Math.max(15, Math.min(85, Number(hit.getAttribute('cx')) / W * 100)) + '%';
        tip.style.top = Math.max(14, Math.min(92, Number(hit.getAttribute('cy')) / H * 100)) + '%';
        tip.hidden = false;
      }
      svg.addEventListener('click', function (event) {
        var rect = svg.getBoundingClientRect();
        if (!rect.width) return;
        var vb = svg.viewBox && svg.viewBox.baseVal;
        var W = vb && vb.width ? vb.width : 340;
        var H = vb && vb.height ? vb.height : 150;
        var x = (event.clientX - rect.left) / rect.width * W;
        var y = (event.clientY - rect.top) / rect.height * H;
        var best = null;
        var bestD = Infinity;
        Array.prototype.forEach.call(svg.querySelectorAll('.xh-hit'), function (hit) {
          var dx = Number(hit.getAttribute('cx')) - x;
          var dy = Number(hit.getAttribute('cy')) - y;
          var d = dx * dx + dy * dy * 0.35;
          if (d < bestD) { bestD = d; best = hit; }
        });
        if (!best || bestD > 1400) { clear(); return; }
        if (best === activeHit && pinned) { clear(); return; }
        show(best);
        pinned = true;
      });
      chart.addEventListener('mouseleave', function () { if (!pinned) clear(); });
      Array.prototype.forEach.call(svg.querySelectorAll('.xh-hit'), function (hit) {
        hit.addEventListener('mouseenter', function () { if (!pinned) show(hit); });
      });
    });
  }
  function xhSeriesLegend(defs) {
    return '<div class="xh-legend">' + defs.map(function (s) {
      var last = xhLast(s.pts);
      return '<span class="' + (last ? '' : 'is-empty') + '"><i style="background:' + s.color + '"></i>' + esc(s.label) + ' <b>' + (last ? xhNum(last.v) : '—') + '</b></span>';
    }).join('') + '</div>';
  }
  function xhRenderBoard() {
    var board = document.getElementById('xhBoard');
    if (!board) return;
    var metrics = (goalMetrics && goalMetrics.items) || {};
    var all = xhHalfHour(xhParsePoints(metrics.ys2));
    var days = xhDays(all);
    var today = xhTodayKey();
    if (!xhState.selected || !isFinite(xhDayStart(xhState.selected)) || xhState.selected > today) {
      if (xhDayPoints(all, today).length) {
        xhState.selected = today;
      } else {
        var pick = '';
        for (var di = 0; di < days.length; di++) {
          if (xhDayPoints(all, days[di]).length >= 2) { pick = days[di]; break; }
        }
        xhState.selected = pick || today;
      }
    }
    var minDay = days.length ? days[days.length - 1] : xhState.selected;
    if (xhState.selected < minDay) xhState.selected = minDay;
    if (xhState.selected > today) xhState.selected = today;
    var selected = xhState.selected;
    var stats = xhStats(all, selected);
    var selPts = xhDayPoints(all, selected);
    var prevPts = xhDayPoints(all, xhDayAdd(selected, -1));
    var delta = xhDeltaText(stats.delta);
    var currentText = stats.current === null ? '—' : xhNum(stats.current);
    var stale = !!(selected === today && stats.latest && Date.now() - stats.latest.t > 40 * 60 * 1000);
    var statusText = stats.latest
      ? (selected === today
          ? (stale ? '数据延迟 · ' + heatClock(stats.latest.t) : '更新于 ' + heatClock(stats.latest.t, true))
          : '所选日截至 ' + heatClock(stats.latest.t, true))
      : '所选日暂无采样';
    var datePick =
      '<div class="xh-datebar">' +
        '<label class="xh-datepick" aria-label="选择查看日期">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><rect x="3.5" y="4.8" width="17" height="15.7" rx="2.4"/><path d="M3.5 9.2h17M8 2.8v3.8M16 2.8v3.8"/></svg>' +
          '<input type="date" id="xhDateInput" value="' + esc(selected) + '" min="' + esc(minDay) + '" max="' + esc(today) + '">' +
        '</label>' +
        '<span class="xh-datehint">对比 ' + esc(xhDayShort(xhDayAdd(selected, -1))) + '</span>' +
      '</div>';
    var trendSeries = [
      { key: 'selected', label: '所选日 ' + xhDayShort(selected), tipLabel: '所选日', color: XH_COLOR_SELECTED, width: 1.8, fill: true, pts: selPts },
      { key: 'prev', label: '前一天 ' + xhDayShort(xhDayAdd(selected, -1)), tipLabel: '前一天', color: XH_COLOR_PREV, width: 1.4, fill: false, pts: prevPts }
    ];
    var trendChart = (selPts.length || prevPts.length)
      ? xhChart(trendSeries, { grid: xhState.grid, aria: '宇宙闪烁请注意2 所选日与前一天日内热度曲线' })
      : '';
    var trendEmpty = trendChart ? '' : '<p class="xh-empty">所选日与前一天均无采样点。</p>';
    var insuff = selPts.length === 1 ? '<p class="xh-note">所选日目前只有 1 个采样点，暂不足以成线。</p>' : '';

    var detailPts = selPts.slice().sort(function (a, b) { return b.t - a.t; });
    var priorByT = {};
    var prior = null;
    all.slice().sort(function (a, b) { return a.t - b.t; }).forEach(function (p) {
      priorByT[p.t] = prior;
      prior = p;
    });
    var rows = detailPts.map(function (p) {
      var prev = priorByT[p.t] || null;
      var adj = prev ? p.v - prev.v : null;
      var adjText = xhDeltaText(adj);
      var same = xhNearestByMinute(prevPts, p.m, 15);
      var sameText = xhDeltaText(same ? p.v - same.v : null);
      return '<tr><td>' + esc(heatClock(p.t)) + '</td><td>' + xhNum(p.v) + '</td>' +
        '<td class="' + adjText.cls + '">' + adjText.text + '</td>' +
        (xhState.compare ? '<td class="' + sameText.cls + '">' + sameText.text + '</td>' : '') +
        '</tr>';
    }).join('');
    if (!rows) {
      rows = '<tr><td colspan="' + (xhState.compare ? 4 : 3) + '" class="xh-empty-cell">该日暂无采样。</td></tr>';
    }

    board.hidden = false;
    board.innerHTML =
      '<section class="card xh-card xh-overview">' +
        '<div class="xh-card-head"><div><h3>宇宙闪烁请注意2 · 热度看板</h3>' +
          '<p class="xh-card-sub">爱奇艺站内公开热度 · 按半小时采样呈现</p></div>' +
          '<span class="xh-status' + (stale ? ' is-stale' : '') + '"' + (stale ? ' title="最近一次成功采样已超过 40 分钟未更新，可能采集延迟"' : '') + '>' + esc(statusText) + '</span></div>' +
        '<div class="xh-now">' +
          '<div class="xh-now-main"><span class="xh-now-label">' + (selected === today ? '当前热度' : '所选日最新') + '</span>' +
            '<div class="xh-now-value' + (stats.current === null ? ' is-empty' : '') + '">' + currentText + '</div>' +
            '<div class="xh-now-delta"><span>较前一日同期 <b class="' + delta.cls + '">' + delta.text + '</b></span></div></div>' +
        '</div>' +
        '<div class="xh-mini">' +
          '<div class="xh-mini-item"><span class="xh-mini-label">' + esc(xhDayShort(xhDayAdd(selected, -1))) + ' 峰值</span><span class="xh-mini-value' + (stats.prevPeak === null ? ' is-empty' : '') + '">' + xhValue(stats.prevPeak) + '</span></div>' +
          '<div class="xh-mini-item"><span class="xh-mini-label">' + esc(xhDayShort(selected)) + ' 峰值</span><span class="xh-mini-value' + (stats.selectedPeak === null ? ' is-empty' : '') + '">' + xhValue(stats.selectedPeak) + '</span></div>' +
          '<div class="xh-mini-item"><span class="xh-mini-label">历史峰值</span><span class="xh-mini-value' + (stats.historyPeak === null ? ' is-empty' : '') + '">' + xhValue(stats.historyPeak) + '</span></div>' +
        '</div>' +
        '<p class="xh-note">同期差值匹配前一日 ±15 分钟内最近采样；当前值、峰值与涨幅均按半小时采样点计算；无匹配显示「—」，不做估算。</p>' +
      '</section>' +
      '<section class="card xh-card xh-trend">' +
        '<div class="xh-card-head"><div><h4>日内走势</h4><p class="xh-card-sub">' + esc(xhDayShort(selected)) + ' 对比 ' + esc(xhDayShort(xhDayAdd(selected, -1))) + '</p></div>' +
          '<label class="xh-switch"><input type="checkbox" id="xhGridToggle"' + (xhState.grid ? ' checked' : '') + '><span class="xh-switch-track"></span>网格线</label></div>' +
        datePick +
        xhSeriesLegend(trendSeries) +
        (trendChart ? '<div class="xh-chart">' + trendChart + '<div class="xh-tip" role="status" hidden></div></div>' : trendEmpty) +
        insuff +
        '<p class="xh-note">断点处不连线；热度每 30 分钟取最接近整点/半点的真实采样，缺采处如实断开。</p>' +
      '</section>' +
      '<section class="card xh-card xh-detail">' +
        '<div class="xh-card-head"><div><h4>每日明细</h4><p class="xh-card-sub">' + esc(xhDayFull(selected)) + ' · ' + selPts.length + ' 个半小时点</p></div>' +
          '<button type="button" class="xh-compare' + (xhState.compare ? ' is-on' : '') + '" id="xhCompareBtn" aria-pressed="' + (xhState.compare ? 'true' : 'false') + '">与前一日对比</button></div>' +
        '<div class="xh-table-wrap"><table class="xh-table"><thead><tr><th>时间</th><th>热度值</th><th>相邻时刻变化</th>' +
          (xhState.compare ? '<th>同时刻变化</th>' : '') + '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
        '<p class="xh-note">按时间倒序展示；每 30 分钟取最接近整点/半点的真实采样。「相邻时刻变化」为与上一个半小时采样之差（可跨日），无更早采样显示「—」。' +
          (xhState.compare ? '「同时刻变化」为与前一日 ±15 分钟内最近采样之差，无匹配显示「—」。' : '') + '</p>' +
      '</section>';

    var dateInput = document.getElementById('xhDateInput');
    if (dateInput) {
      dateInput.addEventListener('change', function () {
        var value = String(dateInput.value || '');
        if (!isFinite(xhDayStart(value))) { dateInput.value = selected; return; }
        if (value > today) value = today;
        if (value < minDay) value = minDay;
        dateInput.value = value;
        xhState.selected = value;
        xhRenderBoard();
      });
    }
    var gridToggle = document.getElementById('xhGridToggle');
    if (gridToggle) {
      gridToggle.addEventListener('change', function () {
        xhState.grid = !!gridToggle.checked;
        xhRenderBoard();
      });
    }
    var compareBtn = document.getElementById('xhCompareBtn');
    if (compareBtn) {
      compareBtn.addEventListener('click', function () {
        xhState.compare = !xhState.compare;
        xhRenderBoard();
      });
    }
    xhBindTips(board);
  }

  function xhTeamUrl(value) {
    var url = String(value == null ? '' : value).trim();
    if (/^https?:\/\//i.test(url)) return url;
    if (url.slice(0, 2) !== '//' && /^(?:\.{1,2}\/|\/)?[\w./%?=&-]+$/.test(url)) return url;
    return '';
  }
  function xhTextList(value) {
    if (Array.isArray(value)) {
      return value.map(function (item) { return String(item == null ? '' : item).trim(); }).filter(Boolean);
    }
    var one = String(value == null ? '' : value).trim();
    return one ? [one] : [];
  }
  function xhTeamTarget(value) {
    if (typeof value === 'number' && isFinite(value)) return xhNum(value);
    return String(value == null ? '' : value).trim();
  }
  function xhTeamLinks(item) {
    var tutorials = item && Array.isArray(item.tutorials) ? item.tutorials : [];
    var out = tutorials.map(function (t) {
      if (!t || !t.name) return '';
      var url = xhTeamUrl(t.url);
      if (!url) return '<span class="tb-link is-missing">' + esc(t.name) + ' · 待补充</span>';
      return '<a class="tb-link" href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(t.name) + '</a>';
    }).filter(Boolean);
    return out.length ? out.join('') : '<span class="tb-link is-missing">挂播 / 弹幕教程待补充</span>';
  }
  function xhTeamBody(item) {
    var purpose = String(item && item.purpose || '').trim();
    var actions = xhTextList(item && item.actions);
    var notes = xhTextList(item && item.notes);
    var target = xhTeamTarget(item && item.targetHeat);
    var cover = xhTeamUrl(item && (item.cover || item.image));
    var parts = '';
    if (purpose) parts += '<p class="tb-purpose">' + esc(purpose) + '</p>';
    if (actions.length) {
      parts += '<div class="tb-block"><h5>主要操作</h5><ul>' + actions.map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('') + '</ul></div>';
    }
    if (target || notes.length) {
      parts += '<div class="tb-block"><h5>目标热度</h5><p class="tb-target">' + esc(target || '待定') + (target ? '<em>站内热度</em>' : '') + '</p></div>';
    }
    if (notes.length) {
      parts += '<div class="tb-block"><h5>注意事项</h5><ul>' + notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul></div>';
    }
    if (cover) parts += '<img class="tb-cover" src="' + esc(cover) + '" alt="" loading="lazy" decoding="async">';
    parts += '<div class="tb-links">' + xhTeamLinks(item) + '</div>';
    return parts;
  }
  function xhTeamHasContent(item) {
    return !!(item && (item.theme || item.time || item.purpose || item.targetHeat || (Array.isArray(item.actions) && item.actions.length)));
  }
  function xhRenderTeamBuild(data) {
    var wrap = document.getElementById('teamBuild');
    if (!wrap) return;
    var enabled = !data || data.enabled !== false;
    var active = data && xhTeamHasContent(data.active) ? data.active : null;
    var pending = data && Array.isArray(data.pending) ? data.pending.filter(xhTeamHasContent) : [];
    if (!enabled || (!active && !pending.length)) {
      wrap.hidden = true;
      wrap.innerHTML = '';
      return;
    }
    var updated = data && data.meta && data.meta.updatedAt ? String(data.meta.updatedAt) : '';
    var sample = !!(data && data.meta && data.meta.sample);
    var activeHtml = '';
    if (active) {
      activeHtml = '<article class="card tb-card tb-active">' +
        '<div class="tb-top"><span class="tb-badge">当前团建</span>' +
          (active.time ? '<span class="tb-time">' + esc(active.time) + '</span>' : '') +
          (sample ? '<span class="tb-sample-tag">示例配置</span>' : '') + '</div>' +
        (active.theme ? '<h4 class="tb-theme">' + esc(active.theme) + '</h4>' : '') +
        xhTeamBody(active) +
        (updated ? '<p class="tb-updated">配置更新于 ' + esc(updated) + '</p>' : '') +
      '</article>';
    } else {
      activeHtml = '<p class="tb-none card">当前暂无进行中的团建，下方为待团建。</p>';
    }
    var pendingHtml = '';
    if (pending.length) {
      pendingHtml = '<section class="tb-pending" aria-label="待团建">' +
        '<div class="tb-pending-head"><h4>待团建</h4><span>' + pending.length + ' 条 · 点击展开</span></div>' +
        pending.map(function (item) {
          return '<details class="tb-item">' +
            '<summary>' +
              (item.time ? '<span class="tb-item-time">' + esc(item.time) + '</span>' : '') +
              '<span class="tb-item-theme">' + esc(item.theme || '未命名团建') + '</span>' +
              '<i class="tb-item-chevron" aria-hidden="true"></i>' +
            '</summary>' +
            '<div class="tb-item-body">' + xhTeamBody(item) + '</div>' +
          '</details>';
        }).join('') +
      '</section>';
    }
    wrap.hidden = false;
    wrap.innerHTML = '<div class="tb-head"><h3>团建任务</h3><p class="xh-card-sub">当前团建置顶展开，待团建点击查看；文案与链接来自 team-build.json</p></div>' +
      activeHtml + pendingHtml;
  }

  function goalTiers(base) {
    var out = [];
    var v = Number(base);
    if (!isFinite(v) || v <= 0) return out;
    for (var i = 0; i < 20; i++) { out.push(v); v *= 2; }
    return out;
  }
  function goalPercentText(pct, hasCurrent) {
    if (!hasCurrent) return '—';
    if (pct <= 0) return '0%';
    if (pct >= 100) return '100%';
    return (pct >= 10 ? pct.toFixed(0) : pct >= 1 ? pct.toFixed(1) : pct.toFixed(2)) + '%';
  }
  function buildGoalTargets(rows) {
    var map = {};
    (rows || []).forEach(function (row) {
      var goalId = String(row && row.goal_id || '');
      var epKey = String(row && row.episode_key || '');
      var metric = String(row && row.metric || '');
      var target = Number(row && row.target);
      if (!goalId || !epKey || !metric || !isFinite(target) || target <= 0) return;
      map[goalId] = map[goalId] || {};
      map[goalId][epKey] = map[goalId][epKey] || {};
      map[goalId][epKey][metric] = Math.floor(target);
    });
    return map;
  }
  function goalTargetEpisodeKey(ep) {
    return String((ep && (ep.tvId || ep.key)) || '');
  }
  function goalTargetValue(goal, selected, metric) {
    if (!goal || !goal.id || !metric) return 0;
    var epKey = goalTargetEpisodeKey(selected);
    if (!epKey) return 0;
    var map = goalTargets[String(goal.id)] && goalTargets[String(goal.id)][epKey];
    var n = map ? Number(map[metric]) : 0;
    return isFinite(n) && n > 0 ? n : 0;
  }
  function loadGoalTargets() {
    if (typeof antiConfigured !== 'function' || !antiConfigured() || !window.fetch) return Promise.resolve();
    var url = GOAL_TARGETS_URL + '?select=goal_id,episode_key,metric,target';
    return fetch(url, { cache: 'no-store', headers: { apikey: SUPABASE_CONFIG.key } })
      .then(function (response) { return response.ok ? response.json() : null; })
      .then(function (rows) {
        if (!rows) return;
        goalTargets = buildGoalTargets(rows);
        if (goalsCache) renderGoals(goalsCache);
        renderGoalTaskAdminTabs(goalDbRows);
      })
      .catch(function () {});
  }
  function goalBarCapturedAt(selected, key) {
    if (!selected) return '';
    if (key === 'danmaku') return selected.danmakuCapturedAt || '';
    if (key === 'comments') return selected.commentCapturedAt || '';
    return '';
  }
  /* 今日涨幅：读取采集脚本写入的当日基线（北京时间）。 */
  function goalShanghaiDay() {
    var d = new Date(Date.now() + 8 * 60 * 60 * 1000);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  function goalDailyDelta(selected, key, mode) {
    if (!selected || !key) return null;
    var base = selected.dailyBase;
    if (!base || String(base.day || '') !== goalShanghaiDay()) return null;
    var baseRaw = key === 'danmaku' && mode === 'sum' ? base.danmakuSum : base[key];
    if (baseRaw === null || typeof baseRaw === 'undefined' || baseRaw === '') return null;
    var from = Number(baseRaw);
    var to = goalMetricRaw(selected, key, mode);
    if (!isFinite(from) || to === null || to < from) return null;
    return to - from;
  }
  /* 周期增量：读取采集脚本写入的 samples，旧快照用 prev* 合成样本兜底。 */
  function goalSampleSeries(selected, key, mode) {
    if (!selected || (key !== 'danmaku' && key !== 'comments')) return [];
    var out = [];
    var sumMode = key === 'danmaku' && mode === 'sum';
    var samples = Array.isArray(selected.samples) ? selected.samples : [];
    samples.forEach(function (sample) {
      if (!sample || typeof sample !== 'object') return;
      var at = Date.parse((key === 'comments' ? sample.tc : sample.td) || sample.t || '');
      var raw = key === 'comments' ? sample.c : (sumMode ? sample.ds : sample.d);
      var value = Number(raw);
      if (!isFinite(at) || raw === null || typeof raw === 'undefined' || !isFinite(value) || value < 0) return;
      out.push({ t: at, v: value });
    });
    var prevKey = key === 'comments' ? 'prevComments' : (sumMode ? 'prevDanmakuSum' : 'prevDanmaku');
    var prevAtKey = key === 'comments' ? 'prevCommentsCapturedAt' : 'prevDanmakuCapturedAt';
    var nowAtKey = key === 'comments' ? 'commentCapturedAt' : 'danmakuCapturedAt';
    var prevRaw = selected[prevKey];
    var prevValue = Number(prevRaw);
    var prevAt = Date.parse(selected[prevAtKey] || '');
    if (isFinite(prevAt) && prevRaw !== null && typeof prevRaw !== 'undefined' && isFinite(prevValue) && prevValue >= 0) {
      out.push({ t: prevAt, v: prevValue });
    }
    var nowRaw = sumMode ? selected.danmakuSum : selected[key];
    var nowValue = Number(nowRaw);
    var nowAt = Date.parse(selected[nowAtKey] || '');
    if (isFinite(nowAt) && nowRaw !== null && typeof nowRaw !== 'undefined' && isFinite(nowValue) && nowValue >= 0) {
      out.push({ t: nowAt, v: nowValue });
    }
    out.sort(function (a, b) { return a.t - b.t; });
    var dedup = [];
    out.forEach(function (point) {
      var last = dedup[dedup.length - 1];
      if (last && last.t === point.t) dedup[dedup.length - 1] = point;
      else dedup.push(point);
    });
    return dedup;
  }
  function goalPeriodDelta(selected, key, period, mode) {
    if (!selected || (key !== 'danmaku' && key !== 'comments')) return null;
    var series = goalSampleSeries(selected, key, mode);
    if (!series.length) return { value: null, spanMs: 0, period: period, missing: true };
    var nowPoint = series[series.length - 1];
    var older = series.filter(function (point) { return point.t < nowPoint.t; });
    if (!older.length) return { value: null, spanMs: 0, period: period, missing: true };
    var periodMs = PC_DELTA_MS[period] || PC_DELTA_MS['1h'];
    var maxAge = Math.max(periodMs * 1.5, 15 * 60 * 1000);
    var target = nowPoint.t - periodMs;
    var candidate = null;
    var nearest = null;
    var nearestDistance = Infinity;
    var sampleTolerance = 5 * 60 * 1000;
    older.forEach(function (point) {
      if (nowPoint.t - point.t > maxAge) return;
      var distance = Math.abs(point.t - target);
      if (distance <= sampleTolerance && distance < nearestDistance) {
        nearest = point;
        nearestDistance = distance;
      }
      if (point.t <= target && (!candidate || point.t > candidate.t)) candidate = point;
    });
    /* 采样点落在整十分钟附近，目标时刻可能刚好错开几秒；
       优先用离目标最近的 ±5 分钟采样点，避免回退到更早一档（如把 1 小时取成 1 小时 10 分钟）。
       这里只比较时间，不改变 valid / sum 的字段选择，两个口径各自使用对应的值。 */
    if (nearest) candidate = nearest;
    if (!candidate) {
      /* 采样不足一个周期时，用时间上最接近目标的老样本，标注真实间隔。 */
      older.forEach(function (point) {
        if (nowPoint.t - point.t > maxAge) return;
        if (!candidate || point.t < candidate.t) candidate = point;
      });
    }
    if (!candidate) return { value: null, spanMs: 0, period: period, missing: true };
    var diff = nowPoint.v - candidate.v;
    if (!isFinite(diff) || diff < 0) return { value: null, spanMs: 0, period: period, missing: true };
    return { value: diff, spanMs: nowPoint.t - candidate.t, period: period, missing: false };
  }
  function goalSpanText(ms) {
    if (!(ms > 0)) return '上次';
    var min = Math.max(1, Math.round(ms / 60000));
    if (min < 60) return min + '分钟';
    var hour = Math.round(min / 60);
    if (hour < 36) return hour + '小时';
    return Math.round(hour / 24) + '天';
  }
  function goalBarState(bar, selected, goal) {
    var mode = pcDanmakuMode(goal && goal.id);
    var raw = goalMetricRaw(selected, bar && bar.key, mode);
    var period = goal && goal.id ? pcForGoal(goal.id).deltaPeriod : PC_DEFAULTS.deltaPeriod;
    var delta = goalPeriodDelta(selected, bar && bar.key, period, mode);
    var dailyDelta = goalDailyDelta(selected, bar && bar.key, mode);
    var hasCurrent = raw !== null;
    var current = hasCurrent ? raw : 0;
    var custom = goalTargetValue(goal, selected, bar && bar.key);
    if (custom > 0) {
      return {
        tiers: [custom], current: current, hasCurrent: hasCurrent, next: custom, prev: 0,
        reached: hasCurrent && current >= custom,
        capturedAt: goalBarCapturedAt(selected, bar && bar.key),
        delta: delta,
        deltaPeriod: period,
        dailyDelta: dailyDelta,
        pct: hasCurrent ? Math.max(0, Math.min(100, (current / custom) * 100)) : 0
      };
    }
    var tiers = goalTiers(bar && bar.base);
    var next = tiers.length ? tiers[0] : null;
    var prev = 0;
    var reached = false;
    if (hasCurrent && tiers.length) {
      for (var i = 0; i < tiers.length; i++) {
        if (current < tiers[i]) { next = tiers[i]; break; }
        prev = tiers[i];
        next = null;
      }
      if (next === null) {
        reached = true;
        next = tiers[tiers.length - 1];
        prev = tiers.length > 1 ? tiers[tiers.length - 2] : 0;
      }
    }
    var pct = 0;
    if (hasCurrent && next) {
      pct = Math.max(0, Math.min(100, (current / next) * 100));
    }
    return { tiers: tiers, current: current, hasCurrent: hasCurrent, next: next, prev: prev, reached: reached, pct: pct, capturedAt: goalBarCapturedAt(selected, bar && bar.key), delta: delta, deltaPeriod: period, dailyDelta: dailyDelta };
  }
  function goalBarHtml(bar, state, unit) {
    if (!bar || !bar.key) return '';
    var label = bar.label || bar.key;
    var target = state.next ? goalFormat(state.next) + unit : '—';
    var exact = state.hasCurrent ? goalExact(state.current) : '-';
    var tip = label + ' ' + exact + unit + (state.capturedAt ? ' · ' + goalCaptured(state.capturedAt) : '');
    var deltaHtml = '';
    if (bar.key === 'danmaku' || bar.key === 'comments') {
      var periodLabel = PC_DELTA_LABEL[state.deltaPeriod] || '1 小时';
      var deltaValue = state.delta && typeof state.delta.value === 'number' ? state.delta.value : null;
      if (deltaValue !== null) {
        var span = goalSpanText(state.delta.spanMs);
        var deltaTip = '近 ' + periodLabel + '（实际 ' + span + '） +' + goalExact(deltaValue) + unit +
          (state.dailyDelta > 0 ? ' · 今日 +' + goalExact(state.dailyDelta) + unit : '');
        deltaHtml = '<span class="goal-delta" title="' + esc(deltaTip) + '">' + span +
          (deltaValue > 0 ? ' +' : ' ') + goalExact(deltaValue) + '</span>';
      } else {
        deltaHtml = '<span class="goal-delta is-empty" title="近 ' + esc(periodLabel) + '暂无足够采样">—</span>';
      }
    }
    return '<div class="goal-bar-row">' +
      '<div class="goal-bar-head"><span class="goal-bar-label">' + esc(label) + '</span>' +
      '<span class="goal-bar-num" title="' + esc(tip) + '"><b>' + exact + '</b>' +
      '<em>/</em><i>' + target + '</i>' +
      (state.reached ? '<span class="is-reached">已达成</span>' : '') + '</span>' +
      '<span class="goal-pct' + (state.hasCurrent ? '' : ' is-empty') + '">' +
      goalPercentText(state.pct, state.hasCurrent) + '</span>' +
      deltaHtml + '</div>' +
      '<div class="goal-track" role="progressbar" aria-label="' + esc(label) + '进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(state.pct) + '">' +
      '<span class="goal-fill" style="width:' + state.pct.toFixed(1) + '%"></span>' +
      '</div></div>';
  }
  var GOAL_TASK_KEY = 'manyue.goal.tasks.v1';
  var GOAL_TASK_DAY_KEY = GOAL_TASK_KEY + '.date';
  function goalTodayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function goalTaskEntryDay(entry) {
    if (!entry || entry === 1 || entry === true) return '';
    return String(entry.d || '');
  }
  function goalTaskChecked(entry, resetStart, resetEnd) {
    if (!entry) return false;
    var day = goalTaskEntryDay(entry);
    var start = String(resetStart || '');
    var end = String(resetEnd || '');
    var today = goalTodayKey();
    if (!start && !end) return day === today;
    var inRange = (!start || today >= start) && (!end || today <= end);
    return inRange ? day === today : true;
  }
  function loadGoalTasks() {
    try {
      var map = JSON.parse(localStorage.getItem(GOAL_TASK_KEY) || '{}') || {};
      var storedDay = localStorage.getItem(GOAL_TASK_DAY_KEY) || goalTodayKey();
      var changed = false;
      Object.keys(map).forEach(function (key) {
        if (map[key] === 1 || map[key] === true) {
          map[key] = { d: storedDay };
          changed = true;
        }
      });
      if (localStorage.getItem(GOAL_TASK_DAY_KEY) !== goalTodayKey()) {
        localStorage.setItem(GOAL_TASK_DAY_KEY, goalTodayKey());
      }
      if (changed) {
        try { localStorage.setItem(GOAL_TASK_KEY, JSON.stringify(map)); } catch (e) {}
      }
      return map;
    } catch (e) { return {}; }
  }
  function saveGoalTasks(map) {
    try { localStorage.setItem(GOAL_TASK_KEY, JSON.stringify(map)); } catch (e) {}
  }
  var goalDbRows = [];
  var goalDbLoaded = false;
  var goalDbError = '';
  var goalDbVisibleSig = '';
  function goalDbDate(value) {
    if (!value) return null;
    var d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }
  function goalDbWindowLabel(row) {
    var start = goalDbDate(row && row.starts_at);
    var end = goalDbDate(row && row.ends_at);
    function short(d) {
      return pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    }
    if (start && end) return short(start) + ' – ' + short(end);
    if (start) return short(start) + ' 起';
    if (end) return '到 ' + short(end);
    return '长期';
  }
  function goalDbWindowState(row, now) {
    now = now || new Date();
    var start = goalDbDate(row && row.starts_at);
    var end = goalDbDate(row && row.ends_at);
    if (start && now < start) return 'wait';
    if (end && now > end) return 'end';
    return 'live';
  }
  function goalDbVisible(row, now) {
    if (!row || row.active === false) return false;
    var state = goalDbWindowState(row, now);
    return state === 'live';
  }
  function goalTaskImages(value) {
    var list = value;
    if (typeof list === 'string') {
      try { list = JSON.parse(list); } catch (e) { list = []; }
    }
    if (!Array.isArray(list)) return [];
    return list.map(function (item) {
      var src = typeof item === 'string' ? item : (item && (item.src || item.url)) || '';
      return /^https?:\/\//i.test(String(src)) ? String(src) : '';
    }).filter(function (src) { return !!src; });
  }
  function goalDbTask(row) {
    var steps = String(row && row.steps || '').split(/\r?\n/).map(function (line) {
      return line.trim();
    }).filter(function (line) { return !!line; });
    var state = goalDbWindowState(row);
    return {
      id: 'db:' + String(row.id || ''),
      label: String(row.title || ''),
      jump: String(row.url || ''),
      action: String(row.action_label || ''),
      steps: steps,
      note: String(row.note || ''),
      images: goalTaskImages(row.images),
      bold: row.is_bold === true,
      red: row.is_red === true,
      checkin: row.is_checkin !== false,
      resetStart: String(row.reset_start || ''),
      resetEnd: String(row.reset_end || ''),
      progressMetrics: taskProgressParse(row.progress_metrics),
      badge: goalDbWindowLabel(row) === '长期' ? '' : '限时',
      badgeTitle: goalDbWindowLabel(row) === '长期' ? '' : goalDbWindowLabel(row)
    };
  }
  function goalDbForGoal(goalId) {
    function sortOrder(row) {
      var byDb = Number(row && row.sort_order);
      return isFinite(byDb) ? byDb : 0;
    }
    /* 任务顺序只认 goal_tasks.sort_order（在「任务」页维护）。
       旧的 module_items['goal-tasks'] 只保留在数据里，不再参与排序或隐藏。 */
    return goalDbRows.filter(function (row) {
      return row && row.goal_id === goalId && String(row.title || '').trim() && goalDbVisible(row);
    }).sort(function (a, b) {
      return sortOrder(a) - sortOrder(b);
    });
  }
  function goalDbSignature() {
    var now = new Date();
    return goalDbRows.filter(function (row) {
      return row && row.title && goalDbVisible(row, now);
    }).map(function (row) {
      return String(row.id || '');
    }).sort().join('|');
  }
  function goalTaskKey(goal, taskId) {
    return (goal.id || '') + '|' + taskId;
  }
  function goalUpdateTag(date) {
    var s = String(date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
    var dayKey = function (d) {
      return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    };
    var now = new Date();
    if (s === dayKey(now)) return '今天';
    if (s === dayKey(new Date(now.getTime() + 86400000))) return '明天';
    return s.slice(5).replace('-', '/');
  }
  function goalUpdateRow(item, kind) {
    if (!item || !/^https?:\/\//i.test(String(item.url || ''))) return '';
    var tag = goalUpdateTag(item.date) || (kind === 'next' ? '待更新' : '最新');
    var label = String(item.label || '');
    var text = String(item.text || item.title || '');
    var body = label && text && label !== text
      ? '<b>' + esc(label) + '</b> · ' + esc(text)
      : esc(label || text);
    return '<a class="goal-update' + (kind === 'next' ? ' is-next' : '') + '" href="' + esc(String(item.url)) + '" target="_blank" rel="noopener">' +
      '<span class="goal-update-tag">' + esc(tag) + '</span>' +
      '<span class="goal-update-text">' + body + '</span>' +
      '<span class="goal-update-arrow">' + (kind === 'next' ? '预告 ↗' : '去看看 ↗') + '</span>' +
    '</a>';
  }
  function goalUpdatesHtml(metric) {
    if (!metric) return '';
    var rows = goalUpdateRow(metric.next, 'next');
    if (!rows) return '';
    return '<div class="goal-updates" aria-label="节目动态">' + rows + '</div>';
  }
  function goalLatestEpisode(episodes) {
    var latest = null;
    (episodes || []).forEach(function (ep) {
      if (!ep || metricGroup(ep) === 'material') return;
      var t = Date.parse(ep.capturedAt || '');
      if (!latest || (isFinite(t) && (!latest.time || t > latest.time))) {
        latest = { ep: ep, time: isFinite(t) ? t : 0 };
      }
    });
    return latest ? latest.ep : null;
  }
  function goalWatchTarget(metric, episodes, selected) {
    var latest = metric && metric.latest;
    if (latest && /^https?:\/\//i.test(String(latest.url || ''))) {
      return { url: String(latest.url), label: latest.label || latest.title || '最新内容', latest: true };
    }
    var latestEp = goalLatestEpisode(episodes);
    var ep = selected || latestEp;
    if (!ep) return null;
    var url = /^https?:\/\//i.test(String(ep.pageUrl || '')) ? String(ep.pageUrl) : '';
    if (!url) return null;
    return { url: url, label: ep.label || ep.title || '最新内容', latest: ep === latestEp };
  }
  function goalWatchHtml(target) {
    if (!target) return '';
    var prefix = target.latest ? '看最新 · ' : '看所选 · ';
    return '<a class="goal-watch" href="' + esc(target.url) + '" target="_blank" rel="noopener">' +
      '<span>' + esc(prefix + target.label) + '</span><span class="goal-watch-arrow">观看 ↗</span></a>';
  }
  function goalTaskHtml(goal, tasks) {
    var map = loadGoalTasks();
    var done = 0;
    var checkinTotal = 0;
    var items = tasks.map(function (task) {
      var key = goalTaskKey(goal, task.id);
      var checkin = task.checkin !== false;
      var checked = checkin && goalTaskChecked(map[key], task.resetStart, task.resetEnd);
      if (checkin) {
        checkinTotal++;
        if (checked) done++;
      }
      var actions = '';
      var jumpUrl = String(task.jump || '');
      if (/^https?:\/\//i.test(jumpUrl)) {
        var jumpLabel = String(task.action || '').trim();
        actions += jumpLabel
          ? '<a class="goal-task-jump" href="' + esc(jumpUrl) + '" target="_blank" rel="noopener" title="' + esc(jumpLabel) + '">' + esc(jumpLabel) + '<span class="goal-task-arrow" aria-hidden="true">↗</span></a>'
          : '<a class="goal-task-jump is-icon" href="' + esc(jumpUrl) + '" target="_blank" rel="noopener" title="打开链接" aria-label="打开链接">↗</a>';
      }
      (Array.isArray(task.links) ? task.links : []).forEach(function (link) {
        if (link && /^https?:\/\//i.test(String(link.url || ''))) {
          actions += '<a href="' + esc(String(link.url)) + '" target="_blank" rel="noopener">' + esc(link.name || '跳转') + '</a>';
        }
      });
      var steps = Array.isArray(task.steps) ? task.steps.filter(function (s) { return s; }) : [];
      if (steps.length) {
        actions += '<button type="button" class="goal-task-how" aria-expanded="false">怎么做</button>';
      }
      var images = Array.isArray(task.images) ? task.images.filter(function (src) { return !!src; }) : [];
      if (images.length) {
        var tutorialName = (task.label || '任务') + ' · 教程';
        var tutorialImages = images.map(function (src) { return { src: src, alt: tutorialName + ' 图' }; });
        actions += '<button type="button" class="goal-task-tutorial" data-routine-images="' +
          esc(JSON.stringify(tutorialImages)) + '" data-routine-title="' + esc(tutorialName) + '">查看教程</button>';
      }
      var text = '<span class="goal-task-text' + (task.bold ? ' is-bold' : '') + (task.red ? ' is-red' : '') + '">' + esc(task.label) + (task.badge ? '<span class="goal-task-badge" title="' + esc(task.badgeTitle || '') + '">' + esc(task.badge) + '</span>' : '') + '</span>';
      var flower = checkin && String(task.id || '').indexOf('db:') === 0 ? flowerSlotHtml(String(task.id).slice(3)) : '';
      var noteText = String(task.note || '').trim();
      var noteButton = noteText
        ? '<button type="button" class="goal-task-note-toggle" data-task-note aria-expanded="false" aria-label="这个任务有什么用" title="这个任务有什么用">' + NOTE_ICON_SVG + '</button>'
        : '';
      var check = checkin
        ? '<label class="goal-task-check"><input type="checkbox" data-goal-key="' + esc(key) + '" aria-label="' + esc(task.label) + '"' + (checked ? ' checked' : '') + '>' + text + flower + '</label>'
        : '<span class="goal-task-check is-static"><span class="goal-task-dot" aria-hidden="true"></span>' + text + '</span>';
      var progress = task.progressMetrics && task.progressMetrics.length ? taskProgressHtml(task.id, task.progressMetrics) : '';
      return '<li class="goal-task' + (checkin ? '' : ' is-readonly') + '" data-goal-task-key="' + esc(key) + '">' +
        '<div class="goal-task-main">' +
        check + noteButton +
        (actions ? '<span class="goal-task-actions">' + actions + '</span>' : '') +
        '</div>' + progress +
        (noteText ? '<div class="goal-task-note" hidden><p>' + esc(noteText) + '</p></div>' : '') +
        (steps.length ? '<div class="goal-task-steps" hidden><ol>' + steps.map(function (step) { return '<li>' + esc(step) + '</li>'; }).join('') + '</ol></div>' : '') +
        '</li>';
    }).join('');
    var count = checkinTotal ? '<span class="goal-tasks-count">' + done + ' / ' + checkinTotal + '</span>' : '';
    var list = tasks.length
      ? '<ul class="goal-task-list">' + items + '</ul>'
      : '<p class="goal-task-empty">任务还在整理，先看看最新内容。</p>';
    return '<section class="goal-tasks" aria-label="需要完成的任务">' +
      '<div class="goal-tasks-head"><h5>需要完成的任务</h5>' + count + '</div>' +
      list +
      '</section>';
  }
  /* ---------- 卡片背景图：用户本地选择，不上传、只存本机 ---------- */
  var GOAL_BG_KEY = 'manyue.goal.bg.v1';
  var SILVER_HEART_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 20.1C7.2 16.3 4 13.5 4 9.8 4 7.1 6.1 5 8.7 5c1.4 0 2.7.6 3.3 1.7C12.6 5.6 13.9 5 15.3 5 17.9 5 20 7.1 20 9.8c0 3.7-3.2 6.5-8 10.3z" fill="none" stroke="#9aa1a9" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  var SILVER_HEART_FILLED_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 20.1C7.2 16.3 4 13.5 4 9.8 4 7.1 6.1 5 8.7 5c1.4 0 2.7.6 3.3 1.7C12.6 5.6 13.9 5 15.3 5 17.9 5 20 7.1 20 9.8c0 3.7-3.2 6.5-8 10.3z" fill="#cfd4da" stroke="#8d949c" stroke-width="1.1" stroke-linejoin="round"/><path d="M8.9 6.6c-1.2 0-2.2 1-2.2 2.2 0 .5.1.9.3 1.3" fill="none" stroke="#ffffff" stroke-opacity=".85" stroke-width="1.3" stroke-linecap="round"/></svg>';
  var GOAL_BG_ICON = SILVER_HEART_ICON;
  function goalBgMap() {
    try {
      var map = JSON.parse(localStorage.getItem(GOAL_BG_KEY) || '{}');
      return map && typeof map === 'object' ? map : {};
    } catch (e) { return {}; }
  }
  function goalBgFor(goalId) {
    var url = goalBgMap()[goalId];
    return typeof url === 'string' && /^data:image\//.test(url) ? url : '';
  }
  function goalBgEncode(img, maxSide, quality) {
    var scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    var width = Math.max(1, Math.round(img.width * scale));
    var height = Math.max(1, Math.round(img.height * scale));
    var canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#0a0d14';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', quality);
  }
  function goalBgPrepare(file, done) {
    if (!/^image\//.test(String(file.type || ''))) { alert('请选择图片文件。'); return; }
    if (file.size > 12 * 1024 * 1024) { alert('图片超过 12MB，请换一张小一点的。'); return; }
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        var url = goalBgEncode(img, 1280, 0.82);
        if (url.length > 900000) url = goalBgEncode(img, 900, 0.72);
        if (url.length > 900000) url = goalBgEncode(img, 720, 0.6);
        done(url);
      };
      img.onerror = function () { alert('这张图读取失败，换一张试试。'); };
      img.src = String(reader.result);
    };
    reader.onerror = function () { alert('这张图读取失败，换一张试试。'); };
    reader.readAsDataURL(file);
  }
  function goalBgSave(goalId, url) {
    var map = goalBgMap();
    map[goalId] = url;
    try {
      localStorage.setItem(GOAL_BG_KEY, JSON.stringify(map));
      return true;
    } catch (e) {
      alert('本机存储空间不足，背景没有保存。换一张更小的图，或先移除其它卡片的背景。');
      return false;
    }
  }
  function goalBgRemove(goalId) {
    var map = goalBgMap();
    if (!map[goalId]) return;
    delete map[goalId];
    try { localStorage.setItem(GOAL_BG_KEY, JSON.stringify(map)); } catch (e) {}
  }
  function applyGoalBackgrounds() {
    Array.prototype.forEach.call(document.querySelectorAll('.goal-card[data-goal-card]'), function (card) {
      var id = card.getAttribute('data-goal-card');
      /* 本机选择的背景优先；没有本机背景时使用后台发布的节目卡背景。 */
      var url = goalBgFor(id);
      var local = !!url;
      if (!url) url = pcForGoal(id).background || '';
      if (url) {
        card.classList.add('has-local-bg');
        card.style.setProperty('--goal-bg', 'url("' + String(url).replace(/"/g, '%22') + '")');
      } else {
        card.classList.remove('has-local-bg');
        card.style.removeProperty('--goal-bg');
      }
      var clear = card.querySelector('[data-goal-bg-clear]');
      if (clear) clear.hidden = !local;
      var pick = card.querySelector('[data-goal-bg]');
      if (pick) pick.hidden = !!url;
    });
  }
  var goalBgInput = null;
  function goalBgPick(goalId) {
    if (!goalBgInput) {
      goalBgInput = document.createElement('input');
      goalBgInput.type = 'file';
      goalBgInput.accept = 'image/*';
      goalBgInput.style.display = 'none';
      goalBgInput.addEventListener('change', function () {
        var file = goalBgInput.files && goalBgInput.files[0];
        var id = goalBgInput.getAttribute('data-goal');
        goalBgInput.value = '';
        if (!file || !id) return;
        goalBgPrepare(file, function (url) {
          if (goalBgSave(id, url)) applyGoalBackgrounds();
        });
      });
      document.body.appendChild(goalBgInput);
    }
    goalBgInput.setAttribute('data-goal', goalId);
    goalBgInput.click();
  }
  document.addEventListener('click', function (event) {
    var clear = event.target.closest ? event.target.closest('[data-goal-bg-clear]') : null;
    if (clear) {
      event.preventDefault();
      goalBgRemove(clear.getAttribute('data-goal-bg-clear'));
      applyGoalBackgrounds();
      return;
    }
    var btn = event.target.closest ? event.target.closest('[data-goal-bg]') : null;
    if (!btn) return;
    event.preventDefault();
    goalBgPick(btn.getAttribute('data-goal-bg'));
  });

  /* ---------- 其余大卡片：本机封面照 ---------- */
  var CARD_BG_KEY = 'manyue.card.bg.v1';
  var CARD_BG_SELECTOR = '.selected-hot-card, .xh-card, .board-card, .focus-card, .spot-card, .record-card, .index-card, .routine-card, .records-card, .puzzle-card, .cal-card';
  var CARD_BG_PICK_ICON = SILVER_HEART_ICON;
  var cardBgCache = null;
  var cardBgTimer = 0;
  function cardBgMap() {
    if (cardBgCache) return cardBgCache;
    try {
      var map = JSON.parse(localStorage.getItem(CARD_BG_KEY) || '{}');
      cardBgCache = map && typeof map === 'object' ? map : {};
    } catch (e) { cardBgCache = {}; }
    return cardBgCache;
  }
  function cardBgSave(key, url) {
    var map = cardBgMap();
    map[key] = url;
    try {
      localStorage.setItem(CARD_BG_KEY, JSON.stringify(map));
      return true;
    } catch (e) {
      delete map[key];
      alert('本机存储空间不足，背景没有保存。换一张更小的图，或先移除其它背景。');
      return false;
    }
  }
  function cardBgRemove(key) {
    var map = cardBgMap();
    if (!map[key]) return;
    delete map[key];
    try { localStorage.setItem(CARD_BG_KEY, JSON.stringify(map)); } catch (e) {}
  }
  function cardBgKey(el) {
    var showCard = el.getAttribute('data-show-card');
    if (showCard) return 'show:' + showCard;
    var parts = [];
    var node = el;
    for (var depth = 0; depth < 4 && node && node !== document.body; depth++) {
      var seg = node.tagName.toLowerCase();
      if (node.id) {
        seg += '#' + node.id;
      } else if (node.classList.length) {
        var cls = Array.prototype.slice.call(node.classList).filter(function (name) { return name.indexOf('is-') !== 0; }).slice(0, 2);
        if (cls.length) seg += '.' + cls.join('.');
      }
      var parent = node.parentElement;
      if (parent) {
        var same = Array.prototype.filter.call(parent.children, function (child) { return child.tagName === node.tagName; });
        seg += '[' + same.indexOf(node) + ']';
      }
      parts.unshift(seg);
      node = parent;
    }
    return parts.join('>');
  }
  function ensureCardBgTools(card) {
    var tools = card.querySelector(':scope > .card-bg-tools');
    if (tools) return tools;
    tools = document.createElement('div');
    tools.className = 'card-bg-tools';
    var pick = document.createElement('button');
    pick.type = 'button';
    pick.className = 'card-bg-btn';
    pick.setAttribute('data-card-bg-pick', '');
    pick.title = '设置背景照片（只存在本机）';
    pick.setAttribute('aria-label', '设置背景照片（只存在本机）');
    pick.innerHTML = CARD_BG_PICK_ICON;
    var clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'card-bg-btn is-clear';
    clear.setAttribute('data-card-bg-clear', '');
    clear.title = '移除背景照片';
    clear.setAttribute('aria-label', '移除背景照片');
    clear.innerHTML = SILVER_HEART_FILLED_ICON;
    clear.hidden = true;
    tools.appendChild(pick);
    tools.appendChild(clear);
    card.insertBefore(tools, card.firstChild);
    return tools;
  }
  function applyCardBg(card) {
    var key = card.getAttribute('data-card-bg');
    if (!key) return;
    var url = cardBgMap()[key];
    var valid = typeof url === 'string' && /^data:image\//.test(url);
    var cover = card.querySelector(':scope > .local-bg-cover');
    var tools = ensureCardBgTools(card);
    if (valid) {
      if (!cover) {
        cover = document.createElement('div');
        cover.className = 'local-bg-cover';
        card.insertBefore(cover, tools.nextSibling);
      }
      if (cover.getAttribute('data-url') !== url) {
        cover.style.backgroundImage = 'url("' + url + '")';
        cover.setAttribute('data-url', url);
      }
      card.classList.add('has-card-bg');
    } else {
      if (cover) cover.remove();
      card.classList.remove('has-card-bg');
    }
    var clear = tools.querySelector('[data-card-bg-clear]');
    if (clear) clear.hidden = !valid;
    var pick = tools.querySelector('[data-card-bg-pick]');
    if (pick) pick.hidden = valid;
  }
  function setupCardBgs(root) {
    var scope = root && root.querySelectorAll ? root : document;
    var cards = scope.querySelectorAll(CARD_BG_SELECTOR);
    Array.prototype.forEach.call(cards, function (card) {
      if (card.classList.contains('goal-card')) return;
      if (!card.getAttribute('data-card-bg')) card.setAttribute('data-card-bg', cardBgKey(card));
      applyCardBg(card);
    });
  }
  function scheduleCardBgs() {
    if (cardBgTimer) return;
    cardBgTimer = setTimeout(function () {
      cardBgTimer = 0;
      setupCardBgs(document);
    }, 120);
  }
  var cardBgInput = null;
  function cardBgPick(key) {
    if (!cardBgInput) {
      cardBgInput = document.createElement('input');
      cardBgInput.type = 'file';
      cardBgInput.accept = 'image/*';
      cardBgInput.style.display = 'none';
      cardBgInput.addEventListener('change', function () {
        var file = cardBgInput.files && cardBgInput.files[0];
        var current = cardBgInput.getAttribute('data-key');
        cardBgInput.value = '';
        if (!file || !current) return;
        goalBgPrepare(file, function (url) {
          if (cardBgSave(current, url)) setupCardBgs(document);
        });
      });
      document.body.appendChild(cardBgInput);
    }
    cardBgInput.setAttribute('data-key', key);
    cardBgInput.click();
  }
  document.addEventListener('click', function (event) {
    if (!event.target.closest) return;
    var clear = event.target.closest('[data-card-bg-clear]');
    if (clear) {
      var card = clear.closest('[data-card-bg]');
      if (!card) return;
      event.preventDefault();
      cardBgRemove(card.getAttribute('data-card-bg'));
      applyCardBg(card);
      return;
    }
    var pick = event.target.closest('[data-card-bg-pick]');
    if (!pick) return;
    var host = pick.closest('[data-card-bg]');
    if (!host) return;
    event.preventDefault();
    cardBgPick(host.getAttribute('data-card-bg'));
  });
  function dropTabBgKeys() {
    var map = cardBgMap();
    var changed = false;
    Object.keys(map).forEach(function (key) {
      if (key.indexOf('program:') === 0 || key.indexOf('goaltab:') === 0) {
        delete map[key];
        changed = true;
      }
    });
    if (changed) {
      try { localStorage.setItem(CARD_BG_KEY, JSON.stringify(map)); } catch (e) {}
    }
  }
  function bootCardBgs() {
    dropTabBgKeys();
    setupCardBgs(document);
    if (!window.MutationObserver) return;
    new MutationObserver(function (records) {
      for (var i = 0; i < records.length; i++) {
        var added = records[i].addedNodes || [];
        for (var j = 0; j < added.length; j++) {
          if (added[j].nodeType !== 1) continue;
          if (added[j].matches && (added[j].matches(CARD_BG_SELECTOR) || added[j].querySelector(CARD_BG_SELECTOR))) {
            scheduleCardBgs();
            return;
          }
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootCardBgs);
  else bootCardBgs();

  function goalTutSlides(track) {
    return Array.prototype.filter.call(track.children, function (el) {
      return el && el.classList && el.classList.contains('gt-slide');
    });
  }
  var goalTutLbTrack = null;
  var goalTutLbIndex = 0;
  function goalTutClose() {
    var lb = document.getElementById('goalTutLb');
    var stage = document.getElementById('goalTutLbStage');
    if (stage) stage.innerHTML = '';
    if (lb) lb.hidden = true;
  }
  function goalTutLbDraw() {
    var lb = document.getElementById('goalTutLb');
    var stage = document.getElementById('goalTutLbStage');
    var count = document.getElementById('goalTutLbCount');
    var slides = goalTutLbTrack ? goalTutSlides(goalTutLbTrack) : [];
    if (!lb || !stage || !slides.length) return;
    goalTutLbIndex = Math.max(0, Math.min(goalTutLbIndex, slides.length - 1));
    stage.innerHTML = '';
    stage.appendChild(slides[goalTutLbIndex].cloneNode(true));
    if (count) count.textContent = (goalTutLbIndex + 1) + ' / ' + slides.length;
    var cur = slides[goalTutLbIndex];
    if (goalTutLbTrack.scrollTo) {
      goalTutLbTrack.scrollTo({ left: cur.offsetLeft - (goalTutLbTrack.clientWidth - cur.offsetWidth) / 2, behavior: 'smooth' });
    }
  }
  function goalTutOpen(slide) {
    var track = slide && slide.parentNode;
    var slides = track ? goalTutSlides(track) : [];
    if (!slides.length) return;
    goalTutLbTrack = track;
    goalTutLbIndex = Math.max(0, slides.indexOf(slide));
    goalTutLbDraw();
    var lb = document.getElementById('goalTutLb');
    if (lb) lb.hidden = false;
  }
  function goalTutLbStep(delta) {
    if (!goalTutLbTrack) return;
    goalTutLbIndex += delta;
    goalTutLbDraw();
  }
  function goalTutBindLightbox() {
    if (goalTutLbBound) return;
    var lb = document.getElementById('goalTutLb');
    if (!lb) return;
    goalTutLbBound = true;
    var close = document.getElementById('goalTutLbClose');
    if (close) close.addEventListener('click', goalTutClose);
    var prev = document.getElementById('goalTutLbPrev');
    var next = document.getElementById('goalTutLbNext');
    if (prev) prev.addEventListener('click', function () { goalTutLbStep(-1); });
    if (next) next.addEventListener('click', function () { goalTutLbStep(1); });
    lb.addEventListener('click', function (e) { if (e.target === lb) goalTutClose(); });
    document.addEventListener('keydown', function (e) {
      if (lb.hidden) return;
      if (e.key === 'Escape') goalTutClose();
      else if (e.key === 'ArrowLeft') goalTutLbStep(-1);
      else if (e.key === 'ArrowRight') goalTutLbStep(1);
    });
    var touchX = 0, touchY = 0;
    lb.addEventListener('touchstart', function (e) {
      var t = e.changedTouches && e.changedTouches[0];
      if (!t || (e.target.closest && e.target.closest('button'))) return;
      touchX = t.clientX; touchY = t.clientY;
    }, { passive: true });
    lb.addEventListener('touchend', function (e) {
      var t = e.changedTouches && e.changedTouches[0];
      if (!t || !touchX) return;
      var dx = t.clientX - touchX;
      var dy = t.clientY - touchY;
      touchX = 0;
      if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy)) goalTutLbStep(dx < 0 ? 1 : -1);
    }, { passive: true });
  }
  function goalTutSync(root) {
    var track = root.querySelector('[data-goal-tut-track]');
    var dots = root.querySelector('[data-goal-tut-dots]');
    if (!track) return;
    var slides = goalTutSlides(track);
    if (!slides.length) return;
    var center = track.scrollLeft + track.clientWidth / 2;
    var best = 0, dist = Infinity;
    slides.forEach(function (s, i) {
      var x = Math.abs(s.offsetLeft + s.offsetWidth / 2 - center);
      if (x < dist) { dist = x; best = i; }
    });
    goalTutIndex = best;
    if (dots) {
      Array.prototype.forEach.call(dots.children, function (el, i) {
        el.classList.toggle('gt-on', i === best);
      });
    }
  }
  function initGoalTutorial() {
    goalTutBindLightbox();
    var root = document.querySelector('.goal-card[data-goal-card="ys2"] .goal-tut');
    if (!root) return;
    var track = root.querySelector('[data-goal-tut-track]');
    var dots = root.querySelector('[data-goal-tut-dots]');
    var bodyWrap = root.querySelector('[data-goal-tut-body]');
    var toggle = root.querySelector('[data-goal-tut-toggle]');
    if (!track || !dots || !bodyWrap || !toggle) return;
    var slides = goalTutSlides(track);
    if (!slides.length) return;
    var laidOut = false;
    function layout() {
      if (laidOut) { goalTutSync(root); return; }
      laidOut = true;
      if (!dots.children.length) {
        slides.forEach(function (s, i) {
          var b = document.createElement('button');
          b.type = 'button';
          b.setAttribute('aria-label', '第' + (i + 1) + '张');
          b.addEventListener('click', function () {
            track.scrollTo({ left: s.offsetLeft - (track.clientWidth - s.offsetWidth) / 2, behavior: 'smooth' });
          });
          dots.appendChild(b);
        });
      }
      var target = slides[Math.max(0, Math.min(goalTutIndex, slides.length - 1))];
      if (target) track.scrollLeft = Math.max(0, target.offsetLeft - (track.clientWidth - target.offsetWidth) / 2);
      goalTutSync(root);
    }
    function setOpen(open) {
      goalTutExpanded = open;
      root.classList.toggle('is-open', open);
      bodyWrap.hidden = !open;
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) layout();
    }
    toggle.addEventListener('click', function () { setOpen(bodyWrap.hidden); });
    function step() { return slides[0].getBoundingClientRect().width + 9; }
    var prev = root.querySelector('[data-goal-tut-prev]');
    var next = root.querySelector('[data-goal-tut-next]');
    if (prev) prev.addEventListener('click', function () { track.scrollBy({ left: -step(), behavior: 'smooth' }); });
    if (next) next.addEventListener('click', function () { track.scrollBy({ left: step(), behavior: 'smooth' }); });
    var ticking = false;
    track.addEventListener('scroll', function () {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () { ticking = false; goalTutSync(root); });
    });
    var sx = 0, sl = 0, dragging = false, downSlide = null;
    track.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'mouse') return;
      dragging = false; sx = e.clientX; sl = track.scrollLeft;
      downSlide = e.target.closest('.gt-slide');
      track.classList.add('gt-dragging');
      try { track.setPointerCapture(e.pointerId); } catch (err) {}
    });
    track.addEventListener('pointermove', function (e) {
      if (!track.classList.contains('gt-dragging')) return;
      var dx = e.clientX - sx;
      if (Math.abs(dx) > 4) dragging = true;
      track.scrollLeft = sl - dx;
    });
    track.addEventListener('pointerup', function (e) {
      track.classList.remove('gt-dragging');
      try { track.releasePointerCapture(e.pointerId); } catch (err) {}
    });
    track.addEventListener('click', function (e) {
      if (dragging) { dragging = false; downSlide = null; return; }
      var s = e.target.closest('.gt-slide') || downSlide;
      downSlide = null;
      if (s) goalTutOpen(s);
    });
    setOpen(goalTutExpanded);
  }
  function renderGoals(data) {
    var list = document.getElementById('goalList');
    if (!list) return;
    goalsCache = data;
    var goals = data && Array.isArray(data.goals) ? data.goals.filter(function (g) { return g && g.name; }) : [];
    var tabButtons = Array.prototype.slice.call(document.querySelectorAll('[data-goal-tab]'));
    if (goals.length && !goals.some(function (g) { return g.id === goalTab; })) goalTab = goals[0].id;
    tabButtons.forEach(function (btn) {
      var on = btn.getAttribute('data-goal-tab') === goalTab;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (!goals.length) {
      list.innerHTML = '<p class="goal-empty">暂时没有外务任务；补充后会自动显示。</p>';
      return;
    }
    var activeGoals = goals.filter(function (g) { return g.id === goalTab; });
    if (!activeGoals.length) activeGoals = goals.slice(0, 1);
    list.innerHTML = activeGoals.map(function (goal) {
      var metric = goalMetric(goal);
      var episodes = metricEpisodes(metric, goal.id);
      var browser = !!(metric && metric.browser);
      var picked = browser ? goalBrowserPick(goal, metric, episodes) : pickEpisode(goal, metric);
      var selected = picked ? (browser ? (picked.item ? picked.item.ep : null) : picked.ep) : null;
      var selectedIndex = picked ? (browser ? (picked.item ? picked.item.index : -1) : picked.index) : -1;
      var unit = goal.unit ? String(goal.unit) : '';
      var pcCfg = pcForGoal(goal.id);
      var danmakuMode = pcDanmakuMode(goal.id);
      var scope = pcCfg.statScope === 'both' ? (goalScope[goal.id] || 'current') : 'current';
      var history = scope === 'history';
      var bars = Array.isArray(goal.bars) ? goal.bars.filter(function (bar) { return bar && bar.key; }) : [];
      var barSource = selected;
      var hasBarMetric = !!(barSource && bars.some(function (bar) {
        return goalMetricRaw(barSource, bar.key, danmakuMode) !== null;
      }));
      var barsHtml = (!browser || hasBarMetric) && bars.length
        ? '<div class="goal-bars">' + bars.map(function (bar) {
            return goalBarHtml(bar, goalBarState(bar, barSource, goal), unit);
          }).join('') + '</div>'
        : ((!browser || hasBarMetric) ? '<p class="goal-hint">目标待补充</p>' : '');
      var metricHint = browser && selected && !hasBarMetric
        ? '<p class="goal-hint">这类内容暂未采集弹幕/评论，先看内容。</p>'
        : '';
      var link = /^https?:\/\//i.test(String(goal.link || ''))
        ? '<a href="' + esc(String(goal.link)) + '" target="_blank" rel="noopener">去' + esc(goal.platform || '平台') + '</a>'
        : '<span>链接待补充</span>';
      var episodeUrl = selected && /^https?:\/\//i.test(String(selected.pageUrl || '')) ? String(selected.pageUrl) : '';
      var episode = !browser && selected && selected.title
        ? '<p class="goal-sub"><span class="goal-sub-text" title="' + esc(selected.title) + '">' + esc(selected.title) + '</span></p>'
        : '';
      var watchTarget = goalWatchTarget(metric, episodes, selected);
      var watchHtml = goalWatchHtml(watchTarget);
      var selector = browser
        ? goalBrowserHtml(goal, metric, episodes, picked)
        : goalEpisodeSelect(goal, metric, episodes, selectedIndex);
      var materialHtml = browser ? goalMaterialHtml(metric, episodes, watchTarget ? watchTarget.url : '') : '';
      var focusName = metric && metric.focus ? String(metric.focus) : '';
      var materialCount = 0;
      episodes.forEach(function (ep) { if (metricGroup(ep) === 'material') materialCount += 1; });
      var materialHint = browser
        ? (focusName && !materialCount ? '<p class="goal-hint">暂无' + esc(focusName) + '相关物料，有新增会自动补上。</p>' : '')
        : (focusName && !episodes.length ? '<p class="goal-hint">暂无' + esc(focusName) + '相关物料，有新增会自动补上。</p>' : '');
      var totalParts = [];
      var danmakuSum = goalEpisodeSum(episodes, 'danmaku', danmakuMode);
      var commentsSum = goalEpisodeSum(episodes, 'comments', 'valid');
      if (danmakuSum !== null) totalParts.push('弹幕 ' + goalFormat(danmakuSum));
      if (commentsSum !== null) totalParts.push('评论 ' + goalFormat(commentsSum));
      var totalLine = (!browser || hasBarMetric) && episodes.length > 1 && totalParts.length
        ? '<p class="goal-total">合计：' + totalParts.join(' · ') + '</p>'
        : '';
      var scopeHtml = pcCfg.statScope === 'both'
        ? '<div class="goal-scope" role="group" aria-label="统计口径">' +
            '<button type="button" class="goal-scope-btn' + (history ? '' : ' is-active') + '" data-goal-scope="current" data-goal-id="' + esc(goal.id) + '" aria-pressed="' + (history ? 'false' : 'true') + '">本期</button>' +
            '<button type="button" class="goal-scope-btn' + (history ? ' is-active' : '') + '" data-goal-scope="history" data-goal-id="' + esc(goal.id) + '" aria-pressed="' + (history ? 'true' : 'false') + '">往期累计</button>' +
            '<span class="goal-scope-note">统计口径</span>' +
          '</div>'
        : '';
      var coveredEpisodes = episodes.filter(function (ep) {
        return goalMetricRaw(ep, 'danmaku', danmakuMode) !== null || goalMetricRaw(ep, 'comments', 'valid') !== null;
      }).length;
      var historyHtml = '';
      if (history) {
        historyHtml = totalParts.length
          ? '<div class="goal-history">' +
              (danmakuSum !== null ? '<div class="goal-history-item"><span>弹幕累计</span><b>' + goalFormat(danmakuSum) + '</b></div>' : '') +
              (commentsSum !== null ? '<div class="goal-history-item"><span>评论累计</span><b>' + goalFormat(commentsSum) + '</b></div>' : '') +
            '</div>' +
            '<p class="goal-hint">往期累计按 ' + coveredEpisodes + ' 期已采集数据汇总，不套用单期目标。</p>'
          : '<p class="goal-hint">还没有可汇总的往期数据。</p>';
      }
      var capturedLine = goal.metric === 'ys2' ? '' : goalCapturedLine(selected);
      var tasks = Array.isArray(goal.tasks) ? goal.tasks.filter(function (task) { return task && task.id && task.label; }) : [];
      goalDbForGoal(goal.id).forEach(function (row) {
        var extra = goalDbTask(row);
        if (extra.id !== 'db:' && extra.label) tasks.push(extra);
      });
      var tasksHtml = goalTaskHtml(goal, tasks);
      return '<article class="card goal-card" data-goal-card="' + esc(goal.id) + '">' +
        '<div class="goal-top"><h4 class="goal-name">' + esc(goal.name) + '</h4>' +
        '<span class="goal-top-tools">' +
        '<button type="button" class="goal-bg-btn" data-goal-bg="' + esc(goal.id) + '" title="设置背景图（只存在本机）" aria-label="设置背景图（只存在本机）">' + GOAL_BG_ICON + '</button>' +
        '<button type="button" class="goal-bg-btn is-clear" data-goal-bg-clear="' + esc(goal.id) + '" title="移除背景图" aria-label="移除背景图" hidden>' + SILVER_HEART_FILLED_ICON + '</button>' +
        (goal.platform ? '<span class="goal-platform">' + esc(goal.platform) + '</span>' : '') + '</span></div>' +
        scopeHtml +
        (history ? '' : selector + materialHtml + episode + materialHint + watchHtml) +
        goalUpdatesHtml(metric) +
        tasksHtml +
        (history ? historyHtml : (barsHtml + metricHint + totalLine)) +
        (history ? '' : ((capturedLine ? '<div class="goal-meta"><span>' + esc(capturedLine) + '</span></div>' : '') +
          (episodes.length ? '' : '<div class="goal-meta"><span>数据接入中</span></div>'))) +
        '</article>';
    }).join('');
    applyGoalBackgrounds();
    tabButtons.forEach(function (btn) {
      btn.onclick = function () {
        goalTab = btn.getAttribute('data-goal-tab');
        renderGoals(goalsCache);
      };
    });
    Array.prototype.forEach.call(list.querySelectorAll('select[data-goal-episode]'), function (select) {
      select.addEventListener('change', function () {
        goalSelection[select.getAttribute('data-goal-episode')] = select.value;
        renderGoals(goalsCache);
      });
    });
    Array.prototype.forEach.call(list.querySelectorAll('[data-goal-scope]'), function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-goal-id');
        var value = btn.getAttribute('data-goal-scope');
        if (value === 'history') goalScope[id] = 'history';
        else delete goalScope[id];
        renderGoals(goalsCache);
      });
    });
    Array.prototype.forEach.call(list.querySelectorAll('[data-goal-group]'), function (btn) {
      btn.addEventListener('click', function () {
        var metricKey = btn.getAttribute('data-goal-group');
        var group = btn.getAttribute('data-group');
        goalGroupSelection[metricKey] = group;
        var goal = goalForMetric(metricKey);
        var metric = goalMetric(goal);
        var groups = goalBrowserGroups(metricEpisodes(metric, goal && goal.id), metricBrowserGroups(metric));
        var first = groups[group] && groups[group][0];
        goalSelection[metricKey] = first ? episodeKey(first.ep, first.index) : '';
        renderGoals(goalsCache);
      });
    });
    Array.prototype.forEach.call(list.querySelectorAll('[data-goal-pick]'), function (btn) {
      btn.addEventListener('click', function () {
        var metricKey = btn.getAttribute('data-goal-pick');
        goalGroupSelection[metricKey] = btn.getAttribute('data-group');
        goalSelection[metricKey] = btn.getAttribute('data-goal-key');
        renderGoals(goalsCache);
        var pickedCard = list.querySelector('.goal-browser-card.is-selected');
        var pickedRail = pickedCard ? pickedCard.closest('.goal-browser-rail') : null;
        if (pickedRail) {
          var railRect = pickedRail.getBoundingClientRect();
          var cardRect = pickedCard.getBoundingClientRect();
          pickedRail.scrollLeft = Math.max(0, pickedRail.scrollLeft + (cardRect.left - railRect.left) - (pickedRail.clientWidth - cardRect.width) / 2);
        }
      });
    });
    Array.prototype.forEach.call(list.querySelectorAll('.goal-task-check input[data-goal-key]'), function (box) {
      box.addEventListener('change', function () {
        var map = loadGoalTasks();
        var key = box.getAttribute('data-goal-key');
        if (box.checked) map[key] = { d: goalTodayKey() };
        else delete map[key];
        saveGoalTasks(map);
        if (box.checked) {
          var dbAt = key.indexOf('|db:');
          if (dbAt >= 0) {
            flowerAdd(key.slice(dbAt + 4));
            goalTaskCheckinDay(key.slice(dbAt + 4));
          }
        }
        var card = box.closest('.goal-card');
        var count = card ? card.querySelector('.goal-tasks-count') : null;
        if (count) {
          var all = card.querySelectorAll('.goal-task-check input[data-goal-key]');
          var done = Array.prototype.filter.call(all, function (item) { return item.checked; }).length;
          count.textContent = done + ' / ' + all.length;
        }
        if (typeof updateHeroStats === 'function') updateHeroStats();
        if (typeof renderUnfinished === 'function') renderUnfinished();
      });
    });
    Array.prototype.forEach.call(list.querySelectorAll('.goal-task-how'), function (btn) {
      btn.addEventListener('click', function () {
        var task = btn.closest('.goal-task');
        var steps = task ? task.querySelector('.goal-task-steps') : null;
        if (!steps) return;
        var open = steps.hidden;
        steps.hidden = !open;
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
    });
    initGoalTutorial();
    flowerSyncDom();
  }
  function routineWeight(item) {
    var weight = Number(item && item.getAttribute ? item.getAttribute('data-routine-weight') : 0);
    return isNaN(weight) ? 0 : weight;
  }
  function sortRoutineItems(list) {
    Array.prototype.slice.call(list.children).filter(function (item) {
      return item && item.classList && item.classList.contains('routine-item');
    }).sort(function (a, b) {
      return routineWeight(a) - routineWeight(b);
    }).forEach(function (item) {
      list.appendChild(item);
    });
  }
  function renderRoutineTasks() {
    var list = document.getElementById('routineList');
    if (!list) return;
    Array.prototype.slice.call(list.querySelectorAll('[data-routine-db-id]')).forEach(function (item) {
      item.remove();
    });
    var rows = goalDbForGoal('routine').filter(function (row) { return String(row.title || '').trim(); });
    if (rows.length) {
      list.insertAdjacentHTML('beforeend', rows.map(function (row) {
        var url = /^https?:\/\//i.test(String(row.url || '')) ? String(row.url) : '';
        var steps = String(row.steps || '').replace(/\s*\r?\n\s*/g, ' · ').trim();
        var noteText = String(row.note || '').trim();
        var windowText = goalDbWindowLabel(row);
        var images = goalTaskImages(row.images);
        var tutorialName = String(row.title || '任务') + ' · 教程';
        var progress = taskProgressHtml('db:' + String(row.id || ''), taskProgressParse(row.progress_metrics));
        return '<li class="routine-item routine-item-dynamic" data-routine-db-id="' + esc(String(row.id || '')) + '" data-routine-weight="' + (Number(row.sort_order) || 0) + '" data-reset-start="' + esc(String(row.reset_start || '')) + '" data-reset-end="' + esc(String(row.reset_end || '')) + '">' +
          '<div class="routine-row">' +
          (row.is_checkin === false
            ? '<span class="routine-dot is-static" aria-hidden="true"></span>'
            : '<button class="routine-dot" type="button" data-routine-check="db:' + esc(String(row.id || '')) + '" aria-label="打卡：' + esc(String(row.title || '')) + '" aria-pressed="false"></button>') +
          '<span class="routine-name' + (row.is_bold === true ? ' is-bold' : '') + (row.is_red === true ? ' is-red' : '') + '">' + esc(String(row.title || '')) + '</span>' +
          (noteText ? '<button class="routine-note-toggle" type="button" data-task-note aria-expanded="false" aria-label="这个任务有什么用" title="这个任务有什么用">' + NOTE_ICON_SVG + '</button>' : '') +
          (row.is_checkin === false ? '' : flowerSlotHtml(String(row.id || ''))) +
          (images.length ? '<button class="routine-cta" type="button" data-routine-images="' + esc(JSON.stringify(images.map(function (src) { return { src: src, alt: tutorialName + ' 图' }; }))) + '" data-routine-title="' + esc(tutorialName) + '" aria-haspopup="dialog">查看教程</button>' : '') +
          (url ? '<a class="routine-cta" href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(String(row.action_label || '去完成')) + '</a>' : '') +
          '</div>' + progress +
          (noteText ? '<p class="routine-purpose" hidden>' + esc(noteText) + '</p>' : '') +
          (steps ? '<p class="routine-dynamic-note">' + esc(steps) + '</p>' : '') +
          (windowText !== '长期' ? '<span class="routine-window">' + esc(windowText) + '</span>' : '') +
          '</li>';
      }).join(''));
    }
    sortRoutineItems(list);
    flowerSyncDom();
    if (typeof renderUnfinished === 'function') renderUnfinished();
  }
  function goalRerenderDynamic() {
    if (goalsCache) renderGoals(goalsCache);
    renderRoutineTasks();
    if (typeof renderUnfinished === 'function') renderUnfinished();
  }
  function loadGoals() {
    var list = document.getElementById('goalList');
    if (!window.fetch || location.protocol === 'file:') {
      if (list) list.innerHTML = '<p class="goal-empty">暂无数据</p>';
      return Promise.resolve();
    }
    function readJson(url) {
      return fetch(bustUrl(url), { cache: 'no-store' }).then(function (response) {
        if (!response.ok) throw new Error('unavailable');
        return response.json();
      });
    }
    return Promise.all([
      readJson(GOALS_URL),
      readJson(IQIYI_METRICS_URL).catch(function () { return null; }),
      readJson(MANGO_METRICS_URL).catch(function () { return null; }),
      readJson(BROADCAST_HEAT_URL).catch(function () { return null; }),
      readJson(TEAM_BUILD_URL).catch(function () { return null; }),
      readJson(TASK_PROGRESS_URL).catch(function () { return null; })
    ])
      .then(function (results) {
        var iqiyi = (results[1] && results[1].items) || {};
        var mango = (results[2] && results[2].items) || {};
        var merged = {};
        Object.keys(iqiyi).forEach(function (key) {
          merged[key] = Object.assign({}, iqiyi[key]);
        });
        Object.keys(mango).forEach(function (key) {
          merged[key] = Object.assign({}, merged[key] || {}, mango[key]);
        });
        goalMetrics = { items: merged };
        broadcastHeat = results[3];
        teamBuildCache = results[4];
        taskProgressCache = results[5] && results[5].tasks ? results[5] : { tasks: {} };
        renderGoals(results[0]);
        renderRoutineTasks();
        if (typeof renderUnfinished === 'function') renderUnfinished();
        xhRenderBoard();
        xhRenderTeamBuild(teamBuildCache);
        if (typeof renderGoalEpisodeAdmin === 'function') renderGoalEpisodeAdmin();
      })
      .catch(function () {
        if (list) list.innerHTML = '<p class="goal-empty">暂无数据</p>';
      });
  }
  loadGoals();

  /* 静默刷新目标数据：爱奇艺 + 芒果，重绘任务卡但不打断输入 */
  function refreshGoalDataSilently() {
    if (!window.fetch || location.protocol === 'file:' || !goalMetrics) return;
    function readMetrics(url) {
      return fetch(bustUrl(url), { cache: 'no-store' })
        .then(function (response) { return response.ok ? response.json() : null; })
        .catch(function () { return null; });
    }
    Promise.all([readMetrics(IQIYI_METRICS_URL), readMetrics(MANGO_METRICS_URL), readMetrics(TASK_PROGRESS_URL)]).then(function (results) {
      var items = goalMetrics.items || (goalMetrics.items = {});
      var merged = false;
      [results[0], results[1]].forEach(function (data) {
        if (!data || !data.items) return;
        Object.keys(data.items).forEach(function (key) {
          items[key] = Object.assign({}, items[key] || {}, data.items[key]);
          merged = true;
        });
      });
      var progress = results[2];
      if (progress && progress.tasks) {
        taskProgressCache = progress;
        merged = true;
      }
      if (!merged) return;
      var board = document.getElementById('xhBoard');
      if (board && !board.contains(document.activeElement)) xhRenderBoard();
      var list = document.getElementById('goalList');
      if (list && list.contains(document.activeElement)) return;
      if (document.querySelector('dialog[open]')) return;
      if (goalsCache) renderGoals(goalsCache);
    });
  }
  setInterval(function () { if (!document.hidden) refreshGoalDataSilently(); }, 60 * 1000);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) refreshGoalDataSilently();
  });

  /* 每分钟检查「数据延迟」状态，仅在状态翻转时重绘 */
  var heatStaleKey = null;
  setInterval(function () {
    if (document.hidden || !goalMetrics) return;
    var board = document.getElementById('xhBoard');
    if (!board || board.hidden) return;
    var all = xhParsePoints(goalMetrics.items.ys2);
    var sel = xhState.selected;
    var stats = xhStats(all, sel);
    var key = (sel === xhTodayKey() && stats.latest && Date.now() - stats.latest.t > 40 * 60 * 1000) ? 'stale' : 'ok';
    if (heatStaleKey === null) { heatStaleKey = key; return; }
    if (key !== heatStaleKey) {
      heatStaleKey = key;
      xhRenderBoard();
    }
  }, 60 * 1000);

  /* ---------- Tabs ---------- */
  Array.prototype.forEach.call(document.querySelectorAll('.segmented, .task-switch'), function (group) {
    var tabs = Array.prototype.slice.call(group.querySelectorAll('[role="tab"]'));
    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        tabs.forEach(function (t) {
          var on = t === tab;
          t.setAttribute('aria-selected', on ? 'true' : 'false');
          t.classList.toggle('is-active', on);
          t.tabIndex = on ? 0 : -1;
          var panel = document.getElementById(t.getAttribute('aria-controls'));
          if (panel) panel.hidden = !on;
        });
      });
    });
  });

  /* ---------- Moon letters ---------- */
  var LETTER_READ_KEY = 'manyue.letters.read.v1';
  var letterItems = Array.prototype.slice.call(document.querySelectorAll('.letter'));
  var lettersToggle = document.getElementById('lettersToggle');
  var lettersPanel = document.getElementById('lettersPanel');
  var letterNotifyText = document.getElementById('letterNotifyText');
  var letterNotifyUnread = document.getElementById('letterNotifyUnread');
  var letterNotifyMeta = document.getElementById('letterNotifyMeta');
  var letterLiveNote = document.getElementById('letterLiveNote');
  var liveWeibo = null;
  var liveWeiboMeta = null;
  var liveDouyin = null;
  var liveDouyinMeta = null;

  function loadLetterRead() {
    try { return JSON.parse(localStorage.getItem(LETTER_READ_KEY) || '{}') || {}; }
    catch (e) { return {}; }
  }
  function saveLetterRead(map) {
    try { localStorage.setItem(LETTER_READ_KEY, JSON.stringify(map)); } catch (e) {}
  }
  function fmtPostTime(value) {
    var s = String(value || '');
    var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(s);
    if (!m) return s || '时间未标注';
    var day = m[1] + '-' + m[2] + '-' + m[3];
    if (day === todayKey) return '今天 ' + m[4] + ':' + m[5];
    return m[2] + '-' + m[3] + ' ' + m[4] + ':' + m[5];
  }
  function fmtLetterStamp(value) {
    var s = String(value || '');
    if (!s) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    // 已经是北京时间墙钟（无时区后缀）就直接用，避免被浏览器时区再转一次
    if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(s) && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)) {
      return s.slice(5, 16).replace('T', ' ');
    }
    var d = new Date(s);
    if (isNaN(d.getTime())) return s;
    var b = new Date(d.getTime() + 8 * 3600 * 1000);
    return pad(b.getUTCMonth() + 1) + '-' + pad(b.getUTCDate()) + ' ' + pad(b.getUTCHours()) + ':' + pad(b.getUTCMinutes());
  }
  function shortText(value, max) {
    var s = String(value || '').replace(/\s+/g, ' ').trim();
    if (!s) return '发微博了';
    return s.length > max ? s.slice(0, max) + '…' : s;
  }
  function letterNameHtml(name) {
    var n = String(name || '');
    return (n === '刘耀文本人' || n === '刘耀文') ? '<b class="letter-name">刘耀文</b>' : '<b class="letter-name">' + esc(n) + '</b>';
  }
  function letterPlatformHtml(platform) {
    var key = platform === 'douyin' ? 'douyin' : 'weibo';
    return '<span class="letter-platform platform-' + key + '">' + (key === 'douyin' ? '抖音' : '微博') + '</span>';
  }
  function letterSourceHtml(name, platform) {
    return letterPlatformHtml(platform) + letterNameHtml(name);
  }
  function renderLetterNotify() {
    if (!letterNotifyText || !letterNotifyUnread) return;
    var read = loadLetterRead();
    var candidates = [];
    var shown = {};
    letterItems.forEach(function (item) { shown[item.dataset.letter] = true; });
    (liveWeibo || []).forEach(function (item) {
      if (!item || item.status !== 'ok' || !item.latest || !shown[item.id]) return;
      candidates.push({
        id: item.id,
        platform: 'weibo',
        name: item.name === '刘耀文本人' ? '刘耀文' : item.name,
        time: item.latest.published_at || item.latest.published_iso || '',
        text: shortText(item.latest.text, 52)
      });
    });
    if (shown.douyin && liveDouyin && liveDouyin.profile && liveDouyin.update && liveDouyin.update.has_new) {
      candidates.push({
        id: 'douyin',
        platform: 'douyin',
        name: '刘耀文作品更新',
        time: liveDouyin.update.detected_at_bj || liveDouyin.update.detected_at || '',
        text: '更新了（作品 ' + liveDouyin.profile.aweme_count + '）'
      });
    }
    if (candidates.length) {
      candidates.sort(function (a, b) { return String(b.time).localeCompare(String(a.time)); });
      var unread = candidates.filter(function (item) { return !read[item.id]; });
      var latest = candidates[0];
      letterNotifyText.innerHTML = letterPlatformHtml(latest.platform) + letterNameHtml(latest.name) +
        ' · ' + esc(fmtPostTime(latest.time)) + '：' + esc(latest.text);
      letterNotifyUnread.textContent = unread.length ? unread.length + ' 条未读' : '全部已读';
      return;
    }
    var unread = letterItems.filter(function (item) { return !read[item.dataset.letter]; });
    var fallback = letterItems[0];
    if (fallback) {
      var nameEl = fallback.querySelector('.letter-name');
      var time = fallback.querySelector('.letter-time');
      var text = fallback.querySelector('.letter-text');
      var platform = fallback.dataset.platform || '';
      var textValue = text && !text.hidden ? text.textContent : '';
      letterNotifyText.innerHTML =
        letterPlatformHtml(platform) +
        (nameEl ? letterNameHtml(nameEl.textContent) : '月亮来信') +
        (time ? ' · ' + esc(time.textContent) : '') +
        (textValue ? '：' + esc(textValue) : '');
    }
    letterNotifyUnread.textContent = unread.length ? unread.length + ' 条未读' : '全部已读';
  }
  function renderLetters() {
    renderLetterNotify();
  }
  if (lettersToggle && lettersPanel) {
    lettersToggle.addEventListener('click', function () {
      var open = lettersPanel.hidden;
      lettersPanel.hidden = !open;
      lettersToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      lettersToggle.textContent = open ? '收起来信' : '查看来信';
      if (open) {
        var read = loadLetterRead();
        letterItems.forEach(function (item) { read[item.dataset.letter] = true; });
        saveLetterRead(read);
        renderLetters();
        if (typeof renderRecords === 'function') renderRecords();
      }
    });
  }
  renderLetters();

  /* ---------- My records ---------- */
  function renderRecords() {
    var totalEl = document.getElementById('recTotal');
    if (!totalEl) return;
    updateHeroStats();
    var check = loadCheckin();
    var lettersEl = document.getElementById('recLettersRead');
    var historyEl = document.getElementById('recordHistory');

    var done = boxes.filter(function (box) { return box.checked; });
    var taskHistory = loadTaskHistory();
    var taskDays = Object.keys(taskHistory).sort().reverse();
    var read = loadLetterRead();
    var readCount = letterItems.filter(function (item) { return !!read[item.dataset.letter]; }).length;

    totalEl.textContent = (check.total || 0) + ' 天';
    lettersEl.textContent = readCount + ' / ' + letterItems.length;

    var rows = [];
    rows.push({
      label: '最近打卡',
      value: check.last ? check.last + ' · 连续 ' + check.streak + ' 天' : '暂无记录',
      strong: !!check.last
    });
    rows.push({
      label: '今日勾选',
      value: done.length
        ? done.map(function (box) {
            var text = box.parentNode.querySelector('.task-text');
            return text ? text.textContent : box.dataset.task;
          }).join('、')
        : '尚未勾选',
      strong: done.length > 0
    });
    taskDays.slice(0, 3).forEach(function (dateKey) {
      var item = taskHistory[dateKey];
      rows.push({
        label: '勾选记录',
        value: dateKey + ' · ' + item.done + ' / ' + item.total,
        strong: false
      });
    });
    rows.push({
      label: '来信已读',
      value: readCount + ' / ' + letterItems.length,
      strong: readCount > 0
    });
    historyEl.innerHTML = rows.map(function (row) {
      return '<li><span class="rh-label">' + row.label + '</span><span class="rh-value' +
        (row.strong ? ' is-strong' : '') + '">' + row.value + '</span></li>';
    }).join('');
  }


  /* ---------- Calendar ---------- */
var YS2_NOTE = '每周六、周日 12:00 正片（会员抢先看一周）；周一至周五衍生、花絮、游戏、抢先看；实际以官方上线为准。';
var YS2_SCHEDULE_START = '2026-12-19';
var YS2_SCHEDULE_END = '2027-01-17';
  var YS2_LINK = 'https://www.iqiyi.com/a_1qa82m2hda9.html';
  var SSBX_LINK = 'https://www.mgtv.com/h/918293.html';
  function ys2(date, time, label, short) {
    return { date: date, time: time, type: 'variety', title: '宇宙闪烁请注意2 · ' + label, short: short, place: '爱奇艺', note: YS2_NOTE, link: YS2_LINK, linkLabel: '去爱奇艺节目页' };
  }
  var EVENTS = [
    { date: '2026-12-10', type: 'variety', title: '声生不息·天涯共此时 超前营业', short: '超前', place: '芒果TV', note: '每周四超前营业。', link: SSBX_LINK, linkLabel: '去芒果节目页' },
    { date: '2026-12-11', type: 'variety', title: '声生不息·天涯共此时 第四期', short: '第4期', place: '芒果TV / 湖南卫视', note: '官方排播表：第四期正片 + 直拍。', link: SSBX_LINK, linkLabel: '去芒果节目页', major: true },
    ys2('2026-12-12', '12:00', '正片上集', '正片上'),
    { date: '2026-12-12', type: 'variety', title: '声生不息·天涯共此时 加更 / 舞台纯享版', short: '加更', place: '芒果TV', note: '每周六加更 / 舞台纯享版。', link: SSBX_LINK, linkLabel: '去芒果节目页' },
    ys2('2026-12-13', '12:00', '正片下集', '正片下'),
    { date: '2026-12-13', type: 'variety', title: '声生不息·天涯共此时 特别企划', short: '企划', place: '芒果TV', note: '每周日特别企划。', link: SSBX_LINK, linkLabel: '去芒果节目页' },
    ys2('2026-12-14', '', '衍生上线', '衍生'),
    ys2('2026-12-15', '', '超长花絮', '花絮'),
    ys2('2026-12-16', '', '游戏纯享', '游戏'),
    ys2('2026-12-17', '', '花絮合集', '合集'),
    { date: '2026-12-17', type: 'variety', title: '声生不息·天涯共此时 超前营业', short: '超前', place: '芒果TV', note: '每周四超前营业。', link: SSBX_LINK, linkLabel: '去芒果节目页' },
    ys2('2026-12-18', '', '精彩抢先看', '抢先看'),
    { date: '2026-12-18', type: 'variety', title: '声生不息·天涯共此时 第五期', short: '第5期', place: '芒果TV / 湖南卫视', note: '官方排播表：第五期正片 + 直拍。', link: SSBX_LINK, linkLabel: '去芒果节目页', major: true },
    { date: '2026-12-19', type: 'variety', title: '声生不息·天涯共此时 加更 / 舞台纯享版', short: '加更', place: '芒果TV', note: '每周六加更 / 舞台纯享版。', link: SSBX_LINK, linkLabel: '去芒果节目页' },
    { date: '2026-12-20', type: 'variety', title: '声生不息·天涯共此时 特别企划', short: '企划', place: '芒果TV', note: '每周日特别企划。', link: SSBX_LINK, linkLabel: '去芒果节目页' },
    { date: '2026-12-24', type: 'festival', title: '平安夜', short: '平安夜', place: '节日', note: '12 月 24 日 · 平安夜。', link: '' },
    { date: '2026-12-24', type: 'variety', title: '声生不息·天涯共此时 超前营业', short: '超前', place: '芒果TV', note: '每周四超前营业。', link: SSBX_LINK, linkLabel: '去芒果节目页' },
    { date: '2026-12-25', type: 'festival', title: '圣诞节', short: '圣诞', place: '节日', note: '12 月 25 日 · 圣诞节。', link: '' },
    { date: '2026-12-25', type: 'variety', title: '声生不息·天涯共此时 第六期', short: '第6期', place: '芒果TV / 湖南卫视', note: '每周五正片 + 直拍。', link: SSBX_LINK, linkLabel: '去芒果节目页', major: true },
    { date: '2026-12-26', type: 'variety', title: '声生不息·天涯共此时 加更 / 舞台纯享版', short: '加更', place: '芒果TV', note: '每周六加更 / 舞台纯享版。', link: SSBX_LINK, linkLabel: '去芒果节目页' },
    { date: '2026-12-27', type: 'variety', title: '声生不息·天涯共此时 特别企划', short: '企划', place: '芒果TV', note: '每周日特别企划。', link: SSBX_LINK, linkLabel: '去芒果节目页' },
    { date: '2026-12-31', type: 'festival', title: '跨年夜', short: '跨年', place: '节日', note: '12 月 31 日 · 跨年夜。', link: '' },
    { date: '2026-12-31', type: 'variety', title: '声生不息·天涯共此时 超前营业', short: '超前', place: '芒果TV', note: '每周四超前营业。', link: SSBX_LINK, linkLabel: '去芒果节目页' },
    { date: '2027-01-01', type: 'festival', title: '元旦', short: '元旦', place: '节日', note: '1 月 1 日 · 元旦。', link: '' },
    { date: '2027-01-01', type: 'variety', title: '声生不息·天涯共此时 第七期', short: '第7期', place: '芒果TV / 湖南卫视', note: '每周五正片 + 直拍。', link: SSBX_LINK, linkLabel: '去芒果节目页', major: true },
    { date: '2027-01-02', type: 'variety', title: '声生不息·天涯共此时 加更 / 舞台纯享版', short: '加更', place: '芒果TV', note: '每周六加更 / 舞台纯享版。', link: SSBX_LINK, linkLabel: '去芒果节目页' },
    { date: '2027-01-03', type: 'variety', title: '声生不息·天涯共此时 特别企划', short: '企划', place: '芒果TV', note: '每周日特别企划。', link: SSBX_LINK, linkLabel: '去芒果节目页' }
];
/* 追综日历只给到首周；后续按图片的七日循环排到 2027-01-17，官方后续有变更再改结束日期。 */
var YS2_WEEKLY = {
  0: ['12:00', '正片下集', '正片下'],
  1: ['', '衍生上线', '衍生'],
  2: ['', '超长花絮', '花絮'],
  3: ['', '游戏纯享', '游戏'],
  4: ['', '花絮合集', '合集'],
  5: ['', '精彩抢先看', '抢先看'],
  6: ['12:00', '正片上集', '正片上']
};
function addYs2FutureEvents(list) {
  if (!Array.isArray(list)) return list;
  var known = {};
  list.forEach(function (event) {
    if (event && /宇宙闪烁/.test(String(event.title || ''))) known[String(event.date)] = true;
  });
  var day = parseKey(YS2_SCHEDULE_START);
  var end = parseKey(YS2_SCHEDULE_END);
  while (day <= end) {
    var key = keyOf(day.getFullYear(), day.getMonth(), day.getDate());
    var pat = YS2_WEEKLY[day.getDay()];
    if (pat && !known[key]) list.push(ys2(key, pat[0], pat[1], pat[2]));
    day.setDate(day.getDate() + 1);
  }
  return list;
}
addYs2FutureEvents(EVENTS);
var TYPE_LABEL = { schedule: '行程', variety: '综艺', live: '直播', offline: '线下', sale: '周边', birthday: '生日', festival: '节日' };
  function kindOf(event) {
    if (event.type === 'festival') return 'festival';
    var title = String(event.title || '');
    if (title.indexOf('声生不息') >= 0) return 'ss';
    if (title.indexOf('宇宙闪烁') >= 0) return 'ys2';
    return 'other';
  }
  function isMainEpisode(event) {
    return !!event && event.type === 'variety' && subtypeOf(event) === '正片';
  }
  function subtypeOf(event) {
    if (event.type === 'festival') return '节日';
    var title = String(event.title || '');
    if (title.indexOf('超前营业') >= 0) return '超前营业';
    if (title.indexOf('加更') >= 0) return '加更';
    if (title.indexOf('特别企划') >= 0) return '特别企划';
    if (title.indexOf('衍生') >= 0) return '衍生';
    if (title.indexOf('花絮') >= 0) return '花絮';
    if (title.indexOf('游戏') >= 0) return '游戏';
    if (title.indexOf('抢先') >= 0) return '抢先看';
    return '正片';
  }
  var TYPE_ORDER = ['festival', 'schedule', 'variety', 'live', 'offline', 'sale', 'birthday'];
  var TYPE_ALIASES = {
    '行程': 'schedule', '综艺': 'variety', '直播': 'live', '线下': 'offline',
    '周边': 'sale', '售卖': 'sale', '生日': 'birthday',
    '节日': 'festival', '节气': 'festival', 'festival': 'festival', 'holiday': 'festival'
  };
  var calendarIsSample = false;
  var state = {
    viewYear: today.getFullYear(),
    viewMonth: today.getMonth(),
    selected: todayKey,
    filter: 'all',
    focusedEvent: null
  };
  var calGrid = document.getElementById('calGrid');
  var calMonthLabel = document.getElementById('calMonthLabel');
  var dayDetail = document.getElementById('dayDetail');
  var wideCalendar = window.matchMedia('(min-width: 620px)');
  var sideDetail = window.matchMedia('(min-width: 1080px)');

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function safeUrl(value) {
    var url = String(value == null ? '' : value).trim();
    return /^https?:\/\//i.test(url) ? url : '';
  }
  function assignEventIds() {
    var seen = {};
    EVENTS.forEach(function (event, index) {
      var base = String(event.id || (event.date + '-' + index)).replace(/[^A-Za-z0-9_-]/g, '-');
      var id = base;
      var n = 2;
      while (seen[id]) id = base + '-' + n++;
      seen[id] = true;
      event.id = id;
    });
  }
  function maxVisibleLabels() {
    return wideCalendar.matches ? 3 : 2;
  }
  function eventsOn(dateKey) {
    return EVENTS.filter(function (event) {
      return event.date === dateKey && (state.filter === 'all' || event.type === state.filter);
    }).sort(function (a, b) {
      var aSs = /声生不息/.test(String(a.title || ''));
      var bSs = /声生不息/.test(String(b.title || ''));
      if (aSs !== bSs) return aSs ? -1 : 1;
      if (!!a.major !== !!b.major) return a.major ? -1 : 1;
      return String(a.time || '00:00').localeCompare(String(b.time || '00:00'));
    });
  }
  function monthEventDates() {
    var prefix = state.viewYear + '-' + pad(state.viewMonth + 1) + '-';
    var dates = {};
    EVENTS.forEach(function (event) {
      if (event.date.indexOf(prefix) === 0 && (state.filter === 'all' || event.type === state.filter)) {
        dates[event.date] = true;
      }
    });
    return Object.keys(dates).sort();
  }
  function revealDetail(focusEntry) {
    if (dayDetail.hidden) return;
    if (!sideDetail.matches) {
      dayDetail.scrollIntoView({
        behavior: reduceMotion ? 'auto' : 'smooth',
        block: 'nearest'
      });
    }
    if (focusEntry) {
      var focused = dayDetail.querySelector('.entry.is-focused');
      if (focused) focused.focus({ preventScroll: true });
    }
  }
  function selectDate(dateKey, eventId) {
    state.selected = dateKey;
    state.focusedEvent = eventId || null;
    renderCalendar();
    renderDetail();
    revealDetail(!!eventId);
  }
  function renderCalendar() {
    calMonthLabel.textContent = state.viewYear + ' 年 ' + (state.viewMonth + 1) + ' 月';
    calGrid.innerHTML = '';
    var firstDay = new Date(state.viewYear, state.viewMonth, 1).getDay();
    var daysInMonth = new Date(state.viewYear, state.viewMonth + 1, 0).getDate();
    var i;
    for (i = 0; i < firstDay; i++) {
      var empty = document.createElement('div');
      empty.className = 'cal-cell is-empty';
      empty.setAttribute('aria-hidden', 'true');
      calGrid.appendChild(empty);
    }
    for (var d = 1; d <= daysInMonth; d++) {
      var dateStr = keyOf(state.viewYear, state.viewMonth, d);
      var evs = eventsOn(dateStr);
      var isToday = dateStr === todayKey;
      var isPast = dateStr < todayKey;
      var isSelected = dateStr === state.selected;
      var dim = state.filter !== 'all' && evs.length === 0;
      var hasMain = evs.some(isMainEpisode);
      var max = maxVisibleLabels();
      var cell = document.createElement('div');
      cell.className = 'cal-cell' +
        (evs.length ? ' has-events' : '') +
        (isToday ? ' is-today' : '') +
        (isPast ? ' is-past' : '') +
        (isSelected ? ' is-selected' : '') +
        (dim ? ' is-dim' : '');
      cell.setAttribute('role', 'gridcell');
      cell.setAttribute('tabindex', '0');
      cell.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      cell.dataset.date = dateStr;
      cell.setAttribute('aria-label',
        (state.viewMonth + 1) + '月' + d + '日' +
        (evs.length ? '，' + evs.map(function (event) { return event.title; }).join('，') : '，无安排') +
        (hasMain ? '，正片播出' : '')
      );

      var labels = evs.slice(0, max).map(function (event) {
        var focused = event.id === state.focusedEvent ? ' is-focused' : '';
        return '<button type="button" class="event-pill kind-' + kindOf(event) + focused + '"' +
          ' data-event-id="' + esc(event.id) + '" title="' + esc(event.title) + '">' +
          esc(event.short || event.title) + '</button>';
      }).join('');
      var more = evs.length > max
        ? '<span class="event-more" title="还有 ' + (evs.length - max) + ' 条，点日期查看">+' + (evs.length - max) + '</span>'
        : '';
      cell.innerHTML =
        '<span class="day-top"><span class="day-num">' + d + '</span>' +
        (hasMain ? '<span class="day-wolf" aria-hidden="true" title="正片播出">🐺</span>' : '') +
        '</span>' +
        '<span class="event-stack">' + labels + more + '</span>';

      cell.addEventListener('click', (function (dateKey) {
        return function () { selectDate(dateKey, null); };
      })(dateStr));
      cell.addEventListener('keydown', (function (dateKey) {
        return function (event) {
          if (event.target !== cell) return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            selectDate(dateKey, null);
          }
        };
      })(dateStr));

      Array.prototype.forEach.call(cell.querySelectorAll('.event-pill'), function (pill) {
        pill.addEventListener('click', function (event) {
          event.stopPropagation();
          var pillCell = pill.closest('.cal-cell');
          selectDate(pillCell ? pillCell.dataset.date : dateStr, pill.dataset.eventId);
        });
      });
      calGrid.appendChild(cell);
    }
    updateHeroStats();
  }
  function renderDetail() {
    if (!state.selected) {
      dayDetail.hidden = true;
      dayDetail.innerHTML = '';
      return;
    }
    var date = parseKey(state.selected);
    var evs = eventsOn(state.selected);
    var isToday = state.selected === todayKey;
    var head = (date.getMonth() + 1) + ' 月 ' + date.getDate() + ' 日 · 周' + WEEK.charAt(date.getDay()) + (isToday ? ' · 今天' : '');
    if (!evs.length) {
      dayDetail.hidden = true;
      dayDetail.innerHTML = '';
      return;
    }
    dayDetail.hidden = false;
    var items = evs.map(function (event) {
      var linkUrl = safeUrl(event.link);
      var linkLabel = event.linkLabel || '去看看';
      var link = linkUrl
        ? '<a class="entry-jump" href="' + esc(linkUrl) + '" target="_blank" rel="noopener"' +
          ' title="' + esc(linkLabel) + '" aria-label="' + esc(linkLabel + ' · ' + event.title) + '">↗</a>'
        : '';
      var focused = event.id === state.focusedEvent ? ' is-focused' : '';
      var timeText = event.time ? String(event.time) : '';
      return '<li class="entry' + focused + '" id="event-' + esc(event.id) + '" tabindex="-1">' +
        '<div class="entry-main">' +
        '<div class="entry-top">' +
        (timeText ? '<span class="entry-time">' + esc(timeText) + '</span>' : '') +
        '<span class="type-chip kind-' + kindOf(event) + '">' + subtypeOf(event) + '</span>' +
        '</div>' +
        '<p class="entry-title">' + esc(event.title) + '</p>' +
        (event.place ? '<p class="entry-place">' + esc(event.place) + '</p>' : '') +
        (event.note ? '<p class="entry-note">' + esc(event.note) + '</p>' : '') +
        '</div>' +
        link +
        '</li>';
    }).join('');
    dayDetail.innerHTML =
      '<div class="detail-head"><span class="detail-date">' + head + '</span><span class="detail-count">' +
      evs.length + ' 条' + '</span></div>' +
      '<ul class="entry-list">' + items + '</ul>';
  }
  function renderAll() {
    renderCalendar();
    renderDetail();
  }
  function firstEventOfMonth() {
    var dates = monthEventDates();
    return dates.length ? dates[0] : null;
  }
  function shiftMonth(delta) {
    var d = new Date(state.viewYear, state.viewMonth + delta, 1);
    state.viewYear = d.getFullYear();
    state.viewMonth = d.getMonth();
    state.selected = firstEventOfMonth();
    state.focusedEvent = null;
    renderAll();
  }
  function setCalendarEvents(list, isSample) {
    if (!Array.isArray(list)) return;
    var normalized = [];
    list.forEach(function (item, index) {
      if (!item || !/^\d{4}-\d{2}-\d{2}$/.test(String(item.date || ''))) return;
      var type = TYPE_ALIASES[item.type] || item.type;
      if (!TYPE_LABEL[type]) type = 'schedule';
      if (type === 'schedule' || type === 'birthday') return;
      if (String(item.location || item.place || '').indexOf('节气') >= 0) return;
      if (/宇宙闪烁/.test(String(item.title || '')) && String(item.date) > YS2_SCHEDULE_END) return;
      normalized.push({
        id: item.id || ('ext-' + item.date + '-' + index),
        date: String(item.date),
        time: item.time ? String(item.time) : '',
        type: type,
        title: item.title ? String(item.title) : '未命名条目',
        short: item.short ? String(item.short) : '',
        place: item.location ? String(item.location) : (item.place ? String(item.place) : ''),
        note: item.note ? String(item.note) : '',
        link: safeUrl(item.link),
        linkLabel: item.link_text ? String(item.link_text) : '去看看',
        major: !!item.major
      });
  });
  if (!normalized.length && list.length) return;
  addYs2FutureEvents(normalized);
  EVENTS.length = 0;
    Array.prototype.push.apply(EVENTS, normalized);
    assignEventIds();
    calendarIsSample = isSample === true;
    state.focusedEvent = null;
    renderAll();
  }
  function setTypeFilter(type) {
    state.filter = type;
    state.focusedEvent = null;
    Array.prototype.forEach.call(document.querySelectorAll('.filter-chip'), function (chip) {
      var on = chip.dataset.filter === type;
      chip.classList.toggle('is-active', on);
      chip.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    renderAll();
  }
  document.getElementById('calPrev').addEventListener('click', function () { shiftMonth(-1); });
  document.getElementById('calNext').addEventListener('click', function () { shiftMonth(1); });
  document.getElementById('calToday').addEventListener('click', function () {
    state.viewYear = today.getFullYear();
    state.viewMonth = today.getMonth();
    state.selected = todayKey;
    state.focusedEvent = null;
    setTypeFilter('all');
  });
  Array.prototype.forEach.call(document.querySelectorAll('.filter-chip'), function (chip) {
    chip.addEventListener('click', function () {
      setTypeFilter(chip.dataset.filter);
    });
  });
  assignEventIds();
  if (wideCalendar.addEventListener) {
    wideCalendar.addEventListener('change', renderCalendar);
  }
  renderAll();


  /* ---------- Optional external data: ./data.json ---------- */
  var DATA_URL = './data.json';
  /* GitHub Pages 的静态文件会走 CDN 缓存，统一加时间戳，刷新页面即取最新快照。 */
  function bustUrl(url) {
    return url + (url.indexOf('?') >= 0 ? '&' : '?') + 't=' + Date.now();
  }
  var BADGE_META = {
    connected: { label: '已接入', cls: 'badge-ok' },
    login_required: { label: '需登录', cls: 'badge-login' },
    not_connected: { label: '未接入', cls: 'badge-none' }
  };
  var PROGRAM_META = {
    connected: { label: '真实数据', cls: 'tag tag-real' },
    inferred_schedule: { label: '常规排播', cls: 'tag tag-est' },
    not_connected: { label: '未接入', cls: 'tag' }
  };

  function fmtUpdated(value) {
    if (!value) return '';
    var s = String(value);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    var d = new Date(s);
    if (isNaN(d.getTime())) return s;
    return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function badgeMeta(status) {
    return BADGE_META[status] || BADGE_META.not_connected;
  }
  function programMeta(status) {
    return PROGRAM_META[status] || PROGRAM_META.not_connected;
  }
  function setSource(el, source, url) {
    if (!el) return;
    el.textContent = '来源：';
    if (!source) {
      el.appendChild(document.createTextNode('未标注'));
      return;
    }
    if (url) {
      var link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = source;
      el.appendChild(link);
    } else {
      el.appendChild(document.createTextNode(source));
    }
  }
  function displayValue(item) {
    if (item.status !== 'connected') return '-';
    var v = item.value;
    if (v === null || v === undefined || String(v).trim() === '') return '-';
    return String(v);
  }
  function updateSource(item) {
    if (!item || !item.key) return;
    var row = document.querySelector('.source-item[data-source-key="' + item.key + '"]');
    if (!row) return;
    var name = item.name || item.topic;
    if (name) {
      var nameEl = row.querySelector('.source-name');
      if (nameEl) nameEl.textContent = name;
    }
    var info = badgeMeta(item.status);
    var badge = row.querySelector('.badge');
    if (badge) {
      badge.className = 'badge ' + info.cls;
      badge.textContent = info.label;
    }
    var valueEl = row.querySelector('.source-value');
    if (valueEl) {
      var text = displayValue(item);
      valueEl.textContent = text;
      valueEl.classList.toggle('is-real', text !== '-');
    }
    var updateEl = row.querySelector('.source-update');
    if (updateEl) updateEl.textContent = item.updated_at ? ('更新于 ' + fmtUpdated(item.updated_at)) : '更新 —';
    setSource(row.querySelector('.source-from'), item.source, item.source_url);
  }
  function updateProgram(item) {
    if (!item || !item.id) return;
    var card = document.querySelector('.program-card[data-program="' + item.id + '"]');
    if (!card) return;
    var nameEl = card.querySelector('.program-name');
    var subEl = card.querySelector('.program-sub');
    var tagEl = card.querySelector('.program-tag');
    var valueEl = card.querySelector('.program-value');
    var noteEl = card.querySelector('.program-note');
    var linkEl = card.querySelector('.program-link');
    var updatedEl = card.querySelector('.program-updated');
    if (nameEl && item.name) nameEl.textContent = item.name;
    if (subEl && item.platform) subEl.textContent = item.platform;
    if (tagEl) {
      var info = programMeta(item.status);
      tagEl.className = info.cls + ' program-tag';
      tagEl.textContent = item.status_label || info.label;
    }
    if (valueEl) {
      valueEl.textContent = item.value ? item.value : '-';
      valueEl.hidden = false;
    }
    if (noteEl && item.note) noteEl.textContent = item.note;
    if (linkEl) {
      if (item.link) linkEl.href = item.link;
      if (item.link_text) linkEl.textContent = item.link_text;
    }
    if (updatedEl) {
      updatedEl.textContent = (item.updated_at ? '更新于 ' + fmtUpdated(item.updated_at) : '更新 —') + ' · ';
      if (item.sources && item.sources.length) {
        updatedEl.appendChild(document.createTextNode('来源：'));
        item.sources.forEach(function (src, index) {
          if (index) updatedEl.appendChild(document.createTextNode(' / '));
          var link = document.createElement('a');
          link.textContent = src.name || '未标注';
          if (src.url) {
            link.href = src.url;
            link.target = '_blank';
            link.rel = 'noopener';
          }
          updatedEl.appendChild(link);
        });
      } else {
        var sourceSpan = document.createElement('span');
        setSource(sourceSpan, item.source, item.source_url);
        updatedEl.appendChild(sourceSpan);
      }
    }
  }
  function updateLetter(item) {
    if (!item || !item.id) return;
    var row = document.querySelector('.letter[data-letter="' + item.id + '"]');
    if (!row) return;
    var sourceEl = row.querySelector('.letter-source');
    var timeEl = row.querySelector('.letter-time');
    var textEl = row.querySelector('.letter-text');
    var linkEl = row.querySelector('.letter-go');
    if (sourceEl && item.source) sourceEl.innerHTML = letterSourceHtml(item.source, row.dataset.platform);
    if (timeEl) timeEl.textContent = item.updated_at ? fmtUpdated(item.updated_at) : (item.time || '时间未标注');
    if (textEl) {
      textEl.textContent = item.text || '';
      textEl.hidden = !textEl.textContent;
    }
    if (linkEl && item.link) linkEl.href = item.link;
    row.classList.toggle('is-stale', item.has_update === false);
  }
  /* ---------- Today's variety notice (in-page only) ---------- */
  function noticeDismissKey() {
    return 'notice_dismissed_' + todayKey;
  }
  function noticeNorm(item, meta, assumeVariety) {
    if (!item || typeof item !== 'object') return null;
    if (String(item.date || '') !== todayKey) return null;
    var type = String(item.type || '').toLowerCase();
    if (!assumeVariety && type !== 'variety' && type !== '综艺') return null;
    var title = String(item.title || '').trim();
    if (!title) {
      var program = String(item.program || item.show || '').trim();
      var episode = String(item.episode || item.episode_no || '').trim();
      title = program + (episode ? ' ' + episode : '');
    }
    if (!title) title = '综艺更新';
    var time = String(item.time || item.update_time || '').trim();
    var place = String(item.location || item.platform || item.place || '').trim();
    var link = safeUrl(item.link);
    var updated = meta && meta.updated_at ? '更新于 ' + fmtUpdated(meta.updated_at) : '日期 ' + todayKey;
    return {
      title: title,
      time: time,
      place: place,
      link: link,
      updated: updated
    };
  }
  function collectTodayVariety(data) {
    var meta = data && data.meta && typeof data.meta === 'object' ? data.meta : {};
    var items = [];
    if (data && Array.isArray(data.events)) {
      data.events.forEach(function (event) {
        var item = noticeNorm(event, meta, false);
        if (item) items.push(item);
      });
    }
    if (data && Array.isArray(data.variety_calendar)) {
      data.variety_calendar.forEach(function (event) {
        var item = noticeNorm(event, meta, true);
        if (item) items.push(item);
      });
    }
    var seen = {};
    items = items.filter(function (item) {
      var key = item.title + '|' + item.time + '|' + item.place + '|' + item.link;
      if (seen[key]) return false;
      seen[key] = true;
      return true;
    });
    items.sort(function (a, b) {
      return String(a.time || '00:00').localeCompare(String(b.time || '00:00'));
    });
    return items;
  }
  function closeUpdateNotice(markDismissed) {
    var overlay = document.getElementById('updateNotice');
    if (!overlay || overlay.hidden) return;
    if (markDismissed) {
      try { localStorage.setItem(noticeDismissKey(), '1'); } catch (e) {}
    }
    overlay.hidden = true;
    document.body.classList.remove('notice-open');
    if (noticeLastFocus && typeof noticeLastFocus.focus === 'function') {
      noticeLastFocus.focus({ preventScroll: true });
    }
  }
  var noticeLastFocus = null;
  var noticeOverlay = document.getElementById('updateNotice');
  if (noticeOverlay) {
    var noticeCloseBtn = document.getElementById('noticeClose');
    var noticeDismissBtn = document.getElementById('noticeDismiss');
    var noticeGoBtn = document.getElementById('noticeGo');
    if (noticeCloseBtn) noticeCloseBtn.addEventListener('click', function () { closeUpdateNotice(true); });
    if (noticeDismissBtn) noticeDismissBtn.addEventListener('click', function () { closeUpdateNotice(true); });
    if (noticeGoBtn) noticeGoBtn.addEventListener('click', function () { closeUpdateNotice(true); });
    noticeOverlay.addEventListener('click', function (event) {
      if (event.target === noticeOverlay) closeUpdateNotice(true);
    });
    document.addEventListener('keydown', function (event) {
      if (!noticeOverlay.hidden && event.key === 'Escape') closeUpdateNotice(true);
    });
  }
  function maybeShowUpdateNotice(data) {
    var overlay = document.getElementById('updateNotice');
    if (!overlay) return;
    try {
      if (localStorage.getItem(noticeDismissKey()) === '1') return;
    } catch (e) {}
    var items = collectTodayVariety(data);
    if (!items.length) return;
    var list = document.getElementById('noticeList');
    var go = document.getElementById('noticeGo');
    list.innerHTML = '';
    items.forEach(function (item) {
      var li = document.createElement('li');
      li.className = 'notice-item';
      var title = document.createElement('p');
      title.className = 'notice-item-title';
      title.textContent = item.title;
      li.appendChild(title);
      var metaLine = document.createElement('p');
      metaLine.className = 'notice-item-meta';
      metaLine.textContent = [item.time || '时间待定', item.place || '平台未标注', item.updated].join(' · ');
      li.appendChild(metaLine);
      if (item.link) {
        var link = document.createElement('a');
        link.className = 'notice-item-link';
        link.href = item.link;
        link.target = '_blank';
        link.rel = 'noopener';
        link.textContent = '单独打开';
        li.appendChild(link);
      }
      list.appendChild(li);
    });
    var firstLink = items.filter(function (item) { return item.link; })[0];
    if (go) {
      if (firstLink) {
        go.href = firstLink.link;
        go.hidden = false;
      } else {
        go.hidden = true;
      }
    }
    noticeLastFocus = document.activeElement;
    overlay.hidden = false;
    document.body.classList.add('notice-open');
    var focusTarget = firstLink ? go : document.getElementById('noticeDismiss');
    if (focusTarget && typeof focusTarget.focus === 'function') {
      focusTarget.focus({ preventScroll: true });
    }
  }

  function applyWeiboSnapshot(data) {
    if (!data || !Array.isArray(data.accounts)) return;
    var byId = {};
    data.accounts.forEach(function (account) {
      if (account && account.id) byId[account.id] = account;
    });
    var failed = [];
    var ordered = [];
    letterItems.forEach(function (row) {
      var account = byId[row.dataset.letter];
      if (!account) return;
      ordered.push(account);
      var sourceEl = row.querySelector('.letter-source');
      var timeEl = row.querySelector('.letter-time');
      var textEl = row.querySelector('.letter-text');
      var linkEl = row.querySelector('.letter-go');
      var name = account.name || (sourceEl ? sourceEl.textContent : '');
      if (sourceEl) sourceEl.innerHTML = letterSourceHtml(name, row.dataset.platform);
      if (account.status === 'ok' && account.latest) {
        if (timeEl) timeEl.textContent = fmtPostTime(account.latest.published_at);
        if (textEl) {
          textEl.hidden = false;
          textEl.textContent = shortText(account.latest.text, 90);
          textEl.title = String(account.latest.text || '');
        }
        if (linkEl && account.latest.url) {
          linkEl.href = account.latest.url;
          syncWeiboApp(linkEl, account.uid ? 'https://m.weibo.cn/u/' + account.uid : account.latest.url);
        }
        row.classList.remove('is-stale');
      } else if (account.latest) {
        if (timeEl) timeEl.textContent = '暂时无法读取 · 上次 ' + fmtPostTime(account.latest.published_at);
        if (textEl) {
          textEl.hidden = false;
          textEl.textContent = shortText(account.latest.text, 90);
          textEl.title = String(account.latest.text || '');
        }
        if (linkEl && account.latest.url) {
          linkEl.href = account.latest.url;
          syncWeiboApp(linkEl, account.uid ? 'https://m.weibo.cn/u/' + account.uid : account.latest.url);
        }
        row.classList.add('is-stale');
        failed.push(name);
      } else {
        if (timeEl) timeEl.textContent = '暂时无法读取';
        if (textEl) {
          textEl.hidden = false;
          textEl.textContent = '暂时无法读取时间线';
          textEl.title = '';
        }
        if (linkEl) {
          linkEl.href = 'https://m.weibo.cn/u/' + (account.uid || '');
          syncWeiboApp(linkEl, linkEl.href);
        }
        row.classList.add('is-stale');
        failed.push(name);
      }
    });
    if (!ordered.length) return;
    liveWeibo = ordered;
    liveWeiboMeta = data.meta || null;
    if (letterNotifyMeta) {
      letterNotifyMeta.textContent = ' · 每 30 分钟同步';
    }
    updateLetterNote();
    renderLetters();
    renderLetterNotify();
  }
  function updateLetterNote() {
    if (!letterLiveNote) return;
    var stamps = [];
    if (liveWeiboMeta) stamps.push(liveWeiboMeta.checked_at || liveWeiboMeta.updated_at);
    if (liveDouyinMeta) stamps.push(liveDouyinMeta.checked_at || liveDouyinMeta.updated_at);
    var stamp = '';
    stamps.forEach(function (s) {
      if (s && (!stamp || Date.parse(s) > Date.parse(stamp))) stamp = s;
    });
    var stampMs = stamp ? Date.parse(stamp) : NaN;
    var overdue = isFinite(stampMs) && Date.now() - stampMs > 45 * 60 * 1000;
    var note = '每 30 分钟同步';
    if (stamp) note = fmtLetterStamp(stamp) + (overdue ? ' · 数据延迟（超过 45 分钟未同步）' : ' · 每 30 分钟同步');
    letterLiveNote.textContent = note;
    letterLiveNote.classList.toggle('is-stale', overdue);
  }
  function applyDouyinSnapshot(data) {
    if (!data || !data.profile) return;
    liveDouyin = data;
    liveDouyinMeta = data.meta || null;
    var row = document.querySelector('.letter[data-letter="douyin"]');
    if (row) {
      var timeEl = row.querySelector('.letter-time');
      var textEl = row.querySelector('.letter-text');
      var linkEl = row.querySelector('.letter-go');
      var count = data.profile.aweme_count;
      var hasNew = !!(data.update && data.update.has_new);
      var syncStamp = (data.meta && (data.meta.checked_at_bj || data.meta.checked_at)) || '';
      var postStamp = (data.update && (data.update.latest_post_at_bj || data.update.detected_at_bj)) ||
        (data.manual && data.manual.latest_post_at_bj) || '';
      if (timeEl) {
        if (postStamp) timeEl.textContent = '更新于 ' + fmtPostTime(postStamp);
        else timeEl.textContent = syncStamp ? ('已同步 ' + fmtPostTime(syncStamp)) : '同步中';
      }
      if (textEl) {
        textEl.textContent = hasNew ? ('更新了（作品 ' + count + '）') : '';
        textEl.hidden = !hasNew;
      }
      if (linkEl && data.meta && data.meta.profile_url) linkEl.href = data.meta.profile_url;
      row.classList.remove('is-stale');
    }
    updateLetterNote();
    renderLetters();
  }
  function fetchLiveJson(url, apply) {
    return fetch(url, { cache: 'no-store' })
      .then(function (response) {
        if (!response.ok) throw new Error(url + ' unavailable');
        return response.json();
      })
      .then(function (data) {
        if (data && typeof data === 'object') apply(data);
      })
      .catch(function () {
        /* Missing or malformed snapshot: keep the current view. */
      });
  }
  function loadLiveData() {
    if (!window.fetch || location.protocol === 'file:') return Promise.resolve();
    return Promise.all([
      fetchLiveJson('./weibo.json', applyWeiboSnapshot),
      fetchLiveJson('./douyin-profile.json', applyDouyinSnapshot)
    ]);
  }
  function applyExternalData(data) {
    if (!data || typeof data !== 'object') return;
    var sources = [];
    ['platform_heat', 'social_topics', 'indices'].forEach(function (group) {
      if (Array.isArray(data[group])) sources = sources.concat(data[group]);
    });
    sources.forEach(updateSource);
    if (Array.isArray(data.programs)) data.programs.forEach(updateProgram);
    if (Array.isArray(data.letters)) {
      data.letters.forEach(updateLetter);
      renderLetterNotify();
    }
    if (Array.isArray(data.events)) {
      setCalendarEvents(data.events, !!(data.meta && data.meta.sample));
    }
    maybeShowUpdateNotice(data);


  }
  /* ---------- 综艺：第三方指数（third-party.json + xhs-rank.json） ---------- */
  var THIRD_PARTY_URL = './third-party.json';
  var XHS_RANK_URL = './xhs-rank.json';
  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function boardStamp(iso) {
    var t = Date.parse(iso || '');
    if (!isFinite(t)) return '';
    var d = new Date(t + 8 * 3600 * 1000);
    return pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) + ' ' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes());
  }
  function tpNumber(value) {
    var n = Number(value);
    if (!isFinite(n)) return String(value || '');
    return String(n >= 1000 ? Math.round(n * 10) / 10 : Math.round(n * 100) / 100);
  }
  function tpValue(row) {
    if (!row || row.status !== 'ok') return '';
    var parts = [];
    if (row.value !== '' && row.value !== null && typeof row.value !== 'undefined') parts.push(tpNumber(row.value));
    if (row.rank) parts.push('第 ' + row.rank);
    return parts.join(' · ');
  }
  function renderTpList(listId, tagId, rows) {
    var list = document.getElementById(listId);
    var tag = document.getElementById(tagId);
    if (!list) return;
    var items = Array.isArray(rows) ? rows : [];
    if (!items.length) {
      list.innerHTML = '<p class="tp-empty">当前没有可用的第三方榜单</p>';
      if (tag) tag.textContent = '';
      return;
    }
    list.innerHTML = items.map(function (row) {
      var value = tpValue(row);
      var date = String(row.date || '').slice(5, 10);
      var stamp = '';
      var lag = false;
      if (row.key === 'maoyan' && row.date && row.time) {
        var ts = Date.parse(String(row.date) + 'T' + String(row.time) + ':00+08:00');
        if (isFinite(ts)) {
          stamp = String(row.date).slice(5, 10) + ' ' + String(row.time);
          lag = Date.now() - ts > 90 * 60 * 1000;
        }
      }
      return '<a class="tp-row" href="' + esc(row.url || '#') + '" target="_blank" rel="noopener">' +
        '<span class="tp-name">' + esc(row.source || '') + '<i>' + esc(row.board || '') + '</i></span>' +
        '<span class="tp-value' + (value ? '' : ' is-empty') + '">' + (value ? esc(value) : '未上榜') + '</span>' +
        (lag ? '<span class="tp-lag" title="该来源已超过 90 分钟未成功采集，页面保留上一次数据">数据延迟</span>' : '') +
        '<span class="tp-date' + (lag ? ' is-stale' : '') + '"' + (stamp ? ' title="最近一次成功采集：' + esc(stamp) + '（北京时间）"' : '') + '>' + esc(stamp || date) + '</span>' +
      '</a>';
    }).join('');
    if (tag) tag.textContent = '';
  }
  var XHS_TAB_PATTERN = { ys2: /宇宙闪烁/, ssbx: /声生不息/ };
  function xhsBeijingToday() {
    var d = new Date(Date.now() + 8 * 3600 * 1000);
    return pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  /* 小红书表里日期只有「12月14日」，按北京时间的今天匹配；没有今天这条就不展示，
     不拿旧日期的上榜记录冒充今天。 */
  function xhsItemDay(item) {
    var m = String((item && item.date) || '').match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
    if (!m) return '';
    return pad2(Number(m[1])) + '-' + pad2(Number(m[2]));
  }
  function xhsRankRow(item, meta) {
    if (!item || !String(item.show || '').trim()) return null;
    var day = xhsItemDay(item);
    if (!day) return null;
    var rank = Number(item.rank) || 0;
    var talks = Number(item.discussions) || 0;
    var views = String(item.views || '').trim();
    var parts = [];
    if (rank) parts.push('第 ' + rank);
    if (views) parts.push(views);
    var yearMatch = String((meta && meta.sheet_updated_at) || '').match(/^(\d{4})/);
    var year = yearMatch ? yearMatch[1] : String(new Date(Date.now() + 8 * 3600 * 1000).getUTCFullYear());
    return {
      key: 'xhs',
      source: '小红书',
      board: talks > 0 ? '综艺话题榜 · 讨论 ' + talks.toLocaleString('zh-CN') : '综艺话题榜',
      status: 'ok',
      rank: null,
      value: parts.join(' · '),
      date: year + '-' + day,
      url: 'https://www.xiaohongshu.com/search_result?keyword=' + encodeURIComponent(String(item.show))
    };
  }
  function withXhsRow(rows, xhsItems, meta, pattern) {
    var list = Array.isArray(rows) ? rows.slice() : [];
    if (!xhsItems || !xhsItems.length) return list;
    var today = xhsBeijingToday();
    var item = xhsItems.find(function (it) {
      return it && pattern.test(String(it.show || '')) && xhsItemDay(it) === today;
    });
    var row = xhsRankRow(item, meta);
    if (row) list.push(row);
    return list;
  }
  function renderThirdParty(data, xhs) {
    var programs = data && data.programs ? data.programs : {};
    var xhsItems = xhs && Array.isArray(xhs.items) ? xhs.items : [];
    var xhsMeta = (xhs && xhs.meta) || {};
    renderTpList('ysThirdParty', 'ysThirdPartyTag', withXhsRow(programs.ys2, xhsItems, xhsMeta, XHS_TAB_PATTERN.ys2));
    renderTpList('ssThirdParty', 'ssThirdPartyTag', withXhsRow(programs.ssbx, xhsItems, xhsMeta, XHS_TAB_PATTERN.ssbx));
    if (data && data.checkedAt) {
      ['ysThirdPartyTag', 'ssThirdPartyTag'].forEach(function (id) {
        var tag = document.getElementById(id);
        if (tag) tag.textContent = '更新 ' + boardStamp(data.checkedAt);
      });
    }
  }
  function loadThirdParty() {
    if (!window.fetch || location.protocol === 'file:') return Promise.resolve();
    var third = fetch(bustUrl(THIRD_PARTY_URL), { cache: 'no-store' })
      .then(function (response) {
        if (!response.ok) throw new Error('third-party ' + response.status);
        return response.json();
      })
      .catch(function () { return null; });
    var xhs = hotFetchJson(XHS_RANK_URL).catch(function () { return null; });
    return Promise.all([third, xhs, loadCloudManual()]).then(function (res) {
      renderThirdParty(applyManualThirdParty(res[0], res[2]), res[1]);
    });
  }

  /* ---------- 管理页手动补录（Supabase site_config.manual_record） ---------- */
  var cloudManualPromise = null;
  function loadCloudManual() {
    if (cloudManualPromise) return cloudManualPromise;
    var url = String(window.SUPABASE_URL || '').replace(/\/+$/, '');
    var key = String(window.SUPABASE_ANON_KEY || '');
    if (!url || !key || !window.fetch) return Promise.resolve(null);
    cloudManualPromise = fetch(url + '/rest/v1/site_config?select=value&key=eq.manual_record', {
      headers: { apikey: key },
      cache: 'no-store'
    }).then(function (res) { return res.ok ? res.json() : null; })
      .then(function (rows) { return rows && rows[0] && rows[0].value ? rows[0].value : null; })
      .catch(function () { return null; });
    return cloudManualPromise;
  }

  /* 合并仓库 manual-record.json 与 Supabase 手动补录，后者优先。 */
  function mergeManualData(base, cloud) {
    var out = { meta: {}, programs: {}, ratings: {}, topics: {} };
    function mergeOne(src) {
      if (!src || typeof src !== 'object') return;
      if (src.meta && typeof src.meta === 'object') out.meta = Object.assign({}, out.meta, src.meta);
      ['programs', 'ratings', 'topics'].forEach(function (scope) {
        var group = src[scope];
        if (!group || typeof group !== 'object') return;
        Object.keys(group).forEach(function (key) {
          var val = group[key];
          if (!val || typeof val !== 'object' || Array.isArray(val)) return;
          out[scope][key] = out[scope][key] || {};
          Object.keys(val).forEach(function (sub) {
            var item = val[sub];
            if (item && typeof item === 'object' && !Array.isArray(item)) {
              out[scope][key][sub] = Object.assign({}, out[scope][key][sub] || {}, item);
            }
          });
        });
      });
    }
    mergeOne(base);
    mergeOne(cloud);
    return out;
  }

  /* 把手动补录的每日榜单并进每日记录表格数据（只覆盖对应日期的字段）。 */
  function mergeManualDaily(data, manual) {
    var out = data && typeof data === 'object' ? JSON.parse(JSON.stringify(data)) : { programs: {} };
    out.programs = out.programs || {};
    Object.keys((manual && manual.programs) || {}).forEach(function (key) {
      var entries = manual.programs[key] || {};
      var program = out.programs[key] || (out.programs[key] = { name: key, platform: '', rows: [] });
      if (!Array.isArray(program.rows)) program.rows = [];
      Object.keys(entries).forEach(function (day) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
        var values = entries[day] || {};
        var row = program.rows.find(function (r) { return r && r.date === day; });
        if (!row) {
          row = { date: day, recorded_at: '', values: {}, episode: '' };
          program.rows.push(row);
        }
        row.values = Object.assign({}, row.values || {}, values);
      });
      program.rows.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
    });
    return out;
  }

  /* 手动补录的云合 / 灯塔排名覆盖第三方指数里的自动值（自动日期更新时保留自动）。 */
  function applyManualThirdParty(data, manual) {
    if (!data || !manual || !manual.programs) return data;
    var out = JSON.parse(JSON.stringify(data));
    out.programs = out.programs || {};
    var specs = [
      { key: 'yunhe', source: '云合数据', board: '综艺霸屏榜', field: 'yunhe_rank', url: 'https://www.enlightent.cn/' },
      { key: 'dengta', source: '灯塔专业版', board: '正片播放市占', field: 'dengta_rank', url: 'https://www.dengta.com/' }
    ];
    ['ys2', 'ssbx'].forEach(function (programKey) {
      var rows = Array.isArray(out.programs[programKey]) ? out.programs[programKey] : (out.programs[programKey] = []);
      var entries = manual.programs[programKey] || {};
      specs.forEach(function (spec) {
        var best = null;
        Object.keys(entries).forEach(function (day) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
          var raw = (entries[day] || {})[spec.field];
          if (raw === null || typeof raw === 'undefined' || raw === '') return;
          if (!best || day > best.date) best = { raw: raw, date: day };
        });
        if (!best) return;
        var auto = rows.find(function (row) { return row && row.key === spec.key; });
        if (auto && String(auto.date || '') > best.date) return;
        var rank = /^\d+$/.test(String(best.raw).trim()) ? Number(best.raw) : null;
        var row = {
          key: spec.key,
          source: spec.source,
          board: spec.board,
          status: rank ? 'ok' : 'not_ranked',
          rank: rank,
          value: '',
          date: best.date,
          url: spec.url
        };
        var index = auto ? rows.indexOf(auto) : -1;
        if (index >= 0) rows[index] = row;
        else rows.push(row);
      });
      var order = { yunhe: 0, maoyan: 1, dengta: 2 };
      rows.sort(function (a, b) {
        var oa = a && order[a.key] !== undefined ? order[a.key] : 9;
        var ob = b && order[b.key] !== undefined ? order[b.key] : 9;
        return oa - ob;
      });
    });
    return out;
  }

  /* ---------- 每日记录表 ---------- */
  var DAILY_RECORD_URL = './daily-record.json';
  var RECORD_GROUPS = {
    ys2: [
      { label: '云合', cols: [{ key: 'yunhe_rank', label: '排名' }] },
      { label: '灯塔', cols: [{ key: 'dengta_rank', label: '排名' }] },
      { label: '猫眼', cols: [{ key: 'maoyan_heat', label: '热度' }] },
      { label: '爱奇艺站内', cols: [{ key: 'heat_max', label: '峰值' }] }
    ],
    ssbx: [
      { label: '云合', hidden: true, cols: [{ key: 'yunhe_rank', label: '排名' }] },
      { label: '灯塔', cols: [{ key: 'dengta_rank', label: '排名' }] },
      { label: '猫眼', cols: [{ key: 'maoyan_heat', label: '热度' }] }
    ]
  };
  var RECORD_MAX_ROWS = 30;
  var RECORD_INT_KEYS = { heat_max: 1, maoyan_heat: 1 };
  var RECORD_RANK_KEYS = { yunhe_rank: 1, dengta_rank: 1 };
  var RECORD_HINTS = {
    yunhe_rank: '云合数据「综艺霸屏榜」名次',
    dengta_rank: '灯塔专业版「正片播放市占」综艺榜名次',
    maoyan_heat: '猫眼专业版「综艺热度」数值',
    heat_max: '当天所有 30 分钟采样中的最高站内热度'
  };
  var RECORD_GROUP_HINTS = {
    '云合': '云合数据「综艺霸屏榜」',
    '灯塔': '灯塔专业版「正片播放市占」综艺榜',
    '猫眼': '猫眼专业版「综艺热度」',
    '爱奇艺站内': '爱奇艺站内热度，每天取最高采样'
  };

  function recordText(key, value) {
    var text = String(value);
    if (RECORD_INT_KEYS[key] && isFinite(Number(value))) {
      return Number(value).toLocaleString('en-US');
    }
    if (RECORD_RANK_KEYS[key] && /^\d+$/.test(text)) {
      return '#' + text;
    }
    return text;
  }

  function renderRecordTable(tableId, key, data) {
    var table = document.getElementById(tableId);
    if (!table) return;
    var recordTag = document.getElementById(key === 'ys2' ? 'ysRecordTag' : 'ssRecordTag');
    if (recordTag) {
      var recordUpdated = data && data.updatedAt ? Date.parse(data.updatedAt) : NaN;
      var recordOverdue = isFinite(recordUpdated) && Date.now() - recordUpdated > 26 * 3600 * 1000;
      recordTag.textContent = '每日 03:00 汇总'
        + (isFinite(recordUpdated) ? ' · 更新 ' + fmtUpdated(data.updatedAt) : '')
        + (recordOverdue ? ' · 数据延迟' : '');
      recordTag.classList.toggle('is-stale', recordOverdue);
    }
    var program = data && data.programs ? data.programs[key] : null;
    var rows = program && Array.isArray(program.rows)
      ? program.rows.filter(function (row) {
          return row && String(row.date || '') < todayKey;
        }).slice(-RECORD_MAX_ROWS).reverse()
      : [];
    if (!rows.length) {
      table.innerHTML = '<tbody><tr><td class="record-empty">还没有记录，每日 03:00 生成</td></tr></tbody>';
      return;
    }
    var groups = (RECORD_GROUPS[key] || []).filter(function (group) { return !group.hidden; });
    var cols = [];
    groups.forEach(function (group) {
      group.cols.forEach(function (col, index) {
        cols.push({ key: col.key, label: col.label, groupStart: index === 0 });
      });
    });
    // 当天没有任何可展示值时（例如只采到弹幕 / 评论）不占一行
    rows = rows.filter(function (row) {
      var values = row && row.values ? row.values : {};
      return cols.some(function (col) {
        var value = values[col.key];
        return value !== null && typeof value !== 'undefined' && value !== '';
      });
    });
    if (!rows.length) {
      table.innerHTML = '<tbody><tr><td class="record-empty">还没有记录，每日 03:00 生成</td></tr></tbody>';
      return;
    }
    var groupHead = groups.map(function (group) {
      return '<th colspan="' + group.cols.length + '"' +
        (RECORD_GROUP_HINTS[group.label] ? ' title="' + esc(RECORD_GROUP_HINTS[group.label]) + '"' : '') + '>' +
        esc(group.label) + '</th>';
    }).join('');
    var head = '<thead><tr class="is-groups"><th rowspan="2">期数</th><th rowspan="2">日期</th>' + groupHead + '</tr>' +
      '<tr class="is-cols">' + cols.map(function (col) {
        return '<th' + (RECORD_HINTS[col.key] ? ' title="' + esc(RECORD_HINTS[col.key]) + '"' : '') + '>' + esc(col.label) + '</th>';
      }).join('') + '</tr></thead>';
    // 同一期的连续行合并成一格，日期收在期数里面
    var spans = rows.map(function (row, i) {
      var ep = String((row && row.episode) || '');
      var prevEp = i > 0 ? String((rows[i - 1] && rows[i - 1].episode) || '') : null;
      if (i > 0 && ep === prevEp) return 0;
      var n = 1;
      while (i + n < rows.length && String((rows[i + n] && rows[i + n].episode) || '') === ep) n++;
      return n;
    });
    var body = rows.map(function (row, i) {
      var values = row && row.values ? row.values : {};
      var date = String((row && row.date) || '');
      var episode = row && row.episode ? String(row.episode) : '';
      var cells = cols.map(function (col) {
        var value = values[col.key];
        var empty = value === null || typeof value === 'undefined' || value === '';
        return '<td class="' + (empty ? 'is-empty' : '') + (col.groupStart ? ' is-group-start' : '') + '">' +
          (empty ? '—' : esc(recordText(col.key, value))) + '</td>';
      }).join('');
      var epCell = spans[i] ? '<td class="record-ep" rowspan="' + spans[i] + '">' + esc(episode || '未播出') + '</td>' : '';
      return '<tr>' + epCell +
        '<td class="record-date" title="' + esc(date) + '">' + esc(date.slice(5)) + '</td>' + cells + '</tr>';
    }).join('');
    table.innerHTML = head + '<tbody>' + body + '</tbody>';

  }

  function renderDailyRecord(data) {
    renderRecordTable('ysRecordTable', 'ys2', data);
    renderRecordTable('ssRecordTable', 'ssbx', data);
  }

  function loadDailyRecord() {
    if (!window.fetch || location.protocol === 'file:') return Promise.resolve();
    var daily = fetch(bustUrl(DAILY_RECORD_URL), { cache: 'no-store' })
      .then(function (response) {
        if (!response.ok) throw new Error('daily-record ' + response.status);
        return response.json();
      })
      .catch(function () { return null; });
    var manual = fetch(bustUrl('./manual-record.json'), { cache: 'no-store' })
      .then(function (response) { return response.ok ? response.json() : null; })
      .catch(function () { return null; });
    return Promise.all([daily, manual, loadCloudManual()]).then(function (res) {
      var merged = mergeManualData(res[1], res[2]);
      renderDailyRecord(mergeManualDaily(res[0], merged));
      renderSsRatings(merged);
    });
  }

  /* ---------- 节目热点：节目相关微博 + 站内热度 + 社媒话题 ---------- */
  var SPOT_POST_RULES = {
    ys2: /宇宙闪烁|宇闪/,
    ssbx: /声生不息/
  };

  function spotBjDay(value) {
    var t = Date.parse(value);
    if (!isFinite(t)) return '';
    return new Date(t + 8 * 3600 * 1000).toISOString().slice(0, 10);
  }

  function spotCount(value) {
    var n = Number(value);
    if (!isFinite(n) || n <= 0) return '—';
    if (n >= 1e8) return (n / 1e8).toFixed(2).replace(/\.?0+$/, '') + '亿';
    if (n >= 1e7) return Math.round(n / 1e4) + '万';
    if (n >= 1e4) return (n / 1e4).toFixed(1).replace(/\.0$/, '') + '万';
    return Math.round(n).toLocaleString('en-US');
  }

  function spotPostTime(value) {
    var m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
    return m ? m[2] + '-' + m[3] + ' ' + m[4] + ':' + m[5] : '时间未标注';
  }

  function setSpotMetric(card, role, value, sub) {
    var valueEl = card.querySelector('[data-role="' + role + '-value"]');
    var subEl = card.querySelector('[data-role="' + role + '-sub"]');
    var metric = valueEl ? valueEl.closest('.spot-metric') : null;
    if (valueEl) valueEl.textContent = value;
    if (subEl && sub) subEl.textContent = sub;
    if (metric) metric.classList.toggle('is-pending', value === '待接入');
  }

  function renderSpotlights(data) {
    var cards = document.querySelectorAll('.spot-card[data-spot]');
    if (!cards.length) return;

    var accounts = data.weibo && Array.isArray(data.weibo.accounts) ? data.weibo.accounts : [];
    var posts = [];
    var seen = {};
    accounts.forEach(function (account) {
      var list = (Array.isArray(account.posts) ? account.posts : []).slice();
      if (account.latest) list.push(account.latest);
      list.forEach(function (post) {
        if (!post || !post.text) return;
        var id = String(post.mid || post.url || post.published_iso || post.text);
        if (seen[id]) return;
        seen[id] = true;
        post.accountName = account.name || '';
        posts.push(post);
      });
    });

    var mango = data.mango && data.mango.items && data.mango.items.ssbx ? data.mango.items.ssbx : {};
    var ratings = data.manual && data.manual.ratings && data.manual.ratings.ssbx ? data.manual.ratings.ssbx : {};
    var ratingKeys = Object.keys(ratings).sort(function (a, b) {
      return String(ratings[a].date || '').localeCompare(String(ratings[b].date || ''));
    });
    var ratingKey = ratingKeys.length ? ratingKeys[ratingKeys.length - 1] : '';
    var rating = ratingKey ? ratings[ratingKey] : null;

    var metrics = data.lyw && Array.isArray(data.lyw.metrics) ? data.lyw.metrics : [];
    var lywMeta = data.lyw && data.lyw.meta ? data.lyw.meta : null;
    var ssbxTopic = null;
    metrics.forEach(function (metric) {
      if (metric && metric.id === 'douyin_topic_ssbx') ssbxTopic = metric;
    });
    var topicMap = data.topics && data.topics.topics ? data.topics.topics : {};
    function latestTopic(key) {
      var topic = topicMap[key];
      var samples = topic && Array.isArray(topic.samples) ? topic.samples.filter(function (sample) {
        return sample && isFinite(Number(sample.value)) && Number(sample.value) > 0;
      }).sort(function (a, b) {
        return String(a.t || a.date || '').localeCompare(String(b.t || b.date || ''));
      }) : [];
      return samples.length ? samples[samples.length - 1] : null;
    }
    var yushanLast = latestTopic('douyin_yushan');
    var yushan2Last = latestTopic('douyin_yushan2');

    Array.prototype.forEach.call(cards, function (card) {
      var key = card.getAttribute('data-spot');
      var rule = SPOT_POST_RULES[key];
      var picked = rule ? posts.filter(function (post) {
        return post.accountName === '刘耀文本人' && rule.test(post.text);
      }) : [];
      picked.sort(function (a, b) {
        return String(b.published_iso || b.published_at || '').localeCompare(String(a.published_iso || a.published_at || ''));
      });
      var post = picked[0] || null;
      var postBlock = card.querySelector('.spot-post');
      var textEl = card.querySelector('[data-role="post-text"]');
      var timeEl = card.querySelector('[data-role="post-time"]');
      var authorEl = card.querySelector('[data-role="post-author"]');
      var linkEl = card.querySelector('[data-role="post-link"]');
      if (postBlock) postBlock.hidden = !post;
      if (post) {
        if (textEl) textEl.textContent = post.text;
        if (timeEl) timeEl.textContent = spotPostTime(post.published_at || post.published_iso);
        if (authorEl) authorEl.textContent = (post.screen_name || '微博') + ' · 微博';
        if (linkEl) {
          if (post.url) {
            linkEl.setAttribute('href', post.url);
            linkEl.hidden = false;
          } else {
            linkEl.hidden = true;
          }
        }
      }

      if (key === 'ys2') {
        setSpotMetric(card, 'yushan',
          yushanLast ? spotCount(yushanLast.value) : '待接入',
          yushanLast ? '#宇宙闪烁请注意 · ' + spotPostTime(yushanLast.t) : '#宇宙闪烁请注意 · 暂无采样');
        setSpotMetric(card, 'season',
          yushan2Last ? spotCount(yushan2Last.value) : '待接入',
          yushan2Last ? '#宇宙闪烁请注意2 · ' + spotPostTime(yushan2Last.t) : '#宇宙闪烁请注意2 · 暂无采样');
        [['yushan', yushanLast], ['season', yushan2Last]].forEach(function (pair) {
          var valueEl = card.querySelector('[data-role="' + pair[0] + '-value"]');
          if (valueEl && pair[1]) valueEl.title = Math.round(Number(pair[1].value)).toLocaleString('en-US') + ' 次播放';
        });
      }

      if (key === 'ssbx') {
        setSpotMetric(card, 'rating',
          rating && isFinite(Number(rating.kuyun)) ? Number(rating.kuyun).toFixed(2) + '%' : '待接入',
          rating ? ratingKey + ' ' + String(rating.date || '').slice(5) + ' · 酷云' : '酷云 · 暂无数据');
        var total = Number(mango.danmakuTotal || 0) + Number(mango.commentsTotal || 0);
        setSpotMetric(card, 'mango',
          total > 0 ? spotCount(total) : '待接入',
          total > 0 ? '弹幕 ' + spotCount(mango.danmakuTotal) + ' · 评论 ' + spotCount(mango.commentsTotal) : '芒果TV · 暂无数据');
        setSpotMetric(card, 'topic',
          ssbxTopic && ssbxTopic.display_value ? ssbxTopic.display_value : (ssbxTopic && isFinite(Number(ssbxTopic.value)) ? spotCount(ssbxTopic.value) : '待接入'),
          ssbxTopic && ssbxTopic.date ? '#声生不息 · ' + ssbxTopic.date.slice(5) + ' 快照' : '#声生不息');
        var topicSubEl = card.querySelector('[data-role="topic-sub"]');
        if (topicSubEl && lywMeta && lywMeta.generated_at) {
          topicSubEl.title = '人工快照生成于 ' + boardStamp(lywMeta.generated_at) + '（北京时间）';
        }
      }
    });
  }

  function loadSpotlights() {
    if (!window.fetch || location.protocol === 'file:') return Promise.resolve();
    function readJson(url) {
      return fetch(bustUrl(url), { cache: 'no-store' }).then(function (response) {
        if (!response.ok) throw new Error(url + ' ' + response.status);
        return response.json();
      }).catch(function () { return null; });
    }
    return Promise.all([
      readJson('./weibo.json'),
      readJson(IQIYI_METRICS_URL),
      readJson(MANGO_METRICS_URL),
      readJson(LYW_METRICS_URL),
      readJson(TOPIC_PLAYS_URL),
      readJson('./manual-record.json'),
      loadCloudManual()
    ]).then(function (res) {
      renderSpotlights({
        weibo: res[0],
        iqiyi: res[1],
        mango: res[2],
        lyw: res[3],
        topics: res[4],
        manual: mergeManualData(res[5], res[6])
      });
    });
  }

  function ratingCell(value) {
    if (value === null || typeof value === 'undefined' || value === '') return '<td class="is-empty">—</td>';
    var text = String(value);
    if (/^\d+(\.\d+)?$/.test(text)) text += '%';
    return '<td>' + esc(text) + '</td>';
  }

  function renderSsRatings(manual) {
    var table = document.getElementById('ssRatingTable');
    if (!table) return;
    var ratings = manual && manual.ratings && manual.ratings.ssbx ? manual.ratings.ssbx : {};
    var start = Date.parse('2026-11-20T00:00:00');
    var now = new Date();
    var body = '';
    for (var n = 40; n >= 1; n--) {
      var d = new Date(start + (n - 1) * 7 * 86400000);
      if (d > now) continue;
      var name = '第' + n + '期';
      var item = ratings[name] || {};
      var shown = item.date ? new Date(String(item.date) + 'T00:00:00') : d;
      body += '<tr><td class="record-ep">' + name + '</td>' +
        '<td class="rating-date">' + (shown.getMonth() + 1) + '-' + (shown.getDate() < 10 ? '0' : '') + shown.getDate() + '</td>' +
        ratingCell(item.kuyun) +
        ratingCell(item.peak_min) + ratingCell(item.peak_sec) + '</tr>';
    }
    if (!body) {
      table.innerHTML = '<tbody><tr><td class="record-empty">还没有已播期数</td></tr></tbody>';
      return;
    }
    table.innerHTML = '<thead><tr><th>期数</th><th>播出</th>' +
      '<th title="酷云 EYE 直播关注度（整期平均）">直播收视</th>' +
      '<th title="酷云 EYE 峰值关注度（分钟）">峰值/分</th>' +
      '<th title="酷云 EYE 峰值关注度（秒）">峰值/秒</th></tr></thead>' +
      '<tbody>' + body + '</tbody>';
  }

  /* ---------- 综艺：节目切换 ---------- */
  var PROGRAM_TAB_KEY = 'yqProgramTab';
  function selectProgramTab(key) {
    Array.prototype.forEach.call(document.querySelectorAll('[data-program-tab]'), function (btn) {
      var on = btn.getAttribute('data-program-tab') === key;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-program-panel]'), function (panel) {
      panel.hidden = panel.getAttribute('data-program-panel') !== key;
    });
    syncSelectedHotCard(key);
    try { localStorage.setItem(PROGRAM_TAB_KEY, key); } catch (e) {}
  }
  var PROGRAM_SHOW_MAP = { yushan: 'yushan2', shengsheng: 'shengsheng' };
  function selectedHotTagFor(show) {
    var eventCount = maoyanEventsFor(show.id).length;
    if (eventCount) {
      return '话题 ' + eventCount + ' 条';
    }
    var today = selectedHotToday();
    var hotToday = (show.hot || []).some(function (item) {
      return String(item.date || '').slice(0, 10) === today;
    });
    var maoyan = show.maoyan || {};
    var maoyanToday = String(maoyan.date || '').slice(0, 10) === today &&
      (maoyan.status === 'ok' || maoyan.status === 'stale');
    if (hotToday) return '今日有在榜';
    if (maoyanToday) return '猫眼今日有排名';
    return '今日暂无在榜';
  }
  function syncSelectedHotCard(key) {
    var showId = PROGRAM_SHOW_MAP[key] || 'yushan2';
    Array.prototype.forEach.call(document.querySelectorAll('#selectedHot [data-show-card]'), function (card) {
      card.hidden = card.getAttribute('data-show-card') !== showId;
    });
    var tag = document.getElementById('selectedHotTag');
    var show = (selectedHotShows || []).filter(function (item) { return item.id === showId; })[0];
    if (tag && show) {
      var text = selectedHotTagFor(show);
      tag.className = 'tag' + (text === '今日暂无在榜' ? '' : ' tag-real');
      tag.textContent = text;
    }
  }
  Array.prototype.forEach.call(document.querySelectorAll('[data-program-tab]'), function (btn) {
    btn.addEventListener('click', function () {
      selectProgramTab(btn.getAttribute('data-program-tab'));
    });
  });
  (function () {
    var saved = '';
    try { saved = localStorage.getItem(PROGRAM_TAB_KEY) || ''; } catch (e) {}
    if (saved && document.querySelector('[data-program-tab="' + saved + '"]')) selectProgramTab(saved);
    else syncSelectedHotCard('yushan');
  })();

  /* ---------- 综艺：爱奇艺风云榜 ---------- */
  var IQIYI_RANK_URL = './iqiyi-rank.json';
  function rankHm(iso) {
    return boardStamp(iso);
  }
  function renderIqiyiBoards(data) {
    var list = document.getElementById('yushanBoardList');
    var tag = document.getElementById('yushanBoardTag');
    if (!list) return;
    var boards = data && Array.isArray(data.boards) ? data.boards : null;
    if (!boards) {
      list.innerHTML = '<p class="board-empty">暂无榜单数据</p>';
      if (tag) {
        tag.className = 'board-tag is-muted';
        tag.textContent = '暂不可用';
      }
      return;
    }
    if (!boards.length) {
      list.innerHTML = '<p class="board-empty">当前没有上榜的榜单。</p>';
      if (tag) {
        tag.className = 'board-tag is-muted';
        tag.textContent = data.updatedAt ? '更新 ' + rankHm(data.updatedAt) : '';
      }
      return;
    }
    var keep = { hot: 1, mustsee: 1 };
    var order = { hot: 0, mustsee: 1 };
    boards = boards.filter(function (board) {
      return board && keep[board.key];
    }).sort(function (a, b) {
      return order[a.key] - order[b.key];
    });
    if (!boards.length) {
      list.innerHTML = '<p class="board-empty">热播榜 / 必看榜暂未更新。</p>';
      if (tag) {
        tag.className = 'board-tag is-muted';
        tag.textContent = data.updatedAt ? '更新 ' + rankHm(data.updatedAt) : '';
      }
      return;
    }
    list.innerHTML = boards.map(function (board) {
      var rank = Number(board.rank) || 0;
      var total = Number(board.total) || 0;
      return '<div class="board-row">' +
        '<span class="board-name">' + esc(board.name || '') + '</span>' +
        '<span class="board-rank' + (rank > 0 && rank <= 3 ? ' is-top' : '') + '">' +
          '<b>' + (rank || '-') + '</b>' +
          (total ? '<span>/ ' + total + '</span>' : '') +
        '</span>' +
      '</div>';
    }).join('');
    if (tag) {
      tag.className = 'board-tag';
      tag.textContent = data.updatedAt ? '更新 ' + rankHm(data.updatedAt) : '已更新';
    }
  }
  function loadIqiyiRank() {
    if (!window.fetch) return Promise.resolve();
    return fetch(bustUrl(IQIYI_RANK_URL), { cache: 'no-store' })
      .then(function (response) {
        if (!response.ok) throw new Error('rank ' + response.status);
        return response.json();
      })
      .then(renderIqiyiBoards)
      .catch(function () { renderIqiyiBoards(null); });
  }

  /* ---------- 综艺：节目焦点（站内峰值 + 社交动态） ---------- */
  var YS_FOCUS_URLS = {
    metrics: './iqiyi-metrics.json',
    weibo: './weibo.json',
    hotsearch: './hotsearch.json',
    douyin: './douyin-hot.json'
  };

  function focusShowText(text) {
    return /宇宙闪烁|宇闪/.test(String(text || ''));
  }
  function focusInt(value) {
    var n = Number(value);
    return isFinite(n) && n > 0 ? String(Math.round(n)) : '—';
  }
  function focusStamp(value) {
    var text = String(value || '');
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(text)) return text.slice(5, 16);
    return boardStamp(text) || '—';
  }
  function focusHeatInfo(item) {
    var history = item && Array.isArray(item.heatHistory) ? item.heatHistory : [];
    var points = history.map(function (point) {
      var t = Date.parse(point && point.t);
      var v = Number(point && point.v);
      return isFinite(t) && isFinite(v) && v > 0 ? { t: t, v: v, iso: point.t } : null;
    }).filter(Boolean).sort(function (a, b) { return a.t - b.t; });
    var latest = points.length ? points[points.length - 1] : null;
    var current = Number(item && item.heat);
    if (!isFinite(current) || current <= 0) current = latest ? latest.v : NaN;
    var peak = Number(current) || 0;
    points.forEach(function (point) {
      if (point.v > peak) peak = point.v;
    });
    return {
      current: current,
      peak: peak || NaN,
      at: latest ? latest.iso : (item && item.heatCapturedAt)
    };
  }
  function focusWeiboPosts(weibo) {
    var seen = {};
    var posts = [];
    (weibo && Array.isArray(weibo.accounts) ? weibo.accounts : []).forEach(function (account) {
      (account && Array.isArray(account.posts) ? account.posts : []).forEach(function (post) {
        if (!post || !focusShowText(post.text)) return;
        var key = String(post.mid || post.url || ((post.published_at || '') + (post.text || '')));
        if (seen[key]) return;
        seen[key] = 1;
        posts.push({
          account: String(post.screen_name || account.name || '微博'),
          text: String(post.text || ''),
          url: String(post.url || ''),
          published: String(post.published_at || post.published_iso || '')
        });
      });
    });
    posts.sort(function (a, b) { return b.published.localeCompare(a.published); });
    return posts;
  }
  function focusHotCount(hotsearch, douyin) {
    var seen = {};
    var count = 0;
    function add(word) {
      var text = String(word || '');
      if (!text || !focusShowText(text) || seen[text]) return;
      seen[text] = 1;
      count++;
    }
    (hotsearch && Array.isArray(hotsearch.items) ? hotsearch.items : []).forEach(function (item) { add(item.word); });
    (douyin && Array.isArray(douyin.matches) ? douyin.matches : []).forEach(function (item) { add(item.word); });
    (douyin && Array.isArray(douyin.boards) ? douyin.boards : []).forEach(function (board) {
      (board && Array.isArray(board.list) ? board.list : []).forEach(function (item) { add(item.word); });
    });
    return count;
  }
  function renderYsFocus(metrics, weibo, hotsearch, douyin) {
    var card = document.getElementById('ysFocusCard');
    if (!card) return;
    var ys = metrics && metrics.items ? metrics.items.ys2 : null;
    var heat = focusHeatInfo(ys);
    var posts = focusWeiboPosts(weibo);
    var hasHeat = isFinite(heat.current) || isFinite(heat.peak);
    if (!hasHeat && !posts.length) {
      card.hidden = true;
      return;
    }
    card.hidden = false;
    var peakEl = card.querySelector('[data-role="focus-peak"]');
    var currentEl = card.querySelector('[data-role="focus-current"]');
    var heatTimeEl = card.querySelector('[data-role="focus-heat-time"]');
    var postsEl = card.querySelector('[data-role="focus-posts"]');
    var socialTimeEl = card.querySelector('[data-role="focus-social-time"]');
    var hotEl = card.querySelector('[data-role="focus-hot"]');
    var postEl = card.querySelector('[data-role="focus-post"]');
    var postMetaEl = card.querySelector('[data-role="focus-post-meta"]');
    var postTextEl = card.querySelector('[data-role="focus-post-text"]');
    if (peakEl) peakEl.textContent = isFinite(heat.peak) ? focusInt(heat.peak) : '—';
    if (currentEl) currentEl.textContent = isFinite(heat.current) ? '当前 ' + focusInt(heat.current) : '当前 —';
    if (heatTimeEl) heatTimeEl.textContent = heat.at ? focusStamp(heat.at) : '—';
    if (postsEl) postsEl.textContent = posts.length ? String(posts.length) : '—';
    if (socialTimeEl) socialTimeEl.textContent = posts.length ? focusStamp(posts[0].published) : '—';
    var hotCount = focusHotCount(hotsearch, douyin);
    if (hotEl) hotEl.textContent = hotCount ? '热榜在榜 ' + hotCount + ' 条' : '热搜/热榜暂无在榜';
    var featured = null;
    for (var i = 0; i < posts.length; i++) {
      if (/宇宙闪烁请注意2|宇闪2/.test(posts[i].text)) {
        featured = posts[i];
        break;
      }
    }
    if (!featured) featured = posts[0] || null;
    if (postEl && postMetaEl && postTextEl) {
      if (featured) {
        postEl.hidden = false;
        if (featured.url) postEl.href = featured.url;
        else postEl.removeAttribute('href');
        postMetaEl.textContent = '微博 · ' + featured.account + ' · ' + focusStamp(featured.published) + ' ↗';
        postTextEl.textContent = featured.text;
        postTextEl.title = featured.text;
      } else {
        postEl.hidden = true;
        postEl.removeAttribute('href');
      }
    }
  }
  function loadYsFocus() {
    if (!window.fetch || location.protocol === 'file:') return Promise.resolve();
    function get(url) {
      return fetch(bustUrl(url), { cache: 'no-store' })
        .then(function (response) { return response.ok ? response.json() : null; })
        .catch(function () { return null; });
    }
    return Promise.all([
      get(YS_FOCUS_URLS.metrics),
      get(YS_FOCUS_URLS.weibo),
      get(YS_FOCUS_URLS.hotsearch),
      get(YS_FOCUS_URLS.douyin)
    ]).then(function (res) {
      renderYsFocus(res[0], res[1], res[2], res[3]);
    });
  }

  function loadExternalData() {
    if (!window.fetch || location.protocol === 'file:') return Promise.resolve();
    return fetch(bustUrl(DATA_URL), { cache: 'no-store' })
      .then(function (response) {
        if (!response.ok) throw new Error('data.json unavailable');
        return response.json();
      })
      .then(function (data) {
        if (data && typeof data === 'object') applyExternalData(data);
      })
      .catch(function () {
        /* Keep the built-in sample silently. */
      });
  }
  /* ---------- 刘耀文关注指标：同源读取 liuyaowen-metrics.json ---------- */
  var LYW_METRICS_URL = './liuyaowen-metrics.json';

  function lywDate(value) {
    var s = String(value || '');
    return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(5, 10) : '—';
  }
  function lywUsable(metric) {
    return metric && (metric.status === 'ok' || metric.status === 'stale');
  }
  function lywHeat(value) {
    var n = Number(value);
    if (!isFinite(n) || n <= 0) return '';
    if (n >= 10000) return (n / 10000).toFixed(1) + '万';
    return String(n);
  }

  function renderLywBoard(id, items, meta, sourceName, sourceUrl) {
    var card = document.querySelector('[data-lyw-card="' + id + '"]');
    if (!card) return 0;
    var rows = Array.isArray(items) ? items : [];
    card.hidden = !rows.length;
    if (!rows.length) return 0;

    var dateEl = card.querySelector('[data-role="date"]');
    var bodyEl = card.querySelector('[data-role="body"]');
    var sourceEl = card.querySelector('[data-role="source"]');
    if (dateEl) dateEl.textContent = lywDate(meta && meta.checked_at);
    if (bodyEl) {
      bodyEl.innerHTML = '';
      var ul = document.createElement('ul');
      ul.className = 'lyw-hot-list';
      rows.slice(0, 5).forEach(function (item) {
        var li = document.createElement('li');
        li.className = 'lyw-hot-item';
        var rank = document.createElement('span');
        rank.className = 'lyw-hot-rank';
        rank.textContent = item.rank ? '#' + item.rank : '-';
        var word = document.createElement('span');
        word.className = 'lyw-hot-word';
        word.textContent = item.word || '-';
        word.title = item.word || '';
        li.appendChild(rank);
        li.appendChild(word);
        if (item.boardList && item.boardList.length) {
          var boardEl = document.createElement('span');
          boardEl.className = 'lyw-hot-board';
          boardEl.textContent = item.boardList.join(' / ');
          li.appendChild(boardEl);
        }
        var heat = lywHeat(item.hot);
        if (heat) {
          var heatEl = document.createElement('span');
          heatEl.className = 'lyw-hot-heat';
          heatEl.textContent = heat;
          li.appendChild(heatEl);
        }
        ul.appendChild(li);
      });
      bodyEl.appendChild(ul);
    }
    if (sourceEl) {
      if (sourceUrl) sourceEl.href = sourceUrl;
      if (sourceName) sourceEl.textContent = sourceName + ' ↗';
    }
    return rows.length;
  }

  var TOPIC_PLAYS_URL = './topic-plays.json';
  var lywTopicCount = 0;
  function topicTotalText(value) {
    var n = Number(value);
    if (!isFinite(n)) return '-';
    if (n >= 1e8) return (n / 1e8).toFixed(2) + '亿';
    if (n >= 1e4) return (n / 1e4).toFixed(1) + '万';
    return String(Math.round(n));
  }
  function topicDeltaText(value) {
    var n = Math.abs(Number(value) || 0);
    if (n >= 1e8) return (n / 1e8).toFixed(2) + '亿';
    if (n >= 1e4) return (n / 1e4).toFixed(n >= 1e6 ? 0 : 1) + '万';
    return String(Math.round(n));
  }
  function topicFull(value) {
    return Math.round(Number(value) || 0).toLocaleString('zh-CN');
  }
  function topicStamp(sample) {
    if (!sample) return '—';
    var match = String(sample.t || '').match(/^\d{4}-(\d{2}-\d{2})[T ](\d{2}:\d{2})/);
    if (match) return match[1] + ' ' + match[2];
    return sample.date ? String(sample.date).slice(5) : '—';
  }
  function isDayStartSample(sample) {
    if (!sample) return false;
    if (sample.baseline === true) return true;
    return /[T ]00:\d{2}/.test(String(sample.t || ''));
  }
  function renderTopics(data) {
    var topics = data && data.topics ? data.topics : {};
    var shown = 0;
    ['douyin_liuyaowen'].forEach(function (id) {
      var rows = document.querySelectorAll('[data-lyw-topic="' + id + '"]');
      if (!rows.length) return;
      var topic = topics[id] || {};
      var samples = (Array.isArray(topic.samples) ? topic.samples : []).filter(function (x) {
        return x && isFinite(Number(x.value)) && Number(x.value) > 0;
      }).sort(function (a, b) {
        return String(a.t || a.date || '').localeCompare(String(b.t || b.date || ''));
      });
      var last = samples.length ? samples[samples.length - 1] : null;
      var lastDate = last ? String(last.date || '') : '';
      var base = null;
      for (var i = 0; i < samples.length; i++) {
        if (lastDate && String(samples[i].date || '') === lastDate && isDayStartSample(samples[i])) {
          base = samples[i];
          break;
        }
      }
      var lastVal = last ? Number(last.value) : NaN;
      var baseVal = base ? Number(base.value) : NaN;
      var hasDiff = isFinite(lastVal) && isFinite(baseVal);
      var diff = hasDiff ? lastVal - baseVal : NaN;
      var stale = false;
      if (last && last.t) {
        var age = Date.now() - Date.parse(last.t);
        stale = isFinite(age) && age > 3 * 3600 * 1000;
      }
      if (last) shown++;
      var noteEl = document.getElementById('lywTopicNote');
      if (noteEl) {
        noteEl.classList.toggle('is-stale', stale);
        noteEl.textContent = !last ? '抖音 · 暂无数据' : (stale ? '抖音 · 数据延迟' : '抖音');
        noteEl.title = !last
          ? '暂无可用采样'
          : (stale ? '最近采样已超过 3 小时，页面保留旧值，等待采集恢复' : '每小时更新');
      }
      Array.prototype.forEach.call(rows, function (row) {
        var dateEl = row.querySelector('[data-role="date"]');
        var valueEl = row.querySelector('[data-role="value"]');
        var detailEl = row.querySelector('[data-role="detail"]');
        var deltaEl = row.querySelector('[data-role="delta"]');
        var sourceEl = row.querySelector('[data-role="source"]');
        row.classList.toggle('is-empty', !last);
        if (valueEl) {
          valueEl.textContent = last ? topicTotalText(lastVal) : '-';
          valueEl.title = last ? topicFull(lastVal) + ' 次播放' : '';
          valueEl.setAttribute('aria-label', last ? topicTotalText(lastVal) + '，完整值 ' + topicFull(lastVal) + ' 次播放' : '暂无数据');
        }
        if (dateEl) {
          dateEl.textContent = last ? topicStamp(last) : '—';
          dateEl.title = last ? '采样时间（北京时间）：' + topicStamp(last) : '';
          dateEl.classList.toggle('is-stale', stale);
        }
        if (detailEl) detailEl.textContent = '';
        if (deltaEl) {
          if (hasDiff && base) {
            var sign = diff > 0 ? '+' : (diff < 0 ? '-' : '');
            deltaEl.textContent = sign ? sign + topicDeltaText(diff) : '0';
            deltaEl.classList.toggle('is-flat', diff === 0);
          } else {
            deltaEl.textContent = '-';
            deltaEl.classList.add('is-flat');
          }
          deltaEl.hidden = false;
        }
        if (sourceEl) {
          if (/^https?:\/\//i.test(String(topic.url || ''))) {
            sourceEl.setAttribute('href', String(topic.url));
            sourceEl.setAttribute('target', '_blank');
            sourceEl.setAttribute('rel', 'noopener');
            sourceEl.textContent = '↗';
            sourceEl.setAttribute('title', (topic.platform || '话题') + '话题页');
          } else {
            sourceEl.removeAttribute('href');
            sourceEl.removeAttribute('target');
            sourceEl.textContent = '';
          }
        }
      });
    });
    lywTopicCount = shown;
    var today = document.getElementById('lywToday');
    if (shown && today) today.hidden = false;
  }
  function loadTopics() {
    if (!window.fetch || location.protocol === 'file:') return Promise.resolve();
    return fetch(bustUrl(TOPIC_PLAYS_URL), { cache: 'no-store' })
      .then(function (response) {
        if (!response.ok) throw new Error('topics ' + response.status);
        return response.json();
      })
      .then(renderTopics)
      .catch(function () {
        lywTopicCount = 0;
      });
  }

  /* ---------- 数据页 · 音源（QQ音乐 / 网易云 / 酷狗） ---------- */
  var MUSIC_PLATFORMS_URL = './music-platforms.json';
  var MUSIC_PLATFORMS = ['qq', 'netease', 'kugou'];
  var MUSIC_PLATFORM_META = {
    qq: { name: 'QQ音乐', metric: '评论' },
    netease: { name: '网易云音乐', metric: '评论' },
    kugou: { name: '酷狗音乐', metric: '热度' }
  };
  var MUSIC_KIND_LABEL = { single: '单曲', album: '专辑', collab: '合作', instrumental: '伴奏', live: '现场', 'live-collab': '合作现场' };
  var srcTabs = Array.prototype.slice.call(document.querySelectorAll('.src-tab[data-src-tab]'));
  var srcPanels = Array.prototype.slice.call(document.querySelectorAll('.src-panel[data-src-panel]'));

  function activateSrcTab(name) {
    srcTabs.forEach(function (tab) {
      var on = tab.dataset.srcTab === name;
      tab.classList.toggle('is-active', on);
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
      tab.tabIndex = on ? 0 : -1;
    });
    srcPanels.forEach(function (panel) {
      panel.hidden = panel.dataset.srcPanel !== name;
    });
  }
  srcTabs.forEach(function (tab, index) {
    tab.addEventListener('click', function () { activateSrcTab(tab.dataset.srcTab); });
    tab.addEventListener('keydown', function (event) {
      var dir = event.key === 'ArrowRight' ? 1 : (event.key === 'ArrowLeft' ? -1 : 0);
      if (!dir) return;
      event.preventDefault();
      var next = (index + dir + srcTabs.length) % srcTabs.length;
      srcTabs[next].focus();
      activateSrcTab(srcTabs[next].dataset.srcTab);
    });
  });

  function srcNumber(value) {
    var n = Number(value);
    if (!isFinite(n)) return '—';
    return n.toLocaleString('en-US');
  }
  function srcCompact(value) {
    var n = Number(value);
    if (!isFinite(n)) return '—';
    if (n >= 1e8) return (n / 1e8).toFixed(2) + '亿';
    if (n >= 1e4) {
      var w = n / 1e4;
      return (w >= 1000 ? srcNumber(Math.round(w)) : w.toFixed(1)) + '万';
    }
    return srcNumber(n);
  }
  function srcDuration(seconds) {
    var n = Number(seconds);
    if (!isFinite(n) || n <= 0) return '';
    return Math.floor(n / 60) + ':' + (n % 60 < 10 ? '0' : '') + (n % 60);
  }
  function srcBuildRow(song, platform) {
    var data = (song.platforms && song.platforms[platform]) || {};
    var value = platform === 'kugou' ? (data.ownercount != null ? data.ownercount : data.favorites) : data.comments;
    var meta = MUSIC_PLATFORM_META[platform];
    var row = document.createElement('div');
    row.className = 'song-row';

    var main = document.createElement('div');
    var title = document.createElement('div');
    title.className = 'song-title';
    var strong = document.createElement('strong');
    strong.textContent = song.name || '';
    title.appendChild(strong);
    var kind = MUSIC_KIND_LABEL[song.kind] || '';
    if (kind) {
      var tag = document.createElement('span');
      tag.className = 'song-tag';
      tag.textContent = kind;
      title.appendChild(tag);
    }
    var sub = document.createElement('div');
    sub.className = 'song-sub';
    sub.textContent = [song.album, song.release, srcDuration(song.duration)].filter(Boolean).join(' · ');
    main.appendChild(title);
    main.appendChild(sub);

    var metric = document.createElement('div');
    metric.className = 'song-metric' + (value == null ? ' is-empty' : '');
    var b = document.createElement('b');
    b.textContent = value == null ? '—' : srcCompact(value);
    var i = document.createElement('i');
    i.textContent = meta.metric;
    metric.appendChild(b);
    metric.appendChild(i);

    var link = document.createElement('a');
    link.className = 'song-link';
    if (/^https?:\/\//i.test(String(data.url || ''))) {
      link.href = data.url;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = '↗';
      link.title = '打开' + meta.name + '歌曲页';
    }

    row.appendChild(main);
    row.appendChild(metric);
    row.appendChild(link);
    return row;
  }
  var musicData = null;
  var musicFilter = 'all';
  var srcFilterButtons = Array.prototype.slice.call(document.querySelectorAll('[data-music-filter]'));

  function musicSongs() {
    var songs = musicData && Array.isArray(musicData.songs) ? musicData.songs : [];
    if (musicFilter === 'ssbx') {
      songs = songs.filter(function (song) { return /声生不息/.test(String(song.album || '')); });
    }
    return songs;
  }
  function renderMusicLists() {
    if (!musicData) return;
    var songs = musicSongs();
    MUSIC_PLATFORMS.forEach(function (platform) {
      var list = document.querySelector('[data-src-list="' + platform + '"]');
      var summary = document.querySelector('[data-src-summary="' + platform + '"]');
      if (!list) return;
      var meta = MUSIC_PLATFORM_META[platform];
      var found = 0;
      var total = 0;
      list.textContent = '';
      songs.forEach(function (song) {
        var data = song.platforms && song.platforms[platform] ? song.platforms[platform] : null;
        var value = data ? (platform === 'kugou' ? (data.ownercount != null ? data.ownercount : data.favorites) : data.comments) : null;
        if (value != null) { found++; total += Number(value) || 0; }
        list.appendChild(srcBuildRow(song, platform));
      });
      if (!songs.length) {
        var empty = document.createElement('p');
        empty.className = 'song-empty';
        empty.textContent = '没有符合条件的歌曲';
        list.appendChild(empty);
      }
      if (summary) {
        var foundEl = summary.querySelector('[data-role="found"]');
        var totalEl = summary.querySelector('[data-role="total"]');
        var metricEl = summary.querySelector('[data-role="metric"]');
        if (foundEl) foundEl.textContent = '已收录 ' + found + ' / ' + songs.length + ' 首';
        if (totalEl) totalEl.textContent = found ? srcCompact(total) : '—';
        if (metricEl) metricEl.textContent = meta.metric;
      }
    });
  }
  function activateMusicFilter(key) {
    musicFilter = key === 'ssbx' ? 'ssbx' : 'all';
    srcFilterButtons.forEach(function (btn) {
      var on = btn.dataset.musicFilter === musicFilter;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    renderMusicLists();
  }
  srcFilterButtons.forEach(function (btn) {
    btn.addEventListener('click', function () { activateMusicFilter(btn.dataset.musicFilter); });
  });

  function renderMusic(data) {
    var songs = data && Array.isArray(data.songs) ? data.songs : [];
    if (!songs.length) throw new Error('empty songs');
    musicData = data;
    renderMusicLists();
    var note = document.getElementById('srcMetaNote');
    if (note) {
      var stamp = String((data.meta && data.meta.updated_at) || '').slice(0, 16).replace('T', ' ');
      var counts = (data.meta && data.meta.counts) || {};
      var scope = counts.songs ? counts.albums + ' 张专辑 · ' + counts.songs + ' 首曲目' : '共 ' + songs.length + ' 首曲目';
      var updatedAt = Date.parse(String((data.meta && data.meta.updated_at) || ''));
      var overdue = isFinite(updatedAt) && Date.now() - updatedAt > 36 * 3600 * 1000;
      note.textContent = scope + (stamp ? ' · 更新 ' + stamp.slice(5) : '') + (overdue ? ' · 数据延迟' : '');
      note.classList.toggle('is-stale', overdue);
    }
  }
  function loadMusic() {
    if (!window.fetch || location.protocol === 'file:') return Promise.resolve();
    return fetch(bustUrl(MUSIC_PLATFORMS_URL), { cache: 'no-store' })
      .then(function (response) {
        if (!response.ok) throw new Error('music ' + response.status);
        return response.json();
      })
      .then(renderMusic)
      .catch(function () {
        MUSIC_PLATFORMS.forEach(function (platform) {
          var list = document.querySelector('[data-src-list="' + platform + '"]');
          if (list && !list.querySelector('.song-row')) {
            list.innerHTML = '<p class="song-empty">数据读取失败，请稍后刷新</p>';
          }
        });
      });
  }

  function renderLywPrograms(metrics) {
    var dates = {};
    metrics.forEach(function (metric) {
      if (!metric || metric.group !== '节目榜单') return;
      var cell = document.querySelector('[data-lyw-cell="' + metric.id + '"]');
      if (!cell) return;
      var parts = [];
      if (lywUsable(metric)) {
        if (metric.rank) parts.push('#' + metric.rank);
        if (metric.display_value) parts.push(metric.display_value);
      }
      cell.textContent = parts.length ? parts.join(' · ') : '-';
      cell.classList.toggle('is-real', parts.length > 0);
      if (metric.detail) cell.title = metric.detail;
      if (metric.date) dates[metric.id] = metric.date;
    });
    var note = document.getElementById('lywProgramNote');
    if (note) {
      note.textContent = '骨朵 ' + lywDate(dates.program_shengsheng_guduo) +
        ' / 云合 ' + lywDate(dates.program_shengsheng_yunhe);
    }
  }

  function renderLywMetrics(data) {
    var metrics = Array.isArray(data && data.metrics) ? data.metrics : [];
    if (!metrics.length) throw new Error('metrics empty');
    renderLywPrograms(metrics);
  }

  function loadLywMetrics() {
    if (!window.fetch || location.protocol === 'file:') {
      return Promise.resolve();
    }
    return fetch(bustUrl(LYW_METRICS_URL), { cache: 'no-store' })
      .then(function (response) {
        if (!response.ok) throw new Error('metrics unavailable');
        return response.json();
      })
      .then(function (data) {
        if (!data || !Array.isArray(data.metrics)) throw new Error('metrics malformed');
        renderLywMetrics(data);
      })
      .catch(function () {});
  }

  /* ---------- 精选热搜：两档综艺 + 猫眼综艺榜 ---------- */
  var SELECTED_HOT_URL = './selected-hotsearch.json';
  var MAOYAN_EVENTS_URL = './maoyan-events.json';
  var MAOYAN_HIDE_NAMES = ['宋亚轩', '丁程鑫', '马嘉祺', '张真源', '贺峻霖', '严浩翔'];
  var selectedHotShows = [];
  var maoyanEventByShow = {};
  var SELECTED_HOT_EVENT_URLS = {
    shengsheng: 'https://piaofang.maoyan.com/i/tv/1607387/event?barTheme=401D1D',
    yushan2: 'https://piaofang.maoyan.com/i/tv/1800553/event?barTheme=1D2840'
  };
  function maoyanEventsFor(showId) {
    var entry = maoyanEventByShow[showId];
    return entry && Array.isArray(entry.items) ? entry.items : [];
  }

  function selectedHotShortDate(value) {
    var s = String(value || '');
    return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(5, 10) : '—';
  }
  function selectedHotToday() {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
    } catch (e) {
      return new Date().toISOString().slice(0, 10);
    }
  }

  function maoyanDayLabel(releaseDay) {
    var n = Number(releaseDay);
    if (!isFinite(n)) return '更新';
    if (n > 0) return '映后' + n + '日';
    if (n === 0) return '上映当天';
    if (n >= -60) return '映前' + Math.abs(n) + '日';
    return '早期';
  }
  function maoyanPlatformClass(platform) {
    return /抖音/.test(String(platform || '')) ? 'is-douyin' : 'is-weibo';
  }
  function maoyanPlatformLabel(platform) {
    return /抖音/.test(String(platform || '')) ? '抖音' : '微博';
  }

  function renderSelectedHotShow(show) {
    var card = document.querySelector('[data-show-card="' + show.id + '"]');
    if (!card) return;
    var today = selectedHotToday();
    var hot = (Array.isArray(show.hot) ? show.hot : []).filter(function (item) {
      return String(item.date || '').slice(0, 10) === today;
    });
    var maoyan = show.maoyan || {};
    var maoyanToday = String(maoyan.date || '').slice(0, 10) === today;
    var eventEntry = maoyanEventByShow[show.id] || null;
    var events = maoyanEventsFor(show.id);
    var dateEl = card.querySelector('[data-show-role="date"]');
    var bodyEl = card.querySelector('[data-show-role="body"]');
    var maoyanEl = card.querySelector('[data-show-role="maoyan"]');
    var sourceEl = card.querySelector('[data-show-role="source"]');

    if (dateEl) {
      dateEl.hidden = events.length > 0;
      dateEl.textContent = (hot.length || maoyanToday) ? selectedHotShortDate(today) : '今日';
    }

    if (bodyEl) {
      bodyEl.innerHTML = '';
      bodyEl.classList.toggle('is-events', events.length > 0);
      if (events.length) {
        var groups = [];
        events.forEach(function (item) {
          var last = groups[groups.length - 1];
          if (last && last.date === item.date) {
            last.items.push(item);
          } else {
            groups.push({ date: item.date, releaseDay: item.releaseDay, items: [item] });
          }
        });
        var scroll = document.createElement('div');
        scroll.className = 'mev-scroll';
        groups.forEach(function (group) {
          var wrap = document.createElement('div');
          wrap.className = 'mev-group';
          var day = document.createElement('div');
          day.className = 'mev-day';
          var dayLabel = document.createElement('b');
          dayLabel.textContent = maoyanDayLabel(group.releaseDay);
          var dayDate = document.createElement('time');
          dayDate.textContent = String(group.date || '').replace(/-/g, '.');
          day.appendChild(dayLabel);
          day.appendChild(dayDate);
          wrap.appendChild(day);
          group.items.forEach(function (item) {
            var eventUrl = /^https?:\/\//i.test(String(item.url || '')) ? String(item.url) : '';
            var row = document.createElement(eventUrl ? 'a' : 'div');
            row.className = 'mev-topic';
            if (eventUrl) {
              row.href = eventUrl;
              row.target = '_blank';
              row.rel = 'noopener';
            }
            var head = document.createElement('div');
            head.className = 'mev-topic-head';
            var badge = document.createElement('span');
            badge.className = 'mev-badge ' + maoyanPlatformClass(item.platform);
            badge.textContent = maoyanPlatformLabel(item.platform);
            var title = document.createElement('span');
            title.className = 'mev-title';
            title.textContent = '#' + String(item.title || '-') + '#';
            head.appendChild(badge);
            head.appendChild(title);
            if (eventUrl) {
              var chevron = document.createElement('span');
              chevron.className = 'mev-chevron';
              chevron.textContent = '›';
              head.appendChild(chevron);
            }
            row.appendChild(head);
            if (item.note) {
              var note = document.createElement('p');
              note.className = 'mev-note';
              note.textContent = item.note;
              row.appendChild(note);
            }
            wrap.appendChild(row);
          });
          scroll.appendChild(wrap);
        });
        bodyEl.appendChild(scroll);
      } else if (hot.length) {
        var ul = document.createElement('ul');
        ul.className = 'lyw-hot-list';
        hot.slice(0, 3).forEach(function (item) {
          var li = document.createElement('li');
          li.className = 'lyw-hot-item';
          var rank = document.createElement('span');
          rank.className = 'lyw-hot-rank';
          rank.textContent = item.rank ? '#' + item.rank : '-';
          var word = document.createElement('span');
          word.className = 'lyw-hot-word';
          word.textContent = item.word || '-';
          word.title = item.word || '';
          var meta = document.createElement('span');
          meta.className = 'lyw-hot-heat';
          meta.textContent = (item.platform_name || '') + (item.hot ? ' · ' + lywHeat(item.hot) : '');
          li.appendChild(rank);
          li.appendChild(word);
          li.appendChild(meta);
          ul.appendChild(li);
        });
        bodyEl.appendChild(ul);
      } else {
        var empty = document.createElement('span');
        empty.className = 'lyw-empty-value';
        empty.textContent = '-';
        bodyEl.appendChild(empty);
        var emptyText = document.createElement('span');
        emptyText.className = 'selected-hot-empty-text';
        emptyText.textContent = show.summary || '今日微博/抖音暂无在榜词条';
        bodyEl.appendChild(emptyText);
      }
    }

    if (maoyanEl) {
      maoyanEl.hidden = events.length > 0;
      var line;
      if (!maoyanToday) {
        line = '今日猫眼榜单未更新';
        if (maoyan.date) line += '（最新 ' + selectedHotShortDate(maoyan.date) + '）';
      } else if (maoyan.status === 'ok' || maoyan.status === 'stale') {
        line = '今日猫眼' +
          (maoyan.rank ? ' 第 ' + maoyan.rank : '') +
          (maoyan.heat ? ' · 热度 ' + maoyan.heat : '') +
          (maoyan.status === 'stale' ? '（沿用上次）' : '');
      } else if (maoyan.status === 'unlisted') {
        line = '今日未进猫眼综艺 TOP10';
        if (maoyan.last_listed) {
          line += ' · 上次 ' + selectedHotShortDate(maoyan.last_listed.date) + ' 第 ' + maoyan.last_listed.rank;
        }
      } else {
        line = '猫眼暂不可用';
      }
      maoyanEl.textContent = line;
    }

    if (sourceEl) {
      if (events.length) {
        sourceEl.href = (eventEntry && eventEntry.meta && eventEntry.meta.source_url) ||
          SELECTED_HOT_EVENT_URLS[show.id] ||
          'https://piaofang.maoyan.com/i/tv/1607387/event?barTheme=401D1D';
        sourceEl.textContent = '猫眼专业版 ↗';
      } else {
        if (maoyan.source_url) sourceEl.href = maoyan.source_url;
        sourceEl.textContent = '猫眼专业版 · 综艺榜 ↗';
      }
    }
  }

  function renderSelectedHot(data) {
    var shows = Array.isArray(data && data.shows) ? data.shows : [];
    if (!shows.length) throw new Error('selected hot empty');
    shows.forEach(renderSelectedHotShow);
    selectedHotShows = shows;
    var activeBtn = document.querySelector('[data-program-tab].is-active');
    syncSelectedHotCard(activeBtn ? activeBtn.getAttribute('data-program-tab') : 'yushan');
    var note = document.getElementById('selectedHotNote');
    if (note) note.textContent = (data.meta && data.meta.note) || '只收两档综艺相关的公开在榜词条与猫眼节目页热度；未命中/未上榜显示「-」。';
  }

  function renderSelectedHotUnavailable() {
    var tag = document.getElementById('selectedHotTag');
    if (tag) {
      tag.className = 'tag';
      tag.textContent = '暂不可用';
    }
    var note = document.getElementById('selectedHotNote');
    if (note) note.textContent = '精选热搜暂不可用；保留「-」，其他板块不受影响。';
  }

  function loadSelectedHot() {
    if (!window.fetch || location.protocol === 'file:') {
      renderSelectedHotUnavailable();
      return Promise.resolve();
    }
    var selected = fetch(bustUrl(SELECTED_HOT_URL), { cache: 'no-store' })
      .then(function (response) {
        if (!response.ok) throw new Error('selected hot unavailable');
        return response.json();
      });
    var events = fetch(bustUrl(MAOYAN_EVENTS_URL), { cache: 'no-store' })
      .then(function (response) {
        if (!response.ok) throw new Error('maoyan events unavailable');
        return response.json();
      })
      .catch(function () { return null; });
    return Promise.all([selected, events])
      .then(function (res) {
        var data = res[0];
        if (!data || !Array.isArray(data.shows)) throw new Error('selected hot malformed');
        var ev = res[1];
        maoyanEventByShow = {};
        var eventShows = ev && ev.shows && typeof ev.shows === 'object' ? ev.shows : {};
        Object.keys(eventShows).forEach(function (id) {
          var entry = eventShows[id] || {};
          var items = (Array.isArray(entry.items) ? entry.items : []).filter(function (item) {
            var title = String(item && item.title || '');
            return !MAOYAN_HIDE_NAMES.some(function (name) { return title.indexOf(name) >= 0; });
          });
          maoyanEventByShow[id] = { meta: entry.meta || {}, items: items };
        });
        renderSelectedHot(data);
      })
      .catch(function () {
        renderSelectedHotUnavailable();
      });
  }

  /* ---------- 微博热搜榜：主榜 / 文娱榜 / 实时上升，关键词命中才显示 ---------- */
  var HOTSEARCH_URL = './hotsearch.json';
  var DOUYIN_HOT_URL = './douyin-hot.json';
  var RISING_HOT_URL = './rising-hot.json';
  var WEIBO_ENT_URL = './weibo-ent.json';
  var HOTSEARCH_KEYWORDS_URL = './hotsearch-keywords.json';
  var DEFAULT_HOT_KEYWORDS = ['刘耀文', '耀文'];

  function hotsearchHeat(value) {
    var n = Number(value);
    if (!isFinite(n) || n <= 0) return '-';
    if (n >= 1e8) return (n / 1e8).toFixed(2) + '亿';
    if (n >= 1e4) return (n / 1e4).toFixed(1) + '万';
    return String(n);
  }

  function hotsearchClock(value) {
    var t = Date.parse(value);
    if (!isFinite(t)) return '';
    var d = new Date(t + 8 * 3600 * 1000);
    return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
  }

  function hotsearchWordUrl(word) {
    return 'https://s.weibo.com/weibo?q=%23' + encodeURIComponent(word) + '%23';
  }

  function weiboSearchAppUrl(word) {
    var text = String(word || '').trim();
    return text ? 'sinaweibo://searchall?q=' + encodeURIComponent(text) : '';
  }

  function douyinWordUrl(word) {
    return 'https://www.douyin.com/search/' + encodeURIComponent(word);
  }

  function hotFetchJson(url) {
    return fetch(bustUrl(url), { cache: 'no-store' }).then(function (response) {
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return response.json();
    });
  }

  function hotKeywordHit(word, keywords) {
    var text = String(word || '');
    return keywords.some(function (keyword) { return keyword && text.indexOf(keyword) >= 0; });
  }

  function hideHotrise() {
    var section = document.getElementById('hotrise');
    var group = document.getElementById('hotriseRisingGroup');
    var list = document.getElementById('hotriseRisingList');
    if (section) section.hidden = true;
    if (group) group.hidden = true;
    if (list) list.innerHTML = '';
  }

  function hotriseNode(item) {
    var li = document.createElement('li');
    li.className = 'hotrise-item';

    var rank = document.createElement('span');
    rank.className = 'hotrise-rank';
    rank.textContent = item.rank ? '#' + item.rank : '-';

    var main = document.createElement('div');
    main.className = 'hotrise-main';
    var webUrl = /^https?:\/\//i.test(String(item.url || '')) ? String(item.url) : hotsearchWordUrl(item.word);
    var appUrl = weiboSearchAppUrl(item.word);
    var link = document.createElement('a');
    link.className = 'hotrise-word';
    link.textContent = item.word;
    link.href = webUrl;
    if (appUrl) {
      link.setAttribute('data-app', appUrl);
    } else {
      link.target = '_blank';
      link.rel = 'noopener';
    }
    main.appendChild(link);

    var sub = document.createElement('span');
    sub.className = 'hotrise-sub';
    var plat = document.createElement('span');
    plat.className = 'hotrise-plat';
    plat.textContent = item.platform;
    sub.appendChild(plat);
    var board = document.createElement('span');
    board.textContent = item.boardList && item.boardList.length ? item.boardList.join(' / ') : item.board;
    sub.appendChild(board);
    if (item.label && !(item.isNew && item.label === '新')) {
      var label = document.createElement('span');
      label.className = 'hotrise-label' + (item.label === '新' ? ' is-new' : '');
      label.textContent = item.label;
      sub.appendChild(label);
    }
    if (item.isNew || Number(item.delta) >= 2) {
      var move = document.createElement('span');
      move.className = 'hotrise-delta';
      move.textContent = item.isNew ? '新上榜' : ('↑' + Number(item.delta));
      sub.appendChild(move);
    }
    main.appendChild(sub);

    var heat = document.createElement('span');
    heat.className = 'hotrise-heat';
    heat.textContent = item.heatText || hotsearchHeat(item.hot);

    var jump = document.createElement('a');
    jump.className = 'hotrise-jump';
    jump.href = webUrl;
    if (appUrl) {
      jump.setAttribute('data-app', appUrl);
    } else {
      jump.target = '_blank';
      jump.rel = 'noopener';
    }
    jump.textContent = '↗';
    jump.setAttribute('aria-label', '在微博打开热搜：' + item.word);

    li.appendChild(rank);
    li.appendChild(main);
    li.appendChild(heat);
    li.appendChild(jump);
    return li;
  }

  function renderHotrise(items, meta, keywords) {
    var section = document.getElementById('hotrise');
    var tag = document.getElementById('hotriseTag');
    var time = document.getElementById('hotriseTime');
    var group = document.getElementById('hotriseRisingGroup');
    var list = document.getElementById('hotriseRisingList');
    var foot = document.getElementById('hotriseFoot');
    if (!section || !group || !list) return;
    if (!items.length) {
      hideHotrise();
      return;
    }
    section.hidden = false;
    group.hidden = false;

    var checked = meta.checked ? new Date(meta.checked).getTime() : 0;
    var stale = checked > 0 && Date.now() - checked > 45 * 60 * 1000;
    if (tag) {
      if (stale) {
        tag.className = 'tag tag-est';
        tag.textContent = '数据延迟';
        tag.style.display = '';
      } else {
        tag.textContent = '';
        tag.style.display = 'none';
      }
    }
    if (time) {
      time.textContent = checked ? ('更新于 ' + hotsearchClock(meta.checked)) : '更新时间 —';
      if (meta.boards.length) time.textContent += ' · ' + meta.boards.join(' / ');
      if (stale) time.textContent += ' · 超过 45 分钟未更新';
    }

    list.innerHTML = '';
    items.forEach(function (item) {
      list.appendChild(hotriseNode(item));
    });
    if (foot) {
      foot.textContent = '来源：微博热搜 · 每 10 分钟采集';
    }
  }

  function loadHotrise() {
    function hideBoards() {
      renderLywBoard('douyin_hot', [], null, '', '');
      var grid = document.getElementById('lywHotGrid');
      var today = document.getElementById('lywToday');
      if (grid) grid.hidden = true;
      if (today) today.hidden = !lywTopicCount;
    }
    if (!window.fetch || location.protocol === 'file:') {
      hideHotrise();
      hideBoards();
      return Promise.resolve();
    }
    var keywordConfig = hotFetchJson(HOTSEARCH_KEYWORDS_URL).catch(function () { return null; });
    return keywordConfig.then(function (cfg) {
      var keywords = (cfg && Array.isArray(cfg.keywords) && cfg.keywords.length ? cfg.keywords : DEFAULT_HOT_KEYWORDS)
        .map(function (k) { return String(k).trim(); })
        .filter(Boolean);
      if (!keywords.length) keywords = DEFAULT_HOT_KEYWORDS.slice();
      var douyinKeywords = (cfg && Array.isArray(cfg.douyin_keywords) && cfg.douyin_keywords.length ? cfg.douyin_keywords : keywords)
        .map(function (k) { return String(k).trim(); })
        .filter(Boolean);
      if (!douyinKeywords.length) douyinKeywords = keywords.slice();
      var shownKeywords = keywords.concat(douyinKeywords.filter(function (k) { return keywords.indexOf(k) < 0; }));

      return Promise.all([
        hotFetchJson(RISING_HOT_URL).catch(function () { return null; }),
        hotFetchJson(HOTSEARCH_URL).catch(function () { return null; }),
        hotFetchJson(DOUYIN_HOT_URL).catch(function () { return null; }),
        hotFetchJson(WEIBO_ENT_URL).catch(function () { return null; })
      ]).then(function (sources) {
        var risingSource = sources[0];
        var weibo = sources[1];
        var douyin = sources[2];
        var weiboEnt = sources[3];
        var risingRows = [];
        var weiboRows = [];
        var douyinRows = [];
        var weiboLatest = 0;
        /* 超过 30 分钟没更新的榜单不再展示，避免显示已经下榜的词条 */
        var HOT_STALE_MS = 30 * 60 * 1000;
        function hotFresh(meta) {
          var ts = meta && meta.checked_at ? Date.parse(meta.checked_at) : NaN;
          return isFinite(ts) && Date.now() - ts <= HOT_STALE_MS;
        }

        if (risingSource && Array.isArray(risingSource.items) && hotFresh(risingSource.meta)) {
          var rt = risingSource.meta && risingSource.meta.checked_at ? new Date(risingSource.meta.checked_at).getTime() : 0;
          if (rt > weiboLatest) weiboLatest = rt;
          risingSource.items.forEach(function (row) {
            if (!row || !row.word || !hotKeywordHit(row.word, keywords)) return;
            risingRows.push({
              platform: '微博',
              board: '实时上升热点',
              rank: Number(row.rank) || 0,
              word: String(row.word),
              hot: Number(row.heat) || 0,
              heatText: row.heat_text ? String(row.heat_text) : '',
              url: /^https?:\/\//i.test(String(row.scheme || '')) ? row.scheme : hotsearchWordUrl(row.word)
            });
          });
        }

        // 微博热搜榜卡合并三个榜：主榜、文娱榜、实时上升；同词合并成一行并标注来源榜。
        var weiboMap = {};
        var weiboOrder = [];
        var weiboBoardOrder = { '主榜': 0, '文娱榜': 1, '实时上升': 2 };
        function addWeiboRow(row) {
          var hit = weiboMap[row.word];
          if (!hit) {
            row.boardList = [row.board];
            weiboMap[row.word] = row;
            weiboOrder.push(row);
            return;
          }
          if (hit.boardList.indexOf(row.board) < 0) hit.boardList.push(row.board);
        }

        if (weibo && Array.isArray(weibo.items) && hotFresh(weibo.meta)) {
          var wt = weibo.meta && weibo.meta.checked_at ? new Date(weibo.meta.checked_at).getTime() : 0;
          if (wt > weiboLatest) weiboLatest = wt;
          weibo.items.forEach(function (row) {
            if (!row || !row.word || !hotKeywordHit(row.word, keywords)) return;
            addWeiboRow({
              platform: '微博',
              board: '主榜',
              rank: Number(row.rank) || 0,
              word: String(row.word),
              hot: Number(row.hot) || 0,
              url: /^https?:\/\//i.test(String(row.url || '')) ? row.url : hotsearchWordUrl(row.word)
            });
          });
        }

        /* 文娱榜：完整 50 条，命中即展示 */
        if (weiboEnt && Array.isArray(weiboEnt.items) && hotFresh(weiboEnt.meta)) {
          var et = weiboEnt.meta && weiboEnt.meta.checked_at ? new Date(weiboEnt.meta.checked_at).getTime() : 0;
          if (et > weiboLatest) weiboLatest = et;
          weiboEnt.items.forEach(function (row) {
            if (!row || !row.word || !hotKeywordHit(row.word, keywords)) return;
            addWeiboRow({
              platform: '微博',
              board: '文娱榜',
              rank: Number(row.rank) || 0,
              word: String(row.word),
              hot: Number(row.heat) || 0,
              url: /^https?:\/\//i.test(String(row.scheme || '')) ? row.scheme : hotsearchWordUrl(row.word)
            });
          });
        }

        risingRows.forEach(function (row) {
          addWeiboRow({
            platform: '微博',
            board: '实时上升',
            rank: row.rank,
            word: row.word,
            hot: row.hot,
            url: row.url
          });
        });
        weiboOrder.sort(function (a, b) {
          var da = weiboBoardOrder[a.board] || 0;
          var db = weiboBoardOrder[b.board] || 0;
          if (da !== db) return da - db;
          return (a.rank || 999) - (b.rank || 999);
        });
        weiboRows = weiboOrder;

        if (douyin) {
          var douyinBoards = Array.isArray(douyin.boards) && douyin.boards.length
            ? douyin.boards
            : [{ name: (douyin.meta && douyin.meta.board) || '热点榜', list: douyin.top || [] }];
          var douyinMap = {};
          var douyinOrder = [];
          douyinBoards.forEach(function (board) {
            var boardName = String((board && board.name) || '热榜');
            var boardRows = board && Array.isArray(board.list) ? board.list : [];
            boardRows.forEach(function (row) {
              if (!row || !row.word || !hotKeywordHit(row.word, douyinKeywords)) return;
              var wordKey = String(row.word);
              var rank = Number(row.rank) || 0;
              var hitItem = douyinMap[wordKey];
              if (!hitItem) {
                douyinMap[wordKey] = {
                  platform: '抖音',
                  board: boardName,
                  boardList: [boardName],
                  rank: rank,
                  word: wordKey,
                  hot: Number(row.hot) || 0,
                  url: douyinWordUrl(wordKey)
                };
                douyinOrder.push(wordKey);
                return;
              }
              if (hitItem.boardList.indexOf(boardName) < 0) hitItem.boardList.push(boardName);
              if (rank > 0 && (!hitItem.rank || rank < hitItem.rank)) {
                hitItem.rank = rank;
                hitItem.board = boardName;
                hitItem.hot = Number(row.hot) || hitItem.hot;
                hitItem.boardList = [boardName].concat(hitItem.boardList.filter(function (name) { return name !== boardName; }));
              }
            });
          });
          douyinOrder.forEach(function (wordKey) { douyinRows.push(douyinMap[wordKey]); });
          douyinRows.sort(function (a, b) { return (a.rank || 999) - (b.rank || 999); });
        }

        var dCount = renderLywBoard('douyin_hot', douyinRows, douyin && douyin.meta, '抖音热榜', 'https://www.douyin.com/hot');
        var grid = document.getElementById('lywHotGrid');
        var today = document.getElementById('lywToday');
        if (grid) grid.hidden = !dCount;
        if (today) today.hidden = !(dCount || lywTopicCount);
        if (!weiboRows.length) {
          hideHotrise();
          return;
        }
        var hitBoards = [];
        weiboRows.forEach(function (row) {
          (row.boardList || [row.board]).forEach(function (name) {
            if (hitBoards.indexOf(name) < 0) hitBoards.push(name);
          });
        });
        renderHotrise(weiboRows, {
          checked: weiboLatest ? new Date(weiboLatest).toISOString() : '',
          boards: hitBoards
        }, shownKeywords);
      }).catch(function () {
        hideHotrise();
        hideBoards();
      });
    });
  }

  /* ---------- Supabase 配置 ---------- */
  var SUPABASE_CONFIG = {
    url: String(window.SUPABASE_URL || '').trim().replace(/\/+$/, ''),
    key: String(window.SUPABASE_ANON_KEY || '').trim()
  };
  var antiSession = null;
  function antiConfigured() {
    return !!(SUPABASE_CONFIG.url && SUPABASE_CONFIG.key);
  }
  function antiLoadSession() {
    try {
      var raw = localStorage.getItem('manyue.anti.session.v1');
      var session = raw ? JSON.parse(raw) : null;
      return session && session.access_token ? session : null;
    } catch (e) { return null; }
  }
  function antiSaveSession(session) {
    try {
      if (session) localStorage.setItem('manyue.anti.session.v1', JSON.stringify(session));
      else localStorage.removeItem('manyue.anti.session.v1');
    } catch (e) {}
    antiSession = session || null;
    if (typeof goalAdminSync === 'function') goalAdminSync();
  }

  /* ---------- 任务管理：Supabase goal_tasks ---------- */
  var GOAL_TASKS_URL = SUPABASE_CONFIG.url + '/rest/v1/goal_tasks';
  var GOAL_TARGETS_URL = SUPABASE_CONFIG.url + '/rest/v1/goal_targets';
  var GOAL_TASKS_SELECT = '*';
  var GOAL_GOAL_LABELS = { ssbx: '声生不息', ys2: '宇宙闪烁请注意2', routine: '常规任务' };
  /* 任务类别：只决定「按哪一期算」和类别 tab，不改「放在哪里」 */
  var GOAL_TASK_TYPES = {
    ys2_ep: { label: '宇宙闪烁·弹幕和评论量', goalId: 'ys2', source: 'ys2' },
    ssbx_ep: { label: '声生不息·评论和弹幕量', goalId: 'ssbx', source: 'ssbx' }
  };
  var GOAL_ADMIN_TABS = [
    { key: 'all', label: '全部' },
    { key: 'goal:ssbx', label: '声生不息' },
    { key: 'goal:ys2', label: '宇宙闪烁请注意2' },
    { key: 'goal:routine', label: '常规任务' },
    { key: 'type:ys2_ep', label: '宇宙闪烁·弹幕和评论量' },
    { key: 'type:ssbx_ep', label: '声生不息·评论和弹幕量' },
    { key: 'other', label: '未分类' }
  ];
  var goalAdminTab = 'all';
  var goalEditingId = '';
  var goalDbLoadSeq = 0;
  var goalAdminReturnFocus = null;
  var goalEditImages = [];

  function goalAdminEl(id) { return document.getElementById(id); }
  function goalAdminStatus(message, kind) {
    var el = goalAdminEl('goalTaskStatus');
    if (!el) return;
    el.textContent = message || '';
    el.className = 'anti-form-status' + (kind ? ' is-' + kind : '');
  }
  function goalAdminErrorText(response, fallback) {
    return response.text().then(function (text) {
      var detail = '';
      try {
        var body = JSON.parse(text);
        detail = body.message || body.hint || body.details || '';
      } catch (e) {}
      if (/PGRST205|Could not find the table|relation .*goal_tasks.* does not exist/i.test(text)) {
        throw new Error('任务表还没建好：请在 Supabase SQL Editor 执行 supabase/migrations/20261210130000_goal_tasks.sql，成功后刷新页面。');
      }
      if (/row-level security|permission denied|42501/i.test(text)) {
        throw new Error('当前账号没有写入权限，请确认已登录管理员账号。');
      }
      if (response.status === 401) {
        antiSaveSession(null);
        throw new Error('登录已失效，请重新登录。');
      }
      if (response.status === 403) throw new Error('当前账号没有权限，请确认任务表的 RLS 已配置。');
      if (response.status === 404) throw new Error('任务表还没建好，请先执行 supabase 里的迁移 SQL。');
      throw new Error(fallback + '（HTTP ' + response.status + '）' + (detail ? '：' + detail : ''));
    });
  }
  function taskProgressSelected() {
    var out = [];
    Array.prototype.forEach.call(document.querySelectorAll('#goalTaskProgressFields [data-progress-metric]'), function (box) {
      if (!box.checked) return;
      var metric = box.getAttribute('data-progress-metric');
      var input = document.querySelector('#goalTaskProgressFields [data-progress-target="' + metric + '"]');
      out.push({ metric: metric, target: Number((input || {}).value) || 0 });
    });
    return out;
  }
  function goalTaskEpisodeList(type) {
    var def = GOAL_TASK_TYPES[type];
    if (!def || !goalMetrics || !goalMetrics.items) return [];
    var metric = goalMetrics.items[def.source];
    var danmakuMode = pcDanmakuMode(def.goalId);
    return metricEpisodes(metric, def.goalId).map(function (ep, index) {
      return {
        key: String(ep.tvId || ep.key || ('ep-' + index)),
        label: String(ep.label || ep.title || ('第 ' + (index + 1) + ' 条')),
        url: String(ep.pageUrl || (metric && metric.pageUrl) || ''),
        comments: goalMetricRaw(ep, 'comments', 'valid'),
        danmaku: goalMetricRaw(ep, 'danmaku', danmakuMode)
      };
    });
  }
  function goalTaskEpisodeByKey(type, key) {
    var list = goalTaskEpisodeList(type);
    var wanted = String(key || '');
    for (var i = 0; i < list.length; i++) {
      if (list[i].key === wanted) return list[i];
    }
    return null;
  }
  function taskProgressRenderFields(selected, url) {
    var box = goalAdminEl('goalTaskProgressFields');
    var hint = goalAdminEl('goalTaskProgressHint');
    var detectEl = goalAdminEl('goalTaskProgressDetect');
    if (!box) return;
    var text = typeof url === 'string' ? url : String((goalAdminEl('goalTaskUrl') || {}).value || '');
    var detected = taskProgressDetect(text);
    if (detectEl) detectEl.textContent = detected ? '已识别：' + detected.label : '';
    if (!detected) {
      box.hidden = true;
      box.innerHTML = '';
      if (hint) {
        hint.textContent = text
          ? '这个链接暂时没有可统计的公开数据，进度不会显示。'
          : '粘贴可统计的链接后，勾选要展示的指标并填写目标值；不勾选就不显示进度。';
      }
      return;
    }
    var picked = {};
    (selected || []).forEach(function (item) {
      if (item && item.metric) picked[item.metric] = item;
    });
    box.innerHTML = detected.metrics.map(function (metric) {
      var sel = picked[metric.key];
      var on = !!sel;
      var target = sel && sel.target > 0 ? String(sel.target) : '';
      return '<label class="goal-admin-progress-row">' +
        '<input type="checkbox" data-progress-metric="' + esc(metric.key) + '"' + (on ? ' checked' : '') + '>' +
        '<span class="goal-admin-progress-label">' + esc(metric.label) + '</span>' +
        '<span class="goal-admin-progress-target">目标 <input type="number" min="1" step="1" inputmode="numeric" data-progress-target="' + esc(metric.key) + '" placeholder="例如 1000" value="' + esc(target) + '"' + (on ? '' : ' disabled') + '></span>' +
        '</label>';
    }).join('');
    box.hidden = false;
    if (hint) hint.textContent = '勾选后填写目标值；保存后每 15 分钟自动更新，数字来自平台公开数据。';
  }

  /* ---------- 任务火花：完成人数 → 花朵标识 ---------- */
  /* 不显示具体人数：只显示一个火花图标，靠大小区分——不足 50 人小火花，50–99 人中火花，100 人以上大火花。 */
  var FLOWER_CLIENT_KEY = 'manyue.flower.client.v1';
  var FLOWER_SENT_KEY = 'manyue.flower.sent.v1';
  var FLOWER_TIERS = [[100, 3], [50, 2], [1, 1]];
  var FLOWER_LABELS = { 1: '小火花', 2: '中火花', 3: '大火花' };
  var FLOWER_ICON = '\ud83d\udd25\ufe0f';
  var NOTE_ICON_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9.2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M9.3 9.4a2.8 2.8 0 1 1 3.9 2.6c-.9.35-1.2 1-1.2 1.9v.4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="12" cy="17.3" r="1.05" fill="currentColor"/></svg>';
  var flowerCounts = {};
  var flowerClientCache = '';
  var flowerLoading = false;
  var flowerLoadFailed = false;

  function flowerTaskId(value) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value || '')) ? String(value) : '';
  }
  function flowerClient() {
    if (flowerClientCache) return flowerClientCache;
    var value = '';
    try { value = localStorage.getItem(FLOWER_CLIENT_KEY) || ''; } catch (e) {}
    if (!/^[0-9a-z-]{16,64}$/i.test(value)) {
      value = '';
      try {
        if (window.crypto && typeof window.crypto.randomUUID === 'function') value = window.crypto.randomUUID();
      } catch (e) {}
      if (!value) {
        var chars = '0123456789abcdef';
        for (var i = 0; i < 32; i++) value += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      try { localStorage.setItem(FLOWER_CLIENT_KEY, value); } catch (e) {}
    }
    flowerClientCache = value;
    return value;
  }
  function flowerSentSet() {
    try { return JSON.parse(localStorage.getItem(FLOWER_SENT_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function flowerSaveSent(map) {
    try { localStorage.setItem(FLOWER_SENT_KEY, JSON.stringify(map)); } catch (e) {}
  }
  function flowerTier(count) {
    var n = Number(count) || 0;
    for (var i = 0; i < FLOWER_TIERS.length; i++) {
      if (n >= FLOWER_TIERS[i][0]) return FLOWER_TIERS[i][1];
    }
    return 0;
  }
  function flowerSlotHtml(taskId) {
    taskId = flowerTaskId(taskId);
    if (!taskId) return '';
    return '<span class="task-flower" data-flower-task="' + esc(taskId) + '" hidden></span>';
  }
  function flowerSyncDom() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-flower-task]'), function (slot) {
      var taskId = slot.getAttribute('data-flower-task');
      var tier = flowerTier(flowerCounts[taskId]);
      if (!tier) {
        slot.hidden = true;
        slot.className = 'task-flower';
        slot.innerHTML = '';
        slot.removeAttribute('title');
        slot.removeAttribute('aria-label');
        return;
      }
      var label = FLOWER_LABELS[tier] + ' · 已经有同好完成';
      var html = FLOWER_ICON;
      slot.className = 'task-flower tier-' + tier;
      slot.innerHTML = html;
      slot.hidden = false;
      slot.title = label;
      slot.setAttribute('aria-label', label);
    });
  }
  document.addEventListener('click', function (event) {
    var btn = event.target.closest ? event.target.closest('[data-task-note]') : null;
    if (!btn) return;
    var scope = btn.closest('.goal-task, .routine-item');
    var panel = scope ? scope.querySelector('.goal-task-note, .routine-purpose') : null;
    if (!panel) return;
    event.preventDefault();
    var open = panel.hidden;
    panel.hidden = !open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  function flowerAdd(taskId) {
    if (MI_PREVIEW) return;
    taskId = flowerTaskId(taskId);
    if (!taskId || !antiConfigured() || !window.fetch) return;
    var sent = flowerSentSet();
    if (sent[taskId]) return;
    sent[taskId] = 1;
    flowerSaveSent(sent);
    flowerCounts[taskId] = (Number(flowerCounts[taskId]) || 0) + 1;
    flowerSyncDom();
    fetch(SUPABASE_CONFIG.url + '/rest/v1/rpc/goal_task_flower', {
      method: 'POST',
      cache: 'no-store',
      headers: { apikey: SUPABASE_CONFIG.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_task: taskId, p_client: flowerClient() })
    }).then(function (response) {
      if (!response.ok) throw new Error('flower ' + response.status);
    }).catch(function () {
      var again = flowerSentSet();
      delete again[taskId];
      flowerSaveSent(again);
      flowerCounts[taskId] = Math.max(0, (Number(flowerCounts[taskId]) || 1) - 1);
      flowerSyncDom();
    });
  }
  function loadGoalFlowerCounts() {
    if (flowerLoading || flowerLoadFailed || !antiConfigured() || !window.fetch) return;
    flowerLoading = true;
    fetch(SUPABASE_CONFIG.url + '/rest/v1/rpc/goal_task_flower_counts', {
      method: 'POST',
      cache: 'no-store',
      headers: { apikey: SUPABASE_CONFIG.key, 'Content-Type': 'application/json' },
      body: '{}'
    }).then(function (response) {
      if (!response.ok) throw new Error('flower counts ' + response.status);
      return response.json();
    }).then(function (rows) {
      if (!Array.isArray(rows)) throw new Error('bad flower rows');
      var next = {};
      rows.forEach(function (row) {
        var id = flowerTaskId(row && row.task_id);
        var total = Number(row && row.total);
        if (id && isFinite(total) && total > 0) next[id] = total;
      });
      flowerCounts = next;
      flowerLoading = false;
      flowerSyncDom();
    }).catch(function () {
      flowerLoading = false;
      flowerLoadFailed = true;
    });
  }
  function goalTaskCheckinDay(taskId) {
    if (MI_PREVIEW) return;
    taskId = flowerTaskId(taskId);
    if (!taskId || !antiConfigured() || !window.fetch) return;
    fetch(SUPABASE_CONFIG.url + '/rest/v1/rpc/goal_task_checkin_day', {
      method: 'POST',
      cache: 'no-store',
      keepalive: true,
      headers: { apikey: SUPABASE_CONFIG.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_task: taskId, p_client: flowerClient() })
    }).catch(function () {});
  }
  /* ---------- 访问统计：每次页面加载上报一次（PV），同一浏览器哈希去重（近似 UV） ---------- */
  function siteVisitBeacon() {
    if (MI_PREVIEW) return;
    if (!antiConfigured() || !window.fetch) return;
    if (!/^https?:$/.test(location.protocol)) return;
    if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])$/i.test(location.hostname)) return;
    if (navigator.doNotTrack === '1' || window.doNotTrack === '1') return;
    fetch(SUPABASE_CONFIG.url + '/rest/v1/rpc/site_visit', {
      method: 'POST',
      cache: 'no-store',
      keepalive: true,
      headers: { apikey: SUPABASE_CONFIG.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_client: flowerClient(), p_path: String(location.pathname || '/').slice(0, 120) })
    }).catch(function () {});
  }

  document.addEventListener('manyue:task-checkin', function (event) {
    var detail = event && event.detail || {};
    var key = String(detail.key || '');
    if (!detail.on || key.indexOf('db:') !== 0) return;
    flowerAdd(key.slice(3));
    goalTaskCheckinDay(key.slice(3));
  });

  function loadGoalDbTasks() {
    if (!antiConfigured() || !window.fetch) {
      goalDbRows = [];
      goalDbLoaded = true;
      goalDbError = antiConfigured() ? '' : '未配置 Supabase，任务管理暂不可用。';
      goalDbVisibleSig = '';
      goalRerenderDynamic();
      renderGoalTaskAdminList();
      return Promise.resolve();
    }
    var seq = ++goalDbLoadSeq;
    var controller = window.AbortController ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, 7000) : null;
    var url = GOAL_TASKS_URL + '?select=' + encodeURIComponent(GOAL_TASKS_SELECT) +
      '&order=sort_order.asc,created_at.asc';
    return fetch(url, {
      cache: 'no-store',
      headers: { apikey: SUPABASE_CONFIG.key },
      signal: controller ? controller.signal : undefined
    }).then(function (response) {
      if (timer) clearTimeout(timer);
      if (!response.ok) return goalAdminErrorText(response, '读取任务失败');
      return response.json();
    }).then(function (rows) {
      if (seq !== goalDbLoadSeq) return;
      if (!Array.isArray(rows)) throw new Error('任务数据格式不对。');
      goalDbRows = rows;
      goalDbLoaded = true;
      goalDbError = '';
      goalDbVisibleSig = goalDbSignature();
      goalRerenderDynamic();
      renderGoalTaskAdminList();
    }).catch(function (error) {
      if (timer) clearTimeout(timer);
      if (seq !== goalDbLoadSeq) return;
      goalDbRows = [];
      goalDbLoaded = true;
      goalDbError = error && error.message ? error.message : '读取任务失败。';
      goalDbVisibleSig = '';
      goalRerenderDynamic();
      renderGoalTaskAdminList();
    });
  }
  function goalAdminState(row) {
    if (!row || row.active === false) return { label: '已下架', kind: 'is-off' };
    var state = goalDbWindowState(row);
    if (state === 'wait') return { label: '未开始', kind: 'is-wait' };
    if (state === 'end') return { label: '已结束', kind: 'is-end' };
    return { label: '上架中', kind: '' };
  }
  function goalAdminTypeDef() {
    var key = String(goalAdminTab || '');
    return key.indexOf('type:') === 0 ? (GOAL_TASK_TYPES[key.slice(5)] || null) : null;
  }
  function goalAdminTargetValue(def, epKey, metric) {
    var map = goalTargets[def.goalId] && goalTargets[def.goalId][String(epKey || '')];
    var n = map ? Number(map[metric]) : 0;
    return isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }
  function goalAdminEpisodeFill() {
    var key = String(goalAdminTab || '').slice(5);
    var def = GOAL_TASK_TYPES[key];
    if (!def) return;
    var epKey = (goalAdminEl('goalTaskAdminEpisodePick') || {}).value || '';
    var c = goalAdminEl('goalTaskAdminComments');
    var d = goalAdminEl('goalTaskAdminDanmaku');
    var cv = epKey ? goalAdminTargetValue(def, epKey, 'comments') : 0;
    var dv = epKey ? goalAdminTargetValue(def, epKey, 'danmaku') : 0;
    if (c) c.value = cv ? String(cv) : '';
    if (d) d.value = dv ? String(dv) : '';
  }
  function renderGoalEpisodeAdmin() {
    var box = goalAdminEl('goalTaskAdminEpisode');
    if (!box) return;
    var key = String(goalAdminTab || '').slice(5);
    var def = GOAL_TASK_TYPES[key];
    if (!def || !antiSession) { box.hidden = true; return; }
    box.hidden = false;
    if (goalAdminEl('goalTaskAdminEpisodeTitle')) goalAdminEl('goalTaskAdminEpisodeTitle').textContent = def.label;
    var pick = goalAdminEl('goalTaskAdminEpisodePick');
    var list = goalTaskEpisodeList(key);
    var current = pick ? String(pick.value || '') : '';
    if (!current) {
      var configured = Object.keys(goalTargets[def.goalId] || {});
      if (configured.length) current = configured[0];
    }
    if (pick) {
      pick.innerHTML = list.length
        ? '<option value="">请选择期数</option>' + list.map(function (item) {
            var stat = (typeof item.comments === 'number' || typeof item.danmaku === 'number')
              ? '（评论 ' + goalFormat(item.comments) + ' / 弹幕 ' + goalFormat(item.danmaku) + '）' : '';
            return '<option value="' + esc(item.key) + '">' + esc(item.label + stat) + '</option>';
          }).join('')
        : '<option value="">期数还没加载出来</option>';
      if (current && goalTaskEpisodeByKey(key, current)) pick.value = current;
    }
    goalAdminEpisodeFill();
  }
  function goalAdminEpisodeSave() {
    if (!antiSession) { goalAdminStatus('请先登录管理员账号。', 'err'); return; }
    var key = String(goalAdminTab || '').slice(5);
    var def = GOAL_TASK_TYPES[key];
    if (!def) return;
    var status = goalAdminEl('goalTaskAdminEpisodeStatus');
    function say(message, kind) {
      if (!status) return;
      status.textContent = message || '';
      status.className = 'anti-form-status' + (kind ? ' is-' + kind : '');
    }
    var epKey = String((goalAdminEl('goalTaskAdminEpisodePick') || {}).value || '');
    if (!epKey) { say('先选期数。', 'err'); return; }
    var values = {
      comments: Number((goalAdminEl('goalTaskAdminComments') || {}).value),
      danmaku: Number((goalAdminEl('goalTaskAdminDanmaku') || {}).value)
    };
    var bad = false;
    ['comments', 'danmaku'].forEach(function (metric) {
      var n = values[metric];
      if (!n) return;
      if (!isFinite(n) || n < 0 || Math.floor(n) !== n) bad = true;
    });
    if (bad) { say('目标要填正整数。', 'err'); return; }
    if (!(values.comments > 0) && !(values.danmaku > 0)) { say('评论和弹幕目标至少要填一个。', 'err'); return; }
    var btn = goalAdminEl('goalTaskAdminEpisodeSave');
    if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }
    say('正在保存这一期的目标…');
    var headers = {
      apikey: SUPABASE_CONFIG.key,
      Authorization: 'Bearer ' + antiSession.access_token,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal'
    };
    var jobs = ['comments', 'danmaku'].map(function (metric) {
      var n = values[metric];
      if (n > 0) {
        return fetch(GOAL_TARGETS_URL + '?on_conflict=goal_id,episode_key,metric', {
          method: 'POST',
          headers: Object.assign({}, headers, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
          body: JSON.stringify({
            goal_id: def.goalId,
            episode_key: epKey,
            metric: metric,
            target: Math.floor(n),
            updated_at: new Date().toISOString()
          })
        }).then(function (response) {
          if (!response.ok) return goalAdminErrorText(response, '目标没有保存成功');
        });
      }
      return fetch(GOAL_TARGETS_URL + '?goal_id=eq.' + encodeURIComponent(def.goalId) +
        '&episode_key=eq.' + encodeURIComponent(epKey) + '&metric=eq.' + encodeURIComponent(metric), {
        method: 'DELETE',
        headers: headers
      }).then(function (response) {
        if (!response.ok && response.status !== 404) return goalAdminErrorText(response, '目标没有清除成功');
      });
    });
    Promise.all(jobs).then(function () {
      say('已保存这一期的目标，前台已更新。', 'ok');
      return loadGoalTargets();
    }).catch(function (error) {
      var message = String(error && error.message || '保存失败，请稍后再试。');
      if (/goal_targets|Could not find the table|PGRST205|任务表还没建好|HTTP 404/.test(message)) {
        message = '目标表还没建好：请先在 Supabase 执行 supabase/migrations/20261211130000_goal_targets.sql。';
      }
      say(message, 'err');
    }).then(function () {
      if (btn) { btn.disabled = false; btn.textContent = '保存这一期目标'; }
    });
  }
  function goalAdminTabOf(row) {
    var type = String((row && row.task_type) || '');
    if (GOAL_TASK_TYPES[type]) return 'type:' + type;
    var goalId = String((row && row.goal_id) || '');
    if (GOAL_GOAL_LABELS[goalId]) return 'goal:' + goalId;
    return 'other';
  }
  function renderGoalTaskAdminTabs(rows) {
    var box = goalAdminEl('goalTaskAdminTabs');
    if (!box) return;
    if (!antiSession || !goalDbLoaded || goalDbError || !rows || !rows.length) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    var known = false;
    GOAL_ADMIN_TABS.forEach(function (tab) { if (tab.key === goalAdminTab) known = true; });
    if (!known) goalAdminTab = 'all';
    var counts = { all: rows.length };
    rows.forEach(function (row) {
      var key = goalAdminTabOf(row);
      counts[key] = (counts[key] || 0) + 1;
    });
    GOAL_ADMIN_TABS.forEach(function (tab) {
      if (tab.key.indexOf('type:') !== 0) return;
      var def = GOAL_TASK_TYPES[tab.key.slice(5)];
      if (!def) return;
      counts[tab.key] = Object.keys(goalTargets[def.goalId] || {}).length;
    });
    box.innerHTML = GOAL_ADMIN_TABS.map(function (tab) {
      return '<button type="button" data-goal-tab="' + esc(tab.key) + '"' +
        (tab.key === goalAdminTab ? ' class="is-active"' : '') + '>' + esc(tab.label) +
        '<span>' + (counts[tab.key] || 0) + '</span></button>';
    }).join('');
    box.hidden = false;
  }
  function renderGoalTaskAdminList() {
    var list = goalAdminEl('goalTaskAdminList');
    var count = goalAdminEl('goalTaskAdminCount');
    if (!list) return;
    if (count) count.textContent = goalDbLoaded && !goalDbError ? goalDbRows.length + ' 条' : '-';
    renderGoalTaskAdminTabs(goalDbRows);
    renderGoalEpisodeAdmin();
    if (!antiConfigured()) {
      list.innerHTML = '<p class="goal-admin-empty">还没有配置 Supabase，暂时不能在线管理任务。</p>';
      return;
    }
    if (!goalDbLoaded) {
      list.innerHTML = '<p class="goal-admin-empty">读取中…</p>';
      return;
    }
    if (goalDbError) {
      var sqlLink = /任务表还没建好|任务表不存在/.test(goalDbError)
        ? '<br><a href="https://supabase.com/dashboard/project/qtwrxfssethvjyycxkqv/sql/new" target="_blank" rel="noopener">打开 Supabase SQL Editor</a>'
        : '';
      list.innerHTML = '<p class="goal-admin-empty">' + esc(goalDbError) + sqlLink + '</p>';
      return;
    }
    if (!antiSession) {
      list.innerHTML = '<p class="goal-admin-empty">登录管理员账号后，这里会列出全部任务。</p>';
      return;
    }
    if (!goalDbRows.length) {
      list.innerHTML = '<p class="goal-admin-empty">还没有任务，上面新增一条吧。</p>';
      return;
    }
    var rows = goalAdminTab === 'all' ? goalDbRows : goalDbRows.filter(function (row) {
      return goalAdminTabOf(row) === goalAdminTab;
    });
    if (count) count.textContent = goalAdminTab === 'all'
      ? goalDbRows.length + ' 条'
      : rows.length + ' / ' + goalDbRows.length + ' 条';
    if (!rows.length) {
      list.innerHTML = goalAdminTypeDef()
        ? '<p class="goal-admin-empty">这一类的目标在上面的「按期目标」里设置。</p>'
        : '<p class="goal-admin-empty">这个类别下还没有任务。</p>';
      return;
    }
    list.innerHTML = rows.map(function (row) {
      var state = goalAdminState(row);
      var id = String(row.id || '');
      var url = /^https?:\/\//i.test(String(row.url || '')) ? String(row.url) : '';
      var resetRange = '';
      if (row.is_checkin !== false) {
        if (String(row.reset_start || '') === '1970-01-01' || String(row.reset_end || '') === '1970-01-01') {
          resetRange = ' · 不重置';
        } else if (row.reset_start || row.reset_end) {
          var rs = row.reset_start ? String(row.reset_start).slice(5).replace('-', '/') : '';
          var re = row.reset_end ? String(row.reset_end).slice(5).replace('-', '/') : '';
          resetRange = rs && re ? ' · 重置 ' + rs + '–' + re : (rs ? ' · 重置 ' + rs + ' 起' : ' · 重置至 ' + re);
        } else {
          resetRange = ' · 每天重置';
        }
      }
      var typeInfo = GOAL_TASK_TYPES[String(row.task_type || '')];
      var typeText = '';
      if (typeInfo) {
        var epInfo = row.episode_key ? goalTaskEpisodeByKey(String(row.task_type), row.episode_key) : null;
        typeText = typeInfo.label + (epInfo ? ' · ' + epInfo.label : '') + ' · ';
      }
      var meta = typeText + (GOAL_GOAL_LABELS[row.goal_id] || row.goal_id || '未分组') +
        ' · 排序 ' + (Number(row.sort_order) || 0) + ' · ' + goalDbWindowLabel(row) +
        (row.is_bold === true ? ' · 加粗' : '') + (row.is_red === true ? ' · 标红' : '') +
        (row.is_checkin === false ? ' · 不打卡' : '') + resetRange +
        (goalTaskImages(row.images).length ? ' · 教程 ' + goalTaskImages(row.images).length + ' 张' : '');
      return '<article class="goal-admin-item' + (row.active === false ? ' is-off' : '') + '" data-goal-row="' + esc(id) + '">' +
        '<div class="goal-admin-item-top"><strong>' + esc(String(row.title || '未命名任务')) +
          '</strong><span class="goal-admin-state ' + state.kind + '">' + state.label + '</span></div>' +
        '<p class="goal-admin-item-meta">' + esc(meta) + '</p>' +
        (url ? '<a class="goal-admin-item-link" href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(url) + '</a>' : '') +
        '<div class="goal-admin-item-actions">' +
          '<button type="button" data-goal-edit="' + esc(id) + '">编辑</button>' +
          '<button type="button" data-goal-toggle="' + esc(id) + '">' + (row.active === false ? '上架' : '下架') + '</button>' +
          '<button type="button" data-goal-del="' + esc(id) + '">删除</button>' +
        '</div>' +
      '</article>';
    }).join('');
  }
  function goalTutorialSync() {
    var box = goalAdminEl('goalTaskTutorialBox');
    var check = goalAdminEl('goalTaskTutorial');
    if (box) box.hidden = !(check && check.checked);
  }
  function goalClearImages() {
    goalEditImages.forEach(function (item) {
      if (item && item.preview && String(item.src).indexOf('blob:') === 0) URL.revokeObjectURL(item.src);
    });
    goalEditImages = [];
  }
  function goalRenderThumbs() {
    var box = goalAdminEl('goalTaskThumbs');
    if (!box) return;
    if (!goalEditImages.length) {
      box.innerHTML = '<p class="goal-admin-thumbs-empty">还没有教程图片，选几张吧。</p>';
      return;
    }
    box.innerHTML = goalEditImages.map(function (item, index) {
      return '<figure><img src="' + esc(item.src) + '" alt="教程图 ' + (index + 1) + '" />' +
        '<button type="button" data-goal-image-remove="' + index + '" aria-label="移除这张教程图">×</button></figure>';
    }).join('');
  }
  function goalSetImages(urls) {
    goalClearImages();
    goalEditImages = (urls || []).map(function (src) { return { src: src }; });
    goalRenderThumbs();
  }
  function goalUploadImages(enabled) {
    if (!enabled || !goalEditImages.length) return Promise.resolve([]);
    return Promise.all(goalEditImages.map(function (item) {
      return item.file ? antiUploadImage(item.file, 'goal-task-images', 'task') : Promise.resolve(item.src);
    }));
  }
  function goalNoteAutoSize() {
    var el = goalAdminEl('goalTaskNote');
    if (!el) return;
    var max = 168;
    el.style.height = '0px';
    var next = Math.max(36, Math.min(el.scrollHeight, max));
    el.style.height = next + 'px';
    el.style.overflowY = el.scrollHeight > max ? 'auto' : 'hidden';
  }
  function goalResetModeSync() {
    var mode = String((goalAdminEl('goalTaskResetMode') || {}).value || 'daily');
    var range = goalAdminEl('goalTaskResetRange');
    if (range) range.hidden = mode !== 'range';
    var note = goalAdminEl('goalTaskResetNote');
    if (note) note.textContent = mode === 'none'
      ? '「不重置」：打勾后一直保留，不会自动恢复。'
      : (mode === 'range'
        ? '「指定日期内每天重置」：只有这段日期内每天打开会恢复为未打卡；范围外打勾会保留。'
        : '「每天重置」：每天打开都会恢复为未打卡。');
  }
  function goalAdminResetForm() {
    var form = goalAdminEl('goalTaskForm');
    if (form) form.reset();
    goalEditingId = '';
    if (goalAdminEl('goalTaskGoal')) goalAdminEl('goalTaskGoal').value = 'ssbx';
    if (goalAdminEl('goalTaskSort')) goalAdminEl('goalTaskSort').value = '100';
    if (goalAdminEl('goalTaskActive')) goalAdminEl('goalTaskActive').checked = true;
    if (goalAdminEl('goalTaskCheckin')) goalAdminEl('goalTaskCheckin').checked = true;
    if (goalAdminEl('goalTaskBold')) goalAdminEl('goalTaskBold').checked = false;
    if (goalAdminEl('goalTaskRed')) goalAdminEl('goalTaskRed').checked = false;
    if (goalAdminEl('goalTaskTutorial')) goalAdminEl('goalTaskTutorial').checked = false;
    if (goalAdminEl('goalTaskResetMode')) goalAdminEl('goalTaskResetMode').value = 'daily';
    goalResetModeSync();
    goalClearImages();
    goalRenderThumbs();
    goalTutorialSync();
    var btn = goalAdminEl('goalTaskSubmitBtn');
    if (btn) { btn.disabled = false; btn.textContent = '保存任务'; }
    var cancel = goalAdminEl('goalTaskCancelEditBtn');
    if (cancel) cancel.hidden = true;
    taskProgressRenderFields([]);
    goalNoteAutoSize();
  }
  function goalAdminStartEdit(id) {
    var row = goalDbRows.filter(function (item) { return String(item.id) === String(id); })[0];
    if (!row) return;
    goalEditingId = String(row.id);
    if (goalAdminEl('goalTaskGoal')) goalAdminEl('goalTaskGoal').value = row.goal_id || 'ssbx';
    if (goalAdminEl('goalTaskTitle')) goalAdminEl('goalTaskTitle').value = row.title || '';
    if (goalAdminEl('goalTaskUrl')) goalAdminEl('goalTaskUrl').value = row.url || '';
    taskProgressRenderFields(taskProgressParse(row.progress_metrics));
    if (goalAdminEl('goalTaskAction')) goalAdminEl('goalTaskAction').value = row.action_label || '';
    if (goalAdminEl('goalTaskSteps')) goalAdminEl('goalTaskSteps').value = row.steps || '';
    if (goalAdminEl('goalTaskNote')) goalAdminEl('goalTaskNote').value = row.note || '';
    goalNoteAutoSize();
    if (goalAdminEl('goalTaskStart')) goalAdminEl('goalTaskStart').value = antiLocalValue(row.starts_at);
    if (goalAdminEl('goalTaskEnd')) goalAdminEl('goalTaskEnd').value = antiLocalValue(row.ends_at);
    var resetStartValue = row.reset_start ? String(row.reset_start) : '';
    var resetEndValue = row.reset_end ? String(row.reset_end) : '';
    var resetMode = (resetStartValue === '1970-01-01' || resetEndValue === '1970-01-01')
      ? 'none'
      : ((resetStartValue || resetEndValue) ? 'range' : 'daily');
    if (goalAdminEl('goalTaskResetMode')) goalAdminEl('goalTaskResetMode').value = resetMode;
    if (goalAdminEl('goalTaskResetStart')) goalAdminEl('goalTaskResetStart').value = resetMode === 'range' ? resetStartValue : '';
    if (goalAdminEl('goalTaskResetEnd')) goalAdminEl('goalTaskResetEnd').value = resetMode === 'range' ? resetEndValue : '';
    goalResetModeSync();
    if (goalAdminEl('goalTaskSort')) goalAdminEl('goalTaskSort').value = String(Number(row.sort_order) || 0);
    if (goalAdminEl('goalTaskActive')) goalAdminEl('goalTaskActive').checked = row.active !== false;
    if (goalAdminEl('goalTaskCheckin')) goalAdminEl('goalTaskCheckin').checked = row.is_checkin !== false;
    if (goalAdminEl('goalTaskBold')) goalAdminEl('goalTaskBold').checked = row.is_bold === true;
    if (goalAdminEl('goalTaskRed')) goalAdminEl('goalTaskRed').checked = row.is_red === true;
    goalSetImages(goalTaskImages(row.images));
    if (goalAdminEl('goalTaskTutorial')) goalAdminEl('goalTaskTutorial').checked = goalEditImages.length > 0;
    goalTutorialSync();
    var btn = goalAdminEl('goalTaskSubmitBtn');
    if (btn) { btn.disabled = false; btn.textContent = '保存修改'; }
    var cancel = goalAdminEl('goalTaskCancelEditBtn');
    if (cancel) cancel.hidden = false;
    goalAdminStatus('正在编辑「' + (row.title || '这条任务') + '」，改完点保存。');
    var form = goalAdminEl('goalTaskForm');
    if (form && form.scrollIntoView) form.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  function goalAdminToggle(id) {
    if (!antiSession) { goalAdminStatus('请先登录管理员账号。', 'err'); return; }
    var row = goalDbRows.filter(function (item) { return String(item.id) === String(id); })[0];
    if (!row) return;
    goalAdminStatus(row.active === false ? '正在上架…' : '正在下架…');
    fetch(GOAL_TASKS_URL + '?id=eq.' + encodeURIComponent(id), {
      method: 'PATCH',
      headers: {
        apikey: SUPABASE_CONFIG.key,
        Authorization: 'Bearer ' + antiSession.access_token,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal'
      },
      body: JSON.stringify({ active: row.active === false, updated_at: new Date().toISOString() })
    }).then(function (response) {
      if (!response.ok) return goalAdminErrorText(response, '状态没有保存');
      goalAdminStatus(row.active === false ? '已上架。' : '已下架，访客那边会立刻隐藏。', 'ok');
      return loadGoalDbTasks();
    }).catch(function (error) {
      goalAdminStatus(error && error.message ? error.message : '操作失败，请稍后再试。', 'err');
    });
  }
  function goalAdminDelete(id) {
    if (!antiSession) { goalAdminStatus('请先登录管理员账号。', 'err'); return; }
    var row = goalDbRows.filter(function (item) { return String(item.id) === String(id); })[0];
    if (!row) return;
    if (!window.confirm('确定删除「' + (row.title || '这条任务') + '」？删除后无法恢复。')) return;
    goalAdminStatus('正在删除…');
    fetch(GOAL_TASKS_URL + '?id=eq.' + encodeURIComponent(id), {
      method: 'DELETE',
      headers: {
        apikey: SUPABASE_CONFIG.key,
        Authorization: 'Bearer ' + antiSession.access_token,
        Prefer: 'return=minimal'
      }
    }).then(function (response) {
      if (!response.ok) return goalAdminErrorText(response, '删除失败');
      if (goalEditingId === String(id)) goalAdminResetForm();
      goalAdminStatus('已删除。', 'ok');
      return loadGoalDbTasks();
    }).catch(function (error) {
      goalAdminStatus(error && error.message ? error.message : '删除失败，请稍后再试。', 'err');
    });
  }
  function goalAdminSync() {
    var login = goalAdminEl('goalAdminLoginForm');
    var sessionBox = goalAdminEl('goalAdminSession');
    var form = goalAdminEl('goalTaskForm');
    var who = goalAdminEl('goalAdminWho');
    var email = goalAdminEl('goalAdminUserEmail');
    if (!login || !sessionBox || !form) return;
    if (!antiConfigured()) {
      login.hidden = true;
      sessionBox.hidden = true;
      form.hidden = true;
      if (who) who.textContent = '还没有配置 Supabase';
      renderGoalTaskAdminList();
      return;
    }
    if (antiSession) {
      login.hidden = true;
      sessionBox.hidden = false;
      form.hidden = false;
      if (email) email.textContent = antiSession.email || '-';
      if (who) who.textContent = '已登录 · 保存后自动刷新前台';
    } else {
      login.hidden = false;
      sessionBox.hidden = true;
      form.hidden = true;
      if (who) who.textContent = '管理员登录后可以增删改';
    }
    renderGoalTaskAdminList();
  }
  function goalTaskEpisodesRefresh() {
    if (!window.fetch) return;
    function readJson(url) {
      return fetch(bustUrl(url), { cache: 'no-store' }).then(function (response) {
        return response.ok ? response.json() : null;
      }).catch(function () { return null; });
    }
    Promise.all([readJson(IQIYI_METRICS_URL), readJson(MANGO_METRICS_URL)]).then(function (res) {
      var iqiyi = (res[0] && res[0].items) || {};
      var mango = (res[1] && res[1].items) || {};
      if (!Object.keys(iqiyi).length && !Object.keys(mango).length) return;
      var merged = {};
      Object.keys(iqiyi).forEach(function (key) { merged[key] = Object.assign({}, iqiyi[key]); });
      Object.keys(mango).forEach(function (key) { merged[key] = Object.assign({}, merged[key] || {}, mango[key]); });
      goalMetrics = { items: merged };
      renderGoalEpisodeAdmin();
    });
  }
  function goalAdminOpen() {
    var modal = goalAdminEl('goalAdmin');
    if (!modal) return;
    var fresh = antiLoadSession();
    if (fresh) antiSession = fresh;
    else if (antiSession) antiSaveSession(null);
    goalAdminReturnFocus = document.activeElement;
    modal.hidden = false;
    document.body.classList.add('goal-admin-open');
    goalAdminSync();
    loadGoalDbTasks();
    goalTaskEpisodesRefresh();
    setTimeout(function () {
      var target = antiSession ? goalAdminEl('goalTaskTitle') : goalAdminEl('goalAdminEmail');
      if (!target) target = goalAdminEl('goalAdminClose');
      if (target) target.focus();
    }, 40);
  }
  function goalAdminClose() {
    var modal = goalAdminEl('goalAdmin');
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    document.body.classList.remove('goal-admin-open');
    if (goalAdminReturnFocus && goalAdminReturnFocus.focus) goalAdminReturnFocus.focus();
    goalAdminReturnFocus = null;
  }
  function initGoalAdmin() {
    var entry = goalAdminEl('goalAdminBtn');
    var modal = goalAdminEl('goalAdmin');
    if (!entry || !modal) return;

    entry.addEventListener('click', goalAdminOpen);
    var close = goalAdminEl('goalAdminClose');
    if (close) close.addEventListener('click', goalAdminClose);
    modal.addEventListener('click', function (event) {
      if (event.target === modal) goalAdminClose();
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && !modal.hidden) goalAdminClose();
    });

    var loginForm = goalAdminEl('goalAdminLoginForm');
    if (loginForm) {
      loginForm.addEventListener('submit', function (event) {
        event.preventDefault();
        if (!antiConfigured()) { goalAdminStatus('还没有配置 Supabase。', 'err'); return; }
        var email = String((goalAdminEl('goalAdminEmail') || {}).value || '').trim();
        var password = String((goalAdminEl('goalAdminPassword') || {}).value || '');
        if (!email || !password) { goalAdminStatus('邮箱和密码都要填。', 'err'); return; }
        var btn = goalAdminEl('goalAdminLoginBtn');
        if (btn) { btn.disabled = true; btn.textContent = '登录中…'; }
        goalAdminStatus('正在登录…');
        fetch(SUPABASE_CONFIG.url + '/auth/v1/token?grant_type=password', {
          method: 'POST',
          headers: { apikey: SUPABASE_CONFIG.key, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email, password: password })
        }).then(function (response) {
          return response.json().catch(function () { return {}; }).then(function (data) {
            if (!response.ok || !data.access_token) {
              throw new Error(data.error_description || data.msg || data.message || '账号或密码不对，登录没有成功。');
            }
            antiSaveSession({
              access_token: data.access_token,
              expires_at: Date.now() + (Number(data.expires_in) || 3600) * 1000,
              email: (data.user && data.user.email) || email
            });
            loginForm.reset();
            goalAdminStatus('登录成功，可以新增任务了。', 'ok');
            goalAdminSync();
            return loadGoalDbTasks();
          });
        }).catch(function (error) {
          goalAdminStatus(error && error.message ? error.message : '登录失败，请稍后再试。', 'err');
        }).then(function () {
          if (btn) { btn.disabled = false; btn.textContent = '登录'; }
        });
      });
    }

    var logout = goalAdminEl('goalAdminLogoutBtn');
    if (logout) {
      logout.addEventListener('click', function () {
        antiSaveSession(null);
        goalAdminResetForm();
        goalAdminStatus('已退出登录。');
        goalAdminSync();
        goalRerenderDynamic();
      });
    }

    var cancelEdit = goalAdminEl('goalTaskCancelEditBtn');
    if (cancelEdit) {
      cancelEdit.addEventListener('click', function () {
        goalAdminResetForm();
        goalAdminStatus('已取消编辑。');
      });
    }

    var noteInput = goalAdminEl('goalTaskNote');
    if (noteInput) {
      noteInput.addEventListener('input', goalNoteAutoSize);
      goalNoteAutoSize();
    }
    var tutorialCheck = goalAdminEl('goalTaskTutorial');
    if (tutorialCheck) tutorialCheck.addEventListener('change', goalTutorialSync);
    var imageInput = goalAdminEl('goalTaskImages');
    if (imageInput) {
      imageInput.addEventListener('change', function () {
        Array.prototype.forEach.call(imageInput.files || [], function (file) {
          if (!/^image\/(jpeg|png|webp|gif)$/i.test(file.type)) {
            goalAdminStatus('只支持 JPG / PNG / WebP / GIF 图片。', 'err');
            return;
          }
          if (file.size > 5 * 1024 * 1024) {
            goalAdminStatus('「' + file.name + '」超过 5MB，压缩后再传。', 'err');
            return;
          }
          goalEditImages.push({ src: URL.createObjectURL(file), file: file, preview: true });
        });
        imageInput.value = '';
        goalRenderThumbs();
      });
    }
    var thumbBox = goalAdminEl('goalTaskThumbs');
    if (thumbBox) {
      thumbBox.addEventListener('click', function (event) {
        var button = event.target.closest ? event.target.closest('[data-goal-image-remove]') : null;
        if (!button) return;
        var index = Number(button.getAttribute('data-goal-image-remove'));
        var item = goalEditImages[index];
        if (item && item.preview && String(item.src).indexOf('blob:') === 0) URL.revokeObjectURL(item.src);
        goalEditImages.splice(index, 1);
        goalRenderThumbs();
      });
    }
    goalTutorialSync();
    goalRenderThumbs();
    var progressFields = goalAdminEl('goalTaskProgressFields');
    if (progressFields) {
      progressFields.addEventListener('change', function (event) {
        var box = event.target;
        if (!box || box.type !== 'checkbox') return;
        var input = progressFields.querySelector('[data-progress-target="' + box.getAttribute('data-progress-metric') + '"]');
        if (!input) return;
        input.disabled = !box.checked;
        if (box.checked) {
          input.focus();
          input.select();
        }
      });
    }
    var progressUrl = goalAdminEl('goalTaskUrl');
    if (progressUrl) {
      progressUrl.addEventListener('input', function () {
        var selected = taskProgressSelected();
        taskProgressRenderFields(selected);
      });
      progressUrl.addEventListener('change', function () {
        taskProgressRenderFields(taskProgressSelected());
      });
    }
    var resetModeSelect = goalAdminEl('goalTaskResetMode');
    if (resetModeSelect) resetModeSelect.addEventListener('change', goalResetModeSync);
    var taskForm = goalAdminEl('goalTaskForm');
    if (taskForm) {
      taskForm.addEventListener('submit', function (event) {
        event.preventDefault();
        if (!antiSession) { goalAdminStatus('请先登录管理员账号。', 'err'); return; }
        var title = String((goalAdminEl('goalTaskTitle') || {}).value || '').trim();
        var url = String((goalAdminEl('goalTaskUrl') || {}).value || '').trim();
        var action = String((goalAdminEl('goalTaskAction') || {}).value || '').trim();
        var steps = String((goalAdminEl('goalTaskSteps') || {}).value || '').trim();
        var noteText = String((goalAdminEl('goalTaskNote') || {}).value || '').trim();
        var startValue = String((goalAdminEl('goalTaskStart') || {}).value || '');
        var endValue = String((goalAdminEl('goalTaskEnd') || {}).value || '');
        if (!title) { goalAdminStatus('任务标题不能为空。', 'err'); return; }
        if (url && !/^https?:\/\//i.test(url)) { goalAdminStatus('链接要以 http:// 或 https:// 开头。', 'err'); return; }
        var start = startValue ? new Date(startValue) : null;
        var end = endValue ? new Date(endValue) : null;
        if (start && isNaN(start.getTime())) { goalAdminStatus('开始时间格式不对。', 'err'); return; }
        if (end && isNaN(end.getTime())) { goalAdminStatus('结束时间格式不对。', 'err'); return; }
        if (start && end && end <= start) { goalAdminStatus('结束时间要晚于开始时间。', 'err'); return; }
        var resetMode = String((goalAdminEl('goalTaskResetMode') || {}).value || 'daily');
        var resetStartValue = '';
        var resetEndValue = '';
        if (resetMode === 'range') {
          resetStartValue = String((goalAdminEl('goalTaskResetStart') || {}).value || '');
          resetEndValue = String((goalAdminEl('goalTaskResetEnd') || {}).value || '');
          if (!resetStartValue || !resetEndValue) { goalAdminStatus('选「指定日期内每天重置」后，开始和结束日期都要填。', 'err'); return; }
          if (resetEndValue < resetStartValue) { goalAdminStatus('重置结束日期不能早于开始日期。', 'err'); return; }
        } else if (resetMode === 'none') {
          resetStartValue = '1970-01-01';
          resetEndValue = '1970-01-01';
        }
        var progressMetrics = [];
        var progressError = '';
        Array.prototype.forEach.call(document.querySelectorAll('#goalTaskProgressFields [data-progress-metric]'), function (box) {
          if (!box.checked) return;
          var metric = box.getAttribute('data-progress-metric');
          var input = document.querySelector('#goalTaskProgressFields [data-progress-target="' + metric + '"]');
          var target = Number((input || {}).value);
          if (!metric || !isFinite(target) || target <= 0 || Math.floor(target) !== target) {
            progressError = '任务进度目标要填正整数。';
            return;
          }
          progressMetrics.push({ metric: metric, target: target });
        });
        if (progressError) { goalAdminStatus(progressError, 'err'); return; }
        var wantTutorial = !!(goalAdminEl('goalTaskTutorial') || {}).checked;
        if (wantTutorial && !goalEditImages.length) { goalAdminStatus('勾选了「查看教程」，但还没有选择教程图片。', 'err'); return; }
        var btn = goalAdminEl('goalTaskSubmitBtn');
        if (btn) { btn.disabled = true; btn.textContent = goalEditingId ? '保存中…' : '发布中…'; }
        goalAdminStatus(goalEditingId ? '正在保存修改…' : '正在发布任务…');
        if (wantTutorial && goalEditImages.some(function (item) { return !!item.file; })) goalAdminStatus('正在上传教程图片…');
        var payload = {
          goal_id: (goalAdminEl('goalTaskGoal') || {}).value || 'ssbx',
          title: title,
          url: url || null,
          action_label: action || null,
          steps: steps || null,
          note: noteText || null,
          starts_at: start ? start.toISOString() : null,
          ends_at: end ? end.toISOString() : null,
          reset_start: resetStartValue || null,
          reset_end: resetEndValue || null,
          sort_order: Number((goalAdminEl('goalTaskSort') || {}).value) || 0,
          active: !!(goalAdminEl('goalTaskActive') || {}).checked,
          updated_at: new Date().toISOString()
        };
        payload.is_bold = !!(goalAdminEl('goalTaskBold') || {}).checked;
        payload.is_red = !!(goalAdminEl('goalTaskRed') || {}).checked;
        payload.is_checkin = !!(goalAdminEl('goalTaskCheckin') || {}).checked;
        payload.progress_metrics = progressMetrics;
        var isEdit = !!goalEditingId;
        var endpoint = GOAL_TASKS_URL + (isEdit ? '?id=eq.' + encodeURIComponent(goalEditingId) : '');
        var checkinDropped = false;
        var styleDropped = false;
        var imagesDropped = false;
        var resetDropped = false;
        var noteDropped = false;
        var progressDropped = false;
        function sendTask(body) {
          return fetch(endpoint, {
            method: isEdit ? 'PATCH' : 'POST',
            headers: {
              apikey: SUPABASE_CONFIG.key,
              Authorization: 'Bearer ' + antiSession.access_token,
              'Content-Type': 'application/json',
              Prefer: 'return=representation'
            },
            body: JSON.stringify(body)
          }).then(function (response) {
            if (!response.ok) return goalAdminErrorText(response, isEdit ? '修改没有保存成功' : '任务没有发布成功');
            return response.json().catch(function () { return null; });
          });
        }
        payload.images = [];
        function sendWithColumnFallback(body, depth) {
          return sendTask(body).catch(function (error) {
            var message = String(error && error.message || '');
            if (!/PGRST204|column .* does not exist|Could not find the .* column/i.test(message)) throw error;
            var match = message.match(/Could not find the '([a-z0-9_]+)' column/i);
            var field = match ? match[1] : '';
            if (!field || !(field in body)) {
              field = ['images', 'is_checkin', 'is_red', 'is_bold', 'note', 'reset_start', 'reset_end', 'progress_metrics'].filter(function (name) { return name in body; })[0] || '';
            }
            if (!field || depth > 8) throw error;
            if (field === 'images') imagesDropped = true;
            else if (field === 'is_checkin') checkinDropped = true;
            else if (field === 'is_bold' || field === 'is_red') styleDropped = true;
            else if (field === 'note') noteDropped = true;
            else if (field === 'reset_start' || field === 'reset_end') resetDropped = true;
            else if (field === 'progress_metrics') progressDropped = true;
            var next = Object.assign({}, body);
            delete next[field];
            return sendWithColumnFallback(next, depth + 1);
          });
        }
        goalUploadImages(wantTutorial).then(function (imageUrls) {
          payload.images = imageUrls;
          goalAdminStatus(isEdit ? '正在保存修改…' : '正在发布任务…');
          return sendWithColumnFallback(payload, 0);
        }).then(function () {
          goalAdminResetForm();
          var notes = [];
          if (styleDropped) notes.push('加粗/标红需先执行最新迁移 SQL');
          if (checkinDropped) notes.push('可打卡设置需先执行最新迁移 SQL');
          if (imagesDropped) notes.push('教程图片需先执行最新迁移 SQL');
          if (noteDropped) notes.push('任务说明需先执行最新迁移 SQL');
          if (resetDropped) notes.push('重置日期范围需先执行最新迁移 SQL');
          if (progressDropped) notes.push('任务进度需先执行最新迁移 SQL');
          var note = notes.length ? '；' + notes.join('；') : '';
          goalAdminStatus((isEdit ? '修改已保存，前台已刷新' : '任务已发布，前台已刷新') + note + '。', 'ok');
          return loadGoalDbTasks();
        }).catch(function (error) {
          goalAdminStatus(error && error.message ? error.message : '操作失败，请稍后再试。', 'err');
        }).then(function () {
          if (btn) {
            btn.disabled = false;
            btn.textContent = isEdit ? '保存修改' : '保存任务';
          }
        });
      });
    }

    var list = goalAdminEl('goalTaskAdminList');
    if (list) {
      list.addEventListener('click', function (event) {
        var button = event.target.closest ? event.target.closest('button') : null;
        if (!button) return;
        var editId = button.getAttribute('data-goal-edit');
        var toggleId = button.getAttribute('data-goal-toggle');
        var deleteId = button.getAttribute('data-goal-del');
        if (editId) goalAdminStartEdit(editId);
        else if (toggleId) goalAdminToggle(toggleId);
        else if (deleteId) goalAdminDelete(deleteId);
      });
    }
    var tabs = goalAdminEl('goalTaskAdminTabs');
    if (tabs) {
      tabs.addEventListener('click', function (event) {
        var button = event.target.closest ? event.target.closest('[data-goal-tab]') : null;
        if (!button) return;
        goalAdminTab = button.getAttribute('data-goal-tab') || 'all';
        renderGoalTaskAdminList();
      });
    }
    var episodePick = goalAdminEl('goalTaskAdminEpisodePick');
    if (episodePick) episodePick.addEventListener('change', goalAdminEpisodeFill);
    var episodeSave = goalAdminEl('goalTaskAdminEpisodeSave');
    if (episodeSave) episodeSave.addEventListener('click', goalAdminEpisodeSave);

    loadGoalDbTasks();
    setInterval(function () {
      if (document.hidden || !goalDbRows.length) return;
      var signature = goalDbSignature();
      if (signature !== goalDbVisibleSig) {
        goalDbVisibleSig = signature;
        goalRerenderDynamic();
      }
      loadGoalFlowerCounts();
      if (!modal.hidden && antiSession) renderGoalTaskAdminList();
    }, 60000);
  }
  initGoalAdmin();
  loadGoalFlowerCounts();

  /* ---------- 站点配置：模块显隐 + 顶部公告 + 首页文案 ---------- */
  var CFG_CACHE_KEY = 'manyue.site.config.v1';
  var ANN_CLOSED_KEY = 'manyue.announce.closed.v1';
  var CFG_DEFAULT_ORDER = { calendar: 10, outbound: 20, tasks: 30, variety: 40, records: 50 };
  var CFG_DEFAULT_LABEL = { calendar: '行程', outbound: '数据', tasks: '任务', records: '我的' };
  var CFG_PAGE_DEFAULT = {
    eyebrow: '满月 · 记录站',
    titleTop: '满月陪耀文',
    titleBottom: '做你想做的',
    footerNote: '满月陪耀文 · 个人记录站，与官方无关。'
  };
  var cfgAnnSig = '';

  function readCfgCache() {
    if (MI_PREVIEW) return null;
    try {
      var raw = localStorage.getItem(CFG_CACHE_KEY);
      var data = raw ? JSON.parse(raw) : null;
      return data && typeof data === 'object' ? data : null;
    } catch (e) { return null; }
  }

  function writeCfgCache(modules, announcement, page, moduleItems) {
    if (MI_PREVIEW) return;
    try {
      localStorage.setItem(CFG_CACHE_KEY, JSON.stringify({
        modules: modules,
        announcement: announcement,
        page: page,
        module_items: moduleItems
      }));
    } catch (e) {}
  }

  function cfgFinish() {
    document.documentElement.classList.remove('cfg-pending');
  }

  function cfgText(value, fallback, max) {
    var text = typeof value === 'string' ? value.trim() : '';
    if (!text) return fallback;
    return max && text.length > max ? text.slice(0, max) : text;
  }

  function normalizeModules(value) {
    var items = value && Array.isArray(value.items) ? value.items : [];
    var given = {};
    items.forEach(function (item) {
      if (!item || !CFG_DEFAULT_ORDER.hasOwnProperty(item.id)) return;
      var order = Number(item.order);
      var label = cfgText(item.label, '', 6);
      given[item.id] = {
        enabled: item.enabled !== false,
        order: isFinite(order) ? order : CFG_DEFAULT_ORDER[item.id],
        label: label || CFG_DEFAULT_LABEL[item.id]
      };
    });
    var list = Object.keys(CFG_DEFAULT_ORDER).map(function (id) {
      var row = given[id];
      return {
        id: id,
        enabled: row ? row.enabled : true,
        order: row ? row.order : CFG_DEFAULT_ORDER[id],
        label: row ? row.label : CFG_DEFAULT_LABEL[id]
      };
    });
    list.sort(function (a, b) {
      return a.order - b.order || CFG_DEFAULT_ORDER[a.id] - CFG_DEFAULT_ORDER[b.id];
    });
    var anyEnabled = false;
    list.forEach(function (item) { if (item.enabled) anyEnabled = true; });
    if (!anyEnabled) {
      list.forEach(function (item) { if (item.id === 'calendar') item.enabled = true; });
    }
    return list;
  }

  function applyModules(value) {
    var list = normalizeModules(value);
    cfgModules = {};
    cfgOrder = list;
    var enabled = 0;
    list.forEach(function (item) {
      cfgModules[item.id] = item;
      if (item.enabled) enabled += 1;
    });
    var inner = document.querySelector('.tabbar-inner');
    list.forEach(function (item) {
      var button = document.querySelector('.tab-btn[data-cfg-module="' + item.id + '"]');
      var view = document.getElementById('view-' + item.id);
      if (button) {
        button.classList.toggle('cfg-off', !item.enabled);
        var labelEl = button.querySelector('span');
        if (labelEl) labelEl.textContent = item.label || CFG_DEFAULT_LABEL[item.id];
        if (inner) inner.appendChild(button);
      }
      if (view) view.classList.toggle('cfg-off', !item.enabled);
    });
    tabButtons.sort(function (a, b) {
      var left = cfgModules[a.getAttribute('data-cfg-module')];
      var right = cfgModules[b.getAttribute('data-cfg-module')];
      return (left ? left.order : 999) - (right ? right.order : 999);
    });
    if (inner) {
      var columns = Math.max(enabled, 1);
      inner.style.gridTemplateColumns = 'repeat(' + columns + ', minmax(0, 1fr))';
      inner.style.maxWidth = Math.min(540, columns * 108 + 12) + 'px';
    }
    if (cfgModules[activeView] && !cfgModules[activeView].enabled) {
      activateView(firstEnabledView(), { keepScroll: true });
    }
  }

  function announceHref(link) {
    if (!link) return '';
    try {
      var url = new URL(link, location.href);
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
    } catch (e) {}
    return '';
  }

  function applyAnnouncement(value) {
    var box = document.getElementById('siteAnnounce');
    if (!box) return;
    var closeBtn = document.getElementById('siteAnnounceClose');
    var closeable = !(value && value.closeable === false);
    if (closeBtn) closeBtn.hidden = !closeable;
    var text = value && typeof value.text === 'string' ? value.text.trim() : '';
    var enabled = !!(value && value.enabled) && !!text;
    if (!enabled) {
      box.hidden = true;
      cfgAnnSig = '';
      return;
    }
    var level = value.level === 'warn' ? 'warn' : 'info';
    var href = announceHref(value.link);
    cfgAnnSig = [text, level, href, closeable ? '1' : '0'].join('\n');
    try {
      if (localStorage.getItem(ANN_CLOSED_KEY) === cfgAnnSig) {
        box.hidden = true;
        return;
      }
    } catch (e) {}
    box.setAttribute('data-level', level);
    var tag = document.getElementById('siteAnnounceTag');
    if (tag) tag.textContent = level === 'warn' ? '提醒' : '公告';
    var textEl = document.getElementById('siteAnnounceText');
    if (textEl) {
      textEl.textContent = '';
      if (href) {
        var a = document.createElement('a');
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener';
        a.textContent = text;
        textEl.appendChild(a);
      } else {
        textEl.textContent = text;
      }
    }
    box.hidden = false;
  }

  function applyPage(value) {
    var page = value && typeof value === 'object' ? value : {};
    var pairs = [
      ['heroEyebrow', cfgText(page.eyebrow, CFG_PAGE_DEFAULT.eyebrow, 30)],
      ['heroTitleTop', cfgText(page.titleTop, CFG_PAGE_DEFAULT.titleTop, 20)],
      ['heroTitleBottom', cfgText(page.titleBottom, CFG_PAGE_DEFAULT.titleBottom, 20)],
      ['footerNote', cfgText(page.footerNote, CFG_PAGE_DEFAULT.footerNote, 80)]
    ];
    pairs.forEach(function (pair) {
      var el = document.getElementById(pair[0]);
      if (el) el.textContent = pair[1];
    });
  }

  var siteAnnounceClose = document.getElementById('siteAnnounceClose');
  if (siteAnnounceClose) {
    siteAnnounceClose.addEventListener('click', function () {
      var box = document.getElementById('siteAnnounce');
      if (box) box.hidden = true;
      if (cfgAnnSig) {
        try { localStorage.setItem(ANN_CLOSED_KEY, cfgAnnSig); } catch (e) {}
      }
    });
  }

  function bootSiteConfig() {
    var cached = readCfgCache();
    if (cached) {
      applyModules(cached.modules);
      applyAnnouncement(cached.announcement);
      applyPage(cached.page);
      applyModuleItems(cached.module_items);
      cfgFinish();
    }

    function finish(rows) {
      var map = {};
      (rows || []).forEach(function (row) {
        if (row && row.key) map[row.key] = row.value;
      });
      var modules = map.modules !== undefined ? map.modules : (cached ? cached.modules : null);
      var announcement = map.announcement !== undefined ? map.announcement : (cached ? cached.announcement : null);
      var page = map.page !== undefined ? map.page : (cached ? cached.page : null);
      var moduleItems = MI_PREVIEW ? MI_PREVIEW.module_items
        : (map.module_items !== undefined ? map.module_items : (cached ? cached.module_items : null));
      applyModules(modules);
      applyAnnouncement(announcement);
      applyPage(page);
      applyModuleItems(moduleItems);
      if (map.modules !== undefined || map.announcement !== undefined || map.page !== undefined || map.module_items !== undefined) {
        writeCfgCache(modules, announcement, page, moduleItems);
      }
      cfgFinish();
    }

    if (!window.SUPABASE_URL || !window.SUPABASE_ANON_KEY) {
      finish(null);
      return;
    }

    var done = false;
    var controller = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () {
      if (done) return;
      done = true;
      if (controller) { try { controller.abort(); } catch (e) {} }
      finish(null);
    }, 1500);

    function settle(rows) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      finish(rows);
    }

    var url = String(window.SUPABASE_URL).replace(/\/+$/, '') +
      '/rest/v1/site_config?select=key,value&key=in.(modules,announcement,page,module_items)';
    fetch(url, {
      headers: { apikey: String(window.SUPABASE_ANON_KEY) },
      signal: controller ? controller.signal : undefined,
      cache: 'no-store'
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function (rows) {
      settle(rows);
    }).catch(function () {
      settle(null);
    });
  }

  bootSiteConfig();
  if (MI_PREVIEW) miPreviewBadge();
  siteVisitBeacon();

  snapshotTasks();
  renderRecords();
  activateView(savedView() || 'calendar', { keepScroll: true });
  loadExternalData().then(loadLiveData, loadLiveData);
  loadLywMetrics();
  loadTopics();
  loadMusic();
  loadSelectedHot();
  loadHotrise();
  loadIqiyiRank();

  /* 数据页定时刷新：每 5 分钟重新拉取热搜/榜单快照（仅数据页可见时） */
  var HOT_REFRESH_MS = 5 * 60 * 1000;
  function refreshHotData() {
    var view = document.getElementById('view-outbound');
    if (!view || view.hidden || document.hidden) return;
    loadHotrise();
    loadSelectedHot();
    loadExternalData().then(loadLiveData, loadLiveData);
  }
  setInterval(refreshHotData, HOT_REFRESH_MS);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) refreshHotData();
  });
  loadYsFocus();
  loadThirdParty();
  loadDailyRecord();
  loadGoalTargets();
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) loadGoalTargets();
  });
  loadSpotlights();

  /* bfcache 返回：重新读取所有快照 */
  (function () {
    var busy = false;
    function run() {
      if (busy) return;
      busy = true;
      Promise.all([
        loadExternalData().then(loadLiveData, loadLiveData),
        loadLywMetrics(),
        loadTopics(),
        loadMusic(),
        loadHotrise(),
        loadIqiyiRank(),
        loadYsFocus(),
        loadThirdParty(),
        loadDailyRecord(),
        loadSpotlights(),
        loadGoals()
      ]).then(function () {
        busy = false;
      }, function () {
        busy = false;
      });
    }
    window.addEventListener('pageshow', function (event) {
      if (event.persisted) run();
    });
  })();

})();

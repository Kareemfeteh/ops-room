// الهيكل: يختار الوضع (تجربة / حقيقي)، يرسم الشاشة، شريط الحالة، اللوحة الجانبية، البحث، الصوت، التراجع، والسجل.
import { CONFIG } from './config.js?v=3';
import { esc, hm, dm, inMins } from './ui.js?v=3';
import { icon } from './icons.js?v=3';
import { describe } from './audit.js?v=3';
import * as board from './views/board.js?v=3';
import * as inbox from './views/inbox.js?v=3';
import * as requests from './views/requests.js?v=3';
import * as replacements from './views/replacements.js?v=3';
import * as schedule from './views/schedule.js?v=3';
import * as guards from './views/guards.js?v=3';
import * as sites from './views/sites.js?v=3';
import * as data from './views/data.js?v=3';
import * as messages from './views/messages.js?v=3';
import * as log from './views/log.js?v=3';
import * as evaluation from './views/eval.js?v=3';
import * as settings from './views/settings.js?v=3';
import * as drawer from './views/drawer.js?v=3';
import { alertLevel, deviceState } from './views/shared.js?v=3';
import { NAV } from './nav.js?v=3';

const VIEWS = { board, inbox, requests, replacements, schedule, guards, sites, data, messages, log, eval: evaluation, settings };
const MOBILE = [['board', 'اللوحة', 'radar'], ['inbox', 'تدخّل', 'alert'], ['replacements', 'البدلاء', 'swap'], ['schedule', 'الجدول', 'calendar']];

const live = Boolean(CONFIG.supabaseUrl && CONFIG.supabaseAnonKey);
const { api: rawApi } = live ? await import('./api/supabase.js?v=3') : await import('./api/mock.js?v=3');

const root = document.getElementById('app');
const store = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (_) { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch (_) { /* ignore */ } },
};

const ctx = {
  live, data: null, user: null, state: {}, dirty: false, stale: false,
  sound: store.get('ops-sound', '1') === '1',
  theme: document.documentElement.dataset.theme || 'dark',
  now: () => rawApi.now(),
  toast, refresh, render, go: (h) => { location.hash = h; },
  idx: {},
  areaOk: () => true,   // الإصدار الأول: منطقة واحدة
  open(type, id, extra = {}) { ctx.state.drawer = { type, id, ...extra }; render(); },
  close() { ctx.state.drawer = null; render(); },
  confirm, undoable,
};

// كل عملية من الإدارة بتتسجّل في سجل القرارات
ctx.api = new Proxy(rawApi, {
  get(t, k) {
    const v = t[k];
    if (typeof v !== 'function' || !describe[k]) return v;
    return async (...args) => {
      let text = '';
      try { text = describe[k](ctx, ...args); } catch (_) { /* الوصف مش أساسي */ }
      const out = await v.apply(t, args);
      if (text) { try { await t.logAudit(k, text); } catch (e) { console.warn('audit', e); } }
      return out;
    };
  },
});
const api = ctx.api;

function toast(msg, ms = 2800) {
  const el = document.getElementById('toast');
  el.className = 'toast show'; el.textContent = msg;
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), ms);
}

// نافذة تأكيد بشكل الموقع بدل نافذة المتصفح
function confirm({ title, body = '', ok = 'تمام', danger = false }) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-scrim';
    wrap.innerHTML = `<div class="modal" role="alertdialog" aria-modal="true"><h3>${esc(title)}</h3>${body ? `<div class="muted" style="font-size:14px">${esc(body)}</div>` : ''}
      <div class="row"><button class="btn" data-x="0">رجوع</button><button class="btn ${danger ? 'bad' : 'primary'}" data-x="1">${esc(ok)}</button></div></div>`;
    const done = (v) => { wrap.remove(); document.removeEventListener('keydown', key, true); resolve(v); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
    wrap.addEventListener('click', (e) => { const b = e.target.closest('[data-x]'); if (b) done(b.dataset.x === '1'); else if (e.target === wrap) done(false); });
    document.addEventListener('keydown', key, true);
    document.body.appendChild(wrap);
    wrap.querySelector('[data-x="1"]').focus();
  });
}

// عملية فيها «تراجع»: بتستنى 10 ثواني قبل ما تتنفذ
const pendingUndo = new Map();
function undoable(msg, fn, secs = 10) {
  const id = Math.random().toString(36).slice(2);
  const el = document.getElementById('toast');
  clearTimeout(toast.t);
  el.className = 'toast show has-undo';
  el.innerHTML = `${esc(msg)} <button class="undo" data-undo="${id}">${icon('undo')} تراجع</button><span class="bar" style="animation-duration:${secs}s"></span>`;
  const t = setTimeout(async () => {
    pendingUndo.delete(id);
    if (el.querySelector(`[data-undo="${id}"]`)) el.classList.remove('show');
    try { const out = await fn(); ctx.keepScroll = true; await refresh({ force: true }); if (typeof out === 'string') toast(out); } catch (e) { toast(e.message, 5000); }
  }, secs * 1000);
  pendingUndo.set(id, t);
}
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-undo]');
  if (!b) return;
  clearTimeout(pendingUndo.get(b.dataset.undo)); pendingUndo.delete(b.dataset.undo);
  toast('اتلغت، مفيش حاجة اتغيّرت');
});
window.addEventListener('beforeunload', (e) => { if (pendingUndo.size) { e.preventDefault(); e.returnValue = ''; } });

function route() {
  const parts = (location.hash.replace(/^#\/?/, '') || 'board').split('/');
  return { name: VIEWS[parts[0]] ? parts[0] : 'board', arg: parts[1] || null };
}

function index(d) {
  const map = (list) => new Map(list.map((x) => [x.id, x]));
  ctx.idx = { guard: map(d.guards), site: map(d.sites), assignment: map(d.assignments), replacement: map(d.replacements) };
}

// ===== صوت تنبيه =====
let seenUrgent = null;
function beep() {
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.22, 0.44].forEach((t) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'square'; o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, ac.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.18, ac.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + t + 0.16);
      o.connect(g).connect(ac.destination); o.start(ac.currentTime + t); o.stop(ac.currentTime + t + 0.18);
    });
  } catch (_) { /* المتصفح منع الصوت */ }
}
function checkUrgent() {
  const urgent = ctx.data.inbox.filter((i) => i.status === 'open' && i.priority <= 1).map((i) => i.id);
  if (seenUrgent && urgent.some((id) => !seenUrgent.has(id))) {
    if (ctx.sound) beep();
    const first = ctx.data.inbox.find((i) => i.id === urgent.find((x) => !seenUrgent.has(x)));
    if (first && !pendingUndo.size) setTimeout(() => toast('تنبيه: ' + first.title, 5000), 50);
  }
  seenUrgent = new Set(urgent);
}

async function refresh({ force = false } = {}) {
  const d = await rawApi.snapshot();
  ctx.data = d; index(d);
  checkUrgent();
  if ((ctx.dirty || ctx.state.drawer?.editing) && !force) { ctx.stale = true; const b = document.getElementById('stale'); if (b) b.hidden = false; return; }
  ctx.stale = false;
  render();
}

function counts() {
  const d = ctx.data;
  const inboxOpen = d.inbox.filter((i) => i.status === 'open');
  const repl = d.replacements.filter((r) => r.status === 'open' || r.status === 'escalated');
  return {
    inbox: inboxOpen.length, inboxHot: inboxOpen.some((i) => i.priority <= 1),
    requests: d.requests.filter((r) => r.status === 'pending').length,
    replacements: repl.length, replHot: repl.some((r) => r.status === 'escalated'),
  };
}
const countFor = (c, k) => (k === 'inbox' ? [c.inbox, c.inboxHot] : k === 'requests' ? [c.requests, false] : k === 'replacements' ? [c.replacements, c.replHot] : [0, false]);

function statusBar() {
  const d = ctx.data, s = d.settings;
  const lvl = alertLevel(ctx);
  const dev = deviceState(ctx);
  const lastWa = [...d.messages].reverse().find((m) => m.direction === 'in' && m.channel === 'whatsapp');
  return `<div class="statusbar">
    <span class="alert-level l${lvl.level}" title="${esc(lvl.why)}"><span class="k">مستوى التأهب</span><span class="v">${lvl.label}</span></span>
    <span class="sb click" data-act="deviceInfo" title="موبايل التمام (الرنّات والـ SMS)"><span class="light ${dev.cls}" style="animation:none"></span>${icon('device')}<span class="lbl2">موبايل التمام:</span> <b>${dev.label}</b></span>
    <span class="sb" title="آخر رسالة واتساب وصلت">${icon('wa')}<span class="lbl2">آخر واتساب:</span> <b class="mono">${lastWa ? hm(lastWa.created_at) : '—'}</b></span>
    ${s.shadow_mode ? `<a class="sb shadow-badge" href="#/eval" title="النظام بيقرر ومابيبعتش رسايل">${icon('eye')} وضع المراقبة</a>` : ''}
    ${s.surprise_enabled ? `<span class="sb" title="تمام مفاجئ مستني رد">${icon('pin')}<span class="lbl2">تمام مفاجئ:</span> <b>${d.surprises.filter((x) => x.status === 'pending').length || '—'}</b></span>` : ''}
  </div>`;
}

function render() {
  if (!ctx.data) return;
  const r = route();
  const view = VIEWS[r.name];
  const c = counts();
  const badge = (n, hot) => (n ? `<span class="count ${hot ? 'hot' : ''}">${n}</span>` : '');
  const nav = NAV.map(([sec, items]) => `<div class="sec">${sec}</div>${items.map(([k, label, ic]) =>
    `<a href="#/${k}" class="${r.name === k ? 'on' : ''}">${icon(ic)}<span class="lbl">${label}</span>${badge(...countFor(c, k))}</a>`).join('')}`).join('');
  const bnav = MOBILE.map(([k, label, ic]) => { const [n] = countFor(c, k);
    return `<a href="#/${k}" class="${r.name === k ? 'on' : ''}">${icon(ic)}${label}${n ? `<span class="count">${n}</span>` : ''}</a>`; }).join('')
    + `<button data-act="more" class="${MOBILE.some(([k]) => k === r.name) ? '' : 'on'}">${icon('grid')}المزيد${c.requests ? `<span class="count">${c.requests}</span>` : ''}</button>`;
  const now = ctx.now();
  const scroll = window.scrollY;
  const focusId = document.activeElement?.id;
  const again = root.querySelector('.drawer') ? 'still' : '';
  const drawerScroll = root.querySelector('.drawer')?.scrollTop || 0;

  root.innerHTML = `
  <div class="layout">
    <aside class="side">
      <div class="logo"><div class="badge">${icon('shield')}</div>
        <div><div class="brand">${esc(CONFIG.companyName)}</div><div class="brand-sub">${esc(ctx.data.settings.region_name || 'التجمع الخامس')}</div></div></div>
      <nav class="nav">${nav}</nav>
      <div class="foot">${esc(ctx.user?.name || '')}<br>${live ? 'متصل بالسيرفر' : 'وضع تجربة: بيانات وهمية'}<br><span class="mono">إصدار 3</span></div>
    </aside>
    <main class="main">
      <div class="topbar">
        <div class="row"><span class="mlogo">${icon('shield')}</span><h1>${esc(view.title)}</h1></div>
        <div class="tools">
          <div class="search">${icon('search')}<input type="search" id="q" placeholder="دوّر على فرد أو موقع" autocomplete="off" value="${esc(ctx.state.q || '')}">
            <div class="results" id="results" hidden></div></div>
          ${live ? '' : '<span class="demo-badge" title="بيانات وهمية في المتصفح">تجربة</span>'}
          <button class="btn sm ghost" data-act="toggleTheme" title="${ctx.theme === 'dark' ? 'ثيم فاتح' : 'ثيم غامق'}">${icon(ctx.theme === 'dark' ? 'sun' : 'moon')}</button>
          <button class="btn sm ghost" data-act="toggleSound" title="صوت التنبيه">${icon(ctx.sound ? 'bell' : 'bellOff')}</button>
          <span class="clock"><span class="dot"></span><span id="clock">${dm(now)} · ${hm(now)}</span></span>
        </div>
      </div>
      ${statusBar()}
      <div id="stale" class="banner" ${ctx.stale ? '' : 'hidden'}>
        <span>فيه تحديثات جديدة.</span><button class="btn sm" data-act="reload">اعرضها</button>
      </div>
      <div id="view">${view.render(ctx, r.arg)}</div>
    </main>
  </div>
  <nav class="bnav">${bnav}</nav>
  ${ctx.state.drawer ? `<div class="scrim ${again}" data-act="closeDrawer"></div><aside class="drawer ${again}" role="dialog" aria-modal="true">${drawer.render(ctx)}</aside>` : ''}`;
  tick();
  if (ctx.keepScroll) window.scrollTo(0, scroll);
  if (again) { const dr = root.querySelector('.drawer'); if (dr) dr.scrollTop = drawerScroll; }
  ctx.keepScroll = false;
  if (focusId === 'q') { const q = document.getElementById('q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); showResults(); }
}

// ===== البحث السريع =====
function showResults() {
  const box = document.getElementById('results');
  const q = (ctx.state.q || '').trim();
  if (!box) return;
  if (!q) { box.hidden = true; return; }
  const digits = q.replace(/^0/, '');
  const gs = ctx.data.guards.filter((g) => g.name.includes(q) || (digits.length > 2 && g.phone.includes(digits))).slice(0, 6);
  const ss = ctx.data.sites.filter((s) => s.name.includes(q) || (s.client || '').includes(q)).slice(0, 5);
  box.innerHTML = [
    ...gs.map((g) => `<button data-act="openGuard" data-id="${g.id}">${icon('user')}<span>${esc(g.name)}</span><span class="muted">${g.is_floater ? 'بديل' : g.role === 'supervisor' ? 'مشرف' : 'فرد'}</span></button>`),
    ...ss.map((s) => `<button data-act="openSite" data-id="${s.id}">${icon('building')}<span>${esc(s.name)}</span></button>`),
  ].join('') || '<div class="muted" style="padding:10px">مفيش نتايج</div>';
  box.hidden = false;
}

// ===== الأحداث =====
const GLOBAL = {
  reload: async () => { ctx.dirty = false; },
  toggleSound: async () => { ctx.sound = !ctx.sound; store.set('ops-sound', ctx.sound ? '1' : '0'); if (ctx.sound) beep(); return ctx.sound ? 'صوت التنبيه شغال' : 'صوت التنبيه مقفول'; },
  toggleTheme: async () => {
    ctx.theme = ctx.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = ctx.theme; store.set('ops-theme', ctx.theme);
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', ctx.theme === 'dark' ? '#0a101c' : '#e9edf3');
  },
  openGuard: async (c, el) => { ctx.state.q = ''; ctx.state.drawer = { type: 'guard', id: el.dataset.id }; },
  openSite: async (c, el) => { ctx.state.q = ''; ctx.state.drawer = { type: 'site', id: el.dataset.id }; },
  openPick: async (c, el) => {
    ctx.state.drawer = { type: 'pick', id: el.dataset.id, loading: true };
    render();
    ctx.state.drawer.result = await api.eligibleForAssignment(el.dataset.id);
    ctx.state.drawer.loading = false;
  },
  openGap: async (c, el) => {
    const { site, start, end } = el.dataset;
    ctx.state.drawer = { type: 'gap', site, start, end, loading: true };
    render();
    ctx.state.drawer.result = await api.slotEligibility(site, start, end);
    ctx.state.drawer.loading = false;
  },
  more: async () => { ctx.state.drawer = { type: 'more' }; },
  deviceInfo: async () => { ctx.state.drawer = { type: 'device' }; },
  closeDrawer: async () => { ctx.state.drawer = null; },
};

async function runAction(fn, el, ev) {
  try {
    el?.setAttribute?.('disabled', '');
    const msg = await fn(ctx, el, ev);
    if (msg === null) { el?.removeAttribute?.('disabled'); return; }   // اتلغت (رجوع من التأكيد) أو مستنية التراجع
    ctx.dirty = false;
    ctx.keepScroll = true;
    await refresh({ force: true });
    if (typeof msg === 'string') toast(msg);
  } catch (e) {
    console.warn(e);
    toast(e.message, 5000);
    el?.removeAttribute?.('disabled');
  }
}
const findAction = (name) => VIEWS[route().name].actions?.[name] || drawer.actions?.[name] || GLOBAL[name];

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el) {
    if (!ev.target.closest('.search')) { const b = document.getElementById('results'); if (b) b.hidden = true; }
    return;
  }
  const inner = ev.target.closest('a[href], input, select, textarea, label');
  if (inner && inner !== el && el.contains(inner)) return;   // رابط أو خانة جوه عنصر قابل للضغط
  const fn = findAction(el.dataset.act);
  if (fn) { ev.preventDefault(); runAction(fn, el, ev); }
});

document.addEventListener('submit', (ev) => {
  const form = ev.target.closest('form[data-form]');
  if (!form) return;
  ev.preventDefault();
  const name = form.dataset.form;
  const fn = (form.closest('.drawer') ? drawer.forms?.[name] : null) || VIEWS[route().name].forms?.[name];
  if (!fn) return;
  let fd;
  try { fd = new FormData(form, ev.submitter); } catch (_) { fd = new FormData(form); if (ev.submitter?.name) fd.set(ev.submitter.name, ev.submitter.value); }
  runAction((c) => fn(c, fd, form), ev.submitter || form.querySelector('[type=submit]'), ev);
});

document.addEventListener('change', (ev) => {
  const el = ev.target.closest('[data-change]');
  if (!el) return;
  const fn = VIEWS[route().name].changes?.[el.dataset.change] || drawer.changes?.[el.dataset.change];
  if (!fn) return;
  const out = fn(ctx, el);
  if (out === false) return;   // اتحدّث في مكانه من غير إعادة رسم
  Promise.resolve(out).then((msg) => { ctx.keepScroll = true; render(); if (typeof msg === 'string') toast(msg); })
    .catch((e) => toast(e.message, 5000));
});

document.addEventListener('input', (ev) => {
  if (ev.target.id === 'q') { ctx.state.q = ev.target.value; showResults(); return; }
  if (ev.target.closest('#view form, .drawer form')) ctx.dirty = true;
});

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && ctx.state.drawer && !document.querySelector('.modal-scrim')) { ctx.close(); }
  if (ev.key === '/' && !/input|textarea|select/i.test(document.activeElement?.tagName)) { ev.preventDefault(); document.getElementById('q')?.focus(); }
});

// ===== السحب والإفلات: اسحب فرد على شيفت أو وردية مكشوفة =====
document.addEventListener('dragstart', (ev) => {
  const chip = ev.target.closest?.('[data-drag-guard]');
  if (!chip) return;
  ev.dataTransfer.setData('text/plain', chip.dataset.dragGuard);
  ev.dataTransfer.effectAllowed = 'copy';
  chip.classList.add('dragging');
});
document.addEventListener('dragend', (ev) => { ev.target.closest?.('[data-drag-guard]')?.classList.remove('dragging'); });
const dropTarget = (ev) => ev.target.closest?.('[data-drop-assignment], [data-drop-gap]');
document.addEventListener('dragover', (ev) => { const t = dropTarget(ev); if (!t) return; ev.preventDefault(); t.classList.add('drop-ok'); });
document.addEventListener('dragleave', (ev) => { dropTarget(ev)?.classList.remove('drop-ok'); });
document.addEventListener('drop', (ev) => {
  const t = dropTarget(ev);
  if (!t) return;
  ev.preventDefault(); t.classList.remove('drop-ok');
  const gid = ev.dataTransfer.getData('text/plain');
  const name = ctx.idx.guard.get(gid)?.name || '';
  if (t.dataset.dropAssignment) {
    runAction(async () => { await api.offerTo(t.dataset.dropAssignment, gid); return `اتبعت عرض الشيفت لـ ${name}`; }, null, ev);
  } else {
    const { site, start, end } = t.dataset;
    runAction(async () => {
      const ok = await confirm({ title: `تكلّف ${name}؟`, body: 'هيتسجّل في الوردية وهتوصله رسالة بالمكان والميعاد.', ok: 'كلّفه' });
      if (!ok) return null;
      await api.assignGap(site, start, end, gid); return `${name} اتكلّف بالوردية`;
    }, null, ev);
  }
});

window.addEventListener('hashchange', () => { ctx.dirty = false; ctx.stale = false; ctx.state.drawer = null; window.scrollTo(0, 0); render(); });

// ===== ساعة وعدّادات حية =====
function tick() {
  if (!ctx.data) return;
  const now = ctx.now();
  const c = document.getElementById('clock');
  if (c) c.textContent = `${dm(now)} · ${hm(now)}`;
  document.querySelectorAll('[data-until]').forEach((el) => {
    const ms = new Date(el.dataset.until).getTime() - now;
    el.textContent = ms <= 0 ? 'خلص الوقت' : `فاضل ${inMins(ms)}`;
  });
}
setInterval(tick, 1000);

// ===== البداية =====
function loginScreen(error = '') {
  root.innerHTML = `
  <div class="login card tac">
    <div class="logo"><div class="badge">${icon('shield')}</div><div><div class="brand">${esc(CONFIG.companyName)}</div><div class="brand-sub">دخول الإدارة</div></div></div>
    <form id="login" style="display:flex;flex-direction:column;gap:10px">
      <label class="f">الإيميل<input type="email" name="email" required autocomplete="username"></label>
      <label class="f">الباسورد<input type="password" name="password" required autocomplete="current-password"></label>
      ${error ? `<div class="pill st-bad">${esc(error)}</div>` : ''}
      <button class="btn primary" type="submit">دخول</button>
    </form>
  </div>`;
  document.getElementById('login').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    try { ctx.user = await rawApi.login(f.get('email'), f.get('password')); start(); }
    catch (e) { loginScreen(e.message); }
  }, { once: true });
}

async function start() {
  await refresh({ force: true });
  rawApi.subscribe(() => refresh());
  setInterval(() => { if (!ctx.dirty && !ctx.state.drawer?.editing) { ctx.keepScroll = true; refresh(); } }, 30_000);
}

try {
  const { user } = await rawApi.init();
  ctx.user = user;
  if (live && !user) loginScreen(); else await start();
} catch (e) {
  root.innerHTML = `<div class="login card"><h3>مش قادر يوصل للسيرفر</h3><p class="muted">${String(e.message).replace(/</g, '&lt;')}</p>
    <p class="muted">اتأكد من supabaseUrl و supabaseAnonKey في js/config.js.</p></div>`;
}

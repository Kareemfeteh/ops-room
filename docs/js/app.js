// الهيكل: يختار الوضع (تجربة / حقيقي)، يرسم الشاشة الحالية، ويوزّع الضغطات على الشاشات.
import { CONFIG } from './config.js';
import { esc, hm, dm, opts } from './ui.js';
import * as board from './views/board.js';
import * as inbox from './views/inbox.js';
import * as requests from './views/requests.js';
import * as replacements from './views/replacements.js';
import * as schedule from './views/schedule.js';
import * as guards from './views/guards.js';
import * as sites from './views/sites.js';
import * as messages from './views/messages.js';
import * as settings from './views/settings.js';

const VIEWS = { board, inbox, requests, replacements, schedule, guards, sites, messages, settings };
const NAV = [
  ['board', 'اللوحة'], ['inbox', 'محتاج تدخلك'], ['requests', 'الطلبات'], ['replacements', 'البدلاء'],
  ['schedule', 'الجدول'], ['guards', 'الأفراد'], ['sites', 'المواقع'], ['messages', 'الرسايل'], ['settings', 'الإعدادات'],
];

const live = Boolean(CONFIG.supabaseUrl && CONFIG.supabaseAnonKey);
const { api } = live ? await import('./api/supabase.js') : await import('./api/mock.js');

const root = document.getElementById('app');
const ctx = {
  api, live, data: null, user: null, state: {}, dirty: false, stale: false,
  area: (() => { try { return localStorage.getItem('ops-area') || ''; } catch (_) { return ''; } })(),
  now: () => api.now(),
  toast, refresh, render, go: (h) => { location.hash = h; },
  idx: {},
  areaOk(areaId) { return !ctx.area || areaId === ctx.area; },
};

function toast(msg, ms = 2600) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), ms);
}

function route() {
  const parts = (location.hash.replace(/^#\/?/, '') || 'board').split('/');
  return { name: VIEWS[parts[0]] ? parts[0] : 'board', arg: parts[1] || null };
}

function index(d) {
  const map = (list) => new Map(list.map((x) => [x.id, x]));
  ctx.idx = { guard: map(d.guards), site: map(d.sites), area: map(d.areas), assignment: map(d.assignments),
    replacement: map(d.replacements) };
}

async function refresh({ force = false } = {}) {
  const d = await api.snapshot();
  ctx.data = d; index(d);
  if (ctx.dirty && !force) { ctx.stale = true; renderBanner(); return; }
  ctx.stale = false;
  render();
}

function counts() {
  const d = ctx.data;
  const inboxOpen = d.inbox.filter((i) => i.status === 'open' && ctx.areaOk(i.area_id));
  const req = d.requests.filter((r) => r.status === 'pending' && ctx.areaOk(ctx.idx.guard.get(r.guard_id)?.area_id));
  const repl = d.replacements.filter((r) => {
    const a = ctx.idx.assignment.get(r.assignment_id);
    return (r.status === 'open' || r.status === 'escalated') && a && ctx.areaOk(ctx.idx.site.get(a.site_id)?.area_id);
  });
  return {
    inbox: inboxOpen.length, inboxHot: inboxOpen.some((i) => i.priority <= 1),
    requests: req.length, replacements: repl.length, replHot: repl.some((r) => r.status === 'escalated'),
  };
}

function renderBanner() {
  const b = document.getElementById('stale');
  if (b) b.hidden = !ctx.stale;
}

function render() {
  if (!ctx.data) return;
  const r = route();
  const view = VIEWS[r.name];
  const c = counts();
  const badge = (n, hot) => (n ? `<span class="count ${hot ? 'hot' : ''}">${n}</span>` : '');
  const nav = NAV.map(([k, label]) => {
    const n = k === 'inbox' ? badge(c.inbox, c.inboxHot) : k === 'requests' ? badge(c.requests) : k === 'replacements' ? badge(c.replacements, c.replHot) : '';
    return `<a href="#/${k}" class="${r.name === k ? 'on' : ''}"><span>${label}</span>${n}</a>`;
  }).join('');
  const now = ctx.now();
  const scroll = window.scrollY;

  root.innerHTML = `
  <div class="layout">
    <aside class="side">
      <div class="brand">${esc(CONFIG.companyName)}</div>
      <div class="brand-sub">${esc(ctx.user?.name || '')}${ctx.user?.role === 'area_manager' ? ' · مدير منطقة' : ctx.user ? ' · المالك' : ''}</div>
      <nav class="nav">${nav}</nav>
    </aside>
    <main class="main">
      <div class="topbar">
        <h1>${esc(view.title)}</h1>
        <div class="tools">
          ${live ? '' : '<span class="demo-badge" title="بيانات وهمية في المتصفح">وضع تجربة</span>'}
          <select data-change="area" aria-label="المنطقة">${opts(ctx.data.areas, ctx.area, 'name', 'id', 'كل المناطق')}</select>
          <span class="clock" title="الوقت">${dm(now)} · ${hm(now)}</span>
        </div>
      </div>
      <div id="stale" class="banner" ${ctx.stale ? '' : 'hidden'}>
        <span>فيه تحديثات جديدة.</span><button class="btn sm" data-act="reload">اعرضها</button>
      </div>
      <div id="view">${view.render(ctx, r.arg)}</div>
    </main>
  </div>`;
  if (ctx.keepScroll) window.scrollTo(0, scroll);
  ctx.keepScroll = false;
}

// ===== توزيع الأحداث =====
async function runAction(fn, el, ev) {
  try {
    el?.setAttribute?.('disabled', '');
    const msg = await fn(ctx, el, ev);
    ctx.dirty = false;
    ctx.keepScroll = true;
    await refresh({ force: true });
    if (typeof msg === 'string') toast(msg);
  } catch (e) {
    console.error(e);
    toast('حصلت مشكلة: ' + e.message, 4000);
    el?.removeAttribute?.('disabled');
  }
}

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  if (act === 'reload') { ctx.dirty = false; refresh({ force: true }); return; }
  const view = VIEWS[route().name];
  const fn = view.actions?.[act];
  if (fn) { ev.preventDefault(); runAction(fn, el, ev); }
});

document.addEventListener('submit', (ev) => {
  const form = ev.target.closest('form[data-form]');
  if (!form) return;
  ev.preventDefault();
  const view = VIEWS[route().name];
  const fn = view.forms?.[form.dataset.form];
  if (!fn) return;
  let fd;
  try { fd = new FormData(form, ev.submitter); } catch (_) { fd = new FormData(form); if (ev.submitter?.name) fd.set(ev.submitter.name, ev.submitter.value); }
  runAction((c) => fn(c, fd, form), ev.submitter || form.querySelector('[type=submit]'), ev);
});

document.addEventListener('change', (ev) => {
  const el = ev.target.closest('[data-change]');
  if (!el) return;
  if (el.dataset.change === 'area') {
    ctx.area = el.value;
    try { localStorage.setItem('ops-area', ctx.area); } catch (_) { /* ignore */ }
    ctx.dirty = false; render(); return;
  }
  const fn = VIEWS[route().name].changes?.[el.dataset.change];
  if (fn) { fn(ctx, el); ctx.keepScroll = true; render(); }
});

document.addEventListener('input', (ev) => {
  if (ev.target.closest('#view form')) ctx.dirty = true;
});

window.addEventListener('hashchange', () => { ctx.dirty = false; ctx.stale = false; window.scrollTo(0, 0); render(); });

// ===== البداية =====
function loginScreen(error = '') {
  root.innerHTML = `
  <div class="login card">
    <h3>${esc(CONFIG.companyName)}</h3>
    <p class="muted">سجّل دخول بحساب الإدارة.</p>
    <form id="login" class="row" style="flex-direction:column;align-items:stretch">
      <label class="f">الإيميل<input type="email" name="email" required autocomplete="username"></label>
      <label class="f">الباسورد<input type="password" name="password" required autocomplete="current-password"></label>
      ${error ? `<div class="pill st-bad">${esc(error)}</div>` : ''}
      <button class="btn primary" type="submit">دخول</button>
    </form>
  </div>`;
  document.getElementById('login').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    try { ctx.user = await api.login(f.get('email'), f.get('password')); start(); }
    catch (e) { loginScreen(e.message); }
  }, { once: true });
}

async function start() {
  await refresh({ force: true });
  api.subscribe(() => refresh());
  // الساعة والعدّادات بتتحدث كل 30 ثانية
  setInterval(() => { if (!ctx.dirty) { ctx.keepScroll = true; render(); } }, 30_000);
}

try {
  const { user } = await api.init();
  ctx.user = user;
  if (live && !user) loginScreen(); else await start();
} catch (e) {
  root.innerHTML = `<div class="login card"><h3>مش قادر يوصل للسيرفر</h3><p class="muted">${esc(e.message)}</p>
    <p class="muted">اتأكد من supabaseUrl و supabaseAnonKey في js/config.js.</p></div>`;
}

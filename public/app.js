import { getLanguage, locale, setLanguage, t, translatePage } from './i18n.js';

const $ = id => document.getElementById(id);
const state = { status: null, snapshots: [], points: [], notes: [], subjects: {}, names: new Map(), list: null, filters: {}, diff: null, resource: null, page: 0, view: 'overview', board: null, dash: {}, dashRows: 10 };
const labels = { added: '新增', modified: '修改', removed: '本次未見', deprecated: '官方標示汰除', 'not-found': '404 本次查不到', inaccessible: '403 無法存取', 'exemption-expired': '豁免已到期', 'exemption-expiring': '豁免即將到期', pending: '待審查', reviewing: '審查中', accepted: '已接受', 'action-required': '需處置' };
const changeTypeLabels = {
  'resource-added': '新增資源', 'resource-removed': '移除資源', 'descriptive-text': '描述文字', members: '成員',
  rule: '規則或模式', 'parameter-values': '參數值', parameters: '參數設定', 'governance-metadata': '治理中繼資料',
  enforcement: '強制設定', exclusions: '排除或選取器', scope: '範圍設定', 'exemption-settings': '豁免設定', 'other-settings': '其他設定'
};
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const badge = value => `<span class="badge ${esc(value)}">${esc(t(labels[value] || value))}</span>`;
const date = value => new Date(value).toLocaleString(locale(), { hour12: false });
// Translated text for use inside HTML.
const h = (text, params) => esc(t(text, params));
const normalized = id => id.toLowerCase().replace(/\/+$/, '');
const shortName = r => r.properties?.displayName || r.name || r.id;
const textChangeCount = n => h('僅名稱或描述變更：{n} 筆', { n });
const hasConfigurationChanges = diff => diff && diff.changes.length > diff.textOnly;
function toast(text, kind = 'info') {
  const box = $('toasts');
  if ([...box.children].some(item => item.firstChild.textContent === text)) return;
  const item = document.createElement('div');
  item.className = `toast ${kind}`;
  item.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  item.innerHTML = `<span></span><button type="button" aria-label="${h('關閉通知')}">✕</button>`;
  item.firstChild.textContent = text;
  item.lastChild.addEventListener('click', () => item.remove());
  box.append(item);
  raiseToasts();
  // Errors stay until they are closed.
  if (kind !== 'error') setTimeout(() => item.remove(), 6000);
}
// The popover is re-shown to stay above the page, and lives inside an open dialog so it remains clickable there.
function raiseToasts() {
  const box = $('toasts'), host = $('resource-dialog').open ? $('resource-dialog') : document.body;
  if (box.matches(':popover-open')) box.hidePopover();
  if (box.parentNode !== host) host.append(box);
  box.showPopover();
}
let pending = 0;
function busy(change) {
  pending += change;
  $('progress').hidden = pending === 0;
}
async function failure(response) {
  // Sign-in, role and platform rejections are not JSON.
  const fallback = { 401: '登入階段已過期，請重新整理頁面。', 403: '請求被拒絕 (HTTP 403)：可能是登入服務的防護或權限不足，請重新整理後再試。' };
  const result = await response.json().catch(() => ({ error: fallback[response.status] || `HTTP ${response.status}` }));
  return new Error(t(result.error || `HTTP ${response.status}`));
}
async function request(path, options) {
  return fetch(path, options).catch(() => { throw new Error(t('無法連線，登入階段可能已過期，請重新整理頁面。')); });
}
async function api(path, body) {
  busy(1);
  try {
    const response = await request(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json', 'X-CSRF-Token': state.csrf },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (!response.ok) throw await failure(response);
    return await response.json();
  } finally { busy(-1); }
}
function loading(target, label) {
  const box = document.createElement('div');
  box.className = 'loading';
  box.innerHTML = '<div class="bar"><span></span></div><p role="status"></p>';
  const text = box.lastChild, started = Date.now();
  const tick = () => { text.textContent = `${t(label)}…${Date.now() - started > 2000 ? t('（已 {n} 秒）', { n: Math.round((Date.now() - started) / 1000) }) : ''}`; };
  tick();
  const timer = setInterval(() => box.isConnected ? tick() : clearInterval(timer), 1000);
  $(target).className = '';
  $(target).replaceChildren(box);
}
const requested = {};
// Shows progress while loading one part of the page. Only the newest request for that part is rendered,
// and asking again for what is already there does nothing.
async function section(target, key, label, load, render) {
  if (requested[target]?.key === key) return;
  const mine = requested[target] = { key };
  const current = () => requested[target] === mine;
  const timer = setTimeout(() => current() && loading(target, label), 150);
  try {
    const data = await load();
    if (current()) render(data);
  } catch (error) {
    if (!current()) return;
    delete requested[target];
    $(target).innerHTML = `<div class="notice error">${h('載入失敗：{message}', { message: error.message })}</div>`;
    toast(error.message, 'error');
  } finally { clearTimeout(timer); }
}
// Long actions get a dialog with progress; closing it leaves a header indicator until the work ends.
async function task(title, hint, work) {
  const mine = state.task = {}, started = Date.now();
  let detail = '';
  const tick = () => {
    if (state.task !== mine) return;
    const elapsed = `${t('已 {n} 秒', { n: Math.round((Date.now() - started) / 1000) })}${detail && ` · ${detail}`}`;
    $('task-elapsed').textContent = elapsed;
    $('activity').textContent = t('{title}中（{elapsed}）', { title: t(title), elapsed });
  };
  $('task-title').textContent = t(title); $('task-hint').textContent = t(hint); $('activity').hidden = false;
  tick();
  if (!$('task-dialog').open) $('task-dialog').showModal();
  const timer = setInterval(tick, 1000);
  try { return await work(text => { detail = text; tick(); }); }
  finally {
    clearInterval(timer);
    if (state.task === mine) { $('activity').hidden = true; $('task-dialog').close(); }
  }
}
function bind(id, event, handler) {
  $(id).addEventListener(event, async e => {
    if (event === 'submit') e.preventDefault();
    const button = event === 'submit' ? e.target.querySelector('[type=submit]') : (e.currentTarget.tagName === 'BUTTON' ? e.currentTarget : e.target.closest('button[data-export]'));
    if (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); }
    try { await handler(e); }
    catch (error) { toast(error.message, 'error'); }
    finally { if (button) { button.disabled = false; button.removeAttribute('aria-busy'); } }
  });
}
function updateHeading() {
  const button = document.querySelector(`[data-view="${state.view}"]`);
  const title = button.querySelector('.nav-title').textContent;
  $('page-label').textContent = title; $('page-title').textContent = title;
  $('page-hint').textContent = t(button.dataset.hint);
}
function show(view) {
  for (const section of document.querySelectorAll('.view')) section.hidden = section.id !== view;
  for (const b of document.querySelectorAll('[data-view]')) {
    const active = b.dataset.view === view;
    b.classList.toggle('active', active);
    if (active) {
      b.setAttribute('aria-current', 'page');
      // On narrow screens the tabs scroll sideways: centre the current one without moving the page itself.
      const nav = b.parentElement;
      nav.scrollLeft += b.getBoundingClientRect().left - nav.getBoundingClientRect().left - (nav.clientWidth - b.offsetWidth) / 2;
    } else b.removeAttribute('aria-current');
  }
  state.view = view;
  updateHeading();
  ensure();
}
// Each toggle shows what clicking it switches to.
function updateToggles() {
  const dark = document.documentElement.dataset.theme === 'dark';
  $('theme-toggle').textContent = `${dark ? '☀️' : '🌙'} ${t(dark ? '日間模式' : '夜間模式')}`;
  $('lang-toggle').textContent = getLanguage() === 'en' ? '中文' : 'English';
  $('lang-toggle').lang = getLanguage() === 'en' ? 'zh-Hant' : 'en';
}
// Redraws everything in the chosen language from what is already loaded.
function applyLanguage() {
  translatePage();
  updateToggles();
  updateHeading();
  if (state.signature === undefined) return;
  for (const target of Object.keys(requested)) delete requested[target];
  renderSync(state.status); renderAccount(); snapshotOptions(true); renderOverview(); renderScopes(); renderHistory(); renderLatestChanges(); ensure();
}
function renderAccount() {
  const { name, canAdmin } = state.status.user;
  $('account').textContent = `${name} · ${canAdmin ? 'Admin' : 'Reader'}`;
}
// Each tab loads its data when it is first opened, not all of them at once.
function ensure() {
  if (state.signature === undefined) return;
  if (state.view === 'overview') return renderDashboardSection();
  if (state.view === 'settings') return renderSettings();
  if (state.view === 'inventory') return renderInventory();
  if (state.view === 'compare') return renderCompare();
  if (state.view === 'lifecycle') return renderLifecycle();
  if (state.view === 'audit') return renderAudit();
}
function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const download = (value, filename) => saveBlob(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }), filename);
async function exportSnapshot(id) {
  const snapshot = state.snapshots.find(s => s.id === id);
  const blob = await task('匯出快照', '正在準備並下載 JSON，檔案可能有數十 MB。', async progress => {
    const response = await request(`/api/export/${encodeURIComponent(id)}`);
    if (!response.ok) throw await failure(response);
    const reader = response.body.getReader(), parts = [];
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return new Blob(parts, { type: 'application/json' });
      parts.push(value);
      bytes += value.length;
      progress(t('已接收 {n} MB', { n: (bytes / 1048576).toFixed(1) }));
    }
  });
  saveBlob(blob, `policy-snapshot-${snapshot.createdAt.slice(0, 10)}-${id}.json`);
  toast(t('匯出完成，請查看瀏覽器的下載項目。'), 'success');
}
function snapshotOptions(preserveComparison = false) {
  const previous = Object.fromEntries(['before-point', 'after-point', 'before-snapshot', 'after-snapshot'].map(id => [id, $(id).value]));
  for (const id of ['inventory-snapshot', 'lifecycle-snapshot', 'before-snapshot']) {
    const select = $(id), old = select.value;
    select.innerHTML = state.snapshots.map(snapshotOption).join('');
    if (state.snapshots.some(s => s.id === old)) select.value = old;
  }
  for (const id of ['before-point', 'after-point']) $(id).innerHTML = state.points.map(t => `<option value="${esc(t)}">${esc(date(t))}</option>`).join('');
  if (state.points.length) {
    $('after-point').value = state.points[0];
    $('before-point').value = state.points[1] ?? state.points[0];
  }
  const latest = state.snapshots[0];
  if (latest) {
    const [before, after] = latestPair() || [latest.id, latest.id];
    $('before-snapshot').value = before;
    targetOptions();
    $('after-snapshot').value = after;
  }
  if (preserveComparison) {
    for (const id of ['before-point', 'after-point', 'before-snapshot']) {
      if ([...$(id).options].some(option => option.value === previous[id])) $(id).value = previous[id];
    }
    targetOptions();
    if ([...$('after-snapshot').options].some(option => option.value === previous['after-snapshot'])) $('after-snapshot').value = previous['after-snapshot'];
  }
}
const snapshotOption = s => `<option value="${esc(s.id)}">${esc(date(s.createdAt))} · ${esc(s.label || s.scope)} · ${esc(s.coverage)}</option>`;
// In the single-scope comparison only versions of the same scope and mode can be compared, so only those are offered.
function targetOptions() {
  const base = state.snapshots.find(s => s.id === $('before-snapshot').value);
  const same = state.snapshots.filter(s => base && normalized(s.scope) === normalized(base.scope) && s.coverage === base.coverage);
  const select = $('after-snapshot'), old = select.value;
  select.innerHTML = same.map(snapshotOption).join('');
  if (same.some(s => s.id === old)) select.value = old;
}
// The most recent change within one scope.
function latestPair() {
  const earlier = s => state.snapshots.find(p => p.createdAt < s.createdAt && normalized(p.scope) === normalized(s.scope) && p.coverage === s.coverage);
  const changed = state.snapshots.find(earlier);
  return changed && [earlier(changed).id, changed.id];
}
// The dashboard reads the newest version of every scope; filtering then happens here without further requests.
const DIMENSIONS = [
  ['subscription', '各訂閱的適用指派', 'bars'], ['effect', '效果分布', 'donut'], ['category', '官方類別', 'bars'],
  ['level', '指派層級', 'donut'], ['enforcement', '強制模式', 'donut'], ['review', '審查狀態', 'bars']
];
const VALUE_TEXT = {
  level: { managementGroup: '管理群組', subscription: '訂閱', resourceGroup: '資源群組或資源' },
  enforcement: { Default: '強制執行', DoNotEnforce: '不強制 (DoNotEnforce)' },
  review: labels
};
const SLICES = 8;
const valuesOf = (assignment, dimension) => dimension === 'subscription' ? assignment.scopes : [assignment[dimension]];
const passes = (assignment, except) => Object.entries(state.dash).every(([dimension, value]) => dimension === except || valuesOf(assignment, dimension).includes(value));
function valueText(dimension, value) {
  if (dimension === 'subscription') return state.board.scopes.find(s => s.key === value)?.name ?? value;
  return t(VALUE_TEXT[dimension]?.[value] ?? value);
}
function renderDashboardSection() {
  // Loading while versions are still arriving would read large snapshots again and again; keep what is shown.
  if (state.capturing) {
    if (!state.board) $('dashboard').innerHTML = `<div class="empty">${h('擷取進行中，完成後顯示儀表板。')}</div>`;
    else renderDashboard();
    return;
  }
  const version = `${state.signature}|${state.notes.map(n => n.updatedAt).join()}`;
  return section('dashboard', version, '整理儀表板資料', () => api('/api/dashboard'), board => { state.board = board; renderDashboard(); });
}
// Each chart applies every filter except its own, so the other choices stay visible.
function chart([dimension, title, type]) {
  const tally = new Map();
  for (const a of state.board.assignments) if (passes(a, dimension)) for (const value of valuesOf(a, dimension)) tally.set(value, (tally.get(value) ?? 0) + 1);
  const selected = state.dash[dimension];
  if (selected !== undefined && !tally.has(selected)) tally.set(selected, 0);
  const all = [...tally].sort((a, b) => b[1] - a[1] || valueText(dimension, a[0]).localeCompare(valueText(dimension, b[0])));
  const shown = all.slice(0, SLICES);
  if (selected !== undefined && !shown.some(([value]) => value === selected)) shown[shown.length - 1] = all.find(([value]) => value === selected);
  const total = all.reduce((sum, [, n]) => sum + n, 0), top = Math.max(1, ...shown.map(([, n]) => n));
  const rest = all.length - shown.length;
  const pick = ([value], i) => `type="button" data-dim="${dimension}" data-value="${esc(value)}" aria-pressed="${value === selected}" class="${selected !== undefined && value !== selected ? 'dim ' : ''}s${i % SLICES}"`;
  let body;
  if (!total && selected === undefined) body = `<p class="empty">${h('沒有資料。')}</p>`;
  else if (type === 'bars') body = shown.map(([value, n], i) => `<button ${pick([value], i)}><span>${esc(valueText(dimension, value))}</span><b>${n}</b><i style="width:${Math.round(n / top * 100)}%"></i></button>`).join('');
  else {
    let offset = 25;
    const arcs = shown.map(([value, n], i) => {
      const share = total ? n / total * 100 : 0;
      const arc = `<circle cx="21" cy="21" r="15.915" class="arc s${i % SLICES}${selected !== undefined && value !== selected ? ' dim' : ''}" stroke-dasharray="${share} ${100 - share}" stroke-dashoffset="${offset}" data-dim="${dimension}" data-value="${esc(value)}"><title>${esc(valueText(dimension, value))}: ${n}</title></circle>`;
      offset -= share;
      return arc;
    }).join('');
    body = `<div class="ring"><svg viewBox="0 0 42 42" aria-hidden="true">${arcs}<text x="21" y="23.5">${total}</text></svg><div class="legend">${shown.map(([value, n], i) => `<button ${pick([value], i)}><em></em><span>${esc(valueText(dimension, value))}</span><b>${n}</b></button>`).join('')}</div></div>`;
  }
  return `<div class="chart ${type}"><h3>${h(title)}</h3>${body}${rest > 0 ? `<p class="muted">${h('另有 {n} 個較少的項目未顯示', { n: rest })}</p>` : ''}</div>`;
}
function trendChart() {
  const only = state.dash.subscription;
  const points = state.board.trend.map(p => ({ time: p.time, n: only ? p.counts[only] ?? 0 : Object.values(p.counts).reduce((sum, n) => sum + n, 0) }));
  const top = Math.max(1, ...points.map(p => p.n));
  const body = points.length < 2 ? `<p class="empty">${h('目前只有一個擷取時間點；之後設定改變時會出現趨勢。')}</p>`
    : `<div class="trend">${points.map(p => `<div title="${esc(date(p.time))}: ${p.n}"><b>${p.n}</b><i style="height:${Math.round(p.n / top * 90)}px"></i><small>${esc(new Date(p.time).toLocaleDateString(locale(), { month: 'numeric', day: 'numeric' }))}</small></div>`).join('')}</div>`;
  return `<div class="chart wide-chart"><h3>${h('指派數量趨勢')}</h3>${body}<p class="muted">${h('各訂閱適用指派的合計（繼承的指派在每個訂閱各算一次）；只受訂閱篩選影響。')}</p></div>`;
}
function renderDashboard() {
  if (!state.board) return;
  const { assignments, exemptions, scopes } = state.board;
  if (!scopes.length) { $('dashboard').innerHTML = `<div class="empty">${h('尚無快照。首次自動擷取完成後會顯示在這裡。')}</div>`; return; }
  const items = assignments.filter(a => passes(a));
  const soon = exemptions.filter(e => (!state.dash.subscription || e.scopes.includes(state.dash.subscription)) && e.expiresOn && Date.parse(e.expiresOn) < Date.now() + 30 * 86400000);
  const chips = Object.entries(state.dash).map(([dimension, value]) => `<button type="button" class="chip" data-dim="${dimension}" data-value="${esc(value)}">${h(DIMENSIONS.find(d => d[0] === dimension)[1])}: ${esc(valueText(dimension, value))} ✕</button>`).join('');
  const figures = [
    ['涵蓋訂閱 / 範圍', scopes.length], ['符合篩選的指派', items.length], ['其中不強制', items.filter(a => a.enforcement === 'DoNotEnforce').length],
    ['30 天內到期或已到期的豁免', soon.length]
  ].map(([label, value]) => `<div><strong>${value.toLocaleString()}</strong>${h(label)}</div>`).join('');
  const rows = items.slice().sort((a, b) => a.name.localeCompare(b.name)).slice(0, state.dashRows)
    .map(a => `<tr><td class="name"><b>${esc(a.name)}</b></td><td>${h(a.effect)}</td><td>${h(a.category)}</td><td>${esc(a.scopes.map(s => valueText('subscription', s)).join(t('、')))}</td><td>${badge(a.review)}</td><td><button type="button" data-open="${esc(a.id)}">${h('檢視 / 審查')}</button></td></tr>`).join('');
  $('dashboard').innerHTML = `${chips ? `<div class="chips">${chips}<button type="button" data-clear>${h('清除全部篩選')}</button></div>` : ''}<div class="figures">${figures}</div><div class="charts">${DIMENSIONS.map(chart).join('')}${trendChart()}</div><h3>${h('符合篩選的指派明細')}</h3>${items.length ? `<div class="table-wrap"><table><thead><tr><th>${h('名稱')}</th><th>${h('效果')}</th><th>${h('官方類別')}</th><th>${h('訂閱 / 範圍')}</th><th>${h('審查')}</th><th>${h('詳情')}</th></tr></thead><tbody>${rows}</tbody></table></div>` : `<div class="empty">${h('沒有符合條件的策略。')}</div>`}${items.length > state.dashRows ? `<button type="button" data-more>${h('顯示更多（還有 {n} 筆）', { n: items.length - state.dashRows })}</button>` : ''}`;
}
async function renderSettings() {
  const settings = await api('/api/settings');
  const { canAdmin } = state.status.user;
  if (document.activeElement !== $('interval')) $('interval').value = settings.captureIntervalHours;
  $('interval').disabled = !canAdmin;
  $('presets').hidden = $('settings-save').hidden = !canAdmin;
  const facts = [
    ['目前間隔', t('每 {n} 小時', { n: settings.captureIntervalHours })],
    ['下次自動擷取', settings.nextRunAt ? date(settings.nextRunAt) : t(state.capturing ? '擷取進行中' : '尚未排定')],
    ['部署預設值', t('每 {n} 小時', { n: settings.defaultIntervalHours })],
    ['最後修改', settings.updatedAt ? `${date(settings.updatedAt)} · ${settings.updatedBy}` : t('尚未在畫面上修改')]
  ];
  $('schedule-info').innerHTML = facts.map(([label, value]) => `<dt>${h(label)}</dt><dd>${esc(value)}</dd>`).join('');
  const { scopes } = state.status;
  $('scope-list').innerHTML = scopes.length ? `<div class="table-wrap"><table><thead><tr><th>${h('訂閱 / 範圍')}</th><th>${h('最後檢查')}</th><th>${h('狀態')}</th></tr></thead><tbody>${scopes.map(s => `<tr><td class="name"><b>${esc(s.label || s.scope)}</b><div class="id">${esc(s.scope)}</div></td><td>${s.lastCheckedAt ? esc(date(s.lastCheckedAt)) : '—'}</td><td>${s.lastError ? esc(t(s.lastError)) : h(s.lastCheckedAt ? '正常' : '等待中')}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${h('尚未設定 POLICY_SCOPES。')}</div>`;
}
function renderOverview() {
  const latest = state.snapshots[0];
  $('stats').innerHTML = [
    ['歷史快照', state.snapshots.length, 'history'], ['Assignments', latest?.counts.assignments || 0, 'inventory', 'assignments'],
    ['Definitions', latest?.counts.definitions || 0, 'inventory', 'definitions'], ['Initiatives', latest?.counts.initiatives || 0, 'inventory', 'initiatives'],
    ['擷取警示', latest?.warnings.length || 0, 'overview']
  ].map(([label, value, view, kind]) => `<button type="button" class="stat${label === '擷取警示' && value ? ' warn' : ''}" data-go="${view}" data-kind="${kind || ''}"><strong>${value.toLocaleString()}</strong>${h(label)}</button>`).join('');
  $('latest-summary').className = latest ? '' : 'empty';
  $('latest-summary').innerHTML = latest ? `<h3>${esc(latest.label || t('最新版本'))}</h3><p>${esc(date(latest.createdAt))} · ${esc(latest.coverage)}</p><p class="id">${esc(latest.scope)}</p><p class="id">SHA-256 ${esc(latest.digest)}</p>${warnings(latest.warnings)}` : h('尚無快照。首次自動擷取完成後會顯示在這裡。');
}
// With several subscriptions, the newest version of each one is listed side by side.
function renderScopes() {
  const newest = new Map();
  for (const s of state.snapshots) if (!newest.has(normalized(s.scope))) newest.set(normalized(s.scope), s);
  const name = s => state.names.get(normalized(s.scope)) || s.label || s.scope;
  const several = newest.size > 1;
  $('scope-panel').hidden = !several;
  $('stats-note').hidden = !several;
  if (!several) return;
  $('stats-note').textContent = t('上方數字來自最新建立的版本：{name}', { name: name(state.snapshots[0]) });
  $('scope-results').innerHTML = `<div class="table-wrap"><table><thead><tr><th>${h('訂閱 / 範圍')}</th><th>${h('版本時間')}</th><th>Assignments</th><th>${h('警示')}</th><th>${h('詳情')}</th></tr></thead><tbody>${[...newest.values()].sort((a, b) => name(a).localeCompare(name(b))).map(s => `<tr><td class="name"><b>${esc(name(s))}</b><div class="id">${esc(s.scope)}</div></td><td>${esc(date(s.createdAt))}</td><td>${s.counts.assignments}</td><td>${s.warnings.length}</td><td><button type="button" data-snapshot="${esc(s.id)}">${h('查看策略')}</button></td></tr>`).join('')}</tbody></table></div>`;
}
function openInventory(id, kind) {
  $('inventory-snapshot').value = id;
  $('inventory-kind').value = kind; clearFilters();
  show('inventory');
}
function renderSync({ scopes, capturing }) {
  const failed = scopes.filter(s => s.lastError);
  const running = capturing || (!failed.length && scopes.some(s => !s.lastCheckedAt));
  const dot = kind => `<span class="dot ${kind}"></span>`;
  $('sync-status').className = failed.length ? 'notice' : 'muted';
  $('sync-status').innerHTML = failed.length
    ? failed.map(s => `<p>${dot('bad')}<b>${h('擷取失敗')}</b> ${esc(s.scope)}<br>${esc(t(s.lastError))}</p>`).join('')
    : running ? `<p>${dot('busy')}${h('自動擷取進行中，完成後頁面會自動更新。')}</p><div class="bar"><span></span></div>`
      : !scopes.length ? `<p>${h('尚未設定 POLICY_SCOPES。')}</p>` : `<p>${dot('ok')}${h('最後檢查：{time}（{n} 個範圍）', { time: date(scopes.map(s => s.lastCheckedAt).sort().at(-1)), n: scopes.length })}</p>`;
}
function renderLatestChanges() {
  const note = text => {
    delete requested['latest-changes'];
    $('latest-changes').innerHTML = `<div class="empty">${h(text)}</div>`;
  };
  // Comparing while versions are still arriving would load large snapshots again and again.
  if (state.capturing) return note('擷取進行中，完成後顯示變更。');
  if (state.points.length < 2) return note('目前只有一個擷取時間點；之後設定改變或新增訂閱時會自動顯示。');
  const [after, before] = state.points;
  return section('latest-changes', `${before}|${after}`, '比較最近兩次擷取', () => api(`/api/compare-all?${new URLSearchParams({ before, after, summary: 1 })}`), ({ totals, textOnly, newScopes, goneScopes }) => {
    $('latest-changes').innerHTML = `<p class="muted">${h('全部訂閱')} · ${esc(date(before))} → ${esc(date(after))}</p><div class="totals">${['added', 'modified', 'removed'].map(k => `<div><strong>${totals[k] - (k === 'modified' ? textOnly : 0)}</strong>${badge(k)}</div>`).join('')}</div>${textOnly ? `<p class="muted">${textChangeCount(textOnly)}</p>` : ''}${scopeNotes(newScopes, goneScopes)}<button data-open-diff>${h('查看差異')}</button>`;
  });
}
function scopeNotes(newScopes = [], goneScopes = []) {
  const names = scopes => scopes.map(s => `<p><b>${esc(s.name)}</b>${h('（適用指派 {n} 筆）', { n: s.assignments })} <button type="button" data-snapshot="${esc(s.snapshotId)}">${h('查看策略')}</button></p>`).join('');
  return `${newScopes.length ? `<div class="notice"><b>${h('新納入 {n} 個訂閱 / 範圍。', { n: newScopes.length })}</b> ${h('之前沒有任何訂閱看過的物件計入「新增」；其他訂閱早就有的上層指派不重複計算。')}${names(newScopes)}</div>` : ''}${goneScopes.length ? `<div class="notice"><b>${h('{n} 個訂閱 / 範圍本次讀不到', { n: goneScopes.length })}</b>${h('（權限移除或已停用），其中物件列為「本次未見」，不代表策略已刪除。')}${names(goneScopes)}</div>` : ''}`;
}
function warnings(items) {
  return items.length ? `<div class="notice"><b>${h('擷取有 {n} 項警示；缺少資料不得解讀為已刪除。', { n: items.length })}</b>${items.map(w => `<p>${esc(w.message)}</p>`).join('')}</div>` : '';
}
function renderHistory() {
  $('history-results').innerHTML = state.snapshots.length ? `<div class="table-wrap"><table><thead><tr><th>${h('版本')}</th><th>${h('Scope / 模式')}</th><th>${h('數量 A / D / I / E')}</th><th>${h('警示')}</th><th>${h('匯出')}</th></tr></thead><tbody>${state.snapshots.map(s => `<tr><td>${esc(s.label || t('未命名快照'))}<div class="muted">${esc(date(s.createdAt))}</div><details><summary>${h('完整性雜湊')}</summary><code>${esc(s.digest)}</code></details></td><td><code>${esc(s.scope)}</code><div>${esc(s.coverage)}</div></td><td>${Object.values(s.counts).join(' / ')}</td><td>${s.warnings.length}</td><td><button type="button" data-export="${esc(s.id)}">JSON</button></td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${h('尚無版本紀錄。')}</div>`;
}
async function refresh() {
  const status = await api('/api/status');
  state.csrf = status.csrf;
  state.status = status;
  const { canAdmin } = status.user;
  renderAccount();
  $('logout').hidden = status.local;
  document.querySelector('[data-view=manual]').hidden = !canAdmin;
  $('note-save').hidden = !canAdmin;
  for (const id of ['note-status', 'note-owner', 'note-due', 'note-text']) $(id).disabled = !canAdmin;
  renderSync(status);
  state.names = new Map(status.scopes.filter(s => s.label).map(s => [normalized(s.scope), s.label]));
  const [snapshots, notes, points] = await Promise.all([api('/api/snapshots'), api('/api/notes'), api('/api/capture-points')]);
  state.snapshots = snapshots; state.notes = notes; state.points = points; state.capturing = status.capturing;
  // While polling, the page is only redrawn when there is a new version or a capture finishes.
  const signature = `${snapshots.map(s => s.id).join()}|${points.join()}|${status.capturing}`;
  if (signature !== state.signature) {
    state.signature = signature;
    delete requested['audit-results'];
    snapshotOptions(); renderOverview(); renderScopes(); renderHistory(); renderLatestChanges(); ensure();
  }
  clearTimeout(state.timer);
  if (status.capturing || status.scopes.some(s => !s.lastCheckedAt && !s.lastError)) {
    state.timer = setTimeout(() => refresh().catch(error => toast(error.message, 'error')), 10000);
  }
}
function renderInventory() {
  const id = $('inventory-snapshot').value;
  if (!id) { $('inventory-results').innerHTML = `<div class="empty">${h('尚無快照。')}</div>`; return; }
  const params = new URLSearchParams({ ...state.filters, kind: $('inventory-kind').value, q: $('inventory-search').value.trim(), page: state.page });
  const url = `/api/snapshots/${encodeURIComponent(id)}/items?${params}`;
  const count = Object.keys(state.filters).length;
  $('filter-count').hidden = !count;
  $('filter-count').textContent = t('已套用 {n} 個條件', { n: count });
  $('reset-filters').hidden = !count && !$('inventory-search').value;
  return section('inventory-results', url, '讀取策略清單', () => api(url), list => { state.list = list; state.page = list.page; renderFilters(); renderInventoryRows(); });
}
// The choices and their counts come with each page, so they always match what is listed.
function renderFilters() {
  const focused = document.activeElement?.dataset.facet;
  $('facet-filters').innerHTML = state.list.facets.map(f => `<label>${h(f.label)}<select data-facet="${esc(f.key)}"><option value="">${h('全部')}</option>${f.options.map(o => `<option value="${esc(o.value)}"${o.value === state.filters[f.key] ? ' selected' : ''}>${h('{label}（{count}）', { label: t(o.label), count: o.count.toLocaleString() })}</option>`).join('')}</select></label>`).join('');
  if (focused) $('facet-filters').querySelector(`[data-facet="${focused}"]`)?.focus();
}
function clearFilters() {
  state.filters = {}; state.page = 0; $('inventory-search').value = '';
}
function renderInventoryRows() {
  if (!state.list) return;
  const { items, details, total, pages, page } = state.list;
  $('inventory-results').innerHTML = `${warnings(state.list.warnings)}<div class="pagination">${h('{n} 筆', { n: total.toLocaleString() })} · ${page + 1} / ${pages}<button data-page="-1" ${page === 0 ? 'disabled' : ''}>${h('上一頁')}</button><button data-page="1" ${page === pages - 1 ? 'disabled' : ''}>${h('下一頁')}</button></div><div class="table-wrap"><table><thead><tr><th>${h('名稱 / ID')}</th><th>${h('效果 / 版本')}</th><th>${h('參照 / Scope')}</th><th>${h('審查')}</th><th>${h('詳情')}</th></tr></thead><tbody>${items.map((r, i) => {
    const p = r.properties || {}, note = state.notes.find(n => normalized(n.id) === normalized(r.id)), { category, effect } = details[i];
    return `<tr><td class="name"><b>${esc(shortName(r))}</b>${category ? ` <span class="pill">${h(category)}</span>` : ''}<div class="id">${esc(r.id)}</div></td><td>${h(effect || p.exemptionCategory || p.policyType || '—')}${p.enforcementMode === 'DoNotEnforce' ? `<div class="muted">${h('不強制')}</div>` : ''}<div class="muted">${h('版本 {v}', { v: p.definitionVersion || p.version || p.metadata?.version || t('未指定') })}</div></td><td><code>${esc(p.policyDefinitionId || p.policyAssignmentId || p.scope || '—')}</code></td><td>${badge(note?.status || 'pending')}<div>${esc(note?.owner || '')}</div></td><td><button data-resource="${esc(r.id)}">${h('檢視 / 審查')}</button></td></tr>`;
  }).join('')}</tbody></table></div>${total ? '' : `<div class="empty">${h('沒有符合條件的策略。')}</div>`}`;
}
// Thousands of cards at once freeze the page, so they are added 100 at a time.
function cards(target, items, card, empty) {
  const box = $(target);
  box.className = '';
  box.innerHTML = items.length ? '' : `<div class="empty">${h(empty)}</div>`;
  let shown = 0;
  const more = document.createElement('button');
  const add = () => {
    more.remove();
    box.insertAdjacentHTML('beforeend', items.slice(shown, shown += 100).map(card).join(''));
    if (shown < items.length) { more.textContent = t('顯示更多（還有 {n} 筆）', { n: items.length - shown }); box.append(more); }
  };
  more.type = 'button';
  more.addEventListener('click', add);
  add();
}
function renderLifecycle() {
  const id = $('lifecycle-snapshot').value;
  if (!id) { $('lifecycle-results').innerHTML = `<div class="empty">${h('尚無快照。')}</div>`; return; }
  return section('lifecycle-results', id, '分析生命週期風險', () => api(`/api/lifecycle/${encodeURIComponent(id)}`), issues => cards('lifecycle-results', issues,
    issue => `<article class="change-card">${badge(issue.status)}<h3>${esc(issue.name)}</h3><div class="id">${esc(issue.id)}</div><p>${h('證據：{v}', { v: issue.evidence })}</p><details><summary>${h('受影響 assignments：{n}', { n: issue.assignments.length })}</summary>${issue.assignments.map(a => `<p class="id">${esc(a)}</p>`).join('')}</details></article>`,
    '本次已讀取資料未發現生命週期警示；不代表全租戶無風險。'));
}
function compareUrl() {
  const all = $('compare-mode').value === 'all';
  const before = $(all ? 'before-point' : 'before-snapshot').value, after = $(all ? 'after-point' : 'after-snapshot').value;
  if (!before || !after || (all ? before >= after : before === after)) return null;
  return `${all ? '/api/compare-all' : '/api/compare'}?${new URLSearchParams({ before, after })}`;
}
function renderCompare() {
  const all = $('compare-mode').value === 'all';
  $('compare-all').hidden = !all; $('compare-one').hidden = all;
  const url = compareUrl();
  // Returning to the tab must keep the comparison that is already shown.
  if (url && requested['diff-results']?.key === url) return;
  state.diff = null; $('export-diff').disabled = true;
  $('diff-summary').innerHTML = '';
  $('comparison-ai').hidden = true; $('comparison-analysis').innerHTML = '';
  if (!url) {
    delete requested['diff-results'];
    $('diff-results').className = 'empty';
    $('diff-results').textContent = t(all && state.points.length < 2 ? '目前只有一個擷取時間點；之後設定改變或新增訂閱時就能比較。' : '請選擇兩個不同版本，基準需早於目標。');
    return;
  }
  return section('diff-results', url, '比對版本中', () => api(url), diff => { state.diff = diff; renderDiff(); $('export-diff').disabled = false; });
}
function renderDiff() {
  if (!state.diff) return;
  const { totals, textOnly } = state.diff;
  const settings = state.diff.changes.filter(change => !change.textOnly);
  const kinds = { assignments: 'Policy 指派', exemptions: '豁免', initiatives: 'Initiative', definitions: 'Definition' };
  const breakdown = Object.entries(kinds).map(([kind, label]) => {
    const changes = settings.filter(c => c.kind === kind);
    return `<div><b>${h(label)}</b><strong>${changes.length}</strong><small>${h('新增 {a} · 修改 {m} · 本次未見 {r}', { a: changes.filter(c => c.change === 'added').length, m: changes.filter(c => c.change === 'modified').length, r: changes.filter(c => c.change === 'removed').length })}</small></div>`;
  }).join('');
  $('diff-summary').innerHTML = `<h3>${h('比較總覽')}</h3><p>${badge('added')} ${totals.added} &nbsp; ${badge('modified')} ${totals.modified - textOnly} &nbsp; ${badge('removed')} ${totals.removed}${state.diff.compared === undefined ? '' : ` <span class="muted">${h('（涵蓋 {n} 個訂閱 / 範圍）', { n: state.diff.compared })}</span>`}</p><div class="comparison-grid">${breakdown}</div>${textOnly ? `<p class="muted">${textChangeCount(textOnly)} · ${h('另列於清單下方，不計入設定變更或整體 AI 分析。')}</p>` : ''}${scopeNotes(state.diff.newScopes, state.diff.goneScopes)}${warnings(state.diff.warnings)}${state.diff.inconclusive.length ? `<div class="notice">${h('{n} 筆無法判定，未計入新增或移除。', { n: state.diff.inconclusive.length })}<details><summary>${h('查看不確定項目')}</summary>${state.diff.inconclusive.map(r => `<p class="id">${esc(r.kind)} · ${esc(r.id)}</p>`).join('')}</details></div>` : ''}`;
  $('comparison-ai').hidden = !state.status.user.canAdmin || !hasConfigurationChanges(state.diff);
  $('analyze-comparison').disabled = Boolean(state.comparisonBusy);
  const filter = $('diff-filter').value, kind = $('diff-kind').value, query = $('diff-search').value.toLowerCase();
  const order = { assignments: 0, exemptions: 1, initiatives: 2, definitions: 3 };
  const items = state.diff.changes.filter(c => (!kind || c.kind === kind) && (!filter || c.change === filter) &&
    (!query || JSON.stringify(c).toLowerCase().includes(query))).sort((a, b) => order[a.kind] - order[b.kind]);
  const where = c => c.scopes ? ` · ${c.scopes.slice(0, 3).map(s => s.name).join(t('、'))}${c.scopes.length > 3 ? t(' 等 {n} 個', { n: c.scopes.length }) : ''}` : '';
  const card = c => {
    const pair = state.diff.beforeId ? { beforeId: state.diff.beforeId, afterId: state.diff.afterId }
      : c.scopes?.find(scope => scope.beforeId && scope.afterId);
    const name = c.comparisonName ? `${esc(c.comparisonName)} <span class="pill">${h('基準名稱')}</span>` : esc(c.name);
    const nameNote = c.comparisonName ? `<p class="muted">${h('目標原文：{name}', { name: c.name })}</p>` : '';
    return `<article class="change-card"><details><summary>${badge(c.change)} ${name} <span class="muted">/ ${esc(c.kind)}${esc(where(c))}</span></summary><p class="id">${esc(c.id)}</p>${nameNote}${c.textOnly ? `<p class="muted">${h('僅名稱或描述欄位有差異；請核對其意義。')}</p>` : ''}${c.fields.length ? c.fields.map(f => `<p><code>${esc(f.path)}</code></p><div class="field-change"><pre>${h('基準')}${f.beforePresent ? '' : h('（無此欄位）')}\n${esc(JSON.stringify(f.before, null, 2))}</pre><pre>${h('目標')}${f.afterPresent ? '' : h('（無此欄位）')}\n${esc(JSON.stringify(f.after, null, 2))}</pre></div>`).join('') : `<pre>${esc(JSON.stringify(c.after || c.before, null, 2))}</pre>`}${pair && state.status.user.canAdmin ? `<button type="button" data-analyze="${esc(c.id)}" data-kind="${esc(c.kind)}" data-before="${esc(pair.beforeId)}" data-after="${esc(pair.afterId)}">${h('AI 解讀此變更')}</button><div data-analysis-result role="status"></div>` : ''}</details></article>`;
  };
  const textItems = items.filter(c => c.textOnly);
  $('diff-results').className = '';
  $('diff-results').innerHTML = `<div id="diff-configuration-results"></div>${textItems.length ? `<details class="change-card"><summary>${textChangeCount(textItems.length)}</summary><div id="diff-text-results"></div></details>` : ''}`;
  cards('diff-configuration-results', items.filter(c => !c.textOnly), card, '沒有符合條件的設定差異。');
  if (textItems.length) cards('diff-text-results', textItems, card, '沒有符合條件的設定差異。');
}
function renderAudit() {
  if (!state.notes.length) {
    delete requested['notes-results'];
    $('notes-results').innerHTML = `<div class="empty">${h('從策略清單的「檢視 / 審查」開始建立紀錄。')}</div>`;
  } else {
    const version = `${state.signature}|${state.notes.map(n => `${n.id}:${n.updatedAt}`).join()}`;
    section('notes-results', version, '查詢每筆紀錄對應的策略', () => api('/api/note-subjects'), subjects => { state.subjects = subjects; renderNotes(); });
  }
  return section('audit-results', 'audit', '讀取操作紀錄', () => api('/api/audit'), audit => cards('audit-results', audit,
    a => `<details class="change-card"><summary>${esc(date(a.createdAt))} · ${esc(a.action)}</summary><pre>${esc(JSON.stringify(a.detail, null, 2))}</pre></details>`, '尚無操作紀錄。'));
}
function renderNotes() {
  const kinds = { assignments: 'Assignment', definitions: 'Definition', initiatives: 'Initiative', exemptions: 'Exemption' };
  $('notes-results').innerHTML = state.notes.map(n => {
    const subject = state.subjects[n.id];
    const title = subject
      ? `<h3>${esc(subject.name)} <span class="pill">${kinds[subject.kind]}</span></h3><p class="muted">${subject.reference ? `${h(subject.kind === 'exemptions' ? '豁免的指派：' : '策略定義：')}${esc(subject.reference)} · ` : ''}${h('訂閱 / 範圍：')}${esc(subject.scopes.slice(0, 3).join(t('、')))}${subject.scopes.length > 3 ? h(' 等 {n} 個', { n: subject.scopes.length }) : ''}</p>`
      : `<h3>${esc(n.id.split('/').at(-1))}</h3><p class="muted">${h('最新版本中找不到這個資源（可能已移除，或目前讀不到該訂閱）。')}</p>`;
    return `<article class="change-card">${title}<p>${badge(n.status)} <b>${esc(n.owner || t('未分派負責人'))}</b></p>${n.note ? `<p>${esc(n.note)}</p>` : ''}<small>${h('到期日 {due} · 更新 {updated}', { due: n.dueDate || t('未指定'), updated: date(n.updatedAt) })}</small>${subject ? `<div><button type="button" data-note="${esc(n.id)}">${h('檢視 / 審查')}</button></div>` : ''}<details><summary>${h('資源 ID')}</summary><p class="id">${esc(n.id)}</p></details></article>`;
  }).join('');
}
function openResource(id) {
  const r = state.list.items.find(r => r.id === id);
  if (r) showResource(r);
}
function showResource(r) {
  state.resource = r;
  const note = state.notes.find(n => normalized(n.id) === normalized(r.id));
  $('resource-title').textContent = shortName(r); $('resource-id').textContent = r.id;
  $('resource-json').textContent = JSON.stringify(r, null, 2);
  $('note-status').value = note?.status || 'pending'; $('note-owner').value = note?.owner || '';
  $('note-due').value = note?.dueDate || ''; $('note-text').value = note?.note || '';
  $('resource-dialog').showModal();
  if ($('toasts').childElementCount) raiseToasts();
}
for (const b of document.querySelectorAll('[data-view]')) b.addEventListener('click', () => show(b.dataset.view));
bind('quick', 'click', e => {
  const button = e.target.closest('button[data-go]');
  if (button) show(button.dataset.go);
});
bind('lang-toggle', 'click', () => { setLanguage(getLanguage() === 'en' ? 'zh' : 'en'); applyLanguage(); });
bind('theme-toggle', 'click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('theme', next); } catch {}
  updateToggles();
});
bind('stats', 'click', e => {
  const tile = e.target.closest('[data-go]');
  if (!tile) return;
  if (tile.dataset.kind) openInventory(state.snapshots[0]?.id || '', tile.dataset.kind);
  else if (tile.dataset.go === 'overview') $('latest-summary').scrollIntoView({ block: 'center' });
  else show(tile.dataset.go);
});
bind('dashboard', 'click', e => {
  const target = e.target.closest('[data-dim],[data-clear],[data-more],[data-open]');
  if (!target) return;
  const { dim, value, open } = target.dataset;
  if (open !== undefined) return showResource(state.board.assignments.find(a => a.id.toLowerCase() === open.toLowerCase()).resource);
  if (target.dataset.more !== undefined) state.dashRows += 50;
  else {
    if (target.dataset.clear !== undefined) state.dash = {};
    else if (state.dash[dim] === value) delete state.dash[dim];
    else state.dash[dim] = value;
    state.dashRows = 10;
  }
  renderDashboard();
  if (dim) $('dashboard').querySelector(`button[data-dim="${dim}"]`)?.focus({ preventScroll: true });
});
bind('presets', 'click', e => {
  const button = e.target.closest('button[data-hours]');
  if (button) $('interval').value = button.dataset.hours;
});
bind('settings-form', 'submit', async () => {
  await api('/api/settings', { captureIntervalHours: Number($('interval').value) });
  delete requested['audit-results'];
  toast(t('設定已儲存，排程已更新。'), 'success');
  await refresh();
  await renderSettings();
});
bind('scope-results', 'click', e => {
  const b = e.target.closest('button[data-snapshot]');
  if (b) openInventory(b.dataset.snapshot, 'assignments');
});
bind('latest-changes', 'click', e => {
  const view = e.target.closest('button[data-snapshot]');
  if (view) return openInventory(view.dataset.snapshot, 'assignments');
  if (!e.target.closest('[data-open-diff]')) return;
  const [after, before] = state.points;
  $('compare-mode').value = 'all';
  $('before-point').value = before; $('after-point').value = after;
  show('compare');
});
bind('diff-summary', 'click', e => {
  const view = e.target.closest('button[data-snapshot]');
  if (view) openInventory(view.dataset.snapshot, 'assignments');
});
bind('compare-mode', 'change', renderCompare);
bind('before-snapshot', 'change', targetOptions);
bind('load-subscriptions', 'click', async () => {
  const subscriptions = await api('/api/subscriptions');
  $('subscriptions').innerHTML = `<option value="">${h('選擇訂閱')}</option>` + subscriptions.map(s => `<option value="${esc(s.id)}">${esc(s.displayName || s.subscriptionId)}</option>`).join('');
  toast(t('已載入 {n} 個可讀取訂閱。', { n: subscriptions.length }), 'success');
});
bind('subscriptions', 'change', () => { if ($('subscriptions').value) $('scope').value = $('subscriptions').value; });
bind('capture-form', 'submit', async () => {
  const body = { scope: $('scope').value.trim(), label: $('snapshot-label').value.trim(), includeDescendants: $('descendants').checked };
  const s = await task('擷取並建立版本', '正在唯讀讀取 Azure 策略設定，可能需要一分鐘左右。可以在背景繼續，完成時會通知您。', () => api('/api/snapshots', body));
  toast(t('版本已保存：{a} assignments、{d} definitions；{w} 項擷取警示。', { a: s.counts.assignments, d: s.counts.definitions, w: s.warnings.length }), 'success');
  await refresh();
});
bind('task-hide', 'click', () => $('task-dialog').close());
bind('inventory-snapshot', 'change', () => { state.page = 0; return renderInventory(); });
// Each type has its own set of filters.
bind('inventory-kind', 'change', () => { state.filters = {}; state.page = 0; return renderInventory(); });
bind('facet-filters', 'change', e => {
  const { facet } = e.target.dataset;
  if (!facet) return;
  if (e.target.value) state.filters[facet] = e.target.value;
  else delete state.filters[facet];
  state.page = 0;
  return renderInventory();
});
bind('reset-filters', 'click', () => { clearFilters(); return renderInventory(); });
let typing;
bind('inventory-search', 'input', () => {
  clearTimeout(typing);
  typing = setTimeout(() => { state.page = 0; renderInventory(); }, 250);
});
bind('inventory-results', 'click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.page) { state.page = state.list.page + Number(b.dataset.page); return renderInventory(); }
  if (b.dataset.resource) openResource(b.dataset.resource);
});
bind('history-results', 'click', e => {
  const b = e.target.closest('button[data-export]');
  if (b) return exportSnapshot(b.dataset.export);
});
bind('lifecycle-snapshot', 'change', renderLifecycle);
bind('run-compare', 'click', () => {
  if (!compareUrl()) throw new Error(t('請選擇兩個不同版本，基準需早於目標。'));
  delete requested['diff-results'];
  return renderCompare();
});
bind('diff-kind', 'change', renderDiff); bind('diff-filter', 'change', renderDiff); bind('diff-search', 'input', renderDiff);
bind('analyze-comparison', 'click', async () => {
  if (!hasConfigurationChanges(state.diff) || state.comparisonBusy) return;
  const diff = state.diff;
  const body = diff.beforeId
    ? { mode: 'one', before: diff.beforeId, after: diff.afterId }
    : { mode: 'all', before: diff.before, after: diff.after };
  body.language = getLanguage();
  state.comparisonBusy = true;
  $('analyze-comparison').disabled = true;
  $('comparison-analysis').textContent = t('正在分析比較總覽…');
  try {
    const { jobId } = await api('/api/analyze-comparison', body);
    let result;
    while (state.diff === diff) {
      const job = await api(`/api/analysis-jobs/${encodeURIComponent(jobId)}`);
      if (job.status === 'failed') throw new Error(t(job.error));
      if (job.status === 'complete') { result = job.result; break; }
      await new Promise(resolve => setTimeout(resolve, 3000));
    }
    if (state.diff !== diff) return;
    const sectionNames = { assignments: '指派', exemptions: '豁免', initiatives: 'Initiative', definitions: 'Definition' };
    const changeCount = totals => h('新增 {a} · 修改 {m} · 本次未見 {r}', {
      a: totals.added, m: totals.modified, r: totals.removed
    });
    const groupList = (title, groups, valueLabel = t) => groups?.length ? `<p><b>${h(title)}</b></p><ul>${groups.map(group =>
      `<li>${esc(valueLabel(group.value))}：${changeCount(group)}${group.examples.length ? ` (${group.examples.map(esc).join(t('、'))})` : ''}</li>`).join('')}</ul>` : '';
    const changeType = value => t(changeTypeLabels[value] || value);
    const transition = (title, before, after) => {
      const oldValue = before.map(t).join(', '), newValue = after.map(t).join(', ');
      if (oldValue && newValue && oldValue !== newValue) return `${h(title)} ${oldValue} → ${newValue}`;
      const value = newValue || oldValue;
      return value ? `${h(title)} ${value}` : '';
    };
    const sectionDetails = Object.entries(result.overview.sections).map(([kind, section]) => {
      const categoryTitle = kind === 'exemptions' ? '豁免類別' : '官方類別';
      const records = section.items.map(item => {
        const context = kind === 'assignments'
          ? [
            transition('官方類別', item.before.category, item.after.category),
            transition('效果', item.before.effect, item.after.effect),
            transition('強制模式', item.before.enforcement, item.after.enforcement)
          ].filter(Boolean)
          : kind === 'exemptions'
            ? [
              transition('豁免類別', item.before.exemptionCategory, item.after.exemptionCategory),
              transition('被豁免指派的官方類別', item.before.assignmentCategory, item.after.assignmentCategory),
              transition('到期日', item.before.expiresOn, item.after.expiresOn)
            ].filter(Boolean)
            : [transition('官方類別', item.before.category, item.after.category), ...item.changeTypes.map(changeType)].filter(Boolean);
        return `<li>${badge(item.change)} <b>${esc(item.name)}</b>${context.length ? ` — ${context.map(esc).join(' · ')}` : ''}${item.scopes.length ? `<small> · ${item.scopes.map(esc).join(t('、'))}</small>` : ''}</li>`;
      }).join('');
      return `<details data-overview-section="${kind}"><summary><b>${h(sectionNames[kind])}</b> · ${section.total} · ${changeCount(section.totals)}</summary>${groupList(categoryTitle, section.categories)}${kind === 'assignments' ? `${groupList('效果', section.effects)}${groupList('強制模式', section.enforcement)}` : ''}${kind === 'exemptions' ? groupList('被豁免指派的官方類別', section.assignmentCategories) : ''}${kind === 'initiatives' || kind === 'definitions' ? groupList('變更類型', section.changeTypes, changeType) : ''}<ul>${records || `<li>${h('沒有這類變更。')}</li>`}</ul>${section.omitted ? `<p class="muted">${h('另有 {n} 筆，摘要清單未展開；統計仍包含全部設定變更。', { n: section.omitted })}</p>` : ''}</details>`;
    }).join('');
    const impacts = result.analysis?.possibleImpact.map(item => `<p>${esc(item.text)} ${item.evidenceIds.map(id =>
      `<button type="button" data-section-ref="${esc(id.replace(/-summary$/, ''))}">${h(sectionNames[id.replace(/-summary$/, '')] || id)}</button>`).join(' ')}</p>`).join('');
    const interpretation = result.analysis ? `<h3>${h('整體 AI 解讀')}</h3><p>${esc(result.analysis.summary)}</p><h3>${h('可能影響')}</h3>${impacts || `<p>${h('目前沒有可確認的整體影響。')}</p>`}<h3>${h('待確認事項')}</h3>${result.analysis.questions.map(question => `<p>${esc(question)}</p>`).join('')}` : `<p>${h('沒有可提交 AI 的變更。')}</p>`;
    $('comparison-analysis').innerHTML = `<div class="notice">${h('AI 結果僅供參考，請核對下方比較統計與變更清單；不代表實際合規或生效版本。')}</div>${interpretation}<h3>${h('比較摘要')}</h3><p>${h('已彙整 {n} 筆設定變更；AI 僅解讀分類統計與代表項目。', { n: result.total })}</p>${sectionDetails}`;
  } catch (error) {
    if (state.diff === diff) $('comparison-analysis').textContent = t('AI 分析失敗。');
    throw error;
  } finally {
    state.comparisonBusy = false;
    $('analyze-comparison').disabled = !hasConfigurationChanges(state.diff);
  }
});
bind('comparison-analysis', 'click', e => {
  const sectionRef = e.target.closest('button[data-section-ref]');
  if (sectionRef) {
    const section = $('comparison-analysis').querySelector(`[data-overview-section="${sectionRef.dataset.sectionRef}"]`);
    if (section) { section.open = true; section.scrollIntoView({ block: 'center' }); }
    return;
  }
});
bind('diff-results', 'click', async e => {
  const button = e.target.closest('button[data-analyze]');
  if (!button || !state.diff) return;
  const target = button.parentElement.querySelector('[data-analysis-result]');
  const pair = { before: button.dataset.before, after: button.dataset.after, kind: button.dataset.kind, id: button.dataset.analyze, language: getLanguage() };
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  target.textContent = t('正在分析變更…');
  try {
    const result = await api('/api/analyze-change', pair);
    if (!target.isConnected) return;
    target.innerHTML = `<div class="notice">${h('AI 結果僅供參考，請核對下方證據；不代表實際合規或生效版本。')}</div><p class="muted">${h('分析的快照範圍：{scope}；其他範圍可能不同。', { scope: result.scope })}</p><h3>${h('變更摘要')}</h3><p>${esc(result.analysis.summary)}</p><h3>${h('可能影響')}</h3>${result.analysis.possibleImpact.map(i => `<p>${esc(i.text)} <small>(${esc(i.evidenceIds.join(', '))})</small></p>`).join('')}<h3>${h('待確認事項')}</h3>${result.analysis.questions.map(q => `<p>${esc(q)}</p>`).join('')}<details><summary>${h('分析證據')}</summary>${result.evidence.map(item => `<p><b>${esc(item.id)}</b> <code>${esc(item.path)}</code></p><div class="field-change"><pre>${h('基準')}${item.beforePresent ? '' : h('（無此欄位）')}\n${esc(JSON.stringify(item.before, null, 2))}</pre><pre>${h('目標')}${item.afterPresent ? '' : h('（無此欄位）')}\n${esc(JSON.stringify(item.after, null, 2))}</pre></div>`).join('')}</details>`;
  } catch (error) {
    target.textContent = t('AI 分析失敗。');
    throw error;
  } finally {
    button.disabled = false;
    button.removeAttribute('aria-busy');
  }
});
bind('export-diff', 'click', () => download(state.diff, state.diff.beforeId ? `policy-diff-${state.diff.beforeId}-${state.diff.afterId}.json` : `policy-diff-all-${state.diff.before.slice(0, 10)}-${state.diff.after.slice(0, 10)}.json`));
bind('export-workspace', 'click', () => {
  toast(t('完整工作區匯出已開始；檔案較大，請看瀏覽器的下載進度。'));
  window.location.assign('/api/export-workspace');
});
bind('notes-results', 'click', e => {
  const b = e.target.closest('button[data-note]');
  if (b) showResource(state.subjects[b.dataset.note].resource);
});
bind('close-resource', 'click', () => $('resource-dialog').close());
$('resource-dialog').addEventListener('close', () => { if ($('toasts').childElementCount) raiseToasts(); });
bind('note-form', 'submit', async () => {
  await api('/api/notes', { id: state.resource.id, status: $('note-status').value, owner: $('note-owner').value, dueDate: $('note-due').value, note: $('note-text').value });
  state.notes = await api('/api/notes'); delete requested['audit-results'];
  // The review status filter and its counts depend on the note just saved.
  delete requested['inventory-results']; await ensure();
  $('resource-dialog').close(); toast(t('審查紀錄已保存（未修改 Azure）。'), 'success');
});
translatePage();
updateToggles();
updateHeading();
loading('latest-changes', '載入中');
loading('latest-summary', '讀取版本清單');
refresh().catch(error => {
  $('latest-summary').innerHTML = $('latest-changes').innerHTML = `<div class="notice error">${h('載入失敗：{message}', { message: error.message })}</div>`;
  toast(error.message, 'error');
});

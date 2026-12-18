/* My Tasks: two lists, four quadrants each. Data lives in this browser (localStorage). */
{
const QUADS = [
  { id: 'ui', name: 'Urgent - Important', short: 'Do first', c: 'var(--ui)' },
  { id: 'un', name: 'Urgent - Not important', short: 'Do soon, keep it quick', c: 'var(--un)' },
  { id: 'ni', name: 'Not urgent - Important', short: 'Plan a time for it', c: 'var(--ni)' },
  { id: 'nn', name: 'Not urgent - Not important', short: 'Only if there is time', c: 'var(--nn)' }
];
const LISTS = { pro: 'Professional', per: 'Personal' };
const NOT_DONE = /\s*[–—-]+\s*not\s*done\.?\s*$/i;
const KEY = 'mytasks.v1', UIKEY = 'mytasks.ui.v1';
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const pad = n => String(n).padStart(2, '0');
const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const asDate = s => new Date(s.length === 10 ? s + 'T00:00:00' : s);
const fmt = (s, year) => asDate(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(year || asDate(s).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });

/* ---------- storage (swapped for cloud sync in phase 2) ---------- */
const Store = {
  load() { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } },
  save(tasks) { try { localStorage.setItem(KEY, JSON.stringify({ v: 1, tasks })); return true; } catch { return false; } }
};
let ui = {}; try { ui = JSON.parse(localStorage.getItem(UIKEY)) || {}; } catch {}
const saveUi = () => { try { localStorage.setItem(UIKEY, JSON.stringify(ui)); } catch {} };

let saved = Store.load();
let tasks = saved?.tasks ? normalize(saved.tasks) : null;
if (!tasks && Array.isArray(window.SEED_TASKS)) tasks = normalize(window.SEED_TASKS);
let list = ui.list || 'pro';
const openDone = new Set(ui.openDone || []);
let query = '';

function normalize(arr) {
  const base = Date.now();
  return arr.map(t => (t.done && !t.dropped && NOT_DONE.test(t.title || '')) ? { ...t, title: t.title.replace(NOT_DONE, ''), dropped: true } : t).map((t, i) => ({
    id: t.id || uid(), title: String(t.title || '').trim(), list: t.list === 'per' ? 'per' : 'pro',
    quad: QUADS.some(q => q.id === t.quad) ? t.quad : 'ui', created: t.created || new Date().toISOString(),
    due: t.due || null, done: !!t.done || !!t.dropped, dropped: !!t.dropped, note: String(t.note || '').trim(), doneAt: t.doneAt || null, order: t.order ?? base + i
  })).filter(t => t.title);
}
const hooks = { afterCommit: null, syncClick: null };
function commit() {
  if (!Store.save(tasks)) toast('Could not save. Storage may be full or blocked.');
  render();
  try { hooks.afterCommit?.(tasks); } catch (e) { console.error(e); }
}
let syncState = { on: false, label: '' };

/* ---------- rendering ---------- */
function dueChip(t) {
  if (!t.due || t.done) return t.due ? `<span>Due ${fmt(t.due)}</span>` : '';
  const days = Math.round((asDate(t.due) - asDate(localDay())) / 864e5);
  const label = days < 0 ? `Overdue · ${fmt(t.due)}` : days === 0 ? 'Due today' : days === 1 ? 'Due tomorrow' : `Due ${fmt(t.due)}`;
  return `<span class="chip ${days < 0 ? 'late' : days <= 1 ? 'soon' : ''}">${label}</span>`;
}
function hl(s) {
  const e = esc(s);
  if (!query) return e;
  const q = esc(query).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return e.replace(new RegExp(q, 'gi'), m => `<mark>${m}</mark>`);
}
function item(t, c) {
  const meta = [t.dropped ? '<span class="chip drop">Not done</span>' : '', `<span>Added ${fmt(t.created)}</span>`, dueChip(t),
    t.done && t.doneAt ? `<span>${t.dropped ? 'Dropped' : 'Done'} ${fmt(t.doneAt)}</span>` : ''].filter(Boolean).join('');
  const mark = t.dropped ? '<path d="M7 7l10 10M17 7 7 17"/>' : '<path d="m5 12.5 4.5 4.5L19 7.5"/>';
  return `<li class="task ${t.done ? 'done' : ''} ${t.dropped ? 'dropped' : ''}" style="--c:${c}">
    <button class="chk" data-act="toggle" data-id="${t.id}" aria-label="${t.done ? 'Reopen' : 'Mark done'}: ${esc(t.title)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">${mark}</svg></button>
    <button class="body" data-act="edit" data-id="${t.id}"><span class="title">${hl(t.title)}</span>${t.note ? `<span class="cmt">${hl(t.note)}</span>` : ''}<span class="meta">${meta}</span></button>
    ${!t.done && !query ? `<span class="grip" data-id="${t.id}" aria-label="Drag to reorder" title="Drag to reorder"><svg viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg></span>` : ''}
  </li>`;
}
function render() {
  $('today').textContent = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) + (syncState.on ? ' · Synced' : syncState.error ? ' · Sync not working' : '');
  for (const l of Object.keys(LISTS)) {
    $('tab-' + l).setAttribute('aria-selected', l === list);
    $('n-' + l).textContent = tasks ? tasks.filter(t => t.list === l && !t.done).length : '';
  }
  $('fab').hidden = !tasks;
  if (!tasks) {
    $('view').innerHTML = `<section class="welcome">
      <h2>Welcome</h2>
      <p>Bring in your tasks from your Word files, or start with empty lists. Files named Personal or Professional go to that list.</p>
      <div class="actions"><button class="primary" id="wSync">Sign in to sync</button><button class="primary" id="wImport">Import from Word</button><button class="ghost" id="wRestore">Restore a backup</button><button class="ghost" id="wFresh">Start empty</button></div>
    </section>`;
    $('wImport').onclick = () => $('fileDocx').click();
    $('wSync').onclick = () => hooks.syncClick ? hooks.syncClick() : toast('Sync is still loading. Check your internet and try again.');
    $('wSync').hidden = !!syncState.signedIn;
    $('wRestore').onclick = () => $('fileJson').click();
    $('wFresh').onclick = () => { tasks = []; commit(); };
    return;
  }
  const q = query.toLowerCase();
  const mine = tasks.filter(t => t.list === list && (!q || (t.title + ' ' + (t.note || '')).toLowerCase().includes(q)));
  const listEmpty = !tasks.some(t => t.list === list);
  $('view').innerHTML = (listEmpty && !q ? `<section class="welcome" style="margin-top:0;margin-bottom:14px"><h2>Your ${LISTS[list]} list is empty</h2><p>Import your ${LISTS[list]} Word file, or add tasks with the button below.</p><div class="actions"><button class="primary" data-act="import">Import ${LISTS[list]} from Word</button></div></section>` : '') + `<div class="grid">${QUADS.map(Q => {
    const act = mine.filter(t => t.quad === Q.id && !t.done).sort((a, b) => a.order - b.order);
    const done = mine.filter(t => t.quad === Q.id && t.done).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || '') || b.order - a.order);
    const key = list + Q.id, open = openDone.has(key) || (q && done.length);
    return `<section class="quad" style="--c:${Q.c}">
      <div class="qh"><span class="dot"></span><h2>${Q.name}<small>${act.length} open · ${Q.short}</small></h2>
        <button class="qadd" data-act="add" data-quad="${Q.id}" aria-label="Add a task to ${Q.name}"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></button></div>
      ${act.length ? `<ul>${act.map(t => item(t, Q.c)).join('')}</ul>` : `<div class="empty">${q ? 'No matches.' : 'Nothing here.'}</div>`}
      ${done.length ? `<button class="more" data-act="more" data-key="${key}" aria-expanded="${!!open}">Completed (${done.length})<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="m6 9 6 6 6-6"/></svg></button>
        ${open ? `<ul class="donelist">${done.map(t => item(t, Q.c)).join('')}</ul>` : ''}` : ''}
    </section>`;
  }).join('')}</div>`;
}

/* ---------- toast with undo ---------- */
let undoFn = null, toastTimer;
function toast(msg, undo) {
  $('toastMsg').textContent = msg;
  undoFn = undo || null;
  $('toastUndo').hidden = !undo;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').classList.remove('show'); undoFn = null; }, undo ? 5000 : 7000);
}
$('toastUndo').onclick = () => { if (undoFn) undoFn(); $('toast').classList.remove('show'); undoFn = null; };
const snapshot = () => JSON.parse(JSON.stringify(tasks));
const restoreTo = snap => () => { tasks = snap; commit(); };

/* ---------- task actions ---------- */
$('view').addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const t = tasks?.find(x => x.id === b.dataset.id);
  if (b.dataset.act === 'toggle' && t) {
    const snap = snapshot();
    t.done = !t.done; t.dropped = false; t.doneAt = t.done ? new Date().toISOString() : null;
    commit();
    toast(t.done ? 'Marked done' : 'Reopened', restoreTo(snap));
  } else if (b.dataset.act === 'edit' && t) openEdit(t);
  else if (b.dataset.act === 'add') openEdit(null, b.dataset.quad);
  else if (b.dataset.act === 'import') { forcedList = list; $('fileDocx').click(); }
  else if (b.dataset.act === 'more') {
    const k = b.dataset.key;
    openDone.has(k) ? openDone.delete(k) : openDone.add(k);
    ui.openDone = [...openDone]; saveUi(); render();
  }
});

/* ---------- drag to reorder open tasks ---------- */
let drag = null;
$('view').addEventListener('pointerdown', e => {
  const g = e.target.closest('.grip'); if (!g) return;
  e.preventDefault();
  const li = g.closest('li'), ul = li.parentElement, items = [...ul.children];
  const z = parseFloat(document.documentElement.style.zoom) || 1;
  drag = { li, ul, items, from: items.indexOf(li), to: items.indexOf(li), y0: e.clientY, z,
    rects: items.map(x => x.getBoundingClientRect()), h: li.getBoundingClientRect().height, id: e.pointerId };
  li.classList.add('dragging');
  g.setPointerCapture(e.pointerId);
});
$('view').addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const dy = e.clientY - drag.y0, { rects, from, items, z } = drag;
  const mid = rects[from].top + rects[from].height / 2 + dy;
  let to = from;
  rects.forEach((r, i) => { if (i < from && mid < r.top + r.height / 2) to = Math.min(to, i); if (i > from && mid > r.top + r.height / 2) to = i; });
  drag.to = to;
  items.forEach((x, i) => {
    if (i === from) return;
    const shift = from < to && i > from && i <= to ? -drag.h : from > to && i < from && i >= to ? drag.h : 0;
    x.style.transform = shift ? `translateY(${shift / z}px)` : '';
  });
  drag.li.style.transform = `translateY(${dy / z}px)`;
  if (e.clientY < 90) scrollBy(0, -12); else if (e.clientY > innerHeight - 90) scrollBy(0, 12);
});
function endDrag() {
  if (!drag) return;
  const { items, from, to } = drag;
  items.forEach(x => { x.style.transform = ''; x.classList.remove('dragging'); });
  drag = null;
  if (from === to) return;
  const ids = items.map(x => x.querySelector('.grip').dataset.id);
  ids.splice(to, 0, ids.splice(from, 1)[0]);
  const snap = snapshot(), byId = new Map(tasks.map(t => [t.id, t]));
  const orders = ids.map(id => byId.get(id).order).sort((a, b) => a - b);
  ids.forEach((id, i) => { byId.get(id).order = orders[i] + (i && orders[i] <= orders[i - 1] ? i : 0); });
  ids.forEach((id, i) => { if (i && byId.get(id).order <= byId.get(ids[i - 1]).order) byId.get(id).order = byId.get(ids[i - 1]).order + 1; });
  commit(); toast('Order changed', restoreTo(snap));
}
$('view').addEventListener('pointerup', endDrag);
$('view').addEventListener('pointercancel', endDrag);

/* ---------- edit sheet ---------- */
let editing = null, fList = 'pro', fQuad = 'ui', fStatus = 'open', forcedList = null;
$('fQuad').innerHTML = QUADS.map(Q => `<button type="button" data-v="${Q.id}" style="--c:${Q.c}"><span class="dot"></span>${Q.name}</button>`).join('');
function paintPickers() {
  for (const b of $('fList').children) b.setAttribute('aria-pressed', b.dataset.v === fList);
  for (const b of $('fQuad').children) b.setAttribute('aria-pressed', b.dataset.v === fQuad);
  for (const b of $('fStatus').children) b.setAttribute('aria-pressed', b.dataset.v === fStatus);
}
$('fStatus').onclick = e => { const b = e.target.closest('button'); if (b) { fStatus = b.dataset.v; paintPickers(); } };
$('fList').onclick = e => { const b = e.target.closest('button'); if (b) { fList = b.dataset.v; paintPickers(); } };
$('fQuad').onclick = e => { const b = e.target.closest('button'); if (b) { fQuad = b.dataset.v; paintPickers(); } };
$('clearDue').onclick = () => { $('fDue').value = ''; };
function openEdit(t, quad) {
  editing = t;
  $('editTitle').textContent = t ? 'Edit task' : 'New task';
  $('fTitle').value = t ? t.title : '';
  $('fDue').value = t?.due || '';
  $('fNote').value = t?.note || '';
  fStatus = !t || !t.done ? 'open' : t.dropped ? 'dropped' : 'done';
  fList = t ? t.list : list; fQuad = t ? t.quad : quad || 'ui';
  $('delBtn').hidden = !t;
  $('saveBtn').textContent = t ? 'Save' : 'Add task';
  $('fInfo').textContent = t ? `Added ${fmt(t.created, true)}${t.done && t.doneAt ? ` · ${t.dropped ? 'Dropped' : 'Done'} ${fmt(t.doneAt, true)}` : ''}` : `Will be saved with today's date, ${fmt(localDay(), true)}.`;
  paintPickers();
  openSheet('editScrim');
  setTimeout(() => $('fTitle').focus(), 60);
}
$('fTitle').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('editForm').requestSubmit(); } });
$('editForm').addEventListener('submit', e => {
  e.preventDefault();
  const title = $('fTitle').value.replace(/\s+/g, ' ').trim();
  if (!title) return $('fTitle').focus();
  const snap = snapshot();
  if (editing) editing = tasks.find(t => t.id === editing.id) || null;
  if (editing) {
    const moved = editing.list !== fList || editing.quad !== fQuad;
    const was = !editing.done ? 'open' : editing.dropped ? 'dropped' : 'done';
    Object.assign(editing, { title, list: fList, quad: fQuad, due: $('fDue').value || null, note: $('fNote').value.trim() });
    if (was !== fStatus) Object.assign(editing, { done: fStatus !== 'open', dropped: fStatus === 'dropped', doneAt: fStatus === 'open' ? null : new Date().toISOString() });
    if (moved) editing.order = Date.now();
    closeSheet('editScrim'); commit();
    toast(moved ? `Moved to ${LISTS[fList]} · ${QUADS.find(q => q.id === fQuad).name}` : 'Saved', restoreTo(snap));
  } else {
    tasks.push({ id: uid(), title, list: fList, quad: fQuad, created: new Date().toISOString(), due: $('fDue').value || null, note: $('fNote').value.trim(),
      done: fStatus !== 'open', dropped: fStatus === 'dropped', doneAt: fStatus === 'open' ? null : new Date().toISOString(), order: Date.now() });
    closeSheet('editScrim');
    if (fList !== list) { list = fList; ui.list = list; saveUi(); }
    commit(); toast('Task added', restoreTo(snap));
  }
});
$('delBtn').onclick = () => {
  const snap = snapshot();
  tasks = tasks.filter(t => t.id !== editing.id);
  closeSheet('editScrim'); commit(); toast('Task deleted', restoreTo(snap));
};

/* ---------- sheets ---------- */
function openSheet(id) { $(id).classList.add('open'); }
function closeSheet(id) { $(id).classList.remove('open'); }
for (const s of document.querySelectorAll('.scrim')) s.addEventListener('click', e => { if (e.target === s) closeSheet(s.id); });
addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelectorAll('.scrim.open').forEach(s => closeSheet(s.id)); });

/* ---------- header ---------- */
document.querySelector('.tabs').onclick = e => {
  const b = e.target.closest('.tab'); if (!b) return;
  list = b.dataset.list; ui.list = list; saveUi(); render(); scrollTo({ top: 0 });
};
$('fab').onclick = () => openEdit(null);
$('menuBtn').onclick = () => { $('mExportSub').textContent = `${LISTS[list]}.docx`; openSheet('menuScrim'); };
$('searchBtn').onclick = () => {
  const box = $('searchBox'); box.classList.toggle('open');
  if (box.classList.contains('open')) $('q').focus(); else { query = ''; $('q').value = ''; render(); }
};
$('q').addEventListener('input', e => { query = e.target.value.trim(); render(); });

/* ---------- files ---------- */
function download(name, data, type) {
  try {
    const url = URL.createObjectURL(new Blob([data], { type }));
    const a = document.createElement('a'); a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return true;
  } catch { toast('Downloads are blocked here.'); return false; }
}
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const exportList = l => download(`${LISTS[l]}.docx`, Docx.exportDocx(tasks.filter(t => t.list === l)), DOCX);
$('mExport').onclick = () => { closeSheet('menuScrim'); exportList(list) && toast(`Exported ${LISTS[list]}.docx`); };
$('mExportBoth').onclick = () => { closeSheet('menuScrim'); exportList('pro'); setTimeout(() => exportList('per') && toast('Exported both lists'), 600); };
$('mBackup').onclick = () => {
  closeSheet('menuScrim');
  download(`my-tasks-backup-${localDay()}.json`, JSON.stringify({ app: 'my-tasks', v: 1, saved: new Date().toISOString(), tasks }, null, 1), 'application/json') && toast('Backup saved');
};
$('mRestore').onclick = () => { closeSheet('menuScrim'); $('fileJson').click(); };
$('mImport').onclick = () => { closeSheet('menuScrim'); $('fileDocx').click(); };
$('mClear').onclick = () => {
  closeSheet('menuScrim');
  const snap = snapshot(), n = tasks.filter(t => t.list === list && t.done).length;
  if (!n) return toast('No completed tasks in this list');
  tasks = tasks.filter(t => !(t.list === list && t.done)); commit();
  toast(`Removed ${n} completed`, restoreTo(snap));
};
$('fileJson').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    const arr = Array.isArray(data) ? data : data.tasks;
    if (!Array.isArray(arr)) throw 0;
    const snap = tasks ? snapshot() : null;
    tasks = normalize(arr); commit();
    toast(`Restored ${tasks.length} tasks`, snap ? restoreTo(snap) : null);
  } catch { toast('That file is not a My Tasks backup'); }
};
let pending = [];
$('fileDocx').onchange = async e => {
  const files = [...e.target.files]; e.target.value = '';
  for (const f of files) {
    const n = f.name.toLowerCase();
    const l = forcedList || (n.includes('profession') ? 'pro' : n.includes('personal') ? 'per' : null);
    if (l) await importFile(f, l); else pending.push(f);
  }
  forcedList = null;
  nextPending();
};
function nextPending() {
  if (!pending.length) return;
  $('pickNote').textContent = pending[0].name;
  openSheet('pickScrim');
}
document.querySelector('#pickScrim .actions').onclick = async e => {
  const b = e.target.closest('button'); if (!b) return;
  closeSheet('pickScrim'); await importFile(pending.shift(), b.dataset.v); nextPending();
};
async function importFile(f, l) {
  try {
    const found = await Docx.importDocx(await f.arrayBuffer(), l);
    const snap = tasks ? snapshot() : null;
    tasks = tasks || [];
    const have = new Set(tasks.filter(t => t.list === l).map(t => t.title.toLowerCase()));
    const fresh = normalize(found.filter(t => !have.has(t.title.toLowerCase())));
    tasks.push(...fresh);
    list = l; ui.list = l; saveUi(); commit();
    toast(`Imported ${fresh.length} tasks into ${LISTS[l]}${found.length > fresh.length ? ` (${found.length - fresh.length} already there)` : ''}`, snap ? restoreTo(snap) : null);
  } catch (err) { toast(`Could not read ${f.name}: ${err.message || err}`); }
}

/* ---------- install ---------- */
let installEvt = null;
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('installBtn').hidden = false; });
addEventListener('appinstalled', () => { installEvt = null; $('installBtn').hidden = true; toast('Installed. Open My Tasks from your home screen.'); });
async function install() {
  closeSheet('menuScrim');
  if (installEvt) { installEvt.prompt(); await installEvt.userChoice.catch(() => {}); installEvt = null; $('installBtn').hidden = true; return; }
  if (standalone()) return toast('My Tasks is already installed');
  const inApp = /FBAN|FBAV|Instagram|WhatsApp|; wv\)|GSA\//.test(navigator.userAgent);
  toast(inApp ? 'Open this link in Chrome first, then install from there.' : 'In Chrome: tap the ⋮ menu, then "Add to home screen", then "Install".');
}
$('installBtn').onclick = install;
$('mInstall').onclick = install;
if (standalone()) $('mInstall').hidden = true;

/* ---------- sync bridge (sync.js) ---------- */
$('mSync').onclick = () => { closeSheet('menuScrim'); hooks.syncClick ? hooks.syncClick() : toast('Sync is still loading. Check your internet and try again.'); };
window.App = {
  hooks, toast,
  get tasks() { return tasks; },
  replace(arr) { tasks = normalize(arr); Store.save(tasks); render(); },
  setSync(s) {
    syncState = s;
    $('mSyncTitle').textContent = s.signedIn ? 'Sign out of sync' : 'Sync with phone and laptop';
    $('mSyncSub').textContent = s.label;
    $('storeNote').textContent = s.on ? 'Tasks sync to your Google account and also stay on this device.' : 'Tasks are saved on this device. Save a backup now and then.';
    render();
  }
};

/* ---------- start ---------- */
if (tasks && !saved) Store.save(tasks);
render();
setInterval(() => { if (!document.querySelector('.scrim.open')) render(); }, 60000);
$('storeNote').textContent = 'Tasks are saved on this device. Save a backup now and then.';
try { navigator.storage?.persist?.(); } catch {}
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}

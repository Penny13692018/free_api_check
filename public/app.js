const $ = (sel, root = document) => root.querySelector(sel);

let state = null;
let initialized = false;
let expanded = new Set();
let lastSig = '';
let editingId = null;
let deleteArmed = false;
let toastTimer = null;

const UNCONFIRMED = '不可用（未確認）';
const CONFIRMED = '不可用（已確認）';
const RECOVERING = '恢復中（指紋測試）';

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    if (location.pathname !== '/login') {
      location.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`;
    }
    throw new Error(data.error || '請先登入');
  }
  if (!res.ok) throw new Error(data.error || '操作失敗');
  return data;
}

const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const coinChar = (name) => Array.from(String(name || '').trim())[0] || '站';

function coinClass(status) {
  if (status === '可用') return 'c-green';
  if (status === RECOVERING) return 'c-amber';
  if (status === '未檢查') return 'c-grey';
  return 'c-red';
}

function sublineFor(site) {
  if (site.paused) return site.checkedAtLabel ? `已暫停 · 上次檢查 ${site.checkedAtLabel}` : '已暫停';
  const s = site.status;
  if (s === '可用') {
    const n = (site.models || []).filter((m) => m.status === '可用').length;
    return `可用 · ${n} 個模型 · ${site.checkedAtLabel || '—'}`;
  }
  if (s === UNCONFIRMED) {
    return `不可用（未確認）· ${site.downSince || '—'} 起 · ${site.failureCount} 次失敗`;
  }
  if (s === CONFIRMED) return `不可用（已確認）· ${site.ackedAt || '—'} 確認`;
  if (s === RECOVERING) return `恢復中（指紋測試）· ${site.checkedAtLabel || '—'}`;
  return `未檢查 · 下次 ${state.nextCheckLabel || '—'}`;
}

function modelsHtml(site) {
  const models = site.models || [];
  if (!models.length) {
    const msg = site.lastReason ? `上次結果：${site.lastReason}` : '還沒有量測資料';
    return `<div class="m empty-models"><span class="m-name">${esc(msg)}</span></div>`;
  }
  const allDown = models.every((m) => m.status === '不可用');
  const reasons = [...new Set(models.map((m) => m.reason || '').filter(Boolean))];
  const sharedReason = allDown && reasons.length === 1 ? reasons[0] : null;

  const fpNote = site.fingerprint
    ? `<div class="fp-note"><span class="chip">指紋</span>${esc(site.fingerprint.at)} 指紋測試 · ${site.fingerprint.passed}/${site.fingerprint.total} 通過${site.fingerprint.dubias ? ' · dubias 深度驗證' : ''}</div>`
    : '';
  const shared = sharedReason ? `<p class="m-note">${esc(sharedReason)}</p>` : '';

  const rows = models
    .map((m) => {
      const cls = m.status === '可用' ? 'g' : m.status === '不可用' ? 'r' : 'n';
      let label = m.status;
      if (m.status === '可用' && m.latencyMs > 0) label = `可用 · ${(m.latencyMs / 1000).toFixed(2)}s`;
      const verified = m.fingerprint && m.status === '可用';
      const reasonLine =
        m.status === '不可用' && m.reason && m.reason !== sharedReason
          ? `<p class="m-reason">${esc(m.reason)}</p>`
          : '';
      let dubiasLine = '';
      if (m.dubias) {
        const d = m.dubias;
        if (d.error) {
          dubiasLine = `<p class="m-dubias err">dubias：${esc(d.error)}</p>`;
        } else if (d.prediction) {
          const prob = d.probability != null ? ` · 信心 ${(d.probability * 100).toFixed(0)}%` : '';
          dubiasLine = `<p class="m-dubias">dubias：${esc(d.prediction)}${prob}</p>`;
        }
      }
      return `<div class="m">
        <div class="m-head">
          <span class="m-name">${esc(m.id)}</span>${verified ? '<span class="chip">指紋</span>' : ''}
          <span class="m-state ${cls}">${esc(label)}</span>
        </div>${reasonLine}${dubiasLine}
      </div>`;
    })
    .join('');

  return `${fpNote}${shared}${rows}`;
}

function monitoringButton(site) {
  if (state.demo) return '';
  return `<button type="button" class="linkbtn" data-act="monitoring" data-id="${esc(site.id)}" data-paused="${!site.paused}">${site.paused ? '啟用' : '暫停'}</button>`;
}

function itemHtml(site) {
  const open = expanded.has(site.id);
  return `<div class="site">
    <button type="button" class="item" data-act="toggle" data-id="${esc(site.id)}" aria-expanded="${open}">
      <span class="coin ${coinClass(site.paused ? '未檢查' : site.status)}${open ? ' ring' : ''}" aria-hidden="true">${esc(coinChar(site.name))}</span>
      <span class="who"><b>${esc(site.name)}</b><span>${esc(sublineFor(site))}</span></span>
      <svg class="chev" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
    ${
      open
        ? `<div class="models">
      ${modelsHtml(site)}
      <div class="actions">
        <button type="button" class="linkbtn" data-act="edit" data-id="${esc(site.id)}">編輯</button>
        ${site.paused ? '' : '<button type="button" class="linkbtn" data-act="check">立即檢查</button>'}
        ${monitoringButton(site)}
        <button type="button" class="linkbtn danger-text" data-act="delete" data-id="${esc(site.id)}">刪除</button>
      </div>
    </div>`
        : ''
    }
  </div>`;
}

function renderSubline(sites) {
  const sub = $('#subline');
  if (state.demo) {
    sub.innerHTML = `<span class="mono">${sites.length}</span> 個站台 · <span class="mono">${esc(state.lastCheckLabel || '—')}</span> 檢查 · 下次 <span class="mono">${esc(state.nextCheckLabel || '—')}</span>`;
    return;
  }
  if (!sites.length) {
    sub.textContent = '還沒有站台';
    return;
  }
  const parts = [`<span class="mono">${sites.length}</span> 個站台`];
  parts.push(state.lastCheckLabel ? `<span class="mono">${esc(state.lastCheckLabel)}</span> 檢查` : '尚未檢查');
  if (state.nextCheckLabel) parts.push(`下次 <span class="mono">${esc(state.nextCheckLabel)}</span>`);
  if (state.checking) parts.push('檢查中…');
  sub.innerHTML = parts.join(' · ');
}

function render() {
  if (!state) return;
  const sites = state.sites || [];
  const unacked = sites.filter((s) => !s.paused && s.status === UNCONFIRMED);
  const confirmed = sites.filter((s) => !s.paused && s.status === CONFIRMED);
  const others = sites
    .filter((s) => s.paused || (s.status !== UNCONFIRMED && s.status !== CONFIRMED))
    .sort((a, b) => {
      const rank = { 可用: 0, [RECOVERING]: 1, 未檢查: 2 };
      const d = (rank[a.status] ?? 3) - (rank[b.status] ?? 3);
      return d !== 0 ? d : a.name.localeCompare(b.name, 'zh-Hant');
    });

  renderSubline(sites);

  let html = '';
  const notices = state.announcements || [];
  if (notices.length) {
    html += notices.map((a) => `<div class="notice" role="status"><span class="notice-mark" aria-hidden="true"></span>${esc(a.text)}</div>`).join('');
  }

  if (unacked.length || confirmed.length) {
    html += '<div class="glabel">需要處理</div>';
    if (unacked.length) {
      html += `<div class="cards">${unacked
        .map(
          (s) => `<section class="card" aria-label="${esc(s.name)} 不可用">
        <div class="top">
          <span class="coin ${coinClass(s.status)}" aria-hidden="true">${esc(coinChar(s.name))}</span>
          <span class="who"><b>${esc(s.name)}</b><span>${esc(sublineFor(s))}</span></span>
        </div>
        <button type="button" class="btn" data-act="ack" data-id="${esc(s.id)}">確認不可用</button>
        ${monitoringButton(s)}
      </section>`,
        )
        .join('')}</div>`;
    }
    if (confirmed.length) {
      html += `<div class="list after-card">${confirmed.map(itemHtml).join('')}</div>`;
    }
  }

  if (others.length) {
    html += '<div class="glabel">站台</div>';
    html += `<div class="list">${others.map(itemHtml).join('')}</div>`;
  }

  if (!sites.length && !state.demo) {
    html += `<section class="empty">
      <h2>還沒有站台</h2>
      <p>新增一個公益站，填入 Base URL、API 格式與 API Key。支援 OpenAI Compatible、OpenAI Responses、Anthropic Messages。</p>
      <button type="button" class="btn dark" data-act="add">新增第一個站台</button>
      <button type="button" class="linkbtn" data-act="demo-on">先看示範資料</button>
    </section>`;
  }

  $('#main').innerHTML = html;

  const footer = $('#footer');
  const authLink = state.authEnabled
    ? '<span class="sep" aria-hidden="true">·</span><button type="button" class="linkbtn" id="logoutBtn">登出</button>'
    : '';
  footer.innerHTML = `${state.demo ? '<span>示範資料</span><span class="sep" aria-hidden="true">·</span>' : ''}<a class="linkbtn" href="/help.html">說明</a><span class="sep" aria-hidden="true">·</span><button type="button" class="linkbtn" id="settingsBtn">設定</button>${authLink}`;
}

function applyState(next) {
  state = next;
  const ids = new Set((next.sites || []).map((s) => s.id));
  for (const id of [...expanded]) if (!ids.has(id)) expanded.delete(id);
  if (!initialized) {
    initialized = true;
    const first = next.demo
      ? (next.sites || []).find((s) => s.status === '可用')
      : (next.sites || []).find((s) => s.status === '可用') || (next.sites || [])[0];
    if (first) expanded.add(first.id);
  }
  render();
}

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

async function refresh(force = false) {
  try {
    const next = await api('/api/state');
    const sig = JSON.stringify(next);
    if (force || sig !== lastSig) {
      lastSig = sig;
      applyState(next);
    }
  } catch {
    // Server not reachable; keep the last board on screen.
  }
}

/* ---------- site dialog ---------- */

const siteDialog = $('#siteDialog');
const settingsDialog = $('#settingsDialog');

function openSiteDialog(mode, id) {
  editingId = mode === 'edit' ? id : null;
  deleteArmed = false;
  const site = editingId ? (state.sites || []).find((s) => s.id === id) : null;
  $('#siteDialogTitle').textContent = mode === 'edit' ? '編輯站台' : '新增站台';
  $('#f-name').value = site?.name || '';
  $('#f-url').value = site?.baseUrl || '';
  $('#f-format').value = site?.format || 'openai-compatible';
  $('#f-key').value = '';
  $('#f-key').placeholder = site?.hasKey ? '已儲存，留空不改' : '貼上 API Key（可留空）';
  $('#f-models').value = (site?.modelsConfig || []).join(', ');
  $('#f-dubias').checked = site?.dubiasEnabled !== false;
  $('#f-idle').value = Math.round((site?.streamIdleMs || 15000) / 1000);
  $('#f-error').textContent = '';
  const del = $('#siteDelete');
  del.hidden = mode !== 'edit';
  del.textContent = '刪除站台';
  siteDialog.showModal();
  if (mode === 'add') $('#f-name').focus();
  else $('#f-url').focus();
}

$('#addBtn').addEventListener('click', () => openSiteDialog('add'));
$('#siteCancel').addEventListener('click', () => siteDialog.close());

$('#siteForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = $('#f-error');
  errEl.textContent = '';
  const body = {
    name: $('#f-name').value.trim(),
    baseUrl: $('#f-url').value.trim(),
    format: $('#f-format').value,
    apiKey: $('#f-key').value.trim(),
    models: $('#f-models').value,
    dubiasEnabled: $('#f-dubias').checked,
    streamIdleMs: Math.round((Number($('#f-idle').value) || 15) * 1000),
  };
  if (!body.name) {
    errEl.textContent = '請填寫站台名稱';
    return;
  }
  if (!/^https?:\/\//i.test(body.baseUrl)) {
    errEl.textContent = 'Base URL 需以 http:// 或 https:// 開頭';
    return;
  }
  const btn = $('#siteSave');
  btn.disabled = true;
  try {
    state = editingId
      ? await api(`/api/sites/${encodeURIComponent(editingId)}`, { method: 'PUT', body })
      : await api('/api/sites', { method: 'POST', body });
    lastSig = JSON.stringify(state);
    siteDialog.close();
    applyState(state);
    toast(editingId ? '已更新，開始檢查' : '已新增，開始檢查');
  } catch (err) {
    errEl.textContent = err.message || '儲存失敗';
  } finally {
    btn.disabled = false;
  }
});

$('#siteDelete').addEventListener('click', async () => {
  const btn = $('#siteDelete');
  if (!editingId) return;
  if (!deleteArmed) {
    deleteArmed = true;
    btn.textContent = '確認刪除？再按一次';
    return;
  }
  try {
    state = await api(`/api/sites/${encodeURIComponent(editingId)}`, { method: 'DELETE' });
    lastSig = JSON.stringify(state);
    siteDialog.close();
    applyState(state);
    toast('已刪除');
  } catch (err) {
    $('#f-error').textContent = err.message || '刪除失敗';
  }
});

/* ---------- settings dialog ---------- */

document.addEventListener('click', async (e) => {
  if (e.target && e.target.id === 'settingsBtn') openSettings();
  if (e.target && e.target.id === 'logoutBtn') {
    try {
      await api('/api/logout', { method: 'POST', body: {} });
    } catch {
      // Cookie may already be gone; go to login page anyway.
    }
    location.href = '/login';
  }
});

function openSettings() {
  $('#s-token').value = '';
  $('#s-token').placeholder = state.settings?.hasTelegramToken ? '已儲存，留空不改' : '貼上 Bot Token';
  $('#s-chat').value = state.settings?.telegramChatId || '';
  $('#s-error').textContent = '';
  $('#s-clear').hidden = !state.settings?.hasTelegramToken;
  $('#s-demo').textContent = state.demo ? '結束示範資料' : '載入示範資料';
  settingsDialog.showModal();
}

$('#sCancel').addEventListener('click', () => settingsDialog.close());

$('#settingsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = { telegramChatId: $('#s-chat').value.trim() };
  const tok = $('#s-token').value.trim();
  if (tok) body.telegramToken = tok;
  try {
    state = await api('/api/settings', { method: 'POST', body });
    lastSig = JSON.stringify(state);
    settingsDialog.close();
    applyState(state);
    toast('已儲存');
  } catch (err) {
    $('#s-error').textContent = err.message || '儲存失敗';
  }
});

$('#s-clear').addEventListener('click', async () => {
  try {
    state = await api('/api/settings', { method: 'POST', body: { clearTelegramToken: true } });
    lastSig = JSON.stringify(state);
    state = await api('/api/state');
    lastSig = JSON.stringify(state);
    $('#s-token').placeholder = '貼上 Bot Token';
    $('#s-clear').hidden = true;
    toast('已清除 Bot Token');
  } catch (err) {
    $('#s-error').textContent = err.message || '操作失敗';
  }
});

$('#s-check').addEventListener('click', async () => {
  settingsDialog.close();
  if (state.demo) {
    toast('示範資料不會連網檢查');
    return;
  }
  try {
    await api('/api/check', { method: 'POST' });
    toast('正在檢查啟用中的站台…');
    setTimeout(() => refresh(), 800);
  } catch (err) {
    toast(err.message || '無法開始檢查');
  }
});

$('#s-demo').addEventListener('click', async () => {
  try {
    state = await api('/api/demo', { method: 'POST', body: { on: !state.demo } });
    lastSig = JSON.stringify(state);
    initialized = false;
    expanded = new Set();
    settingsDialog.close();
    applyState(state);
  } catch (err) {
    $('#s-error').textContent = err.message || '操作失敗';
  }
});

for (const d of [siteDialog, settingsDialog]) {
  d.addEventListener('click', (e) => {
    if (e.target === d) d.close();
  });
}

/* ---------- main list actions ---------- */

$('#main').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const act = btn.dataset.act;
  const id = btn.dataset.id;

  if (act === 'toggle') {
    if (expanded.has(id)) expanded.delete(id);
    else expanded.add(id);
    render();
    return;
  }
  if (act === 'add' || act === 'demo-on') {
    if (act === 'add') {
      openSiteDialog('add');
    } else {
      try {
        state = await api('/api/demo', { method: 'POST', body: { on: true } });
        lastSig = JSON.stringify(state);
        initialized = false;
        expanded = new Set();
        applyState(state);
      } catch (err) {
        toast(err.message || '操作失敗');
      }
    }
    return;
  }
  if (act === 'ack') {
    btn.disabled = true;
    try {
      state = await api(`/api/sites/${encodeURIComponent(id)}/ack`, { method: 'POST' });
      lastSig = JSON.stringify(state);
      applyState(state);
      toast('已確認，之後不再通知');
    } catch (err) {
      btn.disabled = false;
      toast(err.message || '操作失敗');
      if (err.message && err.message.includes('不需要確認')) refresh(true);
    }
    return;
  }
  if (act === 'monitoring') {
    const paused = btn.dataset.paused === 'true';
    btn.disabled = true;
    try {
      const next = await api(`/api/sites/${encodeURIComponent(id)}/monitoring`, { method: 'POST', body: { paused } });
      lastSig = JSON.stringify(next);
      applyState(next);
      toast(paused ? '已暫停監控' : '已啟用監控');
    } catch (err) {
      btn.disabled = false;
      toast(err.message || '無法變更監控狀態');
    }
    return;
  }
  if (act === 'edit') {
    openSiteDialog('edit', id);
    return;
  }
  if (act === 'check') {
    if (state.demo) {
      toast('示範資料不會連網檢查');
      return;
    }
    try {
      await api('/api/check', { method: 'POST' });
      toast('正在檢查啟用中的站台…');
      setTimeout(() => refresh(), 800);
    } catch (err) {
      toast(err.message || '無法開始檢查');
    }
    return;
  }
  if (act === 'delete') {
    if (!btn.dataset.armed) {
      btn.dataset.armed = '1';
      btn.textContent = '確認刪除？';
      return;
    }
    if (state.demo) {
      toast('示範資料不能刪除');
      return;
    }
    try {
      state = await api(`/api/sites/${encodeURIComponent(id)}`, { method: 'DELETE' });
      lastSig = JSON.stringify(state);
      applyState(state);
      toast('已刪除');
    } catch (err) {
      toast(err.message || '刪除失敗');
    }
  }
});

refresh(true);
setInterval(() => {
  if (document.visibilityState === 'visible') refresh();
}, 5000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refresh();
});

/* Apple Container 管理工具 - 前端主邏輯
   所有操作都是組出 container 指令，透過 main 程序執行。
   資料欄位以 container 1.7.1 的 `--format json` 實測結果為準（configuration / status 兩層）。 */
const CAPI = window.api;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let ENV = null;
let autoTimer = null;
if (/Electron/.test(navigator.userAgent)) document.documentElement.classList.add('vibrant'); // 原生半透明側欄

// ---------- 小工具 ----------
const TOAST_ICON = { ok: 'fa-circle-check', err: 'fa-circle-exclamation', '': 'fa-circle-info' };
function toast(msg, kind = '') {
  const d = document.createElement('div');
  d.className = 'toast ' + kind;
  d.innerHTML = `<i class="fa-solid ${TOAST_ICON[kind] || TOAST_ICON['']}"></i><span></span>`;
  d.lastChild.textContent = msg;
  $('toasts').appendChild(d);
  setTimeout(() => { d.classList.add('out'); setTimeout(() => d.remove(), 320); }, kind === 'err' ? 6500 : 3200);
}
function toArr(data) {
  if (!data) return [];
  if (Array.isArray(data)) return data;
  for (const k of ['containers', 'images', 'volumes', 'networks', 'machines', 'items', 'registries', 'clusters']) {
    if (Array.isArray(data[k])) return data[k];
  }
  return [];
}
function pick(o, ...keys) { for (const k of keys) if (o && o[k] != null && o[k] !== '' && typeof o[k] !== 'object') return o[k]; return ''; }
function shortId(s) { s = String(s || ''); return s.length > 14 ? s.slice(0, 12) + '…' : s; }
async function runOk(cmdArgs, okMsg) {
  const r = await CAPI.exec('container', cmdArgs);
  if (r.code === 0) { if (okMsg) toast(okMsg, 'ok'); return true; }
  toast('失敗：' + (r.stderr || r.error || r.stdout || '未知錯誤').trim(), 'err');
  return false;
}
function fmtSize(n) {
  n = Number(n); if (!n && n !== 0) return '-'; if (isNaN(n)) return '-';
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return (i > 1 ? n.toFixed(n < 10 ? 1 : 0) : n.toFixed(0)) + ' ' + u[i];
}
function fmtDur(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return s + ' 秒';
  if (s < 3600) return Math.floor(s / 60) + ' 分鐘';
  if (s < 86400) return Math.floor(s / 3600) + ' 小時';
  return Math.floor(s / 86400) + ' 天';
}
const ago = (iso) => { const t = Date.parse(iso); return isNaN(t) ? '' : fmtDur(Date.now() - t) + '前'; };
function fmtDate(iso) { const t = Date.parse(iso); return isNaN(t) ? '' : new Date(t).toLocaleString('zh-TW', { hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); }
function tryJson(s) { try { return JSON.parse(s); } catch { return s; } }
function multiLines(v) { return String(v || '').split(/\n/).map((s) => s.trim()).filter(Boolean); }
function hlJson(text) {
  return esc(text).replace(/(&quot;(?:\\.|[^&\\]|&(?!quot;))*?&quot;)(\s*:)?|\b(true|false|null)\b|(-?\d+\.?\d*(?:[eE][+-]?\d+)?)/g, (m, str, colon, bool, num) => {
    if (str) return colon ? `<span class="k">${str}</span>${colon}` : `<span class="s">${str}</span>`;
    if (bool) return `<span class="b">${bool}</span>`;
    return `<span class="n">${num}</span>`;
  });
}
function stateKind(s) {
  s = String(s || '').toLowerCase();
  if (/run|up|active|start|ready/.test(s)) return 'green';
  if (/stop|exit|dead|delet|not|error|fail/.test(s)) return 'red';
  return s ? 'amber' : '';
}
const STATE_ZH = { running: '執行中', stopped: '已停止', stopping: '停止中', starting: '啟動中', exited: '已結束', created: '已建立' };
const statePill = (s) => { const k = stateKind(s); return `<span class="state"><span class="sdot ${k === 'red' ? '' : k}"></span>${esc(STATE_ZH[String(s).toLowerCase()] || s || '-')}</span>`; };
const ib = (act, id, icon, tip, cls = '', dis = false) => `<button class="ib ${cls}" data-act="${act}" data-id="${esc(id)}" title="${esc(tip)}" aria-label="${esc(tip)}"${dis ? ' disabled' : ''}><i class="fa-solid ${icon}"></i></button>`;
const chip = (t, cls = '', title = '') => `<span class="chip ${cls}"${title ? ` title="${esc(title)}"` : ''}>${esc(t)}</span>`;
// ---------- 架構徽章 ----------
// 已知 CPU 架構對照（key 全小寫）：[顯示文字, chip 顏色, 中文說明]
// 顏色沿用現有 chip：ARM 家族綠、x86 家族藍，其他已知架構灰底；未知架構顯示原文灰底
const ARCH_MAP = {
  arm64: ['ARM64', 'green', 'ARM 64 位元（Apple 晶片原生）'],
  aarch64: ['ARM64', 'green', 'ARM 64 位元（Apple 晶片原生）'],
  amd64: ['AMD64', 'accent', 'x86 64 位元（需 Rosetta）'],
  x86_64: ['AMD64', 'accent', 'x86 64 位元（需 Rosetta）'],
  arm: ['ARM', 'green', 'ARM 32 位元'],
  armv5: ['ARMv5', 'green', 'ARM 32 位元'],
  armv6: ['ARMv6', 'green', 'ARM 32 位元'],
  armv7: ['ARMv7', 'green', 'ARM 32 位元'],
  armhf: ['ARMhf', 'green', 'ARM 32 位元（硬浮點）'],
  armel: ['ARMel', 'green', 'ARM 32 位元（軟浮點）'],
  386: ['386', 'accent', 'x86 32 位元'],
  i386: ['386', 'accent', 'x86 32 位元'],
  i686: ['386', 'accent', 'x86 32 位元'],
  x86: ['x86', 'accent', 'x86 32 位元'],
  mips: ['MIPS', '', 'MIPS'],
  mipsle: ['MIPSle', '', 'MIPS 小端序'],
  mips64: ['MIPS64', '', 'MIPS 64 位元'],
  mips64le: ['MIPS64le', '', 'MIPS 64 位元小端序'],
  ppc64: ['PPC64', '', 'PowerPC 64 位元'],
  ppc64le: ['PPC64le', '', 'PowerPC 64 位元小端序'],
  s390x: ['s390x', '', 'IBM Z 大型主機'],
  riscv64: ['RISC-V', '', 'RISC-V 64 位元'],
  loong64: ['Loong64', '', '龍芯 64 位元'],
  loongarch64: ['Loong64', '', '龍芯 64 位元'],
  wasm: ['WASM', '', 'WebAssembly'],
};
// variant（如 arm + v7）併回對照表 key
const archKey = (arch, variant) => {
  const a = String(arch || '').toLowerCase();
  const v = String(variant || '').toLowerCase();
  if (a === 'arm' && /^v\d/.test(v)) return 'arm' + v;
  return a;
};
// 單一平台轉徽章；p: {os, architecture, variant}
const archChip = (p) => {
  const raw = String(p?.architecture || '').trim();
  const hit = ARCH_MAP[archKey(p?.architecture, p?.variant)];
  const label = hit ? hit[0] : (raw ? raw.toUpperCase() : '?');
  const cls = ('arch mono ' + (hit ? hit[1] : '')).trim();
  const full = [p?.os, p?.architecture, p?.variant].filter((x) => x && x !== 'unknown').join('/');
  return chip(label, cls, (hit ? hit[2] : '未知架構') + (full ? `（${full}）` : ''));
};
// 映像 variants 去重（同 arch+variant 只留一個）
const archList = (r) => {
  const seen = new Set();
  return (r.variants || [])
    .map((v) => v.platform || {})
    .filter((p) => p.architecture && p.architecture !== 'unknown')
    .filter((p) => { const k = archKey(p.architecture, p.variant); if (seen.has(k)) return false; seen.add(k); return true; });
};
const setSub = (id, t) => { const e = $(id); if (e) e.textContent = t; };
const setCount = (id, n, live) => { const e = $('cnt-' + id); if (e) { e.textContent = n == null ? '' : n; e.classList.toggle('live', !!live); } };
const skel = (n = 4) => `<div class="card-list skel">${'<i></i>'.repeat(n)}</div>`;
function emptyState(el, o) {
  el.innerHTML = `<div class="card-list"><div class="empty${o.err ? ' err' : ''}"><div class="em-ico"><i class="fa-solid ${o.icon || 'fa-inbox'}"></i></div><h4>${esc(o.title)}</h4>${o.desc ? `<p>${esc(o.desc)}</p>` : ''}${o.cta ? `<button class="btn primary" data-empty>${o.cta.icon ? `<i class="fa-solid ${o.cta.icon}"></i>` : ''}${esc(o.cta.label)}</button>` : ''}</div></div>`;
  if (o.cta) el.querySelector('[data-empty]').onclick = o.cta.fn;
}
const loadFail = (el, r) => emptyState(el, { err: true, icon: 'fa-triangle-exclamation', title: '讀取失敗', desc: (r.stderr || r.error || '請確認 container 服務有在執行').trim().split('\n')[0] });
function copyText(t) { navigator.clipboard.writeText(t).then(() => toast('已複製 ' + t, 'ok'), () => toast('複製失敗', 'err')); }
document.addEventListener('click', (e) => { const c = e.target.closest('[data-copy]'); if (c) { e.stopPropagation(); copyText(c.dataset.copy); } });

// ---------- 清單 ----------
// cols: [{label, get, mono, pill, fmt}]；actionHtml(row) 回傳該列的圖示按鈕
function renderTable(el, cols, rows, actionHtml, empty) {
  if (!rows.length) { emptyState(el, empty || { icon: 'fa-inbox', title: '目前沒有資料' }); return; }
  let h = '<div class="card-list"><table class="grid"><thead><tr>';
  for (const c of cols) h += `<th>${esc(c.label)}</th>`;
  if (actionHtml) h += '<th></th>';
  h += '</tr></thead><tbody>';
  rows.forEach((r, i) => {
    h += '<tr>';
    for (const c of cols) {
      let v = typeof c.get === 'function' ? c.get(r) : r[c.key];
      if (c.pill) v = statePill(v);
      else if (c.fmt) v = c.fmt(v, r);
      else v = esc(v ?? '') || '<span class="faint">-</span>';
      h += `<td class="${c.mono ? 'mono' : ''}">${v}</td>`;
    }
    if (actionHtml) h += `<td class="rowbtns">${actionHtml(r, i)}</td>`;
    h += '</tr>';
  });
  el.innerHTML = h + '</tbody></table></div>';
}
function filterRows(rows, q, keys) {
  q = (q || '').toLowerCase().trim();
  if (!q) return rows;
  return rows.filter((r) => keys.some((k) => String(typeof k === 'function' ? k(r) : r[k] ?? '').toLowerCase().includes(q)));
}
// 綁定按鈕：menuFor(id) 回傳「更多」選單項目
function bindActs(root, handler, menuFor) {
  root.querySelectorAll('[data-act]').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      const act = b.dataset.act, id = b.dataset.id;
      if (act === 'more') return popMenu(b, menuFor(id), (a) => handler(a, id));
      handler(act, id);
    };
  });
}

// ---------- 浮出選單 ----------
let popAnchor = null;
function closePop() { const p = $('popMenu'); if (p) p.remove(); if (popAnchor && popAnchor.hasAttribute('aria-expanded')) popAnchor.setAttribute('aria-expanded', 'false'); popAnchor = null; }
function popMenu(anchor, items, onPick) {
  const same = popAnchor === anchor;
  closePop();
  if (same) return;
  popAnchor = anchor;
  const m = document.createElement('div');
  m.id = 'popMenu'; m.className = 'pop'; m.setAttribute('role', 'menu');
  m.innerHTML = items.map((it) => (it === '-' ? '<div class="sep"></div>' : `<button class="mi ${it.danger ? 'danger' : ''}" data-mi="${it.act}"><i class="fa-solid fa-fw ${it.icon || 'fa-circle'}"></i>${esc(it.label)}</button>`)).join('');
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect(), mw = m.offsetWidth, mh = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(window.innerWidth - mw - 8, r.right - mw)) + 'px';
  const below = r.bottom + 4 + mh < window.innerHeight - 8;
  m.style.top = (below ? r.bottom + 4 : Math.max(8, r.top - 4 - mh)) + 'px';
  if (!below) m.style.transformOrigin = 'bottom right';
  m.onclick = (e) => { const b = e.target.closest('[data-mi]'); if (!b) return; closePop(); onPick(b.dataset.mi); };
}
function popInfo(anchor, html) {
  const same = popAnchor === anchor;
  closePop();
  if (same) return;
  popAnchor = anchor;
  anchor.setAttribute('aria-expanded', 'true');
  const m = document.createElement('div');
  m.id = 'popMenu'; m.className = 'pop info';
  m.innerHTML = html;
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect(), mw = m.offsetWidth, mh = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(window.innerWidth - mw - 8, r.left)) + 'px';
  const below = r.bottom + 4 + mh < window.innerHeight - 8;
  m.style.top = (below ? r.bottom + 4 : Math.max(8, r.top - 4 - mh)) + 'px';
  m.style.transformOrigin = below ? 'top left' : 'bottom left';
}
document.addEventListener('mousedown', (e) => { if (!e.target.closest('#popMenu') && !e.target.closest('[data-act="more"]') && !e.target.closest('#btnRegInfo')) closePop(); });
window.addEventListener('blur', closePop);
document.addEventListener('scroll', closePop, true);

// ---------- 彈窗 ----------
function closeModal() { $('modalRoot').classList.remove('show'); $('modalRoot').innerHTML = ''; }
function showModal(html, wide) {
  const root = $('modalRoot');
  root.innerHTML = `<div class="modal${wide ? ' wide' : ''}">${html}</div>`;
  root.classList.add('show');
  root.querySelectorAll('[data-close]').forEach((b) => (b.onclick = closeModal));
  root.onmousedown = (e) => { if (e.target === root) closeModal(); };
}
const XBTN = '<button class="x" data-close aria-label="關閉"><i class="fa-solid fa-xmark"></i></button>';
function showJson(title, obj) {
  const text = typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2);
  showModal(`<header><h3>${esc(title)}</h3>${XBTN}</header>
    <div class="body"><pre class="json">${hlJson(text)}</pre></div>
    <footer><button class="btn" id="jsCopy"><i class="fa-solid fa-copy"></i>複製</button><button class="btn primary" data-close>關閉</button></footer>`, true);
  $('jsCopy').onclick = () => copyText(text);
}
function confirmBox(title, msg, okText, onOk) {
  showModal(`<header><h3>${esc(title)}</h3>${XBTN}</header>
    <div class="body"><div class="confirm"><div class="confirm-ico"><i class="fa-solid fa-triangle-exclamation"></i></div><p>${msg}</p></div></div>
    <footer><button class="btn" data-close>取消</button><button class="btn danger" id="cfOk">${esc(okText || '確定')}</button></footer>`);
  $('cfOk').onclick = async () => { closeModal(); await onOk(); };
}
// 通用表單：fields=[{key,label,type,value,placeholder,hint,options,half,file,dir}]
// 特殊欄位：{type:'section', label}＝分組標題；{type:'section', label, fold:true}＝收合的進階區（含其後的欄位）
function formModal(title, fields, submitText, onSubmit, wide) {
  const fieldHtml = (f) => {
    const v = f.value ?? '';
    const hint = f.hint ? `<div class="hint">${esc(f.hint)}</div>` : '';
    if (f.type === 'check') return `<div class="field check"><label><input type="checkbox" data-k="${f.key}" ${v ? 'checked' : ''}> ${esc(f.label)}</label>${hint}</div>`;
    if (f.type === 'select') return `<div class="field"><label>${esc(f.label)}</label><select data-k="${f.key}">${(f.options || []).map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>${hint}</div>`;
    if (f.type === 'textarea') return `<div class="field"><label>${esc(f.label)}</label><textarea data-k="${f.key}" rows="${f.rows || 3}" placeholder="${esc(f.placeholder || '')}" spellcheck="false">${esc(v)}</textarea>${hint}</div>`;
    if (f.file || f.dir) return `<div class="field"><label>${esc(f.label)}</label><div class="row"><input type="text" data-k="${f.key}" value="${esc(v)}" placeholder="${esc(f.placeholder || '')}" spellcheck="false"><button class="btn" data-pick="${f.key}" data-mode="${f.dir ? 'dir' : 'file'}"><i class="fa-solid fa-folder-open"></i>選擇</button></div>${hint}</div>`;
    return `<div class="field"><label>${esc(f.label)}</label><input type="${f.type || 'text'}" data-k="${f.key}" value="${esc(v)}" placeholder="${esc(f.placeholder || '')}" spellcheck="false" autocomplete="off">${hint}</div>`;
  };
  let h = `<header><h3>${esc(title)}</h3>${XBTN}</header><div class="body">`;
  let halves = [], open = false;
  const flush = () => { if (halves.length) { h += `<div class="grid2">${halves.map(fieldHtml).join('')}${halves.length === 1 ? '<div></div>' : ''}</div>`; halves = []; } };
  const closeFold = () => { flush(); if (open) { h += '</div></details>'; open = false; } };
  fields.forEach((f) => {
    if (f.type === 'section') {
      closeFold();
      if (f.fold) { h += `<details class="fold"><summary>${esc(f.label)}</summary><div class="inner">`; open = true; }
      else h += `<div class="fsect">${esc(f.label)}</div>`;
    } else if (f.half) { halves.push(f); if (halves.length === 2) flush(); }
    else { flush(); h += fieldHtml(f); }
  });
  closeFold();
  h += `</div><footer><button class="btn" data-close>取消</button><button class="btn primary" id="fmOk">${esc(submitText || '確定')}</button></footer>`;
  showModal(h, wide);
  document.querySelectorAll('#modalRoot [data-pick]').forEach((b) => {
    b.onclick = async () => {
      const p = b.dataset.mode === 'dir' ? await CAPI.pickDir() : await CAPI.pickFile();
      if (p) document.querySelector(`#modalRoot [data-k="${b.dataset.pick}"]`).value = p;
    };
  });
  const submit = async () => {
    const vals = {};
    document.querySelectorAll('#modalRoot [data-k]').forEach((el) => { vals[el.dataset.k] = el.type === 'checkbox' ? el.checked : el.value.trim(); });
    await onSubmit(vals);
  };
  $('fmOk').onclick = submit;
  $('modalRoot').querySelectorAll('input[type=text],input[type=password],input[type=number]').forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); }));
  const first = $('modalRoot').querySelector('input[type=text],input[type=password],input[type=number],textarea');
  if (first) first.focus();
}

// ---------- 終端抽屜（串流輸出用） ----------
let termSession = null, termOffs = [];
function termDot(running) { $('termDot').className = 'sdot ' + (running ? 'green' : ''); }
function termAppend(text, cls) {
  const out = $('termOut');
  const nearBottom = out.scrollHeight - out.scrollTop - out.clientHeight < 60;
  const s = document.createElement('span');
  if (cls) s.className = cls;
  s.textContent = text;
  out.appendChild(s);
  if (nearBottom) out.scrollTop = out.scrollHeight;
}
function termCleanup() { termOffs.forEach((off) => { try { off(); } catch {} }); termOffs = []; termSession = null; termDot(false); }
function termPad() { $('main').style.setProperty('--term-pad', $('termWrap').classList.contains('show') ? $('termWrap').offsetHeight + 'px' : '0px'); } // 終端打開時主內容讓出空間
function termShow(title) { $('termTitle').textContent = title; $('termWrap').classList.add('show'); $('termIn').value = ''; termDot(true); termPad(); }
$('termClose').onclick = () => { if (termSession) CAPI.kill(termSession); termCleanup(); $('termWrap').classList.remove('show'); termPad(); };
$('termClear').onclick = () => ($('termOut').innerHTML = '');
$('termStop').onclick = () => { if (termSession) { CAPI.kill(termSession); termAppend('\n[已送出停止訊號]\n', 'dim'); } };
$('termIn').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && termSession) { CAPI.write(termSession, $('termIn').value + '\n'); termAppend('$ ' + $('termIn').value + '\n', 'dim'); $('termIn').value = ''; }
});
$('termGrip').addEventListener('mousedown', (e) => {
  e.preventDefault();
  const move = (ev) => { $('termWrap').style.height = Math.max(120, Math.min(window.innerHeight * 0.8, window.innerHeight - ev.clientY)) + 'px'; termPad(); };
  const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); };
  document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
});
async function runStream(title, cmd, args, opts, onDone) {
  if (termSession) await CAPI.kill(termSession);
  termCleanup();
  $('termOut').innerHTML = '';
  termShow(title);
  termAppend(`$ ${cmd} ${args.join(' ')}\n`, 'dim');
  const id = await CAPI.spawn(cmd, args, opts || {});
  termSession = id;
  termOffs.push(CAPI.onData(({ id: sid, stream, data }) => { if (sid === id) termAppend(data, stream === 'stderr' ? 'err' : ''); }));
  termOffs.push(CAPI.onExit(({ id: sid, code, error }) => {
    if (sid !== id) return;
    termAppend(`\n[程序結束，代碼 ${code}${error ? '：' + error : ''}]\n`, 'dim');
    termCleanup();
    if (onDone) onDone(code);
  }));
}

// ---------- 分頁切換 ----------
const LOADERS = () => ({ containers: loadContainers, images: loadImages, volumes: loadVolumes, networks: loadNetworks, machines: loadMachines, registry: loadRegistry, build: loadBuildPane, cluster: loadCluster, system: loadSystem, options: loadOptions });
function gotoTab(name) {
  const b = document.querySelector(`#nav [data-tab="${name}"]`);
  if (!b) return;
  document.querySelectorAll('#nav button').forEach((x) => x.classList.remove('active'));
  document.querySelectorAll('.tab').forEach((x) => x.classList.remove('active'));
  b.classList.add('active');
  $('tab-' + name).classList.add('active');
  closeInspector(); closePop();
  (LOADERS()[name] || (() => {}))();
}
document.querySelectorAll('#nav button').forEach((b) => { b.onclick = () => gotoTab(b.dataset.tab); });
const TAB_ORDER = ['containers', 'images', 'volumes', 'networks', 'build', 'machines', 'cluster', 'registry', 'system', 'options'];
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if ($('popMenu')) closePop();
    else if ($('modalRoot').classList.contains('show')) closeModal();
    else if ($('inspector').classList.contains('show')) closeInspector();
    return;
  }
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
  if (/^[1-9]$/.test(e.key) && !$('modalRoot').classList.contains('show')) { e.preventDefault(); gotoTab(TAB_ORDER[Number(e.key) - 1]); }
  else if (e.key === 'f') {
    const q = document.querySelector('.tab.active .searchbox input');
    if (q) { e.preventDefault(); q.focus(); q.select(); }
  } else if (e.key === 'r') {
    const r = document.querySelector('.tab.active .toolbar .ib[id^="btnRefresh"], .tab.active .page-head .ib[id^="btnRefresh"]');
    if (r) { e.preventDefault(); r.click(); }
  }
});

// ================= 容器 =================
let containerCache = [], statsMap = {}, ctrFilter = 'all', statsBusy = false;
let serviceStarting = false; // 服務啟動中（ensureService）：這段時間輪詢容器清單只會失敗，先暫停即時更新
// 登入時自動啟動：App 啟動時執行一次；名單存 localStorage，以 container id 記
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const autoServiceOn = () => lsGet('autoService') === '1';
const autoCtrGet = () => { try { const a = JSON.parse(lsGet('autoCtr') || '[]'); return Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []; } catch { return []; } };
const autoCtrSet = (a) => lsSet('autoCtr', JSON.stringify(a));
const autoCtrHas = (id) => autoCtrGet().includes(id);
// builder、叢集節點等系統管理的容器（帶 com.apple.container.plugin label），不給自動啟動開關
const isPluginCtr = (r) => !!(cCfg(r).labels || {})['com.apple.container.plugin'];
const cCfg = (r) => r.configuration || {};
const cId = (r) => pick(r, 'id', 'ID') || pick(cCfg(r), 'id') || pick(r, 'name', 'Name');
const cName = cId;
const cImage = (r) => { const i = cCfg(r).image; return (i && i.reference) || (typeof i === 'string' ? i : '') || pick(r, 'image', 'Image'); };
const cState = (r) => String((r.status && r.status.state) || (typeof r.status === 'string' ? r.status : '') || pick(r, 'state', 'State', 'Status')).toLowerCase();
const cRunning = (r) => cState(r) === 'running';
const cNets = (r) => (r.status && r.status.networks) || [];
const cIp = (r) => String((cNets(r)[0] || {}).ipv4Address || '').replace(/\/\d+$/, '');
const cPorts = (r) => cCfg(r).publishedPorts || [];
const portText = (p) => `${p.hostAddress && p.hostAddress !== '0.0.0.0' ? p.hostAddress + ':' : ''}${p.hostPort}→${p.containerPort}${p.proto && p.proto !== 'tcp' ? '/' + p.proto : ''}`;
const portCopy = (p) => `${!p.hostAddress || p.hostAddress === '0.0.0.0' ? 'localhost' : p.hostAddress}:${p.hostPort}`;
const shortImage = (s) => String(s || '').replace(/^docker\.io\//, '').replace(/^library\//, '');
const cMounts = (r) => cCfg(r).mounts || [];
const mountName = (m) => (m.type && m.type.volume && m.type.volume.name) || m.source || '';
const cNetNames = (r) => (cCfg(r).networks || []).map((n) => n.network);

async function loadContainers() {
  const el = $('listContainers');
  if (!containerCache.length) el.innerHTML = skel(4);
  const r = await CAPI.execJson('container', ['list', '--all', '--format', 'json']);
  if (r.code !== 0) { loadFail(el, r); return; }
  containerCache = toArr(r.data);
  // 登入時自動啟動名單對帳：已不存在的容器移出
  const autoList = autoCtrGet(), gone = autoList.filter((id) => !containerCache.some((x) => cId(x) === id));
  if (gone.length) { autoCtrSet(autoList.filter((id) => !gone.includes(id))); toast('已從登入時自動啟動的名單移除：' + gone.join('、')); }
  drawContainers();
  updateCounts();
  if ($('inspector').classList.contains('show')) renderInspector();
  fetchStats();
}
async function fetchStats() {
  if (statsBusy || !containerCache.some(cRunning)) { statsMap = {}; paintUsage(); return; }
  statsBusy = true;
  try {
    const r = await CAPI.execJson('container', ['stats', '--no-stream', '--format', 'json']);
    if (r.code === 0 && Array.isArray(r.data)) { statsMap = Object.fromEntries(r.data.map((s) => [s.id, s])); }
  } finally { statsBusy = false; }
  paintUsage();
}
function barHtml(p, cls) { p = Math.max(0, Math.min(100, p)); return `<div class="bar"><i class="${cls || (p > 85 ? 'hot' : p > 65 ? 'warn' : '')}" style="width:${p.toFixed(1)}%"></i></div>`; }
function usageHtml(r) {
  if (!cRunning(r)) return '<span class="faint">—</span>';
  const s = statsMap[cId(r)];
  if (!s) return '<span class="faint">讀取中…</span>';
  const cpu = (s.cpuUtilization || 0) * 100, lim = s.memoryLimitBytes || cCfg(r).resources?.memoryInBytes || 1;
  return `<div class="u"><span>CPU</span>${barHtml(cpu)}<b>${cpu.toFixed(1)}%</b></div><div class="u"><span>記憶體</span>${barHtml((s.memoryUsageBytes / lim) * 100)}<b>${fmtSize(s.memoryUsageBytes)}</b></div>`;
}
function paintUsage() {
  document.querySelectorAll('#listContainers .crow').forEach((row) => {
    const r = containerCache.find((x) => cId(x) === row.dataset.cid);
    const u = row.querySelector('.cuse'); if (r && u) u.innerHTML = usageHtml(r);
  });
  paintSummary();
}
function paintSummary() {
  const box = $('summaryContainers');
  if (!containerCache.length) { box.innerHTML = ''; return; }
  const run = containerCache.filter(cRunning), total = containerCache.length;
  const ports = run.reduce((n, r) => n + cPorts(r).length, 0);
  const st = run.map((r) => statsMap[cId(r)]).filter(Boolean);
  const cpu = st.reduce((n, s) => n + (s.cpuUtilization || 0) * 100, 0);
  const mem = st.reduce((n, s) => n + s.memoryUsageBytes, 0);
  const memLim = run.reduce((n, r) => n + (cCfg(r).resources?.memoryInBytes || 0), 0);
  const have = st.length > 0;
  box.innerHTML = `
    <div class="stat" style="--c:var(--green)"><div class="k"><i class="fa-solid fa-play"></i>執行中</div><div class="v">${run.length}<small>/ ${total}</small></div><div class="s">${total - run.length} 個已停止</div></div>
    <div class="stat" style="--c:var(--accent)"><div class="k"><i class="fa-solid fa-microchip"></i>CPU 用量</div><div class="v">${have ? cpu.toFixed(1) : '—'}<small>%</small></div><div class="s">${run.reduce((n, r) => n + (cCfg(r).resources?.cpus || 0), 0)} 個虛擬核心已配置給執行中的容器</div></div>
    <div class="stat" style="--c:#8e55f0"><div class="k"><i class="fa-solid fa-memory"></i>記憶體</div><div class="v">${have ? fmtSize(mem) : '—'}<small>/ ${fmtSize(memLim)}</small></div>${barHtml(have && memLim ? (mem / memLim) * 100 : 0)}</div>
    <div class="stat" style="--c:#e8890c"><div class="k"><i class="fa-solid fa-plug"></i>開放通訊埠</div><div class="v">${ports}</div><div class="s">點擊容器上的埠號可複製位址</div></div>`;
}
function ctrMenu(id) {
  const r = containerCache.find((x) => cId(x) === id), run = r && cRunning(r), auto = (r && !isPluginCtr(r)) ? autoCtrHas(id) : null;
  return [
    { act: 'inspect', icon: 'fa-circle-info', label: '詳細資料' },
    { act: 'stats', icon: 'fa-chart-line', label: '資源用量', },
    ...(auto === null ? [] : [{ act: 'autostart', icon: auto ? 'fa-circle-check' : 'fa-rotate-forward', label: auto ? '取消登入時啟動' : '登入時啟動' }]),
    { act: 'bootlog', icon: 'fa-power-off', label: '開機日誌' },
    '-',
    { act: 'commit', icon: 'fa-camera', label: '封存成映像' },
    { act: 'copyOut', icon: 'fa-arrow-up-right-from-square', label: '複製檔案出來' },
    { act: 'copyIn', icon: 'fa-arrow-down-to-bracket', label: '複製檔案進去' },
    { act: 'exportFs', icon: 'fa-file-zipper', label: '匯出檔案系統' },
    ...(run ? [{ act: 'clean', icon: 'fa-broom', label: '清理' }, '-', { act: 'kill', icon: 'fa-bolt', label: '強制結束', danger: true }] : ['-']),
    { act: 'delete', icon: 'fa-trash', label: '刪除', danger: true },
    { act: 'forceDelete', icon: 'fa-trash-can-arrow-up', label: '強制刪除', danger: true },
  ];
}
function drawContainers() {
  const all = containerCache;
  const nRun = all.filter(cRunning).length;
  setSub('subContainers', all.length ? `${all.length} 個容器 · ${nRun} 個執行中` : '還沒有容器');
  document.querySelectorAll('#segC button').forEach((b) => {
    b.classList.toggle('on', b.dataset.f === ctrFilter);
    b.textContent = { all: '全部', running: '執行中', stopped: '已停止' }[b.dataset.f] + (all.length ? ` ${{ all: all.length, running: nRun, stopped: all.length - nRun }[b.dataset.f]}` : '');
  });
  paintSummary();
  let rows = all.filter((r) => ctrFilter === 'all' || (ctrFilter === 'running') === cRunning(r));
  rows = filterRows(rows, $('qContainers').value, [cName, cImage, cState, cIp, (r) => cPorts(r).map(portText).join(' ')]);
  const el = $('listContainers');
  if (!all.length) return emptyState(el, { icon: 'fa-cube', title: '還沒有任何容器', desc: '從映像啟動第一個容器，它會出現在這裡。', cta: { label: '新增執行', icon: 'fa-play', fn: () => runCreateForm('run') } });
  if (!rows.length) return emptyState(el, { icon: 'fa-magnifying-glass', title: '沒有符合的容器', desc: '換個關鍵字或篩選條件試試。' });
  el.innerHTML = `<div class="card-list"><div class="lhead cols-c"><span></span><span>名稱</span><span>網路</span><span>資源用量</span><span></span></div>${rows.map((r) => {
    const id = cId(r), run = cRunning(r), k = stateKind(cState(r));
    const ports = cPorts(r).map((p) => `<span class="chip mono copy" data-copy="${esc(portCopy(p))}" title="點擊複製 ${esc(portCopy(p))}">${esc(portText(p))}</span>`).join('');
    const ip = cIp(r);
    const started = r.status && r.status.startedDate;
    return `<div class="crow cols-c${inspId === id ? ' sel' : ''}" data-cid="${esc(id)}">
      <span class="sdot ${run ? 'green' : k === 'amber' ? 'amber' : ''}" title="${esc(STATE_ZH[cState(r)] || cState(r))}"></span>
      <div style="min-width:0"><div class="cname">${esc(cName(r))}</div><div class="csub" title="${esc(cImage(r))}"><span class="mono">${esc(shortImage(cImage(r)))}</span>${run && started ? ' · 已執行 ' + fmtDur(Date.now() - Date.parse(started)) : !run ? ' · ' + esc(STATE_ZH[cState(r)] || cState(r)) : ''}</div></div>
      <div class="cnet2"><div class="r1"><i class="fa-solid fa-network-wired"></i>${ip ? `<span data-copy="${esc(ip)}" title="點擊複製 ${esc(ip)}">${esc(ip)}</span>` : '<span class="faint">—</span>'}</div><div class="r2"><i class="fa-solid fa-plug"></i>${ports || `<span class="faint">${run ? '無對外埠' : '—'}</span>`}</div></div>
      <div class="cuse">${usageHtml(r)}</div>
      <div class="cact">${run ? ib('stop', id, 'fa-stop', '停止', 'warn') : ib('start', id, 'fa-play', '啟動', 'go')}${ib('logs', id, 'fa-align-left', '即時日誌')}${ib('exec', id, 'fa-terminal', '進入容器', '', !run)}${ib('more', id, 'fa-ellipsis', '更多')}</div>
    </div>`;
  }).join('')}</div>`;
  bindActs(el, containerAction, ctrMenu);
  el.querySelectorAll('.crow').forEach((row) => { row.onclick = (e) => { if (!e.target.closest('button,.chip.copy,[data-copy]')) openInspector(row.dataset.cid); }; });
}
function containerAction(act, id) {
  const A = {
    start: async () => { await runOk(['start', id], '已啟動 ' + id); loadContainers(); },
    stop: async () => { await runOk(['stop', id], '已停止 ' + id); loadContainers(); },
    kill: () => confirmBox('強制結束', `確定要強制結束 <b>${esc(id)}</b>？程序會被立即中止。`, '強制結束', async () => { if (await runOk(['kill', id], '已結束')) loadContainers(); }),
    delete: () => confirmBox('刪除容器', `確定刪除 <b>${esc(id)}</b>？容器內未存到儲存空間的資料會一併消失。`, '刪除', async () => { if (await runOk(['delete', id], '已刪除')) { if (inspId === id) closeInspector(); loadContainers(); } }),
    forceDelete: () => confirmBox('強制刪除', `執行中的容器也會被刪除，確定？<b>${esc(id)}</b>`, '強制刪除', async () => { if (await runOk(['delete', '--force', id], '已刪除')) { if (inspId === id) closeInspector(); loadContainers(); } }),
    logs: () => runStream(`日誌 · ${id}`, 'container', ['logs', '--follow', id]),
    bootlog: () => runStream(`開機日誌 · ${id}`, 'container', ['logs', '--boot', id]),
    exec: () => formModal(`進入容器 · ${id}`, [
      { key: 'cmd', label: '要執行的指令', value: '/bin/sh', placeholder: '/bin/sh', hint: '送出後在下方終端互動輸入' },
    ], '連線', async (v) => { closeModal(); runStream(`進入 ${id}`, 'container', ['exec', '-i', id, ...(v.cmd || '/bin/sh').split(/\s+/)], {}); }),
    inspect: () => openInspector(id),
    stats: async () => {
      showModal(`<header><h3>資源用量 · ${esc(id)}</h3>${XBTN}</header><div class="body"><pre class="json" id="statsPre">讀取中…</pre></div><footer><button class="btn primary" data-close>關閉</button></footer>`, true);
      const tick = async () => {
        const r = await CAPI.exec('container', ['stats', '--no-stream', id]);
        if ($('statsPre')) $('statsPre').textContent = r.code === 0 ? r.stdout : '讀取失敗：' + r.stderr; else clearInterval(timer);
      };
      const timer = setInterval(tick, 2500);
      tick();
    },
    commit: () => formModal(`封存成映像 · ${id}`, [{ key: 'ref', label: '新映像名稱（含標籤）', placeholder: 'my-app:v1' }], '封存', async (v) => {
      if (!v.ref) return toast('請填映像名稱', 'err');
      closeModal(); if (await runOk(['commit', id, v.ref], '已封存')) loadImages();
    }),
    copyOut: () => formModal(`從容器複製出來 · ${id}`, [
      { key: 'src', label: '容器內路徑', placeholder: '/app/data' },
      { key: 'dst', label: '存到本機哪裡', placeholder: '/tmp/data', dir: true },
    ], '複製', async (v) => {
      if (!v.src || !v.dst) return toast('兩欄都要填', 'err');
      closeModal(); await runOk(['copy', `${id}:${v.src}`, v.dst], '複製完成');
    }),
    copyIn: () => formModal(`複製進容器 · ${id}`, [
      { key: 'src', label: '本機來源', file: true },
      { key: 'dst', label: '容器內路徑', placeholder: '/app/data' },
    ], '複製', async (v) => {
      if (!v.src || !v.dst) return toast('兩欄都要填', 'err');
      closeModal(); await runOk(['copy', v.src, `${id}:${v.dst}`], '複製完成');
    }),
    exportFs: async () => {
      const p = await CAPI.saveFile(`${id}-filesystem.tar`);
      if (p) runStream(`匯出 · ${id}`, 'container', ['export', '--output', p, id]);
    },
    autostart: () => {
      const on = !autoCtrHas(id), list = autoCtrGet();
      autoCtrSet(on ? [...list, id] : list.filter((x) => x !== id));
      toast((on ? '已加入登入時自動啟動：' : '已取消登入時自動啟動：') + id, 'ok');
      if ($('tab-options').classList.contains('active')) loadOptions();
      if ($('inspector').classList.contains('show')) renderInspector();
    },
    clean: () => confirmBox('清理容器', `清理 <b>${esc(id)}</b>？`, '清理', async () => { await runOk(['clean', id], '已清理'); }),
  };
  (A[act] || (() => {}))();
}

// ----- 右側詳情面板 -----
let inspId = null;
function openInspector(id) { inspId = id; renderInspector(); $('inspector').classList.add('show'); document.querySelectorAll('#listContainers .crow').forEach((r) => r.classList.toggle('sel', r.dataset.cid === id)); }
function closeInspector() { inspId = null; $('inspector').classList.remove('show'); document.querySelectorAll('#listContainers .crow.sel').forEach((r) => r.classList.remove('sel')); }
$('inspClose').onclick = closeInspector;
document.addEventListener('mousedown', (e) => {
  if (inspId && !e.target.closest('#inspector') && !e.target.closest('.crow') && !e.target.closest('#popMenu') && !e.target.closest('#modalRoot.show') && !e.target.closest('#termWrap')) closeInspector();
});
function renderInspector() {
  const r = containerCache.find((x) => cId(x) === inspId);
  if (!r) return closeInspector();
  const cfg = cCfg(r), run = cRunning(r), ip = cNets(r)[0] || {}, proc = cfg.initProcess || {}, res = cfg.resources || {};
  const kv = (k, v) => (v === '' || v == null ? '' : `<div class="kv"><span>${esc(k)}</span><span>${v}</span></div>`);
  const m = (t) => `<span class="mono">${esc(t)}</span>`;
  $('inspTitle').textContent = cName(r);
  $('inspState').innerHTML = statePill(cState(r)) + (run && r.status.startedDate ? ` <span class="faint">· 已執行 ${fmtDur(Date.now() - Date.parse(r.status.startedDate))}</span>` : '');
  const ports = cPorts(r), mounts = cMounts(r), env = proc.environment || [];
  const cmdline = [proc.executable, ...(proc.arguments || [])].filter(Boolean).join(' ');
  $('inspBody').innerHTML = `
    <div class="qa">
      ${run ? '<button class="btn small" data-act="stop"><i class="fa-solid fa-stop"></i>停止</button>' : '<button class="btn small primary" data-act="start"><i class="fa-solid fa-play"></i>啟動</button>'}
      <button class="btn small" data-act="logs"><i class="fa-solid fa-align-left"></i>日誌</button>
      ${run ? '<button class="btn small" data-act="exec"><i class="fa-solid fa-terminal"></i>進入</button><button class="btn small" data-act="stats"><i class="fa-solid fa-chart-line"></i>資源</button>' : ''}
      <button class="btn small danger" data-act="delete"><i class="fa-solid fa-trash"></i>刪除</button>
    </div>
    <h5>概觀</h5>
    ${kv('映像', m(cImage(r)))}${kv('建立時間', esc(fmtDate(cfg.creationDate)) + (cfg.creationDate ? ` <span class="faint">（${ago(cfg.creationDate)}）</span>` : ''))}
    ${kv('平台', cfg.platform ? `${cfg.platform.os ? esc(cfg.platform.os) + '/' : ''}${archChip(cfg.platform)}` : '')}
    ${kv('CPU', res.cpus ? res.cpus + ' 核心' : '')}${kv('記憶體上限', res.memoryInBytes ? fmtSize(res.memoryInBytes) : '')}
    ${kv('啟動指令', cmdline ? m(cmdline) : '')}${kv('工作目錄', proc.workingDirectory ? m(proc.workingDirectory) : '')}
    ${isPluginCtr(r) ? '' : kv('登入時啟動', `<label class="switch"><input type="checkbox" data-autostart="${esc(cId(r))}"${autoCtrHas(cId(r)) ? ' checked' : ''}></label>`)}
    <h5>網路</h5>
    ${kv('內部位址', ip.ipv4Address ? m(ip.ipv4Address) : '<span class="faint">未連線</span>')}${kv('閘道', ip.ipv4Gateway ? m(ip.ipv4Gateway) : '')}${kv('網路', cNetNames(r).map((n) => chip(n)).join(' '))}
    ${kv('主機名稱', ip.hostname ? m(ip.hostname) : '')}
    ${ports.length ? kv('通訊埠', ports.map((p) => `<span class="chip mono copy" data-copy="${esc(portCopy(p))}" title="點擊複製">${esc(portText(p))}</span>`).join(' ')) : kv('通訊埠', '<span class="faint">無</span>')}
    <h5>掛載（${mounts.length}）</h5>
    ${mounts.length ? mounts.map((x) => kv(x.destination, `${x.type && x.type.volume ? '<i class="fa-solid fa-hard-drive faint"></i> ' : '<i class="fa-solid fa-folder faint"></i> '}${m(mountName(x))}`)).join('') : '<div class="kv"><span class="faint">沒有掛載</span><span></span></div>'}
    ${env.length ? `<details><summary>環境變數（${env.length}）</summary><div class="envlist">${env.map((e) => { const i = e.indexOf('='); return `<div><b>${esc(e.slice(0, i))}</b>=${esc(e.slice(i + 1))}</div>`; }).join('')}</div></details>` : ''}
    <details><summary>原始 JSON</summary><pre class="json">${hlJson(JSON.stringify(r, null, 2))}</pre></details>`;
  bindActs($('inspBody'), containerAction, () => []);
  $('inspBody').querySelectorAll('[data-act]').forEach((b) => { b.dataset.id = inspId; });
  const autoSw = $('inspBody').querySelector('[data-autostart]');
  if (autoSw) autoSw.onchange = () => containerAction('autostart', autoSw.dataset.autostart);
}

// ----- 新增／建立容器 -----
function runCreateForm(mode, preset = {}) {
  const isRun = mode === 'run';
  formModal(isRun ? '新增並執行容器' : '建立容器（先不啟動）', [
    { type: 'section', label: '基本' },
    { key: 'image', label: '映像名稱 *', placeholder: 'docker.io/library/nginx:latest', value: preset.image, half: true },
    { key: 'name', label: '容器名稱', placeholder: 'my-web', half: true },
    { key: 'args', label: '啟動參數（傳給容器主程式）', placeholder: '-g "daemon off;"' },
    { type: 'section', label: '連線與儲存' },
    { key: 'publish', label: '通訊埠對應（每行一組）', type: 'textarea', rows: 2, placeholder: '8080:80\n127.0.0.1:8443:443/tcp', hint: '格式：本機埠:容器埠' },
    { key: 'volume', label: '掛載（每行一組）', type: 'textarea', rows: 2, placeholder: 'mydata:/data\n/tmp/host:/mnt/host', hint: '格式：儲存空間或路徑:容器內路徑' },
    { key: 'env', label: '環境變數（每行一組）', type: 'textarea', rows: 2, placeholder: 'NODE_ENV=production\nAPI_KEY=xxx' },
    { type: 'section', label: '資源' },
    { key: 'cpus', label: 'CPU 數', placeholder: '2', half: true },
    { key: 'memory', label: '記憶體', placeholder: '2G', half: true },
    { key: 'network', label: '網路', placeholder: 'default', half: true },
    { type: 'section', label: '選項' },
    { key: 'detach', label: '背景執行（-d）', type: 'check', value: true },
    { key: 'rm', label: '停止後自動刪除（--rm）', type: 'check' },
    { key: 'rosetta', label: '啟用 Rosetta（執行 x86 映像）', type: 'check' },
    { type: 'section', label: '進階', fold: true },
    { key: 'workdir', label: '工作目錄', placeholder: '/app', half: true },
    { key: 'entrypoint', label: '自定進入點', placeholder: '/bin/sh', half: true },
    { key: 'user', label: '執行身分', placeholder: 'nobody', half: true },
    { key: 'extra', label: '其他參數（直接附加）', placeholder: '--dns 8.8.8.8 --label team=web' },
  ], isRun ? '執行' : '建立', async (v) => {
    if (!v.image) return toast('請填映像名稱', 'err');
    const args = [mode];
    if (v.name) args.push('--name', v.name);
    if (v.detach) args.push('--detach');
    if (v.rm) args.push('--rm');
    if (v.rosetta) args.push('--rosetta');
    if (v.cpus) args.push('--cpus', v.cpus);
    if (v.memory) args.push('--memory', v.memory);
    if (v.network) args.push('--network', v.network);
    if (v.workdir) args.push('--workdir', v.workdir);
    if (v.entrypoint) args.push('--entrypoint', v.entrypoint);
    if (v.user) args.push('--user', v.user);
    multiLines(v.publish).forEach((p) => args.push('--publish', p));
    multiLines(v.volume).forEach((p) => args.push('--volume', p));
    multiLines(v.env).forEach((p) => args.push('--env', p));
    if (v.extra) args.push(...v.extra.split(/\s+/));
    args.push(v.image);
    if (v.args) args.push(...v.args.split(/\s+/));
    closeModal();
    runStream(`${isRun ? '執行' : '建立'} ${v.image}`, 'container', args);
    setTimeout(loadContainers, 3000);
  }, true);
}
$('btnRun').onclick = () => runCreateForm('run');
$('btnCreate').onclick = () => runCreateForm('create');
$('btnRefreshC').onclick = loadContainers;
$('qContainers').oninput = drawContainers;
document.querySelectorAll('#segC button').forEach((b) => { b.onclick = () => { ctrFilter = b.dataset.f; drawContainers(); }; });
$('btnPruneC').onclick = () => confirmBox('清除已停止容器', '把所有已停止的容器刪掉？', '清除', async () => { if (await runOk(['prune'], '已清除')) loadContainers(); });
function setLive(on) {
  clearInterval(autoTimer);
  $('chkAutoC').checked = on;
  try { localStorage.setItem('live', on ? '1' : '0'); } catch {}
  if (on) autoTimer = setInterval(() => {
    if (document.hidden || serviceStarting || $('modalRoot').classList.contains('show') || $('popMenu')) return;
    if ($('tab-containers').classList.contains('active')) loadContainers();
  }, 5000);
}
$('chkAutoC').onchange = (e) => setLive(e.target.checked);

// ================= 映像 =================
let imageCache = [];
const imgCfg = (r) => r.configuration || {};
const imgId = (r) => pick(r, 'id', 'ID', 'digest', 'Digest');
const imgName = (r) => pick(imgCfg(r), 'name') || pick(r, 'name', 'Name', 'reference', 'Reference') || shortId(imgId(r));
const imgSize = (r) => { const v = (r.variants || []).find((x) => x.platform && x.platform.architecture === 'arm64') || (r.variants || [])[0]; return v ? v.size : pick(r, 'size', 'Size'); };
function splitRef(ref) {
  const s = shortImage(ref);
  const at = s.indexOf('@');
  if (at > 0) return { repo: s.slice(0, at), tag: s.slice(at + 1, at + 14) + '…' };
  const i = s.lastIndexOf(':'), slash = s.lastIndexOf('/');
  return i > slash && i > 0 ? { repo: s.slice(0, i), tag: s.slice(i + 1) } : { repo: s, tag: '' };
}
async function loadImages() {
  const el = $('listImages');
  if (!imageCache.length) el.innerHTML = skel(4);
  const [r] = await Promise.all([CAPI.execJson('container', ['image', 'list', '--format', 'json']), refreshContainerCache()]);
  if (r.code !== 0) { loadFail(el, r); return; }
  imageCache = toArr(r.data);
  drawImages(); updateCounts();
}
async function refreshContainerCache() {
  if (containerCache.length) return;
  const r = await CAPI.execJson('container', ['list', '--all', '--format', 'json']);
  if (r.code === 0) containerCache = toArr(r.data);
}
function drawImages() {
  const rows = filterRows(imageCache, $('qImages').value, [imgName, imgId]);
  setSub('subImages', imageCache.length ? `${imageCache.length} 個映像 · ${imageCache.filter((r) => containerCache.some((c) => cImage(c) === imgName(r))).length} 個使用中` : '還沒有映像');
  renderTable($('listImages'), [
    { label: '名稱', get: imgName, fmt: (v) => { const p = splitRef(v); return `<span class="nm" title="${esc(v)}">${esc(p.repo)}</span>${p.tag ? ' ' + chip(p.tag, 'accent') : ''}`; } },
    { label: '使用狀況', get: (r) => containerCache.filter((c) => cImage(c) === imgName(r)).length, fmt: (n) => (n ? chip(`${n} 個容器使用中`, 'green') : '<span class="faint">未使用</span>') },
    { label: '平台', get: archList, fmt: (v) => (v.length ? v.map(archChip).join(' ') : '<span class="faint">-</span>') },
    { label: '壓縮大小', get: (r) => fmtSize(imgSize(r)) },
    { label: '建立', get: (r) => ago(imgCfg(r).creationDate || pick(r, 'created', 'Created')) },
    { label: 'ID', get: (r) => shortId(imgId(r)), mono: true },
  ], rows, (r) => { const n = imgName(r); return ib('run', n, 'fa-play', '用這個映像執行容器', 'go') + ib('inspect', n, 'fa-circle-info', '詳細資料') + ib('more', n, 'fa-ellipsis', '更多'); },
  imageCache.length ? { icon: 'fa-magnifying-glass', title: '沒有符合的映像' } : { icon: 'fa-compact-disc', title: '還沒有任何映像', desc: '下載一個映像，或從檔案匯入。', cta: { label: '下載映像', icon: 'fa-cloud-arrow-down', fn: () => $('btnPull').click() } });
  bindActs($('listImages'), imageAction, () => [
    { act: 'push', icon: 'fa-cloud-arrow-up', label: '上傳到倉庫' },
    { act: 'tag', icon: 'fa-tag', label: '改標籤' },
    { act: 'save', icon: 'fa-file-zipper', label: '匯出成檔案' },
    '-',
    { act: 'del', icon: 'fa-trash', label: '刪除', danger: true },
  ]);
}
function imageAction(act, name) {
  const A = {
    run: () => { gotoTab('containers'); runCreateForm('run', { image: name }); },
    push: () => runStream(`上傳 ${name}`, 'container', ['image', 'push', name]),
    tag: () => formModal(`改標籤 · ${name}`, [{ key: 'target', label: '新名稱（含標籤）', placeholder: 'my-registry/my-app:v2' }], '確定', async (v) => {
      if (!v.target) return toast('請填新名稱', 'err');
      closeModal(); if (await runOk(['image', 'tag', name, v.target], '已改標籤')) loadImages();
    }),
    save: async () => { const p = await CAPI.saveFile(name.replace(/[^a-zA-Z0-9._-]+/g, '_') + '.tar'); if (p) runStream(`匯出 ${name}`, 'container', ['image', 'save', '--output', p, name]); },
    inspect: async () => { const r = await CAPI.exec('container', ['image', 'inspect', name]); r.code === 0 ? showJson(`詳細資料 · ${name}`, tryJson(r.stdout)) : toast('失敗：' + r.stderr, 'err'); },
    del: () => confirmBox('刪除映像', `確定刪除 <b>${esc(name)}</b>？`, '刪除', async () => { if (await runOk(['image', 'delete', name], '已刪除')) loadImages(); }),
  };
  (A[act] || (() => {}))();
}
$('btnRefreshI').onclick = loadImages;
$('qImages').oninput = drawImages;
$('btnPull').onclick = () => formModal('下載映像', [
  { key: 'ref', label: '映像位置 *', placeholder: 'docker.io/library/alpine:latest' },
  { key: 'platform', label: '指定平台（可空）', placeholder: 'linux/arm64' },
], '下載', async (v) => {
  if (!v.ref) return toast('請填映像位置', 'err');
  closeModal();
  const args = ['image', 'pull', v.ref];
  if (v.platform) args.push('--platform', v.platform);
  runStream(`下載 ${v.ref}`, 'container', args);
});
$('btnLoadImg').onclick = async () => {
  const p = await CAPI.pickFile([{ name: '映像檔', extensions: ['tar', 'tar.gz'] }]);
  if (p) runStream('匯入映像', 'container', ['image', 'load', '--input', p]);
};
$('btnPruneI').onclick = () => confirmBox('清除無用映像', '把沒被任何容器使用的映像刪掉？', '清除', async () => { if (await runOk(['image', 'prune', '--all'], '已清除')) loadImages(); });

// ================= 儲存空間 =================
let volCache = [];
const volCfg = (r) => r.configuration || {};
const volName = (r) => pick(volCfg(r), 'name') || pick(r, 'name', 'Name', 'id', 'ID');
async function loadVolumes() {
  const el = $('listVolumes');
  if (!volCache.length) el.innerHTML = skel(3);
  const [r] = await Promise.all([CAPI.execJson('container', ['volume', 'list', '--format', 'json']), refreshContainerCache()]);
  if (r.code !== 0) { loadFail(el, r); return; }
  volCache = toArr(r.data);
  setSub('subVolumes', volCache.length ? `${volCache.length} 個儲存空間` : '還沒有儲存空間');
  updateCounts();
  renderTable(el, [
    { label: '名稱', get: volName, fmt: (v) => `<span class="nm">${esc(v)}</span>` },
    { label: '使用者', get: (r) => containerCache.filter((c) => cMounts(c).some((m) => mountName(m) === volName(r))).map(cName), fmt: (a) => (a.length ? a.map((n) => chip(n)).join(' ') : '<span class="faint">未使用</span>') },
    { label: '容量上限', get: (r) => fmtSize(volCfg(r).sizeInBytes || pick(r, 'size', 'Size')) },
    { label: '格式', get: (r) => volCfg(r).format || '', fmt: (v) => (v ? chip(v, 'mono') : '') },
    { label: '建立', get: (r) => ago(volCfg(r).creationDate || pick(r, 'created', 'Created')) },
  ], volCache, (r) => { const n = volName(r); return ib('inspect', n, 'fa-circle-info', '詳細資料') + ib('del', n, 'fa-trash', '刪除', 'danger'); },
  { icon: 'fa-hard-drive', title: '還沒有儲存空間', desc: '儲存空間讓容器的資料在刪除後仍然保留。', cta: { label: '新增儲存空間', icon: 'fa-plus', fn: () => $('btnVolCreate').click() } });
  bindActs(el, volumeAction, () => []);
}
function volumeAction(act, name) {
  if (act === 'inspect') return (async () => { const r = await CAPI.exec('container', ['volume', 'inspect', name]); r.code === 0 ? showJson(`詳細資料 · ${name}`, tryJson(r.stdout)) : toast('失敗：' + r.stderr, 'err'); })();
  confirmBox('刪除儲存空間', `確定刪除 <b>${esc(name)}</b>？裡面的資料會永久消失。`, '刪除', async () => { if (await runOk(['volume', 'delete', name], '已刪除')) loadVolumes(); });
}
$('btnRefreshV').onclick = loadVolumes;
$('btnVolCreate').onclick = () => formModal('新增儲存空間', [
  { key: 'name', label: '名稱 *', placeholder: 'mydata' },
  { key: 'size', label: '大小（可空）', placeholder: '10G' },
  { key: 'label', label: '標籤（每行一組，可空）', type: 'textarea', rows: 2, placeholder: 'team=web' },
], '新增', async (v) => {
  if (!v.name) return toast('請填名稱', 'err');
  const args = ['volume', 'create'];
  if (v.size) args.push('-s', v.size);
  multiLines(v.label).forEach((l) => args.push('--label', l));
  args.push(v.name);
  closeModal(); if (await runOk(args, '已新增')) loadVolumes();
});
$('btnVolPrune').onclick = () => confirmBox('清除無用空間', '把沒有被容器使用的儲存空間刪掉？', '清除', async () => { if (await runOk(['volume', 'prune'], '已清除')) loadVolumes(); });

// ================= 網路 =================
let netCache = [];
const netCfg = (r) => r.configuration || {};
const netName = (r) => pick(netCfg(r), 'name') || pick(r, 'name', 'Name', 'id', 'ID');
const netBuiltin = (r) => (netCfg(r).labels || {})['com.apple.container.resource.role'] === 'builtin';
async function loadNetworks() {
  const el = $('listNetworks');
  if (!netCache.length) el.innerHTML = skel(2);
  const [r] = await Promise.all([CAPI.execJson('container', ['network', 'list', '--format', 'json']), refreshContainerCache()]);
  if (r.code !== 0) { loadFail(el, r); return; }
  netCache = toArr(r.data);
  setSub('subNetworks', netCache.length ? `${netCache.length} 個網路` : '還沒有網路');
  updateCounts();
  renderTable(el, [
    { label: '名稱', get: netName, fmt: (v, r) => `<span class="nm">${esc(v)}</span>${netBuiltin(r) ? ' ' + chip('內建', 'accent') : ''}` },
    { label: '模式', get: (r) => netCfg(r).mode || pick(r, 'mode', 'Mode', 'driver'), fmt: (v) => (v ? chip(v) : '') },
    { label: '網段', get: (r) => (r.status || {}).ipv4Subnet || pick(r, 'subnet', 'Subnet'), mono: true },
    { label: '閘道', get: (r) => (r.status || {}).ipv4Gateway, mono: true },
    { label: '已連接容器', get: (r) => containerCache.filter((c) => cNetNames(c).includes(netName(r))).map(cName), fmt: (a) => (a.length ? a.map((n) => chip(n)).join(' ') : '<span class="faint">無</span>') },
  ], netCache, (r) => { const n = netName(r); return ib('inspect', n, 'fa-circle-info', '詳細資料') + ib('del', n, 'fa-trash', netBuiltin(r) ? '內建網路無法刪除' : '刪除', 'danger', netBuiltin(r)); },
  { icon: 'fa-network-wired', title: '還沒有網路', cta: { label: '新增網路', icon: 'fa-plus', fn: () => $('btnNetCreate').click() } });
  bindActs(el, networkAction, () => []);
}
function networkAction(act, name) {
  if (act === 'inspect') return (async () => { const r = await CAPI.exec('container', ['network', 'inspect', name]); r.code === 0 ? showJson(`詳細資料 · ${name}`, tryJson(r.stdout)) : toast('失敗：' + r.stderr, 'err'); })();
  confirmBox('刪除網路', `確定刪除 <b>${esc(name)}</b>？`, '刪除', async () => { if (await runOk(['network', 'delete', name], '已刪除')) loadNetworks(); });
}
$('btnRefreshN').onclick = loadNetworks;
$('btnNetCreate').onclick = () => formModal('新增網路', [
  { key: 'name', label: '名稱 *', placeholder: 'mynet' },
  { key: 'subnet', label: '網段（可空）', placeholder: '192.168.100.0/24' },
  { key: 'internal', label: '僅本機內部網路', type: 'check' },
  { key: 'label', label: '標籤（每行一組，可空）', type: 'textarea', rows: 2, placeholder: 'team=web' },
], '新增', async (v) => {
  if (!v.name) return toast('請填名稱', 'err');
  const args = ['network', 'create'];
  if (v.subnet) args.push('--subnet', v.subnet);
  if (v.internal) args.push('--internal');
  multiLines(v.label).forEach((l) => args.push('--label', l));
  args.push(v.name);
  closeModal(); if (await runOk(args, '已新增')) loadNetworks();
});
$('btnNetPrune').onclick = () => confirmBox('清除無用網路', '把沒有被容器連接的網路刪掉？', '清除', async () => { if (await runOk(['network', 'prune'], '已清除')) loadNetworks(); });

// ================= 虛擬機 =================
let machCache = [];
const machId = (r) => pick(r, 'id', 'ID', 'name', 'Name');
async function loadMachines() {
  const el = $('listMachines');
  const r = await CAPI.execJson('container', ['machine', 'list', '--format', 'json']);
  if (r.code !== 0) { loadFail(el, r); return; }
  machCache = toArr(r.data);
  setSub('subMachines', machCache.length ? `${machCache.length} 台虛擬機` : '完整的 Linux 虛擬機，適合需要 systemd 的工作');
  updateCounts();
  renderTable(el, [
    { label: '名稱', get: (r) => pick(r, 'name', 'Name') || shortId(machId(r)), fmt: (v, r) => `<span class="nm">${esc(v)}</span>${pick(r, 'default', 'Default') ? ' <i class="fa-solid fa-star fav" title="預設虛擬機"></i>' : ''}` },
    { label: '狀態', get: (r) => pick(r, 'status', 'Status', 'state', 'State') || ((r.status || {}).state || ''), pill: true },
    { label: 'CPU', get: (r) => pick(r, 'cpus', 'CPUs') },
    { label: '記憶體', get: (r) => pick(r, 'memory', 'Memory') },
  ], machCache, (r) => { const n = machId(r); return ib('shell', n, 'fa-terminal', '在虛擬機執行指令') + ib('logs', n, 'fa-align-left', '日誌') + ib('more', n, 'fa-ellipsis', '更多'); },
  { icon: 'fa-desktop', title: '還沒有虛擬機', desc: '虛擬機是完整的 Linux 系統，不同於一般容器。', cta: { label: '新增虛擬機', icon: 'fa-plus', fn: () => $('btnMachCreate').click() } });
  bindActs(el, machineAction, () => [
    { act: 'inspect', icon: 'fa-circle-info', label: '詳細資料' },
    { act: 'set', icon: 'fa-sliders', label: '調整設定' },
    { act: 'default', icon: 'fa-star', label: '設為預設' },
    { act: 'stop', icon: 'fa-stop', label: '停止' },
    '-',
    { act: 'del', icon: 'fa-trash', label: '刪除', danger: true },
  ]);
}
function machineAction(act, id) {
  const A = {
    shell: () => formModal(`在虛擬機執行 · ${id}`, [{ key: 'cmd', label: '指令（空白＝登入殼層）', placeholder: 'uname -a' }], '執行', async (v) => {
      closeModal();
      const args = ['machine', 'run', '--name', id];
      if (v.cmd) args.push(...v.cmd.split(/\s+/));
      runStream(`虛擬機 ${id}`, 'container', args);
    }),
    logs: () => runStream(`虛擬機日誌 · ${id}`, 'container', ['machine', 'logs', id]),
    inspect: async () => { const r = await CAPI.exec('container', ['machine', 'inspect', id]); r.code === 0 ? showJson(`詳細資料 · ${id}`, tryJson(r.stdout)) : toast('失敗：' + r.stderr, 'err'); },
    set: () => formModal(`調整設定 · ${id}（重啟後生效）`, [
      { key: 'cpus', label: 'CPU 數', placeholder: '4', half: true },
      { key: 'memory', label: '記憶體', placeholder: '8G', half: true },
      { key: 'home', label: '家目錄掛載', type: 'select', options: ['', 'ro', 'rw', 'none'] },
    ], '套用', async (v) => {
      const sets = [];
      if (v.cpus) sets.push(`cpus=${v.cpus}`);
      if (v.memory) sets.push(`memory=${v.memory}`);
      if (v.home) sets.push(`home-mount=${v.home}`);
      if (!sets.length) return toast('至少填一項', 'err');
      closeModal(); if (await runOk(['machine', 'set', '--name', id, ...sets], '已套用（重啟後生效）')) loadMachines();
    }),
    stop: async () => { if (await runOk(['machine', 'stop', id], '已停止')) loadMachines(); },
    default: async () => { if (await runOk(['machine', 'set-default', id], '已設為預設')) loadMachines(); },
    del: () => confirmBox('刪除虛擬機', `確定刪除 <b>${esc(id)}</b>？`, '刪除', async () => { if (await runOk(['machine', 'delete', id], '已刪除')) loadMachines(); }),
  };
  (A[act] || (() => {}))();
}
$('btnRefreshM').onclick = loadMachines;
$('btnMachCreate').onclick = () => formModal('新增虛擬機', [
  { key: 'image', label: '映像 *', value: 'alpine:3.22', half: true },
  { key: 'name', label: '名稱', placeholder: 'my-machine', half: true },
  { key: 'cpus', label: 'CPU 數', placeholder: '4', half: true },
  { key: 'memory', label: '記憶體', placeholder: '8G', half: true },
  { key: 'home', label: '家目錄掛載', type: 'select', options: ['rw', 'ro', 'none'] },
  { key: 'setDefault', label: '設為預設虛擬機', type: 'check' },
  { key: 'noBoot', label: '先不要開機', type: 'check' },
], '新增', async (v) => {
  if (!v.image) return toast('請填映像', 'err');
  const args = ['machine', 'create'];
  if (v.name) args.push('--name', v.name);
  if (v.cpus) args.push('--cpus', v.cpus);
  if (v.memory) args.push('--memory', v.memory);
  if (v.home) args.push('--home-mount', v.home);
  if (v.setDefault) args.push('--set-default');
  if (v.noBoot) args.push('--no-boot');
  args.push(v.image);
  closeModal(); runStream(`新增虛擬機 ${v.image}`, 'container', args);
  setTimeout(loadMachines, 4000);
});

// ================= 倉庫登入 =================
const regHost = (x) => (typeof x === 'string' ? x : pick(x, 'server', 'Server', 'registry', 'Registry', 'host', 'Host', 'hostname', 'name'));
async function loadRegistry() {
  const el = $('listRegistry');
  const r = await CAPI.execJson('container', ['registry', 'list', '--format', 'json']);
  if (r.code !== 0) { loadFail(el, r); return; }
  const rows = toArr(r.data);
  renderTable(el, [
    { label: '倉庫', get: regHost, fmt: (v) => `<span class="nm">${esc(v)}</span>` },
    { label: '帳號', get: (x) => (typeof x === 'string' ? '' : pick(x, 'username', 'Username', 'user')) },
  ], rows, (x) => ib('logout', regHost(x), 'fa-right-from-bracket', '登出', 'danger'),
  { icon: 'fa-key', title: '尚未登入任何倉庫', desc: '登入後才能下載或上傳私有映像。', cta: { label: '登入倉庫', icon: 'fa-right-to-bracket', fn: () => $('btnRegLogin').click() } });
  bindActs(el, (a, id) => confirmBox('登出', `登出 <b>${esc(id)}</b>？`, '登出', async () => { if (await runOk(['registry', 'logout', id], '已登出')) loadRegistry(); }), () => []);
}
$('btnRefreshR').onclick = loadRegistry;
$('btnRegInfo').onclick = () => popInfo($('btnRegInfo'), `
  <div class="fsect">是什麼</div><p>登入存放映像的倉庫，取得存取憑證後才能下載或上傳映像。</p>
  <div class="fsect">何時需要</div><p>下載或上傳私有映像時，例如 Docker Hub 私有映像、GHCR 或公司內部倉庫；公開映像通常免登入。</p>
  <div class="fsect">欄位說明</div><p>倉庫位址（如 <code>docker.io</code>）、帳號，以及密碼或存取權杖。</p>
  <div class="fsect">安全</div><p>密碼以 <code>--password-stdin</code> 傳送，不會出現在程序參數中。</p>
  <div class="fsect">登入後</div><p>本頁可查看已登入的倉庫，並逐筆登出。</p>`);
$('btnRegLogin').onclick = () => formModal('登入倉庫', [
  { key: 'server', label: '倉庫位址 *', placeholder: 'docker.io' },
  { key: 'user', label: '帳號', half: true },
  { key: 'pass', label: '密碼', type: 'password', half: true },
], '登入', async (v) => {
  if (!v.server) return toast('請填倉庫位址', 'err');
  closeModal();
  // 密碼走 stdin，避免出現在程序列表上
  if (termSession) await CAPI.kill(termSession);
  termCleanup(); $('termOut').innerHTML = '';
  termShow(`登入 ${v.server}`);
  const args = ['registry', 'login', '--password-stdin'];
  if (v.user) args.push('--username', v.user);
  args.push(v.server);
  const id = await CAPI.spawn('container', args);
  termSession = id;
  if (v.pass) await CAPI.write(id, v.pass + '\n');
  else termAppend('(未填密碼，請在下方輸入後 Enter)\n', 'dim');
  termOffs.push(CAPI.onData(({ id: sid, data }) => { if (sid === id) termAppend(data); }));
  termOffs.push(CAPI.onExit(({ id: sid, code }) => { if (sid !== id) return; termAppend(`\n[結束，代碼 ${code}]\n`, 'dim'); termCleanup(); loadRegistry(); }));
});

// ================= 建置 =================
let buildVals = { context: '', file: '', tag: '', platform: '', target: '', buildArg: '', noCache: false, pull: false };
function loadBuildPane() {
  const v = buildVals;
  $('buildPane').innerHTML = `<div class="panel pad build-card">
      <div class="fsect">來源</div>
      <div class="field"><label>專案目錄（含 Dockerfile）</label><div class="row"><input type="text" id="bdCtx" value="${esc(v.context)}" placeholder="/path/to/project" spellcheck="false"><button class="btn" id="bdPickCtx"><i class="fa-solid fa-folder-open"></i>選擇</button></div></div>
      <div class="field"><label>Dockerfile 路徑（可空，預設在目錄下找）</label><div class="row"><input type="text" id="bdFile" value="${esc(v.file)}" spellcheck="false"><button class="btn" id="bdPickFile"><i class="fa-solid fa-file"></i>選擇</button></div></div>
      <div class="fsect">輸出</div>
      <div class="grid2">
        <div class="field"><label>映像標籤（-t）</label><input type="text" id="bdTag" value="${esc(v.tag)}" placeholder="my-app:latest" spellcheck="false"></div>
        <div class="field"><label>平台（--platform）</label><input type="text" id="bdPlat" value="${esc(v.platform)}" placeholder="linux/arm64" spellcheck="false"></div>
        <div class="field"><label>建置階段（--target）</label><input type="text" id="bdTarget" value="${esc(v.target)}" placeholder="runner" spellcheck="false"></div>
      </div>
      <div class="field"><label>建置參數（每行一組 key=value）</label><textarea id="bdArg" rows="2" placeholder="VERSION=1.0" spellcheck="false">${esc(v.buildArg)}</textarea></div>
      <div class="fsect">選項</div>
      <div class="checks">
        <label><input type="checkbox" id="bdNoCache" ${v.noCache ? 'checked' : ''}> 不使用快取</label>
        <label><input type="checkbox" id="bdPull" ${v.pull ? 'checked' : ''}> 先拉最新基底映像</label>
      </div>
    </div>`;
  $('bdPickCtx').onclick = async () => { const p = await CAPI.pickDir(); if (p) $('bdCtx').value = p; };
  $('bdPickFile').onclick = async () => { const p = await CAPI.pickFile(); if (p) $('bdFile').value = p; };
  refreshBuilder();
}
function syncBuildVals() {
  buildVals = { context: $('bdCtx').value.trim(), file: $('bdFile').value.trim(), tag: $('bdTag').value.trim(), platform: $('bdPlat').value.trim(), target: $('bdTarget').value.trim(), buildArg: $('bdArg').value.trim(), noCache: $('bdNoCache').checked, pull: $('bdPull').checked };
}
$('btnBuild').onclick = () => {
  if ($('bdCtx')) syncBuildVals();
  const v = buildVals;
  if (!v.context) return toast('請先選擇專案目錄', 'err');
  const args = ['build'];
  if (v.file) args.push('--file', v.file);
  if (v.tag) args.push('--tag', v.tag);
  if (v.platform) args.push('--platform', v.platform);
  if (v.target) args.push('--target', v.target);
  multiLines(v.buildArg).forEach((a) => args.push('--build-arg', a));
  if (v.noCache) args.push('--no-cache');
  if (v.pull) args.push('--pull');
  args.push('--progress', 'plain');
  args.push(v.context);
  runStream('建置映像', 'container', args, { cwd: v.context });
};
async function refreshBuilder() {
  const r = await CAPI.exec('container', ['builder', 'status']);
  const line = r.code === 0 ? (r.stdout.trim().split('\n')[0] || '') : '';
  const run = /running/i.test(line) && !/not running/i.test(line);
  const el = $('builderStatus');
  el.className = 'chip ' + (run ? 'green' : '');
  el.innerHTML = `<span class="sdot ${run ? 'green' : ''}"></span>建置器：${run ? '執行中' : line ? '未執行' : '未知'}`;
}
$('btnBuilderRefresh').onclick = refreshBuilder;
$('btnBuilderStart').onclick = () => runStream('啟動建置器', 'container', ['builder', 'start']);
$('btnBuilderStop').onclick = async () => { if (await runOk(['builder', 'stop'], '建置器已停止')) refreshBuilder(); };
$('btnBuilderDel').onclick = () => confirmBox('刪除建置器', '確定刪除建置器？下次建置會重新建立。', '刪除', async () => { if (await runOk(['builder', 'delete'], '已刪除')) refreshBuilder(); });

// ================= 叢集 =================
async function loadCluster() {
  const el = $('listCluster');
  const r = await CAPI.execJson('container', ['cluster', 'list', '--format', 'json']);
  if (r.code !== 0 || !r.data) {
    const t = await CAPI.exec('container', ['cluster', 'list']);
    if (t.code === 0 && t.stdout.trim()) { el.innerHTML = `<pre class="json">${esc(t.stdout)}</pre>`; return; }
    return emptyState(el, { icon: 'fa-dharmachakra', title: '還沒有叢集', desc: '叢集是實驗功能。新增後可寫出 kubeconfig 給 kubectl 使用。', cta: { label: '新增叢集', icon: 'fa-plus', fn: () => $('btnClusterCreate').click() } });
  }
  const rows = toArr(r.data);
  const nm = (x) => (typeof x === 'string' ? x : pick(x, 'name', 'Name', 'id'));
  renderTable(el, [
    { label: '名稱', get: nm, fmt: (v) => `<span class="nm">${esc(v)}</span>` },
    { label: '狀態', get: (x) => (typeof x === 'string' ? '' : pick(x, 'status', 'Status', 'state')), pill: true },
    { label: '節點', get: (x) => (typeof x === 'string' ? '' : pick(x, 'nodes', 'Nodes', 'workers')) },
  ], rows, (x) => ib('cfg', nm(x), 'fa-file-export', '寫出 kubeconfig') + ib('del', nm(x), 'fa-trash', '刪除', 'danger'),
  { icon: 'fa-dharmachakra', title: '還沒有叢集', desc: '叢集是實驗功能。', cta: { label: '新增叢集', icon: 'fa-plus', fn: () => $('btnClusterCreate').click() } });
  bindActs(el, clusterAction, () => []);
}
function clusterAction(act, name) {
  if (act === 'del') return confirmBox('刪除叢集', `確定刪除 <b>${esc(name)}</b>？`, '刪除', async () => { if (await runOk(['cluster', 'delete', '--name', name], '已刪除')) loadCluster(); });
  formModal(`寫出設定 · ${name}`, [{ key: 'path', label: '存到哪裡', value: '', placeholder: '~/.kube/config' }], '寫出', async (v) => {
    const args = ['cluster', 'write-config', '--name', name];
    if (v.path) args.push('--kubeconfig', v.path);
    closeModal(); if (await runOk(args, '已寫出')) loadCluster();
  });
}
$('btnRefreshK').onclick = loadCluster;
$('btnClusterCreate').onclick = () => formModal('新增叢集', [
  { key: 'name', label: '名稱 *', placeholder: 'my-cluster' },
  { key: 'workers', label: '工作節點數', placeholder: '1' },
  { key: 'shared', label: '共用本機映像庫', type: 'check', value: true },
], '新增', async (v) => {
  if (!v.name) return toast('請填名稱', 'err');
  const args = ['cluster', 'create', '--name', v.name];
  if (v.workers) args.push('--workers', v.workers);
  if (v.shared) args.push('--shared-image-store');
  closeModal(); runStream(`新增叢集 ${v.name}`, 'container', args);
});

// ================= 系統 =================
function parseToml(t) {
  const out = []; let cur = null;
  String(t || '').split('\n').forEach((l) => {
    l = l.trim(); if (!l) return;
    const s = l.match(/^\[(.+)\]$/);
    if (s) { cur = { name: s[1], items: [] }; out.push(cur); return; }
    const kv = l.match(/^([^=]+?)\s*=\s*(.*)$/);
    if (kv && cur) cur.items.push([kv[1], kv[2].replace(/^"(.*)"$/, '$1')]);
  });
  return out;
}
// ---- 系統屬性：把原始設定翻成看得懂的說明 ----
const fmtMem = (v) => {
  const m = String(v).match(/^(\d+(?:\.\d+)?)\s*([kmgt]?)i?b?$/i);
  if (!m) return v;
  const n = parseFloat(m[1]) * { '': 1, k: 1024, m: 1024 ** 2, g: 1024 ** 3, t: 1024 ** 4 }[m[2].toLowerCase()];
  return fmtSize(n).replace('.0 ', ' ');
};
const asCores = (v) => `${v} 核心`;
const asSwitch = (v) => (v === 'true' ? '<span class="chip green">開啟</span>' : '<span class="chip">關閉</span>');
const asImage = (v) => { const p = splitRef(v); return `<span class="mono" title="${esc(v)}">${esc(p.repo.replace(/^ghcr\.io\//, ''))}</span>${p.tag ? ' ' + chip(p.tag, 'accent') : ''}`; };
const asCopy = (v, show) => `<span class="chip mono copy" data-copy="${esc(v)}" title="點擊複製完整內容">${esc(show)}</span>`;
const PROP_META = {
  container: { icon: 'fa-boxes-stacked', color: '#0a74f0', title: '容器預設值', desc: '建立容器時沒有另外指定，就用這裡的資源', keys: {
    cpus: ['CPU 核心數', '每個新容器分到幾個虛擬核心', asCores],
    memory: ['記憶體上限', '每個新容器最多能用多少記憶體', fmtMem] } },
  machine: { icon: 'fa-desktop', color: '#4a5fd8', title: '虛擬機預設值', desc: '建立虛擬機時沒有另外指定，就用這裡的設定', keys: {
    cpus: ['CPU 核心數', '每台新虛擬機分到幾個虛擬核心', asCores],
    memory: ['記憶體上限', '每台新虛擬機最多能用多少記憶體', fmtMem],
    homeMount: ['家目錄共享', '虛擬機能不能存取你 Mac 的家目錄', (v) => ({ rw: '可讀寫', ro: '唯讀', none: '不共享' }[v] || v)],
    virtualization: ['巢狀虛擬化', '允許在虛擬機裡再執行虛擬機', asSwitch] } },
  build: { icon: 'fa-hammer', color: '#e5484d', title: '建置器', desc: '「建置」分頁用來建立映像的背景工具', keys: {
    cpus: ['CPU 核心數', '建置時使用的核心數', asCores],
    memory: ['記憶體上限', '建置時最多能用多少記憶體', fmtMem],
    rosetta: ['Rosetta 轉譯', '建置 x86 映像時用 Apple 的轉譯加速', asSwitch],
    image: ['建置器映像', '建置器本身使用的映像版本', asImage] } },
  registry: { icon: 'fa-warehouse', color: '#d6479a', title: '映像倉庫', desc: '下載映像時的預設來源', keys: {
    domain: ['預設倉庫', '只寫映像名稱（例如 nginx）時，會到這個倉庫下載', (v) => `<span class="mono">${esc(v)}</span>`] } },
  kernel: { icon: 'fa-microchip', color: '#8e55f0', title: 'Linux 核心', desc: '所有容器共用的 Linux 核心', keys: {
    binaryPath: ['核心檔案', '目前使用的核心版本', (v) => `<span class="mono" title="${esc(v)}">${esc(v.split('/').pop())}</span>`],
    url: ['下載來源', '核心是從這裡下載的', (v) => asCopy(v, v.split('/').pop() || v)],
    digest: ['校驗碼', '用來確認核心檔案沒有被改過', (v) => asCopy(v, v.replace(/^sha256:/, '').slice(0, 12) + '…')] } },
  vminit: { icon: 'fa-power-off', color: '#12a594', title: '容器啟動程式', desc: '每個容器開機時最先執行的小程式', keys: {
    image: ['映像', '啟動程式所用的映像版本', asImage] } },
  dns: { icon: 'fa-globe', color: '#326ce5', title: 'DNS 網域', desc: '容器之間用名稱互相連線的網域' },
  network: { icon: 'fa-network-wired', color: '#12a594', title: '網路', desc: '網路相關的全域設定' },
};
function propsHtml(props, raw) {
  const empty = [];
  const order = Object.keys(PROP_META);
  const cards = [...props].sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name)).map((p) => {
    const meta = PROP_META[p.name] || { icon: 'fa-sliders', color: 'var(--accent)', title: p.name, desc: '', keys: {} };
    if (!p.items.length) { empty.push(meta.title); return ''; }
    const rows = p.items.map(([k, v]) => {
      const [label, desc, fmt] = (meta.keys || {})[k] || [k, '', null];
      return `<div class="prow"><div class="pl"><b>${esc(label)}</b>${desc ? `<small>${esc(desc)}</small>` : ''}</div><div class="pv">${fmt ? fmt(v) : `<span class="mono">${esc(v)}</span>`}</div></div>`;
    }).join('');
    return `<div class="panel pcard"><div class="phead"><span class="pico" style="--c:${meta.color}"><i class="fa-solid ${meta.icon}"></i></span><div><b>${esc(meta.title)}</b>${meta.desc ? `<small>${esc(meta.desc)}</small>` : ''}</div></div>${rows}</div>`;
  }).join('');
  return `<div class="sect">系統屬性</div><div class="cols2 pgrid">${cards}</div>
    ${empty.length ? `<div class="faint" style="font-size:12px;margin:2px 0 10px">以下項目目前使用預設值，沒有自訂設定：${esc(empty.join('、'))}</div>` : ''}
    <details class="rawfold"><summary>查看原始設定內容</summary><pre class="json">${esc(raw)}</pre></details>`;
}
async function loadSystem() {
  const el = $('sysPane');
  if (!el.innerHTML) el.innerHTML = skel(3);
  const [st, df, prop] = await Promise.all([
    CAPI.execJson('container', ['system', 'status', '--format', 'json']),
    CAPI.execJson('container', ['system', 'df', '--format', 'json']),
    CAPI.exec('container', ['system', 'property', 'list']),
  ]);
  const S = st.data || {}, host = S.host || {}, cli = S.client || {}, paths = S.paths || {};
  const stat = String(S.status || (st.code === 0 ? 'running' : 'stopped'));
  const D = df.data || {};
  const kinds = [['images', '映像', 'var(--accent)'], ['containers', '容器', '#8e55f0'], ['volumes', '儲存空間', '#e8890c']];
  const maxB = Math.max(1, ...kinds.map(([k]) => (D[k] || {}).sizeInBytes || 0));
  const store = kinds.filter(([k]) => D[k]).map(([k, n, c]) => {
    const d = D[k], used = d.sizeInBytes || 0, rec = d.reclaimable || 0;
    return `<div class="row"><span class="n">${n}</span><div class="bar stack" title="可回收 ${fmtSize(rec)}"><i style="width:${((used - rec) / maxB) * 100}%;background:${c}"></i><i style="width:${(rec / maxB) * 100}%;background:${c};opacity:.35"></i></div><span class="r">${fmtSize(used)} · ${d.active}/${d.total} 使用中${rec ? ` · 可回收 ${fmtSize(rec)}` : ''}</span></div>`;
  }).join('');
  const props = parseToml(prop.code === 0 ? prop.stdout : '');
  el.innerHTML = `<div class="stats">
      <div class="stat" style="--c:${stateKind(stat) === 'green' ? 'var(--green)' : 'var(--red)'}"><div class="k"><i class="fa-solid fa-power-off"></i>背景服務</div><div class="v" style="font-size:18px">${esc(STATE_ZH[stat] || stat)}</div><div class="s">${esc((S.server || {}).appName || '')} ${esc((S.server || {}).version || '')}</div></div>
      <div class="stat" style="--c:var(--accent)"><div class="k"><i class="fa-solid fa-terminal"></i>CLI 版本</div><div class="v" style="font-size:18px">${esc(cli.version || '-')}</div><div class="s">${esc(cli.build || '')}</div></div>
      <div class="stat" style="--c:#8e55f0"><div class="k"><i class="fa-solid fa-laptop"></i>主機</div><div class="v" style="font-size:18px">${esc(host.architecture || '-')} · ${host.cpus || '-'} 核</div><div class="s">${esc(host.operatingSystem || '')}</div></div>
      <div class="stat" style="--c:#12a594"><div class="k"><i class="fa-solid fa-folder-tree"></i>資料位置</div><div class="v mono" style="font-size:11.5px;font-weight:500;margin-top:9px;word-break:break-all">${esc(paths.appRoot || '-')}</div></div>
    </div>
    <div class="fsect" style="margin-top:6px">快速操作</div>
    <div class="builder-bar" style="margin:8px 0 4px">
      <button class="btn small" id="sysLogs"><i class="fa-solid fa-scroll"></i>系統日誌</button>
      <button class="btn small" id="sysDns"><i class="fa-solid fa-globe"></i>DNS 網域</button>
      <button class="btn small" id="sysKernel"><i class="fa-solid fa-microchip"></i>核心設定</button>
      <button class="btn small" id="sysVer"><i class="fa-solid fa-circle-info"></i>版本資訊</button>
      <button class="btn small" id="sysUpd"><i class="fa-solid fa-circle-arrow-up"></i>檢查更新</button>
    </div>
    ${store ? `<div class="sect">儲存用量</div><div class="panel"><div class="store">${store}</div><div class="faint" style="font-size:11.5px;padding:2px 0 12px">淺色部分是可以清除回收的空間</div></div>` : ''}
    ${props.length ? propsHtml(props, prop.stdout) : ''}`;
  $('sysLogs').onclick = () => runStream('系統日誌', 'container', ['system', 'logs', '--last', '10m']);
  $('sysDns').onclick = async () => {
    const r = await CAPI.exec('container', ['system', 'dns', 'list']);
    showModal(`<header><h3>DNS 網域</h3>${XBTN}</header><div class="body">
      <pre class="json">${esc(r.code === 0 ? (r.stdout.trim() || '（沒有設定網域）') : r.stderr)}</pre>
      <div style="display:flex;gap:8px;margin-top:12px"><button class="btn small" id="dnsAdd"><i class="fa-solid fa-plus"></i>新增網域</button><button class="btn small danger" id="dnsDel"><i class="fa-solid fa-trash"></i>刪除網域</button></div>
      <div class="field" style="margin:8px 0 0"><div class="hint">新增／刪除需要管理員權限</div></div></div>
      <footer><button class="btn primary" data-close>關閉</button></footer>`, true);
    $('dnsAdd').onclick = () => formModal('新增 DNS 網域', [{ key: 'd', label: '網域名稱', placeholder: 'test' }], '新增', async (v) => {
      if (!v.d) return;
      closeModal(); await runOk(['system', 'dns', 'create', v.d], '已新增');
    });
    $('dnsDel').onclick = () => formModal('刪除 DNS 網域', [{ key: 'd', label: '網域名稱', placeholder: 'test' }], '刪除', async (v) => {
      if (!v.d) return;
      closeModal(); await runOk(['system', 'dns', 'delete', v.d], '已刪除');
    });
  };
  $('sysKernel').onclick = () => formModal('核心設定', [
    { key: 'rec', label: '安裝官方建議的核心', type: 'check', value: true },
    { key: 'path', label: '或指定核心檔案', file: true },
  ], '套用', async (v) => {
    closeModal();
    if (v.rec) await runOk(['system', 'kernel', 'set', '--recommended'], '已設定建議核心');
    else if (v.path) await runOk(['system', 'kernel', 'set', v.path], '已設定核心');
  });
  $('sysUpd').onclick = () => checkUpdate(true);
  $('sysVer').onclick = async () => { const r = await CAPI.exec('container', ['system', 'version']); showJson('版本資訊', r.stdout || r.stderr); };
}
$('btnRefreshS').onclick = loadSystem;
$('btnSysStart').onclick = () => runStream('啟動服務', 'container', ['system', 'start']);
$('btnSysStop').onclick = () => confirmBox('停止服務', '確定停止所有 container 服務？執行中的容器也會一併停止。', '停止服務', async () => { runStream('停止服務', 'container', ['system', 'stop']); });

// ================= 選項 =================
// 登入時自動開啟 App 的狀態：來自 CAPI.loginGet()；切換開關後直接用 loginSet() 的結果更新，不重新查詢
let loginState = null;
const LOGIN_BLOCK_NOTE = {
  dev: '開發模式不支援，請用打包後的 App 設定',
  dmg: '請先把 App 搬進「應用程式」資料夾，再設定登入時自動開啟',
  translocated: 'macOS 正在以暫存位置執行本 App，請先把 App 搬進「應用程式」資料夾後重新打開',
};
const LOGIN_MANUAL_NOTE = '此版本未簽名，macOS 不允許 App 自行加入登入項目。請在系統設定的「登入時打開」加入本 App；加入後本頁無法自動偵測，以系統設定顯示為準。';
const OPEN_SYS_BTN = '<button class="btn small" id="optOpenSys"><i class="fa-solid fa-arrow-up-right-from-square"></i>開啟系統設定…</button>';
const optRow = (title, desc, ctrl) => `<div class="opt-row"><div class="opt-main"><b>${esc(title)}</b><small>${esc(desc)}</small></div><div class="opt-ctl">${ctrl}</div></div>`;
// 說明方塊：放在卡片內某一列下方或群組卡片下方；text 為空就整個不輸出
const optNote = (text, btn = '', id = '') => (text ? `<div class="opt-note"${id ? ` id="${id}"` : ''}><span>${esc(text)}</span>${btn}</div>` : '');
const optSwitch = (id, on, dis) => `<label class="switch"><input type="checkbox" id="${id}"${on ? ' checked' : ''}${dis ? ' disabled' : ''}></label>`;
function drawOptions() {
  const lg = loginState, svcOn = autoServiceOn(), blocked = lg.blocked;
  const rows = autoCtrGet().map((id) => containerCache.find((x) => cId(x) === id)).filter(Boolean); // 只列目前還存在的容器
  const approval = !blocked && lg.status === 'requires-approval';
  const manual = !blocked && !approval && !lg.enabled && lsGet('loginManual') === '1';
  const appNote = blocked ? LOGIN_BLOCK_NOTE[blocked.reason] : approval ? '已在系統設定中關閉，請到系統設定開啟' : manual ? LOGIN_MANUAL_NOTE : '';
  $('optPane').innerHTML = `<div class="opt-wrap">
    <div class="fsect">一般</div>
    <div class="panel opt-card">
      ${optRow('登入時自動開啟 App', '登入 macOS 時自動打開本 App', optSwitch('optAutoApp', lg.enabled, blocked))}
      ${optNote(appNote, approval || manual ? OPEN_SYS_BTN : '', 'optAppNote')}
    </div>
    <div class="fsect">啟動</div>
    <div class="panel opt-card">
      ${optRow('登入時自動啟動 Apple Container 服務', 'App 啟動時若服務沒在執行，自動執行 container system start；關閉 App 時不會停止服務', optSwitch('optAutoService', svcOn))}
      ${optRow('登入時自動啟動的容器', 'App 啟動時依序啟動這些容器；在容器的「⋯」選單或詳情面板加入', chip(rows.length + ' 個'))}
      ${rows.length ? rows.map((r) => { const k = stateKind(cState(r)); return `<div class="opt-ctr"><span class="sdot ${k === 'red' ? '' : k}"></span><span class="nm">${esc(cName(r))}</span><span class="faint opt-img" title="${esc(cImage(r))}">${esc(shortImage(cImage(r)))}</span>${statePill(cState(r))}${ib('autostart', cId(r), 'fa-xmark', '從名單移除')}</div>`; }).join('') : '<div class="opt-ctr faint">還沒有選擇容器。到「容器」分頁的「⋯」選單或詳情面板加入。</div>'}
    </div>
    ${!lg.enabled && (svcOn || rows.length) ? optNote('登入時自動執行需要先開啟「登入時自動開啟 App」。') : ''}
  </div>`;
  bindActs($('optPane'), containerAction, () => []);
  $('optAutoApp').onchange = async (e) => {
    const on = e.target.checked, r = await CAPI.loginSet(on);
    if (on && !r.enabled) lsSet('loginManual', '1'); // 開不起來（未簽名）：改顯示手動設定的說明
    loginState = { ...loginState, enabled: r.enabled, status: r.status };
    drawOptions();
  };
  $('optAutoService').onchange = (e) => { lsSet('autoService', e.target.checked ? '1' : '0'); drawOptions(); };
  const openSys = $('optOpenSys');
  if (openSys) openSys.onclick = () => CAPI.openLoginSettings();
}
async function loadOptions() {
  const el = $('optPane');
  if (!el.innerHTML) el.innerHTML = skel(2);
  const [lg] = await Promise.all([CAPI.loginGet(), refreshContainerCache()]);
  loginState = lg;
  drawOptions();
}

// ================= 側欄數量 =================
function updateCounts() {
  const run = containerCache.filter(cRunning).length;
  setCount('containers', containerCache.length ? `${run}/${containerCache.length}` : '', run > 0);
  setCount('images', imageCache.length || '');
  setCount('volumes', volCache.length || '');
  setCount('networks', netCache.length || '');
  setCount('machines', machCache.length || '');
}

// 側欄底部的版本列：只顯示版本號，完整字串放在提示裡
function setVerFoot(full) {
  const v = verOf(full);
  $('verFoot').title = (full || '') + '\n點擊查看關於';
  $('verFoot').innerHTML = `<span class="fname"><i class="fa-solid fa-cube"></i>Apple Container</span>${v ? `<span class="fver">v${esc(v)}</span>` : '<span class="faint">未偵測</span>'}`;
}

// ================= 關於 =================
const REPO_URL = 'https://github.com/cplus02/apple_container_gui';
async function showAbout() {
  const info = (CAPI.appInfo && (await CAPI.appInfo())) || {};
  const link = (url, text) => `<a href="#" data-url="${esc(url)}">${esc(text)}</a>`;
  const row = (k, v) => `<div class="kv"><span>${esc(k)}</span><span>${v}</span></div>`;
  showModal(`<header><h3>關於</h3>${XBTN}</header><div class="body">
    <div class="about-top"><div class="logo"><i class="fa-solid fa-cube"></i></div><b>Apple Container 管理工具</b><span class="dim">版本 ${esc(info.version || '-')}</span><p class="dim">用圖形介面管理 Apple Container 的 macOS 桌面 App</p></div>
    ${row('作者', link('https://github.com/cplus02', 'cplus02'))}
    ${row('原始碼', link(REPO_URL, 'github.com/cplus02/apple_container_gui'))}
    ${row('下載與更新紀錄', link(REPO_URL + '/releases', 'Releases'))}
    ${row('回報問題', link(REPO_URL + '/issues', 'Issues'))}
    ${row('授權', link(REPO_URL + '/blob/main/LICENSE', 'MIT License'))}
    <div class="fsect" style="margin-top:18px">使用的開源元件</div>
    ${row('Electron', 'MIT')}
    ${row('Font Awesome Free', '圖示 CC BY 4.0 · 字型 SIL OFL 1.1 · 程式碼 MIT')}
    <p class="faint" style="font-size:11.5px;margin-top:14px">本工具為個人開發的第三方介面，與 Apple Inc. 無關；Apple 與 Apple Container 為其各自擁有者的商標或專案。</p></div>
    <footer><button class="btn primary" data-close>關閉</button></footer>`);
}
$('verFoot').onclick = showAbout;
document.addEventListener('click', (e) => { const a = e.target.closest('[data-url]'); if (a) { e.preventDefault(); CAPI.openUrl(a.dataset.url); } });

// ================= 檢查 Apple Container 新版 =================
const verOf = (t) => (String(t || '').match(/\d+(?:\.\d+){1,3}/) || [''])[0];
function cmpVer(a, b) {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
}
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
let updateInfo = null;
function paintUpdate() {
  const hide = !updateInfo || lsGet('updSkip') === updateInfo.latest;
  $('updBadge').hidden = hide;
  if (!hide) $('updTitle').textContent = `有新版 ${updateInfo.latest}`;
}
function showUpdateModal() {
  const u = updateInfo; if (!u) return;
  showModal(`<header><h3>Apple Container 有新版</h3>${XBTN}</header><div class="body">
    <div class="verflow"><span>${esc(u.current)}</span><i class="fa-solid fa-arrow-right"></i><span class="new">${esc(u.latest)}</span></div>
    ${u.published ? `<div class="dim" style="text-align:center;margin-bottom:8px">發佈於 ${esc(fmtDate(u.published))}</div>` : ''}
    ${u.body ? `<div class="relnotes">${esc(u.body)}</div>` : ''}
    <div class="field" style="margin:12px 0 0"><div class="hint">升級會透過 Homebrew 執行。升級後需要重新啟動服務才會生效，執行中的容器會短暫中斷，建議先確認沒有進行中的工作。</div></div></div>
    <footer><button class="btn ghost" id="updSkip">略過此版本</button><button class="btn" id="updNotes"><i class="fa-solid fa-arrow-up-right-from-square"></i>查看更新內容</button><button class="btn primary" id="updGo"><i class="fa-solid fa-beer-mug-empty"></i>用 Homebrew 升級</button></footer>`, true);
  $('updSkip').onclick = () => { lsSet('updSkip', u.latest); paintUpdate(); closeModal(); toast('之後不再提醒 ' + u.latest); };
  $('updNotes').onclick = () => CAPI.openUrl(u.url);
  $('updGo').onclick = () => {
    closeModal();
    runStream('升級 Apple Container', 'brew', ['upgrade', 'container'], {}, async (code) => {
      if (code !== 0) return toast('升級失敗，詳情請看終端輸出', 'err');
      ENV = await CAPI.checkEnv();
      setVerFoot(ENV.version);
      updateInfo = null; paintUpdate();
      toast('升級完成！請到「系統」按「停止服務」再「啟動服務」讓新版生效', 'ok');
    });
  };
}
// manual=true：使用者主動檢查（一定查、並給回饋）；否則 6 小時內用快取，避免頻繁打 GitHub
async function checkUpdate(manual) {
  const cur = verOf(ENV && ENV.version);
  if (!cur) return;
  let r = null;
  if (!manual) { try { const c = JSON.parse(lsGet('updCache') || 'null'); if (c && Date.now() - c.t < 6 * 3600e3) r = c.r; } catch {} }
  if (!r) {
    r = await CAPI.checkUpdate();
    if (r && r.ok) lsSet('updCache', JSON.stringify({ t: Date.now(), r }));
  }
  if (!r || !r.ok || !verOf(r.latest)) { if (manual) toast('無法檢查更新，請確認網路連線', 'err'); return; }
  const newer = cmpVer(verOf(r.latest), cur) > 0;
  const wasNew = updateInfo && updateInfo.latest === r.latest;
  updateInfo = newer ? { ...r, latest: verOf(r.latest), current: cur } : null;
  paintUpdate();
  if (newer && manual) showUpdateModal();
  else if (newer && !wasNew && lsGet('updSkip') !== updateInfo.latest) toast(`Apple Container 有新版 ${updateInfo.latest}，點左下角查看`);
  else if (!newer && manual) toast(`目前 ${cur} 已是最新版`, 'ok');
}
$('updBadge').onclick = showUpdateModal;

// ================= 啟動檢查 =================
async function boot() {
  const badge = $('envBadge'), txt = $('envText');
  $('listContainers').innerHTML = skel(4);
  let env = await CAPI.checkEnv();
  ENV = env;
  if (!env.installed) {
    badge.className = 'bad'; txt.textContent = '未安裝';
    $('installOverlay').classList.add('show');
    return;
  }
  $('installOverlay').classList.remove('show');
  setVerFoot(env.version);
  if (!env.running) { env = await ensureService(env); ENV = env; }
  if (env.running) {
    badge.className = 'ok'; txt.textContent = '服務運作中';
  } else {
    badge.className = 'bad'; txt.textContent = '服務未啟動';
    $('installIcon').className = 'big sleep'; $('installIcon').innerHTML = '<i class="fa-solid fa-moon"></i>';
    $('installTitle').textContent = '服務還沒啟動';
    $('installDesc').innerHTML = 'Apple Container 已安裝，但背景服務沒在執行。<br>按下面按鈕啟動，或手動執行：';
    $('installCmd').textContent = 'container system start';
    $('installNote2').style.display = 'none';
    $('btnAutoInstall').innerHTML = '<i class="fa-solid fa-play"></i>啟動服務';
    $('installOverlay').classList.add('show');
  }
  await loadContainers();
  await autostartContainers();
  loadImages(); loadVolumes(); loadNetworks(); loadMachines(); // 預先載入，切換分頁就有資料
  checkUpdate(false);
  setInterval(() => checkUpdate(false), 6 * 3600e3);
}

// 服務沒在執行時先等它自己起來（登入時 Homebrew 的 LaunchAgent 可能正在啟動服務）；
// 開了「登入時自動啟動服務」才主動執行 container system start（一律帶 --disable-kernel-install，避免 CLI 等待 stdin）
async function ensureService(env) {
  const badge = $('envBadge'), txt = $('envText');
  badge.className = 'wait'; txt.textContent = '服務啟動中…';
  serviceStarting = true;
  const auto = autoServiceOn();
  let ok = await waitService(auto ? 10000 : env.openedAtLogin ? 45000 : 8000);
  if (!ok && auto) {
    const r = await CAPI.exec('container', ['system', 'start', '--disable-kernel-install', '--timeout', '60']);
    ok = await waitService(r.code === 0 ? 65000 : 8000); // 指令失敗時只再等一下：apple/container#2489 —— 讀不到 stdin 會以 exit 1 結束，但服務其實已經起了
    if (!ok) toast('無法自動啟動服務：' + (r.stderr || r.error || r.stdout || '未知錯誤').trim().split('\n')[0], 'err');
  }
  serviceStarting = false;
  return ok ? { ...env, running: true } : env;
}
// 每次先查一次服務狀態，沒起就隔 2 秒再試；超過 ms 回 false
async function waitService(ms) {
  const end = Date.now() + ms;
  for (;;) {
    if ((await CAPI.serviceRunning()).running) return true;
    if (Date.now() >= end) return false;
    await sleep(2000);
  }
}
// 依名單順序逐一啟動還沒在執行的容器（container start 一次只吃一個容器，且回傳時不等容器就緒）
async function autostartContainers() {
  const list = autoCtrGet();
  if (!ENV.running || !list.length) return;
  const todo = list.map((id) => containerCache.find((x) => cId(x) === id)).filter((r) => r && !cRunning(r));
  if (!todo.length) return;
  let ok = 0;
  for (const r of todo) {
    const id = cId(r), res = await CAPI.exec('container', ['start', id]);
    if (res.code === 0) { ok++; continue; }
    const line = (res.stderr || res.error || res.stdout || '未知錯誤').trim().split('\n')[0];
    toast('自動啟動 ' + id + ' 失敗：' + line + (/default kernel not configured/.test(line) ? '（請到「系統」→「核心設定」安裝建議的核心）' : ''), 'err');
  }
  await loadContainers();
  if (ok) toast(`已自動啟動 ${ok} 個容器`, 'ok');
}
$('btnRecheck').onclick = () => { location.reload(); };
$('btnCopyCmd').onclick = () => copyText($('installCmd').textContent);
$('btnOpenDoc').onclick = () => CAPI.openUrl('https://apple.github.io/container/documentation/');
$('btnAutoInstall').onclick = async () => {
  $('installOverlay').classList.remove('show');
  if (!ENV || !ENV.installed) {
    runStream('安裝 Apple Container', 'brew', ['install', 'container']);
    toast('安裝中…完成後請按「重新檢查」（或重開 App）');
  } else {
    runStream('啟動服務', 'container', ['system', 'start']);
    setTimeout(() => location.reload(), 6000);
  }
};

let liveSaved = null;
try { liveSaved = localStorage.getItem('live'); } catch {}
setLive(liveSaved !== '0');
boot();

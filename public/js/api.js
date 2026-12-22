// ── API wrapper ─────────────────────────────────────────────────────────
const API = {
  async request(method, url, data = null) {
    const opts = {
      method,
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin'
    };
    if (data && method !== 'GET') opts.body = JSON.stringify(data);
    const res = await fetch(url, opts);
    const ct = res.headers.get('Content-Type') || '';
    if (ct.includes('application/json')) {
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Request failed');
      return json;
    }
    if (!res.ok) throw new Error('Request failed: ' + res.status);
    return res;
  },
  get: (url) => API.request('GET', url),
  post: (url, data) => API.request('POST', url, data),
  put: (url, data) => API.request('PUT', url, data),
  patch: (url, data) => API.request('PATCH', url, data),
  delete: (url) => API.request('DELETE', url),

  buildQuery(params) {
    const p = Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined);
    return p.length ? '?' + new URLSearchParams(p).toString() : '';
  }
};

// ── Toast ─────────────────────────────────────────────────────────────────
function toast(msg, type = 'info', duration = 3500) {
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.style.display = 'flex';
  el.style.alignItems = 'center';
  el.style.justifyContent = 'space-between';
  el.style.gap = '0.5rem';

  const text = document.createElement('span');
  text.textContent = msg;

  const close = document.createElement('button');
  close.textContent = '×';
  close.style.cssText = 'background:none;border:none;color:inherit;font-size:1.1rem;cursor:pointer;padding:0;line-height:1;opacity:0.8;flex-shrink:0';
  close.addEventListener('click', () => el.remove());

  el.appendChild(text);
  el.appendChild(close);
  document.getElementById('toast-container').appendChild(el);

  const timer = setTimeout(() => el.remove(), duration);
  el.addEventListener('mouseenter', () => clearTimeout(timer));
  el.addEventListener('mouseleave', () => setTimeout(() => el.remove(), 1500));
}

// ── App state ─────────────────────────────────────────────────────────────
window.APP = {
  user: null,
  accounts: [],
  _workingDate: new Date().toISOString().slice(0, 10),

  get workingDate() { return this._workingDate; },
  set workingDate(val) {
    this._workingDate = val;
    // keep the top-bar widget in sync if it exists
    const el = document.getElementById('working-date-input');
    if (el && el.value !== val) el.value = val;
    // keep the inline entry form in sync if it's showing in create mode (not edit)
    const teDate = document.getElementById('te-date');
    if (teDate && !window.txEditId) teDate.value = val;
  },

  isAdmin() { return this.user && this.user.role === 'administrator'; },
  isOperator() { return this.user && (this.user.role === 'operator' || this.user.role === 'administrator'); },
  isViewer() { return this.user && this.user.role === 'viewer'; },

  async loadAccounts() {
    try {
      this.accounts = await API.get('/api/accounts?active=true');
    } catch (e) {
      this.accounts = [];
    }
  },

  accountOptions(selectedId = '') {
    return this.accounts.map(a =>
      `<option value="${a.id}" ${String(a.id) === String(selectedId) ? 'selected' : ''}>${escHtml(a.account_name)}</option>`
    ).join('');
  }
};

function escHtml(str) {
  if (!str) return '';
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function fmtNum(n) {
  if (n === null || n === undefined) return '-';
  return parseFloat(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Amounts are stored as shortened values (÷1000 at input).
// Use fmtAmt wherever the full rupee value should be displayed.
function fmtAmt(n) {
  if (n === null || n === undefined) return '-';
  return parseFloat(n).toFixed(3);
}

function fmtDate(d) {
  if (!d) return '-';
  return d.slice(0, 10);
}

// ── Searchable combobox ───────────────────────────────────────────────────
// Replaces a <select id="ID"> with a searchable combobox that behaves like a
// regular select: the hidden <select> is kept in-sync so form reads and
// onchange handlers still work unchanged.
//
// Usage: initCombobox('element-id')
// The function is idempotent — calling it twice on the same id is a no-op.

function initCombobox(selectId) {
  const sel = document.getElementById(selectId);
  if (!sel || sel.dataset.comboboxInit) return;
  sel.dataset.comboboxInit = '1';

  // ── Build wrapper ────────────────────────────────────────────────────
  const wrap = document.createElement('div');
  wrap.className = 'cb-wrap';
  // If the original select had an explicit inline width, copy it onto the wrapper
  // so it occupies exactly the same space in flex/grid layouts.
  // Without this, width:100% on cb-wrap can expand to fill the whole flex row.
  if (sel.style.width) wrap.style.width = sel.style.width;

  const input = document.createElement('input');
  input.type        = 'text';
  input.className   = 'cb-input';
  // Always use a plain placeholder — never read option text into the input.
  input.placeholder = 'Search…';
  input.autocomplete = 'off';

  const dropdown = document.createElement('div');
  dropdown.className = 'cb-dropdown';

  wrap.appendChild(input);
  wrap.appendChild(dropdown);

  // Hide original select and insert wrapper before it
  sel.style.display = 'none';
  sel.parentNode.insertBefore(wrap, sel);

  // ── Helpers ──────────────────────────────────────────────────────────
  function getOptions() {
    return Array.from(sel.options).filter(o => o.value !== '');
  }

  function setValue(value, label) {
    sel.value      = value;
    input.value    = label;
    input.dataset.selected = value;
    dropdown.style.display = 'none';
    // fire onchange on the original select
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function clearValue() {
    sel.value      = '';
    input.value    = '';
    input.dataset.selected = '';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function buildList(filter) {
    const lc   = filter.toLowerCase();
    const opts = getOptions().filter(o => o.text.toLowerCase().includes(lc));
    dropdown.innerHTML = '';

    // "clear" row when something is selected
    if (sel.value || input.dataset.selected) {
      const clear = document.createElement('div');
      clear.className = 'cb-item cb-clear';
      clear.textContent = '— Clear —';
      clear.onmousedown = (e) => { e.preventDefault(); clearValue(); dropdown.style.display = 'none'; };
      dropdown.appendChild(clear);
    }

    if (opts.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'cb-item cb-empty';
      empty.textContent = 'No results';
      dropdown.appendChild(empty);
    } else {
      opts.forEach(o => {
        const item = document.createElement('div');
        item.className = 'cb-item' + (o.value === sel.value ? ' cb-item-active' : '');
        item.textContent = o.text;
        item.dataset.value = o.value;
        item.onmousedown = (e) => { e.preventDefault(); setValue(o.value, o.text); };
        dropdown.appendChild(item);
      });
    }
    dropdown.style.display = 'block';
  }

  // ── Events ───────────────────────────────────────────────────────────
  input.addEventListener('focus', () => buildList(input.value));
  input.addEventListener('input', () => { input.dataset.selected = ''; buildList(input.value); });
  input.addEventListener('blur',  () => {
    // On blur: if the text was cleared with backspace, treat it as an explicit
    // clear — reset the selection and show the placeholder again.
    // Otherwise restore the selected option's label (ignoring partial search text).
    setTimeout(() => {
      if (input.value.trim() === '') {
        clearValue();
      } else {
        const cur = Array.from(sel.options).find(o => o.value !== '' && o.value === sel.value);
        input.value = cur ? cur.text : '';
      }
      dropdown.style.display = 'none';
    }, 150);
  });

  // Keyboard navigation
  input.addEventListener('keydown', (e) => {
    const items = Array.from(dropdown.querySelectorAll('.cb-item:not(.cb-empty):not(.cb-clear)'));
    const active = dropdown.querySelector('.cb-item-active');
    let idx = items.indexOf(active);

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (dropdown.style.display === 'none') { buildList(input.value); return; }
      idx = Math.min(idx + 1, items.length - 1);
      items.forEach((el, i) => el.classList.toggle('cb-item-active', i === idx));
      items[idx]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      idx = Math.max(idx - 1, 0);
      items.forEach((el, i) => el.classList.toggle('cb-item-active', i === idx));
      items[idx]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (active) { setValue(active.dataset.value, active.textContent); }
    } else if (e.key === 'Escape') {
      dropdown.style.display = 'none';
    }
  });

  // Sync display label when the select value is set externally (e.g. editTransaction)
  const observer = new MutationObserver(() => {
    const cur = Array.from(sel.options).find(o => o.value === sel.value);
    if (cur) { input.value = cur.text; input.dataset.selected = cur.value; }
    else { input.value = ''; input.dataset.selected = ''; }
  });
  // Also watch for external .value = '...' sets via a property descriptor override
  const origDescriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  Object.defineProperty(sel, 'value', {
    get() { return origDescriptor.get.call(this); },
    set(v) {
      origDescriptor.set.call(this, v);
      const cur = Array.from(this.options).find(o => o.value === String(v));
      if (cur) { input.value = cur.text; input.dataset.selected = cur.value; }
      else     { input.value = ''; input.dataset.selected = ''; }
    }
  });

  // Set initial label if select already has a value
  const initial = Array.from(sel.options).find(o => o.value === sel.value);
  if (initial && initial.value) { input.value = initial.text; input.dataset.selected = initial.value; }
}

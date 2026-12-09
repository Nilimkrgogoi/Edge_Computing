/* Shared UI helpers: theme, sidebar, toasts, modal, selects, tabs, API client. */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const boot = JSON.parse($('#boot').textContent);

  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = (name, cls = '') => `<svg class="icon ${cls}"><use href="#i-${name}"/></svg>`;
  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* storage unavailable */ } },
  };

  const Fmt = {
    num: (v, d = 2) => Number(v).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d }),
    int: (v) => Number(v).toLocaleString(),
    date: (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }),
  };
  $$('time[datetime]').forEach((t) => { t.textContent = Fmt.date(t.getAttribute('datetime')); });

  /* ---- theme ---- */
  const Theme = {
    toggle() {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      store.set('es-theme', next);
      window.dispatchEvent(new CustomEvent('themechange', { detail: next }));
    },
  };
  $$('[data-theme-toggle]').forEach((b) => b.addEventListener('click', Theme.toggle));

  /* ---- sidebar ---- */
  $('#sb-collapse').addEventListener('click', () => {
    const c = document.documentElement.classList.toggle('sb-collapsed');
    store.set('es-sidebar', c ? 'collapsed' : 'open');
  });
  const setDrawer = (open) => document.body.classList.toggle('sb-open', open);
  $('#sb-open').addEventListener('click', () => setDrawer(true));
  $('#scrim').addEventListener('click', () => setDrawer(false));

  /* ---- page transitions ---- */
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]');
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || a.target || a.hasAttribute('download')) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin || url.pathname.startsWith('/api/') || (url.pathname === location.pathname && url.search === location.search)) return;
    if (reduceMotion.matches) return;
    e.preventDefault();
    document.body.classList.add('leaving');
    setTimeout(() => { location.href = a.href; }, 130);
  });
  window.addEventListener('pageshow', () => document.body.classList.remove('leaving'));

  /* ---- toasts ---- */
  const Toast = {
    show(message, type = 'info', ms = 4200) {
      const el = document.createElement('div');
      el.className = `toast ${type}`;
      el.innerHTML = `${icon(type === 'error' ? 'alert' : 'check')}<div>${esc(message)}</div>`;
      $('#toasts').appendChild(el);
      setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 200); }, ms);
    },
  };

  /* ---- modal ---- */
  const Modal = (() => {
    const root = $('#modal');
    let lastFocus = null;
    const close = () => {
      root.classList.remove('open');
      root.setAttribute('aria-hidden', 'true');
      document.removeEventListener('keydown', onKey);
      if (lastFocus) lastFocus.focus();
    };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    root.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
    function open({ title, subtitle = '', body, footer = null, wide = false, pad = true }) {
      lastFocus = document.activeElement;
      $('#modal-title').textContent = title;
      $('#modal-sub').textContent = subtitle;
      const b = $('#modal-body');
      b.className = 'modal-body' + (pad ? ' pad' : '');
      b.innerHTML = '';
      typeof body === 'string' ? (b.innerHTML = body) : b.appendChild(body);
      const f = $('#modal-foot');
      f.innerHTML = '';
      f.hidden = !footer;
      (footer || []).forEach(({ label, cls = '', onClick }) => {
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = `btn ${cls}`; btn.textContent = label;
        btn.addEventListener('click', () => onClick ? onClick(close) : close());
        f.appendChild(btn);
      });
      root.classList.toggle('wide', wide);
      root.classList.add('open');
      root.setAttribute('aria-hidden', 'false');
      document.addEventListener('keydown', onKey);
      setTimeout(() => (f.querySelector('.btn:last-child') || root.querySelector('[data-close].btn')).focus(), 30);
      Tabs.init(b);
      return { close, body: b };
    }
    function confirm({ title, message, confirmLabel = 'Delete', onConfirm }) {
      return open({
        title, body: `<p class="muted">${esc(message)}</p>`,
        footer: [{ label: 'Cancel' }, { label: confirmLabel, cls: 'danger solid', onClick: async (c) => { await onConfirm(); c(); } }],
      });
    }
    return { open, close, confirm };
  })();

  /* ---- sliding indicators for tabs / segmented controls ---- */
  function moveIndicator(container, ind, active) {
    if (!active) return;
    ind.style.width = active.offsetWidth + 'px';
    ind.style.transform = `translateX(${active.offsetLeft}px)`;
  }
  const Tabs = {
    init(root = document) {
      $$('[data-tabs]', root).forEach((tabs) => {
        if (tabs._ready) return;
        tabs._ready = true;
        const ind = document.createElement('span');
        ind.className = 'tab-ind';
        tabs.appendChild(ind);
        const buttons = $$('[data-tab]', tabs);
        const scope = tabs.closest('[data-tabs-scope]') || document;
        const select = (name, silent) => {
          buttons.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
          $$('[data-panel]', scope).forEach((p) => { const on = p.dataset.panel === name; p.hidden = !on; });
          moveIndicator(tabs, ind, buttons.find((b) => b.dataset.tab === name));
          if (!silent) tabs.dispatchEvent(new CustomEvent('tabchange', { detail: name, bubbles: true }));
        };
        buttons.forEach((b) => b.addEventListener('click', () => select(b.dataset.tab)));
        const first = buttons.find((b) => b.getAttribute('aria-selected') === 'true') || buttons[0];
        requestAnimationFrame(() => select(first.dataset.tab, true));
        window.addEventListener('resize', () => moveIndicator(tabs, ind, buttons.find((b) => b.getAttribute('aria-selected') === 'true')));
      });
    },
  };
  const Segmented = {
    init(root = document) {
      $$('[data-segmented]', root).forEach((seg) => {
        if (seg._ready) return;
        seg._ready = true;
        const thumb = document.createElement('span');
        thumb.className = 'seg-thumb';
        seg.prepend(thumb);
        const buttons = $$('button', seg);
        const place = () => moveIndicator(seg, thumb, buttons.find((b) => b.getAttribute('aria-pressed') === 'true'));
        buttons.forEach((b) => b.addEventListener('click', () => {
          buttons.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          place();
          seg.dispatchEvent(new CustomEvent('segchange', { detail: b.dataset.value, bubbles: true }));
        }));
        requestAnimationFrame(place);
        window.addEventListener('resize', place);
        seg.place = place;
      });
    },
    value: (seg) => (seg.querySelector('[aria-pressed="true"]') || {}).dataset.value,
  };

  /* ---- custom select (progressive enhancement of <select data-select>) ---- */
  const Select = {
    init(root = document) {
      $$('select[data-select]', root).forEach((sel) => {
        if (sel._ready) return;
        sel._ready = true;
        const wrap = document.createElement('div');
        wrap.className = 'select';
        sel.parentNode.insertBefore(wrap, sel);
        wrap.appendChild(sel);
        sel.tabIndex = -1;
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'select-btn';
        btn.setAttribute('aria-haspopup', 'listbox');
        const menu = document.createElement('div');
        menu.className = 'select-menu'; menu.setAttribute('role', 'listbox');
        wrap.append(btn, menu);
        const labelOf = () => sel.options[sel.selectedIndex].textContent;
        const render = () => {
          btn.innerHTML = `<span>${esc(labelOf())}</span>${icon('chev-down')}`;
          menu.innerHTML = '';
          Array.from(sel.options).forEach((o, i) => {
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'select-opt'; b.setAttribute('role', 'option');
            b.setAttribute('aria-selected', String(i === sel.selectedIndex));
            b.innerHTML = `<span>${esc(o.textContent)}</span>${icon('check')}`;
            b.addEventListener('click', () => { sel.selectedIndex = i; sel.dispatchEvent(new Event('change', { bubbles: true })); setOpen(false); btn.focus(); });
            menu.appendChild(b);
          });
        };
        const setOpen = (open) => { wrap.classList.toggle('open', open); btn.setAttribute('aria-expanded', String(open)); };
        btn.addEventListener('click', () => setOpen(!wrap.classList.contains('open')));
        document.addEventListener('click', (e) => { if (!wrap.contains(e.target)) setOpen(false); });
        wrap.addEventListener('keydown', (e) => {
          const opts = $$('.select-opt', menu);
          if (e.key === 'Escape') { setOpen(false); btn.focus(); }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!wrap.classList.contains('open')) { setOpen(true); }
            const i = opts.indexOf(document.activeElement);
            const n = e.key === 'ArrowDown' ? Math.min(i + 1, opts.length - 1) : Math.max(i - 1, 0);
            opts[n < 0 ? sel.selectedIndex : n].focus();
          }
        });
        sel.addEventListener('change', render);
        sel.refresh = render;
        render();
      });
    },
  };

  /* ---- API client ---- */
  const Api = {
    async request(method, url, body) {
      let res;
      try {
        res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
      } catch (e) {
        throw Object.assign(new Error('Cannot reach the server. Check that uvicorn is running.'), { fields: {} });
      }
      let data = null;
      try { data = await res.json(); } catch (e) { /* non-JSON error body */ }
      if (!res.ok) throw Object.assign(new Error((data && data.error) || `Request failed (${res.status}).`), { fields: (data && data.fields) || {} });
      return data;
    },
    get: (u) => Api.request('GET', u),
    post: (u, b) => Api.request('POST', u, b),
    del: (u) => Api.request('DELETE', u),
  };

  /* ---- form helpers ---- */
  const Form = {
    clearErrors(form) { $$('.field.invalid', form).forEach((f) => f.classList.remove('invalid')); },
    showErrors(form, fields) {
      Form.clearErrors(form);
      let first = null;
      Object.entries(fields).forEach(([name, msg]) => {
        const input = form.elements[name];
        const field = input && input.closest('.field');
        if (!field) return;
        field.classList.add('invalid');
        const err = $('.error', field);
        if (err) err.textContent = msg;
        first = first || input;
      });
      if (first && first.focus) first.focus();
    },
    setLoading(btn, on) { btn.classList.toggle('is-loading', on); btn.disabled = on; },
  };

  window.ES = { $, $$, esc, icon, Fmt, Toast, Modal, Tabs, Segmented, Select, Api, Form, Theme, reduceMotion, boot, store };
  Select.init(); Segmented.init(); Tabs.init();
})();

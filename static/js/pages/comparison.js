/* Comparison page: multi-seed sweeps over server counts. */
(function () {
  const { $, esc, icon, Fmt, Toast, Modal, Api, Form, boot } = ES;
  const form = $('#cmp-form');
  const L = boot.limits;
  const METRICS = {
    mean_turnaround: { label: 'Mean turnaround (s)', d: 2 },
    makespan: { label: 'Makespan (s)', d: 2 },
    mean_waiting: { label: 'Mean waiting (s)', d: 2 },
    throughput: { label: 'Throughput (tasks/s)', d: 3 },
    utilization: { label: 'Utilization (%)', d: 1 },
    speedup: { label: 'Makespan speed-up (x)', d: 2, noSd: true },
  };
  const DASHES = [[], [7, 4], [2, 3], [10, 3, 2, 3], [4, 4]];
  const POINTS = ['circle', 'rect', 'triangle', 'rectRot', 'star'];
  const state = { comp: null, metric: 'mean_turnaround', handle: null };

  /* ---- form ---- */
  const wrap = $('#c-interval-wrap');
  const toggleInterval = () => wrap.classList.toggle('closed', form.elements.arrival.value === 'simultaneous');
  form.elements.arrival.addEventListener('change', toggleInterval);

  function parseList(text) {
    const parts = text.split(/[,\s]+/).filter(Boolean);
    if (!parts.length || parts.some((p) => !/^\d+$/.test(p))) return null;
    return parts.map(Number);
  }

  function collect() {
    const errors = {}, v = (n) => form.elements[n].value.trim();
    const body = {};
    const list = (name, max, maxLen, label) => {
      const xs = parseList(v(name));
      if (!xs) errors[name] = `Enter whole numbers separated by commas, for example 1, 2, 3.`;
      else if (xs.some((x) => x < 1 || x > max)) errors[name] = `${label} must be between 1 and ${Fmt.int(max)}.`;
      else if (new Set(xs).size !== xs.length) errors[name] = 'Remove duplicate values.';
      else if (xs.length > maxLen) errors[name] = `Use at most ${maxLen} values.`;
      else body[name] = xs;
    };
    list('server_counts', L.max_servers, L.max_compare_servers, 'Server count');
    list('task_counts', L.max_tasks, L.max_compare_tasks, 'Task count');
    const num = (name, min, max, label, whole) => {
      const x = Number(v(name));
      if (v(name) === '' || !isFinite(x) || x < min || x > max || (whole && !Number.isInteger(x))) errors[name] = `${label} must be ${whole ? 'a whole number ' : ''}between ${Fmt.int(min)} and ${Fmt.int(max)}.`;
      else body[name] = x;
    };
    num('seeds', 1, L.max_seeds, 'Seeds', true);
    num('base_seed', 0, 2147483647, 'First seed', true);
    num('mips', 1, L.max_mips, 'Capacity');
    num('size_min', 1, L.max_task_size, 'Minimum size');
    num('size_max', 1, L.max_task_size, 'Maximum size');
    if (body.size_min && body.size_max && body.size_max < body.size_min) errors.size_max = 'Maximum size must be at least the minimum.';
    body.arrival = form.elements.arrival.value;
    if (body.arrival !== 'simultaneous') num('interval', 0.001, L.max_interval, 'Gap');
    return { body, errors };
  }

  function updatePlan() {
    const s = parseList(form.elements.server_counts.value), t = parseList(form.elements.task_counts.value), k = Number(form.elements.seeds.value);
    const plan = $('#plan');
    if (!s || !t || !(k >= 1)) { plan.textContent = ''; return; }
    const runs = s.length * t.length * k, work = t.reduce((a, b) => a + b, 0) * k * s.length;
    plan.textContent = `${Fmt.int(runs)} simulation runs, ${Fmt.int(work)} task executions` + (work > L.max_compare_work ? `. Over the limit of ${Fmt.int(L.max_compare_work)}.` : '.');
  }
  form.addEventListener('input', updatePlan);

  $('#baseline-btn').addEventListener('click', () => {
    const set = { server_counts: '1, 2, 3, 5', task_counts: '10, 50, 100', seeds: 30, base_seed: 1, mips: 1000, size_min: 500, size_max: 5000 };
    Object.entries(set).forEach(([k, v]) => { form.elements[k].value = v; });
    form.elements.arrival.value = 'simultaneous';
    form.elements.arrival.refresh();
    Form.clearErrors(form); toggleInterval(); updatePlan();
    Toast.show('Blueprint baseline loaded: 360 runs.');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    Form.clearErrors(form);
    const { body, errors } = collect();
    if (Object.keys(errors).length) { Form.showErrors(form, errors); return; }
    const btn = $('#cmp-run'), bar = $('#cmp-progress');
    Form.setLoading(btn, true); bar.hidden = false;
    try {
      const comp = await Api.post('/api/compare', body);
      show(comp);
      loadHistory();
      Toast.show(`Comparison #${comp.id} complete: ${Fmt.int(comp.run_count)} runs.`);
    } catch (err) {
      if (Object.keys(err.fields || {}).length) Form.showErrors(form, err.fields);
      Toast.show(err.message, 'error', 6000);
    } finally { Form.setLoading(btn, false); bar.hidden = true; }
  });

  /* ---- results ---- */
  const alpha = (hex, a) => {
    const m = /^#([0-9a-f]{6})$/i.exec(hex);
    if (!m) return hex;
    const n = parseInt(m[1], 16);
    return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
  };

  function datasets(p) {
    const { summary } = state.comp, key = state.metric, def = METRICS[key];
    const taskCounts = [...new Set(summary.map((r) => r.tasks))];
    const colors = [p.accent, p.strong, p.text, p.muted, p.border];
    const out = [];
    taskCounts.forEach((tc, i) => {
      const rows = summary.filter((r) => r.tasks === tc);
      const mean = rows.map((r) => (key === 'speedup' ? r.speedup : r[`${key}_mean`]));
      const color = colors[i % colors.length];
      if (!def.noSd) {
        const sd = rows.map((r) => r[`${key}_sd`]);
        out.push({ band: true, data: mean.map((m, j) => Math.max(0, m - sd[j])), borderWidth: 0, pointRadius: 0, fill: false });
        out.push({ band: true, data: mean.map((m, j) => m + sd[j]), borderWidth: 0, pointRadius: 0, fill: '-1', backgroundColor: alpha(color, 0.12) });
      }
      out.push({ label: `${Fmt.int(tc)} tasks`, data: mean, borderColor: color, backgroundColor: color, borderWidth: 2, borderDash: DASHES[i % DASHES.length], pointStyle: POINTS[i % POINTS.length], pointRadius: 4, tension: 0.15 });
    });
    return out;
  }

  function buildChart() {
    if (state.handle) state.handle.destroy();
    const servers = [...new Set(state.comp.summary.map((r) => r.servers))].sort((a, b) => a - b);
    state.handle = Charts.build($('#c-cmp'), (p) => ({
      type: 'line',
      data: { labels: servers.map(String), datasets: datasets(p) },
      options: {
        interaction: { mode: 'index', intersect: false },
        scales: { x: { title: { display: true, text: 'Edge servers' }, grid: { display: false } }, y: { beginAtZero: true, title: { display: true, text: METRICS[state.metric].label } } },
        plugins: {
          legend: { display: true, position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 8, boxHeight: 8, filter: (item, data) => !data.datasets[item.datasetIndex].band } },
          tooltip: {
            filter: (item) => !item.dataset.band, displayColors: true,
            callbacks: { title: (i) => `${i[0].label} server${i[0].label === '1' ? '' : 's'}`, label: (c) => `${c.dataset.label}: ${Fmt.num(c.parsed.y, METRICS[state.metric].d)}` },
          },
        },
      },
    }));
  }

  function updateChart() {
    const h = state.handle;
    h.chart.data.datasets = datasets(Charts.palette());
    h.chart.options.scales.y.title.text = METRICS[state.metric].label;
    h.chart.update();
    $('#cmp-note').textContent = noteText();
  }
  const noteText = () => METRICS[state.metric].noSd
    ? 'Speed-up is the mean makespan at the smallest server count divided by the mean makespan at each count.'
    : 'Lines show the mean across seeds; the shaded band is plus and minus one sample standard deviation.';

  $('#metric').addEventListener('change', (e) => { state.metric = e.target.value; if (state.comp) updateChart(); });

  function show(comp) {
    state.comp = comp;
    $('#cmp-empty').hidden = true;
    const out = $('#cmp-output');
    out.hidden = false;
    out.classList.remove('output-in'); void out.offsetWidth; out.classList.add('output-in');
    const p = comp.params;
    $('#cmp-meta').innerHTML =
      `<span class="badge">Comparison #${comp.id}</span><span class="badge">Servers ${p.server_counts.join(', ')}</span>` +
      `<span class="badge">Tasks ${p.task_counts.join(', ')}</span><span class="badge">${Fmt.int(comp.run_count)} runs</span>` +
      `<span class="badge">${esc(p.arrival)}</span><span style="flex:1"></span>` +
      `<a class="btn sm" href="/api/comparisons/${comp.id}/csv" download>${icon('download')}Export CSV</a>`;
    $('#cmp-rows').innerHTML = comp.summary.map((r) => {
      const cell = (k, d) => `${Fmt.num(r[`${k}_mean`], d)}<span class="pm">&plusmn; ${Fmt.num(r[`${k}_sd`], d)}</span>`;
      return `<tr><td class="r">${Fmt.int(r.tasks)}</td><td class="r">${Fmt.int(r.servers)}</td><td class="r">${r.runs}</td>` +
        `<td class="r">${cell('mean_turnaround', 2)}</td><td class="r">${cell('makespan', 2)}</td><td class="r">${cell('mean_waiting', 2)}</td>` +
        `<td class="r">${cell('throughput', 3)}</td>` +
        `<td class="r">${cell('utilization', 1)}</td>` +
        `<td class="r">${Fmt.num(r.speedup, 2)}x</td>` +
        `<td class="r">${r.efficiency == null ? '—' : Fmt.num(r.efficiency, 2) + '%'}</td>` +
        `<td class="r">${r.lower_bound_mean == null ? '—' : cell('lower_bound', 2)}</td></tr>`;
    }).join('');
    buildChart();
    $('#cmp-note').textContent = noteText();
  }

  /* ---- history ---- */
  let history = [];
  async function loadHistory() {
    try { history = await Api.get('/api/comparisons'); } catch (e) { Toast.show(e.message, 'error'); }
    $('#hist-empty').hidden = history.length > 0;
    $('#hist-rows').innerHTML = history.map((c) => `
      <tr data-id="${c.id}">
        <td>#${c.id}</td><td>${Fmt.date(c.created_at)}</td>
        <td>${c.params.server_counts.join(', ')}</td><td>${c.params.task_counts.join(', ')}</td>
        <td class="r">${c.params.seeds}</td><td>${esc(c.params.arrival)}</td><td class="r">${Fmt.int(c.run_count)}</td>
        <td><div class="row-actions">
          <button class="btn ghost sm icon-only" data-act="open" title="Open" aria-label="Open comparison ${c.id}">${icon('eye')}</button>
          <a class="btn ghost sm icon-only" href="/api/comparisons/${c.id}/csv" download title="Export CSV" aria-label="Export comparison ${c.id}">${icon('download')}</a>
          <button class="btn ghost sm icon-only danger" data-act="delete" title="Delete" aria-label="Delete comparison ${c.id}">${icon('trash')}</button>
        </div></td>
      </tr>`).join('');
  }

  $('#hist-rows').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const id = Number(btn.closest('tr').dataset.id);
    const comp = history.find((c) => c.id === id);
    if (btn.dataset.act === 'open') {
      show(comp);
      const p = comp.params;
      form.elements.server_counts.value = p.server_counts.join(', ');
      form.elements.task_counts.value = p.task_counts.join(', ');
      ['seeds', 'base_seed', 'mips', 'size_min', 'size_max', 'interval'].forEach((k) => { if (p[k] != null) form.elements[k].value = p[k]; });
      form.elements.arrival.value = p.arrival; form.elements.arrival.refresh(); toggleInterval(); updatePlan();
      $('#cmp-output').scrollIntoView({ behavior: ES.reduceMotion.matches ? 'auto' : 'smooth', block: 'start' });
    } else {
      Modal.confirm({
        title: `Delete comparison #${id}?`, message: 'Its summary table will be removed from the database. Individual simulation runs are not affected.',
        onConfirm: async () => {
          try {
            await Api.del(`/api/comparisons/${id}`);
            if (state.comp && state.comp.id === id) { $('#cmp-output').hidden = true; $('#cmp-empty').hidden = false; state.comp = null; }
            await loadHistory(); Toast.show(`Comparison #${id} deleted.`);
          } catch (err) { Toast.show(err.message, 'error'); }
        },
      });
    }
  });

  toggleInterval(); updatePlan(); loadHistory();
})();

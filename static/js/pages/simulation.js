/* Simulation page: form, run, replay of the stored timeline, charts. */
(function () {
  const { $, $$, esc, Fmt, Toast, Api, Form, Segmented, reduceMotion, boot } = ES;
  const form = $('#sim-form');
  const BASE_SECONDS = 12;          // wall-clock length of a 1x replay; purely visual
  const MAX_LANES = 64;
  const QUEUE_PIPS = 12;
  const STATS = [
    ['mean_turnaround', 'Mean turnaround', 's', 2],
    ['makespan', 'Makespan', 's', 2],
    ['throughput', 'Throughput', 'tasks/s', 3],
    ['utilization', 'Mean utilization', '%', 1],
    ['mean_waiting', 'Mean waiting', 's', 2],
    ['p95_turnaround', '95th pct turnaround', 's', 2],
  ];
  let run = null, replay = null, charts = [];

  /* ---------- form ---------- */
  const intervalWrap = $('#interval-wrap');
  const toggleInterval = () => intervalWrap.classList.toggle('closed', form.elements.arrival.value === 'simultaneous');
  form.elements.arrival.addEventListener('change', toggleInterval);

  function validate() {
    const L = boot.limits, e = {}, v = (n) => form.elements[n].value.trim();
    const whole = (n, max, label) => { if (!/^\d+$/.test(v(n)) || +v(n) < 1 || +v(n) > max) e[n] = `${label} must be a whole number from 1 to ${Fmt.int(max)}.`; };
    const real = (n, min, max, label) => { const x = Number(v(n)); if (v(n) === '' || !isFinite(x) || x < min || x > max) e[n] = `${label} must be between ${Fmt.int(min)} and ${Fmt.int(max)}.`; };
    whole('servers', L.max_servers, 'Server count');
    whole('tasks', L.max_tasks, 'Task count');
    real('mips', 1, L.max_mips, 'Capacity');
    real('size_min', 1, L.max_task_size, 'Minimum size');
    real('size_max', 1, L.max_task_size, 'Maximum size');
    if (!e.size_min && !e.size_max && +v('size_max') < +v('size_min')) e.size_max = 'Maximum size must be at least the minimum.';
    if (form.elements.arrival.value !== 'simultaneous') {
      const x = Number(v('interval'));
      if (v('interval') === '' || !(x > 0) || x > L.max_interval) e.interval = `Gap must be greater than 0 and at most ${Fmt.int(L.max_interval)} s.`;
    }
    if (v('seed') !== '' && (!/^\d+$/.test(v('seed')) || +v('seed') > 2147483647)) e.seed = 'Seed must be a whole number from 0 to 2,147,483,647.';
    return e;
  }

  function readForm() {
    const n = (k) => Number(form.elements[k].value);
    const body = { servers: n('servers'), tasks: n('tasks'), mips: n('mips'), size_min: n('size_min'), size_max: n('size_max'), arrival: form.elements.arrival.value };
    if (body.arrival !== 'simultaneous') body.interval = n('interval');
    if (form.elements.seed.value.trim() !== '') body.seed = n('seed');
    return body;
  }

  function fillForm(p) {
    ['servers', 'tasks', 'mips', 'size_min', 'size_max', 'interval', 'seed'].forEach((k) => { if (p[k] != null) form.elements[k].value = p[k]; });
    form.elements.arrival.value = p.arrival;
    form.elements.arrival.refresh();
    toggleInterval();
  }

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    Form.clearErrors(form);
    const errs = validate();
    if (Object.keys(errs).length) { Form.showErrors(form, errs); return; }
    const btn = $('#run-btn');
    Form.setLoading(btn, true);
    try {
      const data = await Api.post('/api/simulate', readForm());
      form.elements.seed.value = data.params.seed;     // makes the run reproducible
      show(data, $('#autoplay').checked);
      Toast.show(`Simulation #${data.id} complete.`);
    } catch (err) {
      if (Object.keys(err.fields || {}).length) Form.showErrors(form, err.fields);
      Toast.show(err.message, 'error', 6000);
    } finally { Form.setLoading(btn, false); }
  });

  $('#reset-btn').addEventListener('click', () => {
    form.reset();
    Form.clearErrors(form);
    form.elements.arrival.refresh();
    toggleInterval();
  });

  /* ---------- show a run ---------- */
  function show(data, autoplay) {
    run = data;
    stopReplay();
    $('#empty').hidden = true;
    const out = $('#output');
    out.hidden = false;
    out.classList.remove('output-in'); void out.offsetWidth; out.classList.add('output-in');

    $('#run-meta').innerHTML =
      `<span class="badge">Run #${data.id}</span><span class="badge">Seed ${data.params.seed}</span>` +
      `<span class="badge">${esc(data.params.arrival)}</span>` +
      `<span style="flex:1"></span>` +
      `<a class="btn sm" href="/api/results/${data.id}/csv" download>${ES.icon('download')}Export CSV</a>` +
      `<a class="btn sm" href="/results">${ES.icon('list')}All results</a>`;

    $('#stats').innerHTML = STATS.map(([k, label, unit, d]) =>
      `<div class="stat"><div class="k">${label}</div><div class="v tick">${Fmt.num(data.summary[k], d)}<small>${unit}</small></div></div>`).join('');

    buildReplay(data);
    buildCharts(data);
    window.dispatchEvent(new Event('resize'));      // re-measure tab and segmented indicators
    if (autoplay && !reduceMotion.matches) startReplay(true); else { replay.t = replay.tMax; render(replay.t); syncControls(); }
  }

  /* ---------- replay ---------- */
  const ub = (arr, t) => { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] <= t) lo = m + 1; else hi = m; } return lo; };

  function buildReplay(data) {
    const n = data.summary.servers;
    const per = Array.from({ length: n }, () => ({ id: [], arr: [], start: [], fin: [] }));
    const allFin = [], allArr = [];
    data.tasks.forEach(([id, srv, , a, s, f]) => { const p = per[srv]; p.id.push(id); p.arr.push(a); p.start.push(s); p.fin.push(f); allFin.push(f); allArr.push(a); });
    per.forEach((p) => { p.arr = Float64Array.from(p.arr); p.start = Float64Array.from(p.start); p.fin = Float64Array.from(p.fin); });
    allFin.sort((a, b) => a - b);
    const visible = Math.min(n, MAX_LANES);
    const rack = $('#rack');
    rack.innerHTML = '';
    const pips = '<i class="pip"></i>'.repeat(QUEUE_PIPS);
    const lanes = [];
    for (let i = 0; i < visible; i++) {
      const el = document.createElement('div');
      el.className = 'lane';
      el.style.setProperty('--i', Math.min(i, 20));
      el.innerHTML = `<span class="lane-id">S${i}</span><div class="lane-track"><div class="lane-fill"></div><span class="lane-task"></span></div>` +
        `<div class="lane-queue">${pips}<span class="lane-more"></span></div><span class="lane-done num">0</span>`;
      rack.appendChild(el);
      lanes.push({ el, d: per[i], track: $('.lane-track', el), fill: $('.lane-fill', el), task: $('.lane-task', el), pips: $$('.pip', el), more: $('.lane-more', el), done: $('.lane-done', el), s: { arrived: 0, queued: -1, running: null, done: -1, frac: -1 } });
    }
    const note = $('#rack-note');
    note.hidden = n <= MAX_LANES;
    note.textContent = `Showing the first ${MAX_LANES} of ${Fmt.int(n)} servers. All metrics and charts cover every server.`;
    replay = { lanes, allArr: Float64Array.from(allArr), allFin: Float64Array.from(allFin), tasks: data.tasks, total: data.tasks.length, tMax: allFin[allFin.length - 1],
               t: 0, playing: false, speed: Number(Segmented.value($('#speed'))), last: 0, raf: 0, dispatched: -1 };
  }

  function render(t) {
    const R = replay;
    R.lanes.forEach((L) => {
      const d = L.d, s = L.s;
      const arrived = ub(d.arr, t), started = ub(d.start, t), done = ub(d.fin, t);
      const running = started > done, queued = arrived - started;
      let frac = 0;
      if (running) frac = (t - d.start[done]) / (d.fin[done] - d.start[done]);
      if (frac !== s.frac) { L.fill.style.transform = `scaleX(${frac.toFixed(4)})`; s.frac = frac; }
      if (running !== s.running || (running && s.doneIdx !== done)) {
        L.el.classList.toggle('running', running);
        L.task.textContent = running ? `#${d.id[done]}` : '';
        s.running = running; s.doneIdx = done;
      }
      if (queued !== s.queued) {
        L.pips.forEach((p, j) => p.classList.toggle('on', j < queued));
        L.more.textContent = queued > QUEUE_PIPS ? `+${queued - QUEUE_PIPS}` : '';
        s.queued = queued;
      }
      if (arrived > s.arrived) { L.track.classList.remove('flash'); void L.track.offsetWidth; L.track.classList.add('flash'); }
      s.arrived = arrived;
      if (done !== s.done) { L.done.textContent = done; s.done = done; }
    });
    const dispatched = ub(R.allArr, t), finished = ub(R.allFin, t);
    if (dispatched !== R.dispatched) {
      const el = $('#dispatch');
      const last = R.tasks[dispatched - 1];
      el.textContent = `Dispatched ${Fmt.int(dispatched)} of ${Fmt.int(R.total)}` + (last ? ` (last: #${last[0]} to S${last[1]})` : '');
      el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse');
      R.dispatched = dispatched;
    }
    $('#progress-bar').style.width = (finished / R.total * 100) + '%';
    $('#progress-text').textContent = `${Fmt.int(finished)} / ${Fmt.int(R.total)} tasks done`;
    $('#clock').textContent = `t = ${Fmt.num(t, 2)} s`;
    $('#scrub').value = R.tMax ? Math.round(t / R.tMax * 1000) : 0;
  }

  function syncControls() {
    $('#play-icon').innerHTML = `<use href="#i-${replay && replay.playing ? 'pause' : 'play'}"/>`;
  }
  function frame(now) {
    const R = replay;
    if (!R.playing) return;
    const dt = Math.min((now - R.last) / 1000, 0.1);
    R.last = now;
    R.t += dt * (R.tMax / BASE_SECONDS) * R.speed;
    if (R.t >= R.tMax) { R.t = R.tMax; render(R.t); R.playing = false; syncControls(); return; }
    render(R.t);
    R.raf = requestAnimationFrame(frame);
  }
  function startReplay(fromStart) {
    const R = replay;
    if (fromStart || R.t >= R.tMax) { R.t = 0; R.dispatched = -1; }
    R.playing = true; R.last = performance.now();
    syncControls();
    R.raf = requestAnimationFrame(frame);
  }
  function stopReplay() { if (replay) { replay.playing = false; cancelAnimationFrame(replay.raf); syncControls(); } }

  $('#play-btn').addEventListener('click', () => { if (!replay) return; replay.playing ? stopReplay() : startReplay(false); });
  $('#restart-btn').addEventListener('click', () => { if (replay) { stopReplay(); startReplay(true); } });
  $('#speed').addEventListener('segchange', (e) => { if (replay) replay.speed = Number(e.detail); });
  $('#scrub').addEventListener('input', (e) => { if (!replay) return; replay.t = Number(e.target.value) / 1000 * replay.tMax; render(replay.t); });

  /* ---------- charts and table ---------- */
  function buildCharts(data) {
    charts.forEach((c) => c.destroy());
    const per = data.per_server, n = per.length;
    const labels = per.map((p) => `S${p.server}`);

    const util = Charts.build($('#c-util'), (p) => ({
      type: 'bar',
      data: { labels, datasets: [{ data: per.map((x) => x.utilization), backgroundColor: p.accent, borderRadius: 3, maxBarThickness: 28 }] },
      options: {
        scales: { y: { min: 0, max: 100, title: { display: true, text: 'Utilization (%)' } }, x: { grid: { display: false } } },
        plugins: { tooltip: { callbacks: { title: (i) => labels[i[0].dataIndex], label: (c) => `${Fmt.num(c.parsed.y, 1)}% busy, ${per[c.dataIndex].tasks} tasks` } } },
      },
    }));

    const fin = data.tasks.map((t) => t[5]).sort((a, b) => a - b);
    const stride = Math.max(1, Math.ceil(fin.length / 300));
    const pts = [{ x: 0, y: 0 }];
    fin.forEach((x, i) => { if (i % stride === 0 || i === fin.length - 1) pts.push({ x, y: i + 1 }); });
    const done = Charts.build($('#c-done'), (p) => ({
      type: 'line',
      data: { datasets: [{ data: pts, borderColor: p.accent, backgroundColor: p.soft, fill: true, stepped: 'after', pointRadius: 0, borderWidth: 2 }] },
      options: {
        interaction: { mode: 'nearest', axis: 'x', intersect: false },
        scales: { x: { type: 'linear', min: 0, title: { display: true, text: 'Simulated time (s)' } }, y: { min: 0, title: { display: true, text: 'Tasks completed' } } },
        plugins: { tooltip: { callbacks: { title: (i) => `t = ${Fmt.num(i[0].parsed.x, 2)} s`, label: (c) => `${Fmt.int(c.parsed.y)} tasks done` } } },
      },
    }));

    const turn = data.tasks.map((t) => t[5] - t[3]);
    const lo = Math.min(...turn), hi = Math.max(...turn), bins = lo === hi ? 1 : 10, w = (hi - lo) / bins || 1;
    const counts = new Array(bins).fill(0);
    turn.forEach((x) => { counts[Math.min(bins - 1, Math.floor((x - lo) / w))]++; });
    const binLabels = counts.map((_, i) => `${Fmt.num(lo + i * w, 1)} to ${Fmt.num(lo + (i + 1) * w, 1)}`);
    const dist = Charts.build($('#c-dist'), (p) => ({
      type: 'bar',
      data: { labels: binLabels, datasets: [{ data: counts, backgroundColor: p.accent, borderRadius: 3 }] },
      options: {
        scales: { x: { grid: { display: false }, title: { display: true, text: 'Turnaround time (s)' }, ticks: { maxRotation: 0, autoSkip: true } }, y: { beginAtZero: true, ticks: { precision: 0 }, title: { display: true, text: 'Tasks' } } },
        plugins: { tooltip: { callbacks: { title: (i) => `${binLabels[i[0].dataIndex]} s`, label: (c) => `${c.parsed.y} tasks` } } },
      },
    }));
    charts = [util, done, dist];
    charts.byTab = { util, done, dist };

    $('#server-rows').innerHTML = per.map((p) =>
      `<tr><td>S${p.server}</td><td class="r">${Fmt.int(p.tasks)}</td><td class="r">${Fmt.num(p.busy_time, 2)} s</td>` +
      `<td class="r"><div class="bar-cell"><span class="mini"><i style="width:${p.utilization.toFixed(1)}%"></i></span>${Fmt.num(p.utilization, 1)}%</div></td></tr>`).join('');
  }
  document.addEventListener('tabchange', (e) => { const c = charts.byTab && charts.byTab[e.detail]; if (c) Charts.replay(c); });

  /* ---------- boot ---------- */
  toggleInterval();
  const id = new URLSearchParams(location.search).get('run');
  if (id) {
    const empty = $('#empty');
    empty.innerHTML = '<div class="card-body"><div class="skeleton" style="height:120px"></div></div>';
    Api.get(`/api/results/${encodeURIComponent(id)}?include_tasks=true`)
      .then((r) => { fillForm(r.params); show({ id: r.id, params: r.params, summary: r.summary, per_server: r.per_server, tasks: r.tasks }, !reduceMotion.matches); })
      .catch((err) => {
        empty.innerHTML = `<div class="empty"><svg class="icon"><use href="#i-alert"/></svg><h3>Could not load run #${esc(id)}</h3><p>${esc(err.message)}</p><a class="btn" href="/results">Back to results</a></div>`;
      });
  }
})();

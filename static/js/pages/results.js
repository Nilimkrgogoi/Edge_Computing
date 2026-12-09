/* Results page: stored runs, filtering, detail modal, delete. */
(function () {
  const { $, $$, esc, icon, Fmt, Toast, Modal, Api } = ES;
  const PER_PAGE = 12, TASK_PAGE = 25;
  let all = [], page = 0;

  const rows = $('#rows');
  rows.innerHTML = Array.from({ length: 5 }, () => `<tr><td colspan="10"><div class="skeleton" style="height:18px"></div></td></tr>`).join('');

  async function load() {
    try { all = await Api.get('/api/results'); } catch (e) { Toast.show(e.message, 'error'); all = []; }
    render();
  }

  function filtered() {
    const q = $('#q').value.trim().toLowerCase().replace(/^#/, '');
    const a = $('#f-arrival').value;
    return all.filter((r) => (!a || r.params.arrival === a) && (!q || String(r.id) === q || String(r.params.seed).includes(q)));
  }

  function render() {
    const list = filtered();
    const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
    page = Math.min(page, pages - 1);
    const slice = list.slice(page * PER_PAGE, (page + 1) * PER_PAGE);
    $('#count').textContent = `${Fmt.int(list.length)} of ${Fmt.int(all.length)} runs`;
    $('#table-wrap').hidden = !slice.length;
    $('#pager').hidden = list.length <= PER_PAGE;
    $('#page-info').textContent = `Page ${page + 1} of ${pages}`;
    $('#prev').disabled = page === 0;
    $('#next').disabled = page >= pages - 1;

    const empty = $('#empty');
    if (!slice.length) {
      empty.hidden = false;
      empty.innerHTML = all.length
        ? `<div class="empty">${icon('list')}<h3>No runs match</h3><p>Change the search text or the arrival filter.</p></div>`
        : `<div class="empty">${icon('server')}<h3>No stored runs</h3><p>Runs appear here as soon as you complete a simulation.</p><a class="btn primary" href="/simulation">Run a simulation</a></div>`;
    } else empty.hidden = true;

    rows.innerHTML = slice.map((r, i) => `
      <tr class="row-in" style="animation-delay:${i * 18}ms" data-id="${r.id}">
        <td>#${r.id}</td>
        <td>${Fmt.date(r.created_at)}</td>
        <td class="r">${Fmt.int(r.summary.servers)}</td>
        <td class="r">${Fmt.int(r.summary.tasks)}</td>
        <td>${esc(r.params.arrival)}</td>
        <td class="r">${r.params.seed}</td>
        <td class="r">${Fmt.num(r.summary.mean_turnaround)} s</td>
        <td class="r">${Fmt.num(r.summary.makespan)} s</td>
        <td class="r">${Fmt.num(r.summary.utilization, 1)}%</td>
        <td><div class="row-actions">
          <button class="btn ghost sm icon-only" data-act="view" title="Details" aria-label="View run ${r.id}">${icon('eye')}</button>
          <a class="btn ghost sm icon-only" href="/simulation?run=${r.id}" title="Replay" aria-label="Replay run ${r.id}">${icon('play')}</a>
          <a class="btn ghost sm icon-only" href="/api/results/${r.id}/csv" download title="Export CSV" aria-label="Export run ${r.id} as CSV">${icon('download')}</a>
          <button class="btn ghost sm icon-only danger" data-act="delete" title="Delete" aria-label="Delete run ${r.id}">${icon('trash')}</button>
        </div></td>
      </tr>`).join('');
  }

  $('#q').addEventListener('input', () => { page = 0; render(); });
  $('#f-arrival').addEventListener('change', () => { page = 0; render(); });
  $('#prev').addEventListener('click', () => { page--; render(); });
  $('#next').addEventListener('click', () => { page++; render(); });

  rows.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const id = Number(btn.closest('tr').dataset.id);
    if (btn.dataset.act === 'view') openDetail(id);
    if (btn.dataset.act === 'delete') {
      Modal.confirm({
        title: `Delete run #${id}?`,
        message: 'The run and its per-task timeline will be removed from the database. This cannot be undone.',
        onConfirm: async () => {
          try { await Api.del(`/api/results/${id}`); all = all.filter((r) => r.id !== id); render(); Toast.show(`Run #${id} deleted.`); }
          catch (err) { Toast.show(err.message, 'error'); }
        },
      });
    }
  });

  /* ---- detail modal ---- */
  async function openDetail(id) {
    let run;
    try { run = await Api.get(`/api/results/${id}`); } catch (err) { Toast.show(err.message, 'error'); return; }
    const s = run.summary, p = run.params;
    const stat = (k, v, u = '') => `<div class="stat"><div class="k">${k}</div><div class="v">${v}<small>${u}</small></div></div>`;
    const node = document.createElement('div');
    node.setAttribute('data-tabs-scope', '');
    node.innerHTML = `
      <div class="tabs" data-tabs role="tablist">
        <button type="button" role="tab" data-tab="summary" aria-selected="true">Summary</button>
        <button type="button" role="tab" data-tab="servers" aria-selected="false">Servers</button>
        <button type="button" role="tab" data-tab="tasks" aria-selected="false">Tasks</button>
      </div>
      <div data-panel="summary" class="tab-panel card-body stack">
        <div class="stats">
          ${stat('Mean turnaround', Fmt.num(s.mean_turnaround), 's')}${stat('Median turnaround', Fmt.num(s.median_turnaround), 's')}
          ${stat('95th pct turnaround', Fmt.num(s.p95_turnaround), 's')}${stat('Max turnaround', Fmt.num(s.max_turnaround), 's')}
          ${stat('Mean waiting', Fmt.num(s.mean_waiting), 's')}${stat('Max waiting', Fmt.num(s.max_waiting), 's')}
          ${stat('Makespan', Fmt.num(s.makespan), 's')}${stat('Throughput', Fmt.num(s.throughput, 3), 'tasks/s')}
          ${stat('Mean utilization', Fmt.num(s.utilization, 1), '%')}${stat('Busy-time variation (CV)', Fmt.num(s.busy_cv, 3))}
        </div>
        <dl class="kv">
          <dt>Servers</dt><dd>${Fmt.int(p.servers)} at ${Fmt.int(p.mips)} MIPS</dd>
          <dt>Tasks</dt><dd>${Fmt.int(p.tasks)}, ${Fmt.num(p.size_min, 0)} to ${Fmt.num(p.size_max, 0)} MI</dd>
          <dt>Arrivals</dt><dd>${esc(p.arrival)}${p.arrival === 'simultaneous' ? '' : `, ${p.interval} s gap`}</dd>
          <dt>Seed</dt><dd>${p.seed}</dd>
        </dl>
      </div>
      <div data-panel="servers" class="tab-panel" hidden>
        <div class="table-wrap" style="max-height:380px"><table>
          <thead><tr><th>Server</th><th class="r">Tasks</th><th class="r">Busy time</th><th class="r">Utilization</th></tr></thead>
          <tbody>${run.per_server.map((x) => `<tr><td>S${x.server}</td><td class="r">${x.tasks}</td><td class="r">${Fmt.num(x.busy_time)} s</td><td class="r">${Fmt.num(x.utilization, 1)}%</td></tr>`).join('')}</tbody>
        </table></div>
      </div>
      <div data-panel="tasks" class="tab-panel" hidden>
        <div class="table-wrap" style="max-height:340px"><table>
          <thead><tr><th>Task</th><th class="r">Server</th><th class="r">Size (MI)</th><th class="r">Arrival</th><th class="r">Start</th><th class="r">Waiting</th><th class="r">Finish</th><th class="r">Turnaround</th></tr></thead>
          <tbody id="task-rows"></tbody>
        </table></div>
        <div class="pager"><span id="task-info"></span><div class="btns"><button class="btn sm" id="t-prev" type="button">Previous</button><button class="btn sm" id="t-next" type="button">Next</button></div></div>
      </div>`;

    let tOffset = 0, loaded = false;
    async function loadTasks() {
      try {
        const { tasks } = await Api.get(`/api/results/${id}/tasks?offset=${tOffset}&limit=${TASK_PAGE}`);
        $('#task-rows', node).innerHTML = tasks.map(([tid, srv, size, a, st, f]) =>
          `<tr><td>#${tid}</td><td class="r">S${srv}</td><td class="r">${Fmt.num(size, 1)}</td><td class="r">${Fmt.num(a)}</td><td class="r">${Fmt.num(st)}</td><td class="r">${Fmt.num(st - a)}</td><td class="r">${Fmt.num(f)}</td><td class="r">${Fmt.num(f - a)}</td></tr>`).join('');
        $('#task-info', node).textContent = `Tasks ${tOffset + 1} to ${tOffset + tasks.length} of ${Fmt.int(s.tasks)}`;
        $('#t-prev', node).disabled = tOffset === 0;
        $('#t-next', node).disabled = tOffset + TASK_PAGE >= s.tasks;
      } catch (err) { Toast.show(err.message, 'error'); }
    }
    node.addEventListener('tabchange', (e) => { if (e.detail === 'tasks' && !loaded) { loaded = true; loadTasks(); } });
    node.addEventListener('click', (e) => {
      if (e.target.closest('#t-prev')) { tOffset = Math.max(0, tOffset - TASK_PAGE); loadTasks(); }
      if (e.target.closest('#t-next')) { tOffset += TASK_PAGE; loadTasks(); }
    });

    Modal.open({
      title: `Run #${id}`, subtitle: Fmt.date(run.created_at), body: node, wide: true, pad: false,
      footer: [{ label: 'Close' }, { label: 'Replay run', cls: 'primary', onClick: () => { location.href = `/simulation?run=${id}`; } }],
    });
  }

  load();
})();

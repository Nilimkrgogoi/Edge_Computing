# Edge Server Simulator

Simulation workbench for the major project **Effect of the Number of Edge Servers on Task Completion Time**
(Barak Valley Engineering College, CSE, 7th semester; guide: Mr. N Rana Singha).

Users enter any valid server count, run a seeded Round Robin simulation, replay it, and compare server counts
over identical workloads. No physical servers are involved, and the project ships with **no pre-computed results**:
every number comes from a run you start.

## Install and run (Windows, VS Code terminal)

```bat
python -m venv venv
source venv/bin/activate
pip install -r requirements.txt
python -m uvicorn main:app --reload
```

Open http://127.0.0.1:8000 On macOS or Linux use `source venv/bin/activate`.
Chart.js is bundled in `static/vendor/`, so the app works offline. The SQLite file is created automatically at `database/edge_sim.db`.

## Pages

| Page | Purpose |
|---|---|
| Overview | Study summary, stored-run counts, recent runs, model formulas |
| Simulation | One run: server count, tasks, MIPS, task-size range, arrival pattern, seed. Live replay, charts, per-server table |
| Results | Every stored run: search, filter, details (summary, servers, tasks), replay, CSV export, delete |
| Comparison | Multi-seed sweep over several server counts: mean and SD, speed-up, CSV export. **Use blueprint baseline** fills in the 360-run design |

## Model (blueprint sections 07 and 08)

* N independent SimPy resources of capacity 1. Task `i` goes to server `i mod N`. Each server runs its queue FIFO, non-preemptively, and servers run in parallel.
* This is server allocation, not CPU time-quantum scheduling. Round Robin balances task counts, not necessarily processing load.
* `P = size / speed`, `C = S + P`, `W = S - A`, `T = C - A`, `M = max(C) - min(A)`, `throughput = tasks / M`, `utilization = busy time / (N x M) x 100`.
* Mean turnaround and makespan are reported separately.
* Arrival patterns: **simultaneous** (all at t = 0, the baseline), **uniform** (fixed gap), **poisson** (exponential gaps). For a given seed, task sizes are identical across patterns.
* Not modelled: network delay and real hardware effects.

### Replay is independent of results
`POST /api/simulate` finishes the whole simulation and stores the timeline before the browser draws anything.
The replay only reads that stored timeline, so animation speed, scrubbing or reduced motion cannot change a metric.

## Limits (checked in the browser and again by the API)

| Input | Range |
|---|---|
| Servers | 1 to 1,000 (blueprint suggestion) |
| Tasks | 1 to 10,000 |
| Capacity | above 0 up to 1,000,000 MIPS |
| Task size | 1 to 1,000,000 MI, max at least min |
| Comparison | at most 12 server counts, 5 task counts, 100 seeds and 1,000,000 task executions in total |

Measured on the development machine: 10,000 tasks on 1,000 servers took about 0.1 s, and the 360-run baseline about 0.2 s.
Re-benchmark on your own hardware before raising the limits in `simulation/config.py`.

## Controlled baseline from the command line

```bat
python -m experiments.run_experiments
python -m experiments.run_experiments --arrival uniform --interval 2 --tag staggered --figures
```

Defaults: servers 1, 2, 3, 5 x tasks 10, 50, 100 x 30 seeds = 360 runs, 1,000 MIPS, 500 to 5,000 MI, simultaneous arrivals.
Each (task count, seed) workload is reused for every server count. Output goes to `results/<tag>_runs.csv` and
`results/<tag>_summary.csv`, plus PNG figures with `--figures`. Run staggered arrivals as a separate study, as the blueprint says.
Custom server counts on the dashboard are independent of this study.

## REST API

| Route | Description |
|---|---|
| `GET /`, `/simulation`, `/results`, `/comparison` | Pages |
| `POST /api/simulate` | Run and store a simulation; returns metrics, per-server data and the task timeline |
| `GET /api/results` | List stored runs |
| `GET /api/results/{id}` | One run (`?include_tasks=true` adds the timeline) |
| `GET /api/results/{id}/tasks?offset=&limit=` | Paged task records |
| `GET /api/results/{id}/csv` | Per-task CSV |
| `DELETE /api/results/{id}` | Delete a run |
| `POST /api/compare`, `GET /api/comparisons[/{id}[/csv]]`, `DELETE /api/comparisons/{id}` | Comparisons |

Validation errors return HTTP 422 with `{"error": "...", "fields": {"servers": "..."}}`. Interactive docs are at `/docs`.

## Project structure

```
main.py                  FastAPI routes and request validation
simulation/              task.py, server.py, scheduler.py, engine.py, metrics.py,
                         experiment.py (sweeps shared by API and CLI), config.py (limits)
database/database.py     SQLite via stdlib sqlite3: runs, task_records, comparisons
experiments/             run_experiments.py
templates/               base, index, simulation, results, comparison (Jinja2)
static/css/style.css     design tokens, light and dark themes, components
static/js/               main.js (theme, toasts, modal, selects, tabs, API client), charts.js,
                         pages/ (one script per page)
static/vendor/           Chart.js 4.4.4 (bundled)
tests/                   test_scheduler.py, test_simulation.py, test_api.py
```

### Changes from the blueprint
* **Bootstrap removed.** A small hand-written CSS system replaces it (fewer dependencies, consistent look).
* **SQLAlchemy not used.** Three tables are handled with the standard-library `sqlite3`.
* **Chart.js is bundled locally** instead of loaded from a CDN.
* Added `simulation/experiment.py` (shared by dashboard and CLI), `simulation/config.py` (limits) and per-page scripts in `static/js/pages/`.
* Two arrival patterns beyond simultaneous (uniform, poisson); the blueprint says staggered arrivals are tested separately.

## Tests

```bat
pip install -r requirements-dev.txt
python -m pytest
```

Covers Round Robin wraparound, N = 1, N greater than tasks, invalid inputs, deterministic seeds, no overlapping tasks on a server,
FIFO order, timing invariants, a hand-computed example, API validation, persistence, CSV export and the comparison limits.

## Notes for the paper
Report means with variability (the comparison page shows the sample SD across seeds). Verify the methodology and research gap
against the literature (starting reference: EdgeCloudSim, 2018, DOI 10.1002/ett.3493) before claiming novelty.
Roles and the remaining parameters are proposed pending guide approval.

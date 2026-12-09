"""Controlled experiments: sweep server counts over identical, seeded workloads.

Shared by the dashboard (POST /api/compare) and experiments/run_experiments.py.
For each (task count, seed) one workload is generated and reused for every
server count, so differences between rows come only from N.
"""
import pandas as pd

from .engine import run_simulation
from .metrics import compute_metrics
from .task import generate_workload

METRICS = ["mean_turnaround", "mean_waiting", "makespan", "throughput", "utilization"]


def run_sweep(server_counts, task_counts, seeds, base_seed, mips, size_min, size_max,
              arrival, interval):
    """Return one row per run (len(tasks) x seeds x len(servers))."""
    rows = []
    for n_tasks in task_counts:
        for k in range(seeds):
            seed = base_seed + k
            workload = generate_workload(n_tasks, size_min, size_max, arrival, interval, seed)
            for n in server_counts:
                s = compute_metrics(run_simulation(workload, n, mips))["summary"]
                rows.append({"tasks": n_tasks, "servers": n, "seed": seed,
                             **{m: s[m] for m in METRICS}})
    return rows


def summarise(rows):
    """Mean and sample SD per (tasks, servers), plus makespan speed-up versus the
    smallest server count in the same task group."""
    df = pd.DataFrame(rows)
    grouped = df.groupby(["tasks", "servers"])[METRICS]
    mean, sd = grouped.mean(), grouped.std(ddof=1).fillna(0.0)
    out = mean.add_suffix("_mean").join(sd.add_suffix("_sd"))
    out["runs"] = grouped.size()
    out = out.reset_index().sort_values(["tasks", "servers"])
    base = out.sort_values("servers").groupby("tasks")["makespan_mean"].transform("first")
    out["speedup"] = base / out["makespan_mean"]
    return out.round(6).to_dict("records")

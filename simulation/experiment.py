"""Controlled experiments: sweep server counts over identical, seeded workloads."""

import pandas as pd

from .engine import run_simulation
from .metrics import compute_metrics
from .task import generate_workload

METRICS = [
    "mean_turnaround",
    "mean_waiting",
    "makespan",
    "throughput",
    "utilization",
    "lower_bound",
]


def run_sweep(server_counts, task_counts, seeds, base_seed,
              mips, size_min, size_max, arrival, interval):

    rows = []

    for n_tasks in task_counts:
        for k in range(seeds):

            seed = base_seed + k

            workload = generate_workload(
                n_tasks, size_min, size_max,
                arrival, interval, seed
            )

            # Total computational workload in MI
            total_workload = sum(
                task.size_mi for task in workload
            )

            for n in server_counts:

                s = compute_metrics(
                    run_simulation(workload, n, mips)
                )["summary"]

                # Theoretical computational lower bound
                s["lower_bound"] = total_workload / (n * mips)

                rows.append({
                    "tasks": n_tasks,
                    "servers": n,
                    "seed": seed,
                    **{m: s[m] for m in METRICS}
                })

    return rows


def summarise(rows):

    df = pd.DataFrame(rows)

    grouped = df.groupby(
        ["tasks", "servers"]
    )[METRICS]

    mean = grouped.mean()
    sd = grouped.std(ddof=1).fillna(0.0)

    out = mean.add_suffix("_mean").join(
        sd.add_suffix("_sd")
    )

    out["runs"] = grouped.size()

    out = out.reset_index().sort_values(
        ["tasks", "servers"]
    )

    # Existing speed-up calculation
    base = out.sort_values("servers").groupby(
        "tasks"
    )["makespan_mean"].transform("first")

    out["speedup"] = base / out["makespan_mean"]

    # Parallel efficiency requires a one-server baseline
    baseline_available = out.groupby("tasks")[
        "servers"
    ].transform("min").eq(1)

    out["efficiency"] = (
        out["speedup"] / out["servers"] * 100
    ).where(baseline_available)

    out = out.round(6)

    return out.astype(object).where(
        pd.notna(out), None
    ).to_dict("records")

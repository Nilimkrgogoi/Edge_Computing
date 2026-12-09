"""Performance metrics (formulas from section 08 of the blueprint)."""
import numpy as np


def compute_metrics(result):
    """Return {"summary": {...}, "per_server": [...]}.

    P = size / speed, C = S + P, W = S - A, T = C - A,
    M = max(C) - min(A), throughput = tasks / M,
    utilization = total busy time / (N x M) x 100.
    """
    rec = result.records
    n = result.n_servers
    arrival = np.array([r.arrival for r in rec])
    start = np.array([r.start for r in rec])
    finish = np.array([r.finish for r in rec])
    waiting = start - arrival
    turnaround = finish - arrival
    processing = finish - start
    makespan = float(finish.max() - arrival.min())
    busy = np.array(result.busy_times)
    counts = np.bincount([r.server for r in rec], minlength=n)
    mean_busy = busy.mean()

    summary = {
        "tasks": len(rec),
        "servers": n,
        "mips": result.mips,
        "makespan": makespan,
        "throughput": len(rec) / makespan,
        "mean_turnaround": float(turnaround.mean()),
        "median_turnaround": float(np.median(turnaround)),
        "p95_turnaround": float(np.percentile(turnaround, 95)),
        "max_turnaround": float(turnaround.max()),
        "mean_waiting": float(waiting.mean()),
        "max_waiting": float(waiting.max()),
        "mean_processing": float(processing.mean()),
        "utilization": float(busy.sum() / (n * makespan) * 100),
        "busy_cv": float(busy.std() / mean_busy) if mean_busy > 0 else 0.0,
    }
    per_server = [
        {"server": i, "tasks": int(counts[i]), "busy_time": float(busy[i]),
         "utilization": float(busy[i] / makespan * 100)}
        for i in range(n)
    ]
    return {"summary": summary, "per_server": per_server}

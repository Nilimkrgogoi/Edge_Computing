"""Controlled baseline study from section 09 of the blueprint.

Default: servers 1, 2, 3, 5 x tasks 10, 50, 100 x 30 seeds = 360 runs,
identical 1,000 MIPS servers, task sizes 500-5,000 MI, simultaneous arrivals.

Usage (from the project root, venv active):
    python -m experiments.run_experiments
    python -m experiments.run_experiments --arrival uniform --interval 2 --tag staggered
    python -m experiments.run_experiments --figures        # also writes PNG charts

Writes results/<tag>_runs.csv (every run) and results/<tag>_summary.csv.
"""
import argparse
from pathlib import Path

import pandas as pd

from simulation.experiment import run_sweep, summarise

RESULTS = Path(__file__).resolve().parent.parent / "results"


def parse_list(text):
    return [int(x) for x in text.split(",") if x.strip()]


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    p.add_argument("--servers", type=parse_list, default=[1, 2, 3, 5])
    p.add_argument("--tasks", type=parse_list, default=[10, 50, 100])
    p.add_argument("--seeds", type=int, default=30)
    p.add_argument("--base-seed", type=int, default=1)
    p.add_argument("--mips", type=float, default=1000)
    p.add_argument("--size-min", type=float, default=500)
    p.add_argument("--size-max", type=float, default=5000)
    p.add_argument("--arrival", choices=["simultaneous", "uniform", "poisson"], default="simultaneous")
    p.add_argument("--interval", type=float, default=1.0)
    p.add_argument("--tag", default="baseline")
    p.add_argument("--figures", action="store_true", help="write PNG figures (needs matplotlib)")
    a = p.parse_args()

    rows = run_sweep(sorted(a.servers), sorted(a.tasks), a.seeds, a.base_seed, a.mips,
                     a.size_min, a.size_max, a.arrival, a.interval)
    summary = summarise(rows)
    RESULTS.mkdir(exist_ok=True)
    pd.DataFrame(rows).to_csv(RESULTS / f"{a.tag}_runs.csv", index=False)
    pd.DataFrame(summary).to_csv(RESULTS / f"{a.tag}_summary.csv", index=False)
    print(f"{len(rows)} runs -> results/{a.tag}_runs.csv, results/{a.tag}_summary.csv")

    if a.figures:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        df = pd.DataFrame(summary)
        for metric, label in [("mean_turnaround", "Mean turnaround (s)"), ("makespan", "Makespan (s)")]:
            fig, ax = plt.subplots(figsize=(6, 4))
            for tasks, g in df.groupby("tasks"):
                ax.errorbar(g["servers"], g[f"{metric}_mean"], yerr=g[f"{metric}_sd"],
                            marker="o", capsize=3, label=f"{tasks} tasks")
            ax.set_xlabel("Edge servers")
            ax.set_ylabel(label)
            ax.legend()
            fig.tight_layout()
            fig.savefig(RESULTS / f"{a.tag}_{metric}.png", dpi=150)
            plt.close(fig)
        print("figures written to results/")


if __name__ == "__main__":
    main()

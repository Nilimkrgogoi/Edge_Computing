"""Task model and seeded workload generation."""
from dataclasses import dataclass

import numpy as np

ARRIVAL_PATTERNS = ("simultaneous", "uniform", "poisson")


@dataclass(frozen=True)
class Task:
    id: int
    size_mi: float   # million instructions
    arrival: float   # seconds


def generate_workload(n_tasks, size_min, size_max, arrival, interval, seed):
    """Return a list of tasks ordered by arrival time.

    Sizes are drawn first from the seeded generator, so the same seed gives the
    same task sizes whatever the arrival pattern. Arrival patterns:
      simultaneous  all tasks arrive at t = 0
      uniform       task i arrives at i * interval
      poisson       exponential gaps with mean `interval` (first arrival at 0)
    """
    if arrival not in ARRIVAL_PATTERNS:
        raise ValueError(f"Unknown arrival pattern: {arrival}")
    rng = np.random.default_rng(seed)
    sizes = np.round(rng.uniform(size_min, size_max, n_tasks), 1)
    if arrival == "simultaneous":
        arrivals = np.zeros(n_tasks)
    elif arrival == "uniform":
        arrivals = np.arange(n_tasks) * float(interval)
    else:
        gaps = rng.exponential(interval, n_tasks)
        arrivals = np.cumsum(gaps) - gaps[0]
    arrivals = np.round(arrivals, 6)
    return [Task(i, float(sizes[i]), float(arrivals[i])) for i in range(n_tasks)]

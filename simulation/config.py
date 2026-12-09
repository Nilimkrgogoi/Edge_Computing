"""Validation limits shared by the API, the dashboard and the experiment script.

MAX_SERVERS follows the 1,000-server ceiling suggested in the project blueprint.
It is a conservative default; raise it only after benchmarking on your machine.
"""

MAX_SERVERS = 1000
MAX_TASKS = 10_000
MAX_MIPS = 1_000_000
MAX_TASK_SIZE_MI = 1_000_000
MAX_INTERVAL_S = 3600
MAX_SEEDS = 100
MAX_COMPARE_SERVER_VALUES = 12
MAX_COMPARE_TASK_VALUES = 5
# Upper bound on (task executions) in one comparison: sum(tasks) x seeds x server values.
MAX_COMPARE_WORK = 1_000_000

DEFAULTS = {
    "servers": 3,
    "tasks": 50,
    "mips": 1000,
    "size_min": 500,
    "size_max": 5000,
    "arrival": "simultaneous",
    "interval": 1.0,
}

LIMITS = {
    "max_servers": MAX_SERVERS,
    "max_tasks": MAX_TASKS,
    "max_mips": MAX_MIPS,
    "max_task_size": MAX_TASK_SIZE_MI,
    "max_interval": MAX_INTERVAL_S,
    "max_seeds": MAX_SEEDS,
    "max_compare_servers": MAX_COMPARE_SERVER_VALUES,
    "max_compare_tasks": MAX_COMPARE_TASK_VALUES,
    "max_compare_work": MAX_COMPARE_WORK,
}

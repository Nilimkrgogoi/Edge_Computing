import pytest

from simulation.engine import run_simulation
from simulation.experiment import run_sweep, summarise
from simulation.metrics import compute_metrics
from simulation.task import Task, generate_workload


def wl(n=20, arrival="simultaneous", interval=1.0, seed=7):
    return generate_workload(n, 500, 5000, arrival, interval, seed)


def test_workload_is_deterministic_per_seed():
    assert wl(seed=3) == wl(seed=3)
    assert wl(seed=3) != wl(seed=4)


def test_sizes_independent_of_arrival_pattern():
    a, b = wl(arrival="simultaneous"), wl(arrival="poisson", interval=2)
    assert [t.size_mi for t in a] == [t.size_mi for t in b]


def test_arrival_patterns():
    assert {t.arrival for t in wl(arrival="simultaneous")} == {0.0}
    assert [t.arrival for t in wl(5, "uniform", 2.5)] == [0, 2.5, 5, 7.5, 10]
    p = [t.arrival for t in wl(50, "poisson", 1.0)]
    assert p[0] == 0 and p == sorted(p)


def test_hand_computed_example():
    # 4 tasks, 2 servers, 1000 MIPS, all at t=0. RR: S0 gets tasks 0,2; S1 gets 1,3.
    tasks = [Task(0, 1000, 0), Task(1, 2000, 0), Task(2, 3000, 0), Task(3, 500, 0)]
    res = run_simulation(tasks, 2, 1000)
    got = {r.task_id: (r.server, r.start, r.finish) for r in res.records}
    assert got == {0: (0, 0, 1), 1: (1, 0, 2), 2: (0, 1, 4), 3: (1, 2, 2.5)}
    m = compute_metrics(res)["summary"]
    assert m["makespan"] == 4
    assert m["mean_turnaround"] == pytest.approx((1 + 2 + 4 + 2.5) / 4)
    assert m["mean_waiting"] == pytest.approx((0 + 0 + 1 + 2) / 4)
    assert m["throughput"] == pytest.approx(1.0)
    assert m["utilization"] == pytest.approx((4 + 2.5) / (2 * 4) * 100)


def test_single_server_runs_sequentially():
    res = run_simulation(wl(10), 1, 1000)
    recs = sorted(res.records, key=lambda r: r.start)
    for prev, cur in zip(recs, recs[1:]):
        assert cur.start == pytest.approx(prev.finish)
    assert compute_metrics(res)["summary"]["utilization"] == pytest.approx(100)


def test_more_servers_than_tasks():
    res = run_simulation(wl(3), 10, 1000)
    m = compute_metrics(res)
    assert all(r.waiting == 0 for r in res.records)
    assert sum(1 for s in m["per_server"] if s["tasks"] == 0) == 7


@pytest.mark.parametrize("arrival", ["simultaneous", "uniform", "poisson"])
@pytest.mark.parametrize("n", [1, 3, 7])
def test_no_overlap_and_timing_invariants(arrival, n):
    work = wl(60, arrival, 0.5, seed=11)
    res = run_simulation(work, n, 1000)
    by_server = {}
    for r in res.records:
        assert r.start >= r.arrival - 1e-9
        assert r.processing == pytest.approx(r.size_mi / 1000)
        assert r.server == r.task_id % n
        by_server.setdefault(r.server, []).append(r)
    for recs in by_server.values():
        recs.sort(key=lambda r: r.start)
        for prev, cur in zip(recs, recs[1:]):
            assert cur.start >= prev.finish - 1e-9          # no overlap on one server
            assert prev.task_id < cur.task_id               # FIFO


def test_same_seed_gives_identical_results():
    a = compute_metrics(run_simulation(wl(30, seed=5), 4, 1000))["summary"]
    b = compute_metrics(run_simulation(wl(30, seed=5), 4, 1000))["summary"]
    assert a == b


def test_more_servers_never_increase_simultaneous_makespan_for_equal_sizes():
    tasks = [Task(i, 1000, 0) for i in range(12)]
    spans = [compute_metrics(run_simulation(tasks, n, 1000))["summary"]["makespan"] for n in (1, 2, 3, 4, 6)]
    assert spans == [12, 6, 4, 3, 2]


def test_sweep_reuses_workloads_and_summarises():
    rows = run_sweep([1, 2], [10], 3, 1, 1000, 500, 5000, "simultaneous", 1)
    assert len(rows) == 6
    summ = summarise(rows)
    assert [r["servers"] for r in summ] == [1, 2]
    assert summ[0]["speedup"] == pytest.approx(1.0)
    assert summ[1]["speedup"] > 1
    assert summ[0]["runs"] == 3
def test_efficiency_and_lower_bound():

    rows = run_sweep(
        [1, 2, 3, 5],
        [10],
        3,
        42,
        1000,
        500,
        5000,
        "simultaneous",
        1
    )

    summary = summarise(rows)

    assert summary[0]["efficiency"] == pytest.approx(100.0)

    for row in summary:

        expected_efficiency = (
            row["speedup"] / row["servers"] * 100
        )

        assert row["efficiency"] == pytest.approx(
            expected_efficiency, abs=0.0001
        )

        assert row["lower_bound_mean"] > 0

        assert (
            row["makespan_mean"] + 0.000001
            >= row["lower_bound_mean"]
        )

    # Efficiency is unavailable without a one-server baseline
    without_baseline = summarise([
        row for row in rows if row["servers"] != 1
    ])

    assert all(
        row["efficiency"] is None
        for row in without_baseline
    )

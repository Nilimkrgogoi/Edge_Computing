"""Discrete-event simulation of Round Robin allocation over N edge servers (SimPy)."""
from dataclasses import dataclass

import simpy

from .scheduler import RoundRobinScheduler
from .server import EdgeServer


@dataclass(frozen=True)
class TaskRecord:
    task_id: int
    server: int
    size_mi: float
    arrival: float
    start: float
    finish: float

    @property
    def waiting(self):
        return self.start - self.arrival

    @property
    def processing(self):
        return self.finish - self.start

    @property
    def turnaround(self):
        return self.finish - self.arrival


@dataclass
class SimulationResult:
    records: list        # ordered by task id
    busy_times: list     # per server, seconds
    n_servers: int
    mips: float


def run_simulation(workload, n_servers, mips):
    env = simpy.Environment()
    servers = [EdgeServer(env, i, mips) for i in range(n_servers)]
    scheduler = RoundRobinScheduler(n_servers)
    records = []

    def execute(task, server):
        with server.resource.request() as slot:
            yield slot
            start = env.now
            duration = server.processing_time(task.size_mi)
            yield env.timeout(duration)
            server.busy_time += duration
            records.append(TaskRecord(task.id, server.index, task.size_mi,
                                      task.arrival, start, env.now))

    def dispatcher():
        for task in sorted(workload, key=lambda t: (t.arrival, t.id)):
            wait = task.arrival - env.now
            if wait > 0:
                yield env.timeout(wait)
            env.process(execute(task, servers[scheduler.next_server()]))

    env.process(dispatcher())
    env.run()
    records.sort(key=lambda r: r.task_id)
    return SimulationResult(records, [s.busy_time for s in servers], n_servers, mips)

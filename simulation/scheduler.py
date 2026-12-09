"""Round Robin server allocation.

This assigns tasks to servers (task i -> server i mod N). It is not CPU
time-quantum scheduling: each server runs its own queue FIFO, non-preemptively.
"""


class RoundRobinScheduler:
    def __init__(self, n_servers):
        if n_servers < 1:
            raise ValueError("At least one server is required.")
        self.n_servers = n_servers
        self._next = 0

    def next_server(self):
        server = self._next % self.n_servers
        self._next += 1
        return server
